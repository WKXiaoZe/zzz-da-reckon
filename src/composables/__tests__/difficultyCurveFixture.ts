/** 真实引擎曲线测试共享的 Boss 与缺省求值夹具。 */
import { withAnalysisScenario } from '@/composables/analysisScenario'
import { computeDifficultyCurves, type DifficultyCurveRow } from '@/composables/difficultyCurve'
import { absorbCapOf } from '@/composables/interactionControls'
import type { BossPreset, BossPresetPhase } from '@/types/bossPreset'
import type { TeamPreset } from '@/types/teamPreset'

const res20 = { physical: 20, fire: 20, ice: 20, electric: 20, ether: 20, wind: 20 }
export const FAKE_BOSS: BossPreset = {
  id: '40009',
  name: '异构·基塔布鲁',
  nameEn: 'Integrated - Girtablullu',
  aliases: [],
  icon: null,
  iconSource: null,
  isCriticalAssault: true,
  monster: { stunVuln: 1.5, stunTime: 12, name: '异构·基塔布鲁' },
  defaults: { battleTime: 180, shieldCount: 0, energyShield: 0 },
  phases: [],
}
export const FAKE_PHASE: BossPresetPhase = {
  phaseId: '690461',
  zoneKey: '69046201',
  version: '3.2',
  label: '3.2 · 2026-07-30',
  begin: '2026-07-30 04:00:00',
  modeType: 'critical_assault',
  stageName: '异构·基塔布鲁',
  stageNum: 1,
  level: 70,
  hp: 31_900_305,
  stunValue: 18933.95,
  defense: 953,
  bossAnomalyCoeff: 1.1,
  damageResistances: { ...res20 },
  stunResistances: { ...res20 },
  anomalyResistances: { ...res20 },
  weakness: [],
  resistance: [],
}

/**
 * 显式 heavy 用例的真实求值时限。2026-12-04 单 worker 复跑中，四条同步重计算
 * 在既有 300/600s timeout 后 1098–1218s 才返回；这不是数值断言失败。
 * 只给 AltAxes 两条、LimitPoint 一条、Scenes 非轴参照一条使用，其余用例不放宽。
 */
export const HEAVY_CURVE_TEST_TIMEOUT_MS = 1_800_000

/**
 * 缺省 FAKE 场景的纯结果共享：仅用于「读取同一份结果」的断言。
 * 独立重跑确定性、auto/none 现场隔离等负控必须直调 computeDifficultyCurves，不得走这里。
 * 缓存键覆盖真实初始输入（preset / 轴态 / absorbCap / Boss / 相位 / environment=off），防未来夹具串值。
 */
const defaultCurveCache = new Map<string, DifficultyCurveRow[]>()
export function defaultCurveOnce(preset: TeamPreset): Promise<DifficultyCurveRow[]> {
  return withAnalysisScenario(s => {
    const key = JSON.stringify({
      presetId: preset.id,
      axisState: s.config.getAxisState(),
      absorbCap: absorbCapOf(s),
      bossId: FAKE_BOSS.id,
      phaseId: FAKE_PHASE.phaseId,
      environment: 'off',
    })
    let rows = defaultCurveCache.get(key)
    if (!rows) {
      rows = computeDifficultyCurves(s, { presets: [preset], boss: FAKE_BOSS, phase: FAKE_PHASE })
      defaultCurveCache.set(key, rows)
    }
    return rows
  })
}
