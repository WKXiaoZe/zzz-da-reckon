STATUS: done
# 柏妮思(1171) / 月城柳(1221) 逐 moveId 单发对账

## 结论

| 场次 | 目标角色 | 当前 raw 队伍 | 招式覆盖 | 总组数 | 闭合组 | OPEN 分类 |
|---|---|---|---:|---:|---:|---|
| B3 | 柏妮思(1171) | 1581/1171 | 3/3 | 15 | 2 | 13（per-instance-stunned=4；state-mismatch=4；engine-direct-row-count=0=5） |
| B12 | 月城柳(1221) | 1651/1221/1331 | 3/3 | 20 | 0 | 20（engine-direct-row-count=0=15；state-mismatch=5） |

两场均使用修复后的通用单发器并进入引擎桥；无 `identityGate=blocked`。闭合组与 OPEN 均直接读取工具 JSON；没有闭合 ratio 的 B12 也是有效结果。

## 命令、输出与 provenance

### B3 · 柏妮思(1171)

```bash
node scripts/single-hit-reconcile.mjs --battle "2026-11-30/Battle 3" --agents 1171 --top 3 --json .zc/reconcile/b3-1171.single-hit.json --markdown .zc/reconcile/b3-1171.single-hit.md
```

退出码 `0`；未传 `--check`。输出：[B3 JSON](../../.zc/reconcile/b3-1171.single-hit.json)、[B3 Markdown](../../.zc/reconcile/b3-1171.single-hit.md)。CLI 的 Markdown 渲染尾部：

```text
| 1651014 | unmatched-attacker-member | 21 |
| 1171010 | unreviewed-fusion-candidate | 12 |
| 1651012 | unmatched-attacker-member | 26 |
| 112304 | unmatched-attacker-member | 1 |
exitCode=0
```

- 选择招式：`1171/1171016`、`1171/1171017`、`1171/1171026`；roles 由 `groups[].agentId` 与 `skillPlans` 键共同核对，恰为 `1171`。
- identityGate：`candidates=799`、`hitCount=2069`、`ownerIdPresent=0`、`legacyOwnerNull=2069`、`attackerMemberResolved=1357`；全部入选组 `identityBasis=observed:attacker-member`，**没有 identityGate=blocked**。
- `buildAlignment=observed`；fixture 队伍为 `1581/1171`，`teamAvailable=true`、`buildRowCount=2`；raw `buildSource.alignment.status=bracketed-identical`。`slotEvidence=legacy-candidate:startingStats`：raw 无 teamOrder，槽位仅是 startingStats 的 legacy 候选，不冒充实测编队槽位。
- 防御 provenance：raw `$.enemy.defense=952.7999877929688`、`defenseState=observed`、`defenseSource=hits.def on the 2 hit(s) this enemy made: its own DEF panel`；逐组实战状态直接取 raw `hits.effective_def` / `hits.def_multiplier`，不是默认木桩值或手算反推。

### B12 · 月城柳(1221)

```bash
node scripts/single-hit-reconcile.mjs --battle "2026-11-24/Battle 12" --agents 1221 --top 3 --json .zc/reconcile/b12-1221.single-hit.json --markdown .zc/reconcile/b12-1221.single-hit.md
```

退出码 `0`；未传 `--check`。输出：[B12 JSON](../../.zc/reconcile/b12-1221.single-hit.json)、[B12 Markdown](../../.zc/reconcile/b12-1221.single-hit.md)。CLI 的 Markdown 渲染尾部：

```text
| 1221002 | unreviewed-fusion-candidate | 3 |
| 1221003 | unreviewed-fusion-candidate | 7 |
| 1221004 | unreviewed-fusion-candidate | 10 |
| 1221005 | unreviewed-fusion-candidate | 8 |
exitCode=0
```

- 选择招式：`1221/1221011`、`1221/1221016`、`1221/1221021`；roles 由 `groups[].agentId` 与 `skillPlans` 键共同核对，恰为 `1221`。
- identityGate：`candidates=306`、`hitCount=2213`、`ownerIdPresent=2209`、`legacyOwnerNull=4`、`attackerMemberResolved=0`；全部入选组 `identityBasis=observed:damage_owner_id`，**没有 identityGate=blocked**。
- `buildAlignment=observed`；fixture 队伍为 `1651/1221/1331`，`teamAvailable=true`、`buildRowCount=3`；raw `buildSource.alignment.status=bracketed-identical`。`slotEvidence=legacy-candidate:startingStats`：raw 无 teamOrder，槽位仅是 startingStats 的 legacy 候选，不冒充实测编队槽位。
- 防御 provenance：raw `$.enemy.defense=952.7999877929688`、`defenseState=observed`、`defenseSource=hits.def on the 4 hit(s) this enemy made: its own DEF panel`；逐组实战状态直接取 raw `hits.effective_def` / `hits.def_multiplier`，不是默认木桩值或手算反推。

## 闭合 ratio

### B3 闭合组

闭合仅指工具 `status=ok` 且存在 ratio；不代表套用 B38 阈值。

| JSON 路径 | move | crit / stun | n | 实战/rowCall | 引擎/rowCall | ratio |
|---|---|---|---:|---:|---:|---:|
| `$.groups[3]` | 1171017 | false / false | 39 | 233354.9867372902 | 179758.61059680293 | 0.7703225592482162 |
| `$.groups[8]` | 1171017 | true / false | 2 | 350030.4506699148 | 269637.9158952044 | 0.7703270254892137 |

### B12 闭合组

无闭合 ratio：20/20 组均为 `systematic-open`。这是有效结果，未手算或调公式。

### B3 每个 systematic-open 的缺口与 raw 证据

raw 文件：`/mnt/f/3.2/Combat Logs/2026-11-30/Battle 3/combat-log.json`。下列 `$.hits.rows[i]` 均按 `$.hits.columns` 解码；每行同时给出具体执行通道缺口与精确 raw 证据，不只贴 OPEN 标签。

| JSON 组 | move | crit / stun | 缺的具体字段 / 执行通道 | raw 证据（精确行 / JSON 路径） |
|---|---|---|---|---|
| `$.groups[0]` | 1171016 | false / true | `missing-seam:per-instance-stunned=true`：缺逐实例 `stunned=true` 执行块 / 反事实通道，聚合 `stunCoverage` 不能替代 | `raw $.hits.rows[630]`：`skill_id=1171016`、`time_s=54.527`、`during_stun=Yes`、`stun_multiplier=1.5`、`effective_def=533.568`、`def_multiplier=0.5980861` |
| `$.groups[1]` | 1171016 | true / true | `missing-seam:per-instance-stunned=true`：缺逐实例 `stunned=true` 执行块 / 反事实通道，聚合 `stunCoverage` 不能替代 | `raw $.hits.rows[1296]`：`skill_id=1171016`、`time_s=113.572`、`during_stun=Yes`、`stun_multiplier=1.5`、`effective_def=533.568`、`def_multiplier=0.5980861` |
| `$.groups[2]` | 1171017 | false / true | `missing-seam:per-instance-stunned=true`：缺逐实例 `stunned=true` 执行块 / 反事实通道，聚合 `stunCoverage` 不能替代 | `raw $.hits.rows[504]`：`skill_id=1171017`、`time_s=47.413`、`during_stun=Yes`、`stun_multiplier=1.5`、`effective_def=533.568`、`def_multiplier=0.5980861` |
| `$.groups[4]` | 1171017 | false / false | `state-mismatch:effective_def,def_multiplier；缺逐组 def/res 反事实 seam 时不猜`：缺逐组 `def/res` 反事实通道，不能把本组防御状态写回引擎重算；引擎 `$.groups[4].engineState` 为 `effectiveDefense=533.57`、`defMultiplier=0.598` | `raw $.hits.rows[1208]`：`skill_id=1171017`、`time_s=106.211`、`effective_def=571.68`、`def_multiplier=0.5813953`、`dmg_bonus_multiplier=2.0300002`、`res_multiplier=1` |
| `$.groups[5]` | 1171017 | false / false | `state-mismatch:effective_def,def_multiplier；缺逐组 def/res 反事实 seam 时不猜`：缺逐组 `def/res` 反事实通道，不能把本组防御状态写回引擎重算；引擎 `$.groups[5].engineState` 为 `effectiveDefense=533.57`、`defMultiplier=0.598` | `raw $.hits.rows[1171]`：`skill_id=1171017`、`time_s=104.753`、`effective_def=609.792`、`def_multiplier=0.5656109`、`dmg_bonus_multiplier=1.9950001`、`res_multiplier=1` |
| `$.groups[6]` | 1171017 | true / true | `missing-seam:per-instance-stunned=true`：缺逐实例 `stunned=true` 执行块 / 反事实通道，聚合 `stunCoverage` 不能替代 | `raw $.hits.rows[532]`：`skill_id=1171017`、`time_s=49.038`、`during_stun=Yes`、`stun_multiplier=1.5`、`effective_def=533.568`、`def_multiplier=0.5980861` |
| `$.groups[7]` | 1171017 | false / false | `state-mismatch:effective_def,def_multiplier；缺逐组 def/res 反事实 seam 时不猜`：缺逐组 `def/res` 反事实通道，不能把本组防御状态写回引擎重算；引擎 `$.groups[7].engineState` 为 `effectiveDefense=533.57`、`defMultiplier=0.598` | `raw $.hits.rows[1155]`：`skill_id=1171017`、`time_s=103.641`、`effective_def=647.904`、`def_multiplier=0.55066085`、`dmg_bonus_multiplier=1.96`、`res_multiplier=1` |
| `$.groups[9]` | 1171017 | true / false | `state-mismatch:effective_def,def_multiplier；缺逐组 def/res 反事实 seam 时不猜`：缺逐组 `def/res` 反事实通道，不能把本组防御状态写回引擎重算；引擎 `$.groups[9].engineState` 为 `effectiveDefense=533.57`、`defMultiplier=0.598` | `raw $.hits.rows[1175]`：`skill_id=1171017`、`time_s=104.954`、`effective_def=609.792`、`def_multiplier=0.5656109`、`dmg_bonus_multiplier=1.9950001`、`res_multiplier=1` |
| `$.groups[10]` | 1171026 | false / false | `engine-direct-row-count=0`：引擎 `damagePoolRows` 缺唯一直伤执行行 `direct-1-1171026`，因此没有该 move 的 `perDamage` 通道；不猜融合或未建模原因 | `raw $.hits.rows[252]`：`skill_id=1171026`、`time_s=23.575`、`damage=1160`、`hit_split=0.05`、`during_stun=No`、`effective_def=533.568`、`def_multiplier=0.5980861` |
| `$.groups[11]` | 1171026 | false / true | `engine-direct-row-count=0`：引擎 `damagePoolRows` 缺唯一直伤执行行 `direct-1-1171026`，因此没有该 move 的 `perDamage` 通道；不猜融合或未建模原因 | `raw $.hits.rows[1362]`：`skill_id=1171026`、`time_s=120.446`、`damage=1740`、`hit_split=0.05`、`during_stun=Yes`、`effective_def=533.568`、`def_multiplier=0.5980861` |
| `$.groups[12]` | 1171026 | false / false | `engine-direct-row-count=0`：引擎 `damagePoolRows` 缺唯一直伤执行行 `direct-1-1171026`，因此没有该 move 的 `perDamage` 通道；不猜融合或未建模原因 | `raw $.hits.rows[811]`：`skill_id=1171026`、`time_s=74.786`、`damage=3204`、`hit_split=0.15`、`during_stun=No`、`effective_def=647.904`、`def_multiplier=0.55066085` |
| `$.groups[13]` | 1171026 | true / false | `engine-direct-row-count=0`：引擎 `damagePoolRows` 缺唯一直伤执行行 `direct-1-1171026`，因此没有该 move 的 `perDamage` 通道；不猜融合或未建模原因 | `raw $.hits.rows[254]`：`skill_id=1171026`、`time_s=24.555`、`damage=10438`、`hit_split=0.3`、`during_stun=No`、`effective_def=533.568`、`def_multiplier=0.5980861` |
| `$.groups[14]` | 1171026 | false / false | `engine-direct-row-count=0`：引擎 `damagePoolRows` 缺唯一直伤执行行 `direct-1-1171026`，因此没有该 move 的 `perDamage` 通道；不猜融合或未建模原因 | `raw $.hits.rows[808]`：`skill_id=1171026`、`time_s=73.958`、`damage=1050`、`hit_split=0.05`、`during_stun=No`、`effective_def=647.904`、`def_multiplier=0.55066085` |

### B12 每个 systematic-open 的缺口与 raw 证据

raw 文件：`/mnt/f/3.2/Combat Logs/2026-11-24/Battle 12/combat-log.json`。下列 `$.hits.rows[i]` 均按 `$.hits.columns` 解码；每行同时给出具体执行通道缺口与精确 raw 证据，不只贴 OPEN 标签。

| JSON 组 | move | crit / stun | 缺的具体字段 / 执行通道 | raw 证据（精确行 / JSON 路径） |
|---|---|---|---|---|
| `$.groups[0]` | 1221011 | false / false | `engine-direct-row-count=0`：引擎 `damagePoolRows` 缺唯一直伤执行行 `direct-1-1221011`，因此没有该 move 的 `perDamage` 通道；不猜融合或未建模原因 | `raw $.hits.rows[450]`：`skill_id=1221011`、`time_s=38.939`、`damage=2027`、`hit_split=0.22727`、`during_stun=No`、`effective_def=458.4`、`def_multiplier=0.6339828` |
| `$.groups[1]` | 1221011 | false / true | `engine-direct-row-count=0`：引擎 `damagePoolRows` 缺唯一直伤执行行 `direct-1-1221011`，因此没有该 move 的 `perDamage` 通道；不猜融合或未建模原因 | `raw $.hits.rows[563]`：`skill_id=1221011`、`time_s=44.503`、`damage=2389`、`hit_split=0.22727`、`during_stun=Yes`、`effective_def=610.84796`、`def_multiplier=0.56518567` |
| `$.groups[2]` | 1221011 | true / false | `engine-direct-row-count=0`：引擎 `damagePoolRows` 缺唯一直伤执行行 `direct-1-1221011`，因此没有该 move 的 `perDamage` 通道；不猜融合或未建模原因 | `raw $.hits.rows[452]`：`skill_id=1221011`、`time_s=39.01`、`damage=5471`、`hit_split=0.40909`、`during_stun=No`、`effective_def=458.4`、`def_multiplier=0.6339828` |
| `$.groups[3]` | 1221011 | false / false | `engine-direct-row-count=0`：引擎 `damagePoolRows` 缺唯一直伤执行行 `direct-1-1221011`，因此没有该 move 的 `perDamage` 通道；不猜融合或未建模原因 | `raw $.hits.rows[1029]`：`skill_id=1221011`、`time_s=83.483`、`damage=1787`、`hit_split=0.22727`、`during_stun=No`、`effective_def=458.4`、`def_multiplier=0.6339828` |
| `$.groups[4]` | 1221011 | false / false | `engine-direct-row-count=0`：引擎 `damagePoolRows` 缺唯一直伤执行行 `direct-1-1221011`，因此没有该 move 的 `perDamage` 通道；不猜融合或未建模原因 | `raw $.hits.rows[781]`：`skill_id=1221011`、`time_s=62.105`、`damage=1593`、`hit_split=0.22727`、`during_stun=No`、`effective_def=610.84796`、`def_multiplier=0.56518567` |
| `$.groups[5]` | 1221011 | false / false | `engine-direct-row-count=0`：引擎 `damagePoolRows` 缺唯一直伤执行行 `direct-1-1221011`，因此没有该 move 的 `perDamage` 通道；不猜融合或未建模原因 | `raw $.hits.rows[1585]`：`skill_id=1221011`、`time_s=124.097`、`damage=2667`、`hit_split=0.36364`、`during_stun=No`、`effective_def=458.4`、`def_multiplier=0.6339828` |
| `$.groups[6]` | 1221011 | false / false | `engine-direct-row-count=0`：引擎 `damagePoolRows` 缺唯一直伤执行行 `direct-1-1221011`，因此没有该 move 的 `perDamage` 通道；不猜融合或未建模原因 | `raw $.hits.rows[216]`：`skill_id=1221011`、`time_s=18.128`、`damage=2377`、`hit_split=0.36364`、`during_stun=No`、`effective_def=610.84796`、`def_multiplier=0.56518567` |
| `$.groups[7]` | 1221011 | false / false | `engine-direct-row-count=0`：引擎 `damagePoolRows` 缺唯一直伤执行行 `direct-1-1221011`，因此没有该 move 的 `perDamage` 通道；不猜融合或未建模原因 | `raw $.hits.rows[48]`：`skill_id=1221011`、`time_s=5.239`、`damage=1336`、`hit_split=0.22727`、`during_stun=No`、`effective_def=610.84796`、`def_multiplier=0.56518567` |
| `$.groups[8]` | 1221011 | false / false | `engine-direct-row-count=0`：引擎 `damagePoolRows` 缺唯一直伤执行行 `direct-1-1221011`，因此没有该 move 的 `perDamage` 通道；不猜融合或未建模原因 | `raw $.hits.rows[1363]`：`skill_id=1221011`、`time_s=106.083`、`damage=3013`、`hit_split=0.36364`、`during_stun=No`、`effective_def=553.68`、`def_multiplier=0.5891606` |
| `$.groups[9]` | 1221011 | true / false | `engine-direct-row-count=0`：引擎 `damagePoolRows` 缺唯一直伤执行行 `direct-1-1221011`，因此没有该 move 的 `perDamage` 通道；不猜融合或未建模原因 | `raw $.hits.rows[1586]`：`skill_id=1221011`、`time_s=124.467`、`damage=2680`、`hit_split=0.22727`、`during_stun=No`、`effective_def=458.4`、`def_multiplier=0.6339828` |
| `$.groups[10]` | 1221011 | false / false | `engine-direct-row-count=0`：引擎 `damagePoolRows` 缺唯一直伤执行行 `direct-1-1221011`，因此没有该 move 的 `perDamage` 通道；不猜融合或未建模原因 | `raw $.hits.rows[1024]`：`skill_id=1221011`、`time_s=83.142`、`damage=2656`、`hit_split=0.36364`、`during_stun=No`、`effective_def=553.68`、`def_multiplier=0.5891606` |
| `$.groups[11]` | 1221016 | false / false | `state-mismatch:effective_def,def_multiplier；缺逐组 def/res 反事实 seam 时不猜`：缺逐组 `def/res` 反事实通道，不能把本组防御状态写回引擎重算；引擎 `$.groups[11].engineState` 为 `effectiveDefense=553.68`、`defMultiplier=0.589` | `raw $.hits.rows[1364]`：`skill_id=1221016`、`time_s=106.41`、`effective_def=458.4`、`def_multiplier=0.6339828`、`dmg_bonus_multiplier=1.69`、`res_multiplier=1` |
| `$.groups[12]` | 1221016 | false / false | `state-mismatch:effective_def,def_multiplier；缺逐组 def/res 反事实 seam 时不猜`：缺逐组 `def/res` 反事实通道，不能把本组防御状态写回引擎重算；引擎 `$.groups[12].engineState` 为 `effectiveDefense=553.68`、`defMultiplier=0.589` | `raw $.hits.rows[2039]`：`skill_id=1221016`、`time_s=157.386`、`effective_def=458.4`、`def_multiplier=0.6339828`、`dmg_bonus_multiplier=1.59`、`res_multiplier=1` |
| `$.groups[13]` | 1221016 | false / false | `state-mismatch:effective_def,def_multiplier；缺逐组 def/res 反事实 seam 时不猜`：缺逐组 `def/res` 反事实通道，不能把本组防御状态写回引擎重算；引擎 `$.groups[13].engineState` 为 `effectiveDefense=553.68`、`defMultiplier=0.589` | `raw $.hits.rows[801]`：`skill_id=1221016`、`time_s=63.822`、`effective_def=610.84796`、`def_multiplier=0.56518567`、`dmg_bonus_multiplier=1.49`、`res_multiplier=1` |
| `$.groups[14]` | 1221016 | true / false | `state-mismatch:effective_def,def_multiplier；缺逐组 def/res 反事实 seam 时不猜`：缺逐组 `def/res` 反事实通道，不能把本组防御状态写回引擎重算；引擎 `$.groups[14].engineState` 为 `effectiveDefense=553.68`、`defMultiplier=0.589` | `raw $.hits.rows[2041]`：`skill_id=1221016`、`time_s=157.486`、`effective_def=458.4`、`def_multiplier=0.6339828`、`dmg_bonus_multiplier=1.59`、`res_multiplier=1` |
| `$.groups[15]` | 1221016 | true / false | `state-mismatch:effective_def,def_multiplier；缺逐组 def/res 反事实 seam 时不猜`：缺逐组 `def/res` 反事实通道，不能把本组防御状态写回引擎重算；引擎 `$.groups[15].engineState` 为 `effectiveDefense=553.68`、`defMultiplier=0.589` | `raw $.hits.rows[1372]`：`skill_id=1221016`、`time_s=107.943`、`effective_def=458.4`、`def_multiplier=0.6339828`、`dmg_bonus_multiplier=1.69`、`res_multiplier=1` |
| `$.groups[16]` | 1221021 | false / false | `engine-direct-row-count=0`：引擎 `damagePoolRows` 缺唯一直伤执行行 `direct-1-1221021`，因此没有该 move 的 `perDamage` 通道；不猜融合或未建模原因 | `raw $.hits.rows[919]`：`skill_id=1221021`、`time_s=73.944`、`damage=1786`、`hit_split=0.051653`、`during_stun=No`、`effective_def=458.4`、`def_multiplier=0.6339828` |
| `$.groups[17]` | 1221021 | false / false | `engine-direct-row-count=0`：引擎 `damagePoolRows` 缺唯一直伤执行行 `direct-1-1221021`，因此没有该 move 的 `perDamage` 通道；不猜融合或未建模原因 | `raw $.hits.rows[1167]`：`skill_id=1221021`、`time_s=93.208`、`damage=1424`、`hit_split=0.051653`、`during_stun=No`、`effective_def=610.84796`、`def_multiplier=0.56518567` |
| `$.groups[18]` | 1221021 | true / false | `engine-direct-row-count=0`：引擎 `damagePoolRows` 缺唯一直伤执行行 `direct-1-1221021`，因此没有该 move 的 `perDamage` 通道；不猜融合或未建模原因 | `raw $.hits.rows[940]`：`skill_id=1221021`、`time_s=75.307`、`damage=4714`、`hit_split=0.090909`、`during_stun=No`、`effective_def=458.4`、`def_multiplier=0.6339828` |
| `$.groups[19]` | 1221021 | true / false | `engine-direct-row-count=0`：引擎 `damagePoolRows` 缺唯一直伤执行行 `direct-1-1221021`，因此没有该 move 的 `perDamage` 通道；不猜融合或未建模原因 | `raw $.hits.rows[1176]`：`skill_id=1221021`、`time_s=93.69`、`damage=1709`、`hit_split=0.041322`、`during_stun=No`、`effective_def=610.84796`、`def_multiplier=0.56518567` |

## raw 扫描范围与列非空计数

| 场次 | hits 总行数 | skill_id | damage_owner_id | damage / hit_split | during_stun | stun_multiplier | effective_def / def_multiplier | dmg_bonus / dmg_taken / res / final |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| B3 | 2069 | 1655/2069 | 0/2069 | 2069/2069；2069/2069 | 2069/2069（Yes=557） | 557/2069（仅失衡行应有） | 2069/2069；2069/2069 | 2069/2069；2069/2069；2069/2069；2069/2069 |
| B12 | 2213 | 1814/2213 | 2209/2213 | 2213/2213；2213/2213 | 2213/2213（Yes=471） | 471/2213（仅失衡行应有） | 2213/2213；2213/2213 | 2213/2213；2213/2213；2213/2213；2213/2213 |

每个 OPEN 的精确 raw 行已在上节逐组列出；`engine-direct-row-count=0` 是引擎执行行缺口，不伪称 raw 没有伤害。

## 机器验收

Node 内联断言只读两份 JSON、对应 raw 与 `extractFixture`，检查 roles、每角色三招、`buildAlignment`、组必需字段、`status=ok ⇒ finite ratio` / `systematic-open ⇒ ratio=null + gap`，并逐 OPEN 回查匹配状态的 raw 行。实测尾部：

```text
{"file":".zc/reconcile/b3-1171.single-hit.json","roles":["1171"],"moves":["1171/1171016","1171/1171017","1171/1171026"],"team":["1581","1171"],"buildAlignment":"observed","groups":15,"closed":2,"open":13,"openClasses":{"per-instance-stunned":4,"state-mismatch":4,"engine-direct-row-count=0":5},"openRawEvidence":"13/13","assertions":"PASS"}
{"file":".zc/reconcile/b12-1221.single-hit.json","roles":["1221"],"moves":["1221/1221011","1221/1221016","1221/1221021"],"team":["1651","1221","1331"],"buildAlignment":"observed","groups":20,"closed":0,"open":20,"openClasses":{"engine-direct-row-count=0":15,"state-mismatch":5},"openRawEvidence":"20/20","assertions":"PASS"}
ALL_JSON_ASSERTIONS_PASS files=2
exitCode=0
```

触达测试（未修改测试）：

```text
$ npm run test:scope -- src/scripts/__tests__/singleHitReconcile.test.ts
✓ src/scripts/__tests__/singleHitReconcile.test.ts (7 tests | 1 skipped)
Test Files  1 passed (1)
Tests  6 passed | 1 skipped (7)
exitCode=0
```

## 未做项 / 边界

- 未修改 `scripts/`、`src/`、既有测试、coverage、README 或其他报告；未 `--check`、未手算 ratio、未调公式。
- 未把自动资源循环当成真实 cast 轴；资源/失衡轴仍未逐实例重放，所有 OPEN 原样保留。
- 未跑全量、未 commit/push；本任务只交付两场单发对账及只读 raw 证据。
