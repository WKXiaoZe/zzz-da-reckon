STATUS: done
<!-- zc-report
{
  "version": 1,
  "task": "single-hit-1251-1311",
  "mode": "production",
  "status": "production_ready",
  "files": [
    "docs/replay-reports/single-hit-1251-1311.md"
  ],
  "stopGates": []
}
-->

# 青衣(1251) + 耀嘉音(1311) · 2026-12-02/Battle 35 unproven 诊断单发

## 1. 结论与范围

- 只选青衣(1251)与耀嘉音(1311)，样本为 `2026-12-02/Battle 35`，每角色自动 Top 3。入选 6 个 moveId：`1251014 / 1251016 / 1251020 / 1311005 / 1311006 / 1311013`，招式覆盖 **3/3 + 3/3**。
- 共 **29 个同状态组**：数值闭合（`status=ok` 且 ratio 有限） **5**，OPEN **24**；OPEN 全部为 `engine-gap / engine-direct-row-count=0`，没有 ratio。`--check-open` 实测 **PASS(24)**，无证据门失败。
- 青衣：19 组，闭合 3、OPEN 16；耀嘉音：10 组，闭合 2、OPEN 8。闭合只表示本诊断管线的逐组数值可比，不表示同配装或真实 cast 轴已证实。
- 五个有限 ratio 分布于 `0.9675509186775015–1.0836237339150012`；其中 1311013 两组为 `1.0006534159058524 / 1.0006463359363749`。只如实记录，不套 B38 阈值、不晋升机制定律；1251014 的两组暴击约 0.96756、未暴击组 1.08362 也不反拟合公式。
- **buildAlignment=unproven**。整队 build 三行可用不等于当局同配装；本报告不标同配装已证实、不标 ✅。工具 JSON 的 `engine.buildAlignment=unavailable` 原样保留。
- 实侧统一为同状态 `Σdamage/Σhit_split`；`n=命中行数`、`rowCalls=Σhit_split`，不把 hit/cast 当 rowCall，不按 n 加权 ratio。虚侧仅 `setupHarness/store → useResourceCalc → damagePoolContextWithPanels → buildDamagePoolRows`。

## 2. 实际命令、退出码与可复现产物

### 主单发（首次且唯一一次 CLI 对账）

```bash
node scripts/single-hit-reconcile.mjs --battle "2026-12-02/Battle 35" --agents 1251,1311 --top 3 --check-open --json .zc/reconcile/1251-1311-b35.single-hit.json --markdown .zc/reconcile/1251-1311-b35.single-hit.md
```

后台 job `bash-3c4259ef31f54773`；退出码 **0**。输出含 `OPEN 证据门：PASS(24)`、`kindCounts={"engine-gap":24}`、`failures=[]`。未传 `--check`；未发生 `--check-open` exit 1，因此没有再用不带该 flag 的命令重跑，也没有覆盖首次结果。

- 可复现 JSON：[1251-1311-b35.single-hit.json](../../.zc/reconcile/1251-1311-b35.single-hit.json)
- 工具 Markdown：[1251-1311-b35.single-hit.md](../../.zc/reconcile/1251-1311-b35.single-hit.md)
- JSON `format=single-hit-reconcile/1`，`generatedAt=2026-12-04T14:20:31.481Z`。

### 触达测试与独立只读断言

```bash
npm run test:scope -- src/scripts/__tests__/singleHitReconcile.test.ts
```

退出码 **0**；`13 tests | 1 skipped`，即 **12 passed / 1 skipped**，`Test Files 1 passed`，墙钟 `2.85s`。未跑全量 verify/check:full。

独立 Node 内联断言只读工具 JSON、raw 与既有 `decodeTable/boolState/loadFusionCandidateIds`，逐组回查 raw n、`Σdamage/Σhit_split`、ratio 与 OPEN raw 列计数。第一次断言退出码 **1**（`raw n 5: 12 !== 6`）：验证器自身漏掉 `unsupported-direct-multiplier` 拒收过滤，把同状态但 `windswept_taken_multiplier=1.1` 的 6 行也并入 `$.groups[5]`。诊断探针退出码 **0**，raw 行 `746,747,749,752,754,756` 明确为该特殊乘区；工具 JSON 的 n=6 正确。只在验证器内补既有拒收口径后重跑，退出码 **0**、`assertions=PASS`，未改生产脚本或 JSON。

```text
{"roles":["1251","1311"],"moves":["1251/1251014","1251/1251016","1251/1251020","1311/1311005","1311/1311006","1311/1311013"],"teamObservedOrder":[1631,1251,1311],"buildRowCount":3,"buildAlignment":"unproven","toolEngineBuildAlignment":"unavailable","clock":"countdown-inferred","groups":29,"closed":5,"open":24,"checkOpen":{"ok":true,"checked":24,"kindCounts":{"engine-gap":24},"failures":[]},"assertions":"PASS"}
exitCode=0
```

其它实际命令：开工 `node scripts/zc.mjs claim docs/replay-reports/single-hit-1251-1311.md` 退出码 **0**；raw provenance 只读 Node 探针退出码 **0**。

## 3. identity / build / enemy / clock provenance

| 项 | 实测证据 |
|---|---|
| identityGate | `candidates=909`；`hitCount=1488`；`ownerIdPresent=1487`；`legacyOwnerNull=1`；`attackerMemberResolved=0`；身份拒绝 `unmatched-attacker-member=1`。 |
| 入选组身份 | 29/29 组均 `identityBasis=observed:damage_owner_id`；只证明 owner 列归属，不证明配装对齐。 |
| 整队顺序 | raw `teamOrder` 为 `Severian / Qingyi / Astra Yao`，经 build 的唯一 member→agent_id 行映射为 **1631 / 1251 / 1311**；1251 的 raw order=1，1311 的 raw order=2。build 表自身三行顺序为 1251/1311/1631，未拿它替代 teamOrder。 |
| build/save | `buildRowCount=3`；`buildSource.kind=save`；path=`F:\3.2\remielle\Persistent\LocalStorage\USD_666.bin`；sha256=`71ce0aeb28815fb8cf3c8bf95cc908f15ce3e68d01aa2c7e89f802f16a507707`。 |
| alignment | `status=unproven`、`consistentWithBattle=false`、reason=`no identical save snapshots bracketing the battle`；`before=null`、`after=null`。raw `capability.entries[build.alignment].state=unavailable`、`source=unproven`。 |
| 技能/命座标签 | 1251 C6、1311 C3；两者七列 build.skills 均 `12;12;12;12;12;7;12`。JSON 保留 `observed:build.skills`、C3/C5 由引擎另加、damage-row linear scaling derived，以及 resource/daze axis 未重缩放的 unproven 标签。 |
| 引擎路径 | `setupHarness/store→useResourceCalc；damagePoolContextWithPanels→buildDamagePoolRows（同引擎）`；`buildAlignment=unavailable`；`unproven:no-real-cast-axis`。 |
| enemy | raw `$.enemy.defense=952.7999877929688`；`defenseState=observed`；`defenseSource=hits.def on the 1 hit(s) this enemy made: its own DEF panel`。入选组 raw effectiveDefense 实测为 800.88 或 943.8，逐组状态键原样保留。 |
| enemy 反事实 | 5 个有限 ratio 组均保留 `enemyCounterfactual`：1251014 为 electric、1311013 为 ether；raw `effective_def=800.88 / def_multiplier=0.4978431 / res_multiplier=1.38`，经公开敌人上下文与公开管线重算。未后乘池行，未改原 store。 |
| clock | raw `$.clock=countdown-inferred`，非 wall；`clockAbout` 明示其由游戏 time-scale factors 与队伍 meter regen 推断，不是直接读取游戏计时器。 |

raw 路径：`/mnt/f/3.2/Combat Logs/2026-12-02/Battle 35/combat-log.json`。

## 4. ratio 分布与闭合 / OPEN 计数

| 角色 / moveId | 组数 | 闭合 | OPEN | ratio 分布（按 JSON 组号） |
|---|---:|---:|---:|---|
| 1251/1251014 | 3 | 3 | 0 | $.groups[0]=0.9675674289305158<br>$.groups[1]=0.9675509186775015<br>$.groups[2]=1.0836237339150012 |
| 1251/1251016 | 14 | 0 | 14 | null（14/14 组） |
| 1251/1251020 | 2 | 0 | 2 | null（2/2 组） |
| 1311/1311005 | 2 | 0 | 2 | null（2/2 组） |
| 1311/1311006 | 6 | 0 | 6 | null（6/6 组） |
| 1311/1311013 | 2 | 2 | 0 | $.groups[27]=1.0006534159058524<br>$.groups[28]=1.0006463359363749 |
| **合计** | **29** | **5** | **24** | 有限 5；null 24 |

有限 ratio 不按 n 或 rowCalls 合并成“代表值”；OPEN 的 null 不补 0、不拿队总伤替代。

## 5. 逐角色、逐 moveId、逐状态组全量结果

`null` 即 JSON null，不是 0。实侧是 `Σdamage/Σhit_split`，虚侧是同组引擎 `perDamage`；完整 `stateKey` 逐组照录。

### 青衣(1251) / 1251014

| JSON 组 | crit / stun | n | rowCalls | 实侧/rowCall | 虚侧/rowCall | ratio | 状态 / gap | 完整 stateKey |
|---|---|---:|---:|---:|---:|---:|---|---|
| `$.groups[0]` | true / false | 5 | 0.5 | 371950 | 359886.70519070537 | 0.9675674289305158 | ok | `{"crit":true,"stunned":false,"stunMultiplier":null,"effectiveDefense":800.88,"defMultiplier":0.4978431,"damageBonusMultiplier":2.8799994,"damageTakenMultiplier":1,"resistanceMultiplier":1.38,"finalMultiplier":1,"critMultiplier":2.8000002}` |
| `$.groups[1]` | true / false | 4 | 0.42000000000000004 | 340959.5238095238 | 329895.7004937482 | 0.9675509186775015 | ok | `{"crit":true,"stunned":false,"stunMultiplier":null,"effectiveDefense":800.88,"defMultiplier":0.4978431,"damageBonusMultiplier":2.6399994,"damageTakenMultiplier":1,"resistanceMultiplier":1.38,"finalMultiplier":1,"critMultiplier":2.8000002}` |
| `$.groups[2]` | false / false | 1 | 0.08 | 121775 | 131958.28019749926 | 1.0836237339150012 | ok | `{"crit":false,"stunned":false,"stunMultiplier":null,"effectiveDefense":800.88,"defMultiplier":0.4978431,"damageBonusMultiplier":2.6399994,"damageTakenMultiplier":1,"resistanceMultiplier":1.38,"finalMultiplier":1,"critMultiplier":null}` |

### 青衣(1251) / 1251016

| JSON 组 | crit / stun | n | rowCalls | 实侧/rowCall | 虚侧/rowCall | ratio | 状态 / gap | 完整 stateKey |
|---|---|---:|---:|---:|---:|---:|---|---|
| `$.groups[3]` | true / true | 6 | 1.00002 | 154883.9023219536 | null | null | OPEN engine-gap; engine-direct-row-count=0 | `{"crit":true,"stunned":true,"stunMultiplier":2.5800002,"effectiveDefense":800.88,"defMultiplier":0.4978431,"damageBonusMultiplier":2.28,"damageTakenMultiplier":1,"resistanceMultiplier":1.38,"finalMultiplier":1,"critMultiplier":2.8000002}` |
| `$.groups[4]` | true / true | 6 | 1.00002 | 118810.62378752427 | null | null | OPEN engine-gap; engine-direct-row-count=0 | `{"crit":true,"stunned":true,"stunMultiplier":2.5800002,"effectiveDefense":943.8,"defMultiplier":0.45689952,"damageBonusMultiplier":2.28,"damageTakenMultiplier":1,"resistanceMultiplier":1.18,"finalMultiplier":1,"critMultiplier":2.8000002}` |
| `$.groups[5]` | true / false | 6 | 1.00002 | 60935.781284374316 | null | null | OPEN engine-gap; engine-direct-row-count=0 | `{"crit":true,"stunned":false,"stunMultiplier":null,"effectiveDefense":800.88,"defMultiplier":0.4978431,"damageBonusMultiplier":2.28,"damageTakenMultiplier":1,"resistanceMultiplier":1.38,"finalMultiplier":1,"critMultiplier":2.8000002}` |
| `$.groups[6]` | true / true | 3 | 0.46154999999999996 | 102138.44653883654 | null | null | OPEN engine-gap; engine-direct-row-count=0 | `{"crit":true,"stunned":true,"stunMultiplier":2.5800002,"effectiveDefense":943.8,"defMultiplier":0.45689952,"damageBonusMultiplier":1.96,"damageTakenMultiplier":1,"resistanceMultiplier":1.18,"finalMultiplier":1,"critMultiplier":2.8000002}` |
| `$.groups[7]` | true / true | 2 | 0.3077 | 144276.89307767307 | null | null | OPEN engine-gap; engine-direct-row-count=0 | `{"crit":true,"stunned":true,"stunMultiplier":2.5800002,"effectiveDefense":943.8,"defMultiplier":0.45689952,"damageBonusMultiplier":2.28,"damageTakenMultiplier":1,"resistanceMultiplier":1.38,"finalMultiplier":1,"critMultiplier":2.8000002}` |
| `$.groups[8]` | true / true | 2 | 0.3077 | 93799.15502112448 | null | null | OPEN engine-gap; engine-direct-row-count=0 | `{"crit":true,"stunned":true,"stunMultiplier":2.5800002,"effectiveDefense":943.8,"defMultiplier":0.45689952,"damageBonusMultiplier":1.8,"damageTakenMultiplier":1,"resistanceMultiplier":1.18,"finalMultiplier":1,"critMultiplier":2.8000002}` |
| `$.groups[9]` | true / false | 3 | 0.46154999999999996 | 55924.601884952885 | null | null | OPEN engine-gap; engine-direct-row-count=0 | `{"crit":true,"stunned":false,"stunMultiplier":null,"effectiveDefense":943.8,"defMultiplier":0.45689952,"damageBonusMultiplier":2.28,"damageTakenMultiplier":1,"resistanceMultiplier":1.38,"finalMultiplier":1,"critMultiplier":2.8000002}` |
| `$.groups[10]` | true / false | 2 | 0.38461999999999996 | 36357.96370443555 | null | null | OPEN engine-gap; engine-direct-row-count=0 | `{"crit":true,"stunned":false,"stunMultiplier":null,"effectiveDefense":943.8,"defMultiplier":0.45689952,"damageBonusMultiplier":1.8,"damageTakenMultiplier":1,"resistanceMultiplier":1.18,"finalMultiplier":1,"critMultiplier":2.8000002}` |
| `$.groups[11]` | false / true | 1 | 0.23077 | 51531.82822723924 | null | null | OPEN engine-gap; engine-direct-row-count=0 | `{"crit":false,"stunned":true,"stunMultiplier":2.5800002,"effectiveDefense":943.8,"defMultiplier":0.45689952,"damageBonusMultiplier":2.28,"damageTakenMultiplier":1,"resistanceMultiplier":1.38,"finalMultiplier":1,"critMultiplier":null}` |
| `$.groups[12]` | true / false | 1 | 0.15385 | 39590.510237244074 | null | null | OPEN engine-gap; engine-direct-row-count=0 | `{"crit":true,"stunned":false,"stunMultiplier":null,"effectiveDefense":943.8,"defMultiplier":0.45689952,"damageBonusMultiplier":1.96,"damageTakenMultiplier":1,"resistanceMultiplier":1.18,"finalMultiplier":1,"critMultiplier":2.8000002}` |
| `$.groups[13]` | false / true | 1 | 0.15385 | 36477.088072798186 | null | null | OPEN engine-gap; engine-direct-row-count=0 | `{"crit":false,"stunned":true,"stunMultiplier":2.5800002,"effectiveDefense":943.8,"defMultiplier":0.45689952,"damageBonusMultiplier":1.96,"damageTakenMultiplier":1,"resistanceMultiplier":1.18,"finalMultiplier":1,"critMultiplier":null}` |
| `$.groups[14]` | false / true | 1 | 0.15385 | 33500.162495937606 | null | null | OPEN engine-gap; engine-direct-row-count=0 | `{"crit":false,"stunned":true,"stunMultiplier":2.5800002,"effectiveDefense":943.8,"defMultiplier":0.45689952,"damageBonusMultiplier":1.8,"damageTakenMultiplier":1,"resistanceMultiplier":1.18,"finalMultiplier":1,"critMultiplier":null}` |
| `$.groups[15]` | false / false | 1 | 0.23077 | 14139.619534601552 | null | null | OPEN engine-gap; engine-direct-row-count=0 | `{"crit":false,"stunned":false,"stunMultiplier":null,"effectiveDefense":943.8,"defMultiplier":0.45689952,"damageBonusMultiplier":1.96,"damageTakenMultiplier":1,"resistanceMultiplier":1.18,"finalMultiplier":1,"critMultiplier":null}` |
| `$.groups[16]` | false / false | 1 | 0.15385 | 12986.675333116673 | null | null | OPEN engine-gap; engine-direct-row-count=0 | `{"crit":false,"stunned":false,"stunMultiplier":null,"effectiveDefense":943.8,"defMultiplier":0.45689952,"damageBonusMultiplier":1.8,"damageTakenMultiplier":1,"resistanceMultiplier":1.18,"finalMultiplier":1,"critMultiplier":null}` |

### 青衣(1251) / 1251020

| JSON 组 | crit / stun | n | rowCalls | 实侧/rowCall | 虚侧/rowCall | ratio | 状态 / gap | 完整 stateKey |
|---|---|---:|---:|---:|---:|---:|---|---|
| `$.groups[17]` | true / false | 5 | 0.86666 | 140669.92823021716 | null | null | OPEN engine-gap; engine-direct-row-count=0 | `{"crit":true,"stunned":false,"stunMultiplier":null,"effectiveDefense":943.8,"defMultiplier":0.45689952,"damageBonusMultiplier":2.04,"damageTakenMultiplier":1,"resistanceMultiplier":1.38,"finalMultiplier":1,"critMultiplier":2.8000002}` |
| `$.groups[18]` | false / false | 1 | 0.13333 | 50243.756093902346 | null | null | OPEN engine-gap; engine-direct-row-count=0 | `{"crit":false,"stunned":false,"stunMultiplier":null,"effectiveDefense":943.8,"defMultiplier":0.45689952,"damageBonusMultiplier":2.04,"damageTakenMultiplier":1,"resistanceMultiplier":1.38,"finalMultiplier":1,"critMultiplier":null}` |

### 耀嘉音(1311) / 1311005

| JSON 组 | crit / stun | n | rowCalls | 实侧/rowCall | 虚侧/rowCall | ratio | 状态 / gap | 完整 stateKey |
|---|---|---:|---:|---:|---:|---:|---|---|
| `$.groups[19]` | false / true | 1 | 1 | 18033 | null | null | OPEN engine-gap; engine-direct-row-count=0 | `{"crit":false,"stunned":true,"stunMultiplier":2.5800002,"effectiveDefense":943.8,"defMultiplier":0.45689952,"damageBonusMultiplier":1.74,"damageTakenMultiplier":1,"resistanceMultiplier":1.38,"finalMultiplier":1,"critMultiplier":null}` |
| `$.groups[20]` | true / false | 1 | 1 | 17578 | null | null | OPEN engine-gap; engine-direct-row-count=0 | `{"crit":true,"stunned":false,"stunMultiplier":null,"effectiveDefense":800.88,"defMultiplier":0.4978431,"damageBonusMultiplier":1.74,"damageTakenMultiplier":1,"resistanceMultiplier":1.38,"finalMultiplier":1,"critMultiplier":2.308}` |

### 耀嘉音(1311) / 1311006

| JSON 组 | crit / stun | n | rowCalls | 实侧/rowCall | 虚侧/rowCall | ratio | 状态 / gap | 完整 stateKey |
|---|---|---:|---:|---:|---:|---:|---|---|
| `$.groups[21]` | true / true | 1 | 1 | 45350 | null | null | OPEN engine-gap; engine-direct-row-count=0 | `{"crit":true,"stunned":true,"stunMultiplier":2.5800002,"effectiveDefense":800.88,"defMultiplier":0.4978431,"damageBonusMultiplier":1.74,"damageTakenMultiplier":1,"resistanceMultiplier":1.38,"finalMultiplier":1,"critMultiplier":2.308}` |
| `$.groups[22]` | false / true | 1 | 1 | 18033 | null | null | OPEN engine-gap; engine-direct-row-count=0 | `{"crit":false,"stunned":true,"stunMultiplier":2.5800002,"effectiveDefense":943.8,"defMultiplier":0.45689952,"damageBonusMultiplier":1.74,"damageTakenMultiplier":1,"resistanceMultiplier":1.38,"finalMultiplier":1,"critMultiplier":null}` |
| `$.groups[23]` | true / false | 1 | 1 | 17578 | null | null | OPEN engine-gap; engine-direct-row-count=0 | `{"crit":true,"stunned":false,"stunMultiplier":null,"effectiveDefense":800.88,"defMultiplier":0.4978431,"damageBonusMultiplier":1.74,"damageTakenMultiplier":1,"resistanceMultiplier":1.38,"finalMultiplier":1,"critMultiplier":2.308}` |
| `$.groups[24]` | true / false | 1 | 1 | 16132 | null | null | OPEN engine-gap; engine-direct-row-count=0 | `{"crit":true,"stunned":false,"stunMultiplier":null,"effectiveDefense":943.8,"defMultiplier":0.45689952,"damageBonusMultiplier":1.74,"damageTakenMultiplier":1,"resistanceMultiplier":1.38,"finalMultiplier":1,"critMultiplier":2.308}` |
| `$.groups[25]` | false / true | 1 | 1 | 14717 | null | null | OPEN engine-gap; engine-direct-row-count=0 | `{"crit":false,"stunned":true,"stunMultiplier":2.5800002,"effectiveDefense":943.8,"defMultiplier":0.45689952,"damageBonusMultiplier":1.42,"damageTakenMultiplier":1,"resistanceMultiplier":1.38,"finalMultiplier":1,"critMultiplier":null}` |
| `$.groups[26]` | true / false | 1 | 1 | 6070 | null | null | OPEN engine-gap; engine-direct-row-count=0 | `{"crit":true,"stunned":false,"stunMultiplier":null,"effectiveDefense":943.8,"defMultiplier":0.45689952,"damageBonusMultiplier":1.22,"damageTakenMultiplier":1,"resistanceMultiplier":1.06,"finalMultiplier":1,"critMultiplier":2.308}` |

### 耀嘉音(1311) / 1311013

| JSON 组 | crit / stun | n | rowCalls | 实侧/rowCall | 虚侧/rowCall | ratio | 状态 / gap | 完整 stateKey |
|---|---|---:|---:|---:|---:|---:|---|---|
| `$.groups[27]` | true / false | 2 | 0.5 | 626396 | 626805.2971097623 | 1.0006534159058524 | ok | `{"crit":true,"stunned":false,"stunMultiplier":null,"effectiveDefense":800.88,"defMultiplier":0.4978431,"damageBonusMultiplier":1.74,"damageTakenMultiplier":1,"resistanceMultiplier":1.38,"finalMultiplier":1,"critMultiplier":2.308}` |
| `$.groups[28]` | false / false | 2 | 0.5 | 271404 | 271579.4181584759 | 1.0006463359363749 | ok | `{"crit":false,"stunned":false,"stunMultiplier":null,"effectiveDefense":800.88,"defMultiplier":0.4978431,"damageBonusMultiplier":1.74,"damageTakenMultiplier":1,"resistanceMultiplier":1.38,"finalMultiplier":1,"critMultiplier":null}` |

## 6. 每个 OPEN 的 kind / missing / reason / raw 列计数

24 组 OPEN 均为 `engine-gap`，对应 `engine-direct-row-count=0`：实侧命中存在，但引擎自动循环没有对应直伤行或结果；不能借用其它 moveId、融合候选或队总伤。逐组 `real.n` 等于组 n，`engine.rowCount=0`、`engine.resultCount=0`。raw scope 均为该组 agentId+moveId+完整 stateKey；完整 scope 与状态键见工具 JSON。

| JSON 组 | agent/move | kind | missing | reason | raw 列名 + nonempty/total |
|---|---|---|---|---|---|
| `$.groups[3]` | 1251/1251016 | engine-gap | engine.damagePoolRows.direct[agentId/moveId]<br>engine.bridge.result | 实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害 | skill_id=6/6<br>damage_owner_id=6/6<br>attacker=6/6 |
| `$.groups[4]` | 1251/1251016 | engine-gap | engine.damagePoolRows.direct[agentId/moveId]<br>engine.bridge.result | 实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害 | skill_id=6/6<br>damage_owner_id=6/6<br>attacker=6/6 |
| `$.groups[5]` | 1251/1251016 | engine-gap | engine.damagePoolRows.direct[agentId/moveId]<br>engine.bridge.result | 实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害 | skill_id=6/6<br>damage_owner_id=6/6<br>attacker=6/6 |
| `$.groups[6]` | 1251/1251016 | engine-gap | engine.damagePoolRows.direct[agentId/moveId]<br>engine.bridge.result | 实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害 | skill_id=3/3<br>damage_owner_id=3/3<br>attacker=3/3 |
| `$.groups[7]` | 1251/1251016 | engine-gap | engine.damagePoolRows.direct[agentId/moveId]<br>engine.bridge.result | 实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害 | skill_id=2/2<br>damage_owner_id=2/2<br>attacker=2/2 |
| `$.groups[8]` | 1251/1251016 | engine-gap | engine.damagePoolRows.direct[agentId/moveId]<br>engine.bridge.result | 实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害 | skill_id=2/2<br>damage_owner_id=2/2<br>attacker=2/2 |
| `$.groups[9]` | 1251/1251016 | engine-gap | engine.damagePoolRows.direct[agentId/moveId]<br>engine.bridge.result | 实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害 | skill_id=3/3<br>damage_owner_id=3/3<br>attacker=3/3 |
| `$.groups[10]` | 1251/1251016 | engine-gap | engine.damagePoolRows.direct[agentId/moveId]<br>engine.bridge.result | 实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害 | skill_id=2/2<br>damage_owner_id=2/2<br>attacker=2/2 |
| `$.groups[11]` | 1251/1251016 | engine-gap | engine.damagePoolRows.direct[agentId/moveId]<br>engine.bridge.result | 实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害 | skill_id=1/1<br>damage_owner_id=1/1<br>attacker=1/1 |
| `$.groups[12]` | 1251/1251016 | engine-gap | engine.damagePoolRows.direct[agentId/moveId]<br>engine.bridge.result | 实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害 | skill_id=1/1<br>damage_owner_id=1/1<br>attacker=1/1 |
| `$.groups[13]` | 1251/1251016 | engine-gap | engine.damagePoolRows.direct[agentId/moveId]<br>engine.bridge.result | 实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害 | skill_id=1/1<br>damage_owner_id=1/1<br>attacker=1/1 |
| `$.groups[14]` | 1251/1251016 | engine-gap | engine.damagePoolRows.direct[agentId/moveId]<br>engine.bridge.result | 实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害 | skill_id=1/1<br>damage_owner_id=1/1<br>attacker=1/1 |
| `$.groups[15]` | 1251/1251016 | engine-gap | engine.damagePoolRows.direct[agentId/moveId]<br>engine.bridge.result | 实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害 | skill_id=1/1<br>damage_owner_id=1/1<br>attacker=1/1 |
| `$.groups[16]` | 1251/1251016 | engine-gap | engine.damagePoolRows.direct[agentId/moveId]<br>engine.bridge.result | 实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害 | skill_id=1/1<br>damage_owner_id=1/1<br>attacker=1/1 |
| `$.groups[17]` | 1251/1251020 | engine-gap | engine.damagePoolRows.direct[agentId/moveId]<br>engine.bridge.result | 实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害 | skill_id=5/5<br>damage_owner_id=5/5<br>attacker=5/5 |
| `$.groups[18]` | 1251/1251020 | engine-gap | engine.damagePoolRows.direct[agentId/moveId]<br>engine.bridge.result | 实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害 | skill_id=1/1<br>damage_owner_id=1/1<br>attacker=1/1 |
| `$.groups[19]` | 1311/1311005 | engine-gap | engine.damagePoolRows.direct[agentId/moveId]<br>engine.bridge.result | 实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害 | skill_id=1/1<br>damage_owner_id=1/1<br>attacker=1/1 |
| `$.groups[20]` | 1311/1311005 | engine-gap | engine.damagePoolRows.direct[agentId/moveId]<br>engine.bridge.result | 实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害 | skill_id=1/1<br>damage_owner_id=1/1<br>attacker=1/1 |
| `$.groups[21]` | 1311/1311006 | engine-gap | engine.damagePoolRows.direct[agentId/moveId]<br>engine.bridge.result | 实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害 | skill_id=1/1<br>damage_owner_id=1/1<br>attacker=1/1 |
| `$.groups[22]` | 1311/1311006 | engine-gap | engine.damagePoolRows.direct[agentId/moveId]<br>engine.bridge.result | 实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害 | skill_id=1/1<br>damage_owner_id=1/1<br>attacker=1/1 |
| `$.groups[23]` | 1311/1311006 | engine-gap | engine.damagePoolRows.direct[agentId/moveId]<br>engine.bridge.result | 实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害 | skill_id=1/1<br>damage_owner_id=1/1<br>attacker=1/1 |
| `$.groups[24]` | 1311/1311006 | engine-gap | engine.damagePoolRows.direct[agentId/moveId]<br>engine.bridge.result | 实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害 | skill_id=1/1<br>damage_owner_id=1/1<br>attacker=1/1 |
| `$.groups[25]` | 1311/1311006 | engine-gap | engine.damagePoolRows.direct[agentId/moveId]<br>engine.bridge.result | 实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害 | skill_id=1/1<br>damage_owner_id=1/1<br>attacker=1/1 |
| `$.groups[26]` | 1311/1311006 | engine-gap | engine.damagePoolRows.direct[agentId/moveId]<br>engine.bridge.result | 实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害 | skill_id=1/1<br>damage_owner_id=1/1<br>attacker=1/1 |

## 7. 全场 raw 列扫描与拒绝混入

全场 `N=1488`。这些计数只描述 raw 列是否 nonempty，不把不适用状态补成 0；入选 OPEN 的逐组计数以 §6 为准。

| raw 列 | nonempty/N | raw 列 | nonempty/N |
|---|---:|---|---:|
| damage_owner_id | 1487/1488 | attacker | 1488/1488 |
| skill_id | 1270/1488 | damage / hit_split | 1488/1488；1488/1488 |
| crit / crit_raw | 1488/1488；1488/1488 | during_stun | 1488/1488 |
| stun_multiplier | 514/1488（失衡行适用） | crit_multiplier | 1470/1488（暴击行适用） |
| effective_def / def_multiplier | 1488/1488；1488/1488 | dmg_bonus_multiplier | 1488/1488 |
| dmg_taken_multiplier / res_multiplier / final_multiplier | 1488/1488；1488/1488；1488/1488 | windswept_taken_multiplier | 613/1488 |
| atk | 1488/1488 | crit_rate_pct | 1487/1488 |
| added_damage | 62/1488 | hit_modifier_sources | 0/1488 |

工具拒绝表原样保留如下；特殊乘区与未审融合不混入普通直伤组。

| moveId | 原因 | 行数 |
|---|---|---:|
| 1251001 | unreviewed-fusion-candidate | 3 |
| 1311008 | unreviewed-fusion-candidate | 74 |
| 1251008 | unreviewed-fusion-candidate | 150 |
| unknown | null-skill_id | 212 |
| 1251009 | unreviewed-fusion-candidate | 50 |
| 1251022 | unreviewed-fusion-candidate | 16 |
| 1251004 | unreviewed-fusion-candidate | 190 |
| 1251003 | unreviewed-fusion-candidate | 3 |
| 112303 | unmatched-attacker-member | 1 |
| 1251021 | unreviewed-fusion-candidate | 32 |
| 1251006 | unreviewed-fusion-candidate | 27 |
| 1311006 | unsupported-direct-multiplier:windswept_taken_multiplier | 3 |
| 1251011 | unreviewed-fusion-candidate | 12 |
| 1311013 | unsupported-direct-multiplier:windswept_taken_multiplier | 4 |
| 1311005 | unsupported-direct-multiplier:windswept_taken_multiplier | 1 |
| 1251015 | unsupported-direct-multiplier:windswept_taken_multiplier | 22 |
| 1251016 | unsupported-direct-multiplier:windswept_taken_multiplier | 30 |
| anomaly | null-or-zero-hit_split | 12 |
| 1251005 | unreviewed-fusion-candidate | 2 |

`unknown / null-skill_id / 212` 与 owner-null 的 `112303 / unmatched-attacker-member / 1` 均未按名字或 skill 前缀强行归属。

## 8. 未做项 / 边界

- 未修改任何生产源码、脚本、既有测试、coverage 或其它报告；只写本报告与指定 `.zc/reconcile` JSON/Markdown。未 commit/push。
- 未修复 24 组 direct row 执行通道；未猜融合、未命名未知 buff、未反拟合公式。OPEN 未闭合不写成失败或已通过伤害验证。
- 未把 build/save 晋升为当局同配装；有限 ratio 也只是 unproven 诊断单发。未把自动资源循环当成真实 cast 轴，未重放逐实例资源/失衡轴。
- 未传 `--check`，未套 B38 普罗米娅专门阈值；未跑全量 verify/check:full，未起长重测试。
- zc-report 元数据只声明本报告交付完成，不表示引擎生产接入、配装 provenance 或 OPEN 已闭合。
