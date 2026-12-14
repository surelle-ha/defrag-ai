<script setup lang="ts">
import { Code2, X } from '@lucide/vue'
import { computed, ref, useId, watch } from 'vue'
import type { AgentStep } from '~/utils/agent'
import StatusMark, { type StatusMarkStatus } from './StatusMark.vue'
const props = defineProps<{ steps: AgentStep[]; limited?: boolean }>()
const inspectorId = `agent-inspector-${useId()}`
const inspectedId = ref<string | null>(null)
const inspected = computed(() => props.steps.find((step) => step.id === inspectedId.value))
watch(inspected, (step) => {
  if (!step) inspectedId.value = null
})
const names: Record<string, string> = {
  mcp: 'MCP tool',
  mcp_discover: 'Find MCP tools',
  clock: 'Current time',
  javascript: 'JavaScript execution',
  python: 'Python execution',
  rust: 'Rust compilation & execution',
  node: 'Node.js execution',
  desktop_write: 'Create Desktop text file',
  file_search: 'Search files',
  file_list: 'List folder',
  file_read: 'Read file',
  file_write: 'Create file',
  file_edit: 'Edit file',
  runtime: 'Runtime availability',
  host_info: 'Device information',
  weather: 'Live weather',
  web_search: 'Web search',
  library_search: 'Library search',
  planner: 'Tool selection',
}
const label = (step: AgentStep) =>
  step.phase === 'validation'
    ? `${step.tool === 'node' ? 'Node.js' : step.tool[0]!.toUpperCase() + step.tool.slice(1)} check`
    : names[step.tool] || step.tool.replaceAll('_', ' ')
const markStatus = (status: AgentStep['status']): StatusMarkStatus =>
  status === 'error' ? 'failed' : status === 'stopped' ? 'cancelled' : status
function inspect(step: AgentStep) {
  inspectedId.value = inspectedId.value === step.id ? null : step.id
}
function closeInspector() {
  const button = document.getElementById(`${inspectorId}-step-${inspectedId.value}`)
  inspectedId.value = null
  button?.focus()
}
</script>
<template>
  <section
    class="agent-activity"
    aria-label="Agent activity"
    @keydown.esc.stop.prevent="closeInspector"
  >
    <div class="agent-activity-title">
      <span>Agent activity</span><small v-if="limited">Step budget reached</small>
    </div>
    <ol class="agent-steps" aria-label="Agent steps">
      <li
        v-for="(step, index) in steps"
        :key="step.id"
        class="agent-step"
        :data-status="step.status"
        :data-inspected="inspectedId === step.id || undefined"
      >
        <StatusMark
          :status="markStatus(step.status)"
          :label="label(step)"
          :size="18"
          :font-size="12"
          :strike="false"
          color="currentColor"
          done-color="#91bca2"
          error-color="#d69191"
          class-name="agent-step-mark"
        />
        <span class="agent-step-meta">
          <small v-if="step.status === 'error' || step.status === 'stopped'">{{
            step.status === 'error' ? 'Failed' : 'Stopped'
          }}</small>
          <small v-if="step.assertionsPassed">{{ step.assertionsPassed }} checks passed</small>
          <time v-if="step.elapsedMs != null">{{ (step.elapsedMs / 1000).toFixed(2) }}s</time>
        </span>
        <button
          :id="`${inspectorId}-step-${step.id}`"
          type="button"
          class="agent-step-inspect"
          :aria-label="`Inspect ${label(step)} step ${index + 1}`"
          :aria-expanded="inspectedId === step.id"
          :aria-controls="inspectedId === step.id ? inspectorId : undefined"
          title="Inspect step"
          @click="inspect(step)"
        >
          <Code2 :size="14" aria-hidden="true" />
        </button>
      </li>
    </ol>
    <div
      v-if="inspected"
      :id="inspectorId"
      class="agent-step-detail"
      role="region"
      :aria-label="`${label(inspected)} details`"
    >
      <div class="agent-step-detail-header">
        <time :datetime="new Date(inspected.startedAt).toJSON() || undefined">{{
          new Date(inspected.startedAt).toLocaleString()
        }}</time>
        <button type="button" aria-label="Close step details" @click="closeInspector">
          <X :size="13" aria-hidden="true" />
        </button>
      </div>
      <template v-if="inspected.change">
        <span class="agent-step-detail-label">Correction</span>
        <p>{{ inspected.change }}</p>
      </template>
      <template v-if="inspected.input">
        <span class="agent-step-detail-label">Input</span>
        <pre tabindex="0">{{ inspected.input }}</pre>
      </template>
      <template v-if="inspected.output">
        <span class="agent-step-detail-label">Result</span>
        <pre tabindex="0">{{ inspected.output }}</pre>
      </template>
    </div>
  </section>
</template>
