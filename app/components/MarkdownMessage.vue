<script setup lang="ts">
import { renderMarkdown } from '~/utils/markdown'
import { copyCode } from '~/utils/codeCopy'
const props = defineProps<{ content: string; streaming?: boolean }>()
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
