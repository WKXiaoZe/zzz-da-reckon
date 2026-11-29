/**
 * 人工记录板的数据源（**只读**；录入由 agent 直接改数据文件）。
 *
 * 用户口径（2026-11-29 第二轮）：「录入和导入导出删除不需要，录入我自己让agent做」。
 * ⇒ 本 store **不提供任何写入口**（没有 add/update/remove/import/export/clear）：
 * 页面只读，数据由 agent 写进 `data/manualBoardData.ts`（随包发布）或用 localStorage 覆盖。
 *
 * 读取顺序（后者优先，便于本机试数据而不改代码）：
 * ① `data/manualBoardData.ts` 里的 `MANUAL_BOARD_POINTS`（**唯一正式数据源**，进 git）
 * ② localStorage `zzz-manual-board:v1`（可选覆盖；解析失败静默回落 ①，因为页面空态本身就是可见的）
 *
 * @fact ui:人工记录板/数据归属 口径: 图表始终只展示人工记录的 DPS 与偏差；打开点详情才按该点 scene 在独立场景重放引擎，数据由 agent 写 data/manualBoardData.ts（正式）或用 localStorage 覆盖，store 不导出写入口 | 据 用户@2026-11-29 第三轮「纯展示计算器页面的参数」 | 验 src/composables/__tests__/manualBoardScene.test.ts | 锚 src/stores/manualBoard.ts#useManualBoardStore | 信 确认
 * ⟳复核: 若记录板重新引入页面录入面（表单/导入导出/删除），或数据改从远端接口取，复核「页面只读 + 双数据源」这条归属 | 到期 2027-05-31
 */
import { defineStore } from 'pinia'
import { computed } from 'vue'
import {
  normalizeBoardState,
  type BoardPoint,
  type BoardState,
} from '@/composables/manualBoard'
import { MANUAL_BOARD_POINTS } from '@/data/manualBoardData'

/** localStorage 覆盖键（改键名 = 本机试数据丢失；带版本后缀） */
export const MANUAL_BOARD_KEY = 'zzz-manual-board:v1'

/** 读本机覆盖：只认非空 points，其余一律当作「没有覆盖」 */
function readOverride(): BoardPoint[] {
  try {
    const raw = localStorage.getItem(MANUAL_BOARD_KEY)
    if (!raw) return []
    const parsed = normalizeBoardState(JSON.parse(raw))
    return parsed.points
  } catch {
    return []
  }
}

export const useManualBoardStore = defineStore('manualBoard', () => {
  /** 随包发布的正式数据（agent 录入面） */
  const seed = computed<BoardPoint[]>(() => normalizeBoardState({ points: MANUAL_BOARD_POINTS }).points)
  /** 本机覆盖（可选） */
  const override = readOverride()

  /** 页面消费的点集合：有覆盖用覆盖，否则用正式数据 */
  const points = computed<BoardPoint[]>(() => (override.length > 0 ? override : seed.value))

  /** 数据来源（页头显示：写「正式数据」还是「本机覆盖」，避免以为改代码没生效） */
  const source: 'seed' | 'override' = override.length > 0 ? 'override' : 'seed'

  const count = computed(() => points.value.length)

  function pointById(id: string): BoardPoint | undefined {
    return points.value.find(p => p.id === id)
  }

  return { points, count, pointById, source }
})

/** 导出存档形状（agent 生成数据文件时对照；页面不再提供导入导出 UI） */
export type { BoardState }
