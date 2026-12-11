<template>
  <div class="attribute-ledger-page">
    <n-card size="small" :bordered="true" class="page-card">
      <template #header>
        <div class="card-header">
          <div class="title-row">
            <span class="title">属性贡献账</span>
            <n-tag size="tiny" :bordered="false" class="title-tag">逐格可回溯</n-tag>
          </div>
          <span class="muted">
            <b>基础</b> = 角色 + 音擎白值；<b>加成</b> = 词条 / 套装 / 音擎 / 被动 / 队友 / 环境；
            <b>最终</b> = 引擎真实面板。行 = 提供者，列 = 属性，点击任意单元格查看逐条来源。
          </span>
        </div>
      </template>

      <div class="toolbar">
        <div class="ctl-field">
          <span class="ctl-label">角色</span>
          <n-select v-model:value="slot" :options="agentOptions" size="small" class="slot-select" />
        </div>
        <div class="ctl-field">
          <span class="ctl-label">层</span>
          <n-radio-group v-model:value="layer" size="small">
            <n-radio-button value="base">基础</n-radio-button>
            <n-radio-button value="bonus">加成</n-radio-button>
            <n-radio-button value="final">最终</n-radio-button>
          </n-radio-group>
        </div>
        <div class="ctl-field ctl-grow">
          <span class="ctl-label">搜索</span>
          <n-input
            v-model:value="search"
            size="small"
            clearable
            :placeholder="searchPlaceholder"
            class="search-input"
          />
        </div>
        <div class="ctl-field">
          <n-button size="small" :disabled="!hasActiveFilters" @click="resetFilters">清空筛选</n-button>
        </div>
        <div class="ctl-field">
          <n-button size="small" :disabled="!visibleRows.length" @click="copyCurrent">复制当前视图</n-button>
        </div>
      </div>

      <div class="summary-strip">
        <div class="summary-card">
          <div class="summary-label">基础</div>
          <div class="summary-value">{{ formatAttributeValue(summaryStat, baseTotal) }}</div>
          <div class="summary-note">角色 + 音擎白值</div>
        </div>
        <div class="summary-arrow">→</div>
        <div class="summary-card">
          <div class="summary-label">加成</div>
          <div class="summary-value">{{ formatAttributeValue(summaryStat, bonusTotal, true) }}</div>
          <div class="summary-note">当前账号配装提供的净输入</div>
        </div>
        <div class="summary-arrow">=</div>
        <div class="summary-card summary-final">
          <div class="summary-label">最终</div>
          <div class="summary-value">{{ formatAttributeValue(summaryStat, finalTotal) }}</div>
          <div class="summary-note">{{ attributeLabel(summaryStat) }} · 引擎真实面板</div>
        </div>
      </div>

      <div class="view-bar">
        <n-radio-group v-model:value="viewMode" size="small">
          <n-radio-button value="overview">全乘区总览</n-radio-button>
          <n-radio-button value="matrix">矩阵</n-radio-button>
          <n-radio-button value="facet">按内容分面</n-radio-button>
        </n-radio-group>
        <n-checkbox v-model:checked="hideEmpty" size="small">隐藏全空属性</n-checkbox>
        <span class="muted result-count">
          {{ visibleRows.length }} 条贡献 · {{ visibleColumns.length }} 列属性
          <template v-if="activeFilterChips.length">· 筛选：{{ activeFilterChips.join('；') }}</template>
        </span>
      </div>

      <div class="filter-bar">
        <div class="ctl-field">
          <span class="ctl-label">属性区</span>
          <n-select v-model:value="zone" size="small" :options="zoneOptions" class="filter-select" />
        </div>
        <div class="ctl-field">
          <span class="ctl-label">提供者</span>
          <n-select
            v-model:value="providers"
            multiple
            clearable
            size="small"
            :options="providerOptions"
            :max-tag-count="2"
            placeholder="全部"
            class="filter-select filter-select-wide"
          />
        </div>
        <div class="ctl-field">
          <span class="ctl-label">内容</span>
          <n-select
            v-model:value="contents"
            multiple
            clearable
            size="small"
            :options="contentOptions"
            :max-tag-count="2"
            placeholder="全部"
            class="filter-select"
          />
        </div>
      </div>

      <MultiplierSourceExplorer
        v-if="layer === 'bonus'"
        :rows="bonusRows"
        :selected-source-id="selectedSourceId"
        :selected-zone-id="selectedZoneId"
        @select-source="onExplorerSource"
        @select-zone="onExplorerZone"
        @clear="clearExplorerLink"
      />

      <n-alert v-if="!table" type="info" class="empty-hint">该槽位没有角色</n-alert>
      <n-alert v-else-if="!visibleRows.length" type="info" class="empty-hint">
        当前筛选没有匹配的贡献。可清空筛选，或切换层与角色再看。
      </n-alert>

      <template v-else>
        <!-- 全乘区总览：每个乘区当前的实际读数，含「完全没堆」的区（2026-11-20 用户口径：
             「这个 tab 是为了让用户清楚自己的配装到什么程度了」）。 -->
        <div v-if="viewMode === 'overview'" class="overview">
          <div v-for="chain in overviewChains" :key="chain.id" class="overview-chain">
            <div class="overview-chain-title" :class="'chain-' + chain.id">
              <span>{{ chain.label }}</span>
              <span class="muted">{{ chain.investedCount }} / {{ chain.rows.length }} 个区已有投入</span>
            </div>
            <div class="overview-grid">
              <div
                v-for="row in chain.rows"
                :key="row.zoneId"
                class="overview-card"
                :class="{ 'overview-empty': !row.invested, 'overview-unmapped': row.unmapped, ['depth-' + row.depth]: true }"
                :title="row.note"
              >
                <div class="overview-head">
                  <span class="overview-label">{{ row.label }}</span>
                  <span class="overview-effect">{{ row.effectText }}</span>
                </div>
                <div v-if="row.invested" class="overview-stats">
                  <button
                    v-for="item in row.stats"
                    :key="item.stat"
                    type="button"
                    class="overview-stat"
                    @click="openDrillFromOverview(item.stat)"
                  >
                    <span class="overview-stat-label">{{ item.label }}</span>
                    <span class="overview-stat-value">{{ item.display }}</span>
                  </button>
                </div>
                <div v-if="row.unmapped" class="overview-pending">
                  <span class="overview-pending-tag">待归类</span>
                  <span>未猜测归入任何乘区（不静默丢弃）</span>
                  <span v-for="item in row.stats" :key="item.stat" class="overview-pending-item">
                    {{ item.label }}：{{ unmappedHint(item.stat) }}
                  </span>
                </div>
                <div v-else-if="!row.invested" class="overview-none">未堆叠</div>
              </div>
            </div>
          </div>
        </div>
        <!-- 矩阵：表头按「链 → 乘区 → 属性」三级分组（2026-11-20 用户口径：
             抗性≠易伤、资源不是伤害乘区、异常父子从属）。 -->
        <div v-if="showMatrix" ref="matrixRef" class="table-wrap" data-ledger-matrix>
          <table class="ledger-table">
            <thead>
              <tr>
                <th class="th-provider" rowspan="3">提供者</th>
                <th
                  v-for="chain in chainHeaders"
                  :key="chain.id"
                  :colspan="chain.span"
                  class="th-chain"
                  :class="'th-chain-' + chain.id"
                >{{ chain.label }}</th>
              </tr>
              <tr>
                <th
                  v-for="zone in zoneHeaders"
                  :key="zone.id"
                  :colspan="zone.span"
                  class="th-zone"
                  :class="[zone.depth > 0 ? 'th-zone-sub' : '', zone.id === hoverZone ? 'th-active' : '']"
                  :title="zone.note"
                >
                  <span class="zone-label">{{ zone.label }}</span>
                  <span class="zone-effect">{{ zone.effectText }}</span>
                </th>
              </tr>
              <tr>
                <th
                  v-for="stat in visibleColumns"
                  :key="stat"
                  class="th-stat"
                  :class="{ 'th-active': stat === activeStat }"
                >
                  <button type="button" class="stat-button" @click="toggleStat(stat)">
                    {{ attributeLabel(stat) }}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in table.rows"
                :key="row.origin.key"
                :class="{ 'row-active': row.origin.key === drillScope?.originKey }"
              >
                <td class="td-provider">
                  <span class="provider-label">{{ row.origin.label }}</span>
                  <n-tag size="tiny" :bordered="false" class="kind-tag">{{ kindLabel(row.origin.kind) }}</n-tag>
                </td>
                <td
                  v-for="stat in visibleColumns"
                  :key="stat"
                  class="td-value"
                  :class="{ 'td-active': stat === activeStat && row.origin.key === drillScope?.originKey }"
                >
                  <button
                    v-if="row.cells.get(stat)"
                    type="button"
                    class="cell-button"
                    :title="cellTitle(row.origin.label, stat, row.cells.get(stat)!.entries.length)"
                    @click="openDrill(row.origin.label, stat, row.origin.key)"
                  >
                    {{ formatAttributeValue(stat, row.cells.get(stat)!.amount) }}
                    <span v-if="row.cells.get(stat)!.entries.length > 1" class="entry-count">
                      ×{{ row.cells.get(stat)!.entries.length }}
                    </span>
                  </button>
                  <span v-else class="cell-empty">—</span>
                </td>
              </tr>
              <tr class="row-sum">
                <td class="td-provider">合计</td>
                <td v-for="stat in visibleColumns" :key="stat" class="td-value">
                  <span class="sum-value">{{ formatAttributeValue(stat, table.totals.get(stat) ?? 0) }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-else-if="showFacet" class="facet-grid">
          <div v-for="facet in facets" :key="facet.key" class="facet-card">
            <div class="facet-title">
              <span>{{ facet.kind }}</span>
              <span class="muted">{{ facet.rows.length }} 条</span>
            </div>
            <div class="table-wrap facet-table-wrap">
              <table class="ledger-table">
                <thead>
                  <tr>
                    <th class="th-provider">提供者</th>
                    <th v-for="stat in facet.table.columns" :key="stat" class="th-stat">
                      <button type="button" class="stat-button" @click="toggleStat(stat)">
                        {{ attributeLabel(stat) }}
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in facet.table.rows" :key="row.origin.key" :class="{ 'row-active': row.origin.key === drillScope?.originKey && facet.kind === drillScope?.content }">
                    <td class="td-provider">{{ row.origin.label }}</td>
                    <td v-for="stat in facet.table.columns" :key="stat" class="td-value">
                      <button
                        v-if="row.cells.get(stat)"
                        type="button"
                        class="cell-button"
                        @click="openDrill(row.origin.label, stat, row.origin.key, facet.kind)"
                      >
                        {{ formatAttributeValue(stat, row.cells.get(stat)!.amount) }}
                      </button>
                      <span v-else class="cell-empty">—</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </template>
    </n-card>

    <n-modal v-model:show="drillOpen" preset="card" class="drill-modal" :bordered="true">
      <template #header>
        <div class="drill-header">
          <span class="drill-title">{{ activeStat ? attributeLabel(activeStat) : '' }}</span>
          <span class="muted">{{ activeProvider || '全部提供者' }} · {{ activeLayerLabel }}</span>
        </div>
      </template>
      <div class="drill-summary">
        <span class="muted">当前层该属性合计</span>
        <b v-for="item in drillTotals" :key="item.key" class="drill-total">
          {{ item.label }} {{ item.text }}
        </b>
        <span class="muted">共 {{ drillRows.length }} 条来源</span>
      </div>
      <div v-if="drillRows.length" class="table-wrap drill-table-wrap">
        <table class="ledger-table">
          <thead>
            <tr>
              <th class="th-provider">提供者</th>
              <th class="th-stat">内容</th>
              <th class="th-stat">相位</th>
              <th class="th-stat">数值</th>
              <th class="th-detail">明细</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in drillRows" :key="row.entryId">
              <td class="td-provider">{{ row.provider }}</td>
              <td class="td-value td-left">
                <span class="content-chip">{{ row.content }}</span>
                <span v-if="detailSlotKey(row)" class="muted slot-key">{{ detailSlotKey(row) }}</span>
              </td>
              <td class="td-value td-left">{{ phaseLabel(row.phase) }}</td>
              <td class="td-value">{{ formatAttributeValue(row.key, row.amount) }}</td>
              <td class="td-detail">{{ row.detail || '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <n-alert v-else type="info" class="empty-hint">该格没有可展开的来源明细</n-alert>
    </n-modal>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import {
  NAlert, NButton, NCard, NCheckbox, NInput, NModal, NRadioButton, NRadioGroup, NSelect, NTag, useMessage,
} from 'naive-ui'
import { useConfigStore } from '@/stores/config'
import { useCatalogStore } from '@/stores/catalog'
import { useUiStore } from '@/stores/ui'
import { computePanelPhases } from '@/composables/resourceCalc/panelPhases'
import { buildAttributeLedger } from '@/composables/agentMechanicView'
import {
  CHAIN_LABEL, CHAIN_ORDER, EMPTY_LEDGER_QUERY, attributeLabel, attributeSummary, buildContentFacets,
  buildLayerMatrix, buildZoneTree, drillContributions, effectLabel, facetsMarkdown, flattenZoneTree,
  formatAttributeValue, layerContributions, layerStatKeys, logicalStatOf, matrixMarkdown,
  queryContributions, zoneColumnKeys, zoneOfColumn, buildZoneOverview, unmappedHint,
  type LedgerCellScope, type ZoneOverviewRow,
  type AttributeLayer, type ContributionPhase, type LayeredContribution,
} from '@/composables/attributeLedgerView'
import { statZoneOf } from '@/composables/attributeLedgerView'
import { CONTENT_KIND_ORDER, type ContentKind } from '@/composables/agentMechanicView'
import { localized } from '@/utils/format'
import MultiplierSourceExplorer from '@/components/charts/MultiplierSourceExplorer.vue'
import type { MultiplierSource } from '@/composables/multiplierCurve'

const message = useMessage()
const configStore = useConfigStore()
const catalogStore = useCatalogStore()
const uiStore = useUiStore()

/**
 * 默认槽位 = 队伍里第一个真实有角色的槽。
 * 面板族按位置压缩（见 AGENTS §2「队伍有空槽」），空槽没有面板 ⇒ 直接写 0 会落到空槽，
 * 页面所有数值静默变 0（实机 2026-11-20 抓到）。
 */
const defaultSlot = (() => {
  const requested = uiStore.selectedSlot
  if (configStore.team[requested]?.agentId) return requested
  const index = configStore.team.findIndex(char => !!char.agentId)
  return index >= 0 ? index : 0
})()
const slot = ref(defaultSlot)
const layer = ref<AttributeLayer>('bonus')
const viewMode = ref<'overview' | 'matrix' | 'facet'>('overview')
const hideEmpty = ref(true)
const search = ref('')
const zone = ref<string>('all')
const providers = ref<string[]>([])
const contents = ref<ContentKind[]>([])
const activeStat = ref<string | null>(null)
const activeProvider = ref<string | null>(null)
const drillScope = ref<LedgerCellScope | null>(null)
const drillOpen = ref(false)
const selectedSourceId = ref<string | null>(null)
const selectedZoneId = ref<string | null>(null)
const matrixRef = ref<HTMLElement | null>(null)

const agentOptions = computed(() =>
  configStore.team
    .map((char, index) => ({ index, agentId: char.agentId }))
    .filter(item => !!item.agentId)
    .map(item => ({
      label: `${item.index + 1}号 · ${localized(catalogStore.agentsMap.get(item.agentId)?.name, item.agentId)}`,
      value: item.index,
    })),
)

const phases = computed(() => computePanelPhases(slot.value, configStore, catalogStore))
const ledger = computed(() => {
  const phase = phases.value
  if (!phase) return null
  return buildAttributeLedger(
    phase.buffs, phase, phase.effectCoverageMap, phase.teamPanelContributions, phase.discContributions,
  )
})

/** 图表独占未筛选的加成行；providers/zone/search 只作用于下方账，不得删图来源。 */
const bonusRows = computed(() => ledger.value
  ? layerContributions(ledger.value, 'bonus', phases.value?.discContributions)
  : [])
const allRows = computed(() => {
  if (layer.value === 'bonus') return bonusRows.value
  return ledger.value ? layerContributions(ledger.value, layer.value, phases.value?.discContributions) : []
})

const query = computed(() => ({ ...EMPTY_LEDGER_QUERY, search: search.value, zone: zone.value, providers: providers.value, contents: contents.value }))
const visibleRows = computed(() => queryContributions(allRows.value, query.value))

const orderedKeys = computed(() => ledger.value ? layerStatKeys(ledger.value, layer.value) : [])
const table = computed(() => {
  if (!ledger.value) return null
  return buildLayerMatrix(visibleRows.value, orderedKeys.value)
})

const visibleColumns = computed(() => {
  if (!table.value) return []
  const used = new Set(visibleRows.value.map(row => row.key))
  return table.value.columns.filter(key => !hideEmpty.value || used.has(key))
})

/**
 * 乘区树（2026-11-20 用户口径）：链 → 乘区 → 子区。
 * 只保留有列的区；子区在册时父区必然在册（buildZoneTree 保证树不断链）。
 */
const zoneTree = computed(() => buildZoneTree(visibleColumns.value))

/** 链表头：span = 该链下所有列数 */
const chainHeaders = computed(() =>
  CHAIN_ORDER
    .map(chain => {
      const nodes = zoneTree.value.filter(node => node.chain === chain)
      const span = nodes.reduce((sum, node) => sum + zoneColumnKeys(node).length, 0)
      return { id: chain, label: CHAIN_LABEL[chain], span }
    })
    .filter(chain => chain.span > 0),
)

/** 乘区表头（含子区）：按树的前序展开，span = 本区直属列 + 子区列 */
const zoneHeaders = computed(() =>
  flattenZoneTree(zoneTree.value).map(node => ({
    id: node.id,
    label: node.label,
    depth: node.depth,
    note: node.note,
    effectText: effectLabel(node.effect),
    span: zoneColumnKeys(node).length,
  })).filter(zone => zone.span > 0),
)

const hoverZone = ref<string | null>(null)

/** 用计算属性做视图判定：模板里链式 v-if/v-else-if 会把 viewMode 收窄成字面量类型（TS2367） */
const showMatrix = computed(() => viewMode.value === 'matrix')
const showFacet = computed(() => viewMode.value === 'facet')

/**
 * 全乘区总览：读**最终面板**（配装到底堆出了什么），而不是加成层的来源。
 * 每个区都列出，未堆叠的区显式写「未堆叠」——这正是用户要看的「配装到什么程度」。
 */
const overviewRows = computed<ZoneOverviewRow[]>(() => {
  const phase = phases.value
  if (!phase) return []
  return buildZoneOverview(
    phase.inCombat,
    (stat, value) => formatAttributeValue(stat, value),
    attributeLabel,
  )
})

const overviewChains = computed(() =>
  CHAIN_ORDER.map(chain => {
    const rows = overviewRows.value.filter(row => row.chain === chain)
    return {
      id: chain,
      label: CHAIN_LABEL[chain],
      rows,
      investedCount: rows.filter(row => row.invested).length,
    }
  }).filter(chain => chain.rows.length > 0),
)

/** 从总览点某属性 → 打开该属性的来源抽屉（不限定提供者） */
function openDrillFromOverview(stat: string) {
  activeStat.value = stat
  activeProvider.value = null
  drillScope.value = null
  drillOpen.value = true
}

const facets = computed(() => ledger.value ? buildContentFacets(visibleRows.value, orderedKeys.value) : [])

const providerOptions = computed(() => [...new Set(allRows.value.map(row => row.provider))].sort().map(value => ({ label: value, value })))
const contentOptions = computed(() =>
  CONTENT_KIND_ORDER
    .filter(kind => allRows.value.some(row => row.content === kind))
    .map(value => ({ label: value, value })),
)
const zoneOptions = computed(() => {
  const zones = [...new Set(allRows.value.map(row => zoneOfColumn(row.key))) ]
  return [
    { label: '全部乘区', value: 'all' as const },
    ...zones
      .map(id => statZoneOf(id))
      .filter((zone): zone is NonNullable<typeof zone> => !!zone)
      .sort((a, b) => a.order - b.order)
      .map(zone => ({ label: zone.label, value: zone.id })),
  ]
})

const hasActiveFilters = computed(() => !!search.value.trim() || zone.value !== 'all' || providers.value.length > 0 || contents.value.length > 0)
const activeFilterChips = computed(() => {
  const chips: string[] = []
  if (search.value.trim()) chips.push(`搜索「${search.value.trim()}」`)
  if (zone.value !== 'all') chips.push(zone.value)
  if (providers.value.length) chips.push(`提供者 ${providers.value.join('、')}`)
  if (contents.value.length) chips.push(`内容 ${contents.value.join('、')}`)
  return chips
})
const searchPlaceholder = computed(() => layer.value === 'bonus' ? '属性 / 提供者 / 内容，例：攻击力 或 套装' : '属性 / 提供者')
const activeLayerLabel = computed(() => ({ base: '基础层', bonus: '加成层', final: '最终层' })[layer.value])

const summaryStat = computed(() => {
  if (activeStat.value && ledger.value) return logicalStatOf(activeStat.value, ledger.value)
  const first = visibleColumns.value[0]
  if (first && ledger.value) return logicalStatOf(first, ledger.value)
  return ledger.value?.formulas[0]?.stat ?? 'atk'
})
const summaryFormula = computed(() => ledger.value ? attributeSummary(ledger.value, summaryStat.value) : null)
const baseTotal = computed(() => summaryFormula.value?.base ?? 0)
const finalTotal = computed(() => summaryFormula.value?.final ?? 0)
const bonusTotal = computed(() => finalTotal.value - baseTotal.value)

const drillRows = computed<LayeredContribution[]>(() => {
  if (!activeStat.value) return []
  return drillContributions(visibleRows.value, activeStat.value, drillScope.value ?? undefined, ledger.value ?? undefined)
})
/**
  * 抽屉合计必须按**列键**分组：`atk` 这类乘算属性同时有 `atkPct` 与 `atkFlat` 两列，
  * 直接相加是「百分比点数 + 固定值」——量纲不同，用户看到的合计没有意义（2026-11-20 实测）。
 */
const drillTotals = computed(() => {
  const groups = new Map<string, number>()
  for (const row of drillRows.value) {
    groups.set(row.key, (groups.get(row.key) ?? 0) + row.amount)
  }
  return [...groups.entries()].map(([key, amount]) => ({
    key,
    label: attributeLabel(key),
    text: formatAttributeValue(key, amount),
  }))
})

const KIND_LABELS: Record<string, string> = {
  agent: '角色', wEngine: '音擎', driveDisc: '驱动盘', teammate: '队友',
  teamEffect: '队友面板', team: '环境', global: '环境', base: '白值', final: '最终', other: '未标注',
}
function kindLabel(kind: string): string {
  return KIND_LABELS[kind] ?? kind
}
function phaseLabel(phase: ContributionPhase): string {
  return phase === 'outOfCombat' ? '局外' : phase === 'inCombat' ? '局内' : '面板'
}
/**
  * 抽屉里的内容细节：`slotKey` 常以内容大类自身为前缀（`副词条:atkPct×12`），
  * 直接整串显示会与左边的内容标签重复；去掉同名前缀，只留「具体是哪一条」。
 */
function detailSlotKey(row: LayeredContribution): string {
  if (!row.slotKey || row.slotKey === row.content) return ''
  const prefix = row.content + ':'
  return row.slotKey.startsWith(prefix) ? row.slotKey.slice(prefix.length) : row.slotKey
}

function cellTitle(provider: string, stat: string, count: number): string {
  return `查看 ${provider} 的 ${attributeLabel(stat)} 来源（${count} 条）`
}

function toggleStat(stat: string) {
  activeStat.value = activeStat.value === stat ? null : stat
  activeProvider.value = null
  drillScope.value = null
}
function openDrill(provider: string, stat: string, originKey: string, content?: ContentKind) {
  activeStat.value = stat
  activeProvider.value = provider
  drillScope.value = { originKey, content }
  const sourceRow = layer.value === 'bonus' ? drillRows.value[0] : undefined
  selectedSourceId.value = sourceRow ? `${sourceRow.originKey}|${sourceRow.content}` : null
  selectedZoneId.value = zoneOfColumn(stat)
  drillOpen.value = true
}

function onExplorerSource(source: MultiplierSource) {
  if (selectedSourceId.value === source.id) {
    selectedSourceId.value = null
    providers.value = []
    contents.value = []
    return
  }
  selectedSourceId.value = source.id
  // 只过滤下方贡献账；provider+content 精确到对象，图始终消费未过滤 bonusRows。
  providers.value = [source.provider]
  contents.value = [source.content]
}

function onExplorerZone(zoneId: string) {
  selectedZoneId.value = zoneId
  zone.value = zoneId
  viewMode.value = 'matrix'
  void nextTick(() => {
    matrixRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
}

function clearExplorerLink() {
  selectedSourceId.value = null
  selectedZoneId.value = null
  providers.value = []
  contents.value = []
  zone.value = 'all'
}
function resetFilters() {
  search.value = ''
  zone.value = 'all'
  providers.value = []
  contents.value = []
  selectedSourceId.value = null
  selectedZoneId.value = null
}
watch([slot, layer], () => {
  activeStat.value = null
  activeProvider.value = null
  drillScope.value = null
  providers.value = []
  contents.value = []
  zone.value = 'all'
  selectedSourceId.value = null
  selectedZoneId.value = null
})

async function copyCurrent() {
  const text = viewMode.value === 'matrix'
    ? table.value ? matrixMarkdown(table.value, visibleColumns.value, `属性贡献账 · ${activeLayerLabel.value}`) : ''
    : facetsMarkdown(facets.value, visibleColumns.value)
  if (!text) {
    message.info('当前没有可复制的内容')
    return
  }
  try {
    await navigator.clipboard.writeText(text)
    message.success('已复制当前视图')
  } catch {
    message.error('剪贴板不可用，请在安全上下文中重试')
  }
}
</script>

<style scoped>
.attribute-ledger-page { display: flex; flex-direction: column; gap: 12px; }
.card-header { display: flex; flex-direction: column; gap: 3px; }
.title-row { display: flex; align-items: center; gap: 8px; }
.title { font-size: 14px; font-weight: 600; color: var(--app-text-solid); }
.title-tag { background: var(--app-inset); color: var(--app-text); }
.muted { color: var(--app-text-dim); font-size: 12px; }

.toolbar, .filter-bar, .view-bar { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.toolbar { margin-bottom: 10px; }
.filter-bar { margin: 8px 0 10px; padding: 8px 10px; border: 1px solid var(--app-border); border-radius: 6px; background: var(--app-inset); }
.ctl-field { display: flex; align-items: center; gap: 6px; }
.ctl-grow { flex: 1 1 220px; }
.ctl-label { color: var(--app-text-dim); font-size: 12px; white-space: nowrap; }
.slot-select { width: 200px; }
.search-input { width: 100%; max-width: 340px; }
.filter-select { width: 150px; }
.filter-select-wide { width: 240px; }
.result-count { margin-left: auto; }

.summary-strip { display: flex; align-items: stretch; gap: 8px; flex-wrap: wrap; margin: 4px 0 10px; }
.summary-card { flex: 1 1 150px; min-width: 140px; padding: 8px 12px; border: 1px solid var(--app-border); border-radius: 6px; background: var(--app-panel); }
.summary-final { border-color: var(--app-primary); }
.summary-label { color: var(--app-text-dim); font-size: 11px; }
.summary-value { font-size: 20px; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--app-text-solid); }
.summary-note { color: var(--app-text-dim); font-size: 11px; }
.summary-arrow { display: flex; align-items: center; color: var(--app-text-dim); font-size: 16px; }

.empty-hint { margin-top: 8px; }

.table-wrap { overflow: auto; max-height: 62vh; border: 1px solid var(--app-border); border-radius: 6px; isolation: isolate; }
.ledger-table { border-collapse: separate; border-spacing: 0; font-size: 12px; width: max-content; min-width: 100%; }
.ledger-table th, .ledger-table td { padding: 4px 8px; border-bottom: 1px solid var(--app-border); white-space: nowrap; text-align: right; font-variant-numeric: tabular-nums; }
.th-provider, .td-provider { position: sticky; left: 0; z-index: 3; text-align: left; background: var(--app-tablehead-bg); box-shadow: 1px 0 0 var(--app-border); }
.td-provider { background: var(--app-panel); font-weight: 500; }
.ledger-table thead th { position: sticky; top: 0; z-index: 1; background: var(--app-tablehead-bg); color: var(--app-text); font-weight: 500; }
.th-provider-sub { top: 25px; z-index: 4; }
.th-zone { text-align: center; border-left: 1px solid var(--app-border); vertical-align: bottom; line-height: 1.25; }
/* 链表头：直伤 / 异常 / 资源 三条链，视觉上必须分开（资源明确不是伤害乘区） */
.th-chain { text-align: center; font-size: 11px; letter-spacing: .04em; border-left: 2px solid var(--app-border); }
.th-chain-direct { color: var(--app-primary); }
.th-chain-anomaly { color: var(--app-accent-gold); }
.th-chain-resource { color: var(--app-text-dim); }
/* 子区比父区退一档：父子是加算从属，不是并列 */
.th-zone-sub { background: var(--app-inset); font-size: 10px; }
.zone-label { display: block; font-size: 11px; }
.zone-effect { display: block; font-size: 9px; color: var(--app-text-dim); font-weight: 400; }
.th-stat { font-size: 11px; }
.th-active, .td-active { background: var(--app-inset); }
.stat-button, .cell-button { border: 0; background: transparent; color: inherit; font: inherit; font-variant-numeric: tabular-nums; cursor: pointer; padding: 1px 2px; border-radius: 3px; }
/* 悬浮时墨坐在 --app-inset 贴片上 ⇒ 用 --fg-2（贴片墨），不用主色（亮色 4.20:1 不达标，check-tokens tinted-contrast）。 */
.stat-button:hover, .cell-button:hover { color: var(--fg-2); background: var(--app-inset); }
.stat-button:focus-visible, .cell-button:focus-visible { outline: 2px solid var(--app-primary); outline-offset: 1px; }
.provider-label { margin-right: 6px; }
.kind-tag { font-size: 10px; opacity: 0.75; }
.entry-count { margin-left: 3px; font-size: 10px; color: var(--app-text-dim); }
.cell-empty { color: var(--app-text-dim); opacity: 0.4; }
.row-sum td { border-top: 1px solid var(--app-border); background: var(--app-inset); }
.row-sum .sum-value { font-weight: 600; color: var(--app-primary); }
.row-active .td-provider { color: var(--app-primary); }

.facet-grid { display: grid; gap: 12px; }
.facet-card { border: 1px solid var(--app-border); border-radius: 6px; overflow: hidden; }
.facet-title { display: flex; align-items: baseline; justify-content: space-between; padding: 6px 10px; background: var(--app-inset); font-weight: 500; }
.facet-table-wrap { border: 0; border-radius: 0; max-height: 42vh; }

.drill-modal { width: min(920px, 92vw); }
.drill-header { display: flex; align-items: baseline; gap: 10px; }
.drill-title { font-size: 14px; font-weight: 600; }
.drill-summary { display: flex; align-items: baseline; gap: 10px; margin-bottom: 8px; }
.drill-total { font-size: 18px; color: var(--app-primary); font-variant-numeric: tabular-nums; }
.drill-table-wrap { max-height: 52vh; }
.td-left { text-align: left; }
.th-detail { text-align: left; }
.td-detail { text-align: left; white-space: normal; max-width: 360px; color: var(--app-text-dim); }
.content-chip { display: inline-block; padding: 0 6px; margin-right: 6px; border-radius: 3px; background: var(--app-inset); color: var(--app-text); font-size: 11px; }
.slot-key { font-size: 11px; }

/* ── 全乘区总览：链 → 乘区卡片（未堆叠的区也显示，方便看「还差什么」） ── */
.overview { display: flex; flex-direction: column; gap: 14px; }
.overview-chain-title { display: flex; align-items: baseline; gap: 10px; font-size: 12px; font-weight: 600; padding-bottom: 4px; border-bottom: 1px solid var(--app-border); }
.chain-direct { color: var(--app-primary); }
.chain-anomaly { color: var(--app-accent-gold); }
.chain-resource { color: var(--app-text-dim); }
.overview-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 8px; margin-top: 8px; }
.overview-card { border: 1px solid var(--app-border); border-radius: 6px; padding: 8px 10px; background: var(--app-panel); }
.overview-card.depth-1 { margin-left: 10px; border-left: 3px solid var(--app-border); background: var(--app-inset); }
.overview-empty { opacity: .62; }
.overview-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.overview-label { font-size: 12px; font-weight: 500; color: var(--app-text-solid); }
.overview-effect { font-size: 10px; color: var(--app-text-dim); white-space: nowrap; }
.overview-stats { display: flex; flex-wrap: wrap; gap: 4px 10px; margin-top: 6px; }
.overview-stat { display: flex; flex-direction: column; align-items: flex-start; border: 0; background: transparent; padding: 0; cursor: pointer; border-radius: 3px; }
.overview-stat:hover .overview-stat-value { color: var(--app-primary); }
.overview-stat:focus-visible { outline: 2px solid var(--app-primary); outline-offset: 1px; }
.overview-stat-label { font-size: 10px; color: var(--app-text-dim); }
.overview-stat-value { font-size: 13px; font-variant-numeric: tabular-nums; color: var(--app-text-solid); }
.overview-none { margin-top: 6px; font-size: 11px; color: var(--app-text-dim); }

.overview-unmapped { border-color: var(--app-accent-gold); }
.overview-pending { margin-top: 6px; font-size: 11px; color: var(--app-text-dim); display: flex; flex-direction: column; gap: 3px; }
.overview-pending-tag { align-self: flex-start; padding: 1px 6px; border-radius: 3px; background: var(--app-inset); color: var(--app-text); font-size: 10px; }

.overview-pending-item { font-size: 10px; color: var(--app-text-dim); }
</style>
