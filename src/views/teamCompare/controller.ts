/**
 * TeamComparePage 的单一页面状态与求值入口。
 * 视图只接收下方按模式分组后的接口；本函数只由页面壳调用一次。
 * 求值函数体从 TeamComparePage.vue 逐字搬移，禁止在结构拆分批改数值口径。
 */
import { computed, onMounted, ref, watch } from 'vue'
import type BossImpactPanel from '@/components/BossImpactPanel.vue'
import { buildBossHpCurve, buildEnvLanes, deriveVersionAxis, type VersionLane } from '@/composables/difficultyCurve3d'
import { useConfigStore } from '@/stores/config'
import { useCatalogStore } from '@/stores/catalog'
import { ensureAgentMechanics } from '@/mechanics'
import { computeTeamComparePoints } from '@/composables/teamCompare'
import { INTERACTION_LABELS, BOSS_ATTACK_INTERACTIONS, defaultInteractionFormula } from '@/composables/operationalDifficulty'
import { datasetFromTeamGold } from '@/composables/analysis/dataset'
import { publishAnalysis } from '@/composables/analysis/transfer'
import { cloneConfigState, withAnalysisScenario } from '@/composables/analysisScenario'
import { persistedRef } from '@/composables/persistedRef'
import { useBatchOwner } from '@/composables/batchTask'
import { runDifficultyCurves } from '@/composables/difficultyCurveRunner'
import { currentRowFusionRules } from '@/logicEditor/fusion'
import { axisColumnText, type DifficultyCurveRow } from '@/composables/difficultyCurve'
import { phaseBuffCardLabel } from '@/utils/phaseBuff'
import { GOLD_PER_CINEMA_LEVEL } from '@/composables/cinemaUpliftCost'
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
import { INTERACTION_WEIGHTS } from '@/types/teamPreset'
import { useTeamCompareUplift } from './uplift'
import { useTeamCompareConfigurationGenerator } from './configurationGenerator'
import { useTeamCompareCurveDisplay } from './curveDisplay'
import { useTeamComparePointPool } from './pointPool'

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
    bossPresets.value = withTrainingDummy(data.bosses) as BossPreset[]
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

const {
  upliftBossRows, upliftBuffCols, upliftSlot, upliftMaxLevel, upliftIncludeFree, upliftLockSweep, upliftLockMode,
  upliftResult, upliftHint, upliftPhaseView, upliftUsableCards, upliftGrid, upliftLockUniform, upliftLockValue,
  upliftLockSummary, runUpliftGrid, cancelUplift, signed1, upliftCellClass, cellCost, cellFilmCost,
} = useTeamCompareUplift({
  selectedPeriodId, selectedPresetIds, selectedPresets, bossPresets, phaseViews, computing, progress,
})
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
      + (Object.entries(w.interaction).map(([t, v]) => t + '×' + fmt(v, 2)).join('、') || '—')
      + (Object.keys(w.interactionFormula).length > 0
        ? '（含自定义公式 ' + Object.keys(w.interactionFormula).length + ' 项）'
        : '')
      + '（「算法规则和系数」弹层可调）',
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
  team: p.team as readonly string[],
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
const {
  generationOwner, configurationSourceId, configurationSourceOptions, configurationSource,
  generationMaxGold, generationSlots, generationKinds, generationStatus, generatingConfigs, generateConfigurations,
} = useTeamCompareConfigurationGenerator({
  selectedPresets, selectedPresetById, selectedPresetIds, selectedBoss, selectedPhase,
  buffChoice, currentPhaseView, customTeams, comparisonOverrides,
})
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
  await catalogStore.loadBuildRecommendations()
  // 生产按主页当前队惰性注册机制；对比可能首次计算另一队，必须先注册本批全部目标角色。
  // Vitest 的 testSetup 会注册全角色，无法覆盖这条生产缝，故由调用缝测试 + 原始实机场景双重验收。
  await ensureAgentMechanics(presets.flatMap(p => p.team))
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

const {
  visibleCurveRows, curveRowsHavePeriod, curveHasAltPoints, curveHasLimitPoints, curveSummaryColumns,
  limitLeverText, curveRowsStale, curveLegend, curveCounts, curveJumpTableColumns, curveTruncTableColumns,
  curveData, curveLegendItems, curveViewport, curveXOf, curveYOf, curveYTicks, curveXTicks,
  cntNum, signedDmg, dotPath, halfPath, crossPath, curveSeriesPx, curveJumpRows, pointLabel,
  curveTruncRows, curveTruncBaseOnly, curveHover, curveHoverPt, curveTtW, curveTtH, curveTtX, curveTtY,
  curveHoverTips,
} = useTeamCompareCurveDisplay({
  curveRows, curveEnv, selectedPhase, colorOf, padL, padT, plotW, plotH, svgW, canInspectPoint,
})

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
  { key: 'damage', label: '伤害' }, { key: 'ratio', label: '伤害/血量' }, { key: 'difficulty', label: '总难度（含时间）' },
  { key: 'detail', label: '有效交互（次数）' }, { key: 'cinema', label: '影画' },
  { key: 'wengine', label: '精炼' }, { key: 'time', label: '时间' }, { key: 'pool', label: '资源池' },
]
/**
 * 「关键变化」面板列（T183 起按用户 2026-11-02 口径分列）：
 * **变多 / 变少分列**（多的少的分别说）、**秒量（合轴节省）与回退另起一列**（时间 / 备注）、
 * 伤害归因仍单独一列（把原来塞在次数单元格里的「（终结技系 Δ …）」括号去掉——它和这张表重复）。
 */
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

const {
  curvePool, poolPick, pointRunSerial, scatterRunId, curveRunId, activeInteractionTier, tierRows,
  tierRunning, tierError, pointOverride, tierResults, scatterModifiedMarker, curveModifiedMarker,
  modifiedDiamondPath, closePointPool, selectInteractionTier, runTierComparison,
  onCurve3dPick, inspectCurvePoint, inspectScatterPoint, inspectSweepPoint, isPoolOpen, openRowPool,
  axisLegend, curveAxisDetail, curveAxisCompare, poolTitle, poolReason, cutHover, poolChangedKeys, stateKeyLabel,
} = useTeamComparePointPool({
  chartMode, comparisonInteractionLevel, selectedPresetById, selectedPhase, curveData, chartPts,
  xOf, yOf, yMax, curveXOf, curveYOf, sweepResult, slotLabels, catalogStore, pointLabel, goldDetail,
})

/** 点是否可查明细：该档采到了现场（与点资源池模块同一判据）。 */
function canInspectPoint(p: { scene?: unknown }): boolean {
  return !!p.scene
}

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
