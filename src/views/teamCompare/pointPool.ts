import { computed, onBeforeUnmount, ref, watch, type ComputedRef, type Ref } from 'vue'
import { useCurvePointPool } from '@/composables/curvePointPool'
import { usePointOverride } from '@/composables/usePointOverride'
import { usePointOverrideStore } from '@/stores/pointOverride'
import {
  chartKindOf, computeInteractionTierRows, curveSelectedOf, scatterSelectedOf, teamComparePointId,
  type InteractionTier, type InteractionTierRow, type TeamComparePointIdentity,
} from '@/composables/teamComparePointScenes'
import { withAnalysisScenario } from '@/composables/analysisScenario'
import { deltaKeys } from '@/composables/configDelta'
import { axisMoveNameResolver } from '@/composables/axisMoveName'
import { axisCompareOf, axisDetailOf, axisMarkerLegend } from '@/composables/axisMarker'
import type { buildCurveChart, CurveDatum } from '@/composables/difficultyCurve'
import type { KnobPointName } from '@/composables/difficultyLadder'
import type { SlotSweepPoint } from '@/composables/teamTimeline'
import type { useCatalogStore } from '@/stores/catalog'
import type { BossPresetPhase } from '@/types/bossPreset'
import type { PointScene } from '@/types/configDelta'
import type { TeamComparePoint, TeamPreset } from '@/types/teamPreset'
import { fmt } from '@/utils/format'

type ChartMode = 'scatter' | 'curve' | 'sweep' | 'uplift' | 'impact'
type CurveChart = ReturnType<typeof buildCurveChart>

/** 散点/曲线/选人共用的点级资源池、局部覆盖与交互档对照状态。 */
export function useTeamComparePointPool(deps: {
  chartMode: Ref<ChartMode>
  comparisonInteractionLevel: Ref<InteractionTier>
  selectedPresetById: ComputedRef<Map<string, TeamPreset>>
  selectedPhase: ComputedRef<BossPresetPhase | null>
  curveData: ComputedRef<CurveChart | null>
  chartPts: ComputedRef<Array<TeamComparePoint & { cx: number; cy: number }>>
  xOf: (value: number) => number
  yOf: (value: number) => number
  yMax: ComputedRef<number>
  curveXOf: (value: number) => number
  curveYOf: (value: number) => number
  sweepResult: Ref<{ slot: number } | null>
  slotLabels: readonly string[]
  catalogStore: ReturnType<typeof useCatalogStore>
  pointLabel: (point: KnobPointName) => string
  goldDetail: (label: string) => string
}) {
  const {
    chartMode, comparisonInteractionLevel, selectedPresetById, selectedPhase, curveData, chartPts,
    xOf, yOf, yMax, curveXOf, curveYOf, sweepResult, slotLabels, catalogStore, pointLabel, goldDetail,
  } = deps
/**
 * **逐点资源池明细**（用户 2026-10-16：「难度曲线中的点对应了计算值吗，能显示其资源池吗」
 * /「我本来想看看有没有 4 失衡，伤害为什么低」）。
 *
 * 数据源 = 该点的**现场差分**（`point.scene`，~2.1KB/点）+ 点开时重算一次（50–120ms，
 * `useCurvePointPool`）——不随点携带 41.5KB 的整份引擎结果（LRU 24 键 × 10 队 × 6 档 ≈ 38MB）。
 * 判据：`curvePointPool.test.ts`（重算伤害与该点 `dmg` 逐位相等 / 三份结果同源 / 竞态后发者胜）。
 */
const curvePool = useCurvePointPool()
/**
 * **哪一档的资源池被打开**（T189 泛化；用户 2026-11-03 口径）：
 *
 * > 「**每个点都代表一个金，只有这个能看资源池了**」/「**显示整队的好，单一角色分析是从整队数据
 * >  挑选部分数据来分析的**」
 *
 * ⇒ 三个入口就地打开**同一张卡片、同一份共享视图**：
 * · `curve`   = 难度曲线的档（点曲线点 / 点 3D 点 / 点表行 / 被轴砍掉的档）；
 * · `scatter` = 散点的档（**一个点 = 一个金档**）；
 * · `sweep`   = 选第三人的候选（**整队**——不另造「单角色视图」）。
 *
 * 三者共用同一个 `useCurvePointPool`（它只吃一个 `{base, delta}` 现场差分）与同一份重算结果
 * ⇒ 三个入口不可能各说各话（本仓最怕「两处漂移」）。
 */
type ComparePoolPickBase = {
  key: string
  label: string
  baseLabel: string
  scene?: PointScene
  baseDamage: number
  identity: TeamComparePointIdentity
  tier: InteractionTier
  reason?: string
}
type ComparePoolPick =
  | (ComparePoolPickBase & { kind: 'scatter'; source: TeamComparePoint })
  | (ComparePoolPickBase & { kind: 'curve'; source: CurveDatum; laneKey: string; point: KnobPointName; cost: number; series: { presetId: string; hp: number } })
  | (ComparePoolPickBase & { kind: 'sweep'; source: SlotSweepPoint })
const poolPick = ref<ComparePoolPick | null>(null)
const pointOverrideStore = usePointOverrideStore()
const pointRunSerial = ref(0)
const scatterRunId = ref('scatter-unrun')
const curveRunId = ref('curve-unrun')
const activeInteractionTier = ref<InteractionTier>('manual')
const tierRows = ref<InteractionTierRow[]>([])
const tierRunning = ref(false)
const tierError = ref('')
let poolRequestSerial = 0
let tierRunSerial = 0

/** 点级局部修改：id 含图型、运行、来源档和交互档；原图点与编辑点永不共用数据。 */
const pointOverride = usePointOverride(
  () => poolPick.value?.key ?? '',
  { title: '修改这一档（局部重算）' },
)
const localEditorKind = computed(() => chartKindOf(poolPick.value))
const scatterSelected = computed(() => scatterSelectedOf<TeamComparePoint>(poolPick.value))
const curveSelected = computed(() => curveSelectedOf<CurveDatum>(poolPick.value))
const tierResults = computed<Record<string, import('@/types/pointOverride').PointRecomputeResult | undefined>>(() =>
  Object.fromEntries(tierRows.value.map(row => [row.pointId, pointOverrideStore.resultOf(row.pointId) ?? undefined])),
)
const activeModifiedResult = computed(() => {
  const panel = pointOverride.panelProps.value
  return panel.overrides.length > 0 ? panel.result : null
})
const scatterModifiedMarker = computed(() => {
  const source = scatterSelected.value
  const result = activeModifiedResult.value
  if (!source || !result || localEditorKind.value !== 'scatter') return null
  const original = chartPts.value.find(p => p.presetId === source.presetId && p.goldCount === source.goldCount && p.damage === source.damage)
  return {
    x: original?.cx ?? xOf(source.difficulty),
    sourceY: original?.cy ?? yOf(Math.min(source.hpRatio, yMax.value)),
    y: yOf(Math.min(result.damage / source.bossHp * 100, yMax.value)),
    damage: result.damage,
    ratio: result.damage / source.bossHp * 100,
  }
})
const curveModifiedMarker = computed(() => {
  const source = curveSelected.value
  const result = activeModifiedResult.value
  const pick = poolPick.value
  if (!source || !result || pick?.kind !== 'curve') return null
  const hp = pick.series.hp || selectedPhase.value?.hp || 1
  return {
    x: curveXOf(source.cost),
    sourceY: curveYOf(source.ratio),
    y: curveYOf(result.damage / hp * 100),
    damage: result.damage,
    ratio: result.damage / hp * 100,
  }
})
function modifiedDiamondPath(x: number, y: number, r: number): string {
  return `M ${x} ${y - r} L ${x + r} ${y} L ${x} ${y + r} L ${x - r} ${y} Z`
}
function identityKey(identity: TeamComparePointIdentity): string {
  return JSON.stringify(identity)
}
function resetTierComparison(): void {
  tierRunSerial += 1
  tierRows.value = []
  tierRunning.value = false
  tierError.value = ''
}
/** 行高亮只看来源点，不看当前正在编辑哪个交互档。 */
function pickKeyOf(p: ComparePoolPick): string {
  return p.identity.kind === 'curve'
    ? `curve|${p.identity.laneKey}|${p.identity.point}|${p.identity.cost}`
    : p.identity.kind === 'scatter'
      ? `scatter|${p.identity.presetId}|${p.identity.goldCount}`
      : `sweep|${p.identity.key}`
}

/** 切点/切图/卸载都注销旧编辑点；旧异步资源池只能被丢弃，不能写进新点。 */
function closePointPool(): void {
  poolRequestSerial += 1
  resetTierComparison()
  pointOverride.unregister()
  poolPick.value = null
  curvePool.clear()
}
watch(chartMode, (next, previous) => {
  if (next !== previous) closePointPool()
})
onBeforeUnmount(closePointPool)

function registerPoolPoint(pick: ComparePoolPick): void {
  const state = poolSceneState.value
  const team = Array.isArray(state?.team) ? state.team : []
  const slots = team.flatMap(raw => {
    const row = raw as Record<string, unknown> | null
    const agentId = typeof row?.agentId === 'string' ? row.agentId : ''
    if (!agentId) return []
    const slot = Number(row?.slot)
    return [{
      slot: Number.isFinite(slot) ? slot : team.indexOf(raw),
      name: catalogStore.getAgent(agentId)?.name.zhCN ?? agentId,
      cinema: Number(row?.cinemaLevel ?? 0),
      mod: Number(row?.wEngineModLevel ?? 1),
      potential: Number(row?.potentialLevel ?? 6),
    }]
  })
  const enemy = (state?.enemy ?? {}) as Record<string, unknown>
  pointOverride.register({
    label: pick.label || '这一档',
    subtitle: '按该档现场重放；改动只作用于这一点',
    scene: pick.scene,
    baseDamage: pick.baseDamage,
    slots,
    enemy: {
      hp: Number.isFinite(Number(enemy.hp)) ? Number(enemy.hp) : null,
      battleTime: Number.isFinite(Number(enemy.battleTime)) ? Number(enemy.battleTime) : null,
      stunCountLock: Number.isFinite(Number(enemy.stunCountLock)) ? Number(enemy.stunCountLock) : null,
    },
  })
}
async function activatePoolPick(pick: ComparePoolPick, keepTiers = false): Promise<void> {
  const request = ++poolRequestSerial
  if (!keepTiers) resetTierComparison()
  pointOverride.unregister()
  curvePool.clear()
  poolPick.value = pick
  activeInteractionTier.value = pick.tier
  if (pick.scene) registerPoolPoint(pick)
  await curvePool.load(pick.scene)
  if (request !== poolRequestSerial || poolPick.value?.key !== pick.key) return
}
async function openPointPool(pick: ComparePoolPick): Promise<void> {
  if (poolPick.value?.key === pick.key) { closePointPool(); return }
  await activatePoolPick(pick)
}
async function selectInteractionTier(tier: InteractionTier): Promise<void> {
  const pick = poolPick.value
  const row = tierRows.value.find(item => item.tier === tier)
  if (!pick || pick.kind === 'sweep' || !row) return
  await activatePoolPick({
    ...pick,
    key: row.pointId,
    label: `${pick.baseLabel} · ${row.label}`,
    scene: row.scene,
    baseDamage: row.damage,
    tier,
  }, true)
}
async function runTierComparison(): Promise<void> {
  const pick = poolPick.value
  if (!pick?.scene || pick.kind === 'sweep') return
  const presetId = pick.kind === 'scatter' ? pick.source.presetId : pick.series.presetId
  const preset = selectedPresetById.value.get(presetId)
  if (!preset) { tierError.value = '找不到来源点的队伍预设，请重新计算'; return }
  const request = ++tierRunSerial
  const sourceKey = identityKey(pick.identity)
  tierRunning.value = true
  tierError.value = ''
  try {
    const rows = await withAnalysisScenario(s => computeInteractionTierRows(s, {
      sourceScene: pick.scene!,
      preset,
      identity: pick.identity,
    }))
    if (request !== tierRunSerial || !poolPick.value || identityKey(poolPick.value.identity) !== sourceKey) return
    tierRows.value = rows
    await selectInteractionTier('manual')
  } catch (error) {
    if (request === tierRunSerial) tierError.value = error instanceof Error ? error.message : String(error)
  } finally {
    if (request === tierRunSerial) tierRunning.value = false
  }
}

/**
 * 这一档的**现场 state**（= 运行基线 + 该档差分；没有现场 ⇒ null）。
 * 逐槽读数与敌人读数都从它取——不读 UI store（该档可能是另一个金档 / 另一个金数分配）。
 */
const poolSceneState = computed<Record<string, unknown> | null>(() => {
  const scene = poolPick.value?.scene
  if (!scene) return null
  const merged: Record<string, unknown> = { ...scene.base }
  for (const key of Object.keys(scene.delta)) {
    const base = merged[key]
    const patch = scene.delta[key]
    // 差分记的是**完整值**（见 configDelta 语义第 1 条）⇒ 直接覆盖，不做深合并
    merged[key] = patch ?? base
  }
  return merged
})
/** 点是否可查明细：该档采到了现场（`collectScenes` 开着） */
function canInspectPoint(p: { scene?: unknown }): boolean {
  return !!p.scene
}
/**
 * 3D 图点选 → 认回 2D 那套「哪一道的哪个档」（`CurveDatum` 从 `buildCurveChart` 的 series 里按
 * `laneKey` + 点名 + 难度三元组查回——3D 组件只报身份，不搬数据，见其 `pick` 事件）。
 */
function onCurve3dPick(laneKey: string, point: KnobPointName, cost: number) {
  const s = curveData.value?.series.find(x => x.laneKey === laneKey)
  const p = s?.points.find(x => x.point === point && Math.abs(x.cost - cost) < 1e-9)
  if (s && p) void inspectCurvePoint(s.laneKey, p, 'point')
}

/** 难度曲线：来源读数严格取该档 p.dmg / p.scene，不拿当前 UI 配置代替。 */
async function inspectCurvePoint(laneKey: string, p: CurveDatum, source: 'point' | 'axisTruncated', reason = '') {
  const series = curveData.value?.series.find(item => item.laneKey === laneKey)
  if (!series) return
  const identity: TeamComparePointIdentity = { kind: 'curve', runId: curveRunId.value, laneKey, point: p.point, cost: p.cost }
  const tier: InteractionTier = 'manual'
  const baseLabel = `该档资源池 · ${pointLabel(p.point)} · 操作难度 ${fmt(p.cost, 1)} 点（${laneKey}）`
  await openPointPool({
    kind: 'curve', key: teamComparePointId(identity, tier), label: baseLabel, baseLabel,
    scene: p.scene, baseDamage: p.dmg, source: p, series, identity, tier, laneKey, point: p.point, cost: p.cost,
    reason: source === 'axisTruncated' ? reason : '',
  })
}
/** 散点：来源读数严格取该点 p.damage / p.scene；交互档进入点身份。 */
async function inspectScatterPoint(p: TeamComparePoint) {
  const identity: TeamComparePointIdentity = { kind: 'scatter', runId: scatterRunId.value, presetId: p.presetId, goldCount: p.goldCount }
  const tier = comparisonInteractionLevel.value
  const baseLabel = `这一档资源池 · ${p.presetName} · ${p.goldLabel}（${p.goldCount} 金）`
  await openPointPool({
    kind: 'scatter', key: teamComparePointId(identity, tier), label: baseLabel, baseLabel,
    scene: p.scene, baseDamage: p.damage, source: p, identity, tier,
  })
}
/** 选第三人继续复用同一面板，但不显示散点/曲线专属的四档对照。 */
async function inspectSweepPoint(p: SlotSweepPoint) {
  const slot = sweepResult.value?.slot
  const slotText = slot === undefined ? '' : `${slotLabelsForSlot(slot)} · `
  const identity: TeamComparePointIdentity = { kind: 'sweep', runId: 'current', key: p.candidateId }
  const tier: InteractionTier = 'manual'
  const baseLabel = `这一档资源池 · ${slotText}${p.candidateName} · ${goldDetail(p.goldLabel)}`
  await openPointPool({
    kind: 'sweep', key: teamComparePointId(identity, tier), label: baseLabel, baseLabel,
    scene: p.scene, baseDamage: p.damage, source: p, identity, tier,
  })
}
/** 槽位名（第三人候选行的抬头用；与页头槽位选择同一份 `slotLabels`） */
function slotLabelsForSlot(slot: number): string {
  return slotLabels[slot as 0 | 1 | 2] ?? `槽${slot + 1}`
}
/** 这一行是否正是当前打开的资源池档（行高亮；与图上「点中的点」同一份状态） */
function isPoolOpen(r: { laneKey: string; point: KnobPointName; cost: number }): boolean {
  const p = poolPick.value
  return !!p && p.kind === 'curve' && pickKeyOf(p) === `curve|${r.laneKey}|${r.point}|${r.cost}`
}
/**
 * 行内「资源池」按钮 / 整行点击 ⇒ 展开该档资源池（用户 2026-11-02「**每个计算点都能展示细致资源池**最好」）。
 * 复用图上点选那条链（`inspectCurvePoint`）——同一份 `poolPick`，图上与表上不会各说各话。
 */
function openRowPool(r: { laneKey: string; point: KnobPointName; datum: CurveDatum; canOpen: boolean }) {
  if (!r.canOpen) return
  void inspectCurvePoint(r.laneKey, r.datum, 'point')
}
/** 轴态图例（唯一来源 = `axisMarkerLegend()`；页面不手写第二套形状↔含义映射） */
const axisLegend = axisMarkerLegend()
/**
 * 「这一档的轴」视图（R10）——**只从本档重算结果读**（`curvePool.pool.value`），不在页面重算判定。
 * `axisDetailOf` 的分组口径住 `composables/axisMarker.ts`（纯函数，有判据）。
 */
const curveAxisDetail = computed(() => {
  const picked = poolPick.value
  const pool = curvePool.pool.value
  const curvePicked = picked && picked.kind === 'curve' ? picked : null
  // 没选中点 / 本档还没重算完 ⇒ 空态（**不编**一个「无轴」出来）
  const empty = axisDetailOf(
    { kind: 'none', skipped: { time: 0, decibel: 0, energy: 0, sway: 0, family: 0 }, skippedTotal: 0, fallback: false },
    null,
    (slot, moveId) => axisMoveNameOf(slot, moveId),
  )
  if (!curvePicked || !pool) return empty
  const series = curveData.value?.series.find(x => x.laneKey === curvePicked.laneKey)
  // 曲线上的点优先；不在曲线上 = 被轴砍掉的档（`axisTruncated`）
  const pt = series?.points.find(x => x.point === curvePicked.point && Math.abs(x.cost - curvePicked.cost) < 1e-9)
  const axis = pt?.axis
    ?? series?.axisTruncated.find(t => t.point === curvePicked.point && t.x !== undefined && Math.abs(t.x - curvePicked.cost) < 1e-9)?.axis
  if (!axis) return empty
  return axisDetailOf(axis, pool.axisStack, (slot, moveId) => axisMoveNameOf(slot, moveId))
})
/** 交互 / 合轴吸收 / 合轴节省的三项并排（缺省 null + 原因，不写 0——见 `axisCompareOf`） */
const curveAxisCompare = computed(() => {
  const picked = poolPick.value
  // 「交互 / 合轴」三项并排只对**曲线档**有意义（散点/第三人没有轴预设可对照）⇒ 非 curve 一律空态
  if (!picked || picked.kind !== 'curve') return axisCompareOf({})
  const series = curveData.value?.series.find(x => x.laneKey === picked.laneKey)
  const pt = series?.points.find(x => x.point === picked.point && Math.abs(x.cost - picked.cost) < 1e-9)
  const pool = curvePool.pool.value
  return axisCompareOf({
    interactions: pt?.interactions ?? null,
    absorb: pt?.knobs.absorb ?? null,
    stack: pool?.axisStack ?? null,
  })
})
/**
 * 招式名解析（轴视图用）= **共享解析器** `composables/axisMoveName.ts`（2026-10-30 收敛）。
 * 与资源池·逐窗兑现图同一份口径：平A 标识 → 模块连段名 → 目录倍率表 → 回落 `moveId`。
 * 解析不到就回落 `moveId`（**不编名字**：编一个像真的中文比显示 id 更危险）。
 */
const axisMoveNameOf = axisMoveNameResolver({
  // 轴详情必须解析**选中点现场**的角色；UI store 可能正停在另一支队。
  agentIdOf: slot => {
    const team = poolSceneState.value?.team
    const row = (Array.isArray(team) ? team[slot] : null) as Record<string, unknown> | null
    return typeof row?.agentId === 'string' ? row.agentId : ''
  },
  skillsOf: agentId => catalogStore.getAgentSkills(agentId),
})
/**
 * **共享视图的抬头与口径**（喂 `ResourcePoolView` 的 `title` / `reason`）。
 *
 * 抬头 = 「这一档」的身份（道键 + 档名 + 操作难度）；口径 = 该档重放现场怎么来的。
 * 该档**没采到现场**（`pool` 空）时口径换成「未采」那句——共享视图对空快照就渲染它，
 * 不在页面另写一套空态（两个入口一个口径）。判据 `curvePointPool.test.ts`。
 */
const poolTitle = computed<string>(() => poolPick.value?.label ?? '')
/**
 * 面板口径（**各入口自己那句「这一档的现场是怎么来的」**；同一份 `restoreStateDelta` 重放链）。
 * 该档没采到现场（`pool` 空）⇒ 换成「未采」那句——共享视图对空快照就渲染它，不在页面另写空态。
 */
const poolReason = computed<string>(() => {
  const pick = poolPick.value
  if (!pick) return ''
  if (!curvePool.pool.value) {
    return '该档未采现场（本次运行没有带现场差分）⇒ 不显示资源池，也不编数据。'
  }
  const replay = '把该档采到的现场差分写回一个独立场景（restoreStateDelta）再算一次 ⇒ '
    + '伤害与该档读数逐位相等（判据 pointSceneCapture.test.ts）。'
  if (pick.kind === 'scatter') {
    return `口径 = **这一个金档**的现场重放（一个点 = 一个金，用户 2026-11-03）：${replay}`
      + '下面这些块 = 该金档的资源池（配置就是这一点算出来的那份，不是预算分配后的近似）。'
  }
  if (pick.kind === 'sweep') {
    return `口径 = **整队**候选那一档的现场重放：${replay}`
      + '下面这些块 = 该候选在场时**整支队**的资源池（单一角色分析是从这份整队数据里挑子集看，不另造视图）。'
  }
  const base = '口径 = 那一点的现场重放（不是全关档、也不是终点档）：' + replay
    + '所以下面这些块 = 曲线该档的资源池：能量/喧响/失衡/积蓄与招式执行计划都按那一档的交互与吸收率算。'
  return pick.reason
    ? base + ' ⚠ 这一档轴没打完（' + pick.reason + '）⇒ 它不在曲线上（按你的口径「达不到要求就不算」），但引擎算过的数如实给出来，用来看「差在哪」。'
    : base
})

/** 被砍档（R10 打叉）的悬停态：与曲线点 hover（`curveHover`）分开，两者图形不同、文案不同 */
const cutHover = ref<{ si: number; ci: number } | null>(null)
/** 选中点相对运行起点的**输入变动键**（诊断用：一眼看出这一档改了队伍还是机制设置） */
/**
 * 打开的那一档相对**运行起点**的输入变动键（诊断用：一眼看出这一档改了队伍还是机制设置）。
 * 三个入口统一读 `pick.scene.delta`（曲线点以前要走 `curveData` 反查，现在不必——差分本来就在手上）。
 */
const poolChangedKeys = computed<string[]>(() => deltaKeys(poolPick.value?.scene?.delta))
/** config state 键 → 可读名（只列难度曲线真会动的那些，其余回落键名——不编一个看起来像真的中文） */
const STATE_KEY_LABELS: Record<string, string> = {
  team: '队伍配置（角色/命座/音擎/驱动盘/交互次数/权重）',
  mechanicSettings: '机制设置（合轴吸收率等）',
  enemy: '敌人（Boss 数值）',
  globalBuffs: '全局 Buff（含关卡 buff）',
  appliedBoss: '已应用 Boss 预设',
  stunAxes: '失衡轴',
  stunAxisPlans: '轴内计划',
  useStunAxis: '轴模式开关',
  timeWeightStrategy: '时间权重策略',
  interactionsLocked: '交互锁定',
  teammateBuffSelections: '队友 Buff 勾选',
  wEngineEffectCoverages: '音擎效果覆盖率',
  discEffectCoverages: '驱动盘效果覆盖率',
  comboAlignOverrides: '合轴率覆盖',
}
function stateKeyLabel(key: string): string {
  return STATE_KEY_LABELS[key] ?? key
}

  return {
    curvePool, poolPick, pointRunSerial, scatterRunId, curveRunId, activeInteractionTier, tierRows,
    tierRunning, tierError, pointOverride, tierResults, scatterModifiedMarker, curveModifiedMarker,
    modifiedDiamondPath, closePointPool, selectInteractionTier, runTierComparison, canInspectPoint,
    onCurve3dPick, inspectCurvePoint, inspectScatterPoint, inspectSweepPoint, isPoolOpen, openRowPool,
    axisLegend, curveAxisDetail, curveAxisCompare, poolTitle, poolReason, cutHover, poolChangedKeys, stateKeyLabel,
  }
}
