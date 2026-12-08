import { nextTick } from 'vue'
import { describe, expect, it } from 'vitest'
import { applyEffect, normalizePanelStatAlias } from '@/core/buff'
import { emptyPanel } from '@/core/panel'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { setupHarness } from '@/test/harness'
import { getPanelStat } from '@/utils/panelStat'
import type { BuffEffect, StatId } from '@/types/catalog'

function probeEffect(stat: StatId, value: number): BuffEffect {
  return {
    id: `axis-legacy-probe-${stat}`,
    type: 'fixed',
    stat,
    mode: 'pct',
    value,
    target: { kind: 'default' },
  }
}

async function measureRealTeamInjectedEffect(stat: StatId, value: number) {
  const { catalog, config } = await setupHarness([
    { agentId: '1601' }, { agentId: '1361' }, { agentId: '1571' },
  ])
  const buff = catalog.teammateBuffGroups.find(group => group.id === '1361')?.buffs
    .find(candidate => candidate.effects.some(effect => effect.stat === 'stunDmgMultiplierBonusAlways'))
  expect(buff, '真实队伍 1601/1361/1571 只替换测试实例 Buff effects；原始运行时数据不含这三项旧名').toBeDefined()
  buff!.effects = [probeEffect(stat, value)]
  config.teammateBuffSelections[buff!.id] = { enabled: false, coverage: 100 }

  const calc = useResourceCalc()
  const disabled = calc.teamTotalDamage.value
  expect(disabled).toBeGreaterThan(0)
  config.teammateBuffSelections[buff!.id].enabled = true
  await nextTick()
  const enabled = calc.teamTotalDamage.value
  console.log(`[axis-buff-legacy3] ${stat}: disabled=${disabled} enabled=${enabled} delta=${enabled - disabled}`)
  return { disabled, enabled }
}

describe('轴 Buff 三项旧名 → 既有正式字段', () => {
  it('atkBasePct 合成 effect 只归一到 atkPct 攻击百分比通道', () => {
    const panel = emptyPanel()
    panel.atk = 2000
    applyEffect(panel, probeEffect('atkBasePct', 25))

    expect(normalizePanelStatAlias('atkBasePct')).toBe('atkPct')
    expect(panel.atk).toBe(2500)
    expect(getPanelStat(panel, 'atkBasePct')).toBeUndefined()
  })

  it('atkBasePct 注入真实队友 Buff 后，完整引擎队伍总伤上升', async () => {
    const { disabled, enabled } = await measureRealTeamInjectedEffect('atkBasePct', 25)
    expect(enabled).toBeGreaterThan(disabled)
  }, 120_000)

  it('enemyAllDmgTakenBonus 合成 effect 只归一到既有易伤字段', () => {
    const panel = emptyPanel()
    applyEffect(panel, probeEffect('enemyAllDmgTakenBonus', 20))

    expect(normalizePanelStatAlias('enemyAllDmgTakenBonus')).toBe('enemyDamageTakenBonus')
    expect(panel.enemyDamageTakenBonus).toBe(20)
    expect(panel.enemyStunTakenBonus).toBe(0)
    expect(getPanelStat(panel, 'enemyAllDmgTakenBonus')).toBeUndefined()
  })

  it('enemyAllDmgTakenBonus 注入真实队友 Buff 后，完整引擎队伍总伤上升', async () => {
    const { disabled, enabled } = await measureRealTeamInjectedEffect('enemyAllDmgTakenBonus', 20)
    expect(enabled).toBeGreaterThan(disabled)
  }, 120_000)

  it('enemyStunDmgTakenBonus 合成 effect 只归一到既有受到失衡值字段', () => {
    const panel = emptyPanel()
    applyEffect(panel, probeEffect('enemyStunDmgTakenBonus', 50))

    expect(normalizePanelStatAlias('enemyStunDmgTakenBonus')).toBe('enemyStunTakenBonus')
    expect(panel.enemyStunTakenBonus).toBe(50)
    expect(panel.enemyDamageTakenBonus).toBe(0)
    expect(getPanelStat(panel, 'enemyStunDmgTakenBonus')).toBeUndefined()
  })

  it('enemyStunDmgTakenBonus 注入真实队友 Buff 后，完整引擎队伍总伤上升', async () => {
    const { disabled, enabled } = await measureRealTeamInjectedEffect('enemyStunDmgTakenBonus', 50)
    expect(enabled).toBeGreaterThan(disabled)
  }, 120_000)
})
