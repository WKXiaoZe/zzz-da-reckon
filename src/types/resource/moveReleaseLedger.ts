/**
 * 招式释放/物化账本的公开契约。
 * 一条 entry 对应一条最终执行行，或一条无法配对执行行的实测/伤害事件。
 * 所有未知都显式保存为 null + status/source；禁止把预测次数、name 或 null moveId 当作实测身份。
 */

export type MoveReleaseMode = 'observed' | 'predicted'
export type MoveReleaseEvidenceStatus = 'known' | 'unknown' | 'ambiguous'
export type MoveReleaseCountUnit = 'release' | 'fusedRelease' | 'hit' | 'rowCall' | 'second' | 'unknown'

export interface MoveReleaseDamageRow {
  id: string
  slot: number
  agentId: string
  type: string
  name: string
  count: number
  totalDamage: number
  perDamage: number
  moveId?: string
  multiplierPct?: number
  formula?: string
  hitCount?: number
}

export interface MoveReleaseCountEvidence {
  status: MoveReleaseEvidenceStatus
  /** status != known 时必须为 null；unknown 不等于 0。 */
  value: number | null
  /** 例如 predicted:exSpecialCount / predicted:truncationCuts / observed:B43.actionCounts。 */
  source: string
  /** resourcePool 值可在 pool 内共享，但不得冒充每个 release 的独立计划。 */
  scope: 'release' | 'resourcePool' | 'observation' | 'unknown'
  note?: string
}

export interface MoveReleaseCountBook {
  /** 资源允许次数；没有既有资源字段时显式 unknown，不从最终行反推。 */
  supply: MoveReleaseCountEvidence
  /** 当前求解/配置计划次数；observed 模式恒为 unknown。 */
  plan: MoveReleaseCountEvidence
  /** 截断前执行行次数；优先读 TeamResourceResult.truncationCuts。 */
  beforeTruncation: MoveReleaseCountEvidence
  /** predicted=最终执行行；observed=实测释放，绝不用 predicted 回填。 */
  final: MoveReleaseCountEvidence
}

export interface MoveReleaseFusionEvidence {
  /** 每次发行唯一的融合实例 id，不等同于可重复出现的 moveId。 */
  id: string
  source: 'moveFusions'
  terms: Array<{ moveId: string; count: number; countsTime?: boolean }>
  note: string
}

export interface MoveReleaseTimeEvidence {
  source: string
  actionSeconds: number | null
  grossSeconds: number | null
  /** 行级名义 GROSS credit 与物化行同源；backstage=0，其余=totalComboAlignTime。不是槽级预算净抵扣。 */
  creditSeconds: number | null
  creditBasis: 'releaseNominalGross' | 'unknown'
  truncatedRatio: number | null
}

export type MoveReleaseDamageMappingStatus =
  | 'mapped'
  | 'nonDamage'
  | 'unmapped'
  | 'ambiguous'
  | 'unknown'
  | 'notApplicable'

export interface MoveReleaseDamageEvidence {
  mapping: {
    status: MoveReleaseDamageMappingStatus
    kind: 'generic-direct' | 'module-extra-direct' | 'gift' | 'observed-only' | 'none'
    reason: string | null
  }
  damageRowIds: string[]
  damageCount: number | null
  totalDamage: number | null
  /** 每次释放伤害；分母只取 release/fusedRelease，不取 hit/cast 代理。 */
  perReleaseDamage: number | null
  /** 秒均平A专用；release 行保持 null。 */
  perSecondDamage: number | null
  /** 只有输入显式提供逐 hit 证据时非 null。 */
  perHitDamage: number | null
  multiplierPct: number | null
  /** 有倍率行：totalDamage / (damageCount × multiplierPct/100)；无倍率时 unknown(null)。 */
  attributeRegion: number | null
  attributeRegionBasis: 'release' | 'second' | 'damageEvent' | 'unknown'
  /** 引擎 calcDirectDamage 的原始公式；不是账本重算的第二套公式。 */
  formulaEvidence: string[]
  gaps: string[]
}

export interface MoveReleaseObservedEvidence {
  source: string
  /** summary/actionInstances 的观测身份；与引擎 occurrence releaseId 分离。 */
  observationId?: string
  /** 原始 cast 实例；聚合观测不得靠预测拆分这些实例。 */
  instanceIds?: readonly string[]
  /** 聚合观测覆盖的引擎 occurrence；仅在跨行聚合时出现。 */
  engineReleaseIds?: readonly string[]
  /** 无真实 moveId 的独立观测事件身份，例如 ye_unmapped_added_attack。 */
  eventId: string | null
  rawSkillId: string | null
  /** 原始 summary 释放数；只进入 counts.final，不与 rowCall/hit 混用。 */
  releaseCount?: number | null
  /** 原始日志 hit 行数，与 hit_split 聚合的 rowCall 分开保留。 */
  hitCount?: number | null
  count: number | null
  countUnit: MoveReleaseCountUnit
  damage: number | null
  perReleaseDamage: number | null
  perHitDamage: number | null
}

export interface MoveReleaseEntry {
  releaseId: string
  releaseKind: 'execution' | 'truncationOnly' | 'damageEvent' | 'observedOnly' | 'observedAggregate'
  slot: number | null
  agentId: string | null
  /** 无技能身份的伤害事件保持 null，并以 releaseId/damageRowIds 区分，禁止按 name 合并。 */
  moveId: string | null
  variant: 'self' | 'stun' | 'gift' | 'module' | 'observedOnly' | 'observedAggregate'
  resourceKey: string | null
  countUnit: MoveReleaseCountUnit
  counts: MoveReleaseCountBook
  /** observed 模式保留预测对照，但任何 observed 字段都不得从这里取值。 */
  predictedCounts?: MoveReleaseCountBook
  fusion: MoveReleaseFusionEvidence | null
  time: MoveReleaseTimeEvidence
  damage: MoveReleaseDamageEvidence
  observed?: MoveReleaseObservedEvidence
  gaps: string[]
}

export interface MoveReleaseScalarEvidence<T> {
  status: MoveReleaseEvidenceStatus
  value: T | null
  source: string
}

/** 复刻入口的队伍顺序/命座/抗性证据；生产适配器也可填同一结构。 */
export interface MoveReleaseConfigEvidence {
  battleId: string | null
  head: string | null
  teamOrder: MoveReleaseScalarEvidence<string[]>
  cinemas: Array<{ slot: number; agentId: string; level: MoveReleaseScalarEvidence<number> }>
  resistances: Record<string, MoveReleaseScalarEvidence<number>>
  sources: Record<string, string>
}

export interface MoveReleaseResourcePool {
  key: string
  supply: MoveReleaseCountEvidence
  plan: MoveReleaseCountEvidence
  variantBeforeSum: MoveReleaseCountEvidence
  variantFinalSum: MoveReleaseCountEvidence
  status: 'conserved' | 'truncated' | 'underUtilized' | 'unknown' | 'violation'
}

export interface MoveReleaseInvariantViolation {
  code:
    | 'COUNT_ORDER'
    | 'COUNT_NEGATIVE'
    | 'RESOURCE_CONSERVATION'
    | 'DAMAGE_MAPPING_MISSING'
    | 'DAMAGE_ROW_UNMAPPED'
    | 'DAMAGE_MAPPING_AMBIGUOUS'
    | 'DAMAGE_COUNT_MISMATCH'
    | 'DUPLICATE_RELEASE_ID'
    | 'OBSERVED_ASSIGNMENT_AMBIGUOUS'
  releaseId?: string
  damageRowId?: string
  message: string
}

export interface MoveReleaseLedger {
  schema: 'move-release-ledger/1'
  mode: MoveReleaseMode
  entries: MoveReleaseEntry[]
  resourcePools: MoveReleaseResourcePool[]
  configEvidence: MoveReleaseConfigEvidence
  /** 未进入任何 release 的直伤/附伤行；其他非释放型异常行另列 damageEvents。 */
  unmappedDamageRowIds: string[]
  damageEvents: MoveReleaseEntry[]
  /** observed 无法唯一关联 execution 时原样留痕，不摊派到同名行。 */
  unassignedObservedReleases: Array<{
    slot: number | null
    agentId: string | null
    moveId: string | null
    rawSkillId: string | null
    eventId: string | null
    count: number | null
    countUnit: MoveReleaseCountUnit
    releaseCount: number | null
    hitCount: number | null
    status: 'unknown' | 'ambiguous'
    damage: number | null
    source: string
  }>
  invariantViolations: MoveReleaseInvariantViolation[]
  /** 只作最后读数；不参与次数求解、映射选择或拟合阈值。 */
  totalDamageReadout: number
}
