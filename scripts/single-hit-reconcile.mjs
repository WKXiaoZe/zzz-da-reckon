#!/usr/bin/env node
import { main, USAGE } from './lib/single-hit-reconcile.mjs'

export { main, USAGE }

try {
  process.exitCode = main()
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  console.error(USAGE)
  process.exitCode = 1
}
