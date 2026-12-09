<script setup lang="ts">
import {
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronDown,
  Code2,
  Copy,
  Cpu,
  Download,
  EyeOff,
  Feather,
  Fingerprint,
  HardDrive,
  LockKeyhole,
  Maximize2,
  MessageSquare,
  Minus,
  PanelLeftClose,
  Pin,
  Plus,
  RefreshCw,
  Settings2,
  Shield,
  ShieldCheck,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  X,
  Zap,
} from '@lucide/vue'
import { getCurrentWindow } from '@tauri-apps/api/window'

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
} = d
const draft = ref('')
const settings = ref(false)
const sidebar = ref(true)
const copied = ref('')
const scroller = ref<HTMLElement>()
const input = ref<HTMLTextAreaElement>()
const prompts = [
  {
    icon: Feather,
    title: 'Find the right words',
    description: 'A first draft, a fresh perspective.',
    prompt:
      'Help me write a thoughtful, concise email. Ask me who it is for and what I want to say.',
  },
  {
    icon: Code2,
    title: 'Untangle a problem',
    description: 'Think through code, one step at a time.',
    prompt: 'Help me debug some code. Ask me for the code and the behavior I am seeing.',
  },
  {
    icon: Sparkles,
    title: 'Make room for an idea',
    description: 'Turn a small thought into a starting point.',
    prompt:
      'Be my brainstorming partner. Ask me what idea I want to explore, then help me find three directions.',
  },
  {
    icon: Zap,
    title: 'Make sense of anything',
    description: 'Less noise. A little more clarity.',
    prompt:
      'Help me understand a complex topic. Ask me what I am curious about and explain it simply.',
  },
]
const library = [
  {
    name: 'qwen3:1.7b',
    label: 'Qwen 3 · 1.7B',
    size: '1.28 GB',
    description: 'Hugging Face · Q4_K_M · Everyday assistant',
    tag: 'RECOMMENDED',
  },
  {
    name: 'qwen3:0.6b',
    label: 'Qwen 3 · 0.6B',
    size: '484 MB',
    description: 'Hugging Face · Q4_K_M · Easy on memory',
    tag: 'LIGHTWEIGHT',
  },
  {
    name: 'qwen3:4b',
    label: 'Qwen 3 · 4B',
    size: '2.5 GB',
    description: 'More capable, uses more memory',
    tag: '',
  },
]
const modelLabel = computed(() => model.value.replace(':', ' · '))
const ready = computed(
  () => native.value && online.value && models.value.some((m) => m.name === model.value),
)

async function send() {
  const text = draft.value
  if (!text.trim() || busy.value) return
  if (ready.value) draft.value = ''
  await d.send(text)
  await nextTick()
  input.value?.focus()
}
function choosePrompt(prompt: string) {
  draft.value = prompt
  input.value?.focus()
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
    setTimeout(() => {
      copied.value = ''
    }, 1800)
  } catch {
    error.value = 'Clipboard is unavailable.'
  }
}
function keydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    if (settings.value) settings.value = false
    else void windowAction('hide')
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'n') {
    event.preventDefault()
    d.newChat()
    input.value?.focus()
  }
  if ((event.ctrlKey || event.metaKey) && event.key === ',') {
    event.preventDefault()
    settings.value = !settings.value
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
  input.value?.focus()
})
onUnmounted(() => window.removeEventListener('keydown', keydown))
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
    <aside v-show="sidebar" class="sidebar">
      <div class="brand" data-tauri-drag-region>
        <div class="brand-mark" aria-hidden="true"><span /><span /><span /><span /></div>
        <span>defrag<span class="brand-ai">ai</span></span
        ><span class="version">BETA</span>
      </div>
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
            @click="d.deleteChat(conversation.id)"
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
        <button class="engine-card" @click="settings = true">
          <div class="engine-icon"><Cpu :size="18" /></div>
          <div>
            <strong>Local intelligence</strong
            ><span
              ><i class="dot" :class="{ online }" />{{
                online
                  ? `${models.length} model${models.length === 1 ? '' : 's'} on your device`
                  : 'Set up your local engine'
              }}</span
            >
          </div>
          <ChevronDown :size="14" />
        </button>
        <button class="settings-button" @click="settings = true">
          <Settings2 :size="16" /> Settings <kbd>Ctrl ,</kbd>
        </button>
        <div class="sidebar-footer">
          <div class="avatar">D</div>
          <span>Your personal workspace<small>Room to think, just for you.</small></span>
        </div>
      </div>
    </aside>

    <main class="main">
      <header class="titlebar" data-tauri-drag-region>
        <button class="icon-button" aria-label="Toggle sidebar" @click="sidebar = !sidebar">
          <PanelLeftClose :size="18" />
        </button>
        <span class="titlebar-divider" />
        <button class="model-picker" @click="settings = true">
          {{ modelLabel }}<ChevronDown :size="13" />
        </button>
        <span class="local-label">LOCAL</span>
        <div class="titlebar-spacer" data-tauri-drag-region />
        <button
          class="capture-badge"
          :class="{ active: protection.active }"
          @click="settings = true"
        >
          <ShieldCheck v-if="protection.active" :size="13" /><Shield v-else :size="13" />{{
            protection.active ? 'Capture shield on' : native ? 'Shield inactive' : 'Browser preview'
          }}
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
        <div class="window-controls">
          <button aria-label="Minimize" @click="windowAction('minimize')">
            <Minus :size="14" /></button
          ><button aria-label="Maximize or restore" @click="windowAction('toggleMaximize')">
            <Maximize2 :size="12" /></button
          ><button
            class="window-close"
            aria-label="Hide to tray"
            title="Hide to tray · Ctrl+Shift+Space to bring back"
            @click="windowAction('hide')"
          >
            <X :size="16" />
          </button>
        </div>
      </header>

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
        <Transition appear :css="false" @enter="motion.welcome" @enter-cancelled="motion.cancel">
          <section v-if="!current?.messages.length" class="welcome">
            <div class="welcome-topline"><span />A LITTLE SPACE TO THINK<span /></div>
            <div class="welcome-symbol" aria-hidden="true">
              <div class="orbit orbit-one" />
              <div class="orbit orbit-two" />
              <div class="orb"><Sparkles :size="34" :stroke-width="1.2" /></div>
              <span class="star star-one">✦</span><span class="star star-two">✧</span>
            </div>
            <h1>Clear your mind.<br /><em>Find your next thought.</em></h1>
            <p class="welcome-description">
              A quiet place for big ideas, small questions,<br />and everything you’re figuring out.
            </p>
            <div class="prompt-grid">
              <button
                v-for="prompt in prompts"
                :key="prompt.title"
                @click="choosePrompt(prompt.prompt)"
              >
                <component :is="prompt.icon" :size="19" :stroke-width="1.5" /><strong>{{
                  prompt.title
                }}</strong
                ><span>{{ prompt.description }}</span
                ><ArrowUpRight class="prompt-arrow" :size="15" />
              </button>
            </div>
            <div class="private-note">
              <LockKeyhole :size="12" /> On your device. In your own space.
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
            class="message"
            :class="message.role"
          >
            <div v-if="message.role === 'assistant'" class="assistant-avatar">
              <Sparkles :size="17" />
            </div>
            <div class="message-body">
              <div v-if="message.role === 'assistant'" class="message-author">
                Defrag <span>LOCAL</span>
              </div>
              <div v-if="message.role === 'user'" class="user-text">{{ message.content }}</div>
              <MarkdownMessage v-else-if="message.content" :content="message.content" />
              <div v-else-if="message.state === 'streaming'" class="thinking">
                <span /><span /><span /><small>Making a little sense of it…</small>
              </div>
              <div v-else class="message-empty">
                {{
                  message.state === 'error' ? 'Couldn’t finish this response.' : 'Response stopped.'
                }}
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
          ><button @click="settings = true">
            {{ online ? 'Choose a model' : 'Set up' }}<ArrowUpRight :size="12" />
          </button>
        </div>
        <form class="composer" @submit.prevent="send">
          <label class="sr-only" for="prompt">Message Defrag AI</label
          ><textarea
            id="prompt"
            ref="input"
            v-model="draft"
            maxlength="100000"
            rows="2"
            placeholder="What’s on your mind?"
            @keydown.enter="onEnter"
          />
          <div class="composer-bottom">
            <span class="composer-label"><Fingerprint :size="14" /> Your thoughts stay local</span>
            <div class="composer-actions">
              <span>{{ busy ? 'Thinking locally' : 'Shift + Enter for a new line' }}</span><button
                v-if="busy"
                type="button"
                class="send-button stop-button"
                aria-label="Stop response"
                @click="d.stop()"
              >
                <Square :size="14" fill="currentColor" /></button
              ><button
                v-else
                type="submit"
                class="send-button"
                :disabled="!draft.trim()"
                aria-label="Send message"
              >
                <ArrowUp :size="19" />
              </button>
            </div>
          </div>
        </form>
        <footer class="composer-footer">
          <span
            ><span class="dot" :class="{ online: ready }" />{{
              busy
                ? 'Generating on your device'
                : ready
                  ? 'Ready when you are'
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
        <section
          class="settings-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-title"
          @keydown.tab="trapFocus"
        >
          <header class="modal-header">
            <div>
              <span class="eyebrow">MAKE YOURSELF AT HOME</span>
              <h2 id="settings-title">Your workspace</h2>
            </div>
            <button
              class="icon-button"
              aria-label="Close settings"
              autofocus
              @click="settings = false"
            >
              <X :size="19" />
            </button>
          </header>
          <div class="settings-content">
            <div v-if="error" class="error-message" role="alert">{{ error }}</div>
            <div class="section-label"><Cpu :size="15" />LOCAL INTELLIGENCE</div>
            <div class="runtime-status">
              <div>
                <strong>llama.cpp · CPU runtime</strong>
                <p>
                  {{
                    online
                      ? 'Ready. Models load automatically when you send a message.'
                      : 'Run Hugging Face GGUF models on this computer.'
                  }}
                </p>
              </div>
              <span class="status-pill" :class="{ connected: online }"
                ><i class="dot" :class="{ online }" />{{ online ? 'Ready' : 'Not set up' }}</span
              >
            </div>
            <div v-if="!online" class="engine-setup">
              <p>Install the runtime and your first Hugging Face model:</p>
              <code>pnpm ai:setup</code>
              <p>No Python, CUDA, account, or token required.</p>
              <div class="flex gap-2">
                <button
                  class="secondary-button"
                  :disabled="!native || connecting"
                  @click="d.startEngine()"
                >
                  <Terminal :size="14" />{{ connecting ? 'Checking…' : 'Check runtime' }}</button
                ><button
                  class="secondary-button"
                  :disabled="!native || connecting"
                  @click="d.refresh()"
                >
                  <RefreshCw :size="14" />Refresh
                </button>
              </div>
            </div>
            <div v-if="models.length" class="installed-models">
              <label for="active-model">Active model</label
              ><select id="active-model" v-model="model" :disabled="busy">
                <option v-for="installed in models" :key="installed.name" :value="installed.name">
                  {{ installed.name }}
                </option>
              </select>
            </div>
            <div class="model-library">
              <div v-for="item in library" :key="item.name" class="model-row">
                <div class="model-icon"><HardDrive :size="17" /></div>
                <div class="model-info">
                  <strong
                    >{{ item.label
                    }}<span v-if="item.tag" class="model-tag">{{ item.tag }}</span></strong
                  ><span>{{ item.description }} · ~{{ item.size }}</span>
                </div>
                <button
                  v-if="models.some((m) => m.name === item.name)"
                  class="model-select"
                  :class="{ chosen: model === item.name }"
                  :disabled="busy"
                  @click="model = item.name"
                >
                  <Check :size="14" />{{ model === item.name ? 'Active' : 'Use' }}</button
                ><button
                  v-else
                  class="download-button"
                  :disabled="!native || !online || !!downloading"
                  :aria-label="`Download ${item.label}`"
                  @click="d.download(item.name)"
                >
                  <Download :size="15" />
                </button>
              </div>
            </div>
            <div v-if="downloading" class="download-progress">
              <div>
                <span>{{ downloading }} · {{ downloadStatus }}</span
                ><button @click="d.cancelDownload()">Cancel</button>
              </div>
              <progress :value="downloadPercent" max="100" /><small
                >{{ downloadPercent }}% · Downloads resume if interrupted.</small
              >
            </div>
            <p class="setting-caption">
              Downloaded directly from Hugging Face and verified with SHA-256. Models need internet
              once; chat runs offline using llama.cpp. No hosted inference.
            </p>
            <p v-if="modelDir" class="setting-caption model-path">Model files: {{ modelDir }}</p>

            <div class="section-label section-gap"><ShieldCheck :size="15" />PRIVACY & WINDOW</div>
            <div class="setting-row">
              <div>
                <strong>Capture shield</strong>
                <p>
                  {{
                    protection.active
                      ? 'Windows reports capture exclusion active (0x11).'
                      : 'Protect this window from supported screen captures.'
                  }}
                </p>
              </div>
              <button
                role="switch"
                :aria-checked="protection.active"
                aria-label="Capture shield"
                class="toggle"
                :class="{ on: protection.active }"
                :disabled="!native || !protection.supported"
                @click="d.setProtection(!protection.active)"
              >
                <span />
              </button>
            </div>
            <p class="privacy-explanation">
              Uses Windows display affinity. Some recording tools and privileged monitoring can
              still capture it. The app remains visible in Task Manager. Test with your own
              screen-sharing tool before relying on it.
            </p>
            <div class="setting-row">
              <div>
                <strong>Always on top</strong>
                <p>Keep your thinking space within reach.</p>
              </div>
              <button
                role="switch"
                :aria-checked="pinned"
                aria-label="Always on top"
                class="toggle"
                :class="{ on: pinned }"
                :disabled="!native"
                @click="d.togglePin()"
              >
                <span />
              </button>
            </div>
            <div class="setting-row">
              <div>
                <strong>Remember conversations</strong>
                <p>
                  {{
                    remember
                      ? 'Saved unencrypted in this Windows user’s app data.'
                      : 'Off by default. Chats stay in memory until you quit.'
                  }}
                </p>
              </div>
              <button
                role="switch"
                :aria-checked="remember"
                aria-label="Remember conversations"
                class="toggle"
                :class="{ on: remember }"
                @click="remember = !remember"
              >
                <span />
              </button>
            </div>
            <div class="setting-row">
              <div>
                <strong>Clear all conversations</strong>
                <p>Remove this session’s chats and saved history.</p>
              </div>
              <button class="clear-button" :disabled="busy" @click="d.clearHistory()">
                <Trash2 :size="14" />Clear
              </button>
            </div>
            <div class="shortcut-guide">
              <EyeOff :size="17" />
              <div>
                <strong>Your space, one shortcut away.</strong>
                <p>
                  <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>Space</kbd> shows or hides the window.
                  Escape hides it too. Quit from the system tray.
                </p>
                <p v-if="protection.shortcutError" class="shortcut-error">
                  Shortcut unavailable: {{ protection.shortcutError }}. Use the tray menu.
                </p>
              </div>
            </div>
          </div>
          <footer class="modal-footer">
            <span>Defrag AI · v0.1.1</span><span>A little less noise.</span>
          </footer>
        </section>
      </div>
    </Transition>
  </div>
</template>
