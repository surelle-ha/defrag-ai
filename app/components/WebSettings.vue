<script setup lang="ts">
import { invoke, isTauri } from '@tauri-apps/api/core'
const provider = ref('wikipedia'),
  key = ref(''),
  hasKey = ref(false),
  error = ref(''),
  saving = ref(false),
  saved = ref(false)
onMounted(async () => {
  if (!isTauri()) return
  try {
    const s = await invoke<{ provider: string; hasKey: boolean }>('web_settings')
    provider.value = s.provider
    hasKey.value = s.hasKey
  } catch (e) {
    error.value = String(e)
  }
})
async function save() {
  saving.value = true
  error.value = ''
  try {
    await invoke('save_web_settings', {
      provider: provider.value,
      apiKey: key.value.trim() || null,
    })
    hasKey.value = hasKey.value || !!key.value
    key.value = ''
    saved.value = true
  } catch (e) {
    error.value = String(e)
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <p class="setting-caption">
    Web search is off by default for each app session. Enable it beside the composer for questions
    you want to send online. Only the text of your latest question is sent to the selected search
    provider; chat history, Library documents, and attachments stay local. The model receives
    returned excerpts and generates its reply on this device.
  </p>
  <label class="field-label"
    >Search provider<select v-model="provider" @change="saved = false">
      <option value="wikipedia">Wikipedia · no API key · encyclopedia search</option>
      <option value="brave">Brave Search · broad web · your API key</option>
    </select></label
  >
  <template v-if="provider === 'brave'"
    ><label class="field-label"
      >Brave Search API key<input
        v-model="key"
        type="password"
        autocomplete="off"
        :placeholder="
          hasKey ? 'A key is saved. Leave blank to keep it.' : 'Enter your Brave Search API key'
        "
        @input="saved = false"
    /></label>
    <p class="setting-caption">
      Get a key from the Brave Search API dashboard. Your key is stored in this app’s local settings
      file. Provider usage limits and charges depend on your plan.
    </p>
    <button
      class="secondary-button"
      @click="invoke('open_reference', { url: 'https://api-dashboard.search.brave.com/' })"
    >
      Open Brave API dashboard
    </button></template
  >
  <button class="primary-button" :disabled="saving || !isTauri()" @click="save">
    {{ saved ? 'Saved' : 'Save web settings' }}
  </button>
  <p v-if="error" class="error-message" role="alert">{{ error }}</p>
  <p class="setting-caption">
    References show the actual search excerpts supplied to the model. Search results can be
    incomplete or outdated. Web access does not give the model unrestricted browsing or autonomous
    network tools.
  </p>
</template>
