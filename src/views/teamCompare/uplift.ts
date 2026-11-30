import { computed, ref, watch, type ComputedRef, type Ref } from 'vue'
import { withAnalysisScenario } from '@/composables/analysisScenario'
import { useBatchOwner } from '@/composables/batchTask'
import { computeCinemaUpliftGrid, type CinemaUpliftGridResult, type GridColSpec, type GridRowSpec } from '@/composables/cinemaUpliftGrid'
import { cinemaCostOf, cinemaFilmCostOf, GOLD_PER_CINEMA_LEVEL } from '@/composables/cinemaUpliftCost'
import type { CinemaUpliftEntry as CinemaUpliftEntryType } from '@/composables/cinemaUplift'
import type { BossPreset, PhaseView } from '@/types/bossPreset'
import type { TeamPreset } from '@/types/teamPreset'

type Progress = { pct: number; text: string } | null

/** 命座提升率网格拥有自己的控件、结果、失效监听与批任务生命周期。 */
export function useTeamCompareUplift(deps: {
  selectedPeriodId: Ref<string>
  selectedPresetIds: Ref<string[]>
  selectedPresets: ComputedRef<TeamPreset[]>
  bossPresets: Ref<BossPreset[]>
  phaseViews: Ref<PhaseView[]>
  computing: Ref<boolean>
  progress: Ref<Progress>
}) {
  const { selectedPeriodId, selectedPresetIds, selectedPresets, bossPresets, phaseViews, computing, progress } = deps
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

  return {
    GOLD_PER_CINEMA_LEVEL, upliftBossRows, upliftBuffCols, upliftSlot, upliftMaxLevel, upliftIncludeFree,
    upliftLockSweep, upliftLockMode, upliftResult, upliftHint, upliftPhaseView, upliftUsableCards, upliftGrid,
    upliftLockUniform, upliftLockValue, upliftLockSummary, runUpliftGrid, cancelUplift,
    signed1, upliftCellClass, cellCost, cellFilmCost,
  }
}
