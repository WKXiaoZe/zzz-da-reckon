/**
 * **局部重算：把「一个已计算的点 + 用户覆盖」重新算成一个新读数**（用户 2026-11-29 需求）。
 *
 * > 「可以对已经计算的内容进行局部修改，然后局部重算画出新的图」
 *
 * ## 复用什么
 *
 * 一个点的现场本来就是「运行基线 + 差分」（`types/configDelta.ts#PointScene`），重放是
 * `restoreStateDelta`；重算跑在独立场景（`withAnalysisScenario`）里 ⇒ **UI store 全程不被碰**。
 * 本模块只加一件事：在重放之后、求值之前，把用户覆盖写进**这一份现场**。
 *
 * ```
 * withAnalysisScenario(s => {
 *   restoreStateDelta(s.config, scene.base, scene.delta)   ← 回到那个点
 *   applyOverridesToState(s.config.$state, overrides)       ← 再盖一层人给的改动
 *   read(s.calc)                                           ← 求值
 * })
 * ```
 *
 * ## 为什么必须「重算后核对金数」而不是「让用户自己看着办」
 *
 * 用户原话：「有些对比固定了金数，你这里修改之后就需要正确标注，**不能说改了以后别人图表显示
 * 6 金对比，结果其中有个悄悄弄成 36 金**，就不公平了」。
 * ⇒ `checkPointConstraints` 在**同一份覆盖后现场**上重算「限定金 / 交互预算 / 锁定失衡次数 /
 * 战斗时间」，与覆盖前逐项比对；任何一项翻转 ⇒ `changed: true`，展示层必须标红并把
 * `detail` 写进图注。**引擎不会替你拦**（金数不是输入，是事后统计量），所以这一层不能省。
 *
 * ## 判据
 *
 * `__tests__/pointRecompute.test.ts`：
 * ① 无覆盖 ⇒ 重算读数与原点逐位相等（重放可信）；
 * ② 改影画 0→2 ⇒ 伤害上升且**限定金同步 +2**、`changed: true`（这正是「悄悄 36 金」的护栏）；
 * ③ 覆盖只落在场景里：调用后 UI store 的 `team` / `enemy` 一字节没变；
 * ④ 改敌人血量 ⇒ 金数不变、血量项 `changed: true`。
 */
import { cloneConfigState, withAnalysisScenario, type AnalysisScenario } from '@/composables/analysisScenario'
import { captureState, restoreStateDelta, stateDeltaOf } from '@/composables/configDelta'
import { applyOverridesToConfig } from '@/composables/pointOverride'
import { memberLimitedGold } from '@/composables/limitedGold'
import { getActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { SUBSTAT_BUDGET_SETTINGS } from '@/core/substatOptimizer'
import { useCatalogStore } from '@/stores/catalog'
import type { PointOverride, PointConstraintCheck, PointRecomputeResult } from '@/types/pointOverride'
import type { PointScene } from '@/types/configDelta'
import type { BoardEvaluation, ScenarioProvenance } from '@/composables/manualBoard'
import type { SetupCode } from '@/utils/setupCode'
import { applyWorkbenchRoom, type WorkbenchRoomSelection } from '@/composables/bossRoom'
import { applyWorkbenchSetupCodes, type WorkbenchSetupCode } from '@/composables/freeCompare/engine'
import { METRICS, TOTAL_KEY, type MetricVector } from '@/composables/freeCompare/metrics'
import { withTeamAwareRecommendationResolver } from '@/composables/teamAwareRecommendation'

interface HitContribution {
  damage: number
  count: number
  agentId: string
  id: string
  slot: number
  type: string
  sourceTag?: string
}
function hitLineMetricKey(row: HitContribution): string {
  return ['line', row.agentId, row.id, row.slot, row.type, row.sourceTag ?? ''].map(part => encodeURIComponent(String(part))).join(':')
}
function emptyMetricVector(): MetricVector { return { [TOTAL_KEY]: 0 } }
function addHitToVector(out: MetricVector, row: HitContribution, dt: number): void {
  const value = row.damage / dt
  out[TOTAL_KEY] = (out[TOTAL_KEY] ?? 0) + value
  if (row.agentId) out[row.agentId] = (out[row.agentId] ?? 0) + value
  const key = hitLineMetricKey(row)
  out[key] = (out[key] ?? 0) + value
}

/** 局部重算的入参 */
export interface PointRecomputeInput {
  /** 该点的现场（缺省 = 用 UI store 当前现场，等价于「就地改当前点」） */
  scene?: PointScene
  /** 用户覆盖（顺序即展示顺序） */
  overrides: readonly PointOverride[]
  /**
   * 原读数（覆盖前）；缺省 `null` ⇒ 先重放一次读基线（**多一次全量求值**，50–230ms）。
   * 比较页手上通常已经有该点读数，直接传进来即可省这一次。
   */
  baseDamage?: number | null
}

/**
 * 从一份现场算「限定金」（= `teamGoldOf` 的输入口径：限定 S 角色本体 + 影画 + 限定音擎本体 + 精炼）。
 *
 * 为什么这里不直接调 `teamCompare.teamGoldOf`：那一支的入参是「三份平行数组」，而这里的输入是
 * **一份重放出来的现场**（也可能是场景里刚被覆盖过的现场）。金数公式仍走 `limitedGold#memberLimitedGold`
 * （单一事实源，规则 11），音擎别名仍走 catalog 的 `getWEngine` 解析（与 `teamCompare#isLimitedWEngine` 同口径）。
 */
export function limitedGoldOfState(state: Record<string, unknown>): number {
  const team = state.team
  if (!Array.isArray(team)) return 0
  const members = team.flatMap(raw => {
    const row = raw as Record<string, unknown> | null
    const agentId = typeof row?.agentId === 'string' ? row.agentId : ''
    if (!agentId) return []
    return [{
      agentId,
      mindscape: toNumber(row?.cinemaLevel, 0),
      phase: toNumber(row?.wEngineModLevel, 1),
      weaponId: canonicalWEngineId(typeof row?.wEngineId === 'string' ? row.wEngineId : ''),
    }]
  })
  return members.reduce((sum, m) => sum + memberLimitedGold(m), 0)
}

/**
 * 音擎 id → catalog 主 id（旧别名经 `getWEngine` 的 legacyIds 解析；未收录原样返回；空串不碰 store）。
 * 与 `teamCompare` 里那份私有实现同口径（那边是私有函数，不导出；这里的消费方是「现场里的 id」，
 * 不是「store 里的 id」，故各自包一层但共用同一解析入口 `catalogStore.getWEngine`）。
 */
function canonicalWEngineId(id: string): string {
  if (!id) return ''
  // 纯函数可单测：没有活跃 pinia 时退回原始 id（与「catalog 未收录原样返回」同一条回退，
  // 不是「猜一个主 id」——别名解析只可能**收窄**到主 id，收不到就保持原样）
  if (!hasActivePinia()) return id
  return useCatalogStore().getWEngine(id)?.id ?? id
}

/** 是否存在活跃 pinia（`getActivePinia()` 抛错前先问；零副作用的探测） */
function hasActivePinia(): boolean {
  try {
    return getActivePinia() !== undefined
  } catch {
    return false
  }
}

function toNumber(v: unknown, fallback: number): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

/** 交互次数字段（与 `stores/config.ts#ACTION_COUNT_BOUNDS` 同源的一份只读键表，只用于求和展示） */
const INTERACTION_FIELDS = [
  'parryCount', 'dodgeCounterCount', 'blockCount', 'perfectBlockCount',
  'dualCounterCount', 'assaultOrderCount',
] as const

/** 全队交互次数总和（覆盖前 / 覆盖后比对用；「交互预算被悄悄改了」与金数同型） */
export function interactionTotalOfState(state: Record<string, unknown>): number {
  const team = state.team
  if (!Array.isArray(team)) return 0
  let sum = 0
  for (const raw of team) {
    const row = raw as Record<string, unknown> | null
    if (!row) continue
    for (const field of INTERACTION_FIELDS) sum += toNumber(row[field], 0)
  }
  return sum
}

/**
 * **约束核对**：把「覆盖前现场」与「覆盖后现场」的四个被钉住的量逐项比对。
 *
 * 这四项 = 用户实际会被图表误导的那几处：
 * - `gold`：限定金（图表写着「6 金对比」，实际偷偷 36 金）；
 * - `interactions`：交互次数总和（图表写着「同等操作量」，实际多打了 10 刀）；
 * - `stunLock`：锁定失衡次数（「固定锁 3 次失衡」被覆盖解掉 ⇒ 多了几个失衡窗）；
 * - `battleTime`：战斗时间（尺子变了，「DPS」与别人不可比）。
 */
export function checkPointConstraints(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): PointConstraintCheck[] {
  const goldBefore = limitedGoldOfState(before)
  const goldAfter = limitedGoldOfState(after)
  const intBefore = interactionTotalOfState(before)
  const intAfter = interactionTotalOfState(after)
  const lockBefore = toNumber((before.enemy as Record<string, unknown> | undefined)?.stunCountLock, -1)
  const lockAfter = toNumber((after.enemy as Record<string, unknown> | undefined)?.stunCountLock, -1)
  const timeBefore = toNumber((before.enemy as Record<string, unknown> | undefined)?.battleTime, 180)
  const timeAfter = toNumber((after.enemy as Record<string, unknown> | undefined)?.battleTime, 180)
  return [
    {
      id: 'gold', label: '限定金', before: goldBefore, after: goldAfter, changed: goldBefore !== goldAfter,
      ...(goldBefore !== goldAfter
        ? { detail: `金数由 ${goldBefore} 变为 ${goldAfter}（差 ${goldAfter - goldBefore}）：这一档已不是同金对比，图表必须如实标注` }
        : {}),
    },
    {
      id: 'interactions', label: '交互次数合计', before: intBefore, after: intAfter, changed: Math.abs(intBefore - intAfter) > 1e-9,
      ...(Math.abs(intBefore - intAfter) > 1e-9
        ? { detail: `交互总数由 ${intBefore} 变为 ${intAfter}：操作量不再与其它档相同` }
        : {}),
    },
    {
      id: 'stunLock', label: '锁定失衡次数', before: lockBefore, after: lockAfter, changed: lockBefore !== lockAfter,
      ...(lockBefore !== lockAfter
        ? { detail: lockBefore < 0
            ? `原档未锁失衡，改动后锁在 ${lockAfter} 次（口径从「自由收敛」变成「钉死」，不可与其它档直接比）`
            : lockAfter < 0
              ? `原档锁在 ${lockBefore} 次，改动后解除锁定（失衡次数会自由收敛，可能与其它档不同）`
              : `锁定失衡次数由 ${lockBefore} 变成 ${lockAfter}` }
        : {}),
    },
    {
      id: 'battleTime', label: '战斗时间', before: timeBefore, after: timeAfter, changed: Math.abs(timeBefore - timeAfter) > 1e-9,
      ...(Math.abs(timeBefore - timeAfter) > 1e-9
        ? { detail: `战斗时间由 ${timeBefore}s 变为 ${timeAfter}s：DPS / 总分与其它档不在同一把尺上` }
        : {}),
    },
  ]
}

/**
 * **拆一份现场成「基线 + 差分」**（页面的登记入口用它，避免每个页面各写一遍合并逻辑）。
 *
 * 用途：某些入口手上只有一个**合并后的现场**（如人工记录板把「该点的参数」整份存下来），
 * 而不是分析器产出的 `{base, delta}`。`pointRecompute` 要的是后者 ⇒ 这里把前者拆开：
 * `base` = 当前 UI 现场（重放起点），`delta` = 这份现场相对它的差异（完整值，见 configDelta 语义）。
 *
 * ⚠ 合并现场里出现的每个根键都会被写进 delta ⇒ 重放时**整键覆盖**。若某个键在合并现场里
 * 不完整（例如只存了半个 `team` 数组），重放出来的现场就是半个——**调用方必须存完整值**。
 */
export function sceneFromState(
  state: Record<string, unknown>,
  base: Record<string, unknown>,
): PointScene {
  const delta: Record<string, unknown> = {}
  for (const key of Object.keys(state)) {
    if (JSON.stringify(base[key]) !== JSON.stringify(state[key])) delta[key] = state[key]
  }
  return { base, delta }
}

/**
 * **跑一次局部重算**（唯一入口）。
 *
 * 求值次数：`baseDamage` 给了就 1 次，没给就 2 次（先重放读基线）。单次全队求值 50–230ms
 * （`useResourceCalc` 头注释的实测区间），所以按需调用、不要放进响应式 computed。
 *
 * **竞态**由调用方负责（比较页已有令牌范式，见 `curvePointPool`）：本函数是纯 async，不持有状态。
 */
export async function recomputePointWithOverrides(
  input: PointRecomputeInput,
): Promise<PointRecomputeResult> {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now()
  const overrides = [...input.overrides]
  const needBase = input.baseDamage == null

  return withAnalysisScenario(async scenario => {
    // `AnalysisScenario` 的 config 已经是 `EvalConfig`（见 `analysisScenario.ts#AnalysisContext`），
    // 这里**不再写一遍类型**（判据 29：恒等断言把已知类型又写一遍 ⇒ 红）
    const config = scenario.config
    const state = config.$state as unknown as Record<string, unknown>

    // ── ① 回到那个点（缺省 = 当前 UI 现场，因为没给 scene）──
    if (input.scene) restoreStateDelta(config, input.scene.base, input.scene.delta)

    // 覆盖前现场快照（逐键深拷贝：下面要原地改写 state）
    const before = cloneState(state)
    let baseDamage = input.baseDamage ?? null
    if (needBase) baseDamage = numericOf(scenario.calc.teamTotalDamage.value)

    // ── ② 盖一层用户覆盖，再求值 ──
    const applied = applyOverridesToConfig(config, overrides)
    if (applied.skipped.length > 0) {
      throw new Error(`[pointOverride] 覆盖未应用：${applied.skipped.join('、')}；已中止重算，不返回静默旧值`)
    }
    const damage = numericOf(scenario.calc.teamTotalDamage.value)
    const after = cloneState(state)

    // ── ③ 核对被钉住的量（金数等），翻转就如实报 ──
    const checks = checkPointConstraints(before, after)
    const deltaDamage = damage - (baseDamage ?? damage)
    const deltaPct = baseDamage && baseDamage !== 0 ? deltaDamage / baseDamage : null
    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now()
    return {
      damage,
      baseDamage: baseDamage ?? damage,
      deltaDamage,
      deltaPct,
      checks,
      overrideCount: overrides.length,
      ms: t1 - t0,
    } satisfies PointRecomputeResult
  })
}

/** 逐键深拷贝（与 `configDelta#captureState` 同口径：保留 undefined / NaN） */
function cloneState(state: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(state)) out[key] = cloneValue(state[key])
  return out
}

function cloneValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(cloneValue)
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(value as Record<string, unknown>)) {
    out[key] = cloneValue((value as Record<string, unknown>)[key])
  }
  return out
}

function numericOf(v: unknown): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

export interface EvaluateWorkbenchPointInput {
  /** Worker 显式注入自己重建的场景；主线程缺省由 withAnalysisScenario 隔离。 */
  analysis?: AnalysisScenario
  scene: PointScene
  room?: WorkbenchRoomSelection
  slotCodes?: Partial<Record<number, WorkbenchSetupCode>>
  overrides?: readonly PointOverride[]
  sceneSource?: ScenarioProvenance['sceneSource']
  origin?: ScenarioProvenance['origin']
  engineInstanceId?: string
}
export interface EvaluateWorkbenchPointResult {
  scene: PointScene
  evaluation: BoardEvaluation
  provenance: ScenarioProvenance
}

export interface PreparedWorkbenchScenario {
  config: AnalysisScenario['config']
  calc: AnalysisScenario['calc']
  catalog: ReturnType<typeof useCatalogStore>
  room: WorkbenchRoomSelection
  roomResult: ReturnType<typeof applyWorkbenchRoom>
  setup: ReturnType<typeof applyWorkbenchSetupCodes>
  applied: ReturnType<typeof applyOverridesToConfig>
  before: Record<string, unknown>
  after: Record<string, unknown>
  dt: number
}

/** P3同帧分解也复用此装配；禁止在调用方复制房间/代码/覆盖顺序。 */
export async function prepareWorkbenchScenario(
  scenario: AnalysisScenario,
  input: Omit<EvaluateWorkbenchPointInput, 'analysis'>,
): Promise<PreparedWorkbenchScenario> {
  const config = scenario.config
  const catalog = useCatalogStore()
  const bossPresetFile = catalog.bossPresetFile
  if (!bossPresetFile) throw new Error('Boss 房间数据尚未加载')
  const budgetBefore = SUBSTAT_BUDGET_SETTINGS.map(id => config.mechanicSettings[id])
  const { before, room, roomResult, setup, applied } = withTeamAwareRecommendationResolver(config, catalog, () => {
    restoreStateDelta(config, input.scene.base, input.scene.delta)
    const before = cloneState(config.$state as unknown as Record<string, unknown>)
    const room = input.room ?? { boss: null, layerSource: null, layerBoss: null, periodCardIndex: null }
    const roomResult = input.room
      ? applyWorkbenchRoom(config, room, bossPresetFile)
      : { environmentSummary: '沿用场景已有房间（未重应用 Boss）', declaredOnly: [] }
    const setup = applyWorkbenchSetupCodes(scenario.calc, config, catalog, input.slotCodes ?? {})
    const applied = applyOverridesToConfig(config, input.overrides ?? [])
    return { before, room, roomResult, setup, applied }
  })
  const budgetChanged = SUBSTAT_BUDGET_SETTINGS.some((id, index) => config.mechanicSettings[id] !== budgetBefore[index])
  if (budgetChanged) {
    // 预算 watcher 是 pre-flush：先让它在正常全局端口下结束，再只修正本场景的自动分配槽。
    // 不把场景 resolver 跨 await 挂到全局，也绝不覆盖用户手改槽。
    await nextTick()
    withTeamAwareRecommendationResolver(config, catalog, () => {
      for (let slot = 0; slot < config.team.length; slot++) {
        if (!config.team[slot]?.agentId || config.subStatAllocationManual[slot]) continue
        config.applyBuildRecommendationForSlot(slot)
      }
    })
  }
  const after = config.$state as unknown as Record<string, unknown>
  const dt = Math.max(1, Number(config.enemy.battleTime) || 180)
  return { config, calc: scenario.calc, catalog, room, roomResult, setup, applied, before, after, dt }
}

/** 操作台唯一求值入口：scene → room → slotCodes → overrides → 一次 21Y/约束读取。 */
export async function evaluateWorkbenchPoint(
  input: EvaluateWorkbenchPointInput,
): Promise<EvaluateWorkbenchPointResult> {
  const run = async (scenario: AnalysisScenario): Promise<EvaluateWorkbenchPointResult> => {
    const { config, catalog, room, roomResult, setup, applied, before, after, dt } = await prepareWorkbenchScenario(scenario, input)
    const metrics = emptyMetricVector()
    for (const def of METRICS) {
      const vector = def.read(scenario.calc, { hp: config.enemy.hp })
      metrics[def.id] = vector[TOTAL_KEY] ?? 0
      for (const [key, value] of Object.entries(vector)) {
        if (key !== TOTAL_KEY) metrics[`${def.id}:${key}`] = value
      }
    }
    for (const row of scenario.calc.damagePoolRows.value) {
      addHitToVector(metrics, {
        damage: row.totalDamage,
        count: row.count,
        agentId: row.agentId,
        id: row.id,
        slot: row.slot,
        type: row.type,
        ...(row.sourceTag ? { sourceTag: row.sourceTag } : {}),
      }, dt)
    }
    const catalogGeneratedAt = catalog.bossPresetFile?.generatedAt || 'catalog.json'
    const engineInstanceId = input.engineInstanceId ?? 'main-thread'
    const declaredOnly = [...roomResult.declaredOnly]
    const environmentSummary = [roomResult.environmentSummary, ...setup.downgrades.map(row => `下位音擎：${row}`)].join('；')
    const coverageViolations = applied.skipped.map(path => ({ id: 'override-skipped', message: `覆盖未应用：${path}` }))
    const evaluation: BoardEvaluation = {
      metrics,
      catalogGeneratedAt,
      engineInstanceId,
      environmentSummary,
      declaredOnly,
      checks: checkPointConstraints(before, after),
      coverageViolations,
    }
    const provenance: ScenarioProvenance = {
      sceneSource: input.sceneSource ?? 'current',
      slotCodes: Object.fromEntries(Object.entries(input.slotCodes ?? {}).flatMap(([slot, code]) => code ? [[slot, cloneConfigState(code)]] : [])) as Record<string, SetupCode>,
      room: cloneConfigState(room),
      roomApplied: input.room !== undefined,
      catalogGeneratedAt,
      engineInstanceId,
      environmentSummary,
      declaredOnly,
      overrides: cloneConfigState([...(input.overrides ?? [])]),
      ...(input.origin ? { origin: cloneConfigState(input.origin) } : {}),
    }
    const current = captureState(config)
    return {
      scene: { base: captureState({ $state: input.scene.base }), delta: stateDeltaOf(input.scene.base, current) },
      evaluation,
      provenance,
    }
  }
  return input.analysis ? run(input.analysis) : withAnalysisScenario(run)
}

