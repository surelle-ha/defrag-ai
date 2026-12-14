// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { createApp, ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue'
const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({
  invoke: rpc,
  isTauri: () => true,
  Channel: class {
    onmessage: (frame: unknown) => void = () => {}
  },
}))
vi.mock('@tauri-apps/api/event', () => ({ listen: async () => () => {} }))
import { useDefrag } from '../../app/composables/useDefrag'
let app: ReturnType<typeof createApp>
afterEach(() => {
  app?.unmount()
  vi.unstubAllGlobals()
  rpc.mockReset()
  document.body.innerHTML = ''
})
describe('same-bubble response continuation', () => {
  it('streams both passes, preserves the full reply, and supports a further manual continuation', async () => {
    for (const [name, value] of Object.entries({ ref, computed, watch, onMounted, onUnmounted }))
      vi.stubGlobal(name, value)
    vi.stubGlobal('useUsage', () => ({ sync: vi.fn().mockResolvedValue(undefined) }))
    vi.stubGlobal('useRag', () => ({ retrieval: ref({ mode: 'threshold', threshold: 0.5 }) }))
    const storage = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    })
    localStorage.setItem(
      'defrag.preferences',
      JSON.stringify({ version: 1, useCase: 'general', responseStyle: 'balanced' }),
    )
    localStorage.setItem('defrag.autoTitles', 'false')
    localStorage.setItem('defrag.model', 'qwen3:0.6b')
    localStorage.setItem('defrag.memoryEnabled', 'false')
    const requests: any[] = []
    let state: ReturnType<typeof useDefrag>,
      streamedSecond = ''
    rpc.mockImplementation(async (cmd: string, args: any) => {
      if (cmd === 'mcp_status') return { servers: [], connected: [], tools: [], allowed: [] }
      if (cmd === 'voice_status') return { ready: false, supported: true }
      if (cmd === 'updates_check') return { version: '0.9.5', available: false }
      if (cmd === 'engine_status')
        return {
          ready: true,
          models: [{ name: 'qwen3:0.6b', size: 1 }],
          compatible: ['qwen3:0.6b'],
          modelDir: 'fixture',
          device: { supported: true },
        }
      if (cmd === 'protection_status') return { active: true, supported: true, affinity: 17 }
      if (cmd === 'read_memory') return { markdown: '', path: 'fixture/memory.md' }
      if (cmd === 'chat') {
        if (args.mode === 'agent')
          return { content: '{"tool":"finish"}', stopped: false, truncated: false }
        requests.push(args)
        if (requests.length === 2)
          requests[0].onEvent.onmessage({ message: { content: 'stale previous-pass chunk' } })
        const content =
          requests.length === 1
            ? 'A paragraph.\n\n```ts\nconst orbit ='
            : requests.length === 2
              ? ' 42;\n```'
              : '\n\nDone.'
        args.onEvent.onmessage({ message: { content } })
        if (requests.length === 2) streamedSecond = state.current.value!.messages.at(-1)!.content
        await nextTick()
        return { content, stopped: false, truncated: requests.length < 3 }
      }
    })
    const root = document.createElement('div')
    document.body.append(root)
    app = createApp({
      setup() {
        state = useDefrag()
        return () => null
      },
    })
    app.mount(root)
    await vi.waitFor(() => expect(state.online.value).toBe(true))
    await state!.send('Write an orbit example.')
    expect(requests).toHaveLength(2)
    expect(streamedSecond).toBe('A paragraph.\n\n```ts\nconst orbit = 42;\n```')
    const first = state!.current.value!.messages.at(-1)!
    expect(first.content).toBe(streamedSecond)
    expect(first.truncated).toBe(true)
    expect(first.content).not.toContain('Response reached the length limit')
    await state!.continueResponse(first.id)
    expect(requests).toHaveLength(3)
    expect(state!.current.value!.messages.filter((m) => m.role === 'assistant')).toHaveLength(1)
    expect(first.content).toBe(streamedSecond + '\n\nDone.')
    expect(first.truncated).toBe(false)
    expect(first.state).toBe('complete')
    expect(state!.busy.value).toBe(false)
  })
})
