import { describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { useConfigStore } from '@/stores/config'

describe('useResourceCalc.moveReleaseLedger 生产接缝', () => {
  it('最终执行、伤害池、总伤与 C0/C1/C2 配置证据同源且可序列化', async () => {
    await setupHarness([{ agentId: '1431', cinemaLevel: 0 }, { agentId: '1481', cinemaLevel: 2 }, { agentId: '1491', cinemaLevel: 1 }])
    const calc = useResourceCalc()
    const config = useConfigStore()
    for (const cinema of [0, 1, 2]) {
      config.setCinemaLevel(0, cinema)
      const ledger = calc.moveReleaseLedger.value
      expect(ledger).toBeTruthy()
      expect(ledger!.mode).toBe('predicted')
      expect(ledger!.configEvidence.cinemas).toEqual(expect.arrayContaining([
        { slot: 0, agentId: '1431', level: { status: 'known', value: cinema, source: 'config.team.cinemaLevel' } },
      ]))
      expect(ledger!.totalDamageReadout).toBe(calc.teamTotalDamage.value)
      expect(new Set(ledger!.entries.map(entry => entry.releaseId)).size).toBe(ledger!.entries.length)
      const engineRows = calc.damagePoolContext.value.adjustedResourceResult!.characters
        .flatMap(char => char.executions.map(row => ({ slot: char.slot, moveId: row.moveId, count: row.count })))
      expect(ledger!.entries.filter(entry => entry.releaseKind === 'execution').map(entry => ({ slot: entry.slot, moveId: entry.moveId, count: entry.counts.final.value }))).toEqual(engineRows)
      const mappedDamage = ledger!.entries.reduce((sum, entry) => sum + (entry.damage.totalDamage ?? 0), 0)
        + ledger!.damageEvents.reduce((sum, entry) => sum + (entry.damage.totalDamage ?? 0), 0)
        + calc.damagePoolRows.value.filter(row => ledger!.unmappedDamageRowIds.includes(row.id)).reduce((sum, row) => sum + row.totalDamage, 0)
      expect(mappedDamage).toBeCloseTo(ledger!.totalDamageReadout, 6)
      expect(JSON.stringify(ledger)).not.toContain('undefined')
      const liuyinReplayRows = calc.damagePoolRows.value.filter(row => /^liuyin-ex-148101[123]-(?:stun|nonstun)$/.test(row.id))
      expect(liuyinReplayRows.length).toBeGreaterThan(0)
      expect(liuyinReplayRows.every(row => /^148101[123]$/.test(row.moveId ?? ''))).toBe(true)
      const liuyinAttached = ledger!.damageEvents.find(entry => entry.releaseId === 'damage-event:liuyin-ex-direct-0')
      expect(liuyinAttached?.damage.mapping.status).toBe('mapped')
    }
  }, 180_000)
})
