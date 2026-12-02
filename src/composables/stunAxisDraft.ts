import type { StunAxis } from '@/types/resource'
import { BOSS_ENTRY_ANOMALY_OPTIONS } from '@/data/bossEntryAnomalyOptions'
import { canonicalizeAxis } from '@/utils/axisOrder'

/**
 * 手动捏轴工作区缓存；configStore 仍是运行期唯一数据源，这里只负责刷新恢复。
 * @fact ui:捏轴页/工作区缓存 口径: 手动轴运行态只住 configStore；localStorage 按队伍键保存轴、开关与当前轴，页面挂载只在空手动轴且无方案时恢复，跨页返回不覆盖内存现场；六属性白名单排除流明 | 据 用户@2026-11-30（查倍率表后回来继续捏轴） | 验 src/composables/__tests__/stunAxisDraft.test.ts | 锚 src/composables/stunAxisDraft.ts#loadStunAxisDraft | 信 确认
 * ⟳复核: 若运行态迁出 configStore、草稿版本或队伍键变化，或流明纳入捏轴属性，复核恢复与内存现场不覆盖口径 | 到期 2027-06-30
 */
export const STUN_AXIS_DRAFT_STORAGE_KEY = 'zzz-stun-axis-workspace:v1'

export interface StunAxisWorkspaceDraft {
  version: 1
  teamKey: string
  axes: StunAxis[]
  useStunAxis: boolean
  autoYidhariAxis: boolean
  activeAxis: number
}

export function stunAxisTeamKey(team: ReadonlyArray<{ agentId?: string | null }>): string {
  return team.map(character => character.agentId || '-').join(':')
}

function finiteNumber(value: unknown, fallback = 0): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

function normalizeAxis(value: unknown): StunAxis | null {
  if (!value || typeof value !== 'object') return null
  const source = value as Partial<StunAxis>
  if (typeof source.name !== 'string' || !Array.isArray(source.actions)) return null
  const actions = source.actions.map(raw => {
    if (!raw || typeof raw !== 'object') return null
    const action = raw as StunAxis['actions'][number]
    if (!Number.isInteger(action.slot) || action.slot < 0 || action.slot > 2) return null
    if (typeof action.moveId !== 'string' || !action.moveId) return null
    if (!(finiteNumber(action.count) > 0)) return null
    return { ...action, count: finiteNumber(action.count), startTime: finiteNumber(action.startTime) }
  })
  if (actions.some(action => action === null)) return null

  const allowedElements = new Set(BOSS_ENTRY_ANOMALY_OPTIONS.filter(option => option.value > 0).map(option => option.element))
  const entryBars: Record<string, number> = {}
  for (const [element, raw] of Object.entries(source.entryBars ?? {})) {
    if (!allowedElements.has(element)) continue
    const value = finiteNumber(raw)
    if (value > 0) entryBars[element] = Math.min(100, value)
  }
  const entryAnomaly = Math.floor(finiteNumber(source.entryAnomaly))
  const validEntryAnomaly = BOSS_ENTRY_ANOMALY_OPTIONS.some(option => option.value === entryAnomaly)
  const entryGash = Math.max(0, finiteNumber(source.entryGash))
  const axis: StunAxis = {
    ...source,
    name: source.name,
    actions: actions as StunAxis['actions'],
    entryAnomaly: validEntryAnomaly && entryAnomaly > 0 ? entryAnomaly : undefined,
    entryBars: Object.keys(entryBars).length > 0 ? entryBars : undefined,
    entryGash: entryGash > 0 ? entryGash : undefined,
  }
  return canonicalizeAxis(axis)
}

export function parseStunAxisDraft(raw: string | null, teamKey: string): StunAxisWorkspaceDraft | null {
  if (!raw) return null
  try {
    const value = JSON.parse(raw) as Partial<StunAxisWorkspaceDraft>
    if (value.version !== 1 || value.teamKey !== teamKey || !Array.isArray(value.axes)) return null
    const axes = value.axes.map(normalizeAxis)
    if (axes.some(axis => axis === null)) return null
    const validAxes = axes as StunAxis[]
    const requestedActive = Math.max(0, Math.floor(finiteNumber(value.activeAxis)))
    return {
      version: 1,
      teamKey,
      axes: validAxes,
      useStunAxis: value.useStunAxis === true,
      autoYidhariAxis: value.autoYidhariAxis === true,
      activeAxis: validAxes.length > 0 ? Math.min(requestedActive, validAxes.length - 1) : 0,
    }
  } catch {
    return null
  }
}

function browserStorage(): Storage | undefined {
  try { return typeof localStorage === 'undefined' ? undefined : localStorage } catch { return undefined }
}

export function loadStunAxisDraft(teamKey: string, storage: Storage | undefined = browserStorage()): StunAxisWorkspaceDraft | null {
  if (!storage) return null
  try { return parseStunAxisDraft(storage.getItem(STUN_AXIS_DRAFT_STORAGE_KEY), teamKey) } catch { return null }
}

export function saveStunAxisDraft(draft: StunAxisWorkspaceDraft, storage: Storage | undefined = browserStorage()): boolean {
  if (!storage) return false
  try {
    storage.setItem(STUN_AXIS_DRAFT_STORAGE_KEY, JSON.stringify(draft))
    return true
  } catch {
    return false
  }
}
