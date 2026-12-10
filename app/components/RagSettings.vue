<script setup lang="ts">
import type { useDefrag } from '~/composables/useDefrag'
const props = defineProps<{ state: ReturnType<typeof useDefrag> }>()
const { status, working, activity, progress, error } = props.state.rag
onMounted(() => void props.state.rag.refresh())
</script>
<template>
  <div class="setting-row">
    <div>
      <strong>{{
        status?.ready ? 'Local embedding model ready' : 'Set up local embeddings'
      }}</strong>
      <p>BGE small English v1.5 · Q8 · 37 MB · 384 dimensions</p>
    </div>
    <button
      class="secondary-button"
      :disabled="working || !state.native.value"
      @click="state.rag.setup()"
    >
      {{ status?.ready ? 'Verify setup' : 'Set up' }}
    </button>
  </div>
  <div class="rag-stats">
    <span
      ><strong>{{ status?.documents.length || 0 }}</strong> documents</span
    ><span
      ><strong>{{ status?.chunks || 0 }}</strong> vector passages</span
    ><span><strong>SQLite</strong> persistent storage</span>
  </div>
  <p class="setting-caption">
    Documents are split into overlapping passages, embedded on this device, and ranked with cosine
    similarity. Up to three relevant passages are supplied to a response when Library search is on.
    No Library documents are sent to a web provider.
  </p>
  <p class="setting-caption">
    The embedding model is optimized for English. Scanned documents need OCR before import. Model
    weights download from Hugging Face once; indexing and search run offline.
  </p>
  <div class="setting-row">
    <div>
      <strong>Rebuild Library index</strong>
      <p>Recreate vectors from the saved extracted text. Original files stay in your Library.</p>
    </div>
    <button
      class="secondary-button"
      :disabled="working || !status?.documents.length"
      @click="state.rag.rebuild()"
    >
      Rebuild all
    </button>
  </div>
  <div class="setting-row">
    <div>
      <strong>Engine activity</strong>
      <p>
        {{
          working
            ? activity
            : status?.running
              ? 'Local embedding server is running'
              : 'Starts locally when needed'
        }}
      </p>
    </div>
    <button class="secondary-button" @click="state.rag.refresh()">Refresh</button>
  </div>
  <progress v-if="working" :value="progress" max="100" />
  <p v-if="error" class="error-message" role="alert">{{ error }}</p>
  <div
    v-for="doc in status?.documents.filter((d) => d.status !== 'ready')"
    :key="doc.id"
    class="setting-row"
  >
    <div>
      <strong>{{ doc.name }} · {{ doc.status }}</strong>
      <p>{{ doc.error }}</p>
    </div>
    <button class="secondary-button" :disabled="working" @click="state.rag.reindex(doc.id)">
      Retry index
    </button>
  </div>
  <p class="setting-caption storage-path">
    Local storage: {{ status?.storage || 'Open the desktop app to view storage.' }}
  </p>
</template>
