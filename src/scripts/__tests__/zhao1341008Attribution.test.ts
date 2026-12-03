import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { setupHarness } from '@/test/harness'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { buildDamagePoolRows, type DamagePoolContext } from '@/composables/resourceCalc/damagePool'
import { chainBaselineFor } from '@/stores/config'
import { getSkillLevelCoef } from '@/core/skillLevel'
import { panelAt } from '@/core/panel'
import { extractFixture } from '../../../scripts/extract-battle-fixture.mjs'
import {
  buildCastWindows,
  ratioCluster,
  recomputeRatio,
} from '../../../scripts/diagnose-zhao-1341008-attribution.mjs'

const REQUEST = process.env.ZHAO_ATTRIBUTION_REQUEST ?? ''
const BEGIN = '---ZHAO-1341008-ATTRIBUTION-JSON---'
const END = '---ZHAO-1341008-ATTRIBUTION-END---'

function directRow(rows: any[], slot: number, moveId: string) {
  const prefix = `direct-${slot}-${moveId}`
  const matches = rows.filter(row => String(row.type) === '直伤' && String(row.id).startsWith(prefix)
    && /^(?:-\d+)?(?:-table)?$/.test(String(row.id).slice(prefix.length)))
  return { row: matches.length === 1 ? matches[0] : null, count: matches.length }
}

function applyActualSkillLevels(catalog: any, plans: Record<string, any>) {
  const applied: Array<Record<string, unknown>> = []
  for (const [agentId, plan] of Object.entries(plans)) {
    const skills = catalog.getAgentSkills(agentId)
    if (!skills) continue
    for (const category of skills.categories) {
      const baseLevel = Number(plan.base[category.id])
      if (!Number.isFinite(baseLevel)) continue
      const damageCoef = getSkillLevelCoef(baseLevel - 12).damageCoef
      let rows = 0
      for (const move of category.moves) for (const row of move.rows) {
        if (String(row.kind) !== 'damage' && !String(row.id).startsWith('damage')) continue
        if (!row.values.length || !Number.isFinite(row.values[0])) continue
        row.values[0] *= damageCoef
        rows++
      }
      applied.push({ agentId: String(skills.agentId), category: category.id, actualLevel: plan.actual[category.id], baseLevel, damageCoef, rows })
    }
  }
  return applied
}

function formulaState(formula: string) {
  const damageBody = /增伤乘区\(([^)]*)\)/.exec(formula)?.[1] ?? ''
  let damageBonusMultiplier: number | null = null
  if (damageBody) {
    const percentages = [...damageBody.matchAll(/([+-]?\d+(?:\.\d+)?)%/g)].map(m => Number(m[1]))
    if (percentages.length) damageBonusMultiplier = 1 + percentages.reduce((a, b) => a + b, 0) / 100
  }
  const defense = /有效防御\s+([\d.]+)\s*→\s*([\d.]+)/.exec(formula)
  const resistance = /抗性乘区\([^=]*=\s*([\d.]+)\)/.exec(formula)
  const critRate = /暴击率([\d.]+)%/.exec(formula)
  const critDamage = /暴伤([\d.]+)%/.exec(formula)
  return {
    damageBonusMultiplier,
    effectiveDefense: defense ? Number(defense[1]) : null,
    defMultiplier: defense ? Number(defense[2]) : null,
    defDigits: defense ? (defense[2].split('.')[1]?.length ?? 0) : 0,
    resistanceMultiplier: resistance ? Number(resistance[1]) : null,
    resDigits: resistance ? (resistance[1].split('.')[1]?.length ?? 0) : 0,
    critRate: critRate ? Number(critRate[1]) : null,
    critMultiplier: critDamage ? 1 + Number(critDamage[1]) / 100 : null,
    critDigits: critDamage ? (critDamage[1].split('.')[1]?.length ?? 0) : 0,
  }
}

function displayedEqual(actual: number, displayed: number | null, digits: number) {
  return displayed !== null && Math.abs(actual - displayed) <= 0.500001 * 10 ** (-digits)
}

function numericPanel(panel: any) {
  return Object.fromEntries(Object.entries(panel ?? {})
    .filter(([, value]) => typeof value === 'number' && Number.isFinite(value))
    .sort(([a], [b]) => a.localeCompare(b)))
}

async function probeScene(request: any) {
  const fixture: any = extractFixture(request.dir)
  const team = fixture.team.map((slot: any) => ({ agentId: String(slot.agentId), cinemaLevel: slot.cinemaLevel }))
  const { config, catalog } = await setupHarness(team, { productionBasicWeights: true, recommendedBuild: true, fixtures: 'product' })
  for (const source of fixture.team) {
    const slot = config.team[source.slot]
    slot.wEngineId = source.wEngineId
    slot.wEngineModLevel = source.wEngineModLevel
    slot.driveDisc = structuredClone(source.driveDisc)
    slot.chainCountPerStun = chainBaselineFor(catalog.getAgent(String(source.agentId))?.specialty)
  }
  if (Number.isFinite(fixture.enemy.defense)) config.enemy.defense = fixture.enemy.defense
  const skillApplication = applyActualSkillLevels(catalog, request.skillPlans)
  config.setMechanicSetting('stunVuln.noAxisVulnShare', 0)
  const calc = useResourceCalc() as any
  const baseRows = calc.damagePoolRows.value as any[]
  const baseContext = calc.damagePoolContext.value as DamagePoolContext
  const results: any[] = []
  for (const group of request.groups) {
    const slot = config.team.find((row: any) => String(row.agentId) === String(group.agentId))?.slot
    const found = slot === undefined ? { row: null, count: 0 } : directRow(baseRows, slot, group.moveId)
    if (slot === undefined || !found.row || group.state.stunned || baseContext.isAxis) {
      results.push({ key: group.key, status: 'systematic-open', gap: 'missing-public-homogeneous-row', engineRowId: found.row?.id ?? null })
      continue
    }
    const panels = baseContext.damagePanels.map(panel => structuredClone(panel))
    const panel: any = panelAt(panels, slot)
    if (!panel) {
      results.push({ key: group.key, status: 'systematic-open', gap: 'missing-damage-panel', engineRowId: found.row.id })
      continue
    }
    const panelBefore = numericPanel(panel)
    for (const key of Object.keys(panel)) if (/critRate/i.test(key)) panel[key] = group.state.crit ? 100 : 0
    const rebuild = () => {
      const context = calc.damagePoolContextWithPanels(panels, baseContext)
      context.noAxisVulnShare = 0
      return directRow(buildDamagePoolRows(context), slot, group.moveId).row
    }
    let row = rebuild()
    if (!row) {
      results.push({ key: group.key, status: 'systematic-open', gap: 'engine-row-lost-after-panel-rebuild', engineRowId: found.row.id })
      continue
    }
    let state = formulaState(String(row.formula ?? ''))
    let damageBonusAdjustment = 0
    if (state.damageBonusMultiplier !== null && Math.abs(state.damageBonusMultiplier - group.state.damageBonusMultiplier) > 0.00005) {
      damageBonusAdjustment = (group.state.damageBonusMultiplier - state.damageBonusMultiplier) * 100
      panel.dmgBonus = Number(panel.dmgBonus ?? 0) + damageBonusAdjustment
      row = rebuild()
      state = formulaState(String(row?.formula ?? ''))
    }
    const gaps: string[] = []
    if (state.damageBonusMultiplier === null || Math.abs(state.damageBonusMultiplier - group.state.damageBonusMultiplier) > 0.00005) gaps.push('dmg_bonus_multiplier')
    if (state.effectiveDefense === null || Math.abs(state.effectiveDefense - group.state.effectiveDefense) > 0.00001 * Math.max(1, group.state.effectiveDefense)) gaps.push('effective_def')
    if (!displayedEqual(group.state.defMultiplier, state.defMultiplier, state.defDigits)) gaps.push('def_multiplier')
    if (!displayedEqual(group.state.resistanceMultiplier, state.resistanceMultiplier, state.resDigits)) gaps.push('res_multiplier')
    if (Math.abs(Number(row.stunAppliedMult ?? 0) - Number(row.stunAlwaysMult ?? -1)) > 1e-9) gaps.push('non-stun stunAppliedMult≠stunAlwaysMult')
    if (group.state.crit) {
      if (!displayedEqual(group.state.critMultiplier, state.critMultiplier, state.critDigits)) gaps.push('crit_multiplier')
    } else if (state.critRate !== 0) gaps.push('critRate≠0')
    const character = baseContext.adjustedResourceResult?.characters.find(c => Number(c.slot) === Number(slot))
    const executions = character?.executions.filter(exec => String(exec.moveId) === String(group.moveId)) ?? []
    const skills = catalog.getAgentSkills(String(group.agentId))
    const move = skills?.categories.flatMap((c: any) => c.moves).find((m: any) => String(m.id) === String(group.moveId))
    results.push({
      key: group.key,
      status: gaps.length ? 'systematic-open' : 'ok',
      gap: gaps.length ? `state-mismatch:${gaps.join(',')}` : null,
      enginePerRowCall: Number(row.perDamage),
      engineRowId: String(row.id),
      engineState: state,
      damageBonusAdjustment,
      baseRow: structuredClone(found.row),
      row: structuredClone(row),
      panelBefore,
      panelAfter: numericPanel(panel),
      executions: structuredClone(executions),
      move: structuredClone(move ?? null),
    })
  }
  return {
    id: request.id,
    buildAlignment: fixture.buildAlignment,
    slotEvidence: fixture.slotEvidence,
    skillApplication,
    results,
  }
}

describe('zhao 1341008 attribution portable gates', () => {
  it.runIf(!REQUEST)('只按 ratio 聚类，完整六段与截断窗可区分', () => {
    expect([0.506986243, 1.462931834, 11.017836, 11.024611].map(ratioCluster))
      .toEqual(['other-finite', 'other-finite', 'about-11.02', 'about-11.02'])
    expect(recomputeRatio(50057.70288734745, 2726, 0.6000000000000001)).toBeCloseTo(11.017836292152777, 12)
    const rows = [0.1, 0.12, 0.14, 0.16, 0.18, 0.3].map((hit_split, index) => ({
      __index: index, time_s: index / 10, result_seq: index, hit_split,
    }))
    const windows = buildCastWindows([...rows, ...rows.slice(0, 4).map((row, index) => ({
      ...row, __index: index + 6, time_s: 2 + index / 10, result_seq: index + 6,
    }))])
    expect(windows.map(window => [window.complete, window.canonicalSixSegment, window.splitSum]))
      .toEqual([[true, true, 1], [false, false, 0.52]])
  })
})

describe('zhao 1341008 public engine diagnostic', () => {
  it.runIf(Boolean(REQUEST))('逐组输出 execution/catalog/result 与同态状态', async () => {
    const request = JSON.parse(readFileSync(REQUEST, 'utf8'))
    const scenes = []
    try {
      for (const scene of request.scenes) scenes.push(await probeScene(scene))
    } finally {
      const { setInteractionOverrides } = await import('@/composables/resourceCalc/convergence')
      setInteractionOverrides(null)
    }
    console.log(BEGIN)
    console.log(JSON.stringify({ scenes }))
    console.log(END)
    expect(scenes).toHaveLength(request.scenes.length)
    expect(scenes.flatMap(scene => scene.results)).toHaveLength(16)
    // 状态不闭合也是归因证据；逐组详细结果由外层脚本校验，不能为拿绿丢弃。
  }, 120000)
})
