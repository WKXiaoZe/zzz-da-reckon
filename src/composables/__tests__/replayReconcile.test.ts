import { describe, expect, it } from 'vitest'
import type { DamagePoolRow } from '@/composables/resourceCalc/helpers'
import {
  DAMAGE_ROW_CLASS,
  RECONCILE_CLASSES,
  summarizeReconcileRows,
} from '@/composables/replayReconcile'

function row(partial: Partial<DamagePoolRow> & Pick<DamagePoolRow, 'type'>): DamagePoolRow {
  return {
    id: 'x', slot: 0, agentId: '1561', agentName: '维琳娜', name: partial.type, element: 'wind',
    source: '', count: 1, perDamage: 0, totalDamage: 0, note: '',
    ...partial,
  }
}

/** DamagePoolRow['type'] 的全集：新增 type 时这里与 DAMAGE_ROW_CLASS 会同时红（Record 已由 TS 保证）。 */
const ALL_TYPES: DamagePoolRow['type'][] = [
  '直伤', '异放', '乱流', '耀变', '特殊虚耀', '灼烧', '感电', '侵蚀', '风化', '强击',
  '极性紊乱', '极性强击', '碎冰', '简6命附伤', '紊乱', '爱丽丝6命附伤', '畏缩 DOT', '掣电',
]

describe('虚实对账 · 计算器列（引擎行 → 现实 7 类）', () => {
  it('① 每个引擎 type 都落进 7 类之一', () => {
    expect(Object.keys(DAMAGE_ROW_CLASS).sort()).toEqual([...ALL_TYPES].sort())
    for (const type of ALL_TYPES) {
      expect(RECONCILE_CLASSES).toContain(DAMAGE_ROW_CLASS[type])
    }
  })

  it('② 同族归并：特殊虚耀→耀变、极性紊乱/掣电→紊乱、强击/碎冰→标准异常、6命附伤→直伤', () => {
    expect(DAMAGE_ROW_CLASS['特殊虚耀']).toBe('耀变')
    expect(DAMAGE_ROW_CLASS['极性紊乱']).toBe('紊乱')
    // 掣电走 damageKind=disorder 结算（吃紊乱暴击），不是标准异常
    expect(DAMAGE_ROW_CLASS['掣电']).toBe('紊乱')
    expect(DAMAGE_ROW_CLASS['强击']).toBe('标准异常')
    expect(DAMAGE_ROW_CLASS['碎冰']).toBe('标准异常')
    expect(DAMAGE_ROW_CLASS['简6命附伤']).toBe('直伤')
    expect(DAMAGE_ROW_CLASS['爱丽丝6命附伤']).toBe('直伤')
    // 畏缩本身没有 DoT（DOT_ELEMENTS 只含 fire/electric/ether）；'畏缩 DOT' 是爱丽丝的固定 DOT
    expect(DAMAGE_ROW_CLASS['畏缩 DOT']).toBe('标准异常')
  })

  it('③ 次数/总伤/均伤按类求和，合计 = 全部行之和', () => {
    const summary = summarizeReconcileRows([
      row({ type: '耀变', count: 45, totalDamage: 76_000_000 }),
      row({ type: '特殊虚耀', count: 3, totalDamage: 4_000_000 }),
      row({ type: '风化', count: 10, totalDamage: 27_000_000 }),
      row({ type: '直伤', count: 1500, totalDamage: 9_000_000 }),
      row({ type: '灼烧', count: 20, totalDamage: 1_000_000 }),
    ])
    expect(summary.classes.耀变).toEqual({ hits: 48, damage: 80_000_000, mean: 80_000_000 / 48 })
    expect(summary.classes.风化).toEqual({ hits: 10, damage: 27_000_000, mean: 2_700_000 })
    expect(summary.classes.标准异常).toEqual({ hits: 20, damage: 1_000_000, mean: 50_000 })
    expect(summary.classes.乱流).toEqual({ hits: 0, damage: 0, mean: null })
    expect(summary.total).toEqual({ hits: 1578, damage: 117_000_000, mean: 117_000_000 / 1578 })
    expect(summary.unmapped).toEqual([])
  })

  it('④ 没落类的 type 进 unmapped，不被静默吞掉（吞掉会让差额变成假误差）', () => {
    const bogus = row({ type: '未知族' as DamagePoolRow['type'], count: 2, totalDamage: 500 })
    const summary = summarizeReconcileRows([bogus, row({ type: '风化', count: 1, totalDamage: 100 })])
    expect(summary.unmapped).toEqual(['未知族'])
    expect(summary.total).toEqual({ hits: 1, damage: 100, mean: 100 })
  })

  it('⑤ DoT 行的 count 是跳数，单独点名，不冒充「次数」', () => {
    const summary = summarizeReconcileRows([
      row({ type: '灼烧', count: 20, totalDamage: 1_000 }),
      row({ type: '感电', count: 10, totalDamage: 500 }),
      row({ type: '风化', count: 3, totalDamage: 300 }),
    ])
    expect(new Set(summary.countIsNotHits)).toEqual(new Set(['灼烧', '感电']))
    expect(summary.countIsNotHits).not.toContain('风化')
    // 掣电的 count 是局内触发次数，不是跳数
    expect(summary.countIsNotHits).not.toContain('掣电')
  })
})