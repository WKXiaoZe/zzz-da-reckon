#!/usr/bin/env node
/** 只读审计：身份绑定后的每个填充值必须等于本仓木桩 preset；非空原值不得被覆盖。 */
import fs from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { fileURLToPath } from 'node:url'
import { closeTsModules, loadTsModule } from './lib/ts-modules.mjs'

const USAGE = 'node scripts/audit-replay-enemy-preset.mjs --root <.../replay-upstream-351>'
const args = process.argv.slice(2)
const rootIndex = args.indexOf('--root')
if (args.includes('--help') || args.includes('-h')) {
  console.log(USAGE)
  process.exit(0)
}
if (rootIndex < 0 || !args[rootIndex + 1]) throw new Error(USAGE)
const root = path.resolve(args[rootIndex + 1])
const repo = fileURLToPath(new URL('..', import.meta.url))

function at(object, dotted) {
  return dotted.split('.').reduce((value, key) => value?.[key], object)
}
function raw(value) {
  return value && typeof value === 'object' && !Array.isArray(value) && 'value' in value ? value.value : value
}

try {
  const adapter = await loadTsModule(repo, '/src/composables/runReplayAdapter.ts')
  const { TRAINING_DUMMY_BOSS, TRAINING_DUMMY_VALUES } = await loadTsModule(repo, '/src/data/trainingDummy.ts')
  const phase = TRAINING_DUMMY_BOSS.phases[0]
  if (!phase) throw new Error('训练木桩 preset 缺 phase')
  const defaults = TRAINING_DUMMY_BOSS.defaults
  const expected = {
    'enemy.hp': TRAINING_DUMMY_VALUES.hp,
    'enemy.stunValue': phase.stunValue,
    'enemy.stunTime': TRAINING_DUMMY_BOSS.monster.stunTime,
    'enemy.stunVuln': TRAINING_DUMMY_BOSS.monster.stunVuln,
    'enemy.defense': phase.defenseExact ?? phase.defense,
    'enemy.level': phase.level,
    'enemy.anomalyCoeff': TRAINING_DUMMY_VALUES.anomalyCoeff,
    'enemy.bossAnomalyCoeff': phase.bossAnomalyCoeff,
    'enemy.bossStunGift': defaults.stunGiftRatio === undefined ? undefined : Math.round(defaults.stunGiftRatio * phase.stunValue),
    'enemy.shieldCount': defaults.shieldCount,
    'enemy.energyShield': defaults.energyShield,
    'enemy.invincibleTime': defaults.invincibleTime,
    'enemy.battleTime': defaults.battleTime,
    // 这是计算器自由收敛选项，不计入 preset 真值断言数。
    'enemy.stunCountLock': -1,
    'enemy.bodySize': TRAINING_DUMMY_BOSS.bodySize,
    'enemy.weakness': phase.weakness,
  }
  for (const table of ['damageResistances', 'stunResistances', 'anomalyResistances']) {
    for (const [element, value] of Object.entries(phase[table])) expected['enemy.' + table + '.' + element] = value
  }
  const runs = fs.readdirSync(root)
    .filter(name => fs.existsSync(path.join(root, name, 'pack/calculator-config.json')))
    .sort()
  if (runs.length === 0) throw new Error('没有找到 run/pack/calculator-config.json：' + root)
  const mismatches = []
  const preservedMismatches = []
  const filledPathCounts = {}
  let valueAssertions = 0
  let presetValueAssertions = 0
  let preservedAssertions = 0
  let originalMutations = 0
  let complete = 0
  for (const run of runs) {
    const dir = path.join(root, run, 'pack')
    const config = JSON.parse(fs.readFileSync(path.join(dir, 'calculator-config.json'), 'utf8'))
    const replay = JSON.parse(fs.readFileSync(path.join(dir, 'calculator-replay.json'), 'utf8'))
    const before = structuredClone(config)
    const bound = adapter.bindRunReplayEnemyPreset(config, replay)
    if (!isDeepStrictEqual(config, before)) originalMutations++
    if (bound.binding.status !== 'bound') {
      mismatches.push({ run, path: 'binding.status', actual: bound.binding.status, expected: 'bound' })
      continue
    }
    if (new Set(bound.binding.filledPaths).size !== bound.binding.filledPaths.length) {
      mismatches.push({ run, path: 'filledPaths', actual: 'duplicate', expected: 'unique' })
    }
    const result = adapter.adaptRunReplay(bound.config, replay)
    adapter.assertRunReplayCalculatorReady(result)
    complete++
    for (const filled of bound.binding.filledPaths) {
      filledPathCounts[filled] = (filledPathCounts[filled] ?? 0) + 1
      valueAssertions++
      if (filled !== 'enemy.stunCountLock') presetValueAssertions++
      const actual = at({ enemy: result.enemy }, filled)
      if (!(filled in expected) || !isDeepStrictEqual(actual, expected[filled])) {
        mismatches.push({ run, path: filled, actual, expected: expected[filled] })
      }
    }
    const candidates = [...new Set([...Object.keys(expected), 'enemy.initialHp', 'enemy.finalHp', 'enemy.stunTime'])]
    for (const candidate of candidates) {
      if (bound.binding.filledPaths.includes(candidate)) continue
      const original = raw(at({ enemy: config.EnemyConfig }, candidate))
      if (original === null || original === undefined) continue
      preservedAssertions++
      const actual = at({ enemy: result.enemy }, candidate)
      if (!isDeepStrictEqual(actual, original)) {
        preservedMismatches.push({ run, path: candidate, actual, expected: original })
      }
    }
  }
  const failures = mismatches.length + preservedMismatches.length + originalMutations
  console.log(JSON.stringify({
    format: 'replay-enemy-preset-audit/1',
    root,
    packCount: runs.length,
    complete,
    valueAssertions,
    presetValueAssertions,
    calculatorPolicyAssertions: valueAssertions - presetValueAssertions,
    preservedAssertions,
    originalMutations,
    mismatches: mismatches.length,
    preservedMismatches: preservedMismatches.length,
    failureSamples: [...mismatches, ...preservedMismatches].slice(0, 20),
    filledPathCounts,
  }, null, 2))
  if (failures || complete !== runs.length) process.exitCode = 1
} finally {
  await closeTsModules()
}
