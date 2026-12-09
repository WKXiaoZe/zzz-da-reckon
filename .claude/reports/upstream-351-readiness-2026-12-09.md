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

24 个路径 = 12 个静态配置标量 + `damageResistances` 6 元素路径 + `stunResistances` 6 元素路径。各元素 null 包数：damage 的 physical/fire/ice/electric/ether/wind = 6/18/21/19/14/12；stun 六项均 27。

## 2. 按本仓代码的字段三分类

这里的“拒绝”特指 `assertRunReplayCalculatorReady` / `applyRunReplayToConfigStore` 的**完整计算器入口**，不是说原始 JSON 不能读取或不能做诊断。静态 `EnemyConfig` 共有 15 个必需标量 + 3 张表（`src/stores/config.ts:127-165`）；当前包已有 `stunValue/stunTime/battleTime`，所以最终拒绝清单只剩另外 12 个标量与 damage/stun 两表的缺值。总门见 `src/composables/runReplayAdapter.ts:1170-1201`，store 默认敌人见 `src/stores/config.ts:1465-1470`。

**schema 边界：**当前 assert 是运行时显式 null guard，不是完整 JSON Schema；它不查 absent、`undefined` 或六元素缺键，缺键可能被 `setEnemy(Object.assign)` 保留的 store 原值掩盖。因此采集侧必须按静态契约交付完整 15 标量 + 3 表，不能依赖 assert 发现漏键。依据：`runReplayAdapter.ts:88-101,1175-1188`、`src/stores/config.ts:1465-1467`、`src/utils/damageElements.ts:20-26`。

**消费边界：**readiness 是证据完整性/停止门，不是字段消费图。`level` 当前不进伤害/资源公式，`hp` 服务血量/计分派生，`bodySize` 只在特定角色路径消费；下表的“必须”指当前完整 ready 协议，不表示每支队伍的每条公式都读取全部字段。引擎矩阵见 `src/composables/resourceCalc/poolDamage.ts:29-56`、`src/core/stunPool.ts:158-210`、`src/composables/freeCompare/metrics.ts:132-136`。

### 2.1 接受为非空计算输入；null 拒绝

| 字段 | 判定与依据 |
|---|---|
| `enemy.hp` | 完整 ready 必须给非空最大 HP；伤害/资源公式不读它，但血量与计分派生读取。`initialHp/finalHp` 不是最大 HP。`src/composables/freeCompare/metrics.ts:132-136`；`src/data/deadlyAssaultScore.ts:146-171`；`src/composables/runReplayAdapter.ts:1177-1188`。 |
| `enemy.stunValue/stunTime/battleTime` | 也是必需标量，当前 27 包已给非空值，所以不在最终 24 路径清单；完整交付不能漏。`src/stores/config.ts:129-130,140`。 |
| `enemy.defense` | 非空直读；null 仍拒绝，不能用不完整的逐行 `enemyDef` 静默补齐。`src/composables/__tests__/runReplayAdapter.test.ts:404-418`。 |
| `enemy.level` | 当前完整 ready 协议仍拒绝 null，以防 store 默认冒充已知；但当前伤害/资源公式实际不读 level，防御系数固定 794。`src/core/damageMultipliers.ts:25-47`；`src/core/impactVars.ts:127-128`；`src/composables/runReplayAdapter.ts:1177-1188`。 |
| `enemy.stunVuln` | 失衡易伤伤害乘区实际读取；逐击 `stun_multiplier` 还含角色/debuff，不能当基础 stunVuln。`src/composables/resourceCalc/roundInputs.ts:200-204`；`src/composables/resourceCalc/poolDamage.ts:42-56`。 |
| `enemy.anomalyCoeff` | 异常积蓄 cap 实际消费，null 拒绝；异常 base 的特殊豁免不包括此字段。`src/composables/resourceCalc/roundInputs.ts:206-210`；`src/core/anomalyPool/helpers.ts:347-350,399-424`。 |
| `enemy.bossAnomalyCoeff` | 与 anomalyCoeff 在同一 cap 公式相乘，不能互相顶替；五列观测拆不出两系数。依据同上。 |
| `enemy.bossStunGift` | 赠送失衡进入失衡池；没有观测时保持 null 并拒绝。`src/composables/resourceCalc/ultimatePromote.ts:334-350`；`src/core/stunPool.ts:199-210`。 |
| `enemy.shieldCount` | 破盾资源礼物实际消费；“日志没写”不等于 0。`src/core/resource/resourceIncome.ts:32-43`；总门 `runReplayAdapter.ts:1177-1188`。 |
| `enemy.energyShield` | 影响能量收入，缺值不能补 0。`src/core/resource/resourceIncome.ts:48-65,106-120`。 |
| `enemy.invincibleTime` | 影响有效战斗时间与 DoT 扣减；无区间观测时不按 0 秒处理。`src/core/effectiveTime.ts:22-34`；`src/composables/resourceCalc/poolDamage.ts:91-101`。 |
| `enemy.stunCountLock` | 收敛/锁窗控制，不是怪物实测属性；不由逐击 HP/daze 行猜测。`src/composables/resourceCalc/convergence.ts:1346-1353`。 |
| `enemy.bodySize` | 仅特定角色路径消费，但完整 ready/四代理门统一要求非空，不能套名字相近 Boss。`src/composables/resourceCalc/helpers.ts:676-678`；`src/mechanics/agents/ellen.ts:346-359`；`scripts/lib/four-agent-hit-prediction.mjs:158-185`。 |
| `enemy.damageResistances.{physical,fire,ice,electric,ether,wind}` | 直伤按本行 element 实际读取；未观测元素仍 null 并逐项拒绝。`src/composables/resourceCalc/poolDamage.ts:34-43`；`src/composables/runReplayAdapter.ts:1183-1187`。 |
| `enemy.stunResistances.{同六元素}` | 失衡池实际读取；当前 27 包六项全 null，全部拒绝，不能用 damageResistances 或 daze 结果顶替。`src/core/stunPool.ts:141-176,199-210`。 |

### 2.2 接受，但只能当诊断/未知证据

| 字段/块 | 本版行为与依据 |
|---|---|
| `enemy.kind` | 非 EnemyConfig，本版从通用 null 计算门排除并保留诊断；但四代理身份门仍要求 observed kind，不能据此选预设。`runReplayAdapter.ts:38-44,91-95,1175-1186`；`scripts/lib/four-agent-hit-prediction.mjs:158-185`。 |
| `enemy.initialHp/finalHp` | 战斗入场/结束剩余 HP 证据，不是最大 HP；本版仅诊断，null 也不触发计算门。依据同上。 |
| `enemy.defReduction` + `enemy.observed.defReductionPerRowFull` | 按包内 `defReduction.perRowPath` 读取、逐行复制，不取 candidates、不平均、不塌缩成 enemy 标量。`runReplayAdapter.ts:926-934,1092-1099`；测试 `runReplayAdapter.test.ts:389-418`。 |
| `enemy.observed.resistancePerRow` | 本版接入 `enemyDiagnostics.resistancePerRow`，只作逐行诊断，不回填未观测元素的基础抗性。`runReplayAdapter.ts:30-44,1092-1099`；测试 `runReplayAdapter.test.ts:365-378`。 |
| `enemy.anomalyBase.unavailable` + `anomalyResistances=null` | 既有契约的唯一整表 null 例外：表示未知，记录 inputGap，不写 0，也不把 store 默认 0 当日志观测。`runReplayAdapter.ts:692-756,1170-1201`；测试 `runReplayAdapter.test.ts:465-497`。 |
| `enemy.anomaly.resistanceModifiers/anomalyCoverage`（适配器平铺字段同理） | 标定证据，适配器删除，不作为引擎输入；测试证明不会替换整表或补 0。`runReplayAdapter.ts:692-723`；`runReplayAdapter.test.ts:625-638`。 |

`anomalyBase.external` 不是“仅诊断”：value/source 合法时按 fraction→百分比生成 anomalyResistances，见 `runReplayAdapter.ts:725-737` 与 `runReplayAdapter.test.ts:447-463`。

另有一条**导出期**而非运行时的 per-hit→config 通道：`normalizeObservedDamageResistanceBase` 对同一元素仅在 `100 + res_ignore_pct - 100 * res_multiplier` 得到有效且唯一 base 时写入 `damageResistances[element]` 并标 derived；多值不平均，缺值不当 0。依据 `scripts/export-replay-pack.mjs:145-250,254-276` 与 `src/scripts/__tests__/exportReplayPack.test.ts:145-184`。这是现有唯一可提升为 EnemyConfig 标量的逐发抗性反解，不是 `resistancePerRow` 运行时 override；defense/stun 等字段没有对应通道。

## 3. 对 §11.3 的明确回答

**混合答案：完整计算器静态契约要求 15 个标量 + 3 表（anomaly 整表 unknown 例外）；当前包还缺 12 个标量与 damage/stun 两表的若干值。运行时 per-row 数组只走诊断；只有“同一元素唯一有效 damage resistance base”已有导出期反解通道，其他字段不能宣称由 per-row 顶替。**

- 本版诊断可用：`adaptRunReplay` 返回 `defReductionPerRow` 与 `enemyDiagnostics.resistancePerRow`；不要为了诊断调用 `applyRunReplayToConfigStore`，后者按设计仍先过 strict。
- damage resistance 若满足上述“同元素唯一 base”，可在采集/导出期用既有 normalizer 写入 config；未命中唯一 base 的元素继续保留 null，不要拿运行时诊断数组冒充已归一标量。
- 27 包原始覆盖实测：`defReductionPerRowFull=49,115` 行、`resistancePerRow=49,115` 行，等于我方击数。
- 但 defense=null 的 15 包共有 28,574 行，只有 25,250 行带有限 `enemyDef`，缺 3,324 行；所以不能声称防御逐行输入完整。
- resistancePerRow 只证明打到的元素；未打到的元素仍是未知，不能由别的元素或 0 推导。
- 计划中的“per-row 用于逐击对账”应是**独立 per-hit evaluator**：按 seq 读取 `enemyDef/effectiveDef/defReduction` 与 `enemyResPct/resMultiplier`，逐行拒绝缺测，不调用完整 store 导入，也不放宽 `assertRunReplayCalculatorReady`。本批只交付诊断通道，不声称该 evaluator 已可用于完整战斗预测。
- 这是一项本仓契约/实现边界判断，不需要用户裁决游戏语义。

## 4. 本仓代码改动

1. `src/composables/runReplayAdapter.ts`：增加诊断类型；`kind/initialHp/finalHp` 不再误当 EnemyConfig null 标量；按 `defReduction.perRowPath` 读取 full 行。
2. `src/composables/__tests__/runReplayAdapter.test.ts`：新增诊断扩展/null 门/store 兼容测试，以及 full perRowPath 接通且 `enemy.defense=null` 仍拒绝的反例。
3. 没有改 `calculator-replay/1` 字段语义、没有填 enemy 默认值、没有改 Boss preset、frozen 常量或时间基线。

诊断通道代码版本为 `51244280`；本报告后续独立证据补充不改变该代码 hash，短 hash 同步写入逆向侧回执。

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

独立证据附录：`.claude/reports/upstream-351-contract-evidence-2026-12-09.md`（145 行、73 处引用）与 `.claude/reports/upstream-351-engine-consumption-2026-12-09.md`（112 处引用、触达 57 passed / 5 failed / 1 skipped）。
