# P0-1b：check-tokens 每条判据扫描面非零

> 目标：15 条 token 判据全部带机器覆盖读数；扫描器塌成空集时明确 FAIL，不再以 0 违规冒充 PASS。

## 1. 先读文件（绝对路径）

- `/home/kaua/projects/zzz-calculator/docs/UI_DESIGN_SPEC_QUESTION.md` P0-1 与两个反面案例。
- `/home/kaua/projects/zzz-calculator/scripts/lib/check-tokens/checks.mjs`（`runAllChecks` 内 15 个 `results.push`；运行时实测 `RESULT_COUNT=15`，不是数 helper）。
- `/home/kaua/projects/zzz-calculator/scripts/lib/check-tokens/scan.mjs`、`text.mjs`、`config.mjs`。
- `/home/kaua/projects/zzz-calculator/scripts/check-tokens.mjs` 与 `src/scripts/__tests__/checkTokens.test.ts`。
- `/home/kaua/projects/zzz-calculator/docs/proposals/ui-check-p01-coverage-negative-injection.md`（复用 fail-closed 思路，不改它的文件）。

## 2. 硬约束

- 只许改 `scripts/lib/check-tokens/checks.mjs`、新建 `scripts/lib/check-tokens/coverage.mjs`（如需要）、`scripts/check-tokens.mjs`（仅 `--report` 逐条打印 name/ok/coverage 与 15/15 汇总）、`src/scripts/__tests__/checkTokens.test.ts` 或新建一个 `checkTokensCoverage.test.ts`、指定报告。不得改 UI、业务数值、baselines、白名单或现有判据阈值；CLI 也需先 claim，冲突则不碰并报告。
- 禁碰 `scripts/check-guards.mjs`、`scripts/zc.mjs`、`scripts/test-ring*`、`scripts/lib/test-durations.json`、`scripts/lib/curve-test-manifest.json`、`AGENTS.md`、所有引擎/角色/spec/catalog。
- 15 条现有 `{name, ok, detail}` 的名称与既有 ok 语义逐位保留，只追加 `coverage` 元数据与「缺/空覆盖 → FAIL」。不得把既有违规数 0 错当扫描面 0，也不得借本批修 UI 红。
- 每条 coverage 至少含 `unit`（如 source-files / token-map / css-values / var-refs / style-pairs / aria-keys / halo-pairs）与 `actual`；`actual` 必须来自该判据真实读取的候选/映射/文件/键集合，不能写常量 1 或引用 violations 长度。
- `runAllChecks` 统一闭合：缺 coverage、actual 非有限数、actual<1、unit 空白，都使该条 ok=false，并在 detail 加明确 `coverage-fail`，报告扫描单位与实际值；不能用平行测试判断替代生产闭合。
- 给 15 条逐条选择真实扫描面。例如 tokens-defined→真实 var 引用，theme-parity→themeKeys，hardcoded/font-size→scanned 的真实候选，contrast→实际颜色对，naive-token-reuse→NAIVE_TOKEN_MAP，scene/tinted/input/halo→各自实际规则、选择器或颜色对；其余按实现证据定，不许泛用「仓库文件数=1」糊弄。
- hardcoded/font-size/alias 的**债务违规**仍非门禁，但 `coverage-fail` 是检查器失效，不得被 inventory 策略强制变绿。
- 负控：对 15 条逐一将真实 coverage.actual 变异为 0，经同一生产 finalizer 后必须分别变红且失败标识属于该条；删除 coverage 也必须红；恢复原始结果后 15/15 绿。至少一条真实判据用空扫描输入走完整 check 函数证明不是只测 finalizer。
- 不跑全量检查；开工 zc claim、收工 release；不 commit、不 push、不再派子代理。

## 3. 验收命令与期望

1. `npm run test:scope -- src/scripts/__tests__/checkTokens.test.ts src/scripts/__tests__/checkTokensCoverage.test.ts`（若未新建后者则只跑前者）
   - 期望 exit=0；报告 Test Files / Tests 数。必须含 15 条 actual>0、15 条逐一 zero→指定 coverage-fail、missing→FAIL、restored→15/15。
2. `node scripts/check-tokens.mjs --report`
   - 期望每条打印实际扫描单位与非零 actual，coverage-fail=0，最后仍给现有合计。派工前 `1534d2a8` 干净基线已复现 exit=1，既有语义红恰为 tokens-defined 与 tinted-contrast；本批要求这两条签名不变、零新增语义红，**不要求伪造 15/15 ok，也不把 exit=1 写成通过**。
   - 测试里的「restore 15/15」专指 15 条 coverage 闭合恢复，不是原始语义判据全绿。
3. `npx vue-tsc -b`
   - 记录秒级时间戳与 error TS 数；本线文件 0 错，主工作区外部 WIP 数字只作快照，不当干净基线。

## 4. 报告必须包含

- 路径 `/home/kaua/projects/zzz-calculator/.claude/reports/check-tokens-p01b-worker-2026-12-04.md`，首行 `STATUS: done|blocked`，随后按 zc-report 协议附元数据。
- 15 行表：判据 / unit / actual / 证据来源表达式；明确 actual 不是 violations。
- 15 条 zero 注入和 missing/restore 的实际失败文本与测试数；完整 check 空输入负控的命令与输出。
- 验收输出尾部、未做项。最后回复四行+STATUS，命令写 `exit=0` / `exit=1（预期失败）`，禁止把退出码简写成计数。
