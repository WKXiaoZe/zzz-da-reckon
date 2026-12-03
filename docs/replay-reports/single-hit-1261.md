STATUS: done
<!-- zc-report
{
  "version": 1,
  "task": "single-hit-1261",
  "mode": "production",
  "status": "production_ready",
  "files": [
    "docs/replay-reports/single-hit-1261.md"
  ],
  "stopGates": []
}
-->

# 简(1261) · 2026-12-03/Battle 42 unproven 诊断单发

## 1. 结论与范围

- 只选简(1261)；样本为 `2026-12-03/Battle 42`。raw `teamOrder` 实测顺序为 1651/1171/1261（成员集合与任务给定 1651/1261/1171 相同），1261 在 slot 2；不把任务描述顺序改写成实测顺序。
- 自动 Top 3 为 `1261013 / 1261024 / 1261031`，招式覆盖 **3/3**；共 **6 组**，闭合 **0**，`systematic-open` **6**。六组 OPEN 均为 `engine-direct-row-count=0`，没有 ratio；这些是诊断候选结果，不是伤害公式已闭合。
- **buildAlignment=unproven**。build/save 未证明属于当局，不标同配装，不标 ✅；工具 JSON 的 `engine.buildAlignment=unavailable` 原样保留，未改写输出。
- 所有实侧数值、状态与 `systematic-open` 均直接读取工具 JSON；未手算 ratio，未调公式。

## 2. 命令与输出

```bash
node scripts/single-hit-reconcile.mjs --battle "2026-12-03/Battle 42" --agents 1261 --top 3 --json .zc/reconcile/1261-b42.single-hit.json --markdown .zc/reconcile/1261-b42.single-hit.md
```

退出码 `0`；未传 `--check`。产物：[JSON](../../.zc/reconcile/1261-b42.single-hit.json)、[Markdown](../../.zc/reconcile/1261-b42.single-hit.md)。

## 3. identity / build / 防御 provenance

| 项 | 证据 |
|---|---|
| identityGate | `candidates=47`；`hitCount=227`；`ownerIdPresent=226`；`legacyOwnerNull=1`；`attackerMemberResolved=0`；身份拒绝 `unmatched-attacker-member=1`。未触发 legacy-owner blocked。 |
| 入选组身份 | 6/6 组均为 `identityBasis=observed:damage_owner_id`，只表示 owner 列直接归属，不表示配装已对齐。 |
| build/save | raw `buildSource.kind=save`；sha256=`3be76f70da19b14dbb8dcfb503dc33cd8aa0ead6f478b0e628c402dda9e7f0e2`；`alignment.status=unproven`、`consistentWithBattle=false`、reason=`no identical save snapshots bracketing the battle`。故本报告 buildAlignment 统一记为 **unproven**。 |
| 工具标签边界 | JSON `engine.buildAlignment=unavailable`；raw `capability.entries[build.alignment].state=unavailable`、`source=unproven`。`teamAvailable=true`、`buildRowCount=3` 只表示夹具三行可用，不证明同局配装。技能等级、C3/C5 与线性缩放的 observed/derived 字段标签也不抵消 save 未证。 |
| 防御 | raw `$.enemy.defense=952.7999877929688`；`defenseState=observed`；`defenseSource=hits.def on the 1 hit(s) this enemy made: its own DEF panel`。逐组 `effective_def` / `def_multiplier` 直接取 raw hits，未使用默认木桩值或手算反推。 |

raw 路径：`/mnt/f/3.2/Combat Logs/2026-12-03/Battle 42/combat-log.json`。

## 4. 三招与全部候选组

`—` 对应 JSON `null`，不是 0。六组均非失衡；闭合组为 0。

| JSON 组 | move | crit / stun | n | rowCalls | 实战/rowCall | 引擎/rowCall | ratio | 状态 / 缺口 |
|---|---|---|---:|---:|---:|---:|---:|---|
| `$.groups[0]` | 1261013 | false / false | 3 | 0.700000 | 10554.285714285716 | — | — | systematic-open；engine-direct-row-count=0 |
| `$.groups[1]` | 1261013 | true / false | 1 | 0.300000 | 20553.333333333336 | — | — | systematic-open；engine-direct-row-count=0 |
| `$.groups[2]` | 1261024 | false / false | 6 | 0.9000000000000001 | 23018.888888888887 | — | — | systematic-open；engine-direct-row-count=0 |
| `$.groups[3]` | 1261024 | false / false | 1 | 0.100000 | 22460 | — | — | systematic-open；engine-direct-row-count=0 |
| `$.groups[4]` | 1261031 | false / false | 9 | 0.826531 | 60084.860700929545 | — | — | systematic-open；engine-direct-row-count=0 |
| `$.groups[5]` | 1261031 | true / false | 2 | 0.17347 | 117046.17513114659 | — | — | systematic-open；engine-direct-row-count=0 |

## 5. 每个 OPEN 的执行通道与 raw 证据

下列 `$.hits.rows[i]` 均按 raw `$.hits.columns` 与字典解码，行号从 0 开始。`engine-direct-row-count=0` 表示引擎自动循环的 `damagePoolRows` 中没有对应唯一直伤执行行，所以没有该 move 的 `perDamage` 通道；不据此猜测融合或未建模原因。

### `$.groups[0]` · 1261013 · crit=false

- 缺执行通道：`direct-2-1261013`；`engineRowId=null`、`enginePerRowCall=null`。
- raw 行：`$.hits.rows[119,121,122]`；`n=3`，三行 damage/hit_split 均为正。
- raw nonempty：`damage_owner_id=3/3`；`skill_id=3/3`；`damage=3/3`；`hit_split=3/3`；`crit=3/3`；`during_stun=3/3`；`effective_def=3/3`；`def_multiplier=3/3`；`dmg_bonus_multiplier=3/3`；`dmg_taken_multiplier=3/3`；`res_multiplier=3/3`；`final_multiplier=3/3`。

### `$.groups[1]` · 1261013 · crit=true

- 缺执行通道：`direct-2-1261013`；`engineRowId=null`、`enginePerRowCall=null`。
- raw 行：`$.hits.rows[120]`；`n=1`，damage/hit_split 均为正。
- raw nonempty：`damage_owner_id=1/1`；`skill_id=1/1`；`damage=1/1`；`hit_split=1/1`；`crit=1/1`；`crit_multiplier=1/1`；`during_stun=1/1`；`effective_def=1/1`；`def_multiplier=1/1`；`dmg_bonus_multiplier=1/1`；`dmg_taken_multiplier=1/1`；`res_multiplier=1/1`；`final_multiplier=1/1`。

### `$.groups[2]` · 1261024 · crit=false

- 缺执行通道：`direct-2-1261024`；`engineRowId=null`、`enginePerRowCall=null`。
- raw 行：`$.hits.rows[68,69,70,71,72,73]`；`n=6`，六行 damage/hit_split 均为正。
- raw nonempty：`damage_owner_id=6/6`；`skill_id=6/6`；`damage=6/6`；`hit_split=6/6`；`crit=6/6`；`during_stun=6/6`；`effective_def=6/6`；`def_multiplier=6/6`；`dmg_bonus_multiplier=6/6`；`dmg_taken_multiplier=6/6`；`res_multiplier=6/6`；`final_multiplier=6/6`。

### `$.groups[3]` · 1261024 · crit=false

- 缺执行通道：`direct-2-1261024`；`engineRowId=null`、`enginePerRowCall=null`。
- raw 行：`$.hits.rows[66]`；`n=1`，damage/hit_split 均为正。
- raw nonempty：`damage_owner_id=1/1`；`skill_id=1/1`；`damage=1/1`；`hit_split=1/1`；`crit=1/1`；`during_stun=1/1`；`effective_def=1/1`；`def_multiplier=1/1`；`dmg_bonus_multiplier=1/1`；`dmg_taken_multiplier=1/1`；`res_multiplier=1/1`；`final_multiplier=1/1`。

### `$.groups[4]` · 1261031 · crit=false

- 缺执行通道：`direct-2-1261031`；`engineRowId=null`、`enginePerRowCall=null`。
- raw 行：`$.hits.rows[161,162,164,165,166,168,169,171,172]`；`n=9`，九行 damage/hit_split 均为正。
- raw nonempty：`damage_owner_id=9/9`；`skill_id=9/9`；`damage=9/9`；`hit_split=9/9`；`crit=9/9`；`during_stun=9/9`；`effective_def=9/9`；`def_multiplier=9/9`；`dmg_bonus_multiplier=9/9`；`dmg_taken_multiplier=9/9`；`res_multiplier=9/9`；`final_multiplier=9/9`。

### `$.groups[5]` · 1261031 · crit=true

- 缺执行通道：`direct-2-1261031`；`engineRowId=null`、`enginePerRowCall=null`。
- raw 行：`$.hits.rows[167,170]`；`n=2`，两行 damage/hit_split 均为正。
- raw nonempty：`damage_owner_id=2/2`；`skill_id=2/2`；`damage=2/2`；`hit_split=2/2`；`crit=2/2`；`crit_multiplier=2/2`；`during_stun=2/2`；`effective_def=2/2`；`def_multiplier=2/2`；`dmg_bonus_multiplier=2/2`；`dmg_taken_multiplier=2/2`；`res_multiplier=2/2`；`final_multiplier=2/2`。

### 全场 raw 列扫描（N=227）

| raw 列 | nonempty/N | raw 列 | nonempty/N |
|---|---:|---|---:|
| damage_owner_id | 226/227 | skill_id | 201/227 |
| damage | 227/227 | hit_split | 227/227 |
| crit / crit_raw | 227/227；227/227 | during_stun | 227/227 |
| effective_def / def_multiplier | 227/227；227/227 | dmg_bonus_multiplier | 227/227 |
| dmg_taken_multiplier / res_multiplier / final_multiplier | 227/227；227/227；227/227 | crit_multiplier | 211/227（仅暴击行适用；入选暴击组各 n/n） |
| stun_multiplier | 0/227（未采，不补数值 0） | attacker_hp_pct | 0/227（未采，不补数值 0） |
| hit_modifier_sources | 0/227（未采，不补数值 0） |  |  |

`unknown` 保留为 `unknown / null-skill_id / 3`，没有改记为 moveId=0；一个 owner-null 的 `112303 / unmatched-attacker-member / 1` 也保持拒绝，不按名字或 skill 前缀归属。其余拒绝项原样留在工具 JSON/Markdown。

## 6. 可复现验证输出尾部

### CLI

```text
| 1261008 | unreviewed-fusion-candidate | 4 |
| anomaly | null-or-zero-hit_split | 1 |
| 112303 | unmatched-attacker-member | 1 |
exitCode=0
```

### Node 内联断言

只读上述 JSON、raw 与 `extractFixture`，断言 roles/selectedMoves/skillPlans、`unproven` 标签与 save 状态、每组必需字段、`status=ok ⇒ finite ratio`、`systematic-open ⇒ ratio=null + gap`，并逐 OPEN 回查匹配状态的 raw 行和逐列 nonempty 计数。

```text
{"file":".zc/reconcile/1261-b42.single-hit.json","roles":["1261"],"moves":["1261/1261013","1261/1261024","1261/1261031"],"teamObservedOrder":["1651","1171","1261"],"buildAlignment":"unproven","toolEngineBuildAlignment":"unavailable","groups":6,"closed":0,"open":6,"groupEvidence":6,"assertions":"PASS"}
exitCode=0
```

### 现有触达测试（未修改）

```text
$ npm run test:scope -- src/scripts/__tests__/singleHitReconcile.test.ts
✓ src/scripts/__tests__/singleHitReconcile.test.ts (7 tests | 1 skipped) 9ms
Test Files  1 passed (1)
Tests  6 passed | 1 skipped (7)
Duration  2.77s (transform 2.06s, setup 1.81s, import 823ms, tests 9ms, environment 0ms)
exitCode=0
```

## 7. 未做项 / 边界

- 未修改 `scripts/`、`src/`、既有测试、coverage、README 或其他报告；只新建本报告、指定 `.zc` JSON/Markdown 与工人报告。
- 未传 `--check`，未套 B38 阈值；未手算 ratio、未调公式、未把 null/unknown 补 0。
- 未修复三个 moveId 的引擎 direct row 执行通道；未把自动资源循环当成真实 cast 轴，未重放逐实例资源/失衡轴。
- 未把 build/save 晋升为当局同配装；未跑全量、未 commit/push。
