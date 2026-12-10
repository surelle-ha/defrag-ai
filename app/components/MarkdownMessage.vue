<script setup lang="ts">
import { renderMarkdown } from '~/utils/markdown'
const props = defineProps<{ content: string }>()
const html = computed(() => renderMarkdown(props.content))
async function copyCode(event: MouseEvent) {
  const target = (event.target as HTMLElement).closest<HTMLButtonElement>('button.copy-code')
  if (!target) return
  try {
    await navigator.clipboard.writeText(
      target.parentElement?.querySelector('code')?.textContent || '',
    )
    target.textContent = 'Copied'
    setTimeout(() => {
      if (target.isConnected) target.textContent = 'Copy code'
    }, 1500)
  } catch {
    target.textContent = 'Copy failed'
  }
}
</script>
<template><div class="markdown" @click="copyCode" v-html="html" /></template>
