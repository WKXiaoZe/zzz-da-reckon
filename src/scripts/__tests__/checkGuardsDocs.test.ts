/** 文档、名词表、口径复核与手册密度护栏。完整迁移自 checkGuards.test.ts，测试主体逐字保留。 */

import { describe, expect, it } from 'vitest'
import {
  readFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  MANUAL_DENSITY_CEILINGS,
  RATCHET_BURNDOWN,
  auditDocTable,
  parseDocTable,
  listDocs,
  countGuideSection4Lines,
  scanManualDensity,
  scanDocReviewTriggers,
  NOUN_STATES,
  NOUN_TRIAGE_FILE,
  NOUN_SOURCE_FILE,
  NOUN_SOURCE_MIN_KEYS,
  auditNounTriage,
  CALIBER_TRIGGER_ALLOWLIST,
  scanCaliberTriggers,
  scanCaliberTriggerDue,
} from '../../../scripts/check-guards.mjs'
import { remainingWorkload } from '../../../scripts/lib/noun-triage-manage.mjs'
import type { NounTriageAudit as FourStateNounTriageAudit } from '../../../scripts/lib/noun-triage-manage.mjs'
import { parseFactLine } from '../../../scripts/zc.mjs'
import {
  scanGuideEntries,
  guideEntryBudgetProblems,
  GUIDE_ENTRY_MAX_LINES,
  GUIDE_ENTRY_MIN_COUNT,
  GUIDE_SECTION_MIN_LINES,
  GUIDE_ENTRY_OVERBUDGET_ALLOWLIST,
} from '../../../scripts/lib/guide-entry-budget.mjs'

describe('auditDocTable（README §6 文档表 vs docs/ 实际文件）', () => {
  // 评审 P2-2：README 自述「共 11 份」+ 表尾「以本表为准（10 份）」+ docs/ 实有 13 份，
  // CI 只查 implementation-status 漂移 → 这类清单漂移不可见。表里没有的文档 = agent 找不到。
  it('parseDocTable：抽表格里的 docs/*.md 并读节标题份数自述', () => {
    const fake = [
      '## 6. 文档（3 份，其余在代码里）',
      '',
      '| `docs/A.md` | x |',
      '| `docs/B.md` | y |',
      '',
      '## 7. 下一节',
      '| `docs/SHOULD_NOT_APPEAR.md` | z |',
    ].join('\n')
    const r = parseDocTable(fake)
    expect(r.files).toEqual(['A.md', 'B.md'])
    expect(r.declaredCount).toBe(3)
    // 越界：下一节的表格不得被算进来
    expect(r.files).not.toContain('SHOULD_NOT_APPEAR.md')
  })

  // 2026-10-06：子目录文档（docs/proposals/*.md）曾因 glob 只扫顶层而完全不在判据视野内，
  // 于是"表里没有的文档 = agent 找不到"这条防线在深一层处失效。
  it('parseDocTable：登记路径支持子目录（docs/<相对路径>.md）', () => {
    const fake = [
      '## 6. 文档（2 份）',
      '',
      '| `docs/proposals/deep.md` | 子目录文档 |',
      '| `docs/top.md` | 顶层文档 |',
    ].join('\n')
    const r = parseDocTable(fake)
    expect(r.files).toEqual(['proposals/deep.md', 'top.md'])
  })

  // 2026-12-01：中文队名的对账报告（docs/replay-reports/挽昼-洛克茜-知更鸟.md）暴露了
  // 字符类只认 ASCII 的缺陷——文件在 listDocs 侧存在、在表侧**永远抽不出来**，判据 9 于是
  // 无论 README 怎么写都是红的（尺子瞎了，不是表写错）。同一次修正还必须保住：
  // ① 正文里的 glob 说明文字 `docs/**/*.md` 不能被当成一份登记（否则变成断链）；
  // ② 反引号外的普通文字不被误抓。
  it('parseDocTable：中文文件名可登记，且 glob 说明文字不算登记', () => {
    const fake = [
      '## 6. 文档（2 份）',
      '',
      '| `docs/replay-reports/挽昼-洛克茜-知更鸟.md` | 中文队名报告 |',
      '| `docs/top.md` | 顶层文档 |',
      '',
      '> 判据已递归到子目录（`docs/**/*.md`）：子目录同样必须登记。',
    ].join('\n')
    const r = parseDocTable(fake)
    expect(r.files).toEqual(['replay-reports/挽昼-洛克茜-知更鸟.md', 'top.md'])
    expect(r.files).not.toContain('**/*.md')
  })

  // 判据 9 的归档口径（2026-10-23）：`docs/archive/` **不进** README §6 活文档表，
  // 但文件仍必须能被显式列出（includeArchive）——否则「归档」会变成「对工具链不可见」。
  // 双向判据：① 默认不返回 archive/（否则判据 9 会逼人把 100 份一次性报告全登记进表）；
  // ② includeArchive 时必须返回（证明文件真的在那，不是被误删）。
  it('listDocs：默认跳过 docs/archive/，includeArchive 时列出（判据 9 的归档口径）', () => {
    const root = mkdtempSync(join(tmpdir(), 'docs-archive-'))
    mkdirSync(join(root, 'docs', 'archive'), { recursive: true })
    writeFileSync(join(root, 'docs', 'top.md'), '# live')
    writeFileSync(join(root, 'docs', 'archive', 'old-report.md'), '# archived')
    expect(listDocs(root)).toEqual(['top.md'])
    expect(listDocs(root, { includeArchive: true })).toEqual(['archive/old-report.md', 'top.md'])
    // 反向：archive 里的文件不得被当成「缺登记」
    const readme = '## 6. 文档（1 份）\n\n| 文档 |\n| --- |\n| `docs/top.md` |\n'
    writeFileSync(join(root, 'README.md'), readme)
    const r = auditDocTable(root)!
    expect(r.missing).toEqual([])
    expect(r.extra).toEqual([])
    expect(r.actualCount).toBe(1)
    expect(r.archivedCount).toBe(1)
    expect(r.countMismatch).toBe(false)
  })

  it('listDocs：递归子目录，返回相对 docs/ 的路径', () => {
    const root = mkdtempSync(join(tmpdir(), 'zc-docs-'))
    try {
      mkdirSync(join(root, 'docs', 'proposals'), { recursive: true })
      writeFileSync(join(root, 'docs', 'top.md'), '# top\n')
      writeFileSync(join(root, 'docs', 'proposals', 'deep.md'), '# deep\n')
      writeFileSync(join(root, 'docs', 'notes.txt'), 'not markdown\n')
      expect(listDocs(root)).toEqual(['proposals/deep.md', 'top.md'])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('parseDocTable：无 §6 时返回空（不崩）', () => {
    expect(parseDocTable('# 只有标题')).toEqual({ files: [], declaredCount: null, declaredCounts: [] })
  })

  // 2026-09-11 事故的精确形态：标题说 11 份、表尾说 10 份。原实现只取第一个匹配（= 标题），
  // 于是「标题碰巧等于实际值、表尾写错」永远看不见。§6 内每一处份数自述都要对账。
  it('parseDocTable：收集 §6 内全部份数自述（不只标题那一个）', () => {
    const fake = [
      '## 6. 文档（11 份，其余在代码里）',
      '',
      '| `docs/A.md` | x |',
      '',
      '> 文档数量以本表为准（10 份，与节标题一致）。',
    ].join('\n')
    const r = parseDocTable(fake)
    expect(r.declaredCounts).toEqual([11, 10])
    expect(r.declaredCount).toBe(11)   // 向后兼容：仍是标题那个
  })

  it('auditDocTable：标题对、表尾错也要红（staleCounts）', () => {
    const root = mkdtempSync(join(tmpdir(), 'zc-doccount-'))
    try {
      mkdirSync(join(root, 'docs'), { recursive: true })
      writeFileSync(join(root, 'docs', 'A.md'), '# a\n')
      writeFileSync(join(root, 'README.md'), [
        '## 6. 文档（1 份，其余在代码里）',
        '',
        '| `docs/A.md` | x |',
        '',
        '> 文档数量以本表为准（2 份，与节标题一致）。',
      ].join('\n'))
      const r = auditDocTable(root)!
      expect(r.actualCount).toBe(1)
      expect(r.countMismatch).toBe(false)     // 标题恰好对 ⇒ 旧口径看不见
      expect(r.staleCounts).toEqual([2])      // 新口径抓表尾那处
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('仓库现状：表与实际双向一致且份数自述正确（判据 9 的同源断言）', () => {
    const r = auditDocTable()!
    expect(r.missing.map(f => 'docs/' + f)).toEqual([])
    expect(r.extra).toEqual([])
    expect(r.declaredCount).toBe(r.actualCount)
    expect(r.countMismatch).toBe(false)
  })
})

describe('auditNounTriage（判据 13：名词表四态）', () => {
  /** 造一个最小仓库：源名词表 + 四态对账文件（可指定 entries 覆盖） */
  const fixture = (source: Record<string, unknown>, entries: Record<string, unknown>) => {
    const root = mkdtempSync(join(tmpdir(), 'noun-'))
    mkdirSync(join(root, 'data/raw/nanoka_missing'), { recursive: true })
    mkdirSync(join(root, 'scripts/lib'), { recursive: true })
    writeFileSync(join(root, NOUN_SOURCE_FILE), JSON.stringify(source))
    writeFileSync(join(root, NOUN_TRIAGE_FILE), JSON.stringify({ entries }))
    return root
  }
  const SRC = { '2000002': { name: '[秽盾]', title: '秽盾', skill: '敌人情报' } }
  const OUT_OF_SCOPE = {
    name: '[秽盾]', state: 'outOfScope', evidence: '已核对产品边界',
    scope: '剧情', reason: '剧情文本不进入伤害计算管线', since: '2026-12-03',
  }
  /** 断言非 null 后返回；运行时已扩为四态结果，手写影子 d.mts 不在本批文件范围内。 */
  const must = (x: ReturnType<typeof auditNounTriage>): FourStateNounTriageAudit => {
    expect(x).not.toBeNull()
    return x! as FourStateNounTriageAudit
  }

  it('四态口径下锚可解析 = 绿；unhandled 才红（挂账与范围外是合法处置）', () => {
    const root = fixture(SRC, {
      '2000002': { name: '[秽盾]', title: '秽盾', state: 'modeled', anchor: 'src/x.ts#foo', evidence: 'ok' },
    })
    // 锚解析注入：这个 fixture 里没有 src/x.ts，故用假 resolver 模拟「可解析」
    const okResolve = () => ({ ok: true, reason: 'symbol' })
    const r = must(auditNounTriage(root, okResolve))
    expect(r.ok).toBe(true)
    expect(r.unhandled).toEqual([])
  })

  it('★ unhandled = 红（两者皆无：零消费锚点 + 零登记）', () => {
    const root = fixture(SRC, {
      '2000002': { name: '[秽盾]', title: '秽盾', state: 'unhandled', evidence: '搜了 src/docs 零命中' },
    })
    const r = must(auditNounTriage(root, () => ({ ok: true, reason: 'symbol' })))
    expect(r.ok).toBe(false)
    expect(r.unhandled).toHaveLength(1)
    expect(r.unhandled[0]).toContain('秽盾')
  })

  it('deferred 必须带 registeredAt + since（挂账不是口头说说）', () => {
    const root = fixture(SRC, {
      '2000002': { name: '[秽盾]', title: '秽盾', state: 'deferred', evidence: '挂账' },
    })
    const r = must(auditNounTriage(root, () => ({ ok: true, reason: 'symbol' })))
    expect(r.ok).toBe(false)
    expect(r.noRegister).toHaveLength(1)
    // 补齐两项即绿
    const root2 = fixture(SRC, {
      '2000002': { name: '[秽盾]', title: '秽盾', state: 'deferred', registeredAt: 'docs/X.md:58', since: '2026-09-13', evidence: '挂账' },
    })
    expect(must(auditNounTriage(root2, () => ({ ok: true, reason: 'symbol' }))).ok).toBe(true)
  })

  it('★ modeled 的锚断了 = 红（同判据 6 哲学：断锚 = 口径已过期）', () => {
    const root = fixture(SRC, {
      '2000002': { name: '[秽盾]', title: '秽盾', state: 'modeled', anchor: 'src/renamed.ts#gone', evidence: 'ok' },
    })
    const r = must(auditNounTriage(root, () => ({ ok: false, reason: 'file-missing' })))
    expect(r.ok).toBe(false)
    expect(r.brokenAnchor).toHaveLength(1)
  })

  it('★ 键集合必须相等（源新增名词静默进来 = 红；多出的键也是红）', () => {
    const root = fixture({ ...SRC, '2000003': { name: '[控制技]', title: '控制技' } }, {
      '2000002': { name: '[秽盾]', state: 'deferred', registeredAt: 'docs/X.md:1', since: '2026-09-13', evidence: 'e' },
      '9999999': { name: '[不存在]', state: 'unhandled', evidence: 'e' },
    })
    const r = must(auditNounTriage(root, () => ({ ok: true, reason: 'symbol' })))
    expect(r.ok).toBe(false)
    expect(r.missing).toEqual(['2000003'])   // 源里有但没人判
    expect(r.extra).toEqual(['9999999'])     // 判了但源里没有
  })

  it('state 只许四值 + 每条必须有 evidence', () => {
    expect(NOUN_STATES).toEqual(['modeled', 'deferred', 'outOfScope', 'unhandled'])
    const root = fixture(SRC, {
      '2000002': { name: '[秽盾]', state: '随便写', evidence: 'e' },
    })
    const r = must(auditNounTriage(root, () => ({ ok: true, reason: 'symbol' })))
    expect(r.badState).toHaveLength(1)
    const root2 = fixture(SRC, { '2000002': { name: '[秽盾]', state: 'unhandled' } })
    const r2 = must(auditNounTriage(root2, () => ({ ok: true, reason: 'symbol' })))
    expect(r2.noEvidence).toHaveLength(1)
  })

  it.each(['reason', 'scope', 'since'] as const)('★ outOfScope 缺 %s = 红并进 badOutOfScope', field => {
    const root = fixture(SRC, { '2000002': { ...OUT_OF_SCOPE, [field]: undefined } })
    const r = must(auditNounTriage(root, () => ({ ok: true, reason: 'symbol' })))
    expect(r.ok).toBe(false)
    expect(r.badOutOfScope).toHaveLength(1)
    expect(r.badOutOfScope[0]).toContain(field)
  })

  it('★ outOfScope 字段齐全 = 绿，且不计入 remainingWorkload', () => {
    const root = fixture(SRC, { '2000002': OUT_OF_SCOPE })
    const r = must(auditNounTriage(root, () => ({ ok: true, reason: 'symbol' })))
    expect(r.ok).toBe(true)
    expect(r.badOutOfScope).toEqual([])
    expect(r.deferred).toEqual([])
    expect(remainingWorkload(r)).toBe(0)
  })

  it('★ 活动键 4000012 的 scope/reason 不符合区间规则 = 红', () => {
    const root = fixture(
      { '4000012': { name: '耐久' } },
      { '4000012': { ...OUT_OF_SCOPE, name: '耐久', scope: '订单', reason: '误填成订单规则' } },
    )
    const r = must(auditNounTriage(root, () => ({ ok: true, reason: 'symbol' })))
    expect(r.ok).toBe(false)
    expect(r.badOutOfScope).toHaveLength(1)
    expect(r.badOutOfScope[0]).toContain('4000012')
    expect(r.badOutOfScope[0]).toContain('应按源键规则')
    expect(r.badOutOfScope[0]).toContain('活动武备')
  })

  it('文件缺失 → null（不判红，与判据 9/10 同风格：环境不全不误伤）', () => {
    const root = mkdtempSync(join(tmpdir(), 'noun-empty-'))
    expect(auditNounTriage(root, () => ({ ok: true, reason: 'symbol' }))).toBeNull()
  })

  // T15 对抗审计 #2 发现（本轮修复）：原先「任一文件缺失 → null → 跳过」，
  // 于是**删掉对账文件就是零成本全绿**（源还在，账没了）。源在、账没了是真问题。
  it('★ 源在、对账文件被删 = 红（删账本不能让判据变绿）', () => {
    const root = mkdtempSync(join(tmpdir(), 'noun-nodel-'))
    mkdirSync(join(root, 'data/raw/nanoka_missing'), { recursive: true })
    writeFileSync(join(root, NOUN_SOURCE_FILE), JSON.stringify(SRC))
    const r = must(auditNounTriage(root, () => ({ ok: true, reason: 'symbol' })))
    expect(r.ok).toBe(false)
    expect(r.sourceShrunk.join()).toContain('对账文件缺失')
    expect(r.badOutOfScope).toEqual([])
    expect(r.deferred).toEqual([])
    expect(remainingWorkload(r)).toBe(0)
  })

  it('★ 对账文件在、源被删 = 红（源是外部事实面，不该被删）', () => {
    const root = mkdtempSync(join(tmpdir(), 'noun-nosrc-'))
    mkdirSync(join(root, 'scripts/lib'), { recursive: true })
    writeFileSync(join(root, NOUN_TRIAGE_FILE), JSON.stringify({ entries: {} }))
    const r = must(auditNounTriage(root, () => ({ ok: true, reason: 'symbol' })))
    expect(r.ok).toBe(false)
    expect(r.sourceShrunk.join()).toContain('源文件缺失')
    expect(r.badOutOfScope).toEqual([])
    expect(r.deferred).toEqual([])
    expect(remainingWorkload(r)).toBe(0)
  })

  // T15 对抗审计 #8 发现（本轮修复）：判据是「源里的键都要有对账」⇒ **把源清空成 {} 反而全绿**
  // （无项可审 = missing/extra/unhandled 全空）。源是 nanoka 转录的事实面，不该反向被削。
  // 注意：最小键数下限只在 `root === ROOT`（真实仓库）生效，fixture 传的是临时目录 ⇒ 不校验条数。
  // 故这里直接对**真实仓库**断言「现状键数 ≥ 冻结下限」，并把下限本身钉住（防止有人顺手调小）。
  it('★ 源被削 = 红（清空源不能变成作弊通道）；下限只在真实仓库生效', () => {
    const real = must(auditNounTriage())
    expect(real.sourceKeys.length).toBeGreaterThanOrEqual(NOUN_SOURCE_MIN_KEYS)
    expect(real.sourceShrunk).toEqual([])
    // fixture（root≠ROOT）不校验绝对条数 ⇒ 最小样例仍然可测
    const mini = must(auditNounTriage(fixture({}, {}), () => ({ ok: true, reason: 'symbol' })))
    expect(mini.sourceShrunk).toEqual([])
    expect(mini.ok).toBe(true)
  })

  it('下限常量为实测值 141（2026-10-17 换源 3.2.3→3.3.12；改小它必须先说明为什么源可以变少）', () => {
    expect(NOUN_SOURCE_MIN_KEYS).toBe(141)
  })

  // T15 对抗审计 #9 发现（本轮修复）：`if (!e.evidence)` 不 trim ⇒ 纯空格算「有证据」。
  it('evidence 为纯空格 = 缺证据（trim 后判）', () => {
    const root = fixture(SRC, { '2000002': { name: '[秽盾]', state: 'unhandled', evidence: '   \n  ' } })
    const r = must(auditNounTriage(root, () => ({ ok: true, reason: 'symbol' })))
    expect(r.noEvidence).toHaveLength(1)
  })

  it('仓库现状：141 条全部有着落（unhandled=0，每条 modeled 锚可解析）', () => {
    const r = must(auditNounTriage())
    // 条数 = 源文件键数（141 = noun_3.3.12.json；含 10000081 与 1000008 的重复条目——源如此，如实对账）
    expect(r.sourceKeys).toHaveLength(141)
    expect(r.unhandled).toEqual([])
    expect(r.brokenAnchor).toEqual([])
    expect(r.missing).toEqual([])
    expect(r.extra).toEqual([])
    // 四态分布如实：modeled 82 / deferred 5 / outOfScope 54 / unhandled 0（54 条活动词条保留源键）
    const states = Object.values(r.triage.entries!)
    const modeled = states.filter(e => e.state === 'modeled').length
    const deferred = states.filter(e => e.state === 'deferred').length
    const outOfScope = states.filter(e => e.state === 'outOfScope').length
    expect(outOfScope).toBe(54)
    expect(r.badOutOfScope).toEqual([])
    expect(r.deferred).toHaveLength(5)
    // ⚠ **2026-09-18 round 22 派活方核正 = R21-N3 第 2 条**：原式是
    //   `expect(states.filter(e => e.state === 'deferred').length).toBeGreaterThanOrEqual(40)`
    // ——一条**「禁止还债」的绝对地板**。`deferred` 正是 burn-down 要**减少**的那个量
    // （`RATCHET_BURNDOWN` 的 `名词表未处理`：current = 「剩 59 条 deferred…能建模的转 modeled」，
    // frozen = unhandled + deferred，见本文件「名词表棘轮的剩余量含 deferred 存量」那条），
    // 而地板却要求它 ≥ 40 ⇒ 与 burn-down 的设计目标直接冲突。
    //
    // **实测证实它把「正常建模」判成回归**（双向复现，隔离工作区）：
    //   ① 真正建模 2 个名词（deferred 41 → 39）并把 `RATCHET_BURNDOWN.frozen` 同步改成 39
    //      ⇒ 其余 112 条**全绿**，唯独本行精确红：`expected 39 to be greater than or equal to 40`；
    //   ② 反向：改判 3 条 modeled → deferred（deferred 41 → 44）⇒ 本行绿、上面那条 `modeled` 地板红。
    //   ⇒ 算术上等价于「**禁止建模 ≥2 个名词**」，与规则 10「基线是测量工具，不是开发否决权」
    //      及规则 17②（度量口径纠正不适用「只减不增」）冲突 ⇒ 按 `ed3c324`（判据 15 同型地板，
    //      `game.length >= 80`）的先例修正。
    //
    // **同批复核了同族的那一条 `expect(modeled).toBeGreaterThanOrEqual(25)`，判定「保留」**：
    // 它钉的是**好数**（modeled = 已建模量，burn-down 的进步方向是**上升**），
    // 故它是方向正确的棘轮（防「把已建模的悄悄改判回挂账」），不是「禁止还债」。
    // 已知的**有界**副作用：若一次重命名让 ≥4 个 modeled 条目的锚同时失效，`brokenAnchor` 红，
    // 而「改判回 deferred」这条修法会被它拦（实测：改判 3 条 ⇒ `expected 24 to be greater than or equal to 25`，
    // 4 条才真正打穿 25 的下限）；但**锚重指**（另一条修法）仍然畅通 ⇒ 不是无绿路径，不动。
    expect(modeled).toBeGreaterThanOrEqual(25)
    // ⚠ **2026-09-18 round 22 派活方核正 = R21-N3 第 2 条**：原式是
    //   `expect(states.filter(e => e.state === 'deferred').length).toBeGreaterThanOrEqual(40)`
    // ——一条**「禁止还债」的绝对地板**。`deferred` 正是 burn-down 要**减少**的那个量
    // （`RATCHET_BURNDOWN` 的 `名词表未处理`：current = 「剩 59 条 deferred…能建模的转 modeled」，
    // frozen = unhandled + deferred，见本文件「名词表棘轮的剩余量含 deferred 存量」那条），
    // 而地板却要求它 ≥ 40 ⇒ 与 burn-down 的设计目标直接冲突。
    //
    // **实测证实它把「正常建模」判成回归**（双向复现，隔离工作区 `/tmp/wt-head`）：
    //   ① 真正建模 2 个名词（deferred 41 → 39）并把 `RATCHET_BURNDOWN.frozen` 同步改成 39
    //      ⇒ 其余 112 条**全绿**，唯独本行精确红：`expected 39 to be greater than or equal to 40`；
    //   ② 反向：改判 3 条 modeled → deferred（deferred 41 → 44）⇒ 本行绿、上面那条 `modeled` 地板红
    //      （证明两条地板各自独立，且方向相反）。
    //   ⇒ 算术上等价于「**禁止建模 ≥2 个名词**」，与规则 10「基线是测量工具，不是开发否决权」
    //      及规则 17②（度量口径纠正不适用「只减不增」）冲突 ⇒ 按 `ed3c324`（判据 15 同型地板，
    //      `game.length >= 80`）的先例修正。
    //
    // **改为钉真正的不变量** = 四态是源键集的**一个划分**（含 outOfScope，范围外也不许删源键）。
    // 它保留了原断言的「分布要如实交代」意图，却**不禁止任何方向**（建模、挂账、改判都合法，只要账同步）。
    // **不是「删断言换绿」**：实测它比原地板**更严**——注入 `state: 'modelled'`（拼写错；
    // 旧地板看不见它，因为 `missing`/`extra`/`brokenAnchor` 都不认这个值）⇒ 旧版 2 红、新版 **3 红**
    // （精确红在本行：四态计数之和必须等于源键数）。
    expect(modeled + deferred + outOfScope + r.unhandled.length, '四态必须是源键集的一个划分').toBe(r.sourceKeys.length)
  })
})

describe('scanCaliberTriggers（判据 15：游戏语义口径必须挂 ⟳复核）', () => {
  /** 造一个最小仓库：一个带 @fact 的源文件 */
  const fixture = (body: string) => {
    const root = mkdtempSync(join(tmpdir(), 'cal-'))
    mkdirSync(join(root, 'src/core'), { recursive: true })
    writeFileSync(join(root, 'src/core/x.ts'), body)
    return root
  }
  /** 同上，但可指定落点（2026-09-14：工程元口径豁免要看锚文件位，需要在 src/utils、scripts 下落 @fact） */
  const fixtureAt = (dir: string, body: string) => {
    const root = mkdtempSync(join(tmpdir(), 'cal-'))
    mkdirSync(join(root, dir), { recursive: true })
    writeFileSync(join(root, dir, 'x.ts'), body)
    return root
  }
  const FACT = '// @fact engine:damage/乘区顺序 口径: 顺序 = 代码顺序 | 据 实测@2026-09-01 | 锚 src/core/x.ts#f | 信 确认'

  it('★ 游戏语义口径缺触发器 = 红面（missing）', () => {
    const root = fixture([FACT, 'export function f() {}'].join('\n'))
    const r = scanCaliberTriggers(root)
    expect(r.game).toHaveLength(1)
    expect(r.missing.map(m => m.subject)).toEqual(['engine:damage/乘区顺序'])
  })

  it('★ 紧邻下一行挂 ⟳复核 即绿（触发器的合法写法）', () => {
    const root = fixture([
      FACT,
      '// ⟳复核: 下个大版本后重对乘区顺序 | 到期 2026-12-31',
      'export function f() {}',
    ].join('\n'))
    const r = scanCaliberTriggers(root)
    expect(r.missing).toEqual([])
    expect(r.withTrigger).toHaveLength(1)
  })

  it('写在 @fact 行尾也认（同一行两种位置都合法）', () => {
    const root = fixture([FACT + ' ⟳复核: 复核乘区 | 到期 2026-12-31', 'export function f() {}'].join('\n'))
    expect(scanCaliberTriggers(root).missing).toEqual([])
  })

  it('只有 ⟳复核 没有到期日 = 缺（到期日才是机器判据，缺了就永远不提醒）', () => {
    const root = fixture([FACT, '// ⟳复核: 以后再看看', 'export function f() {}'].join('\n'))
    expect(scanCaliberTriggers(root).missing).toHaveLength(1)
  })

  it('★ 工程元口径豁免（engine:guards / engine:zc / ui: / utils/）——它们的复核靠守卫红', () => {
    // 2026-09-14 修（T15 审计 #10）：豁免从「只看 subject 前缀」收紧为「前缀 **且** 锚文件在工程位
    // （scripts/ / docs/ / src/utils/）」。原口径下**游戏口径只要把 subject 写成 `ui:…` 就整条逃逸**
    // （实测 game=0 / missing=0，既不红也不进清单）。故本 fixture 把工程元口径的 @fact 写在 `src/utils/`，
    // 逃逸样本另立一例（下一条）。
    const root = fixtureAt('src/utils', [
      '// @fact engine:guards/自指豁免 口径: 扫描器自身含被扫模式属自指 | 据 实测@2026-09-01',
      '// @fact utils/format/localized 口径: nullish 链取值 | 据 终态核对@2026-09-12',
      'export function f() {}',
    ].join('\n'))
    expect(scanCaliberTriggers(root).game).toEqual([])
  })

  it('★ 工程前缀 + 游戏代码 = 不豁免（前缀是可逃逸白名单，必须配锚文件位）', () => {
    // 逃逸形态：subject 写 `ui:` 前缀但锚在 src/core（游戏代码）⇒ 仍按游戏口径要求触发器
    const root = fixtureAt('src/core', [
      '// @fact ui:agent/1561风华上限 口径: 上限 135 | 据 实测@2026-09-01',
      'export function f() {}',
    ].join('\n'))
    const r = scanCaliberTriggers(root)
    expect(r.game.map(g => g.subject)).toEqual(['ui:agent/1561风华上限'])
    expect(r.missing).toHaveLength(1)
  })

  it('★ 无工程前缀、锚在 scripts = 仍算游戏口径（前缀才是豁免入口，文件位不是）', () => {
    const root = fixtureAt('scripts', [
      '// @fact engine:x/y 口径: z | 据 实测@2026-09-01',
      'export const a = 1',
    ].join('\n'))
    expect(scanCaliberTriggers(root).missing).toHaveLength(1)
  })

  it('非口径/映射种类不强制（未建模/债/决 不挂日期 —— 债有自己的 DEBT_REGISTRY 到期动作）', () => {
    const root = fixture([
      '// @fact agent:1411/c6 未建模: 蓄能炮弹不实现 | 据 用户@2026-08-30',
      '// @fact engine:zc/语法 决: 语法只在解析器定义 | 据 用户@2026-08-31',
      'export function f() {}',
    ].join('\n'))
    expect(scanCaliberTriggers(root).game).toEqual([])
  })

  it('★ 行尾追加 ⟳复核 不破坏 parseFactLine（解析器只认 据/验/锚/信 槽位）', () => {
    const line = FACT + ' ⟳复核: 复核乘区顺序 | 到期 2026-12-31'
    const f = parseFactLine(line.replace(/^\/\/ /, ''))
    expect(f).not.toBeNull()
    expect(f!.subject).toBe('engine:damage/乘区顺序')
    expect(f!.claim).toBe('顺序 = 代码顺序')
    expect(f!.provenance).toBe('实测@2026-09-01')
  })

  it('豁免清单补上触发器后必须销号（stale = 漏删即红，棘轮只减不增）', () => {
    const key = CALIBER_TRIGGER_ALLOWLIST[0]
    const r = scanCaliberTriggers()
    // 仓库现状：清单里的条目全部仍命中（stale 为空）——补完一条要同步删一行
    expect(r.stale).toEqual([])
    expect(CALIBER_TRIGGER_ALLOWLIST).toContain(key)
  })

  it('仓库现状：新增的游戏语义口径没有裸奔（missing 为空 = 存量已全部登记待补）', () => {
    const r = scanCaliberTriggers()
    expect(r.missing).toEqual([])
    expect(r.stale).toEqual([])
    // 恒等式：missing 为空 ⇔ 每条缺触发器的口径都在豁免清单里（漏登记一条即红 = 新增口径不许裸奔）。
    //
    // ⚠ **2026-09-18 round 21 夜 派活方核正**：原式是 `expect(r.game.length).toBeGreaterThanOrEqual(80)`
    // ——一条**绝对硬地板**。实测它把「正常还债」判成回归：给 `engine:轴内块数落地` 补上
    // `⟳复核` 触发器（= 销号一条豁免，**正是 burn-down 的设计目标**）后 `game` 80 → 79，
    // 该硬地板立刻红（实测 `expected 80 to be 79`，并连带 3 条下游断言红）。
    // 而 AGENTS 规则 10 明令「**基线是测量工具，不是开发否决权**…不得为了让它变绿而回退正确逻辑」，
    // 规则 17② 也把「度量口径纠正」排除在「只减不增」之外 ⇒ 这条地板与仓库自己的纪律冲突。
    // 改为钉**真正的不变量**（下面两条），并保留一条「两侧都非空」的空转防呆：
    //   ① `CALIBER_TRIGGER_ALLOWLIST.length === r.game.length` ⇔ 豁免面与缺口面**逐条对应**
    //      （漏登记一条新的裸奔口径 ⇒ `missing` 非空 ⇒ 上面已红；销号后漏删 ⇒ `stale` 非空 ⇒ 上面已红）；
    //   ② 两侧都必须非空，否则恒等式退化成 `0 === 0` 空转。
    // 注意：**新增裸奔口径仍被拦**（靠 `missing` + 本条恒等式），护栏没有变松——
    // 被移除的只是那条「不许还债」的绝对地板。
    expect(CALIBER_TRIGGER_ALLOWLIST.length).toBe(r.game.length)
    expect(r.game.length, '缺口面不应为空（否则上面的恒等式空转）').toBeGreaterThan(0)
    expect(r.withTrigger.length).toBeGreaterThanOrEqual(1)
  })

  it('★ 本轮新挂的触发器可被抓到（effectiveTime 的「无敌≠秽盾」= 判据 15 的首个真实用例）', () => {
    const r = scanCaliberTriggers()
    const hit = r.withTrigger.find(t => t.subject === 'engine:time/无敌≠秽盾')
    expect(hit, 'effectiveTime.ts 的 @fact engine:time/无敌≠秽盾 必须挂 ⟳复核').toBeTruthy()
    expect(hit!.file).toBe('src/core/effectiveTime.ts')
  })
})

describe('scanCaliberTriggerDue（判据 15 的逾期检查：代码侧 @fact 触发器）', () => {
  const fixture = (body: string) => {
    const root = mkdtempSync(join(tmpdir(), 'caldue-'))
    mkdirSync(join(root, 'src/core'), { recursive: true })
    writeFileSync(join(root, 'src/core/x.ts'), body)
    return root
  }
  const FACT = '// @fact engine:damage/乘区顺序 口径: 顺序 = 代码顺序 | 据 实测@2026-09-01 | 锚 src/core/x.ts#f | 信 确认'

  it('★ 到期日已过 = overdue（这是判据 15 原先完全不做的比对）', () => {
    const root = fixture([
      FACT,
      '// ⟳复核: 下个大版本后重对乘区顺序 | 到期 2020-01-01',
      'export function f() {}',
    ].join('\n'))
    const rows = scanCaliberTriggerDue(root, '2026-09-14')
    expect(rows).toHaveLength(1)
    expect(rows[0].overdue).toBe(true)
    expect(rows[0].subject).toBe('engine:damage/乘区顺序')
    expect(rows[0].due).toBe('2020-01-01')
  })

  it('未到期 = 不 overdue（日期比对是双向的，不是「有日期就算逾期」）', () => {
    const root = fixture([
      FACT,
      '// ⟳复核: 以后再看 | 到期 2099-12-31',
      'export function f() {}',
    ].join('\n'))
    expect(scanCaliberTriggerDue(root, '2026-09-14').map(r => r.overdue)).toEqual([false])
  })

  it('到期当天 = overdue（边界含当天，与 scanDocReviewTriggers 同口径）', () => {
    const root = fixture([FACT, '// ⟳复核: x | 到期 2026-09-14', 'export function f() {}'].join('\n'))
    expect(scanCaliberTriggerDue(root, '2026-09-14')[0].overdue).toBe(true)
  })

  it('行尾写法也被认（与 scanCaliberTriggers 同一处 near 口径）', () => {
    const root = fixture([FACT + ' ⟳复核: y | 到期 2020-01-01', 'export function f() {}'].join('\n'))
    expect(scanCaliberTriggerDue(root, '2026-09-14')).toHaveLength(1)
  })

  it('没有触发器的口径不进本表（它是「逾期检查」，不是「缺失检查」——缺失由判据 15 红面管）', () => {
    const root = fixture([FACT, 'export function f() {}'].join('\n'))
    expect(scanCaliberTriggerDue(root, '2026-09-14')).toEqual([])
  })

  it('仓库现状：1 条代码级触发器、当前零逾期（逾期时长由 zc drift 点名，只报不红）', () => {
    const rows = scanCaliberTriggerDue()
    expect(rows.length).toBeGreaterThanOrEqual(1)
    expect(rows.filter(r => r.overdue)).toEqual([])
    // 与判据 15 的 withTrigger 同源：有触发器 ⇔ 进本表（防止两条口径各算各的）
    expect(rows.length).toBe(scanCaliberTriggers().withTrigger.length)
  })
})

describe('scanManualDensity（判据 11：手册数字 id 密度棘轮，任务卡 2026-09-12）', () => {
  it('仓库现状：四份方法文档全部可测且在天花板内（超 = 判据红，本条 = 回归护栏本身）', () => {
    const d = scanManualDensity()
    expect(Object.keys(d).sort()).toEqual(Object.keys(MANUAL_DENSITY_CEILINGS).sort())
    for (const [file, v] of Object.entries(d)) {
      expect(v.density, file).not.toBeNull()
      expect(v.density!, `${file} 密度 ${v.density} 超天花板 ${v.ceiling}`).toBeLessThanOrEqual(v.ceiling)
    }
  })

  it('口径：按 \\b1\\d{3}\\b 命中次数计，排除 7 位 moveId / 5 位 prop / boss id；打包编年行按次数加权', () => {
    const root = mkdtempSync(join(tmpdir(), 'density-'))
    mkdirSync(join(root, 'docs'))
    // 每行一个用例：克拉蕾行 1 hit + 打包队名行 3 hits，其余行全部 0（边界排除验证）
    writeFileSync(join(root, 'docs/ENGINE_PIPELINE_GUIDE.md'), [
      '克拉蕾 1611 的口径',            // 1 hit
      'moveId 1611028 不吃倍率',       // 0（7 位连续数字，\b 不成立）
      '20101 暴击率突破 / 31201 精通',  // 0（5 位 prop id）
      'boss 40002 猎血清道夫',          // 0（boss id 不以 1 开头）
      'auto-1431-1481-1491 +39.4%',    // 3（打包编年行按次数计，这是口径的核心决定）
      '协议文字，不含任何 id',           // 0（分母摊薄 = 期望方向）
      '',                               // 尾行（split 产生，计入分母——口径稳定即可）
    ].join('\n'))
    const d = scanManualDensity(root)['docs/ENGINE_PIPELINE_GUIDE.md']
    expect(d.hits).toBe(4)
    expect(d.lines).toBe(7)
    expect(d.density).toBeCloseTo(4 / 7, 3)
    // 其余三份缺失 → density null（缺失不判红，与判据 10 同风格）
    expect(scanManualDensity(root)['docs/AGENT_RECORDING_SOP.md'].density).toBeNull()
  })

  it('burn-down：「手册 §4 超标条目」度量 id 已接进 zc（漏接 measure 会静默 NaN → 点名失效）', () => {
    // 2026-10-30 换尺（审计 P1/B-2）：旧条目「手册 §4 行数」（frozen === target）+ 硬断言 `cur <= frozen`
    // 在**惩罚规则 16③ 要求的行为**——实测 1099 → 1205（坑 57~61 + 实修二例，全是证据句/否决记录、
    // 0 条逐日对账）却判红；且 checkGuards.test.ts 被 test-ring 排除在 core 之外（58s）⇒ 红了 4 天
    // 没人看见。新尺量**单条超预算的条数**（判据 34）：§4 总行数降级为读数（只要求可测）。
    const e = RATCHET_BURNDOWN.find(x => x.id === '手册 §4 超标条目')
    expect(e).toBeDefined()
    expect(e!.file).toContain('docs/ENGINE_PIPELINE_GUIDE.md')
    expect(e!.target).toBeLessThanOrEqual(e!.frozen)
    const cur = countGuideSection4Lines()
    expect(Number.isFinite(cur)).toBe(true)   // 读数：不再是红线（旧尺的红线就是这一行）
    const report = scanGuideEntries(process.cwd())
    expect(report.found).toBe(true)
    expect(guideEntryBudgetProblems(report)).toEqual([])
    // 双向锁：登记清单 ⇔ 实测超标条目（漏销号 / 漏登记都红，与其它基线常量同款）
    expect(report.overBudget.length).toBe(e!.frozen)
    expect(GUIDE_ENTRY_OVERBUDGET_ALLOWLIST.length).toBe(e!.frozen)
    // 达标时必须结算登记表（frozen 同步下调到实测），否则条目会挂着旧 frozen 显示「已完成」。
    // ⚠ 旧尺的验收标准是「加 1 行否决记录 ⇒ 必红」；新尺是「加 1 行否决记录 ⇒ **不红**」
    //   （见下面 scanGuideEntries 那组用例），这是换尺的全部意义。
    if (report.overBudget.length <= e!.target) expect(e!.frozen).toBe(report.overBudget.length)
    // zc.mjs measured 映射以 id 为键（rule 11：口径实现在 lib/guide-entry-budget.mjs，zc 只注入）。
    // 只查「该 id 出现在 measure 映射里」（存在性），不断言 measure 的具体表达式——
    // 后者是共模面（T15 审计 #12）：实现换个等价写法就假红，实现真错了也照样假绿。
    const src = readFileSync(join(process.cwd(), 'scripts/zc.mjs'), 'utf8')
    expect(src).toContain(`'${e!.id}'`)
  })
})

describe('scanGuideEntries / guideEntryBudgetProblems（判据 34：手册 §4 条目预算，2026-10-30 换尺）', () => {
  /** 造一份 ENGINE_PIPELINE_GUIDE 夹具（只有 §4 的内容可变） */
  const writeFixture = (section4: string[], allowlist: { key: string; max: number; why: string }[] = []) => {
    const root = mkdtempSync(join(tmpdir(), 'guide34-'))
    mkdirSync(join(root, 'docs'))
    writeFileSync(join(root, 'docs/ENGINE_PIPELINE_GUIDE.md'), [
      '# GUIDE', '## 3. 地图', 'x', '## 4. 常见坑（实测踩过）', ...section4, '## 5. 验收命令', 'y', '',
    ].join('\n'))
    return scanGuideEntries(root, allowlist)
  }
  /** 合规夹具：51 条 × 16 行 = 816 行 ⇒ 过反空洞下限，且每条都 ≤ 40 行 */
  const compliant = () => {
    const out: string[] = []
    for (let i = 1; i <= 51; i++) {
      out.push(`${i}. **坑 ${i}**：`)
      out.push('   **症状**：x', '   **根因**：y', '   **判据**：z')
      for (let k = 0; k < 12; k++) out.push('   证据句 ' + k)
    }
    return out
  }

  it('正控：合规夹具 ⇒ 零问题、条目数与 §4 行数过下限（判据不是恒红）', () => {
    const r = writeFixture(compliant())
    expect(r.found).toBe(true)
    expect(r.entryCount).toBe(51)
    expect(r.entryCount).toBeGreaterThanOrEqual(GUIDE_ENTRY_MIN_COUNT)
    // 窗口含 `## 4.` 表头行（与 countGuideSection4Lines 同一口径）⇒ 51×16 + 1 = 817
    expect(r.sectionLines).toBe(817)
    expect(r.sectionLines).toBeGreaterThanOrEqual(GUIDE_SECTION_MIN_LINES)
    expect(r.overBudget).toEqual([])
    expect(guideEntryBudgetProblems(r)).toEqual([])
  })

  it('★验收（审计卡 B-2）：给某条补 2 行否决记录 ⇒ **不红**（旧尺下同一动作必红）', () => {
    const s4 = compliant()
    s4.splice(3, 0, '   **否决记录**：❌「只堵套利不做配平」⇒ 实测掉回 12,526,917（−5.9%）',
      '   **否决记录**：❌「自由口径 + 封顶」⇒ 掩盖跳变，不同队伍的真实收益被同一上限压平')
    const r = writeFixture(s4)
    expect(r.entryCount).toBe(51)
    expect(r.sectionLines).toBe(819)
    expect(guideEntryBudgetProblems(r)).toEqual([])
  })

  it('新增超标条目 ⇒ 红并点名；登记在册且在 max 内 ⇒ 绿；涨过登记 max ⇒ 又红', () => {
    const s4 = compliant()
    s4.push(`52. **新坑**：`)
    for (let k = 0; k < 44; k++) s4.push('   证据句 ' + k)         // 共 45 行 > 40
    const over = writeFixture(s4)
    expect(over.newOverBudget.map(e => e.key)).toEqual(['#52'])
    const problems = guideEntryBudgetProblems(over)
    expect(problems.length).toBe(1)
    expect(problems[0]).toContain('#52')
    expect(problems[0]).toContain(String(GUIDE_ENTRY_MAX_LINES))
    // 登记后（max = 45 = 实测）⇒ 不红；再涨 3 行 ⇒ 「挂账条目也只许变短」
    const allow = [{ key: '#52', max: 45, why: '测试夹具' }]
    expect(guideEntryBudgetProblems(writeFixture(s4, allow))).toEqual([])
    const grown = [...s4, '   证据句 x', '   证据句 y', '   证据句 z']
    const g = writeFixture(grown, allow)
    expect(g.overMaxRegistered.map(e => e.key)).toEqual(['#52'])
    expect(guideEntryBudgetProblems(g)[0]).toContain('只许变短')
  })

  it('登记表腐烂三态：条目已合规（要销号）/ key 不存在（要订正）/ 覆盖了合规条目', () => {
    const stale = writeFixture(compliant(), [{ key: '#1', max: 20, why: '早已拆薄' }])
    expect(stale.staleAllowlist.map(a => a.key)).toEqual(['#1'])
    expect(guideEntryBudgetProblems(stale)[0]).toContain('销号')
    const missing = writeFixture(compliant(), [{ key: '#999', max: 60, why: '条目改名了' }])
    expect(missing.missingAllowlist.map(a => a.key)).toEqual(['#999'])
    expect(guideEntryBudgetProblems(missing)[0]).toContain('订正 key')
  })

  it('编年史形态：§4 内「行首日期」行超过上限即红（上限 1 = 实测存量那 1 条是列表续行）', () => {
    const one = compliant()
    one.splice(5, 0, '2026-10-30 今天又踩了一个坑，逐日对账如下')
    expect(guideEntryBudgetProblems(writeFixture(one))).toEqual([])
    const two = compliant()
    two.splice(5, 0, '2026-10-30 今天又踩了一个坑', '2026-10-31 明天再对一次账')
    const problems = guideEntryBudgetProblems(writeFixture(two))
    expect(problems.length).toBe(1)
    expect(problems[0]).toContain('编年叙事')
  })

  it('反空洞下限：扫描面塌陷 / 找不到 §4 都红（扫描器失明不许伪装成干净）', () => {
    const tiny = writeFixture(['1. **坑 1**：', '   x'])
    const problems = guideEntryBudgetProblems(tiny)
    expect(problems.some(p => p.includes('行 < 下限'))).toBe(true)
    expect(problems.some(p => p.includes('条 < 下限'))).toBe(true)
    const empty = scanGuideEntries(mkdtempSync(join(tmpdir(), 'guide34-none-')))
    expect(empty.found).toBe(false)
    expect(guideEntryBudgetProblems(empty)[0]).toContain('扫不到')
  })

  it('编号回退的行算子项，不另起条目（坑 61 的 1./2./3. 先例：否则 58 行会被切成 4 条）', () => {
    const s4 = compliant()
    s4.splice(1, 0, '   修法三条：', '   1. 默认只出全 01', '   2. 勾贪婪才多档', '   3. 逐槽锁定')
    const r = writeFixture(s4)
    expect(r.entryCount).toBe(51)
    expect(r.entries.map(e => e.key)).toContain('#1')
  })
})

describe('scanDocReviewTriggers（手册复核触发器，任务卡第 5 步：只报不红）', () => {
  it('抓「⟳复核: … | 到期 …」并按今天判逾期；容忍全角管道', () => {
    const root = mkdtempSync(join(tmpdir(), 'trig-'))
    mkdirSync(join(root, 'docs'))
    writeFileSync(join(root, 'docs/ENGINE_PIPELINE_GUIDE.md'), [
      '19. 坑标题',
      '    ⟳复核: 正式服上线后重对数字 | 到期 2026-10-01',
      '    ⟳复核: 重构完成后确认口径仍成立 ｜ 到期 2099-01-01',
      '    普通行没有触发器',
      '',
    ].join('\n'))
    const rows = scanDocReviewTriggers(root, '2026-09-12')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({ due: '2026-10-01', overdue: false, line: 2 })
    expect(rows[1]).toMatchObject({ due: '2099-01-01', overdue: false })
    expect(scanDocReviewTriggers(root, '2026-10-02')[0].overdue).toBe(true)
  })
  it('仓库现状：每条触发器都能被抓到（写了没被抓 = 格式错，静默失效）', () => {
    let marked = 0
    for (const rel of Object.keys(MANUAL_DENSITY_CEILINGS)) {
      try {
        for (const ln of readFileSync(join(process.cwd(), rel), 'utf8').split('\n')) {
          // 计数 = 带真日期的触发器行；§4 开头的约定说明行（示例占位 `<YYYY-MM-DD>`）不算账
          if (/⟳复核/.test(ln) && /到期\s*\d{4}-\d{2}-\d{2}/.test(ln)) marked++
        }
      } catch { /* 文档缺失由扫描器容忍 */ }
    }
    const found = scanDocReviewTriggers().length
    expect(found).toBeGreaterThanOrEqual(3)  // 坑 19/27/38 三条示范标记
    expect(found).toBe(marked)               // 可解析数 == 挂账数（漏一条 = 挂了个假账）
  })
})
