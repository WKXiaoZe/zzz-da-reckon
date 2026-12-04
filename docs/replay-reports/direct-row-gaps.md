STATUS: blocked

# direct-row=0 诊断覆盖（工具未交付）

> **89 = strict 诊断覆盖数，不是待修数。** 三分类（应产未产 / 本无独立 direct / 映射错）尚未产出机器结论；不得把 89 个组写成 89 个引擎缺陷。

## 本轮收账

两名工人各连续中断两次；确认 inactive 后分别释放 8 条与 7 条租约，不再派第四人。主体 CLI、三分类 JSON 与最终 --check 均未交付。本报告只保留可复用证据与精确边界，不把工人提出的分类方案冒充工具结果。

## 可复用证据（工人实测消息，未由最终 CLI 复核）

- strict 89 组的 raw 行数、damage 合计、rowCalls 合计均已逐组重算到正式 single-hit JSON；其中 `state.stunned=true` 为 9 组。
- 照 1341015 的 14 组同样没有精确执行/result 行。
- B3/1171026 的 burnice-tossing 虽有唯一自定义 result 且 400.1 与 catalog 相等，但固定快照 7 条执行行没有 1171026 / burnice-tossing / benchmarkMoveId。故 **candidateMapping=0**；五组仅保留 `mapping-candidate-blocked`，不得算已证实 `moveId-mapping-error`。
- “其余 83 个无执行/result 组与 1 个 count=0 过滤组归 no-independent-direct”只是前任方案，没有最终机器产物支撑；**84 不是已交付分类数**。

## 留存与下一次最小边界

仅存 [94 行引擎桥草稿](<../../src/scripts/__tests__/diagnoseSingleHitDirectRows.test.ts>)，默认不运行真实引擎。下一次重启先只交固定快照驱动 CLI、一个 JSON 和一个 --check；输入为十份既有 strict single-hit JSON、对应 raw 与既有引擎快照，附录允许 not-run。核心机器结果落盘前，不再用 raw 扫描进度描述代码完成度。
