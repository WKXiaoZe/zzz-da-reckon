#!/usr/bin/env node
/**
 * 从 nanoka full 原始展示表抽取「招式关系候选」，不写 catalog、不接计算。
 *
 * 两种证据等级必须分开：
 * 1. explicitSumGroups：同一 param.desc 内有 {Skill:A}+{Skill:B}*N，是明确的求和编码；
 * 2. entryCandidates：同一 description 下多个「倍率」param 指向不同 Skill id，只证明同招式相关，
 *    可能是整链，也可能是蓄力/状态/协同替换等分支，必须逐条判，不得批量相加。
 *
 * 重跑：node scripts/derive-move-fusions.mjs [--check]
 * 产物：scripts/lib/derived-move-fusions.json；--check 只核对产物是否最新，不写盘。
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const rawDir = join(root, 'data/raw/nanoka_missing/full')
const outputPath = join(root, 'scripts/lib/derived-move-fusions.json')
const check = process.argv.includes('--check')
const categories = ['basic', 'dodge', 'special', 'chain', 'assist']
const skillRef = /\{Skill:(\d+)[^}]*\}(?:\*(\d+))?/g
const sumRefs = (desc) => [...String(desc ?? '').matchAll(new RegExp(skillRef.source, 'g'))]
  .map((m) => ({ moveId: m[1], count: Number(m[2] ?? 1) }))
const unique = (xs) => [...new Set(xs)]
const isCoop = (name) => /协同/.test(String(name ?? ''))
const variantSignals = (name) => ['协同', '强化', '蓄力', '改', '高爆', '破甲', '失衡', '触发', '大型', '中型', '小型']
  .filter((token) => String(name ?? '').includes(token))
const strip = (name) => String(name ?? '').replace(/^\(Test\d+\)/, '').trim()

const files = readdirSync(rawDir).filter((f) => /^\d+\.json$/.test(f)).sort()
const explicitSumGroups = []
const entryCandidates = []
let firstSkillEntryCount = 0
const firstSkillEntryByCategory = Object.fromEntries(categories.map((c) => [c, 0]))
const hash = createHash('sha256')
for (const file of files) {
  const agentId = file.slice(0, 4)
  const text = readFileSync(join(rawDir, file), 'utf8')
  hash.update(file).update(text)
  const raw = JSON.parse(text)
  for (const category of categories) {
    const descriptions = raw.skill?.[category]?.description ?? []
    for (const [entryIndex, entry] of descriptions.entries()) {
      const params = []
      for (const [paramIndex, param] of (entry?.param ?? []).entries()) {
        const terms = sumRefs(param?.desc)
        if (!terms.length) continue
        const item = {
          paramIndex,
          name: strip(param?.name),
          desc: String(param?.desc ?? ''),
          terms,
          coop: isCoop(param?.name),
          variantSignals: variantSignals(param?.name),
        }
        if (/倍率/.test(item.name)) params.push(item)
        if (terms.length >= 2) {
          explicitSumGroups.push({
            agentId, category, entryIndex, entryName: strip(entry?.name),
            paramIndex, paramName: item.name, terms,
            coop: item.coop, variantSignals: item.variantSignals,
          })
        }
      }
      const memberIds = unique(params.flatMap((p) => p.terms.map((t) => t.moveId)))
      if (memberIds.length < 2) continue
      const energyText = (entry?.param ?? [])
        .filter((p) => /能量/.test(String(p?.name ?? '')) && /消耗|所需/.test(String(p?.name ?? '')))
        .map((p) => ({ name: strip(p?.name), desc: strip(p?.desc) }))
      // 与早期 scan5.py 对拍：每个 param 只取首个 Skill；主产物仍保留完整引用闭包。
      const firstSkillIds = unique(params.map((p) => p.terms[0]?.moveId).filter(Boolean))
      if (firstSkillIds.length >= 2) {
        firstSkillEntryCount++
        firstSkillEntryByCategory[category]++
      }
      const damageActionIds = unique(params
        .filter((p) => !p.coop && p.terms.length === 1 && /伤害倍率|Prop:1001/.test(p.name + ' ' + p.desc))
        .map((p) => p.terms[0].moveId))
      const sharedEnergyCandidate = energyText.length === 1 && damageActionIds.length >= 2 && !params.some((p) => p.terms.length >= 2)
      entryCandidates.push({
        agentId, category, entryIndex, entryName: strip(entry?.name),
        class: sharedEnergyCandidate ? 'chainSharedEnergy' : 'indep',
        classNote: sharedEnergyCandidate
          ? '非协同单引用伤害段≥2、整条仅一个通用耗能标注、无显式求和；只是整链候选，仍需原文确认各段连续发生。'
          : '不满足chainSharedEnergy初筛；indep仅表示未入③类，不等于已证明独立。',
        memberIds,
        baseMemberIds: unique(params.filter((p) => !p.coop).flatMap((p) => p.terms.map((t) => t.moveId))),
        variantIds: unique(params.filter((p) => p.coop).flatMap((p) => p.terms.map((t) => t.moveId))),
        damageActionIds,
        hasExplicitSum: params.some((p) => p.terms.length >= 2),
        hasVariants: params.some((p) => p.coop),
        variantSignals: unique(params.flatMap((p) => p.variantSignals)),
        energyText,
        params,
      })
    }
  }
}

/** 只读解析现有 TS 登记表，避免把 TS 执行环境引进生成器。 */
const stdText = readFileSync(join(root, 'src/data/standardMultiplierTable.ts'), 'utf8')
const coefficientText = stdText.match(/export const MOVE_FUSION_GROUPS:[\s\S]*?=\s*\[([\s\S]*?)\n\]/)?.[1] ?? ''
const coefficientGroups = [...coefficientText.matchAll(/members:\s*\[([^\]]+)\]/g)]
  .map((m) => ({ members: [...m[1].matchAll(/'(\d+)'/g)].map((x) => x[1]) }))
const fixedText = stdText.match(/export const FIXED_RECORD_UNITS:[\s\S]*?=\s*\[([\s\S]*)$/)?.[1] ?? ''
const fixedRecords = [...fixedText.matchAll(/\{\s*agentId:\s*'(\d+)',\s*moveId:\s*'([^']+)',[\s\S]*?members:\s*\[([^\]]+)\]/g)]
  .map((m) => ({ agentId: m[1], moveId: m[2], members: [...m[3].matchAll(/'(\d+)'/g)].map((x) => x[1]) }))
const executionText = readFileSync(join(root, 'src/data/moveFusions.ts'), 'utf8')
const executionGroups = [...executionText.matchAll(/(?:export\s+)?const\s+([A-Z0-9_]+):\s*MoveFusionGroup\s*=\s*\{([\s\S]*?)\n\}/g)]
  .map((m) => ({
    key: m[1],
    moveId: m[2].match(/moveId:\s*'(\d+)'/)?.[1] ?? '',
    agentId: m[2].match(/agentId:\s*'(\d+)'/)?.[1] ?? '',
    terms: [...m[2].matchAll(/\{\s*moveId:\s*'(\d+)',\s*count:\s*(\d+)/g)]
      .map((x) => ({ moveId: x[1], count: Number(x[2]) })),
  }))
// 与 extract-move-fusions.mjs 相同的 terms 签名去重：伤害/失衡两行是一组，不是两组。
const uniqueExplicitMap = new Map()
for (const group of explicitSumGroups) {
  const signature = group.terms.map((t) => `${t.moveId}:${t.count}`).join('+')
  if (!uniqueExplicitMap.has(signature)) uniqueExplicitMap.set(signature, { signature, ...group, sources: [] })
  uniqueExplicitMap.get(signature).sources.push({ agentId: group.agentId, category: group.category, entryIndex: group.entryIndex, paramName: group.paramName })
}
const uniqueExplicitSumGroups = [...uniqueExplicitMap.values()]
const sameSet = (a, b) => a.length === b.length && new Set(a).size === a.length && a.every((x) => b.includes(x))
const sameTerms = (a, b) => sameSet(a.map((t) => `${t.moveId}:${t.count}`), b.map((t) => `${t.moveId}:${t.count}`))
const entryCovers = (agentId, ids) => entryCandidates.filter((r) => r.agentId === agentId && ids.every((id) => r.memberIds.includes(id)))
const explicitCovers = (agentId, ids) => explicitSumGroups.filter((r) => r.agentId === agentId && ids.every((id) => r.terms.some((t) => t.moveId === id)))
const comparison = {
  coefficientGroups: coefficientGroups.map((g) => ({
    ...g,
    exactExplicit: explicitSumGroups.some((r) => sameSet(r.terms.map((t) => t.moveId), g.members)),
    entryMatches: entryCovers(g.members[0]?.slice(0, 4) ?? '', g.members).map((r) => ({ agentId: r.agentId, entryIndex: r.entryIndex, entryName: r.entryName })),
  })),
  fixedRecords: fixedRecords.map((g) => ({
    ...g,
    entryMatches: entryCovers(g.agentId, g.members).map((r) => ({ entryIndex: r.entryIndex, entryName: r.entryName })),
    explicitMatches: explicitCovers(g.agentId, g.members).map((r) => ({ entryIndex: r.entryIndex, paramName: r.paramName })),
  })),
  executionGroups: executionGroups.map((g) => ({
    ...g,
    exactExplicit: explicitSumGroups.some((r) => r.agentId === g.agentId && sameTerms(r.terms, g.terms)),
    entryMatches: entryCovers(g.agentId, g.terms.map((t) => t.moveId)).map((r) => ({ entryIndex: r.entryIndex, entryName: r.entryName })),
  })),
}
comparison.uniqueExplicitSumCoverage = uniqueExplicitSumGroups.map((g) => ({
  signature: g.signature,
  agentId: g.agentId,
  category: g.category,
  entryName: g.entryName,
  paramName: g.paramName,
  executionMatches: comparison.executionGroups
    .filter((e) => e.agentId === g.agentId && e.exactExplicit && sameTerms(e.terms, g.terms))
    .map((e) => e.key),
}))
const countBy = (rows, key) => Object.fromEntries(categories.map((cat) => [cat, rows.filter((r) => r[key] === cat).length]))
const withCoop = entryCandidates.filter((r) => r.hasVariants)
const result = {
  schemaVersion: 1,
  fact: '同param显式求和=强融合证据；同entry多Skill仅关系候选，协同/蓄力/状态等分支不得自动相加；本产物只读，不接计算。',
  generatedBy: 'scripts/derive-move-fusions.mjs',
  generatedFrom: 'node scripts/derive-move-fusions.mjs（--check 只校验漂移）；输入=data/raw/nanoka_missing/full + 两张现有登记表',
  sourceGlob: 'data/raw/nanoka_missing/full/<agentId>.json（排除_en）',
  sourceSha256: hash.digest('hex'),
  summary: {
    files: files.length,
    entryCandidates: entryCandidates.length,
    entryCandidatesByCategory: countBy(entryCandidates, 'category'),
    firstSkillEntryCandidates: firstSkillEntryCount,
    firstSkillEntryCandidatesByCategory: firstSkillEntryByCategory,
    chainSharedEnergyCandidates: entryCandidates.filter((r) => r.class === 'chainSharedEnergy').length,
    chainSharedEnergyCandidatesByCategory: countBy(entryCandidates.filter((r) => r.class === 'chainSharedEnergy'), 'category'),
    entryCandidatesWithCoopVariant: withCoop.length,
    entryCandidatesWithCoopVariantByCategory: countBy(withCoop, 'category'),
    entryCandidatesWithExplicitSum: entryCandidates.filter((r) => r.hasExplicitSum).length,
    explicitSumParams: explicitSumGroups.length,
    explicitSumParamsByCategory: countBy(explicitSumGroups, 'category'),
    uniqueExplicitSumGroups: uniqueExplicitSumGroups.length,
    uniqueExplicitSumGroupsCoveredByExecution: comparison.uniqueExplicitSumCoverage.filter((g) => g.executionMatches.length > 0).length,
    coefficientGroups: coefficientGroups.length,
    fixedRecords: fixedRecords.length,
    executionGroups: executionGroups.length,
  },
  comparison,
  explicitSumGroups,
  uniqueExplicitSumGroups,
  entryCandidates,
}
const serialized = JSON.stringify(result, null, 2) + '\n'
if (check) {
  if (!existsSync(outputPath) || readFileSync(outputPath, 'utf8') !== serialized) {
    console.error('derived-move-fusions.json 非最新：运行 node scripts/derive-move-fusions.mjs')
    process.exit(1)
  }
  console.log('derived-move-fusions.json 已是最新')
} else {
  writeFileSync(outputPath, serialized)
  console.log(JSON.stringify(result.summary, null, 2))
  console.log('已写入 scripts/lib/derived-move-fusions.json（只读候选，未接计算）')
}
