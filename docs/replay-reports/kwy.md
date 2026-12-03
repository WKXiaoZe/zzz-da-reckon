# 卡薇柚虚实对账

> 主样本：2026-11-22/Battle 3，CNBetaWin3.4.5，卡芙卡(1651) C6 / 柚叶(1411) C1 / 薇薇安(1331) C2。
> buildAlignment=observed；casts unavailable，因此不能把 rowCalls 当施放次数灌入资源轴，也不伪造同资源整场验收。

## 四层状态

| 层 | 状态 | 当前证据 |
|---|---|---|
| 样本 | ⚠️ 配装可观测、casts 缺失 | 三名角色 build 均 observed；时钟有效；不能恢复真实施放成本轴。 |
| 终结技单发 | ✅ 同乘区闭合 | 非失衡、未暴击、dmg_bonus=2.968：引擎换算 404,262.59 / 实战 404,100 = 1.000402×。 |
| 宣叙+末轮单发 | ✅ 按融合语义与末轮兑现率闭合 | 110,155.06 / 110,107.25 = 1.000434×。 |
| 次数 / 排轴 | ❌ 不可判 | 自动循环次数不是实战 casts；缺 casts 时不以次数差判引擎资源逻辑错误。 |
| 端到端 | ⚠️ 不作验收 | 当前自动探针 166.612230M / 254.451122M = 0.654791×；实战 stun=2.0、抗性等现场与默认夹具不同，且次数未对齐。 |

## 两个容易误判的代码点

1. **宣叙融合行没有多算倍率。** 引擎把 1651008 + 1651019 合为一行：`(838.1 + 285.9) × 26/22 = 1328.36%`；日志拆成两个 skill_id。该样本同档基础 rowCalls=4，末轮 rowCalls=2.33331，兑现率 0.5833275；计入实际兑现后才可比单发。
2. **旧场防御比例不能覆盖当前机制。** Battle 3 的宣叙 effective_def=600.264、其他直伤 714.6，对应旧场 16% 差；后续 2026-11-23/Battle 9 为 952.8 → 838.464 = 88%，支持当前 C6 固定 12%。本次不修改卡芙卡 C6 数值。

实战直伤还显示 stun_multiplier=2.0、卡芙卡部分电直伤 res_multiplier=1.4；默认探针的 1.5 与 1.1 不能用于直接比较总伤。

## 共享翻译器修复

卡队 1651010 与普队 1541017 的日志 damage_mv_pct 都已含 C6/Lv16 系数 26/22。反解器现从 build.cinema_level 读取命座，先还原 Lv12 再匹配 catalog；缺命座字段不猜 C0。完整 17 项反解测试与两场真实命令均通过，详见 [COMBAT_RECONCILE.md](../COMBAT_RECONCILE.md) 第 2.2 节。

## 复现

```bash
npx vitest run --config .zc/perf/vitest.probe.config.ts .zc/perf/kwyB3team.probe.test.ts --maxWorkers=1
node scripts/derive-axis-from-log.mjs '2026-11-22/Battle 3' --json
npx vitest run src/scripts/__tests__/deriveAxisFromLog.test.ts --maxWorkers=1
```

探针通过只表示终结技与宣叙融合行的同乘区断言闭合，不表示整场轴闭合。
