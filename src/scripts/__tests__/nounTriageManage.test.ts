import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  NOUN_OUT_OF_SCOPE_SCOPES,
  NOUN_STATES,
  auditNounTriage,
  nounOutOfScopeRule,
  remainingWorkload,
} from '../../../scripts/lib/noun-triage-manage.mjs'

const ROOT = resolve(__dirname, '../../..')
const SOURCE = {
  '2000002': { name: '[秽盾]' },
  '3000001': { name: '[以太帷幕]' },
}
const evidence = { evidence: '已逐条核对原文与产品边界' }
const deferred = {
  ...evidence,
  state: 'deferred',
  registeredAt: 'docs/X.md:1',
  since: '2026-09-13',
}
const outOfScope = {
  ...evidence,
  state: 'outOfScope',
  scope: '剧情',
  reason: '剧情文本不进入伤害计算管线',
  since: '2026-12-03',
}
const okResolve = () => ({ ok: true, reason: 'symbol' })
const audit = (entries: Record<string, any>, source: Record<string, unknown> = SOURCE, minKeys = 0) =>
  auditNounTriage({ source, triage: { entries }, resolveAnchor: okResolve, minKeys })

describe('名词表四态纯检测：旧判据回归', () => {
  it('源键缺失或多出都红，且键集相等才绿', () => {
    const valid = audit({ '2000002': deferred, '3000001': outOfScope })
    expect(valid.ok).toBe(true)
    const missing = audit({ '2000002': deferred })
    expect(missing.ok).toBe(false)
    expect(missing.missing).toEqual(['3000001'])
    const extra = audit({ ...valid.triage.entries, '9999999': unhandledEntry() })
    expect(extra.ok).toBe(false)
    expect(extra.extra).toEqual(['9999999'])
  })

  it('modeled 断锚红，可解析锚绿', () => {
    const entries = {
      '2000002': { ...evidence, state: 'modeled', anchor: 'src/x.ts#gone' },
      '3000001': outOfScope,
    }
    const broken = auditNounTriage({
      source: SOURCE,
      triage: { entries },
      resolveAnchor: () => ({ ok: false, reason: 'file-missing' }),
    })
    expect(broken.ok).toBe(false)
    expect(broken.brokenAnchor).toHaveLength(1)
    expect(audit(entries).ok).toBe(true)
  })

  it('deferred 缺 registeredAt 或 since 都红', () => {
    for (const field of ['registeredAt', 'since']) {
      const entry = { ...deferred, [field]: undefined }
      const result = audit({ '2000002': entry, '3000001': outOfScope })
      expect(result.ok, field).toBe(false)
      expect(result.noRegister).toHaveLength(1)
    }
  })

  it('unhandled 有任何一条都红并计入真债', () => {
    const result = audit({ '2000002': unhandledEntry(), '3000001': outOfScope })
    expect(result.ok).toBe(false)
    expect(result.unhandled).toHaveLength(1)
    expect(remainingWorkload(result)).toBe(1)
  })

  it('源键数低于 minKeys 红，堵住清空源假绿通道', () => {
    const result = audit({ '2000002': deferred }, { '2000002': SOURCE['2000002'] }, 2)
    expect(result.ok).toBe(false)
    expect(result.sourceShrunk).toHaveLength(1)
    expect(result.sourceShrunk[0]).toContain('1 < 冻结下限 2')
  })
})

describe('名词表四态纯检测：outOfScope 负控', () => {
  it.each(['reason', 'scope', 'since'])('outOfScope 缺 %s 红', field => {
    const entry = { ...outOfScope, [field]: undefined }
    const result = audit({ '2000002': deferred, '3000001': entry })
    expect(result.ok).toBe(false)
    expect(result.badOutOfScope).toHaveLength(1)
    expect(result.badOutOfScope[0]).toContain(field)
  })

  it('outOfScope 的 scope 必须在枚举内', () => {
    const result = audit({
      '2000002': deferred,
      '3000001': { ...outOfScope, scope: '随便写' },
    })
    expect(result.ok).toBe(false)
    expect(result.badOutOfScope[0]).toContain('scope 非法')
    expect(NOUN_OUT_OF_SCOPE_SCOPES).toContain(outOfScope.scope)
  })

  it('活动键必须匹配区间规则，不能按同名战斗词手填其他 scope', () => {
    expect(nounOutOfScopeRule('4000026')?.scope).toBe('活动武备')
    const entry = {
      ...evidence,
      state: 'outOfScope',
      scope: '剧情',
      reason: '误把活动异放武备当剧情',
      since: '2026-12-03',
    }
    const result = audit({ '4000026': entry }, { '4000026': { name: '异放' } })
    expect(result.ok).toBe(false)
    expect(result.badOutOfScope[0]).toContain('应按源键规则')
  })

  it('增加 outOfScope 不改变 remainingWorkload，改挂账才增加真债', () => {
    const entries = {
      '2000002': deferred,
      '3000001': outOfScope,
      '4000001': {
        ...evidence,
        state: 'outOfScope',
        scope: nounOutOfScopeRule('4000001')!.scope,
        reason: nounOutOfScopeRule('4000001')!.reason,
        since: '2026-12-03',
      },
    }
    const source = { ...SOURCE, '4000001': { name: '基础工艺' } }
    const result = audit(entries, source)
    expect(result.ok).toBe(true)
    expect(remainingWorkload(result)).toBe(1)
    const moreOutOfScope = audit({
      ...entries,
      '4000036': {
        ...evidence,
        state: 'outOfScope',
        scope: nounOutOfScopeRule('4000036')!.scope,
        reason: nounOutOfScopeRule('4000036')!.reason,
        since: '2026-12-03',
      },
    }, { ...source, '4000036': { name: '力量' } })
    expect(remainingWorkload(moreOutOfScope)).toBe(1)
    const nowDeferred = audit({ ...entries, '3000001': deferred }, source)
    expect(remainingWorkload(nowDeferred)).toBe(2)
  })

  it('四态常量显式包含 outOfScope，合法范围外自身不红', () => {
    expect(NOUN_STATES).toEqual(['modeled', 'deferred', 'outOfScope', 'unhandled'])
    const result = audit({ '2000002': deferred, '3000001': outOfScope })
    expect(result.badOutOfScope).toEqual([])
    expect(result.unhandled).toEqual([])
    expect(result.ok).toBe(true)
  })
})

describe('名词表真实数据', () => {
  it('141 个源键完整划分：54 条范围外，剩余真债恰好 5 条', () => {
    const source = JSON.parse(readFileSync(join(ROOT, 'data/raw/nanoka_missing/noun_3.3.12.json'), 'utf8'))
    const triage = JSON.parse(readFileSync(join(ROOT, 'scripts/lib/noun-triage.json'), 'utf8'))
    const result = auditNounTriage({ source, triage, resolveAnchor: okResolve, minKeys: 141 })
    const entries = Object.values(triage.entries) as any[]
    expect(result.sourceKeys).toHaveLength(141)
    expect(result.badOutOfScope).toEqual([])
    expect(result.missing).toEqual([])
    expect(result.extra).toEqual([])
    expect(entries.filter(entry => entry.state === 'outOfScope')).toHaveLength(54)
    expect(result.deferred).toEqual(['1000022', '1000023', '1000032', '2000001', '2000004'])
    expect(remainingWorkload(result)).toBe(5)
    const scopes = entries.reduce<Record<string, number>>((counts, entry) => {
      if (entry.state === 'outOfScope') counts[entry.scope] = (counts[entry.scope] ?? 0) + 1
      return counts
    }, {})
    expect(scopes).toEqual({ 订单: 11, 活动武备: 24, 卡牌: 19 })
    expect(result.ok).toBe(true)
  })
})

function unhandledEntry() {
  return { ...evidence, state: 'unhandled' }
}
