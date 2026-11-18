/**
 * 对比页「局内滑块」清单判据（`composables/compareMechanicSliders.ts`）。
 *
 * 用户口径 2026-11-18：「我修改一条难度曲线他的所有内置局内滑块」——对比页要能直接改
 * 当前这批队伍里每个角色声明的机制滑块。本文件钉住三件事：
 *  ① **清单来源 = 模块声明**（不是页面手抄的角色白名单）：换角色/新增滑块自动跟上；
 *  ② **并集去重**：同一 id 只出一行（否则同一物理滑块两个入口互相打脸）；
 *  ③ **百分比换算单源**：声明值 0..1 ↔ 屏幕值 0..100，读写往返逐位相等，清空回落声明默认。
 *
 * 反空洞：只断言「清单非空」会让模块声明被删光时仍然绿 ⇒ 每条都用**模块真声明**做对照。
 */
import { describe, expect, it } from 'vitest'
import { getAgentMechanic } from '@/mechanics'
import { compareSliderRows } from '@/composables/compareMechanicSliders'
import {
  isMechanicSettingCustomized,
  mechanicSettingDisplayMax,
  mechanicSettingDisplayMin,
  mechanicSettingDisplayStep,
  mechanicSettingDisplayValue,
  mechanicSettingRawValue,
} from '@/composables/mechanicSettingDisplay'
import type { MechanicSetting } from '@/types/resource'

const LYCAON = '1141'

/** 某角色的第一个声明滑块 id（⚠ 滑块 id 是**模块命名空间**如 `lycaon.*`，不是 agentId 前缀） */
function firstSettingId(agentId: string): string {
  const id = getAgentMechanic(agentId)?.settings?.[0]?.id
  expect(id, `${agentId} 应声明至少一个机制滑块（夹具前提）`).toBeTruthy()
  return id!
}

describe('compareSliderRows · 清单来源 = 模块声明', () => {
  it('单队：清单 == 该队各槽模块声明的并集（顺序 = 槽位 × 模块内声明顺序）', () => {
    const team = ['1611', LYCAON, '1211']
    const got = compareSliderRows([team])
    const expected: string[] = []
    const seen = new Set<string>()
    for (const id of team) {
      for (const s of getAgentMechanic(id)?.settings ?? []) {
        if (seen.has(s.id)) continue
        seen.add(s.id)
        expected.push(s.id)
      }
    }
    expect(got.map(r => r.setting.id)).toEqual(expected)
    // 确认夹具真的带滑块（否则上面是 0 == 0 的恒等式）
    expect(expected.length).toBeGreaterThan(0)
  })

  it('多队：按组顺序汇总并去重（同一 id 只出一行，owner 记全部声明者）', () => {
    const a = compareSliderRows([['1611', LYCAON], [LYCAON, '1211']])
    const ids = a.map(r => r.setting.id)
    expect(new Set(ids).size).toBe(ids.length)
    const lycaonRow = a.find(r => r.setting.id === firstSettingId(LYCAON))
    expect(lycaonRow).toBeTruthy()
    expect(lycaonRow!.ownerAgentIds).toEqual([LYCAON])
  })

  it('空槽 / 空 id / 未知 id ⇒ 跳过，不抛错', () => {
    expect(compareSliderRows([['', null, undefined]])).toEqual([])
    expect(compareSliderRows([['no-such-agent']])).toEqual([])
    const mixed = compareSliderRows([[null, LYCAON, '']])
    expect(mixed.length).toBeGreaterThan(0)
    expect(mixed.every(r => r.ownerAgentIds.includes(LYCAON))).toBe(true)
  })

  it('同一角色重复出现在多个槽 ⇒ 仍然只出一行', () => {
    const rows = compareSliderRows([[LYCAON, LYCAON, LYCAON]])
    const ids = rows.map(r => r.setting.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(rows.every(r => r.ownerAgentIds.length === 1)).toBe(true)
  })
})

describe('百分比换算 · 声明值 ↔ 屏幕值（单源）', () => {
  const pct: MechanicSetting = { id: 'x.pct', label: 'p', description: '', default: 0.4, min: 0, max: 1, step: 0.05, suffix: '%' }
  const plain: MechanicSetting = { id: 'x.plain', label: 'p', description: '', default: 3, min: 0, max: 9, step: 1 }

  it('suffix % ⇒ 屏幕 = 声明 ×100（上下限/步长同源换算）', () => {
    expect(mechanicSettingDisplayValue(pct, 0.4)).toBeCloseTo(40, 10)
    expect(mechanicSettingRawValue(pct, 40)).toBeCloseTo(0.4, 10)
    expect(mechanicSettingDisplayMin(pct)).toBe(0)
    expect(mechanicSettingDisplayMax(pct)).toBe(100)
    expect(mechanicSettingDisplayStep(pct)).toBeCloseTo(5, 10)
  })

  it('无 suffix ⇒ 原值直出', () => {
    expect(mechanicSettingDisplayValue(plain, 3)).toBe(3)
    expect(mechanicSettingRawValue(plain, 3)).toBe(3)
    expect(mechanicSettingDisplayMin(plain)).toBe(0)
    expect(mechanicSettingDisplayMax(plain)).toBe(9)
    expect(mechanicSettingDisplayStep(plain)).toBe(1)
  })

  it('清空（null）⇒ 回落**声明值域**的默认，不是 0、也不再除 100（实测踩过的坑）', () => {
    expect(mechanicSettingRawValue(pct, null)).toBe(pct.default)
    expect(mechanicSettingRawValue(plain, undefined)).toBe(plain.default)
    expect(mechanicSettingRawValue(pct, Number.NaN)).toBe(pct.default)
  })

  /**
   * 屏幕值必须抹掉二进制浮点噪声：实测 0.07 × 100 = 7.000000000000001，
   * 直接回给 n-input-number 用户就看到一串尾巴（实机点通时抓到，页面体检的「未格式化数值」同源）。
   */
  it('屏幕值不留浮点噪声（0.07 → 7，不是 7.000000000000001）', () => {
    expect(mechanicSettingDisplayValue(pct, 0.07)).toBe(7)
    expect(mechanicSettingDisplayValue(pct, 0.29)).toBe(29)
    expect(mechanicSettingDisplayValue(pct, 0.57)).toBe(57)
    // 上下限/步长同源（声明里 0.05 一类小数同样会带噪声）
    const tricky: MechanicSetting = { id: 'x.t', label: 't', description: '', default: 0.3, min: 0.07, max: 0.93, step: 0.07, suffix: '%' }
    expect(mechanicSettingDisplayMin(tricky)).toBe(7)
    expect(mechanicSettingDisplayMax(tricky)).toBe(93)
    expect(mechanicSettingDisplayStep(tricky)).toBe(7)
  })

  it('读写往返逐位相等（0 / 中值 / 满值三点）', () => {
    for (const v of [0, 0.37, 1]) {
      expect(mechanicSettingRawValue(pct, mechanicSettingDisplayValue(pct, v))).toBeCloseTo(v, 12)
    }
  })
})

describe('isMechanicSettingCustomized · 面板要如实标出「改过」', () => {
  const s: MechanicSetting = { id: 'x', label: 'x', description: '', default: 0.5 }

  it('未写过 / 等于默认 ⇒ false；偏离默认 ⇒ true', () => {
    expect(isMechanicSettingCustomized(s, undefined)).toBe(false)
    expect(isMechanicSettingCustomized(s, Number.NaN)).toBe(false)
    expect(isMechanicSettingCustomized(s, 0.5)).toBe(false)
    expect(isMechanicSettingCustomized(s, 0.25)).toBe(true)
    expect(isMechanicSettingCustomized(s, 0)).toBe(true)
  })
})

