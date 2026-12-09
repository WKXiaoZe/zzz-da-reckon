#!/usr/bin/env node
// @zc-candidate stat-terminology-coverage
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { pathToFileURL } from 'node:url'

export const REQUIRED_ANCHORS = [
  'STRUCTURE:DIRECT_DAMAGE_ZONE', 'STRUCTURE:ANOMALY_DOT_ZONE',
  'STRUCTURE:DISORDER_REPLACEMENT', 'STRUCTURE:EROSION_PARENT',
  'STRUCTURE:ANOMALY_CRIT_STRUCTURE', 'AXIS_PHASE_BUFF_WHITELIST_BEGIN',
  'AXIS_PHASE_BUFF_WHITELIST_END',
]
const FORBIDDEN_KEYS = ['anomalyProficiencyPct', 'corruptionDamageBonus', 'corruptionCoefficient', 'iceBreakDamage', 'chaosDamageBonus', 'fireCritRate']
const SOURCE_MARKERS = ['catalog', 'raw', 'statDisplay', '正式原文', '内部技术字段', '旧代码键', '用户']
const DATA_SOURCE_MARKERS = ['catalog', 'raw', 'statDisplay', '正式原文']
const ASSIGNMENTS = new Set([ts.SyntaxKind.EqualsToken, ts.SyntaxKind.PlusEqualsToken, ts.SyntaxKind.MinusEqualsToken, ts.SyntaxKind.AsteriskEqualsToken, ts.SyntaxKind.SlashEqualsToken])

function walkFiles(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name)
    const stat = fs.statSync(file)
    if (stat.isDirectory()) {
      if (name !== '__tests__' && name !== 'test') walkFiles(file, out)
    } else if (/\.(?:ts|vue)$/.test(name) && !name.endsWith('.d.ts')) out.push(file)
  }
  return out
}
function propertyName(node) {
  if (node && (ts.isIdentifier(node) || ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))) return node.text
  return undefined
}
function isWriteTarget(node) {
  return ts.isBinaryExpression(node.parent) && node.parent.left === node && ASSIGNMENTS.has(node.parent.operatorToken.kind)
}
function callKind(node) {
  const call = node.parent
  if (!ts.isCallExpression(call) || !call.arguments.includes(node)) return undefined
  return /(?:add|apply|set|write|patch|increase|accumulate)/i.test(call.expression.getText()) ? 'write' : 'consume'
}
function scanUsage(sf, universe, rel, usage) {
  const visit = node => {
    let key
    let kind
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.name) && universe.has(node.name.text)) {
      key = node.name.text
      kind = isWriteTarget(node) ? 'write' : 'consume'
    } else if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) && universe.has(node.argumentExpression.text)) {
      key = node.argumentExpression.text
      kind = isWriteTarget(node) ? 'write' : 'consume'
    } else if (ts.isPropertyAssignment(node)) {
      key = propertyName(node.name)
      if (key && universe.has(key)) kind = 'write'
    } else if (ts.isShorthandPropertyAssignment(node) && universe.has(node.name.text)) {
      key = node.name.text
      kind = 'write'
    } else if (ts.isStringLiteralLike(node) && universe.has(node.text)) {
      const parent = node.parent
      const isDataDeclaration = ts.isPropertyAssignment(parent) && propertyName(parent.name) === 'stat' && parent.initializer === node
      if (!isDataDeclaration) {
        key = node.text
        kind = callKind(node)
      }
    }
    if (key && kind) usage.get(key)[kind].add(rel)
    ts.forEachChild(node, visit)
  }
  visit(sf)
}
function collectData(catalog, teammateBuffs) {
  const keys = new Set()
  const evidence = new Map()
  const collect = (value, inherited = []) => {
    if (Array.isArray(value)) {
      for (const item of value) collect(item, inherited)
      return
    }
    if (!value || typeof value !== 'object') return
    const flattenText = item => typeof item === 'string'
      ? [item]
      : item && typeof item === 'object' ? Object.values(item).flatMap(flattenText) : []
    const ownText = Object.entries(value)
      .filter(([key]) => /(?:desc|name|text|comment|note|title|label|zh)/i.test(key))
      .flatMap(([, item]) => flattenText(item))
      .filter(item => /[一-鿿]/.test(item))
    const context = [...new Set([...inherited, ...ownText])].slice(-6)
    for (const [key, item] of Object.entries(value)) {
      if (key === 'stat' && typeof item === 'string') {
        keys.add(item)
        if (!evidence.has(item)) evidence.set(item, new Set())
        for (const text of context) evidence.get(item).add(text)
      }
      collect(item, context)
    }
  }
  collect(catalog)
  collect(teammateBuffs)
  for (const key of Object.keys(catalog.statRules?.statDisplay ?? {})) keys.add(key)
  return { keys, evidence: new Map([...evidence].map(([key, texts]) => [key, [...texts]])) }
}
function parseStructureRows(text) {
  const rows = []
  for (const [index, line] of text.split('\n').entries()) {
    const match = /^\|\s*`([A-Za-z0-9_{}]+)`\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*$/.exec(line)
    if (match) rows.push({ key: match[1], kind: match[2].trim(), detail: match[3].trim(), line: index + 1 })
  }
  return rows
}
function parseGameKeys(text) {
  const keys = new Set()
  for (const line of text.split('\n')) {
    if (!line.trimStart().startsWith('|')) continue
    for (const match of line.matchAll(/`([A-Za-z0-9_{}]+)`/g)) keys.add(match[1])
  }
  return keys
}
function addKey(groups, name, key, file) {
  groups[name].add(key)
  if (!groups.declarations.has(key)) groups.declarations.set(key, [])
  const files = groups.declarations.get(key)
  if (!files.includes(file)) files.push(file)
}

export function auditGameTermCoverage(root) {
  const src = path.join(root, 'src')
  const sourceFiles = walkFiles(src)
  const groups = { panel: new Set(), basePanel: new Set(), augmentedPanel: new Set(), meta: new Set(), alias: new Set(), axis: new Set(), declarations: new Map() }
  const parsed = []
  for (const file of sourceFiles) {
    const rel = path.relative(root, file).replaceAll(path.sep, '/')
    const raw = fs.readFileSync(file, 'utf8')
    const scripts = file.endsWith('.vue') ? [...raw.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(match => match[1]).join('\n') : raw
    const sf = ts.createSourceFile(file, scripts, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
    parsed.push({ sf, rel })
    const visit = node => {
      if (ts.isInterfaceDeclaration(node) && node.name.text === 'PanelValues') {
        for (const member of node.members) {
          if (!ts.isPropertySignature(member)) continue
          const key = propertyName(member.name)
          if (!key) continue
          addKey(groups, 'panel', key, rel)
          addKey(groups, rel === 'src/types/catalog.ts' ? 'basePanel' : 'augmentedPanel', key, rel)
        }
      }
      if (ts.isVariableStatement(node) && node.declarationList.declarations.some(decl => ts.isIdentifier(decl.name) && decl.name.text === 'STAT_META')) {
        for (const match of node.getText(sf).matchAll(/value:\s*['"]([A-Za-z0-9_]+)['"]/g)) addKey(groups, 'meta', match[1], rel)
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
  }
  const axisRel = 'src/composables/axisPhaseBuffs.ts'
  const axisText = fs.readFileSync(path.join(root, axisRel), 'utf8')
  const axisBody = axisText.match(/DAMAGE_ONLY_BUFF_STATS[\s\S]*?new Set\(\[([\s\S]*?)\]\)/)?.[1] ?? ''
  for (const match of axisBody.matchAll(/'([A-Za-z0-9_]+)'/g)) addKey(groups, 'axis', match[1], axisRel)
  if (axisBody.includes('AXIS_PHASE_BUFF_FIXED_ADDITIONAL_DAMAGE_STAT')) addKey(groups, 'axis', 'flatDamageBonus', axisRel)
  const buffRel = 'src/core/buff.ts'
  const buffText = fs.readFileSync(path.join(root, buffRel), 'utf8')
  const aliasBody = buffText.match(/export function normalizePanelStatAlias[\s\S]*?\n}/)?.[0] ?? ''
  const aliases = new Map()
  for (const match of aliasBody.matchAll(/case '([A-Za-z0-9_]+)': return '([A-Za-z0-9_]+)'/g)) {
    aliases.set(match[1], match[2])
    addKey(groups, 'alias', match[1], buffRel)
    addKey(groups, 'alias', match[2], buffRel)
  }
  const catalog = JSON.parse(fs.readFileSync(path.join(root, 'public/static/catalog.json'), 'utf8'))
  const teammateBuffs = JSON.parse(fs.readFileSync(path.join(root, 'public/static/teammate-buffs.json'), 'utf8'))
  const data = collectData(catalog, teammateBuffs)
  const universe = new Set([...groups.panel, ...groups.meta, ...groups.alias, ...groups.axis, ...data.keys])
  const usage = new Map([...universe].map(key => [key, { write: new Set(), consume: new Set() }]))
  for (const { sf, rel } of parsed) scanUsage(sf, universe, rel, usage)

  const structureText = fs.readFileSync(path.join(root, 'docs/DAMAGE_MULTIPLIER_STRUCTURE.md'), 'utf8')
  const gameText = fs.readFileSync(path.join(root, 'docs/GAME_TERM_TO_CODE_FIELD.md'), 'utf8')
  const structureRows = parseStructureRows(structureText)
  const rowsByKey = new Map()
  for (const row of structureRows) {
    if (!rowsByKey.has(row.key)) rowsByKey.set(row.key, [])
    rowsByKey.get(row.key).push(row)
  }
  const gameKeys = parseGameKeys(gameText)
  const gameLines = gameText.split('\n')
  const structureKeys = new Set(structureRows.map(row => row.key))
  const missingAnchors = REQUIRED_ANCHORS.filter(anchor => !structureText.includes(anchor))
  const missingRegistrations = [...universe].filter(key => !structureKeys.has(key)).sort()
  const invalidRegistrations = []
  for (const key of [...universe].sort()) {
    for (const row of rowsByKey.get(key) ?? []) {
      const problems = []
      if (!['数据', '别名', '结构'].includes(row.kind)) problems.push('来源类别须为数据/别名/结构')
      if (!/[一-鿿]/.test(row.detail)) problems.push('缺中文语义')
      if (!SOURCE_MARKERS.some(marker => row.detail.includes(marker))) problems.push('缺许可来源或内部属性标记')
      if (!row.detail.includes('乘区') && !row.detail.includes('内部技术字段')) problems.push('缺乘区或内部技术属性')
      if (row.kind === '数据' && !DATA_SOURCE_MARKERS.some(marker => row.detail.includes(marker))) problems.push('数据字段缺正式中文来源')
      const verifiedOfficial = row.kind === '数据' && (row.detail.includes('中文行=GAME_TERM') || row.detail.includes('来源=正式原文（GAME_TERM') || row.detail.includes('来源=raw/catalog正式原文'))
      const resolvedAttribution = row.detail.includes('归属verified')
      const userVerified = row.detail.includes('用户确认@2026-12-09')
      const needsReview = (row.kind === '数据' && !verifiedOfficial && !resolvedAttribution && !userVerified) || (row.kind === '结构' && !userVerified && (row.detail.includes('引擎内部结算参数') || row.detail.includes('游戏可见术语')))
      if (needsReview && !row.detail.includes('待人工确认')) problems.push('机器整理中文必须显式标待人工确认')
      if (row.kind === '别名' && !row.detail.includes('旧代码键') && !row.detail.includes('normalizePanelStatAlias')) problems.push('别名缺归一来源')
      if (problems.length) invalidRegistrations.push({ key, line: row.line, problems })
    }
  }
  const whitelistBody = structureText.split('<!-- AXIS_PHASE_BUFF_WHITELIST_BEGIN -->')[1]?.split('<!-- AXIS_PHASE_BUFF_WHITELIST_END -->')[0] ?? ''
  const whitelistRows = parseStructureRows(whitelistBody)
  const whitelistRowMismatch = []
  for (const key of [...groups.axis].sort()) {
    const rows = whitelistRows.filter(row => row.key === key)
    if (rows.length !== 1) {
      whitelistRowMismatch.push({ key, reason: '白名单逐键行数量=' + rows.length })
      continue
    }
    const expected = data.keys.has(key) ? '数据' : aliases.has(key) ? '别名' : '结构'
    if (rows[0].kind !== expected) whitelistRowMismatch.push({ key, reason: '类别=' + rows[0].kind + '，应为' + expected })
  }
  for (const row of whitelistRows) if (!groups.axis.has(row.key)) whitelistRowMismatch.push({ key: row.key, reason: '文档含白名单外字段' })

  const fields = [...universe].sort().map(key => {
    const writeFiles = [...usage.get(key).write].sort()
    const consumeFiles = [...usage.get(key).consume].sort()
    return {
      key,
      typeKeys: [groups.panel.has(key) ? 'PanelValues' : undefined, groups.meta.has(key) ? 'STAT_META' : undefined, data.keys.has(key) ? 'catalog/raw stat' : undefined, groups.alias.has(key) ? 'alias' : undefined, groups.axis.has(key) ? 'axisWhitelist' : undefined].filter(Boolean),
      declarations: groups.declarations.get(key) ?? [],
      writeCount: writeFiles.length,
      consumeCount: consumeFiles.length,
      writeFiles,
      consumeFiles,
      dataEvidence: data.evidence.get(key) ?? [],
      registeredInGame: gameKeys.has(key),
      registeredInStructure: structureKeys.has(key),
      registration: rowsByKey.get(key) ?? [],
    }
  })
  const pendingReviewKeys = fields.filter(field => field.registration.some(row => row.detail.includes('待人工确认'))).map(field => field.key)
  const summary = {
    total: universe.size,
    panelTypeKeys: groups.panel.size,
    basePanelTypeKeys: groups.basePanel.size,
    augmentedPanelTypeKeys: groups.augmentedPanel.size,
    statMetaKeys: groups.meta.size,
    dataStatKeys: data.keys.size,
    aliasKeys: groups.alias.size,
    axisWhitelistKeys: groups.axis.size,
    gameRegistered: fields.filter(field => field.registeredInGame).length,
    structureRegistered: fields.filter(field => field.registeredInStructure).length,
    unionRegistered: fields.filter(field => field.registeredInGame || field.registeredInStructure).length,
    gameMissing: fields.filter(field => !field.registeredInGame).length,
    unionMissing: fields.filter(field => !field.registeredInGame && !field.registeredInStructure).length,
    withWrites: fields.filter(field => field.writeCount > 0).length,
    withConsumers: fields.filter(field => field.consumeCount > 0).length,
    writesOnly: fields.filter(field => field.writeCount > 0 && field.consumeCount === 0).length,
    consumersOnly: fields.filter(field => field.writeCount === 0 && field.consumeCount > 0).length,
    noStaticReadWrite: fields.filter(field => field.writeCount === 0 && field.consumeCount === 0).length,
    internalRegistered: fields.filter(field => field.registration.some(row => row.detail.includes('内部技术字段'))).length,
    dataRegistered: fields.filter(field => field.registration.some(row => row.kind === '数据')).length,
    aliasRegistered: fields.filter(field => field.registration.some(row => row.kind === '别名')).length,
    structureOnlyRegistered: fields.filter(field => field.registration.some(row => row.kind === '结构')).length,
    officialRawVerified: fields.filter(field => field.registration.some(row => row.kind === '数据' && !row.detail.includes('待人工确认') && (row.detail.includes('中文行=GAME_TERM') || row.detail.includes('来源=正式原文（GAME_TERM') || row.detail.includes('来源=raw/catalog正式原文')))).length,
    internalTechnical: fields.filter(field => field.registration.some(row => row.kind === '结构' && row.detail.includes('内部技术字段'))).length,
    internalSelfResolved: fields.filter(field => field.registration.some(row => row.detail.includes('内部术语/已核'))).length,
    pendingReview: pendingReviewKeys.length,
    userGamePending: pendingReviewKeys.length,
    templateCandidates: fields.filter(field => pendingReviewKeys.includes(field.key) && field.registration.some(row => row.detail.includes('模板机器推断'))).length,
    templateInferredTotal: fields.filter(field => field.registration.some(row => row.detail.includes('模板机器推断') || row.detail.includes('引擎消费verified') || row.detail.includes('归属verified'))).length,
    nonTemplatePending: fields.filter(field => pendingReviewKeys.includes(field.key) && field.registration.some(row => row.detail.includes('非模板单键'))).length,
    directConsumptionVerified: fields.filter(field => field.registration.some(row => row.detail.includes('引擎消费verified'))).length,
    awaitingChannelAttribution: fields.filter(field => field.registration.some(row => row.detail.includes('待核归属'))).length,
    channelAttributionVerified: fields.filter(field => field.registration.some(row => row.detail.includes('归属verified'))).length,
    userSemanticVerified: fields.filter(field => field.registration.some(row => row.detail.includes('用户确认@2026-12-09'))).length,
    templateUserVerified: fields.filter(field => field.registration.some(row => row.detail.includes('用户确认@2026-12-09') && row.detail.includes('模板机器推断'))).length,
    nonTemplateUserVerified: fields.filter(field => field.registration.some(row => row.detail.includes('用户确认@2026-12-09') && row.detail.includes('非模板单键'))).length,
    resolvedClassifications: fields.length - pendingReviewKeys.length,
  }
  const damageGameLinkMissing = fields.filter(field => field.registeredInGame
    && !field.registration.some(row => row.detail.includes('GAME_TERM_TO_CODE_FIELD.md'))).map(field => field.key)
  const gameReverseLinkMissing = fields.filter(field => field.registeredInGame
    && !gameLines.some(line => line.includes('`' + field.key + '`') && line.includes('DAMAGE_MULTIPLIER_STRUCTURE'))).map(field => field.key)
  return { summary, fields, aliases: Object.fromEntries(aliases), missingAnchors, missingRegistrations, invalidRegistrations, whitelistRowMismatch, damageGameLinkMissing, gameReverseLinkMissing, gameTermMissing: fields.filter(field => !field.registeredInGame).map(field => field.key), pendingReviewKeys, promotionBlocked: damageGameLinkMissing.length > 0 || gameReverseLinkMissing.length > 0 || pendingReviewKeys.length > 0 || fields.some(field => !field.registeredInGame), forbiddenRegisteredKeys: FORBIDDEN_KEYS.filter(key => structureKeys.has(key)) }
}
function main() {
  const audit = auditGameTermCoverage(process.cwd())
  console.log(JSON.stringify(process.argv.includes('--json') ? audit : {
    summary: audit.summary,
    missingAnchors: audit.missingAnchors,
    missingRegistrations: audit.missingRegistrations,
    invalidRegistrations: audit.invalidRegistrations,
    whitelistRowMismatch: audit.whitelistRowMismatch,
    damageGameLinkMissing: audit.damageGameLinkMissing,
    gameTermMissing: audit.gameTermMissing,
    gameReverseLinkMissing: audit.gameReverseLinkMissing,
    pendingReviewKeys: audit.pendingReviewKeys,
    promotionBlocked: audit.promotionBlocked,
    forbiddenRegisteredKeys: audit.forbiddenRegisteredKeys,
  }, null, 2))
  if (audit.missingAnchors.length || audit.missingRegistrations.length || audit.invalidRegistrations.length || audit.whitelistRowMismatch.length || audit.damageGameLinkMissing.length || audit.forbiddenRegisteredKeys.length) process.exitCode = 1
  else if (audit.promotionBlocked) process.exitCode = 2
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main()
