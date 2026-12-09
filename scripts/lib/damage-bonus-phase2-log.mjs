// @zc-candidate damage-bonus-phase2-gate-2026-12-09
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const DEFAULT_LIMIT = 100

function limitOf(value) {
  const limit = value ?? DEFAULT_LIMIT
  if (!Number.isInteger(limit) || limit <= 0) throw new TypeError(`DamageBonusPhase2 JSONL limit must be > 0, got ${limit}`)
  return limit
}

function matches(event, query) {
  return ['kind', 'mode', 'callId', 'snapshotId', 'sourceBuffId', 'teamId', 'configId']
    .every(key => query[key] === undefined || Object.is(event[key], query[key]))
}

function summarize(events) {
  const summary = {
    runs: 0,
    byMode: { legacy: 0, conditional: 0, comparison: 0 },
    outcomes: { selected: 0, matched: 0, differences: 0, error: 0 },
    differences: 0,
  }
  for (const event of events) {
    if (event.kind === 'run') {
      summary.runs += 1
      summary.byMode[event.mode] += 1
      summary.outcomes[event.outcome] += 1
    } else {
      summary.differences += 1
    }
  }
  return summary
}

/** Node-only JSONL sink；浏览器 core 只依赖注入的 sink 形状，不 import 本模块。 */
export function createDamageBonusPhase2JsonlSink(options) {
  const filePath = options.filePath
  if (typeof filePath !== 'string' || filePath.trim().length === 0) throw new TypeError('DamageBonusPhase2 JSONL filePath must be non-empty')
  const limit = limitOf(options.limit)
  mkdirSync(dirname(filePath), { recursive: true })
  const events = () => {
    if (!existsSync(filePath)) return []
    const text = readFileSync(filePath, 'utf8')
    return text.trim().length === 0 ? [] : text.trim().split('\n').map(line => JSON.parse(line))
  }
  const sink = event => {
    const line = JSON.stringify(event)
    if (line === undefined) throw new TypeError('DamageBonusPhase2 diagnostic event is not JSON serializable')
    appendFileSync(filePath, line + '\n', 'utf8')
    const current = events()
    if (current.length > limit) {
      writeFileSync(filePath, current.slice(-limit).map(item => JSON.stringify(item) + '\n').join(''), 'utf8')
    }
  }
  return {
    limit,
    sink,
    events,
    query: query => events().filter(event => matches(event, query ?? {})),
    summary: () => summarize(events()),
  }
}
