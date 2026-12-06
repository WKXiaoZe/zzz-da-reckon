/**
 * 3.5.1+21079778 沧心遗珠(14167)：五档仅持续 30→40 秒。
 * base raw 是一手证据；catalog 必须由 import-nanoka-wengine.mjs --base 重跑生成。
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const base = JSON.parse(readFileSync(new URL('../../../data/raw/gachabase/wengine-14167-chs.json', import.meta.url), 'utf8'))
const old = JSON.parse(readFileSync(new URL('../../../data/raw/nanoka_wengine_14167_zh.json', import.meta.url), 'utf8'))
const output = execFileSync(process.execPath, [
  fileURLToPath(new URL('../../../scripts/import-nanoka-wengine.mjs', import.meta.url)),
  '14167', '--version', '3.5.1+21067791', '--base', '--dry-run',
], { cwd: root, encoding: 'utf8' })
const candidate = JSON.parse(output.slice(output.indexOf('[\n  {'), output.lastIndexOf('\n]') + 2))[0]
const plain = (value: unknown) => String(value ?? '')
  .replace(/^\(Test\d+\)/i, '').replace(/<[^>]+>/g, '').replace(/\s+/g, '')
const withoutDuration = (value: unknown) => plain(value).replace(/持续\d+(?:\.\d+)?秒/g, '持续{duration}秒')

let catalog: Awaited<ReturnType<typeof setupHarness>>['catalog']
beforeAll(async () => {
  ;({ catalog } = await setupHarness(['', '', '']))
})

describe('14167 · 3.5.1 热更 21079778', () => {
  it('五档 base 原文与冻结 nanoka 仅持续时间不同，均为 30→40 秒', () => {
    expect(base.build).toEqual({ version: '3.5.1', designRevision: 21079778, resourceRevision: 21079778 })
    expect(base.dto.effects).toHaveLength(5)
    const oldTalents = Object.values(old.talents).sort((a: any, b: any) => a.level - b.level)
    for (const [index, effect] of base.dto.effects.entries()) {
      expect(plain(effect.description.text)).toContain('持续40秒')
      expect(withoutDuration(effect.description.text)).toBe(withoutDuration((oldTalents[index] as any).desc))
    }
  })

  it('base 导入器只刷新持续描述与来源，白值和五档 buff 数值保持', () => {
    expect(candidate.effect.description.zhCN).toContain('持续 40 秒')
    expect(candidate.effect.description.zhCN).not.toContain('持续 30 秒')
    expect(candidate.level60).toEqual({ atkBase: 713, advancedStat: { stat: 'critRate', value: 24, mode: 'flat' } })
    expect(candidate.effect.selfBuff.effects.map((x: any) => x.modificationValues)).toEqual([
      { valuePerStack: [8, 9.2, 10.4, 11.6, 12.8] },
      { value: [10, 11.5, 13, 14.5, 16] },
    ])
    expect(candidate.effect.teamBuff.effects.map((x: any) => x.modificationValues)).toEqual([
      { valuePerStack: [12, 13.8, 15.6, 17.4, 19.2] },
      { value: [10, 11.5, 13, 14.5, 16] },
    ])
    expect(candidate.verification).toMatchObject({
      effectText: 'gachabase-source-checked', sourceVersion: '3.5.1+21079778', baseResourceRevision: '21079778',
    })
  })

  it('生产 catalog 与可重跑 base 导入结果逐字段一致', () => {
    const current = catalog.getWEngine('14167')
    expect(current).toEqual(candidate)
  })
})
