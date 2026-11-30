<template>
  <section class="pp-holdings-editor" aria-label="自定义起点持有">
    <div class="pp-holdings-heading">
      <span>逐卡设置起点持有档位（默认未持有；修改后点「重新规划」生效）</span>
      <span>{{ heldCount }} 张已持有</span>
    </div>
    <div class="pp-holdings-grid">
      <label v-for="(card, index) in cards" :key="`${card.agentId}-${index}`" class="pp-holding-row">
        <span class="pp-holding-name">{{ nameOf(card.agentId) }}</span>
        <n-select
          :value="modelValue[card.agentId] ?? 0"
          :options="card.presetMeta.tierOptions"
          :disabled="disabled"
          size="small"
          @update:value="setTier(card, $event)"
        />
      </label>
    </div>
  </section>
</template>

<script lang="ts">
export interface PlannerHoldingTierOption {
  value: number
  label: string
  [key: string]: unknown
}

/** 编辑器只消费逐卡元数据；可选档位不写死在视图里。 */
export interface PlannerHoldingEditorCard {
  agentId: string
  presetMeta: { tierOptions: PlannerHoldingTierOption[] }
}

/** 同一 agentId 共享档位；切回未持有时省略 0，保持引擎原有的缺省契约。 */
export function withCustomHolding(
  holdings: Record<string, number>,
  agentId: string,
  tier: number,
): Record<string, number> {
  if (tier > 0) return { ...holdings, [agentId]: tier }
  const next = { ...holdings }
  delete next[agentId]
  return next
}
</script>

<script setup lang="ts">
import { computed } from 'vue'
import { NSelect } from 'naive-ui'

const props = withDefaults(defineProps<{
  modelValue: Record<string, number>
  cards: readonly PlannerHoldingEditorCard[]
  nameOf: (agentId: string) => string
  disabled?: boolean
}>(), { disabled: false })

const emit = defineEmits<{ 'update:modelValue': [holdings: Record<string, number>] }>()
const heldCount = computed(() => Object.values(props.modelValue).filter(tier => tier > 0).length)

function setTier(card: PlannerHoldingEditorCard, tier: number | null): void {
  const nextTier = tier ?? 0
  if (!card.presetMeta.tierOptions.some(option => option.value === nextTier)) return
  emit('update:modelValue', withCustomHolding(props.modelValue, card.agentId, nextTier))
}
</script>

<style scoped>
.pp-holdings-editor {
  margin: 10px 0;
  padding: 10px;
  border: 1px solid var(--app-border);
  border-radius: 6px;
  background: var(--app-inset);
}
.pp-holdings-heading {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 8px;
  color: var(--app-text-dim);
  font-size: 12px;
}
.pp-holdings-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 6px 12px;
  max-height: 280px;
  overflow-y: auto;
}
.pp-holding-row {
  display: grid;
  grid-template-columns: minmax(80px, 1fr) 132px;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.pp-holding-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
