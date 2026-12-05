import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// @zc-candidate disorder-differentiable-recovery
// Synthetic optimization boundary only: no game data, replay, or production import.
const dual = (value, derivative = 0) => ({ value, derivative });
const lift = (x) => typeof x === 'number' ? dual(x) : x;
const add = (a, b) => {
  a = lift(a);
  b = lift(b);
  return dual(a.value + b.value, a.derivative + b.derivative);
};
const mul = (a, b) => {
  a = lift(a);
  b = lift(b);
  return dual(a.value * b.value, a.derivative * b.value + a.value * b.derivative);
};
const floorDual = (x) => dual(Math.floor(x.value), 0);

function floorObjective(theta) {
  // Within a fixed floor bucket d floor(theta) / d theta = 0.
  return { branch: `floor_bucket_${Math.floor(theta.value)}`, output: add(floorDual(theta), mul(0.25, theta)) };
}

function resetObjective(theta) {
  // At charge >= 2, reset to a constant zero; otherwise preserve charge.
  const reset = theta.value >= 2;
  const charge = reset ? dual(0) : theta;
  return { branch: reset ? 'reset' : 'accumulate', output: add(mul(10, charge), theta) };
}

function measure(id, objective, point, step) {
  const at = objective(dual(point, 1));
  const below = objective(dual(point - step));
  const above = objective(dual(point + step));
  const centralFiniteDifference = (above.output.value - below.output.value) / (2 * step);
  const fixedBranchAD = at.output.derivative;
  return {
    id,
    point,
    step,
    branchAtPoint: at.branch,
    branchesAtEndpoints: [below.branch, above.branch],
    crossesThreshold: below.branch !== above.branch,
    valueAtPoint: at.output.value,
    valuesAtEndpoints: [below.output.value, above.output.value],
    fixedBranchAD,
    centralFiniteDifference,
    fdMinusAD: centralFiniteDifference - fixedBranchAD,
    absoluteSeparation: Math.abs(centralFiniteDifference - fixedBranchAD),
  };
}

const cases = [
  measure('floor_non_threshold_control', floorObjective, 1.25, 0.25),
  measure('floor_cross_threshold', floorObjective, 1.75, 0.25),
  measure('reset_non_threshold_control', resetObjective, 1.25, 0.25),
  measure('reset_cross_threshold', resetObjective, 1.75, 0.25),
];
const byId = Object.fromEntries(cases.map((row) => [row.id, row]));

assert.equal(byId.floor_non_threshold_control.crossesThreshold, false);
assert.equal(byId.floor_non_threshold_control.fixedBranchAD, 0.25);
assert.equal(byId.floor_non_threshold_control.centralFiniteDifference, 0.25);
assert.equal(byId.floor_cross_threshold.crossesThreshold, true);
assert.equal(byId.floor_cross_threshold.fixedBranchAD, 0.25);
assert.equal(byId.floor_cross_threshold.centralFiniteDifference, 2.25);
assert.equal(byId.reset_non_threshold_control.crossesThreshold, false);
assert.equal(byId.reset_non_threshold_control.fixedBranchAD, 11);
assert.equal(byId.reset_non_threshold_control.centralFiniteDifference, 11);
assert.equal(byId.reset_cross_threshold.crossesThreshold, true);
assert.equal(byId.reset_cross_threshold.fixedBranchAD, 11);
assert.equal(byId.reset_cross_threshold.centralFiniteDifference, -29);

const result = {
  schemaVersion: 1,
  status: 'pass',
  scope: 'synthetic dual-number optimization boundary; not game observations or production validation',
  method: {
    dualNumber: 'value + derivative * epsilon, epsilon^2 = 0; seeded with derivative 1 at the probe point',
    centralFiniteDifference: '[f(theta + step) - f(theta - step)] / (2 * step)',
    floor: 'J(theta) = floor(theta) + 0.25*theta',
    reset: 'charge = theta; reset to constant 0 at charge >= 2; J(theta) = 10*charge + theta',
  },
  cases,
  summary: {
    floorCrossThreshold: {
      fixedBranchAD: byId.floor_cross_threshold.fixedBranchAD,
      centralFiniteDifference: byId.floor_cross_threshold.centralFiniteDifference,
      absoluteSeparation: byId.floor_cross_threshold.absoluteSeparation,
    },
    resetCrossThreshold: {
      fixedBranchAD: byId.reset_cross_threshold.fixedBranchAD,
      centralFiniteDifference: byId.reset_cross_threshold.centralFiniteDifference,
      absoluteSeparation: byId.reset_cross_threshold.absoluteSeparation,
    },
    nonThresholdControls: {
      floorAbsoluteSeparation: byId.floor_non_threshold_control.absoluteSeparation,
      resetAbsoluteSeparation: byId.reset_non_threshold_control.absoluteSeparation,
    },
  },
  interpretation: 'Fixed-branch AD matches central FD in both non-threshold controls, but misses the discrete floor/reset branch contribution when the central stencil crosses a threshold. This is an optimization-boundary demonstration only.',
};

const outputPath = fileURLToPath(new URL('../../../docs-local/disorder-bidirectional-calibration-20261205/differentiable-boundary-results.json', import.meta.url));
mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result.summary));
console.log(`wrote ${outputPath}`);
