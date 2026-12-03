#!/usr/bin/env node
/**
 * @zc-candidate replay-pack-readiness
 * 只经仓库 Vite 加载器调用 runReplayAdapter 的公共 API。
 */
import { fileURLToPath } from 'node:url'
import { closeTsModules, loadTsModule } from './lib/ts-modules.mjs'
import { mainReplayPackReadiness, USAGE } from './lib/replay-pack-readiness.mjs'

export { mainReplayPackReadiness as main, USAGE }

if (process.argv.includes('--help') || process.argv.includes('-h')) {
  console.log(USAGE)
} else {
  const root = fileURLToPath(new URL('..', import.meta.url))
  try {
    const adapterApi = await loadTsModule(root, '/src/composables/runReplayAdapter.ts')
    process.exitCode = mainReplayPackReadiness(process.argv.slice(2), { cwd: root, adapterApi })
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    console.error(USAGE)
    process.exitCode = 1
  } finally {
    await closeTsModules()
  }
}
