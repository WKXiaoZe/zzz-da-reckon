STATUS: done

# upstream-351：calculator replay EnemyConfig 引擎消费与逐击可观测边界

日期：2026-12-09  
范围：只读研究；未改生产代码、未改 calculator-replay/1、未跑全量检查。字段名只作索引，结论以实际调用链为准。

## 1. 总结与计数

### 1.1 完整战斗模拟

| 分类 | 数量 | 字段 |
| --- | ---: | --- |
| 完整模拟实际消费（忠实重放时按相应路径必需） | 14 | defense、stunVuln、anomalyCoeff、bossAnomalyCoeff、bossStunGift、shieldCount、energyShield、invincibleTime、stunCountLock、bodySize、damageResistances、stunResistances、anomalyResistances、anomalyBase |
| 不进入伤害/资源模拟 | 5 | kind、hp、initialHp、finalHp、level |
| 合计 | 19 | 本任务列出的全部字段 |

限定：14 项中，bodySize 只在特定角色路径消费；异常三系数/抗性只在异常积蓄路径消费；stunCountLock 是收敛控制而非怪物实测属性；anomalyBase 是 replay 扩展，先映射到 anomalyResistances 再进引擎。hp 虽不进伤害/资源模拟，却进入总伤/血量与计分派生，不能删成“无用字段”（src/composables/freeCompare/metrics.ts:132-136，src/data/deadlyAssaultScore.ts:146-171）。level 不进公式，当前防御系数固定为 794，而非读 enemy.level（src/core/damageMultipliers.ts:25-47，src/core/impactVars.ts:127-128）。

### 1.2 题设逐击五列的观测能力

题设已有 damage、effective_def、enemy_res_pct、enemy_hp_after、enemy_daze_after 时：

| 分类 | 数量 | 字段 |
| --- | ---: | --- |
| 字段本身可直接观测或条件重建 | 4 | hp、initialHp、finalHp、damageResistances |
| 只能看到派生效果，原基值仍缺 | 1 | defense（看到 effective_def，不等于知道 defense） |
| 仅凭这五列仍缺字段值或独立证据 | 14 | kind、level、stunVuln、anomalyCoeff、bossAnomalyCoeff、bossStunGift、shieldCount、energyShield、invincibleTime、stunCountLock、bodySize、stunResistances、anomalyResistances、anomalyBase |
| 合计 | 19 | 与上表一致 |

“直接/条件”有严格边界：finalHp 只是在完整、有序、同目标且 enemy_hp_after 口径确为战后剩余 HP 时取末行；initialHp 还需 damage 等于该击实际 HP 扣减，以首行 enemy_hp_after + damage 反推；hp 只有在开局满血时才等于该 initialHp。以上 HP 公式是对题设外部观测列的数学诊断，不是 adapter 从 ReplayHitRecord 自动重建 HP 的功能：该类型目前未声明 enemy_hp_after/enemy_daze_after（src/composables/runReplayAdapter.ts:188-202）。最新 adapter 已把 kind/initialHp/finalHp 单列到 enemyDiagnostics，并把 enemy.observed.resistancePerRow 保留为逐行抗性诊断；它们不进入 EnemyConfig 计算输入（src/composables/runReplayAdapter.ts:38-44，src/composables/runReplayAdapter.ts:936-953，src/composables/runReplayAdapter.ts:1092-1098）。

damageResistances 的“可观测”也只指逐行诊断：当前单发桥实际读取 res_multiplier，不读取 enemy_res_pct；后者若要换算成 ResistanceTable，必须先证明单位、符号以及是否包含临时减抗（scripts/lib/single-hit-reconcile.mjs:96-117）。effective_def 同样是已经过防御削减/穿透的状态量，不是 base defense；现有反事实逻辑正是拿 base defense 与 effective_def 一起反解新的敌人上下文（scripts/lib/single-hit-reconcile.mjs:407-412，src/scripts/__tests__/singleHitReconcile.test.ts:212-225）。

## 2. 先分清三层：store、完整模拟门、逐击资格门

1. **store 定义与写入**：EnemyConfig 声明 hp/stunVuln/defense/level/异常系数/护盾/无敌/失衡锁/体型与三张抗性表（src/stores/config.ts:127-165）；defaultEnemy 给出木桩默认值（src/stores/config.ts:380-403）；setEnemy 只是 Object.assign 补丁并记录记忆（src/stores/config.ts:1463-1468）。因此“运行时被 assign 进去”不等于“引擎消费”。
2. **replay 输入类型**：ReplayEnemyInput 以 EnemyConfig 可选映射为主体，额外声明 kind、initialHp/finalHp、defReduction、三张抗性包装、anomalyBase 和标定证据。kind 是识别扩展，initialHp/finalHp 是入场/结束剩余 HP 证据而不是最大 HP；anomalyBase 也是 replay 扩展（src/composables/runReplayAdapter.ts:88-104）。最新 ReplayEnemyDiagnostics 进一步明确 kind/initialHp/finalHp/resistancePerRow 只作诊断，不进入计算路径（src/composables/runReplayAdapter.ts:38-44，src/composables/runReplayAdapter.ts:936-953）。
3. **完整适配的严格性**：unwrap 保留原值、记录来源，但不把 unknown 补成默认值（src/composables/runReplayAdapter.ts:600-612）。assertRunReplayCalculatorReady 仍拒绝计算输入 null，但最新实现明确豁免 kind/initialHp/finalHp 三个诊断键；defReduction 与整表 anomalyResistances 也走各自专门语义（src/composables/runReplayAdapter.ts:1170-1188）。applyRunReplayToConfigStore 必须先过该门，再把补丁交给 setEnemy（src/composables/runReplayAdapter.ts:1191-1201）。缺键与 null 不同：缺键可能沿用 store 默认，不能据此宣称“忠实重放输入完整”。
4. **四代理逐击资格门较窄**：requireEnvironment 只显式检查 enemy.kind、enemy.defense、enemy.bodySize，以及本行 element 的 enemy.damageResistances；kind 还必须 observed，defense/bodySize 可为 derived（scripts/lib/four-agent-hit-prediction.mjs:158-185）。
5. **但资格门窄不等于其它字段可省**：predictFourAgentHits 先要求 raw/readiness 存在且 readiness.strictStage === 'complete'，再读 engineKind/eligibility（scripts/lib/four-agent-hit-prediction.mjs:235-248）。readiness 在 config/replay 同时存在时运行 adaptRunReplay + assertRunReplayCalculatorReady，并收集 enemy inputGaps/openGaps/modeled 路径；完整阶段还要求 inputGaps 与 openGaps 为空（scripts/lib/replay-pack-readiness.mjs:208-218，scripts/lib/replay-pack-readiness.mjs:387-458）。测试夹具把整份 EnemyConfig 标为 observed 后得到 complete；bodySize 改为 modeled 并制造 openGaps 后会被拒绝（src/scripts/__tests__/fourAgentHitPrediction.test.ts:82-110，src/scripts/__tests__/fourAgentHitPrediction.test.ts:176-216）。
6. **逐击桥不是“五列即可算”**：stateOfHit 额外要求 crit、during_stun、def_multiplier、dmg_bonus_multiplier、dmg_taken_multiplier、res_multiplier、final_multiplier，暴击/失衡还各需对应乘区（scripts/lib/single-hit-reconcile.mjs:96-117）；collectRealityGroups 走 raw.hits 而不是 calculator-replay.hits 时（scripts/lib/single-hit-reconcile.mjs:158-194），还要求 meta.sourceFiles.combat-log.json 与 raw 文件及 SHA-256 闭合（scripts/lib/single-hit-reconcile.mjs:377-406）。所以本报告的“逐击可观测”不等于“现有 four-agent 已能只用五列预测”。

## 3. 逐字段消费矩阵

下表的“完整模拟”指忠实完整战斗重放；“逐击”仅指题设五列能支持的诊断，不放宽现有 readiness。

| 字段 | 完整模拟消费路径与判定 | 题设逐击五列下可得到什么 | 关键证据 |
| --- | --- | --- | --- |
| kind | **不进引擎计算**；是 replay 的敌人识别扩展。当前四代理资格门却要求 observed 身份，所以它是身份/证据停止门，不是伤害参数。 | **不能由五列识别**。damage 或 HP/DAZE 数值不能唯一推出敌人 kind；仍需独立身份证据。 | src/composables/runReplayAdapter.ts:88-95；scripts/lib/four-agent-hit-prediction.mjs:158-185；src/scripts/__tests__/fourAgentHitPrediction.test.ts:82-110 |
| hp | **不进伤害/资源计算**；用于 Boss 血量比、archiveDamage/totalHp、score 等派生。若完整产品输出包括这些指标，仍必须给正确 hp。 | **条件重建，不是无条件直接观测**。完整有序同目标、无治疗/账外伤害且开局满血时，首行 after+damage 可估计总 HP；否则只知道逐行剩余 HP。 | src/composables/freeCompare/metrics.ts:132-136；src/data/deadlyAssaultScore.ts:146-171；src/core/impactVars.ts:127-128 |
| initialHp | **不是 EnemyConfig.hp，而是显式诊断扩展**；保存入场剩余 HP，不参与伤害/资源公式，并被排除在计算输入 null 拒绝门之外。 | **条件可重建**：首行 enemy_hp_after+damage，且 damage 必须是实际 HP 扣减、记录完整同目标；否则未知。adapter 保留 initialHp 诊断，但不从 ReplayHitRecord 自动重建。 | src/composables/runReplayAdapter.ts:38-44；src/composables/runReplayAdapter.ts:88-95；src/composables/runReplayAdapter.ts:1175-1188；src/composables/__tests__/runReplayAdapter.test.ts:365-384 |
| finalHp | **不是 EnemyConfig.hp，而是显式诊断扩展**；保存结束剩余 HP，不参与伤害/资源公式，并被排除在计算输入 null 拒绝门之外。 | **条件可直接取末行** enemy_hp_after；记录必须完整、有序、同目标且之后无其它伤害/治疗。adapter 保留 finalHp 诊断，但不从 ReplayHitRecord 自动重建。 | src/composables/runReplayAdapter.ts:38-44；src/composables/runReplayAdapter.ts:88-95；src/composables/runReplayAdapter.ts:1175-1188；src/composables/__tests__/runReplayAdapter.test.ts:365-384 |
| defense | **必需：直伤与异常伤害基防**。roundInputs 取 enemy.defense，poolDamage 同时喂给直接命中与异常结算。 | **只有 effective_def 派生效果可观测，base defense 仍缺**。有穿透/减防时不能从单个 effective_def 唯一反推；现有反事实校准仍显式使用 base defense。 | src/composables/resourceCalc/roundInputs.ts:200-204；src/composables/resourceCalc/poolDamage.ts:29-56；src/core/damageMultipliers.ts:25-47；src/scripts/__tests__/singleHitReconcile.test.ts:212-225 |
| level | **不进伤害/资源计算**。当前防御系数常量为 794，影响分析也明确记录 level 无消费者。 | **不能由五列识别，但完整伤害模拟也不需要它**。可保留身份/展示诊断，不能反推一个等级再当计算输入。 | src/core/damageMultipliers.ts:25-47；src/core/impactVars.ts:127-128 |
| stunVuln | **必需：失衡易伤伤害乘区**。直接命中、异常/紊乱和雨果等模块均读它。 | **仍缺**。enemy_daze_after 是失衡条状态，不是 stun_multiplier；damage 单独也无法剥离失衡易伤与其它乘区。 | src/composables/resourceCalc/roundInputs.ts:200-204；src/composables/resourceCalc/poolDamage.ts:42-56；src/core/anomalyPool/helpers.ts:504-556；src/mechanics/agents/hugo.ts:69-74 |
| anomalyCoeff | **必需：异常积蓄条系数**。buildAnomalyPoolInput 传入，getBuildUpCap 与 bossAnomalyCoeff 相乘。 | **仍缺**。HP/DAZE 与伤害五列不含异常积蓄条，不能观测该系数。 | src/composables/resourceCalc/roundInputs.ts:206-210；src/core/anomalyPool/helpers.ts:347-350；src/core/anomalyPool/helpers.ts:399-424 |
| bossAnomalyCoeff | **必需：另一异常积蓄系数**，与 anomalyCoeff 同一条 cap 公式相乘。 | **仍缺**；五列没有异常 cap 或积蓄事件，不能拆分两个系数。 | src/composables/resourceCalc/roundInputs.ts:206-210；src/core/anomalyPool/helpers.ts:347-350；src/core/anomalyPool/helpers.ts:399-424 |
| bossStunGift | **必需：赠送失衡进入失衡池**。ultimatePromote 传 stunGift，stunPool 将它加到有效总失衡后计算窗数。 | **仍缺**。enemy_daze_after 只给每击后的条值；没有无击赠送事件、base daze 与完整事件流，不能区分 gift、抗性或其它来源。 | src/composables/resourceCalc/ultimatePromote.ts:334-350；src/core/stunPool.ts:199-210 |
| shieldCount | **必需：秽盾数量影响破盾资源礼物**；进入 ResourceCalcConfig，SHIELD_BREAK_GIFT=60，并进入喧响/能量账。 | **仍缺**。伤害或 HP 变化不能唯一反推盾数量，五列也没有破盾事件。 | src/composables/useResourceCalc.ts:138-145；src/core/resource/resourceIncome.ts:32-43；src/composables/resourceCalc/convergence.ts:1094-1096 |
| energyShield | **必需：能量盾数量影响能量收入**，100% 基础能量回复下每个能量盾对应 incomeEnergy。 | **仍缺**。五列不含能量/破盾事件，不能由伤害反推数量。 | src/composables/useResourceCalc.ts:138-145；src/core/resource/resourceIncome.ts:48-65；src/core/resource/resourceIncome.ts:106-120 |
| invincibleTime | **必需：有效战斗时间与 DoT 扣减**。传入 ResourceCalcConfig，effectiveBattleTime 扣到非负；DoT 期间的时间积分也减 invincibleTime。 | **仍缺**。五列没有时间戳/不可攻击区间，HP 不变不能证明无敌。 | src/composables/useResourceCalc.ts:138-143；src/core/effectiveTime.ts:22-34；src/composables/resourceCalc/poolDamage.ts:91-101 |
| stunCountLock | **必需：收敛/锁定失衡窗数控制**。>=0 时锁定 stunCount，并改变物理投影回退；它是分析设置，不应从实战条值反推成怪物属性。 | **仍缺且概念上不可由五列替代**。enemy_daze_after 是实测状态，lock 是计算器收敛选择，两者不是同一语义。 | src/composables/resourceCalc/convergence.ts:1346-1353；src/composables/useResourceCalc.ts:149-155 |
| bodySize | **条件必需：特定角色资源/命中次数**。buildCharConfig 将体型写入角色 cfg；艾莲急冻充能、苍角 C6 等实际读取。 | **仍缺**。五列不含体型；命中伤害不能唯一推出体型。readiness 还把“仅因 boss 就猜 large”单列成需要独立证据的停止门。 | src/composables/resourceCalc/helpers.ts:676-678；src/mechanics/agents/ellen.ts:346-359；src/mechanics/agents/soukaku.ts:99-110；scripts/lib/replay-pack-readiness.mjs:172-208 |
| damageResistances | **必需：直接命中抗性**，并传入异常等结算；按本行 element 取对应键。 | **可按行诊断，但不能无条件替代基表**。enemy_res_pct 可描述该行抗性效果；最新 adapter 将 enemy.observed.resistancePerRow 原样复制到 enemyDiagnostics，不回填基表。当前单发桥实际用 res_multiplier，需先证明换算与是否含 debuff；四代理资格门仍查本行 element 基表项。 | src/composables/resourceCalc/poolDamage.ts:34-43；src/core/damage.ts:403-430；src/composables/runReplayAdapter.ts:1092-1098；src/composables/__tests__/runReplayAdapter.test.ts:365-380；scripts/lib/four-agent-hit-prediction.mjs:176-185；scripts/lib/single-hit-reconcile.mjs:101-114 |
| stunResistances | **必需：有效失衡积蓄**。ultimatePromote 传 enemyStunResistances，stunPool 用 baseStunRes 与角色减抗算 effectiveStun。 | **仍缺**。enemy_daze_after 是结果，不含该击 base daze、角色减抗和窗内无效规则，不能唯一拆出抗性表。 | src/composables/resourceCalc/ultimatePromote.ts:334-350；src/core/stunPool.ts:141-176；src/core/stunPool.ts:199-210 |
| anomalyResistances | **必需：异常积蓄有效抗性**。roundInputs 传表，getEffectiveAnomalyRes 再减角色/套装减抗。 | **仍缺**。enemy_res_pct 是伤害抗性观测，不是 anomalyResistances；五列也没有异常积蓄结果。 | src/composables/resourceCalc/roundInputs.ts:206-210；src/core/anomalyPool/helpers.ts:367-377；src/composables/runReplayAdapter.ts:709-746 |
| anomalyBase | **replay 扩展，完整模拟经转换后必需**。state=external 时把 value 写入每种异常抗性；unavailable/missing 保留 null 并产生 inputGap；随后删除 anomalyBase 本身，引擎实际读的是 anomalyResistances。 | **仍缺**。enemy_res_pct 不能证明 anomalyBase 的来源、覆盖率或单位；release ledger 也只把 state/source 记为诊断来源。 | src/composables/runReplayAdapter.ts:77-101；src/composables/runReplayAdapter.ts:709-746；src/composables/replayMoveReleaseLedger.ts:242-245 |

## 4. 容易误判的四组字段

- **defense vs effective_def**：前者是 EnemyConfig 基防，后者是逐击状态；防御乘区公式还含 794、enemyDefReduction、penRatio、penFlat（src/core/damageMultipliers.ts:25-47）。只记录 effective_def 可以做同态分组/残差诊断，不能据此宣称 base defense 已从日志唯一识别；现有单发反事实测试还从 952.8 校准出 1191.003906…，说明二者职责不同（src/scripts/__tests__/singleHitReconcile.test.ts:212-225）。
- **damageResistances vs anomalyResistances vs stunResistances**：三表分别进伤害、异常积蓄、失衡池，不可共用 enemy_res_pct（src/core/damage.ts:403-430，src/core/anomalyPool/helpers.ts:367-377，src/core/stunPool.ts:158-176）。
- **stunVuln vs bossStunGift vs stunResistances vs enemy_daze_after**：stunVuln 是失衡时伤害乘区；bossStunGift 是额外失衡量；stunResistances 改每击有效失衡；enemy_daze_after 只是结果快照。四者不能互相改名替代（src/core/anomalyPool/helpers.ts:504-556，src/core/stunPool.ts:158-176，src/core/stunPool.ts:199-210）。
- **anomalyBase vs 标定 coverage**：adapter 明确只让 base 作为计算器输入；resistanceModifiers/anomalyCoverage 只作标定证据，31300 四件套覆盖走 discEffectCoverages，不能再次填进敌人表（src/composables/runReplayAdapter.ts:709-748）。

## 5. 对 replay-pack-readiness 的直接结论

1. readiness 是**证据完整性/停止门**，不是字段消费图。最新 adapter 已豁免 kind/initialHp/finalHp 的计算输入 null 拒绝，但 kind 仍受四代理 observed 身份门约束；hp/level 等其它已出现计算/配置键仍按通用 null 规则，inputGaps/openGaps 也没有放宽（src/composables/runReplayAdapter.ts:1175-1188，scripts/lib/four-agent-hit-prediction.mjs:176-185，scripts/lib/replay-pack-readiness.mjs:387-458）。
2. bodySize 有特殊证据门：observed/derived 可过；“boss 所以 large”或 affectedRows>0 的 modeled 仍可能被 rejectOnModeled 拦截。它不是全局所有角色都消费，但当前四代理门统一要求，属于保守发布协议（scripts/lib/replay-pack-readiness.mjs:172-208，scripts/lib/four-agent-hit-prediction.mjs:176-185）。
3. 四代理测试证明的是**资格与 readiness 接线**，不是所有 EnemyConfig 字段都进入逐击伤害公式：拒绝路径用 mock 断言不合格时不调用 bridge；合格路径则实跑既有 useResourceCalc engine bridge，并接入 CLI 汇总。完整 ready 的合成夹具把整份配置标为 observed（src/scripts/__tests__/fourAgentHitPrediction.test.ts:82-110，src/scripts/__tests__/fourAgentHitPrediction.test.ts:202-223，src/scripts/__tests__/fourAgentHitPrediction.test.ts:245-270）。
4. 因而最安全的消费策略是：**完整模拟保留全部 14 个实际消费项及其证据；逐击页面可额外展示 HP/DAZE/effective_def/resistance 的行级诊断，但不得把诊断值静默回填成完整模拟基值，也不得放宽 calculator-replay/1。**

## 6. 核对方式

- 静态核对：逐字段 grep src/core、src/composables、src/mechanics，并读取上述公式/适配/测试上下文；initialHp 在 src/mechanics/agents/hugie.ts:48-51 是角色机制函数的同名局部参数，与敌人 initialHp 无关，未误计为敌人消费。
- 关键行为测试依据：fourAgentHitPrediction 的 bodySize/资格门与真实 engine bridge 测试（src/scripts/__tests__/fourAgentHitPrediction.test.ts:176-223，src/scripts/__tests__/fourAgentHitPrediction.test.ts:245-270）与 singleHitReconcile 的 enemy 反事实测试（src/scripts/__tests__/singleHitReconcile.test.ts:212-232）。
- 首轮实跑 verifier：`npm run test:scope -- src/scripts/__tests__/fourAgentHitPrediction.test.ts src/scripts/__tests__/singleHitReconcile.test.ts`；结果 2 个测试文件通过，16 tests passed、1 skipped、0 failed。
- 最新适配器复跑：上述两份再加 `src/composables/__tests__/runReplayAdapter.test.ts`，合计 57 passed、5 failed、1 skipped；fourAgent 4/4、singleHit 12 passed + 1 skipped 仍绿。5 个失败全部位于 runReplayAdapter 的 1671 EX hit/cast 面板窗断言（stun 预期 20、实际 40），与本报告字段消费结论无关；本报告直接依据的 ③b 诊断字段/逐行抗性、④/④b perRow 防御观测测试均通过（src/composables/__tests__/runReplayAdapter.test.ts:365-415）。未改这些生产/测试文件。
- 引用 verifier：脚本扫描报告中 112 个 `文件:行` 引用，全部目标存在且行号有效。
- 本报告未改源码、未改测试、未改 calculator-replay/1，未执行 commit/push，未运行全量检查。
