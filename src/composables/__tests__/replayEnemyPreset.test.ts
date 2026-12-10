import { describe, expect, it } from 'vitest'
import {
  adaptRunReplay,
  assertRunReplayCalculatorReady,
  bindRunReplayEnemyPreset,
  RunReplayModeledRejectionError,
  type CalculatorConfigPackage,
} from '@/composables/runReplayAdapter'
import { TRAINING_DUMMY_BOSS, TRAINING_DUMMY_VALUES } from '@/data/trainingDummy'

const DUMMY_HP = Math.fround(TRAINING_DUMMY_VALUES.hp)
const DUMMY_STUN = TRAINING_DUMMY_VALUES.stunValue

function fixture(): CalculatorConfigPackage {
  return {
    format: 'calculator-config/1',
    EnemyConfig: {
      kind: null,
      hp: null,
      initialHp: DUMMY_HP,
      finalHp: DUMMY_HP - 100,
      defense: null,
      level: null,
      stunValue: DUMMY_STUN,
      stunTime: 12.564815344157331,
      stunVuln: null,
      battleTime: 180,
      anomalyCoeff: null,
      bossAnomalyCoeff: null,
      bossStunGift: null,
      shieldCount: null,
      energyShield: null,
      invincibleTime: null,
      stunCountLock: null,
      bodySize: null,
      damageResistances: { physical: 0, fire: null, ice: 0, electric: null, ether: null, wind: 0 },
      stunResistances: { physical: null, fire: null, ice: null, electric: null, ether: null, wind: null },
      anomalyResistances: null,
      anomalyBase: { state: 'unavailable', value: null },
    },
    GlobalBuffRow: [],
    CharacterConfig: [],
    nullPolicy: { rejectOnModeled: [] },
  }
}

function atPath(object: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((value, key) => {
    return value !== null && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined
  }, object)
}

describe('replay 敌人身份绑定本仓 preset', () => {
  it('双指纹命中后逐字段填木桩真值，保留非空战斗值并消去异常未知块', () => {
    const original = fixture()
    const before = structuredClone(original)
    const { config, binding } = bindRunReplayEnemyPreset(original)
    expect(original).toEqual(before)
    expect(binding).toMatchObject({
      status: 'bound', presetId: 'training-dummy', valueSource: 'internal-preset',
      fingerprint: { initialHp: DUMMY_HP, stunValue: DUMMY_STUN },
      resolvedBlocks: ['enemy.anomalyBase'],
    })
    expect(config.EnemyConfig.stunTime).toBe(12.564815344157331)
    expect(binding.filledPaths).not.toContain('enemy.stunTime')
    expect(binding.filledPaths).not.toContain('enemy.damageResistances.physical')

    const result = adaptRunReplay(config)
    expect(() => assertRunReplayCalculatorReady(result)).not.toThrow()
    const phase = TRAINING_DUMMY_BOSS.phases[0]!
    const expected: Record<string, unknown> = {
      'enemy.hp': TRAINING_DUMMY_VALUES.hp,
      'enemy.defense': phase.defenseExact,
      'enemy.level': phase.level,
      'enemy.stunVuln': TRAINING_DUMMY_BOSS.monster.stunVuln,
      'enemy.anomalyCoeff': TRAINING_DUMMY_VALUES.anomalyCoeff,
      'enemy.bossAnomalyCoeff': phase.bossAnomalyCoeff,
      'enemy.bossStunGift': Math.round(TRAINING_DUMMY_BOSS.defaults.stunGiftRatio! * phase.stunValue),
      'enemy.shieldCount': TRAINING_DUMMY_BOSS.defaults.shieldCount,
      'enemy.energyShield': TRAINING_DUMMY_BOSS.defaults.energyShield,
      'enemy.invincibleTime': TRAINING_DUMMY_BOSS.defaults.invincibleTime,
      'enemy.bodySize': TRAINING_DUMMY_BOSS.bodySize,
      'enemy.stunCountLock': -1,
    }
    for (const table of ['damageResistances', 'stunResistances', 'anomalyResistances'] as const) {
      for (const [element, value] of Object.entries(phase[table])) expected['enemy.' + table + '.' + element] = value
    }
    for (const path of binding.filledPaths) {
      if (path === 'enemy.weakness') continue
      expect(atPath({ enemy: result.enemy }, path), path).toEqual(expected[path])
    }
    expect(result.enemy.stunTime).toBe(12.564815344157331)
    expect(result.enemy.anomalyResistances).toEqual(phase.anomalyResistances)
    expect(result.provenance.filter(row => binding.filledPaths.some(path => path === 'enemy.' + row.path))).toEqual(
      expect.arrayContaining([expect.objectContaining({ source: 'external', assumption: expect.stringContaining('本仓 preset 真值') })]),
    )
  })

  it.each([
    ['HP 不符', (pkg: CalculatorConfigPackage) => { pkg.EnemyConfig.initialHp = 123 }],
    ['max_daze 不符', (pkg: CalculatorConfigPackage) => { pkg.EnemyConfig.stunValue = 17000 }],
  ])('%s 时不绑定、不改包，严格门继续拒绝', (_label, mutate) => {
    const original = fixture()
    mutate(original)
    const before = structuredClone(original)
    const { config, binding } = bindRunReplayEnemyPreset(original)
    expect(binding.status).toBe('unmatched')
    expect(binding.filledPaths).toEqual([])
    expect(config).toBe(original)
    expect(original).toEqual(before)
    expect(() => assertRunReplayCalculatorReady(adaptRunReplay(config))).toThrow(/enemy.hp/)
  })

  it('external/modeled 指纹声明不能反向证明木桩身份', () => {
    const original = fixture()
    original.EnemyConfig.initialHp = { value: DUMMY_HP, source: 'external' }
    original.EnemyConfig.stunValue = { value: DUMMY_STUN, source: 'observed' }
    const before = structuredClone(original)
    const { config, binding } = bindRunReplayEnemyPreset(original)
    expect(binding).toMatchObject({ status: 'unmatched', filledPaths: [] })
    expect(binding.reason).toContain('声明不能独立证明')
    expect(config).toBe(original)
    expect(original).toEqual(before)
  })

  it('config/replay 指纹冲突时不选一侧猜身份', () => {
    const original = fixture()
    const before = structuredClone(original)
    const { config, binding } = bindRunReplayEnemyPreset(original, {
      format: 'calculator-replay/1',
      enemy: { initialHp: { value: DUMMY_HP, source: 'DERIVABLE' }, stunValue: { value: 17000, source: 'UPSTREAM_DIRECT' } },
    })
    expect(binding).toMatchObject({ status: 'unmatched', filledPaths: [] })
    expect(binding.reason).toContain('冲突')
    expect(config).toBe(original)
    expect(original).toEqual(before)
  })

  it('modeled null 不被 preset 偷换，rejectOnModeled 仍整体拒绝', () => {
    const original = fixture()
    original.EnemyConfig.bodySize = { value: null, source: 'modeled', affectedRows: 7 }
    original.nullPolicy = { rejectOnModeled: ['bodySize'] }
    const { config, binding } = bindRunReplayEnemyPreset(original)
    expect(binding.status).toBe('bound')
    expect(binding.filledPaths).not.toContain('enemy.bodySize')
    expect(() => adaptRunReplay(config)).toThrowError(RunReplayModeledRejectionError)
  })
})
