<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    title: string
    description: string
    confirmLabel?: string
    danger?: boolean
    alternateLabel?: string
    working?: boolean
  }>(),
  { confirmLabel: 'Confirm' },
)
const emit = defineEmits<{ confirm: []; cancel: []; alternate: [] }>()
const panel = ref<HTMLElement>()
let previous: HTMLElement | null = null
function trap(event: KeyboardEvent) {
  const buttons = Array.from(
    panel.value?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || [],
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
  previous = document.activeElement as HTMLElement
  panel.value?.querySelector<HTMLButtonElement>('button')?.focus()
})
onUnmounted(() => previous?.isConnected && previous.focus())
</script>
<template>
  <div
    class="confirm-backdrop"
    @click.self="!working && emit('cancel')"
    @keydown.esc.stop.prevent="!working && emit('cancel')"
  >
    <section
      ref="panel"
      class="confirm-dialog"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-title"
      aria-describedby="confirm-description"
      @keydown.tab="trap"
    >
      <h2 id="confirm-title">{{ title }}</h2>
      <p id="confirm-description">{{ description }}</p>
      <slot />
      <div class="confirm-actions">
        <button class="secondary-button" :disabled="working" @click="emit('cancel')">Cancel</button
        ><button
          v-if="alternateLabel"
          class="secondary-button"
          :disabled="working"
          @click="emit('alternate')"
        >
          {{ alternateLabel }}</button
        ><button
          :class="danger ? 'danger-button' : 'primary-button'"
          :disabled="working"
          @click="emit('confirm')"
        >
          {{ working ? 'Please wait…' : confirmLabel }}
        </button>
      </div>
    </section>
  </div>
</template>
