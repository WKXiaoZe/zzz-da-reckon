# 普薇柚虚实对账

> 主样本：2026-12-03/Battle 41，对照 Battle 38；CNBetaWin3.5.0，柚叶(1411) C2 / 普罗米娅(1541) C6 / 薇薇安(1331) C2。
> 限制：build 数值完整且两场一致，但历史 supplied save 仍为 unproven、buildAlignment=unavailable；x51 新 B41/B38 包各自的新 save 证据为 bracketed-identical，不回写旧输入。B41 防御 952.8 为 observed，B38 防御缺失时使用假设夹具。单发探针仍跑引擎自动循环，未把 casts 灌成同资源轴，不作同配装或整场验收。

## 四层状态

| 层 | 状态 | 当前证据 |
|---|---|---|
| 样本 | ⚠️ B41 时钟/casts/防御可观测；仅 x51 新包 save 已夹逼 | 新 B41/B38 save=bracketed-identical、consistentWithBattle=true；历史 supplied save unproven 保留。严格 replay 导入仍被 bodySize=modeled 拒绝。 |
| 直伤单发 | ✅ B38 已核样本闭合；B41 倍率全通过 | 普罗米娅 1541014/1541017/1541018 非失衡、未暴击行约 0.9989×；B41 全招式日志倍率还原无 mismatch。 |
| 异放单发 | ✅ B38/B41 冰与以太均闭合 | B41 冰 0.999535864×、以太 0.999535725×；B38 两者均约 0.999536×（引擎换算值/实战）。 |
| 次数 / 排轴 | ❌ 未闭合 | B41 核心异放 44/30、C6 特殊异放 10/12（实战/自动引擎）；真实 casts 尚未接执行轴。 |
| 端到端 | ⚠️ 不作验收 | B41 自动轴 227.293262M / 271.269657M = 0.837887×；build、次数与 buff 覆盖未对齐，不据此反调公式。 |

## 已修复的公共引擎缺陷

所选非失衡、未暴击实战行满足：

`damage_unrounded = base_damage × def × dmg_bonus × res × 异常精通 × level × anomaly_dmg_multiplier`

其中异放的 `anomaly_dmg_multiplier` 对应同一个 `BuffDamageRatio`。以太核心异放实测 2.543 ≈ 1 + 70% + 84.52%，而旧引擎算成 1.70 × 1.8452，重复分乘。

[damage.ts](../../src/core/damage.ts) 现改为：异放时 `1 + (anomalyDmgBonus + anomalyReleaseDmgBonus) / 100`；普通异常仍不读取异放专用奖金，紊乱路径不变。[回归测试](../../src/core/__tests__/damage.test.ts) 修复前为 6273.68 / 期望 5090.4，修复后通过；原始 Battle 38 冰、以太两条断言均小于 0.5% 误差。

影响面是所有 `damageKind=release` 的异放结算，不是普罗米娅专属补丁，也不改普通异常或紊乱。

## B41 replay 关联证据门

- x51 新包导出为 ok_with_gaps：2456 hits、271269657 总伤、182 条 axis.actionInstances、178 条 castInstance，openGaps=25；resolved/countUnit/timeBasis 均 182/182，castMoveId/fullActionBounds 均 178/182。
- [runReplayAdapter](../../src/composables/runReplayAdapter.ts) 原先把数值 castMoveId 漏计为 0；修复后 B41 实测为 castMoveId=178/182、fullActionBounds=178/182。字符串 ID 与数值 ID 的便携回归均通过。
- 四条缺口均为薇薇安额外 exSpecial：65.917 / 77.903 / 106.276 / 175.357s。raw EventName=Vivian_ExSp 已有 4/4 独立见证，但仍无权威 EventName→数字 moveId 映射或共享原生实例外键；四条保持 castMoveId=null、fullActionBounds=false。35 条 reader-cast 重复检查无合格一对一候选；不把关联命中候选 1331010 升格为 castMoveId，不删代理。
- 其余 178 条 reader-cast 来自“产生命中的 animator 状态”，moveId 仍是状态内命中多数派。EventName 名字见证不等于 CastStarted/CastEnded/AbilityInited、原生 cast/move 身份或生产级逐实例执行轴已经闭合。
- 新 replay-final-x51/B41 的 raw teamOrder 为普(1541)→薇(1331)→柚(1411)，独立审计 188/188 项 team/config/resolved-action slot 对齐、零错位；四条 ex-Vivian-1/2/3/6 均为 slot=1，bodySize-only 诊断不再出现 slot 冲突。旧 replay-pvy-b41 的错位与 B41.slotConflict 是另一历史门，继续保留。
- 新 B41 save=bracketed-identical、consistentWithBattle=true，只闭合这份新输入；旧 supplied save=unproven 不回写。新 B38 也为 bracketed-identical、openGaps=26，但其 save 改善来自新存档证据，不是 teamOrder 补丁效果。
- 两新包严格导入仍首先拒绝 bodySize=large/modeled（B41 affectedRows=2456，rejectable=true）；bodySize 停止门继续。可关联不晋升 canonical，派生 cast 字段不升级为生产执行轴。
- 逆向仓当前 b6b9681 已落盘 fail-closed/raw checker，定向 TeamOrder 三类测试 15/15 通过；x51 的 DD8C4E… fail-open 仅作历史，不再描述当前通用 teamOrder 门。

## x72 字段交付复核（2026-12-05）

证据为逆向仓 `_scratch/dispatch/x72-field-delivery-reply/out/{reply.md,samples.tsv,report.md}`，并直接回查 x51 `calculator-replay.json` 与 B41 raw。**x72 没有关闭任何剩余 B41 停止门，也没有产生可接生产执行轴的新外键。**

- 四个 ex-Vivian 代理各有 9/9 条关联正伤，`moveId=1331010` 但 `moveIdRole=linked-hit-candidate-not-cast-id`；`castMoveId=null`、`castStart_s/castEnd_s=null`、`fullActionBounds=false`。这只是唯一命中候选，不是准确施放 ID 或完整边界。
- 七条 raw `Vivian_ExSp` 的 elapsed_ms=38094/88016/104500/138703/166078/202235/228500，均共享 event=`0x700F32700C0`；它与四个代理无一一映射，禁止按 ±2s、顺序或共享指针配对。
- B41 派生命中 cast/parent 链接均为 0/731，全库为 0/136591；`parent_hit_seq/source_event_id/segment_event_id/cast_instance_id` 均未落盘。EX1/EX2 可继续消费的是 replay 代理时间、agentId=1331、slot=1 与派生 hitSeqs，不是原生稳定主键。
- 可独立消费的敌人字段保持各自来源：B41 defense=952.7999877929688/observed、max_daze=17582.7；有效伤害抗性为 derived，逐击对账 2356/2356，但 base_elements=0。anomaly base=0 仍是 external，bodySize 在 raw 缺失、replay 仍为 large/modeled，均不得升级为 observed。
- x72 的 B43 只证明单场字段交付：build=3/3、三人 core=7、角色 owner=1212/1212（enemy 151 行另计）、抗性对账 1212/1212；显式 entity→agentId 仍 0/3，双头 save 仍 unproven。它不关闭 B41 门，也不在本线扩改其他角色。
- 计算器侧因此不改 replay/adapter/执行轴：继续保留现有 `castMoveId/fullActionBounds` 关联诊断与 `bodySize` modeled 拒绝。重开仍需权威 StartedSkillName→数字 ID + 共享原生 instance/sequence 外键、真实 CastStarted/CastEnded，以及 B41 自身 hitbox/collision 或获授权配置身份证据。

## 次数账与剩余边界

- 引擎核心异放为 ice 22 + ether 8 = 30；B41 实战 damage_mv_pct=755 为 44，B38 为 42。
- 引擎 C6 特殊异放为 ice 9 + ether 3 = 12；B41 实战 damage_mv_pct=200 为 10，B38 为 9。
- B41 另有 damage_mv_pct=100 共 6 行、250 共 5 行，未强行塞入上述两类；需先确认事件身份。
- 当前差异首先是自动资源轴与真实次数未对齐。不得为凑队总修改异放倍率、CD 或全局系数。
- 旧 B12 的 0.9308× 是不同场、修复前读数，不再是当前状态。

## 复现

```bash
node .zc/replay-final-x51/audit.mjs
npm run test:scope -- src/scripts/__tests__/replayPackReadiness.test.ts
node scripts/replay-pack-readiness.mjs --check
npx vitest run src/core/__tests__/damage.test.ts -t '异放增伤与普通异常增伤' --maxWorkers=1
npx vitest run --config .zc/perf/vitest.probe.config.ts .zc/perf/pvyB38team.probe.test.ts --maxWorkers=1
npx vitest run --config .zc/perf/vitest.probe.config.ts .zc/perf/pvyB41team.probe.test.ts --maxWorkers=1
npx vitest run --config .zc/perf/vitest.probe.config.ts .zc/perf/pvyB41Associations.probe.test.ts --maxWorkers=1
node scripts/derive-axis-from-log.mjs '2026-12-03/Battle 41' --json
```

探针通过只表示上述单发断言闭合，不表示整队次数或总伤验收通过。
