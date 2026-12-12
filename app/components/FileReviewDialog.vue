<script setup lang="ts">
import type { FileReview } from '~/composables/useFileWorkspace'
const props = defineProps<{ review: FileReview; working: boolean }>()
defineEmits<{ decision: [approved: boolean] }>()
const editing = computed(() => props.review.kind === 'edit')
const access = computed(() => props.review.kind === 'access')
const change = computed(() => {
  const before = (props.review.before || '').split('\n'),
    after = (props.review.after || '').split('\n')
  let start = 0,
    end = 0
  while (start < before.length && start < after.length && before[start] === after[start]) start++
  while (
    end < before.length - start &&
    end < after.length - start &&
    before.at(-1 - end) === after.at(-1 - end)
  )
    end++
  return {
    before: before.slice(Math.max(0, start - 3), before.length - end + 3).join('\n'),
    after: after.slice(Math.max(0, start - 3), after.length - end + 3).join('\n'),
  }
})
</script>
<template>
  <PermissionDrawer
    :title="access ? 'Allow folder access?' : editing ? 'Review file edit' : 'Create file?'"
    :description="
      access
        ? 'Allow Agent to list and read files inside this folder for this session. Every file change still requires a review. You can revoke access in Settings → Tools & agent.'
        : editing
          ? 'The original will be backed up. If the file changed since it was read, saving is blocked so you can review the latest version.'
          : 'Create a new text or code file. Existing files are never overwritten by this action.'
    "
    :working="working"
    @cancel="$emit('decision', false)"
  >
    <p class="file-review-path">{{ review.path }}</p>
    <div v-if="editing" class="file-change-panes">
      <div>
        <strong>Original · changed region</strong>
        <pre>{{ change.before }}</pre>
      </div>
      <div>
        <strong>Proposed · changed region</strong>
        <pre>{{ change.after }}</pre>
      </div>
    </div>
    <pre v-else-if="!access" class="desktop-file-preview">{{ review.after || '(Empty file)' }}</pre>
    <template #actions>
      <p v-if="access" class="setting-caption">
        Folder reading is allowed for this app session. File changes still require a separate
        review. Revoke access in Settings → Tools &amp; agent.
      </p>
      <div class="confirm-actions">
        <button class="secondary-button" :disabled="working" @click="$emit('decision', false)">
          Deny</button
        ><button class="primary-button" :disabled="working" @click="$emit('decision', true)">
          {{ access ? 'Allow folder for session' : editing ? 'Save changes' : 'Create file' }}
        </button>
      </div>
    </template>
  </PermissionDrawer>
</template>
