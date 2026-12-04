/**
 * 机器护栏的护栏（scripts/check-guards.mjs）。
 *
 * check-guards 本身挂在 check/verify 链首端，CI 已经会红；本文件补三层价值：
 * ① detector 对各种 stub 写法的判定（防正则漏抓/误抓——漏抓一条 = 护栏形同虚设）
 * ② 棘轮计数 / 禁跟踪过滤等纯函数逻辑
 * ③ 仓库级 runAllChecks 全绿（在 vitest 里给出定位到行的失败信息，不用等 CI）
 */

import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import {
  readFileSync,
  readdirSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  CORE_ROLE_FIELD_BASELINE,
  CORE_ROLE_SCAN_MIN_FILES,
  scanCoreRoleFields,
  scanCoreRoleInfix,
  ROLE_MODULE_DEP_BASELINE,
  ROLE_MODULE_DEP_MIN_FILES,
  scanRoleModuleValueDeps,
  DEBT_REGISTRY,
  ROOT,
  AGENT_BRANCH_BASELINE,
  AGENT_BRANCH_MIN_FILES,
  CORE_AGENT_BRANCH_BASELINE,
  CORE_ROLE_IMPORT_BASELINE,
  CORE_ROLE_IMPORT_MIN_FILES,
  EXHIBITION_LAYER_IMPORT_BASELINE,
  EXHIBITION_LAYER_MIN_FILES,
  RATCHET_BURNDOWN,
  RATCHET_CURRENT_MAX,
  RATCHET_HISTORY_MAX,
  ratchetReadabilityProblems,
  computeBurndown,
  listAgentBranchFiles,
  daysBetween,
  scanExhibitionLayerImports,
  scanCoreRoleImports,
  matchDebtRegistry,
  auditCatalogLevel60,
  auditMoveElementsAgainstRaw,
  LEVEL60_MIN_COMPARED,
  AUTHORED_FACTS_MIN_SCANNED,
  rawSourceMissingVerdict,
  level60Verdict,
  moveElementVerdict,
  authoredFactsVerdict,
  runAllChecks,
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
import { auditAuthoredFacts, burndownMeasures } from '../../../scripts/zc.mjs'
import * as checkGuardsModule from '../../../scripts/check-guards.mjs'
import {
  DOCS_READING_TESTS,
  DOCS_READING_MIN_TESTS,
  DOCS_READING_MIN_SCANNED,
  scanDocsReadingTests,
  isDocsOnlyChange,
} from '../../../scripts/lib/docs-reading-tests.mjs'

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

describe('仓库级自洽（真实扫描）', () => {
  // 条数是结构断言：新增/删除一条判据必须来这里显式改数字（防「悄悄少了一条护栏」）
  it('三十五条判据全绿（判据 24 角色模块值依赖 ' + ROLE_MODULE_DEP_BASELINE + ' / fetch-stub / agentId 棘轮 ' + AGENT_BRANCH_BASELINE + ' / core agentId 棘轮 ' + CORE_AGENT_BRANCH_BASELINE + ' / 工作区状态 / 展示层越层 ' + EXHIBITION_LAYER_IMPORT_BASELINE + ' / **core role-import ' + CORE_ROLE_IMPORT_BASELINE + '** / **core role-field ' + CORE_ROLE_FIELD_BASELINE + '** / 滑块棘轮 / debt 注册表 / docs 表 / @fact 锚点 / catalog-raw 对账 / 手册密度棘轮 / **名词表四态 / 死通道 / 口径复核触发器 / scoped 样式可达性 / 压缩数组槽位索引 / 录入层→编排层值倒置 / 队友 Buff 控件守卫 / **JSON 重复键静默覆盖** / **无类型记录键死读** / **通用字段唯一声明方 + SVG 呈现属性** / **测试三环****)', () => {
    const { results, ok } = runAllChecks()
    if (!ok) console.log(results.flatMap(r => r.detail).join('\n'))
    expect(ok).toBe(true)
    expect(results).toHaveLength(35)   // 判据 35：candidate 不得进入生产依赖图
    expect(results.some(r => r.name.startsWith('role-module value-dep gate'))).toBe(true)
    // 判据 26：角色 / 招式 id 字面量只许在 data / mechanics/agents / specs（2026-10-04 CC-449 展示层 → CC-450 全 src）——判据 2/24 盯的是身份判定与值导入，裸字面量此前只有逐病灶的单文件锁
    expect(results.some(r => r.name.startsWith('id-literal gate'))).toBe(true)
    // 判据 33：棘轮登记的 current/history 长度上限（2026-10-23；防「历史沿革冒充当前状态」再犯）
    expect(results.some(r => r.name.startsWith('棘轮登记可读性'))).toBe(true)
    // 判据 27：对象/数组字面量不许 as 成领域类型、不许 as never/any（r719；r718 月城柳 as 断言漏必填 fields ⇒ vue-tsc 绿、页面崩）
    expect(results.some(r => r.name.startsWith('literal-assertion gate'))).toBe(true)
    // 判据 28：死兜底硬门（r723；类型不含 null/undefined 的 `a ?? b` 右侧永远取不到，r731 起 `a?.b` 同判、r732 起调用结果同判；r725 起外部 JSON 由 validate:data 类型契约校验，不设豁免）
    expect(results.some(r => r.name.startsWith('dead-nullish gate'))).toBe(true)
    // 判据 29：类型只声明一次（r729；恒等断言与「类型字面量 ≡ 具名类型」的结构副本——同一类型写两遍，声明一改就静默分叉；r732 起「字面量 ≡ 字面量」同判）
    expect(results.some(r => r.name.startsWith('type-restatement gate'))).toBe(true)
    // 判据 22：core 角色前缀字段计数棘轮（2026-09-26，docs/mcp-r22d1-batch12-field-census.md §5）——agentId 棘轮看不见 `cfg.billyC1Energy` 这类以角色命名的字段
    expect(results.some(r => r.name.startsWith('core role-field ratchet'))).toBe(true)
    expect(results.map(r => r.name.split(' ')[0])).toContain('@fact')
    expect(results.map(r => r.name.split(' ')[0])).toContain('exhibition-layer')
    // core 棘轮必须在列（规则 6 的引擎层延伸——此前 core 是豁免区）
    expect(results.some(r => r.name.startsWith('core agentId ratchet'))).toBe(true)
    // 判据 12：core role-import 棘轮（2026-09-13 架构诊断新增）——agentId 字面量是**词法**判据，
    // 看不见「引擎静态 import 具体角色模块」这种更强耦合；本判据是它的语义补强面。
    expect(results.some(r => r.name.startsWith('core role-import ratchet'))).toBe(true)
    // 判据 10：catalog ↔ raw 对账（2026-09-12 新增，坑 40）
    expect(results.some(r => r.name.includes('catalog/raw level60 对账'))).toBe(true)
    // 判据 11：手册数字 id 密度棘轮（2026-09-12 任务卡第 1 步，防手册编年史化）
    expect(results.some(r => r.name.includes('手册密度棘轮'))).toBe(true)
    // 判据 13/14/15：「静默缺口」体检三件（2026-09-13）——共同点是**没有任何失败测试**：
    // 源数据在、代码也在，只是两者之间没有连线（机器不红 ⇒ 人不知道）。
    expect(results.some(r => r.name.includes('名词表四态对账'))).toBe(true)
    expect(results.some(r => r.name.includes('死通道扫描'))).toBe(true)
    expect(results.some(r => r.name.includes('口径复核触发器'))).toBe(true)
    // 判据 16：scoped 样式可达性（2026-09-14）——同族第四类静默缺口，但症状在**渲染**不在数据：
    // 抽组件把 DOM 搬进子组件、规则留在页面 scoped ⇒ 编译过 / 测试绿 / ui-check 也不报。
    expect(results.some(r => r.name.includes('scoped 样式可达性'))).toBe(true)
    // 判据 17：压缩数组槽位索引（2026-09-16 round 9）——同族第五类静默缺口，症状在**取值**：
    // 四数组按位置压缩 ⇒ 槽位号 ≠ 下标；前导/中间空槽时静默取到 undefined 或**别人那份对象**
    // （实测艾莲影画4 冻结 4→0、格雷丝写进队友 cfg、奥菲丝/薇薇安/蕾米埃尔抛 TypeError）。
    // 它与判据 16 的区别：16 的症状在渲染、本判据在数值；共同点是**既有测试零覆盖**。
    expect(results.some(r => r.name.includes('压缩数组槽位索引'))).toBe(true)
    // 判据 19：录入层 → 编排层值倒置（2026-09-19 round 37，OPEN-ITEMS R35-J2）——判据 7 只盯展示层、
    // 判据 12 只盯 core→角色模块，「mechanics/specs 值导入 @/composables」这条边此前结构性无人监管；
    // 实测唯一病灶 claret.ts:15 造成 8 模块 SCC。行为面（值导入 0 + 反空洞下限）与 claret 形状锁成对。
    expect(results.map(r => r.name.split(' ')[0])).toContain('layer-inversion')
    expect(results.some(r => r.name.includes('招式伤害属性对账'))).toBe(true)
    // 判据 20：队友 Buff 控件守卫（2026-09-20 R65，OPEN-ITEMS R64-J1）——同族第六类静默缺口，
    // 症状在**控件面**：条目的数值由模块单通道接入（或根本没有 effects），但属性配置页照样渲染
    // checkbox/覆盖率滑块 ⇒ 用户「拨了没反应」，与「机制没做」同形。
    // ⚠ 它为什么必须独立成判据：**.vue 模板不参与单测** —— R65 反验证 A/B 两组
    // （把 `v-if="isInteractive(buff)"` 删掉 = 退回修复前）实测 `failed=0 passed=5` **全绿**，
    // 即「谓词 + 行为测试」这条链在模板面上**没有牙**，而模板正是用户唯一看得见的那一面。
    // ⚠ 它与判据 16 的区别：16 的症状是「样式丢了」，本条是「控件不该在却在」；共同点是渲染面静默。
    expect(results.some(r => r.name.includes('队友 Buff 控件守卫'))).toBe(true)
    // 判据 21：JSON 重复键静默覆盖（2026-09-22 无人值守班次）——同族第七类静默缺口，
    // 症状在**静态数据面**：`JSON.parse` 的语义是「后者静默覆盖前者」，重复键不报错、不警告，
    // 前一份值直接消失，而解析结果**结构完全合法** ⇒ validate:data / validate:specs /
    // check-guards / 3383 条 vitest 全绿（实测事故：1091.json 重复 `teamBuffs` 键让
    // 「雅 C1 全队积蓄 +20%」静默失效，只有逐字节比对文件才挖得出来）。
    // ⚠ 它与判据 16/17/20 的区别：16 在渲染、17 在取值、20 在控件面，本条在**数据被丢弃**；
    // 共同点仍是「没有任何失败测试」——机器不红 ⇒ 人不知道。
    expect(results.some(r => r.name.includes('JSON 重复键静默覆盖'))).toBe(true)
    // 判据 30：通用字段的「唯一声明方」前提（T128，2026-10-10）——同族第八类静默缺口，症状在**前提面**：
    // 引擎 5 处读点按「exContinuous 唯一写入方 = 1051」删掉了 agentId 判断（注释逐字），
    // 而这个前提此前没有任何机器判据 ⇒ 第二个模块写它就会静默继承整套实数迭代期语义（实数状态写入 +
    // 双阻尼 + 实数 ult 时间信道 + 内层上限 100），check-guards 29 条全绿、timeGolden 也可能全绿。
    // 缺口由 T127 §3.4 实测发现（`docs` 零命中、无任何失败测试）。
    expect(results.some(r => r.name.startsWith('field-writer uniqueness gate'))).toBe(true)
  })

  // 快速环（`npm run check:fast` / `test:fast`）的**诚实性**护栏（2026-09-16 加）。
  //
  // 为什么需要：`check:fast` 排除 11 个重型用例（teamTimeline/difficultyCurve/timeGolden 等，
  // 各自 30~70s；端到端 63s → 28s），代价是**它不是验收面**。本护栏防两件事：
  //  ① **排除集腐坏**：exclude 列表被越改越宽（"慢的都排掉"）⇒ 快环逐渐变成假安全网。
  //     同族实测教训：本仓库 `--changed` **不可用** —— 114/228 个测试经 `setupHarness` 走全管线、
      //     不 import 被测源码，import 图不成立（实测 `--changed HEAD` 只选中 1 个文件，
  //     漏掉真正覆盖 damagePool 的 timeGolden/allAgentsSweep）。所以快环只能靠**显式名单**，
  //     而显式名单必须有棘轮守着。
  //  ② **被误当验收**：`check`/`verify` 不许引用快环。
  it('★ 快速环的排除集不许腐坏，且 check/verify 不得依赖它', () => {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as {
      scripts: Record<string, string>
    }
    /**
     * ## T186（2026-10-18）：清单搬进 `scripts/test-ring.mjs`，本用例改验**委派**而不是清单
     *
     * 改前 `test:fast` 是一条 16 个 `--exclude` 的长命令行，而真相在
     * `EXPECTED_FAST_EXCLUDES` 常量里 ⇒ **同一条事实两处写**。现在三环（core / fast / full）
     * 的单一事实源 = `scripts/test-ring.mjs`（嵌套与存在性由 `check-guards` 判据 32 守），
     * 本用例只剩两件事：**别绕过环** 与 **别让排除项腐烂**。
     */
    const fast = pkg.scripts['test:fast'] ?? ''
    expect(pkg.scripts['test:scope'], '`test:scope` 必须是日常按文件运行的默认入口')
      .toBe('node scripts/test-scope.mjs')
    expect(pkg.scripts['test:optin']).toBe('node scripts/test-ring.mjs optIn')
    expect(pkg.scripts['test:agent-history']).toBe('node scripts/agent-history-guards.mjs')
    expect(pkg.scripts['test:agent-history:full']).toBe('node scripts/agent-history-guards.mjs --all')
    expect(pkg.scripts['test:agent-diagnostics']).toBe('node scripts/agent-history-guards.mjs --diagnostics')
    // ① 快环必须委派给三环脚本（否则清单又会分叉成两份）
    expect(
      fast,
      '`test:fast` 必须委派给 `node scripts/test-ring.mjs fast`（三环清单的单一事实源）。'
      + '看到这条红 ⇒ 有人把 --exclude 清单又抄回 package.json 了；请改 scripts/test-ring.mjs 的 FAST_MAX_SECONDS。',
    ).toBe('node scripts/test-ring.mjs fast')
    const excludes = JSON.parse(execFileSync(process.execPath,
      [join(process.cwd(), 'scripts/test-ring.mjs'), 'excludes', 'fast'], { encoding: 'utf8' })) as string[]
    expect(excludes.length, '快环排除集为空 ⇒ 快环 = 全量（收益消失且无人察觉）').toBeGreaterThan(0)
    // ② 排除项必须真实存在（防重命名后静默失效 ⇒ 快环退化成全量而无人察觉）
    const allTests = listTestFiles(join(process.cwd(), 'src'))
    for (const f of excludes) {
      expect(
        allTests.filter(p => p.endsWith('/' + f)).length,
        `test:fast 排除的 ${f} 不存在（改名后快环静默退化成全量，收益消失且无人察觉）`,
      ).toBe(1)
    }
    // ③ 验收链不许引用快环（否则"快"会悄悄变成"验收"）
    expect(pkg.scripts['check'], 'check 不得用 test:fast 代替验收').not.toContain('test:fast')
    expect(pkg.scripts['verify'], 'verify 不得用 test:fast 代替验收').not.toContain('test:fast')
    expect(pkg.scripts['verify']).toContain('test-ring.mjs full')
    expect(pkg.scripts['verify']).toContain('test-ring.mjs curve')
    expect(pkg.scripts['verify']).not.toContain('npm test')
    expect(pkg.scripts['verify']).not.toContain('test:optin')
    // ③bis docs-only 快路（test:docs）同规矩：它是**可选的收尾提速**，不许变成验收面
    expect(pkg.scripts['check'], 'check 不得用 test:docs 代替验收').not.toContain('test:docs')
    expect(pkg.scripts['verify'], 'verify 不得用 test:docs 代替验收').not.toContain('test:docs')
    expect(pkg.scripts['test:docs'], 'test:docs 必须存在且走单一来源脚本').toBe('node scripts/test-docs.mjs')
  })

  // 「读 docs 的测试」显式清单 + docs-only 判定器的棘轮（T114，2026-10-09）。
  //
  // 为什么需要：流程文档 §6 选项②「只改文档的提交跳过 vitest、只跑 check-guards」此前只有一句
  // 散文理由（「读取 docs 的测试会红」）。T114 实测把它变成数字（同一改动：check-guards CLI **17.4s 绿**、
  // checkGuards.test **36.7s 红** `728 > 727`），并造出可实施的护栏：
  //   ① 清单必须逐字等于派生集（`--changed` 在本仓库实测**不可用**：改 docs 选中 **0** 个文件，
  //      改 `catalog.json` 也选中 **0** 个，而仓库有 52 个测试文件读该数据 ⇒ 只能靠显式清单）；
  //   ② 清单条目必须真实存在（改名后清单会静默退化成空集）；
  //   ③ 读 docs 且被测试覆盖的源文件必须在某条清单条目的闭包内（防新写扫描器没人挂）；
  //   ④ 反空洞下限（扫描面 998 / 清单 34）。
  // ⚠ 红线：本条**不许**让 `check`/`verify` 引用这条快路——上方 ③ 的断言与 `test:fast` 同规矩。
  it('★ 「读 docs 的测试」清单不许腐坏，且 docs-only 判定器只认 docs/ 前缀', () => {
    const r = scanDocsReadingTests(process.cwd())
    // ① 清单 == 派生集（逐字；加/删都要显式改清单常量 ⇒ 强制复核，而不是顺手放宽）
    expect(
      r.derived,
      '「读 docs 的测试」清单与派生集不一致：加/删条目必须同时改 scripts/lib/docs-reading-tests.mjs 的'
      + 'DOCS_READING_TESTS（它是防"docs-only 快路漏测"的棘轮）。派生口径见该文件头注释。',
    ).toEqual([...DOCS_READING_TESTS].sort())
    // ② 每个条目必须真实存在
    expect(r.missing, `清单里有不存在的文件：${r.missing.join(', ')}（改名后快路静默漏测）`).toEqual([])
    // ③ 读 docs 且被测试覆盖的源文件必须被某条清单条目的闭包覆盖
    expect(
      r.uncoveredReaders,
      `这些源文件读 docs 且在测试闭包内，却没有任何清单条目覆盖它们：${r.uncoveredReaders.join(', ')}`
      + '（新写读 docs 的扫描器/守卫要把它的测试挂进 DOCS_READING_TESTS）',
    ).toEqual([])
    // ④ 反空洞下限：扫描面塌陷 / 清单被清空 ⇒ 上面的「零命中」不可采信
    expect(r.scanned, `扫描面 ${r.scanned} < 下限 ${DOCS_READING_MIN_SCANNED}：扫描器失明，不是清单变干净`).toBeGreaterThanOrEqual(DOCS_READING_MIN_SCANNED)
    expect(DOCS_READING_TESTS.length).toBeGreaterThanOrEqual(DOCS_READING_MIN_TESTS)
    expect(r.ok).toBe(true)
    // docs-only 判定器：全部落在 docs/ 前缀内才为真；空输入与混入源码都为假（防"没改动"被当绿灯）
    expect(isDocsOnlyChange('docs/a.md\ndocs/b.md')).toBe(true)
    expect(isDocsOnlyChange('docs/a.md\nsrc/x.ts')).toBe(false)
    expect(isDocsOnlyChange('src/x.ts')).toBe(false)
    expect(isDocsOnlyChange('')).toBe(false)
    expect(isDocsOnlyChange('  \n ')).toBe(false)
  })
})

/**
 * ⚠ **本常量已退役**（T186，2026-10-18）：`test:fast` 的排除集不再是这里的手写清单，
 * 而是 `scripts/test-ring.mjs` 的 **三环**（core / fast / full）单一事实源。
 *
 * 为什么搬走：同一条事实两处写（package.json 的 16 条 `--exclude` + 本常量）——
 * 加一个文件要改两处，漏一处就红，而且**没法表达「环之间是包含关系」**。
 * 现在：
 * - 清单与实测秒数 = `scripts/test-ring.mjs` 的 `CORE_EXCLUDES` / `FAST_MAX_SECONDS`；
 * - 嵌套关系（core ⊂ fast ⊂ full）、默认入口 = test:scope、全量有独立出口 = `check-guards` **判据 32**；
 * - 本文件的用例只验**委派**（`test:fast` 必须等于 `node scripts/test-ring.mjs fast`）+ 排除项真实存在。
 *
 * 历史入选标准（保留作口径）：① 单文件 ≥ 30s；② 全库扫描/搜索类（与单文件改动弱相关）；
 * ③ **在 `npm test` / `verify` 里仍会被跑**（快环只是延后，不是跳过）。
 * ⚠ 排除它 ≠ 它不重要：timeGolden 是时间账权威、difficultyCurve/teamTimeline 是图表搜索，
 * 改引擎/时间/图表时必须升环（`node scripts/test-ring.mjs advise` 会按 git diff 提示）。
 */

/** 列出 src 下所有测试文件（快环排除项的存在性核验用；不引 vitest 配置，保持独立） */
function listTestFiles(dir: string): string[] {
  const out: string[] = []
  const walk = (d: string) => {
    for (const n of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, n.name)
      if (n.isDirectory()) walk(p)
      else if (n.name.endsWith('.test.ts')) out.push(p.replace(/\\/g, '/'))
    }
  }
  walk(dir)
  return out
}

describe('auditCatalogLevel60（判据 10：catalog ↔ raw 对账）', () => {
  // 2026-09-12 事故（坑 40）：导入脚本漏加满级突破加成 → 20 个角色的暴击被落成了
  // 全库通用裸基值 5/50。因为「大家都一样」肉眼不可见、也不让任何测试变红，必须靠机器对账。
  it('仓库现状：零差异（同源断言，与判据 10 用同一个 detector）', () => {
    const r = auditCatalogLevel60()!
    expect(r.violations).toEqual([])
    expect(r.compared).toBeGreaterThan(0)
    // 度量面必须含暴击两字段（漏任一条 = 事故可复发而不被拦）
    expect(r.fieldNames).toEqual(expect.arrayContaining(['critRate', 'critDmg']))
    // 容差/对照组（atkBase）不进判据——否则历史舍入噪声会长期挂红，逼人为变绿乱改口径
    expect(r.fieldNames).not.toContain('atkBase')
  })

  it('只比对有 raw 源的角色；无 raw / 无该字段的不算违规（防误报）', () => {
    const r = auditCatalogLevel60()!
    // 全库 62 角色里只有约 47 个有 raw；若把无 raw 的当违规，这里会瞬间爆炸
    const rawCount = readdirSync(join(process.cwd(), 'data/raw/nanoka_missing/full'))
      .filter((f: string) => /^\d+\.json$/.test(f)).length
    // 上限 = 有 raw 的角色 × 字段数（energyRegen 等规则对无数据角色会返回 undefined 跳过，
    // 故实际 compared ≤ 上限——断言「不超上限」而非硬编码总数，加规则时不必改数字）
    expect(r.compared).toBeGreaterThan(0)
    expect(r.compared).toBeLessThanOrEqual(rawCount * r.fieldNames.length)
    // 真正要防的误报：无 raw 的角色绝不能出现在违规里
    expect(r.violations).toEqual([])
  })
})

describe('auditMoveElementsAgainstRaw（判据 18：招式伤害属性 ↔ nanoka raw 散文对账）', () => {
  it('仓库现状：零差异（同源断言，防招式伤害属性静默改回/退化）', () => {
    const r = auditMoveElementsAgainstRaw()!
    expect(r.violations).toEqual([])
    expect(r.scannedMoves).toBeGreaterThan(1000)
  })
})

describe('反空洞下限 + git 工作区 raw 缺失判红（判据 6 / 10 / 18 的「仪器坏了」面）', () => {
  // 为什么要有这一组：三条判据原先都把「扫描面塌了」读成绿（目录缺失 ⇒ null ⇒ ok:true；
  // 规则表空 ⇒ compared 0 却零违规）——读数与真干净一模一样。下面把「真干净」与「扫不到」分开。
  const mkFixtureRoot = (withGit: boolean, gitAsFile = false): string => {
    const root = mkdtempSync(join(tmpdir(), 'guard-floor-'))
    if (withGit) {
      if (gitAsFile) writeFileSync(join(root, '.git'), 'gitdir: /somewhere/.git/worktrees/x\n')
      else mkdirSync(join(root, '.git'))
    }
    return root
  }

  it('rawSourceMissingVerdict：有 .git（目录）= red；无 .git = skip（非 git 环境降级）', () => {
    const withGitDir = mkFixtureRoot(true)
    const withGitFile = mkFixtureRoot(true, true)
    const noGit = mkFixtureRoot(false)
    expect(rawSourceMissingVerdict(withGitDir)).toBe('red')
    // worktree 的 .git 是文件——必须同样判 red（只认目录会漏掉 worktree）
    expect(rawSourceMissingVerdict(withGitFile)).toBe('red')
    expect(rawSourceMissingVerdict(noGit)).toBe('skip')
  })

  it('判据 10 null 分支：git 工作区内 raw 缺失 ⇒ 判红（不是「跳过」绿）', () => {
    const gitRoot = mkFixtureRoot(true)
    const v = level60Verdict(null, gitRoot)
    expect(v.ok).toBe(false)
    expect(v.name).toContain('raw 目录缺失')
    // 非 git 环境（zip 解包）⇒ 保持原「跳过」绿（与 catalogDirtyVsHead 同一降级口径）
    const zipRoot = mkFixtureRoot(false)
    const skip = level60Verdict(null, zipRoot)
    expect(skip.ok).toBe(true)
    expect(skip.name).toContain('跳过')
  })

  it('判据 18 null 分支：git 工作区内 raw 缺失 ⇒ 判红；非 git ⇒ 跳过绿', () => {
    expect(moveElementVerdict(null, mkFixtureRoot(true)).ok).toBe(false)
    expect(moveElementVerdict(null, mkFixtureRoot(true)).name).toContain('raw 目录缺失')
    expect(moveElementVerdict(null, mkFixtureRoot(false)).ok).toBe(true)
    expect(moveElementVerdict(null, mkFixtureRoot(false)).name).toContain('跳过')
  })

  it('判据 10 下限：compared 349 红（合成 report），350 绿', () => {
    const mkReport = (compared: number) => ({ compared, violations: [], fieldNames: ['critRate', 'critDmg'] })
    const gitRoot = mkFixtureRoot(true)
    const red = level60Verdict(mkReport(LEVEL60_MIN_COMPARED - 1), gitRoot)
    expect(red.ok).toBe(false)
    expect(red.detail.join('\n')).toContain(`compared ${LEVEL60_MIN_COMPARED - 1} < ${LEVEL60_MIN_COMPARED}`)
    expect(level60Verdict(mkReport(LEVEL60_MIN_COMPARED), gitRoot).ok).toBe(true)
  })

  it('判据 6 下限：scanned 129 红，130 绿（violations 为空也不再假绿）', () => {
    const mkAudited = (scanned: number) => ({
      scanned: Array.from({ length: scanned }, (_, i) => ({ file: `f${i}.ts`, line: i + 1, raw: '@fact x', fact: {} })),
      violations: [] as { file: string; line: number; problem: string }[],
    })
    const red = authoredFactsVerdict(mkAudited(AUTHORED_FACTS_MIN_SCANNED - 1))
    expect(red.ok).toBe(false)
    expect(red.detail.join('\n')).toContain(`scanned ${AUTHORED_FACTS_MIN_SCANNED - 1} < ${AUTHORED_FACTS_MIN_SCANNED}`)
    expect(authoredFactsVerdict(mkAudited(AUTHORED_FACTS_MIN_SCANNED)).ok).toBe(true)
  })

  it('仓库现状：三条判据的判定都过下限（下限没定错）', () => {
    const lv60 = auditCatalogLevel60()!
    expect(lv60.compared).toBeGreaterThanOrEqual(LEVEL60_MIN_COMPARED)
    expect(level60Verdict(lv60, ROOT).ok).toBe(true)
    const authored = auditAuthoredFacts()
    expect(authored.scanned.length).toBeGreaterThanOrEqual(AUTHORED_FACTS_MIN_SCANNED)
    expect(authoredFactsVerdict(authored).ok).toBe(true)
  })

  // ───────────────────────────────────────────────────────────────────────────
  // 2026-10-06 补：**棘轮**的反空洞面（用户质询「count < frozen 凭什么是进步」后加）
  //
  // 棘轮只比对 `count === frozen`，于是扫描面塌陷（目录改名/搬家、git scope 变了）会让 count
  // 掉到 0 而判据照样绿；若 frozen > 0，判据还会红着说「是进步，把基线下调到 0」——照做 =
  // 永久关闭护栏。下面锁「扫不到 ≠ 干净」：空 root 下 scanned 必须触发下限。
  it('棘轮反空洞：空 root 扫不到任何文件 ⇒ scanned 为 0（会被下限拦）', () => {
    const empty = mkdtempSync(join(tmpdir(), 'ratchet-void-'))
    try {
      expect(scanExhibitionLayerImports(empty).scanned).toBe(0)
      expect(scanCoreRoleImports(empty).scanned).toBe(0)
      expect(scanRoleModuleValueDeps(empty).scanned).toBe(0)
    } finally {
      rmSync(empty, { recursive: true, force: true })
    }
  })

  it('棘轮反空洞：下限 > 0 且 ≤ 仓库实测（既不放过塌陷、也不误报正常树）', () => {
    // 下限必须 > 0，否则「扫到 0 个文件」仍会绿——那正是要拦的形态
    for (const floor of [AGENT_BRANCH_MIN_FILES, EXHIBITION_LAYER_MIN_FILES, CORE_ROLE_IMPORT_MIN_FILES,
      ROLE_MODULE_DEP_MIN_FILES, CORE_ROLE_SCAN_MIN_FILES]) {
      expect(floor).toBeGreaterThan(0)
    }
    // 下限不得高于实测，否则正常树也会假红
    expect(listAgentBranchFiles().length).toBeGreaterThanOrEqual(AGENT_BRANCH_MIN_FILES)
    expect(scanExhibitionLayerImports().scanned).toBeGreaterThanOrEqual(EXHIBITION_LAYER_MIN_FILES)
    expect(scanCoreRoleImports().scanned).toBeGreaterThanOrEqual(CORE_ROLE_IMPORT_MIN_FILES)
    expect(scanRoleModuleValueDeps().scanned).toBeGreaterThanOrEqual(ROLE_MODULE_DEP_MIN_FILES)
    expect(scanCoreRoleFields(ROOT)!.scanned).toBeGreaterThanOrEqual(CORE_ROLE_SCAN_MIN_FILES)
  })

  it('棘轮反空洞：仓库现状 6 条身份棘轮的 scanned 都过下限（下限没定错）', () => {
    const layer = scanExhibitionLayerImports()
    expect(layer.count).toBe(EXHIBITION_LAYER_IMPORT_BASELINE)
    expect(layer.scanned).toBeGreaterThanOrEqual(EXHIBITION_LAYER_MIN_FILES)
    const coreRole = scanCoreRoleImports()
    expect(coreRole.count).toBe(CORE_ROLE_IMPORT_BASELINE)
    expect(coreRole.scanned).toBeGreaterThanOrEqual(CORE_ROLE_IMPORT_MIN_FILES)
    const roleDeps = scanRoleModuleValueDeps()
    expect(roleDeps.count).toBe(ROLE_MODULE_DEP_BASELINE)
    expect(roleDeps.scanned).toBeGreaterThanOrEqual(ROLE_MODULE_DEP_MIN_FILES)
    expect(scanCoreRoleFields(ROOT)!.scanned).toBeGreaterThanOrEqual(CORE_ROLE_SCAN_MIN_FILES)
    expect(scanCoreRoleInfix(ROOT)!.scanned).toBeGreaterThanOrEqual(CORE_ROLE_SCAN_MIN_FILES)
  })
})
