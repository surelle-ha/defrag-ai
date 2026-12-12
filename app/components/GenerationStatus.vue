<script setup lang="ts">
const props = defineProps<{
  working: boolean
  variant?: 'lattice' | 'thought'
  label: string
  state?: string
  elapsed?: number
  seed: string
}>()
const emit = defineEmits<{ settle: [seconds: number] }>()
const started = performance.now()
const frozen = ref(props.elapsed)
watch(
  () => props.working,
  (value) => {
    if (!value && frozen.value == null) {
      frozen.value = (performance.now() - started) / 1000
      emit('settle', frozen.value)
    }
  },
  { immediate: true },
)
const doneLabel = computed(() =>
  props.state === 'error'
    ? 'Interrupted after'
    : props.state === 'stopped'
      ? 'Stopped after'
      : 'Prepared in',
)
const pattern = computed(
  () =>
    ['orbit', 'ripple', 'snake', 'spiral'][props.seed.charCodeAt(0) % 4] as
      'orbit' | 'ripple' | 'snake' | 'spiral',
)
</script>
<template>
  <div v-if="!working" class="conversation-thought generation-complete" role="status">
    {{ doneLabel }} {{ (elapsed ?? frozen ?? 0).toFixed(1) }} seconds
  </div>
  <LatticeLoader
    v-else-if="variant === 'lattice'"
    class="conversation-thought"
    :label="label"
    :done-label="doneLabel"
    :error-label="doneLabel"
    :status="working ? 'working' : state === 'error' || state === 'stopped' ? 'error' : 'done'"
    :elapsed="working ? undefined : (elapsed ?? frozen)"
    :pattern="pattern"
    :font-size="12"
    :cell-size="4"
    :gap="2"
    color="#a8a8a8"
    done-color="#bcbcbc"
    error-color="#cba7a7"
  />
  <ThoughtLine
    v-else
    class="conversation-thought"
    :working="working"
    :label="label"
    :done-label="doneLabel"
    :elapsed="elapsed ?? frozen"
    :font-size="12"
    :collapsible="false"
    color="#a8a8a8"
    @settle="(seconds) => emit('settle', seconds)"
  />
</template>
