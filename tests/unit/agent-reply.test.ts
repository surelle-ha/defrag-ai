// @vitest-environment jsdom
import { it, expect, vi, afterEach } from 'vitest'
import { createApp, ref, computed, watch, onMounted, onUnmounted } from 'vue'
const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({
  invoke: rpc,
  isTauri: () => true,
  Channel: class {
    onmessage = () => {}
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
it('keeps the model-authored reply and attaches exact runtime output as an app record', async () => {
  for (const [name, value] of Object.entries({ ref, computed, watch, onMounted, onUnmounted }))
    vi.stubGlobal(name, value)
  vi.stubGlobal('useUsage', () => ({ sync: vi.fn().mockResolvedValue(undefined) }))
  vi.stubGlobal('useRag', () => ({ retrieval: ref({ mode: 'threshold', threshold: 0.5 }) }))
  const storage = new Map<string, string>([
    [
      'defrag.preferences',
      JSON.stringify({ version: 1, useCase: 'general', responseStyle: 'concise' }),
    ],
    ['defrag.model', 'qwen3:0.6b'],
    ['defrag.autoTitles', 'false'],
    ['defrag.memoryEnabled', 'false'],
    ['defrag.remember', 'true'],
  ])
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  })
  let plans = 0
  const modelReply = 'I completed the computation. Its exact output is attached.'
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
    if (cmd === 'host_runtimes') return [{ id: 'python', available: true, version: 'fixture' }]
    if (cmd === 'host_permissions') return { python: 'allow' }
    if (cmd === 'read_memory') return { markdown: '', path: 'fixture/memory.md' }
    if (cmd === 'file_workspace_status')
      return { roots: [], locations: {}, backupDirectory: 'fixture' }
    if (cmd === 'prepare_host_run')
      return { id: 'r', runtime: 'python', code: args.code, approved: true }
    if (cmd === 'execute_host_run')
      return {
        ok: true,
        runtime: 'python',
        validation: { passed: 1, failed: 0 },
        executedAt: 'test',
        phases: [
          {
            phase: 'run',
            result: {
              stdout: '7\n',
              stderr: '',
              exitCode: 0,
              timedOut: false,
              cancelled: false,
              outputLimited: false,
            },
          },
        ],
      }
    if (cmd === 'chat') {
      if (args.mode === 'agent')
        return {
          content:
            ++plans === 1
              ? '{"tool":"python","code":"print(sum([3,4]))"}'
              : plans === 2
                ? JSON.stringify({
                    tool: 'validate',
                    runtime: 'python',
                    code: 'assert sum([3,4]) == 7',
                    forSteps: [state.current.value!.messages.at(-1)!.steps![0]!.id],
                  })
                : '{"tool":"finish"}',
          stopped: false,
          truncated: false,
        }
      expect(args.mode).toBe('execution_summary')
      expect(JSON.stringify(args.messages)).toContain('print(sum([3,4]))')
      expect(JSON.stringify(args.messages)).toContain('7')
      args.onEvent.onmessage({ message: { content: '{"explanation":"' } })
      expect(state.current.value!.messages.at(-1)!.content).toBe('')
      return {
        content: JSON.stringify({ explanation: modelReply }),
        stopped: false,
        truncated: false,
      }
    }
  })
  let state!: ReturnType<typeof useDefrag>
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
  await state.send('Compute the sum of these values.')
  const message = state.current.value!.messages.at(-1)!
  expect(message.content).toBe(modelReply)
  expect(message.annotations).toEqual([
    {
      origin: 'app',
      kind: 'execution',
      tool: 'python',
      content: '```text\n7\n```',
      excerpt: false,
      execution: {
        stepId: message.steps![0]!.id,
        source: 'print(sum([3,4]))',
        language: 'python',
        status: 'done',
        exitCode: 0,
        elapsedMs: expect.any(Number),
        checkedBy: [message.steps![1]!.id],
      },
    },
  ])
  expect(message.state).toBe('complete')
  expect(message.agentLimited).toBe(false)
  expect(message.content).not.toContain('Python returned')
})
