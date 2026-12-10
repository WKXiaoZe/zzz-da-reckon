STATUS: done
<!-- zc-report
{
  "version": 1,
  "task": "boss-preset-exactness",
  "mode": "production",
  "status": "production_ready",
  "files": [
    "scripts/import-nanoka-bosses.mjs",
    "scripts/export-replay-pack.mjs",
    "src/stores/config.ts",
    "src/types/bossPreset.ts",
    "src/data/trainingDummy.ts",
    "src/composables/bossImpact.ts",
    "public/static/boss-presets.json"
  ],
  "stopGates": []
}
-->

# Boss preset 精确值与木桩身份复核（2026-12-10）

起点 `958b393f`。本报告只采用本轮重新读取的 raw 房间、monster 表、2026-12-09 原始 combat-log 与 27 个上游包；不是对来件结论的转抄。代码提交 `fa07dabb`。

## 总结

| 项 | 复核裁决 | 处置 |
|---|---|---|
| ① defense | 认同取整缺陷；修正变体计数与“最大值”表述 | 双存 `defenseExact` / `defense`，引擎吃精确值 |
| ② 叶释渊 stun | 认同数值修正；8/8 原始日志直接证明 | 30042 专用 ×1.25 修正，11 相位重生成 |
| ③ 木桩指纹 | 认同 | 删除 defense 条件，仅 HP+max_daze 两组 |
| ④ 270% HP | 认同是关卡数据缺口 | 只记录，不合成相位、不改 HP |
| ⑤ external | 复现 27/27 strict complete，但不等于实算或契约合理 | 不自动放行、不改契约；保留既有人工 external 通道 |

## ① defense 精确值

### 一手复核

- `scripts/import-nanoka-bosses.mjs:376–377、538–539` 普通房间与无 presetHit 房间都执行 `Math.round(mo.stats?.defence ?? 953)`；`src/stores/config.ts:1587` 在 `applyBossPreset` 再次 `Math.round`。
- 对 `data/raw/bosses/zh/*.json` 全部房间按 `mo.id` 去重得到 26 个源 monsterId：`952.8000000000001` **21 个**、`476.40000000000003` **4 个**、`1588` **1 个**（30041）。所以“25 个非整数变体”成立，分档应是 **21+4**，不是来件的 22+3。
- monster 基值复算：`60×15.88=952.8000000000001`，`30×15.88=476.40000000000003`，`100×15.88=1588`。JSON 中的长小数是 IEEE-754 表示，不再取整即保留真值。
- 直接解析 `/mnt/f/3.2/Combat Logs/2026-12-09/Attempt {5,6,7,10,11,12,13,14}/combat-log.json`：`effective_def=952.8` 在 Attempt 5/6/7/10 分别出现 **10/14/1/1 行**。但“8 场最大值都恰好 952.8”不成立：只有 Attempt 7/10 的全行最大值是 952.8，Attempt 5/6 最大 1661.0399，Attempt 11 为 778，Attempt 12/13 为 1470.48，Attempt 14 为 1372.032。正确结论是“有逐击直接证据”，不是“全部为最大值”。
- 以 `794/(794+DEF)` 计算，953 相对 952.8 的伤害倍率变化 **−0.0114481969%**；476 相对 476.4 为 **+0.0314960630%**。

### 实现

- `src/types/bossPreset.ts:33–34、207–208`：`defenseExact` 是引擎输入，`defense` 仅作取整展示。
- `scripts/import-nanoka-bosses.mjs:376–377、521、538–539`：两个房间入口与 `monsterBrief` 都保留原始浮点并生成展示整数；没有手改 JSON。
- `src/stores/config.ts:1587`：`applyBossPreset` 将 `defenseExact` 写入 `EnemyConfig.defense`，不再取整。
- `src/data/trainingDummy.ts:96–97` 与 `src/composables/bossImpact.ts:112–113、204–213、325–326`：木桩、单因子分解和人工操作台走同一精确口径，避免展示整数重新流回引擎。
- `public/static/boss-presets.json` 由导入脚本重跑；159 个相位均带 `defenseExact`，21/4 个非整数档分别保持 952.8000000000001 / 476.40000000000003，展示 `defense` 保持 953 / 476。

## ② 叶释渊 stunValue

- 身份不是凭简名联想：`data/raw/bosses/monster/30042.json` 绑定 `30042 ↔ 魇缚者·叶释渊`，baseHp=41404、baseDef=60、baseStun=7483；`scripts/import-nanoka-bosses.mjs` 的 `CATALOG_MONSTER_MAP` 也显式为 `30042: null`。`node scripts/resolve.mjs boss 魇缚者·叶释渊` 因 catalog 无条目而 exit 1，故本报告不声称 resolve 成功。
- 当前 11 个 raw 相位均为 `stun=14068.040000000003=7483×1.88`。8/8 原始日志的 `enemyDaze.rows[*].max_daze` 全部只有 **17585.05**，包括来件附带材料曾称缺表的 Attempt 11/13（实际分别 1/3 行）；`7483×2.35=17585.05`。
- 全 26 源变体系数复核：22 个字面为 2.35，另 2 个为 2.3499999999999996（同档浮点尾差），所以同系数档实际 **24 个**；庞培试炼源 30021 为 2.4619047619，叶释渊为 1.88。
- 处置：`scripts/import-nanoka-bosses.mjs:321–330` 只对 monsterId=30042 加有实测依据的 ×1.25 修正并保留两位；生成后 11/11 相位为 **17585.05**，其它 Boss stunValue 不变。没有修改 raw JSON，没有添加 270% HP。

## ③ 木桩身份降为两组

- 952.8 不是独有指纹：上述 21 个真 Boss raw 房间也有同值。
- `f32(3347325000)=3347324928`；现有 159 个 Boss 相位没有 HP=3347324928，也没有 stunValue=17582.7。
- 全部 `data/raw/bosses/monster/*.json` 的 `monster_info[*].stats.stun` 中 7482 出现 **0 次**；7483 出现于 30042 两个变体、40011、40014。木桩 `7482×2.35=17582.7`。
- `scripts/export-replay-pack.mjs:95–105、130–138` 现只要求 enemy(main) HP（保留 ±128 容差）与 max_daze（保留 ±0.01 容差）。defense 为 952.8/953/null/其它值均不参与身份；只有两组命中后才写 external stunVuln/stunValue。失败路径零写入，HP observed 回写、modal 易伤与首窗 start 语义未改。

## ④ 普通危局 270% HP 档是数据缺口

逐步 `Math.fround` 复算：

```text
220%: f32(f32(f32(f32(41404)×f32(247.95))×f32(2.20))×f32(8.74)) = 197396992
270%: f32(f32(f32(f32(41404)×f32(247.95))×f32(2.70))×f32(8.74)) = 242259952
double 220% = 197396989.9704 → preset Math.round = 197396990（引擎 f32 差 2）
double 270% = 242259942.2364（与引擎 f32 差约 10，并非该档独有现象）
```

- 8/8 原始日志的 enemyHp.hp_max 都是 **242259952**。当前 11 个相位的 hpVersionCoeff 为 180/200/220/230/235，逐档 f32 重算无任何 242259952；不是缺一个字段。
- 未来支持必须由采集侧提供真实 `data/raw/bosses/zh/<phase>.json`（及对应 en/version 元数据），至少能确定 phaseId、zoneKey、zone_type、monster_level、30042 房间 stats、关卡 buff/抗性/目标与期次时间。再由导入脚本生成，不得拿 242259952 倒造一个 phaseId 或把现有 220% 行改成 270%。
- 本次没有新增/修改任何 HP 相位。

## ⑤ external 声明实验与产品建议

### 独立复现

- 原 27 包直接核对：27/27 `initialHp=3347324928`、`stunValue=17582.7`；12 包 `defense=952.8`，15 包为 null。
- 在 `/tmp` 复制 config、符号链接 replay，只填 null；已有 initialHp/stunValue/finalHp/battleTime/12 包 defense 全部逐值保持。总填充数为 **26 项×8 包、27 项×14 包、28 项×5 包**。
- 其中 external 包装为 11 项×12 包、12 项×15 包；其余是抗性表裸 0，15 项×18 包、16 项×9 包。裸 0 不应被描述成 external 声明。
- 原包：`packCount=27`、`strictStage={assert:27}`、`diagnostic.stage={not-run:27}`。填充后：`strictStage={complete:27}`、`strictError=null×27`，但 `diagnostic.stage` 仍 **not-run×27**。这里的 complete 只代表 adapt+assert 通过，不代表完成 27 场伤害实算。

### 本次不放行自动补全的理由

1. `runReplayAdapter.ts:576–621` 本来就解包 external；本次 27/27 不需要也不能证明应新增“自动接受”契约。
2. `ReplayProvenanceValue` 只有 value/source/assumption/affectedRows，实验写入的 `basis` 不在类型与诊断消费中，不能单靠这串文字建立准入。
3. 裸抗性 0 经 `unwrap` 不留下 provenance；若包内 `rejectOnModeled` 覆盖这些路径，反而会按 modeled 拒绝。这与“所有填充都有 external 证据”的表述不同。
4. “缺测不补 0 / 不为诊断伪造敌人标量”仍优先。建议若未来要做批量准入，先经 lead 转用户裁决独立策略：两组身份验证、逐字段 external 白名单、所有抗性也包装来源、禁止裸 0，并把 strict complete 命名与实算 complete 区分。

本次未改 adapter、readiness、nullPolicy，也未把 `/tmp` 实验包写回上游。

## 验证与覆盖

- 隔离的 HEAD+本线内容：`npm run test:scope -- src/composables/__tests__/bossPresetExactness.test.ts src/composables/__tests__/bossPresetsData.test.ts src/data/__tests__/trainingDummyBoss.test.ts src/composables/__tests__/bossImpact.test.ts src/composables/__tests__/manualBoardEvaluation.test.ts src/composables/__tests__/bossRoom.test.ts src/scripts/__tests__/trainingDummyFingerprint.test.ts` → **7 files / 32 tests passed**。
- 恢复他人 WIP 后的组合工作区：上述 7 文件加 `src/scripts/__tests__/exportReplayPack.test.ts` → **8 files / 41 tests passed**。
- 生成产物对拍：24 Boss / 50 phaseViews，159 phase+159 brief 全带 exact；HP 变化 0、其它 Boss stun 变化 0、展示 defense 变化 0；单行紧凑 JSON、无 CR。

- 其中 replay 导出既有测试+新双指纹测试合计 **2 files / 16 tests passed**；新测试不占用开工前 enemy(main) HP 回写 WIP 的判据。
- 只运行 test:scope；按任务约束未运行 npm run check/check:fast/check:full/verify，也未重生成 timeGolden/timeFillRatchet。
- `src/stores/config.ts` 与 `scripts/export-replay-pack.mjs` 开工前已有他人 WIP；提交采用 HEAD+本线补丁，提交后恢复组合工作区，未将旧 WIP 纳入本线提交。

## 剩余事项

- ④ 等真实 270% 关卡数据；⑤ 若要自动批量接受 external，需用户裁决上述准入口径。二者均不阻塞本次已交付修正。
