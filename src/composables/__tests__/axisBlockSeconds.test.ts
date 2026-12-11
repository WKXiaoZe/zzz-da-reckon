import { expect, it } from 'vitest'
import { axisBlockSeconds } from '../axisBlockSeconds'

it('预设组合不是技能表行：无执行供给时仍按每个成员的真实时长排布', () => {
  const seconds = (id: string) => ({ '1051011': 1.25, '1051012': 2 }[id] ?? 0)
  expect(axisBlockSeconds('1051', 'yidhari-heavy-double', seconds)).toBe(5.25)
  expect(axisBlockSeconds('1051', 'yidhari-heavy-single', seconds)).toBe(3.25)
})
it('轴可显式指定零秒；默认平A单位仍占一秒，未知行不捏造时长', () => {
  expect(axisBlockSeconds('1601', 'basic', () => 0)).toBe(1)
  expect(axisBlockSeconds('1601', '1601011', () => 4.083)).toBe(4.083)
  expect(axisBlockSeconds('1601', '1601011', () => 4.083, 0)).toBe(0)
  expect(axisBlockSeconds('1601', 'unknown', () => 0)).toBe(0)
})
