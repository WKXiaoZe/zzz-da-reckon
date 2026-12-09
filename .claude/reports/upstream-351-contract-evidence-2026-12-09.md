STATUS: done
<!-- zc-report
{
  "version": 1,
  "task": "upstream-351-replay-contract-evidence",
  "mode": "candidate",
  "status": "candidate_ready",
  "files": [],
  "stopGates": []
}
-->
# 上游 3.5.1 逐击包：calculator-replay/1 readiness 契约证据

## 0. 范围与最终结论

- 研究日期：2026-12-09；只读研究本仓源码与既有测试，未采用逆向侧报告结论作证据。
- 最终版本锚点：HEAD `8c2961e2` + 当前工作树。研究期间 adapter 被另一代理并行更新，本报告已按新源码复核并更正旧快照；本轮没有修改或还原任何生产/测试文件。
- 未运行测试或全量检查；结论来自下述当前源码控制流、既有测试断言与精确属性检索。未 commit/push、未派子代理。

**结论：**

1. 计算用 enemy 仍来自 `calculator-config/1.EnemyConfig`，见 [runReplayAdapter.ts:937-947](../../src/composables/runReplayAdapter.ts#L937-L947)。`kind/initialHp/finalHp` 现在是**显式诊断扩展**：可接受 null，不进 readiness null 拒绝，也不属于已声明 `EnemyConfig` 计算输入，见 [runReplayAdapter.ts:38-44](../../src/composables/runReplayAdapter.ts#L38-L44)、[runReplayAdapter.ts:1175-1188](../../src/composables/runReplayAdapter.ts#L1175-L1188)。
2. `EnemyConfig` 有 **18 个必需顶层键 = 15 标量 + 3 表**，另有 3 个可选键，见 [config.ts:127-165](../../src/stores/config.ts#L127-L165)。但 assert 只查已存在值的 null，**不查缺键/undefined/表元素是否齐全**。
3. 通用顶层 null 豁免有 **2 个**：`defReduction`、整表 `anomalyResistances`；另有 **3 个诊断键豁免**：`kind/initialHp/finalHp`。其余已存在 null 均拒绝；三张非空表的任一已存在 null 单元格（包括 anomaly 表）都拒绝，见 [runReplayAdapter.ts:1175-1188](../../src/composables/runReplayAdapter.ts#L1175-L1188)。
4. 当前有 **2 条 adapter per-row 观测数组**：`defReductionPerRow` 透传到结果顶层，支持声明 `perRowPath`；`resistancePerRow` 克隆到 `enemyDiagnostics`。两者都不回填 enemy 标量；defense=null 即使有 full per-row 行也仍拒绝，见 [runReplayAdapter.test.ts:402-415](../../src/composables/__tests__/runReplayAdapter.test.ts#L402-L415)。
5. 另有 **1 条导出期逐发归一通道**：唯一伤害抗性 base 可提升为 config 的 `damageResistances[element]` 标量；它不是运行时逐行 override，见 [export-replay-pack.mjs:145-218](../../scripts/export-replay-pack.mjs#L145-L218)。

## 1. readiness 到底检查什么

[runReplayAdapter.ts:1175-1188](../../src/composables/runReplayAdapter.ts#L1175-L1188) 只有两层检查：

- 遍历 `Object.entries(result.enemy)`：诊断三键、`defReduction`、`anomalyResistances` 外，`value === null` 即 missing。
- 遍历三张表：表为 falsy 就跳过；否则任一已存在单元格值为 null 即 missing。

因此“必须齐全”要分两层说：

- **完整交付契约**：`EnemyConfig` 的 15 个必需标量与 3 表都应提供；原始定义见 [config.ts:127-165](../../src/stores/config.ts#L127-L165)。
- **当前运行时硬门**：不是完整性 schema。输入映射把各键标为可选，见 [runReplayAdapter.ts:88-101](../../src/composables/runReplayAdapter.ts#L88-L101)；assert 不检查 absent、`undefined` 或缺元素。缺键可能经 `setEnemy(Object.assign)` 保留 store 原值，见 [config.ts:1465-1467](../../src/stores/config.ts#L1465-L1467)。

## 2. 点名 15 个字段逐项判定

下表“拒绝”均指：字段位于 `calculator-config/1.EnemyConfig`，经 adapter 后仍为显式 null，并执行到 [runReplayAdapter.ts:1177-1188](../../src/composables/runReplayAdapter.ts#L1177-L1188)。

| 字段 | 当前 null/来源契约 | per-row / observed 能否顶替 | 字段证据 |
|---|---|---|---|
| `kind` | **可接受但仅诊断**，null 也被 assert 跳过；不属于 `EnemyConfig` | 保留在 `enemyDiagnostics.kind`，不补其他计算字段 | [runReplayAdapter.ts:38-44](../../src/composables/runReplayAdapter.ts#L38-L44)、[runReplayAdapter.ts:91-95](../../src/composables/runReplayAdapter.ts#L91-L95) |
| `hp` | 必需标量；null 拒绝 | 无通用 per-hit 顶替；导出器仅对训练木桩从 raw `enemyHp` 主目标取 max HP | [config.ts:128](../../src/stores/config.ts#L128)、[export-replay-pack.mjs:79-113](../../scripts/export-replay-pack.mjs#L79-L113) |
| `initialHp` | **可接受但仅诊断**；是入场剩余 HP，不是 `hp` 最大 HP；null 不拒绝 | 只进 `enemyDiagnostics.initialHp`，不能顶替 `hp` | [runReplayAdapter.ts:38-44](../../src/composables/runReplayAdapter.ts#L38-L44)、[runReplayAdapter.ts:93-95](../../src/composables/runReplayAdapter.ts#L93-L95) |
| `finalHp` | **可接受但仅诊断**；是结束剩余 HP；null 不拒绝 | 只进 `enemyDiagnostics.finalHp`，不能顶替 `hp` | [runReplayAdapter.ts:38-44](../../src/composables/runReplayAdapter.ts#L38-L44)、[runReplayAdapter.ts:93-95](../../src/composables/runReplayAdapter.ts#L93-L95) |
| `defense` | 必需标量；null 拒绝 | `defReductionPerRow`、`defBase/effectiveDef` 均不回填 defense；已有专项测试 | [config.ts:132](../../src/stores/config.ts#L132)、[runReplayAdapter.test.ts:402-415](../../src/composables/__tests__/runReplayAdapter.test.ts#L402-L415) |
| `level` | 必需标量；null 拒绝 | 无 | [config.ts:133](../../src/stores/config.ts#L133) |
| `stunVuln` | 必需标量；null 拒绝 | `observed.stunVulnEffective` 是含角色/队伍 buff 的校准证据，不是 base；训练木桩专门分支不能推广 | [config.ts:131](../../src/stores/config.ts#L131)、[export-replay-pack.mjs:114-140](../../scripts/export-replay-pack.mjs#L114-L140) |
| `anomalyCoeff` | 必需标量；null 拒绝 | 无 | [config.ts:134](../../src/stores/config.ts#L134) |
| `bossAnomalyCoeff` | 必需标量；null 拒绝 | 无 | [config.ts:135](../../src/stores/config.ts#L135) |
| `bossStunGift` | 必需标量；null 拒绝 | 无 | [config.ts:136](../../src/stores/config.ts#L136) |
| `shieldCount` | 必需标量；null 拒绝 | 无 | [config.ts:137](../../src/stores/config.ts#L137) |
| `energyShield` | 必需标量；null 拒绝 | 无 | [config.ts:138](../../src/stores/config.ts#L138) |
| `invincibleTime` | 必需标量；null 拒绝 | 无 | [config.ts:139](../../src/stores/config.ts#L139) |
| `stunCountLock` | 必需标量；null 拒绝；`-1` 是数值而非未知 | hit 的 `during_stun` 可服务特定角色实测计数，不回填这个 enemy 标量 | [config.ts:141-150](../../src/stores/config.ts#L141-L150) |
| `bodySize` | 必需标量；null 到 assert 必拒绝。非 null modeled 可被 `rejectOnModeled` 在 adapt 阶段提前拒绝；derived 可接受 | pack 扫描器的 bodySize-only 放宽仅诊断，不是 per-row 顶替或生产放行 | [config.ts:151-152](../../src/stores/config.ts#L151-L152)、[runReplayAdapter.test.ts:309-329](../../src/composables/__tests__/runReplayAdapter.test.ts#L309-L329) |

诊断三键与逐行抗性的既有测试明确断言：`kind=null`、`initialHp=1000`、`finalHp=40` 可过 assert，且 `resistancePerRow` 被克隆到 `enemyDiagnostics`，见 [runReplayAdapter.test.ts:365-385](../../src/composables/__tests__/runReplayAdapter.test.ts#L365-L385)。同一测试还表明这些扩展会随当前 `enemyPatch` 落到 store 扩展键；所以准确口径是“不是已声明 EnemyConfig 计算输入”，而不是“完全不写 store”。apply 只把 `result.enemy` 交给 `setEnemy`，不把 `enemyDiagnostics` 或 `defReductionPerRow` 交给它，见 [runReplayAdapter.ts:1195-1201](../../src/composables/runReplayAdapter.ts#L1195-L1201)。

### 2.1 上游还需补上的必需字段与可选字段

- 点名清单外的 3 个必需标量：`stunValue/stunTime/battleTime`，见 [config.ts:129-130](../../src/stores/config.ts#L129-L130)、[config.ts:140](../../src/stores/config.ts#L140)。
- 3 个可选键：`observedDazeTotal/stunClipLock/weakness`，见 [config.ts:141-164](../../src/stores/config.ts#L141-L164)。可省略；若显式给 null，当前 assert 没有给它们豁免。

## 3. 三张抗性表与 anomalyBase

| 字段 | 整表 null | 表非 null、任一已存在单元格 null | 依据 |
|---|---|---|---|
| `damageResistances` | **拒绝** | **拒绝**对应元素路径 | [runReplayAdapter.ts:1179-1188](../../src/composables/runReplayAdapter.ts#L1179-L1188)；defense+ice 联合拒绝测试 [runReplayAdapter.test.ts:348-362](../../src/composables/__tests__/runReplayAdapter.test.ts#L348-L362) |
| `stunResistances` | **拒绝** | **拒绝**对应元素路径 | [runReplayAdapter.ts:1179-1188](../../src/composables/runReplayAdapter.ts#L1179-L1188) |
| `anomalyResistances` | **顶层豁免，可过 assert** | 表非 null 后，单元格 null **仍拒绝** | [runReplayAdapter.ts:1179-1188](../../src/composables/runReplayAdapter.ts#L1179-L1188) |

标准 `ResistanceTable` 是 **6 元素** physical/fire/ice/electric/ether/wind，缺键是类型错误，见 [damageElements.ts:20-26](../../src/utils/damageElements.ts#L20-L26)、[enemyDebuffStats.ts:7-13](../../src/utils/enemyDebuffStats.ts#L7-L13)。replay 输入另容许 `frostfire/auricInk` 两个可选扩展键，见 [runReplayAdapter.ts:60-69](../../src/composables/runReplayAdapter.ts#L60-L69)。运行时仍不检查六键是否齐全。

### 3.1 anomalyBase 分派与“仅诊断”边界

- `state=external` 且有限 value + 非空 source：`value*100` 写标准 6 元素表；缺 value/source 则整表 null + inputGap，见 [runReplayAdapter.ts:725-737](../../src/composables/runReplayAdapter.ts#L725-L737)。
- `state=unavailable`：整表 null + inputGap，不当 0；其他/缺失 state 也同样保留未知，见 [runReplayAdapter.ts:738-745](../../src/composables/runReplayAdapter.ts#L738-L745)。
- `anomalyBase=null` 或非对象：删除扩展键后返回；不会仅凭该 null 自动生成 inputGap。若 anomaly 表本来也是 null，assert 仍可因豁免通过，见 [runReplayAdapter.ts:715-724](../../src/composables/runReplayAdapter.ts#L715-L724)。
- `resistanceModifiers/anomalyCoverage` 只是标定证据，只生成 gap，不是计算器输入，见 [runReplayAdapter.ts:715-723](../../src/composables/runReplayAdapter.ts#L715-L723)、[runReplayAdapter.ts:745](../../src/composables/runReplayAdapter.ts#L745)。
- apply 在 anomaly 整表 null 时删除 patch 键，保留 store 既有表值；不是写成 0，见 [runReplayAdapter.ts:1195-1201](../../src/composables/runReplayAdapter.ts#L1195-L1201) 与既有 unavailable 测试 [runReplayAdapter.test.ts:518](../../src/composables/__tests__/runReplayAdapter.test.ts#L518)。

因此“整表 anomaly null 可过 assert”不等于完整 four-agent ready：strictStage 必须 complete，且除技能等级特例外 inputGaps 会转成停止项，见 [four-agent-hit-prediction.mjs:128-141](../../scripts/lib/four-agent-hit-prediction.mjs#L128-L141)。

## 4. modeled 拒绝与 bodySize 诊断放宽

- `nullPolicy.rejectOnModeled` 中 canonical path 若对应 source=modeled，整个 adapt 抛 `RunReplayModeledRejectionError`，没有默认值旁路，见 [runReplayAdapter.ts:539-547](../../src/composables/runReplayAdapter.ts#L539-L547)、[runReplayAdapter.ts:1050-1068](../../src/composables/runReplayAdapter.ts#L1050-L1068)。
- 这不是 bodySize 专属机制；任意列入 policy 的路径都可拒绝。bodySize 的 modeled 拒绝、observed/derived 接受有既有测试，见 [runReplayAdapter.test.ts:309-329](../../src/composables/__tests__/runReplayAdapter.test.ts#L309-L329)。
- pack 扫描先保留 strict 错误；仅在诊断副本中移除 bodySize 的 `rejectOnModeled` 再跑一次，见 [replay-pack-readiness.mjs:387-430](../../scripts/lib/replay-pack-readiness.mjs#L387-L430)。下游明确“诊断性放宽不算”，见 [four-agent-hit-prediction.mjs:128-133](../../scripts/lib/four-agent-hit-prediction.mjs#L128-L133)。
- 非 null modeled 字段若未列入 policy，readiness 不因 modeled 自动拒绝；provenance 保留假设诊断。config-only 无包装值是否视作 modeled 也由 policy 明示，见 [runReplayAdapter.ts:1050-1067](../../src/composables/runReplayAdapter.ts#L1050-L1067)。

## 5. per-row / hit / observed 通道

### 5.1 defReductionPerRow：已接通声明路径，但仍不是 defense 顶替

- `ReplayDefReduction.perRowPath` 已入类型，见 [runReplayAdapter.ts:51-58](../../src/composables/runReplayAdapter.ts#L51-L58)。
- `observedRowsAtPath` 只接受 `enemy.observed.<单层键>`，数组逐行浅拷贝；其他路径/非数组即未提供，见 [runReplayAdapter.ts:926-933](../../src/composables/runReplayAdapter.ts#L926-L933)。
- adapter 使用 `enemy.defReduction.perRowPath ?? 'enemy.observed.defReductionPerRow'`；`deliverAs=perRow` 但未提供行时只追加 inputGap，不塌缩为常数，见 [runReplayAdapter.ts:1092-1099](../../src/composables/runReplayAdapter.ts#L1092-L1099)。
- 行数组输出到 `result.defReductionPerRow`，见 [runReplayAdapter.ts:1149-1160](../../src/composables/runReplayAdapter.ts#L1149-L1160)。
- 既有测试保留含 null 的逐行 defReduction，不取 candidates、不平均、不写 `enemy.defReduction.value`，见 [runReplayAdapter.test.ts:387-400](../../src/composables/__tests__/runReplayAdapter.test.ts#L387-L400)。自定义 full 路径测试则明确 `enemy.defense` 仍 null、assert 仍抛错，见 [runReplayAdapter.test.ts:402-415](../../src/composables/__tests__/runReplayAdapter.test.ts#L402-L415)。

### 5.2 resistancePerRow：只进 enemyDiagnostics

`replay.enemy.observed.resistancePerRow` 经同一个单层路径读取器克隆后写入 `enemyDiagnostics.resistancePerRow`，见 [runReplayAdapter.ts:1092-1096](../../src/composables/runReplayAdapter.ts#L1092-L1096)；诊断类型和“非 EnemyConfig、不顶替计算输入”注释见 [runReplayAdapter.ts:30-44](../../src/composables/runReplayAdapter.ts#L30-L44)。测试断言值相等但不是原数组引用，且诊断三键 null/数值可过 assert，见 [runReplayAdapter.test.ts:365-385](../../src/composables/__tests__/runReplayAdapter.test.ts#L365-L385)。

### 5.3 引擎边界与检索计数

- 当前 apply 只把 `result.enemy` 交给 `store.setEnemy`，不读取 `result.defReductionPerRow` 或 `result.enemyDiagnostics`，见 [runReplayAdapter.ts:1195-1201](../../src/composables/runReplayAdapter.ts#L1195-L1201)。
- 精确检索 `defReductionPerRow`：src **22 处**（adapter 5、测试 11、嵌入数据/夹具 6），scripts **0 处**；除 adapter、测试与数据外未找到下游计算消费点。
- 精确检索 `resistancePerRow`：src **8 处**（adapter 5、测试 3），scripts **0 处**；未找到下游计算消费点。
- 这两条证据支持“已有 per-row 观测接收/透传与诊断”，不支持“per-row 已接入引擎”或“可替代 EnemyConfig 标量”。通用 hit -> enemy 标量适配通道仍为 **0**。

### 5.4 导出期唯一伤害抗性 base：另一条不同层级通道

`normalizeObservedDamageResistanceBase` 读取 rawLog.hits 的 `element/res_multiplier/res_ignore_pct`，公式为 `100 + ignore - 100*multiplier`：只有同一元素唯一有效 base 才覆盖 config 标量并标 derived；多值不平均，缺值不当 0，保留原 value/source，见 [export-replay-pack.mjs:145-250](../../scripts/export-replay-pack.mjs#L145-L250)。导出后处理实际调用并写回 config/replay，见 [export-replay-pack.mjs:254-276](../../scripts/export-replay-pack.mjs#L254-L276)。既有测试覆盖 Physical 唯一 base 提升、Ice 缺值仍 null、Ether 多值保留 external 原值，见 [exportReplayPack.test.ts:145-184](../../src/scripts/__tests__/exportReplayPack.test.ts#L145-L184)。

## 6. 给上游 3.5.1 的交付判据

1. **计算输入放对位置：** 需要进入引擎的 enemy 标量仍须落在 `calculator-config/1.EnemyConfig`；diagnostics/per-row 不会自动补齐。
2. **完整交付 15 标量 + 3 表：** 不要漏 `stunValue/stunTime/battleTime`；标准表给 6 个数值键。不要依赖 assert 发现缺键。
3. **诊断与计算分开：** `kind/initialHp/finalHp/resistancePerRow` 可接受作诊断，但 initial/final HP 不是 hp，per-row resistance 不是三表数值。
4. **defReduction 不替 defense：** 可按 `perRowPath` 交付 full 行；`defReduction=null` 可豁免，`defense=null` 仍拒绝。
5. **anomaly 未知要留 gap：** `state=unavailable` 会形成 null+inputGap；单纯 `anomalyBase=null` 不保证生成 gap。assert 通过不能解释为已知 0 或 four-agent 完整 ready。
6. **bodySize 来源要合规：** 提供满足 policy 的非 null 来源；诊断副本 complete 不能用于生产声明。

本报告只确认现状，不改变 `calculator-replay/1` 字段语义。

## 7. 计数与验证声明

| 项目 | 当前源码/测试证据计数 |
|---|---:|
| 点名重点字段逐一判定 | 15 |
| `EnemyConfig` 必需顶层键 | 18（15 标量 + 3 表） |
| 通用顶层 null 豁免 / 诊断键豁免 | 2 / 3 |
| 标准抗性元素 / replay 另容许扩展键 | 6 / 2 |
| adapter per-row 观测数组 | 2（defReduction、resistance） |
| 导出期逐发归一为 config 标量的通道 | 1（唯一 damage resistance base/元素） |
| 通用 hit -> enemy 标量适配通道 | 0 |
| defReductionPerRow / resistancePerRow 引用 | src 22 / 8；scripts 均 0；未发现下游计算消费点 |

验证方式：逐项阅读上述当前工作树源码、控制流与既有测试断言，并做精确属性检索计数。**本轮未执行 vitest、npm run check/check:fast/check:full/verify，未改代码，因此没有新增运行态验证。**
