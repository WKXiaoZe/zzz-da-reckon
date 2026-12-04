STATUS: done
# zc drift 待复核 @fact：dirty mechanics（2026-12-04）

## 汇总

| 总数 | 已盖章（口径仍成立） | 需改写 | 需删 | 实际写回数 |
| ---: | ---: | ---: | ---: | ---: |
| 21 | 20 | 1 | 0 | 0 |

**全部判断完成，写回待对应线。** 本轮 READ-ONLY：未修改任何 @fact、源码或文档；即使“已盖章”也未追加复核日期。无卡点。

## 复核口径与基线

- 以 `zc drift` 的 21 条 Assigned rows 为全集；`at`/`since`/锚均以 2026-12-04 当前工作区复查结果为准。当前代码包含并行 WIP，本轮只读、不覆盖。
- 每条均用 `git rev-list -1 --before=<since>T23:59:59Z HEAD` 取基线，再以 `anchorCode` 提取基线与当前锚并做规范化 diff；同时读取 @fact 正文及正文涉及的相关消费点，不以“文件/符号仍存在”代替口径判断。
- 基线提交：2026-10-07=`6509ce531c5a6e11839fd54f8035d017971b050b`；2026-10-29=`b440585771394b1f7d659d70c870cab67e5dc438`；2026-11-25=`b33716507a42b4a7c398844b15a9e916ef3be629`；2026-11-28=`43aaa9b24227a6a57c8b3e1162fbcc6b5da46ef6`；2026-12-01=`48dcf61594532ef2b4811f9f28769519db5947e7`；2026-12-02=`7b3b12a4600403c9a889bc9901198fc26a7da283`。
- 两个 file-basis 项（C2 常量、归尘 helper）均是基线无声明、当前有声明；已继续读当前实现及调用点，没有误判为“需删”。

## 逐条判断

### 1. agent:1581/特殊虚耀×2.5独立乘区

- **at / since**：`src/mechanics/__tests__/remielle.test.ts:163`；`2026-10-07`
- **分类**：已盖章
- **基线/当前证据**：基线 6509ce53 的 extraAnomalyRows 已有 specialMultiplier=rainbowMultiplier×2.5；当前该乘积仍只进入 remielle-special-voidflare（remielle.ts:1181-1202、1222），特殊行仍同时以 entryPanel 为 sourcePanel/remiellePanel。普通耀变各载体（含新增超额轮垂虹）都传原始 multiplier（1144-1148），不吃 2.5；普通=触发队友面板、特殊=蕾米进场面板的基础区区分未变，也未见 ×2.5 双计。
- **是否写回**：否；判断完成，写回待对应线。

### 2. engine:banyue/怒相不动点

- **at / since**：`src/mechanics/agents/banyue.ts:504`；`2026-12-02`
- **分类**：已盖章
- **基线/当前证据**：基线 7b3b12a4 是 iter/rage 迭代并在首个 nextRage===rage 处停止；当前改为 candidate 从 0 顺序扫描，仅在 nextRage===candidate 时保存完整快照，nextRage<candidate 才停止（banyue.ts:507-577），故多个整数自洽点会交付最大者。零交互例中的 2、3 两点的选择规则与正文一致；新增 observed 只替换收入/支出数据源，不改候选选择。
- **是否写回**：否；判断完成，写回待对应线。

### 3. agent:1471/轴内连段块能耗

- **at / since**：`src/mechanics/agents/banyue.ts:1615`；`2026-12-02`
- **分类**：已盖章
- **基线/当前证据**：基线 7b3b12a4 与当前 banyueMechanic 的两个 combos 均为 energyCost: 0；锚 diff 只给 computeBanyueRageCycle 调用追加 observed 参数。当前 banyue-combo / banyue-combo-didong 仍为 0（banyue.ts:1618-1630），roundInputs.ts:457-468 仍直接消费 combo.energyCost，且这两块无 energyCostAtCinema 覆盖；付费连段 20+40 的边界未改。
- **是否写回**：否；判断完成，写回待对应线。

### 4. agent:1581/耀变异常暴击区

- **at / since**：`src/mechanics/agents/remielle.ts:417`；`2026-10-29`
- **分类**：已盖章
- **基线/当前证据**：基线 b4405857 的 calcVoidflareDamage 尚无 critMult；当前新增 calcAnomalyCritExpect(remielle) 并乘入 damage/formula（419-422）。调用刻意不传 element/sourcePanel，helpers.ts:583-600 因而只取通用 anomalyCritRate/anomalyCritDmg，不进 physical 强击字段分支。相关路径也一致：damage.ts:602-605 对紊乱置 rate/dmg=0，damageSummary.ts:179-183 的乱流与耀变共用 calcAnomalyCritExpect，物理强击仍同区加算。
- **是否写回**：否；判断完成，写回待对应线。

### 5. agent:1581/耀变·失衡易伤

- **at / since**：`src/mechanics/agents/remielle.ts:1110`；`2026-11-28`
- **分类**：已盖章
- **基线/当前证据**：基线 43aaa9b2 已有 carrierStunCoverage 取值链；当前新增 axisCompanionEvents 与按元素拆分来源，但覆盖链仍是非轴=stunCoverage、轴内优先 axisStunFor(载体)，否则 axisInUnits(槽:载体)/载体实际施放次数（remielle.ts:1122-1133），再传入各载体自己的 calcVoidflareDamage。特殊虚耀另固定跟随 1581007；没有把不同载体合并成常数。
- **是否写回**：否；判断完成，写回待对应线。

### 6. agent:1581/相变时流间歇攻击

- **at / since**：`src/mechanics/agents/remielle.ts:1258`；`2026-11-25`
- **分类**：需改写
- **基线/当前证据**：基线 b3371650 的 remielleRadiantTurnRows 只有 phaseFlowCount=backstageTime/12.7；当前同一位置已改为 backstageTime/12.7×(C2?2:1)（remielle.ts:1293-1304）。0.636/0.364、两条聚合行、12.7 秒基线与 1581025 不建模仍在，但正文无限定词的 N=后台相变时长/12.7 及合计 N×… 对 C2 已过时，须明确 C0 基线与 C2 双倍总量。
- **是否写回**：否；判断完成，写回待对应线。
- **精确新文案**（对应线写回时替换原 @fact 行；其余行不动）：

```ts
 * @fact agent:1581/相变时流间歇攻击 口径: 只录1581023/24整轮聚合行；C0的N=后台相变时长/12.7，C2只将N乘2，不改5秒Radiant Turn、12.7秒基线与两招配比；剔除1581025后按0.636/0.364归一化分配；整轮伤害406.7%/325.3%、失衡均567.4%，C0合计约N×377%伤害与N×567.4%失衡，C2合计约2N×377%伤害与2N×567.4%失衡；命中行数不是施放次数，1581025不建模 | 据 CONTRACT-remielle-phaseflow.md@2026-11-25 + 用户「我目前用的平均值录的，应该相差不多」·复核@2026-12-04 | 验 src/mechanics/__tests__/remielle.test.ts::蕾米相变时流 | 锚 src/mechanics/agents/remielle.ts#remielleRadiantTurnRows | 信 高
```

### 7. agent:1581/C2相变时流自主攻击频率

- **at / since**：`src/mechanics/agents/remielle.ts:1260`；`2026-12-01`
- **分类**：已盖章
- **基线/当前证据**：基线 48dcf615 尚无 REMIELLE_C2_PHASE_FLOW_FREQUENCY_MULT（drift 因只能文件级判断留队）；当前常量声明确为 2（remielle.ts:1252），且唯一用于 C2 的 1581023/24 共同 phaseFlowCount 乘区（1293-1304）。5 秒 Radiant Turn 分支、12.7 秒基线和 0.636/0.364 配比均未改，符合“只在 C0 总次数上乘 2”。
- **是否写回**：否；判断完成，写回待对应线。

### 8. agent:1631/影画6苍风影猎固定倍率

- **at / since**：`src/mechanics/agents/severian.ts:72`；`2026-12-02`
- **分类**：已盖章
- **基线/当前证据**：基线 7b3b12a4 用 damageMultiplier=shadowMeta.damage+350 加 damageMultiplierOverride；当前改为仅写 fixedDamageMultiplier: SEVERIAN_C6_SHADOW_MULT（severian.ts:400），常量仍为 350。消费端正文逐字吻合：damagePoolDirect.ts:169-170 为表倍率×execDamageCoef+fixedDamageMultiplier，并标注“技能等级后加算”，所以固定 350 不随技能等级缩放。
- **是否写回**：否；判断完成，写回待对应线。

### 9. agent:1391/虎威后台CD

- **at / since**：`src/mechanics/agents/specPanelBuffs.ts:476`；`2026-12-01`
- **分类**：已盖章
- **基线/当前证据**：基线 48dcf615 只有 3 秒基础 CD 的 phaseDelayedCooldown；当前保留 huweiAutoInterval，并新增 override>0 时 max(3,override)、否则自动相位（specPanelBuffs.ts:625-631）。1391005 的 3 秒基础值、默认另用 4 秒实战覆盖、1391013 才受威风/100 次数账限制的正文均仍成立，未把长局 4 秒反写为基础 CD。
- **是否写回**：否；判断完成，写回待对应线。

### 10. agent:1391/威势失衡返还

- **at / since**：`src/mechanics/agents/specPanelBuffs.ts:635`；`2026-12-02`
- **分类**：已盖章
- **基线/当前证据**：基线 7b3b12a4 尚无失衡震煞返还反馈；当前以 JUFUFU_STUN_CHAIN_WEISHI=4，按最终震煞与 stunTimeRatio 求闭式反馈，100% 边界只结首轮，随后 capOfAuto(autoReturnCount,returnCap) 只下压（specPanelBuffs.ts:649-668）。没有逐事件 15 库存模型；正整数上限与“返 4→4 次旋转→100 威风→再震煞”的后续反馈均在代码中。
- **是否写回**：否；判断完成，写回待对应线。

### 11. agent:1391/自动后台震煞失衡覆盖

- **at / since**：`src/mechanics/agents/specPanelBuffs.ts:817`；`2026-12-02`
- **分类**：已盖章
- **基线/当前证据**：基线 7b3b12a4 的 computeJufufuCycle 不读 stunTimeRatio；当前函数将其钳到 0..1 并用于自动返还。生产喂值与正文逐字一致：applyTeamConfig 不读 axis.actionCountsBySlot，而以 countStun??stunCount 的投影×axis.windowSeconds/combatTime 推占比并钳到 1（specPanelBuffs.ts:811-822），零窗长/零战斗时间回落 0。
- **是否写回**：否；判断完成，写回待对应线。

### 12. agent:1391/震煞返还默认上限

- **at / since**：`src/mechanics/agents/specPanelBuffs.ts:1054`；`2026-12-02`
- **分类**：已盖章
- **基线/当前证据**：基线 7b3b12a4 尚无 stunChainReturnCap；当前 computeJufufuCycle 以 0 为不限制、正整数经 capOfAuto 只下压，设置 jufufu.weishiStunReturnCap 的 default 明为 13、min=0（specPanelBuffs.ts:650-663、1056-1064）。默认经验上限未被改成理想全兑现，15 库存仍未逐事件建模。
- **是否写回**：否；判断完成，写回待对应线。

### 13. agent:1391/虎威默认实战CD

- **at / since**：`src/mechanics/agents/specPanelBuffs.ts:1088`；`2026-12-02`
- **分类**：已盖章
- **基线/当前证据**：基线 7b3b12a4 仅自动相位；当前 JUFUFU_HUWEI_DEFAULT_EFFECTIVE_INTERVAL=4，jufufu.huweiEffectiveCD 设置 default 引用该常量，0 才走自动相位，正覆盖最低钳到基础 3 秒（specPanelBuffs.ts:463-465、625-631、1091-1098）。4 秒实战默认与 3 秒基础规则仍分列。
- **是否写回**：否；判断完成，写回待对应线。

### 14. agent:1311/震音音簇

- **at / since**：`src/mechanics/agents/yaojiayin.ts:114`；`2026-12-02`
- **分类**：已盖章
- **基线/当前证据**：基线 7b3b12a4 将 entries=paidTremolos、基础音簇未单列、C2 用 floor(t/3)；当前付费仍=paidCount（缺省 floor(totalEnergy/25)），精准基础=paid×3，额外能力再加 paid 次震音与 paid×3 音簇，C2 改按独立 entryCount 与 cooldownTriggerCap（首次可触发）取 min（yaojiayin.ts:119-143）。materializeTremolos 将 totalTremolos 写回唯一 1311008 行（435-450），正文各环节均已接通。
- **是否写回**：否；判断完成，写回待对应线。

### 15. agent:1431/自动选轴

- **at / since**：`src/mechanics/agents/yeshuguang.ts:128`；`2026-12-02`
- **分类**：已盖章
- **基线/当前证据**：基线 7b3b12a4 的 yeshuguangMechanic 无 operationAxisSearch；当前声明 settingKey=yeshuguang.formAxis、autoValue=-1、candidates=[0,1,2]，设置默认也为 -1。operationAxisSearch.ts:79-93 对符合手动固定的候选完整取 teamTotalDamage，仅 damage>bestDamage 才替换，故同伤按 [0,1,2] 保留较长轴；estimateExSpecialTime 不再按压力阈值退化。
- **是否写回**：否；判断完成，写回待对应线。

### 16. agent:1431/短轴资源

- **at / since**：`src/mechanics/agents/yeshuguang.ts:189`；`2026-10-07`
- **分类**：已盖章
- **基线/当前证据**：基线 6509ce53 到当前的 computeYeshuguangCycle 规范化 diff 只有 frozenZhaoying 回夹变化；三档资源段未变。当前 full/short_pair/short_mie 的 swordSpentPerForm 全部仍是 FORM_SWORD=6（yeshuguang.ts:259-278），C2 观止=BASE_GUANZHI+swordSpentPerForm=8（280-284），短轴仍只省段数/时间不省剑势与观止。
- **是否写回**：否；判断完成，写回待对应线。

### 17. agent:1431/轮数实数化

- **at / since**：`src/mechanics/agents/yeshuguang.ts:190`；`2026-10-07`
- **分类**：已盖章
- **基线/当前证据**：基线 6509ce53 与当前均为 finalizeForms=false 时 autoZhao=outside/6 实数、decibelForms/giftForms 不 floor，只有终局才 floor；手动 zhaoyingCountSetting 始终 floor（yeshuguang.ts:204-221、247-251）。新增 min(frozenZhaoying,autoZhao) 只在终局执行，不把迭代期重新离散化，段数/观止/飞光仍随实数 totalForms 缩放。
- **是否写回**：否；判断完成，写回待对应线。

### 18. agent:1431/终局整数化

- **at / since**：`src/mechanics/agents/yeshuguang.ts:191`；`2026-10-07`
- **分类**：已盖章
- **基线/当前证据**：基线 6509ce53 终局直接使用 frozenZhaoying；当前仅将其回夹到终态可支付的 autoZhao=floor(outside/6)（yeshuguang.ts:217-246），decibelForms/giftForms 仍各 floor 一次（247-251）。该新增上界防止物化超过终态剑势的轮数，不恢复迭代期 floor、不兑现余数剑势，也不改变手动整数滑块；原口径仍成立。
- **是否写回**：否；判断完成，写回待对应线。

### 19. agent:1431/归尘合轴

- **at / since**：`src/mechanics/agents/yeshuguang.ts:475`；`2026-12-02`
- **分类**：已盖章
- **基线/当前证据**：基线 7b3b12a4 尚无 guichenComboAlignRatioOf（drift 因只能文件级判断留队）；当前 helper 从 comboAlignRatioByMoveId[1431019] 读值，缺省/非法值为 0，有限值钳到 0..1（yeshuguang.ts:477-480）。buildExecutions 同一比例写 comboAlignRatio 与 totalComboAlignTime，estimateExSpecialTime 用同一 helper 返回 comboAlignTime，而 necessaryTime 仍保留 GROSS，两个消费点与正文一致。
- **是否写回**：否；判断完成，写回待对应线。

### 20. agent:1411/甜度预算

- **at / since**：`src/mechanics/agents/yuzuha.ts:70`；`2026-12-01`
- **分类**：已盖章
- **基线/当前证据**：基线 48dcf615 只有其他角色连携与 C6 招架账；当前强特=2×exSpecialCount、终结=2×ultimateCount、招架全影画 +1 且 C6 再 +1。连携侧 ownChains=max(0,chainCountTotal-forcedChains)，otherChainEntries=(C2 手调入场)+forcedChains（yuzuha.ts:87-105），所以强制连携只在其他角色入场收入计一次、从自身连携扣除防双计；终身预算汇总全部收入。
- **是否写回**：否；判断完成，写回待对应线。

### 21. agent:1411/十人十色快支目标

- **at / since**：`src/mechanics/agents/yuzuha.ts:166`；`2026-12-01`
- **分类**：已盖章
- **基线/当前证据**：基线 48dcf615 按 anomaly 专精找目标；当前先按槽序取下一位，目标属于 {1581,1311,1661} 时改上一位，不再检查 specialty（yuzuha.ts:158-180）。元素优先目标招式异常积蓄主元素、回退 damageElement，lumiflux 再解析到后续队友且不建立 lumiflux 池（174-186），与“默认下一位/特定后台重定向/不限异常专精”完全一致。
- **是否写回**：否；判断完成，写回待对应线。

## 验证与边界

- 最终再次调用 `driftQueue()` 并按 8 个指定文件过滤：返回 `count=21`，subject 集与上面 21 条一一对应；没有扩到别人的 drift 项。
- 未运行 vitest / verify / check / full / curve / 长测试，遵守 READ-ONLY 与硬禁；未 commit/push，未改硬禁文件。
- 报告之外的写回数=0；报告租约只属于本 agent，收工释放。
- `git diff --check -- .claude/reports/drift-review-dirty-mechanics-2026-12-04.md` → exit 0、无输出；报告回读确认首行 `STATUS: done`、21 个条目、分类计数 20/1/0。
