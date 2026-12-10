/**
 * Boss 房间上下文的唯一写入口（CC-342：arena-D 第 363 轮立入口，第 364 轮让关卡 buff 随 phase 数据走）。
 *
 * 「房间上下文」= 一次求值所在的那一关：敌人参数（store `applyBossPreset`）+ 敌方体型（CC-350）+ 该 Boss 当期的关卡固有 buff
 * （`layer_buff`，写进全局 Buff 表、前缀 `layer-buff:`）。分析与调用点普查见 `docs/mcp-boss-room-context.md`。
 *
 * 关卡 buff 的数据源 = `BossPresetPhase.layerBuffs`（`scripts/import-nanoka-bosses.mjs` 生成时把该期该 Boss 的
 * layer_buff 解析结果挂到预设 phase 上；与期视图 brief 的 `bossBuffs` 同一次解析、同一份数据）。
 * 第 363 轮的版本要调用方传 `phaseViews` 再按 `(phaseId, presetId)` 查 brief ⇒ 每个分析器都得把期视图一路传下来，
 * 忘传就静默没有关卡 buff（抽卡规划、角色兑现曲线修前正是这样）。现在「拿到 phase 就拿到了这一关」，不再需要查表。
 *
 * 当期可选牌（`period-buff:` / `phase-buff:`）不归这里管：它是玩家的选择，由各页面自己的口径决定。
 * 源码锁（`__tests__/bossRoom.test.ts`）：`.applyBossPreset(` 只允许出现在本文件。
 */
import type { BossPreset, BossPresetFile, BossPresetPhase, PhaseBuffCard } from '@/types/bossPreset'
import type { ConfigModel } from '@/stores/config'
import { phaseBuffRows, LAYER_BUFF_PREFIX } from '@/utils/phaseBuff'
import { isTrainingDummyBoss } from '@/data/trainingDummy'
import { applyPeriodBuff } from '@/composables/runArchiveDeploy'
import { cloneConfigState } from '@/composables/analysisScenario'

export interface BossRoomRef {
  presetId: string
  phaseId: string
  zoneKey: string
}
export type RoomLayerSource = 'same' | 'other'
export interface WorkbenchRoomSelection {
  boss: BossRoomRef | null
  layerSource: RoomLayerSource | null
  layerBoss: BossRoomRef | null
  periodCardIndex: number | null
}
export interface WorkbenchRoomResult {
  environmentSummary: string
  declaredOnly: string[]
}

/** 未录入体型的 Boss 按中型（用户口径 2026-09-05；体型表 = scripts/import-nanoka-bosses.mjs `BOSS_BODY_SIZES`） */
export const DEFAULT_BOSS_BODY_SIZE = 'medium' as const

/**
 * 写关卡固有 buff：先清旧（前缀 `layer-buff:`），再写该 phase 的 `layerBuffs`。phase 没有（缺数据 / 测试桩）⇒ 只清不写。
 * CC-341：牌 → 行走唯一映射 `phaseBuffRows`，`cond`（特性限定 / 人数分档）随行写入、由管线按当前队伍解析。
 */
function roomBoss(file: BossPresetFile, ref: BossRoomRef) {
  const boss = file.bosses.find(item => item.id === ref.presetId)
  const phase = boss?.phases.find(item => item.phaseId === ref.phaseId)
  if (!boss || !phase || phase.zoneKey !== ref.zoneKey) throw new Error('房间 Boss/期次/关卡引用不存在')
  return { boss, phase }
}

function roomProvenance(card: PhaseBuffCard | undefined, label: string, out: string[]): void {
  if (!card) return
  for (const row of card.unparsed) if (row.trim()) out.push(`${label} 未解析：${row.trim()}`)
  if (card.effects.length === 0 && card.rawDesc?.trim()) out.push(`${label} 仅声明：${card.rawDesc.trim()}`)
}

/** 操作台装配顺序的第二步：只改房间背景，队伍规则与人工约束原样保留。 */
export function applyWorkbenchRoom(
  configStore: ConfigModel,
  selection: WorkbenchRoomSelection,
  file: BossPresetFile,
): WorkbenchRoomResult {
  const state = configStore as unknown as Record<string, unknown>
  const ruleKeys = ['comboAlignOverrides', 'stunAxes', 'stunAxisPlans', 'useStunAxis', 'interactionsLocked'] as const
  const rules = Object.fromEntries(ruleKeys.map(key => [key, cloneConfigState(state[key])]))
  const stunCountLock = cloneConfigState(configStore.enemy.stunCountLock)
  const declaredOnly: string[] = []
  const parts: string[] = []
  if (!selection.boss) {
    configStore.applyDefaultEnemy()
    applyBossLayerBuffs(configStore, { id: 'dummy', name: '训练木桩' }, { phaseId: '', layerBuffs: [] })
    applyPeriodBuff(configStore, '', null)
    parts.push('房间：dummy（血量/战斗时间由人工覆盖）')
  } else {
    const { boss, phase } = roomBoss(file, selection.boss)
    applyBossRoom(configStore, boss, phase)
    parts.push(`房间：${boss.name} / ${phase.phaseId}`)
    if (selection.layerSource === null) {
      applyBossLayerBuffs(configStore, boss, { phaseId: phase.phaseId, layerBuffs: [] })
      parts.push('关卡固有：不应用')
    } else if (selection.layerSource === 'other') {
      if (!selection.layerBoss) throw new Error('选择其他关卡固有时必须给出来源')
      const source = roomBoss(file, selection.layerBoss)
      applyBossLayerBuffs(configStore, source.boss, source.phase)
      parts.push(`关卡固有：${source.boss.name} / ${source.phase.phaseId}`)
      for (const card of source.phase.layerBuffs ?? []) roomProvenance(card, '关卡固有', declaredOnly)
    } else {
      parts.push('关卡固有：同房间')
      for (const card of phase.layerBuffs ?? []) roomProvenance(card, '关卡固有', declaredOnly)
    }
    applyPeriodBuff(configStore, phase.phaseId, null)
    if (selection.periodCardIndex !== null) {
      const view = file.phaseViews?.find(item => item.phaseId === phase.phaseId)
      const card = view?.buffs[selection.periodCardIndex]
      if (!card) throw new Error('当期 buff 卡序号不存在')
      applyPeriodBuff(configStore, phase.phaseId, card)
      parts.push(`当期：${card.title}`)
      roomProvenance(card, '当期 buff', declaredOnly)
    } else parts.push('当期：不使用')
  }
  for (const key of ruleKeys) {
    const value = rules[key]
    if (value !== undefined) state[key] = value
  }
  configStore.enemy.stunCountLock = stunCountLock
  return { environmentSummary: [...parts, ...declaredOnly.map(row => `declaredOnly: ${row}`)].join('；'), declaredOnly }
}

export function applyBossLayerBuffs(
  configStore: ConfigModel,
  boss: Pick<BossPreset, 'id' | 'name'>,
  phase: Pick<BossPresetPhase, 'phaseId' | 'layerBuffs'>,
): void {
  for (let i = configStore.globalBuffs.length - 1; i >= 0; i--) {
    if (String(configStore.globalBuffs[i].id).startsWith(LAYER_BUFF_PREFIX)) configStore.globalBuffs.splice(i, 1)
  }
  for (const card of phase.layerBuffs ?? []) {
    configStore.globalBuffs.push(...phaseBuffRows(card, e => `${LAYER_BUFF_PREFIX}${boss.id}:${phase.phaseId}:${e.stat}:${e.value}`, `关卡·${boss.name}`))
  }
}

/**
 * 进入一个 Boss 房间：敌人参数 + 该期关卡固有 buff。
 * 所有「切到某期某 Boss 再求值」的地方都走这里，而不是只调 `applyBossPreset`。
 */
export function applyBossRoom(
  configStore: ConfigModel,
  boss: BossPreset,
  phase: BossPresetPhase,
): void {
  /**
   * 「训练木桩」不是任何一期关卡：落完整产品默认敌人（`data/trainingDummy` 的九项），并只清关卡 buff。
   * 木桩 phase.defense=953 仅展示，默认敌人与 defenseExact 都是 952.8；走 `applyDefaultEnemy`
   * 让「怪物选木桩」与「不选 Boss」逐字段相同，并保持 appliedBoss=null。
   */
  if (isTrainingDummyBoss(boss.id)) {
    configStore.applyDefaultEnemy()
    applyBossLayerBuffs(configStore, boss, { phaseId: phase.phaseId, layerBuffs: [] })
    return
  }
  configStore.applyBossPreset({ id: boss.id }, phase, boss.monster, boss.defaults)
  // CC-350：体型是 Boss 的属性，随房间一起写。修前只有 TeamComparePage 的页面 watcher 写（写的还是 UI store），
  // 主计算器选 Boss 不写、其余分析器的场景继承「用户上次在队伍对比页选过的 Boss」的体型 ⇒ 艾莲 / 苍角等体型相关招式随导航史变。
  // 手动改体型照旧在下次进房间前保持（与 HP / 防御等房间参数同口径）。
  configStore.setEnemy({ bodySize: boss.bodySize ?? DEFAULT_BOSS_BODY_SIZE })
  applyBossLayerBuffs(configStore, boss, phase)
}
