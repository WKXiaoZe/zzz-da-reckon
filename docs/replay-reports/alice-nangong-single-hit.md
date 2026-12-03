STATUS: done
# 爱丽丝(1401) + 南宫羽(1511) 同态单发对账

> 版本 B 已成功产出正式结果；下文完整保留版本 A blocked 快照与 SHA-256。15 组均未闭合，逐组 OPEN 的缺通道与 raw 证据见后文。

## 样本与指定命令

- 样本：`2026-12-01/Attempt 1`；目标只含爱丽丝(1401)、南宫羽(1511)；`--top 3`。
- 原始日志：`/mnt/f/3.2/Combat Logs/2026-12-01/Attempt 1/combat-log.json`。
- backlog 任务 7 依据：`.claude/reports/backlog-recon-2026-12-03.md:104`。旧表中的 `--check` 按本次派工明确禁用；B38 的 0.9989 回归不外套。

```bash
node scripts/single-hit-reconcile.mjs --battle "2026-12-01/Attempt 1" --agents 1401,1511 --top 3 --json .zc/reconcile/alice-nangong-attempt1.single-hit.json --markdown .zc/reconcile/alice-nangong-attempt1.single-hit.md
```

## 修复前版本 A：命令实测

同一工具版本执行两次，均 `exit=1`，未进入 Vitest 引擎桥，指定 JSON/Markdown 均未生成。最终复跑输出尾部：

```text
没有可审直接伤害组；scanned=0；rejected=[]
node scripts/single-hit-reconcile.mjs --battle <日期/场次> --agents <逗号ID> --top 3 --json <路径> --markdown <路径>
node scripts/single-hit-reconcile.mjs --pack <路径> --agents <逗号ID> --top 3
```

### 工具 SHA-256 时间线

| 时点 | `scripts/single-hit-reconcile.mjs` | `scripts/lib/single-hit-reconcile.mjs` | `src/scripts/__tests__/singleHitReconcile.test.ts` |
|---|---|---|---|
| 首次预读 | `2467d7aea32ada0656d038ed2f0f49970799fe3448ae5ab5b65e95fd9a9024c6` | `933a846b3b295d003111d2e7fc29077637e8d842c99902530b16299a289441e5` | `cbbe835fd38d28da564f27f19807830049f7aa68f4464d96b11c5e23ef287701` |
| 版本 A 两次执行各自前后 | `1517a1726e6f748d062d568873353c46bb5e3d4a69875de7391cc8d33a68c9dc` | 同上 | 同上 |

包装器在首次预读后、首次执行前新增 `export { main, USAGE }`，属于 1703ec41 的在途改动；旧包装器未执行过本批次，因此没有旧版结果可冒充对拍。版本 A 的两次执行窗口内三份哈希均逐字一致，失败可复现。

## 精确 blocked seam

- `scripts/lib/single-hit-reconcile.mjs:136-139`：owner 仅取 `damage_owner_id`，缺省时只接受匹配 `^\d{4}$` 的 `attacker`。
- 本场 `hits` 共 416 行，`damage_owner_id=null` 为 416/416；`attacker` 分布为 Alice 231、Yuzuha 130、Nangong Yu 52、enemy(main) 3。
- 因此 1401/1511 在 `scanned++` 之前全部被 `continue` 跳过，形成 `scanned=0 / rejected=[]`；这不是伤害 ratio 不闭合，也不是实侧没有招式。
- 日志 build 直接给出唯一绑定：Alice→1401(C6)、Yuzuha→1411(C2)、Nangong Yu→1511(C2)。目标两人的数值 moveId 前缀错配均为 0；可修 seam 是“owner 缺失时按 build/teamOrder 精确唯一成员名映射”，不是手写伤害公式。

## 修复前实侧统计（只读诊断投影）

仅用上述 build 绑定在内存中补 owner，再调用现有 `collectRealityGroups`；不写回日志、不进入引擎、不生成 ratio。原始敌人配置直接实测 `enemy.defense=762.239990234375`、`defenseState=observed`，`buildSource.alignment=bracketed-identical` 且 `consistentWithBattle=true`。

| agent | attacker | 原始 hit | 正伤 hit | 可审直伤 hit | null skill_id | anomaly / zero split | 未审融合候选 |
|---|---|---:|---:|---:|---:|---:|---:|
| 1401 | Alice | 231 | 194 | 44 | 88 | 4 | 95 |
| 1511 | Nangong Yu | 52 | 44 | 18 | 13 | 4 | 17 |

未审融合明细：1401 = 1401012×60、1401001×6、1401002×6、1401003×4、1401004×11、1401005×8；1511 = 1511005×4、1511006×8、1511001×1、1511004×4。

### Top3 实侧汇总（非引擎对账结果）

| agent/moveId | n | Σdamage | rowCalls=Σhit_split |
|---|---:|---:|---:|
| 1401/1401009 | 3 | 231370 | 1 |
| 1401/1401015 | 21 | 593530 | 2.999985 |
| 1401/1401016 | 12 | 725822 | 0.602412 |
| 1511/1511008 | 6 | 204554 | 2 |
| 1511/1511013 | 4 | 9372 | 1 |
| 1511/1511017 | 8 | 218824 | 2 |

每人诊断 Top3 均恰 3 招；但版本 A 正式输出没有任何 selectedMoves/groups，不能据此宣称判据已闭合。

## 判据现状（版本 A）

| 判据 | 状态 | 实测 |
|---|---|---|
| roles 恰 1401/1511 | 部分可查 | 命令与诊断仅这两 ID；正式报告未生成 |
| 每人 3 招或不足原因 | 仅诊断满足 | 两人各 3 招；正式 selectedMoves 未生成 |
| `engine.buildAlignment=observed` | 未达引擎 | 原始 build 为 bracketed-identical + consistentWithBattle=true |
| 防御 762.239990234375 | PASS（原始输入） | `enemy.defense=762.239990234375`，observed |
| 无 `BASELINE_ENEMY` | 未达引擎 | 不能从原始输入推定引擎配置已消费 |
| 每组 ratio 或 systematic-open | 未达引擎 | 无正式组、无 ratio、无 systematic-open |

## 修复后版本 B：正式结果

### 工具 SHA-256 与输出

- 执行前后完全一致：wrapper `1517a1726e6f748d062d568873353c46bb5e3d4a69875de7391cc8d33a68c9dc`；lib `ca3e81a88e0dda78461ffc3377ff8eeacb48859491fb797888343ae1201255cf`；bridge test `452c9bb1aef406e282a705940b47a94601d107e61c954c0ddcc2ecc013d0e3d7`。wrapper 与版本 A 相同，lib/bridge 是 owner 修复后的版本 B。
- 原指定命令不变、未加 `--check`，本次 `exit=0`，正式生成 `.zc/reconcile/alice-nangong-attempt1.single-hit.json`（SHA-256 `75f5ecdb6e4925beaed089e8483004286f2f906b84777658276e095bd0006c02`）与 `.md`（`be304c2a0e65cb871ee624aaea6ef39c741797cad73d4863a34b0f01df34d2e6`）。

输出尾部：

```text
| 112303 | unmatched-attacker-member | 3 |
| 1511004 | unreviewed-fusion-candidate | 4 |
VERSION B COMMAND EXIT=0
```

### A/B 分版对照与交叉证据

| 版本 | scanned | selectedMoves | 同态组 | 有限 ratio | systematic-open | 命令结果 |
|---|---:|---:|---:|---:|---:|---|
| A（owner 修复前） | 0 | 0 | 0 | — | — | exit=1，无正式 JSON/MD |
| B（唯一 member 映射） | 283 = 231(1401)+52(1511) | 6 = 3+3 | 15 = 8+7 | 0 | 15 | exit=0 |

- 版本 B `identityGate`：`hitCount=416`、`ownerIdPresent=0`、`legacyOwnerNull=416`、`attackerMemberResolved=413`、`candidates=283`；enemy(main) 3 行以 `unmatched-attacker-member` 拒绝，不混入目标 roles。
- 选中：1401 = 1401009/1401015/1401016；1511 = 1511008/1511013/1511017。
- 交叉证据 `.zc/reconcile/2026-12-01-Attempt-1-legacy-owner.single-hit.json`（SHA-256 `7fee4c31f9a1d01548c26ea9ea1f433f90c8ef5d5bc0ad912e9b0b14bf1070e3`）与本次正式 JSON 的 selectedMoves 及全部 15 组签名（key/n/rowCalls/realPerRowCall/status/ratio/gap/enginePerRowCall/identityBasis）逐项相同。

### 最终判据

| 判据 | 状态 | 版本 B 实测 |
|---|---|---|
| roles 恰 1401/1511 | PASS | skillPlans/groups/selectedMoves 均只含 1401、1511 |
| 每人 3 招或不足原因 | PASS | 两人各 3 招，无不足 |
| `engine.buildAlignment=observed` | PASS | 正式 JSON `$.engine.buildAlignment="observed"` |
| 防御 762.239990234375 | PASS | raw `$.enemy.defense=762.239990234375`，`defenseState=observed` |
| 无 `BASELINE_ENEMY` | PASS | 正式与交叉 JSON 全文均无此字符串 |
| 每组 ratio 或 systematic-open | PASS | 15/15 为 systematic-open；ratio=null 是有效 UNRESOLVED，不套 0.9989 |

### 15 组 OPEN：缺通道 + raw 逐组证据

桥通道定位：逐实例 stunned 缺口在 `src/scripts/__tests__/singleHitReconcile.test.ts:217-220`；防御/抗性缺口在 228-261（只重建 crit/dmgBonus，无逐组 enemy 覆写）；direct row=0 在 210-220。raw 全扫描范围为 `hits` 416 行；下表计数均为该组命中行。

每组的精确 raw `result_seq/time_s` 行定位、列值与完整通道说明见 `.zc/reconcile/alice-nangong-attempt1.open-evidence.json`（SHA-256 `b13dad9361e66d68be78a685444826fcff7310b87ca0e9731936a051f007db3d`）的同名 `$.groups[i]`；其 `officialSha256` 绑定本次正式 JSON。

| # / 正式 JSON 路径 | 组（crit / stun） | 缺的具体字段与执行通道 | raw 证据（非空/组内总行；值） |
|---|---|---|---|
| 0 / `$.groups[0]` | 1401/1401009（false / true） | 缺逐实例 `stunned=true` 与 `stunMultiplier=2.1` 执行输入；桥在 stunned 分支直接 OPEN | `during_stun=Yes` 3/3；`stun_multiplier=2.1` 3/3 |
| 1 / `$.groups[1]` | 1401/1401015（false / true） | 同上：缺逐实例 stunned/stunMultiplier 执行输入 | `during_stun=Yes` 7/7；`stun_multiplier=2.1` 7/7 |
| 2 / `$.groups[2]` | 1401/1401015（false / false） | 缺逐组 `effective_def/def_multiplier` 反事实 enemy 覆写；桥仅重建 crit/dmgBonus | `effective_def=762.24` 6/6；`def_multiplier=0.5102041` 6/6 |
| 3 / `$.groups[3]` | 1401/1401015（false / false） | 缺逐组 `effective_def/def_multiplier/res_multiplier` 反事实 enemy 覆写 | `effective_def=952.8` 6/6；`def_multiplier=0.4545455` 6/6；`res_multiplier=1.2` 6/6 |
| 4 / `$.groups[4]` | 1401/1401015（true / false） | 缺逐组 `effective_def/def_multiplier/res_multiplier` 反事实 enemy 覆写 | `effective_def=952.8` 1/1；`def_multiplier=0.4545455` 1/1；`res_multiplier=1.2` 1/1 |
| 5 / `$.groups[5]` | 1401/1401015（true / false） | 缺逐组 `effective_def/def_multiplier` 反事实 enemy 覆写 | `effective_def=762.24` 1/1；`def_multiplier=0.5102041` 1/1 |
| 6 / `$.groups[6]` | 1401/1401016（false / true） | 缺逐实例 stunned/stunMultiplier 执行输入 | `during_stun=Yes` 10/10；`stun_multiplier=2.1` 10/10 |
| 7 / `$.groups[7]` | 1401/1401016（true / true） | 缺逐实例 stunned/stunMultiplier 执行输入 | `during_stun=Yes` 2/2；`stun_multiplier=2.1` 2/2 |
| 8 / `$.groups[8]` | 1511/1511008（false / true） | 缺逐实例 stunned/stunMultiplier 执行输入 | `during_stun=Yes` 3/3；`stun_multiplier=2.1` 3/3 |
| 9 / `$.groups[9]` | 1511/1511008（false / false） | 缺逐组 `effective_def/def_multiplier` 反事实 enemy 覆写 | `effective_def=916.8` 2/2；`def_multiplier=0.46411037` 2/2 |
| 10 / `$.groups[10]` | 1511/1511008（true / false） | 缺逐组 `effective_def/def_multiplier` 反事实 enemy 覆写 | `effective_def=916.8` 1/1；`def_multiplier=0.46411037` 1/1 |
| 11 / `$.groups[11]` | 1511/1511013（false / false） | 缺引擎 1511/1511013 的 direct damage row；`directRow(baseRows,slot,moveId)=0`，进不了后续同态重建 | `skill_id=1511013` 4/4；`damage>0` 4/4；`hit_split>0` 4/4；`damage_mv_pct` 4/4 |
| 12 / `$.groups[12]` | 1511/1511017（false / true） | 缺引擎 1511/1511017 的 direct damage row；`directRow=0` | `skill_id=1511017` 3/3；`damage>0` 3/3；`hit_split>0` 3/3；`damage_mv_pct` 3/3 |
| 13 / `$.groups[13]` | 1511/1511017（false / false） | 缺引擎 1511/1511017 的 direct damage row；`directRow=0` | `skill_id=1511017` 4/4；`damage>0` 4/4；`hit_split>0` 4/4；`damage_mv_pct` 4/4 |
| 14 / `$.groups[14]` | 1511/1511017（true / true） | 缺引擎 1511/1511017 的 direct damage row；`directRow=0` | `skill_id=1511017` 1/1；`damage>0` 1/1；`hit_split>0` 1/1；`damage_mv_pct` 1/1 |

### 验证命令与实测尾部

```text
$ npm run test:scope -- src/scripts/__tests__/singleHitReconcile.test.ts
✓ src/scripts/__tests__/singleHitReconcile.test.ts (7 tests | 1 skipped)
Test Files  1 passed (1)
Tests  6 passed | 1 skipped (7)

$ node --input-type=module  <结构与交叉证据断言>
PASS roles=1401,1511; moves=3+3; groups=15; scanned=283 (231+52)
PASS engine.buildAlignment=observed; enemy.defense=762.239990234375 observed; BASELINE_ENEMY absent
PASS every group ratio-or-systematic-open; finite ratios=0; systematic-open=15; --check absent
PASS legacy-owner cross evidence selectedMoves and all 15 group signatures identical

$ node --input-type=module  <OPEN evidence 断言>
PASS 15/15 systematic-open groups have missing fields + execution channel + non-empty raw column counts + exact raw row locators
```

## 未做项

- 15 组均未闭合 ratio，保持 UNRESOLVED：5 组缺逐实例 stunned 执行输入、6 组缺逐组防御/抗性反事实通道、4 组缺引擎 direct row；未手改公式、未凑 ratio。
- 未改单发器、引擎或测试源码；未使用 B38 专用 `--check`；未跑全量，未 commit/push。
- 自动资源循环不等于真实 cast 轴；资源/失衡轴未按技能等级重标，这些沿用正式 JSON 的 unproven 标签，不在本批续修。
