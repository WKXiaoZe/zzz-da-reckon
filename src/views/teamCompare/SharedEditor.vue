<template>
        <CustomTeamsEditor
          v-model:selected-ids="selectedPresetIds"
          :original-presets="selectedPresets.filter(preset => !customTeams.byId(preset.id))"
          numbered-slots
          show-interactions
        />
        <!--
          每队配置码（用户 2026-10-26：「我想这里写成操作区，比如我从上面勾选的队伍也能写配置码」）：
          放在**队伍选择旁边**、所有图型共用（散点 / 难度曲线 / 第三人 / 提升率都吃同一份覆盖）——
          它改的是「这支队是什么」，不是「这个图型怎么画」。
        -->
        <TeamSlotCodeEditor :presets="selectedPresets.filter(preset => !customTeams.byId(preset.id))" />
        <div v-if="selectedPresets.length" class="ctl-field configuration-generator">
          <span class="ctl-label">配置来源</span>
          <n-select :value="configurationSource?.id" :options="configurationSourceOptions" size="small" style="width: 220px" @update:value="configurationSourceId = $event" />
          <n-button size="small" :disabled="generatingConfigs || !selectedPhase" @click="generateConfigurations(true)">复制为预选队伍</n-button>
          <n-popover trigger="click" placement="bottom-start">
            <template #trigger><n-button size="small">自动生成加金路线</n-button></template>
            <div class="diff-weight-pop">
              <label class="ctl-field">最高总限定金 <n-input-number v-model:value="generationMaxGold" :min="0" :max="36" :precision="0" size="small" style="width: 90px" /></label>
              <n-checkbox-group v-model:value="generationSlots">
                <n-checkbox v-for="slot in [0, 1, 2]" :key="slot" :value="slot" :disabled="!configurationSource?.team[slot]">{{ slot + 1 }} 号位</n-checkbox>
              </n-checkbox-group>
              <n-checkbox-group v-model:value="generationKinds">
                <n-checkbox value="cinema">影画</n-checkbox>
                <n-checkbox value="wengine">音擎本体与精炼</n-checkbox>
              </n-checkbox-group>
              <div class="ctl-field">
                <n-button size="small" type="primary" :loading="generatingConfigs" :disabled="!selectedPhase || !generationSlots.length || !generationKinds.length || generationMaxGold === null" @click="generateConfigurations(false)">生成配置</n-button>
                <n-button v-if="generatingConfigs" size="small" @click="generationOwner.cancel()">取消</n-button>
              </div>
            </div>
          </n-popover>
          <span v-if="generationStatus" aria-live="polite">{{ generationStatus }}</span>
          <n-button v-if="generatingConfigs" size="small" @click="generationOwner.cancel()">取消生成</n-button>
        </div>
</template>

<script setup lang="ts">
import { NButton, NCheckbox, NCheckboxGroup, NInputNumber, NPopover, NSelect } from 'naive-ui'
import CustomTeamsEditor from '@/components/CustomTeamsEditor.vue'
import TeamSlotCodeEditor from '@/components/TeamSlotCodeEditor.vue'
import type { TeamCompareController } from './controller'

const props = defineProps<{ c: TeamCompareController['editor'] }>()
const {
  configurationSource,
  configurationSourceId,
  configurationSourceOptions,
  customTeams,
  generateConfigurations,
  generatingConfigs,
  generationKinds,
  generationMaxGold,
  generationOwner,
  generationSlots,
  generationStatus,
  selectedPhase,
  selectedPresetIds,
  selectedPresets,
} = props.c
</script>

<style scoped src="../comparePage/team-compare-page.css"></style>
