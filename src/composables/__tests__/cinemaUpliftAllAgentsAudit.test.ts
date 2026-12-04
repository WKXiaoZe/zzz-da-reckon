/**
 * 全库命座可观察效果审计（candidate）。
 *
 * @zc-candidate engine-cinema-observability-2026-12-04
 *
 * 复用 analyzeCinemaUplift 的实际相邻帧差分，不根据 spec 文案推测生效。
 * attributeFastPath=false：每条都走完整轴，避免静态快路掩盖生产机制未接入。
 * promotion_blocked 是技术停止门，不是 24 个已证实 bug；未证明 ≠ 已证伪。
 * 能用生产代码修复的真实缺口必须退 U 并修复，不得登记成 I 豁免；只有机制上不可能影响或有明确饱和口径的零读数才可登记 I。
 * 本文件只保证审计覆盖完整并输出 unimplemented；停止门未闭合前不晋升为生产硬门。
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { withAnalysisScenario } from '@/composables/analysisScenario'
import { analyzeCinemaUplift, type CinemaUpliftRow } from '@/composables/cinemaUplift'

const catalogData = JSON.parse(readFileSync(new URL('../../../public/static/catalog.json', import.meta.url), 'utf8'))
const agentIds: string[] = (catalogData.agents ?? []).map((a: { id: number | string }) => String(a.id))
const constellations: Record<string, { cinemas?: { cinema: number; status?: string }[] }> =
  JSON.parse(readFileSync(new URL('../../../public/static/character-constellations.json', import.meta.url), 'utf8')).characters ?? {}

function declaresImplemented(agentId: string, cinema: number): boolean {
  const entry = (constellations[agentId]?.cinemas ?? []).find(c => c.cinema === cinema)
  return String(entry?.status ?? '').startsWith('implemented')
}

interface Offender {
  agentId: string
  to: number
  gainPct: number
  continuousPct: number | null
  initialStunCount: number
  maxMetricDelta: number
  breakdownTier: string
  newRowCount: number
  changedFields: string[]
  ultDelta: number
}

const rowsByAgent = new Map<string, CinemaUpliftRow>()
const initialStunByAgent = new Map<string, number>()

interface IntentionalZeroDeclaration {
  agentId: string
  to: number
  fields: string[]
  reason: string
  falsifiedIf: string
}

const intentionalZeroDeclarations: IntentionalZeroDeclaration[] = [
  {
    agentId: '1031', to: 4, fields: ['changedFields', 'breakdown.newRowCount', 'gainPct'],
    reason: '该资源在妮可C4下不可能影响伤害，因为仅扩大能量场直径3米，当前引擎没有范围命中判定，倍率与执行次数均不变',
    falsifiedIf: '若出现范围导致的命中数变化，或声明字段任一非零，则本声明被证伪',
  },
  {
    agentId: '1131', to: 1, fields: ['changedFields', 'gainPct'],
    reason: '该资源在苍角C1默认满覆盖轴下不可能影响伤害，因为刃旗与团膳增益已全程覆盖，延长8秒没有新的生效窗口',
    falsifiedIf: '若出现增益失效窗口或覆盖率小于1时的面板/伤害差分，则本声明被证伪',
  },
  {
    agentId: '1141', to: 4, fields: ['changedFields', 'breakdown.newRowCount', 'gainPct'],
    reason: '该资源在莱卡恩C4下不可能影响伤害，因为只提供受击护盾与抗打断，不给出招倍率、面板或执行次数',
    falsifiedIf: '若出现护盾以外的进攻面板、执行行或伤害变化，则本声明被证伪',
  },
  {
    agentId: '1421', to: 4, fields: ['changedFields', 'breakdown.newRowCount', 'gainPct'],
    reason: '该资源在潘引壶C4下不可能影响伤害，因为只提高治疗量并提供储粮代偿回复，不改变进攻面板或招式',
    falsifiedIf: '若出现治疗量以外的进攻面板、执行行或伤害变化，则本声明被证伪',
  },
  {
    agentId: '1041', to: 4, fields: ['changedFields', 'breakdown.newRowCount', 'gainPct'],
    reason: '该资源在11号C4下不可能影响伤害，因为火力镇压期间只提供抗打断、受伤降低与无敌，不改变出招倍率',
    falsifiedIf: '若出现防御效果以外的进攻面板、执行行或伤害变化，则本声明被证伪',
  },
  {
    agentId: '1111', to: 2, fields: ['changedFields', 'breakdown.newRowCount', 'gainPct'],
    reason: '该资源在安东C2下不可能影响伤害，因为进入爆发状态只获得或刷新护盾，不提供进攻属性',
    falsifiedIf: '若出现护盾以外的进攻面板、执行行或伤害变化，则本声明被证伪',
  },
  {
    agentId: '1121', to: 1, fields: ['changedFields', 'breakdown.newRowCount', 'gainPct'],
    reason: '该资源在本C1下不可能影响伤害，因为格挡成功只降低攻击者造成的伤害，不改变本的出招或进攻面板',
    falsifiedIf: '若出现受伤降低以外的进攻面板、执行行或伤害变化，则本声明被证伪',
  },
  {
    agentId: '1271', to: 1, fields: ['changedFields', 'gainPct'],
    reason: '该资源在赛斯C1默认shieldCoverage=1下不可能影响伤害，因为护盾量不影响出招，守望者异常精通在盾失效前已满覆盖',
    falsifiedIf: '若出现shieldCoverage小于1的失效窗口内异常精通或伤害差分，则本声明被证伪',
  },
  {
    agentId: '1281', to: 6, fields: ['breakdown.newRowCount', 'gainPct'],
    reason: '该资源在派派C6默认秒接下砸且动力恒满轴下不可能影响伤害，因为动力持续12秒已不断档，引擎转持续上限也不是下砸的约束',
    falsifiedIf: '若出现C5因持续上限提前下砸、C6新增旋转命中或动力断档后的伤害差分，则本声明被证伪',
  },
]

describe('I类有意零声明（必须能写出反例）', () => {
  for (const declaration of intentionalZeroDeclarations) {
    const key = declaration.agentId + ':C' + declaration.to
    it(key + ' 粒度化字段与证伪条件', () => {
      expect(declaration.fields.length).toBeGreaterThan(0)
      expect(declaration.reason).toContain('不可能影响伤害，因为')
      expect(declaration.falsifiedIf).toMatch(/^若出现/);
      expect(declaration.falsifiedIf).toContain('则本声明被证伪')
    })
  }
})

const targetedEvidence = new Map<string, string>()

type TargetedEntry = CinemaUpliftRow['entries'][number]
type TargetedTeam = Parameters<typeof setupHarness>[0]

async function analyzeTargeted(
  to: number,
  team: TargetedTeam,
  slot = 0,
  mechanicSettings: Record<string, number> = {},
): Promise<TargetedEntry> {
  const { config } = await setupHarness(team)
  for (const [id, value] of Object.entries(mechanicSettings)) config.setMechanicSetting(id, value)
  const calc = useResourceCalc()
  const targetStunCount = calc.stunPoolResult.value?.stunCount ?? 4
  const rows = await withAnalysisScenario(scenario => analyzeCinemaUplift(scenario, {
    targetStunCount,
    slots: [slot],
    maxLevel: to,
    frontier: false,
    freeform: false,
    attributeFastPath: false,
  }))
  return rows[0].entries[to - 1]
}

function metricDelta(entry: TargetedEntry, key: string): number {
  return entry.metrics.find(m => m.key === key)?.delta ?? 0
}

function recordTargeted(
  agentId: string,
  to: number,
  entry: TargetedEntry,
  condition: string,
  failureReading: string,
  observed: boolean,
  reading: string,
): void {
  const key = agentId + ':C' + to
  console.log('CINEMA_CONTEXT_FIXTURE ' + JSON.stringify({ key, condition, failureReading, reading, warn: entry.warn }))
  expect(observed, key + '；条件：' + condition + '；若条件不成立：' + failureReading).toBe(true)
  expect(entry.warn, key + ' 定向上下文中不应再是 unimplemented').not.toBe('unimplemented')
  targetedEvidence.set(key, condition + ' => ' + reading)
}

describe('命座定向上下文夹具（一条夹具只判一条）', () => {
  it('1411 C4：parryCount=6 生成支援突击行，执行/伤害必须移动', async () => {
    const e = await analyzeTargeted(4, [{ agentId: '1411', cinemaLevel: 0, parryCount: 6, dodgeCounterCount: 0 }])
    const moved = Math.abs(e.breakdown.execPct) > 1e-9 || Math.abs(e.gainPct) > 1e-9
    recordTargeted('1411', 4, e, 'parryCount=6 => cfg.assistFollowUpMoveId 与支援突击行存在', '支援突击行缺失时 execPct/gainPct 均0', moved, 'execPct=' + e.breakdown.execPct + ';gainPct=' + e.gainPct)
  })

  it('1311 C4：异常队友简在场，积蓄指标必须移动', async () => {
    const e = await analyzeTargeted(4, [{ agentId: '1311', cinemaLevel: 0 }, { agentId: '1261', cinemaLevel: 0 }])
    const delta = metricDelta(e, 'anomBuildUp')
    recordTargeted('1311', 4, e, '1261为异常队友 => C4积蓄效率有接收者', '单角色时 anomBuildUp Δ=0', Math.abs(delta) > 1e-9, 'anomBuildUpΔ=' + delta)
  })

  it('1211 C1：强攻队友比利接收核心穿透，伤害/属性分解必须移动', async () => {
    const e = await analyzeTargeted(1, [{ agentId: '1081', cinemaLevel: 0 }, { agentId: '1211', cinemaLevel: 0 }], 1)
    const moved = Math.abs(e.breakdown.attrPct) > 1e-9 || Math.abs(e.gainPct) > 1e-9
    recordTargeted('1211', 1, e, '1081为队友 => 核心穿透与C1放大作用于队友', '丽娜单角色排除自己时 attrPct/gainPct 均0', moved, 'attrPct=' + e.breakdown.attrPct + ';gainPct=' + e.gainPct)
  })

  it('1151 C6：队友强特存在，必须新增小猪炸弹执行行', async () => {
    const e = await analyzeTargeted(6, [{ agentId: '1151', cinemaLevel: 0 }, { agentId: '1081', cinemaLevel: 0 }])
    recordTargeted('1151', 6, e, '1081提供队友强特次数 => C6炸彈有触发源', '单角色 teammateExSpecialTotal=0 时 newRowCount=0', e.breakdown.newRowCount > 0, 'newRowCount=' + e.breakdown.newRowCount + ';gainPct=' + e.gainPct)
  })

  it('1161 C4：队友+后场占比0.5，能量指标必须移动', async () => {
    const e = await analyzeTargeted(4, [{ agentId: '1151', cinemaLevel: 0 }, { agentId: '1161', cinemaLevel: 0 }], 1, { 'lighter.backstageRatio': 0.5 })
    const delta = metricDelta(e, 'energyTotal')
    recordTargeted('1161', 4, e, '1151为前场队友且backstageRatio=0.5 => C4回能/效率有接收者', '单角色无队友时 energyTotal Δ=0', Math.abs(delta) > 1e-9, 'energyTotalΔ=' + delta)
  })

  it('1461 C4：同阵营比利激活额外能力，终结增伤与喧响效率字段必须出现', async () => {
    const e = await analyzeTargeted(4, [{ agentId: '1461', cinemaLevel: 0 }, { agentId: '1081', cinemaLevel: 0 }])
    const moved = e.changedFields.includes('skillDmgBonus__ultimate') && e.changedFields.includes('decibelGainEfficiency')
    recordTargeted('1461', 4, e, '1081同属新艾利都防卫军 => additionalAbilityActive=1', '单角色额外能力关闭时 changedFields=[]', moved, 'changedFields=' + e.changedFields.join(','))
  })

  it('1421 C1：命破队友真斗接收气绝增伤，伤害/属性分解必须移动', async () => {
    const e = await analyzeTargeted(1, [{ agentId: '1421', cinemaLevel: 0 }, { agentId: '1441', cinemaLevel: 0 }])
    const moved = Math.abs(e.breakdown.attrPct) > 1e-9 || Math.abs(e.gainPct) > 1e-9
    recordTargeted('1421', 1, e, '1441为命破队友且失衡锁>0 => 气绝增伤有接收者', '单角色无接收者时 attrPct/gainPct 均0', moved, 'attrPct=' + e.breakdown.attrPct + ';gainPct=' + e.gainPct)
  })

  it('1421 C6：命破队友真斗接收贯穿力，伤害/属性分解必须移动', async () => {
    const e = await analyzeTargeted(6, [{ agentId: '1421', cinemaLevel: 0 }, { agentId: '1441', cinemaLevel: 0 }])
    const moved = Math.abs(e.breakdown.attrPct) > 1e-9 || Math.abs(e.gainPct) > 1e-9
    recordTargeted('1421', 6, e, '1441为队友 => C6贯穿力比例/上限有接收者', '单角色无接收者时 attrPct/gainPct 均0', moved, 'attrPct=' + e.breakdown.attrPct + ';gainPct=' + e.gainPct)
  })

  it('1011 C4：电属性队友格莉丝接收电荷传导，能量指标必须移动', async () => {
    const e = await analyzeTargeted(4, [{ agentId: '1011', cinemaLevel: 0 }, { agentId: '1181', cinemaLevel: 0 }])
    const delta = metricDelta(e, 'energyTotal')
    recordTargeted('1011', 4, e, '1181为电属性队友 => 连携/终结触发C4电荷传导', '无电属性队友时 energyTotal Δ=0', Math.abs(delta) > 1e-9, 'energyTotalΔ=' + delta)
  })

  it('1271 C4：parryCount=6 生成招架支援行，失衡指标必须移动', async () => {
    const e = await analyzeTargeted(4, [{ agentId: '1271', cinemaLevel: 0, parryCount: 6, dodgeCounterCount: 0 }, { agentId: '1241', cinemaLevel: 0 }])
    const delta = metricDelta(e, 'stunBuildUp')
    recordTargeted('1271', 4, e, 'parryCount=6 => defensiveAssistMoveId与招架支援行存在', '招架支援行缺失时 stunBuildUp Δ=0', Math.abs(delta) > 1e-9, 'stunBuildUpΔ=' + delta)
  })

  it('1351 C1：强攻奥菲丝激活额外能力，困迹暴击字段必须出现', async () => {
    const e = await analyzeTargeted(1, [{ agentId: '1351', cinemaLevel: 0 }, { agentId: '1301', cinemaLevel: 0 }, { agentId: '1271', cinemaLevel: 0 }])
    recordTargeted('1351', 1, e, '1301为强攻队友 => additionalAbilityActive=1', '单角色额外能力关闭时 critRate不变', e.changedFields.includes('critRate'), 'changedFields=' + e.changedFields.join(','))
  })

  it('1661 C6：队友提供前台命中，强化追加攻击伤害必须移动', async () => {
    const e = await analyzeTargeted(6, [{ agentId: '1661', cinemaLevel: 0 }, { agentId: '1081', cinemaLevel: 0 }])
    const moved = Math.abs(e.breakdown.execPct) > 1e-9 || Math.abs(e.gainPct) > 1e-9
    recordTargeted('1661', 6, e, '1081提供teammateFrontlineSeconds => 幕后协奏/震律齐鸣有触发载体', '单角色aftershockCount=0时 execPct/gainPct 均0', moved, 'execPct=' + e.breakdown.execPct + ';gainPct=' + e.gainPct)
  })

  it('1651 C4：派派提供异属性异常且失衡>0，必须新增C4掣电行', async () => {
    const e = await analyzeTargeted(4, [{ agentId: '1651', cinemaLevel: 0 }, { agentId: '1281', cinemaLevel: 0 }])
    recordTargeted('1651', 4, e, '1281提供异属性异常 => disorderDamage>0，且stunCount锁>0', '单角色无紊乱基底时 newRowCount=0', e.breakdown.newRowCount > 0, 'newRowCount=' + e.breakdown.newRowCount + ';gainPct=' + e.gainPct)
  })

  it('1081 C2：dodgeCounterCount=6 生成闪反行，执行/伤害必须移动', async () => {
    const e = await analyzeTargeted(2, [{ agentId: '1081', cinemaLevel: 0, parryCount: 0, dodgeCounterCount: 6 }])
    const moved = Math.abs(e.breakdown.execPct) > 1e-9 || Math.abs(e.gainPct) > 1e-9
    recordTargeted('1081', 2, e, 'dodgeCounterCount=6 => moveId 1081005闪反行存在', '默认无闪反行时 execPct/gainPct 均0', moved, 'execPct=' + e.breakdown.execPct + ';gainPct=' + e.gainPct)
  })
})

describe('全库命座可观察效果审计（candidate，完整轴）', () => {
  for (const agentId of agentIds) {
    it(agentId + ' C0→C6 实际帧采样', async () => {
      await setupHarness([{ agentId, cinemaLevel: 0 }])
      const calc = useResourceCalc()
      const targetStunCount = calc.stunPoolResult.value?.stunCount ?? 4
      initialStunByAgent.set(agentId, targetStunCount)
      const rows = await withAnalysisScenario(scenario => analyzeCinemaUplift(scenario, {
        targetStunCount,
        slots: [0],
        maxLevel: 6,
        frontier: false,
        freeform: true,
        attributeFastPath: false,
      }))
      expect(rows).toHaveLength(1)
      expect(rows[0].entries.map(e => e.to)).toEqual([1, 2, 3, 4, 5, 6])
      rowsByAgent.set(agentId, rows[0])
    })
  }

  it('汇总 implemented* 命座的实际可观察证据', () => {
    const offenders: Offender[] = []
    const invalid: string[] = []
    const missingAgents = agentIds.filter(id => !rowsByAgent.has(id))
    let entries = 0
    let implemented = 0
    let expectedImplemented = 0
    let specResourceMoved = 0

    for (const agentId of agentIds) {
      for (const c of constellations[agentId]?.cinemas ?? []) {
        if (String(c.status ?? '').startsWith('implemented')) expectedImplemented++
      }
      const row = rowsByAgent.get(agentId)
      if (!row) continue
      entries += row.entries.length
      for (const entry of row.entries) {
        if (entry.evaluationPath !== 'full') invalid.push(agentId + ':C' + entry.to + ':path=' + entry.evaluationPath)
        if (!Number.isFinite(entry.gainPct)) invalid.push(agentId + ':C' + entry.to + ':gainPct')
        if (!declaresImplemented(agentId, entry.to)) continue
        implemented++
        if ((entry.specResourceChanges ?? []).length > 0) specResourceMoved++
        if (entry.warn !== 'unimplemented') continue
        offenders.push({
          agentId,
          to: entry.to,
          gainPct: entry.gainPct,
          continuousPct: entry.continuous?.gainPct ?? null,
          initialStunCount: initialStunByAgent.get(agentId) ?? 0,
          maxMetricDelta: Math.max(0, ...entry.metrics.map(m => Math.abs(m.delta))),
          breakdownTier: entry.breakdown.tier,
          newRowCount: entry.breakdown.newRowCount,
          changedFields: entry.changedFields,
          ultDelta: entry.ultAfter - entry.ultBefore,
        })
      }
    }

    const targetedResolved = offenders.filter(o => targetedEvidence.has(o.agentId + ':C' + o.to)).length
    const remainingAfterTargeted = offenders.filter(o => !targetedEvidence.has(o.agentId + ':C' + o.to))
    const declarationKeys = new Set(intentionalZeroDeclarations.map(d => d.agentId + ':C' + d.to))
    const declaredIntentionalZero = remainingAfterTargeted.filter(o => declarationKeys.has(o.agentId + ':C' + o.to)).length
    const unresolvedAfterDeclarations = remainingAfterTargeted.filter(o => !declarationKeys.has(o.agentId + ':C' + o.to))
    const summary = {
      agents: agentIds.length,
      entries,
      implemented,
      expectedImplemented,
      specResourceMoved,
      missingAgents,
      offenders: offenders.length,
      targetedFixtures: targetedEvidence.size,
      targetedResolved,
      remainingAfterTargeted: remainingAfterTargeted.length,
      declaredIntentionalZero,
      remainingAfterDeclarations: unresolvedAfterDeclarations.length,
    }
    console.log('CINEMA_INTENTIONAL_ZERO_DECLARATIONS ' + JSON.stringify(intentionalZeroDeclarations.map(d => ({ key: d.agentId + ':C' + d.to, fields: d.fields, reason: d.reason, falsifiedIf: d.falsifiedIf }))))
    console.log('CINEMA_OBSERVABILITY_UNRESOLVED ' + JSON.stringify(unresolvedAfterDeclarations))
    console.log('CINEMA_OBSERVABILITY_AUDIT ' + JSON.stringify(summary))
    console.log('CINEMA_OBSERVABILITY_OFFENDERS ' + JSON.stringify(offenders))

    expect(missingAgents, '缺角色审计行').toHaveLength(0)
    expect(entries, '每个角色必须有 C1..C6 六条').toBe(agentIds.length * 6)
    expect(implemented, 'implemented* 采样数必须等于状态表声明数').toBe(expectedImplemented)
    expect(invalid, '必须完整轴且数值有限').toHaveLength(0)
    expect(targetedEvidence.size, '14条T/M必须各有独立定向夹具').toBe(14)
    expect(declarationKeys.size, 'I类声明键不得重复').toBe(intentionalZeroDeclarations.length)
    expect(targetedResolved + declaredIntentionalZero + unresolvedAfterDeclarations.length, '每条默认offender只能由一种证据闭合').toBe(offenders.length)
    expect(unresolvedAfterDeclarations.map(o => o.agentId + ':C' + o.to), '所有默认零读数必须由定向实测或可证伪I声明闭合').toEqual([])
  })
})
