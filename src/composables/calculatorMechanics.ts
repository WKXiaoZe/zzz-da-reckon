import { computed, ref, watch } from 'vue'
import { useConfigStore } from '@/stores/config'
import { useCalculatorStartup } from '@/composables/calculatorStartup'
import { ensureAgentMechanics, getAgentMechanic } from '@/mechanics'
import { whileTeamMechanicsLoad } from './resourceCalc/pendingTeamMechanics'

/** 计算器内容门：启动数据与当前队角色机制都就绪后才开放编辑。 */
export function useCalculatorMechanics() {
  const configStore = useConfigStore()
  const { status: startupStatus, error: startupError, start } = useCalculatorStartup()

  // 换队是同步 store 写入、角色代码是异步取码：先用 sync watch 关内容门，再 await 当前队。
  // revision 丢弃慢请求的旧完成态，快速连续换队时只有最后一队能把页面重新打开。
  const mechanicsStatus = ref<'loading' | 'ready' | 'error'>('loading')
  const mechanicsError = ref<string | null>(null)
  let mechanicsRevision = 0
  async function ensureCurrentTeamMechanics(): Promise<boolean> {
    const revision = ++mechanicsRevision
    mechanicsStatus.value = 'loading'
    mechanicsError.value = null
    const ids = configStore.team.map(member => member.agentId)
    const loaded = whileTeamMechanicsLoad(ids.filter(id => !!id && !getAgentMechanic(id)))
    try {
      await ensureAgentMechanics(ids)
      if (revision === mechanicsRevision) mechanicsStatus.value = 'ready'
      return true
    } catch (cause: unknown) {
      if (revision === mechanicsRevision) {
        mechanicsStatus.value = 'error'
        mechanicsError.value = cause instanceof Error ? cause.message : '角色机制加载失败，请重试'
      }
      return false
    } finally {
      loaded()
    }
  }
  watch(
    () => configStore.team.map(member => member.agentId),
    () => { void ensureCurrentTeamMechanics() },
    { immediate: true, flush: 'sync' },
  )

  const contentStatus = computed<'loading' | 'ready' | 'error'>(() => {
    if (startupStatus.value === 'error' || mechanicsStatus.value === 'error') return 'error'
    if (startupStatus.value === 'ready' && mechanicsStatus.value === 'ready') return 'ready'
    return 'loading'
  })
  const contentError = computed(() => mechanicsError.value ?? startupError.value)
  async function retry(): Promise<void> {
    await Promise.all([start(), ensureCurrentTeamMechanics()])
  }

  return { contentStatus, contentError, start, retry }
}
