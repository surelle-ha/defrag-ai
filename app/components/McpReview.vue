<script setup lang="ts">
import type { McpReview } from '~/composables/useMcp'
defineProps<{ review: McpReview }>()
const emit = defineEmits<{ decide: [scope: string | null] }>()
const panel = ref<HTMLElement>()
onMounted(() => panel.value?.querySelector<HTMLButtonElement>('button')?.focus())
function trap(event: KeyboardEvent) {
  const buttons = [...(panel.value?.querySelectorAll<HTMLButtonElement>('button') || [])]
  if (event.shiftKey && document.activeElement === buttons[0]) {
    event.preventDefault()
    buttons.at(-1)?.focus()
  } else if (!event.shiftKey && document.activeElement === buttons.at(-1)) {
    event.preventDefault()
    buttons[0]?.focus()
  }
}
</script>
<template>
  <div class="permission-backdrop" @keydown.esc.prevent.stop="emit('decide', null)">
    <section
      ref="panel"
      class="permission-drawer"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mcp-review-title"
      @keydown.tab="trap"
    >
      <h2 id="mcp-review-title">Allow MCP tool?</h2>
      <p>{{ review.serverName }} · {{ review.name }}</p>
      <p class="setting-caption">
        These arguments will be sent to the connected server. It may read or change data in its
        configured services.
      </p>
      <pre class="host-run-source">{{ JSON.stringify(review.arguments, null, 2) }}</pre>
      <div class="integration-actions">
        <button class="secondary-button" @click="emit('decide', null)">Deny</button
        ><button class="secondary-button" @click="emit('decide', 'session')">
          Allow server for session</button
        ><button class="primary-button" @click="emit('decide', 'once')">Allow once</button>
      </div>
    </section>
  </div>
</template>
