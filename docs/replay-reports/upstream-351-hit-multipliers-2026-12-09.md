STATUS: done
<!-- zc-report
{"version":1,"task":"upstream-351-hit-multipliers","mode":"production","status":"production_ready","files":["scripts/audit-upstream-351-hit-multipliers.mjs"],"stopGates":[]}
-->
# 上游 3.5.1 二十七场逐击乘区诊断对账

> **诊断 ≠ 完整放行；本脚本不是独立 per-hit evaluator。** 本批只核对输入完备的逐击恒等式，不导入 store、不放宽 assert、不预测完整战斗。

## 1. 最终复现与版本钉点

- 最终集成复跑 HEAD 前后均为 `16079a4e`；脚本 SHA-256 前后均为 `6c06ee3236cc5c3861f9b13f39e52d5723311242df62f5619b508131bdcd49c4`。
- 合成测试：`npm run test:scope -- src/scripts/__tests__/upstream351HitMultipliers.test.ts`，**8/8 passed**。
- 真实数据命令 exit 0；完整输出已落盘 `docs/replay-reports/upstream-351-hit-multipliers-2026-12-09.json`，JSON SHA-256 `67c140e8b842583d8ea0a29be84b69c1827f73e9d414ff29cc231f677c6de76a`：

```bash
node scripts/audit-upstream-351-hit-multipliers.mjs --root /mnt/f/zzz_upgrade/_reverse_engineering/_scratch/upstream-replay-packs/readiness-all --json
```

浮点分类保持 `abs<=1e-9 || rel<=1e-12`，未为结果改宽容差。残差定义为 **观测 − 预测**；`exact` 与浮点容差、严格容差外三栏分开报告。

## 2. 数据覆盖与逐击连接

| 项目 | 实测 |
|---|---:|
| 包 / hits / defReductionPerRowFull / resistancePerRow | 27 / 49,115 / 49,115 / 49,115 |
| 防御 `seq+target` 唯一连接 | 49,115 |
| 抗性 `seq+element` 唯一连接 | 48,431 |
| 抗性两侧元素身份无效 | 各 684 |
| 防御/抗性重复键、缺失另一侧、歧义连接 | 均为 0 |
| config `enemy.defense=null` / 有限值 | 15 / 12 包 |
| `enemyDef` finite / missing | 45,615 / 3,500 |
| `defReduction` finite / missing | 48,829 / 286 |
| `penRatioMultiplier` / `effectiveDef` finite | 各 46,022 |

`enemyDef` 缺测 3,500 行中 3,324 行来自 config defense=null 的 15 包；脚本只读 config defense 做包级统计，**不把 config 值或 effectiveDef 反推值回填逐行**。684 行因元素身份不可用而不进入抗性及其余逐击乘区，不跨包、不按下标凑齐。

## 3. 可闭合乘区的逐击残差

| 指标 | evaluated n | exact | 浮点容差 | 严格容差外 | p95 abs | max abs |
|---|---:|---:|---:|---:|---:|---:|
| `defense.penRatioMultiplier` | 46,022 | 29,272 | 15,150 | 1,600 | 1.11e-16 | 4.984e-5 |
| `defense.multiplierFromEffectiveDef` | 46,022 | 183 | 13 | 45,826 | 6.260e-8 | 7.180e-8 |
| `damageBonus.multiplier` | 48,431 | 26,766 | 6,380 | 15,285 | 2.000e-7 | 5.000e-5 |
| `crit.multiplier`（仅 `crit=Yes`） | 30,803 | 15,564 | 6,215 | 9,024 | 3.000e-7 | 2.000e-6 |
| `anomalyProficiency.multiplier` | 2,196 | 737 | 133 | 1,326 | 6.000e-7 | 7.000e-7 |
| `anomalyLevel.at60` | 2,196 | **2,196** | 0 | **0** | **0** | **0** |

严格容差外不自动等于公式错误：上述非零残差均落在输入百分比或日志倍率的小数位量化量级，最大也未出现旧假零版本的数量级异常。本批保留这些残差，不归零、不改容差，也不把“量级一致”写成全部逐位相等。60 级异常等级倍率则为 2,196/2,196 逐位一致。

代表逐击最大残差样本：

| 指标 | run / seq | 观测 | 预测 | 残差 |
|---|---|---:|---:|---:|
| penRatio | `run_1796627524323_xegykwg` / 297 | 0.81404984 | 0.814 | +4.984e-5 |
| defMultiplier | `run_1796652828841_cgm8yo7` / 2465 | 0.5412065 | 0.5412064281963913 | +7.180e-8 |
| damageBonus | `run_1796568268346_dr7hczf` / 307 | 1.80985 | 1.8098 | +5.000e-5 |
| crit | `run_1796580044239_nwgbadi` / 157 | 4.096002 | 4.096 | +2.000e-6 |
| anomalyProficiency | `run_1796599040866_3nxsc38` / 129 | 5.1757493 | 5.175750000000001 | −7.000e-7 |

暴击只对普通直伤 `crit=Yes` 求值：字段完备的 `crit!=Yes` 非适用行 15,082 行与 critMultiplier 缺测 2,546 行合计排除 17,628 行，另有未连接 684 行，总未求值 18,312 行。字段完整性先于适用性计数，因此 2,546 行中混有 `crit!=Yes`，不能解读为 `crit=Yes` 缺测；所有非适用行均未强行按非暴击倍率 1 拟合。

## 4. 缺输入，真实数据不评估

| 项目 | evaluatedRows | 缺口 |
|---|---:|---|
| `defense.effectiveDef` | 0 / 49,115 | `enemy_def_flat_reduction` finite=0；禁止补 0 |
| `defense.multiplierFromInputs` | 0 / 49,115 | 同上；只保留 `effectiveDef → defMultiplier` 的独立闭合 |
| `resistance.multiplier` | 0 / 48,431 | `res_reduction_pct` finite=0；禁止补 0 或由 resMultiplier 反推 |
| `damageTaken.multiplier` | 0 / 48,431 | `enemy_damage_taken_pct` finite=0；不由倍率 1 反推 0% |
| `stun.multiplier` | 不评估 | 27 包 stunVuln 均缺；观测倍率 17,063 行不能拆基础与动态加成 |
| `fullDamage` | 不评估 | 缺静态标量、完整面板与执行行语义；不做 per-hit evaluator |

因此本批**没有**验证完整防御输入链、完整抗性输入链或完整伤害公式；只验证表中输入完备的恒等式。

## 5. 否决记录：缺失减防/减抗槽不得补 0

早期候选曾把未采集的 `enemyDefFlatReduction=0` / `resReduction=0` 当公式输入。该方案被否决并撤回，旧数字**不得用于证伪引擎**：

- 假零防御 `effectiveDef`：n=42,480，严格容差外 3,943，max=485.13398；`multiplierFromInputs`：n=42,480，严格容差外 42,480，max=0.17915695801480797。
- 假零抗性：n=48,431，严格容差外 1,989，max=0.25。
- 全量字段复核发现两个输入在 49,115 hits 中结构化出现均为 0；最终版本改为上述三项 `evaluatedRows=0`，并用合成非零显式字段测试公式调用，不用真实缺测行充数。

## 6. 结论与边界

A 路径值得做：它以 49,115 行实测闭合了六项可观测恒等式，并在接入任何 evaluator 前识别出额外减防、减抗、易伤采集缺口。结论是**有限乘区诊断完成**，不是生产伤害公式已全量验证，更不是完整 store 放行。

本批未改生产引擎、未改 `calculator-replay/1`、未伪造 enemy 标量/抗性、未改 frozen/timeGolden/timeFillRatchet。独立 per-hit evaluator 留待另一批；若实施，必须单独提交并另发代码 hash。
