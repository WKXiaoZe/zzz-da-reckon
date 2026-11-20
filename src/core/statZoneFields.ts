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
  disorderStunVuln: 'stun',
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
  disorderDamageBonus: 'anomalyDmg.disorder',
  anomalyReleaseDmgBonus: 'anomalyDmg.release',
  turbulenceDamageBonus: 'anomalyDmg.turbulence',
  turbulenceResIgnore: 'anomalyDmg.turbulence',
  anomalyCritRate: 'anomalyCrit',
  anomalyCritDmg: 'anomalyCrit',
  assaultCritRate: 'anomalyCrit',
  assaultCritDmg: 'anomalyCrit',
  selfAssaultCritDmgBonus: 'anomalyCrit',
  disorderCritDmg: 'anomalyCrit',
  disorderBaseMultiplierBonus: 'anomalyBase',
  anomalyDurationBonusSeconds: 'anomalyDuration',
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
}

/**
 * 字段 → 乘区 id。
 *
 * 元素族与定向后缀按**后缀**归并（引擎里它们就是同一乘区的不同元素/招式版本）：
 *   fireDmg → 增伤；enemyFireResReduction → 通用减抗；enemyFireDefReduction → 通用减防；
 *   enemyFireStunResReduction → 失衡积累（资源）；electricAnomalyBuildUpEfficiency → 失衡积累（资源）。
 * 未命中返回 undefined —— 调用方与判据必须显式处理，**不许静默丢弃**。
 */
export function zoneOfStatField(stat: string): string | undefined {
  const base = stat.split('__')[0]
  const direct = FIELD_ZONE[base]
  if (direct) return direct
  // ⚠ 顺序即优先级：`enemyFireStunResReduction` / `...AnomalyResReduction` 也以 ResReduction 结尾，
  //   但它们是失衡抗性 / 积蓄抗性（资源链），必须**先**于通用减抗判断，否则会被错归成抗性乘区。
  if (/Dmg$/.test(base)) return 'dmgBonus'
  if (/SkillDmgBonus$/.test(base)) return 'dmgBonus'
  if (/StunResReduction$/.test(base)) return 'resource.stunBuild'
  if (/AnomalyResReduction$/.test(base)) return 'resource.stunBuild'
  if (/AnomalyBuildUpEfficiency$/.test(base)) return 'anomalyBuildUp.efficiency'
  if (/AnomalyResReduction$/.test(base)) return 'anomalyBuildUp.resist'
  if (/ResReduction$/.test(base)) return 'resistance.generic'
  if (/ResIgnoreDirect$/.test(base)) return 'resistance.directIgnore'
  if (/ResIgnoreAnomaly$/.test(base)) return 'resistance.anomaly'
  if (/DefReduction$/.test(base)) return 'defense.generic'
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
 * STAT_META 的**属性归类**（FormulaZone）→ 乘区兜底。
 *
 * 为什么需要：角色专属字段（蕾米异化度等）由机制层**运行期注册**，未注册时 zoneOfRoleField
 * 取不到 ⇒ 会掉进「未登记乘区」。STAT_META 里这些字段的 zone 是静态声明的，用它兜底可保证
 * 「无论模块是否加载，展示分区都稳定」；已注册的角色字段仍优先（zoneOfRoleField 在前）。
 */
const FORMULA_ZONE_TO_STAT_ZONE: Record<string, string> = {
  基础属性: 'base',
  暴击区: 'crit',
  增伤区: 'dmgBonus',
  '防御/穿透区': 'defense',
  贯穿力区: 'base',
  贯穿增伤区: 'penDmg',
  锐化增伤区: 'sharpDmg',
  最终伤害区: 'finalDmg',
  '抗性/易伤区': 'resistance.generic',
  失衡区: 'stun',
  异常积蓄区: 'anomalyBuildUp',
  异常伤害区: 'anomalyDmg',
  '能量/喧响区': 'resource.energy',
  其他: 'resource',
}

export function zoneOfMeta(stat: string): string | undefined {
  const meta = STAT_META.find(item => item.value === stat)
  if (!meta) return undefined
  return FORMULA_ZONE_TO_STAT_ZONE[meta.zone]
}

/** 最终入口：显式登记 → 元素族后缀 → 角色注册的公式角色 → STAT_META 归类；都不中 ⇒ undefined */
export function resolveZoneOfField(stat: string): string | undefined {
  return zoneOfStatField(stat) ?? zoneOfRoleField(stat) ?? zoneOfMeta(stat)
}
