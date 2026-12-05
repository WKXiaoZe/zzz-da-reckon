/**
 * nanoka 全量 JSON（`data/raw/nanoka_missing/full/<id>.json`）→ **招式数值行**的单一事实源。
 *
 * 为什么收在这里（2026-10-30）：同一套口径有两个消费方，各抄一份必然在下一次口径订正时分叉
 * （本仓历史上 critRate / 异常精通 / actionTime 都这么错过一次）：
 *   ① `scripts/import-nanoka-beta-agent.mjs` —— 整片重建 catalog 切片的骨架导入；
 *   ② `scripts/sync-nanoka-agent-rows.mjs` —— **热更增量同步**：只改数值行，保住名字、
 *      gachabase 补充列（gash/sharpness）与其它产物（level60 补充字段）——整片重建会把这些抹掉。
 *
 * 口径（原文见 `docs/DATA_FETCHING.md`「gachabase 倍率口径」与坑条）：
 * - Lv12 = (main + growth × 11) / 100（damage_percentage / stun_ratio）；
 *   energy = sp_recovery / 10000；decibel = fever_recovery / 10000；
 *   anomaly = attribute_infliction / 100；ether = ether_purify（原始刻度，动作时间口径用）。
 * - **同一 moveId 会在多个展示 param 行各带一份完整参数**（伤害行 / 失衡行）⇒ **取首次出现，勿累加**。
 * - 能量/闪能消耗**不在 param 数值字典里**：普通「能量消耗」归最近 moveId；「闪能消耗」归最近 moveId 的 flashEnergyCost；「发动所需能量」归 entry 首个主动作，
 *   「每秒能量消耗」归费用边界后的首个主动作。后续互斥弹头不重复标费；整链评估由 FIXED_RECORD_UNITS 表达。
 */
import { remapTemplateMoveId } from './move-elements.mjs'
import { resolveMoveActionTime } from './type-bonus-time.mjs'

/** 招式分类的抓取顺序（与 catalog 的 skillType 同口径） */
export const MOVE_CATS = ['basic', 'dodge', 'special', 'chain', 'assist']

// 只翻译原文明确给出的 basic 中文段号；其它技能/无段号 param 不推测。
const BASIC_SEGMENT_NAMES = '一二三四五六七八九十'

export function num(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0
}

/** 去掉 `(Test1)` 之类的占位前缀 */
export function stripPrefix(s) {
  return String(s ?? '').replace(/^\(Test\d+\)/, '').trim()
}

/** moveId 占位模板残留重映射（实现见 lib/move-elements.mjs） */
export const remapMoveId = remapTemplateMoveId

/**
 * 动作时间统一走 `type-bonus-time#resolveMoveActionTime`：用户覆盖、融合子段、特殊除数、
 * 秽盾−积蓄数据推导优先，普通招式才按中文名折减类型加成。第四参数 anomalyBuildup 已为 catalog 刻度。
 *
 * ⚠ **反制支援系（Counter Assist）先扣定点基数 300**（`type-bonus-time.mjs#counterAssistEtherBase`）：
 * 它不属于 {150,250,500} 那套类型加成，数据也反推不出来（积蓄不参与那个恒等式），
 * 漏了它就会把 1601204「希望堡垒」算成 6.0s（真值 3.0s）、1661017 算成 6.784s（真值 3.784s）
 * ——倍率表上会看到反制支援的时间「直接用秽盾/100 在算」。
 * @param {number} etherRaw 秽盾原始值（爬虫刻度 ×100）
 * @param {string} zhName 招式中文名（判类型用）
 * @param {string} [moveId] 招式 id（用户覆盖、特殊除数与反制支援定点识别用）
 * @param {number} [anomalyBuildup] 异常积蓄（catalog 刻度，不是原始整数）
 */
export function actionTime(etherRaw, zhName, moveId = '', anomalyBuildup = 0) {
  return resolveMoveActionTime({
    id: moveId,
    name: { zhCN: zhName },
    etherPurify: etherRaw / 100,
    anomalyBuildup,
  }).value
}

/**
 * 逐 moveId 收集派生值（首次出现为准）。
 * @returns {Map<string, {
 *   moveId: string, cat: string, entryName: string, paramName: string,
 *   damage: number, daze: number, energy: number, decibel: number, anomaly: number,
 *   ether: number, attackData: number[], energyCost?: number, energyCostPerSecond?: number, flashEnergyCost?: number,
 *   basicSegment?: number, raw: object,
 * }>}
 */
export function collectMoveRows(full, selfId) {
  const moves = new Map()
  for (const cat of MOVE_CATS) {
    for (const entry of full.skill?.[cat]?.description ?? []) {
      const entryName = stripPrefix(entry?.name)
      const params = Array.isArray(entry?.param) ? entry.param : []
      const idsOfParam = []
      let lastMoveId = ''
      let activationEnergy = null
      let directEnergy = null
      let sustainedEnergy = null
      let sustainedTargetId = ''
      let costBoundarySeen = false
      for (const p of params) {
        const ids = Object.keys(p?.param ?? {})
        if (ids.length > 0) lastMoveId = remapMoveId(ids[ids.length - 1], selfId)
        for (const [rawId, pv] of Object.entries(p?.param ?? {})) {
          const moveId = remapMoveId(rawId, selfId)
          if (costBoundarySeen && !sustainedTargetId) sustainedTargetId = moveId
          idsOfParam.push([moveId, stripPrefix(p?.name)])
          if (!moves.has(moveId)) {
            const paramName = stripPrefix(p?.name)
            const segmentMatch = cat === 'basic' ? paramName.match(/^([一二三四五六七八九十])段伤害倍率$/) : null
            const basicSegment = segmentMatch ? BASIC_SEGMENT_NAMES.indexOf(segmentMatch[1]) + 1 : undefined
            moves.set(moveId, { moveId, cat, entryName, paramName, basicSegment, raw: pv, ...derivedOf(pv) })
          }
        }
        // 普通耗能行仍归最近招式；明确的「每秒」招族费用在下方归并全 entry。
        const rowName = String(p?.name ?? '')
        if (/能量消耗|发动所需能量|闪能消耗/.test(rowName)) {
          const amount = Number(String(p?.desc ?? '').replace(/<[^>]*>|\(Test\d+\)|点/g, '').trim())
          if (Number.isFinite(amount) && amount > 0) {
            if (/每秒/.test(rowName)) {
              sustainedEnergy = amount
            } else if (/闪能消耗/.test(rowName)) {
              costBoundarySeen = true
              directEnergy = amount
              const target = moves.get(lastMoveId)
              if (target) target.flashEnergyCost = amount
            } else if (/能量消耗/.test(rowName)) {
              costBoundarySeen = true
              directEnergy = amount
              const target = moves.get(lastMoveId)
              if (target) target.energyCost = amount
            } else {
              costBoundarySeen = true
              activationEnergy = amount
            }
          }
        }
      }
      // 激活费属于首个主动作，延长费属于激活/直接费用之后的首个主动作；
      // 后续互斥弹头只是该动作的条件倍率，不能各自再标一次费用。
      if (directEnergy === null && activationEnergy !== null) {
        const primary = moves.get(idsOfParam[0]?.[0] ?? '')
        if (primary) primary.energyCost = activationEnergy
      }
      if (sustainedEnergy !== null) {
        const sustained = moves.get(sustainedTargetId || lastMoveId)
        if (sustained) {
          // 有独立直接费用时保留旧归行行为；仅给激活价时，持续段只标每秒费用。
          if (directEnergy !== null) sustained.energyCost = sustainedEnergy
          sustained.energyCostPerSecond = sustainedEnergy
        }
      }
      // 兜底：同 entry 多段时用「招式名·参数名」区分只出现一次的 id
      if (params.length > 1) {
        const idCount = new Map()
        for (const [id] of idsOfParam) idCount.set(id, (idCount.get(id) ?? 0) + 1)
        for (const [id, pname] of idsOfParam) {
          const m = moves.get(id)
          if (m && idCount.get(id) === 1 && pname) m.entryName = `${m.entryName}·${pname}`
        }
      }
    }
  }
  return moves
}

/** 派生 catalog 费用字典；普通能量与闪能独立，Test1/moveId 不进入展示。 */
export function catalogEnergyCost(move) {
  if (!move) return undefined
  const out = {}
  if (move.energyCost) out['Energy Cost'] = String(move.energyCost)
  if (move.energyCostPerSecond) out['Energy Cost Per Second'] = String(move.energyCostPerSecond)
  if (move.flashEnergyCost) out['Flash Energy Cost'] = String(move.flashEnergyCost)
  return Object.keys(out).length ? out : undefined
}

/** 单条 param 值 → catalog 行刻度（与导入器逐位同源） */
export function derivedOf(pv) {
  return {
    damage: (num(pv.damage_percentage) + num(pv.damage_percentage_growth) * 11) / 100,
    daze: (num(pv.stun_ratio) + num(pv.stun_ratio_growth) * 11) / 100,
    energy: num(pv.sp_recovery) / 10000,
    decibel: num(pv.fever_recovery) / 10000,
    anomaly: num(pv.attribute_infliction) / 100,
    ether: num(pv.ether_purify),
    attackData: Array.isArray(pv.attack_data) ? pv.attack_data.map(num) : [],
  }
}
