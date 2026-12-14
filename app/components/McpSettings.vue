<script setup lang="ts">
import { invoke } from '@tauri-apps/api/core'
import type { useMcp, McpServer } from '~/composables/useMcp'
const props = defineProps<{ state: ReturnType<typeof useMcp>; native: boolean }>()
const m = props.state
onMounted(() => {
  void m.refresh().catch((e) => {
    m.error.value = String(e)
  })
})
const form = reactive<McpServer>({
  id: crypto.randomUUID(),
  name: '',
  transport: 'stdio',
  command: '',
  args: [],
  url: '',
})
const args = ref('[]'),
  env = ref('{}'),
  token = ref(''),
  selected = ref(''),
  adding = ref(false)
function edit(server?: McpServer) {
  Object.assign(
    form,
    server || {
      id: crypto.randomUUID(),
      name: '',
      transport: 'stdio',
      command: '',
      args: [],
      url: '',
    },
  )
  args.value = JSON.stringify(form.args)
  adding.value = true
}
async function save() {
  await m.run(async () => {
    const parsed = JSON.parse(args.value)
    if (!Array.isArray(parsed) || parsed.some((v) => typeof v !== 'string'))
      throw Error('Arguments must be a JSON array of strings.')
    await invoke('mcp_save', { config: { ...form, args: parsed } })
    adding.value = false
  })
}
async function connect(server: McpServer) {
  await m.run(async () => {
    const vars = JSON.parse(env.value)
    if (!vars || Array.isArray(vars) || Object.values(vars).some((v) => typeof v !== 'string'))
      throw Error('Environment must be a JSON object of strings.')
    await invoke('mcp_connect', { id: server.id, env: vars, token: token.value || null })
    token.value = ''
    env.value = '{}'
  })
}
</script>
<template>
  <p class="setting-caption">
    Connect tools through the Model Context Protocol. Connected tool names, descriptions and input
    schemas are supplied to the agent each turn. Servers may access files, networks and accounts;
    connect servers you trust.
  </p>
  <p class="setting-caption">
    Stdio starts your configured program. Streamable HTTP supports local endpoints and HTTPS with an
    optional bearer token. Connections and tool approvals reset when the app quits. OAuth sign-in,
    server prompts, resources and sampling are not enabled.
  </p>
  <p v-if="m.error.value" class="error-message" role="alert">{{ m.error.value }}</p>
  <button class="primary-button" :disabled="!native || m.working.value" @click="edit()">
    Add MCP server
  </button>
  <form v-if="adding" class="integration-form" @submit.prevent="save">
    <label class="field-label"
      >Server name<input v-model="form.name" required maxlength="80"
    /></label>
    <label class="field-label"
      >Transport<select v-model="form.transport">
        <option value="stdio">Stdio · local program</option>
        <option value="http">Streamable HTTP</option>
      </select></label
    >
    <template v-if="form.transport === 'stdio'"
      ><label class="field-label"
        >Program<input
          v-model="form.command"
          placeholder="Full path or executable on PATH"
          required /></label
      ><label class="field-label"
        >Arguments · JSON array<textarea
          v-model="args"
          rows="3"
          placeholder='["path/to/server.js"]'
        /></label
    ></template>
    <label v-else class="field-label"
      >MCP endpoint<input
        v-model="form.url"
        type="url"
        required
        placeholder="https://example.com/mcp"
    /></label>
    <div class="integration-actions">
      <button type="button" class="secondary-button" @click="adding = false">Cancel</button
      ><button class="primary-button" :disabled="m.working.value">Save server</button>
    </div>
  </form>
  <article v-for="server in m.status.value.servers" :key="server.id" class="integration-card">
    <strong>{{ server.name }}</strong><small>{{
      server.transport === 'stdio' ? server.command : server.url
    }}</small>
    <p>
      {{ m.status.value.connected.includes(server.id) ? 'Connected' : 'Disconnected' }} ·
      {{ m.status.value.tools.filter((t) => t.serverId === server.id).length }} tools
    </p>
    <div class="integration-actions">
      <button
        class="secondary-button"
        :disabled="m.working.value"
        @click="selected = selected === server.id ? '' : server.id"
      >
        {{
          m.status.value.connected.includes(server.id) ? 'Refresh connection' : 'Connect'
        }}</button><button
        class="secondary-button"
        :disabled="m.working.value"
        @click="edit(server)"
      >
        Edit</button
      ><button
        v-if="m.status.value.connected.includes(server.id)"
        class="secondary-button"
        @click="m.run(() => invoke('mcp_disconnect', { id: server.id }))"
      >
        Disconnect</button
      ><button
        class="secondary-button"
        :disabled="m.working.value"
        @click="m.run(() => invoke('mcp_remove', { id: server.id }))"
      >
        Remove</button
      ><button
        v-if="m.status.value.allowed.includes(server.id)"
        class="secondary-button"
        @click="m.run(() => invoke('mcp_revoke', { id: server.id }))"
      >
        Revoke session approval
      </button>
    </div>
    <form v-if="selected === server.id" class="integration-form" @submit.prevent="connect(server)">
      <label v-if="server.transport === 'http'" class="field-label"
        >Bearer token · this session only<input
          v-model="token"
          type="password"
          autocomplete="off" /></label
      ><label v-else class="field-label"
        >Environment · this session only<textarea v-model="env" rows="3" spellcheck="false" />
      </label>
      <p class="setting-caption">
        Connect starts this program or contacts this endpoint now. Tool calls require review unless
        you grant session approval.
      </p>
      <button class="primary-button" :disabled="m.working.value">
        {{ m.working.value ? 'Connecting…' : 'Connect server' }}
      </button>
    </form>
    <details v-if="m.status.value.connected.includes(server.id)">
      <summary>Available tools</summary>
      <div
        v-for="tool in m.status.value.tools.filter((t) => t.serverId === server.id)"
        :key="tool.name"
        class="mcp-tool"
      >
        <strong>{{ tool.name }}</strong>
        <p>{{ tool.description }}</p>
        <pre>{{ JSON.stringify(tool.inputSchema, null, 2) }}</pre>
      </div>
    </details>
  </article>
</template>
