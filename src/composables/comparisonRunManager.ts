/**
 * 自由对比 / 位置对比的「已保存运行」交互单源。
 *
 * `analysisRun` 负责持久化、schema 迁移与差分；本模块负责两个真实页面共用的
 * 响应式状态与操作。页面只构造当前运行、恢复各自输入，以及渲染领域摘要列。
 */
import { computed, ref, shallowRef } from 'vue'
import {
  createAnalysisRunStore,
  diffComparisonRuns,
  type AnalysisRunStorageLike,
  type AnalysisRunStoreResult,
  type ComparisonAnalysisRun,
} from '@/composables/analysisRun'

export interface ComparisonRunManagerOptions<R extends ComparisonAnalysisRun> {
  kind: R['kind']
  storageKey: string
  /** 导出文件名前缀；日期由管理器统一补齐。 */
  filePrefix: string
  /** 测试与浏览器存储共用同一接口；null 显式表示无持久化。 */
  storage?: AnalysisRunStorageLike | null
  now?: () => Date
  /** 浏览器下载适配器；测试可注入内存适配器，接口不断言 DOM。 */
  download?: (text: string, fileName: string) => void
}

function downloadJson(text: string, fileName: string): void {
  const blob = new Blob([text], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

export function formatRunNumber(value: number | null): string {
  return value === null || !Number.isFinite(value) ? '—' : Math.round(value).toLocaleString()
}

export function formatRunDelta(value: number | null): string {
  return value === null ? '—' : (value > 0 ? '+' : '') + formatRunNumber(value)
}

// @fact AnalysisRun·对比页交互单源 口径: 自由/位置对比共用保存、重命名、删除、导入导出与A/B选择；页面仅构造和载入领域运行 | 据 S3自主重构@2026-12-02 | 验 src/composables/__tests__/analysisRunComparison.test.ts | 锚 src/composables/comparisonRunManager.ts#useComparisonRunManager | 信 高
// ⟳复核: 若任一页面绕开本管理器直接操作保存运行，或新增第三类对比页，复核交互单源与共享测试覆盖 | 到期 2027-06-30
export function useComparisonRunManager<R extends ComparisonAnalysisRun>(
  options: ComparisonRunManagerOptions<R>,
) {
  const store = createAnalysisRunStore<R>(options.storage, {
    kind: options.kind,
    storageKey: options.storageKey,
  })
  const now = options.now ?? (() => new Date())
  const download = options.download ?? downloadJson

  // store 每次返回独立深拷贝；列表只整体替换，无需再递归代理领域结果。
  const savedRuns = shallowRef<R[]>([])
  const runMessage = ref<string | null>(null)
  const runName = ref('')
  const fileInput = ref<HTMLInputElement | null>(null)
  const compareA = ref<string | null>(null)
  const compareB = ref<string | null>(null)
  const runA = computed(() => savedRuns.value.find(run => run.id === compareA.value) ?? null)
  const runB = computed(() => savedRuns.value.find(run => run.id === compareB.value) ?? null)
  const runDiff = computed(() => {
    const a = runA.value
    const b = runB.value
    if (!a || !b || a.id === b.id) return null
    // 保留 analysisRun 的同 kind 重载，不把混合 kind 放宽进编译期接口。
    if (a.kind === 'free-compare' && b.kind === 'free-compare') return diffComparisonRuns(a, b)
    if (a.kind === 'position-compare' && b.kind === 'position-compare') return diffComparisonRuns(a, b)
    throw new Error('不能差分不同类型的运行')
  })

  function applyResult(res: AnalysisRunStoreResult<R>): AnalysisRunStoreResult<R> {
    savedRuns.value = res.runs
    return res
  }

  function loadRuns(): AnalysisRunStoreResult<R> {
    const res = applyResult(store.load())
    if (!res.ok) runMessage.value = res.error
    return res
  }

  function saveRun(run: R): AnalysisRunStoreResult<R> {
    const res = applyResult(store.add(run))
    runMessage.value = res.ok
      ? '已保存「' + run.name + '」' + (res.evicted ? '（淘汰最旧 ' + res.evicted + ' 条）' : '')
      : res.error
    if (res.ok) runName.value = ''
    return res
  }

  function renameSavedRun(id: string, name: string): AnalysisRunStoreResult<R> {
    const res = applyResult(store.rename(id, name))
    runMessage.value = res.ok ? null : res.error
    return res
  }

  function removeSavedRun(id: string): AnalysisRunStoreResult<R> {
    const res = applyResult(store.remove(id))
    runMessage.value = res.ok ? null : res.error
    return res
  }

  function exportSavedRuns(ids?: string[]): void {
    download(store.exportRuns(ids), options.filePrefix + '-' + now().toISOString().slice(0, 10) + '.json')
  }

  async function onImportFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    try {
      const res = applyResult(store.importRuns(await file.text()))
      runMessage.value = res.ok
        ? '已导入 ' + (res.imported ?? 0) + ' 条运行' + (res.migratedFrom ? '（从 v' + res.migratedFrom + ' 迁移）' : '')
        : res.error
    } catch (e) {
      runMessage.value = '读取导入文件失败：' + (e instanceof Error ? e.message : String(e))
    }
  }

  return {
    savedRuns,
    runMessage,
    runName,
    fileInput,
    compareA,
    compareB,
    runA,
    runB,
    runDiff,
    loadRuns,
    saveRun,
    renameSavedRun,
    removeSavedRun,
    exportSavedRuns,
    onImportFile,
  }
}
