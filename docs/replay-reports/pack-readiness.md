# Replay pack 批量 readiness（只读）

## 入口与边界

    node scripts/replay-pack-readiness.mjs
    node scripts/replay-pack-readiness.mjs --check
    node scripts/replay-pack-readiness.mjs --json
    node scripts/replay-pack-readiness.mjs --root <扫描目录> --check
    node .zc/replay-final-x51/audit.mjs

默认扫描 .zc/replay-*/**/pack/calculator-config.json，读取同目录 calculator-replay.json；loadout-snapshot.json 存在时输出 source.evidence。实现只读文件并调用 runReplayAdapter 的 adaptRunReplay、assertRunReplayCalculatorReady、summarizeReplayActionAssociations 公共 API，不写 replay 包、不改 store、不接 canonical、不补未知。

默认输出 Markdown 表；--json 输出完整结构。每包列出路径、team IDs、strictError、inputGaps、actionAssociations、save 证据、owner 可用性，并将 derived / modeled / observed 分成三列。结构化 JSON 另含 replayCounts 与 packSlotAlignment：前者保留 hits/总伤/action/cast/openGaps，后者仅按 agentId 核包内 replay.team、CharacterConfig 与 resolved actionInstances.slot，不冒充 raw teamOrder 证据。缺字段、缺失数值或 adapter 未返回的结果统一显示 unavailable，不填 0；原始确实为 0 的值仍显示 0。

严格探测保留原始拒绝。只有严格错误确为 bodySize 的 modeled 拒绝时，才追加一次 diagnostic(bodySize-only)：仅从诊断副本的 nullPolicy.rejectOnModeled 移除 bodySize，用于暴露后续错误；不修改 interactionInputs、teamOrder 或任何 slot。诊断 complete 不等于生产导入，更不等于 canonical。

## --check 的新旧历史门

--check 不要求全部包可导入，也不把普通 strictError 当失败；它只核对下列已知语义，缺少应发现的包同样失败：

- 旧 replay-pvy-b41：保留 B41.bodySize 与 B41.slotConflict。modeled bodySize 严格拒绝仍然存在；具名诊断仍暴露 teamOrder / CharacterConfig slot 冲突。其 supplied save=unproven 历史不得回写。
- 新 replay-final-x51/B41 与 B38：各有独立的 X51.<场次>.bodySize / teamOrder / save / counts 四门，不复用旧 B41 门名。
  - bodySize：large/modeled 仍严格拒绝，affectedRows=hits。
  - teamOrder：包内 team/config/全部 resolved actions 按 agentId 零错位，bodySize-only 诊断 complete 且无 slot 冲突；B41 四条 ex-Vivian-1/2/3/6 均为 agentId=1331、slot=1。raw teamOrder 另由独立审计核对。
  - save：bracketed-identical 且 consistentWithBattle=true。B38 的改善来自新存档及其前后夹逼证据，不是 teamOrder 补丁效果。
  - counts：B41=2456 hits / 271269657 总伤 / 182 actions / 178 casts / 25 openGaps；B38=2441 / 260398886 / 172 / 166 / 26。castMoveId 与 fullActionBounds 分别等于 cast 数，resolved/countUnit/timeBasis 等于 action 数。
- replay-p0-followup/after/B43：bodySize=derived，不得再作为 modeled 拒绝，也不得残留 modeled bodySize openGap。历史 B43 快照不套用这条升级断言。
- 旧 B27 / B42 / B35 / B32：在 replay-pack-probe、replay-p0-association/after、replay-p0-followup/after 三条已知路径中，必须有 modeled bodySize 或对应 openGap。replay-pack-ylyq/B27 不冒充上述旧场。

## 2026-12-05 更新（X72 字段交付）

当前 **33 项 known stop gates = 旧 23 + X72.B41 10**。新增门只读同场 B41 pack，不声明全局 capture-requirements 5/5 PASS：

| gate | 当前必须保留的判据 |
|---|---|
| `X72.B41.saveHeads` | supplied loadout 为 bracketed-identical，双头路径不同且 `before<captureStart<captureEnd<after`；不代替 raw `unproven` |
| `X72.B41.saveSha` | before/after 各自 `sha256` 均 absent；selected save 顶层 SHA 与 bracketed-identical 均不代替双头 SHA |
| `X72.B41.EX1.proxyTime` / `EX2.proxyTime` | 65.917 / 77.903 仅为 `resourceSpend` 代理时间，不接原生 cast 时间 |
| `X72.B41.EX1.parentHitSeq` / `EX2.parentHitSeq` | 各 9 个 linked hits 无有效 `parent_hit_seq`；`absent` 与字面 `null` 分列，任一非空值即 blocked |
| `X72.B41.EX1.castIdentity` / `EX2.castIdentity` | `castMoveId/castStart_s/castEnd_s=null`、`fullActionBounds=false`，linked hits 无有效 `cast_instance_id`；resourceSpend 不升级 castInstance |
| `X72.B41.EX1.moveIdCandidate` / `EX2.moveIdCandidate` | 1331010 仅是 `linked-hit-candidate-not-cast-id`；damage_owner_id/skill_id 佐证不升级 reader-cast/exact moveId |

所有旧门原样保留；任一新增门 blocked 不会被其他门抵消。`--check` 的 PASS 仍只表示这些已知状态符合断言，不代表包整体可导入或采集已闭合。

**B43 作用域**：`.zc/replay-p0-followup/after/B43/pack` 是 **2026-11-28 Battle 43**，x72 三人 1431/1481/1491 证据来自 **2026-12-03 Battle 43**。二者不是同一场，因此没有 `X72.B43.*` 包级门，也不对该旧包启用 X72 证据提取；新场 save/parent/template/bodySize/entity mapping 只由独立 raw 审计与交付报告记录，保持无同场 pack 的 blocked 状态。禁止用旧场的 1581/1561/1641、1915 hits 或 supplied 双头替代新场证据。

StartedSkillName、显式 entity→agentId、raw template/observed bodySize、全局五门与机制优先级/8s/Note 上限不由包级门推断。派生 cast 字段不接生产执行轴；`damage_owner_id` 不代替显式实体映射。

## x51 独立 raw 审计（2026-12-04）

暂存只含 x51 out/b41-replay-new 与 b38-replay-new 的 config/replay/loadout/summary 八个 JSON；脚本直接解析原始 combat-log.json 和暂存包，不采用报告中的验收数字。raw build.rows 提供 member→agent_id，逐项断言 raw teamOrder.order=team.slot=CharacterConfig.slot=每个 resolved actionInstance.slot。

    > node .zc/replay-final-x51/audit.mjs
    B41 alignment=188/188 mismatches=0 hits=2456 totalDamage=271269657 actions=182 casts=178 save=bracketed-identical/consistentWithBattle=true bodySize=large/modeled openGaps=25
    B38 alignment=178/178 mismatches=0 hits=2441 totalDamage=260398886 actions=172 casts=166 save=bracketed-identical/consistentWithBattle=true bodySize=large/modeled openGaps=26
    AUDIT PASS battles=2 packFiles=8 alignmentChecks=366 mismatches=0 canonical=false
    exitCode=0

B41 的四条 resourceSpend 代理另逐项断言 slot=1；总伤由 replay hits 重算并与 byOwner、replay.summary、summary.metrics 交叉核对。该结果只表示可关联证据满足新门，不晋升 canonical。

## 当前逆向仓通用 teamOrder 门

x51 审计的 DD8C4E… export.py 是历史快照，其 fail-open 不再描述当前实现。当前逆向仓 b6b9681d89facda44f4302471b2619cc87ee5731（2026-12-04 06:35 +0800，replay: align team slots to raw teamOrder and fail closed on conflict）已在 HEAD 66da971 祖先链中；只读核验时 export.py SHA256=1a1f35df840b9323ee4ef55f42b7239a3aa2d2c4abdbcc313ff79e61785ea052，目标文件无 WIP。conflict/invalid、缺 basis、build 重名、entity_id 逆序与 raw team/config/action 三通道均有定向覆盖，因此 x51 报告所列通用 teamOrder 机器门可关闭；这不闭合原生 cast/move 身份或执行轴。

    > /mnt/f/code/Python/Python310/python.exe -B tools/collection-checks/test_calculator_replay.py TeamOrderTests TeamOrderCheckTests TeamOrderEndToEndTests
    Ran 15 tests in 1.670s
    OK
    exitCode=0

## 2026-12-04 readiness 实测

共享工作区最终验收时发现 32 个 pack（递归发现是实时的，并行会话新增包会改变后续读数）。23 项已知停止门全部符合：旧 15 项加 x51 新 8 项。结果只表示上述停止门没有漂移，不表示 32 包全部可导入或生产已晋升。

合成便携测试不读取真实 .zc pack：

    > npm run test:scope -- src/scripts/__tests__/replayPackReadiness.test.ts
    Test Files  1 passed (1)
          Tests  10 passed (10)
        Duration  2.19s
    exitCode=0

真实包命令输出尾部：

    - **PASSED** X51.B41.teamOrder — x51 新包包内 team/config/182 actions 已按 agentId 对齐，bodySize-only 诊断无 slot 冲突 (.zc/replay-final-x51/B41/pack/calculator-config.json)

    --- check output ---
    checked=23 passed=23 failed=0
    result=PASS scope=known-stop-gates-only importability=not-required
    exitCode=0

未做：未修改 adapter、extract/derive、coverage、ARCHITECTURE、COMBAT_RECONCILE、旧 x48 包或外部逆向仓；未自动补 bodySize、save、owner、action 关联或 slot；未把派生 cast 字段升级为生产执行轴；未跑全量检查，未提交。

## 2026-12-05 X72 实测与基线隔离

触达测试为 13/13 通过。真实包当前 A=本 readiness + 当前 adapter WIP：`checked=33 passed=29 failed=4`，新增 10 门全部通过。B=HEAD `77846624c40a640a70890b654edb4e50c41ce1fd` readiness + 同一 adapter WIP：`checked=23 passed=19 failed=4`；A/B 四红签名完全相同，均为 `B41.bodySize`、`B41.slotConflict`、`X51.B41.bodySize`、`X51.B41.teamOrder`，故本改动旧门 delta=0、净增 10 个通过门，不能写成 33/33。C=HEAD readiness + HEAD adapter 在门计算前因 `summarizeReplayActionAssociations is not a function` 退出，不伪写 23/23。未放宽旧门，也未接受 `event outside battle bounds` 充当 bodySize/slot 证据。

独立 `node .zc/x72-readiness-worker/audit.mjs` exit 0：直接解码 B43/B41 raw 与 B41 pack，确认 B43 无同场 pack、B41 EX1/EX2 各 9 个 parent/cast 链接均 absent、B40/B41 StartedSkillName 列均 absent。该 exit 0 仅表示当前 observed/missing 状态符合断言，不是 capture-requirements 5/5 PASS。
