/**
 * **属性乘区模型**（2026-11-20，用户口径重建）。
 *
 * ## 为什么需要这一层
 *
 * 用户原话：
 * > 「抗性和易伤可是两个乘区。能量喧响严格来说不算伤害乘区，只是自己的资源回复属性，
 * >   达不到并列的等级。异常伤害这里其实可以分开很多区，暴击，异常减防，还有子类和父类的关系，
 * >   比如异常伤害和风化伤害，异放伤害。还有总减防和异常减防这种从属的展示。」
 * > 「这个 tab 是为了让用户清楚自己的配装到什么程度了。」
 *
 * 修前只有 FormulaZone（属性归类，14 个平铺区）与 DamageFormulaRole（公式角色，8 类）两套口径，
 * 且**能量/喧响与伤害乘区并列**、**抗性/易伤挤在同一区**、**异常父区与子类平铺**——
 * 展示层因此无法表达「谁属于谁、谁和谁相乘、谁只对直伤生效」。
 *
 * ## 本文件的口径（与引擎逐行对应）
 *
 * - **链**（StatChain）：direct 直伤 / anomaly 异常 / resource 资源（**不是伤害乘区**）。
 *   依据：core/damage.ts#calcDirectDamage 与 #calcAnomalyDamage 两条乘区链互不复用；
 *   能量经 core/resource/resourceIncome.ts 结算，**完全不进伤害式**。
 * - **父区 / 子区**（parent）：父子是**加算归属**，不是相乘。
 *   例：异常增伤是父区，风化/异放/乱流是其子区，引擎里 anomalyDmgBonus + windAnomalyDmgBonus 直接相加。
 *   ⚠ 紊乱**不是**子区 —— 它是与普通异常并列的独立异常事件（用户 2026-11-20「完全是并列的」），
 *     自带 disorder.{dmgBonus,base,crit,stunVuln} 四个子区，disorder.dmgBonus 替代而非叠加异常增伤。
 * - **减防/减抗的三通道**：通用（怪物身上）直伤+异常都吃；直伤无视只进直伤链；
 *   异常专属/异放专属只进异常链。依据 core/defenseChannels.ts / core/resistanceChannels.ts
 *   头注释（用户 2026-11-09 三次裁决）——所以展示上必须是**父子从属**，不能并排当同级。
 *
 * ## 判据
 * src/core/__tests__/statZones.test.ts：每个区必须声明链与父区、父区必须存在且同链、
 * 白名单里每个伤害字段都必须能落到某个区（防「面板有值但页面无处安放」）。
 */

/** 乘区所属结算链 */
export type StatChain = 'direct' | 'anomaly' | 'resource'

/** 该区在直伤链 / 异常链是否生效 */
export interface ChainEffect {
  direct: boolean
  anomaly: boolean
}

export interface StatZone {
  id: string
  label: string
  chain: StatChain
  /** 父区 id：父子 = **加算归属**（子项并入父区再乘），不是相乘 */
  parent?: string
  /** 直伤 / 异常是否读取本区（资源链一律 false） */
  effect: ChainEffect
  /** 一句话口径（展示层 tooltip） */
  note: string
  /** 展示顺序（同层内） */
  order: number
}

const D = { direct: true, anomaly: false } as const
const A = { direct: false, anomaly: true } as const
const B = { direct: true, anomaly: true } as const
const N = { direct: false, anomaly: false } as const

/**
 * 乘区表。**顺序 = 引擎结算顺序**（直伤链见 damage.ts#calcDirectDamage 的 breakdown 段号）。
 *
 * ⚠ 新增乘区：先在这里登记「链 / 父区 / 生效面」，再改引擎——否则展示层无处安放。
 */
export const STAT_ZONES: StatZone[] = [
  // ── 伤害基底 ──
  { id: 'base', label: '伤害基底', chain: 'direct', effect: B, order: 10, note: 'atk / hp / def 作为伤害基底；命破贯穿力另算' },

  // ── 直伤链乘区（按引擎结算顺序）──
  { id: 'dmgBonus', label: '增伤', chain: 'direct', effect: B, order: 20, note: '通用增伤 + 元素增伤 + 招式增伤加算后成一个乘区' },
  // 贯穿/锐化：**只进直伤链**（用户 2026-11-20 确认「肯定不吃啊，计算核心也不能算」）。
  // 引擎证据：calcAnomalyDamage 全文不读 penDmgBonus / sharpDmgBonus，只有 calcDirectDamage 读（按 profile 门控）。
  { id: 'penDmg', label: '贯穿增伤', chain: 'direct', effect: D, order: 30, note: '命破独立乘区：1 + 贯穿增伤；**异常链不读**' },
  { id: 'sharpDmg', label: '锐化增伤', chain: 'direct', effect: D, order: 40, note: '锋御独立乘区：1 + 锐化增伤；**异常链不读**' },
  { id: 'defense', label: '防御', chain: 'direct', effect: B, order: 50, note: '有效防御 → 防御乘区；含穿透率/穿透值' },
  { id: 'defense.generic', label: '通用减防（怪物身上）', chain: 'direct', parent: 'defense', effect: B, order: 51, note: '降低怪物身上的防御：直伤与异常都吃' },
  { id: 'defense.directIgnore', label: '自身直伤无视防御', chain: 'direct', parent: 'defense', effect: D, order: 52, note: '「造成伤害无视防御」：只进直伤链，异常读不到' },
  { id: 'defense.anomaly', label: '异常减防 / 无视防御', chain: 'direct', parent: 'defense', effect: A, order: 53, note: '异常专属减防（含异放子层、强击专属）：只在异常结算生效' },
  { id: 'resistance', label: '抗性', chain: 'direct', effect: B, order: 60, note: '独立乘区：1 − 有效抗性%；与易伤**分属两个乘区**' },
  { id: 'resistance.generic', label: '通用减抗（怪物身上）', chain: 'direct', parent: 'resistance', effect: B, order: 61, note: '降低怪物身上的抗性：直伤与异常都吃' },
  { id: 'resistance.directIgnore', label: '自身直伤无视抗性', chain: 'direct', parent: 'resistance', effect: D, order: 62, note: '「造成伤害无视抗性」：只进直伤链' },
  { id: 'resistance.anomaly', label: '异常无视抗性', chain: 'direct', parent: 'resistance', effect: A, order: 63, note: '「造成异常伤害时无视抗性」：只进异常链（含异放子层）' },
  { id: 'vulnerability', label: '易伤', chain: 'direct', effect: B, order: 70, note: '独立乘区：1 + 敌方受到伤害提升%；**不是抗性**' },
  { id: 'stun', label: '失衡易伤', chain: 'direct', effect: B, order: 80, note: '独立乘区：失衡内倍率，含常驻通道与上限' },
  { id: 'infection', label: '侵染', chain: 'direct', effect: D, order: 90, note: '独立乘区：只作用于风/染色直伤' },
  { id: 'crit', label: '暴击 / 锐暴', chain: 'direct', effect: D, order: 100, note: '直伤暴击乘区；锐化 profile 走锐暴' },
  { id: 'crit.received', label: '敌方受暴伤', chain: 'direct', parent: 'crit', effect: D, order: 101, note: '「敌人受到的暴击伤害提升」：直伤族专属，异常暴击区不读' },
  { id: 'finalDmg', label: '最终伤害', chain: 'direct', effect: D, order: 110, note: '独立乘区，暴击之后；**直伤专属**' },

  // ── 异常链乘区 ──
  { id: 'anomalyProf', label: '异常精通', chain: 'anomaly', effect: A, order: 200, note: '异常精通 / 100，无上限' },
  // 积蓄 = **独立乘区**（用户 2026-10-21：「积蓄是积蓄乘区，相当于直接独立影响你的异常伤害」）：
  // 单次积蓄量 = 基础积蓄 × 掌控区 × 积蓄效率区 × (1 − 积蓄抗性区)，触发次数 = f(总积蓄) ⇒ 直接决定异常伤害总量。
  // 它不是「资源」：资源（能量/喧响）只影响循环，积蓄直接进异常伤害公式。
  { id: 'anomalyBuildUp', label: '异常积蓄', chain: 'anomaly', effect: A, order: 205, note: '独立乘区：掌控 × 积蓄效率 ×（1 − 积蓄抗性），直接决定异常触发次数' },
  { id: 'anomalyBuildUp.mastery', label: '异常掌控', chain: 'anomaly', parent: 'anomalyBuildUp', effect: A, order: 206, note: 'floor(掌控)/100 进积蓄乘区' },
  { id: 'anomalyBuildUp.efficiency', label: '积蓄效率', chain: 'anomaly', parent: 'anomalyBuildUp', effect: A, order: 207, note: '与掌控加算，决定触发次数' },
  { id: 'anomalyBuildUp.resist', label: '积蓄抗性', chain: 'anomaly', parent: 'anomalyBuildUp', effect: A, order: 208, note: '1 − 有效抗性，决定触发次数' },
  { id: 'anomalyDmg', label: '异常增伤', chain: 'anomaly', effect: A, order: 210, note: '异常父区：通用异常增伤；子区（风化/异放/乱流）并入本区。紊乱不在此列，见下方顶级 disorder' },
  { id: 'anomalyDmg.wind', label: '风化 / 风异常增伤', chain: 'anomaly', parent: 'anomalyDmg', effect: A, order: 211, note: '风属性异常子区：与通用异常增伤**加算**（父区）' },
  // 紊乱是**独立的异常事件**（用户 2026-11-20：「紊乱区是异常事件，但是和异常这几个区独立，
  // 而且触发也有条件，不是他们的子集，完全是并列的」）⇒ 顶级区，不挂异常增伤。
  { id: 'disorder', label: '紊乱', chain: 'anomaly', effect: A, order: 215, note: '独立异常事件（触发有条件）：紊乱增伤/基础倍率/暴击/专属失衡易伤自成一组，与普通异常并列' },
  { id: 'disorder.dmgBonus', label: '紊乱增伤', chain: 'anomaly', parent: 'disorder', effect: A, order: 216, note: '紊乱专属增伤：替代普通异常增伤，不与它相加' },
  { id: 'disorder.base', label: '紊乱基础倍率', chain: 'anomaly', parent: 'disorder', effect: A, order: 217, note: '紊乱基础倍率提升等结算参数' },
  { id: 'disorder.crit', label: '紊乱暴击', chain: 'anomaly', parent: 'disorder', effect: A, order: 218, note: '紊乱专属暴击（卡芙卡类：基础暴击率 100%）' },
  { id: 'disorder.stunVuln', label: '紊乱失衡易伤', chain: 'anomaly', parent: 'disorder', effect: A, order: 219, note: '紊乱专属失衡易伤通道（未失衡 ×(1+X%)；失衡取 max）' },
  { id: 'anomalyDmg.release', label: '异放增伤', chain: 'anomaly', parent: 'anomalyDmg', effect: A, order: 213, note: '异放子区：独立增伤区，仅异放事件' },
  { id: 'anomalyDmg.turbulence', label: '乱流增伤', chain: 'anomaly', parent: 'anomalyDmg', effect: A, order: 214, note: '乱流子区：与通用异常增伤加算后进入乱流结算' },
  // 乱流的抗性无视走抗性乘区（anomalyPool/helpers#calcTurbulenceSettlement：通用减抗 + 异常无视 + turbulenceResIgnore），
  // 原先错误地挂在「乱流增伤」下 ⇒ 属性账把减抗算成增伤（2026-11-20 修正）。
  { id: 'anomalyDmg.turbulenceResIgnore', label: '乱流抗性无视', chain: 'direct', parent: 'resistance.anomaly', effect: A, order: 221, note: '乱流专属抗性无视：与通用减抗/异常无视抗性相加（抗性乘区），不是增伤' },
  { id: 'anomalyCrit', label: '异常暴击', chain: 'anomaly', effect: A, order: 220, note: '异常专属暴击区；紊乱不继承异常暴击' },
  { id: 'anomalyDuration', label: '异常时长', chain: 'anomaly', effect: A, order: 240, note: 'DoT 跳数 ∝ 时长；只影响持续时间' },
  { id: 'anomalyMultiplier', label: '全局异常乘区', chain: 'anomaly', effect: A, order: 250, note: '异化度等全队异常倍率，乘在异常链末端' },
  // ⚠ 耀变/技能倍率类字段**不进属性表**（用户 2026-11-20：「蕾米耀变倍率这种是技能倍率表
  // 跟随技能等级成长的，算进我属性表干嘛」）——它们由招式倍率表按技能等级结算，见 core/damage.ts 的 baseMultiplier。

  // ── 资源（**不是伤害乘区**）──
  { id: 'resource', label: '资源回复', chain: 'resource', effect: N, order: 900, note: '能量 / 闪能 / 喧响：只影响资源循环与排轴，不进任何伤害乘区' },
  { id: 'resource.energy', label: '能量', chain: 'resource', parent: 'resource', effect: N, order: 901, note: '回能 / 获得效率' },
  { id: 'resource.flash', label: '闪能', chain: 'resource', parent: 'resource', effect: N, order: 902, note: '命破闪能，逻辑同能量' },
  { id: 'resource.decibel', label: '喧响', chain: 'resource', parent: 'resource', effect: N, order: 903, note: '喧响获得效率与时光切片' },
  { id: 'resource.stunBuild', label: '失衡积累', chain: 'resource', parent: 'resource', effect: N, order: 904, note: '冲击力/失衡值提升：决定失衡**次数**，经时间间接影响伤害，不进伤害式' },
]

export const STAT_ZONE_BY_ID: ReadonlyMap<string, StatZone> = new Map(STAT_ZONES.map(z => [z.id, z]))

export function statZoneOf(id: string): StatZone | undefined {
  return STAT_ZONE_BY_ID.get(id)
}

/** 子区（直接子级） */
export function childZonesOf(parent: string): StatZone[] {
  return STAT_ZONES.filter(z => z.parent === parent).sort((a, b) => a.order - b.order)
}

/** 从根到本区的路径（展示「父 › 子」面包屑用） */
export function zonePathOf(id: string): StatZone[] {
  const out: StatZone[] = []
  let cur = STAT_ZONE_BY_ID.get(id)
  while (cur) {
    out.unshift(cur)
    cur = cur.parent ? STAT_ZONE_BY_ID.get(cur.parent) : undefined
  }
  return out
}

// @fact engine:属性乘区/未知字段 口径: 未登记字段（既不在 `FIELD_ZONE`、也不匹配**元素前缀白名单**后缀、也不是角色注册字段）一律返回 undefined 进「待归类」，禁止用笼统 `*Dmg` / `*ResReduction` 结尾猜乘区 | 据 用户@2026-11-20「不然出个新角色又来一个未知名词你还是要错误分类」·复核@2026-12-02 | 验 src/core/__tests__/statZones.test.ts（③ 未知名词不被猜测） | 锚 src/core/statZoneFields.ts#zoneOfStatField | 信 确认
// ⟳复核: 若新增元素或新元素族后缀（如新属性异常），把该元素补进白名单并重跑 statZones | 到期 2027-05-31
// @fact engine:属性乘区/乱流减抗 口径: `turbulenceResIgnore` 是**抗性**通道（anomalyPool/helpers#calcTurbulenceSettlement 加进 totalResReduction），不是增伤；属性账归抗性区（父区 resistance），不得挂 anomalyDmg.* | 据 引擎读点实测@2026-11-20·复核@2026-12-02 | 验 src/core/__tests__/statZones.test.ts（③ 字段映射…） | 锚 src/core/statZoneFields.ts#FIELD_ZONE | 信 确认
// ⟳复核: 若乱流结算改读独立乘区，重核本条 | 到期 2027-05-31
// @fact engine:属性乘区/抗性与易伤 口径: 抗性区与易伤区是**两个独立乘区**，引擎按 res × dmgTaken 分别相乘（core/damage.ts#calcDirectDamage 第 6 段抗性、第 6.5 段易伤）；展示层不得合并成「抗性/易伤区」一栏 | 据 用户@2026-11-20·复核@2026-12-02 | 验 src/core/__tests__/statZones.test.ts（② 抗性与易伤是两个独立乘区） | 锚 src/core/statZones.ts#STAT_ZONES | 信 确认
// ⟳复核: 若引擎把抗性与易伤改为同一乘区内加算，或新增跨两区的新字段，重核本分区 | 到期 2027-05-31
// @fact engine:属性乘区/能量喧响 口径: 能量/闪能/喧响**不是伤害乘区**，只是自身资源回复属性，经 core/resource/resourceIncome.ts 结算、不进任何伤害式；展示层必须与伤害乘区分开成「资源」链，不得与其并列 | 据 用户@2026-11-20·复核@2026-12-02 | 验 src/core/__tests__/statZones.test.ts（② 资源不算伤害乘区） | 锚 src/core/statZones.ts#STAT_ZONES | 信 确认
// ⟳复核: 若出现「回能直接进伤害结算」的新机制（如按能量值加伤），重核资源链是否仍与伤害乘区分开 | 到期 2027-05-31
// @fact engine:属性乘区/异常积蓄 口径: 异常掌控/积蓄效率/积蓄抗性属**异常链的积蓄乘区**（单次积蓄 = 基础 × 掌控区 × 效率区 × (1−抗性区)，触发次数 = f(总积蓄) ⇒ 直接决定异常伤害总量），归 anomalyBuildUp 父区；**不得归入资源或失衡积累** | 据 用户@2026-10-21「积蓄是积蓄乘区，相当于直接独立影响你的异常伤害」+@2026-11-20 分区层级·复核@2026-12-02 | 验 src/core/__tests__/statZones.test.ts（② 积蓄是异常链独立乘区） | 锚 src/core/statZones.ts#STAT_ZONES | 信 确认
// ⟳复核: 若积蓄改为只影响触发频率、不改变异常伤害总量（例如伤害按时间而非按次数结算），重核积蓄是否仍属异常乘区 | 到期 2027-05-31
// @fact engine:属性乘区/父子从属 口径: 分区的父子是**加算归属**（子项并入父区再乘），不是相乘；减防/减抗按三通道从属（通用=直伤+异常 / 直伤无视=仅直伤 / 异常专属=仅异常），异常增伤父区下辖风化·异放·乱流子区；紊乱是与普通异常并列的顶级区，自带增伤/基础倍率/暴击/失衡易伤子区 | 据 用户@2026-11-20「还有总减防和异常减防这种从属的展示」+ core/defenseChannels.ts/resistanceChannels.ts 头注释@2026-11-09·复核@2026-12-02 | 验 src/core/__tests__/statZones.test.ts（② 三通道父子 / ② 异常父子） | 锚 src/core/statZones.ts#STAT_ZONES | 信 确认
// ⟳复核: 若新增异常子类（新元素异常/新结算类型）或减防减抗通道增减，重核父子表与三通道 | 到期 2027-05-31
