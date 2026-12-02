import { cinemaLevelOf } from '@/data/cinemaLevel'
import { GASH_PER_LAYER, GASH_MAX_STACKS, allocateBossGashPool } from '@/mechanics/gashMaim'
import { SHARPNESS_INITIAL, sharpnessIncome } from '@/mechanics/sharpnessIncome'
import type { AxisGashStep } from './axis'
import type { ClaretSharpResourceSource } from './types'
import {
  BURIAL_MAIM_PER_CAST, C2_INSCRIPTION_WINDOW_BONUS_SECONDS, DEFAULT_INSCRIPTION_WINDOW_SECONDS,
  GASH_EFF_C1, GASH_EFF_CORE, INSCRIPTION_CHAIN_EXTENSION_SECONDS, MAX_INSCRIPTION_ENTRIES,
  SHARPNESS_COST_PER_EX, SHARPNESS_PER_ENTRY, SHARPNESS_ULTIMATE_GAIN,
} from './constants'

/**
 * 克拉蕾残痕/锐能资源（v12）：
 * **残痕值 = 平A聚合（两态秒均 × 平A时间）+ Σ 其余招式实打次数 × 该招 `gash_buildup` 表值**
 *   （2026-09-12 用户更正的口径：闪反/连携/终结/支援突击/反制支援… 每招都在实打实积累，
 *    旧实现只算平A+EX 且 EX 错读 `anomaly_buildup` 列，低估一大截）→ × 积蓄效率；
 * 每 600 点 = 1 层；**`GASH_MAX_STACKS=3` 是敌人身上同时存量的上限，不是整局次数上限**
 *   （全局计算器按总量走：攒够就消耗，一局毁伤次数 = min(总层数, 消耗需求)，不被 3 钳死）；
 * 反制支援整组化解控制技时，琢形「直接添加1层」= 每组 +600 点、**不吃积蓄效率倍率**（送层不是积累）；
 * 毁伤需求 = 斩金断铁×1 + 葬血强袭×3 + 影画6(连携+终结)；**层预算**只含真正消耗层的斩金断铁/葬血强袭
 *   （影画6 原文「不消耗[残痕]」⇒ 不进层预算，R54 修正），毁伤 = min(层数, 层预算) × 覆盖率 + 影画6 直接毁伤；
 * 锐能 = 进场 60 + 终结技 10/次（raw chain.description[1]），秘血铸锋 60/发。
 */
export function computeClaretSharpResource(input: {
  /** 平A 残痕秒均（两态基准加权，% / s）——平A 是唯一按「秒均×时间」计的招式 */
  basicGashPerSec: number
  basicAttackTime: number
  /**
   * 平A 之外**全部招式**的残痕积累合计（%）= Σ 该招实打次数 × `gash_buildup` 表值
   * （强特/闪反/连携/终结/快支/支援突击/反制支援…，2026-09-12 用户更正：每招都在实打实积累，
   *  旧实现只算平A+EX 且 EX 错读 `anomaly_buildup` 列）。取代旧的 `exGashValue`/`exCount` 两参。
   */
  moveGashTotal?: number
  /**
   * **进轴时已攒的残痕值**（点数，用户口径 2026-10-12「我想设置1800残痕进入也没显示」）。
   *
   * 它是**存量**不是积累 ⇒ 与「琢形送层」同族：**不吃积蓄效率倍率**（那是"积累效率"，
   * 对已经在敌人身上的层不适用），直接加成点数进池。
   */
  entryGashPoints?: number
  /** 让轴内毁伤全部触发所需的**最小进轴起手点数**（由 `buildClaretResourceSource` 二分求得）——仅回传展示 */
  minEntryForAllMaim?: number | null
  /** 轴内残痕逐步轨迹（含**毁伤触发时间点**与每次打前/打后的池内点数）——展示用 */
  axisGashSteps?: AxisGashStep[]
  cleaveSpecialCount: number
  bloodBurialCount: number
  gashCoverage: number
  cinemaLevel: number
  chainCountTotal?: number
  ultimateCount?: number
  /** 平A伤害秒均（%）——两态基准加权结果，仅回传给展示层 */
  basicDamagePerSec?: number
  /** 平A失衡秒均（%）——同法加权 */
  basicDazePerSec?: number
  /** 铭刻平A时间占比 0–1（两态基准加权系数），仅回传给展示层 */
  inscriptionBasicTimeShare?: number
  /** 占比来源：ledger（账本推导）/ manual（面板滑块覆盖） */
  inscriptionBasicTimeShareSource?: 'ledger' | 'manual'
  /** 账本推导出的常态平A时间（秒）与推导占比（见 `deriveClaretTwoStateTime`） */
  normalBasicTimeNeeded?: number
  derivedInscriptionTimeShare?: number
  /** 常态血锻四式锐能产出（合自动累积，/s）——账本推导的分母，仅回传展示 */
  normalSharpnessPerSec?: number
  /** 自动累积的时长基准 = 接战时间（秒） */
  combatTime?: number
  /** 铭刻平A时间（秒）——与常态时间成对回传 */
  inscriptionBasicTime?: number
  /** 单窗基础时长（秒）——16s（raw）；影画2 起 18s（+2s） */
  inscriptionWindowSecondsPerEntry?: number
  /** 送层的**直接残痕层数** = 琢形（1611030）命中次数。原文送层挂在本招「重击命中敌人时，
   *  **直接为目标添加1层[残痕]**」，不是反制支援本体；按用户 2026-11-21「实战一定接」，
   *  琢形次数恒 = 反制支援化解组数 ⇒ 直接取 `counterAssistCount`，不建「不接」分支。
   *  直接给层 → **不吃积蓄效率倍率**（不是"积累"，是"添加"），但仍受 3 层上限约束。 */
  counterAssistGashStacks?: number
  /**
   * **跨槽锐能给养**（点）：3.4.3 知更鸟终结技「全队[锋御]固定回复 20 点锐能」。
   * 由 `robin.ts#applyRobinSharpnessGift` 在 postRound 相位写进本槽 `cfg.sharpnessGiftFromTeam`；
   * 本模块按 cfg 透传，作为一条 `gifts` 进 `sharpnessIncome`。缺省 0 = 本局无来源。
   */
  sharpnessGiftFromTeam?: number
  /** 锐能基础自动累积（/s，catalog level60.sharpnessRegen） */
  sharpnessAutoPerSec?: number
  /** 常态血锻四式的锐能招式增益（/s，catalog sharpness_gain 列） */
  normalAttackSharpnessPerSec?: number
  /**
   * **团队残痕池核定的本槽可用层数**（双锋御队专用；单锋御 / 首轮未收敛 = undefined）。
   * 由 `applyTeamConfig({phase:'converge'})` 读 `threads.moduleFeedback.gashPoolClaims` →
   * `gashMaim#resolveTeamGashPool` 算好后写进 `cfg.gashPoolGrantedLayers`。
   * 缺省 ⇒ 回落私有单槽池，**逐位不变**。
   */
  teamGrantedLayers?: number
  /** 团队池**总**层数（展示用；缺省 ⇒ 用私有池层数）。 */
  teamPoolLayers?: number
  /** 平A时间能支撑的进场轮数（常态攒能 → EX 进场 → 铭刻窗口） */
  inscriptionEntries?: number
  /** 单轮铭刻窗口时长（秒） */
  inscriptionWindowSeconds?: number
  /** 单次进场锐能成本 */
  sharpnessPerEntry?: number
  /** EX 发数覆盖（由两态循环解给出；缺省回落「锐能总量 / 60」） */
  affordableExCountOverride?: number
  /** 反制支援（整组化解控制技）次数 → 琢形「重击命中**直接**为目标添加1层[残痕]」 */
  counterAssistCount?: number
  /**
   * **轴内残痕时序推演结果**（用户口径 2026-10-12；非轴 = undefined）。
   *
   * 语义：轴内按执行先后已经消耗掉的层数**从轴外可消耗层数里扣除**（同一池、总量守恒）——
   * 「捏了多少消耗多少后，剩下的自动计算然后放在失衡轴外，吃不到易伤」。
   * · `consumedLayers` 轴内已消耗的层 → 轴外可用层数先减掉它；
   * · `maimCount` 轴内已触发的毁伤数 → 直接加进总毁伤数（这部分吃失衡易伤）。
   */
  axisGash?: { consumedLayers: number; maimCount: number; unfiredMaim: number; unfiredPoints?: number } | undefined
}): ClaretSharpResourceSource {
  const cinemaLevel = cinemaLevelOf(input.cinemaLevel)
  // 平A = 秒均×时间（两态加权）；**其余全部招式** = Σ 实打次数 × 表列 `gash_buildup`
  // （2026-09-12 用户更正：每招都在实打实积累，旧实现只算平A+EX 且 EX 那项错读了 `anomaly_buildup` 列）
  const moveGashTotal = Math.max(0, Number(input.moveGashTotal ?? 0))
  const baseGash = Math.max(0, input.basicGashPerSec * input.basicAttackTime) + moveGashTotal
  const buildupMultiplier = 1 + GASH_EFF_CORE / 100 + (cinemaLevel >= 1 ? GASH_EFF_C1 / 100 : 0)
  // 直接送的层**不进**积蓄效率倍率（原文是「添加1层」，不是「积累残痕值」；
  // 表列 gash_buildup（本体 446 + 琢形 134）按全角色同口径仍不计——只认这一条明写的赠送）。
  //
  // 琢形命中次数 = 反制支援化解组数（用户 2026-11-21「实战一定接」⇒ 恒 1:1，不建脱钩分支）
  const counterAssistGashStacks = Math.max(0, Math.floor(input.counterAssistCount ?? 0))
  const entryGashPoints = Math.max(0, Number(input.entryGashPoints ?? 0))
  const gashValuePct = baseGash * buildupMultiplier
    + counterAssistGashStacks * GASH_PER_LAYER
    // 进轴残痕值：**存量直接进池**、不吃积蓄效率倍率（与琢形送层同口径），
    // 但受「同时存量上限 3 层」（用户口径「单次积累上限1800，我只能1800进去」）钳制。
    + Math.min(entryGashPoints, GASH_MAX_STACKS * GASH_PER_LAYER)
  // 整局可用层数**不设 3 钳制**：3 层是敌人身上的同时存量上限（见 GASH_MAX_STACKS 注释），
  // 总量口径下攒够就消耗、消耗完继续攒，真正的上限是下面的消耗需求次数（斩金断铁/葬血强袭）。
  // 10400599 交错零越界且细粒度交错可达，见 GASH_MAX_STACKS 上方 @fact）。病态「先攒满再消耗」读法取
  // `min(L, Ds, cap)` ⇒ 高估幅度 `max(0, min(L,Ds) − cap)`，充要条件 `L>cap 且 Ds>cap`；实测默认夹具 ≤1 层、
  // 滑块推满（Ds=80）≤53 层。升级路径 = 引擎获得逐事件顺序通道后落真队列（**不需要绝对时刻**，只需顺序）。
  /**
   * 整局可用层数 —— 走 **锋御通用池**（`mechanics/gashMaim#allocateBossGashPool`）：
   * 本槽贡献 `gashValuePct` 点、需求 = 层预算（斩金断铁 1/次 + 葬血强袭 3/段），单槽调用时结果
   * 恒等于 `min(floor(gashValuePct/600), demand)`（构造性恒等，见该函数头「单槽 = 逐位不变」）。
   *
   * **双锋御队**：`teamGrantedLayers` 由全队申报表核定（`gashMaim#resolveTeamGashPool`）⇒
   * 用核定份额替代私有池结果，同一 Boss 残痕池不再各算各的。缺省（单锋御 / 首轮未收敛）⇒ 回落私有池。
   */
  const privateGashLayers = allocateBossGashPool({
    contributions: [{ slot: 0, points: gashValuePct }],
    demand: [],
    priority: [0],
  }).layers
  const gashStacks = input.teamGrantedLayers === undefined
    ? privateGashLayers
    : Math.max(0, Math.floor(Number(input.teamGrantedLayers) || 0))
  const cleaveCount = Math.max(0, Math.floor(input.cleaveSpecialCount))
  const burialCount = Math.max(0, Math.floor(input.bloodBurialCount))
  const c6Extra = cinemaLevel >= 6
    ? Math.max(0, Math.floor(Number(input.chainCountTotal ?? 0))) + Math.max(0, Math.floor(Number(input.ultimateCount ?? 0)))
    : 0
  // ★ R54 修正：影画6 的毁伤**不进层预算**。原文 `talent.6.desc`：「发动[连携技：血华誓·血契共鸣]、
  // [终结技：血华誓·千锤百炼]重击命中敌人时，**不消耗[残痕]**直接触发1次单体[毁伤]」。
  // 旧实现把它并进 `maimDemand` 后**又拿 demand 当层预算**（`consumed = min(stacks, demand)`）
  // ⇒ 白白抬高钳位上限，让**本来无层可消耗**的连携/终结把 cleave/burial 的层"腾"出来
  // ⇒ `maimCount` 虚高（实测 62/253 夹具越界、最大 +8 次）。
  // 正解 = 两个量分开：`maimStackBudget`（**真正消耗层**的招式）管消耗，`maimDemand`（总需求）管展示。
  //
  // ★★ 毁伤**按层数结算**（用户裁决 2026-10-09，推翻旧的「滑块层预算钳制」）：
  //   原话「这个滑块限制就很背离计算逻辑了」「该结算就放」「不需要斩金断铁，只打葬血强袭。
  //   轴模式下有 斩金断铁和葬血强袭对总量的消耗，剩下的自动用葬血强袭打完」。
  //   ⇒ 层预算**不再由滑块封顶**，而是「滑块声明的那几次先扣，剩余层数一律由葬血强袭打完」。
  //   · 葬血强袭「这个招式没有成本，可以一直用，只是收益比平A低」（用户原话）⇒ **不设次数上限**，
  //     真正的约束是**时间**（每次 2.884s 必做前台，由折叠环挤平A，见 `buildClaretExecutions`）。
  //   · 旧口径把这里的上限记成「消耗需求次数（斩金断铁/葬血强袭能打几次）」，那是把**滑块**当成了
  //     真实上限 —— 实测默认夹具 48 层只结算 4 次毁伤（层预算 1+3），与用户预期严重不符。
  //
  // 结算顺序（与旧式 `maimFromCleave` 先扣的次序一致）：覆盖率折算 → 斩金断铁 → 声明的葬血强袭
  //   → **自动补足的葬血强袭**（剩余层数 ÷ 3 向上取整）。
  const coverage = Math.max(0, Math.min(1, input.gashCoverage))
  /** 覆盖率折算后可消耗的层数（层数本身不随覆盖率变化，见既有 `mechanicSettingsEffect` 口径） */
  const consumableStacks = Math.max(0, gashStacks * coverage)
  // ── 轴内先扣（用户口径 2026-10-12）──
  // 轴内那部分「捏了多少消耗多少」，其层数由 `simulateAxisGashTimeline` 按**执行先后**推演得出；
  // 这里把它从**轴外**可消耗层数里扣掉（同一池、总量守恒）。毁伤数则相加：
  //   轴内触发的那部分吃失衡易伤（走 `attachedEvents` 的轴内占比），轴外自动补足的吃不到。
  // 非轴（`axisGash` 缺省）⇒ 轴内消耗恒 0，逐位回到旧行为。
  const axisConsumed = Math.max(0, Math.min(consumableStacks, Number(input.axisGash?.consumedLayers ?? 0)))
  /**
   * 轴内毁伤数必须与**轴内实际消耗层数**同口径：覆盖率把可消耗层压到 0/50% 时，轴内推演
   * （按 100% 命中跑出来的 `maimCount`）不能再全量计入——否则「一层没消耗却触发了 N 次毁伤」，
   * 覆盖率滑块在轴内失效且反向虚增伤害（实测 gashCoverage=0：consumed 0 层、maimCount 仍 18+c6）。
   * 轴内每消耗 1 层 = 1 次毁伤 ⇒ 上界 = floor(轴内消耗层数)；覆盖率 100% 时逐位等于原值。
   */
  const axisMaim = Math.max(0, Math.min(
    Math.floor(axisConsumed),
    Math.floor(Number(input.axisGash?.maimCount ?? 0)),
  ))
  /** 轴外还能消耗的层数（= 轴内吃完剩下的） */
  const outOfAxisStacks = Math.max(0, consumableStacks - axisConsumed)
  const maimFromCleave = Math.min(outOfAxisStacks, cleaveCount)
  const declaredBurialStacks = burialCount * BURIAL_MAIM_PER_CAST
  const declaredBurialConsumed = Math.min(Math.max(0, outOfAxisStacks - maimFromCleave), declaredBurialStacks)
  /** 声明部分吃完后还剩多少层 —— 这些**全部**由自动补足的葬血强袭打完（均在轴外） */
  const remainingStacks = Math.max(0, outOfAxisStacks - maimFromCleave - declaredBurialConsumed)
  // ⚠ 自动补足用 `ceil`（不是 floor）：层数不是 3 的整数倍时，最后一发**部分消耗**（1~2 层）
  //   也是实打的一次完整动作；floor 会让那几层白扔（且少算一次动作的时间/伤害）。
  const autoBurialCasts = Math.ceil(remainingStacks / BURIAL_MAIM_PER_CAST - 1e-9)
  const autoBurialConsumed = Math.min(remainingStacks, autoBurialCasts * BURIAL_MAIM_PER_CAST)
  const maimFromBurial = declaredBurialConsumed + autoBurialConsumed
  /** **轴外**实际消耗的层数 */
  const outOfAxisConsumed = maimFromCleave + maimFromBurial
  /** 实际消耗的总层数（轴内 + 轴外；影画6 不计入） */
  const gashStackConsumed = outOfAxisConsumed + axisConsumed
  /** 毁伤总数 = 轴内已触发 + 轴外结算 + 影画6 直接毁伤 */
  const maimCount = axisMaim + Math.floor(outOfAxisConsumed) + c6Extra
  /** 葬血强袭实际结算次数 = 滑块声明 + 自动补足（发行行与时间都按它） */
  const burialCastsSettled = burialCount + autoBurialCasts
  /**
   * 毁伤需求（展示用总量）= 实际结算的段数 + 影画6。
   * ⚠ 与 `gashStackConsumed` 的区别：这里按「**招式段数**」算（葬血强袭每次 3 段），
   *   后者按「**层数**」算——自动补足那发部分消耗时两者会差几层（层不够 3 的倍数）。
   */
  const maimDemand = axisMaim + (cleaveCount + burialCastsSettled * BURIAL_MAIM_PER_CAST) + c6Extra
  // 锐能总量 = 进场 60（开局赠送）+ 终结技 ×10 + 常态平A自动回复（锻星 0）
  const ultimateCount = Math.max(0, Math.floor(Number(input.ultimateCount ?? 0)))
  // 式子单源 = `mechanics/sharpnessIncome`（规则 11）。两条 gift：
  //   ① 自己的终结技 +10/次（原文「招式发动时，回复10点锐能」）
  //   ② 跨槽给养 `sharpnessGiftFromTeam`（3.4.3 知更鸟终结技「全队[锋御]固定回复 20 点锐能」，
  //      由 robin.ts#applyRobinSharpnessGift 在 postRound 相位写入本槽 cfg；无来源时缺省 = 0）
  const sharpnessGain = sharpnessIncome({
    initial: SHARPNESS_INITIAL,
    gifts: [ultimateCount * SHARPNESS_ULTIMATE_GAIN, Math.max(0, Number(input.sharpnessGiftFromTeam ?? 0))],
  }).total
  // EX 发数：优先用循环解（每轮 = 常态攒 60 锐能 + 一度进场），否则回落「总量 / 60」
  const cycleExCount = Number(input.affordableExCountOverride)
  const affordableExCount = Number.isFinite(cycleExCount)
    ? Math.max(0, Math.floor(cycleExCount))
    : Math.floor(sharpnessGain / SHARPNESS_COST_PER_EX)
  const sharpnessSpend = affordableExCount * SHARPNESS_COST_PER_EX
  // ── 两态时间：由账本推导（用户口径 2026-09-11）──
  // 锐能只用于进[猩红铭刻]、每一发 EX 就是一次进场；总量口径不设单次上限。
  // 锐能产出只长在常态血锻四式上（锻星/伏钺/E/连携全 0），所以：
  //   下一次进场的锐能缺口 / 常态产出速率 = 常态需要打的平A秒数
  const normalSharpnessPerSec = Math.max(0, Number(input.normalSharpnessPerSec ?? 0))
  const normalBasicTimeNeeded = Math.max(0, Number(input.normalBasicTimeNeeded ?? 0))
  const derivedInscriptionTimeShare = Math.max(0, Math.min(1, Number(input.derivedInscriptionTimeShare ?? 0)))
  return {
    ultimateCount,
    basicDamagePerSec: Number(input.basicDamagePerSec ?? 0),
    basicDazePerSec: Number(input.basicDazePerSec ?? 0),
    basicGashPerSec: input.basicGashPerSec,
    // 占比直接取调用方传入的账本/手动值（唯一来源 = deriveClaretTwoStateTime）
    inscriptionBasicTimeShare: Math.max(0, Math.min(1, Number(input.inscriptionBasicTimeShare ?? 0))),
    inscriptionBasicTimeShareSource: input.inscriptionBasicTimeShareSource === 'manual' ? 'manual' : 'ledger',
    normalSharpnessPerSec,
    combatTime: Math.max(0, Number(input.combatTime ?? input.basicAttackTime ?? 0)),
    sharpnessAutoPerSec: Math.max(0, Number(input.sharpnessAutoPerSec ?? 0)),
    normalAttackSharpnessPerSec: Math.max(0, Number(input.normalAttackSharpnessPerSec ?? 0)),
    normalBasicTimeNeeded,
    inscriptionBasicTime: Math.max(0, Number(input.inscriptionBasicTime ?? 0)),
    inscriptionWindowSecondsPerEntry: Math.max(
      0,
      Number(input.inscriptionWindowSecondsPerEntry
        ?? DEFAULT_INSCRIPTION_WINDOW_SECONDS + (cinemaLevel >= 2 ? C2_INSCRIPTION_WINDOW_BONUS_SECONDS : 0)),
    ),
    cinemaLevel,
    derivedInscriptionTimeShare,
    inscriptionEntries: Math.max(0, Number(input.inscriptionEntries ?? 0)),
    inscriptionWindowSeconds: Math.max(0, Number(input.inscriptionWindowSeconds ?? DEFAULT_INSCRIPTION_WINDOW_SECONDS)),
    sharpnessPerEntry: Math.max(1, Number(input.sharpnessPerEntry ?? SHARPNESS_PER_ENTRY)),
    gashValuePct,
    gashBuildupMultiplier: buildupMultiplier,
    moveGashValuePct: moveGashTotal * buildupMultiplier,
    basicGashValuePct: Math.max(0, input.basicGashPerSec * input.basicAttackTime) * buildupMultiplier,
    gashStacks,
    counterAssistGashStacks,
    entryGashPoints,
    axisMaim,
    axisMaimUnfired: Math.max(0, Number(input.axisGash?.unfiredMaim ?? 0)),
    axisMaimUnfiredPoints: Math.max(0, Number(input.axisGash?.unfiredPoints ?? 0)),
    minEntryForAllMaim: input.minEntryForAllMaim,
    axisGashSteps: input.axisGashSteps,
    gashPoolDeclaredLayers: cleaveCount + burialCount * BURIAL_MAIM_PER_CAST,
    maimDemand,
    gashStackConsumed,
    axisGashConsumed: axisConsumed,
    maimCount,
    maimFromCleave,
    maimFromBurial,
    maimFromC6: c6Extra,
    burialCastsSettled,
    autoBurialCasts,
    sharpnessGain,
    /** 跨槽锐能给养（点，3.4.3 知更鸟终结技；无来源 = 0）——展示层与判据读它 */
    sharpnessGiftFromTeam: Math.max(0, Number(input.sharpnessGiftFromTeam ?? 0)),
    affordableExCount,
    sharpnessSpend,
    sharpnessRemaining: Math.max(0, sharpnessGain - sharpnessSpend),
    note: 'v12 口径：残痕值 = 平A（两态秒均×时间）+ 其余全部招式（实打次数 × gash_buildup 表值）→ × 积蓄效率，每 600 点 = 1 层；3 层是敌人身上同时存量上限、不是整局毁伤次数上限；**毁伤按层数结算**（用户 2026-10-09）——滑块的斩金断铁/葬血强袭先扣，**剩余层数一律由葬血强袭打完**（不设次数上限，真正的约束是时间：每次 2.884s 必做前台，由折叠环挤平A）；葬血强袭可**打断**（只打前半段：时间与数值减半，但 3 次毁伤照常全触发，每次省 1.1585s 还给平A）；反制支援整组化解控制技时琢形「重击命中直接添加 1 层残痕」（每组 +600 点、不吃积蓄效率倍率）；锐能 = 进场 60（勘域 180s 一次）+ 终结技 10/次，秘血铸锋 60/发。',
  }
}

/**
 * 两态平A时间账本推导（用户口径 2026-09-11）。
 *
 * 恒等式（用户明确：进场 60 只是开局给的，其余锐能靠平A**自动回复**）：
 *   · 锐能自动回复只长在**常态血锻四式**上（`sharpness_gain` 列 3.0/s；锻星/伏钺/E/连携全 0）
 *   · 进[猩红铭刻] = 打一发秘血铸锋，花 60 锐能 → 常态攒满 60 的秒数 = 60 / 常态锐能速率
 *   · 铭刻窗口内有 锻星 的锐能产出（0）+ 终结技被动（10/次）→ 循环会跨多轮
 * 于是循环形状是 **常态攒能（farm）→ EX 进场 → 铭刻窗口（锻星）→ 再攒**，
 * 由「铭刻总时间 + 常态总时间 = 平A总时间」求解轮数（每次进场 1 轮）：
 *   T_铭刻 = N × 窗口时长 , T_常态 = N × farm 秒数 ⇒ N = 平A时间 / (farm + 窗口)
 *
 * 本函数只做「账本 → 时间」，不改变锐能/残痕结算（那部分在 `computeClaretSharpResource`）。
 */
/**
 * ## 猩红铭刻 = 锐能的循环（用户口径 2026-10-26：「猩红状态本质是锐能的循环」）
 *
 * 这不是一个独立的时间轴，而是**锐能收支的稳态**：
 *   锐能产出 = 自动累积(`sharpnessRegen` 1.5/s，**按接战时间**前后台都回)
 *            + 常态血锻四式招式增益(`sharpness_gain` 3.0/s；锻星/伏钺/E/连携全 0)
 *   锐能消耗 = 60/次进场（每次进场 → 一个铭刻窗口）
 *   ⇒ 铭刻总时间 = 进场数 × 单窗(16s；影画2 18s) + 连携 2s/次 + 停表白送
 *   ⇒ 常态时间   = 平A总时间 − 铭刻总时间
 * `deriveClaretTwoStateTime` 从 1 往上逐轮试，取「窗口塞得进平A时间 ∧ 锐能够下一发」的最大解。
 *
 * **为什么「逐秒时序」不需要单独建模**（本条取代了档案段里那句「猩红铭刻逐秒时序未建模」）：
 * 引擎对平A段只有**总量口径**（伤害/失衡/残痕都按 `share` 线性加权两套基准）。
 * 而「逐窗交替」与「按占比加权」在总量口径下**数学等价**：
 *   ① 伤害/失衡是秒均 × 时间，两态都是线性 ⇒ Σ 相同；
 *   ② 残痕是 `floor(总点数 / 600)` 一层——**只看总点数**，不看点数怎么分段产生 ⇒ 同总点数同层数；
 *   ③ 毁伤次数 = min(层数, 需求)，层数与需求都是总量量 ⇒ 无逐秒信息可影响结果。
 * 只有当引擎获得**逐事件时间轴**（记录每层残痕在哪个时刻攒够、那时刻是否在失衡窗内）时，
 * 逐秒建模才会有额外信息。当前没有这种消费者，做出来只会是「更贵的等价实现」（规则 12）。
 *
 * @fact agent:1611/猩红铭刻=锐能循环 口径: 猩红铭刻由锐能收支决定（60锐能/次进场 × 单窗16s/影画2 18s + 连携2s/次 + 停表白送），常态时间 = 平A总时间 − 铭刻总时间；**非轴总量路径**用 share 线性加权两态基准，伤害/失衡/残痕与逐窗交替总量等价，毁伤在声明的斩金/葬血后由自动补足葬血结算剩余层，不再取 min(层数,需求)；该等价结论不覆盖已按逐段、逐窗推演并分账的轴内残痕（见 agent:1611/轴内残痕时序） | 据 用户@2026-10-26「猩红状态本质是锐能的循环」+ 用户@2026-09-11「连携大招不分强化态，这些招式不掉时间，是因为它没有消耗强化时间进行招式强化」·复核@2026-12-02 | 验 src/mechanics/__tests__/claretSmoke.test.ts | 锚 src/mechanics/agents/claret/ledger.ts#deriveClaretTwoStateTime + src/mechanics/agents/claret/basic.ts#computeClaretBasicPerSec + src/mechanics/gashMaim.ts#gashLayersOf + src/mechanics/agents/claret/ledger.ts#computeClaretSharpResource | 信 确认
 * ⟳复核: 若锐能窗口不再由锐能收支决定，或非轴平A/残痕改为非线性分时结算，重核本条；轴内时序由 agent:1611/轴内残痕时序 单独复核 | 到期 2027-09-30
 */
export function deriveClaretTwoStateTime(input: {
  basicAttackTime: number
  ultimateCount: number
  /** 常态锐能速率（/s）= 基础自动累积 + 血锻招式增益 */
  normalSharpnessPerSec: number
  /** 基础自动累积（/s）——**铭刻态也在回**（用户口径 2026-09-11），所以单独传入 */
  sharpnessAutoPerSec?: number
  /** 全局总延长秒（连携 ×2s/次 + 停表白送时长），由 `computeInscriptionExtension` 给出 */
  totalExtensionSeconds?: number
  /**
   * 接战时间（秒）——锐能**自动累积**的时长基准。
   * 用户口径 2026-09-11：自动回复按**接战时间**算，前后台都回，**不是平A时间**。
   * 缺省 = 平A总时间 + 必要时间（= 该角色接战时长）。
   */
  combatTime?: number
  /** 面板滑块值（%）：0 = 由账本推导（默认），1–100 = 手动覆盖 */
  inscriptionTimeShareSetting?: number
  /** 单窗基础时长（秒）——缺省 `DEFAULT_INSCRIPTION_WINDOW_SECONDS`；影画2 由调用方传入 +2s 后的值 */
  windowSeconds?: number
}): {
  normalBasicTimeNeeded: number
  inscriptionTime: number
  share: number
  source: 'ledger' | 'manual'
  entries: number
  farmSecondsPerEntry: number
  extensionSeconds: number
  /** 单窗基础时长（秒）——16s；影画2 起 18s */
  windowSeconds: number
  sharpnessTotal: number
  /** 该轮数下账本能支撑的进场次数（应 ≥ entries，即自洽） */
  affordableExCountAtSolve: number
} {
  const basicAttackTime = Math.max(0, input.basicAttackTime)
  const normalPerSec = Math.max(0, input.normalSharpnessPerSec)
  const autoPerSec = Math.max(0, Number(input.sharpnessAutoPerSec ?? 0))
  const extensionSeconds = Math.max(0, Number(input.totalExtensionSeconds ?? 0))
  // 单窗基础时长（秒）：影画2「最大持续时间延长2秒」由调用方在 windowSeconds 里传入（默认 16s）
  const windowSeconds = Math.max(0, Number(input.windowSeconds ?? DEFAULT_INSCRIPTION_WINDOW_SECONDS))
  // 自动累积按**接战时间**（前后台都回），不是平A时间
  const combatTime = Math.max(0, Number(input.combatTime ?? basicAttackTime))
  // farm 只作「够不够打出下一发」的判据（按常态速率），**不是**常态时间的长度
  const farmSecondsPerEntry = normalPerSec > 0 ? SHARPNESS_PER_ENTRY / normalPerSec : 0

  // 铭刻窗口可变长，延长量按**全局总额**计入（用户口径 2026-09-11：不算「每度窗口摊多少连携」）。
  //  铭刻总时间 = N × 窗口(16s；影画2 → 18s) + 总延长秒
  //  常态时间   = 平A总时间 − 铭刻总时间
  //  锐能总量   = 自动累积 × **接战时间**（前后台都回，含铭刻态）+ 血锻增益 × 常态时间
  // 轮数 N 取最大可行解：铭刻时间塞得进平A时间，且锐能总量 ≥ N×60。
  // 注意自动累积在铭刻内也产 ⇒ N 越大锐能越多（正反馈），故从 1 往上逐轮试。
  //
  // ⚠ 否决记录（T131 实测，别再改）：本循环**保留逐轮试**，不要改代数闭式。
  //   T126 已证谓词对 k 单调递减 ⇒ 闭式（两条上界取小）**逐位等价**（T131 实测 0 差 /
  //   748,040 点 + 临界构造 0 差 / 1,323,092 点，含 354,448 个精确取等点）——但等价不等于更直白：
  //   ① 闭式把「两条上界取小」的**证明义务**转给读者（循环是自明的「两条约束都成立就再试一轮」）；
  //   ② 它引入一条**代码里没写、只在数据里成立**的前提 `normalPerSec ≥ autoPerSec`
  //      （谓词由递减翻递增；`sharpness_gain` 是未夹紧的 catalog 列，一旦为负/录错即**静默错**：
  //      实测 auto=3.3/normal=0.79 时循环 5、闭式 1）。要补前提就得显式回退分支 ⇒ 比原循环更长。
  //   ⇒ 结论：纯可读性收益不成立（规则 12），维持现状。
  let n = 1
  while (n < MAX_INSCRIPTION_ENTRIES) {
    const k = n + 1
    const inscriptionTime = k * windowSeconds + extensionSeconds
    if (inscriptionTime > basicAttackTime + 1e-9) break
    const normalTime = basicAttackTime - inscriptionTime
    const available = autoPerSec * combatTime + (normalPerSec - autoPerSec) * normalTime
    if (available + 1e-9 < k * SHARPNESS_PER_ENTRY) break
    n = k
  }
  const inscriptionTime = Math.min(basicAttackTime, n * windowSeconds + extensionSeconds)
  const ledgerNormalTime = Math.max(0, basicAttackTime - inscriptionTime)
  const ledgerShare = basicAttackTime > 0 ? Math.min(1, inscriptionTime / basicAttackTime) : 0
  const setting = Number(input.inscriptionTimeShareSetting)
  const manual = Number.isFinite(setting) && setting > 0
  const share = manual ? Math.max(0.01, Math.min(1, setting / 100)) : ledgerShare
  const normalTime = manual ? basicAttackTime * (1 - share) : ledgerNormalTime
  // 式子单源 = `mechanics/sharpnessIncome`：自动项按接战时间、招式项按常态时间。
  // `movePerSec = normalPerSec − autoPerSec` 是「招式增益相对自动累积的增量」，与原手写式逐位相同
  // （claretSmoke 与 timeGolden 锁等价；否决记录见本函数上方：不要改代数闭式）。
  const sharpnessTotal = sharpnessIncome({
    regenPerSec: autoPerSec,
    seconds: combatTime,
    movePerSec: normalPerSec - autoPerSec,
    moveSeconds: normalTime,
  }).total
  return {
    normalBasicTimeNeeded: normalTime,
    inscriptionTime: Math.max(0, basicAttackTime - normalTime),
    share,
    source: manual ? 'manual' : 'ledger',
    entries: manual ? Math.max(1, Math.max(0, basicAttackTime - normalTime) / windowSeconds) : n,
    farmSecondsPerEntry,
    extensionSeconds,
    windowSeconds,
    sharpnessTotal,
    affordableExCountAtSolve: Math.floor(sharpnessTotal / SHARPNESS_PER_ENTRY),
  }
}

export function computeInscriptionExtension(params: {
  chainCount: number
  chainActionSeconds: number
  ultimateCount: number
  ultimateActionSeconds: number
  stopwatchCoverage?: number
}): number {
  const chains = Math.max(0, Number(params.chainCount) || 0)
  const ults = Math.max(0, Number(params.ultimateCount) || 0)
  const coverage = Math.max(0, Math.min(1, Number(params.stopwatchCoverage ?? 1)))
  return chains * INSCRIPTION_CHAIN_EXTENSION_SECONDS
    + coverage * (chains * Math.max(0, Number(params.chainActionSeconds) || 0)
      + ults * Math.max(0, Number(params.ultimateActionSeconds) || 0))
}
