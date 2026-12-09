import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { auditGameTermCoverage } from '../../../scripts/audit-game-term-coverage.mjs'

const ROOT = resolve(__dirname, '../../..')
const audit = auditGameTermCoverage(ROOT)

describe('panel/stat 中文术语与乘区机器门', () => {
  it('扫描真实字段全集，写入与消费分别非空计数', () => {
    expect(audit.summary.total).toBeGreaterThanOrEqual(200)
    expect(audit.summary.panelTypeKeys).toBeGreaterThanOrEqual(150)
    expect(audit.summary.axisWhitelistKeys).toBe(29)
    expect(audit.fields.find(field => field.key === 'dmgBonus')).toMatchObject({
      writeCount: expect.any(Number),
      consumeCount: expect.any(Number),
    })
    expect(audit.fields.find(field => field.key === 'dmgBonus')!.writeCount).toBeGreaterThan(0)
    expect(audit.fields.find(field => field.key === 'dmgBonus')!.consumeCount).toBeGreaterThan(0)
    expect(audit.fields.find(field => field.key === 'flatDamageBonus')!.writeCount).toBeGreaterThan(0)
    expect(audit.fields.find(field => field.key === 'flatDamageBonus')!.consumeCount).toBeGreaterThan(0)
  })

  it('五个结构锚与轴白名单边界齐全，29 个白名单键逐键登记', () => {
    expect(audit.missingAnchors).toEqual([])
    expect(audit.whitelistRowMismatch).toEqual([])
  })

  it('每个 panel/stat/数据/别名字段都有中文语义、来源和乘区或内部属性', () => {
    expect(audit.missingRegistrations).toEqual([])
    expect(audit.invalidRegistrations).toEqual([])
  })

  it('异常暴击、冰碎冰与固定附伤只写已核实结构，不写错角色或通用元素字段', () => {
    const doc = readFileSync(resolve(ROOT, 'docs/DAMAGE_MULTIPLIER_STRUCTURE.md'), 'utf8')
    expect(doc).toContain('通用 `anomalyCritRate` / `anomalyCritDmg` + 机制专属增量')
    expect(doc).toContain('iceBreakCritRate')
    expect(doc).toContain('冰/碎冰机制')
    expect(doc).toContain('固定附加伤害')
    expect(doc).toContain('fixedDamageMultiplier')
    expect(doc).toContain('额外附加自身335%攻击力的电属性伤害')
    expect(doc).toContain('不被技能倍率区放大')
    expect(doc).toContain('仍随后续增伤/防御/抗性/易伤/暴击等区')
    expect(doc).toContain('Phase 1 只迁普通直伤 8 键')
    expect(doc).toContain('23 键只登记边界')
    expect(doc).not.toMatch(/1301[^\n]*希格莉德|1341[^\n]*卢西娅|希希弗/)
    expect(audit.forbiddenRegisteredKeys).toEqual([])
  })

  it('DAMAGE 已全覆盖，但 GAME_TERM WIP 使双向晋升保持阻塞', () => {
    expect(audit.summary.structureRegistered).toBe(audit.summary.total)
    expect(audit.summary.unionMissing).toBe(0)
    expect(audit.damageGameLinkMissing).toEqual([])
    expect(audit.gameTermMissing).toHaveLength(155)
    expect(audit.gameReverseLinkMissing).toHaveLength(81)
    expect(audit.summary.officialRawVerified).toBe(98)
    expect(audit.summary.internalTechnical).toBe(116)
    expect(audit.summary.internalSelfResolved).toBe(30)
    expect(audit.pendingReviewKeys).toHaveLength(0)
    expect(audit.summary.templateCandidates).toBe(0)
    expect(audit.summary.templateInferredTotal).toBe(44)
    expect(audit.summary.nonTemplatePending).toBe(0)
    expect(audit.summary.userSemanticVerified).toBe(37)
    expect(audit.summary.templateUserVerified).toBe(25)
    expect(audit.summary.nonTemplateUserVerified).toBe(12)
    expect(audit.summary.resolvedClassifications).toBe(236)
    expect(audit.summary.directConsumptionVerified).toBe(11)
    expect(audit.summary.awaitingChannelAttribution).toBe(0)
    expect(audit.summary.channelAttributionVerified).toBe(8)
    for (const key of audit.pendingReviewKeys) {
      expect(audit.fields.find(field => field.key === key)?.registration[0]?.detail).toContain('待人工确认')
    }
    expect(audit.promotionBlocked).toBe(true)
    const review = readFileSync(resolve(ROOT, '.claude/reports/stat-terminology-user-review-2026-12-09.md'), 'utf8')
    const reviewRows = review.split(String.fromCharCode(10)).filter(line => line.startsWith('| `'))
    expect(reviewRows).toHaveLength(37)
    const groupHeaders = [...review.matchAll(/^### 模板 [0-9]+｜.*（([0-9]+) 项＝数据 ([0-9]+)＋内部 ([0-9]+)）$/gm)]
    expect(groupHeaders.map(match => Number(match[1]))).toEqual([10, 9, 6])
    const singleRows = (review.split('## 二、非模板单键（12 项）')[1] ?? '')
      .split(String.fromCharCode(10)).filter(line => line.startsWith('| `'))
    expect(singleRows).toHaveLength(12)
    const dataCount = groupHeaders.reduce((sum, match) => sum + Number(match[2]), 0)
      + singleRows.filter(line => line.includes('| 数据 |')).length
    const internalCount = groupHeaders.reduce((sum, match) => sum + Number(match[3]), 0)
      + singleRows.filter(line => line.includes('| 内部游戏术语 |')).length
    expect(dataCount).toBe(8)
    expect(internalCount).toBe(29)
    for (const key of audit.pendingReviewKeys) expect(review).toContain('`'+key+'`')
  })

  // debt: GAME_TERM双向乘区链接合并门，待WIP释放后合并155行并启用测试
  // 登记键：src/scripts/__tests__/gameTermCoverage.test.ts:GAME_TERM双向乘区链接合并门
  // 待GAME_TERM 155行合并后启用；不得把显式 WIP skip 当成双向门已通过。
  it.skip('GAME_TERM 每行反向链接 DAMAGE 乘区（待GAME_TERM 155行合并后启用）', () => {
    expect(audit.gameTermMissing).toEqual([])
    expect(audit.gameReverseLinkMissing).toEqual([])
    // GAME 合并只解除双向门；剩余真实游戏语义复核仍必须保持 promotionBlocked。
    expect(audit.promotionBlocked).toBe(true)
  })
})
