import { ref, watch, onMounted, onUnmounted } from 'vue'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
export function useUpdates() {
  const info = ref<{ version: string; available: boolean; releaseUrl: string } | null>(null),
    checking = ref(false),
    working = ref(false),
    ready = ref(false),
    error = ref(''),
    progress = ref(0),
    confirm = ref(false),
    automatic = ref(true)
  let unlisten: UnlistenFn | undefined, timer: ReturnType<typeof setInterval> | undefined
  async function check() {
    if (!isTauri() || checking.value || working.value) return
    checking.value = true
    error.value = ''
    try {
      const next = await invoke<NonNullable<typeof info.value>>('updates_check')
      if (info.value?.version !== next.version) ready.value = false
      info.value = next
    } catch (e) {
      error.value = String(e)
    } finally {
      checking.value = false
    }
  }
  async function install() {
    confirm.value = false
    working.value = true
    error.value = ''
    try {
      if (!ready.value) {
        await invoke('updates_download')
        ready.value = true
      }
      await invoke('updates_install')
    } catch (e) {
      error.value = String(e)
    } finally {
      working.value = false
    }
  }
  onMounted(async () => {
    automatic.value = localStorage.getItem('defrag.autoUpdates') !== 'false'
    if (!isTauri()) return
    unlisten = await listen<{ received: number; total: number }>(
      'update-progress',
      (e) =>
        (progress.value = Math.round((e.payload.received / Math.max(1, e.payload.total)) * 100)),
    )
    if (automatic.value) void check()
    timer = setInterval(
      () => {
        if (automatic.value) void check()
      },
      6 * 60 * 60 * 1000,
    )
  })
  watch(automatic, (value) => {
    localStorage.setItem('defrag.autoUpdates', String(value))
    if (value) void check()
  })
  onUnmounted(() => {
    unlisten?.()
    clearInterval(timer)
  })
  return { info, checking, working, ready, error, progress, confirm, automatic, check, install }
}
