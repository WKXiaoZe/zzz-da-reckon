/** debt 注册表与棘轮 burn-down / measure 接线护栏。完整迁移自 checkGuards.test.ts，测试主体逐字保留。 */

import { describe, expect, it } from 'vitest'
import {
  DEBT_REGISTRY,
  AGENT_BRANCH_BASELINE,
  CORE_AGENT_BRANCH_BASELINE,
  CORE_ROLE_IMPORT_BASELINE,
  EXHIBITION_LAYER_IMPORT_BASELINE,
  RATCHET_BURNDOWN,
  RATCHET_CURRENT_MAX,
  RATCHET_HISTORY_MAX,
  ratchetReadabilityProblems,
  computeBurndown,
  daysBetween,
  matchDebtRegistry,
  auditNounTriage,
  DEAD_CHANNEL_ALLOWLIST,
  scanDeadOptionalProps,
  scanReadOnlyOptionalProps,
  applyDeadChannelAllowlist,
  countDeadChannelWorkload,
  CALIBER_TRIGGER_ALLOWLIST,
  scanCaliberTriggers,
} from '../../../scripts/check-guards.mjs'
import { remainingWorkload } from '../../../scripts/lib/noun-triage-manage.mjs'
import type { NounTriageAudit as FourStateNounTriageAudit } from '../../../scripts/lib/noun-triage-manage.mjs'
import { burndownMeasures } from '../../../scripts/zc.mjs'
import * as checkGuardsModule from '../../../scripts/check-guards.mjs'

describe('matchDebtRegistry（注册表匹配：文件相同 + 关键词包含）', () => {
  it('未登记 / 已销号两侧都能判', () => {
    // 基准 = 真实 DEBT_REGISTRY：为每条注册条目生成命中标记 + 一条陌生项。
    // 断言与注册表内容解耦（不写字面量）：注册表增删/清空都不该让这条测试变红——
    // 2026-08-31 写死 3 时就被 gachaCost 的新登记撞红过一次；2026-09-03 注册表清空
    // 时「喂一条命中项 + 一条陌生项」的旧写法把命中项误判成未登记。
    const markers = [
      ...Object.keys(DEBT_REGISTRY).map((k) => {
        const i = k.indexOf(':')
        return { file: k.slice(0, i), text: k.slice(i + 1) }
      }),
      { file: 'src/other.ts', text: '全新未登记的债' },
    ]
    const { unregistered, cleared } = matchDebtRegistry(markers)
    expect(unregistered.map(m => m.file)).toEqual(['src/other.ts'])
    expect(cleared).toHaveLength(0)
  })
})

describe('computeBurndown（棘轮 burn-down：防「冻结 = 永久豁免」）', () => {
  // 语义钉死：棘轮解决「不许变差」，burn-down 解决「什么时候变好」。四态必须互不串味。
  // ⚠ fixture 必须**从登记表派生**（不能硬编码条数/某个 id 的返回值）：2026-09-11 加第 3 条棘轮时，
  // 旧写法（非 agentId 的一律返回 23）把 core 条目也算成「已还 13」，三条断言同时假红。
  // ⚠ 2026-09-12 再修一次同族问题：agentId 棘轮 8→0 **清零**后，登记表首次出现
  //   frozen === target === 0 的**已完成**条目。原三条用例默认「每条棘轮都还没做完」，
  //   于是（a）未到期用例的 `done===false`、（b）stale 用例的 `every(stale)`、
  //   （c）还款用例拿 RATCHET_BURNDOWN[0]（现为零清条目）算 progress 全部假红。
  //   根因是**判据与用例都没建模「已完成」态**——故这里显式拆成两组：
  //   active（未做完，适用 stale/overdue/progress 语义）+ cleared（已清零，只报 done）。
  const atFrozen = (id: string) => RATCHET_BURNDOWN.find(e => e.id === id)!.frozen
  const measure = atFrozen
  /** 未完成的棘轮（stale/overdue/还款语义只对它们成立） */
  const activeEntries = RATCHET_BURNDOWN.filter(e => e.frozen > e.target)

  it('未到期：不报警（只在 due 前后才点名）', () => {
    for (const b of computeBurndown(measure, '2026-09-11')) {
      expect(b.stale).toBe(false)
      expect(b.overdue).toBe(false)
      expect(b.progress).toBe(0)
      // 清零条目此刻就该是 done；其余未完成
      expect(b.done).toBe(b.frozen <= b.target)
    }
  })

  it('到期且零进展 → stale（点名；这是本判据存在的唯一理由）', () => {
    const rows = computeBurndown(measure, '2028-01-15')  // 晚于登记表里最晚的 due
    expect(rows.length).toBeGreaterThan(0)
    expect(activeEntries.length).toBeGreaterThan(0)      // 前提：登记表里有未完成条目
    for (const r of rows) {
      expect(r.overdue).toBe(true)
      if (r.frozen > r.target) expect(r.stale).toBe(true)
    }
  })

  it('★ 新增棘轮的 current 必须是「剩余工作量」而不是「当前红灯数」（2026-09-13 实测踩坑）', () => {
    // 判据 15（口径复核触发器）首版的 measure 写成 `scanCaliberTriggers().missing.length`：
    // 一旦存量登记进 CALIBER_TRIGGER_ALLOWLIST，missing 当场归零 ⇒ 8 条棘轮里这条
    // current=0 / done=true，**从提醒面直接消失**（冻结 82 条待补 = 装作已还清）。
    // 对「棘轮 = 存量豁免 + 新增即红」形态的判据，剩余量 = 红灯数 + 豁免清单长度。
    //
    // ⚠ 2026-09-14 从「断言 zc.mjs 源码含某个表达式字符串」改为**行为断言**（T15 审计 #12）：
    // 断言实现文本是共模失效面——实现换个等价写法测试就假红；而实现真错了（比如漏加 allowlist
    // 长度）只要那串字符串还在也会假绿。改为直接算剩余量并验证「存量非空 ⇒ 读数不归零」这条语义。
    const triggers = scanCaliberTriggers()
    const deadA = applyDeadChannelAllowlist(scanDeadOptionalProps(), 'A')
    const deadB = applyDeadChannelAllowlist(scanReadOnlyOptionalProps(), 'B')
    const noun = auditNounTriage()!
    // 语义判据：豁免清单非空 ⇒ 剩余量必须含清单长度（否则「冻结 = 装作已还清」）
    expect(CALIBER_TRIGGER_ALLOWLIST.length).toBeGreaterThan(0)   // 存量确实非空
    expect(triggers.missing.length + CALIBER_TRIGGER_ALLOWLIST.length).toBe(triggers.game.length)
    // 死通道同款：真实清单可清零，故用独立夹具保留「存量非空 ⇒ 读数不归零」的正控。
    const deadKey = 'B|src/fixture.ts knob'
    const deadList = { [deadKey]: { since: '2026-01-01', due: '2026-12-31', action: 'x', why: 'x' } }
    const deadFixture = applyDeadChannelAllowlist([{ key: deadKey, file: 'src/fixture.ts', line: 1, name: 'knob' }], 'B', deadList)
    expect(deadFixture.allowlisted).toHaveLength(1)
    expect(countDeadChannelWorkload(deadList)).toBe(1)
    expect(deadA.allowlisted.length + deadB.allowlisted.length).toBe(Object.keys(DEAD_CHANNEL_ALLOWLIST).length)
    // 名词表同款：deferred 是存量挂账，不是「已还清」
    const deferred = Object.values(noun.triage.entries ?? {}).filter(e => e.state === 'deferred').length
    expect(deferred).toBeGreaterThan(0)
  })

  // T15 审计 #4 发现（本轮修复）：名词表棘轮原写 frozen: 0 且 measure 只数 unhandled，
  // 而判据 13 上线时就把 40 条判成 deferred 清零 ⇒ current 恒 0 / done=true，
  // **41 条挂账从提醒面直接消失**——与「游戏语义口径复核触发器」首版同型缺陷。
  it('★ 名词表棘轮的剩余量含 deferred 存量（挂账不等于还清）', () => {
    const n = auditNounTriage()!
    const deferred = Object.values(n.triage.entries ?? {}).filter(e => e?.state === 'deferred').length
    const e = RATCHET_BURNDOWN.find(x => x.id === '名词表未处理')!
    expect(e.frozen, 'frozen 必须等于「unhandled + deferred」的实测剩余量').toBe(n.unhandled.length + deferred)
    expect(remainingWorkload(n as FourStateNounTriageAudit)).toBe(n.unhandled.length + deferred)
    expect(e.frozen).toBeGreaterThan(0)   // 若归零，说明存量被当成还清了
    expect(deferred).toBeGreaterThan(0)
  })

  it('★ 本轮新增的三条棘轮都登记了 due 与 current（防「冻结 = 永久豁免」）', () => {
    for (const id of ['游戏语义口径复核触发器', '死通道豁免清单', '名词表未处理']) {
      const e = RATCHET_BURNDOWN.find(x => x.id === id)
      expect(e, `${id} 必须进 RATCHET_BURNDOWN`).toBeDefined()
      expect(e!.due).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(e!.current.length, `${id} 的 current 要写清「下一步」`).toBeGreaterThan(10)
      expect(e!.file, `${id} 要写清基线在哪`).toBeTruthy()
    }
  })

  it('到期但已有进展 → overdue 而非 stale（有还款就不骂）', () => {
    // 取**未完成**的第一条当被试（不能盲取 RATCHET_BURNDOWN[0]：清零条目 frozen=0 → 还款量算不出来）。
    // 还款量相对 frozen 取 1/3，保证 0 < 已还 < frozen − target。
    const first = activeEntries[0]
    expect(first).toBeDefined()
    const paid = Math.max(1, Math.ceil(first.frozen / 3))
    const partial = (id: string) => (id === first.id ? first.frozen - paid : atFrozen(id))
    const rows = computeBurndown(partial, '2028-01-15')
    const agent = rows.find(r => r.id === first.id)!
    expect(agent.progress).toBe(paid)
    expect(agent.stale).toBe(false)
    expect(agent.overdue).toBe(true)
    expect(agent.remaining).toBe(agent.measured - agent.target)
    // 其余**未完成**条目仍零进展 → stale（清零条目不算，它已 done）
    expect(rows.filter(r => r.id !== first.id && r.frozen > r.target).every(r => r.stale)).toBe(true)
  })

  it('清零 → done（不再进提醒）', () => {
    const rows = computeBurndown(() => 0, '2028-01-15')
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every(r => r.done)).toBe(true)
    expect(rows.every(r => r.remaining === 0)).toBe(true)
    expect(rows.every(r => !r.stale)).toBe(true)
  })

  it('★ 已清零的棘轮即使过了 due 也不再被点名（原判据 frozen>0 掩盖的缺陷）', () => {
    // 回归钉子：原式 `stale: overdue && progress <= 0` 在 frozen=0 & current=0 时算 progress=0
    // → 判 stale，而同一行 done 却是 true（自相矛盾：既已完成又被点名）。
    // ⚠ 不能用「登记表里当前是否有清零条目」当初提——那让用例依赖当天账面的巧合：
    //   2026-09-12 口径纠正把 frozen 从 0 调回 79 后，该前提立刻失效（本用例正是这么红的）。
    // 故改为**直接对已完成条目做的事实验证**：临时把任一条目的 measure 压到 target，
    // 无论登记表处于什么状态都应判 done 且不再 stale。
    for (const e of RATCHET_BURNDOWN) {
      const atTarget = (id: string) => (id === e.id ? e.target : atFrozen(id))
      const row = computeBurndown(atTarget, '2028-01-15').find(r => r.id === e.id)!
      expect(row.done).toBe(true)
      expect(row.stale).toBe(false)      // ← 原判据在此处误报
      expect(row.remaining).toBe(0)
      expect(row.progress).toBe(e.frozen - e.target)
    }
    // 附带：若登记表确有天然已清零的条目（frozen === target），恒等检查也必须成立
    for (const r of computeBurndown(atFrozen, '2028-01-15')) {
      if (r.frozen <= r.target) {
        expect(r.done).toBe(true)
        expect(r.stale).toBe(false)
        expect(r.progress).toBe(0)
      }
    }
  })

  // 判据 33（2026-10-23，用户实报「总是读到错误内容」）的**行为判据**：
  // 长度上限本身只是尺，真正要钉的是「历史不能再冒充当前」——
  // ① 每条都必须有 current（现在是啥）与 history（沿革指针），缺一个就红；
  // ② history 必须含指针（否则沿革无处可查 = 只能塞回 current）；
  // ③ plan 字段必须已退役（旧字段一旦复活，沿革会重新长在可读面上）。
  // ⚠ 用**注入式负控**证明判据有牙：临时把一条改成超长/无指针，必须能判红。
  it('★ 判据 33 有牙：current/history 缺失、超长、无指针、plan 复活都必须被拦', () => {
    const fake = (over: Record<string, unknown>) => ({
      id: 'x', file: 'f', frozen: 0, target: 0, due: '2026-12-31',
      current: '正常的一句话', history: '见 git log --grep="x"', ...over,
    })
    const bad = [
      fake({ current: undefined }),                                  // 缺 current
      fake({ history: undefined }),                                  // 缺 history
      fake({ current: 'x'.repeat(RATCHET_CURRENT_MAX + 1) }),         // current 超长
      fake({ history: 'x'.repeat(RATCHET_HISTORY_MAX + 1) }),         // history 超长
      fake({ history: '当年是怎么改的，细节很多但没给指针' }),          // history 无指针
      fake({ plan: '旧字段' }),                                       // plan 复活
    ]
    for (const e of bad) {
      const problems = ratchetReadabilityProblems([e as never])
      expect(problems.length, JSON.stringify(e).slice(0, 80)).toBeGreaterThan(0)
    }
    // 正控：只有合法条目才零问题（防「一律判红」的假判据）
    expect(ratchetReadabilityProblems([fake({}) as never])).toEqual([])
    // 仓库现状必须零问题
    expect(ratchetReadabilityProblems(RATCHET_BURNDOWN)).toEqual([])
  })

  it('登记表本身自洽：frozen 与代码里的基线常量一致、due 可解析、target ≤ frozen', () => {
    expect(RATCHET_BURNDOWN.length).toBeGreaterThan(0)
    for (const e of RATCHET_BURNDOWN) {
      expect(Number.isFinite(Date.parse(e.due))).toBe(true)
      expect(e.target).toBeLessThanOrEqual(e.frozen)
      expect(e.current.length).toBeGreaterThan(10) // 必须写「下一步」，不能只留一个数字
      expect(e.current.length).toBeLessThanOrEqual(RATCHET_CURRENT_MAX)
      expect(e.history.length).toBeLessThanOrEqual(RATCHET_HISTORY_MAX)
    }
    // frozen 必须等于真实基线常量（防登记表与护栏脱钩变成死数据）
    const byId = (id: string) => RATCHET_BURNDOWN.find(e => e.id === id)!
    expect(byId('agentId 分支').frozen).toBe(AGENT_BRANCH_BASELINE)
    expect(byId('core agentId 分支').frozen).toBe(CORE_AGENT_BRANCH_BASELINE)
    expect(byId('展示层越层 import').frozen).toBe(EXHIBITION_LAYER_IMPORT_BASELINE)
    // 2026-10-30 补最后一条可锁的（审计 P0/C-2 的姊妹项）：本条此前**没有** frozen 双向锁——
    // 即改了 `CORE_ROLE_IMPORT_BASELINE` 而漏改登记表时，check-guards 判据 12 自己也会红，
    // 但若哪天判据 12 被改口径/降级成读数，这里就没人接了（R44 实测过同族：两处数字不一致而 19/19 全绿）。
    // ⚠ 余下 `游戏语义口径复核触发器` **无法**这样锁：它的 frozen=82 是登记时的**一次性存量**，
    // 代码里没有对应常量可对照（还款方向是递减到 0，常数名会说谎）⇒ 只能靠 measure 的接线断言守着。
    expect(byId('core 角色模块引用').frozen).toBe(CORE_ROLE_IMPORT_BASELINE)
  })

  it('daysBetween 计算正确（用于 dueSoon 提示）', () => {
    expect(daysBetween('2026-09-11', '2026-12-31')).toBe(111)
    expect(daysBetween('2026-12-31', '2026-12-31')).toBe(0)
  })
})

describe('棘轮 measure 接线（审计 P0/C-2：漏接线 ⇒ 静默 NaN ⇒ 这条永远不会被点名）', () => {
  it('① 键集与 RATCHET_BURNDOWN 的 id 集**相等**（漏接一个即红）', () => {
    // 传桩对象即可：映射的键由字面量决定、与注入的 g 无关（这正是不必搬真 g 的意义）
    const keys = Object.keys(burndownMeasures({} as never)).sort()
    const ids = RATCHET_BURNDOWN.map(e => e.id).sort()
    expect(keys).toEqual(ids)
    // 「不多不少」的另一半：重复键会静默覆盖前一个度量，键集本身要无重复
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('② 真仓库逐 id 实测：每条读数都必须是有限数（接了线但度量坏了也红）', () => {
    const measures = burndownMeasures(checkGuardsModule)
    for (const e of RATCHET_BURNDOWN) {
      const fn = measures[e.id]
      expect(typeof fn, `${e.id} 缺 measure（静默 NaN ⇒ 永不被点名）`).toBe('function')
      const v = fn!()
      expect(Number.isFinite(v), `${e.id} 的 measure 返回 ${v}（NaN = 接线断了）`).toBe(true)
    }
    // 端到端（走 zc 的同一条注入路径）：这批读数一条都不许是 measureBroken
    const rows = computeBurndown(id => (measures[id] ? measures[id]() : NaN))
    expect(rows.filter(r => r.measureBroken).map(r => r.id)).toEqual([])
  })

  it('③ 负控/正控：NaN 读数被标记 measureBroken，正常读数不标记', () => {
    // 负控：模拟「漏接一个键」（zc 传 NaN 进来）——必须被标出来，而不是静默成「没事」
    const broken = computeBurndown(id => (id === 'core 角色名中缀/子目录' ? NaN : 0), '2028-01-15')
      .find(r => r.id === 'core 角色名中缀/子目录')!
    expect(broken.measureBroken).toBe(true)
    expect(Number.isFinite(broken.measured)).toBe(false)
    expect(broken.done).toBe(false)
    expect(broken.stale).toBe(false)   // ← 这就是「到期也不会被点名」的机制本身
    // 正控：真读数一律不标记（防「一律报坏」的假判据）
    const atFrozen = (id: string) => RATCHET_BURNDOWN.find(e => e.id === id)!.frozen
    expect(computeBurndown(atFrozen, '2028-01-15').every(r => !r.measureBroken)).toBe(true)
  })
})
