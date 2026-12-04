# 数据线指导：核查 recordings legacy 豁免销项（2026-12-04）

## 目标
只读确认 `data/recordings/legacy.json` 中哪些角色已有完整原文契约却仍保留豁免，并区分“确定可销项”和“契约存在但校验失败/仍需补录”。现有 verify-recording 已有交集检查，本任务重在实测与逐条归因，不重复造脚本。

## 1. 先读哪些文件
- `/home/kaua/projects/zzz-calculator/data/recordings/legacy.json`
- `/home/kaua/projects/zzz-calculator/scripts/verify-recording.mjs`（102–128 行）
- `/home/kaua/projects/zzz-calculator/scripts/record-agent.mjs`（check complete 的调用方式）
- `/home/kaua/projects/zzz-calculator/scripts/lib/recording.mjs`（契约验证与来源漂移判据）
- `/home/kaua/projects/zzz-calculator/src/specs/agents/` 下与交集角色对应的 spec

## 2. 硬约束
- 这是只读审计：不得新增/删除/重写任何 `data/recordings/*.json`，不得改 legacy.json、spec、catalog、raw 或机制代码；只写指定报告。
- 不得因为契约文件存在就说可销项：只有 `check <id> complete`（或等价的 validateRecording complete）通过，才列“确定可销项”。来源漂移、原文覆盖失败、缺测试分别列。
- 不把其他并行 WIP 导致的失败算作本线问题，记录 HEAD 与文件名即可，不去修别人。
- 禁止碰倍率表/融合、registry/types/config、anomalyPool 和测量线文件；不跑全量 verify/check:full，不 commit/push。claim 报告文件，收工 release。

## 3. 验收命令（逐条含期望）
1. 用 Node 只读计算 `legacy.agentIds ∩ data/recordings/<四位id>.json`：报告交集数量与完整 id 列表；0 也是有效实测结论。
2. `npm run verify:recording`：记录退出码、Evidence contracts 数、legacy unreviewed 数及所有含“契约已完成，请移除 legacy 豁免”的 FAIL；其他 FAIL 只归因，不扩大范围。
3. 对每个交集角色执行 `node scripts/record-agent.mjs check <id> complete`：逐一记录退出码；只有通过者进确定销项清单。若交集为 0，明确写“无需逐角色重跑”。
4. `git diff -- data/recordings src/specs/agents public/static/catalog.json` 不得出现本工人产生的改动（已有并行 WIP 不属于你；报告自己的工作区文件清单只能有报告）。

## 4. 报告必须包含
写到 `/home/kaua/projects/zzz-calculator/.claude/reports/data-legacy-exemption-worker-2026-12-04.md`，首行 STATUS。必须有 HEAD、legacy 数、契约数、交集数、可销项数、契约存在但校验失败数、逐角色命令结果、verify-recording 实测尾部，以及下一步建议（不在本批直接销项）。最后回复只给四行。
