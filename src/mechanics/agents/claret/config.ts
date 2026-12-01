import type { AgentCharConfigInput } from '@/mechanics/types'
import { fusedRowValue, findMoveById, getRowValue } from '@/data/moveTableQueries'
import { computeClaretBasicPerSecFromCfg, perSeconds, resolveNormalBenchmark } from './basic'
import { cfgSetting } from './settings'
import {
  BLOOD_BURIAL_MOVE_ID, BURIAL_SECONDS, CHAIN_MOVE_ID, CLEAVE_ENTRY_MOVE_ID,
  CLEAVE_ENTRY_SECONDS, CLEAVE_SLASH_MOVE_ID, EX_MOVE_ID, INSCRIPTION_BENCHMARK_MOVE_ID,
  MAIM_MOVE_ID, ULTIMATE_MOVE_ID,
} from './constants'

// 录入层不得值导入编排层（判据 19 layer-inversion，本文件曾是全仓唯一病灶）：纯查询从 data 层取。
// R37-J1（2026-09-19）：`findMoveById` / `getRowValue` 也改用 data 层单源——本文件曾各有一份私有同形函数，
// 其中 `getRowValue` 漏乘逻辑编辑器行融合乘数（getRowFusionMultiplier），与引擎其余路径分裂；
// 判据 = claretSmoke.test.ts「R37-J1」组（行为面：基准行 ×2 ⇒ 平A秒均 ×2；形状面：本文件不得再有同形私有函数）。

export function buildClaretCharConfig({ agent, skills, cinemaLevel, cfg, char }: AgentCharConfigInput): void {
  cfg.claretSkills = skills
  // 交互栏用户输入（CC-35b 同款：模块从 `char` 读本角色专属次数，不让 helpers 的 cfg 字面量替每槽拷一遍）。
  cfg.claretBurialInterruptCount = Math.max(0, Math.floor(Number(char?.claretBurialInterruptCount ?? 0)))
  // （2026-09-19 R37 清理）曾在此写 cfg.claretExMoveId / claretExDamageMultiplier：全仓零读取点的死诊断键
  //   （EX 行倍率由 enrichExecutionPlan 按 moveId 从倍率表回填，不经这里），判据 14 看不见 record 动态键 ⇒ 手工核销。
  /**
   * 残痕积累表（moveId → 该招一发的 `gash_buildup` 点数）——**全类别**（**含 basic**）。
   *
   * ⚠ 平A段入表**不会**造成双计（这是本表与「平A两态秒均」的分工，2026-10-12 澄清）：
   *   · **非轴**路径：`buildClaretResourceSource` 的 `moveGashTotal` 只查**非平A**的招式 id
   *     （EX/闪反/弹防/支援突击/反制支援/终结/连携），平A 走「两态秒均 × 平A时间」⇒ 本表里的
   *     basic 行（1611001–1611008/1611029）**在非轴路径上没有任何读取点**，不参与求和。
   *   · **轴内**路径（2026-10-12 新增）：轴编辑器允许把**锻星/血锻四式**当作块拖进轴内
   *     （它们就是轴内的积累来源）——`simulateAxisGashTimeline` 按 moveId 查本表，
   *     若 basic 段不入表，轴内积累恒 0 ⇒ 轴内毁伤永远触发不了（实测 `1611007` 查表 undefined）。
   *   ⇒ 两处读取口径不同、互不重叠：本表必须收全，非轴侧的「不含平A」由**调用点**保证。
   *
   * 融合组走 `fusedRowValue`（反制支援 = 本体 446 + 琢形 134 = 580/次，一次动作一次积累）。
   * ⚠️ 历史坑（2026-09-12 更正）：这里原先只取秘血铸锋一发、且读的是 `anomaly_buildup` 列
   *   （234.96，真值 = `gash_buildup` 281.97）——列名混淆的老病根，见 GAME_TERM_TO_CODE_FIELD §11.1。
   */
  const gashByMoveId: Record<string, number> = {}
  for (const cat of skills.categories) {
    for (const m of cat.moves) {
      const v = fusedRowValue(skills, String(m.id), 'gash_buildup') ?? getRowValue(m, 'gash_buildup')
      if (v > 0) gashByMoveId[String(m.id)] = v
    }
  }
  cfg.claretGashByMoveId = gashByMoveId
  cfg.claretMaimDamageMultiplier = getRowValue(findMoveById(skills, MAIM_MOVE_ID), 'damage') || 1625.6
  cfg.claretBloodBurialDamageMultiplier = getRowValue(findMoveById(skills, BLOOD_BURIAL_MOVE_ID), 'damage') || 626.3
  /**
   * 葬血强袭（1611014）与它的入场段「斩金断铁·上挑」（1611011）的**全通道**表值。
   *
   * 为什么需要：`buildClaretExecutions` 把两者**融合成一次动作**发行（用户口径 2026-10-09），
   * 融合后的失衡/喧响不再是单行表值 ⇒ 必须显式覆盖（`dazeMultiplierOverride` /
   * `decibelRecoveryOverride`），否则 `enrichExecutionPlan` 会按 moveId 1611014 回填**单行**值，
   * 静默丢掉上挑段那一份。伤害侧同理（打断版要按比例缩）。
   */
  cfg.claretBloodBurialDaze = getRowValue(findMoveById(skills, BLOOD_BURIAL_MOVE_ID), 'daze')
  cfg.claretBloodBurialDecibel = getRowValue(findMoveById(skills, BLOOD_BURIAL_MOVE_ID), 'decibel_recovery')
  /**
   * 段时长从 **catalog actionTime** 读（规则 11：跨文件常量单一来源；`CLEAVE_ENTRY_SECONDS` 等常量
   * 只作 catalog 缺值时的兜底，且值与其一致）。葬血强袭的融合时长 = 入场上挑 + 三连横斩。
   */
  cfg.claretCleaveEntrySeconds = findMoveById(skills, CLEAVE_ENTRY_MOVE_ID)?.actionTime ?? CLEAVE_ENTRY_SECONDS
  cfg.claretBurialSeconds = findMoveById(skills, BLOOD_BURIAL_MOVE_ID)?.actionTime ?? BURIAL_SECONDS
  cfg.claretCleaveEntryDamage = getRowValue(findMoveById(skills, CLEAVE_ENTRY_MOVE_ID), 'damage')
  cfg.claretCleaveEntryDaze = getRowValue(findMoveById(skills, CLEAVE_ENTRY_MOVE_ID), 'daze')
  cfg.claretCleaveEntryDecibel = getRowValue(findMoveById(skills, CLEAVE_ENTRY_MOVE_ID), 'decibel_recovery')
  /**
   * spec 事件载体行的**表值预取**（CC-250 协议：`buildSpecEventExecutions` 缺省读 `cfg.mechanicRowValues`）。
   *
   * ⚠ 克拉蕾是**自定义 TS 模块**，不走 `specToMechanicModule.buildCharConfig`，而那份预取只长在
   *   spec 模块里 ⇒ 本模块若不自己写，`buildSpecEventExecutions` 读到的 base 恒为 0；damage 行又
   *   没有 override ⇒ 命中 `if (multiplier <= 0 && !usesOverride) continue` **静默丢弃整行**。
   *   实测缺陷：斩金断铁本体两段（1611011 上挑 153.6% / 1611012 横斩 175.7%）**从未被发行**——
   *   滑块默认 1 次，但伤害/失衡/喧响一分没进账（`roxy.ts` 有同款先例，是唯一写该键的自定义模块）。
   *   判据：`claretSmoke.test.ts` 的「斩金断铁本体两段必须发行」组。
   */
  cfg.mechanicRowValues = {
    ...(cfg.mechanicRowValues ?? {}),
    [CLEAVE_ENTRY_MOVE_ID]: getRowValue(findMoveById(skills, CLEAVE_ENTRY_MOVE_ID), 'damage'),
    [CLEAVE_SLASH_MOVE_ID]: getRowValue(findMoveById(skills, CLEAVE_SLASH_MOVE_ID), 'damage'),
    [MAIM_MOVE_ID]: getRowValue(findMoveById(skills, MAIM_MOVE_ID), 'damage'),
  }
  // 平A两态基准（秒均）：常态=血锻基准段、猩红铭刻=锻星#3（用户口径 2026-09-11）
  cfg.claretNormalBenchmarkMoveId = resolveNormalBenchmark(skills)?.id ?? ''
  cfg.claretInscriptionBenchmarkMoveId = INSCRIPTION_BENCHMARK_MOVE_ID
  // 锐能收入两条腿（用户口径 2026-09-11）：
  //   ① 基础**自动累积** 1.5/s（不进招式表，来自 catalog `level60.sharpnessRegen` ← nanoka `stats.ep_recover`/100）
  //   ② 常态血锻四式的招式增益（`sharpness_gain` 列 3.0/s；锻星/E/连携全 0）
  cfg.claretSharpnessAutoPerSec = Math.max(0, Number(agent.level60.sharpnessRegen ?? 0))
  cfg.claretNormalAttackSharpnessPerSec = perSeconds(resolveNormalBenchmark(skills), 'sharpness_gain')
  cfg.claretNormalSharpnessPerSec = Number(cfg.claretSharpnessAutoPerSec)
    + Number(cfg.claretNormalAttackSharpnessPerSec)
  // 窗口覆盖率项要用的动作时长（停表口径：连携/终结发动期间窗口不减 = 等价白送该动作时长）
  const chainMove = findMoveById(skills, CHAIN_MOVE_ID)
  const ultMove = findMoveById(skills, ULTIMATE_MOVE_ID)
  cfg.claretChainActionSeconds = chainMove?.actionTime ?? 0
  cfg.claretUltimateActionSeconds = ultMove?.actionTime ?? 0
  // 面板滑块：0 = 账本推导（默认），1–100 = 手动覆盖（见 deriveClaretTwoStateTime）
  cfg.claretInscriptionShareSetting = Math.max(
    0,
    Math.min(100, cfgSetting(cfg, 'claret.inscriptionBasicTimeShare')),
  )
  cfg.claretChainInWindowCoverage = Math.max(
    0,
    Math.min(1, cfgSetting(cfg, 'claret.chainInWindowCoverage') / 100),
  )
  // 静态初值（账本推导时常态时间 = 0 → 整段铭刻）；真实占比在 buildClaretResourceSource 里按账本重算
  const bench = computeClaretBasicPerSecFromCfg(cfg, 1)
  cfg.claretBasicDazePerSec = bench.daze
  cfg.claretNormalDamagePerSec = bench.normalDamage
  cfg.claretInscriptionDamagePerSec = bench.inscriptionDamage
  cfg.claretCinemaLevel = cinemaLevel
  // 秘血铸锋是锐能强特（costType=resource）：通用引擎不扣能量，强特行由本模块按锐能账本发行
  const exMove = findMoveById(skills, EX_MOVE_ID)
  cfg.claretExActionTime = exMove?.actionTime ?? 0
  cfg.claretExDecibelRecovery = getRowValue(exMove, 'decibel_recovery')
  cfg.skipGenericExSpecial = true
}
