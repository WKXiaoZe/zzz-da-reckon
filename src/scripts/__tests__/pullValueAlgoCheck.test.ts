/** 抽卡算法工作流：默认范围、命令证据、失败落盘与候选报告门。 */
import { afterEach, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  DEFAULT_SCOPE_TESTS,
  PROTOTYPE_TEST,
  buildJobs,
  executeJobs,
  main,
  parseArgs,
} from '../../../scripts/pull-value-algo-check.mjs'

const ROOT = resolve(__dirname, '../../..')
const SCRIPT = join(ROOT, 'scripts/pull-value-algo-check.mjs')
const tempDirs: string[] = []

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tempReport() {
  const dir = mkdtempSync(join(tmpdir(), 'pull-value-algo-check-'))
  tempDirs.push(dir)
  return join(dir, 'report.md')
}

describe('pull-value-algo-check 参数与默认范围', () => {
  it('prototype 固定 node --test，--tests 不会被静默忽略', () => {
    const options = parseArgs(['prototype', '--report', 'a.md', '--next', '下一步'])
    expect(options).toMatchObject({ mode: 'prototype', report: 'a.md', next: '下一步' })
    const jobs = buildJobs(options)
    expect(jobs).toHaveLength(1)
    expect(jobs[0].args).toEqual(['--test', PROTOTYPE_TEST])
    expect(jobs[0].displayCommand).toBe('node --test prototypes/pull-value-dp.test.mjs')
    expect(() => parseArgs(['prototype', '--tests', 'src/a.test.ts'])).toThrow('只用于 scope/all')
  })

  it('默认 scope 只含现存生产纯逻辑，不包含尚不存在的 DP 测试', () => {
    expect(DEFAULT_SCOPE_TESTS).toEqual([
      'src/composables/__tests__/pullPlanner.test.ts',
      'src/composables/__tests__/pullPlannerLns.test.ts',
      'src/core/__tests__/deadlyAssaultScore.test.ts',
    ])
    for (const file of DEFAULT_SCOPE_TESTS) expect(existsSync(join(ROOT, file)), file).toBe(true)
    expect(DEFAULT_SCOPE_TESTS.some(file => /dp/i.test(file))).toBe(false)
    const options = parseArgs(['scope'])
    expect(buildJobs(options)[0].displayCommand).toBe(
      'npm run test:scope -- ' + DEFAULT_SCOPE_TESTS.join(' '),
    )
  })

  it('--tests 替换默认清单、保序去重；all 逐项跑原型与 scope', () => {
    const options = parseArgs([
      'all', '--tests',
      'src/scripts/__tests__/pullValueAlgoCheck.test.ts',
      'src/composables/__tests__/pullPlanner.test.ts',
      'src/scripts/__tests__/pullValueAlgoCheck.test.ts',
      '--next', '扩展生产 DP',
    ])
    expect(options.tests).toEqual([
      'src/scripts/__tests__/pullValueAlgoCheck.test.ts',
      'src/composables/__tests__/pullPlanner.test.ts',
    ])
    expect(options.customTests).toBe(true)
    expect(buildJobs(options).map(job => job.id)).toEqual(['prototype', 'scope'])
    expect(buildJobs(options)[1].args.slice(3)).toEqual(options.tests)
  })
})

describe('pull-value-algo-check 证据生命周期', () => {
  it('每条命令记录退出码、耗时、输出尾部和 HEAD 前后，失败不中断后续项', async () => {
    const options = parseArgs(['all', '--tests', 'src/a.test.ts'])
    const jobs = buildJobs(options)
    const heads = ['head-a', 'head-a', 'head-b', 'head-c']
    let tick = 0
    const seen: string[] = []
    const results = await executeJobs(jobs, {
      readHead: () => heads.shift()!,
      now: () => (tick += 12.5),
      runCommand: async job => {
        seen.push(job.id)
        if (job.id === 'prototype') return { exitCode: 7, signal: null, output: 'prototype failed\n' + 'x'.repeat(20) }
        return { exitCode: 0, signal: null, output: 'scope passed' }
      },
    })
    expect(seen).toEqual(['prototype', 'scope'])
    expect(results[0]).toMatchObject({
      id: 'prototype', exitCode: 7, durationMs: 12.5, headBefore: 'head-a', headAfter: 'head-a',
    })
    expect(results[1]).toMatchObject({
      id: 'scope', exitCode: 0, durationMs: 12.5, headBefore: 'head-b', headAfter: 'head-c',
    })
    expect(results[0].outputTail).toContain('prototype failed')
    expect(results[1].outputTail).toBe('scope passed')
  })

  it('失败仍生成 blocked 报告并返回非零，报告含截断尾部与候选停止门', async () => {
    const report = tempReport()
    const output = Array.from({ length: 80 }, (_, index) => `[line ${index + 1}]`).join('\n')
    const code = await main([
      'scope', '--tests', 'src/a.test.ts', '--report', report, '--next', '修失败后重跑',
    ], {
      readHead: () => 'deadbeef',
      now: (() => { let n = 0; return () => (n += 25) })(),
      runCommand: async () => ({ exitCode: 2, signal: null, output }),
    })
    expect(code).toBe(1)
    const text = readFileSync(report, 'utf8')
    expect(text.startsWith('STATUS: blocked\n<!-- zc-report')).toBe(true)
    expect(text).toContain('"status": "promotion_blocked"')
    expect(text).toContain('- 命令：`npm run test:scope -- src/a.test.ts`')
    expect(text).toContain('- 退出码：`2`')
    expect(text).toContain('- 耗时（ms）：`25`')
    expect(text).toContain('- HEAD before：`deadbeef`')
    expect(text).toContain('- HEAD after：`deadbeef`')
    expect(text).toContain('[line 21]')
    expect(text).toContain('[line 80]')
    expect(text).not.toContain('[line 20]')
    expect(text).toContain('修失败后重跑')
  })

  it('成功报告是 candidate_ready，且源码带候选标记', async () => {
    const report = tempReport()
    const code = await main(['prototype', '--report', report, '--next', '接入生产 DP'], {
      readHead: () => 'cafebabe',
      runCommand: async () => ({ exitCode: 0, signal: null, output: '# pass 7\n# fail 0' }),
    })
    expect(code).toBe(0)
    const text = readFileSync(report, 'utf8')
    expect(text.startsWith('STATUS: done')).toBe(true)
    expect(text).toContain('"status": "candidate_ready"')
    expect(text).toContain('"files": [\n    "scripts/pull-value-algo-check.mjs"\n  ]')
    expect(text).toContain('# pass 7')
    expect(readFileSync(SCRIPT, 'utf8')).toContain('// @zc-candidate pull-value-algo-workflow')
  })

  it('参数错误也在指定路径留下报告', async () => {
    const report = tempReport()
    const code = await main(['prototype', '--tests', 'src/a.test.ts', '--report', report])
    expect(code).toBe(2)
    const text = readFileSync(report, 'utf8')
    expect(text.startsWith('STATUS: blocked')).toBe(true)
    expect(text).toContain('参数/启动失败，未执行命令')
    expect(text).toContain('--tests 只用于 scope/all')
  })

  it('真实 CLI：不存在的自定义测试仍落报告且进程非零', () => {
    const report = tempReport()
    const result = spawnSync(process.execPath, [
      SCRIPT,
      'scope',
      '--tests', 'src/scripts/__tests__/pullValueAlgoCheck.absent.test.ts',
      '--report', report,
      '--next', '确认路径后重跑',
    ], { cwd: ROOT, encoding: 'utf8', timeout: 20000 })
    expect(result.error).toBeUndefined()
    expect(result.status, result.stderr).toBe(1)
    const text = readFileSync(report, 'utf8')
    expect(text.startsWith('STATUS: blocked')).toBe(true)
    expect(text).toContain('测试文件不存在')
    expect(text).toContain('- 退出码：`2`')
    expect(text).toContain('确认路径后重跑')
  })
})

describe('工作流协议', () => {
  it('文档钉住三件套、对拍判据、防回归和否决记录位置', () => {
    const text = readFileSync(join(ROOT, 'docs/PULL_VALUE_ALGO_WORKFLOW.md'), 'utf8')
    expect(text).toContain('每轮三件套')
    expect(text).toContain('docs/ENGINE_PIPELINE_GUIDE.md')
    expect(text).toContain('DP.score == 穷举.score')
    expect(text).toContain('--tests')
    expect(text).toContain('尚未存在')
  })
})
