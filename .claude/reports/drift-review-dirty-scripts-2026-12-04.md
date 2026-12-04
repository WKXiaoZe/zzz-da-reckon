STATUS: done
<!-- zc-report
{"version":1,"task":"drift-review-dirty-scripts-2026-12-04","mode":"production","status":"production_ready","files":[],"stopGates":[]}
-->

# zc drift 待复核事实逐条判断（dirty scripts，2026-12-04）

## 汇总

- 总数：12；**已盖章 10 / 需改写 2 / 需删 0**。
- 实际写回：**0 条**。本任务为 READ-ONLY；包括已盖章项在内，均未追加「复核@2026-12-04」，均未修改事实所在源码或文档。
- 每条均为：**判断完成，写回待对应线**。
- 复核开始 HEAD：`e2cb630ef263f6b733c4f08b508e194890eba39f`；收尾复核 HEAD：`239bfc32716b8c284043932a910a616b97d66ae3`。HEAD 前进后重新计算名下 drift，12 条的 subject / at / since 与初次队列完全一致。
- 基线均按 `git rev-list -1 --before=<since>T23:59:59Z HEAD` 取得；符号比较使用 `scripts/zc.mjs#anchorCode` 的同一定义，基线同路径无符号时按 driftQueue 的全基线搜索查符号搬家，不以文件是否存在代替实现判断。

| since | 基线提交 |
|---|---|
| 2026-12-02 | `7b3b12a4600403c9a889bc9901198fc26a7da283` |
| 2026-12-01 | `48dcf61594532ef2b4811f9f28769519db5947e7` |
| 2026-11-24 | `e4073751ab05e23ae9dd3754dabe4140b8b534ae` |
| 2026-10-17 | `42803ba4f60aa8afd33930ba122cce2fb2b261b5` |
| 2026-10-09 | `41698b3dfc01bceba5646f0448ce1e1ef9e2d84f` |
| 2026-10-07 | `6509ce531c5a6e11839fd54f8035d017971b050b` |

## 逐条判断

### 1. reconcile:仪玄C2/1371027

- **at**：`scripts/derive-axis-from-log.mjs:38`；**since**：2026-12-02；**分类：已盖章**。
- **基线证据**：`7b3b12a4` 的同路径锚 `calculatorMoveAlias` 不存在；对该基线全部 TS/JS/MJS 做符号搜索也无同名声明，不是符号搬家。
- **当前证据**：`CALCULATOR_MOVE_ALIASES` 只有 `'1371' → '1371027' → 1371_fufa_po / 1200`；`calculatorMoveAlias` 同时按 agentId 与 moveId 查表，`deriveAxis` 从 `agentIdBySlot` 传入角色身份，只有命中别名才改写 `moveKey`。输出保留 `sourceMoveIds=[原始 skillId]`，别名分支校验完整整数 rowCall 且每 rowCall 对回 1200，不会全局套同数字 id。
- **写回**：否（判断完成，写回待对应线）。

### 2. reconcile:日志/倍率行调用

- **at**：`scripts/derive-axis-from-log.mjs:210`；**since**：2026-12-01；**分类：已盖章**。
- **基线证据**：`48dcf615#deriveAxis` 对数字 skill_id 直接以 `hit_split` 累加 `rowCall`，当时要求 `hitSplit > 0`；`countFrac = 窗内 rowCalls / 全场 rowCalls` 已存在。
- **当前证据**：仍拒绝缺 split；显式 `hit_split=0` 可进入窗口，但 `damageMv` 与 `rowCall` 不进入基础倍率反解，只有零 rowCall 的组会明确报错。`AGGREGATE_COVERED_MOVE_IDS` 仅含 `1581025` 并在聚合前跳过；其余数字行仍按 split 累加，`hitCount` 与 `rowCalls` 分列，`countFrac` 公式逐字保留。新增 alias 与技能等级系数只改校验/归属，不改倍率行调用单位。
- **写回**：否（判断完成，写回待对应线）。

### 3. reality:灼烧DoT/跨度诊断

- **at**：`scripts/dot-tick-reconcile.mjs:31`；**since**：2026-12-01；**分类：已盖章**。
- **基线证据**：`48dcf615` 中该文件与 `analyzeBurnTickModel` 均尚未存在，全基线符号搜索也无搬迁来源。
- **当前证据**：`TICK_INTERVAL_WALL_SECONDS=0.5`，预测除以 `0.5 × countdownScale`，与 countdown 首末跨度同量纲。每个 attacker 同时输出 `rawPrediction`、逐组 `Math.max(0, rawPrediction)` 的 `clampedPrediction`、`intersectionPrediction`；总计保留三种 error，且返回 `diagnosticOnly: true`。文件头继续禁止凭单场 MATCH 宣称跨场成立，脚本也不因 MISMATCH 设失败退出码。
- **写回**：否（判断完成，写回待对应线）。

### 4. engine:zc/候选源码隔离

- **at**：`scripts/lib/zc-report-gates.mjs:138`；**since**：2026-12-02；**分类：已盖章**。
- **基线证据**：`7b3b12a4` 尚无 `scripts/lib/zc-report-gates.mjs`，全基线搜索无 `candidateImportProblems` 声明。
- **当前证据**：`candidateImportProblems` 从报告与独立源码标记双边建 owners；报告有而文件缺失报 `missing-candidate`，有报告但无源码标记报 `missing-marker`。候选自身及 `.test.*` 不进生产 import 扫描，故测试与候选互引合法；其他生产源码本地 import 到候选会报 `production-import`。报告不是干净 checkout 中识别候选的唯一来源。
- **写回**：否（判断完成，写回待对应线）。

### 5. engine:zc/候选生产晋升门

- **at**：`scripts/lib/zc-report-gates.mjs:195`；**since**：2026-12-02；**分类：已盖章**。
- **基线证据**：`7b3b12a4` 无该文件及 `evaluateDoneGate` 符号；当时 `verbDone` 也没有报告停止门。
- **当前证据**：`evaluateDoneGate` 通过 `relatedReportGates(..., paths)` 按文件绑定报告。candidate 分支只保留 candidate-import 类 blocker，允许候选落账；production 对元数据损坏、`promotion_blocked`、blocked stopGate、passed 门缺 evidence/marker、证据不存在或不含 marker 均产生 blocker。无结构化元数据且不损坏的旧报告被过滤出硬门，`claimReportHints` 仍提供提示，符合「旧报告只提示不硬拦」。
- **写回**：否（判断完成，写回待对应线）。

### 6. engine:zc/收工落盘

- **at**：`scripts/zc.mjs:1386`；**since**：2026-12-02；**分类：已盖章**。
- **基线证据**：`7b3b12a4#verbDone` 已强制 `args.verifier` 与 `args.coverage`，verifier 失败不写 done，成功路径 `appendJournal(entry)`。
- **当前证据**：上述必填、失败不落账和成功 `appendJournal` 均保留，journal entry 仍展开 receipt（含 verifier）并写入 coverage。新增 candidate/production、verifier 前后停止门、owned 文件 SHA-256 漂移防护与 HEAD 证据，只加强落账链，未把口径改成「聊天声明也算」。
- **写回**：否（判断完成，写回待对应线）。

### 7. engine:moveFusion/月上海棠

- **at**：`src/data/moveFusions.ts:253`；**since**：2026-12-02；**分类：已盖章**。
- **基线证据**：`7b3b12a4#QINGYI_EX_MOONLIT` 的 terms 已是 `1251011 + 1251021 + 1251022` 各 1 次，note 当时写「长按未建模（额外能耗 20）」。
- **当前证据**：三段 terms 完全不变；note 改为长按追加由 `qingyi.extraMoonlitCount` 建模。角色模块的滑块明确为整局等效均值、默认 0、每段额外能耗 20；`buildQingyiCharConfig` 装配 `1251021` 的倍率/失衡/积蓄/喧响/能量/时长，`patchQingyiExecutions` 实际把 `addition × extra` 并入 `1251011` 执行行，不是死配置。
- **写回**：否（判断完成，写回待对应线）。

### 8. agent:1481/强特计划估时

- **at**：`src/mechanics/agents/liuyin.ts:277`；**since**：2026-10-09；**分类：需改写**。
- **基线证据**：`41698b3d#computeLiuyinSource` 明确为 `farewellCount = promoteWindows + ownUltimateCount`；`liuyinExSpecialTime` 以 `exTime + floor(farewellCount) × farewellActionTime` 计必要时间，旧正文当时成立。
- **当前证据**：`computeLiuyinSource` 已改为 `pureDamageFarewellCount = min(floor(input.pureDamageFarewellCount ?? 0), ownUltimateCount)`，再令 `farewellCount = promoteWindows + pureDamageFarewellCount`；`liuyinSourceOf` 从 `cfg.liuyinPureFarewellCount ?? 0` 装配，角色配置首轮写 0。当前必要时间只计「好评转大窗 + 已兑现纯伤害抱拳」，不再把全部自身终结技次数计入。新增 `comboAlignTime` 不改变 `necessaryTime` 的这项差异。
- **精确新文案**：
  > 琉音必要时间 = 三强特（石头0.617/剪刀0.867/布1.383 × 轮转次数）+ 送客（好评转大窗 promoteFarewellCount + 经失衡缺口反馈兑现的纯伤害抱拳 pureDamageFarewellCount）× farewellActionTime；纯伤害抱拳不超过自身终结技次数，缺省/首轮为0，不再按全部自身终结技次数计。仍由 estimateExSpecialTime 计账；强化A（猜拳把戏）从平A池 carve，不进必要时间；逐招合轴只影响 comboAlignTime，不改上述 necessaryTime。
- **写回**：否（判断完成，写回待对应线）。

### 9. engine:polar_disorder/伤害

- **at**：`src/core/anomalyPool/helpers.ts:1024`；**since**：2026-11-24；**分类：已盖章**。
- **基线证据**：`e4073751` 同路径无 `calcPolarDisorderDamage`，全基线 TS 搜索 `calcPolarDisorderDamage / pulseRatio / apPctBonus` 均无命中，不存在被遗漏的旧符号实现。
- **当前证据**：`calcDisorderEventSettlement` 明确不含全局异化，也不依赖普通紊乱次数；`baseDamage = settled.damage × pulseRatio × globalMultiplier`。额外精通附伤另算 `apMass × apSettlement × globalMultiplier`，不乘 pulseRatio；两部分各只应用一次全局乘区后相加，返回结构也没有读普通紊乱次数或均伤。
- **写回**：否（判断完成，写回待对应线）。

### 10. 1581·特殊虚耀

- **at**：`docs/GAME_TERM_TO_CODE_FIELD.md:293`；**since**：2026-10-07；**分类：已盖章**。
- **基线证据**：`6509ce53#extraAnomalyRows` 已有 `specialMultiplier = rainbowMultiplier × 2.5`，特殊虚耀以 `remielleEntryPanel` 同时作为 sourcePanel 与 remiellePanel，普通支援/终结/惊鸿三行不使用该乘区。
- **当前证据**：×2.5 的唯一生产算术落点仍在 `extraAnomalyRows`（全 src 搜索仅该实现；其余命中是测试重算）；特殊行仍吃进场面板并走 `calcVoidflareDamage`，普通三载体行仍无 ×2.5。后续新增的载体次数、来源元素与轴内失衡覆盖逻辑未改这条乘区/面板口径。
- **写回**：否（判断完成，写回待对应线）。

### 11. 风化状态

- **at**：`docs/GAME_TERM_TO_CODE_FIELD.md:305`；**since**：2026-10-07；**分类：已盖章**。
- **基线证据**：`6509ce53#calcCoverage` 内联 `windCoverageRate = min(windCount × windDuration, effectiveTime) / effectiveTime`，非风 DoT、畏缩与霜寒时长均乘 `1 - windCoverageRate`。
- **当前证据**：同一公式迁入 `windCoverageRateOf`，`calcCoverage` 继续按 `1-rate` 拆窗；`windEffectiveTriggerCount` 与基线逐字等价，仍只对火/电/以太/冰折减。新增逐元素 DoT 损失与开局空窗是额外扣项，不替换风化窗口径。`ANOMALY_DURATION` 从旧 helpers 搬到 scenarioRows 后仍 `wind: 30`，`ANOMALY_SINGLE_HIT_MULTIPLIER.wind=1250`，非风乱流也仍消费同一 `windCoverageRateOf`。
- **写回**：否（判断完成，写回待对应线）。

### 12. 1641·燔焰标度

- **at**：`docs/GAME_TERM_TO_CODE_FIELD.md:311`；**since**：2026-10-17；**分类：需改写**（主标度仍成立，当前互证数值例过时）。
- **基线证据**：`42803ba4#phoenixEmberIncome` 已按 `phoenixCombustionMeta` 的 moveId 逐次取值，`PHOENIX_CHARGED_EMBER_COST=90`。该基线的 catalog 对 `1641004` 已是 `energy_recovery=6.995`、`attack_data_0=16.9072`；基线 raw 也已有两个 `sp_recovery=69950`、两个 `169072`，没有 `71040`。因此旧能量例并非本轮锚改动才失真，但按当前正文仍应修正。
- **当前证据**：收入函数虽改为基本段计划与强特/连携/终结次数分项，仍用 `perHit = phoenixCombustionMeta[moveId]`；装配源仍是 `getRowValue(move, 'attack_data_0')`，成本常量仍为 90。当前 `data/raw/nanoka_missing/full/1641.json:462,469` 为 `sp_recovery=69950`、`169072`；`node scripts/resolve.mjs 招式 1641 1641004` 实测输出 `energy_recovery: 6.995`、`attack_data_0: 16.9072`。故 ×10000 与 attack_data/10000 仍成立，`71040 → 7.104` 不应继续冒充当前互证值。
- **精确新文案**：
  > 倍率表整型列 ×10000（当前 nanoka 1641004 sp_recovery=69950 → catalog energy_recovery=6.995；attack_data_0=169072 → catalog attack_data_0=16.9072），attack_data/10000 = 燔焰/次，焚罪消耗 90。旧 71040→7.104 仅作历史例，不再作为当前互证值。
- **写回**：否（判断完成，写回待对应线）。

## 验证与边界

- `node scripts/zc.mjs drift`：初次输出「手写事实 407 条 · 断锚/缺据 0 条 · 待复核 60 条」，本报告覆盖指定 12 条；收尾用同一 `driftQueue` 重算，12 条仍全部在队列且定位未变。
- `node scripts/resolve.mjs 招式 1641 1641004`：退出码 0，关键输出为 `energy_recovery: 6.995`、`attack_data_0: 16.9072`。
- 未跑 vitest / verify / check / full / curve / 长测试；本任务只有只读判断与评论/文档报告。
- 未修改 `src/core/anomalyPool/**`，未修改任何事实所在源码/文档，未 commit / push。
