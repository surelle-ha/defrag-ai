<script setup lang="ts">
import type { useVoice } from '~/composables/useVoice'
defineProps<{ state: ReturnType<typeof useVoice>; native: boolean }>()
</script>
<template>
  <p class="setting-caption">
    Dictate a message with the microphone beside Send. Tap to start and stop, hold to record, or
    slide left / press Escape to discard. Recordings are limited to 60 seconds.
  </p>
  <div class="integration-card">
    <strong>{{ state.status.value.model }}</strong>
    <p>
      Runs on this device. Setup downloads a verified 78 MB speech model and 9 MB runtime. Audio is
      transcribed locally; temporary audio is removed afterward.
    </p>
    <button
      class="primary-button"
      :disabled="
        !native || !state.status.value.supported || state.working.value || state.status.value.ready
      "
      @click="state.setup()"
    >
      {{
        state.status.value.ready
          ? 'Speech engine ready'
          : state.working.value
            ? `Downloading… ${state.progress.value}%`
            : 'Set up local speech'
      }}</button><progress v-if="state.working.value" :value="state.progress.value" max="100" />
  </div>
  <p v-if="state.error.value" class="error-message" role="alert">{{ state.error.value }}</p>
  <label class="toggle-row"
    ><span
      ><strong>Send after transcription</strong
      ><small
        >Stopping a recording transcribes it, adds it to your draft and sends the message. Disable
        this to review the text first. Enabled chat tools and connected services can process the
        resulting message.</small
      ></span
    ><input v-model="state.autoSend.value" type="checkbox" /></label
  ><label class="field-label"
    >Speech language<select v-model="state.language.value">
      <option value="auto">Detect language</option>
      <option value="en">English</option>
      <option value="tl">Filipino / Tagalog</option>
      <option value="es">Spanish</option>
      <option value="fr">French</option>
      <option value="de">German</option>
      <option value="ja">Japanese</option>
      <option value="zh">Chinese</option>
      <option value="ko">Korean</option>
      <option value="hi">Hindi</option>
    </select></label
  >
  <p class="setting-caption">
    Speech recognition can mishear names or noisy recordings. Review-before-send is available above.
    This is recorded dictation; live two-way voice is not enabled.
  </p>
  <div v-if="state.transcript.value" class="integration-card">
    <strong>Last transcript · this session</strong>
    <p class="voice-transcript">{{ state.transcript.value }}</p>
  </div>
</template>
