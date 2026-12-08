/** 分层、角色身份、注册表与展示层依赖护栏。完整迁移自 checkGuards.test.ts，测试主体逐字保留。 */

import { describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  CORE_ROLE_FIELD_BASELINE,
  ROLE_FIELD_EXEMPT,
  findRoleFieldRefs,
  rolePrefixesFrom,
  scanCoreRoleFields,
  CORE_ROLE_INFIX_BASELINE,
  ROLE_INFIX_EXEMPT,
  camelSegments,
  findRoleInfixRefs,
  scanCoreRoleInfix,
  ROLE_MODULE_DEP_BASELINE,
  ROLE_MODULE_DEP_DIRS,
  findRoleModuleValueDeps,
  scanRoleModuleValueDeps,
  AGENT_BRANCH_BASELINE,
  AGENT_BRANCH_DIR,
  AGENT_BRANCH_FILE,
  CORE_AGENT_BRANCH_BASELINE,
  CORE_AGENT_BRANCH_FILES,
  RATCHET_BURNDOWN,
  RATCHET_CURRENT_MAX,
  computeBurndown,
  countAgentIdBranchLinesInFiles,
  countAgentBranchLines,
  listAgentBranchFiles,
  detectFetchStub,
  detectExhibitionLayerImport,
  countExhibitionLayerImports,
  fetchStubViolations,
  findForbiddenTracked,
  countAgentIdBranchLines,
  extractSettingIds,
  loadRegistrySnapshot,
  scanSettingsCoverage,
  settingsCoverageOk,
  formatSettingsCoverage,
  SETTINGS_COVERAGE_MIN_MODULES,
  SETTINGS_UNTESTED_BACKLOG,
} from '../../../scripts/check-guards.mjs'

describe('detectFetchStub（直接操纵全局 fetch 的写法）', () => {
  it('抓全部四种 stub 形态', () => {
    expect(detectFetchStub(`vi.stubGlobal('fetch', mock)`)).toBe(true)
    expect(detectFetchStub(`vi.stubGlobal("fetch", mock)`)).toBe(true)
    expect(detectFetchStub('global.fetch = mock')).toBe(true)
    expect(detectFetchStub('globalThis.fetch = mock')).toBe(true)
    expect(detectFetchStub('(global as any).fetch = mock')).toBe(true)
  })

  it('放行合法路径（harness 消费者 / 普通调用）', () => {
    expect(detectFetchStub(`const { config } = await setupHarness(['1371'])`)).toBe(false)
    expect(detectFetchStub('mockStaticFetch(catalog)')).toBe(false)
    expect(detectFetchStub('await fetch(url)')).toBe(false)
    expect(detectFetchStub('vi.unstubAllGlobals()')).toBe(false)
  })
})

describe('fetchStubViolations（harness 本体豁免）', () => {
  it('harness.ts 是唯一合法实现，不计违规', () => {
    const files = [
      { path: 'src/test/harness.ts', content: `vi.stubGlobal('fetch', ...)` },
      { path: 'src/mechanics/__tests__/x.test.ts', content: `vi.stubGlobal('fetch', ...)` },
    ]
    expect(fetchStubViolations(files)).toEqual(['src/mechanics/__tests__/x.test.ts'])
  })
})

describe('countAgentIdBranchLines（按行计，与棘轮基线同口径）', () => {
  it('同一行两处出现只计一行（与 grep -c 语义一致）', () => {
    expect(countAgentIdBranchLines(`if (a.agentId === '1' || b.agentId === '2') {}`)).toBe(1)
    expect(countAgentIdBranchLines(`c.agentId !== '3'`)).toBe(1)
    expect(countAgentIdBranchLines(`const cfg = characters.find(c => c.agentId)`)).toBe(0)
  })

  it('★ 注释行不计（2026-09-12 收紧：口径不再惩罚写文档的人）', () => {
    // 事故形状：迁移时在注释里解释「原本是 findIndex(c => c.agentId === 'xxxx')」，
    // 被自己的计数器数成 1 处违规（代码其实已清零）——文档写得越清楚，基线越容易假红。
    expect(countAgentIdBranchLines(`// const x = c.agentId === '1'`)).toBe(0)
    expect(countAgentIdBranchLines(` * c.agentId !== '2'`)).toBe(0)
    expect(countAgentIdBranchLines(`/* if (c.agentId === '3') {} */`)).toBe(0)
    // 真代码仍计；注释与代码同行时按代码计（行首非注释标记）
    expect(countAgentIdBranchLines(`if (c.agentId === '4') {} // 注释`)).toBe(1)
  })
})

describe('findForbiddenTracked（工作状态 ≠ 项目知识）', () => {
  it('task-ledger / ledgers / .zcode / .freebuff / 未白名单的 .claude 文件都拒绝', () => {
    expect(findForbiddenTracked(['.claude/task-ledger.md'])).toEqual(['.claude/task-ledger.md'])
    expect(findForbiddenTracked(['.claude/ledgers/guards-task-ledger-20260830.md'])).toHaveLength(1)
    expect(findForbiddenTracked(['.zcode/plans/x.md'])).toHaveLength(1)
    expect(findForbiddenTracked(['.freebuff/project-id'])).toEqual(['.freebuff/project-id'])
    expect(findForbiddenTracked(['.claude/unknown.json'])).toHaveLength(1)
    expect(findForbiddenTracked(['.claude/settings.local.json'])).toEqual([])
    expect(findForbiddenTracked(['src/core/damage.ts'])).toEqual([])
  })
})

describe('detectExhibitionLayerImport（展示层禁越层 import 引擎/录入层）', () => {
  it('抓运行时 import / export-from / 动态 import 三种形态', () => {
    expect(detectExhibitionLayerImport(`import { calcPanel } from '@/core/panel'`)).toBe(true)
    expect(detectExhibitionLayerImport(`import { getAgentMechanic } from '@/mechanics'`)).toBe(true)
    expect(detectExhibitionLayerImport(`import { agentSpecs } from '@/specs/registry'`)).toBe(true)
    expect(detectExhibitionLayerImport(`export { sharpCritMultiplier } from '@/core/damage'`)).toBe(true)
    expect(detectExhibitionLayerImport(`const m = await import('@/core/damage')`)).toBe(true)
  })

  it('放行：import type / 注释 / 编排层 / 相对路径 / 深层业务模块', () => {
    expect(detectExhibitionLayerImport(`import type { AgentMechanicSpec } from '@/specs/types'`)).toBe(false)
    expect(detectExhibitionLayerImport(`  // import { x } from '@/core/damage'`)).toBe(false)
    expect(detectExhibitionLayerImport(`import { useResourceCalc } from '@/composables/useResourceCalc'`)).toBe(false)
    expect(detectExhibitionLayerImport(`import FinalPanel from './FinalPanel.vue'`)).toBe(false)
    expect(detectExhibitionLayerImport(`import { fmt } from '@/utils/format'`)).toBe(false)
    // '@/corex/...' 不是 @/core 子路径，不得误抓（前缀必须紧跟 / 或引号）
    expect(detectExhibitionLayerImport(`import { x } from '@/corex/y'`)).toBe(false)
  })

  it('按行计数（同一个 .vue 多处只算多行）', () => {
    const src = [
      `import { a } from '@/core/panel'`,
      `import type { T } from '@/core/panel'`,
      `import { b } from '@/mechanics'`,
    ].join('\n')
    expect(countExhibitionLayerImports(src)).toBe(2)
  })
})

describe('extractSettingIds（settings 块抽取）', () => {
  it('字符串字面量与常量引用两种形态都能抽', () => {
    const src = [
      'const FOO_SETTING = \'foo.bar\'',
      'const mechanic = {',
      '  settings: [',
      '    { id: \'baz.qux\', label: \'x\' },',
      '    { id: FOO_SETTING, label: \'y\' },',
      '  ],',
      '}',
    ].join('\n')
    expect(extractSettingIds(src)).toEqual(['baz.qux', 'foo.bar'])
  })

  it('无 settings 块返回空', () => {
    expect(extractSettingIds('const a = 1')).toEqual([])
  })
})

describe('判据 4 扫描面接运行时注册表（2026-09-20 round 49 换尺，规则 17② 口径纠正）', () => {
  // 背景：R47/R48 两任实测「块起始正则」**结构性漏扫** —— 只认 Form-A（`settings: [ … ]` 内联），
  // 实测 35 模块 / 84 id，而运行时真值是 55 / 180（**漏扫 96 id / 5 形态**；Form-C 要跨变量解析、
  // Form-D 要跨语句追踪、Form-E 的 id 根本不在 .ts 里）。⇒ 扫描面改为运行时注册表
  // （`scripts/dump-mechanic-registry.mjs` 子进程 dump）。
  // 本组锁的是**换尺本身**：真值面确实接上了、正则面不再定「有哪些滑块」、反空洞下限按新尺标定。
  it('★ 扫描面 = 运行时注册表（不是 agents/*.ts 的正则面）', () => {
    const report = scanSettingsCoverage()
    const snap = loadRegistrySnapshot()
    // 真值面直接来自注册表：每个模块的 id 集合与 dump 逐字相同
    expect(report.declared.size).toBe(snap.modules)
    expect([...report.declared.values()].flat().length).toBe(snap.ids)
    for (const m of snap.byModule) expect(report.declared.get(m.moduleId)).toEqual(m.ids)
    // 反空洞：真值面必须**显著大于**旧正则面（R48 实测 84 → 180）；
    // 若有人把扫描面改回正则，这里立刻红（84 < 180 × 0.75）
    expect(snap.ids).toBeGreaterThan(120)
  })

  it('★ 正则面降级为「零假阳性交叉校验」：可见但不在注册表里的 id 必须为空', () => {
    // R48 实测：旧面扫到的 84 个 id **全部**在注册表里（零假阳性）= 旧面是**纯漏扫**。
    // 这条把该结论变成常驻守卫：放宽正则（纳入非 settings 的 `id:` 字面量）会让它非空。
    const report = scanSettingsCoverage()
    expect(report.regexOnly).toEqual([])
  })

  it('★ 反空洞下限按新尺标定（55，不是旧尺的 35），且确有判别力', () => {
    // 判别力实测：`import.meta.glob` 失效 ⇒ 3 个 spec-only 模块消失 ⇒ 模块数 55 → 52 < 55 ⇒ 红。
    // 若有人把常量退回 35，那条注入就抓不住了（35 < 52）⇒ 这条锁住「不得回调到失去判别力」。
    const { declared } = scanSettingsCoverage()
    expect(declared.size).toBeGreaterThanOrEqual(SETTINGS_COVERAGE_MIN_MODULES)
    expect(SETTINGS_COVERAGE_MIN_MODULES).toBeGreaterThan(52)
    // 且不得高于实测（否则假红）
    expect(SETTINGS_COVERAGE_MIN_MODULES).toBeLessThanOrEqual(declared.size)
  })

  it('★ 存量冻结清单 = 实测的无测试引用集合（不是豁免面的橡皮图章）', () => {
    const report = scanSettingsCoverage()
    const untestedIds = report.untested.map(u => u.slice(u.indexOf('::') + 2))
    // 冻结清单与实测**逐条相等**（顺序无关）：多一条 ⇒ 清单过期（有人补了测试没删行）；
    // 少一条 ⇒ 有缺口没登记（换尺没做干净）
    expect([...SETTINGS_UNTESTED_BACKLOG].sort()).toEqual([...untestedIds].sort())
    // 清单里不得出现「不在注册表面上的 id」（防止拿不存在的条目凑数）
    const allIds = new Set([...report.declared.values()].flat())
    for (const id of SETTINGS_UNTESTED_BACKLOG) expect(allIds.has(id)).toBe(true)
  })

  it('★ 新尺下「新滑块仍然红」：不在冻结清单里的未测 id 会进 newGaps', () => {
    // 换尺最容易被质疑的一点是「冻结 60 条 = 放宽判据」。这条证明棘轮的防变差职责仍在：
    // 构造一个不在清单里的未测 id ⇒ 它必须被判成新缺口（即 `ok=false`）。
    const report = scanSettingsCoverage()
    const fake = { ...report, untested: [...report.untested, 'agent:zzz::brand.newSlider'], stale: [] }
    const newGaps = fake.untested.filter(e => !SETTINGS_UNTESTED_BACKLOG.some(b => e.endsWith(`::${b}`)))
    expect(newGaps).toEqual(['agent:zzz::brand.newSlider'])
    expect(settingsCoverageOk(fake, newGaps, SETTINGS_COVERAGE_MIN_MODULES)).toBe(false)
  })

  it('★ 棘轮 frozen 与冻结清单长度同步（R44 教训：只改一处 ⇒ check-guards 全绿而 verify 红）', () => {
    // R44 实测踩过：改了棘轮基线常量却漏改 `RATCHET_BURNDOWN.frozen` ⇒ `check-guards` 19/19 全绿，
    // 而 vitest 里 computeBurndown 的断言红（`expected 15 to be 14`）。⇒ 两处必须成对锁。
    const e = RATCHET_BURNDOWN.find(x => x.id === '滑块生效测试存量')!
    expect(e, '棘轮登记表缺「滑块生效测试存量」条目').toBeDefined()
    expect(e.frozen, 'frozen 必须等于 SETTINGS_UNTESTED_BACKLOG.length').toBe(SETTINGS_UNTESTED_BACKLOG.length)
    expect(e.target).toBe(0)
    expect(e.due).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(e.current.length).toBeGreaterThan(10)   // 防「冻结 = 永久豁免」：必须有可执行的下一步
    expect(e.current.length).toBeLessThanOrEqual(RATCHET_CURRENT_MAX)
  })

  it('★ 剩余量口径**不得写成 `newGaps.length`**（清零后改成行为断言，不再靠 `frozen > 0` 兜底）', () => {
    // 沿革：本条原是 `expect(e.frozen).toBeGreaterThan(0)`，作为「measure 没被写成 `newGaps.length`」的
    // 代理判据（`newGaps` 只在**新**滑块出现时非空 ⇒ 存量从提醒面消失、done 恒 true）。
    // ⚠ **R51（2026-09-20 round 51）该清单首次合法清零**（7 条经用户裁决全部处置）⇒ `frozen === 0`
    // 是**达成目标**而不是作弊，那条代理判据会把「真的还清了」误判成「口径坏了」。
    // ⇒ 换成**行为断言**（本文件 `:1671-1675` 的既有纪律：不断言源码表达式，断言行为）：
    //   直接驱动 `computeBurndown`，证明「被还清时 done=true」与「未还清时 done=false」**可分辨**。
    // ⚠ 这条比原来的代理判据**更强**：原来只证明「数字非零」，现在证明「清零语义正确」。
    const e = RATCHET_BURNDOWN.find(x => x.id === '滑块生效测试存量')!
    // ⚠ `atFrozen` 是**另一个 describe 块**的局部 fixture ⇒ 这里自己按 id 取（同款写法）
    const atFrozen = (id: string) => RATCHET_BURNDOWN.find(x => x.id === id)!.frozen
    // 当前值 ⇒ 已还清（frozen ≤ target）
    const cleared = computeBurndown(atFrozen, '2028-01-15').find(r => r.id === e.id)!
    expect(cleared.remaining).toBe(0)
    expect(cleared.done).toBe(true)
    // ★★ 反空洞（本条的判别力所在）：把 measure 注入成**虚假的未还清**（+3）⇒ 必须 done=false，
    // 且 progress 不得被算成「已还」。若哪天 measure 被写成 `newGaps.length`（恒 0），
    // 这里的 `+3` 注入仍会给出 3 ⇒ 该断言**不靠清单长度**也能守住口径。
    const faked = computeBurndown(id => e.id === id ? e.frozen + 3 : atFrozen(id), '2028-01-15')
      .find(r => r.id === e.id)!
    expect(faked.done, '注入「未还清」后必须 done=false（否则清零语义失效）').toBe(false)
    expect(faked.remaining).toBe(3)
  })
})

describe('settingsCoverageOk（判据 4 的反空洞下限，2026-09-20 round 47）', () => {
  // 背景：原判据 `ok = newGaps.length === 0` 在**抽取器整体失效**时仍绿——把 extractSettingIds
  // 注入成恒 `return []` ⇒ 打印「已测 0/0」并 `19 guard checks passed`（EXIT=0），
  // 与「真的 84/84 全测」在退出码上不可区分（R47 闸门实测：pristine 上同样复现 ⇒ 存量缺陷）。
  // 修法 = 加一条「扫到的**模块数** ≥ 冻结实测值」的下限（口径选模块数而非滑块数：滑块数随录入
  // 进展自然增减，拿它当下限 = 把判据强度绑在业务量上）。同族先例：判据 13 `NOUN_SOURCE_MIN_KEYS`、
  // 判据 19 `LAYER_INVERSION_MIN_TOTAL_SITES`。
  const mkReport = (moduleCount: number) =>
    ({ declared: new Map(Array.from({ length: moduleCount }, (_, i) => [`m${i}.ts`, ['a.b']])), untested: [], stale: [] })

  it('可红性自证：扫描面空洞（0 模块）⇒ 判红，且不是「平凡绿」', () => {
    // 这是**核心判别力**断言：闸门原文的收口条件是「任何下限都只把 0/0 变成另一种平凡绿」。
    // 恒空注入的读数正是 0 模块 ⇒ 下限必须在这里判红，否则本改动毫无价值。
    expect(settingsCoverageOk(mkReport(0), [], SETTINGS_COVERAGE_MIN_MODULES)).toBe(false)
    // 逐字钉住失败归因（防「红了但红在别处」）
    const out = formatSettingsCoverage(mkReport(0), [], SETTINGS_COVERAGE_MIN_MODULES).join('\n')
    expect(out).toContain('反空洞下限')
  })

  it('★ 下限不得写成 0 / 恒真（闸门收口条件的形式化锁）', () => {
    // 若有人把常量改成 0（或把 ok 改成恒真），上面那条会**静默失效** —— 这条专门拦它。
    expect(SETTINGS_COVERAGE_MIN_MODULES).toBeGreaterThan(0)
    // 0 模块 + 下限 0 ⇒ 正是「平凡绿」形态；断言它此刻仍被判定为绿，从而证明上面那条
    // 是靠**常量 >0** 才成立的（常量归零 ⇒ 判别力消失，本断言会跟着上面那条一起红）。
    expect(settingsCoverageOk(mkReport(0), [], 0)).toBe(true)
  })

  it('边界：恰好等于下限 ⇒ 绿；差一个 ⇒ 红（防「>= 写成 >」的静默偏移）', () => {
    const M = SETTINGS_COVERAGE_MIN_MODULES
    expect(settingsCoverageOk(mkReport(M), [], M)).toBe(true)
    expect(settingsCoverageOk(mkReport(M - 1), [], M)).toBe(false)
  })

  it('下限不掩盖原有职责：有未测缺口 ⇒ 即使模块数达标也红', () => {
    expect(settingsCoverageOk(mkReport(SETTINGS_COVERAGE_MIN_MODULES), ['x.ts::y.z'], SETTINGS_COVERAGE_MIN_MODULES)).toBe(false)
    expect(formatSettingsCoverage(mkReport(SETTINGS_COVERAGE_MIN_MODULES), ['x.ts::y.z'], SETTINGS_COVERAGE_MIN_MODULES).join('\n'))
      .toContain('新滑块无测试引用')
  })

  it('下限已按实测标定：当前仓库扫到的模块数 ≥ 常量（常量不得高于实测，否则假红）', () => {
    const { declared } = scanSettingsCoverage()
    expect(declared.size).toBeGreaterThanOrEqual(SETTINGS_COVERAGE_MIN_MODULES)
    // 反向上界：常量也不该低到失去意义（恒空注入实测 0 ⇒ 只要 >0 就有判别力；
    // 但按同族纪律它应≈实测值，故钉「不得低于实测的一半」防有人随手改小）
    expect(SETTINGS_COVERAGE_MIN_MODULES).toBeGreaterThanOrEqual(Math.floor(declared.size / 2))
  })
})

describe('countAgentIdBranchLinesInFiles（core 棘轮：规则 6 的引擎层延伸）', () => {
  it('按文件求和，口径与单文件计数一致', () => {
    const src = `if (c.agentId === '1051') {}\nif (x.agentId !== '1571') {}`
    expect(countAgentIdBranchLines(src)).toBe(2)
    // 真实仓库：core 两个文件的总和应等于冻结基线
    const total = countAgentIdBranchLinesInFiles(CORE_AGENT_BRANCH_FILES)
    expect(total).toBe(CORE_AGENT_BRANCH_BASELINE)
    expect(CORE_AGENT_BRANCH_FILES.length).toBeGreaterThan(0)
  })
})

describe('编排层度量范围（2026-09-12 口径纠正：单文件 → 入口 + resourceCalc/ 目录）', () => {
  // 为什么需要这组用例：原口径只量 useResourceCalc.ts 一个文件，而 #10 把代码搬进 resourceCalc/
  // ——特判随代码搬家即可「降基线」。实测标称 53→8 实为编排层全量 86→86（净 0）。
  // 这组用例把「度量面必须覆盖目录」钉死，防回归成单文件口径（那会让护栏奖励搬家而非清偿）。
  it('度量面 = 入口 + 目录内全部 .ts（不是只有入口一个文件）', () => {
    const files = listAgentBranchFiles()
    expect(files).toContain(AGENT_BRANCH_FILE)
    expect(files.length).toBeGreaterThan(1)                       // 若退回单文件口径，此断言即红
    for (const f of files.filter(f => f.includes(AGENT_BRANCH_DIR))) {
      expect(f.startsWith(AGENT_BRANCH_DIR)).toBe(true)
      expect(f.endsWith('.ts')).toBe(true)
    }
    // 目录内的执行域文件必须在册（这几个正是 #10 的落点，历史上曾是盲区）
    expect(files.some(f => f.endsWith('resourceCalc/convergence.ts'))).toBe(true)
    expect(files.some(f => f.endsWith('resourceCalc/helpers.ts'))).toBe(true)
    expect(files.some(f => f.endsWith('resourceCalc/damagePool.ts'))).toBe(true)
  })

  it('全量计数 == 登记表 frozen，且**严格大于**入口单文件计数（证明目录确实进了度量面）', () => {
    const total = countAgentBranchLines()
    expect(total).toBe(AGENT_BRANCH_BASELINE)
    expect(RATCHET_BURNDOWN.find(e => e.id === 'agentId 分支')!.frozen).toBe(AGENT_BRANCH_BASELINE)
    // CC-276：全量已清零，「总计数 > 入口计数」无法再证明目录进了度量面 ⇒ 该证明改由上一例的
    // `listAgentBranchFiles()` 含 convergence/helpers/damagePool 断言承担；这里只保留入口 ≤ 总计。
    const entryOnly = countAgentIdBranchLinesInFiles([AGENT_BRANCH_FILE])
    expect(total).toBeGreaterThanOrEqual(entryOnly)
  })
})

describe('判据 22：core 角色前缀字段计数棘轮（scripts/lib/core-role-field-ratchet.mjs）', () => {
  it('基线常量 == RATCHET_BURNDOWN.frozen，且登记了 due/current（改基线必须两处同步）', () => {
    const e = RATCHET_BURNDOWN.find(x => x.id === 'core 角色前缀字段')!
    expect(e).toBeDefined()
    expect(e.frozen).toBe(CORE_ROLE_FIELD_BASELINE)
    // 2026-09-27 CC-40：判据 22 清零后是硬门（frozen 0 / target 0），不再要求 target < frozen。
    if (e.frozen > 0) expect(e.target).toBeLessThan(e.frozen)
    else expect(e.target).toBe(0)
    expect(e.due).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(e.current.length).toBeGreaterThan(10)
  })

  it('检测器只数代码部分，跳过注释与豁免词（正控 + 负控）', () => {
    const prefixes = rolePrefixesFrom(['billy.ts', 'starlightBilly.ts', 'qingyi.ts', 'trigger.ts', 'index.ts', 'types.ts'])
    expect(prefixes).toEqual(['billy', 'qingyi', 'trigger'])
    const src = [
      'const a = cfg.billyC1Energy + cfg.qingyiC4Energy // lycaonC2Energy qingyiInComment',
      '// billyLineComment',
      '/* billyBlockStart',
      ' * qingyiInBlock',
      ' */',
      'const n = r.triggerCount + r.triggerSlot + r.triggerElement + r.triggerIndex + r.triggerShotCount',  // 前四项通用；triggerShotCount = 假想扳机角色字段（正控）
      'const billy = 1  // 裸前缀（无大写尾）不算',
    ].join('\n')
    const refs = findRoleFieldRefs(src, prefixes)
    expect(refs.map(r => `${r.field}@${r.line}`)).toEqual(['billyC1Energy@1', 'qingyiC4Energy@1', 'triggerShotCount@6'])
    expect(ROLE_FIELD_EXEMPT).toContain('triggerCount')
    expect(ROLE_FIELD_EXEMPT).toContain('triggerSlot')
    expect(ROLE_FIELD_EXEMPT).toContain('triggerElement')
    expect(ROLE_FIELD_EXEMPT).toContain('triggerIndex')
    // 负控：去掉豁免 ⇒ 通用词都被计入；扳机专属正控在两种口径下都计入。
    const withoutExempt = findRoleFieldRefs(src, prefixes, [])
    expect(withoutExempt.map(r => r.field)).toEqual(expect.arrayContaining(['triggerCount', 'triggerElement', 'triggerIndex']))
    expect(withoutExempt.some(r => r.field === 'triggerShotCount')).toBe(true)
  })

  it('仓库实测读数 == 基线（同 check-guards 判据 22）', () => {
    const r = scanCoreRoleFields(process.cwd())
    expect(r).not.toBeNull()
    expect(r!.count).toBe(CORE_ROLE_FIELD_BASELINE)
  })
})

describe('判据 23：角色名中缀 / core 子目录棘轮（CC-43b，scripts/lib/core-role-field-ratchet.mjs）', () => {
  it('基线常量 == RATCHET_BURNDOWN.frozen，且登记了 due/current', () => {
    const e = RATCHET_BURNDOWN.find(x => x.id === 'core 角色名中缀/子目录')!
    expect(e).toBeDefined()
    expect(e.frozen).toBe(CORE_ROLE_INFIX_BASELINE)
    if (e.frozen > 0) expect(e.target).toBeLessThan(e.frozen)
    else expect(e.target).toBe(0)
    expect(e.due).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(e.current.length).toBeGreaterThan(10)
  })

  it('驼峰切段', () => {
    expect(camelSegments('computeRemielleEntryPanel')).toEqual(['compute', 'Remielle', 'Entry', 'Panel'])
    expect(camelSegments('SIGRID_LANCE_SEGMENT_IDS')).toEqual(['SIGRID', 'LANCE', 'SEGMENT', 'IDS'])
    expect(camelSegments('xideAAActive')).toEqual(['xide', 'AA', 'Active'])
  })

  it('检测器：中缀/前缀/全大写常量都计；撞词段（Benefit≠ben）、trigger、注释、字符串、豁免不计（正控 + 负控）', () => {
    const prefixes = rolePrefixesFrom(['ben.ts', 'liuyin.ts', 'sigrid.ts', 'trigger.ts', 'index.ts'])
    const src = [
      'const a = applyLiuyinPromote(x) + liuyinHug + SIGRID_IDS // computeLiuyinInComment',
      'const b = teamBenefit + triggerShotCount + perSlotTriggers',
      "const s = 'computeLiuyinInString'",
      '/* liuyinBlock',
      ' */',
      'const c = autoYidhariAxis + isBen',
    ].join('\n')
    const refs = findRoleInfixRefs(src, prefixes, ['autoYidhariAxis'])
    expect(refs.map(r => `${r.field}@${r.line}`)).toEqual(['applyLiuyinPromote@1', 'liuyinHug@1', 'SIGRID_IDS@1', 'isBen@6'])
    expect(ROLE_INFIX_EXEMPT).toContain('autoYidhariAxis')
    // 负控：豁免表为空 ⇒ 仍不会误计 autoYidhariAxis 以外的东西（yidhari 前缀不在本例 prefixes 里）
    expect(findRoleInfixRefs('const x = benBonus', prefixes, []).map(r => r.field)).toEqual(['benBonus'])
  })

  it('仓库实测读数 == 基线（同 check-guards 判据 23）', () => {
    const r = scanCoreRoleInfix(process.cwd())
    expect(r).not.toBeNull()
    expect(r!.count).toBe(CORE_ROLE_INFIX_BASELINE)
  })
})

describe('判据 24：编排层 + core → 角色模块值依赖（CC-45 硬门）', () => {
  it('检测器：单行/多行值导入、export from、裸 import、动态 import、相对路径都计；type-only、注释、注册表路径不计（正控 + 负控）', () => {
    const src = [
      "import { a } from '@/mechanics/agents/liuyin'",            // 1 计
      'import {',                                                  // 2 计（多行）
      '  b,',
      '  c,',
      "} from '@/mechanics/agents/norma'",
      "import type { T } from '@/mechanics/agents/sigrid'",        // 6 不计
      "export type { U } from '@/mechanics/agents/remielle'",      // 7 不计
      "export { d } from '@/mechanics/agents/velina'",             // 8 计
      "import '@/mechanics/agents/side'",                          // 9 计
      "const m = await import('@/mechanics/agents/lazy')",         // 10 计
      "// import { e } from '@/mechanics/agents/commented'",       // 11 不计
      "import { getAgentMechanic } from '@/mechanics'",            // 12 不计（注册表）
      "import { f } from '../../mechanics/agents/rel'",            // 13 计
      "import { g } from '@/mechanics/types'",                     // 14 不计
    ].join('\n')
    expect(findRoleModuleValueDeps(src).map(d => `${d.line}:${d.kind}`)).toEqual([
      '1:import', '2:import', '8:export', '9:side-effect', '10:dynamic', '13:import',
    ])
    expect(findRoleModuleValueDeps("import type {\n  X,\n} from '@/mechanics/agents/a'")).toEqual([])
  })

  it('扫描器：临时目录里放一条多行值导入 ⇒ 计 1；测试文件不计', () => {
    const root = mkdtempSync(join(tmpdir(), 'rmdep-'))
    mkdirSync(join(root, 'src/composables/x/__tests__'), { recursive: true })
    writeFileSync(join(root, 'src/composables/x/a.ts'), "import {\n  z,\n} from '@/mechanics/agents/liuyin'\n")
    writeFileSync(join(root, 'src/composables/x/__tests__/a.test.ts'), "import { z } from '@/mechanics/agents/liuyin'\n")
    const r = scanRoleModuleValueDeps(root)
    expect(r.count).toBe(1)
    expect(r.sites[0]).toMatchObject({ file: 'src/composables/x/a.ts', line: 1, kind: 'import' })
  })

  it('仓库实测读数 == 基线 0（同 check-guards 判据 24）', () => {
    expect(ROLE_MODULE_DEP_DIRS).toEqual(['src/core', 'src/composables'])
    expect(ROLE_MODULE_DEP_BASELINE).toBe(0)
    expect(scanRoleModuleValueDeps(process.cwd()).count).toBe(ROLE_MODULE_DEP_BASELINE)
  })
})
