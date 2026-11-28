import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'

const ROOT = process.env.COMBAT_LOG_ROOT || '/mnt/f/3.2/Combat Logs'
const SIX = ['2026-11-26/Battle 22', '2026-11-26/Battle 23', '2026-11-26/Battle 24',
  '2026-11-27/Attempt 9', '2026-11-27/Battle 33', '2026-11-28/Battle 43']

function table(T: any) {
  const col: Record<string, number> = {}
  T.columns.forEach((c: string, i: number) => (col[c] = i))
  const v = T.values || {}
  const get = (r: any, c: string) => (v[c] ? v[c][r[col[c]]] : r[col[c]])
  return T.rows.map((r: any) => { const o: any = {}; for (const c of T.columns) o[c] = get(r, c); return o })
}

/**
 * 实战「积蓄效率区」= anomaly_buildup / (buildup_base x 100 x mastery/100 x buildup_multiplier)
 *
 * 三个因子全是日志自证列：buildup_base（每段倍率）/ buildup_mastery（异常掌控）/
 * buildup_multiplier（游戏自己算好的效率乘数，1 / 1.15 / 1.3 三档）。
 */
function zones(dir: string): Map<string, number> {
  const H = table(JSON.parse(readFileSync(dir + '/combat-log.json', 'utf8')).hits)
  const out = new Map<string, number>()
  for (const h of H) {
    if (Number(h.damage ?? 0) === 0) continue
    const b = Number(h.anomaly_buildup ?? 0)
    if (!(b > 0)) continue
    const base = Number(h.buildup_base) * 100
    const m = Number(h.buildup_mastery) / 100
    const bm = Number(h.buildup_multiplier)
    if (!(base > 0) || !(m > 0) || !(bm > 0)) continue
    const z = Math.round(b / (base * m * bm) * 1000) / 1000
    out.set(z.toFixed(3), (out.get(z.toFixed(3)) ?? 0) + 1)
  }
  return out
}

const available = SIX.filter(b => existsSync(ROOT + '/' + b + '/combat-log.json'))
  .filter(b => { try { return JSON.parse(readFileSync(ROOT + '/' + b + '/combat-log.json', 'utf8')).build !== undefined } catch { return false } })

/**
 * 异常**积蓄**的两个独立乘区：**效率区 × 抗性区**（2026-11-28）。
 *
 *   anomaly_buildup = base × 掌控/100 × 效率区(`buildup_multiplier`) × 抗性区(`z`)
 *   z = anomaly_buildup / (base×100 × mastery/100 × buildup_multiplier)
 *
 * 效率区 = 日志自证列 `buildup_multiplier`，只有 1 / 1.15 / 1.30 三档
 *   （1.15 = Prismatic 15%；1.30 = 1.15 + 广域气旋 15%，与 Prismatic **加算**）。
 * 抗性区 = 剩下那个 z，实测四档（六场 A9/B33/B43 完全一致）：
 *   1.000  开局 8s 内（Prismatic 未施加）/ 零伤分身 / 邦布
 *   1.140  **维琳娜风华盈袖：风属性异常积蓄抗性 −14%**（敌方 debuff，全场生效）
 *   1.200  自由蓝调 4pc 单吃（Prismatic 未覆盖的窗口边缘）
 *   1.340  1.14 + 自由蓝调 −20 ⇒ **抗性表内部加算** ⇒ 1 − (−14−20)/100
 *
 * 决定性证据：z=1.14 的 201/201 命中全部落在 `Velina_WindRegion_ResistDown_Wind` 时间窗内（100%）。
 * 火也吃 14% ⇒ 赋彩属性（= 队伍第一个非风属性）同样被降抗。
 *
 * ⚠ 这里锁的是**现实列的口径**（口径尺），不是引擎实现：引擎侧生效判据在 `velina.test.ts`
 *   （三槽位都拿到 −14 + 抗性区真的消费它）。
 * ⚠ 依赖本机战斗日志 ⇒ 无日志 skip。只锁离散档集合，不锁次数（次数随轴变）。
 */
describe.skipIf(available.length === 0)('积蓄效率区 · 口径锁', () => {
  const EXPECTED = [1.0, 1.14, 1.2, 1.34]

  it('只出现 {1.000, 1.140, 1.200, 1.340} 四档', () => {
    for (const b of available) {
      for (const k of zones(ROOT + '/' + b).keys()) {
        const v = Number(k)
        const near = EXPECTED.some(t => Math.abs(v - t) < 0.003)
        expect(near, b + ' 出现非预期档 ' + k + '（期望 ' + EXPECTED.join('/') + '）').toBe(true)
      }
    }
  })

  it('1.140 与 1.340 必须同场共存（前者=常态，后者=自由蓝调+Prismatic）', () => {
    for (const b of available) {
      const keys = [...zones(ROOT + '/' + b).keys()].map(Number)
      const has = (t: number) => keys.some(v => Math.abs(v - t) < 0.003)
      expect(has(1.14), b + ' 缺 1.140 档').toBe(true)
      expect(has(1.34), b + ' 缺 1.340 档').toBe(true)
    }
  })

  it('1.340 − 1.140 = 0.200 精确等于自由蓝调 20 点 ⇒ 抗性表内部加算；独立乘区的 1.368 不应出现', () => {
    for (const b of available) {
      const keys = [...zones(ROOT + '/' + b).keys()].map(Number)
      const has = (t: number) => keys.some(v => Math.abs(v - t) < 0.003)
      if (!has(1.14) || !has(1.34)) continue
      expect(has(1.368), b + ' 出现了乘算预测的 1.368 档').toBe(false)
      expect(has(1.38), b + ' 出现了引擎当前假设的 1.380 档').toBe(false)
    }
  })
})
