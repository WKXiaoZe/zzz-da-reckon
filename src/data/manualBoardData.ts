/**
 * 人工记录板 · 正式数据（**agent 录入面**）。
 *
 * ## 这个 tab 是什么（用户口径 2026-11-29，第三轮修正）
 *
 * > 「这个 tab 的记录页面**不算实战，而是纯展示计算器页面的参数**，方便用户进行调整复刻。
 * >  比如你说轴/非轴的提升，就可以我来预设一个轴。或者你把你做的轴放上去。
 * >  弹刀也是**不需要用实战数据**，而是用**难度曲线的上下限**表示这里的上下限，
 * >  中间值也许用一个适度的弹刀数？也许需要更多数据才能确定。」
 *
 * ⇒ **一个点 = 一套可以照着复刻的计算器参数**，不是一次实战成绩。图表固定展示已存 DPS / 偏差；
 *   打开详情时才按结构化 `scene: { base, delta }` 在隔离场景重放。`params` 仅供阅读，绝不解析成计算输入。
 *   所以：
 *   · `scene` = 完整 `$state` 基线 + 根键完整值差分（`PointScene`），现场来源不靠文本解析
 *   · `params` = 复刻这套点要填的每个字段（局外 / 局内），供人读
 *   · `stunProfile.bounds` = 每个参数的**上下限**（物理约束，从 `core/bossAttackBudget` 推导，不是实测）
 *   · `stunProfile` = 轴模式相对池模式的提升（B 系数），轴由引擎自推或用户预设
 *   · `dps` / `dpsDeviation` 仍是「值 ± 偏差」，但偏差表达的是**参数本身的区间**，不是实战波动
 *
 * 字段口径见 `composables/manualBoard.ts` 的 `BoardPoint`；几条容易写错的：
 * · `versionNodeId` 可留空 `''` = 按「队伍里最新成员的 UP 版本」自动定位（`latestReleaseNodeOf`）；
 *   显式写了就优先用显式值。
 * · `derivedFrom` = 基点 id；改了哪些参数**不用写清单**，页面拿两点 `params` 现算 diff。
 * · `stunProfile.axisSource`: 'engine' = 引擎自推轴（日志反解），'preset' = 用户预设轴。
 *
 * ⚠ 只放**已经确认过**的读数。空数组是合法状态。
 */
import type { BoardPoint } from '@/composables/manualBoard'
import type { PointScene } from '@/types/configDelta'

/** 真实配装探针的总伤害；原 223140000 只是 0.01M 展示精度的舍入值。 */
const FEIWEIDAN_POOL_DAMAGE = 223143673.59422022
const FEIWEIDAN_AXIS_DAMAGE = 231940000

/** B43 实战配装 + 训练木桩 + 无全局 buff + 记录交互；非轴池模式。 */
const FEIWEIDAN_SCENE = {
  base: {
    team: [
      { slot: 0, agentId: '', cinemaLevel: 0, wEngineId: '', wEngineModLevel: 1, potentialLevel: 6,
        driveDisc: { fourPieceSetId: '', twoPieceSetId: '', mainStats: {}, subStatAllocation: {} },
        parryCount: 0, blockCount: 0, dodgeCounterCount: 0, chainCountPerStun: 1, basicAttackTimeWeight: 1 },
      { slot: 1, agentId: '', cinemaLevel: 0, wEngineId: '', wEngineModLevel: 1, potentialLevel: 6,
        driveDisc: { fourPieceSetId: '', twoPieceSetId: '', mainStats: {}, subStatAllocation: {} },
        parryCount: 0, blockCount: 0, dodgeCounterCount: 0, chainCountPerStun: 1, basicAttackTimeWeight: 1 },
      { slot: 2, agentId: '', cinemaLevel: 0, wEngineId: '', wEngineModLevel: 1, potentialLevel: 6,
        driveDisc: { fourPieceSetId: '', twoPieceSetId: '', mainStats: {}, subStatAllocation: {} },
        parryCount: 0, blockCount: 0, dodgeCounterCount: 0, chainCountPerStun: 1, basicAttackTimeWeight: 1 },
    ],
    globalBuffs: [],
    teammateBuffSelections: {},
    teammateBuffManualCoverages: {},
    wEngineEffectCoverages: {},
    discEffectCoverages: {},
    subStatAllocationManual: {},
    resourceUtilization: {},
    mechanicSettings: {},
    teamMechanicSettings: {},
    anomalyUtilizationRates: {},
    anomalyOpeningGapSeconds: 0,
    anomalySettlementShares: {},
    enemy: {
      hp: 3347325000, stunValue: 17582.7, stunTime: 12, stunCountLock: -1, stunVuln: 1.5,
      defense: 952.8, level: 70, anomalyCoeff: 1.25, bossAnomalyCoeff: 1, bossStunGift: 0,
      shieldCount: 0, energyShield: 0, invincibleTime: 0, battleTime: 180, bodySize: 'large',
      damageResistances: { physical: 0, fire: 0, ice: 0, electric: 0, ether: 0, wind: 0 },
      stunResistances: { physical: 0, fire: 0, ice: 0, electric: 0, ether: 0, wind: 0 },
      anomalyResistances: { physical: 0, fire: 0, ice: 0, electric: 0, ether: 0, wind: 0 },
      weakness: [],
    },
    comboAlignOverrides: {},
    stunAxes: [],
    stunAxisPlans: [],
    useStunAxis: false,
    autoYidhariAxis: true,
    interactionsLocked: false,
    timeWeightStrategy: 'balanced',
    appliedBoss: null,
  },
  delta: {
    team: [
      {
        slot: 0, agentId: '1641', cinemaLevel: 2, wEngineId: '14164', wEngineModLevel: 1, potentialLevel: 6,
        driveDisc: {
          fourPieceSetId: '31300', twoPieceSetId: '33000',
          mainStats: { '4': 'anomalyProficiency', '5': 'fireDmg', '6': 'anomalyMastery' },
          subStatAllocation: { atkPct: 13, defPct: 1, anomalyProficiency: 21, penFlat: 5, critRate: 4, hpPct: 3, atkFlat: 3 },
        },
        parryCount: 2, blockCount: 0, dodgeCounterCount: 0, chainCountPerStun: 2, basicAttackTimeWeight: 1,
      },
      {
        slot: 1, agentId: '1561', cinemaLevel: 2, wEngineId: '14156', wEngineModLevel: 1, potentialLevel: 6,
        driveDisc: {
          fourPieceSetId: '33900', twoPieceSetId: '33400',
          mainStats: { '4': 'anomalyProficiency', '5': 'penRatio', '6': 'energyRegen' },
          subStatAllocation: { atkPct: 16, anomalyProficiency: 18, penFlat: 5, defPct: 5, defFlat: 4, hpPct: 2, critDmg: 1 },
        },
        parryCount: 6, blockCount: 0, dodgeCounterCount: 0, chainCountPerStun: 2, basicAttackTimeWeight: 0,
      },
      {
        slot: 2, agentId: '1581', cinemaLevel: 0, wEngineId: '14158', wEngineModLevel: 1, potentialLevel: 6,
        driveDisc: {
          fourPieceSetId: '34100', twoPieceSetId: '31300',
          mainStats: { '4': 'anomalyProficiency', '5': 'atkPct', '6': 'atkPct' },
          subStatAllocation: { hpFlat: 1, anomalyProficiency: 21, atkPct: 9, defPct: 4, atkFlat: 6, defFlat: 1, penFlat: 2, hpPct: 4 },
        },
        parryCount: 0, blockCount: 0, dodgeCounterCount: 0, chainCountPerStun: 2, basicAttackTimeWeight: 1,
      },
    ],
    teammateBuffSelections: {
      '1581.additional_ability.atk_3_anomaly': { enabled: true, coverage: 100 },
      '1581.additional_ability.prismatic_buildup': { enabled: true, coverage: 100 },
      '1581.core_passive.refringe_3_anomaly': { enabled: true, coverage: 100 },
      'phoenix.scorch_anomaly_crit_rate': { enabled: true, coverage: 100 },
      'phoenix.scorch_anomaly_crit_dmg_base': { enabled: true, coverage: 100 },
      'phoenix.scorch_anomaly_crit_dmg_additional': { enabled: true, coverage: 100 },
      'phoenix.cinema1_scorch_crit_dmg': { enabled: true, coverage: 100 },
    },
    mechanicSettings: { 'time.comboAlignAbsorbRatio': 0.4 },
  },
} satisfies PointScene

export const MANUAL_BOARD_POINTS: BoardPoint[] = [
  {
    id: 'feiweidan-b43',
    mainAgentId: '1641',
    teammates: ['1561', '1581'],
    versionNodeId: '',
    label: '菲维丹 · 训练木桩',
    // 池模式 DPS = 标准强度；保留完整引擎精度，页面格式化后仍显示 223.14M / 180s。
    dps: FEIWEIDAN_POOL_DAMAGE / 180,
    dpsDeviation: (FEIWEIDAN_AXIS_DAMAGE - FEIWEIDAN_POOL_DAMAGE) / 180,
    scene: FEIWEIDAN_SCENE,
    params: [
      { group: 'outOfCombat', key: '敌人', value: '训练木桩', unit: '' },
      { group: 'outOfCombat', key: '血量', value: '33.47', unit: '亿' },
      { group: 'outOfCombat', key: '失衡值', value: '17582.7', unit: '' },
      { group: 'outOfCombat', key: '失衡易伤', value: '1.5', unit: '倍' },
      { group: 'outOfCombat', key: '战斗时间', value: '180', unit: 's' },
      { group: 'outOfCombat', key: '菲欧妮', value: 'C2 · 涅槃初翎 14164 · 31300 4pc + 33000 2pc', unit: '' },
      { group: 'outOfCombat', key: '维琳娜', value: 'C2 · 琳琅鎏心 14156 · 33900 4pc + 33400 2pc', unit: '' },
      { group: 'outOfCombat', key: '蕾米埃尔', value: 'C0 · 14158 · 34100 4pc + 31300 2pc', unit: '' },
      { group: 'inCombat', key: '合轴率', value: '0.40', unit: '' },
      { group: 'inCombat', key: '弹刀', value: '菲 2 / 维 6 / 丹 0', unit: '次' },
      { group: 'inCombat', key: '平A时间权重', value: '菲 1 / 维 0 / 丹 1', unit: '' },
      { group: 'inCombat', key: '连携次数', value: '2', unit: '次/失衡' },
    ],
    adjustments: [
      '池模式 = 引擎均匀出伤假设（不捏轴）；轴模式 = 三窗轴（每窗动作不同）',
      '弹刀 2/6 是「适度」假设值，不是实测；上下限见 stunProfile.bounds',
    ],
    derivedFrom: null,
    note: '池模式 223.14M / 6000 分；轴模式 231.94M / 6236 分（+3.94%）',
    createdAt: '2026-11-29',
    dpsSource: 'engine',
    stunProfile: {
      poolDps: FEIWEIDAN_POOL_DAMAGE / 180,
      axisDps: FEIWEIDAN_AXIS_DAMAGE / 180,
      coverage: 0.2111,
      axisBaseCoverage: 0.2365,
      stunVuln: 1.5,
      axisSource: 'engine',
      perSlot: [
        { agentId: '1561', name: '维琳娜', b: 0.797, share: 0.587 },
        { agentId: '1581', name: '蕾米埃尔', b: 1.651, share: 0.362 },
        { agentId: '1641', name: '菲欧妮', b: 1.352, share: 0.051 },
      ],
      bounds: {
        ranges: [
          {
            key: '弹刀（全队）', unit: '次', min: 0, mid: 8, max: 50,
            note: '上限 = floor(非失衡 150.7s / 3s)；下限 0 = 不打；中间值待更多数据',
          },
          {
            key: '弹刀（单人）', unit: '次', min: 0, max: 37,
            note: '单人上限 = floor(非失衡 150.7s / 4s)，按槽位合计（弹刀+闪反）',
          },
          {
            key: '合轴率', unit: '', min: 0, mid: 0.4, max: 1,
            note: '0.40 = 缺省；实测单场最优 0/0.3/0.3 不收敛（§5.3）',
          },
        ],
      },
    },
  },
]