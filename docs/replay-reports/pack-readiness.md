# Replay pack 批量 readiness（只读）

## 入口与边界

    node scripts/replay-pack-readiness.mjs
    node scripts/replay-pack-readiness.mjs --check
    node scripts/replay-pack-readiness.mjs --json
    node scripts/replay-pack-readiness.mjs --root <扫描目录> --check

默认扫描 .zc/replay-*/**/pack/calculator-config.json，读取同目录 calculator-replay.json；loadout-snapshot.json 存在时输出 source.evidence。实现只读文件并调用 runReplayAdapter 的 adaptRunReplay、assertRunReplayCalculatorReady、summarizeReplayActionAssociations 公共 API，不写 replay 包、不改 store、不接 canonical、不补未知。

默认输出 Markdown 表；--json 输出完整结构。每包列出路径、team IDs、strictError、inputGaps、actionAssociations、save 证据、owner 可用性，并将 derived / modeled / observed 分成三列。缺字段、缺失数值或 adapter 未返回的结果统一显示 unavailable，不填 0；原始确实为 0 的值仍显示 0。provenance 按来源与规范化路径去重，affectedRows 未知时也为 unavailable。

严格探测保留原始拒绝。只有严格错误确为 bodySize 的 modeled 拒绝时，才追加一次 diagnostic(bodySize-only)：仅从诊断副本的 nullPolicy.rejectOnModeled 移除 bodySize，用于暴露后续错误；不修改 interactionInputs、teamOrder 或任何 slot。B41 因而能在同一行同时看到 bodySize 拒绝与 slot 冲突，inputGaps 在诊断也未返回时保持 unavailable。

## --check 的已知停止门

--check 不要求全部包可导入，也不把普通 strictError 当失败；它只核对下列已知语义，缺少应发现的包同样失败：

- B41：modeled bodySize 严格拒绝仍然存在；具名诊断仍暴露 teamOrder / CharacterConfig slot 冲突。
- replay-p0-followup/after/B43：bodySize=derived，不得再作为 modeled 拒绝，也不得残留 modeled bodySize openGap。历史 B43 快照不套用这条升级断言。
- 旧 B27 / B42 / B35 / B32：在 replay-pack-probe、replay-p0-association/after、replay-p0-followup/after 三条已知路径中，必须有 modeled bodySize 或对应 openGap。replay-pack-ylyq/B27 不冒充上述旧场。

## 2026-12-04 实测

共享工作区最终验收时发现 30 个 pack（递归发现是实时的，并行会话新增包会改变后续读数）。15 项已知停止门全部符合，结果只表示上述停止门没有漂移，不表示 30 包全部可导入或生产已晋升。

合成便携测试不读取真实 .zc pack：

    > npm run test:scope -- src/scripts/__tests__/replayPackReadiness.test.ts
    Test Files  1 passed (1)
          Tests  7 passed (7)
        Duration  2.15s

真实包命令输出尾部：

    - **PASSED** oldBodySize:replay-pack-probe/B42 — 旧场仍有 modeled bodySize 或对应 openGap (.zc/replay-pack-probe/B42/pack/calculator-config.json)

    --- check output ---
    checked=15 passed=15 failed=0
    result=PASS scope=known-stop-gates-only importability=not-required

    exitCode=0

未做：未修改 adapter、extract/derive、coverage、ARCHITECTURE、COMBAT_RECONCILE 或既有 pack；未自动补 bodySize、save、owner、action 关联或 slot；未跑全量检查，未提交。
