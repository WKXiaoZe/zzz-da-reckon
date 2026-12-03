# 四人拟真第二阶段：逐击资格门与事件段账

首轮冻结预测、B32/B36/B39 留出残差与 1251/1311 边界不由本报告改写。本阶段新增字段均为 candidate；没有同夹具合格输入时，predictedDamage 继续为 null。

## 逐击：实际执行了资格门，没有总伤补偿

当前实现为 scripts/lib/four-agent-hit-prediction.mjs#evaluateFourAgentHitEligibility 与 #predictFourAgentHits。资格门消费raw/config/replay/recovery/readiness，核对日志SHA与场次、expectedRosterAgentIds完整阵容、bracketed-identical、实际技能等级、damage_owner_id、strict adapter、enemy证据与openGaps；任何失败门均保持eligible=false，不调用engine。

eligible后仍只按既有runEngineBridge的enginePerRowCall × hit_split生成逐击predicted.final；damage_final/damage只与engine final比较，damage_unrounded不混算，不使用队总伤或全局系数。CLI的hitPredictionGate进一步要求每击observed.final与predicted.final都为数值；任一击缺观测、缺预测或open即accepted=false、agent predictedDamage=null。

### 合成正例与B39实场拒绝证据

最小1251合成pack经真实strict adapter后strictStage=complete、eligible=true，1条owned hit的observed final=101、unrounded=100.6；测试把真实predictFourAgentHits结果直接传给analyzeFourAgentFidelity，数值/open两种结果都必须遵守上述CLI门。列式转换只改编码，不改观测。

B39测试使用现有恢复pack/manifest与真实readiness，build.bracketed证据通过，但singleHitIdentity.owner及enemy或strictAdapter停止门仍存在。实测result.eligible=false、hits=[]、predictedDamage=null、engine未调用；传入CLI后agents[1671].hitPredictionGate.accepted=false且damageAcceptance.allowed=false。机器字段为hitPrediction.eligibility.failedGates，不是旧稿的failedInputs/predictedDamage=[]。

## Trigger：支付行到 cast 的显式父子仍缺

由 scripts/lib/support-replay-evidence.mjs 输出；null 表示字段不存在，不补0。

| 场 | 普通支付−3 | 普通linked / residual | 冥狱支付−5 | 冥狱linked / residual | 免费入口 | 1361021 linked / residual |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| B32 | 26 | null / null | 13 | null / null | 7 | null / null |
| B40 | 24 | null / null | 9 | null / null | 8 | null / null |

2026-12-04接管复算：B32普通/冥狱/免费cast参与=50/12/56，缺parent_trigger_id=50/12/56；B40=46/8/59，缺parent_trigger_id=46/8/59。缺稳定键时linked/residual=null，旧稿0/负残差已纠正。普通时间邻近仅作approximate，不冒充父子。首轮B32机制残差−2/−1/−8保留；B40对应残差−2/−1/−17。核心/C2观察空窗仍单列。

## Secilia：命中组不是段、机会或来源

| 场 | 五类协同raw hit组 | Secilia实cast | 可证段组 | 显式父子关联 | null族 |
| --- | ---: | ---: | ---: | ---: | ---: |
| B32 | 53 | 0 | null | null | casts=0、skill_ptr=null、五类hit_split=null、近邻资源证据0 |
| B39 | 20 | 0 | null | null | 同上 |

hit_split、result_seq、hit_order 不合成段 ID；EX 资源近邻、同 time_s 和同 Note 余额变化不合成机会 grant/consume、段来源或 CD 来源。B9/B10 的 Note/BackUp 余额重放与 derived=6 上界不变，不称段账闭合。

## 最小逆向字段清单

导出 FOUR_AGENT_REVERSE_FIELD_REQUIREMENTS，共8组：

1. Trigger触发：trigger_event_id/source_move_id/owner_entity/seq，唯一、非空。
2. Trigger支付：trigger_event_id/resource/change/balance_before/balance_after，seq在角色内唯一。
3. cast：cast_event_id/parent_trigger_id/source_move_id/owner_entity/skill_id/segment_index/segment_count，父子一一对应，段从0连续。
4. hit：hit_parent_cast_id/result_seq/hit_split/hit_order，同cast不可重复；零段缺段ID即拒绝。
5. 机会：opportunity_grant_id/source_trigger_id/source_move_id/granted_at/expires_at；五类前奏互斥分类，grant总数=已耗+未耗。
6. 机会消费：opportunity_consume_id/opportunity_grant_id/cast_event_id；消费唯一且回指grant，coop段合计≤机会数。
7. Secilia资源：source_event_id/opportunity_grant_id/opportunity_consume_id/balance_before/balance_after/source_kind；事件唯一且余额连续，段来源一次仅一条。
8. 5/8秒CD：cooldown_group/source_kind/ready_at；只有同组同来源才能判断共享CD，5/8秒证据分别归类。

合成正例已测−3→两个带序号1361008子cast、五hit_split聚合为1、重复hit拒收、窗口外耗点拒收；负例覆盖同时间、重复键和缺字段。

## 只读语义判别

最终只读复算285份日志，五源命中Trigger 7场、Secilia 7场。Trigger有Spirit的4场共79条−3/−5付费，真实供给不足样本0；resourceEvents没有before列，before=after−change仅为derived。普通/冥狱优先级仍 unresolved。

Secilia七场共821条1671014 raw hit，trigger来源键非空0，可证追加事件间隔样本0，机制桶分布为unresolved。821个复合键组全是singleton；803/0/11仅是相邻raw行的<5秒/5–8秒/≥8秒诊断，不能称为追加事件间隔或共享CD证据。最小新增source为trigger_event_id+trigger_source_kind+source_event_id/time_s。详见 .claude/reports/fidelity-log-semantics-worker.md。

## 面板与持续边界

AgentTeamPanelEffectInput 所需 sourceHitWindows（sourceSlot/moveId/lastHitAt/currentCombatTime，空数组与unavailable可分）已交主代理路由面板owner。panelPhases.ts 与 runReplayAdapter.ts 为并行WIP，本线未修改；零EX门控仍不得伪称修复。

1251仍无留出；1311只有C3留出，C6无独立留出。逐击资格门上线不等于这些缺口关闭。

## 触达验证

npm run test:scope -- src/scripts/__tests__/fourAgentHitPrediction.test.ts src/scripts/__tests__/fourAgentFidelity.test.ts

~~~text
Test Files  2 passed (2)
Tests       25 passed (25)
Duration    7.07s
~~~

测试前后HEAD=12e5dd67，runReplayAdapter/single-hit-reconcile/four-agent-hit-prediction三份SHA均未变化。随后仅hit测试加入外国adapter能力检测与完整结构收窄，最终单文件复测4/4（Duration 7.51s）；fourAgentFidelity的21条未再触达，联合25/25证据仍有效。干净旧父提交缺summarize能力时该组自动skip，当前能力齐全则实际执行，不用any或伪造声明。B32/B40接管复算CLI均exit 0；B39真实pack测试确认owner/adapter/environment停止门、null预测和零engine调用。最终提交基线HEAD=ab7bba2a的父/候选npx vue-tsc -b均为33个error TS，增量0。未跑full/curve/check，未使用总伤或全局系数。
