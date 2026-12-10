<script setup lang="ts">
import {
  Search,
  X,
  ArrowLeft,
  ArrowUpRight,
  MessageSquare,
  BookOpen,
  Cpu,
  Brain,
  Settings2,
  Command,
  ChevronRight,
} from '@lucide/vue'
import { invoke, isTauri } from '@tauri-apps/api/core'
import type { useDefrag } from '~/composables/useDefrag'
import { modelLibrary } from '~/utils/models'
import { searchLocal, matchScore, type SearchResult, type SearchKind } from '~/utils/search'
const props = defineProps<{ state: ReturnType<typeof useDefrag> }>()
const emit = defineEmits<{ close: []; navigate: [result: SearchResult] }>()
const query = ref(''),
  category = ref('all'),
  active = ref(0),
  loading = ref(false),
  error = ref('')
const documents = ref<SearchResult[]>([])
const selected = ref<SearchResult | null>(null)
const field = ref<HTMLInputElement>(),
  panel = ref<HTMLElement>()
const icons = {
  chat: MessageSquare,
  document: BookOpen,
  model: Cpu,
  memory: Brain,
  setting: Settings2,
  action: Command,
}
const categories = [
  { key: 'all', label: 'All' },
  { key: 'chat', label: 'Chats' },
  { key: 'document', label: 'Documents' },
  { key: 'model', label: 'Models' },
  { key: 'memory', label: 'Memories' },
  { key: 'setting', label: 'Settings & keys' },
]
const local = computed(() =>
  searchLocal(query.value, {
    conversations: props.state.conversations.value,
    memories: props.state.memories.value,
    models: props.state.native.value ? props.state.library.value : modelLibrary,
    installed: new Set(props.state.models.value.map((m) => m.name)),
  }),
)
const results = computed(() => {
  const all = [...local.value, ...documents.value].sort((a, b) => (b.score || 0) - (a.score || 0))
  const list =
    category.value === 'all'
      ? all
      : all.filter(
          (item) =>
            item.kind === category.value ||
            (category.value === 'setting' && item.kind === 'action'),
        )
  if (!query.value.trim())
    return list
      .filter((item) => item.kind === 'action' || item.kind === 'setting' || item.kind === 'chat')
      .slice(0, 12)
  return list.slice(0, 60)
})
let timer: ReturnType<typeof setTimeout> | undefined,
  request = 0,
  previous: HTMLElement | null = null
watch(query, (value) => {
  clearTimeout(timer)
  const id = ++request
  documents.value = []
  error.value = ''
  selected.value = null
  active.value = 0
  loading.value = false
  if (Array.from(value.trim()).length < 2 || !isTauri()) return
  loading.value = true
  timer = setTimeout(async () => {
    try {
      const rows = await invoke<
        { documentId: string; title: string; page: number; excerpt: string; status: string }[]
      >('rag_keyword_search', { query: value.trim() })
      if (id !== request) return
      documents.value = rows.map((row) => ({
        id: `document:${row.documentId}`,
        kind: 'document',
        title: row.title,
        description: row.excerpt,
        documentId: row.documentId,
        page: row.page,
        status: row.status,
        score: matchScore(value, row.title, row.excerpt) || 45,
      }))
    } catch (e) {
      if (id === request) error.value = String(e)
    } finally {
      if (id === request) loading.value = false
    }
  }, 160)
})
watch(category, () => {
  active.value = 0
  selected.value = null
})
watch(results, (items) => {
  active.value = Math.min(active.value, Math.max(0, items.length - 1))
})
watch(active, () =>
  nextTick(() =>
    panel.value?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' }),
  ),
)
function activate(item: SearchResult) {
  if (item.kind === 'chat' && props.state.busy.value) return
  if (item.kind === 'document') {
    selected.value = item
    nextTick(() =>
      panel.value?.querySelector<HTMLButtonElement>('[aria-label="Back to results"]')?.focus(),
    )
  } else emit('navigate', item)
}
function keyboard(event: KeyboardEvent) {
  if (event.target !== field.value) return
  if (event.isComposing) return
  if (selected.value) return
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    active.value =
      (active.value + (event.key === 'ArrowDown' ? 1 : -1) + results.value.length) %
      Math.max(1, results.value.length)
  } else if (event.key === 'Enter') {
    event.preventDefault()
    const item = results.value[active.value]
    if (item) activate(item)
  }
}
function trap(event: KeyboardEvent) {
  const items = Array.from(
    panel.value?.querySelectorAll<HTMLElement>('button:not(:disabled),input') || [],
  )
  if (event.shiftKey && document.activeElement === items[0]) {
    event.preventDefault()
    items.at(-1)?.focus()
  } else if (!event.shiftKey && document.activeElement === items.at(-1)) {
    event.preventDefault()
    items[0]?.focus()
  }
}
onMounted(() => {
  previous = document.activeElement as HTMLElement
  field.value?.focus()
})
onUnmounted(() => {
  clearTimeout(timer)
  request++
  if (previous?.isConnected) previous.focus()
})
function back() {
  selected.value = null
  nextTick(() => field.value?.focus())
}
</script>
<template>
  <div
    class="search-backdrop"
    @click.self="emit('close')"
    @keydown.esc.stop.prevent="emit('close')"
  >
    <section
      ref="panel"
      class="global-search"
      role="dialog"
      aria-modal="true"
      aria-labelledby="search-title"
      @keydown.tab="trap"
      @keydown="keyboard"
    >
      <h2 id="search-title" class="sr-only">Global search</h2>
      <div class="global-search-field">
        <Search :size="19" :stroke-width="1.5" /><input
          ref="field"
          v-model="query"
          type="search"
          maxlength="200"
          placeholder="Search anything in your workspace…"
          aria-label="Search your workspace"
          aria-describedby="search-help"
          aria-controls="global-search-results"
          aria-autocomplete="list"
          autocomplete="off"
          spellcheck="false"
          :aria-activedescendant="
            !selected && results[active] ? `search-result-${active}` : undefined
          "
        /><button class="icon-button" aria-label="Close search" @click="emit('close')">
          <X :size="17" />
        </button>
      </div>
      <template v-if="selected"
        ><div class="search-document-preview">
          <button class="search-back" aria-label="Back to results" @click="back">
            <ArrowLeft :size="14" /> Results
          </button>
          <div class="search-preview-title">
            <BookOpen :size="19" />
            <h3>{{ selected.title }}</h3>
          </div>
          <span class="search-preview-meta"
            >{{ selected.page ? `Page ${selected.page} · ` : ''
            }}{{ selected.status === 'ready' ? 'Indexed document' : selected.status }} · Local
            Library</span
          >
          <p>{{ selected.description }}</p>
          <button class="secondary-button" @click="emit('navigate', selected)">
            Open in Library <ArrowUpRight :size="13" />
          </button></div
      ></template>
      <template v-else
        ><div class="search-categories" aria-label="Search categories">
          <button
            v-for="item in categories"
            :key="item.key"
            :aria-pressed="category === item.key"
            @click="category = item.key"
          >
            {{ item.label }}
          </button>
        </div>
        <div
          id="global-search-results"
          class="search-result-list"
          role="listbox"
          aria-label="Search results"
        >
          <div v-if="!query.trim()" class="search-section-label">Quick access</div>
          <button
            v-for="(item, index) in results"
            :id="`search-result-${index}`"
            :key="item.id"
            class="search-result"
            role="option"
            :aria-selected="index === active"
            :data-active="index === active"
            :disabled="item.kind === 'chat' && state.busy.value"
            :title="
              item.kind === 'chat' && state.busy.value
                ? 'Stop the current reply before switching conversations'
                : item.title
            "
            @pointerenter="active = index"
            @click="activate(item)"
          >
            <component :is="icons[item.kind]" :size="17" :stroke-width="1.5" /><span
              ><strong>{{ item.title }}</strong
              ><small>{{ item.description }}</small></span
            ><span class="search-result-type">{{
              item.kind === 'chat'
                ? 'Chat'
                : item.kind === 'document'
                  ? 'Document'
                  : item.kind === 'model'
                    ? 'Model'
                    : item.kind === 'memory'
                      ? 'Memory'
                      : item.kind === 'setting'
                        ? 'Settings'
                        : 'Action'
            }}</span
            ><ChevronRight :size="13" />
          </button>
          <div v-if="!results.length" class="search-empty">
            <Search :size="24" :stroke-width="1" /><strong>{{
              loading ? 'Searching your Library…' : 'No matches found'
            }}</strong
            ><span>Try another word, model name, or setting.</span>
          </div>
        </div></template
      >
      <p v-if="error" class="search-error" role="status">
        Document search is unavailable: {{ error }}
      </p>
      <footer class="global-search-footer">
        <span id="search-help">{{
          loading
            ? 'Searching indexed documents…'
            : 'Chats, documents, models, memories, settings and shortcuts · Local search'
        }}</span><span
          ><kbd>↑</kbd><kbd>↓</kbd> navigate <kbd>Enter</kbd> open <kbd>Esc</kbd> close</span
        >
      </footer>
    </section>
  </div>
</template>
