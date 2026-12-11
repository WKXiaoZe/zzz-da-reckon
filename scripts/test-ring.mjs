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
 * ## 四环与 curve 内部分档的**判据**（不是按时长拍脑袋，是按「这圈错了会不会漏」）
 *
 * | 环 | 何时跑 | 判据 |
 * |---|---|---|
 * | **core** | 用户明确要求时 | 跨切面不变量网 + 一切 <20s 的文件 |
 * | **fast** | 用户明确要求时 | core + 20~60s 那批（多队 × 多档的中等矩阵） |
 * | **full** | 本地用户明确要求时 / CI | curve 之外的全库扫描与数值快照 |
 * | **curve** | 曲线相关改动且用户明确要求时 | `curve-test-manifest.json` 登记的曲线族专属环；静态覆盖全部登记件 |
 * | **curve-light** | 用户明确要求轻档曲线回归时 | curve 中实测 ≤1000s 且未被 manifest 显式标 heavy 的文件；heavy 不被隐式跳过 |
 * | **curve-heavy** | 明确要求重曲线回归时 | curve 中实测 >1000s / unknown / manifest 显式 heavy；unknown fail-closed |
 * | **optIn** | 用户明确要求快照对拍时 | timeGolden / timeFillRatchet，唯一运行入口 |
 *
 * ⚠ core ⊂ fast ⊂ full，且 full ∪ curve ∪ optIn = 全部测试（`check-guards` 判据 32 断言）。
 * `check:curve` 在 package.json 显式调用 `curve-light`；`verify` 与直接 `node … curve` 保持 manifest 全量出口。
 * `curve-light` 是显式轻档入口，`curve-heavy` / `curve --heavy` 只跑重档，`curve --all` 显式全量；没有 npm 生命周期隐式分叉。
 * `excludes curve` 与 `vitestArgsFor('curve')` 始终表示全量覆盖，供判据 32 与显式全量使用。全库 PROBE 文件由 manifest 显式归 heavy；curve / curve-heavy 执行时自动带 `PROBE_DIFF_FULL=1`。
 *
 * ## 日常按需口径
 *
 * 日常默认用 `npm run test:scope -- <触达测试文件…>` 跑明确的触达文件。
 * `advise` 显示完整覆盖，但仅为独立 scope 输出日常命令；curve（含 light）及其他受限测试仅在明确授权后执行。core 与不可识别角色的覆盖仍 fail-closed 到全 curve。
 *
 * ## 用法
 *
 * ```bash
 * node scripts/test-ring.mjs core       # 核心环（用户明确要求时）
 * node scripts/test-ring.mjs fast # 快环（用户明确要求时）
 * node scripts/test-ring.mjs full # 全量（curve 族除外；本地用户明确要求时）
 * node scripts/test-ring.mjs curve      # manifest 全量（verify / 明确要求时，别随手跑）
 * node scripts/test-ring.mjs curve-light # 显式 light 档（用户明确要求时）
 * node scripts/test-ring.mjs curve --all # 显式 manifest 全量
 * node scripts/test-ring.mjs curve-heavy # 仅重档（仅明确要求时）
 * node scripts/test-ring.mjs optIn      # timeGolden / timeFillRatchet（显式对拍）
 * node scripts/test-ring.mjs advise     # 按 git diff 提示环 + 精确曲线文件/档级
 * node scripts/test-ring.mjs advise --fixture <json> # 重放 changedPaths fixture（agent/presentation/core）
 * node scripts/test-ring.mjs advise --paths <path...> # 只分析明确传入的文件
 * node scripts/test-ring.mjs excludes core   # 打印该环排除集（给 package.json / 棘轮读）
 * node scripts/test-ring.mjs measured   # 打印各环的实测 CPU / 文件数 / 最长文件（换尺后自检用）
 * ```
 */

import { execFileSync } from 'node:child_process'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readdirSync, readFileSync } from 'node:fs'
import { computeExclusionPaths as computeBaseExclusionPaths, createDurationLookup, TEST_FILE_PATHS } from './lib/test-duration-keys.mjs'
import { computeGeneratorSha256, createVersionFingerprint, fingerprintManifest } from './gen-test-ring.mjs'

// 四环 API 的公共接缝：测试与 sequencer 都从这里取路径身份与计时 lookup（单一来源）。
export { createDurationLookup, TEST_FILE_PATHS }

export const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))

/** 逐文件实测秒数的**唯一输入**（`scripts/gen-test-ring.mjs` 从全量 json 产物生成） */
const DURATIONS_FILE = join(ROOT, 'scripts', 'lib', 'test-durations.json')
const durationsDoc = JSON.parse(readFileSync(DURATIONS_FILE, 'utf8'))
/** 逐路径 stale 不当新测量：保留旧秒数供审计，分档时按 unknown fail-closed。 */
const STALE_DURATION_ENTRIES = durationsDoc.staleEntries ?? {}
const UNMEASURED_DURATION_PATHS = durationsDoc.unmeasuredEntries ?? []
export const MEASURED_SECONDS = Object.fromEntries(Object.entries(durationsDoc.entries)
  .filter(([path]) => !Object.hasOwn(STALE_DURATION_ENTRIES, path)))
export const MEASURED_AT = durationsDoc.measuredAt
export const MEASURED_HEAD = durationsDoc.sourceHead ?? durationsDoc.measuredHead

/** curve 文件、agentId 覆盖与 pipeline 触达规则的单一事实源。 */
const CURVE_TEST_MANIFEST = JSON.parse(readFileSync(join(ROOT, 'scripts', 'lib', 'curve-test-manifest.json'), 'utf8'))
const CURVE_TEST_ENTRIES = CURVE_TEST_MANIFEST.tests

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
export const CURVE_FILES = CURVE_TEST_ENTRIES.filter(entry => entry.curve).map(entry => basename(entry.path))
const CURVE_FORCE_HEAVY_FILES = CURVE_TEST_ENTRIES.filter(entry => entry.curve && entry.tier === 'heavy').map(entry => basename(entry.path))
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
const CURVE_FORCE_HEAVY_PATHS = uniquePathsFor(CURVE_FORCE_HEAVY_FILES)
export const OPT_IN_PATHS = uniquePathsFor(OPT_IN_FILES)
const INVARIANT_PATHS = uniquePathsFor([...INVARIANT_FILES])

const currentSecondsOf = createDurationLookup(TEST_FILE_PATHS, MEASURED_SECONDS)

/** curve 的重档边界：严格 >1000s；无可靠计时的文件不得落入 light（fail-closed）。 */
export const CURVE_HEAVY_MIN_SECONDS = 1000

function curveTierPaths(allPaths, curvePaths, durations, forceHeavyPaths = []) {
  const secondsOf = createDurationLookup(allPaths, durations)
  const heavy = curvePaths.filter(path => {
    const seconds = secondsOf(path)
    return forceHeavyPaths.includes(path) || seconds === undefined || seconds > CURVE_HEAVY_MIN_SECONDS
  })
  const heavySet = new Set(heavy)
  return { heavy, light: curvePaths.filter(path => !heavySet.has(path)) }
}

const CURVE_TIERS = curveTierPaths(TEST_FILE_PATHS, CURVE_PATHS, MEASURED_SECONDS, CURVE_FORCE_HEAVY_PATHS)
export const CURVE_HEAVY_PATHS = CURVE_TIERS.heavy
export const CURVE_LIGHT_PATHS = CURVE_TIERS.light
export const CURVE_HEAVY_FILES = CURVE_HEAVY_PATHS.map(path => basename(path))
export const CURVE_LIGHT_FILES = CURVE_LIGHT_PATHS.map(path => basename(path))

/**
 * 在公共路径 API 上增加 curve 内部分档，不改动 lib 的四环基础算法。
 * heavy/light 的排除集都由同一份 curvePaths + durations 派生，避免手写第二份名单。
 */
export function computeExclusionPaths(ring, options) {
  if (ring !== 'curve-heavy' && ring !== 'curve-light') {
    const excluded = computeBaseExclusionPaths(ring, options)
    // 独立环不能因 PROBE 跳过读数 <60s 漏回 fast/core，破坏 full ⊃ fast ⊃ core。
    if (ring === 'core' || ring === 'fast') {
      return [...new Set([...excluded, ...options.curvePaths, ...options.optInPaths])].sort()
    }
    return excluded
  }
  const { allPaths, curvePaths, optInPaths, durations, forceHeavyPaths = [] } = options
  const tiers = curveTierPaths(allPaths, curvePaths, durations, forceHeavyPaths)
  const kept = new Set(ring === 'curve-heavy' ? tiers.heavy : tiers.light)
  return allPaths.filter(path => !kept.has(path) || optInPaths.includes(path))
}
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
    ring: 'fast',
    match: /^src[\/]composables[\/]difficultyCurveChart\.ts$/,
    why: '纯图表模型：只跑独立 scope 图表判据，不重跑计算搜索',
  },
  {
    ring: 'curve',
    match: /^src[\/](?:composables[\/]__tests__[\/]difficultyCurveFixture\.ts|test[\/](?:ladderBurnShard|burnCheckShards)\.ts)$/,
    why: '曲线共享夹具 / 燃烧分片 harness：按 manifest 精确重跑依赖文件',
  },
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
  forceHeavyPaths: CURVE_FORCE_HEAVY_PATHS,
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
  const rows = kept.map(file => ({ file, seconds: secondsOf(file) }))
  const known = rows.filter(x => x.seconds !== undefined)
  const unknownRows = rows.filter(x => x.seconds === undefined)
  const stale = unknownRows.filter(row => Object.hasOwn(STALE_DURATION_ENTRIES, row.file))
  const unmeasured = unknownRows.filter(row => UNMEASURED_DURATION_PATHS.includes(row.file))
  const seconds = known.reduce((sum, x) => sum + x.seconds, 0)
  let longest = { file: '', seconds: 0 }
  for (const x of known) if (x.seconds > longest.seconds) longest = x
  const unknownKept = kept.length - known.length
  return {
    seconds, files: kept.length, longest, unknown: unknownKept, unknownKept,
    stale: stale.length, unmeasured: unmeasured.length,
    noRecord: unknownKept - stale.length - unmeasured.length,
  }
}

/** 纯版本对拍：仅提交实测表/文档不算源码漂移；实质源码或生成器/manifest 变化必须 stale。 */
export function resolveDurationFreshness(document, { currentHead, sourceChanged = false, generatorSha256, manifestSha256 }) {
  const effectiveSourceHead = !sourceChanged && document.sourceHead ? document.sourceHead : currentHead
  const currentVersionFingerprint = createVersionFingerprint({
    sourceHead: effectiveSourceHead, generatorSha256, manifestSha256,
  })
  const reasons = []
  if (document.schemaVersion !== 2 || !document.sourceHead || !document.versionFingerprint) reasons.push('legacy-schema')
  if (document.sourceHead !== currentHead && sourceChanged) reasons.push('source-head')
  if (document.generatorSha256 !== generatorSha256) reasons.push('generator')
  if (document.manifestSha256 !== manifestSha256) reasons.push('manifest')
  if (document.versionFingerprint !== currentVersionFingerprint && !reasons.includes('legacy-schema')) reasons.push('fingerprint')
  return { stale: reasons.length > 0, reasons, effectiveSourceHead, currentVersionFingerprint }
}

function currentDurationFreshness() {
  const currentHead = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim()
  let sourceChanged = true
  if (durationsDoc.sourceHead) {
    try {
      execFileSync('git', ['merge-base', '--is-ancestor', durationsDoc.sourceHead, currentHead], { cwd: ROOT, stdio: 'ignore' })
      const diff = execFileSync('git', [
        'diff', '--name-only', durationsDoc.sourceHead + '..' + currentHead, '--', '.',
        ':!docs', ':!.claude', ':!docs-local', ':!AGENTS.md', ':!scripts/lib/test-durations.json',
      ], { cwd: ROOT, encoding: 'utf8' }).trim()
      sourceChanged = diff.length > 0
    } catch {
      sourceChanged = true
    }
  }
  return resolveDurationFreshness(durationsDoc, {
    currentHead, sourceChanged,
    generatorSha256: computeGeneratorSha256(),
    manifestSha256: fingerprintManifest(TEST_FILE_PATHS),
  })
}

/** 环 → 保住多少文件 / 多少 CPU 秒（判据用；派生值，随 `test-durations.json` 自动更新） */
export const RING_MEASURED = {
  core: measureRing('core'),
  fast: measureRing('fast'),
  full: measureRing('full'),
  curve: measureRing('curve'),
  'curve-light': measureRing('curve-light'),
  'curve-heavy': measureRing('curve-heavy'),
  optIn: measureRing('optIn'),
}

/** vitest 命令行参数 */
export function vitestArgsFor(ring, options) {
  return exclusionPathsFor(ring, options).map(path => '--exclude=' + path)
}

/** 读取与燃烧分片相同的预设身份；只看选择所需字段，不加载 Vue/引擎。 */
let selectionPresetsCache
function selectionPresets() {
  if (selectionPresetsCache) return selectionPresetsCache
  const dir = join(ROOT, 'src', 'data', 'teamPresets')
  const rows = readdirSync(dir).filter(name => name.endsWith('.json')).flatMap(name => {
    const raw = JSON.parse(readFileSync(join(dir, name), 'utf8'))
    if (raw.disabled) return []
    const id = raw.id ?? name.slice(0, -5)
    const base = { id, name: raw.name ?? id, team: raw.team ?? [] }
    if (!Array.isArray(raw.variants) || raw.variants.length === 0) return [base]
    return raw.variants.map(variant => ({
      ...base, ...variant, id: id + '__' + variant.id, team: base.team,
      name: base.name + '·' + variant.name, variants: undefined,
    }))
  })
  selectionPresetsCache = rows.sort((a, b) => a.name.localeCompare(b.name))
  return selectionPresetsCache
}

function burnSelectionPresets(shard) {
  return selectionPresets().filter(p => Array.isArray(p.team) && p.team.length === 3).filter((_, i) => i % 4 === shard)
}

/** agent 模块 / spec / 单队预设 → agentId；识别不了角色模块时 fail-closed 到全 curve。 */
function agentIdsForChange(path) {
  const normalized = path.replaceAll('\\', '/')
  const spec = normalized.match(/^src[\/]specs[\/](\d{4}(?:v\d+)?)\.json$/)
  if (spec) return [spec[1]]
  try {
    if (/^src[\/]data[\/]teamPresets[\/][^/]+\.json$/.test(normalized)) {
      const raw = JSON.parse(readFileSync(join(ROOT, normalized), 'utf8'))
      return [...new Set((raw.team ?? []).map(String))]
    }
    if (/^src[\/]mechanics[\/]agents[\/][^/]+\.ts$/.test(normalized)) {
      const source = readFileSync(join(ROOT, normalized), 'utf8')
      const match = source.match(/const\s+[A-Z0-9_]*AGENT_ID\s*=\s*'(\d{4}(?:v\d+)?)'/)
      return match ? [match[1]] : []
    }
  } catch {
    return []
  }
  return []
}

/**
 * diff → 精确曲线文件与档级。agent 用 manifest 的预设覆盖和同一取模分片；
 * pipeline 未命中任何具体规则但属于 curve 源码时 fail-closed，绝不返回空覆盖假绿。
 */
export function selectCurveTests(changedPaths) {
  const selected = new Map()
  const add = (entry, reason) => {
    if (!entry) return
    const old = selected.get(entry.path)
    if (old) old.reasons.add(reason)
    else selected.set(entry.path, { entry, reasons: new Set([reason]) })
  }
  const byPath = path => CURVE_TEST_ENTRIES.find(entry => entry.path === path)
  const presetById = new Map(selectionPresets().map(p => [p.id, p]))
  for (const entry of CURVE_TEST_ENTRIES) {
    for (const presetId of entry.presets ?? []) {
      if (!presetById.has(presetId)) throw new Error('curve manifest 引用了不存在的 preset：' + presetId + '（' + entry.path + '）')
    }
  }
  const paths = changedPaths.map(path => path.replaceAll('\\', '/'))
  const agentIds = new Set(paths.flatMap(agentIdsForChange))
  for (const agentId of agentIds) {
    for (const entry of CURVE_TEST_ENTRIES) {
      if (entry.allPresets) add(entry, 'agent:' + agentId + ' / 全库')
      if ((entry.agentIds ?? []).includes(agentId)) add(entry, 'agent:' + agentId + ' / 自定义队伍')
      for (const presetId of entry.presets ?? []) {
        if ((presetById.get(presetId)?.team ?? []).includes(agentId)) add(entry, 'agent:' + agentId + ' / ' + presetId)
      }
      if (Number.isInteger(entry.shard) && burnSelectionPresets(entry.shard).some(p => p.team.includes(agentId))) {
        add(entry, 'agent:' + agentId + ' / burnShard' + entry.shard)
      }
    }
  }
  for (const path of paths) {
    add(byPath(path), '测试本体')
    for (const rule of CURVE_TEST_MANIFEST.rules) {
      if (!new RegExp(rule.match).test(path)) continue
      if (rule.tests.includes('*curve')) {
        for (const entry of CURVE_TEST_ENTRIES.filter(entry => entry.curve)) add(entry, 'pipeline:' + rule.id)
      } else {
        for (const testPath of rule.tests) add(byPath(testPath), 'pipeline:' + rule.id)
      }
    }
    if (/^src[\/]mechanics[\/]agents[\/][^/]+\.ts$/.test(path) && agentIdsForChange(path).length === 0) {
      for (const entry of CURVE_TEST_ENTRIES.filter(entry => entry.curve)) add(entry, 'agentId 无法识别，fail-closed')
    }
  }
  const files = CURVE_TEST_ENTRIES.filter(entry => selected.has(entry.path)).map(entry => {
    const tier = !entry.curve ? 'scope' : CURVE_FORCE_HEAVY_PATHS.includes(entry.path) || CURVE_HEAVY_PATHS.includes(entry.path) ? 'heavy' : 'light'
    return { path: entry.path, tier, env: entry.env ?? {}, reasons: [...selected.get(entry.path).reasons] }
  })
  const ring = files.some(file => file.tier === 'heavy') ? 'curve-heavy'
    : files.some(file => file.tier === 'light') ? 'curve-light'
    : files.length > 0 ? 'scope' : 'none'
  const curveCount = files.filter(file => file.tier !== 'scope').length
  // 保留程序化调用方的完整覆盖命令；CLI 展示层另按授权边界分组。
  return { ring, files, allCurve: curveCount === CURVE_PATHS.length && curveCount > 0, command: scopeCommand(files) }
}

function scopeCommand(files) {
  if (files.length === 0) return ''
  const env = Object.assign({}, ...files.map(file => file.env))
  const envPrefix = Object.entries(env).map(([key, value]) => key + '=' + value).join(' ')
  return (envPrefix ? envPrefix + ' ' : '') + 'npm run test:scope -- ' + files.map(file => file.path).join(' ')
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
  return { ring: need, hits, curve: selectCurveTests(changedPaths) }
}

/**
 * 执行入口与静态覆盖环的唯一映射：curve 不带 flag 恒为全量；轻量只能由显式命令/flag 选择。
 * 这条映射不用于 excludes（判据 32 仍读取完整的 curve 环）。
 */
export function executionRingFor(command, flag) {
  if (command === 'curve') {
    if (flag === undefined || flag === '--all') return 'curve'
    if (flag === '--light') return 'curve-light'
    if (flag === '--heavy') return 'curve-heavy'
    throw new Error('curve 只接受 --light、--heavy 或 --all')
  }
  if (command === 'curve-light' || command === 'curve-heavy') {
    if (flag !== undefined) throw new Error(command + ' 不接受额外 flag；需要全量请用 curve --all')
    return command
  }
  return command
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
      + r.unknownKept + (r.unknownKept > 0 ? '（stale ' + r.stale + ' / unmeasured ' + r.unmeasured
        + ' / no-record ' + r.noRecord + '）' : '')
      + ' / 最长 ' + r.longest.seconds + 's（' + r.longest.file + '）'
    for (const ring of ['core', 'fast', 'full', 'curve', 'curve-light', 'curve-heavy', 'optIn']) {
      console.log(ring.padEnd(11) + ' ' + fmt(RING_MEASURED[ring]))
    }
    const freshness = currentDurationFreshness()
    console.log('（实测 ' + MEASURED_AT + '；source HEAD ' + MEASURED_HEAD
      + '；输入 scripts/lib/test-durations.json）')
    console.log('版本指纹：' + (durationsDoc.versionFingerprint ?? 'legacy-missing')
      + '；generator sha256 ' + (durationsDoc.generatorSha256 ?? 'legacy-missing')
      + '；manifest sha256 ' + (durationsDoc.manifestSha256 ?? 'legacy-missing'))
    console.log(freshness.stale
      ? '⚠ STALE（' + freshness.reasons.join(',') + '）：所有已知秒数均为旧读数，仅显式保留。'
      : '版本指纹：fresh（source HEAD / generator / manifest 均未漂移）')
    for (const [path, detail] of Object.entries(STALE_DURATION_ENTRIES)) {
      console.log('  stale ' + path + '：保留 ' + detail.seconds + 's（' + detail.reason
        + ' @' + (detail.sourceHead ?? 'unknown') + '）')
    }
    for (const path of UNMEASURED_DURATION_PATHS) console.log('  unmeasured ' + path + '：无读数，不填 0')
    const freshSeconds = createDurationLookup(TEST_FILE_PATHS, MEASURED_SECONDS)
    for (const path of TEST_FILE_PATHS) {
      if (freshSeconds(path) === undefined && !Object.hasOwn(STALE_DURATION_ENTRIES, path)
        && !UNMEASURED_DURATION_PATHS.includes(path)) {
        console.log('  no-record ' + path + '：无读数，不填 0')
      }
    }
    return 0
  }
  if (cmd === 'advise') {
    let paths
    if (arg === '--fixture') {
      const fixture = JSON.parse(readFileSync(join(ROOT, flag ?? ''), 'utf8'))
      paths = fixture.changedPaths
      if (!Array.isArray(paths)) throw new Error('advise fixture 缺少 changedPaths 数组')
    } else if (arg === '--paths') {
      paths = argv.slice(2)
    } else {
      const out = execFileSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' })
      paths = out.split('\n').filter(Boolean).map(l => l.slice(3).trim())
    }
    const { ring, hits, curve } = adviseFor(paths)
    console.log('建议环：' + ring + '（改了 ' + paths.length + ' 个文件）')
    for (const h of hits.slice(0, 8)) console.log('  ' + h.path + ' → 需 ' + h.ring + '：' + h.why)
    if (curve.files.length > 0) {
      const heavy = curve.files.filter(file => file.tier === 'heavy').length
      const light = curve.files.filter(file => file.tier === 'light').length
      const scope = curve.files.filter(file => file.tier === 'scope').length
      console.log('曲线触达：' + curve.ring + '（heavy ' + heavy + ' / light ' + light + ' / scope ' + scope + '）')
      for (const file of curve.files) {
        const env = Object.entries(file.env).map(([key, value]) => key + '=' + value).join(' ')
        console.log('  [' + file.tier + '] ' + file.path + (env ? '（' + env + '）' : ''))
      }
    }
    console.log('建议环和文件档级仅表示覆盖；core / fast / full / curve（含 light）、heavy、optIn 均须用户明确授权。')
    const daily = []
    const restricted = []
    for (const file of curve.files) {
      // light 只是 curve 的成本分档，不是日常 scope 或运行授权。
      const group = file.tier === 'scope' && !OPT_IN_PATHS.includes(file.path) ? daily : restricted
      group.push(file)
    }
    if (daily.length > 0) console.log('日常触达：' + scopeCommand(daily))
    else console.log('日常范围：清单未匹配普通 scope；不代表已通过，可另行明确指定相关普通测试。')
    if (restricted.length > 0) console.log('明确授权后：' + scopeCommand(restricted))
    return 0
  }
  if (cmd === 'core' || cmd === 'fast' || cmd === 'full' || cmd === 'curve' || cmd === 'curve-light' || cmd === 'curve-heavy' || cmd === 'optIn') {
    const executionRing = executionRingFor(cmd, arg)
    if (executionRing === 'curve-light') {
      const light = RING_MEASURED['curve-light']
      console.error('提示：curve light 本次选中 ' + light.files + '/' + CURVE_PATHS.length
        + ' 件，估计 CPU ' + Math.round(light.seconds) + 's；heavy 请用 curve-heavy / curve --heavy，全量请用 curve --all。')
    }
    const args = ['vitest', 'run', ...vitestArgsFor(executionRing)]
    const env = { ...process.env }
    if (executionRing === 'curve' || executionRing === 'curve-heavy') env.PROBE_DIFF_FULL = '1'
    execFileSync('npx', args, { cwd: ROOT, stdio: 'inherit', env })
    return 0
  }
  console.error('用法：node scripts/test-ring.mjs <core|fast|full|curve [--light|--heavy|--all]|curve-light|curve-heavy|optIn|advise|measured|excludes <ring>>')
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
