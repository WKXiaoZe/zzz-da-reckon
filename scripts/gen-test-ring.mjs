#!/usr/bin/env node
/** Generate test-durations.json from a Vitest JSON reporter artifact. */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

const root = resolve(new URL('..', import.meta.url).pathname)
const input = resolve(process.argv[2] ?? '/tmp/vitest-full.json')
const output = join(root, 'scripts/lib/test-durations.json')
const old = JSON.parse(readFileSync(output, 'utf8'))
const report = JSON.parse(readFileSync(input, 'utf8'))
const suites = report.testResults ?? report.results ?? []
const measured = {}
for (const suite of suites) {
  const file = basename(suite.name ?? suite.filepath ?? suite.testFile ?? '')
  if (!file.endsWith('.test.ts')) continue
  const duration = Number(suite.endTime) - Number(suite.startTime)
  const assertionDuration = (suite.assertionResults ?? []).reduce((sum, test) => sum + Number(test.duration ?? 0), 0)
  const seconds = Number.isFinite(duration) && duration >= 0 ? duration / 1000 : assertionDuration / 1000
  // 保留 0.1s 精度：向上取整会把「19.6s 仍在 core」的分界线挪位，并让整环 CPU 合计虚高 15%
  if (Number.isFinite(seconds) && seconds >= 0) measured[file] = Math.max(1, Math.round(seconds * 10) / 10)
}
if (Object.keys(measured).length === 0) throw new Error('Vitest JSON has no readable test suite durations: ' + input)
const entries = { ...old.entries, ...measured }
const head = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
const doc = { ...old, measuredAt: new Date().toISOString().slice(0, 10), measuredHead: head, measuredBy: 'scripts/gen-test-ring.mjs ' + input, entries }
writeFileSync(output, JSON.stringify(doc, null, 2) + '\n')
console.log('generated ' + output + ': ' + Object.keys(measured).length + ' measured, ' + Object.keys(entries).length + ' total (old entries preserved)')
