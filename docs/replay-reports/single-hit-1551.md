STATUS: blocked
<!-- zc-report
{
  "version": 1,
  "task": "single-hit-1551",
  "mode": "candidate",
  "status": "promotion_blocked",
  "files": [],
  "stopGates": [
    {
      "id": "pack-raw-source",
      "state": "blocked",
      "reason": "B36 pack 的 sourceFiles 登记与当前 raw SHA/bytes 不一致，原样 CLI 在 loader 拒绝",
      "evidence": ["docs/replay-reports/single-hit-1551.md"],
      "marker": "RAW_SOURCE blocked expected=d2b643e1267ddfb340f832594856c17e86f086d788708ffd436031f3d1aa4ad5 actual=aa141d3e5ce2c043032ee2c854655fae5865589028ca0ee365fd1e2552795064"
    },
    {
      "id": "strict-null-policy",
      "state": "blocked",
      "reason": "原样 pack 仍声明 rejectOnModeled=[bodySize]，bodySize=modeled large 且 affectedRows=2682；未清门",
      "evidence": ["docs/replay-reports/single-hit-1551.md"],
      "marker": "STRICT_INPUT blocked bodySize affectedRows=2682"
    },
    {
      "id": "raw-battle-build",
      "state": "blocked",
      "reason": "B36/B13 raw build 都只有 1311/1571 两行，缺 1551 本人 build/skills/discs；不能用 battle 路径补默认面板",
      "evidence": ["docs/replay-reports/single-hit-1551.md"],
      "marker": "BATTLE_BUILD blocked B36=2/3 B13=2/3 missing=1551"
    },
    {
      "id": "recovered-team-build",
      "state": "passed",
      "reason": "现有 B36 pack 三人 config 与 loadout 完整，快照 bracketed-identical；build 已不是恢复包路径的停止门",
      "evidence": ["docs/replay-reports/single-hit-1551.md"],
      "marker": "RECOVERED_BUILD pass team=1551,1571,1311 alignment=bracketed-identical"
    },
    {
      "id": "observed-enemy-defense",
      "state": "passed",
      "reason": "B36/B13 enemy.defense 都是 observed，不是本轮停止门",
      "evidence": ["docs/replay-reports/single-hit-1551.md"],
      "marker": "ENEMY_DEFENSE pass B36=observed B13=observed value=952.7999877929688"
    },
    {
      "id": "target-owner",
      "state": "passed",
      "reason": "两场 1551 相关行均有 observed damage_owner_id=1551 且 attacker=Pyrois",
      "evidence": ["docs/replay-reports/single-hit-1551.md"],
      "marker": "OWNER pass B36=872/872 B13=774/774"
    },
    {
      "id": "clock",
      "state": "passed",
      "reason": "B36 countdown-inferred、B13 countdown-estimated 均按任务口径保留，不是本轮停止门",
      "evidence": ["docs/replay-reports/single-hit-1551.md"],
      "marker": "CLOCK pass B36=countdown-inferred B13=countdown-estimated"
    }
  ]
}
-->

# 佩洛伊斯(1551) · 2026-12-02/Battle 36 输入门 blocked 诊断

## 1. 结论与范围

- **STATUS: blocked**。首选 B36、次选 B13 的 raw 都已只读复核。对未恢复的 `--battle` 路径，主停止门是 **1551 本人 build 缺失**：两场 raw `teamOrder` 都是 Pyrois/Norma/Astra Yao 三人，但 `build` 只有 Astra Yao(1311)/Norma(1571) 两行，1551 的 build、skills、buildDiscs、buildDiscSubs 都为 **0 行**；不得补默认面板或默认 Lv12。
- 现成 `.zc/reconcile/build-recovery/exports/peloys-1551/pack` 对应首选 B36，**整队 build 门已经解除**：config 有 1551/1571/1311 三个槽位，loadout 有同一组三人，证据为 `bracketed-identical`、`consistentWithBattle=true`。因此不能再把“唯一主停门”写成恢复包的 build。
- 按限制只对原样恢复包执行了 **一次** 通用器，exit **1**。首个实际停止门是 `sourceFiles-sha256-mismatch`：loader 在实侧分组和引擎桥之前拒绝，未运行 Vitest 引擎桥。原样 pack 另仍声明 strict `rejectOnModeled=["bodySize"]`；本次未到达该层，不清门、不删 openGaps、不做派生 open-pack。
- **没有正式 selectedMoves/groups。** 每角色逐 moveId 的 `n`、`rowCalls`、实侧、虚侧、`ratio`、完整 `stateKey` 均为 **无（loader 前置拒绝，未生成）**，不是 0；组级 OPEN 的 `kind/missing/reason/rawEvidence` 也同样无，未伪造 `--check-open` 结果。
- owner、enemy defense、clock 都不是停止门。B36/B13 相关行 owner 分别 **872/872、774/774**；两场 defense 都是 observed；时钟分别 countdown-inferred/countdown-estimated。

## 2. build / raw 完整性 / provenance 输入门

| 门 | 判定 | 实测证据 |
|---|---|---|
| raw battle build | **blocked** | B36/B13 均 `build=2`、`buildDiscs=12`、`buildDiscSubs=48`，全部只属于 1311/1571；按 `agent_id=1551 OR member=Pyrois` 过滤，三类表分别都是 **0/0/0**。teamOrder 的三人顺序不能替代 build。 |
| B36 恢复包整队 build | **pass** | `CharacterConfig`：slot0=1551、slot1=1571、slot2=1311。loadout 三人齐全；`source.evidence.status=bracketed-identical`、`consistentWithBattle=true`，前后快照夹住 2026-12-02 12:45:40–12:50:04Z capture。 |
| 1551 恢复快照 | **observed snapshot，不补默认** | level=60、rank=6、awaken=6、skills=`[12,12,12,12,12,7,12]`、weapon=14158 level60 refine5； discs 为六个 `null`，即快照中的无盘状态，不是漏抄六件盘，也不是本工人补空面板。 |
| B36 raw build/save | **unproven，仅限原有两行** | raw `buildSource.alignment.status=unproven`、`consistentWithBattle=false`，reason=`no identical save snapshots bracketing the battle`。恢复包的 bracketed-identical 是独立 loadout 证据，不把 raw 原标签改写成 observed。 |
| B13 raw build/save | **两行 bracketed-identical，但仍缺 1551** | raw `buildSource.alignment.status=bracketed-identical`、`consistentWithBattle=true`；其 `stability.agents` 仅列 1311/1571，不能覆盖不在 build 的 1551。B36 pack 也不跨场复用到 B13。 |
| pack raw 完整性 | **blocked，CLI 首停门** | sourceFiles 期望 SHA=`d2b643e1267ddfb340f832594856c17e86f086d788708ffd436031f3d1aa4ad5`、bytes=`3412762`；当前 raw 实际 SHA=`aa141d3e5ce2c043032ee2c854655fae5865589028ca0ee365fd1e2552795064`、bytes=`3395992`，mtime=`2026-12-04 12:39:15.187865700 +0800`。没有改 sourceFiles 或 raw 来强行通过。 |
| strict nullPolicy | **blocked，独立保留门** | config `nullPolicy.rejectOnModeled=["bodySize"]`；EnemyConfig `bodySize="large"`，summary 标为 `modeled-assumption`、`affectedRows=2682`、`adapter may reject`。本次 CLI 在 SHA 层先停，未声称实际触发 bodySize 异常；既有 adapter 对 modeled reject 的代码门仍在。 |
| target owner | **pass** | B36 owner=1551 共 872 行、B13 共 774 行；两场相关行的 attacker 唯一值均为 `Pyrois`，不需要 attacker-member 反推。 |
| enemy defense | **pass** | 两场 `enemy.defense=952.7999877929688`、`defenseState=observed`。B36 source=`hits.def on the 5 hit(s) this enemy made`；B13 为 1 hit。没有用默认木桩值替代。 |
| clock | **pass** | B36 raw/replay=`countdown-inferred`；B13 raw=`countdown-estimated`。按任务口径记录，未将其误列为 build 阻塞。 |

机检标记：

`RAW_SOURCE blocked expected=d2b643e1267ddfb340f832594856c17e86f086d788708ffd436031f3d1aa4ad5 actual=aa141d3e5ce2c043032ee2c854655fae5865589028ca0ee365fd1e2552795064`  
`STRICT_INPUT blocked bodySize affectedRows=2682`  
`BATTLE_BUILD blocked B36=2/3 B13=2/3 missing=1551`  
`RECOVERED_BUILD pass team=1551,1571,1311 alignment=bracketed-identical`  
`ENEMY_DEFENSE pass B36=observed B13=observed value=952.7999877929688`  
`OWNER pass B36=872/872 B13=774/774`  
`CLOCK pass B36=countdown-inferred B13=countdown-estimated`

## 3. 相关 raw 行逐列 nonempty/total

筛选口径与任务一致：`damage_owner_id=1551 OR attacker="Pyrois"`。两场中这两个条件命中同一组行；没有按 skill_id 前缀归属。B36 全场 `hits=2682`、相关 **872** 行；B13 全场 `hits=2611`、相关 **774** 行。nonempty 只排除 `null/undefined/""`，合法数值 0 不排除。

| raw 列 | B36 nonempty/total | B13 nonempty/total |
|---|---:|---:|
| damage_owner_id | 872/872 | 774/774 |
| attacker | 872/872 | 774/774 |
| damage | 872/872 | 774/774 |
| hit_split | 872/872 | 774/774 |
| crit | 872/872 | 774/774 |
| during_stun | 872/872 | 774/774 |
| effective_def | 872/872 | 774/774 |
| def_multiplier | 872/872 | 774/774 |
| dmg_bonus_multiplier | 872/872 | 774/774 |
| dmg_taken_multiplier | 872/872 | 774/774 |
| res_multiplier | 872/872 | 774/774 |
| final_multiplier | 872/872 | 774/774 |
| skill_id | **870/872** | **770/774** |

B36 的 2 行、B13 的 4 行 null `skill_id` 保持 unknown，不改记 moveId=0。上述计数只证明实侧 raw 列可用，**不产生正式组、不证明引擎同态，也不抵消 pack raw 完整性或 strict 门**。

## 4. 实际命令、exit code 与错误尾部

### 租约

```bash
node scripts/zc.mjs claim docs/replay-reports/single-hit-1551.md
# exitCode=0
# 已认领 1 个文件（车道 49beaf25-1c2，TTL 90 分）
```

### 只读 raw/pack 审计

使用 `node --input-type=module` 导入既有 `decodeTable`，读取两场 raw 与 pack 五文件；没有调用 `reconcile/runEngineBridge`，没有新写恢复生成器。命令 exit **0**。实测摘要：

```text
B36 hits=2682 related=872 owner1551=872 attacker=Pyrois skill_id=870/872
B13 hits=2611 related=774 owner1551=774 attacker=Pyrois skill_id=770/774
B36 build=2 buildDiscs=12 buildDiscSubs=48 pyroisBuild=0 pyroisDiscs=0 pyroisDiscSubs=0
B13 build=2 buildDiscs=12 buildDiscSubs=48 pyroisBuild=0 pyroisDiscs=0 pyroisDiscSubs=0
pack team=1551,1571,1311 snapshot=bracketed-identical consistentWithBattle=true rejectOnModeled=bodySize
exitCode=0
```

### 当前 raw 完整性

```bash
stat --printf='path=%n\nbytes=%s\nmtime=%y\n' "/mnt/f/3.2/Combat Logs/2026-12-02/Battle 36/combat-log.json"
sha256sum "/mnt/f/3.2/Combat Logs/2026-12-02/Battle 36/combat-log.json"
```

```text
bytes=3395992
mtime=2026-12-04 12:39:15.187865700 +0800
aa141d3e5ce2c043032ee2c854655fae5865589028ca0ee365fd1e2552795064  /mnt/f/3.2/Combat Logs/2026-12-02/Battle 36/combat-log.json
exitCode=0
```

### 唯一一次原样通用器

```bash
node scripts/single-hit-reconcile.mjs --pack .zc/reconcile/build-recovery/exports/peloys-1551/pack --agents 1551 --top 3 --json .zc/reconcile/1551-b36.single-hit.json --markdown .zc/reconcile/1551-b36.single-hit.md
```

错误尾部原样保留；exit **1**，未传 `--check` / `--check-open`：

```text
--pack sourceFiles-sha256-mismatch: /mnt/f/3.2/Combat Logs/2026-12-02/Battle 36/combat-log.json expected=d2b643e1267ddfb340f832594856c17e86f086d788708ffd436031f3d1aa4ad5 actual=aa141d3e5ce2c043032ee2c854655fae5865589028ca0ee365fd1e2552795064
node scripts/single-hit-reconcile.mjs --battle <日期/场次> --agents <逗号ID> [--top N | --moves <列表>] [--check] [--check-open] [--json <路径>] [--markdown <路径>]
node scripts/single-hit-reconcile.mjs --pack <路径> --agents <逗号ID> [--top N | --moves <列表>]
exitCode=1
```

失败发生在 `loadSource→sourceFilesRawForPack`，因此没有 `1551-b36.single-hit.json/md` 正式产物，没有引擎 stderr，也没有 ratio。B13 未再跑 battle CLI；通用器没有“不改包、不删 gap”的 open-gaps 参数，本轮不重复重跑。

## 5. 已检查路径

- 既有口径与实现：`docs/replay-reports/single-hit-harness.md`、`single-hit-1261.md`、`single-hit-recovered-1191-1501-1671.md`、`single-hit-1521.md`；`scripts/lib/single-hit-reconcile.mjs`、`src/scripts/__tests__/singleHitReconcile.test.ts`、`src/composables/runReplayAdapter.ts`、`scripts/lib/zc-report-gates.mjs`。
- B36 raw：`/mnt/f/3.2/Combat Logs/2026-12-02/Battle 36/combat-log.json`。
- B13 raw：`/mnt/f/3.2/Combat Logs/2026-11-24/Battle 13/combat-log.json`。
- 恢复导出根：`.zc/reconcile/build-recovery/exports`；现有角色目录为 ellen-1191、airei-1501、xixifu-1521、peloys-1551、secilia-1671。
- 1551 pack 五文件：`calculator-config.json`、`calculator-replay.json`、`loadout-snapshot.json`、`summary.json`、`summary.md`，均位于 `.zc/reconcile/build-recovery/exports/peloys-1551/pack`。

## 6. 未做项 / 下一步

- 未修改任何 `src/`、`scripts/`、既有测试、raw、恢复包、coverage 或其他报告；未新写恢复生成器，未补默认面板/Lv12，未清 strict 门，未反拟合，未跑全量 verify/check:full，未 commit/push。只写本报告。
- 下一步由恢复线处理 **B36 pack 与当前 raw 的 sourceFiles 漂移**：先确认当前 raw 的来源与漂移语义，再用既有恢复流程刷新一致的包/raw 证据；不能只手改 SHA 放行。strict `bodySize` 也需由证据解除，不能复制旧报告的 openGaps 派生 config 清门。
- 若改走 raw `--battle`，B36 或 B13 都必须先补当局 1551 的完整 build/skills/discs 证据；B13 不能借用只证明 B36 的 loadout。门闭合前不生成逐 moveId 组，不把“无组”写成 0 组闭合或有限 ratio。
