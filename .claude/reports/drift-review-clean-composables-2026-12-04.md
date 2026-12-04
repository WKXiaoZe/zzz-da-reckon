STATUS: done
# zc drift 待复核 @fact：clean composables（2026-12-04）

## 汇总

| 分类 | 条数 |
| --- | ---: |
| 已盖章（口径仍成立） | 3 |
| 需改写 | 3 |
| 需删 | 0 |

- 实际写回 **2** 条：乱流·失衡易伤、操作轴/自动选档。
- 写回受阻 **1** 条：伤害池/跨实例记忆；`src/composables/useResourceCalc.ts` 在开工 claim 时已被车道 `a335987a-5f6a-4170-a77e-0eb49f2b0283` 占用，按 brief 仅只读判断。
- 3 条需改写均只给建议，未改原语义、原裁决日期或删除事实。
- 基线统一用 `git rev-list -1 --before=<since>T23:59:59Z HEAD`：2026-11-12=`cc29bb513fbd028299cf33692934959173e9be53`，2026-11-29=`706098773df22a5330053c79759152926201e745`，2026-12-02=`7b3b12a4600403c9a889bc9901198fc26a7da283`。

## 逐条判断

### 1. engine:抽卡规划/dc-lns

- at：`src/composables/pullPlannerLns.ts:50`；since：`2026-11-12`（drift 取据链最后一个日期）。
- 分类：**需改写**；是否写回：**否**。
- 基线证据：`cc29bb513fb...` 的 `improveWithLns` 只接受严格分数改进，且 `const maxEvaluations = DEFAULT_REPAIR_LIMITS.maxEvaluations`；当前 `curateNeighbourhood`（现 :175-198）仍是同卡购买期闭包，字典序采纳与同序支配剪枝已在当前修复代码中保留。
- 当前/diff 证据：相关提交 `60128ecc`（字典序双目标）与 `bbd18500`（停止原因/预算耗尽）。当前 :548-549 已变成 `lns.repairMaxEvaluations ?? DEFAULT_REPAIR_LIMITS.maxEvaluations` 与 `lns.maxEvaluations ?? iterations`，:552-555、:568-585、:598-606 新增 `incumbentEvaluated`、`exhausted`、`stopReason`。因此原正文末尾“预算与窗口长度是模块常量而非入口旋钮”已被代码推翻；窗口长度仍取模块常量，但两层预算均有入口覆盖。代码 :546-547 的旧注释也与实际实现相矛盾，判断以代码为准。
- 精确新文案（仅替换 `口径:` 正文，其余字段留待后续改写者处理）：

```text
精修层采纳口径 = 字典序双目标（总分降序优先，同分时累计花费升序；结果总分单调不劣于 beam 的 incumbent）；破坏窗口 = 连续期（银行链决定），依赖簇 = 同一张卡的购买期集合，窗口与之部分相交即不可冻结（freeze set ⊆ D）；修复用同序支配剪枝（同 期×持有集×银行 只留字典序更优者）；窗口长度仍只取模块常量 LNS_DEFAULT_WINDOW_LENGTHS，单次修复节点预算与外层 incumbent 修复次数预算分别可由 LnsRunOptions.repairMaxEvaluations / maxEvaluations 覆盖（缺省 DEFAULT_REPAIR_LIMITS.maxEvaluations / iterations），停止状态由 exhausted 与 stopReason（completed/budget/cancelled/no-windows）显式报告，budget 不代表已证最优
```

### 2. engine:anomaly/乱流·失衡易伤

- at：`src/composables/resourceCalc/damagePoolAnomaly.ts:152`；since：`2026-12-02`。
- 分类：**已盖章**；是否写回：**是**，在原据链末尾追加 `·复核@2026-12-04`，保留 `·复核@2026-12-02`。
- 基线证据：`7b3b12a460...` 的乱流段以 `isAxis && inStunAnomalyState ? nonWindInAxisFraction() : stunCoverage` 计算 `turbulenceStunCoverage`，再盖到乱流行的 `stunWindowCoverage`。
- 当前/diff 证据：当前 :162-164 与基线相同，:181-184 仍把同一覆盖率用于乱流行；12-04 diff 新增的 `explicitEvents` 分支只改紊乱和标准异常段，未给乱流建立逐事件时点模型，未改变非风触发占比或非轴池级覆盖率口径。

### 3. engine:anomaly/紊乱·失衡易伤

- at：`src/composables/resourceCalc/damagePoolAnomaly.ts:193`；since：`2026-11-29`。
- 分类：**需改写**；是否写回：**否**。
- 基线证据：`706098773df...` 只有聚合路径：`disorderInAxis = isAxis && bossAnomalyState && inStunAnomalyState ? disorderInAxisSplitOf(...) : null`，随后按 `inCount/outCount` 拆失衡内外两段。
- 当前/diff 证据：当前 :196-208 新增 `damageInputs.disorder.explicitEvents`，且显式路径下 `disorderInAxis` 恒为 null；:267-283 改为一 detail 对一 eventId，以 `overwrittenAt < axisWindowDuration` 决定单次事件 `stunned=1/0` 并逐事件重算，不再走原文所述代表窗次数公式。无显式事件的旧聚合路径仍在 :284-294 保留，因此是“正文只覆盖旧路径”，不是对象消失。
- 精确新文案（仅替换 `口径:` 正文，其余字段留待后续改写者处理）：

```text
紊乱是瞬时事件；有 damageInputs.disorder.explicitEvents 时一 detail = 一 eventId，轴模式仅在 axisWindowDuration 存在且 overwrittenAt < axisWindowDuration 时取 stunned=1、否则取 0，并逐事件用同一套紊乱结算重算，非轴保持池级时间覆盖率 stunCoverage；无显式事件的聚合路径仍按 bossAnomalyState 逐窗状态链推出的替换型紊乱点切轴内/轴外两段（stunned=1/0，各段重算而非加权均值缩放），轴内总次数 = Σ(每个代表窗紊乱点数 × windowAlloc)，超出池 disorderCount 时按元素权重整分压回
```

### 4. engine:anomaly/标准异常行·失衡易伤

- at：`src/composables/resourceCalc/damagePoolAnomaly.ts:411`；since：`2026-12-02`。
- 分类：**需改写**；是否写回：**否**。
- 基线证据：`7b3b12a460...` 的标准异常段只有聚合口径：`eventStunCoverage = isAxis && inStunAnomalyState ? inWindowFraction(prog.element) : stunCoverage`，再把同一覆盖率传给每个结算 entry。
- 当前/diff 证据：当前 :306-370 新增 `explicitEvents && prog.element !== 'wind'` 分支：非 DoT 在轴模式且有窗长时按 `apply.at < axisDuration` 取 1/0；DoT 按实例 `tickTimes` 以 `axisDuration - 1e-9` 为界拆轴内/轴外。:314-319、:341-346 还规定缺窗长/非轴的回落。旧聚合路径在 :413-450 仍存在，故原文“轴模式按 inWindowFraction”已不能覆盖全部标准异常行。
- 精确新文案（仅替换 `口径:` 正文，其余字段留待后续改写者处理）：

```text
标准异常的非 DoT 单次事件是瞬时的（与强击同族），只有落在失衡窗内那一次才吃满失衡易伤；显式生命周期路径（explicitEvents 且非风）在轴模式且有 axisWindowDuration 时按 apply.at < axisWindowDuration 判非 DoT 的 stunned=1/0，并按 tickTimes < axisWindowDuration−1e-9 将 DoT 拆成轴内/轴外两段，缺窗长时轴模式回落 inWindowFraction(element)，非轴保持 stunCoverage；无显式事件的聚合路径仍在轴模式且 inStunAnomalyState 存在时按 inWindowFraction(element)、其余按 stunCoverage 结算（覆盖率均为均匀分布假设）
```

### 5. engine:操作轴/自动选档

- at：`src/composables/resourceCalc/operationAxisSearch.ts:58`；since：`2026-12-02`。
- 分类：**已盖章**；是否写回：**是**，在原据链末尾追加 `·复核@2026-12-04`，原 `用户@2026-12-02` 未改。
- 基线证据：`git cat-file -e 7b3b12a460...:src/composables/resourceCalc/operationAxisSearch.ts` 确认基线文件不存在；`f71795f1` 于 2026-12-04 补入完整 118 行实现，因此本次按新增锚的全文与相关 diff 复核。
- 当前证据：:70-81 生成候选并只按 auto/手动固定过滤 eligible；:85-95 完整读取候选 `teamTotalDamage`，严格 `>` 才替换，故同伤保留 candidates 中先者；:70-73 将排序后的 overrides 命名空间传入单实例。`useResourceCalc.ts` 当前完整键包含 `memoNamespace`，fill 与 damagePool 使用同一命名空间/完整键；没有压力阈值退化分支，且返回值逐属性委托同一中选实例。

### 6. engine:伤害池/跨实例记忆

- at：最新 drift 为 `src/composables/useResourceCalc.ts:1315`（首次入队读取时为 :1450，他人并行重构造成行号移动）；since：`2026-11-29`。
- 分类：**已盖章（口径仍成立）**；是否写回：**否，写回受阻**（他人租约，未 force）。
- 基线证据：`706098773df...` 的 `calcMemoKey` 由 store/catalog/队友 buff/构建推荐/行融合规则组成；`damagePoolRows` 在 `calcOutputMemoEnabled && calcOutput.value` 后先取同一 key 的 `damagePoolMemo`，命中直接返回，未命中才 `freezeCached(buildDamagePoolRows(damagePoolContext.value))`，关闭时直接构建。
- 当前/diff 证据：当前完整键新增 `memoNamespace` 以隔离操作轴候选；伤害池命中、未命中构建、深冻结和关闭旁路逻辑仍与基线一致。复核期间他人车道新增未提交 diff，只外提 marginal fill 与 `identityOf`，未改伤害池缓存键及命中/旁路语义；该 diff 不属于本工人。

## 验证与队列结果

```text
$ git diff --check -- src/composables/resourceCalc/damagePoolAnomaly.ts
exit 0，无输出
$ git diff --check -- src/composables/resourceCalc/operationAxisSearch.ts
exit 0，无输出
$ git diff --numstat -- <上述两文件>
1  1  src/composables/resourceCalc/damagePoolAnomaly.ts
1  1  src/composables/resourceCalc/operationAxisSearch.ts
```

`git diff --unified=0` 仅两处 @fact 行变化，变化内容均只是追加 `·复核@2026-12-04`。按 brief 未跑 vitest / verify / check / full / curve。写回后 `node scripts/zc.mjs drift` 中本批只剩 dc-lns、紊乱、标准异常行、伤害池跨实例记忆 4 条；乱流和自动选档已出队。
