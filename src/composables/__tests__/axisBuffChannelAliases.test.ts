import { nextTick } from 'vue'
import { describe, expect, it } from 'vitest'
import { applyEffect, normalizePanelStatAlias } from '@/core/buff'
import { emptyPanel } from '@/core/panel'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { setupHarness } from '@/test/harness'
import type { BuffEffect, StatId } from '@/types/catalog'

function probeEffect(stat: StatId, value: number): BuffEffect {
  return {
    id: `axis-probe-${stat}`,
    type: 'fixed',
    stat,
    mode: 'pct',
    value,
    target: { kind: 'default' },
  }
}

describe('轴 Buff 旧名 → 正式直伤通道', () => {
  it('defIgnore 合成 effect 经 applyStat 归一到自身直伤无视防御', () => {
    const panel = emptyPanel()
    applyEffect(panel, probeEffect('defIgnore', 25))

    expect(normalizePanelStatAlias('defIgnore')).toBe('enemyDefIgnoreDirect')
    expect(panel.enemyDefIgnoreDirect).toBe(25)
  })

  it('defIgnore 注入真实队友 Buff 后，完整引擎队伍直伤上升', async () => {
    const { catalog, config } = await setupHarness([
      { agentId: '1601' }, { agentId: '1361' }, { agentId: '1571' },
    ])
    const buff = catalog.teammateBuffGroups.find(group => group.id === '1361')?.buffs
      .find(candidate => candidate.effects.some(effect => effect.stat === 'stunDmgMultiplierBonusAlways'))
    expect(buff, '测试把合成 effect 注入真实队友 Buff，不声称原始数据含 defIgnore').toBeDefined()
    buff!.effects = [probeEffect('defIgnore', 25)]
    config.teammateBuffSelections[buff!.id] = { enabled: false, coverage: 100 }

    const calc = useResourceCalc()
    const before = calc.teamTotalDamage.value
    expect(before).toBeGreaterThan(0)
    config.teammateBuffSelections[buff!.id].enabled = true
    await nextTick()

    expect(calc.teamTotalDamage.value).toBeGreaterThan(before)
  }, 120_000)

  it('resIgnore 合成 effect 经 applyStat 归一到自身直伤无视抗性', () => {
    const panel = emptyPanel()
    applyEffect(panel, probeEffect('resIgnore', 20))

    expect(normalizePanelStatAlias('resIgnore')).toBe('enemyResIgnoreDirect')
    expect(panel.enemyResIgnoreDirect).toBe(20)
  })

  it('resIgnore 注入真实队友 Buff 后，完整引擎队伍直伤上升', async () => {
    const { catalog, config } = await setupHarness([
      { agentId: '1601' }, { agentId: '1361' }, { agentId: '1571' },
    ])
    const buff = catalog.teammateBuffGroups.find(group => group.id === '1361')?.buffs
      .find(candidate => candidate.effects.some(effect => effect.stat === 'stunDmgMultiplierBonusAlways'))
    expect(buff, '测试把合成 effect 注入真实队友 Buff，不声称原始数据含 resIgnore').toBeDefined()
    buff!.effects = [probeEffect('resIgnore', 20)]
    config.teammateBuffSelections[buff!.id] = { enabled: false, coverage: 100 }

    const calc = useResourceCalc()
    const before = calc.teamTotalDamage.value
    expect(before).toBeGreaterThan(0)
    config.teammateBuffSelections[buff!.id].enabled = true
    await nextTick()

    expect(calc.teamTotalDamage.value).toBeGreaterThan(before)
  }, 120_000)
})
