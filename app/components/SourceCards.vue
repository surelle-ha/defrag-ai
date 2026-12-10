<script setup lang="ts">
import { BookOpen, Globe, ArrowUpRight, X } from '@lucide/vue'
import { invoke, isTauri } from '@tauri-apps/api/core'
import type { Source } from '~/utils/sources'
defineProps<{ sources: Source[] }>()
const selected = ref<Source | null>(null)
const error = ref('')
const panel = ref<HTMLElement>()
let previous: HTMLElement | null = null
watch(selected, async (value) => {
  if (value) {
    previous = document.activeElement as HTMLElement
    await nextTick()
    panel.value?.querySelector<HTMLButtonElement>('button')?.focus()
  } else if (previous?.isConnected) previous.focus()
})
function trap(event: KeyboardEvent) {
  const items = Array.from(panel.value?.querySelectorAll<HTMLButtonElement>('button') || [])
  if (event.shiftKey && document.activeElement === items[0]) {
    event.preventDefault()
    items.at(-1)?.focus()
  } else if (!event.shiftKey && document.activeElement === items.at(-1)) {
    event.preventDefault()
    items[0]?.focus()
  }
}
async function open(source: Source) {
  if (!source.url) return
  try {
    if (isTauri()) await invoke('open_reference', { url: source.url })
    else window.open(source.url, '_blank', 'noopener,noreferrer')
  } catch (e) {
    error.value = String(e)
  }
}
</script>
<template>
  <div v-if="sources.length" class="source-section">
    <span class="source-label">References supplied to this response</span>
    <div class="source-cards">
      <button
        v-for="source in sources"
        :key="source.id"
        class="source-card"
        @click="selected = source"
      >
        <BookOpen v-if="source.kind === 'library'" :size="14" /><Globe v-else :size="14" /><span
          ><strong>[{{ source.id }}] {{ source.title }}</strong
          ><small>{{
            source.kind === 'library'
              ? 'Local Library' + (source.page ? ' · page ' + source.page : '')
              : source.provider || 'Web'
          }}</small></span
        >
      </button>
    </div>
  </div>
  <Teleport to="body"
    ><div
      v-if="selected"
      class="reference-backdrop"
      @click.self="selected = null"
      @keydown.esc.stop="selected = null"
    >
      <section
        ref="panel"
        class="reference-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Reference excerpt"
        tabindex="-1"
        @keydown.tab="trap"
      >
        <header>
          <span>[{{ selected.id }}] {{ selected.title }}</span
          ><button class="icon-button" aria-label="Close reference" @click="selected = null">
            <X :size="18" />
          </button>
        </header>
        <p>{{ selected.excerpt }}</p>
        <small v-if="selected.kind === 'library'"
          >Copied Library document{{ selected.page ? ' · page ' + selected.page : '' }}. This
          excerpt was retrieved when the response was created.</small
        ><button v-if="selected.url" class="secondary-button" @click="open(selected)">
          Open source <ArrowUpRight :size="14" />
        </button>
        <p v-if="error" role="alert">{{ error }}</p>
      </section>
    </div></Teleport
  >
</template>
