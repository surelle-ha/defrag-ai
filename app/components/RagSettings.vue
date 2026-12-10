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
    similarity. Passages contain up to 400 Unicode characters with 60 characters of overlap. No
    Library documents are sent to a web provider.
  </p>
  <div class="retrieval-controls">
    <label class="field-label"
      >Reference selection<select
        v-model="state.rag.retrieval.value.mode"
        aria-label="Reference selection"
      >
        <option value="closest">Closest 3 above threshold</option>
        <option value="threshold">All above threshold, within context budget</option>
      </select></label
    >
    <label class="field-label"
      >Minimum cosine similarity<input
        v-model.number="state.rag.retrieval.value.threshold"
        aria-label="Minimum cosine similarity"
        type="number"
        min="0"
        max="1"
        step="0.05"
    /></label>
  </div>
  <p class="setting-caption">
    Higher thresholds select closer matches; cosine similarity is not a confidence percentage. The
    best matches enter first, using up to 30% of the model context (maximum 4,096 estimated tokens),
    with room reserved for your question and reply. More matches can fit with a larger-context
    model.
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
