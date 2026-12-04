# 数据线指导：修复塞西莉亚 @fact 断锚（2026-12-04）

## 目标
只修 `src/mechanics/agents/secilia.ts:127` 的事实语法，使 `zc drift` 不再报该条 `parse-failed`。这是注释口径的语法修复，不改任何游戏数值或机制。

## 1. 先读哪些文件
- `/home/kaua/projects/zzz-calculator/src/mechanics/agents/secilia.ts`（重点 117–130 行及 `computeSeciliaCycle`）
- `/home/kaua/projects/zzz-calculator/src/mechanics/__tests__/secilia.test.ts`
- `/home/kaua/projects/zzz-calculator/AGENTS.md` §1 规则 16、§3 的 @fact 段
- 运行 `node scripts/zc.mjs lang` 读取事实语法单源。

## 2. 硬约束
- 只允许修改 `src/mechanics/agents/secilia.ts` 的这一条 @fact，以及指定报告文件。
- 当前主体 `1671/个人资源持有上限` 缺 `agent:` 前缀，种类 `证据` 不在合法枚举；改为 `agent:1671/个人资源持有上限` + `近似`，因为原文明确说“>6 硬上限未关闭”，不得伪升级为已确认口径。
- 除上述语法外，事实内容、证据日期、验证器、锚点、置信度及下一行复核触发器逐位保留。
- 不许改常量 `SECILIA_RESOURCE_MAX = 6`，不改 TS 运行逻辑，不改测试断言。
- 不许碰 `src/data/standardMultiplierTable.ts`、`src/composables/multiplierCoefficients.ts`、`src/data/moveFusions.ts`、`docs/GAME_TERM_TO_CODE_FIELD.md`、`src/core/anomalyPool/*`、`src/mechanics/registry.ts`、`src/mechanics/types.ts`、`src/stores/config.ts`。
- 不跑全量 verify/check:full，不 commit/push。开工 claim，收工 release --all --as <自己的agentId>。

## 3. 验收命令（逐条记录真实尾部）
1. `node scripts/zc.mjs drift`：退出码仍可为 1（其他线还有 3 条断锚）；但输出不得再含 `secilia.ts` 或 `1671/个人资源持有上限` 的 parse-failed，断锚数应由 4 变 3。
2. `npm run test:scope -- src/mechanics/__tests__/secilia.test.ts src/mechanics/__tests__/seciliaPipeline.test.ts`：退出码 0，全部测试通过。
3. `git diff --check -- src/mechanics/agents/secilia.ts`：退出码 0。
4. 能跑则 `npx vue-tsc -b`；若被并行 WIP 卡住，如实记录错误数，不因此扩大修改范围。

## 4. 报告必须包含
写到 `/home/kaua/projects/zzz-calculator/.claude/reports/data-fact-anchor-worker-2026-12-04.md`，第一行 `STATUS: done|blocked`：修改前后那一行、drift 前后断锚数、两条测试文件的通过数、每条命令退出码、实际修改文件清单、未做什么及原因。最后回复仍只给四行（完成数字/下一步/游戏语义卡点/转交）。
