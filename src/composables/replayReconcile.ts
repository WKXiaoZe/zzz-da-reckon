import type { DamagePoolRow } from './resourceCalc/helpers'

/**
 * 虚实对账的**计算器列**：把引擎的伤害池行折成现实侧那 7 个类别。
 *
 * 为什么要有这一层：现实侧（combat-log）按 `ability` 分 7 类，引擎按 `DamagePoolRow.type` 分行，
 * 两套词表只差一个映射。少了它，「虚实对账」就退化成人工挑行求和——那正是 2026-11-26 的对账表
 * 计算器列一直空着的原因（`_scratch/reconcile/<battle>/reconcile-fill-template.json`）。
 *
 * 口径（`docs/COMBAT_RECONCILE.md`）：
 *  - `hits` = Σ`row.count`（直伤/耀变/异放/乱流/风化/紊乱 = 次数；DoT 行的 count 已是跳数，见下）；
 *  - `damage` = Σ`row.totalDamage`；
 *  - `mean` = damage / hits（hits = 0 时为 null，不写 0）。
 *  - 每个引擎 type 必须落到某一类，或进 `unmapped`——**不许静默丢弃**（丢弃会让两边总伤对不上，
 *    而差额会被误读成模型误差）。
 */

/** 现实侧的 7 个类别（与 `reconcile-reality.py` 的 MATCH_ORDER 同一套词）。 */
export const RECONCILE_CLASSES = ['耀变', '乱流', '风化', '异放', '紊乱', '标准异常', '直伤'] as const
export type ReconcileClass = (typeof RECONCILE_CLASSES)[number]

/**
 * 引擎 type → 现实类。`modeled` = 引擎没有这一分法、由本表归并：
 *  - `特殊虚耀` 并入 耀变（现实侧同属 `Luminize` 族，只有倍率档位不同）；
 *  - `极性紊乱`/`掣电` 并入 紊乱：掣电的伤害走 `damageKind: 'disorder'` 结算
 *    （吃紊乱暴击；见 `src/mechanics/agents/kafka.ts` 头注释与 `掣电` 的 @fact「只造成紊乱伤害，
 *    不是紊乱事件」）——它不进 disorderCount，但**伤害类目是紊乱**；
 *  - `强击`/`极性强击`/`碎冰`/`灼烧`/`感电`/`侵蚀` 并入 标准异常；
 *  - `畏缩 DOT` 并入 标准异常，但**它不是畏缩的 DoT**：畏缩（物理异常）没有 DoT，只有
 *    「受到失衡值 +7.5%，10 秒」的状态（`src/core/anomalyPool/helpers.ts` 的 `DOT_ELEMENTS`
 *    只有 fire/electric/ether）；这一行是**爱丽丝的固定 DOT**（`alice.ts` 那条），count = 跳数；
 *  - `简6命附伤`/`爱丽丝6命附伤` 并入 直伤（现实侧是普通伤害行，不是异常族）。
 */
export const DAMAGE_ROW_CLASS: Record<DamagePoolRow['type'], ReconcileClass> = {
  直伤: '直伤',
  异放: '异放',
  乱流: '乱流',
  耀变: '耀变',
  特殊虚耀: '耀变',
  风化: '风化',
  紊乱: '紊乱',
  极性紊乱: '紊乱',
  灼烧: '标准异常',
  感电: '标准异常',
  侵蚀: '标准异常',
  强击: '标准异常',
  极性强击: '标准异常',
  碎冰: '标准异常',
  '畏缩 DOT': '标准异常',
  掣电: '紊乱',
  简6命附伤: '直伤',
  爱丽丝6命附伤: '直伤',
}

/**
 * `count` 不是「次数」的行 type（= 跳数/秒）。**只登记有依据的**：
 *  - 灼烧/感电/侵蚀：DoT，跳数 = 时长 / 跳间隔（`standardDot`）；
 *  - 畏缩 DOT：爱丽丝的固定 DOT，count = 跳数；
 *  - 不登记 `掣电`（count = 局内触发次数，是次数不是跳数）、`风化`（无 DoT，count = 触发次数）。
 * 未登记的直伤秒均行另有问题（count 是秒），见 `docs/COMBAT_RECONCILE.md` 的对账口径。
 */
const COUNT_IS_TICKS: ReadonlySet<DamagePoolRow['type']> = new Set([
  '灼烧', '感电', '侵蚀', '畏缩 DOT',
])

export interface ReconcileCell {
  hits: number | null
  damage: number | null
  mean: number | null
}

export interface ReconcileSummary {
  classes: Record<ReconcileClass, ReconcileCell>
  total: ReconcileCell
  /** 没落进任何类的引擎 type（非空 = 映射表缺项，必须先补表再对账） */
  unmapped: string[]
  /** 分不出「次数」的行 type（DoT 行的 count 是跳数/秒数，hits 只作参考） */
  countIsNotHits: string[]
}

function cell(hits: number, damage: number): ReconcileCell {
  return {
    hits,
    damage,
    mean: hits > 0 ? damage / hits : null,
  }
}

/** 引擎行 → 7 类 + 合计。纯函数，不碰 catalog / store。 */
export function summarizeReconcileRows(rows: readonly DamagePoolRow[]): ReconcileSummary {
  const sums = new Map<ReconcileClass, { hits: number; damage: number }>()
  const unmapped = new Set<string>()
  const countIsNotHits = new Set<string>()
  let totalHits = 0
  let totalDamage = 0

  for (const row of rows) {
    const target = DAMAGE_ROW_CLASS[row.type]
    if (!target) {
      unmapped.add(String(row.type))
      continue
    }
    if (COUNT_IS_TICKS.has(row.type)) countIsNotHits.add(row.type)
    const slot = sums.get(target) ?? { hits: 0, damage: 0 }
    slot.hits += row.count
    slot.damage += row.totalDamage
    sums.set(target, slot)
    totalHits += row.count
    totalDamage += row.totalDamage
  }

  const classes = Object.fromEntries(
    RECONCILE_CLASSES.map(name => {
      const slot = sums.get(name)
      return [name, slot ? cell(slot.hits, slot.damage) : { hits: 0, damage: 0, mean: null }]
    }),
  ) as Record<ReconcileClass, ReconcileCell>

  return {
    classes,
    total: cell(totalHits, totalDamage),
    unmapped: [...unmapped],
    countIsNotHits: [...countIsNotHits],
  }
}