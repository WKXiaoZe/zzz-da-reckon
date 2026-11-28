<template>
  <n-card size="small" :bordered="true" class="point-override-card">
    <template #header>
      <div class="po-head">
        <span class="po-title">{{ title }}</span>
        <n-tag v-if="overrides.length > 0" size="tiny" type="warning" :bordered="false">
          已修改 {{ overrides.length }} 项
        </n-tag>
        <n-tag v-else size="tiny" :bordered="false">未修改</n-tag>
        <span class="po-sub">{{ subtitle }}</span>
      </div>
    </template>

    <div class="po-note">
      改动只作用于<b>这一个计算点</b>，不改当前全局现场。改完点「<b>重算这一点</b>」得到新读数；
      下方「改动清单」会随图一起展示，别人一眼能看到这张图被改了什么。
    </div>

    <!-- ① 快速旋钮：只列本点队伍里真实存在的槽位/角色，空槽不列 -->
    <div v-if="slotRows.length > 0" class="po-group">
      <div class="po-group-title">队伍（逐槽）</div>
      <div v-for="row in slotRows" :key="'slot' + row.slot" class="po-row">
        <span class="po-label">
          <span class="po-slot">{{ row.slot + 1 }}</span>{{ row.name }}
        </span>
        <div class="po-controls">
          <label class="po-field" title="影画（命座）0–6；改它会让限定金同步变化">
            <span class="po-field-label">影画</span>
            <n-input-number
              :value="row.cinema" :min="0" :max="6" :step="1" size="tiny" style="width: 74px"
              @update:value="v => setKnob('cinema', String(row.slot), v)"
            />
          </label>
          <label class="po-field" title="音擎精炼 1–5">
            <span class="po-field-label">精炼</span>
            <n-input-number
              :value="row.mod" :min="1" :max="5" :step="1" size="tiny" style="width: 74px"
              @update:value="v => setKnob('wengineMod', String(row.slot), v)"
            />
          </label>
          <label class="po-field" title="潜能等级 1–6">
            <span class="po-field-label">潜能</span>
            <n-input-number
              :value="row.potential" :min="1" :max="6" :step="1" size="tiny" style="width: 74px"
              @update:value="v => setKnob('potentialLevel', String(row.slot), v)"
            />
          </label>
        </div>
      </div>
    </div>

    <!-- ② 敌人 / 战斗口径 -->
    <div class="po-group">
      <div class="po-group-title">敌人与战斗口径</div>
      <div class="po-row">
        <span class="po-label">敌人血量</span>
        <n-input-number
          :value="enemyHp" :min="0" :step="10000" size="tiny" style="width: 160px"
          @update:value="v => setKnob('enemyHp', '', v)"
        />
      </div>
      <div class="po-row">
        <span class="po-label">战斗时间</span>
        <n-input-number
          :value="battleTime" :min="1" :step="10" size="tiny" style="width: 120px"
          @update:value="v => setKnob('battleTime', '', v)"
        />
        <span class="po-unit">s</span>
      </div>
      <div class="po-row">
        <span class="po-label">锁定失衡次数</span>
        <n-input-number
          :value="stunCountLock" :min="-1" :step="1" size="tiny" style="width: 120px"
          @update:value="v => setKnob('stunCountLock', '', v)"
        />
        <span class="po-unit">次（-1 = 不锁）</span>
      </div>
    </div>

    <!-- ③ 改动清单（**图注同源**：图上也渲染这份，见 `overrideLegendText`） -->
    <div class="po-group">
      <div class="po-group-title">改动清单<span class="po-hint">（这张图做过的修改，随图展示）</span></div>
      <div v-if="overrides.length === 0" class="po-empty">还没有改动。改上面的任意一项就会记在这里，可逐条撤销。</div>
      <div v-else class="po-chips">
        <n-tag
          v-for="o in overrides" :key="o.id" size="small" type="warning" closable :bordered="false"
          :title="describeOverride(o)" @close="emit('update:overrides', removeOverride(overrides, o.id))"
        >{{ describeOverride(o) }}</n-tag>
        <n-button size="tiny" quaternary @click="emit('update:overrides', clearOverrides())">全部撤销</n-button>
      </div>
    </div>

    <!-- ④ 运算 -->
    <div class="po-actions">
      <n-button type="primary" size="small" :loading="loading" :disabled="!canRecompute" @click="emit('recompute')">
        重算这一点
      </n-button>
      <n-button v-if="result" size="small" tertiary @click="emit('apply-to-team')">把这份改动写回当前队伍</n-button>
      <span v-if="disabledReason" class="po-disabled">{{ disabledReason }}</span>
      <span v-else-if="result?.ms != null" class="po-cost">上次重算 {{ fmt(result.ms, 0) }} ms</span>
    </div>

    <!-- ⑤ 结果 + 约束核对 -->
    <div v-if="result" class="po-result">
      <div class="po-damage">
        <span class="po-damage-value">{{ fmt(result.damage, 0) }}</span>
        <span class="po-damage-label">总伤害</span>
        <span class="po-delta" :class="result.deltaDamage >= 0 ? 'up' : 'down'">
          {{ result.deltaDamage >= 0 ? '+' : '' }}{{ fmt(result.deltaDamage, 0) }}
          <template v-if="result.deltaPct != null">（{{ result.deltaPct >= 0 ? '+' : '' }}{{ fmt(result.deltaPct * 100, 2) }}%）</template>
        </span>
      </div>
      <div class="po-checks">
        <div
          v-for="c in result.checks" :key="c.id" class="po-check"
          :class="c.changed ? 'changed' : 'same'"
        >
          <span class="po-check-label">{{ c.label }}</span>
          <span class="po-check-value">{{ c.before }} → {{ c.after }}</span>
          <span v-if="c.detail" class="po-check-detail">{{ c.detail }}</span>
        </div>
      </div>
      <div v-if="changedChecks.length > 0" class="po-warn">
        ⚠ 这次改动动了同场对比的前提：{{ changedChecks.map(c => c.label).join('、') }}。图表已按「非同等条件」标注。
      </div>
    </div>
    <div v-else-if="!disabledReason" class="po-empty">
      改完点「重算这一点」。没有改动时重算 = 核对这一点的原读数（用于确认现场重放可信）。
    </div>
  </n-card>
</template>

<script setup lang="ts">
/**
 * **点覆盖编辑面板**（用户 2026-11-29：「可以对已经计算的内容进行局部修改，然后局部重算画出新的图」）。
 *
 * 可复用：**任何比较页**（队伍对比 / 位置对比 / 自由对比 / 记录板…）点中一个已算完的点后，
 * 把它挂上去即可——面板只管「改哪些项」和「重算结果是啥」，不认页面、不认图型。
 *
 * ## 三个不能省的东西
 *
 * 1. **改动清单随图展示**：用户原话「需要标注该图做了哪些修改」⇒ 清单是**结果的一部分**，
 *    不是后台设置（`overrideLegendText` 与图注同源，见 `views/PointLabPage.vue`）。
 * 2. **金数等前提翻转必须标红**：`PointRecomputeResult.checks` 里 `changed` 的项会渲染成警告条
 *    （「6 金对比里偷偷混进 36 金」正是这条要拦的）。
 * 3. **撤销粒度到单条**：每枚 chip 可关；「全部撤销」回到分析器原本算出来的那个点。
 *
 * 组件是**受控**的：`overrides` 由父组件持有（`v-model:overrides`），本组件不存状态——
 * 同一个点在不同页面/不同图里共享同一份覆盖清单。
 */
import { computed } from 'vue'
import { NCard, NTag, NInputNumber, NButton } from 'naive-ui'
import { fmt } from '@/utils/format'
import {
  POINT_KNOB_BY_ID,
  clearOverrides,
  describeOverride,
  removeOverride,
  upsertOverride,
} from '@/composables/pointOverride'
import type { PointOverride, PointRecomputeResult } from '@/types/pointOverride'

/** 一个槽位的当前读数（父组件从该点现场里取；空槽不传） */
export interface PointOverrideSlotRow {
  slot: number
  name: string
  cinema: number | null
  mod: number | null
  potential: number | null
}

const props = defineProps<{
  /** 面板标题（如「散点·3金档」「记录板·某版本」） */
  title: string
  /** 副标题：说明改的是哪个点（父组件拼，如「艾莲 C0 R1 · 木桩」） */
  subtitle?: string
  overrides: PointOverride[]
  slots: PointOverrideSlotRow[]
  enemyHp: number | null
  battleTime: number | null
  stunCountLock: number | null
  result: PointRecomputeResult | null
  loading?: boolean
  /** 不能重算的原因（空 = 可重算）；如「该点没有采现场」 */
  disabledReason?: string
}>()

const emit = defineEmits<{
  (e: 'update:overrides', value: PointOverride[]): void
  (e: 'recompute'): void
  /** 把这份覆盖写回当前 UI 队伍（用户确认后由父组件调 store setter） */
  (e: 'apply-to-team'): void
}>()

const slotRows = computed(() => props.slots)

const canRecompute = computed(() => !props.loading && !props.disabledReason)

const changedChecks = computed(() => (props.result?.checks ?? []).filter(c => c.changed))

/** 写一个旋钮值（`null` = 用户清空了输入框 ⇒ 撤销该项，而不是写 0） */
function setKnob(knobId: string, param: string, raw: number | null) {
  const knob = POINT_KNOB_BY_ID.get(knobId)
  if (!knob) return
  const path = knob.pathOf(param)
  if (!path) return
  if (raw === null) {
    // 清空 = 撤销这一项（不写 0：写 0 会把「没填」变成「填了 0」）
    emit('update:overrides', props.overrides.filter(o => o.path !== path))
    return
  }
  if (!Number.isFinite(raw)) return
  emit('update:overrides', upsertOverride(props.overrides, knob, param, raw))
}
</script>

<style scoped>
.point-override-card { margin-bottom: 12px; }
.po-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.po-title { font-size: 14px; font-weight: 600; color: var(--app-text-solid); }
.po-sub { font-size: 12px; color: var(--app-text-dim); }
.po-note {
  font-size: 12px; line-height: 1.6; color: var(--app-text-dim);
  background: var(--app-inset); border-radius: 6px; padding: 6px 10px; margin-bottom: 10px;
}
.po-group { margin-bottom: 10px; }
.po-group-title {
  font-size: 12px; font-weight: 600; color: var(--app-text);
  padding-bottom: 4px; margin-bottom: 6px; border-bottom: 1px solid var(--app-border);
}
.po-hint { font-weight: 400; color: var(--app-text-dim); margin-left: 4px; }
.po-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 3px 0; }
.po-label { font-size: 12px; color: var(--app-text); min-width: 120px; display: inline-flex; align-items: center; gap: 6px; }
.po-slot {
  display: inline-flex; align-items: center; justify-content: center;
  width: 16px; height: 16px; border-radius: 4px; font-size: 10px;
  background: var(--app-inset); color: var(--app-text-dim);
}
.po-controls { display: flex; gap: 10px; flex-wrap: wrap; }
.po-field { display: inline-flex; align-items: center; gap: 4px; }
.po-field-label { font-size: 11px; color: var(--app-text-dim); }
.po-unit { font-size: 11px; color: var(--app-text-dim); }
.po-empty { font-size: 12px; color: var(--app-text-dim); padding: 4px 0; }
.po-chips { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.po-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin: 10px 0; }
.po-cost, .po-disabled { font-size: 12px; color: var(--app-text-dim); }
.po-result { border-top: 1px solid var(--app-border); padding-top: 10px; }
.po-damage { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.po-damage-value { font-size: 20px; font-weight: 700; color: var(--app-text-solid); }
.po-damage-label { font-size: 12px; color: var(--app-text-dim); }
.po-delta { font-size: 13px; font-weight: 600; }
.po-delta.up { color: #4ade80; }
.po-delta.down { color: #f87171; }
.po-checks { display: flex; flex-direction: column; gap: 2px; margin-top: 8px; }
.po-check { display: flex; align-items: baseline; gap: 8px; font-size: 12px; flex-wrap: wrap; }
.po-check-label { min-width: 96px; color: var(--app-text-dim); }
.po-check-value { color: var(--app-text); }
.po-check.changed .po-check-value { color: #fbbf24; font-weight: 600; }
.po-check-detail { color: var(--app-text-dim); font-size: 11px; flex-basis: 100%; padding-left: 104px; }
.po-warn {
  margin-top: 8px; font-size: 12px; line-height: 1.6; color: #fbbf24;
  background: rgba(251, 191, 36, 0.08); border: 1px solid rgba(251, 191, 36, 0.3);
  border-radius: 6px; padding: 6px 10px;
}
</style>
