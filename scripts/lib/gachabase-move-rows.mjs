/**
 * gachabase 招式行换算与 catalog 对拍的单一事实源。
 * 同步写回与只读审计共用 FIELD_ROWS / expectedRowValue，禁止各自复制缩放公式。
 */
import { actionTime } from './nanoka-move-rows.mjs'

export const FIELD_ROWS = [
  { field: 'damage_multiplier_base', step: 'damage_multiplier_step', rowId: 'damage', scaled: true, div: 100 },
  { field: 'daze_multiplier_base', step: 'daze_multiplier_step', rowId: 'daze', scaled: true, div: 100 },
  { field: 'anomaly_buildup', rowId: 'anomaly_buildup', div: 100, anchor: 'daze' },
  { field: 'ether_purify', rowId: 'ether_purify', div: 100, anchor: 'anomaly_buildup' },
  { field: 'gash_buildup', rowId: 'gash_buildup', div: 100, anchor: 'anomaly_buildup' },
  { field: 'energy_gain_base', rowId: 'energy_recovery', div: 10000, anchor: 'daze' },
  { field: 'individual_decibel_gain_base', rowId: 'decibel_recovery', div: 10000, anchor: 'daze' },
  { field: 'sharpness_gain_base', rowId: 'sharpness_gain', div: 10000, anchor: 'ether_purify' },
  { field: 'adrenaline_base', rowId: 'flash_energy_recovery', div: 10000, anchor: 'ether_purify' },
]

export const NEW_ROW_META = {
  decibel_recovery: { kind: 'decibel', label: { zhCN: '喧响回复', en: 'Decibel Recovery' } },
  anomaly_buildup: { kind: 'anomaly', label: { zhCN: '异常积蓄', en: 'Anomaly Buildup' } },
  gash_buildup: { kind: 'gash', label: { zhCN: '残痕积累', en: 'Gash Buildup' } },
  sharpness_gain: { kind: 'sharpness', label: { zhCN: '锐能回复', en: 'Sharpness Gain' } },
  flash_energy_recovery: { kind: 'flashEnergy', label: { zhCN: '闪能回复', en: 'Adrenaline (Flash Energy)' } },
}

export const round4 = value => Math.round(value * 10000) / 10000
/** 仅普通数值行：catalog 三位表示的末位半步 = 0.001/2，raw 期望为四位；actionTime 禁止套用。 */
export const REPRESENTATION_ROUNDING_TOLERANCE = 0.001 / 2

/** raw skill_data 一条 → catalog rows[spec.rowId].values[0] 的应有值。 */
export function expectedRowValue(src, spec) {
  const base = src?.[spec.field]
  if (typeof base !== 'number' || !Number.isFinite(base)) return undefined
  const raw = spec.scaled ? base + 11 * (src[spec.step] ?? 0) : base
  return round4(raw / spec.div)
}

export function catalogMoveMap(skills) {
  const moves = new Map()
  for (const category of skills?.categories ?? []) {
    for (const move of category.moves ?? []) moves.set(String(move.id), move)
  }
  return moves
}

const STRICT_TYPES = new Set(['missing-row', 'unequal', 'magnitude-suspect'])
export const hasStrictIssues = issues => issues.some(issue => STRICT_TYPES.has(issue.type))

/**
 * 单角色纯对拍。单边招式与缓存缺口只报告，不自动推断应删除或应导入。
 * magnitude-suspect 是 unequal 的互斥子类：比值达到 10 倍时优先指量级，避免重复计数。
 */
export function auditGachabaseAgent({ agentId, skills, gachabase }) {
  const moves = catalogMoveMap(skills)
  const rawMoves = new Map()
  for (const raw of gachabase?.skill_data ?? []) {
    const id = String(raw.id)
    if (!rawMoves.has(id)) rawMoves.set(id, raw)
  }
  const issues = []
  let compared = 0
  const ids = [...new Set([...moves.keys(), ...rawMoves.keys()])].sort()
  for (const moveId of ids) {
    const move = moves.get(moveId)
    const raw = rawMoves.get(moveId)
    if (!move) {
      issues.push({ agentId, moveId, type: 'raw-only-move' })
      continue
    }
    if (!raw) {
      issues.push({ agentId, moveId, type: 'catalog-only-move' })
      continue
    }
    for (const spec of FIELD_ROWS) {
      const expected = expectedRowValue(raw, spec)
      if (expected === undefined) continue
      compared++
      const row = (move.rows ?? []).find(item => item.id === spec.rowId)
      const actual = row?.values?.[0]
      const base = { agentId, moveId, field: spec.rowId, rawField: spec.field, expected, actual: actual ?? null }
      if (!row) {
        issues.push({ ...base, type: expected === 0 ? 'expected-zero-missing' : 'missing-row' })
        continue
      }
      if (typeof actual !== 'number' || !Number.isFinite(actual)) {
        issues.push({ ...base, type: 'unequal', reason: 'catalog value is not finite' })
        continue
      }
      const delta = actual - expected
      const tolerance = Math.max(1e-9, Math.abs(expected) * 1e-9)
      if (Math.abs(delta) <= tolerance) continue
      const isThreeDecimalRepresentation = Math.abs(actual * 1000 - Math.round(actual * 1000)) < 1e-7
      if (Math.abs(delta) <= REPRESENTATION_ROUNDING_TOLERANCE + 1e-9 && isThreeDecimalRepresentation) {
        issues.push({ ...base, type: 'rounding-representation', delta,
          reason: 'raw 四位期望与 catalog 三位表示的半步差（≤0.0005）；不是计算差异' })
        continue
      }
      const ratio = expected === 0 ? (actual === 0 ? 1 : Infinity) : actual / expected
      if (ratio === 0 || ratio === Infinity || ratio >= 10 || ratio <= 0.1) {
        issues.push({ ...base, type: 'magnitude-suspect', ratio })
      } else {
        issues.push({ ...base, type: 'unequal', delta })
      }
    }
    if (typeof raw.ether_purify === 'number') {
      compared++
      const expected = actionTime(raw.ether_purify, move.name?.zhCN ?? '', String(move.id), (raw.anomaly_buildup ?? 0) / 100)
      const actual = move.actionTime ?? 0
      if (Math.abs(actual - expected) > 0.0005) {
        const ratio = expected === 0 ? (actual === 0 ? 1 : Infinity) : actual / expected
        const base = { agentId, moveId, field: 'actionTime', rawField: 'ether_purify', expected, actual, ratio }
        issues.push(ratio === 0 || ratio === Infinity || ratio >= 10 || ratio <= 0.1
          ? { ...base, type: 'magnitude-suspect' }
          : { ...base, type: 'unequal', delta: actual - expected })
      }
    }
  }
  return { agentId, moveCount: ids.length, compared, issues }
}
