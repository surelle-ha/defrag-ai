<script setup lang="ts">
import { renderMarkdown } from '~/utils/markdown'
const props = defineProps<{ content: string; streaming?: boolean }>()
async function copyCode(event: MouseEvent) {
  const target = (event.target as HTMLElement).closest<HTMLButtonElement>('button.copy-code')
  if (!target) return
  try {
    await navigator.clipboard.writeText(
      target.parentElement?.querySelector('code')?.textContent || '',
    )
    target.textContent = 'Copied'
    target.dataset.state = 'copied'
    target.setAttribute('aria-label', 'Code copied')
    setTimeout(() => {
      if (target.isConnected) {
        target.textContent = 'Copy code'
        delete target.dataset.state
        target.setAttribute('aria-label', 'Copy code')
      }
    }, 1500)
  } catch {
    target.textContent = 'Copy failed'
  }
}
</script>
<template>
  <TextType
    :text="content"
    stream
    :active="!!streaming"
    :loop="false"
    :show-cursor="!!streaming"
    cursor-style="bar"
    :cursor-glide="false"
    :typing-speed="16"
    class-name="text-type--stream"
  >
    <template #default="{ text }"
      ><div class="markdown" @click="copyCode" v-html="renderMarkdown(text)"
    /></template>
  </TextType>
</template>
