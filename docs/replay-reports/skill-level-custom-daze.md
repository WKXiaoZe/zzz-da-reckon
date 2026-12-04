# backlog#28：三角色自定义转换的逐 moveId 失衡技能等级

## 结果

已接续 `skill-level-channel.md` 的未闭合 seam 2，只闭合 `miyabi` / `velina` / `trigger` 三个自定义 `transformSkillExecutions` 的失衡等级输入。通用 `AgentSkillTransformInput` 新增 `dazeCoefForMoveId(moveId)`，由公开 `extractSkillExecutions` 统一提供；通用提取与自定义转换都复用 `getSkillLevelCoefAtLevel`，没有复制 Lv12 常数或另造公式。

- 星见雅、维琳娜按当前 `exec.moveId` 取系数，保留各自 catalog daze、属性归并与机制乘区。
- 扳机断离是合成行：只在其失衡输入侧按执行行 category 解析显式 special 等级，不回写 `exec.skillLevel`，因此不给 damagePool 新增等级输入。
- 无显式 `skillLevelsByType` 时统一回退旧标量 `dazeCoef`（含旧 C3/C5 面板推导），旧配置语义不变。
- 保留了 `helpers.ts` / `types.ts` 认领前已有的 WIP，没有回退或改写其它线的功能。

## 实测数值

以下均走真实 `setupHarness → useResourceCalc → extractSkillExecutions`，角色为 C6；Lv1/Lv12 是逐行 `baseDaze`，damageMultiplier 是执行行原始倍率，不是最终伤害池结算倍率。

| 角色 / moveId | Lv1 baseDaze | Lv12 baseDaze | 无显式等级旧路径 delta | damageMultiplier（Lv1/Lv12/旧路径） |
| --- | ---: | ---: | ---: | ---: |
| 星见雅 / 1091029（霜月三段） | 378 | 567 | 0 | 4282.8 / 4282.8 / 4282.8 |
| 维琳娜 / 1561007（广域气旋 #1） | 129.272 | 193.90800000000002 | -2.842170943040401e-14（1e-8 容差内为 0） | 78.6 / 78.6 / 78.6 |
| 扳机 / 1361_c4_duanli（断离） | 80 | 120 | 0 | 200 / 200 / 200 |

旧路径 delta 的基准是同一 Lv12 读数乘既有 `getSkillLevelCoef(getCinemaSkillLevelBonus(6)).dazeCoef`，不是拿“显式 Lv12 覆盖 C6”冒充旧配置。Lv1 断言使用同一 `getSkillLevelCoefAtLevel(1).dazeCoef`；三角色 Lv12/Lv1 均为既有 catalog 失衡系数源的 1.5 倍关系。每次提取前后整份执行行 damageMultiplier 数组相等。

## 验证

触达命令（连续两轮）：

```bash
npm run test:scope -- src/mechanics/__tests__/skillLevelCustomDaze.test.ts src/mechanics/__tests__/trigger.test.ts src/mechanics/__tests__/velina.test.ts src/mechanics/__tests__/miyabiCinema.test.ts src/composables/__tests__/runReplayAdapter.test.ts src/core/__tests__/skillLevel.test.ts
```

第一轮尾部：

```text
Test Files  6 passed (6)
Tests       73 passed (73)
Duration    4.57s
```

第二轮尾部：

```text
Test Files  6 passed (6)
Tests       73 passed (73)
Duration    4.57s
```

新测试还在每个读数点连续调用两次公开提取并 `toEqual`，覆盖同快照幂等；既有 runReplayAdapter 的“旧路径与重放幂等”用例也通过。`git diff --check -- <本任务文件>` 退出 0。

`npx vue-tsc -b`：本任务文件 0 error TS / 0 新增错误。命令因别线既有错误退出 2，别线文件只列名：

- `src/composables/__tests__/banyueB35Residuals.probe.test.ts`
- `src/scripts/__tests__/fourAgentHitPrediction.test.ts`

## 未做项与边界

- 未消费 core 被动，未改 axis 表直读、energy/喧响/异常/gash 等其它轴。
- 未改 single-hit、direct-row、runReplayAdapter、convergence、coverage；runReplayAdapter 仅作为触达测试执行。
- 未改 damage 计算与角色倍率/机制语义；合成断离行未新增 `exec.skillLevel`。
- 既有 `truncationCountDeduction.test.ts` ④ 两红未修、未改判据，本触达套件未包含它。
- 未跑全量/curve，未 commit/push，未再派代理。
