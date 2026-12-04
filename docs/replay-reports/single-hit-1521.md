STATUS: blocked
<!-- zc-report
{
  "version": 1,
  "task": "single-hit-1521",
  "mode": "candidate",
  "status": "promotion_blocked",
  "files": [],
  "stopGates": [
    {
      "id": "complete-team-input",
      "state": "blocked",
      "reason": "Secilia(1671) build/slot 缺失，整队仅 2/3，不能补默认队友",
      "evidence": [
        "docs/replay-reports/single-hit-1521.md"
      ],
      "marker": "TEAM_BUILD blocked raw=1/3 pack=2/3 missing=1671"
    },
    {
      "id": "pack-raw-source",
      "state": "blocked",
      "reason": "sourceFiles 登记与当前 raw SHA/bytes 不一致",
      "evidence": [
        "docs/replay-reports/single-hit-1521.md"
      ],
      "marker": "RAW_SOURCE blocked expected=48f488e736954a08f3e917416aec5e2c81e03c34a5edbbba394bbda3cb38c2fe actual=f8d21ca7751f3758d613ebb2259199ce8dd02c5d7363a4a6901fb9b2e853db4b"
    },
    {
      "id": "observed-enemy-defense",
      "state": "blocked",
      "reason": "enemy.defense=derived，不满足本任务 observed 输入门",
      "evidence": [
        "docs/replay-reports/single-hit-1521.md"
      ],
      "marker": "ENEMY_DEFENSE blocked state=derived value=952.8"
    }
  ]
}
-->

# 希希芙(1521) · 2026-11-30/Battle 10 输入门 blocked 诊断

## 1. 结论与范围

- **STATUS: blocked**。已有 `xixifu-1521` 恢复包不能直接复用为完整整队包：raw build **1/3**，pack `CharacterConfig` / replay team / loadout 均 **2/3**；缺 Secilia(1671) 的 build 与 slot 2 配置。Dialyn(1481) 虽被恢复到包中，但 loadout 总体 `status=unproven`，不升级为 observed 同局配装。
- 另有三个独立输入门未闭合：enemy defense 为 **derived**；pack `sourceFiles` 与当前 raw **SHA/bytes 不符**；strict `rejectOnModeled` 仍含 **bodySize/level**。时钟 countdown-inferred 按任务口径通过；目标 owner 通过。
- 只用既有公开 `collectRealityGroups` 提取实侧：Top 3 = **1521006 / 1521012 / 1521013**，共 **16 组 / 111 行**；闭合 **0**，实侧输入门诊断 OPEN **16**，finite ratio **0**，null ratio **16**。正式引擎组 **0**；未运行单发 CLI，OPEN 不是引擎失败。
- 所有虚侧与 ratio 均为 `null`，没有反拟合公式、补默认队友、清空 strict 门或调用私有求解器。可复现证据：[1521-b10-input-gate.json](../../.zc/reconcile/1521-b10-input-gate.json)。

## 2. 输入门与 identity / build / enemy / clock provenance

| 门 | 判定 | 实测证据 |
|---|---|---|
| 整队 build / 身份 | **blocked** | raw `teamOrder=Cissia/Dialyn/Secilia` 3 人；raw build 仅 1521 一行。pack config、replay team、loadout 均只有 1521/1481；1671 不在其中。Secilia raw `damage_owner_id=1671` **699** 行且 support `identity.status=observed`，但 `buildObserved=false`，在场证据不补 build/slot。 |
| build/save | **unproven（整队）** | raw 1521 `buildSource.alignment.status=bracketed-identical`、consistent=true，仅覆盖 raw build 的 1521；pack loadout `status=unproven`、consistent=false，reason=`nearest before/after snapshots differ for at least one battle agent`。不标整队同配装。 |
| pack raw 完整性 | **blocked** | sourceFiles expected sha256=`48f488e736954a08f3e917416aec5e2c81e03c34a5edbbba394bbda3cb38c2fe`、bytes=2080054；当前 actual sha256=`f8d21ca7751f3758d613ebb2259199ce8dd02c5d7363a4a6901fb9b2e853db4b`、bytes=2084583。若跑 --pack 会先触发 `sourceFiles-sha256-mismatch`；本次未运行 CLI。 |
| enemy defense | **blocked（observed 门）** | `enemy.defense=952.8`，`defenseState=derived`；source=`largest hits.effective_def ... upper bound`。逐行 `effective_def=1789/1789` 可供实侧分组，但不把派生基数改称 observed。 |
| strict nullPolicy | **blocked** | `rejectOnModeled=["bodySize","level"]`，两者 openGaps affectedRows 均 1789；replay openGaps=28。未清空、未旁路。 |
| clock | **pass** | raw/replay 均 `countdown-inferred`，duration=185.3s；任务明确允许，故不是阻塞项。 |
| target owner | **pass** | `ownerIdPresent=1789/1789`、legacyOwnerNull=0；1521 candidates=814。owner 分布 1521=814、1481=276、1671=699；16/16 入选组均 `observed:damage_owner_id`。 |

raw 路径：`/mnt/f/3.2/Combat Logs/2026-11-30/Battle 10/combat-log.json`。已检查的恢复证据路径完整记录在 JSON `checkedPaths`，包括 `exports/xixifu-1521/pack` 五文件、`fixture/support/reconcile/save-probe/export.stdout` 及既有 recovered 报告。

```text
TEAM_BUILD blocked raw=1/3 pack=2/3 missing=1671
RAW_SOURCE blocked expected=48f488e736954a08f3e917416aec5e2c81e03c34a5edbbba394bbda3cb38c2fe actual=f8d21ca7751f3758d613ebb2259199ce8dd02c5d7363a4a6901fb9b2e853db4b
ENEMY_DEFENSE blocked state=derived value=952.8
```

## 3. 实侧逐 moveId / 每组诊断

口径：n=命中行数，rowCalls=Σhit_split，实侧=Σdamage/Σhit_split；虚侧/比率未算即 `null`。每行 OPEN 均为 `kind=missing-seam`；missing=`engine.input.completeTeamBuild.Secilia1671 + engine.input.observedEnemyDefense + engine.input.packRawSourceSha256 + engine.strictNullPolicy.bodySize+level`；reason 同为“输入门未满足，未运行引擎：Secilia(1671) build/slot 缺失，enemy.defense=derived，pack 原始日志 SHA/bytes 已漂移，rejectOnModeled 仍含 bodySize/level；不补默认队友、不清空 strict 门。”。

| 组 | moveId | n | rowCalls | 实侧/rowCall | 虚侧 | ratio | 完整 stateKey | OPEN raw 列 nonempty/total |
|---|---|---:|---:|---:|---|---|---|---|
| 0 | 1521006 | 24 | 7.999920 | 1385467.8546785463 | null | null | `{"crit":true,"stunned":true,"stunMultiplier":2.25,"effectiveDefense":343.536,"defMultiplier":0.6979999,"damageBonusMultiplier":2.93,"damageTakenMultiplier":1,"resistanceMultiplier":1.2,"finalMultiplier":1,"critMultiplier":3.766}` | skill_id=24/24; damage_owner_id=24/24; attacker=24/24; damage=24/24; hit_split=24/24; crit=24/24; during_stun=24/24; stun_multiplier=24/24; effective_def=24/24; def_multiplier=24/24; dmg_bonus_multiplier=24/24; dmg_taken_multiplier=24/24; res_multiplier=24/24; final_multiplier=24/24; crit_multiplier=24/24 |
| 1 | 1521006 | 3 | 0.999990 | 1385467.8546785468 | null | null | `{"crit":true,"stunned":true,"stunMultiplier":2.25,"effectiveDefense":343.536,"defMultiplier":0.6979999,"damageBonusMultiplier":2.93,"damageTakenMultiplier":1,"resistanceMultiplier":1.2,"finalMultiplier":1,"critMultiplier":3.7659998}` | skill_id=3/3; damage_owner_id=3/3; attacker=3/3; damage=3/3; hit_split=3/3; crit=3/3; during_stun=3/3; stun_multiplier=3/3; effective_def=3/3; def_multiplier=3/3; dmg_bonus_multiplier=3/3; dmg_taken_multiplier=3/3; res_multiplier=3/3; final_multiplier=3/3; crit_multiplier=3/3 |
| 2 | 1521006 | 3 | 0.999990 | 1275099.7509975098 | null | null | `{"crit":true,"stunned":true,"stunMultiplier":2.25,"effectiveDefense":343.536,"defMultiplier":0.6979999,"damageBonusMultiplier":2.93,"damageTakenMultiplier":1,"resistanceMultiplier":1.2,"finalMultiplier":1,"critMultiplier":3.466}` | skill_id=3/3; damage_owner_id=3/3; attacker=3/3; damage=3/3; hit_split=3/3; crit=3/3; during_stun=3/3; stun_multiplier=3/3; effective_def=3/3; def_multiplier=3/3; dmg_bonus_multiplier=3/3; dmg_taken_multiplier=3/3; res_multiplier=3/3; final_multiplier=3/3; crit_multiplier=3/3 |
| 3 | 1521006 | 3 | 0.999990 | 1093933.9393393933 | null | null | `{"crit":true,"stunned":true,"stunMultiplier":2.25,"effectiveDefense":343.536,"defMultiplier":0.6979999,"damageBonusMultiplier":2.45,"damageTakenMultiplier":1,"resistanceMultiplier":1.2,"finalMultiplier":1,"critMultiplier":3.766}` | skill_id=3/3; damage_owner_id=3/3; attacker=3/3; damage=3/3; hit_split=3/3; crit=3/3; during_stun=3/3; stun_multiplier=3/3; effective_def=3/3; def_multiplier=3/3; dmg_bonus_multiplier=3/3; dmg_taken_multiplier=3/3; res_multiplier=3/3; final_multiplier=3/3; crit_multiplier=3/3 |
| 4 | 1521006 | 3 | 0.999990 | 615765.1576515764 | null | null | `{"crit":true,"stunned":false,"stunMultiplier":null,"effectiveDefense":343.536,"defMultiplier":0.6979999,"damageBonusMultiplier":2.93,"damageTakenMultiplier":1,"resistanceMultiplier":1.2,"finalMultiplier":1,"critMultiplier":3.766}` | skill_id=3/3; damage_owner_id=3/3; attacker=3/3; damage=3/3; hit_split=3/3; crit=3/3; during_stun=3/3; stun_multiplier=0/3; effective_def=3/3; def_multiplier=3/3; dmg_bonus_multiplier=3/3; dmg_taken_multiplier=3/3; res_multiplier=3/3; final_multiplier=3/3; crit_multiplier=3/3 |
| 5 | 1521006 | 3 | 0.999990 | 607590.075900759 | null | null | `{"crit":true,"stunned":false,"stunMultiplier":null,"effectiveDefense":343.536,"defMultiplier":0.6979999,"damageBonusMultiplier":2.93,"damageTakenMultiplier":1,"resistanceMultiplier":1.2,"finalMultiplier":1,"critMultiplier":3.716}` | skill_id=3/3; damage_owner_id=3/3; attacker=3/3; damage=3/3; hit_split=3/3; crit=3/3; during_stun=3/3; stun_multiplier=0/3; effective_def=3/3; def_multiplier=3/3; dmg_bonus_multiplier=3/3; dmg_taken_multiplier=3/3; res_multiplier=3/3; final_multiplier=3/3; crit_multiplier=3/3 |
| 6 | 1521006 | 3 | 0.999990 | 461317.61317613174 | null | null | `{"crit":true,"stunned":false,"stunMultiplier":null,"effectiveDefense":343.536,"defMultiplier":0.6979999,"damageBonusMultiplier":2.42,"damageTakenMultiplier":1,"resistanceMultiplier":1.2,"finalMultiplier":1,"critMultiplier":3.416}` | skill_id=3/3; damage_owner_id=3/3; attacker=3/3; damage=3/3; hit_split=3/3; crit=3/3; during_stun=3/3; stun_multiplier=0/3; effective_def=3/3; def_multiplier=3/3; dmg_bonus_multiplier=3/3; dmg_taken_multiplier=3/3; res_multiplier=3/3; final_multiplier=3/3; crit_multiplier=3/3 |
| 7 | 1521012 | 12 | 1.125000 | 1403818.6666666667 | null | null | `{"crit":true,"stunned":true,"stunMultiplier":2.25,"effectiveDefense":343.536,"defMultiplier":0.6979999,"damageBonusMultiplier":2.03,"damageTakenMultiplier":1,"resistanceMultiplier":1.2,"finalMultiplier":1,"critMultiplier":3.766}` | skill_id=12/12; damage_owner_id=12/12; attacker=12/12; damage=12/12; hit_split=12/12; crit=12/12; during_stun=12/12; stun_multiplier=12/12; effective_def=12/12; def_multiplier=12/12; dmg_bonus_multiplier=12/12; dmg_taken_multiplier=12/12; res_multiplier=12/12; final_multiplier=12/12; crit_multiplier=12/12 |
| 8 | 1521012 | 10 | 1.000000 | 1385184 | null | null | `{"crit":true,"stunned":true,"stunMultiplier":2.25,"effectiveDefense":343.536,"defMultiplier":0.6979999,"damageBonusMultiplier":2.03,"damageTakenMultiplier":1,"resistanceMultiplier":1.2,"finalMultiplier":1,"critMultiplier":3.716}` | skill_id=10/10; damage_owner_id=10/10; attacker=10/10; damage=10/10; hit_split=10/10; crit=10/10; during_stun=10/10; stun_multiplier=10/10; effective_def=10/10; def_multiplier=10/10; dmg_bonus_multiplier=10/10; dmg_taken_multiplier=10/10; res_multiplier=10/10; final_multiplier=10/10; crit_multiplier=10/10 |
| 9 | 1521012 | 8 | 0.875000 | 1237849.142857143 | null | null | `{"crit":true,"stunned":true,"stunMultiplier":2.25,"effectiveDefense":343.536,"defMultiplier":0.6979999,"damageBonusMultiplier":1.79,"damageTakenMultiplier":1,"resistanceMultiplier":1.2,"finalMultiplier":1,"critMultiplier":3.766}` | skill_id=8/8; damage_owner_id=8/8; attacker=8/8; damage=8/8; hit_split=8/8; crit=8/8; during_stun=8/8; stun_multiplier=8/8; effective_def=8/8; def_multiplier=8/8; dmg_bonus_multiplier=8/8; dmg_taken_multiplier=8/8; res_multiplier=8/8; final_multiplier=8/8; crit_multiplier=8/8 |
| 10 | 1521012 | 6 | 0.500000 | 1012144 | null | null | `{"crit":true,"stunned":true,"stunMultiplier":2.25,"effectiveDefense":343.536,"defMultiplier":0.6979999,"damageBonusMultiplier":1.55,"damageTakenMultiplier":1,"resistanceMultiplier":1.2,"finalMultiplier":1,"critMultiplier":3.766}` | skill_id=6/6; damage_owner_id=6/6; attacker=6/6; damage=6/6; hit_split=6/6; crit=6/6; during_stun=6/6; stun_multiplier=6/6; effective_def=6/6; def_multiplier=6/6; dmg_bonus_multiplier=6/6; dmg_taken_multiplier=6/6; res_multiplier=6/6; final_multiplier=6/6; crit_multiplier=6/6 |
| 11 | 1521012 | 4 | 0.500000 | 931520 | null | null | `{"crit":true,"stunned":true,"stunMultiplier":2.25,"effectiveDefense":343.536,"defMultiplier":0.6979999,"damageBonusMultiplier":1.55,"damageTakenMultiplier":1,"resistanceMultiplier":1.2,"finalMultiplier":1,"critMultiplier":3.4659998}` | skill_id=4/4; damage_owner_id=4/4; attacker=4/4; damage=4/4; hit_split=4/4; crit=4/4; during_stun=4/4; stun_multiplier=4/4; effective_def=4/4; def_multiplier=4/4; dmg_bonus_multiplier=4/4; dmg_taken_multiplier=4/4; res_multiplier=4/4; final_multiplier=4/4; crit_multiplier=4/4 |
| 12 | 1521013 | 15 | 2.142900 | 3445688.0862382753 | null | null | `{"crit":true,"stunned":true,"stunMultiplier":2.25,"effectiveDefense":343.536,"defMultiplier":0.6979999,"damageBonusMultiplier":2.03,"damageTakenMultiplier":1,"resistanceMultiplier":1.2,"finalMultiplier":1,"critMultiplier":3.766}` | skill_id=15/15; damage_owner_id=15/15; attacker=15/15; damage=15/15; hit_split=15/15; crit=15/15; during_stun=15/15; stun_multiplier=15/15; effective_def=15/15; def_multiplier=15/15; dmg_bonus_multiplier=15/15; dmg_taken_multiplier=15/15; res_multiplier=15/15; final_multiplier=15/15; crit_multiplier=15/15 |
| 13 | 1521013 | 7 | 1.000020 | 3445688.0862382757 | null | null | `{"crit":true,"stunned":true,"stunMultiplier":2.25,"effectiveDefense":343.536,"defMultiplier":0.6979999,"damageBonusMultiplier":2.03,"damageTakenMultiplier":1,"resistanceMultiplier":1.2,"finalMultiplier":1,"critMultiplier":3.7659998}` | skill_id=7/7; damage_owner_id=7/7; attacker=7/7; damage=7/7; hit_split=7/7; crit=7/7; during_stun=7/7; stun_multiplier=7/7; effective_def=7/7; def_multiplier=7/7; dmg_bonus_multiplier=7/7; dmg_taken_multiplier=7/7; res_multiplier=7/7; final_multiplier=7/7; crit_multiplier=7/7 |
| 14 | 1521013 | 6 | 0.857160 | 3038317.233655327 | null | null | `{"crit":true,"stunned":true,"stunMultiplier":2.25,"effectiveDefense":343.536,"defMultiplier":0.6979999,"damageBonusMultiplier":1.79,"damageTakenMultiplier":1,"resistanceMultiplier":1.2,"finalMultiplier":1,"critMultiplier":3.766}` | skill_id=6/6; damage_owner_id=6/6; attacker=6/6; damage=6/6; hit_split=6/6; crit=6/6; during_stun=6/6; stun_multiplier=6/6; effective_def=6/6; def_multiplier=6/6; dmg_bonus_multiplier=6/6; dmg_taken_multiplier=6/6; res_multiplier=6/6; final_multiplier=6/6; crit_multiplier=6/6 |
| 15 | 1521013 | 1 | 0.142860 | 3061332.7733445335 | null | null | `{"crit":true,"stunned":true,"stunMultiplier":2.25,"effectiveDefense":343.536,"defMultiplier":0.6979999,"damageBonusMultiplier":1.91,"damageTakenMultiplier":1,"resistanceMultiplier":1.2,"finalMultiplier":1,"critMultiplier":3.766}` | skill_id=1/1; damage_owner_id=1/1; attacker=1/1; damage=1/1; hit_split=1/1; crit=1/1; during_stun=1/1; stun_multiplier=1/1; effective_def=1/1; def_multiplier=1/1; dmg_bonus_multiplier=1/1; dmg_taken_multiplier=1/1; res_multiplier=1/1; final_multiplier=1/1; crit_multiplier=1/1 |

分布：`1521006=7组`、`1521012=5组`、`1521013=4组`；`ratio=null 16/16`，`finite=0`，闭合=0，OPEN=16（仅输入门诊断）。非失衡组的 `stun_multiplier=0/n` 是未采/不适用，不补数值 0；入选组均暴击，故 `crit_multiplier=n/n`。

## 4. 全场 raw 列与拒绝项

| raw 列 | nonempty/total | raw 列 | nonempty/total |
|---|---:|---|---:|
| skill_id | 1497/1789 | damage_owner_id | 1789/1789 |
| attacker | 1789/1789 | damage | 1789/1789 |
| hit_split | 1789/1789 | crit | 1789/1789 |
| during_stun | 1789/1789 | stun_multiplier | 745/1789 |
| effective_def | 1789/1789 | def_multiplier | 1789/1789 |
| dmg_bonus_multiplier | 1789/1789 | dmg_taken_multiplier | 1789/1789 |
| res_multiplier | 1789/1789 | final_multiplier | 1789/1789 |
| crit_multiplier | 1774/1789 | crit_raw | 1789/1789 |
| atk | 1789/1789 | crit_rate_pct | 0/1789 |
| added_damage | 0/1789 | castMoveId | 0/1789 |
| fullActionBounds | 0/1789 | hit_modifier_sources | 0/1789 |
| attacker_hp_pct | 0/1789 |  |  |

`crit_rate_pct/added_damage/castMoveId/fullActionBounds/hit_modifier_sources/attacker_hp_pct` 均 0/1789，不补 0 参与状态猜测。入选之外的拒绝项原样保留：

| moveId | reason | 行数 |
|---|---|---:|
| unknown | null-skill_id | 224 |
| 1521001 | unreviewed-fusion-candidate | 30 |
| 1521008 | unreviewed-fusion-candidate | 84 |
| 1521009 | unreviewed-fusion-candidate | 75 |
| 1521004 | unreviewed-fusion-candidate | 42 |
| 1521002 | unreviewed-fusion-candidate | 62 |
| 1521003 | unreviewed-fusion-candidate | 20 |
| 1521006 | unsupported-direct-multiplier:windswept_taken_multiplier | 27 |
| 1521013 | unsupported-direct-multiplier:windswept_taken_multiplier | 27 |
| anomaly | null-or-zero-hit_split | 7 |
| 1521014 | unsupported-direct-multiplier:windswept_taken_multiplier | 24 |
| 1521018 | unsupported-direct-multiplier:windswept_taken_multiplier | 11 |

## 5. 实际命令、exit code 与复现

```bash
node scripts/zc.mjs claim docs/replay-reports/single-hit-1521.md
# exitCode=0；已认领 1 个文件（车道 480f065c-7a8）
```

只读结构化提取使用 Node 导入既有 `scripts/lib/single-hit-reconcile.mjs` 的 `collectRealityGroups/decodeTable`，并读取 raw、config、replay、loadout/support；未调用 `reconcile/runEngineBridge`。证据 JSON 保存全部组、完整 rawEvidence、provenance 和 checkedPaths。独立回查命令及输出见第 6 节。

**未执行** `node scripts/single-hit-reconcile.mjs ...`，所以没有单发 exit code，也没有 `--check-open` 的第一次/第二次结果；这是输入门主动阻断，不是漏跑。未跑全量 verify/check:full。

## 6. 验证输出

```bash
node --input-type=module <<'NODE'
# 只读 evidence + raw；逐 moveId/stateKey 过滤可审行，独立重算 n、Σhit_split、Σdamage/Σhit_split，
# 并断言 15 个 OPEN raw 列 nonempty/total、owner/clock/build/defense 门及 sourceFiles SHA 漂移。
NODE
```

```text
{"file":".zc/reconcile/1521-b10-input-gate.json","roles":["1521"],"moves":["1521/1521006","1521/1521012","1521/1521013"],"groups":16,"rawRows":111,"closed":0,"open":16,"finiteRatio":0,"nullRatio":16,"identity":"814/1789","ownerId":"1789/1789","teamBuild":"raw=1/3 pack=2/3 missing=1671","defense":"derived","clock":"countdown-inferred","rawSourceShaMatched":false,"assertions":"PASS"}
exitCode=0
```

校验实测 **16/16 组、111/111 行、240/240 个逐组 raw 列计数**全部通过；未调用引擎桥。结构断言首次因校验正则误把 7 位 moveId 写成 8 位而 exitCode=1（匹配 0≠16），未改报告数据；只修正只读断言后 exitCode=0：`STATUS/zc-report/stopGateMarkers=3/3/groupRows=16/16/rawEvidenceCells=240/240` 全部 PASS。

## 7. 未做项 / 下一步

- 未修改任何 `src/`、`scripts/`、既有测试、恢复包、coverage 或其他报告；未 commit/push。只写本报告与指定 `.zc/reconcile/1521-b10-input-gate.json`。
- 下一步需要已有恢复线提供**同一场 Battle 10 的 Secilia(1671) 完整 build + slot 2 配置**；先归因当前 raw 与 pack 登记版本的漂移，再重新导出/绑定经验证的同一 raw，**不得只改 SHA 求绿**。防御要补 observed 证据，strict bodySize/level 也要由证据解除，不能靠清空门。
- 在这些门闭合前，不应为了 ratio 使用当前两人包或 raw 单人 build；本轮没有“同配装已证实”结论。
