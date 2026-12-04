import { execFileSync } from 'node:child_process'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))))

/** 把绝对/相对测试路径规范成仓库相对 POSIX 路径；仓库外路径大声失败。 */
export function normalizeTestPath(filePath, root = ROOT) {
  const absolute = resolve(root, String(filePath))
  const rel = relative(root, absolute)
  if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) {
    throw new Error('测试路径必须位于仓库内：' + filePath)
  }
  return rel.split(sep).join('/')
}

/**
 * tracked + 非忽略 untracked 的唯一清单来源。-z 保留特殊文件名；--stage 让 gitlink 可被显式识别。
 * --exclude-standard 同时应用 .gitignore、.git/info/exclude 与全局 ignore，不递归扫描工作树。
 */
export const GIT_TEST_MANIFEST_ARGS = Object.freeze([
  'ls-files', '-z', '--stage', '--cached', '--others', '--exclude-standard', '--', 'src',
])

function manifestPath(rawPath) {
  if (typeof rawPath !== 'string' || rawPath.length === 0 || rawPath.startsWith('/')) {
    throw new Error('Invalid Git manifest path: ' + rawPath)
  }
  const normalized = rawPath.replace(/^\.\//, '')
  if (normalized.split('/').includes('..')) throw new Error('Git manifest path escapes repository: ' + rawPath)
  return normalized
}

function insideWorktree(path) {
  const parts = path.split('/')
  return parts.some((part, index) => part === '.zc' && parts[index + 1] === 'worktrees')
}

/**
 * 解析 git ls-files -z --stage --cached --others --exclude-standard 的输出。
 * tracked 是 mode/hash/stage<TAB>path，untracked 是裸 path。gitlink(160000) 及其构造内部路径均排除。
 */
export function parseGitTestManifest(output) {
  if (typeof output !== 'string') throw new Error('Git manifest output must be a string')
  const candidates = []
  const gitlinks = new Set()
  for (const record of output.split('\0')) {
    if (!record) continue
    const staged = /^(\d{6}) [0-9a-fA-F]{40,64} [0-3]\t([\s\S]+)$/.exec(record)
    const path = manifestPath(staged?.[2] ?? record)
    if (staged?.[1] === '160000') gitlinks.add(path)
    else candidates.push(path)
  }
  const links = [...gitlinks].sort()
  const paths = [...new Set(candidates.filter(path => {
    if (!path.startsWith('src/') || !path.endsWith('.test.ts') || insideWorktree(path)) return false
    return !links.some(link => path === link || path.startsWith(link + '/'))
  }))].sort()
  return { paths, gitlinks: links }
}

/** 可注入 execFile 的 Git 接缝；测试可核对参数，生产默认只起一次 git 子进程。 */
export function readGitTestManifest(root = ROOT, { execFile = execFileSync } = {}) {
  const output = execFile('git', [...GIT_TEST_MANIFEST_ARGS], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  return parseGitTestManifest(output)
}

export const TEST_FILE_PATHS = readGitTestManifest().paths

/**
 * 四环与调度器共用的计时 lookup。
 * 新 path 键精确命中；旧 basename 键只在当前仓库中唯一对应一个路径时可用，重名一律 unknown。
 */
export function createDurationLookup(allPaths, entries) {
  const paths = allPaths.map(p => normalizeTestPath(p))
  const byBasename = new Map()
  for (const path of paths) {
    const name = basename(path)
    byBasename.set(name, [...(byBasename.get(name) ?? []), path])
  }
  return filePath => {
    const bareName = !String(filePath).includes('/') && !String(filePath).includes('\\')
    const path = normalizeTestPath(filePath)
    const direct = entries[path]
    if (Number.isFinite(direct) && direct >= 0) return direct
    const candidates = byBasename.get(basename(path)) ?? []
    if (candidates.length !== 1 || (!bareName && candidates[0] !== path)) return undefined
    const legacy = entries[basename(path)]
    return Number.isFinite(legacy) && legacy >= 0 ? legacy : undefined
  }
}

export function computeExclusionPaths(ring, {
  allPaths, durations, curvePaths, optInPaths, invariantPaths, coreMaxSeconds, fastMaxSeconds,
}) {
  const secondsOf = createDurationLookup(allPaths, durations)
  const inSet = (list, p) => list.includes(p)
  if (ring === 'full') return [...new Set([...curvePaths, ...optInPaths])]
  if (ring === 'curve') return allPaths.filter(p => !inSet(curvePaths, p) || inSet(optInPaths, p))
  if (ring === 'optIn') return allPaths.filter(p => !inSet(optInPaths, p))
  if (ring !== 'core' && ring !== 'fast') throw new Error('未知环：' + ring)
  const max = ring === 'core' ? coreMaxSeconds : fastMaxSeconds
  return allPaths.filter(p => {
    if (inSet(optInPaths, p)) return true
    if (inSet(invariantPaths, p)) return false
    const s = secondsOf(p)
    return s === undefined || s >= max
  })
}
