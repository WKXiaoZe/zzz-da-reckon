STATUS: done
# 真实hit/contact时钟与Lucia skillUpgrade预测

## 刷新分类（写代码前预测）
- 只有Lucia本人“随想升级为合唱”或追加攻击的**cast**是童谣刷新事件；队友cast/hit只会引起追加攻击，不直接刷新。自然EX/连携/终结/支援突击、未升级A5、名字含合唱但无执行证据的行均不得擅自归为skillUpgrade。
- 稳定追加攻击ID=1451007/1451010/1451015；稳定升级ID=1451006/1451009/1451014/1451023；raw缺ID时只接受执行标签ExSummonUpgrade，不按名字或#2猜。hit只证明伤害/接触，不能冒充cast；缺cast时12秒生命周期保持不可判定。
- 按ExSummonHit…ExSummonLastHit还原：B35应得9次追加、3次升级；B32应得11次追加、1次升级。B32升级是158.637–158.767闪反，B35升级为38.124–39.387、79.571–80.807、119.399–120.677普通特殊。

## 旋转与反例（写代码前预测）
- B35/B32仅由真实1391010 hit得到79/70个命中事件，最大无hit间隙为23.840s（12.012→35.852）/34.362s（9.391→43.753）；重复时刻保留。hit之间是“无观察命中间隙”，不是自动等同“无接触”。显式cast/contact段若没有hit则该段归零；没有cast的空输入不是一次空转。
- 不用威势库存、动作start、1000/875ms中位数或固定CD制造接触；默认41/39在没有接触证据时不变。realReplay观察事件优先且不得被默认聚合预测覆盖。
- B35/B32Real三旧红若与无本批基线逐字同差，不改常量；默认非观察输入逐位不变。

## 待证伪/游戏语义门
- buffSpans折叠了attach/detach，不能用零时长math modifier反推cast。自然合唱是否也刷新童谣影响12秒生命周期，需要明确游戏口径；在此之前只晋升hit/contact与分类，不伪造精确童谣窗口。

## 实测与生产接入
- 完整raw探针：B32=1839 hits、11追加、1升级、70旋转，B35=1475 hits、9追加、3升级、79旋转；最大无hit间隙34362/23840ms。临时探针已删除，提交测试使用真实字段夹具，不依赖.zc。
- 生产adapter（与并行WIP同文件，未纳入本批独立提交）已把完整raw的追加ID与1391010写入既有observedMoveCounts：B32=6/5/70，B35=7/2/79；缺ID升级不硬映射。43/43触达测试绿。
- 自有机制测试：3文件18测试绿，新增相位反例后重跑。三旧红逐字保持66755558.1227814 / 84548020.68348852 / 116156693.74890707，未动常量。
- 类型：当前整树vue-tsc 0错，干净父d7c9c5b8=26错，本批0错。test-ring advise已执行；按brief不跑full/curve。
- 独立提交=39210b68f808972044ac066bf7440f31c8a03bfa（8个自有文件）；干净子HEAD=26错=父26，自有0。runReplayAdapter生产接入留在并行WIP，未混入该hash。

## 游戏语义门已由用户关闭（2026-12-04）

用户裁决：卢西娅在该队伍的童谣触发与覆盖可轻松达到100%全覆盖，因此自然合唱是否刷新童谣在数值上没有影响；童谣刷新本身无附伤、无额外事件，不参与伤害计算。本线不再判定自然合唱刷新、不为此新增机制。

@fact 童谣·刷新 口径: 覆盖率已满时刷新不改变数值；童谣刷新无附伤/无额外事件，不参与伤害计算 | 据 用户@2026-12-04 | 信 确认

### 刷新相关代码数值影响审计（不拆代码）

- src/composables/replayTriggerEvents.ts:96-99 为真实 skillUpgrade/additionalAttack 记录 cast 事件；它只保存证据，不生成附伤或额外攻击，符合可以记录但不参与数值。
- 生产伤害计算没有童谣刷新消费者，当前实测数值影响=0；但不能说生产源码没有这个概念：src/composables/resourceCalc/triggerEvents.ts:69-73 构造12秒 DreamSong 时间轴，:107 的 luciaDreamSongBonusAt 与 :114 的 observedLuciaDreamSongTailBonusAt 可按刷新窗口返回 activeBonus/0/null，全仓调用点核查显示这两个 bonus 查询只在测试中出现。src/mechanics/timelines/luciaDreamSongTimeline.ts:27-51 也有窗口实现，:40-41 合并重叠刷新窗口。标识符使用 DreamSong，不能用 nurseryRefresh / 中文童谣的零命中代替调用链判断。
- src/composables/resourceCalc/solveTeam.ts:631 只把 agentTriggerTimelines 附到结果；全仓除 roundResult 类型外无下游读取，未接伤害池、未抬既有队伍覆盖率。
- 未发现童谣刷新生成 flatDamageBonus、附伤或额外伤害事件的代码。luciaElowen 既有[合唱]末段 flatDamageBonus 是招式自身机制，不属于童谣刷新，不能误拆。

原raw仍没有可关联cast，coverage.casts=false时Lucia lifecycle保持unavailable；没有把首hit、末hit、buffSpans零时长math modifier或动作start冒充cast，也没有改默认41/39。上述保留是证据完整性，不再构成 blocked。
