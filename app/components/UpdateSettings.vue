<script setup lang="ts">
import type { useUpdates } from '~/composables/useUpdates'
defineProps<{ state: ReturnType<typeof useUpdates>; busy: boolean; native: boolean }>()
</script>
<template>
  <div class="integration-card">
    <strong>App updates</strong>
    <p>
      {{
        state.info.value?.available
          ? `Version ${state.info.value.version} is available.`
          : state.info.value
            ? 'You are up to date.'
            : 'Check for a new stable release.'
      }}
    </p>
    <label class="toggle-row"
      ><span
        ><strong>Check automatically</strong
        ><small
          >Check the public GitHub release on startup and every six hours. No chats or files are
          sent.</small
        ></span
      ><input v-model="state.automatic.value" type="checkbox"
    /></label>
    <p v-if="state.error.value" class="error-message" role="alert">{{ state.error.value }}</p>
    <div class="integration-actions">
      <button
        class="secondary-button"
        :disabled="!native || state.checking.value || state.working.value"
        @click="state.check()"
      >
        {{ state.checking.value ? 'Checking…' : 'Check for updates' }}</button><button
        v-if="state.info.value?.available"
        class="primary-button"
        :disabled="busy || state.working.value"
        @click="state.confirm.value = true"
      >
        {{ state.working.value ? `Downloading… ${state.progress.value}%` : 'Update and restart' }}
      </button>
    </div>
    <progress v-if="state.working.value" :value="state.progress.value" max="100" />
    <p v-if="busy" class="setting-caption">
      Finish or stop the current chat / recording before updating.
    </p>
    <p class="setting-caption">
      Downloads the installer from this app’s GitHub release, verifies its published SHA-256
      checksum, then installs and restarts. Your local data stays in place.
    </p>
  </div>
</template>
