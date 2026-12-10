<script setup lang="ts">
import { renderMarkdown } from '~/utils/markdown'
const props = defineProps<{ content: string }>()
const html = computed(() => renderMarkdown(props.content))
</script>
<template><div class="markdown" v-html="html" /></template>
