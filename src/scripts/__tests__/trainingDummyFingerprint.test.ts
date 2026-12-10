import { describe, expect, it } from 'vitest'
import { normalizeTrainingDummyEnemyBase } from '../../../scripts/export-replay-pack.mjs'

const DUMMY_LOG_HP = 3347324928
const DUMMY_MAX_DAZE = 17582.7

function fixture(defense: unknown) {
  return {
    config: {
      EnemyConfig: {
        hp: DUMMY_LOG_HP,
        defense,
        stunValue: 11230.87,
        stunVuln: 1.8,
      },
    },
    replay: { enemy: { observed: {} as Record<string, unknown> } },
    rawLog: { enemyDaze: { max_daze: DUMMY_MAX_DAZE } },
  }
}

describe('replay 训练木桩指纹', () => {
  it.each([952.8, 953, null, 731.25])('HP/max_daze 命中时忽略 defense=%s', (defense) => {
    const { config, replay, rawLog } = fixture(defense)

    expect(normalizeTrainingDummyEnemyBase(config, replay, rawLog)).toBe(true)
    expect(config.EnemyConfig.stunVuln).toEqual({
      value: 1.5,
      source: 'external',
      note: 'src/data/trainingDummy.ts#TRAINING_DUMMY_VALUES；hp/max_daze 指纹命中',
    })
    expect(config.EnemyConfig.stunValue).toEqual({
      value: 17582.7,
      source: 'external',
      note: 'src/data/trainingDummy.ts#TRAINING_DUMMY_VALUES；与 rawLog.enemyDaze.max_daze 一致',
    })
    expect(replay.enemy.observed.stunVulnEffective).toMatchObject({ value: 1.8, source: 'derived' })
    expect(replay.enemy.observed.stunTimerStartValue).toMatchObject({ value: 11230.87, source: 'observed' })
  })

  it('HP 不符时拒绝且不伪造任何标量', () => {
    const input = fixture(952.8)
    input.config.EnemyConfig.hp = 100
    const before = structuredClone(input)

    expect(normalizeTrainingDummyEnemyBase(input.config, input.replay, input.rawLog)).toBe(false)
    expect(input).toEqual(before)
  })

  it('max_daze 不符时拒绝且不伪造任何标量', () => {
    const input = fixture(953)
    input.rawLog.enemyDaze.max_daze = 17000
    const before = structuredClone(input)

    expect(normalizeTrainingDummyEnemyBase(input.config, input.replay, input.rawLog)).toBe(false)
    expect(input).toEqual(before)
  })

  it('只有 defense=952.8 不能冒充木桩', () => {
    const input = fixture(952.8)
    input.config.EnemyConfig.hp = 100
    input.rawLog.enemyDaze.max_daze = 17000
    const before = structuredClone(input)

    expect(normalizeTrainingDummyEnemyBase(input.config, input.replay, input.rawLog)).toBe(false)
    expect(input).toEqual(before)
  })

})
