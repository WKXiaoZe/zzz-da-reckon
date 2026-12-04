/** 判据 14：死通道扫描与豁免 burn-down。完整迁移自 checkGuards.test.ts，测试主体逐字保留。 */

import { describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  RATCHET_BURNDOWN,
  DEAD_CHANNEL_ALLOWLIST,
  scanDeadOptionalProps,
  scanReadOnlyOptionalProps,
  scanDtsDrift,
  extractRuntimeExports,
  applyDeadChannelAllowlist,
  countDeadChannelWorkload,
  stripStringLiterals,
  stripCommentsAndStrings,
} from '../../../scripts/check-guards.mjs'

describe('scanDeadOptionalProps（判据 14-A：goldLevel 模式）', () => {
  /** 造一个最小 src 树；files = { '<rel>': content } */
  const fixture = (files: Record<string, string>) => {
    const root = mkdtempSync(join(tmpdir(), 'dead-'))
    for (const [rel, content] of Object.entries(files)) {
      mkdirSync(join(root, rel, '..'), { recursive: true })
      writeFileSync(join(root, rel), content)
    }
    return root
  }

  it('★ 零读零写 = 死（goldLevel 的形态：声明了、类型可选、没人传）', () => {
    const root = fixture({
      'src/composables/x.ts': [
        'export interface Opts {',
        '  goldLevel?: number',
        '  used?: number',
        '}',
        'export function f(o: Opts) { return o.used ?? 0 }',
      ].join('\n'),
    })
    const dead = scanDeadOptionalProps(root)
    expect(dead.map(d => d.name)).toEqual(['goldLevel'])
    // key 用 file+name（**不含行号**）：行号在文件一被编辑就漂，清单会变成一次性消耗品
    expect(dead[0].key).toBe('A|src/composables/x.ts goldLevel')
  })

  it('写入点算活（`goldLevel:` 出现在别处 = 有人传）', () => {
    const root = fixture({
      'src/composables/x.ts': ['export interface Opts {', '  goldLevel?: number', '}'].join('\n'),
      'src/composables/caller.ts': 'const o: Opts = { goldLevel: 3 }',
    })
    expect(scanDeadOptionalProps(root)).toEqual([])
  })

  it('读取点算活（`.goldLevel` 被读 = 通道在用）', () => {
    const root = fixture({
      'src/composables/x.ts': ['export interface Opts {', '  goldLevel?: number', '}'].join('\n'),
      'src/composables/caller.ts': 'const n = opts.goldLevel ?? 0',
    })
    expect(scanDeadOptionalProps(root)).toEqual([])
  })

  it('声明行自身不计写入（否则每个声明都自证活着 = 判据永远绿）', () => {
    const root = fixture({
      'src/core/y.ts': ['export interface Opts {', '  lonely?: string', '}'].join('\n'),
    })
    expect(scanDeadOptionalProps(root).map(d => d.name)).toEqual(['lonely'])
  })

  it('测试文件里的引用也算活（测试专用字段不是死通道）', () => {
    const root = fixture({
      'src/core/y.ts': ['export interface Opts {', '  onlyInTests?: string', '}'].join('\n'),
      'src/core/__tests__/y.test.ts': 'const o: Opts = { onlyInTests: "x" }',
    })
    expect(scanDeadOptionalProps(root)).toEqual([])
  })

  // 2026-09-15：本判据上线以来最贵的一次假阳性（实测 3 条活通道被判死）。
  // 原先 reRead 只认 `.name` / `??` / 解构 ⇒ 形参位置传参与裸标识符真值判断都不算读。
  describe('★ 裸标识符读必须算读（2026-09-15 修假阳性：活通道被判死）', () => {
    const DECL = ['export interface Opts {', '  moduleInputRows?: string[]', '}'].join('\n')

    it('形参位置传参（`f(a, b, moduleInputRows)`）= 读 —— coverageMap 的真实形态', () => {
      const root = fixture({
        'src/core/x.ts': DECL,
        'src/core/caller.ts': 'export function g(o: Opts) { return h(1, 2, o.moduleInputRows) }',
      })
      expect(scanDeadOptionalProps(root)).toEqual([])
      // 更狠的形态：**裸标识符**位置实参（coverageMap 在 panel.ts:280 就是这样传的）
      const root2 = fixture({
        'src/core/x.ts': DECL,
        'src/core/caller.ts': 'export function g(moduleInputRows: string[]) { return h(1, 2, moduleInputRows) }',
      })
      expect(
        scanDeadOptionalProps(root2).map(d => d.name),
        '裸标识符位置实参被当成零读 —— 活通道会被记成死债（本判据最坏的失效方向）',
      ).toEqual([])
    })

    it('可选链读（`moduleInputRows?.length`）= 读 —— buff.ts:777 的真实形态', () => {
      const root = fixture({
        'src/core/x.ts': DECL,
        'src/core/caller.ts': 'export function g(moduleInputRows?: string[]) { return moduleInputRows?.length ?? 0 }',
      })
      expect(scanDeadOptionalProps(root)).toEqual([])
    })

    it('裸标识符真值判断 / .length / .push = 读 —— helpers.ts:958-960 的真实形态', () => {
      const root = fixture({
        'src/core/x.ts': DECL,
        'src/core/caller.ts': [
          'export function g(moduleInputRows?: string[], rows: string[] = []) {',
          '  if (moduleInputRows) {',
          '    moduleInputRows.length = 0',
          '    moduleInputRows.push(...rows)',
          '  }',
          '}',
        ].join('\n'),
      })
      expect(scanDeadOptionalProps(root)).toEqual([])
    })

    it('三元真值判断（`x ? a : b`）算读，但对象字面量键（`x: v`）仍算写不算读', () => {
      const ternary = fixture({
        'src/core/x.ts': DECL,
        'src/core/caller.ts': 'export function g(moduleInputRows?: string[]) { return moduleInputRows ? 1 : 0 }',
      })
      expect(scanDeadOptionalProps(ternary)).toEqual([])
      // 反向面：只有 `name: value`（写）而无任何读 ⇒ 仍应判活（写也是接线），但绝不能因「写了」
      // 就把声明行自身算成写；下面这条同时验证 select 之类**同名但纯写入**不误伤
      const writeOnly = fixture({
        'src/core/x.ts': DECL,
        'src/core/caller.ts': 'export const o: Opts = { moduleInputRows: [] }',
      })
      expect(scanDeadOptionalProps(writeOnly)).toEqual([])
    })

    it('真死通道仍然报（修假阳性不能把判据改成永不红）', () => {
      const root = fixture({
        'src/core/x.ts': DECL,
        'src/core/other.ts': 'export const unrelated = 1',
      })
      expect(scanDeadOptionalProps(root).map(d => d.name)).toEqual(['moduleInputRows'])
    })
  })
})

describe('scanReadOnlyOptionalProps（判据 14-B：invincibleTime 模式）', () => {
  const fixture = (files: Record<string, string>) => {
    const root = mkdtempSync(join(tmpdir(), 'ro-'))
    for (const [rel, content] of Object.entries(files)) {
      mkdirSync(join(root, rel, '..'), { recursive: true })
      writeFileSync(join(root, rel), content)
    }
    return root
  }

  it('★ 只读不写 = 通道空转（实现读 `?? 默认`，全仓零写入点）', () => {
    const root = fixture({
      'src/core/effectiveTime.ts': [
        'interface Cfg {',
        '  invincibleTime?: number',
        '}',
        'export function t(c: Cfg) { return 180 - (c.invincibleTime ?? 0) }',
      ].join('\n'),
    })
    const ro = scanReadOnlyOptionalProps(root)
    expect(ro.map(d => d.name)).toEqual(['invincibleTime'])
    expect(ro[0].reads).toBeGreaterThan(0)
    expect(ro[0].writes).toBe(0)
  })

  it('有写入点 = 不是空转（数据面给了值）', () => {
    const root = fixture({
      'src/core/x.ts': [
        'interface Cfg {',
        '  invincibleTime?: number',
        '}',
        'export function t(c: Cfg) { return c.invincibleTime ?? 0 }',
      ].join('\n'),
      'src/stores/s.ts': 'const cfg = { invincibleTime: 24 }',
    })
    expect(scanReadOnlyOptionalProps(root)).toEqual([])
  })

  // 2026-09-15 实测缺陷（false-red 面）：写入检测原式 `\.name\s*=(?!=)` **只认简单赋值**，
  // 不认复合赋值 `??=`/`||=`/`&&=`。实测事故：自由对比工作台的 `FreeCompareSeries.downgrades?`
  // 明明在 engine.ts:346 用 `(out[si].downgrades ??= [])` 写入，却被判 `writes=0` 打成
  // 「只读不写死通道」——**扫描器把已接上的通道报成死的**，比漏报更危险（会逼人去登记假豁免）。
  // 修复方向 = 补识别复合赋值（而非登记豁免）：实测该修复只清掉这 1 条误报、不动其余任何条目。
  it('★ 复合赋值也算写入（`??=` / `||=` / `&&=` 不是死通道）', () => {
    const root = fixture({
      'src/core/x.ts': [
        'interface Cfg {',
        '  downgrades?: string[]',
        '}',
        'export function t(c: Cfg) { return c.downgrades ?? [] }',
      ].join('\n'),
      'src/composables/w.ts': 'const list = (obj.downgrades ??= []); list.push("a")',
    })
    expect(scanReadOnlyOptionalProps(root), '??= 写入必须被认出来').toEqual([])
  })

  // 2026-09-15 实测缺陷（第二个假阳性）：写判定原先只在 `.ts/.vue` 语料里找 `name:`，
  // 于是**由 JSON 供给的字段**一律被判「只读不写」。实测事故：`stunAxisPresets` 的
  // chapter / guarantee 被判死通道，而数据就在 `src/data/stunAxisPresets/*.json`
  // （`"chapter": 0/1`，且测试逐条断言）。与判据 10 同族：数值的唯一事实源常在 JSON 而非 TS。
  it('★ JSON 数据面供给也算写入（数据驱动的可选字段不是死通道）', () => {
    const root = fixture({
      'src/data/presets.ts': [
        'export interface AxisPreset {',
        '  chapter?: number',
        '  guarantee?: { stun?: number }',
        '}',
        'export function pick(p: AxisPreset) { return p.chapter === undefined || p.chapter === 0 }',
      ].join('\n'),
      'src/data/axis/0章.json': '{ "id": "p1", "chapter": 0 }',
      'src/data/axis/1章.json': '{ "id": "p2", "chapter": 1, "guarantee": { "stun": 2 } }',
    })
    const ro = scanReadOnlyOptionalProps(root)
    expect(
      ro.map(d => d.name),
      'JSON 里给了值的字段被判「只读不写」—— 数据驱动的通道会被误记成空转',
    ).toEqual([])
  })

  it('JSON 里也没有的字段仍是死通道（修假阳性不能把判据改成永不红）', () => {
    const root = fixture({
      'src/data/presets.ts': [
        'export interface AxisPreset {',
        '  neverFilled?: number',
        '}',
        'export function pick(p: AxisPreset) { return p.neverFilled ?? 0 }',
      ].join('\n'),
      'src/data/axis/0章.json': '{ "id": "p1", "chapter": 0 }',
    })
    expect(scanReadOnlyOptionalProps(root).map(d => d.name)).toEqual(['neverFilled'])
  })

  // 2026-09-15 实测缺陷（第三个假阳性）：`{ …, zeroEnergyRow }` 的**对象简写**是写，
  // 但写判定 `reWrite` 要求冒号 ⇒ 简写被判「零写入」。实测事故：`multiplierCoefficients.ts:164`
  // 的 `zeroEnergyRow,` 是真写（:146 计算 → :149 打标 → :299 消费），却被记成只读不写。
  describe('★ 对象字面量简写也算写入（`{ … , name }` 形态）', () => {
    const DECL = ['export interface Unit {', '  zeroEnergyRow?: boolean', '}'].join('\n')

    it('跨行对象字面量里的简写 = 写（真实形态：units.push({ … , zeroEnergyRow, })）', () => {
      const root = fixture({
        'src/composables/m.ts': DECL,
        'src/composables/w.ts': [
          'export function g(units: Unit[], zeroEnergyRow: boolean) {',
          '  units.push({',
          '    moveId: "1",',
          '    zeroEnergyRow,',
          '  })',
          '}',
        ].join('\n'),
      })
      expect(scanReadOnlyOptionalProps(root)).toEqual([])
    })

    it('⚠ 函数实参（`Math.max(minGain, x)`）**不算**写 —— 否则真死通道被洗白', () => {
      // 这是本修复第一版的真实 bug：把 `f(minGain, …)` 当成对象简写 ⇒ 只读字段被判「有写入」
      // 而退出死通道集合（判据最坏的失效方向）。
      const root = fixture({
        'src/composables/l.ts': ['export interface O {', '  minGain?: number', '}'].join('\n'),
        'src/composables/u.ts': [
          'export function g(opts: O, base: number) {',
          '  const minGain = opts.minGain ?? 0',
          '  return Math.max(minGain, base)',
          '}',
        ].join('\n'),
      })
      expect(
        scanReadOnlyOptionalProps(root).map(d => d.name),
        '函数实参被误判成对象简写 ⇒ 真死通道消失',
      ).toEqual(['minGain'])
    })
  })

  it('零读零写不进 B 段（那是 A 段的判据，两段不重叠）', () => {
    const root = fixture({
      'src/core/x.ts': ['interface Cfg {', '  nobody?: number', '}'].join('\n'),
    })
    expect(scanReadOnlyOptionalProps(root)).toEqual([])
    expect(scanDeadOptionalProps(root).map(d => d.name)).toEqual(['nobody'])
  })

  // 2026-09-14 实测缺陷（false-green 面）：判据按**字段名文本**计数，
  // 于是「夹具里的示例串」也能当写入点。实测事故：并行车道新增 deadChannelLs.test.ts 里
  // 一行 `{ resistances: {} }` 的构造输入，让判据 14-B 当场 10→9（真实死通道
  // `B|src/composables/runArchiveImport.ts resistances` 被抹掉，反而报「豁免过期」而红）。
  // ⇒ 计数前必须去字符串字面量 + 注释（stripCommentsAndStrings）。
  it('★ 字符串字面量里的 `name:` 不算写入点（夹具串不该抹掉真实死通道）', () => {
    const root = fixture({
      'src/composables/runArchiveImport.ts': [
        'export interface ArchiveRoom {',
        '  resistances?: string[]',
        '}',
        'export function f(r: ArchiveRoom) { return Object.keys(r.resistances ?? {}).length }',
      ].join('\n'),
      // 测试夹具：这里的 `resistances: {}` 是**构造输入的字面量串**，不是写入点。
      // ⚠ 夹具串本身必须用单引号包（不能用嵌套模板串）——嵌套反引号会把去串正则的边界打乱。
      'src/composables/__tests__/fixture.test.ts': 'const src = \'export const enemy = { resistances: {} }\'\n',
    })
    const ro = scanReadOnlyOptionalProps(root)
    expect(ro.map(d => d.name)).toEqual(['resistances'])
    expect(ro[0].writes).toBe(0)
  })

  it('单引号/双引号串里的 `name:` 同样不算写入点', () => {
    const root = fixture({
      'src/core/x.ts': ['interface Cfg {', '  invincibleTime?: number', '}',
        'export function t(c: Cfg) { return c.invincibleTime ?? 0 }'].join('\n'),
      'src/core/helper.ts': "export const doc = 'invincibleTime: 24'\nexport const doc2 = \"invincibleTime: 30\"\n",
    })
    expect(scanReadOnlyOptionalProps(root).map(d => d.name)).toEqual(['invincibleTime'])
  })

  it('真写入点（对象字面量键）仍然算活——去字符串没有把判据去瘫', () => {
    const root = fixture({
      'src/core/x.ts': ['interface Cfg {', '  invincibleTime?: number', '}',
        'export function t(c: Cfg) { return c.invincibleTime ?? 0 }'].join('\n'),
      'src/core/real.ts': 'const cfg: Cfg = { invincibleTime: 24 }',
    })
    expect(scanReadOnlyOptionalProps(root)).toEqual([])
  })

  it('stripStringLiterals：模板串/单双引号串被抹平，代码本体不动', () => {
    expect(stripStringLiterals('const a = `x: 1`; const b = \'y: 2\'; const c = "z: 3"; const d = { k: 4 }'))
      .toBe('const a = ``; const b = \'\'; const c = ""; const d = { k: 4 }')
    // 转义引号不误伤
    expect(stripStringLiterals("const s = 'it\\'s: fine'")).toBe("const s = ''")
  })

  // T15 对抗审计的 #1 发现（本轮实测复核属实，同日修复）：注释里的 `name:` 同样算写入点 ⇒
  // **一条 TODO 注释就能把真死通道洗白**。这是唯一会因日常写 TODO 而静默失效的形态。
  it('★ 注释里的 `name:` 不算写入点（TODO 注释不该把真死通道洗白）', () => {
    const root = fixture({
      'src/core/effectiveTime.ts': [
        'interface Cfg {',
        '  blockSeconds?: number',
        '}',
        'export function t(c: Cfg) { return c.blockSeconds ?? 0 }',
      ].join('\n'),
      'src/core/notes.ts': [
        '// TODO: blockSeconds: 待接 frontBlockSeconds（这条注释曾把真死通道洗白）',
        '/* blockSeconds: 旧口径，保留兼容 */',
        'export const keep = 1',
      ].join('\n'),
    })
    const ro = scanReadOnlyOptionalProps(root)
    expect(ro.map(d => d.name)).toEqual(['blockSeconds'])
    expect(ro[0].writes).toBe(0)
  })

  // CC-95：函数**位置形参** `x?: T,` 的写入是调用点的位置实参，按名计数恒 0 ⇒ 必误报；须跳过。
  // 反向：同文件的接口可选属性、以及括号内**对象类型字面量**的属性（行不以 `,`/`)` 收尾）仍须照报。
  it('★ 函数形参 `x?: T,` 不算可选项；接口属性与括号内对象类型字面量属性照报', () => {
    const root = fixture({
      'src/core/effectiveTime.ts': [
        'export function f(',
        '  cd: number,',
        '  blockSeconds?: number,',
        '): number {',
        '  return blockSeconds ?? cd',
        '}',
        'interface Cfg {',
        '  deadProp?: number',
        '}',
        'export function g(c: Cfg, o: {',
        '  inParenProp?: number',
        '}) { return (c.deadProp ?? 0) + (o.inParenProp ?? 0) }',
      ].join('\n'),
    })
    expect(scanReadOnlyOptionalProps(root).map(d => d.name).sort()).toEqual(['deadProp', 'inParenProp'])
  })

  it('块注释/行注释被剥，但真写入点与代码本体不受影响', () => {
    const stripped = stripCommentsAndStrings([
      '// inc: 1',
      '/* inc: 2 */',
      'const url = "https://a.b/inc: x"',
      'const real = { inc: 3 }',
      'const ratio = a / b // 不是注释符号误伤：2/3',
    ].join('\n'))
    // 注释里 2 处 + 字符串里 1 处被剥掉 ⇒ 只剩真写入点那 1 处
    expect(stripped.match(/(^|[\s{,(])inc\s*:(?!:)/gm) ?? []).toHaveLength(1)
    expect(stripped).toContain('const real = { inc: 3 }')  // 真写入点保留
    expect(stripped).toContain('const ratio = a / b')      // `2/3` 不被当成行注释
  })

  it('stripCommentsAndStrings：先剥注释再去串（反序会把真代码吞掉）', () => {
    // 注释里出现单引号：若先按引号去串，这行的引号会把「串」开在错误位置，吞掉后半段代码
    const s = stripCommentsAndStrings("// 说明：'未闭合的引号\nconst keep = 1")
    expect(s).toContain('const keep = 1')
  })
})

describe('scanDtsDrift / extractRuntimeExports（判据 14-C：TS2305 模式）', () => {
  const fixture = (dtsName: string, dtsBody: string, mjsBody: string) => {
    const root = mkdtempSync(join(tmpdir(), 'dts-'))
    mkdirSync(join(root, 'scripts'), { recursive: true })
    writeFileSync(join(root, 'scripts', dtsName + '.d.mts'), dtsBody)
    writeFileSync(join(root, 'scripts', dtsName + '.mjs'), mjsBody)
    return root
  }

  it('★ 声明了但运行时没有 = TS2305（实测事故：CORE_ROLE_IMPORT_BASELINE）', () => {
    const root = fixture('m',
      'export declare const A: number\nexport declare const GHOST: number\n',
      'export const A = 1\n')
    const r = scanDtsDrift(root)
    expect(r.declaredNotExported.map(x => x.names[0])).toEqual(['GHOST'])
    expect(r.declaredNotExported[0].key).toBe('C|scripts/m.d.mts#GHOST')
  })

  it('★ 导出了但影子 API 没写 = TS 侧看不见（方向相反，同样报）', () => {
    const root = fixture('m',
      'export declare const A: number\n',
      'export const A = 1\nexport const UNDOCUMENTED = 2\n')
    const r = scanDtsDrift(root)
    expect(r.exportedNotDeclared.map(x => x.names[0])).toEqual(['UNDOCUMENTED'])
  })

  it('interface/type 是纯类型、不进运行时表 ⇒ 不算漂移', () => {
    const root = fixture('m',
      'export interface Opts { a: number }\nexport type T = string\nexport declare const A: number\n',
      'export const A = 1\n')
    const r = scanDtsDrift(root)
    expect(r.declaredNotExported).toEqual([])
    expect(r.exportedNotDeclared).toEqual([])
  })

  it('extractRuntimeExports 覆盖三种写法（声明 / export {} / re-export）', () => {
    expect(extractRuntimeExports([
      'export function f() {}',
      'export const A = 1',
      'export class C {}',
      'const x = 1, y = 2',
      'export { x, y as z }',
      "export { remote } from './other.mjs'",
      'export type OnlyType = string',
    ].join('\n'))).toEqual(['A', 'C', 'f', 'remote', 'x', 'z'])
  })

  // T15 审计 #11 发现（本轮修复）：`export * from './x.mjs'`（barrel 写法）原先不被识别
  // ⇒ 目标文件的所有具名导出会被整组误判成 `declared-not-exported` **假红**。
  // 实现改成带 resolver 递归解析目标文件（防环 + 越界/缺失记 ✗ 标记名而非静默）。
  it('★ export * from（barrel）递归解析目标导出（否则整组假红）', () => {
    const impl = ['export const A = 1', 'export function B() {}', 'export type T = string'].join('\n')
    const barrel = "export * from './impl.mjs'"
    const got = extractRuntimeExports(barrel, () => ({ source: impl, resolve: null }))
    expect(got).toEqual(['A', 'B'])
    // 不传 resolver = 旧行为（拿不到目标导出）——接口保留该降级路径，不抛错
    expect(extractRuntimeExports(barrel)).toEqual([])
  })

  it('★ barrel 目标缺失/越界 → 记 ✗ 标记名（判据变红，不静默当成「无导出」）', () => {
    const got = extractRuntimeExports("export * from './missing.mjs'", () => null)
    expect(got).toHaveLength(1)
    expect(got[0]).toContain('✗')
    expect(got[0]).toContain('missing.mjs')
  })

  it('★ barrel 自环不成死循环（visited 防环）', () => {
    const a = "export * from './a.mjs'"
    // 目标 = 自己：第一次进去后再解析同一文件应被 visited 拦下
    const got = extractRuntimeExports(a, () => ({ source: a, resolve: () => ({ source: '', resolve: null }) }))
    expect(Array.isArray(got)).toBe(true)
  })

  it('仓库现状：六对手写 .d.mts 零漂移（本判据上线时一次补齐 16 个漏声明）', () => {
    const r = scanDtsDrift()
    expect(r.pairs.length).toBeGreaterThanOrEqual(6)
    expect(r.declaredNotExported).toEqual([])
    expect(r.exportedNotDeclared).toEqual([])
  })
})

describe('applyDeadChannelAllowlist（判据 14 的豁免与 burn-down）', () => {
  it('★ stale 只在同一段内计算（A 段清单不被 B 段调用误报过期）', () => {
    // 实测踩过：三段合并跑时拿 global key 列表比单段命中集 → A 段 13 条全被误报 expired
    const a = applyDeadChannelAllowlist(scanDeadOptionalProps())
    const b = applyDeadChannelAllowlist(scanReadOnlyOptionalProps())
    expect(a.stale).toEqual([])
    expect(b.stale).toEqual([])
  })

  it('已登记条目进 allowlisted、不进 fresh', () => {
    const key = 'A|src/fixture.ts knob'
    const list = { [key]: { since: '2026-01-01', due: '2026-12-31', action: 'x', why: 'x' } }
    const r = applyDeadChannelAllowlist([{ key, file: 'src/fixture.ts', line: 1, name: 'knob' }], 'A', list)
    expect(r.fresh).toEqual([])
    expect(r.allowlisted).toHaveLength(1)
  })

  it('未登记的候选进 fresh（= 红面）', () => {
    const r = applyDeadChannelAllowlist([{ key: 'A|nope.ts ghost', file: 'nope.ts', line: 1, name: 'ghost' }])
    expect(r.fresh).toHaveLength(1)
  })

  // 2026-09-14 修（T15 审计 #5 发现）：原断言「空候选集不产生 stale」把**腐烂行为钉成了契约**——
  // 段被清干净 ⇒ 该段候选集为空 ⇒ 该段清单条目永久留存，且棘轮读数照常下降（候选没了自然 0）。
  // 「修好了但忘了销号」恰恰是本判据要抓的形态，却因为修好了而看不见。
  // 现改为：段集合取自**清单自身**，空候选集 ⇒ 全清单 stale（红）。
  it('★ 显式段 + 空候选集 = 该段清单全 stale（段清干净了就必须销号，否则永久留存）', () => {
    // 夹具清单自证（CC-95：仓库 A 段已清零，原先断言「仓库 A 段非空」随清偿必红）
    const e = { since: '2026-01-01', due: '2026-12-31', action: 'x', why: 'x' }
    const list = { 'A|src/a.ts x': e, 'A|src/b.ts y': e, 'B|src/c.ts z': e }
    expect(applyDeadChannelAllowlist([], 'A', list).stale).toEqual(['A|src/a.ts x', 'A|src/b.ts y'])
    // 仓库现状：A 段条目（若有）在空候选下同样全 stale
    const aKeys = Object.keys(DEAD_CHANNEL_ALLOWLIST).filter(k => k.startsWith('A|'))
    expect(applyDeadChannelAllowlist([], 'A').stale).toEqual(aKeys)
  })

  it('★ 段与段各查各的（B 段调用不会把 A 段清单误报过期）', () => {
    const e = { since: '2026-01-01', due: '2026-12-31', action: 'x', why: 'x' }
    const bKey = 'B|src/b.ts hit'
    const list = { 'A|src/a.ts skip': e, [bKey]: e, 'B|src/b.ts stale': e, 'C|src/c.ts skip': e }
    const r = applyDeadChannelAllowlist([{ key: bKey, file: 'src/b.ts', line: 1, name: 'hit' }], 'B', list)
    expect(r.stale).not.toContain(bKey)              // 本段命中 ⇒ 不过期
    expect(r.stale.every(k => k.startsWith('B|'))).toBe(true)   // 只查 B 段 ⇒ A/C 段不参与
    expect(r.stale.length).toBe(Object.keys(list).filter(k => k.startsWith('B|')).length - 1)
  })

  it('不传 segment 时退回旧行为（从候选推断；空候选 = 不查 stale）——只给旧调用方兜底', () => {
    expect(applyDeadChannelAllowlist([]).stale).toEqual([])
  })

  it('每条豁免都必须写 why（防「为绿而登记」把判据变成橡皮图章）', () => {
    for (const [k, v] of Object.entries(DEAD_CHANNEL_ALLOWLIST)) {
      expect(v.since, k).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(v.why, k).toBeTruthy()
    }
  })

  // T15 审计 #6 发现（本轮修复）：`due` 原先写的是**处置说明散文**（15 条全是中文），
  // 全仓零日期解析 ⇒ 这批冻结豁免**零到期压力**，只能靠有人主动补触发器才销号
  // —— 正是「冻结 = 永久豁免」要防的形态（与判据 15 的 `到期 YYYY-MM-DD` 形成对比，后者至少是机器可比的）。
  // 修法：`due` 收成 ISO 日期、散文改挂 `action`；本测试把口径钉死。
  it('★ 豁免的 due 必须是 ISO 日期、处置说明挂 action（防「散文 due = 零到期压力」）', () => {
    for (const [k, v] of Object.entries(DEAD_CHANNEL_ALLOWLIST)) {
      expect(v.due, `${k} 的 due 必须是 YYYY-MM-DD（散文请写 action）`).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(v.action, `${k} 必须写 action（怎么处置）`).toBeTruthy()
      expect(v.why, `${k} 必须写 why（怎么证明它是死的）`).toBeTruthy()
    }
  })

  it('★ 豁免的 due 与 RATCHET_BURNDOWN「死通道豁免清单」同源（两处日期不许各写各的）', () => {
    const bd = RATCHET_BURNDOWN.find(x => x.id === '死通道豁免清单')!
    const entries = Object.values(DEAD_CHANNEL_ALLOWLIST)
    const dues = new Set(entries.map(v => v.due))
    // 清单条目的到期日必须都落在该棘轮的 due 上；清单清零后无日期可漂移，非空时仍须唯一同源。
    expect(entries.every(v => v.due === bd.due)).toBe(true)
    expect([...dues]).toEqual(entries.length === 0 ? [] : [bd.due])
  })

  // T15 审计 #13 发现（本轮修复）：namesake 记录（`resistances`）的候选永远存在（reads 恒 > 0），
  // 永远不会 stale。把它算进 burn-down ⇒ 棘轮**永远还不完**（假「有存量」）；
  // 把它从清单删掉 ⇒ 判据又会对它误报 fresh。正解：留在清单、但不计工作量（kind:'namesake'）。
  it('★ namesake 记录不计入 burn-down 工作量（否则棘轮永远还不完）', () => {
    // 夹具清单自证（CC-95：仓库唯一的 namesake 样本 runArchiveImport.resistances 随字段删除而销号）
    const e = { since: '2026-01-01', due: '2026-12-31', action: 'x', why: 'x' }
    const list = { 'B|src/a.ts x': e, 'B|src/b.ts y': { ...e, kind: 'namesake' as const }, 'A|src/c.ts z': e }
    expect(countDeadChannelWorkload(list)).toBe(2)           // namesake 被排除
    // 仓库现状：workload = 非 namesake 条数
    const real = Object.values(DEAD_CHANNEL_ALLOWLIST).filter(v => v.kind !== 'namesake').length
    expect(countDeadChannelWorkload()).toBe(real)
  })

  it('★ 死通道棘轮的 frozen 等于 workload（不是 allowlist 总长）', () => {
    const bd = RATCHET_BURNDOWN.find(x => x.id === '死通道豁免清单')!
    expect(bd.frozen).toBe(countDeadChannelWorkload())
  })

  it('仓库现状：三类候选全部已登记（fresh 为空）', () => {
    const a = applyDeadChannelAllowlist(scanDeadOptionalProps())
    const b = applyDeadChannelAllowlist(scanReadOnlyOptionalProps())
    const d = scanDtsDrift()
    const c = applyDeadChannelAllowlist([...d.declaredNotExported, ...d.exportedNotDeclared])
    expect([...a.fresh, ...b.fresh, ...c.fresh]).toEqual([])
  })
})
