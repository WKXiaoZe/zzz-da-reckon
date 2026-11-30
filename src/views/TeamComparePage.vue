<template>
  <div class="team-compare-page">
    <CompareControls :c="controls">
      <SharedEditor :c="editor" />
    </CompareControls>

    <ImpactMode v-if="chartMode === 'impact'" :c="impact" />
    <ScatterMode v-if="chartMode === 'scatter'" :c="scatter" />
    <CurveMode v-if="chartMode === 'curve'" :c="curve">
      <PointEditor :c="pointEditor" />
    </CurveMode>
    <PointEditor v-if="chartMode !== 'curve'" :c="pointEditor" />
    <UpliftMode v-if="chartMode === 'uplift'" :c="uplift" />
    <SweepMode v-if="chartMode === 'sweep'" :c="sweep" />
  </div>
</template>

<script setup lang="ts">
import CompareControls from './teamCompare/CompareControls.vue'
import SharedEditor from './teamCompare/SharedEditor.vue'
import ImpactMode from './teamCompare/ImpactMode.vue'
import ScatterMode from './teamCompare/ScatterMode.vue'
import CurveMode from './teamCompare/CurveMode.vue'
import PointEditor from './teamCompare/PointEditor.vue'
import UpliftMode from './teamCompare/UpliftMode.vue'
import SweepMode from './teamCompare/SweepMode.vue'
import { useTeamCompareController } from './teamCompare/controller'

const {
  chartMode, controls, editor, impact, scatter, curve, pointEditor, uplift, sweep,
} = useTeamCompareController()
</script>

<style scoped src="./comparePage/team-compare-page.css"></style>
