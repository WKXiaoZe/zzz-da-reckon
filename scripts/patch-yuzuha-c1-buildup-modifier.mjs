#!/usr/bin/env node
/**
 * 柚叶（1411）影画一：删掉 **凭空多出的第三条** buffModifier（积蓄效率 ×1.3）。
 *
 * 原文（data/raw/audit/1411.json talent[1]「幸运体质」，逐字）：
 *   「柚叶进入战场时，回复30点能量…；处于[甜蜜惊吓]状态下的敌人全属性伤害抗性降低10%；
 *    **[额外能力]中属性异常伤害和[紊乱]伤害增益效果提升至原本的130%。**」
 *
 * 原文只列**两条**（属性异常伤害 / 紊乱伤害）。teammate-buffs.json 里
 * `1411.cinema_1.amplify_additional_ability` 却挂了**三条** buffModifier：
 *   ① youye_cinema1_amplify_additional                        → anomalyDamageBonus   ✅ 原文有
 *   ② ...modify_youye_additional_disorder_damage_bonus        → disorderDamageBonus  ✅ 原文有
 *   ③ youye_cinema1_amplify_buildup_efficiency                → anomalyBuildUpEfficiency  ❌ 原文没有
 * 第三条的 label 自称「[额外能力]中属性异常积蓄效率增益效果提升至原本的130%」——
 * 原文里根本不存在这句话，是把「属性异常伤害」误读成「属性异常积蓄效率」后加上去的。
 *
 * ## 实测证据（B27 日志，2026-11-27，gameVersion CNBetaWin3.4.5）
 *
 * 日志逐击带 `buildup_base × mastery/100 × buildup_multiplier × buildup_check` 四因子，
 * 779/800 行逐位自洽（剩余 21 行是 skill_id 缺失行，base=0）。用实战**柚叶**掌控 171 反解：
 *
 *   实测 buildup_multiplier = **1.2920**
 *   额外能力(171 掌控) = (171−100)×0.2 = 14.20%
 *   蕾米埃尔 Prismatic  = 15.00%
 *   14.20 + 15.00 = **29.20%** ⇒ 1.2920  ✅ 与实测逐位相等（说明 C1 **没有**放大积蓄效率）
 *   若 C1 放大：14.20×1.3 + 15 = 33.46% ⇒ 1.3346  ❌ 与实测差 0.043
 *
 * 另一条独立佐证：C1 的抗性 −10% 在同一份日志里**确实生效**（`res_multiplier` 由 1.0 变 1.1，
 * 首次出现在 5.362s，与「甜蜜惊吓」首次施加吻合）⇒ C1 装着、生效着，只是它不碰积蓄效率。
 *
 * ## 影响面
 *
 * `panel.anomalyBuildUpEfficiency` 进 `data/anomalyElement#anomalyBuildUpAfterMasteryAndEfficiency`
 * 的效率区，直接乘每一击的积蓄 ⇒ 影响**所有**角色在队时的异常触发次数。修前 B27 反推的
 * 引擎实际效率区 = 21.24%（掌控 124 口径），实战 = 19.20%（29.20% − 10% 掌控差带来的
 * 14.20−12.40=1.8% …见报告），本次只删错误条目，不改其它任何来源。
 *
 * 幂等：条目已不存在时只确认并退出。
 *
 * 用法：node scripts/patch-yuzuha-c1-buildup-modifier.mjs [--write]
 */
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readJson, writeJsonCompact } from './lib/jsonio.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const TB = resolve(root, 'public/static/teammate-buffs.json')
const write = process.argv.includes('--write')
const AGENT_ID = '1411'
const BUFF_ID = '1411.cinema_1.amplify_additional_ability'
const WRONG_MODIFIER_ID = 'youye_cinema1_amplify_buildup_efficiency'
const TARGET_EFFECT_ID = 'youye_additional_buildup_efficiency_bonus'

const groups = readJson(TB)
const group = groups.find(g => String(g.id) === AGENT_ID)
if (!group) {
  console.error("✗ teammate-buffs.json 里找不到角色 " + AGENT_ID)
  process.exit(1)
}
const buff = (group.buffs ?? []).find(b => b.id === BUFF_ID)
if (!buff) {
  console.error("✗ 找不到 " + BUFF_ID)
  process.exit(1)
}

// 先证明目标 effect 确实存在，避免「删了个不存在的 id 还以为修好了」
const hasEffect = (group.buffs ?? []).some(b => (b.effects ?? []).some(e => e.id === TARGET_EFFECT_ID))
if (!hasEffect) {
  console.error("✗ 找不到被放大的源 effect " + TARGET_EFFECT_ID + "，拒绝盲删")
  process.exit(1)
}

const mods = buff.buffModifiers ?? []
const idx = mods.findIndex(m => m.id === WRONG_MODIFIER_ID)
if (idx < 0) {
  console.log("✓ 柚叶 C1 已无积蓄效率修正条目，无改动")
  process.exit(0)
}
const removed = mods[idx]
if (!(removed.targetEffectIds ?? []).includes(TARGET_EFFECT_ID)) {
  console.error("✗ " + WRONG_MODIFIER_ID + " 的 targetEffectIds 不是 " + TARGET_EFFECT_ID + "，拒绝盲删")
  process.exit(1)
}

// 原文只列两条 ⇒ 删完必须正好剩 2 条
if (mods.length !== 3) {
  console.error("✗ 期望删前 3 条 buffModifier（原文 2 条 + 误加 1 条），实测 " + mods.length + " 条，拒绝改")
  process.exit(1)
}

console.log((write ? "【写入】" : "【dry-run】") + " 柚叶 C1 " + BUFF_ID + "：")
console.log("  · 删除 " + WRONG_MODIFIER_ID + "（factor " + removed.factor + " → " + TARGET_EFFECT_ID + "）")
console.log("  · 理由：原文「[额外能力]中属性异常伤害和[紊乱]伤害增益效果提升至原本的130%」只两条，无积蓄效率")
console.log("  · 实测：B27 柚叶 buildup_multiplier=1.2920 = (14.20% + 15.00%)，C1 未放大积蓄效率")

if (write) {
  buff.buffModifiers = mods.filter(m => m.id !== WRONG_MODIFIER_ID)
  writeJsonCompact(TB, groups)
  console.log("✓ 已写回 public/static/teammate-buffs.json")
} else {
  console.log("（加 --write 落盘）")
}
