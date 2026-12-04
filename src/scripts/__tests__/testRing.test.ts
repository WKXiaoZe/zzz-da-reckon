/**
 * 测试四环与按需入口的行为判据：路径身份、unknown fail-closed、报告完整性与升环建议。
 * 默认 basename CLI 只是旧判据 32 的兼容视图；真实 Vitest 参数必须逐路径断言。
 */
import { describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import {
  CORE_EXCLUDES, CORE_INVARIANTS, CORE_MAX_SECONDS, FAST_MAX_SECONDS, CURVE_FILES, CURVE_PATHS,
  CURVE_HEAVY_FILES, CURVE_LIGHT_FILES, CURVE_HEAVY_PATHS, CURVE_LIGHT_PATHS, CURVE_HEAVY_MIN_SECONDS,
  OPT_IN_FILES, OPT_IN_PATHS, MEASURED_SECONDS, TEST_FILE_PATHS,
  adviseFor, computeExclusionPaths, createDurationLookup, exclusionPathsFor, excludesFor, executionRingFor, measureRing, vitestArgsFor,
} from '../../../scripts/test-ring.mjs'
import {
  buildTestDurationsDocument, computeGeneratorSha256, createVersionFingerprint, entriesFromReport,
  fingerprintManifest, measureTestReport, normalizeReportTestPath, parseGitTestManifest, readGitTestManifest,
} from '../../../scripts/gen-test-ring.mjs'
import type { TestDurationsDocument } from '../../../scripts/gen-test-ring.mjs'
import { resolveTestFiles } from '../../../scripts/test-scope.mjs'
import {
  buildRingCoverage, formatFullCommitDistance, formatRingCoverage, fullCommitDistance,
  isFullVerification, latestFullVerification,
} from '../../../scripts/report-ring-coverage.mjs'

const SRC = join(process.cwd(), 'src')

function testFilePaths() {
  const out = new Set<string>()
  const walk = (d: string) => {
    if (!existsSync(d)) return
    for (const n of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, n.name)
      if (n.isDirectory()) walk(p)
      else if (n.name.endsWith('.test.ts')) out.add(p.slice(process.cwd().length + 1).replaceAll('\\', '/'))
    }
  }
  walk(SRC)
  return out
}

const testFileNames = () => new Set([...testFilePaths()].map(path => basename(path)))

describe('测试四环（core / fast / full / curve / optIn）', () => {
  it('日常按需入口只接受仓库内现存的测试文件', () => {
    const file = 'src/scripts/__tests__/testRing.test.ts'
    expect(resolveTestFiles([file], process.cwd())).toEqual([file])
    expect(resolveTestFiles([file, file], process.cwd())).toEqual([file])
    expect(() => resolveTestFiles([], process.cwd())).toThrow(/至少传入一个测试文件/)
    expect(() => resolveTestFiles(['src/nonexistent.test.ts'])).toThrow(/不存在/)
    expect(() => resolveTestFiles(['package.json'])).toThrow(/必须是.*test\.ts/)
    expect(() => resolveTestFiles(['../outside.test.ts'])).toThrow(/必须位于仓库内/)
  })

  it('全角色护栏退出 core，仍保留在 full', () => {
    const file = 'allAgentsGuards.test.ts'
    expect(excludesFor('core')).toContain(file)
    expect(excludesFor('full')).not.toContain(file)
  })

  it('① 嵌套与 full∪curve∪optIn 覆盖均按路径成立，旧 basename 视图保持兼容', () => {
    const core = excludesFor('core')
    const fast = excludesFor('fast')
    const full = excludesFor('full')
    expect(fast.filter(f => !core.includes(f))).toEqual([])
    expect(full.slice().sort()).toEqual([...CURVE_FILES, ...OPT_IN_FILES].sort())
    expect(exclusionPathsFor('full').slice().sort()).toEqual([...CURVE_PATHS, ...OPT_IN_PATHS].sort())
    expect(exclusionPathsFor('full')).toHaveLength(CURVE_PATHS.length + OPT_IN_PATHS.length)
    for (const file of OPT_IN_FILES) {
      expect(core).toContain(file)
      expect(fast).toContain(file)
      expect(excludesFor('curve')).toContain(file)
      expect(excludesFor('optIn')).not.toContain(file)
    }
    expect(full.filter(f => !fast.includes(f))).toEqual([])

    const all = testFilePaths()
    const included = (ring: string) => {
      const excluded = new Set(exclusionPathsFor(ring))
      return new Set([...all].filter(path => !excluded.has(path)))
    }
    const union = new Set([...included('full'), ...included('curve'), ...included('optIn')])
    expect(union).toEqual(all)
    expect([...included('curve')].sort()).toEqual([...CURVE_PATHS].sort())
    expect([...included('optIn')].sort()).toEqual([...OPT_IN_PATHS].sort())
    expect(() => excludesFor('nope')).toThrow()
  })

  it('curve 内部分档互斥、合回全量，且读数来自同一份实测时长', () => {
    expect(CURVE_HEAVY_PATHS.length + CURVE_LIGHT_PATHS.length).toBe(CURVE_PATHS.length)
    expect([...CURVE_HEAVY_FILES, ...CURVE_LIGHT_FILES].sort()).toEqual([...CURVE_FILES].sort())
    expect(CURVE_HEAVY_PATHS.filter(path => CURVE_LIGHT_PATHS.includes(path))).toEqual([])
    const secondsOf = createDurationLookup(TEST_FILE_PATHS, MEASURED_SECONDS)
    const curveManifest = JSON.parse(readFileSync(join(process.cwd(), 'scripts/lib/curve-test-manifest.json'), 'utf8')) as {
      tests: { path: string; curve: boolean; tier?: string }[]
    }
    const forceHeavy = new Set(curveManifest.tests.filter(entry => entry.curve && entry.tier === 'heavy').map(entry => entry.path))
    for (const path of CURVE_HEAVY_PATHS) {
      const seconds = secondsOf(path)
      expect(forceHeavy.has(path) || seconds === undefined || seconds > CURVE_HEAVY_MIN_SECONDS, path).toBe(true)
    }
    for (const path of CURVE_LIGHT_PATHS) expect(secondsOf(path), path).toBeLessThanOrEqual(CURVE_HEAVY_MIN_SECONDS)

    const included = (ring: string) => {
      const excluded = new Set(exclusionPathsFor(ring))
      return TEST_FILE_PATHS.filter(path => !excluded.has(path))
    }
    expect(included('curve-heavy')).toEqual([...CURVE_HEAVY_PATHS].sort())
    expect(included('curve-light')).toEqual([...CURVE_LIGHT_PATHS].sort())
    expect(new Set([...included('curve-heavy'), ...included('curve-light')])).toEqual(new Set(CURVE_PATHS))
    const totalSeconds = (paths: string[]) => paths.reduce((sum, path) => sum + (secondsOf(path) ?? 0), 0)
    expect(measureRing('curve-heavy').seconds).toBeCloseTo(totalSeconds(CURVE_HEAVY_PATHS), 10)
    expect(measureRing('curve-light').seconds).toBeCloseTo(totalSeconds(CURVE_LIGHT_PATHS), 10)
    expect(measureRing('curve').seconds).toBeCloseTo(totalSeconds(CURVE_PATHS), 10)
    expect(vitestArgsFor('curve-light')).toHaveLength(TEST_FILE_PATHS.length - CURVE_LIGHT_PATHS.length)
    expect(vitestArgsFor('curve-heavy')).toHaveLength(TEST_FILE_PATHS.length - CURVE_HEAVY_PATHS.length)
  })

  it('curve 分档对 unknown fail-closed，且日常/重量执行入口不含糊', () => {
    const light = 'src/new/__tests__/knownLight.test.ts'
    const unknown = 'src/new/__tests__/unknownCurve.test.ts'
    const options = {
      allPaths: [light, unknown], durations: { [light]: 10 }, curvePaths: [light, unknown],
      optInPaths: [], invariantPaths: [],
    }
    expect(exclusionPathsFor('curve-heavy', options)).toEqual([light])
    expect(exclusionPathsFor('curve-light', options)).toEqual([unknown])
    expect(executionRingFor('curve')).toBe('curve')
    expect(executionRingFor('curve', '--light')).toBe('curve-light')
    expect(executionRingFor('curve', '--heavy')).toBe('curve-heavy')
    expect(executionRingFor('curve', '--all')).toBe('curve')
    expect(executionRingFor('curve-heavy')).toBe('curve-heavy')
    expect(executionRingFor('curve-light')).toBe('curve-light')
    const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as { scripts: Record<string, string> }
    expect(pkg.scripts['check:curve']).toContain('node scripts/test-ring.mjs curve-light')
    expect(pkg.scripts.verify).toContain('node scripts/test-ring.mjs curve')
    expect(pkg.scripts['check:curve']).not.toContain('npm_lifecycle_event')
    expect(() => executionRingFor('curve', '--unexpected')).toThrow(/只接受/)
  })

  it('② 排除集非空洞，fast 严格宽于 core', () => {
    expect(excludesFor('core').length).toBeGreaterThan(0)
    expect(excludesFor('fast').length).toBeGreaterThan(0)
    expect(excludesFor('fast').length).toBeLessThan(excludesFor('core').length)
    expect(FAST_MAX_SECONDS).toBeGreaterThanOrEqual(CORE_MAX_SECONDS)
  })

  it('④ vitestArgsFor 产出精确仓库路径，不再用 basename glob 误伤同名测试', () => {
    for (const ring of ['core', 'fast', 'full', 'curve', 'optIn']) {
      const args = vitestArgsFor(ring)
      expect(args).toHaveLength(exclusionPathsFor(ring).length)
      for (const arg of args) {
        expect(arg).toMatch(/^--exclude=src\/.+\.test\.ts$/)
        expect(arg).not.toContain('**/')
      }
    }
    expect(vitestArgsFor('full')).toHaveLength(CURVE_PATHS.length + OPT_IN_PATHS.length)
    for (const path of OPT_IN_PATHS) expect(vitestArgsFor('optIn')).not.toContain('--exclude=' + path)
  })

  it('④ 每条路径排除项都是现存测试文件', () => {
    const paths = testFilePaths()
    for (const path of exclusionPathsFor('core')) expect(paths.has(path), path).toBe(true)
  })

  it('⑤ 保留面现存、有理由且真的不被 core 排除', () => {
    const names = testFileNames()
    const core = new Set(excludesFor('core'))
    for (const inv of CORE_INVARIANTS) {
      expect(names.has(inv.file), inv.file).toBe(true)
      expect(inv.why.length).toBeGreaterThan(10)
      expect(core.has(inv.file)).toBe(false)
    }
  })

  it('★ ⑩ core 排除集 = curve/optIn 显式排除 + 路径计时门槛 + unknown fail-closed', () => {
    const core = new Set(exclusionPathsFor('core'))
    const inv = new Set(CORE_INVARIANTS.map(i => i.file))
    const secondsOf = createDurationLookup(TEST_FILE_PATHS, MEASURED_SECONDS)
    for (const path of TEST_FILE_PATHS) {
      if (CURVE_PATHS.includes(path) || OPT_IN_PATHS.includes(path)) {
        expect(core.has(path), path).toBe(true)
        continue
      }
      if (inv.has(basename(path))) continue
      const seconds = secondsOf(path)
      expect(core.has(path), path + ' seconds=' + seconds).toBe(seconds === undefined || seconds >= CORE_MAX_SECONDS)
    }
  })

  it('★ ⑪ fast 只放回 core 中已知且低于 60s 的普通测试，curve/optIn/unknown 仍排除', () => {
    const core = new Set(exclusionPathsFor('core'))
    const fast = new Set(exclusionPathsFor('fast'))
    const secondsOf = createDurationLookup(TEST_FILE_PATHS, MEASURED_SECONDS)
    for (const path of fast) expect(core.has(path), path).toBe(true)
    for (const path of core) {
      if (CURVE_PATHS.includes(path) || OPT_IN_PATHS.includes(path)) {
        expect(fast.has(path), path).toBe(true)
        continue
      }
      const seconds = secondsOf(path)
      expect(fast.has(path), path).toBe(seconds === undefined || seconds >= FAST_MAX_SECONDS)
    }
  })

  it('★ ⑫ measureRing 统计全部保留文件；core/fast 的 unknown-kept 都为 0', () => {
    const m = { core: measureRing('core'), fast: measureRing('fast'), full: measureRing('full') }
    expect(m.core.files).toBeLessThan(m.fast.files)
    expect(m.fast.files).toBeLessThan(m.full.files)
    expect(m.core.seconds).toBeLessThan(m.fast.seconds)
    expect(m.fast.seconds).toBeLessThan(m.full.seconds)
    expect(m.core.longest.seconds).toBeLessThanOrEqual(m.fast.longest.seconds)
    expect(m.fast.longest.seconds).toBeLessThanOrEqual(m.full.longest.seconds)
    expect(m.core.unknownKept).toBe(0)
    expect(m.fast.unknownKept).toBe(0)
    expect(m.full.unknownKept).toBeGreaterThan(0)
  })

  it('⑥ 兼容排除项说明已知秒数或明确标记 unknown', () => {
    for (const e of CORE_EXCLUDES) {
      expect(e.seconds === null || (typeof e.seconds === 'number' && e.seconds > 0), e.file).toBe(true)
      expect(e.why.length).toBeGreaterThan(5)
      if (e.seconds === null) expect(e.why).toContain('fail-closed')
    }
  })

  it('路径负控：同名测试只排 curve 对应目录，另一个路径仍进 full', () => {
    const curve = 'src/curve/__tests__/same.test.ts'
    const ordinary = 'src/ordinary/__tests__/same.test.ts'
    const options = {
      allPaths: [curve, ordinary], durations: {}, curvePaths: [curve], optInPaths: [], invariantPaths: [],
    }
    expect(computeExclusionPaths('full', options)).toEqual([curve])
    expect(computeExclusionPaths('curve', options)).toEqual([ordinary])
    expect(vitestArgsFor('full', options)).toEqual(['--exclude=' + curve])
  })

  it('unknown 负控：新增无计时重测试不进 core/fast，但 full 保留', () => {
    const heavy = 'src/new/__tests__/oneThousandSeconds.test.ts'
    const options = { allPaths: [heavy], durations: {}, curvePaths: [], optInPaths: [], invariantPaths: [] }
    expect(exclusionPathsFor('core', options)).toEqual([heavy])
    expect(exclusionPathsFor('fast', options)).toEqual([heavy])
    expect(exclusionPathsFor('full', options)).toEqual([])
  })

  it('重名旧 basename 不共享计时；新 path 键各自独立', () => {
    const a = 'src/a/__tests__/same.test.ts'
    const b = 'src/b/__tests__/same.test.ts'
    expect(createDurationLookup([a, b], { 'same.test.ts': 5 })(a)).toBeUndefined()
    const secondsOf = createDurationLookup([a, b], { [a]: 9, [b]: 2 })
    expect(secondsOf(a)).toBe(9)
    expect(secondsOf(b)).toBe(2)
  })

  it('⑦ adviseFor：曲线面 ⇒ curve；危险面 ⇒ full；展示层 ⇒ fast', () => {
    expect(adviseFor(['src/mechanics/agents/remielle.ts']).ring).toBe('full')
    expect(adviseFor(['public/static/catalog.json']).ring).toBe('full')
    expect(adviseFor(['src/core/resource/helpers.ts']).ring).toBe('full')
    expect(adviseFor(['src/composables/difficultyCurve.ts']).ring).toBe('curve')
    expect(adviseFor(['src/composables/difficultyLadderBurn.ts']).ring).toBe('curve')
    expect(adviseFor(['src/mechanics/agents/sunbringer.ts']).ring).toBe('full')
    expect(adviseFor(['scripts/check-guards.mjs']).ring).toBe('full')
    expect(adviseFor(['src/views/TeamComparePage.vue']).ring).toBe('fast')
    expect(adviseFor(['docs/ARCHITECTURE.md']).ring).toBe('core')
    expect(adviseFor([]).ring).toBe('core')
    expect(adviseFor(['docs/a.md', 'src/views/x.vue', 'src/core/y.ts']).ring).toBe('full')
    expect(adviseFor(['src/mechanics/agents/remielle.ts']).hits.length).toBeGreaterThan(0)
  })

  it('⑨ 类型检查在每一环里，且用增量形态', () => {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as { scripts: Record<string, string> }
    for (const ring of ['check', 'check:fast', 'check:full', 'check:curve']) {
      expect(pkg.scripts[ring]).toContain('typecheck:inc')
      expect(pkg.scripts[ring]).not.toMatch(/npm run typecheck\s/)
    }
    expect(pkg.scripts['typecheck:inc']).toBe('vue-tsc -b')
  })
})

describe('gen-test-ring：完整报告 → 当前路径计时', () => {
  const suite = (name: string) => ({ name, startTime: 100, endTime: 1334, assertionResults: [] })

  it('规范化绝对/相对路径并生成 path entries', () => {
    const relative = 'src/scripts/__tests__/testRing.test.ts'
    const absolute = join(process.cwd(), relative)
    expect(normalizeReportTestPath(absolute)).toBe(relative)
    expect(entriesFromReport({ numTotalTestSuites: 2, testResults: [suite(relative), suite(absolute.replace('testRing', 'testSequencer'))] }))
      .toEqual({ [relative]: 1.2, 'src/scripts/__tests__/testSequencer.test.ts': 1.2 })
  })

  it('拒绝重复路径、非测试路径与不完整报告', () => {
    const file = 'src/a/__tests__/same.test.ts'
    expect(() => entriesFromReport({ numTotalTestSuites: 2, testResults: [suite(file), suite(join(process.cwd(), file))] })).toThrow(/Duplicate/)
    expect(() => entriesFromReport({ numTotalTestSuites: 1, testResults: [suite('src/a/helper.ts')] })).toThrow(/not a src/)
    expect(() => entriesFromReport({ numTotalTestSuites: 2, testResults: [suite(file)] })).toThrow(/Incomplete/)
  })

  it('① vitest4：suite 总数含 describe 块时按 numTotalTests 对账', () => {
    const file = 'src/a/__tests__/vitest4.test.ts'
    const current = { ...suite(file), assertionResults: [{ duration: 100 }, { duration: 200 }] }
    expect(entriesFromReport({ numTotalTestSuites: 3, numTotalTests: 2, testResults: [current] }))
      .toEqual({ [file]: 1.2 })
  })

  it('② vitest3：没有 numTotalTests 时保留 suite 数对账', () => {
    const file = 'src/a/__tests__/vitest3.test.ts'
    expect(entriesFromReport({ numTotalTestSuites: 1, testResults: [suite(file)] }))
      .toEqual({ [file]: 1.2 })
  })

  it('③ numTotalTests 与断言实际条数不一致时拒绝截断报告', () => {
    const file = 'src/a/__tests__/truncated.test.ts'
    const current = { ...suite(file), assertionResults: [{ duration: 100 }] }
    expect(() => entriesFromReport({ numTotalTestSuites: 2, numTotalTests: 2, testResults: [current] }))
      .toThrow(/numTotalTests=2.*received 1/)
  })

  it('④ JSON span 小于 assertion 合计时取合计，再保留 0.1s 精度', () => {
    const file = 'src/a/__tests__/assertion-time.test.ts'
    const current = { name: file, startTime: 0, endTime: 10, assertionResults: [{ duration: 8850 }] }
    expect(entriesFromReport({ numTotalTestSuites: 1, numTotalTests: 1, testResults: [current] }))
      .toEqual({ [file]: 8.9 })
  })

  it('⑤ reporter 与 JSON 严重分歧时取 reporter 并记录一次交叉校验警告', () => {
    const file = 'src/a/__tests__/wall-clock.test.ts'
    const current = { name: file, startTime: 0, endTime: 10, assertionResults: [{ duration: 10 }] }
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const result = measureTestReport(
        { numTotalTestSuites: 1, numTotalTests: 1, testResults: [current] },
        process.cwd(),
        { logText: ` ✓ ${file} (1 tests) 203710ms` },
      )
      expect(result.entries).toEqual({ [file]: 203.7 })
      expect(result.crossCheckWarnings).toBe(1)
      expect(errors).toHaveBeenCalledTimes(1)
      expect(errors.mock.calls[0][0]).toContain(file)
      expect(errors.mock.calls[0][0]).toContain('203.71')
      expect(errors.mock.calls[0][0]).toContain('0.01')
    } finally {
      errors.mockRestore()
    }
  })

  it('⑥ 不传 logText 时保持原调用方式且没有交叉校验警告', () => {
    const file = 'src/a/__tests__/backward-compatible.test.ts'
    expect(measureTestReport({ numTotalTestSuites: 1, numTotalTests: 0, testResults: [suite(file)] }))
      .toEqual({ entries: { [file]: 1.2 }, crossCheckWarnings: 0 })
  })

  it('⑦ reporter 只反映普通 worker 开销时不采用日志值', () => {
    const slow = 'src/a/__tests__/worker-startup.test.ts'
    const tiny = 'src/a/__tests__/tiny-wall-clock.test.ts'
    const suites = [
      { name: slow, startTime: 0, endTime: 1000, assertionResults: [{ duration: 1000 }] },
      { name: tiny, startTime: 0, endTime: 10, assertionResults: [{ duration: 10 }] },
    ]
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const result = measureTestReport(
        { numTotalTestSuites: 2, numTotalTests: 2, testResults: suites },
        process.cwd(),
        { logText: `✓ ${slow} (1 test) 1500ms\n× ${tiny} (1 test) 500ms` },
      )
      expect(result).toEqual({ entries: { [slow]: 1, [tiny]: 1 }, crossCheckWarnings: 0 })
      expect(errors).not.toHaveBeenCalled()
    } finally {
      errors.mockRestore()
    }
  })

  it('⑧ measuredHead 优先采用 GEN_TEST_RING_HEAD 指定的被测源码', async () => {
    const { resolveMeasuredHead } = await vi.importActual<{
      resolveMeasuredHead: (input: { envHead?: string; gitHead?: string }) => string | undefined
    }>('../../../scripts/gen-test-ring.mjs')
    expect(resolveMeasuredHead({ envHead: ' c1bdc3ca ', gitHead: '3949d53f' })).toBe('c1bdc3ca')
  })

  it('⑨ 未指定环境 HEAD 时 measuredHead 回退到 git 读数', async () => {
    const { resolveMeasuredHead } = await vi.importActual<{
      resolveMeasuredHead: (input: { envHead?: string; gitHead?: string }) => string | undefined
    }>('../../../scripts/gen-test-ring.mjs')
    expect(resolveMeasuredHead({ envHead: undefined, gitHead: '3949d53f' })).toBe('3949d53f')
    expect(resolveMeasuredHead({ envHead: '  ', gitHead: '3949d53f' })).toBe('3949d53f')
  })
})

describe('gen-test-ring：Git manifest、版本指纹与缺测 stale', () => {
  const stage = (path: string, mode = '100644') => mode + ' ' + 'a'.repeat(40) + ' 0\t' + path
  const fresh = 'src/a/__tests__/fresh.test.ts'
  const stale = 'src/a/__tests__/stale.test.ts'
  const never = 'src/a/__tests__/never.test.ts'
  const report = {
    numTotalTestSuites: 4,
    numTotalTests: 0,
    testResults: [{ name: fresh, startTime: 100, endTime: 1334, assertionResults: [] }],
  }

  it('① Git 清单只取 tracked + exclude-standard untracked，不走文件系统递归', () => {
    const calls: { command: string; args: string[]; cwd: string }[] = []
    const result = readGitTestManifest('/fixture', {
      execFile: (command, args, options) => {
        calls.push({ command, args, cwd: options.cwd })
        return [stage('src/tracked.test.ts'), 'src/untracked.test.ts', ''].join('\0')
      },
    })
    expect(calls).toHaveLength(1)
    expect(calls[0].command).toBe('git')
    expect(calls[0].cwd).toBe('/fixture')
    expect(calls[0].args).toEqual(expect.arrayContaining(['ls-files', '--cached', '--others', '--exclude-standard']))
    expect(calls[0].args.slice(-2)).toEqual(['--', 'src'])
    expect(result.paths).toEqual(['src/tracked.test.ts', 'src/untracked.test.ts'])
  })

  it('② 构造 git 输出排除 gitlink 本身、内部文件与 .zc/worktrees', () => {
    const link = 'src/vendor/suite.test.ts'
    const output = [
      stage('src/tracked.test.ts'),
      stage(link + '/inside.test.ts'),
      stage(link, '160000'),
      'src/untracked.test.ts',
      'src/.zc/worktrees/other/src/swallowed.test.ts',
      '.zc/worktrees/other/src/outside.test.ts',
      '',
    ].join('\0')
    expect(parseGitTestManifest(output)).toEqual({
      paths: ['src/tracked.test.ts', 'src/untracked.test.ts'],
      gitlinks: [link],
    })
  })

  it('③ 缺测旧读数逐路径标 stale，从未测量与旧 0 秒都显式列出', () => {
    const doc = buildTestDurationsDocument({
      report,
      manifestPaths: [never, fresh, stale, fresh],
      sourceHead: 'b'.repeat(40),
      generatorSha256: 'c'.repeat(64),
      oldDocument: {
        entries: { [fresh]: 9, [stale]: 4, [never]: 0 },
        staleEntries: {
          [stale]: { seconds: 4, reason: 'missing-from-report' as const, sourceHead: 'd'.repeat(40), versionFingerprint: 'first-stale-version' },
        },
        sourceHead: 'a'.repeat(40),
        versionFingerprint: 'old-version',
      },
      measuredAt: '2026-12-04',
    })
    expect(doc.entries).toEqual({ [fresh]: 1.2, [stale]: 4 })
    expect(doc.staleEntries).toEqual({
      [stale]: {
        seconds: 4,
        reason: 'missing-from-report',
        sourceHead: 'd'.repeat(40),
        versionFingerprint: 'first-stale-version',
      },
    })
    expect(doc.unmeasuredEntries).toEqual([never])
    expect(doc.entries[never]).toBeUndefined()
    expect(Object.values(doc.entries).every(seconds => seconds > 0)).toBe(true)
  })

  it('④ source/generator/manifest 指纹可重复，且任一输入变化都改变版本指纹', () => {
    const manifestSha256 = fingerprintManifest(['src/b.test.ts', 'src/a.test.ts'])
    expect(fingerprintManifest(['src/a.test.ts', 'src/b.test.ts', 'src/a.test.ts'])).toBe(manifestSha256)
    const input = { sourceHead: 'a'.repeat(40), generatorSha256: 'b'.repeat(64), manifestSha256 }
    const fingerprint = createVersionFingerprint(input)
    expect(fingerprint).toMatch(/^[0-9a-f]{64}$/)
    expect(createVersionFingerprint(input)).toBe(fingerprint)
    expect(createVersionFingerprint({ ...input, sourceHead: 'c'.repeat(40) })).not.toBe(fingerprint)
    expect(createVersionFingerprint({ ...input, generatorSha256: 'd'.repeat(64) })).not.toBe(fingerprint)
    expect(createVersionFingerprint({ ...input, manifestSha256: fingerprintManifest(['src/other.test.ts']) })).not.toBe(fingerprint)
  })

  it('⑤ 真实 CLI 同输入双次 dry-run 完全可重复，且绝不改写输出文件', () => {
    const fixtureRoot = mkdtempSync(join(tmpdir(), 'zzz-gen-test-ring-'))
    try {
      const output = join(fixtureRoot, 'scripts/lib/test-durations.json')
      mkdirSync(join(fixtureRoot, 'scripts/lib'), { recursive: true })
      const oldText = JSON.stringify({
        schemaVersion: 1,
        sourceHead: 'a'.repeat(40),
        versionFingerprint: 'old-version',
        entries: { [fresh]: 9, [stale]: 4 },
      }, null, 2) + '\n'
      writeFileSync(output, oldText)
      const reportPath = join(fixtureRoot, 'report.json')
      writeFileSync(reportPath, JSON.stringify(report))
      const manifestPath = join(fixtureRoot, 'git-manifest.z')
      writeFileSync(manifestPath, [stage(fresh), stage(stale), never, ''].join('\0'))
      const args = [
        join(process.cwd(), 'scripts/gen-test-ring.mjs'), reportPath, '--dry-run',
        '--root', fixtureRoot, '--manifest', manifestPath,
      ]
      const env = { ...process.env, GEN_TEST_RING_HEAD: 'b'.repeat(40) }
      const first = execFileSync(process.execPath, args, { cwd: process.cwd(), env, encoding: 'utf8' })
      const second = execFileSync(process.execPath, args, { cwd: process.cwd(), env, encoding: 'utf8' })
      expect(second).toBe(first)
      expect(readFileSync(output, 'utf8')).toBe(oldText)

      const doc = JSON.parse(first) as TestDurationsDocument
      expect(doc.entries).toEqual({ [fresh]: 1.2, [stale]: 4 })
      expect(doc.staleEntries[stale]).toMatchObject({ seconds: 4, reason: 'missing-from-report' })
      expect(doc.unmeasuredEntries).toEqual([never])
      expect(doc.sourceHead).toBe('b'.repeat(40))
      expect(doc.measuredHead).toBe(doc.sourceHead)
      expect(doc.generatorSha256).toBe(createHash('sha256')
        .update(readFileSync(join(process.cwd(), 'scripts/gen-test-ring.mjs'))).digest('hex'))
      expect(computeGeneratorSha256()).toBe(doc.generatorSha256)
      expect(doc.manifestSha256).toBe(fingerprintManifest([fresh, stale, never]))
      expect(doc.versionFingerprint).toBe(createVersionFingerprint({
        sourceHead: doc.sourceHead,
        generatorSha256: doc.generatorSha256,
        manifestSha256: doc.manifestSha256,
      }))
      expect(doc.entriesFingerprint).toMatch(/^[0-9a-f]{64}$/)
    } finally {
      rmSync(fixtureRoot, { recursive: true, force: true })
    }
  })
})

describe('四环覆盖只读报告', () => {
  const coveragePaths = ['a.test.ts', 'b.test.ts', 'c.test.ts', 'd.test.ts', 'e.test.ts', 'f.test.ts']
  const coverageMeasured = {
    core: { files: 2 }, fast: { files: 3 }, full: { files: 4 }, curve: { files: 1 }, optIn: { files: 1 },
  }
  const coverageExclusions = {
    core: ['c.test.ts', 'd.test.ts', 'e.test.ts', 'f.test.ts'],
    fast: ['d.test.ts', 'e.test.ts', 'f.test.ts'],
    full: ['e.test.ts', 'f.test.ts'],
    curve: ['a.test.ts', 'b.test.ts', 'c.test.ts', 'd.test.ts', 'f.test.ts'],
    optIn: ['a.test.ts', 'b.test.ts', 'c.test.ts', 'd.test.ts', 'e.test.ts'],
  }

  it('区分 core 覆盖率、full 总数与仅 full 才跑的文件数', () => {
    const coverage = buildRingCoverage({ allPaths: coveragePaths, measured: coverageMeasured, exclusions: coverageExclusions })
    expect(coverage).toEqual({
      total: 6, core: 2, fast: 3, full: 4, fullOnly: 1, curve: 1, optIn: 1, corePercent: 33.3,
    })
    const line = formatRingCoverage(coverage)
    expect(line).toContain('core 覆盖 2/6 个测试文件（33.3%）')
    expect(line).toContain('仅 full 才跑 1 个（full 环合计 4）')
    expect(line).toContain('仅 curve 才跑 1 个；仅 optIn 才跑 1 个')
  })

  it('只把 check:full / verify 算作本地全量，不认 verify:recording 或探针文件名', () => {
    expect(isFullVerification('npm run check:full')).toBe(true)
    expect(isFullVerification('npm run check-guards && npm run verify && npm run build')).toBe(true)
    expect(isFullVerification('npm run verify:recording')).toBe(false)
    expect(isFullVerification('node .zc/probes/verify-dot.mjs')).toBe(false)
    expect(isFullVerification('npx vitest run src/a.test.ts')).toBe(false)
  })

  it('取 journal 里最后一次真正的全量，而不是最后一次任意验证', () => {
    const full = { at: '2026-11-05T01:26:44.144Z', verifier: 'npm run check:full' }
    expect(latestFullVerification([
      { verifier: 'npm run verify' }, full, { verifier: 'npm run test:scope -- src/a.test.ts' },
    ])).toBe(full)
    expect(latestFullVerification([{ verifier: 'npm run verify:recording' }])).toBeUndefined()
  })

  it('旧日志按 at 找提交基点并计算距离；新日志优先用显式 head', () => {
    const calls: string[][] = []
    const old = fullCommitDistance({ at: '2026-11-05T01:26:44.144Z', verifier: 'npm run check:full' }, args => {
      calls.push(args)
      if (args[0] === 'rev-list' && args[1] === '-1') return 'abc123\n'
      if (args[0] === 'rev-list' && args[1] === '--count') return '42\n'
      throw new Error('unexpected git call')
    })
    expect(old).toMatchObject({ kind: 'ok', base: 'abc123', count: 42 })
    expect(calls).toEqual([
      ['rev-list', '-1', '--before=2026-11-05T01:26:44.144Z', 'HEAD'],
      ['rev-list', '--count', 'abc123..HEAD'],
    ])
    expect(formatFullCommitDistance(old)).toContain('距上次本地全量已 42 个提交')

    const current = fullCommitDistance({ head: '2075f045', verifier: 'npm run verify' }, args => (
      args[0] === 'rev-parse' ? '2075f045aaaa\n' : '7\n'
    ))
    expect(current).toMatchObject({ kind: 'ok', base: '2075f045aaaa', count: 7 })
  })

  it('无记录或基点不可读时明确不可算，不伪造 0', () => {
    expect(formatFullCommitDistance(fullCommitDistance(undefined, () => ''))).toContain('提交距离不可算')
    expect(formatFullCommitDistance(fullCommitDistance({ verifier: 'npm run verify' }, () => ''))).toContain('提交距离不可算')
    expect(fullCommitDistance({ at: '2026-01-01', verifier: 'npm run verify' }, () => '')).toMatchObject({ kind: 'unknown' })
  })
})
