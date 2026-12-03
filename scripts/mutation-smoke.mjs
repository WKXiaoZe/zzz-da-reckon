#!/usr/bin/env node
/**
 * 轻量变异负控：在 HEAD 的隔离 worktree 里证明既有测试能杀死真实故障。
 * 主工作区只读；每靶先跑 clean baseline，再应用唯一 oldString → newString。
 * 退出码：0 = 全杀；2 = 有 survived；3 = baseline/编译/超时/基础设施失败或首批形态不全。
 */
import { spawn } from 'node:child_process'
import { access, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const MUTATION_KINDS = Object.freeze([
  'boundary-flip', 'constant-change', 'predicate-negation', 'early-return', 'side-effect-deletion',
])
export const KILL_REASONS = Object.freeze([
  'assertion', 'compile-error', 'timeout', 'baseline-red', 'survived', 'infrastructure-error',
])
const REPO_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const TEMP_PREFIX = 'zzz-mutation-smoke-'
const ANSI_RE = new RegExp(String.fromCharCode(27) + '\\[[0-?]*[ -/]*[@-~]', 'g')
const COMPILE_RE = /Cannot find module|ERR_MODULE_NOT_FOUND|Failed to resolve import|Failed to parse|Transform failed|SyntaxError|Unexpected token|Unknown file extension|Build failed/i
const ASSERTION_RE = /AssertionError|Expected[\s\S]*Received|expected[\s\S]*(?:to be|to equal|to contain|to have length|to throw|to match)/i

/** 精确替换唯一锚点；0 次或多次都响亮失败。 */
export function replaceOnce(text, oldString, newString) {
  if (!oldString) throw new Error('oldString must not be empty')
  let count = 0
  let at = -1
  let from = 0
  while (true) {
    const hit = text.indexOf(oldString, from)
    if (hit < 0) break
    count++
    at = hit
    from = hit + oldString.length
  }
  if (count !== 1) throw new Error('oldString must occur exactly once; found ' + count)
  return text.slice(0, at) + newString + text.slice(at + oldString.length)
}

export function outputTail(text, maxLines = 24) {
  const clean = String(text ?? '').replace(ANSI_RE, '').trim()
  return clean.split('\n').slice(-maxLines).join('\n')
}

/** 只有真实断言失败算 killed；编译/超时/其他非零都保留为未杀死。 */
export function classifyMutantRun(run) {
  if (run.timedOut) return { status: 'invalid', killed: false, killReason: 'timeout' }
  if (run.exitCode === 0) return { status: 'surviving', killed: false, killReason: 'survived' }
  const output = String(run.output ?? '').replace(ANSI_RE, '')
  if (COMPILE_RE.test(output)) return { status: 'invalid', killed: false, killReason: 'compile-error' }
  if (ASSERTION_RE.test(output)) return { status: 'killed', killed: true, killReason: 'assertion' }
  return { status: 'invalid', killed: false, killReason: 'infrastructure-error' }
}

/** 删除只允许发生在 os.tmpdir() 下、由本进程创建且带固定前缀的 worktree。 */
export function canCleanupWorktree(tempRoot, worktree, createdRoots, tempBase = tmpdir()) {
  const base = path.resolve(tempBase)
  const root = path.resolve(tempRoot)
  const tree = path.resolve(worktree)
  return createdRoots.has(root)
    && root !== base
    && root.startsWith(base + path.sep)
    && path.basename(root).startsWith(TEMP_PREFIX)
    && tree === path.join(root, 'worktree')
}

export function validateTargets(targets, { requireAllKinds = false } = {}) {
  if (!Array.isArray(targets) || targets.length === 0) throw new Error('targets must be a non-empty array')
  const ids = new Set()
  for (const target of targets) {
    for (const field of ['id', 'file', 'kind', 'oldString', 'newString', 'faultSemantics']) {
      if (typeof target[field] !== 'string' || !target[field]) throw new Error('target missing string field: ' + field)
    }
    if (ids.has(target.id)) throw new Error('duplicate target id: ' + target.id)
    ids.add(target.id)
    if (!MUTATION_KINDS.includes(target.kind)) throw new Error('unknown mutation kind: ' + target.kind)
    const repoRelative = value => !path.isAbsolute(value) && value !== '..' && !value.startsWith('../') && !value.includes('/../')
    if (!repoRelative(target.file)) throw new Error('target file must stay inside the worktree: ' + target.file)
    if (!Array.isArray(target.tests) || target.tests.length === 0 || target.tests.some(t => typeof t !== 'string' || !t.endsWith('.test.ts'))) {
      throw new Error('target tests must be non-empty *.test.ts paths: ' + target.id)
    }
    if (target.tests.some(file => !repoRelative(file))) throw new Error('test paths must stay inside the worktree: ' + target.id)
    if (target.oldString === target.newString) throw new Error('mutation must change the target: ' + target.id)
  }
  const missingKinds = MUTATION_KINDS.filter(kind => !targets.some(target => target.kind === kind))
  if (requireAllKinds && missingKinds.length) throw new Error('missing mutation kinds: ' + missingKinds.join(', '))
  return missingKinds
}

function runProcess(command, args, { cwd, timeoutMs = 30_000 }) {
  return new Promise(resolve => {
    const started = Date.now()
    let output = ''
    let timedOut = false
    let settled = false
    const child = spawn(command, args, { cwd, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] })
    const collect = chunk => {
      output += chunk.toString()
      if (output.length > 1_000_000) output = output.slice(-1_000_000)
    }
    child.stdout.on('data', collect)
    child.stderr.on('data', collect)
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, timeoutMs)
    const finish = value => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ ...value, timedOut, durationMs: Date.now() - started, output, outputTail: outputTail(output) })
    }
    child.on('error', error => finish({ exitCode: null, signal: null, spawnError: error.message }))
    child.on('close', (exitCode, signal) => finish({ exitCode, signal }))
  })
}

async function exists(file) {
  try { await access(file); return true } catch { return false }
}

function baseResult(target, head, tempRoot, worktree) {
  return {
    id: target.id,
    file: target.file,
    kind: target.kind,
    faultSemantics: target.faultSemantics,
    mutation: { oldString: target.oldString, newString: target.newString },
    tests: target.tests,
    head,
    status: 'invalid',
    killed: false,
    killReason: 'infrastructure-error',
    baseline: { status: 'NOT_RUN', exitCode: null, durationMs: 0, outputTail: '' },
    mutant: null,
    failureTail: '',
    durationMs: 0,
    worktree,
    tempRoot,
    cleanupRemoved: false,
    cleanupError: null,
    reproduceCommand: 'node scripts/mutation-smoke.mjs --only=' + target.id,
  }
}

/** 单个真实靶的完整 baseline → mutant → finally 清理流程。 */
export async function runMutationTarget(target, {
  root = REPO_ROOT, head, nodeModules = path.join(root, 'node_modules'), timeoutMs = 60_000, createdRoots = new Set(),
} = {}) {
  const started = Date.now()
  const tempRoot = await mkdtemp(path.join(tmpdir(), TEMP_PREFIX))
  createdRoots.add(tempRoot)
  const worktree = path.join(tempRoot, 'worktree')
  const result = baseResult(target, head, tempRoot, worktree)
  try {
    const add = await runProcess('git', ['worktree', 'add', '--detach', worktree, head], { cwd: root })
    if (add.exitCode !== 0 || add.timedOut) throw new Error('git worktree add failed: ' + add.outputTail)
    if (!await exists(nodeModules)) throw new Error('node_modules not found: ' + nodeModules)
    await symlink(nodeModules, path.join(worktree, 'node_modules'), 'dir')
    if (!await exists(path.join(worktree, 'node_modules/vitest/vitest.mjs'))) throw new Error('vitest entry not found through node_modules symlink')
    const sourcePath = path.join(worktree, target.file)
    const source = await readFile(sourcePath, 'utf8')
    const mutated = replaceOnce(source, target.oldString, target.newString)

    const vitestArgs = ['node_modules/vitest/vitest.mjs', 'run', ...target.tests, '--maxWorkers=1']
    const baseline = await runProcess(process.execPath, vitestArgs, { cwd: worktree, timeoutMs })
    result.baseline = {
      status: baseline.exitCode === 0 && !baseline.timedOut ? 'PASS' : 'FAIL',
      exitCode: baseline.exitCode,
      signal: baseline.signal,
      timedOut: baseline.timedOut,
      durationMs: baseline.durationMs,
      outputTail: baseline.outputTail,
    }
    if (result.baseline.status !== 'PASS') {
      result.status = 'blocked'
      result.killReason = baseline.timedOut ? 'timeout' : 'baseline-red'
      result.failureTail = baseline.outputTail
      return result
    }

    await writeFile(sourcePath, mutated, 'utf8')
    const mutant = await runProcess(process.execPath, vitestArgs, { cwd: worktree, timeoutMs })
    result.mutant = {
      exitCode: mutant.exitCode,
      signal: mutant.signal,
      timedOut: mutant.timedOut,
      durationMs: mutant.durationMs,
      outputTail: mutant.outputTail,
    }
    Object.assign(result, classifyMutantRun(mutant))
    result.failureTail = mutant.outputTail
    return result
  } catch (error) {
    result.status = 'invalid'
    result.killed = false
    result.killReason = 'infrastructure-error'
    result.failureTail = String(error?.stack ?? error)
    return result
  } finally {
    result.durationMs = Date.now() - started
    if (canCleanupWorktree(tempRoot, worktree, createdRoots)) {
      try {
        if (await exists(worktree)) {
          const remove = await runProcess('git', ['worktree', 'remove', '--force', worktree], { cwd: root })
          if (remove.exitCode !== 0) throw new Error('git worktree remove failed: ' + remove.outputTail)
        }
        await rm(tempRoot, { recursive: true, force: true })
        result.cleanupRemoved = true
      } catch (error) {
        result.cleanupError = String(error?.message ?? error)
        if (result.status === 'killed' || result.status === 'surviving') {
          result.status = 'invalid'
          result.killed = false
          result.killReason = 'infrastructure-error'
        }
      }
    } else {
      result.cleanupError = 'refused unsafe worktree cleanup'
      result.status = 'invalid'
      result.killed = false
      result.killReason = 'infrastructure-error'
    }
    createdRoots.delete(tempRoot)
  }
}

function emptyKindCounts() {
  return Object.fromEntries(MUTATION_KINDS.map(kind => [kind, { total: 0, killed: 0, surviving: 0, invalid: 0, blocked: 0 }]))
}

export function summarizeResults(results, { requireAllKinds = false } = {}) {
  const byKind = emptyKindCounts()
  for (const result of results) {
    const bucket = byKind[result.kind] ?? (byKind[result.kind] = { total: 0, killed: 0, surviving: 0, invalid: 0, blocked: 0 })
    bucket.total++
    if (result.status === 'killed') bucket.killed++
    else bucket[result.status] = (bucket[result.status] ?? 0) + 1
  }
  const unkilled = results.filter(result => !result.killed).map(result => ({
    id: result.id,
    file: result.file,
    kind: result.kind,
    mutation: result.mutation,
    reason: result.killReason,
    reproduceCommand: result.reproduceCommand,
  }))
  const killed = results.filter(result => result.killed).length
  const surviving = results.filter(result => result.status === 'surviving').length
  const invalid = results.filter(result => result.status === 'invalid').length
  const blocked = results.filter(result => result.status === 'blocked').length
  const missingKinds = MUTATION_KINDS.filter(kind => !results.some(result => result.kind === kind))
  const infrastructureFailed = invalid > 0 || blocked > 0 || (requireAllKinds && missingKinds.length > 0)
  return {
    total: results.length,
    cleanBaseline: results.filter(result => result.baseline?.status === 'PASS').length,
    killed,
    surviving,
    invalid,
    blocked,
    byKind,
    missingKinds,
    unkilled,
    exitCode: infrastructureFailed ? 3 : surviving > 0 ? 2 : 0,
  }
}

export async function runMutationSmoke({
  root = REPO_ROOT, targets, only, nodeModules, timeoutMs = 60_000, requireAllKinds = false, createdRoots = new Set(),
} = {}) {
  validateTargets(targets, { requireAllKinds })
  const selected = only ? targets.filter(target => target.id === only) : targets
  if (selected.length === 0) throw new Error('unknown --only target: ' + only)
  const headRun = await runProcess('git', ['rev-parse', 'HEAD'], { cwd: root })
  if (headRun.exitCode !== 0) throw new Error('git rev-parse HEAD failed: ' + headRun.outputTail)
  const head = headRun.output.trim()
  const results = []
  for (const target of selected) {
    results.push(await runMutationTarget(target, { root, head, nodeModules, timeoutMs, createdRoots }))
  }
  return { head, results, ...summarizeResults(results, { requireAllKinds }) }
}

async function main() {
  const onlyArg = process.argv.slice(2).find(arg => arg.startsWith('--only='))
  const unknown = process.argv.slice(2).filter(arg => arg !== onlyArg)
  if (unknown.length) throw new Error('unknown arguments: ' + unknown.join(' '))
  const only = onlyArg?.slice('--only='.length) || undefined
  const targets = JSON.parse(await readFile(path.join(REPO_ROOT, 'scripts/mutation-smoke.targets.json'), 'utf8'))
  const summary = await runMutationSmoke({ targets, only, requireAllKinds: !only })
  for (const result of summary.results) {
    console.log('[' + result.status + '] ' + result.id + ' kind=' + result.kind
      + ' baseline=' + result.baseline.status + ' mutantExit=' + String(result.mutant?.exitCode)
      + ' killReason=' + result.killReason + ' durationMs=' + result.durationMs)
    console.log('MUTATION_SMOKE_RESULT ' + JSON.stringify(result))
  }
  const { results, ...machineSummary } = summary
  console.log('MUTATION_SMOKE_SUMMARY ' + JSON.stringify(machineSummary))
  process.exitCode = summary.exitCode
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => {
    console.error('MUTATION_SMOKE_INFRASTRUCTURE_ERROR ' + String(error?.stack ?? error))
    process.exitCode = 3
  })
}
