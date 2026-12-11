import { invoke, isTauri } from '@tauri-apps/api/core'
import { ref, onMounted } from 'vue'
import type { AgentAction } from '~/utils/agent'
export type FileReview = {
  id: string
  path: string
  kind: 'access' | 'create' | 'edit'
  before?: string
  after?: string
}
type Result = { output: string; ok: boolean; halt?: boolean }
export function useFileWorkspace(
  notify: (title: string, description?: string, kind?: 'success' | 'error' | 'info') => void,
) {
  const status = ref<{
    roots: string[]
    locations: Record<string, string>
    backupDirectory: string
  }>({ roots: [], locations: {}, backupDirectory: '' })
  const review = ref<FileReview | null>(null)
  const working = ref(false)
  const error = ref('')
  let decision: ((result: Result) => void) | null = null
  async function refresh() {
    if (isTauri()) {
      const result = await invoke<typeof status.value>('file_workspace_status')
      if (result && Array.isArray(result.roots)) status.value = result
    }
  }
  async function decide(approved: boolean) {
    const preview = review.value
    if (!preview || working.value) return
    working.value = true
    try {
      if (!approved) {
        await invoke('cancel_file_action', { id: preview.id })
        decision?.({
          ok: false,
          halt: true,
          output: 'Cancelled. No file contents were read or changed by this action.',
        })
      } else if (preview.kind === 'access') {
        await invoke('grant_folder_access', { id: preview.id })
        await refresh()
        decision?.({ ok: true, output: 'Folder access granted for this session.' })
      } else {
        const receipt = await invoke<{ verified: boolean }>('apply_file_change', { id: preview.id })
        decision?.({ ok: receipt.verified, output: JSON.stringify(receipt) })
      }
    } catch (e) {
      decision?.({ ok: false, halt: true, output: String(e) })
      error.value = String(e)
    } finally {
      decision = null
      review.value = null
      working.value = false
    }
  }
  function ask(preview: FileReview) {
    error.value = ''
    return new Promise<Result>((resolve) => {
      decision = resolve
      review.value = preview
    })
  }
  async function access(path: string, cancelled: () => boolean) {
    const result = await invoke<{ allowed?: boolean; id: string; path: string }>(
      'prepare_folder_access',
      { path },
    )
    if (cancelled()) {
      if (result.id) await invoke('cancel_file_action', { id: result.id })
      return { ok: false, halt: true, output: 'Stopped before folder access.' }
    }
    if (result.allowed) return { ok: true, output: 'Folder is already approved.' }
    return ask({ ...result, kind: 'access' })
  }
  async function execute(action: AgentAction, cancelled: () => boolean): Promise<Result> {
    if (action.tool !== 'file_edit') {
      const allowed = await access(action.path!, cancelled)
      if (!allowed.ok) return allowed
    }
    if (cancelled()) return { ok: false, halt: true, output: 'Stopped before the file action.' }
    if (action.tool === 'file_read') {
      const r = await invoke<{
        readId: string
        path: string
        bytes: number
        startLine: number
        endLine: number
        totalLines: number
        truncated: boolean
        content: string
      }>('agent_file_read', { path: action.path, startLine: action.startLine || 1 })
      return {
        ok: true,
        output: JSON.stringify({
          readId: r.readId,
          path: r.path,
          bytes: r.bytes,
          startLine: r.startLine,
          endLine: r.endLine,
          totalLines: r.totalLines,
          truncated: r.truncated,
          content: r.content,
        }),
      }
    }
    if (action.tool === 'file_list') {
      const r = await invoke<{ path: string; truncated: boolean; entries: unknown[] }>(
        'agent_file_list',
        { path: action.path },
      )
      return {
        ok: true,
        output: JSON.stringify({ path: r.path, truncated: r.truncated, entries: r.entries }),
      }
    }
    const preview = await invoke<FileReview>(
      action.tool === 'file_edit' ? 'prepare_file_edit' : 'prepare_file_write',
      action.tool === 'file_edit'
        ? {
            readId: action.readId,
            oldText: action.oldText || '',
            newText: action.newText,
            mode: action.mode || 'replace',
          }
        : { path: action.path, content: action.content },
    )
    if (cancelled()) {
      await invoke('cancel_file_action', { id: preview.id })
      return {
        ok: false,
        halt: true,
        output: 'Stopped before reviewing the change. No file was changed.',
      }
    }
    return ask(preview)
  }
  async function addFolder(path: string) {
    try {
      const result = await access(path, () => false)
      if (!result.ok && !result.halt) error.value = result.output
    } catch (e) {
      error.value = String(e)
    }
  }
  async function revoke(path: string) {
    try {
      await invoke('revoke_folder_access', { path })
      await refresh()
      notify('Folder access removed')
    } catch (e) {
      error.value = String(e)
    }
  }
  async function stop() {
    if (review.value && !working.value) await decide(false)
  }
  onMounted(() => {
    void refresh().catch((e) => {
      error.value = String(e)
    })
  })
  return { status, review, working, error, decide, refresh, execute, addFolder, revoke, stop }
}
