# 普薇柚虚实对账

> 主样本：2026-12-03/Battle 41，对照 Battle 38；CNBetaWin3.5.0，柚叶(1411) C2 / 普罗米娅(1541) C6 / 薇薇安(1331) C2。
> 限制：build 数值完整且两场一致，但 supplied save unproven，buildAlignment=unavailable。B41 防御 952.8 为 observed，B38 防御缺失时使用假设夹具。单发探针仍跑引擎自动循环，未把 casts 灌成同资源轴，不作同配装或整场验收。

## 四层状态

| 层 | 状态 | 当前证据 |
|---|---|---|
| 样本 | ⚠️ B41 时钟/casts/防御可观测，同配装未证实 | build 为 derived unproven；严格 replay 导入仍被 bodySize=modeled 拒绝。 |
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

- 隔离包导出为 `ok_with_gaps`：2456 hit、271.269657M。`axis.actionInstances` 共 182 条，resolved/countUnit/时间基准均 182/182。
- [runReplayAdapter](../../src/composables/runReplayAdapter.ts) 原先把数值 `castMoveId` 漏计为 0；修复后 B41 实测为 castMoveId=178/182、fullActionBounds=178/182。字符串 ID 与数值 ID 的便携回归均通过。
- 四条缺口均为薇薇安额外 `exSpecial`：65.917 / 77.903 / 106.276 / 175.357s，仅有能量消耗＋命中反推，castMoveId=null、fullActionBounds=false，保留停止门。
- 其余 178 条 reader-cast 来自“产生命中的 animator 状态”，moveId 仍是状态内命中多数派；当前事件表未提供新版 Hook 的 EventName 独立身份证据，不能晋升生产级逐实例执行轴。
- 严格导入首先拒绝 `bodySize=modeled`（affectedRows=2456）。具名放行仅作诊断后又发现：实战 teamOrder 为普→薇→柚，CharacterConfig 为柚→普→薇，普罗米娅 slot=0/1 冲突；必须由导出归一化修复，不能在探针硬改槽号。

## 次数账与剩余边界

- 引擎核心异放为 ice 22 + ether 8 = 30；B41 实战 damage_mv_pct=755 为 44，B38 为 42。
- 引擎 C6 特殊异放为 ice 9 + ether 3 = 12；B41 实战 damage_mv_pct=200 为 10，B38 为 9。
- B41 另有 damage_mv_pct=100 共 6 行、250 共 5 行，未强行塞入上述两类；需先确认事件身份。
- 当前差异首先是自动资源轴与真实次数未对齐。不得为凑队总修改异放倍率、CD 或全局系数。
- 旧 B12 的 0.9308× 是不同场、修复前读数，不再是当前状态。

## 复现

```bash
npx vitest run src/core/__tests__/damage.test.ts -t '异放增伤与普通异常增伤' --maxWorkers=1
npx vitest run --config .zc/perf/vitest.probe.config.ts .zc/perf/pvyB38team.probe.test.ts --maxWorkers=1
npx vitest run --config .zc/perf/vitest.probe.config.ts .zc/perf/pvyB41team.probe.test.ts --maxWorkers=1
npx vitest run --config .zc/perf/vitest.probe.config.ts .zc/perf/pvyB41Associations.probe.test.ts --maxWorkers=1
node scripts/derive-axis-from-log.mjs '2026-12-03/Battle 41' --json
```

探针通过只表示上述单发断言闭合，不表示整队次数或总伤验收通过。
