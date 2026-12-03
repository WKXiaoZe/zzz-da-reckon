import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { BossPresetFile, BossPresetPhase, PhaseBuffCard } from '../../types/bossPreset'

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const hasOwn = (value: object, key: PropertyKey) => Object.prototype.hasOwnProperty.call(value, key)
const readJson = <T>(path: string): T => JSON.parse(readFileSync(join(ROOT, path), 'utf8')) as T

interface RawBuff {
  title?: string
  desc?: string
}
interface RawZone {
  layer_buff?: Record<string, RawBuff>
}
interface RawPhase {
  modes?: Array<{ zone_type: number; zone?: Record<string, RawZone> }>
}
interface LayerRow {
  bossId: string
  phaseId: string
  zoneKey: string
  modeType: BossPresetPhase['modeType']
  index: number
  label: string
  card: PhaseBuffCard
  source?: RawBuff
}

const presets = readJson<BossPresetFile>('public/static/boss-presets.json')
const rawPhaseCache = new Map<string, RawPhase>()
const sourceMismatches: string[] = []
const rows: LayerRow[] = []

function rawPhase(phaseId: string): RawPhase {
  let raw = rawPhaseCache.get(phaseId)
  if (!raw) {
    raw = readJson<RawPhase>(`data/raw/bosses/zh/${phaseId}.json`)
    rawPhaseCache.set(phaseId, raw)
  }
  return raw
}

for (const boss of presets.bosses) {
  for (const phase of boss.phases) {
    const zoneType = phase.modeType === 'critical_assault' ? 1002 : 1001
    const mode = rawPhase(phase.phaseId).modes?.find(m => m.zone_type === zoneType)
    const sources = Object.entries(mode?.zone?.[phase.zoneKey]?.layer_buff ?? {})
    const cards = phase.layerBuffs ?? []
    const at = `${boss.id}/${phase.phaseId}/${phase.zoneKey}/${phase.modeType}`
    if (sources.length !== cards.length) {
      sourceMismatches.push(`${at}: raw=${sources.length}, generated=${cards.length}`)
    }
    for (const [index, card] of cards.entries()) {
      const [sourceId, source] = sources[index] ?? []
      rows.push({
        bossId: boss.id,
        phaseId: phase.phaseId,
        zoneKey: phase.zoneKey,
        modeType: phase.modeType,
        index,
        label: `${at}/${sourceId ?? 'missing'}[${index}]`,
        card,
        source,
      })
    }
  }
}

describe('Boss import 原文保真', () => {
  it('483 条 layerBuff 与 raw 逐项对齐，rawTitle/rawDesc 覆盖率 100%', () => {
    expect(rows).toHaveLength(483)
    expect(sourceMismatches).toEqual([])

    // 源缺字段必须显式列出，不能用空字符串静默豁免。
    const missingSourceTitle = rows.filter(r => !r.source || !hasOwn(r.source, 'title')).map(r => r.label)
    const missingSourceDesc = rows.filter(r => !r.source || !hasOwn(r.source, 'desc')).map(r => r.label)
    expect(missingSourceTitle).toEqual([])
    expect(missingSourceDesc).toEqual([])

    const missingRawFields = rows
      .filter(r => !hasOwn(r.card, 'rawTitle') || !hasOwn(r.card, 'rawDesc'))
      .map(r => r.label)
    const fidelityMismatches = rows
      .filter(r => r.card.rawTitle !== r.source?.title || r.card.rawDesc !== r.source?.desc)
      .map(r => r.label)
    expect(missingRawFields).toEqual([])
    expect(fidelityMismatches).toEqual([])
  })

  it('69003 属性异常长文完整往返，未支持效果仍为空', () => {
    const matches = rows.filter(r => r.phaseId === '69003' && r.source?.desc?.includes('属性异常对首领敌人'))
    expect(matches).toHaveLength(1)
    const row = matches[0]!
    expect(row.card.rawTitle).toBe(row.source?.title)
    expect(row.card.rawDesc).toBe(row.source?.desc)
    expect(row.card.rawDesc).toContain('承受的伤害降低15%')
    expect(row.card.rawDesc).toContain('<color=#FFFFFF>[紊乱]</color>')
    expect(row.card.effects).toEqual([])
    expect(row.card.unparsed).toEqual(['· 属性异常对'])
  })

  it('69039 残翳/裂伤长文及富文本标记完整往返', () => {
    const matches = rows.filter(r => r.phaseId === '69039' && r.source?.desc?.includes('[残翳]'))
    expect(matches).toHaveLength(1)
    const row = matches[0]!
    expect(row.card.rawTitle).toBe('69013903_Title')
    expect(row.card.rawDesc).toBe(row.source?.desc)
    expect(row.card.rawDesc).toContain('<Term:2000001></Term>')
    expect(row.card.rawDesc).toContain('[裂伤]')
    expect(row.card.rawDesc).toContain('每层效果单独结算持续时间')
  })

  it('既有 effects 规范化 JSON 与 unparsed 三类计数保持生成前基线', () => {
    const normalized = rows.map(r => ({
      bossId: r.bossId,
      phaseId: r.phaseId,
      zoneKey: r.zoneKey,
      modeType: r.modeType,
      index: r.index,
      effects: r.card.effects ?? [],
    }))
    const digest = createHash('sha256').update(JSON.stringify(normalized)).digest('hex')
    expect(digest).toBe('1d8e23acf1c91dba0fb5cdfa8248159391daace312f323a42f599a6bf4a15347')

    const unparsed: Record<string, number> = {}
    for (const row of rows) {
      for (const text of row.card.unparsed) unparsed[text] = (unparsed[text] ?? 0) + 1
    }
    expect(unparsed).toEqual({
      '· 属性异常对': 11,
      最多获得5000操作得分: 37,
      '·': 11,
    })
  })
})
