import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { serialize } from 'node:v8'

const cases = ['seed', 'yeshunguang', 'xigelide', 'claret', 'anomaly-pair']
const read = (mode, id) => JSON.parse(readFileSync('docs-local/curve-approx-' + mode + '-' + id + '.json', 'utf8'))
const readReference = id => read(existsSync('docs-local/curve-approx-R-' + id + '.json') ? 'R' : 'A', id)
const exact = Object.fromEntries(cases.flatMap(id => read('exact', id).map(row => [row.presetId, row])))
const internalB = Object.fromEntries(cases.flatMap(id => read('B', id).map(row => [row.presetId, row])))
const internalR = Object.fromEntries(cases.flatMap(id => readReference(id).map(row => [row.presetId, row])))
const sig = p => p.interactionsFilled + '/' + p.interactionsPlayed + '/' + p.costDetail

function triggerEvents(points) {
  const out = []
  let best = null
  for (let i = 0; i < points.length; i++) {
    const p = points[i], prev = points[i - 1]
    const add = type => out.push({ type, index: i, point: p.point, x: p.x })
    if (prev) {
      if ((prev.counts['大招'] ?? 0) !== (p.counts['大招'] ?? 0)) add('ultimate-count')
      if (((prev.counts['失衡'] ?? 0) === 0) !== ((p.counts['失衡'] ?? 0) === 0)) add('first-stun')
      if (((prev.counts['异常触发'] ?? 0) === 0) !== ((p.counts['异常触发'] ?? 0) === 0)) add('first-anomaly')
    }
    if (!best || p.dmg > best.dmg) {
      if (best && p.knobs.absorb !== best.knobs.absorb) add('best-absorb')
      if (best && sig(p) !== sig(best)) add('best-interactions')
      best = p
    }
  }
  return out
}

/** 难度点粗选：先端点，只在被跳过区间内部有游戏语义拐点时回探。 */
function selectDifficultyIndices(points) {
  if (points.length <= 2) return new Set(points.map((_, i) => i))
  const selected = new Set([0, points.length - 1])
  let changed = true
  while (changed) {
    changed = false
    const ordered = [...selected].sort((a, b) => a - b)
    for (let k = 1; k < ordered.length; k++) {
      const lo = ordered[k - 1], hi = ordered[k]
      if (hi - lo <= 1) continue
      const events = triggerEvents(points.slice(lo, hi + 1)).filter(e => e.index > 0 && e.index < hi - lo)
      if (!events.length) continue
      const mid = lo + events[0].index
      if (!selected.has(mid)) { selected.add(mid); changed = true }
    }
  }
  return selected
}
function frontier(points) {
  const sorted = [...points].sort((a, b) => a.x - b.x)
  const out = []
  for (const p of sorted) {
    const prior = out.at(-1)
    if (prior && Math.abs(prior.x - p.x) < 1e-9) {
      if (p.point === 'baseline' && prior.point !== 'baseline') continue
      if (p.dmg > prior.dmg) out[out.length - 1] = p
    } else out.push(p)
  }
  return out
}
function align(exactPoint, points) {
  const sameTier = points.find(p => p.point === exactPoint.point && Math.abs(p.x - exactPoint.x) < 1e-9)
  if (sameTier) return { dmg: sameTier.dmg, origin: 'exact', alignment: 'same-tier-same-x', sourceX: sameTier.x }
  const sameX = points.filter(p => Math.abs(p.x - exactPoint.x) < 1e-9).sort((a, b) => b.dmg - a.dmg)[0]
  if (sameX) return { dmg: sameX.dmg, origin: 'exact', alignment: 'same-x', sourceX: sameX.x }
  const f = frontier(points)
  if (!f.length) return { dmg: null, origin: 'interpolated', alignment: 'missing', sourceX: null }
  if (exactPoint.x < f[0].x) return { dmg: f[0].dmg, origin: 'interpolated', alignment: 'endpoint-clamp', sourceX: f[0].x }
  if (exactPoint.x > f.at(-1).x) return { dmg: f.at(-1).dmg, origin: 'interpolated', alignment: 'endpoint-clamp', sourceX: f.at(-1).x }
  for (let i = 1; i < f.length; i++) {
    const a = f[i - 1], b = f[i]
    if (exactPoint.x >= a.x && exactPoint.x <= b.x) {
      const t = (exactPoint.x - a.x) / (b.x - a.x)
      return { dmg: a.dmg + (b.dmg - a.dmg) * t, origin: 'interpolated', alignment: 'linear', sourceX: [a.x, b.x] }
    }
  }
  throw new Error('unreachable alignment')
}
function descent(points) {
  const f = frontier(points)
  let down = 0, total = 0
  for (let i = 1; i < f.length; i++) {
    if (f[i].x <= f[i - 1].x) continue
    total++
    if (f[i].dmg < f[i - 1].dmg) down++
  }
  return { down, total, frequency: total ? down / total : 0 }
}
const pointSha = points => createHash('sha256').update(serialize(points)).digest('hex')
const rows = []

for (const [presetId, e] of Object.entries(exact)) {
  const exactEvents = triggerEvents(e.points)
  for (const mode of ['A', 'B', 'R']) {
    const raw = mode === 'A' ? e : mode === 'B' ? internalB[presetId] : internalR[presetId]
    const selected = mode === 'R' ? new Set(raw.points.map((_, i) => i)) : selectDifficultyIndices(raw.points)
    const selectedPoints = raw.points.filter((_, i) => selected.has(i))
    const normalized = e.points.map(p => ({ ...p, ...align(p, selectedPoints) }))
    const comparisons = e.points.map((p, index) => {
      const aligned = align(p, selectedPoints)
      const signedErrorPct = aligned.dmg === null ? null : (aligned.dmg - p.dmg) / Math.max(1, Math.abs(p.dmg)) * 100
      return { index, point: p.point, exactX: p.x, exactDmg: p.dmg, ...aligned,
        signedErrorPct, absErrorPct: signedErrorPct === null ? null : Math.abs(signedErrorPct) }
    })
    const approxEvents = triggerEvents(selectedPoints)
    const triggers = exactEvents.map(event => {
      const candidates = approxEvents.filter(ae => ae.type === event.type)
      const nearest = candidates.sort((x, y) => Math.abs(x.x - event.x) - Math.abs(y.x - event.x))[0]
      return { ...event, approx: nearest ? { point: nearest.point, x: nearest.x, index: nearest.index } : null,
        tierOffset: nearest ? nearest.index - event.index : null, xOffset: nearest ? nearest.x - event.x : null,
        missing: !nearest }
    })
    const exactPeak = Math.max(...e.points.map(p => p.dmg))
    const approxPeak = Math.max(...selectedPoints.map(p => p.dmg))
    const actual = mode === 'A' ? {
      elapsedMs: e.elapsedMs, runCalcRound: e.runCalcRound,
      candidateEvaluations: e.candidateEvaluations, evaluatedPointCount: e.evaluatedPointCount,
    } : {
      elapsedMs: raw.elapsedMs, runCalcRound: raw.runCalcRound,
      candidateEvaluations: raw.candidateEvaluations, evaluatedPointCount: raw.evaluatedPointCount,
    }
    rows.push({
      caseId: e.caseId, scenario: e.scenario, presetId, mode,
      exactPoints: e.points.length, approxPoints: selectedPoints.length,
      selectedDifficultyPointCount: selected.size,
      futureSkippablePointCount: raw.points.length - selected.size,
      selectedSteps: mode === 'A' ? 20 : raw.selectedSteps,
      runs: mode === 'A' ? e.runs : raw.runs,
      triggeredRefinement: mode === 'A' ? false : raw.triggeredRefinement,
      triggers: mode === 'A' ? [] : raw.triggers,
      evaluatedPointCount: actual.evaluatedPointCount,
      exactEvaluatedPointCount: e.evaluatedPointCount,
      candidateEvaluations: actual.candidateEvaluations, exactCandidateEvaluations: e.candidateEvaluations,
      candidateRatio: actual.candidateEvaluations / e.candidateEvaluations,
      runCalcRound: actual.runCalcRound, exactRunCalcRound: e.runCalcRound,
      roundRatio: actual.runCalcRound / e.runCalcRound,
      elapsedMs: actual.elapsedMs, exactElapsedMs: e.elapsedMs,
      wallSpeedup: e.elapsedMs / actual.elapsedMs,
      exactTriggerDensity: exactEvents.length / Math.max(1, e.points.length - 1),
      approxTriggerDensity: approxEvents.length / Math.max(1, selectedPoints.length - 1),
      exactDescent: descent(e.points), approxDescent: descent(selectedPoints),
      maxAbsPointErrorPct: Math.max(...comparisons.map(p => p.absErrorPct ?? Infinity)),
      peakErrorPct: (approxPeak - exactPeak) / Math.max(1, Math.abs(exactPeak)) * 100,
      exactPointSha256: pointSha(e.points),
      approxPointSha256: pointSha(normalized.map(({ alignment, sourceX, ...p }) => p)),
      identicalPoints: pointSha(e.points) === pointSha(normalized.map(({ alignment, sourceX, ...p }) => p)),
      normalizedPoints: normalized,
      comparisons, triggerOffsets: triggers,
      missingTriggerCount: triggers.filter(t => t.missing).length,
      maxAbsTierOffset: Math.max(0, ...triggers.map(t => Math.abs(t.tierOffset ?? 0))),
    })
  }
}
function summarize(mode) {
  const group = rows.filter(r => r.mode === mode)
  const exactWall = group.reduce((s, r) => s + r.exactElapsedMs, 0)
  const wall = group.reduce((s, r) => s + r.elapsedMs, 0)
  const exactRounds = group.reduce((s, r) => s + r.exactRunCalcRound, 0)
  const rounds = group.reduce((s, r) => s + r.runCalcRound, 0)
  const exactCandidates = group.reduce((s, r) => s + r.exactCandidateEvaluations, 0)
  const candidates = group.reduce((s, r) => s + r.candidateEvaluations, 0)
  return {
    teams: group.length,
    maxErrorBuckets: {
      '<1%': group.filter(r => r.maxAbsPointErrorPct < 1).length,
      '1-5%': group.filter(r => r.maxAbsPointErrorPct >= 1 && r.maxAbsPointErrorPct < 5).length,
      '>=5%': group.filter(r => r.maxAbsPointErrorPct >= 5).length,
    },
    identicalPoints: group.filter(r => r.identicalPoints).length,
    totalWallSpeedup: exactWall / wall, exactWall, wall,
    totalRoundRatio: rounds / exactRounds, exactRounds, rounds,
    totalCandidateRatio: candidates / exactCandidates, exactCandidates, candidates,
    maxErrorPct: Math.max(...group.map(r => r.maxAbsPointErrorPct)),
    teamsOver5Pct: group.filter(r => r.maxAbsPointErrorPct >= 5).map(r => r.presetId),
    missingTriggers: group.reduce((s, r) => s + r.missingTriggerCount, 0),
    selectedDifficultyPoints: group.reduce((s, r) => s + r.selectedDifficultyPointCount, 0),
    exactDifficultyPoints: group.reduce((s, r) => s + r.exactPoints, 0),
    futureSkippablePoints: group.reduce((s, r) => s + r.futureSkippablePointCount, 0),
  }
}
const output = {
  schema: 2,
  correctedGrouping: '旧A实际粗化的是内部吸收网格，现改名R附加参考；真A只后处理完整精确结果，真B只后处理内部粗搜B结果。',
  verdict: {
    status: 'blocked',
    speedSource: 'B（内部搜索粗化）；真A实测成本1x，无实测提速',
    reason: '真A零误差但没有实际工作量节省；B总墙钟3.320x，但4/6队最大逐精确点误差≥5%，且缺失6个精确语义拐点。',
    usage: 'B只能在origin透明、标注近似误差风险的快速预览中继续研究；不得静默替换精确曲线。',
  },
  productionChanges: 0,
  alignment: '先对内部结果做相同难度点粗选：端点必选，被跳过区间内部有游戏语义拐点才回探。逐精确点同名同x优先，否则同x最高伤，再否则线性插值，超范围端点截断。插值/截断均origin=interpolated。',
  candidateDefinition: 'candidateEvaluations = calcOutput misses。真A只后处理精确结果，所以实际candidate/rounds/wall恒等于精确；selectedDifficultyPointCount仅是若未来可跳算时的点数，不是实测提速。',
  errorBucketRule: '<1% / 1%≤误差<5% / ≥5%，按每队最大逐精确点绝对相对误差。',
  counterexamples: {
    absorbOverflow: { sequence: [34.25, 86.39, 36.35, 22.52, 19.80],
      A: '不改变任何内部精算；对精确结果中已有的语义拐点可回探，但不能恢复精确阶段未计算的0.1吸收现场',
      B: '内部粗搜仍可能漏；只看0/0.2/0.4会漏86.39，禁止单调二分',
      R: '旧4档参考恰好含0.1，未漏本序列；不能据此推广',
    },
    parry7To8: { before: { parry: 7, dmgM: 75.17, windows: 6 }, after: { parry: 8, dmgM: 86.23, windows: 5 },
      A: '内部精确，不引入内部近似；最佳交互变化会触发难度点回探',
      B: '3×3组合不保证同时计算7与8，仍有局部拐点漏采风险',
      R: '只粗化吸收网格，不直接粗化弹刀7→8',
    },
  },
  summary: { A: summarize('A'), B: summarize('B') },
  referenceInternalAbsorbR: summarize('R'),
  rows,
}
writeFileSync('docs-local/curve-approx-matrix.json', JSON.stringify(output, null, 2))
console.log(JSON.stringify({ summary: output.summary, referenceInternalAbsorbR: output.referenceInternalAbsorbR }, null, 2))
