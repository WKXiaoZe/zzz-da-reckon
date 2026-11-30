/**
 * TeamComparePage 的单一页面状态与求值入口。
 * 视图只接收下方按模式分组后的接口；本函数只由页面壳调用一次。
 * 求值函数体从 TeamComparePage.vue 逐字搬移，禁止在结构拆分批改数值口径。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type BossImpactPanel from '@/components/BossImpactPanel.vue'
import { buildBossHpCurve, buildEnvLanes, deriveVersionAxis, type VersionLane } from '@/composables/difficultyCurve3d'
import { useConfigStore } from '@/stores/config'
import { useCatalogStore } from '@/stores/catalog'
import { computeTeamComparePoints, generateGoldConfigurations } from '@/composables/teamCompare'
import { INTERACTION_LABELS, BOSS_ATTACK_INTERACTIONS, defaultInteractionFormula } from '@/composables/operationalDifficulty'
import { datasetFromTeamGold } from '@/composables/analysis/dataset'
import { publishAnalysis } from '@/composables/analysis/transfer'
import { cloneConfigState, withAnalysisScenario } from '@/composables/analysisScenario'
import { persistedRef } from '@/composables/persistedRef'
import { useBatchOwner } from '@/composables/batchTask'
import { runDifficultyCurves } from '@/composables/difficultyCurveRunner'
import { computeCinemaUpliftGrid, type CinemaUpliftGridResult, type GridColSpec, type GridRowSpec } from '@/composables/cinemaUpliftGrid'
import { useCurvePointPool } from '@/composables/curvePointPool'
import { usePointOverride } from '@/composables/usePointOverride'
import { usePointOverrideStore } from '@/stores/pointOverride'
import {
  chartKindOf, computeInteractionTierRows, curveSelectedOf, scatterSelectedOf, teamComparePointId,
  type InteractionTier, type InteractionTierRow, type TeamComparePointIdentity,
} from '@/composables/teamComparePointScenes'
import { deltaKeys } from '@/composables/configDelta'
import { axisMoveNameResolver } from '@/composables/axisMoveName'
import { currentRowFusionRules } from '@/logicEditor/fusion'
import { assignLabelLanes, attributeDmgChanges, estimateLabelWidth, pickNonOverlapping, linkCountToDmg, buildCurveChart, majorChanges, axisColumnText, axisWorseThanNoAxis, type CurveDatum, type DifficultyCurveRow, type KeyCountChange } from '@/composables/difficultyCurve'
import { axisKindLabel } from '@/composables/difficultyAxis'
import { axisCompareOf, axisCutMarkerOf, axisDetailOf, axisMarkerLegend, axisMarkerOf } from '@/composables/axisMarker'
import { phaseBuffCardLabel } from '@/utils/phaseBuff'
import { planCurveViewport, X_COMPRESS_DEFAULTS, type LaneXRange } from '@/composables/curveViewport'
import { cinemaCostOf, cinemaFilmCostOf, GOLD_PER_CINEMA_LEVEL } from '@/composables/cinemaUpliftCost'
import type { CinemaUpliftEntry as CinemaUpliftEntryType } from '@/composables/cinemaUplift'
import { DEFAULT_NO_AXIS_VULN_SHARE, NO_AXIS_VULN_SHARE_SETTING } from '@/composables/resourceCalc/noAxisVulnShare'
import { compareSliderRows, type CompareSliderRow } from '@/composables/compareMechanicSliders'
import {
  isMechanicSettingCustomized,
  mechanicSettingDisplayMax,
  mechanicSettingDisplayMin,
  mechanicSettingDisplayStep,
  mechanicSettingDisplayValue,
  mechanicSettingRawValue,
} from '@/composables/mechanicSettingDisplay'
import type { KnobPointName } from '@/composables/difficultyLadder'
import { useSeriesFilter } from '@/composables/seriesFilter'
import { teamPresets } from '@/data/teamPresets'
import { usePresetTeamPicker } from '@/composables/usePresetTeamPicker'
import { useCustomTeamsStore, resolveSelectedPresets } from '@/composables/customTeams'
import { fmt, compact } from '@/utils/format'
import { useScatterGeometry } from '@/composables/teamCompareScatter'
import { useSlotSweep } from '@/composables/teamCompareSweep'
import { useTeamSlotCodes } from '@/composables/teamSlotCodes'
import type { SlotOverrides } from '@/composables/presetSlotOverrides'
import { encodePointTimes, timeLegendRows } from '@/composables/pointTimeAxis'
import type { BossPreset, BossPresetPhase, PhaseBuffCard, PhaseView } from '@/types/bossPreset'
import { TRAINING_DUMMY_BOSS_ID, TRAINING_DUMMY_PHASE_ID, isTrainingDummyBoss, withTrainingDummy } from '@/data/trainingDummy'
import { releaseDateOf, releaseNodeOf, nodeIndexOf, VERSION_NODES } from '@/data/versionTimeline'
import { buildPeriodAxis } from '@/composables/bossSchedule'
import type { TeamComparePoint, TeamPreset } from '@/types/teamPreset'
import type { SlotSweepPoint } from '@/composables/teamTimeline'
import type { PointScene } from '@/types/configDelta'
import { INTERACTION_WEIGHTS } from '@/types/teamPreset'

export function useTeamCompareController() {
const comparisonInteractionLevel = ref<'manual' | 'zero' | 'optimal' | 'max'>('manual')
const comparisonInteractionOptions = [
  { label: '0交互（全关）', value: 'zero' }, { label: '自动最优交互', value: 'optimal' },
  { label: '最高操作难度', value: 'max' }, { label: '手填配置', value: 'manual' },
]
const configStore = useConfigStore()

/**
 * R14（T139）无轴易伤估算的开关——**图例必须如实标注非轴参照用哪种口径**
 * （R14 硬约束 2「来源可见」在难度曲线页的延伸）。
 *
 * 为什么需要：非轴参照点（T192）是**关掉轴重算**的 ⇒ 它会自动吃到 R14 的估算加成；
 * 而轴点是真实轴、不吃。实测「轴 vs 非轴」差距因此被压缩（58.1% → 31.4% 等）。
 * 那是设计上的必然（参照语义从「最坏情况」变成「典型玩家」），但**不能让用户以为
 * 自己看的是均匀摊**——所以图例随开关切换措辞。
 */
// 用户裁决 2026-10-19：非轴不做自动认领，曲线页只用来说明「非轴参照吃的是哪个口径」
const noAxisVulnShare = computed(() =>
  configStore.getMechanicSetting(NO_AXIS_VULN_SHARE_SETTING, DEFAULT_NO_AXIS_VULN_SHARE))
const catalogStore = useCatalogStore()

// ========== 局内滑块（用户 2026-11-18：「我修改一条难度曲线他的所有内置局内滑块」）==========
/**
 * 清单 = 本图型**可能进场的角色**声明过的机制滑块并集（纯函数在 `compareMechanicSliders`，判据同名单测）。
 *
 * 口径：散点/曲线/提升率 = 勾选队伍的成员；选第三人 = 固定两槽 + 手选候选（候选池可能几十人，
 * 全铺出来只会淹没真正要调的那几个 ⇒ 手选候选人后他们的滑块才出现）。
 */
const compareSliderRowsAll = computed<CompareSliderRow[]>(() => {
  if (chartMode.value === 'sweep') {
    const fixed = sweepFixedSlots.value.map(s => sweepFixedBySlot.value[s]).filter((v): v is string => !!v)
    return compareSliderRows([[...fixed, ...sweepCandidateSel.value]])
  }
  return compareSliderRows(selectedPresets.value.map(p => p.team))
})
/** 已改条数（按钮上如实报，用户才知道自己动过什么） */
const compareSliderCustomizedCount = computed(() =>
  compareSliderRowsAll.value.filter(r => isMechanicSettingCustomized(r.setting, configStore.mechanicSettings[r.setting.id])).length)

function setCompareSlider(row: CompareSliderRow, value: number | null): void {
  configStore.setUserMechanicSetting(row.setting.id, mechanicSettingRawValue(row.setting, value))
}

/** 「恢复默认」= 逐条写回声明默认（写默认而不是删键：值确实回到声明值，且用户看得见） */
function resetCompareSliders(): void {
  for (const row of compareSliderRowsAll.value) {
    if (!isMechanicSettingCustomized(row.setting, configStore.mechanicSettings[row.setting.id])) continue
    configStore.setUserMechanicSetting(row.setting.id, row.setting.default)
  }
}


// ========== Boss 预设 ==========
const bossPresets = ref<BossPreset[]>([])
const phaseViews = ref<PhaseView[]>([])
const selectedPeriodId = ref('')
const selectedBossId = ref('')

onMounted(async () => {
  try {
    const data = await useCatalogStore().loadBossPresets()
    // 木桩永远排第一（用户 2026-11-10：「队伍对比之类的地方，怪物选择默认木桩」）——
    // 它是中性测试场，不携带任何一期的血量/抗性/弱点/关卡 buff。
    bossPresets.value = withTrainingDummy(data.bosses ?? []) as BossPreset[]
    phaseViews.value = data.phaseViews ?? []
    // 默认 = 木桩（不是「最新期第一个 Boss」：那样每个数字都自带某期环境）
    selectedPeriodId.value = TRAINING_DUMMY_PHASE_ID
    selectedBossId.value = TRAINING_DUMMY_BOSS_ID
  } catch { /* boss 数据缺失时页面显示引导 */ }
  // 默认选中 = **当前筛选分类下的队伍**（不是全库全选）。口径与实现见
  // `usePresetTeamPicker#defaultSelection`（筛选函数只在 composable 里调用，规则 11 源码锁）。
  // 2026-10-12 用户报障：「默认不要选择 97 个队伍」+「默认选中 97+ 队伍也没算出图啊，跟没选是一样的」。
  // ⚠ 只在挂载时取一次，**不 watch 筛选**——2026-10-11 用户裁决「筛选只决定下拉列出什么，
  // 不清空已选」（跨分类自由勾选），跟着筛选变会破坏那条口径。
  selectedPresetIds.value = defaultSelection()
})

/**
 * 期数优先选择（用户口径）：先选期数，再选该期的 Boss。
 * 期数 = 全部 Boss 期数的并集（新的在前），Boss 下拉只列选中期数里出现过的 Boss。
 */
const allPeriods = computed(() => {
  const map = new Map<string, { phaseId: string; label: string; begin: string; hasCA: boolean }>()
  for (const b of bossPresets.value) {
    for (const ph of b.phases) {
      const cur = map.get(ph.phaseId)
      if (cur) {
        if (ph.modeType === 'critical_assault') cur.hasCA = true
      } else {
        map.set(ph.phaseId, {
          phaseId: ph.phaseId,
          label: ph.label,
          begin: ph.begin,
          hasCA: ph.modeType === 'critical_assault',
        })
      }
    }
  }
  return [...map.values()].sort((a, b) => (b.begin || b.phaseId).localeCompare(a.begin || a.phaseId))
})
const periodOptions = computed(() =>
  allPeriods.value.map(p => ({ value: p.phaseId, label: `${p.label}${p.hasCA ? '（危局）' : ''}` })),
)

/** 选中期数里出现的 Boss（困难优先标注；同 Boss 多关卡去重） */
const bossOptionsForPeriod = computed(() => {
  if (!selectedPeriodId.value) return []
  const out: { value: string; label: string }[] = []
  const seen = new Set<string>()
  for (const b of bossPresets.value) {
    if (seen.has(b.id)) continue
    const phases = b.phases.filter(p => p.phaseId === selectedPeriodId.value)
    if (phases.length === 0) continue
    seen.add(b.id)
    if (isTrainingDummyBoss(b.id)) { out.push({ value: b.id, label: '训练木桩（无关卡环境）' }); continue }
    const ph = phases.find(p => p.modeType === 'critical_assault') ?? phases[0]
    out.push({ value: b.id, label: `${b.name}${ph.modeType === 'critical_assault' ? '（困难）' : '（普通）'}` })
  }
  return out
})

watch(selectedPeriodId, () => {
  const opts = bossOptionsForPeriod.value
  if (!opts.some(o => o.value === selectedBossId.value)) {
    selectedBossId.value = opts[0]?.value ?? ''
  }
})

const selectedBoss = computed(() => bossPresets.value.find(b => b.id === selectedBossId.value) ?? null)
const selectedPhase = computed(() => {
  const b = selectedBoss.value
  if (!b) return null
  const phases = b.phases.filter(p => p.phaseId === selectedPeriodId.value)
  return phases.find(p => p.modeType === 'critical_assault') ?? phases[0] ?? b.phases[0] ?? null
})

// 敌方体型跟随 boss：CC-350 并入房间入口 `bossRoom#applyBossRoom`（对比在场景里进房间时写场景、不再改 UI store）

// ========== 当期 Buff ==========
/** 当前期视图（含 buff 牌） */
const currentPhaseView = computed(() => phaseViews.value.find(v => v.phaseId === selectedPeriodId.value) ?? null)
/** buff 选择：'none' = 不使用（默认，不遍历算得快）/ '' = 自动推荐（每队取三张牌伤害最高）/ 牌名 = 手动 */
const buffChoice = ref<string>('none')
const buffOptions = computed(() => [
  { value: 'none', label: '不使用（默认，快）' },
  { value: '', label: '自动推荐（每队取最优，慢 3 倍）' },
  ...(currentPhaseView.value?.buffs ?? []).map(b => ({
    value: b.title,
    label: phaseBuffCardLabel(b),
  })),
])
watch([currentPhaseView], () => {
  // 期数切换后若手动选的 buff 不在当期，回到不使用
  const cur = buffChoice.value
  if (cur && cur !== 'none' && !(currentPhaseView.value?.buffs ?? []).some(b => b.title === cur)) buffChoice.value = 'none'
})

// ========== 预设队伍 ==========
const { selectedPresetIds, defaultSelection, presetGroupSel, presetSubSel, presetGroupOptionsC, presetSubOptions, presetFilteredOptions, presetLabelOf, quickPickMainC, mainCQuickOptions } = usePresetTeamPicker()  // CC-482：两级筛选 + 主C快选的状态簇，与另一比较页共用
const customTeams = useCustomTeamsStore()
// 自定义队与预设队共用一个 id 命名空间 ⇒ 必须**合并解析**：只查预设库会让自定义队静默消失
// （选中了但算不出来，比报错更难查）。解析口是 customTeams#resolveSelectedPresets，两页同源。
const selectedPresets = computed<TeamPreset[]>(() =>
  resolveSelectedPresets(selectedPresetIds.value, customTeams.defs, customTeams.toCustomPreset),
)
/**
 * 勾选队伍按 id 查（**含自定义队**）——凡是「拿队伍 id 反查队伍」的地方都走它。
 *
 * ⚠ 不许再用**预设库**（`teamPresets`）反查队伍：预设库只装预设队，**自定义队一律查空**，
 * 于是主C/成员被当成「没收录」、队名回落成裸 id（`custom-3`）、版本轴道拿不到成员。
 * 用户 2026-10-29 报的「挽昼的几个队看着像坏了」就是这一族缺陷的外显（配色只是其中一处）。
 * 解析口与曲线同源 = `resolveSelectedPresets`（`selectedPresets`）。
 */
const selectedPresetById = computed(() => new Map(selectedPresets.value.map(p => [p.id, p])))

/**
 * **每队配置码**（用户 2026-10-26：「我想这里写成操作区，比如我从上面勾选的队伍也能写配置码」）。
 *
 * 取代旧的页面级「逐槽锁定」三格：那张控件对**一张图上的所有队**套同一份覆盖，
 * 于是「诺姆30 队 vs 诺姆11 队」写不出来（两队会被写成同一套）——而那正是用户要做的对比。
 * 现在按 `presetId` 存（`composables/teamSlotCodes`），UI 是 `components/TeamSlotCodeEditor.vue`。
 *
 * 口径 / 判据见 `composables/presetSlotOverrides.ts` 与 `__tests__/presetSlotOverrides.test.ts`。
 */
const teamSlotCodes = useTeamSlotCodes()
const impactPreset = computed(() => selectedPresets.value[0] ?? null)
const impactOverrides = computed(() => {
  const preset = impactPreset.value
  if (!preset) return undefined
  const overrides = teamSlotCodes.overridesFor(preset.id)
  if (!customTeams.byId(preset.id) || !overrides) return overrides
  const codes = preset.slotCodes
  return [codes?.[0] ? null : overrides[0], codes?.[1] ? null : overrides[1], codes?.[2] ? null : overrides[2]] as const
})
function comparisonOverrides(preset: TeamPreset) {
  const overrides = teamSlotCodes.overridesFor(preset.id)
  if (!customTeams.byId(preset.id) || !overrides) return overrides
  const codes = preset.slotCodes
  return [codes?.[0] ? null : overrides[0], codes?.[1] ? null : overrides[1], codes?.[2] ? null : overrides[2]] as const
}

// ========== 难度权重（主观量，用户自填；INTERACTION_WEIGHTS 与 1秒=1点只是默认值） ==========
const DIFF_WEIGHTS_KEY = 'zzz-compare-difficulty-weights'
interface DiffWeightsState {
  timePressure: number
  interaction: Record<string, number>
  /**
   * 逐交互类型的**自编难度公式**（用户口径 2026-09-20：「仪玄的 e 弹、佩洛伊斯的完美格挡、
   * 般岳的金身弹刀和双反都需要怪物的一次攻击，所以要算修正。这个我想让用户抉择，哪些是要吃
   * 非失衡占比的，让他自己编公式」）。空串 = 用该类型默认公式。
   */
  interactionFormula: Record<string, string>
  /** 逐类型的指数 k（公式变量 k 的取值）；仅需怪攻击的类型可调 */
  interactionExponent: Record<string, number>
}
const DEFAULT_DIFF_WEIGHTS: DiffWeightsState = {
  // 时间压力 = 硬溢出 + 合轴抵扣（同一笔秒数）：默认 1 秒 = 1 难度点（只有一个权重，见 teamCompare#computeDifficulty）
  timePressure: 1,
  interaction: { ...INTERACTION_WEIGHTS },
  interactionFormula: {},
  interactionExponent: {},
}
function parseDiffWeights(stored: unknown): DiffWeightsState {
  const base: DiffWeightsState = { timePressure: 1, interaction: { ...INTERACTION_WEIGHTS }, interactionFormula: {}, interactionExponent: {} }
  const obj: Record<string, unknown> = stored && typeof stored === 'object' ? stored as Record<string, unknown> : {}
  const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
  const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? v as Record<string, unknown> : {})
  // 旧版存的是两个旋钮（overflow/align）——合并成一项后取两者中用户改过的那个（都=默认 1 时不变）
  const legacy = [obj.overflow, obj.align].map(num).filter((v): v is number => v !== undefined)
  const tp = num(obj.timePressure) ?? legacy[0]
  if (tp !== undefined && tp >= 0) base.timePressure = tp
  // 旧版存的是单个全局指数（nonStunExponent）——已改为逐类型公式，旧值**不迁移**
  // （语义不同：旧的是全局乘数，新的是逐项公式；强行映射会造出用户没写过的公式）
  for (const [k, v] of Object.entries(rec(obj.interactionFormula))) {
    if (typeof v === 'string') base.interactionFormula[k] = v
  }
  for (const [k, v] of Object.entries(rec(obj.interactionExponent))) {
    const n = num(v)
    if (n !== undefined) base.interactionExponent[k] = n
  }
  for (const [k, v] of Object.entries(rec(obj.interaction))) {
    const n = num(v)
    if (n !== undefined && n >= 0) base.interaction[k] = n
  }
  return base
}
const diffWeights = persistedRef<DiffWeightsState>(DIFF_WEIGHTS_KEY, parseDiffWeights, () => parseDiffWeights(undefined))
/**
 * 难度权重弹层的行（每个交互类型一行）：
 *  · `bossAttack` = 该类型**需要怪物一次攻击**（`BOSS_ATTACK_INTERACTIONS`）⇒ 显示「吃非失衡占比」开关；
 *  · `formulaOff` = 用户已把它关掉（公式写成 `c*w`）；
 *  · `defaultFormula` = 该类型的默认公式（公式输入框的 placeholder）；
 *  · `tip` = 行提示（说清该类型为什么吃/不吃修正）。
 */
const diffWeightRows = computed(() =>
  Object.keys(INTERACTION_WEIGHTS).map(t => {
    const bossAttack = BOSS_ATTACK_INTERACTIONS.includes(t)
    const userFormula = diffWeights.value.interactionFormula[t]
    return {
      type: t,
      label: INTERACTION_LABELS[t] ?? t,
      bossAttack,
      formulaOff: (userFormula ?? '').trim() === 'c*w',
      defaultFormula: defaultInteractionFormula(t),
      tip: bossAttack
        ? `${INTERACTION_LABELS[t] ?? t}：需要怪物出手一次 ⇒ 失衡期怪物不攻击、没有交互机会 ⇒ 非失衡时间越少越难凑。可关掉（不吃该修正）或自编公式。`
        : `${INTERACTION_LABELS[t] ?? t}：不依赖怪物出手（救场/后摇取消类），不吃非失衡占比修正。`,
    }
  }))

/** 开关某类型的「吃非失衡占比」（用户口径 2026-09-20「让用户抉择」）：关 = 公式写死 `c*w`，开 = 清空用默认 */
function setBossAttackFormula(type: string, on: boolean) {
  if (on) delete diffWeights.value.interactionFormula[type]
  else diffWeights.value.interactionFormula[type] = 'c*w'
}
function resetDiffWeights() {
  diffWeights.value = {
    timePressure: DEFAULT_DIFF_WEIGHTS.timePressure,
    interaction: { ...INTERACTION_WEIGHTS },
    interactionFormula: {},
    interactionExponent: {},
  }
}

// ========== 计算 ==========
const computing = ref(false)
const progress = ref<{ pct: number; text: string } | null>(null)
const points = ref<TeamComparePoint[]>([])
/**
 * 图型：散点（各队各金档一个点）/ 难度曲线（每队自己的贪心提升路径）/ 第三人海选（固定2队友+全角色扫第三槽）
 * / 命座提升率网格（Boss × 环境buff 的 N×M 格，每格逐级提升率 —— 用户 2026-10-20 裁决「在图表类单独给一个」）
 * / Boss 环境分解（木桩基线的单因素反事实 DPS；独立面板 components/BossImpactPanel.vue）
 */
const chartMode = ref<'scatter' | 'curve' | 'sweep' | 'uplift' | 'impact'>('scatter')
const impactPanel = ref<InstanceType<typeof BossImpactPanel> | null>(null)
/** 曲线结果（原始阶梯，画图与摘要都从它派生） */
const curveRows = ref<DifficultyCurveRow[]>([])

// ========== 命座提升率网格（chartMode === 'uplift'）==========
/**
 * 用户 2026-10-20：「命座提升率在不同环境下提升不同，我认为这个不用在资源利用率里面了，
 * 在图表类单独给一个，伤害贡献多算几次，比如一个方框分成 4 个方框或者 9 个方框，
 * 2 维属性分别是 boss 选择不同，环境 buff 选择不同」。
 *
 * 口径（为什么每格要用**同一个**锁值，见 `cinemaUpliftGrid.ts` 头注释）：
 * 锁值 = 该格 **C0 基线**自由收敛的失衡次数。用「当前配置的池」当锁值会让全01 与全65 锁在不同窗数上
 * （实测同队累计提升率因此从 71.0% 漂到 68.8%，差值全部来自锁值而不是命座）。
 */
const upliftBossRows = ref(3)
const upliftBuffCols = ref(3)
const upliftSlot = ref(0)
const upliftMaxLevel = ref(6)
const upliftIncludeFree = ref(false)
/**
 * **多锁值采样**（用户 2026-10-28：「精密计算可能需要在不同条件下多算几个然后全都展示了」
 * +「这个台阶我认了，我决定把他当作偶然，然后多次偶然全部展示」）。
 *
 * 打开后每格除了基准锁值那一档，再算 `锁−1 / 锁+1 / 锁+2` 三档（`lockSweep: 'spread'`），
 * 单元格里并排印出各档累计提升率 + 跨度（max−min）。成本 ×样本数（每档 = 1+maxLevel 次全量求值）。
 */
const upliftLockSweep = ref(false)
/**
 * 锁值口径（2026-10-20，用户报「提升率跳变」后开放）：
 * - `row`：每行用自己的锁值（各 Boss 各打各的，最贴近「这一关真能打几次」）
 * - `grid`：整张表用同一个锁值（取第一行不吃 buff 的 C0 基线）⇒ **同一把尺子**，跨行可比
 *
 * 为什么需要后者：整数台阶型命座（克拉蕾 C1 残痕效率 +20%，层数 = floor(积蓄/层)）
 * 对锁值极敏感——实测锁 5 ⇒ C1 +42.7%、锁 6 ⇒ +7.0%，差 6 倍。那是真实效应不是算错，
 * 但每行锁值不同时，读者会误读成「同一命座在不同 Boss 下差 6 倍」。
 */
const upliftLockMode = ref<'row' | 'grid'>('grid')
const upliftResult = ref<CinemaUpliftGridResult | null>(null)
/** 无法开始计算时的**可见**原因（空 = 无异常）。原来这些前置条件失败是静默 return。 */
const upliftHint = ref('')
const upliftOwner = useBatchOwner()
/** 期数/队伍/槽位/命座上限一变，旧结果就作废（行与列都按「当前期数」派生 ⇒ 不清会显示上一期的格子） */
watch([selectedPeriodId, selectedPresetIds, upliftSlot, upliftMaxLevel, upliftIncludeFree, upliftLockMode, upliftLockSweep], () => {
  upliftResult.value = null
})

/**
 * 网格行：**当前选中期数**（页面顶部的「期数」下拉）里出现过的 Boss。
 *
 * ⚠ 2026-10-20 修（用户报「没显示吃 buff 的数据」）：原实现是「每 Boss 取它自己的最新期」，
 * 而列取「全局最新期视图」——两者**根本不是同一期**。最新三个 3.3 期（690501/690491/690481）
 * 的牌全是 `(Test1)TBD` 占位牌（`testOnly: true`）且 `begin` 为空串 ⇒ 列被过滤得只剩「不吃」，
 * 用户看到的就是「没有吃 buff 的数据」。现在行与列**同源同一期**。
 */
const upliftRows = computed<GridRowSpec[]>(() => {
  const periodId = selectedPeriodId.value
  if (!periodId) return []
  const out: GridRowSpec[] = []
  const seen = new Set<string>()
  for (const b of bossPresets.value) {
    if (seen.has(b.id)) continue
    const phases = b.phases.filter(p => p.phaseId === periodId)
    if (phases.length === 0) continue
    seen.add(b.id)
    const phase = phases.find(p => p.modeType === 'critical_assault') ?? phases[0]
    if (!phase) continue
    out.push({ boss: b, phase })
    if (out.length >= upliftBossRows.value) break
  }
  return out
})

/** 当前期视图（与行同源：行和列必须是同一期，否则「吃 buff」比较的是两个不同的关卡） */
const upliftPhaseView = computed<PhaseView | null>(
  () => phaseViews.value.find(v => v.phaseId === selectedPeriodId.value) ?? null,
)

/** 该期**可用的** buff 牌（测试服占位牌同样可用——用户 2026-10-31 口径「占位也可以用，不要拒绝，只是标注」）；0 张 = 该期没有可选牌 */
const upliftUsableCards = computed(() => upliftPhaseView.value?.buffs ?? [])

/** 网格列：该期可用牌，按牌数上限截断；首列恒「不吃」。无可用牌时只有「不吃」一列 */
const upliftCols = computed<GridColSpec[]>(() => {
  const out: GridColSpec[] = [{ id: 'none', label: '不吃 buff', card: null }]
  for (const c of upliftUsableCards.value.slice(0, upliftBuffCols.value)) {
    out.push({ id: c.title, label: c.title, card: c })
  }
  return out
})

/** 带符号一位小数（表格单元格用；页面原先没有这个 helper，散点卡用的是局部模板表达式） */
function signed1(v: number | null | undefined): string {
  const n = Number(v)
  if (!Number.isFinite(n)) return '—'
  return `${n >= 0 ? '+' : ''}${n.toFixed(1)}`
}
/** 提升率单元格着色：正 = 成功色 / 负 = 危险色 / |v| < ε 不着色（与资源利用率页同一阈值语义） */
function upliftCellClass(v: number | null | undefined): string {
  const n = Number(v)
  if (!Number.isFinite(n) || Math.abs(n) < 0.05) return ''
  return n > 0 ? 'cell-pos' : 'cell-neg'
}

/** 网格按行优先渲染：每个 Boss 一行，行里按列顺序取格（`lock` = 该行的锁值，提到行首单列显示） */
/**
 * 单元格 → 成本轴（B7）。用 `cinemaUpliftCost`（纯函数、有判据），页面不自己算除法。
 * 同格只算一次会很啰嗦，模板里多次读也不会重跑重活（纯算术，输入是已算好的 entries）。
 */
function cellCost(cell: { lockedEntries: CinemaUpliftEntryType[]; lockedTotalPct: number }) {
  return cinemaCostOf(cell.lockedEntries, cell.lockedTotalPct)
}
/**
 * 单元格 → **价值口径**的成本轴（菲林尺，用户 2026-10-28：「价值/ROI 一律用每万菲林，金只是社区俗语」）。
 * 与 `cellCost`（金尺：队伍强度的直观表达）并列显示：金回答「听起来强不强」，万菲林回答「值不值」。
 */
function cellFilmCost(cell: { lockedEntries: CinemaUpliftEntryType[]; lockedTotalPct: number }) {
  return cinemaFilmCostOf(cell.lockedEntries, cell.lockedTotalPct)
}
const upliftGrid = computed(() => {
  const r = upliftResult.value
  if (!r) return []
  const byId = new Map(r.cells.map(c => [c.id, c]))
  return r.rowLabels.map((label, ri) => {
    const row = upliftRows.value[ri]
    const cells = r.colLabels.map((_, ci) => {
      const col = upliftCols.value[ci]
      return row && col ? byId.get(`${r.cells[0]?.presetId}|${row.boss.id}|${row.phase.phaseId}|${col.id}`) ?? null : null
    })
    /** 行锁值：取该行第一个非空格（同行为行级锁，逐位相同；全空 = 中止时没算到这行） */
    const lock = cells.find(c => c != null)?.baseStunCount ?? null
    return { label, lock, cells }
  })
})

/** 全表是否同一把尺子（决定横幅是绿是黄 —— 用户「怕误解就改 ui」的核心） */
const upliftLockUniform = computed(() => {
  const locks = upliftGrid.value.map(r => r.lock).filter((v): v is number => v != null)
  return locks.length === 0 ? true : new Set(locks).size === 1
})
/** 统一时的锁值（空格场景返回 0，模板里只在 uniform 时用） */
const upliftLockValue = computed(() => upliftGrid.value.find(r => r.lock != null)?.lock ?? 0)
/** 不统一时给一句摘要，如「5 / 6 / 5」 */
const upliftLockSummary = computed(() => upliftGrid.value.map(r => r.lock ?? '—').join(' / '))

async function runUpliftGrid() {
  const presets = selectedPresets.value
  /**
   * ⚠ 提前 return 必须**说出来**（2026-10-20 实机点通时抓到）：修前这里直接 `return`，
   * 用户没选队伍时点「计算提升率网格」**什么都不发生**——没有报错、没有进度、没有提示，
   * 和「按钮坏了」无法区分（ui-check 也因此在 300s 后超时才暴露）。
   */
  if (presets.length === 0) {
    upliftHint.value = '还没选队伍：先在上方「预设队伍」里勾至少一支（或新建自定义队伍），再点计算。'
    return
  }
  upliftHint.value = ''
  const task = upliftOwner.start()
  computing.value = true
  progress.value = null
  try {
    // 只跑第一支队：一张网格已经是 N×M×(maxLevel+1) 次全量求值，多队会把格子挤得看不清
    const preset = presets[0]!
    const result = await withAnalysisScenario(s => computeCinemaUpliftGrid(s, {
      presets: [preset],
      rows: upliftRows.value,
      cols: upliftCols.value,
      slots: [upliftSlot.value],
      maxLevel: upliftMaxLevel.value,
      includeFree: upliftIncludeFree.value,
      lockMode: upliftLockMode.value,
      lockSweep: upliftLockSweep.value ? 'spread' : undefined,
      control: { signal: task.signal },
      onProgress: p => task.commit(() => { progress.value = p }),
    }))
    task.commit(() => { upliftResult.value = result })
  } finally {
    task.commit(() => { computing.value = false; progress.value = null })
  }
}

function cancelUplift() {
  upliftOwner.cancel()
}
/** 难度曲线视图：2D 折线（原图）/ 3D 版本轴（用户 2026-09-19） */
const curveView = ref<'2d' | '3d'>('2d')
/**
 * **环境模式**（用户 2026-10-13）：「勾选了环境，那么就不是看自身实力了，而是想看在不同期数的血量
 * 膨胀上也可以选择对应期数的 buff 作为增幅的综合实力」。
 *
 * - 不勾（缺省）= 自身实力：全部队用当前选中那一期、不吃 buff ⇒ 与改动前**逐位相同**；
 * - 勾上 = 综合实力：每条道 =（预设 × 该队版本内的**每一期**），各吃自己那期的**血量 + buff 牌**。
 *   实测同一 Boss 每版本最多上 2 期 ⇒ 道数 ≈ 队数 × 1~2（用户口径「压力会变成 1~3 倍」）。
 */
const curveEnv = ref(false)
/**
 * **本次比较的背景条件**（用户 2026-11-03：「你这个配置不汇总在表头作为比较的背景条件显示，**我也复制不过来**呀」）。
 *
 * 为什么要有它：难度曲线的口径是「同一支队 · 同一 Boss · 同一套配装」，但**究竟是哪一期 / 哪个 Boss /
 * 吃不吃 buff / 难度权重多少 / 选了哪几支队**只散落在上方控件里 ⇒ 看图的人（含 agent）拿不到这份上下文，
 * 复现不了、也说不清。这里**一处汇总 + 一键复制**，就是这张图的「比较背景」。
 */
const curveContextText = computed(() => {
  const phase = selectedPhase.value
  const period = allPeriods.value.find(p => p.phaseId === selectedPeriodId.value)
  const boss = selectedBoss.value
  const w = diffWeights.value
  const buffText = buffChoice.value === 'none'
    ? '不吃（自身实力）'
    : buffChoice.value === ''
      ? '每期自动取最优牌（硬算）'
      : '手动取牌：' + buffChoice.value
  return [
    '期数：' + (period ? period.label + (period.hasCA ? '（危局）' : '') : '—'),
    'Boss：' + (boss ? boss.name : '—') + (phase && phase.hp > 0 ? '（血量 ' + (phase.hp / 1e4).toFixed(0) + ' 万）' : ''),
    '配装：预设基础档（0 命 1 精 + 预设音擎/驱动盘/平A权重/交互）',
    '纵轴：伤害/血量%（击杀线 = 100%）',
    '环境模式：' + (curveEnv.value ? '开（每条道 = 该队版本内该 Boss 的每一期，各吃该期血量+buff）' : '关（全部队用当前期数、不吃 buff）'),
    '期数 buff：' + buffText,
    '难度权重：时间压力 ×' + fmt(w.timePressure, 2) + '；交互逐类型 '
      + (Object.entries(w.interaction ?? {}).map(([t, v]) => t + '×' + fmt(v, 2)).join('、') || '—')
      + (Object.keys(w.interactionFormula ?? {}).length > 0
        ? '（含自定义公式 ' + Object.keys(w.interactionFormula ?? {}).length + ' 项）'
        : '')
      + '（「难度权重」弹层可调）',
    '队伍（' + selectedPresets.value.length + '）：' + (selectedPresets.value.map(p => p.name).join('、') || '（未选）'),
  ].join('\n')
})
/** 复制按钮的瞬时反馈（本页没有 message provider：用本地计时器，不引新依赖） */
const curveContextCopied = ref(false)
async function copyCurveContext() {
  try {
    await navigator.clipboard.writeText(curveContextText.value)
    curveContextCopied.value = true
    setTimeout(() => { curveContextCopied.value = false }, 2000)
  } catch {
    curveContextCopied.value = false
  }
}
/** buff 三态（用户「勾选与不勾选都要能做，你可以让用户自己选，也可以提供硬算功能」） */
const curveBuffMode = ref<'none' | 'auto' | 'manual'>('none')
const curveManualBuff = ref<string | null>(null)
const curveBuffModeOptions = [
  { value: 'none', label: '不吃 buff（快）' },
  { value: 'auto', label: '每期自动取最优（硬算，慢）' },
  { value: 'manual', label: '手选牌名' },
]
/** 期数范围（用户口径「加个新功能，就是限定期数的开头和结尾，这样相比默认的头尾就缩短了」） */
const curvePeriodFrom = ref<string | null>(null)
const curvePeriodTo = ref<string | null>(null)
/** 3D 版本轴：多个槽位在变时逐队指定「当版本的角色」（presetId → slot），只在本页会话内有效 */
const versionOverrides = ref<Record<string, number>>({})
function setVersionOverride(presetId: string, slot: number | null) {
  if (slot === null || slot === undefined) delete versionOverrides.value[presetId]
  else versionOverrides.value[presetId] = slot
}
/**
 * **输入侧的队伍清单**（选中预设，不依赖计算结果）。
 *
 * ⚠ 为什么必须有一份输入侧的轴（实机踩到）：`versionAxis` 是**从结果行**推的
 * （`visibleCurveRows`），而**环境模式的道表要在发请求前算好**（worker 契约）——
 * 用结果推道表就成了鸡生蛋：第一次点「计算曲线」时 `curveRows` 还是空的 ⇒ 道表为空 ⇒
 * 零行 ⇒ 结果还是空的。实机症状 = **点计算曲线永远等不到图**（超时 300s，零 JS 错误）。
 */
const presetInputs = computed(() => selectedPresets.value.map(p => ({
  presetId: p.id,
  name: p.name,
  team: (p.team ?? ['', '', '']) as readonly string[],
})))

/** 结果侧版本轴（展示用）：只覆盖**可见**队，隐藏队退出轴范围（图例筛选传导） */
const versionAxis = computed(() => deriveVersionAxis(
  visibleCurveRows.value.map(r => {
    const p = selectedPresetById.value.get(r.presetId)
    return { presetId: r.presetId, name: r.name, team: (p?.team ?? ['', '', '']) as readonly string[] }
  }),
  versionOverrides.value,
  id => agentNameOf(id),
  // ⑤ 道位按首次 UP 的版本节点序号留空档（未收录角色 → null → 全轴回退等距）
  id => releaseNodeIndexOf(id),
))

/** **输入侧版本轴**（环境模式的道表/道位用；同一套 overrides 与解析器 ⇒ 与结果侧同槽口径） */
const inputVersionAxis = computed(() => deriveVersionAxis(
  presetInputs.value,
  versionOverrides.value,
  id => agentNameOf(id),
  id => releaseNodeIndexOf(id),
))
/**
 * 期数轴节点（环境模式的横轴单位）：**有选中 Boss 的期**才进轴（用户 2026-10-13
 * 「并不是每期一个点，而是有 boss 的期数才会有点」）——`buildPeriodAxis` 收全部 Boss 的全部期，
 * 这里按「选中 Boss 有没有这一期」过滤，并按用户给的头尾范围裁剪。
 *
 * 实测同版本 3 期里该 Boss 通常只上 1~2 期（死路屠夫 3.1 只有 690441/690421）⇒ 每队道数 1~2。
 */
const curvePeriodNodes = computed(() => {
  const boss = selectedBoss.value
  if (!boss) return []
  const has = new Set(boss.phases.map(p => p.phaseId))
  const all = buildPeriodAxis(bossPresets.value).filter(n => has.has(n.id))
  const from = curvePeriodFrom.value
  const to = curvePeriodTo.value
  if (!from && !to) return all
  const iFrom = from ? all.findIndex(n => n.id === from) : 0
  const iTo = to ? all.findIndex(n => n.id === to) : all.length - 1
  if (iFrom < 0 || iTo < 0) return all
  const lo = Math.min(iFrom, iTo)
  const hi = Math.max(iFrom, iTo)
  return all.slice(lo, hi + 1)
})
const curvePeriodOptions = computed(() =>
  curvePeriodNodes.value.map(n => ({ value: n.id, label: n.label })),
)

/** 选中 Boss 在某一期的 phase（环境模式取该期血量/敌人数值的唯一来源） */
function phaseOfPeriod(periodId: string): BossPresetPhase | null {
  return selectedBoss.value?.phases.find(p => p.phaseId === periodId) ?? null
}

/** 该期的 buff 牌（`phaseViews` 按期；测试服占位牌同样可用，只在标签上标注） */
function buffsOfPeriod(periodId: string): PhaseBuffCard[] {
  return phaseViews.value.find(v => v.phaseId === periodId)?.buffs ?? []
}

/**
 * 手选牌名的候选：当前期数范围内出现过的全部牌名（并集，去重）——用户要「手选」，候选就该是他
 * 能看到的那些牌，而不是只有当前这一期的。
 */
const curveManualBuffOptions = computed(() => {
  const names = new Set<string>()
  for (const n of curvePeriodNodes.value) for (const b of buffsOfPeriod(n.id)) if (b.title) names.add(b.title)
  return [...names].map(t => ({ value: t, label: t }))
})

/**
 * **环境模式的道表**（发请求前算好的**纯数据**；worker 读不到页面 store，函数过不了 postMessage）。
 *
 * 一条道 =（预设 × 该队**版本槽角色**所属版本内的、选中 Boss 上岗的每一期）。版本槽口径复用
 * `versionAxis`（`deriveVersionAxis` 已按「变化最多的槽 + 并列优先能解析的槽」定好），
 * 再按**首次 UP 日期**把该角色落到期（`indexForDate` 的窗口口径）。
 *
 * 该队一条道都没有（角色未收录 / 该版本内 Boss 没上岗）⇒ 空数组，页面在摘要里如实标注，
 * **不静默塞一条用当期血量的假道**（那会把两种口径混进同一张图）。
 */
const curveEnvLanes = computed(() => {
  if (!curveEnv.value) return []
  return buildEnvLanes(inputVersionAxis.value.lanes, curvePeriodNodes.value, {
    versionOf: versionOfAgent,
    dateOf: releaseDateOf,
  }).map(l => {
    const phase = phaseOfPeriod(l.periodId)
    return phase ? { presetId: l.presetId, key: l.periodId, phase, buffs: buffsOfPeriod(l.periodId) } : null
  }).filter((v): v is NonNullable<typeof v> => v !== null)
})

/** 角色实装版本号（回退归期用；与 `releaseNodeIndexOf` 同源） */
function versionOfAgent(agentId: string): string | null {
  const nodeId = releaseNodeOf(agentId)
  if (!nodeId) return null
  return VERSION_NODES[nodeIndexOf(nodeId)]?.version ?? null
}

/**
 * **环境模式下的 3D 道**：一条道 =（预设 × 该期）——与 `curveEnvLanes` 同源，但这里产出的是
 * 图表要的 `VersionLane` 形状（`frac` = 期数轴位置、`label` 带期标签、`versionIndex` = 期下标）。
 *
 * 为什么不用 `versionAxis.lanes`（版本道）：环境模式下**同期不同队才有可比性**，而版本道会把
 * 同队的两期叠成一条（`frac` 相同）⇒ 图上看不出「同一队在 3.1 与 3.2 的差别」，而那正是本功能的
 * 目的（用户 2026-10-13「你就要把版本换成更细致的期数才能表达完整」）。
 */
const curvePeriodAxis = computed(() => {
  const nodes = curvePeriodNodes.value
  const idxOf = new Map(nodes.map((n, i) => [n.id, i]))
  const lanes: Array<VersionLane & { laneKey: string }> = []
  const seen = new Set<string>()
  // 颜色/标签按 curveEnvLanes 的顺序（= versionAxis 的道序 × 该队的期序），保证与结果行同序
  for (const l of curveEnvLanes.value) {
    /**
     * ⚠ `laneKey` **必须传**（与 `CurveSeries.laneKey` 同一口径）：环境模式下同一队有多条道
     * （一个 presetId 对应多期），图表靠它认 series——缺了就只能按 `presetId` 找，**多条道会一起
     * 落回第一条 series**（图上只剩一条线，其他道画出重复的同一形状）。
     */
    const key = `${l.presetId}::${l.key}`
    if (seen.has(key)) continue
    seen.add(key)
    const node = nodes.find(n => n.id === l.key)
    const idx = idxOf.get(l.key) ?? null
    lanes.push({
      presetId: l.presetId,
      laneKey: key,
      name: node?.label ?? l.key,
      slot: 0,
      agentId: '',
      // 带上队名：环境模式下多条道常落在同一期，光看期标签分不出谁是谁
      label: `${presetNameOf(l.presetId)} · ${node?.label ?? l.key}`,
      y: idx ?? 0,
      versionIndex: idx,
      frac: nodes.length <= 1 ? 0.5 : (idx ?? 0) / Math.max(1, nodes.length - 1),
    })
  }
  const gapped = lanes.length > 0 && new Set(lanes.map(l => l.versionIndex)).size >= 2
  if (!gapped) {
    const n = lanes.length
    lanes.forEach((l, i) => { l.frac = n <= 1 ? 0.5 : i / (n - 1) })
  }
  return { lanes, gapped }
})

/** 预设 id → 队名（环境道标签用；查不到就退回 id，不显示空串） */
function presetNameOf(presetId: string): string {
  return selectedPresetById.value.get(presetId)?.name ?? presetId
}

/** 3D 图实际用的道（环境模式 = 期数道；否则 = 版本道） */
const chart3dLanes = computed<Array<VersionLane & { laneKey?: string }>>(() =>
  curveEnv.value ? curvePeriodAxis.value.lanes : versionAxis.value.lanes,
)

/** 版本节点序号解析（versionTimeline）：agent → 首次 UP 节点 → 节点序号（未收录 → null） */
function releaseNodeIndexOf(agentId: string): number | null {
  const nodeId = releaseNodeOf(agentId)
  return nodeId ? nodeIndexOf(nodeId) : null
}
function slotName(slot: number): string {
  return ['主 C 位（槽 1）', '第二位（槽 2）', '第三位（槽 3）'][slot] ?? `槽 ${slot + 1}`
}
function versionSlotOptions(presetId: string) {
  const p = selectedPresetById.value.get(presetId)
  return [0, 1, 2].map(slot => ({ value: slot, label: `${slotName(slot)} ${agentNameOf(p?.team[slot])}` }))
}
/** 批任务归属（S4，CC-343）：散点 / 曲线 / 海选三者共用——新一次计算吊销前任，离开页面也吊销。
 *  中止粒度 = 一队（单队阶梯是原子的），已算部分照常出图：取消只停计算，不吊销提交权。 */
const runOwner = useBatchOwner()
const generationOwner = useBatchOwner()
const configurationSourceId = ref<string | null>(null)
const configurationSourceOptions = computed(() => selectedPresets.value.map(preset => ({ value: preset.id, label: preset.name })))
const configurationSource = computed(() => selectedPresetById.value.get(configurationSourceId.value ?? '') ?? selectedPresets.value[0])
const generationMaxGold = ref<number | null>(6)
const generationSlots = ref<number[]>([0, 1, 2])
const generationKinds = ref<Array<'cinema' | 'wengine'>>(['cinema', 'wengine'])
const generationStatus = ref('')
const generatingConfigs = ref(false)

async function generateConfigurations(copyOnly: boolean) {
  const source = configurationSource.value
  const boss = selectedBoss.value
  const phase = selectedPhase.value
  const maxGold = generationMaxGold.value
  if (!source || !boss || !phase || generatingConfigs.value || (!copyOnly && maxGold === null)) return
  const task = generationOwner.start()
  const started = performance.now()
  let trials = 0
  generatingConfigs.value = true
  generationStatus.value = copyOnly ? '正在复制配置…' : '正在准备试算…'
  try {
    const rows = await withAnalysisScenario(scenario => generateGoldConfigurations(scenario, source, {
      boss,
      phase,
      maxGold: copyOnly ? Infinity : maxGold!,
      overrides: comparisonOverrides(source),
      buffs: buffChoice.value === 'none' ? [] : currentPhaseView.value?.buffs,
      manualBuffTitle: buffChoice.value || undefined,
      slots: copyOnly ? [] : [...generationSlots.value],
      kinds: [...generationKinds.value],
      signal: task.signal,
      onProgress: (gold, count) => {
        trials = count
        if (!copyOnly) task.commit(() => { generationStatus.value = '已到 ' + gold + ' 金，试算 ' + count + ' 次' })
      },
    }))
    task.commit(() => {
      if (task.signal.aborted) {
        generationStatus.value = '已取消生成。'
        return
      }
      if (!rows.length) {
        generationStatus.value = '目标金数低于起始配置的限定金。'
        return
      }
      const ids = customTeams.copyConfigurations(source, rows.map(row => ({
        name: source.name + (copyOnly ? '（副本）' : ' · ' + row.gold + ' 金'),
        slotCodes: row.slotCodes,
      })))
      selectedPresetIds.value = [...selectedPresetIds.value, ...ids]
      const lastGold = rows[rows.length - 1].gold
      generationStatus.value = copyOnly ? '已复制，可在队伍配置区编辑。' :
        '已生成 ' + ids.length + ' 份配置，试算 ' + trials + ' 次，用时 ' + fmt((performance.now() - started) / 1000, 1) + ' 秒。' +
        (lastGold < maxGold! ? ' 当前允许的升级最多达到 ' + lastGold + ' 金。' : '')
    })
  } catch (error) {
    task.commit(() => { generationStatus.value = '生成失败：' + (error instanceof Error ? error.message : String(error)) })
  } finally {
    task.commit(() => { generatingConfigs.value = false })
  }
}
/** 「中止」按钮（曲线）：停掉当前运行，已算曲线由该运行自己发布 */
function cancelCurrentRun(): void {
  runOwner.cancel()
  computing.value = false
  progress.value = null
}

/** ③ 会话级曲线缓存（2026-09-19 性能）：同一份输入（Boss/期数/难度权重/机制开关/权重策略/store 快照/预设内容）
 *  切来切去重跑时**零秒出图**。store 快照 = 数值类全量输入的确定性刻画，命中即数学等价；LRU 上限 24。 */
const curveRunCache = new Map<string, { rows: DifficultyCurveRow[] }>()
const CURVE_RUN_CACHE_MAX = 24

/**
 * 3D z 口径（用户 2026-09-19②）：全队同一把当期尺（伤害/血量%，击杀线平面）/ 绝对伤害 + Boss 血量剖面。
 * 两档**都**画血量剖面（用户 2026-10-13「侧视图没能在对应角色的版本编号中表现出选定 boss 在血量膨胀
 * 板块的曲线……把点面改为选定 boss 的曲线面」）——`percent` 档下剖面按「该版本血量 ÷ 当期血量」
 * 换成同一把尺（= 膨胀指数），故「按当前角色版本编号取 Boss 血量当 100%」不再需要第三档口径。
 */
const curveZMode = ref<'percent' | 'absolute'>('percent')

/**
 * 选中 Boss 的血量剖面：覆盖版本道区间内的**每一个版本**（不是只有各道所在的那几点）。
 * 旧口径只取道位所在版本 ⇒ 每条道一个孤立点，3D 里连不成曲线（侧视更是每道一根竖柱）。
 */
const bossHpCurve = computed(() => {
  const boss = selectedBoss.value
  if (!boss) return []
  const mode = selectedPhase.value?.modeType ?? 'defense'
  return buildBossHpCurve(
    versionAxis.value.lanes,
    boss.phases,
    mode,
    idx => VERSION_NODES[idx]?.version ?? null,
  )
})

/** 绝对模式的 z 上限：可见各道所有档的绝对伤害 × Boss 血量样本的共同最大值（同一开关下比增速） */
const curveZAbsMax = computed(() => {
  let m = 1
  for (const s of curveData.value?.series ?? []) {
    for (const p of s.points) m = Math.max(m, p.dmg)
  }
  for (const q of bossHpCurve.value) m = Math.max(m, q.value)
  return m
})

// ========== 图例筛选（点图例显隐某队；两个图型各一份独立状态） ==========
// 隐藏必须传导到派生量：轴上限（yMax/xMax/costMax/ratioMax）、明细表、关键变化、曲线摘要
// 全部读「可见集合」，否则轴按隐藏数据缩放 ⇒ 筛选看着没生效（见 seriesFilter.ts 文件头 ②）。
const scatterLegend = useSeriesFilter(() =>
  [...new Set(points.value.map(p => p.presetId))].map(id => ({
    id,
    name: selectedPresetById.value.get(id)?.name ?? id,
  })),
)
/** 可见的散点（图 + 轴 + 明细表同源） */
const visiblePoints = computed(() => points.value.filter(p => scatterLegend.isVisible(p.presetId)))
/**
 * 「只有一个点」时的下一步提示（用户 2026-10-26：「只能说全01这一片单薄的预设就行，
 * 要么给 ui 自己改，要么勾选贪婪，提示下一步」）。
 *
 * 触发条件 = 结果里每支队都只有 1 个金档（= 没勾贪婪，且预设没写回 goldSteps）。
 * 文案只陈述事实 + 给两条**显式**路径，不做「自动帮你选」的动作。
 */
const singlePointNotice = computed(() => {
  if (points.value.length === 0) return ''
  const perTeam = new Map<string, number>()
  for (const p of points.value) perTeam.set(p.presetId, (perTeam.get(p.presetId) ?? 0) + 1)
  const allSingle = [...perTeam.values()].every(n => n === 1)
  if (!allSingle) return ''
  return '当前每队只有「全 01」一个金档：加金顺序不由我们编排（catalog 推的顺序实测 227/285 档选错配装）。'
    + '要更多金档有两条路 —— ① 勾「最优加金」逐金贪婪搜索（慢，但对得上穷举最优，误差 0.38%/档）；'
    + '② 用「逐槽锁定」直接写死每槽的配置码（21 = 2 命 1 精）。'
})
/** 图例计数（顶层 ref 绑定 ⇒ 模板里自动解包，写 `scatterCounts.visible`） */
const scatterCounts = scatterLegend.counts

/**
 * 曲线图例的粒度 = **道**（环境模式下同一队有多条道：一个 presetId 对应多行）。
 * 所以 id 必须是 `laneKeyOf(row)` 而不是 `presetId`——用 presetId 会让同队的两条道**互相覆盖显隐**
 * （点一条藏掉全部）。自身实力模式下 `laneKeyOf = presetId`，与改动前逐位等价。
 */
const laneKeyOf = (r: DifficultyCurveRow): string => (r.periodKey === null ? r.presetId : `${r.presetId}::${r.periodKey}`)
/**
 * 表格的「期数/该期血量」列按**数据**决定（行里有没有期），**不按当前开关**——
 * 否则「切了开关但还没重算」时，旧结果会被套上新列，显示成「期数 — / 血量 206M」这种
 * 半新半旧的假象（实机点通实测到）。
 */
const curveRowsHavePeriod = computed(() => curveRows.value.some(r => r.periodKey !== null))
/**
 * 本批可见曲线里**有没有曲线外补充点**（用户口径 2026-10-14「10大就是选择与否，同 x 难度的
 * 不同 y，是难度曲线外面的补充点」）——没有就**不渲染那一列**（全库只有 1 条预设声明 altAxes，
 * 给 90+ 队常驻一个空列是纯噪声）。
 */
const curveHasAltPoints = computed(() => curveData.value?.series.some(s => s.altPoints.length > 0) ?? false)
/**
 * 本批可见曲线里**有没有极限点**（用户口径 2026-10-14「自动上调合轴率只为算一个特殊值」）——
 * 没有就**不渲染那一列**（全库只有般岳声明 `limitPoint`）。
 */
const curveHasLimitPoints = computed(() => curveData.value?.series.some(s => s.limitPoint !== null) ?? false)
/** 曲线摘要表的动态列（期数/极限点/曲线外补充点只在有数据时出现） */
const curveSummaryColumns = computed(() => {
  const cols = [{ key: 'team', label: '队伍' }]
  if (curveRowsHavePeriod.value) {
    cols.push({ key: 'period', label: '期数' }, { key: 'hp', label: '该期血量' })
  }
  cols.push(
    { key: 'start', label: '全关' }, { key: 'end', label: '终点' },
    { key: 'gain', label: '提升' }, { key: 'x', label: '倍数' },
    { key: 'cost', label: '操作难度' }, { key: 'perCost', label: '收益/难度' },
    { key: 'knob', label: '关键点' }, { key: 'axis', label: '轴态' },
  )
  if (curveHasLimitPoints.value) cols.push({ key: 'limit', label: '极限点' })
  if (curveHasAltPoints.value) cols.push({ key: 'alt', label: '曲线外补充点' })
  return cols
})
/** 极限点杠杆的可读文案（字段名 → 「双反 ×N」；字段名住在声明里，页面只做展示映射） */
function limitLeverText(levers: Record<string, number>): string {
  const label: Record<string, string> = { dualCounterCount: '双反', blockCount: '金身', parryCount: '弹刀', dodgeCounterCount: '闪反' }
  return Object.entries(levers).filter(([, v]) => v > 0).map(([k, v]) => `${label[k] ?? k} ×${v}`).join('、') || '无'
}
/** 结果与当前环境设置不一致（改过开关/buff 态/期数范围但没重算）⇒ 如实提示，不假装结果是最新的 */
const curveRowsStale = computed(() => curveRows.value.length > 0 && curveRowsHavePeriod.value !== curveEnv.value)
const curveLegend = useSeriesFilter(() => curveRows.value.map(r => ({
  id: laneKeyOf(r),
  // 环境模式下同道多期：显示名带上期标签，否则图例里出现几个同名项无法区分
  name: r.periodKey === null ? r.name : `${r.name} · ${r.label}`,
})))
const curveCounts = curveLegend.counts
/** 可见曲线阶梯行（喂给 buildCurveChart，使其轴上限/刻度只按可见队算） */
const visibleCurveRows = computed(() => curveRows.value.filter(r => curveLegend.isVisible(laneKeyOf(r))))

async function runCompare() {
  const presets = selectedPresets.value
  const boss = selectedBoss.value
  const phase = selectedPhase.value
  if (presets.length === 0 || !boss || !phase) return
  closePointPool()
  scatterRunId.value = `scatter-${++pointRunSerial.value}`
  const run = runOwner.start()
  computing.value = true
  progress.value = { pct: 0, text: '' }
  const all: TeamComparePoint[] = []
  const buffs = currentPhaseView.value?.buffs ?? []
  // 按队伍分批，让出主线程更新进度
  for (let i = 0; i < presets.length; i++) {
    const p = presets[i]
    run.commit(() => { progress.value = { pct: i / presets.length, text: `计算 ${p.name}（${i + 1}/${presets.length}）...` } })
    await new Promise(r => setTimeout(r, 0))
    const batch = await withAnalysisScenario(scenario => computeTeamComparePoints(scenario, {
      interactionLevel: comparisonInteractionLevel.value,
      presets: [p],
      goldLevels: [],
      fixedConfigurations: true,
      boss,
      // 按队覆盖（`TeamSlotCodeEditor` 写的那份；空 = 不覆盖，逐位不变）
      slotOverrides: comparisonOverrides(p),
      // 每点采一份现场差分（~0.2ms/点）⇒ 散点每一档都能就地打开完整资源池（用户 2026-11-03）
      collectScenes: true,
      phase,
      buffs: buffChoice.value === 'none' ? [] : buffs,
      manualBuffTitle: buffChoice.value === '' || buffChoice.value === 'none' ? undefined : buffChoice.value,
      difficultyWeights: {
        timePressure: diffWeights.value.timePressure,
        interaction: diffWeights.value.interaction,
        interactionFormula: diffWeights.value.interactionFormula,
        interactionExponent: diffWeights.value.interactionExponent,
      },
    }))
    all.push(...batch)
  }
  run.commit(() => {
    points.value = all
    progress.value = { pct: 1, text: `完成：${all.length} 个点` }
    computing.value = false
    if (all.length > 0) {
      const label = `${all.length} 份队伍配置`
      publishAnalysis({ id: 'team-gold-damage', source: '队伍对比', label, dataset: datasetFromTeamGold(all, { metric: 'damage' }) })
      publishAnalysis({ id: 'team-gold-hp', source: '队伍对比', label: label + ' · 血量%', dataset: datasetFromTeamGold(all, { metric: 'hpRatio' }) })
    }
  })
}

/**
 * 难度曲线：逐队爬自己的贪心阶梯（每队要跑 ~10 次全量伤害，约 3~4 秒）。
 * 口径与散点的差异见 `composables/difficultyCurve.ts` 文件头（不含 buff/加金/自动下位）。
 *
 * **worker 化（2026-10-09）**：单队阶梯是一整段不可切分的同步计算（实机最长 task 3145ms / 3 队 14239ms
 * 覆盖全程），本页此前唯一的让出点在队与队之间 ⇒ 期间 UI 完全冻结。现在整批搬进 Web Worker
 * （`composables/difficultyCurveRunner.ts`，取舍依据与实测读数见其文件头）：
 * · 主线程阻塞归零（3 队实测 maxTask 14239ms → 0ms，墙钟 14226 → 13911ms，**不变慢**）；
 * · 结果逐位不变（worker 调的是同一个 `computeDifficultyCurves`，主线程侧零数值改动）；
 * · 无 Worker 环境（node/vitest）自动回落**原路径**，语义与改动前逐字相同。
 */
async function runCurves() {
  const presets = selectedPresets.value
  const boss = selectedBoss.value
  const phase = selectedPhase.value
  if (presets.length === 0 || !boss || !phase) return
  closePointPool()
  curveRunId.value = `curve-${++pointRunSerial.value}`
  // ③ 会话缓存：输入逐字节相同 ⇒ 上次的结果数学等价，直接回放
  // ⚠ 环境开关/buff 态/期数范围**必须进 key**：它们改变道表（哪些期、吃哪张牌），
  //   漏进去会让「切了 buff 态却回放旧结果」看起来像开关失灵（本仓库踩过同类：漏传 fusionRules 数值静默漂移）
  const envTable = curveEnv.value
    ? {
      lanes: Object.fromEntries(
        [...new Set(curveEnvLanes.value.map(l => l.presetId))]
          .map(id => [id, curveEnvLanes.value.filter(l => l.presetId === id).map(l => ({ key: l.key, phase: l.phase, buffs: l.buffs }))]),
      ),
      buffMode: curveBuffMode.value,
      ...(curveBuffMode.value === 'manual' && curveManualBuff.value ? { manualBuffTitle: curveManualBuff.value } : {}),
    }
    : undefined
  /**
   * 每队配置码（用户 2026-10-26）：只把**真的写了码**的队放进表里（空表 = 逐位不变）。
   * worker 侧读不到页面 store ⇒ 必须在这里算成纯数据再发（同 `fusionRules` 的硬约束）。
   */
  const slotOverridesByPreset: Record<string, SlotOverrides> = {}
  for (const p of presets) {
    const ov = comparisonOverrides(p)
    if (ov.some(o => o !== null)) slotOverridesByPreset[p.id] = ov
  }
  const cacheKey = JSON.stringify({
    boss: boss.id,
    phase,
    snap: cloneConfigState(configStore.$state),
    weights: diffWeights.value,
    presets,
    env: envTable,
    // 覆盖必须进 key：否则改了码仍命中旧缓存，看起来像「写了没用」
    overrides: slotOverridesByPreset,
  })
  const hit = curveRunCache.get(cacheKey)
  if (hit) {
    curveRunCache.delete(cacheKey)
    curveRunCache.set(cacheKey, hit) // LRU touch
    curveRows.value = hit.rows
    progress.value = { pct: 1, text: `缓存命中：输入与上次完全相同（${hit.rows.length} 条曲线，0 秒出图）` }
    setTimeout(() => { progress.value = null }, 2500)
    return
  }
  const run = runOwner.start()
  computing.value = true
  progress.value = { pct: 0, text: '' }
  // 一次曲线运行的全部输入：纯数据（见 `CurveRunRequest` 契约）—— worker 靠它自建现场
  const outcome = await runDifficultyCurves({
    configState: cloneConfigState(configStore.$state) as unknown as Record<string, unknown>,
    // 行融合规则必须显式传：worker 里没有页面 store，缺省会重新激活 spec 默认规则
    // （显式传保证测试 / 自定义规则也带过去）
    fusionRules: currentRowFusionRules(),
    presets,
    boss,
    phase,
    difficultyWeights: {
      timePressure: diffWeights.value.timePressure,
      interaction: diffWeights.value.interaction,
      interactionFormula: diffWeights.value.interactionFormula,
      interactionExponent: diffWeights.value.interactionExponent,
    },
    // 环境模式的道表（纯数据；worker 读不到页面 store）。缺省 = undefined ⇒ 自身实力口径逐位不变
    environment: envTable,
    // 每队配置码覆盖（用户 2026-10-26）：页面操作区写的码压过预设自带 slotCodes；
    // 右位 0（无专武）由 applySlotOverrides 解析成下位表第一件 / 用户点名的下位件
    ...(slotOverridesByPreset ? { slotOverridesByPreset } : {}),
    // 逐点现场差分（用户 2026-10-16「能显示其资源池吗」）：每点 ~2.1KB，点开时才重算资源池
    collectScenes: true,
    // 非轴参照曲线（用户 2026-10-16：「我本意是想展示非轴模式的数据的，表示模拟均匀战斗
    // 而不是集中利用失衡易伤」）⇒ 每点额外一次关轴求值（点 1~4）
    collectNoAxis: true,
  }, {
    signal: run.signal,
    onProgress: (index, total, name) => {
      run.commit(() => { progress.value = { pct: index / total, text: `爬阶梯 ${name}（${index + 1}/${total}，每队约 3~4 秒）...` } })
    },
  })
  const all = outcome.rows
  const aborted = outcome.aborted
  run.commit(() => {
    curveRows.value = all
    if (!aborted) {
      curveRunCache.set(cacheKey, { rows: all })
      while (curveRunCache.size > CURVE_RUN_CACHE_MAX) {
        const oldest = curveRunCache.keys().next().value
        if (!oldest) break
        curveRunCache.delete(oldest)
      }
    }
    progress.value = { pct: 1, text: aborted ? `已中止：保留已算的 ${all.length} 条曲线` : `完成：${all.length} 条曲线` }
    computing.value = false
  })
}

// ========== 选第三人（不依赖预设队伍：固定 2 队友 + 候选范围试算第三槽） ==========
// 候选圈定 / 试算调度 / 结果条形比例搬到 composables/teamCompareSweep.ts（CC-92 结构熵切面，纯搬运）；
// 求值口径在 teamTimeline.ts#computeSlotSweepPoints（@fact slotSweep），候选口径见 @fact sweepPage:第三人候选圈定。
const {
  slotLabels, sweepSlot, sweepSlotOptions, sweepFixedBySlot, sweepSpecFilter, sweepCandidateSel, sweepBudget, sweepOptimalGold, sweepResult,
  sweepFixedSlots, agentOptions, sweepSpecOptions, sweepSpecLabel, sweepCandidateOptions, runSweep, cancelSweep, sweepBarPct,
} = useSlotSweep({ catalogStore, selectedBoss, selectedPhase, progress, computing })

function agentNameOf(id: string | null | undefined): string {
  return id ? catalogStore.agentName(id) : '—'
}
function teamNames(team: [string, string, string]): string {
  return team.map(agentNameOf).join(' + ')
}
/** 加金明细：去掉 goldLabel开头的「N金：」段（总金已在限定金列） */
function goldDetail(label: string): string {
  const i = label.indexOf('：')
  return i >= 0 ? label.slice(i + 1) : label
}
// ========== 图表 ==========
// 散点图几何（画布尺寸/轴上限/刻度/队伍配色）搬到 composables/teamCompareScatter.ts（纯派生量，逐字节保真）。
const {
  svgW, padL, padT, plotW, plotH, viewBox,
  yMax, yOf, xOf, yTicks, yLabel, xTickPositions, xTickLabels, colorOf,
} = useScatterGeometry({ visiblePoints, selectedPresetIds })

// ========== 第三轴：主C首池时间（用户 2026-09-14：「还可以找第三个轴，就是时间」） ==========
// 不做真 3D（可读性 + 零依赖 + 可单测，依据见 composables/pointTimeAxis.ts 文件头）：
// 时间编码成**颜色 + 点大小**叠加在既有 (难度, 伤害) 平面上。
// 缺省关闭，因为颜色当前属队伍身份（图例按队显隐）；开启后颜色改由时间档驱动。
const colorByRelease = ref(false)

/** 每队主C（槽位 0）的实装时间编码；未收录主C → 中性色（不猜时间） */
const timeEncoding = computed(() => {
  const mains = visiblePoints.value.map(p => selectedPresetById.value.get(p.presetId)?.team[0] ?? '')
  return encodePointTimes(mains)
})

/** 时间图例（含「主C未收录」条），按档列队伍名 */
const timeLegend = computed(() => {
  const enc = timeEncoding.value
  const namesByBucket = new Map<number, string[]>()
  enc.byIndex.forEach((e, i) => {
    const p = visiblePoints.value[i]
    if (!p) return
    const arr = namesByBucket.get(e.bucketIndex) ?? []
    arr.push(p.presetName)
    namesByBucket.set(e.bucketIndex, arr)
  })
  return timeLegendRows(enc.buckets, enc.unknownCount, bi => [...new Set(namesByBucket.get(bi) ?? [])])
})

const chartPts = computed(() =>
  visiblePoints.value.map((p, i) => {
    const t = timeEncoding.value.byIndex[i]
    const useTime = colorByRelease.value && t && t.bucketIndex >= 0
    return {
      ...p,
      cx: xOf(p.difficulty),
      cy: yOf(Math.min(p.hpRatio, yMax.value)),
      r: 3 + Math.min(p.goldCount, 36) * 0.5 + (useTime ? t.radiusBonus : 0),
      color: useTime ? t.color : colorOf(p.presetId),
      release: t?.release ?? null,
    }
  }),
)

const legendPresets = computed(() => {
  const ids = [...new Set(points.value.map(p => p.presetId))]
  return ids.map(id => {
    const ps = points.value.filter(p => p.presetId === id)
    const t = selectedPresetById.value.get(id)
    return {
      id,
      name: t?.name ?? id,
      color: colorOf(id),
      minGold: Math.min(...ps.map(p => p.goldCount)),
      maxGold: Math.max(...ps.map(p => p.goldCount)),
    }
  })
})

/** 共享表格列定义（表头从 markup 移到数据；单元格仍由 slot 给） */
const scatterTableColumns = [
  { key: 'team', label: '队伍' }, { key: 'gold', label: '限定金' }, { key: 'buff', label: 'Buff' },
  { key: 'damage', label: '伤害' }, { key: 'ratio', label: '伤害/血量' }, { key: 'difficulty', label: '难度' },
  { key: 'detail', label: '交互明细' }, { key: 'cinema', label: '影画' },
  { key: 'wengine', label: '精炼' }, { key: 'time', label: '时间' }, { key: 'pool', label: '资源池' },
]
/**
 * 「关键变化」面板列（T183 起按用户 2026-11-02 口径分列）：
 * **变多 / 变少分列**（多的少的分别说）、**秒量（合轴节省）与回退另起一列**（时间 / 备注）、
 * 伤害归因仍单独一列（把原来塞在次数单元格里的「（终结技系 Δ …）」括号去掉——它和这张表重复）。
 */
const curveJumpTableColumns = [
  { key: 'team', label: '队伍' }, { key: 'cost', label: '操作难度' }, { key: 'point', label: '关键点' },
  { key: 'stun', label: '失衡（连续·完整窗）' },
  { key: 'up', label: '变多（次数）' }, { key: 'down', label: '变少（次数）' },
  { key: 'note', label: '时间 / 备注' },
  { key: 'damage', label: '伤害' },
  { key: 'attr', label: '伤害归因（相对上一档）' },
  { key: 'pool', label: '资源池' },
]
const curveTruncTableColumns = [
  { key: 'team', label: '队伍' }, { key: 'cost', label: '操作难度' }, { key: 'point', label: '关键点' },
  { key: 'hint', label: '本档交互 → 实打' }, { key: 'cut', label: '被砍' },
  { key: 'needed', label: '达标所需难度' },
  { key: 'pool', label: '资源池' },
]
const sweepTableColumns = [
  { key: 'rank', label: '排名' }, { key: 'third', label: '第三人' }, { key: 'damage', label: '伤害' },
  { key: 'ratio', label: '伤害/血量' }, { key: 'gold', label: '限定金' },
  { key: 'goldDetail', label: '加金明细' }, { key: 'team', label: '队伍' }, { key: 'pool', label: '资源池' },
]

/** 共享图例项：标签/颜色/悬浮说明都由页面给，ChartLegend 只管外观与事件 */
const scatterLegendItems = computed(() => legendPresets.value.map(p => ({
  id: p.id,
  label: p.name + '（' + p.minGold + '~' + p.maxGold + '金）',
  color: p.color,
  title: p.name + '：点击' + (scatterLegend.isVisible(p.id) ? '隐藏' : '显示') + '（隐藏后不参与坐标轴与明细表）',
})))

// ========== 难度曲线图表（x = 自动算的操作难度，y = 伤害/血量%） ==========
// 只喂可见行 ⇒ costMax/ratioMax/costTicks 全部按可见队算（② 筛选传导到轴）
const curveData = computed(() =>
  visibleCurveRows.value.length > 0 ? buildCurveChart(visibleCurveRows.value, selectedPhase.value?.hp ?? 1) : null,
)
/** 图例要展示**含隐藏队**的完整清单（否则隐藏后图例项消失，点不回来）；数字仍用可见集算的 gainX/gainPct */
const curveAllSeries = computed(() => (curveRows.value.length > 0 ? buildCurveChart(curveRows.value, selectedPhase.value?.hp ?? 1).series : []))
const curveLegendItems = computed(() => curveAllSeries.value.map(s => ({
  id: s.laneKey,
  label: s.label + '（' + fmt(s.gainX, 2) + '× · +' + fmt(s.gainPct, 1) + '%）',
  color: colorOf(s.presetId),
  title: s.label + '：点击' + (curveLegend.isVisible(s.laneKey) ? '隐藏' : '显示') + '（隐藏后不参与坐标轴与明细表）',
})))
/**
 * **曲线取值域**（用户 2026-10-25「xy 轴的标尺合理修改一下」）——唯一事实源 = `curveViewport.ts`。
 * 两个独立病灶：① Y 上界贴合数据（击杀线改「域外锚点」，不再为了它把数据压扁）；
 * ② X 轴只在「某条道占了大部分跨度、中间有大片真空」时压掉空白，并如实画断口。
 */
const curveViewport = computed(() => {
  const series = curveData.value?.series ?? []
  const ratios: number[] = []
  const costs: number[] = []
  const laneRanges: LaneXRange[] = []
  for (const s of series) {
    let min = Infinity; let max = -Infinity
    for (const p of s.points) { ratios.push(p.ratio); costs.push(p.cost); min = Math.min(min, p.cost); max = Math.max(max, p.cost) }
    for (const t of s.axisTruncated) if (t.x !== undefined) { costs.push(t.x); min = Math.min(min, t.x); max = Math.max(max, t.x) }
    if (Number.isFinite(min) && Number.isFinite(max)) laneRanges.push({ laneKey: s.laneKey, min, max })
  }
  // 阈值走导出常量（单一来源）；将来若要给用户旋钮，改这里一处即可
  return planCurveViewport({ ratios, costs, laneRanges, xThresholds: X_COMPRESS_DEFAULTS })
})
/** 归一化位置 → 像素（x 走可能压缩的分段映射，y 走线性） */
function curveXOf(v: number): number {
  return padL + curveViewport.value.x.project(v) * plotW.value
}
function curveYOf(v: number): number {
  const { min, max } = curveViewport.value.y
  const span = max - min
  if (!(span > 0)) return padT + plotH
  return padT + plotH - ((Math.min(max, Math.max(min, v)) - min) / span) * plotH
}
const curveYTicks = computed(() => curveViewport.value.y.ticks)
/** X 刻度：按原值取整齐档，但位置走压缩映射（刻度标的是**真实点数**，不是压缩后位置） */
const curveXTicks = computed(() => {
  const domain = curveViewport.value.x
  if (domain.breaks.length === 0) return (curveData.value?.costTicks ?? [0]).map(c => ({ x: curveXOf(c), label: c }))
  // 压缩时不用等距刻度（等距会切在断口里），改画「每个数据段的两端 + 断口两端」
  const values = new Set<number>()
  for (const b of domain.breaks) { values.add(b.from); values.add(b.to) }
  values.add(domain.min); values.add(domain.max)
  return [...values].sort((a, b) => a - b).map(c => ({ x: curveXOf(c), label: c }))
})
/** 次数显示：整数直接写，小数保留 1 位（引擎次数常带小数，见 difficultyCurve.ts） */
function cntNum(v: number): string {
  return Number.isInteger(v) ? String(v) : fmt(v, 1)
}
/** 「合轴节省」是**秒**不是次数 ⇒ 文案带单位，免得「+91.5」看不出是什么 */
const SECONDS_LABEL = '合轴节省'
const unitOf = (label: string) => (label === SECONDS_LABEL ? 's' : '')

/** 图上标注用短文案：`大招+1` / `合轴节省+91.5s` */
function cntDelta(c: KeyCountChange): string {
  return `${c.label}+${cntNum(c.delta)}${unitOf(c.label)}`
}
/** 面板/tooltip 用完整文案：`大招 7→8` / `合轴节省 0→91.5s` */
function cntRange(c: KeyCountChange): string {
  return `${c.label} ${cntNum(c.from)}→${cntNum(c.to)}${unitOf(c.label)}`
}
/**
 * 关键变化文案（同档同类来源对照）：`大招 7→8（终结技系 Δ +78.00万）`。
 * **不是因果声明**——只是这一档里同类伤害行一起变了多少（见 linkCountToDmg 头注释）。
 */
function cntRangeWithDmg(c: KeyCountChange, dmgChanges: { label: string; delta: number }[]): string {
  const link = linkCountToDmg(c.label, dmgChanges)
  return `${cntRange(c)}${link ? `（${link.label} Δ ${signedDmg(link.delta)}）` : ''}`
}

/**
 * 「变多 / 变少」单元格文案（T183）：只列 **Δ≥1 量级**，且**次数整数化**。
 *
 * - 两端都近整数（失衡 2→3）⇒ 直接写区间 —— 一眼看出「到第几次了」；
 * - 带小数（连携 3.4→4.7）⇒ 只写 `+1`（原值在单元格 `title` 里）—— 用户 2026-11-02「交互次数写的太乱」。
 */
function cntCellsText(items: KeyCountChange[]): string {
  const major = items.filter(c => c.major)
  if (major.length === 0) return '—'
  return major.map(c => {
    const intish = Math.abs(c.from - Math.round(c.from)) < 5e-2 && Math.abs(c.to - Math.round(c.to)) < 5e-2
    return intish
      ? `${c.label} ${Math.round(c.from)}→${Math.round(c.to)}`
      : `${c.label} ${c.delta > 0 ? '+' : '−'}${Math.max(1, Math.round(Math.abs(c.delta)))}`
  }).join('、')
}
/** 同上单元格的 `title`：原始区间（`连携 3.4→4.7`），小数细节不丢 */
function cntCellsTitle(items: KeyCountChange[]): string {
  const major = items.filter(c => c.major)
  return major.length === 0 ? '' : major.map(cntRange).join('、')
}
/** 伤害增量带符号：`+683.00万` / `−12.00万` */
function signedDmg(v: number): string {
  return `${v >= 0 ? '+' : '−'}${compact(Math.abs(v))}`
}
/**
 * 轴态形状用的小 path 生成器（R10）。**只做几何**，语义映射住 `axisMarker.ts`。
 *
 * ⚠ 为什么不用 `<circle :fill="...">`：① 半实心要跨两个形状（一个圆 + 半个扇形）才能表达；
 * ② SVG 呈现属性会被类选择器压掉（UI_THEME_GUIDE §4）。故统一走 `path d` + `:fill`/`:style`。
 */
function dotPath(cx: number, cy: number, r: number): string {
  return `M ${cx - r} ${cy} a ${r} ${r} 0 1 0 ${2 * r} 0 a ${r} ${r} 0 1 0 ${-2 * r} 0`
}
/** 半实心：右半圆填充 + 整圆描边（"轴打了一半"的字面表达，且与空心圆/实心圆都能区分） */
function halfPath(cx: number, cy: number, r: number): string {
  return `M ${cx} ${cy - r} a ${r} ${r} 0 0 1 0 ${2 * r} Z`
}
/** 被砍档的打叉（曲线下方，不连线）——与曲线点形状互斥，见 `axisMarker.ts` 文件头表 */
function crossPath(cx: number, cy: number, r: number): string {
  return `M ${cx - r} ${cy - r} L ${cx + r} ${cy + r} M ${cx + r} ${cy - r} L ${cx - r} ${cy + r}`
}

const curveSeriesPx = computed(() => {
  const series = (curveData.value?.series ?? []).map(s => ({
    ...s,
    color: colorOf(s.presetId),
    pts: s.points.map(p => {
      const m = axisMarkerOf(p.axis)
      return { ...p, cx: curveXOf(p.cost), cy: curveYOf(p.ratio), axisShape: m.shape, axisLegend: m.legend }
    }),
    /**
     * **非轴参照点**（用户口径 2026-10-16 二次澄清）：
     * > 「原来是砍掉了，**砍掉是正确的**，因为**残缺的数值不适合展示**。我本意是想展示**非轴模式**的数据的，
     * >   表示**模拟均匀战斗**而不是集中利用失衡易伤。」
     *
     * ⇒ 图上要画的是「同一支队**关掉轴**时的难度-伤害」，而不是「轴没打完的残缺档」。
     * 数据源 = `series.noAxisPoints`（引擎在同一现场关轴重算，见 `difficultyCurve.ts`）。
     */
    noAxisPts: s.noAxisPoints.map(p => ({
      ...p,
      cx: curveXOf(p.cost),
      cy: curveYOf(p.ratio),
    })),
    // 线段化（而不是一条 polyline）：难度**回落**的那段画虚线，一眼看出「白拿的优化」
    segs: s.points.slice(1).map((p, i) => {
      const prev = s.points[i]!
      return {
        x1: curveXOf(prev.cost), y1: curveYOf(prev.ratio),
        x2: curveXOf(p.cost), y2: curveYOf(p.ratio),
        back: p.cost < prev.cost - 1e-9,
      }
    }),
    /**
     * **曲线外的补充点**（用户口径 2026-10-14「同 x 难度的不同 y，是难度曲线外面的补充点」）：
     * 画成**空心菱形**（与曲线点的实心圆区分），不与曲线连线（它不在曲线上）。
     * 空数组 = 该队没有补充点（绝大多数队）。
     */
    altPts: s.altPoints.map(a => ({
      ...a,
      cx: curveXOf(a.x),
      cy: curveYOf(a.ratio),
      color: colorOf(s.presetId),
      text: `${a.name} ${signedDmg(a.gainVsCurve)}`,
    })),
    jumpPts: s.jumps.map(j => ({
      ...j,
      cx: curveXOf(j.cost),
      cy: curveYOf(j.ratio),
      // 图上只显示前 2 项（长标签会互压；完整清单在「关键变化」面板与 tooltip 里）
      text: j.changes.map(cntDelta).slice(0, 2).join('·') + (j.changes.length > 2 ? '…' : ''),
    })),
    // 截断档（用户 2026-10-06）：图上只标「被砍得最狠的前 2 档」（同跃迁标注的取舍口径——
    // 一条曲线能有 5 档被砍，全标必叠；完整清单在「截断提醒」面板与 tooltip 里）。
    /**
     * **被轴砍掉的档**（R10）：画在曲线**下方**、不连线、打叉。
     * 与 `truncPts`（交互被时间线砍，空心方框）是**两个容器**，图形与文案都不许混。
     * 只有该档量到 x（`costOf` 给了）且能在图上定位时才画——没有 x 就是没有可画的坐标，不编一个。
     */
    cutPts: s.axisTruncated
      .filter(t => t.x !== undefined && Number.isFinite(t.x) && t.x >= 0)
      .map(t => ({
        ...t,
        cx: curveXOf(t.x!),
        cy: curveYOf(t.ratio),
        legend: axisCutMarkerOf(t.axis).detail,
      })),
    truncPts: s.truncated.map(t => ({
      ...t,
      cx: curveXOf(t.cost),
      cy: curveYOf(t.ratio),
      text: t.hint.neededX !== null
        ? `还差${fmt(t.hint.cut, 0)}次→需${fmt(t.hint.neededX, 0)}点`
        : `还差${fmt(t.hint.cut, 0)}次→曲线内达不到`,
    })),
  }))
  // 图上标注只保留**每队伤害增量最大的前 2 处**（G5 之后一条曲线能有 7+ 处跃迁，全标必叠；
  // 完整清单在「关键变化」面板与 tooltip 里），再跨队分道 + 碰撞剔除（宁可少标，不糊成一团）。
  const seriesTop = series.map(s => {
    const rank = [...s.jumpPts].sort((a, b) => (b.dmg - s.base) - (a.dmg - s.base))
    return new Set(rank.slice(0, 2))
  })
  // 截断标注：按「砍得最狠」排序取前 2 档（与跃迁同一取舍逻辑：宁可少标，不糊成一团）
  const truncTop = series.map(s => new Set([...s.truncPts].sort((a, b) => b.hint.cut - a.hint.cut).slice(0, 2)))
  const flat: { j: (typeof series)[number]['jumpPts'][number]; base: number }[] = []
  const offsets: number[] = []
  series.forEach((s, si) => {
    offsets.push(flat.length)
    for (const j of s.jumpPts) if (seriesTop[si]!.has(j)) flat.push({ j, base: s.base })
  })
  /**
   * **跃迁标注与截断标注一起分道 + 一起做碰撞剔除**（关键）：两套标注画在同一张图上，
   * 各算各的道必然互压——实测 `ui-check` 的标注重叠体检就是这么抓的。
   * 优先级 = 伤害增量（跃迁）/ 砍掉的次数（截断）——同一把「这一档多重要」的尺。
   */
  const truncFlat: { t: (typeof series)[number]['truncPts'][number]; base: number }[] = []
  series.forEach((s, si) => {
    for (const t of s.truncPts) if (truncTop[si]!.has(t)) truncFlat.push({ t, base: s.base })
  })
  const allBoxes = [
    ...flat.map(f => ({ x: f.j.cx, width: estimateLabelWidth(f.j.text) })),
    ...truncFlat.map(f => ({ x: f.t.cx, width: estimateLabelWidth(f.t.text) })),
  ]
  const lanes = assignLabelLanes(allBoxes, 6)
  const boxes = [
    ...flat.map((f, i) => ({ x: f.j.cx, y: f.j.cy - 11 - (lanes[i] ?? 0) * 15, width: estimateLabelWidth(f.j.text), height: 13 })),
    ...truncFlat.map((f, i) => ({ x: f.t.cx, y: f.t.cy - 11 - (lanes[flat.length + i] ?? 0) * 15, width: estimateLabelWidth(f.t.text), height: 13 })),
  ]
  const priorities = [
    ...flat.map(f => f.j.dmg - f.base),
    ...truncFlat.map(f => f.t.hint!.cut),
  ]
  const keepMask = pickNonOverlapping(boxes, priorities)
  const slotOf = new Map(flat.map((f, gi) => [f.j, gi]))
  const truncSlotOf = new Map(truncFlat.map((f, gi) => [f.t, flat.length + gi]))
  return series.map(s => ({
    ...s,
    jumpPts: s.jumpPts.map(j => {
      const gi = slotOf.get(j)
      return gi === undefined
        ? { ...j, lane: 0, labeled: false }
        : { ...j, lane: lanes[gi] ?? 0, labeled: keepMask[gi] ?? false }
    }),
    truncPts: s.truncPts.map(t => {
      const gi = truncSlotOf.get(t)
      return gi === undefined
        ? { ...t, lane: 0, labeled: false }
        : { ...t, lane: lanes[gi] ?? 0, labeled: keepMask[gi] ?? false }
    }),
  }))
})
/** 关键变化面板的行（跨队铺平；数据源 = 各队已过滤过 major 的 `jumps`） */
const curveJumpRows = computed(() =>
  curveSeriesPx.value.flatMap((s, si) =>
    /**
     * 行源（T184，用户 2026-11-02「**纯变少的档也可以列**」）：`s.points` 里**任一侧有 major**（|Δ|≥1）
     * 的档 —— 不再只看「变多」。图上标注仍只取变多（`s.jumpPts` 不动），面板则把「这一步变少了什么」
     * 也摆出来（含整档只有变少的那类）。
     */
    s.points.filter(p => p.changes.some(c => c.major) || p.downChanges.some(c => c.major))
      .map((j, ji) => {
        /**
         * 三类内容分开说（用户 2026-11-02「交互次数写的太乱…多的少的分别说」）：
         * 变多（次数）/ 变少（次数）/ 秒量（合轴节省，单位 s）——秒量不再混进次数列。
         */
        const up = j.changes.filter(c => c.label !== SECONDS_LABEL)
        const down = j.downChanges.filter(c => c.label !== SECONDS_LABEL)
        const saved = [...j.changes, ...j.downChanges].filter(c => c.label === SECONDS_LABEL)
        /**
         * 失衡列（用户 2026-11-02「失衡能显示更清楚更好」）：本档**已完整 N 次** + 相对上一档的 Δ。
         * 读数 = `continuousStunProgress`（与图上「已完整 N 次」同一读数）；没采到 ⇒ 如实空（不编 0）。
         */
        const idx = s.points.indexOf(j)
        const prevWindows = idx > 0 ? s.points[idx - 1]!.stunProgress?.completeWindows : undefined
        const windows = j.stunProgress?.completeWindows
        const stunDelta = windows !== undefined && prevWindows !== undefined ? windows - prevWindows : undefined
        return {
          key: `${s.presetId}-${si}-${ji}`,
          team: s.name,
          color: s.color,
          cost: j.cost,
          dmg: j.dmg,
          ratio: j.ratio,
          point: j.point,
          laneKey: s.laneKey,
          /** 该档曲线点本体（点开资源池时 `inspectCurvePoint` 要 `p.scene`）；只买指针，不复制数据 */
          datum: j,
          canOpen: canInspectPoint(j),
          /**
           * 展示**过渡区间**（用户 2026-11-02「把完整几到几标注清楚还是可以」）：有台阶写 `完整 2→3`，
           * 没有台阶写 `完整 3`（该档维持上一档的完整窗数）。
           */
          stunText: windows === undefined
            ? '—'
            : (prevWindows !== undefined && Math.abs(stunDelta ?? 0) >= 1 - 1e-6
              /** 升降都标出来（用户 2026-11-02「难度提高还给我失衡次数降低咋回事…有标注吗」）：
               * **降低也如实标 ▼** —— ② 那一档是「轴成立」的台阶，轴会把资源/时间账重排，
               * 完整窗与若干次数**可能比上一档少**（引擎实况，不是显示 bug）。 */
              ? '完整 ' + prevWindows + '→' + windows + ((stunDelta ?? 0) > 0 ? ' ▲' : ' ▼')
              : '完整 ' + windows),
          stunTitle: j.stunProgress
            ? `已完整 ${windows} 次；距下一次完整失衡 ${fmt((j.stunProgress.nextWindowProgress ?? 0) * 100, 0)}%，再攒 ${fmt(j.stunProgress.missingBuildUp ?? 0, 0)} 点失衡值`
            : '该档没采到连续失衡读数',
          upText: cntCellsText(up),
          upTitle: cntCellsTitle(up),
          downText: cntCellsText(down),
          downTitle: cntCellsTitle(down),
          noteText: [
            ...saved.map(cntRange),
            ...(j.back ? ['难度回落（白拿的优化）'] : []),
          ].join(' · ') || '—',
          attr: attributeDmgChanges(j.dmgChanges),
        }
      }),
  ),
)
/**
 * 关键旋钮点 → 可读标签（tooltip / 面板 / 摘要表共用，**单一措辞来源**）。
 * 点名本身是机器可判定的四态（`KnobPointName`），这里只负责措辞。
 */
const POINT_LABELS: Record<KnobPointName, string> = {
  baseline: '① 最低（全关）',
  axis: '② 刚好实现轴模式',
  progress: '③ 重大进步',
  max: '④ 最高（拉满）',
}
function pointLabel(p: KnobPointName): string {
  return POINT_LABELS[p] ?? p
}
/**
 * 截断提醒面板的行（跨队铺平；数据源 = 各队 `truncated`）。
 * 队内按操作难度升序（沿曲线读），队间保持可见顺序——与图上「曲线的右边部分」读法一致。
 */
const curveTruncRows = computed(() =>
  curveSeriesPx.value.flatMap((s, si) =>
    [...s.truncPts]
      .sort((a, b) => a.cost - b.cost)
      .map((t, ti) => ({
        key: `${s.presetId}-${si}-t${ti}`,
        team: s.name,
        color: s.color,
        cost: t.cost,
        point: t.point,
        hint: t.hint,
        /** 被砍的档**也有完整现场**（用户 2026-10-16「我本来想看看有没有 4 失衡，伤害为什么低」）
         * ⇒ 与曲线点同一条 `inspectCurvePoint` 链，行内一个按钮就能展开它的资源池。 */
        laneKey: s.laneKey,
        datum: t,
        canOpen: canInspectPoint(t),
      })),
  ),
)
/**
 * 只有全关起点被砍的队（`truncated` 为空、起点 `hint` 非空）：起点不进表，但不让该队静默消失——
 * 截断表给它一行说明（本档交互 → 实打，如实给数）。
 */
const curveTruncBaseOnly = computed(() =>
  curveSeriesPx.value.flatMap((s, si) => {
    const hint = s.truncated.length === 0 ? s.points.find(p => p.point === 'baseline')?.hint : null
    return hint ? [{ key: `${s.presetId}-${si}-base`, team: s.name, color: s.color, hint }] : []
  }),
)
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
      name: catalogStore.getAgent(agentId)?.name?.zhCN ?? agentId,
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
    const row = Array.isArray(team) ? team[slot] as { agentId?: unknown } | null : null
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
const curveHover = ref<{ si: number; pi: number } | null>(null)
const curveHoverPt = computed(() => {
  const h = curveHover.value
  if (!h) return null
  const s = curveSeriesPx.value[h.si]
  const point = s?.pts[h.pi]
  return s && point ? { series: s, point } : null
})
const curveTtW = 260
/**
 * tooltip 高度：最多 7 行（队名 / 难度+伤害 / 本档Δ / 本档新开 / 跃迁 / **截断提醒** / 录取累计），
 * 13px 行距 + 8px 内边距 ⇒ 99；取 110 留余量（截断提醒那一行只有被砍的档才有，故是上界不是常态）。
 */
const curveTtH = 110
const curveTtX = computed(() =>
  curveHoverPt.value ? Math.min(curveHoverPt.value.point.cx + 10, svgW.value - curveTtW - 20) : 0,
)
const curveTtY = computed(() =>
  curveHoverPt.value ? Math.max(0, Math.min(curveHoverPt.value.point.cy - 20, padT + plotH - curveTtH - 10)) : 0,
)
/**
 * 截断提醒的一行文案（tooltip 与面板共用，**同一份口径**）：
 * 「此档交互被砍到 X 次（本档交互 N）· 达标需难度 ≈ Z」/ 曲线内达不到时如实写「曲线内无法达到（最多 M 次）」。
 */
function truncHintText(h: { filled: number; played: number; cut: number; overflow: number; neededX: number | null; maxPlayed: number | null }): string {
  const cut = `此档交互被砍到 ${cntNum(h.played)} 次（本档交互 ${cntNum(h.filled)}${h.cut > 1e-6 ? `，少 ${cntNum(h.cut)} 次` : ''}${h.overflow > 1 ? `，截断 ${fmt(h.overflow, 1)}s` : ''}）`
  const reach = h.neededX !== null
    ? `达标需难度 ≈ ${fmt(h.neededX, 0)} 点`
    : `曲线内无法达到（最多 ${cntNum(h.maxPlayed ?? 0)} 次）`
  return `${cut} · ${reach}`
}
const curveHoverTips = computed(() => {
  const p = curveHoverPt.value
  if (!p) return []
  const { series: s, point } = p
  const band = `${pointLabel(point.point)} · 轴态 ${axisKindLabel(point.axis)}`
    + (point.point === 'baseline'
      ? '（静态权重、无保底、投影 off）'
      : `（交互 ${point.knobs.interactions === 'joint' ? '取最优分配' : '默认'} · 合轴吸收 ${fmt(point.knobs.absorb * 100, 0)}%）`)
  const major = majorChanges(point.changes)
  const minor = point.changes.length - major.length
  const attr = point.dmgChanges.length > 0 ? attributeDmgChanges(point.dmgChanges, 3, 1) : null
  /**
   * 非轴对照 + 坏轴提示（用户口径 2026-10-16）：
   * · 非轴参照 = 「同一支队关掉轴、易伤按时间均匀摊」的伤害（用户要的「模拟均匀战斗」对照）；
   * · 轴 < 非轴 ⇒ **这条轴比不打轴还差**（用户原话：「如果轴内捏一些垃圾招，可能还不如非轴」）——
   *   提示用户复查这条轴，**不是引擎缺陷**（见 `axisWorseThanNoAxis` 头注释）。
   */
  const na = point.noAxis
  const worse = axisWorseThanNoAxis(point)
  const vsNoAxis = na && na.dmg > 0
    ? (point.dmg >= na.dmg
        ? `｜非轴参照 ${compact(na.dmg)}（集中利用多赚 ${fmt((point.dmg / na.dmg - 1) * 100, 1)}%）`
        : `｜非轴参照 ${compact(na.dmg)}（⚠ 打轴反而亏 ${fmt((1 - point.dmg / na.dmg) * 100, 1)}%）`)
    : ''
  return [
    s.name,
    `操作难度 ${fmt(point.cost, 0)} 点 · 伤害 ${compact(point.dmg)}（${fmt(point.ratio, 1)}%）${vsNoAxis}`,
    // 难度**构成**（用户 2026-11-03「他的默认操作模式算什么难度」）：哪几项交互×多少×什么权重 + 时间压力秒。
    // 单一来源 = 引擎侧 `computeDifficulty.detail`（与散点页同一把尺），页面不复算。
    ...(point.costDetail ? [`难度构成：${point.costDetail}`] : []),
    attr
      ? `较上一档 Δ ${signedDmg(attr.totalDelta)} ← ${attr.top.map(c => `${c.label} ${signedDmg(c.delta)}`).join('、') || '（无正贡献）'}${attr.squeezed.length > 0 ? `｜挤掉 ${attr.squeezed.map(c => `${c.label} ${signedDmg(c.delta)}`).join('、')}` : ''}`
      : '本点无伤害变化（全关起点）',
    band,
    major.length > 0
      ? `跃迁：${major.map(c => cntRangeWithDmg(c, point.dmgChanges)).join('、')}${minor > 0 ? `（另有 ${minor} 项小数级微调）` : ''}`
      : (minor > 0 ? `仅小数级微调 ${point.changes.map(cntRange).join('、')}` : '本档无次数变化'),
    // 坏轴提示（用户 2026-10-16：「轴内捏一些垃圾招，可能还不如非轴」）——提示复查预设，不是引擎缺陷
    ...(worse ? [`⚠ 这条轴比不打轴还差 ${compact(worse)}（轴内可能有低收益招式）⇒ 建议复查该预设的轴`] : []),
    // 截断提醒（用户 2026-10-06）：只有被砍的档才有这一行
    ...(point.hint ? [`⚠ ${truncHintText(point.hint)}`] : []),
    // 连续失衡进度（用户 2026-10-23）：「再加点配置或交互就能达到完整失衡，进入下一阶段」
    ...(point.stunProgress && !point.stunProgress.atStep
      ? [`失衡进度 ${fmt(point.stunProgress.nextWindowProgress * 100, 0)}% —— 已完整 ${point.stunProgress.completeWindows} 次，`
        + `再攒 ${fmt(point.stunProgress.missingBuildUp, 0)} 点失衡值即可达到完整 ${point.stunProgress.completeWindows + 1} 次`
        + (point.stunProgress.missingInEatenWindows != null
          ? `（≈ 再多打 ${fmt(point.stunProgress.missingInEatenWindows, 2)} 个失衡窗的量）`
          : '')]
      : []),
    s.flat
      ? '无优化空间（④ 与 ① 同值）'
      : `关键点 ${s.steps.map(pointLabel).join(' → ')}${s.axisPointMissing ? '｜② 轴在任何难度下都不成立' : ''}`,
  ]
})

// hover tooltip
const hoverIdx = ref(-1)
const hoverPt = computed(() => (hoverIdx.value >= 0 ? chartPts.value[hoverIdx.value] : null))
const ttX = computed(() => hoverPt.value ? Math.min(hoverPt.value.cx + 10, svgW.value - ttW - 20) : 0)
const ttY = computed(() => hoverPt.value ? Math.max(0, Math.min(hoverPt.value.cy - 20, padT + plotH - ttH - 10)) : 0)
const ttW = 200
const ttH = 110
const hoverTips = computed(() => {
  const p = hoverPt.value
  if (!p) return []
  return [
    `${p.presetName} · ${p.goldLabel}${p.standardGoldLabel ? ' · ' + p.standardGoldLabel : ''}`,
    `伤害 ${compact(p.damage)}（${fmt(p.hpRatio, 1)}%）${p.buffTitle ? ' · ' + p.buffTitle : ''}${p.hpRatio > 100 ? ` · ≈${killSeconds(p.hpRatio)}s 击杀` : ''}`,
    `难度 ${fmt(p.difficulty, 1)} · ${p.difficultyDetail}`,
    `影画 ${p.cinemas.join('/')} · 精炼 ${p.wengineMods.join('/')}`,
    p.timeExceeded ? `⚠ ${p.timeDetail}` : `✓ ${p.timeDetail}`,
    // 第三轴（时间）：主C首池；未收录主C 明说「未收录」而不是留空（避免看着像 0/最早）
    p.release ? `主C首池 ${p.release.nodeLabel}（${p.release.date}）` : '主C首池：未收录（不参与时间着色）',
  ]
})

/** 击杀时间（秒）：伤害/血量 > 100% 时 = 战斗时长 × 100/hpRatio（2 倍伤害 → 90s，按 180s 基准） */
function killSeconds(hpRatio: number): number {
  if (hpRatio <= 100) return 0
  const battle = configStore.enemy.battleTime
  return Math.round(battle * 100 / hpRatio)
}


  // 各模式只解构自己模板使用的接口；对象本身仍引用这一份共享现场。
  const controls = {
    chartMode,
    agentOptions,
    bossOptionsForPeriod,
    bossPresets,
    buffChoice,
    buffOptions,
    cancelCurrentRun,
    cancelSweep,
    cancelUplift,
    colorByRelease,
    compareSliderCustomizedCount,
    compareSliderRowsAll,
    comparisonInteractionLevel,
    comparisonInteractionOptions,
    computing,
    configStore,
    curveBuffMode,
    curveBuffModeOptions,
    curveData,
    curveEnv,
    curveEnvLanes,
    curveManualBuff,
    curveManualBuffOptions,
    curvePeriodFrom,
    curvePeriodOptions,
    curvePeriodTo,
    curveRows,
    diffWeightRows,
    diffWeights,
    fmt,
    impactPanel,
    isMechanicSettingCustomized,
    mainCQuickOptions,
    mechanicSettingDisplayMax,
    mechanicSettingDisplayMin,
    mechanicSettingDisplayStep,
    mechanicSettingDisplayValue,
    periodOptions,
    points,
    presetFilteredOptions,
    presetGroupOptionsC,
    presetGroupSel,
    presetLabelOf,
    presetSubOptions,
    presetSubSel,
    progress,
    quickPickMainC,
    resetCompareSliders,
    resetDiffWeights,
    runCompare,
    runCurves,
    runSweep,
    runUpliftGrid,
    selectedBossId,
    selectedPeriodId,
    selectedPresetIds,
    selectedPresets,
    setBossAttackFormula,
    setCompareSlider,
    singlePointNotice,
    slotLabels,
    sweepBudget,
    sweepCandidateOptions,
    sweepCandidateSel,
    sweepFixedBySlot,
    sweepFixedSlots,
    sweepOptimalGold,
    sweepResult,
    sweepSlot,
    sweepSlotOptions,
    sweepSpecFilter,
    sweepSpecOptions,
    teamPresets,
    upliftBossRows,
    upliftBuffCols,
    upliftIncludeFree,
    upliftLockMode,
    upliftLockSweep,
    upliftMaxLevel,
    upliftSlot,
    visiblePoints,
  }
  const editor = {
    configurationSource,
    configurationSourceId,
    configurationSourceOptions,
    customTeams,
    generateConfigurations,
    generatingConfigs,
    generationKinds,
    generationMaxGold,
    generationOwner,
    generationSlots,
    generationStatus,
    selectedPhase,
    selectedPresetIds,
    selectedPresets,
  }
  const impact = {
    bossPresets,
    computing,
    impactOverrides,
    impactPanel,
    impactPreset,
    phaseViews,
    progress,
    selectedPeriodId,
  }
  const scatter = {
    canInspectPoint,
    chartPts,
    colorByRelease,
    colorOf,
    compact,
    fmt,
    hoverIdx,
    hoverTips,
    inspectScatterPoint,
    killSeconds,
    modifiedDiamondPath,
    padL,
    padT,
    plotH,
    plotW,
    points,
    scatterCounts,
    scatterLegend,
    scatterLegendItems,
    scatterModifiedMarker,
    scatterTableColumns,
    timeLegend,
    ttH,
    ttW,
    ttX,
    ttY,
    viewBox,
    visiblePoints,
    xTickLabels,
    xTickPositions,
    yLabel,
    yMax,
    yOf,
    yTicks,
  }
  const curve = {
    axisColumnText,
    axisLegend,
    bossHpCurve,
    canInspectPoint,
    chart3dLanes,
    cntNum,
    colorOf,
    compact,
    copyCurveContext,
    crossPath,
    curveContextCopied,
    curveContextText,
    curveCounts,
    curveData,
    curveEnv,
    curveHasAltPoints,
    curveHasLimitPoints,
    curveHover,
    curveHoverPt,
    curveHoverTips,
    curveJumpRows,
    curveJumpTableColumns,
    curveLegend,
    curveLegendItems,
    curveModifiedMarker,
    curveRowsHavePeriod,
    curveRowsStale,
    curveSeriesPx,
    curveSummaryColumns,
    curveTruncBaseOnly,
    curveTruncRows,
    curveTruncTableColumns,
    curveTtH,
    curveTtW,
    curveTtX,
    curveTtY,
    curveView,
    curveViewport,
    curveXOf,
    curveXTicks,
    curveYOf,
    curveYTicks,
    curveZAbsMax,
    curveZMode,
    cutHover,
    dotPath,
    fmt,
    halfPath,
    inspectCurvePoint,
    isPoolOpen,
    limitLeverText,
    modifiedDiamondPath,
    noAxisVulnShare,
    onCurve3dPick,
    openRowPool,
    padL,
    padT,
    plotH,
    plotW,
    pointLabel,
    selectedBoss,
    selectedPhase,
    setVersionOverride,
    signedDmg,
    slotName,
    versionAxis,
    versionOverrides,
    versionSlotOptions,
    viewBox,
  }
  const pointEditor = {
    activeInteractionTier,
    closePointPool,
    compact,
    curveAxisCompare,
    curveAxisDetail,
    curvePool,
    fmt,
    pointOverride,
    poolChangedKeys,
    poolPick,
    poolReason,
    poolTitle,
    runTierComparison,
    selectInteractionTier,
    slotLabels,
    stateKeyLabel,
    tierError,
    tierResults,
    tierRows,
    tierRunning,
  }
  const uplift = {
    GOLD_PER_CINEMA_LEVEL,
    cellCost,
    cellFilmCost,
    selectedPeriodId,
    selectedPresets,
    signed1,
    slotLabels,
    upliftCellClass,
    upliftGrid,
    upliftHint,
    upliftLockMode,
    upliftLockSummary,
    upliftLockUniform,
    upliftLockValue,
    upliftMaxLevel,
    upliftPhaseView,
    upliftResult,
    upliftSlot,
    upliftUsableCards,
  }
  const sweep = {
    agentNameOf,
    canInspectPoint,
    compact,
    fmt,
    goldDetail,
    inspectSweepPoint,
    killSeconds,
    slotLabels,
    sweepBarPct,
    sweepBudget,
    sweepCandidateSel,
    sweepOptimalGold,
    sweepResult,
    sweepSpecLabel,
    sweepTableColumns,
    teamNames,
  }

  return { chartMode, controls, editor, impact, scatter, curve, pointEditor, uplift, sweep }
}

export type TeamCompareController = ReturnType<typeof useTeamCompareController>
