<script setup lang="ts">
import type { useDefrag } from '~/composables/useDefrag'
const props = defineProps<{ state: ReturnType<typeof useDefrag> }>()
const { acceleration, device, busy } = props.state
const settings = reactive({
  ...(acceleration.value?.settings || { mode: 'auto', threads: 0, gpuLayers: 16 }),
})
</script>
<template>
  <p class="setting-caption">
    Hardware acceleration offloads model layers to a compatible GPU using Vulkan. The best setting
    depends on your GPU, shared memory, and model. It can improve speed, but is not always faster
    than CPU.
  </p>
  <label class="field-label"
    >Compute backend<select v-model="settings.mode" :disabled="busy">
      <option value="auto">Auto · GPU with CPU fallback</option>
      <option value="cpu">CPU</option>
      <option value="vulkan" :disabled="!acceleration?.devices.length">Vulkan GPU</option>
    </select></label
  >
  <label class="field-label"
    >GPU layers
    <input
      v-model.number="settings.gpuLayers"
      type="number"
      min="1"
      max="128"
      :disabled="busy || settings.mode === 'cpu'"
  /></label>
  <p class="setting-caption">
    Start with 16. Increase to offload more layers; reduce if loading fails or memory is tight. 128
    requests all available layers.
  </p>
  <label class="field-label"
    >CPU threads<select v-model.number="settings.threads" :disabled="busy">
      <option :value="0">Auto · up to 8 physical-core estimate</option>
      <option v-for="n in device?.cores || 1" :key="n" :value="n">{{ n }} threads</option>
    </select></label
  >
  <button
    class="primary-button"
    :disabled="busy || !state.native.value"
    @click="state.saveAcceleration({ ...settings })"
  >
    Apply performance settings
  </button>
  <div class="setting-row">
    <div>
      <strong>Current backend</strong>
      <p>{{ acceleration?.effective || 'Not loaded' }}</p>
      <p v-if="acceleration?.note">{{ acceleration.note }}</p>
    </div>
  </div>
  <div class="setting-row">
    <div>
      <strong>Detected Vulkan devices</strong>
      <p v-for="gpu in acceleration?.devices" :key="gpu">{{ gpu }}</p>
      <p v-if="!acceleration?.devices.length">
        No compatible Vulkan GPU detected. Install a GPU driver with Vulkan support to enable GPU
        offloading.
      </p>
    </div>
  </div>
  <p class="setting-caption">
    These controls do not change CPU/GPU clock speeds. More threads can compete for memory
    bandwidth; compare the measured tokens per second after replies. Auto falls back to CPU if GPU
    model startup fails.
  </p>
</template>
