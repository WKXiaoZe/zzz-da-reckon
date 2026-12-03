# backlog#30：axis 表直读技能等级

## 结果与实现

已闭合 `skill-level-channel.md` 的 axis 表直读缺口。`axisTableDirectMove` 仍只负责原有候选与 catalog 倍率判定；`damagePoolDirect.ts` 在真实 `isAxis` 表直读块内，用同一 `configuredSkillLevelOf(charResult.skillLevelsByType, move, moveId)` 取显式实际等级，再复用 `getSkillLevelCoefAtLevel(level).damageCoef`。

- 没有伪造执行行、没有重复 enrich、没有新增 Lv12 常数或系数公式。
- 无显式等级时系数固定为 1，保持旧路径 `multiplier = catalog mult`；尤其 C6 不新增面板命座推导，旧配置 delta=0。
- 修改仅位于 `if (isAxis)` 内；非 axis 不产生表直读行，普通执行行技能等级逻辑未改。
- `helpers.ts` 仅把既有 `configuredSkillLevelOf` 导出复用；保留了本文件与 `damagePoolDirect.ts` 中全部前序 WIP。

## 真实 moveId 与倍率来源

验收招式为星见雅 `1091011`，输出来源为 **轴内·技能表直读**。其 catalog 倍率仍按既有融合主段规则取 `1091011 damage + 1091012 damage`，本任务只在之后乘统一技能等级系数。

| 项目 | 实测 |
| --- | ---: |
| Lv1 multiplier | 483.59999999999997 |
| Lv12 multiplier / catalog 融合倍率 | 967.1999999999999 |
| C6 无显式等级旧路径 delta | 0 |
| Lv12 同输入双跑 | moveId/source/multiplier/count/totalDamage/note 全字段一致 |
| 非 axis | 无 `1091011` 表直读行 |

Lv1 断言使用 `getSkillLevelCoefAtLevel(1).damageCoef`；Lv12 断言直接等于上述 catalog 融合倍率。note 分别含 `技能Lv1` / `技能Lv12`，旧路径 note 不含技能等级系数。

该表直读块既有口径明确为“不占时间预算、窗内不产失衡值”，因此 **没有 daze 输出，daze 实测项不适用**；本任务未新增失衡语义。

## 验证

触达命令（最终代码连续两轮）：

```bash
npm run test:scope -- src/composables/__tests__/axisTableDirectCc393.test.ts src/composables/__tests__/axisTableDirectCoverage.test.ts src/composables/__tests__/axisTableSubsidy.test.ts src/composables/__tests__/axisNoAxisInvariant.test.ts src/composables/__tests__/runReplayAdapter.test.ts src/mechanics/__tests__/skillLevelCustomDaze.test.ts src/core/__tests__/skillLevel.test.ts src/composables/__tests__/resourceCalcStoreDeps.test.ts
```

第一轮尾部：

```text
Test Files  8 passed (8)
Tests       49 passed (49)
Duration    9.91s
```

第二轮尾部：

```text
Test Files  8 passed (8)
Tests       49 passed (49)
Duration    10.04s
```

`git diff --check -- <本任务文件>` 退出 0。`npx vue-tsc -b` 最终本任务文件 0 error TS / 0 新增错误；命令因别线既有错误退出 2，别线文件只列名：

- `src/scripts/__tests__/fourAgentHitPrediction.test.ts`

## 未做项与边界

- 未改 core 被动、energy/喧响/异常/gash 等其它轴；未改 single-hit、direct-row、convergence、coverage。
- 未改 `axisTableDirectMove` 的候选、融合或隐藏招式判定，未创建执行行，未重复 enrich。
- 既有 `truncationCountDeduction.test.ts` ④ 两红未修、未改判据。
- 未跑全量/curve，未 commit/push，未再派代理。
