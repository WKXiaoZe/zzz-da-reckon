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

/** 真实配装探针的总伤害；0da410be 补齐风蚀替换广域执行行后，于同一 scene 重录完整精度。 */
const FEIWEIDAN_POOL_DAMAGE = 232274267.5715665
// 现代 48 施放簇 + hit_split/池次数口径；与池值使用同一 0da410be 引擎基线，旧口径详见 provenance。
const FEIWEIDAN_AXIS_DAMAGE = 245548779.32041624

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
    // 池模式 DPS = 标准强度；保留完整引擎精度，页面格式化后仍显示 232.27M / 180s。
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
    note: '池模式 232.27M / 6245 分；48 簇轴模式 245.55M / 6602 分（+5.72%）',
    createdAt: '2026-11-29',
    dpsSource: 'engine',
    stunProfile: {
      poolDps: FEIWEIDAN_POOL_DAMAGE / 180,
      axisDps: FEIWEIDAN_AXIS_DAMAGE / 180,
      // 0da410be 补回风蚀替换广域的失衡执行行后，池/轴基数加权窗内占比同步重录。
      coverage: 0.23821298803617258,
      axisBaseCoverage: 0.39259334753370134,
      stunVuln: 1.5,
      /**
       * 48 块由日志派生后固化，运行时不再读 /tmp。
       * 差额 9 块 = 7 个重复施放簇 + 2 个边界招；完整 hits 行映射随交付报告归档。
       * 旧 231936766.45001283 = 35 块 hit 占比口径；此处改用 hit_split 占比 × 当前池执行次数。
       */
      axisSource: 'engine',
      axisPreset: {
        "id": "feiweidan-b43-log-48",
        "name": "菲维丹 · Battle 43 实战 48 簇",
        "team": [
          "1641",
          "1561",
          "1581"
        ],
        "note": "来源 2026-11-28/Battle 43；正伤数字 hits 按同招 1.5s 聚类，窗前后各 0.6s；每簇 count = 簇 hit_split 占比 × 池执行次数。旧 axis.json sha256=1cd09fecc0b4e5fb5a5785418d1b0a2dadcfae380b77ca3d8da1cfa05e685f；axis2.cjs sha256=25123a08468ad47d10497a55224f34f3324e00efe368904c8b3ed303550a243f。",
        "axes": [
          {
            "name": "窗1",
            "kind": "fixed",
            "count": 1,
            "basicFillerSlot": 0,
            "actions": [
              {
                "slot": 0,
                "moveId": "1641003",
                "count": 0.5906040268456375,
                "startTime": 0
              },
              {
                "slot": 0,
                "moveId": "1641023",
                "count": 1.3333333333333333,
                "startTime": 0
              },
              {
                "slot": 1,
                "moveId": "1561007",
                "count": 1,
                "startTime": 0
              },
              {
                "slot": 2,
                "moveId": "1581023",
                "count": 0.6252216242969625,
                "startTime": 1.68
              },
              {
                "slot": 0,
                "moveId": "1641004",
                "count": 0.5833333333333338,
                "startTime": 1.79
              },
              {
                "slot": 0,
                "moveId": "1641008",
                "count": 0.8,
                "startTime": 3.35
              },
              {
                "slot": 1,
                "moveId": "1561007",
                "count": 5,
                "startTime": 3.73
              },
              {
                "slot": 1,
                "moveId": "1561008",
                "count": 0,
                "startTime": 3.77
              },
              {
                "slot": 2,
                "moveId": "1581015",
                "count": 0.9999999999999991,
                "startTime": 3.99
              },
              {
                "slot": 2,
                "moveId": "1581016",
                "count": 1.333333333333334,
                "startTime": 6.34
              },
              {
                "slot": 0,
                "moveId": "1641012",
                "count": 1.0000000000000002,
                "startTime": 9.26
              },
              {
                "slot": 2,
                "moveId": "1581002",
                "count": 0,
                "startTime": 11.7
              },
              {
                "slot": 0,
                "moveId": "1641005",
                "count": 1.0169491525423735,
                "startTime": 11.77
              },
              {
                "slot": 2,
                "moveId": "1581008",
                "count": 1.0000000000000022,
                "startTime": 11.88
              },
              {
                "slot": 2,
                "moveId": "1581009",
                "count": 0,
                "startTime": 15.08
              },
              {
                "slot": 1,
                "moveId": "1561009",
                "count": 1.0909090909090906,
                "startTime": 15.54
              },
              {
                "slot": 0,
                "moveId": "1641012",
                "count": 1.0000000000000002,
                "startTime": 16.65
              },
              {
                "slot": 0,
                "moveId": "1641003",
                "count": 0.05369127516778523,
                "startTime": 18.58
              }
            ]
          },
          {
            "name": "窗2",
            "kind": "fixed",
            "count": 1,
            "basicFillerSlot": 0,
            "actions": [
              {
                "slot": 0,
                "moveId": "1641014",
                "count": 0,
                "startTime": 0
              },
              {
                "slot": 1,
                "moveId": "1561007",
                "count": 2.5,
                "startTime": 0
              },
              {
                "slot": 2,
                "moveId": "1581015",
                "count": 0.9999999999999991,
                "startTime": 0
              },
              {
                "slot": 2,
                "moveId": "1581016",
                "count": 1.333333333333334,
                "startTime": 2.08
              },
              {
                "slot": 0,
                "moveId": "1641012",
                "count": 1.0000000000000002,
                "startTime": 4.94
              },
              {
                "slot": 2,
                "moveId": "1581002",
                "count": 0,
                "startTime": 7.27
              },
              {
                "slot": 2,
                "moveId": "1581008",
                "count": 1.0000000000000022,
                "startTime": 7.47
              },
              {
                "slot": 1,
                "moveId": "1561007",
                "count": 5,
                "startTime": 7.59
              },
              {
                "slot": 2,
                "moveId": "1581011",
                "count": 1.271071419946335,
                "startTime": 10.57
              },
              {
                "slot": 1,
                "moveId": "1561009",
                "count": 1.0909090909090906,
                "startTime": 11.31
              },
              {
                "slot": 0,
                "moveId": "1641012",
                "count": 1.0000000000000002,
                "startTime": 12.39
              },
              {
                "slot": 0,
                "moveId": "1641023",
                "count": 1.3333333333333333,
                "startTime": 14.33
              },
              {
                "slot": 2,
                "moveId": "1581023",
                "count": 0.6252216242969625,
                "startTime": 15
              },
              {
                "slot": 0,
                "moveId": "1641003",
                "count": 0.483221476510067,
                "startTime": 15.2
              },
              {
                "slot": 0,
                "moveId": "1641013",
                "count": 1.3333333333333333,
                "startTime": 16.32
              },
              {
                "slot": 0,
                "moveId": "1641019",
                "count": 1.333333333333333,
                "startTime": 17.21
              },
              {
                "slot": 0,
                "moveId": "1641003",
                "count": 0.483221476510067,
                "startTime": 17.95
              }
            ]
          },
          {
            "name": "窗3",
            "kind": "fixed",
            "count": 1,
            "basicFillerSlot": 0,
            "actions": [
              {
                "slot": 0,
                "moveId": "1641004",
                "count": 0.5833333333333338,
                "startTime": 0
              },
              {
                "slot": 1,
                "moveId": "1561007",
                "count": 3.5,
                "startTime": 0
              },
              {
                "slot": 1,
                "moveId": "1561009",
                "count": 2.181818181818181,
                "startTime": 1.07
              },
              {
                "slot": 0,
                "moveId": "1641003",
                "count": 0.483221476510067,
                "startTime": 2.69
              },
              {
                "slot": 0,
                "moveId": "1641004",
                "count": 0.5833333333333338,
                "startTime": 3.79
              },
              {
                "slot": 2,
                "moveId": "1581024",
                "count": 0.31999878128221243,
                "startTime": 4.05
              },
              {
                "slot": 0,
                "moveId": "1641008",
                "count": 0.8,
                "startTime": 5.32
              },
              {
                "slot": 0,
                "moveId": "1641013",
                "count": 1.3333333333333333,
                "startTime": 6.44
              },
              {
                "slot": 1,
                "moveId": "1561013",
                "count": 4,
                "startTime": 7.72
              },
              {
                "slot": 2,
                "moveId": "1581015",
                "count": 0.9999999999999991,
                "startTime": 10.16
              },
              {
                "slot": 2,
                "moveId": "1581016",
                "count": 1.333333333333334,
                "startTime": 12.88
              },
              {
                "slot": 2,
                "moveId": "1581008",
                "count": 1.0000000000000022,
                "startTime": 15.04
              },
              {
                "slot": 0,
                "moveId": "1641019",
                "count": 0.8,
                "startTime": 18.13
              }
            ]
          }
        ]
      },
      perSlot: [
        {
          "agentId": "1561",
          "name": "维琳娜",
          "b": 0.5999278848607928,
          "share": 0.5947909697182229
        },
        {
          "agentId": "1581",
          "name": "蕾米埃尔",
          "b": 2.477294798989744,
          "share": 0.3450929185057378
        },
        {
          "agentId": "1641",
          "name": "菲欧妮",
          "b": 1.6929109968199916,
          "share": 0.06011611177603925
        }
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