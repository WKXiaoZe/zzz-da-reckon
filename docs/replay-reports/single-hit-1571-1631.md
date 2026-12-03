STATUS: done
# 诺姆·霍洛维尔(1571) / 赛维里安(1631)：B30 逐 moveId 单发对账

## 样本与命令

- 唯一场次：`2026-11-27/Battle 30`；B30 队伍为赛维里安(1631) / 诺姆·霍洛维尔(1571) / 丽娜(1211)。1211 只作队伍输入，本报告不为其出角色覆盖或招式结论。
- raw 别名：下文 `raw` = `/mnt/f/3.2/Combat Logs/2026-11-27/Battle 30/combat-log.json`；JSON Pointer 均为 0 基数组下标。
- 实侧输出：`.zc/reconcile/b30.single-hit.json`；工具生成表：`.zc/reconcile/b30.single-hit.md`。
- 结果：**2 角色、每人 3 招，共 6 招、64 组；闭合 0 组，systematic-open 64 组**。无闭合 ratio 是本场有效结果，未手算 ratio、未调公式、未启用 `--check`。

```bash
node scripts/single-hit-reconcile.mjs --battle "2026-11-27/Battle 30" --agents 1571,1631 --top 3 --json .zc/reconcile/b30.single-hit.json --markdown .zc/reconcile/b30.single-hit.md
# exitCode=0；未使用 --check（该阈值是 B38 专用）
```

## 覆盖与机器判据

| 角色 | 自动 Top3 moveId | 入选组 | 组内 hit n 合计 | 闭合 | systematic-open |
|---|---|---:|---:|---:|---:|
| 1571 | 1571005 / 1571013 / 1571024 | 40 | 290 | 0 | 40 |
| 1631 | 1631006 / 1631012 / 1631013 | 24 | 227 | 0 | 24 |

- 机器读取 `groups` 得到的 roles 恰为 `1571,1631`；`selectedMoves` 每人恰 3 个，1211 不在角色输出。每组均有 `identityBasis`、数值 `effectiveDefense/defMultiplier`、正整数 `n`、正 `rowCalls`，并满足「有限 ratio 或 `systematic-open` + 非空 gap」。
- `identityGate`：候选 2148；raw hit 2744；`damage_owner_id` 非空 2742；`legacy-owner-null` 2；attacker-member 解析 1；另有 `unmatched-attacker-member` 1。**未命中 blocked**。
- 64/64 入选组 `identityBasis=observed:damage_owner_id`，不是按 skill 前缀或名字联想。
- `engine.buildAlignment=observed`；raw `build` 的 agent_id 集合恰为 1211/1571/1631，`buildSource.alignment.status=bracketed-identical`、`consistentWithBattle=true`。

## 防御与 build provenance

- 基础敌人防御：raw `/enemy/defense` = **952.7999877929688**；`/enemy/defenseState` = **observed**；`/enemy/defenseSource` = `hits.def on the 1 hit(s) this enemy made: its own DEF panel`。因此不是默认木桩防御。
- 逐组不能用基础 DEF 替代实际 incoming/effective DEF。本报告 64 组出现的 raw `effective_def` 值为 76.75203 / 334.536 / 420.28796 / 448.34402 / 706.128；机器断言每个值均能在 raw `/enemy/defenseIncoming` 找到。
- 工具 provenance：`derived:extractFixture/teamOrder+build`、`unproven:automatic-resource-loop-is-not-real-cast-axis`、`1571:observed:build.skills`、`1571:derived:base=build.skills+cinemaBonus-by-engine`、`1571:derived:damage-row-linear-level-scaling`、`1571:unproven:resource-and-daze-axis-not-rescaled`、`1631:observed:build.skills`、`1631:derived:base=build.skills+cinemaBonus-by-engine`、`1631:derived:damage-row-linear-level-scaling`、`1631:unproven:resource-and-daze-axis-not-rescaled`。技能等级来自 raw `build.skills`；C3/C5 由引擎另加，资源/失衡轴不重造，自动循环不冒充真实 cast 轴。

### raw 列证据总览

以下分母均为 raw `hits.rows` 的 2744 行；“非空”只描述原始列存在性，不把 0 当缺失，也不把 raw 列当作引擎执行通道。

| raw 列 | 非空/总行数 | 用途 / 限制 |
|---|---:|---|
| `damage_owner_id` | 2742/2744 | 实侧归属/招式/rowCall 输入 |
| `skill_id` | 2380/2744 | 实侧归属/招式/rowCall 输入 |
| `hit_split` | 2744/2744 | 实侧归属/招式/rowCall 输入 |
| `effective_def` | 2744/2744 | 证明 raw 同状态字段；不替代反事实引擎通道 |
| `def_multiplier` | 2744/2744 | 证明 raw 同状态字段；不替代反事实引擎通道 |
| `res_multiplier` | 2744/2744 | 证明 raw 同状态字段；不替代反事实引擎通道 |
| `crit_multiplier` | 2724/2744 | 证明 raw 同状态字段；不替代反事实引擎通道 |
| `during_stun` | 2744/2744 | 证明 raw 失衡状态；仍需引擎逐实例执行 seam |
| `stun_multiplier` | 1062/2744 | 证明 raw 失衡状态；仍需引擎逐实例执行 seam |
| `engine_row_id` | 0/2744（列不存在） | 列不存在；不能从 raw 伪造引擎行或 cast 映射 |
| `cast_id` | 0/2744（列不存在） | 列不存在；不能从 raw 伪造引擎行或 cast 映射 |

### 六个入选 moveId 的 raw 扫描

| 角色/招式 | raw owner+skill 行 | 入选组 hit n | effective_def 非空/raw行 | def_multiplier 非空/raw行 | during_stun 非空/raw行 | stun_multiplier 非空/raw行 |
|---|---:|---:|---:|---:|---:|---:|
| 1571/1571005 | 153 | 58 | 153/153 | 153/153 | 153/153 | 29/153 |
| 1571/1571013 | 758 | 225 | 758/758 | 758/758 | 758/758 | 281/758 |
| 1571/1571024 | 35 | 7 | 35/35 | 35/35 | 35/35 | 0/35 |
| 1631/1631006 | 184 | 69 | 184/184 | 184/184 | 184/184 | 77/184 |
| 1631/1631012 | 238 | 110 | 238/238 | 238/238 | 238/238 | 140/238 |
| 1631/1631013 | 72 | 48 | 72/72 | 72/72 | 72/72 | 72/72 |

## OPEN 分类汇总

| 分类 | 组数 | 具体缺失字段 / 执行通道 |
|---|---:|---|
| E0 `engine-direct-row-count=0` | 16 | 对应 moveId 没有引擎 direct damage row，缺 rowCall 执行通道。 |
| E2 `engine-direct-row-count=2` | 9 | direct 行非唯一，缺逐 cast / rowCall 唯一执行映射。 |
| STUN `missing-seam:per-instance-stunned=true` | 20 | 缺逐实例失衡执行通道；聚合 stunCoverage 不冒充同态。 |
| STATE `effective_def,def_multiplier[,crit_multiplier]` | 19 | 缺逐组 def/res 反事实 seam；其中 7 组另有 crit_multiplier 不同态，另 12 组无 crit_multiplier 标签。 |

> STATE 的 19 组中，`effective_def,def_multiplier,crit_multiplier` 为 7 组，`effective_def,def_multiplier` 为 12 组。上表不合并这两种标签；逐组原文见下表。

## 逐组 OPEN 证据（64/64）

每一行同时给出：①具体缺失字段/执行通道；②精确 raw JSON 行路径与实测列。E0/E2 另给 raw 全表缺失执行列的 0/N；STATE/STUN 的 raw 值只作证据，不用来凑 ratio。完整实侧数值、rowCalls、状态键及工具 gap 以 `.zc/reconcile/b30.single-hit.json` 对应组下标为准。

| JSON 组 | 角色/招式 | n | crit / stun | OPEN：缺失字段 / 执行通道 | raw 证据 |
|---|---|---:|---|---|---|
| `.zc/reconcile/b30.single-hit.json#/groups/0` | 1571/1571005 | 22 | true / false | E0：`engine-direct-row-count=0`；缺该 moveId 的引擎 direct damage row / rowCall 执行通道。 | raw`/hits/rows/18`（0 基）：`skill_id=1571005`、`damage_owner_id=1571`、`time_s=2.002`、`damage=899`、`hit_split=0.083333`；raw `hits.columns` 无 `engine_row_id` / `cast_id`（各 0/2744）。 |
| `.zc/reconcile/b30.single-hit.json#/groups/1` | 1571/1571005 | 9 | true / false | E0：`engine-direct-row-count=0`；缺该 moveId 的引擎 direct damage row / rowCall 执行通道。 | raw`/hits/rows/701`（0 基）：`skill_id=1571005`、`damage_owner_id=1571`、`time_s=52.519`、`damage=774`、`hit_split=0.052083`；raw `hits.columns` 无 `engine_row_id` / `cast_id`（各 0/2744）。 |
| `.zc/reconcile/b30.single-hit.json#/groups/2` | 1571/1571005 | 9 | true / false | E0：`engine-direct-row-count=0`；缺该 moveId 的引擎 direct damage row / rowCall 执行通道。 | raw`/hits/rows/66`（0 基）：`skill_id=1571005`、`damage_owner_id=1571`、`time_s=4.873`、`damage=1044`、`hit_split=0.10417`；raw `hits.columns` 无 `engine_row_id` / `cast_id`（各 0/2744）。 |
| `.zc/reconcile/b30.single-hit.json#/groups/3` | 1571/1571005 | 2 | true / true | E0：`engine-direct-row-count=0`；缺该 moveId 的引擎 direct damage row / rowCall 执行通道。 | raw`/hits/rows/678`（0 基）：`skill_id=1571005`、`damage_owner_id=1571`、`time_s=50.184`、`damage=2175`、`hit_split=0.083333`；raw `hits.columns` 无 `engine_row_id` / `cast_id`（各 0/2744）。 |
| `.zc/reconcile/b30.single-hit.json#/groups/4` | 1571/1571005 | 2 | true / false | E0：`engine-direct-row-count=0`；缺该 moveId 的引擎 direct damage row / rowCall 执行通道。 | raw`/hits/rows/717`（0 基）：`skill_id=1571005`、`damage_owner_id=1571`、`time_s=53.055`、`damage=1201`、`hit_split=0.10417`；raw `hits.columns` 无 `engine_row_id` / `cast_id`（各 0/2744）。 |
| `.zc/reconcile/b30.single-hit.json#/groups/5` | 1571/1571005 | 2 | true / false | E0：`engine-direct-row-count=0`；缺该 moveId 的引擎 direct damage row / rowCall 执行通道。 | raw`/hits/rows/1806`（0 基）：`skill_id=1571005`、`damage_owner_id=1571`、`time_s=120.9`、`damage=833`、`hit_split=0.052083`；raw `hits.columns` 无 `engine_row_id` / `cast_id`（各 0/2744）。 |
| `.zc/reconcile/b30.single-hit.json#/groups/6` | 1571/1571005 | 2 | true / false | E0：`engine-direct-row-count=0`；缺该 moveId 的引擎 direct damage row / rowCall 执行通道。 | raw`/hits/rows/687`（0 基）：`skill_id=1571005`、`damage_owner_id=1571`、`time_s=51.228`、`damage=786`、`hit_split=0.052083`；raw `hits.columns` 无 `engine_row_id` / `cast_id`（各 0/2744）。 |
| `.zc/reconcile/b30.single-hit.json#/groups/7` | 1571/1571005 | 2 | true / false | E0：`engine-direct-row-count=0`；缺该 moveId 的引擎 direct damage row / rowCall 执行通道。 | raw`/hits/rows/693`（0 基）：`skill_id=1571005`、`damage_owner_id=1571`、`time_s=52.229`、`damage=759`、`hit_split=0.052083`；raw `hits.columns` 无 `engine_row_id` / `cast_id`（各 0/2744）。 |
| `.zc/reconcile/b30.single-hit.json#/groups/8` | 1571/1571005 | 1 | true / true | E0：`engine-direct-row-count=0`；缺该 moveId 的引擎 direct damage row / rowCall 执行通道。 | raw`/hits/rows/683`（0 基）：`skill_id=1571005`、`damage_owner_id=1571`、`time_s=50.924`、`damage=1415`、`hit_split=0.052083`；raw `hits.columns` 无 `engine_row_id` / `cast_id`（各 0/2744）。 |
| `.zc/reconcile/b30.single-hit.json#/groups/9` | 1571/1571005 | 1 | true / false | E0：`engine-direct-row-count=0`；缺该 moveId 的引擎 direct damage row / rowCall 执行通道。 | raw`/hits/rows/691`（0 基）：`skill_id=1571005`、`damage_owner_id=1571`、`time_s=52.04`、`damage=745`、`hit_split=0.052083`；raw `hits.columns` 无 `engine_row_id` / `cast_id`（各 0/2744）。 |
| `.zc/reconcile/b30.single-hit.json#/groups/10` | 1571/1571005 | 2 | false / false | E0：`engine-direct-row-count=0`；缺该 moveId 的引擎 direct damage row / rowCall 执行通道。 | raw`/hits/rows/685`（0 基）：`skill_id=1571005`、`damage_owner_id=1571`、`time_s=51.04`、`damage=256`、`hit_split=0.052083`；raw `hits.columns` 无 `engine_row_id` / `cast_id`（各 0/2744）。 |
| `.zc/reconcile/b30.single-hit.json#/groups/11` | 1571/1571005 | 2 | false / false | E0：`engine-direct-row-count=0`；缺该 moveId 的引擎 direct damage row / rowCall 执行通道。 | raw`/hits/rows/692`（0 基）：`skill_id=1571005`、`damage_owner_id=1571`、`time_s=52.127`、`damage=247`、`hit_split=0.052083`；raw `hits.columns` 无 `engine_row_id` / `cast_id`（各 0/2744）。 |
| `.zc/reconcile/b30.single-hit.json#/groups/12` | 1571/1571005 | 1 | false / true | E0：`engine-direct-row-count=0`；缺该 moveId 的引擎 direct damage row / rowCall 执行通道。 | raw`/hits/rows/682`（0 基）：`skill_id=1571005`、`damage_owner_id=1571`、`time_s=50.851`、`damage=451`、`hit_split=0.052083`；raw `hits.columns` 无 `engine_row_id` / `cast_id`（各 0/2744）。 |
| `.zc/reconcile/b30.single-hit.json#/groups/13` | 1571/1571005 | 1 | false / false | E0：`engine-direct-row-count=0`；缺该 moveId 的引擎 direct damage row / rowCall 执行通道。 | raw`/hits/rows/121`（0 基）：`skill_id=1571005`、`damage_owner_id=1571`、`time_s=9.353`、`damage=170`、`hit_split=0.052083`；raw `hits.columns` 无 `engine_row_id` / `cast_id`（各 0/2744）。 |
| `.zc/reconcile/b30.single-hit.json#/groups/14` | 1571/1571013 | 48 | true / true | STUN：缺 `per-instance-stunned=true` 逐实例执行通道；聚合 `stunCoverage` 不替代逐实例同态。 | raw`/hits/rows/601`（0 基）：`skill_id=1571013`、`damage_owner_id=1571`、`time_s=44.949`、`damage=9154`、`hit_split=0.1`、`during_stun=Yes`、`stun_multiplier=1.8`、`effective_def=420.28796`、`def_multiplier=0.65388113`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/15` | 1571/1571013 | 19 | true / true | STUN：缺 `per-instance-stunned=true` 逐实例执行通道；聚合 `stunCoverage` 不替代逐实例同态。 | raw`/hits/rows/1271`（0 基）：`skill_id=1571013`、`damage_owner_id=1571`、`time_s=83.345`、`damage=9850`、`hit_split=0.1`、`during_stun=Yes`、`stun_multiplier=1.8`、`effective_def=334.536`、`def_multiplier=0.7035664`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/16` | 1571/1571013 | 29 | true / false | STATE：`state-mismatch:effective_def,def_multiplier,crit_multiplier`；缺逐组 def/res 反事实 seam，并保留 crit_multiplier 不同态；不手算、不猜。 | raw`/hits/rows/702`（0 基）：`skill_id=1571013`、`damage_owner_id=1571`、`time_s=52.534`、`damage=5086`、`hit_split=0.1`、`effective_def=420.28796`、`def_multiplier=0.65388113`、`res_multiplier=1`、`crit_multiplier=3.075`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/17` | 1571/1571013 | 9 | true / true | STUN：缺 `per-instance-stunned=true` 逐实例执行通道；聚合 `stunCoverage` 不替代逐实例同态。 | raw`/hits/rows/656`（0 基）：`skill_id=1571013`、`damage_owner_id=1571`、`time_s=49.111`、`damage=7105`、`hit_split=0.1`、`during_stun=Yes`、`stun_multiplier=1.8`、`effective_def=420.28796`、`def_multiplier=0.65388113`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/18` | 1571/1571013 | 17 | false / true | STUN：缺 `per-instance-stunned=true` 逐实例执行通道；聚合 `stunCoverage` 不替代逐实例同态。 | raw`/hits/rows/611`（0 基）：`skill_id=1571013`、`damage_owner_id=1571`、`time_s=45.515`、`damage=2977`、`hit_split=0.1`、`during_stun=Yes`、`stun_multiplier=1.8`、`effective_def=420.28796`、`def_multiplier=0.65388113`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/19` | 1571/1571013 | 9 | true / false | STATE：`state-mismatch:effective_def,def_multiplier,crit_multiplier`；缺逐组 def/res 反事实 seam，并保留 crit_multiplier 不同态；不手算、不猜。 | raw`/hits/rows/1883`（0 基）：`skill_id=1571013`、`damage_owner_id=1571`、`time_s=123.843`、`damage=5472`、`hit_split=0.1`、`effective_def=334.536`、`def_multiplier=0.7035664`、`res_multiplier=1`、`crit_multiplier=3.075`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/20` | 1571/1571013 | 14 | true / false | STATE：`state-mismatch:effective_def,def_multiplier,crit_multiplier`；缺逐组 def/res 反事实 seam，并保留 crit_multiplier 不同态；不手算、不猜。 | raw`/hits/rows/72`（0 基）：`skill_id=1571013`、`damage_owner_id=1571`、`time_s=5.655`、`damage=3433`、`hit_split=0.1`、`effective_def=420.28796`、`def_multiplier=0.65388113`、`res_multiplier=1`、`crit_multiplier=3.075`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/21` | 1571/1571013 | 13 | true / false | STATE：`state-mismatch:effective_def,def_multiplier,crit_multiplier`；缺逐组 def/res 反事实 seam，并保留 crit_multiplier 不同态；不手算、不猜。 | raw`/hits/rows/30`（0 基）：`skill_id=1571013`、`damage_owner_id=1571`、`time_s=2.669`、`damage=3694`、`hit_split=0.1`、`effective_def=334.536`、`def_multiplier=0.7035664`、`res_multiplier=1`、`crit_multiplier=3.075`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/22` | 1571/1571013 | 8 | true / false | STATE：`state-mismatch:effective_def,def_multiplier,crit_multiplier`；缺逐组 def/res 反事实 seam，并保留 crit_multiplier 不同态；不手算、不猜。 | raw`/hits/rows/712`（0 基）：`skill_id=1571013`、`damage_owner_id=1571`、`time_s=52.911`、`damage=3948`、`hit_split=0.1`、`effective_def=420.28796`、`def_multiplier=0.65388113`、`res_multiplier=1`、`crit_multiplier=3.075`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/23` | 1571/1571013 | 9 | false / true | STUN：缺 `per-instance-stunned=true` 逐实例执行通道；聚合 `stunCoverage` 不替代逐实例同态。 | raw`/hits/rows/1272`（0 基）：`skill_id=1571013`、`damage_owner_id=1571`、`time_s=83.419`、`damage=3204`、`hit_split=0.1`、`during_stun=Yes`、`stun_multiplier=1.8`、`effective_def=334.536`、`def_multiplier=0.7035664`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/24` | 1571/1571013 | 3 | true / true | STUN：缺 `per-instance-stunned=true` 逐实例执行通道；聚合 `stunCoverage` 不替代逐实例同态。 | raw`/hits/rows/671`（0 基）：`skill_id=1571013`、`damage_owner_id=1571`、`time_s=49.764`、`damage=8753`、`hit_split=0.1`、`during_stun=Yes`、`stun_multiplier=1.8`、`effective_def=334.536`、`def_multiplier=0.7035664`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/25` | 1571/1571013 | 2 | true / true | STUN：缺 `per-instance-stunned=true` 逐实例执行通道；聚合 `stunCoverage` 不替代逐实例同态。 | raw`/hits/rows/662`（0 基）：`skill_id=1571013`、`damage_owner_id=1571`、`time_s=49.488`、`damage=8135`、`hit_split=0.1`、`during_stun=Yes`、`stun_multiplier=1.8`、`effective_def=420.28796`、`def_multiplier=0.65388113`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/26` | 1571/1571013 | 5 | true / false | STATE：`state-mismatch:effective_def,def_multiplier,crit_multiplier`；缺逐组 def/res 反事实 seam，并保留 crit_multiplier 不同态；不手算、不猜。 | raw`/hits/rows/152`（0 基）：`skill_id=1571013`、`damage_owner_id=1571`、`time_s=12.05`、`damage=2339`、`hit_split=0.1`、`effective_def=706.128`、`def_multiplier=0.5292882`、`res_multiplier=1`、`crit_multiplier=3.075`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/27` | 1571/1571013 | 6 | false / false | STATE：`state-mismatch:effective_def,def_multiplier`；缺逐组 def/res 反事实 seam；不手算、不猜。 | raw`/hits/rows/1880`（0 基）：`skill_id=1571013`、`damage_owner_id=1571`、`time_s=123.756`、`damage=1780`、`hit_split=0.1`、`effective_def=334.536`、`def_multiplier=0.7035664`、`res_multiplier=1`、`crit_multiplier=3.075`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/28` | 1571/1571013 | 2 | true / false | STATE：`state-mismatch:effective_def,def_multiplier,crit_multiplier`；缺逐组 def/res 反事实 seam，并保留 crit_multiplier 不同态；不手算、不猜。 | raw`/hits/rows/695`（0 基）：`skill_id=1571013`、`damage_owner_id=1571`、`time_s=52.345`、`damage=4992`、`hit_split=0.1`、`effective_def=420.28796`、`def_multiplier=0.65388113`、`res_multiplier=1`、`crit_multiplier=3.075`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/29` | 1571/1571013 | 2 | true / true | STUN：缺 `per-instance-stunned=true` 逐实例执行通道；聚合 `stunCoverage` 不替代逐实例同态。 | raw`/hits/rows/2563`（0 基）：`skill_id=1571013`、`damage_owner_id=1571`、`time_s=171.503`、`damage=4841`、`hit_split=0.1`、`during_stun=Yes`、`stun_multiplier=1.8`、`effective_def=706.128`、`def_multiplier=0.5292882`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/30` | 1571/1571013 | 7 | false / false | STATE：`state-mismatch:effective_def,def_multiplier`；缺逐组 def/res 反事实 seam；不手算、不猜。 | raw`/hits/rows/28`（0 基）：`skill_id=1571013`、`damage_owner_id=1571`、`time_s=2.567`、`damage=1201`、`hit_split=0.1`、`effective_def=334.536`、`def_multiplier=0.7035664`、`res_multiplier=1`、`crit_multiplier=3.075`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/31` | 1571/1571013 | 5 | false / false | STATE：`state-mismatch:effective_def,def_multiplier`；缺逐组 def/res 反事实 seam；不手算、不猜。 | raw`/hits/rows/705`（0 基）：`skill_id=1571013`、`damage_owner_id=1571`、`time_s=52.635`、`damage=1654`、`hit_split=0.1`、`effective_def=420.28796`、`def_multiplier=0.65388113`、`res_multiplier=1`、`crit_multiplier=3.075`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/32` | 1571/1571013 | 3 | false / true | STUN：缺 `per-instance-stunned=true` 逐实例执行通道；聚合 `stunCoverage` 不替代逐实例同态。 | raw`/hits/rows/658`（0 基）：`skill_id=1571013`、`damage_owner_id=1571`、`time_s=49.3`、`damage=2311`、`hit_split=0.1`、`during_stun=Yes`、`stun_multiplier=1.8`、`effective_def=420.28796`、`def_multiplier=0.65388113`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/33` | 1571/1571013 | 6 | false / false | STATE：`state-mismatch:effective_def,def_multiplier`；缺逐组 def/res 反事实 seam；不手算、不猜。 | raw`/hits/rows/81`（0 基）：`skill_id=1571013`、`damage_owner_id=1571`、`time_s=6.294`、`damage=1117`、`hit_split=0.1`、`effective_def=420.28796`、`def_multiplier=0.65388113`、`res_multiplier=1`、`crit_multiplier=3.075`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/34` | 1571/1571013 | 1 | true / true | STUN：缺 `per-instance-stunned=true` 逐实例执行通道；聚合 `stunCoverage` 不替代逐实例同态。 | raw`/hits/rows/1269`（0 基）：`skill_id=1571013`、`damage_owner_id=1571`、`time_s=83.244`、`damage=6238`、`hit_split=0.1`、`during_stun=Yes`、`stun_multiplier=1.8`、`effective_def=706.128`、`def_multiplier=0.5292882`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/35` | 1571/1571013 | 5 | false / false | STATE：`state-mismatch:effective_def,def_multiplier`；缺逐组 def/res 反事实 seam；不手算、不猜。 | raw`/hits/rows/154`（0 基）：`skill_id=1571013`、`damage_owner_id=1571`、`time_s=12.151`、`damage=761`、`hit_split=0.1`、`effective_def=706.128`、`def_multiplier=0.5292882`、`res_multiplier=1`、`crit_multiplier=3.075`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/36` | 1571/1571013 | 1 | false / true | STUN：缺 `per-instance-stunned=true` 逐实例执行通道；聚合 `stunCoverage` 不替代逐实例同态。 | raw`/hits/rows/668`（0 基）：`skill_id=1571013`、`damage_owner_id=1571`、`time_s=49.677`、`damage=2847`、`hit_split=0.1`、`during_stun=Yes`、`stun_multiplier=1.8`、`effective_def=334.536`、`def_multiplier=0.7035664`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/37` | 1571/1571013 | 2 | false / false | STATE：`state-mismatch:effective_def,def_multiplier`；缺逐组 def/res 反事实 seam；不手算、不猜。 | raw`/hits/rows/718`（0 基）：`skill_id=1571013`、`damage_owner_id=1571`、`time_s=53.099`、`damage=1284`、`hit_split=0.1`、`effective_def=420.28796`、`def_multiplier=0.65388113`、`res_multiplier=1`、`crit_multiplier=3.075`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/38` | 1571/1571024 | 4 | true / false | E0：`engine-direct-row-count=0`；缺该 moveId 的引擎 direct damage row / rowCall 执行通道。 | raw`/hits/rows/2525`（0 基）：`skill_id=1571024`、`damage_owner_id=1571`、`time_s=166.719`、`damage=19426`、`hit_split=0.15385`；raw `hits.columns` 无 `engine_row_id` / `cast_id`（各 0/2744）。 |
| `.zc/reconcile/b30.single-hit.json#/groups/39` | 1571/1571024 | 3 | false / false | E0：`engine-direct-row-count=0`；缺该 moveId 的引擎 direct damage row / rowCall 执行通道。 | raw`/hits/rows/2523`（0 基）：`skill_id=1571024`、`damage_owner_id=1571`、`time_s=166.66`、`damage=3159`、`hit_split=0.076923`；raw `hits.columns` 无 `engine_row_id` / `cast_id`（各 0/2744）。 |
| `.zc/reconcile/b30.single-hit.json#/groups/40` | 1631/1631006 | 15 | true / true | STUN：缺 `per-instance-stunned=true` 逐实例执行通道；聚合 `stunCoverage` 不替代逐实例同态。 | raw`/hits/rows/596`（0 基）：`skill_id=1631006`、`damage_owner_id=1631`、`time_s=43.92`、`damage=518492`、`hit_split=0.1`、`during_stun=Yes`、`stun_multiplier=1.8`、`effective_def=76.75203`、`def_multiplier=0.91185546`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/41` | 1631/1631006 | 14 | true / false | STATE：`state-mismatch:effective_def,def_multiplier`；缺逐组 def/res 反事实 seam；不手算、不猜。 | raw`/hits/rows/1856`（0 基）：`skill_id=1631006`、`damage_owner_id=1631`、`time_s=122.915`、`damage=288051`、`hit_split=0.1`、`effective_def=76.75203`、`def_multiplier=0.91185546`、`res_multiplier=1.39`、`crit_multiplier=3.348`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/42` | 1631/1631006 | 17 | true / false | STATE：`state-mismatch:effective_def,def_multiplier`；缺逐组 def/res 反事实 seam；不手算、不猜。 | raw`/hits/rows/24`（0 基）：`skill_id=1631006`、`damage_owner_id=1631`、`time_s=2.291`、`damage=288113`、`hit_split=0.125`、`effective_def=76.75203`、`def_multiplier=0.91185546`、`res_multiplier=1.39`、`crit_multiplier=3.348`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/43` | 1631/1631006 | 4 | true / true | STUN：缺 `per-instance-stunned=true` 逐实例执行通道；聚合 `stunCoverage` 不替代逐实例同态。 | raw`/hits/rows/664`（0 基）：`skill_id=1631006`、`damage_owner_id=1631`、`time_s=49.575`、`damage=478670`、`hit_split=0.1`、`during_stun=Yes`、`stun_multiplier=1.8`、`effective_def=76.75203`、`def_multiplier=0.91185546`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/44` | 1631/1631006 | 4 | true / true | STUN：缺 `per-instance-stunned=true` 逐实例执行通道；聚合 `stunCoverage` 不替代逐实例同态。 | raw`/hits/rows/1265`（0 基）：`skill_id=1631006`、`damage_owner_id=1631`、`time_s=82.853`、`damage=325299`、`hit_split=0.1`、`during_stun=Yes`、`stun_multiplier=1.8`、`effective_def=448.34402`、`def_multiplier=0.63911444`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/45` | 1631/1631006 | 4 | true / false | STATE：`state-mismatch:effective_def,def_multiplier`；缺逐组 def/res 反事实 seam；不手算、不猜。 | raw`/hits/rows/150`（0 基）：`skill_id=1631006`、`damage_owner_id=1631`、`time_s=12.006`、`damage=180761`、`hit_split=0.125`、`effective_def=448.34402`、`def_multiplier=0.63911444`、`res_multiplier=1.39`、`crit_multiplier=3.348`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/46` | 1631/1631006 | 4 | true / false | STATE：`state-mismatch:effective_def,def_multiplier`；缺逐组 def/res 反事实 seam；不手算、不猜。 | raw`/hits/rows/4`（0 基）：`skill_id=1631006`、`damage_owner_id=1631`、`time_s=1.03`、`damage=178775`、`hit_split=0.1`、`effective_def=76.75203`、`def_multiplier=0.91185546`、`res_multiplier=1.39`、`crit_multiplier=3.348`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/47` | 1631/1631006 | 1 | true / true | STUN：缺 `per-instance-stunned=true` 逐实例执行通道；聚合 `stunCoverage` 不替代逐实例同态。 | raw`/hits/rows/684`（0 基）：`skill_id=1631006`、`damage_owner_id=1631`、`time_s=50.953`、`damage=714233`、`hit_split=0.125`、`during_stun=Yes`、`stun_multiplier=1.8`、`effective_def=76.75203`、`def_multiplier=0.91185546`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/48` | 1631/1631006 | 1 | true / true | STUN：缺 `per-instance-stunned=true` 逐实例执行通道；聚合 `stunCoverage` 不替代逐实例同态。 | raw`/hits/rows/681`（0 基）：`skill_id=1631006`、`damage_owner_id=1631`、`time_s=50.837`、`damage=704725`、`hit_split=0.125`、`during_stun=Yes`、`stun_multiplier=1.8`、`effective_def=76.75203`、`def_multiplier=0.91185546`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/49` | 1631/1631006 | 1 | true / true | STUN：缺 `per-instance-stunned=true` 逐实例执行通道；聚合 `stunCoverage` 不替代逐实例同态。 | raw`/hits/rows/660`（0 基）：`skill_id=1631006`、`damage_owner_id=1631`、`time_s=49.474`、`damage=438446`、`hit_split=0.1`、`during_stun=Yes`、`stun_multiplier=1.8`、`effective_def=76.75203`、`def_multiplier=0.91185546`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/50` | 1631/1631006 | 1 | false / true | STUN：缺 `per-instance-stunned=true` 逐实例执行通道；聚合 `stunCoverage` 不替代逐实例同态。 | raw`/hits/rows/680`（0 基）：`skill_id=1631006`、`damage_owner_id=1631`、`time_s=50.735`、`damage=210492`、`hit_split=0.125`、`during_stun=Yes`、`stun_multiplier=1.8`、`effective_def=76.75203`、`def_multiplier=0.91185546`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/51` | 1631/1631006 | 1 | false / true | STUN：缺 `per-instance-stunned=true` 逐实例执行通道；聚合 `stunCoverage` 不替代逐实例同态。 | raw`/hits/rows/597`（0 基）：`skill_id=1631006`、`damage_owner_id=1631`、`time_s=44.007`、`damage=154867`、`hit_split=0.1`、`during_stun=Yes`、`stun_multiplier=1.8`、`effective_def=76.75203`、`def_multiplier=0.91185546`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/52` | 1631/1631006 | 1 | false / false | STATE：`state-mismatch:effective_def,def_multiplier`；缺逐组 def/res 反事实 seam；不手算、不猜。 | raw`/hits/rows/1870`（0 基）：`skill_id=1631006`、`damage_owner_id=1631`、`time_s=123.263`、`damage=86037`、`hit_split=0.1`、`effective_def=76.75203`、`def_multiplier=0.91185546`、`res_multiplier=1.39`、`crit_multiplier=3.348`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/53` | 1631/1631006 | 1 | false / false | STATE：`state-mismatch:effective_def,def_multiplier`；缺逐组 def/res 反事实 seam；不手算、不猜。 | raw`/hits/rows/13`（0 基）：`skill_id=1631006`、`damage_owner_id=1631`、`time_s=1.363`、`damage=53398`、`hit_split=0.1`、`effective_def=76.75203`、`def_multiplier=0.91185546`、`res_multiplier=1.39`、`crit_multiplier=3.348`。 |
| `.zc/reconcile/b30.single-hit.json#/groups/54` | 1631/1631012 | 53 | true / true | E2：`engine-direct-row-count=2`；direct 行非唯一，缺逐 cast / rowCall 的唯一执行映射。 | raw`/hits/rows/1305`（0 基）：`skill_id=1631012`、`damage_owner_id=1631`、`time_s=86.985`、`damage=197581`、`hit_split=0.11268`；raw `hits.columns` 无 `engine_row_id` / `cast_id`（各 0/2744）。 |
| `.zc/reconcile/b30.single-hit.json#/groups/55` | 1631/1631012 | 25 | true / false | E2：`engine-direct-row-count=2`；direct 行非唯一，缺逐 cast / rowCall 的唯一执行映射。 | raw`/hits/rows/49`（0 基）：`skill_id=1631012`、`damage_owner_id=1631`、`time_s=3.713`、`damage=78483`、`hit_split=0.11268`；raw `hits.columns` 无 `engine_row_id` / `cast_id`（各 0/2744）。 |
| `.zc/reconcile/b30.single-hit.json#/groups/56` | 1631/1631012 | 17 | true / false | E2：`engine-direct-row-count=2`；direct 行非唯一，缺逐 cast / rowCall 的唯一执行映射。 | raw`/hits/rows/703`（0 基）：`skill_id=1631012`、`damage_owner_id=1631`、`time_s=52.563`、`damage=68605`、`hit_split=0.070423`；raw `hits.columns` 无 `engine_row_id` / `cast_id`（各 0/2744）。 |
| `.zc/reconcile/b30.single-hit.json#/groups/57` | 1631/1631012 | 2 | true / true | E2：`engine-direct-row-count=2`；direct 行非唯一，缺逐 cast / rowCall 的唯一执行映射。 | raw`/hits/rows/2550`（0 基）：`skill_id=1631012`、`damage_owner_id=1631`、`time_s=170.329`、`damage=198507`、`hit_split=0.14085`；raw `hits.columns` 无 `engine_row_id` / `cast_id`（各 0/2744）。 |
| `.zc/reconcile/b30.single-hit.json#/groups/58` | 1631/1631012 | 4 | true / false | E2：`engine-direct-row-count=2`；direct 行非唯一，缺逐 cast / rowCall 的唯一执行映射。 | raw`/hits/rows/711`（0 基）：`skill_id=1631012`、`damage_owner_id=1631`、`time_s=52.867`、`damage=9191`、`hit_split=0.011737`；raw `hits.columns` 无 `engine_row_id` / `cast_id`（各 0/2744）。 |
| `.zc/reconcile/b30.single-hit.json#/groups/59` | 1631/1631012 | 2 | true / false | E2：`engine-direct-row-count=2`；direct 行非唯一，缺逐 cast / rowCall 的唯一执行映射。 | raw`/hits/rows/689`（0 基）：`skill_id=1631012`、`damage_owner_id=1631`、`time_s=51.692`、`damage=106195`、`hit_split=0.11268`；raw `hits.columns` 无 `engine_row_id` / `cast_id`（各 0/2744）。 |
| `.zc/reconcile/b30.single-hit.json#/groups/60` | 1631/1631012 | 3 | true / false | E2：`engine-direct-row-count=2`；direct 行非唯一，缺逐 cast / rowCall 的唯一执行映射。 | raw`/hits/rows/696`（0 基）：`skill_id=1631012`、`damage_owner_id=1631`、`time_s=52.403`、`damage=67489`、`hit_split=0.070423`；raw `hits.columns` 无 `engine_row_id` / `cast_id`（各 0/2744）。 |
| `.zc/reconcile/b30.single-hit.json#/groups/61` | 1631/1631012 | 1 | false / true | E2：`engine-direct-row-count=2`；direct 行非唯一，缺逐 cast / rowCall 的唯一执行映射。 | raw`/hits/rows/2538`（0 基）：`skill_id=1631012`、`damage_owner_id=1631`、`time_s=169.009`、`damage=59015`、`hit_split=0.11268`；raw `hits.columns` 无 `engine_row_id` / `cast_id`（各 0/2744）。 |
| `.zc/reconcile/b30.single-hit.json#/groups/62` | 1631/1631012 | 3 | false / false | E2：`engine-direct-row-count=2`；direct 行非唯一，缺逐 cast / rowCall 的唯一执行映射。 | raw`/hits/rows/106`（0 基）：`skill_id=1631012`、`damage_owner_id=1631`、`time_s=8.309`、`damage=23442`、`hit_split=0.11268`；raw `hits.columns` 无 `engine_row_id` / `cast_id`（各 0/2744）。 |
| `.zc/reconcile/b30.single-hit.json#/groups/63` | 1631/1631013 | 48 | true / true | STUN：缺 `per-instance-stunned=true` 逐实例执行通道；聚合 `stunCoverage` 不替代逐实例同态。 | raw`/hits/rows/617`（0 基）：`skill_id=1631013`、`damage_owner_id=1631`、`time_s=45.85`、`damage=384551`、`hit_split=0.071429`、`during_stun=Yes`、`stun_multiplier=1.8`、`effective_def=76.75203`、`def_multiplier=0.91185546`。 |

## 拒绝混入与边界

- 工具拒绝表共 30 类记录，保留 `unreviewed-fusion-candidate`、`null-skill_id`、`null-or-zero-hit_split`、`unsupported-direct-multiplier:windswept_taken_multiplier`、`non-positive-damage` 与 `unmatched-attacker-member`；不把这些行混入单发组。
- 全部 64 组 `ratio=null`、`enginePerRowCall=null`，所以没有闭合组。未以队总≈1 代替逐组 ratio，未把 hit 当 cast，未将 `count` 当实战次数。
- 未做：1211 角色报告；真实 cast 轴重放；逐实例 stunned / def/res / crit 反事实通道补实现；手算 ratio 或调公式；`--check`；源码/既有脚本/coverage/README/其他报告修改；全量测试；commit/push。

## 验证输出尾部

### Node 断言

```text
roles=1571,1631；moves=3+3；buildAlignment=observed
groups=64；systematicOpen=64；closedWithRatio=0
identityGate.candidates=2148；identityGate blocked=false
raw buildRoles=1211,1571,1631；defenseState=observed
rawHits=2744；engineRowIdColumn=false；castIdColumn=false
ASSERTIONS: PASS
REPORT EVIDENCE ASSERTIONS: PASS（64/64 raw 行指针与缺失通道回读一致）
```

### 现有便携测试

```text
$ npm run test:scope -- src/scripts/__tests__/singleHitReconcile.test.ts
✓ src/scripts/__tests__/singleHitReconcile.test.ts (7 tests | 1 skipped)
Test Files  1 passed (1)
Tests  6 passed | 1 skipped (7)
Duration  2.99s
exitCode=0
```

### CLI 生成 Markdown 尾部

```text
| 1571002 | unreviewed-fusion-candidate | 2 |
| 1631003 | unreviewed-fusion-candidate | 7 |
| 1631004 | unreviewed-fusion-candidate | 4 |
| 1571019 | unsupported-direct-multiplier:windswept_taken_multiplier | 28 |
| 1631009 | unreviewed-fusion-candidate | 1 |
| 1571017 | unsupported-direct-multiplier:windswept_taken_multiplier | 8 |
| 1631014 | unsupported-direct-multiplier:windswept_taken_multiplier | 4 |
| 1631013 | unsupported-direct-multiplier:windswept_taken_multiplier | 24 |
| 112303 | unmatched-attacker-member | 1 |
| 1571013 | non-positive-damage | 1 |
exitCode=0
```

