/**
 * curve advise 的三组可执行 diff fixture：角色覆盖 / 展示管线 / core fail-closed。
 * fixture 同时是 CLI 输入：node scripts/test-ring.mjs advise --fixture <path>。
 */
import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  adviseFor, CURVE_PATHS, CURVE_HEAVY_PATHS, CURVE_LIGHT_PATHS, OPT_IN_PATHS, TEST_FILE_PATHS, exclusionPathsFor, selectCurveTests,
} from '../../../scripts/test-ring.mjs'

const fixture = (name: string) => JSON.parse(readFileSync(
  join(process.cwd(), 'src/scripts/__tests__/fixtures/curveAdvise.' + name + '.json'), 'utf8',
)) as {
  changedPaths: string[]
  expectedRing: string
  expectedCurveRing: string
  expectedFiles: [string, string][]
}

const adviseCli = (...args: string[]) => execFileSync(process.execPath, ['scripts/test-ring.mjs', 'advise', ...args], { encoding: 'utf8' })
const adviseFixture = (name: string) => adviseCli('--fixture', 'src/scripts/__tests__/fixtures/curveAdvise.' + name + '.json')
const commandLines = (output: string) => output.split('\n').filter(line => line.includes('npm run test:scope'))

const chartSource = 'src/composables/difficultyCurveChart.ts'
const chartTest = 'src/composables/__tests__/difficultyCurveChart.test.ts'
const noDailyScope = '日常范围：清单未匹配普通 scope；不代表已通过，可另行明确指定相关普通测试。'

describe('advise CLI：日常命令与授权后命令分离', () => {
  it('仅重档时仍展示全库 PROBE 和精确覆盖，但没有日常命令', () => {
    const output = adviseFixture('agent')
    expect(output).toContain('heavy 4 / light 0 / scope 0')
    expect(output).toContain(noDailyScope)
    expect(commandLines(output)).toEqual([
      '明确授权后：PROBE_DIFF_FULL=1 npm run test:scope -- ' + fixture('agent').expectedFiles.map(([path]) => path).join(' '),
    ])
  })

  it('纯 scope 源路径只打印日常文件命令，--paths 只把传入路径作为变更输入', () => {
    const output = adviseCli('--paths', chartSource)
    expect(output).toContain('建议环：fast（改了 1 个文件）')
    expect(commandLines(output)).toEqual(['日常触达：npm run test:scope -- ' + chartTest])
  })

  it('展示 fixture 的 light 与 heavy 均等待授权；加入普通源路径才有日常命令', () => {
    const f = fixture('presentation')
    const restricted = '明确授权后：npm run test:scope -- ' + f.expectedFiles.map(([path]) => path).join(' ')
    const presentation = adviseFixture('presentation')
    expect(presentation).toContain('heavy 2 / light 1 / scope 0')
    expect(presentation).toContain(noDailyScope)
    expect(commandLines(presentation)).toEqual([restricted])
    expect(commandLines(adviseCli('--paths', ...f.changedPaths, chartSource))).toEqual([
      '日常触达：npm run test:scope -- ' + chartTest,
      restricted,
    ])
  })

  it('核心 fixture 保留全 curve，混入普通 scope 时 PROBE 不进入日常命令', () => {
    const f = fixture('core')
    const restricted = '明确授权后：PROBE_DIFF_FULL=1 npm run test:scope -- ' + f.expectedFiles.map(([path]) => path).join(' ')
    expect(commandLines(adviseFixture('core'))).toEqual([restricted])
    expect(commandLines(adviseCli('--paths', ...f.changedPaths, chartSource))).toEqual([
      '日常触达：npm run test:scope -- ' + chartTest,
      restricted,
    ])
  })

  it('无 manifest 匹配时不冒充已通过，也不提示运行直接指定的 optIn 文件', () => {
    const output = adviseCli('--paths', 'scripts/test-ring.mjs', ...OPT_IN_PATHS)
    expect(output).toContain(noDailyScope)
    expect(commandLines(output)).toEqual([])
  })
})

describe('curve advise：diff fixture → 精确文件与档级', () => {
  for (const name of ['agent', 'presentation', 'core']) {
    it(name + ' fixture 精确选中预期文件', () => {
      const f = fixture(name)
      const advised = adviseFor(f.changedPaths)
      expect(advised.ring).toBe(f.expectedRing)
      expect(advised.curve.ring).toBe(f.expectedCurveRing)
      expect(advised.curve.files.map(file => [file.path, file.tier])).toEqual(f.expectedFiles)
      expect(advised.curve.command).toContain('npm run test:scope --')
    })
  }

  it('agent 分片复用预设排序取模，fullLibrary 显式带 PROBE 且归 heavy', () => {
    const selected = selectCurveTests(['src/mechanics/agents/sunbringer.ts'])
    expect(selected.files.filter(file => file.path.includes('BurnShard')).map(file => file.path)).toEqual([
      'src/composables/__tests__/difficultyLadderBurnShard2.test.ts',
      'src/composables/__tests__/difficultyLadderBurnShard3.test.ts',
      'src/composables/__tests__/difficultyLadderBurnShard0.test.ts',
    ])
    const full = selected.files.find(file => file.path.endsWith('difficultyCurveFullLibrary.test.ts'))
    expect(full).toMatchObject({ tier: 'heavy', env: { PROBE_DIFF_FULL: '1' } })
    expect(selected.command).toMatch(/^PROBE_DIFF_FULL=1 /)
  })

  it('纯图表模型只选独立 scope，不重跑计算搜索', () => {
    const advised = adviseFor(['src/composables/difficultyCurveChart.ts'])
    expect(advised.ring).toBe('fast')
    expect(advised.curve.ring).toBe('scope')
    expect(advised.curve.files.map(file => file.path)).toEqual([
      'src/composables/__tests__/difficultyCurveChart.test.ts',
    ])
  })

  it('共享曲线 fixture 与燃烧 harness 也有精确依赖，不退回 core 假绿', () => {
    expect(selectCurveTests(['src/composables/__tests__/difficultyCurveFixture.ts']).files.map(file => file.path)).toEqual([
      'src/composables/__tests__/difficultyCurve.test.ts',
      'src/composables/__tests__/difficultyCurveAltAxes.test.ts',
      'src/composables/__tests__/difficultyCurveEnvironment.test.ts',
      'src/composables/__tests__/difficultyCurveLimitPoint.test.ts',
      'src/composables/__tests__/difficultyCurveScenes.test.ts',
    ])
    expect(selectCurveTests(['src/test/ladderBurnShard.ts']).files.map(file => file.path)).toEqual([
      'src/composables/__tests__/difficultyLadderBurnShard2.test.ts',
      'src/composables/__tests__/difficultyLadderBurnShard3.test.ts',
      'src/composables/__tests__/difficultyLadderBurnShard0.test.ts',
      'src/composables/__tests__/difficultyLadderBurnShard1.test.ts',
    ])
  })

  it('core 与不可识别 agent 都 fail-closed；判据 32 的集合并集不缩', () => {
    const core = selectCurveTests(['src/core/continuousStun.ts'])
    expect(core.allCurve).toBe(true)
    expect(core.files.filter(file => file.tier !== 'scope').map(file => file.path)).toEqual(CURVE_PATHS)
    expect(selectCurveTests(['src/mechanics/agents/__missing__.ts']).allCurve).toBe(true)
    const included = (ring: string) => {
      const excluded = new Set(exclusionPathsFor(ring))
      return new Set(TEST_FILE_PATHS.filter(path => !excluded.has(path)))
    }
    expect(new Set([...included('full'), ...included('curve'), ...included('optIn')])).toEqual(
      new Set(TEST_FILE_PATHS),
    )
    expect(CURVE_HEAVY_PATHS.filter(path => CURVE_LIGHT_PATHS.includes(path))).toEqual([])
  })

  it('manifest 引用的测试全部存在，fullLibrary 强制 heavy 不伪造 light 读数', () => {
    const manifest = JSON.parse(readFileSync(join(process.cwd(), 'scripts/lib/curve-test-manifest.json'), 'utf8')) as {
      tests: { path: string; curve: boolean }[]
      rules: { tests: string[] }[]
    }
    for (const entry of manifest.tests) expect(existsSync(entry.path), entry.path).toBe(true)
    const known = new Set(manifest.tests.map(entry => entry.path))
    expect(known.size).toBe(manifest.tests.length)
    for (const rule of manifest.rules) {
      for (const path of rule.tests) if (path !== '*curve') expect(known.has(path), path).toBe(true)
    }
    expect(CURVE_HEAVY_PATHS).toContain('src/composables/__tests__/difficultyCurveFullLibrary.test.ts')
  })
})
