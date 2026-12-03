STATUS: done
<!-- zc-report
{
  "version": 1,
  "task": "single-hit-1141-1591",
  "mode": "production",
  "status": "production_ready",
  "files": [],
  "stopGates": []
}
-->

# 莱卡恩(1141) / 希格莉德(1591) 单发批次

B19 是主样本；B34 只作 1591 的独立交叉复核。两场分组、闭合数与 OPEN 分类均分别统计，不合并、不互补 ratio。所有 ratio 均直接来自工具 JSON；本批次没有手算 ratio、没有调公式。

## 1. 命令与覆盖

### B19 · 2026-11-25/Battle 19

```bash
node scripts/single-hit-reconcile.mjs --battle "2026-11-25/Battle 19" --agents 1141,1591 --top 3 --json .zc/reconcile/b19.single-hit.json --markdown .zc/reconcile/b19.single-hit.md
```

- 退出码：`0`；未传 `--check`（该阈值仅用于 B38 指定回归）。
- 输出：`.zc/reconcile/b19.single-hit.json`、`.zc/reconcile/b19.single-hit.md`。
- 实际 roles：1141, 1591；selectedMoves=6；groups=77。
  - 1141：3/3 招，1141019 / 1141021 / 1141027；33 组。
  - 1591：3/3 招，1591008 / 1591012 / 1591022；44 组。
- 闭合：**0**；systematic-open：**77**。无闭合 ratio 是有效结果。
- OPEN 分类：engine-direct-row-count=0=29；missing-seam:per-instance-stunned=21；state-mismatch=27。
- raw 必需观测列缺失：**0**（77/77 组逐行通过；详见逐组证据）。

### B34 · 2026-11-27/Battle 34

```bash
node scripts/single-hit-reconcile.mjs --battle "2026-11-27/Battle 34" --agents 1141,1591 --top 3 --json .zc/reconcile/b34-1591-crosscheck.single-hit.json --markdown .zc/reconcile/b34-1591-crosscheck.single-hit.md
```

- 退出码：`0`；未传 `--check`（该阈值仅用于 B38 指定回归）。
- 输出：`.zc/reconcile/b34-1591-crosscheck.single-hit.json`、`.zc/reconcile/b34-1591-crosscheck.single-hit.md`。
- 实际 roles：1591；selectedMoves=3；groups=6。
  - 1591：3/3 招，1591008 / 1591012 / 1591022；6 组。
  - 1141：不在 B34 build/队伍（raw build=1211/1591/1621），`damage_owner_id=1141` 为 **0/1763**；因此该场只验收 1591，不把 1141 记为“三招不足”。
- 闭合：**0**；systematic-open：**6**。无闭合 ratio 是有效结果。
- OPEN 分类：state-mismatch=6。
- raw 必需观测列缺失：**0**（6/6 组逐行通过；详见逐组证据）。

## 2. identity / build / 防御 provenance

| 场次 | identityGate | identityBasis（入选组） | buildAlignment / build 证据 | 防御证据 |
|---|---|---|---|---|
| B19 | candidates=963；hitCount=1549；ownerIdPresent=1542；legacy-owner-null=7；attacker-member=4；未 blocked | observed:damage_owner_id | observed；`buildSource.kind=save`；sha256=`ddd18c0bbfdd505745dd0b0d80f8d9795204f773d4a3a3f9496c7137345e636b`；alignment=`bracketed-identical` | `/enemy/defense=952.7999877929688`；`observed`；`hits.def on the 3 hit(s) this enemy made: its own DEF panel`；`hits.def` observed 1549/1549 |
| B34 | candidates=701；hitCount=1763；ownerIdPresent=1760；legacy-owner-null=3；attacker-member=2；未 blocked | observed:damage_owner_id | observed；`buildSource.kind=save`；sha256=`ddd18c0bbfdd505745dd0b0d80f8d9795204f773d4a3a3f9496c7137345e636b`；alignment=`bracketed-identical` | `/enemy/defense=952.7999877929688`；`observed`；`hits.def on the 1 hit(s) this enemy made: its own DEF panel`；`hits.def` observed 1763/1763 |

raw 路径：
- B19: `/mnt/f/3.2/Combat Logs/2026-11-25/Battle 19/combat-log.json`
- B34: `/mnt/f/3.2/Combat Logs/2026-11-27/Battle 34/combat-log.json`

B19/B34 的 enemy defense 均为 **952.7999877929688**，不是默认 BASELINE_ENEMY。build 技能等级标签均为 `observed:build.skills`；C3/C5、damage-row scaling 与资源/失衡轴的 derived/unproven 标签保留在原 JSON。

## 3. OPEN 分类（分场、分招）

| 场次 | agent/move | direct-row=0 | per-instance-stunned | state-mismatch | 合计 |
|---|---|---:|---:|---:|---:|
| B19 | 1141/1141019 | 4 | 0 | 0 | 4 |
| B19 | 1141/1141021 | 0 | 2 | 2 | 4 |
| B19 | 1141/1141027 | 25 | 0 | 0 | 25 |
| B19 | 1591/1591008 | 0 | 5 | 7 | 12 |
| B19 | 1591/1591012 | 0 | 5 | 7 | 12 |
| B19 | 1591/1591022 | 0 | 9 | 11 | 20 |
| B34 | 1591/1591008 | 0 | 0 | 3 | 3 |
| B34 | 1591/1591012 | 0 | 0 | 2 | 2 |
| B34 | 1591/1591022 | 0 | 0 | 1 | 1 |

B34 独立复核仍为 1591 的 1591008 / 1591012 / 1591022 三招；6 组全部 `state-mismatch`，没有闭合 ratio，也未与 B19 混合统计。

## 4. 每个 systematic-open 的缺失通道与 raw 证据

列口径：`rN` 是对应 raw 的 `/hits/rows/N`（0 起始，精确 JSON 指针）；`required=n/n` 表示该组全部 raw 行的适用必需列非空且 damage/hit_split 为正。必需列为 `damage_owner_id, skill_id, damage, hit_split, crit(或 crit_raw), during_stun, effective_def, def_multiplier, dmg_bonus_multiplier, dmg_taken_multiplier, res_multiplier, final_multiplier`，失衡时另需 `stun_multiplier`，暴击时另需 `crit_multiplier`。每场扫描范围分别为 B19 `0…1548`（N=1549）、B34 `0…1762`（N=1763）。

### B19 · 77 组

| 输出 JSON 指针 | agent/move | crit / stun | n | 缺的具体字段 / 执行通道 | raw 证据 |
|---|---|---:|---:|---|---|
| `.zc/reconcile/b19.single-hit.json#/groups/0` | 1141/1141019 | true / false | 4 | 缺引擎自动循环中该 moveId 的 direct row（engineRowId=null） | rows=r480,r639,r641,r644；required=4/4 |
| `.zc/reconcile/b19.single-hit.json#/groups/1` | 1141/1141019 | true / false | 2 | 缺引擎自动循环中该 moveId 的 direct row（engineRowId=null） | rows=r515–516；required=2/2 |
| `.zc/reconcile/b19.single-hit.json#/groups/2` | 1141/1141019 | false / false | 2 | 缺引擎自动循环中该 moveId 的 direct row（engineRowId=null） | rows=r481–482；required=2/2 |
| `.zc/reconcile/b19.single-hit.json#/groups/3` | 1141/1141019 | false / false | 1 | 缺引擎自动循环中该 moveId 的 direct row（engineRowId=null） | rows=r517；required=1/1 |
| `.zc/reconcile/b19.single-hit.json#/groups/4` | 1141/1141021 | true / true | 4 | 缺逐失衡实例执行/拆分通道；raw during_stun=Yes、stun_multiplier=1.85 | rows=r652,r654,r656,r659；required=4/4 |
| `.zc/reconcile/b19.single-hit.json#/groups/5` | 1141/1141021 | true / false | 6 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 343.536→348.49; def_multiplier 0.6979999→0.695; crit_multiplier 2.376→2.4034 | rows=r649,r1307–1309,r1312,r1315；required=6/6 |
| `.zc/reconcile/b19.single-hit.json#/groups/6` | 1141/1141021 | false / true | 2 | 缺逐失衡实例执行/拆分通道；raw during_stun=Yes、stun_multiplier=1.85 | rows=r657–658；required=2/2 |
| `.zc/reconcile/b19.single-hit.json#/groups/7` | 1141/1141021 | false / false | 2 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 343.536→348.49; def_multiplier 0.6979999→0.695 | rows=r1310,r1316；required=2/2 |
| `.zc/reconcile/b19.single-hit.json#/groups/8` | 1141/1141027 | true / false | 6 | 缺引擎自动循环中该 moveId 的 direct row（engineRowId=null） | rows=r889,r894,r896,r900,r902,r904；required=6/6 |
| `.zc/reconcile/b19.single-hit.json#/groups/9` | 1141/1141027 | true / false | 6 | 缺引擎自动循环中该 moveId 的 direct row（engineRowId=null） | rows=r1019–1020,r1026,r1028,r1031,r1033；required=6/6 |
| `.zc/reconcile/b19.single-hit.json#/groups/10` | 1141/1141027 | true / false | 4 | 缺引擎自动循环中该 moveId 的 direct row（engineRowId=null） | rows=r1350,r1352,r1355,r1357；required=4/4 |
| `.zc/reconcile/b19.single-hit.json#/groups/11` | 1141/1141027 | false / false | 6 | 缺引擎自动循环中该 moveId 的 direct row（engineRowId=null） | rows=r890–892,r1023–1024,r1032；required=6/6 |
| `.zc/reconcile/b19.single-hit.json#/groups/12` | 1141/1141027 | true / false | 3 | 缺引擎自动循环中该 moveId 的 direct row（engineRowId=null） | rows=r1361,r1364,r1366；required=3/3 |
| `.zc/reconcile/b19.single-hit.json#/groups/13` | 1141/1141027 | true / false | 6 | 缺引擎自动循环中该 moveId 的 direct row（engineRowId=null） | rows=r125–127,r132,r136,r138；required=6/6 |
| `.zc/reconcile/b19.single-hit.json#/groups/14` | 1141/1141027 | true / false | 2 | 缺引擎自动循环中该 moveId 的 direct row（engineRowId=null） | rows=r261,r263；required=2/2 |
| `.zc/reconcile/b19.single-hit.json#/groups/15` | 1141/1141027 | true / false | 3 | 缺引擎自动循环中该 moveId 的 direct row（engineRowId=null） | rows=r1399–1400,r1402；required=3/3 |
| `.zc/reconcile/b19.single-hit.json#/groups/16` | 1141/1141027 | true / false | 2 | 缺引擎自动循环中该 moveId 的 direct row（engineRowId=null） | rows=r201,r204；required=2/2 |
| `.zc/reconcile/b19.single-hit.json#/groups/17` | 1141/1141027 | true / false | 1 | 缺引擎自动循环中该 moveId 的 direct row（engineRowId=null） | rows=r205；required=1/1 |
| `.zc/reconcile/b19.single-hit.json#/groups/18` | 1141/1141027 | false / false | 2 | 缺引擎自动循环中该 moveId 的 direct row（engineRowId=null） | rows=r266,r269；required=2/2 |
| `.zc/reconcile/b19.single-hit.json#/groups/19` | 1141/1141027 | true / false | 1 | 缺引擎自动循环中该 moveId 的 direct row（engineRowId=null） | rows=r275；required=1/1 |
| `.zc/reconcile/b19.single-hit.json#/groups/20` | 1141/1141027 | false / false | 4 | 缺引擎自动循环中该 moveId 的 direct row（engineRowId=null） | rows=r1396–1398,r1401；required=4/4 |
| `.zc/reconcile/b19.single-hit.json#/groups/21` | 1141/1141027 | true / false | 1 | 缺引擎自动循环中该 moveId 的 direct row（engineRowId=null） | rows=r273；required=1/1 |
| `.zc/reconcile/b19.single-hit.json#/groups/22` | 1141/1141027 | true / false | 1 | 缺引擎自动循环中该 moveId 的 direct row（engineRowId=null） | rows=r267；required=1/1 |
| `.zc/reconcile/b19.single-hit.json#/groups/23` | 1141/1141027 | true / false | 1 | 缺引擎自动循环中该 moveId 的 direct row（engineRowId=null） | rows=r215；required=1/1 |
| `.zc/reconcile/b19.single-hit.json#/groups/24` | 1141/1141027 | true / false | 1 | 缺引擎自动循环中该 moveId 的 direct row（engineRowId=null） | rows=r212；required=1/1 |
| `.zc/reconcile/b19.single-hit.json#/groups/25` | 1141/1141027 | true / false | 2 | 缺引擎自动循环中该 moveId 的 direct row（engineRowId=null） | rows=r1403–1404；required=2/2 |
| `.zc/reconcile/b19.single-hit.json#/groups/26` | 1141/1141027 | false / false | 2 | 缺引擎自动循环中该 moveId 的 direct row（engineRowId=null） | rows=r202–203；required=2/2 |
| `.zc/reconcile/b19.single-hit.json#/groups/27` | 1141/1141027 | false / false | 2 | 缺引擎自动循环中该 moveId 的 direct row（engineRowId=null） | rows=r1351,r1353；required=2/2 |
| `.zc/reconcile/b19.single-hit.json#/groups/28` | 1141/1141027 | false / false | 1 | 缺引擎自动循环中该 moveId 的 direct row（engineRowId=null） | rows=r270；required=1/1 |
| `.zc/reconcile/b19.single-hit.json#/groups/29` | 1141/1141027 | false / false | 3 | 缺引擎自动循环中该 moveId 的 direct row（engineRowId=null） | rows=r128,r130,r137；required=3/3 |
| `.zc/reconcile/b19.single-hit.json#/groups/30` | 1141/1141027 | false / false | 1 | 缺引擎自动循环中该 moveId 的 direct row（engineRowId=null） | rows=r206；required=1/1 |
| `.zc/reconcile/b19.single-hit.json#/groups/31` | 1141/1141027 | false / false | 1 | 缺引擎自动循环中该 moveId 的 direct row（engineRowId=null） | rows=r274；required=1/1 |
| `.zc/reconcile/b19.single-hit.json#/groups/32` | 1141/1141027 | false / false | 1 | 缺引擎自动循环中该 moveId 的 direct row（engineRowId=null） | rows=r214；required=1/1 |
| `.zc/reconcile/b19.single-hit.json#/groups/33` | 1591/1591008 | true / true | 15 | 缺逐失衡实例执行/拆分通道；raw during_stun=Yes、stun_multiplier=2.05 | rows=r371–372,r374,r376,r379,r675,r678–679,r682,r687,r1503–1507；required=15/15 |
| `.zc/reconcile/b19.single-hit.json#/groups/34` | 1591/1591008 | true / true | 6 | 缺逐失衡实例执行/拆分通道；raw during_stun=Yes、stun_multiplier=2.05 | rows=r333–337,r1226；required=6/6 |
| `.zc/reconcile/b19.single-hit.json#/groups/35` | 1591/1591008 | true / true | 5 | 缺逐失衡实例执行/拆分通道；raw during_stun=Yes、stun_multiplier=2.05 | rows=r731–732,r735,r738,r741；required=5/5 |
| `.zc/reconcile/b19.single-hit.json#/groups/36` | 1591/1591008 | true / false | 10 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 325.536→330.49; def_multiplier 0.7092224→0.706; crit_multiplier 4.456→4.4834 | rows=r906–908,r910–911,r1288–1290,r1292–1293；required=10/10 |
| `.zc/reconcile/b19.single-hit.json#/groups/37` | 1591/1591008 | true / true | 5 | 缺逐失衡实例执行/拆分通道；raw during_stun=Yes、stun_multiplier=1.7 | rows=r1161,r1164–1165,r1168,r1171；required=5/5 |
| `.zc/reconcile/b19.single-hit.json#/groups/38` | 1591/1591008 | true / false | 5 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 325.536→330.49; def_multiplier 0.7092224→0.706; crit_multiplier 4.5559998→4.4834 | rows=r493–497；required=5/5 |
| `.zc/reconcile/b19.single-hit.json#/groups/39` | 1591/1591008 | true / false | 5 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 325.536→330.49; def_multiplier 0.7092224→0.706; crit_multiplier 4.156→4.4834 | rows=r1070–1074；required=5/5 |
| `.zc/reconcile/b19.single-hit.json#/groups/40` | 1591/1591008 | true / true | 4 | 缺逐失衡实例执行/拆分通道；raw during_stun=Yes、stun_multiplier=2.05 | rows=r1222–1225；required=4/4 |
| `.zc/reconcile/b19.single-hit.json#/groups/41` | 1591/1591008 | true / false | 5 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 325.536→330.49; def_multiplier 0.7092224→0.706; crit_multiplier 4.156→4.4834 | rows=r228–232；required=5/5 |
| `.zc/reconcile/b19.single-hit.json#/groups/42` | 1591/1591008 | true / false | 5 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 697.128→330.49; def_multiplier 0.53248274→0.706; crit_multiplier 4.256→4.4834 | rows=r526–530；required=5/5 |
| `.zc/reconcile/b19.single-hit.json#/groups/43` | 1591/1591008 | true / false | 5 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 697.128→330.49; def_multiplier 0.53248274→0.706; crit_multiplier 4.156→4.4834 | rows=r157–160,r162；required=5/5 |
| `.zc/reconcile/b19.single-hit.json#/groups/44` | 1591/1591008 | true / false | 3 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 325.536→330.49; def_multiplier 0.7092224→0.706; res_multiplier 1.2→1.45; crit_multiplier 4.156→4.4834 | rows=r72–74；required=3/3 |
| `.zc/reconcile/b19.single-hit.json#/groups/45` | 1591/1591012 | true / true | 15 | 缺逐失衡实例执行/拆分通道；raw during_stun=Yes、stun_multiplier=2.05 | rows=r759,r762–763,r768,r771,r1279,r1281–1282,r1285–1286,r1543–1547；required=15/15 |
| `.zc/reconcile/b19.single-hit.json#/groups/46` | 1591/1591012 | true / true | 5 | 缺逐失衡实例执行/拆分通道；raw during_stun=Yes、stun_multiplier=2.05 | rows=r801–802,r805,r810–811；required=5/5 |
| `.zc/reconcile/b19.single-hit.json#/groups/47` | 1591/1591012 | true / true | 4 | 缺逐失衡实例执行/拆分通道；raw during_stun=Yes、stun_multiplier=2.05 | rows=r1423,r1425–1426,r1428；required=4/4 |
| `.zc/reconcile/b19.single-hit.json#/groups/48` | 1591/1591012 | true / true | 2 | 缺逐失衡实例执行/拆分通道；raw during_stun=Yes、stun_multiplier=2.05 | rows=r288–289；required=2/2 |
| `.zc/reconcile/b19.single-hit.json#/groups/49` | 1591/1591012 | true / false | 5 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 325.536→330.49; def_multiplier 0.7092224→0.706; crit_multiplier 4.156→4.4834 | rows=r1076–1079,r1082；required=5/5 |
| `.zc/reconcile/b19.single-hit.json#/groups/50` | 1591/1591012 | true / false | 6 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 325.536→330.49; def_multiplier 0.7092224→0.706; crit_multiplier 4.5559998→4.4834 | rows=r283–285,r877–879；required=6/6 |
| `.zc/reconcile/b19.single-hit.json#/groups/51` | 1591/1591012 | true / false | 5 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 325.536→330.49; def_multiplier 0.7092224→0.706; crit_multiplier 4.5559998→4.4834 | rows=r498–502；required=5/5 |
| `.zc/reconcile/b19.single-hit.json#/groups/52` | 1591/1591012 | true / true | 1 | 缺逐失衡实例执行/拆分通道；raw during_stun=Yes、stun_multiplier=2.05 | rows=r1431；required=1/1 |
| `.zc/reconcile/b19.single-hit.json#/groups/53` | 1591/1591012 | true / false | 2 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 325.536→330.49; def_multiplier 0.7092224→0.706; crit_multiplier 4.456→4.4834 | rows=r880–881；required=2/2 |
| `.zc/reconcile/b19.single-hit.json#/groups/54` | 1591/1591012 | true / false | 5 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 697.128→330.49; def_multiplier 0.53248274→0.706; crit_multiplier 4.156→4.4834 | rows=r148,r150–151,r153–154；required=5/5 |
| `.zc/reconcile/b19.single-hit.json#/groups/55` | 1591/1591012 | true / false | 4 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 325.536→330.49; def_multiplier 0.7092224→0.706; res_multiplier 1→1.45; crit_multiplier 3.836→4.4834 | rows=r67–70；required=4/4 |
| `.zc/reconcile/b19.single-hit.json#/groups/56` | 1591/1591012 | true / false | 1 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 325.536→330.49; def_multiplier 0.7092224→0.706; res_multiplier 1.2→1.45; crit_multiplier 4.156→4.4834 | rows=r71；required=1/1 |
| `.zc/reconcile/b19.single-hit.json#/groups/57` | 1591/1591022 | true / true | 44 | 缺逐失衡实例执行/拆分通道；raw during_stun=Yes、stun_multiplier=2.05 | rows=r349,r351,r403–413,r694–695,r698,r700–701,r703,r1260–1270,r1446,r1451,r1454,r1509–1513,r1515,r1519–1523；required=44/44 |
| `.zc/reconcile/b19.single-hit.json#/groups/58` | 1591/1591022 | true / true | 11 | 缺逐失衡实例执行/拆分通道；raw during_stun=Yes、stun_multiplier=2.05 | rows=r290–296,r298,r302,r306–307；required=11/11 |
| `.zc/reconcile/b19.single-hit.json#/groups/59` | 1591/1591022 | true / true | 11 | 缺逐失衡实例执行/拆分通道；raw during_stun=Yes、stun_multiplier=2.05 | rows=r780–781,r784,r787–788,r791–796；required=11/11 |
| `.zc/reconcile/b19.single-hit.json#/groups/60` | 1591/1591022 | true / false | 22 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 325.536→330.49; def_multiplier 0.7092224→0.706; crit_multiplier 4.156→4.4834 | rows=r999–1000,r1002–1005,r1007–1008,r1010,r1015,r1018,r1088–1098；required=22/22 |
| `.zc/reconcile/b19.single-hit.json#/groups/61` | 1591/1591022 | true / true | 9 | 缺逐失衡实例执行/拆分通道；raw during_stun=Yes、stun_multiplier=2.05 | rows=r338–343,r1203,r1206,r1208；required=9/9 |
| `.zc/reconcile/b19.single-hit.json#/groups/62` | 1591/1591022 | true / false | 8 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 325.536→330.49; def_multiplier 0.7092224→0.706; crit_multiplier 4.5559998→4.4834 | rows=r832,r834–835,r837,r839–841,r843；required=8/8 |
| `.zc/reconcile/b19.single-hit.json#/groups/63` | 1591/1591022 | true / false | 11 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 325.536→330.49; def_multiplier 0.7092224→0.706; crit_multiplier 4.456→4.4834 | rows=r1338–1343,r1345–1349；required=11/11 |
| `.zc/reconcile/b19.single-hit.json#/groups/64` | 1591/1591022 | true / false | 11 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 325.536→330.49; def_multiplier 0.7092224→0.706; crit_multiplier 4.5559998→4.4834 | rows=r503–508,r510–514；required=11/11 |
| `.zc/reconcile/b19.single-hit.json#/groups/65` | 1591/1591022 | true / true | 8 | 缺逐失衡实例执行/拆分通道；raw during_stun=Yes、stun_multiplier=1.7 | rows=r1180–1182,r1185,r1188–1189,r1194,r1197；required=8/8 |
| `.zc/reconcile/b19.single-hit.json#/groups/66` | 1591/1591022 | true / false | 11 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 325.536→330.49; def_multiplier 0.7092224→0.706; crit_multiplier 4.156→4.4834 | rows=r89–91,r93–100；required=11/11 |
| `.zc/reconcile/b19.single-hit.json#/groups/67` | 1591/1591022 | true / false | 11 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 697.128→330.49; def_multiplier 0.53248274→0.706; crit_multiplier 4.156→4.4834 | rows=r171–175,r177,r179–181,r183–184；required=11/11 |
| `.zc/reconcile/b19.single-hit.json#/groups/68` | 1591/1591022 | true / true | 3 | 缺逐失衡实例执行/拆分通道；raw during_stun=Yes、stun_multiplier=2.05 | rows=r344–346；required=3/3 |
| `.zc/reconcile/b19.single-hit.json#/groups/69` | 1591/1591022 | true / true | 2 | 缺逐失衡实例执行/拆分通道；raw during_stun=Yes、stun_multiplier=2.05 | rows=r1440–1441；required=2/2 |
| `.zc/reconcile/b19.single-hit.json#/groups/70` | 1591/1591022 | true / false | 2 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 325.536→330.49; def_multiplier 0.7092224→0.706; crit_multiplier 4.156→4.4834 | rows=r575,r578；required=2/2 |
| `.zc/reconcile/b19.single-hit.json#/groups/71` | 1591/1591022 | true / true | 3 | 缺逐失衡实例执行/拆分通道；raw during_stun=Yes、stun_multiplier=2.05 | rows=r1433–1435；required=3/3 |
| `.zc/reconcile/b19.single-hit.json#/groups/72` | 1591/1591022 | true / true | 3 | 缺逐失衡实例执行/拆分通道；raw during_stun=Yes、stun_multiplier=2.05 | rows=r1436–1438；required=3/3 |
| `.zc/reconcile/b19.single-hit.json#/groups/73` | 1591/1591022 | true / false | 3 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 325.536→330.49; def_multiplier 0.7092224→0.706; crit_multiplier 4.156→4.4834 | rows=r572–574；required=3/3 |
| `.zc/reconcile/b19.single-hit.json#/groups/74` | 1591/1591022 | true / false | 5 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 325.536→330.49; def_multiplier 0.7092224→0.706; crit_multiplier 4.156→4.4834 | rows=r565,r567,r569–571；required=5/5 |
| `.zc/reconcile/b19.single-hit.json#/groups/75` | 1591/1591022 | true / false | 3 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 325.536→330.49; def_multiplier 0.7092224→0.706; crit_multiplier 4.256→4.4834 | rows=r829–831；required=3/3 |
| `.zc/reconcile/b19.single-hit.json#/groups/76` | 1591/1591022 | true / false | 1 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 325.536→330.49; def_multiplier 0.7092224→0.706; crit_multiplier 4.156→4.4834 | rows=r564；required=1/1 |

### B34 · 6 组

| 输出 JSON 指针 | agent/move | crit / stun | n | 缺的具体字段 / 执行通道 | raw 证据 |
|---|---|---:|---:|---|---|
| `.zc/reconcile/b34-1591-crosscheck.single-hit.json#/groups/0` | 1591/1591008 | true / false | 4 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 325.536→330.49; def_multiplier 0.7092224→0.706; crit_multiplier 4.156→4.5216 | rows=r68–71；required=4/4 |
| `.zc/reconcile/b34-1591-crosscheck.single-hit.json#/groups/1` | 1591/1591008 | true / false | 1 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 325.536→330.49; def_multiplier 0.7092224→0.706; crit_multiplier 4.156→4.5216 | rows=r162；required=1/1 |
| `.zc/reconcile/b34-1591-crosscheck.single-hit.json#/groups/2` | 1591/1591008 | true / false | 4 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 697.128→330.49; def_multiplier 0.53248274→0.706; crit_multiplier 4.156→4.5216 | rows=r157–158,r160–161；required=4/4 |
| `.zc/reconcile/b34-1591-crosscheck.single-hit.json#/groups/3` | 1591/1591012 | true / false | 4 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 325.536→330.49; def_multiplier 0.7092224→0.706; res_multiplier 1→1.2; crit_multiplier 3.836→4.5216 | rows=r63–66；required=4/4 |
| `.zc/reconcile/b34-1591-crosscheck.single-hit.json#/groups/4` | 1591/1591012 | true / false | 1 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 325.536→330.49; def_multiplier 0.7092224→0.706; crit_multiplier 4.156→4.5216 | rows=r67；required=1/1 |
| `.zc/reconcile/b34-1591-crosscheck.single-hit.json#/groups/5` | 1591/1591022 | true / false | 11 | 缺逐组 def/res 反事实 seam；未同态字段(raw→engine)：effective_def 325.536→330.49; def_multiplier 0.7092224→0.706; crit_multiplier 4.156→4.5216 | rows=r75–85；required=11/11 |

## 5. 拒绝混入（原工具分类）

### B19

| moveId | 原因 | 行数 |
|---|---|---:|
| 1591001 | unreviewed-fusion-candidate | 36 |
| 1591002 | unreviewed-fusion-candidate | 85 |
| 1591004 | unreviewed-fusion-candidate | 54 |
| 1591005 | unreviewed-fusion-candidate | 29 |
| unknown | null-skill_id | 17 |
| 1141002 | unreviewed-fusion-candidate | 12 |
| 1141004 | unreviewed-fusion-candidate | 12 |
| 1141006 | unreviewed-fusion-candidate | 22 |
| 112304 | unmatched-attacker-member | 1 |
| 1141001 | unreviewed-fusion-candidate | 4 |
| anomaly | null-or-zero-hit_split | 5 |
| 1141015 | unreviewed-fusion-candidate | 24 |
| 1141016 | unreviewed-fusion-candidate | 10 |
| 1141012 | unreviewed-fusion-candidate | 2 |
| 1141013 | unreviewed-fusion-candidate | 4 |
| 1141008 | unreviewed-fusion-candidate | 6 |
| 1141011 | unreviewed-fusion-candidate | 7 |
| anomaly | unmatched-attacker-member | 1 |
| 1141017 | unreviewed-fusion-candidate | 15 |
| 112303 | unmatched-attacker-member | 1 |

### B34

| moveId | 原因 | 行数 |
|---|---|---:|
| 1591001 | unreviewed-fusion-candidate | 36 |
| 1591002 | unreviewed-fusion-candidate | 62 |
| 1591004 | unreviewed-fusion-candidate | 54 |
| 1591005 | unreviewed-fusion-candidate | 30 |
| unknown | null-skill_id | 3 |
| 1591021 | unsupported-direct-multiplier:windswept_taken_multiplier | 18 |
| 1591022 | unsupported-direct-multiplier:windswept_taken_multiplier | 175 |
| 1591007 | unsupported-direct-multiplier:windswept_taken_multiplier | 53 |
| 1591017 | unsupported-direct-multiplier:windswept_taken_multiplier | 12 |
| 1591014 | unsupported-direct-multiplier:windswept_taken_multiplier | 12 |
| 1591008 | unsupported-direct-multiplier:windswept_taken_multiplier | 69 |
| 1591012 | unsupported-direct-multiplier:windswept_taken_multiplier | 50 |
| 1591015 | unsupported-direct-multiplier:windswept_taken_multiplier | 18 |
| anomaly | null-or-zero-hit_split | 3 |
| 1591016 | unsupported-direct-multiplier:windswept_taken_multiplier | 42 |
| 112304 | unmatched-attacker-member | 1 |

## 6. 验证与输出尾部

### Node 断言

内联 `node --input-type=module -e` 同时读取两份 JSON，断言：B19 roles=`1141,1591`、B34 roles=`1591`；每个在场角色恰 3 招且与 selectedMoves 一致；`engine.buildAlignment=observed`；每组必需字段存在、`n>0`、`rowCalls>0`，且只能是有限 ratio 的闭合组或带 gap 的 systematic-open。另在生成上述证据时逐组断言 raw 精确行数等于 n、必需列有效数等于 n。

```text
B19: roles=1141,1591; moves=3+3; groups=77; closed=0; open=77
OPEN: engine-direct-row-count=0=29; missing-seam:per-instance-stunned=21; state-mismatch=27
B34: roles=1591; moves=3; groups=6; closed=0; open=6; state-mismatch=6
ASSERTIONS PASS: 2 JSON; roles/moves/buildAlignment/group fields valid
exitCode=0
```

### 现有便携测试

```bash
npm run test:scope -- src/scripts/__tests__/singleHitReconcile.test.ts
```

```text
✓ src/scripts/__tests__/singleHitReconcile.test.ts (7 tests | 1 skipped) 9ms
Test Files  1 passed (1)
Tests  6 passed | 1 skipped (7)
Duration  2.94s
exitCode=0
```

### B19 CLI / Markdown 输出尾部

```text
JSON .zc/reconcile/b19.single-hit.json
MARKDOWN .zc/reconcile/b19.single-hit.md
| anomaly | null-or-zero-hit_split | 5 |
| 1141015 | unreviewed-fusion-candidate | 24 |
| 1141016 | unreviewed-fusion-candidate | 10 |
| 1141012 | unreviewed-fusion-candidate | 2 |
| 1141013 | unreviewed-fusion-candidate | 4 |
| 1141008 | unreviewed-fusion-candidate | 6 |
| 1141011 | unreviewed-fusion-candidate | 7 |
| anomaly | unmatched-attacker-member | 1 |
| 1141017 | unreviewed-fusion-candidate | 15 |
| 112303 | unmatched-attacker-member | 1 |
exitCode=0
```

### B34 CLI / Markdown 输出尾部

```text
JSON .zc/reconcile/b34-1591-crosscheck.single-hit.json
MARKDOWN .zc/reconcile/b34-1591-crosscheck.single-hit.md
| 1591022 | unsupported-direct-multiplier:windswept_taken_multiplier | 175 |
| 1591007 | unsupported-direct-multiplier:windswept_taken_multiplier | 53 |
| 1591017 | unsupported-direct-multiplier:windswept_taken_multiplier | 12 |
| 1591014 | unsupported-direct-multiplier:windswept_taken_multiplier | 12 |
| 1591008 | unsupported-direct-multiplier:windswept_taken_multiplier | 69 |
| 1591012 | unsupported-direct-multiplier:windswept_taken_multiplier | 50 |
| 1591015 | unsupported-direct-multiplier:windswept_taken_multiplier | 18 |
| anomaly | null-or-zero-hit_split | 3 |
| 1591016 | unsupported-direct-multiplier:windswept_taken_multiplier | 42 |
| 112304 | unmatched-attacker-member | 1 |
exitCode=0
```

## 7. 未做项 / 边界

- 未传 `--check`，未套用 B38 的 `0.9989±0.002` 专用阈值；backlog 旧行中的通用 `--check exit0` 由本任务明确指令覆盖。
- 未手算或调整任何 ratio/公式，未把 OPEN 改成闭合；未补引擎 seam、未修改 scripts/src、测试、coverage、README 或其他报告。
- B34 没有 1141，故只作 1591 交叉复核；没有把 B34 的组数、raw 行或 OPEN 分类并入 B19。
- 未跑全量、未 commit/push；只运行指定 CLI、Node 只读断言/证据映射与现有 singleHitReconcile 便携测试。
