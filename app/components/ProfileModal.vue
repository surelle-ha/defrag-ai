<script setup lang="ts">
import {
  X,
  UserRound,
  MessageSquare,
  Sparkles,
  Coins,
  BookOpen,
  Brain,
  Download,
  Leaf,
  ArrowUpRight,
  SlidersHorizontal,
} from '@lucide/vue'
import { invoke, isTauri } from '@tauri-apps/api/core'
import type { useDefrag } from '~/composables/useDefrag'
import { estimateImpact, readImpact, DEFAULT_IMPACT } from '~/utils/usage'
const props = defineProps<{ state: ReturnType<typeof useDefrag> }>()
const emit = defineEmits<{ close: [] }>()
const { preferences, conversations, memories, models, device } = props.state
const { stats, error, assumptions } = props.state.usage
const showAssumptions = ref(false)
const editIdentity = ref(false)
const identity = reactive({
  userName: preferences.value.userName || '',
  assistantName: preferences.value.assistantName || 'Defrag AI',
})
function saveIdentity() {
  props.state.savePreferences({
    ...preferences.value,
    userName: identity.userName.trim().slice(0, 60),
    assistantName: identity.assistantName.trim().slice(0, 60) || 'Defrag AI',
  })
  editIdentity.value = false
}
const panel = ref<HTMLElement>()
const first = ref<HTMLButtonElement>()
const impact = computed(() => (stats.value ? estimateImpact(stats.value, assumptions.value) : null))
const count = (n: number | undefined) => (n == null ? '—' : new Intl.NumberFormat().format(n))
const number = (n: number) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 }).format(n)
const stored = computed(() => conversations.value.filter((c) => c.messages.length).length)
const metrics = computed(() => [
  { label: 'Lifetime chats', value: count(stats.value?.chats), icon: MessageSquare },
  { label: 'Messages sent', value: count(stats.value?.userMessages), icon: UserRound },
  { label: 'Assistant replies', value: count(stats.value?.assistantReplies), icon: Sparkles },
  { label: 'Tokens generated', value: count(stats.value?.generatedTokens), icon: Coins },
  { label: 'Conversations here', value: count(stored.value), icon: BookOpen },
  { label: 'Memory notebook', value: count(memories.value.length), icon: Brain },
  { label: 'Downloaded models', value: count(models.value.length), icon: Download },
  {
    label: 'Library documents',
    value: count(props.state.rag.status.value?.documents.length),
    icon: BookOpen,
  },
])
function saveAssumption(key: keyof typeof DEFAULT_IMPACT, event: Event) {
  const value = Number((event.target as HTMLInputElement).value)
  const next = { ...assumptions.value, [key]: value }
  assumptions.value = readImpact(JSON.stringify(next))
}
function trap(event: KeyboardEvent) {
  const nodes = Array.from(
    panel.value?.querySelectorAll<HTMLElement>('button:not(:disabled),input,select,a[href]') || [],
  )
  if (event.shiftKey && document.activeElement === nodes[0]) {
    event.preventDefault()
    nodes.at(-1)?.focus()
  } else if (!event.shiftKey && document.activeElement === nodes.at(-1)) {
    event.preventDefault()
    nodes[0]?.focus()
  }
}
async function reference() {
  const url = 'https://openai.com/index/how-much-water-and-electricity-does-ai-use/'
  if (isTauri()) await invoke('open_reference', { url })
  else window.open(url, '_blank', 'noopener,noreferrer')
}
let previous: HTMLElement | null = null
onMounted(() => {
  previous = document.activeElement as HTMLElement
  first.value?.focus()
  void props.state.usage.sync(conversations.value)
  void props.state.rag.refresh()
})
onUnmounted(() => previous?.isConnected && previous.focus())
</script>
<template>
  <div class="profile-backdrop" @click.self="emit('close')" @keydown.esc.stop="emit('close')">
    <section
      ref="panel"
      class="profile-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-title"
      @keydown.tab="trap"
    >
      <header class="profile-header">
        <div>
          <h2 id="profile-title">Your profile</h2>
        </div>
        <button ref="first" class="icon-button" aria-label="Close profile" @click="emit('close')">
          <X :size="18" />
        </button>
      </header>
      <div class="profile-content">
        <SpotlightCard
          class="profile-card"
          spotlight-color="#ffffff"
          :intensity="0.08"
          :spotlight-size="420"
        >
          <div class="profile-identity">
            <div class="profile-avatar">
              {{ (preferences.userName || 'You').charAt(0).toUpperCase() }}
            </div>
            <div>
              <h3>{{ preferences.userName || 'Your own space' }}</h3>
              <p>Your assistant is {{ preferences.assistantName || 'Defrag AI' }}.</p>
              <span
                >{{ device?.class || 'Local' }} workspace ·
                {{ preferences.responseStyle }} replies</span
              >
            </div>
            <button class="secondary-button" @click="editIdentity = !editIdentity">
              Edit profile <ArrowUpRight :size="13" />
            </button>
          </div>
          <form v-if="editIdentity" class="profile-identity-edit" @submit.prevent="saveIdentity">
            <label class="field-label"
              >Your name<input
                v-model="identity.userName"
                maxlength="60"
                placeholder="Optional" /></label
            ><label class="field-label"
              >Assistant name<input
                v-model="identity.assistantName"
                maxlength="60"
                placeholder="Defrag AI"
            /></label>
            <div>
              <button type="button" class="secondary-button" @click="editIdentity = false">
                Cancel</button
              ><button type="submit" class="primary-button">Save profile</button>
            </div>
          </form>
          <div class="profile-dashboard">
            <div class="profile-usage">
              <div class="profile-section-heading">
                <h3>Usage</h3>
                <button
                  class="icon-button"
                  title="Refresh usage"
                  aria-label="Refresh usage"
                  @click="state.usage.sync(conversations)"
                >
                  <SlidersHorizontal :size="14" />
                </button>
              </div>
              <p v-if="error" class="error-message" role="alert">{{ error }}</p>
              <div class="profile-metrics">
                <div v-for="metric in metrics" :key="metric.label" class="profile-metric">
                  <component :is="metric.icon" :size="16" :stroke-width="1.4" /><strong>{{
                    metric.value
                  }}</strong
                  ><span>{{ metric.label }}</span>
                </div>
              </div>
              <p class="profile-footnote">
                Chat and reply counts include available history and are retained when conversations
                are deleted. Runtime token totals start with this update, including titles, tool
                planning, memory, and compaction requests.<span v-if="stats?.unreportedRequests">
                  {{ count(stats.unreportedRequests) }} requests did not report a final token
                  count.</span
                ><span v-if="stats">
                  Tracking since {{ new Date(stats.started).toLocaleDateString() }}.</span
                >
              </p>
            </div>
            <div class="profile-impact">
              <div class="impact-heading">
                <Leaf :size="18" :stroke-width="1.3" />
                <h3>Impact</h3>
                <span class="estimate-badge">ESTIMATE</span>
              </div>
              <div class="impact-number">
                <strong
                  >{{ impact ? number(impact.avoidedGrams) : '—' }}<small>g CO₂e</small></strong
                ><span>scenario difference vs cloud</span>
              </div>
              <p class="impact-explanation">
                {{
                  impact && impact.avoidedGrams < 0
                    ? 'The local estimate is higher with these assumptions. A negative value means additional emissions.'
                    : 'Compare an assumed local power draw with a cloud query scenario. Neither value is a device measurement.'
                }}
              </p>
              <div class="impact-comparison">
                <div>
                  <span>Local estimate</span
                  ><strong>{{ impact ? number(impact.localGrams) : '—' }} g CO₂e</strong
                  ><small>{{ impact ? number(impact.localWh) : '—' }} Wh</small>
                </div>
                <span class="impact-vs">vs</span>
                <div>
                  <span>Cloud baseline</span
                  ><strong>{{ impact ? number(impact.cloudGrams) : '—' }} g CO₂e</strong
                  ><small>{{ impact ? number(impact.cloudWh) : '—' }} Wh</small>
                </div>
              </div>
              <button
                class="impact-assumptions-button"
                :aria-expanded="showAssumptions"
                @click="showAssumptions = !showAssumptions"
              >
                <SlidersHorizontal :size="13" /> Assumptions &amp; methodology
              </button>
              <div v-if="showAssumptions" class="impact-assumptions">
                <label class="field-label"
                  >Cloud scenario
                  <select
                    :value="String(assumptions.cloudWhPerRequest)"
                    @change="saveAssumption('cloudWhPerRequest', $event)"
                  >
                    <option value="2.9">Average query � 2.9 Wh</option>
                    <option value="0.33">Median query � 0.33 Wh</option>
                    <option value="2.7">90th percentile � 2.7 Wh</option>
                    <option
                      v-if="![2.9, 0.33, 2.7].includes(assumptions.cloudWhPerRequest)"
                      :value="String(assumptions.cloudWhPerRequest)"
                    >
                      Custom
                    </option>
                  </select>
                </label>
                <p>
                  Aggregate totals use the published average by default. The median describes a
                  typical query and is a separate scenario.
                </p>
                <div class="impact-inputs">
                  <label class="field-label"
                    >Additional AI power above idle (W)<input
                      type="number"
                      min="0"
                      max="2000"
                      :value="assumptions.localWatts"
                      @change="saveAssumption('localWatts', $event)" /></label
                  ><label class="field-label"
                    >Local electricity (g CO₂e/kWh)<input
                      type="number"
                      min="0"
                      max="2000"
                      :value="assumptions.localGrid"
                      @change="saveAssumption('localGrid', $event)" /></label
                  ><label class="field-label"
                    >Cloud energy per request (Wh)<input
                      type="number"
                      min="0"
                      max="1000"
                      step="0.01"
                      :value="assumptions.cloudWhPerRequest"
                      @change="saveAssumption('cloudWhPerRequest', $event)" /></label
                  ><label class="field-label"
                    >Cloud electricity (g CO₂e/kWh)<input
                      type="number"
                      min="0"
                      max="2000"
                      :value="assumptions.cloudGrid"
                      @change="saveAssumption('cloudGrid', $event)"
                  /></label>
                </div>
                <p>
                  Local Wh = recorded model-request wall time in seconds × assumed device watts ÷
                  3,600. Cloud Wh = tracked query turns × energy per query (including agent steps).
                  Each is multiplied by its electricity intensity ÷ 1,000 to obtain grams CO₂e.
                </p>
                <p>
                  45 W and 400 g/kWh are editable scenario assumptions, not device or grid
                  measurements. The 2.9 Wh default uses OpenAI’s published average for July 2026;
                  0.33 Wh is the median scenario. Query size, models and hardware differ. This
                  comparison excludes unrecorded work, document indexing, downloads, idle time,
                  training and manufacturing.
                </p>
                <p v-if="impact?.breakEvenSeconds != null">
                  Energy break-even in this scenario: {{ number(impact.breakEvenSeconds) }} local
                  seconds per query. Recorded total: {{ impact.queries }} queries. Model loading and
                  internal planning are included in local request time; tools, indexing,
                  transcription, downloads and idle power are not metered.
                </p>
                <div class="impact-assumption-actions">
                  <button class="secondary-button" @click="reference">
                    Cloud baseline source <ArrowUpRight :size="12" /></button
                  ><button class="secondary-button" @click="assumptions = { ...DEFAULT_IMPACT }">
                    Reset assumptions
                  </button>
                </div>
              </div>
            </div>
          </div>
        </SpotlightCard>
      </div>
    </section>
  </div>
</template>
