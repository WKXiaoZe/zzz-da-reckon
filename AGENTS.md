# AGENTS.md

本仓规定计算器口径、导航和放行门。分工与权限依当次授权及全局协议；游戏语义未定请用户裁决。先确认授权的 WSL 工作树，再 `node scripts/zc.mjs status` 与 `node scripts/zc.mjs brief "任务一句话"`；只读查证用 `--read-only`，先读出处再决定是否 claim。

## 0. 任务分级：先认档，再按档读文档

| 档 | 适用 | 必读 | 可跳过 |
|---|---|---|---|
| `fast` | 改 UI / 文案 / 单条测试 / 单文件小修 | 本文件 §1 + 目标文件头注释；**改 UI/样式 → `docs/UI_THEME_GUIDE.md` 必读**（令牌与双主题口径不在代码里） | 其余 docs |
| `full` | 录角色 / 补机制 / 改引擎 / 排查 buff 没生效 | 本文件 §1 + [架构决策树 §4](docs/ARCHITECTURE.md#4-任务--文件决策树) + 对应管线文档 | `docs/mechanism-reference.md` 纯参考 |
| `loop` | 跨多文件重构 / 批量迁移 / 数据管道改动 | `full` 全部 + §4 长任务账本 | — |

| 何时 | 读哪个 |
|---|---|
| 拿到任务先查「改哪」 | [架构决策树 §4](docs/ARCHITECTURE.md#4-任务--文件决策树)，只读命中那一行 |
| 实现中卡住 / 数值不对 / 报错 | [ENGINE_PIPELINE_GUIDE](docs/ENGINE_PIPELINE_GUIDE.md) §4 坑表，按症状查对应条 |
| 命座提升率异常 / 写测试 / 录拐力 | [AGENT_RECORDING_SOP](docs/AGENT_RECORDING_SOP.md) §3.5 根因表 / §5 模板 / §6 |
| 录新角色前做模式匹配 | [MECHANIC_PATTERNS](docs/MECHANIC_PATTERNS.md) §2，只读命中的 1 个维度（D1–D9） |
| 中文术语→字段不确定 | [GAME_TERM_TO_CODE_FIELD](docs/GAME_TERM_TO_CODE_FIELD.md) 对应章节 |
| **用户说「base 更新 vN 了，你录入一下」/ 取某角色最新数据与机制** | [DATA_FETCHING](docs/DATA_FETCHING.md)「★ base（gachabase）= 录角色最常用的入口」——**base = gachabase 网站**（不是基线，也不是 beta），要的是**最新构建的数据与机制**（diff 页只是人类视觉友好的辅助）；改录前先 `scripts/snapshot-agent.mjs` 冻结旧版 |
| **碰时间/账本/物化行/超时判定/留白** | [ENGINE_PIPELINE_GUIDE](docs/ENGINE_PIPELINE_GUIDE.md) §4 开头**「时间系统三本账」表** + 坑 19 **「否决记录」** |
| **要断言「X 的专武/归属/属性是 Y」** | [ENTITY_CARDS](docs/ENTITY_CARDS.md) + 先跑 `node scripts/resolve.mjs` 查证（规则 15） |

### 录入角色 / 补机制：先过证据闸

**开工先读 [录入 SOP §0.5](docs/AGENT_RECORDING_SOP.md#05-录入流程证据--机制契约--实现--验证入口动作) 与 [§6.10 完成清单](docs/AGENT_RECORDING_SOP.md#610-录入完成清单交付前自检用户按此核对)**。§0.5 是唯一顺序：固定中文原文与来源，契约 `plan` 通过才实现；过 `complete` 仍要运行生效测试和完成页面自检。已有契约先查来源漂移。

- **档案**：在 [MECHANICS_IMPLEMENTATION.md](docs/MECHANICS_IMPLEMENTATION.md) 按角色名或 agentId 找段落，读已确认口径与未建模项；无状态行表示未核对。新角色没有档案段时，以 raw 原文、契约与 spec notes 为准。
- **交付同步**：更新档案段状态行、`public/static/character-{mechanics,constellations}.json` 的实现状态与 `codePaths`；历史补录完成后按 SOP 处理豁免。正式放行见本文件 §3.1。

仅改引擎、排查或改 UI，不走角色录入契约。

### 要不要开外部闭环：按表判，不许凭感觉

fast 用 claim →触达验证 → done；loop 或跨轮且有完成判据时用 goal + §4，达标才 complete。排查数值/机制先把预测值和判据写入 Next，再与实测对账；不符回炉，不改预测凑数。跨会话逐步 done，正式终验留真人；保持 autoStart/writeGate关闭。

## 1. 硬性规则

1. 默认只跑触达测试：改前后用 `npm run test:scope -- <测试文件…>`。动计算路径/时间账/数值数据/角色模块/护栏脚本先跑 `node scripts/test-ring.mjs advise`；执行边界见 §3.1。
2. **数值唯一事实源 = `public/static/catalog.json`**：改数值走 `scripts/` 导入/爬取脚本重跑，不要手改 JSON 本体。
3. **执行行匹配一律用 `moveId`**，不按 name/note（`enrichExecutionPlan` 会从倍率表回填覆盖它们）。
4. **自定义 TS 模块角色**（`src/mechanics/agents/*.ts` 注册过）的 spec 字段是死数据：adjustable 滑块/attributeConversions 必须在模块里实现，spec 只作记录（`validate:specs` 强制：attributeConversions 必须可证明被消费——模块显式调用 `applySpecAttributeConversions` 或条目 note 标注「实现位置：」）。
5. 每个录入机制 = spec 字段 + 生效测试；跑收益分析页·命座提升率，逐级查橙色「⚠无变化」。allAgentsSweep 的 C6>C0 不替代页面逐级检查（cinemaUplift）。
6. 跨角色/队伍级机制走 applyTeamConfig 的 build/converge/postRound，不向 useResourceCalc 新增角色判定；面板覆盖率直接读 AgentPanelInput.settings。身份判定按 AST 三形态（agentId / .id 四位数 / teammateBuffId）去重行，report-agent-identity 分类，降基线同步 RATCHET_BURNDOWN.frozen。
7. spec 文件名必须是 `<agentId>.json`，不用拼音 slug。
8. 代码是知识单源：改动同步 README §6 对应手册/决策树；手册只收协议、口径、证据。坑按症状/根因/判据/否决记录，编年进 git log 或本地账。时效结论挂「⟳复核: <到点判什么> | 到期 <YYYY-MM-DD>」，zc drift 到期重核。
9. **完成必须声明 verifier + coverage**：回复里写明由哪个命令/测试证明生效（verifier）、影响范围（哪些角色/页面/文件）。没有测试覆盖的改动先补测试。
10. check失败先读断言写根因再修。timeGolden / timeFillRatchet 快照只量差异：量 delta → 按队/量归因 → 确认有意才重生成，在提交说明列 delta 与原因；不为快照退回正确逻辑。
11. **跨文件常量只从单一来源引用**：能量/喧响/倍率/异常等共享数值必须引用 `core/`、类型定义或 `statMeta` 的常量，禁止在模块/页面里复制字面量。跨角色回能只改 `calcCrossAgentEnergy`（单一事实源）。
12. 最小实现：依次判必要性、仓内复用、现有平台/依赖、一行解、最小可用；不削正确性或验证。有意舍弃真实角落就地记「debt: 天花板, 升级路径」，登记 DEBT_REGISTRY 的 since/due，还清销号。
13. 不碰他人 WIP：claim 冲突就退，写后查 diff，不 checkout/reset 他人编辑。verifier通过的完成单元及时保存，当次要求不提交就不提交；只 add/commit 自有显式路径（禁裸 commit、批量 add），前查 status 后查 show --stat。未明确授权不 push，禁止 force push。个人报告放 docs-local/，租约/工作账不入库。
14. 生成物紧凑、行尾 LF：validate:data 校验 catalog 顶层键，minify:static处理紧凑格式；Python 改文本保留行尾。JSON 同对象重复键删后出现的一项，不用 JSON.parse 重写整份。
15. **跨实体断言必须查证，派生数值必须问引擎**：凡要写「X 的专武/归属/属性/数值是 Y」（音擎↔角色、套装↔效果、id↔名字），先跑 `node scripts/resolve.mjs <类型> <名|id>`（`docs/ENTITY_CARDS.md` §0），输出引用一律用 `名字(id)` 绑定格式；歧义或未命中时工具 exit 1，**绝不凭名字联想静默选最像的**。面板/暴击预算等**派生数值以引擎探针为权威**（`PROBE_AGENT=<id> npm run probe:panel`），禁止手工汇总 catalog JSON。
16. 口径钉活代码：①先查生产调用点，零调用即死口径；②实现旁 @fact 主体带限定词，含据/验/可解析锚，语法查 zc lang，漂移查 zc drift；③放弃方案在引擎指南 §4 对应坑留一句否决记录 + 实测数字。
17. 选长期，不以规模否决：①不重问长短期；②换尺与改代码分批，frozen 对齐实测并在 history 标注口径纠正；③不保错误数字；④无依赖的必做项顺次做；⑤风险写会错/不可逆/待裁决，改动大切批验证；⑥先分业务选择、纯身份定义、待核查，分别报表达式、去重行、批次，find/filter 的身份比较仍是业务选择。真修复下调 frozen；真退步改代码，扫描面塌陷修 detector，后两者都不动 frozen。

## 2. 常见任务入口

**决策树单源在 [ARCHITECTURE.md §4](docs/ARCHITECTURE.md#4-任务--文件决策树)**（任务 → 先读 → 再改；`zc brief` 查任务，`zc ctx` 按文件反查）。按下列关键词定位：

|任务 |先读 |计算口径 |
|---|---|---|
| **改抽卡价值 / 抽卡成本** | `src/data/filmEconomy.ts`：只用期望值，CINEMA_GOLD_FILM / WEAPON_GOLD_FILM =期望抽数 ×160，页面不抄常量 | `src/composables/pullPlanner.ts`：PURCHASE_LADDER / tierCost 按档差分；computeCardValuesVcg / cardValuePer10kFilm 的分子是完整 applyTeamConfig 后的队伍 calc.teamTotalDamage 经 scoreForDamageRatio，分母是最优轨迹实际增量投入。桥接 `src/composables/pullPlannerEngine.ts`；不引入随机模拟、常量价或归档统计价值图。 |
| 时间账本物化行 / 超时判定 / 留白 | [引擎指南 §4](docs/ENGINE_PIPELINE_GUIDE.md)「时间系统三本账」与坑19 否决记录 | 分清预算、账本、物化行，再查架构 §4「改合轴率/时间预算抵扣/超时判定」定位实现。 |

队伍有空槽查架构 §4「压缩数组取值」：槽位号 ≠ 下标，用派发 cfg、find(slot)、panelAt，手组队验证。

## 3. 验收命令

新测试用 `src/test/harness.ts`（setupHarness/mockStaticFetch/setTeam），不复制 fetch stub。UI 改动先 build，再用 `scripts/ui-check.mjs` 按目标页签点通；脚本头有参数与无 root依赖补法。零 JS 错误、无重叠/溢出/未格式化数值（≥7 位小数、NaN/Infinity）才通过。

实战归档只作 RunArchivePage 单条部署对照；不作低估/高估、真实性基线或录入拦截判据（架构 §4「实战归档对拍」）。

### 3.1 日常按需测试与四环

日常 scope；本地 core/fast/full/curve、heavy、optIn 和含全量的 verify **只在用户明确要求时跑**。阅读档不是测试授权，advise只给建议，curve 子集不替代 full。环清单以 `scripts/test-ring.mjs` 和 `scripts/lib/curve-test-manifest.json` 为准；类型检查用增量 vue-tsc -b。历史成本见[实测方法与快照 §15.4](docs/mcp-dev-process-speed.md)，当前读数用 `node scripts/test-ring.mjs measured`，缺测不能填0。

**录入正式放行**：按 [SOP §0.5](docs/AGENT_RECORDING_SOP.md#05-录入流程证据--机制契约--实现--验证入口动作) 与 [§6.10](docs/AGENT_RECORDING_SOP.md#610-录入完成清单交付前自检用户按此核对) 完成证据、行为测试和页面自检，同步状态并跑 `npm run docs:status`。正式交付仍须 `npm run verify` 与真人复核；本地跑 `verify`（含 full / curve）前须用户明确授权。缺授权时，报告已通过的触达验证和未过的放行门，停在待验状态；`zc done` 只记实际 verifier 与 coverage，不代表放行。既定 CI 按 [ci.yml](.github/workflows/ci.yml) 运行 `verify` 和独立的生成文档漂移检查，不受本地授权约束。另跑 `npm run verify:recording` 确认无 FAIL。

## 4. 长任务账本（loop 档）

开始/恢复先看 `.claude/OPEN-ITEMS.md` 与 zc status；短任务不写。只留活条目（未决/待做/裁决不做），做完删除；候选须写前提假设 + 可观察失败，才可开工。机器状态不手抄，过程进提交说明。修改前备份带日期的 .bak，只局部 edit/追加，禁止整文件读回覆盖；保留 LOST 标记。

## 5. 多工人协作（把活派给别的会话时，派活方与接活方都读这段）

全局定派工与权限；本仓 brief 写明绝对路径、禁碰文件/不变语义、定向命令/期望、报告内容。文件不相交或串行；先 claim，不 force。交可复现 verifier 输出、coverage 与未做项；不能证明就报 blocked，不放宽断言。指定报告与最终回复均带 STATUS: done|blocked。

并行候选：candidate_ready ≠ production_ready，未过停止门记 promotion_blocked。候选源码标 @zc-candidate，报告 files只列候选源码，只与测试/候选互引，不接生产。zc-report 的 stopGates 必有 evidence 文件 + marker，缺失或损坏不放行。用 `node scripts/zc.mjs done --mode candidate --verifier <命令> --coverage <范围>`，核对 journal 的实际证据和租约。支持停止门的版本应在 verifier 前后核 mode、报告 SHA、ownedPaths/逐文件 SHA；文件漂移零 done/零 release，HEAD-only变化记录供归因。先核对当前 zc 实现；缺机器门时只报局部验证，不把普通 done 当成晋升证明。收工只 release 自己车道。

## 6. 子代理模型路由

以当前会话工具 schema、可用路由与调度权限为准；实际模型查子会话运行记录，不从静态模型名、继承假设或历史深度推断。

## 开发环境与工具链（Windows ↔ WSL）

禁止 terminate/shutdown 整个 WSL，进程只按已核实 PID处理。Windows ShunCode/UNC 写入、桥接或回退读[本地通道：Windows ShunCode 与 WSL](docs/mcp-local-subagent-channel.md#windows-shuncode-与-wsl)；原生 WSL 无需该桥。
