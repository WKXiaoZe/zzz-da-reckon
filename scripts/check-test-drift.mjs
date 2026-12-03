#!/usr/bin/env node

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createDurationLookup, TEST_FILE_PATHS } from './lib/test-duration-keys.mjs'

// 根目录按脚本位置推（与 gen-test-ring.mjs 同口径）：从任何 cwd 调都不跑偏
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const currentPath = path.join(root, 'scripts/lib/test-durations.json')
const defaultBaseline = path.join(root, 'scripts/lib/test-durations.baseline.json')

/** entries 的键按代码单元排序后紧凑序列化；与 test-durations.json 的 16 位指纹同口径。 */
export function computeEntriesFingerprint(entries) {
  const sorted = Object.fromEntries(Object.keys(entries).sort().map(key => [key, entries[key]]))
  return createHash('sha256').update(JSON.stringify(sorted)).digest('hex').slice(0, 16)
}

/**
 * 比较基线与当前读数。返回值本身给出退出门：removed 合法，其余异常必须失败。
 * allPaths 是当前仍存在的测试文件；basename 已消失才算 removed，其余拿不到有效读数一律 fail closed。
 * 指纹参数缺省表示旧表没有该字段，跳过校验；一旦提供就必须逐字匹配。
 */
export function analyzeTestDrift({
  baseline, current, allPaths, ratio = 3, baselineFingerprint, currentFingerprint,
}) {
  const drift = []
  const removed = []
  const unresolvable = []
  const fingerprintErrors = []
  for (const [table, entries, expected] of [
    ['baseline', baseline, baselineFingerprint],
    ['current', current, currentFingerprint],
  ]) {
    if (expected === undefined) continue
    const actual = computeEntriesFingerprint(entries)
    if (actual !== expected) fingerprintErrors.push({ table, expected, actual })
  }
  const currentSecondsOf = createDurationLookup(allPaths, current)
  const existingBasenames = new Set(allPaths.map(file => path.basename(file)))
  let compared = 0

  for (const [file, oldSeconds] of Object.entries(baseline)) {
    if (!existingBasenames.has(path.basename(file))) {
      removed.push(file)
      continue
    }
    // 新旧 path/basename 格式可比较；重名旧键没有可靠身份，不共享计时。
    const newSeconds = currentSecondsOf(file)
    // 保留原有效读数与阈值口径，但不再让跳过项从覆盖率里静默消失。
    if (!Number.isFinite(oldSeconds) || !Number.isFinite(newSeconds) || oldSeconds <= 0 || newSeconds <= 0) {
      unresolvable.push(file)
      continue
    }
    compared++
    const multiplier = newSeconds / oldSeconds
    if (multiplier >= ratio) drift.push({ file, oldSeconds, newSeconds, multiplier })
  }
  drift.sort((a, b) => b.multiplier - a.multiplier)
  const total = Object.keys(baseline).length
  return {
    drift,
    removed,
    unresolvable,
    fingerprintErrors,
    compared,
    total,
    exitCode: drift.length > 0 || unresolvable.length > 0 || fingerprintErrors.length > 0 ? 1 : 0,
  }
}

/** CLI 输出与单测共用，覆盖率行证明每个基线键都有且只有一个归宿。 */
export function formatTestDriftReport(analysis, ratio = 3) {
  const { drift, removed, unresolvable, fingerprintErrors, compared, total } = analysis
  const lines = [
    `compared ${compared} / total ${total} keys（unresolvable ${unresolvable.length}, removed ${removed.length}）`,
  ]
  for (const error of fingerprintErrors) {
    lines.push(`✗ fingerprint 不符（表被手改过？）${error.table}: expected ${error.expected}, actual ${error.actual}`)
  }
  if (removed.length > 0) {
    lines.push(`Removed baseline files (${removed.length}; not failures):`)
    for (const file of removed) lines.push('- ' + file)
  }
  if (unresolvable.length > 0) {
    lines.push(`Unresolvable baseline keys (${unresolvable.length}; files still exist but cannot be compared):`)
    for (const file of unresolvable) lines.push('- ' + file)
    lines.push('基线键与当前表格式不兼容（basename → 路径换尺？）→ 重生成 baseline')
  }
  if (drift.length > 0) {
    lines.push(`Test-duration drift (threshold ${ratio}x):`)
    for (const item of drift) {
      lines.push(`- ${item.file}: ${item.oldSeconds}s -> ${item.newSeconds}s (${item.multiplier.toFixed(2)}x)`)
    }
  } else if (unresolvable.length === 0) {
    lines.push(`No test-duration drift at or above ${ratio}x.`)
  }
  return lines.join('\n')
}

function option(name, fallback) {
  const arg = process.argv.slice(2).find(value => value.startsWith(name + '='))
  return arg ? arg.slice(name.length + 1) : fallback
}

function loadEntries(filePath, label) {
  if (!fs.existsSync(filePath)) {
    console.log('No ' + label + ': ' + path.relative(root, filePath) + '. Nothing to check.')
    return null
  }
  try {
    const value = JSON.parse(fs.readFileSync(filePath, 'utf8'))
    if (!value.entries || typeof value.entries !== 'object' || Array.isArray(value.entries)) {
      console.log('No usable ' + label + ' entries in ' + path.relative(root, filePath) + '. Nothing to check.')
      return null
    }
    return { entries: value.entries, entriesFingerprint: value.entriesFingerprint }
  } catch (error) {
    throw new Error('Unable to read ' + label + ' ' + path.relative(root, filePath) + ': ' + error.message)
  }
}

function main() {
  const ratio = Number(option('--ratio', '3'))
  const baselinePath = path.resolve(root, option('--baseline', defaultBaseline))
  if (!Number.isFinite(ratio) || ratio <= 0) {
    console.error('Invalid --ratio: expected a positive number.')
    return 2
  }
  let baseline
  let current
  try {
    baseline = loadEntries(baselinePath, 'baseline')
    current = loadEntries(currentPath, 'current measurements')
  } catch (error) {
    console.error(error.message)
    return 2
  }
  if (!baseline || !current) return 0
  const analysis = analyzeTestDrift({
    baseline: baseline.entries,
    current: current.entries,
    allPaths: TEST_FILE_PATHS,
    ratio,
    baselineFingerprint: baseline.entriesFingerprint,
    currentFingerprint: current.entriesFingerprint,
  })
  console.log(formatTestDriftReport(analysis, ratio))
  return analysis.exitCode
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main()
}
