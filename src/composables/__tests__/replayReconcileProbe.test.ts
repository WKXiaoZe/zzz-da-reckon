/**
 * 探针：**虚实对账 · 计算器列**（把引擎读数折成现实侧那 7 类，填 reconcile-fill-template 的形）。
 *
 * 运行（普通 vitest run 自动跳过）：
 *   PROBE_RECONCILE_PACK="<battle 目录（含 pack/calculator-config.json）>" \
 *     npx vitest run src/composables/__tests__/replayReconcileProbe.test.ts
 *
 * 产物 = stdout 里 `---RECONCILE-JSON---` 与 `---RECONCILE-END---` 之间那一段
 * （`format: reconcile-calculator-column/1`，可直接喂 `reconcile-reality.py --fill`）。
 * 口径与注意事项见 `src/composables/replayReconcile.ts` 头注释与 `docs/COMBAT_RECONCILE.md`。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { setupHarness } from '@/test/harness'
import { useResourceCalc } from '@/composables/useResourceCalc'
import { adaptRunReplay, applyRunReplayToConfigStore } from '@/composables/runReplayAdapter'
import { summarizeReconcileRows } from '@/composables/replayReconcile'

const PACK = process.env.PROBE_RECONCILE_PACK ?? ''
const probing = PACK !== ''
/**
 * pack 的 nullPolicy 会把「假设值」拒掉（例如 B22 的 `bodySize`）。对账要跑下去就必须显式放行，
 * 于是放行是**一次性、带名字、必打印**的：没写进这里的路径照旧拒绝，杜绝「静默换成默认值」。
 *   PROBE_RECONCILE_ACCEPT_MODELED="bodySize,anomalyResistances"
 */
const ACCEPT_MODELED = (process.env.PROBE_RECONCILE_ACCEPT_MODELED ?? '').split(',').map(s => s.trim()).filter(Boolean)

describe('探针：虚实对账 · 计算器列', () => {
  it.runIf(probing)('跑 pack → 引擎 → 7 类 + 合计', async () => {
    const configPkg = JSON.parse(readFileSync(join(PACK, 'pack/calculator-config.json'), 'utf8')) as Parameters<typeof adaptRunReplay>[0]
    const replayPkg = JSON.parse(readFileSync(join(PACK, 'pack/calculator-replay.json'), 'utf8')) as Parameters<typeof adaptRunReplay>[1]

    if (ACCEPT_MODELED.length) {
      const rejected = configPkg.nullPolicy?.rejectOnModeled ?? []
      const keep = rejected.filter(path => !ACCEPT_MODELED.includes(path))
      console.log(`放行假设值：${rejected.filter(p => ACCEPT_MODELED.includes(p)).join(',') || '（无匹配）'}`)
      configPkg.nullPolicy = { ...configPkg.nullPolicy, rejectOnModeled: keep }
    }

    const { config: store } = await setupHarness([])
    const adapted = adaptRunReplay(configPkg, replayPkg)
    applyRunReplayToConfigStore(adapted, store)
    store.syncTeammateBuffsFromTeam()

    const calc = useResourceCalc()
    const rows = calc.damagePoolRows.value
    const summary = summarizeReconcileRows(rows)

    const fill = {
      format: 'reconcile-calculator-column/1',
      battle: String((configPkg as { battle?: string }).battle ?? PACK),
      classes: summary.classes,
      total: summary.total,
    }

    console.log('---RECONCILE-JSON---')
    console.log(JSON.stringify(fill, null, 1))
    console.log('---RECONCILE-END---')
    console.log(`引擎行 ${rows.length}；类外 type ${summary.unmapped.join(',') || '无'}；count≠次数 ${summary.countIsNotHits.join(',') || '无'}`)
    // 逐招对照的支持面：直伤行按 moveId 聚合（moveId 是直伤行的招式键，见 DamagePoolRow 注释）
    if (process.env.PROBE_RECONCILE_MOVES) {
      const byMove = new Map<string, { count: number; damage: number }>()
      for (const row of rows) {
        if (row.type !== '直伤') continue
        const key = row.moveId ?? `(${row.name})`
        const slot = byMove.get(key) ?? { count: 0, damage: 0 }
        slot.count += row.count
        slot.damage += row.totalDamage
        byMove.set(key, slot)
      }
      const top = [...byMove].sort((a, b) => b[1].damage - a[1].damage).slice(0, 10)
      for (const [moveId, agg] of top) {
        console.log(`move ${moveId}\tcount ${agg.count.toFixed(2)}\tdamage ${agg.damage.toFixed(0)}`)
      }
    }
    for (const gap of adapted.inputGaps) console.log(`gap: ${gap}`)
    expect(rows.length).toBeGreaterThan(0)
    expect(summary.unmapped).toEqual([])
  }, 120_000)
})