STATUS: done
<!-- zc-report
{
  "version": 1,
  "task": "disorder-algorithm-options",
  "mode": "candidate",
  "status": "candidate_ready",
  "files": [
    "scripts/experiments/disorder/algorithm_options.mjs"
  ],
  "stopGates": [
    {
      "id": "production-promotion",
      "state": "blocked",
      "reason": "Nested stacking does not pass a production promotion gate: LOBO abs is worse than global mean and both outer protocols exceed the legacy worst-cell reference; no promotion gate was run or passed.",
      "evidence": [
        "docs-local/disorder-algorithm-options-20261205/nested-results.json"
      ],
      "marker": ""
    },
    {
      "id": "auto-default",
      "state": "blocked",
      "reason": "Candidate research has no auto selection or UI/store default wiring; explicit production options exist, and the legacy-alpha default is unchanged.",
      "evidence": [],
      "marker": ""
    }
  ]
}
-->
# Disorder 可用算法选项：nested mean/Exp stacking（2026-12-05）

## 1. 结论与边界

本报告只评价 **global mean 与 exponential-overwrite（Exp）的非负凸组合**。outer LOBO 与 outer TEAM_HELD_OUT 均在每个 outer train 内另做 inner LOBO，权重只由 inner OOF 误差选择。

- **LOBO nested**：abs/worst = **11.352/54.215%**。abs 差于 global mean 的 10.967%，worst 高于 legacy α 的 44.061%。
- **TEAM_HELD_OUT nested**：abs/worst = **9.865/52.502%**。abs 优于两个单基座，但 worst 仍高于 44.061%。
- 固定 50/50 在两个协议分别为 9.621/50.824% 与 9.590/52.502%，**仅是描述对照，不是 inner 选权结果，也不据此晋升**。
- 全量最终配置标记为 **full-fit**：mean/Exp = **0.60/0.40**。其权重来自全量 LOBO OOF，最终基座再全量拟合；full-fit refit 指标不是独立精度证据。
- 总工汇合后已提供**显式生产算法选项与命名 full-fit 预设**；没有 auto、默认晋升或通过记录，生产默认仍为 **legacy α，逐位不变**。

## 2. 数据集、来源与 split hash

唯一实验输入为 `docs-local/disorder-hybrid-experiments-20261204/results.json`；未重跑 E0–E4，未读取原始日志、replay 或 DLL。

| 项 | 值 |
|---|---|
| dataset hash | `94da24a5d66f0c7532249cd7afd18a61a8256ab8130cc38a0f0dc043d264b837` |
| 输入文件 SHA-256 | `36623bd7d263fb11385b21b0a3e844341674963272c0304c39e9d94ee5d8dcf1` |
| LOBO split hash | `907cf678246ab8933d277a3671b67ef9ba5c6bf43c8dec0be93104a9425f8e78` |
| TEAM_HELD_OUT split hash | `b064d505fb8a71f268b2a2ab9feb3ffbc78cdac79e7b98081f0b0ea56ed4551d` |
| 评分样本 | 16 battles / 35 cells / 211 valid Disorder ticks；普薇 15 cells、卡薇 20 cells |
| 实际总伤害 | 401.6742914224238 M |
| 完整机读结果 | `docs-local/disorder-algorithm-options-20261205/nested-results.json`（gitignored，不 commit） |

## 3. 方法与冻结口径

### 3.1 基座与混合

- 训练 battle 集合为 `B` 时，global mean = `sum(actualTickSum) / sum(events)`，不做行数加权。
- Exp 使用保存结果的固定视界计数似然：每个 eligible cell 的 `y` 个事件贡献 `log F(dEff)`，`n-y` 个右删失贡献 `log(1-F(dEff))`，`F(x)=1-exp(-lambda*x)`。零事件的合格计数 cell 仍是有效删失观测。
- 条件期望 tick 按 `sum_{k:tau*k<dEff} F(dEff-k*tau)/F(dEff)` 计算；保存结果复现值为 `tau(ether)=0.5s`，ice/electric/physical 为 `1s`。
- 混合权重 `w` 属于 Exp：`prediction=(1-w)*mean+w*Exp`。expected ticks 与 damage 分别混合；damage 由每个 cell 的 current-alpha/current-no-floor 仿射锚点换算，未把非线性 floor 后再混合。
- `absoluteCellPct = sum(abs(predictedDamage-actualDamage)) / sum(actualDamage) * 100`，即保存结果的**实际伤害加权**口径，不是 35-cell 算术平均。worst 是单 cell `abs(error)/actual` 最大值；普/卡 pair 指标在同一 pair 内按同式计算。

### 3.2 nested stacking 与泄漏防线

1. outer LOBO 每次留出 1 个 battle；outer TEAM_HELD_OUT 每次留出 1 个 exact team 的全部 battle。
2. 对每个 outer train 内的每个 battle，再从 **outer train 排除该 inner battle** 拟合 mean/Exp，生成该 battle 的 inner OOF base prediction。
3. 只在 inner OOF 上搜索 `w=0,.05,...,1`，最小化 inner absoluteCellPct；分数差在 `1e-12` 内视为并列，取更接近 0.5 的权重。
4. 权重冻结后，mean/Exp 再用 **outer train 的全部 battle** 拟合，outer test 仅评分。outer test 标签不参与 inner 拟合、选权或 outer base 拟合。
5. TEAM_HELD_OUT 的整个 outer team 在 inner 拟合和选权期间都不可见；内层划分仍逐 battle，不使用 RANDOM_ROWS。
6. 脚本断言 outer train/testing 不相交，并对拍保存折 λ、base tick/damage 与 overall 指标；任何失配均非零退出。

### 3.3 full-fit 与保存计数宇宙

- full-fit 的权重由 16-battle LOBO OOF 选择，OOF selection abs = **9.406784%**；最终 mean = `1808/211 = 8.568720379146919` tick，Exp lambda = **0.07300744029026313 /s**，与冻结值 `0.07300744007825746` 的差异仅为数值优化精度。
- 保存外折的 Exp 计数拟合包含 `scenes[].counts` 中 `Battle 3 / physical (n=3,y=0)` 的零事件删失 cell；保留它才能复现保存折参数。
- full-fit 按冻结指导使用 33 个评分 eligible cells、407 applications，logLik = **-284.0245237699516**。这与上述 CV 计数宇宙的差异被显式保留，不能把它解释为新增独立证据；若未来申请生产晋升，应先再次冻结计数宇宙。

## 4. 完整 outer 指标

所有数值均为百分数；signed 是总量有符号误差。固定 50/50 行只作描述对照。

### 4.1 Outer LOBO

| 模型 | abs | worst | signed | 普 abs | 普 worst | 卡 abs | 卡 worst |
|---|---:|---:|---:|---:|---:|---:|---:|
| global mean | 10.967 | 67.777 | +2.434 | 6.394 | 11.872 | 12.604 | 67.777 |
| Exp | 11.797 | 42.479 | -9.802 | 4.592 | 12.636 | 14.376 | 42.479 |
| fixed 50/50（描述） | 9.621 | 50.824 | -3.684 | 4.951 | 10.188 | 11.293 | 50.824 |
| **nested-selected** | **11.352** | **54.215** | **-3.340** | **5.208** | **9.698** | **13.552** | **54.215** |

overall worst cell：mean 为 `2026-11-30/Battle 7 / electric`；Exp 为 `2026-11-23/Battle 9 / ether`；fixed 50/50 与 nested 均为 `2026-11-30/Battle 7 / electric`。

### 4.2 Outer TEAM_HELD_OUT

| 模型 | abs | worst | signed | 普 abs | 普 worst | 卡 abs | 卡 worst |
|---|---:|---:|---:|---:|---:|---:|---:|
| global mean | 11.616 | 70.873 | +3.332 | 6.899 | 12.910 | 13.305 | 70.873 |
| Exp | 11.706 | 42.444 | -9.719 | 4.515 | 12.645 | 14.280 | 42.444 |
| fixed 50/50（描述） | 9.590 | 52.502 | -3.193 | 5.303 | 10.351 | 11.125 | 52.502 |
| **nested-selected** | **9.865** | **52.502** | **-2.872** | **5.862** | **10.772** | **11.297** | **52.502** |

overall worst cell：mean 为 `2026-11-30/Battle 7 / electric`；Exp 为 `2026-11-23/Battle 9 / ether`；fixed 50/50 与 nested 均为 `2026-11-30/Battle 7 / electric`。

## 5. 逐 outer 权重

`w(mean)+w(Exp)=1`。inner abs 是选权目标；outer abs/worst 在权重冻结后计算。

### 5.1 LOBO 16 folds

| outer held-out | w(mean) | w(Exp) | inner cells | inner abs | outer abs | outer worst |
|---|---:|---:|---:|---:|---:|---:|
| 2026-11-27/Attempt 3 | 0.60 | 0.40 | 33 | 9.488 | 6.278 | 8.282 |
| 2026-11-27/Battle 29 | 0.60 | 0.40 | 33 | 9.517 | 5.942 | 9.698 |
| 2026-11-30/Battle 6 | 0.60 | 0.40 | 33 | 9.474 | 6.283 | 9.353 |
| 2026-12-01/Battle 12 | 0.60 | 0.40 | 32 | 9.706 | 6.861 | 9.377 |
| 2026-12-03/Battle 38 | 0.65 | 0.35 | 32 | 9.913 | 3.550 | 4.034 |
| 2026-12-03/Battle 41 | 0.60 | 0.40 | 32 | 9.814 | 3.671 | 4.683 |
| 2026-11-22/Battle 3 | 0.75 | 0.25 | 33 | 10.741 | 2.515 | 3.071 |
| 2026-11-23/Battle 5 | 0.55 | 0.45 | 33 | 9.853 | 5.305 | 5.785 |
| 2026-11-23/Battle 9 | 0.60 | 0.40 | 33 | 8.688 | 23.213 | 39.506 |
| 2026-11-24/Battle 11 | 0.20 | 0.80 | 33 | 9.066 | 20.297 | 22.393 |
| 2026-11-24/Battle 12 | 0.60 | 0.40 | 33 | 9.447 | 8.598 | 13.163 |
| 2026-11-25/Battle 15 | 0.75 | 0.25 | 33 | 9.323 | 12.254 | 14.799 |
| 2026-11-27/Battle 36 | 0.60 | 0.40 | 33 | 8.827 | 17.838 | 18.502 |
| 2026-11-30/Battle 1 | 0.60 | 0.40 | 33 | 8.541 | 23.752 | 29.459 |
| 2026-11-30/Battle 2 | 0.65 | 0.35 | 33 | 9.258 | 11.182 | 14.330 |
| 2026-11-30/Battle 7 | 0.60 | 0.40 | 33 | 8.675 | 26.565 | 54.215 |

LOBO 的 Exp 权重范围为 **0.25–0.80**，并非稳定常数；多数折为 0.40，但少数小样本折明显偏移。

### 5.2 TEAM_HELD_OUT 5 folds

| outer held-out team | w(mean) | w(Exp) | inner cells | inner abs | outer abs | outer worst |
|---|---:|---:|---:|---:|---:|---:|
| 普薇蕾 | 0.60 | 0.40 | 29 | 9.678 | 6.203 | 9.892 |
| 普薇柚 | 0.70 | 0.30 | 26 | 10.691 | 5.718 | 10.772 |
| 卡薇柚 | 0.75 | 0.25 | 33 | 10.741 | 2.515 | 3.071 |
| 卡薇蕾 | 0.50 | 0.50 | 19 | 3.274 | 13.550 | 52.502 |
| 卡薇柳 | 0.60 | 0.40 | 33 | 9.447 | 8.598 | 13.163 |

卡薇蕾只有 19 个 inner cells，且 outer worst 达 52.502%；不能把该 fold 的 0.50 权重解释为稳定队伍特化结论。

## 6. Full-fit 最终权重（非独立证据）

| 标记 | w(mean) | w(Exp) | OOF selection abs | refit abs | refit worst | refit signed | 普 refit abs | 卡 refit abs |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **full-fit** | **0.60** | **0.40** | 9.407 | 9.356 | 54.006 | -2.483 | 5.040 | 10.901 |

refit 行为使用全量最终基座在同一 35 cells 上的描述性重拟合结果，不是新的 holdout。机读 JSON 同时保存完整 OOF 网格、最终参数、pair 指标和 `independentEvidence:false`。

## 7. 实测验证

执行：

```bash
node --check scripts/experiments/disorder/algorithm_options.mjs && node scripts/experiments/disorder/algorithm_options.mjs
```

退出码 **0**。stdout 尾部：

```text
  reproduction maxTickError=3.371e-8 maxDamageError=3.712e-2
TEAM_HELD_OUT split=b064d505fb8a71f268b2a2ab9feb3ffbc78cdac79e7b98081f0b0ea56ed4551d
  nested abs=9.865 worst=52.502
  fixed50 abs=9.590 worst=52.502 (descriptive)
  outer weights=普薇蕾:0.40, 普薇柚:0.30, 卡薇柚:0.25, 卡薇蕾:0.50, 卡薇柳:0.40
  reproduction maxTickError=4.091e-8 maxDamageError=4.030e-2
full-fit expWeight=0.40 meanTicks=8.568720379146919 lambda=0.07300744029026313 (not independent evidence)
wrote docs-local/disorder-algorithm-options-20261205/nested-results.json
```

自校验覆盖两个协议各 35 个 outer scoring cells：

| 协议 | max fold λ 差 | max tick 差 | max damage 差 | 保存 overall 指标最大差 |
|---|---:|---:|---:|---:|
| LOBO | 2.515e-9 | 3.371e-8 | 0.0372 | 0.000447 pp |
| TEAM_HELD_OUT | 2.355e-9 | 4.091e-8 | 0.0404 | 0.000364 pp |

保存折 λ 是近似优化后的 9 位小数，因此 λ 断言容差为 `5e-9`；更严格的 tick、damage 与指标对拍限制实际影响。未运行 full/core/check/optIn；后续由总工按显式路径分批提交，未 push。

## 8. 文件与限制

- 新增候选脚本：`scripts/experiments/disorder/algorithm_options.mjs`，首行含 `@zc-candidate disorder-algorithm-options`。
- 新增正式报告：`docs/research/disorder/algorithm-options-20261205.md`。
- 生成结果：`docs-local/disorder-algorithm-options-20261205/nested-results.json`，不 commit。
- nested 工人未改 `manualBoardData`、replay、DLL、原始日志、生产源码、UI/store 或默认选项；总工另批完成下述显式生产接口，默认 **没有变化**。
- 样本仅 16 battles / 35 scoring cells；LOBO 权重波动和 worst-cell 退化表明泛化证据不足。
- 只消费保存 JSON，无法在本任务内独立复核原始日志抽取；不重跑 E0–E4 是本任务的明确限制。
- 本报告是 `candidate_ready`，不是 `production_ready`；production promotion 与 auto-default stop gate 均为 blocked，未虚假通过。

## 9. 生产可选接口与默认裁决（总工汇合）

`src/core/anomalyPool/disorderApproximation.ts` 导出 `resolveDisorderApproximation` 与三个命名预设：`DISORDER_GLOBAL_MEAN_FULL_FIT`、`DISORDER_EXPONENTIAL_OVERWRITE_FULL_FIT`、`DISORDER_NESTED_MEAN_EXP_FULL_FIT`。调用方经 `AnomalyPoolInput.disorderApproximation` 显式传入；也可直接用 `legacy-alpha` / `continuous-tick` 或版本化自定义模型。没有 UI/store 默认接线或 auto。

| 选项/程序 | LOBO abs/worst | TEAM abs/worst | 适用场景与独立边界 |
|---|---:|---:|---|
| legacy α（默认回退） | 18.079/44.061 | 18.079/44.061 | 无拟合、行为冻结；并非唯一可用算法 |
| continuous tick | 15.848/未冻结 | 未测 | 无拟合的取整敏感性对照；缺少完整跨场证据 |
| global mean | 10.967/67.777 | 11.616/70.873 | 优先平均绝对误差；最坏单元明显退化，不能 auto |
| global Exp | 11.797/42.479 | 11.706/42.444 | 优先最坏单元与普薇；平均误差不如 mean |
| nested 选权程序 | 11.352/54.215 | 9.865/52.502 | 评价的是每折 inner 选权程序，不是固定 0.60/0.40 的直接分数 |
| 固定 0.60/0.40 full-fit 预设 | 无独立直接分数 | 无独立直接分数 | refit 9.356/54.006 仅描述；可显式试验，不宣称独立精度 |

命名组合与原子选项共用同一 profile：伤害、DoT budget 与轴内/轴外重算不会分裂；完整显式 apply/overwrite 生命周期始终优先。全量预设的参数来自同 16 场最终拟合，和上述留出评估分开；未来新场 holdout 未消费。默认不改的理由是 mean/worst 多目标没有共同优胜者，nested 权重跨折波动且最坏单元超过 legacy。

### 最终验证

- pure：`npx vitest run src/core/anomalyPool/__tests__/disorderApproximation.test.ts` → **1 file / 16 tests passed**。
- 生产集成：`npm run test:scope -- src/composables/__tests__/anomalyAlgorithmOptions.test.ts` → **1 file / 6 tests passed**，含命名 0.60/0.40 组合与两个原子预设的生产接缝对拍。
- 同接缝触达回归：anomalyAggregateBudget **8/8**、anomalyExplicitProduction **5/5**、anomalyAxisStunVuln **11/11**；与 pure/集成合计 **46 项测试通过**。
- `npx vue-tsc -b`：exit **2**，共 **18 error TS**，全部位于并行的 runReplayAdapter、beta/1601v6、auditMoveFusions；本线文件命中 **0**。
- 未跑 full/core/check/optIn；没有默认晋升、auto 或独立新场精度声明。
