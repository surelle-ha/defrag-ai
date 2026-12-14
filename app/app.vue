<script setup lang="ts">
import {
  Search,
  BookOpen,
  Globe,
  Pencil,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronDown,
  Code2,
  Copy,
  Cpu,
  EyeOff,
  Feather,
  Fingerprint,
  LockKeyhole,
  Maximize2,
  MessageSquare,
  Minus,
  PanelLeftClose,
  Pin,
  Plus,
  Settings2,
  Shield,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  X,
  Zap,
  Paperclip,
  Image as ImageIcon,
  Mic,
} from '@lucide/vue'
import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import type { Message } from '~/utils/chat'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { readAttachment, DOCUMENT_ACCEPT, IMAGE_ACCEPT, type Attachment } from '~/utils/attachments'
import type { Preferences } from '~/utils/preferences'
import type { PromptBarSource } from '~/components/PromptBar.vue'
import type { SearchResult } from '~/utils/search'
import { promptSuggestions } from '~/utils/suggestions'

const d = useDefrag()
const motion = useMotion()
const {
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
  thinkingLabel,
  preferences,
  onboarded,
  notifications,
  library,
  activeModel,
  memorySaving,
} = d
const { librarySearch, webSearch } = d
const searchOpen = ref(false)
const settingsPage = ref('models')
const settingsFocus = ref('')
const libraryDocument = ref('')
const libraryOpen = ref(false)
const profileOpen = ref(false)
const closing = ref(false)
const quitting = ref(false)
const deleteId = ref('')
const editing = ref('')
const editDraft = ref('')
const menu = ref<{
  x: number
  y: number
  message: Message
  selection: string
  code: string
} | null>(null)
let closeListener: UnlistenFn | undefined
function contextMenu(event: MouseEvent) {
  event.preventDefault()
  const target = event.target as HTMLElement
  const article = target.closest<HTMLElement>('[data-message-id]')
  const message = current.value?.messages.find((m) => m.id === article?.dataset.messageId)
  if (!message) {
    menu.value = null
    return
  }
  menu.value = {
    x: Math.max(8, Math.min(event.clientX, window.innerWidth - 226)),
    y: Math.max(8, Math.min(event.clientY, window.innerHeight - 210)),
    message,
    selection: window.getSelection()?.toString() || '',
    code: target.closest('pre')?.querySelector('code')?.textContent || '',
  }
}
function startEdit(message: Message) {
  editing.value = message.id
  editDraft.value = message.content
  menu.value = null
  nextTick(() => document.querySelector<HTMLTextAreaElement>('.message-edit textarea')?.focus())
}
async function submitEdit() {
  const id = editing.value
  const text = editDraft.value
  editing.value = ''
  await d.editMessage(id, text)
}
async function quit() {
  quitting.value = true
  try {
    await invoke('quit_app')
  } catch (e) {
    quitting.value = false
    d.notify('Could not close app', String(e), 'error')
  }
}
async function tray() {
  closing.value = false
  await windowAction('hide')
}
function dismissMenu(event: MouseEvent) {
  if (!(event.target as HTMLElement).closest('.chat-context-menu')) menu.value = null
}
function confirmDelete() {
  d.deleteChat(deleteId.value)
  deleteId.value = ''
}
function copyMenu(kind: 'selection' | 'code' | 'message') {
  const item = menu.value
  if (!item) return
  void copy(item.message.id, kind === 'message' ? item.message.content : item[kind])
  menu.value = null
}
function regenerateMenu() {
  const item = menu.value
  if (item) void d.regenerate(item.message.id)
  menu.value = null
}
const draft = ref('')
const settings = ref(false)
const sidebar = ref(true)
const copied = ref('')
const customize = ref(false)
const scroller = ref<HTMLElement>()
const input = ref<{ focusInput: () => void }>()
const documentInput = ref<HTMLInputElement>()
const imageInput = ref<HTMLInputElement>()
const attachments = ref<Attachment[]>([])
const readingAttachment = ref(false)
const viewedImage = ref<{ src: string; name: string } | null>(null)
function openImage(attachment: Attachment) {
  if (attachment.kind === 'image' && attachment.dataUrl?.startsWith('data:image/'))
    viewedImage.value = { src: attachment.dataUrl, name: attachment.name }
}
const promptModels = computed(() =>
  library.value
    .filter((m) => models.value.some((installed) => installed.name === m.id))
    .map((m) => ({ key: m.id, name: m.label })),
)
const promptSources = computed<PromptBarSource[]>(() => [
  ...(ready.value && activeModel.value?.documents
    ? [
        {
          key: 'document',
          name: 'Attach document',
          description: 'PDF, DOCX, or text',
          icon: Paperclip,
        },
      ]
    : []),
  ...(ready.value && activeModel.value?.images
    ? [{ key: 'image', name: 'Attach image', description: 'PNG, JPEG, or WebP', icon: ImageIcon }]
    : []),
  {
    key: 'library',
    name: 'Library search',
    description: librarySearch.value ? 'On · search local documents' : 'Off · use local documents',
    icon: BookOpen,
  },
  {
    key: 'web',
    name: 'Web search',
    description: webSearch.value ? 'On · question text goes online' : 'Off · use search results',
    icon: Globe,
  },
  {
    key: 'models',
    name: 'Manage models',
    description: 'Download or manage local models',
    icon: Cpu,
  },
])
function selectPromptSource(key: string) {
  if (busy.value) return
  if (key === 'document') documentInput.value?.click()
  else if (key === 'image') imageInput.value?.click()
  else if (key === 'library') librarySearch.value = !librarySearch.value
  else if (key === 'web') webSearch.value = !webSearch.value
  else if (key === 'models') openSettings('models')
}

function openSearch() {
  settings.value = false
  libraryOpen.value = false
  profileOpen.value = false
  searchOpen.value = true
}
function openSettings(page = 'models', focus = '') {
  searchOpen.value = false
  libraryOpen.value = false
  profileOpen.value = false
  settingsPage.value = page
  settingsFocus.value = focus
  settings.value = true
}
function openLibrary(id = '') {
  searchOpen.value = false
  settings.value = false
  profileOpen.value = false
  libraryDocument.value = id
  libraryOpen.value = true
}
async function navigateSearch(result: SearchResult) {
  if (result.kind === 'chat') {
    if (busy.value) return
    searchOpen.value = false
    editing.value = ''
    d.selectChat(result.chatId!)
    if (result.version != null) d.switchVersion(result.version)
    await nextTick()
    const target = Array.from(document.querySelectorAll<HTMLElement>('[data-message-id]')).find(
      (el) => el.dataset.messageId === result.messageId,
    )
    if (target) {
      target.scrollIntoView({
        block: 'center',
        behavior: window.matchMedia('(prefers-reduced-motion:reduce)').matches
          ? 'instant'
          : 'smooth',
      })
      target.classList.add('search-highlight')
      target.setAttribute('tabindex', '-1')
      target.focus({ preventScroll: true })
      setTimeout(() => target.classList.remove('search-highlight'), 2400)
    }
  } else if (result.kind === 'document') openLibrary(result.documentId)
  else if (result.kind === 'model' || result.kind === 'memory' || result.kind === 'setting')
    openSettings(result.target, result.focusId)
  else if (result.target === 'library') openLibrary()
  else if (result.target === 'profile') {
    searchOpen.value = false
    profileOpen.value = true
  } else if (result.target === 'new') {
    if (!busy.value) {
      searchOpen.value = false
      d.newChat()
      nextTick(() => input.value?.focusInput())
    }
  } else if (result.target === 'window') openSettings('window')
  else if (result.target === 'search')
    document.querySelector<HTMLInputElement>('[aria-label="Search your workspace"]')?.focus()
}
const suggestionSeed = ref(Date.now())
const prompts = computed(() =>
  promptSuggestions(
    {
      images: activeModel.value?.images,
      documents: activeModel.value?.documents,
      library: !!d.rag.status.value?.documents.length,
      mcp: !!d.mcp.status.value.tools.length,
    },
    suggestionSeed.value,
  ),
)
function refreshSuggestions() {
  suggestionSeed.value = crypto.getRandomValues(new Uint32Array(1))[0]!
}
watch(currentId, refreshSuggestions)

const modelLabel = computed(
  () => library.value.find((m) => m.name === model.value)?.label || model.value,
)
const ready = computed(
  () => native.value && online.value && models.value.some((m) => m.name === model.value),
)
const toast = computed(() => notifications.value[0])
function openCustomization() {
  settings.value = false
  customize.value = true
}
async function finishOnboarding(
  value: Preferences,
  chosenModel: string,
  keepHistory: boolean,
  install: boolean,
) {
  d.savePreferences(value)
  remember.value = keepHistory
  model.value = chosenModel
  customize.value = false
  d.notify('Your space is ready', 'You can change these preferences in Settings.')
  if (!models.value.some((m) => m.name === chosenModel)) {
    openSettings('models')
    if (install) await d.download(chosenModel)
  }
  await nextTick()
  input.value?.focusInput()
}

async function send(value?: string) {
  if (value !== undefined) draft.value = value
  const text =
    draft.value.trim() ||
    (attachments.value.some((a) => a.kind === 'image')
      ? 'Describe the attached image.'
      : attachments.value.length
        ? 'Summarize the attached documents.'
        : '')
  if (!text || busy.value || readingAttachment.value) return
  const before = current.value?.messages.length || 0
  const task = d.send(text, [...attachments.value])
  if ((current.value?.messages.length || 0) > before) {
    draft.value = ''
    attachments.value = []
  }
  await task
  await nextTick()
  input.value?.focusInput()
}
async function attach(event: Event, kind: Attachment['kind']) {
  const target = event.target as HTMLInputElement
  const files = Array.from(target.files || [])
  target.value = ''
  if (busy.value || readingAttachment.value) return
  const selectedModel = model.value
  readingAttachment.value = true
  try {
    for (const file of files) {
      if (attachments.value.length >= 3) throw new Error('Attach up to three files per message.')
      if (kind === 'image' && attachments.value.some((a) => a.kind === 'image'))
        throw new Error('Attach one image per message.')
      const attachment = await readAttachment(file, kind)
      if (model.value !== selectedModel)
        throw new Error('The model changed. Choose your attachment again.')
      attachments.value.push(attachment)
    }
  } catch (e) {
    error.value = String(e)
  } finally {
    readingAttachment.value = false
  }
}
watch(model, () => {
  const kept = attachments.value.filter((a) =>
    a.kind === 'image' ? activeModel.value?.images : activeModel.value?.documents,
  )
  if (kept.length !== attachments.value.length)
    d.notify('Attachments removed', 'The selected model does not support them.', 'info')
  attachments.value = kept
})
const voicePill = ref<{ stop: (reason?: string) => void }>()
const voiceListening = ref(false)
let voiceTimer: ReturnType<typeof setTimeout> | undefined
let recordingChat = ''
function startVoice() {
  clearTimeout(voiceTimer)
  voiceListening.value = true
  recordingChat = currentId.value
}
async function receiveVoiceStream(stream: MediaStream) {
  try {
    await d.voice.begin(stream)
    if (voiceListening.value && d.voice.recording.value)
      voiceTimer = setTimeout(() => voicePill.value?.stop('release'), 60000)
  } catch (e) {
    voicePill.value?.stop('cancel')
    d.notify('Microphone unavailable', String(e), 'error')
  }
}
async function stopVoice(info: { reason: string }) {
  voiceListening.value = false
  clearTimeout(voiceTimer)
  const text = await d.voice.stop(info.reason)
  if (text && recordingChat === currentId.value && !busy.value) {
    draft.value = [draft.value.trim(), text].filter(Boolean).join('\n')
    if (d.voice.autoSend.value) await send()
  }
  if (d.voice.error.value) d.notify('Voice input', d.voice.error.value, 'error')
  if (info.reason === 'mic-denied')
    d.notify('Microphone unavailable', 'Allow microphone access in Windows and try again.', 'error')
}
watch(currentId, () => voicePill.value?.stop('cancel'))
watch([settings, libraryOpen, profileOpen], (values) => {
  if (values.some(Boolean)) voicePill.value?.stop('cancel')
})
onUnmounted(() => clearTimeout(voiceTimer))
function choosePrompt(prompt: string) {
  draft.value = prompt
  input.value?.focusInput()
}
function onEnter(event: KeyboardEvent) {
  if (!event.shiftKey && !event.isComposing) {
    event.preventDefault()
    void send()
  }
}
async function windowAction(action: 'hide' | 'minimize' | 'toggleMaximize') {
  if (native.value) {
    try {
      await getCurrentWindow()[action]()
    } catch (e) {
      error.value = String(e)
    }
  }
}
async function copy(id: string, text: string) {
  try {
    await navigator.clipboard.writeText(text)
    copied.value = id
    d.notify('Response copied')
    setTimeout(() => {
      copied.value = ''
    }, 1800)
  } catch {
    error.value = 'Clipboard is unavailable.'
  }
}
function keydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && (voiceListening.value || d.voice.transcribing.value)) {
    event.preventDefault()
    if (voiceListening.value) voicePill.value?.stop('escape')
    else void d.voice.cancel()
    return
  }
  if (d.mcp.review.value || d.hostApproval.value || d.desktopApproval.value || d.files.review.value)
    return
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    if (onboarded.value && !customize.value) {
      if (searchOpen.value) searchOpen.value = false
      else openSearch()
    }
    return
  }
  if (searchOpen.value) return
  if (viewedImage.value) return
  if (!onboarded.value || customize.value) return
  if (event.key === 'Escape') {
    if (profileOpen.value) return
    if (menu.value) {
      menu.value = null
      return
    }
    if (closing.value || deleteId.value || libraryOpen.value || profileOpen.value || editing.value)
      return
    if (settings.value) settings.value = false
    else void windowAction('hide')
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'n') {
    event.preventDefault()
    d.newChat()
    input.value?.focusInput()
  }
  if ((event.ctrlKey || event.metaKey) && event.key === ',') {
    event.preventDefault()
    if (settings.value) settings.value = false
    else openSettings()
  }
}
function trapFocus(event: KeyboardEvent) {
  const el = event.currentTarget as HTMLElement
  const nodes = Array.from(
    el.querySelectorAll<HTMLElement>('button:not(:disabled), input, select, textarea'),
  )
  if (event.shiftKey && document.activeElement === nodes[0]) {
    event.preventDefault()
    nodes.at(-1)?.focus()
  } else if (!event.shiftKey && document.activeElement === nodes.at(-1)) {
    event.preventDefault()
    nodes[0]?.focus()
  }
}
onMounted(() => {
  window.addEventListener('keydown', keydown)
  document.addEventListener('contextmenu', contextMenu)
  document.addEventListener('click', dismissMenu)
  if (d.native.value)
    void listen('close-requested', () => {
      closing.value = true
    }).then((fn) => {
      closeListener = fn
    })
  input.value?.focusInput()
})
onUnmounted(() => {
  window.removeEventListener('keydown', keydown)
  document.removeEventListener('contextmenu', contextMenu)
  document.removeEventListener('click', dismissMenu)
  closeListener?.()
})
watch(
  () => current.value?.messages.map((m) => m.content).join(''),
  async () => {
    if (!current.value?.messages.length) {
      await nextTick()
      if (scroller.value) scroller.value.scrollTop = 0
      return
    }
    const nearBottom =
      !scroller.value ||
      scroller.value.scrollHeight - scroller.value.scrollTop - scroller.value.clientHeight < 140
    await nextTick()
    if (nearBottom && scroller.value) scroller.value.scrollTop = scroller.value.scrollHeight
  },
)
watch(currentId, async () => {
  await nextTick()
  if (scroller.value)
    scroller.value.scrollTop = current.value?.messages.length ? scroller.value.scrollHeight : 0
})
</script>

<template>
  <div class="workspace" :class="{ 'sidebar-collapsed': !sidebar }">
    <header class="titlebar" data-tauri-drag-region>
      <div class="titlebar-left" data-tauri-drag-region>
        <nav class="topbar-navigation" aria-label="Workspace tools">
          <button
            class="icon-button"
            aria-label="Toggle sidebar"
            title="Toggle sidebar"
            @click="sidebar = !sidebar"
          >
            <PanelLeftClose :size="17" /></button
          ><button class="icon-button" aria-label="Library" title="Library" @click="openLibrary()">
            <BookOpen :size="17" /></button
          ><button
            class="icon-button"
            aria-label="Settings"
            title="Settings · Ctrl ,"
            @click="openSettings()"
          >
            <Settings2 :size="17" />
          </button>
          <button
            class="icon-button pin-button"
            :class="{ active: pinned }"
            :aria-pressed="pinned"
            title="Always on top"
            aria-label="Toggle always on top"
            @click="d.togglePin()"
          >
            <Pin :size="15" />
          </button>
        </nav>
        <button
          v-if="d.updates.info.value?.available"
          class="update-indicator"
          :title="`Version ${d.updates.info.value.version} available`"
          aria-label="App update available"
          @click="openSettings('about')"
        >
          Update available
        </button>
        <span class="titlebar-divider" /><span
          class="titlebar-conversation"
          data-tauri-drag-region
          >{{ current?.title || 'New conversation' }}</span
        >
      </div>
      <button
        class="global-search-launch"
        aria-label="Global search"
        title="Global search · Ctrl K"
        :disabled="!onboarded || customize"
        @click="openSearch"
      >
        <Search :size="14" /><span>Search anything…</span><kbd>Ctrl K</kbd>
      </button>
      <div class="titlebar-right" data-tauri-drag-region>
        <button
          class="capture-badge"
          :class="{ active: protection.active }"
          :title="protection.active ? 'Capture shield on' : 'Capture shield settings'"
          @click="openSettings('window')"
        >
          <ShieldCheck v-if="protection.active" :size="13" /><Shield v-else :size="13" /><span>{{
            protection.active ? 'Capture shield on' : native ? 'Shield inactive' : 'Browser preview'
          }}</span>
        </button>
        <div class="window-controls">
          <button aria-label="Minimize" @click="windowAction('minimize')">
            <Minus :size="14" /></button
          ><button aria-label="Maximize or restore" @click="windowAction('toggleMaximize')">
            <Maximize2 :size="12" /></button
          ><button
            class="window-close"
            aria-label="Close Defrag AI"
            title="Close Defrag AI"
            @click="closing = true"
          >
            <X :size="16" />
          </button>
        </div>
      </div>
    </header>
    <aside v-show="sidebar" class="sidebar">
      <button class="new-chat" :disabled="busy" @click="d.newChat()">
        <Plus :size="17" /> New conversation <kbd>Ctrl N</kbd>
      </button>
      <div class="history-heading">
        YOUR SPACE <span>{{ conversations.filter((c) => c.messages.length).length }}</span>
      </div>
      <div class="history">
        <div
          v-for="conversation in conversations.filter((c) => c.messages.length)"
          :key="conversation.id"
          class="history-row"
          :class="{ selected: conversation.id === currentId }"
        >
          <button :disabled="busy" @click="d.selectChat(conversation.id)">
            <MessageSquare :size="15" /><span>{{ conversation.title }}</span>
          </button>
          <button
            class="delete-chat icon-button"
            :disabled="busy"
            aria-label="Delete conversation"
            @click="deleteId = conversation.id"
          >
            <Trash2 :size="13" />
          </button>
        </div>
        <div v-if="!conversations.some((c) => c.messages.length)" class="empty-history">
          <span>A clean slate.</span>
          <p>Your conversations will find<br />a home here.</p>
        </div>
      </div>
      <div class="sidebar-bottom">
        <button
          class="sidebar-footer profile-button"
          aria-label="Open profile"
          @click="profileOpen = true"
        >
          <div class="avatar">{{ (preferences.userName || 'D').charAt(0).toUpperCase() }}</div>
          <span
            >{{ preferences.userName || 'Your personal workspace'
            }}<small>Profile, usage &amp; impact</small></span
          >
        </button>
      </div>
    </aside>

    <main class="main">
      <div v-if="!native" class="preview-banner">
        Design preview · Local AI and capture protection are available in the Windows desktop app.
      </div>
      <div v-else-if="!protection.active" class="warning-banner">
        <Shield :size="14" />Capture protection is off. This window may appear in recordings.<button
          @click="d.setProtection(true)"
        >
          Enable shield
        </button>
      </div>

      <div ref="scroller" class="conversation-scroll">
        <div v-if="current?.branches?.length" class="version-viewer">
          <span>Conversation version</span
          ><button
            class="icon-button"
            aria-label="Previous version"
            :disabled="busy || !(current.activeBranch || 0)"
            @click="d.switchVersion((current.activeBranch || 0) - 1)"
          >
            <ChevronLeft :size="15" /></button
          ><strong>{{ (current.activeBranch || 0) + 1 }} / {{ current.branches.length }}</strong
          ><button
            class="icon-button"
            aria-label="Next version"
            :disabled="busy || (current.activeBranch || 0) >= current.branches.length - 1"
            @click="d.switchVersion((current.activeBranch || 0) + 1)"
          >
            <ChevronRight :size="15" /></button
          ><small>{{ current.branches[current.activeBranch || 0]?.label }}</small>
        </div>
        <Transition appear :css="false" @enter="motion.welcome" @enter-cancelled="motion.cancel">
          <section
            v-if="!current?.messages.length"
            class="welcome welcome-clean"
            aria-label="Suggested prompts"
          >
            <div class="welcome-heading">
              <span>Explore a starting point</span
              ><button type="button" class="secondary-button" @click="refreshSuggestions">
                New ideas
              </button>
            </div>
            <div class="prompt-grid">
              <button
                v-for="prompt in prompts"
                :key="prompt.title"
                @click="choosePrompt(prompt.prompt)"
              >
                <small>{{ prompt.category }}</small><strong>{{ prompt.title }}</strong
                ><span>{{ prompt.prompt }}</span>
              </button>
            </div>
          </section>
        </Transition>

        <TransitionGroup
          appear
          v-if="current?.messages.length"
          tag="section"
          class="messages"
          :css="false"
          @enter="motion.message"
          @enter-cancelled="motion.cancel"
          aria-label="Conversation"
          aria-live="polite"
          aria-relevant="additions text"
        >
          <article
            v-for="message in current.messages"
            :key="message.id"
            :data-message-id="message.id"
            class="message"
            :class="message.role"
          >
            <div v-if="message.role === 'assistant'" class="assistant-avatar">
              <Sparkles :size="17" />
            </div>
            <div class="message-body">
              <div v-if="message.role === 'assistant'" class="message-author">
                {{ preferences.assistantName || 'Defrag AI' }}
              </div>
              <div v-if="editing === message.id" class="message-edit">
                <label class="sr-only" :for="'edit-' + message.id">Edit your message</label>
                <div class="user-bubble">
                  <textarea
                    :id="'edit-' + message.id"
                    v-model="editDraft"
                    rows="4"
                    maxlength="100000"
                    @keydown.esc.stop="editing = ''"
                  />
                </div>
                <div>
                  <button class="secondary-button" @click="editing = ''">Cancel</button
                  ><button
                    class="primary-button"
                    :disabled="busy || !editDraft.trim()"
                    @click="submitEdit"
                  >
                    Save &amp; regenerate
                  </button>
                </div>
                <small>The current conversation is kept as a previous version.</small>
              </div>
              <div v-else-if="message.role === 'user'" class="user-text user-bubble">
                {{ message.content }}
                <div v-if="message.attachments?.length" class="message-attachments">
                  <div v-for="attachment in message.attachments" :key="attachment.id">
                    <button
                      v-if="attachment.kind === 'image' && attachment.dataUrl"
                      type="button"
                      class="image-thumbnail"
                      :aria-label="`View image ${attachment.name}`"
                      @click="openImage(attachment)"
                    >
                      <img :src="attachment.dataUrl" :alt="attachment.name" /></button
                    ><span>{{ attachment.name }}</span>
                  </div>
                </div>
              </div>
              <template v-else>
                <AgentActivity
                  v-if="message.steps?.length"
                  :steps="message.steps"
                  :limited="message.agentLimited"
                />
                <GenerationStatus
                  v-if="message.state === 'streaming' || message.thoughtSeconds != null"
                  :working="message.state === 'streaming' && !message.content"
                  :variant="message.loader"
                  :label="thinkingLabel"
                  :state="message.state"
                  :elapsed="message.thoughtSeconds"
                  :seed="message.id"
                  @settle="(seconds: number) => (message.thoughtSeconds ??= seconds)"
                />
                <AppAnnotations
                  v-if="message.annotations?.length"
                  :annotations="message.annotations"
                />
                <MarkdownMessage
                  v-if="message.content"
                  :content="message.content"
                  :streaming="message.state === 'streaming'"
                />
                <SourceCards v-if="message.sources?.length" :sources="message.sources" />
                <AppAnnotations
                  v-if="
                    !message.content &&
                    !message.annotations?.length &&
                    message.state !== 'streaming'
                  "
                  :annotations="[
                    {
                      origin: 'app',
                      kind: 'notice',
                      tool: 'response',
                      content:
                        message.state === 'error'
                          ? 'Response interrupted.'
                          : message.state === 'stopped'
                            ? 'Response stopped.'
                            : 'No reply text was returned.',
                    },
                  ]"
                />
              </template>
              <div
                v-if="message.role === 'user' && editing !== message.id"
                class="message-tools user-message-tools"
              >
                <button
                  class="icon-button"
                  aria-label="Copy message"
                  @click="copy(message.id, message.content)"
                >
                  <Check v-if="copied === message.id" :size="13" /><Copy
                    v-else
                    :size="13"
                  /></button
                ><button
                  class="icon-button"
                  aria-label="Edit message"
                  :disabled="busy"
                  @click="startEdit(message)"
                >
                  <Pencil :size="13" />
                </button>
              </div>
              <div
                v-if="message.role === 'assistant' && message.state !== 'streaming'"
                class="message-tools"
              >
                <button
                  v-if="message.content"
                  class="icon-button"
                  aria-label="Copy response"
                  @click="copy(message.id, message.content)"
                >
                  <Check v-if="copied === message.id" :size="13" /><Copy
                    v-else
                    :size="13"
                  /></button
                ><button
                  class="icon-button"
                  aria-label="Regenerate response"
                  :disabled="busy"
                  @click="d.regenerate(message.id)"
                >
                  <RotateCcw :size="13" /></button
                ><button
                  v-if="
                    message.truncated &&
                    current.messages.at(-1)?.id === message.id &&
                    !activeModel?.images
                  "
                  class="secondary-button"
                  aria-label="Continue response"
                  :disabled="busy"
                  @click="d.continueResponse(message.id)"
                >
                  Continue</button
                ><span v-if="message.state === 'stopped'">Stopped</span
                ><span v-if="message.state === 'error'">Interrupted · see error below</span>
              </div>
            </div>
          </article>
        </TransitionGroup>
      </div>

      <div class="composer-area">
        <div v-if="error" role="alert" class="error-message">
          <span>{{ error }}</span><button
            class="icon-button"
            aria-label="Dismiss error"
            @click="error = ''"
          >
            <X :size="14" />
          </button>
        </div>
        <div v-if="native && !ready && !busy" class="setup-nudge">
          <Cpu :size="14" /><span>{{
            online
              ? 'One local model, and you’re ready to think.'
              : 'Your assistant starts with a local AI engine.'
          }}</span
          ><button @click="openSettings('models')">
            {{ online ? 'Choose a model' : 'Set up' }}<ArrowUpRight :size="12" />
          </button>
        </div>
        <input
          ref="documentInput"
          type="file"
          class="sr-only"
          :accept="DOCUMENT_ACCEPT"
          aria-label="Document file"
          @change="attach($event, 'document')"
        />
        <input
          ref="imageInput"
          type="file"
          class="sr-only"
          :accept="IMAGE_ACCEPT"
          aria-label="Image file"
          @change="attach($event, 'image')"
        />
        <PromptBar
          ref="input"
          v-model="draft"
          :models="promptModels"
          :selected-model="model"
          :sources="promptSources"
          :efforts="[]"
          source-actions
          :busy="busy"
          :sending-disabled="
            readingAttachment || d.voice.recording.value || d.voice.transcribing.value
          "
          :has-attachments="!!attachments.length"
          input-label="Message Defrag AI"
          placeholder="What’s on your mind?"
          background="#242424"
          menu-background="#303030"
          color="#e5e5e5"
          spark-color="#ddd"
          :width="760"
          :radius="15"
          @send="send"
          @stop="d.stop()"
          @model-change="
            (key: string) => {
              if (!busy) model = key
            }
          "
          @source-select="selectPromptSource"
        >
          <template #attachments>
            <div v-if="attachments.length" class="attachment-list">
              <div v-for="attachment in attachments" :key="attachment.id" class="attachment-chip">
                <ImageIcon v-if="attachment.kind === 'image'" :size="14" /><Paperclip
                  v-else
                  :size="14"
                /><button
                  v-if="attachment.kind === 'image'"
                  type="button"
                  :aria-label="`View image ${attachment.name}`"
                  @click="openImage(attachment)"
                >
                  {{ attachment.name }}</button
                ><span v-else>{{ attachment.name }}</span
                ><button
                  type="button"
                  :aria-label="`Remove ${attachment.name}`"
                  @click="attachments = attachments.filter((a) => a.id !== attachment.id)"
                >
                  <X :size="13" />
                </button>
              </div>
            </div>
          </template>
          <template #voice>
            <button
              v-if="!d.voice.status.value.ready"
              type="button"
              class="prompt-bar__tool"
              aria-label="Set up voice input"
              title="Set up voice input"
              @click="openSettings('voice')"
            >
              <Mic :size="16" />
            </button>
            <button
              v-else-if="d.voice.transcribing.value"
              type="button"
              class="secondary-button"
              aria-label="Cancel transcription"
              @click="d.voice.cancel()"
            >
              Transcribing… ×
            </button>
            <VoicePill
              v-else
              ref="voicePill"
              reactive="mic"
              :size="28"
              background="#242424"
              :disabled="busy || readingAttachment || d.voice.working.value"
              aria-label="Record voice message"
              @start="startVoice"
              @stream="receiveVoiceStream"
              @stop="stopVoice"
            />
          </template>
          <template #tools>
            <div class="search-toggles">
              <button
                type="button"
                role="switch"
                :aria-checked="librarySearch"
                aria-label="Library search"
                :class="{ enabled: librarySearch }"
                :disabled="busy"
                @click="librarySearch = !librarySearch"
              >
                <BookOpen :size="12" /> Library</button
              ><button
                type="button"
                role="switch"
                :aria-checked="webSearch"
                aria-label="Web search"
                :class="{ enabled: webSearch }"
                :disabled="busy"
                @click="webSearch = !webSearch"
              >
                <Globe :size="12" /> Web
              </button>
            </div>
          </template>
        </PromptBar>
        <p v-if="webSearch" class="web-disclosure">
          <Globe :size="11" /> Web search is on. Your next question’s text goes to the search
          provider; generation stays local.
        </p>
        <footer class="composer-footer">
          <span
            ><span class="dot" :class="{ online: ready }" />{{
              memorySaving
                ? 'Saving memories on your device'
                : busy
                  ? 'Generating on your device'
                  : ready
                    ? webSearch
                      ? 'Generation stays local'
                      : 'Your thoughts stay local'
                    : 'Your space. Your pace.'
            }}<span v-if="speed" class="speed">{{ speed }}</span></span
          ><span class="shortcut"
            ><EyeOff :size="12" /> Show / hide <kbd>Ctrl</kbd><kbd>Shift</kbd><kbd>Space</kbd></span
          >
        </footer>
        <div class="accuracy-note">AI can make mistakes. Take a moment to check what matters.</div>
      </div>
    </main>

    <Transition
      :css="false"
      @enter="motion.openSettings"
      @leave="motion.closeSettings"
      @enter-cancelled="motion.cancel"
      @leave-cancelled="motion.cancel"
    >
      <div v-if="settings" class="modal-backdrop" @click.self="settings = false">
        <SettingsPanel
          :state="d"
          :initial-category="settingsPage"
          :focus-id="settingsFocus"
          @close="settings = false"
          @customize="openCustomization"
        />
      </div>
    </Transition>
    <HostRunDialog
      v-if="d.hostApproval.value"
      :run="d.hostApproval.value"
      :working="d.approvingHost.value"
      @decision="d.decideHostRun"
    />
    <FileReviewDialog
      v-if="d.files.review.value"
      :review="d.files.review.value"
      :working="d.files.working.value"
      @decision="d.files.decide"
    />
    <PermissionDrawer
      v-if="d.desktopApproval.value"
      title="Create Desktop text file?"
      :description="
        'Create a new file at ' +
        d.desktopApproval.value.path +
        '. Existing files are never overwritten. The app will read the new file back to verify its contents.'
      "
      :working="d.creatingDesktopFile.value"
      @cancel="d.decideDesktopFile(false)"
    >
      <pre class="desktop-file-preview">{{
        d.desktopApproval.value.content || '(Empty text file)'
      }}</pre>
      <template #actions
        ><div class="confirm-actions">
          <button
            class="secondary-button"
            :disabled="d.creatingDesktopFile.value"
            @click="d.decideDesktopFile(false)"
          >
            Deny</button
          ><button
            class="primary-button"
            :disabled="d.creatingDesktopFile.value"
            @click="d.decideDesktopFile(true)"
          >
            Create file
          </button>
        </div></template
      >
    </PermissionDrawer>
    <GlobalSearch
      v-if="searchOpen"
      :state="d"
      @close="searchOpen = false"
      @navigate="navigateSearch"
    />
    <ConfirmDialog
      v-if="d.updates.confirm.value"
      title="Update and restart?"
      :description="`Download version ${d.updates.info.value?.version}, verify the installer, and restart Defrag AI? Local models, Library, settings and saved conversations stay in place.`"
      confirm-label="Update and restart"
      @cancel="d.updates.confirm.value = false"
      @confirm="d.updates.install()"
    />
    <McpReview v-if="d.mcp.review.value" :review="d.mcp.review.value" @decide="d.mcp.decide" />
    <ProfileModal v-if="profileOpen" :state="d" @close="profileOpen = false" />
    <LibraryModal
      v-if="libraryOpen"
      :state="d"
      :initial-document-id="libraryDocument"
      @close="libraryOpen = false"
    />
    <ConfirmDialog
      v-if="deleteId"
      title="Delete conversation?"
      description="This removes the conversation and all of its saved versions from this device. It cannot be undone."
      confirm-label="Delete conversation"
      danger
      @cancel="deleteId = ''"
      @confirm="confirmDelete"
    />
    <ConfirmDialog
      v-if="closing"
      title="Close Defrag AI?"
      :description="
        (busy || d.rag.working.value ? 'Work is still running. Quitting stops it. ' : '') +
        (remember
          ? 'Saved conversations will be here next time.'
          : 'Conversation history is off. Quitting discards chats kept only in memory.')
      "
      confirm-label="Quit app"
      alternate-label="Close to tray"
      :working="quitting"
      @cancel="closing = false"
      @alternate="tray"
      @confirm="quit"
    />
    <div
      v-if="menu"
      class="chat-context-menu"
      role="menu"
      :style="{ left: menu.x + 'px', top: menu.y + 'px' }"
      @keydown.esc.stop="menu = null"
    >
      <button v-if="menu.selection" role="menuitem" @click="copyMenu('selection')">
        <Copy :size="14" /> Copy selection</button
      ><button v-if="menu.code" role="menuitem" @click="copyMenu('code')">
        <Code2 :size="14" /> Copy code</button
      ><button role="menuitem" @click="copyMenu('message')">
        <Copy :size="14" />
        {{ menu.message.role === 'user' ? 'Copy message' : 'Copy response' }}</button
      ><button
        v-if="menu.message.role === 'user'"
        role="menuitem"
        :disabled="busy"
        @click="startEdit(menu.message)"
      >
        <Pencil :size="14" /> Edit &amp; regenerate</button
      ><button v-else role="menuitem" :disabled="busy" @click="regenerateMenu">
        <RotateCcw :size="14" /> Regenerate response</button
      ><span>Edits and regenerations keep previous versions.</span>
    </div>
    <Onboarding
      v-if="!onboarded || customize"
      :preferences="preferences"
      :available-models="library"
      :selected-model="model"
      :remember="remember"
      :installed="models.map((m) => m.name)"
      :can-download="native && online"
      :downloading="!!downloading"
      @complete="finishOnboarding"
    />
    <ImageViewer
      v-if="viewedImage"
      :src="viewedImage.src"
      :name="viewedImage.name"
      @close="viewedImage = null"
    />
    <SwipeToast
      v-if="toast"
      :key="toast.id"
      :open="true"
      :title="toast.title"
      :description="toast.description"
      :duration="toast.kind === 'error' ? 10000 : 4500"
      :fuse-color="toast.kind === 'error' ? '#f0a4a4' : '#c6c6c6'"
      background="#272727"
      close-button
      @close="d.dismissNotification(toast.id)"
    >
      <template #icon
        ><X v-if="toast.kind === 'error'" :size="18" /><Check v-else :size="18"
      /></template>
    </SwipeToast>
  </div>
</template>
