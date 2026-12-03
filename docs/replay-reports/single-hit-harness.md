# 逐 moveId 同状态单发对账 harness

## 命令

```bash
node scripts/single-hit-reconcile.mjs --battle "2026-12-03/Battle 38" --agents 1541 --moves 1541014,1541017,1541018 --check
node scripts/single-hit-reconcile.mjs --battle "<日期/场次>" --agents <逗号ID> --top 3
node scripts/single-hit-reconcile.mjs --pack <含pack或三文件目录> --agents <逗号ID> --moves <逗号moveId>
```

默认同时写 `.zc/reconcile/<输入>.single-hit.json` 与 `.md`；`--json` / `--markdown` 可改路径。`COMBAT_SAVE_DIR` 覆盖战斗日志根目录。`--pack` 仍需要可定位的原始 `combat-log.json`，否则明确失败，不从 pack 总伤反推。

## 口径

- 实侧按 `damage_owner_id + skill_id(moveId)` 与暴击、失衡、有效防御/防御乘区、增伤、承伤、抗性、最终乘区分组；每组的每完整倍率行伤害为 `Σdamage / Σhit_split`，`n` 是 hit 行数，`rowCalls=Σhit_split`，不把 hit 或 casts 行当 rowCall。
- 仅直接伤害：非正伤、`hit_split=0/null`、null 状态、anomaly/abloom、特殊未建模乘区与 `derived-move-fusions.json` 中未审融合候选均列入拒绝表，不混入。
- 未显式 `--moves` 时，按每角色同 moveId 的实战正伤合计自动取前三；`--top N` 改条数。
- 虚侧走 `setupHarness/store → useResourceCalc`，再用其公开 `damagePoolContextWithPanels` 与同一 `buildDamagePoolRows` 重算。引擎 `perDamage` 直接作每 rowCall，不拿 `count` 当实战次数。
- build 的七列位置技能等级按日志 `buildFields.skills` 解码；存档基础等级进入倍率缩放，C3/C5 仍由引擎另加。只缩放 damage 行，不重造资源/失衡轴。

## 同态边界

- 当前可闭合非失衡组：通过面板反事实把暴击率置 0/100、非轴易伤贡献置 0，并将通用增伤差量写回面板后重跑引擎。防御/抗性/暴伤必须和日志同态，否则 `systematic-open`。
- 失衡实例、真轴内/轴外逐实例拆分、`dmg_taken/final_multiplier` 特殊态、无法匹配的防御/抗性均不猜；缺的是逐实例执行与逐组 def/res 反事实 seam。
- 所有 derived/modeled/unproven 标签随 JSON 保留。引擎行来自自动循环，不宣称真实 cast 轴已重放；队总≈1 不替代逐组 ratio。

`--check` 是 B38 普罗米娅三招真实回归：每个指定 moveId 至少一个非失衡未暴击闭合组，且每个闭合组 ratio 在 `0.9989±0.002`。其它场次使用该 flag 也沿用这一专门期望。

便携验证：`npm run test:scope -- src/scripts/__tests__/singleHitReconcile.test.ts`（默认不读外部日志；仅 CLI 引擎桥环境变量开启实机用例）。
