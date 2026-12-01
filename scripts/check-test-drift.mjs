#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import { createDurationLookup, TEST_FILE_PATHS } from './lib/test-duration-keys.mjs'

// 根目录按脚本位置推（与 gen-test-ring.mjs 同口径）：从任何 cwd 调都不跑偏
const root = path.resolve(new URL('..', import.meta.url).pathname)
const currentPath = path.join(root, 'scripts/lib/test-durations.json')
const defaultBaseline = path.join(root, 'scripts/lib/test-durations.baseline.json')
function option(name, fallback) {
  const arg = process.argv.slice(2).find(value => value.startsWith(name + '='))
  return arg ? arg.slice(name.length + 1) : fallback
}
const ratio = Number(option('--ratio', '3'))
const baselinePath = path.resolve(root, option('--baseline', defaultBaseline))
if (!Number.isFinite(ratio) || ratio <= 0) {
  console.error('Invalid --ratio: expected a positive number.')
  process.exit(2)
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
    return value.entries
  } catch (error) {
    console.error('Unable to read ' + label + ' ' + path.relative(root, filePath) + ': ' + error.message)
    process.exit(2)
  }
}
const baseline = loadEntries(baselinePath, 'baseline')
const current = loadEntries(currentPath, 'current measurements')
if (!baseline || !current) process.exit(0)
const drift = []
const currentSecondsOf = createDurationLookup(TEST_FILE_PATHS, current)
for (const [file, oldSeconds] of Object.entries(baseline)) {
  // 新旧 path/basename 格式可比较；重名旧键没有可靠身份，不共享计时。
  const newSeconds = currentSecondsOf(file)
  if (!Number.isFinite(oldSeconds) || !Number.isFinite(newSeconds) || oldSeconds <= 0 || newSeconds <= 0) continue
  const multiplier = newSeconds / oldSeconds
  if (multiplier >= ratio) drift.push({ file, oldSeconds, newSeconds, multiplier })
}
drift.sort((a, b) => b.multiplier - a.multiplier)
if (drift.length === 0) {
  console.log('No test-duration drift at or above ' + ratio + 'x.')
  process.exit(0)
}
console.log('Test-duration drift (threshold ' + ratio + 'x):')
for (const item of drift) console.log('- ' + item.file + ': ' + item.oldSeconds + 's -> ' + item.newSeconds + 's (' + item.multiplier.toFixed(2) + 'x)')
process.exit(1)
