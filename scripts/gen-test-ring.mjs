#!/usr/bin/env node
/**
 * Generate path-keyed test-durations.json from a complete Vitest JSON report.
 * Usage: node scripts/gen-test-ring.mjs [report.json] [default-reporter.log]
 */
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

/** Default-reporter file lines → seconds, keyed by the same path identity as the JSON report. */
function reporterSecondsByPath(logText, repoRoot) {
  const measured = new Map()
  if (logText === undefined) return measured
  if (typeof logText !== 'string') throw new Error('Vitest reporter logText must be a string')
  const ansi = new RegExp(String.fromCharCode(27) + '\\[[0-?]*[ -/]*[@-~]', 'g')
  const clean = logText.replace(ansi, '')
  // Failed file lines may say "(19 tests | 4 failed)"; nested assertion lines have no path + test count.
  const line = /^[ \t]*[✓❯×][ \t]+(.+?\.test\.ts)[ \t]+\(\d+[ \t]+tests?(?:[ \t]*\|[^)\n]*)?\)[ \t]+(\d+(?:\.\d+)?)ms[ \t]*\r?$/gm
  for (const match of clean.matchAll(line)) {
    const file = normalizeReportTestPath(match[1].trim(), repoRoot)
    const seconds = Number(match[2]) / 1000
    measured.set(file, Math.max(measured.get(file) ?? 0, seconds))
  }
  return measured
}

/**
 * Validate a complete report and return current entries plus cross-check metadata.
 * vitest 3: numTotalTestSuites counts only files and equals testResults.length.
 * vitest 4: it also counts describe blocks, so reconcile Σ assertionResults with numTotalTests instead.
 * Reports without numTotalTests use the vitest 3 check; neither generation can bypass truncation detection.
 */
export function measureTestReport(report, repoRoot = root, { logText } = {}) {
  const suites = report?.testResults ?? report?.results
  if (!Array.isArray(suites) || suites.length === 0) throw new Error('Vitest JSON has no test suites')
  const assertionCount = suites.reduce((sum, suite) => sum + (suite.assertionResults?.length ?? 0), 0)
  if (report.numTotalTests !== undefined) {
    if (!Number.isInteger(report.numTotalTests) || report.numTotalTests !== assertionCount) {
      throw new Error('Incomplete Vitest JSON: numTotalTests=' + report.numTotalTests
        + ' but received ' + assertionCount + ' assertions')
    }
  } else if (!Number.isInteger(report.numTotalTestSuites) || report.numTotalTestSuites !== suites.length) {
    throw new Error('Incomplete Vitest JSON: numTotalTestSuites=' + report.numTotalTestSuites
      + ' but received ' + suites.length + ' suites')
  }

  const reporterSeconds = reporterSecondsByPath(logText, repoRoot)
  const measured = {}
  let crossCheckWarnings = 0
  for (const suite of suites) {
    const file = normalizeReportTestPath(suite.name ?? suite.filepath ?? suite.testFile, repoRoot)
    if (Object.hasOwn(measured, file)) throw new Error('Duplicate Vitest suite path: ' + file)
    const duration = Number(suite.endTime) - Number(suite.startTime)
    const assertions = suite.assertionResults ?? []
    const assertionDuration = assertions.reduce((sum, test) => sum + Number(test.duration ?? 0), 0)
    const spanSeconds = Number.isFinite(duration) && duration >= 0 ? duration / 1000 : 0
    const assertionSeconds = assertionDuration / 1000
    if (!Number.isFinite(assertionSeconds) || assertionSeconds < 0) throw new Error('Invalid Vitest suite duration: ' + file)
    const jsonSeconds = Math.max(spanSeconds, assertionSeconds)
    const logSeconds = reporterSeconds.get(file)
    let seconds = jsonSeconds
    // Reporter wall time normally includes worker startup. Adopt it only for severe, material JSON undercounts.
    if (logSeconds !== undefined && logSeconds > jsonSeconds * 2 && logSeconds > 1) {
      crossCheckWarnings++
      console.error('[gen-test-ring] cross-check ' + file + ': reporter=' + logSeconds
        + 's JSON=' + jsonSeconds + 's; using reporter wall time')
      seconds = logSeconds
    }
    // 保留 0.1s 精度；历史 floor=1 语义不变，但不伪造任何新测量。
    measured[file] = Math.max(1, Math.round(seconds * 10) / 10)
  }
  return { entries: measured, crossCheckWarnings }
}

/** Pure HEAD selection: an explicit measured-source revision wins; otherwise use the supplied git revision. */
export function resolveMeasuredHead({ envHead, gitHead }) {
  return envHead?.trim() || gitHead
}

/** Backward-compatible entries-only view; optional logText enables reporter cross-checks. */
export function entriesFromReport(report, repoRoot = root, options = {}) {
  return measureTestReport(report, repoRoot, options).entries
}

function main() {
  const input = resolve(process.argv[2] ?? '/tmp/vitest-full.json')
  const logInput = process.argv[3] ? resolve(process.argv[3]) : undefined
  const output = join(root, 'scripts/lib/test-durations.json')
  const old = JSON.parse(readFileSync(output, 'utf8'))
  const report = JSON.parse(readFileSync(input, 'utf8'))
  const logText = logInput === undefined ? undefined : readFileSync(logInput, 'utf8')
  const { entries, crossCheckWarnings } = measureTestReport(report, root, { logText })
  const envHead = process.env.GEN_TEST_RING_HEAD?.trim()
  // A worktree measurement describes that worktree's source, not the main repository's HEAD (for example /tmp/ht-measure).
  // Set GEN_TEST_RING_HEAD to the tested revision; only an unspecified override may fall back to this repository's git HEAD.
  const head = resolveMeasuredHead({
    envHead,
    gitHead: envHead ? undefined : execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  })
  const measuredBy = 'scripts/gen-test-ring.mjs ' + input + (logInput === undefined ? '' : ' + reporter ' + logInput)
    + (envHead ? '' : ' [measuredHead=git rev-parse HEAD]')
  const doc = { ...old, measuredAt: new Date().toISOString().slice(0, 10), measuredHead: head, measuredBy, crossCheckWarnings, entries }
  writeFileSync(output, JSON.stringify(doc, null, 2) + '\n')
  console.log('generated ' + output + ': ' + Object.keys(entries).length + ' current path entries, '
    + crossCheckWarnings + ' cross-check warnings (no old entries preserved)')
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main()
  } catch (error) {
    console.error(String(error?.message ?? error))
    process.exitCode = 1
  }
}
