<template>
  <NewCharacterChart
    :svg-w="svgW"
    :pad-l="padL"
    :pad-r="padR"
    :plot-w="plotW"
    :pad-t="padT"
    :plot-h="plotH"
    :boss="boss"
    :phase="phase"
    :budget="budget"
    :auto-build="autoBuild"
    :optimal-gold="optimalGold"
  />
</template>

<script setup lang="ts">
import { computed } from 'vue'
import NewCharacterChart from '@/components/charts/NewCharacterChart.vue'
import { TIMELINE_LAYOUT, timelineSvgWidth } from '@/composables/timelineChart'
import type { BossPreset, BossPresetPhase } from '@/types/bossPreset'

defineProps<{
  boss: BossPreset | null
  phase: BossPresetPhase | null
  budget: number
  autoBuild: boolean
  optimalGold: boolean
}>()

const svgW = computed(() => timelineSvgWidth(typeof window !== 'undefined' ? window.innerWidth : undefined))
const { padL, padR, padT, plotH } = TIMELINE_LAYOUT
const plotW = computed(() => svgW.value - padL - padR)
</script>
