STATUS: done
<!-- zc-report {"schema":1,"task":"upstream-351-readiness","date":"2026-12-09","state":"production_ready","mode":"production","files":["src/composables/runReplayAdapter.ts","src/composables/__tests__/runReplayAdapter.test.ts"]} -->
# 上游 3.5.1 二十七场逐击包 readiness 实测与契约回执

- 起点：`e67928c3`；最终复测窗口：`8c2961e2`，测试前后与 strict 前后 HEAD 均未变。
- 数据根（只读）：`/mnt/f/zzz_upgrade/_reverse_engineering/_scratch/upstream-replay-packs/3.5.1`。
- 请求指定 strict 根：`.../readiness-all`。
- 结论：**27 包均能通过 adapt，完整计算器 strict 仍 27/27 停在 assert；诊断通道已接通，但不把未知引擎输入伪造成可算。**

## 1. 盘上盘点与 strict 实测

### 1.1 文件数

| 检查 | 实测 |
|---|---:|
| 当前源包目录 | 27 |
| 当前源包四件套 | 108/108，缺失 0 |
| readiness-all 包目录 | 27 |
| readiness-all 两文件输入 | 54/54，缺失 0 |

108 指源包每场 4 份；readiness-all 每场只放 strict 所需的 config/replay 两份，54 不是缺包。

### 1.2 请求指定根存在版本滞后

在请求指定根执行：

```bash
node scripts/replay-pack-readiness.mjs --root /mnt/f/zzz_upgrade/_reverse_engineering/_scratch/upstream-replay-packs/readiness-all --json
```

2026-12-09 13:28:20–13:28:41（+08:00），HEAD 前后均 `e67928c3`，exit 0、stderr 0 B：

- `packCount=27`，`strictStage=assert` 27/27，`adapt=0`。
- 27 个不同拒绝路径，含 `enemy.kind/initialHp/finalHp`。
- 但当前源包与该树的 config **27/27 哈希不同、27/27 inode 不同**。
- 当前源包 `initialHp/finalHp` 非空均为 27/27；readiness-all 内二者非空均为 0/27。

因此我没有把旧树的错误清单当成最新包结论。另在 `/tmp` 建符号链接视图（不写逆向仓、不复制 512 MB），对当前源包执行同一真命令：13:40:59–13:41:18，仍 `packCount=27 / assert=27 / adapt=0`，但 `initialHp/finalHp` 已从拒绝清单消失，剩余 25 个不同路径（含本仓误纳入计算门的 `kind`）。

### 1.3 本仓契约修复后的最终 strict

最终仍对当前源包视图执行同一命令，HEAD 前后均 `8c2961e2`，exit 0：

| 指标 | 实测 |
|---|---:|
| packCount | 27 |
| adapt / assert | 0 / 27 |
| 不同 strict 拒绝路径 | 24 |
| `enemy.kind` 拒绝 | 0 |
| `enemy.initialHp/finalHp` 拒绝 | 0 / 0 |
| `enemy.defense` 拒绝包数 | 15 |
| `defReductionPerRowFull：未提供` 误报 | 0 |

前 3 条真实 `strictError`（最终 JSON 原样摘录）：

1. `run_1796550816978_jcrw9oi`：`replay 含未知值，禁止用计算器默认值补齐：enemy.hp、enemy.level、enemy.stunVuln、enemy.anomalyCoeff、enemy.bossAnomalyCoeff、enemy.bossStunGift、enemy.shieldCount、enemy.energyShield、enemy.invincibleTime、enemy.stunCountLock、enemy.bodySize、enemy.damageResistances.fire、enemy.damageResistances.electric、enemy.damageResistances.ether、enemy.stunResistances.physical、enemy.stunResistances.fire、enemy.stunResistances.ice、enemy.stunResistances.electric、enemy.stunResistances.ether、enemy.stunResistances.wind`
2. `run_1796565530442_elvhsx8`：`replay 含未知值，禁止用计算器默认值补齐：enemy.hp、enemy.level、enemy.stunVuln、enemy.anomalyCoeff、enemy.bossAnomalyCoeff、enemy.bossStunGift、enemy.shieldCount、enemy.energyShield、enemy.invincibleTime、enemy.stunCountLock、enemy.bodySize、enemy.damageResistances.fire、enemy.damageResistances.ice、enemy.damageResistances.electric、enemy.damageResistances.ether、enemy.stunResistances.physical、enemy.stunResistances.fire、enemy.stunResistances.ice、enemy.stunResistances.electric、enemy.stunResistances.ether、enemy.stunResistances.wind`
3. `run_1796566496949_uz4njbz`：`replay 含未知值，禁止用计算器默认值补齐：enemy.hp、enemy.defense、enemy.level、enemy.stunVuln、enemy.anomalyCoeff、enemy.bossAnomalyCoeff、enemy.bossStunGift、enemy.shieldCount、enemy.energyShield、enemy.invincibleTime、enemy.stunCountLock、enemy.bodySize、enemy.damageResistances.ice、enemy.damageResistances.electric、enemy.damageResistances.ether、enemy.stunResistances.physical、enemy.stunResistances.fire、enemy.stunResistances.ice、enemy.stunResistances.electric、enemy.stunResistances.ether、enemy.stunResistances.wind`

24 个路径 = 12 个引擎标量 + `damageResistances` 6 元素路径 + `stunResistances` 6 元素路径。各元素 null 包数：damage 的 physical/fire/ice/electric/ether/wind = 6/18/21/19/14/12；stun 六项均 27。

## 2. 按本仓代码的字段三分类

这里的“拒绝”特指 `assertRunReplayCalculatorReady` / `applyRunReplayToConfigStore` 的**完整计算器入口**，不是说原始 JSON 不能读取或不能做诊断。总门见 `src/composables/runReplayAdapter.ts:1170-1201`，store 默认敌人见 `src/stores/config.ts:1465-1470`。

### 2.1 接受为非空计算输入；null 拒绝

| 字段 | 判定与依据 |
|---|---|
| `enemy.hp` | 完整模拟必须给非空最大 HP；`initialHp/finalHp` 不是最大 HP。`src/stores/config.ts:127-151`；`src/composables/runReplayAdapter.ts:1177-1188`。 |
| `enemy.defense` | 非空直读；null 仍拒绝，不能用不完整的逐行 `enemyDef` 静默补齐。`src/composables/__tests__/runReplayAdapter.test.ts:404-418`。 |
| `enemy.level` | `EnemyConfig` 标量，null 进入默认 store 会污染未知，故拒绝。`src/stores/config.ts:127-151`；`src/composables/runReplayAdapter.ts:1177-1188`。 |
| `enemy.stunVuln` | 非空计算输入；逐击 `stun_multiplier` 还含角色/debuff，本仓不会把它当基础 stunVuln。预测侧同样要求该基值：`src/scripts/__tests__/fourAgentHitPrediction.test.ts:300-309`。 |
| `enemy.anomalyCoeff` | `EnemyConfig` 标量，null 拒绝；异常 base 的特殊豁免不包括此字段。`src/stores/config.ts:127-151`；`src/composables/runReplayAdapter.ts:1177-1188`。 |
| `enemy.bossAnomalyCoeff` | 同上，独立字段，不能拿 `anomalyCoeff` 顶替。`src/stores/config.ts:140-151`。 |
| `enemy.bossStunGift` | 非空计算输入；没有观测时保持 null 并拒绝。`src/stores/config.ts:136-146`；`src/composables/runReplayAdapter.ts:1177-1188`。 |
| `enemy.shieldCount` | 非空计算输入；“日志没写”不等于 0。`src/stores/config.ts:140-150`；总门 `runReplayAdapter.ts:1177-1188`。 |
| `enemy.energyShield` | 同上，独立字段，缺值不能补 0。 |
| `enemy.invincibleTime` | 非空计算输入；无区间观测时不按 0 秒处理。 |
| `enemy.stunCountLock` | 非空分析设置输入；不由逐击 HP/daze 行猜测。 |
| `enemy.bodySize` | 完整 ready 门要求非空；物化命中盒另有独立停止门，不能套名字相近 Boss。`src/scripts/__tests__/fourAgentHitPrediction.test.ts:358-365`；契约测试 `src/composables/__tests__/b43Approximation.test.ts:625-638`。 |
| `enemy.damageResistances.{physical,fire,ice,electric,ether,wind}` | 每元素非空才可作完整计算输入；未观测元素仍 null 并逐项拒绝。`src/composables/runReplayAdapter.ts:1183-1187`；null 测试 `runReplayAdapter.test.ts:303-361`。 |
| `enemy.stunResistances.{同六元素}` | 每元素非空才可作完整计算输入；当前 27 包六项全 null，全部拒绝。依据同上。 |

### 2.2 接受，但只能当诊断/未知证据

| 字段/块 | 本版行为与依据 |
|---|---|
| `enemy.kind` | 代码本已注明“非 EnemyConfig”；本版从 null 计算门排除，保留在 `enemyDiagnostics`，不据此选预设。`runReplayAdapter.ts:38-44,91-95,1175-1186`；测试 `runReplayAdapter.test.ts:365-387`。 |
| `enemy.initialHp/finalHp` | 战斗入场/结束剩余 HP 证据，不是最大 HP；本版仅诊断，null 也不触发计算门。依据同上。 |
| `enemy.defReduction` + `enemy.observed.defReductionPerRowFull` | 按包内 `defReduction.perRowPath` 读取、逐行复制，不取 candidates、不平均、不塌缩成 enemy 标量。`runReplayAdapter.ts:926-934,1092-1099`；测试 `runReplayAdapter.test.ts:389-418`。 |
| `enemy.observed.resistancePerRow` | 本版接入 `enemyDiagnostics.resistancePerRow`，只作逐行诊断，不回填未观测元素的基础抗性。`runReplayAdapter.ts:30-44,1092-1099`；测试 `runReplayAdapter.test.ts:365-378`。 |
| `enemy.anomalyBase.unavailable` + `anomalyResistances=null` | 既有契约的唯一整表 null 例外：表示未知，记录 inputGap，不写 0，也不把 store 默认 0 当日志观测。`runReplayAdapter.ts:692-756,1170-1201`；测试 `runReplayAdapter.test.ts:465-497`。 |
| `enemy.anomaly.resistanceModifiers/anomalyCoverage`（适配器平铺字段同理） | 标定证据，适配器删除，不作为引擎输入；测试证明不会替换整表或补 0。`runReplayAdapter.ts:692-723`；`runReplayAdapter.test.ts:625-638`。 |

`anomalyBase.external` 不是“仅诊断”：value/source 合法时按 fraction→百分比生成 anomalyResistances，见 `runReplayAdapter.ts:725-737` 与 `runReplayAdapter.test.ts:447-463`。

## 3. 对 §11.3 的明确回答

**混合答案：完整计算器路径，当前 12 个标量与 damage/stun 两张表必须齐；per-row 观测现在可吃，但只走诊断，不能宣称顶替完整 EnemyConfig。**

- 本版诊断可用：`adaptRunReplay` 返回 `defReductionPerRow` 与 `enemyDiagnostics.resistancePerRow`；不要为了诊断调用 `applyRunReplayToConfigStore`，后者按设计仍先过 strict。
- 27 包原始覆盖实测：`defReductionPerRowFull=49,115` 行、`resistancePerRow=49,115` 行，等于我方击数。
- 但 defense=null 的 15 包共有 28,574 行，只有 25,250 行带有限 `enemyDef`，缺 3,324 行；所以不能声称防御逐行输入完整。
- resistancePerRow 只证明打到的元素；未打到的元素仍是未知，不能由别的元素或 0 推导。
- 计划中的“per-row 用于逐击对账”应是**独立 per-hit evaluator**：按 seq 读取 `enemyDef/effectiveDef/defReduction` 与 `enemyResPct/resMultiplier`，逐行拒绝缺测，不调用完整 store 导入，也不放宽 `assertRunReplayCalculatorReady`。本批只交付诊断通道，不声称该 evaluator 已可用于完整战斗预测。
- 这是一项本仓契约/实现边界判断，不需要用户裁决游戏语义。

## 4. 本仓代码改动

1. `src/composables/runReplayAdapter.ts`：增加诊断类型；`kind/initialHp/finalHp` 不再误当 EnemyConfig null 标量；按 `defReduction.perRowPath` 读取 full 行。
2. `src/composables/__tests__/runReplayAdapter.test.ts`：新增诊断扩展/null 门/store 兼容测试，以及 full perRowPath 接通且 `enemy.defense=null` 仍拒绝的反例。
3. 没有改 `calculator-replay/1` 字段语义、没有填 enemy 默认值、没有改 Boss preset、frozen 常量或时间基线。

本报告与适配器同批提交即诊断通道可用版本；短 hash 同步写入逆向侧回执。

## 5. 验证与已知非本线红

最终触达命令：

```bash
npm run test:scope -- src/composables/__tests__/runReplayAdapter.test.ts src/scripts/__tests__/fourAgentHitPrediction.test.ts src/scripts/__tests__/replayPackReadiness.test.ts src/composables/__tests__/b43Approximation.test.ts
```

- 69 tests：58 passed / 11 failed；新增 ③b/④b **2/2 通过**。
- `replayPackReadiness` 13/13、`fourAgentHitPrediction` 4/4 通过。
- `runReplayAdapter` 其余 5 条 Secilia EX 红在干净 HEAD `e67928c3` 同样复现；不是本线新增。
- B43 当前 6 条红，最终日志已确认不再有本线诊断字段差异；剩余是并行工作区的交互次数/伤害差。干净 HEAD 的 B43 为 6/6，通过，故本报告不把它冒充全绿，也不改其 fixture。
- `npx vue-tsc -b`：当前 23 个 `error TS`，干净 HEAD `8c2961e2` 为 36 个；当前日志无本线新增代码/测试行。未运行用户未授权的 check/check:fast/check:full/verify。
- 最终 strict 使用当前真实 TS 适配器，经仓库 Vite loader（`scripts/replay-pack-readiness.mjs:1-25`）运行，不是静态推断。
- `zc done` 的生产预门被既有 `.claude/reports/chief-b32-b35-1391019-before-2026-12-05.md`（candidate/promotion_blocked）拒绝；未改他人报告、未降级 candidate。上述 verifier 已独立实跑，本批按显式路径提交。

## 6. 给逆向侧的操作要求

1. 重建或刷新 `readiness-all`；当前它与 3.5.1 源包 27/27 config 不一致，尤其吞掉了已补的 initial/final HP。
2. 不需要为了“诊断导入”伪造 bodySize、stunVuln、异常基表或未观测元素抗性；保留 null。
3. 若目标是完整 `applyRunReplayToConfigStore`，仍须提供第 2.1 节非空输入；若目标是逐击诊断，使用本版适配器输出，不以 strict 仍红误判为 adapt 失败。
