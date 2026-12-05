STATUS: hand_back
HAND_BACK_REASON: 实战 predecessor/tick 必须修改 Boundary 外的上游 logger/archive，且 3.5.0 direct hook 仍未证实；本线只完成离线接收器，不擅自扩写 DLL/协议。
<!-- zc-report
{
  "version": 1,
  "task": "disorder-observability-capture",
  "mode": "candidate",
  "status": "promotion_blocked",
  "files": [
    "scripts/experiments/disorder/observability_capture.mjs",
    "scripts/experiments/disorder/observability_capture.test.mjs"
  ],
  "stopGates": [
    {
      "id": "runtime-direct-capture",
      "state": "blocked",
      "reason": "Existing raw/replay schemas have no declared direct predecessor/tick link; the 3.5.0 runtime hook is outside this mandate's edit boundary.",
      "evidence": ["docs-local/disorder-observability-capture-20261205/existing-raw-capture-audit.json"],
      "marker": "PENDING_COLLECTION"
    },
    {
      "id": "two-independent-diagnostics",
      "state": "blocked",
      "reason": "No new independent real battle has been captured; synthetic tests do not change real coverage or the frozen H2 gate.",
      "evidence": ["docs-local/disorder-observability-capture-20261205/self-test-results.json"],
      "marker": "newIndependentRealBattles"
    }
  ]
}
-->

# Disorder 异常可观测性采集：raw/replay 复查、fail-closed sidecar 与实战交回（2026-12-05）

## 0. 结论

1. **旧数据不能无猜测派生 predecessor_result_seq、last/next tick event id 或直接 tick phase。** 本轮按冻结的 16 场清单扫描 combat-log、state/events/hits、damage-result、per-hit-log、倒计时旁路和已有 recalc-pack：131 个现存文件中 direct 候选列为 0。原始泛型指针/order 的存在不构成已确认语义，故没有实现离线猜链接。
2. **原 H2 没有也不许翻绿。** 在临时目录复跑冻结全审计，结果 SHA-256 仍为 c6a070c771c391a3e2b2e809a132ce823c99d06c656dccb3895cf50e7db7cebd：H1=PASS、H2=FAIL、predecessor/tick/joint=0/211、最小契约 golden=49/49 PASS。
3. **已完成独立、可选、fail-closed 的采集接收与验收器。** observability_capture.mjs 不 import、不调用、不写入生产 replay；只读 raw/combat-log 和新增 sidecar，输出独立报告。重复、自链、悬空、非 anomaly predecessor、错误 ID scope、derived 冒充 direct、缺字段均拒绝；整行缺失留在分母中。
4. **实战运行时采集仍待上游实现和两场新日志。** 3.5.0 direct Disorder/tick 入口仍是 UNRESOLVED，必须在上游 DLL/采集协议完成 direct hook；本线没有新独立真实覆盖，不把 synthetic PASS 当真实覆盖。已知上游接口与未决 direct 前置见 §5。

## 1. 证据范围与反馈环

- 输入只使用既有 active-log-audit-results.json 中冻结的 diagnostic/validation/secondary 16 场，不发现、打开或消费未来 holdout。
- 扫描器输入 SHA-256 与原冻结结果相同：c6a070c771c391a3e2b2e809a132ce823c99d06c656dccb3895cf50e7db7cebd。
- 新反馈环一：node scripts/experiments/disorder/observability_capture.mjs scan-existing ...，回答旧 raw/replay 是否声明 direct 字段；实测 NO_DECLARED_DIRECT_FIELDS，exit 0。
- 新反馈环二：node --test scripts/experiments/disorder/observability_capture.test.mjs，10/10；覆盖 95% 边界、两场独立门、非法引用和 replay 字节不变。
- 原反馈环：带原 rules/diagnostic SHA 在临时目录运行 active_log_audit.mjs；H2 仍 FAIL，golden 49/49，结果字节 SHA 未变。

## 2. 逐字段判断：为什么不做离线 derivation

| 候选 | 既有实测/一手语义 | 分类与决定 |
|---|---|---|
| capture_id + result_seq | combat-log fields 将 result_seq 定义为当前 capture raw damage-result 流序号；原 H1 为 211/211 | observed 事件键，可用；不是 predecessor/tick 链接 |
| predecessor_result_seq | 16 场 hits/buffSpans、per-hit-log 120 列、damage-result 95 列、state/events 泛型列及已有 replay pack 中均无此声明列 | 必须新增 direct 采集 |
| state.tsv modA/modX/modD | 能观察 AbnormalBuff 生命周期、泛型 self/a/b/c/d 与 order；COMBAT_RECONCILE.md:690-730 只声明生命周期，不声明 apply result_seq 或 Disorder victim 外键 | 可辅助诊断，不得把最近 modA 当 predecessor |
| last_tick_s | buffSpans 是合并聚合；recon-log-field-requests.md:27-45 明确 50ms 内刷新合并且 last_tick_s 只是刷新合并 | observed 聚合，不能替代 last/next tick event id 或 phase |
| Anomaly proc 行 | client_name/ability 可识别部分异常结算/DoT 行，但行名没有稳定 owning-instance/tick 外键 | 同刻、同 target、最近行仍是 inferred |
| last/next tick event id | 上述 131 个文件无声明列；recalc-pack meta.json:43-47 明确异常实例 ID 不可得 | 必须新增 direct 采集 |
| tick_phase_s/ms/ticks | 旧 schema 无 direct phase；elapsed_ms 是直接事件时间，time_s 是派生时钟，但周期 floor 或临近 DoT 不能证明结算时读取的 phase | 必须新增 direct 采集，或由 direct tick id 建立 |
| result_ptr | combat-log fields 明确 pooled/reused，绝不是唯一 hit id | inferred，禁止链接 |
| result_order/order | recalc-pack meta.json:6-11 明确 order 仅同刻稳定排序，不参与时间换算 | 不能把时间/顺序邻近当因果 |

上游一手调查同样未闭合，而不是本线忽略已有解法：

- /mnt/f/zzz_upgrade/_reverse_engineering/_scratch/dispatch/disorder-direct-20261202/out/report.md:9-17：direct 入口 UNRESOLVED，未从 hits/ratio/喧响反建事件。
- 同报告 :41-48：event_id、target、victim_instance_id 均不可得。
- /mnt/f/zzz_upgrade/_reverse_engineering/tools/collection-checks/disorder-event-evidence.py:1-20：现有 B27/B12 direct 日志 84B/0 行；event stream 必须保留 derived/inferred 标签和歧义，不能提升为 direct。
- Battle 11 recalc-pack/meta.json:43-47：异常实例 ID、单枚耀变强度不可得；本线不估算填充。

因此没有“唯一最近行所以就是因果”的 derivation。即便某场可用时间得到唯一候选，也只能记 inferred_candidate，coverage 仍为 0。

## 3. 已实现的独立 sidecar 接线

### 3.1 文件与权限

- scripts/experiments/disorder/observability_capture.mjs：候选采集扫描器 + 两场验收 CLI；Node built-ins only。
- scripts/experiments/disorder/observability_capture.test.mjs：10 个 node:test 回归测试。
- docs-local/disorder-observability-capture-20261205/two-diagnostic-manifest.example.json：两场 manifest 模板。
- 未改任何生产 replay/exporter/adapter、生产伤害引擎、manualBoardData 或原始日志。

### 3.2 sidecar v1

每场一个 JSON，顶层严格为：

- schema = disorder-observability/1
- battle、gameVersion：必须与本场 manifest/combat-log 一致
- captureMode = runtime-direct
- loggerBuild、sourceSha256：采集二进制与源码血缘
- events：每个 valid Disorder 一行；运行时未知必须显式 null，不能省略字段或填最近候选

每个 event 严格为：

- capture_id、result_seq：本场 Disorder 事件键
- predecessor_result_seq：同 capture、非 self、恰好解析到一条 skill_id=anomaly 行；否则整个输入无效
- last_tick_event_id、next_tick_event_id：capture 内唯一的 opaque direct id，可 null
- tick_phase_ms：direct 非负有限数，可 null；单位固定在字段名，不靠文档猜
- id_uniqueness_scope = capture

tick observed = last id、next id、tick_phase_ms 至少一个 direct 非空；joint = predecessor 与 tick 同时 observed。null 是合法“运行时未知”，但会降低覆盖；缺整行不会从分母消失。

### 3.3 两场 manifest 与 fail-closed 门

manifest 严格要求恰好两场，并带：

- evidenceClass = independent-real 才能授权真实事件拟合；synthetic 即使 100% 也不授权。
- holdoutConsumed = false。
- selectionFrozenBeforeCapture = true。
- 每场 id 唯一，combatLog/capture 路径必填。replay 路径在 synthetic 结构检查中可省略；真实 eligible 门要求两场都提供 replay，且校验前后字节 SHA-256 相同，否则总 status=FAIL。

逐场与 pooled 都计算 predecessor/tick/joint。coverageStatus 只表示覆盖；总 status 与 eventLevelFitAuthorized 还要求 independent-real、未消费 holdout、选择先冻结和两场 replayVerified。pooled 95% 不能救回一个 90% 的场次，synthetic 的 coverageStatus=PASS 也不会变成总 PASS。

退出码：0=真实 eligible PASS；1=覆盖或 evidence/replay 资格 FAIL；2=schema/引用/血缘无效。后两者都 eventLevelFitAuthorized=false。覆盖失败后停止事件级拟合，转 aggregate/distribution/SBI；synthetic 或选择无效的 coverageStatus=PASS 只说明结构覆盖通过，仍须采集两场合格真实日志。

## 4. 实测与验证

### 4.1 旧 raw/replay 扫描

- 16/16 冻结场；131 个现存文件，45 个缺失项均为未生成的 recalc-pack 三件套的 15 场，不冒充新缺口或新覆盖。
- combat-log hits+buffSpans、state.tsv、events.tsv、hits.tsv、damage-result 首个非注释 95 列、per-hit-log 120 列、倒计时/clock 元数据和已有 replay pack 均扫描。
- directCandidateColumns=0，derivationImplemented=false，newIndependentRealBattles=0，runtimeCapture=PENDING_COLLECTION。
- 结果：docs-local/disorder-observability-capture-20261205/existing-raw-capture-audit.json，SHA-256=55e5545f7e2640066a312f4a733c292afbfa4bd242f571313034f24f10b3b398。

### 4.2 新测试

node --test scripts/experiments/disorder/observability_capture.test.mjs：

- tests 10 / pass 10 / fail 0，exit 0。
- 19/20=95% 通过；18/20=90% 失败，即使另一场 20/20 且 pooled=95% 仍失败。
- synthetic、holdoutConsumed、selectionFrozenBeforeCapture=false 均只有 coverageStatus，不授权；真实覆盖缺任一场 replay 字节证明也不授权。
- 缺行、空场、缺字段、重复、自链、悬空、非 anomaly 引用、错 scope、derived 模式、负 phase、坏 provenance 均按设计失败。
- replay 固定字节 before/after SHA-256 相等；CLI exit 0/1/2 对拍通过。
- 证据：docs-local/disorder-observability-capture-20261205/self-test-results.json；该文件明确 syntheticOnly=true、newIndependentRealBattles=0。

### 4.3 原 H2 不变

冻结全审计在临时目录复跑 exit 0，未写仓库原结果：结果 SHA-256=c6a070c771c391a3e2b2e809a132ce823c99d06c656dccb3895cf50e7db7cebd；H1 PASS；H2 FAIL；eventLevelModelDataBasis FAIL；collection golden 49/49。diagnostic/validation/secondary 的 predecessor/tick/joint 分别 0/14、0/65、0/132。

### 4.4 上游 event-stream 严格复跑

在两场 diagnostic 原件上运行上游 disorder-event-stream.py --strict，输出只写 /tmp：Battle 11 exit 1，trigger=9、direct=0、reconstructed=9、identity unknown=9、ambiguous_links=8、remaining_sources direct/tick-derived/scheduled-end 全 0、strict remaining errors=9；Battle 9 exit 1，trigger=3、direct=0、reconstructed=3、unknown=3、ambiguous_links=3、strict errors=3。两场都没有从 age 回填 unknown。输出 SHA-256 分别为 21a0a466763d71e27148090c8bc613843c9500f143d58ee10e2145ed94276336、b1a53c63128e7a132814e9ebfa62fbf12096ca7cf6850b69206e2a6cbbff2073；汇总见 docs-local/disorder-observability-capture-20261205/upstream-event-stream-strict.json。这直接否决“已有上游 derivation 已能无猜测恢复”的假设。

## 5. hand_back：已知上游接口与未决 direct 前置

Depth-2 同一 brief 第 2/3 次运行已交回 docs-local/disorder-observability-capture-20261205/production-capture-inventory.md（215 行，STATUS: hand_back）。总工验收采纳其 §1 字段分类、§2 默认关闭侧车/五件套逐字节比较和 file:line；其 §3 另写的 format/hits gate 不采用，避免与已 10/10 测试的 schema/events 校验器形成两个协议。原契约接受 last 或 next tick id 任一直接链接，或 direct phase，不额外要求 last+next 同时存在。

以下文件位于 /mnt/f/zzz_upgrade/_reverse_engineering，不在本 mandate 可写 Boundary，本轮只读、未修改。前三个是 3.5.0 的已知候选集成点，不是“偏移未知也能直接实施”的充分清单：

1. _kaysan_build/patch/src/pins350.zig：解析并版本钉住 direct Disorder 结算和 DoT tick 入口；:41-77 明确 resolved=false，且 AnomalyGauge/AnomalyHitEvent/ModifierInstance 均在 unresolved，不能用猜测 RVA 代替。
2. _kaysan_build/patch/src/state_hook.c：在已证实入口上加默认关闭的诊断 hook；直接记录 victim/predecessor 与 tick 实例，不从 elapsed_ms 或最近 modifier 反推。
3. _kaysan_build/patch/src/statelog350.zig：把上述 direct 记录写为独立 disorder-observability.json，直接满足本线 v1 sidecar schema；不得改变现有 hits/state/damage-result 的列序、行序或 replay 输入语义。
4. tools/archive-raw.mjs：:15 的 captureFile 是显式采集白名单，必须加入 disorder-observability.json 并沿现有 staging+snapshot+rename 路径归档（:37-45、:72-86），否则新 sidecar 不会进入原始战斗目录。不要改 tools/runtime-state/capture.schema.json：其实际 title 是 Remielle runtime state export，与本任务无关。

若 direct 调查需要新增 C/assembly hook 而不是挂现有 state_hook.c，还会触及 _kaysan_build/patch/build.zig:52-81 的显式源清单及新 pins/入口文件；回调、参数和指纹未证实前不能预先伪造一个“完整文件列表”。工人定位的 damage_result344.c:379-397/438-452/557-590 是 3.4.4 侧车与 result_seq 集成参考，不是 3.5.0 direct 证据。

本线最小方案不需要改 replay exporter。若协调者另选“第六诊断产物”而非独立 raw sidecar，工人已定位 export-calculator-replay.py:15-22、calculator_replay/export.py:911-920/1182-1188、test_calculator_replay.py 与两侧 LOG-CONTRACT.md；默认/off 与 opt-in 都必须对既有五件套做逐字节 cmp。这些是另一种更大集成，不与本轮最小 sidecar 合并实施。

交回收据必须含：直接调用边与参数方向、实例身份生成点、ID 唯一性作用域、时钟来源、空值语义、loggerBuild/sourceSha256，以及 3.5.0 隔离构建与契约测试。若 direct 入口仍 UNRESOLVED，停止，不得以同刻/同 target/order 近邻冒充字段。

## 6. 两场新诊断验收协议

1. **选择先于采集**：选两场不在旧 16 场、不在未来 holdout 的新实战；冻结 id、队伍、目标与操作方案后填写 manifest，selectionFrozenBeforeCapture=true、holdoutConsumed=false、evidenceClass=independent-real。
2. **诊断 A**：单目标、两种不同元素异常来源交替施加，确保覆盖时已有 DoT tick 历史；记录完整覆盖链，目标得到 20 个符合冻结 validDisorder 口径的 ratio=1 Disorder 行。
3. **诊断 B**：更换异常来源组合，重复同一单目标覆盖单元，并保留 last/next tick 或 direct phase 可观察的 DoT 窗口；目标同样 20 个有效行。两场不得用回放复制、合成行或旧样本改名充当独立实战。
4. **保存完整血缘**：原始终端目录、combat-log.json、disorder-observability.json、既有 replay 输出、loggerBuild、sourceSha256、gameVersion 与 capture id；原始文件只读，任何重导出另放副本。
5. **执行**：node scripts/experiments/disorder/observability_capture.mjs validate --manifest <两场manifest.json> --output <独立结果.json>。
6. **验收**：schema/引用零错误；两场逐项及 pooled predecessor/tick/joint 全 >=95%；eventLevelFitAuthorized=true；replay before/after bitwiseUnchanged=true；再冻结结果 SHA 和规则 SHA。
7. **失败处置**：任一条件不满足即不进入事件级 discrepancy fitting；保留失败报告，转 aggregate/distribution/SBI。不得用最近邻插补、放宽 95%、删除缺失行或消费 holdout 救门。

当前状态：上述两场和运行时 direct sidecar **均未采集**，真实新增覆盖为 0；这里只完成采集端接收器、协议和旧数据复查。

## 7. 用户游戏语义卡点

无。未知的是上游 direct 可观测性和实例语义，不交用户猜；若上游实测仍无法确认，则按 UNRESOLVED 停止事件级拟合。
