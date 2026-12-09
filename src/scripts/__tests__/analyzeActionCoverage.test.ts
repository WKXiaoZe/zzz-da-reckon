// @zc-candidate action-coverage-unknown-triage-2026-12-09
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { analyzeActionCoverage, extractLocalMoveEvidence, parseArgs, parseProducerReference } from '../../../scripts/analyze-action-coverage.mjs'
import type { ActionCoverageEntry, ActionCoverageExpression } from '../../../scripts/analyze-action-coverage.mjs'

describe('analyze-action-coverage · 可复现基线', () => {
  it('producer引用保留子目录与符号，不猜角色实现', () => {
    expect(parseProducerReference('claret/executions.ts#buildClaretExecutions')).toEqual({
      file: 'claret/executions.ts',
      symbol: 'buildClaretExecutions',
    })
  })

  it('level 0 固定62个动态producer且全部保留未知', () => {
    const root = fileURLToPath(new URL('../../..', import.meta.url))
    const result = analyzeActionCoverage({ root, parserLevel: 0 })
    expect(result.baselineUnknown).toBe(62)
    expect(result.unknown).toBe(62)
    expect(result.resolved).toBe(0)
    expect(result.entries.some((row: ActionCoverageEntry) => row.producer.startsWith('claret/executions.ts#'))).toBe(true)
  })

  it('level 1展开本地对象常量与数组分支，未解析表达式仍显式保留', () => {
    const evidence = extractLocalMoveEvidence(`
      const MOVE = { foo: '1471001' }
      const IDS = ['1201001', '1201002']
      function buildX(rows, cfg, i) {
        rows.push({ moveId: MOVE.foo })
        rows.push({ moveId: IDS[i] })
      }
    `, 'buildX')
    expect(evidence.moveIds).toEqual(['1201001', '1201002', '1471001'])
    expect(evidence.unresolvedExpressions).toEqual([])
    expect(evidence.directMoveProperties).toBe(2)
    const partial = extractLocalMoveEvidence(`function buildX(rows, cfg) { rows.push({ moveId: cfg.exSpecialMoveId }) }`, 'buildX')
    expect(partial.moveIds).toEqual([])
    expect(partial.unresolvedExpressions).toEqual(['cfg.exSpecialMoveId'])
  })

  it('level 2解析cfg赋值、外部常量probe和本地helper', () => {
    const source = `
      function buildXCharConfig() { return { eyeMoveId: '1561004' } }
      function helper(rows) { rows.push({ moveId: EXTERNAL_ID }) }
      function buildX(rows, cfg) { helper(rows); rows.push({ moveId: cfg.eyeMoveId }) }
    `
    const evidence = extractLocalMoveEvidence(source, 'buildX', {
      followLocalHelpers: true,
      resolveExternal: (expression: ActionCoverageExpression) => expression === 'EXTERNAL_ID' ? ['1451007'] : [],
    })
    expect(evidence.moveIds).toEqual(['1451007', '1561004'])
    expect(evidence.unresolvedExpressions).toEqual([])
  })

  it('CLI拒绝未知参数，level与json参数可复现', () => {
    expect(parseArgs(['--level', '0', '--json', '/tmp/action.json'])).toEqual({
      parserLevel: 0,
      jsonPath: '/tmp/action.json',
    })
    expect(() => parseArgs(['--write'])).toThrow('unknown argument')
  })
})
