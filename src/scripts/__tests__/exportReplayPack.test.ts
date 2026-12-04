import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { afterEach, describe, expect, it } from 'vitest'
import { normalizeObservedDamageResistanceBase, normalizeTrainingDummyEnemyBase, parseArgs, run, USAGE } from '../../../scripts/export-replay-pack.mjs'

const temporary: string[] = []
afterEach(() => {
  for (const dir of temporary.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('export-replay-pack 便携入口', () => {
  it('解析带空格的绝对路径，并拒绝把输出写回逆向仓', () => {
    const root = mkdtempSync(join(tmpdir(), 'replay-pack-args-'))
    temporary.push(root)
    const battle = join(root, 'Battle 43')
    const save = join(root, 'USD 666.bin')
    const upstream = join(root, 'upstream')
    mkdirSync(battle)
    mkdirSync(upstream)
    writeFileSync(save, 'fixture')
    const options = parseArgs(['--battle', battle, '--save', save, '--out', join(root, 'out pack'), '--upstream', upstream])
    if (!('out' in options)) throw new Error('本用例不含 --help')
    expect(options.out).toBe(resolve(root, 'out pack'))
    expect(() => parseArgs(['--battle', battle, '--save', save, '--out', join(upstream, 'pack'), '--upstream', upstream])).toThrow('不得位于逆向仓')
    expect(() => parseArgs(['--battle', battle])).toThrow(USAGE)
  })

  it('用最小假上游跑通 CLI 形状，且重定向 reader 临时根', () => {
    const root = mkdtempSync(join(tmpdir(), 'replay-pack-e2e-'))
    temporary.push(root)
    const upstream = join(root, 'upstream')
    const pkg = join(upstream, 'tools', 'collection-checks', 'calculator_replay')
    mkdirSync(pkg, { recursive: true })
    writeFileSync(join(pkg, '__init__.py'), '')
    writeFileSync(join(pkg, 'reader.py'), 'from pathlib import Path\nREPO = Path("/must-not-write")\n')
    writeFileSync(join(pkg, 'export.py'), `
import json
from pathlib import Path
from . import reader
def export_bundle(battle, save, out):
    assert reader.REPO.name == "out.reader-scratch"
    Path(out).mkdir(parents=True)
    team = [{"slot": 0, "agentId": "1431"}, {"slot": 1, "agentId": "1481"}]
    enemy = {"hp": 3347324928, "defense": 952.8, "stunValue": 11230.87, "stunVuln": 1.8, "damageResistances": {"physical": {"value": -35, "source": "modeled"}}}
    Path(out, "calculator-config.json").write_text(json.dumps({"format": "calculator-config/1", "CharacterConfig": team, "EnemyConfig": enemy}))
    Path(out, "calculator-replay.json").write_text(json.dumps({"format": "calculator-replay/1", "team": {"builds": team}, "enemy": {**enemy, "observed": {}}}))
    return {"status": "ok", "battle": "portable fixture", "metrics": {"hitCount": 0}, "openGaps": []}
`)
    const battle = join(root, 'Battle 43')
    const save = join(root, 'USD_666.bin')
    mkdirSync(battle)
    writeFileSync(join(battle, 'combat-log.json'), JSON.stringify({
      durationSeconds: 12,
      enemyDaze: { max_daze: 17582.7 },
      hits: { columns: ['element', 'res_multiplier', 'res_ignore_pct'], rows: [['Physical', 1.35, 35]] },
      startingStats: [{ member: 'Ye Shunguang' }, { member: 'Dialyn' }],
      teamOrder: [{ order: 0, member: 'Ye Shunguang' }, { order: 1, member: 'Dialyn' }],
      switchIns: { columns: ['time_s', 'member', 'switch_type'], rows: [[0, 'Ye Shunguang', -1], [1, 'Dialyn', -1], [2.533, 'Ye Shunguang', 20]] },
      casts: { columns: ['time_s', 'end_s', 'member', 'skill_id', 'category'], rows: [[0, 2.533, 'Ye Shunguang', 1431019, 'EX Special Attack']] },
    }))
    writeFileSync(save, 'fixture')
    const out = join(root, 'out')
    const stdout = run({ battle, save, out, upstream })
    expect(JSON.parse(stdout)).toMatchObject({ status: 'ok', battle: 'portable fixture', openGapCount: 0, resistance: { identified: ['physical'], ambiguous: [], unavailable: [] } })
    const config = JSON.parse(readFileSync(join(out, 'pack', 'calculator-config.json'), 'utf8'))
    const replay = JSON.parse(readFileSync(join(out, 'pack', 'calculator-replay.json'), 'utf8'))
    expect(config.format).toBe('calculator-config/1')
    expect(config.EnemyConfig.damageResistances.physical).toMatchObject({ value: 0, source: 'derived', affectedRows: 1 })
    expect(replay.format).toBe('calculator-replay/1')
    expect(config.interactionInputs).toHaveLength(2)
    expect(config.comboAlignOverrides[0]).toMatchObject({ agentId: '1431', moveId: '1431019', slot: 0, source: 'derived' })
    expect(config.comboAlignOverrides[0].ratio).toBeCloseTo(1.533 / 2.533, 9)
    expect(config.EnemyConfig.stunVuln).toMatchObject({ value: 1.5, source: 'external' })
    expect(config.EnemyConfig.stunValue).toMatchObject({ value: 17582.7, source: 'external' })
    expect(replay.enemy.observed.stunVulnEffective).toMatchObject({ value: 1.8, source: 'derived' })
    expect(replay.enemy.observed.stunTimerStartValue).toMatchObject({ value: 11230.87, source: 'observed' })
    expect(replay.interactions.teamOrder.map((row: { agentId: string }) => row.agentId)).toEqual(['1431', '1481'])
  })

  it('非木桩指纹不改写，木桩重复后处理保留最初 observed', () => {
    const foreign = { EnemyConfig: { hp: 100, defense: 1, stunValue: 2, stunVuln: 1.8 } }
    const foreignReplay = { enemy: { observed: {} } }
    expect(normalizeTrainingDummyEnemyBase(foreign, foreignReplay, { enemyDaze: { max_daze: 2 } })).toBe(false)
    expect(foreign).toEqual({ EnemyConfig: { hp: 100, defense: 1, stunValue: 2, stunVuln: 1.8 } })

    const config = { EnemyConfig: { hp: 3347324928, defense: 952.8, stunValue: 11230.87, stunVuln: 1.8 } }
    const replay = { enemy: { observed: {} as Record<string, { value: number }> } }
    const rawLog = { enemyDaze: { max_daze: 17582.7 } }
    expect(normalizeTrainingDummyEnemyBase(config, replay, rawLog)).toBe(true)
    expect(normalizeTrainingDummyEnemyBase(config, replay, rawLog)).toBe(true)
    expect(replay.enemy.observed.stunVulnEffective.value).toBe(1.8)
    expect(replay.enemy.observed.stunTimerStartValue.value).toBe(11230.87)
  })

  it('真实 enemyDaze columns/rows 表也按全表 max_daze 命中木桩', () => {
    const config = { EnemyConfig: { hp: 3347324928, defense: 952.8, stunValue: 15504.81, stunVuln: 2.3 } }
    const replay = { enemy: { observed: {} as Record<string, { value: number }> } }
    const rawLog = { enemyDaze: {
      columns: ['from_s', 'to_s', 'max_daze'],
      rows: [[1.992, 35.725, 17582.7], [38.73, 52.675, 17000]],
    } }
    expect(normalizeTrainingDummyEnemyBase(config, replay, rawLog)).toBe(true)
    expect(config.EnemyConfig.stunVuln).toMatchObject({ value: 1.5, source: 'external' })
    expect(config.EnemyConfig.stunValue).toMatchObject({ value: 17582.7, source: 'external' })
    expect(replay.enemy.observed.stunVulnEffective.value).toBe(2.3)
    expect(replay.enemy.observed.stunTimerStartValue.value).toBe(15504.81)
  })

  it('未知观测不伪造成0，NaN指纹不得命中木桩', () => {
    const replay = { enemy: { observed: {} } }
    const config = { EnemyConfig: { hp: 3347324928, defense: 952.8, stunValue: null, stunVuln: { value: null } } }
    expect(normalizeTrainingDummyEnemyBase(config, replay, { enemyDaze: { max_daze: 17582.7 } })).toBe(true)
    expect(replay.enemy.observed).toEqual({})
    expect(config.EnemyConfig.stunVuln).toMatchObject({ value: 1.5, source: 'external' })
    expect(config.EnemyConfig.stunValue).toMatchObject({ value: 17582.7, source: 'external' })

    const invalid = { EnemyConfig: { hp: 'not-a-number', defense: 952.8, stunValue: 11230.87, stunVuln: 1.8 } }
    expect(normalizeTrainingDummyEnemyBase(invalid, { enemy: { observed: {} } }, { enemyDaze: { max_daze: 17582.7 } })).toBe(false)
    expect(invalid.EnemyConfig.stunVuln).toBe(1.8)
  })

  it('逐发抗性仅提升唯一 base：unknown 不当0，多值不平均且保留原来源', () => {
    const config = {
      EnemyConfig: {
        damageResistances: {
          physical: { value: -35, source: 'modeled', assumption: 'modal default' },
          fire: { value: -20, source: 'external', note: 'public table' },
          ice: { value: null, source: 'unknown' },
          ether: { value: -10, source: 'external', note: 'fallback must survive ambiguity' },
        },
      },
    }
    const replay = { enemy: { observed: {} }, openGaps: [] as Array<Record<string, unknown>> }
    const rawLog = { hits: {
      columns: ['element', 'res_multiplier', 'res_ignore_pct'],
      values: { element: ['Physical', 'Ice', 'Ether'] },
      rows: [
        [0, 1.35, 35],
        [0, 1.35, 35],
        [1, 1.35, null],
        [2, 1.10, 0],
        [2, 1.35, 0],
      ],
    } }
    normalizeObservedDamageResistanceBase(config, replay, rawLog)
    expect(config.EnemyConfig.damageResistances.physical).toMatchObject({
      value: 0, source: 'derived', affectedRows: 2,
    })
    expect(config.EnemyConfig.damageResistances.fire).toEqual({ value: -20, source: 'external', note: 'public table' })
    expect(config.EnemyConfig.damageResistances.ice).toEqual({ value: null, source: 'unknown' })
    expect(config.EnemyConfig.damageResistances.ether).toEqual({ value: -10, source: 'external', note: 'fallback must survive ambiguity' })
    expect(config.EnemyConfig.damageResistances.ether.value).not.toBe(-22.5)
    expect(replay.enemy.observed).toMatchObject({
      damageResistanceBase: {
        physical: { status: 'identified', value: 0, hitCount: 2 },
        ice: { status: 'unavailable', value: null, hitCount: 1 },
        ether: { status: 'ambiguous', value: null, hitCount: 2 },
      },
    })
    expect(replay.openGaps).toHaveLength(1)
    expect(replay.openGaps[0]).toMatchObject({ path: 'EnemyConfig.damageResistances.ether', affectedRows: 2 })
  })

  it('唯一 base 覆盖 external 并同步 provenance；多值与重复调用保持幂等', () => {
    const config = { EnemyConfig: { damageResistances: {
      physical: { value: -20, source: 'external', note: 'public fallback' },
      ether: { value: -35, source: 'modeled', assumption: 'modal fallback' },
    } } }
    const replay = {
      meta: { provenance: {
        modeled: ['enemy.damageResistances.physical', 'enemy.damageResistances.ether'],
        derived: ['enemy.defense'],
      } },
      enemy: { observed: {} },
      openGaps: [
        { kind: 'modeled', message: 'modeled value at enemy.damageResistances.physical: stale modal estimate' },
        { kind: 'modeled', message: 'modeled value at enemy.damageResistances.ether: keep ambiguous fallback' },
        { kind: 'capture-missing', message: 'unrelated gap' },
      ] as Array<Record<string, unknown>>,
    }
    const rawLog = { hits: {
      columns: ['element', 'res_multiplier', 'res_ignore_pct'],
      rows: [
        ['Physical', 1.35, 35], ['Physical', 1.35, 35],
        ['Ether', 1.35, 0], ['Ether', 1.20, 5],
      ],
    } }
    normalizeObservedDamageResistanceBase(config, replay, rawLog)
    const first = JSON.stringify({ config, replay })
    normalizeObservedDamageResistanceBase(config, replay, rawLog)
    expect(JSON.stringify({ config, replay })).toBe(first)
    expect(config.EnemyConfig.damageResistances.physical).toMatchObject({ value: 0, source: 'derived' })
    expect(config.EnemyConfig.damageResistances.ether).toEqual({ value: -35, source: 'modeled', assumption: 'modal fallback' })
    expect(replay.meta.provenance.modeled).toEqual(['enemy.damageResistances.ether'])
    expect(replay.meta.provenance.derived).toEqual(['enemy.defense', 'enemy.damageResistances.physical'])
    expect(replay.openGaps.filter(row => String(row.message).includes('enemy.damageResistances.physical'))).toEqual([])
    expect(replay.openGaps.filter(row => String(row.message).includes('enemy.damageResistances.ether') && row.kind === 'modeled')).toHaveLength(1)
    expect(replay.openGaps.filter(row => row.code === 'ambiguous-damage-resistance-base')).toHaveLength(1)
  })

  it('--help 是可执行的一条命令说明', () => {
    const result = spawnSync(process.execPath, ['scripts/export-replay-pack.mjs', '--help'], { cwd: resolve('.'), encoding: 'utf8' })
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('--battle <战斗目录>')
  })
})
