# P0-3a：全图表标注语义标记（为碰撞/裁切判据铺路）

> 本批只做 DOM 语义标记与源码回归，不改 `ui-check`（P0-1 工人正在改），不改几何与业务值。

## 1. 先读文件（绝对路径）

- `/home/kaua/projects/zzz-calculator/docs/UI_DESIGN_SPEC_QUESTION.md` P0-3（91–96 行）。
- `/home/kaua/projects/zzz-calculator/docs/proposals/ui-check-p01-coverage-negative-injection.md`（覆盖契约与负控口径；不要改它）。
- `/home/kaua/projects/zzz-calculator/src/views/teamCompare/CurveMode.vue` 与 `ScatterMode.vue`。
- `/home/kaua/projects/zzz-calculator/src/components/ImpactChart.vue`。
- `/home/kaua/projects/zzz-calculator/src/components/charts/` 下含 SVG `<text>` 的组件。
- `/home/kaua/projects/zzz-calculator/src/composables/charts/stepLabelLayout.ts`（现有避让逻辑，只读不改）。

## 2. 硬约束

- 只许改上述 `CurveMode.vue`、`ScatterMode.vue`、`ImpactChart.vue`、`src/components/charts/*.vue`，新建 `src/scripts/__tests__/chartLabelContract.test.ts`（或一个等价新测试文件）与报告；不得改 `scripts/ui-check*`、其他页面、引擎/角色/spec/catalog。
- 禁碰 `ManualBoardPage.vue`（当前有别人 WIP）、`scripts/test-ring*`、`scripts/lib/test-durations.json`、`scripts/lib/curve-test-manifest.json`、`AGENTS.md`、`scripts/zc.mjs`、`scripts/check-guards.mjs`。
- **逐位保留所有文字、坐标、class、样式、事件与组件输入输出**。本批只加 `data-*` 属性和测试，不修重叠、不调位置。
- 每个受管 SVG 根加 `data-chart-root`（同组件多 SVG 时用稳定后缀区分）；每个需要碰撞/裁切体检的数据标注加 `data-chart-label`，并加 `data-chart-label-kind="value|reference|tooltip"`。
- 坐标轴 tick、轴标题、图例 **不加** `data-chart-label`，用 `data-chart-axis` 或注释明确排除；不得把全页 `<text>` 做 pairwise。旋转轴文字同样排除。
- 每个标注必须属于一个 `data-chart-root`，多系列仍按同一图表根分组。现有 `.curve-jump-label` 逐字保留并补新属性。
- 静态盘点已落 `.claude/reports/ui-chart-label-p03a-static-inventory-2026-12-04.md`：本批 10 个 SVG 文件、11 个 root、47 个 `<text>` 候选；47 不是全收指标，axis/标题/图例仍排除。5 个 3D/Canvas 组件不能靠 DOM 判据冒充覆盖，单列后续像素或几何判据。
- 本批不要求裁切容器标记（P0-3b 做）；但报告须列出每组件实际标记数与排除数，给下一批可直接消费的清单。
- 开工 `zc claim` 自己文件；收工 `zc release --all --as <agentId>`；不 commit、不 push、不再派子代理。

## 3. 验收命令与期望

1. `npm run test:scope -- src/scripts/__tests__/chartLabelContract.test.ts`
   - 期望退出 0；报告 Test Files / Tests 数。测试需真实读取本批 Vue 源码，断言根/标注/excluded 数量非零且所有受管标注属于根。
2. 负向测试：临时构造缺根标注、把 axis tick 错标成 `data-chart-label`、或删掉一个既有标记，测试必须失败；恢复后绿。可用测试 fixture 变异，不必改回生产文件。
3. `npx vue-tsc -b`
   - 期望记录 `error TS` 数；干净基线 64aac858 已实测 26 个存量错误，本线只允许 0 增量；共享 WIP 导致无法比较时如实记录。

## 4. 报告必须包含

- 路径 `/home/kaua/projects/zzz-calculator/.claude/reports/ui-chart-label-p03a-worker-2026-12-04.md`，首行 `STATUS: done|blocked`，随后按 zc-report 协议附元数据。
- 每文件表格：chart-root 数、value/reference/tooltip 标注数、axis 排除数；总计必须非零。
- 证明未改几何/文本的 diff 统计（只允许 data 属性与测试）；测试尾部输出、类型错误增量、未覆盖组件清单。
- 最后回复四行 + STATUS，长内容只进报告。
