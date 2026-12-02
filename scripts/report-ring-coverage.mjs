#!/usr/bin/env node
/**
 * 四环覆盖率 + 距上次本地全量的提交距离（只读读数，不是判据）。
 *
 * 边界：本脚本不运行测试、不写文件、不接入任何环；退出码恒为 0。
 * core / fast / scope 仍不会发现 full / curve 独有红；push / PR 的 CI verify 才会跑 full + curve。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { RING_MEASURED, TEST_FILE_PATHS, exclusionPathsFor } from './test-ring.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const RINGS = ['core', 'fast', 'full', 'curve', 'optIn']

/** 只认真正的本地全量命令；verify:recording 与名字含 verify 的探针都不算。 */
export function isFullVerification(verifier) {
  return typeof verifier === 'string'
    && /(?:^|&&\s*)npm\s+run\s+(?:check:full|verify)(?!:)(?=\s*(?:&&|$))/.test(verifier)
}

export function latestFullVerification(entries) {
  let latest
  for (const entry of entries) {
    if (isFullVerification(entry?.verifier)) latest = entry
  }
  return latest
}

/** measured 提供环总数；排除集用于把「full 总数」与「fast 之外、只有 full 才跑」分开。 */
export function buildRingCoverage({ allPaths, measured, exclusions }) {
  const included = (ring) => {
    const excluded = new Set(exclusions[ring] ?? [])
    return allPaths.filter(path => !excluded.has(path))
  }
  const fastIncluded = new Set(included('fast'))
  const fullIncluded = included('full')
  const total = allPaths.length
  const core = measured.core.files
  return {
    total,
    core,
    fast: measured.fast.files,
    full: measured.full.files,
    fullOnly: fullIncluded.filter(path => !fastIncluded.has(path)).length,
    curve: measured.curve.files,
    optIn: measured.optIn.files,
    corePercent: total === 0 ? 0 : +(core / total * 100).toFixed(1),
  }
}

export function formatRingCoverage(coverage) {
  return 'core 覆盖 ' + coverage.core + '/' + coverage.total + ' 个测试文件（' + coverage.corePercent + '%）'
    + '；fast 覆盖 ' + coverage.fast + '/' + coverage.total
    + '；仅 full 才跑 ' + coverage.fullOnly + ' 个（full 环合计 ' + coverage.full + '）'
    + '；仅 curve 才跑 ' + coverage.curve + ' 个；仅 optIn 才跑 ' + coverage.optIn + ' 个'
}

/**
 * 新 journal 若带 head/commit/sha 就直接作基点；旧条目用 at 定位当时 HEAD 的最近提交。
 * 返回 unknown 而不是猜一个数字；调用方只展示，不把不可读当失败。
 */
export function fullCommitDistance(entry, runGit) {
  if (!entry) return { kind: 'missing' }
  const explicit = [entry.head, entry.commit, entry.sha]
    .find(value => typeof value === 'string' && value.trim().length > 0)
  let base = ''
  if (explicit) base = runGit(['rev-parse', '--verify', explicit + '^{commit}']).trim()
  else if (typeof entry.at === 'string' && entry.at.length > 0) {
    base = runGit(['rev-list', '-1', '--before=' + entry.at, 'HEAD']).trim()
  } else return { kind: 'unknown', entry }
  if (!base) return { kind: 'unknown', entry }
  const count = Number(runGit(['rev-list', '--count', base + '..HEAD']).trim())
  if (!Number.isSafeInteger(count) || count < 0) return { kind: 'unknown', entry }
  return { kind: 'ok', entry, base, count }
}

export function formatFullCommitDistance(distance) {
  if (distance.kind === 'missing') return '本地全量：.zc/journal.jsonl 无 check:full / verify 记录，提交距离不可算'
  if (distance.kind === 'unknown') return '本地全量：最近记录缺少可用时间或提交基点，提交距离不可算'
  return '距上次本地全量已 ' + distance.count + ' 个提交（' + String(distance.entry.at ?? '时间未知')
    + ' · ' + String(distance.entry.verifier) + ' · 基点 ' + distance.base.slice(0, 8) + '）'
}

function readJournal(root) {
  const file = join(root, '.zc/journal.jsonl')
  if (!existsSync(file)) return []
  const entries = []
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue
    try { entries.push(JSON.parse(line)) } catch { /* 并行写入的半行只影响读数，不影响退出码 */ }
  }
  return entries
}

function main() {
  try {
    const exclusions = Object.fromEntries(RINGS.map(ring => [ring, exclusionPathsFor(ring)]))
    const coverage = buildRingCoverage({ allPaths: TEST_FILE_PATHS, measured: RING_MEASURED, exclusions })
    console.log(formatRingCoverage(coverage))
    const latest = latestFullVerification(readJournal(ROOT))
    const runGit = args => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    console.log(formatFullCommitDistance(fullCommitDistance(latest, runGit)))
  } catch (error) {
    console.log('四环 / 本地全量读数不可读：' + String(error?.message ?? error))
  }
  console.log('边界：本地 core / fast / scope 不会发现 full / curve 独有红；本报告不执行测试、不改变退出码。')
  console.log('CI 边界：push / PR 的 npm run verify 会运行 full + curve，任一测试红即失败。')
  return 0
}

const invokedAsCli = process.argv[1]
  && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
if (invokedAsCli) process.exitCode = main()
