<script setup lang="ts">
import { Terminal, ShieldAlert } from '@lucide/vue'
import type { HostApproval } from '~/utils/agent'
defineProps<{ run: HostApproval; working: boolean }>()
const emit = defineEmits<{ decision: [approved: boolean] }>()
const panel = ref<HTMLElement>()
let previous: HTMLElement | null = null
onMounted(() => {
  previous = document.activeElement as HTMLElement
  panel.value?.querySelector<HTMLButtonElement>('button')?.focus()
})
onUnmounted(() => previous?.isConnected && previous.focus())
function trap(event: KeyboardEvent) {
  const buttons = Array.from(
    panel.value?.querySelectorAll<HTMLElement>('button:not(:disabled), [tabindex="0"], summary') ||
      [],
  )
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
  <div
    class="confirm-backdrop host-run-backdrop"
    @keydown.esc.stop.prevent="!working && emit('decision', false)"
  >
    <section
      ref="panel"
      class="confirm-dialog host-run-dialog"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="host-run-title"
      aria-describedby="host-run-description"
      @keydown.tab="trap"
    >
      <h2 id="host-run-title">
        <Terminal :size="19" /> Review {{ run.runtime === 'node' ? 'Node.js' : run.runtime }} code
      </h2>
      <p id="host-run-description">
        <ShieldAlert :size="16" /> This runs with your Windows account permissions and can access
        files and the network. Time and memory limits do not make it a sandbox. Only run code you
        trust.
      </p>
      <div class="host-run-meta">
        <strong>{{ run.version }}</strong><span>{{ run.executable }}</span
        ><span>Working folder: {{ run.directory }}</span>
      </div>
      <pre class="host-run-source" tabindex="0">{{ run.code }}</pre>
      <details>
        <summary>Commands and limits</summary>
        <pre>{{
          run.commands.map((c) => c.map((a) => JSON.stringify(a)).join(' ')).join('\n')
        }}</pre>
        <p>
          10 seconds per program · 30 seconds to compile Rust · 1 GB process-tree memory · 16 KB per
          output stream. Rust uses the standard library; no Cargo dependencies are installed.
        </p>
      </details>
      <div class="confirm-actions">
        <button class="secondary-button" :disabled="working" @click="emit('decision', false)">
          Cancel run</button
        ><button class="primary-button" :disabled="working" @click="emit('decision', true)">
          {{
            working ? 'Please wait…' : 'Run ' + (run.runtime === 'node' ? 'Node.js' : run.runtime)
          }}
        </button>
      </div>
    </section>
  </div>
</template>
