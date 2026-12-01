import { readdirSync } from 'node:fs'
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

function allTestFiles() {
  const out = []
  const walk = dir => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (entry.name.endsWith('.test.ts')) out.push(normalizeTestPath(path))
    }
  }
  walk(join(ROOT, 'src'))
  return out.sort()
}

export const TEST_FILE_PATHS = allTestFiles()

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
