<template>
  <div class="subject-template" data-testid="free-compare-subject-template">
    <div class="subject-template-head">
      <div>
        <span class="subject-template-title">主体 A/B 模板</span>
        <span class="subject-hint">与既有系列共用角色 + 配置码；应用只替换系列，轴、切片、Boss 与条件不变</span>
      </div>
      <n-button size="tiny" secondary data-testid="read-series-subjects" @click="emit('read-series')">
        从当前系列 / 预设读取
      </n-button>
    </div>

    <div class="subject-grid">
      <section v-for="side in sides" :key="side" class="subject-card" :data-side="side">
        <div class="subject-head">
          <span class="subject-title">主体 {{ side.toUpperCase() }}</span>
          <div class="subject-ops">
            <n-select
              :value="slots[side]"
              :options="slotOptions"
              size="tiny"
              style="width: 88px"
              title="选择要读取的当前队伍槽位"
              @update:value="v => slots[side] = Number(v)"
            />
            <n-button size="tiny" secondary @click="snapCurrent(side)">存当前</n-button>
            <n-button size="tiny" quaternary :disabled="!models[side]" @click="update(side, null)">清空</n-button>
          </div>
        </div>

        <div v-if="!models[side]" class="subject-empty">
          点「存当前」读取队伍槽位，或从当前系列 / 预设读取。
        </div>
        <template v-else>
          <div class="subject-row">
            <span class="subject-label">角色</span>
            <n-select
              :value="models[side]!.agentId"
              :options="agentOptions"
              size="small"
              filterable
              style="min-width: 180px; flex: 1"
              placeholder="选角色"
              @update:value="v => patch(side, { agentId: v ?? '' })"
            />
          </div>
          <div class="subject-row">
            <span class="subject-label">影画</span>
            <n-input-number
              :value="models[side]!.cinema"
              :min="CINEMA_LEVEL_MIN"
              :max="CINEMA_LEVEL_MAX"
              size="small"
              style="width: 88px"
              @update:value="v => patch(side, { cinema: cinemaLevelOf(v) })"
            />
            <span class="subject-label">音擎</span>
            <n-select
              :value="models[side]!.wengine === 0 ? 0 : 1"
              :options="weaponKindOptions"
              size="small"
              style="width: 180px"
              @update:value="v => patch(side, { wengine: v === 0 ? 0 : (models[side]!.wengine || 1) })"
            />
            <span v-if="models[side]!.wengine > 0" class="subject-label">精炼</span>
            <n-input-number
              v-if="models[side]!.wengine > 0"
              :value="models[side]!.wengine"
              :min="1"
              :max="5"
              size="small"
              style="width: 82px"
              @update:value="v => patch(side, { wengine: clampMod(v) })"
            />
          </div>
          <div class="subject-code">原系列配置码：{{ subjectToCode(models[side]) }}</div>
        </template>
      </section>
    </div>

    <div class="subject-foot">
      <n-button
        size="small"
        type="primary"
        secondary
        :disabled="!canApply"
        data-testid="apply-subject-template"
        @click="apply"
      >应用为 A/B 两条系列</n-button>
      <span class="subject-hint">将替换当前 {{ seriesCount }} 个系列；完整系列列表仍可编辑任意数量与整队映射</span>
    </div>
    <div class="subject-hint subject-boundary">
      「存当前」读取角色、影画与专武精炼；当前穿非专武时按自由对比既有「无专武 · 自动下位」档读取，不伪造成同一把音擎。
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive } from 'vue'
import { NButton, NInputNumber, NSelect } from 'naive-ui'
import { useCatalogStore } from '@/stores/catalog'
import { useConfigStore } from '@/stores/config'
import { signatureWEngineOf } from '@/composables/signatureWEngine'
import { CINEMA_LEVEL_MAX, CINEMA_LEVEL_MIN, cinemaLevelOf } from '@/data/cinemaLevel'
import { localized } from '@/utils/format'
import { subjectFromCurrent, subjectToCode, type FreeCompareSubjectInput } from './input'

type Side = 'a' | 'b'
const sides: Side[] = ['a', 'b']
const props = defineProps<{
  a: FreeCompareSubjectInput | null
  b: FreeCompareSubjectInput | null
  seriesCount: number
}>()
const emit = defineEmits<{
  'update:a': [FreeCompareSubjectInput | null]
  'update:b': [FreeCompareSubjectInput | null]
  apply: [a: FreeCompareSubjectInput, b: FreeCompareSubjectInput]
  'read-series': []
}>()

const catalog = useCatalogStore()
const config = useConfigStore()
const slots = reactive<Record<Side, number>>({ a: 0, b: 1 })
const models = computed(() => ({ a: props.a, b: props.b }))
const agentOptions = computed(() => catalog.displayAgents.map(a => ({
  value: a.id,
  label: localized(a.name, a.id) + '（' + a.rarity + '）',
})))
const slotOptions = [0, 1, 2].map(slot => ({ value: slot, label: `槽位 ${slot + 1}` }))
const weaponKindOptions = [
  { value: 1, label: '专武' },
  { value: 0, label: '无专武（自动下位）' },
]
const canApply = computed(() => !!(subjectToCode(props.a) && subjectToCode(props.b)))

function update(side: Side, value: FreeCompareSubjectInput | null) {
  if (side === 'a') emit('update:a', value)
  else emit('update:b', value)
}
function patch(side: Side, next: Partial<FreeCompareSubjectInput>) {
  const current = models.value[side]
  if (current) update(side, { ...current, ...next })
}
function snapCurrent(side: Side) {
  const current = config.team[slots[side]]
  const signature = current?.agentId ? signatureWEngineOf(catalog, current.agentId)?.id ?? null : null
  update(side, subjectFromCurrent(current, signature))
}
function clampMod(value: number | null): number {
  return Math.max(1, Math.min(5, Math.floor(value ?? 1)))
}
function apply() {
  if (props.a && props.b && canApply.value) emit('apply', props.a, props.b)
}
</script>

<style scoped>
.subject-template { padding: 2px 0 4px; }
.subject-template-head, .subject-head, .subject-foot, .subject-ops { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.subject-template-head { justify-content: space-between; margin-bottom: 8px; }
.subject-template-title, .subject-title { color: var(--fg-2); font-size: 12px; font-weight: 600; }
.subject-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.subject-card { border: 1px solid var(--app-border); border-radius: 4px; padding: 8px 10px; min-width: 0; }
.subject-head { justify-content: space-between; margin-bottom: 6px; }
.subject-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-bottom: 6px; }
.subject-label { color: var(--fg-3); font-size: 11px; flex: none; }
.subject-empty, .subject-hint, .subject-code { color: var(--fg-3); font-size: 11px; line-height: 1.6; }
.subject-code { color: var(--fg-2); }
.subject-foot { margin-top: 8px; }
.subject-boundary { margin-top: 4px; }
@media (max-width: 980px) { .subject-grid { grid-template-columns: 1fr; } }
</style>
