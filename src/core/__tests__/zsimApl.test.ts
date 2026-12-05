import { describe, expect, it } from 'vitest'
import { compileApl, selectAplAction, type AplState } from '@/core/apl'
import { compileZSimApl } from '@/core/zsimApl'

const resolver = ({ skillTag }: { skillTag: string }) => ({
  '1361_BH': 'special_aid',
  auto_NA: 'basic_attack',
  parry: 'parry_move',
  qte: 'qte_move',
  '1371_Q_A': 'ultimate_a',
}[skillTag])

describe('ZSim 社区 APL 导入', () => {
  it('多个 | 是 AND；条件 false 走下一优先级，不插入默认动作', () => {
    const { compiled, bindings } = compileZSimApl([
      '1361|action+=|1361_BH|attribute.1361:energy>=60|status.enemy:stun==False',
      '1361|action+=|auto_NA',
    ].join('\n'), resolver)
    expect(bindings.map(x => [x.moveId, x.line])).toEqual([['special_aid', 1], ['basic_attack', 2]])
    const ready: AplState = { 'attribute.1361.energy': 70, 'status.enemy.stun': false }
    expect(selectAplAction(compiled, ready).selected?.moveId).toBe('special_aid')
    expect(selectAplAction(compiled, { ...ready, 'attribute.1361.energy': 59 }).selected?.moveId).toBe('basic_attack')
    expect(selectAplAction(compileZSimApl('1361|action+=|1361_BH|attribute.1361:energy>=60', resolver).compiled, {
      'attribute.1361.energy': 59,
    }).selected).toBeNull()
  })

  it('读取社区 TOML logic，保留原行号并支持中文条件 path', () => {
    const source = [
      '[general]',
      'title = "synthetic fixture"',
      '[apl_logic]',
      'logic = """',
      '# 失衡时术法值满',
      '1371|action+=|1371_Q_A|attribute.1371:special_state→术法值==120|status.enemy:stun==True',
      '1371|action+=|auto_NA',
      '"""',
    ].join('\n')
    const { compiled, bindings } = compileZSimApl(source, resolver)
    expect(bindings[0]).toMatchObject({ line: 6, actionType: 'action+=', skillTag: '1371_Q_A' })
    expect(compiled.rules[0]!.line).toBe(6)
    const state: AplState = {
      'attribute.1371.special_state→术法值': 120,
      'status.enemy.stun': true,
    }
    expect(selectAplAction(compiled, state).selected?.moveId).toBe('ultimate_a')
    expect(selectAplAction(compiled, { ...state, 'status.enemy.stun': false }).selected?.moveId).toBe('basic_attack')
  })

  it('None 机械转 null；带点 action type 交给同一 resolver', () => {
    const source = [
      '1361|action+=|qte|status.enemy:single_qte!=None|special.preload_data:operating_char!=1361',
      '1361|action.atk_response_balance+=|parry|special.preload_data:operating_char==1361',
    ].join('\n')
    const { compiled, bindings } = compileZSimApl(source, resolver)
    expect(bindings[1]!.actionType).toBe('action.atk_response_balance+=')
    expect(selectAplAction(compiled, {
      'status.enemy.single_qte': '1371_QTE',
      'special.preload_data.operating_char': 1371,
    }).selected?.moveId).toBe('qte_move')
    expect(selectAplAction(compiled, {
      'status.enemy.single_qte': null,
      'special.preload_data.operating_char': 1361,
    }).selected?.moveId).toBe('parry_move')
  })

  it('单行双引号 logic 解码转义，展开规则仍映射物理行号', () => {
    const source = '[apl_logic]\nlogic = "# comment\\r\\n1361|action+=|qte|status.enemy:single_qte!=None\\r\\n1361|action+=|auto_NA"'
    const { compiled, bindings } = compileZSimApl(source, resolver)
    expect(bindings.map(x => x.line)).toEqual([2, 2])
    expect(compiled.rules.map(x => x.line)).toEqual([2, 2])
    expect(selectAplAction(compiled, { 'status.enemy.single_qte': null }).selected?.moveId).toBe('basic_attack')
  })

  it('未映射动作大声失败，并定位 raw logic 原行号', () => {
    expect(() => compileZSimApl('\n1361|action+=|not_in_repository', resolver))
      .toThrow('ZSim APL 第 2 行：未映射动作：1361 / action+= / not_in_repository')
  })

  it('TOML 中未映射动作使用文件行号而非 logic 内行号', () => {
    const source = '[apl_logic]\nlogic = """\n# comment\n1361|action+=|not_in_repository\n"""'
    expect(() => compileZSimApl(source, resolver)).toThrow('ZSim APL 第 4 行：未映射动作')
  })

  it('坏结构与无法机械转换的条件不静默跳过', () => {
    expect(() => compileZSimApl('1361|action+=', resolver)).toThrow('第 1 行：应为 CID')
    expect(() => compileZSimApl('1361|action+=|auto_NA|attribute.1361:energy', resolver))
      .toThrow('第 1 行：无法转换条件')
    expect(() => compileZSimApl('abcd|action+=|auto_NA', resolver)).toThrow('CID 必须是四位数字')
  })

  it('core 语法错误保留原因，只补充 ZSim 来源', () => {
    expect(() => compileZSimApl('1361|action+=|auto_NA|attribute.1361:energy==', resolver))
      .toThrow('ZSim APL 第 1 行：比较符右侧必须是字符串、数值、布尔或 null')
    expect(compileApl('basic_attack').rules).toHaveLength(1)
  })

  it('社区 TOML 缺 logic 不回落为空 APL', () => {
    expect(() => compileZSimApl('[general]\ntitle="x"\n[characters]\nrequired=[]', resolver))
      .toThrow('缺少 [apl_logic]')
    expect(() => compileZSimApl('[apl_logic]\nother=1', resolver)).toThrow('缺少三引号或双引号 logic')
  })
})
