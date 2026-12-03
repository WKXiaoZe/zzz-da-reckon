import { describe, expect, it } from 'vitest'
import { buildCoverageModel, extractFormalCoverage, indexedReportFiles, renderCoverageMarkdown } from '../../../scripts/reconcile-coverage.mjs'

const agents = [
  { id: '1001', name: { zhCN: '搭档', en: 'Partner' } },
  { id: '1171', name: { zhCN: '柏妮思', en: 'Burnice' } },
  { id: '1261', name: { zhCN: '简', en: 'Jane' } },
  { id: '1311', name: { zhCN: '耀嘉音', en: 'Yaojiayin' } },
  { id: '1551', name: { zhCN: '佩洛伊斯', en: 'Pyrois' } },
  { id: '1671', name: { zhCN: '塞西莉亚', en: 'Secilia' } },
  { id: '1999', name: { zhCN: '无日志角色', en: 'No Logs' } },
]

const reports = [{
  file: '搭档.md',
  text: '# 搭档(1001) 虚实对账\n> 队伍：柏妮思(1171)/搭档(1001)。\n## 正文\n诊断包另见简(1261)、耀嘉音(1311)。',
}]

interface SyntheticBattleInput {
  id: string
  starting: string[]
  built: string[]
  alignment?: string
  unmatched?: string[]
  usableForTime?: boolean
  mode?: string
}

function syntheticBattle({
  id, starting, built, alignment = 'observed', unmatched = [], usableForTime = true, mode = 'countdown-estimated',
}: SyntheticBattleInput) {
  return {
    id,
    gameVersion: 'CNBetaWin3.4.5',
    startingMembers: starting,
    build: {
      alignment,
      rows: built.length,
      restoredRows: built.length,
      discsRows: built.length * 6,
      substatRows: built.length * 24,
      agents: built.map((agentId, slot) => ({ slot, agentId })),
      unmatchedStartingMembers: unmatched,
    },
    clock: { usableForTime, mode, invalid: null },
  }
}

function syntheticInventory() {
  return [
    // 两人队也是完整整队；Ariel 是已确认非代理人，不算缺 build。
    syntheticBattle({ id: 'synthetic/Battle 1', starting: ['Burnice', 'Partner', 'Ariel'], built: ['1171', '1001'], unmatched: ['Ariel'] }),
    syntheticBattle({ id: 'synthetic/Battle 2', starting: ['Jane', 'Partner'], built: ['1261', '1001'], alignment: 'unavailable' }),
    // 2/2 不是充分条件：Pyrois 是代理人，缺她就不能叫完整整队。
    syntheticBattle({ id: 'synthetic/Battle 3', starting: ['Astra Yao', 'Pyrois', 'Partner'], built: ['1311', '1001'], unmatched: ['Pyrois'] }),
    // Secilia 随机后缀只补存在性，不伪造成她的 build 已还原。
    syntheticBattle({ id: 'synthetic/Battle 4', starting: ['Secilia abc12', 'Partner'], built: ['1001'], unmatched: ['Secilia abc12'] }),
  ]
}

describe('reconcile-coverage · 正式报告声明边界', () => {
  it('正式报告只取 README 索引，排除 coverage、外部链接和未索引诊断稿', () => {
    const index = '[甲](a.md) [覆盖](coverage.md) [外部](../outside.md) [锚](b.md#样本) [甲again](a.md)'
    expect(indexedReportFiles(index)).toEqual(['a.md', 'b.md'])
  })

  it('只读标题/文件名/开篇队伍声明，不把正文诊断角色并入正式名单', () => {
    const formal = extractFormalCoverage(reports, agents)
    expect(formal.reportCount).toBe(1)
    expect(formal.formalAgentIds).toEqual(['1001', '1171'])
    expect(formal.formalAgentIds).not.toContain('1261')
    expect(formal.formalAgentIds).not.toContain('1311')

    const withSingleCharacterNames = [...agents,
      { id: '1121', name: { zhCN: '本', en: 'Ben Bigger' } },
      { id: '1341', name: { zhCN: '照', en: 'Zhao' } },
    ]
    const noSubstringFalsePositive = extractFormalCoverage(reports, withSingleCharacterNames)
    expect(noSubstringFalsePositive.formalAgentIds).toEqual(['1001', '1171'])
  })
})

describe('reconcile-coverage · 合成 inventory 全角色矩阵', () => {
  it('按实际编队人数和证据分档，startingStats 只补存在性', () => {
    const model = buildCoverageModel({ inventory: syntheticInventory(), agents, reports })
    const byId = new Map(model.agents.map(row => [row.agentId, row]))

    expect(byId.get('1171')).toMatchObject({ logCount: 1, alignedCount: 1, unprovenCount: 0, singleHit: '可选场；不等于已闭合' })
    expect(byId.get('1171')?.bestSample).toContain('synthetic/Battle 1（aligned）')
    expect(byId.get('1261')).toMatchObject({ logCount: 1, alignedCount: 0, unprovenCount: 1, singleHit: '仅诊断；不作同配装单发' })
    expect(byId.get('1261')?.blockedReason).toContain('build 当局对齐=unavailable')

    for (const id of ['1311', '1551', '1671']) {
      expect(byId.get(id)).toMatchObject({ logCount: 1, alignedCount: 0, unprovenCount: 0, singleHit: '不可：缺完整整队实测' })
    }
    expect(byId.get('1311')?.blockedReason).toContain('未匹配=Pyrois')
    expect(byId.get('1551')?.blockedReason).toContain('只有 startingStats 存在性')
    expect(byId.get('1671')?.blockedReason).toContain('只有 startingStats 存在性')

    expect(byId.get('1999')).toMatchObject({ logCount: 0, alignedCount: 0, unprovenCount: 0, bestSample: '—', singleHit: '不可：无实测日志' })
    expect(byId.get('1999')?.blockedReason).toContain('倍率契约，不是实测伤害')
    expect(model.unformalCounts).toEqual({ aligned: 0, unproven: 1, partial: 3, none: 1 })
  })

  it('observed 但 wall 仍归 unproven；新增可用日志会自然改变分档', () => {
    const inventory = syntheticInventory()
    inventory.push(syntheticBattle({ id: 'synthetic/Battle 5', starting: ['Jane', 'Partner'], built: ['1261', '1001'], usableForTime: false, mode: 'wall' }))
    const before = buildCoverageModel({ inventory, agents, reports })
    const janeBefore = before.agents.find(row => row.agentId === '1261')
    expect(janeBefore).toMatchObject({ alignedCount: 0, unprovenCount: 2 })

    inventory.push(syntheticBattle({ id: 'synthetic/Battle 6', starting: ['Jane', 'Partner'], built: ['1261', '1001'] }))
    const after = buildCoverageModel({ inventory, agents, reports })
    expect(after.agents.find(row => row.agentId === '1261')).toMatchObject({ alignedCount: 1, unprovenCount: 2 })
    expect(after.unformalCounts).toEqual({ aligned: 1, unproven: 0, partial: 3, none: 1 })
    expect(after.inventoryCount).toBe(before.inventoryCount + 1)
  })
})

describe('reconcile-coverage · 快照', () => {
  it('保留优先队伍表和全角色列，相同输入逐字节稳定', () => {
    const input = { inventory: syntheticInventory(), agents, reports }
    const first = renderCoverageMarkdown(buildCoverageModel(input))
    const second = renderCoverageMarkdown(buildCoverageModel(input))
    expect(first).toBe(second)
    expect(first).toContain('| 优先级 | 队伍 | 可用样本 | 建议首场 |')
    expect(first).toContain('| agentId | 名字 | 正式点名 | 日志场数 | aligned完整场数 | unproven完整场数 | 最佳样本 | 单发可行性 | blocked原因 |')
    for (const agent of agents) expect(first).toContain('| ' + agent.id + ' | ' + agent.name.zhCN + ' |')
    expect(first).not.toContain('扫描快照：20')
  })
})
