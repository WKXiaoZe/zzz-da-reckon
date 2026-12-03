import { describe, expect, it } from 'vitest'
import { parsePerHitCsv, summarizePerHitDaze } from '../../../scripts/lib/per-hit-daze.mjs'

const CSV = [
  'seq,damage_owner_kind,damage_owner_id,skill_id,attack_tags,hit_split,daze,daze_requested,damage_unrounded,factors,attacker_named',
  '1,agent,1391,1391005,AttackQTE,1,10,12,100,DamageCal_StunDamageTakeRatio=1,"Fufu, Hot=1"',
  '2,enemy,boss,1391005,AttackQTE,1,0,0,0,DamageCal_StunDamageTakeRatio=1,Boss',
  '3,agent,1391,,ParryAid|AttackAid|ParryAid_H,1,20,20,0,DamageCal_StunDamageTakeRatio=1,Fufu',
  '4,agent,1451,,AttackSpecial|ExSummonHit,0.5,0,0,50,DamageCal_StunDamageTakeRatio=2.05,Lucia',
  '5,agent,1371,anomaly,Disorder,0,5,5,0,DamageCal_StunDamageTakeRatio=1,Yixuan',
  '6,agent,1391,,AttackQTE|NormalQTE|ChainAttack,0.04,2,2,3,DamageCal_StunDamageTakeRatio=1,Fufu',
].join('\n')

describe('per-hit 原始失衡证据', () => {
  it('保留引号 CSV、空技能、零伤害招架与零 hit_split 异常，按 owner 分账', () => {
    const rows = parsePerHitCsv(CSV)
    expect(rows).toHaveLength(6)
    expect(rows[0].attacker_named).toBe('Fufu, Hot=1')
    const out = summarizePerHitDaze(rows)
    expect(out.actual).toBe(37)
    expect(out.requested).toBe(39)
    expect(out.blankSkillActual).toBe(22)
    expect(out.zeroDamageActual).toBe(25)
    expect(out.zeroHitSplitActual).toBe(5)
    expect(out.insideActual).toBe(0)
    expect(out.owners.find(o => o.ownerKind === 'agent' && o.ownerId === '1391')?.actual).toBe(32)
    expect(out.owners.find(o => o.ownerKind === 'agent' && o.ownerId === '1371')?.actual).toBe(5)
    expect(out.owners.find(o => o.ownerKind === 'enemy')?.hitSplit).toBe(1)
    const chain = out.events.find(e => e.ownerId === '1391' && e.attackTags.includes('ChainAttack'))
    expect(chain).toMatchObject({ hitSplit: 0.04, freeHitSplit: 0.04, inAxisHitSplit: 0, actual: 2 })
  })
})
