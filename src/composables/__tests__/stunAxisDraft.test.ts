import { describe, expect, it } from 'vitest'
import {
  loadStunAxisDraft,
  parseStunAxisDraft,
  saveStunAxisDraft,
  stunAxisTeamKey,
  STUN_AXIS_DRAFT_STORAGE_KEY,
  type StunAxisWorkspaceDraft,
} from '@/composables/stunAxisDraft'

const teamKey = '1581:1501:1541'
function fixture(): StunAxisWorkspaceDraft {
  return {
    version: 1,
    teamKey,
    useStunAxis: true,
    autoYidhariAxis: false,
    activeAxis: 8,
    axes: [
      { name: '一', actions: [{ slot: 0, moveId: '1581015', count: 1 }] },
      {
        name: '二', entryAnomaly: 2, entryGash: 1800,
        entryBars: { fire: 120, electric: 0, lumiflux: 88 },
        actions: [
          { slot: 1, moveId: '1501007', count: 1, startTime: 4 },
          { slot: 2, moveId: '1541014', count: 1, startTime: 1 },
        ],
      },
    ],
  }
}

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
    dump: () => values,
  } as Storage & { dump: () => Map<string, string> }
}

describe('捏轴工作区草稿', () => {
  it('同队伍恢复全部轴字段，动作按时间规范化，当前轴夹到有效范围', () => {
    const restored = parseStunAxisDraft(JSON.stringify(fixture()), teamKey)!
    expect(restored.axes).toHaveLength(2)
    expect(restored.activeAxis).toBe(1)
    expect(restored.axes[1].actions.map(action => action.startTime)).toEqual([1, 4])
    expect(restored.axes[1].entryAnomaly).toBe(2)
    expect(restored.axes[1].entryGash).toBe(1800)
  })

  it('固定六属性白名单：流明不恢复，0 删除，越界百分比夹到 100', () => {
    const restored = parseStunAxisDraft(JSON.stringify(fixture()), teamKey)!
    expect(restored.axes[1].entryBars).toEqual({ fire: 100 })
    expect(restored.axes[1].entryBars).not.toHaveProperty('lumiflux')
  })

  it('localStorage 保存的是快照，之后的内存修改不会回写旧草稿', () => {
    const storage = memoryStorage()
    const draft = fixture()
    expect(saveStunAxisDraft(draft, storage)).toBe(true)
    draft.axes[0].name = '后来改名'
    expect(loadStunAxisDraft(teamKey, storage)?.axes[0].name).toBe('一')
    expect(storage.dump().has(STUN_AXIS_DRAFT_STORAGE_KEY)).toBe(true)
  })

  it('队伍不同、JSON 损坏或动作非法时响亮拒绝恢复', () => {
    expect(parseStunAxisDraft(JSON.stringify(fixture()), 'other:team:key')).toBeNull()
    expect(parseStunAxisDraft('{bad json', teamKey)).toBeNull()
    const invalid = fixture()
    invalid.axes[0].actions[0].count = 0
    expect(parseStunAxisDraft(JSON.stringify(invalid), teamKey)).toBeNull()
  })

  it('队伍键保留槽位顺序与空槽；存储不可用时不影响页面', () => {
    expect(stunAxisTeamKey([{ agentId: '1581' }, {}, { agentId: '1501' }])).toBe('1581:-:1501')
    expect(loadStunAxisDraft(teamKey, undefined)).toBeNull()
    expect(saveStunAxisDraft(fixture(), undefined)).toBe(false)
  })

  it('浏览器拒绝访问 localStorage 属性本身时也静默降级', () => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    try {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        get: () => { throw new Error('storage denied') },
      })
      expect(loadStunAxisDraft(teamKey)).toBeNull()
      expect(saveStunAxisDraft(fixture())).toBe(false)
    } finally {
      if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
      else Reflect.deleteProperty(globalThis, 'localStorage')
    }
  })
})
