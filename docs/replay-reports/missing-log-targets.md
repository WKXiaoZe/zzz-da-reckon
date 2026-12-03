# 29名无日志角色：引擎单发期望值预制

> **仅虚侧标准假设，不是实测闭合。** 所有 actual=null、reconcileStatus=missing-real-log；BASELINE_ENEMY、推荐配装、单人队、Lv12、180秒时间窗均为 assumed/standard。不得进入正式19人或 aligned 统计。

- 引擎：setupHarness/store→useResourceCalc→damagePoolRows（公开引擎管线）
- 期望值字段：damagePoolRows[].perDamage；没有手写伤害公式。
- 覆盖：29 人；引擎成功 27；BLOCKED 2；期望招 29。
- 缺口分层：27 名 ready 角色在当前预制招式上只有实战日志数据缺口（不代表其全部招式已建模）；1071/1121 则是“当前三个直伤候选均无引擎 direct row”的执行行/映射缺口叠加无日志数据缺口，即使补日志也需先解决 direct-row=0。此结论不扩大为“整个角色完全未建模”，最终由direct-row三分类工具判定是应产未产、本无独立direct还是moveId映射错。

| agentId | 状态 | moveId → 引擎期望值 | actual | blocked/候选缺口 |
|---|---|---|---|---|
| 1011 | ready | 1011001 → 1463.60<br>1011011 → 103763.14 | null | — |
| 1021 | ready | 1021012 → 464013.34 | null | 1021001: engine-direct-row-count=0 |
| 1031 | ready | 1031001 → 2175.61 | null | 1031304: engine-direct-row-count=0<br>1031305: engine-direct-row-count=0 |
| 1041 | ready | 1041017 → 378701.43 | null | 1041001: engine-direct-row-count=0 |
| 1051 | ready | 1051016 → 627391.17 | null | 1051001: engine-direct-row-count=0 |
| 1061 | ready | 1061018 → 396049.16 | null | 1061001: engine-direct-row-count=0 |
| 1071 | blocked | — | null | 没有可审直接伤害引擎行：1071001=engine-direct-row-count=0；1071013=engine-direct-row-count=0；1071019=engine-direct-row-count=0<br>1071001: engine-direct-row-count=0<br>1071013: engine-direct-row-count=0<br>1071019: engine-direct-row-count=0 |
| 1081 | ready | 1081019 → 302548.94 | null | 1081002: engine-direct-row-count=0 |
| 1091 | ready | 1091018 → 310372.40 | null | 1091001: engine-direct-row-count=0 |
| 1101 | ready | 1101401 → 112365.18 | null | 1101001: engine-direct-row-count=0<br>1101402: engine-direct-row-count=0 |
| 1111 | ready | 1111017 → 209236.98 | null | 1111001: engine-direct-row-count=0 |
| 1121 | blocked | — | null | 没有可审直接伤害引擎行：1121001=engine-direct-row-count=0；1121008=engine-direct-row-count=0；1121015=engine-direct-row-count=0<br>1121001: engine-direct-row-count=0<br>1121008: engine-direct-row-count=0<br>1121015: engine-direct-row-count=0 |
| 1131 | ready | 1131019 → 139987.13 | null | 1131001: engine-direct-row-count=0 |
| 1151 | ready | 1151012 → 29154.59 | null | 1151001: engine-direct-row-count=0<br>1151017: engine-direct-row-count=0 |
| 1161 | ready | 1161019 → 139346.68 | null | 1161001: engine-direct-row-count=0 |
| 1181 | ready | 1181010 → 132485.26 | null | 1181001: engine-direct-row-count=0 |
| 1201 | ready | 1201014 → 545707.54 | null | 1201001: engine-direct-row-count=0 |
| 1241 | ready | 1241023 → 332869.21 | null | 1241001: engine-direct-row-count=0 |
| 1271 | ready | 1271008 → 27034.62 | null | 1271001: engine-direct-row-count=0<br>1271014: engine-direct-row-count=0 |
| 1281 | ready | 1281014 → 78025.61 | null | 1281001: engine-direct-row-count=0 |
| 1291 | ready | 1291009 → 4423.34 | null | 1291001: engine-direct-row-count=0<br>1291018: non-stun-state-not-established |
| 1301 | ready | 1301015 → 211232.66<br>1301016 → 140821.78 | null | 1301001: engine-direct-row-count=0 |
| 1321 | ready | 1321016 → 500832.74 | null | 1321001: engine-direct-row-count=0 |
| 1351 | ready | 1351012 → 111943.53 | null | 1351001: engine-direct-row-count=0 |
| 1381 | ready | 1381015 → 535510.21 | null | 1381001: engine-direct-row-count=0 |
| 1421 | ready | 1421006 → 21975.86 | null | 1421001: engine-direct-row-count=0<br>1421013: engine-direct-row-count=0 |
| 1441 | ready | 1441019 → 388159.57 | null | 1441001: engine-direct-row-count=0 |
| 1461 | ready | 1461015 → 574855.92 | null | 1461001: engine-direct-row-count=0 |
| 1531 | ready | 1531016 → 531440.64 | null | 1531001: engine-direct-row-count=0 |

## 声明假设

- 敌人：BASELINE_ENEMY（assumed/standard，observed=false）。
- 面板与配装：推荐配装 + productionBasicWeights（assumed/standard，observed=false）。
- 队伍：目标角色单独在 slot0，C0、potential6，其余槽为空（assumed/standard，observed=false）。
- 技能等级：catalog 默认 Lv12（assumed/standard，observed=false）。
- 时间窗：BASELINE_ENEMY.battleTime=180 秒，非轴、noAxisVulnShare=0；暴击按引擎面板期望（assumed/standard，observed=false）。
- 只接受唯一直伤行；轴行、非唯一行、非正有限值与失衡窗未排除者一律 blocked，不拿 DoT/异常 tick 补位。
