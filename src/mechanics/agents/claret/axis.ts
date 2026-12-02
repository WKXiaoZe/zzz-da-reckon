import type { AgentAxisActionExpandInput } from '@/mechanics/typesHooks'
import type { StackActionCost } from '@/core/stunAxisStack'
import { GASH_PER_LAYER } from '@/mechanics/gashMaim'
import {
  BLOOD_BURIAL_MOVE_ID, BURIAL_INTERRUPT_RATIO, BURIAL_SECONDS,
  CLEAVE_ENTRY_MOVE_ID, CLEAVE_ENTRY_SECONDS,
} from './constants'

/**
 * 打断版葬血强袭的**轴内伪块 key**（用户口径 2026-10-12：「你可以把它作为一个单独的招式」）。
 *
 * 它在 catalog 里没有对应行（`1611014` 是完整版），故走 `expandAxisAction` 展开成真实招式：
 * 上挑（1611011）+ 完整版葬血强袭行（1611014，时间由模块按 `BURIAL_INTERRUPT_RATIO` 折算——
 * 但轴内时间门控用的是 `StackActionCost.actionTime`，所以这里**直接给折算后的时长**）。
 */
export const CLARET_INTERRUPT_BURIAL_BLOCK_ID = 'claret-burial-interrupted'

/**
 * 轴内伪块展开（CC-43f 协议，先例 = 希格莉德破阵连段）：把「葬血强袭·打断」展开成真实招式。
 *
 * 时间口径：打断版 = 入场上挑 0.567s + 三连横斩 2.317s × 50% = **1.7255s**；
 * 完整版 = 2.884s（既有 `combos['claret-burial']` 走 moves 求和，无需展开）。
 * 数值口径由 `buildClaretExecutions` 的打断行负责（伤害/失衡/喧响减半）——本函数只管**时间门控**。
 */
export function expandClaretAxisAction(input: AgentAxisActionExpandInput): StackActionCost[] | undefined {
  if (input.moveId !== CLARET_INTERRUPT_BURIAL_BLOCK_ID) return undefined
  const entryTime = input.actionTimeOf(CLEAVE_ENTRY_MOVE_ID) || CLEAVE_ENTRY_SECONDS
  const bodyTime = input.actionTimeOf(BLOOD_BURIAL_MOVE_ID) || BURIAL_SECONDS
  return [{
    slot: input.slot,
    // 用真实 moveId 进栈 ⇒ 它的轴内次数会被 `axisActionCounts`/`axisSequence` 记到 1611014 上，
    // 与「完整版」同键累加——两者对残痕的消耗/毁伤完全一致（用户口径），故同键是**正确**的。
    moveId: BLOOD_BURIAL_MOVE_ID,
    count: input.count,
    actionTime: entryTime + bodyTime * BURIAL_INTERRUPT_RATIO,
    energyCost: 0,
    decibelCost: 0,
    startTime: input.startTime,
  }]
}

/**
 * **轴内残痕时序推演**（用户口径 2026-10-12）——回答「这一轮失衡轴内打了 6 次还是 7 次毁伤」。
 *
 * 用户原话（本函数全部判据的出处）：
 *   「主要为了计算失衡轴内打了6次毁伤还是7次，是轴内专门计算的一个量，用于计算失衡内毁伤计数」
 *   「你知道招式可以积累残痕值。假设一开始1800残痕值进去，打3层毁伤，残痕值归零，
 *     然后又积累1800，又打毁伤3层。再积累600点，再打一次，如果时间足够，就可以在轴内打出7次」
 *   「轴模式下，失衡轴内是选取了部分内容拿来吃易伤。自动补足的内容全在非失衡去了，也就是说
 *     捏了多少消耗多少后，剩下的自动计算然后放在失衡轴外，吃不到易伤」
 *   「要吃，这就是为什么我要你建模轴内的残痕数值，需要判断这次残痕是否达标，能否消耗残痕造成毁伤」
 *
 * ## 语义（与全局总量口径的关系）
 * 全局侧不变：**失衡轴从总量里选取一部分来做计数判定**（用户 2026-10-12 纠正），
 * 本函数只负责**轴内本地**的推演——按轴自身的**执行先后**逐条走：
 *   · 遇到**积累**类块（平A/EX/连携/终结… 即 `gash_buildup > 0` 的招式）→ 累加残痕值；
 *   · 遇到**消耗**类块（斩金断铁 1 层 / 葬血强袭 3 层）→ **先判够不够**：
 *     够 ⇒ 扣层、该次毁伤**触发**；不够 ⇒ 招式本体照打（伤害/失衡/时间不减免），**但毁伤不触发**
 *     （用户口径「不是说你这个招式就一定能消耗残痕打出毁伤的」）。
 *
 * ⚠ 与「自动补足」的分工（用户口径）：轴内捏了多少就消耗多少；**剩下的层数在轴外**按
 *   `computeClaretSharpResource` 的既有口径自动补足（那部分吃不到失衡易伤）。
 *   ⇒ 本函数产出的 `consumed` 要从轴外可消耗层数里**扣掉**（同一池、总量守恒）。
 *
 * @fact agent:1611/轴内残痕时序 口径: 轴内以**单窗模板**按执行先后推演，消耗招**逐段**判定：每段有1层才扣层并触发1次毁伤，不够则该段不触发但招式本体照打；单窗结果×实际窗数（每窗都从同一进轴值起算），轴内消耗层从轴外「自动补足」的可消耗层里扣除（同一池、总量守恒） | 据 用户@2026-10-12（「假设一开始1800残痕值进去，打3层毁伤，残痕值归零，然后又积累1800，又打毁伤3层。再积累600点，再打一次…就可以在轴内打出7次」+「需要判断这次残痕是否达标，能否消耗残痕造成毁伤」）·复核@2026-10-12·复核@2026-12-02 | 验 src/mechanics/__tests__/claretAxisGash.test.ts | 锚 src/mechanics/agents/claret/axis.ts#simulateAxisGashTimeline + src/mechanics/agents/claret/resource.ts#buildClaretResourceSource | 信 确认
 * ⟳复核: 若官方给出残痕的时长/衰减子句（当前无），或轴编辑器改为支持「同一块跨窗携带残痕状态」，重核本推演 | 到期 2027-03-31
 */
/** 轴内残痕推演的**一步**（`simulateAxisGashTimeline` 的轨迹元素；判据 29：同形状只写一次） */
export interface AxisGashStep {
  moveId: string
  /** 该步是积累还是消耗 */
  kind: 'gain' | 'consume'
  /** 积累步骤 = 增加的点数/600（层）；消耗步骤 = 该次要消耗的层数 */
  layers: number
  /** 消耗步骤：是否真的够层并触发了毁伤（积累步骤恒 true） */
  fired: boolean
  /**
   * **该步发生的时刻**（秒，相对失衡窗口起点）——用户口径 2026-10-12：
   * 「你的毁伤我还是没看到哪里写了触发时间点，触发多少次」。
   * 消耗步骤的该值即**毁伤触发时间点**；兜底平A填充记 0（见 `expandSequenceToMoveIds` 注释）。
   */
  at: number
  /** 该步执行后池内的残痕点数（展示用：让用户看到「打之前有多少、打完剩多少」） */
  poolAfter: number
  /** 该步所属**失衡窗口序号**（从 1 起；0 = 不限窗，如跨窗合计的兜底平A填充） */
  window: number
}

export function simulateAxisGashTimeline(input: {
  /**
   * 该槽位轴内**逐次执行序列**（`cfg.axisSequence`，已按槽切分）。
   * ⚠ 跨槽位并行 ⇒ 只看本槽的相对先后（调用方保证已切分）。
   */
  sequence: ReadonlyArray<{ moveId: string; count: number; startTime?: number; window: number }>
  /** moveId → 该招一发的残痕积累表值（%）；不在表里 = 0（不积累） */
  gashByMoveId: Readonly<Record<string, number>>
  /**
   * 进轴时敌人身上已有的残痕值（%，已 × 积蓄效率）。
   * 口径 = 轴外阶段攒下的值；由调用方给出（见 `buildClaretResourceSource`）。
   */
  entryGashValue: number
  /** 各消耗类 moveId → 该招一次消耗的层数（斩金断铁 1 / 葬血强袭 3） */
  consumePerCastByMoveId: Readonly<Record<string, number>>
  /** 残痕值 → 层（每层 600 点） */
  perLayer?: number
  /** 覆盖该序列各 moveId 的**实打次数**（缺省 = `count`）；用于「一次块含多段」的折算 */
  castsByMoveId?: Readonly<Record<string, number>>
  /**
   * 轴内 `basic` 块的**残痕秒均**（%/s）——平A 在轴里的单位是**秒**不是「次」
   * （`StunAxisAction`：「basic 单位=秒，其余单位=次」）。
   *
   * ⚠ 两条积累口径必须分开（2026-10-12 实测缺口）：
   *   · 招式块（锻星/EX/连携…）：`gash_buildup` 是**每发**值 ⇒ 积累 = 表值 × 次数；
   *   · `basic` 块：`count` = **秒数**，而 `gash_buildup` 表里的平A值是**每次命中**（血锻#3 = 55.3/次、
   *     0.553s/次 ⇒ 100/s），直接按「秒数 × 表值」会算错一个数量级 ⇒ 必须用**秒均**。
   *   不传 ⇒ `basic` 块不积累（旧行为，逐位不变）。
   */
  basicGashPerSec?: number
  /**
   * **残痕积蓄效率倍率**（= 1 + 核心 50% + 影画1 20%，见 `buildupMultiplier`）。
   *
   * ⚠ 必须传（2026-10-12 用户指出「我觉得你的积蓄效率没有计算」——实测确实漏了）：
   * 轴内推演原用**原始表值**累加，而全局口径用 `baseGash × buildupMultiplier` ⇒ 两处不同源，
   * 轴内被系统性低估 1/1.5（默认 C0 = ×1.5、C1 起 ×1.7）。
   * 实测影响：标准轴两次葬血强袭之间原始 1529.9 点（2.55 层，**判为不够**）；
   * ×1.5 后 = 2294.9 点（3.82 层，**实际够**）——漏倍率会把「够」误判成「不够」。
   * 缺省 1（不缩放）= 显式声明「不吃效率」的调用方才这么传。
   */
  buildupMultiplier?: number
  /**
   * **单次积累上限**（点数；`GASH_MAX_STACKS × GASH_PER_LAYER` = 1800）。
   *
   * 用户口径 2026-10-12：「单次积累上限1800，我只能1800进去。当然后面也能积攒出1800」
   * —— 即敌人身上**同时存量上限 3 层**：池子攒到 1800 就不再涨（超出溢出浪费），
   * 但**消耗掉之后可以再攒满 1800**（这正是「后面也能积攒出1800」）。
   * 缺省不封顶（0/undefined）——只有声明了上限的资源才需要。
   */
  maxGashValue?: number
}): {
  /** 轴内触发的毁伤次数（= 真正扣掉层数的那几次） */
  maimCount: number
  /** 轴内实际消耗的层数 */
  consumedLayers: number
  /** 走完整条序列后剩余的残痕值（%）——归还给轴外继续结算 */
  gashValueAfter: number
  /** 消耗块里因层数不足而**没触发**毁伤的次数（用户要看的「差几次」） */
  unfiredMaim: number
  /**
   * 未触发那几次合计**差多少点**（真实缺口；不是「每次 1 层 × 600」的近似）。
   *
   * 口径 = Σ `max(0, 该次所需点数 − 当时池内点数)`。实测（标准轴 C0、起手 1800）：
   * 第二次葬血强袭时池内 1687 点、需 1800 ⇒ 差 **113 点**（0.19 层）；
   * 若按「差 1 层 = 600 点」汇报会**高估 5 倍**。
   */
  unfiredPoints: number
  /** 逐条推演轨迹（展示 / 判据用） */
  steps: AxisGashStep[]
} {
  const perLayer = Math.max(1, Number(input.perLayer ?? GASH_PER_LAYER))
  const eff = Math.max(0, Number(input.buildupMultiplier ?? 1))
  // 单次存量上限（点数）：0/缺省 = 不封顶；>0 = 池子攒满即溢出（用户口径「单次积累上限1800」）
  const cap = Math.max(0, Number(input.maxGashValue ?? 0))
  const clampPool = (v: number) => (cap > 0 ? Math.min(cap, Math.max(0, v)) : Math.max(0, v))
  let gash = clampPool(Number(input.entryGashValue))
  /**
   * 进轴值**每窗开头都重置**（用户口径 2026-10-12）：
   * 「我预设开头给1800，每个轴开头都该给1800呀。你这个静默清零搞得轴都没效果了，那轴的复制性呢」。
   *
   * 语义依据：轴是**每窗重放的模板**（`schedule` 按 `winAlloc` 把同一套 `actions` 铺到每个失衡窗口），
   * 所以「进轴时敌人身上有多少残痕」在每个窗口入口都成立——不是「整局只送一次」。
   * ⚠ 残痕本身跨窗保留（池子不清），但**进轴值是每窗的初值**（池至少有这么满）。
   *   实测修正前：第 2 窗 t=0 那次葬血强袭读到上窗残留 0 ⇒ 静默不触发（轴等于失效一半）。
   */
  const entryValue = clampPool(Number(input.entryGashValue))
  let curWindow = input.sequence[0]?.window ?? 1
  let maimCount = 0
  let consumedLayers = 0
  let unfiredMaim = 0
  let unfiredPoints = 0
  const steps: AxisGashStep[] = []
  for (const entry of input.sequence) {
    // ⚠ 时刻取自**序列条目本身**（`entry.startTime`），不能用「moveId → 时刻」的映射：
    //   同一 moveId 可在轴里出现多次且时刻不同（标准轴的两次打断葬血强袭 = 0s / 10.9s），
    //   映射会让它们互相覆盖（实测两次都显示 10.9s）。
    const at = Math.max(0, Number(entry.startTime ?? 0))
    // 进入新窗口 ⇒ 池子抬到「进轴值」（每窗初值；`window` 0/缺省 = 不限窗，不重置）
    const win = Number(entry.window)
    if (win > 0 && win !== curWindow) {
      curWindow = win
      gash = clampPool(Math.max(gash, entryValue))
    }
    const raw = Number(input.castsByMoveId?.[entry.moveId] ?? entry.count)
    // ⚠ `basic` 的 count 是**秒数**（可为小数）⇒ **不得 floor**（会把 3.3745s 截成 3s、
    //   少算 0.3745×秒均 ≈ 45 点；2026-10-12 用户指出「中间积攒不够吗」时查出）。
    //   其余招式块 count = 施放次数（整数语义），仍按 floor 走。
    const count = Math.max(0, entry.moveId === 'basic' ? raw : Math.floor(raw))
    if (count <= 0) continue
    const consumePerCast = Number(input.consumePerCastByMoveId[entry.moveId] ?? 0)
    if (consumePerCast > 0) {
      /**
       * 消耗块：**逐段**判（不是逐次施放）—— 用户口径 2026-10-12：
       * 「那他的1200也够触发2次啊」。
       *
       * 原文依据：葬血强袭 = 「向前方发动**连续3次横向斩击**…**每次**横向斩击命中持有[残痕]的敌人时，
       * 对目标触发[毁伤]…招式内最多可以连续触发3次」。斩金断铁 = 单段横斩（1 段）。
       * ⇒ **每一段各自消耗 1 层、各自触发 1 次毁伤**，段与段互不依赖。
       *   池里 2 层时：第 1 段✅ 第 2 段✅ 第 3 段❌ ⇒ **触发 2 次**（不是「不够 3 层就 0 次」）。
       *
       * ⚠ 旧实现按「一次施放」判 `pool >= consumePerCast` ⇒ 要么满 3 次、要么 0 次 —— 这是**真缺陷**：
       *   实测标准轴第 3 窗池 1266 点（2 层）本应触发 2 次，却报 0 次 + 3 次「未触发」。
       */
      for (let cast = 0; cast < count; cast++) {
        // 一次施放 = `consumePerCast` 段；逐段结算
        for (let seg = 0; seg < consumePerCast; seg++) {
          const pool = Math.floor(gash / perLayer)
          const fired = pool >= 1 // 每段只需 1 层
          if (fired) {
            // ⚠ 扣的是**层**（整数），不是「按比例扣点数」：残痕以层为原子消耗
            gash = clampPool(gash - perLayer)
            consumedLayers += 1
            maimCount += 1
          } else {
            // 不够：招式本体照打（调用方另行结算），但该段**不触发毁伤**、不扣层。
            unfiredMaim += 1
            unfiredPoints += Math.max(0, perLayer - gash)
          }
          steps.push({ moveId: entry.moveId, kind: 'consume', layers: 1, fired, at, poolAfter: gash, window: win })
        }
      }
      continue
    }
    // 积累块：`basic` 的单位是**秒** ⇒ 用秒均；其余招式按「表值 × 次数」
    if (entry.moveId === 'basic') {
      const perSec = Math.max(0, Number(input.basicGashPerSec ?? 0))
      if (perSec <= 0) continue
      // × 积蓄效率（与全局口径同源：`baseGash × buildupMultiplier`）
      const total = perSec * count * eff
      gash = clampPool(gash + total)
      steps.push({ moveId: entry.moveId, kind: 'gain', layers: total / perLayer, fired: true, at, poolAfter: gash, window: win })
      continue
    }
    const gain = Number(input.gashByMoveId[entry.moveId] ?? 0)
    if (gain <= 0) continue
    const total = gain * count * eff
    gash = clampPool(gash + total)
    steps.push({ moveId: entry.moveId, kind: 'gain', layers: total / perLayer, fired: true, at, poolAfter: gash, window: win })
  }
  return { maimCount, consumedLayers, gashValueAfter: gash, unfiredMaim, unfiredPoints, steps }
}
