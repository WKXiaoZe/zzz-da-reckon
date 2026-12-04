# ui-check 层级页签路径与默认难度曲线修复

> 根因：6c913964 起「队伍对比」是「对比与规划」工作台内工具，旧 `--tab 队伍对比` 直接点隐藏子项。只修脚本，不改页面。

## 1. 先读文件（绝对路径）

- `/home/kaua/projects/zzz-calculator/src/views/CalculatorView.vue` 190–264 行（一级桶与旧 key 别名）。
- `/home/kaua/projects/zzz-calculator/src/views/WorkbenchPage.vue` 52–94 行（6 个工具与默认 teamCompare）。
- `/home/kaua/projects/zzz-calculator/scripts/ui-check.mjs` 固定 `--tab` 与通用 `step tab:` 分支。
- `/home/kaua/projects/zzz-calculator/scripts/lib/ui-check-coverage.mjs` 默认契约识别；`ui-check-runtime.mjs` 的 `performClick`。
- `/home/kaua/projects/zzz-calculator/src/scripts/__tests__/uiCheck.test.ts`、`uiCheckStartup.test.ts`、`uiCheckCoverage.test.ts`。
- `/home/kaua/projects/zzz-calculator/.claude/reports/ui-check-p01-worker-2026-12-04.md` 147–151 行（真实失败证据）。

## 2. 硬约束

- 只改 `scripts/ui-check.mjs`、`scripts/lib/ui-check-runtime.mjs` 及对应 `.d.mts`、`scripts/lib/ui-check-coverage.mjs` 及对应 `.d.mts`、`src/scripts/__tests__/uiCheck*.test.ts`、指定报告。禁改任何 Vue、AGENTS.md、测试环/曲线/引擎文件。
- 实现通用层级路径：`--tab "对比与规划/队伍对比"` 和 `--step "tab:对比与规划/队伍对比"` 按 `/` 逐级点击；每级必须可见、命中且激活，最终段才是目标。等待 active 时用全部 active 页签里的可见最终段，不能 `querySelector` 误读一级 active。
- 保留既有单层 `--tab 复盘` 等语义。为兼容当前 AGENTS 旧命令，默认难度曲线参数组合下的旧 `--tab 队伍对比` 可映射到完整路径；兼容表集中一处、注释据 6c913964，禁止把父标签散落硬编码到多个分支。新文档示例优先显式完整路径。
- `defaultDifficultyContract()` 对旧别名与新完整路径都自动生效；其它通用流程仍按 P0-1 要求显式 coverage，不得借本批放宽。
- 四类负控与动作 fail-closed 语义逐位保留；路径中任一祖先不存在/隐藏/disabled 必须 exit=1 并指出哪一级，禁止一路点错仍 PASS。
- 不跑全量；开工 claim、收工 release；不 commit/push、不再派子代理。

## 3. 验收命令与期望

1. `npm run test:scope -- src/scripts/__tests__/uiCheck.test.ts src/scripts/__tests__/uiCheckStartup.test.ts src/scripts/__tests__/uiCheckCoverage.test.ts src/scripts/__tests__/checkTokens.test.ts`
   - 期望 exit=0；含层级拆分、每层失败归属、旧别名/新路径默认契约、active 最终段测试。
2. `node scripts/ui-check.mjs --self-test --out /tmp/ui-nav-self-test --port 9349`
   - 期望 exit=0，四类负控仍全闭合。
3. `npm run build` 后启动隔离静态服务，分别跑旧命令与新路径命令（隔离 out/port）：
   - 旧：`node scripts/ui-check.mjs --tab 队伍对比 --radio 难度曲线 --main-c --click 计算曲线 --wait-for .curve-seg ...`
   - 新：`node scripts/ui-check.mjs --tab 对比与规划/队伍对比 --radio 难度曲线 --main-c --click 计算曲线 --wait-for .curve-seg ...`
   - 期望各 exit=0；打印两级动作命中，默认 coverage 实际数非零，零 JS 错、无重叠/溢出/浮点。若共享 WIP 使 build 失败，记录失败文件并报 blocked，不得拿隔离 DOM 冒充业务页通过。
4. `npx vue-tsc -b`：秒级时间戳，本线文件 0 错；外部 WIP 不归本批。

## 4. 报告必须包含

- 路径 `/home/kaua/projects/zzz-calculator/.claude/reports/ui-check-hierarchical-tab-worker-2026-12-05.md`，首行 STATUS + zc-report 元数据。
- 旧/新两条业务页命令的完整尾部、coverage 声明/实测、截图/报告路径；祖先失败负控的实际 failure。
- 测试数、类型快照、未做项。最后四行+STATUS；退出码写 `exit=0` / `exit=1（预期失败）`。
