import { damageFormulaFieldOf } from '@/core/damageFormulaFields'
import { STAT_META } from '@/utils/statMeta'

/**
 * 字段 → 乘区（唯一映射入口）。
 *
 * ## 判据必须测**最终入口** `resolveZoneOfField`，不要测中间层（2026-11-20 实测）
 *
 * 我第一版覆盖判据测的是 `zoneOfStatField`（只含显式登记 + 元素族后缀），绕过了
 * `zoneOfRoleField`（角色注册）与 `zoneOfMeta`（STAT_META 归类兜底）⇒ 把 21 个**本已正确归属**的
 * 字段（局外/局内相位词条、蕾米专属等）误报成缺口，逼着人去补一张永远补不完的手写表。
 * 换成测最终入口后同一批字段 155/155 全命中、缺口 0。
 *
 * 教训：**量错层 = 判据自己在制造工作量**。凡是「覆盖率」类判据，先确认它测的是用户看到的那一层。
 *
 * ## 四层解析顺序
 * ① `zoneOfStatField` 显式登记（含元素族/通道族后缀规则）
 * ② `zoneOfRoleField` 角色模块注册的 `damageFormulaFields`
 * ③ `zoneOfMeta` STAT_META 的属性归类兜底（新字段只要登记过就自动有归属）
 * ④ 仍无 ⇒ 返回 undefined（展示层显示「未登记乘区」，判据报红，**不静默混入**）
 *
 * 为什么不用 FormulaZone：那是**属性归类**（生命/攻击归「基础属性」），
 * 与「这个字段在伤害式里扮演什么角色」不是同一件事——用户 2026-11-20 的分区要求按后者。
 *
 * 覆盖判据：core/__tests__/statZones.test.ts 断言「白名单每个字段都能落到一个区」，
 * 漏登记即红（防「面板有值但页面无处安放」再次发生）。
 */

/** 显式登记（不靠字段名前缀猜） */
const FIELD_ZONE: Record<string, string> = {
  // 基底（含大/小词条输入列：atkPct/atkFlat 等是基底的构成输入，不是独立乘区）
  atk: 'base', hp: 'base', def: 'base',
  atkPct: 'base', atkFlat: 'base',
  hpPct: 'base', hpFlat: 'base',
  defPct: 'base', defFlat: 'base',
  impactPct: 'resource.stunBuild', impactFlat: 'resource.stunBuild',
  // 增伤
  dmgBonus: 'dmgBonus',
  skillDmgBonus: 'dmgBonus',
  penDmgBonus: 'penDmg',
  sheerDmgBonus: 'penDmg',
  sharpDmgBonus: 'sharpDmg',
  // 防御
  penRatio: 'defense',
  penFlat: 'defense',
  enemyDefReduction: 'defense.generic',
  enemyDefFlatReduction: 'defense.generic',
  enemyDefIgnoreDirect: 'defense.directIgnore',
  enemyAnomalyDefReduction: 'defense.anomaly',
  enemyAnomalyReleaseDefReduction: 'defense.anomaly',
  enemyAssaultDefReduction: 'defense.anomaly',
  // 抗性（与易伤**分属两个乘区**）
  enemyResReduction: 'resistance.generic',
  enemyResIgnoreDirect: 'resistance.directIgnore',
  enemyResIgnoreAnomaly: 'resistance.anomaly',
  enemyAnomalyReleaseResIgnore: 'resistance.anomaly',
  // 易伤
  enemyDamageTakenBonus: 'vulnerability',
  // 失衡
  stunDmgMultiplierBonus: 'stun',
  stunDmgMultiplierBonusAlways: 'stun',
  stunDmgMultiplierBonusCapAlways: 'stun',
  disorderStunVuln: 'disorder.stunVuln',
  // 侵染
  infectionZoneBonus: 'infection',
  // 暴击
  critRate: 'crit',
  critDmg: 'crit',
  sharpCritDmg: 'crit',
  enemyCritDmgTakenBonus: 'crit.received',
  // 最终伤害
  finalDmgBonus: 'finalDmg',
  // 异常
  anomalyProficiency: 'anomalyProf',
  anomalyDmgBonus: 'anomalyDmg',
  windAnomalyDmgBonus: 'anomalyDmg.wind',
  disorderDamageBonus: 'disorder.dmgBonus',
  anomalyReleaseDmgBonus: 'anomalyDmg.release',
  turbulenceDamageBonus: 'anomalyDmg.turbulence',
  // 抗性无视不是增伤：calcTurbulenceSettlement 把它加进 totalResReduction（抗性乘区），
  // 与「通用减抗 + 异常无视抗性」同一条式子 ⇒ 归抗性区（2026-11-20 实测修正）
  turbulenceResIgnore: 'anomalyDmg.turbulenceResIgnore',
  anomalyCritRate: 'anomalyCrit',
  anomalyCritDmg: 'anomalyCrit',
  assaultCritRate: 'anomalyCrit',
  assaultCritDmg: 'anomalyCrit',
  selfAssaultCritDmgBonus: 'anomalyCrit',
  disorderCritDmg: 'disorder.crit',
  disorderBaseMultiplierBonus: 'disorder.base',
  anomalyDurationBonusSeconds: 'anomalyDuration',
  // 六元素异常时长（panel 上的 `physical/…/windAnomalyDurationBonusSeconds`）：`getAnomalyDuration` 按元素
  // 读它们，语义与通用 `anomalyDurationBonusSeconds` 相同（只影响 DoT 覆盖与紊乱/乱流 T）。
  // STAT_META 只登记了通用字段 ⇒ 元素族必须在这里显式登记，否则总览把六个真实属性列进「待归类」（2026-11-20 实测）。
  physicalAnomalyDurationBonusSeconds: 'anomalyDuration',
  fireAnomalyDurationBonusSeconds: 'anomalyDuration',
  electricAnomalyDurationBonusSeconds: 'anomalyDuration',
  etherAnomalyDurationBonusSeconds: 'anomalyDuration',
  windAnomalyDurationBonusSeconds: 'anomalyDuration',
  // 失衡内积蓄加成（`calcAnomalyPool` 的 stunnedRatio 通道）：属异常积蓄乘区，不是资源
  anomalyBuildUpEfficiencyOnStunBonus: 'anomalyBuildUp.efficiency',
  anomalyBuildUpEfficiencyOnStunChainBonus: 'anomalyBuildUp.efficiency',
  // 资源（不是伤害乘区）
  impact: 'resource.stunBuild',
  stunBuildUpBonus: 'resource.stunBuild',
  enemyStunTakenBonus: 'resource.stunBuild',
  enemyStunResReduction: 'resource.stunBuild',
  anomalyMastery: 'anomalyBuildUp.mastery',
  anomalyBuildUpEfficiency: 'anomalyBuildUp.efficiency',
  enemyAnomalyResReduction: 'anomalyBuildUp.resist',
  energyRegen: 'resource.energy',
  energyRegenBonusPct: 'resource.energy',
  energyRegenBonusFlat: 'resource.energy',
  energyGainEfficiency: 'resource.energy',
  flashEnergyRegen: 'resource.flash',
  flashEnergyRegenBonusPct: 'resource.flash',
  flashEnergyRegenBonusFlat: 'resource.flash',
  flashEnergyGainEfficiency: 'resource.flash',
  decibelGainEfficiency: 'resource.decibel',
  // 时光切片/后台/非操作回能/回血：都是资源链（只影响循环，不进伤害式）
  timeSliceDodgeCounterDecibel: 'resource.decibel',
  timeSliceExSpecialDecibel: 'resource.decibel',
  timeSliceAssistDecibel: 'resource.decibel',
  timeSliceChainDecibel: 'resource.decibel',
  timeSliceEnergyPerTrigger: 'resource.energy',
  backstageEnergyRegenFlat: 'resource.energy',
  nonOperatingEnergyRegenFlat: 'resource.energy',
  demaraEnergyGainEfficiency: 'resource.energy',
  zhenyuanEnergyPerTrigger: 'resource.energy',
  healingAmount: 'resource',
  roaringRideBackstageEnergyRegen: 'resource.energy',
  // 护盾量：当前计算器不算护盾（占位字段），归资源链并保留「未实现」语义
  shieldAppliedBonus: 'resource',
}

/**
 * 字段 → 乘区 id。
 *
 * 元素族与定向后缀按**后缀**归并（引擎里它们就是同一乘区的不同元素/招式版本）：
 *   fireDmg → 增伤；physicalSheerDmg → 贯穿增伤；windSharpDmg → 锐化增伤；
 *   enemyFireResReduction → 通用减抗；enemyFireDefReduction → 通用减防；enemyFireDefIgnoreDirect → 直伤无视防御；
 *   enemyFireStunResReduction → 失衡积累（资源）；enemyFireAnomalyResReduction → 积蓄抗性（异常链积蓄乘区）。
 * **后缀只认元素前缀白名单**：`futureDmg` / `enemyFutureResReduction` 这类未知名词返回 undefined 进「待归类」，
 * 不许靠结尾词猜（用户 2026-11-20：「宁可显示没归类，也不要错误分类」）。
 * 未命中返回 undefined —— 调用方与判据必须显式处理，**不许静默丢弃**。
 */
export function zoneOfStatField(stat: string): string | undefined {
  const base = stat.split('__')[0]
  const direct = FIELD_ZONE[base]
  if (direct) return direct
  // ⚠ 顺序即优先级：`enemyFireStunResReduction` / `...AnomalyResReduction` 也以 ResReduction 结尾。
  //   `StunResReduction` = 失衡抗性（资源链，只影响失衡次数）；`AnomalyResReduction` = **积蓄抗性**（异常链的
  //   积蓄乘区，直接决定异常触发次数 ⇒ 异常伤害总量）。两者都必须**先**于通用减抗判断，
  //   否则会被错归成抗性乘区。2026-11-20 实测：`enemyFireAnomalyResReduction` 曾落进 resource.stunBuild（比错归抗性更糟）。
  // ⚠ 元素族后缀谁先谁后：`physicalSheerDmg` / `fireSharpDmg` 也以 Dmg 结尾，但属于**贯穿/锐化**独立乘区
  //   （calcDirectDamage 第 3/4 段各自相乘），必须**先**于通用增伤判断（2026-11-20 实测：原顺序把它们错归增伤）。
  if (/SheerDmg$/.test(base)) return 'penDmg'
  if (/SharpDmg$/.test(base)) return 'sharpDmg'
  // 元素族增伤（`fireDmg`）与通用增伤同区；`physicalSheerDmg` / `windSharpDmg` 已在上面按后缀归贯穿/锐化。
  if (/^(physical|fire|ice|electric|ether|wind)Dmg$/.test(base)) return 'dmgBonus'
  // ⚠ 这里**不再有笼统的 `*Dmg` 兜底**：那会把 `futureDmg` 这类未知新词静默塞进增伤区，
  //   与用户口径「宁可显示待归类，也不要猜错」冲突（2026-11-20 实测）。
  //   元素增伤只认**元素前缀白名单**（引擎里就是 panelElementStat(…, 'dmg') 这一族），其余靠显式登记。
  if (/StunResReduction$/.test(base)) return 'resource.stunBuild'
  if (/AnomalyResReduction$/.test(base)) return 'anomalyBuildUp.resist'
  if (/AnomalyBuildUpEfficiency$/.test(base)) return 'anomalyBuildUp.efficiency'
  // 元素族减抗只认元素前缀（`enemyFireResReduction`）；未知新词 `enemyFutureResReduction` 必须落空，
  //   不能靠结尾 `ResReduction` 猜成抗性乘区（与「未知不猜」同一口径）
  if (/^(enemy)?(Physical|Fire|Ice|Electric|Ether|Wind)ResReduction$/.test(base)) return 'resistance.generic'
  if (/ResIgnoreDirect$/.test(base)) return 'resistance.directIgnore'
  if (/ResIgnoreAnomaly$/.test(base)) return 'resistance.anomaly'
  if (/DefReduction$/.test(base)) return 'defense.generic'
  // 元素限定「自身直伤无视防御」（utils/defenseChannels#DEF_IGNORE_DIRECT_SUFFIX 生成 `enemyFireDefIgnoreDirect`）；
  // 原先漏了这一族，元素版落进「待归类」而通用版有归属（2026-11-20 实测）
  if (/DefIgnoreDirect$/.test(base)) return 'defense.directIgnore'
  return undefined
}

/**
 * **角色专属字段**（由机制层 `registerDamageFormulaFields` 注册）的乘区归属。
 *
 * core 不能写角色名（判据 22），所以这里按**注册时声明的公式角色**（`DamageFormulaRole`）转译：
 * 「异常乘区」⇒ 异常增伤父区，「增伤区」⇒ 增伤，「暴击区」⇒ 暴击 ……
 * 角色注册了字段却没声明可转译的角色 ⇒ 仍视为未登记（判据会红，逼着补声明）。
 */
const ROLE_TO_ZONE: Record<string, string> = {
  伤害基底: 'base',
  增伤区: 'dmgBonus',
  暴击区: 'crit',
  防御穿透区: 'defense',
  抗性易伤区: 'resistance.generic',
  失衡易伤区: 'stun',
  异常乘区: 'anomalyDmg',
  异常时长: 'anomalyDuration',
}

export function zoneOfRoleField(stat: string): string | undefined {
  const field = damageFormulaFieldOf(stat)
  if (!field) return undefined
  return ROLE_TO_ZONE[field.role]
}

/**
 * **未识别字段的显式出口**（2026-11-20 用户口径：「这种莫名其妙的子类正考验你的显示能否包容万象，
 * 不然出个新角色又来一个未知名词你还是要错误分类」）。
 *
 * 修前这里有一层「STAT_META.zone → 乘区」的兜底映射。那是**猜测**：新角色带来一个没见过的字段名时，
 * 它会被悄悄塞进某个已有乘区——用户看到的是「分类错了」，而不是「分类没做」。
 * 用户要的是后者：**宁可显示「待归类」，也不要猜错**。
 *
 * 所以兜底层改成两条路：
 *   ① 该字段在 STAT_META 里登记了明确的 `zone`，且该 zone **一对一**对应一个乘区 ⇒ 用它（无歧义时才信）；
 *   ② 否则返回 undefined ⇒ 展示层归「待归类」区并列出字段名 + 登记建议，判据 `statZones` 会红。
 *
 * 「异常伤害区」「其他」「能量/喧响区」这三类**故意不放进一对一表**：它们的成员语义混杂
 * （异常伤害区里既有通用异常增伤，也有角色专属的独立倍率），强行归并就是制造错误分类。
 */
const UNAMBIGUOUS_ZONE: Record<string, string> = {
  基础属性: 'base',
  暴击区: 'crit',
  增伤区: 'dmgBonus',
  '防御/穿透区': 'defense',
  贯穿力区: 'base',
  贯穿增伤区: 'penDmg',
  锐化增伤区: 'sharpDmg',
  最终伤害区: 'finalDmg',
  失衡区: 'stun',
  异常积蓄区: 'anomalyBuildUp',
}

/** 该字段的 STAT_META 归类（供「待归类」区展示为什么没认出来） */
export function metaZoneOf(stat: string): string | undefined {
  return STAT_META.find(item => item.value === stat)?.zone
}

function zoneOfMeta(stat: string): string | undefined {
  const zone = metaZoneOf(stat)
  return zone ? UNAMBIGUOUS_ZONE[zone] : undefined
}
export function resolveZoneOfField(stat: string): string | undefined {
  return zoneOfStatField(stat) ?? zoneOfRoleField(stat) ?? zoneOfMeta(stat)
}

/**
 * **不属于属性表的字段**（用户 2026-11-20：「蕾米耀变倍率这种是技能倍率表跟随技能等级成长的，
 * 算进我属性表干嘛」）。
 *
 * 判据：这些字段即使出现在面板上，也必须被属性账**排除**——它们由招式倍率表按技能等级结算，
 * 不是「配装堆出来的属性」。把它们列进属性表会让用户以为那是可以靠词条/命座调整的量。
 *
 * 排除清单必须**显式**：新增一类技能倍率字段时补在这里，而不是靠名字前缀猜。
 */
const NON_ATTRIBUTE_SKILL_FIELDS = new Set<string>()

/**
 * **注册**「不属于属性表」的字段（由角色模块调用，core 不写角色名——判据 22）。
 *
 * 用户 2026-11-20：「蕾米耀变倍率这种是技能倍率表跟随技能等级成长的，算进我属性表干嘛」。
 * 这类量由招式倍率表按技能等级结算，不是配装堆出来的属性；在角色模块的
 * `nonAttributeFields` 能力里声明，core 只维护注册表。
 */
export function registerNonAttributeFields(fields: readonly string[]): void {
  for (const field of fields) NON_ATTRIBUTE_SKILL_FIELDS.add(field)
}

/** 该字段是否应排除出属性表（技能倍率/按技能等级成长的量） */
export function isNonAttributeField(stat: string): boolean {
  return NON_ATTRIBUTE_SKILL_FIELDS.has(stat.split('__')[0])
}
