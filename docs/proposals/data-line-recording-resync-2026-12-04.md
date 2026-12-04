# 数据/行为变更的提交，缺少「复算 + 同步测试/快照」这一步

2026-12-04 数据线溯源发现同一病根的两次实例：

- `26280aeb`：1311011 从 nanoka raw `ether_purify=8796` 经既有映射补入 `actionTime=0.88`，数值来源成立；但同提交没有触达测试复算执行行，也没同步 record packet。
- `1c881a62`：1671 行为由持有上限 5→6、EX2 两入口 sum→max，依据 Battle9/10 日志成立；同提交更新了生产测试，却没有同步 `data/recordings/1671.json` 的口径、预期值和测试标题。

这不是无据数值，也不是让用户重新裁决游戏语义。修复目标是让证据包、执行行为与测试再次同源。

## 1. 先读哪几个文件
- `/home/kaua/projects/zzz-calculator/data/recordings/1311.json`（packet/hashes；旧 packet 只少 1311011.actionTime）
- `/home/kaua/projects/zzz-calculator/src/mechanics/__tests__/yaojiayin.test.ts`（末尾生产结算段）
- `/home/kaua/projects/zzz-calculator/scripts/lib/nanoka-move-rows.mjs#actionTime`
- `/home/kaua/projects/zzz-calculator/data/recordings/1671.json`（resource_cycle / spend_bonus / ex2_count_source）
- `/home/kaua/projects/zzz-calculator/src/mechanics/agents/secilia.ts` 与 `src/mechanics/__tests__/secilia.test.ts` 62–195、319–350 行
- `/home/kaua/projects/zzz-calculator/scripts/record-agent.mjs`、`scripts/lib/recording.mjs`
- 提交证据：`git show 26280aeb`、`git show 1c881a62`。

## 2. 硬约束与三步修法
先 `zc status` 并 claim；这两份 record 与 yaojiayin 测试已有过并行 WIP，未落定前不得抢。1311、1671 分两批提交，不混改。

### 1311：承认有来源的 0.88 秒，并补计算复算
1. `node scripts/record-agent.mjs packet 1311 > /tmp/1311-packet.json`。用结构化对拍确认旧 packet 与新 packet 除 `hashes.moves` 外只有 `/moves/0/categories/2/moves/1/actionTime`：无 → 0.88；若出现其他 diff，停止并重新归因。
2. 保留 1311 decisions/mechanics/driftLog，只用上一步完整 packet 替换旧 packet，并在 driftLog 追加：26280aeb 从 raw ether_purify=8796 补入 1311011.actionTime=0.88，本次已复算执行行；不得只手改 hash。
3. 在 `yaojiayin.test.ts` 生产结算段新增「闪反 raw 秽盾动作时间进入执行行」：`setupHarness` 组 1311 且 `dodgeCounterCount:1`，从 `useResourceCalc` 的 1311 `resourceResult.executions` 取 `moveId=1311011`，断言 count>0、actionTime=0.88、totalTime=0.88×count；不能只读 JSON 断言字段存在。

### 1671：把行为变更后的真实口径写回契约
1. `resource_cycle`：formula/cap/assumptions 的持有上限 5 全部改为 **6（derived，MaxNote 未直接观测）**；正例改绑现行测试 `顺序账：2次EX2后终结簇独立开窗；机会与双池都守恒`，预期改为 3 窗、每窗 20s、spendBonusCount=18、resourceHeldEnd=6/staged=17；负控仍绑原负控标题，但预期改为持有 6、窗口 20s、附伤 6、期末 4；边界标题不变。
2. `spend_bonus`：formula 的 max(持有,4) 改成持有上限 6；正例同样改绑上述「顺序账」并写 18，不再保留 4/10 的旧预期；负控与边界按现行测试真实值改写。`ex2_count_source`：formula 由 `floor(resourceTotal/5)+floor(stun)` 改为 `byResource=floor(resourceTotal/6)`、生产 `max(byResource,byStun)`、`sum` 仅作完全不重叠上界；正例改绑 `同次资源满+失衡不重复：生产取max保守档，sum仅保留为不重叠上界`，预期生产 2、上界 4；负控/边界沿用现行标题与预期。
3. 三条机制的 assumptions 明确“不是 MaxNote 直接观测，>6 硬上限仍未关闭”；不得把 6 伪写成用户确认或原文直给。同步核对 `spec/consumer` 仍指活实现，不重写其他无关机制。

### 长期机器判据
不要另造“文件必须同提交出现”的形式门槛；应让 `verify:recording` 对触达 agent 强制用最新 packet 过 `check complete`，并要求数值/行为 diff 带一条生产路径复算测试。后续可在 scoped CI 按 agentId 自动选择这些检查，但不能用“碰过 record 文件”代替语义复核。

## 3. 验收命令（逐条含期望）
1. `node scripts/record-agent.mjs check 1311 complete`：退出 0，77 原文条目 PASS。
2. `npm run test:scope -- src/mechanics/__tests__/yaojiayin.test.ts`：退出 0，新增闪反执行行测试通过且既有测试零删改。
3. `node scripts/record-agent.mjs check 1671 complete`：退出 0，不再出现 resource_cycle/spend_bonus/ex2_count_source 测试引用失效。
4. `npm run test:scope -- src/mechanics/__tests__/secilia.test.ts src/mechanics/__tests__/seciliaPipeline.test.ts`：退出 0，至少现行 28 项通过。
5. `npm run verify:recording`：1311/1671 两项 FAIL 消失；其他并行 FAIL 如实记录，不扩大修复。
6. 两批均跑 `npx vue-tsc -b`，本线新增类型错为 0；只按显式路径提交，记录 hash。

## 4. 报告必须包含
每批报告写 packet diff 条数与路径、具体契约字段改前/改后、生产复算测试标题和实测通过数、verify:recording 前后 FAIL 数、类型检查本线增量、提交 hash。若 WIP 仍占用则报 blocked 和租约，不得强改；不需要用户游戏语义输入。
