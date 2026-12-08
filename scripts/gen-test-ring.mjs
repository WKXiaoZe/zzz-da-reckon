#!/usr/bin/env node
/**
 * Generate path-keyed test-durations.json from a complete Vitest JSON report.
 * Usage: node scripts/gen-test-ring.mjs [report.json] [default-reporter.log] [--dry-run]
 *
 * The current Git manifest, not recursive filesystem traversal, defines the expected tests.
 * Missing suites retain a previous positive reading only with explicit per-path stale metadata.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseGitTestManifest, readGitTestManifest } from './lib/test-duration-keys.mjs'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const generatorPath = fileURLToPath(import.meta.url)

export { parseGitTestManifest, readGitTestManifest }

function sha256(text) {
  return createHash('sha256').update(text).digest('hex')
}

/** entries 的完整 SHA-256；生成与漂移校验共用这一契约，键序不影响结果。 */
export function computeEntriesFingerprint(entries) {
  const sorted = Object.fromEntries(Object.keys(entries).sort().map(key => [key, entries[key]]))
  return sha256(JSON.stringify(sorted))
}

/** Canonical SHA-256 of the sorted, duplicate-free test-path manifest. */
export function fingerprintManifest(paths) {
  if (!Array.isArray(paths)) throw new Error('Test manifest paths must be an array')
  return sha256(JSON.stringify([...new Set(paths)].sort()))
}

/** SHA-256 of the exact generator source consumed by the current CLI process. */
export function computeGeneratorSha256(path = generatorPath) {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

/** Version identity shared by the generator and test-ring stale rendering. */
export function createVersionFingerprint({ sourceHead, generatorSha256, manifestSha256 }) {
  for (const [name, value] of Object.entries({ sourceHead, generatorSha256, manifestSha256 })) {
    if (typeof value !== 'string' || value.length === 0) throw new Error('Missing version fingerprint input: ' + name)
  }
  return sha256(JSON.stringify({ schema: 'test-duration-version-v1', sourceHead, generatorSha256, manifestSha256 }))
}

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

function positiveSeconds(value) {
  return Number.isFinite(value) && value > 0
}

/**
 * Pure manifest/report/old-document reconciliation. Every expected path is exactly one of:
 * freshly measured, retained in entries + staleEntries, or listed in unmeasuredEntries.
 */
export function buildTestDurationsDocument({
  report,
  repoRoot = root,
  logText,
  manifestPaths,
  sourceHead,
  generatorSha256,
  oldDocument = {},
  measuredAt = new Date().toISOString().slice(0, 10),
  measuredBy = 'scripts/gen-test-ring.mjs',
}) {
  if (!Array.isArray(manifestPaths) || manifestPaths.length === 0) throw new Error('Git test manifest is empty')
  const paths = [...new Set(manifestPaths)].sort()
  const manifestSha256 = fingerprintManifest(paths)
  const versionFingerprint = createVersionFingerprint({ sourceHead, generatorSha256, manifestSha256 })
  const { entries: freshEntries, crossCheckWarnings } = measureTestReport(report, repoRoot, { logText })
  const manifestSet = new Set(paths)
  const reportOnlyEntries = Object.keys(freshEntries).filter(path => !manifestSet.has(path)).sort()
  if (reportOnlyEntries.length > 0) {
    throw new Error('Vitest report has paths outside the current Git manifest: ' + reportOnlyEntries.join(', '))
  }

  const oldEntries = oldDocument?.entries ?? {}
  const oldStaleEntries = oldDocument?.staleEntries ?? {}
  const entries = {}
  const staleEntries = {}
  const unmeasuredEntries = []
  for (const path of paths) {
    if (Object.hasOwn(freshEntries, path)) {
      entries[path] = freshEntries[path]
    } else if (positiveSeconds(oldEntries[path])) {
      entries[path] = oldEntries[path]
      staleEntries[path] = {
        seconds: oldEntries[path],
        reason: 'missing-from-report',
        sourceHead: oldStaleEntries[path]?.sourceHead ?? oldDocument?.sourceHead ?? oldDocument?.measuredHead ?? null,
        versionFingerprint: oldStaleEntries[path]?.versionFingerprint ?? oldDocument?.versionFingerprint ?? null,
      }
    } else {
      unmeasuredEntries.push(path)
    }
  }

  return {
    ...oldDocument,
    schemaVersion: 2,
    measuredAt,
    measuredHead: sourceHead,
    sourceHead,
    measuredBy,
    generatorSha256,
    manifestSha256,
    versionFingerprint,
    entriesFingerprint: computeEntriesFingerprint(entries),
    crossCheckWarnings,
    entries,
    staleEntries,
    unmeasuredEntries,
  }
}

function parseArgs(argv) {
  const positional = []
  let dryRun = false
  let repoRoot = root
  let manifestInput
  let output
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--dry-run') dryRun = true
    else if (arg === '--root' || arg === '--manifest' || arg === '--output') {
      const value = argv[++i]
      if (!value) throw new Error(arg + ' requires a path')
      if (arg === '--root') repoRoot = resolve(value)
      else if (arg === '--manifest') manifestInput = resolve(value)
      else output = resolve(value)
    } else if (arg.startsWith('--')) throw new Error('Unknown option: ' + arg)
    else positional.push(arg)
  }
  if (positional.length > 2) throw new Error('Usage: gen-test-ring.mjs [report.json] [reporter.log] [--dry-run]')
  return {
    dryRun,
    repoRoot,
    manifestInput,
    output: output ?? join(repoRoot, 'scripts/lib/test-durations.json'),
    input: resolve(positional[0] ?? '/tmp/vitest-full.json'),
    logInput: positional[1] ? resolve(positional[1]) : undefined,
  }
}

function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv)
  const { dryRun, repoRoot, manifestInput, output, input, logInput } = options
  const oldDocument = existsSync(output) ? JSON.parse(readFileSync(output, 'utf8')) : {}
  const report = JSON.parse(readFileSync(input, 'utf8'))
  const logText = logInput === undefined ? undefined : readFileSync(logInput, 'utf8')
  const manifestPaths = manifestInput === undefined
    ? readGitTestManifest(repoRoot).paths
    : parseGitTestManifest(readFileSync(manifestInput, 'utf8')).paths
  const envHead = process.env.GEN_TEST_RING_HEAD?.trim()
  // A worktree measurement describes that worktree's source, not the main repository's HEAD.
  const sourceHead = resolveMeasuredHead({
    envHead,
    gitHead: envHead ? undefined : execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).trim(),
  })
  const generatorSha256 = computeGeneratorSha256()
  const measuredBy = 'scripts/gen-test-ring.mjs ' + input + (logInput === undefined ? '' : ' + reporter ' + logInput)
    + (envHead ? '' : ' [measuredHead=git rev-parse HEAD]')
  const doc = buildTestDurationsDocument({
    report,
    repoRoot,
    logText,
    manifestPaths,
    sourceHead,
    generatorSha256,
    oldDocument,
    measuredBy,
  })
  const serialized = JSON.stringify(doc, null, 2) + '\n'
  const fresh = Object.keys(doc.entries).length - Object.keys(doc.staleEntries).length
  const summary = fresh + ' current, ' + Object.keys(doc.staleEntries).length + ' stale, '
    + doc.unmeasuredEntries.length + ' unmeasured; versionFingerprint=' + doc.versionFingerprint
  if (dryRun) {
    process.stdout.write(serialized)
    console.error('[gen-test-ring] dry-run only; no files written; ' + summary)
    return
  }
  writeFileSync(output, serialized)
  console.log('generated ' + output + ': ' + summary)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main()
  } catch (error) {
    console.error(String(error?.message ?? error))
    process.exitCode = 1
  }
}
