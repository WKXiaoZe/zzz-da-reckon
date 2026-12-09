// @zc-candidate damage-bonus-phase2-gate-2026-12-09
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { createDamageBonusPhase2JsonlSink } from './lib/damage-bonus-phase2-log.mjs'

const USAGE = 'Usage: node scripts/damage-bonus-phase2-log.mjs --file <path> --summary'
const RECENT_DIFFERENCE_LIMIT = 10

function parseArgs(argv) {
  let filePath
  let summary = false
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--file' && filePath === undefined && argv[index + 1] !== undefined) {
      filePath = argv[++index]
      continue
    }
    if (argv[index] === '--summary' && !summary) {
      summary = true
      continue
    }
    throw new TypeError(`Unknown or incomplete argument: ${argv[index]}`)
  }
  if (!filePath || !summary) throw new TypeError(USAGE)
  return { filePath, summary }
}

function main(argv) {
  const { filePath } = parseArgs(argv)
  const absolutePath = resolve(filePath)
  const missing = !existsSync(absolutePath)
  // 只调用 events/query/summary，绝不调用 sink；missing 文件不会被 CLI 创建。
  const log = createDamageBonusPhase2JsonlSink({ filePath: absolutePath })
  const events = log.events()
  const summary = log.summary()
  const differenceCount = events.reduce((total, event) =>
    total + (event.kind === 'run' ? event.differenceCount : 0), 0)
  const recentDifferences = events
    .filter(event => event.kind === 'difference')
    .slice(-RECENT_DIFFERENCE_LIMIT)
    .reverse()
    .map(event => ({
      teamId: event.teamId,
      configId: event.configId,
      callId: event.callId,
      path: event.path,
      legacy: event.legacy,
      conditional: event.conditional,
    }))
  const output = {
    file: absolutePath,
    status: missing ? 'missing' : events.length === 0 ? 'empty' : 'ok',
    runs: summary.runs,
    byMode: summary.byMode,
    outcomes: summary.outcomes,
    differenceCount,
    recordedDifferences: summary.differences,
    recentDifferences,
  }
  process.stdout.write(JSON.stringify(output, null, 2) + '\n')
}

try {
  main(process.argv.slice(2))
} catch (error) {
  const message = error instanceof Error ? error.message : String(error)
  process.stderr.write(`Damage bonus Phase2 CLI: ${message}\n`)
  process.exitCode = message === USAGE ? 2 : 1
}
