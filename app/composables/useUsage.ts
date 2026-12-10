import { invoke, isTauri } from '@tauri-apps/api/core'
import type { Conversation, Message } from '~/utils/chat'
import { DEFAULT_IMPACT, readImpact, type UsageStats } from '~/utils/usage'
export function useUsage() {
  const stats = ref<UsageStats | null>(null)
  const error = ref('')
  const assumptions = ref({ ...DEFAULT_IMPACT })
  async function refresh() {
    if (!isTauri()) return
    try {
      stats.value = await invoke<UsageStats>('usage_status')
      error.value = ''
    } catch (e) {
      error.value = String(e)
    }
  }
  async function sync(conversations: Conversation[]) {
    if (!isTauri()) return
    const chats = conversations
      .filter((c) => c.messages.length)
      .map((c) => {
        const unique = new Map<string, Message>()
        for (const m of [...c.messages, ...(c.branches?.flatMap((b) => b.messages) || [])])
          if (m.role === 'user' || m.content.trim()) unique.set(m.id, m)
        return { id: c.id, messages: [...unique.values()].map((m) => ({ id: m.id, role: m.role })) }
      })
    try {
      if (chats.length) await invoke('sync_usage', { chats })
      await refresh()
    } catch (e) {
      error.value = String(e)
    }
  }
  onMounted(() => {
    assumptions.value = readImpact(localStorage.getItem('defrag.impact'))
    void refresh()
  })
  watch(
    assumptions,
    (value) => {
      try {
        localStorage.setItem('defrag.impact', JSON.stringify(readImpact(JSON.stringify(value))))
      } catch {
        error.value = 'Impact assumptions could not be saved.'
      }
    },
    { deep: true },
  )
  return { stats, error, assumptions, refresh, sync }
}
