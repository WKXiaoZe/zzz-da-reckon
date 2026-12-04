# 四人拟真：真实 EX 命中适配与 B39 原门伤验

## EX1/EX2 cast 窗口纠偏（2026-12-04 本轮）

raw `data/raw/nanoka_missing/full/1671.json:970` 的 EX1 原文是「发动本招式时」给予全队暴伤并持续 30 秒、重复触发刷新；`:975` 的 EX2 原文同样「发动本招式时」获得并刷新这一 `[全队增益]`。因此 30 秒窗口与真实 hit 解耦，40 秒失衡易伤仍逐位沿用 EX1/EX2 真实 hit。

| 语义 | 修正前 | raw 原文与本轮实现 |
| --- | --- | --- |
| 30s 全队/自身暴伤 | 只有 EX1 hit 开窗；EX2 明确关闭 | EX1/EX2 cast 均可开启并刷新；恰好 30s 有效，无需 hit |
| 40s 失衡易伤 | EX1/EX2 hit 开启 | 逐位保留，仍只认 lastHitAt；cast 不冒充 hit |
| 普通计算器 | 窗口资料 undefined 时满覆盖近似 | 不变；没有真实时间轴，不新增逐秒模拟 |
| 完整空快照 | hit=[] 同时关闭两类增益 | hit/cast 均完整且均为 [] 才同时关闭；单类 [] 只关闭本类 |
| 缺 cast | 尚无独立通道 | `sourceCastWindows=undefined`、`sourceCastWindowStatus=unavailable`、gap 明示；不填 0，不借 hit/attacker/skill 前缀伪造 |

adapter 分别返回纯 `sourceHitWindows`、纯 `sourceCastWindows` 与送入 `computePanelPhases` 第七参数的 `sourcePanelWindows`。组合快照以 `hit-unavailable` / `cast-unavailable` 标记保留单类降级，不改动既有逐击资格门、B32/B36/B39 留出或全局修正系数。真实 cast 只从 `replay.casts[]` 的精确 moveId/time_s 及 agentId/sourceSlot 唯一映射派生；`axis.actionInstances` 不补造。

### 本轮测试与 B39 原门

- 指定六文件 `npm run test:scope -- ...`：6 个文件、87/87 通过；其中窗口与 adapter 为 34/34。
- 实场只读探针：B39 `eligible=false`、`accepted=false`、`predictedDamage=null`、`damageAcceptance.allowed=false`、`hits=[]`、engine=0；failedGates=63 = environment 50 + observation 12 + implementation 1。相较前序 62 项，本次实际多出 `log.sha256`；未改写或跳过该门。
- B39 `sourceCastWindowStatus=unavailable`、`sourceCastWindows=undefined`（报告以 null 展示），gap=`replay.casts 不可用：没有完整发动快照，不能按零发动处理`；没有新增 adapter inputGap。
- 共享树 `npx vue-tsc -b`：0 个 `error TS`；干净父提交与仅含本轮 hunks 的隔离候选均为 31 个 `error TS`，新增 0。未跑 full/curve/check。

<!-- B39_ORIGINAL_GATE_REJECTED_63 -->

---

## 前序真实 hit 适配记录（9165e3b9）

以下至文末保留前序 hit 适配与当时 B39=62 的历史证据；当前 cast/hit 分工与本轮实场门结果以上节为准。

### 结论

本任务把 `calculator-replay.json` 中真实的 Secilia EX1（1671011）/EX2（1671012）**hit** 记录接成 `sourceHitWindows`，并由 `RunReplayAdapterResult.sourceHitWindows` 直接送入 `computePanelPhases` 第七参数。没有读取 cast、skillStarts 或 actionInstances 的起手时刻来制造命中。

B39 沿用 `5b1ce660` 的既有资格门与 CLI 验收门，实测仍拒绝伤验：`eligible=false`、`accepted=false`、`predictedDamage=null`、`damageAcceptance.allowed=false`，engine 调用 0 次。真实 EX 命中行的存在不等于逐击 owner、build、enemy 等伤验证据已经齐全。

本任务未改 `panelPhases.ts`、`types.ts`、`secilia.ts`、hit 资格门、全局系数、1251/1311 留出口径或 B32/B36/B39 既有残差。

## 适配契约

实现锚点：`src/composables/runReplayAdapter.ts#deriveRunReplaySourceHitWindows`。

- 只从 `replay.hits[]` 的 `moveId ?? calculatorMoveId ?? skill_id` 与 `time_s` 取 EX1/EX2 命中；`casts` 和 `axis.actionInstances` 不参与开窗。
- `damage_owner_id`、精确 `attacker` ↔ `replay.team.member/name`、`sourceSlot` 的身份证据必须共同收敛到当前 `CharacterConfig` 的唯一槽位；冲突、缺槽、别名不唯一或角色被过滤均返回 unavailable。`replay.team` 存在时必须覆盖全部在场角色（空槽 agentId='' 不算在场），否则连 `hits: []` 也只算角色过滤后的 unavailable。该映射只服务面板来源，不放宽逐击伤验的 `damage_owner_id` 门。
- 当前时刻取 `adaptRunReplay(config, replay, currentCombatTime?)` 的第三参数，缺省为 `replay.meta.durationSeconds`。对每个 `sourceSlot + moveId`，仅聚合 `lastHitAt <= currentCombatTime` 的最后一次 hit；未来 hit 不提前开窗。
- 返回 `sourceHitWindowStatus` 与 `sourceHitWindowGap` 作为独立诊断，不新增 `inputGaps`，因此不改变既有逐击资格门。

| 输入 | sourceHitWindows | 1671 面板含义 |
| --- | --- | --- |
| `replay.hits` 缺失/null | `undefined`，status=unavailable | 保留旧满覆盖，但明确是 approximate |
| 已知完整快照 `hits: []` | `[]`，status=complete | 确认零 EX，关闭 30s 暴伤与 40s 易伤 |
| 相关 EX 行缺唯一来源槽/有效时点 | `undefined`，status=unavailable + 精确 gap | 不把无法解析误造成零命中 |
| 有效 EX 行 | 每来源/招式一条最近窗口 | EX1 门控 30s 全队/自身暴伤；EX1 或 EX2 门控 40s 失衡易伤 |

## B39 实场原门结果

输入为现有 `.zc/reconcile/build-recovery/exports/secilia-1671/pack`、恢复 manifest 与 `2026-12-03/Battle 39/combat-log.json`。只读探针经 Vite 加载真实 adapter，调用 `predictFourAgentHits` 与 `analyzeFourAgentFidelity`，注入的 engine bridge 若被调用会立即抛错。

<!-- B39_ORIGINAL_GATE_REJECTED_62 -->

| 字段 | 实测 |
| --- | --- |
| eligible / accepted | false / false |
| predictedDamage / damageAcceptance.allowed | null / false |
| engine / engineCalls | null / 0 |
| hits / moves | [] / [] |
| observedHitCount / observedFinalHitCount / predictedHitCount | 0 / 0 / 0 |
| 逐 skill predicted.final / residual.final | 未生成，按 null 处理；不是 0，也没有任何实测残差 |
| failedGates | 62 = environment 50 + observation 11 + implementation 1 |

62 项的精确构成：build 2 + owner 1 + strict adapter 2 + adapter inputGap 4 + enemy 26 + openGaps 27。

1. **build 2**：`build.fullTeamIdentity`——config 只有 1631#0/1481#1，预期阵容 1671/1631/1481，1671 缺席；`build.skillLevels`——raw build 只有 1481/1631，config 没有 1671 实际技能等级，禁止补 Lv12/0。`build.bracketed` 虽为 restored/observed/bracketed-identical，不能覆盖这些停止门。
2. **owner 1**：`singleHitIdentity.owner`。874 条 raw hits 中 owner 非空 626、null 248；1671 `targetOwnerIdRows=0`，`singleHitUsable=false`。attacker=Secilia 或 skill 前缀不能替代 `damage_owner_id`。
3. **strict 2**：`strictAdapter`（strictStage=adapt，非 complete）与 `strictAdapter.reject:bodySize`；bodySize 为 modeled，affectedRows=874，命中 `nullPolicy.rejectOnModeled`。
4. **adapter inputGap 4**：enemy.anomaly.base unavailable；1631#0 core 等级仅快照；1481#1 core 等级仅快照；actionInstances 仅诊断（castMoveId=87/97、fullActionBounds=87/97）未接逐实例执行轴。本任务新增的窗口 unavailable 诊断没有增加这 4 项。
5. **enemy 26**：17 项 modeled = anomalyCoeff/bodySize/bossAnomalyCoeff/bossStunGift/invincibleTime + damageResistances 六属性 + stunResistances 六属性；7 项 unresolved = kind + anomalyResistances 六属性；2 项 required = kind 与 bodySize 缺所需 observed/derived 证据。
6. **openGaps 27**：[0] stunVuln 拆分不可识别；[1] 2 个 action 无唯一 owner；[2] cast instance id 缺；[3] Severian/Energy 残差 0.010548/14251 writes；[4] buff stat unresolved=1894；[5] 25 条 buff 负 start；[6] anomalyCoeff/[7] bossAnomalyCoeff/[8] bossStunGift/[9] invincibleTime/[10] bodySize 均 modeled；[11–16] damageResistances physical/fire/ice/electric/ether/wind modeled；[17–22] stunResistances 同序 modeled；[23] defense/[24] defReduction/[25] stunTime/[26] stunVuln 拆分不可识别。

### 真实 EX 行与面板窗口的区别

- replay 中 EX1=5 行，时点 63.969–64.453 秒；EX2=45 行，时点 37.576–133.771 秒。
- 这些行的 Secilia `damage_owner_id=null`，当前 config/replay.team 又没有 1671 的可核实槽位映射；`deriveRunReplaySourceHitWindows` 在第一相关行 `replay.hits[176]`（1671012）返回 unavailable，不输出部分窗口。
- 因此 B39 没有伪造 `sourceSlot=2`，也没有把 EX 行数或 attacker 当作逐击伤验 owner。

## 测试与对拍

### 共享工作树（含既有外国 adapter WIP，全部增量保留）

<!-- ADAPTER_REAL_EX_WINDOWS_31_OF_31 -->

```text
npm run test:scope -- src/composables/__tests__/runReplayAdapter.test.ts src/composables/__tests__/seciliaSourceHitWindows.test.ts
Test Files  2 passed (2)
Tests       31 passed (31)
```

新增 4 条端到端测试覆盖：① unavailable 与完整 []、cast/起手不冒充 hit；② EX1 多段取最后 hit、30s/40s 边界及更晚 cast 不续窗；③ EX2 只开 40s 易伤及未来 hit；④来源不可解析、精确 attacker-member、config 角色缺席及 replay.team 角色过滤空快照三态。

```text
npm run test:scope -- src/scripts/__tests__/fourAgentHitPrediction.test.ts src/scripts/__tests__/fourAgentFidelity.test.ts
Test Files  2 passed (2)
Tests       25 passed (25)
```

B39 用例实际执行未跳过；联合测试与独立实场探针均为 exit 0。未跑 full/curve/check。

### 仅含本任务 hunks 的隔离候选

父提交与候选均为 `4f405bf4` 基线；两个验证树只覆盖同一个既有未提交 `operationAxisSearch.ts` 依赖，不纳入提交。

- 候选新增 4 条全部通过，Secilia 7 条通过；候选整批 22 passed / 8 failed。父提交同批 18 passed / 8 failed，逐条复现同一组外国 adapter WIP 旧红（actionAssociations/owner/interaction/skillLevels），本任务新增失败为 0。共享树外国实现存在时上述完整结果为 31/31。
- `npx vue-tsc -b`：父提交 exit 2、32 个 `error TS`；隔离候选 exit 2、31 个 `error TS`。增量 -1、无新增错误；减少项是候选补齐 `CalculatorReplayPackage.axis` 类型后消除的旧错误。

## 后续边界

下一步是采集含 1671 的完整 bracketed build/实际技能等级、可审计 `damage_owner_id`、唯一来源槽与 observed/derived enemy 证据，再原样重跑资格门；不得用总伤拟合或全局系数跳过缺项。1361 低供给优先级与 1671 5s/8s CD 是否共享继续 unresolved，本任务没有新增需要用户裁决的游戏语义。
