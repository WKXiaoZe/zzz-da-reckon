export const MAIM_PRIORITY_BIAS_SETTING_ID = 'gash.maimPriorityBias'
/**
 * 克拉蕾（1611）v12 重录（2026-09-03，raw = nanoka 3.2.12+18601660）：
 *
 * 核心被动·苍白血宴（Lv.7）：伤害均为锐化伤害（def 基底，引擎 SHARPEN_DAMAGE_PROFILE 消费，
 * 锐暴伤害 150% 已随 level60.sharpCritDmg 接入）；**部分**锐化伤害命中积累残痕值，
 * 锐暴口径（用户 2026-09-09）：暴击率**封顶 200%**，100% 以上每 1% 是一次额外锐暴判定，
 *   每次锐暴**乘算**（150% → 爆一次 ×2.5、爆两次 ×6.25）——引擎 `core/damage.ts sharpCritMultiplier`；
 * 残痕值满时敌人进入[残痕]（同时最多挂 3 层）；斩金断铁/葬血强袭命中[残痕]敌人消耗 1 层触发[毁伤]。
 * 口径（用户 2026-09-03，**2026-09-12 更正两处**）：残痕每 600 点 = 1 层（1 次毁伤）；每命中积累 = 该招
 * **`gash_buildup`** 表值（%）——旧口径错写成 `anomaly_buildup`（异常积蓄列，两列在平A 段恰好同值、
 * 在闪反/支援/终结段差很多，见 GAME_TERM_TO_CODE_FIELD §11.1），且只算平A+EX 漏掉其余全部招式；
 * 「上限 3 层」是敌人身上**同时存量**上限，不是整局毁伤次数上限（全局计算器按总量：毁伤 = min(总层数, 消耗需求)）。
 * 积蓄效率 = 1 + 核心 50% + 影画1 20%（状态近似常驻）。
 * 锐能：进场 +60（勘域 180s 一次 → 每局一次）；秘血铸锋（EX）消耗 60 → 每局 1 发。
 *   —— 旧「2 毁伤/局 → 2.5 锐能放不出 EX」问题由 v12 文本解决（用户 2026-09 口径确认）。
 * 核心被动（猩红铭刻/连携/终结/无垢熔锋期间）：暴击率 +30%、残痕积蓄效率 +50%（满覆盖近似）。
 * 核心被动·初始转化：每 1% 初始暴击伤害 → 初始暴击率 +0.35%（读 outOfCombatPanel，
 *   局内暴伤拐不转化；旧「未建模，初始暴伤≈0」判断已修正——锋御词条第三优先就是暴伤）。
 * 额外能力·血裔传承：全队触发[浸染]时克拉蕾回 300 喧响（20s CD）；队友/自身触发[毁伤]时
 *   全队[锋御]进入[残锋]（锐暴伤害 +25%，40s 刷新）——残锋写自身面板。当前数据面锋御（specialty=sharpen）只有克拉蕾
 *   一人 ⇒ 与原文「全队锋御」等价（CC-122 核对）；新增锋御角色时 `claretSmoke.test.ts` 绊线会红，届时改为 spec teamBuff
 *   + 条件 `{ type: 'specialty', values: ['sharpen'] }`（`src/specs/types.ts` 已有该条件类型）。
 * 影画1（淋漓古志）：锐暴命中时残痕积蓄效率 +20%（并入积蓄效率倍率）；毁伤伤害倍率 ×130%（执行行 override）。
 * 影画2（薪火荣冠）：猩红铭刻最大持续 +2s；铭刻/连携/终结/反制支援/支援突击期间无视 18% 电抗（满覆盖近似）。
 * 影画4：锻星第三段（1611007 连续斩击 + 1611029 下砸）/血契共鸣(1611020)/千锤百炼(1611021)
 *   伤害 +20%（patchExecutions dmgBonus）。
 * 影画6：血契共鸣/千锤百炼重击命中不消耗残痕直接触发 1 次单体毁伤（连携+终结次数）。
 */
export const CLARET_AGENT_ID = '1611'
/** Rank source: maim move 1611013 has a 1625.6% base multiplier. */
export const CLARET_MAIM_DAMAGE_RANK = 1625.6
/** 毁伤（斩金断铁/葬血强袭/影画6 共用载体的表 id，v12 = 1625.6%） */
export const MAIM_MOVE_ID = '1611013'
/** 葬血强袭表 id（v12 = 626.3%，3 段横斩合计） */
export const BLOOD_BURIAL_MOVE_ID = '1611014'
/** 秘血铸锋（锐能强特）表 id（v12 = 1249.6%） */
export const EX_MOVE_ID = '1611010'
/** 锐能：秘血铸锋 60/发。进场锐能由 sharpnessIncome 模块统一定义。 */
export const SHARPNESS_COST_PER_EX = 60
export const SHARPNESS_ULTIMATE_GAIN = 10
/**
 * **同时存量**上限 3 层（敌人身上最多挂 3 层，超出部分溢出浪费）。
 * ⚠️ 这**不是整局毁伤次数上限**（用户口径 2026-09-12：「3层限制这个是单次，我们全局计算器怎么可能一局只有3次毁伤呢」）——
 * 本计算器走整局总量口径：攒够就消耗、消耗完继续攒，故整局可用层数 = floor(总残痕值/600) 不设 3 的钳制，
 * 真正的上限是**消耗需求**（斩金断铁/葬血强袭能打几次）。此常量只用于展示与「单次存量」文案。
 *
 * ## ★★ 残痕时序分诊（R54 结清 §R52-J2；**与风眼/余响都不同族，别互相照抄**）
 *
 * 原文（`data/raw/nanoka_missing/full/1611.json` `passive.level.1611501.desc[0]`）：
 * 「部分锐化伤害会积累残痕值，残痕值满时，敌人会进入[残痕]，**[残痕]最多叠加3层**，
 *   发动[斩金断铁]、[葬血强袭]命中处于[残痕]状态下的敌人时，**会消耗一层[残痕]**」
 * ⚠ **原文没有任何时长/衰减/自然消失子句**（外部 6 语言 × 4 版本独立复核：nanoka zh/en/ja/ko
 * 3.2 与 3.3.3 逐字符串零差异，官方名词表 `3000038` 亦只写「最多叠加3层」；同段落对猩红铭刻
 * 16s / 残锋 40s / 进场锐能 180s / 喧响 18s **都明写秒数** ⇒ 残痕的省略是刻意的）。
 *   ⇒ 层**只会被毁伤消耗**，上限是**纯计数**约束 ⇒ **只需事件顺序，不需绝对时刻**。
 *   ⇒ R52 对风眼成立的那条否决理由（「引擎无逐发绝对时刻 ⇒ 必须编造发次间隔」）**对本条不成立**：
 *     本条不需要时刻，只需要顺序，而顺序可以由「积累是速率×时间（连续）」这一事实定性。
 *
 * 记号：`L` = 整局可造层数 = `floor(P/600)`；`Ds` = **可消耗**层预算 = `cleave + 3·burial`
 *      （★ 不含影画6 —— C6 原文「**不消耗[残痕]**直接触发1次单体[毁伤]」）；`cap` = 3。
 *
 * ★【定理】现行式 `consumed = min(L, Ds)` 是**所有自洽读法的共同上界**，且**是紧的**：
 *   · 上界（穷举证明）：`L ∈ 0..12 × Ds ∈ 0..12 × 全部交错` = **10 400 599 个交错零越界**
 *     ⇒ **单向高估、不可能低估**。
 *   · 紧性（可达）：细粒度交错（积累与消耗交替）取到 `min(L, Ds)` —— 而 `平A` 项**按定义**
 *     就是 `秒均 × 时间`（连续），故细粒度交错正是本式自身隐含的读法。
 * ⚠【天花板】病态读法（先攒满再消耗）取到 `min(L, Ds, cap)` ⇒ 高估幅度 = `max(0, min(L,Ds) − cap)`，
 *   且 **cap 咬合的充要条件是 `L > cap 且 Ds > cap`**（二者任一 ≤ 3 则本式精确）。
 *   实测默认夹具：`L`=24~26 / `Ds`=4 ⇒ 幅度 **≤ 1 层**；滑块推满（`Ds`=80）⇒ 幅度可达 53 层。
 *   ⚠ 本条**纠正**原债务记的「极端配装（积累远快于消耗节奏）下偏乐观」：误差**不随积累速率 `L` 单调放大**，
 *     而是被 `Ds` 与 `cap` 夹住（`L` 再大，幅度也 ≤ `Ds − cap`）——原表述把两个因子说成了一个。
 *
 * @fact agent:1611/残痕时序 近似: 「同时存量≤3层」仍只约束瞬时池；非轴总量路径先取 L=floor(总残痕值/600)，经覆盖率折算后由斩金断铁与声明的葬血强袭先扣，**剩余层全部由自动补足葬血消耗**（尾次可只耗1~2层），不再由声明次数 Ds 封顶、也不是 min(L,Ds)；该结果近似积累/消耗可及时交错，病态「先攒满再消耗」仍会溢出；轴内先逐段扣、轴外只算余量，双锋御时可用层取团队池核定份额 | 据 nanoka 3.2 raw passive.level.1611501.desc[0]@2026-09-20·外部 6 语言×4 版本复核零差异@2026-09-20·R54 穷举 10400599 交错@2026-09-20·复核@2026-09-25·复核@2026-09-30·复核@2026-10-07·复核@2026-12-02 | 验 src/mechanics/__tests__/claretGashTiming.test.ts | 锚 src/mechanics/agents/claret/ledger.ts#computeClaretSharpResource | 信 高
 * ⟳复核: 官方若给出 [残痕] 的时长/衰减子句，或引擎获得逐事件顺序通道（可落真队列）时，替换本上界并复核 cap 咬合域 | 到期 2027-03-31
 */
/** 残余积蓄效率：核心被动 +50%（Lv.7）/ 影画1 锐暴 +20% */
export const GASH_EFF_CORE = 50
/**
 * 额外能力·血裔传承：「全队代理人触发[浸染]时，克拉蕾回复 300 点喧响值，18 秒内最多触发 1 次」。
 *
 * **用户口径 2026-10-26**：「克拉蕾这个浸染有事件了吧？洛克茜还能净化，让你多次浸染，
 * 一次风化获得多次喧响」⇒ 触发次数 = **风化触发次数**（每次风化可多次浸染/净化；净化后能再浸染），
 * 按 18s CD 钳制。事件通道 = `nextRoundFeedback` 的 `anomalyPool.perElement`（上一轮收敛值）。
 */
export const CLARET_INFECTION_DECIBEL = 300
export const CLARET_INFECTION_DECIBEL_CD_SECONDS = 18
export const GASH_EFF_C1 = 20
/** 核心被动（Lv.7）：猩红铭刻/连携/终结/无垢熔锋期间暴击率 +30% */
export const CORE_CRIT_RATE = 30
export const C1_MAIM_MULT = 1.3
/** 影画2：猩红铭刻/连携/终结/反制支援/支援突击期间攻击命中无视 18% 电抗（raw `talent.2.desc`） */
export const C2_RES_IGNORE = 18
/** 影画4：锻星第三段/血契共鸣/千锤百炼 伤害 +20% */
export const M4_DMG_BONUS = 20
export const M4_MOVE_IDS = new Set(['1611007', '1611029', '1611020', '1611021'])
// 残锋（全队锋御 锐暴伤害 +25%，40s 刷新）自 2026-10-26 起走 spec 采集通道：数值落在
// src/specs/agents/1611.json 的 additionalGateBuffTable，模块不再持常量（曾整列零引用）。
export const INITIAL_CRIT_DMG_TO_CRIT_RATE = 0.35
/** 葬血强袭每施放至多 3 次毁伤（连续 3 段横斩，各命中触发） */
export const BURIAL_MAIM_PER_CAST = 3
/**
 * 葬血强袭·**打断**（用户技巧，2026-10-09）：在 2.317s 的三连横斩打到一半时打断，
 * 只结算**前半段**——秒数与各项数值都减半，但 **3 次毁伤照常全部触发**（毁伤挂在命中判定上，
 * 不随前半/后半走）。
 *
 * 为什么这招是**正收益**（用户口径：「预计提升伤害」）：葬血强袭的 DPS 明显低于[锻星]平A
 * （(153.6+626.3)/2.884 ≈ 270.4%/s vs 锻星 531.88%/s），所以把它的后半段省下来的时间还给平A
 * 是净赚；且平A时间变多 ⇒ 残痕积累变多（锻星 120%/s > 血锻 100%/s）⇒ 毁伤次数也更多。
 *
 * 省下的时间 = 每次 `BURIAL_SECONDS × (1 − BURIAL_INTERRUPT_RATIO)` = 1.1585s。
 * ⚠ 秽盾（`ether_purify`）不是执行行通道（只在标准式演算里），故「各项数值减半」落在
 * 伤害/失衡/喧响三列 + 时间；积蓄列本是空（`anomaly_buildup` 表内无该行）。
 *
 * @fact agent:1611/葬血强袭打断 口径: 打断葬血强袭 = 只打前半段：时间与伤害/失衡/喧响各项数值均减半（2.317s→1.1585s、626.3%→313.15%、失衡 382.5→191.25、喧响 70.098→35.049），但 **3 次毁伤照常全部触发**（不随打断减少）；入场「斩金断铁·上挑」那一下仍完整打（153.6%/0.567s） | 据 用户@2026-10-09（「打断葬血强袭，使其2.317s的招式只需打一半，伤害失衡等各项数值都丢失一半，时间也短了一半，变成1.1585s」「这个技巧之所以预计上升强度，是因为他把3次毁伤全都触发了，只是把后半部分的普通伤害去掉，节约时间」）·复核@2026-10-09·复核@2026-12-02 | 验 src/mechanics/__tests__/claretInterrupt.test.ts | 锚 src/mechanics/agents/claret/constants.ts#BURIAL_INTERRUPT_RATIO + src/mechanics/agents/claret/executions.ts#buildClaretExecutions | 信 确认
 * ⟳复核: 若官方改葬血强袭时长/段数（现 2.317s 三段），或实战实测打断点不在正中（现按 50% 结算），改 BURIAL_INTERRUPT_RATIO 与 BURIAL_SECONDS 并重跑 claretInterrupt | 到期 2027-03-31
 */
export const BURIAL_INTERRUPT_RATIO = 0.5
/** 葬血强袭**三段横斩**的动作时长（秒，catalog 1611014 actionTime）——打断时 × `BURIAL_INTERRUPT_RATIO` */
export const BURIAL_SECONDS = 2.317
/** 斩金断铁·上挑段时长（秒）——葬血强袭的入场段，两种结算都完整打 */
export const CLEAVE_ENTRY_SECONDS = 0.567
/**
 * 斩金断铁·横斩段（1611012）时长 0.649s —— **只在 spec 事件里声明**（`1611.json` 的
 * `claret_cleave_b.actionTime`，值来自 catalog actionTime），模块不重复持有该常量：
 * 融合口径只需要「入场上挑 + 三连横斩」两项（见 `CLEAVE_ENTRY_SECONDS` / `BURIAL_SECONDS`）。
 */
/** 斩金断铁·上挑段表 id（1611011，v12 = 153.6%）——葬血强袭的入场段 */
export const CLEAVE_ENTRY_MOVE_ID = '1611011'
/** 斩金断铁·横斩段表 id（1611012，v12 = 175.7%） */
export const CLEAVE_SLASH_MOVE_ID = '1611012'
/**
 * 葬血强袭**一次完整施放**的时长（秒）= 入场上挑 + 三段横斩 = 0.567 + 2.317 = **2.884s**。
 *
 * ⚠ 与 `BURIAL_SECONDS` 的区别（2026-10-12 用户报「葬血打断时间不对」时查出的）：
 * 原文「在[特殊技：血华誓·斩金断铁]**上挑期间**，保持长按…发动」⇒ 每次葬血强袭都含上挑那一下
 * （用户 2026-10-09 确认），故**轴块/执行行的时长必须是 2.884，不是 2.317**。
 * 轴编辑器原按 `combo.moves` 求和 ⇒ 只得到 1611014 的 2.317（漏上挑），
 * 打断块更因伪键在 catalog 查不到而显示 **0**。现由 `axisBlockActionTime`（单一来源）统一给出。
 */
export const BURIAL_FULL_SECONDS = CLEAVE_ENTRY_SECONDS + BURIAL_SECONDS
/** 葬血强袭·**打断**版一次施放时长（秒）= 上挑 + 半段横斩 = 0.567 + 2.317×50% = **1.7255s** */
export const BURIAL_INTERRUPTED_SECONDS = CLEAVE_ENTRY_SECONDS + BURIAL_SECONDS * BURIAL_INTERRUPT_RATIO
export const INSCRIPTION_BENCHMARK_MOVE_ID = '1611007'
/** 默认铭刻平A时间占比（%）：**0 = 由锐能账本推导**（默认口径，用户 2026-09-11：时间由进次数与锐能账本反推）；1–100 = 手动覆盖。 */
export const DEFAULT_INSCRIPTION_BASIC_TIME_SHARE = 0
/** 猩红铭刻窗口基础时长（秒）——raw `skill.special.description[1]`「进入[猩红铭刻]，持续16秒」 */
export const DEFAULT_INSCRIPTION_WINDOW_SECONDS = 16
/**
 * 影画2：猩红铭刻**最大持续时间延长 2 秒**（每轮窗口 16s → 18s）。
 *
 * 原文 raw `talent.2.desc`：「[猩红铭刻]**最大持续时间延长2秒**」。
 * ⚠ 旧实现**完全没建模**它，且 `claret.ts` 头注释错写成「影画1 猩红铭刻最大持续 **+3s**（时长无数值影响）」
 *   —— 两处都错：① 档位是影画2 不是影画1；② **+2 秒不是 +3 秒**；③ 它**有数值影响**
 *   （`DEFAULT_INSCRIPTION_WINDOW_SECONDS` 直接进两态时间解，见 `deriveClaretTwoStateTime`）。
 *   R55 实测 delta：建模后 1611 c3~c6 伤害 1.724% → 3.269~3.514%（窗口变长 ⇒ 铭刻态时间份额上升）。
 *
 * @fact agent:1611/铭刻窗口·影画2 口径: 影画2 使猩红铭刻单窗基础时长 16s → 18s（+2秒）；该窗口直接进两态时间解（铭刻总时间 = 轮数×窗口 + 连携/停表延长秒） | 据 nanoka raw talent.2.desc@2026-09-20（外部 6 语言 × 4 版本复核一致）·复核@2026-09-25·复核@2026-09-30·复核@2026-10-07·复核@2026-12-02 | 验 src/mechanics/__tests__/claretSmoke.test.ts | 锚 src/mechanics/agents/claret/constants.ts#C2_INSCRIPTION_WINDOW_BONUS_SECONDS + src/mechanics/agents/claret/ledger.ts#deriveClaretTwoStateTime | 信 确认
 * ⟳复核: 官方若调整影画2 的窗口延长量（现 +2s），改本常量并重跑 timeGolden | 到期 2027-03-31
 */
export const C2_INSCRIPTION_WINDOW_BONUS_SECONDS = 2
/** 连携技延长铭刻窗口（秒/次）——raw 核心被动「发动[连携技]时延长[猩红铭刻]2秒持续时间」 */
export const INSCRIPTION_CHAIN_EXTENSION_SECONDS = 2
/** 连携/终结技表 id（窗口停表口径要它们的动作时长） */
export const CHAIN_MOVE_ID = '1611020'
export const ULTIMATE_MOVE_ID = '1611021'
/**
 * 击杀延长（3s/ICD）**已裁决不建模**（用户口径 2026-09-11 + 2026-10-26 复核）：
 * 原文「克拉蕾攻击命中敌人时，若敌人在 0.5 秒内被击败且自身[猩红铭刻]持续时间不为 0，
 * 则延长 3 秒[猩红铭刻]持续时间，3 秒内最多触发 1 次」。
 * 计算器算**单挑 Boss**、不算小怪 ⇒ 该触发器在本模型的作用域内不存在事件源（Boss 不会 0.5s 内被击败）。
 * ⚠ 这不是「欠账」而是**已裁决的模型边界**：不要为了"补全"给它造一个人工次数滑块——
 * 用户 2026-10-26 明确「击杀延长这个目前没有小怪，所以不能算」。
 */
/** 常态打满一发秘血铸锋所需锐能 */
export const SHARPNESS_PER_ENTRY = SHARPNESS_COST_PER_EX
/** 循环轮数上限（防病态输入下 while 不收敛；180s/16s 窗口 实测只需 ~8） */
export const MAX_INSCRIPTION_ENTRIES = 60
/**
 * 停表覆盖率（默认 1，raw 口径）。
 *
 * 口径要点（用户 2026-09-11 裁决）：**不算「每度窗口摊多少连携」**，直接按总额口径——
 * 连携总共延长多少秒 + 总共多少强化时间。连携 ×2s/次 与 停表白送时长（连携/终结动作时长）
 * 合并成一个「全局总延长秒」，一次性加到铭刻总时间上。
 * 该系数留作停表实测不满时的调节口（1 = 停表完全不消耗窗口）。
 */
export const DEFAULT_CHAIN_IN_WINDOW_COVERAGE = 1
