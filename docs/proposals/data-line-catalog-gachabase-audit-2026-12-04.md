# 数据线指导：全库 catalog ↔ gachabase 招式字段对拍（2026-12-04）

## 目标
做一个可重复、纯只读的全库审计，逐 moveId 报告缺缓存、单边缺招、缺数值行、两边不等与量级异常；同时把现有同步脚本的字段换算表提成单一事实源，禁止在审计器里另抄公式。审计只暴露差异，不批量“修”catalog。

## 1. 先读哪些文件
- `/home/kaua/projects/zzz-calculator/scripts/sync-gachabase-agent-rows.mjs`（FIELD_ROWS、Lv12 与缩放口径）
- `/home/kaua/projects/zzz-calculator/scripts/audit-gachabase-fields.mjs`（字段覆盖与消费端职责，勿重复造同一检查）
- `/home/kaua/projects/zzz-calculator/scripts/audit-catalog-level60.mjs`（CLI/退出码模式）
- `/home/kaua/projects/zzz-calculator/scripts/lib/nanoka-move-rows.mjs`（`actionTime` 单源）
- `/home/kaua/projects/zzz-calculator/src/types/catalog.ts`（agentSkills/moves/rows 结构）
- `/home/kaua/projects/zzz-calculator/docs/DATA_FETCHING.md` 的 gachabase 倍率口径段
- `/home/kaua/projects/zzz-calculator/src/scripts/__tests__/recording.test.ts`（脚本测试风格，仅参考，不改）

## 2. 硬约束
- 允许改 `scripts/sync-gachabase-agent-rows.mjs` 仅为抽取共享映射；新建 `scripts/lib/gachabase-move-rows.mjs` 与必要 `.d.mts`、`scripts/audit-catalog-gachabase-moves.mjs`、`src/scripts/__tests__/gachabaseMoveRows.test.ts`、`src/scripts/__tests__/catalogGachabaseMoveAudit.test.ts` 和指定报告。不得改其他文件。
- 同步行为必须逐位保持：damage/daze=(base+step×11)/100；anomaly/ether/gash=/100；energy/decibel/sharpness/adrenaline=/10000；round4、新增零值行跳过、动作时间仍调用既有 `actionTime`。不得处理耗能 `sp_consume`（其他线领地）。
- 审计至少区分：missing-cache / raw-only-move / catalog-only-move / missing-row / unequal / magnitude-suspect / expected-zero-missing。不得把“raw 非零而 catalog 有意未录”自动判成该修；只给证据与分类。
- 默认 report-only 退出 0；`--strict` 在 missing-row/unequal/magnitude-suspect 时退出 1；输入损坏退出 2。支持 `--agent <id>` 与 `--json`，JSON 必须含 summary 与 issues，不能混入非 JSON 日志。
- 禁止网络抓取，禁止改 `public/static/catalog.json`、`data/raw/**`、`src/data/standardMultiplierTable.ts`、`src/composables/multiplierCoefficients.ts`、`src/data/moveFusions.ts`、`src/core/anomalyPool/*`、`src/mechanics/registry.ts`、`src/mechanics/types.ts`、`src/stores/config.ts`，禁止碰 `scripts/test-ring*`、`scripts/lib/test-durations.json`、`scripts/lib/curve-test-manifest.json`。
- 不跑全量 verify/check:full，不 commit/push。开工 claim 所有将改文件，收工 release。

## 3. 验收命令（逐条含期望）
1. `npm run test:scope -- src/scripts/__tests__/gachabaseMoveRows.test.ts src/scripts/__tests__/catalogGachabaseMoveAudit.test.ts`：退出 0；至少覆盖 Lv12、五类缩放、零值缺行、单边招式、不等值、量级异常、strict 退出判定。
2. `node scripts/sync-gachabase-agent-rows.mjs 1611`：退出 0；必须是 dry-run，不得写 catalog；记录刷值/新增数，重构前后同输入结果一致（重构前先留存一次输出）。
3. `node scripts/audit-catalog-gachabase-moves.mjs --json > /tmp/catalog-gachabase-audit.json`：退出 0；`node -e "const x=require('/tmp/catalog-gachabase-audit.json'); console.log(x.summary)"` 可解析并打印非零 compared 数。
4. `node scripts/audit-catalog-gachabase-moves.mjs --agent 1611`：退出 0，有人读分类小结。
5. `git diff --check -- <你的文件>`：退出 0；能跑则 `npx vue-tsc -b` 并记录错误数。

## 4. 报告必须包含
写到 `/home/kaua/projects/zzz-calculator/.claude/reports/data-catalog-gachabase-worker-2026-12-04.md`，首行 STATUS。必须有：全库缓存/角色/move/字段 compared 数；七类 issue 各自数量；按字段的不等数；最多 20 个最高价值差异样例（agentId/moveId/field/catalog/expected/倍率）；同步 dry-run 重构前后输出；测试与类型检查实测尾部；明确“只审计未修数”。最后回复只给四行。
