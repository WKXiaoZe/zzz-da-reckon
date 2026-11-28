/**
 * **把一个计算点接进「点覆盖」体系**（用户 2026-11-29：「可复用，在多个对比页面都能用」）。
 *
 * 用法（页面侧，约 6 行）：
 * ```ts
 * const point = usePointOverride(() => `teamCompare:${preset.id}:${gold}金`)
 * // 该点算完时登记一次（现场 + 读数 + 逐槽读数是面板的起点）
 * point.register({
 *   label: '艾莲 C0 R1 · 3金',
 *   scene: datum.scene,
 *   baseDamage: datum.damage,
 *   slots: [...], enemy: { hp, battleTime, stunCountLock },
 * })
 * ```
 * 模板侧：
 * ```vue
 * <PointOverridePanel
 *   v-bind="point.panelProps"
 *   @update:overrides="point.setOverrides"
 *   @recompute="point.recompute"
 * />
 * <PointModificationLegend :legends="point.allLegends" />
 * ```
 *
 * ## 为什么要这个 composable（而不是让页面直接用 store）
 *
 * ① 页面只需要提供「这一点是什么」——`id` / 标签 / 现场 / 读数，其余（哪份覆盖、结果、忙碌、错误、
 * 图注）全部从 store 派生；② **id 变化时自动换绑**（切队伍 / 换金档 / 换图），页面不必手写 watch；
 * ③ 图注同源：`legend` 与面板用的是 store 里同一份（`stores/pointOverride#legendOf`）。
 *
 * ## 缺省语义（三条，都对着「不许假装」）
 *
 * - 没有登记 ⇒ `disabledReason = '该点还没有现场'****（面板置灰，不拿当前 UI 现场冒充）；
 * - 有现场但没读数 ⇒ 第一次重算会多跑一次（`baseDamage` 缺失），面板如实显示耗时；
 * - 重算失败 ⇒ `error` 有值，图注不写「改动生效」（结果为空 ⇒ 没有改后的点）。
 */
import { computed, watch, type ComputedRef, type MaybeRefOrGetter, toValue } from 'vue'
import { usePointOverrideStore, type RegisteredPoint } from '@/stores/pointOverride'
import type { PointModLegendRow, PointOverride, PointRecomputeResult } from '@/types/pointOverride'
import type { PointOverrideSlotRow } from '@/components/PointOverridePanel.vue'

/** 登记入参：id 由 composable 提供，其余由页面给 */
export type PointRegistration = Omit<RegisteredPoint, 'id' | 'registeredAt'>

export interface PointOverrideApi {
  /** 当前点 id（响应式；未登记时也能读，用于守卫判断） */
  id: ComputedRef<string>
  /** 面板 props（直接 `v-bind`） */
  panelProps: ComputedRef<{
    title: string
    subtitle?: string
    overrides: PointOverride[]
    slots: PointOverrideSlotRow[]
    enemyHp: number | null
    battleTime: number | null
    stunCountLock: number | null
    result: PointRecomputeResult | null
    loading: boolean
    disabledReason?: string
  }>
  /** 登记 / 更新这一点（重复调用 = 更新现场与读数，**不清**已有改动） */
  register(reg: PointRegistration): void
  /** 注销（页面切走时清掉，避免下次复活旧改动） */
  unregister(): void
  setOverrides(list: PointOverride[]): void
  recompute(): Promise<PointRecomputeResult | null>
  /** 本点的图注（没改过 = null） */
  legend: ComputedRef<PointModLegendRow | null>
  /** 全部改过的点的图注（页面底部那一块） */
  allLegends: ComputedRef<PointModLegendRow[]>
  /** 本点最近一次重算的错误（null = 没错） */
  error: ComputedRef<string | null>
  /** 本点是否在重算中 */
  loading: ComputedRef<boolean>
}

/**
 * @param id 点 id（`() => `teamCompare:${preset.id}:${gold}金``）；**同一个点在各页面必须用同一个 id**
 * @param opts.title 面板标题（缺省「修改这一点」）
 */
export function usePointOverride(
  id: MaybeRefOrGetter<string>,
  opts: { title?: string } = {},
): PointOverrideApi {
  const store = usePointOverrideStore()
  const idRef = computed(() => String(toValue(id) || ''))

  // id 变化 ⇒ 页面切到了另一个点：面板自动换绑（不做任何隐式注销——注销由页面显式调）
  watch(idRef, () => { /* 触发下面的 computed 重算；无需副作用 */ })

  const point = computed(() => {
    const key = idRef.value
    return key ? store.pointOf(key) : undefined
  })
  const overrides = computed(() => (idRef.value ? store.overridesOf(idRef.value) : []))
  const result = computed(() => (idRef.value ? store.resultOf(idRef.value) : null))
  const loading = computed(() => (idRef.value ? store.isBusy(idRef.value) : false))
  const error = computed(() => (idRef.value ? store.errorOf(idRef.value) : null))
  const legend = computed(() => (idRef.value ? store.legendOf(idRef.value) : null))

  const disabledReason = computed(() => {
    if (!idRef.value) return '未选中点'
    const p = point.value
    if (!p) return '该点还没有登记现场：先让页面算出这一点'
    return ''
  })

  const panelProps = computed(() => {
    const p = point.value
    return {
      title: opts.title ?? '修改这一点',
      subtitle: p?.subtitle ?? p?.label ?? '',
      overrides: overrides.value,
      slots: (p?.slots ?? []) as PointOverrideSlotRow[],
      enemyHp: p?.enemy?.hp ?? null,
      battleTime: p?.enemy?.battleTime ?? null,
      stunCountLock: p?.enemy?.stunCountLock ?? null,
      result: result.value,
      loading: loading.value,
      ...(disabledReason.value ? { disabledReason: disabledReason.value } : {}),
    }
  })

  return {
    id: idRef,
    panelProps,
    register(reg: PointRegistration) {
      if (!idRef.value) return
      store.register({ id: idRef.value, ...reg, registeredAt: Date.now() })
    },
    unregister() {
      if (idRef.value) store.unregister(idRef.value)
    },
    setOverrides(list: PointOverride[]) {
      if (idRef.value) store.setOverrides(idRef.value, list)
    },
    recompute() {
      return idRef.value ? store.recompute(idRef.value) : Promise.resolve(null)
    },
    legend,
    allLegends: computed(() => store.legends),
    error,
    loading,
  }
}
