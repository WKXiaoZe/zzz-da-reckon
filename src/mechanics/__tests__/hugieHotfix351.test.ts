/** 1691 休琪 · base 3.5.1+21079778 四招倍率及真实执行/直伤消费。 */
import { beforeAll, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { calcDirectDamage } from '@/core/damage'
import { emptyPanel } from '@/core/panel'
import { enrichExecutionPlan } from '@/composables/resourceCalc/helpers'
import { moduleExecRow } from '@/mechanics/moduleExecRow'
import { setupHarness } from '@/test/harness'

const expected = {
  '1691007': { base: 152040, step: 13830, lv12: 3041.7, category: 'special' },
  '1691016': { base: 91540, step: 8330, lv12: 1831.7, category: 'chain' },
  '1691017': { base: 170340, step: 15490, lv12: 3407.3, category: 'chain' },
  '1691025': { base: 73640, step: 6700, lv12: 1473.4, category: 'special' },
} as const
const raw = JSON.parse(readFileSync(new URL('../../../data/raw/gachabase/1691.json', import.meta.url), 'utf8'))
let catalog: Awaited<ReturnType<typeof setupHarness>>['catalog']
beforeAll(async () => {
  ;({ catalog } = await setupHarness([{ agentId: '1691' }, '', '']))
})

describe('1691 · 3.5.1 热更 21079778', () => {
  it('四个 moveId 的 base 原始 base/step 与 Lv12 换算逐位一致', () => {
    expect(raw.build).toEqual({ version: '3.5.1', designRevision: 21079778 })
    for (const [moveId, row] of Object.entries(expected)) {
      const source = raw.skill_data.find((x: any) => String(x.id) === moveId)
      expect(source?.damage_multiplier_base).toBe(row.base)
      expect(source?.damage_multiplier_step).toBe(row.step)
      expect((row.base + row.step * 11) / 100).toBeCloseTo(row.lv12, 8)
    }
  })

  it('enrichExecutionPlan 回填新倍率，calcDirectDamage 按新倍率结算', () => {
    const executions = Object.entries(expected).map(([moveId, row]) => moduleExecRow({
      moveId, moveName: moveId, category: row.category, count: 1, totalTime: 1,
    }))
    const enriched = enrichExecutionPlan({
      characters: [{ agentId: '1691', executions, skillLevelsByType: {} }],
    } as any, catalog as any)
    for (const [moveId, row] of Object.entries(expected)) {
      const execution = enriched.characters[0].executions.find(x => x.moveId === moveId)
      expect(execution?.skillTableResolved, moveId).toBe(true)
      expect(execution?.damageMultiplier, moveId).toBeCloseTo(row.lv12, 8)
      const direct = calcDirectDamage({
        panel: { ...emptyPanel(), atk: 1000 }, skillMultiplier: execution!.damageMultiplier!,
        damageElement: 'ice', enemyDefense: 0, enemyDefReduction: 0, enemyDefFlatReduction: 0,
        enemyResistance: 0, enemyResReduction: 0, stunMultiplier: 1,
        stunned: false, critMode: 'nonCrit', count: 1,
      })
      expect(direct.damage, moveId).toBeCloseTo(row.lv12 * 10, 6)
    }
  })
})
