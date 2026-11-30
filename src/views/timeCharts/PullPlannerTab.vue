<template>
  <PullPlannerChart :svg-w="svgW" :boss="boss" :bosses="bosses" />
</template>

<script setup lang="ts">
import { computed } from 'vue'
import PullPlannerChart from '@/components/charts/PullPlannerChart.vue'
import { timelineSvgWidth } from '@/composables/timelineChart'
import type { BossPreset } from '@/types/bossPreset'

defineProps<{
  boss: BossPreset | null
  bosses: BossPreset[]
}>()

const svgW = computed(() => timelineSvgWidth(typeof window !== 'undefined' ? window.innerWidth : undefined))
</script>
