import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { LEVEL_COEFF_60, LEVEL_MULT_60, defenseMultiplierDetail, resistanceMultiplierDetail } from '@/core/damageMultipliers'
import { setupHarness } from '@/test/harness'
import {
  auditDirectory,
  auditPack,
  parseArgs,
  verifyFormulaAnchors,
} from '../../../scripts/audit-upstream-351-hit-multipliers.mjs'

const FORMULAS = { LEVEL_COEFF_60, LEVEL_MULT_60, defenseMultiplierDetail, resistanceMultiplierDetail }
const DEF = defenseMultiplierDetail(952.8, 20, 4, 32, 18)
const RES = resistanceMultiplierDetail(20, 6, 5)

interface Hit extends Record<string, unknown> {
  seq: number
  target: string
  element: string
  crit: string
  attacker_level: number
  multipliers: Record<string, unknown>
  source: { upstream: Record<string, unknown> }
}
interface DefRow extends Record<string, unknown> {
  seq: number
  target: string
  enemyDef: unknown
  defReduction: unknown
  penRatioMultiplier: unknown
  effectiveDef: unknown
}
interface ResRow extends Record<string, unknown> {
  seq: number
  element: string
  enemyResPct: unknown
  resMultiplier: unknown
}
interface Fixture {
  config: { EnemyConfig: { defense: unknown; damageResistances: Record<string, unknown> } }
  replay: {
    hits: Hit[]
    enemy: { observed: { defReductionPerRowFull: DefRow[]; resistancePerRow: ResRow[] } }
  }
}

function makeHit(seq = 0, overrides: Partial<Hit> = {}): Hit {
  return {
    seq,
    target: 'synthetic-target',
    element: 'Fire',
    crit: 'Yes',
    attacker_level: 60,
    multipliers: {
      pen_ratio_pct: 32,
      flat_pen: 18,
      def_multiplier: DEF.multiplier,
      res_multiplier: RES.multiplier,
      dmg_bonus_multiplier: 1.3,
      crit_multiplier: 2.67,
      anomaly_proficiency_multiplier: 1.11,
      level_multiplier: 2,
      dmg_taken_multiplier: 1.1,
      stun_multiplier: null,
    },
    source: { upstream: {
      enemy_def_flat_reduction: 4,
      res_reduction_pct: 6,
      res_ignore_pct: 5,
      dmg_bonus_pct: 30,
      crit_dmg_pct: 167,
      anomaly_proficiency: 111,
      enemy_damage_taken_pct: 10,
    } },
    ...overrides,
  }
}

function makeDefRow(hit: Hit): DefRow {
  return {
    seq: hit.seq,
    target: hit.target,
    enemyDef: 952.8,
    defReduction: 20,
    penRatioMultiplier: 0.68,
    effectiveDef: DEF.effectiveDef,
  }
}

function makeResRow(hit: Hit): ResRow {
  return { seq: hit.seq, element: hit.element, enemyResPct: 20, resMultiplier: RES.multiplier }
}

function fixture(): Fixture {
  const hit = makeHit()
  return {
    config: { EnemyConfig: { defense: null, damageResistances: { fire: 999 } } },
    replay: {
      hits: [hit],
      enemy: { observed: {
        defReductionPerRowFull: [makeDefRow(hit)],
        resistancePerRow: [makeResRow(hit)],
      } },
    },
  }
}

const temporaryRoots: string[] = []
afterEach(() => {
  for (const root of temporaryRoots.splice(0)) rmSync(root, { recursive: true, force: true })
})

beforeAll(async () => { await setupHarness([]) })

describe('upstream-351 逐击乘区诊断', () => {
  it('调用仓库公式闭合合成行；config 防御与抗性不参与预测', () => {
    const data = fixture()
    const result = auditPack({ run: 'synthetic', ...data }, FORMULAS)
    expect(result.totalHitRows).toBe(1)
    expect(result.joins.defense.joinedRows).toBe(1)
    expect(result.joins.resistance.joinedRows).toBe(1)
    for (const metric of Object.values(result.metrics)) {
      expect(metric.evaluatedRows, metric.name).toBe(1)
      if (metric.name === 'defense.penRatioMultiplier') {
        expect(metric.residual.nonExact).toBe(1)
        expect(metric.residual.floatingTolerance).toBe(1)
        expect(metric.residual.maxAbs).toBeLessThanOrEqual(1e-15)
      } else {
        expect(metric.residual.exact, metric.name).toBe(1)
        expect(metric.residual.maxAbs, metric.name).toBe(0)
      }
    }
    expect(result.metrics['defense.effectiveDef'].samples[0].predicted).toBe(DEF.effectiveDef)
    expect(result.metrics['resistance.multiplier'].samples[0].predicted).toBe(RES.multiplier)
  })

  it('逐行缺测剔除且不从 config 补值；可独立闭合的二级恒等式仍计算', () => {
    const data = fixture()
    data.config.EnemyConfig.defense = 952.8
    data.replay.enemy.observed.defReductionPerRowFull[0].enemyDef = null
    data.replay.hits[0].source.upstream.res_ignore_pct = null
    data.replay.hits[0].source.upstream.enemy_damage_taken_pct = null
    const result = auditPack({ run: 'missing', ...data }, FORMULAS)
    expect(result.metrics['defense.effectiveDef'].evaluatedRows).toBe(0)
    expect(result.metrics['defense.effectiveDef'].fields['defRow.enemyDef']).toMatchObject({
      totalRows: 1, joinedRows: 1, finite: 0, missing: 1, invalid: 0, excluded: 1,
    })
    expect(result.metrics['defense.multiplierFromInputs'].evaluatedRows).toBe(0)
    expect(result.metrics['defense.multiplierFromEffectiveDef'].residual.exact).toBe(1)
    expect(result.metrics['resistance.multiplier'].evaluatedRows).toBe(0)
    expect(result.metrics['resistance.multiplier'].fields['hit.source.upstream.res_ignore_pct'].missing).toBe(1)
    expect(result.metrics['damageTaken.multiplier'].status).toBe('notEvaluated')
    expect(result.metrics['damageTaken.multiplier'].evaluatedRows).toBe(0)
  })

  it('固定减防与减抗缺字段时不补 0，三项主输入关系不评估', () => {
    const data = fixture()
    delete data.replay.hits[0].source.upstream.enemy_def_flat_reduction
    delete data.replay.hits[0].source.upstream.res_reduction_pct
    const result = auditPack({ run: 'required-fields-missing', ...data }, FORMULAS)
    for (const name of ['defense.effectiveDef', 'defense.multiplierFromInputs', 'resistance.multiplier']) {
      expect(result.metrics[name].status).toBe('notEvaluated')
      expect(result.metrics[name].evaluatedRows).toBe(0)
      expect(result.metrics[name].residual.count).toBe(0)
    }
    expect(result.metrics['defense.effectiveDef'].fields['hit.source.upstream.enemy_def_flat_reduction'].missing).toBe(1)
    expect(result.metrics['resistance.multiplier'].fields['hit.source.upstream.res_reduction_pct'].missing).toBe(1)
    expect(result.metrics['defense.multiplierFromEffectiveDef'].residual.exact).toBe(1)
  })

  it('故意错 5pp/10pp 会进入系统性非零与归因样本，不拟合变绿', () => {
    const data = fixture()
    data.replay.enemy.observed.resistancePerRow[0].resMultiplier = RES.multiplier + 0.05
    data.replay.hits[0].multipliers.dmg_bonus_multiplier = 1.4
    const result = auditPack({ run: 'wrong', ...data }, FORMULAS)
    const resistance = result.metrics['resistance.multiplier']
    const bonus = result.metrics['damageBonus.multiplier']
    expect(resistance.residual.systematicNonZero).toBe(1)
    expect(resistance.samples[0]).toMatchObject({ run: 'wrong', seq: 0, observed: RES.multiplier + 0.05 })
    expect(resistance.samples[0].predicted).toBeCloseTo(RES.multiplier, 12)
    expect(String(resistance.attributionGroups[0].attribution)).toContain('-5')
    expect(bonus.residual.systematicNonZero).toBe(1)
    expect(String(bonus.attributionGroups[0].attribution)).toContain('10')
  })

  it('crit!=Yes 不套普通直伤暴击恒等式', () => {
    const data = fixture()
    data.replay.hits[0].crit = 'No'
    data.replay.hits[0].multipliers.crit_multiplier = 5.1
    data.replay.hits[0].source.upstream.crit_dmg_pct = 410
    const result = auditPack({ run: 'other-crit-family', ...data }, FORMULAS)
    expect(result.metrics['crit.multiplier'].evaluatedRows).toBe(0)
    expect(result.metrics['crit.multiplier'].excludedRows).toBe(1)
    expect(result.metrics['crit.multiplier'].exclusionReasons['not-applicable:crit!=Yes（其他伤害族/非暴击倍率不套普通直伤暴击）']).toBe(1)
  })

  it('按 seq+身份连接；乱序可用，重复与缺失显式剔除', () => {
    const data = fixture()
    const a = makeHit(1, { target: 'A' })
    const b = makeHit(2, { target: 'B' })
    data.replay.hits = [b, a]
    data.replay.enemy.observed.defReductionPerRowFull = [makeDefRow(b), makeDefRow(a), makeDefRow(a)]
    data.replay.enemy.observed.resistancePerRow = [makeResRow(b), makeResRow({ ...a, seq: 3 })]
    const result = auditPack({ run: 'join', ...data }, FORMULAS)
    expect(result.joins.defense).toMatchObject({
      joinedRows: 1, diagnosticDuplicateKeys: 1, ambiguousHitRows: 1, ambiguousDiagnosticRows: 2,
    })
    expect(result.joins.resistance).toMatchObject({
      joinedRows: 1, diagnosticRowsMissingHit: 1, hitRowsMissingDiagnostic: 1,
    })
    expect(result.metrics['defense.effectiveDef'].totalRows).toBe(2)
    expect(result.metrics['defense.effectiveDef'].joinedRows).toBe(1)
    expect(result.metrics['defense.effectiveDef'].unjoinedRows).toBe(1)
    expect(result.metrics['defense.effectiveDef'].residual.exact).toBe(1)
  })

  it('临时两包同 seq 不跨包拼行，且不依赖 /mnt/f', () => {
    const root = mkdtempSync(join(tmpdir(), 'upstream351-hit-multipliers-'))
    temporaryRoots.push(root)
    for (const run of ['run-a', 'run-b']) {
      const directory = join(root, 'replay-upstream-351', run, 'pack')
      mkdirSync(directory, { recursive: true })
      const data = fixture()
      writeFileSync(join(directory, 'calculator-config.json'), JSON.stringify(data.config))
      writeFileSync(join(directory, 'calculator-replay.json'), JSON.stringify(data.replay))
    }
    const result = auditDirectory(root, FORMULAS)
    expect(result.status).toBe('done')
    expect(result.packCount).toBe(2)
    expect(result.totals).toMatchObject({ hits: 2, defRows: 2, resRows: 2, configDefenseNullPacks: 2 })
    expect(result.joins.defense.joinedRows).toBe(2)
    expect(result.joins.resistance.joinedRows).toBe(2)
    expect(result.metrics['defense.effectiveDef'].residual.exact).toBe(2)
    expect(result.independentPerHitEvaluator).toBe(false)
  })

  it('生产公式逐字锚点存在，参数默认值可覆盖', () => {
    expect(verifyFormulaAnchors(process.cwd()).length).toBeGreaterThanOrEqual(8)
    expect(parseArgs(['--root', '/tmp/synthetic', '--json'])).toEqual({ help: false, root: '/tmp/synthetic', json: true })
    expect(() => parseArgs(['--unknown'])).toThrow()
  })
})
