#!/usr/bin/env node
/**
 * 假设导出器（A3 的出口）：把 `data/recordings/<id>.json` 里的 `assumptions[].falsifier`
 * 导成一张**可机检的假设表**，交给数据分析侧逐条回执（能观测 / 用哪列 / 读数 / 反例）。
 *
 * 为什么要有它：机制"录对了没有"的判据只有两个来源——游戏原文（`data/raw/nanoka_missing/full/`）
 * 与实战日志。原文侧已有 `record-agent` 工作台强制每条机制写「前提 + 可观察失败」
 * （`scripts/lib/recording.mjs:291` 缺 falsifier 即红），但**这批假设从来没有出口**：
 * 84 条 falsifier 只躺在契约 JSON 里，对账时谁也看不见 ⇒ 每次只能靠人临时想出三五个问题。
 *
 * 用法：
 *   node scripts/export-falsifiers.mjs                    # TSV → stdout
 *   node scripts/export-falsifiers.mjs --out .claude/recon
 *   node scripts/export-falsifiers.mjs --checkable        # 只看日志能直接判的（次数/覆盖率/状态窗）
 *   node scripts/export-falsifiers.mjs --agent 1641
 *
 * 口径（`docs/COMBAT_RECONCILE.md` §7 与 `.claude/WORKFLOW-recon-v4.md` §3）：
 *  - 一行 = **一条假设**，不是一条机制（一条机制可有多条 assumption）
 *  - `checkable` 是**启发式分类**，不是判据：它只说明「这条假设的措辞落在次数/时间窗这类
 *    日志能直接读的量上」。判不判得了由回执里的 `state` 决定，别把本列的猜测当结论。
 *  - 导出**不改**契约，只读；回执写在外部（`.claude/recon/`，gitignore），不写回 `data/recordings`。
 */
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * 假设涉及的量 → 日志侧建议判据列的线索。
 * ⚠ 只是**建议**：真正能不能读，要看 `reconcile-reality.mjs` 与 `hits` 的列清单。
 * 顺序即优先级（先命中先给），不叠加。
 */
export const EVIDENCE_HINTS = [
  {
    id: 'count', pattern: /次数|触发数|频率|每秒|秒均|层数|层|叠/, column: 'hits 按 ability/skill_id 分组的 damage>0 行数',
    note: '次数类：一次命中 = 一行（damage>0）；DoT 行的 count 是跳数不是次数',
  },
  {
    id: 'window', pattern: /覆盖率|窗口|持续|时长|CD|冷却|间隔|断档|真空|刷新/, column: 'buffSpans 的 holder+起止 与 stun_multiplier 非空窗',
    note: '时间窗类：buffSpans 是"状态窗"不是"触发次数"（COMBAT_RECONCILE §5.1）',
  },
  {
    id: 'panel', pattern: /面板|攻击|暴伤|暴击|精通|贯穿|增伤|减抗|减防|抗性/, column: 'hits.atk / dmg_bonus_pct / def_multiplier / res_multiplier（全部走"众数"）',
    note: '面板类：atk 只有三个值，偏离必是借用他人面板 ⇒ 用众数不用中位',
  },
  {
    id: 'rotation', pattern: /轴|循环|切人|连段|排轴|卡手|打断|资源/, column: '无法直接读：需 executions vs 实战动作实例（当前 calculator-replay 不喂 axis）',
    note: '操作向量类：日志给的是"实际打了什么"，不是"能不能这么打"',
  },
]

/** 这条假设**是不是**落在「次数 / 时间窗」这类日志可直接读的量上（A3 的第一优先级）。 */
export function classifyAssumption(falsifier) {
  const text = String(falsifier ?? '')
  for (const hint of EVIDENCE_HINTS) {
    if (hint.pattern.test(text)) return hint
  }
  return null
}

/**
 * 把录制契约折成假设行（纯函数，不读盘 ⇒ 可单测）。
 *
 * @param {{agentId: string, doc: {mechanics?: Array<Record<string, unknown>>}}[]} recordings
 */
export function buildFalsifierRows(recordings) {
  const rows = []
  for (const { agentId, doc } of recordings) {
    for (const mechanic of doc?.mechanics ?? []) {
      const assumptions = Array.isArray(mechanic?.assumptions) ? mechanic.assumptions : []
      for (const [index, assumption] of assumptions.entries()) {
        const falsifier = String(assumption?.falsifier ?? '').trim()
        if (!falsifier) continue
        const hint = classifyAssumption(falsifier)
        rows.push({
          agentId: String(agentId),
          mechanicId: String(mechanic?.id ?? ''),
          assumptionIndex: index,
          dimension: String(mechanic?.dimension ?? ''),
          certainty: String(mechanic?.certainty ?? ''),
          premise: String(assumption?.premise ?? '').trim(),
          falsifier,
          checkable: hint ? hint.id : 'manual',
          suggestedColumn: hint ? hint.column : '',
          /** 回执槽位：数据分析侧填，初值一律 pending（空 ≠ 判不了） */
          state: 'pending',
          reading: '',
          counterexample: '',
        })
      }
    }
  }
  return rows
}

const TSV_COLUMNS = ['agentId', 'mechanicId', 'assumptionIndex', 'dimension', 'certainty', 'checkable', 'premise', 'falsifier', 'suggestedColumn', 'state', 'reading', 'counterexample']

/**
 * 回执四态。**兼容两套拼写**：本仓 `WORKFLOW-recon-v4.md` §3 写的是
 * `observed / derived / absent / unavailable`，逆向侧 `a3-receipt.tsv` 用的是
 * `observed / observable / unavailable / absent`（`observable` = 能判但本轮没跑完）。
 * 合并时统一成下面这套，并在 `stateRaw` 里保留原词——不删信息。
 */
export const RECEIPT_STATES = ['observed', 'derived', 'observable', 'absent', 'unavailable', 'pending']

/** 未知词不静默归一类：原样保留并标 `unknown`（回执是人写的，拼错比丢信息更可能） */
export function normalizeState(raw) {
  const value = String(raw ?? '').trim().toLowerCase()
  if (!value) return 'pending'
  if (RECEIPT_STATES.includes(value)) return value
  return 'unknown'
}

/** 读一张回执 TSV（表头任一列名顺序，制表符分隔，首行列名）。 */
export function parseTsv(text) {
  const lines = String(text ?? '').split('\n').filter((line) => line.length > 0)
  if (!lines.length) return []
  const header = lines[0].split('\t')
  return lines.slice(1).map((line) => {
    const cells = line.split('\t')
    const row = {}
    header.forEach((name, index) => { row[name.trim()] = cells[index] ?? '' })
    return row
  })
}

/**
 * 把外部回执合并回假设行。连接键 = `(agentId, mechanicId, assumptionIndex)`，
 * **不做模糊匹配**：对不上就留在 `unmatched` 里点名，让调用方看见（静默丢行的回执等于没交）。
 */
export function mergeReceipt(rows, receiptRows) {
  const key = (row) => `${row.agentId}|${row.mechanicId}|${row.assumptionIndex}`
  const byKey = new Map()
  for (const row of receiptRows) byKey.set(key(row), row)
  const unmatched = []
  const merged = rows.map((row) => {
    const hit = byKey.get(key(row))
    if (!hit) return { ...row }
    byKey.delete(key(row))
    return {
      ...row,
      state: normalizeState(hit.state),
      stateRaw: String(hit.state ?? ''),
      reading: String(hit.reading ?? ''),
      counterexample: String(hit.counterexample ?? ''),
      judgeBattle: String(hit.judge_battle ?? ''),
      judgeColumns: String(hit.judge_columns ?? ''),
      howToGet: String(hit.howToGet ?? ''),
    }
  })
  for (const rest of byKey.values()) unmatched.push(rest)
  return { rows: merged, unmatched }
}

export function toTsv(rows) {
  // 制表符 / 换行一律压成空格：TSV 破表一次，整份回执就再也对不上行
  const esc = (value) => String(value ?? '').replace(/[\t\r\n]+/g, ' ')
  const lines = [TSV_COLUMNS.join('\t')]
  for (const row of rows) lines.push(TSV_COLUMNS.map((column) => esc(row[column])).join('\t'))
  return lines.join('\n') + '\n'
}

/** 读 `data/recordings/*.json`（跳过 legacy.json：那是旧版豁免表，不是契约）。 */
export function loadRecordings(baseDir = join(root, 'data/recordings')) {
  const out = []
  for (const file of readdirSync(baseDir).sort()) {
    if (!file.endsWith('.json')) continue
    const agentId = file.replace(/\.json$/, '')
    if (agentId === 'legacy') continue
    let doc
    try {
      doc = JSON.parse(readFileSync(join(baseDir, file), 'utf8'))
    } catch {
      continue
    }
    out.push({ agentId, doc })
  }
  return out
}

function main() {
  const args = process.argv.slice(2)
  const outIndex = args.indexOf('--out')
  const agentIndex = args.indexOf('--agent')
  const receiptIndex = args.indexOf('--receipt')
  const agentFilter = agentIndex >= 0 ? args[agentIndex + 1] : null
  const checkableOnly = args.includes('--checkable')

  let rows = buildFalsifierRows(loadRecordings())
  if (agentFilter) rows = rows.filter((row) => row.agentId === agentFilter)
  if (checkableOnly) rows = rows.filter((row) => row.checkable !== 'manual')

  // --receipt <file>：把外部回执（如逆向侧 a3-receipt.tsv）合并进来，按 (agent,mechanic,index) 精确连接
  let unmatched = []
  if (receiptIndex >= 0) {
    const receiptPath = args[receiptIndex + 1]
    const merged = mergeReceipt(rows, parseTsv(readFileSync(receiptPath, 'utf8')))
    rows = merged.rows
    unmatched = merged.unmatched
    if (unmatched.length) {
      console.error(`⚠ 回执里有 ${unmatched.length} 行没连上（agentId/mechanicId/assumptionIndex 对不上）——已点名，不静默丢`)
      for (const row of unmatched.slice(0, 10)) console.error('  · ' + [row.agentId, row.mechanicId, row.assumptionIndex].join('|'))
    }
  }

  const tsv = toTsv(rows)
  if (outIndex >= 0) {
    const dir = args[outIndex + 1] ?? '.claude/recon'
    mkdirSync(dir, { recursive: true })
    const file = join(dir, 'assumptions.tsv')
    writeFileSync(file, tsv)
    console.log(`写出 ${file}：${rows.length} 条假设`)
  } else {
    process.stdout.write(tsv)
  }

  // 摘要走 stderr：stdout 留给 TSV，方便直接重定向
  const byCheckable = rows.reduce((acc, row) => {
    acc[row.checkable] = (acc[row.checkable] ?? 0) + 1
    return acc
  }, {})
  const byState = rows.reduce((acc, row) => {
    acc[row.state] = (acc[row.state] ?? 0) + 1
    return acc
  }, {})
  const byAgent = new Set(rows.map((row) => row.agentId))
  console.error(`假设 ${rows.length} 条 / 角色 ${byAgent.size} 个 · 分类 ${JSON.stringify(byCheckable)}`)
  if (receiptIndex >= 0) console.error(`回执四态 ${JSON.stringify(byState)} · 未连上 ${unmatched.length} 行`)
}

const invoked = process.argv[1] && process.argv[1].endsWith('export-falsifiers.mjs')
if (invoked) main()
