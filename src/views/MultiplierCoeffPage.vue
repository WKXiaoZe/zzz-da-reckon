<template>
  <div class="page-root">
    <h2 class="page-title">倍率表系数演算记录</h2>

    <!-- ② 标准职业稀有度倍率表 -->
    <n-card size="small" class="block" title="标准职业稀有度倍率表（1级非命破 A级基准式）">
      <n-data-table
        size="small"
        :columns="stdColumns"
        :data="stdRows"
        :bordered="true"
        :single-line="false"
        :max-height="420"
      />
    </n-card>

    <!-- ③ 角色纵向系数总表 -->
    <n-card size="small" class="block" title="角色纵向系数总表（点击行查看单角色明细）">
      <div class="sub-title">
        失衡列：击破仅在「站场普攻中位数 &lt;95%、强特群均值 &gt;105%」时取 &gt;100% 强化招式群中位数；其余沿用干净类型中位数。
      </div>
      <div class="sub-title">
        锋御「职业基础0.96 × 版本档位1.09/1.27」是用户提供的理论结构与描述性候选；原始R5背景已有22.09%反例，故不替代canonical、不额外乘入DPS。理论乘积与canonical并列仅供审计。
      </div>
      <n-data-table
        size="small"
        :columns="verticalColumns"
        :data="verticalRows"
        :row-key="(r: AgentVerticalRow) => r.agentId"
        :row-props="verticalRowProps"
        :bordered="true"
        :single-line="false"
        :max-height="560"
      />
    </n-card>

    <!-- ④ 单角色招式明细 -->
    <n-card size="small" class="block" title="单角色招式明细">
      <n-select
        v-model:value="selectedAgentId"
        class="agent-select"
        filterable
        placeholder="选择角色"
        :options="agentOptions"
      />
      <n-data-table
        v-if="selectedAgentId"
        size="small"
        class="detail-table"
        :columns="detailColumns"
        :data="detailRows"
        :bordered="true"
        :single-line="false"
        :max-height="520"
      />
      <div class="sub-title">秒均数据（整招合计 ÷ 有效 t，跨招式可比；t 见上表）</div>
      <n-data-table
        v-if="selectedAgentId"
        size="small"
        class="detail-table"
        :columns="perSecondColumns"
        :data="detailRows"
        :bordered="true"
        :single-line="false"
        :max-height="520"
      />
    </n-card>
  </div>
</template>

<script setup lang="ts">
import { computed, h, ref } from 'vue'
import { MULTIPLIER_COEFF_DEFAULT_AGENT_ID } from '@/data/viewAgentDefaults'
import { NCard, NDataTable, NSelect, NTag } from 'naive-ui'
import type { DataTableColumns } from 'naive-ui'
import { useCatalogStore } from '@/stores/catalog'
import { SPECIALTY_LABEL } from '@/utils/agentLabelMaps'
import {
  BASIC_PRICED_MOVES,
  COUNTER_ASSIST_FOLLOW_UP_EQUIVALENT_ENERGY,
  EQUIVALENT_ENERGY,
  MOVE_TYPE_LABELS,
  RESOURCE_ROW_LABELS,
  STANDARD_ROW_IDS,
  formatStdFormula,
  standardTableForMove,
  type CoefficientRowId,
  type MoveType,
  type ResourceRowId,
  type StandardRowId,
} from '@/data/standardMultiplierTable'
import {
  RECOVERY_CHANNEL_ROW_ID,
  deriveCoefficientReport,
  recoveryChannelOf,
  type AgentVerticalRow,
  type MoveCellEval,
  type MoveEval,
  type RecoveryChannel,
} from '@/composables/multiplierCoefficients'

const catalogStore = useCatalogStore()

const report = computed(() =>
  // 用合并视图（含 beta 旁挂）：beta 开关打开时 v1/v2/v3 快照角色作为独立角色进演算表（2026-11-16）
  deriveCoefficientReport(catalogStore.displayAgents, catalogStore.displayAgentSkills),
)

const ROW_LABELS: Record<StandardRowId, string> = {
  damage: '伤害',
  daze: '失衡',
  energy_recovery: '回能',
  decibel_recovery: '喧响',
  anomaly_buildup: '积蓄',
  ether_purify: '秽盾',
}

function pct(v: number | null | undefined, digits = 1): string {
  return v == null ? '—' : `${(v * 100).toFixed(digits)}%`
}

/**
 * 比值着色分级（**三档，粗体从第一档就开始**）。
 *
 * ⚠ 2026-12-03 修：原实现在 `d > 0.05` 才给 `fontWeight: 700`，于是「过噪但不足 5%」的数字
 * （实测全库只有 2 个：挽昼(1601) 直伤系数 **104.57%**、琉音(1481) 失衡 97.72%）
 * 有底色却**不加粗**——看起来像渲染漏了，实际是阈值只切在深色档。
 * 口径改成：**只要超过 ±2% 噪声带（= 有底色）就加粗**，粗体表示「这个数确实偏离标准」，
 * 与底色深浅（偏离程度）解耦。深色档只是把对比度再拉开，不再兼任「是否加粗」的开关。
 */
function ratioStyle(ratio: number | null | undefined): Record<string, string> {
  if (ratio == null) return {}
  const d = Math.abs(ratio - 1)
  if (d <= 0.02) return {}
  const color = ratio > 1 ? '#7dd3fc' : '#fdba74'
  const bg = d <= 0.05 ? 'var(--wa-60)' : 'var(--wa-120)'
  return { color, background: bg, borderRadius: '4px', padding: '0 4px', fontWeight: '700' }
}

// ============ ② 标准表展示 ============

interface StdRow {
  moveType: MoveType
  label: string
  /** 等效能量（奖励口径）：支援突击 = 20 / 反制支援 = 40；反制专属支援突击**逐招式**（克拉蕾 80 / 挽昼 20） */
  equivalentEnergyText: string
  cells: Record<StandardRowId, string>
}

function stdCellsOf(moveType: MoveType, moveId: string): Record<StandardRowId, string> {
  const table = standardTableForMove(moveType, moveId)
  return Object.fromEntries(
    STANDARD_ROW_IDS.map((rowId) => [rowId, formatStdFormula(table[rowId] ?? {})]),
  ) as Record<StandardRowId, string>
}

const stdRows = computed<StdRow[]>(() => {
  const rows: StdRow[] = []
  for (const moveType of Object.keys(MOVE_TYPE_LABELS) as MoveType[]) {
    // 反制支援的专属追击**没有类型级标准式**：同一 MoveType 下两家价位不同（克拉蕾 @80 / 挽昼 @20 基线）
    // ⇒ 每招一行，避免把一家的价当成整族的价（2026-10-31 用户提问触发复核）。
    if (moveType === 'counterAssistFollowUp') {
      for (const [moveId, energy] of Object.entries(COUNTER_ASSIST_FOLLOW_UP_EQUIVALENT_ENERGY)) {
        const moveName = report.value.moves.find((m) => m.moveId === moveId)?.moveName ?? moveId
        rows.push({
          moveType,
          label: `${MOVE_TYPE_LABELS[moveType]}·${moveName}`,
          equivalentEnergyText: `${energy}（奖励）`,
          cells: stdCellsOf(moveType, moveId),
        })
      }
      // 连支援突击基线都不到的专属追击（反解 e 为负 ⇒ 换尺按普攻式评估，见 BASIC_PRICED_MOVES）
      for (const moveId of BASIC_PRICED_MOVES) {
        const moveName = report.value.moves.find((m) => m.moveId === moveId)?.moveName ?? moveId
        rows.push({
          moveType,
          label: `${MOVE_TYPE_LABELS[moveType]}·${moveName}`,
          equivalentEnergyText: '普攻基础式',
          cells: stdCellsOf(moveType, moveId),
        })
      }
      continue
    }
    const eq = EQUIVALENT_ENERGY[moveType]
    rows.push({
      moveType,
      label: MOVE_TYPE_LABELS[moveType],
      equivalentEnergyText: eq == null ? '—' : `${eq}（奖励）`,
      cells: stdCellsOf(moveType, ''),
    })
  }
  return rows
})

const stdColumns: DataTableColumns<StdRow> = [
  { title: '招式类型', key: 'label', width: 190, render: (r) => r.label },
  {
    title: '等效能量',
    key: 'equivalentEnergy',
    width: 110,
    render: (r: StdRow) => r.equivalentEnergyText,
  },
  ...STANDARD_ROW_IDS.map((rowId) => ({
    title: ROW_LABELS[rowId],
    key: rowId,
    render: (r: StdRow) => r.cells[rowId],
  })),
]

// ============ ③ 角色纵向系数总表 ============

/** 角色代码**从大到小**（新角色在前，方便点开；beta 快照如 1661v3 用 numeric 比较贴在同号码后） */
const verticalRows = computed(() =>
  [...report.value.vertical].sort((a, b) => b.agentId.localeCompare(a.agentId, 'en', { numeric: true })),
)

function verticalCell(rowId: StandardRowId) {
  return (row: AgentVerticalRow) => {
    const coef = row.coefficients[rowId]
    if (!coef) return '—'
    return h('span', { style: ratioStyle(coef.value) }, pct(coef.value))
  }
}

const verticalColumns: DataTableColumns<AgentVerticalRow> = [
  { title: '角色', key: 'name', width: 150, render: (r) => `${r.agentName} (${r.agentId})` },
  { title: '稀有度', key: 'rarity', width: 70 },
  { title: '职业', key: 'specialty', width: 80, render: (r) => SPECIALTY_LABEL[r.specialty] ?? r.specialty },
  { title: '失衡', key: 'daze', width: 90, render: verticalCell('daze') },
  { title: '喧响', key: 'decibel', width: 90, render: verticalCell('decibel_recovery') },
  { title: '积蓄', key: 'anomaly', width: 90, render: verticalCell('anomaly_buildup') },
  { title: '回能', key: 'energy', width: 90, render: verticalCell('energy_recovery') },
  { title: '秽盾', key: 'purify', width: 90, render: verticalCell('ether_purify') },
  {
    title: '职业基础（理论）',
    key: 'professionBaseCoefficient',
    width: 140,
    render: (r) => pct(r.directDamage?.versionModel?.professionBase),
  },
  {
    title: '版本档位（理论）',
    key: 'versionTierCoefficient',
    width: 180,
    render: (r) => {
      const model = r.directDamage?.versionModel
      return model ? pct(model.versionTier) + '（乘积 ' + pct(model.product) + '）' : '—'
    },
  },
  {
    title: '直伤系数（canonical）',
    key: 'directDamage',
    width: 160,
    render: (r) =>
      r.directDamage ? h('span', { style: ratioStyle(r.directDamage.value) }, pct(r.directDamage.value)) : '—',
  },
]

const selectedAgentId = ref<string>(MULTIPLIER_COEFF_DEFAULT_AGENT_ID)

function verticalRowProps(row: AgentVerticalRow) {
  return {
    style: 'cursor: pointer',
    onClick: () => {
      selectedAgentId.value = row.agentId
    },
  }
}

// ============ ④ 单角色招式明细 ============

const agentOptions = computed(() =>
  report.value.vertical.map((v) => ({ label: `${v.agentName} (${v.agentId})`, value: v.agentId })),
)

const detailRows = computed(() => report.value.moves.filter((m) => m.agentId === selectedAgentId.value))

function detailCell(rowId: StandardRowId) {
  return (row: MoveEval) => {
    const cell = row.cells.find((c) => c.rowId === rowId)
    if (!cell) return '—'
    return h('span', { style: ratioStyle(cell.ratio) }, pct(cell.ratio))
  }
}

/**
 * 秒均表里的资源列（无标准式的行）：**秒均**（整招合计 ÷ t）才是跨招式可比的量——
 * 总数值随招式长短变化（同一招式的长段/短段差一个 t），用户 2026-10-29 口径「专属资源该用秒均数据」。
 *
 * 闪能/锐能**不**在这里：它们是本职业的「回能」位（命破/锋御没有 energy_recovery 行），
 * 在秒均表的回能列里按通道命名展示（回闪能 / 回锐能），见 `recoveryChannelOf`。
 */
const RESOURCE_COLUMN_IDS: ResourceRowId[] = ['attack_data_0', 'gash_buildup']

function findCell(r: MoveEval, rowId: CoefficientRowId): MoveCellEval | undefined {
  return r.cells.find((c) => c.rowId === rowId)
}

/**
 * 秒均直伤倍率 = 整招伤害倍率(Lv12) ÷ **有效 t**（与资源列同一个 perSecond，t 已含 MOVE_TYPE_TIME_SCALE 缩放）。
 * 用户 2026-11-01 口径：失衡期内要挑秒伤最高的招式，而比值列把每招都归一化到本角色的直伤系数附近
 * （≈100%），读不出 DPS 差异——秒均才是跨招式可比的量（长招总倍率高但秒均可能更低）。
 */
function damagePerSecond(r: MoveEval): number | null {
  return findCell(r, 'damage')?.perSecond ?? null
}

/** 秒均伤害格：只写数字（单位由表头/小节表达），无伤害行或无 t（分段噪声）时记「—」 */
function damagePerSecondCell(r: MoveEval): string {
  const v = damagePerSecond(r)
  return v == null ? '—' : v.toFixed(2)
}

/** 任意倍率行的秒均（整招合计 ÷ 有效 t）；无该行或无 t 记「—」 */
function perSecondOf(rowId: CoefficientRowId) {
  return (r: MoveEval) => {
    const v = findCell(r, rowId)?.perSecond
    return v == null ? '—' : v.toFixed(2)
  }
}

/**
 * 耗能 / 等效能量（合并列）：两者**互斥**——真耗能（普通能量 / 闪能 / 锐能）与「奖励口径的等效能量」
 * 不会同时挂在一招上（见 MoveEval 的 energy / equivalentEnergy 注释），分两列时必有一半恒为「—」。
 * 等效能量是策划调倍率时的记账单位，不是玩家花的能量（口径见 standardMultiplierTable#EQUIVALENT_ENERGY）。
 */
function energyCostText(r: MoveEval): string {
  if (r.energy) {
    const suffix = r.energy.kind === 'flashEnergy' ? '(闪)' : r.energy.kind === 'sharpness' ? '(锐)' : ''
    return `${r.energy.value}${suffix}`
  }
  if (r.equivalentEnergy != null) {
    // 奖励 0 = 该招就值普通支援突击基线（例如挽昼 1601205 灯塔），别显示成「20+0」
    return r.rewardEnergy == null || r.rewardEnergy === 0
      ? `${r.equivalentEnergy}（等效）`
      : `${r.equivalentEnergy}（20+${r.rewardEnergy}）`
  }
  return '—'
}

/**
 * 本角色的回能通道（回能 / 回闪能 / 回锐能）：命破的「能」是闪能、锋御的「能」是锐能，
 * 三通道在 catalog 里互斥（见 multiplierCoefficients#recoveryChannelOf）。
 *
 * 用户 2026-11-19 口径：命破/锋御在**比值表**里没有 `energy_recovery` 行 ⇒ 那一列整列恒空，
 * 整列去掉；他们的闪能/锐能**秒均**改到秒均表看，那边表头按通道命名。
 */
const recoveryChannel = computed<RecoveryChannel>(() => recoveryChannelOf(detailRows.value))

/**
 * 系数表的「回能」列**只在本角色走普通能量通道时**渲染（判据 = 行存在性，不看职业、也不看格子）：
 * 命破/锋御的 `energy_recovery` 行根本不存在 ⇒ 整列恒「—」，留着只是噪声。
 */
const hasEnergyRatioColumn = computed(() => recoveryChannel.value === 'energy')

/** 回能列表头文案：普通能量 = 回能；命破 = 回闪能；锋御 = 回锐能 */
const RECOVERY_COLUMN_TITLE: Record<RecoveryChannel, string> = {
  energy: '回能',
  flashEnergy: '回闪能',
  sharpness: '回锐能',
}

const detailColumns = computed<DataTableColumns<MoveEval>>(() => [
  { title: '招式', key: 'moveName', minWidth: 220, render: (r) => `${r.moveName} (${r.moveId})` },
  { title: '类型', key: 'type', width: 150, render: (r) => r.moveTypeLabel },
  { title: 't(s)', key: 't', width: 70, render: (r) => (r.t == null ? '—' : String(Number(r.t.toFixed(3)))) },
  { title: '耗能/等效能量', key: 'energy', width: 130, render: energyCostText },
  { title: '伤害', key: 'damage', width: 90, render: detailCell('damage') },
  { title: '失衡', key: 'daze', width: 90, render: detailCell('daze') },
  // 没有普通回能样本 ⇒ 不渲染这一列（命破/锋御，用户 2026-11-19）
  ...(hasEnergyRatioColumn.value
    ? [{ title: '回能', key: 'energyRecovery', width: 110, render: detailCell('energy_recovery') }]
    : []),
  { title: '喧响', key: 'decibel', width: 90, render: detailCell('decibel_recovery') },
  { title: '积蓄', key: 'anomaly', width: 90, render: detailCell('anomaly_buildup') },
  { title: '秽盾', key: 'purify', width: 90, render: detailCell('ether_purify') },
  {
    title: '标记',
    key: 'flags',
    width: 160,
    render: (r) =>
      r.flags.length ? h(NTag, { size: 'tiny', type: 'warning', bordered: false }, { default: () => r.flags.join('；') }) : '',
  },
])

// ============ ⑤ 秒均表（自系数表拆出） ============

/**
 * 秒均表与系数表**同源同序**（同一 `detailRows`），只是投影不同：
 * 系数表 = 比值（实际 ÷ 标准表期望）；秒均表 = 绝对速率（整招合计 ÷ 有效 t）。
 * 「秒均伤害」列**不设默认排序**（用户 2026-11-17：进表先按招式原序，需要时点列头再排）。
 *
 * 不写招式耗时（用户 2026-11-19「秒均表也不用写招式耗时，因为上面写过了」）——t 列只在系数表。
 * 回能列按本职业通道取行（回能 / 回闪能 / 回锐能）：命破的闪能、锋御的锐能在这里才看得见，
 * 它们在系数表里没有普通回能样本（用户 2026-11-19「锐 2.00 放到秒均表，表头把回能改成回锐能」）。
 */
const perSecondColumns = computed<DataTableColumns<MoveEval>>(() => {
  const channel = recoveryChannel.value
  return [
    { title: '招式', key: 'moveName', minWidth: 220, render: (r) => `${r.moveName} (${r.moveId})` },
    { title: '类型', key: 'type', width: 150, render: (r) => r.moveTypeLabel },
    {
      title: '伤害',
      key: 'damagePerSecond',
      width: 90,
      sorter: (a: MoveEval, b: MoveEval) => (damagePerSecond(a) ?? -1) - (damagePerSecond(b) ?? -1),
      render: damagePerSecondCell,
    },
    // 与上方系数表同列同序（用户 2026-11-17：上面算过的下面也算）——只是把「比值」换成「每秒速率」
    { title: '失衡', key: 'dazePerSecond', width: 90, render: perSecondOf('daze') },
    {
      title: RECOVERY_COLUMN_TITLE[channel],
      key: 'recoveryPerSecond',
      width: 90,
      render: perSecondOf(RECOVERY_CHANNEL_ROW_ID[channel]),
    },
    { title: '喧响', key: 'decibelPerSecond', width: 90, render: perSecondOf('decibel_recovery') },
    { title: '积蓄', key: 'anomalyPerSecond', width: 90, render: perSecondOf('anomaly_buildup') },
    { title: '秽盾', key: 'purifyPerSecond', width: 90, render: perSecondOf('ether_purify') },
    ...RESOURCE_COLUMN_IDS.map((rowId) => ({
      title: RESOURCE_ROW_LABELS[rowId],
      key: rowId,
      width: 96,
      render: perSecondOf(rowId),
    })),
  ]
})

</script>

<style scoped>
.page-root {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.page-title {
  margin: 0;
  font-size: 20px;
  color: var(--app-text-solid);
}

.block {
  background: var(--wa-30);
}

.agent-select {
  max-width: 280px;
  margin-bottom: 10px;
}

.detail-table {
  margin-top: 4px;
}

/* 秒均表小标题：与卡片标题同层级但更轻（不新引 token） */
.sub-title {
  margin: 14px 0 6px;
  font-size: 13px;
  color: var(--wa-680);
}
</style>
