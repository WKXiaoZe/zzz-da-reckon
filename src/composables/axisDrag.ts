/**
 * 动作块**横向拖拽**的纯函数（用户 2026-11-28：「希望给多个轴拖动修改的机会」）。
 *
 * 拖拽在两个页面各有一条实现，但像素 → 秒的换算必须是同一份：
 * ① 捏轴页（`views/StunAxisPage.vue`）拖的是 `configStore.stunAxes` 里的块；
 * ② 轴对比页（`components/AxisSequenceCompareBoard.vue`）拖的是**页面草稿**（不进任何 store）。
 * 两处若各写一份，口径必然漂移：一处按 0.1s 取整、另一处不取整，同一个拖动在两页落点不同。
 *
 * 口径（与捏轴页既有行为逐位一致，不新增自由度）：
 * - 起点 = 原起点 + 位移像素 ÷ (轴宽 ÷ 时间跨度)；
 * - 取整到 **0.1s**（轴预设与 UI 输入本来就按 0.1s 表达）；
 * - 下界 = `-时长`（块可以整段滑到窗口起点之前 —— 对比页的几何计时允许负起点）；
 * - **上界不设**（拖到窗口外就看它真的在外面；夹了用户会以为「拖不动」是坏了）。
 */

/** 一个动作块拖拽所需的最小信息（不绑定具体类型，两页的 action 都能直接传） */
export interface AxisDragBlock {
  readonly startTime?: number
}

/**
 * 按像素位移算新起点（秒，已取整到 0.1s）。
 *
 * @param startX 按下时的指针 X
 * @param currentX 当前指针 X
 * @param trackPx 轨道的**实测像素宽**（`<= 0` ⇒ 无法换算，返回原起点）
 * @param spanSeconds 轨道满宽对应的时间跨度（`<= 0` ⇒ 无法换算，返回原起点）
 * @param origStart 按下时的起点
 * @param blockSeconds 该块自身时长（决定负向下界：`-blockSeconds` = 整段滑到窗起点之前）
 */
export function axisDragStartTime(input: {
  startX: number
  currentX: number
  trackPx: number
  spanSeconds: number
  origStart: number
  blockSeconds: number
}): number {
  const { startX, currentX, trackPx, spanSeconds, origStart, blockSeconds } = input
  if (!(trackPx > 0) || !(spanSeconds > 0)) return origStart
  const pxPerSec = trackPx / spanSeconds
  const next = origStart + (currentX - startX) / pxPerSec
  const floored = Math.max(-Math.max(0, blockSeconds), next)
  // 取整到 0.1s（先 round 再 /10，避免 0.7000000000000001 这类浮点尾巴进脏数据）；
  // `+ 0` 把 -0 归一成 0——-0 会原样写进轴数据并被 toFixed 显示成 "-0.0s"
  return Math.round(floored * 10) / 10 + 0
}
