/**
 * 有序版本持续线的可持久化配置（纯数据、无 Vue / 引擎依赖）。
 *
 * base + overrides 是唯一事实源；逐版本完整场景由 versionScenarioLines adapter 解析。
 * 显式 missing 与“尚未录入”都表示 null，绝不把缺场景写成 0 或伪造场景。
 */
import type { WorkbenchScenario } from '@/composables/freeCompare/axes'

export interface VersionScenarioSource {
  sourcePointId?: string
  sourceLabel?: string
}

export interface VersionScenarioAnchor extends VersionScenarioSource {
  scenario: WorkbenchScenario
}

export type VersionScenarioOverride =
  | ({ kind: 'scenario' } & VersionScenarioAnchor)
  | { kind: 'missing'; reason?: string }

/** 生态位只用于筛选/分组，不参与排序、继承或任何角色特判。 */
export interface VersionScenarioLineConfig {
  id: string
  label: string
  niche: string
  /** 从该角色自己的首次 UP 版本开始；不使用潜能版本推迟持续线起点。 */
  anchorAgentId: string
  /** 空串 = 锚角色 UP 版本；显式版本允许“UP 已知但早期场景尚缺”的 null 前缀。 */
  baseVersionId: string
  base: VersionScenarioAnchor | null
  overrides: Record<string, VersionScenarioOverride>
}

export function cloneVersionScenarioValue<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(item => cloneVersionScenarioValue(item)) as T
  const out: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    out[key] = cloneVersionScenarioValue(item)
  }
  return out as T
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function scenarioValue(value: unknown): WorkbenchScenario | null {
  if (!isRecord(value) || !isRecord(value.scene)) return null
  const scene = value.scene
  if (!isRecord(scene.base) || !isRecord(scene.delta)) return null
  return cloneVersionScenarioValue(value) as unknown as WorkbenchScenario
}

function sourceValue(raw: Record<string, unknown>): VersionScenarioSource {
  return {
    ...(text(raw.sourcePointId) ? { sourcePointId: text(raw.sourcePointId) } : {}),
    ...(text(raw.sourceLabel) ? { sourceLabel: text(raw.sourceLabel) } : {}),
  }
}

function overrideValue(value: unknown): VersionScenarioOverride | null {
  if (!isRecord(value)) return null
  if (value.kind === 'missing') {
    return { kind: 'missing', ...(text(value.reason) ? { reason: text(value.reason) } : {}) }
  }
  if (value.kind !== 'scenario') return null
  const scenario = scenarioValue(value.scenario)
  if (!scenario) return { kind: 'missing', reason: '场景无效，需重新录入' }
  return { kind: 'scenario', scenario, ...sourceValue(value) }
}

/** 宽松读取本机旧数据；非法行丢弃，非法场景转成可见 missing，绝不静默猜一个场景。 */
export function normalizeVersionScenarioLines(raw: unknown): VersionScenarioLineConfig[] {
  if (!Array.isArray(raw)) return []
  const out: VersionScenarioLineConfig[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (!isRecord(item)) continue
    const id = text(item.id)
    const anchorAgentId = text(item.anchorAgentId)
    if (!id || !anchorAgentId || seen.has(id)) continue
    seen.add(id)
    let base: VersionScenarioAnchor | null = null
    if (isRecord(item.base)) {
      const scenario = scenarioValue(item.base.scenario)
      if (scenario) base = { scenario, ...sourceValue(item.base) }
    }
    const overrides: Record<string, VersionScenarioOverride> = {}
    if (isRecord(item.overrides)) {
      for (const [rawVersion, rawOverride] of Object.entries(item.overrides)) {
        const versionId = rawVersion.trim()
        const override = overrideValue(rawOverride)
        if (versionId && override) overrides[versionId] = override
      }
    }
    out.push({
      id,
      label: text(item.label) || id,
      niche: text(item.niche),
      anchorAgentId,
      baseVersionId: text(item.baseVersionId),
      base,
      overrides,
    })
  }
  return out
}

export function cloneVersionScenarioLine(line: VersionScenarioLineConfig): VersionScenarioLineConfig {
  return cloneVersionScenarioValue(line)
}
