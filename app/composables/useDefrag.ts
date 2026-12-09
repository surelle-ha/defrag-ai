import { Channel, invoke, isTauri } from '@tauri-apps/api/core'
import type { Conversation } from '~/utils/chat'
import { contextMessages, conversationTitle, readConversations } from '~/utils/chat'

type Model = { name: string; size: number; details?: { parameter_size?: string } }
type Protection = {
  active: boolean
  supported: boolean
  affinity: number
  shortcutError: string | null
}
type Frame = {
  message?: { content?: string }
  done?: boolean
  status?: string
  total?: number
  completed?: number
  eval_count?: number
  eval_duration?: number
}

export function useDefrag() {
  const native = ref(false)
  const conversations = ref<Conversation[]>([])
  const currentId = ref('')
  const current = computed(() => conversations.value.find((c) => c.id === currentId.value))
  const models = ref<Model[]>([])
  const model = ref('qwen3:1.7b')
  const online = ref(false)
  const modelDir = ref('')
  const connecting = ref(false)
  const busy = ref(false)
  const error = ref('')
  const protection = ref<Protection>({
    active: false,
    supported: false,
    affinity: 0,
    shortcutError: null,
  })
  const pinned = ref(false)
  const remember = ref(false)
  const downloading = ref('')
  const downloadStatus = ref('')
  const downloadPercent = ref(0)
  const speed = ref('')
  let chatRequest = ''
  let pullRequest = ''
  let timer: ReturnType<typeof setInterval> | undefined

  function fail(e: unknown) {
    error.value = String(e)
  }
  function newChat() {
    if (busy.value) return
    const empty = conversations.value.find((c) => !c.messages.length)
    if (empty) {
      currentId.value = empty.id
      return
    }
    const conversation: Conversation = {
      id: crypto.randomUUID(),
      title: 'New conversation',
      createdAt: Date.now(),
      messages: [],
    }
    conversations.value.unshift(conversation)
    currentId.value = conversation.id
    error.value = ''
    speed.value = ''
  }
  function selectChat(id: string) {
    if (!busy.value) {
      currentId.value = id
      error.value = ''
      speed.value = ''
    }
  }
  function deleteChat(id: string) {
    if (busy.value) return
    conversations.value = conversations.value.filter((c) => c.id !== id)
    if (currentId.value === id) {
      currentId.value = conversations.value[0]?.id || ''
      if (!currentId.value) newChat()
    }
  }
  async function refresh(silent = false) {
    if (!native.value) return
    if (!silent) connecting.value = true
    try {
      const status = await invoke<{ ready: boolean; models: Model[]; modelDir: string }>(
        'engine_status',
      )
      models.value = status.models
      online.value = status.ready
      modelDir.value = status.modelDir
      if (models.value.length && !models.value.some((m) => m.name === model.value))
        model.value = models.value[0]!.name
    } catch (e) {
      online.value = false
      models.value = []
      if (!silent) fail(e)
    } finally {
      connecting.value = false
    }
  }
  async function startEngine() {
    error.value = ''
    connecting.value = true
    try {
      await invoke('start_engine')
      await refresh()
      if (!online.value)
        throw new Error('llama.cpp runtime is missing. Run pnpm ai:runtime, then restart.')
    } catch (e) {
      fail(e)
    } finally {
      connecting.value = false
    }
  }
  async function send(text: string) {
    if (!text.trim() || busy.value) return
    error.value = ''
    if (!native.value) {
      error.value = 'Open the desktop app with pnpm desktop to use local AI and capture protection.'
      return
    }
    if (!online.value || !models.value.some((m) => m.name === model.value)) {
      error.value = 'Set up llama.cpp and download a Hugging Face model in Settings first.'
      return
    }
    if (!current.value) newChat()
    const conversation = current.value!
    conversation.messages.push({
      id: crypto.randomUUID(),
      role: 'user',
      content: text.trim(),
      state: 'complete',
    })
    if (conversation.messages.length === 1) conversation.title = conversationTitle(text)
    const context = contextMessages(conversation.messages)
    const assistantId = crypto.randomUUID()
    conversation.messages.push({
      id: assistantId,
      role: 'assistant',
      content: '',
      state: 'streaming',
    })
    const assistant = () => conversation.messages.find((m) => m.id === assistantId)!
    busy.value = true
    speed.value = ''
    const id = crypto.randomUUID()
    chatRequest = id
    const channel = new Channel<Frame>()
    channel.onmessage = (frame) => {
      if (chatRequest !== id) return
      assistant().content += frame.message?.content || ''
      if (frame.done) {
        if (frame.eval_count && frame.eval_duration)
          speed.value = `${(frame.eval_count / (frame.eval_duration / 1e9)).toFixed(1)} tokens / sec`
      }
    }
    try {
      const result = await invoke<{ content: string; stopped: boolean }>('chat', {
        requestId: id,
        model: model.value,
        messages: context,
        onEvent: channel,
      })
      // The final snapshot is authoritative even if an IPC stream callback is delayed.
      chatRequest = ''
      assistant().content = result.content
      assistant().state = result.stopped ? 'stopped' : 'complete'
    } catch (e) {
      assistant().state = 'error'
      fail(e)
    } finally {
      chatRequest = ''
      busy.value = false
    }
  }
  async function stop() {
    if (chatRequest) await invoke('cancel_request', { requestId: chatRequest }).catch(fail)
  }
  async function download(name: string) {
    if (!native.value || !online.value || downloading.value) return
    error.value = ''
    downloading.value = name
    downloadPercent.value = 0
    downloadStatus.value = 'Preparing download…'
    const id = crypto.randomUUID()
    pullRequest = id
    let complete = false
    const channel = new Channel<Frame>()
    channel.onmessage = (frame) => {
      if (pullRequest !== id) return
      downloadStatus.value = frame.status || 'Downloading…'
      downloadPercent.value = frame.total
        ? Math.round(((frame.completed || 0) / frame.total) * 100)
        : 0
      if (frame.status === 'success') complete = true
    }
    try {
      await invoke('pull_model', { requestId: id, model: name, onEvent: channel })
      await refresh(true)
      if (complete || models.value.some((m) => m.name === name)) model.value = name
    } catch (e) {
      fail(e)
    } finally {
      downloading.value = ''
      pullRequest = ''
      downloadStatus.value = ''
    }
  }
  async function cancelDownload() {
    if (pullRequest) await invoke('cancel_request', { requestId: pullRequest }).catch(fail)
  }
  async function setProtection(enabled: boolean) {
    if (!native.value) return
    try {
      protection.value = await invoke<Protection>('set_capture_protection', { enabled })
    } catch (e) {
      fail(e)
    }
  }
  async function togglePin() {
    if (!native.value) return
    try {
      await invoke('set_always_on_top', { enabled: !pinned.value })
      pinned.value = !pinned.value
    } catch (e) {
      fail(e)
    }
  }
  function clearHistory() {
    if (busy.value) return
    conversations.value = []
    localStorage.removeItem('defrag.history')
    newChat()
  }

  onMounted(async () => {
    native.value = isTauri()
    try {
      remember.value = localStorage.getItem('defrag.remember') === 'true'
      model.value = localStorage.getItem('defrag.model') || model.value
      if (remember.value)
        conversations.value = readConversations(localStorage.getItem('defrag.history'))
    } catch {
      error.value = 'Local storage is unavailable. This session will stay in memory.'
    }
    currentId.value = conversations.value[0]?.id || ''
    if (!currentId.value) newChat()
    if (native.value) {
      try {
        protection.value = await invoke<Protection>('protection_status')
      } catch (e) {
        fail(e)
      }
      await refresh(true)
      timer = setInterval(async () => {
        if (!busy.value && !downloading.value) await refresh(true)
        try {
          protection.value = await invoke<Protection>('protection_status')
        } catch {
          protection.value.active = false
        }
      }, 15000)
    }
  })
  watch(
    [remember, conversations, model],
    () => {
      try {
        localStorage.setItem('defrag.remember', String(remember.value))
        localStorage.setItem('defrag.model', model.value)
        if (remember.value)
          localStorage.setItem('defrag.history', JSON.stringify(conversations.value))
        else localStorage.removeItem('defrag.history')
      } catch {
        error.value = 'Could not save local history. Storage may be full.'
      }
    },
    { deep: true },
  )
  onUnmounted(() => {
    if (timer) clearInterval(timer)
  })

  return {
    native,
    conversations,
    currentId,
    current,
    models,
    model,
    online,
    connecting,
    busy,
    error,
    protection,
    pinned,
    remember,
    downloading,
    downloadStatus,
    downloadPercent,
    speed,
    modelDir,
    newChat,
    selectChat,
    deleteChat,
    refresh,
    startEngine,
    send,
    stop,
    download,
    cancelDownload,
    setProtection,
    togglePin,
    clearHistory,
  }
}
