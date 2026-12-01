import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { performance } from 'node:perf_hooks';

const htmlPath = new URL('./pull-value-dp.html', import.meta.url);
const html = fs.readFileSync(htmlPath, 'utf8');
const match = html.match(/<script id="solver">([\s\S]*?)<\/script>/);
assert.ok(match, 'HTML 必须含可提取的纯求解器 script');
const context = { performance };
vm.createContext(context);
vm.runInContext(match[1] + '\n;globalThis.PullDp = PullDp;', context, { filename: 'pull-value-dp.solver.js' });
const PullDp = context.PullDp;
const EPS = PullDp.EPS;

function instances() {
  return [PullDp.makeDefaultInstance(), ...Array.from({ length: 8 }, (_, i) => PullDp.makeSeedInstance(i + 1))];
}
function countLeaves(inst, t = 0, h = new Array(inst.cards.length).fill(0), bank = inst.initialBank) {
  if (t === inst.grants.length) return 1;
  const before = bank + inst.grants[t];
  return PullDp.generateActions(inst, t, h, before)
    .reduce((sum, a) => sum + countLeaves(inst, t + 1, a.holdings, a.bank), 0);
}
function stable(r) {
  return JSON.parse(JSON.stringify({
    dp: { score: r.dp.score, spent: r.dp.spent, steps: r.dp.steps, states: r.dp.stats.states, memoHits: r.dp.stats.memoHits, nodes: r.dp.stats.nodes },
    exhaustive: { score: r.exhaustive.score, spent: r.exhaustive.spent, steps: r.exhaustive.steps, nodes: r.exhaustive.stats.nodes, leaves: r.exhaustive.stats.leaves },
    beams: Object.fromEntries([1, 2, 8].map(w => [w, { score: r.beams[w].score, spent: r.beams[w].spent, steps: r.beams[w].steps, states: r.beams[w].stats.states }])),
    ub: r.ub,
    loo: r.loo,
  }));
}

test('独立 HTML 契约：自包含、明确原型、纯求解器可提取', () => {
  assert.match(html, /PROTOTYPE/);
  assert.doesNotMatch(html, /<script\b[^>]*\bsrc\s*=/i);
  assert.doesNotMatch(html, /<link\b[^>]*\bhref\s*=/i);
  assert.doesNotMatch(html, /<img\b[^>]*\bsrc\s*=/i);
  assert.doesNotMatch(html, /\bfetch\s*\(|XMLHttpRequest|localStorage/);
  assert.doesNotMatch(match[1], /\bimport\b|@\//);
  assert.doesNotMatch(match[1], /\bdocument\b|\bwindow\b/);
  assert.match(html, /leave-one-out counterfactual marginal loss/);
  assert.match(html, /当前搜索分辨率不足/);
  for (const script of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) new vm.Script(script[1]);
});

test('购买动作：非递减下标、同卡连升、窗口/档位/预算且全集无重复', () => {
  const inst = PullDp.makeDefaultInstance();
  const actions = PullDp.generateActions(inst, 0, [0, 0, 0, 0], 30000);
  const signatures = new Set();
  for (const a of actions) {
    assert.ok(a.cost <= 30000);
    assert.ok(Number.isInteger(a.bank) && a.bank >= 0);
    const indices = a.purchases.map(p => inst.cards.findIndex(c => c.id === p.cardId));
    assert.equal(indices.join(','), [...indices].sort((x, y) => x - y).join(','));
    const key = a.purchases.map(p => p.cardId + ':' + p.tier).join('|');
    assert.ok(!signatures.has(key), '不得重复枚举购买排列：' + key);
    signatures.add(key);
    const tier = new Map();
    for (const p of a.purchases) {
      assert.ok(inst.cards.find(c => c.id === p.cardId).windows.includes(0));
      assert.equal(p.tier, (tier.get(p.cardId) ?? 0) + 1);
      assert.equal(p.cost, inst.cards.find(c => c.id === p.cardId).costs[p.tier - 1]);
      tier.set(p.cardId, p.tier);
    }
  }
  assert.ok(signatures.has('A:1|A:2'), '同卡必须允许同期连续升两档');
  assert.ok(signatures.has('A:1|B:1'), '默认预算必须允许 A+B');
  assert.ok(!actions.some(a => a.purchases.some(p => p.cardId === 'D')), 'D 不得在第 0 期购买');
  assert.equal(PullDp.generateActions(inst, 1, [0, 0, 0, 0], 15000)
    .filter(a => a.purchases.length).every(a => a.purchases.every(p => p.cardId === 'D')), true);
});

test('三房 oracle：全部 C(9,3) 三人组与精确不重叠分配', () => {
  const inst = PullDp.makeDefaultInstance(), oracle = PullDp.createOracle(inst);
  const assignment = oracle.assign(1, [2, 2, 2, 2]);
  assert.equal(oracle.stats.teamCandidates, 3 * 84);
  const used = assignment.picks.flat();
  assert.equal(new Set(used).size, used.length);
  assert.equal(used.length, 9);
  assert.ok(assignment.picks.every(team => team.length === 3));
  const ub = PullDp.relaxedUB(inst);
  const independent = oracle.assign(1, [2, 2, 2, 2]);
  assert.ok(ub >= independent.score);
});

test('近似 LOO：rawGap<0 显式告警，跨零不是零价值', () => {
  const x = PullDp.approximateLoo({ baseLb: 100, baseUb: 160, counterLb: 110, counterUb: 130 });
  assert.equal(x.rawGap, -10);
  assert.equal(x.searchInconsistent, true);
  assert.equal(x.label, '搜索不自洽');
  assert.equal(x.low, 0);
  assert.equal(x.high, 50);
  assert.equal(x.resolutionInsufficient, true);
});

const results = [];

test('默认案例 + 种子 1…8：DP=OPT、beam≤OPT≤UB、精确 LOO≥0', t => {
  for (const inst of instances()) {
    const r = PullDp.solveInstance(inst);
    results.push(r);
    assert.equal(r.dp.score, r.exhaustive.score, inst.name + ' 分数');
    assert.equal(r.dp.spent, r.exhaustive.spent, inst.name + ' 同分实际花费');
    assert.equal(r.dpEqualsOpt, true);
    assert.ok(r.dp.stats.states > 0 && r.dp.stats.memoHits > 0, inst.name + ' 必须复用相同 (t,h,b)');
    assert.equal(r.exhaustive.stats.leaves, countLeaves(inst), inst.name + ' 穷举叶子必须覆盖全部购买路径');
    assert.ok(r.exhaustive.stats.nodes > 0 && r.exhaustive.stats.oracleCalls > 0);
    for (const w of [1, 2, 8]) {
      assert.ok(r.beams[w].score <= r.dp.score + EPS, inst.name + ' beam ' + w + ' 超过 OPT');
      assert.ok(r.beams[w].spent >= 0 && r.beams[w].steps.length === 3);
    }
    assert.ok(r.dp.score <= r.ub + EPS, inst.name + ' UB 被证伪');
    for (const l of r.loo) {
      assert.ok(l.loo >= -EPS, inst.name + ' ' + l.cardId + ' 精确 LOO 为负');
      assert.ok(l.baselineScore <= r.dp.score + EPS, inst.name + ' ' + l.cardId + ' 禁卡单调性');
      assert.ok(l.approximate.low <= l.loo + EPS && l.loo <= l.approximate.high + EPS,
        inst.name + ' ' + l.cardId + ' 近似区间必须覆盖精确 LOO');
      if (l.approximate.rawGap < 0) assert.equal(l.approximate.searchInconsistent, true);
    }
    t.diagnostic(inst.name + ': OPT=' + r.dp.score.toFixed(3) + ' gap(1/2/8)=' + [1,2,8].map(w => (r.dp.score-r.beams[w].score).toFixed(3)).join('/') + ' states=' + r.dp.stats.states + ' memo=' + r.dp.stats.memoHits + ' nodes=' + r.dp.stats.nodes + '/' + r.exhaustive.stats.nodes + ' leaves=' + r.exhaustive.stats.leaves + ' oracle=' + r.dp.stats.oracleCalls + '/' + r.exhaustive.stats.oracleCalls + ' totalMs=' + r.totalMs.toFixed(1));
  }
  const summary = PullDp.summarize(results);
  assert.equal(summary.dpEqualsOpt, 9);
  t.diagnostic('SUMMARY ' + JSON.stringify(summary));
});

test('默认案例真实区分禁购价值与当前买入紧迫性', () => {
  const difference = PullDp.findLooBuyNowDifference(results[0]);
  assert.ok(difference, '默认案例必须出现符号或排序差异');
  if (difference.kind === 'ranking') {
    assert.ok(difference.loo > difference.otherLoo);
    assert.ok(difference.deltaBuyNow < difference.otherDeltaBuyNow);
  } else {
    assert.ok(difference.loo > 0 && difference.deltaBuyNow < 0);
  }
  assert.match(html, /两者排序也可不同|禁购有价值/);
});

test('同一 seed 重跑：分数、花费、计划、LOO、状态数确定一致', () => {
  const again = PullDp.solveInstance(PullDp.makeSeedInstance(4));
  assert.deepEqual(stable(again), stable(results[4]));
  assert.deepEqual(PullDp.makeSeedInstance(4), PullDp.makeSeedInstance(4));
});
