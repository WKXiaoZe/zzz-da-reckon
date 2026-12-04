import { defineConfig } from 'vitest/config'
import { resolve } from 'node:path'
const ROOT = resolve(__dirname, '../../..')
export default defineConfig({
  resolve: { alias: { '@': resolve(ROOT, 'src') } },
  define: { __LOCAL_ASSET_URLS__: JSON.stringify([]) },
  test: {
    environment: 'node',
    include: [resolve(__dirname, 'probe.test.ts')],
    reporters: ['dot'],
    testTimeout: 120000,
    maxWorkers: 1,
  },
})
