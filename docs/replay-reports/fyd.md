# 菲柚丹虚实对账 · 当前状态

> 复核：2026-12-04 @ `a22ecc6e`；主样本 `2026-11-27/Battle 27`，CNBetaWin3.4.5。
> 队伍：菲欧妮(1641) / 柚叶(1411) / 蕾米埃尔(1581)。当前复跑使用 B27 同槽位真实配装探针。

## 一句话

**2026-12-04 当前 B27 已复跑：同配装自动轴引擎 162.904103M，对队伍实战 145.695780M，1.118111×。** 聚合 fallback 的 DoT、同元素紊乱 remaining T 与战斗尾部共用每元素总量预算；显式生命周期路径不变。当前证据不是正式 replay 端到端，refresh 逐事件仍未接入生产。

## 2026-12-04 B27 当前实战对照

| 项 | 当前引擎 | 实战 | 比值 / 次数差 |
|---|---:|---:|---|
| 队总 | 162.904103M | 145.695780M | **1.118111×**；全日志含 enemy(main) 12,676 时为 145.708456M |
| 灼烧 DoT | 37.178268M；25 次触发 × 14.4 等效 tick = 360 tick / 180s | 29.357351M / 295 tick / 147.5s | 总伤 **1.266404×**；等效单 tick 比 1.037748，剩余主差是覆盖秒数 |
| 耀变 | 89.802111M / 51 | 87.879673M / 48 | 总伤 1.021876×；单发 0.961765，次数 +3 |
| 异放 | 19.831414M / 16 | 12.385485M / 10 | 总伤 1.601182×；单发 1.000739，次数 +6 |
| 紊乱 | 1.761635M / 4 events | 4.173955M / 3 | 0.422054×；聚合 remaining T 不能代替逐实例生命周期 |
| 强击 | 1.159040M / 2 | 1.283888M / 2 | 0.902757× |

当前火预算为 raw 300s − disorder 1.777778s − battle-tail 118.222222s = **180s**，opening gap=0；实战只兑现 **147.5s**。缺少的 32.5s 可精确拆成开局 8.185s、DoT 内部未兑现 17.487s、战斗尾 6.828s。该分解要求 apply / refresh / natural-expiry 时间轴；禁止把 180 改成 147.5 或用另一场参数拟合。

复现（矩阵同时跑 B43/B27 与 B42/B37 真实事件回代）：

```bash
npx vitest run --config docs-local/anomaly-virtual-real-20261204/matrix.config.ts --reporter=verbose
ANOMALY_EXPECT_CLOSE=1 npx vitest run --config docs-local/anomaly-virtual-real-20261204/matrix.config.ts --reporter=verbose
```

旧 `.zc/perf/fydB27*` 未显式 `ensureAgentMechanics` 时会漏耀变/异放；其缺机制读数不作当前引擎总伤。


## 2026-12-04 聚合 DoT 总量预算当前读数

原守恒探针的四场 saved / gap20 结果如下；DoT 秒数是伤害行实际结算倍率反解，紊乱 T 与紊乱伤害不因战斗结束截断。

| 场景 | saved DoT 秒 | saved 火紊乱 T | saved 灼烧伤害 | saved 紊乱伤害（未变） | gap20 DoT 秒 / T |
|---|---:|---:|---:|---:|---:|
| B26 池 | 180 | 1.74 | 22,683,923.239386126 | 1,154,782.73 | 160 / 1.58 |
| B26 轴 | 180 | 1.66 | 22,705,861.269598294 | 1,203,922.41 | 160 / 1.52 |
| B25C2 池 | 180 | 3.21 | 28,833,655.40908214 | 2,113,008.20 | 160 / 2.97 |
| B25C2 轴 | 180 | 3.00 | 28,629,161.39908865 | 2,071,907.91 | 160 / 2.79 |

人工板总伤使用标准 `test:scope` 的全机制装配环境重录；不与上述原探针配置混写：

| 场景 | before | after |
|---|---:|---:|
| B26 池 | 158,751,211.47106457 | 148,862,148.62882608 |
| B26 轴 | 174,661,578.22067413 | 157,541,572.10464928 |
| B25C2 池 | 322,281,826.46700025 | 281,126,007.6165956 |
| B25C2 轴 | 333,574,761.7652889 | 287,223,098.00422007 |

旧“22 实例 × 24 tick = 528 tick”只是把 `row.count` 与满持续展示 tick 相乘的**展示误读**，既不是实际逐实例 tick，也不是可超过战斗时长的投入。当前伤害行另标“有效等效 tick/管”；总量预算是每元素聚合上限，不声称已逐时模拟 refresh 或全场标准状态互斥。

## 旧 B27 同夹具读数（聚合预算前历史，不作当前）

> 口径纠正：灼烧按 DOT＋紊乱同族比较；菲欧妮 C2 灼烧持续 +2 秒已由 `teamAnomalyDurationBonus` 实现，不是待实战验证项。

| 项 | 引擎 | 实战 | 比值/解释 |
|---|---:|---:|---|
| 队总 | 187.690M | 145.705M | **1.2881×，未闭合** |
| 耀变 | 89.802M / 51 hit | 87.880M / 48 hit | 总伤 **1.0219×**；快支目标与同槽元素归属修正后，物理/火5/46、实战4/44 |
| 灼烧族（DOT＋紊乱） | 61.964＋1.762=63.726M | 29.357＋4.170=33.527M | **1.9005×**；花火已正确转火，剩余是次数/剩余时间分配，不能用旧归属保总数 |
| 异放 | 19.831M / 16 | 12.385M / 10 | 单发 **1.0002×**；总伤 1.6012×，差在次数 |
| 直伤合计 | 13.172M | 10.630M | **1.2391×**；当前柚叶硬糖补账后次数仍按CD近似，主差是循环权重 |
| 其中：紊乱 | 1.762M | 4.170M | **0.4225×**；灼烧族子项，不与上行重复加队总；逐次剩余时间与覆盖身份仍未闭合 |
| 强击 | 1.159M | 1.280M | 0.9055×，非当前主缺口 |

复现：

```bash
node scripts/reconcile-reality.mjs '2026-11-27/Battle 27' --json
node scripts/extract-battle-fixture.mjs '2026-11-27/Battle 27' --json
npx vitest run --config .zc/perf/vitest.probe.config.ts \
  .zc/perf/luminizeB27Engine.probe.test.ts .zc/perf/fydB27team.probe.test.ts \
  .zc/perf/fydB27counts.probe.test.ts .zc/perf/fydDirectPerMove.probe.test.ts
```

本轮结果：4 个探针文件、4 条测试全过；这里的“过”表示探针成功执行并输出对账，**不表示整队误差验收通过**。

## 已修且不要重复归因

- 14141 狸法七变化的掌控段按物理属性门控，柚叶掌控 buff 100% 覆盖。
- 蕾米埃尔四件套 15% 减防实际进结算。
- 灼烧/风化 `base_damage` 使用日志同量纲恢复后，DoT 单发从 4.55× 修到约 1.001×；现在的大比值是持续跳数，不是再乘一次修正。
- 菲欧妮异常积蓄按实际段数核算，不能把总倍率当一击。
- 旧“引擎只有实战 3.7%”是不同夹具的废比，禁止使用。

## 剩余工作与证据

| 优先级 | 缺口 | 当前事实 / 下一步 |
|---|---|---|
| P0 | 柚叶甜度点预算 | ~~当前 `yuzuha.ts` 仍直接消费 `lumSweetnessPerPoint`~~ **（2026-12-01 修正：该前提已不成立——`sweetnessCount`/`ControlPercent`/`lumSweetnessPerPoint` 在 `src` 全库零命中，`sweetnessBudget` 已存在）** 真缺口 = **预算记账漏项**：两种强特 +2 / 自身连携 +1 / 终结技 +2 / 全命座基础招架 +1 未计入，手调 `chainEntryCount` 缺 C2 门控。明细 `.claude/reports/T5-sweetness-gap.md` |
| P0 | 紊乱 T | 锚点已漂移：当前实现是 `src/core/anomalyPool/helpers.ts#disorderRemainingTime`（`remielle.ts#lumDisorderRemainingTime` 已不存在）。**柚叶甜度补账前的历史量化结论：当时不是次数问题** —— 日志 Disorder 仅 3 行/4.174M，引擎 8 次/3.032M，次数修正反向扩大缺口；T 在 0–10s 合理区间最多 +2.150M，仍余 0.887M。主因是逐次剩余 T / 被覆盖异常身份 + 结算面板单发结构 |
| P1 | 灼烧/风化持续模型 | 旧 22×24=528 是满持续展示误读；2026-12-04 起聚合 fallback 另标有效等效 tick 并施加每元素总量预算。逐次 refresh / appliedAt / endedAt 仍未建模，不把聚合预算当成逐实例生命周期；B27 历史账未随本轮复跑 |
| P1 | 异放次数与直伤循环 | 异放 16/10、直伤总伤 1.1314×；单发已近，接下来核触发源与完整倍率行次数 |
| P2 | 开局异常窗 | 开局 nonStun 是否有意进入异常计算需要单独核口径；不要在总伤探针里顺手改 |

## 2026-12-03 显式异常事件内核

- 新可选入口：`AnomalyPoolDamageInputs.disorder.explicitEvents` → `calcAnomalyPoolDamage` / `calcDisorderDamage`。完整 apply/overwrite 才逐事件结算；2026-12-04 起未传时的聚合 fallback 使用上述总量预算，显式路径语义不变。冻结样例 Fire `T=2.94s` 不变。
- 同一 Electric victim、同一面板与触发者的合成对照：聚合 `T=3s` / 总伤 **89,989.70**，显式 `T=8s` / **158,163.71**，delta **+68,174.01（+75.76%）**。该项只归因于 remaining 3→8s；不是 B27 生产结果，也不是实战校准拟合。
- 显式合成锚已覆盖 Electric 8s=8 tick、Fire 10.5s=21 tick、Physical/Fire 0 tick 与多元素来源；逐事件带 `eventId/victimInstanceId/remainingTime/tickCount/tickMultiplier/source`。
- 候选 DoT 实例接入同一生命周期：同击覆盖旧 Fire=0 tick；Fire→Electric 在 3.25s 覆盖时旧实例 6 tick（0.5…3.0），新实例 2 tick（4.25/5.25），没有跨实例借跳。生产 `damagePoolAnomaly` 聚合行未改，B27 引擎读数无本轮 delta。
- 当前缺口：Brief 的 `src/composables/reconcile/juices.ts` 不存在；完整生产接入仍需 `core/stunAxis/inStunAnomaly.ts` 保留所有 apply/refresh/overwrite 事实，并由 `useResourceCalc.ts` / `damagePoolAnomaly.ts` 消费逐事件结构。现有 stateChains 会丢刷新时点，本轮不据此反推精度。

## 是否需要新日志

- 继续修甜度点、DoT 次数、异放次数：**B27 已足够先定位，不必等用户重打**。
- 闭合紊乱 T：需要逆向侧提供剩余 T/被覆盖异常身份，或打同版受控双异常场；现有 `disorder_ratio` 只能做倍率同量纲对照。
- 2026-11-30/Battle 2 是蕾米埃尔(1581)+薇薇安(1331)，不是菲柚丹整队，不能当菲柚丹整队验收样本。
