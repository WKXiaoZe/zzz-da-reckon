# 外部借鉴落地路线：离散优化、APL 与同轮因果

> 来源不是仓库内清扫，而是 2026-12-05 对五个外部一手仓库的逐行阅读。各条目附 commit 永久链接；本机原始笔记在 `docs-local/external-zsim-hsr-research-20261205.md` 与 `docs-local/external-genshin-research-20261205.md`。

## TOP-N 与取舍

| 候选 | 一句话差距 | 具体落地 | 决策 |
| --- | --- | --- | --- |
| [Fribbels HSR Optimizer](https://github.com/fribbels/hsr-optimizer/tree/098033cd2f4337ee40b3df0c2905d58074560187) | 本仓小步首次改进爬山，无区域探索与求值缓存 | `core/discreteRegionSearch.ts` → 真实引擎 adapter → 同预算对拍 | **独立模块已提交；生产接入被实测否决** |
| [Genshin Optimizer BNB](https://github.com/frzyc/genshin-optimizer/tree/39eccbe92791c5ca4f43d52dbfc91c93378f6bd0/libs/gi/solver/src/GOSolver/BNBSplitWorker) | 本仓区域搜索没有安全上界，不能证明哪些区域一定无更优解 | 可选 `regionUpperBound` + LP/顶点穷举 oracle；真实引擎无安全上界则不剪 | **数学候选已验收；无真实调用方，不接生产** |
| [gcsim optimization](https://github.com/genshinsim/gcsim/tree/cc504297b85e86172a4744a94ef55522bed2644f/pkg/optimization) | 单一默认 seed 也有局部最优；对方从满词条反向删除 | 同 80 预算比较 max-cap 代表点，不改 core 默认分配 | **P0，补当前对拍** |
| [ZSim APL](https://github.com/ZSim-Dev/ZSim/tree/e248e9f149a6b889290579d8e673e132be9bde31/zsim/sim_progress/Preload) | 固定执行行之外缺少可分享、可执行的条件优先级策略 | 新增纯数据 `compileApl`/`selectAplAction`，再接 moveId adapter | **P1，已提交 `6cae7338`** |
| [ZSim ScheduledEvent](https://github.com/ZSim-Dev/ZSim/blob/e248e9f149a6b889290579d8e673e132be9bde31/zsim/sim_progress/ScheduledEvent/__init__.py) | 同 tick 派生事件的因果顺序需要显式判据 | 先做三类事件的只读因果序列测试，不搬对方结算语义 | **P1，先证据后改动** |
| [HSR semi-join](https://github.com/fribbels/hsr-optimizer/blob/098033cd2f4337ee40b3df0c2905d58074560187/src/lib/optimization/relicSetSolver.ts) | 当前主词条分阶段扫描可能漏联合组合；但没有逐件库存 | 先全枚举 4/5/6 小空间找反例；不预建库存优化器 | **P2，反例触发** |
| [HSR Optimal Rotation](https://github.com/djordje-kalojevic/HSR-Optimal-Rotation-Calculator/tree/ce65988687dfcd924dc8a76306777a39cedd4c83) | 排序去重抹掉动作顺序，Bloom 可能假阳性丢解 | 只保留“有序 key”反例闸门 | **不做** |

## P0：真实伤害整数区域搜索

### 别人的做法

HSR `SearchTree` 用整数区域二分、区域可行性、代表点、伤害/体积队列和点缓存分配求值预算。证据：`src/lib/worker/maxima/tree/searchTree.ts` L133–240、L412–521；`validator/regionFeasibilityValidator.ts` L6–29（外部 commit `098033cd`）。gcsim `pkg/optimization/opt_damage.go` L37–81 另从全词条上限按有限差分反向删除，明确用于减少主属性堆叠局部最优（commit `cc504297`）。

### 我们的现状

`src/composables/substatOptimizer.ts#refineWithRealDamage` 用 k=4/2/1 首次改进爬山，80 次候选访问封顶；同点会重复读伤害。默认分配、TOP2、暴击合法性是必须逐位保留的业务约束。

### 差距

局部邻域不能越过“先变差、后变好”的峰谷；重复求值浪费昂贵引擎预算。外部算法同样是启发式，不得把“区域代表点最佳”写成“全局最优证明”。

### 落地动作

- [x] 新增独立模块与 6 个反例测试，提交 `030205dd`。合成反例：旧爬山 100，区域搜索在 ≤60 次唯一求值内找到全局 1000。
- [x] 实验 adapter 用旧爬山结果作 seed、区域探索后收尾；三队 0/3 严格进步，墙钟比 1.323/3.038/2.511×，故已恢复生产旧 refine 零差异。1471 穷举 208 个合法点证明旧解全局最优。回归证据 = `composables/__tests__/substatRegionSearch.test.ts`。
- [ ] 新 benchmark 覆盖 1591、1471、1161+1311+1211；逐样本输出伤害/分配/唯一求值/墙钟。若默认+区域无严格进步，在同一预算内加测 gcsim 的 max-cap 初始代表点，不能暗增预算。
- [ ] 晋升线：样本均不退步、至少一例严格进步、唯一求值 ≤80、墙钟 ≤旧路径 1.25×；失败则保留独立模块但不接生产。

## P1：GO 安全上界与真正的分支定界

### 别人的做法

Genshin Optimizer 把表达式图转多项式，再用 LP 构造全域安全仿射上界；Top-N 当前阈值提高后，按槽贡献上界整批剪枝。证据：[polyUB.ts](https://github.com/frzyc/genshin-optimizer/blob/39eccbe92791c5ca4f43d52dbfc91c93378f6bd0/libs/gi/solver/src/GOSolver/BNBSplitWorker/polyUB.ts) L102–305、[linearUB.ts](https://github.com/frzyc/genshin-optimizer/blob/39eccbe92791c5ca4f43d52dbfc91c93378f6bd0/libs/gi/solver/src/GOSolver/BNBSplitWorker/linearUB.ts) L37–114、[BNBSplitWorker/index.ts](https://github.com/frzyc/genshin-optimizer/blob/39eccbe92791c5ca4f43d52dbfc91c93378f6bd0/libs/gi/solver/src/GOSolver/BNBSplitWorker/index.ts) L153–211。

### 我们的现状

当前区域搜索只有代表点启发式；真实伤害是命令式多轮管线，没有可遍历的表达式图和安全上界。

### 差距

HSR 能决定先看哪里，GO 才能证明哪里不用看。另写一套近似伤害公式去剪真实引擎候选会让“近似上界”失效，不能用数学外观换错误答案。

### 落地动作

已完成可选 regionUpperBound 回调与 LP 数学候选：200/200 显式有界 LP 全部与顶点穷举一致，最大误差 1.4210854715202004e-13；GO 五维 upper 实测 Bland 73 pivots；独立 25 组缩放与 mixed-row 审计通过。合成整数空间同一最优 [4,2,0]=16，真实求值 19→7，均 exhausted。**最终决定：存档不接生产。**当前真引擎无同一表达式图提供的安全上界，且区域搜索三队 0/3 严格进步、1471 已全 208 点证明旧解全局最优，没有可测量调用方。报告 = `docs-local/linear-bound-report-20261206.md`；只有未来出现真实安全上界消费者时才重评。

## P1：可执行 APL 条件策略

### 别人的做法

ZSim 在初始化时把 `角色|类型|动作|条件` 编译成优先级与 and/or AST，每 tick 选第一条满足条件的动作。证据：`APLParser.py` L36–185、`APLClass.py` L51–76、`APLEngine.py` L55–69（commit `e248e9f1`）。gcsim `pkg/simulation/run.go` L205–331 还把 evaluator 与 ready check 分离，delay 后重新验证动作。

### 我们的现状

`SkillExecution` 是已确定的次数/时长/资源执行行，已有手动/实战轴与自动行，但缺独立的“状态快照 → 下一 moveId”策略接口。

### 差距

无法用同一现场公平执行并比较两套社区手法。对方“解析错就打印并跳过”的行为会静默换轴，不能照搬。

### 落地动作

- [x] 新建 `src/core/apl.ts` 与测试，只暴露编译和选择两个函数；条件值用纯数据 path，动作只用 moveId，结果带源行号与条件解释。未知字段/括号/比较符必须带行号 throw。已提交 `6cae7338`，7 测试全绿、APL 文件类型 0 错。
- [x] 新建 `composables/aplExecution.ts` adapter，把条件选择与 notReady/ready 分开；等待后重新选择并复核。提交 `a002c609`，与 core 合计 14 测试全绿；覆盖“等待期间首选失效改选 fallback”“非当前角色未 swap 原样报错”及 wait/action 上限。未接 ManualBoard。
- [x] 新建 `core/zsimApl.ts` 严格导入社区 raw logic / TOML（三引号与单行转义 logic），注入 skill_tag→moveId resolver，转换条件 path/None 并保留原行号。直接读取 ZSim checkout 验收 **9/9 TOML、270/270 规则编译成功**；同时修复数字开头 bare string 被截成数值前缀。探针在 `docs-local/zsim-apl-import-probe.test.ts`。

## P1：同轮派生事件的可观测性

### 别人的做法

ZSim 对到期事件排序，处理中新事件可在同 tick 再处理；源码注释记录了异常/Buff 顺序晚一 tick 的反例。

### 我们的现状

本仓是轮次收敛与物化行，不是 tick 事件列表。现有时间三本账、异常池与角色口径不因外部实现而改变。

### 差距

缺的是跨模块因果序列的统一断言，不是另一套调度器。

### 落地动作

先为极性紊乱、燃烧、后台刷新各加一个“父事件 → 同轮派生 → Buff 观测 → 物化”的序列测试；重复计算必须逐项一致且派生项只认一个父项。若序列暴露数值语义疑问，报用户裁决，不能自行拿 ZSim 当游戏事实。

## P2：主词条联合搜索反例

### 别人的做法

HSR 先求合法套装元组，再 semi-join 过滤各槽，进度使用合法排列数。

### 我们的现状

`loadoutOptimizer.ts` 先逐个 4/5/6 主词条单换，再在 4 号位/双爆 2 件套上配平；没有真实逐件库存。

### 差距

分阶段扫描可能漏联合最优，但 semi-join 本身对当前小组合空间收益有限。

### 落地动作

已用完整 4/5/6 合法组合枚举作离线 oracle：1471 与 1591 各 180 组合均与旧单遍逐位同解，伤害分别 12,526,917.001960007 / 26,705,281.96846492；联合耗时 3,844.239/10,972.811ms，是单遍 7.56×/9.23×。**零提升，不接生产。**原始探针与数字在 `docs-local/loadout-joint-oracle*`；未来重提须先给新耦合反例或安全上界。

## 纪律

- 外部代码只留 `/tmp`；生产代码独立实现，标注来源与算法边界。HSR Optimizer、Genshin Optimizer、gcsim 均为 MIT；若复制实质代码必须保留对应版权与许可文本，不复制游戏常量。
- 所有“借鉴成功”必须在本仓以伤害、求值数、墙钟、合法空间或可执行策略序列度量；不接受“结构更像别人”作为验收。
- 游戏语义唯一权威仍是本仓已确认口径与用户；外部项目只能提供算法和反例。
