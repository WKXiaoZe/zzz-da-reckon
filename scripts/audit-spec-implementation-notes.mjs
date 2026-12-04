#!/usr/bin/env node
/** 只读审计 spec「实现位置：」明确源码引用；weak 不是缺陷。 */
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { auditSpecImplementationNotes, hasSpecImplementationFailures } from './lib/spec-implementation-notes.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
try {
  const result = auditSpecImplementationNotes(root)
  if (args.includes('--json')) {
    console.log(JSON.stringify(result, null, 2))
  } else {
    console.log('spec 实现位置静态审计：' + JSON.stringify(result.summary))
    const failures = result.items.filter(item => item.status === 'missing-file' || item.status === 'missing-symbol')
    for (const item of failures) {
      console.log([item.status, item.specFile + item.jsonPath, item.reference, item.reason].join(' | '))
    }
    console.log('weak=' + result.summary.weak + ' 仅表示无法静态证明，不计失败；resolved 也不等于语义已实现。')
  }
  if (args.includes('--strict') && hasSpecImplementationFailures(result.items)) process.exitCode = 1
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(2)
}
