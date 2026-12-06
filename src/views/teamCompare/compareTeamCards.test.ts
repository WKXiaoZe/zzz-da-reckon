import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('../../..', import.meta.url))
const read = (path: string) => readFileSync(root + path, 'utf8')
const templateText = (source: string) => source.split('<script setup')[0]!
  .split('<!--').map((part, index) => index === 0 ? part : part.slice(part.indexOf('-->') + 3)).join('')

describe('队伍对比：原始队伍与预选队伍卡片操作', () => {
  it('两类队伍使用同一卡片，原队复制走 copyConfigurations，删除只取消当前勾选', () => {
    const editor = read('src/components/CustomTeamsEditor.vue')
    const shared = read('src/views/teamCompare/SharedEditor.vue')

    expect(shared).toContain(':original-presets="selectedPresets.filter(preset => !customTeams.byId(preset.id))"')
    expect(editor).toContain('class="ct-row ct-team-card" data-team-card="original"')
    expect(editor).toContain('class="ct-row ct-team-card" data-team-card="preset"')
    expect(editor).toContain('function duplicateOriginal(preset: TeamPreset)')
    expect(editor).toContain('store.copyConfigurations(preset, [{')
    expect(editor).toContain('function removeOriginal(id: string)')
    expect(editor).toMatch(/function removeOriginal[(]id: string[)] [{][^}]*toggle[(]id, false[)][^}]*[}]/)
  })

  it('预选队删除先确认：仅取消勾选保留副本，从清单删除才移除本地数据', () => {
    const editor = read('src/components/CustomTeamsEditor.vue')

    expect(editor).toContain('仅取消勾选')
    expect(editor).toContain('从清单删除')
    expect(editor).toContain('function cancelRemove(id: string)')
    expect(editor).toMatch(/function cancelRemove[(]id: string[)] [{][^}]*removeConfirmId[.]value = undefined[^}]*toggle[(]id, false[)][^}]*[}]/)
    expect(editor).toMatch(/function remove[(]id: string[)] [{][^}]*removeConfirmId[.]value = undefined[^}]*store[.]remove[(]id[)]/)
  })
})

describe('队伍对比：预选队伍统一术语', () => {
  it('标题、空态、批量范围、复制按钮与选项后缀都不再显示自定义队伍', () => {
    const editor = read('src/components/CustomTeamsEditor.vue')
    const shared = read('src/views/teamCompare/SharedEditor.vue')
    const picker = read('src/composables/usePresetTeamPicker.ts')
    const editorTemplate = templateText(editor)
    const sharedTemplate = templateText(shared)

    expect(editorTemplate).toContain('>预选队伍</span>')
    expect(editorTemplate).not.toContain('自定义')
    expect(editor).toContain("{ label: '全部预选队伍'")
    expect(sharedTemplate).toContain('复制为预选队伍')
    expect(sharedTemplate).not.toContain('自定义')
    expect(picker).toContain('label: `${custom.displayName(d)}（预选队伍）`')
    expect(picker).toContain('map.set(d.id, `${custom.displayName(d)}（预选队伍）`)')
  })
})

describe('队伍对比：统一算法规则和系数说明', () => {
  it('统一控件解释有效次数并复用难度权重，表头与结果保留有效次数、总难度和时间', () => {
    const controls = read('src/views/teamCompare/CompareControls.vue')
    const controller = read('src/views/teamCompare/controller.ts')
    const scatter = read('src/views/teamCompare/ScatterMode.vue')

    expect(controls).toContain('data-testid="difficulty-rule-summary"')
    expect(controls).toContain('算法规则和系数')
    expect(controls).toContain('明细只列有效次数')
    expect(controls).toContain('diffWeights.timePressure')
    expect(controls).toContain('v-for="row in diffWeightRows"')
    expect(controller).toContain("{ key: 'detail', label: '有效交互（次数）' }")
    expect(controller).toContain("{ key: 'difficulty', label: '总难度（含时间）' }")
    expect(controller).toContain("{ key: 'time', label: '时间' }")
    expect(scatter).toContain('{{ p.difficultyDetail }}')
    expect(scatter).toContain('{{ p.timeDetail }}')
  })
})

describe('队伍对比：散点求值推荐与目标机制就绪', () => {
  it('runCompare 在进度初始化后等待推荐和目标角色机制，再进入 computeTeamComparePoints', () => {
    const controller = read('src/views/teamCompare/controller.ts')
    const start = controller.indexOf('async function runCompare()')
    const end = controller.indexOf('/**', start)
    const runCompare = controller.slice(start, end)
    const progress = runCompare.indexOf('progress.value = { pct: 0')
    const load = runCompare.indexOf('await catalogStore.loadBuildRecommendations()')
    const mechanics = runCompare.indexOf('await ensureAgentMechanics(presets.flatMap(p => p.team))')
    const compute = runCompare.indexOf('computeTeamComparePoints(scenario')

    expect(start).toBeGreaterThanOrEqual(0)
    expect(end).toBeGreaterThan(start)
    expect(progress).toBeGreaterThan(0)
    expect(load).toBeGreaterThan(progress)
    // Vitest 全局会注册全角色；生产首次计算另一队时必须显式加载，否则只剩通用骨架伤害。
    expect(mechanics).toBeGreaterThan(load)
    expect(compute).toBeGreaterThan(mechanics)
  })
})
