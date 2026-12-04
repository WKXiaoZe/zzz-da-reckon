STATUS: done
<!-- zc-report
{"version":1,"task":"drift-review-clean-core-2026-12-04","mode":"production","status":"production_ready","files":["src/core/resource/assembleSlot.ts","src/core/resource.ts","src/mechanics/agents/anton.ts","scripts/export-replay-pack.mjs"],"stopGates":[]}
-->

# zc drift 待复核事实逐条判断（CLEAN）

- 复核日期：2026-12-04。
- 范围：指定 6 条；开工 claim 成功（车道 78645e01-100），四个事实文件开工前及写回前均无既有 diff。
- 汇总：已盖章 6 / 需改写 0 / 需删 0；实际写回 6；写回受阻 0。
- 写回方式：仅在原“据”链末尾追加 `·复核@2026-12-04`；未改原裁决日期、事实正文、锚、验或其他字符。
- 基线提交：2026-12-02 → `7b3b12a4600403c9a889bc9901198fc26a7da283`；2026-10-08 → `be87145a0b5b0cd283157136d5f8d44921780ff9`；2026-10-07 → `6509ce531c5a6e11839fd54f8035d017971b050b`。当前对拍起点 HEAD=`e2cb630ef263f6b733c4f08b508e194890eba39f`，并包含对拍时工作区锚代码。

## 1. engine:时间线截断/合轴吸收位置

- at：`src/core/resource/assembleSlot.ts:153`
- since：2026-12-02
- anchor：`src/core/resource/assembleSlot.ts#assembleSlot`（事实另锚 `helpers.ts#iterate`，drift 未点名为变化锚）
- 分类：已盖章（口径仍成立）
- 基线证据：`7b3b12a` 的 `assembleSlot` 已按 `state.necessaryTime + state.basicAttackTime - giftTimeThisSlot` 调 `truncateExecutionsToFrontline`，动态合轴吸收的净账本上限与截断顺序已存在。
- 当前/差异证据：基线至当前仅新增 1 行 `skillLevelsByType` 透传（提交 `70bffb0c`）；当前 :155-156 的截断调用与上限算式未变，:228-230 的 executed 计数亦未变。新增透传不触碰吸收、截断或上限。
- 是否写回：是；:153 原“据”链末尾已追加 `·复核@2026-12-04`。

## 2. engine:收敛环停点规范化

- at：`src/core/resource.ts:219`
- since：2026-10-08
- anchor：`src/core/resource/foldLoop.ts#runFoldLoop`
- 分类：已盖章（口径仍成立）
- 基线证据：`be87145a` 的 `runFoldLoop` 从传入的 `from` 起跑，逐轮 `runInnerLoop(st, ctx.innerCtx)`，由内层统一完成环检测与停点选择。
- 当前/差异证据：基线至当前只删除 7 行 `battleWindow` / `cfg.timePressureSeconds` 写回（该变化在对拍时属于锚文件既有工作区修改，本工人未改锚文件）；当前 :65、:99-102 仍保留 `st=from`、`runInnerLoop`、`st=inner.end` 与 clean 标记，:88-98 的停点规则注释仍明确“不透支成员中次数最多、平局 JSON 字典序最小、相位无关”。删除时间压力写回不改变种子、环成员或停点规范化。
- 是否写回：是；:219 原“据”链末尾已追加 `·复核@2026-12-04`。

## 3. engine:资源账本/截断·展示次数

- at：`src/core/resource.ts:326`
- since：2026-12-02
- anchor：`src/core/resource/assembleSlot.ts#assembleSlot`
- 分类：已盖章（口径仍成立）
- 基线证据：`7b3b12a` 的 `assembleSlot` 已分别计算 `executedExSpecialCount / executedUltimateCount / executedChainCountTotal = min(资源允许值, 截断后物化行 Σ)`，同时保留原 `exSpecialCount / ultimateCount / chainCountTotal`。
- 当前/差异证据：与第 1 条共读同一份基线/当前 diff，唯一新增 `skillLevelsByType` 不影响计数；当前 :212-230 仍按截断后 `executions` 汇总并取 min，:250、:259、:262 仍保留资源允许值，:251、:260、:263 分列 executed 值。
- 是否写回：是；:326 原“据”链末尾已追加 `·复核@2026-12-04`。

## 4. engine:findChainAttack/多段连携

- at：`src/core/resource.ts:401`
- since：2026-10-07
- anchor：`src/core/resource/moveLookup.ts#findChainAttack`
- 分类：已盖章（口径仍成立）
- 基线证据：`6509ce53` 的 `findChainAttack` 用 `findChainAttackMove` 取缺省 Chain，再经 `channelMetricsOf` 返回整段 `actionTime / decibelRecovery`；未登记融合组由 `channelMetricsOf` 回落本段。
- 当前/差异证据：当前 :237-256 新增可选 `options.moveId`，但缺省仍走原 `findChainAttackMove`，显式变体也只在 chain category 内按 moveId 查；两条路径都仍经同一 `channelMetricsOf`。其余新增 `chainStatesFromOrderedEvents` / `allocateChainEventCounts` 是顺序与计数分配，不改融合时长/喧响口径（锚文件差异为对拍时既有工作区修改，本工人未改锚文件）。
- 是否写回：是；:401 原“据”链末尾已追加 `·复核@2026-12-04`。

## 5. agent:1111/影画3-5

- at：`src/mechanics/agents/anton.ts:58`
- since：2026-10-07
- anchor：`src/core/agentPanelPhases.ts#applyDefaultCinemaSkillLevelBonus`（drift 点名；另两锚未点名）
- 分类：已盖章（口径仍成立）
- 基线证据：基线路径 `src/core/agentPanelPhases.ts` 尚不存在；按 driftQueue 的搬家规则在 `6509ce53:src/composables/resourceCalc/panelPhases.ts` 找到唯一旧声明。旧 `agentHasCinemaSkillLevelBuff` 只查 catalog effect；旧 `applyDefaultCinemaSkillLevelBonus` 在无该 effect 时写 `cinema>=5?4:cinema>=3?2:0`。
- 当前/差异证据：当前 core :32-43 两函数逐语义保留，唯一差别是数值映射提取到 `skillLevel.ts#getCinemaSkillLevelBonus`，该映射当前 :33-35 仍为 4/2/0。`panelPhases.ts:770,866` 仍由 computePanelPhases / computeEntrySnapshotPanel 共用调用；anton 模块无第二写者。既有 `cinemaAxisBatchR62.test.ts:49,115-130,148-161` 仍钉 c3=2/c5=4、安东 effects 为空及等级上界 16。
- 是否写回：是；:58 原“据”链末尾已追加 `·复核@2026-12-04`。

## 6. replay:训练木桩敌方base

- at：`scripts/export-replay-pack.mjs:79`
- since：2026-12-02
- anchor：`scripts/export-replay-pack.mjs#normalizeTrainingDummyEnemyBase`
- 分类：已盖章（口径仍成立）
- 基线证据：`7b3b12a` 尚无该锚文件/符号；当前文件由 `4e8f23fe`（2026-12-04）引入，因此漂移来自“据日之后新增实现”，不是既有对象被删除。
- 当前/差异证据：当前 :80-90 仍以 hp/defense/max_daze 指纹门控；:92-109 把上游有效 `stunVuln` 与首窗 `stunValue` 写入 `replay.enemy.observed`；:110-119 才把 `TRAINING_DUMMY_VALUES.stunVuln/stunValue` 以 `source:'external'` 写入 EnemyConfig base。引入后的 `4e8f23fe..HEAD` diff 只改另一函数的抗性 provenance/openGaps，本函数无增量变化。
- 是否写回：是；:79 原“据”链末尾已追加 `·复核@2026-12-04`。

## 验证（评论-only，未跑 vitest）

```text
$ git diff --check -- src/core/resource/assembleSlot.ts src/core/resource.ts src/mechanics/agents/anton.ts scripts/export-replay-pack.mjs
exit=0；stdout/stderr 均为空

$ git diff --unified=0 -- <上述四文件>
仅 6 组单行 @fact 注释替换（12 个 +/- 内容行），每组只追加 ·复核@2026-12-04

$ node scripts/zc.mjs drift
手写事实 407 条 · 断锚/缺据 0 条 · 待复核 54 条
指定 6 条全部出队（执行前为 60 条，减少 6 条）
```

未 commit/push；未改锚文件或其他文件；未跑 verify/check/full/curve/长测试。

## 盖章形式唯一约定（总工补记）

- 允许：仅在原“据”链尾部追加 `·复核@YYYY-MM-DD`。
- 禁止：盖章时改口径正文、改验、改锚、改信或删除历史复核日期；需要这些变化时必须归入“需改写/需删”另审，不能伪装成盖章。

## 总工独立复核六条（不是转述工人结论）

| 条目 | 变化类别 | 锚点改了什么，为什么口径仍成立 |
| --- | --- | --- |
| 时间线截断/合轴吸收位置 | 返回结构新增1行透传 | 仅把 `skillLevelsByType` 附到结果；截断调用、`necessaryTime + basicAttackTime − giftTimeThisSlot` 上限与调用顺序逐字未变。 |
| 收敛环停点规范化 | 邻近状态写回删除7行 | 删除的是 `battleWindow/timePressureSeconds` 写回；`st=from → runInnerLoop → st=inner.end` 和 clean/停点选择未变，`runFoldLoop` 调用方集合及 resource.ts 默认冷种子路径未变。 |
| 资源账本/截断·展示次数 | 返回结构新增1行透传 | 与第1条是同一个 `skillLevelsByType` 新增；executed 仍按截断后 executions 汇总并与资源允许值取 min，原资源允许字段未覆盖。 |
| findChainAttack/多段连携 | 可选签名扩展 + 新增调用方 | 新增 `options.moveId` 只在 chain category 内选变体，缺省路径仍走 `findChainAttackMove`，两条路径都仍由 `channelMetricsOf` 给整段时长/喧响；新增 roundInputs 调用没有另造第二套融合倍率。 |
| agent:1111/影画3-5 | 调用方2→3 + 常量提取 | 通用函数从 panelPhases 迁到 core，4/2/0 映射提取后数值不变；百暴校正规成为第三个调用方，但仍由同一函数写 skillLevelBonus，安东仍无第二写者，适用面扩大而非双计。 |
| replay:训练木桩敌方base | 新增实现，无旧锚可退化 | 基线根本没有该函数；当前实现直接复用 `trainingDummy.ts` 的木桩基础值，指纹不匹配/缺字段返回 false，无内联复制；引入后代码差异仅另一个导出。 |

独立结论：6条维持“已盖章”，无需改写0、需删0；其中第4、5条确有签名/调用面变化，不能按纯format处理，但口径核心与单一写者仍成立。

## 本批未处理的高风险条目（按锚改动量降序）

快照时 `driftQueue`=52。变化行优先用 `anchorCode` 的符号级 diff（symbol）；取不到旧/新符号才退回整文件 diff（file），两种口径不混作精确行数比较。WIP 后数字为当时租约 lane；“未认领”表示有未提交改动但当时无租约，不等于可归因给本线。

| 变化行 | 测量 | 事实 | 位置 | 锚 | 谁动过 |
| ---: | --- | --- | --- | --- | --- |
| 929 (+929/-0) | file | engine:replay/enemy-anomaly | src/composables/runReplayAdapter.ts:645 | src/composables/runReplayAdapter.ts#consumeAnomalyBlocks | WIP:未认领；70bffb0c kaua5678；688e315b kaua5678 |
| 875 (+2/-873) | symbol | engine:伤害池/跨实例记忆 | src/composables/useResourceCalc.ts:1238 | src/composables/useResourceCalc.ts#createResourceCalc | WIP:a335987a；e3c35a39 kaua5678；0c61b80c kaua5678 |
| 750 (+259/-491) | file | engine:polar_disorder/伤害 | src/core/anomalyPool/helpers.ts:1024 | src/core/anomalyPool/helpers.ts#calcPolarDisorderDamage | 3aa54f06 kaua5678；a2ba6887 kaua5678 |
| 137 (+104/-33) | symbol | 1581·特殊虚耀 | docs/GAME_TERM_TO_CODE_FIELD.md:293 | src/mechanics/agents/remielle.ts#extraAnomalyRows | WIP:未认领；e1e3f2b7 kaua5678；b3371650 kaua5678 |
| 137 (+104/-33) | symbol | agent:1581/特殊虚耀×2.5独立乘区 | src/mechanics/__tests__/remielle.test.ts:163 | src/mechanics/agents/remielle.ts#extraAnomalyRows | WIP:未认领；e1e3f2b7 kaua5678；b3371650 kaua5678 |
| 127 (+110/-17) | symbol | engine:额外强特计划/逐招合轴 | src/core/resource/helpers.ts:546 | src/core/resource/rowBuild.ts#buildExecutions | WIP:未认领 |
| 127 (+110/-17) | symbol | engine:time/回避支援 | src/core/resource/rowBuild.ts:485 | src/core/resource/rowBuild.ts#buildExecutions | WIP:未认领；205621b0 kaua5678 |
| 95 (+92/-3) | symbol | engine:anomaly/紊乱·失衡易伤 | src/composables/resourceCalc/damagePoolAnomaly.ts:193 | src/composables/resourceCalc/damagePoolAnomaly.ts#emitAnomalyRows | WIP:bb9d6149；f55fd39c kaua5678；7d468080 kaua5678 |
| 95 (+92/-3) | symbol | engine:anomaly/标准异常行·失衡易伤 | src/composables/resourceCalc/damagePoolAnomaly.ts:411 | src/composables/resourceCalc/damagePoolAnomaly.ts#emitAnomalyRows | WIP:bb9d6149；f55fd39c kaua5678；7d468080 kaua5678 |
| 91 (+75/-16) | file | reconcile:仪玄C2/1371027 | scripts/derive-axis-from-log.mjs:38 | scripts/derive-axis-from-log.mjs#calculatorMoveAlias | WIP:未认领 |
| 81 (+47/-34) | file | agent:1431/归尘合轴 | src/mechanics/agents/yeshuguang.ts:475 | src/mechanics/agents/yeshuguang.ts#guichenComboAlignRatioOf | WIP:未认领 |
| 80 (+64/-16) | file | agent:1581/C2相变时流自主攻击频率 | src/mechanics/agents/remielle.ts:1260 | src/mechanics/agents/remielle.ts#REMIELLE_C2_PHASE_FLOW_FREQUENCY_MULT | WIP:未认领 |
| 66 (+53/-13) | symbol | reconcile:日志/倍率行调用 | scripts/derive-axis-from-log.mjs:210 | scripts/derive-axis-from-log.mjs#deriveAxis | WIP:未认领 |
| 64 (+57/-7) | symbol | engine:zc/收工落盘 | scripts/zc.mjs:1386 | scripts/zc.mjs#verbDone | WIP:未认领 |
| 63 (+40/-23) | symbol | engine:banyue/怒相不动点 | src/mechanics/agents/banyue.ts:504 | src/mechanics/agents/banyue.ts#computeBanyueRageCycle | WIP:未认领 |
| 57 (+44/-13) | symbol | agent:1581/耀变·失衡易伤 | src/mechanics/agents/remielle.ts:1110 | src/mechanics/agents/remielle.ts#remielleMechanic | WIP:未认领 |
| 53 (+46/-7) | symbol | agent:1391/震煞返还默认上限 | src/mechanics/agents/specPanelBuffs.ts:1054 | src/mechanics/agents/specPanelBuffs.ts#computeJufufuCycle | WIP:未认领 |
| 53 (+46/-7) | symbol | agent:1391/虎威默认实战CD | src/mechanics/agents/specPanelBuffs.ts:1088 | src/mechanics/agents/specPanelBuffs.ts#computeJufufuCycle | WIP:未认领 |
| 53 (+46/-7) | symbol | agent:1391/虎威后台CD | src/mechanics/agents/specPanelBuffs.ts:476 | src/mechanics/agents/specPanelBuffs.ts#computeJufufuCycle | WIP:未认领 |
| 53 (+46/-7) | symbol | agent:1391/威势失衡返还 | src/mechanics/agents/specPanelBuffs.ts:635 | src/mechanics/agents/specPanelBuffs.ts#computeJufufuCycle | WIP:未认领 |
| 53 (+46/-7) | symbol | agent:1391/自动后台震煞失衡覆盖 | src/mechanics/agents/specPanelBuffs.ts:817 | src/mechanics/agents/specPanelBuffs.ts#computeJufufuCycle | WIP:未认领 |
| 34 (+30/-4) | symbol | engine:抽卡规划/dc-lns | src/composables/pullPlannerLns.ts:50 | src/composables/pullPlannerLns.ts#improveWithLns | bbd18500 kaua5678；034f6246 kaua5678 |
| 33 (+24/-9) | symbol | engine:失衡次数不动点 | src/composables/resourceCalc/ultimatePromote.ts:288 | src/composables/resourceCalc/ultimatePromote.ts#promoteFixpoint | WIP:57cb1b82 |
| 32 (+25/-7) | symbol | engine:damage/executionFixedDamageMultiplier | src/composables/resourceCalc/damagePoolDirect.ts:167 | src/composables/resourceCalc/damagePoolDirect.ts#emitCharDirectRows | WIP:未认领；70bffb0c kaua5678 |
| 30 (+20/-10) | symbol | 1641·燔焰标度 | docs/GAME_TERM_TO_CODE_FIELD.md:311 | src/mechanics/agents/phoenix.ts#phoenixEmberIncome | WIP:未认领；8bf82171 kaua5678；f179a1d3 kaua5678 |
| 23 (+13/-10) | symbol | 风化状态 | docs/GAME_TERM_TO_CODE_FIELD.md:305 | src/core/anomalyPool/helpers.ts#calcCoverage | 3aa54f06 kaua5678；a2ba6887 kaua5678 |
| 22 (+9/-13) | symbol | engine:damage/受暴伤区归属 | src/core/damage.ts:614 | src/core/damage.ts#calcAnomalyDamage | WIP:未认领 |
| 22 (+17/-5) | symbol | agent:1411/甜度预算 | src/mechanics/agents/yuzuha.ts:70 | src/mechanics/agents/yuzuha.ts#computeYuzuhaMechanic | WIP:未认领 |
| 19 (+15/-4) | symbol | agent:1411/十人十色快支目标 | src/mechanics/agents/yuzuha.ts:166 | src/mechanics/agents/yuzuha.ts#buildYuzuhaTeamConfig | WIP:未认领 |
| 17 (+14/-3) | symbol | agent:1481/强特计划估时 | src/mechanics/agents/liuyin.ts:277 | src/mechanics/agents/liuyin.ts#liuyinExSpecialTime | a22ecc6e kaua5678；09417fbd kaua5678 |
| 16 (+15/-1) | symbol | panelPhases:元素异常时长字段 | src/composables/resourceCalc/panelPhases.ts:785 | src/composables/resourceCalc/panelPhases.ts#computePanelPhases | WIP:未认领；ae3872d4 kaua5678 |
| 16 (+15/-1) | symbol | panelPhases:侵染区归属 | src/composables/resourceCalc/panelPhases.ts:807 | src/composables/resourceCalc/panelPhases.ts#computePanelPhases | WIP:未认领；ae3872d4 kaua5678 |
| 14 (+11/-3) | symbol | engine:executionDamageMultiplierScale | src/composables/resourceCalc/helpers.ts:453 | src/composables/resourceCalc/helpers.ts#enrichExecutionPlan | WIP:57cb1b82；93c84f7f kaua5678；70bffb0c kaua5678 |
| 12 (+6/-6) | symbol | agent:1581/耀变异常暴击区 | src/mechanics/agents/remielle.ts:417 | src/mechanics/agents/remielle.ts#calcVoidflareDamage | WIP:未认领；e1e3f2b7 kaua5678；b3371650 kaua5678 |
| 12 (+6/-6) | symbol | agent:1311/震音音簇 | src/mechanics/agents/yaojiayin.ts:114 | src/mechanics/agents/yaojiayin.ts#computeYaojiayinTremolos | WIP:未认领 |
| 9 (+8/-1) | symbol | ui:轴对比/小数动作次数 | src/composables/axisSequenceComparison.ts:715 | src/composables/axisSequenceComparison.ts#compareAxisSequences | WIP:未认领 |
| 6 (+6/-0) | symbol | agent:1431/自动选轴 | src/mechanics/agents/yeshuguang.ts:128 | src/mechanics/agents/yeshuguang.ts#yeshuguangMechanic | WIP:未认领 |
| 5 (+3/-2) | symbol | agent:1431/短轴资源 | src/mechanics/agents/yeshuguang.ts:189 | src/mechanics/agents/yeshuguang.ts#computeYeshuguangCycle | WIP:未认领；2f168d59 kaua5678；6eca9a77 kaua5678 |
| 5 (+3/-2) | symbol | agent:1431/轮数实数化 | src/mechanics/agents/yeshuguang.ts:190 | src/mechanics/agents/yeshuguang.ts#computeYeshuguangCycle | WIP:未认领；2f168d59 kaua5678；6eca9a77 kaua5678 |
| 5 (+3/-2) | symbol | agent:1431/终局整数化 | src/mechanics/agents/yeshuguang.ts:191 | src/mechanics/agents/yeshuguang.ts#computeYeshuguangCycle | WIP:未认领；2f168d59 kaua5678；6eca9a77 kaua5678 |
| 4 (+1/-3) | symbol | agent:1631/影画6苍风影猎固定倍率 | src/mechanics/agents/severian.ts:72 | src/mechanics/agents/severian.ts#buildSeverianExecutions | WIP:未认领 |
| 3 (+2/-1) | symbol | agent:1581/相变时流间歇攻击 | src/mechanics/agents/remielle.ts:1258 | src/mechanics/agents/remielle.ts#remielleRadiantTurnRows | WIP:未认领；e1e3f2b7 kaua5678 |
| 2 (+1/-1) | symbol | engine:属性乘区/抗性与易伤 | src/core/statZones.ts:155 | src/core/statZones.ts#STAT_ZONES | WIP:未认领 |
| 2 (+1/-1) | symbol | engine:属性乘区/能量喧响 | src/core/statZones.ts:157 | src/core/statZones.ts#STAT_ZONES | WIP:未认领 |
| 2 (+1/-1) | symbol | engine:属性乘区/异常积蓄 | src/core/statZones.ts:159 | src/core/statZones.ts#STAT_ZONES | WIP:未认领 |
| 2 (+1/-1) | symbol | engine:属性乘区/父子从属 | src/core/statZones.ts:161 | src/core/statZones.ts#STAT_ZONES | WIP:未认领 |
| 2 (+1/-1) | symbol | engine:moveFusion/月上海棠 | src/data/moveFusions.ts:253 | src/data/moveFusions.ts#QINGYI_EX_MOONLIT | 09417fbd kaua5678 |
| 2 (+1/-1) | symbol | agent:1471/轴内连段块能耗 | src/mechanics/agents/banyue.ts:1615 | src/mechanics/agents/banyue.ts#banyueMechanic | WIP:未认领 |
| 0 (+0/-0) | file | reality:灼烧DoT/跨度诊断 | scripts/dot-tick-reconcile.mjs:31 | scripts/dot-tick-reconcile.mjs#analyzeBurnTickModel | WIP:未认领 |
| 0 (+0/-0) | file | engine:zc/候选源码隔离 | scripts/lib/zc-report-gates.mjs:138 | scripts/lib/zc-report-gates.mjs#candidateImportProblems | WIP:未认领 |
| 0 (+0/-0) | file | engine:zc/候选生产晋升门 | scripts/lib/zc-report-gates.mjs:195 | scripts/lib/zc-report-gates.mjs#evaluateDoneGate | WIP:未认领 |
| 0 (+0/-0) | file | ui:菲柚丹/随点可编辑轴 | src/data/feiyoudanAxisPresets.ts:7 | src/data/feiyoudanAxisPresets.ts#FEIYOUDAN_AXIS_PRESETS | WIP:未认领 |
