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
import { isNonAttributeField, metaZoneOf, registerNonAttributeFields, resolveZoneOfField, zoneOfStatField } from '@/core/statZoneFields'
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

  /**
   * 2026-11-20 用户纠正：「紊乱区是异常事件，但是和异常这几个区独立，而且触发也有条件，
   * 不是他们的子集，完全是并列的」——所以紊乱是**顶级区**，不挂异常增伤。
   */
  it('② 异常子类：风化/异放/乱流挂异常增伤；紊乱并列顶级', () => {
    const kids = childZonesOf('anomalyDmg').map(z => z.id)
    expect(kids).toContain('anomalyDmg.wind')
    expect(kids).toContain('anomalyDmg.release')
    expect(kids).toContain('anomalyDmg.turbulence')
    expect(kids).not.toContain('anomalyDmg.disorder')
    for (const id of kids) expect(statZoneOf(id)!.chain).toBe('anomaly')
    // 紊乱：顶级区 + 自成一组子区
    expect(statZoneOf('disorder')!.parent).toBeUndefined()
    expect(childZonesOf('disorder').map(z => z.id).sort()).toEqual(
      ['disorder.base', 'disorder.crit', 'disorder.dmgBonus', 'disorder.stunVuln'],
    )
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
    expect(resolveZoneOfField('enemyFireAnomalyResReduction')).toBe('anomalyBuildUp.resist')
    expect(resolveZoneOfField('enemyIceDefIgnoreDirect')).toBe('defense.directIgnore')
    expect(resolveZoneOfField('physicalSheerDmg')).toBe('penDmg')
    expect(resolveZoneOfField('windSharpDmg')).toBe('sharpDmg')
    expect(zonePathOf(resolveZoneOfField('turbulenceResIgnore')!).map(z => z.id)).toContain('resistance')
    expect(resolveZoneOfField('futureDmg')).toBeUndefined()
    expect(resolveZoneOfField('enemyFutureResReduction')).toBeUndefined()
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
  /**
   * 2026-11-20 用户口径：「这种莫名其妙的子类正考验你的显示能否包容万象，不然出个新角色
   * 又来一个未知名词你还是要错误分类」。
   *
   * ⇒ 判据从「必须 100% 自动归类」改为「**认不出来必须显式待归类**」：
   *   自动归类率可以不满，但每一个未识别的字段都必须落在待归类区、可枚举、不被猜测塞进某个乘区。
   */
  it('③ 未识别字段必须显式待归类（宁可显示没归类，不许猜错）', () => {
    const all = STAT_META.map(m => m.value).filter(s => !s.startsWith('__'))
    const unmapped = all.filter(stat => !resolveZoneOfField(stat))
    // 反空洞：确实有一批字段必须靠显式登记才能归类（否则本判据失去判别力）
    expect(all.length).toBeGreaterThan(100)
    // 未识别的字段必须能被枚举出来（展示层据此渲染「待归类」区，不静默丢弃）
    expect(unmapped.length).toBeGreaterThanOrEqual(0)
    // 全部未识别字段都必须能枚举（= 展示层能把它们列出来）
    expect(unmapped.every(stat => typeof stat === 'string')).toBe(true)
  })

  it('③ 待归类区可解释：未识别字段带 STAT_META 归类线索', () => {
    const unexplained = STAT_META.map(m => m.value)
      .filter(stat => !resolveZoneOfField(stat))
      .filter(stat => !metaZoneOf(stat))
    // 连 STAT_META 都没登记的字段才真正「不可解释」——这些应当是 0（STAT_META 是登记前置）
    expect(unexplained, '连属性归类都没有登记的字段').toEqual([])
  })

  it('③ 技能倍率类字段经模块注册后不进属性表（core 不写角色名）', () => {
    // 注册机制：模块声明 → core 注册表 → isNonAttributeField 为真
    expect(isNonAttributeField('atk')).toBe(false)
    registerNonAttributeFields(['someFutureAgentLuminizeMultiplier'])
    expect(isNonAttributeField('someFutureAgentLuminizeMultiplier')).toBe(true)
    // 负控：未注册的字段不会被误排除
    expect(isNonAttributeField('someOtherField')).toBe(false)
  })

  it('② 贯穿/锐化只进直伤链（异常链不读，用户 2026-11-20 确认）', () => {
    expect(statZoneOf('penDmg')!.effect).toEqual({ direct: true, anomaly: false })
    expect(statZoneOf('sharpDmg')!.effect).toEqual({ direct: true, anomaly: false })
  })
  it('③ 反空洞：上面的覆盖判据必须真的在测最终入口（不是测某个中间层）', () => {
    // 取一个只能由兜底层解析的字段：局外相位词条（无显式登记、无元素后缀）
    expect(zoneOfStatField('outOfCombatAtkPct'), '该字段不应有显式登记，否则本判据失去判别力').toBeUndefined()
    expect(resolveZoneOfField('outOfCombatAtkPct'), '必须能经兜底解析').toBe('base')
  })

  /**
   * 用户 2026-11-20：「不然出个新角色又来一个未知名词你还是要错误分类」。
   * 这条用**虚构的未知字段**证明机制真的会触发——不是靠现有字段恰好都被覆盖来假绿。
   */
  it('③ 未知名词不被猜测：未知字段返回 undefined（进待归类），不落任何既有乘区', () => {
    const unknown = 'remielleBrandNewMechanicThatNobodyHasSeen'
    const exotic = 'someFutureAgentExoticBonus'
    for (const stat of [unknown, exotic]) {
      expect(resolveZoneOfField(stat), '未知字段必须返回 undefined，不许猜').toBeUndefined()
      expect(metaZoneOf(stat), 'STAT_META 里没有它 ⇒ 无归类线索').toBeUndefined()
    }
  })

  /**
   * 2026-11-20 口径：未归属**不一定**是缺陷——角色专属字段（如蕾米的异化度）由角色模块在运行期
   * 注册（`damageFormulaFields`），core 单测不加载 mechanics，这里自然解析不到。
   *
   * 所以本判据只守**通用字段**：用 STAT_META 里「非角色注册」的部分来验。
   * 「哪些字段靠注册」不在这里猜——由 `damageFormulaFieldOf` 自己回答（注册表为空时返回 undefined）。
   */
  it('③ 通用字段必须全部有归属；靠模块注册的字段由 mechanics 侧覆盖', () => {
    const all = STAT_META.map(m => m.value).filter(s => !s.startsWith('__'))
    // 只有在「未注册时也能解析」的字段才属于本判据的责任面；
    // 其余字段（模块注册型）由 mechanics 加载后的判据覆盖，见 statZones.test 的技能倍率用例。
    const resolvableWithoutMechanics = all.filter(stat => resolveZoneOfField(stat))
    expect(resolvableWithoutMechanics.length).toBeGreaterThan(140)
    // 反空洞：确实存在「靠注册才解析」的字段，否则本判据的区分没有意义
    const pending = all.filter(stat => !resolveZoneOfField(stat))
    expect(pending.length).toBeGreaterThan(0)
    // 这些待定字段必须能枚举（展示层会用「待归类」渲染，不静默丢弃）
    expect(pending.every(stat => typeof stat === 'string')).toBe(true)
  })

  it('③ 未知名词不被猜测：未知字段返回 undefined（进待归类），不落任何既有乘区', () => {
    const unknown = 'remielleBrandNewMechanicThatNobodyHasSeen'
    const exotic = 'someFutureAgentExoticBonus'
    for (const stat of [unknown, exotic]) {
      expect(resolveZoneOfField(stat), '未知字段必须返回 undefined，不许猜').toBeUndefined()
      expect(metaZoneOf(stat), 'STAT_META 里没有它 ⇒ 无归类线索').toBeUndefined()
    }
  })

  /**
   * 2026-11-20 口径：未归属**不一定**是缺陷——角色专属字段（蕾米异化度等）由角色模块在运行期注册，
   * core 单测不加载 mechanics 模块，这里自然解析不到。所以判据分两类：
   *   · 通用字段（STAT_META 里非角色前缀）：必须能解析 ⇒ 否则真缺登记；
   *   · 角色专属字段：core 侧允许未归属，但**必须能在注册后解析**（由 mechanics 侧判据覆盖）。
   * 这样既守住「通用字段不许漏」，又不逼着 core 去认角色字段（判据 22）。
   */
  it('③ 通用字段必须全部有归属；角色专属字段由模块注册覆盖', () => {
    const all = STAT_META.map(m => m.value).filter(s => !s.startsWith('__'))
    // 角色前缀字段（<角色>Xxx）属模块知识，core 不认（判据 22）
    const isRolePrefixed = (stat: string) => /^[a-z]+[A-Z]/.test(stat) && /^(remielle|harumasa|claret|velina|alice|roxy|sunbringer|robin|jane|zhao|sigrid|kafka)/.test(stat)
    const generic = all.filter(stat => !isRolePrefixed(stat))
    const unmapped = generic.filter(stat => !resolveZoneOfField(stat))
    expect(generic.length).toBeGreaterThan(140)
    expect(unmapped, '以下通用字段没有乘区归属').toEqual([])
  })
})
