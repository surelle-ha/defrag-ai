<script setup lang="ts">
import { invoke } from '@tauri-apps/api/core'
import {
  Check,
  Download,
  X,
  Cpu,
  Trash2,
  Gauge,
  Database,
  Globe,
  Workflow,
  SlidersHorizontal,
  Brain,
  Info,
  Shield,
  MessageSquare,
  LayoutDashboard,
} from '@lucide/vue'
import type { useDefrag } from '~/composables/useDefrag'
import { MEMORY_PROFILES, memoryBudget } from '~/utils/memory'
import { version as appVersion } from '../../package.json'
const props = defineProps<{
  state: ReturnType<typeof useDefrag>
  initialCategory?: string
  focusId?: string
}>()
const emit = defineEmits<{ close: []; customize: [] }>()
const d = props.state
const {
  native,
  online,
  models,
  model,
  library,
  device,
  busy,
  downloading,
  downloadStatus,
  downloadPercent,
  error,
  preferences,
  protection,
  pinned,
  remember,
  memories,
  memoryDocument,
  memoryEnabled,
  conversationOptions,
  activeModel,
  memoryActivity,
} = d
const currentMemoryBudget = computed(() =>
  memoryBudget(conversationOptions.value.memoryProfile, activeModel.value?.contextSize || 8192),
)
const category = ref(props.initialCategory || 'models')
const clearConfirmation = ref(false)
const deleteModelId = ref('')
async function confirmDeleteModel() {
  const id = deleteModelId.value
  deleteModelId.value = ''
  await d.deleteModel(id)
}
function confirmClearHistory() {
  d.clearHistory()
  clearConfirmation.value = false
}
const capability = ref('all')
const memoryPreview = ref(false)
const panel = ref<HTMLElement>()
const items = [
  {
    label: 'Workspace',
    icon: LayoutDashboard,
    children: [
      { value: 'models', label: 'Models & device', icon: Cpu },
      { value: 'performance', label: 'Performance', icon: Gauge },
      { value: 'rag', label: 'RAG Engine', icon: Database },
      { value: 'web', label: 'Web search', icon: Globe },
      { value: 'agent', label: 'Tools & agent', icon: Workflow },
      { value: 'mcp', label: 'MCP connections', icon: Workflow },
      { value: 'voice', label: 'Voice input', icon: MessageSquare },
      { value: 'preferences', label: 'Preferences', icon: SlidersHorizontal },
      { value: 'memories', label: 'Memories', icon: Brain },
      { value: 'about', label: 'About', icon: Info },
    ],
  },
  {
    label: 'Privacy',
    icon: Shield,
    children: [
      { value: 'window', label: 'Window & capture', icon: Shield },
      { value: 'history', label: 'Conversations', icon: MessageSquare },
    ],
  },
]
const title = computed(
  () =>
    items.flatMap((i) => i.children).find((i) => i.value === category.value)?.label || 'Settings',
)
const filtered = computed(() =>
  library.value.filter((m) =>
    capability.value === 'images'
      ? m.images
      : capability.value === 'documents'
        ? m.documents
        : true,
  ),
)
const gb = (bytes: number) => `${(bytes / 1e9).toFixed(1)} GB`
function trap(event: KeyboardEvent) {
  const nodes = Array.from(
    panel.value?.querySelectorAll<HTMLElement>(
      'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)',
    ) || [],
  )
  if (event.shiftKey && document.activeElement === nodes[0]) {
    event.preventDefault()
    nodes.at(-1)?.focus()
  } else if (!event.shiftKey && document.activeElement === nodes.at(-1)) {
    event.preventDefault()
    nodes[0]?.focus()
  }
}
onMounted(() =>
  nextTick(() => panel.value?.querySelector<HTMLElement>('[aria-label="Close settings"]')?.focus()),
)
onMounted(async () => {
  if (!props.focusId) return
  await nextTick()
  const target = Array.from(
    panel.value?.querySelectorAll<HTMLElement>('[data-search-id]') || [],
  ).find((el) => el.dataset.searchId === props.focusId)
  if (target) {
    target.scrollIntoView({ block: 'center' })
    target.classList.add('search-highlight')
    target.querySelector<HTMLElement>('button:not(:disabled),textarea')?.focus()
    setTimeout(() => target.classList.remove('search-highlight'), 2400)
  }
})
</script>

<template>
  <section
    ref="panel"
    class="settings-modal settings-categories"
    role="dialog"
    aria-modal="true"
    aria-labelledby="settings-title"
    @keydown.tab="trap"
  >
    <header class="modal-header">
      <h2 id="settings-title">Settings</h2>
      <button class="icon-button" aria-label="Close settings" @click="emit('close')">
        <X :size="18" />
      </button>
    </header>
    <div class="settings-layout">
      <aside class="settings-nav">
        <BranchedMenu
          aria-label="Settings sections"
          :items="items"
          :default-open="[0, 1]"
          :default-active="category"
          :width="190"
          :row-height="34"
          :font-size="12"
          :indent="26"
          :trunk="8"
          @select="(value: string) => (category = value)"
        />
      </aside>
      <div class="settings-content" :key="category">
        <h3 class="settings-category-title">{{ title }}</h3>
        <div v-if="error" class="error-message" role="alert">
          {{ error
          }}<button aria-label="Dismiss error" @click="error = ''"><X :size="14" /></button>
        </div>
        <McpSettings v-if="category === 'mcp'" :state="d.mcp" :native="native" />
        <VoiceSettings v-else-if="category === 'voice'" :state="d.voice" :native="native" />
        <template v-else-if="category === 'models'">
          <div v-if="device" class="device-summary">
            <Cpu :size="17" />
            <div>
              <strong>{{ device.class }} device · {{ gb(device.totalRam) }} RAM</strong
              ><span>{{ device.cpu }} · {{ device.cores }} threads</span
              ><span
                >{{ gb(device.availableRam) }} available RAM · {{ gb(device.freeDisk) }} free
                storage</span
              >
            </div>
          </div>
          <p class="setting-caption">
            Only models that fit this device’s CPU, total RAM, and available storage are shown. Free
            memory is checked again before loading.
          </p>
          <div v-if="!native" class="setting-caption">
            Open the desktop app to detect your device and select compatible models.
          </div>
          <div v-else-if="!online" class="engine-setup">
            <p>The local engine needs to be installed.</p>
            <button class="secondary-button" @click="d.startEngine()">Check setup</button>
          </div>
          <div v-if="models.length" class="installed-models">
            <label for="active-model">Active model</label
            ><select id="active-model" v-model="model" :disabled="busy">
              <option v-for="m in models" :key="m.name" :value="m.name">
                {{ library.find((item) => item.id === m.name)?.label || m.name }}
              </option>
            </select>
          </div>
          <div v-if="device" class="storage-remaining" role="status">
            <span
              ><strong>{{ gb(device.freeDisk) }} remaining storage</strong
              ><span>{{ device.storageVolume }} · {{ gb(device.totalDisk) }} total</span></span
            >
            <meter
              v-if="device.totalDisk"
              :value="device.totalDisk - device.freeDisk"
              :max="device.totalDisk"
              aria-label="Model drive storage used"
            />
          </div>
          <div class="capability-filters" role="group" aria-label="Model capabilities">
            <button
              v-for="filter in [
                { id: 'all', label: 'All compatible' },
                { id: 'documents', label: 'Documents' },
                { id: 'images', label: 'Images' },
              ]"
              :key="filter.id"
              :aria-pressed="capability === filter.id"
              @click="capability = filter.id"
            >
              {{ filter.label }}
            </button>
          </div>
          <div class="model-library">
            <div
              v-for="item in filtered"
              :key="item.id"
              class="model-row"
              :data-search-id="item.id"
            >
              <div class="model-info">
                <strong
                  >{{ item.label
                  }}<span v-if="item.tag" class="model-tag">{{ item.tag }}</span></strong
                ><span>{{ item.description }}</span
                ><span class="model-capabilities"
                  ><b v-if="item.documents">Documents</b><b v-if="item.images">Images</b
                  ><span>{{ item.sizeLabel }} · {{ item.minRamGb }} GB RAM minimum</span></span
                >
              </div>
              <button
                v-if="models.some((m) => m.name === item.id)"
                class="model-select"
                :class="{ chosen: model === item.id }"
                :disabled="busy || !!d.deletingModel.value"
                :aria-label="`Use ${item.label}`"
                @click="model = item.id"
              >
                <Check :size="14" />{{ model === item.id ? 'Active' : 'Use' }}</button
              ><button
                v-else
                class="download-button"
                :disabled="!native || !online || !!downloading"
                :aria-label="`Download ${item.label}`"
                @click="d.download(item.id)"
              >
                <Download :size="15" />
              </button>
              <button
                v-if="models.some((m) => m.name === item.id)"
                class="icon-button model-delete"
                :aria-label="`Delete ${item.label}`"
                :disabled="busy || !!downloading || !!d.deletingModel.value"
                @click="deleteModelId = item.id"
              >
                <Trash2 :size="15" />
              </button>
            </div>
          </div>
          <p v-if="!filtered.length" class="setting-caption">
            No models match this capability and this device’s requirements.
          </p>
          <div v-if="downloading" class="download-progress">
            <div>
              <span>{{ downloading }} · {{ downloadStatus }}</span
              ><button @click="d.cancelDownload()">Cancel</button>
            </div>
            <progress :value="downloadPercent" max="100" /><small
              >{{ downloadPercent }}% · Interrupted downloads can resume.</small
            >
          </div>
          <p class="setting-caption">
            Model files are verified before use. Downloads need internet; conversations run on your
            device.
          </p>
        </template>
        <PerformanceSettings v-else-if="category === 'performance'" :state="d" />
        <RagSettings v-else-if="category === 'rag'" :state="d" />
        <WebSettings v-else-if="category === 'web'" />
        <AgentSettings v-else-if="category === 'agent'" :state="d" />
        <template v-else-if="category === 'preferences'">
          <label class="field-label"
            >Assistant name<input
              :value="preferences.assistantName || 'Defrag AI'"
              maxlength="60"
              @change="
                d.savePreferences({
                  ...preferences,
                  assistantName: ($event.target as HTMLInputElement).value.trim() || 'Defrag AI',
                })
              " /></label
          ><label class="field-label"
            >Your name<input
              :value="preferences.userName || ''"
              maxlength="60"
              placeholder="Optional"
              @change="
                d.savePreferences({
                  ...preferences,
                  userName: ($event.target as HTMLInputElement).value.trim(),
                })
              "
          /></label>
          <div class="setting-row">
            <div>
              <strong>Make this space yours</strong>
              <p>{{ preferences.useCase }} · {{ preferences.responseStyle }} answers</p>
            </div>
            <button class="secondary-button" :disabled="busy" @click="emit('customize')">
              Customize
            </button>
          </div>
          <p class="setting-caption">
            Choose your main use, answer style, starter model, and conversation history preference.
          </p>
        </template>
        <template v-else-if="category === 'memories'">
          <div class="setting-row">
            <div>
              <strong>AI memory · Remember details across chats</strong>
              <p>Keep personal context across conversations.</p>
            </div>
            <button
              role="switch"
              aria-label="Use saved memories"
              :aria-checked="memoryEnabled"
              class="toggle"
              :class="{ on: memoryEnabled }"
              @click="memoryEnabled = !memoryEnabled"
            >
              <span />
            </button>
          </div>
          <p class="setting-caption">
            Useful details can be saved automatically, or you can edit the notebook below. Memories
            are stored locally, separately from chat history. Turning this off stops saving from
            chat and excludes memories from replies; the notebook remains editable.
          </p>
          <div class="setting-row">
            <div>
              <strong>Auto-save memories</strong>
              <p>Save useful details and ongoing context without a remember command.</p>
            </div>
            <button
              role="switch"
              aria-label="Auto-save memories"
              :aria-checked="conversationOptions.autoSaveMemories"
              :disabled="!memoryEnabled"
              class="toggle"
              :class="{ on: conversationOptions.autoSaveMemories }"
              @click="conversationOptions.autoSaveMemories = !conversationOptions.autoSaveMemories"
            >
              <span />
            </button>
          </div>
          <p class="setting-caption">
            On by default. The local AI selects useful details from your messages, including
            interests, projects, goals, and preferences. It does not copy whole chats, documents, or
            assistant replies into memory. Review, edit, or remove any saved detail below.
          </p>
          <p v-if="memoryActivity" class="setting-caption" role="status">{{ memoryActivity }}</p>
          <div class="memory-profile">
            <label for="memory-profile">Memory profile</label
            ><select
              id="memory-profile"
              v-model="conversationOptions.memoryProfile"
              :disabled="!memoryEnabled"
            >
              <option v-for="(profile, key) in MEMORY_PROFILES" :key="key" :value="key">
                {{ profile.label }} · up to {{ profile.tokens }} estimated tokens
              </option>
            </select>
            <p class="setting-caption">
              Larger profiles bring more saved details into each chat and leave less room for
              conversation. Current model budget: up to {{ currentMemoryBudget }} estimated tokens.
              The notebook is read from the top, within this budget.
            </p>
          </div>
          <div class="memory-notebook" data-search-id="notebook">
            <div class="profile-section-heading">
              <h4>Memory.md</h4>
              <button class="secondary-button" @click="memoryPreview = !memoryPreview">
                {{ memoryPreview ? 'Edit Markdown' : 'Preview' }}
              </button>
            </div>
            <MarkdownMessage
              v-if="memoryPreview"
              :content="memoryDocument || '_No saved memories yet._'"
            />
            <textarea
              v-else
              aria-label="Memory notebook"
              :value="memoryDocument"
              maxlength="32000"
              spellcheck="false"
              placeholder="# Memory&#10;&#10;Details you want your assistant to remember…"
              @input="d.saveMemoryDocument(($event.target as HTMLTextAreaElement).value)"
            />
            <p class="setting-caption">
              One Markdown document, saved automatically on this device. New facts are merged into
              it; recognized name, location, and work changes replace the older fact.
              {{ memoryDocument.length.toLocaleString() }} / 32,000 characters.
            </p>
          </div>
          <p v-if="d.memoryPath.value" class="setting-caption storage-path">
            {{ d.memoryPath.value }}
          </p>
          <button class="clear-button" :disabled="!memoryDocument" @click="d.clearMemories()">
            <Trash2 :size="14" />Clear notebook
          </button>
        </template>
        <template v-else-if="category === 'window'">
          <div class="setting-row">
            <div>
              <strong>Capture shield</strong>
              <p>
                {{
                  protection.active
                    ? 'Capture protection is active.'
                    : 'Exclude this window from supported captures.'
                }}
              </p>
            </div>
            <button
              role="switch"
              aria-label="Capture shield"
              :aria-checked="protection.active"
              class="toggle"
              :class="{ on: protection.active }"
              :disabled="!native || !protection.supported"
              @click="d.setProtection(!protection.active)"
            >
              <span />
            </button>
          </div>
          <p class="setting-caption">
            Some recording and remote-desktop tools can still capture it. Test with the tools you
            use.
          </p>
          <div class="setting-row">
            <div>
              <strong>Always on top</strong>
              <p>Keep your assistant within reach.</p>
            </div>
            <button
              role="switch"
              aria-label="Always on top"
              :aria-checked="pinned"
              class="toggle"
              :class="{ on: pinned }"
              :disabled="!native"
              @click="d.togglePin()"
            >
              <span />
            </button>
          </div>
          <p class="setting-caption">
            Ctrl + Shift + Space shows or hides the window. Escape hides it too. Quit from the
            system tray.
          </p>
          <p v-if="protection.shortcutError" class="setting-caption">
            Shortcut unavailable: {{ protection.shortcutError }}
          </p>
        </template>
        <template v-else-if="category === 'history'">
          <div class="setting-row">
            <div>
              <strong>Automatic conversation titles</strong>
              <p>
                Generate a local topic title after the first answer and refresh it every two further
                user turns.
              </p>
            </div>
            <button
              class="toggle"
              role="switch"
              aria-label="Automatic conversation titles"
              :aria-checked="d.autoTitles.value"
              :class="{ on: d.autoTitles.value }"
              @click="d.autoTitles.value = !d.autoTitles.value"
            >
              <span />
            </button>
          </div>
          <div class="setting-row">
            <div>
              <strong>Auto-compact long conversations</strong>
              <p>Summarize earlier turns locally as context fills up.</p>
            </div>
            <button
              role="switch"
              aria-label="Auto-compact long conversations"
              :aria-checked="conversationOptions.autoCompact"
              class="toggle"
              :class="{ on: conversationOptions.autoCompact }"
              @click="conversationOptions.autoCompact = !conversationOptions.autoCompact"
            >
              <span />
            </button>
          </div>
          <p class="setting-caption">
            Keeps recent turns and compact continuity notes in context. Full messages remain
            visible. Summaries may omit details. When off, a full conversation asks you to enable
            compaction or start a new chat.
          </p>
          <div class="setting-row">
            <div>
              <strong>Remember conversations</strong>
              <p>
                {{
                  remember
                    ? 'Saved unencrypted for this Windows user.'
                    : 'Chats stay in memory until you quit.'
                }}
              </p>
            </div>
            <button
              role="switch"
              aria-label="Remember conversations"
              :aria-checked="remember"
              class="toggle"
              :class="{ on: remember }"
              @click="remember = !remember"
            >
              <span />
            </button>
          </div>
          <p class="setting-caption">
            Document text is included when history is saved. Image data stays in this session; saved
            chats retain image filenames. Saved memories have their own controls.
          </p>
          <div class="setting-row">
            <div>
              <strong>Clear all conversations</strong>
              <p>Remove session chats and saved history.</p>
            </div>
            <button class="clear-button" :disabled="busy" @click="clearConfirmation = true">
              <Trash2 :size="14" />Clear
            </button>
          </div>
        </template>
        <template v-else-if="category === 'about'">
          <div class="about-brand">
            <div class="about-portrait"><BrandIcon /></div>
            <strong>Defrag AI</strong><span>Version {{ appVersion }}</span>
            <p>A local space for conversations, documents, and images.</p>
          </div>
          <UpdateSettings
            :state="d.updates"
            :native="native"
            :busy="
              busy || d.voice.recording.value || d.voice.transcribing.value || d.mcp.working.value
            "
          />
          <div class="about-credits">
            <h4>Made with Vue Bits</h4>
            <p>
              Thanks to Vue Bits for TextType, SpotlightCard, PromptBar, LatticeLoader, ThoughtLine,
              SwipeToast, Stepper, BranchedMenu, StatusMark, and VoicePill. Adapted for this local
              workspace.
            </p>
            <button
              class="secondary-button"
              :disabled="!native"
              @click="invoke('open_reference', { url: 'https://vue-bits.dev/' })"
            >
              Visit Vue Bits ↗
            </button>
          </div>
          <h4>Host device</h4>
          <dl v-if="device" class="device-details">
            <dt>Device</dt>
            <dd>{{ device.hostName }}</dd>
            <dt>Operating system</dt>
            <dd>{{ device.os }} {{ device.osVersion }}</dd>
            <dt>Architecture</dt>
            <dd>{{ device.architecture }}</dd>
            <dt>Processor</dt>
            <dd>{{ device.cpu }}</dd>
            <dt>Logical threads</dt>
            <dd>{{ device.cores }}</dd>
            <dt>Device class</dt>
            <dd>{{ device.class }}</dd>
            <dt>Installed memory</dt>
            <dd>{{ gb(device.totalRam) }}</dd>
            <dt>Available memory</dt>
            <dd>{{ gb(device.availableRam) }}</dd>
            <dt>Model storage</dt>
            <dd>
              {{ device.storageVolume }} · {{ gb(device.freeDisk) }} free of
              {{ gb(device.totalDisk) }}
            </dd>
            <dt>Local processing</dt>
            <dd>{{ device.supported ? 'Supported · CPU' : 'Unsupported on this device' }}</dd>
          </dl>
          <p v-else class="setting-caption">Host details are available in the desktop app.</p>
          <button class="secondary-button" :disabled="!native || busy" @click="d.refresh()">
            Refresh host details
          </button>
        </template>
      </div>
    </div>
    <footer class="modal-footer">
      <span>Defrag AI · Local workspace</span><span>Your preferences, your pace.</span>
    </footer>
    <ConfirmDialog
      v-if="deleteModelId"
      title="Delete downloaded model?"
      description="This removes this model’s downloaded weights and stops it if loaded. Your conversations and Library stay saved. You can download the model again."
      confirm-label="Delete model"
      danger
      @cancel="deleteModelId = ''"
      @confirm="confirmDeleteModel"
    />
    <ConfirmDialog
      v-if="clearConfirmation"
      title="Clear all conversations?"
      description="This removes every conversation and all saved versions from this device. It cannot be undone."
      confirm-label="Clear conversations"
      danger
      @cancel="clearConfirmation = false"
      @confirm="confirmClearHistory"
    />
  </section>
</template>
