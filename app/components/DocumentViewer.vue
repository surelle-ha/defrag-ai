<script setup lang="ts">
import { invoke } from '@tauri-apps/api/core'
import { X, ChevronLeft, ChevronRight } from '@lucide/vue'
import { readWorkbook, readPresentation, type SheetView, type SlideView } from '~/utils/office'
import { renderMarkdown } from '~/utils/markdown'
const props = defineProps<{ id: string }>(),
  emit = defineEmits<{ close: [] }>()
const name = ref('Document'),
  kind = ref(''),
  loading = ref(true),
  error = ref(''),
  text = ref(''),
  sheets = ref<SheetView[]>([]),
  slides = ref<SlideView[]>([]),
  index = ref(0),
  pages = ref(0),
  canvas = ref<HTMLCanvasElement>(),
  frame = ref<HTMLIFrameElement>(),
  panel = ref<HTMLElement>()
let pdf: import('pdfjs-dist').PDFDocumentProxy | undefined,
  loadingTask: import('pdfjs-dist').PDFDocumentLoadingTask | undefined,
  renderTask: import('pdfjs-dist').RenderTask | undefined,
  disposed = false
const count = computed(() =>
  kind.value === 'pdf'
    ? pages.value
    : kind.value === 'xlsx'
      ? sheets.value.length
      : slides.value.length,
)
async function drawPdf() {
  if (!pdf || !canvas.value) return
  await renderTask?.cancel()
  const page = await pdf.getPage(index.value + 1)
  if (disposed) return
  const base = page.getViewport({ scale: 1 })
  const scale = Math.min(2, 840 / base.width, Math.sqrt(8_000_000 / (base.width * base.height)))
  const viewport = page.getViewport({ scale })
  canvas.value.width = viewport.width
  canvas.value.height = viewport.height
  renderTask = page.render({
    canvas: canvas.value,
    canvasContext: canvas.value.getContext('2d')!,
    viewport,
  })
  await renderTask.promise.catch((e) => {
    if (e.name !== 'RenderingCancelledException') throw e
  })
}
watch(index, () => {
  if (kind.value === 'pdf') void drawPdf().catch((e) => (error.value = String(e)))
})
function openLink(event: MouseEvent) {
  const link = (event.target as HTMLElement).closest('a')
  if (!link) return
  event.preventDefault()
  const url = link.getAttribute('href')
  if (url?.startsWith('https://'))
    void invoke('open_reference', { url }).catch((e) => (error.value = String(e)))
}
function trap(e: KeyboardEvent) {
  const nodes = [
    ...(panel.value?.querySelectorAll<HTMLElement>(
      'button:not(:disabled),select,iframe,[tabindex="0"]',
    ) || []),
  ]
  if (e.shiftKey && document.activeElement === nodes[0]) {
    e.preventDefault()
    nodes.at(-1)?.focus()
  } else if (!e.shiftKey && document.activeElement === nodes.at(-1)) {
    e.preventDefault()
    nodes[0]?.focus()
  }
}
onMounted(async () => {
  panel.value?.querySelector<HTMLButtonElement>('button')?.focus()
  try {
    const data = await invoke<{ name: string; data: string }>('rag_document', { id: props.id })
    if (disposed) return
    name.value = data.name
    kind.value = data.name.split('.').at(-1)?.toLowerCase() || 'txt'
    const binary = atob(data.data),
      bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0)),
      buffer = bytes.buffer
    if (kind.value === 'pdf') {
      const pdfjs = await import('pdfjs-dist')
      const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default
      loadingTask = pdfjs.getDocument({ data: bytes, useSystemFonts: true })
      pdf = await loadingTask.promise
      pages.value = pdf.numPages
      loading.value = false
      await nextTick()
      await drawPdf()
    } else if (kind.value === 'xlsx') sheets.value = await readWorkbook(buffer)
    else if (kind.value === 'pptx') slides.value = await readPresentation(buffer)
    else if (kind.value === 'docx') {
      loading.value = false
      await nextTick()
      const iframe = frame.value
      if (!iframe) throw Error('Document frame unavailable.')
      const loaded = new Promise<void>((resolve) => (iframe.onload = () => resolve()))
      iframe.srcdoc =
        '<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; img-src data: blob:; style-src &apos;unsafe-inline&apos; blob:; font-src data: blob:"></head><body></body></html>'
      await loaded
      if (disposed) return
      const doc = iframe.contentDocument!
      const { renderAsync } = await import('docx-preview')
      await renderAsync(buffer, doc.body, doc.head, {
        inWrapper: true,
        ignoreWidth: false,
        breakPages: true,
        useBase64URL: true,
      })
      doc.querySelectorAll('a').forEach((a) => a.removeAttribute('href'))
      doc.body.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).closest('a')) e.preventDefault()
      })
    } else {
      text.value = new TextDecoder('utf-8').decode(bytes)
      if (text.value.length > 2_000_000)
        throw Error('Text exceeds the 2 million character viewer limit.')
    }
  } catch (e) {
    error.value = String(e)
  } finally {
    loading.value = false
  }
})
onBeforeUnmount(() => {
  disposed = true
  renderTask?.cancel()
  void loadingTask?.destroy()
})
</script>
<template>
  <div
    class="document-viewer-backdrop"
    @click.self="emit('close')"
    @keydown.esc.stop="emit('close')"
  >
    <section
      ref="panel"
      class="document-viewer"
      role="dialog"
      aria-modal="true"
      aria-labelledby="document-viewer-title"
      @keydown.tab="trap"
    >
      <header class="modal-header">
        <h2 id="document-viewer-title">{{ name }}</h2>
        <button class="icon-button" aria-label="Close document viewer" @click="emit('close')">
          <X :size="18" />
        </button>
      </header>
      <div class="document-viewer-toolbar">
        <span>Local Library copy · read only</span
        ><template v-if="count > 0"
          ><select v-if="kind === 'xlsx'" v-model="index" aria-label="Worksheet">
            <option v-for="(sheet, i) in sheets" :key="i" :value="i">
              {{ sheet.name }}
            </option></select
          ><template v-else
            ><button
              class="icon-button"
              aria-label="Previous page"
              :disabled="index <= 0"
              @click="index--"
            >
              <ChevronLeft :size="16" /></button
            ><span>{{ index + 1 }} / {{ count }}</span
            ><button
              class="icon-button"
              aria-label="Next page"
              :disabled="index >= count - 1"
              @click="index++"
            >
              <ChevronRight :size="16" /></button></template
        ></template>
      </div>
      <p v-if="error" class="error-message" role="alert">{{ error }}</p>
      <div class="document-viewer-body" @click="openLink">
        <p v-if="loading" role="status">Opening document…</p>
        <canvas v-if="kind === 'pdf'" ref="canvas" aria-label="PDF page" /><iframe
          v-else-if="kind === 'docx'"
          ref="frame"
          sandbox="allow-same-origin"
          title="Word document"
        /><template v-else-if="kind === 'xlsx'"
          ><p class="setting-caption">
            Cell values and cached formula results. Charts, macros and calculation are not run.
            {{ sheets[index]?.truncated ? 'Showing up to 1,000 rows and 100 columns.' : '' }}
          </p>
          <div class="sheet-scroll" tabindex="0">
            <table>
              <tbody>
                <tr v-for="(row, r) in sheets[index]?.rows" :key="r">
                  <th>{{ r + 1 }}</th>
                  <td v-for="(cell, c) in row" :key="c">{{ cell }}</td>
                </tr>
              </tbody>
            </table>
          </div></template
        >
        <article v-else-if="kind === 'pptx'" class="slide-view">
          <p class="setting-caption">
            Slide text and embedded images · animations, charts and original layout are not
            reproduced. Up to 200 slides.
          </p>
          <h2>{{ slides[index]?.title }}</h2>
          <p v-for="(paragraph, i) in slides[index]?.text" :key="i">{{ paragraph }}</p>
          <img
            v-for="(image, i) in slides[index]?.images"
            :key="i"
            :src="image"
            :alt="`Slide image ${i + 1}`"
          />
        </article>
        <div v-else-if="kind === 'md'" class="markdown" v-html="renderMarkdown(text)" />
        <pre v-else class="document-text">{{ text }}</pre>
      </div>
    </section>
  </div>
</template>
