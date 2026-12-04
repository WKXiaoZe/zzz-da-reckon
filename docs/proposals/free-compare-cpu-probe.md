# FreeCompare 模板点击后的 renderer CPU 复验

> 目标：把「Worker 300s 未返回」归因为性能 / 并发 / 未测。只新增可复用诊断探针与报告，本批不改 FreeCompare 求值或 Worker 协议。

## 1. 先读文件（绝对路径）

- `/home/kaua/projects/zzz-calculator/.claude/reports/entropy-free-compare-2026-12-04.md` 26–53 行（原 blocked 全证据）。
- `/home/kaua/projects/zzz-calculator/scripts/ui-check.mjs`（step 会实时打印动作耗时；独立 `--out` 同时是唯一 chrome-profile）。
- `/home/kaua/projects/zzz-calculator/src/workers/freeCompareClient.ts`、`freeCompare.worker.ts`、`freeCompareProtocol.ts`。
- `/home/kaua/projects/zzz-calculator/src/composables/freeCompare/runner.ts`（只读，性能归因后才允许另批优化）。
- `/home/kaua/projects/zzz-calculator/docs/proposals/ui-check-hierarchical-tab-path.md`（另一工人正在修 ui-check，本批禁改它）。

## 2. 硬约束

- 只许新建 `scripts/free-compare-cpu-probe.mjs`（或一个 `scripts/lib/free-compare-cpu-probe.mjs` + 薄 CLI）、对应精确 `.d.mts`、新建 `src/scripts/__tests__/freeCompareCpuProbe.test.ts` 与指定报告/采样 JSON。**禁改** `ui-check*`、FreeCompare 页面/composables/worker、测试环、check-tokens 及任何业务实现。
- 探针可 spawn 当前 `node scripts/ui-check.mjs`，用独立 `--out /tmp/free-compare-cpu-* --port <独立值>`；从 stdout 的「点按钮「对比」」完成日志记录点击时刻。该文件在其它工人手里，启动后不得修改。
- **renderer CPU 必须真实采样**：从 ui-check 子进程的进程树找 Chromium `--type=renderer` 后代，连续读取 `/proc/<pid>/stat` 的 utime+stime，按 1 秒间隔的 jiffies 增量 / `CLK_TCK` / 实际 dt 算单核百分比（100=一个核占满）。记录每个 renderer PID，不得拿整机 CPU、主进程 lifetime `ps %CPU` 或主线程 CDP 代替。
- 点击后至少每秒 1 点；若尚未返回，至少连续 10 点。每点写 epoch_ms / dt_ms / pid / 上一拍与当前拍 CPU%，并保存原始 utime/stime 以便复核。PID 不存在、权限失败、找不到 renderer 都写 `未测` 与原因，**绝不补 0**。
- 操作判据：持续接近 100%（建议中位数 ≥80 且 ≥5 点）→性能；持续接近 0%（中位数 ≤5 且 ≥5 点）且无结果→并发/挂起；中间值或样本不足→未定论。采样不足不得以“感觉像”强行归因。
- 记录点击到 result/DOM 命中/超时的实际耗时、jsErrors 原文、最终 UI exit。若能连 CDP `Performance.getMetrics`，同步给 TaskDuration/ScriptDuration/LayoutDuration/RecalcStyleDuration 增量；性能归因**必须先给这段耗时分布**，本批仍不改代码。若 CPU≈0，再只读检查 Promise/Worker runId 消息链与 worker error 通道。
- UI 超时上限 60–90 秒，不等 300 秒；静态服务/浏览器/Node 收工清理，只杀明确 PID，禁 pkill/wsl shutdown。共享 WIP 导致 Vite build 失败时如实报 blocked，不修改业务求绿。
- 开工 zc claim 新文件；收工 zc done + release；不 commit/push、不再派子代理。

## 3. 验收命令与期望

1. `npm run test:scope -- src/scripts/__tests__/freeCompareCpuProbe.test.ts`
   - 期望 exit=0；至少覆盖 proc stat 解析、jiffies 增量百分比、进程树 renderer 过滤、PID 消失=未测、阈值不误判。
2. `node scripts/free-compare-cpu-probe.mjs --help`
   - 期望 exit=0；打印采样间隔、超时、url/port/out 参数和输出 JSON 路径。
3. `npx vite build` 后起隔离静态服务，执行探针（模板选“内置 · 角色配置对比”，coverage 按实际结果声明）：
   - 期望探针自身 exit=0 表示诊断证据完整，不代表页面 PASS；UI 的真实 exit 单列。输出至少 10 个连续采样点（若提前返回则全部点）与点击耗时。
4. `npx vue-tsc -b`：秒级时间戳，本线文件 0 错；共享 WIP 总数只作快照。

## 4. 报告必须包含

- 主报告 `/home/kaua/projects/zzz-calculator/.claude/reports/free-compare-cpu-probe-2026-12-05.md`，首行 `STATUS: done|blocked` + zc-report；原始样本 `/home/kaua/projects/zzz-calculator/.claude/reports/free-compare-cpu-samples-2026-12-05.json`。
- 采样工具/命令/进程树、间隔、次数；逐点 CPU 表（不可只给均值）、点击到返回耗时、jsErrors、UI exit、截图/JSON 路径。
- 最终归因只能是性能 / 并发 / 未测（或未定论），并列出判据计算。性能必须附 Task/Script/Layout/Style 耗时分布；未测必须写具体原因。
- 不改业务代码的声明、测试尾部、下一步建议。最后四行+STATUS，区分「探针 exit」与「UI exit」。
