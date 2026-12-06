<template>
  <div class="custom-teams">
    <div v-if="originalPresets.length > 0" class="ct-originals">
      <div class="ct-head">
        <span class="ct-title">原始队伍</span>
        <span class="ct-hint">删除只取消本次对比，不改共享预设</span>
      </div>
      <div v-for="preset in originalPresets" :key="preset.id" class="ct-row ct-team-card" data-team-card="original">
        <span class="ct-original-name" :title="preset.name">{{ preset.name }}</span>
        <n-button size="tiny" quaternary @click="duplicateOriginal(preset)">复制</n-button>
        <n-button size="tiny" quaternary type="error" @click="removeOriginal(preset.id)">删除</n-button>
      </div>
    </div>
    <div class="ct-head">
      <span class="ct-title">预选队伍</span>
      <n-button size="tiny" secondary @click="onAdd">+ 新建</n-button>
      <n-button
        size="tiny"
        secondary
        :type="showGroup ? 'primary' : 'default'"
        title="固定两人 + 第三位多选候选 ⇒ 一次建一批队（如「挽昼+诺姆+X」逐个 X）"
        @click="showGroup = !showGroup"
      >创建组（批量建队）</n-button>
      <span v-if="store.defs.length > 0" class="ct-hint">共 {{ store.defs.length }} 支</span>
    </div>

    <!-- 创建组（用户 2026-10-29：「固定两人，剩下一个位置从某个位置里面多选，批量设置多个队伍」） -->
    <div v-if="showGroup" class="ct-group">
      <div class="ct-group-row">
        <span class="ct-group-label">变化槽位</span>
        <n-select
          class="ct-group-slot"
          size="tiny"
          :value="groupVarying"
          :options="varyingOptions"
          title="候选依次填进这一槽；另外两个槽由下面的「固定」决定"
          @update:value="v => { groupVarying = v as 0 | 1 | 2; groupStatus = '' }"
        />
        <template v-for="s in fixedSlots" :key="s">
          <span class="ct-group-label">固定·{{ slotLabels[s] }}</span>
          <n-select
            class="ct-group-agent"
            size="tiny"
            clearable
            filterable
            :value="groupFixed[s] ?? null"
            :options="agentOptions"
            :placeholder="slotLabels[s]"
            @update:value="v => { groupFixed[s] = v; groupStatus = '' }"
          />
        </template>
      </div>
      <div class="ct-group-row">
        <span class="ct-group-label">候选（多选）</span>
        <n-select
          class="ct-group-cands"
          size="tiny"
          multiple
          filterable
          max-tag-count="responsive"
          :value="groupCandidates"
          :options="agentOptions"
          placeholder="每个候选建一支队"
          @update:value="v => { groupCandidates = v; groupStatus = '' }"
        />
        <span class="ct-group-label">新队配置码</span>
        <n-input
          class="ct-code"
          size="tiny"
          :value="groupCode"
          placeholder="可留空"
          :status="groupCodeInvalid ? 'error' : undefined"
          title="选填：写进新建队伍的三个槽（两位数字：左影画 0-6 / 右精炼 0-5，如 01）；留空 = 三槽都不固定（走 01 基线/加金）"
          @update:value="v => { groupCode = v; groupStatus = '' }"
        />
        <n-button size="tiny" type="primary" :disabled="!canCreateGroup" :title="createTitle" @click="onCreateGroup">
          创建 {{ groupCandidates.length }} 支队
        </n-button>
        <span v-if="groupStatus" class="ct-group-status">{{ groupStatus }}</span>
      </div>
      <div class="ct-group-tip">
        {{ fixedSlots.map(s => `固定·${slotLabels[s]}`).join(' + ') }} + 候选逐个进「{{ slotLabels[groupVarying] }}」
        ⇒ <b>每个候选一支队</b>；成员与配置码都相同的队（已在清单里的）自动跳过并计入提示。
        新建的队伍会<b>自动勾选</b>，可直接去算难度曲线。
      </div>
    </div>

    <div v-if="store.defs.length === 0" class="ct-empty">
      还没有预选队伍。新建后自填槽位成员（可留空），即可与预设队伍一起对比。
    </div>

    <div v-for="def in store.defs" :key="def.id" class="ct-row ct-team-card" data-team-card="preset">
      <n-checkbox
        :checked="selectedIds.includes(def.id)"
        @update:checked="v => toggle(def.id, v)"
      />
      <n-input
        class="ct-name"
        size="tiny"
        :value="def.name"
        :placeholder="store.displayName(def)"
        @update:value="v => store.setName(def.id, v)"
      />
      <template v-for="slot in SLOTS" :key="slot">
        <n-select
          class="ct-slot"
          size="tiny"
          clearable
          filterable
          :value="def.team[slot] || null"
          :options="agentOptions"
          :placeholder="slotLabels[slot]"
          @update:value="v => store.setSlot(def.id, slot, v)"
        />
        <n-input
          class="ct-code"
          size="tiny"
          :value="codeText(def, slot)"
          :placeholder="'配置码'"
          :status="codeInvalid(def, slot) ? 'error' : undefined"
          :title="'该槽固定配装：左=影画 0-6、右=精炼 0-5（20 = 2命无专武）。留空 = 不固定（走 01 基线/加金）'"
          @focus="activeCell = { id: def.id, slot }"
          @paste="event => pasteCodes(event, def.id, slot)"
          @update:value="v => onCode(def.id, slot, v)"
        />
      </template>
      <span v-if="showInteractions" class="ct-hint">{{ baseGoldOf(store.toCustomPreset(def)) }} 金</span>
      <n-popover v-if="showInteractions" trigger="click" placement="bottom">
        <template #trigger><n-button size="tiny" quaternary>操作次数</n-button></template>
        <div v-for="slot in SLOTS.filter(slot => def.team[slot])" :key="slot" class="ct-group-row">
          <span class="ct-group-label">{{ slotLabels[slot] }}</span>
          <label v-for="action in interactionFields" :key="action.value" class="ct-group-label">
            {{ action.label }}
            <n-input-number
              size="tiny" :min="0" :precision="0" :show-button="false" style="width: 64px"
              :value="def.interactions?.find(item => (item.slot ?? 0) === slot && item.type === action.value)?.count ?? null"
              @update:value="value => store.setInteraction(def.id, slot, action.value, value)"
            />
          </label>
        </div>
      </n-popover>
      <n-button size="tiny" quaternary @click="duplicate(def.id)">复制</n-button>
      <n-popover
        :show="removeConfirmId === def.id"
        trigger="click"
        placement="bottom"
        @update:show="show => onRemovePopover(def.id, show)"
      >
        <template #trigger><n-button size="tiny" quaternary type="error">删除</n-button></template>
        <div class="ct-remove-confirm">
          <div>从清单删除这支预选队伍？</div>
          <div class="ct-remove-actions">
            <n-button size="tiny" @click="cancelRemove(def.id)">仅取消勾选</n-button>
            <n-button size="tiny" type="error" @click="remove(def.id)">从清单删除</n-button>
          </div>
        </div>
      </n-popover>
    </div>

    <!-- 批量配置码（用户 2026-10-29：「配置码也支持批量修改，比如全填 01」）——写的是
         **队伍自带**的槽位码（CustomTeamDef.slotCodes，配置跟着队伍走） -->
    <div v-if="activeCell && store.defs.length > 1" class="ct-head">
      <span class="ct-hint">{{ activeCellLabel }}</span>
      <label class="ct-head ct-hint">
        目标行数
        <n-input-number v-model:value="fillLength" :min="1" :max="store.defs.length" :precision="0" size="tiny" style="width: 78px" />
      </label>
      <n-button size="tiny" @click="fillCodes(false)">向下填充</n-button>
      <n-button size="tiny" @click="fillCodes(true)">续填序列</n-button>
    </div>
    <div v-if="fillStatus" aria-live="polite" class="ct-hint">{{ fillStatus }}</div>
    <SlotCodeBatchBar
      v-if="store.defs.length > 0"
      label="批量配置码"
      :scopes="batchScopes"
      :apply="applyBatchCodes"
    />
  </div>
</template>

<script setup lang="ts">
/**
 * 自定义队伍编辑器（用户 2026-10-11：「点了职业和属性后就不能加其他队伍了…这不够自由」）。
 *
 * 两个对比页（队伍对比 / 位置对比）共用本组件：**编辑 + 勾选**都在这，页面只负责把
 * `selectedIds` 接进自己的多选绑定。这样做的理由：两页的预设选择器已经是同一个 composable
 * （CC-482），自定义队再各写一份必然分叉（历史上这类跨页克隆被 jscpd 抓到过 32 行）。
 *
 * 模型与物化口径在 `composables/customTeams.ts`（自定义队 → TeamPreset）；本组件只管交互。
 * 空槽是有意的：引擎按位压缩（AGENTS §2），少于 3 人也能算，故不强制选满。
 *
 * ## 创建组（2026-10-29）
 *
 * 用户原话：「自定义队伍需要一个创建组的功能，固定两人，剩下一个位置从某个位置里面多选，
 * 批量设置多个队伍」。逐支手填三个下拉在「同两人 + 换第三个」这类对比里是纯体力活
 * （挽昼系一次十几支队），所以给一个**批量建队**入口：固定两人 + 候选多选 ⇒ 每候选一支队。
 * 语义与去重口径在 `customTeams.ts#createGroup`（含「码不同 ⇒ 是另一支队」这条）。
 */
import { computed, ref } from 'vue'
import { NButton, NCheckbox, NInput, NInputNumber, NPopover, NSelect } from 'naive-ui'
import { useCatalogStore } from '@/stores/catalog'
import { useCustomTeamsStore, CUSTOM_TEAM_PREFIX, type CustomTeamDef } from '@/composables/customTeams'
import SlotCodeBatchBar from '@/components/SlotCodeBatchBar.vue'
import { formatSetupCode, parseSetupCode } from '@/utils/setupCode'
import { localized } from '@/utils/format'
import { baseGoldOf } from '@/composables/teamCompare'
import type { TeamPreset } from '@/types/teamPreset'

/**
 * 逐槽配置码的**编辑态**（用户 2026-10-25：「队友是固定65丽娜61克拉蕾」「比较同样克拉蕾和丽娜配置的
 * 不同配置诺姆的难度曲线」）。
 *
 * 为什么不把输入框直接绑到 store 的 `slotCodes`：配置码是**两位文本**，而 store 里存的是
 * `{cinema, wengine}`。输入过程中必然经过「只打了 1 位」的非法中间态——若直接写 store，
 * 那个中间态会被 parse 成 `null`（= 不固定），用户打第二个字符时锁已经悄悄解除了。
 * 所以文本留在组件本地，只有**解析成功**才写 store；留空 = 显式清空。
 *
 * ⚠ 批量写码（`applyBatchCodes`）之后必须**丢掉对应队伍的草稿**，否则输入框仍显示旧文本
 * （草稿是首次渲染时从 store 抄下来的，不丢就永远不回读）——用户会以为批量没生效。
 */
const codeDrafts = ref<Record<string, [string, string, string]>>({})

function draftOf(def: CustomTeamDef): [string, string, string] {
  const existing = codeDrafts.value[def.id]
  if (existing) return existing
  const fromStore = [0, 1, 2].map(i => {
    const c = def.slotCodes?.[i]
    return c ? formatSetupCode(c) : ''
  }) as [string, string, string]
  codeDrafts.value = { ...codeDrafts.value, [def.id]: fromStore }
  return fromStore
}

function dropDrafts(ids: readonly string[]) {
  const next = { ...codeDrafts.value }
  for (const id of ids) delete next[id]
  codeDrafts.value = next
}

function codeText(def: CustomTeamDef, slot: number): string {
  return draftOf(def)[slot]
}

function codeInvalid(def: CustomTeamDef, slot: number): boolean {
  const t = draftOf(def)[slot].trim()
  return t !== '' && parseSetupCode(t) === null
}

function onCode(id: string, slot: 0 | 1 | 2, text: string) {
  const def = store.byId(id)
  if (!def) return
  const cur = [...draftOf(def)] as [string, string, string]
  cur[slot] = text
  codeDrafts.value = { ...codeDrafts.value, [id]: cur }
  const code = text.trim() === '' ? null : parseSetupCode(text)
  // 非法中间态**不写 store**（保持上一次的有效值），只在 UI 标红
  if (text.trim() !== '' && code === null) return
  store.setSlotCode(id, slot, code)
}

const props = defineProps<{
  /** 已选队伍 id（与预设队共用一个数组；本组件只增删属于自定义队的那些） */
  selectedIds: string[]
  numberedSlots?: boolean
  showInteractions?: boolean
  /** 已勾选的共享预设原队；复制会生成预选队，删除只取消当前勾选。 */
  originalPresets?: TeamPreset[]
}>()
const emit = defineEmits<{ 'update:selectedIds': [string[]] }>()

const store = useCustomTeamsStore()
const catalogStore = useCatalogStore()

/** 槽位号（0=主C / 1=击破 / 2=辅助，与预设库槽位约定一致） */
const SLOTS = [0, 1, 2] as const
const slotLabels = computed(() => props.numberedSlots ? ['1 号位', '2 号位', '3 号位'] : ['主C位', '击破位', '支援位'])

/** 角色下拉：全目录（含 hidden 之外的全部可见角色），标签 = 中文名 */
const agentOptions = computed(() =>
  catalogStore.displayAgents.map(a => ({ value: a.id, label: localized(a.name, a.id) })),
)

const interactionFields = [
  { value: 'parry', label: '弹刀' },
  { value: 'dodge', label: '闪反' },
  { value: 'block', label: '格挡' },
  { value: 'tauntCancel', label: '嘲讽取消' },
]

const selectedIds = computed(() => props.selectedIds)
const originalPresets = computed(() => props.originalPresets ?? [])
const removeConfirmId = ref<string>()

function toggle(id: string, on: boolean) {
  const next = on
    ? [...props.selectedIds, id]
    : props.selectedIds.filter(x => x !== id)
  emit('update:selectedIds', next)
}

function onAdd() {
  const def = store.add()
  // 新建即勾选：用户点「+ 新建」的意图就是「把这队加进对比」，再让他手动勾一次是多余动作
  emit('update:selectedIds', [...props.selectedIds, def.id])
}

function duplicate(id: string) {
  const copy = store.duplicate(id)
  if (copy) toggle(copy.id, true)
}

function duplicateOriginal(preset: TeamPreset) {
  const ids = store.copyConfigurations(preset, [{
    name: `${preset.name}（副本）`,
    slotCodes: preset.slotCodes,
  }])
  if (ids[0]) toggle(ids[0], true)
}

function removeOriginal(id: string) {
  toggle(id, false)
}

function onRemovePopover(id: string, show: boolean) {
  removeConfirmId.value = show ? id : undefined
}

function cancelRemove(id: string) {
  removeConfirmId.value = undefined
  toggle(id, false)
}

function remove(id: string) {
  removeConfirmId.value = undefined
  store.remove(id)
  dropDrafts([id])
  if (activeCell.value?.id === id) activeCell.value = undefined
  toggle(id, false)
}

// ============ 创建组（批量建队）============
const showGroup = ref(false)
/** 变化槽位（缺省支援位：最常见的对比是「同两人、换第三个」） */
const groupVarying = ref<0 | 1 | 2>(2)
/** 固定成员（槽位 → 角色 id）；变化槽那一格不参与 */
const groupFixed = ref<Record<number, string | null>>({ 0: null, 1: null, 2: null })
const groupCandidates = ref<string[]>([])
const groupCode = ref('')
const groupStatus = ref('')

const varyingOptions = computed(() => SLOTS.map(s => ({ value: s, label: slotLabels.value[s] })))
const fixedSlots = computed(() => SLOTS.filter(s => s !== groupVarying.value))
const groupCodeInvalid = computed(() => groupCode.value.trim() !== '' && parseSetupCode(groupCode.value) === null)
const canCreateGroup = computed(() => groupCandidates.value.length > 0 && !groupCodeInvalid.value)
const createTitle = computed(() => {
  if (groupCandidates.value.length === 0) return '先在「候选」里多选几个角色'
  if (groupCodeInvalid.value) return '配置码格式错误：要两位数字（左命座 0-6 / 右精炼 0-5）'
  return `建 ${groupCandidates.value.length} 支队：${fixedSlots.value.map(s => slotLabels.value[s]).join(' + ')} 固定，候选逐个进${slotLabels.value[groupVarying.value]}`
})

function onCreateGroup() {
  const code = groupCode.value.trim() === '' ? null : parseSetupCode(groupCode.value)
  const res = store.createGroup({
    varyingSlot: groupVarying.value,
    fixed: fixedSlots.value.map(s => ({ slot: s, agentId: groupFixed.value[s] ?? '' })),
    candidates: groupCandidates.value,
    code,
  })
  groupStatus.value = res.created.length > 0
    ? `已建 ${res.created.length} 支队${res.skipped > 0 ? `（跳过 ${res.skipped} 个：已有同队或目录里没有）` : ''}`
    : `没有新建（${res.skipped} 个候选都已有同队或目录里没有）`
  if (res.created.length > 0) emit('update:selectedIds', [...props.selectedIds, ...res.created])
}

// ============ 批量配置码 ============
/** 作用范围：默认全量，可选「仅勾选」——批量最危险的错误是**改错了对象**，范围必须看得见 */
const batchScopes = computed(() => [
  { label: '全部预选队伍', ids: store.defs.map(d => d.id) },
  { label: '仅勾选', ids: props.selectedIds.filter(id => id.startsWith(CUSTOM_TEAM_PREFIX)) },
])

const activeCell = ref<{ id: string; slot: number }>()
const fillStatus = ref('')
const fillLength = ref<number | null>(1)
const activeCellLabel = computed(() => {
  const cell = activeCell.value
  const source = cell && store.byId(cell.id)
  return source && cell ? store.displayName(source) + ' · ' + slotLabels.value[cell.slot] : ''
})

function pasteCodes(event: ClipboardEvent, id: string, slot: number) {
  const text = event.clipboardData?.getData('text/plain') ?? ''
  const matrix = text.replace(/\r\n?/g, '\n').replace(/\n$/, '')
  if (!/[\t\n]/.test(matrix)) return
  event.preventDefault()
  const rows = matrix.split('\n').map(row => row.split('\t').map(cell => cell.trim()))
  if (rows.some(row => row.some(cell => cell && !parseSetupCode(cell)))) {
    fillStatus.value = '粘贴内容含无效配置码，未写入。'
    return
  }
  const startRow = store.defs.findIndex(def => def.id === id)
  if (startRow < 0 || rows.length > store.defs.length - startRow || rows.some(row => row.length > 3 - slot)) {
    fillStatus.value = '粘贴区域超出队伍表，请先添加所需的行。'
    return
  }
  const updated = store.pasteCodes(id, slot, rows.map(row => row.map(cell => parseSetupCode(cell))))
  dropDrafts(updated)
  fillStatus.value = '已粘贴 ' + updated.length + ' 行。'
}

function fillCodes(sequence: boolean) {
  const cell = activeCell.value
  if (!cell) return
  const index = store.defs.findIndex(def => def.id === cell.id)
  const first = store.defs[index]?.slotCodes?.[cell.slot]
  const second = sequence ? store.defs[index + 1]?.slotCodes?.[cell.slot] : first
  if (!first || !second) {
    fillStatus.value = sequence ? '序列需要相邻两行作为起点。' : '请先填写起始配置码。'
    return
  }
  const cinemaStep = second.cinema - first.cinema
  const engineStep = second.wengine - first.wengine
  const firstTarget = index + (sequence ? 2 : 1)
  const target = store.defs[firstTarget]
  if (!target) return
  const rows: Array<Array<{ cinema: number; wengine: number }>> = []
  const end = Math.min(store.defs.length, firstTarget + (fillLength.value ?? 1))
  for (let row = firstTarget; row < end; row++) {
    const cinema = first.cinema + (row - index) * cinemaStep
    const wengine = first.wengine + (row - index) * engineStep
    if (cinema < 0 || cinema > 6 || wengine < 0 || wengine > 5) break
    rows.push([{ cinema, wengine }])
  }
  const updated = store.pasteCodes(target.id, cell.slot, rows)
  dropDrafts(updated)
  fillStatus.value = '已填充 ' + updated.length + ' 行。'
}

/** 写进队伍自带的 slotCodes（配置跟着队伍走）；text 为空 = 清这几个槽 */
function applyBatchCodes(text: string, slots: readonly number[], ids: readonly string[]): number {
  const code = text.trim() === '' ? null : parseSetupCode(text)
  const n = store.setCodesMany(ids, slots, code)
  dropDrafts(ids)
  return n
}
</script>

<style scoped>
.custom-teams { margin-top: 8px; }
.ct-head { display: flex; align-items: center; gap: 8px; }
.ct-title { font-size: 12px; color: var(--fg-2); }
.ct-hint { font-size: 11px; color: var(--fg-3); }
.ct-empty { font-size: 12px; color: var(--fg-2); margin-top: 6px; }
.ct-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 6px; }
.ct-originals { margin-bottom: 10px; }
.ct-team-card { padding: 6px 8px; border: 1px solid var(--app-border); border-radius: 4px; background: var(--app-panel); }
.ct-original-name { flex: 1; min-width: 180px; color: var(--fg-2); font-size: 12px; }
.ct-remove-confirm { display: grid; gap: 8px; max-width: 240px; }
.ct-remove-actions { display: flex; justify-content: flex-end; gap: 6px; }
.ct-name { width: 150px; }
.ct-slot { width: 118px; }
.ct-code { width: 68px; }
.ct-group {
  margin-top: 6px;
  padding: 6px 8px;
  border: 1px solid var(--line);
  border-radius: 4px;
}
.ct-group-row { display: flex; align-items: center; gap: 6px; margin-top: 4px; flex-wrap: wrap; }
.ct-group-row:first-child { margin-top: 0; }
.ct-group-label { font-size: 11px; color: var(--fg-3); }
.ct-group-slot { width: 92px; }
.ct-group-agent { width: 132px; }
.ct-group-cands { width: 260px; }
.ct-group-status { font-size: 11px; color: var(--fg-2); }
.ct-group-tip { font-size: 11px; color: var(--fg-3); margin-top: 6px; line-height: 1.5; }
</style>
