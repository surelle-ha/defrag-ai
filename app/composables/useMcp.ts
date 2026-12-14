import { ref, watch, onMounted, onUnmounted } from 'vue'
import { invoke, isTauri } from '@tauri-apps/api/core'
export type McpServer = {
  id: string
  name: string
  transport: 'stdio' | 'http'
  command: string
  args: string[]
  url: string
}
export type McpTool = {
  serverId: string
  serverName?: string
  name: string
  description?: string
  inputSchema: Record<string, unknown>
}
export type McpReview = {
  id: string
  serverId: string
  serverName: string
  name: string
  arguments: Record<string, unknown>
  approved: boolean
}
export function useMcp() {
  const status = ref<{
    servers: McpServer[]
    connected: string[]
    tools: McpTool[]
    allowed: string[]
  }>({ servers: [], connected: [], tools: [], allowed: [] })
  const review = ref<McpReview | null>(null),
    error = ref(''),
    working = ref(false)
  let resolveReview: ((scope: string | null) => void) | undefined
  let activeId = '',
    generation = 0
  async function refresh() {
    if (isTauri()) {
      const next = await invoke<typeof status.value>('mcp_status')
      status.value = {
        ...next,
        tools: next.tools.map((tool) => ({
          ...tool,
          serverName: next.servers.find((server) => server.id === tool.serverId)?.name,
        })),
      }
    }
  }
  async function run(task: () => Promise<unknown>) {
    working.value = true
    error.value = ''
    try {
      await task()
      await refresh()
    } catch (e) {
      error.value = String(e)
    } finally {
      working.value = false
    }
  }
  async function decide(scope: string | null) {
    resolveReview?.(scope)
    resolveReview = undefined
    review.value = null
  }
  async function execute(action: {
    serverId?: string
    name?: string
    arguments?: Record<string, unknown>
  }) {
    const token = generation
    const preview = await invoke<McpReview>('mcp_prepare', {
      serverId: action.serverId,
      name: action.name,
      arguments: action.arguments,
    })
    activeId = preview.id
    if (token !== generation) {
      await invoke('mcp_cancel', { id: preview.id })
      activeId = ''
      return { ok: false, halt: true, output: 'MCP call stopped before approval.' }
    }
    const scope = preview.approved
      ? 'once'
      : await new Promise<string | null>((resolve) => {
          resolveReview = resolve
          review.value = preview
        })
    if (!scope) {
      await invoke('mcp_cancel', { id: preview.id })
      activeId = ''
      return { ok: false, halt: true, output: 'MCP call was not executed: approval was declined.' }
    }
    try {
      const started = Date.now()
      const result = await invoke<{ isError?: boolean }>('mcp_call', { id: preview.id, scope })
      const elapsedMs = Date.now() - started
      await refresh()
      return { ok: !result.isError, output: JSON.stringify(result), elapsedMs }
    } finally {
      activeId = ''
    }
  }
  function stop() {
    generation++
    if (activeId) void invoke('mcp_cancel', { id: activeId }).catch(() => {})
    void decide(null)
  }
  onMounted(() => {
    void refresh().catch((e) => {
      error.value = String(e)
    })
  })
  onUnmounted(stop)
  return { status, review, error, working, refresh, run, decide, execute, stop }
}
