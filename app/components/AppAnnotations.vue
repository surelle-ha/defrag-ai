<script setup lang="ts">
import { Info, Terminal, FileCheck } from '@lucide/vue'
import type { AppAnnotation } from '~/utils/annotations'
import { renderMarkdown } from '~/utils/markdown'
import { copyCode } from '~/utils/codeCopy'
defineProps<{ annotations: AppAnnotation[] }>()
</script>
<template>
  <aside class="app-annotations" aria-label="App-generated annotations">
    <blockquote
      v-for="(annotation, index) in annotations"
      :key="index"
      class="app-annotation"
      :data-kind="annotation.kind"
    >
      <ExecutionRecord
        v-if="annotation.kind === 'execution' && annotation.execution"
        :annotation="annotation"
      />
      <details v-else :open="annotation.kind === 'notice'">
        <summary>
          <Info v-if="annotation.kind === 'notice'" :size="13" /><FileCheck
            v-else-if="annotation.kind === 'receipt'"
            :size="13"
          /><Terminal v-else :size="13" />
          <strong>{{
            annotation.kind === 'notice'
              ? 'App notice'
              : annotation.kind === 'receipt'
                ? 'File operation'
                : 'Tool output'
          }}</strong>
          <span>{{ annotation.tool.replaceAll('_', ' ') }}</span><small v-if="annotation.excerpt"
            >Excerpt</small
          >
        </summary>
        <div
          class="markdown annotation-content"
          @click="copyCode"
          v-html="renderMarkdown(annotation.content)"
        />
      </details>
    </blockquote>
  </aside>
</template>
