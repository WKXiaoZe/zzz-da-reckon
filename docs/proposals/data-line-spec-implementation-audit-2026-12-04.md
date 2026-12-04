# 数据线指导：审计 spec「实现位置：」真实锚点（2026-12-04）

## 目标
做一个静态只读审计器：找出 spec 文本中明确写出源码路径/符号但实际文件或声明不存在的「实现位置：」。先提供高置信、可复现结果，不用脆弱启发式冒充语义验收，也不在本批修改 136 处 spec 文本。

## 1. 先读哪些文件
- `/home/kaua/projects/zzz-calculator/scripts/validate-specs.mjs`（当前只查标注是否存在的逻辑）
- `/home/kaua/projects/zzz-calculator/src/specs/agents/1541.json`、`1511.json`、`1601.json`、`1581.json`（不同标注形态）
- `/home/kaua/projects/zzz-calculator/scripts/check-guards.mjs` 中 @fact 锚解析/符号解析实现（复用则抽共享，不得抄出第二套脆弱解析器）
- `/home/kaua/projects/zzz-calculator/scripts/lib/recording.mjs` 与 `src/scripts/__tests__/recording.test.ts`（仓库读取与测试风格，仅参考）

## 2. 硬约束
- 只新建 `scripts/lib/spec-implementation-notes.mjs` 与必要 `.d.mts`、`scripts/audit-spec-implementation-notes.mjs`、`src/scripts/__tests__/specImplementationNotes.test.ts` 和指定报告；不得修改现有 spec、validate-specs 或 check-guards（check-guards 已被其他线占用）。
- 递归遍历 JSON 所有字符串，不只 attributeConversions；每条命中记录 spec 文件、agentId、JSON 路径、原文片段。
- 高置信 FAIL 仅限明确可解析引用：`src/...ts#symbol`、`src/...vue#symbol`，以及带 `src/` 或 `scripts/` 前缀的明确文件路径。文件不存在、或 # 后符号无声明，才可报 missing-file/missing-symbol。
- 裸模块名、散文描述、`teammate-buffs`、调用点而非声明点、无法唯一解析的引用必须归入 unparsed/weak，不得算 FAIL。符号判据应识别函数/常量/类/接口/类型/枚举/方法/对象键；注释或字符串里的名字不算声明。
- CLI 默认人读报告且退出 0；`--json` 输出纯 JSON（summary + items）；`--strict` 仅对 missing-file/missing-symbol 退出 1；坏输入退出 2。
- 禁止改 `src/specs/agents/*.json`、`scripts/check-guards.mjs`、`src/data/standardMultiplierTable.ts`、`src/composables/multiplierCoefficients.ts`、`src/data/moveFusions.ts`、`src/core/anomalyPool/*`、`src/mechanics/registry.ts`、`src/mechanics/types.ts`、`src/stores/config.ts` 和测量线文件。
- 不跑全量，不 commit/push；claim 后动手，收工 release。

## 3. 验收命令（逐条含期望）
1. `npm run test:scope -- src/scripts/__tests__/specImplementationNotes.test.ts`：退出 0；用内存/临时夹具覆盖嵌套字符串、存在文件、缺文件、缺符号、调用点不算声明、注释不算声明、unparsed 不红、strict 退出。
2. `node scripts/audit-spec-implementation-notes.mjs --json > /tmp/spec-implementation-audit.json`：退出 0；`node -e "const x=require('/tmp/spec-implementation-audit.json'); console.log(x.summary)"` 可解析，notes 总数与扫描数非零。
3. `node scripts/audit-spec-implementation-notes.mjs`：退出 0，小结分别列 notes/resolved/weak/missing-file/missing-symbol。
4. `git diff --check -- <你的文件>`：退出 0；能跑则 `npx vue-tsc -b` 并记录错误数。

## 4. 报告必须包含
写到 `/home/kaua/projects/zzz-calculator/.claude/reports/data-spec-implementation-worker-2026-12-04.md`，首行 STATUS。必须给出 spec 文件数、命中 note 数、明确引用数、weak 数、missing-file/symbol 数；逐条列全部高置信 FAIL 的 spec/JSON 路径/引用/原因；列解析器刻意不能证明什么；附测试与类型检查真实输出尾部。不得把 weak 当真实缺陷。最后回复只给四行。
