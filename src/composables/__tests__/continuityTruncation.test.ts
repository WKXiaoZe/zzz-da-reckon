/**
 * **连续失衡进结算侧**（kStar 判据 + 覆盖率吃「末窗时钟截短」）。
 *
 * 口径与实测：`docs/mcp-cinema-interval-uplift.md` §5.9 ⑥⑦⑧；预测与逐条对账：
 * `.zc/perf/PREDICTION-continuous-engine.md`；任务书 `.claude/TASK-continuous-stun-engine.md`。
 *
 * ## 修的是什么（缺口）
 * 分析层（`cinemaUpliftFrontier#scanKFrontier`）早就会「末窗截短兑现」，但**结算侧**（`solveTeam`）的
 * kStar 判据是 `floor(cont) ≥ K` ⇒ 交付的 K 永远 ≤ floor(cont) ⇒ `K×W ≤ effTime` ⇒ **时钟截断在结算侧
 * 构造不出来**（全库 `clippedByClock=0`）。本卡把同一条机制接进 kStar 与覆盖率。
 *
 * ## 判据（逐条带负控 / 反空洞）
 * ① **该升的升且按比例**：`auto-1371-1481-1451` C4 交付 K 从 2 升到 3，伤害落在
 *    「钉 K2 < 自由 < 钉 K3」带内（不是整窗跳变，也不是 K2 的照抄）；
 * ② **负控（真 A/B）**：`PROBE_STUN_CONT_TRUNC=off` ⇒ 同一格退回 K2 —— 证明①的上升**由本卡的判据造成**
 *    （负控与正例跑同一份代码、只差一个旗标；这是本文件最有力的一条）；
 * ③ **负控②（δ ≥ W 不采纳）**：`auto-1501-1511-1491` C4 的 K=4（钉窗实测 cont 2.288、δ≈60s ≫ W=25）
 *    在 `continuousStunClip` 上必须返回 null，且 C4 的交付池窗不得升到 4；
 * ④ **反空洞**：升 K 的那一格必须**真的经由**攒条截短路径——断 `capacityResolved===true`（走 kStar 结算）
 *    **且** 同源恒等式 `δ = K×W − 覆盖率×effTime`（逐位 ≈1e-9），**且** 展示侧读的 clip 与引擎报的 δ 相等；
 * ⑤ **core 纯函数三态**（0 / δ / null）+ 自洽性代数；
 * ⑥ **源码锁**：δ 的算式只此一份（不许在任何调用方重写）。
 *
 * ⚠ **已知口径（写在这里免得被当成缺陷）**：交付帧的池被 `withStunCountRebuilt` 按 K 重建 ⇒
 * 交付帧上 `continuousStunCount` **恒等于 K**，δ 读不出来。故反空洞断的是「δ 与覆盖率的差逐位一致」
 * 而不是「重算 δ」；δ 的原始值由 `convergence.stunContinuityClip` 如实上报。
 * ⚠ **锁必须在 `applyTeamToStore` 之后设**（装配会把 `enemy.stunCountLock` 复位；本文件第一版踩过，
 * 导致「钉 K4」的 cont 读成了自由收敛值 2.8899 而不是 2.2884）。
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { setupHarness } from '@/test/harness'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { setCalcOutputMemoEnabled } from '@/composables/resourceCalc/calcOutputMemo'
import { applyTeamToStore } from '@/composables/teamCompare'
import { teamPresets } from '@/data/teamPresets'
import { continuousStunClip, continuousStunCount } from '@/core/stunPool'
import { deliveredStunWindowClip } from '@/composables/resourceCalc/stunWindowDelivery'

const PRESET = 'auto-1371-1481-1451'
const C4 = 4

interface Frame {
  dmg: number
  pool: number
  cont: number
  coverage: number
  capacityResolved: boolean
  continuityClip: number
  overflow: number
  windowDuration: number
  effectiveTime: number
}

let H: Awaited<ReturnType<typeof setupHarness>>

/** 采一帧：`lock` 缺省 -1 = 自由收敛；**必须**在 `applyTeamToStore` 之后写（装配会复位锁）。 */
function frameOf(presetId: string, cinema: number, lock = -1): Frame {
  applyTeamToStore(H.config, teamPresets.find(p => p.id === presetId)!)
  H.config.setCinemaLevel(0, cinema)
  H.config.syncTeammateBuffsFromTeam()
  H.config.enemy.stunCountLock = lock
  const calc = useResourceCalc()
  const rr = calc.resourceResult.value!
  const pool = calc.stunPoolResult.value!
  return {
    dmg: calc.teamTotalDamage.value,
    pool: pool.stunCount,
    cont: continuousStunCount(pool),
    coverage: calc.stunCoverage.value,
    capacityResolved: rr.convergence.capacityResolved === true,
    continuityClip: rr.convergence.stunContinuityClip ?? 0,
    overflow: rr.overflowSeconds ?? 0,
    windowDuration: calc.windowDuration.value,
    effectiveTime: calc.stunEffectiveTime.value,
  }
}

beforeAll(async () => {
  H = await setupHarness(['', '', ''], { productionBasicWeights: true })
})
/** 旗标一改就必须绕过记忆化（键不含进程环境变量）⇒ 每条用例收尾复位 */
afterEach(() => {
  setCalcOutputMemoEnabled(true)
  H.config.enemy.stunCountLock = -1
  delete process.env.PROBE_STUN_CONT_TRUNC
})

describe('判据①：Δ<W 时 K 上升，且伤害落在「钉 K2 < 自由 < 钉 K3」带内', () => {
  it('auto-1371-1481-1451 C4：交付 K 从 2（改动前）升到 3', () => {
    const f = frameOf(PRESET, C4)
    expect(f.pool, '结算侧必须按截短后的第 3 窗交付（改动前为 K2）').toBe(3)
    expect(f.continuityClip, '且必须报出攒条侧截短 δ > 0').toBeGreaterThan(0)
    expect(f.continuityClip, 'δ 不得超过一窗上限').toBeLessThanOrEqual(f.windowDuration)
  })

  it('伤害按比例：钉 K2 < 自由收敛 < 钉 K3（实测 27.695 / 31.540 / 31.547 M）', () => {
    const pin2 = frameOf(PRESET, C4, 2)
    const pin3 = frameOf(PRESET, C4, 3)
    const free = frameOf(PRESET, C4)
    expect(pin3.dmg, '前置：钉 K3 必须高于钉 K2（多一窗易伤）').toBeGreaterThan(pin2.dmg)
    // 若结算侧只是把 K2 的读数抄过来 ⇒ 第一条红；若它按**整窗**虚高（覆盖 3 整窗）⇒ 第二条红。
    expect(free.dmg, `自由收敛低于钉 K2（截短被算亏了）：${(free.dmg / 1e6).toFixed(3)}M vs ${(pin2.dmg / 1e6).toFixed(3)}M`)
      .toBeGreaterThan(pin2.dmg)
    /**
     * ⚠ **2026-11-09 第 58 轮：原参照物失效，改为直接钉语义**（提交 e1dff696 的下游）。
     *
     * 原断言是 `free.dmg < pin3.dmg`，把「钉 K3 帧」当作**整窗虚高**的参照物 —— 那时锁定帧
     * 不报 δ（`stunContinuityClip` 只在 kStar 结算块里写），所以它按 3 个**整窗**算覆盖率，
     * 读数确实更高。e1dff696 让锁定帧也如实报 δ 之后，钉 K3 与自由帧**逐位同源**
     * （实测 dmg 31539594.59849368 两边相同、clip 都是 0.17515499944862545），
     * 于是「free < pin3」这个写法恒假 —— 不是判据想抓的东西消失了，而是**参照物变成了同类**。
     *
     * 判据本意（注释原文）是「若它按**整窗**虚高（覆盖 3 整窗）⇒ 红」。直接钉这个语义：
     * 交付覆盖率必须**严格小于** K 个整窗的覆盖率（差值就是 δ/effTime）。
     * 同时把「钉 K3 ≡ 自由帧」钉成断言 —— 这比原来更严（原来只要求有差且方向对）。
     */
    const fullWindowCoverage = (free.pool * free.windowDuration) / free.effectiveTime
    expect(free.coverage,
      `δ>0 却按整窗报覆盖率：实测 ${free.coverage.toFixed(9)} / 整窗 ${fullWindowCoverage.toFixed(9)}`,
    ).toBeLessThan(fullWindowCoverage)
    expect(free.coverage,
      '覆盖率差必须就是 δ/effTime（两条通路同源，不是各算一份）',
    ).toBeCloseTo(fullWindowCoverage - free.continuityClip / free.effectiveTime, 12)
    expect(pin3.dmg,
      `钉 K3 与自由帧必须同源（锁定帧也报 δ）：${(pin3.dmg / 1e6).toFixed(3)}M vs ${(free.dmg / 1e6).toFixed(3)}M`,
    ).toBeCloseTo(free.dmg, 6)
    // 且「按比例」而不是「掉一窗」：自由收敛必须**贴近**钉 K3 而不是钉 K2（δ=0.175s 只差 0.8%）
    expect(free.dmg / pin3.dmg, 'δ 只有 0.175s ⇒ 应贴近整窗，而不是像掉一窗那样落到 K2').toBeGreaterThan(0.99)
  })
})

describe('判据②：负控 —— 旗标关掉退回改动前（真 A/B，同一份代码只差一个旗标）', () => {
  it('PROBE_STUN_CONT_TRUNC=off ⇒ C4 退回 K2、不报 δ、伤害更低', () => {
    const on = frameOf(PRESET, C4)
    expect(on.pool, '正例：旗标开时交付 K3').toBe(3)
    setCalcOutputMemoEnabled(false)
    process.env.PROBE_STUN_CONT_TRUNC = 'off'
    try {
      const off = frameOf(PRESET, C4)
      expect(off.pool, '负控：旗标关时必须退回改动前的 K2').toBe(2)
      expect(off.continuityClip, '负控：旗标关时不得报 δ').toBe(0)
      expect(off.dmg, '负控：退回的读数必须显著低于正例（差的就是那一窗）').toBeLessThan(on.dmg)
    } finally {
      delete process.env.PROBE_STUN_CONT_TRUNC
      setCalcOutputMemoEnabled(true)
    }
  })
})

describe('判据③：负控 —— δ ≥ W 一律不采纳', () => {
  it('auto-1501-1511-1491 C4 的 K=4：cont 2.288、δ≈60s ≫ W=25 ⇒ 判不适用', () => {
    // 前置：钉 K=4 的那一帧才是「按 4 窗排」的读数（交付帧被重建过，cont 恒等于 K）
    const pinned = frameOf('auto-1501-1511-1491', C4, 4)
    expect(pinned.pool, '前置：钉 K4 时池报 4（引擎按 4 窗排）').toBe(4)
    expect(pinned.cont, '负控前提：K=4 的 cont 远小于 4（实测 2.288）').toBeLessThan(2.5)
    const delta = continuousStunClip({
      cont: pinned.cont, k: 4, windowDuration: pinned.windowDuration, effectiveTime: pinned.effectiveTime,
    })
    expect(delta, 'δ ≥ W ⇒ 必须返回 null（不适用），而不是一个「可截短」的数').toBeNull()
    // 结论：该格交付不得升到第 4 窗
    const free = frameOf('auto-1501-1511-1491', C4)
    expect(free.pool, '交付池窗不得升到 4（第 4 窗一秒都分不到）').toBeLessThanOrEqual(3)
  })
})

describe('判据④：反空洞 —— 升 K 的那一格真的经由攒条截短路径', () => {
  it('auto-1371-1481-1451 C4：capacityResolved + 同源恒等式 δ = K×W − 覆盖率×effTime', () => {
    const f = frameOf(PRESET, C4)
    expect(f.capacityResolved, '必须走 kStar 结算（不靠 outerExit 猜：两种实现下都报 stable）').toBe(true)
    expect(f.continuityClip, 'δ 必须 > 0（否则这一格是被别的路径推上去的）').toBeGreaterThan(0)
    /**
     * **同源恒等式**：`覆盖率 × effTime = K×W − δ`。两条通路（结算侧报的 `stunContinuityClip` 与
     * 伤害侧读的 `stunCoverage`）若各算一份，这里必然不闭合。
     */
    const implied = f.pool * f.windowDuration - f.coverage * f.effectiveTime
    expect(Math.abs(f.continuityClip - implied),
      `δ 与覆盖率不同源：报 ${f.continuityClip.toFixed(6)}s / 隐含 ${implied.toFixed(6)}s`).toBeLessThan(1e-9)
    // 展示侧同源：UI 用的是同一个算式（显示=计算），不许各拼一份
    const rr = useResourceCalc().resourceResult.value!
    expect(deliveredStunWindowClip(rr, f.windowDuration)).toBe(f.continuityClip)
  })
})

describe('判据⑤：core 纯函数三态（0 / δ / null）+ 自洽性代数', () => {
  it('cont ≥ K ⇒ 0；δ ∈ (0,W) ⇒ δ；δ ≥ W 或 T ≤ 0 ⇒ null', () => {
    const W = 18, eff = 180
    expect(continuousStunClip({ cont: 3.2, k: 3, windowDuration: W, effectiveTime: eff })).toBe(0)
    const d = continuousStunClip({ cont: 2.95, k: 3, windowDuration: W, effectiveTime: eff })!
    expect(d).toBeGreaterThan(2.13)
    expect(d).toBeLessThan(2.14)
    /**
     * **「为什么它不是放宽」的机器证据**：δ 的定义就是「把 δ 秒还给攒条刚好够开 K 窗」——
     * 可开窗数 = `cont·(T+δ)/T` 必须**恰好**等于 K（代数恒等，不是近似）。
     */
    const t = eff - 3 * W
    expect(2.95 * (t + d) / t).toBeCloseTo(3, 9)
    expect(continuousStunClip({ cont: 2.2, k: 3, windowDuration: W, effectiveTime: eff }), 'δ ≥ W').toBeNull()
    expect(continuousStunClip({ cont: 0.5, k: 11, windowDuration: W, effectiveTime: eff }), 'T ≤ 0').toBeNull()
  })
})

describe('判据⑥：源码锁 —— δ 的算式只此一份', () => {
  it('调用方不得重写 (k/cont − 1) 形态的截短算式', () => {
    const files = ['src/composables/resourceCalc/solveTeam.ts', 'src/composables/cinemaUpliftFrontier.ts']
    const offenders: string[] = []
    for (const f of files) {
      const src = readFileSync(f, 'utf8').split('\n')
      src.forEach((line, i) => {
        const code = line.replace(/\/\/.*$/, '')
        if (/\/\s*(cont|contAtK)\s*-\s*1\b/.test(code)) offenders.push(`${f}:${i + 1} ${line.trim()}`)
      })
    }
    expect(offenders, `截短算式出现第二份（必须走 core/stunPool#continuousStunClip）：\n${offenders.join('\n')}`)
      .toEqual([])
  })
})

describe('判据⑦：截短档「让得出 δ 秒」才采纳（假截短负控）', () => {
  it('auto-1431-1481-1491 C2 K=2：装配溢出 5.93s ≫ δ 0.94s ⇒ 不采纳，交付退回 K1', () => {
    /**
     * **这一格是全库 19 个升 K 格里唯一一条反例的守门人**。
     * 机制：K=2 那一轮已经因为「必要行装不下」被装配期砍了 4 行（5.93s），末窗缩短幅度**本来就由它决定**
     * ⇒ 再叠一个 δ 就是「没有秒数真的被扣两次」⇒「第 K 窗被时钟截短 δ 秒」这句话不成立。
     * 实测：不加这条判据时 K2 交付 37.446M，**低于** K1 的 37.541M（−0.25%）。
     */
    const f = frameOf('auto-1431-1481-1491', 2)
    expect(f.pool, '装配溢出已超 δ ⇒ 不得靠截短升到 K2').toBe(1)
    expect(f.continuityClip, '且不得报出 δ（这一格没有真的截短可让）').toBe(0)
    // 反空洞：负控对象真的存在——钉 K2 那一帧的装配溢出确实远大于 δ
    const pinned = frameOf('auto-1431-1481-1491', 2, 2)
    expect(pinned.pool, '前置：钉 K2 时池报 2').toBe(2)
    expect(pinned.overflow, '前置：该帧装配溢出 5.93s').toBeGreaterThan(5)
    const d = continuousStunClip({ cont: pinned.cont, k: 2, windowDuration: pinned.windowDuration, effectiveTime: pinned.effectiveTime })
    expect(d, 'δ 本身是有效的截短量（0.94s < W）').not.toBeNull()
    expect(pinned.overflow, '判据触发条件：装配溢出 > δ').toBeGreaterThan(d!)
  })
})
/**
 * ## 判据⑧~⑫：稳定停点入口门（2026-11-08，用户裁决「大胆做、以长期为主」）
 *
 * 背景：旧门只认 `outerExit === 'cycle'`，而全局 105 预设里 **100 支是 stable 退出** ——
 * 带宽下端的缓坡由「判据没有调用点」造成，不是判据错。本组判据守新增的 stable 路径。
 * 预测与逐条对账：`.zc/perf/PREDICTION-band-entry.md` §2c。
 */
/**
 * 稳定停点入口门：**默认开**（2026-11-08 用户裁决「下降无所谓，没人说现在才是标准的」）。
 * 全库实测 25 队 K 上升，其中 3 队（`auto-1611-*`）伤害下降 —— 那是同一物理模型的诚实结果
 * （钉 K+1 本身就低于钉 K），不是判据错。负控走 `PROBE_STUN_STABLE_BAND=off`（判据⑩）。
 *
 * 本 helper 保留 = 让用例**显式声明**它依赖这条路径（并清掉可能残留的 =off）。
 */
function withStableBand<T>(fn: () => T): T {
  setCalcOutputMemoEnabled(false)
  delete process.env.PROBE_STUN_STABLE_BAND
  try { return fn() } finally {
    delete process.env.PROBE_STUN_STABLE_BAND
    setCalcOutputMemoEnabled(true)
    H.config.enemy.stunCountLock = -1
  }
}

describe('判据⑧：稳定停点也进带 —— yidhari-roxy-lucia K 从 2 升到 3', () => {
  it('交付 K=3、报出 δ、走 kStar 结算（改动前是 K=2 / δ=0）', () => {
    const f = withStableBand(() => frameOf('yidhari-roxy-lucia', 0))
    expect(f.pool, '稳定停点必须能多认一档（改动前 K=2）').toBe(3)
    expect(f.continuityClip, '且必须报出攒条侧截短 δ').toBeGreaterThan(0)
    expect(f.capacityResolved, '必须走 kStar 结算（反空洞：不靠 outerExit 猜）').toBe(true)
  })

  it('缓坡连续：δ 越大 ⇒ 覆盖率增量越小（不是整窗跳变）', () => {
    /**
     * **这是用户「入口陡升」批评的机器判据**：分配器把 N 队按 δ 排序时，
     * `Δcov = (W − δ)/eff` 必须单调递减 —— 否则带内要么水平（=没做），要么跳变。
     */
    const small = withStableBand(() => frameOf('auto-1021-1481-1211', 0)) // δ≈17.8s（贴近带宽下端）
    const large = withStableBand(() => frameOf('auto-1501-1511-1491', 0)) // δ≈1.1s（贴近带宽上端）
    const dSmall = small.pool * small.windowDuration - small.coverage * small.effectiveTime
    const dLarge = large.pool * large.windowDuration - large.coverage * large.effectiveTime
    expect(dSmall, '前置：贴近下端的那队 δ 更大').toBeGreaterThan(dLarge)
    /** 带宽上端（δ 小）的窗口利用率更高 ⇒ 单位窗贡献更大 */
    const utilSmall = (small.windowDuration - dSmall) / small.windowDuration
    const utilLarge = (large.windowDuration - dLarge) / large.windowDuration
    expect(utilLarge, 'δ 小时窗口更满').toBeGreaterThan(utilSmall)
    expect(utilSmall, '但 δ 大时窗口仍分到正秒数（不是 0）').toBeGreaterThan(0)
  })
})

describe('判据⑨：负控 —— 用户锁失衡次数时不得被改 K', () => {
  it('lockedStunCount = 2 ⇒ 交付 K 必须仍是 2（引擎不许覆盖用户明确意图）', () => {
    const f = withStableBand(() => frameOf('yidhari-roxy-lucia', 0, 2))
    expect(f.pool, '用户锁 2 ⇒ 即使开了新门也不得升到 3').toBe(2)
  })
})

describe('判据⑩：负控 —— =off 时逐位退回改动前（默认开，2026-11-08 用户裁决）', () => {
  it('PROBE_STUN_STABLE_BAND=off ⇒ 稳定路径不存在，K=2 / δ=0 / cap=false', () => {
    setCalcOutputMemoEnabled(false)
    process.env.PROBE_STUN_STABLE_BAND = 'off'
    try {
      const off = frameOf('yidhari-roxy-lucia', 0)
      expect(off.pool, '关新门 ⇒ K 退回改动前的 2').toBe(2)
      expect(off.continuityClip, '关新门：不得报 δ').toBe(0)
      expect(off.capacityResolved, '关新门：不得走结算块').toBe(false)
    } finally {
      delete process.env.PROBE_STUN_STABLE_BAND
      setCalcOutputMemoEnabled(true)
    }
  })

  it('PROBE_STUN_CONT_TRUNC=off ⇒ 逐位等于改动前（新门也一起失效）', () => {
    setCalcOutputMemoEnabled(false)
    process.env.PROBE_STUN_CONT_TRUNC = 'off'
    try {
      const off = frameOf('yidhari-roxy-lucia', 0)
      expect(off.pool, '关旗标必须退回改动前的 K=2').toBe(2)
      expect(off.continuityClip, '且不得报 δ').toBe(0)
      expect(off.capacityResolved, '且不得走结算块').toBe(false)
    } finally {
      delete process.env.PROBE_STUN_CONT_TRUNC
      setCalcOutputMemoEnabled(true)
    }
  })
})

describe('判据⑪：反空洞 —— 升 K 后时间账仍闭合、delta 同源', () => {
  it('yidhari-roxy-lucia：δ 与覆盖率同源（恒等式逐位）且池=K', () => {
    const f = withStableBand(() => frameOf('yidhari-roxy-lucia', 0))
    const implied = f.pool * f.windowDuration - f.coverage * f.effectiveTime
    expect(Math.abs(f.continuityClip - implied),
      `δ 与覆盖率不同源：报 ${f.continuityClip.toFixed(6)} / 隐含 ${implied.toFixed(6)}`).toBeLessThan(1e-9)
    expect(f.continuityClip, 'δ < W（负控：δ ≥ W 一律不采纳）').toBeLessThan(f.windowDuration)
  })
})
/**
 * ## 判据⑬：覆盖率饱和的**闭式解**（2026-11-28，归因 §5.7 的 0.4473 冻结）
 *
 * ## 症状与旧结论
 * 扫 `enemy.stunTime`（其余全默认）时覆盖率 12→33 正常增长，**34 之后恒 0.4473**，
 * 且 `clipSec` 每 +1s 窗长 **+2.00s**。旧记录把它列为「未归因」，怀疑 δ 公式的
 * 「攒条速率不变」近似有问题。
 *
 * ## 归因（本组判据钉住的代数事实）
 * 记 `b` = 单次失衡所需失衡值（`bossStunValue`）、`ρ` = 窗外净攒条速率（`B/T`）、
 * `C = b/ρ` = **攒满一条失衡条要花的秒数**。则：
 *
 * ```
 * cont = T/C          （T = eff − K·W）
 * δ    = (K/cont − 1)·T = K·C − T = K·(W + C) − eff
 * ```
 *
 * 第二式是恒等式，不是近似 ⇒「窗长 +1s ⇒ δ +2s」的倍增**就是 K**（`dδ/dW = K = 2`），
 * 从来没有第二条机制。
 *
 * 于是覆盖率分两段：
 * - **充裕段** `K(W+C) ≤ eff`（cont ≥ K）：δ = 0，`cov = K·W/eff`（随 W 线性上升）；
 * - **饱和段** `K(W+C) > eff`（cont < K）：`cov = (K·W − δ)/eff = 1 − K·C/eff` ——
 *   **与 W 无关**，只由 K 与 C 定。
 *
 * 物理读法：有效时间被分成「窗内 K·W 秒」+「攒条 K·C 秒」两块（`K(W+C) = eff` 时正好分完）。
 * 所以 W 变大不是「覆盖率该跟着涨」，而是**把秒数从攒条挪到窗里**——总量守恒。
 * W 对覆盖率的**唯一**作用是通过整数 K（K 掉一档才跳一次）。
 *
 * ## 两点必须一起钉（否则只能解释一半）
 * ① 饱和段的具体数值（0.4473）= `1 − K·C/eff`，不是巧合；
 * ② **转折点** `W* = eff/K − C` 必须落在实测的「34 秒开始冻结」上 —— 这条才是「公式对」而不是
 *    「公式凑出同一个数」的判据：改一个与 W 无关的量（C 变了），转折点必须跟着移动。
 *
 * ## 为什么不是 bug（§5.7 三态判据的裁决）
 * 手册 §5.7 的三态：真实对局 δ 常常非零 ⇒ 生产受影响要修 / 只在人为拉长窗口时非零 ⇒ 诊断假象。
 * 实测走**第三条路**：δ 非零本身来自「末窗被时钟截短」这条机制（不是数值缺陷），
 * 且饱和值恰好等于「窗内秒 + 攒条秒 = 有效时间」的平衡解。
 * ⇒ 冻结是**模型正确的平衡解**，不是 bug。**不改引擎、不改时间账**。
 *
 * 实测（菲维丹 C2/C2/C0，`stunValue` 15486）：`C = 49.742s` 在 W=19/27/35/41/47/57/67 上
 * **逐位不变**（判据①）；转折 `W* = 180/2 − 49.742 = 40.26s` ⇒ `stunTime* = 33.26`，
 * 与「34 之后冻结」一致（判据③）。
 */
describe('判据⑬：覆盖率饱和是闭式解 1 − K·C/eff，不是 δ 公式的假象', () => {
  /**
   * 菲维丹（1641/1561/1581）：`REMIELLE_MAX_FLOWER_FEATHER_ROUNDS` 封顶使 K 在宽窗长区间恒 = 2，
   * 正好用来把 C 单独读出来。⚠ 必须 `recommendedBuild`（否则兜底防御套把攒条速率拉偏）。
   */
  const LUM_TEAM = [
    { agentId: '1641', cinemaLevel: 2, chainCountPerStun: 2 },
    { agentId: '1561', cinemaLevel: 2, chainCountPerStun: 2 },
    { agentId: '1581', cinemaLevel: 0, chainCountPerStun: 2 },
  ]

  /** 读一帧：**钉 K**（`stunCountLock`）⇒ 池不被 `withStunCountRebuilt` 重建 ⇒ cont/ρ 可读。 */
  async function pinned(stunTime: number, k: number) {
    const H2 = await setupHarness(LUM_TEAM as never, {
      productionBasicWeights: true,
      recommendedBuild: true,
      // 用显式敌人（不套 BASELINE_ENEMY、也不必吃产品默认）：本组只关心代数关系
      fixtures: { enemy: { stunValue: 15486, stunTime, battleTime: 180 } },
    })
    H2.config.enemy.stunCountLock = k
    await new Promise(r => setTimeout(r, 200))
    const calc = useResourceCalc()
    const pool = calc.stunPoolResult.value!
    const rr = calc.resourceResult.value!
    const W = calc.windowDuration.value
    const eff = calc.stunEffectiveTime.value
    const T = eff - k * W
    const rho = pool.totalStunBuildUp / T
    return {
      W, eff, T, rho,
      /** 攒满一条失衡条的秒数 = b/ρ（与 `T/cont` 同值，但用正面量算，不经过池的计数律） */
      C: pool.bossStunValue / rho,
      cont: continuousStunCount(pool),
      delta: rr.convergence.stunContinuityClip ?? 0,
    }
  }

  it('① C = b/ρ 与 W 无关（攒条速率 ρ 也不随窗长变）', async () => {
    const Cs: number[] = []
    for (const st of [12, 28, 40, 60]) {
      const f = await pinned(st, 2)
      Cs.push(f.C)
      // C 的两种读法必须一致（正面量 b/ρ ↔ 池的计数律 T/cont）——否则「C 是导出量」这句话不成立
      expect(f.C, 'st=' + st + ': b/ρ 与 T/cont 必须同源').toBeCloseTo(f.T / f.cont, 9)
    }
    for (const C of Cs) {
      expect(C, 'C 必须与窗长无关：实测 ' + JSON.stringify(Cs.map(x => +x.toFixed(3)))).toBeCloseTo(Cs[0], 6)
    }
  }, 120_000)

  it('② 恒等式 δ = K(W + C) − eff（饱和段逐位；充裕段恒 0）', async () => {
    for (const st of [34, 40, 50, 60]) {
      const f = await pinned(st, 2)
      const gap = 2 * (f.W + f.C) - f.eff
      // 饱和段：这一窗确实撑不住 ⇒ δ 就是「差额」
      expect(gap, '前置：st=' + st + ' 必须在饱和段（差额 > 0）').toBeGreaterThan(0)
      expect(f.delta, 'st=' + st + ': δ 应等于 K(W+C) − eff = ' + gap.toFixed(4) + 's').toBeCloseTo(gap, 9)
      // 「每 +1s 窗长 δ +K 秒」是这条恒等式的直接推论，**不是第二个机制**
      expect(2 * (f.W + f.C) - f.delta, 'st=' + st + ': K(W+C) = eff + δ（故 K(W+C) − δ = eff）必须闭合').toBeCloseTo(f.eff, 9)
    }
    // 充裕段：cont ≥ K ⇒ δ 不报（0），此时 cov 才能随 W 线性增长
    const loose = await pinned(12, 2)
    expect(2 * (loose.W + loose.C), '前置：st=12 在充裕段').toBeLessThan(loose.eff)
    expect(loose.delta, '充裕段不得报 δ').toBe(0)
  }, 120_000)

  it('③ 转折点 W* = eff/K − C 正好落在「34 秒开始冻结」', async () => {
    const f = await pinned(34, 2)
    /** 转折（解析）：`K(W*+C) = eff` ⇒ `W* = eff/K − C`；换算回 `stunTime` 要减掉队内失衡延时。 */
    const Wstar = f.eff / 2 - f.C
    /** 队内失衡延时 = W − stunTime（本队 +7：连携窗 4 + 琉音等延时 3）——从同一帧反解，不写死 */
    const teamBonus = f.W - 34
    const stunTimeStar = Wstar - teamBonus
    // 实测转折在 33~34 之间：33 还在充裕段（δ=0），34 已进饱和段（δ>0）
    expect(stunTimeStar, '转折 stunTime* 应在 33~34 之间，实测 ' + stunTimeStar.toFixed(2)).toBeGreaterThan(33)
    expect(stunTimeStar).toBeLessThan(34)
    // 两侧各验一格：33 无 δ、34 有 δ（这就是「34 之后冻结」的来源）
    const below = await pinned(33, 2)
    const above = await pinned(34, 2)
    expect(below.delta, '转折下方（33）不得报 δ').toBe(0)
    expect(above.delta, '转折上方（34）必须报 δ').toBeGreaterThan(0)
  }, 120_000)

  it('④ 饱和段覆盖率 = 1 − K·C/eff（与 W 无关，只由 K 与 C 定）', async () => {
    const preds: number[] = []
    for (const st of [34, 40, 50, 60]) {
      const f = await pinned(st, 2)
      // 覆盖率 = (K·W − δ)/eff = 1 − K·C/eff（用实测 δ 代入，验证与闭式解逐位一致）
      const closed = 1 - 2 * f.C / f.eff
      expect(2 * f.W - f.delta, 'st=' + st + ': K·W − δ 必须等于 eff − K·C')
        .toBeCloseTo(f.eff - 2 * f.C, 9)
      preds.push(closed)
    }
    for (const p of preds) {
      expect(p, '饱和段覆盖率必须与 W 无关：' + JSON.stringify(preds.map(x => +x.toFixed(5))))
        .toBeCloseTo(preds[0], 9)
    }
    /** 与手册 §5.7 表的 0.4473 同值（同一 `stunValue` 15486 的夹具 ⇒ 应吻合到小数点后 4 位） */
    expect(preds[0], '闭式解应复现 §5.7 的 0.4473，实测 ' + preds[0].toFixed(6)).toBeCloseTo(0.4473, 4)
  }, 120_000)
})

/**
 * ## 判据⑭：引擎的 `stunCoverage` 是**时间**口径，实测侧必须用时间占比来比
 *
 * ## 病灶（2026-11-28，差点写进手册的错账）
 * 手册 §2.2 曾把「耀变落入失衡窗 **44.6%**」当作引擎 21.1% 覆盖率的对照物，据此推出
 * 「只改覆盖率 → 1.27×」。但 44.6% 是**命中占比**（复算：5 场池化 102/228 = 44.74%），
 * 而同一批场的**时间占比**只有 **27.8%**。两个口径差 1.6×，乘到伤害上就是「涨 27%」vs「涨 3%」的差别。
 *
 * ## 为什么这是个真坑（不是学术洁癖）
 * 失衡窗内 hit 更密（玩家会把爆发塞进窗里）⇒ **命中/伤害占比系统性高于时间占比**。
 * 拿加权占比当覆盖率，就会把「引擎少算了窗口」估大 1.6 倍，进而得出「改覆盖率能涨 27%」这种
 * 结论——实际只有 3%。⇒ 判据钉死：`stunCoverage` 必须与 `stunWindowFraction(K, W, eff)` 同源，
 * 而它与「窗内 hit 占比」之间**没有**任何等式关系。
 */
describe('判据⑭：stunCoverage 是时间口径（≠ 窗内命中占比）', () => {
  const T = [
    { agentId: '1641', cinemaLevel: 2, chainCountPerStun: 2 },
    { agentId: '1561', cinemaLevel: 2, chainCountPerStun: 2 },
    { agentId: '1581', cinemaLevel: 0, chainCountPerStun: 2 },
  ]

  it('引擎覆盖率恒等于「已兑现窗数 × 窗长 / 有效时间」，与命中分布无关', async () => {
    for (const st of [12, 18, 24]) {
      await setupHarness(T as never, {
        productionBasicWeights: true,
        recommendedBuild: true,
        fixtures: { enemy: { stunValue: 15486, stunTime: st, battleTime: 180 } },
      })
      await new Promise(r => setTimeout(r, 200))
      const calc = useResourceCalc()
      const pool = calc.stunPoolResult.value!
      const rr = calc.resourceResult.value!
      const W = calc.windowDuration.value
      const eff = calc.stunEffectiveTime.value
      const cov = calc.stunCoverage.value
      /** 同源恒等式：`cov × eff = K×W − δ`（δ 走同一条 `deliveredStunWindowClip` 通道） */
      const delta = deliveredStunWindowClip(rr, W)
      expect(cov * eff, 'st=' + st + ': 覆盖率必须是纯时间量（K·W − δ）/eff'
        + ' ——若这里开始出现命中数/伤害权重，就是有人把加权口径混进来了')
        .toBeCloseTo(pool.stunCount * W - delta, 6)
    }
  }, 120_000)
})
