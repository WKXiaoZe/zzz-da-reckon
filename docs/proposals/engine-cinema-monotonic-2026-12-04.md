# 引擎线：全角色命座 0–6 逐级单调性覆盖（2026-12-04）

## 目标

把 `allAgentsSweep` 从 0/3/4/5/6 五档扩到 0/1/2/3/4/5/6 七档，并新增逐相邻命座的伤害**非降**检查（`after >= before`，不是要求每级严格递增）。现有 C3>C0、C5>C4、声明已实现者 C6>C0 的严格断言原样保留；纯属性级也不自动豁免非降门，若实测为零或负移动必须列数值与证据，不能凭“纯属性”名义跳过。先实测再决定是否能把非降门留为绿门；不许为了让门变绿发明豁免。

## 1. 先读哪些文件

- `/home/kaua/projects/zzz-calculator/src/composables/__tests__/allAgentsSweep.test.ts`：现有采样、伤害 Map 与三条不变量。
- `/home/kaua/projects/zzz-calculator/src/composables/cinemaUplift.ts` 第 1–40、367–369、640–940 行：逐级三态与“伤害可因资源联动负移动”的既有口径；它只能作为归因线索，不能自动当作豁免授权。
- `/home/kaua/projects/zzz-calculator/src/composables/__tests__/cinemaUplift.test.ts`：已有逐级测试写法与容差。
- `/home/kaua/projects/zzz-calculator/AGENTS.md` §1 规则 1、5、9、10、13 与 §5：触达测试、命座生效、提交/派工纪律。

## 2. 硬约束

- 只允许修改 `/home/kaua/projects/zzz-calculator/src/composables/__tests__/allAgentsSweep.test.ts`，并新建自己的报告 `/home/kaua/projects/zzz-calculator/.claude/reports/worker-cinema-monotonic-2026-12-04.md`。动手前对这两个路径 `node scripts/zc.mjs claim ...`，冲突就退出并报告。
- 不改任何生产代码、catalog、character-constellations、基线 JSON、`AGENTS.md`、`scripts/test-ring*`、`scripts/lib/test-durations.json`。尤其不要碰当前已有租约的 `src/stores/config.ts`、`src/mechanics/registry.ts`、`src/mechanics/types.ts`、`src/composables/resourceCalc/convergence.ts`、`src/composables/resourceCalc/helpers.ts`、`src/core/resource/moveLookup.ts`、`src/core/resource/rowBuild.ts`、`src/core/anomalyPool/*`。
- 必须逐位保留现有每档的时间/moveId/次数/有限值/三层收敛断言，以及 C3>C0、C5>C4、C6>C0 的数值语义。只能新增 C1/C2 采样与逐级检查，不得删断言或放宽容差。
- 非降检查必须覆盖全部六个相邻步 0→1、1→2、2→3、3→4、4→5、5→6，允许相等、不允许下降；错误信息必须给 agentId、步、前后伤害和差值。优先聚合成每角色或全库一条，避免无意义测试数膨胀。C3/C5 等已有严格提升断言不得被这个较弱的非降判据替代。
- 先跑未改文件作基线，再实现。若严格门发现 offender：不得全局豁免、不得把 `>` 改成“允许任意负值”、不得改状态表。能由既有代码注释直接证明的合法负移动也只能逐条列证据，是否收窄由总工处理；无法证明就保留红门并以 `STATUS: blocked` 交精确清单。
- 不 commit、不 push；收工必须 `node scripts/zc.mjs release --all --as <你的agentId>`。不跑 `npm run verify`、`check`、`check:fast`、`check:full`、`check:curve`。命令可能超过 5 分钟时后台跑并收日志。

## 3. 验收命令与期望输出

1. 改前：`npm run test:scope -- src/composables/__tests__/allAgentsSweep.test.ts`。期望记录基线 Test Files/Tests/Duration；若基线本身红，先记录精确失败，不归因给本任务。
2. 改后：同一命令。无 offender 时期望 `Test Files 1 passed`、`Tests` 全部 passed、失败数 0；有 offender 时严格单调门必须红且报告每个失败步，不许伪造绿。
3. `npx vue-tsc -b`。期望本文件新增 `error TS` 为 0；记录总错误数 N，共享 WIP 导致的既有错误不要修。
4. `git diff --check -- src/composables/__tests__/allAgentsSweep.test.ts`。期望 exit 0、无输出。
5. `git diff --stat -- src/composables/__tests__/allAgentsSweep.test.ts` 与 `git status --porcelain=v1 -- <两个自有路径>`。期望只显示本任务文件。

## 4. 报告必须包含什么

- 第一行 `STATUS: done`（七档+六步严格门全绿）或 `STATUS: blocked`（存在未归因 offender/基线阻断/租约冲突）。
- 基线与改后各自的 Test Files、Tests passed/failed、Duration；样本规模必须是 agent 数×7 个计算档，并列出新增测试总数。
- 六步单调门的覆盖方式；全部 66 角色是否都有 0–6 伤害样本，缺失数是多少。
- 若有 offender：逐条给 agentId、步、before、after、delta、相对百分比，附可复现命令；明确哪些只是线索、哪些已有代码证据，不做游戏语义猜测。
- `vue-tsc` 总错误数与是否由本文件引入、`git diff --check` 结果、实际修改文件清单、租约释放输出。
- 最后回复仍只给四行：完成数字/下一步/需用户的游戏语义卡点/转给谁，详细内容留在报告。
