# 交互最优：用双坐标变邻域补齐单轴驻点漏解

> 状态：已实测反例，待实施。算法出处是一手论文；迁移方案是针对本仓的工程建议（降级为参考），最终接受仍由完整引擎决定。

## 1. 实测现状（2026-12-05，当前工作区）

命令：

```bash
DEPTH_SCAN=1 npx vitest run --config .zc/perf/vitest.probe.config.ts \
  .zc/perf/depth1-interaction.probe.test.ts --reporter=verbose
```

探针：`.zc/perf/depth1-interaction.probe.test.ts`；原始结果：`.zc/perf/depth1-interaction-auto-1611-1141-1211.json`（两者均为本地测量文件）。队伍 = `auto-1611-1141-1211`，完整引擎，`time.balancedFastApproximation=0`。

| 搜索臂 | 墙钟 | 完整引擎求值 | 交付伤害 | 轴态 | 溢出 |
|---|---:|---:|---:|---|---:|
| 当前默认（单轴 ±1 + 对数远邻 + 方向粗筛） | 9425.26ms | 181 | 28,539,271.52 | partial，跳 1 招 | 0 |
| 当前 exhaustiveSearch（更多单轴远邻） | 9303.65ms | 207 | 28,702,973.53 | partial，跳 2 招 | 0 |

从默认交付点保持其它旋钮不动，只把槽0 `parryCount=11→13`、`dodgeCounterCount=16→14`：

- 新点 = **30,118,091.43**，**complete（跳 0 招）**，溢出 0，Boss 池超额 0；
- 相对旧交付 **+1,578,819.91 / +5.5321%**；
- 双坐标扫描在第 **43** 个组合求值内已发现该点；旧算法自己的“逐槽 ±1 无可行正收益”仍成立，所以这是**组合方向漏解**，不是单轴预算太小。
- 另一个组合 `(parry=13,dodge=12)` 为 29,938,691.66 / complete / 溢出 0；说明存在一片可达完整轴区域，不是孤立浮点噪声。

## 2. 已知成熟解法与出处

### Variable Neighborhood Search（VNS）

Mladenović & Hansen, **1997**, *Variable neighborhood search*, Computers & Operations Research。DOI：[10.1016/S0305-0548(97)00031-2](https://doi.org/10.1016/S0305-0548(97)00031-2)（Crossref 元数据已核）。VNS 的核心不是“随机多试几次”，而是：一种邻域的局部最优不一定是另一种邻域的局部最优，因此系统地更换邻域。

本仓现状恰好是反例：单坐标邻域已驻点，双坐标 ((+2,-2)) 仍有严格改进且修复轴态。故最小移植是 (N_1=) 现有单轴邻域，(N_2=) 有界双坐标联合邻域；(N_1) 驻点后进入 (N_2)，接受后回到 (N_1)。

### Mesh Adaptive Direct Search（MADS）/ NOMAD

Audet & Dennis, **2006**, *Mesh Adaptive Direct Search Algorithms for Constrained Optimization*, SIAM Journal on Optimization。DOI：[10.1137/040603371](https://doi.org/10.1137/040603371)（Crossref 元数据已核）。NOMAD 官方实现：[bbopt/nomad](https://github.com/bbopt/nomad)。

可借鉴的是 **search/poll 分层**：search 可以自由提出候选，poll/接受仍由真实目标与约束裁决。本批不声称实现 MADS 的收敛理论、不整包引入 C++ 依赖；双坐标候选只是一个确定性 search 层，完整引擎仍是唯一裁决器。

### 本批不采用的名词

- **贝叶斯优化 / GP surrogate**：当前只有 181–207 次、每次约 52ms 的实测，先把已证实的 5.53% 邻域漏解修掉；代理模型只能在后续同质量对拍中证明减求值后引入，不能替代真实接受。
- **A* / CP-SAT / 普通 DP**：当前目标是整队非光滑黑盒，约束还随当轮失衡窗数变化；没有已证明的可加代价、显式状态转移或可线性化约束，硬套会另造一个近似引擎。
- **对吸收率二分**：`difficultyLadder.ts#scanAbsorbGrid` 已实测 `overflow(r)` 非单调（r=0→34.25、0.1→86.39、0.2→36.35），前提不成立，保留线性网格。

## 3. 移植形态（具体文件与函数）

只改 `src/composables/interactionOptimum.ts#createInteractionOptimumStrategy` 与触达测试：

1. 保留现有单轴扫描、评分缓存、`admissible/better/remember` 与全部手动锁，不重写评分口径。
2. 在单轴局部扫描和远邻都不能改进时，新增有界 `N2`：选两个不同坐标，同时按 `±1,±2,±4,±8…` 的实际边界内步长变化；其它坐标保持基准点。候选必须重新走 `score()`，禁止代理值直接交付。
3. 候选顺序确定且近邻优先；同槽对优先于跨槽对只是搜索顺序，不是机制特判。每次双坐标接受后回到单轴扫描。
4. 给 `N2` 独立、可统计的求值上限，结果 note 增加实际双坐标求值数；不得把 ±1 收尾预算偷偷算作“已收敛”。
5. 在 `src/composables/__tests__/interactionOptimumScore.test.ts` 加合成负控：任何单坐标单独变化都不改进，只有成对变化改进；旧邻域结构应失败，新结构必须通过。
6. 在 `src/composables/__tests__/interactionOptimum.test.ts` 加上述真实队伍反例：交付至少达到 30,118,091.43 或更优 complete 点，溢出 0；不得把断言写成固定某一个交互向量，以免挡住更优解。

## 4. 预期收益与可测量验收

- **质量主判据**：反例从 28.539M / partial(1) 提升到 ≥30.118M / complete，提升 ≥5.53%；现有测试中的伤害不降、截断不增、手动锁零写入全部保留。
- **成本判据**：同一探针前后各跑默认与 exhaustive 两臂，报告 wallMs / evaluations / N2 evaluations；不能只报“应该更快”。若质量提升但墙钟上升，必须给具体百分比，不以质量收益隐藏成本。
- **代表面**：再跑 `.zc/perf/interactionFastSearch.probe.test.ts` 的五队前后对拍，逐队比较伤害、轴态、溢出、求值数；有退化就归因，不用总分平均掩盖。

## 5. 风险

- 组合邻域会把最坏求值数从平方级继续推高：必须有独立预算与提前接受，不做全笛卡尔积。
- `better` 是逐步接受门，`remember` 是完整轴优先的全局候选记录，两者不可合并成一个“伤害最大”比较器。
- Boss 池随当轮失衡窗变化，候选每点都必须重算 `bossExcess`，不能仅按坐标上界判可行。
- 本批只承诺 VNS 风格的额外邻域，**不宣称全局最优或 MADS 理论收敛**。
