STATUS: done

# 抽卡规划价值算法研究

## 范围与定义

对象是有限期序贯购买：每期获得菲林，窗口内买角色/影画/音擎下一档且永久持有；每期多 Boss 各选三人队并在房间间不重叠；引擎伤害经当期 Boss HP 分段曲线转分；卡价值以禁购后重新优化的总分损失定义。此值是给定数据与模型下的规划边际，不是随机抽卡回报、玩家效用或货币支付意愿。

标记：[文献事实] 是来源直接支持；[工程推论] 是将模型与实现结合的结论。只引用原论文/作者稿、出版社/学术档案或官方文档。

## 核心结论

1. **[文献事实] 外层是多期资本预算 / multi-period knapsack 的扩展，不是单期背包。** 以卡×购买档×期为0-1变量，加档位前置关系、一次窗口及跨期现金流；有 multiple-choice 互斥动作及多期预算结构。永久持有使它不同于 Temporal Knapsack 的窗口区间占用模型。Sinha–Zoltners 原文摘要将 multiple-choice knapsack 定义为 binary knapsack 加互不相交 multiple-choice 约束，并报告 LP 松弛与 branch-and-bound 算法及实验。
   - 一手来源：[Lorie & Savage (1955), Three Problems in Rationing Capital](https://doi.org/10.1086/294081)；[Weingartner (1963), Mathematical Programming and the Analysis of Capital Budgeting Problems](https://catalog.hathitrust.org/Record/006215798)；[Sinha & Zoltners (1979), The Multiple-Choice Knapsack Problem](https://doi.org/10.1287/opre.27.3.503)。
   - **[工程推论]** MILP 可用 x(c,t,r) 表示购买档，余额 b(t)=b(t-1)+grant(t)-Σcost*x 且非负；h(c,t) 表示档位状态并链接相邻期。目标系数依赖整队重新优化，故不是独立项目价值的普通背包；可考虑固定 roster 列的主问题及队伍分配子问题，但需证明分解上下界有效。

2. **[文献事实] 单期多 Boss 不重叠三人组可表为 weighted set packing / 分区 3DM。** 对房 r 与候选三人组 S 设 y(r,S)，每房至多选一组、每角色每期至多出现一次，最大化总 score。若角色划为三部且选满三元组，则是 3-dimensional matching 特例。勿把一般队伍池无条件称作标准 3DM。Karp 将 3DM 列入经典 NP-complete 问题；weighted 3-set packing 的近似定理只覆盖该论文问题。
   - 一手来源：[Karp (1972), Reducibility Among Combinatorial Problems](https://doi.org/10.1007/978-1-4684-2001-2_9)；[Feng et al. (2023), An Improved Approximation for Maximum Weighted k-Set Packing, 作者稿](https://arxiv.org/abs/2301.07537)。该文摘要报告 k=3 因子 1.786，不能外推至跨期现金流规划。
   - **[工程推论]** pullPlanner 的房间 DFS suffixBest 是合法松弛上界（忽略冲突只会高估），候选全集上可精确；但 engine 先做 MATE_TOP=6、持有档排序及 lead×mate 截断。因此 B&B 的精确只限已生成集合，须把候选损失单独报告。

3. **[文献事实] Bellman 支配取决于充分状态与未来可行延续相同。** 最优性原理不是“同一持有集就合并”：当前状态必须包含决定未来转移、可行性及收益所需的信息，累计目标须按未来加性分解。
   - 一手来源：[Bellman (1952), On the Theory of Dynamic Programming, PNAS](https://doi.org/10.1073/pnas.38.8.716)；[Bellman (1956), Dynamic Programming and Statistical Communication Theory, PNAS](https://doi.org/10.1073/pnas.43.8.749)。
   - **[工程推论]** 同一期、精确 holdings、精确 bank 下，若未来 grants、购买窗口、oracle 与路径无关，奖励为历史分+未来分，且无历史相关约束/副目标，则较高累计分标签弱支配较低分；分数严格大时低者删去不影响最优性。若有支出次目标，需保持词典序/多目标标签；bank 为精确余额且 grants 固定时，spent 或可由余额恒等式推出，否则不要略去。
   - beam 现按 round(bank/1000)、round(score) 分桶。删掉 score 键而仍用量化 bank 不安全：同 bucket 的 bank 可能差近 1000，余额多者不一定是低分状态。可证明的 Pareto 剪枝：同一期/holdings，A.bank≥B.bank 且 A.score≥B.score，必要时对 spent 加相应条件，才删 B。或者保留精确状态并对 beam 宽度截断明确标为启发式。

4. **[文献事实] 伤害映射是目标定义，不是可任意替换的线性效用。** 项目把 damage/HP 经分段曲线映到伤害分 0–60000；因此用总伤害代替计分会改变组合与跨期排序。菲林与分数若要权衡，用 ε-constraint 扫描花费上限得到有效前沿；若“分数优先，同分省钱”，采用词典序比随手加一个小权重稳健。
   - 方法来源：[Mavrotas (2009), Effective implementation of the ε-constraint method](https://doi.org/10.1016/j.amc.2009.03.037)；[GAMS 官方 eps-constraint 示例](https://www.gams.com/latest/gamslib_ml/libhtml/gamslib_epscm.html)，其中 augmented objective 用于避免弱有效解。
   - 项目事实：[FEATURES_GUIDE.md §4.5](</home/kaua/projects/zzz-calculator/docs/FEATURES_GUIDE.md>)、[deadlyAssaultScore.ts](</home/kaua/projects/zzz-calculator/src/data/deadlyAssaultScore.ts>)。曲线与经济参数来自项目口径，不是论文结论。

5. **[文献事实] Branch-and-bound 可同时产生可行下界和乐观上界；NP-hard 不自动许可无界近似。** Sinha–Zoltners 报告 LP 松弛与 B&B；官方求解器暴露 best bound 和 MIP gap。近似比只能用于定义和约束相同的问题，不能把 3-set packing 因子移植到完整规划。
   - 来源：[Gurobi 官方 MIPGap 说明](https://docs.gurobi.com/projects/optimizer/en/current/reference/attributes/model.html#mipgap)；[Sinha & Zoltners (1979)](https://doi.org/10.1287/opre.27.3.503)。
   - **[工程推论]** 小实例穷举建立 OPT 真值，检查 beam/LNS feasible lower bound 与 admissible upper bound；记录绝对 gap、relative gap、预算耗尽率。大实例可尝试 LP/拉格朗日松弛、忽略角色冲突的逐房最大分形成上界，但要逐约束验证其确为松弛。beamWidth 和候选截断目前没有整体近似保证。

6. **[文献事实] LNS 固定 incumbent 的部分变量并重优化其余变量；DC-LNS 用依赖关系策展候选 freeze 集，但不声称全局最优。** CP 2025 论文摘要称其构造低基数变量集 D，freeze set 是 D 的子集，并在其实验上常改善通用启发式。
   - 来源：[Shaw (1998), Using Constraint Programming and Local Search Methods to Solve Vehicle Routing Problems](https://doi.org/10.1007/3-540-49481-2_30)；[Knutar Lewander, Flener & Pearson (2025), Dependency-Curated LNS](https://drops.dagstuhl.de/entities/document/10.4230/LIPIcs.CP.2025.20)。
   - **[工程推论]** 连续期窗口、同卡购买期依赖闭包有结构依据。当前 repair 有 maxEvaluations=2000、options=24、深度 3，故是受限邻域搜索，不是完整邻域最优。只接受词典序改进能保证返回解不劣于 incumbent，不保证全局或邻域最优。应显示预算是否耗尽及未探索上界。

7. **[文献事实] VCG 是机制与支付规则，禁用一张卡后的最优值差不是严格 VCG payment。** Clarke/Groves 依赖社会福利最大化、拟线性效用、报告类型与外部性支付结构。项目没有竞标者、私人估值或转移支付。这里应称 leave-one-out counterfactual marginal loss（禁卡后重优化的最优值差），或限定称 VCG-style 指标。
   - 原文：[Vickrey (1961), Counterspeculation, Auctions, and Competitive Sealed Tenders](https://doi.org/10.1111/j.1540-6261.1961.tb02789.x)；[Clarke (1971), Multipart Pricing of Public Goods](https://doi.org/10.2307/1910129)；[Groves (1973), Incentives in Teams](https://doi.org/10.1287/mnsc.19.5.664)。
   - **[工程推论]** 基线与反事实必须用相同候选、算法、预算与种子。记 A=允许卡、B=禁卡，分别求 LB_A≤OPT_A≤UB_A、LB_B≤OPT_B≤UB_B，则边际值在 [LB_A−UB_B, UB_A−LB_B]，再与理论非负条件取交。rawGap<0 是不自洽证据；rawGap≥0 并非正确性证书。

8. **[文献事实] Shapley 是所有加入排列上的边际贡献平均，与 leave-one-out 不同；复杂度依合作博弈的紧凑表示。** 一般直接求和涉及 2^n 个 coalition。Deng–Papadimitriou 的图边权博弈中摘要反而指出 Shapley 易算；其他表示（如加权投票/特征函数）结论可能不同，故不能泛称所有 Shapley 都是 #P-hard。
   - 来源：[Shapley (1953), A Value for n-Person Games](https://doi.org/10.1515/9781400881970-018)；[Deng & Papadimitriou (1994), On the Complexity of Cooperative Solution Concepts](https://doi.org/10.1287/moor.19.2.257)；[Linearly representable games and pseudo-polynomial calculation of the Shapley value (2022)](https://arxiv.org/abs/2205.12324)。
   - **[工程推论]** n 卡 Shapley 直接计算最多 2^n 个联盟价值，而且每个联盟还要跑 planner；排列抽样只给估计，需标准误/置信区间，回答的也不是删除敏感度。

## 实现状态校准（2026-12-04）

- **已接入**：`computeCardValuesVcg` 的禁购反事实、可选 DC-LNS 精修和取消/迟到提交隔离均已接入 `src/components/charts/PullPlannerChart.vue`；beam/LNS/VCG 均在 Web Worker 内执行。这里沿用 VCG-style 名称，不改称严格机制支付。
- **已有实测**：DC-LNS 两轮真实引擎结果为 **+5.35% / +7.14%**，原始数据与绝对分边界见 `docs/FEATURES_GUIDE.md` §4.5，不再把“接入 LNS”列为待办。
- **已生产接入（2026-12-04）**：`runPullPlanner` / Worker 可显式传 `solver: 'dp'`，缺省 beam 不变；base 与所有 LOO 反事实复用同一 solver 和预算，DP+LNS 在任何求值前拒绝。生产 DP 默认 `maxStates=20000`、`maxNodes=250000`，耗尽抛 `PlannerDpError`，不回退 beam、不量化银行、不截断购买深度；精确性仍只相对实际生成的 oracle 候选域。
- **紧 UB 已生产接入**：beam/LNS 可传 `upperBound: { maxOracleCalls }`，完整枚举所有可达持有档向量后逐期逐房取独立最高分；完整时为 `all-holdings` 证书，预算不足在求值前退回带 `score-cap` 证书的合法宽界。base 与反事实都挂同口径 bounds；DP 自身返回点区间。9/9 小实例 DP=独立穷举且同分同花费，beam/LNS 的 LB≤独立 OPT≤UB、LOO 区间覆盖独立真值均已由生产分派测试钉住。

## 对当前实现的明确建议

- 将用户口径说明为“禁购 leave-one-out 边际价值”；若保留 computeCardValuesVcg 名称，标注 VCG-style、非机制支付。其精修器传给反事实保持搜索强度一致是正确方向。
- 记录基线/反事实上下界，按上述公式给价值区间。仅负 rawGap 能发现部分搜索矛盾；正差和零差不证明精确。
- 支配状态优先改为精确 bank+holdings 的 Pareto 标签；把量化 bank、beamWidth 截断单列为 heuristic。支出作次目标时纳入词典序支配。
- 内层记录生成候选数、DFS 节点、当前最佳及剩余上界；做全量三人组对拍当前 MATE_TOP=6，并对 freePoolRepresentatives 做可行域消融。这两类剪枝不能称无损。
- 建小实例基准：3–8 卡、2–5 期、2–3 Boss；枚举全部购买轨迹和完整队伍，比较 beamWidth=1/2/4/8、LNS 与候选裁剪。报告 gap 分布、最坏实例、时间、预算耗尽率。
- 用词典序实现“先最大分、同分最小支出”；需要前沿时才扫描 ε 预算，不用任意小权重混合目标。
- LNS repair 标注 complete/budget-exhausted；预算耗尽保留 incumbent 并提供可得 UB。固定种子保证可复现，不是近似证明。

## 可证验证路线

1. 随机状态性质测试：同 period/holdings，精确 bank 支配关系对所有后续购买树；加入量化余额与支出次目标的反例，防错误支配。
2. 3 房、最多 10 人时用全三人组与独立暴力枚举对拍 DFS，验证最优分与每节点上界。
3. 小外层实例穷举购买时序，核对 beam/LNS 可行下界，并验证任何声称的 UB 包住 OPT；汇报 LB/UB gap，不用“没发现反例”代替证明。
4. 反事实区间用精确小实例验证覆盖真值；完整搜索时区间收敛到点。区间跨零标作分辨率不足。
5. 小实例 ε 扫描对照穷举 Pareto front；词典序测试保证省钱不能换掉任何分数。

## 证据边界

- 抽卡窗口、Boss 曲线、菲林收入、档位阶梯是项目事实，不由学术文献确定。
- weighted 3-set packing 的 1.786 结果不适用于含银行链、永久持有、跨期队伍和多期总目标的整体问题。
- beam/LNS 最大化时给可行下界；无可证上界就没有 optimality gap。
- Shapley 复杂度须注明 characteristic function 表示、输入规模和输出对象，避免笼统 #P-hard 说法。

## 一手来源索引

- [Lorie & Savage (1955), capital rationing](https://doi.org/10.1086/294081)
- [Weingartner (1963), capital budgeting](https://catalog.hathitrust.org/Record/006215798)
- [Sinha & Zoltners (1979), multiple-choice knapsack](https://doi.org/10.1287/opre.27.3.503)
- [Puchinger, Raidl & Pferschy (2010), multidimensional knapsack](https://doi.org/10.1287/ijoc.1090.0344)
- [Bellman (1952), dynamic programming](https://doi.org/10.1073/pnas.38.8.716)
- [Karp (1972), combinatorial reductions](https://doi.org/10.1007/978-1-4684-2001-2_9)
- [Feng et al. (2023), weighted k-set packing 作者稿](https://arxiv.org/abs/2301.07537)
- [Mavrotas (2009), epsilon-constraint](https://doi.org/10.1016/j.amc.2009.03.037)
- [GAMS official epsilon-constraint example](https://www.gams.com/latest/gamslib_ml/libhtml/gamslib_epscm.html)
- [Gurobi official MIPGap](https://docs.gurobi.com/projects/optimizer/en/current/reference/attributes/model.html#mipgap)
- [Shaw (1998), large neighbourhood search](https://doi.org/10.1007/3-540-49481-2_30)
- [Knutar Lewander et al. (2025), DC-LNS original](https://drops.dagstuhl.de/entities/document/10.4230/LIPIcs.CP.2025.20)
- [Vickrey (1961)](https://doi.org/10.1111/j.1540-6261.1961.tb02789.x)；[Clarke (1971)](https://doi.org/10.2307/1910129)；[Groves (1973)](https://doi.org/10.1287/mnsc.19.5.664)
- [Shapley (1953)](https://doi.org/10.1515/9781400881970-018)；[Deng & Papadimitriou (1994)](https://doi.org/10.1287/moor.19.2.257)；[Shapley pseudo-polynomial algorithm example (2022)](https://arxiv.org/abs/2205.12324)
- 项目协议与实现：[FEATURES_GUIDE.md](</home/kaua/projects/zzz-calculator/docs/FEATURES_GUIDE.md>)；[pullPlanner.ts](</home/kaua/projects/zzz-calculator/src/composables/pullPlanner.ts>)；[pullPlannerEngine.ts](</home/kaua/projects/zzz-calculator/src/composables/pullPlannerEngine.ts>)；[pullPlannerLns.ts](</home/kaua/projects/zzz-calculator/src/composables/pullPlannerLns.ts>)；[deadlyAssaultScore.ts](</home/kaua/projects/zzz-calculator/src/data/deadlyAssaultScore.ts>)。
