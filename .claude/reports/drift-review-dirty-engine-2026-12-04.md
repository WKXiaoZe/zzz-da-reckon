STATUS: done
<!-- zc-report
{
  "version": 1,
  "task": "zc drift dirty-engine 15 条事实只读复核",
  "mode": "production",
  "status": "production_ready",
  "files": [],
  "stopGates": []
}
-->

# zc drift · dirty-engine 待复核事实逐条判断（2026-12-04）

- 模式：**READ-ONLY**。只认领并写入本报告，未修改任何事实所在源码/文档，未 commit/push。
- 汇总：**已盖章 14 / 需改写 1 / 需删 0**；**实际写回 0**。
- 全部条目均为：**判断完成，写回待对应线**。即使判为已盖章也未追加 `复核@2026-12-04`。
- `node scripts/zc.mjs drift` 当时输出：手写事实 407 条、断锚/缺据 0、待复核 60 条；本报告覆盖派工指定的 15 条。
- 未跑 vitest / verify / check / full / curve / 长测试；按 brief 只做静态代码与 diff 复核。

## 基线提交

| 最后据日期 since | `git rev-list -1 --before=<since>T23:59:59Z HEAD` | 对应条目 |
| --- | --- | --- |
| 2026-12-03 | `c4837b88bd4db5836e66d296a77af2b2f4616fad` | executionDamageMultiplierScale、额外强特计划 |
| 2026-12-02 | `7b3b12a4600403c9a889bc9901198fc26a7da283` | 轴对比、固定倍率、panelPhases×2、失衡不动点、受暴伤、statZones×4 |
| 2026-12-01 | `48dcf61594532ef2b4811f9f28769519db5947e7` | 菲柚丹随点轴（drift 取据串最后一个日期） |
| 2026-11-27 | `b33716507a42b4a7c398844b15a9e916ef3be629` | replay/enemy-anomaly |
| 2026-10-08 | `be87145a0b5b0cd283157136d5f8d44921780ff9` | time/回避支援 |

## 逐条判断

### 1. ui:轴对比/小数动作次数

- at：`src/composables/axisSequenceComparison.ts:715`；since：2026-12-02；anchor：`src/composables/axisSequenceComparison.ts#compareAxisSequences`。
- 分类：**已盖章**。
- 基线证据：`7b3b12a4` 的 `compareAxisSequences` 尚无小数 count 警告；基线到当前的符号 diff 只新增该警告，并把基准侧补时警告拆成 `before` / `after` 两种措辞，没有把 count 改成伤害倍率。
- 当前证据：`axisSequenceComparison.ts:717-719` 对正数非整数 count 明确提示“向上取整、完整施放”；实际执行栈 `src/core/stunAxisStack.ts:727-728` 仍是 `for (let i = 0; i < act.count; i++)`，故 0.6 与 1 都展开 1 次。耗时/资源仍走原账本，正文口径成立。
- 写回：否；判断完成，写回待对应线。

### 2. engine:damage/executionFixedDamageMultiplier

- at：`src/composables/resourceCalc/damagePoolDirect.ts:167`；since：2026-12-02；anchor：`src/composables/resourceCalc/damagePoolDirect.ts#emitCharDirectRows`。
- 分类：**已盖章**。
- 基线证据：`7b3b12a4` 为 `unitMultiplier = (exec.damageMultiplier ?? 0) * execDamageCoef`，尚无固定倍率加项。
- 当前证据：`damagePoolDirect.ts:156-170` 先解析显式实际技能等级或旧面板等级系数，再计算 `(damageMultiplier ?? 0) * execDamageCoef + (fixedDamageMultiplier ?? 0)`；固定倍率不乘技能等级系数，后续 `unitMultiplier` 仍共同进入原直伤乘区。新增的实测 `during_stun` 拆行与表直读技能等级不改变此顺序。
- 写回：否；判断完成，写回待对应线。

### 3. engine:executionDamageMultiplierScale

- at：`src/composables/resourceCalc/helpers.ts:453`；since：2026-12-03；anchor：`src/composables/resourceCalc/helpers.ts#enrichExecutionPlan`。
- 分类：**已盖章**。
- 基线证据：`c4837b88` 的 enrich 末尾直接返回 `{ ...exec, ...patch }`，没有 `damageMultiplierScale` 消费。
- 当前证据：`helpers.ts:455-460` 只在 `patch.damageMultiplier` 已为 number 后乘 `exec.damageMultiplierScale`，随即从合并结果删除该字段并返回；`src/mechanics/agents/yaojiayin.ts:421-430` 对尚未取得表值的通用震音只登记 ×2 系数并删除 override，对已有正倍率仍直接乘。新增的 `withSkillLevel` 只附加技能等级，不再次乘行级缩放，符合“选值后仅乘一次并移除”。
- 写回：否；判断完成，写回待对应线。

### 4. panelPhases:元素异常时长字段

- at：`src/composables/resourceCalc/panelPhases.ts:785`；since：2026-12-02；anchor：`src/composables/resourceCalc/panelPhases.ts#computePanelPhases`。
- 分类：**已盖章**。
- 基线证据：`7b3b12a4` 到当前的 `computePanelPhases` diff 仅新增 34400v1 入场暴击补判和 `sourceHitWindows` 传递，未触及异常时长的通用规则/buff 两路写入。
- 当前证据：`panelPhases.ts:787-804` 仍逐元素读取 `getTeamAnomalyDurationBonus`，经 `addPanelStat` 加到本槽面板；它位于既有 buff/applyPanel 收集之后，未改回赋值覆写。正文所列 physical/fire/electric/ether 的两路相加口径仍成立。
- 写回：否；判断完成，写回待对应线。

### 5. panelPhases:侵染区归属

- at：`src/composables/resourceCalc/panelPhases.ts:807`；since：2026-12-02；anchor：`src/composables/resourceCalc/panelPhases.ts#computePanelPhases`。
- 分类：**已盖章**。
- 基线证据：同一份 `7b3b12a4..当前` diff 未触及侵染区段；新增 34400v1 与真实命中窗口逻辑不写 `infectionZoneBonus`。
- 当前证据：`panelPhases.ts:810-811` 仍是既有面板值加 `WIND_INFECTION_BASE_BONUS`（有风槽才非零）；`src/core/buff.ts:997` 的 spec 通道也为 `+=`。全仓 spec 检索仍只见 `src/specs/agents/1621.json` 声明该字段，即洛克茜 +8%，测试仍明示基础 10 + 额外 8 = 18；异常池不读此字段。
- 写回：否；判断完成，写回待对应线。

### 6. engine:失衡次数不动点

- at：`src/composables/resourceCalc/ultimatePromote.ts:288`；since：2026-12-02；anchor：`src/composables/resourceCalc/ultimatePromote.ts#promoteFixpoint`。
- 分类：**需改写**（新增实战观测总量例外，原文的普适表述过宽）。
- 基线证据：`7b3b12a4` 的 `runPool` 直接把逐招 `inAxis?.fraction` 与 `windowTimeFraction` 传给 `calcStunPool`，没有 `deps.configs` 的实测窗内次数覆写，也没有 `observedDazeTotal` / `observedTotalStunBuildUp` 通道；当时的非轴闭式与轴侧 pool(N) 不动点描述成立。
- 当前证据：`ultimatePromote.ts:319-347` 新增两条观测通道：逐招 `observedMoveInStunCounts / observedMoveCounts` 覆写 fraction，并无条件把 `enemy.observedDazeTotal` 传为 `observedTotalStunBuildUp`。`src/core/stunPool.ts:190-192` 在逐招累加后直接用观测总量覆写 `totalStunBuildUp`，所以此时池总次数不再由逐招 fraction 决定。实际消费者 `yixuan-b32-observed-axis` 在未锁窗轴模式传该值（`src/composables/__tests__/yixuanB32RealAxis.test.ts:23-45`），故原“只按逐招 inAxisFraction 作废”已不覆盖此路径；非轴若传观测总量，返回池次数也不能再由 gross 闭式概括。
- 精确新文案（替换整条 @fact；原据串保留并追加本次复核）：

```ts
// @fact engine:失衡次数不动点 口径: **缺省预测路径**（未传 `enemy.observedDazeTotal`）时，**非轴**失衡次数 = 时间守恒不动点 floor(N*)——窗口占用 N×窗长，剩余时间才攒条；连续闭式 N*=(g+gf−r)/((1−r)+g·x)（g=毛失衡/阈值、gf=Boss白送/阈值、r=雨果返还、x=单窗时长/有效时间），calcStunPool 传 stunWindowFraction，环检测兜底；**轴模式**（有轴内份额提供者且未锁定）不用该闭式，windowTimeFraction 恒 0，只按逐招 inAxisFraction 作废，并对连续 N 二分池自身的不动点 h(N)=continuousStunCount(pool(N))−N。**实战观测例外**：传入 `enemy.observedDazeTotal` 时，calcStunPool 在逐招结算后直接覆写 totalStunBuildUp，池次数由观测总量、Boss白送与返还决定；轴侧仍对覆写后的 pool(N) 求 h(N)，逐招 fraction 不再决定池总次数，非轴闭式仍只由 grossStunBuildUp 推候选 N，不能拿它概括返回池的观测次数。锁定次数（CC-305）时钉在 N 不迭代 | 据 用户@2026-09-10「顺序不对：应先攒够再开窗，剩余时间不足则收敛于此」·前身口径 用户@2026-09-08 + 用户实测@2026-09-08（实战对比部署 雅/南宫/柚叶 vs 基塔布鲁·滞变畸兽 显示 0 次；同配置冷启动 4/热启动 0）+ 时间守恒不动点自洽（合并原重复「据」槽）·复核@2026-09-25·复核@2026-09-27·复核@2026-09-30·复核@2026-10-07（r715 订正：轴模式自 CC-469′b（bf308785）起二分池自身不动点，不再轴/非轴统一走闭式）·复核@2026-10-08·复核@2026-12-02·复核@2026-12-04 | 验 src/composables/resourceCalc/__tests__/liuyinPromote.test.ts + src/composables/__tests__/runArchiveDeploy.test.ts + src/composables/__tests__/yixuanB32RealAxis.test.ts | 锚 src/composables/resourceCalc/ultimatePromote.ts#promoteFixpoint + src/core/stunPool.ts#calcStunPool | 信 确认
```

- 写回：否；判断完成，写回待对应线。该文件与相关实现有并行租约/WIP，未代为修改。

### 7. engine:replay/enemy-anomaly

- at：`src/composables/runReplayAdapter.ts:645`；since：2026-11-27；anchor：`src/composables/runReplayAdapter.ts#consumeAnomalyBlocks`。
- 分类：**已盖章**。
- 基线证据：`b3371650` 上 `git cat-file -e <base>:src/composables/runReplayAdapter.ts` 返回 128，文件不存在；全扩展名 `git grep consumeAnomalyBlocks <base>` 也零命中，故没有可保留的旧锚实现。
- 当前证据：`runReplayAdapter.ts:662-699` 的新函数只把 `anomalyBase.external`（有 value 与 source）写入异常抗性；`unavailable`、缺 value/source 和未知 state 都保留 null 并报告缺口，不以 0 代替。`resistanceModifiers` / `anomalyCoverage` 只用于 `calibrationGap` 后从目标删除；`discEffectCoverages` 独立规范化并传给引擎，31300 未从标定块直接写入，正文与当前实现一致。
- 写回：否；判断完成，写回待对应线。

### 8. engine:damage/受暴伤区归属

- at：`src/core/damage.ts:614`；since：2026-12-02；anchor：`src/core/damage.ts#calcAnomalyDamage`。
- 分类：**已盖章**。
- 基线证据：`7b3b12a4` 的异常链先把 `releaseBonus` 作成独立 `releaseMult`，再进入异常暴击；该基线与当前都没有在 `anomalyCritStats` 中读取 `enemyCritDmgTakenBonus`。
- 当前证据：diff 只把异放奖金改成与 `anomalyDmgBonus` 同区加算，并将 `afterCrit` 的输入改名为合并后的 `afterAnomalyDmg`；`damage.ts:602-638` 异常暴击仍只读 `getAnomalyCritStats` / override，侵染字段仍只在直伤链 `damage.ts:380` 使用。目标归属未被改变。
- 写回：否；判断完成，写回待对应线。

### 9. engine:额外强特计划/逐招合轴

- at：`src/core/resource/helpers.ts:546`；since：2026-12-03；anchors：`src/core/resource/rowBuild.ts#buildExecutions + src/core/resource/helpers.ts#iterate`（drift 点名前者）。
- 分类：**已盖章**。
- 基线证据：`c4837b88` 的 rowBuild 虽用 `resolveExtraExCount`，但物化行固定 `comboAlignRatio: 0`、`totalComboAlignTime: 0`；helpers 尚无 `extraExTime`，必要时间与预算 credit 未接收该计划比例。
- 当前证据：`rowBuild.ts:407-423` 与 `resource/helpers.ts:548-557` 用同一 `resolveExtraExCount` 和 `plan.comboAlignRatio ?? 0`；后者把 `extraExTime.necessary` 加入 necessary、`extraExTime.comboAlign` 加入 `comboAlignGeneric`，而 `resource/helpers.ts:593-597` 将同一 `comboAlignGeneric` 同时送入展示合轴时间与 `comboAlignCredits`，因此三账同源且缺省 0，GROSS 语义成立。
- 写回：否；判断完成，写回待对应线。

### 10. engine:time/回避支援

- at：`src/core/resource/rowBuild.ts:485`；since：2026-10-08；anchor：`src/core/resource/rowBuild.ts#buildExecutions`。
- 分类：**已盖章**。
- 基线证据：`be87145a..当前` 的 buildExecutions diff 涉及连携变体、额外强特合轴、观测次数覆写和注释改名，未触及回避支援生成段。
- 当前证据：`rowBuild.ts:499-518` 仍以 `!defensiveAssistMoveId && parryCount > 0 && assistFollowUpMoveId` 建行，行内伤害/失衡/decibel 为 0，不套 `parryTimeFreeCount`；`src/data/resourceDefaults.ts:19` 的 `EVADE_ASSIST_ACTION_TIME_SECONDS` 仍为 1.166，215 仍由 `calcSpecialActionBonus` 的 parry 通道处理。
- 写回：否；判断完成，写回待对应线。

### 11. engine:属性乘区/抗性与易伤

- at：`src/core/statZones.ts:155`；since：2026-12-02；anchor：`src/core/statZones.ts#STAT_ZONES`。
- 分类：**已盖章**。
- 基线/当前证据：`7b3b12a4..当前` 的 STAT_ZONES 唯一代码变化是 `anomalyDmg.release.note` 从“独立增伤区”改为“与通用异常增伤加算（父区）”；抗性 `resistance` 与易伤 `vulnerability` 仍是两个无 parent 的独立区，effect 均为 B，直伤引擎对应乘区未合并。
- 写回：否；判断完成，写回待对应线。

### 12. engine:属性乘区/能量喧响

- at：`src/core/statZones.ts:157`；since：2026-12-02；anchor：`src/core/statZones.ts#STAT_ZONES`。
- 分类：**已盖章**。
- 基线/当前证据：上述唯一 note diff 不触及资源链；`statZones.ts:121-126` 仍有独立 `chain: resource` 的 resource 根区及 energy/flash/decibel 子区，effect 均为 N，未进入直伤或异常伤害链。
- 写回：否；判断完成，写回待对应线。

### 13. engine:属性乘区/异常积蓄

- at：`src/core/statZones.ts:159`；since：2026-12-02；anchor：`src/core/statZones.ts#STAT_ZONES`。
- 分类：**已盖章**。
- 基线/当前证据：上述唯一 note diff 不触及积蓄；`statZones.ts:94-100` 仍把 `anomalyBuildUp` 置于 anomaly 链，掌控/效率/抗性仍为其子区，未归入 resource 或 stunBuild。
- 写回：否；判断完成，写回待对应线。

### 14. engine:属性乘区/父子从属

- at：`src/core/statZones.ts:161`；since：2026-12-02；anchor：`src/core/statZones.ts#STAT_ZONES`。
- 分类：**已盖章**。
- 基线证据：`7b3b12a4` 的 `anomalyDmg.release` 已挂 `parent: anomalyDmg`，但 note 仍写“独立增伤区”，表述与父子加算模型有张力。
- 当前证据：唯一 diff 把该 note 改为“与通用异常增伤加算（父区）”；同时 `src/core/damage.ts` 的异放实现也从独立 `releaseMult` 改为同区加算。减防/减抗三通道、风化/异放/乱流从属及 disorder 独立顶级区结构均未变，变化反而使实现与正文更一致。
- 写回：否；判断完成，写回待对应线。

### 15. ui:菲柚丹/随点可编辑轴

- at：`src/data/feiyoudanAxisPresets.ts:7`；since：2026-12-01（据串最后日期）；anchor：`src/data/feiyoudanAxisPresets.ts#FEIYOUDAN_AXIS_PRESETS`。
- 分类：**已盖章**。
- 基线证据：`48dcf615` 上 `git cat-file -e <base>:src/data/feiyoudanAxisPresets.ts` 返回 128，文件不存在；当前文件为 untracked 新增，因此 drift 只能按文件级报告，不能用“基线对象已删除”解释。
- 当前证据：`feiyoudanAxisPresets.ts:12-120` 定义 B26 与 B25-C2 两套两窗轴，保存 19.08/18.41、17.95/17.85 秒窗名、逐动作 count 与 startTime，note 明确实战反解、非最优；`src/data/manualBoardData.ts:2923-2980` 两个记录点直接消费对应 preset，并写明默认 7 轮与工坊/多轴对比用途。对应 workshop 测试还断言两窗、presets 引用一致及默认 7 轮派生计数。
- 写回：否；判断完成，写回待对应线。

## 验证与边界

- 漂移字段由 `driftQueue()` 复核：15 条均记录 subject / anchor / since / touchedAt / at / basis；其中 replay 与菲柚丹为 file 级，其余为 symbol 级。
- 已逐条查看基线对象或基线缺失证据、当前实现与相关 diff；未以“文件存在”替代口径判断。
- `git diff --check -- <本批 10 个已跟踪事实文件>` 退出码 0，无 whitespace 错误；未对任何事实文件作编辑。菲柚丹文件当前 untracked，该命令不覆盖 untracked 内容。
- 实际写回：**0**。本报告是唯一人工写入文件；租约仅认领 `.claude/reports/drift-review-dirty-engine-2026-12-04.md`。
- 卡点：无阻塞判断；唯一后续事项是失衡不动点对应线在并行 WIP 收束后采用上方新文案并写回，其他 14 条由各对应线决定是否追加复核日期。
