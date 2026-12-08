/**
 * 生产结果与复刻诊断共用的招式释放账本。
 * 只归集现有 executions / truncationCuts / damagePoolRows，不计算第二套伤害公式。
 */
import type {
  MoveReleaseConfigEvidence,
  MoveReleaseCountBook,
  MoveReleaseCountEvidence,
  MoveReleaseCountUnit,
  MoveReleaseDamageEvidence,
  MoveReleaseDamageRow,
  MoveReleaseEntry,
  MoveReleaseEvidenceStatus,
  MoveReleaseInvariantViolation,
  MoveReleaseLedger,
  MoveReleaseMode,
  MoveReleaseResourcePool,
  SkillExecution,
} from '@/types/resource'
import { moveFusionByMoveId } from '@/data/moveFusions'
import { EXTRA_EX_PLANS } from '@/data/exSpecialPlans'
import { EX_SPECIAL_RESOURCE_MOVES, routeMoveReleaseDamage, routeMoveReleaseDamageEvent } from '@/data/moveReleaseMappings'

export type { MoveReleaseDamageRow } from '@/types/resource'

export interface MoveReleaseCharacter {
  slot: number
  agentId: string
  executions: SkillExecution[]
  exSpecialCount?: number
  ultimateCount?: number
  chainCountTotal?: number
  exSpecialMoveId?: string
  ultimateMoveId?: string
  chainMoveId?: string
  freeChain?: number
  giftUltimateCount?: number
  giftChain?: number
}

export interface MoveReleaseTruncationCut {
  slot: number
  moveId: string
  countBefore: number
  countAfter: number
  cutSeconds?: number
}

export interface MoveReleaseResource {
  characters: MoveReleaseCharacter[]
  truncationCuts?: MoveReleaseTruncationCut[]
}

export interface ObservedMoveRelease {
  slot: number | null
  agentId: string | null
  /** 计算器 moveId；未解析时 null，不得用展示名代替。 */
  moveId: string | null
  /** 日志原始 skill id；与 moveId 分开保留。 */
  rawSkillId?: string | null
  /** 无真实 moveId 时的独立事件身份；不得借此伪造招式或释放次数。 */
  eventId?: string
  /** 引擎 occurrence 的唯一 releaseId；显式 aggregate 时则是观测自身的稳定身份。 */
  releaseId?: string
  /** summary 本身就是跨 occurrence 聚合证据；无此声明的重复 moveId 仍必须报 ambiguous。 */
  association?: 'aggregate'
  /** 原始 cast instanceId，只作观测身份留痕，不按预测次数分摊。 */
  instanceIds?: readonly string[]
  /** 原始观测数及其单位；hit/rowCall 不会进入 counts.final。 */
  count: number | null
  countUnit: MoveReleaseCountUnit
  /** 另有明确释放次数时填；否则 release/fusedRelease 的 count 才可充当释放次数。 */
  releaseCount?: number | null
  hitCount?: number | null
  damage: number | null
  source: string
  status?: MoveReleaseEvidenceStatus
}

export interface BuildMoveReleaseLedgerInput {
  mode: MoveReleaseMode
  resource: MoveReleaseResource
  damageRows: readonly MoveReleaseDamageRow[]
  observedReleases?: readonly ObservedMoveRelease[]
  configEvidence?: Partial<MoveReleaseConfigEvidence>
  /** 只有机制注册能证明无伤害时才填；缺省绝不把无映射行当 0 伤害。 */
  nonDamageReasons?: Readonly<Record<string, string>>
}

interface RoutedDamage {
  row: MoveReleaseDamageRow
  kind: 'generic-direct' | 'module-extra-direct'
}

const EPS = 1e-7

function known(value: number, source: string, scope: MoveReleaseCountEvidence['scope'] = 'release'): MoveReleaseCountEvidence {
  return { status: 'known', value, source, scope }
}

function unknown(source: string, status: MoveReleaseEvidenceStatus = 'unknown', scope: MoveReleaseCountEvidence['scope'] = 'unknown'): MoveReleaseCountEvidence {
  return { status, value: null, source, scope }
}

function close(a: number, b: number): boolean {
  return Math.abs(a - b) <= EPS * Math.max(1, Math.abs(a), Math.abs(b))
}

export function moveReleaseId(slot: number, moveId: string, occurrence: number): string {
  return 'slot:' + slot + ':move:' + moveId + ':occurrence:' + occurrence
}

type MoveReleaseIdentity = Pick<MoveReleaseEntry, 'slot' | 'agentId' | 'moveId'>

/** Structured tuple keeps slot + agent + move matching intact without delimiter ambiguity. */
function moveReleaseIdentityKey(identity: Readonly<MoveReleaseIdentity>): string {
  return JSON.stringify([identity.slot, identity.agentId, identity.moveId])
}

function indexExecutionEntries(entries: readonly MoveReleaseEntry[]): Map<string, MoveReleaseEntry[]> {
  const index = new Map<string, MoveReleaseEntry[]>()
  for (const entry of entries) {
    if (entry.releaseKind !== 'execution') continue
    const key = moveReleaseIdentityKey(entry)
    const group = index.get(key) ?? []
    group.push(entry)
    index.set(key, group)
  }
  return index
}

function emptyDamage(status: MoveReleaseDamageEvidence['mapping']['status'], kind: MoveReleaseDamageEvidence['mapping']['kind'], reason: string | null): MoveReleaseDamageEvidence {
  return {
    mapping: { status, kind, reason },
    damageRowIds: [],
    damageCount: null,
    totalDamage: status === 'nonDamage' ? 0 : null,
    perReleaseDamage: status === 'nonDamage' ? 0 : null,
    perSecondDamage: null,
    perHitDamage: null,
    multiplierPct: null,
    attributeRegion: null,
    attributeRegionBasis: status === 'nonDamage' ? 'release' : 'unknown',
    formulaEvidence: [],
    gaps: [],
  }
}

function unknownBook(source: string): MoveReleaseCountBook {
  return {
    supply: unknown(source),
    plan: unknown(source),
    beforeTruncation: unknown(source),
    final: unknown(source),
  }
}

function resourceIdentity(char: MoveReleaseCharacter, row: SkillExecution): { key: string | null; supply: MoveReleaseCountEvidence } {
  const absent = unknown('predicted:no-release-resource-field')
  if (row.source === 'gift' && row.category === 'chain') {
    return {
      key: 'slot:' + char.slot + ':giftChain',
      supply: char.giftChain == null ? absent : known(char.giftChain, 'predicted:giftChain', 'resourcePool'),
    }
  }
  if (row.source === 'gift' && row.category === 'ultimate') {
    return {
      key: 'slot:' + char.slot + ':giftUltimate',
      supply: char.giftUltimateCount == null ? absent : known(char.giftUltimateCount, 'predicted:giftUltimateCount', 'resourcePool'),
    }
  }
  const extra = (EXTRA_EX_PLANS[char.agentId] ?? []).some(plan => plan.moveId === row.moveId)
  if (extra) {
    return {
      key: 'slot:' + char.slot + ':extraEx:' + row.moveId,
      supply: char.exSpecialCount == null ? absent : known(char.exSpecialCount, 'predicted:exSpecialCount:grant', 'resourcePool'),
    }
  }
  const sharedEx = EX_SPECIAL_RESOURCE_MOVES[char.agentId]?.includes(row.moveId) ?? false
  if (char.exSpecialMoveId === row.moveId || sharedEx) {
    return {
      key: 'slot:' + char.slot + ':exSpecial',
      supply: char.exSpecialCount == null ? absent : known(char.exSpecialCount, 'predicted:exSpecialCount', 'resourcePool'),
    }
  }
  if (char.ultimateMoveId === row.moveId) {
    return {
      key: 'slot:' + char.slot + ':ultimate',
      supply: char.ultimateCount == null ? absent : known(char.ultimateCount, 'predicted:ultimateCount', 'resourcePool'),
    }
  }
  if (char.chainMoveId === row.moveId) {
    return {
      key: 'slot:' + char.slot + ':chain',
      supply: char.chainCountTotal == null ? absent : known(char.chainCountTotal, 'predicted:chainCountTotal', 'resourcePool'),
    }
  }
  return { key: null, supply: absent }
}

function predictedBook(
  char: MoveReleaseCharacter,
  row: SkillExecution,
  sameMoveCount: number,
  cuts: MoveReleaseTruncationCut[],
  resourceKey: string | null,
  supply: MoveReleaseCountEvidence,
): MoveReleaseCountBook {
  let before: MoveReleaseCountEvidence
  if (cuts.length === 0) {
    before = known(row.count, 'predicted:final-no-truncation-cut')
  } else if (cuts.length === 1 && sameMoveCount === 1) {
    before = known(cuts[0]!.countBefore, 'predicted:truncationCuts')
  } else if (cuts.length === sameMoveCount) {
    const index = sameMoveCount === 1 ? 0 : char.executions.filter(other => other.moveId === row.moveId).indexOf(row)
    before = known(cuts[index]!.countBefore, 'predicted:truncationCuts:occurrence')
  } else {
    before = unknown('predicted:truncationCuts:duplicate-move-lineage-missing', 'ambiguous')
  }
  return {
    supply,
    // 槽级资源供给不是每个变体的行级计划；pool 上另保留计划合计。
    plan: resourceKey ? unknown('predicted:release-plan-only-on-resource-pool') : unknown('predicted:no-release-plan-field'),
    beforeTruncation: before,
    final: known(row.count, 'predicted:final-execution'),
  }
}

/** 与 damagePoolDirect 的 skip 同源：dup 序号只在真正进入直伤池的行里递增；平A秒均行 count=0 也结算。 */
function damageEligibleExecution(row: SkillExecution): boolean {
  return (row.damageMultiplier ?? 0) > 0 && (row.count > 0 || row.totalTime > 0)
}

function countUnitOf(row: SkillExecution): MoveReleaseCountUnit {
  if (row.moveId === 'basic_attack') return 'second'
  return moveFusionByMoveId.has(row.moveId) ? 'fusedRelease' : 'release'
}

function makeConfigEvidence(input: BuildMoveReleaseLedgerInput): MoveReleaseConfigEvidence {
  const chars = [...input.resource.characters].sort((a, b) => a.slot - b.slot)
  return {
    battleId: input.configEvidence?.battleId ?? null,
    head: input.configEvidence?.head ?? null,
    teamOrder: input.configEvidence?.teamOrder ?? {
      status: 'known',
      value: chars.map(char => char.agentId),
      source: 'predicted:resource.characters',
    },
    cinemas: input.configEvidence?.cinemas ?? [],
    resistances: input.configEvidence?.resistances ?? {},
    sources: input.configEvidence?.sources ?? {},
  }
}

function mapDamage(rows: RoutedDamage[], entry: MoveReleaseEntry, exec: SkillExecution): MoveReleaseDamageEvidence {
  const damageRowIds = rows.map(item => item.row.id)
  const totalDamage = rows.reduce((sum, item) => sum + item.row.totalDamage, 0)
  const damageCount = rows.reduce((sum, item) => sum + item.row.count, 0)
  const multipliers = new Set(rows.map(item => item.row.multiplierPct).filter((value): value is number => value != null && value > 0))
  const multiplierPct = exec.damageMultiplier != null && exec.damageMultiplier > 0
    ? exec.damageMultiplier
    : multipliers.size === 1 ? [...multipliers][0]! : null
  const kind = rows.some(item => item.kind === 'module-extra-direct')
    ? 'module-extra-direct'
    : entry.variant === 'gift' ? 'gift' : 'generic-direct'
  const perSecond = exec.count <= 0 && exec.totalTime > 0
  // 模块重放可在同一共享池内重新分配 moveId；每次伤害分母取重放行自身次数，不拿最终占位行强行对齐。
  const releaseCount = kind === 'module-extra-direct' ? damageCount : exec.count
  const perReleaseDamage = !perSecond && releaseCount > 0 ? totalDamage / releaseCount : null
  const perSecondDamage = perSecond ? totalDamage / exec.totalTime : null
  const unitDamage = perSecond ? perSecondDamage : perReleaseDamage
  const allHitCountsKnown = rows.length > 0 && rows.every(item => item.row.hitCount != null && item.row.hitCount > 0)
  const hitCount = allHitCountsKnown ? rows.reduce((sum, item) => sum + item.row.hitCount!, 0) : null
  const gaps: string[] = []
  if (!close(damageCount, perSecond ? 1 : exec.count)) {
    gaps.push(kind === 'module-extra-direct'
      ? 'damage-replay-count-kept-at-before-truncation-pool-scope'
      : 'damage-pool-count-unit-differs-from-release-count')
  }
  if (multiplierPct == null) gaps.push('attribute-region-multiplier-unknown')
  if (rows.some(item => !item.row.formula)) gaps.push('engine-formula-evidence-missing')
  return {
    mapping: { status: 'mapped', kind, reason: null },
    damageRowIds,
    damageCount,
    totalDamage,
    perReleaseDamage,
    perSecondDamage,
    perHitDamage: hitCount != null && hitCount > 0 ? totalDamage / hitCount : null,
    multiplierPct,
    attributeRegion: unitDamage != null && multiplierPct != null ? unitDamage / (multiplierPct / 100) : null,
    attributeRegionBasis: perSecond ? 'second' : perReleaseDamage != null ? 'release' : 'unknown',
    formulaEvidence: rows.map(item => item.row.formula).filter((value): value is string => !!value),
    gaps,
  }
}

function sumEvidence(entries: MoveReleaseEntry[], select: (book: MoveReleaseCountBook) => MoveReleaseCountEvidence, source: string): MoveReleaseCountEvidence {
  const values = entries.map(entry => select(entry.predictedCounts ?? entry.counts))
  if (values.some(value => value.status !== 'known' || value.value == null)) return unknown(source, values.some(value => value.status === 'ambiguous') ? 'ambiguous' : 'unknown', 'resourcePool')
  return known(values.reduce((sum, value) => sum + value.value!, 0), source, 'resourcePool')
}

/** 模块重放可重排同一截断前资源池的 moveId；守恒校验作用于池合计，逐行仍保留原始 damageCount。 */
function reconcileModuleReplayCounts(entries: MoveReleaseEntry[], violations: MoveReleaseInvariantViolation[]): void {
  const groups = new Map<string, MoveReleaseEntry[]>()
  for (const entry of entries) {
    if (entry.releaseKind !== 'execution' || entry.damage.mapping.kind !== 'module-extra-direct') continue
    const key = entry.slot + ':' + entry.agentId
    const group = groups.get(key) ?? []
    group.push(entry)
    groups.set(key, group)
  }
  for (const [key, group] of groups) {
    const books = group.map(entry => entry.predictedCounts ?? entry.counts)
    if (group.some(entry => entry.damage.damageCount == null)
      || books.some(book => book.beforeTruncation.status !== 'known' || book.beforeTruncation.value == null)) continue
    const damageCount = group.reduce((sum, entry) => sum + entry.damage.damageCount!, 0)
    const beforeTruncation = books.reduce((sum, book) => sum + book.beforeTruncation.value!, 0)
    if (!close(damageCount, beforeTruncation)) {
      const releaseId = group[0]!.releaseId
      violations.push({
        code: 'DAMAGE_COUNT_MISMATCH',
        releaseId,
        message: key + ': module damage-replay count ' + damageCount
          + ' differs from shared before-truncation pool ' + beforeTruncation,
      })
    }
  }
}

function buildResourcePools(entries: MoveReleaseEntry[], violations: MoveReleaseInvariantViolation[]): MoveReleaseResourcePool[] {
  const groups = new Map<string, MoveReleaseEntry[]>()
  for (const entry of entries) {
    if (!entry.resourceKey || entry.releaseKind !== 'execution') continue
    const list = groups.get(entry.resourceKey) ?? []
    list.push(entry)
    groups.set(entry.resourceKey, list)
  }
  const pools: MoveReleaseResourcePool[] = []
  for (const [key, group] of groups) {
    const book = group[0]!.predictedCounts ?? group[0]!.counts
    const supply = book.supply
    const plan = supply.status === 'known'
      ? known(supply.value!, supply.source + ':resource-plan', 'resourcePool')
      : unknown(supply.source + ':resource-plan', supply.status, 'resourcePool')
    const variantBeforeSum = sumEvidence(group, value => value.beforeTruncation, 'predicted:variant-before-sum')
    const variantFinalSum = sumEvidence(group, value => value.final, 'predicted:variant-final-sum')
    let status: MoveReleaseResourcePool['status'] = 'unknown'
    if (supply.status === 'known' && variantBeforeSum.status === 'known' && variantFinalSum.status === 'known') {
      const supplyValue = supply.value!
      const beforeValue = variantBeforeSum.value!
      const finalValue = variantFinalSum.value!
      if (beforeValue > supplyValue + EPS || finalValue > beforeValue + EPS) {
        status = 'violation'
        violations.push({ code: 'RESOURCE_CONSERVATION', releaseId: group[0]!.releaseId, message: key + ': final <= before <= supply is not satisfied' })
      } else if (close(beforeValue, supplyValue)) {
        status = close(finalValue, beforeValue) ? 'conserved' : 'truncated'
      } else {
        status = 'underUtilized'
      }
    }
    pools.push({ key, supply, plan, variantBeforeSum, variantFinalSum, status })
  }
  return pools
}

function observedReleaseCount(observed: ObservedMoveRelease): number | null {
  if (observed.releaseCount !== undefined) return observed.releaseCount
  return observed.countUnit === 'release' || observed.countUnit === 'fusedRelease' ? observed.count : null
}

function observedEvidence(observed: ObservedMoveRelease, engineReleaseIds?: readonly string[]) {
  const releaseCount = observedReleaseCount(observed)
  const hitCount = observed.hitCount ?? (observed.countUnit === 'hit' ? observed.count : null)
  return {
    source: observed.source,
    ...(observed.releaseId ? { observationId: observed.releaseId } : {}),
    ...(observed.instanceIds?.length ? { instanceIds: [...observed.instanceIds] } : {}),
    ...(engineReleaseIds?.length ? { engineReleaseIds: [...engineReleaseIds] } : {}),
    eventId: observed.eventId ?? null,
    rawSkillId: observed.rawSkillId ?? (observed.moveId == null ? null : observed.moveId),
    releaseCount: observed.releaseCount ?? null,
    hitCount: observed.hitCount ?? null,
    count: observed.count,
    countUnit: observed.countUnit,
    damage: observed.damage,
    perReleaseDamage: releaseCount != null && releaseCount > 0 && observed.damage != null ? observed.damage / releaseCount : null,
    perHitDamage: hitCount != null && hitCount > 0 && observed.damage != null ? observed.damage / hitCount : null,
  }
}

function observedFinal(observed: ObservedMoveRelease): MoveReleaseCountEvidence {
  const value = observedReleaseCount(observed)
  const status = observed.status ?? (value == null ? 'unknown' : 'known')
  return status === 'known' && value != null
    ? known(value, 'observed:' + observed.source, 'observation')
    : unknown('observed:' + observed.source, status, 'observation')
}

function attachObserved(entries: MoveReleaseEntry[], input: BuildMoveReleaseLedgerInput, violations: MoveReleaseInvariantViolation[], executionsByIdentity: ReadonlyMap<string, MoveReleaseEntry[]>) {
  const unassigned: MoveReleaseLedger['unassignedObservedReleases'] = []
  for (const [observedIndex, observed] of (input.observedReleases ?? []).entries()) {
    let candidates: MoveReleaseEntry[] = []
    if (observed.releaseId) {
      candidates = entries.filter(entry => entry.releaseId === observed.releaseId)
    }
    if (candidates.length === 0 && observed.moveId != null && (observed.association === 'aggregate' || !observed.releaseId)) {
      candidates = executionsByIdentity.get(moveReleaseIdentityKey(observed)) ?? []
    }
    // summary/actionCounts 只有跨 occurrence 总数时，保留一条显式聚合观测；不按预测比例拆 self/gift，也不重复挂 hits。
    if (candidates.length > 1 && observed.association === 'aggregate' && observed.releaseId) {
      const engineReleaseIds = candidates.map(entry => entry.releaseId)
      const counts = unknownBook('observed:aggregate-across-engine-occurrences')
      counts.final = observedFinal(observed)
      entries.push({
        releaseId: observed.releaseId,
        releaseKind: 'observedAggregate',
        slot: observed.slot,
        agentId: observed.agentId,
        moveId: observed.moveId,
        variant: 'observedAggregate',
        resourceKey: null,
        countUnit: observed.countUnit,
        counts,
        fusion: null,
        time: { source: 'observed:aggregate-across-engine-occurrences', actionSeconds: null, grossSeconds: null, creditSeconds: null, creditBasis: 'unknown', truncatedRatio: null },
        damage: emptyDamage('unknown', 'observed-only', 'aggregated-across-engine-occurrences'),
        observed: observedEvidence(observed, engineReleaseIds),
        gaps: ['aggregated-across-engine-occurrences'],
      })
      for (const entry of candidates) {
        entry.gaps = entry.gaps.filter(gap => gap !== 'observed-release-not-yet-associated')
        entry.gaps.push('observed-aggregate:' + observed.releaseId)
      }
      continue
    }
    if (candidates.length > 1) {
      unassigned.push({
        slot: observed.slot,
        agentId: observed.agentId,
        moveId: observed.moveId,
        rawSkillId: observed.rawSkillId ?? null,
        eventId: observed.eventId ?? null,
        count: observed.count,
        countUnit: observed.countUnit,
        releaseCount: observedReleaseCount(observed),
        hitCount: observed.hitCount ?? (observed.countUnit === 'hit' ? observed.count : null),
        status: 'ambiguous',
        damage: observed.damage,
        source: observed.source,
      })
      violations.push({ code: 'OBSERVED_ASSIGNMENT_AMBIGUOUS', message: observed.source + ': duplicate moveId requires an explicit releaseId' })
      continue
    }
    if (candidates.length === 0) {
      const counts = unknownBook('observed:no-engine-resource')
      counts.final = observedFinal(observed)
      const releaseId = observed.releaseId ?? (observed.eventId
        ? 'observed-event:' + observed.eventId + ':' + observedIndex
        : 'observed:' + observedIndex + ':' + (observed.moveId ?? 'null-skill-id'))
      entries.push({
        releaseId,
        releaseKind: 'observedOnly',
        slot: observed.slot,
        agentId: observed.agentId,
        moveId: observed.moveId,
        variant: 'observedOnly',
        resourceKey: null,
        countUnit: observed.countUnit,
        counts,
        fusion: null,
        time: { source: 'observed:no-engine-execution', actionSeconds: null, grossSeconds: null, creditSeconds: null, creditBasis: 'unknown', truncatedRatio: null },
        damage: emptyDamage('unknown', 'observed-only', observed.eventId ?? 'missing-engine-execution'),
        observed: observedEvidence(observed),
        gaps: observed.eventId ? ['missing-engine-execution', 'unresolved-source-effect'] : ['missing-engine-execution'],
      })
      continue
    }
    const entry = candidates[0]!
    entry.observed = observedEvidence(observed)
    if (input.mode === 'observed') entry.counts.final = observedFinal(observed)
  }
  return unassigned
}

export function buildMoveReleaseLedger(input: BuildMoveReleaseLedgerInput): MoveReleaseLedger {
  const entries: MoveReleaseEntry[] = []
  const violations: MoveReleaseInvariantViolation[] = []
  const routed = new Map<string, RoutedDamage[]>()
  const consumedDamageIds = new Set<string>()
  const releaseIds = new Set<string>()

  for (const char of input.resource.characters) {
    for (const [rowIndex, row] of char.executions.entries()) {
      const sameMoveBefore = char.executions.slice(0, rowIndex).filter(other => other.moveId === row.moveId).length
      const releaseId = moveReleaseId(char.slot, row.moveId, sameMoveBefore)
      if (releaseIds.has(releaseId)) violations.push({ code: 'DUPLICATE_RELEASE_ID', releaseId, message: 'duplicate release issuance' })
      releaseIds.add(releaseId)
      const identity = resourceIdentity(char, row)
      const predicted = predictedBook(
        char,
        row,
        char.executions.filter(other => other.moveId === row.moveId).length,
        (input.resource.truncationCuts ?? []).filter(cut => cut.slot === char.slot && cut.moveId === row.moveId),
        identity.key,
        identity.supply,
      )
      const fusion = moveFusionByMoveId.get(row.moveId)
      entries.push({
        releaseId,
        releaseKind: 'execution',
        slot: char.slot,
        agentId: char.agentId,
        moveId: row.moveId,
        variant: row.source ?? 'self',
        resourceKey: identity.key,
        countUnit: countUnitOf(row),
        counts: input.mode === 'observed' ? unknownBook('observed:not-a-resource-solve') : predicted,
        ...(input.mode === 'observed' ? { predictedCounts: predicted } : {}),
        fusion: fusion ? {
          id: releaseId + ':fusion',
          source: 'moveFusions',
          terms: fusion.terms.map(term => ({ ...term })),
          note: fusion.note,
        } : null,
        time: {
          source: 'predicted:final-execution',
          actionSeconds: row.actionTime,
          grossSeconds: row.totalTime,
          creditSeconds: row.timeBucket === 'backstage' ? 0 : row.totalComboAlignTime,
          truncatedRatio: row.truncatedRatio ?? 1,
          creditBasis: 'releaseNominalGross',
        },
        damage: emptyDamage('unknown', 'none', null),
        gaps: [],
      })
    }
  }

  // 截断到 0 的最终行会被 timeTruncation 移除；cuts 仍是被砍招式的唯一物化证据。
  for (const [cutIndex, cut] of (input.resource.truncationCuts ?? []).entries()) {
    if (cut.countBefore <= 0 || cut.countAfter !== 0) continue
    const hasFinal = entries.some(entry => entry.releaseKind === 'execution' && entry.slot === cut.slot && entry.moveId === cut.moveId)
    if (hasFinal) continue
    const char = input.resource.characters.find(item => item.slot === cut.slot)
    const releaseId = moveReleaseId(cut.slot, cut.moveId, 0) + ':truncated-to-zero:' + cutIndex
    if (releaseIds.has(releaseId)) violations.push({ code: 'DUPLICATE_RELEASE_ID', releaseId, message: 'duplicate truncation-only release issuance' })
    releaseIds.add(releaseId)
    const predicted = unknownBook('predicted:truncation-only-resource-unknown')
    predicted.beforeTruncation = known(cut.countBefore, 'predicted:truncationCuts')
    predicted.final = known(0, 'predicted:truncationCuts:countAfter')
    const fusion = moveFusionByMoveId.get(cut.moveId)
    entries.push({
      releaseId,
      releaseKind: 'truncationOnly',
      slot: cut.slot,
      agentId: char?.agentId ?? null,
      moveId: cut.moveId,
      variant: 'self',
      resourceKey: null,
      countUnit: fusion ? 'fusedRelease' : 'release',
      counts: input.mode === 'observed' ? unknownBook('observed:not-a-resource-solve') : predicted,
      ...(input.mode === 'observed' ? { predictedCounts: predicted } : {}),
      fusion: fusion ? { id: releaseId + ':fusion', source: 'moveFusions', terms: fusion.terms.map(term => ({ ...term })), note: fusion.note } : null,
      time: { source: 'predicted:truncationCuts', actionSeconds: null, grossSeconds: null, creditSeconds: null, creditBasis: 'unknown', truncatedRatio: 0 },
      damage: emptyDamage('nonDamage', 'none', 'truncated-to-zero-no-final-execution'),
      gaps: ['final-execution-absent-after-truncation'],
    })
  }

  const executionsByIdentity = indexExecutionEntries(entries)
  const damageEvents: MoveReleaseEntry[] = []
  const unmappedDamageRowIds: string[] = []
  for (const row of input.damageRows) {
    const route = routeMoveReleaseDamage(row)
    let candidates: MoveReleaseEntry[] = []
    if (route) {
      candidates = executionsByIdentity.get(moveReleaseIdentityKey({ slot: row.slot, agentId: row.agentId, moveId: route.moveId })) ?? []
      if (route.occurrence != null) {
        if (route.kind === 'generic-direct') {
          // direct-* 的 dup 在零倍率/零次数行之后才开始计数，不能直接等同最终同 moveId 行号。
          const eligible = candidates.filter(entry => {
            const char = input.resource.characters.find(item => item.slot === entry.slot)
            const execIndex = Number(entry.releaseId.split(':occurrence:')[1])
            const sameMove = char?.executions.filter(exec => exec.moveId === entry.moveId) ?? []
            return damageEligibleExecution(sameMove[execIndex]!)
          })
          const selected = eligible[route.occurrence]
          candidates = selected ? [selected] : []
        } else {
          const exactId = moveReleaseId(row.slot, route.moveId, route.occurrence)
          candidates = candidates.filter(entry => entry.releaseId === exactId)
        }
      }
    }
    if (candidates.length === 1) {
      const list = routed.get(candidates[0]!.releaseId) ?? []
      list.push({ row, kind: route!.kind })
      routed.set(candidates[0]!.releaseId, list)
      consumedDamageIds.add(row.id)
      continue
    }
    if (candidates.length > 1) {
      violations.push({ code: 'DAMAGE_MAPPING_AMBIGUOUS', damageRowId: row.id, message: row.id + ': multiple releases; occurrence/lineage required' })
      unmappedDamageRowIds.push(row.id)
      continue
    }
    const eventRoute = routeMoveReleaseDamageEvent(row)
    if (eventRoute) {
      const attributeRegion = row.count > 0 && row.multiplierPct != null && row.multiplierPct > 0
        ? row.totalDamage / (row.count * row.multiplierPct / 100)
        : null
      damageEvents.push({
        releaseId: 'damage-event:' + row.id,
        releaseKind: 'damageEvent',
        slot: row.slot,
        agentId: row.agentId,
        moveId: null,
        variant: 'module',
        resourceKey: null,
        countUnit: 'unknown',
        counts: unknownBook('predicted:attached-damage-not-a-button-release'),
        fusion: null,
        time: { source: eventRoute.reason, actionSeconds: null, grossSeconds: null, creditSeconds: null, creditBasis: 'unknown', truncatedRatio: null },
        damage: {
          ...emptyDamage('mapped', 'module-extra-direct', eventRoute.reason + ';causes=' + eventRoute.causeMoveIds.join(',')),
          damageRowIds: [row.id],
          damageCount: row.count,
          totalDamage: row.totalDamage,
          multiplierPct: row.multiplierPct ?? null,
          attributeRegion,
          attributeRegionBasis: attributeRegion == null ? 'unknown' : 'damageEvent',
          formulaEvidence: row.formula ? [row.formula] : [],
        },
        gaps: [],
      })
      consumedDamageIds.add(row.id)
      continue
    }
    if (row.type === '直伤' || row.moveId) {
      unmappedDamageRowIds.push(row.id)
      violations.push({ code: 'DAMAGE_ROW_UNMAPPED', damageRowId: row.id, message: row.id + ': no exact execution/move route' })
      continue
    }
    damageEvents.push({
      releaseId: 'damage-event:' + row.id,
      releaseKind: 'damageEvent',
      slot: row.slot,
      agentId: row.agentId,
      moveId: row.moveId ?? null,
      variant: 'module',
      resourceKey: null,
      countUnit: 'unknown',
      counts: unknownBook('predicted:damage-event-without-release'),
      fusion: null,
      time: { source: 'predicted:damage-event-without-release', actionSeconds: null, grossSeconds: null, creditSeconds: null, creditBasis: 'unknown', truncatedRatio: null },
      damage: {
        ...emptyDamage('notApplicable', 'none', 'non-release-damage-event'),
        damageRowIds: [row.id],
        damageCount: row.count,
        totalDamage: row.totalDamage,
        multiplierPct: row.multiplierPct ?? null,
        formulaEvidence: row.formula ? [row.formula] : [],
      },
      gaps: ['damage-event-has-no-release-lineage'],
    })
    consumedDamageIds.add(row.id)
  }

  for (const char of input.resource.characters) {
    for (const row of char.executions) {
      const sameMoveBefore = char.executions.slice(0, char.executions.indexOf(row)).filter(other => other.moveId === row.moveId).length
      const releaseId = moveReleaseId(char.slot, row.moveId, sameMoveBefore)
      const entry = entries.find(candidate => candidate.releaseId === releaseId)!
      const mapped = routed.get(releaseId) ?? []
      if (mapped.length > 0) {
        entry.damage = mapDamage(mapped, entry, row)
        entry.gaps.push(...entry.damage.gaps)
        if (entry.damage.mapping.kind !== 'module-extra-direct' && entry.damage.damageCount != null
          && !close(entry.damage.damageCount, row.count <= 0 && row.totalTime > 0 ? 1 : row.count)) {
          violations.push({ code: 'DAMAGE_COUNT_MISMATCH', releaseId, message: releaseId + ': damage-pool count differs from release count; units require audit' })
        }
      } else {
        const reason = input.nonDamageReasons?.[row.moveId]
        if (reason) {
          entry.damage = emptyDamage('nonDamage', 'none', reason)
        } else {
          entry.damage = emptyDamage('unmapped', 'none', 'count>0 execution has no explicit damage route')
          entry.gaps.push('damage-mapping-missing')
          if (row.count > 0) violations.push({ code: 'DAMAGE_MAPPING_MISSING', releaseId, message: releaseId + ': missing damage mapping is not zero damage' })
        }
      }
      const before = entry.predictedCounts?.beforeTruncation ?? entry.counts.beforeTruncation
      const final = entry.predictedCounts?.final ?? entry.counts.final
      if (before.value != null && before.value < -EPS) violations.push({ code: 'COUNT_NEGATIVE', releaseId, message: 'countBefore < 0' })
      if (final.value != null && final.value < -EPS) violations.push({ code: 'COUNT_NEGATIVE', releaseId, message: 'countAfter < 0' })
      if (before.value != null && final.value != null && before.value + EPS < final.value) {
        violations.push({ code: 'COUNT_ORDER', releaseId, message: 'countBefore >= countAfter is not satisfied' })
      }
      if (input.mode === 'observed') entry.gaps.push('observed-release-not-yet-associated')
    }
  }

  reconcileModuleReplayCounts(entries, violations)
  const unassignedObservedReleases = attachObserved(entries, input, violations, executionsByIdentity)
  if (input.mode === 'observed') {
    for (const entry of entries) {
      if (entry.observed) entry.gaps = entry.gaps.filter(gap => gap !== 'observed-release-not-yet-associated')
    }
  }
  const resourcePools = buildResourcePools(entries, violations)
  return {
    schema: 'move-release-ledger/1',
    mode: input.mode,
    entries,
    resourcePools,
    configEvidence: makeConfigEvidence(input),
    unmappedDamageRowIds,
    damageEvents,
    unassignedObservedReleases,
    invariantViolations: violations,
    totalDamageReadout: input.damageRows.reduce((sum, row) => sum + row.totalDamage, 0),
  }
}
