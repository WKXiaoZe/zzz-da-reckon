import type { AgentSkills } from '@/types/catalog'
import type { AxisGashStep } from './axis'

/**
 * D2（CC-359）：本模块私有的 ModuleFeedback 成员——只有本文件读写（claretNextRoundFeedback 写、
 * claretConverge 读），声明随模块走，不堆在 `mechanics/types.ts`。仍是 `ModuleFeedback` 的成员
 * （模块扩充，纯类型、零运行时）；被第二处引用时请迁回公共接口。
 */
declare module '@/mechanics/types' {
  interface ModuleFeedback {
    /** 克拉蕾额外能力「全队触发[浸染]回 300 喧响（18s CD）」的整局总量（converge 相位写 `extraSelfDecibelReward`） */
    claretInfectionDecibel?: number
  }
}

/**
 * D2（CC-359）：本模块私有的 cfg 字段——只有本文件读写，声明随模块走，不再堆在 `types/resource/config.ts`。
 * 仍是 `CharacterOperationConfig` 的成员（模块扩充，纯类型、零运行时）；被第二处引用时请迁回公共接口。
 */
declare module '@/types/resource/config' {
  interface CharacterOperationConfig {
    /** 技能表缓存：buildCharConfig 写，供 computeClaretBasicPerSecFromCfg 现算两套基准 */
    claretSkills?: AgentSkills
    /** 各招式「割伤」值（moveId → 值，只收 >0） */
    claretGashByMoveId?: Record<string, number>
    /** 「致残」伤害倍率（技能表，缺省 1625.6） */
    claretMaimDamageMultiplier?: number
    /** 常态平A基准段 moveId（catalog basicBenchmarkMoveId 优先，回落第 3 段） */
    claretNormalBenchmarkMoveId?: string
    /** 铭刻态基准段 moveId（常量 INSCRIPTION_BENCHMARK_MOVE_ID） */
    claretInscriptionBenchmarkMoveId?: string
    /** 锐度自然回复/秒（level60.sharpnessRegen） */
    claretSharpnessAutoPerSec?: number
    /** 常态平A基准段的锐度获取/秒 */
    claretNormalAttackSharpnessPerSec?: number
    /** 常态锐度/秒（取 claretSharpnessAutoPerSec） */
    claretNormalSharpnessPerSec?: number
    /** 连携技动作时长（秒） */
    claretChainActionSeconds?: number
    /** 终结技动作时长（秒） */
    claretUltimateActionSeconds?: number
    /** 铭刻态占比（机制设置，夹到 0–1） */
    claretInscriptionShareSetting?: number
    /** 连携技落在窗口内的覆盖率 */
    claretChainInWindowCoverage?: number
    /** 两态加权后的平A失衡/秒 */
    claretBasicDazePerSec?: number
    /** 常态平A伤害倍率/秒 */
    claretNormalDamagePerSec?: number
    /** 铭刻态平A伤害倍率/秒 */
    claretInscriptionDamagePerSec?: number
    /** 克拉蕾秘血铸锋（锐能强特）单次动作时长（秒，倍率表） */
    claretExActionTime?: number
    /** 克拉蕾秘血铸锋（锐能强特）单次喧响回复（倍率表行） */
    claretExDecibelRecovery?: number
    /** 克拉蕾葬血强袭基础伤害倍率（倍率表 1611014 damage 行） */
    claretBloodBurialDamageMultiplier?: number
    /** 葬血强袭（1611014）失衡/喧响表值——融合行需显式覆盖，见 `claretCleaveEntryDamage` */
    claretBloodBurialDaze?: number
    claretBloodBurialDecibel?: number
    /** 葬血强袭入场段「斩金断铁·上挑」（1611011）时长（秒，catalog actionTime；缺省 `CLEAVE_ENTRY_SECONDS`） */
    claretCleaveEntrySeconds?: number
    /** 葬血强袭三连横斩段（1611014）时长（秒，catalog actionTime；缺省 `BURIAL_SECONDS`） */
    claretBurialSeconds?: number
    /** 葬血强袭入场段「斩金断铁·上挑」（1611011）的伤害/失衡/喧响表值（融合发行用） */
    claretCleaveEntryDamage?: number
    claretCleaveEntryDaze?: number
    claretCleaveEntryDecibel?: number
    /** 葬血强袭打断次数（交互栏 `claretBurialInterruptCount` 的 cfg 镜像） */
    claretBurialInterruptCount?: number
    /** 克拉蕾命座等级（用于二命锐能额外回复） */
    claretCinemaLevel?: number
  }
}

/**
 * D2（CC-359/360）：本模块私有的结果字段——只有本文件读写，声明随模块走，不堆在 `types/resource/agentResources.ts`。
 * 仍是 `CharacterResourceResult` 的成员（模块扩充，纯类型、零运行时）；被第二处引用时请迁回公共接口。
 */
declare module '@/types/resource/agentResources' {
  interface CharacterResourceResult {
    /** 克拉蕾残痕/锐能资源明细 */
    claretSharpResourceSource?: ClaretSharpResourceSource
  }
}

// ===== 本模块私有的结果类型（D2 / CC-360：原在 types/resource/agentResources.ts，只有本文件引用）=====

/** 克拉蕾残痕/锐能资源明细（v12 口径 2026-09-03） */
export interface ClaretSharpResourceSource {
  /** 残痕值来源（%）：平A（两态秒均×时间）+ **其余全部招式**（实打次数 × `gash_buildup` 表值），已 × 积蓄效率 */
  gashValuePct: number
  /** Rank and setting snapshot used by the generic team pool allocator. */
  maimDamageRank?: number
  maimPriorityBias?: number
  /** 其中平A 贡献（%）——两态基准秒均 × 平A时间 × 积蓄效率 */
  basicGashValuePct?: number
  /** 其中「其余招式」贡献（%）= Σ 实打次数 × 该招 gash_buildup 表值 × 积蓄效率 */
  moveGashValuePct?: number
  /** 残痕积蓄效率倍率 = 1 + 核心被动 50%（Lv7，猩红铭刻期间近似常驻）+ 影画1 20%（锐暴命中近似常驻；★R55 订正，旧写「影画2」是两档互换） */
  gashBuildupMultiplier: number
  /** 残痕层数 = floor(残痕值 / 100)，上限 3 层（溢出浪费） */
  gashStacks: number
  /** 进轴时已攒的残痕值（点数，来自轴编辑器 `StunAxis.entryGash`；非轴 = 0）。
   *  存量直接进池、**不吃积蓄效率倍率**（与琢形送层同口径）。 */
  entryGashPoints?: number
  /** **轴内**触发的毁伤数（按轴内执行先后推演得出；非轴 = 0）——展示用（吃失衡易伤的那部分） */
  axisMaim?: number
  /** 轴内因残痕不足而**未触发**的毁伤次数（招式本体照打但不消耗残痕）——展示用，>0 时页面告警 */
  axisMaimUnfired?: number
  /** 未触发那几次合计**差多少点**（真实缺口；用于展示「还差多少」并判断能否靠起手补足） */
  axisMaimUnfiredPoints?: number
  /**
   * 让轴内毁伤**全部触发**所需的最小进轴起手点数（二分求得，受单次上限 1800 钳制）。
   * `null` = 连上限都不够（需在轴内多放积累块，或减少消耗块）。非轴 / 已全触发 = 当前起手值。
   */
  minEntryForAllMaim?: number | null
  /** 轴内残痕逐步轨迹（含**毁伤触发时间点** `at` 与每次打前/打后的池内点数 `poolAfter`）——展示用。
   *  用户口径 2026-10-12：「你的毁伤我还是没看到哪里写了触发时间点，触发多少次」。 */
  axisGashSteps?: AxisGashStep[]
  /** 反制支援送层数（= 整组化解的控制技组数）：琢形「重击命中**直接**添加1层[残痕]」，
   *  每组 +600 点且**不吃积蓄效率倍率**（用户口径 2026-09-12）；0 = 本次计算没有反制支援。 */
  counterAssistGashStacks?: number
  /**
   * **对团队残痕池的申报需求（层）——与池无关**（双锋御队用）。
   *
   * = 斩金断铁声明次数 ×1 + 葬血强袭声明次数 ×3（**不含**自动补足的葬血强袭，那部分按定义
   * 就是「吃池里剩下的」⇒ 拿它当申报需求会自我引用：本槽拿到的层越少，申报需求越小，
   * 越拿不到层，形成死锁）。单锋御队无人读本字段。
   */
  gashPoolDeclaredLayers: number
  /** 血华誓毁伤需求**段数**（斩金断铁×1 + 葬血强袭×3/次 + 影画6 连携/终结各1）——**展示用总量**。
   *  按「招式段数」算（葬血强袭每次 3 段）；`gashStackConsumed` 按「层数」算，自动补足那发部分消耗时两者会差几层。
   *  ⚠ 不等于层预算：影画6 原文「不消耗[残痕]」⇒ 层预算只含斩金断铁/葬血强袭（R54 修正）。 */
  maimDemand: number
  /** 实际消耗的残痕层数 = 轴内消耗 + 斩金断铁 + 葬血强袭（声明+自动补足），已 × 覆盖率。
   *  ★ 2026-10-09 起**不再被滑块封顶**——滑块声明的那几次先扣，剩余层数一律由葬血强袭打完；
   *  层预算**不含**影画6（它不消耗残痕，R54）。
   *  ★ 2026-10-12 轴内先扣：轴内那部分由轴时序推演给出（`axisGashConsumed`），轴外只结算剩下的层。
   *  ⇒ 拆解恒等式 = `gashStackConsumed === axisGashConsumed + maimFromCleave + maimFromBurial`。 */
  gashStackConsumed: number
  /** **轴内**消耗的残痕层数（轴外拆解项的第三个来源；非轴 = 0）。与 `axisMaim` 同段推演，
   *  正常轴内每层一次毁伤 ⇒ 两者通常相等，但 `axisMaim` 是**触发次数**、本字段是**层数**。 */
  axisGashConsumed: number
  /** 触发毁伤次数 = 消耗残痕层数 + 影画6 不消耗残痕的单体毁伤 */
  maimCount: number
  /** 斩金断铁触发的毁伤数 */
  maimFromCleave: number
  /** 葬血强袭触发的毁伤数（含自动补足的那些次） */
  maimFromBurial: number
  /** 影画6 连携/终结重击直接触发的单体毁伤数（不消耗残痕） */
  maimFromC6: number
  /** **葬血强袭实际结算次数** = 滑块声明 + 自动补足（剩余层数 ÷ 3 向上取整）。
   *  引擎按它发行行（伤害/失衡/喧响/时间）——用户口径 2026-10-09「剩下的自动用葬血强袭打完」。 */
  burialCastsSettled: number
  /** 其中**自动补足**的次数（= `burialCastsSettled` − 滑块声明值），用于资源卡展示「自动 ×N」 */
  autoBurialCasts: number
  /** 参与锐能账本的终结技次数（锐能额外来源 10/次） */
  ultimateCount: number
  /** 平A伤害秒均（%）＝常态基准 345.21 与铭刻基准 531.88 按铭刻时间占比加权 */
  basicDamagePerSec: number
  /** 平A失衡秒均（%）＝两态基准同法加权 */
  basicDazePerSec: number
  /** 平A残痕积累秒均（%）＝血锻 100/s 与锻星 120/s 同法加权（catalog `gash_buildup` 行） */
  basicGashPerSec: number
  /** 铭刻平A时间占比 0–1（账本推导或面板滑块覆盖） */
  inscriptionBasicTimeShare: number
  /** 占比来源：ledger = 由锐能账本推导（默认）；manual = 面板滑块覆盖 */
  inscriptionBasicTimeShareSource: 'ledger' | 'manual'
  /** 常态锐能产出合计（/s）= 自动累积（接战时间基准）+ 血锻招式增益 */
  normalSharpnessPerSec: number
  /** 锐能基础自动累积（/s，catalog `level60.sharpnessRegen`） */
  sharpnessAutoPerSec: number
  /** 常态血锻四式的锐能招式增益（/s，catalog `sharpness_gain` 列） */
  normalAttackSharpnessPerSec: number
  /** 账本推导出的常态平A时间（秒）＝轮数 × 攒能秒数 */
  normalBasicTimeNeeded: number
  /** 铭刻平A时间（秒）＝轮数 × 单窗时长 + 总延长秒 */
  inscriptionBasicTime: number
  /**
   * **单窗**基础时长（秒）：raw 基础 16s；**影画2「最大持续时间延长2秒」⇒ 18s**（★ R55 建模）。
   * ⚠ 与 `inscriptionWindowSeconds` 区分：那个是**总延长秒**（连携×2s + 停表白送），这个是**每轮窗口本身**。
   */
  inscriptionWindowSecondsPerEntry: number
  /** 本结果的命座档（影画2 起单窗 +2s，展示层据此标注） */
  cinemaLevel: number
  /** 账本推导出的铭刻平A时间占比（面板未覆盖时的口径，供展示对照） */
  derivedInscriptionTimeShare: number
  /** 平A时间能支撑的进场轮数（常态攒能 → EX 进场 → 铭刻窗口），= EX 发数 */
  inscriptionEntries: number
  /** 全局总延长秒（连携×2s + 停表白送时长）——总额口径一次性加到铭刻总时间 */
  inscriptionWindowSeconds: number
  /** 自动累积的时长基准 = 接战时间（秒，前后台都回；用户口径 2026-09-11） */
  combatTime: number
  /** 单次进场锐能成本（60） */
  sharpnessPerEntry: number
  /** 锐能总量 = 进场 60（勘域 180s 一次）+ 终结技 ×10（单次上限不参与总量口径） */
  sharpnessGain: number
  /** 跨槽锐能给养（点）——3.4.3 知更鸟终结技「全队[锋御]固定回复 20 点锐能」；0 = 本局无来源 */
  sharpnessGiftFromTeam: number
  /** 锐能可负担的秘血铸锋次数 = floor(锐能 / 60) */
  affordableExCount: number
  /** 锐能消耗（秘血铸锋 60/次） */
  sharpnessSpend: number
  sharpnessRemaining: number
  note: string
}
