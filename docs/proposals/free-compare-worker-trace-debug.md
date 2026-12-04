# FreeCompare Worker 内部与 runId 消息时序定性

> R3 已证明 Worker target 点击后 756ms 创建并存续 30s，但 URL/内部状态/业务回包未测。本批只追踪，不修计算或协议。

## 1. 先读文件（绝对路径）

- `/home/kaua/projects/zzz-calculator/.claude/reports/free-compare-cpu-probe-2026-12-05.md`（R2/R3 全部证据边界）。
- `/home/kaua/projects/zzz-calculator/src/views/FreeComparePage.vue` 的 `runCompare`。
- `/home/kaua/projects/zzz-calculator/src/workers/freeCompareClient.ts`、`freeCompare.worker.ts`、`freeCompareProtocol.ts`。
- `/home/kaua/projects/zzz-calculator/src/composables/freeCompare/runner.ts`（只读）。
- `/home/kaua/projects/zzz-calculator/scripts/free-compare-cpu-probe.mjs` 与探针测试（可新增独立追踪探针，不改 ui-check）。

## 2. 硬约束

- 只诊断，不改求值、协议、阈值、DOM 或测试环。优先用 CDP `Target.attachToTarget/setAutoAttach(flatten)` + `Runtime.enable/consoleAPICalled` 采集 page 与 Worker 两侧日志；`waitForDebuggerOnStart=false`，不得让 Worker 停住。
- 需要的最小时序：a `runCompare` 进入；b client `postMessage` 前（runId+payload摘要）；c Worker 模块入口、`ensureAllAgentMechanics` 前后、`ctx.onmessage` 收到 runId；d client `onmessage/onerror/onmessageerror` 收到 type/runId；e result 后 DOM 是否提交。
- 若现有探针无法直接取到上述业务时序，使用临时 `[DEBUG-FREECOMPARE]` console 插桩。**插桩必须先提交**：`[DEBUG-TEMP] ...`，提交信息写撤法，显式 `FreeComparePage.vue/freeCompareClient.ts/freeCompare.worker.ts` 路径，记录 HEAD 与 hash。
- 捕获后第二次显式路径提交**完整还原**，信息写 `撤销 <插桩hash>`；`git diff <插桩hash>^ <还原hash> -- <三文件>` 必须为空。两笔之外工人不 commit、不 push；新探针/测试留总工另行保存。
- 判读：a无=按钮；a有b无=client前置；b有而Worker入口无=加载/启动；Worker入口有而onmessage无=顶层await/模块装配；Worker收有而client收无=计算/协议；client result有而DOM无=消费侧。每个结论必须有对应时间戳日志，禁止按“最像”归因。
- 捕获窗口 20–30 秒，独立 url/out/port；CPU 与主线程指标只作辅助。原始日志写 `/tmp` 并摘入报告，payload 只记键数/队数/runId，不 dumped 大配置。
- 若 CDP 连 Worker console 也采不到，明确写未测；不能因日志沉默直接当某行未执行。收工关服务/明确 PID，`DEBUG-FREECOMPARE|DEBUG-TEMP` 在 src 为 0。

## 3. 验收命令与期望

1. 新增追踪探针的 `--help` exit=0；触达探针测试 `npm run test:scope -- <新增测试>` exit=0。
2. 隔离 Vite build + 静态服务 + 一次点击追踪：取得 a–e 的实测序列或明确断点；追踪探针 exit 与 UI exit/signal 分开。
3. 还原后 `npm run test:scope -- src/workers/freeCompareClient.test.ts src/composables/freeCompare/__tests__/freeCompare.test.ts` exit=0；两提交对拍业务文件为空、DEBUG grep=0。
4. `npx vue-tsc -b` 只记录秒级快照与本线文件；不跑全量。

## 4. 报告必须包含

- `/home/kaua/projects/zzz-calculator/.claude/reports/free-compare-worker-trace-2026-12-05.md`，首行 STATUS + zc-report。
- a–e 逐条时间戳/日志原文/是否测到、runId 对照、最终断点分类与证据边界；插桩和还原两 hash（若启用）。
- 原始日志路径、探针/UI exit、测试尾部、服务清理与 DEBUG 零残留。只提下一修复点，不在本批改业务。
