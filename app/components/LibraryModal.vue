<script setup lang="ts">
import { X, Upload, FileText, Trash2, RefreshCw, Database } from '@lucide/vue'
import type { useDefrag } from '~/composables/useDefrag'
import { DOCUMENT_ACCEPT } from '~/utils/attachments'
import type { LibraryDocument } from '~/utils/library'
const props = defineProps<{ state: ReturnType<typeof useDefrag>; initialDocumentId?: string }>()
const emit = defineEmits<{ close: [] }>()
const r = props.state.rag
const { status, working, activity, progress, error } = r
const fileInput = ref<HTMLInputElement>()
const pendingDelete = ref<LibraryDocument | null>(null)
const viewing = ref('')
const panel = ref<HTMLElement>()
const filter = ref('')
watch(
  () => status.value?.documents,
  (docs) => {
    const doc = docs?.find((d) => d.id === props.initialDocumentId)
    if (doc) filter.value = doc.name
  },
  { immediate: true },
)
function confirmDelete() {
  if (pendingDelete.value) void r.remove(pendingDelete.value.id)
  pendingDelete.value = null
}
const documents = computed(
  () =>
    status.value?.documents.filter((d) =>
      d.name.toLowerCase().includes(filter.value.toLowerCase()),
    ) || [],
)
async function upload(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files || [])
  input.value = ''
  await r.importFiles(files)
}
function trap(event: KeyboardEvent) {
  const items = Array.from(
    panel.value?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled)') || [],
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
  void r.refresh()
  panel.value?.querySelector<HTMLButtonElement>('button')?.focus()
})
</script>
<template>
  <div
    class="library-backdrop"
    @click.self="emit('close')"
    @keydown.esc.stop="!pendingDelete && !viewing && emit('close')"
  >
    <section
      ref="panel"
      class="library-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="library-title"
      @keydown.tab="trap"
    >
      <header class="modal-header">
        <h2 id="library-title">Library</h2>
        <button class="icon-button" aria-label="Close Library" @click="emit('close')">
          <X :size="18" />
        </button>
      </header>
      <div class="library-content">
        <div class="library-intro">
          <div>
            <h3>A bookshelf for your assistant.</h3>
            <p>
              Documents are <strong>copied into Defrag AI’s local storage</strong>. Your originals
              stay where they are. Text and embeddings are indexed on this device.
            </p>
          </div>
          <Database :size="28" :stroke-width="1.3" />
        </div>
        <div class="library-toolbar">
          <input
            v-model="filter"
            type="search"
            placeholder="Find a document"
            aria-label="Find a document"
          /><input
            ref="fileInput"
            class="sr-only"
            type="file"
            multiple
            :accept="DOCUMENT_ACCEPT"
            aria-label="Library documents"
            @change="upload"
          /><button
            class="primary-button"
            :disabled="working || !state.native.value"
            @click="fileInput?.click()"
          >
            <Upload :size="14" /> Add documents
          </button>
        </div>
        <p class="setting-caption">
          PDF, DOCX, XLSX, PPTX, TXT, Markdown, CSV, JSON · up to 20 MB each. Scanned PDFs need OCR.
          The first import downloads a verified 37 MB embedding model; searches then work offline.
          BGE small is optimized for English.
        </p>
        <p class="setting-caption">
          Workbook preview/search: up to 50 sheets, 1,000 rows and 100 columns per sheet.
          Presentation preview/search: up to 200 slides. Formula results use saved values; slide
          layout and animations are not reproduced.
        </p>
        <div v-if="working" class="library-progress" role="status">
          <span>{{ activity }}</span><progress :value="progress" max="100" />
        </div>
        <p v-if="error" class="error-message" role="alert">{{ error }}</p>
        <div v-if="!documents.length" class="library-empty">
          <FileText :size="30" :stroke-width="1" /><strong>{{
            filter ? 'No matching documents' : 'Your Library starts here'
          }}</strong>
          <p>Add a document, then enable Library search beside the composer.</p>
        </div>
        <div
          v-for="doc in documents"
          :key="doc.id"
          class="library-document"
          :class="{ 'search-highlight': doc.id === initialDocumentId }"
          :data-document-id="doc.id"
        >
          <FileText :size="20" />
          <div>
            <button
              type="button"
              class="document-name-button"
              :aria-label="`View ${doc.name}`"
              @click="viewing = doc.id"
            >
              {{ doc.name }}</button><small
              >{{ (doc.size / 1024).toFixed(0) }} KB · {{ doc.chunks }} passages ·
              {{ doc.status }}</small
            >
            <p v-if="doc.error" class="document-error">{{ doc.error }}</p>
          </div>
          <button
            class="icon-button"
            :disabled="working"
            :aria-label="`Reindex ${doc.name}`"
            title="Reindex document"
            @click="r.reindex(doc.id)"
          >
            <RefreshCw :size="15" /></button
          ><button
            class="icon-button"
            :disabled="working"
            :aria-label="`Delete ${doc.name}`"
            title="Delete copied document"
            @click="pendingDelete = doc"
          >
            <Trash2 :size="15" />
          </button>
        </div>
        <footer class="library-summary">
          {{ status?.documents.length || 0 }} documents · {{ status?.chunks || 0 }} passages ·
          {{ status?.ready ? 'Embedding model ready' : 'Embedding setup on first import' }}
        </footer>
      </div>
    </section>
    <ConfirmDialog
      v-if="pendingDelete"
      title="Delete Library document?"
      :description="`Remove the copied file, text, and search vectors for ${pendingDelete.name}? Your original file stays in place. Existing response references keep their saved excerpts.`"
      confirm-label="Delete document"
      danger
      @cancel="pendingDelete = null"
      @confirm="confirmDelete"
    />
    <DocumentViewer v-if="viewing" :id="viewing" @close="viewing = ''" />
  </div>
</template>
