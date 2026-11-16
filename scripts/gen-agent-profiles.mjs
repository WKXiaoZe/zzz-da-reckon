#!/usr/bin/env node
/**
 * 六维静态产物生成器（脚本入口）。
 *
 * 引擎侧实现在 `src/test/agentProfilesGen.ts`（它 import 了 stores/composables，只能在 vite 的
 * SSR 管线下跑，不能直接 node 执行）——本文件只做两件事：
 *   ① 用 `lib/ts-modules.mjs` 起一个 middlewareMode 的 vite，把 TS 模块载进来（仓库既有先例，规则 11）；
 *   ② 落盘紧凑 JSON 并打印摘要。
 *
 * 用法：
 *   node scripts/gen-agent-profiles.mjs                 # 四个维度全量
 *   node scripts/gen-agent-profiles.mjs --dims=gold     # 只重算某维（其余沿用既有产物）
 *   node scripts/gen-agent-profiles.mjs --merge         # 增量：未重算的维度保留
 *   node scripts/gen-agent-profiles.mjs --agents=1091,1011
 *   # 分片并行（value 维是每卡一次规划，实测 247s/卡）：各片写自己的 --out，再一次性并入
 *   node scripts/gen-agent-profiles.mjs --dims=value --agents=<片内 id> --out=/tmp/v0.json
 *   node scripts/gen-agent-profiles.mjs --absorb=/tmp/v0.json,/tmp/v1.json --merge
 *
 * ⚠ 全量 attribute+gold+value 是分钟级（gold 每角色 7 次完整外层求值、value 是整次抽卡规划）。
 * 需要收窄就用 --dims / --agents；本脚本按规则「可能耗时的脚本禁止前台跑」也不该被前台长跑。
 */
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { closeTsModules, loadTsModule } from './lib/ts-modules.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

function argOf(name) {
  const hit = process.argv.find(a => a.startsWith(`--${name}=`))
  return hit ? hit.slice(name.length + 3) : null
}
const dimsArg = argOf('dims')
const agentsArg = argOf('agents')
const outArg = argOf('out')
const absorbArg = argOf('absorb')
const merge = process.argv.includes('--merge')
const absorb = absorbArg ? absorbArg.split(',').map(s => s.trim()).filter(Boolean) : null

const opts = {
  root,
  // 只给了 --absorb ⇒ 不跑引擎（dims 显式空数组），否则合并会把全量四维重算一遍
  ...(dimsArg ? { dims: dimsArg.split(',').map(s => s.trim()).filter(Boolean) } : absorb && !absorb.length ? {} : absorb ? { dims: [] } : {}),
  ...(agentsArg ? { agents: agentsArg.split(',').map(s => s.trim()).filter(Boolean) } : {}),
  ...(merge ? { merge: true } : {}),
  ...(outArg ? { outPath: outArg } : {}),
  ...(absorb ? { absorb } : {}),
}

try {
  const mod = await loadTsModule(root, '/src/test/agentProfilesGen.ts')
  const line = await mod.generateAgentProfiles(opts)
  console.log(line)
} finally {
  await closeTsModules()
}
