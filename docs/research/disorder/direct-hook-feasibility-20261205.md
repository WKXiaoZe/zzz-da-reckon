STATUS: hand_back
HAND_BACK_REASON: CNBetaWin3.5.0 的 AnomalyGauge.be_hit、AnomalyHitEvent.ctx、HitContext.result 仍未解析，且 overwrite predecessor 的 old/new anomaly instance→apply result_seq 与 DoT tick instance/id/phase/clock 均无 direct 调用边；真实 archive 是 /mnt/f/zzz_upgrade/_reverse_engineering/tools/archive-raw.mjs，brief 中的 /mnt/f/zzz_upgrade/tools/archive-raw.mjs 不存在，故不能在本 Boundary 修改白名单。
<!-- zc-report
{
  "version": 1,
  "task": "disorder-direct-hook-feasibility",
  "mode": "candidate",
  "status": "promotion_blocked",
  "files": [],
  "stopGates": [
    {
      "id": "runtime-direct-entry",
      "state": "blocked",
      "reason": "No verified 3.5.0 direct overwrite predecessor or DoT tick entry/structure; old gauge addresses and temporal joins are not substitutes.",
      "evidence": ["docs/research/disorder/direct-hook-feasibility-20261205.md", "scripts/experiments/disorder/direct-hook-binary-evidence.md"],
      "marker": "DIRECT_ENTRY_UNRESOLVED"
    },
    {
      "id": "two-independent-diagnostics",
      "state": "blocked",
      "reason": "No runtime producer and no new independent real capture were created; synthetic/golden tests cannot change H2.",
      "evidence": ["docs/research/disorder/direct-hook-feasibility-20261205.md"],
      "marker": "newIndependentRealBattles=0"
    }
  ]
}
-->

# Disorder direct hook 可行性：3.5.0 源码/离线二进制核查（2026-12-05）

## 0. 结论与边界

- **DIRECT_ENTRY_UNRESOLVED**：现有已验证入口不足以直接产出 `predecessor_result_seq`、`last/next_tick_event_id` 或 `tick_phase_ms`。这证伪的是“当前 direct 入口已经够用”，不是断言游戏不存在未来可验证的 hook 点。
- `pins350.zig` 的总闸仍为 `resolved=false`，目标 gauge/event/context 结构全未解析；现役 modifier/result hook 能记录生命周期和 logger-local sequence，但没有 overwrite old→new、old apply→result_seq、tick instance→result_seq 或游戏 tick phase 的语义边。
- 因 direct 入口未证，本轮**没有实现 runtime producer、没有改 archive、没有部署/注入新 hook、没有启动实战采集**。已有离线接收器与 frozen golden 仅复跑；`newIndependentRealBattles=0`，真实新增覆盖为 0。
- 旧版 gauge 探针只提供定位线索。它使用 pooled `result_ptr + same-thread + nearest-ms` 连接，既不满足 direct 语义，也没有 predecessor/tick phase；禁止改名后移植成 3.5.0 sidecar。

## 1. 真实路径、版本与证据快照

### 1.1 brief 四文件与 archive 路径核对

上游 git 根为 `/mnt/f/zzz_upgrade/_reverse_engineering`，调查结束时 HEAD=`fdc8d15`。四个 patch 文件未被该 git 索引跟踪；本轮对它们零写入，以下 SHA-256 是明确的前后对照快照。`tools/archive-raw.mjs` 被跟踪。

| 实际绝对路径 | SHA-256 | 本轮写入 |
|---|---|---:|
| `/mnt/f/zzz_upgrade/_reverse_engineering/_kaysan_build/patch/src/pins350.zig` | `83b209df9c56b2ae749630c78e7b4ebf36eec33b141fd3a01f776ef93dbd262b` | 0 |
| `/mnt/f/zzz_upgrade/_reverse_engineering/_kaysan_build/patch/src/state_hook.c` | `7c9359b7a555ae51d98410adbe1f3109d91e1e2d6d6462b594284885f44222b4` | 0 |
| `/mnt/f/zzz_upgrade/_reverse_engineering/_kaysan_build/patch/src/statelog350.zig` | `28e805f0504a7d706c7481b7f79bdd99fc1ad8092f2ca7bf25df74917a76c9e7` | 0 |
| `/mnt/f/zzz_upgrade/_reverse_engineering/_kaysan_build/patch/build.zig` | `efe2c693a0c119e9e440b660999fed65abf310715e72b7aa19a1b40e9ed8ff84` | 0 |
| `/mnt/f/zzz_upgrade/_reverse_engineering/tools/archive-raw.mjs` | `971f5c2591476402ab5799d7603fea4ad1eb3b7436a500ab71a95249ac24b1e0` | 0 |

brief 所列 `/mnt/f/zzz_upgrade/tools/archive-raw.mjs` 读取返回 `not found`；真实文件仅在上一表路径。其 `captureFile` 白名单位于真实文件 `:15`，staging/snapshot/rename 位于 `:37-45,72-86`。后续若 direct 被证明，新 mandate 必须显式纳入这个**实际路径**；本轮不擅自把它视为可写。

### 1.2 只能使用冻结 3.5.0 图像

- 真实基线：`/mnt/f/zzz_upgrade/baseline-CNBetaWin3.5.0/GameAssembly.dll`，589,813,536 bytes；独立 PE 头读取 exit 0，`TimeDateStamp=0x6B088AD3`、`SizeOfImage=0x23C3C000`。depth-2 全文件 SHA-256=`315ba69330ebc3566391558c77926c9a90873788d2a9ce0e2521f0aa8f758742`，与 `tools/client-pin.json:27-34` 一致。
- 当前 `/mnt/f/3.2/GameAssembly.dll` 已是 3.5.1（`0x6B11CA99/0x23F44000`，见 `tools/client-pin.json:36-44`）。任何 crossver/字节复核都必须显式指向上一项 baseline，不能用 live 图像替代。

## 2. direct 入口逐项判定

### 2.1 pins 与现役安装路径

1. `pins350.zig:41-77`：`resolved=false`，unresolved 明列 `ModifierInstance`、`AnomalyGauge`、`AnomalyHitEvent`。`:422-440` 的 gauge `be_hit/max_update` RVA=0、class/name 为空、字段全 `0xffff`，`AnomalyHitEvent.ctx` 同样未解；`:446-449` 的 `HitContext.result` 也未解。因此没有可验收的 3.5.0 入口字节、参数方向和对象链。
2. `statelog350.zig:826-866` 现役只调用 property set、modifier lifecycle、damage bucket 及独立 slot 路径；modifier 安装在 `:889-941`。这些入口有 PE/offset/prologue 门，但**编译进 DLL不等于拥有 anomaly overwrite/DoT scheduler hook**（源清单见 `build.zig:52-81`）。
3. `state_hook.c:103-168` 的直接参数只有 `self`，或 `container=rcx/modifier=rdx/slot` 与 caller；`:138-162` 明确 container Remove 可在同 tick re-add，不能把 modA/modD 相邻提升为 overwrite old→new。`statelog.zig:678-743` 实际记录 now/self/owner/caster/config/slot/stacks/name/caller/order，不含 predecessor 或 tick id。
4. `damage_result344.c:279-301` 的 result schema 没有 predecessor/tick 外键；`:557-599` 直接读 context/entity/result/component/output_event 指针，同时写 logger-local `++sequence` 和 `GetTickCount64-started`。指针与本地序号是事实，但它们没有已证明的 old anomaly/tick instance 语义。

### 2.2 字段可得性

| 目标 | 判定 | 一手证据与不能替代的边界 |
|---|---|---|
| 当前 damage `result_seq` | observed（logger-local） | `damage_result344.c:557-599` 可给当前结果流行序号；它不是 old apply 或 tick 的外键。 |
| `predecessor_result_seq` | **未证** | 需要 overwrite 回调直接暴露 victim old anomaly instance 与 new apply，并把 old apply 绑定到 converter 的 result_seq；modifier self、最近 modA、同 target/order/result_ptr 均不够。 |
| last/next tick event id | **未证** | 旧 result tags/list 只证明 per-hit 数据（`damage_result.c:120-126`），不是稳定 tick event id；现有 modifier 记录无 tick scheduler/instance 调用边。 |
| direct tick phase | **未证** | `statelog.zig:239-252` 的 now 是 `GetTickCount64-started`，order 是进程计数；两者都不是游戏 DoT 结算时读取的 phase、单位或 epoch。 |
| gauge buildup | **3.5.0 未证；旧版仅参考** | `damage_anomaly.c:1-15,61-88` 是旧版 per-element buildup probe，能看到 self/evt→ctx→result、cur/max/element/entity；on-fill trigger 不等于 overwrite predecessor，更不等于 DoT tick。 |

### 2.3 二进制负证据：旧地址不可平移

旧 `pins.zig:230-256` 的 `AnomalyGauge.be_hit=0x1A5FDB20`、`AnomalyHitEvent.ctx=0x20`、`HitContext.result=0x20` 属于旧版合同；`pins345.zig:297-315` 与 `pins350.zig:422-449` 都没有继承这些值。

本轮用只读 PE section 映射在旧 RVA 处核对 `pins.h` 的 64 字节 gauge fingerprint，exit 0：

- 3.4.5 baseline：`match64=false`，实际前 16 字节=`85c9743d4889da4989f84989f14883c4`。
- 3.5.0 baseline：`match64=false`，实际前 16 字节=`4e09000031d241b001e822023700488b`。
- depth-2 另核得该值属于 3.4.2，3.4.4 同样不匹配；现有 rederive 记录为 `AnomalyGauge_be_hit=no-344-match/no_signature`。这些结果只否定“照搬旧 RVA”，不冒充对新入口的穷尽反证。完整 PE 映射、命令、exit 与证据 SHA 见 [direct-hook-binary-evidence.md](../../../scripts/experiments/disorder/direct-hook-binary-evidence.md)。

既有同版 direct 调查也仍未闭合：`_scratch/dispatch/disorder-direct-20261202/out/report.md:35-68` 的 `OKOGNEBALMN`/`AOOEIHDMKMB` 候选缺覆盖调用者、参数方向、实例身份和字段语义；本轮没有把时间接近或 DTO 类型相似升级成 direct。

## 3. 最小未解析符号/结构清单

后续只有以下三组都闭合，才可写 runtime sidecar：

1. **Gauge/event 基础链**：在同版 baseline 上定位 `AnomalyGauge.be_hit` 的唯一 RVA+完整 prologue、真实 caller/callee 边与 RCX/RDX/stack 参数方向；重derive `entity/cur/max/element/variant`、`AnomalyHitEvent.ctx→HitContext.result`，并证明 result→logger `result_seq` 的绑定。fill trigger 与 overwrite 必须分别证明。
2. **Predecessor 生命周期**：已验证 apply/overwrite 入口直接给出 old victim anomaly instance 与 new apply（或 old apply 的直接结果引用）；还需 old apply→result_seq、ID 生成点/唯一性作用域、reset/null/censor 语义。最近 modifier、指针复用和同刻行均不接受。
3. **DoT tick 生命周期**：已验证 scheduler/update 入口和参数方向，直接 tick event id 或结算时 phase；还需 tick instance→当前 result_seq 调用边、last/next 的精确定义、时钟来源/单位/epoch、生命周期与 null/reset/censor 规则。

此外，集成 Boundary 必须改为真实 `tools/archive-raw.mjs`。若新增独立 C/assembly hook，才按实际入口更新 `build.zig:52-81`；当前不得预写一个伪完整的源文件清单。

## 4. 本轮验证、零改动与回滚证据

### 4.1 离线接收器

命令：`node --test scripts/experiments/disorder/observability_capture.test.mjs`

实测 exit 0，`tests=10 pass=10 fail=0`，`duration_ms=386.844949`。它只证明 synthetic/fail-closed 接收器，不是新真实覆盖。

### 4.2 冻结 golden 全审计

在 `/tmp/disorder-direct-golden-EnlIEv` 按既有冻结凭据执行：

```bash
node /home/kaua/projects/zzz-calculator/scripts/experiments/disorder/active_log_audit.mjs --rules-hash 8e280aa73da5ecff554d22a0c424c9d8894bc9862dff840c3af3dd7f991670e5 --diagnostic-sha 468385d3bb4594132439f731fab95e28e05e1f33112836af0dc28cab665f00da
```

exit 0；结果 SHA-256=`c6a070c771c391a3e2b2e809a132ce823c99d06c656dccb3895cf50e7db7cebd`，与仓库原 JSON `cmp=0`。H1=PASS（14/14 + 65/65 + 132/132 = 211/211），H2=FAIL，predecessor/tick/joint 各为 0/14、0/65、0/132（合计均 0/211），collection golden=PASS 49/49，`eventLevelModelDataBasis=FAIL`。

### 4.3 改动范围

- runtime `pins350.zig/state_hook.c/statelog350.zig/build.zig`：0 行改动；archive：0 行改动；既有 raw/replay：0 行改动。§1.1 哈希即回滚对照，无需恢复或覆盖并行工作。
- 仓库仅新增本研究报告及 [独立二进制证据](../../../scripts/experiments/disorder/direct-hook-binary-evidence.md)；没有生产 import，没有新 runtime artifact，旧输出不变。
- 未运行游戏、未部署 DLL、未创建实战 sidecar，未把 synthetic 通过写成真实采集。

## 5. 两场诊断的精确下一步（须另开明确采集步骤）

1. **前置门**：先在 baseline 3.5.0 闭合 §3 三组结构，再以新 mandate 纳入真实 archive 路径；实现默认关闭 sidecar、白名单、synthetic/静态/构建测试及回滚点。默认/off 与 opt-in 都必须证明旧输出逐字节不变。未完成此前不得进入实战。
2. **选择先于采集**：另选两场不在旧 16 场、不在未来 holdout 的独立实战，先冻结 battle id、队伍、单目标与操作单元；manifest 填 `evidenceClass=independent-real`、`holdoutConsumed=false`、`selectionFrozenBeforeCapture=true`。不得回放复制、合成行或旧样本改名。
3. **诊断 A**：两种不同元素异常来源交替施加，覆盖时已有 DoT tick 历史，保留完整覆盖链，目标得到 20 个 frozen `validDisorder` 口径的 ratio=1 行。
4. **诊断 B**：更换异常来源组合，重复同一单目标覆盖单元，保留可观察 last/next tick 或 direct phase 的 DoT 窗口，同样目标 20 个有效行。
5. **保存血缘**：原始终端目录、combat-log、`disorder-observability.json`、既有 replay、loggerBuild、sourceSha256、gameVersion、capture id；原始文件只读，重导出另放副本。
6. **执行**：`node scripts/experiments/disorder/observability_capture.mjs validate --manifest <两场manifest.json> --output <独立结果.json>`。schema/引用零错误，两场逐项及 pooled predecessor/tick/joint 全 ≥95%，`eventLevelFitAuthorized=true`，两场 replay `bitwiseUnchanged=true`，再冻结结果与规则 SHA。
7. **失败即停**：任一条件不满足就不进入事件级 discrepancy fitting，保留报告并转 aggregate/distribution/SBI；不得用最近邻、result_ptr、删除缺失行、放宽 95% 或消费 holdout 救门。

## 6. 用户游戏语义卡点

无。剩余均是上游 direct 可观测性、文件 Boundary 与采集证据问题，不交用户猜偏移或游戏语义。
