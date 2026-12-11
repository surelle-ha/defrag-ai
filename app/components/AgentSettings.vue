<script setup lang="ts">
import type { useDefrag } from '~/composables/useDefrag'
defineProps<{ state: ReturnType<typeof useDefrag> }>()
</script>
<template>
  <div class="setting-row">
    <div>
      <strong>Current date and time</strong>
      <p>
        Every model request receives a fresh host-clock timestamp, weekday, and UTC offset. Check
        Windows clock settings if the time is wrong.
      </p>
    </div>
    <span class="model-tag">Always on</span>
  </div>
  <p class="setting-caption">
    Enable Agent beside Library and Web for a bounded tool loop before the answer. Small models can
    make poor tool choices; Qwen 3 1.7B or a stronger text model is recommended. The activity panel
    shows tools, inputs, results, failures, and executed assertions.
  </p>
  <label class="field-label"
    >Tool steps per question<select
      v-model.number="state.agentOptions.value.maxSteps"
      aria-label="Agent tool steps"
      :disabled="state.busy.value"
    >
      <option :value="2">2 steps · faster</option>
      <option :value="4">4 steps · balanced</option>
      <option :value="6">6 steps · more exploration</option>
    </select></label
  >
  <div class="setting-row">
    <div>
      <strong>Local JavaScript runtime</strong>
      <p>Calculations, data transforms, and assert-based checks in a fresh QuickJS context.</p>
    </div>
    <button
      class="toggle"
      role="switch"
      aria-label="Agent JavaScript runtime"
      :aria-checked="state.agentOptions.value.javascript"
      :class="{ on: state.agentOptions.value.javascript }"
      :disabled="state.busy.value"
      @click="state.agentOptions.value.javascript = !state.agentOptions.value.javascript"
    >
      <span />
    </button>
  </div>
  <p class="setting-caption">
    Each run has a 2-second execution limit, 32 MB interpreter memory limit, and bounded output. It
    has no shell, Node/Python imports, filesystem, or network bindings. Assertion counts show which
    checks executed; they do not establish that the entire solution is correct. Code and output are
    visible in the activity panel and saved with remembered chats.
  </p>
  <FileAccessSettings :state="state.files" :busy="state.busy.value" />
  <h4>Host runtimes</h4>
  <div class="setting-row">
    <div>
      <strong>Reviewed host actions</strong>
      <p>
        Desktop text files use a native create-and-verify action without requiring Python. Other
        host programs require an explicit Python, Rust, or Node.js request. Review the exact source
        and commands before each run. These programs have your Windows account permissions,
        including files and network access; they are not sandboxed.
      </p>
    </div>
    <button
      class="toggle"
      role="switch"
      aria-label="Agent host runtimes"
      :aria-checked="!!state.agentOptions.value.host"
      :class="{ on: state.agentOptions.value.host }"
      :disabled="state.busy.value"
      @click="state.agentOptions.value.host = !state.agentOptions.value.host"
    >
      <span />
    </button>
  </div>
  <div
    v-for="runtime in state.hostRuntimes.value"
    :key="runtime.id"
    class="setting-row host-runtime-row"
  >
    <div>
      <strong>{{ runtime.name }}</strong>
      <p>{{ runtime.version }}</p>
      <code v-if="runtime.executable">{{ runtime.executable }}</code>
      <p v-else>Install from {{ runtime.setupUrl }}, then restart the app and refresh detection.</p>
    </div>
    <span class="model-tag">{{ runtime.available ? 'Ready · ask per run' : 'Not installed' }}</span>
  </div>
  <button
    class="secondary-button"
    :disabled="state.runtimeLoading.value || state.busy.value"
    @click="state.refreshRuntimes"
  >
    {{ state.runtimeLoading.value ? 'Detecting runtimes…' : 'Refresh runtimes' }}
  </button>
  <p class="setting-caption">
    Python runs with isolated imports and assertions enabled. Rust compiles a standalone
    standard-library program with assertions enabled. Node.js supports built-in CommonJS modules. No
    packages are downloaded. Programs stop after 10 seconds; Rust compilation gets 30 seconds.
    Process trees have a 1 GB memory limit and bounded output. Stop cancels the active process tree.
    Missing or unsupported languages produce an explicit error; another runtime is never silently
    substituted.
  </p>
  <h4>Tool permissions</h4>
  <p class="setting-caption">
    Clock and basic device details stay local. Library tools require the Library switch. Public
    search and Open-Meteo weather require Web. Search sends only your current question to the
    selected provider; weather sends a city explicitly named in that question. The agent cannot send
    Library text, saved locations, or host data as generated search queries. Wikipedia supplies
    encyclopedia snippets; broad/current web search needs the Brave key configured in Web search.
    Weather works without that key.
  </p>
  <p class="setting-caption">
    Stop interrupts model planning and prevents new tools. An in-flight weather/search request can
    take up to its network timeout to finish. Agent mode starts off on each launch and is
    unavailable for image-only models.
  </p>
</template>
