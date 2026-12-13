<script setup lang="ts">
import { Terminal } from '@lucide/vue'
import { computed } from 'vue'
import type { AppAnnotation } from '~/utils/annotations'
import { renderMarkdown, renderLiteralCode } from '~/utils/markdown'
import { copyCode } from '~/utils/codeCopy'

const props = defineProps<{ annotation: AppAnnotation }>()
const runtime = computed(
  () =>
    ({ python: 'Python', javascript: 'JavaScript', node: 'Node.js', rust: 'Rust' })[
      props.annotation.tool
    ] || props.annotation.tool,
)
const source = computed(() =>
  renderLiteralCode(props.annotation.execution!.source, props.annotation.execution!.language),
)
</script>
<template>
  <div
    v-if="annotation.execution"
    class="execution-record"
    :data-step-id="annotation.execution.stepId"
  >
    <div class="execution-record-title">
      <Terminal :size="14" aria-hidden="true" /><strong>{{ runtime }} run</strong>
      <span>Recorded execution</span>
      <small>{{
        annotation.execution.status === 'done'
          ? 'Completed'
          : annotation.execution.status === 'stopped'
            ? 'Stopped'
            : 'Failed'
      }}</small>
    </div>
    <div class="execution-record-label">Code</div>
    <div
      class="markdown annotation-content execution-source"
      @click="copyCode($event, annotation.execution.source)"
      v-html="source"
    />
    <div class="execution-record-label">
      Output <small v-if="annotation.excerpt">Excerpt</small>
    </div>
    <div
      v-if="annotation.content"
      class="markdown annotation-content execution-output"
      @click="copyCode"
      v-html="renderMarkdown(annotation.content)"
    />
    <div v-else class="execution-empty-output">No output was written.</div>
    <div v-if="annotation.execution.exitCode != null" class="execution-exit">
      Exit code {{ annotation.execution.exitCode }}
    </div>
    <div v-if="annotation.execution.checkedBy?.length" class="execution-exit">
      Independent check completed · details in Agent activity
    </div>
    <div v-else-if="annotation.execution.status === 'done'" class="execution-exit">
      Result check incomplete
    </div>
  </div>
</template>
