#!/usr/bin/env node
/**
 * 测试四环：**按需选择哪一圈**的单一事实源。
 *
 * ## 这版和 T186 版的区别（2026-11-04 换尺，读数为证）
 *
 * 旧版把 `CORE_EXCLUDES` **手写死**在源码里，并用一句话当判据：「单文件 ≥ `CORE_MAX_SECONDS`(20s)
 * ⇒ 出 core」。实测它**从来没被执行过**：
 * - `grep -rn 'CORE_MAX_SECONDS'` 全仓零引用（只有定义 + 一条 `≥` 断言）；
 * - 清单自 2026-10-18 之后再没量过 ⇒ core 里挂进 12 个 ≥20s 的新文件
 *   （`interactionSurface` 曾独占 core 墙钟 99.4%），反向也有 3 条早已 <20s 却仍被排除。
 *
 * 现在 **清单 = 数据派生的结果**，`scripts/lib/test-durations.json` 是唯一输入：
 * 逐文件实测秒数 → `seconds >= CORE_MAX_SECONDS && !invariant` 的自动出 core。
 * 换尺不改代码：重跑全量拿新的 `--reporter=json` 产物 → 更新那个 JSON → 环自动跟着变。
 *
 * ## 四环的**判据**（不是按时长拍脑袋，是按「这圈错了会不会漏」）
 *
 * | 环 | 何时跑 | 判据 |
 * |---|---|---|
 * | **core** | 用户明确要求时 | 跨切面不变量网 + 一切 <20s 的文件 |
 * | **fast** | 用户明确要求时 | core + 20~60s 那批（多队 × 多档的中等矩阵） |
 * | **full** | **每隔 2~3 天 / 合并前 / CI** | curve 之外的全库扫描与数值快照 |
 * | **curve** | 改难度曲线相关代码时 | 13 个难度曲线族测试的专属环 |
 * | **optIn** | 用户明确要求快照对拍时 | timeGolden / timeFillRatchet，唯一运行入口 |
 *
 * ⚠ core ⊂ fast ⊂ full，且 full ∪ curve ∪ optIn = 全部测试（`check-guards` 判据 32 断言）。
 *
 * ## 日常按需口径
 *
 * 日常默认用 `npm run test:scope -- <触达测试文件…>` 跑明确的触达文件。
 * 四个默认环仍是显式分层入口；快照另有 optIn 显式入口，`advise` 只提示改动性质。
 *
 * ## 用法
 *
 * ```bash
 * node scripts/test-ring.mjs core       # 核心环（用户明确要求时）
 * node scripts/test-ring.mjs fast       # 快环（合并前）
 * node scripts/test-ring.mjs full       # 全量（curve 族除外）
 * node scripts/test-ring.mjs curve      # 难度曲线族专属环
 * node scripts/test-ring.mjs optIn      # timeGolden / timeFillRatchet（显式对拍）
 * node scripts/test-ring.mjs advise     # 按 git diff 提示「这次改动必须升到哪一环」
 * node scripts/test-ring.mjs excludes core   # 打印该环排除集（给 package.json / 棘轮读）
 * node scripts/test-ring.mjs measured   # 打印各环的实测 CPU / 文件数 / 最长文件（换尺后自检用）
 * ```
 */

import { execFileSync } from 'node:child_process'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { computeExclusionPaths, createDurationLookup, TEST_FILE_PATHS } from './lib/test-duration-keys.mjs'

// 四环 API 的公共接缝：测试与 sequencer 都从这里取路径身份与计时 lookup（单一来源）。
export { computeExclusionPaths, createDurationLookup, TEST_FILE_PATHS }

export const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))

/** 逐文件实测秒数的**唯一输入**（`scripts/gen-test-ring.mjs` 从全量 json 产物生成） */
const DURATIONS_FILE = join(ROOT, 'scripts', 'lib', 'test-durations.json')
const durationsDoc = JSON.parse(readFileSync(DURATIONS_FILE, 'utf8'))
/** 仓库相对路径（新格式）或唯一 basename（旧格式）→ 实测秒数。 */
export const MEASURED_SECONDS = durationsDoc.entries
export const MEASURED_AT = durationsDoc.measuredAt
export const MEASURED_HEAD = durationsDoc.measuredHead

/**
 * **核心环保留面**：哪怕它 ≥`CORE_MAX_SECONDS`，也因为它是「跨切面不变量网」而保留在 core 环。
 *
 * 入选判据（三条同时满足）：① 覆盖**维度**而不是某个功能点（全角色 × 命座 / 全预设 × 时间账这类矩阵）；
 * ② 它红了说明「别的地方也错了」，而不是「这个功能坏了」；③ 实测 ≤ 60s。
 *
 * ⚠ 改这张表等于改「core 环保留强度」，必须在提交说明里写清「砍掉/新增了哪条不变量」。
 * ⚠ 保留条目需有实测反例与理由（见各自 why），不是凭直觉留的。
 */
export const CORE_INVARIANTS = [
  {
    file: 'allAgentsSweep.test.ts',
    why: '全角色 × 命座 0/3/4/5/6 的全管线不变量（时间不溢出 / moveId 有效 / 次数非负 / 伤害有限 / C6>C0）——角色录入类改动的总网',
  },
  // timeGolden / timeFillRatchet 已于 2026-11-20 移出（用户裁决方案 B：保留测试与基线，不再作为回归网）
  {
    file: 'timeLedgerInvariants.test.ts',
    why: '账本绝对不变量（逐槽 Σ = 总账等）——前两者的前提，改了账本就必须看',
  },
]

/**
 * **core 的时长门槛**：单文件实测 ≥ 它且不在 `CORE_INVARIANTS` 里 ⇒ 出 core。
 * ⚠ 这个常量**现在真的被执行**（下面的 `CORE_EXCLUDES` 由它派生）；
 * 改它 = 改 core 环的保证强度，要同步重跑 `measured` 看墙钟。
 */
export const CORE_MAX_SECONDS = 20

/** **fast 的时长门槛**：core 之上继续砍 ≥ 它的那批（20~60s 的中等矩阵留在 fast）。 */
export const FAST_MAX_SECONDS = 60

/**
 * 难度曲线族的专属测试面；full 排除它们，curve 只运行它们。
 *
 * 入选判据（两条都要满足，别按「名字像曲线」收）：
 * ① 实测 ≥60s（= 高于 FAST_MAX_SECONDS，于是 fast 环本来就不跑它）；
 * ② 命中难度曲线/梯度管线。
 * 为什么卡 ①：环必须嵌套（excl(full) ⊆ excl(fast)），否则会出现「fast 跑得到、full 跑不到」
 * 的文件——那正是「摘出去 = 永远不跑」的形态。故 `axisFallbackReportCc457`（50s）**留在 full**。
 */
export const CURVE_FILES = [
  'difficultyCurve.test.ts', 'difficultyLadderBurnShard2.test.ts',
  'difficultyLadderBurnShard3.test.ts', 'difficultyLadderBurnShard0.test.ts',
  'difficultyLadderBurnShard1.test.ts', 'difficultyLadder.test.ts',
  'curveWorkerPool.test.ts', 'truncationCountDeduction.test.ts',
  'guaranteeLadderPosition.test.ts', 'interactionSurface.test.ts',
  'difficultyLadderBurnWitness.test.ts', 'curvePointPool.test.ts',
]
const CURVE_FILE_SET = new Set(CURVE_FILES)

/**
 * **opt-in 环（2026-11-20 用户裁决「方案 B」）**：保留测试与基线，但从 core / fast / full / curve
 * **全部移出**，只在用户明确要求时手动跑。
 *
 * 为什么（用户原话）：「你说的价值我是觉得没价值 看到队的伤害变了又如何呢 你记录老伤害和新伤害给谁看呢
 * 我几千次提交，要生产几千种算法并且冻结几千份计算结果给谁看呢」「选B，但我肯定很少跑，我没见到这个事情的价值，
 * 姑且保留但是不做吧」。
 *
 * 与 curve 环的区别：curve 是「改到那一族才跑」的**按改动触发**；这里是「**不再作为回归网**」，
 * 保留它只是为了将来想对账时还有工具。⇒ 判据 32 的并集口径改为 full ∪ curve ∪ optIn = 全部测试文件，
 * 且**optIn 文件不得出现在 full/curve 的保留面里**（防「说移出其实还在跑」）。
 */
export const OPT_IN_FILES = [
  'timeGolden.test.ts',
  'timeFillRatchet.test.ts',
]
const OPT_IN_FILE_SET = new Set(OPT_IN_FILES)

const INVARIANT_FILES = new Set(CORE_INVARIANTS.map(i => i.file))

function uniquePathsFor(names, allPaths = TEST_FILE_PATHS) {
  return names.map(name => {
    const matches = allPaths.filter(path => basename(path) === name)
    if (matches.length !== 1) throw new Error(name + ' 必须唯一对应一个现存测试路径，实际 ' + matches.length + ' 个')
    return matches[0]
  })
}

export const CURVE_PATHS = uniquePathsFor(CURVE_FILES)
export const OPT_IN_PATHS = uniquePathsFor(OPT_IN_FILES)
const INVARIANT_PATHS = uniquePathsFor([...INVARIANT_FILES])

const currentSecondsOf = createDurationLookup(TEST_FILE_PATHS, MEASURED_SECONDS)
const CORE_PATH_DETAILS = TEST_FILE_PATHS.map(path => ({ path, seconds: currentSecondsOf(path) })).filter(({ path, seconds }) => OPT_IN_PATHS.includes(path)
  || (!INVARIANT_PATHS.includes(path) && (seconds === undefined || seconds >= CORE_MAX_SECONDS)))
  .sort((a, b) => (b.seconds ?? -1) - (a.seconds ?? -1))
  .map(({ path, seconds }) => ({
    file: basename(path),
    seconds: seconds ?? null,
    why: OPT_IN_PATHS.includes(path)
      ? '仅在 optIn 环显式运行（方案 B）'
      : seconds === undefined
        ? '无可靠路径级耗时（未知或 basename 重名），fail-closed 出 core/fast'
        : '实测 ' + seconds + 's ≥ 门槛 ' + CORE_MAX_SECONDS + 's（' + MEASURED_AT + ' @' + MEASURED_HEAD + '）',
  }))

/** 旧 basename 兼容视图；真实运行一律走 exclusionPathsFor。 */
export const CORE_EXCLUDES = [...new Map(CORE_PATH_DETAILS.map(e => [e.file, e])).values()]

/**
 * **路径 → 必须升环**（`advise` 用）。这是「少跑」与「跑得对」的分界：
 * 砍掉的全库用例不是不重要，是**只在动到它的输入时才重要**。
 */
export const RING_ADVICE = [
  {
    ring: 'curve',
    match: /^src[\/]composables[\/](difficultyCurve|difficultyLadder|curveWorkerPool|curvePointPool|truncationCount)/,
    why: '难度曲线与梯度管线：专属 curve 环覆盖这一族测试',
  },
  {
    ring: 'full',
    match: /^src[\/](core[\/]|composables[\/](resourceCalc|useResourceCalc|convergence|damagePool|timeWeightAllocation))/,
    why: '计算路径 / 时间账：全库数值快照与全库扫描都在这一面',
  },
  {
    ring: 'full',
    match: /^(public[\/]static[\/]|src[\/]data[\/]|src[\/]specs[\/]|src[\/]mechanics[\/]agents[\/])/,
    why: '数值 / 数据 / 角色模块：全库 sweep 与 timeGolden 的输入变了',
  },
  {
    ring: 'full',
    match: /^(src[\/]scripts[\/]__tests__[\/]|scripts[\/]|src[\/]test[\/])/,
    why: '护栏 / 脚本本体：守卫自测（checkGuards.test.ts）与 zc 端到端在这一面',
  },
  {
    ring: 'fast',
    match: /^src[\/](views|components|composables[\/](charts|analysis))/,
    why: '展示层：check-tokens + UI 判据在 core，重型图表搜索在 fast',
  },
  {
    ring: 'fast',
    match: /^docs[\/](ENGINE_PIPELINE_GUIDE|AGENT_RECORDING_SOP|MECHANIC_PATTERNS|GAME_TERM_TO_CODE_FIELD)\.md$/,
    why: '四份方法文档：手册密度与 §4 条目预算的回归自测在 checkGuards.test.ts（core 排除）'
      + '——只改手册也必须跑到它，否则「改手册却触发不到手册判据」',
  },
]

/** 路径级主 API：真实 Vitest 参数与覆盖判据都使用它。 */
const DEFAULT_RING_OPTIONS = {
  allPaths: TEST_FILE_PATHS,
  durations: MEASURED_SECONDS,
  curvePaths: CURVE_PATHS,
  optInPaths: OPT_IN_PATHS,
  invariantPaths: INVARIANT_PATHS,
  coreMaxSeconds: CORE_MAX_SECONDS,
  fastMaxSeconds: FAST_MAX_SECONDS,
}

export function exclusionPathsFor(ring, options = DEFAULT_RING_OPTIONS) {
  return computeExclusionPaths(ring, options)
}

/** 旧 basename 兼容视图，仅供 check-guards 判据 32 等旧消费者。 */
export function excludesFor(ring, options) {
  return [...new Set(exclusionPathsFor(ring, options).map(path => basename(path)))]
}

/** 环 → 全部保留文件 / 已知 CPU 秒 / unknown-kept；未知不计 0 秒冒充实测。 */
export function measureRing(ring) {
  const excl = new Set(exclusionPathsFor(ring))
  const kept = TEST_FILE_PATHS.filter(path => !excl.has(path))
  const secondsOf = createDurationLookup(TEST_FILE_PATHS, MEASURED_SECONDS)
  const known = kept.map(file => ({ file, seconds: secondsOf(file) })).filter(x => x.seconds !== undefined)
  const seconds = known.reduce((sum, x) => sum + x.seconds, 0)
  let longest = { file: '', seconds: 0 }
  for (const x of known) if (x.seconds > longest.seconds) longest = x
  const unknownKept = kept.length - known.length
  return { seconds, files: kept.length, longest, unknown: unknownKept, unknownKept }
}

/** 环 → 保住多少文件 / 多少 CPU 秒（判据用；派生值，随 `test-durations.json` 自动更新） */
export const RING_MEASURED = {
  core: measureRing('core'),
  fast: measureRing('fast'),
  full: measureRing('full'),
  curve: measureRing('curve'),
  optIn: measureRing('optIn'),
}

/** vitest 命令行参数 */
export function vitestArgsFor(ring, options) {
  return exclusionPathsFor(ring, options).map(path => '--exclude=' + path)
}

/** 按改动路径给出「这次该跑到哪一环」（只提示，不阻断） */
export function adviseFor(changedPaths) {
  let need = 'core'
  const hits = []
  for (const p of changedPaths) {
    for (const rule of RING_ADVICE) {
      if (!rule.match.test(p)) continue
      hits.push({ path: p, ring: rule.ring, why: rule.why })
      const rank = { core: 0, curve: 1, fast: 2, full: 3 }
      if (rank[rule.ring] > rank[need]) need = rule.ring
    }
  }
  return { ring: need, hits }
}

function main(argv) {
  const [cmd, arg, flag] = argv
  if (cmd === 'excludes') {
    const paths = flag === '--paths'
    console.log(JSON.stringify(paths ? exclusionPathsFor(arg ?? 'core') : excludesFor(arg ?? 'core'), null, 1))
    return 0
  }
  if (cmd === 'measured') {
    const fmt = r => r.files + ' 文件 / ' + Math.round(r.seconds) + 's 已知 CPU / unknown-kept '
      + r.unknownKept + ' / 最长 ' + r.longest.seconds + 's（' + r.longest.file + '）'
    for (const ring of ['core', 'fast', 'full', 'curve', 'optIn']) console.log(ring.padEnd(5) + ' ' + fmt(RING_MEASURED[ring]))
    console.log('（实测 ' + MEASURED_AT + ' @' + MEASURED_HEAD + '；输入 scripts/lib/test-durations.json）')
    return 0
  }
  if (cmd === 'advise') {
    const out = execFileSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' })
    const paths = out.split('\n').filter(Boolean).map(l => l.slice(3).trim())
    const { ring, hits } = adviseFor(paths)
    console.log('建议环：' + ring + '（改了 ' + paths.length + ' 个文件）')
    for (const h of hits.slice(0, 8)) console.log('  ' + h.path + ' → 需 ' + h.ring + '：' + h.why)
    if (ring === 'core') console.log('  （没有命中升环规则，日常继续按触达文件运行）')
    return 0
  }
  if (cmd === 'core' || cmd === 'fast' || cmd === 'full' || cmd === 'curve' || cmd === 'optIn') {
    const args = ['vitest', 'run', ...vitestArgsFor(cmd)]
    execFileSync('npx', args, { cwd: ROOT, stdio: 'inherit' })
    return 0
  }
  console.error('用法：node scripts/test-ring.mjs <core|fast|full|curve|optIn|advise|measured|excludes <ring>>')
  return 2
}

if (process.argv[1] && process.argv[1].endsWith('test-ring.mjs')) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (e) {
    console.error(String(e?.message ?? e))
    process.exitCode = 1
  }
}
