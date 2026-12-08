/**
 * 有序版本持续线 → 现有 Workbench SeriesSpec / WorkBenchVariable 的纯 adapter。
 *
 * 深度集中在这一处：版本排序、首次 UP、base+override、显式缺失、来源追踪、
 * 每版深拷与同版多系列都在这里完成。调用方仍只运行 computeWorkbenchFreeCompare；
 * 本模块不读指标、不求值，也不包含角色/生态位特判。
 *
 * @fact ui:人工记录板/版本持续线 口径: X为versionTimeline有序版本（上下半折叠）；锚角色首次UP前=null；base与显式override独立，未覆盖版本继承最近前态，显式missing持续断线至下一显式场景；生态位仅metadata | 据 用户@2026-12-06 P5版本持续线语义·复核@2026-12-08 | 验 src/composables/__tests__/versionScenarioLines.test.ts | 锚 src/composables/versionScenarioLines.ts#adaptVersionScenarioLines | 信 确认
 * ⟳复核: versionTimeline折叠/首次UP、base/override继承、显式missing或niche用途变化时，重跑有序版本持续线测试，保持UP前null、前态继承与持续断线 | 到期 2027-03-31
 */
import {
  releaseNodeOf as timelineReleaseNodeOf,
  VERSION_NODES,
  type VersionNode,
} from '@/data/versionTimeline'
import type { BoardPoint, ReleaseAxis } from '@/composables/manualBoard'
import { latestReleaseNodeOf, membersOf } from '@/composables/manualBoard'
import { manualBoardSeriesSpec } from '@/composables/manualBoardDataset'
import {
  EMPTY_SERIES_SPEC,
  type SeriesSpec,
  type WorkBenchVariable,
  type WorkbenchScenario,
} from '@/composables/freeCompare/axes'
import {
  cloneVersionScenarioLine,
  cloneVersionScenarioValue,
  type VersionScenarioAnchor,
  type VersionScenarioLineConfig,
  type VersionScenarioOverride,
} from '@/composables/versionScenarioLineConfig'

export interface VersionScenarioAdapterOptions {
  nodes?: readonly VersionNode[]
  releaseNodeOf?: (agentId: string) => string | null
}

export interface VersionUpProvenance {
  agentId: string
  nodeId: string | null
  versionId: string | null
  status: 'known' | 'unknown'
  source: 'versionTimeline'
}

export type VersionScenarioCellStatus =
  | 'before-up'
  | 'unknown-up'
  | 'missing'
  | 'base'
  | 'override'
  | 'inherited'

export interface VersionScenarioEffectiveCell {
  versionId: string
  label: string
  status: VersionScenarioCellStatus
  /** base/override 为自身版本；inherited 为最近显式场景版本；其余为 null。 */
  sourceVersionId: string | null
  sourcePointId?: string
  sourceLabel?: string
  members: string[]
  scenario: WorkbenchScenario | null
  reason: string
}

export interface ResolvedVersionScenarioLine {
  id: string
  label: string
  niche: string
  anchorAgentId: string
  up: VersionUpProvenance
  cells: VersionScenarioEffectiveCell[]
  spec: SeriesSpec
}

export interface VersionScenarioSchedule {
  variable: WorkBenchVariable
  scenes: SeriesSpec[]
  lines: ResolvedVersionScenarioLine[]
  issues: string[]
}

interface VersionOption {
  id: string
  label: string
  nodeIndex: number
}

interface ActiveScenario {
  scenario: WorkbenchScenario
  sourceVersionId: string
  sourcePointId?: string
  sourceLabel?: string
}

function orderedVersions(nodes: readonly VersionNode[]): VersionOption[] {
  const out: VersionOption[] = []
  const seen = new Set<string>()
  nodes.forEach((node, nodeIndex) => {
    if (seen.has(node.version)) return
    seen.add(node.version)
    out.push({ id: node.version, label: node.version, nodeIndex })
  })
  return out
}

function teamOfScenario(scenario: WorkbenchScenario | null): string[] {
  if (!scenario) return []
  const team = scenario.scene.delta.team ?? scenario.scene.base.team
  if (!Array.isArray(team)) return []
  return team.flatMap(member => {
    if (!member || typeof member !== 'object') return []
    const agentId = (member as { agentId?: unknown }).agentId
    return typeof agentId === 'string' && agentId ? [agentId] : []
  })
}

function activate(
  versionId: string,
  anchor: VersionScenarioAnchor | null,
): ActiveScenario | null {
  if (!anchor) return null
  return {
    scenario: cloneVersionScenarioValue(anchor.scenario),
    sourceVersionId: versionId,
    ...(anchor.sourcePointId ? { sourcePointId: anchor.sourcePointId } : {}),
    ...(anchor.sourceLabel ? { sourceLabel: anchor.sourceLabel } : {}),
  }
}

function overrideAnchor(override: VersionScenarioOverride): VersionScenarioAnchor | null {
  return override.kind === 'scenario' ? override : null
}

function upOf(
  line: VersionScenarioLineConfig,
  nodes: readonly VersionNode[],
  releaseNodeOf: (agentId: string) => string | null,
): VersionUpProvenance {
  const nodeId = releaseNodeOf(line.anchorAgentId)
  const node = nodeId ? nodes.find(row => row.id === nodeId) : undefined
  return node
    ? { agentId: line.anchorAgentId, nodeId: node.id, versionId: node.version, status: 'known', source: 'versionTimeline' }
    : { agentId: line.anchorAgentId, nodeId: null, versionId: null, status: 'unknown', source: 'versionTimeline' }
}

/** 唯一主接口：一次给出 Worker 求值、图表和逐版来源表所需的全部纯数据。 */
export function adaptVersionScenarioLines(
  input: readonly VersionScenarioLineConfig[],
  options: VersionScenarioAdapterOptions = {},
): VersionScenarioSchedule {
  const nodes = options.nodes ?? VERSION_NODES
  const releaseNodeOf = options.releaseNodeOf ?? ((agentId: string) => timelineReleaseNodeOf(agentId))
  const versions = orderedVersions(nodes)
  const variable: WorkBenchVariable = {
    id: 'orderedGameVersion',
    label: '有序版本',
    kind: 'scenario',
    options: versions.map(({ id, label }) => ({ id, label })),
  }
  const issues: string[] = []
  const lines = input.map(rawLine => {
    const line = cloneVersionScenarioLine(rawLine)
    const up = upOf(line, nodes, releaseNodeOf)
    const upVersionIndex = up.versionId ? versions.findIndex(row => row.id === up.versionId) : -1
    if (up.status === 'unknown' || upVersionIndex < 0) {
      issues.push(`${line.label}：锚角色 ${line.anchorAgentId} 首次 UP 未收录，需录入 versionTimeline；不猜起点`)
    }
    const baseVersionId = line.baseVersionId || up.versionId || ''
    if (baseVersionId && !versions.some(row => row.id === baseVersionId)) {
      issues.push(`${line.label}：起始场景版本 ${baseVersionId} 未收录，需录入；该 base 不应用`)
    }
    for (const versionId of Object.keys(line.overrides)) {
      if (!versions.some(row => row.id === versionId)) {
        issues.push(`${line.label}：覆盖版本 ${versionId} 未收录，需录入；该覆盖不应用`)
      }
    }

    let active: ActiveScenario | null = null
    let missingReason = '需录入场景'
    const scenarioMap: Record<string, WorkbenchScenario> = {}
    const cells = versions.map((version, versionIndex): VersionScenarioEffectiveCell => {
      const common = { versionId: version.id, label: version.label, members: [] as string[] }
      if (up.status === 'unknown' || upVersionIndex < 0) {
        return { ...common, status: 'unknown-up', sourceVersionId: null, scenario: null, reason: '首次 UP 未知，需录入' }
      }
      if (versionIndex < upVersionIndex) {
        return { ...common, status: 'before-up', sourceVersionId: null, scenario: null, reason: `${up.nodeId} 首次 UP 前，非 0` }
      }

      let explicit: 'base' | 'override' | 'missing' | null = null
      if (version.id === baseVersionId && versions.some(row => row.id === baseVersionId)) {
        active = activate(version.id, line.base)
        explicit = line.base ? 'base' : 'missing'
        missingReason = line.base ? '需录入场景' : '起始场景未录入'
      }
      const override = line.overrides[version.id]
      if (override) {
        active = activate(version.id, overrideAnchor(override))
        explicit = override.kind === 'scenario' ? 'override' : 'missing'
        missingReason = override.kind === 'missing' ? (override.reason ?? '该版本显式标记缺场景') : '需录入场景'
      }

      if (!active) {
        return { ...common, status: 'missing', sourceVersionId: null, scenario: null, reason: missingReason }
      }
      const current = active
      const status = explicit === 'base' || explicit === 'override' ? explicit : 'inherited'
      const scenario = cloneVersionScenarioValue(current.scenario)
      scenarioMap[version.id] = scenario
      return {
        ...common,
        status,
        sourceVersionId: current.sourceVersionId,
        ...(current.sourcePointId ? { sourcePointId: current.sourcePointId } : {}),
        ...(current.sourceLabel ? { sourceLabel: current.sourceLabel } : {}),
        members: teamOfScenario(scenario),
        scenario,
        reason: status === 'inherited'
          ? `继承 ${current.sourceVersionId} 的显式场景`
          : status === 'base' ? '起始 base 场景' : '该版本显式 override，独立生效',
      }
    })

    const firstMembers = cells.find(cell => cell.members.length > 0)?.members ?? []
    const spec: SeriesSpec = {
      id: line.id,
      label: line.label,
      kind: 'team',
      members: firstMembers,
      code: { ...EMPTY_SERIES_SPEC.code },
      scenario: scenarioMap,
      scenarioId: `version-line:${line.id}`,
      ...(line.base?.sourcePointId ? { sourcePointId: line.base.sourcePointId } : {}),
    }
    return { id: line.id, label: line.label, niche: line.niche, anchorAgentId: line.anchorAgentId, up, cells, spec }
  })
  return {
    variable,
    scenes: lines.map((line, index) => ({
      ...line.spec,
      lineStyle: index % 2 === 0 ? 'solid' : 'dashed',
      pointShape: index % 2 === 0 ? 'circle' : 'diamond',
    })),
    lines,
    issues,
  }
}

/** 从既有完整记录点创建可持久化线；点版本只决定 base 落点，持续线起点仍取锚角色首次 UP。 */
export function versionScenarioLineFromPoint(
  point: BoardPoint,
  identity: { id: string; label?: string; niche?: string; anchorAgentId?: string; baseVersionId?: string },
  options: VersionScenarioAdapterOptions = {},
): VersionScenarioLineConfig {
  const nodes = options.nodes ?? VERSION_NODES
  const releaseNodeOf = options.releaseNodeOf ?? ((agentId: string) => timelineReleaseNodeOf(agentId))
  const axis: ReleaseAxis = { nodeIndexOf: id => nodes.findIndex(node => node.id === id), releaseNodeOf }
  const rawPointNode = point.versionNodeId.trim()
  const explicitNode = rawPointNode && nodes.some(node => node.id === rawPointNode) ? rawPointNode : null
  const resolvedNode = rawPointNode ? explicitNode : latestReleaseNodeOf(membersOf(point), axis)
  const baseVersionId = identity.baseVersionId ?? (rawPointNode && !resolvedNode
    ? rawPointNode
    : resolvedNode ? nodes.find(node => node.id === resolvedNode)?.version ?? '' : '')
  const spec = manualBoardSeriesSpec(point)
  let scenario: WorkbenchScenario | undefined
  if (spec.scenario) {
    const single = spec.scenario as WorkbenchScenario
    scenario = single.scene && typeof single.scene === 'object' && 'base' in single.scene && 'delta' in single.scene
      ? single
      : Object.values(spec.scenario as Record<string, WorkbenchScenario>)[0]
  }
  return {
    id: identity.id,
    label: identity.label?.trim() || point.label || point.id,
    niche: identity.niche?.trim() ?? '',
    anchorAgentId: identity.anchorAgentId?.trim() || point.mainAgentId,
    baseVersionId,
    base: scenario ? { scenario: cloneVersionScenarioValue(scenario), sourcePointId: point.id, sourceLabel: point.label || point.id } : null,
    overrides: {},
  }
}

/** 供页面编辑后覆盖一个版本；undefined 表示恢复继承，null 表示显式缺失。 */
export function withVersionScenarioOverride(
  line: VersionScenarioLineConfig,
  versionId: string,
  value: VersionScenarioAnchor | null | undefined,
): VersionScenarioLineConfig {
  const next = cloneVersionScenarioLine(line)
  if (value === undefined) delete next.overrides[versionId]
  else if (value === null) next.overrides[versionId] = { kind: 'missing', reason: '用户标记需录入' }
  else next.overrides[versionId] = { kind: 'scenario', ...cloneVersionScenarioValue(value) }
  return next
}
