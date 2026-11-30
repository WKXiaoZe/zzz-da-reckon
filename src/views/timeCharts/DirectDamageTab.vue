<template>
  <DirectDamageChart :points="ddPoints" :svg-w="svgW" />
</template>

<script setup lang="ts">
import { computed } from 'vue'
import DirectDamageChart from '@/components/charts/DirectDamageChart.vue'
import { timelineSvgWidth } from '@/composables/timelineChart'
import { buildDirectDamageTimeline } from '@/composables/multiplierCoefficients'
import { useCatalogStore } from '@/stores/catalog'

const catalogStore = useCatalogStore()
const svgW = computed(() => timelineSvgWidth(typeof window !== 'undefined' ? window.innerWidth : undefined))

// 同倍率系数页：合并视图（含 beta 旁挂），beta 开关打开时快照角色也进散点。
const ddPoints = computed(() =>
  buildDirectDamageTimeline(catalogStore.displayAgents, catalogStore.displayAgentSkills),
)
</script>
