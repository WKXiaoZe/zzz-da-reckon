import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { applyBossRoom } from '@/composables/bossRoom'
import { setupHarness } from '@/test/harness'
import type { BossPresetFile, BossPresetPhase, PhaseBossBrief } from '@/types/bossPreset'

const presets = JSON.parse(readFileSync(new URL('../../../public/static/boss-presets.json', import.meta.url), 'utf8')) as BossPresetFile
const phases = presets.bosses.flatMap(boss => boss.phases)
const briefs = (presets.phaseViews ?? []).flatMap(view => [
  ...(view.criticalAssault ? [view.criticalAssault] : []),
  ...view.defense,
])

function expectExactPair(value: Pick<BossPresetPhase | PhaseBossBrief, 'defense' | 'defenseExact'>, label: string) {
  expect(Number.isFinite(value.defenseExact), `${label} defenseExact 必须为有限数`).toBe(true)
  expect(value.defense, `${label} defense 仅为展示取整`).toBe(Math.round(value.defenseExact!))
}

describe('Boss 预设精确防御与叶释渊专用失衡修正', () => {
  it('全部 phase/brief 带精确防御；26 个 raw 源 id 保持 21/4/1 防御分布', () => {
    for (const phase of phases) expectExactPair(phase, `${phase.monsterId}/${phase.phaseId}`)
    for (const brief of briefs) expectExactPair(brief, `brief ${brief.monsterId}/${brief.zoneKey}`)

    const sourceById = new Map<string, BossPresetPhase>()
    for (const phase of phases) {
      if (phase.monsterId && !sourceById.has(phase.monsterId)) sourceById.set(phase.monsterId, phase)
    }
    expect(sourceById.size).toBe(26)
    const counts = new Map<number, number>()
    for (const phase of sourceById.values()) counts.set(phase.defenseExact!, (counts.get(phase.defenseExact!) ?? 0) + 1)
    expect(Object.fromEntries([...counts].map(([value, count]) => [String(value), count]))).toEqual({
      '952.8000000000001': 21,
      '476.40000000000003': 4,
      '1588': 1,
    })
  })

  it('raw 30042 ↔ 魇缚者·叶释渊、baseStun=7483；11 相位精确为 17585.05 且 catalog 未命中仍为空', () => {
    const boss = presets.bosses.find(item => item.id === '30042')!
    const raw = JSON.parse(readFileSync(new URL('../../../data/raw/bosses/monster/30042.json', import.meta.url), 'utf8')) as {
      name: string
      monster_info: Record<string, { stats?: { stun?: number } }>
    }
    expect(raw.name).toBe('魇缚者·叶释渊')
    expect(new Set(Object.values(raw.monster_info).map(info => info.stats?.stun))).toEqual(new Set([7483]))
    expect(boss.name).toBe(raw.name)
    expect(boss.catalogId).toBeNull()
    expect(boss.phases).toHaveLength(11)
    expect(new Set(boss.phases.map(phase => phase.monsterName))).toEqual(new Set([raw.name]))
    expect(new Set(boss.phases.map(phase => phase.stunValue))).toEqual(new Set([17585.05]))
  })

  it('applyBossRoom 引擎保留 952.8/476.4 原始浮点，UI defense 仍为 953/476', async () => {
    const { config } = await setupHarness([])
    for (const [exact, display] of [[952.8000000000001, 953], [476.40000000000003, 476]] as const) {
      const hit = presets.bosses.flatMap(boss => boss.phases.map(phase => ({ boss, phase })))
        .find(({ phase }) => phase.defenseExact === exact)
      expect(hit, `缺 defenseExact=${exact} 样本`).toBeDefined()
      expect(hit!.phase.defense).toBe(display)
      applyBossRoom(config, hit!.boss, hit!.phase)
      expect(config.enemy.defense).toBe(exact)
    }
  })
})
