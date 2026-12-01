#!/usr/bin/env node
/** Generate path-keyed test-durations.json from a complete Vitest JSON report. */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(new URL('..', import.meta.url).pathname)

/** Vitest absolute/relative suite path → repo-relative POSIX test identity. */
export function normalizeReportTestPath(rawPath, repoRoot = root) {
  if (typeof rawPath !== 'string' || rawPath.length === 0) throw new Error('Vitest suite has no file path')
  const absolute = isAbsolute(rawPath) ? resolve(rawPath) : resolve(repoRoot, rawPath)
  const rel = relative(repoRoot, absolute)
  if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) {
    throw new Error('Vitest suite path is outside the repository: ' + rawPath)
  }
  const path = rel.split(sep).join('/')
  if (!path.startsWith('src/') || !path.endsWith('.test.ts')) {
    throw new Error('Vitest suite path is not a src/**/*.test.ts file: ' + rawPath)
  }
  return path
}

/** Validate a complete report and return only its current entries; never merge stale measurements. */
export function entriesFromReport(report, repoRoot = root) {
  const suites = report?.testResults ?? report?.results
  if (!Array.isArray(suites) || suites.length === 0) throw new Error('Vitest JSON has no test suites')
  if (!Number.isInteger(report.numTotalTestSuites) || report.numTotalTestSuites !== suites.length) {
    throw new Error('Incomplete Vitest JSON: numTotalTestSuites=' + report.numTotalTestSuites
      + ' but received ' + suites.length + ' suites')
  }
  const measured = {}
  for (const suite of suites) {
    const file = normalizeReportTestPath(suite.name ?? suite.filepath ?? suite.testFile, repoRoot)
    if (Object.hasOwn(measured, file)) throw new Error('Duplicate Vitest suite path: ' + file)
    const duration = Number(suite.endTime) - Number(suite.startTime)
    const assertions = suite.assertionResults ?? []
    const assertionDuration = assertions.reduce((sum, test) => sum + Number(test.duration ?? 0), 0)
    const seconds = Number.isFinite(duration) && duration >= 0 ? duration / 1000 : assertionDuration / 1000
    if (!Number.isFinite(seconds) || seconds < 0) throw new Error('Invalid Vitest suite duration: ' + file)
    // 保留 0.1s 精度；历史 floor=1 语义不变，但不伪造任何新测量。
    measured[file] = Math.max(1, Math.round(seconds * 10) / 10)
  }
  return measured
}

function main() {
  const input = resolve(process.argv[2] ?? '/tmp/vitest-full.json')
  const output = join(root, 'scripts/lib/test-durations.json')
  const old = JSON.parse(readFileSync(output, 'utf8'))
  const report = JSON.parse(readFileSync(input, 'utf8'))
  const entries = entriesFromReport(report, root)
  const head = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
  const doc = { ...old, measuredAt: new Date().toISOString().slice(0, 10), measuredHead: head, measuredBy: 'scripts/gen-test-ring.mjs ' + input, entries }
  writeFileSync(output, JSON.stringify(doc, null, 2) + '\n')
  console.log('generated ' + output + ': ' + Object.keys(entries).length + ' current path entries (no old entries preserved)')
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main()
  } catch (error) {
    console.error(String(error?.message ?? error))
    process.exitCode = 1
  }
}
