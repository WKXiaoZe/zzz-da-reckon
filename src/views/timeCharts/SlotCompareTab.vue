<template>
  <SlotCompareChart
    :svg-w="svgW"
    :pad-l="padL"
    :pad-r="padR"
    :plot-w="plotW"
    :pad-t="padT"
    :plot-h="plotH"
    :boss-options="bossOptions"
    :selected-boss-id="selectedBossId"
    :bosses="bosses"
    :budget="budget"
    :auto-build="autoBuild"
    :optimal-gold="optimalGold"
  />
</template>

<script setup lang="ts">
import { computed } from 'vue'
import SlotCompareChart from '@/components/charts/SlotCompareChart.vue'
import { TIMELINE_LAYOUT, timelineSvgWidth } from '@/composables/timelineChart'
import type { BossPreset } from '@/types/bossPreset'

defineProps<{
  bossOptions: { label: string; value: string }[]
  selectedBossId: string
  bosses: BossPreset[]
  budget: number
  autoBuild: boolean
  optimalGold: boolean
}>()

const svgW = computed(() => timelineSvgWidth(typeof window !== 'undefined' ? window.innerWidth : undefined))
const { padL, padR, padT, plotH } = TIMELINE_LAYOUT
const plotW = computed(() => svgW.value - padL - padR)
</script>
