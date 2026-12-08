import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as Vue from 'vue'
import { createRenderer, defineComponent, h, nextTick, ref, type Ref } from 'vue'
import { ssrContextKey } from '@vue/runtime-core'
import { readFileSync } from 'node:fs'
import { compile } from '@vue/compiler-dom'
import { compileScript, parse } from '@vue/compiler-sfc'
import CalculatorView from '@/views/CalculatorView.vue'
import { newPinia } from '@/test/harness'
import { useConfigStore } from '@/stores/config'
import type { CatalogLoadStatus } from '@/stores/catalog'

const mocks = vi.hoisted(() => ({
  ensureAgentMechanics: vi.fn(),
  start: vi.fn(),
}))

const startupStatus: Ref<CatalogLoadStatus> = ref('idle')
const startupError = ref<string | null>(null)

vi.mock('@/mechanics', async importOriginal => ({
  ...await importOriginal<typeof import('@/mechanics')>(),
  ensureAgentMechanics: mocks.ensureAgentMechanics,
}))
vi.mock('@/composables/calculatorStartup', () => ({
  useCalculatorStartup: () => ({
    status: startupStatus,
    error: startupError,
    start: mocks.start,
  }),
}))
vi.mock('@/composables/useResourceCalc', () => ({ useResourceCalc: () => ({}) }))
vi.mock('@/composables/timeWeightAllocation', () => ({ useTimeWeightAutoAllocation: () => {} }))
vi.mock('@/components/AppHeader.vue', () => ({ default: { render: () => null } }))
vi.mock('@/components/RecordWindow.vue', () => ({ default: { render: () => null } }))
vi.mock('@/views/TeamConfigPage.vue', () => ({ __esModule: true, default: { render: () => null } }))
vi.mock('naive-ui', () => {
  const passthrough = (tag: string) => defineComponent({
    inheritAttrs: false,
    setup(_, { attrs, slots }) {
      return () => h(tag, attrs, slots.default?.())
    },
  })
  const empty = { render: () => null }
  return {
    NSpin: passthrough('div'),
    NAlert: passthrough('div'),
    NButton: passthrough('button'),
    NTabs: empty,
    NTabPane: empty,
  }
})

// Vitest 的 node SSR 转换只给 SFC 留 ssrRender；本用例要观察同步 DOM 门，编译同一模板的客户端 render。
const viewUrl = new URL('../../views/CalculatorView.vue', import.meta.url)
const { descriptor } = parse(readFileSync(viewUrl, 'utf8'), { filename: viewUrl.pathname })
const viewScript = compileScript(descriptor, { id: 'calculator-mechanics-contract' })
const viewRender = compile(descriptor.template!.content, {
  mode: 'function',
  prefixIdentifiers: true,
  bindingMetadata: viewScript.bindings,
})
Object.assign(CalculatorView, { render: new Function('Vue', viewRender.code)(Vue) })

interface TestNode {
  type: string
  text: string
  props: Record<string, unknown>
  children: TestNode[]
  parent: TestNode | null
}

function makeNode(type: string, text = ''): TestNode {
  return { type, text, props: {}, children: [], parent: null }
}

function insert(child: TestNode, parent: TestNode, anchor?: TestNode | null) {
  if (child.parent) {
    const oldIndex = child.parent.children.indexOf(child)
    if (oldIndex >= 0) child.parent.children.splice(oldIndex, 1)
  }
  const index = anchor ? parent.children.indexOf(anchor) : -1
  if (index >= 0) parent.children.splice(index, 0, child)
  else parent.children.push(child)
  child.parent = parent
}

const renderer = createRenderer<TestNode, TestNode>({
  patchProp(el, key, _previous, next) {
    if (next == null) delete el.props[key]
    else el.props[key] = next
  },
  insert,
  remove(child) {
    if (!child.parent) return
    const index = child.parent.children.indexOf(child)
    if (index >= 0) child.parent.children.splice(index, 1)
    child.parent = null
  },
  createElement: makeNode,
  createText: text => makeNode('#text', text),
  createComment: text => makeNode('#comment', text),
  setText(node, text) { node.text = text },
  setElementText(node, text) {
    for (const child of node.children) child.parent = null
    node.children = []
    if (text) insert(makeNode('#text', text), node)
  },
  parentNode: node => node.parent,
  nextSibling(node) {
    if (!node.parent) return null
    const index = node.parent.children.indexOf(node)
    return node.parent.children[index + 1] ?? null
  },
  querySelector: () => null,
  insertStaticContent(content, parent, anchor) {
    const node = makeNode('#static', content)
    insert(node, parent, anchor)
    return [node, node]
  },
})

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

function findNode(node: TestNode, predicate: (candidate: TestNode) => boolean): TestNode | undefined {
  if (predicate(node)) return node
  for (const child of node.children) {
    const found = findNode(child, predicate)
    if (found) return found
  }
  return undefined
}

function contentNode(root: TestNode): TestNode {
  const found = findNode(root, node => node.type === 'div' && String(node.props.class ?? '').includes('calc-content'))
  if (!found) throw new Error('calc-content not rendered')
  return found
}

function contentStatus(root: TestNode): unknown {
  return contentNode(root).props['data-startup-status']
}

function textContent(node: TestNode): string {
  return node.text + node.children.map(textContent).join('')
}

async function settle(): Promise<void> {
  await Promise.resolve()
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

const mounted: Array<{ unmount: () => void }> = []

function mountCalculator() {
  const root = makeNode('root')
  const app = renderer.createApp(CalculatorView)
  app.provide(ssrContextKey, { modules: new Set<string>() })
  app.mount(root)
  mounted.push(app)
  return { root, config: useConfigStore() }
}

beforeEach(() => {
  newPinia()
  startupStatus.value = 'ready'
  startupError.value = null
  mocks.ensureAgentMechanics.mockReset()
  mocks.start.mockReset()
  mocks.start.mockResolvedValue(true)
})

afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('CalculatorView mechanics startup contract', () => {
  it('immediate watch 启动即 ensure；flush:sync 在换队的同一同步步关闭内容门', async () => {
    mocks.ensureAgentMechanics.mockResolvedValue(undefined)
    const { root, config } = mountCalculator()
    expect(mocks.ensureAgentMechanics).toHaveBeenCalledWith(['', '', ''])
    await settle()
    expect(contentStatus(root)).toBe('ready')

    config.team[0]!.agentId = 'agent:new'
    expect(mocks.ensureAgentMechanics).toHaveBeenCalledTimes(2)
    expect(mocks.ensureAgentMechanics).toHaveBeenLastCalledWith(['agent:new', '', ''])
    await nextTick()
    expect(contentStatus(root)).toBe('loading')
    await settle()
    expect(contentStatus(root)).toBe('ready')
  })

  it('慢旧请求先完成时不能越过新 revision 开门，只有最后一队 ready', async () => {
    const oldRequest = deferred<void>()
    const latestRequest = deferred<void>()
    mocks.ensureAgentMechanics
      .mockImplementationOnce(() => oldRequest.promise)
      .mockImplementationOnce(() => latestRequest.promise)
    const { root, config } = mountCalculator()
    config.team[0]!.agentId = 'agent:new'
    expect(mocks.ensureAgentMechanics).toHaveBeenCalledTimes(2)

    oldRequest.resolve()
    await settle()
    expect(contentStatus(root)).toBe('loading')
    latestRequest.resolve()
    await settle()
    expect(contentStatus(root)).toBe('ready')
  })

  it('慢旧请求的错误不能覆盖新 revision 的 loading/ready', async () => {
    const oldRequest = deferred<void>()
    const latestRequest = deferred<void>()
    mocks.ensureAgentMechanics
      .mockImplementationOnce(() => oldRequest.promise)
      .mockImplementationOnce(() => latestRequest.promise)
    const { root, config } = mountCalculator()
    config.team[0]!.agentId = 'agent:new'

    oldRequest.reject(new Error('stale mechanics failure'))
    await settle()
    expect(contentStatus(root)).toBe('loading')
    expect(textContent(contentNode(root))).not.toContain('stale mechanics failure')
    latestRequest.resolve()
    await settle()
    expect(contentStatus(root)).toBe('ready')
  })

  it('retry 并行 start 与 ensure；mechanics 错误优先于 startup 错误', async () => {
    const firstEnsure = deferred<void>()
    mocks.ensureAgentMechanics.mockImplementationOnce(() => firstEnsure.promise)
    startupStatus.value = 'error'
    startupError.value = 'startup failure'
    const { root } = mountCalculator()
    firstEnsure.reject(new Error('mechanics failure'))
    await settle()
    expect(contentStatus(root)).toBe('error')
    expect(textContent(contentNode(root))).toContain('mechanics failure')
    expect(textContent(contentNode(root))).not.toContain('startup failure')

    const retryStart = deferred<boolean>()
    const retryEnsure = deferred<void>()
    mocks.start.mockClear()
    mocks.start.mockImplementation(() => {
      startupStatus.value = 'loading'
      startupError.value = null
      return retryStart.promise.then(result => {
        startupStatus.value = 'ready'
        return result
      })
    })
    mocks.ensureAgentMechanics.mockImplementationOnce(() => retryEnsure.promise)
    const button = findNode(root, node => node.type === 'button')
    expect(button).toBeDefined()
    const retry = (button!.props.onClick as () => Promise<void>)()
    expect(mocks.start).toHaveBeenCalledTimes(1)
    expect(mocks.ensureAgentMechanics).toHaveBeenCalledTimes(2)
    await nextTick()
    expect(contentStatus(root)).toBe('loading')

    retryStart.resolve(true)
    await settle()
    expect(contentStatus(root)).toBe('loading')
    retryEnsure.resolve()
    await retry
    await settle()
    expect(contentStatus(root)).toBe('ready')
  })
})
