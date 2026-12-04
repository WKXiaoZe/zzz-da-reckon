#!/usr/bin/env node
/**
 * 从真实战斗目录生成 calculator-config/1 + calculator-replay/1。
 *
 * 真正的公式/配装导出器在逆向仓；本入口只负责把它接到 WSL，并把 reader 的临时目录
 * 重定向到输出旁，避免生成 pack 时改写逆向仓。它不会运行计算器，也不会把计算树当执行轴。
 *
 * node scripts/export-replay-pack.mjs --battle '<战斗目录>' --save '<USD_666.bin>' --out '<输出目录>'
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve, relative, isAbsolute } from 'node:path'
import { pathToFileURL } from 'node:url'
import { measureCombatInteractions } from './lib/combat-interactions.mjs'
import { TRAINING_DUMMY_VALUES } from '../src/data/trainingDummy.ts'
import { ELEMENT_FIELD_PREFIX, STANDARD_ENEMY_DEBUFF_ELEMENTS } from '../src/utils/damageElements.ts'

export const DEFAULT_UPSTREAM = '/mnt/f/zzz_upgrade/_reverse_engineering'
export const USAGE = 'node scripts/export-replay-pack.mjs --battle <战斗目录> --save <USD_666.bin> --out <输出目录> [--upstream <逆向仓>]'

export function parseArgs(argv) {
  if (argv.includes('--help') || argv.includes('-h')) return { help: true }
  const options = { upstream: DEFAULT_UPSTREAM }
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i]
    const value = argv[i + 1]
    if (!['--battle', '--save', '--out', '--upstream'].includes(key) || !value || value.startsWith('--')) {
      throw new Error(USAGE)
    }
    options[key.slice(2)] = value
  }
  for (const key of ['battle', 'save', 'out']) if (!options[key]) throw new Error(USAGE)
  for (const key of Object.keys(options)) options[key] = resolve(options[key])
  if (!existsSync(options.battle) || !existsSync(options.save) || !existsSync(options.upstream)) {
    throw new Error('battle/save/upstream 路径必须存在')
  }
  for (const key of ['out']) {
    const rel = relative(options.upstream, options[key])
    if (rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))) {
      throw new Error('--out 不得位于逆向仓内；请输出到本仓 .zc/ 或显式交付目录')
    }
  }
  return options
}

// export.py 直接 import 了 regenerate； regenerate 运行时读 reader.REPO，所以在这里改模块全局即可。
export const PYTHON_BOOTSTRAP = String.raw`
import json
import sys
from pathlib import Path
sys.path.insert(0, str(Path(sys.argv[1]) / "tools" / "collection-checks"))
from calculator_replay import reader
reader.REPO = Path(sys.argv[5])
from calculator_replay.export import export_bundle
result = export_bundle(sys.argv[2], sys.argv[3], str(Path(sys.argv[4]) / "pack"))
print(json.dumps({"status": result["status"], "battle": result["battle"], "out": str(Path(sys.argv[4]).resolve()), "metrics": result["metrics"], "openGapCount": len(result["openGaps"])}, ensure_ascii=False))
`

function scalar(value) {
  return value && typeof value === 'object' && 'value' in value ? value.value : value
}

function numericScalar(value) {
  const raw = scalar(value)
  return raw === null || raw === undefined || (typeof raw === 'string' && raw.trim() === '') ? null : Number(raw)
}

function enemyMaxDaze(rawLog) {
  const table = rawLog?.enemyDaze
  if (Array.isArray(table?.columns) && Array.isArray(table?.rows)) {
    const index = table.columns.indexOf('max_daze')
    if (index < 0) return null
    const values = table.rows.map(row => numericScalar(Array.isArray(row) ? row[index] : undefined)).filter(Number.isFinite)
    return values.length > 0 ? Math.max(...values) : null
  }
  return numericScalar(table?.max_daze)
}

// @fact replay:训练木桩敌方base 口径: hp/defense/max_daze指纹命中时，EnemyConfig.stunVuln/stunValue取trainingDummy.ts外部表；上游modal有效易伤与首窗start只进observed，不作base | 据 实战B27/B31/B33/B34@2026-12-02 + 木桩表·复核@2026-12-04 | 验 src/scripts/__tests__/exportReplayPack.test.ts | 锚 scripts/export-replay-pack.mjs#normalizeTrainingDummyEnemyBase | 信 高
export function normalizeTrainingDummyEnemyBase(config, replay, rawLog) {
  const enemy = config?.EnemyConfig
  const replayEnemy = replay?.enemy
  const maxDaze = enemyMaxDaze(rawLog)
  const hp = numericScalar(enemy?.hp)
  const defense = numericScalar(enemy?.defense)
  if (!enemy || !replayEnemy
    || !Number.isFinite(hp) || !Number.isFinite(defense) || !Number.isFinite(maxDaze)
    || Math.abs(hp - TRAINING_DUMMY_VALUES.hp) > 128 // 日志整数与表面值有72的显示取整差
    || Math.abs(defense - TRAINING_DUMMY_VALUES.defense) > 1e-6
    || Math.abs(maxDaze - TRAINING_DUMMY_VALUES.stunValue) > 0.01) return false

  const observed = replayEnemy.observed ?? (replayEnemy.observed = {})
  const effective = numericScalar(enemy.stunVuln)
  const firstStart = numericScalar(enemy.stunValue)
  if (!observed.stunVulnEffective && Number.isFinite(effective)) {
    observed.stunVulnEffective = {
      value: effective,
      source: 'derived',
      formula: 'modal hits.multipliers.stun_multiplier; includes active character/team stun-vulnerability bonuses',
      note: '校准证据，不是 Boss 基础易伤；进入计算器前不得再叠加队伍 buff',
    }
  }
  if (!observed.stunTimerStartValue && Number.isFinite(firstStart)) {
    observed.stunTimerStartValue = {
      value: firstStart,
      source: 'observed',
      note: '上游首场 stunTimer start 时的 daze；不是 max_daze，不作失衡条上限',
    }
  }
  enemy.stunVuln = {
    value: TRAINING_DUMMY_VALUES.stunVuln,
    source: 'external',
    note: 'src/data/trainingDummy.ts#TRAINING_DUMMY_VALUES；hp/defense/max_daze 指纹命中',
  }
  enemy.stunValue = {
    value: TRAINING_DUMMY_VALUES.stunValue,
    source: 'external',
    note: 'src/data/trainingDummy.ts#TRAINING_DUMMY_VALUES；与 rawLog.enemyDaze.max_daze 一致',
  }
  return true
}

// @fact replay:逐发伤害抗性base 口径: 仅当 hits.res_multiplier 与 hits.res_ignore_pct 得到有效且唯一的 base=100+ignore-100*multiplier 时覆盖 modeled/external/default；无有效证据保留原值/null，多值保留原来源并记 ambiguous，禁止平均或把缺失 ignore 当0 | 据 B43/B27逐发证据 + 主代理brief@2026-12-04 | 验 src/scripts/__tests__/exportReplayPack.test.ts | 锚 scripts/export-replay-pack.mjs#normalizeObservedDamageResistanceBase | 信 高
export function normalizeObservedDamageResistanceBase(config, replay, rawLog) {
  const enemy = config.EnemyConfig ?? {}
  const damageResistances = enemy.damageResistances ?? {}
  const replayEnemy = replay.enemy ?? (replay.enemy = {})
  const observed = replayEnemy.observed ?? (replayEnemy.observed = {})
  const table = rawLog?.hits ?? {}
  const columns = table.columns ?? []
  const elementIndex = columns.indexOf('element')
  const multiplierIndex = columns.indexOf('res_multiplier')
  const ignoreIndex = columns.indexOf('res_ignore_pct')
  const canonical = new Map()
  for (const element of STANDARD_ENEMY_DEBUFF_ELEMENTS) {
    canonical.set(element, element)
    canonical.set(ELEMENT_FIELD_PREFIX[element].toLowerCase(), element)
  }
  const stats = new Map()
  const cell = (row, index) => {
    const raw = row[index]
    const values = table.values?.[columns[index]]
    return raw === null || raw === undefined || !values ? raw : values[raw]
  }
  if (elementIndex >= 0) {
    for (const row of table.rows ?? []) {
      const element = canonical.get(String(cell(row, elementIndex) ?? '').toLowerCase())
      if (!element) continue
      const entry = stats.get(element) ?? { hitCount: 0, validCount: 0, missingCount: 0, values: new Map() }
      entry.hitCount += 1
      const multiplier = numericScalar(cell(row, multiplierIndex))
      const ignore = numericScalar(cell(row, ignoreIndex))
      if (multiplierIndex >= 0 && ignoreIndex >= 0 && Number.isFinite(multiplier) && Number.isFinite(ignore)) {
        const rounded = Number((100 + ignore - 100 * multiplier).toFixed(6))
        const value = Object.is(rounded, -0) ? 0 : rounded
        entry.validCount += 1
        entry.values.set(value, (entry.values.get(value) ?? 0) + 1)
      } else entry.missingCount += 1
      stats.set(element, entry)
    }
  }
  const evidence = {}
  const summary = { identified: [], ambiguous: [], unavailable: [] }
  const formula = '100 + hits.res_ignore_pct - 100 * hits.res_multiplier (percentage points)'
  for (const [element, entry] of stats) {
    const values = [...entry.values.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => a.value - b.value)
    const base = { hitCount: entry.hitCount, validCount: entry.validCount, missingCount: entry.missingCount, values, formula }
    if (values.length === 1) {
      const value = values[0].value
      const provenancePath = 'enemy.damageResistances.' + element
      const provenance = replay.meta?.provenance
      if (provenance) {
        for (const [source, paths] of Object.entries(provenance)) {
          if (!Array.isArray(paths)) continue
          const next = paths.filter(path => path !== provenancePath)
          if (source === 'derived') next.push(provenancePath)
          provenance[source] = next
        }
        if (!Array.isArray(provenance.derived)) provenance.derived = [provenancePath]
      }
      if (Array.isArray(replay.openGaps)) {
        const modeledPrefix = 'modeled value at ' + provenancePath + ':'
        const configPath = 'EnemyConfig.damageResistances.' + element
        replay.openGaps = replay.openGaps.filter(row =>
          !(row?.kind === 'modeled' && String(row?.message ?? '').startsWith(modeledPrefix))
          && !(row?.code === 'ambiguous-damage-resistance-base' && row?.path === configPath)
        )
      }
      damageResistances[element] = {
        value,
        source: 'derived',
        formula,
        affectedRows: entry.validCount,
        note: '唯一逐发 base；优先于上游 modeled/external/default，res_multiplier 中的抗性穿透不另作 base',
      }
      evidence[element] = { ...base, status: 'identified', value, source: 'derived' }
      summary.identified.push(element)
    } else if (values.length > 1) {
      evidence[element] = {
        ...base,
        status: 'ambiguous',
        value: null,
        source: 'observed',
        note: '逐发 base 多值；不平均、不用众数冒充实测 base，config 保留原 value/source',
      }
      summary.ambiguous.push(element)
      replay.openGaps = replay.openGaps ?? []
      replay.openGaps = replay.openGaps.filter(row => row?.code !== 'ambiguous-damage-resistance-base' || row?.path !== 'EnemyConfig.damageResistances.' + element)
      replay.openGaps.push({
        code: 'ambiguous-damage-resistance-base',
        path: 'EnemyConfig.damageResistances.' + element,
        message: '逐发伤害抗性 base 多值，保留原配置来源；需要分阶段或额外敌人状态证据，禁止静默平均',
        affectedRows: entry.validCount,
        values,
      })
    } else {
      evidence[element] = {
        ...base,
        status: 'unavailable',
        value: null,
        source: 'unknown',
        note: '缺少有限 res_multiplier/res_ignore_pct；config 保留原 value/source，unknown 不得当0',
      }
      summary.unavailable.push(element)
    }
  }
  enemy.damageResistances = damageResistances
  if (Object.keys(evidence).length > 0) observed.damageResistanceBase = evidence
  return summary
}

/** 上游写出 pack 后唯一后处理点：测量进 replay 证据，只有已支持的输入进 config。 */
export function attachCombatInteractions(options) {
  const packDir = resolve(options.out, 'pack')
  const configPath = resolve(packDir, 'calculator-config.json')
  const replayPath = resolve(packDir, 'calculator-replay.json')
  const logPath = resolve(options.battle, 'combat-log.json')
  const config = JSON.parse(readFileSync(configPath, 'utf8'))
  const replay = JSON.parse(readFileSync(replayPath, 'utf8'))
  const rawLog = JSON.parse(readFileSync(logPath, 'utf8'))
  const builds = replay.team?.builds ?? config.CharacterConfig ?? []
  const fallbackAgentByMember = rawLog.build ? {} : Object.fromEntries(
    (Array.isArray(rawLog.teamOrder) ? rawLog.teamOrder : [])
      .map(row => [row.member, builds.find(build => build.slot === row.order)?.agentId])
      .filter(([, agentId]) => agentId),
  )
  const interactions = measureCombatInteractions(rawLog, { agentByMember: fallbackAgentByMember })
  replay.interactions = interactions
  config.interactionInputs = interactions.interactionInputs
  config.comboAlignOverrides = interactions.comboAlignOverrides
  normalizeTrainingDummyEnemyBase(config, replay, rawLog)
  const resistance = normalizeObservedDamageResistanceBase(config, replay, rawLog)
  writeFileSync(replayPath, JSON.stringify(replay, null, 2) + '\n')
  writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n')
  return { ...interactions, resistance }
}

export function run(options, spawn = spawnSync) {
  const scratch = options.out + '.reader-scratch'
  const result = spawn('python3', ['-B', '-c', PYTHON_BOOTSTRAP, options.upstream, options.battle, options.save, options.out, scratch], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`replay 导出失败（exit ${result.status}）`)
  const attached = attachCombatInteractions(options)
  const output = JSON.parse(result.stdout)
  output.openGapCount = JSON.parse(readFileSync(resolve(options.out, 'pack', 'calculator-replay.json'), 'utf8')).openGaps?.length ?? 0
  output.resistance = attached.resistance
  return JSON.stringify(output, null, 2)
}

function main() {
  try {
    const options = parseArgs(process.argv.slice(2))
    if (options.help) { console.log(USAGE); return }
    console.log(run(options))
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main()
