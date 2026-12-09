import type { AgentMechanicModule } from '@/mechanics/types'
import { pickThirdNamedBasicSegment, fusedRowValue, findMoveById, getRowValue } from '@/data/moveTableQueries'
export { pickThirdNamedBasicSegment, fusedRowValue, findMoveById, getRowValue }
import { GASH_PER_LAYER, GASH_MAX_STACKS } from '@/mechanics/gashMaim'
import { expandClaretAxisAction } from './claret/axis'
import { applyClaretPanel } from './claret/panel'
import { buildClaretCharConfig } from './claret/config'
import { buildClaretResourceResult, buildClaretResourceSections } from './claret/resource'
import { buildClaretExecutions, patchClaretExecutions } from './claret/executions'
import { applyClaretTeamConfig, claretNextRoundFeedback } from './claret/feedback'
import { settings } from './claret/settings'
import {
  BLOOD_BURIAL_MOVE_ID, BURIAL_INTERRUPTED_SECONDS, BURIAL_SECONDS,
  CLARET_AGENT_ID, CLARET_MAIM_DAMAGE_RANK, CLEAVE_ENTRY_MOVE_ID,
  CLEAVE_ENTRY_SECONDS, CLEAVE_SLASH_MOVE_ID, MAIM_MOVE_ID,
} from './claret/constants'
import { CLARET_INTERRUPT_BURIAL_BLOCK_ID } from './claret/axis'

/**
 * 克拉蕾（1611）v12 重录（2026-09-03，raw = nanoka 3.2.12+18601660）：
 *
 * 核心被动·苍白血宴（Lv.7）：伤害均为锐化伤害（def 基底，引擎 SHARPEN_DAMAGE_PROFILE 消费，
 * 锐暴伤害 150% 已随 level60.sharpCritDmg 接入）；**部分**锐化伤害命中积累残痕值，
 * 锐暴口径（用户 2026-09-09）：暴击率**封顶 200%**，100% 以上每 1% 是一次额外锐暴判定，
 *   每次锐暴**乘算**（150% → 爆一次 ×2.5、爆两次 ×6.25）——引擎 `core/damage.ts sharpCritMultiplier`；
 * 残痕值满时敌人进入[残痕]（同时最多挂 3 层）；斩金断铁/葬血强袭命中[残痕]敌人消耗 1 层触发[毁伤]。
 * 口径（用户 2026-09-03，**2026-09-12 更正两处**）：残痕每 600 点 = 1 层（1 次毁伤）；每命中积累 = 该招
 * **`gash_buildup`** 表值（%）——旧口径错写成 `anomaly_buildup`（异常积蓄列，两列在平A 段恰好同值、
 * 在闪反/支援/终结段差很多，见 GAME_TERM_TO_CODE_FIELD §11.1），且只算平A+EX 漏掉其余全部招式；
 * 「上限 3 层」是敌人身上**同时存量**上限，不是整局毁伤次数上限；非轴总量路径先扣声明消耗，剩余层全部由葬血强袭自动补足，不再取 min(总层数, 消耗需求)。
 * 积蓄效率 = 1 + 核心 50% + 影画1 20%（状态近似常驻）。
 * 锐能：进场 +60（勘域 180s 一次 → 每局一次）；秘血铸锋（EX）消耗 60 → 每局 1 发。
 *   —— 旧「2 毁伤/局 → 2.5 锐能放不出 EX」问题由 v12 文本解决（用户 2026-09 口径确认）。
 * 核心被动（猩红铭刻/连携/终结/无垢熔锋期间）：暴击率 +30%、残痕积蓄效率 +50%（满覆盖近似）。
 * 核心被动·初始转化：每 1% 初始暴击伤害 → 初始暴击率 +0.35%（读 outOfCombatPanel，
 *   局内暴伤拐不转化；旧「未建模，初始暴伤≈0」判断已修正——锋御词条第三优先就是暴伤）。
 * 额外能力·血裔传承：全队触发[浸染]时克拉蕾回 300 喧响（20s CD）；队友/自身触发[毁伤]时
 *   全队[锋御]进入[残锋]（锐暴伤害 +25%，40s 刷新）——残锋写自身面板。当前数据面锋御（specialty=sharpen）只有克拉蕾
 *   一人 ⇒ 与原文「全队锋御」等价（CC-122 核对）；新增锋御角色时 `claretSmoke.test.ts` 绊线会红，届时改为 spec teamBuff
 *   + 条件 `{ type: 'specialty', values: ['sharpen'] }`（`src/specs/types.ts` 已有该条件类型）。
 * 影画1（淋漓古志）：锐暴命中时残痕积蓄效率 +20%（并入积蓄效率倍率）；毁伤伤害倍率 ×130%（执行行 override）。
 * 影画2（薪火荣冠）：猩红铭刻最大持续 +2s；铭刻/连携/终结/反制支援/支援突击期间无视 18% 电抗（满覆盖近似）。
 * 影画4：锻星第三段（1611007 连续斩击 + 1611029 下砸）/血契共鸣(1611020)/千锤百炼(1611021)
 *   伤害 +20%（patchExecutions dmgBonus）。
 * 影画6：血契共鸣/千锤百炼重击命中不消耗残痕直接触发 1 次单体毁伤（连携+终结次数）。
 */

// 路径敏感的既有守卫登记保留在兼容入口；锚点指向迁出后的真实实现。
/**
 * 猩红铭刻平A基准段：锻星#3（表 id 1611007，531.88%/s、gash 120/s）。
 *
 * @fact agent:1611/平A双基准 口径: 常态平A只能用[血锻四式]（基准=血锻#3 345.21%/s·gash 100/s），[猩红铭刻]下用[锻星]/[伏钺]（基准=锻星#3 531.88%/s·gash 120/s）；两态秒均倍率与残痕积累都不同，引擎单基准段必须按 `claret.inscriptionBasicTimeShare` 加权 | 据 用户@2026-09-11（gachabase 列 gash_buildup 佐证：锻星 120% vs 血锻 100%）·复核@2026-09-25·复核@2026-09-30·复核@2026-12-02·复核@2026-12-09 | 验 src/mechanics/__tests__/claretSmoke.test.ts | 锚 src/mechanics/agents/claret/constants.ts#INSCRIPTION_BENCHMARK_MOVE_ID + src/mechanics/agents/claret/basic.ts#resolveNormalBenchmark + src/mechanics/agents/claret/basic.ts#computeClaretBasicPerSec | 信 确认 | ⟳复核: 两态平A基准或铭刻时间分配变化时，重跑claretSmoke，确认345.21/100与531.88/120双基准按share加权 | 到期 2027-03-31
 */
/**
 * 全局总延长秒：连携 ×2s/次 + **非强化招式不占强化时间**的白送时长。
 *
 * @fact agent:1611/铭刻窗口·停表 口径: 停表覆盖率 100%——铭刻时间**只被吃强化的招式（血锻/锻星/E）消耗**；连携技/终结技**不吃强化**（伤害不随态变化，所以也不消耗强化时间），其动作时长全额等价于延长窗口；连携另按 raw 送 +2s/次 | 据 用户@2026-09-11「连携大招不分强化态，这些招式不掉时间，是因为它没有消耗强化时间进行招式强化」·复核@2026-09-25·复核@2026-09-30·复核@2026-12-02·复核@2026-12-09 | 验 src/mechanics/__tests__/claretSmoke.test.ts | 锚 src/mechanics/agents/claret/ledger.ts#computeInscriptionExtension | 信 确认 | ⟳复核: 强化窗口或连携终结动作变化时，重跑claretSmoke，确认非强化招式不耗窗口且连携另送2s | 到期 2027-03-31
 *
 * 这条与 raw 描述一致（「发动期间，[猩红铭刻]持续时间不再减少」），但**理由更本质**：
 * 不是「停表」这个动作，而是「这些招式本就不申请强化」。两处口径同时成立，停表覆盖率固定 100%；
 * `stopwatchCoverage` 参数保留只为将来出现「吃强化的非平A招式」时能按比例回退。
 */
// @fact agent:1611/琢形送残痕 口径: 送层归属 = **支援突击：血华誓·琢形命中**（原文「重击命中敌人时，直接为目标添加1层[残痕]」）；反制支援本体 1611028 那句没有送层。按用户 2026-11-21 裁决「实战一定接」⇒ 琢形发动次数恒 = 反制支援化解组数 = `counterAssistCount`，故每组 +600 点**且不吃积蓄效率倍率**（送层不是积累），仍受 3 层上限；**不建「化解后不接琢形」分支**；表列 gash_buildup 按融合值 446+134=580/次计入 moveGashTotal 并吃积蓄效率，与每组直接送 600 点（不吃效率）并存不双计 | 据 用户@2026-09-12（「残痕建模一下，他的确是送了」）+ 用户@2026-11-21（「实战一定接，不接的特殊分支不用算」）+ nanoka full/1611.json 琢形条目·复核@2026-09-25·复核@2026-09-30·复核@2026-10-07·复核@2026-12-02·复核@2026-12-09 | 验 src/mechanics/__tests__/claretSmoke.test.ts::反制支援送残痕 | 锚 src/mechanics/agents/claret/ledger.ts#computeClaretSharpResource | 信 确认 | ⟳复核: 琢形送层或反制支援化解变化时，重跑反制支援送残痕，确认每组600不吃效率且与融合580并存不双计 | 到期 2027-03-31
// debt: 残痕总量口径天花板 非轴总量路径仍近似「积累与消耗可及时交错」：自动补足葬血已移除 Ds 次数上限，但未逐事件模拟「同时存量≤3层」的溢出；升级路径 = 引擎提供全局逐事件积累/消耗顺序（含双锋御共享池）后改真队列并核销。

/**
 * 终结技：千锤百炼 发动时回复 10 点锐能。
 *
 * @fact agent:1611/锐能·终结技回复 口径: 终结技「血华誓·千锤百炼」发动时 +10 锐能（与进场 60 同为锐能来源；单次上限不参与总量口径，用户 2026-09 裁决） | 据 用户@2026-09-11·复核@2026-09-25·复核@2026-09-30·复核@2026-10-07·复核@2026-12-02·复核@2026-12-09 | 验 src/mechanics/__tests__/claretSmoke.test.ts | 锚 src/mechanics/agents/claret/constants.ts#SHARPNESS_ULTIMATE_GAIN + src/mechanics/agents/claret/ledger.ts#computeClaretSharpResource | 信 确认 | ⟳复核: 终结技锐能来源变化时，重跑claretSmoke，确认终结技+10且与进场60同源 | 到期 2027-03-31
 *
 * 数据侧核实（2026-09-11）：nanoka 全表 `sp_recovery` / `sp_recovery_growth` 恒 0（含终结技 1611021），
 * 锐能回复只存在于原文描述文本 → 口径锚 = `data/raw/nanoka_missing/full/1611.json`
 * `skill.chain.description[1]`（终结技条目「招式发动时，回复10点锐能」）+ `scripts/audit-nanoka-missing.mjs`。
 * ⚠️ 该条此前**零引用**（只写在文档/注释里），本次接入 `computeClaretSharpResource`。
 */

/**
 * 影画1/影画2 效果分档（★ R55 订正 —— 旧实现把两档**互换**了）。
 *
 * 原文（`data/raw/nanoka_missing/full/1611.json`，本仓 raw 即可自验）：
 *   · `talent.1.desc`（淋漓古志 / C1）=「克拉蕾攻击命中敌人并造成锐暴时，**残痕积蓄效率提升20%**；
 *     克拉蕾触发[毁伤]造成的**伤害倍率提升至原本的130%**。」
 *   · `talent.2.desc`（薪火荣冠 / C2）=「[猩红铭刻]**最大持续时间延长2秒**；克拉蕾处于[猩红铭刻]，
 *     或是在发动[连携技]、[终结技]、[反制支援]、[支援突击]期间，攻击命中时**无视目标18%电属性伤害抗性**。」
 * ⚠ 旧实现是 `>=1` 给「电抗 16%」、`>=2` 给「积蓄 +20% / 毁伤 ×1.3」⇒ **两档完全互换**，
 *   且电抗数值 16 是过期值 ⇒ 后果 = **C1 玩家少拿、C2 玩家多拿**（R54 外部复核发现，刻意未修；
 *   R55 单独立项修复，避免与 R54 的「时序口径」混批致 delta 无法归因 —— 规则 17②）。
 *
 * @fact agent:1611/影画分档 口径: 影画1（淋漓古志）= 锐暴命中残痕积蓄效率 +20% 且 [毁伤] 伤害倍率 → 130%；影画2（薪火荣冠）= 猩红铭刻最大持续 +2s 且 [猩红铭刻]/[连携技]/[终结技]/[反制支援]/[支援突击] 期间攻击命中无视 **18%** 电属性伤害抗性 | 据 nanoka raw talent.1.desc + talent.2.desc@2026-09-20（外部 6 语言 × 4 版本 + gachabase 四方一致复核）·复核@2026-09-25·复核@2026-09-30·复核@2026-10-07·复核@2026-12-02 | 验 src/mechanics/__tests__/claretSmoke.test.ts | 锚 src/mechanics/agents/claret/constants.ts#C2_RES_IGNORE + src/mechanics/agents/claret/constants.ts#GASH_EFF_C1 + src/mechanics/agents/claret/constants.ts#C1_MAIM_MULT + src/mechanics/agents/claret/constants.ts#C2_INSCRIPTION_WINDOW_BONUS_SECONDS + src/mechanics/agents/claret/panel.ts#applyClaretPanel | 信 确认
 * ⟳复核: 若官方改版重排影画顺序或改电抗数值（现 18%），改本组常量并同步 character-constellations.json | 到期 2027-03-31
 */

/**
 * 核心被动·初始转化：每 1% **初始**暴击伤害 → 初始暴击率 +0.35%。
 *
 * @fact agent:1611/初始暴伤转暴击 口径: 每1%初始暴击伤害→初始暴击率+0.35%（读局外面板 critDmg，局内暴伤拐如珂蕾妲潜能不参与转化；初始暴伤按整 1% 计，`floor(源值+1e-9)`，CC-135 §2.18）；锋御模板基础暴伤=50（与其他 61 名角色同模板），初始暴伤 = 基础 50 + 副词条/主词条/驱动盘 | 据 nanoka live3.2原文@2026-09-12（stats.crit_damage=5000→50%；**旧写「锋御模板基础暴伤=0」是错的**——它把 8 月过期快照的 critDmg=0 当成模板口径，已订正 catalog 1611 critDmg 0→50、critRate 19.4→33.8）·复核@2026-09-25·复核@2026-09-30·复核@2026-10-07·复核@2026-12-02·复核@2026-12-09 | 验 src/mechanics/__tests__/claretSmoke.test.ts | 锚 src/mechanics/agents/claret/constants.ts#INITIAL_CRIT_DMG_TO_CRIT_RATE + src/mechanics/agents/claret/panel.ts#applyClaretPanel | 信 确认 | ⟳复核: 初始暴伤转换或局内暴伤拐变化时，重跑claretSmoke，确认floor源值×0.35且只读局外面板 | 到期 2027-03-31
 */




export const claretMechanic: AgentMechanicModule = {
  id: 'agent:claret',
  agentIds: [CLARET_AGENT_ID],
  name: '克拉蕾',
  maimDamageRank: CLARET_MAIM_DAMAGE_RANK,
  characterCountInputs: [
    {
      field: 'claretBurialInterruptCount',
      label: '葬血强袭打断',
      title: '打断[特殊技：血华誓·葬血强袭]的次数：在 2.317s 的三连横斩打到一半时打断——**时间与伤害/失衡/喧响都减半**（2.317s→1.1585s、626.3%→313.15%、失衡 382.5→191.25、喧响 70.098→35.049），但**3 次毁伤照常全部触发**（毁伤挂在命中判定上，不随后半段走）。'
        + '入场「斩金断铁·上挑」（153.6%/0.567s）两种结算都完整打。'
        + '为什么是正收益：葬血强袭 DPS（≈270%/s）明显低于[锻星]平A（531.88%/s），省下的 1.1585s/次还给平A是净赚，且平A时间变多 ⇒ 残痕积累变多（锻星 120%/s > 血锻 100%/s）⇒ 毁伤更多。'
        + '操作难度按一次闪避反击（1.2）计，不需要 boss 先出手。',
    },
  ],
  /**
   * CC-258：本角色引擎交互字段的**专属类型名**——打断葬血强袭在难度轴上是一个独立交互类型
   * （不在通用六类里），按「一次闪避反击」权重 1.2 计，公式 `c*w`（不吃非失衡占比修正：
   * 它不需要 boss 先出手，与快支/嘲讽取消同类，见 `teamCompare#BOSS_ATTACK_INTERACTIONS`）。
   */
  interactionFieldTypes: { claretBurialInterruptCount: 'claretBurialInterrupt' },
  /**
   * 轴编辑器「连段」块（用户口径 2026-10-12：「3个招式需要打包，一个是斩金，用来触发1次毁伤。
   * 一个是葬血，用来触发3次毁伤。一个是取消了后半段的葬血，也能触发3次，但时间更短」）。
   *
   * 三个块都用**招式原名**（用户：「用招式原名，附带的毁伤事件另外表现，因为要判断残痕值够不够，
   * 不是说你这个招式就一定能消耗残痕打出毁伤的」）⇒ 毁伤**不进块的 moves**：
   * 它是附带事件，由 `simulateAxisGashTimeline` 按轴内残痕时序判定触发与否。
   *
   * ⚠ 块的 `moves` 只影响**时间/能量**（`roundInputs` 按 moves 求 actionTime），
   *   `energyCost: 0` —— 斩金断铁/葬血强袭都是锐能之外的普通特殊技（消耗强化时间而非能量）。
   * ⚠ 打断版是**独立块**（用户：「你可以把它作为一个单独的招式」），其 `moveId` 是自造键
   *   `claret-burial-interrupted`：它只在轴内出现，由 `expandAxisAction` 展开成真实招式行
   *   （否则引擎找不到该 moveId 的倍率/时间）。
   */
  combos: {
    'claret-cleave': {
      label: '斩金断铁',
      energyCost: 0,
      moves: [{ moveId: CLEAVE_ENTRY_MOVE_ID, count: 1 }, { moveId: CLEAVE_SLASH_MOVE_ID, count: 1 }],
    },
    'claret-burial': {
      label: '葬血强袭',
      energyCost: 0,
      moves: [{ moveId: BLOOD_BURIAL_MOVE_ID, count: 1 }],
    },
    // 打断版：**独立块**（用户 2026-10-12「你可以把它作为一个单独的招式」）。
    // moves 用自造键 ⇒ 走 `expandAxisAction` 展开（时间 = 上挑 + 半段三连斩 = 1.7255s）；
    // 残痕消耗/毁伤触发与完整版**完全一致**（用户：「不变的是，触发3次毁伤的额外事件功能
    // 是在前半段没有被掐断的」）——只是时间更短、伤害/失衡/喧响减半。
    [CLARET_INTERRUPT_BURIAL_BLOCK_ID]: {
      label: '葬血强袭·打断',
      energyCost: 0,
      moves: [{ moveId: CLARET_INTERRUPT_BURIAL_BLOCK_ID, count: 1 }],
    },
  },
  /** 轴内伪块展开（打断版葬血强袭 → 真实招式行 + 折算时长） */
  expandAxisAction: expandClaretAxisAction,
  /** 轴编辑器「进轴残痕值」输入框归属（残痕 600 点 = 1 层；用户 2026-10-12） */
  axisGashResource: { perLayer: GASH_PER_LAYER, label: '残痕', maxStacks: GASH_MAX_STACKS },
  /**
   * 轴块时长（**单一事实源**，2026-10-12 用户报「打断时间不对」后加）：
   * 轴编辑器与引擎都读这里，不再自行按 `combo.moves` 求和——
   * 那样算会把葬血强袭记成 2.317（**漏入场上挑 0.567s**）、把打断块记成 **0s**（伪键查不到）。
   *
   * @fact agent:1611/轴块时长 口径: 三个轴块时长由模块给出（单一来源，编辑器与引擎共用）：斩金断铁 = 上挑+横斩 = 1.216s；葬血强袭 = 含入场上挑 = **2.884s**（不是 1611014 单行的 2.317）；葬血强袭·打断 = 上挑 + 半段横斩 = **1.7255s** | 据 用户@2026-10-12（「你的葬血打断，时间不对吧」——编辑器把打断块显示为 0s、葬血强袭显示为 2.317s 漏了上挑） | 验 src/mechanics/__tests__/claretAxisGash.test.ts | 锚 src/mechanics/agents/claret/constants.ts#BURIAL_FULL_SECONDS + src/mechanics/agents/claret.ts#axisBlockActionTime | 信 确认
   * ⟳复核: 若官方调整上挑/横斩时长或打断比例（现 50%），改 BURIAL_INTERRUPT_RATIO 与 CLEAVE_ENTRY_SECONDS 后本函数自动跟随 | 到期 2027-03-31
   */
  axisBlockActionTime: ({ moveId, catalogActionTimeOf }): number | undefined => {
    if (moveId === 'claret-cleave') {
      // 斩金断铁 = 上挑 + 横斩：两段都查 catalog（规则 11：时长单一来源在数据，不在常量）
      return (catalogActionTimeOf(CLEAVE_ENTRY_MOVE_ID) || CLEAVE_ENTRY_SECONDS)
        + catalogActionTimeOf(CLEAVE_SLASH_MOVE_ID)
    }
    if (moveId === 'claret-burial') {
      // ⚠ 含**入场上挑**（原文「在上挑期间…发动」）：2.884s，不是 1611014 单行的 2.317s
      return (catalogActionTimeOf(CLEAVE_ENTRY_MOVE_ID) || CLEAVE_ENTRY_SECONDS)
        + (catalogActionTimeOf(BLOOD_BURIAL_MOVE_ID) || BURIAL_SECONDS)
    }
    if (moveId === CLARET_INTERRUPT_BURIAL_BLOCK_ID) return BURIAL_INTERRUPTED_SECONDS
    return undefined
  },
  /**
   * **毁伤 = 附带事件**（用户口径 2026-10-12）：「就是我的特殊技可以触发毁伤，藏血强袭的
   * 前一段可以触发3次毁伤」。
   *
   * 登记父动作 → 毁伤子行，让毁伤吃**触发它的那一招**的轴内易伤占比（与般岳影画6 摧岳附伤同口径）：
   *   · 斩金断铁的**横斩**（1611012）触发 1 次（原文「横向斩击命中持有[残痕]的敌人时，对目标
   *     触发[毁伤]」——⚠ 是**横斩**不是上挑；上挑只积累不触发）；
   *   · 葬血强袭（1611014）的三连横斩触发至多 3 次（原文「每次横向斩击命中…最多可以连续触发3次」）。
   *
   * ⚠ 毁伤**不是**「捏了块就一定出」——够不够消耗由 `simulateAxisGashTimeline` 按轴内残痕时序判定
   *   （用户：「因为要判断残痕值够不够，不是说你这个招式就一定能消耗残痕打出毁伤的」）。
   *   本声明只解决「触发时吃谁的易伤占比」。
   */
  attachedEvents: {
    [CLEAVE_SLASH_MOVE_ID]: [MAIM_MOVE_ID],
    [BLOOD_BURIAL_MOVE_ID]: [MAIM_MOVE_ID],
  },
  description: 'v12：锐化伤害积累残痕值（每600点=1层，上限3），毁伤按层数结算——滑块的斩金断铁/葬血强袭先扣、剩余层数自动由葬血强袭打完（不设次数上限，约束是时间）；葬血强袭可打断（数值减半但毁伤照常 3 次）；锐能进场60/秘血铸锋60发；核心被动暴击率+30%与残锋锐暴+25%；影画1锐暴积蓄+20%与毁伤×130%、2铭刻+2s与电抗无视18%、4+20%、6直接毁伤。',
  applyPanel: applyClaretPanel,
  buildCharConfig: buildClaretCharConfig,
  buildExecutions: buildClaretExecutions,
  patchExecutions: patchClaretExecutions,
  buildResourceResult: buildClaretResourceResult,
  nextRoundFeedback: claretNextRoundFeedback,
  /**
   * converge 阶段把上一轮算出的浸染喧响写进本槽 `extraSelfDecibelReward`（模式同普罗米娅）。
   * 必须走这条收敛回填而不是直接在 `buildResourceResult` 里加减：喧响总量决定能放几次终结技，
   * 而终结技次数又反过来影响异常触发 —— 首轮与收敛轮必须同口径（否则迭代不收敛）。
   */
  applyTeamConfig: applyClaretTeamConfig,
  resourceSections: buildClaretResourceSections,
  settings,
}

export * from './claret/constants'
export * from './claret/axis'
export * from './claret/ledger'
export type { ClaretSharpResourceSource } from './claret/types'
