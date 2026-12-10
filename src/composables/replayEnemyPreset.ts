import {
  TRAINING_DUMMY_BOSS,
  TRAINING_DUMMY_BOSS_ID,
  TRAINING_DUMMY_VALUES,
} from '@/data/trainingDummy'
import type {
  CalculatorConfigPackage,
  CalculatorReplayPackage,
  ReplayProvenanceValue,
} from '@/composables/runReplayAdapter'

/** 身份绑定由本仓代码完成；不是上游在包里声明一个 external 值就被接受。 */
export interface ReplayEnemyPresetBinding {
  status: 'bound' | 'unmatched'
  presetId: typeof TRAINING_DUMMY_BOSS_ID | null
  valueSource: 'internal-preset' | null
  presetAnchor: string | null
  fingerprint: { initialHp: number | null; stunValue: number | null }
  filledPaths: string[]
  resolvedBlocks: string[]
  reason: string | null
}

export interface ReplayEnemyPresetBindingResult {
  config: CalculatorConfigPackage
  binding: ReplayEnemyPresetBinding
}

const PRESET_ANCHOR = 'src/data/trainingDummy.ts#TRAINING_DUMMY_VALUES + TRAINING_DUMMY_BOSS'
const FREE_STUN_COUNT_LOCK = -1

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function numeric(value: unknown): number | null {
  const raw = isRecord(value) && 'value' in value ? value.value : value
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null
}

function sameFingerprintValue(a: number | null, b: number | null, tolerance: number): boolean {
  return a === null || b === null || Math.abs(a - b) <= tolerance
}

function trustedFingerprintEvidence(value: unknown): boolean {
  if (!isRecord(value) || !('value' in value) || value.source === undefined) return true
  const source = typeof value.source === 'string' ? value.source.toLowerCase() : ''
  return source === 'observed' || source === 'derived' || source === 'derivable'
    || source === 'upstream_direct' || source === 'upstream_derivable' || source === 'direct'
}

/** modeled null 仍由原 nullPolicy 拒绝；preset 只消去裸 null/unknown，不抹掉已有三态证据。 */
function fillable(value: unknown): boolean {
  if (value === null || value === undefined) return true
  return isRecord(value) && 'value' in value && value.value === null
    && (value.source === undefined || value.source === 'unknown')
}

function presetValue(path: string, value: unknown): ReplayProvenanceValue<unknown> {
  const basis = path === 'stunCountLock'
    ? 'src/stores/config.ts#defaultEnemy：计算器自由收敛选项，不是 Boss 采集字段'
    : PRESET_ANCHOR + '/' + path
  return {
    value,
    source: 'external',
    assumption: '本仓 preset 真值（' + basis + '）；initialHp + stunValue 双指纹绑定，非上游 external 声明',
  }
}

function cloneValue<T>(value: T): T {
  return structuredClone(value)
}

// @fact replay:敌人身份绑定preset 口径: initialHp与stunValue双指纹唯一命中训练木桩时，仅把裸null/unknown补为TRAINING_DUMMY_VALUES/TRAINING_DUMMY_BOSS真值；已有observed/derived/modeled及非空external逐值保留，non-dummy和指纹冲突不改写；stunCountLock=-1只是计算器自由收敛选项 | 据 用户@2026-12-10「解包与战斗采集方向不同；按爬取字段表填写」 | 验 src/composables/__tests__/replayEnemyPreset.test.ts + src/scripts/__tests__/replayPackReadiness.test.ts | 锚 src/composables/replayEnemyPreset.ts#bindRunReplayEnemyPreset | 信 确认
/**
 * 在独立 config 副本上绑定敌人 preset；不写回上游包，也不改变 calculator-replay/1。
 * 当前只实现训练木桩。真实 Boss 必须等显式 monsterId/phaseId/zoneKey/version，不按显示名猜。
 */
export function bindRunReplayEnemyPreset(
  config: CalculatorConfigPackage,
  replay?: CalculatorReplayPackage,
): ReplayEnemyPresetBindingResult {
  const sourceEnemy = config.EnemyConfig as unknown as Record<string, unknown>
  const replayEnemy = replay?.enemy as Record<string, unknown> | undefined
  const configHp = numeric(sourceEnemy.initialHp)
  const replayHp = numeric(replayEnemy?.initialHp)
  const configStun = numeric(sourceEnemy.stunValue)
  const replayStun = numeric(replayEnemy?.stunValue)
  const initialHp = configHp ?? replayHp
  const stunValue = configStun ?? replayStun
  const binding: ReplayEnemyPresetBinding = {
    status: 'unmatched',
    presetId: null,
    valueSource: null,
    presetAnchor: null,
    fingerprint: { initialHp, stunValue },
    filledPaths: [],
    resolvedBlocks: [],
    reason: null,
  }
  const unmatched = (reason: string): ReplayEnemyPresetBindingResult => {
    binding.reason = reason
    return { config, binding }
  }
  if (![sourceEnemy.initialHp, replayEnemy?.initialHp, sourceEnemy.stunValue, replayEnemy?.stunValue]
    .every(trustedFingerprintEvidence)) {
    return unmatched('身份指纹含 external/modeled/unknown 声明；声明不能独立证明敌人身份')
  }
  if (!sameFingerprintValue(configHp, replayHp, 0) || !sameFingerprintValue(configStun, replayStun, 0)) {
    return unmatched('config 与 replay 的木桩指纹冲突；不按任一侧猜身份')
  }
  if (initialHp === null || stunValue === null
    || Math.abs(initialHp - TRAINING_DUMMY_VALUES.hp) > 128
    || Math.abs(stunValue - TRAINING_DUMMY_VALUES.stunValue) > 0.01) {
    return unmatched('initialHp + stunValue 未同时命中训练木桩；真实 Boss 不靠显示名或指针猜 preset')
  }

  const enemy = structuredClone(sourceEnemy)
  const preset = TRAINING_DUMMY_BOSS
  const phase = preset.phases[0]
  if (!phase) throw new Error('训练木桩 preset 缺唯一 phase，拒绝绑定')
  const defaults = preset.defaults
  const scalarValues: Record<string, unknown> = {
    hp: TRAINING_DUMMY_VALUES.hp,
    stunValue: phase.stunValue,
    stunTime: preset.monster.stunTime,
    stunVuln: preset.monster.stunVuln,
    defense: phase.defenseExact ?? phase.defense,
    level: phase.level,
    anomalyCoeff: TRAINING_DUMMY_VALUES.anomalyCoeff,
    bossAnomalyCoeff: phase.bossAnomalyCoeff,
    bossStunGift: defaults.stunGiftRatio === undefined ? undefined : Math.round(defaults.stunGiftRatio * phase.stunValue),
    shieldCount: defaults.shieldCount,
    energyShield: defaults.energyShield,
    invincibleTime: defaults.invincibleTime,
    battleTime: defaults.battleTime,
    stunCountLock: FREE_STUN_COUNT_LOCK,
    bodySize: preset.bodySize,
    weakness: [...phase.weakness],
  }
  for (const [path, value] of Object.entries(scalarValues)) {
    // preset 自身没有真值时保持未知，让原 assert 继续拒绝。
    if (value === undefined || value === null || !fillable(enemy[path])) continue
    enemy[path] = presetValue(path, cloneValue(value))
    binding.filledPaths.push('enemy.' + path)
  }

  const anomalyBase = isRecord(enemy.anomalyBase) ? enemy.anomalyBase : null
  // preset 的三张表已经成为 base 真值；退役的只是 unavailable 未知块，不是任何观测块。
  if (anomalyBase?.state === 'unavailable') {
    delete enemy.anomalyBase
    binding.resolvedBlocks.push('enemy.anomalyBase')
  }
  const hasExternalAnomalyBase = isRecord(enemy.anomalyBase) && enemy.anomalyBase.state === 'external'
  for (const table of ['damageResistances', 'stunResistances', 'anomalyResistances'] as const) {
    if (table === 'anomalyResistances' && hasExternalAnomalyBase) continue
    const presetTable = phase[table]
    const current = enemy[table] === null || enemy[table] === undefined
      ? {} as Record<string, unknown>
      : enemy[table]
    if (!isRecord(current)) continue
    let changed = enemy[table] === null || enemy[table] === undefined
    for (const [element, value] of Object.entries(presetTable)) {
      if (!fillable(current[element])) continue
      current[element] = presetValue(table + '.' + element, value)
      binding.filledPaths.push('enemy.' + table + '.' + element)
      changed = true
    }
    if (changed) enemy[table] = current
  }

  binding.status = 'bound'
  binding.presetId = TRAINING_DUMMY_BOSS_ID
  binding.valueSource = 'internal-preset'
  binding.presetAnchor = PRESET_ANCHOR
  binding.reason = 'initialHp + stunValue 双指纹命中；只补裸 null/unknown，非空证据原样保留'
  return { config: { ...config, EnemyConfig: enemy as unknown as CalculatorConfigPackage['EnemyConfig'] }, binding }
}
