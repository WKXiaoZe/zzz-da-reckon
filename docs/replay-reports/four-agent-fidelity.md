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
- B9/B10 的 1671 hits 分别为 632/518，但 1671 相关 casts 均为 0。只要 hits 证明出场而相关 casts 为 0，就判 **cast 观测缺失**：机会池 observed/predicted/residual 全为 null + observation；hits 只列 hit/rowCall 分布，绝不折算或补成 cast。B39/Attempt 使用同一判据，不得据此证伪机制。
