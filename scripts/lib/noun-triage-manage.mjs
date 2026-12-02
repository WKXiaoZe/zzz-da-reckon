/**
 * 判据 13「名词表」四态检测的纯函数实现。
 *
 * 输入全部显式注入，不读文件、不依赖仓库状态；源/账文件是否缺失仍由调用方判定。
 * 四态 = modeled（有消费锚）/ deferred（有挂账）/ outOfScope（产品边界外）/ unhandled（红）。
 * outOfScope 不是删键：源键集仍须完整划分，且 reason + scope + since 必填。
 * remainingWorkload 只计算 deferred + unhandled，范围外不计入真债。
 */
// @fact engine:guards/名词表四态 口径: outOfScope保留源键且必须有reason/scope/since，剩余工作量只计deferred+unhandled | 据 主代理改派@2026-12-03 | 验 src/scripts/__tests__/nounTriageManage.test.ts | 锚 scripts/lib/noun-triage-manage.mjs#auditNounTriage | 信 确认

export const NOUN_STATES = ['modeled', 'deferred', 'outOfScope', 'unhandled']

/** 范围外的产品边界词；键区间规则只负责活动词条，其他边界可显式登记。 */
export const NOUN_OUT_OF_SCOPE_SCOPES = ['活动', '剧情', 'UI', '卡牌', '订单', '活动武备']

/**
 * 活动词条按源键区间归类，避免「连携/异放/普攻」等同名词被按名字误并入常驻战斗。
 * 武备虽含活动内战斗修正，但依赖独立活动装备系统，不属于当前常驻伤害计算器边界。
 */
export const NOUN_OUT_OF_SCOPE_RULES = [
  {
    min: 4000001,
    max: 4000011,
    scope: '订单',
    reason: '订单与海产小游戏只结算订单分数、订单类型和素材，不进入战斗伤害计算管线',
  },
  {
    min: 4000012,
    max: 4000035,
    scope: '活动武备',
    reason: '限时活动武备依赖独立活动装备系统；即使含活动内数值修正，也不属于常驻代理人或敌人伤害建模',
  },
  {
    min: 4000036,
    max: 4000054,
    scope: '卡牌',
    reason: '火苗卡牌小游戏只结算卡牌、手牌、出售与升星效果，不进入战斗伤害计算管线',
  },
]

/** 返回源键命中的范围外规则；非活动键或越界键返回 null。 */
export function nounOutOfScopeRule(key) {
  if (!/^\d+$/.test(String(key))) return null
  const id = Number(key)
  return NOUN_OUT_OF_SCOPE_RULES.find(rule => id >= rule.min && id <= rule.max) ?? null
}

const missingAnchorResolver = () => ({ ok: false, reason: 'missing-resolver' })

/**
 * 校验一份已经读入内存的源名词表与三/四态对账。
 *
 * 与旧 check-guards 内联版相同：键集相等、evidence 非空、modeled 锚可解析、
 * deferred 有 registeredAt + since、unhandled 即红、源键数不得低于 minKeys。
 * 新增：outOfScope 有 reason + scope + since，且活动键的 scope/reason 必须匹配区间规则。
 * 返回的 deferred 为源键数组，供 remainingWorkload 统一计量。
 */
export function auditNounTriage({
  source = {},
  triage = {},
  resolveAnchor = missingAnchorResolver,
  minKeys = 0,
} = {}) {
  const entries = triage.entries ?? {}
  const sourceKeys = Object.keys(source)
  const triagedKeys = Object.keys(entries)
  const missing = sourceKeys.filter(key => !triagedKeys.includes(key))
  const extra = triagedKeys.filter(key => !sourceKeys.includes(key))
  const badState = []
  const noEvidence = []
  const brokenAnchor = []
  const noRegister = []
  const badOutOfScope = []
  const deferred = []
  const unhandled = []
  const sourceShrunk = sourceKeys.length < minKeys
    ? [`源键数 ${sourceKeys.length} < 冻结下限 ${minKeys} → 源是外部事实面，不该变少；确需下调必须先说明为什么源可以变少`]
    : []

  for (const [key, entry] of Object.entries(entries)) {
    if (!NOUN_STATES.includes(entry.state)) {
      badState.push(`${key} ${entry.name ?? ''} → state=${entry.state}`)
    }
    if (!entry.evidence?.trim()) noEvidence.push(`${key} ${entry.name ?? ''}`)

    if (entry.state === 'modeled') {
      const resolution = resolveAnchor(entry.anchor)
      if (!resolution.ok) {
        brokenAnchor.push(`${key} ${entry.name ?? ''} → ${entry.anchor ?? '(缺锚)'}（${resolution.reason}）`)
      }
    }
    if (entry.state === 'deferred') {
      deferred.push(key)
      if (!entry.registeredAt || !entry.since) {
        noRegister.push(`${key} ${entry.name ?? ''} → registeredAt=${entry.registeredAt ?? '(缺)'} since=${entry.since ?? '(缺)'}`)
      }
    }
    if (entry.state === 'outOfScope') {
      const absent = ['reason', 'scope', 'since'].filter(field =>
        typeof entry[field] !== 'string' || !entry[field].trim())
      const invalidScope = !absent.includes('scope') && !NOUN_OUT_OF_SCOPE_SCOPES.includes(entry.scope)
      const rule = nounOutOfScopeRule(key)
      const ruleMismatch = rule && !absent.includes('scope') && !absent.includes('reason')
        && (entry.scope !== rule.scope || entry.reason !== rule.reason)
      if (absent.length > 0 || invalidScope || ruleMismatch) {
        const problems = [
          ...(absent.length > 0 ? [`缺 ${absent.join('/')}`] : []),
          ...(invalidScope ? [`scope 非法=${entry.scope}`] : []),
          ...(ruleMismatch ? [`应按源键规则 scope=${rule.scope} / reason=${rule.reason}`] : []),
        ]
        badOutOfScope.push(`${key} ${entry.name ?? ''} → ${problems.join('；')}`)
      }
    }
    if (entry.state === 'unhandled') {
      unhandled.push(`${key} ${entry.name ?? ''}｜${entry.evidence ?? '（无证据）'}`)
    }
  }

  const ok = missing.length === 0 && extra.length === 0 && badState.length === 0
    && noEvidence.length === 0 && brokenAnchor.length === 0 && noRegister.length === 0
    && badOutOfScope.length === 0 && unhandled.length === 0 && sourceShrunk.length === 0
  return {
    ok,
    source,
    triage,
    sourceKeys,
    missing,
    extra,
    badState,
    noEvidence,
    brokenAnchor,
    noRegister,
    badOutOfScope,
    deferred,
    unhandled,
    sourceShrunk,
  }
}

/** 名词表真债 = 未处理 + 已挂账；范围外与已建模均不是剩余工作量。 */
export function remainingWorkload(result) {
  return result.unhandled.length + result.deferred.length
}
