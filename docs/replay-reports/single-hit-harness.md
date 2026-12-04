# 逐 moveId 同状态单发对账 harness

## 命令

```bash
node scripts/single-hit-reconcile.mjs --battle "2026-12-03/Battle 38" --agents 1541 --moves 1541014,1541017,1541018 --check
node scripts/single-hit-reconcile.mjs --battle "2026-12-03/Battle 38" --agents 1541 --moves 1541014,1541017,1541018 --check-open
node scripts/single-hit-reconcile.mjs --battle "<日期/场次>" --agents <逗号ID> --top 3
node scripts/single-hit-reconcile.mjs --pack <含pack或三文件目录> --agents <逗号ID> --moves <逗号moveId>
```

默认同时写 `.zc/reconcile/<输入>.single-hit.json` 与 `.md`；`--json` / `--markdown` 可改路径。`COMBAT_SAVE_DIR` 覆盖战斗日志根目录。`--pack` 仍需要可定位的原始 `combat-log.json`，否则明确失败，不从 pack 总伤反推。

当 `replay.meta` 自有 `sourceFiles` 时，loader 只从该数组选择 basename 恰为 `combat-log.json` 的唯一项，不回退到“最像文件”或旧候选：相对路径按 packDir 解析，外部绝对路径原样支持。文件存在后先对原始字节核 SHA-256，再解析 JSON；`rawSource` 与 CLI 的 `SOURCE_FILES_SHA256` 同时保留 expected/actual、bytes 和 sourceFilesIndex。缺路径、多个候选、文件不存在、SHA 不符或 schema/JSON 格式不支持分别以 `sourceFiles-missing-path/sourceFiles-ambiguous/sourceFiles-missing-file/sourceFiles-sha256-mismatch/sourceFiles-format-unsupported` 拒绝。只有 sourceFiles 字段本身不存在时才走旧 pack/祖先/config/replay.input.log 查找；SHA 通过不放宽 `nullPolicy.rejectOnModeled`、identity 或其它 strict 门。

### 诊断桥：B3 柏妮思 1171017 live-panel ATK 反事实

仅对 2026-11-30/Battle 3 原始 aligned 的两个非失衡状态组（无需 enemy 反事实）读取同组 raw hits.atk；全部命中行必须存在且只有唯一 ATK，缺行或异值以 missing-seam:live-atk:* 拒绝，并给出 extractFixture→damagePoolContextWithPanels.damagePanels[slot=1].atk seam。满足同态后只克隆诊断 panel，把克隆 atk 设为 raw live ATK，再经公开 damagePoolContextWithPanels→buildDamagePoolRows 重算；不得写死差额、直接乘 ratio 或命名未知 buff。

命中组保留 liveAtkCounterfactual：base/live 并列记录 panel/contextPanel/poolFormula ATK、perDamage、ratio 与 raw rows/missingRows/uniqueValues，provenance 明示 attacker_stat_sources/other_modifiers=null、无独立第三 aligned 样本、not-production。formula 的 ATK 是两位小数显示，精确输入以 panel/contextPanel 为准。该反事实不修改 1171 生产、实际生产面板、coverage 或其它角色/状态组；近 1 仅是 live-panel 诊断结果，不升级为机制定律。

## 口径

- 实侧按 `damage_owner_id + skill_id(moveId)` 与暴击、失衡、有效防御/防御乘区、增伤、承伤、抗性、最终乘区分组。公式固定为：`n=命中行数`；`rowCalls=Σhit_split`；`实战每rowCall=Σdamage/Σhit_split`；`引擎每rowCall=引擎同态直伤值`；`ratio=引擎每rowCall/实战每rowCall`。不把 hit 或 casts 行当 rowCall；`rowCalls=1.000005` 这类值不得称为 n 加权 ratio，ratio 也不是按 n 加权。
- owner 优先读实测 `damage_owner_id`；缺失时只接受 raw attacker 与 `build.member/teamOrder.member` 的大小写归一化精确唯一映射，组上标 `identityBasis=observed:attacker-member`。enemy、未知名、重复/冲突别名不归角色，skill_id 前缀只作交叉校验。JSON/Markdown 的 `identityGate` 报候选数、owner-null、解析数与拒绝原因；零候选时报 `legacy-owner-null`，点名所需映射。全角色工人在映射修复前不得重复按名字排查此 seam；当前统一实现外不得另建角色联想表。
- 仅直接伤害：非正伤、`hit_split=0/null`、null 状态、anomaly/abloom、特殊未建模乘区与 `derived-move-fusions.json` 中未审融合候选均列入拒绝表，不混入。
- 未显式 `--moves` 时，按每角色同 moveId 的实战正伤合计自动取前三；`--top N` 改条数。
- 虚侧走 `setupHarness/store → useResourceCalc`，再用其公开 `damagePoolContextWithPanels` 与同一 `buildDamagePoolRows` 重算。引擎 `perDamage` 直接作每 rowCall，不拿 `count` 当实战次数。
- build 的七列位置技能等级按日志 `buildFields.skills` 解码；存档基础等级进入倍率缩放，C3/C5 仍由引擎另加。只缩放 damage 行，不重造资源/失衡轴。

## 同态边界

- 当前可闭合非失衡组：通过面板反事实把暴击率置 0/100、非轴易伤贡献置 0，并将通用增伤差量写回面板后重跑引擎。防御/抗性/暴伤必须和日志同态，否则 `systematic-open`。
- 非轴 `stun=true` 组把目标 moveId 的全部执行单位放入临时轴内分配，得到行级 `stunOverride=1`；原上下文聚合 `stunCoverage` 不改。日志 `stun_multiplier` 是最终有效倍率，写入 Boss 基数前按面板同一公式扣除 `min(stunDmgMultiplierBonus+stunDmgMultiplierBonusAlways, cap>0?cap:∞)/100`，防止最终倍率被面板二次叠加；换算基数与观测倍率都保留 derived/observed 标签。找不到正执行单位时仍为精确 `missing-seam`，不拿聚合覆盖率冒充。
- 逐组 `effective_def/def_multiplier/res_multiplier` 不同态时，在克隆的公开敌人上下文校准 `enemy.defense` 与该行元素的 `enemy.damageResistances`：防御用当前引擎行有效防御及面板固定穿透校准斜率，抗性保留原面板/执行级减抗，仅平移敌人基数。随后必须再经 `damagePoolContextWithPanels → buildDamagePoolRows` 重算并逐字段核对，禁止直接后乘池行或手写伤害结果。`def_multiplier` 由引擎从注入后的有效防御重新计算，不另贴数值。JSON/Markdown 的 `enemyCounterfactual` 同时保留 raw、原基数、注入基数和重算后 engine 状态；原 store 不改。
- 状态拆段判读只消费 `.zc/reconcile/added-damage-segments.json` 中 `check.ok=true` 且分类为 `state-split-incomparable` 的逐组证据。命中组写 `comparable=false`、`ratio=null`，原有限比值仅保留为 `diagnosticRatio`，退出普通 finite 与 `--check` 闭合集合；`openEvidence.kind=state-split-incomparable`。`segmentEvidence` 必须回指机检 JSON/正式组，保留前段 raw 行、同窗口另一状态互补行与 `0.30 added` 尾段的 `rawIndex/resultSeq@time_s`、真实 `officialGroupPath`，并写明 `real=Σdamage/Σhit_split` 与 `engine=result.perDamage` 的 strict-subset 归一基准差异。不得全局封 added：`no-added/added-but-comparable/insufficient-evidence` 不晋升，缺机检证据时保持原判读。
- 真轴内/轴外逐实例拆分、`dmg_taken/final_multiplier` 特殊态、缺 raw 字段或退化到无法校准的防御/抗性均不猜，保持精确 `missing-seam`。逐实例 stun 与 enemy 反事实已传入也不代表其它字段自动同态，剩余 mismatch 连同 `openEvidence` 全部保留。
- 所有 derived/modeled/unproven 标签随 JSON 保留。引擎行来自自动循环，不宣称真实 cast 轴已重放；队总≈1 不替代逐组 ratio。

`--check` 是 B38 普罗米娅三招真实回归：每个指定 moveId 至少一个非失衡未暴击闭合组，且每个闭合组 ratio 在 `0.9989±0.002`。其它场次使用该 flag 也沿用这一专门期望。

`--check-open` 是独立 OPEN 证据门，只检查所有非 ok 组，不调用上述 ratio 阈值。每组必须有 `openEvidence.kind/missing/reason/rawColumns/rawEvidence`；kind 限 `missing-seam/state-mismatch/missing-field/engine-gap/state-split-incomparable`。每条 raw 证据含 `scope/columns/nonempty/total`，raw 无字段也写 `0/N`；engine-gap 另验 `real.n` 与 `engine.rowCount/resultCount`；状态拆段另验 `comparable=false`、有限 `diagnosticRatio`、归一说明、前段定位，以及每窗口另一状态互补行和 0.30 added 尾段。旧 `gap` 仅兼容展示，机器门不读取。Markdown 同步展示 kind、missing、reason 和逐列 `nonempty/total`。缺字段、坏 kind、模糊原因、缺 raw 列或计数均 exit 1。

便携验证：`npm run test:scope -- src/scripts/__tests__/singleHitReconcile.test.ts`（默认不读外部日志；仅 CLI 引擎桥环境变量开启实机用例）。
