#!/usr/bin/env node
/** 用法: node scripts/replay-support-evidence.mjs '<combat-log.json>' [--output evidence.json] [--save-dir dir] */
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { deriveSupportReplayEvidence } from './lib/support-replay-evidence.mjs'

function sha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}
function candidate(path) {
  return { path, sha256: sha256(path), mtimeMs: statSync(path).mtimeMs }
}
function collectSaveCandidates(root) {
  const files = []
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.startsWith('USD_')) files.push(join(root, entry.name))
  }
  const backupDir = join(root, 'backups')
  try {
    for (const entry of readdirSync(backupDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.startsWith('USD_') && entry.name.endsWith('.bin')) files.push(join(backupDir, entry.name))
    }
  } catch { /* 没有 backups 目录时仍使用当前存档。 */ }
  return files.map(candidate)
}

const args = process.argv.slice(2)
const input = args[0]
if (!input) {
  console.error('usage: node scripts/replay-support-evidence.mjs <combat-log.json> [--output evidence.json] [--save-dir dir]')
  process.exit(2)
}
const outputIndex = args.indexOf('--output')
const saveDirIndex = args.indexOf('--save-dir')
const saveDir = saveDirIndex >= 0 ? args[saveDirIndex + 1] : process.env.COMBAT_SAVE_DIR || '/mnt/f/3.2/remielle/Persistent/LocalStorage'
let saves = []
try { saves = collectSaveCandidates(saveDir) } catch { /* 无本地存档时仍解码机制事件。 */ }
const log = JSON.parse(readFileSync(input, 'utf8'))
const evidence = deriveSupportReplayEvidence(log, saves)
const text = JSON.stringify(evidence, null, 2) + '\n'
if (outputIndex >= 0) writeFileSync(args[outputIndex + 1], text)
else process.stdout.write(text)
