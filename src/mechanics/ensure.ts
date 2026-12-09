import type { AgentMechanicModule } from './types'
import { getAgentMechanic, registerAgentMechanic } from './registry'
import { registerDamageFormulaFields } from '@/core/damageFormulaFields'
import { agentSpecs, ensureAgentSpecs, ensureAllAgentSpecs } from '@/specs/registry'
import { specToMechanicModule } from '@/specs/mechanics'
import { mechanicManifest, type MechanicManifestEntry } from './manifest'

/** 异步装配实现：由 index 的轻量包装按需 import；独占 spec 合并、角色加载和注册事务。 */
function betaMechanic(mod: Record<string, unknown>, path: string): AgentMechanicModule {
  const candidate = Object.values(mod).find(
    value => !!value && typeof value === 'object' && Array.isArray((value as AgentMechanicModule).agentIds) && typeof (value as AgentMechanicModule).id === 'string',
  ) as AgentMechanicModule | undefined
  if (!candidate) throw new Error(`[mechanics] beta snapshot ${path} exports no AgentMechanicModule`)
  return candidate
}

// @fact engine:beta完整模块加载 口径: agents/beta/*.ts 全部经非 eager glob 合并进唯一懒加载表，spec 骨架不得替代完整模块；同族新快照继承最近的显式 requires | 据 实测@2026-12-09 七模块被骨架替代·用户要求修生产正确性 | 验 src/mechanics/__tests__/ensure.test.ts | 锚 src/mechanics/ensure.ts#ensureNow | 信 确认
const betaModules = import.meta.glob<Record<string, unknown>>('./agents/beta/*.ts')

const loadByModuleId: Record<string, () => Promise<AgentMechanicModule>> = {
  'agent:velina': () => import('./agents/velina').then(m => m.velinaMechanic),
  'agent:alice': () => import('./agents/alice').then(m => m.aliceMechanic),
  'agent:roxy': () => import('./agents/roxy').then(m => m.roxyMechanic),
  'agent:claret': () => import('./agents/claret').then(m => m.claretMechanic),
  'agent:sunbringer': () => import('./agents/sunbringer').then(m => m.sunbringerMechanic),
  'agent:robin': () => import('./agents/robin').then(m => m.robinMechanic),
  'agent:secilia': () => import('./agents/secilia').then(m => m.seciliaMechanic),
  'agent:hugie': () => import('./agents/hugie').then(m => m.hugieMechanic),
  'agent:jane': () => import('./agents/jane').then(m => m.janeMechanic),
  'agent:burnice': () => import('./agents/burnice').then(m => m.burniceMechanic),
  'agent:yuzuha': () => import('./agents/yuzuha').then(m => m.yuzuhaMechanic),
  'agent:nangong': () => import('./agents/nangong').then(m => m.nangongMechanic),
  'agent:remielle': () => import('./agents/remielle').then(m => m.remielleMechanic),
  'agent:yidhari': () => import('./agents/yidhari').then(m => m.yidhariMechanic),
  'agent:grace': () => import('./agents/grace').then(m => m.graceMechanic),
  'agent:nekomata': () => import('./agents/nekomata').then(m => m.nekomataMechanic),
  'agent:piper': () => import('./agents/piper').then(m => m.piperMechanic),
  'agent:hugo': () => import('./agents/hugo').then(m => m.hugoMechanic),
  'agent:1351': () => import('./agents/pulchra').then(m => m.pulchraMechanic),
  'agent:billy': () => import('./agents/billy').then(m => m.billyMechanic),
  'agent:ellen': () => import('./agents/ellen').then(m => m.ellenMechanic),
  'agent:evelyn': () => import('./agents/evelyn').then(m => m.evelynMechanic),
  'agent:vivian': () => import('./agents/vivian').then(m => m.vivianMechanic),
  'agent:harumasa': () => import('./agents/harumasa').then(m => m.harumasaMechanic),
  'agent:sigrid': () => import('./agents/sigrid').then(m => m.sigridMechanic),
  'agent:qianxia': () => import('./agents/qianxia').then(m => m.qianxiaMechanic),
  'agent:pan_yinhu': () => import('./agents/panYinhu').then(m => m.panYinhuMechanic),
  'agent:trigger': () => import('./agents/trigger').then(m => m.triggerMechanic),
  'agent:xixifu': () => import('./agents/xixifu').then(m => m.xixifuMechanic),
  'agent:tsukishiro_yanagi': () => import('./agents/yanagi').then(m => m.yanagiMechanic),
  'agent:orphie_magusa': () => import('./agents/orphie').then(m => m.orphieMechanic),
  'agent:juhufu': () => import('./agents/zhuYuan').then(m => m.zhuYuanMechanic),
  'agent:seed': () => import('./agents/xide').then(m => m.xideMechanic),
  'agent:koleda': () => import('./agents/koleda').then(m => m.koledaMechanic),
  'agent:1011': () => import('./agents/anby').then(m => m.anbyMechanic),
  'agent:corin': () => import('./agents/corin').then(m => m.corinMechanic),
  'agent:miyabi': () => import('./agents/miyabi').then(m => m.miyabiMechanic),
  'agent:liuyin': () => import('./agents/liuyin').then(m => m.liuyinMechanic),
  'agent:norma': () => import('./agents/norma').then(m => m.normaMechanic),
  '1651': () => import('./agents/kafka').then(m => m.kafkaMechanic),
  'agent:1441': () => import('./agents/zhendou').then(m => m.zhendouMechanic),
  'agent:anton': () => import('./agents/anton').then(m => m.antonMechanic),
  'agent:yeshuguang': () => import('./agents/yeshuguang').then(m => m.yeshuguangMechanic),
  'agent:lucy': () => import('./agents/lucy').then(m => m.lucyMechanic),
  'agent:rina': () => import('./agents/rina').then(m => m.rinaMechanic),
  'agent:lighter': () => import('./agents/lighter').then(m => m.lighterMechanic),
  'agent:yaojiayin': () => import('./agents/yaojiayin').then(m => m.yaojiayinMechanic),
  'agent:nicole': () => import('./agents/nicole').then(m => m.nicoleMechanic),
  'agent:soukaku': () => import('./agents/soukaku').then(m => m.soukakuMechanic),
  'agent:caesar': () => import('./agents/caesar').then(m => m.caesarMechanic),
  'agent:zhao': () => import('./agents/zhao').then(m => m.zhaoMechanic),
  'agent:ben': () => import('./agents/ben').then(m => m.benMechanic),
  'agent:aire': () => import('./agents/aire').then(m => m.aireMechanic),
  'agent:promia': () => import('./agents/promia').then(m => m.promiaMechanic),
  'agent:severian': () => import('./agents/severian').then(m => m.severianMechanic),
  'agent:phoenix': () => import('./agents/phoenix').then(m => m.phoenixMechanic),
  'agent:peiluo_prominence': () => import('./agents/specPanelBuffs').then(m => m.peiluoProminenceMechanic),
  'agent:seth': () => import('./agents/seth').then(m => m.sethMechanic),
  'agent:anby_zero': () => import('./agents/anbyZero').then(m => m.anbyZeroMechanic),
  'agent:jufufu_tiger_roar': () => import('./agents/specPanelBuffs').then(m => m.jufufuTigerRoarMechanic),
  'agent:qingyi': () => import('./agents/qingyi').then(m => m.qingyiMechanic),
  'agent:lucia_elowen': () => import('./agents/luciaElowen').then(m => m.luciaElowenMechanic),
  'agent:banyue': () => import('./agents/banyue').then(m => m.banyueMechanic),
  'agent:starlight_billy': () => import('./agents/starlightBilly').then(m => m.starlightBillyMechanic),
  'agent:yixuan': () => import('./agents/yixuan').then(m => m.yixuanMechanic),
  'agent:1141': () => import('./agents/lycaon').then(m => m.lycaonMechanic),
  'agent:soldier11': () => import('./agents/soldier11').then(m => m.soldier11Mechanic),
}

const discoveredBetaEntries: (MechanicManifestEntry & { beta: true })[] = []
for (const [path, load] of Object.entries(betaModules)) {
  const agentId = path.slice(path.lastIndexOf('/') + 1, -3)
  const existing = mechanicManifest.find(entry => entry.agentIds.includes(agentId))
  const moduleId = existing?.moduleId ?? agentId
  loadByModuleId[moduleId] = () => load().then(mod => betaMechanic(mod, path))
  const family = agentId.replace(/v\d+$/, '')
  const inherited = [...mechanicManifest].reverse().find(entry =>
    entry.requires && entry.agentIds.some(id => id.replace(/v\d+$/, '') === family),
  )
  if (!existing) discoveredBetaEntries.push({
    moduleId,
    agentIds: [agentId],
    beta: true,
    ...(inherited?.requires ? { requires: inherited.requires } : {}),
  })
}

interface MechanicLoaderEntry extends MechanicManifestEntry {
  readonly beta?: boolean
  readonly load: () => Promise<AgentMechanicModule>
  loaded?: AgentMechanicModule
  pending?: Promise<AgentMechanicModule>
}

const entries: MechanicLoaderEntry[] = [...mechanicManifest, ...discoveredBetaEntries].map(entry => ({
  ...entry,
  load: loadByModuleId[entry.moduleId]!,
}))

const entryByAgent = new Map<string, MechanicLoaderEntry>()
for (const entry of entries) {
  for (const agentId of entry.agentIds) {
    if (entryByAgent.has(agentId)) throw new Error(`[mechanics] duplicate lazy loader for ${agentId}`)
    entryByAgent.set(agentId, entry)
  }
}

function registerWithSpecSettings(module: AgentMechanicModule): void {
  const spec = agentSpecs.find(item => item.agentIds.some(id => module.agentIds.includes(id)))
  if (spec) {
    const specSettings = specToMechanicModule(spec).settings ?? []
    const existingIds = new Set((module.settings ?? []).map(setting => setting.id))
    const merged = [
      ...(module.settings ?? []),
      ...specSettings.filter(setting => !existingIds.has(setting.id)),
    ]
    if (merged.length > 0) module.settings = merged
  }
  registerAgentMechanic(module)
  const fields = module.damageFormulaFields?.()
  if (fields?.length) registerDamageFormulaFields(fields)
}

function loadEntry(entry: MechanicLoaderEntry): Promise<AgentMechanicModule> {
  if (entry.loaded) return Promise.resolve(entry.loaded)
  if (entry.pending) return entry.pending
  entry.pending = entry.load().then(module => {
    const moduleIdMatches = module.id === entry.moduleId || (entry.beta && module.id === 'agent:' + entry.moduleId)
    if (!moduleIdMatches || JSON.stringify(module.agentIds) !== JSON.stringify(entry.agentIds)) {
      throw new Error(`[mechanics] lazy manifest mismatch for ${entry.moduleId}: got ${module.id} [${module.agentIds.join(', ')}]`)
    }
    entry.loaded = module
    return module
  }).catch(error => {
    entry.pending = undefined
    throw error
  })
  return entry.pending
}

function registerEntry(entry: MechanicLoaderEntry): void {
  if (entry.agentIds.every(agentId => getAgentMechanic(agentId))) return
  if (!entry.loaded) throw new Error(`[mechanics] ${entry.moduleId} registered before its import resolved`)
  registerWithSpecSettings(entry.loaded)
}

function registerSpecFallbacks(requested: ReadonlySet<string>): void {
  for (const spec of agentSpecs) {
    if (!spec.agentIds.some(agentId => requested.has(agentId))) continue
    if (!spec.agentIds.every(agentId => !getAgentMechanic(agentId))) continue
    const module = specToMechanicModule(spec)
    if (!/cinema/i.test(JSON.stringify(spec))) {
      module.declarativeCinema = { slotLocal: true, attributeOnlyLevels: [1, 2, 4, 6] }
    }
    registerWithSpecSettings(module)
  }
}

async function ensureNow(agentIds: readonly (string | null | undefined)[]): Promise<void> {
  const requested = new Set(agentIds.filter((agentId): agentId is string => !!agentId))
  const needed = new Set<MechanicLoaderEntry>()
  const visit = (agentId: string) => {
    if (getAgentMechanic(agentId)) return
    const entry = entryByAgent.get(agentId)
    if (!entry || needed.has(entry)) return
    needed.add(entry)
    for (const dependency of entry.requires ?? []) visit(dependency)
  }
  for (const agentId of requested) visit(agentId)
  const ordered = entries.filter(entry => needed.has(entry))
  // 多个角色模块在顶层 getAgentSpec(...); 必须先装完整 spec，再求值动态 import。
  await ensureAgentSpecs([...requested, ...ordered.flatMap(entry => entry.agentIds)])
  await Promise.all(ordered.map(loadEntry))
  for (const entry of ordered) registerEntry(entry)
  registerSpecFallbacks(requested)
}

// 串行的是注册事务，不是网络：单批内部仍并行 import；失败不污染后续重试。
let queue: Promise<void> = Promise.resolve()
function enqueue(task: () => Promise<void>): Promise<void> {
  const run = queue.then(task)
  queue = run.then(() => undefined, () => undefined)
  return run
}

/** 确保一组 agentId 已注册；空槽/未知 id 与旧注册表一样静默无模块。 */
export function ensureAgentMechanics(agentIds: Iterable<string | null | undefined>): Promise<void> {
  const snapshot = [...agentIds]
  return enqueue(() => ensureNow(snapshot))
}

/** 测试 setup 与全角色工具使用：并行取码，严格按旧静态入口顺序注册全部模块。 */
export function ensureAllAgentMechanics(): Promise<void> {
  return enqueue(async () => {
    await ensureAllAgentSpecs()
    await ensureNow(entries.flatMap(entry => entry.agentIds))
  })
}