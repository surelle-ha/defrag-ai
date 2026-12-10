import { invoke, isTauri } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { readLibraryDocument, type RagStatus } from '~/utils/library'
export function useRag(
  notify: (title: string, description?: string, kind?: 'success' | 'error' | 'info') => void,
) {
  const status = ref<RagStatus | null>(null)
  const working = ref(false)
  const activity = ref('')
  const progress = ref(0)
  const error = ref('')
  const retrieval = ref({ mode: 'threshold', threshold: 0.5 })
  onMounted(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('defrag.retrieval') || 'null')
      if (
        saved &&
        ['closest', 'threshold'].includes(saved.mode) &&
        Number.isFinite(saved.threshold) &&
        saved.threshold >= 0 &&
        saved.threshold <= 1
      )
        retrieval.value = saved
    } catch {}
  })
  watch(
    retrieval,
    (value) => {
      try {
        localStorage.setItem('defrag.retrieval', JSON.stringify(value))
      } catch {}
    },
    { deep: true },
  )
  let unlisten: UnlistenFn | undefined
  async function refresh() {
    if (isTauri()) status.value = await invoke<RagStatus>('rag_status')
  }
  async function run(task: () => Promise<unknown>) {
    if (working.value) return
    working.value = true
    error.value = ''
    progress.value = 0
    try {
      await task()
      await refresh()
    } catch (e) {
      error.value = String(e)
      notify('Library needs attention', String(e), 'error')
      await refresh().catch(() => {})
    } finally {
      working.value = false
    }
  }
  async function importFiles(files: File[]) {
    await run(async () => {
      for (const file of files) {
        activity.value = `Reading ${file.name}…`
        const data = await readLibraryDocument(file)
        notify(
          'Copying document',
          `${file.name} is being copied into your local Library. Your original stays in place.`,
          'info',
        )
        await invoke('rag_import', data)
        await refresh()
        notify('Document ready', `${file.name} is copied and indexed for offline Library search.`)
      }
    })
  }
  async function setup() {
    await run(async () => {
      await invoke('rag_setup')
      notify('RAG Engine ready', 'The verified embedding model is available offline.')
    })
  }
  async function reindex(id: string) {
    await run(async () => {
      await invoke('rag_reindex', { id })
      notify('Document reindexed')
    })
  }
  async function remove(id: string) {
    await run(async () => {
      await invoke('rag_delete', { id })
      notify('Document deleted', 'Its copied file, extracted text, and vectors were removed.')
    })
  }
  async function rebuild() {
    await run(async () => {
      for (const doc of status.value?.documents || []) {
        await invoke('rag_reindex', { id: doc.id })
        await refresh()
      }
      notify('Library index rebuilt')
    })
  }
  onMounted(async () => {
    if (!isTauri()) return
    unlisten = await listen<{ status: string; completed: number; total: number }>(
      'rag-progress',
      (event) => {
        activity.value = event.payload.status
        progress.value = event.payload.total
          ? Math.round((event.payload.completed / event.payload.total) * 100)
          : 0
        void refresh().catch(() => {})
      },
    )
    await refresh().catch((e) => {
      error.value = String(e)
    })
  })
  onUnmounted(() => unlisten?.())
  return {
    retrieval,
    status,
    working,
    activity,
    progress,
    error,
    refresh,
    importFiles,
    setup,
    reindex,
    remove,
    rebuild,
  }
}
