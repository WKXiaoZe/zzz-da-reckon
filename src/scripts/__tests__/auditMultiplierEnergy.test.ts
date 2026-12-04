import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  auditMultiplierEnergy,
  buildUnitEvidence,
  classifyEnergyValues,
  parseArgs,
  parseSpConsume,
  readCatalogEnergyCost,
  runAudit,
  STANDARD_ENERGY_VALUES,
} from '../../../scripts/audit-multiplier-energy.mjs'

describe('audit-multiplier-energy · 字段解析', () => {
  it('sp_consume 只接受有限非负 number，不偷偷换算字符串或倍率', () => {
    expect(parseSpConsume(0)).toEqual({ value: 0, issue: null })
    expect(parseSpConsume(96666)).toEqual({ value: 96666, issue: null })
    for (const value of ['40', null, undefined, Number.NaN, Number.POSITIVE_INFINITY, -1]) {
      expect(parseSpConsume(value)).toEqual({ value: null, issue: 'invalid-sp_consume' })
    }
  })

  it('Energy Cost 严格取标量；闪能、多段和每秒费用保留原值并识别正值', () => {
    expect(readCatalogEnergyCost({ 'Energy Cost': '40' })).toMatchObject({
      canonicalValue: 40,
      anyPositive: true,
      issue: null,
    })
    expect(readCatalogEnergyCost({ 'Energy Cost': '40/s' }).issue).toBe('invalid-Energy-Cost')
    const alternate = readCatalogEnergyCost({
      'Energy Cost to Use': '40',
      'Continuous Spray Energy Cost': '12.5/s',
    })
    expect(alternate.canonicalValue).toBeNull()
    expect(alternate.anyPositive).toBe(true)
    expect(alternate.costs.map(cost => cost.numericPrefix)).toEqual([40, 12.5])
  })
})

describe('audit-multiplier-energy · 单位证据', () => {
  it('20/40/60/80 的 catalog 正值若 raw 全为 0，不能反推任何换算系数', () => {
    const rows = STANDARD_ENERGY_VALUES.map((value, index) => ({
      agentId: '9001',
      moveId: String(9001001 + index),
      name: '样本' + value,
      gachabaseValue: 0,
      catalogCanonicalValue: value,
    }))
    const evidence = buildUnitEvidence(rows, { number: rows.length }, [])
    expect(evidence.sameUnitProven).toBe(false)
    expect(evidence.positivePairCount).toBe(0)
    expect(evidence.scaleApplied).toBe(1)
    expect(Object.keys(evidence.standardSamples)).toEqual(['20', '40', '60', '80'])
    expect(evidence.conclusion).toContain('无法校准')
  })
})

describe('audit-multiplier-energy · A/B/C/D 分类', () => {
  it.each([
    ['A', 20, undefined],
    ['B', 0, { 'Energy Cost': '40' }],
    ['B', 0, { 'Flash Energy Cost': '40' }],
    ['B', 0, { 'Charged Attack Energy Cost': '20 Energy/sec', 'Bombard Energy Cost': '60' }],
    ['C', 40, { 'Energy Cost': '60' }],
    ['D', 40, { 'Energy Cost': '40' }],
    ['D', 0, undefined],
  ] as const)('%s: raw=%j catalog=%j', (category, raw, energyCost) => {
    expect(classifyEnergyValues(raw, readCatalogEnergyCost(energyCost)).category).toBe(category)
  })

  it('raw 正值对 catalog 标量零、以及非标准双正不硬塞进 A/C/D', () => {
    expect(classifyEnergyValues(40, readCatalogEnergyCost({ 'Energy Cost': '0' }))).toMatchObject({
      category: null,
      reason: 'raw-positive-catalog-zero',
    })
    expect(classifyEnergyValues(40, readCatalogEnergyCost({ 'Flash Energy Cost': '40' }))).toMatchObject({
      category: null,
      reason: 'noncanonical-both-positive',
    })
  })
})

describe('audit-multiplier-energy · unmatched 与全量分母', () => {
  it('raw-only、catalog-only、非法 raw、非标准双正全部显式保留', () => {
    const result = auditMultiplierEnergy({
      rawAgents: [{
        agentId: '9001',
        file: 'synthetic.json',
        skills: [
          { id: 9001001, sp_consume: 0 },
          { id: 9001999, sp_consume: 20 },
          { id: 9001003, sp_consume: '0' },
          { id: 9001004, sp_consume: 40 },
        ],
      }],
      agentSkills: [{
        agentId: '9001',
        name: { zhCN: '合成角色' },
        categories: [{
          id: 'special',
          moves: [
            { id: '9001001', name: { zhCN: '双方都有' }, energyCost: { 'Energy Cost': '40' } },
            { id: '9001002', name: { zhCN: '只有 catalog' }, energyCost: { 'Energy Cost': '20' } },
            { id: '9001003', name: { zhCN: '非法 raw' } },
            { id: '9001004', name: { zhCN: '非标准双正' }, energyCost: { 'Flash Energy Cost': '40' } },
          ],
        }],
      }],
    })
    expect(result.counts).toMatchObject({ A: 0, B: 1, C: 0, D: 0, unmatchedRaw: 3, unmatchedCatalog: 1 })
    expect(result.accounting).toMatchObject({
      rawSkills: 4,
      rawAccounted: 4,
      rawComplete: true,
      catalogMoves: 4,
      catalogAccounted: 4,
      catalogComplete: true,
    })
    expect(result.unmatched.map(row => [row.moveId, row.reason])).toEqual([
      ['9001002', 'catalog-move-not-in-raw'],
      ['9001003', 'invalid-sp_consume'],
      ['9001004', 'noncanonical-both-positive'],
      ['9001999', 'raw-move-not-in-catalog'],
    ])
    expect(result.unmatched.every(row => row.agentId && row.moveId && row.name)).toBe(true)
  })
})

describe('audit-multiplier-energy · CLI 与真实全库', () => {
  it('--json/--md 都接收独立输出路径，缺路径或未知参数大声失败', () => {
    const options = parseArgs(['--json', 'tmp/audit.json', '--md', 'tmp/audit.md'])
    expect(options.jsonPath?.endsWith('tmp/audit.json')).toBe(true)
    expect(options.mdPath?.endsWith('tmp/audit.md')).toBe(true)
    expect(() => parseArgs(['--json'])).toThrow('--json requires a path')
    expect(() => parseArgs(['--write'])).toThrow('unknown argument')
  })

  it('真实全库每条均入账；已知 20/40/60/80 样本提供 raw=0 的反证', () => {
    const root = fileURLToPath(new URL('../../..', import.meta.url))
    const result = runAudit({ root })
    expect(result.status).toBe('done')
    expect(result.sources?.readErrors).toEqual([])
    expect(result.sources?.rawFilesRead).toBe(result.sources?.rawFiles)
    expect(result.accounting.rawComplete).toBe(true)
    expect(result.accounting.catalogComplete).toBe(true)
    expect(result.unitEvidence.rawTypeCounts).toEqual({ number: result.accounting.rawSkills })
    expect(result.unitEvidence.sameUnitProven).toBe(false)
    for (const expected of STANDARD_ENERGY_VALUES) {
      const samples = result.unitEvidence.standardSamples[String(expected)]
      expect(samples.length).toBeGreaterThan(0)
      expect(samples.every(row => row.gachabaseValue === 0 && row.catalogValue === expected)).toBe(true)
    }
  })
})
