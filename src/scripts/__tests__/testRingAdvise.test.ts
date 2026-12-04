/**
 * curve advise 的三组可执行 diff fixture：角色覆盖 / 展示管线 / core fail-closed。
 * fixture 同时是 CLI 输入：node scripts/test-ring.mjs advise --fixture <path>。
 */
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  adviseFor, CURVE_PATHS, CURVE_HEAVY_PATHS, CURVE_LIGHT_PATHS, TEST_FILE_PATHS, exclusionPathsFor, selectCurveTests,
} from '../../../scripts/test-ring.mjs'

const fixture = (name: string) => JSON.parse(readFileSync(
  join(process.cwd(), 'src/scripts/__tests__/fixtures/curveAdvise.' + name + '.json'), 'utf8',
)) as {
  changedPaths: string[]
  expectedRing: string
  expectedCurveRing: string
  expectedFiles: [string, string][]
}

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
