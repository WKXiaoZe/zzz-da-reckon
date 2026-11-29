import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { setupHarness } from '@/test/harness'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { wEngineEffectRequirementMet } from '@/core/wengineConditions'

const CAT = JSON.parse(readFileSync('/home/kaua/projects/zzz-calculator/public/static/catalog.json', 'utf8'))
const W = CAT.wEngines.find((x: any) => String(x.id) === '14141')
const SELF = W.effect.selfBuff.effects[0]
const TEAM = W.effect.teamBuff.effects[0]

describe('14141 狸法七变化 · 门槛与覆盖率', () => {
  it('selfBuff 掌控段：物理属性才发动', () => {
    expect(SELF.requirement?.attribute).toBe('physical')
    // 柚叶(physical) 吃
    expect(wEngineEffectRequirementMet(SELF.requirement, { wearerAttribute: 'physical' })).toBe(true)
    // 丽娜(electric) / 其他属性 不吃
    expect(wEngineEffectRequirementMet(SELF.requirement, { wearerAttribute: 'electric' })).toBe(false)
    expect(wEngineEffectRequirementMet(SELF.requirement, { wearerAttribute: 'fire' })).toBe(false)
  })

  it('teamBuff 全队精通：覆盖率钉成常量 1.0（无滑块区间）', () => {
    expect(TEAM.coverage.default).toBe(1)
    expect(TEAM.coverage.min).toBe(1)
    expect(TEAM.coverage.max).toBe(1)
  })

  it('数值未被改动（30/48 与 60/96 原样）', () => {
    expect(SELF.value).toBe(30)
    expect(SELF.modificationValues.value).toEqual([30, 34, 39, 43, 48])
    expect(TEAM.value).toBe(60)
    expect(TEAM.modificationValues.value).toEqual([60, 69, 78, 87, 96])
  })
})
