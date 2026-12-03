# Battle16 实战对照（calculator-replay/1）

STATUS: UNRESOLVED

- 场次：`2026-11-25 Battle 16`；队伍：克拉蕾(1611)＋洛克茜(1621)＋丽娜(1211)。
- 输入：`calculator-config.json`＋`calculator-replay.json`；没有回读 CSV，没有重算逐击伤害。
- 严格适配结果：`RunReplayModeledRejectionError`。`enemy.bodySize="large"` 是**假设值**，`affectedRows=1745`，命中 `nullPolicy.rejectOnModeled=["bodySize"]`。
- 诊断预测：仅在探针副本中移除该拒绝项，保留「假设值」诊断；没有修改输入包或引擎。以下计算器数字均来自这次诊断快照，**不代表严格导入通过**。
- 次数差异率 = `(计算器 - 实战) / 实战`；Top 5 只排有实战 `actionInstance` 且 moveId 已知的动作。真人次数差异本身不判计算器错。

## 1. 结构

### 1.1 按 moveId 次数差异 Top 5

| 角色 | moveId | 动作 | 计算器执行行次数 | 实战动作实例 | 差异率 |
|---|---|---|---:|---:|---:|
| 洛克茜 | 1621020 | 风眼 | 11 | 2 | +450.00% |
| 克拉蕾 | 1611010 | 强化特殊技：血华誓·铸锋秘术 | 1 | 5 | -80.00% |
| 洛克茜 | 1621012 | 终结技：葬夜安魂曲 | 3 | 2 | +50.00% |
| 洛克茜 | 1621007 | 强化特殊技：小心风寒 | 11 | 8 | +37.50% |
| 克拉蕾 | 1611020 | 连携技：血华誓·血契共鸣 | 8 | 6 | +33.33% |

证据：计算器 `resourceResult.characters[].executions[]`；实战 `axis.actionInstances[]`。衍生行与 canonical 动作不是同一粒度，因此本表用于结构归因，不直接判错。

### 1.2 终结 / 连携 / 强特

| 角色 | 终结：计算器 / 实战 | 连携：计算器 / 实战 | 强特：计算器 / 实战 |
|---|---:|---:|---:|
| 克拉蕾 | 3 / 3 | 8 / 6 | 1 / 5 |
| 洛克茜 | 3 / 2 | 0 / 0 | 11 / 19 |
| 丽娜 | 2 / 4¹ | 0 / 0 | 13 / 10 |
| **合计** | **8 / 9（-11.11%）** | **8 / 6（+33.33%）** | **25 / 34（-26.47%）** |

¹ 丽娜实战 4 次终结中，2 次为 `moveId=1211017`，另 2 次 `moveId=null`（`summary.actionCounts` 归在 `Rina|ultimate|unknown`），不参与 moveId Top 5。

强特采用每角色 canonical 次数：克拉蕾取执行行 `1611010.count=1`，洛克茜/丽娜取 `executedExSpecialCount`。`resourceResult` 的克拉蕾 `executedExSpecialCount=0` 不覆盖其锐能强特执行行，故资源计数器合计为 24，而执行行口径合计为 25；两者没有混用。

**结构分档：EXPLAINED。** 差异可回指真人轴、衍生行粒度和两个 null moveId；这些差异不能证明伤害公式错误。普攻、毁伤和部分衍生行只有伤害、没有动作实例，不能写成「实战 0 次」。

## 2. 归属

### 2.1 总伤与 per-owner

| 归属 | 计算器伤害 | 实战伤害 | 差异率 | 分档 |
|---|---:|---:|---:|---|
| **队伍合计** | **106,445,090.84** | **108,052,361** | **-1.49%** | **PASS** |
| 克拉蕾 | 88,854,328.03 | 96,426,220 | -7.85% | UNRESOLVED |
| 洛克茜 | 13,680,771.89 | 9,047,243 | +51.21% | UNRESOLVED |
| 丽娜 | 3,909,990.92 | 2,576,583 | +51.75% | UNRESOLVED |
| unknown | 0 | 2,315 | 不适用 | 输入缺口 |

证据：计算器 `damagePoolRows[].totalDamage` 按 `agentId` 聚合；实战 `summary.totalDamage / summary.byOwner`。队伍总伤接近不覆盖角色归属差异。

### 2.2 次数 / 面板 / 机制三块归因

| 归属 | 次数差异 | 面板差异（replay observed） | 机制差异 | 结论 |
|---|---|---|---|---|
| 克拉蕾 | 强特 1/5、连携 8/6；终结同为 3 | 主直伤缺少 observed DEF；仅 2 条 null moveId 的 ATK 观测，不能代表主直伤 | 终结同次数仍差 -25.35%；锐化与失衡乘区未闭合 | UNRESOLVED |
| 洛克茜 | 强特 11/19、终结 3/2 | observed ATK 均值 3314.353（387 击），计算器 3234.849，-2.40% | 可比 moveId 的单次伤害比为 27.82%～159.82%，方向不一致 | UNRESOLVED；次数与 -2.40% ATK 均不足以单独解释 +51.21% |
| 丽娜 | 强特 13/10；终结另有 2 次 null moveId | observed ATK 均值 2808.893（419 击），计算器 2799.796，-0.32% | 已知终结同为 2 次仍差 -7.03%；普攻实例缺失 | UNRESOLVED；ATK 不能解释该终结差异 |

敌人基础防御：计算器 2816 = `replay.enemy.defense.value` 2816（**反解值**）。`defReductionPerRow` 共 1527 条、spread 74.981388，已原样保留但没有塌缩成常数；当前诊断引擎未消费逐行值，列入输入缺口。

### 2.3 同次数伤害判据与最小复现

| 角色 / moveId | 次数：计算器 / 实战 | 计算器伤害 | 实战伤害 | 差异率 | 已排除 | 分档 |
|---|---:|---:|---:|---:|---|---|
| 克拉蕾 / 1611021 | 3 / 3 | 11,295,112.48 | 15,131,734 | **-25.35%** | 次数；倍率 4504.8% vs 4504.83%；双方均计为失衡内 | **UNRESOLVED** |
| 丽娜 / 1211017 | 2 / 2 | 724,812.12 | 779,626 | **-7.03%** | 次数；ATK 仅约 -0.4%，不足以解释 | **UNRESOLVED** |

克拉蕾终结的机制排除表：

| 项 | 计算器 | 实战 replay | 判断 |
|---|---|---|---|
| 执行倍率 | `executions[1611021].damageMultiplier=4504.8` | 三次平均 `Σdamage_mv_pct/3=4504.83` | 一致，排除倍率 |
| 锐暴 | `sharpCritDmg=193.28%` | `laceration_multiplier=2.9328` | 一致 |
| 风场侵染 | `infectionZoneBonus=18%`、`windInfectionRate=100%` | `windswept_taken_multiplier=1.1800001` | 一致 |
| 锐化增伤 | `electricSharpDmg=10%` | `sharp_dmg_multiplier=1.1800001` | 差 8 个百分点，未闭合 |
| 失衡乘区 | 行 `stunAppliedMult=2.1` | `stun_multiplier=1.8` | 不一致，未闭合 |
| 通用/元素增伤 | `dmgBonus=72.8`、`electricDmg=40` | `dmg_bonus_multiplier=1.83` | 需按行公式继续拆，暂不猜归因 |

**最小复现（不修改引擎）：**

```bash
npx vitest run --config .zc/perf/vitest.probe.config.ts .zc/perf/replayBattle16.probe.test.ts --maxWorkers=1
```

复现后对照：

- 计算器：`damagePoolRows[id="direct-0-1611021"] = { count:3, totalDamage:11295112.4758 }`。
- 实战：`summary.actionCounts["Claret|ultimate|1611021"]=3`；`summary.byOwnerMove["Claret|1611021"].damage=15131734`。
- 结论：满足「同次数伤害对不上」，但尚不能区分适配输入缺失与引擎机制错误，所以**不宣布引擎 bug、不改引擎**。

## 3. 失衡

| 指标 | 计算器 | 实战 replay | 差异 / 判断 |
|---|---:|---:|---|
| 失衡次数 / 段数 | 4 | 4 个 valid timer 窗；3 个 true Daze 段 | 与 valid timer 一致；不能用 true Daze 段直接判计算器错 |
| 无效 / 同瞬态窗 | — | 8 | 已先检查 `axis.stunWindows[].valid` |
| 失衡内伤害 | 82,806,679.03 | 71,899,480 | +10,907,199.03 |
| 失衡内伤害占比 | 77.79% | 66.54% | **+11.25 个百分点，UNRESOLVED** |

证据：计算器 `stunPoolResult.stunCount` 与行级 `stunWindowCoverage`；实战 `summary.stun.validWindowCount`、`axis.stunWindows`、`summary.byOwner[].stunnedDamage`。

**分档：次数 EXPLAINED；伤害占比 UNRESOLVED。** valid 分类已排除「4 对 3 就是计算器错」的误判；但角色行放置差异尚未闭合——洛克茜计算器/实战失衡内伤害为 3,793,432.89 / 390,657，丽娜为 1,084,170.42 / 1,533,549，不能用一句「合理误差」带过。

## 4. 覆盖率

| 参数 | 计算器使用值 | replay 实测 | 差值 / 分档 | 口径判断 |
|---|---|---|---|---|
| 克拉蕾残痕覆盖 | 默认 100%（`claret.gashCoverage`，无手调覆盖） | 只有 26 次毁伤触发；没有「可命中残痕机会数 → 命中率」字段 | 无法算同口径差；UNRESOLVED | 输入缺口；不能用 26/32 冒充实测覆盖率 |
| 风化侵染 | `windCoverageRate=100%`（时间口径） | 1354 / 1527 个正向伤害击带 `windswept_taken_multiplier>1`，击口径 88.67% | 表面差 **11.33 个百分点**；EXPLAINED | **比较口径问题**：时间覆盖 vs 击覆盖，不能据此判实战操作或计算器错误；需补时间窗实测 |
| 巡空枪势 / 砥砺 | N/A | N/A | N/A | 属于希格莉德(1591)，不在本场队伍，禁止硬套到其他角色 |
| 音擎 / 驱动盘 / 队友 buff | effective 手调表基本为空，按引擎默认/自动推导 | replay 的多项 buff 只有 span 证据 | 不伪造百分比差 | 默认值不是实测值；只有同名字段和同分母才可比较 |

## 5. 分档结论

| 维度 | 分档 | 依据 |
|---|---|---|
| 队伍总伤 | **PASS** | -1.49%，小于 5% |
| 结构 | **EXPLAINED** | 真人轴、canonical/衍生行粒度、null moveId 与未提取实例均可定位 |
| 角色归属 | **UNRESOLVED** | 三名角色分别为 -7.85% / +51.21% / +51.75%；次数和 ATK 不足以闭合 |
| 失衡次数 | **EXPLAINED** | 计算器 4 = valid timer 窗 4；true Daze=3 是另一分类 |
| 失衡内伤害占比 | **UNRESOLVED** | +11.25 个百分点，角色窗口归属未闭合 |
| 覆盖率 | **EXPLAINED / UNRESOLVED** | 风化 11.33pp 是时间/击口径差；残痕实测命中率缺输入 |
| **整场总档** | **UNRESOLVED** | 克拉蕾与丽娜满足「同次数伤害对不上」；以下原因已排除，但机制/输入原因尚未闭合 |

**已排除：**队伍总量大幅偏差、真人次数差作为克拉蕾终结的解释、终结倍率错、锐暴/风场侵染未生效、valid 失衡窗分类误判、丽娜 ATK 作为其终结差异的充分解释。

**仍未排除：**per-row 防御未进入当前引擎预测、锐化 10% 对实战 18%、失衡乘区 2.1 对 1.8、通用/元素增伤行级拆分、残痕实测覆盖率缺失。没有直接修改引擎。

## 输入缺口

1. **严格导入阻断：**`enemy.bodySize` 为 modeled「假设值」，`affectedRows=1745`；诊断预测不等于严格导入通过。
2. **逐技能等级无消费通道：**`skillLevels/skillLevelsByType` 已保留，当前计算器 store 没有对应输入，不能声称已应用。
3. **perRow 防御未进入计算：**1527 条 `defReductionPerRow` 已保留，未平均、未取 candidates、未替换成默认减防。
4. **动作实例不全：**普攻、毁伤和部分衍生行只有伤害；`actionInstances=0` 是未提取，不是实战零次。
5. **克拉蕾主直伤面板缺直接观测：**没有足够 observed DEF；两条 ATK 观测为 null moveId，未用来猜主直伤面板。
6. **残痕覆盖率缺分母：**没有可命中残痕机会数，不能从 26 次触发反推百分比。
7. **丽娜两个终结 moveId=null：**计入终结总数 9，不参与 moveId 排名；对应伤害 8481。
8. **unknown owner：**实战 2315 伤害没有可映射角色，未分摊给三名角色。
9. **provenance：**`defense/defReduction/stunTime/stunVuln` 均为「反解值」；中性抗性为「假设值」。其中 damage RES 的 physical/electric/wind 分别影响 111/1210/384 行，stun RES、anomaly RES、`anomalyCoeff/bossAnomalyCoeff` 各影响 1745 行；fire/ice/ether damage RES、`bossStunGift/invincibleTime` 的 affectedRows=0。所有假设均保留 affectedRows，没有替换成「训练木桩默认抗性」。
