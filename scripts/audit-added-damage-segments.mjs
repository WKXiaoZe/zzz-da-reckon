#!/usr/bin/env node
/** 只读扫描 .zc/reconcile/*.single-hit.json 及对应 raw；--check 失败 exit 1。 */
import { createHash } from 'node:crypto'
import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { renderAddedDamageMarkdown, runAddedDamageAudit } from './lib/audit-added-damage-segments.mjs'

function writeAtomic(path, content) {
  mkdirSync(dirname(path), { recursive: true })
  const temporary = path + '.tmp-' + process.pid
  writeFileSync(temporary, content)
  renameSync(temporary, path)
}
const sha256 = value => createHash('sha256').update(value).digest('hex')

export function main(argv = process.argv.slice(2)) {
  if (argv.some(arg => !['--check'].includes(arg))) throw new Error('只支持 [--check]')
  const root = process.cwd()
  const audit = runAddedDamageAudit({ root })
  const json = JSON.stringify(audit, null, 2) + '\n'
  const markdown = renderAddedDamageMarkdown(audit)
  const jsonPath = resolve(root, '.zc/reconcile/added-damage-segments.json')
  const markdownPath = resolve(root, 'docs/replay-reports/added-damage-segments.md')
  writeAtomic(jsonPath, json)
  writeAtomic(markdownPath, markdown)
  const s = audit.scope
  console.log('added-damage-segments: agents=' + s.agentsScanned + ' groups=' + s.groups + ' addedCandidates=' + s.addedCandidates + ' incomparable=' + s.incomparable)
  console.log('classifications=' + JSON.stringify(audit.classificationCounts))
  console.log('counterexamples=' + JSON.stringify(audit.counterexamples))
  console.log('1341008: stateChannels=' + audit.check.coveredStateChannels + '/14 about1102=' + audit.check.coveredAbout1102 + '/2 ok=' + audit.check.ok)
  console.log('jsonSha256=' + sha256(json) + ' markdownSha256=' + sha256(markdown))
  for (const failure of audit.check.failures) console.error('FAIL ' + failure)
  return argv.includes('--check') && !audit.check.ok ? 1 : 0
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { process.exitCode = main() }
  catch (error) { console.error(error instanceof Error ? error.stack : error); process.exitCode = 1 }
}
