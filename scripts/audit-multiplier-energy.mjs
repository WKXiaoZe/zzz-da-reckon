#!/usr/bin/env node
/**
 * gachabase sp_consume ↔ catalog move.energyCost 全库只读审计。
 *
 * 用法：
 *   node scripts/audit-multiplier-energy.mjs
 *   node scripts/audit-multiplier-energy.mjs --json .claude/reports/energy.json --md .claude/reports/energy.md
 *
 * 永远是 dry-run：只读 raw/catalog；仅在显式给出 --json/--md 时写报告，绝不写 catalog。
 * 不做单位换算。A/B/C/D 按字段面值分类，单位证据不足本身不会从分母删行。
 */

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const ENERGY_COST_KEY = 'Energy Cost'
export const STANDARD_ENERGY_VALUES = Object.freeze([20, 40, 60, 80])
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** raw 是数值字段；字符串、NaN、负数均进入 unmatched，绝不静默 Number() 转换。 */
export function parseSpConsume(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? { value, issue: null }
    : { value: null, issue: 'invalid-sp_consume' }
}

function strictNonNegative(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null
  if (typeof value !== 'string' || value.trim() === '') return null
  const number = Number(value.trim())
  return Number.isFinite(number) && number >= 0 ? number : null
}

function numericPrefix(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null
  if (typeof value !== 'string') return null
  const match = value.trim().match(/^(\d+(?:\.\d+)?)/)
  return match ? Number(match[1]) : null
}

/**
 * Energy Cost 是可与 sp_consume 单值比较的主键；其它键保留原对象并参与“是否有正值”判断。
 * 因此 raw=0 + Flash/多段/每秒正费用仍是 B，但标记 noncanonical，不伪称同形态。
 */
export function readCatalogEnergyCost(energyCost) {
  if (energyCost == null) {
    return { present: false, canonicalValue: null, anyPositive: false, issue: null, costs: [] }
  }
  if (typeof energyCost !== 'object' || Array.isArray(energyCost)) {
    return { present: true, canonicalValue: null, anyPositive: false, issue: 'invalid-energyCost', costs: [] }
  }
  const costs = Object.entries(energyCost).map(([key, raw]) => ({
    key,
    raw,
    numericPrefix: numericPrefix(raw),
  }))
  const hasCanonical = Object.prototype.hasOwnProperty.call(energyCost, ENERGY_COST_KEY)
  const canonicalValue = hasCanonical ? strictNonNegative(energyCost[ENERGY_COST_KEY]) : null
  const issue = hasCanonical && canonicalValue === null ? 'invalid-Energy-Cost' : null
  return {
    present: true,
    canonicalValue,
    anyPositive: costs.some(cost => cost.numericPrefix !== null && cost.numericPrefix > 0),
    issue,
    costs,
  }
}

/** A/B/C/D 是 raw 分类；null + reason 表示无法单值比较，调用方必须放入 unmatched。 */
export function classifyEnergyValues(gachabaseValue, catalogInfo) {
  if (catalogInfo.issue) return { category: null, reason: catalogInfo.issue, comparison: 'invalid' }
  const catalogValue = catalogInfo.canonicalValue
  if (gachabaseValue > 0) {
    if (catalogValue !== null) {
      if (catalogValue === 0) return { category: null, reason: 'raw-positive-catalog-zero', comparison: 'canonical' }
      return gachabaseValue === catalogValue
        ? { category: 'D', reason: 'positive-equal', comparison: 'canonical' }
        : { category: 'C', reason: 'positive-different', comparison: 'canonical' }
    }
    if (!catalogInfo.anyPositive) return { category: 'A', reason: 'catalog-no-positive-cost', comparison: 'missing' }
    return { category: null, reason: 'noncanonical-both-positive', comparison: 'noncanonical' }
  }
  if (catalogInfo.anyPositive) {
    return {
      category: 'B',
      reason: catalogValue !== null && catalogValue > 0 ? 'raw-zero-catalog-positive' : 'raw-zero-noncanonical-positive',
      comparison: catalogValue !== null ? 'canonical' : 'noncanonical',
    }
  }
  return { category: 'D', reason: 'zero-or-no-positive-equal', comparison: catalogValue !== null ? 'canonical' : 'missing' }
}

function localizedName(name, fallback) {
  if (typeof name === 'string' && name) return name
  return name?.zhCN || name?.en || fallback
}

function sortRows(rows) {
  return rows.sort((a, b) => a.agentId.localeCompare(b.agentId)
    || a.moveId.localeCompare(b.moveId, undefined, { numeric: true })
    || String(a.side ?? '').localeCompare(String(b.side ?? '')))
}

function rowBase(agentId, moveId, name, gachabaseValue, catalogMove) {
  return {
    agentId: String(agentId),
    moveId: String(moveId),
    name: localizedName(name, '<未命名招式>'),
    gachabaseValue: gachabaseValue ?? null,
    catalogValue: catalogMove
      ? (catalogMove.info.canonicalValue ?? catalogMove.energyCost ?? null)
      : null,
    catalogCanonicalValue: catalogMove?.info.canonicalValue ?? null,
    catalogEnergyCost: catalogMove?.energyCost ?? null,
    categoryId: catalogMove?.categoryId ?? null,
  }
}

/**
 * 纯数据审计入口，供测试与复用。
 * rawAgents: [{ agentId, file, skills }]; agentSkills 直接采用 catalog.agentSkills 结构。
 */
export function auditMultiplierEnergy({ rawAgents, agentSkills }) {
  const catalogRows = []
  const catalogByMove = new Map()
  const duplicateCatalogIds = new Set()
  const agentNames = new Map()
  for (const agent of agentSkills ?? []) {
    const agentId = String(agent.agentId ?? agent.id ?? '')
    agentNames.set(agentId, localizedName(agent.name, ''))
    for (const category of agent.categories ?? []) {
      for (const move of category.moves ?? []) {
        const row = {
          agentId,
          moveId: String(move.id),
          name: move.name,
          categoryId: String(category.id ?? ''),
          energyCost: move.energyCost ?? null,
          info: readCatalogEnergyCost(move.energyCost),
        }
        catalogRows.push(row)
        if (catalogByMove.has(row.moveId)) duplicateCatalogIds.add(row.moveId)
        else catalogByMove.set(row.moveId, row)
      }
    }
  }

  const rawRows = []
  const rawTypeCounts = {}
  for (const agent of rawAgents ?? []) {
    for (const skill of agent.skills ?? []) {
      const value = skill?.sp_consume
      rawTypeCounts[typeof value] = (rawTypeCounts[typeof value] ?? 0) + 1
      rawRows.push({
        agentId: String(agent.agentId),
        moveId: String(skill?.id ?? ''),
        file: agent.file ?? null,
        value,
      })
    }
  }

  const categories = { A: [], B: [], C: [], D: [] }
  const unmatched = []
  const matchedCatalogIds = new Set()
  const seenRawIds = new Set()
  const duplicateRawIds = new Set()
  for (const raw of rawRows) {
    if (seenRawIds.has(raw.moveId)) duplicateRawIds.add(raw.moveId)
    seenRawIds.add(raw.moveId)
  }

  const comparableRows = []
  for (const raw of rawRows) {
    const catalog = catalogByMove.get(raw.moveId)
    if (!catalog) {
      unmatched.push({
        ...rowBase(raw.agentId, raw.moveId, '<catalog 无此招式>', raw.value, null),
        side: 'raw',
        reason: 'raw-move-not-in-catalog',
        rawFile: raw.file,
      })
      continue
    }
    matchedCatalogIds.add(raw.moveId)
    const base = {
      ...rowBase(raw.agentId, raw.moveId, catalog.name, raw.value, catalog),
      rawFile: raw.file,
      agentName: agentNames.get(raw.agentId) ?? '',
    }
    if (duplicateRawIds.has(raw.moveId) || duplicateCatalogIds.has(raw.moveId)) {
      unmatched.push({
        ...base,
        side: 'both',
        reason: duplicateRawIds.has(raw.moveId) ? 'duplicate-raw-moveId' : 'duplicate-catalog-moveId',
      })
      continue
    }
    const parsed = parseSpConsume(raw.value)
    if (parsed.issue) {
      unmatched.push({ ...base, side: 'both', reason: parsed.issue })
      continue
    }
    const verdict = classifyEnergyValues(parsed.value, catalog.info)
    const row = {
      ...base,
      gachabaseValue: parsed.value,
      comparison: verdict.comparison,
      reason: verdict.reason,
    }
    comparableRows.push(row)
    if (verdict.category === null) unmatched.push({ ...row, side: 'both' })
    else categories[verdict.category].push(row)
  }

  for (const catalog of catalogRows) {
    if (matchedCatalogIds.has(catalog.moveId)) continue
    unmatched.push({
      ...rowBase(catalog.agentId, catalog.moveId, catalog.name, null, catalog),
      side: 'catalog',
      reason: 'catalog-move-not-in-raw',
    })
  }

  for (const key of Object.keys(categories)) sortRows(categories[key])
  sortRows(unmatched)
  const positiveD = categories.D.filter(row => row.gachabaseValue > 0).length
  const classifiedRaw = categories.A.length + categories.B.length + categories.C.length + categories.D.length
  const unmatchedRaw = unmatched.filter(row => row.side !== 'catalog').length
  const unmatchedCatalog = unmatched.filter(row => row.side === 'catalog').length
  const rawPositiveValues = [...new Set(rawRows
    .map(row => row.value)
    .filter(value => typeof value === 'number' && Number.isFinite(value) && value > 0))]
    .sort((a, b) => a - b)

  const unitEvidence = buildUnitEvidence(comparableRows, rawTypeCounts, rawPositiveValues)
  const accounting = {
    rawSkills: rawRows.length,
    classifiedRaw,
    unmatchedRaw,
    rawAccounted: classifiedRaw + unmatchedRaw,
    rawComplete: classifiedRaw + unmatchedRaw === rawRows.length,
    catalogMoves: catalogRows.length,
    matchedCatalogMoves: matchedCatalogIds.size,
    unmatchedCatalog,
    catalogAccounted: matchedCatalogIds.size + unmatchedCatalog,
    catalogComplete: matchedCatalogIds.size + unmatchedCatalog === catalogRows.length,
  }

  return {
    status: accounting.rawComplete && accounting.catalogComplete ? 'done' : 'blocked',
    dryRun: true,
    scaleApplied: 1,
    categories,
    counts: {
      A: categories.A.length,
      B: categories.B.length,
      C: categories.C.length,
      D: categories.D.length,
      D_zero: categories.D.length - positiveD,
      D_positive: positiveD,
      unmatched: unmatched.length,
      unmatchedRaw,
      unmatchedCatalog,
    },
    accounting,
    unmatched,
    unitEvidence,
  }
}

/** 至少两个正值配对且面值全等才允许宣称同单位；当前库预期为 false，禁止反推倍率。 */
export function buildUnitEvidence(rows, rawTypeCounts = {}, rawPositiveValues = []) {
  const standardSamples = {}
  for (const expected of STANDARD_ENERGY_VALUES) {
    standardSamples[String(expected)] = rows
      .filter(row => row.catalogCanonicalValue === expected)
      .slice(0, 4)
      .map(row => ({
        agentId: row.agentId,
        moveId: row.moveId,
        name: row.name,
        gachabaseValue: row.gachabaseValue,
        catalogValue: row.catalogCanonicalValue,
      }))
  }
  const positivePairs = rows.filter(row => row.gachabaseValue > 0 && row.catalogCanonicalValue > 0)
  return {
    sameUnitProven: positivePairs.length >= 2 && positivePairs.every(row => row.gachabaseValue === row.catalogCanonicalValue),
    positivePairCount: positivePairs.length,
    scaleApplied: 1,
    rawTypeCounts,
    rawPositiveCount: rows.filter(row => row.gachabaseValue > 0).length,
    rawPositiveValues,
    standardSamples,
    conclusion: positivePairs.length === 0
      ? '没有两边均为正的配对，无法校准 sp_consume 与 Energy Cost 的单位；分类仅按面值。'
      : '正值配对不足或面值不全等，不能证明同单位；分类仅按面值。',
  }
}

export function runAudit(options = {}) {
  const root = resolve(options.root ?? ROOT)
  const rawDirectory = join(root, 'data/raw/gachabase')
  const files = readdirSync(rawDirectory).filter(file => file.endsWith('.json')).sort()
  const rawAgents = []
  const readErrors = []
  for (const file of files) {
    try {
      const raw = JSON.parse(readFileSync(join(rawDirectory, file), 'utf8'))
      if (!Array.isArray(raw.skill_data)) throw new Error('skill_data is not an array')
      rawAgents.push({ agentId: file.slice(0, -5), file: 'data/raw/gachabase/' + file, skills: raw.skill_data })
    } catch (error) {
      readErrors.push({ file, error: error instanceof Error ? error.message : String(error) })
    }
  }
  const catalog = JSON.parse(readFileSync(join(root, 'public/static/catalog.json'), 'utf8'))
  const result = auditMultiplierEnergy({ rawAgents, agentSkills: catalog.agentSkills ?? [] })
  result.status = readErrors.length === 0 && result.status === 'done' ? 'done' : 'blocked'
  result.sources = {
    rawDirectory: 'data/raw/gachabase/*.json',
    catalog: 'public/static/catalog.json',
    rawFiles: files.length,
    rawFilesRead: rawAgents.length,
    readErrors,
  }
  return result
}

function mdCell(value) {
  if (value === null || value === undefined) return '∅'
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value)
  return text.replaceAll('|', '\\|').replaceAll('\n', ' ')
}

function appendRows(lines, rows, unmatched = false) {
  lines.push('| agentId | moveId | 名称 | gachabase | catalog | ' + (unmatched ? '侧 | 原因 |' : '比较形态 |'))
  lines.push('| --- | --- | --- | ---: | ---: | ' + (unmatched ? '--- | --- |' : '--- |'))
  for (const row of rows) {
    lines.push('| ' + [
      row.agentId,
      row.moveId,
      mdCell(row.name),
      mdCell(row.gachabaseValue),
      mdCell(row.catalogValue),
      unmatched ? row.side : row.comparison,
      ...(unmatched ? [row.reason] : []),
    ].join(' | ') + ' |')
  }
  if (rows.length === 0) lines.push('| — | — | 无 | — | — | ' + (unmatched ? '— | — |' : '— |'))
}

export function formatMarkdown(result) {
  const lines = [
    'STATUS: ' + result.status,
    '',
    '# gachabase sp_consume 全库能耗审计',
    '',
    '> dry-run：未修改 catalog。A/B/C/D 使用原始面值，scaleApplied=1；不臆测单位换算。',
    '',
    '## 全库扫描计数',
    '',
    '| 项 | 数量 |',
    '| --- | ---: |',
    '| raw 文件 / 成功读取 | ' + result.sources.rawFiles + ' / ' + result.sources.rawFilesRead + ' |',
    '| raw skills | ' + result.accounting.rawSkills + ' |',
    '| catalog moves | ' + result.accounting.catalogMoves + ' |',
    '| A 漏录 | ' + result.counts.A + ' |',
    '| B 冲突 | ' + result.counts.B + ' |',
    '| C 不一致 | ' + result.counts.C + ' |',
    '| D 双方一致（零 / 正值） | ' + result.counts.D + '（' + result.counts.D_zero + ' / ' + result.counts.D_positive + '） |',
    '| unmatched（raw / catalog-only） | ' + result.counts.unmatched + '（' + result.counts.unmatchedRaw + ' / ' + result.counts.unmatchedCatalog + '） |',
    '',
    '覆盖核算：raw ' + result.accounting.classifiedRaw + ' 条 A–D + ' + result.accounting.unmatchedRaw
      + ' 条 unmatched = ' + result.accounting.rawAccounted + ' / ' + result.accounting.rawSkills
      + '；catalog ' + result.accounting.matchedCatalogMoves + ' 条已触达 + ' + result.accounting.unmatchedCatalog
      + ' 条 catalog-only = ' + result.accounting.catalogAccounted + ' / ' + result.accounting.catalogMoves + '。',
    '',
    '## 单位与字段证据',
    '',
    '- sameUnitProven = **' + result.unitEvidence.sameUnitProven + '**；两边均为正的配对数 = '
      + result.unitEvidence.positivePairCount + '。',
    '- raw sp_consume 类型：' + JSON.stringify(result.unitEvidence.rawTypeCounts)
      + '；正数值集合：' + JSON.stringify(result.unitEvidence.rawPositiveValues) + '。',
    '- ' + result.unitEvidence.conclusion,
    '',
    '| catalog 已知能耗 | agentId | moveId | 名称 | sp_consume | Energy Cost |',
    '| --- | --- | --- | --- | ---: | ---: |',
  ]
  for (const expected of STANDARD_ENERGY_VALUES) {
    const samples = result.unitEvidence.standardSamples[String(expected)]
    for (const row of samples) {
      lines.push('| ' + expected + ' | ' + row.agentId + ' | ' + row.moveId + ' | ' + mdCell(row.name)
        + ' | ' + row.gachabaseValue + ' | ' + row.catalogValue + ' |')
    }
  }
  for (const [key, title] of [['A', 'A 漏录：gachabase>0，catalog 无正值'], ['B', 'B 冲突：gachabase=0，catalog 有正值'], ['C', 'C 不一致：两边正值不同']]) {
    lines.push('', '## ' + title, '')
    appendRows(lines, result.categories[key])
  }
  lines.push('', '## D 双方一致', '',
    '共 **' + result.counts.D + '** 条（零/无正值 ' + result.counts.D_zero + '，正值相等 ' + result.counts.D_positive
      + '）。为避免主 Markdown 被千余条零值淹没，D 每行完整字段在机器 JSON 的 categories.D；A/B/C/D/unmatched 合集覆盖全库。',
    '', '## 无法匹配 / 无法单值比较', '')
  appendRows(lines, result.unmatched, true)
  if (result.sources.readErrors.length > 0) {
    lines.push('', '## 读取错误', '', JSON.stringify(result.sources.readErrors, null, 2))
  }
  return lines.join('\n') + '\n'
}

export function parseArgs(argv) {
  const options = { root: ROOT, jsonPath: null, mdPath: null, help: false }
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]
    if (arg === '--help' || arg === '-h') options.help = true
    else if (arg === '--root' || arg === '--json' || arg === '--md') {
      const value = argv[++index]
      if (!value || value.startsWith('--')) throw new Error(arg + ' requires a path')
      if (arg === '--root') options.root = resolve(value)
      else if (arg === '--json') options.jsonPath = resolve(value)
      else options.mdPath = resolve(value)
    } else throw new Error('unknown argument: ' + arg)
  }
  return options
}

export function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv)
  if (options.help) {
    console.log('node scripts/audit-multiplier-energy.mjs [--root PATH] [--json REPORT.json] [--md REPORT.md]')
    return 0
  }
  const result = runAudit({ root: options.root })
  if (options.jsonPath) {
    mkdirSync(dirname(options.jsonPath), { recursive: true })
    writeFileSync(options.jsonPath, JSON.stringify(result, null, 2) + '\n')
  }
  const markdown = formatMarkdown(result)
  if (options.mdPath) {
    mkdirSync(dirname(options.mdPath), { recursive: true })
    writeFileSync(options.mdPath, markdown)
  }
  if (!options.jsonPath && !options.mdPath) console.log(markdown)
  else {
    console.log('dry-run A=' + result.counts.A + ' B=' + result.counts.B + ' C=' + result.counts.C
      + ' D=' + result.counts.D + ' unmatched=' + result.counts.unmatched)
    if (options.jsonPath) console.log('json: ' + options.jsonPath)
    if (options.mdPath) console.log('md: ' + options.mdPath)
  }
  return result.status === 'done' ? 0 : 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    process.exitCode = main()
  } catch (error) {
    console.error(error instanceof Error ? error.stack : String(error))
    process.exitCode = 2
  }
}
