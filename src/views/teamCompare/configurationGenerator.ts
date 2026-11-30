import { computed, ref, type ComputedRef, type Ref } from 'vue'
import { withAnalysisScenario } from '@/composables/analysisScenario'
import { useBatchOwner } from '@/composables/batchTask'
import { generateGoldConfigurations } from '@/composables/teamCompare'
import type { useCustomTeamsStore } from '@/composables/customTeams'
import type { SlotOverrides } from '@/composables/presetSlotOverrides'
import { fmt } from '@/utils/format'
import type { BossPreset, BossPresetPhase, PhaseView } from '@/types/bossPreset'
import type { TeamPreset } from '@/types/teamPreset'

/** 加金配置生成器拥有试算进度、目标配置和生成结果状态。 */
export function useTeamCompareConfigurationGenerator(deps: {
  selectedPresets: ComputedRef<TeamPreset[]>
  selectedPresetById: ComputedRef<Map<string, TeamPreset>>
  selectedPresetIds: Ref<string[]>
  selectedBoss: ComputedRef<BossPreset | null>
  selectedPhase: ComputedRef<BossPresetPhase | null>
  buffChoice: Ref<string>
  currentPhaseView: ComputedRef<PhaseView | null>
  customTeams: ReturnType<typeof useCustomTeamsStore>
  comparisonOverrides: (preset: TeamPreset) => SlotOverrides
}) {
  const {
    selectedPresets, selectedPresetById, selectedPresetIds, selectedBoss, selectedPhase,
    buffChoice, currentPhaseView, customTeams, comparisonOverrides,
  } = deps
const generationOwner = useBatchOwner()
const configurationSourceId = ref<string | null>(null)
const configurationSourceOptions = computed(() => selectedPresets.value.map(preset => ({ value: preset.id, label: preset.name })))
const configurationSource = computed(() => selectedPresetById.value.get(configurationSourceId.value ?? '') ?? selectedPresets.value[0])
const generationMaxGold = ref<number | null>(6)
const generationSlots = ref<number[]>([0, 1, 2])
const generationKinds = ref<Array<'cinema' | 'wengine'>>(['cinema', 'wengine'])
const generationStatus = ref('')
const generatingConfigs = ref(false)

async function generateConfigurations(copyOnly: boolean) {
  const source = configurationSource.value
  const boss = selectedBoss.value
  const phase = selectedPhase.value
  const maxGold = generationMaxGold.value
  if (!source || !boss || !phase || generatingConfigs.value || (!copyOnly && maxGold === null)) return
  const task = generationOwner.start()
  const started = performance.now()
  let trials = 0
  generatingConfigs.value = true
  generationStatus.value = copyOnly ? '正在复制配置…' : '正在准备试算…'
  try {
    const rows = await withAnalysisScenario(scenario => generateGoldConfigurations(scenario, source, {
      boss,
      phase,
      maxGold: copyOnly ? Infinity : maxGold!,
      overrides: comparisonOverrides(source),
      buffs: buffChoice.value === 'none' ? [] : currentPhaseView.value?.buffs,
      manualBuffTitle: buffChoice.value || undefined,
      slots: copyOnly ? [] : [...generationSlots.value],
      kinds: [...generationKinds.value],
      signal: task.signal,
      onProgress: (gold, count) => {
        trials = count
        if (!copyOnly) task.commit(() => { generationStatus.value = '已到 ' + gold + ' 金，试算 ' + count + ' 次' })
      },
    }))
    task.commit(() => {
      if (task.signal.aborted) {
        generationStatus.value = '已取消生成。'
        return
      }
      if (!rows.length) {
        generationStatus.value = '目标金数低于起始配置的限定金。'
        return
      }
      const ids = customTeams.copyConfigurations(source, rows.map(row => ({
        name: source.name + (copyOnly ? '（副本）' : ' · ' + row.gold + ' 金'),
        slotCodes: row.slotCodes,
      })))
      selectedPresetIds.value = [...selectedPresetIds.value, ...ids]
      const lastGold = rows[rows.length - 1].gold
      generationStatus.value = copyOnly ? '已复制，可在队伍配置区编辑。' :
        '已生成 ' + ids.length + ' 份配置，试算 ' + trials + ' 次，用时 ' + fmt((performance.now() - started) / 1000, 1) + ' 秒。' +
        (lastGold < maxGold! ? ' 当前允许的升级最多达到 ' + lastGold + ' 金。' : '')
    })
  } catch (error) {
    task.commit(() => { generationStatus.value = '生成失败：' + (error instanceof Error ? error.message : String(error)) })
  } finally {
    task.commit(() => { generatingConfigs.value = false })
  }
}

  return {
    generationOwner, configurationSourceId, configurationSourceOptions, configurationSource,
    generationMaxGold, generationSlots, generationKinds, generationStatus, generatingConfigs, generateConfigurations,
  }
}
