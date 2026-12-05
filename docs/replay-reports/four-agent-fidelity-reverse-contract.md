STATUS: done
# 四人拟真：x72 交付后的最短决策

## 决策

**现在不让用户打一局。** 第 108 条部署后的 B42 已证明能录最小原始短局；在同一部署上再打一局，普通短局只会重复已有 raw 样本，定向操作也会产生新场景，但缺失的原生 cast/关联字段仍使判别结果不能过现有证据门。

最短有序步骤是：

1. **直接用现有样本**：只关闭下述通用字段/部署 smoke 子门；四人逐击伤验、原生 cast/hit 窗口、精确父子机制门新增通过数为 **0**。
2. **逆向补一个新部署**：不是只部署 dirty summarize 和新命名表；同一部署还必须补原生采集字段，部署后由逆向侧自录含 1671、1361 的最小 smoke。
3. **继续机制对照**：对新包原样运行现有资格门及 Trigger 双分支、Secilia CD 对照，不改留出、不调参数。
4. **条件性用户短局**：仅当部署后 smoke 没覆盖判别事件对时，按文末短协议补缺失事件；不要求四人全部重打。

新增需要用户裁决的游戏语义：**无**。Trigger 支付优先级、Secilia 两类追加 CD 是否共享、真实 MaxNote 都是既有 unresolved，不在字段到位前向用户重新提问。

## 证据口径

- 外部事实来自 x72 的 reply/report：当前实际部署为账本第 108 条；当前 dirty summarize、新命名表未部署。B42/B43 不能验证尚未部署的 reader 行为。
- 计算器语义以 688e315b 为准：30 秒 EX 暴伤只消费 replay.casts 中精确 1671011/1671012、time_s 与唯一 agentId/sourceSlot；axis.actionInstances 不补造。40 秒失衡易伤只消费 replay.hits 的真实 time_s，并要求 owner/精确 attacker-member/sourceSlot 唯一收敛；cast 不冒充 hit。
- 单类资料 unavailable 只保留该类旧满覆盖 approximate；完整快照中的 [] 才表示确认零事件。缺 cast/hit 写 undefined/unavailable（报告展示为 null），不写 0。
- derived/modeled/external 不冒充 observed；replay 代理 cast、hitSeq 关联不冒充原生 ID。B32/B36/B39 只引用既有冻结结果，本轮未据其回调参数。

## ① 现有样本可以立即关闭什么

| 样本 | 立即可利用/关闭的子项 | 仍然不能关闭的门 |
| --- | --- | --- |
| B32/B36/B39 留出 | 仅保留既有结论：B36 的 C3→C6 资格为 0/0；B32 残差与 B39 observation missing 原样保留 | 不因 x72 新关闭任何门；无逐击伤验、无 Secilia 段/来源闭合，禁止回调 |
| B35/B40 校准 | B35 的 Qingyi C4 同刻 9/9、B40 的 Astra C6 12/12 继续作校准锚；B40 五源发现可直接复用 | 不冒充 1251 或 1311 C6 独立留出；B40 实测 after_only，1311/1361 虽各有 25/142 cast、374/620 hit，damageAllowed=false |
| B41 | enemy.defense=952.7999877929688、max_daze=17582.7 是本场 observed；逐击抗性有效值对账 2356/2356 可作通用 decoder 回归 | 本场无四人目标角色；derived 有效抗性不是基础抗性，且敌人证据不能跨场转移给 B39/B40 |
| B42 | 关闭“第 108 条后能录最小原始短局”smoke：80.793 秒、battle.txt=428 hits；本场 1171/1261/1651 三人的 build/skills/core 已落盘，角色 owner 226/226 非空，可作该阵容通用字段存在性回归 | CLI=after_only、四人目标=0；不关闭 bracketed、四人 owner/fullTeamIdentity/skillLevels、原生 cast/hit、敌人或逐击门。battle.txt hits 与 combat-log 的 227 行是不同分母，不混算 |
| B43 | 本场 1431/1481/1491 三人的 build/skills/core 已落盘，角色 owner 1212/1212 非空；derived 抗性逐击对账 1212/1212，可作该阵容通用字段回归 | CLI=unproven、四人目标=0；不关闭 bracketed、显式 entity 映射、四人 owner/build、原生 cast/hit、template/bodySize/base RES 或逐击门 |

因此，“有 build 行”不等于 bracketed-identical，“owner 非空”不等于四人 singleHitIdentity.owner 已通过，“res_multiplier 对账闭合”不等于 observed base。无四人目标的样本也不把 damageAllowed=false 误读成机制证伪，只是该验收不适用。

### 按计算器门汇总

| 门 | 现在状态 | 最小解锁证据 |
| --- | --- | --- |
| build.bracketed | B40/B41/B42=after_only，B43=unproven | 同 SHA 的战前/战后快照、不同路径与严格时间链；目标角色实际 skills/core 与完整阵容 |
| build/owner 通用字段存在性 | B42/B43 可对各自非四人阵容关闭 | 1671 仍需进入 build；四人各自同夹具 owner 另行验收 |
| 显式 entity→agent/sourceSlot | 未关闭；B43 mapped_role_entities=0/3 | 包内显式映射覆盖所有角色实体，禁止 member 顺序猜测 |
| 1671 30 秒 cast 窗口 | 未关闭 | 原生准确 moveId/time_s、稳定 cast ID 与唯一来源映射；EX replay 代理时间无效 |
| 1671 40 秒 hit 窗口 | 没有新增四人样本可关闭 | 真实 hit time_s、唯一 owner/来源槽；cast 不代 hit |
| Trigger/Secilia exact 父子、段、来源、机会/CD | 未关闭；旧残差只保留 observation/clock/mechanic 候选 | 原生 parent/source/segment/cast 外键、机会 grant/consume、Note source 与 trigger_source_kind |
| enemy/strictAdapter/逐击 | 未关闭 | 本场 template/config 身份、observed bodySize、逐元素基础抗性及其余原门输入；modeled/derived 不放行 |

## ② 现在让用户打一局的新增价值

| 打法 | 能新增什么 | 仍必然卡什么 | 判断 |
| --- | --- | --- | --- |
| 普通短局 | 第 108 条后的又一份 raw hits/resources；可能换一组阵容 | B42 已证明采集可行；无双头 build、显式映射、原生 cast/lineage、敌人基础字段 | 不值得 |
| 定向 Trigger 低供给或 Secilia CD 操作 | 新操作场景与资源时序，可作诊断线索 | 没有支付→trigger→cast 与来源外键，无法按既有门区分 observation 与 mechanic；不能形成 exact 结论 | 字段部署前不值得 |
| 为 30/40 秒窗口打 EX | 更多 hit 与 replay 代理时间 | 688e315b 的 cast 通道仍 unavailable，代理时间被明确拒绝 | 不值得 |

## ③ 逆向只部署 reader/命名表是否足够

**不够。** 部署当前 reader/命名表是必要工具基线，可重跑旧包检查 sidecar 与显示名；后处理不能凭空生成未采集的 before/after、显式映射、原生 CastStarted 或 parent/source/segment。新增原生字段必须产生新 DLL 部署与部署后样本，不能用 B42/B43 或当前 dirty 源码行为冒充验证。

## 可直接转发给逆向的最短回话

> 不要只部署 summarize/新命名表。请下一版一次部署：①当前 dirty summarize、skill-display-names 与严格 sidecar 校验；②战前/战后同 SHA 快照及完整 build，确保 1671 和全队实际 skills/core 落盘；③显式 entity→agentId/sourceSlot；④原生 cast_event_id、准确 moveId/time_s、parent_trigger_id/source_event_id、segment_index/count、hit_parent_cast_id，并带 Secilia 机会 grant/consume、Note source_event_id、trigger_source_kind；⑤本场 enemy template/config、observed bodySize 与伤害/失衡/异常逐元素基础抗性。缺失保持 null/unavailable，derived/modeled/external 原样标源，不用 replay 代理补 ID。
>
> 部署后请自录一场 1671+1361+可重击第三人的最小 smoke，EX1/EX2 各至少一次，交新部署账本号、DLL SHA、包路径和字段检查结果。旧 B42/B43 只用于 reader 回归，新增 raw 字段必须以部署后包验收。我们先跑原资格门与机制对照，不需要用户现在重打。

## ④ 新部署后的最短验收与条件性用户协议

逆向 smoke 到达后：先核部署 SHA/账本与 staged 工具一致，再跑现有 discover/build/owner/strictAdapter/enemy/hitPredictionGate；随后才解释 Trigger normal-first/hell-first 与 Secilia shared/independent CD。1251 无独立留出、1311 C6 无独立留出仍是独立边界，不因这次部署自动关闭。

仅当 smoke 没留下下列判别事件时，才请用户用同一固定敌人、同一配装补一场短局；只补缺失项，完成即停：

1. 队为 1671+1361+可重击第三人，保留自动双头快照；EX1/EX2 各一次。
2. Trigger 若仍缺优先级证据：做两组独立判别：每组先回到绝意=5且普通/冥狱同时可支付，再做一次耗点重击，采该次 -3/-5 与原生父子；不要求长局。
3. Secilia 若仍缺 CD 证据：用“攻击命中”与“闪避/支援突击”两种来源交叉组成 <5 秒、5–8 秒、≥8 秒各一对；只按原生 source_kind 判共享/独立。
4. MaxNote 若仍无直接字段：仅在非副歌且主动 Note=6 时再获取一次 Note；没有触及就不补打。

当前不下发这份用户协议；它只在新部署字段验收后、且逆向 smoke 未覆盖对应事件时生效。
