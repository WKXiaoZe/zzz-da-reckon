import { describe, expect, it } from 'vitest'
import { emptyPanel } from '@/core/panel'
import { createLegacyDirectDmgBonusReader } from '@/core/damageBonusConditions'
import {
  DamageBonusPhase2ComparisonError,
  DamageBonusPhase2HitAttributeError,
  createDamageBonusPhase2MemoryRecorder,
  runDamageBonusPhase2,
  type DamageBonusCalculation,
  type DamageBonusPhase2Calculate,
  type DamageBonusPhase2CalculateRequest,
  type DamageBonusPhase2DiagnosticEvent,
  type DamageBonusPhase2RunOptions,
} from '@/core/damageBonusPhase2Gate'

type FakeInput = Readonly<{ panel: Readonly<{ id: string }>; damage: number }>

function resultOf(damage: number): DamageBonusCalculation {
  return {
    damage,
    breakdown: [
      { label: '攻击力区', formula: 'atk', value: 100, displayValue: '100' },
      { label: '增伤乘区', formula: '1 + 通用10% + 元素10%', value: damage, displayValue: String(damage) },
    ],
  }
}

type FakeOptions = Readonly<{
  mutateConditional?: (result: DamageBonusCalculation) => void
  conditionalCallId?: string
  conditionalSnapshotId?: string
}>

function fakeCalculate(options: FakeOptions = {}) {
  const requests: DamageBonusPhase2CalculateRequest<FakeInput>[] = []
  const calculate: DamageBonusPhase2Calculate<FakeInput, DamageBonusCalculation> = request => {
    requests.push(request)
    const legacyResult = resultOf(request.input.damage)
    const conditionalResult = resultOf(request.input.damage)
    options.mutateConditional?.(conditionalResult)
    const legacy = {
      mode: 'legacy' as const,
      callId: request.callId,
      snapshotId: request.snapshotId,
      result: legacyResult,
    }
    const conditional = {
      mode: 'conditional' as const,
      callId: options.conditionalCallId ?? request.callId,
      snapshotId: options.conditionalSnapshotId ?? request.snapshotId,
      result: conditionalResult,
    }
    if (request.mode === 'comparison') return { kind: 'comparison', legacy, conditional }
    return { kind: 'single', selected: request.mode === 'conditional' ? conditional : legacy }
  }
  return { calculate, requests }
}

const input: FakeInput = { panel: { id: 'panel-object-A' }, damage: 120 }

function runWith(
  calculate: DamageBonusPhase2Calculate<FakeInput, DamageBonusCalculation>,
  mode?: 'legacy' | 'conditional' | 'comparison',
  diagnostics?: DamageBonusPhase2RunOptions<FakeInput, DamageBonusCalculation>['diagnostics'],
) {
  return runDamageBonusPhase2({
    mode,
    snapshotId: 'snapshot-A',
    sourceBuffId: 'buff-evernight-talent',
    input,
    calculate,
    callId: 'call-test-1',
    diagnostics,
  })
}

describe('Phase2 可回退切换适配器', () => {
  it('缺省 legacy；显式 conditional 与 comparison 都只调用一次 calculate', () => {
    const legacyFake = fakeCalculate({ mutateConditional: result => { result.damage = 130 } })
    const legacy = runWith(legacyFake.calculate)
    expect(legacy.mode).toBe('legacy')
    expect(legacy.result.damage).toBe(120)
    expect(legacy.differences).toEqual([])
    expect(legacyFake.requests).toHaveLength(1)
    expect(legacyFake.requests[0].mode).toBe('legacy')
    expect(legacyFake.requests[0].input).toBe(input)

    const conditionalFake = fakeCalculate({ mutateConditional: result => { result.damage = 130 } })
    const conditional = runWith(conditionalFake.calculate, 'conditional')
    expect(conditional.mode).toBe('conditional')
    expect(conditional.result.damage).toBe(130)
    expect(conditionalFake.requests).toHaveLength(1)
    expect(conditionalFake.requests[0].mode).toBe('conditional')

    const comparisonFake = fakeCalculate()
    const comparison = runWith(comparisonFake.calculate, 'comparison')
    expect(comparison.mode).toBe('comparison')
    expect(comparison.result.damage).toBe(120)
    expect(comparison.differences).toEqual([])
    expect(comparisonFake.requests).toHaveLength(1)
    expect(comparisonFake.requests[0].mode).toBe('comparison')
    expect(comparisonFake.requests[0].snapshotId).toBe('snapshot-A')
  })

  it('comparison 失败后保留 legacy 回退并记录结构化诊断，下一次默认调用仍走 legacy', () => {
    const fake = fakeCalculate({ mutateConditional: result => { result.damage += 1 } })
    let error: unknown
    try {
      runWith(fake.calculate, 'comparison')
    } catch (caught) {
      error = caught
    }
    expect(error).toBeInstanceOf(DamageBonusPhase2ComparisonError)
    const comparisonError = error as DamageBonusPhase2ComparisonError
    expect(comparisonError.fallbackResult.damage).toBe(120)
    expect(comparisonError.callId).toBe('call-test-1')
    expect(comparisonError.snapshotId).toBe('snapshot-A')
    expect(comparisonError.sourceBuffId).toBe('buff-evernight-talent')
    expect(comparisonError.differences).toContainEqual(expect.objectContaining({
      path: 'damage', legacy: 120, conditional: 121,
    }))
    expect(JSON.parse(JSON.stringify(comparisonError))).toMatchObject({
      callId: 'call-test-1',
      snapshotId: 'snapshot-A',
      sourceBuffId: 'buff-evernight-talent',
      differences: [expect.objectContaining({ path: 'damage', legacy: 120, conditional: 121 })],
      fallbackResult: expect.objectContaining({ damage: 120 }),
    })
    expect(fake.requests).toHaveLength(1)

    const fallback = runWith(fake.calculate)
    expect(fallback.mode).toBe('legacy')
    expect(fallback.result.damage).toBe(120)
    expect(fake.requests).toHaveLength(2)
    expect(fake.requests[1].mode).toBe('legacy')
  })
})

describe('Phase2 同调用/同快照比较门', () => {
  it('抓 conditional 来自第二次 calculate 调用的 callId 混用', () => {
    const fake = fakeCalculate({ conditionalCallId: 'call-test-2' })
    expect(() => runWith(fake.calculate, 'comparison')).toThrowError(DamageBonusPhase2ComparisonError)
    try {
      runWith(fake.calculate, 'comparison')
    } catch (error) {
      expect(error).toBeInstanceOf(DamageBonusPhase2ComparisonError)
      expect((error as DamageBonusPhase2ComparisonError).differences)
        .toContainEqual(expect.objectContaining({ path: 'conditional.callId' }))
    }
    expect(fake.requests[0].mode).toBe('comparison')
  })

  it('抓 legacy/conditional panel snapshotId 混用', () => {
    const fake = fakeCalculate({ conditionalSnapshotId: 'snapshot-B' })
    try {
      runWith(fake.calculate, 'comparison')
      throw new Error('expected comparison to fail')
    } catch (error) {
      expect(error).toBeInstanceOf(DamageBonusPhase2ComparisonError)
      expect((error as DamageBonusPhase2ComparisonError).differences)
        .toContainEqual(expect.objectContaining({ path: 'conditional.snapshotId' }))
    }
  })

  it.each([
    ['damage', (result: DamageBonusCalculation) => { result.damage += 0.000001 }, 'damage'],
    ['label', (result: DamageBonusCalculation) => { result.breakdown[1].label = '增伤乘区（漂移）' }, 'breakdown[1].label'],
    ['formula', (result: DamageBonusCalculation) => { result.breakdown[1].formula = '1 + 通用20%' }, 'breakdown[1].formula'],
    ['displayValue', (result: DamageBonusCalculation) => { result.breakdown[1].displayValue = '120.000000' }, 'breakdown[1].displayValue'],
    ['breakdown length', (result: DamageBonusCalculation) => { result.breakdown.pop() }, 'breakdown.length'],
  ] as const)('用 Object.is 抓 %s 漂移', (_name, mutate, expectedPath) => {
    const fake = fakeCalculate({ mutateConditional: mutate })
    try {
      runWith(fake.calculate, 'comparison')
      throw new Error('expected comparison to fail')
    } catch (error) {
      expect(error).toBeInstanceOf(DamageBonusPhase2ComparisonError)
      expect((error as DamageBonusPhase2ComparisonError).differences)
        .toContainEqual(expect.objectContaining({ path: expectedPath }))
    }
  })

  it('NaN 与 -0 也按 Object.is 比较', () => {
    const nanInput: FakeInput = { ...input, damage: Number.NaN }
    const nanFake = fakeCalculate({ mutateConditional: result => {
      result.damage = Number.NaN
    } })
    expect(runDamageBonusPhase2({
      mode: 'comparison', snapshotId: 'snapshot-A', sourceBuffId: 'buff-evernight-talent',
      input: nanInput, calculate: nanFake.calculate, callId: 'call-nan',
    }).differences).toEqual([])

    const zeroInput: FakeInput = { ...input, damage: 0 }
    const negativeZeroFake = fakeCalculate({ mutateConditional: result => {
      result.damage = -0
    } })
    expect(() => runDamageBonusPhase2({
      mode: 'comparison', snapshotId: 'snapshot-A', sourceBuffId: 'buff-evernight-talent',
      input: zeroInput, calculate: negativeZeroFake.calculate, callId: 'call-negative-zero',
    })).toThrowError(DamageBonusPhase2ComparisonError)
  })
})

describe('Phase2 缺 hit 属性来源错误', () => {
  it('Phase1 dimension 错误附带具体字段名与来源 buff id', () => {
    const calculate: DamageBonusPhase2Calculate<FakeInput, DamageBonusCalculation> = () => {
      createLegacyDirectDmgBonusReader({ panel: emptyPanel() }).sumDmgBonus({ skillDamageTarget: 'basic' })
      throw new Error('unreachable')
    }
    try {
      runWith(calculate, 'conditional')
      throw new Error('expected missing hit to fail')
    } catch (error) {
      expect(error).toBeInstanceOf(DamageBonusPhase2HitAttributeError)
      const hitError = error as DamageBonusPhase2HitAttributeError
      expect(hitError.field).toBe('element')
      expect(hitError.sourceBuffId).toBe('buff-evernight-talent')
      expect(hitError.message).toContain('hit.element')
      expect(hitError.message).toContain('buff-evernight-talent')
    }
  })

  it('匿名 sourceBuffId 在调用 calculate 前失败', () => {
    const fake = fakeCalculate()
    expect(() => runDamageBonusPhase2({
      snapshotId: 'snapshot-A',
      sourceBuffId: '',
      input,
      calculate: fake.calculate,
    })).toThrowError(/sourceBuffId/)
    expect(fake.requests).toHaveLength(0)
  })
})

function runEvent(callId: string): DamageBonusPhase2DiagnosticEvent {
  return {
    kind: 'run', mode: 'legacy', callId, snapshotId: 'snapshot-A', sourceBuffId: 'buff-1',
    teamId: 'team-1', configId: 'config-1', outcome: 'selected', differenceCount: 0,
  }
}

describe('Phase2 可注入诊断事件', () => {
  it('legacy/conditional/comparison 每次一条 run；长期无差异仍见 conditional=0/legacy=N', () => {
    const recorder = createDamageBonusPhase2MemoryRecorder()
    const diagnostics = { sink: recorder.sink, teamId: 'team-1401', configId: 'config-c6' } as const
    const fake = fakeCalculate()
    runWith(fake.calculate, 'legacy', diagnostics)
    runWith(fake.calculate, 'legacy', diagnostics)
    expect(recorder.summary()).toMatchObject({
      runs: 2, byMode: { legacy: 2, conditional: 0, comparison: 0 }, differences: 0,
    })

    runWith(fake.calculate, 'conditional', diagnostics)
    runWith(fake.calculate, 'comparison', diagnostics)
    expect(recorder.events()).toHaveLength(4)
    for (const [index, mode] of ['legacy', 'legacy', 'conditional', 'comparison'].entries()) {
      expect(recorder.events()[index]).toMatchObject({
        kind: 'run', mode, callId: 'call-test-1', snapshotId: 'snapshot-A',
        sourceBuffId: 'buff-evernight-talent', teamId: 'team-1401', configId: 'config-c6',
      })
    }
    expect(recorder.summary()).toMatchObject({
      runs: 4,
      byMode: { legacy: 2, conditional: 1, comparison: 1 },
      outcomes: { selected: 3, matched: 1, differences: 0, error: 0 },
      differences: 0,
    })
  })

  it('comparison 失败发一条汇总 run 和带 path/旧新值的 difference 事件', () => {
    const recorder = createDamageBonusPhase2MemoryRecorder()
    const fake = fakeCalculate({ mutateConditional: result => { result.damage += 1 } })
    expect(() => runWith(fake.calculate, 'comparison', {
      sink: recorder.sink, teamId: 'team-1', configId: 'config-1',
    })).toThrowError(DamageBonusPhase2ComparisonError)
    expect(recorder.events()).toHaveLength(2)
    expect(recorder.events()[0]).toMatchObject({ kind: 'run', outcome: 'differences', differenceCount: 1 })
    expect(recorder.events()[1]).toMatchObject({
      kind: 'difference', mode: 'comparison', path: 'damage', legacy: 120, conditional: 121,
      callId: 'call-test-1', snapshotId: 'snapshot-A', sourceBuffId: 'buff-evernight-talent',
      teamId: 'team-1', configId: 'config-1',
    })
    expect(recorder.summary()).toMatchObject({ runs: 1, differences: 1 })
  })

  it('内存记录器默认100、可调且>0，超限保留最新并可查询', () => {
    const defaultRecorder = createDamageBonusPhase2MemoryRecorder()
    expect(defaultRecorder.limit).toBe(100)
    defaultRecorder.sink(runEvent('call-default'))
    expect(defaultRecorder.events()).toHaveLength(1)

    const recorder = createDamageBonusPhase2MemoryRecorder({ limit: 2 })
    recorder.sink(runEvent('call-1'))
    recorder.sink(runEvent('call-2'))
    recorder.sink(runEvent('call-3'))
    expect(recorder.limit).toBe(2)
    expect(recorder.events().map(event => event.callId)).toEqual(['call-2', 'call-3'])
    expect(recorder.query({ mode: 'legacy', teamId: 'team-1' })).toHaveLength(2)
    expect(recorder.query({ kind: 'difference' })).toEqual([])
    expect(() => createDamageBonusPhase2MemoryRecorder({ limit: 0 })).toThrowError(/limit/)
  })

  it('诊断 sink 序列化/写入异常不破坏 legacy 返回', () => {
    const fake = fakeCalculate()
    let sinkCalls = 0
    const result = runWith(fake.calculate, 'legacy', {
      sink: () => { sinkCalls += 1; throw new TypeError('simulated JSON serialization failure') },
      teamId: 'team-1', configId: 'config-1',
    })
    expect(result.mode).toBe('legacy')
    expect(result.result.damage).toBe(120)
    expect(fake.requests).toHaveLength(1)
    expect(sinkCalls).toBe(1)
  })
})
