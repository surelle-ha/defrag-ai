<script setup lang="ts">
import { X, ShieldCheck } from '@lucide/vue'
defineProps<{ title: string; description: string; working?: boolean }>()
const emit = defineEmits<{ cancel: [] }>()
const panel = ref<HTMLElement>()
let previous: HTMLElement | null = null
onMounted(() => {
  previous = document.activeElement as HTMLElement
  panel.value?.focus()
})
onUnmounted(() => {
  if (previous?.isConnected) previous.focus()
})
function trap(event: KeyboardEvent) {
  const items = Array.from(
    panel.value?.querySelectorAll<HTMLElement>(
      'button:not(:disabled), select:not(:disabled), summary, [tabindex="0"]',
    ) || [],
  )
  if (!items.length) {
    event.preventDefault()
    return
  }
  if (
    event.shiftKey &&
    (document.activeElement === items[0] || document.activeElement === panel.value)
  ) {
    event.preventDefault()
    items.at(-1)?.focus()
  } else if (
    !event.shiftKey &&
    (document.activeElement === items.at(-1) || document.activeElement === panel.value)
  ) {
    event.preventDefault()
    items[0]?.focus()
  }
}
</script>
<template>
  <Teleport to="body">
    <div
      class="permission-backdrop"
      @click.self="!working && emit('cancel')"
      @keydown.esc.stop.prevent="!working && emit('cancel')"
    >
      <section
        ref="panel"
        class="permission-drawer"
        role="dialog"
        aria-modal="true"
        :aria-label="title"
        tabindex="-1"
        @keydown.tab="trap"
      >
        <header class="permission-header">
          <span><ShieldCheck :size="17" /> Permission needed</span>
          <button
            class="icon-button"
            aria-label="Close permission drawer"
            :disabled="working"
            @click="emit('cancel')"
          >
            <X :size="18" />
          </button>
        </header>
        <div class="permission-body">
          <h2>{{ title }}</h2>
          <p class="permission-description">{{ description }}</p>
          <slot />
        </div>
        <footer class="permission-footer"><slot name="actions" /></footer>
      </section>
    </div>
  </Teleport>
</template>
