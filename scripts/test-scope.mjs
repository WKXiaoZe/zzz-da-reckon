#!/usr/bin/env node
/** Run only explicitly selected Vitest files from this repository. */
import { realpathSync, statSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export function resolveTestFiles(args, root = ROOT) {
  if (args.length === 0) throw new Error('至少传入一个测试文件，例如 npm run test:scope -- src/path/to/file.test.ts')
  const files = new Set()
  const realRoot = realpathSync(root)
  for (const arg of args) {
    const absolute = resolve(root, arg)
    const rel = relative(root, absolute)
    if (!rel || rel.startsWith('..' + sep) || isAbsolute(rel)) {
      throw new Error('测试路径必须位于仓库内：' + arg)
    }
    const normalized = rel.split(sep).join('/')
    if (!normalized.startsWith('src/') || !normalized.endsWith('.test.ts')) {
      throw new Error('路径必须是 src/ 下的 *.test.ts 文件：' + arg)
    }
    const stat = statSync(absolute, { throwIfNoEntry: false })
    if (!stat?.isFile()) throw new Error('测试文件不存在：' + arg)
    if (realpathSync(absolute) !== resolve(realRoot, rel)) {
      throw new Error('请使用测试文件的实际路径：' + arg)
    }
    files.add(normalized)
  }
  return [...files]
}

async function main(args) {
  let files
  try {
    files = resolveTestFiles(args)
  } catch (error) {
    console.error('test:scope: ' + error.message)
    return 2
  }
  // Vitest 的位置参数是子串过滤。include 使用转义后的完整路径匹配。
  const include = files.map(file => file.replace(/[\\*?()[\]{}!]/g, '\\$&'))
  try {
    const { startVitest } = await import('vitest/node')
    await startVitest('test', [], { root: ROOT, watch: false, include })
    return process.exitCode ?? 0
  } catch (error) {
    console.error('test:scope: ' + error.message)
    return 1
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2))
}
