# 外部借鉴落地路线：离散优化、APL 与同轮因果

> 来源不是仓库内清扫，而是 2026-12-05 对外部一手源码的逐行阅读。证据与永久链接见 `docs-local/external-zsim-hsr-research-20261205.md`；原神系补充证据见 `docs-local/external-genshin-research-20261205.md`（调研工人交付后合并）。

## TOP-N 与取舍

| 候选 | 一句话差距 | 具体落地 | 决策 |
| --- | --- | --- | --- |
| [Fribbels HSR Optimizer](https://github.com/fribbels/hsr-optimizer/tree/098033cd2f4337ee40b3df0c2905d58074560187) | 本仓小步首次改进爬山，无区域探索与求值缓存 | `core/discreteRegionSearch.ts` → 真实引擎 adapter → 同预算对拍 | **P0，已提交 `030205dd`** |
| [ZSim APL](https://github.com/ZSim-Dev/ZSim/tree/e248e9f149a6b889290579d8e673e132be9bde31/zsim/sim_progress/Preload) | 固定执行行之外缺少可分享、可执行的条件优先级策略 | 新增纯数据 `compileApl`/`selectAplAction`，再接 moveId adapter | **P1，下一批** |
| [ZSim ScheduledEvent](https://github.com/ZSim-Dev/ZSim/blob/e248e9f149a6b889290579d8e673e132be9bde31/zsim/sim_progress/ScheduledEvent/__init__.py) | 同 tick 派生事件的因果顺序需要显式判据 | 先做三类事件的只读因果序列测试，不搬对方结算语义 | **P1，先证据后改动** |
| [HSR semi-join](https://github.com/fribbels/hsr-optimizer/blob/098033cd2f4337ee40b3df0c2905d58074560187/src/lib/optimization/relicSetSolver.ts) | 当前主词条分阶段扫描可能漏联合组合；但没有逐件库存 | 先全枚举 4/5/6 小空间找反例；不预建库存优化器 | **P2，反例触发** |
| [HSR Optimal Rotation](https://github.com/djordje-kalojevic/HSR-Optimal-Rotation-Calculator/tree/ce65988687dfcd924dc8a76306777a39cedd4c83) | 排序去重抹掉动作顺序，Bloom 可能假阳性丢解 | 只保留“有序 key”反例闸门 | **不做** |

## P0：真实伤害整数区域搜索

### 别人的做法

HSR `SearchTree` 用整数区域二分、区域可行性、代表点、伤害/体积队列和点缓存分配求值预算。证据：`src/lib/worker/maxima/tree/searchTree.ts` L133–240、L412–521；`validator/regionFeasibilityValidator.ts` L6–29（外部 commit `098033cd`）。

### 我们的现状

`src/composables/substatOptimizer.ts#refineWithRealDamage` 用 k=4/2/1 首次改进爬山，80 次候选访问封顶；同点会重复读伤害。默认分配、TOP2、暴击合法性是必须逐位保留的业务约束。

### 差距

局部邻域不能越过“先变差、后变好”的峰谷；重复求值浪费昂贵引擎预算。外部算法同样是启发式，不得把“区域代表点最佳”写成“全局最优证明”。

### 落地动作

- [x] 新增独立模块与 6 个反例测试，提交 `030205dd`。合成反例：旧爬山 100，区域搜索在 ≤60 次唯一求值内找到全局 1000。
- [ ] 在 `composables/substatOptimizer.ts` 加 adapter：旧爬山结果作 seed，区域探索后 k=1 合法邻域收尾。不得改 core 默认分配、TOP2=35、statCap、critCap+一步等语义。
- [ ] 新 benchmark 覆盖 1591、1471、1161+1311+1211；逐样本输出伤害/分配/唯一求值/墙钟。
- [ ] 晋升线：样本均不退步、至少一例严格进步、唯一求值 ≤80、墙钟 ≤旧路径 1.25×；失败则保留独立模块但不接生产。

## P1：可执行 APL 条件策略

### 别人的做法

ZSim 在初始化时把 `角色|类型|动作|条件` 编译成优先级与 and/or AST，每 tick 选第一条满足条件的动作。证据：`APLParser.py` L36–185、`APLClass.py` L51–76、`APLEngine.py` L55–69（commit `e248e9f1`）。

### 我们的现状

`SkillExecution` 是已确定的次数/时长/资源执行行，已有手动/实战轴与自动行，但缺独立的“状态快照 → 下一 moveId”策略接口。

### 差距

无法用同一现场公平执行并比较两套社区手法。对方“解析错就打印并跳过”的行为会静默换轴，不能照搬。

### 落地动作

新建 `src/core/apl.ts` 与测试，只暴露编译和选择两个函数；条件值用纯数据 path，动作只用 moveId，结果带源行号与条件解释。未知字段/括号/比较符必须带行号 throw。覆盖优先级、and/or/not、括号、比较、短路、确定性；不碰在飞 ManualBoard 文件，不改任何游戏数值。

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

用完整 4/5/6 合法组合枚举作离线 oracle，固定真实队伍找当前结果严格更差的反例；找到才改生产为联合/beam 搜索，找不到则把零差证据归档，不建库存系统。

## 纪律

- 外部代码只留 `/tmp`；生产代码独立实现，标注来源与算法边界。HSR Optimizer 为 MIT（`LICENSE.md`），未复制其游戏数据或常量。
- 所有“借鉴成功”必须在本仓以伤害、求值数、墙钟、合法空间或可执行策略序列度量；不接受“结构更像别人”作为验收。
- 游戏语义唯一权威仍是本仓已确认口径与用户；外部项目只能提供算法和反例。
