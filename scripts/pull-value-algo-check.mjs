#!/usr/bin/env node
// @zc-candidate pull-value-algo-workflow
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const PROTOTYPE_TEST = 'prototypes/pull-value-dp.test.mjs'
export const DEFAULT_SCOPE_TESTS = Object.freeze([
  'src/composables/__tests__/pullPlanner.test.ts',
  'src/composables/__tests__/pullPlannerLns.test.ts',
  'src/core/__tests__/deadlyAssaultScore.test.ts',
])
export const DEFAULT_REPORT = '.claude/reports/pull-value-algo-latest.md'
export const OUTPUT_TAIL_LINES = 60
export const OUTPUT_TAIL_CHARS = 12000

const NPM = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const USAGE = '用法: node scripts/pull-value-algo-check.mjs <prototype|scope|all> [--tests <file…>] [--report <path>] [--next <text>]'

function shellQuote(value) {
  const text = String(value)
  if (/^[A-Za-z0-9_@%+=:,./-]+$/.test(text)) return text
  return "'" + text.replaceAll("'", "'\"'\"'") + "'"
}

export function formatCommand(command, args) {
  return [command, ...args].map(shellQuote).join(' ')
}

export function parseArgs(args) {
  const mode = args[0]
  if (!['prototype', 'scope', 'all'].includes(mode)) throw new Error(USAGE)
  let report = DEFAULT_REPORT
  let next = ''
  let tests = []
  let customTests = false
  for (let i = 1; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--report' || arg === '--next') {
      const value = args[++i]
      if (!value || value.startsWith('--')) throw new Error(arg + ' 需要一个值')
      if (arg === '--report') report = value
      else next = value
      continue
    }
    if (arg === '--tests') {
      customTests = true
      let count = 0
      while (i + 1 < args.length && !args[i + 1].startsWith('--')) {
        tests.push(args[++i])
        count += 1
      }
      if (count === 0) throw new Error('--tests 至少需要一个触达测试文件')
      continue
    }
    throw new Error('未知参数: ' + arg + '\n' + USAGE)
  }
  if (customTests && mode === 'prototype') throw new Error('--tests 只用于 scope/all，prototype 固定运行 Node 原型')
  tests = [...new Set(tests)]
  return {
    mode,
    report,
    next,
    tests: customTests ? tests : [...DEFAULT_SCOPE_TESTS],
    customTests,
  }
}

export function buildJobs(options) {
  const jobs = []
  if (options.mode === 'prototype' || options.mode === 'all') {
    jobs.push({
      id: 'prototype',
      command: process.execPath,
      displayExecutable: 'node',
      args: ['--test', PROTOTYPE_TEST],
    })
  }
  if (options.mode === 'scope' || options.mode === 'all') {
    jobs.push({
      id: 'scope',
      command: NPM,
      displayExecutable: 'npm',
      args: ['run', 'test:scope', '--', ...options.tests],
    })
  }
  return jobs.map(job => ({ ...job, displayCommand: formatCommand(job.displayExecutable, job.args) }))
}

export function outputTail(output) {
  const clean = String(output ?? '')
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
    .replaceAll('\r\n', '\n')
    .replaceAll('\r', '\n')
  if (!clean) return '(无输出)'
  let tail = clean.split('\n').slice(-OUTPUT_TAIL_LINES).join('\n')
  if (tail.length > OUTPUT_TAIL_CHARS) tail = '…\n' + tail.slice(-OUTPUT_TAIL_CHARS)
  return tail
}

export function readHead(cwd = ROOT) {
  const result = spawnSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' })
  if (result.error || result.status !== 0) return 'unavailable'
  return result.stdout.trim() || 'unavailable'
}

export function runCommand(job, cwd = ROOT) {
  return new Promise(resolveResult => {
    let output = ''
    let settled = false
    const child = spawn(job.command, job.args, {
      cwd,
      env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
      shell: false,
    })
    const append = chunk => { output += chunk.toString() }
    child.stdout.on('data', append)
    child.stderr.on('data', append)
    const finish = result => {
      if (settled) return
      settled = true
      resolveResult({ ...result, output })
    }
    child.on('error', error => {
      output += '\n[spawn error] ' + error.message + '\n'
      finish({ exitCode: 1, signal: null })
    })
    child.on('close', (code, signal) => finish({ exitCode: code ?? 1, signal }))
  })
}

export async function executeJobs(jobs, dependencies = {}) {
  const cwd = dependencies.cwd ?? ROOT
  const runner = dependencies.runCommand ?? runCommand
  const head = dependencies.readHead ?? readHead
  const now = dependencies.now ?? (() => performance.now())
  const results = []
  for (const job of jobs) {
    const headBefore = head(cwd)
    const started = now()
    let outcome
    try {
      outcome = await runner(job, cwd)
    } catch (error) {
      outcome = { exitCode: 1, signal: null, output: '[runner error] ' + (error instanceof Error ? error.stack : String(error)) }
    }
    const durationMs = Math.round(Math.max(0, now() - started) * 10) / 10
    const headAfter = head(cwd)
    results.push({
      ...job,
      exitCode: outcome.exitCode,
      signal: outcome.signal ?? null,
      durationMs,
      headBefore,
      headAfter,
      outputTail: outputTail(outcome.output),
    })
  }
  return results
}

function reportRelativePath(reportPath) {
  const rel = relative(ROOT, reportPath).replaceAll('\\', '/')
  if (!rel || rel === '..' || rel.startsWith('../') || isAbsolute(rel)) return null
  return rel
}

function resultLabel(result) {
  if (!result) return '未运行'
  return result.exitCode === 0 ? 'PASS' : 'FAIL'
}

function resultFor(results, id) {
  return results.find(result => result.id === id)
}

function markdownCode(value) {
  return '`' + String(value).replaceAll('`', '\`') + '`'
}

export function renderReport({ args, options, results, reportPath, startedAt, finishedAt, startupError = null }) {
  const failed = Boolean(startupError) || results.length === 0 || results.some(result => result.exitCode !== 0)
  const status = failed ? 'blocked' : 'done'
  const relativeReport = reportRelativePath(reportPath)
  const stopGates = []
  if (relativeReport) {
    stopGates.push({
      id: 'workflow-checks',
      state: failed ? 'blocked' : 'passed',
      reason: failed ? '所选命令未全部通过，先看逐条输出尾部' : '所选工作流命令全部通过',
      evidence: failed ? [] : [relativeReport],
      marker: failed ? '' : 'STATUS: done',
    })
  }
  stopGates.push({
    id: 'production-dp-integration',
    state: 'blocked',
    reason: '本任务只交付工作流候选，未接入生产 DP，不得声明 production_ready',
    evidence: [],
    marker: '',
  })
  const metadata = {
    version: 1,
    task: 'pull-value-algo-workflow',
    mode: 'candidate',
    status: failed ? 'promotion_blocked' : 'candidate_ready',
    files: ['scripts/pull-value-algo-check.mjs'],
    stopGates,
  }
  const invocation = 'node scripts/pull-value-algo-check.mjs' + (args.length ? ' ' + args.map(shellQuote).join(' ') : '')
  const prototype = resultFor(results, 'prototype')
  const scope = resultFor(results, 'scope')
  const next = options.next || '未提供（正式算法轮次必须补 --next）'
  const lines = []
  const add = value => lines.push(value)
  add('STATUS: ' + status)
  add('<!-- zc-report')
  add(JSON.stringify(metadata, null, 2))
  add('-->')
  add('# 抽卡价值 / 算法线工作流检查报告')
  add('')
  add('- 开始时间（UTC）：`' + startedAt + '`')
  add('- 完成时间（UTC）：`' + finishedAt + '`')
  add('- 选择模式：`' + options.mode + '`；总结：**' + (failed ? 'FAIL' : 'PASS') + '**')
  add('- 覆盖范围：' + (results.length ? results.map(result => result.id + '=' + resultLabel(result)).join('；') : '参数/启动失败，未执行命令'))
  add('- 下一步：' + next)
  add('- 未做事项：未修改生产算法、未接入生产 DP、未运行 verify/check/check:full/check:fast。')
  if (!prototype) add('- 三件套缺口：本轮未运行 prototype，不能据此宣称完成完整算法轮次。')
  if (!scope) add('- 三件套缺口：本轮未运行生产 scope，不能据此宣称生产防回归已覆盖。')
  if (startupError) add('- 启动错误：' + startupError)
  add('')
  add('## 可复现命令')
  add('')
  add('```bash')
  add(invocation)
  add('```')
  add('')
  add('工具自身触达回归（需另跑，不混入上述命令的实测结论）：')
  add('')
  add('```bash')
  add('npm run test:scope -- src/scripts/__tests__/pullValueAlgoCheck.test.ts')
  add('```')
  add('')
  add('## 逐条命令证据')
  add('')
  if (results.length === 0) add('无命令结果；失败发生在执行前。')
  for (const [index, result] of results.entries()) {
    add('### ' + (index + 1) + '. ' + result.id + ' — ' + resultLabel(result))
    add('')
    add('- 命令：`' + result.displayCommand + '`')
    add('- 退出码：`' + result.exitCode + '`')
    add('- 信号：`' + (result.signal ?? 'none') + '`')
    add('- 耗时（ms）：`' + result.durationMs + '`')
    add('- HEAD before：`' + result.headBefore + '`')
    add('- HEAD after：`' + result.headAfter + '`')
    add('- 归因：' + (result.headBefore === result.headAfter ? 'HEAD 未变' : '**HEAD 已变；本次结果不可单独归因于当前改动**'))
    add('')
    add('<details><summary>输出尾部（最多 ' + OUTPUT_TAIL_LINES + ' 行 / ' + OUTPUT_TAIL_CHARS + ' 字符）</summary>')
    add('')
    add('```text')
    add(result.outputTail)
    add('```')
    add('</details>')
    add('')
  }
  add('## 每轮三件套核对')
  add('')
  add('| 部件 | 本轮状态 |')
  add('|---|---|')
  add('| 原型测量/对拍 | ' + resultLabel(prototype) + ' |')
  add('| 生产纯逻辑防回归 | ' + resultLabel(scope) + (options.customTests ? '（--tests 自定义）' : '') + ' |')
  add('| 报告与下一步 | 已落盘；' + next + ' |')
  add('')
  if (scope) {
    add('scope 文件：')
    for (const test of options.tests) add('- `' + test + '`')
    add('')
  }
  add('协议与判据见 `docs/PULL_VALUE_ALGO_WORKFLOW.md`。报告只覆盖实际选中的命令；PASS 不等于全仓验证，也不等于生产 DP 已接入。')
  add('')
  add('## 试过又放弃的方案')
  add('')
  add('本轮 0 项。后续若有，必须在本报告保留方案、实测数字与放弃原因，并在 `docs/ENGINE_PIPELINE_GUIDE.md` §4 对应坑条目留一行否决记录。')
  return lines.join('\n') + '\n'
}

function fallbackOption(args, name) {
  const index = args.indexOf(name)
  const value = index >= 0 ? args[index + 1] : undefined
  return value && !value.startsWith('--') ? value : undefined
}

export async function main(args, dependencies = {}) {
  const startedAt = new Date().toISOString()
  let options
  try {
    options = parseArgs(args)
  } catch (error) {
    const reportPath = resolve(ROOT, fallbackOption(args, '--report') ?? DEFAULT_REPORT)
    options = {
      mode: 'invalid',
      report: reportPath,
      next: fallbackOption(args, '--next') ?? '',
      tests: [],
      customTests: false,
    }
    const report = renderReport({
      args, options, results: [], reportPath, startedAt, finishedAt: new Date().toISOString(),
      startupError: error instanceof Error ? error.message : String(error),
    })
    mkdirSync(dirname(reportPath), { recursive: true })
    writeFileSync(reportPath, report, 'utf8')
    console.error('pull-value-algo-check: ' + (error instanceof Error ? error.message : String(error)))
    console.error('报告: ' + reportPath)
    return 2
  }
  const reportPath = resolve(ROOT, options.report)
  const results = await executeJobs(buildJobs(options), dependencies)
  const failed = results.some(result => result.exitCode !== 0)
  const report = renderReport({
    args, options, results, reportPath, startedAt, finishedAt: new Date().toISOString(),
  })
  mkdirSync(dirname(reportPath), { recursive: true })
  writeFileSync(reportPath, report, 'utf8')
  for (const result of results) {
    console.log('[' + result.id + '] ' + resultLabel(result) + ' exit=' + result.exitCode + ' durationMs=' + result.durationMs)
  }
  console.log('报告: ' + reportPath)
  return failed ? 1 : 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2))
}
