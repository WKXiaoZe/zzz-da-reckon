import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { FIELD_ROWS, NEW_ROW_META, expectedRowValue } from '../../../scripts/lib/gachabase-move-rows.mjs'

function load() {
  const raw = JSON.parse(readFileSync('data/raw/gachabase/1671.json', 'utf8'))
  const catalog = JSON.parse(readFileSync('public/static/catalog.json', 'utf8'))
  const skills = catalog.agentSkills.find((s: any) => String(s.agentId) === '1671')
  const move = skills.categories.flatMap((c: any) => c.moves).find((m: any) => String(m.id) === '1671014')
  const source = raw.skill_data.find((m: any) => String(m.id) === '1671014')
  return { raw, skills, move, source }
}

describe('gachabase 3.5.1 缺行同步', () => {
  it('1671014：165000喧响映射16.5且可按通用元数据补在daze后', () => {
    const { raw, move, source } = load()
    expect(raw.build).toMatchObject({ version: '3.5.1', designRevision: 21067791 })
    const spec = FIELD_ROWS.find((s: any) => s.rowId === 'decibel_recovery')!
    const value = expectedRowValue(source, spec)
    expect(source.individual_decibel_gain_base).toBe(165000)
    expect(value).toBe(16.5)
    expect(NEW_ROW_META.decibel_recovery).toEqual({
      kind: 'decibel', label: { zhCN: '喧响回复', en: 'Decibel Recovery' },
    })
    const rows = [...move.rows]
    if (!rows.some((r: any) => r.id === 'decibel_recovery')) {
      const entry = { id: 'decibel_recovery', ...NEW_ROW_META.decibel_recovery, values: [value] }
      const daze = rows.findIndex((r: any) => r.id === spec.anchor)
      rows.splice(daze < 0 ? rows.length : daze + 1, 0, entry)
    }
    expect(rows.find((r: any) => r.id === 'decibel_recovery')).toMatchObject({ kind: 'decibel', values: [16.5] })
  })

  it('真实dry-run：1671不再因decibel_recovery缺行元数据停止', () => {
    const { raw, skills } = load()
    const output = execFileSync(process.execPath, ['scripts/sync-gachabase-agent-rows.mjs', '1671'], {
      cwd: process.cwd(), encoding: 'utf8',
    })
    expect(output).toContain('1671: 刷值 ')
    expect(output).not.toContain('缺行元数据')
    const added = Number(output.match(/新增行 (\d+) 条（base/)?.[1])
    let expectedAdded = 0
    for (const source of raw.skill_data) {
      const move = skills.categories.flatMap((c: any) => c.moves).find((m: any) => String(m.id) === String(source.id))
      if (!move) continue
      for (const spec of FIELD_ROWS) {
        const value = expectedRowValue(source, spec)
        if (value !== 0 && NEW_ROW_META[spec.rowId] && !move.rows.some((r: any) => r.id === spec.rowId)) expectedAdded += 1
      }
    }
    expect(added).toBe(expectedAdded)
  })
})
