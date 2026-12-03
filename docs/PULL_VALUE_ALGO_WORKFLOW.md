# 抽卡价值 / 算法线工作流协议

> 目的：先把测量、对拍、防回归和报告做成同一入口，再接生产 DP。本文只规定工作流，不改变抽卡价值口径，也不声称生产算法已经替换。

## 1. 可执行入口

脚本：`scripts/pull-value-algo-check.mjs`。只用 Node 内置模块与仓库现有 `test:scope`，无新增依赖。必须在仓库根目录运行。

```bash
# 原型：Node test runner，运行独立 HTML 求解器的对拍测试
node scripts/pull-value-algo-check.mjs prototype \
  --report .claude/reports/algo-workflow-2026-12-03.md \
  --next "接入生产 DP 后扩展 scope"

# 生产纯逻辑：现存默认清单
node scripts/pull-value-algo-check.mjs scope \
  --report .claude/reports/pull-value-algo-latest.md \
  --next "写明下一轮算法改动"

# 自定义触达文件：替换默认清单，不是在默认清单后追加
node scripts/pull-value-algo-check.mjs scope \
  --tests src/composables/__tests__/pullPlanner.test.ts src/core/__tests__/deadlyAssaultScore.test.ts \
  --report .claude/reports/pull-value-algo-latest.md \
  --next "写明下一轮算法改动"

# 完整算法轮次：先 prototype，再 scope；即使前者失败也收集后者证据
node scripts/pull-value-algo-check.mjs all \
  --report .claude/reports/pull-value-algo-latest.md \
  --next "写明下一轮算法改动"
```

`all` 同样接受 `--tests`。`--tests` 只用于 `scope/all`，`prototype` 固定执行 `node --test prototypes/pull-value-dp.test.mjs`，避免自定义参数被静默忽略。`--report` 缺省写 `.claude/reports/pull-value-algo-latest.md`；`--next` 在诊断性单跑可省略，正式算法轮次必须显式填写。

脚本自身的防回归入口：

```bash
npm run test:scope -- src/scripts/__tests__/pullValueAlgoCheck.test.ts
```

本入口不调用 `npm run verify/check/check:full/check:fast`，也不因算法线改动自行升环；升环仍按仓库规则取得明确要求。

## 2. 默认 scope 的边界

当前“生产纯逻辑”单源清单就在脚本 `DEFAULT_SCOPE_TESTS`，只有：

1. `src/composables/__tests__/pullPlanner.test.ts`：购买窗口、阶梯、beam、三房分配与禁购反事实，使用假 oracle；
2. `src/composables/__tests__/pullPlannerLns.test.ts`：LNS 与 beam 同账、单调不劣、邻域和词典序，使用假 oracle；
3. `src/core/__tests__/deadlyAssaultScore.test.ts`：伤害/血量比分段映射，钉住目标函数曲线。

真实引擎集成（`pullPlannerEngine.test.ts`、`pullPlannerOracle.test.ts`）、Worker 和图表/UI 测试不冒充“纯逻辑”默认项；触达它们时由 `--tests` 显式选择。

**默认清单不得包含尚未存在的 DP 测试。** 生产 DP 测试真正落盘后，本轮立即用 `--tests <现存路径…>` 触达；随后再在独立改动中扩充默认清单并运行脚本自测。不得先写未来路径让工作流红给后来者看。

## 3. 每轮三件套

正式算法轮次必须一次交齐下列三项，推荐用 `all` 一次收集。只跑其中一个模式可以用于诊断，但报告会明确写出缺口，不能宣称完整轮次完成。

| 部件 | 要回答的问题 | 机器证据 |
|---|---|---|
| ① 原型测量/对拍 | 精确 DP 是否等于小实例 OPT，近似解离 OPT 多远 | `prototype` 的命令、退出码、耗时、输出尾部 |
| ② 生产纯逻辑防回归 | 现有购买/搜索/计分口径是否被改坏 | `scope` 或 `--tests` 的同类证据 |
| ③ 报告与下一步 | 这轮实际做了什么、没做什么、下轮从哪里接 | `--report` 落盘文件与非空 `--next` |

三件套不是“三个绿色勾”：报告必须保留实测数字、覆盖范围和未做事项；HEAD 在命令前后变化时必须标记结果不可单独归因，不能拿并行提交后的绿结果冒充当前改动证据。

## 4. 测量与对拍判据

### 4.1 小实例真值与近似分辨率

原型以默认案例和 seed 1…8 为固定小实例，保持相同输入、候选、oracle、预算与随机种子：

- **精确性**：每个实例 `DP.score == 穷举.score`，同分时 `DP.spent == 穷举.spent`；穷举叶子数必须覆盖全部购买路径。
- **松弛界**：所有可行 beam 满足 `beam.score ≤ OPT ≤ UB`。beam/LNS 的可行分只是 LB；没有可证 UB 就不得报告 optimality gap。
- **反事实**：基线与禁购使用同强度搜索。近似 LOO 区间为 `[LB_A−UB_B, UB_A−LB_B]` 与理论非负区间的交；`rawGap<0` 标搜索不自洽，区间跨零标“当前搜索分辨率不足”，不得写成零价值。
- **词典序**：先累计分最大，再同分实际花费最小；不能用随手选的小权重把菲林和分数混成单目标。

### 4.2 每轮保留的实测量

至少从原型输出保留：各实例 OPT、beam 1/2/8 的 `OPT−beam`、DP 唯一状态数与 memo 命中、DP/穷举节点与叶子、oracle 次数、总耗时，以及汇总中的 DP=OPT 数。比较性能时报告同实例、同 HEAD 归因条件下的墙钟；一次运行或单个案例不得外推为全量最优或性能提升。

原型当前验收读数是 **7 pass / 0 fail**。这个数字证明当前七项 Node 测试通过，不是永久冻结的测试数量；新增测试后同时增加覆盖说明，不为维持“7”而删测试。

## 5. 防回归协议

1. 改工作流脚本：跑 `npm run test:scope -- src/scripts/__tests__/pullValueAlgoCheck.test.ts`。
2. 改原型：跑 `prototype`；正式算法轮次仍须配套生产 scope 和报告。
3. 改生产纯逻辑：用 `all`；若触达文件超出默认三份，用 `--tests` 明确列出所有现存触达测试。
4. 改真实引擎桥、Worker 或 UI：把它们加入本轮 `--tests`，但不要把默认“纯逻辑”清单改名或扩大成隐性全量。
5. 任一子命令失败：脚本仍写报告并非零退出；先读对应输出尾部与 HEAD，再诊断，不得删除断言或改用不存在的“未来绿”路径。

## 6. 报告格式与退出码

每条实际执行的命令均记录：完整可复现命令、实际退出码、信号、墙钟毫秒、合并 stdout/stderr 的输出尾部、HEAD before/after。输出尾部最多保留 60 行且最多 12000 字符，报告只保留证据尾部，不伪称完整日志。

- 全部选中命令为 0：首行 `STATUS: done`，脚本退出 0；这只表示所选范围通过。
- 任一选中命令非 0：首行 `STATUS: blocked`，报告照常落盘，脚本退出 1；`all` 继续跑完后续项。
- 参数/启动错误：尽量在可解析的 `--report` 路径落 `STATUS: blocked` 报告，脚本退出 2。
- HEAD 变化单独标归因风险，不自动改退出码；它不能替代命令本身的成败。

当前脚本属于 `pull-value-algo-workflow` 候选：源码带 `@zc-candidate`，报告元数据只把该脚本列为候选源码。`production-dp-integration` 停止门保持 blocked，所以 `candidate_ready` 不等于生产 DP 已接入；收工使用 `zc done --mode candidate`。

## 7. 否决记录位置

试过又放弃的方案必须双留痕，且都带实测数字：

1. **本轮原始证据**：写进当轮 `.claude/reports/<报告>.md` 的“试过又放弃的方案”，记录方案、实例/seed、节点数或耗时、gap/失败读数及放弃原因；没有则写 0 项。
2. **长期协议结论**：在 `docs/ENGINE_PIPELINE_GUIDE.md` §4 对应坑条目的“否决记录”留一句话和同一组实测数字。该文件须由对应任务另行 claim；本工作流文档只指向位置，不复制编年记录。

“没发现反例”不是否决证据，“跑起来更慢”也必须给同实例实测数字。优先保留最坏 seed 和完整输入输出，避免后继会话重复尝试已经证伪的方向。
