# 招式释放分层复刻与逆向升级清单

> 唯一入口由 `ARCHITECTURE.md` 的任务决策树指向本清单。这里只规定协议、完成闸与停止条件；角色机制口径仍挂在活代码/原文，不写编年过程。

## 1. 固定输入，预测先行

1. 开工记录固定 HEAD、pack/日志路径、队伍、命座、配装、抗性与每个 derived/modeled/unknown 的来源。共享 HEAD 前进时不得 reset/rebase 或拿别的快照混算。
2. 先写预测值、证伪判据和触达测试，再读实测差分。实测与预测不符即回炉，不得就地改预测。
3. `predicted` 负责资源求解、赠行/变体、截断与伤害物化；`observed` 只提供有明确来源的复刻证据。不得用 observed 次数覆盖 predicted 资源求解。
4. 实测释放次数只取 `summary.actionCounts` 或同等明确 release 证据；hits、hit_split、rowCall 不得换算成按钮次数。

## 2. 六层完成闸

按下列顺序逐层验收；任一层红即停止下层归因。一个 brief 只处理一层或闭合一个机制，不在同一批混修多个角色/机制。

| 层 | 必查内容 | 通过判据 |
|---|---|---|
| 0 配置证据 | HEAD、队伍/命座/配装、敌方抗性、场景开关、provenance | 同一份配置快照；derived/modeled/unknown 可追溯，不用伤害反推配置 |
| 1 招式身份 | moveId 注册、真实变体、融合项、赠行、自定义行 | 只按 moveId/显式注册匹配；不按 name、null 或倍率接近归并 |
| 2 释放与次数 | 触发条件、supply/plan、释放单位、赠行归属 | observed/predicted 分离；release/hit/rowCall 不混用，unknown 不填 0 |
| 3 物化与截断 | final executions、truncationCuts、occurrence、非伤害理由 | countBefore ≥ countAfter ≥ 0；归零截断仍有证据；融合/重复 occurrence 不重复发行 ID |
| 4 单发与属性区 | perRelease/perSecond/perHit、倍率、属性区及分母单位 | 每条伤害行只归属一次；秒均/附伤事件不冒充 release；无伤害必须有显式理由 |
| 5 总伤守恒 | 同一 damagePoolRows/teamTotalDamage 快照、映射覆盖与残差 | 总量与逐行同源；unmapped/ambiguous/violation 明列，不用 overflow=0 或总伤吻合掩盖结构红 |

## 3. 四类次数账与歧义

- 每次释放分别记录 `supply`、`plan`、`beforeTruncation`、`final`，各自带 known/unknown/ambiguous、value 与 source。
- countUnit 至少区分 `release`、`hit`、`rowCall`、`fusedRelease`、`unknown`；融合次数不能当本体按钮次数。
- observed 模式保留 `predictedCounts` 作对照，但 observed final 不得从 predicted 回填。
- 同一 moveId 多 occurrence 无法分配聚合 observed 时，保留 unassigned/ambiguous 及全部候选、次数和金额；不得任意挂到第一条。
- `unknown`/`ambiguous` 不是 0，也不是可忽略行；它们必须进入报告与停止条件。

## 4. 归属与伤害事件

- 角色结算 owner、机制来源、招式身份是三个不同字段。`damage_owner_kind=enemy` 永远不得归到角色，即使 attacker 文本是角色。
- pack 派生字段与原始日志补全时，先逐行校验稳定身份（时间、skill、damage、attacker、hit_split）；不一致即失败，禁止跨快照拼标签。
- 无独立按钮执行的附伤进入 damageEvent：保留金额、触发数、来源和属性区，releaseCount 为 null/unknown，不伪造执行行。
- 已有专属直伤缺 moveId/owner 时优先修通用身份或重放行；不得调总伤、按名称硬别名或拿另一个招式抵扣。

## 5. 何时升级外部逆向

**触发条件必须同时成立**：

1. 本地原文/机制文本 + 数值 + 时间/buff span 证据仍无法归属；
2. 该 unknown 会影响招式/角色归属或总伤判断，而不只是无关展示缺口。

此时输出一个独立 `docs-local/<topic>-reverse-brief.md` 后停止猜测。brief 必须含原始日志路径、结构化样本与次数/金额、代表时间戳、已证伪方向及证据、希望外部逆向回答的少量问题；不得引导到某个未证实命座或角色。

**禁止**：把 owner 当来源、按总伤反推机制、按邻接招式分摊、为了闭合而调倍率/次数。没有新证据时保持 independent unknown，不反复询问用户。

本次唯一证据示例：Battle 43 的 105 条 owner=Ye、skill=null 事件在琉音/千夏方向被文本+数值+时间证伪后，产出 `docs-local/ye-added-attack-reverse-brief.md`；它只是协议示例，不是机制结论或编年记录。

## 6. 验证、报告与停止

- 默认只跑触达 `npm run test:scope -- <files>`；提交前跑 `npx vue-tsc -b` 并对拍父提交错误增量。不得擅自跑 check/full/curve。
- 真实复刻至少连续两次输出字节一致；记录 SHA、entries、predicted/observedOnly、unmapped、ambiguous、violation 与未覆盖场景。
- 反证必须覆盖：observed 不回填、hit≠release、重复 occurrence、非伤害显式理由、截断到 0、融合 ID 唯一、enemy/附伤不归角色释放。
- 报告写架构/API、实测闭合数、剩余 unknown/ambiguous、commit hash、文件路径、verifier/exit 与仅需用户裁决的游戏语义。
- 达到当前层判据即停止；跨模块契约、外部逆向或新机制另开 brief。禁止为“全绿”反拟合、改基线或继续扩散范围。
