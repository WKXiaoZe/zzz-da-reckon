<template>
  <div class="agent-profile-page">
    <n-card size="small" class="block">
      <template #header>
        <div class="head">
          <span>代理人六维比较图</span>
          <span class="muted">口径：除「价值性价比」除以菲林外，其余各维一律按 <b>0+1 标准</b>（0 命 + 专武 1 精）静态取值，页面不现场跑引擎</span>
        </div>
      </template>

      <p class="intro">
        雷达图把六个单位完全不同的量摆到同一根 0~100 尺子上：<b>每维都有固定基准</b>（不是同批角色 min-max），
        所以同一个角色的轴长不随「这次比了谁」而变。原始值一律在图下的明细表里如实列出——
        <b>没有数据的维度是 null（断轴，不画到圆心）</b>，不是 0 分。
      </p>

      <div v-if="loading" class="muted" style="padding: 20px 8px">数据加载中…</div>
      <n-alert v-else-if="error" type="error" title="加载失败">{{ error }}</n-alert>

      <template v-else>
        <div class="controls">
          <div class="ctl-field">
            <span class="ctl-label">角色（最多叠 {{ MAX_SELECTED }} 个）</span>
            <n-select
              v-model:value="selectedIds"
              :options="agentOptions"
              multiple
              filterable
              size="small"
              max-tag-count="responsive"
              :max="MAX_SELECTED"
              style="width: 420px"
              placeholder="选角色叠加对比"
            />
          </div>
          <div class="ctl-field">
            <span class="ctl-label">快捷</span>
            <div class="quick">
              <n-button size="tiny" @click="selectTop('multiplier')">倍率前 3</n-button>
              <n-button size="tiny" @click="selectTop('attribute')">属性前 3</n-button>
              <n-button size="tiny" @click="selectTop('gold')">加金前 3</n-button>
              <n-button size="tiny" @click="selectedIds = []">清空</n-button>
            </div>
          </div>
        </div>

        <div class="chart-wrap">
          <svg :viewBox="`0 0 ${SVG_W} ${SVG_H}`" class="chart-svg" role="img" aria-label="代理人六维雷达图">
            <!-- 刻度环 -->
            <polygon
              v-for="lvl in RING_LEVELS"
              :key="'ring' + lvl"
              :points="ringPoints(lvl)"
              class="ring"
            />
            <!-- 轴线 -->
            <line
              v-for="(axis, i) in axes"
              :key="'axis' + i"
              :x1="center.cx"
              :y1="center.cy"
              :x2="axis.end.x"
              :y2="axis.end.y"
              class="axis-line"
            />
            <!-- 轴标签（含原始值单位提示） -->
            <text
              v-for="(axis, i) in axes"
              :key="'label' + i"
              :x="axis.label.x"
              :y="axis.label.y"
              :text-anchor="axis.anchor"
              class="axis-name"
            >{{ axis.name }}</text>
            <!-- 每个选中角色一个多边形 -->
            <g v-for="p in polygons" :key="p.agentId">
              <polygon v-if="p.points" :points="p.points" class="series" :style="{ fill: p.color, stroke: p.color }" />
              <circle
                v-for="(pt, i) in p.vertices"
                :key="p.agentId + '-' + i"
                :cx="pt.x"
                :cy="pt.y"
                r="2.5"
                :fill="p.color"
                class="series-dot"
              />
            </g>
          </svg>

          <div class="legend">
            <span v-for="p in polygons" :key="'lg' + p.agentId" class="legend-item">
              <i class="swatch" :style="{ background: p.color }" />
              {{ p.name }}
              <em class="legend-ready">{{ p.ready }}/6 维</em>
            </span>
            <span v-if="polygons.length === 0" class="muted">（选角色后显示）</span>
          </div>
        </div>

        <!-- 明细表：原始值 + 归一化值 + 出处，三列齐全才不会被归一化误导 -->
        <h4 class="detail-title">明细（原始值 / 归一化 / 出处）</h4>
        <div class="detail-table-wrap">
          <table class="detail-table">
            <thead>
              <tr>
                <th>角色</th>
                <th v-for="d in DIMENSIONS" :key="d">{{ DIMENSION_LABELS[d] }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="p in polygons" :key="'row' + p.agentId">
                <td class="name-cell">{{ p.name }}</td>
                <td v-for="d in DIMENSIONS" :key="d" class="num">
                  <template v-if="p.row.dims[d].raw === null">
                    <span class="na">—</span>
                  </template>
                  <template v-else>
                    <span class="raw">{{ fmtRaw(p.row.dims[d].raw) }}</span>
                    <span class="unit">{{ p.row.dims[d].unit }}</span>
                    <span class="norm">{{ p.row.dims[d].normalized!.toFixed(1) }}</span>
                  </template>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <h4 class="detail-title">每维怎么来的（口径与诚实边界）</h4>
        <ul class="notes">
          <li v-for="d in DIMENSIONS" :key="'note' + d">
            <b>{{ DIMENSION_LABELS[d] }}</b>
            <span class="scale">基准 {{ PROFILE_SCALES[d].low }}~{{ PROFILE_SCALES[d].high }} {{ PROFILE_SCALES[d].unit }}</span>
            <span class="cov">覆盖 {{ coverageOf(d) }}</span>
            — {{ PROFILE_SCALES[d].note }}
            <span class="src">来源：{{ polygons[0]?.row.dims[d].source ?? (d === 'ease' ? '本期留空（用户 2026-11-12 裁决）' : '静态产物') }}</span>
            <span v-if="pendingOf(d)" class="pending">⚠ {{ pendingOf(d) }}</span>
          </li>
        </ul>

        <p v-if="generatedAt" class="muted foot">
          静态产物生成于 {{ generatedAt }}；六维口径见 <code>src/composables/agentProfile.ts</code> 文件头。
        </p>
      </template>
    </n-card>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { NAlert, NButton, NCard, NSelect } from 'naive-ui'
import { useCatalogStore } from '@/stores/catalog'
import { fmt } from '@/utils/format'
import { TEAM_PALETTE } from '@/composables/teamColors'
import {
  AGENT_PROFILE_DIMENSIONS,
  DIMENSION_LABELS,
  PROFILE_SCALES,
  computeAgentProfiles,
  profilePolygon,
  radarAxisEnd,
  radarPoint,
  radarRing,
  readyDimensionCount,
  toPolygonPoints,
  type AgentProfileDimension,
  type AgentProfileRow,
  type RadarCenter,
} from '@/composables/agentProfile'

/** 最多叠加几个角色（雷达图叠太多就分不清；用户口径「若干角色叠加」） */
const MAX_SELECTED = 4
const DIMENSIONS = AGENT_PROFILE_DIMENSIONS
const SVG_W = 460
const SVG_H = 400
const RING_LEVELS = [25, 50, 75, 100] as const
const center: RadarCenter = { cx: SVG_W / 2, cy: SVG_H / 2, r: 130 }

const catalogStore = useCatalogStore()
const loading = ref(true)
const error = ref('')
const selectedIds = ref<string[]>([])

onMounted(async () => {
  try {
    await catalogStore.load()
    await catalogStore.loadAgentProfiles()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
    /**
     * 首次进入自动选 3 个角色：空图（只有刻度环）看起来像「页面坏了」，
     * 而本页的用途就是比较——给一个可立刻读的起点，用户再改选。
     * 取倍率维前 3（该维纯静态、全角色都有值，最稳）。
     */
    if (selectedIds.value.length === 0) selectTop('multiplier')
  }
})

/** 全部可玩角色的六维读数（倍率维现算，其余来自静态产物） */
const rows = computed<AgentProfileRow[]>(() => {
  const cat = catalogStore.catalog
  if (!cat) return []
  return computeAgentProfiles({
    agents: cat.agents ?? [],
    agentSkills: cat.agentSkills ?? [],
    generated: catalogStore.agentProfilesFile,
  })
})

const rowById = computed(() => new Map(rows.value.map(r => [r.agentId, r])))

const agentOptions = computed(() =>
  rows.value.map(r => ({ label: r.name + (r.specialty ? '' : ''), value: r.agentId })),
)

const generatedAt = computed(() => catalogStore.agentProfilesFile?.generatedAt ?? '')

/** 选中角色的多边形（颜色按选中清单编号，与队伍对比/图表同一取色口径） */
const polygons = computed(() => {
  const ids = selectedIds.value
  return ids
    .map((id, i) => {
      const row = rowById.value.get(id)
      if (!row) return null
      const pts = profilePolygon(row, center)
      const vertices: { x: number; y: number }[] = []
      if (pts) {
        // 顶点按轴序重算一遍（跳过 null 轴），与 profilePolygon 的遍历顺序一致
        for (let k = 0; k < DIMENSIONS.length; k++) {
          const v = row.dims[DIMENSIONS[k]].normalized
          if (v === null) continue
          vertices.push(radarPoint(k, DIMENSIONS.length, v, center))
        }
      }
      return {
        agentId: id,
        name: row.name,
        row,
        ready: readyDimensionCount(row),
        points: pts ? toPolygonPoints(pts) : null,
        vertices,
        color: TEAM_PALETTE[i % TEAM_PALETTE.length]!,
      }
    })
    .filter((p): p is NonNullable<typeof p> => p !== null)
})

/** 六条轴的端点与标签（标签沿轴外推一点，避免压在刻度环上） */
const axes = computed(() =>
  DIMENSIONS.map((d, i) => {
    const end = radarAxisEnd(i, DIMENSIONS.length, center)
    const labelPos = radarPoint(i, DIMENSIONS.length, 118, center)
    const dx = labelPos.x - center.cx
    return {
      end,
      name: DIMENSION_LABELS[d],
      label: labelPos,
      anchor: Math.abs(dx) < 1 ? 'middle' : dx > 0 ? 'start' : 'end',
    }
  }),
)

function ringPoints(level: number): string {
  return toPolygonPoints(radarRing(level, DIMENSIONS.length, center))
}

function fmtRaw(v: number): string {
  if (Math.abs(v) >= 1000) return fmt(v, 0)
  return fmt(v, 2)
}

/**
 * 某维的**覆盖度**（全表 n/总数，不是选中那几个）：标尺与中位都在分布上说话，
 * 覆盖度是读者判断「这条轴能不能用来排名」的第一手读数——样本越少，越不该据此排名。
 */
function coverageOf(d: AgentProfileDimension): string {
  const total = rows.value.length
  if (total === 0) return '—'
  return rows.value.filter(r => r.dims[d].raw !== null).length + '/' + total
}

/** 某维是否「还没生成」：从任一选中行取 pending 文案（同一批数据，文案相同） */
function pendingOf(d: AgentProfileDimension): string {
  return polygons.value[0]?.row.dims[d].pending ?? ''
}

/** 按某维原始值取前 3（null 视为无穷小，不入选）——骨架期的实用快捷键 */
function selectTop(d: AgentProfileDimension): void {
  selectedIds.value = rows.value
    .filter(r => r.dims[d].raw !== null)
    .sort((a, b) => (b.dims[d].raw ?? 0) - (a.dims[d].raw ?? 0))
    .slice(0, Math.min(3, MAX_SELECTED))
    .map(r => r.agentId)
}

</script>

<style scoped>
.agent-profile-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.block {
  padding-bottom: 8px;
}

.head {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: baseline;
}

.muted {
  color: var(--fg-3);
  font-size: 12px;
}

.intro {
  margin: 0 0 10px;
  font-size: 12px;
  line-height: 1.7;
  color: var(--app-text-dim);
}

.controls {
  display: flex;
  gap: 16px;
  align-items: flex-end;
  flex-wrap: wrap;
  margin-bottom: 10px;
}

.ctl-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.ctl-label {
  font-size: 11px;
  color: var(--fg-3);
}

.quick {
  display: flex;
  gap: 6px;
}

.chart-wrap {
  display: flex;
  flex-direction: column;
  align-items: center;
}

.chart-svg {
  width: 100%;
  max-width: 560px;
  height: auto;
}

.ring {
  fill: none;
  stroke: var(--line);
  stroke-width: 1;
}

.axis-line {
  stroke: var(--line);
  stroke-width: 1;
}

.axis-name {
  fill: var(--app-text-dim);
  font-size: 11px;
}

.series {
  fill-opacity: 0.14;
  stroke-width: 1.8;
  stroke-linejoin: round;
}

.series-dot {
  stroke: var(--app-panel);
  stroke-width: 0.5;
}

.legend {
  display: flex;
  gap: 14px;
  flex-wrap: wrap;
  justify-content: center;
  margin-top: 4px;
  font-size: 12px;
  color: var(--app-text-dim);
}

.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.swatch {
  width: 10px;
  height: 10px;
  border-radius: 2px;
  display: inline-block;
}

.legend-ready {
  color: var(--fg-3);
  font-style: normal;
  font-size: 11px;
}

.detail-title {
  margin: 14px 0 6px;
  font-size: 13px;
  color: var(--app-text-solid);
}

.detail-table-wrap {
  overflow-x: auto;
}

.detail-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}

.detail-table th,
.detail-table td {
  border-bottom: 1px solid var(--app-border);
  padding: 5px 8px;
  text-align: right;
  white-space: nowrap;
}

.detail-table th:first-child,
.detail-table td:first-child {
  text-align: left;
}

.name-cell {
  color: var(--app-text);
}

.num .raw {
  color: var(--app-text-solid);
}

.num .unit {
  color: var(--fg-3);
  margin-left: 2px;
  font-size: 10px;
}

.num .norm {
  margin-left: 6px;
  color: var(--app-primary);
  font-weight: 600;
}

.na {
  color: var(--app-text-dim);
}

.notes {
  margin: 0;
  padding-left: 18px;
  font-size: 12px;
  line-height: 1.75;
  color: var(--app-text-dim);
}

.notes .scale {
  color: var(--fg-3);
  margin-left: 6px;
  font-size: 11px;
}

.notes .src {
  display: block;
  color: var(--fg-3);
  font-size: 11px;
}

.notes .cov {
  color: var(--fg-3);
  margin-left: 6px;
  font-size: 11px;
}

.notes .pending {
  color: var(--c-warning);
  font-size: 11px;
}

.foot {
  margin-top: 10px;
}
</style>
