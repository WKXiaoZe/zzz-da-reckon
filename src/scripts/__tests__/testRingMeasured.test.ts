import { describe, expect, it } from 'vitest'
import { createVersionFingerprint } from '../../../scripts/gen-test-ring.mjs'
import { resolveDurationFreshness } from '../../../scripts/test-ring.mjs'

const A = 'a'.repeat(40)
const B = 'b'.repeat(40)
const generatorSha256 = 'g'.repeat(64)
const manifestSha256 = 'm'.repeat(64)
const fingerprint = (sourceHead: string) => createVersionFingerprint({ sourceHead, generatorSha256, manifestSha256 })
const documentAt = (sourceHead = A) => ({
  schemaVersion: 2, sourceHead, generatorSha256, manifestSha256,
  versionFingerprint: fingerprint(sourceHead),
})
const current = { currentHead: A, generatorSha256, manifestSha256 }

describe('measured 版本指纹', () => {
  it('同 source HEAD / generator / manifest = fresh', () => {
    expect(resolveDurationFreshness(documentAt(), current)).toMatchObject({ stale: false, reasons: [] })
  })

  it('只提交实测表或文档导致 HEAD 前移，不制造伪 stale', () => {
    const result = resolveDurationFreshness(documentAt(), { ...current, currentHead: B, sourceChanged: false })
    expect(result).toMatchObject({ stale: false, effectiveSourceHead: A })
  })

  it('source HEAD 后有实质源码 diff = 旧读数显式 stale', () => {
    const result = resolveDurationFreshness(documentAt(), { ...current, currentHead: B, sourceChanged: true })
    expect(result.stale).toBe(true)
    expect(result.reasons).toContain('source-head')
    expect(result.currentVersionFingerprint).not.toBe(documentAt().versionFingerprint)
  })

  it('生成器或 manifest 任一变化都 stale', () => {
    expect(resolveDurationFreshness(documentAt(), { ...current, generatorSha256: 'x'.repeat(64) }).reasons)
      .toContain('generator')
    expect(resolveDurationFreshness(documentAt(), { ...current, manifestSha256: 'x'.repeat(64) }).reasons)
      .toContain('manifest')
  })

  it('旧 schema 缺指纹时不得冒充 fresh', () => {
    expect(resolveDurationFreshness({ measuredHead: 'c1bdc3ca' }, current).reasons).toContain('legacy-schema')
  })
})
