/**
 * CC-81：core/substatOptimizer.ts AGENT_TEMPLATES 角色特例 → 模块声明 substatTemplate。
 * CC-186（第 209 轮）：模板只剩 stats / critRateCap；原 8 个声明者里 6 个异常角色的 stats 与职业兜底
 * （anomaly → 精通+攻击）完全相同，声明已删，改由兜底给出——本文件钉「真实职业下结果不变」。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { getTemplate, type SubstatTemplate } from '@/core/substatOptimizer'
import { getRegisteredAgentMechanics } from '@/mechanics'
import type { Agent } from '@/types/catalog'

/** 职业默认只是兜底；角色模块的 substatTemplate 优先，且声明者必须在这里登记。 */
const DECLARED: Record<string, SubstatTemplate> = {
  '1451': { stats: ['hpPct', 'atkPct', 'defPct'] }, // 卢西娅：生命→全队攻击（局外）→ hpPct 优先
  // 塞西莉亚：暴击率同时给自伤与全队转模（超 50% 每 1% → 全队 +20 攻）；攻击%提升她全部攻击基底伤害。
  // 暴伤只放大她自己的暴击伤害，且强特01已供全队 20% / 自己额外 20%，边际收益低于攻击% ⇒ atkPct 先于 critDmg。
  '1671': { stats: ['critRate', 'atkPct', 'critDmg'] },
}
/**
 * ⚠ 1621 洛克茜的声明于 2026-10-26 删除（用户抓到「配装默认带防御」）：
 * 原 `['defPct','atkPct','critRate']` 是 **v12 之前**的「防御→攻击/冲击」旧转模口径；
 * v12 转模已改为「初始能量自动回复 >1.2 → 攻击/冲击」，防御对伤害零贡献。
 * 删后回落 `_default_stun`（暴击率→暴伤→攻击→穿透），与击破职业兜底一致（CC-186 同型）。
/** CC-186 删掉声明的 6 个异常角色：真实职业 anomaly 下必须仍得到原声明的 stats */
const FORMER_ANOMALY_IDS = ['1261', '1581', '1171', '1561', '1401', '1221']
const SPECS = ['attack', 'anomaly', 'support', 'stun', 'defense', 'rupture', 'sharpen', undefined]
const mock = (id: string, specialty?: string) => ({ id, specialty }) as unknown as Agent

describe('CC-81 副词条模板 → 模块 substatTemplate', () => {
  it('声明者 = 模块白名单（职业默认仅兜底；角色模板优先）', () => {
    const ids = getRegisteredAgentMechanics().filter(m => !!m.substatTemplate).flatMap(m => m.agentIds).sort()
    expect(ids).toEqual(Object.keys(DECLARED).sort())
  })

  it('全注册角色 × 各职业：声明者 == 声明，其余 == 职业兜底', () => {
    const ids = [...new Set(getRegisteredAgentMechanics().flatMap(m => m.agentIds)), '9999', '']
    let n = 0
    for (const id of ids) {
      for (const spec of SPECS) {
        const want = DECLARED[id] ?? getTemplate(mock('9999', spec))
        expect(getTemplate(mock(id, spec)), `${id}/${spec}`).toEqual(want)
        n++
      }
    }
    expect(n).toBeGreaterThan(300)
  })

  it('CC-186 删声明的 6 个异常角色：anomaly 职业下 stats 与原声明相同', () => {
    for (const id of FORMER_ANOMALY_IDS) {
      expect(getTemplate(mock(id, 'anomaly')).stats, id).toEqual(['anomalyProficiency', 'atkPct'])
    }
  })

  it('源码锁：substatOptimizer.ts 不再有按角色 id 为键的模板', () => {
    const src = readFileSync(resolve(__dirname, '../../core/substatOptimizer.ts'), 'utf-8')
    expect(src).not.toMatch(/'\d{4}':/)
    expect(src).toContain('?.substatTemplate')
  })
})
