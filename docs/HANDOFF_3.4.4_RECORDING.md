# 交接：3.4.4 录入（1601/1661/1331/1391/1651）

> 状态：截至 2026-11-16 22:20。**所有改动都在工作区，未提交任何 git commit**（工作区有并行会话的 WIP，见 §5）。

## 1. 本轮做了什么（按角色）

| 角色 | 数据 | 机制 | 状态 |
|---|---|---|---|
| 挽昼 1601 | catalog 57 处数值下调 + 新增 1601209「普通攻击：掷盾」+ gachabase 残痕列 | 烬痕 40%、影画2 +30%/22%、影画6 80%、影画4 60s CD | 已录 |
| 知更鸟 1661 | 数值零变化 | 星耀值 160、激昂咏叹 20%、名称定稿 | 已录 |
| 薇薇安 1331 | 强特链换版（删 1331024、加 1331021/1331022） | 异放 35%、紊乱 +25%、全队增伤 8%×3、掌控 10/层 | 已录；续段已接入局内滑块（潜能激发开启时才生效） |
| 橘福福 1391 | 无数值变化 | 潜能改逐级递增、**删**失衡易伤 +25% | 已录 |
| 卡芙卡 1651 | 新建（20 招 + level60 + 基准段 1651003） | 见 §2 | 已录（首刀~五刀） |

旧版冻结：1601v3 / 1661v3 旁挂副本（src/mechanics/agents/beta/、src/specs/agents/）。

## 2. 卡芙卡（1651）明细

- **数据**：scripts/import-nanoka-beta-agent.mjs 1651 --version 3.4.4+20539349；gachabase 同构建；时间线节点 3.4-1；限定 S；专武推荐；无专武快照加 1651。
- **已建模**：核心被动精通 +84；初始回能→掌控（0.12/10，上限 140）；即兴宣奏（强特 +15，上限 120）→失序回响；影画1 全队紊乱 +25 与掣电无视 10% 抗性；影画2 精通 +40/增伤 +25%；影画4 每次失衡一次掣电（紊乱均伤 ×50%）；影画6 攻击 +200、防御无视**平均 35%**、强特耗能减半**按退还能量入账**；紊乱暴击 35%（新乘区）；紊乱失衡易伤 50%（新乘区）；掣电（局内次数输入）。
- **新引擎通道**（都在 core，通用，不认角色）：
  - PanelValues.disorderCritDmg / disorderStunVuln（core/damage.ts 紊乱结算区 + core/anomalyPool/helpers.ts#applyDisorderStunVuln 单一来源，分解行独立显示）
  - EXTRA_ANOMALY_ROW_ORDER.kafkaThunder（异常附加行块 70）—— ⚠ 名字带角色名，若要通用化可改 thunderClap
  - ExtraAnomalyRowsInput.stunCount（可选）
  - ACTION_COUNT_BOUNDS.thunderTriggerCount（[0,99]，角色专属计数框，mode autoIfNonNegative→空）
  - DamagePoolRow.type 加 '掣电'；图表配色（TeamDamage3DChart / ImpactChart）
- **影画6 两条按用户口径处理**：防御无视「每发强特 +15%/最多 60%」→ 一轮 6 发**平均 35%**；耗能减半 → **退还能量**（10 点/发 × min(6×终结技, 强特)）走 bonusEnergy（用户：「模拟计算可以认为大招给了回能」）。
- **未建模**：感电延长 13s、极性紊乱附伤（平A时序）、掣电多目标弹射 3 次、狩猎序曲「最多 6 次强特」轮次封顶。

## 3. 待用户拍板

1. **1331 强特链已定**。每轮 60/80/100/120 能量可调，默认 60（2026-11-24 用户改）；2026-11-25 起整场能量按「花得最多」分配（余量 < 20），档位只作形状偏好。堇花悼亡后依序接坠袭→翩旋→坠袭。
2. 1651 的 EX 能量预算是否要**真正进求解**（现按「大招给回能」入账，能更准但要改 resolveExSpecialCount 的分支）。

## 4. 验证（2026-11-16 22:27 实测，全绿）

- `npm run check` **EXIT=0**：check-guards 34 / check-tokens 15 / validate:data 380 / validate:specs 572 / **660 文件 5613 例通过**（18 跳过）。
- `npm run verify:recording`：**198 项通过**（9 份契约，含 1651）。
- `npm run build` 通过；`docs:status` 65 agents；`allAgentsSweep` 65 角色 326 例通过。
- 基线已重生成并**逐条归因**：timeGolden（1651 c6 ex 42→47，源自影画6 耗能减半退 60 能量）、timeFillRatchet、cinema-classification（65x6=390 行，测试改为按角色数动态推导）、multiplier-record、moduleAnomalyEventRecords（1331 爆炸事件下线）。

## 5. ⚠ 工作区 / 并行会话

- 当前 git status 有 ~90 文件改动，其中**非本任务的**：docs/ARCHITECTURE.md、docs/FEATURES_GUIDE.md、public/static/agent-profiles.json、src/composables/agentProfile.ts、src/views/AgentProfilePage.vue、src/composables/pullPlannerEngine.ts、scripts/check-tokens.mjs（VAR_TOTAL_BASELINE 1283→1284）、src/test/agentProfilesGen.ts、src/components/charts/TeamDamage3DChart.vue（六维图那批）。
- **提交时必须按路径挑**，禁止 git add -A。本任务文件清单见 §6 末尾。
- 并行会话还在改 catalog 时会污染 timeGolden/散点测量 —— 跑全量前后各记 git rev-parse HEAD。

## 6. 下一步（接手第一件事）

1. 等工作区静下来：cd /home/kaua/projects/zzz-calculator && npm run check（应为 0）
2. 若红在 cinemaClassify/timeGolden：先确认 delta 来源（1651 c6 退能 / 命座分类），必要时 TIME_GOLDEN_UPDATE=1 / CINEMA_CLASSIFY_UPDATE=1 并写归因
3. 提交：按路径 add（见下），commit message 建议 feat(1651)+feat(3.4.4)

**本任务触碰的文件（按主题）**：
- 数据：public/static/catalog.json、public/static/beta-agents.json、data/raw/{gachabase,nanoka_missing}/{1601,1651,1661,1331,1391}*、data/raw/nanoka_missing/noun_3.4.4.json、data/raw/nanoka_missing/list.json
- 契约：data/recordings/{1011,1021,1031,1331,1391,1581,1631,1641,1651}.json、scripts/lib/recording.mjs
- 模块：src/mechanics/agents/{kafka,sunbringer,robin,vivian,specPanelBuffs}.ts、src/mechanics/index.ts、src/mechanics/typesRows.ts、src/mechanics/__tests__/{kafka,sunbringer*,vivian,potentialSwitch,remielle,jane,alice}.test.ts
- 引擎：src/core/{damage,buff,panel}.ts、src/core/anomalyPool/helpers.ts、src/core/__tests__/damageMultipliersSingleSource.test.ts
- 类型/存储：src/types/catalog.ts、src/types/resource/config.ts、src/stores/config.ts、src/stores/__tests__/actionCountBounds.test.ts、src/composables/interactionControls.ts、src/composables/resourceCalc/{helpers,damagePoolAnomaly}.ts
- specs：src/specs/agents/{1601,1661,1331,1391,1651}.json（+ 1601v3/1661v3）
- 静态产物：public/static/{character-mechanics,character-constellations,build-recommendations}.json、docs/{MECHANICS_IMPLEMENTATION,implementation-status,cinema-classification,multiplier-record}.md
- 基线：src/composables/__tests__/{timeGolden.baseline,timeFillRatchet.baseline,moduleAnomalyEventRecords.baseline}.json、src/composables/__tests__/{multiplierCoefficients,counterAssist,cinemaClassify,agentMechanicViewCc65}.test.ts、src/data/{versionTimeline.ts,__tests__/{basicSegment,buildRecWengine}.test.ts}
- 测试数据夹具：src/components/{ImpactChart.vue}、src/components/charts/TeamDamage3DChart.vue（仅掣电配色两行）
