/**
 * 上下文打包器（scripts/zc-brief.mjs）的护栏。
 *
 * 为什么值得测：brief 的价值全在「命中率」和「不编造」两件事上——
 * ① 解析器错一格（表格行号、编号项跨行），出处就指错地方，比不给还糟；
 * ② 打分退化成「谁长谁赢」，检索就变成噪声；
 * ③ 没命中时必须大声承认（返回空 + 提示自己读决策树），绝不能凑一个看似合理的答案。
 */
import { describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import {
  buildBrief,
  cjkTokens,
  extractEntities,
  findHeadingLine,
  inferTier,
  parseMarkdownTables,
  parseNumberedItems,
  pickMainRun,
  scoreText,
  hasStrongOverlap,
} from '../../../scripts/zc-brief.mjs'

describe('中文分词与打分（没有空格，靠单字+二元组）', () => {
  it('二元组与拉丁标识符都收', () => {
    const t = cjkTokens('改滑块 useResourceCalc')
    expect(t.grams).toContain('滑块')
    expect(t.grams).toContain('滑')
    expect(t.latin).toContain('useresourcecalc')
  })

  it('相关文本得分显著高于无关文本', () => {
    const q = '滑块覆盖率不生效'
    const hit = scoreText(q, '加一个可调滑块：模块 settings 声明 + 覆盖率生效测试')
    const miss = scoreText(q, '数据管道：nanoka 爬虫导入 catalog 快照')
    expect(hit).toBeGreaterThan(miss * 3)
  })

  it('强命中只认二元组/拉丁词：中文单字撞车不算数', () => {
    expect(hasStrongOverlap('滑块不生效', '加一个可调滑块')).toBe(true)
    expect(hasStrongOverlap('给我讲个笑话', '加一个可调滑块')).toBe(false) // 只共享「个」「加」这类单字
    expect(hasStrongOverlap('改 useResourceCalc', '禁止往 useResourceCalc 加分支')).toBe(true)
  })

  it('长文本不靠体量刷分（开方衰减）', () => {
    const q = '失衡轴'
    const short = scoreText(q, '改失衡轴 → stunAxisPresets')
    const long = scoreText(q, '改失衡轴 → stunAxisPresets' + '无关内容'.repeat(200))
    expect(short).toBeGreaterThan(long)
  })
})

describe('markdown 解析（出处指错比不给更糟）', () => {
  const md = ['# 标题', '', '| 任务 | 改哪 |', '| --- | --- |', '| 录新角色 | src/specs |', '| 改乘区 | src/core/damage.ts |', '', '正文'].join('\n')

  it('表头/数据行分离，分隔行跳过，行号是 1-based 原始行号', () => {
    const [t] = parseMarkdownTables(md)
    expect(t.header).toEqual(['任务', '改哪'])
    expect(t.rows).toHaveLength(2)
    expect(t.rows[0].cells).toEqual(['录新角色', 'src/specs'])
    expect(t.rows[0].line).toBe(5) // 第 5 行
    expect(md.split('\n')[t.rows[0].line - 1]).toContain('录新角色')
  })

  it('编号清单：跨行正文并进同一条，遇标题收尾', () => {
    const list = ['1. **第一坑**：正文一', '   续行内容', '2. **第二坑**：正文二', '## 下一节', '3. 不该被吃进来'].join('\n')
    const items = parseNumberedItems(list)
    expect(items).toHaveLength(2)
    expect(items[0].title).toBe('第一坑')
    expect(items[0].body).toContain('续行内容')
    expect(items[1].n).toBe(2)
  })

  it('stopAtHeadingLevel=2：跨 `###` 小节继续，遇 `##` 同级标题才收尾', () => {
    const list = ['### 序言小清单', '1. **纪律一**', '2. **纪律二**', '### 坑表', '1. **坑一**', '2. **坑二**', '3. **坑三**', '## 下一大节', '4. **不该进来**'].join('\n')
    const items = parseNumberedItems(list, 1, { stopAtHeadingLevel: 2 })
    expect(items.map(i => i.title)).toEqual(['纪律一', '纪律二', '坑一', '坑二', '坑三'])
    // 缺省 = 任意标题即止（旧行为），小节里的 `###` 会把清单截断
    expect(parseNumberedItems(list).map(i => i.title)).toEqual(['纪律一', '纪律二'])
  })

  it('pickMainRun 取最长连续编号串：小节序言的子清单不得顶掉主清单', () => {
    const mk = (n: number) => ({ n, title: 't' + n, body: 'b', line: n })
    expect(pickMainRun([mk(1), mk(2), mk(1), mk(2), mk(3), mk(4)]).map(x => x.n)).toEqual([1, 2, 3, 4])
    expect(pickMainRun([])).toEqual([])
  })

  it('§4 坑表真的可达（2026-09-14 回归锁：旧解析器一遇 `###` 就 break ⇒ 40 条坑静默归零）', () => {
    const md = readFileSync('docs/ENGINE_PIPELINE_GUIDE.md', 'utf8')
    const start = findHeadingLine(md, /常见坑/)
    expect(start).toBeGreaterThan(0)
    const items = pickMainRun(parseNumberedItems(md.split('\n').slice(start).join('\n'), 1, { stopAtHeadingLevel: 2 }))
    expect(items.length).toBeGreaterThanOrEqual(30)
    expect(items[0].n).toBe(1)
    expect(items.map(i => i.title).join(' ')).toMatch(/moveId/) // 坑 4 一类必须在结果集里
  })

  it('findHeadingLine 只认标题行', () => {
    expect(findHeadingLine(md, /标题/)).toBe(1)
    expect(findHeadingLine(md, /不存在/)).toBe(0)
  })
})

describe('档位与实体抽取', () => {
  it('档位三档', () => {
    expect(inferTier('改个文案')).toBe('fast')
    expect(inferTier('排查命座不生效')).toBe('full')
    expect(inferTier('批量迁移测试到 harness')).toBe('loop')
  })

  it('实体：agentId / moveId / setting / 路径各归各', () => {
    const e = extractEntities('派派 1281 的 1281014 行与 piper.momentumCoverage 滑块，改 src/mechanics/agents/piper.ts')
    expect(e.agentIds).toContain('1281')
    expect(e.moveIds).toContain('1281014')
    expect(e.settings).toContain('piper.momentumCoverage')
    expect(e.paths).toContain('src/mechanics/agents/piper.ts')
  })
})

describe('仓库级：真实任务描述能命中该读的那几行', () => {
  it('「加滑块」命中决策树的滑块行 + 生效测试要求', () => {
    const b = buildBrief('给爱丽丝加一个覆盖率滑块')
    expect(b.where.length).toBeGreaterThan(0)
    expect(b.where.map(w => w.task + w.to).join(' ')).toMatch(/滑块/)
    expect(b.where.map(w => w.to).join(' ')).toMatch(/生效测试/)
  })

  it('「改乘区」命中 damage.ts', () => {
    const b = buildBrief('改伤害乘区顺序')
    expect(b.where.map(w => w.to).join(' ')).toContain('damage.ts')
  })

  it('「滑块不生效」命中根因表与坑表（排查类任务的价值全在这两张表）', () => {
    const b = buildBrief('覆盖率滑块改了结果不变')
    expect(b.causes.length).toBeGreaterThan(0)
    expect(b.causes.map(c => c.symptom).join(' ')).toMatch(/滑块|不变/)
    expect(b.pits.length).toBeGreaterThan(0)
    // 命中的必须是**真坑**（坑 1 = 面板滑块拿不到 settings），不是小节里顺带的编号句子
    expect(b.pits.map(p => p.title).join(' ')).toMatch(/滑块|settings/)
  })

  it('每条命中都带可跳转的出处（文件:行），且行号真的指到那一行', () => {
    const b = buildBrief('录新角色 补机制')
    for (const w of b.where) expect(w.at).toMatch(/^[\w/.-]+\.md:\d+$/)
    for (const r of b.rules) expect(r.at).toMatch(/^AGENTS\.md:\d+$/)
  })

  it('无关任务不硬凑：决策树命不中就返回空（调用方据此提示自己读 §4）', () => {
    const b = buildBrief('给我讲个笑话')
    expect(b.where).toHaveLength(0)
  })
})

describe('CLI 原文证据（导航与证据独立）', () => {
  const cli = (q: string, ...flags: string[]) => execFileSync(process.execPath, ['scripts/zc.mjs', 'brief', q, ...flags], { encoding: 'utf8' })
  it.each([
    ['异常精通字段', [['GAME_TERM_TO_CODE_FIELD', '异常精通提升 X 点', 'anomalyProficiency'], ['DAMAGE_MULTIPLIER_STRUCTURE', 'anomalyProficiency', '乘区=异常结算']]],
    ['anomalyProficiency', [['GAME_TERM_TO_CODE_FIELD', '异常精通提升 X 点', 'anomalyProficiency']]],
    ['异常精通与异常掌控字段', [['GAME_TERM_TO_CODE_FIELD', '异常精通提升 X 点', 'anomalyProficiency'], ['GAME_TERM_TO_CODE_FIELD', '异常掌控提升 X 点', 'anomalyMastery']]],
    ['“异常精通”和“异常掌控”各对应哪个字段？能互换吗？', [['GAME_TERM_TO_CODE_FIELD', '异常精通提升 X 点', 'anomalyProficiency'], ['GAME_TERM_TO_CODE_FIELD', '异常掌控提升 X 点', 'anomalyMastery']]],
    ['覆盖率怎么录', [['MECHANIC_PATTERNS', '可调滑块暴露假设', '生效测试']]],
    ['怎么录覆盖率？', [['MECHANIC_PATTERNS', '可调滑块暴露假设', '生效测试']]],
    ['占比怎么录', [['MECHANIC_PATTERNS', '可调滑块暴露假设', '生效测试']]],
    ['iceBreakCritRate', [['DAMAGE_MULTIPLIER_STRUCTURE', 'iceBreakCritRate', '内部技术字段（非官方术语）']]],
  ] as const)('%s：终端与 JSON 均给解释，指针确实落在原文', (q, expected) => {
    const text = cli(q)
    const rows: { at: string; text: string }[] = JSON.parse(cli(q, '--json')).data.evidence
    expect(rows.length).toBeLessThanOrEqual(3)
    for (const [doc, key, explanation] of expected) {
      const hit = rows.find(r => r.at.startsWith('docs/' + doc + '.md:') && r.text.includes(key) && r.text.includes(explanation))
      expect(hit).toBeDefined()
      expect(text).toContain(hit!.text)
      expect(text).toContain(hit!.at)
      const [file, line] = hit!.at.split(':')
      const source = readFileSync(file, 'utf8').split('\n')[Number(line) - 1]
      expect(source).toContain(key)
      expect(source).toContain(explanation)
    }
  })
  it.each([
    ['碎冰爆伤', 'iceBreakCritDmg', '异常暴击伤害专属增量'],
    ['碎冰暴击伤害', 'iceBreakCritDmg', '异常暴击伤害专属增量'],
    ['碎冰暴击率', 'iceBreakCritRate', '异常暴击率专属增量'],
    ['核对「碎冰异常暴伤」是哪个字段？', 'iceBreakCritDmg', '异常暴击伤害专属增量'],
    ['固定伤害值对应哪个字段？', 'flatDamageBonus', '不被技能倍率放大'],
    ['贯穿力百分比', 'sheerForcePct', '贯穿力百分比输入'],
  ] as const)('%s：只返回对应的结构定义，终端与 JSON 共用证据指针', (q, key, meaning) => {
    const { data, next } = JSON.parse(cli(q, '--json'))
    const rows: { at: string; text: string }[] = data.evidence
    expect(data.readOnly).toBe(true)
    expect(next).toMatch(/^先读【原文证据】/)
    expect(next).not.toMatch(/claim/)
    expect(rows).toHaveLength(1)
    const [row] = rows
    expect(row.at).toMatch(/^docs\/DAMAGE_MULTIPLIER_STRUCTURE\.md:\d+$/)
    expect(row.text).toContain('内部技术字段（非官方术语）')
    expect(row.text).toContain(key)
    expect(row.text).toContain(meaning)
    const [file, line] = row.at.split(':')
    const source = readFileSync(file, 'utf8').split('\n')[Number(line) - 1]
    expect(source).toContain(key)
    expect(source).toContain(meaning)
    const text = cli(q)
    expect(text).not.toMatch(/【改哪】|【收工验收】|zc\.mjs claim/)
    expect(text).toContain(row.text)
    expect(text).toContain(row.at)
  })

  it('裸「碎冰暴击」同时列出两个候选并提醒按暴击率/暴击伤害区分', () => {
    const q = '碎冰暴击'
    const { data, next } = JSON.parse(cli(q, '--json'))
    const rows: { at: string; text: string }[] = data.evidence
    expect(data.readOnly).toBe(true)
    expect(next).toMatch(/^先读【原文证据】/)
    expect(next).not.toMatch(/claim/)
    expect(rows).toHaveLength(2)
    const text = cli(q)
    expect(text).not.toMatch(/【改哪】|【收工验收】|zc\.mjs claim/)
    for (const [i, row] of rows.entries()) {
      const key = ['iceBreakCritRate', 'iceBreakCritDmg'][i]
      expect(row.text).toContain('请区分暴击率与暴击伤害')
      expect(row.text).toContain(key)
      const [file, line] = row.at.split(':')
      expect(readFileSync(file, 'utf8').split('\n')[Number(line) - 1]).toContain(key)
      expect(text).toContain(row.text)
      expect(text).toContain(row.at)
    }
    expect(buildBrief(q, { topN: 1 }).evidence).toEqual([])
  })

  it.each([
    '给我讲个笑话', '量子香蕉字段', 'anomalyProficiencyTypo', '天气覆盖率怎么录', '怎么录天气覆盖率？', '异常精通与量子香蕉字段',
    '增伤', '贯穿', '碎冰', '暴击', '碎冰暴击提升', '碎冰爆伤与量子香蕉字段', '碎冰暴击和量子香蕉字段', '碎冰暴击／量子香蕉字段',
    '核对碎冰爆伤后修复', '碎冰爆伤是什么字段？量子香蕉呢？',
  ])('%s：不匹配部分词或通用问法', q => {
    expect(buildBrief(q).evidence).toEqual([])
    expect(cli(q)).not.toContain('【原文证据】')
  })
})

describe('结构来源表漂移：同定义不猜字段', () => {
  const rate = '冰/碎冰机制的异常暴击率专属增量'
  const dmg = '冰/碎冰机制的异常暴击伤害专属增量'
  const doc = 'docs/DAMAGE_MULTIPLIER_STRUCTURE.md'

  function withTable(rows: [string, string][], check: (root: string) => void) {
    const root = mkdtempSync(join(tmpdir(), 'zc-brief-'))
    try {
      mkdirSync(join(root, 'docs'))
      writeFileSync(join(root, doc), [
        '| 代码键 | 来源类别 | 真实中文/来源 |',
        '|---|---|---|',
        ...rows.map(([field, definition], i) => `| \`${field}\` | 结构 | 内部技术字段（非官方术语）：${definition}；来源=fixture-${i + 1} |`),
      ].join('\n'))
      check(root)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  }

  it('同一定义指向不同字段时保持只读并拒绝映射，不返回首行或半份证据', () => {
    withTable([['iceBreakCritRate', rate], ['iceBreakCritDmg', dmg], ['otherCritDmg', dmg], ['iceBreakCritDmg', dmg]], root => {
      for (const query of ['碎冰暴击伤害', '碎冰暴击', '碎冰暴击率与碎冰暴击伤害']) {
        const brief = buildBrief(query, { root, topN: 3 })
        expect(brief.readOnly).toBe(true)
        expect(brief.evidence).toEqual([])
      }
      expect(buildBrief('碎冰暴击率', { root, topN: 1 }).evidence).toEqual([
        expect.objectContaining({ at: `${doc}:3`, text: expect.stringContaining('`iceBreakCritRate`') }),
      ])
    })
  })

  it('同一字段的两行来源可合并，不占两份证据预算', () => {
    withTable([['iceBreakCritDmg', dmg], ['iceBreakCritDmg', dmg]], root => {
      const brief = buildBrief('碎冰暴击伤害', { root, topN: 1 })
      expect(brief.readOnly).toBe(true)
      expect(brief.evidence).toEqual([expect.objectContaining({
        at: `${doc}:3`, text: expect.stringContaining('`iceBreakCritDmg`'),
      })])
    })
  })

  it('四个有据字段能各自命中，组合查询只在预算能展示全部时返回', () => {
    withTable([
      ['iceBreakCritRate', rate], ['iceBreakCritDmg', dmg],
      ['flatDamageBonus', '固定伤害值'], ['sheerForcePct', '贯穿力百分比输入'],
    ], root => {
      const query = '碎冰暴击与固定伤害值与贯穿力百分比'
      const brief = buildBrief(query, { root, topN: 4 })
      expect(brief.readOnly).toBe(true)
      expect(brief.evidence).toEqual([
        expect.objectContaining({ at: `${doc}:3`, text: expect.stringMatching(/^歧义：.*`iceBreakCritRate`/) }),
        expect.objectContaining({ at: `${doc}:4`, text: expect.stringMatching(/^歧义：.*`iceBreakCritDmg`/) }),
        expect.objectContaining({ at: `${doc}:5`, text: expect.stringContaining('`flatDamageBonus`') }),
        expect.objectContaining({ at: `${doc}:6`, text: expect.stringContaining('`sheerForcePct`') }),
      ])
      const limited = buildBrief(query, { root, topN: 3 })
      expect(limited.readOnly).toBe(true)
      expect(limited.evidence).toEqual([])
    })
  })
})

describe('首条精度金标（真实任务：相关首条或明确未命中）', () => {
  it('问字段后还要求修复租约锁，保留写任务路由', () => {
    const q = '核对碎冰爆伤对应哪个字段？然后修 zc 的租约锁'
    const result = JSON.parse(execFileSync(process.execPath, ['scripts/zc.mjs', 'brief', q, '--json'], { encoding: 'utf8' }))
    expect(result.data.readOnly).toBe(false)
    expect(result.data.evidence).toEqual([])
    expect(result.next).toBe('node scripts/zc.mjs claim scripts/zc.mjs')
  })

  const cases: Array<[string, RegExp | null]> = [
    ['拆分 2144 行设计令牌检查器', null],
    ['优化开发流程', null],
    ['继续当agent工程师 优化开发流程', null],
    ['修 zc 的租约锁', /共享工作区状态.*租约/],
    ['优化角色自动理解', /优化角色自动理解.*原文录入流程.*证据契约/],
    ['保存测试服旧版角色', /保存测试服旧版角色/],
    ['给新角色录机制', /录新角色.*补机制/],
    ['改难度曲线', /改难度曲线.*伤害-难度图型/],
    ['PositionCompare 太慢', null],
    ['给爱丽丝加一个覆盖率滑块', /加一个可调滑块/],
    ['改伤害乘区顺序', /改伤害公式.*乘区/],
    ['改面板计算与转模', /改面板计算.*转模/],
    ['改失衡轴时间轴', /改失衡轴时间轴.*捏轴操作栏/],
    ['改 Boss 预设默认值', /改 Boss 预设默认值/],
    ['CSV', /跨页分析长表.*CSV/],
    ['改 spec', /改 spec.*JSON 数据/],
    ['Boss', /改音擎.*敌人.*Boss/],
    ['buff', /buff.*命座没生效/],
    ['catalog', /招式回能读哪条 catalog 行/],
  ]

  it.each(cases)('%s', (query, expected) => {
    const b = buildBrief(query)
    if (expected === null) expect(b.where).toHaveLength(0)
    else expect(b.where[0]?.task).toMatch(expected)
  })

  it.each([
    '优化开发流程',
    '继续当agent工程师 优化开发流程',
    '优化 agent 工作流',
    '优化 Agent 工作流',
    '优化 AGENT 工作流',
  ])('%s：泛用动作和身份不派发具体文件', query => {
    const { data, next } = JSON.parse(execFileSync(process.execPath, ['scripts/zc.mjs', 'brief', query, '--json'], { encoding: 'utf8' }))
    expect(data.where).toEqual([])
    expect(next).toContain('claim <目标文件>')
  })

  it.each([
    ['优化原文录入流程', 'record-agent.mjs'],
    ['保存测试服旧版角色', 'snapshot-agent.mjs'],
    ['snapshot-agent.mjs', 'snapshot-agent.mjs'],
    ['record-agent.mjs', 'record-agent.mjs'],
    ['snapshot-agent', 'snapshot-agent.mjs'],
    ['record-agent', 'record-agent.mjs'],
  ])('%s：具体对象保留 CLI 派工', (query, script) => {
    const { next } = JSON.parse(execFileSync(process.execPath, ['scripts/zc.mjs', 'brief', query, '--json'], { encoding: 'utf8' }))
    expect(next).toBe(`node scripts/zc.mjs claim scripts/${script}`)
  })

  it.each(['snapshot-agent.ts', 'record-agent.vue', 'filmEconomy.json'])('%s：显式错误扩展名不得猜文件', query => {
    expect(buildBrief(query).where).toEqual([])
  })

  it('低置信 CLI 大声未命中，claim 只给占位；JSON 字段保持原结构', () => {
    const query = '拆分 2144 行设计令牌检查器'
    const text = execFileSync(process.execPath, ['scripts/zc.mjs', 'brief', query], { encoding: 'utf8' })
    expect(text).toContain('决策树未命中，去读 docs/ARCHITECTURE.md §4')
    expect(text).toContain('node scripts/zc.mjs claim <目标文件>')
    expect(text).not.toContain('claim public/static/boss-presets.json')

    const json = JSON.parse(execFileSync(process.execPath, ['scripts/zc.mjs', 'brief', query, '--json'], { encoding: 'utf8' }))
    expect(json.data.where).toEqual([])
    expect(Object.keys(json.data)).toEqual(expect.arrayContaining([
      'query', 'tier', 'entities', 'rules', 'where', 'pits', 'causes', 'counts', 'entityFacts', 'verify',
    ]))
    expect(json.next).toContain('claim <目标文件>')
  })

  it.each([
    ['录入新角色并补机制', /^先读 docs\/AGENT_RECORDING_SOP\.md §0\.5.*过 plan 后再实现/],
    ['异常掌控对应哪个字段？', /^先读【原文证据】/],
  ] as const)('%s：JSON next先指向证据，不派发实现文件', (query, expected) => {
    const { next } = JSON.parse(execFileSync(process.execPath, ['scripts/zc.mjs', 'brief', query, '--json'], { encoding: 'utf8' }))
    expect(next).toMatch(expected)
    expect(next).not.toMatch(/\bclaim\b/)
  })

  it.each([
    ['核对音擎默认归属、已有推荐和历史 v1', [], /ENTITY_CARDS/],
    ['属性贡献账同名不同槽矩阵格下钻', [], /git grep/],
    ['修 zc 的租约锁', ['--read-only'], /git grep/],
  ] as const)('%s：查证不派发写任务', (query, flags, hint) => {
    const args = ['scripts/zc.mjs', 'brief', query, ...flags]
    const result = JSON.parse(execFileSync(process.execPath, [...args, '--json'], { encoding: 'utf8' }))
    expect(result.data.where).toEqual([])
    expect(result.next).toMatch(hint)
    expect(execFileSync(process.execPath, args, { encoding: 'utf8' })).not.toMatch(/【改哪】|【收工验收】|zc\.mjs claim/)
  })

  it('只读 API 保留真实字段证据，声明同步暴露读写意图', () => {
 const brief = buildBrief('查证异常精通字段', { readOnly: true })
 const readOnly: boolean = brief.readOnly
 expect(readOnly).toBe(true)
 expect(brief.evidence.some(row => row.text.includes('anomalyProficiency'))).toBe(true)
 })

 it('核对后修复仍走写任务，选项前后均可显式覆盖', () => {
 const q = '核对后修复 zc 的租约锁'
 const run = (...args: string[]) => JSON.parse(execFileSync(process.execPath, ['scripts/zc.mjs', 'brief', ...args, '--json'], { encoding: 'utf8' }))
 expect(run(q).next).toBe('node scripts/zc.mjs claim scripts/zc.mjs')
 const before = run('--read-only', q)
 expect(before).toEqual(run(q, '--read-only'))
 expect(before.data.readOnly).toBe(true)
 expect(before.data.where).toEqual([])
 expect(before.next).not.toMatch(/claim/)
 })

 it('高置信 CLI 才给真实 claim，且不漏掉 mjs 目标', () => {
    const text = execFileSync(process.execPath, ['scripts/zc.mjs', 'brief', '修 zc 的租约锁'], { encoding: 'utf8' })
    expect(text).toContain('→ node scripts/zc.mjs claim scripts/zc.mjs')
    expect(text).not.toContain('claim <目标文件>')
  })
})