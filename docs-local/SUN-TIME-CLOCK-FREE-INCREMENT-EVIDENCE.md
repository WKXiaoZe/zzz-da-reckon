# 自由轴同窗截短增量（FREE-INCREMENT）：主代理独立复验记录

2026-12-11，接续 sun-time 线「下一轮顺序」第 1 步。全部在隔离根完成；正本未改、未提交、未释放任何租约。

## 1. 增量是什么

- 前置 **S0** = `b1bb5d80` + 封存补丁 [SUN-TIME-CLOCK-CANDIDATE.patch](SUN-TIME-CLOCK-CANDIDATE.patch)（SHA-256 `552ea320…9374`）+ [SUN-TIME-CLOCK-FRONTIER.patch](SUN-TIME-CLOCK-FRONTIER.patch)（SHA-256 `64e9ffc9…1979`）。在干净 clone 上重放后，四文件指纹与 `/tmp/zzz-sun-frontier.KNbBGe`、`/tmp/zzz-sun-frontier-chief.fZbZGb` 逐字节一致。
- 增量 **S1** 只动两文件：`src/composables/resourceCalc/solveTeam.ts`、`src/composables/__tests__/sunbringerCinemaContinuity.test.ts`。
- 补丁 [SUN-TIME-CLOCK-FREE-INCREMENT.patch](SUN-TIME-CLOCK-FREE-INCREMENT.patch)，SHA-256 `fc70e545cde1e5e1dd6ccadd97837d2c472eb13d0f1026f8430af433176bdb1b`。在 S0 上 `git apply` 往返后两文件指纹不变。

| 文件 | S0 | S1（补丁后） |
| --- | --- | --- |
| solveTeam.ts | `b2f1d97b31212fff684f463b7a0cc47952ee19e5d80f940f9a3f337e9bc0ea49` | `b00ac2c012ba6c092bdf072f7530532769fd1df49a69363b0b76327ab7c0fd16` |
| sunbringerCinemaContinuity.test.ts | `37f8c42dea7c76a6725503dc728f3f9c4ed0f8009d261e83e902bc4b18609b01` | `9d5952feb77b35276fd61ab0c108eaad8b0e168ab89680a39d96a074cd4539cd` |

## 2. 与工人隔离根的关系（纠正两处旧说法）

- `/tmp/zzz-sun-free.MTB3kX` 的 `stunWindowDelivery.ts`、`cinemaUpliftFrontier.ts` 与 S0 逐字节相同。「371+/48-」里真正属于自由几何的只有 `solveTeam.ts` 与测试两处（相对 S0 各约 38 行）。
- 工人日志的 `baseline-neighbors.log2` 是 **S0**，不是干净 `b1bb5d80`（其中 C1/C2 已是 5 窗 70.217s）。
- `final-frontier.log22` 的「1 passed / 5 skipped」在标准 runner 下不出现：测试文件没有任何 skip 条件，6 条全跑。跳过原因未查明。
- 该根四文件仍挂原工人租约（owner `54874d67-45b2-403e-baf3-f305ab60cdc1`）；本轮只读。

## 3. 规范化（不动逻辑）

1. 工人写的 `@fact … 据：…` 不合 zc 语法（缺种类、用全角冒号），解析器不认。改写为 `@fact engine:time/自由轴同窗截短 口径: … | 据 实测@2026-12-11 | 验 … | 锚 src/composables/resourceCalc/solveTeam.ts#solveTeam | 信 确认`，并在下一行补 `⟳复核 … | 到期 2027-06-30`。用 `scripts/zc.mjs` 同一解析正则实测 parsed=true；`b1bb5d80` 版 `check-guards` 未点名两文件，缺触发器清单不含本条。
2. 测试新增块改为 2 空格缩进与常规空格（工人原文件是 1 空格、`parry:0,k:4` 写法）。
3. 规范化后重跑全部集合，结果与规范化前逐项相同（§4 是规范化后的读数）。

## 4. 独立复验（隔离根 `/tmp/zzz-sun-lead-verify.oRVRe7`，全部 `test:scope`）

| 集合 | S0 | S1 | 判读 |
| --- | --- | --- | --- |
| 相邻七文件 | 10 红 / 36 绿（46） | 10 红 / 43 绿（53） | 10 条失败的用例名与 AssertionError 文本逐条相同，无新增 |
| 自由轴 7 例（负控） | 7 红 / 5 绿 | 12 绿 | 负控成立 |
| cinemaUpliftFrontier | 4 红 / 2 绿 | 3 红 / 3 绿 | 判据②由红转绿；③、⑤a、⑤b 断言文本不变 |
| 房间＋robin | — | 19/19 | |
| 旧四文件 | — | 37/37 | |
| `PROBE_SUN_CINEMA=1` 房间 | — | 12/12 | |

相邻七文件 = sunbringerCinemaContinuity、continuityTruncation、outerContinuity、cinemaUpliftContinuous、stunCountLockInvariant、solveTeamPurity、robinMaimEnergy。

前沿同一命令三态：

| 状态 | 结果 | 失败项 |
| --- | --- | --- |
| 干净 `b1bb5d80` | 3 红 / 3 绿 | ③ argmax C0→C1 = −2.00%；⑤a `19.304523076490543` vs 17.85；⑤b C2 收敛停点 K2 vs K1 |
| S0 | 4 红 / 2 绿 | 同上，③ 变为 −0.82%，另加 ② 逐预设 argmax |
| S1 | 3 红 / 3 绿 | ② 恢复；③、⑤a、⑤b 与 S0 逐字相同 |

⇒ 本增量没有引入新红；剩余 3 条前沿红与 10 条相邻红是候选一／前沿的存量。

## 5. 方案与被否决方案的区别（坑 19 同族）

- 被否决的「两端中点夹逼」= 在真 2-循环的两个吸引子之间替引擎选一个（改伤害 −13.168%）。
- 本增量只在自由轴三账失配时按同一 K 重跑：clip 先直迭代 12 轮，检测到往返或满 12 轮后改用残差异号帧夹逼，总轮次有界（48）。**只有同一轮实际消费自己的 clip（|残差| ≤ `STUN_CLOCK_EPSILON_SEC`）且三账一致、装得下、产条支撑 K 时才采纳**；否则不采纳任何试算帧，原帧仍由前沿 `axisFits` 过滤。容差未放宽，没有冻结低极，没有任选循环成员。

## 6. 残留风险与未做

- **多不动点未排除**：若同 K 的 clip 反馈在夹逼区间内有多个根，落点取决于夹逼路径。本轮未做根个数扫描；进正本前应补一次残差符号变化计数。
- **成本**：失配自由帧最坏 48 轮整轮重跑。实测 7 例由 0.4–0.65s/例升到 1.3–2.6s/例；全库判据② 26.3s → 29.0s，未见塌陷。
- 测试里的 clip 期望值是采纳帧的指纹（`toBeCloseTo` 5 位），不是独立预测；正确性判据是同帧三账一致＋预算＋产条支撑。
- 未跑 full / heavy / curve / `npm run verify`（需用户明确授权）；正式放行待真人复核。
- 未进正本、未提交、未碰 `sun-integration-chief` 车道。

## 7. 复现

```bash
git clone --no-hardlinks /home/kaua/projects/zzz-calculator /tmp/zzz-sun-lead-verify && cd /tmp/zzz-sun-lead-verify
git checkout b1bb5d80ec71fae0b0c1435168d6890a712a1ed4
ln -s /home/kaua/projects/zzz-calculator/node_modules node_modules
git apply /home/kaua/projects/zzz-calculator/docs-local/SUN-TIME-CLOCK-CANDIDATE.patch
git apply /home/kaua/projects/zzz-calculator/docs-local/SUN-TIME-CLOCK-FRONTIER.patch
git apply /home/kaua/projects/zzz-calculator/docs-local/SUN-TIME-CLOCK-FREE-INCREMENT.patch
npm run test:scope -- src/composables/__tests__/sunbringerCinemaContinuity.test.ts src/composables/__tests__/continuityTruncation.test.ts src/composables/__tests__/outerContinuity.test.ts src/composables/__tests__/cinemaUpliftContinuous.test.ts src/composables/__tests__/stunCountLockInvariant.test.ts src/composables/__tests__/solveTeamPurity.test.ts src/mechanics/__tests__/robinMaimEnergy.test.ts
```

日志在 `/tmp/zzz-sun-lead-verify.oRVRe7/*.log`：`base-neighbors`（S0）、`negctl`（负控）、`clean-frontier`、`s0-frontier`、`rt-*`（S1 规范化后）。
