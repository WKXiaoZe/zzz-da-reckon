#!/usr/bin/env node
/**
 * 14141 狸法七变化（柚叶专武）：补 **属性门槛** + teamBuff 覆盖率钉 100%。
 *
 * 出处（原文，catalog effect.description 逐字）：
 *   「装备者的[强化特殊技]或[终结技]造成**物理伤害**时，装备者异常掌控提升30/34/39/43/48点，持续40秒；
 *    装备者的[追加攻击]命中敌人时，使全队角色的异常精通提升60/69/78/87/96点，持续40秒，该效果全队唯一。」
 *
 * 为什么补 attribute 门槛（用户裁决 2026-11-29）：
 *   「柚叶自己带这个有掌控，别人带没物理掌控，感觉差不多，辅助自己的积蓄不重要，你也可以加个门控」
 *   原文「造成物理伤害时」⇒ 掌控段只在装备者打出物理伤害时发动。修前 selfBuff 无任何门槛，
 *   任何支援角色装上 14141 都白吃 +30~48 掌控；而掌控是积蓄公式的乘数
 *   （calcPerHitBuildUp 的 floor(mastery)/100），所以这是「缺门」不是「近似」。
 *
 *   引擎已有通用通道 wEngineEffectRequirementMet 支持 requirement.attribute，
 *   且已有先例（14150 的三条 ether 门槛）。本脚本只补数据，**不改引擎代码**。
 *
 * 为什么 teamBuff 覆盖率钉 100%（同一条用户裁决）：「第二个可以100%，40s很宽松啊」
 *   追加攻击 → 40s 持续；柚叶每 ~0.9s 一次彩糖花火（实测 179 击 / 180s，最大间隔 2.88s），
 *   刷新远比窗口密。数值不变、零 delta，只是把可调滑块收成常量语义。
 *
 * 幂等：重复跑只确认「已是目标形状」。
 *
 * 用法：node scripts/patch-wengine-14141-gate.mjs [--write]
 */
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readJson, writeJsonCompact } from './lib/jsonio.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const CATALOG = resolve(root, 'public/static/catalog.json')
const write = process.argv.includes('--write')
const WENGINE_ID = '14141'

const catalog = readJson(CATALOG)
const w = (catalog.wEngines ?? []).find(x => String(x.id) === WENGINE_ID)
if (!w) {
  console.error("✗ catalog 里找不到音擎 " + WENGINE_ID)
  process.exit(1)
}

const changes = []

// ① selfBuff（掌控段）：补 attribute 门槛 = 装备者物理属性
const selfGroup = w.effect?.selfBuff
if (!selfGroup) {
  console.error("✗ 14141 没有 effect.selfBuff")
  process.exit(1)
}
for (const e of selfGroup.effects ?? []) {
  if (!e || e.stat !== "anomalyMastery") continue
  if (e.requirement?.attribute === "physical") continue
  e.requirement = { ...(e.requirement ?? {}), attribute: "physical" }
  changes.push("selfBuff " + e.id + ": +requirement.attribute=physical（原文「造成物理伤害时」）")
}

// ② teamBuff（全队异常精通段）：覆盖率常量 100%
const teamGroup = w.effect?.teamBuff
if (!teamGroup) {
  console.error("✗ 14141 没有 effect.teamBuff")
  process.exit(1)
}
for (const e of teamGroup.effects ?? []) {
  if (!e || e.stat !== "anomalyProficiency") continue
  const cov = e.coverage
  if (cov && cov.default === 1 && cov.min === 1 && cov.max === 1) continue
  e.coverage = { default: 1, min: 1, max: 1, step: 0.1 }
  changes.push("teamBuff " + e.id + ": coverage 钉 1.0（原 " + JSON.stringify(cov) + "）")
}

if (changes.length === 0) {
  console.log("✓ 14141 已是目标形状，无改动")
  process.exit(0)
}

console.log((write ? "【写入】" : "【dry-run】") + " 14141 狸法七变化：")
for (const c of changes) console.log("  · " + c)

if (write) {
  writeJsonCompact(CATALOG, catalog)
  console.log("✓ 已写回 public/static/catalog.json")
} else {
  console.log("（加 --write 落盘）")
}
