/**
 * 属性乘区模型判据（2026-11-20，用户口径）。
 *
 * 用户原话：「抗性和易伤可是两个乘区。能量喧响严格来说不算伤害乘区……
 * 异常伤害这里其实可以分开很多区……还有总减防和异常减防这种从属的展示。」
 *
 * 本文件把这几条口径变成机器判据：
 *   ① 结构自洽：父区必须存在且同链，order 唯一，id 不重；
 *   ② 口径分离：抗性 ≠ 易伤（两个独立乘区），资源链的区一律不进伤害链；
 *   ③ 覆盖完整：伤害公式白名单里的每个字段都能落到一个区（防「面板有值但页面无处安放」）；
 *   ④ 反空洞：区表与映射都不能是空的，否则上面几条会在空数据上假绿。
 */
import { describe, expect, it } from 'vitest'
import { STAT_ZONES, statZoneOf, childZonesOf, zonePathOf, type StatChain, type StatZone } from '@/core/statZones'

/** 测试侧等价于「某链的区」——生产实现只在 buildZoneTree 内部用，故不导出 */
function zonesOfChain(chain: StatChain, rootsOnly = false): StatZone[] {
  return STAT_ZONES.filter(z => z.chain === chain && (!rootsOnly || !z.parent)).sort((a, b) => a.order - b.order)
}
import { resolveZoneOfField, zoneOfStatField } from '@/core/statZoneFields'
import { DAMAGE_FORMULA_FIELDS } from '@/core/damageFormulaFields'
import { STAT_META } from '@/utils/statMeta'

describe('属性乘区模型', () => {
  it('① 结构自洽：id 唯一、父区存在且同链、order 唯一', () => {
    const ids = STAT_ZONES.map(z => z.id)
    expect(new Set(ids).size).toBe(ids.length)
    const orders = STAT_ZONES.map(z => z.order)
    expect(new Set(orders).size).toBe(orders.length)
    for (const zone of STAT_ZONES) {
      if (!zone.parent) continue
      const parent = statZoneOf(zone.parent)
      expect(parent, `父区不存在：${zone.id} → ${zone.parent}`).toBeTruthy()
      expect(parent!.chain, `父子必须同链：${zone.id}`).toBe(zone.chain)
    }
  })

  it('② 抗性与易伤是两个独立乘区，不得合并', () => {
    const res = statZoneOf('resistance')!
    const vuln = statZoneOf('vulnerability')!
    expect(res).toBeTruthy()
    expect(vuln).toBeTruthy()
    expect(res.id).not.toBe(vuln.id)
    // 易伤不是抗性的子区，也不是其别名
    expect(vuln.parent ?? '').not.toBe('resistance')
    expect(res.effect).toEqual({ direct: true, anomaly: true })
  })

  it('② 资源不算伤害乘区：资源链上的区在直伤/异常都不生效', () => {
    const resource = zonesOfChain('resource')
    expect(resource.length).toBeGreaterThan(0)
    for (const zone of resource) {
      expect(zone.effect, `资源区 ${zone.id} 不得进伤害乘区`).toEqual({ direct: false, anomaly: false })
    }
    // 资源与直伤链必须分开成两棵树，不能挂在伤害区下面
    const directIds = new Set(zonesOfChain('direct').map(z => z.id))
    for (const zone of resource) expect(directIds.has(zone.id)).toBe(false)
  })

  it('② 减防/减抗的三通道是父子从属，且生效面正确', () => {
    expect(childZonesOf('defense').map(z => z.id).sort()).toEqual(
      ['defense.anomaly', 'defense.directIgnore', 'defense.generic'],
    )
    expect(childZonesOf('resistance').map(z => z.id).sort()).toEqual(
      ['resistance.anomaly', 'resistance.directIgnore', 'resistance.generic'],
    )
    // 通用 = 两边都吃；直伤无视 = 只有直伤；异常专属 = 只有异常
    expect(statZoneOf('defense.generic')!.effect).toEqual({ direct: true, anomaly: true })
    expect(statZoneOf('defense.directIgnore')!.effect).toEqual({ direct: true, anomaly: false })
    expect(statZoneOf('defense.anomaly')!.effect).toEqual({ direct: false, anomaly: true })
    expect(zonePathOf('defense.anomaly').map(z => z.id)).toEqual(['defense', 'defense.anomaly'])
  })

  it('② 异常父区与子类：风化/紊乱/异放/乱流都挂在异常增伤下', () => {
    const kids = childZonesOf('anomalyDmg').map(z => z.id)
    expect(kids).toContain('anomalyDmg.wind')
    expect(kids).toContain('anomalyDmg.disorder')
    expect(kids).toContain('anomalyDmg.release')
    expect(kids).toContain('anomalyDmg.turbulence')
    for (const id of kids) expect(statZoneOf(id)!.chain).toBe('anomaly')
  })

  it('③ 覆盖完整：伤害白名单里每个字段都能落到一个已登记的区', () => {
    const missing = DAMAGE_FORMULA_FIELDS
      .map(field => ({ stat: field.stat, zone: resolveZoneOfField(field.stat) }))
      .filter(item => !item.zone || !statZoneOf(item.zone!))
    expect(missing, '以下字段没有乘区归属（展示层无处安放）').toEqual([])
  })

  it('③ 字段映射指向的区必须存在，且元素族/通道族按后缀归并', () => {
    for (const stat of ['atk', 'fireDmg', 'enemyFireResReduction', 'enemyFireResIgnoreDirect',
      'enemyFireDefReduction', 'enemyFireStunResReduction', 'electricAnomalyBuildUpEfficiency']) {
      const zone = zoneOfStatField(stat)
      expect(zone, `未映射：${stat}`).toBeTruthy()
      expect(statZoneOf(zone!), `映射到不存在的区：${stat} → ${zone}`).toBeTruthy()
    }
    expect(zoneOfStatField('fireDmg')).toBe('dmgBonus')
    expect(zoneOfStatField('enemyFireResReduction')).toBe('resistance.generic')
    expect(zoneOfStatField('enemyFireResIgnoreDirect')).toBe('resistance.directIgnore')
    expect(zoneOfStatField('enemyFireDefReduction')).toBe('defense.generic')
    // 失衡抗性属于资源（只影响失衡次数）；**积蓄效率属于异常链**（直接决定触发次数→异常伤害）
    expect(zoneOfStatField('enemyFireStunResReduction')).toBe('resource.stunBuild')
    expect(zoneOfStatField('electricAnomalyBuildUpEfficiency')).toBe('anomalyBuildUp.efficiency')
  })

  it('④ 反空洞：三条链都有区，且直伤/异常各有独立乘区', () => {
    for (const chain of ['direct', 'anomaly', 'resource'] as StatChain[]) {
      expect(zonesOfChain(chain).length, `${chain} 链为空`).toBeGreaterThan(0)
    }
    const direct = zonesOfChain('direct').map(z => z.id)
    const anomaly = zonesOfChain('anomaly').map(z => z.id)
    expect(direct).toContain('vulnerability')
    expect(anomaly).toContain('anomalyCrit')
    // 两条链的区不得互相复用同一个 id
    expect(direct.filter(id => anomaly.includes(id))).toEqual([])
  })

  /**
   * 2026-10-21 用户口径：「积蓄是积蓄乘区，相当于直接独立影响你的异常伤害」。
   * 2026-11-20 用户再次强调分区层级——积蓄**不是资源**（资源只影响循环）。
   * 这条抓的是我自己第一版把积蓄误归「失衡积累（资源）」的真实缺陷。
   */
  it('② 积蓄是异常链独立乘区，不得归进资源', () => {
    for (const stat of ['anomalyMastery', 'anomalyBuildUpEfficiency', 'enemyAnomalyResReduction', 'electricAnomalyBuildUpEfficiency']) {
      const zoneId = zoneOfStatField(stat)
      expect(zoneId, `未映射：${stat}`).toBeTruthy()
      const zone = statZoneOf(zoneId!)
      expect(zone, `映射到不存在的区：${stat} → ${zoneId}`).toBeTruthy()
      expect(zone!.chain, `${stat} 属于异常链，不得归为资源`).toBe('anomaly')
      expect(zone!.effect, `${stat} 必须对异常生效`).toEqual({ direct: false, anomaly: true })
    }
    // 父子从属：三个输入都挂在「异常积蓄」父区下
    expect(zonePathOf(zoneOfStatField('anomalyMastery')!)[0].id).toBe('anomalyBuildUp')
    expect(zonePathOf(zoneOfStatField('anomalyBuildUpEfficiency')!)[0].id).toBe('anomalyBuildUp')
    expect(zonePathOf(zoneOfStatField('enemyAnomalyResReduction')!)[0].id).toBe('anomalyBuildUp')
  })

  it('② 资源链只留真正只影响循环的量（能量/闪能/喧响/失衡积累）', () => {
    for (const stat of ['energyRegen', 'flashEnergyRegen', 'decibelGainEfficiency', 'impact', 'stunBuildUpBonus']) {
      const zone = statZoneOf(zoneOfStatField(stat)!)
      expect(zone!.chain, `${stat} 应属于资源`).toBe('resource')
    }
  })

  /**
   * 2026-11-20 自查抓到两件事：
   *   ① skillDmgBonus（招式类型增伤）漏登记 ⇒ 掉进「未登记乘区」（真缺陷，已补）；
   *   ② 我第一版判据测的是**中间层** `zoneOfStatField`，绕过了 `zoneOfMeta` 兜底 ⇒
   *      把 21 个本已正确归属的字段（局外/局内词条、蕾米专属等）误报成缺口。
   *      **判据必须测最终入口**，否则量到的不是用户看到的。
   *
   * 本判据同时是「加字段不用改映射表」的证明：新字段只要在 STAT_META 登记（既有硬性要求），
   * 就能经 前缀剥离 / 元素族后缀 / 角色注册 / STAT_META 归类 四层自动落位。
   */
  it('③ STAT_META 全部字段都能经最终入口落到已登记的乘区（不许漏、不许绕过兜底层）', () => {
    const missing = STAT_META
      .map(meta => meta.value)
      .filter(stat => !stat.startsWith('__'))
      .map(stat => ({ stat, zone: resolveZoneOfField(stat) }))
      .filter(item => !item.zone || !statZoneOf(item.zone))
    expect(missing.map(item => item.stat), '以下属性无法落到已登记的乘区').toEqual([])
  })

  it('③ 反空洞：上面的覆盖判据必须真的在测最终入口（不是测某个中间层）', () => {
    // 取一个只能由兜底层解析的字段：局外相位词条（无显式登记、无元素后缀）
    expect(zoneOfStatField('outOfCombatAtkPct'), '该字段不应有显式登记，否则本判据失去判别力').toBeUndefined()
    expect(resolveZoneOfField('outOfCombatAtkPct'), '必须能经兜底解析').toBe('base')
  })
})
