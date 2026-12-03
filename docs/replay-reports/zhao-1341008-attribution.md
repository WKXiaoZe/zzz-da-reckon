STATUS: done
<!-- zc-report
{"version":1,"task":"zhao-1341008-attribution","mode":"candidate","status":"promotion_blocked","files":[],"stopGates":[{"id":"production-root-not-proven","state":"blocked","reason":"Attempt5证明的是状态拆段对账口径；真实逐cast蓄力输入缺失，不把固定flatDamageBonus差异反拟合成生产修复","evidence":[".zc/reconcile/zhao-1341008-attribution.json"],"marker":"zhao-1341008-production-root-not-proven"}]}
-->

# 照(1341008) 四场有限 ratio 分层归因

**分类计数：唯一映射错误 0 / 融合候选 0 / 状态通道 14 / 未解释 2。主样本 Attempt5 observed：6 finite 全部归状态通道（约11.02簇2、其他4），7/7 raw整招窗完整；未修改生产实现。**

## 证据边界与预测先行

输入为 `docs/replay-reports/single-hit-1341.md:42-101`、四份正式 JSON 与对应 raw。只把 Attempt5 observed 用于主结论；B31/B33/B34 unproven 仅诊断。1341010 近1未用于证明1341008。预测在读取生产实现前写入，判据未随实测改写：

1. **moveId/执行行唯一映射**：若绑错行，raw倍率与result行不一致且存在唯一正确候选；实测16组均为同一 `Basic Attack: Final Verdict` / `AttackNormal|Normal` / 1341008 / `direct-2-1341008`，该根因被证伪。
2. **融合/派生hit**：若跨move融合，窗口应出现其他skill_id；实测所有整窗仅1341008。尾段 `added_damage` 是同move派生分量，但分层主因是状态拆段，不另贴跨move融合标签。
3. **同态crit/dmgBonus/def/res状态**：若状态键拆入不同倍率段，子集 `damage/Σhit_split` 与整招 `result.perDamage` 不可直接比；14个完整窗组证实。
4. **raw窗口漏击（父代理追加）**：以 `attack_tags/skill_id/result_seq/time_s/hit_split` 重组，不用小rowCalls猜缺击。Attempt5/B31/B33全窗完整；B34有一窗仅0.52 split，触及的2组保留未解释。
5. **attack_tag/ability折叠（父代理追加）**：若不同raw身份折成一个execution，应见多ability/tag；16组均只有一个ability/tag，不支持该根因。
6. **未解释**：只在上述通道不能闭环时保留，并列已查通道；不得直接除11、反拟合蓄力或以B场补主样本。

## 机器验收总览

| 场景 | provenance | 1341008组数 finite/OPEN | 完整六段窗 | finite分类 |
|---|---|---:|---:|---|
| Attempt5 | observed | 6 / 3 | 7/7 | 状态通道6 |
| B31 | unproven | 4 / 3 | 7/7 | 状态通道4 |
| B33 | unproven | 0 / 6 | 6/6 | 无finite，不分类 |
| B34 | unproven | 6 / 2 | 5/6 | 状态通道4 / 未解释2 |
| 合计 | 分场不混配装 | 16 / 14 | 25/26 | 状态通道14 / 未解释2 |

- 16/16均独立执行 `enginePerRowCall / (Σdamage/Σhit_split)`，与正式ratio最大误差 **0**；raw匹配逐组 `n/damage/hit_split` 全部等于正式JSON，realPerRowCall最大误差 **0**。
- 公开引擎探针逐组输出 execution、catalog move、base/result row、panel与formula；16/16重探ratio与正式before最大差 **0**。完整诊断连跑两次，ratio/raw定位/execution/result逐字段比较 **idempotent=true**。
- 下表raw fullMV为逐行 `damage_mv_pct/hit_split` 的范围；执行/catalog/result均为 **140.1%**。所有finite均 `stunned=false`、`effective_def=952.8`、raw `def_multiplier=0.4545455` 对引擎显示0.455、`res=1.15`、`taken=1`、`final=1`；critMultiplier暴击组为3.024，非暴击组为null。修正后的探针16/16状态检查通过。
- 完整逐行值、互补段所属正式组、执行/result formula、panelBefore/After与checkedChannels见机器证据 `.zc/reconcile/zhao-1341008-attribution.json`。

## 16个finite逐组对账

| 场景/正式组 | ratio复算/簇 | raw行定位 result_seq@time_s（+added_damage） | raw fullMV范围 | 执行行 / result行 / 倍率 | crit/dmg/critMult；窗口与分类 |
|---|---|---|---|---|---|
| attempt5/observed $.groups[2] | 1.462931834 / other-finite | 4290@58.676<br>4291@58.817<br>4299@59.082 (+40043.4609)<br>4779@136.028<br>4780@136.18<br>4785@136.439<br>4789@136.762<br>5030@173.844<br>5033@174.105 | 140.0714–140.1250 | exec 1341008 / result direct-2-1341008<br>MV 140.1% / 140.1%; perDamage=155762.16001050788<br>flat=42066.013875 | crit=true, dmg=2.13, critMult=3.024<br>W3,W6,W7; 互补added尾=2<br>**状态通道** |
| attempt5/observed $.groups[3] | 0.652173339 / other-finite | 3997@20.895<br>3998@21.036<br>4000@21.302 (+40043.4609) | 140.0714–140.1250 | exec 1341008 / result direct-2-1341008<br>MV 140.1% / 140.1%; perDamage=146986.8270521694<br>flat=42066.013875 | crit=true, dmg=2.01, critMult=3.024<br>W1; 互补added尾=0<br>**状态通道** |
| attempt5/observed $.groups[4] | 0.922686079 / other-finite | 4286@58.271<br>4287@58.427<br>4294@58.941<br>4787@136.638<br>4792@136.902 (+40043.4609)<br>5028@173.446<br>5029@173.599<br>5031@173.982<br>5035@174.163 (+30704.8848) | 140.0833–140.1250 | exec 1341008 / result direct-2-1341008<br>MV 140.1% / 140.1%; perDamage=51508.65079712562<br>flat=42066.013875 | crit=false, dmg=2.13, critMult=—<br>W3,W6,W7; 互补added尾=1<br>**状态通道** |
| attempt5/observed $.groups[5] | 1.169208439 / other-finite | 4665@116.319<br>4670@117.116 (+14148.6895) | 140.1000–140.1000 | exec 1341008 / result direct-2-1341008<br>MV 140.1% / 140.1%; perDamage=151374.4935313387<br>flat=42066.013875 | crit=true, dmg=2.07, critMult=3.024<br>W5; 互补added尾=0<br>**状态通道** |
| attempt5/observed $.groups[7] | 11.017836292 / about-11.02 | 4666@116.475<br>4667@116.725<br>4668@116.85<br>4669@116.991 | 140.0714–140.1250 | exec 1341008 / result direct-2-1341008<br>MV 140.1% / 140.1%; perDamage=50057.70288734745<br>flat=42066.013875 | crit=false, dmg=2.07, critMult=—<br>W5; 互补added尾=1<br>**状态通道** |
| attempt5/observed $.groups[8] | 11.021939904 / about-11.02 | 3989@20.489<br>3992@20.645<br>3999@21.161 | 140.0833–140.1111 | exec 1341008 / result direct-2-1341008<br>MV 140.1% / 140.1%; perDamage=48606.754977569246<br>flat=42066.013875 | crit=false, dmg=2.01, critMult=—<br>W1; 互补added尾=1<br>**状态通道** |
| b31/unproven $.groups[1] | 0.901696061 / other-finite | 430@59.15<br>432@59.321<br>435@59.554<br>437@59.694<br>439@59.833<br>441@59.973 (+40043.4609)<br>938@128.589<br>940@128.746<br>944@129.276<br>946@129.401 (+40043.4609) | 140.0714–140.1250 | exec 1341008 / result direct-2-1341008<br>MV 140.1% / 140.1%; perDamage=155762.16001050788<br>flat=42066.013875 | crit=true, dmg=2.13, critMult=3.024<br>W3,W6; 互补added尾=0<br>**状态通道** |
| b31/unproven $.groups[2] | 0.783426016 / other-finite | 530@72.258<br>537@72.946<br>538@73.071 (+40043.4609)<br>671@90.67<br>681@91.359<br>684@91.485 (+40043.4609)<br>942@128.996<br>943@129.151 | 140.0714–140.1250 | exec 1341008 / result direct-2-1341008<br>MV 140.1% / 140.1%; perDamage=51508.65079712562<br>flat=42066.013875 | crit=false, dmg=2.13, critMult=—<br>W4,W5,W6; 互补added尾=1<br>**状态通道** |
| b31/unproven $.groups[3] | 0.590431845 / other-finite | 142@20.952<br>147@21.373<br>153@21.764 (+40043.4609) | 140.0714–140.1000 | exec 1341008 / result direct-2-1341008<br>MV 140.1% / 140.1%; perDamage=48606.754977569246<br>flat=42066.013875 | crit=false, dmg=2.01, critMult=—<br>W1; 互补added尾=0<br>**状态通道** |
| b31/unproven $.groups[6] | 11.024611193 / about-11.02 | 144@21.124<br>149@21.498<br>151@21.639 | 140.0833–140.1250 | exec 1341008 / result direct-2-1341008<br>MV 140.1% / 140.1%; perDamage=146986.8270521694<br>flat=42066.013875 | crit=true, dmg=2.01, critMult=3.024<br>W1; 互补added尾=1<br>**状态通道** |
| b34/unproven $.groups[1] | 1.045727521 / other-finite | 5859@57.353<br>5860@57.603<br>5864@57.868<br>5866@58.009 (+40043.4609)<br>6072@87.151<br>6077@87.698 | 140.0714–140.1250 | exec 1341008 / result direct-2-1341008<br>MV 140.1% / 140.1%; perDamage=155762.16001050788<br>flat=42066.013875 | crit=true, dmg=2.13, critMult=3.024<br>W3,W4(split=0.52); 互补added尾=0<br>**未解释** |
| b34/unproven $.groups[2] | 0.594211470 / other-finite | 6338@126.936<br>6339@127.108<br>6345@127.748 (+38302.4375) | 140.0833–140.1000 | exec 1341008 / result direct-2-1341008<br>MV 140.1% / 140.1%; perDamage=126511.05014937965<br>flat=42066.013875 | crit=true, dmg=1.73, critMult=3.024<br>W5; 互补added尾=0<br>**状态通道** |
| b34/unproven $.groups[4] | 0.506986243 / other-finite | 5587@21.948<br>5595@22.198 (+40043.4609) | 140.1000–140.1250 | exec 1341008 / result direct-2-1341008<br>MV 140.1% / 140.1%; perDamage=48606.754977569246<br>flat=42066.013875 | crit=false, dmg=2.01, critMult=—<br>W1; 互补added尾=0<br>**状态通道** |
| b34/unproven $.groups[5] | 11.024012029 / about-11.02 | 5576@21.386<br>5578@21.557<br>5584@21.807<br>5591@22.073 | 140.0714–140.1111 | exec 1341008 / result direct-2-1341008<br>MV 140.1% / 140.1%; perDamage=146986.8270521694<br>flat=42066.013875 | crit=true, dmg=2.01, critMult=3.024<br>W1; 互补added尾=1<br>**状态通道** |
| b34/unproven $.groups[6] | 11.017893219 / about-11.02 | 5858@57.181<br>5861@57.743<br>6073@87.323<br>6076@87.573 | 140.0714–140.1250 | exec 1341008 / result direct-2-1341008<br>MV 140.1% / 140.1%; perDamage=51508.65079712562<br>flat=42066.013875 | crit=false, dmg=2.13, critMult=—<br>W3,W4(split=0.52); 互补added尾=1<br>**未解释** |
| b34/unproven $.groups[7] | 11.021470401 / about-11.02 | 6342@127.342<br>6343@127.483<br>6344@127.623 | 140.0714–140.1250 | exec 1341008 / result direct-2-1341008<br>MV 140.1% / 140.1%; perDamage=41835.664731937715<br>flat=42066.013875 | crit=false, dmg=1.73, critMult=—<br>W5; 互补added尾=1<br>**状态通道** |

## Attempt5 observed 主结论

- 7次 Final Verdict 均按六段 `[0.10,0.12,0.14,0.16,0.18,0.30]` 重组，Σhit_split=1；六个finite触及的窗口没有raw整窗缺击。
- `$.groups[7]`（11.017836）只有前段4666/4667/4668/4669；同一次施放的0.10段4665与0.30尾段4670在crit=true的 `$.groups[5]`，尾段 `added_damage=14148.6895`。
- `$.groups[8]`（11.021940）只有3989/3992/3999；互补0.14/0.16段3997/3998及0.30尾段4000在crit=true的 `$.groups[3]`，尾段 `added_damage=40043.4609`。
- 因此约11.02不是“统一少算11倍”或phantom critMult簇，而是整招result除以**仅前段子集**的归一化均值。其余Attempt5四组也由同窗crit互补段与不同尾段组成解释分层；不把任何组宣称为≈1闭合。

## B34未解释与生产处置

- B34 window4 只有 `6072@87.151 / 6073@87.323 / 6076@87.573 / 6077@87.698`，split合计 **0.52**，缺0.18/0.30尾段。`$.groups[1]` 与 `$.groups[6]` 触及该窗；中断、漏记、尾段归属无法由公开池/raw证明，故归 **未解释**。已查：moveId/execution/result、跨move融合、同move added_damage、attack_tags/ability折叠、crit/dmgBonus/def/res、stun/taken/final及互补正式组。B34仍是unproven，只作诊断。
- 所有公开execution均为1341008、140.1%、`flatDamageBonus=42066.013875`；Attempt5 raw尾段added_damage实测为 `14148.6895 / 30704.8848 / 40043.4609`。这是独立的逐cast蓄力/固定附伤输入差异。正式桥明确 `automatic-resource-loop-is-not-real-cast-axis`，没有真实逐cast蓄力时长或执行输入，不能据此判断应改哪个生产口径。
- **未改 `src/mechanics/agents/zhao.ts` 或其他生产模块**：严重分层的主因已由状态拆段解释，但生产修复点未证实；不写死raw差额、不直接除11、不按ratio反拟合。没有修复后的before/after；只有诊断before与重探一致。
- 14个OPEN沿用原报告缺口，不手算补ratio。B33零finite，不以完整窗旁证晋升结论。

## 验证命令与实测尾部

```bash
node scripts/diagnose-zhao-1341008-attribution.mjs
# 连跑两次：finite=16，cluster=6+10，maxRatioRecomputeError=0，maxEngineReprobeDelta=0，idempotent=true
# Test Files  1 passed (1)
# Tests  1 passed | 1 skipped (2)

npm run test:scope -- src/scripts/__tests__/zhao1341008Attribution.test.ts src/mechanics/__tests__/zhao.test.ts
# Test Files  2 passed (2)
# Tests  12 passed | 1 skipped (13)
# Duration  3.05s

npx vue-tsc -b
# exit=2；本任务脚本/声明/测试 0 error；其他6个error TS如下，不修、不因此blocked
```

- `src/composables/__tests__/banyueB35Residuals.probe.test.ts`：TS18046、TS7006。
- `src/scripts/__tests__/fourAgentFidelity.test.ts`：TS2353。
- `src/scripts/__tests__/fourAgentHitPrediction.test.ts`：TS2322 ×3。

## 未做项

- 未改 single-hit-reconcile、direct-row、coverage、其他角色或1341生产模块；未做生产before/after修复。
- 未跑全量、未commit/push；未把B31/B33/B34 unproven或1341010近1当作1341008生产正确性证据。
- B34 0.52窗及真实逐cast蓄力输入仍开放；需要带明确cast/蓄力证据的新样本，不能靠当前ratio猜。
