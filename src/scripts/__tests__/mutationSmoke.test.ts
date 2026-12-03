import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  canCleanupWorktree, replaceOnce, runMutationSmoke, validateTargets,
  type MutationTarget,
} from '../../../scripts/mutation-smoke.mjs'

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const cleanup: string[] = []
afterEach(() => {
  for (const root of cleanup.splice(0)) rmSync(root, { recursive: true, force: true })
})
const write = (root: string, file: string, text: string) => {
  const full = join(root, file)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, text)
}
const git = (root: string, ...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'pipe' })

type Scenario = 'killed' | 'baseline-red' | 'compile-error' | 'timeout' | 'survived'
function fixture(scenario: Scenario) {
  const root = mkdtempSync(join(tmpdir(), 'mutation-smoke-fixture-'))
  const dependencies = mkdtempSync(join(tmpdir(), 'mutation-smoke-deps-'))
  cleanup.push(root, dependencies)
  write(root, 'package.json', '{"type":"module"}\n')
  write(root, 'target.mjs', 'export const value = 1\n')
  write(root, 'scenario.json', JSON.stringify({ scenario }))
  write(dependencies, 'node_modules/vitest/vitest.mjs', `
    import fs from 'node:fs'
    const { scenario } = JSON.parse(fs.readFileSync('scenario.json', 'utf8'))
    const mutated = fs.readFileSync('target.mjs', 'utf8').includes('value = 2')
    if (scenario === 'baseline-red') {
      console.error('FAIL fixture baseline')
      console.error('AssertionError: baseline is intentionally red')
      process.exitCode = 1
    } else if (!mutated || scenario === 'survived') {
      console.log('Test Files 1 passed')
    } else if (scenario === 'killed') {
      console.error('FAIL fixture mutant')
      console.error('AssertionError: expected 2 to be 1')
      process.exitCode = 1
    } else if (scenario === 'compile-error') {
      console.error('FAIL fixture mutant')
      console.error('SyntaxError: Unexpected token')
      process.exitCode = 1
    } else if (scenario === 'timeout') {
      setInterval(() => {}, 1000)
    }
  `)
  git(root, 'init', '-q')
  git(root, 'config', 'user.email', 'mutation-smoke@example.invalid')
  git(root, 'config', 'user.name', 'mutation-smoke fixture')
  git(root, 'add', 'package.json', 'target.mjs', 'scenario.json')
  git(root, 'commit', '-q', '-m', 'fixture baseline')
  const target: MutationTarget = {
    id: 'fixture-' + scenario,
    file: 'target.mjs',
    kind: 'constant-change',
    oldString: 'value = 1',
    newString: 'value = 2',
    tests: ['fixture.test.ts'],
    faultSemantics: 'fixture constant change',
  }
  return { root, dependencies, target }
}
async function runScenario(scenario: Scenario) {
  const f = fixture(scenario)
  const summary = await runMutationSmoke({
    root: f.root,
    targets: [f.target],
    nodeModules: join(f.dependencies, 'node_modules'),
    timeoutMs: scenario === 'timeout' ? 300 : 5000,
  })
  return { ...f, summary }
}

describe('mutation-smoke 自身负控', () => {
  it('唯一命中替换，零次/多次均拒绝；清理只认本进程安全临时 worktree', () => {
    expect(replaceOnce('before value = 1 after', 'value = 1', 'value = 2')).toBe('before value = 2 after')
    expect(() => replaceOnce('value = 1; value = 1', 'value = 1', 'value = 2')).toThrow(/found 2/)
    expect(() => replaceOnce('nothing', 'value = 1', 'value = 2')).toThrow(/found 0/)
    const valid = JSON.parse(readFileSync(join(ROOT, 'scripts/mutation-smoke.targets.json'), 'utf8')) as MutationTarget[]
    expect(() => validateTargets([{ ...valid[0]!, file: '../outside.mjs' }])).toThrow(/inside the worktree/)
    expect(() => validateTargets([{ ...valid[0]!, tests: ['../outside.test.ts'] }])).toThrow(/inside the worktree/)

    const root = join(tmpdir(), 'zzz-mutation-smoke-safe')
    const created = new Set([root])
    expect(canCleanupWorktree(root, join(root, 'worktree'), created)).toBe(true)
    expect(canCleanupWorktree(root, join(root, 'other'), created)).toBe(false)
    expect(canCleanupWorktree(root, join(root, 'worktree'), new Set())).toBe(false)
    expect(canCleanupWorktree(tmpdir(), join(root, 'worktree'), created)).toBe(false)
    expect(canCleanupWorktree(join(tmpdir(), 'unsafe'), join(tmpdir(), 'unsafe', 'worktree'), new Set([join(tmpdir(), 'unsafe')]))).toBe(false)
  })

  it('真实 targets 恰好六靶、五种形态齐全，每个 oldString 唯一命中', () => {
    const targets = JSON.parse(readFileSync(join(ROOT, 'scripts/mutation-smoke.targets.json'), 'utf8')) as MutationTarget[]
    expect(targets).toHaveLength(6)
    expect(validateTargets(targets, { requireAllKinds: true })).toEqual([])
    expect(new Set(targets.map(t => t.kind)).size).toBe(5)
    for (const target of targets) {
      const source = readFileSync(join(ROOT, target.file), 'utf8')
      expect(() => replaceOnce(source, target.oldString, target.newString), target.id).not.toThrow()
    }
  })

  it('只有 mutant 的真实断言失败才让总退出码为全杀成功，并清理隔离 worktree', async () => {
    const { summary } = await runScenario('killed')
    expect(summary.exitCode).toBe(0)
    expect(summary).toMatchObject({ cleanBaseline: 1, killed: 1, surviving: 0, invalid: 0, blocked: 0, unkilled: [] })
    expect(summary.byKind['constant-change']).toMatchObject({ total: 1, killed: 1 })
    expect(summary.results[0]).toMatchObject({ killReason: 'assertion', killed: true, cleanupRemoved: true })
    expect(summary.results[0].mutant?.exitCode).toBe(1)
    expect(summary.results[0].failureTail).toContain('AssertionError')
    expect(existsSync(summary.results[0].worktree)).toBe(false)
  })

  it('baseline 红是 blocked/baseline-red，不许把 mutant 红算 killed', async () => {
    const { summary } = await runScenario('baseline-red')
    expect(summary.exitCode).toBe(3)
    expect(summary).toMatchObject({ cleanBaseline: 0, killed: 0, blocked: 1 })
    expect(summary.results[0]).toMatchObject({ killReason: 'baseline-red', killed: false, mutant: null })
    expect(summary.unkilled[0]).toMatchObject({ id: 'fixture-baseline-red', reason: 'baseline-red' })
  })

  it('编译失败是 invalid/compile-error，killed=false 且总退出码不是全杀成功', async () => {
    const { summary } = await runScenario('compile-error')
    expect(summary.exitCode).toBe(3)
    expect(summary).toMatchObject({ killed: 0, invalid: 1 })
    expect(summary.results[0]).toMatchObject({ killReason: 'compile-error', killed: false })
    expect(summary.unkilled[0]).toMatchObject({ reason: 'compile-error', reproduceCommand: 'node scripts/mutation-smoke.mjs --only=fixture-compile-error' })
  })

  it('超时是 invalid/timeout，killed=false 且总退出码不是全杀成功', async () => {
    const { summary } = await runScenario('timeout')
    expect(summary.exitCode).toBe(3)
    expect(summary).toMatchObject({ killed: 0, invalid: 1 })
    expect(summary.results[0]).toMatchObject({ killReason: 'timeout', killed: false })
    expect(summary.results[0].mutant).toMatchObject({ timedOut: true })
    expect(summary.unkilled[0].reason).toBe('timeout')
  })

  it('survived 单独进入 unkilled backlog 并返回 2，附单靶复跑命令', async () => {
    const { summary } = await runScenario('survived')
    expect(summary.exitCode).toBe(2)
    expect(summary).toMatchObject({ cleanBaseline: 1, killed: 0, surviving: 1, invalid: 0, blocked: 0 })
    expect(summary.results[0]).toMatchObject({ killReason: 'survived', killed: false })
    expect(summary.unkilled).toEqual([expect.objectContaining({
      id: 'fixture-survived', file: 'target.mjs', reason: 'survived',
      reproduceCommand: 'node scripts/mutation-smoke.mjs --only=fixture-survived',
    })])
  })
})
