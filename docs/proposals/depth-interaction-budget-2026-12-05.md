# 交互搜索：把真实求值预算变成可执行的硬约束

> 状态：独立第二批实验；必须在双坐标 N2 质量补丁之后单独测量，禁止混批。当前只有改前成本与超预算根因，未声称限预算一定无质量损失。
>
> ⚠ **尺子纠正**：下表来自未执行 `ensureAllAgentMechanics()` 的首轮 `.zc` 配置，只能证明该轻量装配下的预算溢出，不作为完整生产成本。全注册对拍后会另表重测，旧表保留作测量方法否决记录。

## 实测现状

同一五队探针、HEAD `77846624` 跑前跑后相同，默认搜索的 allocate 墙钟合计 48,079.75ms、真实求值 1178 次，加权 **40.82ms/次**。

| 队伍 | 名义 EVAL_BUDGET | 实际 evaluations | 超出 | wallMs | damage / skips |
|---|---:|---:|---:|---:|---|
| auto-1611-1141-1211 | 180 | 181 | 1 | 9974.19 | 28,539,271.52 / 1 |
| auto-1461-1521-1491 | 180 | 203 | 23 | 9554.35 | 22,801,845.10 / 5 |
| banyue-liuyin-lucia | 180 | 194 | 14 | 13443.15 | 39,894,054.06 / 0 |
| auto-1461-1031-1521 | 180 | 231 | 51 | 5964.94 | 17,809,678.92 / 0 |
| auto-1401-1411-1031 | 180 | 369 | 189 | 9143.12 | 17,588,294.91 / 0 |

`interactionOptimum.ts#createInteractionOptimumStrategy` 只在进入整轮远邻扫描前判断 `evaluations >= EVAL_BUDGET`；坐标/方向/步长循环内部没有预算判断，因此单轮可以从 179 次继续到数百次。注释与 note 写的是“跨节点试探预算”，不是总预算，本提案把它视为**成本口径不明确**，不伪报成游戏逻辑 bug。

**全注册复验后的优先级修正**：干净 `f74341bd` 旧五队求值依次为 **93 / 104 / 106 / 185 / 124**，合计 612、wall 225.79s；只有 `auto-1461-1031-1521` 超过 180，且只超 5 次。故“统一严格 180”不再是高价值独立批，先用本轮数据否决盲改；若以后改预算，必须解释逐槽收尾与远邻门槛的合计语义。

## 成熟做法与具体出处

NOMAD 官方源码快照 `82591f7`（[bbopt/nomad](https://github.com/bbopt/nomad)）：

- `src/Algos/VNSMads/VNS.cpp:243-248`：子搜索真实黑盒预算 = `dimension × VNS_MADS_SEARCH_MAX_TRIAL_PTS_NFACTOR`，通过 `setLapMaxBbEval` 交给统一 EvaluatorControl；
- `src/Eval/EvaluatorControl.cpp:1540-1569`：在真实求值队列中检查并设置 `MAX_BB_EVAL_REACHED`，不是只在一轮算法入口检查；
- `src/Algos/Mads/SearchMethodSimple.cpp:55-83` 与 `src/Algos/Mads/Poll.cpp:175-193`：生成/求值前检查停止原因；
- `src/Algos/Mads/Search.cpp:187-240`：SearchMethod 成功后即停后续方法，避免已经改进还继续烧完候选。

可移植的是“真实求值计数 + 停止原因 + opportunistic success”，不是 C++ 类层次。

## 实验形态

1. 在 N2 补丁合入后，先记录每队 N1/N2 各自真实求值数；`evaluations` 仍是唯一真实黑盒计数，memo hit 不计。
2. 单轴远邻循环内部增加预算停止；默认 opportunistic 臂一接受改进就退出当前方向扫描。`exhaustiveSearch` 保留全扫描语义，不用默认臂的提前退出冒充它。
3. 对比两种候选顺序：现有“坐标→方向→步长”与“步长→坐标→方向”。后者让所有坐标先获得小步长机会，避免硬预算全花在前面坐标；这只是实验项，结果差就否决。
4. 若达到预算而未能验证单轴驻点，note/收敛状态必须如实写“预算停止”，不得仍声称全局最优或完整驻点。
5. N2 的独立总预算不能每个 incumbent 重置；N1 与 N2 分开报告，避免总 evaluations 上升时无法归因。

## 验收与否决闸门

- 跑 `DEPTH_PHASE=budget-before|budget-after npx vitest run --config .zc/perf/vitest.probe.config.ts .zc/perf/depth1-interaction-five.probe.test.ts --reporter=verbose`；HEAD 跑前跑后必须相同，否则结果不可归因。
- 主判据不是“更快”，而是逐队 damage / complete-partial 层 / skips / overflow 不降，随后才比较 evaluations 与 wallMs。
- 若同质量下五队总求值减少，接受；若任一队退化，必须定位到具体被截断的候选，不能用其它队收益平均掉。
- 特别观察 `auto-1401-1411-1031`：189 次超预算约对应 4.7s（按本队改前平均 24.78ms/次），但这是**待验证上限**，不是承诺节省。
- 若严格 180 降质量，不强行使用；可测试含 N2 的显式总预算（如 240），并公开质量/成本 Pareto，而不是把 180 改成更大数字隐瞒。

## 多保真实验与否决记录（全注册共享 WIP，旧算法别名对拍）

成熟出处不是“近似一定可直接交付”：Forrester、Sóbester、Keane **2007**, *Multi-fidelity optimization via surrogate modelling*, DOI [10.1098/rspa.2007.1900](https://doi.org/10.1098/rspa.2007.1900)；Kennedy & O'Hagan **2000**, *Predicting the output from a complex computer code when fast approximations are available*, DOI [10.1093/biomet/87.1.1](https://doi.org/10.1093/biomet/87.1.1)。NOMAD `SgtelibSearchMethod.cpp:132-185` 同样先由模型生成 oracle points，再 `evalTrialPoints` 走真实求值。

本仓已有 `time.balancedFastApproximation`，两臂都用 `git show HEAD:interactionOptimum.ts` 的旧算法别名，HEAD `a1bf8c24` 跑前跑后相同，最终均清近似旗标并重读全精度。⚠ 这是含其他未提交机制改动的共享 WIP 观察，不是干净 HEAD 保证；否决结论限定于该装配，未来重开必须在冻结环境复测：

| 队伍 | 近似搜索→直接决算：伤害Δ / wallΔ | 低预算近似暖启动→全精度细化：伤害Δ / wallΔ |
|---|---|---|
| auto-1611-1141-1211 | -11.95% / +26.07% | +3.92% / +46.37% |
| auto-1461-1521-1491 | +2.82% / -82.55% | +0.83% / -17.56% |
| banyue-liuyin-lucia | -5.91% / +1.23% | -0.16% / +49.01%（skips 6→1） |
| auto-1461-1031-1521 | -1.44% / -94.85% | -0.27% / -83.94% |
| auto-1401-1411-1031 | -3.21% / -77.41% | -1.70% / -53.40% |

**结论：两种简单接线均否决，不进生产。** 直接决算有 4/5 队伤害下降；暖启动虽将部分队全精度求值从 185→69、墙钟降低 83.94%，但仍有 3/5 队伤害下降，且另两队变慢。最高档的口径不因提速而降级。若以后重开，必须先证明“代理候选排序对真实最优点的召回率”，再谈 pruning；不能只报近似阶段伤害与速度。

## 补偿求和候选：全预设实测否决

出处已核：Kahan **1965**, DOI [10.1145/363707.363723](https://doi.org/10.1145/363707.363723)；Higham **1993**, *The accuracy of floating point summation*, DOI [10.1137/0914050](https://doi.org/10.1137/0914050)。探针把每个 IEEE-754 伤害行精确转成 `2^-1074` 单位的 BigInt，有理数求和后按最近偶数舍回；转换器另用 1008 个随机/极值用例自检，mismatches=0。比较朴素顺序、Neumaier 补偿与按绝对值升序三种求和。

冻结 `f74341bd`、全机制注册，遍历 **111 个 teamPresets**：75 队朴素和与精确参照不同，最大绝对误差 **4.470348358154297e-8**（`auto-1461-1521-1491`），最大相对误差 **4.36569508911284e-16**；补偿求和在这 75 队均回到最近舍入的精确值。但 **rawRoundDelta=0 的队数占 111/111**，误差也远低于两位小数展示阈值，没有实际整数或展示收益。

**结论：不把补偿求和引入生产。** 它解决的是可测但无用户可见影响的浮点尾差，却增加热路径算术与维护面。原始数据：`.zc/perf/depth1-summation.json`；验证：`npx vitest run --config .zc/perf/vitest.before.config.ts .zc/perf/depth1-summation.probe.test.ts`（冻结 worktree 内，1 测试通过，tests 22.80s）。

## N2 自适应预算否决（63833d92）

每次 N2 call 限 `2×coords.length` 真实求值，五队质量与全开完全一致，合计求值 871→752；但零 N2 仅 612，自适应仍 +22.88%。般岳首次接受在第 13 次 N2，K=4/8/12 均丢唯一收益，不能用更早停凑绿。按用户“也许会没用”的授权，生产默认关闭 N2，仅显式研究选项保留；逐队表与轨迹见 VNS 提案 §8。
