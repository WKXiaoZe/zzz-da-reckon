/**
 * **点注册表 + 覆盖清单（跨页复用的那一层）**（用户 2026-11-29 需求）。
 *
 * > 「需要你做个新功能，可复用，**在多个对比页面都能用**的功能」
 *
 * ## 为什么需要一张表（而不只是每页各自 useState）
 *
 * 用户在队伍对比里改了「3 金档的艾莲 6 命」，切到位置对比看同一个点时，那份改动**必须还在**、
 * 而且**必须还带着标注**——否则就是「A 页面看到的图和 B 页面看到的图不是同一张」。
 * ⇒ 覆盖清单以 **点 id** 为键集中放这里；页面只负责「注册点」和「渲染」。
 *
 * ## 点 id 的约定
 *
 * 调用方自己定（``<页面>:<预设或队伍>:<档位>``，如 `teamCompare:auto-1191-1141-1451:3金`）。
 * **同一个点在两个页面里必须用同一个 id**，否则两个页面各存一份覆盖——这是集成时唯一的硬约定。
 *
 * ## 为什么不持久化
 *
 * `PointScene` 里带着该点的整份现场基线（实测 ~11KB/点）；把覆盖和点一起落 localStorage 会让
 * 记录板一类页面塞进几十 MB。⇒ **本 store 是会话内状态**（刷新即清空）。
 * 要长期留存的记录（人工记录板那种）由那个页面自己落盘，覆盖清单再按需导出。
 *
 * ## 与 `stores/ui.ts` 的分工
 *
 * 这里存的是**计算输入**（覆盖会改变求值结果），所以不放进 ui store；但它也不进 `config.$state`
 * ——覆盖只在该点的重放场景里生效，不改变用户当前正在编辑的全局现场（见 `pointRecompute`）。
 */
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { recomputePointWithOverrides } from '@/composables/pointRecompute'
import { summarizeOverrides } from '@/composables/pointOverride'
import { POINT_KNOB_BY_ID, upsertOverride, removeOverride } from '@/composables/pointOverride'
import type { PointModLegendRow, PointOverride, PointRecomputeResult } from '@/types/pointOverride'
import type { PointScene } from '@/types/configDelta'

/** 一个槽位的读数（修改面板的起点；空槽不传） */
export interface RegisteredSlotRow {
  slot: number
  name: string
  cinema: number | null
  mod: number | null
  potential: number | null
}

/**
 * 一个**已注册的计算点**：某个页面算完一档后，把「这一点是什么 + 它的现场 + 它的读数」登记进来。
 *
 * `scene` 缺省 = 用注册那一刻的 UI 现场（`pointRecompute` 的缺省语义）；给了就以它为准。
 */
export interface RegisteredPoint {
  /** 跨页唯一（约定 `<页面>:<队伍>:<档位>`） */
  id: string
  /** 图上的名字（如「艾莲 C0 R1 · 3金」） */
  label: string
  /** 副标题（队伍/敌人/口径说明，可空） */
  subtitle?: string
  /** 该点的现场差分；缺省 = 注册时的 UI 现场 */
  scene?: PointScene
  /** 该点原读数（有就省一次全量求值） */
  baseDamage?: number | null
  /** 逐槽读数（面板起点） */
  slots?: RegisteredSlotRow[]
  /** 敌人读数（面板起点） */
  enemy?: { hp: number | null; battleTime: number | null; stunCountLock: number | null }
  /** 注册时间（排序 / 诊断用）；缺省由 `register` 补当前时刻 */
  registeredAt?: number
}

export const usePointOverrideStore = defineStore('pointOverride', () => {
  /** 已注册的点（id → 点） */
  const points = ref<Record<string, RegisteredPoint>>({})
  /** 每点的覆盖清单（id → 覆盖；没有键 = 没改过） */
  const overrides = ref<Record<string, PointOverride[]>>({})
  /** 每点的重算结果（id → 结果；没有键 = 还没重算过） */
  const results = ref<Record<string, PointRecomputeResult>>({})
  /** 正在重算的点（id → true；每点独立，互不打扰） */
  const busy = ref<Record<string, boolean>>({})
  /** 重算失败的点（id → 错误文案；如实显示，不静默吞掉） */
  const errors = ref<Record<string, string>>({})

  /**
   * 竞态令牌：**每个点一份**。
   * 用户连点两次「重算」⇒ 后发者胜；先发者的慢结果不许覆盖后发者的（同 `curvePointPool` 的既有口径）。
   */
  const tokens: Record<string, number> = {}

  const count = computed(() => Object.keys(points.value).length)
  /** 被改过的点 id（图注 / 角标用） */
  const modifiedIds = computed(() => Object.keys(overrides.value).filter(id => (overrides.value[id]?.length ?? 0) > 0))
  const modifiedCount = computed(() => modifiedIds.value.length)

  /** 注册一个点（重复注册 = 更新它的现场与读数，**不**清掉已有覆盖） */
  function register(point: RegisteredPoint): void {
    points.value = { ...points.value, [point.id]: { ...point, registeredAt: point.registeredAt ?? Date.now() } }
  }

  /** 注销（页面卸载/换数据时调；连同覆盖与结果一起清，避免复活旧改动） */
  function unregister(id: string): void {
    const nextPoints = { ...points.value }
    delete nextPoints[id]
    points.value = nextPoints
    setOverrides(id, [])
    clearResult(id)
  }

  function pointOf(id: string): RegisteredPoint | undefined {
    return points.value[id]
  }

  function overridesOf(id: string): PointOverride[] {
    return overrides.value[id] ?? []
  }

  function resultOf(id: string): PointRecomputeResult | null {
    return results.value[id] ?? null
  }

  function isBusy(id: string): boolean {
    return busy.value[id] === true
  }

  function errorOf(id: string): string | null {
    return errors.value[id] ?? null
  }

  /** 设置某点的覆盖清单（面板 `v-model:overrides` 的写入口；空数组 = 没改过） */
  function setOverrides(id: string, list: PointOverride[]): void {
    if (list.length === 0) {
      const next = { ...overrides.value }
      delete next[id]
      overrides.value = next
      // 没有改动 ⇒ 旧结果不再代表任何东西（留着会让图多画一个「改后的点」）
      clearResult(id)
      return
    }
    overrides.value = { ...overrides.value, [id]: list }
  }

  /** 便捷写一个旋钮（面板内已封装，页面要脚本化改点时用它） */
  function setKnob(id: string, knobId: string, param: string, value: number | string): void {
    const knob = POINT_KNOB_BY_ID.get(knobId)
    if (!knob) return
    setOverrides(id, upsertOverride(overridesOf(id), knob, param, value))
  }

  function removeAt(id: string, overrideId: string): void {
    setOverrides(id, removeOverride(overridesOf(id), overrideId))
  }

  /** 清空某点的改动（恢复原值） */
  function clearPoint(id: string): void {
    setOverrides(id, [])
  }

  /** 清空全部改动（图注「清空全部改动」入口） */
  function clearAll(): void {
    overrides.value = {}
    results.value = {}
  }

  function clearResult(id: string): void {
    if (!(id in results.value)) return
    const next = { ...results.value }
    delete next[id]
    results.value = next
  }

  /**
   * **重算某点**（唯一求值入口）。
   *
   * - 没有覆盖 ⇒ 也照算（等于核对这一点的原读数，用户能确认「现场重放可信」）；
   * - 失败 ⇒ 写 `errors[id]` 并**保留上一次的成功结果**（不把图清空，那会让人以为点没了）；
   * - 竞态 ⇒ 令牌不匹配直接丢弃。
   */
  async function recompute(id: string): Promise<PointRecomputeResult | null> {
    const point = points.value[id]
    if (!point) return null
    const my = (tokens[id] = (tokens[id] ?? 0) + 1)
    busy.value = { ...busy.value, [id]: true }
    const nextErr = { ...errors.value }
    delete nextErr[id]
    errors.value = nextErr
    try {
      const out = await recomputePointWithOverrides({
        scene: point.scene,
        overrides: overridesOf(id),
        baseDamage: point.baseDamage ?? null,
      })
      if ((tokens[id] ?? 0) !== my) return null
      results.value = { ...results.value, [id]: out }
      return out
    } catch (err) {
      if ((tokens[id] ?? 0) === my) {
        errors.value = { ...errors.value, [id]: err instanceof Error ? err.message : String(err) }
      }
      return null
    } finally {
      if ((tokens[id] ?? 0) === my) {
        const nextBusy = { ...busy.value }
        delete nextBusy[id]
        busy.value = nextBusy
      }
    }
  }

  /**
   * **图注一行**（用户原话「需要标注该图做了哪些修改」）。
   *
   * 返回 `null` = 该点没改过（调用方据此不画「已修改」标，也不多一行）。
   * 有前提翻转（金数等）时 `checks` 非空 ⇒ 图注必须把它写出来（不许只写「改了 3 项」）。
   */
  function legendOf(id: string): PointModLegendRow | null {
    const list = overridesOf(id)
    if (list.length === 0) return null
    const point = points.value[id]
    const result = resultOf(id)
    return {
      id,
      label: point?.label ?? id,
      text: summarizeOverrides(list, 6),
      checks: (result?.checks ?? []).filter(c => c.changed).map(c => c.label),
      deltaPct: result?.deltaPct ?? null,
    }
  }

  /** 全部改过的点的图注（图下方那一块） */
  const legends = computed<PointModLegendRow[]>(() =>
    modifiedIds.value.flatMap(id => {
      const l = legendOf(id)
      return l ? [l] : []
    }),
  )

  return {
    points, overrides, results, busy, errors,
    count, modifiedIds, modifiedCount, legends,
    register, unregister, pointOf, overridesOf, resultOf, isBusy, errorOf,
    setOverrides, setKnob, removeAt, clearPoint, clearAll, recompute, legendOf,
  }
})
