<script setup lang="ts">
import {
  CircleCheck,
  CircleAlert,
  LoaderCircle,
  Terminal,
  Clock3,
  Globe,
  BookOpen,
  Cpu,
} from '@lucide/vue'
import type { AgentStep } from '~/utils/agent'
defineProps<{ steps: AgentStep[]; limited?: boolean }>()
const names: Record<string, string> = {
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
const icons: Record<string, unknown> = {
  clock: Clock3,
  javascript: Terminal,
  host_info: Cpu,
  weather: Globe,
  web_search: Globe,
  library_search: BookOpen,
  planner: CircleAlert,
}
</script>
<template>
  <details
    class="agent-activity"
    aria-label="Agent activity"
    :open="steps.some((step) => step.status === 'running')"
  >
    <summary class="agent-activity-title">
      Agent activity <small v-if="limited">Step budget reached</small>
    </summary>
    <details v-for="step in steps" :key="step.id" class="agent-step" :data-status="step.status">
      <summary>
        <component :is="icons[step.tool] || Terminal" :size="13" /><span>{{
          names[step.tool] || step.tool
        }}</span
        ><small v-if="step.assertionsPassed">{{ step.assertionsPassed }} assertions passed</small
        ><small v-else>{{ step.status }}</small
        ><LoaderCircle
          v-if="step.status === 'running'"
          :size="12"
          class="agent-spinner"
        /><CircleCheck v-else-if="step.status === 'done'" :size="12" /><CircleAlert
          v-else
          :size="12"
        />
      </summary>
      <div class="agent-step-detail">
        <span
          >{{ new Date(step.startedAt).toLocaleString()
          }}<template v-if="step.elapsedMs != null">
            · {{ (step.elapsedMs / 1000).toFixed(2) }}s</template
          ></span
        >
        <pre v-if="step.input">{{ step.input }}</pre>
        <pre v-if="step.output">{{ step.output }}</pre>
      </div>
    </details>
  </details>
</template>
