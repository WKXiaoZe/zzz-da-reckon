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
