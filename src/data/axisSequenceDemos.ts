import type { StunAxisAction } from '@/types/resource'

/**
 * 轴对比页的「挽昼·旗令招移入失衡」示例（演示用，不进引擎）。
 *
 * 口径来源（原文 3.4.5）：烬痕积攒招式 = 执旌·聚锋 / 焚夜·长暗终焉 / 燃灯·永昼之炬 /
 * 终结技·此行共赴前路 / 终结技·此愿重塑万象，按**实际伤害 60%**；全队[毁伤]按实际伤害 40%。
 * ⇒ 把「此行，共赴前路」(旗令招，1601111) 从窗外挪进失衡会**同时**提高它的直伤与它产生的烬痕。
 * ⚠ 焚夜·曦生(1601106) **不在**积攒名单：0 命移它只涨直伤，不涨烬痕。
 */
export const PACT_ULT_DEMO_MOVE_IDS = {
  opener: '1601015',
  changan: '1601107',
  pactUlt: '1601111',
  chain: '1601010',
  finisher: '1601011',
} as const

/** A = 旗令招在 18s 窗外；B = 同一发移进失衡窗内（其余不动）。 */
export function pactUltDemoActions(placement: 'outside' | 'inside'): StunAxisAction[] {
  const ids = PACT_ULT_DEMO_MOVE_IDS
  return [
    { slot: 0, moveId: ids.opener, count: 1, startTime: 0, duration: 1.4 },
    { slot: 0, moveId: ids.changan, count: 1, startTime: 1.4, duration: 3.6 },
    { slot: 0, moveId: ids.pactUlt, count: 1, startTime: placement === 'outside' ? 19 : 10, duration: 2.8 },
    { slot: 0, moveId: ids.chain, count: 1, startTime: 7.8, duration: 2.5 },
    { slot: 0, moveId: ids.finisher, count: 1, startTime: 11, duration: 4.083 },
  ]
}

/** 示例默认队伍（已随主线预设登记，不另造） */
export const PACT_ULT_DEMO_TEAM: [string, string, string] = ['1601', '1621', '1661']

/** 连携块下标：按招式分类判定（chainMoveKind），不认 moveId 字面量。 */
export function findChainBlockIndex(
  list: readonly { slot: number; moveId: string }[],
  _team: readonly unknown[],
  kindOf: (moveId: string) => string | null,
): number {
  return list.findIndex(a => kindOf(a.moveId) === 'chainAttack')
}

/** 旗令招（终结技·此行共赴前路）在草稿里的下标：用数据表里的身份，不散落字面量。 */
export function findPactUltDraft<T extends { moveId: string }>(list: readonly T[]): T | undefined {
  return list.find(a => a.moveId === PACT_ULT_DEMO_MOVE_IDS.pactUlt)
}

/**
 * 示例队伍 = **本示例数据表自己声明的那一队**。
 *
 * ⚠ 不能「随便找一队带轴预设的」——实测会选到别的队伍，示例静默跑在别的角色上，
 * 页面显示净差 +0 却看不出原因。队伍身份写在这里，不猜。
 */
export function resolveSunbringerDemoTeam(
  presets: readonly (readonly string[])[],
): readonly string[] | null {
  const want = PACT_ULT_DEMO_TEAM
  return presets.find(t => want.every((id, i) => t[i] === id)) ?? null
}

/** E2（焚夜·曦生）对照：A = 排在 18s 窗外；B = 移进失衡窗内。 */
export function e2DemoActions(placement: 'outside' | 'inside'): StunAxisAction[] {
  const ids = PACT_ULT_DEMO_MOVE_IDS
  return [
    { slot: 0, moveId: ids.opener, count: 1, startTime: 0, duration: 1.4 },
    { slot: 0, moveId: ids.changan, count: 1, startTime: 1.4, duration: 3.6 },
    { slot: 0, moveId: ids.chain, count: 1, startTime: 5, duration: 2.5 },
    { slot: 0, moveId: '1601106', count: 1, startTime: placement === 'outside' ? 19 : 10, duration: 2.3 },
    { slot: 0, moveId: ids.finisher, count: 1, startTime: 13, duration: 4.083 },
  ]
}

/**
 * 愿核 E2 对照（**用户所指的那一发**）：
 * 「终结技：此愿，重塑万象」(1601011) 由 [愿核] 购买、不耗喧响，且在原文 5 个烬痕积攒招式内。
 * A = 排在 18s 窗之外；B = 同一发移进失衡窗内 ⇒ 直伤与烬痕**同时**上升。
 * ⚠ 与 e2DemoActions 的区别：那个是焚夜·曦生(1601106)，耗锐能的强特，不在积攒名单。
 */
export function wishCoreE2DemoActions(placement: 'outside' | 'inside'): StunAxisAction[] {
  const ids = PACT_ULT_DEMO_MOVE_IDS
  return [
    { slot: 0, moveId: ids.opener, count: 1, startTime: 0, duration: 1.4 },
    { slot: 0, moveId: ids.changan, count: 1, startTime: 1.4, duration: 3.6 },
    { slot: 0, moveId: ids.pactUlt, count: 1, startTime: 5, duration: 2.8 },
    { slot: 0, moveId: ids.chain, count: 1, startTime: 7.8, duration: 2.5 },
    { slot: 0, moveId: ids.finisher, count: 1, startTime: placement === 'outside' ? 19.5 : 10.5, duration: 4.083 },
  ]
}
