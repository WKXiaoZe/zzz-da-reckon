import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'

it('正式索引缺专武时，重建保留已有且仍匹配唯一归属的推荐', () => {
  const root = mkdtempSync(join(tmpdir(), 'zzz-sync-build-recs-'))
  const write = (path: string, value: unknown) => writeFileSync(join(root, path), JSON.stringify(value))
  const recPath = 'public/static/build-recommendations.json'
  const catalogPath = 'public/static/catalog.json'
  const wengine = {
    nanoka_wengine_id: '14165', rank: 'S', name_en: 'Requiem Araneae', name_zh: '蛛蜕遗歌',
    icon: 'Weapon_S_1651', atk: 713, sub_stat: 'Energy Regen', desc: '仓内已建模效果', catalog_wengine_id: '14165',
  }
  try {
    for (const dir of ['scripts/lib', 'public/static', 'data/raw/nanoka_missing/full']) {
      mkdirSync(join(root, dir), { recursive: true })
    }
    for (const script of ['sync-build-recommendations.mjs', 'lib/jsonio.mjs', 'lib/build-recommendation-rule.mjs']) {
      const path = `scripts/${script}`
      copyFileSync(new URL(`../../../${path}`, import.meta.url), join(root, path))
    }
    // 缓存索引与 raw 均在本夹具，不访问网络，也不修改仓库数据。
    writeFileSync(join(root, 'scripts/lib/http.mjs'), `export async function fetchJson(url) {
    if (!url.endsWith('/manifest.json')) throw new Error(url)
    return { zzz: { live: 'fixture-live' } }
  }`)
    for (const index of ['character', 'equipment', 'weapon']) write(`data/raw/nanoka_${index}.json`, {})
    write('data/raw/nanoka_missing/full/1651.json', { name: '卡芙卡', strategy: ['重建配装'] })
    const engine = { id: '14165', ownerAgentId: '1651' }
    write(catalogPath, { wEngines: [engine] })
    write(recPath, { characters: { '1651': { strategy: ['旧配装'], wengine } } })

    const args = [join(root, 'scripts/sync-build-recommendations.mjs'), '1651', '--write']
    const run = () => execFileSync(process.execPath, args, { encoding: 'utf8' })
    const read = () => readFileSync(join(root, recPath), 'utf8')
    expect(run()).toContain('written')
    const first = read()
    const entry = JSON.parse(first).characters['1651']
    expect(entry.strategy).toEqual(['重建配装'])
    expect(entry.wengine).toEqual(wengine)
    expect(run()).toMatch(/SAME\s+1651/)
    expect(read()).toBe(first)

    // 多个专武时失败且不写盘，不使用任意一个旧候选。
    write(catalogPath, { wEngines: [engine, { ...engine, id: '14169' }] })
    const conflict = spawnSync(process.execPath, args, { encoding: 'utf8' })
    expect(conflict.status).toBe(1)
    expect(conflict.stderr).toContain('多个专武归属')
    expect(read()).toBe(first)

    write(catalogPath, { wEngines: [engine] })
    write(recPath, { characters: { '1651': { ...entry, wengine: { ...wengine, nanoka_wengine_id: '14169' } } } })
    run()
    expect(JSON.parse(read()).characters['1651']).not.toHaveProperty('wengine')

    writeFileSync(join(root, recPath), first)
    // 若 catalog 已换专武，不能把旧武器当作当前专武保留。
    write(catalogPath, { wEngines: [{ ...engine, id: '14169' }] })
    expect(run()).toContain('written')
    expect(JSON.parse(read()).characters['1651']).not.toHaveProperty('wengine')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
