/**
 * 机器护栏的仓库级集成测试（scripts/check-guards.mjs）。
 *
 * 判据域单元测试已按 layer / debt / docs / dead-channels / data 拆到同目录五文件；
 * 这里只保留 runAllChecks、测试环委派与全仓自洽。
 *
 * 并行 WIP 的瞬态红基线见 .claude/reports/checkguards-baseline-reds.txt（gitignore，仅本机有效，不参与断言）。
 */

import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  CORE_ROLE_FIELD_BASELINE,
  ROLE_MODULE_DEP_BASELINE,
  AGENT_BRANCH_BASELINE,
  CORE_AGENT_BRANCH_BASELINE,
  CORE_ROLE_IMPORT_BASELINE,
  EXHIBITION_LAYER_IMPORT_BASELINE,
  runAllChecks,
} from '../../../scripts/check-guards.mjs'
import {
  DOCS_READING_TESTS,
  DOCS_READING_MIN_TESTS,
  DOCS_READING_MIN_SCANNED,
  scanDocsReadingTests,
  isDocsOnlyChange,
} from '../../../scripts/lib/docs-reading-tests.mjs'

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
