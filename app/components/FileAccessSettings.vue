<script setup lang="ts">
import type { useFileWorkspace } from '~/composables/useFileWorkspace'
defineProps<{ state: ReturnType<typeof useFileWorkspace>; busy: boolean }>()
const folder = ref('')
</script>
<template>
  <h4>File access</h4>
  <p class="setting-caption">
    Agent can list folders and read UTF-8 or UTF-16 text/code files up to 128 KB. Approve a folder
    once per session. Edits show a change preview, preserve encoding, check for newer changes, keep
    an original backup, and verify the saved contents. PDF/Word extraction is available in Library.
  </p>
  <label class="field-label"
    >Folder path<input
      v-model="folder"
      aria-label="File access folder path"
      placeholder="Paste a folder path, or use Desktop / Documents / Downloads"
      :disabled="busy"
  /></label>
  <div class="file-access-actions">
    <button
      class="secondary-button"
      :disabled="busy || !folder.trim()"
      @click="state.addFolder(folder.trim())"
    >
      Add folder</button
    ><button
      v-for="(_, name) in state.status.value.locations"
      :key="name"
      class="secondary-button"
      :disabled="busy"
      @click="state.addFolder(String(name))"
    >
      {{ name }}
    </button>
  </div>
  <p v-if="state.error.value" class="setting-caption" role="alert">{{ state.error.value }}</p>
  <div v-for="root in state.status.value.roots" :key="root" class="setting-row">
    <code class="file-access-root">{{ root }}</code><button
      class="secondary-button"
      :disabled="busy"
      @click="state.revoke(root)"
    >
      Revoke access
    </button>
  </div>
  <p v-if="!state.status.value.roots.length" class="setting-caption">
    No folders approved. You can also name a file or folder in chat; Agent will ask for access
    before reading it.
  </p>
  <p class="setting-caption">
    Original-file backups stay at {{ state.status.value.backupDirectory }}. Each successful edit
    includes the exact backup path in its receipt. Files are never deleted or moved by these tools.
  </p>
</template>
