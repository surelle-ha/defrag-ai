<script setup lang="ts">
import { X, ZoomIn, ZoomOut } from '@lucide/vue'
const props = defineProps<{ src: string; name: string }>()
const emit = defineEmits<{ close: [] }>()
const zoomed = ref(false)
const width = ref(768)
const panel = ref<HTMLElement>()
let previousFocus: HTMLElement | null = null
function trap(event: KeyboardEvent) {
  const buttons = Array.from(
    panel.value?.querySelectorAll<HTMLElement>('button, [tabindex="0"]') || [],
  )
  if (event.shiftKey && document.activeElement === buttons[0]) {
    event.preventDefault()
    buttons.at(-1)?.focus()
  } else if (!event.shiftKey && document.activeElement === buttons.at(-1)) {
    event.preventDefault()
    buttons[0]?.focus()
  }
}
onMounted(() => {
  previousFocus = document.activeElement as HTMLElement | null
  nextTick(() =>
    panel.value?.querySelector<HTMLButtonElement>('[aria-label="Close image viewer"]')?.focus(),
  )
})
onBeforeUnmount(() => {
  if (previousFocus?.isConnected) previousFocus.focus()
})
</script>

<template>
  <div
    class="image-viewer-backdrop"
    @click.self="emit('close')"
    @keydown.esc.stop.prevent="emit('close')"
  >
    <section
      ref="panel"
      class="image-viewer"
      role="dialog"
      aria-modal="true"
      :aria-label="`Image viewer: ${props.name}`"
      @keydown.tab="trap"
    >
      <header>
        <div>
          <strong>{{ props.name }}</strong><span>Uploaded image</span>
        </div>
        <div>
          <button
            class="icon-button"
            :aria-label="zoomed ? 'Fit image' : 'Zoom image'"
            :aria-pressed="zoomed"
            @click="zoomed = !zoomed"
          >
            <ZoomOut v-if="zoomed" :size="19" /><ZoomIn v-else :size="19" /></button
          ><button class="icon-button" aria-label="Close image viewer" @click="emit('close')">
            <X :size="20" />
          </button>
        </div>
      </header>
      <div
        class="image-viewer-content"
        :class="{ zoomed }"
        tabindex="0"
        aria-label="Uploaded image preview"
      >
        <img
          :src="props.src"
          :alt="props.name"
          :style="
            zoomed ? { width: `${width * 2}px`, maxWidth: 'none', maxHeight: 'none' } : undefined
          "
          @load="width = ($event.target as HTMLImageElement).naturalWidth"
        />
      </div>
      <footer>
        Escape to close · {{ zoomed ? 'Zoomed view · Scroll to explore' : 'Fit to window' }}
      </footer>
    </section>
  </div>
</template>
