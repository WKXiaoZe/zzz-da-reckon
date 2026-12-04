STATUS: done
<!-- zc-report
{
  "version": 1,
  "task": "single-hit-1361",
  "mode": "production",
  "status": "production_ready",
  "files": [
    "docs/replay-reports/single-hit-1361.md"
  ],
  "stopGates": []
}
-->

# 扳机(1361) · 2026-12-03/Battle 40 unproven 诊断单发

## 1. 结论与范围

- 只选扳机(1361)；样本为 `2026-12-03/Battle 40`。自动 Top 3 为 `1361010 / 1361019 / 1361021`，招式覆盖 **3/3**；共 **15 个同状态组**，按工具 `status` 闭合 **1**、OPEN **14**。OPEN 分解为 `state-mismatch=4`、`engine-gap=10`。
- ratio 分布：仅 `$.groups[3]`（1361010，crit=false / stun=false）有有限值 **1.0835770083306444**；其余 **14 组 ratio=null**。没有 n 加权平均 ratio，也没有把队总伤或别的 moveId 借来补缺。这里的“闭合 1”只表示工具给出同态有限比值，**不表示数值接近 1、公式已验证或同配装已证实**。
- `--check-open` 实测 **PASS(14)**、`failures=[]`、exit `0`；14 组 OPEN 全部保留，未删项、未改脚本求绿。首次命令已成功，因此没有再跑不带 `--check-open` 的覆盖性单发。
- **buildAlignment=unproven**；工具 `engine.buildAlignment=unspecified` 原样保留。**enemy.defenseState=derived，不是 observed**；时钟仅 `countdown-inferred`。故本报告统一称 **unproven 诊断单发**，不标同配装，不把有限 ratio 晋升为机制定律。
- 实侧、虚侧、ratio、OPEN kind/missing/reason 与 nonempty/total 均直接取工具 JSON；另用只读内联断言回查 raw。未手算拟合公式，未调用私有求解器，未修改生产代码。

## 2. 命令与可复现产物

```bash
node scripts/single-hit-reconcile.mjs --battle "2026-12-03/Battle 40" --agents 1361 --top 3 --check-open --json .zc/reconcile/1361-b40.single-hit.json --markdown .zc/reconcile/1361-b40.single-hit.md
```

退出码 `0`；未传 `--check`，未套 B38 专用阈值。产物：[JSON](../../.zc/reconcile/1361-b40.single-hit.json)、[Markdown](../../.zc/reconcile/1361-b40.single-hit.md)。JSON `format=single-hit-reconcile/1`，`generatedAt=2026-12-04T14:23:15.420Z`。

raw 路径：`/mnt/f/3.2/Combat Logs/2026-12-03/Battle 40/combat-log.json`。

## 3. identity / build / enemy / clock provenance

| 项 | 证据与边界 |
|---|---|
| identityGate | `candidates=620`；`hitCount=1699`；`ownerIdPresent=1699`；`legacyOwnerNull=0`；`attackerMemberResolved=0`；身份拒绝 `[]`。 |
| 入选组身份 | 15/15 组均为 `identityBasis=observed:damage_owner_id`；skill_id 前缀不定主。 |
| 队伍顺序 | raw `teamOrder` 为 Severian / Trigger / Astra Yao，经 build.member 精确映射为 **1631 / 1361 / 1311**，1361 在 slot 1。raw build 表自身 3 行顺序为 Astra Yao(1311) / Trigger(1361) / Severian(1631)；两种顺序不混写。 |
| build/save | `buildSource.kind=save`；sha256=`3be76f70da19b14dbb8dcfb503dc33cd8aa0ead6f478b0e628c402dda9e7f0e2`；`alignment.status=unproven`、`consistentWithBattle=false`、reason=`no identical save snapshots bracketing the battle`。`buildRowCount=3` 只表示整队夹具三行可用。 |
| 工具 build 标签 | JSON `engine.buildAlignment=unspecified`；raw `capability.entries.build.state=derived`，reason 明示 save 未证明与当局 loadout 相同。技能标签的 observed/derived 不抵消 save 未证。 |
| 技能输入 | 1361 `cinemaLevel=6`、`cinemaBonus=4`；build.skills=`12;12;12;12;12;7;12`，本次 damage rows `damageCoef=1`。资源/失衡轴仍标 `unproven:resource-and-daze-axis-not-rescaled`。 |
| 虚侧通道 | `setupHarness/store→useResourceCalc；damagePoolContextWithPanels→buildDamagePoolRows（同引擎）`；自动循环不是实际 cast 轴重放。 |
| enemy 防御缺口 | raw `$.enemy.defense=943.8`；**`defenseState=derived`**；`defenseSource=largest hits.effective_def taken here: PEN and defense reduction only lower it, so this is an upper bound`。`capability.entries[enemy.defense].state=derived`。虽然 `hits.def` 为 observed 且 effective_def 全场 1699/1699 非空，也不能把敌人基础防御改写为 observed。 |
| enemy 反事实边界 | 仅 `$.groups[4]` 有诊断 `enemyCounterfactual`：raw effective_def=943.8，克隆上下文注入 enemyDefense=1588 后重算得 engine effective_def=943.8 / def_multiplier=0.457 / res_multiplier=1.18；该组仍因 crit_multiplier 不同态而 OPEN，注入值不是敌人真实防御证明。 |
| clock | raw `$.clock=countdown-inferred`，可作为非 wall 推断时钟使用；不据此宣称逐实例资源/失衡轴已重放。 |

## 4. 三招全部候选组与 ratio 分布

`—` 对应 JSON `null`，不是 0。实侧口径为同状态 `Σdamage/Σhit_split`；n 是命中行数，rowCalls 是 hit_split 之和。完整 stateKey 逐组原样列出。

| JSON 组 | moveId | crit / stun | n | rowCalls | 实侧 Σdamage/Σhit_split | 虚侧/rowCall | ratio | 完整 stateKey；状态 / 缺口 |
|---|---|---|---:|---:|---:|---:|---:|---|
| `$.groups[0]` | 1361010 | true / false | 11 | 1.52 | 362564.4736842105 | — | — | `{"crit":true,"stunned":false,"stunMultiplier":null,"effectiveDefense":562.68,"defMultiplier":0.5852522,"damageBonusMultiplier":1.98,"damageTakenMultiplier":1,"resistanceMultiplier":1.18,"finalMultiplier":1,"critMultiplier":3.022}`<br>systematic-open；state-mismatch:crit_multiplier；缺逐组 def/res 反事实 seam 时不猜 |
| `$.groups[1]` | 1361010 | true / false | 7 | 1 | 347914 | — | — | `{"crit":true,"stunned":false,"stunMultiplier":null,"effectiveDefense":562.68,"defMultiplier":0.5852522,"damageBonusMultiplier":1.9000001,"damageTakenMultiplier":1,"resistanceMultiplier":1.18,"finalMultiplier":1,"critMultiplier":3.022}`<br>systematic-open；state-mismatch:crit_multiplier；缺逐组 def/res 反事实 seam 时不猜 |
| `$.groups[2]` | 1361010 | true / false | 7 | 1 | 318619 | — | — | `{"crit":true,"stunned":false,"stunMultiplier":null,"effectiveDefense":562.68,"defMultiplier":0.5852522,"damageBonusMultiplier":1.74,"damageTakenMultiplier":1,"resistanceMultiplier":1.18,"finalMultiplier":1,"critMultiplier":3.022}`<br>systematic-open；state-mismatch:crit_multiplier；缺逐组 def/res 反事实 seam 时不猜 |
| `$.groups[3]` | 1361010 | false / false | 2 | 0.32 | 119975 | 130002.15157446906 | 1.0835770083306444 | `{"crit":false,"stunned":false,"stunMultiplier":null,"effectiveDefense":562.68,"defMultiplier":0.5852522,"damageBonusMultiplier":1.98,"damageTakenMultiplier":1,"resistanceMultiplier":1.18,"finalMultiplier":1,"critMultiplier":null}`<br>ok |
| `$.groups[4]` | 1361010 | true / false | 1 | 0.16 | 182612.5 | — | — | `{"crit":true,"stunned":false,"stunMultiplier":null,"effectiveDefense":943.8,"defMultiplier":0.45689952,"damageBonusMultiplier":1.98,"damageTakenMultiplier":1,"resistanceMultiplier":1.18,"finalMultiplier":1,"critMultiplier":3.022}`<br>systematic-open；state-mismatch:crit_multiplier；逐组 enemy 反事实已重算；剩余字段不同态，不猜 |
| `$.groups[5]` | 1361019 | true / false | 36 | 4.000000000000003 | 168634.49999999988 | — | — | `{"crit":true,"stunned":false,"stunMultiplier":null,"effectiveDefense":562.68,"defMultiplier":0.5852522,"damageBonusMultiplier":1.74,"damageTakenMultiplier":1,"resistanceMultiplier":1.18,"finalMultiplier":1,"critMultiplier":3.022}`<br>systematic-open；engine-direct-row-count=0 |
| `$.groups[6]` | 1361019 | true / false | 18 | 2.000000000000001 | 237508.99999999988 | — | — | `{"crit":true,"stunned":false,"stunMultiplier":null,"effectiveDefense":562.68,"defMultiplier":0.5852522,"damageBonusMultiplier":1.9000001,"damageTakenMultiplier":1,"resistanceMultiplier":1.18,"finalMultiplier":1,"critMultiplier":3.022}`<br>systematic-open；engine-direct-row-count=0 |
| `$.groups[7]` | 1361019 | false / false | 1 | 0.12 | 71975 | — | — | `{"crit":false,"stunned":false,"stunMultiplier":null,"effectiveDefense":562.68,"defMultiplier":0.5852522,"damageBonusMultiplier":1.74,"damageTakenMultiplier":1,"resistanceMultiplier":1.18,"finalMultiplier":1,"critMultiplier":null}`<br>systematic-open；engine-direct-row-count=0 |
| `$.groups[8]` | 1361021 | true / false | 33 | 10.99 | 27533.030027297544 | — | — | `{"crit":true,"stunned":false,"stunMultiplier":null,"effectiveDefense":562.68,"defMultiplier":0.5852522,"damageBonusMultiplier":1.98,"damageTakenMultiplier":1,"resistanceMultiplier":1.18,"finalMultiplier":1,"critMultiplier":3.022}`<br>systematic-open；engine-direct-row-count=0 |
| `$.groups[9]` | 1361021 | true / false | 34 | 11.33 | 24196.999117387466 | — | — | `{"crit":true,"stunned":false,"stunMultiplier":null,"effectiveDefense":562.68,"defMultiplier":0.5852522,"damageBonusMultiplier":1.74,"damageTakenMultiplier":1,"resistanceMultiplier":1.18,"finalMultiplier":1,"critMultiplier":3.022}`<br>systematic-open；engine-direct-row-count=0 |
| `$.groups[10]` | 1361021 | true / false | 18 | 6 | 26421 | — | — | `{"crit":true,"stunned":false,"stunMultiplier":null,"effectiveDefense":562.68,"defMultiplier":0.5852522,"damageBonusMultiplier":1.9000001,"damageTakenMultiplier":1,"resistanceMultiplier":1.18,"finalMultiplier":1,"critMultiplier":3.022}`<br>systematic-open；engine-direct-row-count=0 |
| `$.groups[11]` | 1361021 | true / true | 11 | 3.67 | 36414.9863760218 | — | — | `{"crit":true,"stunned":true,"stunMultiplier":2.05,"effectiveDefense":562.68,"defMultiplier":0.5852522,"damageBonusMultiplier":1.98,"damageTakenMultiplier":1,"resistanceMultiplier":1.18,"finalMultiplier":1,"critMultiplier":3.022}`<br>systematic-open；engine-direct-row-count=0 |
| `$.groups[12]` | 1361021 | false / false | 3 | 1 | 8493 | — | — | `{"crit":false,"stunned":false,"stunMultiplier":null,"effectiveDefense":562.68,"defMultiplier":0.5852522,"damageBonusMultiplier":1.98,"damageTakenMultiplier":1,"resistanceMultiplier":1.18,"finalMultiplier":1,"critMultiplier":null}`<br>systematic-open；engine-direct-row-count=0 |
| `$.groups[13]` | 1361021 | false / false | 3 | 0.99 | 8009.090909090909 | — | — | `{"crit":false,"stunned":false,"stunMultiplier":null,"effectiveDefense":562.68,"defMultiplier":0.5852522,"damageBonusMultiplier":1.74,"damageTakenMultiplier":1,"resistanceMultiplier":1.18,"finalMultiplier":1,"critMultiplier":null}`<br>systematic-open；engine-direct-row-count=0 |
| `$.groups[14]` | 1361021 | false / true | 1 | 0.33 | 12051.51515151515 | — | — | `{"crit":false,"stunned":true,"stunMultiplier":2.05,"effectiveDefense":562.68,"defMultiplier":0.5852522,"damageBonusMultiplier":1.98,"damageTakenMultiplier":1,"resistanceMultiplier":1.18,"finalMultiplier":1,"critMultiplier":null}`<br>systematic-open；engine-direct-row-count=0 |

| moveId | 组数 | 闭合（有限 ratio） | OPEN（ratio=null） | 有限 ratio 原值 |
|---|---:|---:|---:|---|
| 1361010 | 5 | 1 | 4 | 1.0835770083306444 |
| 1361019 | 3 | 0 | 3 | — |
| 1361021 | 7 | 0 | 7 | — |
| **合计** | **15** | **1** | **14** | **1.0835770083306444（仅 1 个）** |

## 5. 每个 OPEN 的 kind / missing / reason 与 raw 证据

下列 raw 行号按 `$.hits.columns` 与字典解码，从 0 开始。raw 行仅作定位；nonempty/total 以工具 JSON 为准，并经只读断言逐列回查。

### `$.groups[0]` · 1361010 · crit=true / stun=false

- kind=`state-mismatch`；missing=`engine.sameState.crit_multiplier`。
- reason=实战与引擎在这些字段上不同态，不能用队总或拟合系数猜同态：crit_multiplier。
- gap=`state-mismatch:crit_multiplier；缺逐组 def/res 反事实 seam 时不猜`；real.n=11、real.rowCalls=1.52；engine.rowCount=1、engine.resultCount=1、engineRowId=direct-1-1361010。
- 不同态读数：raw stateKey.critMultiplier=3.022，engineState.critMultiplier=2.722；只记录缺口，不反拟合。
- raw 行：`$.hits.rows[814,815,817,818,825,826,1629,1631,1636,1637,1640]`；n=11。
- raw nonempty/total：`crit_multiplier=11/11`。

### `$.groups[1]` · 1361010 · crit=true / stun=false

- kind=`state-mismatch`；missing=`engine.sameState.crit_multiplier`。
- reason=实战与引擎在这些字段上不同态，不能用队总或拟合系数猜同态：crit_multiplier。
- gap=`state-mismatch:crit_multiplier；缺逐组 def/res 反事实 seam 时不猜`；real.n=7、real.rowCalls=1；engine.rowCount=1、engine.resultCount=1、engineRowId=direct-1-1361010。
- 不同态读数：raw stateKey.critMultiplier=3.022，engineState.critMultiplier=2.722；只记录缺口，不反拟合。
- raw 行：`$.hits.rows[522,525,528,531,534,535,537]`；n=7。
- raw nonempty/total：`crit_multiplier=7/7`。

### `$.groups[2]` · 1361010 · crit=true / stun=false

- kind=`state-mismatch`；missing=`engine.sameState.crit_multiplier`。
- reason=实战与引擎在这些字段上不同态，不能用队总或拟合系数猜同态：crit_multiplier。
- gap=`state-mismatch:crit_multiplier；缺逐组 def/res 反事实 seam 时不猜`；real.n=7、real.rowCalls=1；engine.rowCount=1、engine.resultCount=1、engineRowId=direct-1-1361010。
- 不同态读数：raw stateKey.critMultiplier=3.022，engineState.critMultiplier=2.722；只记录缺口，不反拟合。
- raw 行：`$.hits.rows[1217,1219,1223,1225,1230,1231,1233]`；n=7。
- raw nonempty/total：`crit_multiplier=7/7`。

### `$.groups[4]` · 1361010 · crit=true / stun=false

- kind=`state-mismatch`；missing=`engine.sameState.crit_multiplier`。
- reason=实战与引擎在这些字段上不同态，不能用队总或拟合系数猜同态：crit_multiplier。
- gap=`state-mismatch:crit_multiplier；逐组 enemy 反事实已重算；剩余字段不同态，不猜`；real.n=1、real.rowCalls=0.16；engine.rowCount=1、engine.resultCount=1、engineRowId=direct-1-1361010。
- 不同态读数：raw stateKey.critMultiplier=3.022，engineState.critMultiplier=2.722；只记录缺口，不反拟合。
- enemyCounterfactual=`{"raw":{"effective_def":943.8,"def_multiplier":0.45689952,"res_multiplier":1.18},"defense":{"baseEnemyDefense":952.8,"flatDefense":9,"baseEffectiveDefense":562.68,"enemyDefense":1588},"resistance":null,"engine":{"effective_def":943.8,"def_multiplier":0.457,"res_multiplier":1.18}}`；derived 反事实已重算，但剩余 OPEN 不消隐。
- raw 行：`$.hits.rows[1642]`；n=1。
- raw nonempty/total：`crit_multiplier=1/1`。

### `$.groups[5]` · 1361019 · crit=true / stun=false

- kind=`engine-gap`；missing=`engine.damagePoolRows.direct[agentId/moveId], engine.bridge.result`。
- reason=实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害。
- gap=`engine-direct-row-count=0`；real.n=36、real.rowCalls=4.000000000000003；engine.rowCount=0、engine.resultCount=0、engineRowId=—。
- raw 行：`$.hits.rows[78,80,82,83,84,88,90,92,93,146,193,194,195,196,198,201,202,203,204,1202,1203,1204,1205,1207,1211,1212,1213,1214,1288,1289,1291,1292,1293,1298,1299,1300]`；n=36。
- raw nonempty/total：`skill_id=36/36`；`damage_owner_id=36/36`；`attacker=36/36`。

### `$.groups[6]` · 1361019 · crit=true / stun=false

- kind=`engine-gap`；missing=`engine.damagePoolRows.direct[agentId/moveId], engine.bridge.result`。
- reason=实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害。
- gap=`engine-direct-row-count=0`；real.n=18、real.rowCalls=2.000000000000001；engine.rowCount=0、engine.resultCount=0、engineRowId=—。
- raw 行：`$.hits.rows[508,509,510,511,513,516,517,518,519,1616,1617,1618,1619,1621,1624,1625,1626,1627]`；n=18。
- raw nonempty/total：`skill_id=18/18`；`damage_owner_id=18/18`；`attacker=18/18`。

### `$.groups[7]` · 1361019 · crit=false / stun=false

- kind=`engine-gap`；missing=`engine.damagePoolRows.direct[agentId/moveId], engine.bridge.result`。
- reason=实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害。
- gap=`engine-direct-row-count=0`；real.n=1、real.rowCalls=0.12；engine.rowCount=0、engine.resultCount=0、engineRowId=—。
- raw 行：`$.hits.rows[1296]`；n=1。
- raw nonempty/total：`skill_id=1/1`；`damage_owner_id=1/1`；`attacker=1/1`。

### `$.groups[8]` · 1361021 · crit=true / stun=false

- kind=`engine-gap`；missing=`engine.damagePoolRows.direct[agentId/moveId], engine.bridge.result`。
- reason=实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害。
- gap=`engine-direct-row-count=0`；real.n=33、real.rowCalls=10.99；engine.rowCount=0、engine.resultCount=0、engineRowId=—。
- raw 行：`$.hits.rows[832,835,837,840,844,845,851,882,884,885,886,887,896,898,901,1652,1655,1658,1660,1662,1665,1670,1672,1676,1677,1678,1680,1685,1686,1687,1689,1691,1694]`；n=33。
- raw nonempty/total：`skill_id=33/33`；`damage_owner_id=33/33`；`attacker=33/33`。

### `$.groups[9]` · 1361021 · crit=true / stun=false

- kind=`engine-gap`；missing=`engine.damagePoolRows.direct[agentId/moveId], engine.bridge.result`。
- reason=实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害。
- gap=`engine-direct-row-count=0`；real.n=34、real.rowCalls=11.33；engine.rowCount=0、engine.resultCount=0、engineRowId=—。
- raw 行：`$.hits.rows[611,612,613,617,621,623,632,635,636,639,1245,1249,1251,1252,1253,1255,1259,1261,1262,1264,1267,1270,1273,1277,1278,1282,1284,1286,1303,1306,1307,1309,1316,1696]`；n=34。
- raw nonempty/total：`skill_id=34/34`；`damage_owner_id=34/34`；`attacker=34/34`。

### `$.groups[10]` · 1361021 · crit=true / stun=false

- kind=`engine-gap`；missing=`engine.damagePoolRows.direct[agentId/moveId], engine.bridge.result`。
- reason=实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害。
- gap=`engine-direct-row-count=0`；real.n=18、real.rowCalls=6；engine.rowCount=0、engine.resultCount=0、engineRowId=—。
- raw 行：`$.hits.rows[547,551,553,556,558,560,1579,1581,1582,1586,1589,1591,1597,1600,1603,1604,1606,1608]`；n=18。
- raw nonempty/total：`skill_id=18/18`；`damage_owner_id=18/18`；`attacker=18/18`。

### `$.groups[11]` · 1361021 · crit=true / stun=true

- kind=`engine-gap`；missing=`engine.damagePoolRows.direct[agentId/moveId], engine.bridge.result`。
- reason=实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害。
- gap=`engine-direct-row-count=0`；real.n=11、real.rowCalls=3.67；engine.rowCount=0、engine.resultCount=0、engineRowId=—。
- raw 行：`$.hits.rows[648,649,651,652,653,656,660,663,666,669,672]`；n=11。
- raw nonempty/total：`skill_id=11/11`；`damage_owner_id=11/11`；`attacker=11/11`。

### `$.groups[12]` · 1361021 · crit=false / stun=false

- kind=`engine-gap`；missing=`engine.damagePoolRows.direct[agentId/moveId], engine.bridge.result`。
- reason=实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害。
- gap=`engine-direct-row-count=0`；real.n=3、real.rowCalls=1；engine.rowCount=0、engine.resultCount=0、engineRowId=—。
- raw 行：`$.hits.rows[849,889,895]`；n=3。
- raw nonempty/total：`skill_id=3/3`；`damage_owner_id=3/3`；`attacker=3/3`。

### `$.groups[13]` · 1361021 · crit=false / stun=false

- kind=`engine-gap`；missing=`engine.damagePoolRows.direct[agentId/moveId], engine.bridge.result`。
- reason=实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害。
- gap=`engine-direct-row-count=0`；real.n=3、real.rowCalls=0.99；engine.rowCount=0、engine.resultCount=0、engineRowId=—。
- raw 行：`$.hits.rows[629,1313,1698]`；n=3。
- raw nonempty/total：`skill_id=3/3`；`damage_owner_id=3/3`；`attacker=3/3`。

### `$.groups[14]` · 1361021 · crit=false / stun=true

- kind=`engine-gap`；missing=`engine.damagePoolRows.direct[agentId/moveId], engine.bridge.result`。
- reason=实侧命中存在，但对应引擎直伤行或结果缺失，不能借用其它 moveId 或队总伤害。
- gap=`engine-direct-row-count=0`；real.n=1、real.rowCalls=0.33；engine.rowCount=0、engine.resultCount=0、engineRowId=—。
- raw 行：`$.hits.rows[671]`；n=1。
- raw nonempty/total：`skill_id=1/1`；`damage_owner_id=1/1`；`attacker=1/1`。

### 全场 raw 列扫描（N=1699）

| raw 列 | nonempty/N | raw 列 | nonempty/N |
|---|---:|---|---:|
| damage_owner_id | 1699/1699 | skill_id | 1415/1699 |
| attacker | 1699/1699 | damage | 1699/1699 |
| hit_split | 1699/1699 | crit | 1699/1699 |
| crit_raw | 1699/1699 | during_stun | 1699/1699 |
| stun_multiplier | 565/1699 | effective_def | 1699/1699 |
| def_multiplier | 1699/1699 | dmg_bonus_multiplier | 1699/1699 |
| dmg_taken_multiplier | 1699/1699 | res_multiplier | 1699/1699 |
| final_multiplier | 1699/1699 | crit_multiplier | 1686/1699 |
| crit_rate_pct | 1699/1699 | atk | 1699/1699 |
| attacker_hp_pct | 0/1699 | hit_modifier_sources | 0/1699 |
| added_damage | 74/1699 |  |  |

`stun_multiplier` 仅失衡行适用；`crit_multiplier` 仅暴击行适用，4 个相关 OPEN 组均为 n/n。`attacker_hp_pct=0/1699`、`hit_modifier_sources=0/1699` 保持未采，不补数值 0。`added_damage=74/1699` 不自动晋升状态拆段；本次 JSON 无 segmentGate，也无 diagnosticRatio。

### 拒绝混入（工具原值）

| moveId | 原因 | 行数 |
|---|---|---:|
| 1361001 | unreviewed-fusion-candidate | 1 |
| 1361005 | unreviewed-fusion-candidate | 29 |
| unknown | null-skill_id | 26 |
| 1361020 | unreviewed-fusion-candidate | 64 |
| 1361012 | unsupported-direct-multiplier:windswept_taken_multiplier | 3 |
| 1361008 | unsupported-direct-multiplier:windswept_taken_multiplier | 48 |
| 1361010 | unsupported-direct-multiplier:windswept_taken_multiplier | 7 |
| 1361021 | unsupported-direct-multiplier:windswept_taken_multiplier | 70 |
| 1361009 | unsupported-direct-multiplier:windswept_taken_multiplier | 15 |
| 1361014 | unsupported-direct-multiplier:windswept_taken_multiplier | 10 |
| 1361022 | unreviewed-fusion-candidate | 15 |
| anomaly | null-or-zero-hit_split | 4 |
| 1361019 | unsupported-direct-multiplier:windswept_taken_multiplier | 16 |
| 1361015 | unsupported-direct-multiplier:windswept_taken_multiplier | 3 |

这些拒绝项未混入 Top 3 的实侧分母；尤其 `windswept_taken_multiplier` 与未审融合候选没有为了得到有限 ratio 而放宽。

## 6. 可复现验证输出

### CLI（首次且唯一一次单发）

```text
- OPEN 证据门：PASS(14)
| 1361019 | unsupported-direct-multiplier:windswept_taken_multiplier | 16 |
| 1361015 | unsupported-direct-multiplier:windswept_taken_multiplier | 3 |
exitCode=0
```

### Node 内联断言

命令：`node --input-type=module`（here-doc 内联；只读 JSON/raw，复用既有 `decodeTable/boolState`）。断言 team/build/enemy/clock provenance、3/3 moves、15 组、每组 raw n/Σdamage/Σhit_split、status=ok 的有限 ratio、所有 OPEN 的 ratio=null 与逐 raw 列 nonempty/total，并核对 OPEN 证据门。

```text
{"file":".zc/reconcile/1361-b40.single-hit.json","source":"2026-12-03/Battle 40","roles":["1361"],"moves":["1361/1361010","1361/1361019","1361/1361021"],"teamObservedOrder":["1631","1361","1311"],"buildRows":3,"buildAlignment":"unproven","toolEngineBuildAlignment":"unspecified","enemyDefenseState":"derived","clock":"countdown-inferred","groups":15,"closed":1,"open":14,"finiteRatios":[{"index":3,"ratio":1.0835770083306444}],"openKinds":{"state-mismatch":4,"engine-gap":10},"assertions":"PASS"}
exitCode=0
```

### 现有触达测试（未修改）

```text
$ npm run test:scope -- src/scripts/__tests__/singleHitReconcile.test.ts
✓ src/scripts/__tests__/singleHitReconcile.test.ts (13 tests | 1 skipped) 24ms
Test Files  1 passed (1)
Tests  12 passed | 1 skipped (13)
Duration  2.67s (transform 37.55s, setup 1.24s, import 1.22s, tests 24ms, environment 0ms)
exitCode=0
```

## 7. 未做项 / 下一步

- 未修改 `src/`、`scripts/`、既有测试、coverage 或其它报告；只写本报告与指定 `.zc/reconcile` JSON/Markdown。未跑全量 verify/check:full，未 commit/push。
- 未闭合 14 组 OPEN：1361010 的 4 组保留 crit_multiplier 不同态；1361019 的 3 组与 1361021 的 7 组保留 direct row/result 缺失。未借其它 moveId、队总伤或私有求解器补缺。
- 下一步技术诊断顺序：先查 1361019/1361021 的公开 `damagePoolRows` 执行通道，再查 1361010 暴伤同态 seam；任何改动另派工人，本工人不写生产代码。
- 证据升级仍需当局前后一致 save/build，以及独立 observed 敌人基础防御；countdown-inferred 与逐 hit effective_def 不能替代这两项。当前 1.0835770083306444 仅为 unproven 诊断读数。
