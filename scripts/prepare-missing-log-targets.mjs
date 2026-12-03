#!/usr/bin/env node
/** @zc-candidate missing-log-targets */
import { mainPrepareMissingLogTargets, USAGE } from './lib/prepare-missing-log-targets.mjs'

try {
  process.exitCode = mainPrepareMissingLogTargets(process.argv.slice(2))
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  console.error(USAGE)
  process.exitCode = 1
}
