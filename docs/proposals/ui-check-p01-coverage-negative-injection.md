# P0-1：UI 判据覆盖闭合与负向注入

> 目标：消灭「页面没渲染 / 选择器漂移 / 空集合」仍 PASS。只做工具链，不改业务页面与游戏语义。
> 执行者：depth-2 工人，独立完成；不 commit、不 push、不再派子代理。

## 1. 先读这些文件（绝对路径）

- `/home/kaua/projects/zzz-calculator/docs/UI_DESIGN_SPEC_QUESTION.md` §③ P0-1（79–83 行）与最终执行顺序。
- `/home/kaua/projects/zzz-calculator/scripts/ui-check.mjs`（重点 306–594：流程、DOM 体检、failures、退出码）。
- `/home/kaua/projects/zzz-calculator/scripts/lib/ui-check-runtime.mjs`（可单测判定核心与页内函数注入约束）。
- `/home/kaua/projects/zzz-calculator/src/scripts/__tests__/uiCheck.test.ts`（动作 fail-closed 与接线回归）。
- `/home/kaua/projects/zzz-calculator/src/scripts/__tests__/uiCheckStartup.test.ts`（真实 CLI 失败产物协议）。
- `/home/kaua/projects/zzz-calculator/src/scripts/__tests__/checkTokens.test.ts` 440–495 行（既有错误底墨负向样本，复用，不重复造颜色系统）。
- `/home/kaua/projects/zzz-calculator/docs/UI_THEME_GUIDE.md`（若动样式则必读；本任务原则上不动样式）。

## 2. 硬约束

- **只许改/建**：`scripts/ui-check.mjs`、`scripts/lib/ui-check-runtime.mjs`、新建的 `scripts/lib/ui-check-*.mjs` 及对应精确 `scripts/lib/ui-check-*.d.mts`、`src/scripts/__tests__/uiCheck*.test.ts`、本指导指定的工人报告。声明必须与 `.mjs` 同批且按实际导出写精确参数/返回结构，禁止 `ts-ignore` 和以 `any`/`unknown` 主要返回值冒充类型。若确需额外文件，先停下手并在报告说明，不许自行扩到业务 Vue。
- **禁碰**：`scripts/test-ring*`、`scripts/lib/test-durations.json`、`scripts/lib/curve-test-manifest.json`、`scripts/check-guards.mjs`、`scripts/zc.mjs`、`AGENTS.md`、`src/composables/difficultyCurve*`、全部引擎/角色/spec/catalog 文件。
- 既有语义逐位保留：动作未命中/disabled/不可见必须红；`rawNumberLeaks` 的 ≥7 位小数与 NaN/Infinity 口径不变；失败产物 finally 落盘与 stale 轮换不变；默认命令的既有动作顺序不变。
- **每条正式 UI 流程必须有覆盖契约**：至少声明可见控件最小数、必须出现文本；有表格/图表标注的流程分别声明其选择器与最小数。实测数必须 `>=1` 且达到声明下限；缺契约、契约下限为 0、选择器空集、必须文本缺失均 FAIL。报告输出声明数/实测数，不能只写 PASS。
- 默认「队伍对比 → 难度曲线 → 计算曲线」流程在原命令不新增参数时就要有内置契约（至少控件、曲线摘要表、曲线标注/曲线段与关键文本）。通用 `--step` 流程用可重复 `--expect` / `--expect-text`（或等价机器可读参数）声明；缺契约必须给出迁移示例并非零退出。
- **负向注入必须走同一生产判定函数**，禁止测试里另写一套“应该红”的平行逻辑。覆盖 4px 表格横向溢出、两标注重叠、一个原始浮点、一组错误亮暗底墨。颜色负样本可复用现有 `checkTokens` 真实谓词/测试，但报告须指出它对应的现有判据；若新写 DOM 对比度检查，不得借机完成 P0-4 全站表面合成。
- 每类注入都要证明：正常样本绿；单独注入后指定判据红、退出码 1；撤销后恢复绿。注入后的 failures 必须含该判据固定标识且无任何非预期失败，禁止「注入把 DOM 搞坏所以总之红」。至少溢出/重叠/浮点三类要有 DOM 级或真实 CLI 级负控，不只断言正则/helper 名字。
- 不跑全量 `verify/check:full/check:curve`，不启动长时间重度测试。构建或静态服务若做，必须短任务、可中断、端口/输出目录隔离。
- 开工用 `node scripts/zc.mjs claim <自己的文件…>`；收工 `node scripts/zc.mjs release --all --as <你的agentId>`。不要 commit/push。

## 3. 验收命令（逐条记录尾部实测）

1. `npm run test:scope -- src/scripts/__tests__/uiCheck.test.ts src/scripts/__tests__/uiCheckStartup.test.ts src/scripts/__tests__/checkTokens.test.ts`
   - 期望：退出 0；若新增 `uiCheck*.test.ts` 必须一并显式列入命令；报告给 `Test Files` / `Tests` 实测数。
2. `node scripts/ui-check.mjs --help`（若没有 help，可实现为不启动浏览器的用法输出）
   - 期望：退出 0；打印覆盖契约参数、至少一个含最小数的示例、缺契约会 FAIL 的说明。
3. 缺覆盖契约的通用流程负控（用不存在 Chromium 的隔离 HOME 也可以，但必须在启动浏览器前判契约）：
   `HOME=/tmp/zzz-ui-no-contract-home node scripts/ui-check.mjs --step "wait:任意文本" --out /tmp/zzz-ui-no-contract`
   - 期望：退出 1；失败含「缺覆盖契约」和 `--expect` 示例；不能因先找不到 Chromium 而掩盖契约错误。
4. 四类负向注入：运行你实现的自测命令（优先真实 DOM/CLI，无业务 build 依赖），例如 `node scripts/ui-check.mjs --self-test`。
   - 期望：总退出 0 表示“负控 Harness 正确抓到全部缺陷”；输出逐项含 baseline=PASS、overflow-4px=FAIL、label-overlap=FAIL、raw-float=FAIL、wrong-ink=FAIL、restored=PASS，并附实际测量值（4px、1 对、1 处、对比度比值）。若某项无法做到，报 blocked，禁止降级成只测源码字符串。
5. `npx vue-tsc -b`
   - 期望：记录 `error TS` 数；能跑则与开工 HEAD 的干净 worktree 对拍，本线 0 增量。若被共享 WIP 阻断，照实记录，不为了提交等待。

## 4. 报告必须包含

- 报告路径：`/home/kaua/projects/zzz-calculator/.claude/reports/ui-check-p01-worker-2026-12-04.md`，首行 `STATUS: done|blocked`，随后附机器协议注释（mode/files/stopGates/evidence 按当前 zc-report 格式）。
- 改动文件清单、覆盖契约模型与默认流程的声明数/实测数；明确通用流程缺契约时的行为。
- 四条负向注入各自命令、生产判据名称、注入前后退出码与实测值；错误底墨复用既有测试时给出精确测试名。
- 验收命令 1–5 的尾部输出；测试总数、类型错误增量；没做什么及原因。
- 最后回复仍只给四行：完成（数字）/下一步/卡点/转交，并带一行 `STATUS`。
