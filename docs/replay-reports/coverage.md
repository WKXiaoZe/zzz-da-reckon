# 其他队伍日志覆盖与下一步

> 本文件由 `scripts/reconcile-coverage.mjs` 生成，请勿手改。默认/`--write` 更新；`--check` 只读并在漂移时 exit 1。
> 快照不写生成时间：相同 inventory、catalog 与正式报告声明必须逐字节复现。
> 版本：3.4.3=22、3.4.4=118、3.4.5=72、3.5.0=73。跨版本不直接比绝对值。

## 输入可用性总览

- 当前 inventory=285 场，catalog=66 名角色；完整整队 build 96 场，其中 aligned=43、unproven=53。
- 134 场有时钟可用于时间归一；missing、invalid 或 wall 不进入 aligned。
- 正式报告取 README 索引链接（coverage 不算，未索引诊断稿不算），当前 10 份、正式点名 19 人；未正式点名 47 人。
- 未正式点名角色：aligned 完整样本 5 人；完整 build 但 unproven 8 人；只有缺整队 build 日志 5 人；无日志 29 人。
- aligned = 完整整队 build + observed alignment + 可用非 wall 时钟；unproven = 完整整队 build 但未同时满足 aligned。完整整队按实际编队人数判定，不写死三人。
- 身份优先取 build.agent_id；startingStats 仅补日志存在性。正式点名只读报告标题、文件名和开篇队伍/主样本声明，正文提及或 .zc 诊断包不晋升为正式报告覆盖。
- **无日志不得写成可完成虚实单发；data/recordings 只有倍率契约，不是实测伤害。** 可选样本也不等于单发/次数/端到端已闭合。

## 优先接续：保留同版优先队伍

以下保留原优先顺序与原计数口径：3.4.5 内完整整队 build + 可用非 wall 时钟；其中 unproven 只能作假设夹具，不当作当局配装已证实。新增日志会重算数量。

| 优先级 | 队伍 | 可用样本 | 建议首场 |
|---|---|---:|---|
| 1 | 挽昼/洛克茜/知更鸟 | 2 | 2026-11-28/Battle 42 |
| 2 | 丽娜/挽昼/洛克茜 | 0 | 2026-11-23/Battle 8 |
| 3 | 橘福福/卢西娅·艾洛温/般岳 | 4 | 2026-11-27/Battle 35 |
| 4 | 叶瞬光/琉音/千夏 | 3 | 2026-11-27/Battle 28 |
| 5 | 仪玄/橘福福/卢西娅·艾洛温 | 3 | 2026-11-27/Battle 32 |
| 备选 | 丽娜/希格莉德/洛克茜 | 3 | 2026-11-28/Battle 34（B5 只有局部实测） |
| 备选 | 薇薇安/普罗米娅/蕾米埃尔 | 3 | 2026-11-27/Battle 29（旧版；不要与 3.5.0 Battle 6 混算） |

下一步按“样本→单发→次数/排轴→端到端”四层接续，不再只跑总伤。

## 全角色样本可用性矩阵

“单发可行性”只回答输入是否允许做同配装虚实对照，不覆盖各正式报告已经写明的四层结论。最佳样本按 aligned → unproven → 局部 build → 仅存在性选择。

| agentId | 名字 | 正式点名 | 日志场数 | aligned完整场数 | unproven完整场数 | 最佳样本 | 单发可行性 | blocked原因 |
|---|---|---|---:|---:|---:|---|---|---|
| 1011 | 安比 | — | 0 | 0 | 0 | — | 不可：无实测日志 | 无 combat-log；data/recordings 只有倍率契约，不是实测伤害 |
| 1021 | 猫又 | — | 0 | 0 | 0 | — | 不可：无实测日志 | 无 combat-log；data/recordings 只有倍率契约，不是实测伤害 |
| 1031 | 妮可 | — | 0 | 0 | 0 | — | 不可：无实测日志 | 无 combat-log；data/recordings 只有倍率契约，不是实测伤害 |
| 1041 | 11号 | — | 0 | 0 | 0 | — | 不可：无实测日志 | 无 combat-log；data/recordings 只有倍率契约，不是实测伤害 |
| 1051 | 伊德海莉 | — | 0 | 0 | 0 | — | 不可：无实测日志 | 无 combat-log；data/recordings 只有倍率契约，不是实测伤害 |
| 1061 | 可琳 | — | 0 | 0 | 0 | — | 不可：无实测日志 | 无 combat-log；data/recordings 只有倍率契约，不是实测伤害 |
| 1071 | 凯撒 | — | 0 | 0 | 0 | — | 不可：无实测日志 | 无 combat-log；data/recordings 只有倍率契约，不是实测伤害 |
| 1081 | 比利 | — | 0 | 0 | 0 | — | 不可：无实测日志 | 无 combat-log；data/recordings 只有倍率契约，不是实测伤害 |
| 1091 | 星见雅 | — | 0 | 0 | 0 | — | 不可：无实测日志 | 无 combat-log；data/recordings 只有倍率契约，不是实测伤害 |
| 1101 | 珂蕾妲 | — | 0 | 0 | 0 | — | 不可：无实测日志 | 无 combat-log；data/recordings 只有倍率契约，不是实测伤害 |
| 1111 | 安东 | — | 0 | 0 | 0 | — | 不可：无实测日志 | 无 combat-log；data/recordings 只有倍率契约，不是实测伤害 |
| 1121 | 本 | — | 0 | 0 | 0 | — | 不可：无实测日志 | 无 combat-log；data/recordings 只有倍率契约，不是实测伤害 |
| 1131 | 苍角 | — | 0 | 0 | 0 | — | 不可：无实测日志 | 无 combat-log；data/recordings 只有倍率契约，不是实测伤害 |
| 1141 | 莱卡恩 | — | 2 | 1 | 0 | 2026-11-25/Battle 19（aligned） | 可选场；不等于已闭合 | — |
| 1151 | 露西 | — | 0 | 0 | 0 | — | 不可：无实测日志 | 无 combat-log；data/recordings 只有倍率契约，不是实测伤害 |
| 1161 | 莱特 | — | 0 | 0 | 0 | — | 不可：无实测日志 | 无 combat-log；data/recordings 只有倍率契约，不是实测伤害 |
| 1171 | 柏妮思 | — | 3 | 0 | 2 | 2026-12-03/Battle 42（unproven） | 仅诊断；不作同配装单发 | 完整 build 但未满足 aligned：build 当局对齐=unspecified |
| 1181 | 格莉丝 | — | 0 | 0 | 0 | — | 不可：无实测日志 | 无 combat-log；data/recordings 只有倍率契约，不是实测伤害 |
| 1191 | 艾莲 | — | 1 | 0 | 0 | 2026-12-01/Battle 11（整队不完整） | 不可：缺完整整队实测 | 整队 build 不完整（1/1；未匹配=Secilia/Roxy） |
| 1201 | 悠真 | — | 0 | 0 | 0 | — | 不可：无实测日志 | 无 combat-log；data/recordings 只有倍率契约，不是实测伤害 |
| 1211 | 丽娜 | [Battle16.md](Battle16.md) | 13 | 5 | 3 | 2026-11-28/Battle 5（aligned） | 可选场；不等于已闭合 | — |
| 1221 | 月城柳 | — | 1 | 1 | 0 | 2026-11-24/Battle 12（aligned） | 可选场；不等于已闭合 | — |
| 1241 | 朱鸢 | — | 0 | 0 | 0 | — | 不可：无实测日志 | 无 combat-log；data/recordings 只有倍率契约，不是实测伤害 |
| 1251 | 青衣 | — | 1 | 0 | 1 | 2026-12-02/Battle 35（unproven） | 仅诊断；不作同配装单发 | 完整 build 但未满足 aligned：build 当局对齐=unavailable |
| 1261 | 简 | — | 2 | 0 | 2 | 2026-12-03/Battle 42（unproven） | 仅诊断；不作同配装单发 | 完整 build 但未满足 aligned：build 当局对齐=unspecified |
| 1271 | 赛斯 | — | 0 | 0 | 0 | — | 不可：无实测日志 | 无 combat-log；data/recordings 只有倍率契约，不是实测伤害 |
| 1281 | 派派 | — | 0 | 0 | 0 | — | 不可：无实测日志 | 无 combat-log；data/recordings 只有倍率契约，不是实测伤害 |
| 1291 | 雨果 | — | 0 | 0 | 0 | — | 不可：无实测日志 | 无 combat-log；data/recordings 只有倍率契约，不是实测伤害 |
| 1301 | 奥菲丝·马格努森&「鬼火」 | — | 0 | 0 | 0 | — | 不可：无实测日志 | 无 combat-log；data/recordings 只有倍率契约，不是实测伤害 |
| 1311 | 耀嘉音 | — | 4 | 0 | 2 | 2026-12-03/Battle 40（unproven） | 仅诊断；不作同配装单发 | 完整 build 但未满足 aligned：build 当局对齐=unspecified |
| 1321 | 伊芙琳 | — | 0 | 0 | 0 | — | 不可：无实测日志 | 无 combat-log；data/recordings 只有倍率契约，不是实测伤害 |
| 1331 | 薇薇安 | [kwy.md](kwy.md)<br>[pvy.md](pvy.md) | 20 | 9 | 6 | 2026-11-30/Battle 6（aligned） | 可选场；不等于已闭合 | — |
| 1341 | 照 | — | 9 | 0 | 9 | 2026-12-02/Battle 34（unproven） | 仅诊断；不作同配装单发 | 完整 build 但未满足 aligned：build 当局对齐=unspecified |
| 1351 | 波可娜 | — | 0 | 0 | 0 | — | 不可：无实测日志 | 无 combat-log；data/recordings 只有倍率契约，不是实测伤害 |
| 1361 | 「扳机」 | — | 2 | 0 | 1 | 2026-12-03/Battle 40（unproven） | 仅诊断；不作同配装单发 | 完整 build 但未满足 aligned：build 当局对齐=unspecified |
| 1371 | 仪玄 | [仪玄-橘福福-卢西娅·艾洛温.md](仪玄-橘福福-卢西娅·艾洛温.md) | 8 | 1 | 3 | 2026-11-27/Battle 32（aligned） | 可选场；不等于已闭合 | — |
| 1381 | 零号·安比 | — | 0 | 0 | 0 | — | 不可：无实测日志 | 无 combat-log；data/recordings 只有倍率契约，不是实测伤害 |
| 1391 | 橘福福 | [仪玄-橘福福-卢西娅·艾洛温.md](仪玄-橘福福-卢西娅·艾洛温.md)<br>[橘福福-卢西娅·艾洛温-般岳.md](橘福福-卢西娅·艾洛温-般岳.md) | 24 | 12 | 7 | 2026-11-29/Attempt 9（aligned） | 可选场；不等于已闭合 | — |
| 1401 | 爱丽丝 | — | 3 | 0 | 3 | 2026-12-01/Battle 15（unproven） | 仅诊断；不作同配装单发 | 完整 build 但未满足 aligned：build 当局对齐=unspecified |
| 1411 | 柚叶 | [fyd.md](fyd.md)<br>[kwy.md](kwy.md)<br>[pvy.md](pvy.md)<br>[yuzuha-sweetness.md](yuzuha-sweetness.md) | 24 | 5 | 14 | 2026-11-28/Battle 1（aligned） | 可选场；不等于已闭合 | — |
| 1421 | 潘引壶 | — | 0 | 0 | 0 | — | 不可：无实测日志 | 无 combat-log；data/recordings 只有倍率契约，不是实测伤害 |
| 1431 | 叶瞬光 | [yeshuguang-liuyin-qianxia.md](yeshuguang-liuyin-qianxia.md) | 19 | 1 | 14 | 2026-11-27/Battle 28（aligned） | 可选场；不等于已闭合 | — |
| 1441 | 真斗 | — | 0 | 0 | 0 | — | 不可：无实测日志 | 无 combat-log；data/recordings 只有倍率契约，不是实测伤害 |
| 1451 | 卢西娅·艾洛温 | [仪玄-橘福福-卢西娅·艾洛温.md](仪玄-橘福福-卢西娅·艾洛温.md)<br>[橘福福-卢西娅·艾洛温-般岳.md](橘福福-卢西娅·艾洛温-般岳.md) | 37 | 17 | 12 | 2026-11-30/Battle 5（aligned） | 可选场；不等于已闭合 | — |
| 1461 | 「席德」 | — | 0 | 0 | 0 | — | 不可：无实测日志 | 无 combat-log；data/recordings 只有倍率契约，不是实测伤害 |
| 1471 | 般岳 | [橘福福-卢西娅·艾洛温-般岳.md](橘福福-卢西娅·艾洛温-般岳.md) | 30 | 16 | 10 | 2026-11-30/Battle 5（aligned） | 可选场；不等于已闭合 | — |
| 1481 | 琉音 | [yeshuguang-liuyin-qianxia.md](yeshuguang-liuyin-qianxia.md) | 33 | 4 | 19 | 2026-11-30/Attempt 1（aligned） | 可选场；不等于已闭合 | — |
| 1491 | 千夏 | [yeshuguang-liuyin-qianxia.md](yeshuguang-liuyin-qianxia.md) | 11 | 1 | 6 | 2026-11-27/Battle 28（aligned） | 可选场；不等于已闭合 | — |
| 1501 | 爱芮 | — | 1 | 0 | 0 | 2026-11-30/Battle 8（整队不完整） | 不可：缺完整整队实测 | 整队 build 不完整（1/1；未匹配=Sunna/Nangong Yu） |
| 1511 | 南宫羽 | — | 9 | 0 | 3 | 2026-12-01/Battle 15（unproven） | 仅诊断；不作同配装单发 | 完整 build 但未满足 aligned：build 当局对齐=unspecified |
| 1521 | 希希芙 | — | 1 | 0 | 0 | 2026-11-30/Battle 10（整队不完整） | 不可：缺完整整队实测 | 整队 build 不完整（1/1；未匹配=Secilia/Dialyn） |
| 1531 | 星徽·比利 | — | 0 | 0 | 0 | — | 不可：无实测日志 | 无 combat-log；data/recordings 只有倍率契约，不是实测伤害 |
| 1541 | 普罗米娅 | [pvy.md](pvy.md) | 8 | 3 | 5 | 2026-11-30/Battle 6（aligned） | 可选场；不等于已闭合 | — |
| 1551 | 佩洛伊斯 | — | 2 | 0 | 0 | 2026-11-24/Battle 13（整队不完整） | 不可：缺完整整队实测 | 只有 startingStats 存在性；缺完整整队 build |
| 1561 | 维琳娜 | [feiweidan.md](feiweidan.md) | 11 | 6 | 2 | 2026-11-28/Battle 43（aligned） | 可选场；不等于已闭合 | — |
| 1571 | 诺姆·霍洛维尔 | — | 3 | 1 | 0 | 2026-11-27/Battle 30（aligned） | 可选场；不等于已闭合 | — |
| 1581 | 蕾米埃尔 | [feiweidan.md](feiweidan.md)<br>[fyd.md](fyd.md) | 36 | 15 | 12 | 2026-11-30/Battle 6（aligned） | 可选场；不等于已闭合 | — |
| 1591 | 希格莉德 | — | 4 | 3 | 1 | 2026-11-28/Battle 5（aligned） | 可选场；不等于已闭合 | — |
| 1601 | 挽昼 | [挽昼-洛克茜-知更鸟.md](挽昼-洛克茜-知更鸟.md) | 28 | 2 | 0 | 2026-11-28/Battle 42（aligned） | 可选场；不等于已闭合 | — |
| 1611 | 克拉蕾 | [Battle16.md](Battle16.md) | 2 | 1 | 1 | 2026-11-25/Battle 16（aligned） | 可选场；不等于已闭合 | — |
| 1621 | 洛克茜 | [Battle16.md](Battle16.md)<br>[挽昼-洛克茜-知更鸟.md](挽昼-洛克茜-知更鸟.md) | 34 | 7 | 3 | 2026-11-30/Battle 5（aligned） | 可选场；不等于已闭合 | — |
| 1631 | 赛维里安 | — | 7 | 1 | 2 | 2026-11-27/Battle 30（aligned） | 可选场；不等于已闭合 | — |
| 1641 | 菲欧妮 | [feiweidan.md](feiweidan.md)<br>[fyd.md](fyd.md) | 22 | 9 | 9 | 2026-11-28/Battle 43（aligned） | 可选场；不等于已闭合 | — |
| 1651 | 卡芙卡 | [kwy.md](kwy.md) | 19 | 6 | 3 | 2026-11-27/Battle 36（aligned） | 可选场；不等于已闭合 | — |
| 1661 | 知更鸟 | [挽昼-洛克茜-知更鸟.md](挽昼-洛克茜-知更鸟.md) | 25 | 2 | 0 | 2026-11-28/Battle 42（aligned） | 可选场；不等于已闭合 | — |
| 1671 | 塞西莉亚 | — | 7 | 0 | 0 | 2026-11-30/Battle 10（整队不完整） | 不可：缺完整整队实测 | 只有 startingStats 存在性；缺完整整队 build |

## 接续边界

- 有 build 三表不等于整队完整；整队完整也不等于配装属于当局。unproven/unavailable 只能作假设夹具或诊断。
- 旧场保留作同版结构证据；不同版本、敌人、打桩/增益条件不横比绝对值。异常/紊乱队还需 owner、异常身份与剩余时间等专项证据。
- 正式报告状态与逐场结论以报告自身及 README 索引为准；本矩阵只负责输入可用性和覆盖防漂移。
