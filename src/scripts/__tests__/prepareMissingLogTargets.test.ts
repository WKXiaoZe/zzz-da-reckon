import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { setupHarness } from '@/test/harness'
import { useResourceCalc } from '@/composables/useResourceCalc'
import {
  ROLE_IDS, ROLE_MOVE_CANDIDATES, createManifest, renderMarkdown, roleRequests, validateManifest,
  type MissingLogEngineOutput, type MissingLogRoleRequest,
} from '../../../scripts/lib/prepare-missing-log-targets.mjs'

const ENGINE = process.env.MISSING_LOG_TARGETS_ENGINE === 'run'
const REQUEST = process.env.MISSING_LOG_TARGETS_REQUEST ?? ''
const EXPECTED_IDS = '1011,1021,1031,1041,1051,1061,1071,1081,1091,1101,1111,1121,1131,1151,1161,1181,1201,1241,1271,1281,1291,1301,1321,1351,1381,1421,1441,1461,1531'.split(',')

function directRow(rows: any[], slot: number, moveId: string) {
  const prefix = 'direct-' + slot + '-' + moveId
  const matches = rows.filter(row => {
    const id = String(row.id)
    return String(row.type) === '直伤' && String(row.agentId) !== '' && id.startsWith(prefix)
      && /^(?:-\d+)?(?:-table)?$/.test(id.slice(prefix.length))
  })
  return { row: matches.length === 1 ? matches[0] : null, count: matches.length }
}

const jsonClone = (value: any) => JSON.parse(JSON.stringify(value))

function standardTeam(team: any[]) {
  return team.map(row => ({
    slot: row.slot, agentId: String(row.agentId ?? ''), cinemaLevel: row.cinemaLevel,
    potentialLevel: row.potentialLevel, wEngineId: row.wEngineId, wEngineModLevel: row.wEngineModLevel,
    driveDisc: jsonClone(row.driveDisc), basicAttackTimeWeight: row.basicAttackTimeWeight,
    chainCountPerStun: row.chainCountPerStun,
  }))
}

async function engineProbe(roles: MissingLogRoleRequest[]): Promise<MissingLogEngineOutput> {
  const results: any[] = []
  const fixtures: any[] = []
  for (const request of roles) {
    try {
      const { config } = await setupHarness([{ agentId: request.agentId, cinemaLevel: 0 }], {
        fixtures: 'baseline', recommendedBuild: true, productionBasicWeights: true,
      })
      config.setMechanicSetting('stunVuln.noAxisVulnShare', 0)
      const calc = useResourceCalc() as any
      const context = calc.damagePoolContext.value
      const rows = calc.damagePoolRows.value as any[]
      fixtures.push({
        agentId: request.agentId, status: 'assumed/standard', observed: false,
        enemy: { fixture: 'BASELINE_ENEMY', value: jsonClone(config.enemy), status: 'assumed/standard', observed: false },
        globalBuffs: { value: jsonClone(config.globalBuffs), status: 'assumed/standard', observed: false },
        team: { value: standardTeam(config.team), status: 'assumed/standard', observed: false },
        panel: { fixture: 'recommendedBuild+productionBasicWeights', status: 'assumed/standard', observed: false },
        skillLevels: { fixture: 'catalog-default-Lv12', level: 12, status: 'assumed/standard', observed: false },
        timeWindow: {
          battleTime: config.enemy.battleTime, axis: context.isAxis ? 'axis' : 'non-axis', noAxisVulnShare: 0,
          crit: 'engine-panel-expected', status: 'assumed/standard', observed: false,
        },
      })
      for (const moveId of request.moveIds) {
        if (context.isAxis) {
          results.push({ agentId: request.agentId, moveId, status: 'blocked', gap: 'axis-row-requires-explicit-single-state-window' })
          continue
        }
        const found = directRow(rows, 0, moveId)
        if (!found.row) {
          results.push({ agentId: request.agentId, moveId, status: 'blocked', gap: 'engine-direct-row-count=' + found.count })
          continue
        }
        const row = found.row
        if (Math.abs(Number(row.stunAppliedMult ?? 1) - Number(row.stunAlwaysMult ?? 1)) > 1e-9) {
          results.push({ agentId: request.agentId, moveId, status: 'blocked', gap: 'non-stun-state-not-established', engineRowId: String(row.id) })
          continue
        }
        if (!Number.isFinite(Number(row.perDamage)) || Number(row.perDamage) <= 0) {
          results.push({ agentId: request.agentId, moveId, status: 'blocked', gap: 'engine-perDamage-not-positive-finite', engineRowId: String(row.id) })
          continue
        }
        results.push({
          agentId: request.agentId, moveId, status: 'ok', expectedDamage: Number(row.perDamage),
          engineRowId: String(row.id), engineRowName: String(row.name ?? ''), engineFormula: String(row.formula ?? ''),
        })
      }
    } catch (error) {
      const gap = 'engine-probe:' + (error instanceof Error ? error.message : String(error))
      for (const moveId of request.moveIds) results.push({ agentId: request.agentId, moveId, status: 'blocked', gap })
    }
  }
  return {
    enginePath: 'setupHarness/store→useResourceCalc→damagePoolRows（公开引擎管线）',
    fixtures, results,
  }
}

function fakeEngine(): MissingLogEngineOutput {
  const results: MissingLogEngineOutput['results'] = roleRequests().flatMap(role => role.moveIds.map(moveId => ({
    agentId: role.agentId, moveId, status: 'blocked' as const, gap: 'engine-direct-row-count=0',
  })))
  results[0] = {
    agentId: '1011', moveId: '1011001', status: 'ok', expectedDamage: 12345.67,
    engineRowId: 'direct-0-1011001', engineRowName: '引擎样例', engineFormula: 'engine-breakdown',
  }
  return { enginePath: 'fake-merge-only', fixtures: [], results }
}

describe('prepareMissingLogTargets 便携机器判据', () => {
  it('名单恰29且顺序固定，每人1-3个可审直伤候选', () => {
    expect(ROLE_IDS).toEqual(EXPECTED_IDS)
    expect(new Set(ROLE_IDS).size).toBe(29)
    for (const id of ROLE_IDS) {
      expect(ROLE_MOVE_CANDIDATES[id].length).toBeGreaterThanOrEqual(1)
      expect(ROLE_MOVE_CANDIDATES[id].length).toBeLessThanOrEqual(3)
      for (const moveId of ROLE_MOVE_CANDIDATES[id]) expect(moveId.startsWith(id)).toBe(true)
    }
  })

  it('actual=null，standard不是observed，且无可用直伤时保留blocked', () => {
    const manifest = createManifest(fakeEngine(), '2026-12-04T00:00:00.000Z')
    expect(validateManifest(manifest)).toEqual([])
    expect(manifest.roles.map(row => row.agentId)).toEqual(EXPECTED_IDS)
    expect(manifest.summary).toEqual({ roles: 29, engineSucceeded: 1, blocked: 28, expectedTargets: 1 })
    expect(manifest.roles[0].expectedTargets[0]).toMatchObject({ expectedDamage: 12345.67, actual: null, reconcileStatus: 'missing-real-log' })
    expect(manifest.roles[1].status).toBe('blocked')
    expect(manifest.roles[1].expectedTargets).toEqual([])
    expect(manifest.roles[1].blockedReason).toContain('engine-direct-row-count=0')
    for (const role of manifest.roles) {
      expect(role.actual).toBeNull()
      expect(role.observed).toBe(false)
      expect(role.evidenceStatus).toBe('assumed/standard')
      for (const target of role.expectedTargets) expect(target.actual).toBeNull()
    }
    expect(renderMarkdown(manifest)).toContain('不是实测闭合')
    expect(renderMarkdown(manifest)).toContain('assumed/standard')
  })

  it('缺口分层随合成ready/blocked结果动态更新，不残留旧27或1071/1121', () => {
    const results: MissingLogEngineOutput['results'] = roleRequests().flatMap(role => role.moveIds.map(moveId => ({
      agentId: role.agentId, moveId, status: 'ok' as const, expectedDamage: 100,
      engineRowId: 'direct-0-' + moveId, engineRowName: '合成直伤', engineFormula: 'engine-breakdown',
    })))
    const allReady = createManifest({ enginePath: 'synthetic', fixtures: [], results }, '2026-12-04T00:00:00.000Z')
    const readyLayer = renderMarkdown(allReady).split('\n').find(line => line.startsWith('- 缺口分层：'))
    expect(allReady.summary.engineSucceeded).toBe(29)
    expect(readyLayer).toContain('29 名 ready')
    expect(readyLayer).toContain('当前没有角色级 direct-row blocked')
    expect(readyLayer).not.toContain('27 名 ready')
    expect(readyLayer).not.toContain('1071/1121')

    for (const row of results) if (row.agentId === '1021') {
      row.status = 'blocked'
      row.gap = 'engine-direct-row-count=0'
    }
    const oneBlocked = createManifest({ enginePath: 'synthetic', fixtures: [], results }, '2026-12-04T00:00:00.000Z')
    const blockedLayer = renderMarkdown(oneBlocked).split('\n').find(line => line.startsWith('- 缺口分层：'))
    expect(oneBlocked.summary.engineSucceeded).toBe(28)
    expect(oneBlocked.summary.blocked).toBe(1)
    expect(blockedLayer).toContain('28 名 ready')
    expect(blockedLayer).toContain('1021 则是')
    expect(blockedLayer).not.toContain('27 名 ready')
    expect(blockedLayer).not.toContain('1071/1121')
  })

  it('拒绝把standard晋升为observed或填入actual', () => {
    const manifest = createManifest(fakeEngine(), '2026-12-04T00:00:00.000Z')
    const observed = structuredClone(manifest) as any
    observed.assumptionProfiles['standard-prefab-v1'].enemy.observed = true
    expect(validateManifest(observed).join('\n')).toContain('standard 不得为 observed')
    const actual = structuredClone(manifest) as any
    actual.roles[0].actual = 12345.67
    expect(validateManifest(actual).join('\n')).toContain('actual/reconcileStatus')
    const aligned = structuredClone(manifest) as any
    aligned.scope.excludedFromAlignedStatistics = false
    expect(validateManifest(aligned)).toContain('必须排除正式19/aligned统计')
  })

  it.runIf(!ENGINE)('至少一个真实公开引擎样例可调用并生成perDamage', async () => {
    const output = await engineProbe([{ agentId: '1011', moveIds: ['1011011'] }])
    expect(output.results).toHaveLength(1)
    expect(output.results[0], JSON.stringify(output.results[0])).toMatchObject({ agentId: '1011', moveId: '1011011', status: 'ok' })
    expect(output.results[0].expectedDamage).toBeGreaterThan(0)
    expect(output.results[0].engineRowId).toContain('direct-0-1011011')
    expect(output.fixtures?.[0]).toMatchObject({ status: 'assumed/standard', observed: false })
  }, 120000)
})

describe('prepareMissingLogTargets 批量公开引擎桥', () => {
  it.runIf(ENGINE)('29人仅经公开管线逐招生成或blocked', async () => {
    const request = JSON.parse(readFileSync(REQUEST, 'utf8'))
    const output = await engineProbe(request.roles)
    console.log('---MISSING-LOG-TARGETS-JSON---')
    console.log(JSON.stringify(output))
    console.log('---MISSING-LOG-TARGETS-END---')
    expect(output.results).toHaveLength(request.roles.reduce((sum: number, role: MissingLogRoleRequest) => sum + role.moveIds.length, 0))
    expect(output.fixtures).toHaveLength(request.roles.length)
  }, 600000)
})
