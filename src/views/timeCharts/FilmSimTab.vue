<template>
  <FilmSimChart
    :svg-w="svgW"
    :pad-l="padL"
    :pad-r="padR"
    :plot-w="plotW"
    :pad-t="padT"
    :plot-h="plotH"
    :boss="boss"
    :axis-nodes="axisNodes"
    :main-agent-id="mainAgentId"
    :candidate-pool="candidatePool"
    :auto-build="autoBuild"
  />
</template>

<script setup lang="ts">
import { computed } from 'vue'
import FilmSimChart from '@/components/charts/FilmSimChart.vue'
import type { PeriodAxisNode } from '@/composables/bossSchedule'
import { TIMELINE_LAYOUT, timelineSvgWidth } from '@/composables/timelineChart'
import type { BossPreset } from '@/types/bossPreset'

defineProps<{
  boss: BossPreset | null
  axisNodes: PeriodAxisNode[]
  mainAgentId: string
  candidatePool: string[]
  autoBuild: boolean
}>()

const svgW = computed(() => timelineSvgWidth(typeof window !== 'undefined' ? window.innerWidth : undefined))
const { padL, padR, padT, plotH } = TIMELINE_LAYOUT
const plotW = computed(() => svgW.value - padL - padR)
</script>
