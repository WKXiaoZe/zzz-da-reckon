# 四人实战近似账：独立留出验证

## 留出前冻结预测（2026-12-03，读取 B32/B36 结果前写入）

校准集只允许 2026-12-02 Battle 35 与 2026-12-03 Battle 40；独立留出集冻结为 2026-12-02 Battle 32（Trigger C6）与 2026-12-02 Battle 36（Astra Yao C3）。以下公式和判据先验冻结，留出结果不得用于重调参数。

| 机制 | 冻结预测公式 | 类型 | 证伪条件 |
| --- | --- | --- | --- |
| Trigger normal 追击 cast | `count(resource=Trigger_Spirit, change=-3) × 2`；cast 参与同时认 `skill_id=1361008` 与 `other_skills` 中的 1361008 | derived | B32 的 cast 参与数不等于 `-3` 事件数 ×2；残差须保留，禁止改倍数迎合 |
| Trigger hell 追击 cast | `count(resource=Trigger_Spirit, change=-5) × 1`；cast 参与同时认 `skill_id/other_skills` 中的 1361020 | derived | B32 的 cast 参与数不等于 `-5` 事件数 ×1；时间关联仍属 unresolved |
| Trigger free 追击 cast | 自身主 `skill_id=1361010` cast 数 ×4×2 + 自身主 `skill_id=1361014` cast 数 ×6×2；1361021 的 cast 参与同样合并 `skill_id/other_skills` | derived | B32 的 1361021 参与数不等于该式；缺失 cast 不补零也不合成 |
| Astra Yao C3 的 C6 随想曲 | C3 不具备 C6 资格，预测 C6 选择的付费事件数与 C6 随想曲 hit 数均为 0；普通 `skill_id=1311004` 不得仅凭 id 归为 C6 | exact（命座资格） | B36 若出现可独立证明由 C6 产生的随想曲，则证伪；普通 1311004 本身不是证伪证据 |
| Astra Yao C6 状态机 | 首个 -25 付费事件立即可选，无初始 10 秒等待；之后仅当选 `t >= lastSelected + 10s` | derived | 同夹具付费序列若首事件未被选，或 10 秒内重复被选、满 10 秒反未被选，则证伪 |

伤害口径：没有引擎对**同一日志夹具**逐击预测时，`predictedDamage=null`、机制伤害项标为 `unresolved`。`after_only` / `unproven` 存档不得用于逐击伤害验收；观测伤害只按 `skill_id` 汇总 hit，hit 不得当 cast。缺观测写 `unknown/null`，不填 0。

分类口径：`observation`（日志/cast 缺失或关联不足）、`clock`（时间轴/冷却关联）、`environment`（存档、敌我环境未夹证）、`mechanic`（同夹具机制公式被证伪）、`implementation`（解码或 CLI 字段实现差异）。无法唯一归因时标 `unresolved`，列出候选分类，不伪造确定根因。

后续实测残差、校准锚与采集协议将在冻结后追加，不回改本节。

## Secilia 追加留出预测（读取指定场结果前冻结）

收到盘点修正后，原“build roster 未出现”只记为 **build 缺证据**，撤回任何“1671 无日志”的推断。角色发现必须取 build / casts / resourceEvents / hits / buffSpans 并集；build 是否列出与是否有事件日志分列。casts 不用 member 定身份，只用边界明确的七位 `skill_id/other_skills`；1671 在 casts 中只接受生产模块已知 moveId，hits 中还须由 `damage_owner_id=1671` 或 Secilia attacker 实体互证，不能接受任意数字子串。

- 开发/校准场：2026-11-30 Battle 9、Battle 10。
- 新增独立留出：2026-12-03 Battle 39。
- 额外未调参稳健性场：2026-12-03 Attempt 1、Attempt 2；样本不足只如实报告，不外推。

| Secilia 机制 | 冻结预测/判据 | 类型 | 误差来源、边界与证伪 |
| --- | --- | --- | --- |
| 强特01给追加机会 | `predictedFullChances = 2 × castInvolvement(1671011)`；观测消耗 = `castInvolvement(1671014) + hits(1671006/1671007/1671008/1671009/1671025)`，每段协同各耗 1 | derived（次数来源）+ approximate（默认全用完） | `observedConsumed > predictedFullChances` 证伪次数来源或日志归属；小于等于只允许解释为未用完/日志缺失，不能反推全局覆盖率。战斗结束、融合 cast、漏 hit 都会形成残差 |
| 个人资源上限 | 只对语义已明确的 `Note.balance_after` 检查 `max <= 5`；`BackUp_Note` 语义未独立确认，不套用此上限 | approximate | `Note.balance_after > 5` 证伪“上限=5”或字段语义；缺 Note 时 observed=null，不填 0。资源事件丢写、开局继承是误差来源 |
| 资源获取逐源账 | 强特01 +2、追加命中 +1、协同每段 +1、连携 +1、终结 +2；没有显式父子/source 时 predicted=null，不把 Note 总增量硬分摊给招式 | unresolved | 采集显式 source/父子 ID 后才能闭合；不得以总资源反推机制 |
| 副歌与200%附伤 | 生产按覆盖率和全局失衡窗口近似；无同夹具逐事件 chorus 状态及合成伤害载体时 observed/predictedDamage=null | approximate / unresolved | `1671_spend_bonus` 是生产合成 id，不得冒充日志 skill_id；需 chorus 状态、重击父子与附伤 ID 才能逐击验收 |

上述 Secilia 公式一经读取指定场结果即冻结，残差只用于分类与采集协议，不重调倍数、上限或覆盖参数。

### 开发场校准修订（尚未读取 B39 / Attempt 1 / Attempt 2）

- B9：19.778→21.8，Note `balance_after` 5→6；23.808 BackUp_Note +1。B10：10.783 到 6；12.832 转入 BackUp。两场 Note max=6，BackUp max=1/4；632+518 条 1671 hits 的 `attacker_stats` 全 null，MaxNote 无观测。
- 因而上一节“Note≤5”是**被开发场证伪的生产近似**，保留作否决记录，不得用于留出。自本段起、且在任何 B39/Attempt 结果读取前，冻结新模型：**主动 Note 到 6 后可暂存 BackUp_Note**；主动 Note 上限 6 仅为 derived（由“到6后暂存”推得），真实硬上限是否 >6 仍 unknown。BackUp_Note 不套 6，残差仍只检查 `max(Note.balance_after)-6`，>0 证伪该派生模型或字段映射。
- B9/B10 的原始转述为 632/518；随后开发场实读校正为 **B9=518、B10=632**，两场均 1671 相关 casts=0。只要 hits 证明出场而相关 casts 为 0，就判 **cast 观测缺失**：机会池 observed/predicted/residual 全为 null + observation；hits 只列 hit/rowCall 分布，绝不折算或补成 cast。B39/Attempt 使用同一判据，不得据此证伪机制。

## 实现口径校正与可复用工作流

新脚本 scripts/replay-four-agent-fidelity.mjs 导出 discover、collectMoveDistribution、predictAstraC6PaidTimes、analyzeFourAgentFidelity，复用 scripts/lib/support-replay-evidence.mjs 的 decodeSupportTable / deriveSupportReplayEvidence。长期口径已用 @fact + ⟳复核 钉在 discover 与 analyzeFourAgentFidelity 旁。

1. discover 取 build / casts / resourceEvents / hits / buffSpans 并集。buildListed 独立识别 String(buildRow.agent_id)，member 本地化不妨碍 ID 命中。
2. casts 不用 member 定身份，只接受边界完整的七位 skill_id/other_skills。Secilia 的未知 hit 招式必须由已知招式、Secilia attack_tags 或同一 attacker 实体的已知 1671 记录互证；孤立数字/前缀拒绝。
3. **raw hit rows 始终只是原始命中行，不是段数，也不是 cast。** 预审后删除了“raw hit rows 可直接当协同段数”的实现：没有显式段账时机会 observed/residual=null；若 hits 证明出场而相关 casts=0，连 prediction 也为 null。这是观测口径收紧，不是读取留出后重调参数。
4. residual=observed−predicted；缺观测为 null。伤害按 skill_id 分列 damage_unrounded（再退化 damage_final/damage），unknown skill_id 单独列，不用总伤比代替机制。

### 盘点修正：build-only 0 场 → 五源 7 场

本次运行时目录实扫 286 份 combat-log.json（旧上下文名为 285；这里只报告当前实扫数）。七场 Secilia 的 buildListed 全为 false，因此旧“build roster 无 1671”结论正式撤回。

| 场次 | buildListed | related cast rows | raw hit rows |
| --- | --- | --- | --- |
| 2026-11-30 Battle 9 | false | 0 | 518 |
| 2026-11-30 Battle 10 | false | 0 | 632 |
| 2026-12-01 Battle 11 | false | 0 | 167 |
| 2026-12-02 Battle 32 | false | 0 | 570 |
| 2026-12-03 Attempt 1 | false | 0 | 201 |
| 2026-12-03 Attempt 2 | false | 0 | 53 |
| 2026-12-03 Battle 39 | false | 0 | 154 |

青衣五源发现仅 2026-12-02 Battle 35 一场（67 cast rows / 595 raw hit rows），没有独立留出。B32 的 Secilia 是原 Trigger 留出中的伴随发现，不冒充预注册 Secilia 留出；严格 Secilia 留出是 B39，Attempt 1/2 只作追加稳健性。

## 校准锚（不用于留出调参）

| 场次 | 实测锚 | 结论边界 |
| --- | --- | --- |
| B35 / Qingyi C6 | 电压消耗 10、闪络 span 15、护盾事件 18；C4 Energy +5 共 9 次/45，9 次同刻护盾全匹配 | C4 有效刷新覆盖是该局操作向量，不设全局 0.5，更不得反推总伤；无 1251 留出 |
| B40 / Trigger C6 | 绝意消耗 117；normal 46/48=−2，hell 8/9=−1，free 59/76=−17 | 缺 cast 与机制误差不能唯一分开；不作倍数修正 |
| B40 / Astra C6 | 27 次 -25 付费，首次+10s 状态机选 12，C6 hit 12，匹配 12，残差 0 | 仅该校准场闭合次数/时序，不是伤害验收 |
| B9 / Secilia | raw hit rows 518、related casts 0；Note max=6、BackUp max=1 | 原上限 5 被证伪；casts 是 observation missing |
| B10 / Secilia | raw hit rows 632、related casts 0；Note max=6、BackUp max=4 | 到 6 后暂存支持 derived 6；真实硬 MaxNote 无直接观测 |

## 严格留出残差

分类使用 observation / clock / environment / mechanic / implementation；多候选时 CLI 保留 candidateClassifications，不伪造唯一根因。

| 场次 / 机制 | kind | observed | predicted | residual | 分类与适用边界 |
| --- | --- | --- | --- | --- | --- |
| B32 Trigger normal | derived | 50 | 26×2=52 | -2 | observation/mechanic 候选；无父子 ID |
| B32 Trigger hell | derived | 12 | 13×1=13 | -1 | observation/clock/mechanic 候选；延迟未闭合 |
| B32 Trigger free | derived | 56 | 5×4×2+2×6×2=64 | -8 | observation/mechanic 候选；不由 hits 补 cast |
| B32 Trigger C6 子弹 | unresolved | null | 5+floor(143/25)=10 | null | 合成生产行无日志 bullet 事件，observed 不填 0 |
| B36 Astra C3 → C6 随想曲 | exact（资格） | 0 | 0 | 0 | 25 次付费不制造 C6；raw 1311004 hits=0 另列 |
| B36 Astra raw 1311004 | unresolved | 0 | null | null | skill_id 本身不作 C6 归属证据 |
| B39 Secilia 追加机会 | unresolved | null | null | null | 154 raw hit rows 证明出场、related casts=0 ⇒ observation missing |
| B39 Secilia 主动 Note 上界 | derived | max=3 | 6（上界） | -3 | 满足≤6，不证明到6暂存；BackUp_Note=null，真实硬上限 unknown |
| B39 Secilia Note 逐源 | unresolved | positive total=6 | null | null | 无 source/父子 ID，不按总量反推 |

追加稳健性：Attempt 1/2 均为 bracketed-identical，Note max=5、对上界6残差−1，related casts=0 ⇒ 机会账 null。Attempt 1 有 BackUp max=4，Attempt 2 无 BackUp_Note；样本未触及6的场不能验证溢出。即便 build bracketed，仍无同夹具引擎逐击预测，所以 predictedDamage=null、禁止逐击伤验。

### B32 move 级分布

伤害只是观测值；所有 predictedDamage=null。B32 build=unproven。Trigger 总观测伤害 10,341,596.61；下表 cast 三列依次是 primary / fused / 总参与。

| skill_id | casts primary/fused/total | raw hit rows | observed damage |
| --- | --- | --- | --- |
| 1361001 | 2 / 0 / 2 | 2 | 17,800.15 |
| 1361003 | 5 / 0 / 5 | 13 | 157,339.69 |
| 1361005 | 3 / 0 / 3 | 23 | 121,323.04 |
| 1361007 | 3 / 0 / 3 | 9 | 143,559.22 |
| 1361008 | 46 / 4 / 50 | 147 | 1,296,543.27 |
| 1361009 | 2 / 0 / 2 | 8 | 96,697.92 |
| 1361010 | 5 / 0 / 5 | 35 | 1,593,157.05 |
| 1361014 | 2 / 0 / 2 | 10 | 1,376,422.51 |
| 1361015 | 7 / 0 / 7 | 20 | 360,888.11 |
| 1361019 | 3 / 0 / 3 | 27 | 542,966.13 |
| 1361020 | 11 / 1 / 12 | 109 | 468,205.26 |
| 1361021 | 50 / 6 / 56 | 167 | 1,413,264.61 |
| 1361022 | 0 / 11 / 11 | 36 | 296,587.25 |
| unknown | 0 / 0 / 0 | 21 | 2,456,842.40 |

B32 Secilia 是伴随证据，build 未列；总观测伤害 7,587,876.96。cast=0 表示采集缺失，不表示真实零施放。

| skill_id | casts primary/fused/total | raw hit rows | observed damage |
| --- | --- | --- | --- |
| 1671001 | 0 / 0 / 0 | 3 | 19,222.92 |
| 1671002 | 0 / 0 / 0 | 2 | 16,498.21 |
| 1671006 | 0 / 0 / 0 | 19 | 52,857.18 |
| 1671007 | 0 / 0 / 0 | 11 | 32,738.02 |
| 1671008 | 0 / 0 / 0 | 27 | 74,874.46 |
| 1671009 | 0 / 0 / 0 | 77 | 140,087.75 |
| 1671010 | 0 / 0 / 0 | 2 | 30,163.40 |
| 1671011 | 0 / 0 / 0 | 20 | 620,514.14 |
| 1671012 | 0 / 0 / 0 | 51 | 606,511.98 |
| 1671013 | 0 / 0 / 0 | 23 | 1,280,388.93 |
| 1671014 | 0 / 0 / 0 | 242 | 3,603,590.62 |
| 1671018 | 0 / 0 / 0 | 15 | 365,131.89 |
| 1671023 | 0 / 0 / 0 | 12 | 366,128.85 |
| 1671025 | 0 / 0 / 0 | 66 | 379,168.62 |

### B36 move 级分布

B36 build=after_only，禁止逐击伤验。Astra 总观测伤害 2,858,432.16；all predictedDamage=null。

| skill_id | casts primary/fused/total | raw hit rows | observed damage |
| --- | --- | --- | --- |
| 1311005 | 1 / 1 / 2 | 2 | 25,684.88 |
| 1311006 | 1 / 5 / 6 | 6 | 63,003.68 |
| 1311008 | 16 / 3 / 19 | 76 | 730,062.30 |
| 1311013 | 2 / 0 / 2 | 8 | 655,955.34 |
| unknown | 0 / 0 / 0 | 257 | 1,383,725.96 |

### B39 move 级分布

B39 build=before_only，同样不能逐击伤验。Secilia 总观测伤害 2,949,497.75；related casts=0 是 observation missing，raw hit rows 不是段数。

| skill_id | casts primary/fused/total | raw hit rows | observed damage |
| --- | --- | --- | --- |
| 1671006 | 0 / 0 / 0 | 6 | 31,311.58 |
| 1671007 | 0 / 0 / 0 | 5 | 24,557.02 |
| 1671008 | 0 / 0 / 0 | 10 | 41,182.31 |
| 1671009 | 0 / 0 / 0 | 35 | 94,083.26 |
| 1671011 | 0 / 0 / 0 | 5 | 169,223.48 |
| 1671012 | 0 / 0 / 0 | 45 | 1,147,938.50 |
| 1671013 | 0 / 0 / 0 | 6 | 936,497.37 |
| 1671014 | 0 / 0 / 0 | 12 | 167,122.20 |
| 1671023 | 0 / 0 / 0 | 6 | 164,870.11 |
| 1671025 | 0 / 0 / 0 | 24 | 172,711.92 |

## 四人逐项近似清单与代码锚

| 角色 | 生产模块 / decoder 锚 | exact / derived | approximate / unresolved、误差源与证伪条件 |
| --- | --- | --- | --- |
| 青衣 1251 | src/mechanics/agents/qingyi.ts#qingyiMechanic（C4 bonusEnergy）；#computeLoopRates；scripts/lib/support-replay-evidence.mjs#deriveQingyiReplayEvidence | C4 每次 +5、10s CD 是原文派生输入；B35 同刻匹配为观测 | 机会上限×有效刷新覆盖、每失衡2轮醉花和一煞循环是 approximate；误差来自旧护盾存续、操作覆盖与全局失衡账。显式护盾/闪络状态矛盾即证伪。无留出，不能宣称实战拟合通过 |
| 耀嘉音 1311 | src/mechanics/agents/yaojiayin.ts#computeYaojiayinTremolos；support-replay-evidence.mjs#deriveYaojiayinReplayEvidence | C3 无 C6 为 exact；C6 首次立即+10s 为 derived，B40=12/12 | 付费震音≈精准支援、整局机会/CD 上限为 approximate；动画与逐次入场时点为 clock，逐击伤 unresolved。C6 独立归属、首事件/10s 边界或同夹具状态序列可证伪 |
| 扳机 1361 | src/mechanics/agents/trigger.ts#computeTriggerCycle、#buildTriggerExecutions；support-replay-evidence.mjs#deriveTriggerReplayEvidence | normal=-3×2、hell=-5×1、free=自身EX×4×2+Ult×6×2 为冻结 derived | CD吃满、冥狱队友来源限速、绝意按需、C6库存交错为 approximate；日志缺cast/变延迟/合成子弹为 observation/unresolved。显式trigger→cast父子与真实bullet流才能区分 observation 与 mechanic |
| 塞西莉亚 1671 | src/mechanics/agents/secilia.ts#computeSeciliaCycle、#patchSeciliaExecutions、#seciliaNextRoundFeedback；replay-four-agent-fidelity.mjs#discover、#seciliaMechanisms | EX01给2机会是 derived；主动Note=6仅由B9/B10溢出行为 derived | 30s增益满覆盖、前奏/副歌覆盖、机会分配、全局失衡占比附伤为 approximate；真实硬上限、raw hits对应段数、BackUp语义、逐源Note与伤害均 unresolved。Note>6可证伪主动上界；缺casts不能证伪机制 |

共用 decoder 锚：scripts/lib/support-replay-evidence.mjs#decodeSupportTable 只翻译字典列；#deriveBuildEvidence 区分 bracketed-identical / after_only / before_only / unproven；新脚本 #collectMoveDistribution 将 primary cast、fused cast、raw hit rows 与观测伤害分列。

## B13 与覆盖边界

“B13 无 casts”必须带日期，不能全局概括：2026-11-19、2026-11-24、2026-11-29 的 Battle 13 都没有 casts 表（castRows=null）；2026-12-01 Battle 13 有 casts 表且162行。2026-12-02 没有 Battle 13 文件。CLI 对缺表输出 null，不把缺失写成0。

本报告不是全队真实度验收：1671 build 七场全漏列；1251 无留出；Secilia 严格留出只有 B39，Attempts样本未都触及溢出；没有引擎同夹具逐击预测。未做 full / curve / check，未改全局系数，未用总伤反推机制。

## 真正缺口的短采集协议

| 缺口 | 设置与次数 | 必须采集 | 预期判据 / 证伪 |
| --- | --- | --- | --- |
| **一次合并局：Trigger cast/20s限次 + Secilia全状态缺口** | C6 Trigger+C0 Secilia+可重击队友，训练场/长局1局（目标180s）；进场能量≤40，先做EX01连发及攻击命中/闪避/突击各自的<5s、<8s与≥CD对；Note=4、6各开EX2，窗内终结一次、窗外再一次，20s内做3次耗点重击，协同持续>5s，并触发一次可控局内暴击率变化 | 前后同SHA存档、初始Energy、局外/局内暴击面板、EX01/EX02命中与30s/40s窗口、Note/BackUp_Note、前奏source/段事件、Coop起止、Trigger_Spirit、双方后台casts、trigger→cast父子ID/时戳；缺字段就逆向entity↔agent、MaxNote、sourceHitWindows | 能量40→60而非100；Note到6后转BackUp且4/6点窗口15s/20s，同次满资源+失衡只1次EX2；<各自CD不追加、≥CD追加，协同<5s不重启；零EX无30/45暴伤与25易伤，EX1后按30s/40s退出，攻击加成跟随局外或局内暴击只能二选一；耗点重击能触发冥狱且同类20s≤2，Trigger normal=−3×2、hell=−5×1、free=EX×8+Ult×12；完整父子下仍不符才归mechanic |
| Astra C6归属与CD | 同队C3、C6各3局；C3每局≥10次付费，C6每局≥35s并安排<10s与≥10s付费对 | Energy −25、精准支援事件、1311004 mechanism_id/branch/owner | C3的C6归属=0；C6首事件即选、<10s不重复、≥10s首个可选；普通1311004不得替代归属 |
| Qingyi C4有效刷新 | C4+，旧护盾存续/已消失各3对，另做2次<10s刷新；后续间隔>10s | 护盾create/destroy/refresh、闪络enter/exit、Energy写与CD状态 | 旧盾存续且>10s每次+5；旧盾消失或<10s不触发C4；反例直接证伪状态机/覆盖解释 |
| Secilia补充可重复性（仅合并局未触及对应状态时） | 与原合并局同设置追加1局，只重复未触发的Note=6/BackUp、两类前奏CD或15s/20s窗口，不整局重打 | 同上，只采缺失段 | 未闭合项必须出现互斥结果；已闭合项不重复采集，Note>6仍可随时证伪derived主动上界 |
| 同夹具逐击伤验 | 四人各至少1局，战前/战后同SHA存档夹证；固定敌人与配装 | exact fixture输入、引擎逐击predictedDamage、日志skill_id/owner映射 | bracketed-identical且预测存在后才比较逐skill残差；否则保持null/unresolved，不用总伤比放行 |

## 验证记录

三次严格留出 CLI 均 exit 0：

~~~text
node scripts/replay-four-agent-fidelity.mjs '/mnt/f/3.2/Combat Logs/2026-12-02/Battle 32/combat-log.json'
node scripts/replay-four-agent-fidelity.mjs '/mnt/f/3.2/Combat Logs/2026-12-02/Battle 36/combat-log.json'
node scripts/replay-four-agent-fidelity.mjs '/mnt/f/3.2/Combat Logs/2026-12-03/Battle 39/combat-log.json'
~~~

总工最终集成 scope（ decoder 零 cast 伪闭合修正后）：

~~~text
npm run test:scope -- src/scripts/__tests__/supportReplayEvidence.test.ts src/scripts/__tests__/fourAgentFidelity.test.ts src/mechanics/__tests__/secilia.test.ts src/mechanics/__tests__/seciliaPipeline.test.ts src/composables/__tests__/backstageAxisVulnCc391.test.ts src/mechanics/__tests__/trigger.test.ts src/mechanics/__tests__/cooldown.test.ts
Test Files  7 passed (7)
Tests       92 passed (92)
Duration    11.96s
~~~

同轮重跑 B32/B36/B39 CLI 均 exit 0，以上残差未变；move/机制中的 predictedDamage 条目分别为 3/2/2 个，全部 null。随后 npx vue-tsc -b：本方路径 0 错误；工作区其余并行 WIP 错误不在本报告改动范围，干净提交与父提交的错误数对拍记录在总工报告。

## 第2轮：对照账、显式父子与逐击入口（2026-12-04）

本轮只改8个仓库路径：1361生产/测试、1671生产/两份测试、四人CLI/测试及本报告。未改panelPhases、runReplayAdapter、COMBAT_RECONCILE或其他并行WIP；未回改首轮冻结预测和留出校准。

### 1361低供给只做双分支对照

同一输入180s/C0/狙击上限2/队友强特10，resolveSupply=50；生产仍保留normal-first approximate，prioritySemantics=unresolved。执行账只表示生产聚合计数，不是日志cast或逐事件ID。

| 分支 | normalPaid | hell | resolveSpent | 1361008 / 1361020 / 1361022 |
| --- | ---: | ---: | ---: | --- |
| normal-first（现生产） | 16 | 0 | 48 | 32 / 0 / 0 |
| hell-first（对照） | 0 | 10 | 50 | 0 / 30 / 10 |

充分供给C0=60/180、C1=90/270及免费EX/Ult不变。resolveSpentBySource与三moveId执行账同源；聚合输入固定lineageStatus=unresolved_aggregate_input，父子ID和时间戳为null。

最短判别步骤：制造普通与冥狱同时可支付、余额只够一种的逐次事件对，采Trigger_Spirit扣账、trigger_event_id/source_move_id及parent_trigger_id；若冥狱先于本可支付普通扣费，normal-first被证伪。未获该证据前不得把任一对照分支升为真实优先级。

### 1671机会、五段、逐源Note与CD对照

生产纯函数新增chanceLedger、coopSegmentsByMoveId、noteGainBySource与followCooldownComparison，执行行直接消费五段账。实测EX01=8/EX2=2/连携4/终结3/180s/双覆盖1：机会16=追加3+协同12+未用1；五段=3/3/2/2/2；Note来源EX01/连携/终结/追加/协同=16/4/6/3/12，合计41=resourceGain=消耗18+清空0+期末持有6+暂存17。

CD实测EX01=10、其余0、6s：8s单源cap=1、5s单源cap=2；两类均可触发场景中sharedCD(保守8s)=1、independentCD=3，生产仍采用8s实际追加1，cooldownSemantics=unresolved且generalMixedSourceCap=null。最短判别仍是同场分别做命中与闪避/突击的<5s、5–8s、≥8s配对：前一类后5–8s内后一类是否追加可区分共享/独立；没有逐事件来源前不选择任一语义。

### 显式父子和来源账：近似与exact分列

四人CLI接入可选deriveTriggerCastParentEvidence；稳定trigger_event_id/cast_event_id/parent_trigger_id/owner_entity齐全才给exact linked。B32实测normal status=unresolved、linked=null、residual=null，旧总账仍50/52=-2、12/13=-1、56/64=-8。旧time_s邻近只列approximate，缺键不填0。若外部decoder尚不可用，CLI明确implementation/unavailable并保持原近似。

1671 CLI接通既有opportunityPool与segmentEvidence：raw cast参与、provableSegmentGroups、explicitOpportunityLineage和resource_source_event_id账分列；raw hit rows始终不补段。B39仍observed/predicted/residual全null。

attached_this_tick只用于approximate逆向诊断，不作为稳定来源闭环；同刻Note+/BackUp-恢复先剔除，EX01候选的predicted/residual永远null，未知正写不摊给招式。

| 场次 | 外部正写（剔除恢复） | 恢复剔除 | EX01/NoteAdd标记候选 | 未归因 | 结论 |
| --- | ---: | ---: | ---: | ---: | --- |
| B32 Secilia伴随 | 30 | 16 | 8（4组） | 22 | approximate；exact来源仍unresolved |
| B39 Secilia留出 | 6 | 0 | 4（2组） | 2 | approximate；机会null，Note上界3-6=-3 |

### 同夹具逐击预测入口与当前拒绝门

CLI新增可选--hit-fixture <per-agent-inputs.json>，动态加载four-agent-hit-prediction；无夹具或decoder时不改变原行为。每个agent只有预测器eligible、至少一条owned hit且每条predicted.final均为数值，才由逐击值派生该agent predictedDamage；缺任一hit/数值即整体null。逐击行是权威，不用队总伤或全局系数替代。

B39以最小1671输入实际跑通该入口，exit 0；因log.battle/log.sha256、build.bracketed/targetRoster/skillLevels、singleHitIdentity.owner、strictAdapter及敌人kind/defense/bodySize证据门未过，eligible=false、accepted=false、predictedDamage=null。当前没有四人可放行数值逐击预测，不能把“入口已接”写成“伤验已通过”。

1251仍只有B35、无独立留出；1311 C6仍只有B40校准，B36只证明C3资格0/0，二者不得宣称留出闭合。30s/40s面板窗口仍保持原满覆盖近似；hand_back依赖为AgentTeamPanelEffectInput.sourceHitWindows至少含sourceSlot/moveId/lastHitAt/currentCombatTime，且能区分空数组与unavailable，由panelPhases/types/runReplayAdapter所属队列接入。另一个声明依赖是replay-four-agent-fidelity.d.mts：hitPredictions/hitPredictionGate尚未在本轮Boundary内补型，动态JS测试入口显式as any，后续由该声明所属队列同步。

### 第2轮验证

最终触达scope：

~~~text
npm run test:scope -- src/scripts/__tests__/fourAgentFidelity.test.ts src/mechanics/__tests__/trigger.test.ts src/mechanics/__tests__/secilia.test.ts src/mechanics/__tests__/seciliaPipeline.test.ts
Test Files  4 passed (4)
Tests       72 passed (72)
Duration    5.40s
~~~

测试前后HEAD=8c93d5cf、support decoder SHA-256均为49e467ad8ccf84454f38500eeb6317514c0dfdbdf51e0bbb2fa883a5fc4e83dd；git diff --check通过。B32/B36/B39默认CLI均exit 0，留出残差如上；B39 --hit-fixture入口也exit 0且拒绝伤验。提交前在HEAD=09417fbd分别建立干净父提交/8路径候选worktree并跑npx vue-tsc -b：父9个error TS、候选9个，本方新增0；Secilia/Trigger的ModuleFeedback旧错仅行号移动。未跑full/curve/check，未改全局伤害系数。
