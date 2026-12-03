/** Per-hit CSV 失衡证据提取：不按 skill_id 过滤，保留招架、空技能与异常事件。 */
export function parsePerHitCsv(text) {
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  const pushField = () => { row.push(field); field = '' }
  const pushRow = () => { pushField(); if (row.some(v => v !== '')) rows.push(row); row = [] }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++ }
      else if (ch === '"') quoted = false
      else field += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') pushField()
    else if (ch === '\n') pushRow()
    else if (ch !== '\r') field += ch
  }
  if (field || row.length) pushRow()
  if (!rows.length) return []
  const headers = rows.shift()
  return rows.map(values => Object.fromEntries(headers.map((h, i) => [h, values[i] ?? ''])))
}

const numberOf = value => {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}
const bucket = () => ({ rows: 0, hitSplit: 0, freeHitSplit: 0, inAxisHitSplit: 0, actual: 0, requested: 0 })
const add = (out, row, inside) => {
  out.rows++
  const hitSplit = numberOf(row.hit_split)
  out.hitSplit += hitSplit
  if (inside) out.inAxisHitSplit += hitSplit
  else out.freeHitSplit += hitSplit
  out.actual += numberOf(row.daze)
  out.requested += numberOf(row.daze_requested)
}

export function stunFactorOf(row) {
  for (const field of String(row.factors ?? '').split('|')) {
    if (!field.startsWith('DamageCal_StunDamageTakeRatio=')) continue
    return numberOf(field.slice('DamageCal_StunDamageTakeRatio='.length))
  }
  return 1
}

export function summarizePerHitDaze(rows) {
  const total = bucket()
  const owners = new Map()
  const events = new Map()
  let insideActual = 0
  let blankSkillActual = 0
  let zeroDamageActual = 0
  let zeroHitSplitActual = 0
  for (const row of rows) {
    const inside = stunFactorOf(row) > 1
    const actual = numberOf(row.daze)
    add(total, row, inside)
    if (inside) insideActual += actual
    const ownerKind = row.damage_owner_kind || 'unknown'
    const ownerId = row.damage_owner_id || 'unowned'
    const ownerKey = ownerKind + ':' + ownerId
    if (!owners.has(ownerKey)) owners.set(ownerKey, { ownerKind, ownerId, ...bucket() })
    add(owners.get(ownerKey), row, inside)
    const skillId = row.skill_id || '<blank>'
    const attackTags = row.skill_id ? '' : (row.attack_tags || '')
    const eventKey = ownerKey + '|' + skillId + '|' + attackTags
    if (!events.has(eventKey)) events.set(eventKey, { ownerKind, ownerId, skillId, attackTags, ...bucket() })
    add(events.get(eventKey), row, inside)
    if (!row.skill_id) blankSkillActual += actual
    if (numberOf(row.damage_unrounded) === 0) zeroDamageActual += actual
    if (numberOf(row.hit_split) === 0) zeroHitSplitActual += actual
  }
  return {
    ...total,
    insideActual,
    blankSkillActual,
    zeroDamageActual,
    zeroHitSplitActual,
    owners: [...owners.values()].sort((a, b) => (a.ownerKind + ':' + a.ownerId).localeCompare(b.ownerKind + ':' + b.ownerId)),
    events: [...events.values()].sort((a, b) => b.actual - a.actual || a.skillId.localeCompare(b.skillId) || a.attackTags.localeCompare(b.attackTags)),
  }
}
