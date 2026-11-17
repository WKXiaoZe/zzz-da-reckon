<template>
  <div class="resource-page">
    <!-- 角色选择 + 头像 -->
    <div class="agent-selector">
      <n-select
        :value="selectedAgentId"
        :options="agentOptions"
        filterable
        @update:value="onAgentChange"
        placeholder="选择角色"
        style="width: 240px"
      />
      <n-button size="small" secondary :disabled="!currentSkills" @click="exportCsv">导出 CSV</n-button>
      <div v-if="currentAgent" class="agent-info-bar">
        <div v-if="agentImageUrl" class="agent-portrait-wrapper">
          <img :src="agentImageUrl" :alt="agentName" class="agent-portrait" @error="onImageError" />
        </div>
        <div class="agent-meta">
          <span class="agent-meta-name">{{ agentName }}</span>
          <n-tag :type="rarityTag" size="tiny" round>{{ currentAgent.rarity }}</n-tag>
          <n-tag size="tiny" :color="specialtyTag">{{ specialtyLabel }}</n-tag>
          <n-tag size="tiny" :color="attributeTag" round>{{ attributeLabel }}</n-tag>
        </div>
      </div>
    </div>

    <!-- 倍率表 -->
    <div v-if="currentSkills" class="skill-tables">
      <div v-for="category in currentSkills.categories" :key="category.id" class="skill-category">
        <div class="category-title">{{ category.name.zhCN || category.name.en }}</div>
        <n-data-table
          :columns="buildColumns(category)"
          :data="buildRows(category)"
          :bordered="true"
          :single-line="false"
          size="small"
          :scroll-x="900"
        />
      </div>
    </div>
    <div v-else class="no-data">该角色无技能数据</div>


  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { NSelect, NDataTable, NTag, NButton, type DataTableColumns } from 'naive-ui'
import { useCatalogStore } from '@/stores/catalog'
import { useConfigStore } from '@/stores/config'
import { getImageUrl } from '@/utils/image'
import { localized } from '@/utils/format'
import { csvCell } from '@/composables/analysis/dataset'
import { ATTRIBUTE_LABEL, SPECIALTY_LABEL, attributeTagColor, rarityTagType, specialtyTagColor } from '@/utils/agentLabelMaps'
import type { SkillCategory, SkillMove, Agent } from '@/types/catalog'

const catalogStore = useCatalogStore()
const configStore = useConfigStore()

// 图片加载失败时隐藏
const imgError = ref(false)

// 默认选队伍第一个角色
const selectedAgentId = ref<string>(configStore.team[0]?.agentId || '')

watch(() => configStore.team[0]?.agentId, (newId) => {
  if (newId && !selectedAgentId.value) selectedAgentId.value = newId
})

// 切换角色时重置图片错误状态
watch(selectedAgentId, () => { imgError.value = false })

const agentOptions = computed(() => {
  return catalogStore.displayAgents.map(a => ({
    label: a.name.zhCN || a.name.en,
    value: a.id,
  }))
})

function onAgentChange(id: string) {
  selectedAgentId.value = id
}

const currentAgent = computed<Agent | null>(() => {
  if (!selectedAgentId.value) return null
  return catalogStore.getAgent(selectedAgentId.value) ?? null
})

const agentName = computed(() => {
  if (!currentAgent.value) return ''
  return localized(currentAgent.value.name, currentAgent.value.id)
})

const agentImageUrl = computed(() => {
  if (!currentAgent.value?.images || imgError.value) return null
  return getImageUrl(currentAgent.value.images)
})

function onImageError() {
  imgError.value = true
}

const currentSkills = computed(() => {
  if (!selectedAgentId.value) return null
  return catalogStore.getAgentSkills(selectedAgentId.value)
})

const rarityTag = computed(() => rarityTagType(currentAgent.value?.rarity))

const specialtyLabel = computed(() => {
  if (!currentAgent.value) return ''
  return SPECIALTY_LABEL[currentAgent.value.specialty] ?? currentAgent.value.specialty
})
const specialtyTag = computed(() => specialtyTagColor(currentAgent.value?.specialty))

const attributeLabel = computed(() => {
  if (!currentAgent.value) return ''
  return ATTRIBUTE_LABEL[currentAgent.value.attribute] ?? currentAgent.value.attribute
})
const attributeTag = computed(() => attributeTagColor(currentAgent.value?.attribute))

/** 招式表行：固定列 + 倍率表动态列（动态列的键是 move row id，值只用于展示） */
type MoveRow = Record<string, unknown>

/**
 * 导出倍率表 CSV（长表：分类 × 招式 × 倍率项 → 值）。
 *
 * 为什么用长表而不是宽表：各分类的倍率项集合不同（basic 有 6 行、special 有 5 行），
 * 宽表会出现大量空列；长表可直接透视，且与页面上看到的每个格子一一对应。
 * 数值保留原始精度（分析用），不做展示格式化；单元格转义复用 `analysis/dataset` 的 RFC 4180 实现。
 */
function exportCsv() {
  const skills = currentSkills.value
  if (!skills) return
  const lines: string[] = [['分类', '招式', '类型', '动作时间', '倍率项', '值'].map(c => csvCell(c ?? '')).join(',')]
  for (const category of skills.categories) {
    const catName = category.name.zhCN || category.name.en
    for (const move of category.moves) {
      const moveName = move.name.zhCN || move.name.en
      const actionTime = move.actionTime != null ? String(move.actionTime) : ''
      for (const r of move.rows ?? []) {
        const label = r.label?.zhCN || r.label?.en || r.id
        const val = Array.isArray(r.values) ? r.values[0] : r.values
        lines.push([catName ?? '', moveName ?? '', move.skillType ?? '', actionTime, label ?? '', val == null ? '' : String(val)]
          .map(c => csvCell(c ?? '')).join(','))
      }
    }
  }
  const blob = new Blob(['\ufeff' + lines.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = (agentName.value || selectedAgentId.value || 'agent') + '-倍率表.csv'
  a.click()
  URL.revokeObjectURL(url)
}

// 构建列定义
function buildColumns(category: SkillCategory) {
  const cols: DataTableColumns<MoveRow> = [
    { title: '招式', key: 'name', fixed: 'left', width: 200 },
    { title: '类型', key: 'skillType', width: 80 },
    { title: '动作时间', key: 'actionTime', width: 90 },
  ]

  // 动态列：从第一个 move 的 rows 推断
  const firstMove = category.moves[0]
  if (firstMove?.rows) {
    for (const row of firstMove.rows) {
      const label = row.label?.zhCN || row.label?.en || row.id
      cols.push({
        title: label,
        key: row.id,
        width: 100,
        align: 'right',
      })
    }
  }

  return cols
}

// 构建行数据
function buildRows(category: SkillCategory) {
  return category.moves.map((move: SkillMove) => {
    const row: MoveRow = {
      name: move.name.zhCN || move.name.en,
      skillType: move.skillType || '-',
      actionTime: move.actionTime != null ? `${move.actionTime}s` : '-',
    }
    if (move.rows) {
      for (const r of move.rows) {
        const val = Array.isArray(r.values) ? r.values[0] : r.values
        row[r.id] = val != null ? val : '-'
      }
    }
    return row
  })
}
</script>

<style scoped>
.resource-page {
  width: 100%;
  padding: 16px 24px;
}

.agent-selector {
  margin-bottom: 16px;
  display: flex;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
}

.agent-info-bar {
  display: flex;
  align-items: center;
  gap: 10px;
}

.agent-portrait-wrapper {
  flex-shrink: 0;
  width: 48px;
  height: 48px;
  border-radius: 8px;
  overflow: hidden;
  background: var(--wa-50);
  display: flex;
  align-items: center;
  justify-content: center;
}

.agent-portrait {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.agent-meta {
  display: flex;
  align-items: center;
  gap: 6px;
}

.agent-meta-name {
  font-size: 15px;
  font-weight: 600;
  color: var(--wa-900);
  margin-right: 4px;
}

.skill-tables {
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.skill-category {
  background: var(--wa-20);
  border-radius: 8px;
  padding: 12px 16px;
  border: 1px solid var(--wa-40);
}

.category-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--wa-850);
  margin-bottom: 10px;
}

.no-data {
  text-align: center;
  padding: 40px;
  color: var(--wa-300);
}

/* 覆盖 Naive UI 表格暗色主题 */
:deep(.n-data-table) {
  --n-merged-th-color: var(--wa-60);
  --n-merged-td-color: transparent;
  --n-merged-td-color-hover: var(--wa-40);
  --n-border-color: var(--wa-80);
}
</style>
