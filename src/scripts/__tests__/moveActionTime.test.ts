import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { USER_TIME_OVERRIDES, resolveMoveActionTime } from '../../../scripts/lib/type-bonus-time.mjs'
import { auditGachabaseAgent } from '../../../scripts/lib/gachabase-move-rows.mjs'

describe('共享动作时间分派器', () => {
  it('全部用户核对覆盖只有一个事实源，raw 不得反推覆盖', () => {
    expect(Object.keys(USER_TIME_OVERRIDES)).toHaveLength(14)
    for (const [id, expected] of Object.entries(USER_TIME_OVERRIDES)) {
      expect(resolveMoveActionTime({ id, etherPurify: 99999, anomalyBuildup: 1 }).value, id).toBe(expected)
    }
  })

  it('1471029 名字无法识别时按秽盾−积蓄=150 得 1.167', () => {
    const result = resolveMoveActionTime({
      id: '1471029', name: { zhCN: '支援突击：冲霄', en: 'Assist Follow-Up: Pierce Heavens' },
      etherPurify: 266.7, anomalyBuildup: 116.69,
    })
    expect(result.value).toBe(1.167)
    expect(result.reason).toBe('数据类型加成折减')
  })

  it('1021019 加成整体缺失时按积蓄/100，而非减两次 150', () => {
    expect(resolveMoveActionTime({
      id: '1021019', name: { zhCN: '闪避反击：穿刺行' },
      etherPurify: 156.66, anomalyBuildup: 156.66,
    }).value).toBe(1.5666)
  })

  it('1051007 特殊除数与 1451024 融合子段不被普通公式覆盖', () => {
    expect(resolveMoveActionTime({ id: '1051007', etherPurify: 258.34, anomalyBuildup: 258.33 }).value).toBe(1.2917)
    expect(resolveMoveActionTime({ id: '1451024', etherPurify: 65, anomalyBuildup: 48.75 }).value).toBe(0)
  })

  it('patch 推不出可靠值时不动；普通同步仍保留名字公式兜底', () => {
    const move = { id: '1071006', name: { zhCN: '闪避反击：示例' }, etherPurify: 415.3, anomalyBuildup: 0 }
    expect(resolveMoveActionTime(move, { fallback: false }).value).toBeNull()
    expect(resolveMoveActionTime(move).value).toBe(2.653)
  })

  it('nanoka dry-run 不把融合子段的空时长物化成 0', () => {
    const output = execFileSync(process.execPath, [
      'scripts/sync-nanoka-agent-rows.mjs', '1451', '--action-time-only', '--move=1451024',
    ], { cwd: process.cwd(), encoding: 'utf8' })
    expect(output).toContain('1451：0 处数值变化')
  })

  it('gachabase 审计不再把用户覆盖或数据推导特例报成严格差异', () => {
    const cases = [
      { id: '1551013', name: '终结技：无拘剑势', actionTime: 3.0663, etherRaw: 65663, anomalyRaw: 30663 },
      { id: '1471029', name: '支援突击：冲霄', actionTime: 1.167, etherRaw: 26670, anomalyRaw: 11669 },
      { id: '1021019', name: '闪避反击：穿刺行', actionTime: 1.5666, etherRaw: 15666, anomalyRaw: 15666 },
    ]
    for (const item of cases) {
      const result = auditGachabaseAgent({
        agentId: item.id.slice(0, 4),
        skills: { categories: [{ moves: [{
          id: item.id, name: { zhCN: item.name }, actionTime: item.actionTime,
          rows: [
            { id: 'ether_purify', values: [item.etherRaw / 100] },
            { id: 'anomaly_buildup', values: [item.anomalyRaw / 100] },
          ],
        }] }] },
        gachabase: { skill_data: [{ id: item.id, ether_purify: item.etherRaw, anomaly_buildup: item.anomalyRaw }] },
      })
      expect(result.issues.filter(issue => issue.field === 'actionTime'), item.id).toEqual([])
    }
  })
})
