# 伤害乘区结构与手写字段来源

> 用途：手写 Buff 字段白名单或别名映射前，**先查本文件的乘区结构，再查术语**；不得按英文代码键联想游戏语义。本文件是 2026-12-09 用户裁决的结构登记，不复述角色机制。
> 机器接缝：`src/composables/__tests__/axisPhaseBuffs.test.ts` 逐项检查白名单的来源分类与本文逐键行。

## 1. 必须先判定的五条结构

<!-- STRUCTURE:DIRECT_DAMAGE_ZONE -->
1. **直伤增伤区**：`dmgBonus`、元素伤害、`skillDmgBonus` 同属直伤增伤区，公式为 **`1 + Σ/100`**。固定附加伤害不在此区，见 §3。

Phase 1 只迁普通直伤 8 键：`dmgBonus`、6 个元素直伤键（`physicalDmg/fireDmg/iceDmg/electricDmg/etherDmg/windDmg`）与 `skillDmgBonus`。以下 **23 键只登记边界，不按元素/招式变体并入 Phase 1**：
- 独立乘区 17：`penDmgBonus/sheerDmgBonus` + 6 元素 `*SheerDmg`（8）；`sharpDmgBonus` + 6 元素 `*SharpDmg`（7）；`finalDmgBonus`（1）；`infectionZoneBonus`（1）。
- 异常增伤 4：`anomalyDmgBonus`、`windAnomalyDmgBonus`、`turbulenceDamageBonus`、`anomalyReleaseDmgBonus`。
- 紊乱替代 1：`disorderDamageBonus`。
- 固定附伤 1：`flatDamageBonus`。

<!-- STRUCTURE:ANOMALY_DOT_ZONE -->
2. **异常伤害**：`anomalyDmgBonus` 作用于异常 **DoT / 初始化伤害**，不是直伤增伤区的同义词。

<!-- STRUCTURE:DISORDER_REPLACEMENT -->
3. **紊乱结算**：`disorderDamageBonus` 在紊乱结算中**替代** `anomalyDmgBonus`，不是与其相加，也不影响 DoT。

<!-- STRUCTURE:EROSION_PARENT -->
4. **侵蚀是异常父事件**：其异常防护走 `enemyAnomalyDefReduction` 异常防护区；不存在由英文名反推的“腐蚀增伤”。不得把侵蚀原文改写成 `corruptionDamageBonus` / `corruptionCoefficient`。

<!-- STRUCTURE:ANOMALY_CRIT_STRUCTURE -->
5. **异常暴击独立**：通用 `anomalyCritRate` / `anomalyCritDmg` + 机制专属增量，与直伤暴击族 `enemyCritDmgTakenBonus` **不互通**（用户 2026-10-29）。不是为每个元素造一套通用独立字段。
   - `getAnomalyCritStats` 的当前结构：暴击率 = 通用异常暴击率 + 冰/碎冰机制增量 + 物理/强击机制增量；暴击伤害同理。冰/碎冰增量只在基础元素为冰时读取，与强击增量并列。
   - 简的强击是既有同构模式：基础 40% + 每点异常精通 0.16%、上限 100%，暴伤 50%；潜能 10/15/20/25/30 仅自身强击。`jane.ts` 明确禁止重复写面板：曾出现 170.6%/130%、乘区 2.30 而非 1.80、高估 27.8%。
   - 保留冰/碎冰两格的结算证据：helpers 探针 **冰 50 / 火 0 / 通用 0**；真实雨果冰队碎冰 **25285.632472126585 → 37928.44870818988 = 1.5 倍**，总伤只增加同一差额 **12642.816236063295**。不得由这两格衍生 `fireCritRate` 等通用元素字段，也不得外推 `iceBreakDamage`。

## 2. 保留键逐键来源

“真实中文/来源”只写已有中文口径；代码旧名没有独立中文名时如实标记，不编造翻译。三类来源为 **数据 / 别名 / 结构**。

<!-- AXIS_PHASE_BUFF_WHITELIST_BEGIN -->
| 代码键 | 来源类别 | 真实中文/来源 |
|---|---|---|
| `atkFlat` | 数据 | 攻击力固定值；teammate-buffs 原始描述“攻击力额外提升50点”；乘区=伤害基底；来源补充=catalog/raw/statDisplay；中文行=GAME_TERM_TO_CODE_FIELD.md:55 |
| `atkPct` | 数据 | 攻击力百分比；catalog / teammate-buffs 的 `stat`；乘区=伤害基底；来源补充=catalog/raw/statDisplay；中文行=GAME_TERM_TO_CODE_FIELD.md:54 |
| `hpFlat` | 数据 | 生命值固定值；`catalog.statRules.statDisplay` 键；乘区=伤害基底；来源补充=catalog/raw/statDisplay；中文行=GAME_TERM_TO_CODE_FIELD.md:57 |
| `hpPct` | 数据 | 生命值上限百分比；catalog / teammate-buffs 的 `stat`；乘区=伤害基底；来源补充=catalog/raw/statDisplay；中文行=GAME_TERM_TO_CODE_FIELD.md:56 |
| `defFlat` | 数据 | 防御力固定值；`catalog.statRules.statDisplay` 键；乘区=伤害基底；来源补充=catalog/raw/statDisplay；中文行=GAME_TERM_TO_CODE_FIELD.md:59 |
| `defPct` | 数据 | 防御力百分比；catalog 的 `stat` / `statDisplay`；乘区=伤害基底；来源补充=catalog/raw/statDisplay；中文行=GAME_TERM_TO_CODE_FIELD.md:58 |
| `anomalyProficiency` | 数据 | 异常精通提升 X 点；`GAME_TERM_TO_CODE_FIELD.md` §7 与 raw 原文；乘区=异常结算；来源补充=catalog/raw/statDisplay；中文行=GAME_TERM_TO_CODE_FIELD.md:260 |
| `critRate` | 数据 | 暴击率；catalog / teammate-buffs 的 `stat`；乘区=直伤暴击；来源补充=catalog/raw/statDisplay；中文行=GAME_TERM_TO_CODE_FIELD.md:69 |
| `critDmg` | 数据 | 暴击伤害；catalog / teammate-buffs 的 `stat`；乘区=直伤暴击；来源补充=catalog/raw/statDisplay；中文行=GAME_TERM_TO_CODE_FIELD.md:70 |
| `dmgBonus` | 数据 | 造成的伤害提升；直伤增伤区 §1.1；乘区=直伤增伤；来源补充=catalog/raw/statDisplay；中文行=GAME_TERM_TO_CODE_FIELD.md:89 |
| `sheerDmgBonus` | 数据 | 贯穿伤害提升；catalog / teammate-buffs 的 `stat`；乘区=贯穿伤害；来源补充=catalog/raw/statDisplay；中文行=GAME_TERM_TO_CODE_FIELD.md:339 |
| `penRatio` | 数据 | 穿透率；catalog / teammate-buffs 的 `stat`；乘区=防御/穿透；来源补充=catalog/raw/statDisplay；中文行=GAME_TERM_TO_CODE_FIELD.md:115 |
| `penFlat` | 数据 | 穿透值；`catalog.statRules.statDisplay` 键；乘区=防御/穿透；来源补充=catalog/raw/statDisplay；中文行=GAME_TERM_TO_CODE_FIELD.md:116 |
| `skillDmgBonus` | 数据 | 招式限定伤害；teammate-buffs 的 `stat`，直伤增伤区 §1.1；乘区=直伤增伤；来源补充=catalog/raw/statDisplay；中文行=GAME_TERM_TO_CODE_FIELD.md:102 |
| `enemyDefReduction` | 数据 | 敌方防御降低；catalog / teammate-buffs 的 `stat`；乘区=防御/穿透；来源补充=catalog/raw/statDisplay；中文行=GAME_TERM_TO_CODE_FIELD.md:126 |
| `enemyResReduction` | 数据 | 敌方抗性降低；catalog / teammate-buffs 的 `stat`；乘区=抗性；来源补充=catalog/raw/statDisplay；中文行=GAME_TERM_TO_CODE_FIELD.md:160 |
| `stunDmgMultiplierBonus` | 数据 | 失衡易伤倍率提升；teammate-buffs 原始描述；乘区=失衡易伤/失衡抗性；来源补充=catalog/raw/statDisplay；中文行=GAME_TERM_TO_CODE_FIELD.md:252 |
| `stunDmgMultiplierBonusAlways` | 数据 | 官方中文/正式原文：失衡易伤倍率提升（未进入失衡状态时亦可生效）；乘区=失衡易伤/失衡抗性；来源=raw/catalog正式原文（data/raw/teammate-buffs.json「扳机」核心被动原文）；消费=src/core/anomalyPool/helpers.ts:516-529 未失衡返回alwaysMult；已核（官方/raw） |
| `disorderDamageBonus` | 数据 | 紊乱伤害提升；紊乱替代结构 §1.3，不影响 DoT；乘区=紊乱替代增伤；来源补充=catalog/raw/statDisplay；中文行=GAME_TERM_TO_CODE_FIELD.md:276 |
| `sheerForceFlat` | 数据 | 贯穿力固定提升；catalog / teammate-buffs 的 `stat`；乘区=贯穿力基底；来源补充=catalog/raw/statDisplay；中文行=GAME_TERM_TO_CODE_FIELD.md:337 |
| `atkBasePct` | 别名 | 内部技术字段（旧代码键，无独立官方中文）：归一到 `atkPct`；乘区=伤害基底；来源=core/buff.ts#normalizePanelStatAlias |
| `defIgnore` | 别名 | 内部技术字段（旧代码键，无独立官方中文）：归一到 `enemyDefIgnoreDirect`；乘区=防御/穿透；来源=core/buff.ts#normalizePanelStatAlias |
| `resIgnore` | 别名 | 内部技术字段（旧代码键，无独立官方中文）：归一到 `enemyResIgnoreDirect`；乘区=抗性（直伤无视）；来源=core/buff.ts#normalizePanelStatAlias |
| `enemyAllDmgTakenBonus` | 别名 | 内部技术字段（旧代码键，无独立官方中文）：归一到 `enemyDamageTakenBonus`；乘区=易伤；来源=core/buff.ts#normalizePanelStatAlias |
| `enemyStunDmgTakenBonus` | 别名 | 内部技术字段（旧代码键，无独立官方中文）：归一到 `enemyStunTakenBonus`；乘区=失衡易伤；来源=core/buff.ts#normalizePanelStatAlias |
| `iceBreakCritRate` | 结构 | 内部技术字段（非官方术语）：冰/碎冰机制的异常暴击率专属增量；乘区=异常暴击（冰/碎冰机制专属增量）；来源=src/core/anomalyPool/helpers.ts |
| `iceBreakCritDmg` | 结构 | 内部技术字段（非官方术语）：冰/碎冰机制的异常暴击伤害专属增量；乘区=异常暴击（冰/碎冰机制专属增量）；来源=src/core/anomalyPool/helpers.ts |
| `flatDamageBonus` | 结构 | 内部技术字段（非官方术语）：固定伤害值（不被技能倍率放大，进入基础后仍随后续乘区）；乘区=基础区固定值加法（不进技能倍率，随后续区）；来源=src/composables/axisPhaseBuffs.ts |
| `sheerForcePct` | 结构 | 内部技术字段（非官方术语）：贯穿力百分比输入；乘区=贯穿力基底；来源=src/data/penetrationPower.ts |
<!-- AXIS_PHASE_BUFF_WHITELIST_END -->

## 3. 固定附加伤害不是百分比增伤

用户区分的两种附加伤害模型如下，不得混用：

| 代码键 | 来源类别 | 中文/来源/乘区 |
|---|---|---|
| `fixedDamageMultiplier` | 结构 | 内部技术字段（非官方术语）：附加倍率，进入技能倍率区，再受后续增伤/防御/抗性/易伤/暴击等区放大；乘区=技能倍率；来源=希希芙(1521)蚀骨 raw 正式原文“额外附加自身335%攻击力的电属性伤害”（`data/raw/nanoka_missing/full/1521.json:1840`）+ 用户两模型口径；这是修复依据/目标字段，不声称当前类型已存在 |
| `flatDamageBonus` | 结构 | 内部技术字段（非官方术语）：已换算的固定伤害值，不被技能倍率区放大，但在技能倍率后进入基础，仍随后续增伤/防御/抗性/易伤/暴击等区；乘区=基础区固定值加法；来源=`core/damage.ts:266-282` + 用户两模型口径 |

仓内现状与探针证据：`calcDirectDamage` 当前执行 `baseDamage = basisDamage + flatBonus`，随后才乘增伤区；`core/__tests__/damage.test.ts:268-285` 固定 100 后，增伤区为 `(2000+100)×1.25`，后续抗性 ×0.8、易伤 ×1.2、失衡 ×1.5、暴击 ×2.5。故当前 flat 实现符合“固定伤害值不进倍率、仍随后续区”的模型，不写成“完全不吃其它区”。1451 只用于锁定 `flatDamageBonus` 的**附加伤害值类型**；不据此推断其它角色，也不把 1521 的攻击力百分比原文塞进固定值字段。

### 如何判定附加倍率错放：代数等价性检验

比较旧式 **旧 = ATK × 技能系数 + flat** 与目标式 **新 = ATK × (技能系数 + 附加%)**。若 `flat = ATK × 附加%`，两式代数等价，这是表达位置问题而不是数值 bug，**不改**；但代数相等只是初筛，仍必须再跑公共消费缝 A/B，确认两条表达式在真实引擎消费路径也完全同值，不能只靠代数判案。

1521 实测例：ATK = **4868.3904**，flat = **16309.10784**；C0 两边基础均为 **28694.2930176**，C3 均为 **29820.218942836364**，真实队伍/蚀骨 **Δ = 0**，候选已撤回。

补充公共消费缝 A/B：1301 队伍 **78674121.6176**、1461 队伍 **143727121.0712**、1591 队伍 **119764066.8707**，候选前后 **Δ 均为 0**，判为表达问题而非数值 bug。1591007 的 `perDamage = -2.3283e-10` 是结合律浮点尾差，总伤不变，标为**非缺陷**。1451 flat 的 HP **70→76%** 来自终结技等级，1341 恒为 HP **115%**；二者均是不被技能倍率再放大的固定伤害值。

## 4. 用户直接保留的贯穿力百分比

`sheerForcePct` 是用户直接裁决的显式例外，不冒充 catalog / raw 键，也不归入异常暴击矩阵。真实命破队 1371/1481/1421 完整引擎对照为 **4090257.1120132934 → 4887258.943884747**，增量 **797001.8318714536**；测试 `axisBuffChannelTeamIntegration.test.ts` 同时明确“注入测试实例，不声称原始数据含此键”。

## 5. 新字段登记门

1. 任何新 panel/stat 字段、白名单条目或别名映射，**先查 `core/statZoneFields.ts#resolveZoneOfField` 与上述消费结构，再查 `docs/GAME_TERM_TO_CODE_FIELD.md`**。
2. 新增条目必须按 `| \`stat\` | 数据/别名/结构 | 中文/来源 |` 逐键登记：数据字段写官方中文、许可原文来源和所属乘区；内部引擎字段明确写“内部技术字段（非官方术语）”、中文技术语义和乘区/非乘区属性，否则不得加入。
3. 官方中文只取 catalog、raw、statDisplay 或正式原文；`STAT_META.label` 与类型注释只能作内部技术语义。禁止按英文键名望文生义，禁止从字段名推导官方术语或新乘区。
4. 机器门：`node scripts/audit-game-term-coverage.mjs`；触达测试：`npm run test:scope -- src/scripts/__tests__/gameTermCoverage.test.ts`。字段全集 = PanelValues（含模块扩充）+ STAT_META + catalog/teammate-buffs/statDisplay 数据键 + 归一别名 + 轴白名单。

## 6. 已删除的望文生义字段

`anomalyProficiencyPct`、`corruptionDamageBonus`、`corruptionCoefficient`、`iceBreakDamage`、`chaosDamageBonus` 均没有数据来源、真实别名或独立结构依据，已从轴时段白名单删除。尤其 `chaosDamageBonus` 的英文命名及中文“混沌”都是此前二次瞎译；原始中文“混沌伤害”扫描为零，不得当作“紊乱”。此前用英文代码键询问游戏语义的做法作废。

### 伤害归属录入四步检查清单（已确认案例）

固定顺序为 **原文 → 归属族 → 写槽 → 负控**。只让 `defenseChannels` **10/10**、`resistanceChannels` **12/12** 与迁移 **dry=0** 全绿，仍抓不到 producer 把原文写错族；reader 正确不等于 producer 归属正确，测试必须绑定具体 producer 原文。

1. **原文**：先摘录伤害主语、目标、元素和“直伤/异常/通用”限定，不只匹配“无视/降低”字符串。
2. **归属族**：自身×元素直伤无视进 `enemy{Element}*IgnoreDirect`；目标抗性/防御下降进对方通用 debuff；角色自身无视且无直伤限定按自身通用处理，不能看到 `Reduction` 就盲迁。
3. **写槽**：provider 本人不得因 self `applyPanel` 与 `teamPanelEffects` 双计；目标 debuff 经 `teamPanelEffects` 让队友逐槽可见。伤害主语、目标 debuff、自身通用必须结合 raw 与实际 consumer 双重判定。
4. **负控**：非物理/非目标元素必须 **0Δ**；修复后本人直伤应 **0Δ** 或只按原文变化。报告真实队伍总伤及目标行的 Δ 数值与方向，并验证异常该吃/不该吃、队友逐槽可见和自身不双计。

| producer / raw 原文 | 归属族与写槽 | 必须绑定的负控 | 已确认真实 Δ |
|---|---|---|---:|
| 星之碑 34300/v1：“造成火锐化伤害时无视防御” | 自身火直伤 → `enemyFireDefIgnoreDirect` | 异常不得吃；非火/非目标行 0Δ | **−2471.61** |
| 沧心遗珠 14167/v1/v2：风直伤无视抗性 | 自身风直伤 → `enemyWindResIgnoreDirect` | 异常不得吃；非风/非目标行 0Δ | **−46604.49** |
| 可琳(1061) C2：“目标物理抗性下降” | 对方通用 debuff，经 `teamPanelEffects` 覆盖队友 | 物理直伤＋异常都吃；非物理 0Δ；自身不双计、队友逐槽可见 | **+1563071.29** |

对应修复存档：**be005648 / 1608faa3**。

已核边界：安比、真斗、猫又、爱丽丝、菲欧妮等“角色自身无视”且无直伤限定时，当前只写自己且直伤＋异常通用是正确口径；琉音 C1 全队共享符合 raw。不得把这些 producer 与上述自身×元素直伤或目标 debuff 混迁。

### 二维来源账停止门（WIP owner 待接）

- **现状证据**：provider 已在 `BuffEffectOrigin` 中可得，但 `panelPhases.ts:659/822/865` 三次对象展开使 WeakMap 来源账丢失；实测 `sourceEntries=1 / copyEntries=0`。
- **停止门**：该 WIP owner 必须显式传递来源账并补回 copyEntries 证据后，才可继续二维来源账第 2–5 步。不得放宽 `PanelValues` 形状；本线不进入第 2–5 步，registry debt 由另一工人登记。

## 7. 全字段补充登记（与 §2 合计 236 键）

> 写/读文件计数与分类实测见 `.claude/reports/stat-terminology-coverage-2026-12-09.md`。本表数据字段只引用正式原文；其余字段不冒充官方中文。

| 代码键 | 来源类别 | 中文/来源/乘区 |
|---|---|---|
| `additionalAbilityActive` | 结构 | 内部技术字段（非官方术语）：额外能力激活开关；乘区=无独立乘区（内部技术属性）；来源=src/types/catalog.ts |
| `aliceCinema4` | 结构 | 内部技术字段（非官方术语）：爱丽丝影画4激活标记（0/1），模块分支读取；乘区=无独立乘区（内部技术属性）；来源=src/mechanics/agents/alice.ts:77,322；内部术语/已核 |
| `anomalyBuildUpEfficiency` | 数据 | 官方中文/正式原文：异常积蓄效率提升 X%；乘区=异常结算；来源=正式原文（GAME_TERM_TO_CODE_FIELD.md:262） |
| `anomalyBuildUpEfficiencyOnStunBonus` | 结构 | 内部技术字段（非官方术语）：命中失衡目标时异常积蓄效率提升；乘区=异常结算；来源=src/types/catalog.ts；用户语义verified（非模板单键，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `anomalyBuildUpEfficiencyOnStunChainBonus` | 结构 | 内部技术字段（非官方术语）：连携技命中失衡目标时额外异常积蓄效率提升；乘区=异常结算；来源=src/types/catalog.ts；用户语义verified（非模板单键，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `anomalyCritDmg` | 结构 | 内部技术字段（非官方术语）：异常暴击伤害；乘区=异常暴击；来源=src/core/damageFormulaFields.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:77 |
| `anomalyCritRate` | 结构 | 内部技术字段（非官方术语）：异常暴击率；乘区=异常暴击；来源=src/core/damageFormulaFields.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:76 |
| `anomalyDamageBonus` | 别名 | 内部技术字段（旧代码键，无独立官方中文）：归一到 `anomalyDmgBonus`；乘区=异常增伤；来源=core/buff.ts#normalizePanelStatAlias |
| `anomalyDmgBonus` | 数据 | 官方中文/正式原文：异常伤害提升 X%；乘区=异常增伤；来源=正式原文（GAME_TERM_TO_CODE_FIELD.md:275） |
| `anomalyDurationBonusSeconds` | 结构 | 内部技术字段（非官方术语）：异常持续时间延长：直接增加 DoT 跳数；乘区=异常结算；来源=src/core/damageFormulaFields.ts |
| `anomalyMastery` | 数据 | 官方中文/正式原文：异常掌控提升 X 点；乘区=异常结算；来源=正式原文（GAME_TERM_TO_CODE_FIELD.md:261） |
| `anomalyReleaseDmgBonus` | 数据 | 官方中文/正式原文：异放伤害提升 X%；乘区=异放增伤（异常父层内加算）；来源=正式原文（GAME_TERM_TO_CODE_FIELD.md:277） |
| `assaultCritDmg` | 数据 | 官方中文/正式原文：强击暴击伤害 X%；乘区=异常暴击；来源=正式原文（GAME_TERM_TO_CODE_FIELD.md:75） |
| `assaultCritRate` | 数据 | 官方中文/正式原文：强击暴击率 X%；乘区=异常暴击；来源=正式原文（GAME_TERM_TO_CODE_FIELD.md:74） |
| `atk` | 结构 | 内部技术字段（非官方术语）：普通直伤基底；命破贯穿力也吃 atk 系数；乘区=伤害基底；来源=src/core/damageFormulaFields.ts |
| `atkBase` | 数据 | 官方中文/正式原文：基础攻击力；乘区=伤害基底（局外输入）；来源=raw/catalog正式原文（data/raw/_archive/nanoka_1331_live-3.3.json name=基础攻击力；statDisplay=Base ATK）；消费=src/core/panel.ts:203 写入panel.atk基础值；已核（官方/raw） |
| `backstageEnergyRegenFlat` | 数据 | 官方中文/正式原文：位于后场时固定回能；强化特殊技命中后物理伤害提升。；乘区=资源/时间（非伤害乘区）；来源=raw/catalog正式原文 |
| `benDefToAtk` | 结构 | 内部技术字段（非官方术语）：本防御转攻击的局内折算值；乘区=无独立乘区（内部技术属性）；来源=src/mechanics/agents/ben.ts:93；内部术语/已核 |
| `decibelGainEfficiency` | 数据 | 官方中文/正式原文：喧响值获取效率提升 X%；乘区=资源/时间（非伤害乘区）；来源=正式原文（GAME_TERM_TO_CODE_FIELD.md:326） |
| `def` | 数据 | 官方中文/正式原文：装备者造成的伤害提升15%，装备者初始防御力大于等于1000/1800点时，暴击率提升8/16%。；乘区=伤害基底；来源=raw/catalog正式原文 |
| `defBase` | 数据 | 官方中文/正式原文：基础防御力；乘区=伤害基底（局外输入）；来源=raw/catalog正式原文（data/raw/nanoka_wengine_13017_zh.json base_property.name/name2=基础防御力；statDisplay=Base DEF）；消费=src/core/panel.ts:204 写入panel.def基础值；已核（官方/raw） |
| `demaraEnergyGainEfficiency` | 数据 | 官方中文/正式原文：电属性伤害提升15%/17.5%/20%/22%/24%；[闪避反击]或[支援攻击]命中敌人时，装备者的能量获得效率提升18%/20.5%/23%/25%/27.5%，持续8秒。；乘区=资源/时间（非伤害乘区）；来源=raw/catalog正式原文 |
| `disorderBaseMultiplierBonus` | 数据 | 官方中文/正式原文：紊乱基础倍率提升 X 点；乘区=紊乱结算；来源=正式原文（GAME_TERM_TO_CODE_FIELD.md:283） |
| `disorderCritDmg` | 结构 | 内部技术字段（非官方术语）：紊乱暴击伤害；乘区=异常暴击；来源=src/types/catalog.ts；用户语义verified（非模板单键，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `disorderStunVuln` | 结构 | 内部技术字段（非官方术语）：紊乱失衡易伤；乘区=紊乱结算；来源=src/types/catalog.ts；用户语义verified（非模板单键，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `electricAnomalyBuildUpEfficiency` | 数据 | 官方中文/正式原文：装备者的电属性异常积蓄效率提升30%/35%/40%/45%/50%；[特殊技]或[强化特殊技]命中处于属性异常状态下的敌人时，装备者的异常精通提升75/85/95/105/115点，持续15秒；当装备者的异常精通大于等于375点时，由装备者造成的[紊乱]伤害提升25%/27.5%/30%/32.5%/35%。；乘区=异常积蓄效率；来源=raw/catalog正式原文 |
| `electricAnomalyDurationBonusSeconds` | 结构 | 内部技术字段（非官方术语）：电属性异常持续时间延长（秒）；乘区=异常时长；来源=src/types/catalog.ts；用户语义verified（模板机器推断，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `electricCritDmg` | 数据 | 用户确认中文（非raw/官方验证）：电属性暴击伤害；乘区=直伤暴击（元素增量）；来源=raw正式原文与statDisplay/catalog键；用户语义verified（模板机器推断，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `electricDmg` | 数据 | 官方中文/正式原文：电属性伤害提升 X%；乘区=直伤增伤；来源=正式原文（GAME_TERM_TO_CODE_FIELD.md:93） |
| `electricSharpDmg` | 数据 | 官方中文/正式原文：装备者暴击率提升25%/27.5%/30%/32.5%/35%；电属性伤害提升15%/17.5%/20%/22.5%/25%；装备者发动[强化特殊技]或触发[毁伤]时，造成的电属性锐化伤害提升10%/11.5%/13%/14.5%/16%，持续40秒，重复触发时刷新持续时间（默认满覆盖）。；乘区=锐化伤害；来源=raw/catalog正式原文 |
| `electricSheerDmg` | 数据 | 用户确认中文（非raw/官方验证）：电属性贯穿伤害提升；乘区=贯穿伤害；来源=raw正式原文与statDisplay/catalog键；用户语义verified（模板机器推断，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `enemyAnomalyDefReduction` | 数据 | 官方中文/正式原文：**异常父层**；乘区=防御/穿透；来源=正式原文（GAME_TERM_TO_CODE_FIELD.md:128） |
| `enemyAnomalyReleaseDefReduction` | 结构 | 内部技术字段（非官方术语）：异放专属无视防御：**只在异放行**与异常父层相加，其他异常事件读不到；乘区=防御/穿透；来源=src/core/damageFormulaFields.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:160 |
| `enemyAnomalyReleaseResIgnore` | 结构 | 内部技术字段（非官方术语）：异放专属无视抗性：**只在异放行**与异常父层相加，其他异常事件读不到；乘区=resistance.anomaly；来源=src/core/damageFormulaFields.ts |
| `enemyAnomalyResReduction` | 结构 | 内部技术字段（非官方术语）：异常积蓄抗性降低：进积蓄抗性区，直接决定触发次数；乘区=异常积蓄抗性；来源=src/core/damageFormulaFields.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:264 |
| `enemyAssaultDefReduction` | 数据 | 官方中文/正式原文：**强击专属**；乘区=防御/穿透；来源=正式原文（GAME_TERM_TO_CODE_FIELD.md:130） |
| `enemyCritDmgTakenBonus` | 结构 | 内部技术字段（非官方术语）：霜寒「敌人受到暴击伤害提升 X%」；乘区=直伤暴击；来源=src/types/catalog.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:280 |
| `enemyDamageTakenBonus` | 结构 | 内部技术字段（非官方术语）：敌人受到伤害提升（易伤）；乘区=易伤；来源=src/core/damageFormulaFields.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:236 |
| `enemyDefFlatReduction` | 数据 | 官方中文/正式原文：防御力降低 X 点；乘区=防御/穿透；来源=正式原文（GAME_TERM_TO_CODE_FIELD.md:117） |
| `enemyDefIgnoreDirect` | 数据 | 官方中文/正式原文：**直伤无视**（自身无视防御）；乘区=防御/穿透；来源=正式原文（GAME_TERM_TO_CODE_FIELD.md:127） |
| `enemyElectricAnomalyResReduction` | 结构 | 内部技术字段（非官方术语）：敌人电属性异常积蓄抗性降低；乘区=异常积蓄抗性；来源=src/types/catalog.ts；用户语义verified（模板机器推断，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `enemyElectricDefIgnoreDirect` | 数据 | 官方中文/正式原文：拥有[毒素]时，使全队角色对敌人造成的电属性伤害无视敌人6%防御力（技能Lv.12）；希希芙初始能量自动回复大于1.4时，超过部分每超过0.12，额外无视敌人1%防御力，至多无视25%防御力，持续至[毒素]耗尽后30秒（静态面板按[毒素]常持有近似）。；乘区=防御/穿透；来源=raw/catalog正式原文 |
| `enemyElectricDefReduction` | 数据 | 内部技术字段（非官方术语）：历史电元素减防键，现役producer=0；希希芙电伤无视防御已迁ElectricDefIgnoreDirect，非现役bug；乘区=防御/穿透；来源=raw/statDisplay与引擎归属审计 .claude/reports/elemental-def-res-channel-audit-2026-12-09.md#L49-L55；已核（归属verified，非官方中文认证） |
| `enemyElectricResIgnoreAnomaly` | 结构 | 内部技术字段（非官方术语）：电属性异常伤害无视抗性；乘区=抗性；来源=src/core/resistanceChannels.ts:75-88；src/core/damage.ts:523-525（仅异常）；已核（引擎消费verified，非官方中文认证） |
| `enemyElectricResIgnoreDirect` | 数据 | 官方中文/正式原文：[核心被动]中无视敌人防御力效果提升至原本的140%（buffModifiers ×1.4）；并使全队角色造成的伤害无视目标5%电属性伤害抗性。；乘区=抗性；来源=raw/catalog正式原文 |
| `enemyElectricResReduction` | 数据 | 内部技术字段（非官方术语）：通用抗性降低；格莉丝C2目标降抗正确，零号安比C4角色主语无视借放我方通用（归属缺口，非作用域bug）；直伤producer已迁；乘区=抗性；来源=raw/statDisplay与引擎归属审计 .claude/reports/elemental-def-res-channel-audit-2026-12-09.md#L57-L76；已核（归属verified，非官方中文认证） |
| `enemyElectricStunResReduction` | 结构 | 内部技术字段（非官方术语）：敌人电属性失衡抗性降低；乘区=失衡抗性；来源=src/types/catalog.ts；用户语义verified（模板机器推断，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `enemyEtherAnomalyResReduction` | 结构 | 内部技术字段（非官方术语）：敌人以太属性异常积蓄抗性降低；乘区=异常积蓄抗性；来源=src/types/catalog.ts；用户语义verified（模板机器推断，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `enemyEtherDefIgnoreDirect` | 结构 | 内部技术字段（非官方术语）：以太属性直伤无视防御；乘区=防御/穿透；来源=src/core/defenseChannels.ts:36-60；src/core/damage.ts:327-350（仅直伤）；已核（引擎消费verified，非官方中文认证） |
| `enemyEtherDefReduction` | 数据 | 内部技术字段（非官方术语）：历史以太元素减防键，现役producer=0；乘区=防御/穿透；来源=raw/statDisplay与引擎归属审计 .claude/reports/elemental-def-res-channel-audit-2026-12-09.md#L49-L55；已核（归属verified，非官方中文认证） |
| `enemyEtherResIgnoreAnomaly` | 结构 | 内部技术字段（非官方术语）：以太属性异常伤害无视抗性；乘区=抗性；来源=src/core/resistanceChannels.ts:75-88；src/core/damage.ts:523-525（仅异常）；已核（引擎消费verified，非官方中文认证） |
| `enemyEtherResIgnoreDirect` | 数据 | 官方中文/正式原文：暴击率提升20%；装备者为佩洛伊斯时，发动[终结技]获得[日蚀]效果，[日蚀]效果下，装备者造成的伤害无视16%/17.5%/19%/20.5%/22%以太伤害抗性，持续45秒，重复触发时刷新持续时间，进入接战状态时，获得[日蚀]效果。；乘区=抗性；来源=raw/catalog正式原文 |
| `enemyEtherResReduction` | 数据 | 内部技术字段（非官方术语）：历史以太元素减抗键，现役producer=0；朱鸢已迁EtherResIgnoreDirect；乘区=抗性；来源=raw/statDisplay与引擎归属审计 .claude/reports/elemental-def-res-channel-audit-2026-12-09.md#L57-L76；已核（归属verified，非官方中文认证） |
| `enemyEtherStunResReduction` | 结构 | 内部技术字段（非官方术语）：敌人以太属性失衡抗性降低；乘区=失衡抗性；来源=src/types/catalog.ts；用户语义verified（模板机器推断，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `enemyFireAnomalyResReduction` | 结构 | 内部技术字段（非官方术语）：敌人火属性异常积蓄抗性降低；乘区=异常积蓄抗性；来源=src/types/catalog.ts；用户语义verified（模板机器推断，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `enemyFireDefIgnoreDirect` | 结构 | 内部技术字段（非官方术语）：火属性直伤无视防御；乘区=防御/穿透；来源=src/core/defenseChannels.ts:36-60；src/core/damage.ts:327-350（仅直伤）；已核（引擎消费verified，非官方中文认证） |
| `enemyFireDefReduction` | 数据 | 官方中文/正式原文：装备者的暴击率提升12%，装备者造成火属性锐化伤害时，无视敌人16%防御力。；乘区=防御/穿透；来源=raw/catalog正式原文 |
| `enemyFireResIgnoreAnomaly` | 结构 | 内部技术字段（非官方术语）：火属性异常伤害无视抗性；乘区=抗性；来源=src/core/resistanceChannels.ts:75-88；src/core/damage.ts:523-525（仅异常）；已核（引擎消费verified，非官方中文认证） |
| `enemyFireResIgnoreDirect` | 数据 | 官方中文/正式原文：装备者局内冲击力、造成伤害无视火属性伤害抗性；非操作中角色时按非操作/合轴时间获得额外自动回能。；乘区=抗性；来源=raw/catalog正式原文 |
| `enemyFireResReduction` | 数据 | 官方中文/正式原文：[士气喷发]状态下，轻拳起攻或刺拳连击命中敌人时，目标冰/火抗性降低15%，持续30秒。默认整局覆盖。；乘区=抗性；来源=raw/catalog正式原文 |
| `enemyFireStunResReduction` | 结构 | 内部技术字段（非官方术语）：敌人火属性失衡抗性降低；乘区=失衡抗性；来源=src/types/catalog.ts；用户语义verified（模板机器推断，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `enemyIceAnomalyResReduction` | 结构 | 内部技术字段（非官方术语）：敌人冰属性异常积蓄抗性降低；乘区=异常积蓄抗性；来源=src/types/catalog.ts；用户语义verified（模板机器推断，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `enemyIceDefIgnoreDirect` | 结构 | 内部技术字段（非官方术语）：冰属性直伤无视防御；乘区=防御/穿透；来源=src/core/defenseChannels.ts:36-60；src/core/damage.ts:327-350（仅直伤）；已核（引擎消费verified，非官方中文认证） |
| `enemyIceDefReduction` | 数据 | 内部技术字段（非官方术语）：历史冰元素减防键，现役producer=0；14129为通用Def而非Ice；乘区=防御/穿透；来源=raw/statDisplay与引擎归属审计 .claude/reports/elemental-def-res-channel-audit-2026-12-09.md#L49-L55；已核（归属verified，非官方中文认证） |
| `enemyIceResIgnoreAnomaly` | 结构 | 内部技术字段（非官方术语）：冰属性异常伤害无视抗性；乘区=抗性；来源=src/core/resistanceChannels.ts:75-88；src/core/damage.ts:523-525（仅异常）；已核（引擎消费verified，非官方中文认证） |
| `enemyIceResIgnoreDirect` | 数据 | 官方中文/正式原文：装备者的普通攻击和强化特殊技的重击命中敌人时获得1层兵锋，暴击伤害提升32%/36.8%/41.6%/46.4%/51.2%，持续25秒，最多叠加2层（默认满2层）；拥有2层兵锋时获得彻骨：造成的伤害无视目标20%/23%/26%/29%/32%冰属性伤害抗性。；乘区=抗性；来源=raw/catalog正式原文 |
| `enemyIceResReduction` | 数据 | 官方中文/正式原文：「展旗」攻击命中敌人时，目标的冰属性伤害抗性降低10%，持续8秒。；乘区=抗性；来源=raw/catalog正式原文 |
| `enemyIceStunResReduction` | 结构 | 内部技术字段（非官方术语）：敌人冰属性失衡抗性降低；乘区=失衡抗性；来源=src/types/catalog.ts；用户语义verified（模板机器推断，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `enemyPhysicalAnomalyResReduction` | 结构 | 内部技术字段（非官方术语）：敌人物理属性异常积蓄抗性降低；乘区=异常积蓄抗性；来源=src/types/catalog.ts；用户语义verified（模板机器推断，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `enemyPhysicalDefIgnoreDirect` | 结构 | 内部技术字段（非官方术语）：物理属性直伤无视防御；乘区=防御/穿透；来源=src/core/defenseChannels.ts:36-60；src/core/damage.ts:327-350（仅直伤）；已核（引擎消费verified，非官方中文认证） |
| `enemyPhysicalDefReduction` | 数据 | 内部技术字段（非官方术语）：历史物理元素减防键，现役producer=0；Assault为物理异常子格而非PhysicalDef；乘区=防御/穿透；来源=raw/statDisplay与引擎归属审计 .claude/reports/elemental-def-res-channel-audit-2026-12-09.md#L49-L55；已核（归属verified，非官方中文认证） |
| `enemyPhysicalResIgnoreAnomaly` | 结构 | 内部技术字段（非官方术语）：物理属性异常伤害无视抗性；乘区=抗性；来源=src/core/resistanceChannels.ts:75-88；src/core/damage.ts:523-525（仅异常）；已核（引擎消费verified，非官方中文认证） |
| `enemyPhysicalResIgnoreDirect` | 数据 | 官方中文/正式原文：装备者造成的伤害无视目标20%/22%/24%/26%/28%物理属性伤害抗性；装备者开启[以太帷幕]时，自身造成的伤害提升25%/28.7%/32.5%/36.2%/40%，暴击伤害提升25%/28.7%/32.5%/36.2%/40%，持续40秒，重复触发时刷新持续时间。；乘区=抗性；来源=raw/catalog正式原文 |
| `enemyPhysicalResReduction` | 数据 | 内部技术字段（非官方术语）：通用抗性降低；可琳C2目标降抗正确，猫又/爱丽丝角色主语无视借放我方通用；星徽比利已迁直伤；乘区=抗性；来源=raw/statDisplay与引擎归属审计 .claude/reports/elemental-def-res-channel-audit-2026-12-09.md#L57-L76；已核（归属verified，非官方中文认证） |
| `enemyPhysicalStunResReduction` | 结构 | 内部技术字段（非官方术语）：敌人物理属性失衡抗性降低；乘区=失衡抗性；来源=src/types/catalog.ts；用户语义verified（模板机器推断，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `enemyResIgnoreAnomaly` | 结构 | 内部技术字段（非官方术语）：自身「造成异常伤害时无视抗性」：**只进异常结算抗性区**，直伤读不到；乘区=resistance.anomaly；来源=src/core/damageFormulaFields.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:208 |
| `enemyResIgnoreDirect` | 数据 | 官方中文/正式原文：**自身面板**；乘区=resistance.directIgnore；来源=正式原文（GAME_TERM_TO_CODE_FIELD.md:159） |
| `enemyStunDurationBonusSeconds` | 数据 | 官方中文/正式原文：南宫羽的「普通攻击：可爱地雷飞天撞」第三段攻击或「终结技：流落星群」命中敌人时，敌人获得「踉跄」效果，失衡易伤倍率提升30%；乘区=无独立乘区（内部技术属性）；来源=raw/catalog正式原文 |
| `enemyStunResReduction` | 结构 | 内部技术字段（非官方术语）：失衡抗性降低 X%；乘区=资源/时间（非伤害乘区）；来源=src/types/catalog.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:250 |
| `enemyStunTakenBonus` | 结构 | 内部技术字段（非官方术语）：受到的失衡值提升 X%；乘区=失衡易伤；来源=src/types/catalog.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:249 |
| `enemyWindAnomalyResReduction` | 结构 | 内部技术字段（非官方术语）：敌人风属性异常积蓄抗性降低；乘区=异常积蓄抗性；来源=src/types/catalog.ts；用户语义verified（模板机器推断，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `enemyWindDefIgnoreDirect` | 结构 | 内部技术字段（非官方术语）：风属性直伤无视防御；乘区=防御/穿透；来源=src/core/defenseChannels.ts:36-60；src/core/damage.ts:327-350（仅直伤）；已核（引擎消费verified，非官方中文认证） |
| `enemyWindDefReduction` | 数据 | 内部技术字段（非官方术语）：历史风元素减防键，现役producer=0；乘区=防御/穿透；来源=raw/statDisplay与引擎归属审计 .claude/reports/elemental-def-res-channel-audit-2026-12-09.md#L49-L55；已核（归属verified，非官方中文认证） |
| `enemyWindResIgnoreAnomaly` | 结构 | 内部技术字段（非官方术语）：风属性异常伤害无视抗性；乘区=抗性；来源=src/core/resistanceChannels.ts:75-88；src/core/damage.ts:523-525（仅异常）；已核（引擎消费verified，非官方中文认证） |
| `enemyWindResIgnoreDirect` | 数据 | 官方中文/正式原文：装备者暴击率提升20%/23%/26%/29%/32%；装备者的[普通攻击]命中敌人时，使自身攻击力提升10%/11.5%/13%/14.5%/16%，造成的伤害无视目标15%/17.3%/19.5%/21.8%/24%风属性伤害抗性，持续16秒（普攻命中刷新→默认满覆盖）。；乘区=抗性；来源=raw/catalog正式原文 |
| `enemyWindResReduction` | 数据 | 官方中文/正式原文：装备者发动[强化特殊技]造成风属性伤害时获得 1 层：每层全队伤害 +12%/13.8%/15.6%/17.4%/19.2%、装备者额外 +8%/9.2%/10.4%/11.6%/12.8%，持续 40 秒、最多叠 2 层、重复触发刷新；拥有 2 层时全队攻击力 +10%/11.5%/13%/14.5%/16%，装备者造成的风属性伤害无视目标 10%/11.5%/13%/14.5%/16% 风属性抗性（全队唯一）。（2 层条件按默认满层建模：塞西莉亚唯一的付费强特每次 60 能量、循环内持续刷新）；乘区=抗性；来源=raw/catalog正式原文 |
| `enemyWindStunResReduction` | 结构 | 内部技术字段（非官方术语）：敌人风属性失衡抗性降低；乘区=失衡抗性；来源=src/types/catalog.ts；用户语义verified（模板机器推断，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `enemy{attribute}AnomalyResReduction` | 结构 | 内部技术字段（非官方术语）：属性异常抗性降低的数据模板键，不是可直接写入的具体字段；乘区=异常积蓄抗性；来源=字段读写结构 |
| `energyGainEfficiency` | 数据 | 官方中文/正式原文：能量获得效率提升 X%；乘区=资源/时间（非伤害乘区）；来源=正式原文（GAME_TERM_TO_CODE_FIELD.md:322） |
| `energyMax` | 结构 | 内部技术字段（非官方术语）：能量上限提升 X 点；乘区=无独立乘区（内部技术属性）；来源=src/types/catalog.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:327 |
| `energyRegen` | 数据 | 官方中文/正式原文：装备者的能量自动回复提升，按固定回能接入资源公式。；乘区=资源/时间（非伤害乘区）；来源=raw/catalog正式原文 |
| `energyRegenBonusFlat` | 数据 | 官方中文/正式原文：能量自动回复提升 X 点/秒；乘区=资源/时间（非伤害乘区）；来源=正式原文（GAME_TERM_TO_CODE_FIELD.md:321） |
| `energyRegenBonusPct` | 结构 | 内部技术字段（非官方术语）：能量自动回复提升 X%；乘区=资源/时间（非伤害乘区）；来源=src/types/catalog.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:320 |
| `energyRegenOutOfCombat` | 结构 | 内部技术字段（非官方术语）：局外能量自动回复总计（基础×局外加成），供回能转模读取；乘区=无独立乘区（内部技术属性）；来源=src/core/panel.ts:443；src/types/catalog.ts:78；内部术语/已核 |
| `etherAnomalyBuildUpEfficiency` | 结构 | 内部技术字段（非官方术语）：以太异常积蓄效率；乘区=异常积蓄效率；来源=src/types/catalog.ts；用户语义verified（非模板单键，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `etherAnomalyDurationBonusSeconds` | 结构 | 内部技术字段（非官方术语）：以太异常持续时间延长（秒）；乘区=异常时长；来源=src/types/catalog.ts；用户语义verified（模板机器推断，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `etherCritDmg` | 数据 | 用户确认中文（非raw/官方验证）：以太属性暴击伤害；乘区=直伤暴击（元素增量）；来源=raw正式原文与statDisplay/catalog键；用户语义verified（模板机器推断，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `etherDmg` | 数据 | 官方中文/正式原文：以太伤害提升 X%；乘区=直伤增伤；来源=正式原文（GAME_TERM_TO_CODE_FIELD.md:94） |
| `etherSharpDmg` | 结构 | 内部技术字段（非官方术语）：以太属性锐化增伤；乘区=锐化伤害；来源=src/utils/statMeta.ts；用户语义verified（模板机器推断，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `etherSheerDmg` | 数据 | 官方中文/正式原文：暴击率提升20%/23%/26%/29%/32%；装备者释放[强化特殊技]时角色获得[青溟同行]效果，最多叠加2层，持续15秒，进入战斗时直接获得2层，重复触发时刷新持续时间；每层[青溟同行]效果使装备者造成的以太伤害提升8%/9.2%/10.4%/11.6%/12.8%，[终结技]或[强化特殊技]造成的以太贯穿伤害提升10%/11.5%/13%/14.5%/16%。；乘区=贯穿伤害；来源=raw/catalog正式原文 |
| `finalDmgBonus` | 结构 | 内部技术字段（非官方术语）：最终伤害提升；乘区=最终伤害独立乘区；来源=src/types/catalog.ts；用户语义verified（非模板单键，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `fireAnomalyDurationBonusSeconds` | 结构 | 内部技术字段（非官方术语）：火属性异常持续时间延长（秒）；乘区=异常时长；来源=src/types/catalog.ts；用户语义verified（模板机器推断，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `fireCritDmg` | 数据 | 官方中文/正式原文：发动[快速支援]或[极限支援]时，装备者的冲击力提升25%/28.75%/32.5%/36.25%/40%，持续8秒；装备者的[普通攻击]命中敌人时，对目标施加一层[萎靡]，最多叠加20层，持续30秒，重复触发时刷新持续时间；队伍中任意角色攻击命中敌人时，目标每拥有一层[萎靡]，本次攻击中冰属性伤害和火属性伤害的暴击伤害提升1.5%/1.72%/1.95%/2.17%/2.4%，该效果全队唯一。；乘区=直伤暴击（元素增量）；来源=raw/catalog正式原文 |
| `fireDmg` | 数据 | 官方中文/正式原文：火属性伤害提升 X%；乘区=直伤增伤；来源=正式原文（GAME_TERM_TO_CODE_FIELD.md:91） |
| `fireSharpDmg` | 数据 | 官方中文/正式原文：装备者暴击率提升20%/22%/24%/26%/28%；发动[强化特殊技]或进入接战状态时，自身火属性伤害提升20%/23%/26%/29%/32%，火属性锐化伤害提升10%/11.5%/13%/14.5%/16%，持续25秒，重复触发刷新持续时间（默认满覆盖）。；乘区=锐化伤害；来源=raw/catalog正式原文 |
| `fireSheerDmg` | 数据 | 官方中文/正式原文：暴击率提升20%/23%/26%/29%/32%；装备者启动[强化特殊技]时，装备者造成的火属性贯穿伤害提升9%/10.35%/11.7%/13.05%/14.4%，最多2层，持续20秒，每层效果结算单独持续时间。；乘区=贯穿伤害；来源=raw/catalog正式原文 |
| `flashEnergyGainEfficiency` | 结构 | 内部技术字段（非官方术语）：闪能获得效率提升 X%；乘区=资源/时间（非伤害乘区）；来源=src/types/catalog.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:324 |
| `flashEnergyMax` | 结构 | 内部技术字段（非官方术语）：闪能上限；乘区=无独立乘区（内部技术属性）；来源=src/types/catalog.ts；用户语义verified（非模板单键，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `flashEnergyRegen` | 结构 | 内部技术字段（非官方术语）：闪能自动回复基础值；乘区=资源/时间（非伤害乘区）；来源=src/types/catalog.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:325 |
| `flashEnergyRegenBonusFlat` | 结构 | 内部技术字段（非官方术语）：闪能回复固定加成；乘区=资源/时间（非伤害乘区）；来源=src/types/catalog.ts；用户语义verified（非模板单键，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `flashEnergyRegenBonusPct` | 结构 | 内部技术字段（非官方术语）：闪能自动回复提升 X%；乘区=资源/时间（非伤害乘区）；来源=src/types/catalog.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:323 |
| `harumasaPotentialAtk` | 结构 | 内部技术字段（非官方术语）：悠真潜能攻击力内部折算值；乘区=无独立乘区（内部技术属性）；来源=src/mechanics/agents/harumasa.ts:191；内部术语/已核 |
| `healingAmount` | 结构 | 内部技术字段（非官方术语）：招式回血统计键；面板无直接读者，实际回血走resourceCalc/helpers；乘区=资源/时间（非伤害乘区）；来源=src/types/catalog.ts:265；内部术语/已核 |
| `hp` | 结构 | 内部技术字段（非官方术语）：命破贯穿力 = atk×系数 + hp×系数 + 贯穿力提升；乘区=伤害基底；来源=src/core/damageFormulaFields.ts |
| `hpBase` | 数据 | 用户确认中文（非raw/官方验证）：基础生命值；乘区=伤害基底（局外输入）；来源=raw正式原文与statDisplay/catalog键；用户语义verified（非模板单键，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `hugoEchoCoverage` | 结构 | 内部技术字段（非官方术语）：雨果 Echo 覆盖率内部值（代码机制名）；乘区=无独立乘区（内部技术属性）；来源=src/mechanics/agents/hugo.ts:167；内部术语/已核 |
| `hugoStunTeammateAtkBonus` | 结构 | 内部技术字段（非官方术语）：雨果失衡队友攻击力内部折算值；乘区=无独立乘区（内部技术属性）；来源=src/mechanics/agents/hugo.ts:160；内部术语/已核 |
| `iceCritDmg` | 数据 | 官方中文/正式原文：发动[快速支援]或[极限支援]时，装备者的冲击力提升25%/28.75%/32.5%/36.25%/40%，持续8秒；装备者的[普通攻击]命中敌人时，对目标施加一层[萎靡]，最多叠加20层，持续30秒，重复触发时刷新持续时间；队伍中任意角色攻击命中敌人时，目标每拥有一层[萎靡]，本次攻击中冰属性伤害和火属性伤害的暴击伤害提升1.5%/1.72%/1.95%/2.17%/2.4%，该效果全队唯一。；乘区=直伤暴击（元素增量）；来源=raw/catalog正式原文 |
| `iceDmg` | 数据 | 官方中文/正式原文：冰属性伤害提升 X%；乘区=直伤增伤；来源=正式原文（GAME_TERM_TO_CODE_FIELD.md:92） |
| `iceSharpDmg` | 结构 | 内部技术字段（非官方术语）：冰属性锐化增伤；乘区=锐化伤害；来源=src/utils/statMeta.ts；用户语义verified（模板机器推断，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `iceSheerDmg` | 数据 | 官方中文/正式原文：装备者暴击伤害提升48%；发动[强化特殊技]时，冰属性贯穿伤害提升8%，持续15秒，最多叠加3层，重复触发刷新持续时间（默认满3层）。；乘区=贯穿伤害；来源=raw/catalog正式原文 |
| `impact` | 数据 | 官方中文/正式原文：冲击力；乘区=资源/时间（非伤害乘区）；来源=raw/catalog正式原文（data/raw/_archive/nanoka_1391_live-3.3.json 原文“冲击力提升25点”；statDisplay=Impact）；消费=src/components/StatPanel.vue:136-148 以冲击力/100进入失衡区，失衡值提升另列；已核（官方/raw） |
| `impactFlat` | 数据 | 官方中文/正式原文：冲击力提升 X 点；乘区=资源/时间（非伤害乘区）；来源=正式原文（GAME_TERM_TO_CODE_FIELD.md:247） |
| `impactPct` | 数据 | 官方中文/正式原文：冲击力提升 X%；乘区=资源/时间（非伤害乘区）；来源=正式原文（GAME_TERM_TO_CODE_FIELD.md:246） |
| `inCombatAtkFlat` | 结构 | 内部技术字段（非官方术语）：攻击力提升 X 点；乘区=基础属性；来源=src/utils/statMeta.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:55 |
| `inCombatAtkPct` | 结构 | 内部技术字段（非官方术语）：攻击力提升 X%；乘区=基础属性；来源=src/utils/statMeta.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:54 |
| `inCombatDefFlat` | 结构 | 内部技术字段（非官方术语）：防御力提升 X 点；乘区=基础属性；来源=src/utils/statMeta.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:59 |
| `inCombatDefPct` | 数据 | 官方中文/正式原文：防御力提升 X%；乘区=基础属性；来源=正式原文（GAME_TERM_TO_CODE_FIELD.md:58） |
| `inCombatHpFlat` | 结构 | 内部技术字段（非官方术语）：生命值上限提升 X 点；乘区=基础属性；来源=src/utils/statMeta.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:57 |
| `inCombatHpPct` | 结构 | 内部技术字段（非官方术语）：生命值上限提升 X%；乘区=基础属性；来源=src/utils/statMeta.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:56 |
| `inCombatImpactFlat` | 结构 | 内部技术字段（非官方术语）：冲击力提升 X 点；乘区=失衡区；来源=src/utils/statMeta.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:247 |
| `inCombatImpactPct` | 结构 | 内部技术字段（非官方术语）：冲击力提升 X%；乘区=失衡区；来源=src/utils/statMeta.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:246 |
| `infectionZoneBonus` | 结构 | 内部技术字段（非官方术语）：浸染（风化）独立乘区；乘区=浸染独立乘区；来源=src/types/catalog.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:281 |
| `liuyinGoodReviewAtkBonus` | 结构 | 内部技术字段（非官方术语）：琉音“好评”攻击力内部折算值；乘区=无独立乘区（内部技术属性）；来源=src/mechanics/agents/liuyin.ts:219-233；内部术语/已核 |
| `lumifluxDmg` | 数据 | 官方中文/正式原文：辉光伤害提升 X%；乘区=无独立乘区（内部技术属性）；来源=正式原文（GAME_TERM_TO_CODE_FIELD.md:96） |
| `miyabiIceFlameCoverage` | 结构 | 内部技术字段（非官方术语）：雅 IceFlame 覆盖率内部值（代码机制名）；乘区=无独立乘区（内部技术属性）；来源=src/mechanics/agents/miyabi.ts:291,510；内部术语/已核 |
| `nonOperatingEnergyRegenFlat` | 数据 | 官方中文/正式原文：装备者局内冲击力、造成伤害无视火属性伤害抗性；非操作中角色时按非操作/合轴时间获得额外自动回能。；乘区=资源/时间（非伤害乘区）；来源=raw/catalog正式原文 |
| `outOfCombatAtkFlat` | 结构 | 内部技术字段（非官方术语）：攻击力提升 X 点；乘区=基础属性；来源=src/utils/statMeta.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:55 |
| `outOfCombatAtkPct` | 结构 | 内部技术字段（非官方术语）：攻击力提升 X%；乘区=基础属性；来源=src/utils/statMeta.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:54 |
| `outOfCombatDefFlat` | 结构 | 内部技术字段（非官方术语）：防御力提升 X 点；乘区=基础属性；来源=src/utils/statMeta.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:59 |
| `outOfCombatDefPct` | 结构 | 内部技术字段（非官方术语）：防御力提升 X%；乘区=基础属性；来源=src/utils/statMeta.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:58 |
| `outOfCombatHpFlat` | 结构 | 内部技术字段（非官方术语）：生命值上限提升 X 点；乘区=基础属性；来源=src/utils/statMeta.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:57 |
| `outOfCombatHpPct` | 结构 | 内部技术字段（非官方术语）：生命值上限提升 X%；乘区=基础属性；来源=src/utils/statMeta.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:56 |
| `outOfCombatImpactFlat` | 结构 | 内部技术字段（非官方术语）：冲击力提升 X 点；乘区=失衡区；来源=src/utils/statMeta.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:247 |
| `outOfCombatImpactPct` | 结构 | 内部技术字段（非官方术语）：冲击力提升 X%；乘区=失衡区；来源=src/utils/statMeta.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:246 |
| `penDmgBonus` | 结构 | 内部技术字段（非官方术语）：贯穿伤害提升 X%；乘区=贯穿伤害；来源=src/types/catalog.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:338 |
| `physicalAnomalyBuildUpEfficiency` | 结构 | 内部技术字段（非官方术语）：X 属性异常积蓄效率提升 X%；乘区=异常积蓄效率；来源=src/types/catalog.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:263 |
| `physicalAnomalyDurationBonusSeconds` | 结构 | 内部技术字段（非官方术语）：异常持续时间延长 X 秒；乘区=异常时长；来源=src/types/catalog.ts；中文行=GAME_TERM_TO_CODE_FIELD.md:284 |
| `physicalCritDmg` | 数据 | 用户确认中文（非raw/官方验证）：物理属性暴击伤害；乘区=直伤暴击（元素增量）；来源=raw正式原文与statDisplay/catalog键；用户语义verified（模板机器推断，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `physicalDmg` | 数据 | 官方中文/正式原文：物理伤害提升 X%；乘区=直伤增伤；来源=正式原文（GAME_TERM_TO_CODE_FIELD.md:90） |
| `physicalSharpDmg` | 结构 | 内部技术字段（非官方术语）：物理属性锐化增伤；乘区=锐化伤害；来源=src/utils/statMeta.ts；用户语义verified（模板机器推断，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `physicalSheerDmg` | 数据 | 官方中文/正式原文：暴击率提升20%/23%/26%/29%/32%；装备者发动[特殊技]时，装备者造成的物理贯穿伤害提升10%/11.5%/13%/14.5%/16%，最多叠加2层，持续30秒，重复触发时刷新时间。；乘区=贯穿伤害；来源=raw/catalog正式原文 |
| `piperMomentumStacks` | 结构 | 内部技术字段（非官方术语）：派派动力层数上限内部值；乘区=无独立乘区（内部技术属性）；来源=src/mechanics/agents/piper.ts:122；内部术语/已核 |
| `potentialLevel` | 结构 | 内部技术字段（非官方术语）：潜能等级输入参数（1..6）；乘区=无独立乘区（内部技术属性）；来源=src/types/catalog.ts:269-270；内部术语/已核 |
| `refringe` | 结构 | 内部技术字段（非官方术语）：异常虚拟面板的异化度展示值；乘区=无独立乘区（内部技术属性）；来源=src/types/catalog.ts:278-279；内部术语/已核 |
| `remielleCinema1SpecialVoidflareCount` | 数据 | 官方中文/正式原文：记录一命自身字段：特殊虚耀触发轮次、花羽轮舞额外喧响、耀变抗性降低。；乘区=无独立乘区（内部技术属性）；来源=raw/catalog正式原文 |
| `remielleCinema1SpecialVoidflareDamage` | 数据 | 官方中文/正式原文：记录一命自身字段：特殊虚耀触发轮次、花羽轮舞额外喧响、耀变抗性降低。；乘区=无独立乘区（内部技术属性）；来源=raw/catalog正式原文 |
| `remielleCinema4LuminizeMultiplierBonus` | 数据 | 官方中文/正式原文：记录四命耀变独立倍率提升与特殊虚耀额外触发轮次。；乘区=异常伤害区；来源=raw/catalog正式原文 |
| `remielleCinema4SpecialVoidflareRefillCount` | 数据 | 官方中文/正式原文：记录四命耀变独立倍率提升与特殊虚耀额外触发轮次。；乘区=无独立乘区（内部技术属性）；来源=raw/catalog正式原文 |
| `remielleCinema6FleetingGraceVoidflareTriggerMultiplier` | 数据 | 官方中文/正式原文：使用「普通攻击：虹之终幕」或「普通攻击：瞬逝优雅」时，耀变触发2次；特殊虚耀触发次数再次翻倍（1命+4命的2轮变为4轮）；「普通攻击：惊鸿」关联的虚耀触发次数翻倍。普攻第4段命中后获得3个特殊虚耀，这些特殊虚耀造成开局特殊虚耀25%的伤害。；乘区=无独立乘区（内部技术属性）；来源=raw/catalog正式原文 |
| `remielleCinema6SpecialVoidflareCount` | 数据 | 官方中文/正式原文：使用「普通攻击：虹之终幕」或「普通攻击：瞬逝优雅」时，耀变触发2次；特殊虚耀触发次数再次翻倍（1命+4命的2轮变为4轮）；「普通攻击：惊鸿」关联的虚耀触发次数翻倍。普攻第4段命中后获得3个特殊虚耀，这些特殊虚耀造成开局特殊虚耀25%的伤害。；乘区=无独立乘区（内部技术属性）；来源=raw/catalog正式原文 |
| `remielleCinema6SpecialVoidflareDamageRatio` | 数据 | 官方中文/正式原文：使用「普通攻击：虹之终幕」或「普通攻击：瞬逝优雅」时，耀变触发2次；特殊虚耀触发次数再次翻倍（1命+4命的2轮变为4轮）；「普通攻击：惊鸿」关联的虚耀触发次数翻倍。普攻第4段命中后获得3个特殊虚耀，这些特殊虚耀造成开局特殊虚耀25%的伤害。；乘区=无独立乘区（内部技术属性）；来源=raw/catalog正式原文 |
| `remielleFlowerFeatherDanceDecibelPerUse` | 数据 | 官方中文/正式原文：记录一命自身字段：特殊虚耀触发轮次、花羽轮舞额外喧响、耀变抗性降低。；乘区=无独立乘区（内部技术属性）；来源=raw/catalog正式原文 |
| `remielleLuminizeMultiplierBonus` | 数据 | 官方中文/正式原文：蕾米埃尔异化度等于自身异常精通的0.02%；耀变使用对应招式基础倍率，并使该倍率额外提升自身异常精通的0.2%。异化区和被动耀变倍率提升均按核心技满级接入。；乘区=异常伤害区；来源=raw/catalog正式原文 |
| `remielleRadiantTurnDazeBonusPct` | 结构 | 内部技术字段（非官方术语）：蕾米埃尔额外能力三档失衡提升百分比（0/6/12/35）；乘区=无独立乘区（内部技术属性）；来源=src/mechanics/agents/remielle.ts:464-486；内部术语/已核 |
| `remielleRefringeCoefficient` | 数据 | 官方中文/正式原文：蕾米埃尔异化度等于自身异常精通的0.02%；耀变使用对应招式基础倍率，并使该倍率额外提升自身异常精通的0.2%。异化区和被动耀变倍率提升均按核心技满级接入。；乘区=异常伤害区；来源=raw/catalog正式原文 |
| `remielleRefringeCoefficientBonusPct` | 数据 | 官方中文/正式原文：自动判定：队伍中异常角色数为3时启用。；乘区=异常伤害区；来源=raw/catalog正式原文 |
| `remielleSplitRounds` | 结构 | 内部技术字段（非官方术语）：蕾米埃尔拆分轮数设置值；乘区=无独立乘区（内部技术属性）；来源=src/mechanics/agents/remielle.ts:487-491；内部术语/已核 |
| `remielleTeammateDrops` | 结构 | 内部技术字段（非官方术语）：蕾米埃尔队友丢弃数配置表；乘区=无独立乘区（内部技术属性）；来源=src/mechanics/agents/remielle.ts:492-499；内部术语/已核 |
| `rinaCinema4EnergyRegen` | 结构 | 内部技术字段（非官方术语）：丽娜影画4双邦布在外回能折算值；乘区=无独立乘区（内部技术属性）；来源=src/mechanics/agents/rina.ts:290-296；内部术语/已核 |
| `rinaPotentialPenRatio` | 结构 | 内部技术字段（非官方术语）：丽娜潜能穿透率内部记录值；乘区=无独立乘区（内部技术属性）；来源=src/mechanics/agents/rina.ts:277-285；内部术语/已核 |
| `roaringRideBackstageEnergyRegen` | 结构 | 内部技术字段（非官方术语）：灼心摇壶后台回能旧兼容字段，新数据用backstageEnergyRegenFlat；乘区=资源/时间（非伤害乘区）；来源=src/types/catalog.ts:267-268；内部术语/已核 |
| `selfAssaultCritDmgBonus` | 结构 | 内部技术字段（非官方术语）：简自身强击暴击伤害增量，乱流不继承；乘区=异常暴击；来源=src/types/catalog.ts:145；内部术语/已核 |
| `sharpCritDmg` | 数据 | 官方中文/正式原文：锐暴伤害 X%；乘区=直伤暴击；来源=正式原文（GAME_TERM_TO_CODE_FIELD.md:73） |
| `sharpDmgBonus` | 数据 | 官方中文/正式原文：装备者暴击率大于等于50%时，暴击伤害提升30%，攻击造成的失衡值提升5%。装备者为[击破]角色时，发动[强化特殊技]或[连携技]会使全队角色造成的锐化伤害提升8%，持续25秒，重复触发时刷新持续时间，该效果全队唯一。；乘区=锐化伤害；来源=raw/catalog正式原文 |
| `sheerForce` | 数据 | 用户确认中文（非raw/官方验证）：贯穿力；乘区=贯穿力基底；来源=raw正式原文与statDisplay/catalog键；用户语义verified（非模板单键，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `shieldAppliedBonus` | 数据 | 官方中文/正式原文：装备者施加的护盾值提升；当前计算器不计算护盾量，字段仅显式留档，后续护盾公式需要接入。；乘区=资源/时间（非伤害乘区）；来源=raw/catalog正式原文 |
| `skillLevelBonus` | 数据 | 官方中文/正式原文：技能等级+2；乘区=无独立乘区（内部技术属性）；来源=正式原文（GAME_TERM_TO_CODE_FIELD.md:361） |
| `slot` | 结构 | 内部技术字段（非官方术语）：队伍槽位标识；乘区=无独立乘区（内部技术属性）；来源=src/types/catalog.ts |
| `stunBuildUpBonus` | 数据 | 官方中文/正式原文：造成的失衡值提升 X%；乘区=资源/时间（非伤害乘区）；来源=正式原文（GAME_TERM_TO_CODE_FIELD.md:248） |
| `stunDmgMultiplierBonusCapAlways` | 结构 | 内部技术字段（非官方术语）：失衡易伤倍率上限；乘区=失衡易伤/失衡抗性；来源=src/core/damageFormulaFields.ts |
| `stunDurationBonusSeconds` | 结构 | 内部技术字段（非官方术语）：失衡持续时间延长（秒）；乘区=无独立乘区（内部技术属性）；来源=src/types/catalog.ts；用户语义verified（非模板单键，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `timeSliceAssistDecibel` | 数据 | 官方中文/正式原文：闪避反击/强化特殊技/支援攻击/连携技触发固定喧响，并为装备者回复固定能量；资源池按现有动作次数近似结算。；乘区=资源/时间（非伤害乘区）；来源=raw/catalog正式原文 |
| `timeSliceChainDecibel` | 数据 | 官方中文/正式原文：闪避反击/强化特殊技/支援攻击/连携技触发固定喧响，并为装备者回复固定能量；资源池按现有动作次数近似结算。；乘区=资源/时间（非伤害乘区）；来源=raw/catalog正式原文 |
| `timeSliceDodgeCounterDecibel` | 数据 | 官方中文/正式原文：闪避反击/强化特殊技/支援攻击/连携技触发固定喧响，并为装备者回复固定能量；资源池按现有动作次数近似结算。；乘区=资源/时间（非伤害乘区）；来源=raw/catalog正式原文 |
| `timeSliceEnergyPerTrigger` | 数据 | 官方中文/正式原文：闪避反击/强化特殊技/支援攻击/连携技触发固定喧响，并为装备者回复固定能量；资源池按现有动作次数近似结算。；乘区=资源/时间（非伤害乘区）；来源=raw/catalog正式原文 |
| `timeSliceExSpecialDecibel` | 数据 | 官方中文/正式原文：闪避反击/强化特殊技/支援攻击/连携技触发固定喧响，并为装备者回复固定能量；资源池按现有动作次数近似结算。；乘区=资源/时间（非伤害乘区）；来源=raw/catalog正式原文 |
| `triggerAdditionalStunBuildUp` | 结构 | 内部技术字段（非官方术语）：扳机按超出暴击率整步折算的额外失衡值；乘区=无独立乘区（内部技术属性）；来源=src/mechanics/agents/trigger.ts:328-335；内部术语/已核 |
| `turbulenceDamageBonus` | 数据 | 官方中文/正式原文：装备者的异常精通提升70/80/90/100/110点；装备者发动[强化特殊技]造成风属性伤害时，自身造成的[乱流]和[风化]伤害提升7%/8%/9%/10%/11%。持续40秒，最多叠加2层，重复触发时刷新持续时间，同一招式内最多触发一次，拥有2层该效果时，全队代理人的异常精通提升60/69/78/87/96点，该效果全队唯一。；乘区=异常增伤；来源=raw/catalog正式原文 |
| `turbulenceResIgnore` | 结构 | 内部技术字段（非官方术语）：乱流抗性无视；乘区=异常结算；来源=src/core/damageFormulaFields.ts |
| `veilStunCapMult` | 结构 | 内部技术字段（非官方术语）：叶瞬光帷幕易伤封顶倍率（2.1/3.0）；乘区=无独立乘区（内部技术属性）；来源=src/mechanics/agents/yeshuguang.ts:856-875；内部术语/已核 |
| `veilStunVulnBase` | 结构 | 内部技术字段（非官方术语）：叶瞬光帷幕易伤在面板阶段预算的基数；乘区=无独立乘区（内部技术属性）；来源=src/mechanics/agents/yeshuguang.ts:839-875；内部术语/已核 |
| `velinaCinema2` | 结构 | 内部技术字段（非官方术语）：维琳娜影画2激活标记（0/1）；乘区=无独立乘区（内部技术属性）；来源=src/mechanics/agents/velina.ts:244；内部术语/已核 |
| `velinaCinema2CorrosionRate` | 结构 | 内部技术字段（非官方术语）：维琳娜影画2风蚀期望利用率滑块值；乘区=无独立乘区（内部技术属性）；来源=src/mechanics/agents/velina.ts:237-249；内部术语/已核 |
| `velinaCinema6` | 结构 | 内部技术字段（非官方术语）：维琳娜影画6激活标记（0/1）；乘区=无独立乘区（内部技术属性）；来源=src/mechanics/agents/velina.ts:245；内部术语/已核 |
| `vivianC4AtkBonus` | 结构 | 内部技术字段（非官方术语）：薇薇安影画4攻击力内部折算值；乘区=无独立乘区（内部技术属性）；来源=src/mechanics/agents/vivian.ts:495；内部术语/已核 |
| `windAnomalyDmgBonus` | 数据 | 官方中文/正式原文：X 属性异常伤害提升 X%；乘区=异常增伤；来源=正式原文（GAME_TERM_TO_CODE_FIELD.md:282） |
| `windAnomalyDurationBonusSeconds` | 结构 | 内部技术字段（非官方术语）：风化异常持续时间延长（秒）；乘区=异常时长；来源=src/types/catalog.ts；用户语义verified（非模板单键，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `windCritDmg` | 数据 | 用户确认中文（非raw/官方验证）：风属性暴击伤害；乘区=直伤暴击（元素增量）；来源=raw正式原文与statDisplay/catalog键；用户语义verified（模板机器推断，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `windDmg` | 数据 | 官方中文/正式原文：风属性伤害提升 X%；乘区=直伤增伤；来源=正式原文（GAME_TERM_TO_CODE_FIELD.md:95） |
| `windInfectionRate` | 结构 | 内部技术字段（非官方术语）：风化侵染覆盖率原值（0..1），由damagePanels盖章；乘区=无独立乘区（内部技术属性）；来源=src/types/catalog.ts:273-277；内部术语/已核 |
| `windSharpDmg` | 结构 | 内部技术字段（非官方术语）：风属性锐化增伤；乘区=锐化伤害；来源=src/utils/statMeta.ts；用户语义verified（模板机器推断，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `windSheerDmg` | 数据 | 用户确认中文（非raw/官方验证）：风属性贯穿伤害提升；乘区=贯穿伤害；来源=raw正式原文与statDisplay/catalog键；用户语义verified（模板机器推断，非raw/官方验证）；证据=用户确认@2026-12-09 |
| `zhaoCinema2SelfAtk` | 结构 | 内部技术字段（非官方术语）：zhao 影画2自身攻击力内部折算值（代码角色键）；乘区=无独立乘区（内部技术属性）；来源=src/mechanics/agents/zhao.ts:82；内部术语/已核 |
| `zhaoCoreCritRate` | 结构 | 内部技术字段（非官方术语）：zhao 核心技暴击率内部折算值（代码角色键）；乘区=无独立乘区（内部技术属性）；来源=src/mechanics/agents/zhao.ts:77；内部术语/已核 |
| `zhendouC4HpBonus` | 结构 | 内部技术字段（非官方术语）：真斗影画4生命值内部折算值；乘区=无独立乘区（内部技术属性）；来源=src/mechanics/agents/zhendou.ts:89；内部术语/已核 |
| `zhenyuanEnergyPerTrigger` | 数据 | 官方中文/正式原文：强化特殊技和终结技伤害提升；受伤/回血回能作为资源触发字段展示，具体触发次数需资源轴进一步配置。；乘区=资源/时间（非伤害乘区）；来源=raw/catalog正式原文 |
