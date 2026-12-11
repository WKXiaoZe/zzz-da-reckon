import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { it, expect } from 'vitest'

it('按 owner反查区分无、唯一和歧义；推荐不是归属裁决', () => {
  const root = mkdtempSync(join(tmpdir(), 'resolve-signature-'))
    try {
    mkdirSync(join(root, 'scripts'))
    mkdirSync(join(root, 'public/static'), { recursive: true })
    const cli = join(root, 'scripts/resolve.mjs')
    copyFileSync('scripts/resolve.mjs', cli)
    const put = (name: string, data: unknown) => writeFileSync(join(root, 'public/static', name + '.json'), JSON.stringify(data))
    put('teammate-buffs', {})
    put('boss-presets', {})
    const name = (id: string) => ({ id, name: { zhCN: id } })
    put('catalog', { agents: ['none', 'one', 'two'].map(name), wEngines: [['A', 'one'], ['B', 'two'], ['C', 'two']].map(([id, ownerAgentId]) => ({ ...name(id), ownerAgentId })) })
    put('build-recommendations', { characters: { two: { wengine: { name_zh: 'C', catalog_wengine_id: 'C' } } } })
    const run = (kind: string, id: string) => spawnSync(process.execPath, [cli, kind, id], { encoding: 'utf8' })
    const missing = run('sig', 'none'), unique = run('sig', 'one'), duplicate = run('sig', 'two'), summary = run('agent', 'two')
    expect([missing.status, unique.status, duplicate.status, summary.status]).toEqual([1, 0, 1, 0])
    expect(missing.stderr).toContain('无专武归属')
    expect(unique.stdout).toContain('音擎 A(A)')
    for (const output of [duplicate.stderr, summary.stdout]) expect(output).toContain('归属歧义：B(B)、C(C)')
    expect(summary.stdout).toContain('配装推荐音擎: C(C)')
    for (const id of ['B', 'C']) expect(run('engine', id).status).toBe(0)
  } finally { rmSync(root, { recursive: true, force: true }) }
})
