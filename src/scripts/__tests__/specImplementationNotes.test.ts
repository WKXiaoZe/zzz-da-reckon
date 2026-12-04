import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { auditSpecImplementationNotes, hasDeclaration, hasSpecImplementationFailures, implementationRefs } from '../../../scripts/lib/spec-implementation-notes.mjs'

const roots: string[] = []
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'spec-implementation-'))
  roots.push(root)
  mkdirSync(join(root, 'src/specs/agents'), { recursive: true })
  mkdirSync(join(root, 'src/mechanics/agents'), { recursive: true })
  writeFileSync(join(root, 'src/mechanics/agents/foo.ts'), 'export function applyFoo() { return 1 }\nexport const VALUE = 1\n')
  writeFileSync(join(root, 'src/mechanics/agents/caller.ts'), 'export function run() { return applyFoo() }\n')
  writeFileSync(join(root, 'src/mechanics/agents/comment.ts'), '// export function ghost() {}\nconst text = "ghost"\n')
  const notes = [
    '实现位置：src/mechanics/agents/foo.ts#applyFoo',
    '实现位置：src/mechanics/agents/ghost.ts#applyFoo',
    '实现位置：src/mechanics/agents/foo.ts#missing',
    '实现位置：src/mechanics/agents/caller.ts#applyFoo',
    '实现位置：src/mechanics/agents/comment.ts#ghost',
    '实现位置：teammate-buffs 7条',
    '实现位置：src/mechanics/agents/foo.ts',
  ]
  writeFileSync(join(root, 'src/specs/agents/9999.json'), JSON.stringify({ agentIds: ['9999'], notes, nested: [{ note: notes[0] }] }))
  return root
}
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

describe('spec 实现位置静态审计', () => {
  it('提取明确引用且只把缺文件/缺声明列为失败', () => {
    expect(implementationRefs('实现位置：src/x/a.ts#foo + scripts/a.mjs#bar；裸 foo.ts#weak')).toEqual([
      { path: 'src/x/a.ts', symbol: 'foo' }, { path: 'scripts/a.mjs', symbol: 'bar' },
    ])
    const result = auditSpecImplementationNotes(fixture())
    expect(result.summary).toMatchObject({ specFiles: 1, notes: 8, references: 7, resolved: 3, weak: 1, missingFile: 1, missingSymbol: 3 })
    expect(hasSpecImplementationFailures(result.items)).toBe(true)
    expect(hasSpecImplementationFailures(result.items.filter(item => item.status === 'weak'))).toBe(false)
  })

  it('调用点、注释与字符串都不是声明，常量与对象键是声明', () => {
    expect(hasDeclaration('const x = { foo: 1 }; interface Bar {}', 'foo')).toBe(true)
    expect(hasDeclaration('const x = { foo: 1 }; interface Bar {}', 'Bar')).toBe(true)
    expect(hasDeclaration('foo(); // function ghost(){}', 'foo')).toBe(false)
    expect(hasDeclaration('// const ghost=1', 'ghost')).toBe(false)
  })
})
