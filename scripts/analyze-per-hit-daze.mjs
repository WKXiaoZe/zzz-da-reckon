#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { parsePerHitCsv, summarizePerHitDaze } from './lib/per-hit-daze.mjs'

const path = process.argv[2]
if (!path) {
  console.error('用法: node scripts/analyze-per-hit-daze.mjs <per-hit-log.csv>')
  process.exit(1)
}
const rows = parsePerHitCsv(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
console.log(JSON.stringify(summarizePerHitDaze(rows), null, 2))
