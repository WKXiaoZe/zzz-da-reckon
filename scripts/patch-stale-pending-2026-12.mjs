#!/usr/bin/env node
/**
 * 2026-12-01 陈旧 pending 清理：前两批重分诊共 10 条 C 类记录；2026-12-08 新增 7 条（1511/1661/1131、1271/1461/1531、1421），累计 17 条。
 *
 * 为什么用脚本而不是手改 JSON：public/static/*.json 是生成物，必须走 scripts/ 管道；
 * 本脚本用完整原文精确定位、幂等 skip，并经 writeJsonCompact 紧凑写（LF、末尾换行）。
 *
 * 硬边界：只改 pending[]。累计 16 条死记录/重复登记撤下，1621/core_passive_1621 pending[0] 收窄为真实缺口；
 * 不改 status / implemented / implementedParts，也不把已实现的口径复制进其它字段。
 * 每条 original = 原文，replacement = 改成什么（null = 撤下），why = 过时原因 + 提交/代码/测试依据。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { writeJsonCompact } from './lib/jsonio.mjs'

const root = process.cwd()
const dryRun = process.argv.includes('--dry-run')
const FILES = {
  'character-constellations.json': resolve(root, 'public/static/character-constellations.json'),
  'character-mechanics.json': resolve(root, 'public/static/character-mechanics.json'),
}

const FIXES = [
  {
    file: 'character-constellations.json', agentId: '1201', cinema: 1,
    original: '实际激活电壶数按资源来源自动折算（开局+A5×2+连携×6+强特×6），无独立可调总量输入，不逐时序模拟。',
    replacement: null,
    why: '原文已是实现说明而非缺口。8bc5e16e 起 computeHarumasaCycle 由开局/A5/连携/强特求 kettleTotal（harumasa.ts:127-143），cycleFromInput 接真实 state（:256-270）；harumasa.test.ts:48-61 锁 C0/C1 电壶→甲乙矢→电囚，:306-310 锁 A5 差分。',
  },
  {
    file: 'character-mechanics.json', agentId: '1201', mechId: 'potential_1201',
    original: '锋芒持续时间5→10s（潜能 II+）按「锋芒平均层数」可调口径吸收：延时提高可达平均层数（默认满层6已是上限），无独立乘区。',
    replacement: null,
    why: '延时本身没有新乘区，既定平均层数口径已被真实滑块吸收，不是待办。6bc06bcd 的 harumasa.edgeAverageStacks（harumasa.ts:137,174-175,216-217,413）经 cycleFromInput 消费；harumasa.test.ts:321-327 锁 6/3/0 层暴伤差分。',
  },
  {
    file: 'character-constellations.json', agentId: '1061', cinema: 4,
    original: '连携总数在首轮迭代用上一轮收敛的失衡次数，随不动点收敛。',
    replacement: null,
    why: '原文描述的是已经落地的 converge 解法。9318f05c 的 applyCorinTeamConfig 用 chainCountTotalOf 重算并先减 prev 再写 initialEnergyGift（corin.ts:152-164），保证幂等；corin.test.ts:178-196 锁失衡3次→连携3次及 C0/C4 回能差分。',
  },
  {
    file: 'character-mechanics.json', agentId: '1061', mechId: 'additional_ability_1061',
    original: '非轴模式失衡状态逐时序按覆盖率近似（默认0.5，用户口径）。',
    replacement: null,
    why: '非轴覆盖率是明确保留的模型边界，且轴内已有精确解，不是遗漏接线。9318f05c 起 computeCorinStunBonusMoves 扫描本槽轴动作（corin.ts:122-136），directRowBonus 按 stunOverride 只增益轴内段（:299-335）；corin.test.ts:324-366 锁轴内/轴外与非轴 17.5% 两臂。',
  },
  {
    file: 'character-constellations.json', agentId: '1081', cinema: 2,
    original: '翻滚射击→极限闪避→闪避反击衔接未建模（手法依赖）；闪反伤害+25%已实现，闪反次数由全局「闪避反击次数」滑块输入吸收。',
    replacement: null,
    why: '操作衔接由全局次数输入表达，次数与增伤均已有消费链，无需另建操作状态机。rowBuild.ts:412-429 以 dodgeCounterCount 物化闪反行（现路径提交 a019a1b6），5267f8ed 的比利 C2 再按 moveId 加 25%（billy.ts:120-125）；billy.test.ts:75-85 锁闪反行增伤。',
  },
  {
    file: 'character-constellations.json', agentId: '1591', cinema: 6,
    original: '非轴模式破阵易伤按全局失衡覆盖率近似（轴模式经块时间门控精确）。',
    replacement: null,
    why: '非轴覆盖是无逐段排布输入时的明确回退；轴内精确臂已完成，不是待办。cf5f2702 的 expandSigridAxisAction 展开三段真实 id，带 startTime/actionTime、C6 ×0.75，超窗段跳过（sigrid.ts:604-615）；sigridExpandAxis.test.ts:12-27 锁三段、时长、免费及模块挂钩。',
  },
  {
    file: 'character-constellations.json', agentId: '1621', cinema: 2,
    original: '流势/自旋换人维持（机动向）不建模；小心风寒失衡值+5% 已接（1621007 行 dazeMultiplierOverride）。',
    replacement: null,
    why: '免费自旋已物化，原文“不建模”过时。3e597217 的 roxyFreeSpinSeconds 给满层 0.6s（roxy.ts:105-116,523-526），buildRoxyExecutions 每局一次计伤害/喧响且能耗为 0（:593-615）；roxy.test.ts:345-374 逐字段锁该行与 C0/C1 负控。',
  },
  {
    file: 'character-mechanics.json', agentId: '1621', mechId: 'core_passive_1621',
    original: '恕不远送命中[风化] → [浸染]还原、队友[浸染]增益按职业：依赖风化队伍，未建模。',
    replacement: '恕不远送命中[风化] → [浸染]还原仍未建模（依赖风化队伍）；队友[浸染]/[净化]职业分流增益已由 teamPanelEffects + sourcePanels 实现，不再属于本条缺口。',
    why: '只能收窄、不能整条撤：633f2f70 已用 sourcePanels 读本人暴率并按职业写 critDmg/sharpCritDmg（roxy.ts:118-133,390-413），roxy.test.ts:204-254 锁来源面板与职业分流；但 roxy.ts:25-29 仍明确登记“风化→浸染还原未建模”，模块检索也无该转换实现。保留这一真实残余，避免把半个缺口误销。',
  },
  {
    file: 'character-mechanics.json', agentId: '1621', mechId: 'core_passive_1621',
    original: '流势/自旋换人维持（机动向）不建模。',
    replacement: null,
    why: '与 1621/C2 是同一死记录的重复登记。3e597217 的免费自旋行在 roxy.ts:593-615 计伤害/喧响、不占能量；roxy.test.ts:345-374 锁 0.6s、2608.6×0.6 倍率、84.343×0.6 喧响及 C0/C1 无此行。',
  },
  {
    file: 'character-mechanics.json', agentId: '1581', mechId: 'special_voidflare',
    original: '无缺口（dead_record，2026-10-03 分诊口径）：本机制已实现并有逐位断言（remielle.test.ts 乘区断言；落点 remielle.ts#extraAnomalyRows specialMultiplier×2.5 → calcVoidflareDamage）。本条 pending 原为历史误写「待建」的纠偏记录，保留 implemented 字段全文作否决记录（防再次双建 ×6.25）；spec/档案为记录，真值在模块（规则4）。',
    replacement: null,
    why: '原文自己已标 dead_record；否决记录仍在 implemented，撤下 pending 不丢证据。b45652cd 迁 remielleSpecialVoidflareCount（remielle.ts:334-344），de1cc8d6 迁 specialMultiplier = rainbowMultiplier × 2.5 → calcVoidflareDamage（:363-413,1167-1175）；remielle.test.ts:165-208 锁特殊行逐位 ×2.5 且普通虚耀不乘。',
  },
  {
    file: 'character-mechanics.json', agentId: '1511', mechId: 'core_passive_1511',
    original: '同句式「全队伤害 +25%」未录入，本模块不声称生效。',
    replacement: null,
    why: '该效果已由 teammate-buffs.json 的 1511.buff_1f08564414 唯一采集（dmgBonus +25，additionalGateActive=false），spec notes 明确禁止重复录入；nangongSmoke.test.ts:128-136 直接断言队友 inCombat dmgBonus 差分 +25，2026-12-08 实测 18/18 通过。',
  },
  {
    file: 'character-constellations.json', agentId: '1661', cinema: 4,
    original: '追加攻击每 60s 一次保底升级为强化追加攻击——已随 1661006 建模（见 C6）。',
    replacement: null,
    why: 'robin.ts:380-399 已按 floor(effectiveCombatTime/60) 将未升级 1661005 转为不耗能 1661006；robinGuard.test.ts 的 C0/C4 差分已收紧为 min(C0未升级供给, floor(有效战斗秒数/60))，2026-12-08 实测 11/11 通过。',
  },
  {
    file: 'character-mechanics.json', agentId: '1131', mechId: 'core_passive_1131',
    original: '扇/团段喧响单独计入未建模（衍生段沿用 decibel=0）。',
    replacement: null,
    why: '用户已裁决扇/团为强化特殊技衍生段，同爱莲衍生段不另计喧响；soukaku.ts:143-159 仅让砸下 1131011 结算 decibel，扇/团固定 decibel=0。soukaku.test.ts:89-147 锁 22/29/44 与 unshareableBonus=0，2026-12-08 实测 12/12 通过。',
  },
  {
    file: 'character-constellations.json', agentId: '1271', cinema: 2,
    original: '[意气]资源本体不建模：属规则4 记录性死数据（spec 仅记录，模块 seth.ts 无意气通道）；唯一生效通道=电属性异常积蓄+35%已接入 electricAnomalyBuildUpEfficiency。进场75%意气与雷霆击门槛不进入计算（口径同 2026-09-27 CC-90 核实）。',
    replacement: null,
    why: 'seth.ts:61-70 仅在 C2 输出 SETH_C2_ELECTRIC_BUILDUP，:134-136 唯一消费到 panel.electricAnomalyBuildUpEfficiency；seth.test.ts:48-50 锁 C2=常量/C1=0，:126-134 锁资源池与面板生效，2026-12-08 实测 11/11。',
  },
  {
    file: 'character-constellations.json', agentId: '1461', cinema: 1,
    original: '原文未写 CD，按每套崩坠计（用户确认）',
    replacement: null,
    why: 'xide.ts:257-264 对 C1 每条 1461007/1461008 行逐项 +30 critDmgBonus，无 CD 门；xide.test.ts:263-279 枚举 9 行精确差分均为 +30，并锁 C1 一式消耗 100，2026-12-08 实测 17/17。',
  },
  {
    file: 'character-mechanics.json', agentId: '1531', mechId: 'core_passive_1531',
    original: '伊德海莉无回血联动（用户确认：其烧血→喧响只接卢西娅星光汇聚之地）',
    replacement: null,
    why: 'starlightBilly.ts 回血只入自身 HP 池，不写 yidhariExternalHealPct；luciaElowen.ts 才是卢西娅回血 provider。billySmoke 负控锁自身 traction/chain>0 且伊德海莉 external=0（13/13），luciaElowen 正控锁 external=12.8（18/18），2026-12-08 均 exit0。',
  },
  {
    file: 'character-constellations.json', agentId: '1421', cinema: 2,
    original: '破劲资源的逐发时序（获取/消耗状态机）不单独建模，按强特×3 总量口径。',
    replacement: null,
    why: '与 core_passive_1421 保留的「破劲逐发时序不单独建模，按强特×3总量口径」是同一资源债的重复登记，并非第二个缺口；panYinhu.ts:34-58 已按每发EX三段、C2回能4×floor(3×EX/6)消费。panYinhu.test.ts 锁执行行、回能与幂等，2026-12-08 实测 6/6。',
  },
]

const loaded = new Map()
const nonPendingBefore = new Map()
const changedByFile = new Map()
let changed = 0
let removed = 0
let rewritten = 0

function withoutPending(value) {
  return JSON.stringify(value, (key, item) => key === 'pending' ? undefined : item)
}

function load(file) {
  if (!loaded.has(file)) {
    const data = JSON.parse(readFileSync(FILES[file], 'utf8'))
    loaded.set(file, data)
    nonPendingBefore.set(file, withoutPending(data))
    changedByFile.set(file, 0)
  }
  return loaded.get(file)
}

function locate(data, fix) {
  const ch = data.characters?.[fix.agentId]
  if (!ch) throw new Error(`✗ ${fix.file} 缺角色 ${fix.agentId}`)
  if (fix.cinema != null) {
    const entry = (ch.cinemas ?? []).find(item => item.cinema === fix.cinema)
    if (!entry) throw new Error(`✗ ${fix.agentId} 缺 C${fix.cinema}`)
    return { entry, where: `C${fix.cinema}` }
  }
  const entry = (ch.mechanics ?? []).find(item => item.id === fix.mechId)
  if (!entry) throw new Error(`✗ ${fix.agentId} 缺机制 ${fix.mechId}`)
  return { entry, where: fix.mechId }
}

for (const fix of FIXES) {
  const data = load(fix.file)
  const { entry, where } = locate(data, fix)
  const pending = entry.pending ?? []
  const index = pending.findIndex(text => text === fix.original)
  const label = `${fix.agentId}/${where}`
  if (index < 0) {
    const already = fix.replacement == null || pending.includes(fix.replacement)
    if (!already) throw new Error(`✗ ${label} 原文与目标文本均未命中，拒绝猜测定位`)
    console.log(`skip(已改) ${label}`)
    continue
  }
  if (fix.replacement == null) {
    pending.splice(index, 1)
    removed++
    console.log(`removed ${label}`)
  } else {
    pending[index] = fix.replacement
    rewritten++
    console.log(`rewritten ${label}`)
  }
  entry.pending = pending
  changed++
  changedByFile.set(fix.file, changedByFile.get(fix.file) + 1)
  console.log(`  原文：${fix.original}`)
  console.log(`  改为：${fix.replacement ?? '（撤下整条 pending）'}`)
  console.log(`  依据：${fix.why}`)
}

for (const [file, data] of loaded) {
  if (withoutPending(data) !== nonPendingBefore.get(file)) {
    throw new Error(`✗ ${file} 出现 pending 以外字段变化，拒绝写入`)
  }
}

if (!changed) {
  console.log('无改动（全部已是目标状态）；不触碰文件')
} else if (dryRun) {
  console.log(`--dry-run：本应改 ${changed} 条（撤下 ${removed}、收窄 ${rewritten}），未写文件`)
} else {
  for (const [file, data] of loaded) {
    const count = changedByFile.get(file)
    if (!count) continue
    writeJsonCompact(FILES[file], data)
    console.log(`已写入 ${file}（${count} 条，紧凑 LF）`)
  }
  console.log(`完成：改 ${changed} 条；撤下 ${removed}，收窄 ${rewritten}`)
}
