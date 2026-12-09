<script setup lang="ts">
import { marked } from 'marked'
import DOMPurify from 'dompurify'
const props = defineProps<{ content: string }>()
// Model output is untrusted. No images or clickable links: these could make remote requests.
const html = computed(() =>
  DOMPurify.sanitize(marked.parse(props.content, { async: false, breaks: true }), {
    FORBID_TAGS: ['img', 'a', 'video', 'audio', 'iframe', 'style', 'form', 'input', 'svg', 'math'],
    FORBID_ATTR: ['style', 'src', 'srcset'],
  }),
)
</script>
<template><div class="markdown" v-html="html" /></template>
