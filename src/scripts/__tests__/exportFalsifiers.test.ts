import { describe, it, expect } from 'vitest'
import { buildFalsifierRows, classifyAssumption, loadRecordings, mergeReceipt, normalizeState, toTsv } from '../../../scripts/export-falsifiers.mjs'

/**
 * `scripts/export-falsifiers.mjs` 的形状锁（`.claude/WORKFLOW-recon-v4.md` §3 的 A3 出口）。
 *
 * 判据只锁**形状与语义**，不锁条数（契约会持续增补）：
 *  - 一行 = 一条 assumption（含 index），不是一条机制；
 *  - `state` 初值恒 `pending`——空 ≠ 判不了，回执没填就是 pending；
 *  - `checkable` 是启发式，混入未知措辞时必须落 `manual` 而不是瞎归一类。
 */
const sample = [
  {
    agentId: '1641',
    doc: {
      mechanics: [
        {
          id: 'phx_scorch_crit', dimension: 'D5', certainty: 'L2',
          assumptions: [
            { premise: '[灼蚀] 满覆盖', falsifier: '若实战经常断灼蚀，则异常伤害暴击收益被高估（看覆盖率与状态窗）' },
            { premise: '初始掌控取局外面板', falsifier: '若应吃局内掌控，则暴击率会比实现高' },
          ],
        },
        { id: 'no-assumption', dimension: 'D1', certainty: 'L0', assumptions: [] },
      ],
    },
  },
]

describe('export-falsifiers · 形状锁', () => {
  it('一行 = 一条 assumption，并带上所属机制与序号', () => {
    const rows = buildFalsifierRows(sample as never)
    expect(rows).toHaveLength(2)
    expect(rows.map(r => r.mechanicId)).toEqual(['phx_scorch_crit', 'phx_scorch_crit'])
    expect(rows.map(r => r.assumptionIndex)).toEqual([0, 1])
    expect(rows[0].dimension).toBe('D5')
    expect(rows[0].certainty).toBe('L2')
  })

  it('没有 assumption 的机制不出行（导出的是假设，不是机制）', () => {
    const rows = buildFalsifierRows(sample as never)
    expect(rows.some(r => r.mechanicId === 'no-assumption')).toBe(false)
  })

  it('state 初值恒 pending（空 ≠ 判不了，回执没填就是 pending）', () => {
    for (const row of buildFalsifierRows(sample as never)) {
      expect(row.state).toBe('pending')
      expect(row.reading).toBe('')
      expect(row.counterexample).toBe('')
    }
  })

  it('checkable 是启发式：时间窗/次数归到对应类，措辞不认识的落 manual', () => {
    expect(classifyAssumption('若实战经常断灼蚀（看覆盖率）')?.id).toBe('window')
    expect(classifyAssumption('若触发次数被高估')?.id).toBe('count')
    expect(classifyAssumption('若面板攻击更高')?.id).toBe('panel')
    expect(classifyAssumption('若这条假设根本不可观测')).toBeNull()
  })

  it('TSV 表头固定且每条一行的列数一致（制表符/换行被压平，不许破表）', () => {
    const tsv = toTsv([{ ...buildFalsifierRows(sample as never)[0], premise: '含\t制表符\n与换行' }])
    // ⚠ 不能用 trimEnd()：末尾空列会以制表符结尾，trimEnd 会**吃掉这些列**，把行截短成假绿
    const lines = tsv.split('\n').filter((_, i, all) => i < all.length - 1)
    expect(lines).toHaveLength(2)
    const columns = lines[0].split('\t').length
    expect(lines[1].split('\t')).toHaveLength(columns)
    expect(lines[1]).not.toContain('\n')
  })

  it('真契约读得出假设（本仓 data/recordings 至少一条）', () => {
    const rows = buildFalsifierRows(loadRecordings())
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) expect(row.agentId).toMatch(/^\d{4}$/)
  })

describe('export-falsifiers · 回执合并（A3 回填）', () => {
  const sample = [{ agentId: '1641', doc: { mechanics: [{ id: 'phx_scorch_crit', dimension: 'D5', certainty: 'L2', assumptions: [
    { premise: 'a', falsifier: '若实战经常断灼蚀（看覆盖率）' },
    { premise: 'b', falsifier: '若应吃局内掌控' },
  ] }] } }]
  it('回执合并：按 (agentId, mechanicId, assumptionIndex) 精确连接，连不上的点名不静默丢', () => {
    const rows = buildFalsifierRows(sample as never)
    const receipt = [
      { agentId: '1641', mechanicId: 'phx_scorch_crit', assumptionIndex: '1', state: 'observable', reading: '需要跑覆盖率重放' },
      { agentId: '1641', mechanicId: 'not-a-mechanic', assumptionIndex: '9', state: 'observed', reading: 'x' },
    ]
    const merged = mergeReceipt(rows, receipt)
    expect(merged.rows[1].state).toBe('observable')
    expect(merged.rows[1].reading).toBe('需要跑覆盖率重放')
    expect(merged.rows[0].state).toBe('pending')
    expect(merged.unmatched).toHaveLength(1)
    expect(merged.unmatched[0].mechanicId).toBe('not-a-mechanic')
  })

  it('回执四态：未知词落 unknown（不静默归一类），空 ⇒ pending', () => {
    expect(normalizeState('observed')).toBe('observed')
    expect(normalizeState('Observable')).toBe('observable')
    expect(normalizeState('')).toBe('pending')
    expect(normalizeState('看得见')).toBe('unknown')
  })
})

})