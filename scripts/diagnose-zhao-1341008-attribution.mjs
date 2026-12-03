#!/usr/bin/env node
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  buildAttackerIdentityResolver,
  collectRealityGroups,
  decodeTable,
  loadFusionCandidateIds,
} from './lib/single-hit-reconcile.mjs'

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const BEGIN = '---ZHAO-1341008-ATTRIBUTION-JSON---'
const END = '---ZHAO-1341008-ATTRIBUTION-END---'
const SCENES = [
  { id: 'attempt5', battle: '2026-12-02/Attempt 5', observed: true },
  { id: 'b31', battle: '2026-12-02/Battle 31', observed: false },
  { id: 'b33', battle: '2026-12-02/Battle 33', observed: false },
  { id: 'b34', battle: '2026-12-02/Battle 34', observed: false },
]
const RAW_FIELDS = [
  'result_seq', 'result_order', 'hit_order', 'time_s', 'attacker', 'skill_id',
  'skill_id_source', 'ability', 'attack_tags', 'castMoveId', 'damage_owner_id',
  'damage_owner', 'damage_owner_kind', 'mechanism_id', 'mechanism_branch', 'mechanism_trigger_index',
  'hit_type', 'damage', 'hit_split', 'damage_mv_pct', 'base_damage', 'added_damage',
  'atk', 'scaling_stat', 'scaling_value', 'dmg_bonus_pct', 'dmg_bonus_multiplier',
  'effective_def', 'pen_ratio_pct', 'pen_ratio_multiplier', 'def_multiplier',
  'res_ignore_pct', 'res_multiplier', 'crit', 'crit_multiplier',
  'during_stun', 'stun_multiplier', 'dmg_taken_multiplier',
  'dmg_taken_list_multiplier', 'final_multiplier', 'space_damage_multiplier',
  'sheer_dmg_multiplier', 'sharp_dmg_multiplier', 'not_stunned_taken_multiplier',
  'unnamed_bonus_multiplier', 'unnamed_multiplier', 'buddy_damage_multiplier',
  'damage_check', 'fullActionBounds',
]
const bool = value => /^(yes|true|1)$/i.test(String(value ?? ''))
const same = (a, b) => Number(a) === Number(b)
const unique = values => [...new Set(values.map(value => JSON.stringify(value ?? null)))]
  .map(value => JSON.parse(value))
  .sort((a, b) => typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b)))

export function ratioCluster(ratio) {
  return Number.isFinite(ratio) && ratio >= 11 && ratio < 11.1 ? 'about-11.02' : 'other-finite'
}

export function rawHitsFor(group, decodedHits, resolveAttacker) {
  return decodedHits.filter(hit => {
    if (String(hit.skill_id ?? '') !== String(group.moveId)) return false
    const owner = hit.damage_owner_id !== null && hit.damage_owner_id !== undefined && hit.damage_owner_id !== ''
      ? String(hit.damage_owner_id) : resolveAttacker(hit.attacker).agentId
    if (String(owner ?? '') !== String(group.agentId)) return false
    return bool(hit.crit ?? hit.crit_raw) === group.state.crit
      && bool(hit.during_stun) === group.state.stunned
      && same(hit.effective_def, group.state.effectiveDefense)
      && same(hit.def_multiplier, group.state.defMultiplier)
      && same(hit.dmg_bonus_multiplier, group.state.damageBonusMultiplier)
      && same(hit.dmg_taken_multiplier, group.state.damageTakenMultiplier)
      && same(hit.res_multiplier, group.state.resistanceMultiplier)
      && same(hit.final_multiplier, group.state.finalMultiplier)
      && (!group.state.crit || same(hit.crit_multiplier, group.state.critMultiplier))
      && (!group.state.stunned || same(hit.stun_multiplier, group.state.stunMultiplier))
  })
}

export function summarizeRaw(group, hits) {
  const values = Object.fromEntries(RAW_FIELDS.map(field => [field, unique(hits.map(hit => hit[field] ?? null))]))
  return {
    n: hits.length,
    rowLocators: hits.map(hit => ({ rawIndex: hit.__index ?? null, result_seq: hit.result_seq ?? null, time_s: hit.time_s ?? null })),
    rows: hits.map(hit => ({ rawIndex: hit.__index ?? null, ...Object.fromEntries(RAW_FIELDS.map(field => [field, hit[field] ?? null])) })),
    damage: hits.reduce((sum, hit) => sum + Number(hit.damage), 0),
    rowCalls: hits.reduce((sum, hit) => sum + Number(hit.hit_split), 0),
    fullRowBaseDamage: unique(hits.map(hit => Number(hit.base_damage) / Number(hit.hit_split))),
    fullRowDamageMvPct: unique(hits.map(hit => Number(hit.damage_mv_pct) / Number(hit.hit_split))),
    values,
  }
}


export function buildCastWindows(hits) {
  const ordered = [...hits].sort((a, b) => Number(a.time_s) - Number(b.time_s)
    || Number(a.result_seq) - Number(b.result_seq) || Number(a.__index) - Number(b.__index))
  const windows = []
  let current = []
  let split = 0
  const close = () => {
    if (current.length) windows.push(current)
    current = []
    split = 0
  }
  for (const hit of ordered) {
    const value = Number(hit.hit_split)
    if (current.length && Math.abs(value - 0.1) < 1e-9) close()
    current.push(hit)
    split += value
    if (split >= 1 - 1e-9) close()
  }
  close()
  const expected = [0.1, 0.12, 0.14, 0.16, 0.18, 0.3]
  return windows.map((rows, index) => {
    const splitSum = rows.reduce((sum, hit) => sum + Number(hit.hit_split), 0)
    const splits = rows.map(hit => Number(hit.hit_split))
    return {
      window: index + 1,
      complete: Math.abs(splitSum - 1) < 1e-9,
      canonicalSixSegment: splits.length === expected.length
        && splits.every((value, i) => Math.abs(value - expected[i]) < 1e-9),
      splitSum,
      rawIndices: rows.map(hit => hit.__index),
      rowLocators: rows.map(hit => ({ rawIndex: hit.__index, result_seq: hit.result_seq ?? null, time_s: hit.time_s ?? null })),
      rows: rows.map(hit => ({
        rawIndex: hit.__index,
        result_seq: hit.result_seq ?? null,
        time_s: hit.time_s ?? null,
        skill_id: hit.skill_id ?? null,
        ability: hit.ability ?? null,
        attack_tags: hit.attack_tags ?? null,
        crit: bool(hit.crit ?? hit.crit_raw),
        during_stun: bool(hit.during_stun),
        damageBonusMultiplier: Number(hit.dmg_bonus_multiplier),
        hit_split: Number(hit.hit_split),
        damage_mv_pct: Number(hit.damage_mv_pct),
        damage: Number(hit.damage),
        base_damage: Number(hit.base_damage),
        added_damage: hit.added_damage == null ? null : Number(hit.added_damage),
      })),
    }
  })
}

function windowEvidenceFor(check, windows, rowGroupMap) {
  const own = new Set(check.raw.rows.map(row => row.rawIndex))
  return windows.filter(window => window.rows.some(row => own.has(row.rawIndex))).map(window => ({
    window: window.window,
    complete: window.complete,
    canonicalSixSegment: window.canonicalSixSegment,
    splitSum: window.splitSum,
    ownRawIndices: window.rows.filter(row => own.has(row.rawIndex)).map(row => row.rawIndex),
    complementaryRows: window.rows.filter(row => !own.has(row.rawIndex)).map(row => ({
      ...row,
      officialGroup: rowGroupMap.get(row.rawIndex) ?? null,
    })),
  }))
}

export function recomputeRatio(enginePerRowCall, damage, rowCalls) {
  return Number(enginePerRowCall) / (Number(damage) / Number(rowCalls))
}

function baselineForScene(scene) {
  const officialPath = resolve(ROOT, `.zc/reconcile/1341-${scene.id}.single-hit.json`)
  const rawPath = resolve(process.env.COMBAT_SAVE_DIR || '/mnt/f/3.2/Combat Logs', scene.battle, 'combat-log.json')
  const official = JSON.parse(readFileSync(officialPath, 'utf8'))
  const raw = JSON.parse(readFileSync(rawPath, 'utf8'))
  const decodedHits = decodeTable(raw.hits).map((hit, index) => ({ ...hit, __index: index }))
  const resolveAttacker = buildAttackerIdentityResolver(raw)
  const reality = collectRealityGroups(raw, {
    agents: ['1341'], moves: ['1341008'], fusionIds: loadFusionCandidateIds(ROOT),
  })
  const groups = official.groups.map((group, index) => ({ group, index }))
    .filter(({ group }) => group.moveId === '1341008')
  const memberships = groups.map(({ group, index }) => ({
    group, index, hits: rawHitsFor(group, decodedHits, resolveAttacker),
  }))
  for (const { group, index, hits } of memberships) {
    if (hits.length !== group.n) throw new Error(`${scene.id}/${index} raw n=${hits.length} != 正式 n=${group.n}`)
  }
  const rowGroupMap = new Map()
  for (const { group, index, hits } of memberships) for (const hit of hits) {
    rowGroupMap.set(hit.__index, {
      officialJsonPath: `$.groups[${index}]`, status: group.status, ratio: group.ratio,
      crit: group.state.crit, stunned: group.state.stunned,
      damageBonusMultiplier: group.state.damageBonusMultiplier,
    })
  }
  const ownedHits = decodedHits.filter(hit => {
    if (String(hit.skill_id ?? '') !== '1341008') return false
    const owner = hit.damage_owner_id !== null && hit.damage_owner_id !== undefined && hit.damage_owner_id !== ''
      ? String(hit.damage_owner_id) : resolveAttacker(hit.attacker).agentId
    return String(owner ?? '') === '1341'
  })
  const castWindows = buildCastWindows(ownedHits)
  const finite = memberships.filter(({ group }) => Number.isFinite(group.ratio))
  const checks = finite.map(({ group, index, hits }) => {
    const realityGroup = reality.groups.find(candidate => candidate.key === group.key)
    if (!realityGroup) throw new Error(`${scene.id} raw 缺组 ${index}: ${group.key}`)
    const rawSummary = summarizeRaw(group, hits)
    const realPerRowCall = rawSummary.damage / rawSummary.rowCalls
    const ratio = recomputeRatio(group.enginePerRowCall, rawSummary.damage, rawSummary.rowCalls)
    const check = {
      scene: scene.id,
      provenance: scene.observed ? 'observed' : 'unproven',
      buildAlignment: official.engine.buildAlignment,
      officialJsonPath: `$.groups[${index}]`,
      key: group.key,
      state: group.state,
      engineState: group.engineState,
      engineRowId: group.engineRowId,
      enginePerRowCall: group.enginePerRowCall,
      n: group.n,
      rawMatchedN: hits.length,
      damage: rawSummary.damage,
      storedDamage: group.damage,
      rowCalls: rawSummary.rowCalls,
      storedRowCalls: group.rowCalls,
      realPerRowCall,
      storedRealPerRowCall: group.realPerRowCall,
      recomputedRatio: ratio,
      storedRatio: group.ratio,
      ratioError: Math.abs(ratio - group.ratio),
      realError: Math.abs(realPerRowCall - group.realPerRowCall),
      cluster: ratioCluster(group.ratio),
      raw: rawSummary,
      classification: 'pending',
      checkedChannels: [
        'moveId/engineRowId/execution/result', 'fusion/derived-hit',
        'attack_tags/skill_id/result_seq/time_s/hit_split完整窗与互补组',
        'attack_tags/ability是否被引擎折叠',
        'crit/critMultiplier', 'dmgBonus', 'effectiveDef/defMultiplier',
        'resistance/resIgnore', 'stun/taken/final',
      ],
    }
    if (check.ratioError > 1e-9 || check.realError > 1e-9 || check.rawMatchedN !== group.n
      || Math.abs(check.damage - check.storedDamage) > 1e-7 || Math.abs(check.rowCalls - check.storedRowCalls) > 1e-9) {
      throw new Error(`基线重算失败: ${JSON.stringify(check)}`)
    }
    check.windowEvidence = windowEvidenceFor(check, castWindows, rowGroupMap)
    check.windowGate = {
      touched: check.windowEvidence.length,
      allComplete: check.windowEvidence.every(window => window.complete),
      allCanonicalSixSegment: check.windowEvidence.every(window => window.canonicalSixSegment),
      complementaryRowCount: check.windowEvidence.reduce((sum, window) => sum + window.complementaryRows.length, 0),
      complementaryFinalAddedRows: check.windowEvidence.flatMap(window => window.complementaryRows)
        .filter(row => Math.abs(row.hit_split - 0.3) < 1e-9 && Number(row.added_damage) > 0).length,
    }
    check.identityGate = {
      rawAbilities: check.raw.values.ability,
      rawAttackTags: check.raw.values.attack_tags,
      rawSkillIds: check.raw.values.skill_id,
      engineRowId: check.engineRowId,
    }
    return check
  })
  return {
    ...scene,
    officialPath,
    rawPath,
    all1341008Groups: groups.length,
    open1341008Groups: groups.length - finite.length,
    finiteCount: finite.length,
    clusterCounts: {
      about1102: finite.filter(({ group }) => ratioCluster(group.ratio) === 'about-11.02').length,
      otherFinite: finite.filter(({ group }) => ratioCluster(group.ratio) === 'other-finite').length,
    },
    checks,
    castWindows,
    skillPlans: official.skillPlans,
    dir: resolve(rawPath, '..'),
  }
}

function runEngine(baselines) {
  const requestPath = resolve(ROOT, `.zc/reconcile/zhao-1341008-attribution.request-${process.pid}.json`)
  const request = {
    scenes: baselines.filter(scene => scene.finiteCount > 0).map(scene => ({
      id: scene.id,
      dir: scene.dir,
      skillPlans: scene.skillPlans,
      groups: scene.checks.map(check => ({ key: check.key, agentId: '1341', moveId: '1341008', state: check.state })),
    })),
  }
  writeFileSync(requestPath, JSON.stringify(request))
  const command = 'npx vitest run src/scripts/__tests__/zhao1341008Attribution.test.ts --maxWorkers=1'
  try {
    const child = spawnSync('npx', ['vitest', 'run', 'src/scripts/__tests__/zhao1341008Attribution.test.ts', '--maxWorkers=1'], {
      cwd: ROOT,
      env: { ...process.env, ZHAO_ATTRIBUTION_REQUEST: requestPath },
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    })
    const output = String(child.stdout ?? '') + String(child.stderr ?? '')
    const tail = output.split(String.fromCharCode(10))
      .filter(line => line.length < 10000 && !line.includes(BEGIN) && !line.includes(END))
      .slice(-24).join(String.fromCharCode(10))
    const begin = output.indexOf(BEGIN)
    const end = output.indexOf(END)
    if (child.status !== 0 || begin < 0 || end < 0) {
      throw new Error(`公开引擎诊断失败(exit=${child.status ?? child.error?.message}): ${tail}`)
    }
    return { command, tail, output: JSON.parse(output.slice(begin + BEGIN.length, end).trim()) }
  } finally {
    try { unlinkSync(requestPath) } catch { /* 临时请求不存在不影响诊断 */ }
  }
}


function classifyWithPublicRows(check) {
  const diagnostic = check.engineDiagnostic
  const executions = diagnostic.executions ?? []
  const execution = executions.length === 1 ? executions[0] : null
  const move = diagnostic.move
  const rawAdded = check.raw.values.added_damage.filter(value => value !== null)
  const identityUnique = check.raw.values.ability.length === 1
    && check.raw.values.attack_tags.length === 1
    && check.raw.values.skill_id.length === 1
    && execution?.moveId === '1341008'
    && move?.id === '1341008'
    && diagnostic.engineRowId === check.engineRowId
  const completeWindow = check.windowGate.allComplete && check.windowGate.allCanonicalSixSegment
  const statePartition = check.windowGate.complementaryRowCount > 0
  check.executionResultEvidence = {
    identityUnique,
    execution: execution ? {
      moveId: execution.moveId, count: execution.count, damageMultiplier: execution.damageMultiplier,
      flatDamageBonus: execution.flatDamageBonus, timeBucket: execution.timeBucket,
      critDmgBonus: execution.critDmgBonus ?? null,
    } : null,
    catalogMove: move ? {
      id: move.id, name: move.name,
      damageRows: move.rows.filter(row => String(row.kind).includes('damage') || String(row.id).startsWith('damage')),
    } : null,
    resultRow: diagnostic.row ? {
      id: diagnostic.row.id, moveId: diagnostic.row.moveId, multiplier: diagnostic.row.multiplier,
      perDamage: diagnostic.row.perDamage, formula: diagnostic.row.formula,
    } : null,
    baseResultRow: diagnostic.baseRow ? {
      id: diagnostic.baseRow.id, multiplier: diagnostic.baseRow.multiplier,
      perDamage: diagnostic.baseRow.perDamage, formula: diagnostic.baseRow.formula,
    } : null,
    rawFullRowDamageMvPct: check.raw.fullRowDamageMvPct,
    rawAddedDamage: rawAdded,
    engineFlatDamageBonus: execution?.flatDamageBonus ?? null,
    finalAddedRowsInOwnGroup: check.raw.rows.filter(row => Math.abs(Number(row.hit_split) - 0.3) < 1e-9 && Number(row.added_damage) > 0)
      .map(row => ({ result_seq: row.result_seq, time_s: row.time_s, added_damage: row.added_damage })),
    finalAddedRowsInComplementaryGroups: check.windowGate.complementaryFinalAddedRows,
  }
  check.stateInputComparison = {
    raw: check.state,
    engine: diagnostic.engineState,
    dmgBonusAdjustment: diagnostic.damageBonusAdjustment,
    probeStatus: diagnostic.status,
    gap: diagnostic.gap,
    samePublicResultAsOfficial: Math.abs(Number(diagnostic.enginePerRowCall) - Number(check.enginePerRowCall)) <= 1e-7,
  }
  check.attackTagAbilityFold = {
    rawAbilities: check.raw.values.ability,
    rawAttackTags: check.raw.values.attack_tags,
    executionMoveIds: [...new Set(executions.map(row => row.moveId))],
    distinctRawAbilityFolded: check.raw.values.ability.length > 1 && executions.length === 1,
    conclusion: check.raw.values.ability.length === 1 && check.raw.values.attack_tags.length === 1
      ? 'raw仅一个ability/attack_tags，不支持不同身份被折叠；相同归一化状态得到相同引擎值'
      : '存在多个raw身份，需继续核对execution折叠',
  }
  if (completeWindow && identityUnique && statePartition) {
    check.classification = '状态通道'
    check.classificationReason = '同一raw六段整招被crit等状态拆到互补正式组；子集damage/Σhit_split与整招result.perDamage不是同一口径。尾段added_damage与引擎固定flatDamageBonus另列，未反拟合。'
    check.unresolvedChannels = execution && rawAdded.some(value => Math.abs(Number(value) - Number(execution.flatDamageBonus)) > 0.01)
      ? ['raw尾段added_damage与引擎固定flatDamageBonus不一致；缺真实蓄力时长/逐cast执行输入，不改生产猜测']
      : []
  } else {
    check.classification = '未解释'
    check.classificationReason = '触及不完整raw窗，不能把缺失尾段猜成实战缺击或引擎错误。'
    check.unresolvedChannels = check.windowEvidence.filter(window => !window.complete || !window.canonicalSixSegment)
      .map(window => `window${window.window}: splitSum=${window.splitSum}, complete=${window.complete}, canonical=${window.canonicalSixSegment}；中断/漏记/尾段归属未定`)
  }
}

export function main() {
  const baselineOnly = process.argv.includes('--baseline-only')
  const outFlag = process.argv.indexOf('--out')
  const out = outFlag >= 0 ? resolve(process.argv[outFlag + 1]) : resolve(ROOT, '.zc/reconcile/zhao-1341008-attribution.json')
  const scenes = SCENES.map(baselineForScene)
  const checks = scenes.flatMap(scene => scene.checks)
  if (checks.length !== 16 || checks.filter(check => check.cluster === 'about-11.02').length !== 6) {
    throw new Error(`真实 ratio 聚类漂移: finite=${checks.length}, about11=${checks.filter(check => check.cluster === 'about-11.02').length}`)
  }
  const engine = baselineOnly ? null : runEngine(scenes)
  if (engine) {
    for (const scene of scenes) {
      const engineScene = engine.output.scenes.find(candidate => candidate.id === scene.id)
      for (const check of scene.checks) {
        const result = engineScene?.results.find(candidate => candidate.key === check.key)
        if (!result) throw new Error(`公开引擎缺结果 ${scene.id}/${check.officialJsonPath}`)
        check.engineDiagnostic = result
        check.afterRatio = Number.isFinite(result.enginePerRowCall)
          ? recomputeRatio(result.enginePerRowCall, check.damage, check.rowCalls) : null
        classifyWithPublicRows(check)
      }
    }
  }
  const output = {
    format: 'zhao-1341008-attribution/1',
    generatedAt: new Date().toISOString(),
    finiteCount: checks.length,
    clusterCounts: {
      about1102: checks.filter(check => check.cluster === 'about-11.02').length,
      otherFinite: checks.filter(check => check.cluster === 'other-finite').length,
    },
    classificationCounts: Object.fromEntries(['唯一映射错误', '融合候选', '状态通道', '未解释']
      .map(kind => [kind, checks.filter(check => check.classification === kind).length])),
    observedClassificationCounts: Object.fromEntries(['唯一映射错误', '融合候选', '状态通道', '未解释']
      .map(kind => [kind, checks.filter(check => check.provenance === 'observed' && check.classification === kind).length])),
    incompleteWindows: scenes.flatMap(scene => scene.castWindows.filter(window => !window.complete || !window.canonicalSixSegment)
      .map(window => ({ scene: scene.id, window: window.window, splitSum: window.splitSum, rowLocators: window.rowLocators }))),
    maxEngineReprobeDelta: Math.max(...checks.map(check => Math.abs((check.afterRatio ?? Number.NaN) - check.recomputedRatio))),
    observed: {
      finiteCount: scenes.find(scene => scene.id === 'attempt5').finiteCount,
      about1102: scenes.find(scene => scene.id === 'attempt5').clusterCounts.about1102,
      otherFinite: scenes.find(scene => scene.id === 'attempt5').clusterCounts.otherFinite,
    },
    maxRatioRecomputeError: Math.max(...checks.map(check => check.ratioError)),
    maxRealRecomputeError: Math.max(...checks.map(check => check.realError)),
    engineCommand: engine?.command ?? null,
    engineTail: engine?.tail ?? null,
    scenes: scenes.map(({ skillPlans, dir, ...scene }) => scene),
  }
  writeFileSync(out, JSON.stringify(output, null, 2) + String.fromCharCode(10))
  console.log(JSON.stringify({
    out,
    finiteCount: output.finiteCount,
    clusterCounts: output.clusterCounts,
    observed: output.observed,
    classificationCounts: output.classificationCounts,
    observedClassificationCounts: output.observedClassificationCounts,
    incompleteWindows: output.incompleteWindows,
    maxEngineReprobeDelta: output.maxEngineReprobeDelta,
    maxRatioRecomputeError: output.maxRatioRecomputeError,
    scenes: scenes.map(scene => ({
      id: scene.id, provenance: scene.observed ? 'observed' : 'unproven',
      finite: scene.finiteCount, open: scene.open1341008Groups, clusters: scene.clusterCounts,
      ratios: scene.checks.map(check => ({
        group: check.officialJsonPath, ratio: check.recomputedRatio,
        rawMvPerRow: check.raw.fullRowDamageMvPct,
        rawBasePerRow: check.raw.fullRowBaseDamage,
        afterRatio: check.afterRatio ?? null,
      })),
    })),
    engineTail: output.engineTail,
  }, null, 2))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
