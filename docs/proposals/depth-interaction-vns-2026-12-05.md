# 交互最优：用双坐标变邻域修复单轴搜索的残轴

> 状态：已完成干净质量、成本与曲线归因，生产可交付；ladder 既有红单列，不伪称全绿。算法出处是一手论文；迁移方案是针对本仓的工程建议（降级为参考），最终接受仍由完整引擎决定。
>
> ⚠ **尺子纠正**：下方 28.539M→30.118M 与五队 48.83s 是首轮 `.zc` 配置只加载 `mechanics/index`、未执行 `ensureAllAgentMechanics()` 的初测，不能称为完整角色装配。它们只用于发现邻域结构问题；是否交付以文末追加的**全注册、旧算法别名对拍**为准，初测收益不得单独引用。

## 1. 实测现状（2026-12-05，当前工作区）

命令：

```bash
DEPTH_SCAN=1 npx vitest run --config .zc/perf/vitest.probe.config.ts \
  .zc/perf/depth1-interaction.probe.test.ts --reporter=verbose
```

探针：`.zc/perf/depth1-interaction.probe.test.ts`；原始结果：`.zc/perf/depth1-interaction-auto-1611-1141-1211.json`（两者均为本地测量文件）。队伍 = `auto-1611-1141-1211`，真实计算管线但**角色机制未全注册**（见顶部尺子纠正），`time.balancedFastApproximation=0`。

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

初测环境给出了“单坐标驻点、双坐标仍可改进”的反例；全注册复验进一步把可靠收益定位为**残轴修复**。故最小移植是 `N1` = 现有单轴邻域，`N2` = 有界双坐标联合邻域；`N1` 驻点后进入 `N2`，接受后回到 `N1`。

### Mesh Adaptive Direct Search（MADS）/ NOMAD

Audet & Dennis, **2006**, *Mesh Adaptive Direct Search Algorithms for Constrained Optimization*, SIAM Journal on Optimization。DOI：[10.1137/040603371](https://doi.org/10.1137/040603371)（Crossref 元数据已核）。NOMAD 官方实现：[bbopt/nomad](https://github.com/bbopt/nomad)。

可借鉴的是 **search/poll 分层**：search 可以自由提出候选，poll/接受仍由真实目标与约束裁决。官方源码快照 `82591f7` 已核：`src/Algos/Mads/Search.cpp:187-240` 逐个执行 SearchMethod、完全成功后停止后续方法；`src/Algos/Mads/VNSSearchMethod.cpp:254-287` 用父 MADS 的 barrier 判定并更新真实 incumbent；`src/Algos/VNSMads/VNS.cpp:116-170` 生成**全空间方向**而非只允许单轴，`:243-248` 以 `dimension × VNS_MADS_SEARCH_MAX_TRIAL_PTS_NFACTOR` 限制真实求值，`:280-287` 在 incumbent 改变后重置邻域参数。

本批不声称实现 MADS 的收敛理论、不整包引入 C++ 依赖；双坐标候选只是一个确定性 search 层，完整引擎仍是唯一裁决器。NOMAD 的“全空间方向 + 成功即停 + 维度化预算”是直接源码依据，不是从算法名字反推的想象。

### 本批不采用的名词

- **贝叶斯优化 / GP surrogate**：全注册旧五队为 554 次、207.86s（加权约 375ms/次）；近似直接决算与近似暖启动两臂均已实测出现质量退化，详见预算提案的否决记录。代理只能在证明真实最优点召回后用于排序，不能替代真实接受。
- **A* / CP-SAT / 普通 DP**：当前目标是整队非光滑黑盒，约束还随当轮失衡窗数变化；没有已证明的可加代价、显式状态转移或可线性化约束，硬套会另造一个近似引擎。
- **对吸收率二分**：`difficultyLadder.ts#scanAbsorbGrid` 已实测 `overflow(r)` 非单调（r=0→34.25、0.1→86.39、0.2→36.35），前提不成立，保留线性网格。

## 3. 移植形态（具体文件与函数）

只改 `src/composables/interactionOptimum.ts#createInteractionOptimumStrategy` 与触达测试：

1. 保留现有单轴扫描、评分缓存、`admissible/better/remember` 与全部手动锁，不重写评分口径。
2. 在单轴局部扫描和远邻都不能改进时，新增有界 `N2`：选两个不同坐标，同时按 `±1,±2,±4,±8…` 的实际边界内步长变化；其它坐标保持基准点。候选必须重新走 `score()`，禁止代理值直接交付。
3. 候选顺序确定且近邻优先；同槽对优先于跨槽对只是搜索顺序，不是机制特判。每次双坐标接受后回到单轴扫描。
4. 给 `N2` 独立、可统计的整次 allocate 共享预算，note 报实际双坐标求值数及首个/最佳完整轴位置。中间档 `N2=0`：干净五项曲线旧/新同红但 tests 546.02→883.68s，没有质量收益；最高档保留 `coords×6`，残轴允许后续 `N2`，因为实测只扫一轮会损失最佳完整点。
5. 在 `src/composables/__tests__/interactionOptimumScore.test.ts` 加合成负控：任何单坐标单独变化都不改进，只有成对变化改进；旧邻域结构应失败，新结构必须通过。
6. 真实回归改用全注册有效反例 `banyue-liuyin-lucia`：旧算法 92,932,093.81 / partial(6)，组合搜索交付至少 87,094,764.33 的 complete(0)、溢出 0；不得固定唯一交互向量。auto-1611 的 30.118M complete 只属于缺机制初测，不得写成生产断言。

## 4. 预期收益与可测量验收

五队改前基线（`DEPTH_PHASE=before`，同探头、每队一次；HEAD `77846624` 在跑前跑后相同）：

| 队伍 | wallMs | evaluations | damage | skips | overflow |
|---|---:|---:|---:|---:|---:|
| auto-1611-1141-1211 | 9974.19 | 181 | 28,539,271.52 | 1 | 0 |
| auto-1461-1521-1491 | 9554.35 | 203 | 22,801,845.10 | 5 | 0 |
| banyue-liuyin-lucia | 13443.15 | 194 | 39,894,054.06 | 0 | 0 |
| auto-1461-1031-1521 | 5964.94 | 231 | 17,809,678.92 | 0 | 0 |
| auto-1401-1411-1031 | 9143.12 | 369 | 17,588,294.91 | 0 | 0 |
| **合计** | **48,079.75（测试内 48,833ms）** | **1178** | — | — | — |

⚠ `EVAL_BUDGET=180` 只是远邻门槛，不是总求值上限：逐槽收尾会继续求值，实际已到 369。N2 必须有**整次 allocate 共享的独立总预算**，不能每个 incumbent 重置后无限追加。

- **质量主判据**：般岳从 92.932M / partial(6) 提升到 ≥87.094764M / complete(0)，保持既定 complete 优先；现有伤害不降、截断不增、手动锁零写入全部保留。
- **成本判据**：同一探针前后各跑默认与 exhaustive 两臂，报告 wallMs / evaluations / N2 evaluations；不能只报“应该更快”。若质量提升但墙钟上升，必须给具体百分比，不以质量收益隐藏成本。
- **代表面**：用 `.zc/perf/depth1-interaction-five.probe.test.ts` 在全注册下做五队旧算法别名对拍，逐队比较伤害、轴态、溢出、求值数；有退化就归因，不用总分平均掩盖。

## 5. 风险

- 组合邻域会把最坏求值数从平方级继续推高：必须有独立预算与提前接受，不做全笛卡尔积。
- `better` 是逐步接受门，`remember` 是完整轴优先的全局候选记录，两者不可合并成一个“伤害最大”比较器。
- Boss 池随当轮失衡窗变化，候选每点都必须重算 `bossExcess`，不能仅按坐标上界判可行。
- 本批只承诺 VNS 风格的额外邻域，**不宣称全局最优或 MADS 理论收敛**。

## 6. 共享 WIP 全注册对拍（环境观察，非本提交保证）

修正角色注册后，before 使用 `git show HEAD:src/composables/interactionOptimum.ts` 的 `/tmp` 旧文件别名，after 用工作区新算法；两臂都执行 `ensureAllAgentMechanics()`。但这组共享工作区还包含 banyue、core/resource、catalog 等大量**其他工人未提交 WIP**，且工人未钉每次 HEAD，所以只作环境观察，不能作为本提交在干净 HEAD 上的保证。原始表：`.zc/perf/depth1-five-full-before.json` 与当次 after 表。

| 队伍 | 旧算法：damage / skips / eval / wall | 共享 WIP N2：damage / skips / eval / wall | 质量结论 |
|---|---|---|---|
| auto-1611-1141-1211 | 82,614,821.80 / 4 / 93 / 14.89s | 82,614,821.80 / 4 / 135 / 16.33s | 不变 |
| auto-1461-1521-1491 | 106,671,024.47 / 16 / 104 / 25.43s | 106,671,024.47 / 16 / 140 / 27.26s | 不变 |
| banyue-liuyin-lucia | 92,932,093.81 / 6 / 82 / 67.36s | 87,094,764.33 / 0 / 161 / 98.97s | **partial→complete，接受层级改善** |
| auto-1461-1031-1521 | 76,038,256.91 / 0 / 185 / 61.04s | 76,038,256.91 / 0 / 221 / 44.54s | 不变 |
| auto-1401-1411-1031 | 82,855,861.99 / 0 / 90 / 39.13s | 82,872,413.51 / 0 / 155 / 40.09s | **+16,551.53 / +0.01997%，保留** |
| **合计** | **554 / 207.85s** | **812 / 227.18s** | **成本 +46.57% eval / +9.30% wall** |

auto-1611 的 489 个独立双步长候选中，较高伤点仅 82,673,159.44 / partial(4)（+0.0706%），未发现 complete；这证伪缺机制初测的 30.118M complete 外推，不得保留旧断言。墙钟是共享工作区单次读数：同一质量路径的另一轮 after 合计曾为 301.27s，故成本主判据用确定性的 554→812 次，墙钟如实并列而不挑单轮最优。

### 实测驱动的收紧

- 中间档最终 `N2=0`，不再仅靠“已经完整所以跳过”控制成本；**最高档不跳过**，保留完整组合搜索。共享 WIP 的 1401 +16,551.53 仅作环境观察，干净 HEAD 的最终质量以 §7 为准。
- 般岳首个 complete 在 **N2 第 1 个真实求值**出现，但只有 86,809,335.36；完成当次 N2 后为 86,999,558.29 / N2=22，仍低于完整继续搜索的 87,094,764.33。故“首个完整即停”和“之后不再进入 N2”均被实测否决，残轴允许后续 N2 至共享预算，并记录 `firstCompleteN2` / `bestCompleteN2`。
- Search-before-Poll 已单队否决：86,434,801.66 / complete / 98 eval / 55.47s，低于 after-Poll 的 87,094,764.33；N2=48、first=11、best=38。after-Poll 为 first=1、best=41。虽然前置把墙钟从约 126.30s 降到 55.47s，但质量门槛不允许，最终恢复 after-Poll。
- 共享 WIP 环境下达到：般岳 complete 与最佳完整伤害保持，1401 的 +0.01997% 也保留；其余逐队质量不变、overflow 全 0。该表不是干净提交验收；干净冻结结果见 §7。

## 7. 干净 HEAD 冻结对拍（本提交权威）

在 detached worktree 固定 `f74341bd`，旧算法 SHA256 `0e9392e9…2991c9`，最高档质量臂 `1e22781b…499b54`；两个算法文件都放在 `/tmp`，由别名分别注入，其余源码与 static catalog 完全来自该提交。before→after 顺序运行，HEAD 始终 `f74341bd`。原始表：`.zc/perf/depth1-five-frozen-{before,after}.json`。最终 `f6e50bbd…280ac` 只把中间档 N2 从 coords×1 改为 0，最高档条件分支与求值路径不变，故下表仍是最终最高档的有效对拍。

| 队伍 | 旧算法：damage / skips / eval / wall | 新算法：damage / skips / eval / wall | 差分结论 |
|---|---|---|---|
| auto-1611-1141-1211 | 82,614,821.80 / 4 / 93 / 15.38s | 82,614,821.80 / 4 / 135 / 22.47s | 不变 |
| auto-1461-1521-1491 | 106,671,024.47 / 16 / 104 / 29.71s | 106,671,024.47 / 16 / 140 / 47.09s | 不变 |
| banyue-liuyin-lucia | 85,005,774.30 / 3 / 106 / 68.82s | 89,060,511.88 / 3 / 215 / 125.30s | **+4.76996%，partial(3) 不变** |
| auto-1461-1031-1521 | 76,038,256.91 / 0 / 185 / 68.93s | 76,038,256.91 / 0 / 221 / 68.97s | 不变 |
| auto-1401-1411-1031 | 75,663,303.13 / 0 / 124 / 42.94s | 75,663,303.13 / 0 / 160 / 48.30s | 不变 |
| **合计** | **612 / 225.79s** | **871 / 312.13s** | **+42.32% eval / +38.24% wall** |

干净提交的可交付收益是般岳 **+4,054,737.59 / +4.76996%**，轴态、overflow 与其余四队均不退；共享 WIP 的 complete 和 1401 增伤不得写成本提交保证。真实回归采用跨环境门槛：damage ≥87,094,764.33、skips ≤3、overflow 0；干净旧算法 85.0058M 无法通过，干净新算法与共享 WIP 新算法都通过。合成测试继续强制最高档成对方向修复完整轴，并从残轴重新起步断言中间档 `N2真实求值0/0`。

中间档预算实测：旧算法五项 tests=546.02s，coords×1 为 883.68s（+61.84%），四项同红、般岳均通过；般岳旧/新为 136.94s/133.80s，故共享 300s 超时不归为稳定新增。最终中间档改为 0 后 Duration=594.38s、tests=590.82s（相对旧 tests +8.21%，相对 coords×1 -33.15%），般岳 117.32s 通过。六项失败均已旧算法复现为红；cap=0 旧臂在 473 行缺末点，新臂前进到 475 行 `max≠baseline`，如实记录行为差，不声称完全一致，也不把它算成新增失败。

验证：共享工作区 `npm run test:scope -- interactionOptimumScore.test.ts interactionOptimum.test.ts` 为 **2 文件 / 10 测试通过**；干净 `f74341bd` 以 `-t N2` 复验为 **2 测试通过、8 跳过**，真实输出 89,060,511.88 / partial(3) / overflow 0 / 215 eval。工作区与干净 HEAD 的 `npx vue-tsc -b` 均为相同 17 个非本线错误（runReplayAdapter、1601v6、auditMoveFusions），本线类型增量 0。

曲线触达有 `difficultyLadder` 6 红、`difficultyCurve` 6/6 绿；六项旧算法均已复现为红，坐标×1 中间档只放大成本，最终已禁用。ladder 仍是共享既有红，不宣称曲线全绿；逐项日志与 cap=0 行为差见 `.claude/reports/depth1-interaction-vns-2026-12-05.md`。最终中间档零预算下 `difficultyCurve` 再跑为 **6/6 PASS，Duration 297.87s**。
