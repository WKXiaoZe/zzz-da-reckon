# 交接：用 B11 实战数据对账并修正卡芙卡/蕾米埃尔建模

> 状态：**P0-1 已裁决、P0-2 已修复、P0-3 已按外部契约与用户平均值口径录入**（2026-11-25 更新）。不要再按旧稿把掣电加入紊乱事件。
> 前置阅读：`docs/MECHANICS_IMPLEMENTATION.md` 卡芙卡段、`docs/AGENT_RECORDING_SOP.md` §3.5。

## 0. 一句话背景

逆向采集侧已能提供逐击 + 逐事件实战日志（B11：3.4.5 / 121 s / 三队 Remielle+Kafka+Vivian / 1,156 击）。
用真实配装跑引擎，整队 **459–508M vs 实战 251M**。差距不是"引擎精度不够"，是**三处确凿的录入/建模缺口**。
用户口径：**修正错误是必要的；不要求追平 251M**（人力顶的近似模型，很多近似是合理的）。

## 1. 数据在哪

```text
/mnt/f/3.2/Combat Logs/2026-11-24/Battle 11/
  combat-log.json     原始（hits 144 列 + resourceEvents 等，字典编码）
  recalc-pack/        采集侧按我们要求出的首包
    hits.json         33 列 / 1,156 行（字典编码：rows 存下标，需 decode）
    events.json       13 列 / 69,071 行（列式 + 字典，按 order 唯一）
    resources.json    resourceEvents，含 attached_this_tick_bool
    meta.json         zero=12.438、clock=wall、判队口径
    loadout.json      三人配装（权威：读存档）
契约与说明：/mnt/f/zzz_upgrade/_reverse_engineering/docs/（QUESTIONS-for-calculator.md 有全部往来）
```

**解码规则**（别猜）：`rows[i][ci] → values[columns[ci]][idx]`；`time_s = elapsed_ms/1000 − zero`。

## 2. 已完成（不要重做）

| 项 | 结果 | 位置 |
|---|---|---|
| 卡芙卡专武 **14165 蛛蜕遗歌** 录入 | ✅ 基础攻击 713 / 回能 60% / `ownerAgentId=1651` / 效果 3 条（精通×3层、3层增伤、3层紊乱增伤） | `catalog.json` + `scripts/import-nanoka-wengine.mjs` 的 `MANUAL_EFFECTS["14165"]` |
| 数据校验 | ✅ `npm run validate:data` 399 项全过 | — |
| 首包格式验收 | ✅ 33 列 / 69,071 行无损，`order` 唯一升序，gzip 同源 | — |

> 14165 的效果精炼阶梯**非等差**（30/35/39/44/48），录入时直接给了数组、没走 `lin()` 插值。改它前先看这条。

## 3. 处理结果与待办（全部有实测依据）

### P0-1　✅ 掣电不是紊乱事件（已结案，不改次数）

用户与逆向机检已闭合：掣电只是使用紊乱公式的伤害，**不进 `disorderCount`、不发紊乱喧响、不推进薇薇安或星见雅的异常计数与豆子**。

全库 161 场：带 `ChainLightning` 的 986 行中，926 行喧响计量条有余量，拿到 85/65/15 紊乱奖励的是 **0 行**；B11 同刻的 85 只跟不带该标签的真紊乱。薇薇安触发也未见超过随机基线。判据原文：`/mnt/f/zzz_upgrade/_reverse_engineering/docs/CONTRACT-disorder-events.md`。

计算器本来就只把掣电放进 `extraAnomalyRows`，所以本项**无需改生产行为**；已补 `kafka.test.ts` 三人队回归：0→25 发掣电只增加伤害行，异常池、喧响与两名队友资源结果逐位不变。

### P0-2　✅ 极性紊乱已改为独立公式结算

已实现 `core/anomalyPool/helpers.ts#calcPolarDisorderDamage`：当前异常完整紊乱公式 × `pulseRatio` + 触发者精通附伤；不再读取普通紊乱的次数或 `disorderDamage.avgDamage`，附伤不乘比例，全局异化对两截只乘一次。普通紊乱仍复用同一个单次公式，次数规划不变。

回归覆盖：单属性队普通紊乱次数为 0 仍有极性伤害、Boss 异常状态轴元素归因、完整倍率精确值、附伤比例与异化乘区。裁决边界：**极性紊乱是否产紊乱事件仍未定**，需要月城柳真正落地极性紊乱的样本；本次没有改它的次数、喧响或队友事件账，也不能用 B11 的 Vortex 代替该样本。

### P0-3　✅ 蕾米埃尔 1581023/24 已录入，1581025 按契约不建模

新契约 `F:\zzz_upgrade\_reverse_engineering\docs\CONTRACT-remielle-phaseflow.md`（WSL：`/mnt/f/zzz_upgrade/_reverse_engineering/docs/CONTRACT-remielle-phaseflow.md`）给出 Lv12 整轮倍率与长期平均节奏，用户明确允许平均值近似。

`catalog.agentSkills` 已由 `scripts/import-remielle-phaseflow.mjs` 补两条整轮聚合招式：1581023 = 406.7% 伤害 / 567.4% 失衡，1581024 = 325.3% / 567.4%，均为 Lumen。`remielleRadiantTurnRows` 以 `N=effectiveBackstageTime/12.7` 次数，按剔除 1581025 后的 **0.636/0.364** 归一化分配；两行均 `actionTime=0 / backstage / autoSplitByStun`，合计约 N×377% 伤害与 N×567.4% 失衡。65/31/2 是命中行数，不再当施放次数。

1581025 是受击强制触发、每场最多一次，契约明确不建模且不记缺口。全管线测试同时断言两条正伤害行、两条失衡池正贡献、Lumen 属性和 1581025 无执行行。

### P1　异常结算的触发者/施加者分离

`planDisorderEvents`（`anomalyPool/helpers.ts:348`）现在是「按元素均分次数 + 触发者取另一个元素的施加者」。
实战是「谁打到就谁触发」。这是**已知近似**，改动会波及所有异常角色，**建议单独立项**，不塞进本次。

### P2　喧响对账

已确认：`hits.decibels_gained` 只记命中自带喧响；**奖励喧响在 `resourceEvents`（`resource==='Decibels'`）**。
B11 实测：85×27（紊乱）/ 170×8（异常）/ 215×3（弹刀）/ 20×6（失衡）/ 10×16（连携+闪反）。
已请采集侧加 `decibel_reason` 列（`PROMPT-to-collector.md` §二·五），拿到后再做对账，别自己反推。

## 4. 复算脚本（自己写，别提交）

用 `src/test/harness.ts` 的 `setupHarness`，把 `recacl-pack/loadout.json` 的三个角色配装填进 `config.team`：

```text
主词条：4/5/6 → MAIN_MAP[d.main.stat_id]
副词条：disc_stat_totals 的 sub:* ÷ sRankSubStatBaseStep[stat]（**单位已一致，别再乘 /100**）
套装：4 件套 + 2 件套按 setId 出现次数判定
敌人：defense 934.8 / level 70 / battleTime 121 / stunValue 15486
```

**我踩过的坑**（省你时间）：
- `disc_stat_totals` 是**显示单位**（`sub:ATK%: 27` = 27%），除以 step（3）得 9 步，**不要**再 /100；
- `hits.json` 的 `rows` 是字典**下标**不是原值，不 decode 会把 `effective_def` 的 0–7 当成真实防御；
- `attacker_level` 同场有 60 和 70 两种，不能假设全 60。

## 5. 验收

```bash
npm run validate:data
npx vitest run src/mechanics/__tests__/kafka.test.ts src/mechanics/__tests__/remielle.test.ts
# 改了计算路径后：node scripts/test-ring.mjs advise
```

改完在 `.claude/OPEN-ITEMS.md` 记一条状态，并用 `zc done --verifier <命令> --coverage <范围>` 落账。

### 2026-11-25 实测验证

- P0-3 补录：触达 `test:scope` **7 文件 / 394 条通过**（含 remielle 40、allAgentsSweep、后台失衡拆分与 catalog 四组）；`validate:data` 399 项、`validate:specs` 602 项、`typecheck:inc` 通过。1581 packet 仅新增 23/24，`check 1581 complete` PASS（82 原文 / 10 机制），全仓 `verify:recording` 200 项通过。
- `npm run test:scope -- polarDisorderDamage anomalyPool kafka nangongSmoke yanagi inStunAttribution remielle allAgentsSweep`（实际传完整路径）：**8 文件 / 473 条通过**。
- `npm run typecheck:inc`：通过；`npm run validate:specs`：602 项通过；`node scripts/record-agent.mjs check 1651 complete`：PASS（69 原文 / 13 机制）。
- `npm run check-guards`：本次新增的文档表、`@fact` 与测试面均过；整体仍有 3 组并行 WIP 红项，位于 `teamCompare.ts`（死通道 + 3 处死兜底）和 `positionCompare.ts`（复核触发器），本次未碰这些文件。
- `node scripts/test-ring.mjs advise` 建议 full（工作区含多会话数值改动）；未取得本轮用户明确升环要求，因此未跑 full / opt-in 快照。

