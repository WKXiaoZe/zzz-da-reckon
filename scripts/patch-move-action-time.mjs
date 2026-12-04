#!/usr/bin/env node
/**
 * 定点修正招式 actionTime（catalog 是数值唯一事实源，改数值走脚本，不手改 JSON）。
 *
 * 背景（2026-08 用户口径）：nanoka 导入旧公式「秽盾/100，闪反-1.5、弹刀-2.5、终结-5」隐含
 * 假设秽盾 = 动作时间×100 + 类型加成（+150/+250/+500）。该假设对部分招式不成立：
 *   - 佩洛伊斯(1551) 大招：万军诛绝/无拘剑势/永陷幽囚 秽盾 = 积蓄 + 350.01，
 *     凯旋坦途 = 积蓄 + 0.01 —— 真实时间 = 积蓄/100，用户游戏内核对：
 *     万军诛绝 2.4329 / 凯旋坦途 1.1503 / 无拘剑势 3.0663 / 永陷幽囚 2.2836。
 *   - 招架支援 #3 的秽盾本就是裸时间×100（无 +250 加成），被 -2.5 错钳成 0.001；
 *     原始管线角色（维琳娜/简等）#3 均录 1.166 可交叉验证。
 *   - 叶瞬光(1431) 终结技、雨果(1291)/星徽·比利(1531)/猫又(1021) 闪避反击：秽盾 ≈ 积蓄
 *     （加成整体缺失），真实时间 = 积蓄/100。
 *
 * 规则单一事实源 = lib/type-bonus-time.mjs#resolveMoveActionTime（同步/审计共用）：
 *   A. 显式覆盖：USER_TIME_OVERRIDES（公式推不出的第三种秽盾偏移，必须用户核对值）。
 *   B. 加成缺失：类型加成 >0 且 秽盾≈积蓄（|差|≤2）→ 时间 = round4(积蓄/100)。
 *   C. 加成缺失且无积蓄（招架支援#3 型）：秽盾 ≤ 加成额 → 时间 = round3(秽盾/100)。
 * 歧义 case 不动（如可琳[舍] 秽盾=积蓄+75.01，裸值/积蓄两解），留给用户核对。
 *
 * 幂等：已是目标值时输出 unchanged 不写文件。改完跑 npm run validate:data +
 * npm run gen:multiplier-record + 相关测试。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { writeJsonCompact } from './lib/jsonio.mjs'
import { resolveMoveActionTime } from './lib/type-bonus-time.mjs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const catalogPath = join(root, 'public', 'static', 'catalog.json')

function rowValue(move, rowId) {
  const row = (move.rows ?? []).find((r) => r.id === rowId)
  const v = row?.values?.[0]
  return typeof v === 'number' ? v : 0
}

const catalog = JSON.parse(readFileSync(catalogPath, 'utf8'))

let changed = 0
for (const skills of catalog.agentSkills ?? []) {
  for (const category of skills.categories ?? []) {
    for (const move of category.moves ?? []) {
      const before = move.actionTime
      const resolved = resolveMoveActionTime({
        ...move,
        etherPurify: rowValue(move, 'ether_purify'),
        anomalyBuildup: rowValue(move, 'anomaly_buildup'),
      }, { fallback: false })
      const target = resolved.value
      const reason = resolved.reason
      // 只改**实质偏差**（> 0.01s = 1 厘秒）：catalog 里大量招式是 3 位小数、按 (秽盾−加成)/100 重算
      // 会得到 4 位小数（0.934 → 0.9337，差 0.3ms）——这类量化抖动不是修正，是噪声，不改。
      if (target == null || Math.abs(target - before) <= 0.01) continue
      console.log(`patch ${move.id} ${move.name?.zhCN ?? ''}: ${before} → ${target}（${reason}）`)
      move.actionTime = target
      changed++
    }
  }
}

if (changed === 0) {
  console.log('no changes')
  process.exit(0)
}
writeJsonCompact(catalogPath, catalog)
console.log(`done, ${changed} move(s) patched`)
