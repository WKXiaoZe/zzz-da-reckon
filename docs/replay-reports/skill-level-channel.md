STATUS: done
<!-- zc-report
{
  "version": 1,
  "task": "skill-level-channel",
  "mode": "production",
  "status": "production_ready",
  "files": [
    "src/composables/runReplayAdapter.ts",
    "src/composables/__tests__/runReplayAdapter.test.ts",
    "src/stores/config.ts",
    "src/types/resource/config.ts",
    "src/types/resource/agentResources.ts",
    "src/types/resource/execution.ts",
    "src/core/resource/assembleSlot.ts",
    "src/core/skillLevel.ts",
    "src/core/__tests__/skillLevel.test.ts",
    "src/composables/resourceCalc/helpers.ts",
    "src/composables/resourceCalc/damagePoolDirect.ts",
    "docs/replay-reports/skill-level-channel.md",
    ".claude/reports/worker-skill-level-channel-2026-12-04.md"
  ],
  "stopGates": []
}
-->

# backlog #18：replay 技能等级生产通道

## 结论

- `skillLevelsByType` 已从 adapter 进入公开 `CharacterConfig`，经既有 `useResourceCalc → buildCharConfig → calcTeamResources` 透传到 `CharacterResourceResult`，再由 `enrichExecutionPlan` 按 moveId 的技能类型写到执行行 `skillLevel`。未修改被并行触达的 `useResourceCalc.ts` / `convergence.ts`。
- 伤害行与通用失衡提取优先使用执行行实际总等级；没有显式等级时仍走旧 `panel.skillLevelBonus`。显式总等级已经包含 C3/C5，不再叠加命座推导。
- B16 三角色的 23 条执行行全部有 `skillLevel`；输出不再有「无逐技能等级配置通道」。本结论不代表 core 被动、自定义失衡提取、axis 表直读或所有资源轴闭合，精确边界见下文。

## 基础表与实际总等级的证据

| 证据 | 实测/位置 | 推导 |
|---|---|---|
| catalog Lv12 基准 | 克拉蕾(1611) `1611021` 的 `damage.values[0]=4504.8`、`daze.values[0]=530.9`；既有 Battle3/Battle38 实测为 Lv12 表值 × 26/22 | `getSkillLevelCoefAtLevel(L)`：damage=`(L+10)/22`，daze=`(L+21)/33`；L=12 两者均为 1 |
| raw 是实际总等级，不是额外加成 | B16 `loadout-snapshot.json`：丽娜(1211) `rank=6`，`skills=[12,12,12,12,12,7,12]` | 显式 `ultimate=12` 时倍率仍为 Lv12；不得由 rank6 再加 4 |
| moveId 类型 | `1611021` 的 cat/skillType 是 chain，但 `timeType=ultimate` | 先以 timeType 识别 ultimate，其余走既有 resource skill type；只改 ultimate 不影响连携行 |

公式与证据已用 `@fact engine:skillLevel/catalog-base` 钉在 `src/core/skillLevel.ts#getSkillLevelCoefAtLevel`。当前 catalog 没有 `levelValues` 多档行，Lv1/Lv12 使用上述既有线性口径，不伪造一张多档表。

## 实测验收

同一 B16 队伍配置，只改变克拉蕾 `ultimate` 等级：

| 判据 | Lv1 | Lv12 | 比值/结论 |
|---|---:|---:|---|
| `1611021` 执行行 skillLevel | 1 | 12 | 按 moveId 选级 |
| damage multiplier | **2252.4** | **4504.8** | 2.0，等于 catalog 实际倍率比 |
| 通用提取 baseDaze | **353.9333333333333** | **530.9** | 1.5，使用同一实际等级 |
| 连携 `1611020` | 保持 Lv12 行结果 | 基准 | 未把 ultimate 全局套用 |

- C3/C5 不重复：丽娜 rank6 + 显式实际总等级 12 时，`1211017` multiplier=`4234.2`、系数=1；无显式等级的旧 C6 路径仍为旧面板的 26/22。
- 旧 replay delta：无显式等级时执行行没有 `skillLevel`，C0 `1611021` multiplier 仍为 `4504.8`，与显式 Lv12 对照差 **0**；旧 C6 仍走 26/22。其它默认路径由触达的旧 C3/C5、伤害池、能量/喧响、enrich、装配测试覆盖。
- 幂等：同一 B16 输入连续两次输出 JSON 的 SHA-256 均为 `6647f44c5ac6e2f4118b8e58136d31146e135fc586aac0a42b415f8b7494e149`，`cmp` 退出 0；adapter 测试内重复 apply 的伤害总伤与行集也逐位相等。

## B16 输出尾部

命令：`npx vitest run --config .zc/perf/vitest.probe.config.ts .zc/perf/replayBattle16.probe.test.ts --maxWorkers=1`

```text
{
  "battle": "2026-11-25 Battle 16",
  "total": 99866502.93241929,
  "replayTotal": 108052361,
  "ratio": 0.9242417473174814,
  "rows": 24,
  "stunCount": 3,
  "validTrueDaze": 3,
  "validTimerWindows": 4,
  "output": ".zc/perf/replayBattle16.prediction.json"
}
Test Files  1 passed (1)
Tests       1 passed (1)
```

输入缺口现在只含三角色各自的 `skillLevelsByType.core` 未消费提示，以及既有 `actionInstances` 逐实例执行轴缺口；不再有 `skillLevels/skillLevelsByType：当前计算器无逐技能等级配置通道`。总伤变化包含 raw 实际等级覆盖旧 C6 推导，不能拿它冒充旧路径零 delta。

## 验证记录

- `npm run test:scope -- src/composables/__tests__/runReplayAdapter.test.ts src/core/__tests__/skillLevel.test.ts`：**2 文件 / 22 tests 全绿**。
- 14 个触达文件套件：120 tests 通过；当时 adapter 的 baseDaze 测试误把单次值再除次数，已修正并由上面 22/22 复跑覆盖。剩余 `src/core/__tests__/truncationCountDeduction.test.ts` ④ 是既有「截断不回灌资源循环」债 2 红（两预设喧响差 +113.25/+20.32），未改判据；其余 12 文件绿。
- `npx vue-tsc -b`：本任务修改文件 **0 error TS**。最终仍有 4 个非本任务文件错误：`fourAgentHitPrediction.test.ts:108,144` TS2322，`zhao1341008Attribution.test.ts:14` TS7016、`:183` TS7006；未修这些并行/既有问题。
- `git diff --check -- <本任务文件>`：退出 0。未跑全量、未 commit、未 push。

## 未闭合 seam（不得宣称全轴闭合）

1. **core 被动**：`skillLevelsByType.core` 只保留快照，不进入本次执行行通道；B16 每角色 core=7 均在 inputGaps 明示。
2. **自定义失衡提取**：`miyabi.ts` / `velina.ts` / `trigger.ts` 的 `transformSkillExecutions` 仍只接收旧标量 `dazeCoef`。通用 `extractSkillExecutions` 已按执行行实际等级，但这三个自定义转换要逐 moveId 闭合需另开通用函数接口及对应角色测试，本任务未改角色机制。
3. **axis 表直读**：`damagePoolDirect.ts` 的 `axisTableDirectMove` 兜底不生成执行行，当前直接写 catalog `mult`，没有 `exec.skillLevel` 可读；轴内表直读块不在本次闭合范围。
4. **能量/喧响/异常/gash 等资源行**：现有 catalog 只有单值且没有这些行的多档等级证据，本通道保持原值。若后续确认随等级变化，应在 `enrichExecutionPlan` 对应 patch 行消费同一个 `exec.skillLevel`/统一系数源，不得另写 Lv12 常数。
5. **固定倍率**：`fixedDamageMultiplier` 按既有口径不吃技能等级，未改变。

未修改 single-hit-reconcile/lib/测试、direct-row、coverage 或其它角色机制。
