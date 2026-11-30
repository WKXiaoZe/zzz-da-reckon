<template>
    <BossImpactPanel
      ref="impactPanel"
      :preset="impactPreset"
      :slot-overrides="impactOverrides"
      :bosses="bossPresets"
      :phase-views="phaseViews"
      :period-id="selectedPeriodId"
      @update:computing="computing = $event"
      @progress="progress = $event"
    />
</template>

<script setup lang="ts">
import BossImpactPanel from '@/components/BossImpactPanel.vue'
import type { TeamCompareController } from './controller'

const props = defineProps<{ c: TeamCompareController['impact'] }>()
const {
  bossPresets,
  computing,
  impactOverrides,
  impactPanel,
  impactPreset,
  phaseViews,
  progress,
  selectedPeriodId,
} = props.c
</script>

<style scoped src="../comparePage/team-compare-page.css"></style>
