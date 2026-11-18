<template>
  <div class="agent-profile-page">
    <header class="page-heading">
      <div>
        <p class="eyebrow">代理人对比</p>
        <h1>六项指标</h1>
        <p class="page-summary">展示各指标的原始读数与单位。横条只在当前所选代理人之间比较，不合成为总分。</p>
      </div>
      <div class="selection-count" aria-live="polite">
        <strong>{{ selectedRows.length }}</strong>
        <span>/ {{ MAX_SELECTED }} 人</span>
      </div>
    </header>

    <section class="selection-section" aria-label="选择对比对象">
      <div class="selection-controls">
        <label class="field-label" for="agent-profile-select">对比对象</label>
        <n-select
          id="agent-profile-select"
          :value="addAgentId"
          :options="agentOptions"
          :disabled="selectedRows.length >= MAX_SELECTED"
          filterable
          clearable
          size="small"
          placeholder="搜索并添加代理人"
          class="agent-select"
          @update:value="addAgent"
        />
        <div class="quick-actions" aria-label="快捷比较">
          <n-button size="tiny" @click="selectTop('multiplier')">倍率前 3</n-button>
          <n-button size="tiny" @click="selectTop('value')">性价比前 3</n-button>
          <n-button size="tiny" :disabled="selectedIds.length === 0" @click="selectedIds = []">清空</n-button>
        </div>
      </div>
      <div v-if="selectedRows.length" class="selected-agents" aria-label="已选代理人">
        <n-tag
          v-for="(entry, index) in selectedRows"
          :key="entry.agentId"
          closable
          size="small"
          :color="{ color: 'var(--app-panel)', borderColor: 'var(--app-border)', textColor: 'var(--app-text-solid)' }"
          @close="removeAgent(entry.agentId)"
        >
          <img
            v-if="portraitOf(entry.agentId)"
            :src="portraitOf(entry.agentId)!"
            :alt="entry.name"
            class="agent-portrait"
            @error="onPortraitError(entry.agentId)"
          />
          <span v-else class="selected-swatch" :style="{ background: colorAt(index) }" />
          <span>{{ entry.name }}</span>
          <span class="selected-meta">{{ specialtyName(entry.specialty) }} · {{ attributeName(entry.attribute) }}</span>
        </n-tag>
      </div>
    </section>

    <n-alert v-if="loading" :show-icon="false" class="state-message">正在读取代理人数据</n-alert>
    <n-alert v-else-if="error" type="error" title="代理人数据加载失败">{{ error }}</n-alert>
    <template v-else>
      <section v-for="group in PROFILE_GROUPS" :key="group.key" class="metric-section">
        <div class="section-heading">
          <h2>{{ group.title }}</h2>
          <span>{{ group.caption }}</span>
        </div>
        <div class="metric-grid" :class="'metric-grid-' + group.dimensions.length">
          <article v-for="dimension in group.dimensions" :key="dimension" class="metric-panel">
            <header class="metric-heading">
              <h3>{{ DIMENSION_LABELS[dimension] }}</h3>
              <span class="coverage">{{ coverageLabel(dimension) }}</span>
            </header>
            <p class="metric-summary">{{ DIMENSION_COPY[dimension].summary }}</p>
            <p class="metric-definition">{{ DIMENSION_COPY[dimension].definition }}</p>
            <p v-if="comparisonNote(dimension)" class="comparison-hint">{{ comparisonNote(dimension) }}</p>

            <div v-if="selectedRows.length" class="metric-readings">
              <div v-for="(entry, index) in selectedRows" :key="entry.agentId" class="agent-reading">
                <div class="reading-heading">
                  <span class="reading-swatch" :style="{ background: colorAt(index) }" />
                  <span class="reading-name">{{ entry.name }}</span>
                  <span class="reading-role">{{ specialtyName(entry.specialty) }} · {{ attributeName(entry.attribute) }}</span>
                  <strong v-if="entry.dims[dimension].raw !== null" class="reading-value">
                    {{ fmtRaw(entry.dims[dimension].raw) }}<small>{{ entry.dims[dimension].unit }}</small>
                  </strong>
                  <strong v-else class="reading-missing">
                    {{ dimension === 'ease' ? '未定义' : '无数据' }}
                  </strong>
                </div>
                <p v-if="entry.dims[dimension].raw === null && entry.dims[dimension].pending" class="reading-pending">
                  {{ entry.dims[dimension].pending }}
                </p>
                <div v-if="comparisonState(dimension) === 'relative' && entry.dims[dimension].raw !== null" class="metric-track" role="img" :aria-label="barLabel(entry, dimension)">
                  <span
                    class="metric-fill"
                    :style="{ width: relativeWidth(entry.dims[dimension].raw, maxRaw(dimension)), background: colorAt(index) }"
                  />
                </div>
              </div>
            </div>
            <p v-else class="empty-selection">选择代理人后显示读数</p>

            <details class="metric-details">
              <summary>来源与缺失原因</summary>
              <p class="source-line">来源：{{ selectedRows[0]?.dims[dimension].source ?? sourceFor(dimension) }}</p>
              <ul v-if="selectedMissing(dimension).length" class="missing-list">
                <li v-for="entry in selectedMissing(dimension)" :key="entry.agentId">
                  <strong>{{ entry.name }}</strong>：{{ entry.dims[dimension].pending ?? '未提供该项数据' }}
                </li>
              </ul>
            </details>
          </article>
        </div>
      </section>

      <footer v-if="generatedAt" class="data-footer">静态指标数据生成于 {{ generatedAt }}</footer>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { NAlert, NButton, NSelect, NTag } from 'naive-ui'
import { useCatalogStore } from '@/stores/catalog'
import { useConfigStore } from '@/stores/config'
import { TEAM_PALETTE } from '@/composables/teamColors'
import {
  DIMENSION_LABELS,
  GENERATED_SOURCES,
  computeAgentProfiles,
  relativeComparisonWidth,
  type AgentProfileDimension,
  type AgentProfileRow,
} from '@/composables/agentProfile'
import { ATTRIBUTE_LABEL, SPECIALTY_LABEL } from '@/utils/agentLabelMaps'
import { getImageUrl } from '@/utils/image'
import { FREE_GIFT_S_AGENT_IDS } from '@/data/versionTimeline'
import { STANDARD_S_AGENT_IDS } from '@/data/standardMultiplierTable'
import { fmt } from '@/utils/format'

const MAX_SELECTED = 4
const QUICK_COUNT = 3
const PROFILE_GROUPS: { key: string; title: string; caption: string; dimensions: AgentProfileDimension[] }[] = [
  { key: 'combat', title: '战斗表现', caption: '静态基线，不代表队伍循环伤害', dimensions: ['multiplier', 'attribute'] },
  { key: 'context', title: '环境与命座', caption: '分别反映环境增量与命座投入收益', dimensions: ['environment', 'gold', 'ease'] },
  { key: 'investment', title: '抽卡效率', caption: '回答单卡本身的投入产出，不比较抢预算', dimensions: ['value'] },
]
const DIMENSION_COPY: Record<AgentProfileDimension, { summary: string; definition: string }> = {
  multiplier: {
    summary: '已录干净招式的秒均倍率',
    definition: '干净招式伤害倍率总和 ÷ 动作时间总和。不是循环 DPS，不含资源循环、队伍轴或命座；招式录入不完整时读数可能偏低。',
  },
  attribute: {
    summary: '0 命 + 专武 1 精标准配装下的伤害属性区',
    definition: '单人 0 命、专武 1 精与推荐驱动盘的总伤害 ÷ (总倍率 / 100)。描述属性区，不是队伍总伤害。',
  },
  environment: {
    summary: '归档关卡环境加成对该代理人的增量',
    definition: '按归档房间顶分队，将当期 layerBuffs 开关各计算一次，再取该代理人出场房间的平均相对增量。结果受当前归档与「每房间只喂顶分队」口径限制。',
  },
  gold: {
    summary: '逐级命座的每万菲林收益均值',
    definition: '固定失衡条件下，逐级命座收益除以对应菲林成本后取均值。按菲林计价，不把不同卡池的「一金」当成相同成本。',
  },
  ease: {
    summary: '当前没有统一、可验证的操作难度定义',
    definition: '本项暂不评分、不排序，也不画比较条。只有明确测量口径并具备可核验数据后才会纳入比较。',
  },
  value: {
    summary: '每卡本地窗口内的每万菲林价值',
    definition: '从该卡首个 UP 日起取 4 期、池中只放这一张、免费池作为队友，按最优轨迹实际花费折算每万菲林价值。它不回答「和其他卡争预算谁更值」。窗口没有可用期轴或最优策略未购买时为无数据。',
  },
}

const catalogStore = useCatalogStore()
const configStore = useConfigStore()
const loading = ref(true)
const error = ref('')
const selectedIds = ref<string[]>([])
const addAgentId = ref<string | null>(null)
const failedPortraitIds = ref(new Set<string>())

onMounted(async () => {
  try {
    await catalogStore.load()
    await catalogStore.loadAgentProfiles()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    loading.value = false
    const currentTeam = configStore.team.map(character => character.agentId).filter(Boolean)
    selectedIds.value = [...new Set(currentTeam)].filter(id => rows.value.some(row => row.agentId === id)).slice(0, MAX_SELECTED)
    if (selectedIds.value.length === 0) selectTop('multiplier')
  }
})

const rows = computed<AgentProfileRow[]>(() => {
  const catalog = catalogStore.catalog
  if (!catalog) return []
  return computeAgentProfiles({
    agents: catalog.agents ?? [],
    agentSkills: catalog.agentSkills ?? [],
    generated: catalogStore.agentProfilesFile,
  })
})
const selectedRows = computed(() => selectedIds.value
  .map(id => rows.value.find(row => row.agentId === id))
  .filter((row): row is AgentProfileRow => row !== undefined))
const agentOptions = computed(() => rows.value
  .filter(row => !selectedIds.value.includes(row.agentId))
  .map(row => ({ label: row.name, value: row.agentId })))
const generatedAt = computed(() => catalogStore.agentProfilesFile?.generatedAt ?? '')
const purchasableAgentIds = computed(() => new Set(rows.value
  .filter(row => row.rarity === 'S' && !STANDARD_S_AGENT_IDS.has(row.agentId))
  .filter(row => !FREE_GIFT_S_AGENT_IDS.has(row.agentId))
  .filter(row => catalogStore.displayWEngines.some(engine => engine.ownerAgentId === row.agentId))
  .map(row => row.agentId)))

function addAgent(id: string | null): void {
  if (id && selectedIds.value.length < MAX_SELECTED && !selectedIds.value.includes(id)) {
    selectedIds.value = [...selectedIds.value, id]
  }
  addAgentId.value = null
}

function removeAgent(id: string): void {
  selectedIds.value = selectedIds.value.filter(selected => selected !== id)
}

function selectTop(dimension: AgentProfileDimension): void {
  selectedIds.value = rows.value
    .filter(row => row.dims[dimension].raw !== null)
    .sort((a, b) => (b.dims[dimension].raw ?? 0) - (a.dims[dimension].raw ?? 0))
    .slice(0, QUICK_COUNT)
    .map(row => row.agentId)
}

function coverageLabel(dimension: AgentProfileDimension): string {
  if (dimension === 'ease') return '未定义'
  const denominator = dimension === 'value' ? purchasableAgentIds.value.size : rows.value.length
  const count = rows.value.filter(row => purchasableAgentIds.value.has(row.agentId) || dimension !== 'value')
    .filter(row => row.dims[dimension].raw !== null).length
  return count + '/' + denominator + ' 有数据'
}

function comparisonState(dimension: AgentProfileDimension): 'none' | 'zero' | 'relative' {
  const values = selectedRows.value
    .map(row => row.dims[dimension].raw)
    .filter((raw): raw is number => raw !== null && Number.isFinite(raw))
  if (values.length < 2) return 'none'
  return Math.max(...values) > 0 ? 'relative' : 'zero'
}

function comparisonNote(dimension: AgentProfileDimension): string {
  const state = comparisonState(dimension)
  if (state === 'relative') return '同项当前最大值 = 100%'
  if (state === 'zero') return '当前所选的有效读数均为 0'
  return ''
}

function maxRaw(dimension: AgentProfileDimension): number | null {
  const values = selectedRows.value
    .map(row => row.dims[dimension].raw)
    .filter((raw): raw is number => raw !== null && Number.isFinite(raw))
  return values.length ? Math.max(...values) : null
}

function relativeWidth(raw: number | null, max: number | null): string {
  return relativeComparisonWidth(raw, max) + '%'
}

function barLabel(row: AgentProfileRow, dimension: AgentProfileDimension): string {
  return row.name + '：' + fmtRaw(row.dims[dimension].raw!) + row.dims[dimension].unit + '，横条为当前选择内相对位置'
}

function selectedMissing(dimension: AgentProfileDimension): AgentProfileRow[] {
  return selectedRows.value.filter(row => row.dims[dimension].raw === null)
}

function portraitOf(agentId: string): string | null {
  if (failedPortraitIds.value.has(agentId)) return null
  return getImageUrl(catalogStore.getAgent(agentId)?.images)
}

function onPortraitError(agentId: string): void {
  failedPortraitIds.value = new Set(failedPortraitIds.value).add(agentId)
}

function colorAt(index: number): string {
  return TEAM_PALETTE[index % TEAM_PALETTE.length]!
}

function specialtyName(value: string): string {
  return SPECIALTY_LABEL[value] ?? value
}

function attributeName(value: string): string {
  return ATTRIBUTE_LABEL[value] ?? value
}

function sourceFor(dimension: AgentProfileDimension): string {
  if (dimension === 'multiplier') return 'catalog 干净招式的伤害倍率 / 动作时间总和'
  if (dimension === 'ease') return '当前未定义'
  return GENERATED_SOURCES[dimension]
}

function fmtRaw(value: number | null): string {
  if (value === null) return '—'
  return fmt(value, Math.abs(value) >= 1000 ? 0 : 2)
}
</script>

<style scoped>
.agent-profile-page {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.page-heading,
.selection-section,
.section-heading,
.metric-heading,
.reading-heading,
.selection-controls,
.quick-actions,
.selected-agents {
  display: flex;
  align-items: center;
}

.page-heading {
  justify-content: space-between;
  gap: 16px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--app-border);
}

.eyebrow {
  margin: 0 0 3px;
  color: var(--app-primary);
  font-size: 11px;
  font-weight: 600;
}

h1,
h2,
h3,
p {
  margin-top: 0;
}

h1 {
  margin-bottom: 5px;
  color: var(--app-text-solid);
  font-size: 20px;
  line-height: 1.35;
  font-weight: 650;
}

.page-summary {
  margin-bottom: 0;
  color: var(--fg-2);
  font-size: 12px;
  line-height: 1.55;
}

.selection-count {
  display: flex;
  align-items: baseline;
  gap: 4px;
  flex: 0 0 auto;
  color: var(--fg-3);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.selection-count strong {
  color: var(--app-text-solid);
  font-size: 18px;
}

.selection-section {
  align-items: flex-start;
  flex-direction: column;
  gap: 10px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--app-border);
}

.selection-controls {
  width: 100%;
  flex-wrap: wrap;
  gap: 8px 12px;
}

.field-label {
  color: var(--fg-2);
  font-size: 12px;
  font-weight: 600;
}

.agent-select {
  width: min(340px, 100%);
}

.quick-actions {
  flex-wrap: wrap;
  gap: 6px;
}

.selected-agents {
  flex-wrap: wrap;
  gap: 6px;
}

.selected-swatch,
.reading-swatch {
  display: inline-block;
  flex: 0 0 auto;
  width: 8px;
  height: 8px;
  margin-right: 6px;
  border-radius: 2px;
}

.agent-portrait {
  width: 20px;
  height: 24px;
  flex: 0 0 20px;
  margin-right: 3px;
  border-radius: 3px;
  object-fit: cover;
  object-position: top center;
}

.selected-meta {
  margin-left: 7px;
  color: var(--fg-2);
  font-size: 10px;
}

.state-message {
  max-width: 100%;
}

.metric-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.section-heading {
  justify-content: space-between;
  gap: 12px;
  min-height: 24px;
}

.section-heading h2 {
  margin-bottom: 0;
  color: var(--app-text-solid);
  font-size: 16px;
  font-weight: 650;
}

.section-heading > span {
  color: var(--fg-3);
  font-size: 11px;
  text-align: right;
}

.metric-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.metric-grid-3 {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.metric-grid-1 {
  grid-template-columns: minmax(0, 1fr);
}

.metric-panel {
  min-width: 0;
  padding: 12px;
  border: 1px solid var(--app-border);
  border-radius: 6px;
  background: var(--app-panel);
}

.metric-heading {
  justify-content: space-between;
  gap: 10px;
}

.metric-heading h3 {
  margin-bottom: 0;
  color: var(--app-text-solid);
  font-size: 13px;
  font-weight: 650;
}

.coverage {
  flex: 0 0 auto;
  color: var(--fg-3);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.metric-summary {
  min-height: 32px;
  margin: 5px 0 10px;
  color: var(--fg-2);
  font-size: 11px;
  line-height: 1.5;
}

.metric-definition {
  min-height: 56px;
  margin: 0 0 8px;
  color: var(--fg-2);
  font-size: 11px;
  line-height: 1.55;
}

.comparison-hint {
  margin: -2px 0 8px;
  color: var(--fg-3);
  font-size: 10px;
}

.metric-readings {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.agent-reading {
  min-width: 0;
}

.reading-heading {
  min-width: 0;
  gap: 5px;
  line-height: 1.35;
}

.reading-swatch {
  margin-right: 1px;
}

.reading-name {
  min-width: 0;
  overflow: hidden;
  color: var(--app-text);
  font-size: 11px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.reading-role {
  min-width: 0;
  overflow: hidden;
  color: var(--fg-3);
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.reading-value,
.reading-missing {
  margin-left: auto;
  flex: 0 0 auto;
  color: var(--app-text-solid);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.reading-value small {
  margin-left: 4px;
  color: var(--fg-2);
  font-size: 10px;
  font-weight: 400;
}

.reading-missing {
  color: var(--fg-3);
  font-size: 10px;
  font-weight: 500;
}

.reading-pending {
  margin: 4px 0 0 14px;
  color: var(--fg-3);
  font-size: 10px;
  line-height: 1.45;
}

.metric-track {
  position: relative;
  height: 5px;
  margin: 5px 0 0 14px;
  overflow: hidden;
  border-radius: 3px;
  background: var(--app-border);
}

.metric-track::before {
  position: absolute;
  z-index: 1;
  top: 0;
  bottom: 0;
  left: 0;
  width: 1px;
  background: var(--fg-2);
  content: '';
}

.metric-fill {
  display: block;
  height: 100%;
  min-width: 0;
  border-radius: inherit;
  opacity: 0.9;
}

.empty-selection {
  display: flex;
  align-items: center;
  min-height: 42px;
  margin: 0;
  color: var(--fg-3);
  font-size: 11px;
}

.metric-details {
  margin-top: 12px;
  border-top: 1px solid var(--app-border);
  color: var(--fg-2);
  font-size: 11px;
  line-height: 1.55;
}

.metric-details summary {
  padding-top: 8px;
  color: var(--app-primary);
  cursor: pointer;
  user-select: none;
}

.metric-details p {
  margin: 7px 0 0;
}

.source-line {
  color: var(--fg-3);
}

.missing-list {
  margin: 7px 0 0;
  padding-left: 18px;
}

.missing-list li + li {
  margin-top: 4px;
}

.missing-list strong {
  color: var(--app-text);
}

.data-footer {
  padding-top: 9px;
  border-top: 1px solid var(--app-border);
  color: var(--fg-3);
  font-size: 10px;
}

@media (max-width: 980px) {
  .metric-grid-3 {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 680px) {
  .agent-profile-page {
    gap: 16px;
  }

  .page-heading {
    align-items: flex-start;
  }

  h1 {
    font-size: 18px;
  }

  .selection-controls {
    align-items: stretch;
  }

  .field-label {
    width: 100%;
  }

  .agent-select {
    width: 100%;
  }

  .metric-grid,
  .metric-grid-3 {
    grid-template-columns: minmax(0, 1fr);
  }

  .metric-panel {
    padding: 11px;
  }
}
</style>
