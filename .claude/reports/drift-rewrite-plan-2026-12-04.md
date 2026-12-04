STATUS: done
<!-- zc-report
{"version":1,"task":"drift-rewrite-plan-2026-12-04","mode":"production","status":"production_ready","files":[],"stopGates":[]}
-->

# 60条 drift 判断汇总与7条改写新旧文案

跨午夜说明：五组判断于2026-12-04完成；可安全写回的4条改写于2026-12-05落盘。

## 总结算

- 全部60条已逐条判断：**已盖章53 / 需改写7 / 需删0**；无需用户裁决的游戏语义卡点。
- 实际写回12条 = 8条仅据链盖章 + 4条正文改写；`zc drift` 实测 **60→48**，断锚/缺据0。
- 队列剩余48 = 45条“判断仍成立但由对应WIP线写回复核日期” + 3条“新文案已备、文件仍有非本线WIP”。只读判断没有被冒充成出队。
- 7条需改写都能从当前代码与现有raw/测试确定新口径，没有“不知道为什么”的条目。

盖章唯一形式：仅在原“据”链尾部追加 `·复核@YYYY-MM-DD`；不得改口径正文、验、锚、信或删除历史日期。需改写是另一类操作，必须保留旧文案供diff。

## 已保存批次

| hash | 内容 |
| --- | --- |
| 128b06bb | clean-core 6条盖章及逐条证据 |
| f0047781 | clean-composables 2条盖章，3条需改写与1条租约受阻 |
| e7f030a4 | 首批6条独立复审、52条风险排序、dirty-engine 14/1/0 |
| 6564e4b8 | dc-lns + 紊乱 + 标准异常3条正文改写 |
| 7ffe2f88 | dirty-scripts 10/2/0 + dirty-mechanics 20/1/0 |
| 1c42cfc8 | 琉音强特估时正文改写 |

## 七条改写的新旧文案

### 1. engine:抽卡规划/dc-lns

- 文件：`src/composables/pullPlannerLns.ts`
- 状态：已写回 6564e4b8
- 判定：新增入口预算与停止状态；窗口常量保留。

旧文案：

```text
* @fact engine:抽卡规划/dc-lns 口径: 精修层采纳口径 = 字典序双目标（总分降序优先，同分时累计花费升序；结果总分单调不劣于 beam 的 incumbent）；破坏窗口 = 连续期（银行链决定），依赖簇 = 同一张卡的购买期集合，窗口与之部分相交即不可冻结（freeze set ⊆ D）；修复用同序支配剪枝（同 期×持有集×银行 只留字典序更优者）；预算与窗口长度是模块常量而非入口旋钮 | 据 文献 Knutar Lewander–Flener–Pearson@2025（CP 2025 doi 10.4230/LIPIcs.CP.2025.20）+ 实测@2026-11-12（beam(2) 零增益 / LNS +5.35%）+ 实测@2026-11-16 复测（beam(1)=beam(2)=47082.41 / +LNS=50445.68 即 +7.14%；绝对分随 catalog 变、比值不变）+ 用户@2026-11-12（「参考这文献试试搭建这个系统」+ 转述的「同分时最小化菲林冗余消耗」次要目标） | 验 src/composables/__tests__/pullPlannerLns.test.ts | 锚 src/composables/pullPlannerLns.ts#improveWithLns + src/composables/pullPlannerLns.ts#curateNeighbourhood | 信 高
```

新文案：

```text
* @fact engine:抽卡规划/dc-lns 口径: 精修层采纳口径 = 字典序双目标（总分降序优先，同分时累计花费升序；结果总分单调不劣于 beam 的 incumbent）；破坏窗口 = 连续期（银行链决定），依赖簇 = 同一张卡的购买期集合，窗口与之部分相交即不可冻结（freeze set ⊆ D）；修复用同序支配剪枝（同 期×持有集×银行 只留字典序更优者）；窗口长度仍只取模块常量 LNS_DEFAULT_WINDOW_LENGTHS，单次修复节点预算与外层 incumbent 修复次数预算分别可由 LnsRunOptions.repairMaxEvaluations / maxEvaluations 覆盖（缺省 DEFAULT_REPAIR_LIMITS.maxEvaluations / iterations），停止状态由 exhausted 与 stopReason（completed/budget/cancelled/no-windows）显式报告，budget 不代表已证最优 | 据 文献 Knutar Lewander–Flener–Pearson@2025（CP 2025 doi 10.4230/LIPIcs.CP.2025.20）+ 实测@2026-11-12（beam(2) 零增益 / LNS +5.35%）+ 实测@2026-11-16 复测（beam(1)=beam(2)=47082.41 / +LNS=50445.68 即 +7.14%；绝对分随 catalog 变、比值不变）+ 用户@2026-11-12（「参考这文献试试搭建这个系统」+ 转述的「同分时最小化菲林冗余消耗」次要目标）·复核@2026-12-05 | 验 src/composables/__tests__/pullPlannerLns.test.ts | 锚 src/composables/pullPlannerLns.ts#improveWithLns + src/composables/pullPlannerLns.ts#curateNeighbourhood | 信 高
```

### 2. engine:anomaly/紊乱·失衡易伤

- 文件：`src/composables/resourceCalc/damagePoolAnomaly.ts`
- 状态：已写回 6564e4b8
- 判定：新增显式事件路径，同时保留旧聚合路径限定。

旧文案：

```text
// @fact engine:anomaly/紊乱·失衡易伤 口径: 紊乱是瞬时事件，轴模式按 **bossAnomalyState 逐窗状态链推出的替换型紊乱点**切成轴内/轴外两段（轴内吃满失衡易伤 stunned=1、轴外 stunned=0，两段各用同一套紊乱结算重算，不按加权均值缩放）；轴内总次数 = Σ(每个代表窗紊乱点数 × windowAlloc)，超出池 disorderCount 时按元素权重整分压回；非轴保持池级时间覆盖率 stunCoverage | 据 用户@2026-11-29「紊乱可以接啊，失衡轴内有异常状态计算，覆盖就是失衡了」·用户@2026-11-29「轴内可以先决定一部分内容，剩下的自动计算模块再算 out 的」 | 验 src/composables/__tests__/anomalyAxisStunVuln.test.ts | 锚 src/composables/resourceCalc/damagePoolAnomaly.ts#emitAnomalyRows | 信 确认
```

新文案：

```text
// @fact engine:anomaly/紊乱·失衡易伤 口径: 紊乱是瞬时事件；有 damageInputs.disorder.explicitEvents 时一 detail = 一 eventId，轴模式仅在 axisWindowDuration 存在且 overwrittenAt < axisWindowDuration 时取 stunned=1、否则取 0，并逐事件用同一套紊乱结算重算，非轴保持池级时间覆盖率 stunCoverage；无显式事件的聚合路径仍按 bossAnomalyState 逐窗状态链推出的替换型紊乱点切轴内/轴外两段（stunned=1/0，各段重算而非加权均值缩放），轴内总次数 = Σ(每个代表窗紊乱点数 × windowAlloc)，超出池 disorderCount 时按元素权重整分压回 | 据 用户@2026-11-29「紊乱可以接啊，失衡轴内有异常状态计算，覆盖就是失衡了」·用户@2026-11-29「轴内可以先决定一部分内容，剩下的自动计算模块再算 out 的」·复核@2026-12-05 | 验 src/composables/__tests__/anomalyAxisStunVuln.test.ts | 锚 src/composables/resourceCalc/damagePoolAnomaly.ts#emitAnomalyRows | 信 确认
```

### 3. engine:anomaly/标准异常行·失衡易伤

- 文件：`src/composables/resourceCalc/damagePoolAnomaly.ts`
- 状态：已写回 6564e4b8
- 判定：新增非DoT时点与DoT tick拆窗，同时保留旧聚合路径。

旧文案：

```text
// @fact engine:anomaly/标准异常行·失衡易伤 口径: 轴模式按「该元素异常触发在轴内占比」inWindowFraction(element) 结算失衡易伤，非轴模式保持池级时间覆盖率 stunCoverage（均匀分布假设）；标准异常事件是瞬时的（与强击同族），只有落在失衡窗内那一次才吃易伤 —— 池级覆盖率只是把「玩家能不能把高质量招式攒进失衡」当成均匀分布 | 据 用户@2026-11-28「风化如果是强击那种一次异常事件，那显然在易伤内才会吃易伤」·用户@2026-11-28「想完全精确，一定要轴模式」·用户@2026-11-28「要接线前面说的失衡轴模式的异常计算」·复核@2026-12-02 | 验 src/composables/__tests__/anomalyAxisStunVuln.test.ts | 锚 src/composables/resourceCalc/damagePoolAnomaly.ts#emitAnomalyRows | 信 确认
```

新文案：

```text
// @fact engine:anomaly/标准异常行·失衡易伤 口径: 标准异常的非 DoT 单次事件是瞬时的（与强击同族），只有落在失衡窗内那一次才吃满失衡易伤；显式生命周期路径（explicitEvents 且非风）在轴模式且有 axisWindowDuration 时按 apply.at < axisWindowDuration 判非 DoT 的 stunned=1/0，并按 tickTimes < axisWindowDuration−1e-9 将 DoT 拆成轴内/轴外两段，缺窗长时轴模式回落 inWindowFraction(element)，非轴保持 stunCoverage；无显式事件的聚合路径仍在轴模式且 inStunAnomalyState 存在时按 inWindowFraction(element)、其余按 stunCoverage 结算（覆盖率均为均匀分布假设） | 据 用户@2026-11-28「风化如果是强击那种一次异常事件，那显然在易伤内才会吃易伤」·用户@2026-11-28「想完全精确，一定要轴模式」·用户@2026-11-28「要接线前面说的失衡轴模式的异常计算」·复核@2026-12-02·复核@2026-12-05 | 验 src/composables/__tests__/anomalyAxisStunVuln.test.ts | 锚 src/composables/resourceCalc/damagePoolAnomaly.ts#emitAnomalyRows | 信 确认
```

### 4. agent:1481/强特计划估时

- 文件：`src/mechanics/agents/liuyin.ts`
- 状态：已写回 1c42cfc8
- 判定：纯伤害抱拳改为失衡反馈兑现且缺省0，不再按全部终结技。

旧文案：

```text
// @fact agent:1481/强特计划估时 口径: 琉音必要时间 = 三强特（石头0.617/剪刀0.867/布1.383 × 轮转次数）+ 送客（转大次数+终结技次数 × farewellActionTime），由 estimateExSpecialTime 计账——通用公式只按单段计会漏 剪刀/布/送客 ≈15s，折叠积分器把漏差风卷成必要时间虚高（1591/1481 队 pass0 excess 15.1s 的来源）；强化A（猜拳把戏）从平A池 carve 不进必要时间 | 据 实测@2026-09-06 + sigrid 同款修复·复核@2026-09-08·复核@2026-09-25·锚未变@2026-09-27·复核@2026-09-30·复核@2026-10-07·复核@2026-10-09（r760 只换额外能力读口）·复核@2026-10-09（r761 删 extraAbilityActive 透传，口径不变）·复核@2026-10-09（r762 改经 liuyinSourceOf 装配，口径不变） | 验 src/mechanics/__tests__/liuyin.test.ts#强特计划估时 | 锚 src/mechanics/agents/liuyin.ts#liuyinExSpecialTime | 信 高
```

新文案：

```text
// @fact agent:1481/强特计划估时 口径: 琉音必要时间 = 三强特（石头0.617/剪刀0.867/布1.383 × 轮转次数）+ 送客（好评转大窗 promoteFarewellCount + 经失衡缺口反馈兑现的纯伤害抱拳 pureDamageFarewellCount）× farewellActionTime；纯伤害抱拳不超过自身终结技次数，缺省/首轮为0，不再按全部自身终结技次数计；仍由 estimateExSpecialTime 计账，强化A（猜拳把戏）从平A池 carve 不进必要时间，逐招合轴只影响 comboAlignTime、不改上述 necessaryTime | 据 实测@2026-09-06 + sigrid 同款修复·复核@2026-09-08·复核@2026-09-25·锚未变@2026-09-27·复核@2026-09-30·复核@2026-10-07·复核@2026-10-09（r760 只换额外能力读口）·复核@2026-10-09（r761 删 extraAbilityActive 透传，口径不变）·复核@2026-10-09（r762 改经 liuyinSourceOf 装配，口径不变）·复核@2026-12-05 | 验 src/mechanics/__tests__/liuyin.test.ts#强特计划估时 | 锚 src/mechanics/agents/liuyin.ts#liuyinExSpecialTime | 信 高
```

### 5. engine:失衡次数不动点

- 文件：`src/composables/resourceCalc/ultimatePromote.ts`
- 状态：待对应WIP线写回
- 判定：新增 observedDazeTotal 覆写例外；验/锚也须按报告补 stunPool 与 yixuan 测试。

旧文案：

```text
// @fact engine:失衡次数不动点 口径: **非轴**失衡次数 = 时间守恒不动点 floor(N*)——窗口占用 N×窗长，剩余时间才攒条；连续闭式 N*=(g+gf−r)/((1−r)+g·x)（g=毛失衡/阈值、gf=Boss白送/阈值、r=雨果返还、x=单窗时长/有效时间），calcStunPool 传 stunWindowFraction，环检测兜底。**轴模式**（有轴内份额提供者且未锁定）不用该闭式：2026-10-28 起未覆盖窗口残差分摊已删，windowTimeFraction 恒 0，只按逐招 inAxisFraction 作废，并对连续 N 二分池自身的不动点 h(N)=continuousStunCount(pool(N))−N；锁定次数（CC-305）时钉在 N 不迭代 | 据 用户@2026-09-10「顺序不对：应先攒够再开窗，剩余时间不足则收敛于此」·前身口径 用户@2026-09-08 + 用户实测@2026-09-08（实战对比部署 雅/南宫/柚叶 vs 基塔布鲁·滞变畸兽 显示 0 次；同配置冷启动 4/热启动 0）+ 时间守恒不动点自洽（合并原重复「据」槽）·复核@2026-09-25·复核@2026-09-27·复核@2026-09-30·复核@2026-10-07（r715 订正：轴模式自 CC-469′b（bf308785）起二分池自身不动点，不再轴/非轴统一走闭式）·复核@2026-10-08·复核@2026-12-02 | 验 src/composables/resourceCalc/__tests__/liuyinPromote.test.ts + src/composables/__tests__/runArchiveDeploy.test.ts | 锚 src/composables/resourceCalc/ultimatePromote.ts#promoteFixpoint | 信 确认
```

新文案：

```text
// @fact engine:失衡次数不动点 口径: **缺省预测路径**（未传 `enemy.observedDazeTotal`）时，**非轴**失衡次数 = 时间守恒不动点 floor(N*)——窗口占用 N×窗长，剩余时间才攒条；连续闭式 N*=(g+gf−r)/((1−r)+g·x)（g=毛失衡/阈值、gf=Boss白送/阈值、r=雨果返还、x=单窗时长/有效时间），calcStunPool 传 stunWindowFraction，环检测兜底；**轴模式**（有轴内份额提供者且未锁定）不用该闭式，windowTimeFraction 恒 0，只按逐招 inAxisFraction 作废，并对连续 N 二分池自身的不动点 h(N)=continuousStunCount(pool(N))−N。**实战观测例外**：传入 `enemy.observedDazeTotal` 时，calcStunPool 在逐招结算后直接覆写 totalStunBuildUp，池次数由观测总量、Boss白送与返还决定；轴侧仍对覆写后的 pool(N) 求 h(N)，逐招 fraction 不再决定池总次数，非轴闭式仍只由 grossStunBuildUp 推候选 N，不能拿它概括返回池的观测次数。锁定次数（CC-305）时钉在 N 不迭代 | 据 用户@2026-09-10「顺序不对：应先攒够再开窗，剩余时间不足则收敛于此」·前身口径 用户@2026-09-08 + 用户实测@2026-09-08（实战对比部署 雅/南宫/柚叶 vs 基塔布鲁·滞变畸兽 显示 0 次；同配置冷启动 4/热启动 0）+ 时间守恒不动点自洽（合并原重复「据」槽）·复核@2026-09-25·复核@2026-09-27·复核@2026-09-30·复核@2026-10-07（r715 订正：轴模式自 CC-469′b（bf308785）起二分池自身不动点，不再轴/非轴统一走闭式）·复核@2026-10-08·复核@2026-12-02·复核@2026-12-04 | 验 src/composables/resourceCalc/__tests__/liuyinPromote.test.ts + src/composables/__tests__/runArchiveDeploy.test.ts + src/composables/__tests__/yixuanB32RealAxis.test.ts | 锚 src/composables/resourceCalc/ultimatePromote.ts#promoteFixpoint + src/core/stunPool.ts#calcStunPool | 信 确认
```

### 6. agent:1581/相变时流间歇攻击

- 文件：`src/mechanics/agents/remielle.ts`
- 状态：待对应WIP线写回
- 判定：C2总量翻倍；保留C0的N定义、12.7秒、配比与不建模1581025。

旧文案：

```text
* @fact agent:1581/相变时流间歇攻击 口径: 只录1581023/24整轮聚合行，N=后台相变时长/12.7，剔除1581025后按0.636/0.364归一化分配；整轮伤害406.7%/325.3%、失衡均567.4%，合计约N×377%伤害与N×567.4%失衡；命中行数不是施放次数，1581025不建模 | 据 CONTRACT-remielle-phaseflow.md@2026-11-25 + 用户「我目前用的平均值录的，应该相差不多」 | 验 src/mechanics/__tests__/remielle.test.ts::蕾米相变时流 | 锚 src/mechanics/agents/remielle.ts#remielleRadiantTurnRows | 信 高
```

新文案：

```text
* @fact agent:1581/相变时流间歇攻击 口径: 只录1581023/24整轮聚合行；C0的N=后台相变时长/12.7，C2只将N乘2，不改5秒Radiant Turn、12.7秒基线与两招配比；剔除1581025后按0.636/0.364归一化分配；整轮伤害406.7%/325.3%、失衡均567.4%，C0合计约N×377%伤害与N×567.4%失衡，C2合计约2N×377%伤害与2N×567.4%失衡；命中行数不是施放次数，1581025不建模 | 据 CONTRACT-remielle-phaseflow.md@2026-11-25 + 用户「我目前用的平均值录的，应该相差不多」·复核@2026-12-04 | 验 src/mechanics/__tests__/remielle.test.ts::蕾米相变时流 | 锚 src/mechanics/agents/remielle.ts#remielleRadiantTurnRows | 信 高
```

### 7. 1641·燔焰标度

- 文件：`docs/GAME_TERM_TO_CODE_FIELD.md`
- 状态：待对应WIP线写回
- 判定：×10000不变；互证例改69950→6.995、169072→16.9072。写回时另追加实际复核日期。

旧文案：

```text
- @fact 1641·燔焰标度 口径: 倍率表整型列 ×10000（同列 energy_gain 71040 → catalog 7.104 互证），attack_data/10000 = 燔焰/次，焚罪消耗 90 | 据 用户复核@2026-09-14·复核@2026-09-25·锚未变@2026-09-27·复核@2026-09-30·复核@2026-10-07·复核@2026-10-17（v12 换 [余火]→[燔焰]，标度不变） | 验 src/mechanics/__tests__/phoenix.test.ts::资源区块 | 锚 src/mechanics/agents/phoenix.ts#PHOENIX_COMBUSTION_MOVE_IDS + src/mechanics/agents/phoenix.ts#phoenixEmberIncome + src/mechanics/agents/phoenix.ts#PHOENIX_CHARGED_EMBER_COST | 信 确认
```

新文案：

```text
- @fact 1641·燔焰标度 口径: 倍率表整型列 ×10000（当前 nanoka 1641004 sp_recovery=69950 → catalog energy_recovery=6.995；attack_data_0=169072 → catalog attack_data_0=16.9072），attack_data/10000 = 燔焰/次，焚罪消耗 90。旧 71040→7.104 仅作历史例，不再作为当前互证值。 | 据 用户复核@2026-09-14·复核@2026-09-25·锚未变@2026-09-27·复核@2026-09-30·复核@2026-10-07·复核@2026-10-17（v12 换 [余火]→[燔焰]，标度不变） | 验 src/mechanics/__tests__/phoenix.test.ts::资源区块 | 锚 src/mechanics/agents/phoenix.ts#PHOENIX_COMBUSTION_MOVE_IDS + src/mechanics/agents/phoenix.ts#phoenixEmberIncome + src/mechanics/agents/phoenix.ts#PHOENIX_CHARGED_EMBER_COST | 信 确认
```

## 剩余写回交接

- 剩余3条为失衡次数不动点、蕾米相变时流间歇攻击、1641燔焰标度；快照时事实文件都有非本线未提交diff，虽未持租约也不能用整文件提交卷走他人WIP。
- 对应线收束后按上面的新旧对替换写，并保留原据链、追加实际复核日期。其余45条已判断成立，可按唯一盖章形式写回。
- 本报告 files=[]，不对任何生产文件新增停止门；这里的done指60条判断任务完成，不宣称48条已全部出队。
