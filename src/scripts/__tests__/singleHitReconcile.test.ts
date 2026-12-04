import { describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { setupHarness } from '@/test/harness'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { buildDamagePoolRows, type DamagePoolContext } from '@/composables/resourceCalc/damagePool'
import { chainBaselineFor } from '@/stores/config'
import { getSkillLevelCoef } from '@/core/skillLevel'
import { adaptRunReplay, applyRunReplayToConfigStore } from '@/composables/runReplayAdapter'
import { setInteractionOverrides } from '@/composables/resourceCalc/convergence'
import { resolveStatElement } from '@/data/anomalyElement'
import { enemyResistanceOf } from '@/utils/elementStatKeys'
import { extractFixture } from '../../../scripts/extract-battle-fixture.mjs'
import { applySegmentComparability, buildSkillLevelPlan, checkOpenEvidence, checkRegression, collectRealityGroups, loadSource, mergeEngineGroups, noAuditableGroupsMessage, parseArgs } from '../../../scripts/lib/single-hit-reconcile.mjs'

const ENGINE = process.env.SINGLE_HIT_RECONCILE_ENGINE === 'run'
const REQUEST = process.env.SINGLE_HIT_RECONCILE_REQUEST ?? ''
function hit(patch: Record<string, unknown> = {}) {
  return {
    time_s: 1, damage_owner_id: '1001', skill_id: 1001001, damage: 250, hit_split: 0.25,
    crit: 'No', during_stun: 'No', effective_def: 100, def_multiplier: 0.5,
    dmg_bonus_multiplier: 2, dmg_taken_multiplier: 1, res_multiplier: 1.2, final_multiplier: 1,
    anomaly_proficiency_multiplier: null, anomaly_dmg_multiplier: null, level_multiplier: null,
    ...patch,
  }
}

describe('singleHitReconcile 便携实侧', () => {
  it.runIf(!ENGINE)('pack sourceFiles 核 SHA 后读外部 raw，精确拒绝 SHA错/缺文件/多义/坏格式', () => {
    const root = mkdtempSync(join(tmpdir(), 'single-hit-source-files-'))
    try {
      const packDir = join(root, 'pack'), external = join(root, 'external')
      mkdirSync(packDir, { recursive: true }); mkdirSync(external, { recursive: true })
      const rawPath = join(external, 'combat-log.json')
      const rawBuffer = Buffer.from(JSON.stringify({ hits: [hit()] }))
      writeFileSync(rawPath, rawBuffer)
      writeFileSync(join(packDir, 'calculator-config.json'), '{}')
      const sha256 = createHash('sha256').update(rawBuffer).digest('hex')
      const writeReplay = (sourceFiles: unknown) => writeFileSync(join(packDir, 'calculator-replay.json'), JSON.stringify({ meta: { sourceFiles } }))
      writeReplay([{ path: rawPath, sha256 }])
      const source = loadSource({ pack: packDir })
      expect(source.rawPath).toBe(rawPath)
      expect(source.raw.hits).toHaveLength(1)
      expect(source.rawSource).toMatchObject({ kind: 'replay.meta.sourceFiles', expectedSha256: sha256, actualSha256: sha256, verified: true })

      writeReplay([{ path: rawPath, sha256: '0'.repeat(64) }])
      expect(() => loadSource({ pack: packDir })).toThrow('sourceFiles-sha256-mismatch')
      writeReplay([{ path: join(root, 'absent', 'combat-log.json'), sha256 }])
      expect(() => loadSource({ pack: packDir })).toThrow('sourceFiles-missing-file')
      writeReplay([{ path: rawPath, sha256 }, { path: join(root, 'other', 'combat-log.json'), sha256 }])
      expect(() => loadSource({ pack: packDir })).toThrow('sourceFiles-ambiguous')
      writeReplay([{ path: join(external, 'battle.txt'), sha256 }])
      expect(() => loadSource({ pack: packDir })).toThrow('sourceFiles-missing-path')
      writeReplay({ path: rawPath, sha256 })
      expect(() => loadSource({ pack: packDir })).toThrow('sourceFiles-format-unsupported')
    } finally { rmSync(root, { recursive: true, force: true }) }
  })
  it.runIf(!ENGINE)('rowCalls=Σhit_split，不把 hit 行当 cast', () => {
    const out = collectRealityGroups({ hits: [hit(), hit({ time_s: 1.1, damage: 750, hit_split: 0.75 })] }, { agents: ['1001'], moves: ['1001001'] })
    expect(out.groups).toHaveLength(1)
    expect(out.groups[0].n).toBe(2)
    expect(out.groups[0].rowCalls).toBe(1)
    expect(out.groups[0].realPerRowCall).toBe(1000)
    expect(out.selectedMoves).toEqual(['1001/1001001'])
    expect(out.groups[0].identityBasis).toBe('observed:damage_owner_id')
  })
  it.runIf(!ENGINE)('1171017 raw live ATK 只在同组唯一时可供诊断，异值保留精确拒绝证据', () => {
    const collect = (secondAtk: number) => collectRealityGroups({ hits: [
      hit({ damage_owner_id: '1171', skill_id: 1171017, atk: 4774.8 }),
      hit({ time_s: 1.1, damage_owner_id: '1171', skill_id: 1171017, atk: secondAtk }),
    ] }, { agents: ['1171'], moves: ['1171017'] }).groups[0]
    expect(collect(4774.8).rawLiveAtk).toEqual({ source: 'raw.hits.atk', rows: 2, missingRows: 0, uniqueValues: [4774.8] })
    expect(collect(4800).rawLiveAtk).toEqual({ source: 'raw.hits.atk', rows: 2, missingRows: 0, uniqueValues: [4774.8, 4800] })
  })
  it.runIf(!ENGINE)('legacy attacker 仅经唯一 member 映射，owner 优先且前缀不救歧义', () => {
    const raw = {
      build: [{ member: 'Alice', agent_id: 1401 }, { member: 'Nangong Yu', agent_id: 1511 }],
      teamOrder: [],
      hits: [
        hit({ damage_owner_id: null, attacker: 'alice', skill_id: 1401001 }),
        hit({ damage_owner_id: null, attacker: 'Nangong Yu', skill_id: 1511001 }),
        hit({ damage_owner_id: null, attacker: 'enemy (main)', skill_id: 9999 }),
        hit({ damage_owner_id: null, attacker: 'Alic', skill_id: 1401002 }),
        hit({ damage_owner_id: 1511, attacker: 'Alice', skill_id: 1401001 }),
      ],
    }
    const out = collectRealityGroups(raw, { agents: ['1401', '1511'], top: 9 })
    expect(out.scanned).toBe(3)
    const alice = out.groups.find(g => g.agentId === '1401' && g.moveId === '1401001')
    const nangong = out.groups.find(g => g.agentId === '1511' && g.moveId === '1511001')
    const ownerFirst = out.groups.find(g => g.agentId === '1511' && g.moveId === '1401001')
    expect(alice?.identityBasis).toBe('observed:attacker-member')
    expect(nangong?.identityBasis).toBe('observed:attacker-member')
    expect(ownerFirst?.identityBasis).toBe('observed:damage_owner_id')
    expect(ownerFirst?.identityWarnings).toContain('skill-prefix-mismatch:1401≠1511')
    expect(out.rejected).toEqual(expect.arrayContaining([
      expect.objectContaining({ reason: 'unmatched-attacker-member', moveId: '9999' }),
      expect.objectContaining({ reason: 'unmatched-attacker-member', moveId: '1401002' }),
    ]))
    const conflict = collectRealityGroups({
      build: [{ member: 'Alice', agent_id: 1401 }, { member: 'alice', agent_id: 1511 }],
      hits: [hit({ damage_owner_id: null, attacker: 'ALICE', skill_id: 1401001 })],
    }, { agents: ['1401', '1511'], moves: ['1401001'] })
    expect(conflict.groups).toHaveLength(0)
    expect(conflict.scanned).toBe(0)
    expect(conflict.rejected[0].reason).toMatch(/^ambiguous-attacker-member:/)
    expect(conflict.identityGate).toEqual(expect.objectContaining({ candidates: 0, legacyOwnerNull: 1, attackerMemberResolved: 0 }))
    expect(conflict.identityGate.rejected[0].reason).toMatch(/^ambiguous-attacker-member:/)
    expect(noAuditableGroupsMessage(conflict)).toContain('legacy-owner-null')
    expect(noAuditableGroupsMessage(conflict)).toContain('build.member/teamOrder.member')
  })
  it.runIf(!ENGINE)('暴击/失衡/防御/增伤/抗性状态分组，null 与 anomaly 不混入', () => {
    const raw = { hits: [
      hit(), hit({ skill_id: 1001002, crit: 'Yes', crit_multiplier: 1.5 }),
      hit({ skill_id: 1001003, during_stun: 'Yes', stun_multiplier: 1.5 }),
      hit({ skill_id: 1001004, def_multiplier: 0.4 }), hit({ skill_id: 1001005, dmg_bonus_multiplier: 2.1 }),
      hit({ skill_id: 1001006, res_multiplier: 1.1 }), hit({ skill_id: 1001007, hit_split: 0 }),
      hit({ skill_id: 1001008, res_multiplier: null }), hit({ skill_id: 1001009, anomaly_proficiency_multiplier: 1 }),
    ] }
    const out = collectRealityGroups(raw, { agents: ['1001'], top: 9 })
    expect(out.groups.map(g => g.moveId).sort()).toEqual(['1001001', '1001002', '1001003', '1001004', '1001005', '1001006'])
    expect(out.rejected).toEqual(expect.arrayContaining([
      expect.objectContaining({ moveId: '1001007', reason: 'null-or-zero-hit_split' }),
      expect.objectContaining({ moveId: '1001008', reason: 'null-state:res_multiplier' }),
      expect.objectContaining({ moveId: '1001009', reason: 'anomaly-or-abloom' }),
    ]))
  })
  it.runIf(!ENGINE)('融合候选保守拒绝，top 取每角色正伤前三 moveId', () => {
    const rows = [1001001, 1001002, 1001003, 1001004].map((skill_id, index) => hit({ skill_id, damage: (index + 1) * 100, hit_split: 1 }))
    const out = collectRealityGroups({ hits: rows }, { agents: ['1001'], top: 3, fusionIds: new Set(['1001004']) })
    expect(out.selectedMoves).toEqual(['1001/1001001', '1001/1001002', '1001/1001003'])
    expect(out.rejected).toContainEqual(expect.objectContaining({ moveId: '1001004', reason: 'unreviewed-fusion-candidate' }))
  })
  it.runIf(!ENGINE)('技能等级使用 build 实际值并扣除命座，不默认全 Lv12', () => {
    const raw = { build: [
      { agent_id: '1001', cinema_level: 0, skills: 'basic=10,dodge=11,assist=12,special=9,chain=12' },
      { agent_id: '1002', cinema_level: 6, skills: 'basic=12,dodge=12,assist=12,special=12,chain=12' },
    ] }
    const plan = buildSkillLevelPlan(raw, ['1001', '1002'])
    expect(plan['1001'].base).toEqual({ basic: 10, dodge: 11, assist: 12, special: 9, chain: 12 })
    expect(plan['1002'].base.basic).toBe(12)
    expect(plan['1001'].labels).toContain('derived:damage-row-linear-level-scaling')
    expect(plan['1001'].labels).toContain('unproven:resource-and-daze-axis-not-rescaled')
    const positional = buildSkillLevelPlan({
      buildFields: { skills: 'the seven skill levels in game order basic;dodge;special;chain;ultimate;core;assist' },
      build: [{ agent_id: '1003', cinema_level: 6, skills: '10;11;9;12;13;7;14' }],
    }, ['1003'])
    expect(positional['1003'].actual).toEqual({ basic: 10, dodge: 11, special: 9, chain: 12, ultimate: 13, core: 7, assist: 14 })
    expect(positional['1003'].base.basic).toBe(10)
  })
  it.runIf(!ENGINE)('逐实例 stun 通道传行级 override 与 2/2.1 倍率，不改聚合覆盖率', () => {
    for (const multiplier of [2, 2.1]) {
      const base = {
        configStore: { enemy: { stunVuln: 1.5 } },
        adjustedResourceResult: { characters: [{ slot: 0, executions: [{ moveId: 'm', count: 2 }] }] },
        damagePanels: [{ stunDmgMultiplierBonus: multiplier === 2 ? 50 : 60, stunDmgMultiplierBonusAlways: 0, stunDmgMultiplierBonusCapAlways: 0 }],
        axisAllocation: {}, stunCoverage: 0.25, isAxis: false,
      } as never
      const built = perInstanceStunContext(base, { moveId: 'm', state: { stunned: true, stunMultiplier: multiplier } }, 0)
      expect(built.gap).toBeNull()
      const context = built.context!
      expect(context.isAxis).toBe(true)
      expect(context.axisAllocation).toEqual({ '0:m': { slot: 0, inAxisUnits: 2 } })
      expect(context.configStore.enemy.stunVuln).toBe(1.5)
      expect(built.labels).toContain('derived:per-instance-stunVulnBase=1.5')
      expect(context.stunCoverage).toBe(0.25)
      expect((base as any).configStore.enemy.stunVuln).toBe(1.5)
      expect((base as any).isAxis).toBe(false)
      expect(built.labels).toContain('observed:per-instance-stunMultiplier=' + multiplier)
    }
    const group = collectRealityGroups({ hits: [hit({ during_stun: 'Yes', stun_multiplier: 2.1 })] }, { agents: ['1001'], moves: ['1001001'] }).groups[0]
    const open = mergeEngineGroups([group], { results: [{ key: group.key, status: 'systematic-open', gap: 'state-mismatch:stun_override,stun_multiplier；逐实例 stun 已传入', engineRowId: 'row' }] })[0]
    expect(checkOpenEvidence({ groups: [open] }).ok).toBe(true)
    expect(open.openEvidence.rawEvidence).toEqual(expect.arrayContaining([
      expect.objectContaining({ columns: ['during_stun'], nonempty: 1, total: 1 }),
      expect.objectContaining({ columns: ['stun_multiplier'], nonempty: 1, total: 1 }),
    ]))
  })
  it.runIf(!ENGINE)('OPEN 证据门认结构而非 gap/ratio，缺列与引擎双证据会拒绝', () => {
    const raw = (column: string, nonempty: number, total = 2) => ({ scope: 'hits[test-group]', columns: [column], nonempty, total })
    const evidence = (extra: any = {}) => ({
      kind: 'missing-seam', missing: ['engine.execution.test'], reason: '缺明确执行通道，不能用总伤或拟合猜测',
      rawColumns: ['during_stun'], rawEvidence: [raw('during_stun', 2)],
      real: { n: 2, rowCalls: 0.3 }, engine: { rowCount: 1, resultCount: 1 }, ...extra,
    })
    const open = (openEvidence: any) => ({ key: 'g', agentId: '1', moveId: 'm', n: 2, status: 'systematic-open', ratio: 999, openEvidence })
    const complete = checkOpenEvidence({ groups: [open(evidence()), { key: 'ok', status: 'ok', ratio: 999 }] })
    expect(complete).toMatchObject({ ok: true, checked: 1 })
    expect(checkOpenEvidence({ groups: [open(evidence({ rawColumns: ['absent_raw_column'], rawEvidence: [raw('absent_raw_column', 0)] }))] }).ok).toBe(true)
    expect(checkOpenEvidence({ groups: [{ key: 'vague', n: 2, status: 'systematic-open', gap: 'something-open' }] }).ok).toBe(false)
    expect(checkOpenEvidence({ groups: [open(evidence({ kind: 'vague-open' }))] }).failures.join()).toContain('坏 kind')
    const stateEvidence = evidence({
      kind: 'state-mismatch', missing: ['engine.sameState.effective_def', 'engine.sameState.def_multiplier'],
      rawColumns: ['effective_def', 'def_multiplier'], rawEvidence: [raw('effective_def', 2), raw('def_multiplier', 1)],
    })
    expect(checkOpenEvidence({ groups: [open(stateEvidence)] }).ok).toBe(true)
    const missingStateColumn = { ...stateEvidence, rawEvidence: [raw('effective_def', 2)] }
    expect(checkOpenEvidence({ groups: [open(missingStateColumn)] }).failures.join()).toContain('def_multiplier')
    const engineEvidence = evidence({
      kind: 'engine-gap', missing: ['engine.damagePoolRows.direct', 'engine.bridge.result'],
      rawColumns: ['skill_id'], rawEvidence: [raw('skill_id', 2)], engine: { rowCount: 0, resultCount: 0 },
    })
    expect(checkOpenEvidence({ groups: [open(engineEvidence)] }).ok).toBe(true)
    expect(checkOpenEvidence({ groups: [open({ ...engineEvidence, real: {} })] }).failures.join()).toContain('real n')
    expect(checkOpenEvidence({ groups: [open({ ...engineEvidence, engine: {} })] }).failures.join()).toContain('row/result')
    const args = parseArgs(['--battle', 'B', '--agents', '1001', '--check-open'])
    expect(args.checkOpen).toBe(true)
    expect(args.check).toBe(false)
  })
  it.runIf(!ENGINE)('逐组 enemy 反事实只改克隆敌人上下文，保留 raw 覆盖与 OPEN 证据', () => {
    const sourceConfig: any = { enemy: { defense: 952.8, stunVuln: 1.5, damageResistances: { physical: -38 } } }
    const base = { configStore: sourceConfig } as DamagePoolContext
    const group: any = { state: { effectiveDefense: 762.24, defMultiplier: 0.5102041, resistanceMultiplier: 1.2 } }
    const state = { effectiveDefense: 609.79, defMultiplier: 0.5656, defDigits: 4, resistanceMultiplier: 1.38, resDigits: 2 }
    const built = enemyCounterfactualContext(base, { penFlat: 0, enemyDefFlatReduction: 0 }, group, { element: 'physical' }, state)
    expect(built.gap).toBeNull()
    const config: any = built.context!.configStore
    expect(config.enemy.defense).toBeCloseTo(1191.0039062628118, 10)
    expect(config.enemy.damageResistances.physical).toBeCloseTo(-20, 12)
    expect(config.enemy.stunVuln).toBe(1.5)
    expect(sourceConfig.enemy).toEqual({ defense: 952.8, stunVuln: 1.5, damageResistances: { physical: -38 } })
    expect(built.evidence.raw).toEqual({ effective_def: 762.24, def_multiplier: 0.5102041, res_multiplier: 1.2 })
    expect(built.evidence.defense.baseEffectiveDefense).toBe(609.79)
    expect(built.evidence.resistance.resistanceKey).toBe('physical')
    const unchanged = enemyCounterfactualContext(base, {}, { state: { effectiveDefense: 609.79, defMultiplier: 0.5656, resistanceMultiplier: 1.38 } }, { element: 'physical' }, state)
    expect(unchanged.context).toBeNull()
    expect(unchanged.gap).toBeNull()
    const real = collectRealityGroups({ hits: [hit()] }, { agents: ['1001'], moves: ['1001001'] }).groups[0]
    const open = mergeEngineGroups([real], { results: [{ key: real.key, status: 'systematic-open', gap: 'missing-seam:enemy-counterfactual-defense-calibration', engineRowId: 'row' }] })[0]
    expect(checkOpenEvidence({ groups: [open] }).ok).toBe(true)
    expect(open.openEvidence.rawEvidence).toEqual(expect.arrayContaining([
      expect.objectContaining({ columns: ['effective_def'], nonempty: 1, total: 1 }),
      expect.objectContaining({ columns: ['def_multiplier'], nonempty: 1, total: 1 }),
      expect.objectContaining({ columns: ['res_multiplier'], nonempty: 1, total: 1 }),
    ]))
  })
  it.runIf(!ENGINE)('state-split 只把证据完整组判不可比，insufficient 与其它 raw 不晋升', () => {
    const reality = collectRealityGroups({ hits: [
      hit({ time_s: 1, damage: 700, hit_split: 0.7 }),
      hit({ time_s: 2, damage: 500, hit_split: 0.5, crit: 'Yes', crit_multiplier: 1.5 }),
    ] }, { agents: ['1001'], moves: ['1001001'] })
    const ratios = [11.017836292152777, 1.01]
    const report = { groups: reality.groups.map((group, index) => mergeEngineGroups([group], { results: [{ key: group.key, status: 'ok', enginePerRowCall: group.realPerRowCall * ratios[index], engineRowId: 'row-' + index }] })[0]) }
    const front = { rawIndex: 10, resultSeq: 11, timeS: 1, officialGroupPath: '$.groups[0]', crit: false, stunned: false, damage: 700, hitSplit: 0.7, addedDamage: null }
    const tail = { rawIndex: 11, resultSeq: 12, timeS: 1.125, officialGroupPath: '$.groups[1]', crit: true, stunned: false, damage: 300, hitSplit: 0.3, addedDamage: 300 }
    const evidence = {
      format: 'added-damage-segments/1', check: { ok: true, marker: 'test-segment-gate' }, classificationCounts: { 'insufficient-evidence': 46 },
      reports: [{ reportPath: '.zc/reconcile/test.json', groups: [
        {
          reportPath: '.zc/reconcile/test.json', rawPath: '/tmp/segment.raw.json', officialJsonPath: '$.groups[0]', key: report.groups[0].key,
          classification: 'state-split-incomparable', reasons: ['same-cast-cross-state-added-tail-and-strict-subset-normalization'],
          frontRows: [front], ownAddedRows: [], crossStateTailEvidence: [{ window: 2, complementaryRows: [{ ...front, officialGroupPath: '$.groups[1]', crit: true }], addedTailRows: [{ ...tail, officialGroupPath: '$.groups[0]' }] }], moveStateCount: 2,
        },
        {
          reportPath: '.zc/reconcile/test.json', rawPath: '/tmp/segment.raw.json', officialJsonPath: '$.groups[1]', key: report.groups[1].key,
          classification: 'insufficient-evidence', reasons: ['insufficient'], frontRows: [], ownAddedRows: [tail], crossStateTailEvidence: [{ window: 2, addedTailRows: [tail] }],
        },
      ] }],
    }
    const gated = applySegmentComparability(report, { rawPath: '/tmp/segment.raw.json' }, evidence)
    expect(gated.groups[0].comparable).toBe(false)
    expect(gated.groups[0].ratio).toBeNull()
    expect(gated.groups[0].diagnosticRatio).toBe(ratios[0])
    expect(gated.groups[0].openEvidence.kind).toBe('state-split-incomparable')
    expect(gated.groups[0].openEvidence.segmentEvidence.frontRows[0]).toMatchObject({ rawIndex: 10, resultSeq: 11 })
    expect(gated.groups[0].openEvidence.segmentEvidence.otherStateAddedTailRows[0]).toMatchObject({ rawIndex: 11, officialGroupPath: '$.groups[1]', hitSplit: 0.3, addedDamage: 300 })
    expect(checkOpenEvidence(gated).ok).toBe(true)
    expect(gated.groups[1]).toBe(report.groups[1])
    expect(gated.groups[1].ratio).toBe(1.01)
    expect(gated.groups.filter((group: any) => Number.isFinite(group.ratio))).toHaveLength(1)
    expect(gated.segmentGate).toMatchObject({ incomparable: 1, insufficientEvidence: 1, promotedInsufficientEvidence: 0, evidenceInsufficientTotal: 46 })
    expect(applySegmentComparability(report, { rawPath: '/tmp/unmatched.raw.json' }, evidence)).toBe(report)
  })
  it.runIf(!ENGINE)('派生标签与 systematic-open 缺口保留，check 逐 moveId 而非队总', () => {
    const group = collectRealityGroups({ hits: [hit()] }, { agents: ['1001'], moves: ['1001001'] }).groups[0]
    const open = mergeEngineGroups([group], { results: [{ key: group.key, status: 'systematic-open', gap: 'missing-seam:test' }] })[0]
    expect(open.status).toBe('systematic-open')
    expect(open.gap).toBe('missing-seam:test')
    const ok = mergeEngineGroups([group], { results: [{ key: group.key, status: 'ok', enginePerRowCall: 998.9, labels: ['derived:test'] }] })[0]
    expect(ok.labels).toEqual(['derived:test'])
    expect(checkRegression({ selectedMoves: ['1001/1001001'], groups: [ok] } as never).ok).toBe(true)
    expect(checkRegression({ selectedMoves: ['1001/1001001', '1001/1001002'], groups: [ok] } as never).ok).toBe(false)
  })
})

function formulaState(formula: string) {
  const damageBody = /增伤乘区\(([^)]*)\)/.exec(formula)?.[1] ?? ''
  let damageBonusMultiplier = null as number | null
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
function poolFormulaAtk(row: any) {
  const matched = /攻击力区\(atk = ([\d,.]+)\)/.exec(String(row?.formula ?? ''))
  return matched ? Number(matched[1].replaceAll(',', '')) : null
}

function displayedEqual(actual: number, displayed: number | null, digits: number) {
  return displayed !== null && Math.abs(actual - displayed) <= 0.500001 * 10 ** (-digits)
}
function directRow(rows: any[], slot: number, moveId: string) {
  const prefix = `direct-${slot}-${moveId}`
  const matches = rows.filter(row => {
    const id = String(row.id)
    return String(row.type) === '直伤' && id.startsWith(prefix) && /^(?:-\d+)?(?:-table)?$/.test(id.slice(prefix.length))
  })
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

function perInstanceStunContext(baseContext: DamagePoolContext, group: any, slot: number) {
  if (!group.state.stunned) return { context: baseContext, labels: [] as string[], gap: null }
  const character = baseContext.adjustedResourceResult?.characters.find(row => row.slot === slot)
  const execution = character?.executions.find(row => String(row.moveId) === String(group.moveId))
  const inAxisUnits = Math.max(Number(execution?.count ?? 0), Number(execution?.totalTime ?? 0))
  if (!Number.isFinite(inAxisUnits) || inAxisUnits <= 0) return { context: null, labels: [] as string[], gap: 'missing-seam:per-instance-stun-execution-units' }
  const sourceConfig: any = baseContext.configStore
  const configStore = Object.assign(Object.create(Object.getPrototypeOf(sourceConfig)), sourceConfig)
  const panel: any = baseContext.damagePanels?.[slot]
  const cap = Number(panel?.stunDmgMultiplierBonusCapAlways ?? 0)
  const panelBonus = Number(panel?.stunDmgMultiplierBonus ?? 0) + Number(panel?.stunDmgMultiplierBonusAlways ?? 0)
  const effectiveBonus = cap > 0 ? Math.min(panelBonus, cap) : panelBonus
  // raw stun_multiplier 是最终有效倍率；Boss 基数要扣除引擎稍后重加的面板加成，避免 2.1 → 2.7。
  const stunVulnBase = Number(group.state.stunMultiplier) - effectiveBonus / 100
  configStore.enemy = { ...sourceConfig.enemy, stunVuln: stunVulnBase }
  const key = `${slot}:${group.moveId}`
  return {
    context: {
      ...baseContext, configStore, isAxis: true,
      axisAllocation: { [key]: { slot, inAxisUnits } },
    } as DamagePoolContext,
    labels: [`derived:per-instance-stunOverride=1@${key}`, `observed:per-instance-stunMultiplier=${group.state.stunMultiplier}`, `derived:per-instance-stunVulnBase=${stunVulnBase}`],
    gap: null,
  }
}
function enemyCounterfactualContext(baseContext: DamagePoolContext, panel: any, group: any, row: any, state: any) {
  const rawDefense = Number(group.state.effectiveDefense)
  const rawDefMultiplier = Number(group.state.defMultiplier)
  const rawResistance = Number(group.state.resistanceMultiplier)
  const needsDefense = state.effectiveDefense === null
    || Math.abs(state.effectiveDefense - rawDefense) > 0.00001 * Math.max(1, rawDefense)
    || !displayedEqual(rawDefMultiplier, state.defMultiplier, state.defDigits)
  const needsResistance = !displayedEqual(rawResistance, state.resistanceMultiplier, state.resDigits)
  if (!needsDefense && !needsResistance) return { context: null, gap: null, labels: [] as string[], evidence: null }
  if ((needsDefense && (!Number.isFinite(rawDefense) || rawDefense < 0 || !Number.isFinite(rawDefMultiplier)))
    || (needsResistance && !Number.isFinite(rawResistance))) {
    return { context: null, gap: 'missing-seam:enemy-counterfactual-raw-fields', labels: [] as string[], evidence: null }
  }
  const sourceConfig: any = baseContext.configStore
  const configStore = Object.assign(Object.create(Object.getPrototypeOf(sourceConfig)), sourceConfig)
  const enemy = { ...sourceConfig.enemy }
  const evidence: any = {
    raw: { effective_def: rawDefense, def_multiplier: rawDefMultiplier, res_multiplier: rawResistance },
    defense: null,
    resistance: null,
  }
  const labels: string[] = []
  if (needsDefense) {
    const baseDefense = Number(sourceConfig.enemy?.defense)
    const flatDefense = Number(panel?.penFlat ?? 0) + Number(panel?.enemyDefFlatReduction ?? 0)
    const currentEffectiveDefense = Number(state.effectiveDefense)
    const denominator = currentEffectiveDefense + flatDefense
    if (!Number.isFinite(baseDefense) || baseDefense <= 0 || !Number.isFinite(denominator) || denominator <= 0) {
      return { context: null, gap: 'missing-seam:enemy-counterfactual-defense-calibration', labels: [] as string[], evidence: null }
    }
    // 只用当前引擎行的有效防御校准斜率；最终 raw 状态仍由公开伤害池重算验证，不后乘池行。
    const enemyDefense = baseDefense * (rawDefense + flatDefense) / denominator
    if (!Number.isFinite(enemyDefense) || enemyDefense < 0) return { context: null, gap: 'missing-seam:enemy-counterfactual-defense-calibration', labels: [] as string[], evidence: null }
    enemy.defense = enemyDefense
    evidence.defense = { baseEnemyDefense: baseDefense, flatDefense, baseEffectiveDefense: currentEffectiveDefense, enemyDefense }
    labels.push(`derived:enemyCounterfactual.enemyDefense=${enemyDefense}`)
  }
  if (needsResistance) {
    const element = String(row.element ?? '')
    const resistanceKey = resolveStatElement(element) ?? ''
    const baseResistances = { ...(sourceConfig.enemy?.damageResistances ?? {}) }
    const baseEnemyResistance = enemyResistanceOf(baseResistances, element)
    // 抗性三通道在 core 单源中线性叠加；只校准敌人上下文基数，面板/执行级减抗仍由原管线消费。
    const enemyResistance = baseEnemyResistance + 100 * (Number(state.resistanceMultiplier) - rawResistance)
    if (!Number.isFinite(enemyResistance)) return { context: null, gap: 'missing-seam:enemy-counterfactual-resistance-calibration', labels: [] as string[], evidence: null }
    enemy.damageResistances = { ...baseResistances, [resistanceKey]: enemyResistance }
    evidence.resistance = { element, resistanceKey, baseEnemyResistance, baseMultiplier: Number(state.resistanceMultiplier), enemyResistance }
    labels.push(`derived:enemyCounterfactual.damageResistances.${resistanceKey}=${enemyResistance}`)
  }
  configStore.enemy = enemy
  return {
    context: { ...baseContext, configStore } as DamagePoolContext,
    gap: null,
    labels,
    evidence,
  }
}
function directState(row: any) {
  return {
    ...formulaState(String(row.formula ?? '')),
    stunOverride: Number(row.stunCoverage),
    stunMultiplier: Number(row.stunAppliedMult),
  }
}
async function engineProbe(request: any) {
  let config: any
  let catalog: any
  let buildAlignment = 'pack'
  if (request.mode === 'battle') {
    const fixture: any = extractFixture(request.dir)
    buildAlignment = fixture.buildAlignment
    const team = fixture.team.map((slot: any) => ({ agentId: String(slot.agentId), cinemaLevel: slot.cinemaLevel }))
    const harness = await setupHarness(team, { productionBasicWeights: true, recommendedBuild: true, fixtures: 'product' })
    config = harness.config
    catalog = harness.catalog
    for (const source of fixture.team) {
      const slot = config.team[source.slot]
      slot.wEngineId = source.wEngineId
      slot.wEngineModLevel = source.wEngineModLevel
      slot.driveDisc = structuredClone(source.driveDisc)
      slot.chainCountPerStun = chainBaselineFor(catalog.getAgent(String(source.agentId))?.specialty)
    }
    if (Number.isFinite(fixture.enemy.defense)) config.enemy.defense = fixture.enemy.defense
  } else {
    const harness = await setupHarness([])
    config = harness.config
    catalog = harness.catalog
    const adapted = adaptRunReplay(JSON.parse(readFileSync(request.configPath, 'utf8')), JSON.parse(readFileSync(request.replayPath, 'utf8')))
    applyRunReplayToConfigStore(adapted, config)
    config.syncTeammateBuffsFromTeam()
    setInteractionOverrides(adapted.interactionOverrides)
  }
  const skillApplication = applyActualSkillLevels(catalog, request.skillPlans)
  config.setMechanicSetting('stunVuln.noAxisVulnShare', 0)
  const calc = useResourceCalc() as any
  const baseRows = calc.damagePoolRows.value as any[]
  const baseContext = calc.damagePoolContext.value as DamagePoolContext
  const results = []
  for (const group of request.groups) {
    const labels = ['engine:store→useResourceCalc→damagePoolContextWithPanels→buildDamagePoolRows', 'unproven:engine-row-is-automatic-loop-not-replayed-real-cast']
    const slot = config.team.find((row: any) => String(row.agentId) === String(group.agentId))?.slot
    if (slot === undefined) { results.push({ key: group.key, status: 'systematic-open', gap: 'missing-engine-slot' }); continue }
    const found = directRow(baseRows, slot, group.moveId)
    if (!found.row) { results.push({ key: group.key, status: 'systematic-open', gap: `engine-direct-row-count=${found.count}` }); continue }
    if (baseContext.isAxis) {
      results.push({ key: group.key, status: 'systematic-open', gap: 'missing-seam:axis 行需显式轴外执行块，noAxisVulnShare 不适用', engineRowId: found.row.id }); continue
    }
    if (Math.abs(group.state.damageTakenMultiplier - 1) > 1e-9 || Math.abs(group.state.finalMultiplier - 1) > 1e-9) {
      results.push({ key: group.key, status: 'systematic-open', gap: 'missing-seam:dmg_taken/final_multiplier 非同态通道', engineRowId: found.row.id }); continue
    }
    const panels = baseContext.damagePanels.map(panel => structuredClone(panel))
    const panel: any = panels[slot]
    if (!panel) { results.push({ key: group.key, status: 'systematic-open', gap: 'missing-damage-panel', engineRowId: found.row.id }); continue }
    for (const key of Object.keys(panel)) if (/critRate/i.test(key)) panel[key] = group.state.crit ? 100 : 0
    labels.push(group.state.crit ? 'derived:counterfactual-panel-critRate=100' : 'derived:counterfactual-panel-critRate=0', 'derived:noAxisVulnShare=0')
    const perInstance = perInstanceStunContext(baseContext, group, slot)
    if (!perInstance.context) { results.push({ key: group.key, status: 'systematic-open', gap: perInstance.gap, engineRowId: found.row.id, labels }); continue }
    labels.push(...perInstance.labels)
    const stunContext = perInstance.context
    const rebuild = (counterfactualContext: DamagePoolContext = stunContext) => {
      const context = calc.damagePoolContextWithPanels(panels, counterfactualContext)
      context.noAxisVulnShare = 0
      return directRow(buildDamagePoolRows(context), slot, group.moveId).row
    }
    let row = rebuild()
    if (!row) { results.push({ key: group.key, status: 'systematic-open', gap: 'engine-row-lost-after-panel-rebuild', engineRowId: found.row.id }); continue }
    let state = directState(row)
    if (state.damageBonusMultiplier === null || state.effectiveDefense === null || state.resistanceMultiplier === null) {
      results.push({ key: group.key, status: 'systematic-open', gap: 'missing-seam:引擎 formula 缺防御/增伤/抗性状态证据', engineRowId: row.id }); continue
    }
    if (Math.abs(state.damageBonusMultiplier - group.state.damageBonusMultiplier) > 0.00005) {
      const delta = (group.state.damageBonusMultiplier - state.damageBonusMultiplier) * 100
      panel.dmgBonus = Number(panel.dmgBonus ?? 0) + delta
      labels.push(`derived:panel.dmgBonusΔ=${delta}`)
      row = rebuild()
      state = directState(row)
    }
    let enemyCounterfactual: any = null
    const enemySeam = enemyCounterfactualContext(perInstance.context, panel, group, row, state)
    if (enemySeam.gap) {
      results.push({ key: group.key, status: 'systematic-open', gap: enemySeam.gap, engineRowId: row.id, engineState: state, labels }); continue
    }
    if (enemySeam.context) {
      row = rebuild(enemySeam.context)
      if (!row) { results.push({ key: group.key, status: 'systematic-open', gap: 'engine-row-lost-after-panel-rebuild', engineRowId: found.row.id, labels }); continue }
      state = directState(row)
      labels.push(...enemySeam.labels)
      enemyCounterfactual = {
        ...enemySeam.evidence,
        engine: { effective_def: state.effectiveDefense, def_multiplier: state.defMultiplier, res_multiplier: state.resistanceMultiplier },
      }
    }
    const gaps: string[] = []
    if (state.damageBonusMultiplier === null || Math.abs(state.damageBonusMultiplier - group.state.damageBonusMultiplier) > 0.00005) gaps.push('dmg_bonus_multiplier')
    if (state.effectiveDefense === null || Math.abs(state.effectiveDefense - group.state.effectiveDefense) > 0.00001 * Math.max(1, group.state.effectiveDefense)) gaps.push('effective_def')
    if (!displayedEqual(group.state.defMultiplier, state.defMultiplier, state.defDigits)) gaps.push('def_multiplier')
    if (!displayedEqual(group.state.resistanceMultiplier, state.resistanceMultiplier, state.resDigits)) gaps.push('res_multiplier')
    if (group.state.stunned) {
      if (!Number.isFinite(state.stunOverride) || Math.abs(state.stunOverride - 1) > 1e-9) gaps.push('stun_override')
      if (!Number.isFinite(state.stunMultiplier) || Math.abs(state.stunMultiplier - group.state.stunMultiplier) > 1e-9) gaps.push('stun_multiplier')
    } else if (Math.abs(Number(row.stunAppliedMult ?? 0) - Number(row.stunAlwaysMult ?? -1)) > 1e-9) gaps.push('non-stun stunAppliedMult≠stunAlwaysMult')
    if (group.state.crit) {
      if (!displayedEqual(group.state.critMultiplier, state.critMultiplier, state.critDigits)) gaps.push('crit_multiplier')
    } else if (state.critRate !== 0) gaps.push('critRate≠0')
    const enemyEvidence = enemyCounterfactual ? { enemyCounterfactual } : {}
    if (gaps.length) {
      const suffix = enemyCounterfactual
        ? `${group.state.stunned ? '逐实例 stun 与 ' : ''}逐组 enemy 反事实已重算；剩余字段不同态，不猜`
        : group.state.stunned ? '逐实例 stun 已传入；剩余字段不同态，不猜' : '缺逐组 def/res 反事实 seam 时不猜'
      results.push({ key: group.key, status: 'systematic-open', gap: `state-mismatch:${gaps.join(',')}；${suffix}`, engineRowId: row.id, engineState: state, labels, ...enemyEvidence }); continue
    }
    const liveAtkSample = request.mode === 'battle' && request.battle === '2026-11-30/Battle 3' && buildAlignment === 'observed' && String(group.agentId) === '1171' && String(group.moveId) === '1171017' && !group.state.stunned && Object.keys(enemyEvidence).length === 0
    if (liveAtkSample) {
      const rawAtk = group.rawLiveAtk
      const seam = 'extractFixture→damagePoolContextWithPanels.damagePanels[slot=' + slot + '].atk→buildDamagePoolRows[direct].formula.攻击力区'
      const rejectLiveAtk = (detail: string) => {
        results.push({ key: group.key, status: 'systematic-open', gap: 'missing-seam:live-atk:' + detail + '；' + seam, engineRowId: row.id, engineState: state, labels, ...enemyEvidence })
      }
      if (!rawAtk || rawAtk.rows !== group.n || rawAtk.missingRows > 0) {
        rejectLiveAtk('raw-hits-atk-incomplete:rows=' + (rawAtk?.rows ?? 0) + ',n=' + group.n + ',missingRows=' + (rawAtk?.missingRows ?? group.n))
        continue
      }
      if (!Array.isArray(rawAtk.uniqueValues) || rawAtk.uniqueValues.length !== 1 || !Number.isFinite(rawAtk.uniqueValues[0])) {
        rejectLiveAtk('raw-hits-atk-nonhomogeneous:values=' + JSON.stringify(rawAtk.uniqueValues ?? []))
        continue
      }
      const liveAtk = Number(rawAtk.uniqueValues[0])
      const basePanelContext = calc.damagePoolContextWithPanels(panels, stunContext) as DamagePoolContext
      const baseContextPanelAtk = Number(basePanelContext.damagePanels?.[slot]?.atk)
      const basePoolFormulaAtk = poolFormulaAtk(row)
      const livePanels = panels.map(item => structuredClone(item))
      const livePanel: any = livePanels[slot]
      livePanel.atk = liveAtk
      const liveContext = calc.damagePoolContextWithPanels(livePanels, stunContext) as DamagePoolContext
      const liveRows = buildDamagePoolRows(liveContext) as any[]
      const liveFound = directRow(liveRows, slot, group.moveId)
      if (!liveFound.row) { rejectLiveAtk('engine-direct-row-count=' + liveFound.count); continue }
      const liveRow = liveFound.row
      const liveContextPanelAtk = Number(liveContext.damagePanels?.[slot]?.atk)
      const livePoolFormulaAtk = poolFormulaAtk(liveRow)
      if (Math.abs(liveContextPanelAtk - liveAtk) > 1e-7 || livePoolFormulaAtk === null || Math.abs(livePoolFormulaAtk - liveAtk) > 0.005) {
        rejectLiveAtk('panel-not-propagated:raw=' + liveAtk + ',contextPanel=' + liveContextPanelAtk + ',poolFormula=' + livePoolFormulaAtk)
        continue
      }
      const baseEnginePerRowCall = Number(row.perDamage)
      const liveEnginePerRowCall = Number(liveRow.perDamage)
      const liveAtkCounterfactual = {
        kind: 'live-panel-atk-counterfactual', scope: 'diagnostic-only', seam,
        raw: { ...rawAtk, value: liveAtk },
        base: { panelAtk: Number(panel.atk), contextPanelAtk: baseContextPanelAtk, poolRowFormulaAtk: basePoolFormulaAtk, perDamage: Number(row.perDamage), enginePerRowCall: baseEnginePerRowCall, ratio: baseEnginePerRowCall / group.realPerRowCall },
        live: { panelAtk: Number(livePanel.atk), contextPanelAtk: liveContextPanelAtk, poolRowFormulaAtk: livePoolFormulaAtk, perDamage: Number(liveRow.perDamage), enginePerRowCall: liveEnginePerRowCall, ratio: liveEnginePerRowCall / group.realPerRowCall },
        realPerRowCall: group.realPerRowCall,
        provenance: ['observed:raw.hits.atk', 'derived:diagnostic-cloned-panel.atk→public-damage-pool', 'unproven:attacker_stat_sources/other_modifiers=null;buff-name-not-inferred', 'unproven:no-independent-third-aligned-sample;not-production'],
      }
      labels.push('derived:diagnostic-live-panel-atk-not-production', 'observed:raw.hits.atk')
      results.push({ key: group.key, status: 'ok', enginePerRowCall: liveEnginePerRowCall, engineRowId: String(liveRow.id), engineState: state, labels, ...enemyEvidence, liveAtkCounterfactual })
      continue
    }
    results.push({ key: group.key, status: 'ok', enginePerRowCall: Number(row.perDamage), engineRowId: String(row.id), engineState: state, labels, ...enemyEvidence })
  }
  setInteractionOverrides(null)
  return {
    enginePath: 'setupHarness/store→useResourceCalc；damagePoolContextWithPanels→buildDamagePoolRows（同引擎）',
    buildAlignment,
    labels: ['derived:counterfactual-state-panels', 'unproven:no-real-cast-axis', `skillApplication=${JSON.stringify(skillApplication)}`],
    results,
  }
}

describe('singleHitReconcile 实机引擎桥', () => {
  it.runIf(ENGINE)('公开 store/useResourceCalc 逐组同态重算', async () => {
    const request = JSON.parse(readFileSync(REQUEST, 'utf8'))
    const output = await engineProbe(request)
    console.log('---SINGLE-HIT-RECONCILE-JSON---')
    console.log(JSON.stringify(output))
    console.log('---SINGLE-HIT-RECONCILE-END---')
    expect(output.results).toHaveLength(request.groups.length)
  }, 120000)
})
