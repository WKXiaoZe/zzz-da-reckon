<template>
  <div class="cse">
    <div class="cse-head">
      <span class="cse-title">{{ title }}</span>
      <div class="cse-head-ops">
        <n-button size="tiny" secondary :title="'把当前页面这个槽位的角色 / 影画 / 潜能 / 整套配装原样存进来'" @click="snapCurrent">
          存当前
        </n-button>
        <n-button size="tiny" quaternary :disabled="!modelValue" @click="emit('update:modelValue', null)">清空</n-button>
      </div>
    </div>

    <div v-if="!modelValue" class="cse-empty">
      还没存主体 —— 点「存当前」把此刻这个槽位存成 {{ side.toUpperCase() }}，改完再存另一边。
    </div>

    <template v-else>
      <div class="cse-row">
        <span class="cse-label">角色</span>
        <n-select
          :value="modelValue.agentId"
          :options="agentOptions"
          size="small"
          filterable
          style="width: 190px"
          placeholder="选角色"
          @update:value="v => patch({ agentId: v ?? '' })"
        />
        <span class="cse-label">影画</span>
        <n-input-number
          :value="modelValue.cinemaLevel"
          :min="CINEMA_LEVEL_MIN"
          :max="CINEMA_LEVEL_MAX"
          size="small"
          style="width: 92px"
          @update:value="v => patch({ cinemaLevel: cinemaLevelOf(v) })"
        />
        <span class="cse-label">潜能</span>
        <n-input-number
          :value="modelValue.potentialLevel"
          :min="POTENTIAL_LEVEL_MIN"
          :max="POTENTIAL_LEVEL_MAX"
          size="small"
          style="width: 92px"
          @update:value="v => patch({ potentialLevel: potentialLevelOf(v) })"
        />
        <n-switch
          :value="modelValue.potentialEnabled"
          size="small"
          :title="'关 = 潜能整条不生效（档位保留）'"
          @update:value="v => patch({ potentialEnabled: potentialEnabledOf(v) })"
        />
        <span class="cse-hint">潜能{{ modelValue.potentialEnabled ? '开' : '关' }}</span>
      </div>

      <div class="cse-row">
        <span class="cse-label">音擎</span>
        <n-select
          :value="modelValue.wEngineId || null"
          :options="wEngineOptions"
          size="small"
          filterable
          clearable
          placeholder="不戴音擎"
          style="width: 240px"
          @update:value="v => patch({ wEngineId: v ?? '' })"
        />
        <span class="cse-label">精炼</span>
        <n-input-number
          :value="modelValue.wEngineModLevel"
          :min="1"
          :max="5"
          size="small"
          style="width: 92px"
          @update:value="v => patch({ wEngineModLevel: clampMod(v) })"
        />
        <n-button size="tiny" quaternary :title="'按该角色的专武本体（精炼档保留）替换音擎'" @click="useSignature">
          专武
        </n-button>
      </div>

      <div class="cse-row">
        <span class="cse-label">套装</span>
        <n-select
          :value="modelValue.fourPieceSetId || null"
          :options="setOptions"
          size="small"
          filterable
          style="width: 190px"
          :placeholder="modelValue.thirdTwoPieceSetId ? '2件套 A' : '4件套'"
          @update:value="v => patch({ fourPieceSetId: v ?? '' })"
        />
        <n-select
          :value="modelValue.twoPieceSetId || null"
          :options="setOptions"
          size="small"
          filterable
          style="width: 190px"
          :placeholder="modelValue.thirdTwoPieceSetId ? '2件套 B' : '2件套'"
          @update:value="v => patch({ twoPieceSetId: v ?? '' })"
        />
        <n-select
          :value="modelValue.thirdTwoPieceSetId || null"
          :options="setOptions"
          size="small"
          filterable
          clearable
          style="width: 170px"
          placeholder="第三套（留空 = 4+2）"
          @update:value="v => patch({ thirdTwoPieceSetId: v ?? '' })"
        />
      </div>

      <div class="cse-row">
        <span class="cse-label">主词条</span>
        <n-select
          v-for="pos in [4, 5, 6] as const"
          :key="pos"
          :value="modelValue.mainStats[pos] || null"
          :options="mainStatOptions(pos)"
          size="small"
          style="width: 150px"
          :placeholder="pos + ' 号位'"
          @update:value="v => patchMainStat(pos, v ?? '')"
        />
      </div>

      <div class="cse-sub">
        <span class="cse-label">副词条</span>
        <div class="cse-stats">
          <div v-for="stat in subStatPool" :key="stat" class="cse-stat">
            <span class="cse-stat-name">{{ discStatLabel(stat) }}</span>
            <n-input-number
              :value="modelValue.subStatAllocation[stat] ?? 0"
              :min="0"
              :max="54"
              size="small"
              style="width: 88px"
              @update:value="v => patchSubStat(stat, v ?? 0)"
            />
          </div>
        </div>
      </div>

      <div class="cse-foot">
        {{ summary }} · 副词条 {{ totalSteps }} 步
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
/**
 * **对比主体编辑器**（2026-11-18）。
 *
 * 用户口径：「副词条评分可以拓展为很多内容，比如 11 丽娜对比 65 丽娜之类，两个对比主体可以切换很多条件」。
 *
 * 一个「主体」= 角色 + 影画 + 潜能 + 音擎（id + 精炼）+ 驱动盘（套装 + 主词条 + 副词条）。
 * 以前 A/B 只存驱动盘 + 音擎，角色与影画隐式取现场值 ⇒ 「11 丽娜 vs 65 丽娜」根本写不出来。
 *
 * 本组件只做**编辑**（受控 v-model），求值、口径、锁失衡全在 `composables/substatScore#compareSubjects`；
 * 「存当前」读的是页面现场（`readCompareSubject`），不在这里另抄一份字段清单。
 *
 * ⚠ 空字符串 = 不戴音擎 / 无套装（与 store 同口径：`wEngineId = ''` 就是没有）。
 * 右位精炼 1–5：游戏里没有「精炼 0」，所以「不戴」由音擎下拉清空表达。
 */
import { computed } from 'vue'
import { NButton, NInputNumber, NSelect, NSwitch } from 'naive-ui'
import {
  discStatLabel,
  readCompareSubject,
  type CompareSubject,
} from '@/composables/substatScore'
import { useCatalogStore } from '@/stores/catalog'
import { useConfigStore } from '@/stores/config'
import { groupEnginesForAgent } from '@/composables/enginePicker'
import { signatureWEngineOf } from '@/composables/signatureWEngine'
import { CINEMA_LEVEL_MAX, CINEMA_LEVEL_MIN, cinemaLevelOf } from '@/data/cinemaLevel'
import { POTENTIAL_LEVEL_MAX, POTENTIAL_LEVEL_MIN, potentialEnabledOf, potentialLevelOf } from '@/data/potentialLevel'
import { localized } from '@/utils/format'

const props = defineProps<{
  modelValue: CompareSubject | null
  /** 主体从哪个槽位取「存当前」的现场（也是求值时的目标槽） */
  slot: number
  /** 'a' | 'b'：只用于文案 */
  side: 'a' | 'b'
  title: string
}>()

const emit = defineEmits<{ 'update:modelValue': [CompareSubject | null] }>()

const configStore = useConfigStore()
const catalogStore = useCatalogStore()

const agentOptions = computed(() =>
  catalogStore.displayAgents.map(a => ({ value: a.id, label: localized(a.name, a.id) + '（' + a.rarity + '）' })))
const setOptions = computed(() =>
  catalogStore.displayDriveDiscSets.map(s => ({ value: s.id, label: localized(s.name, s.id) })))
const subStatPool = computed<string[]>(() => catalogStore.statRules?.driveDisc.subStatPool ?? [])
const wEngineOptions = computed(() => groupEnginesForAgent(
  catalogStore.displayWEngines,
  props.modelValue?.agentId ? catalogStore.getAgent(props.modelValue.agentId)?.specialty : undefined,
  props.modelValue?.agentId,
))
const totalSteps = computed(() =>
  Object.values(props.modelValue?.subStatAllocation ?? {}).reduce((a, b) => a + b, 0))
const summary = computed(() => {
  const m = props.modelValue
  if (!m) return ''
  const agent = catalogStore.getAgent(m.agentId)
  return (agent ? localized(agent.name, m.agentId) : m.agentId)
    + ' · ' + m.cinemaLevel + '命 · 精' + m.wEngineModLevel
})

function clampMod(v: number | null): number {
  return Math.max(1, Math.min(5, Math.floor(v ?? 1)))
}

/** 一律**整对象替换**（不就地改父组件的对象）：persistedRef 的 deep watch 与「配装变了 ⇒ 结果过期」都靠这个 */
function patch(next: Partial<CompareSubject>) {
  if (!props.modelValue) return
  emit('update:modelValue', { ...props.modelValue, ...next })
}

function patchMainStat(pos: 4 | 5 | 6, stat: string) {
  if (!props.modelValue) return
  const mainStats = { ...props.modelValue.mainStats }
  if (stat) mainStats[pos] = stat as typeof mainStats[4]
  else delete mainStats[pos]
  emit('update:modelValue', { ...props.modelValue, mainStats })
}

function patchSubStat(stat: string, n: number) {
  if (!props.modelValue) return
  const subStatAllocation = { ...props.modelValue.subStatAllocation }
  const safe = Math.max(0, Math.min(54, Math.floor(n)))
  if (safe <= 0) delete subStatAllocation[stat]
  else subStatAllocation[stat] = safe
  emit('update:modelValue', { ...props.modelValue, subStatAllocation })
}

/** 主词条候选：与队伍配置页同源（catalog 的 mainStatPools），不另建白名单 */
function mainStatOptions(pos: number) {
  const pool = catalogStore.statRules?.driveDisc?.mainStatPools?.[String(pos)] ?? []
  return pool.map((s: string) => ({ value: s, label: discStatLabel(s) }))
}

/** 存当前槽位现场（角色 / 影画 / 潜能 / 整套配装一次读全） */
function snapCurrent() {
  const subject = readCompareSubject(props.slot, configStore.team)
  if (!subject.agentId) return
  emit('update:modelValue', subject)
}

/** 套用该角色的专武（保留精炼档）：让「65」这种配置一键可达，不必在下拉里找 */
function useSignature() {
  const m = props.modelValue
  if (!m) return
  const sig = signatureWEngineOf(catalogStore, m.agentId)
  if (sig?.id) patch({ wEngineId: sig.id })
}
</script>

<style scoped>
.cse { border: 1px solid var(--app-border); border-radius: 4px; padding: 8px 10px; margin-bottom: 8px; }
.cse-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
.cse-title { font-size: 12px; font-weight: 600; color: var(--fg-2); }
.cse-head-ops { display: flex; align-items: center; gap: 6px; }
.cse-empty { font-size: 11px; color: var(--fg-3); line-height: 1.6; }
.cse-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-bottom: 6px; }
.cse-label { font-size: 11px; color: var(--fg-3); width: 44px; flex: none; }
.cse-hint { font-size: 11px; color: var(--fg-3); }
.cse-sub { display: flex; gap: 6px; margin-bottom: 6px; }
.cse-stats { display: grid; grid-template-columns: repeat(auto-fill, 150px); gap: 4px 10px; justify-content: start; }
.cse-stat { display: flex; align-items: center; gap: 6px; }
.cse-stat-name { font-size: 11px; color: var(--fg-2); width: 54px; flex: none; }
.cse-foot { font-size: 11px; color: var(--fg-3); }
</style>
