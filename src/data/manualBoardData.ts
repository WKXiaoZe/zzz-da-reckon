/**
 * 人工记录板 · 正式数据（**agent 录入面**）。
 *
 * 用户口径（2026-11-29）：「数据我后面再录入」、「录入我自己让agent做」。
 * ⇒ 这里就是数据的家：往 `MANUAL_BOARD_POINTS` 里加点，页面直接读，**不需要任何 UI 录入**。
 *
 * 字段口径见 `composables/manualBoard.ts` 的 `BoardPoint`；几条容易写错的：
 * · `versionNodeId` 可留空 `''` = 让看板按「队伍里最新成员的 UP 版本」自动定位；
 *   留空但成员都未收录 ⇒ 图上不画（会单列「版本未知」），不猜位置。
 * · `derivedFrom` = 基点 id（在初始值上改过的点）；改了哪些参数**不用写清单**，
 *   页面拿基点与本点的 `params` 现算 diff。
 * · `avatars` 可选：`{ agentId: 图片地址 }`，缺图就画首字圆点。
 * · `dpsSource`: 'engine' = 引擎算过一次，'manual' = 手记。
 *
 * ⚠ 这里只放**已经确认过**的读数。空数组是合法状态：页面显示空态指引。
 */
import type { BoardPoint } from '@/composables/manualBoard'

export const MANUAL_BOARD_POINTS: BoardPoint[] = []
