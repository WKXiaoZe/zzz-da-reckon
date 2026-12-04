/** catalog / raw 数据对账与反空洞护栏。完整迁移自 checkGuards.test.ts，测试主体逐字保留。 */

import { describe, expect, it } from 'vitest'
import {
  readdirSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  CORE_ROLE_SCAN_MIN_FILES,
  scanCoreRoleFields,
  scanCoreRoleInfix,
  ROLE_MODULE_DEP_BASELINE,
  ROLE_MODULE_DEP_MIN_FILES,
  scanRoleModuleValueDeps,
  ROOT,
  AGENT_BRANCH_MIN_FILES,
  CORE_ROLE_IMPORT_BASELINE,
  CORE_ROLE_IMPORT_MIN_FILES,
  EXHIBITION_LAYER_IMPORT_BASELINE,
  EXHIBITION_LAYER_MIN_FILES,
  listAgentBranchFiles,
  scanExhibitionLayerImports,
  scanCoreRoleImports,
  auditCatalogLevel60,
  auditMoveElementsAgainstRaw,
  LEVEL60_MIN_COMPARED,
  AUTHORED_FACTS_MIN_SCANNED,
  rawSourceMissingVerdict,
  level60Verdict,
  moveElementVerdict,
  authoredFactsVerdict,
} from '../../../scripts/check-guards.mjs'
import { auditAuthoredFacts } from '../../../scripts/zc.mjs'

describe('auditCatalogLevel60（判据 10：catalog ↔ raw 对账）', () => {
  // 2026-09-12 事故（坑 40）：导入脚本漏加满级突破加成 → 20 个角色的暴击被落成了
  // 全库通用裸基值 5/50。因为「大家都一样」肉眼不可见、也不让任何测试变红，必须靠机器对账。
  it('仓库现状：零差异（同源断言，与判据 10 用同一个 detector）', () => {
    const r = auditCatalogLevel60()!
    expect(r.violations).toEqual([])
    expect(r.compared).toBeGreaterThan(0)
    // 度量面必须含暴击两字段（漏任一条 = 事故可复发而不被拦）
    expect(r.fieldNames).toEqual(expect.arrayContaining(['critRate', 'critDmg']))
    // 容差/对照组（atkBase）不进判据——否则历史舍入噪声会长期挂红，逼人为变绿乱改口径
    expect(r.fieldNames).not.toContain('atkBase')
  })

  it('只比对有 raw 源的角色；无 raw / 无该字段的不算违规（防误报）', () => {
    const r = auditCatalogLevel60()!
    // 全库 62 角色里只有约 47 个有 raw；若把无 raw 的当违规，这里会瞬间爆炸
    const rawCount = readdirSync(join(process.cwd(), 'data/raw/nanoka_missing/full'))
      .filter((f: string) => /^\d+\.json$/.test(f)).length
    // 上限 = 有 raw 的角色 × 字段数（energyRegen 等规则对无数据角色会返回 undefined 跳过，
    // 故实际 compared ≤ 上限——断言「不超上限」而非硬编码总数，加规则时不必改数字）
    expect(r.compared).toBeGreaterThan(0)
    expect(r.compared).toBeLessThanOrEqual(rawCount * r.fieldNames.length)
    // 真正要防的误报：无 raw 的角色绝不能出现在违规里
    expect(r.violations).toEqual([])
  })
})

describe('auditMoveElementsAgainstRaw（判据 18：招式伤害属性 ↔ nanoka raw 散文对账）', () => {
  it('仓库现状：零差异（同源断言，防招式伤害属性静默改回/退化）', () => {
    const r = auditMoveElementsAgainstRaw()!
    expect(r.violations).toEqual([])
    expect(r.scannedMoves).toBeGreaterThan(1000)
  })
})

describe('反空洞下限 + git 工作区 raw 缺失判红（判据 6 / 10 / 18 的「仪器坏了」面）', () => {
  // 为什么要有这一组：三条判据原先都把「扫描面塌了」读成绿（目录缺失 ⇒ null ⇒ ok:true；
  // 规则表空 ⇒ compared 0 却零违规）——读数与真干净一模一样。下面把「真干净」与「扫不到」分开。
  const mkFixtureRoot = (withGit: boolean, gitAsFile = false): string => {
    const root = mkdtempSync(join(tmpdir(), 'guard-floor-'))
    if (withGit) {
      if (gitAsFile) writeFileSync(join(root, '.git'), 'gitdir: /somewhere/.git/worktrees/x\n')
      else mkdirSync(join(root, '.git'))
    }
    return root
  }

  it('rawSourceMissingVerdict：有 .git（目录）= red；无 .git = skip（非 git 环境降级）', () => {
    const withGitDir = mkFixtureRoot(true)
    const withGitFile = mkFixtureRoot(true, true)
    const noGit = mkFixtureRoot(false)
    expect(rawSourceMissingVerdict(withGitDir)).toBe('red')
    // worktree 的 .git 是文件——必须同样判 red（只认目录会漏掉 worktree）
    expect(rawSourceMissingVerdict(withGitFile)).toBe('red')
    expect(rawSourceMissingVerdict(noGit)).toBe('skip')
  })

  it('判据 10 null 分支：git 工作区内 raw 缺失 ⇒ 判红（不是「跳过」绿）', () => {
    const gitRoot = mkFixtureRoot(true)
    const v = level60Verdict(null, gitRoot)
    expect(v.ok).toBe(false)
    expect(v.name).toContain('raw 目录缺失')
    // 非 git 环境（zip 解包）⇒ 保持原「跳过」绿（与 catalogDirtyVsHead 同一降级口径）
    const zipRoot = mkFixtureRoot(false)
    const skip = level60Verdict(null, zipRoot)
    expect(skip.ok).toBe(true)
    expect(skip.name).toContain('跳过')
  })

  it('判据 18 null 分支：git 工作区内 raw 缺失 ⇒ 判红；非 git ⇒ 跳过绿', () => {
    expect(moveElementVerdict(null, mkFixtureRoot(true)).ok).toBe(false)
    expect(moveElementVerdict(null, mkFixtureRoot(true)).name).toContain('raw 目录缺失')
    expect(moveElementVerdict(null, mkFixtureRoot(false)).ok).toBe(true)
    expect(moveElementVerdict(null, mkFixtureRoot(false)).name).toContain('跳过')
  })

  it('判据 10 下限：compared 349 红（合成 report），350 绿', () => {
    const mkReport = (compared: number) => ({ compared, violations: [], fieldNames: ['critRate', 'critDmg'] })
    const gitRoot = mkFixtureRoot(true)
    const red = level60Verdict(mkReport(LEVEL60_MIN_COMPARED - 1), gitRoot)
    expect(red.ok).toBe(false)
    expect(red.detail.join('\n')).toContain(`compared ${LEVEL60_MIN_COMPARED - 1} < ${LEVEL60_MIN_COMPARED}`)
    expect(level60Verdict(mkReport(LEVEL60_MIN_COMPARED), gitRoot).ok).toBe(true)
  })

  it('判据 6 下限：scanned 129 红，130 绿（violations 为空也不再假绿）', () => {
    const mkAudited = (scanned: number) => ({
      scanned: Array.from({ length: scanned }, (_, i) => ({ file: `f${i}.ts`, line: i + 1, raw: '@fact x', fact: {} })),
      violations: [] as { file: string; line: number; problem: string }[],
    })
    const red = authoredFactsVerdict(mkAudited(AUTHORED_FACTS_MIN_SCANNED - 1))
    expect(red.ok).toBe(false)
    expect(red.detail.join('\n')).toContain(`scanned ${AUTHORED_FACTS_MIN_SCANNED - 1} < ${AUTHORED_FACTS_MIN_SCANNED}`)
    expect(authoredFactsVerdict(mkAudited(AUTHORED_FACTS_MIN_SCANNED)).ok).toBe(true)
  })

  it('仓库现状：三条判据的判定都过下限（下限没定错）', () => {
    const lv60 = auditCatalogLevel60()!
    expect(lv60.compared).toBeGreaterThanOrEqual(LEVEL60_MIN_COMPARED)
    expect(level60Verdict(lv60, ROOT).ok).toBe(true)
    const authored = auditAuthoredFacts()
    expect(authored.scanned.length).toBeGreaterThanOrEqual(AUTHORED_FACTS_MIN_SCANNED)
    expect(authoredFactsVerdict(authored).ok).toBe(true)
  })

  // ───────────────────────────────────────────────────────────────────────────
  // 2026-10-06 补：**棘轮**的反空洞面（用户质询「count < frozen 凭什么是进步」后加）
  //
  // 棘轮只比对 `count === frozen`，于是扫描面塌陷（目录改名/搬家、git scope 变了）会让 count
  // 掉到 0 而判据照样绿；若 frozen > 0，判据还会红着说「是进步，把基线下调到 0」——照做 =
  // 永久关闭护栏。下面锁「扫不到 ≠ 干净」：空 root 下 scanned 必须触发下限。
  it('棘轮反空洞：空 root 扫不到任何文件 ⇒ scanned 为 0（会被下限拦）', () => {
    const empty = mkdtempSync(join(tmpdir(), 'ratchet-void-'))
    try {
      expect(scanExhibitionLayerImports(empty).scanned).toBe(0)
      expect(scanCoreRoleImports(empty).scanned).toBe(0)
      expect(scanRoleModuleValueDeps(empty).scanned).toBe(0)
    } finally {
      rmSync(empty, { recursive: true, force: true })
    }
  })

  it('棘轮反空洞：下限 > 0 且 ≤ 仓库实测（既不放过塌陷、也不误报正常树）', () => {
    // 下限必须 > 0，否则「扫到 0 个文件」仍会绿——那正是要拦的形态
    for (const floor of [AGENT_BRANCH_MIN_FILES, EXHIBITION_LAYER_MIN_FILES, CORE_ROLE_IMPORT_MIN_FILES,
      ROLE_MODULE_DEP_MIN_FILES, CORE_ROLE_SCAN_MIN_FILES]) {
      expect(floor).toBeGreaterThan(0)
    }
    // 下限不得高于实测，否则正常树也会假红
    expect(listAgentBranchFiles().length).toBeGreaterThanOrEqual(AGENT_BRANCH_MIN_FILES)
    expect(scanExhibitionLayerImports().scanned).toBeGreaterThanOrEqual(EXHIBITION_LAYER_MIN_FILES)
    expect(scanCoreRoleImports().scanned).toBeGreaterThanOrEqual(CORE_ROLE_IMPORT_MIN_FILES)
    expect(scanRoleModuleValueDeps().scanned).toBeGreaterThanOrEqual(ROLE_MODULE_DEP_MIN_FILES)
    expect(scanCoreRoleFields(ROOT)!.scanned).toBeGreaterThanOrEqual(CORE_ROLE_SCAN_MIN_FILES)
  })

  it('棘轮反空洞：仓库现状 6 条身份棘轮的 scanned 都过下限（下限没定错）', () => {
    const layer = scanExhibitionLayerImports()
    expect(layer.count).toBe(EXHIBITION_LAYER_IMPORT_BASELINE)
    expect(layer.scanned).toBeGreaterThanOrEqual(EXHIBITION_LAYER_MIN_FILES)
    const coreRole = scanCoreRoleImports()
    expect(coreRole.count).toBe(CORE_ROLE_IMPORT_BASELINE)
    expect(coreRole.scanned).toBeGreaterThanOrEqual(CORE_ROLE_IMPORT_MIN_FILES)
    const roleDeps = scanRoleModuleValueDeps()
    expect(roleDeps.count).toBe(ROLE_MODULE_DEP_BASELINE)
    expect(roleDeps.scanned).toBeGreaterThanOrEqual(ROLE_MODULE_DEP_MIN_FILES)
    expect(scanCoreRoleFields(ROOT)!.scanned).toBeGreaterThanOrEqual(CORE_ROLE_SCAN_MIN_FILES)
    expect(scanCoreRoleInfix(ROOT)!.scanned).toBeGreaterThanOrEqual(CORE_ROLE_SCAN_MIN_FILES)
  })
})
