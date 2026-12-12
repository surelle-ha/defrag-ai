<script setup lang="ts">
import type { HostApproval, HostDecision } from '~/utils/agent'
const props = defineProps<{ run: HostApproval; working: boolean }>()
const emit = defineEmits<{ decision: [decision: HostDecision] }>()
const scope = ref<HostDecision>('once')
const runtimeName = computed(() =>
  props.run.runtime === 'node' ? 'Node.js' : props.run.runtime === 'python' ? 'Python' : 'Rust',
)
</script>
<template>
  <PermissionDrawer
    :title="`Run ${runtimeName} on your device?`"
    description="This program runs with your Windows account and can access files and the network. Review the code and choose how often to ask. Execution limits do not make it a sandbox."
    :working="working"
    @cancel="emit('decision', 'deny')"
  >
    <div class="host-run-meta">
      <strong>{{ run.version }}</strong><span>{{ run.executable }}</span
      ><span>Working folder: {{ run.directory }}</span>
    </div>
    <pre class="host-run-source" tabindex="0">{{ run.code }}</pre>
    <details>
      <summary>Commands and limits</summary>
      <pre>{{ run.commands.map((c) => c.map((a) => JSON.stringify(a)).join(' ')).join('\n') }}</pre>
      <p>
        10 seconds per program · 30 seconds to compile Rust · 1 GB process-tree memory · 16 KB per
        output stream. No packages are installed.
      </p>
    </details>
    <template #actions>
      <label class="field-label"
        >Permission for this run<select
          v-model="scope"
          aria-label="Run permission"
          :disabled="working"
        >
          <option value="once">Allow once</option>
          <option value="runtime-session">Always allow {{ runtimeName }} for this session</option>
          <option value="all-session">Allow all host runtimes for this session</option>
          <option value="deny-session">Block {{ runtimeName }} for this session</option>
        </select></label
      >
      <p class="setting-caption">
        Session choices expire when you quit the app. Change or revoke them in Settings → Tools
        &amp; agent.
      </p>
      <div class="confirm-actions">
        <button class="secondary-button" :disabled="working" @click="emit('decision', 'deny')">
          Deny once</button
        ><button class="primary-button" :disabled="working" @click="emit('decision', scope)">
          {{
            working
              ? 'Please wait…'
              : scope === 'deny-session'
                ? 'Block for session'
                : `Run ${runtimeName}`
          }}
        </button>
      </div>
    </template>
  </PermissionDrawer>
</template>
