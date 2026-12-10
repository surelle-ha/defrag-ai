<script setup lang="ts">
import Stepper, { Step } from './Stepper.vue'
import type { LibraryModel } from '~/utils/models'
import type { Preferences } from '~/utils/preferences'

const props = defineProps<{
  preferences: Preferences
  selectedModel: string
  remember: boolean
  installed: string[]
  canDownload: boolean
  downloading: boolean
  availableModels: LibraryModel[]
}>()
const emit = defineEmits<{
  complete: [value: Preferences, model: string, remember: boolean, install: boolean]
}>()
const choices = reactive({ assistantName: 'Defrag AI', userName: '', ...props.preferences })
const chosenModel = ref(props.selectedModel)
const keepHistory = ref(props.remember)
const install = ref(true)
const panel = ref<HTMLElement>()
const uses = [
  {
    value: 'general',
    title: 'A little of everything',
    description: 'Everyday questions, plans, and ideas.',
  },
  {
    value: 'writing',
    title: 'Writing & ideas',
    description: 'Find the words and explore new directions.',
  },
  {
    value: 'coding',
    title: 'Code & problem solving',
    description: 'Work through code and technical questions.',
  },
  {
    value: 'learning',
    title: 'Learning & clarity',
    description: 'Understand something new, at your pace.',
  },
] as const
const styles = [
  { value: 'concise', title: 'Keep it brief', description: 'Direct answers with the essentials.' },
  {
    value: 'balanced',
    title: 'A little context',
    description: 'Enough detail to make things clear.',
  },
  { value: 'detailed', title: 'Go deeper', description: 'Thorough explanations and examples.' },
] as const
function focusPanel() {
  nextTick(() =>
    panel.value?.querySelector<HTMLElement>('.stepper__pane:not(.stepper__pane--leaving)')?.focus(),
  )
}
function trapFocus(event: KeyboardEvent) {
  const items = Array.from(
    panel.value?.querySelectorAll<HTMLElement>(
      '.stepper__pane:not(.stepper__pane--leaving) button, .stepper__pane:not(.stepper__pane--leaving) select, .stepper__pane:not(.stepper__pane--leaving) input, .stepper__header button:not(:disabled), .stepper__footer button:not([data-hidden]):not(:disabled)',
    ) || [],
  )
  if (
    event.shiftKey &&
    (document.activeElement === items[0] || !items.includes(document.activeElement as HTMLElement))
  ) {
    event.preventDefault()
    items.at(-1)?.focus()
  } else if (
    !event.shiftKey &&
    (document.activeElement === items.at(-1) ||
      !items.includes(document.activeElement as HTMLElement))
  ) {
    event.preventDefault()
    items[0]?.focus()
  }
}
onMounted(focusPanel)
</script>

<template>
  <div class="onboarding-backdrop">
    <section
      ref="panel"
      class="onboarding"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
      @keydown.tab="trapFocus"
      @keydown.esc.stop
    >
      <header>
        <span class="eyebrow">A LITTLE SPACE THAT FEELS LIKE YOU</span>
        <h2 id="onboarding-title">Welcome to Defrag.</h2>
        <p>A few small choices, then room to think. You can revisit these in Settings.</p>
      </header>
      <Stepper
        :width="560"
        :frame="false"
        linear
        complete-button-text="Open workspace"
        @step-change="focusPanel"
        @final-step-completed="
          emit(
            'complete',
            { ...choices },
            chosenModel,
            keepHistory,
            install && canDownload && !downloading,
          )
        "
      >
        <Step title="Names">
          <h3>Make this space yours.</h3>
          <p class="onboarding-hint">
            Choose what to call your assistant and how it should address you.
          </p>
          <div class="identity-fields">
            <label class="field-label"
              >Assistant name<input
                v-model="choices.assistantName"
                placeholder="Defrag AI"
                maxlength="60" /></label
            ><label class="field-label"
              >Your name <small>(optional)</small
              ><input
                v-model="choices.userName"
                placeholder="What should I call you?"
                maxlength="60"
            /></label>
          </div>
        </Step>
        <Step title="Your space">
          <h3>What brings you here?</h3>
          <p class="onboarding-hint">We’ll use this to guide the assistant’s replies.</p>
          <div class="onboarding-choices" role="group" aria-label="Main use">
            <button
              v-for="use in uses"
              :key="use.value"
              type="button"
              :aria-pressed="choices.useCase === use.value"
              @click="choices.useCase = use.value"
            >
              <strong>{{ use.title }}</strong><span>{{ use.description }}</span>
            </button>
          </div>
        </Step>
        <Step title="Your rhythm">
          <h3>How do you like your answers?</h3>
          <p class="onboarding-hint">Your questions can always ask for more or less detail.</p>
          <div class="onboarding-choices" role="group" aria-label="Answer style">
            <button
              v-for="style in styles"
              :key="style.value"
              type="button"
              :aria-pressed="choices.responseStyle === style.value"
              @click="choices.responseStyle = style.value"
            >
              <strong>{{ style.title }}</strong><span>{{ style.description }}</span>
            </button>
          </div>
        </Step>
        <Step title="Make it local">
          <h3>Your model. Your memory.</h3>
          <p class="onboarding-hint">
            Smaller models are faster on CPU. Larger models give more capable answers.
          </p>
          <label class="onboarding-field" for="starter-model">Choose a local model</label>
          <select id="starter-model" v-model="chosenModel">
            <option v-for="item in availableModels" :key="item.id" :value="item.id">
              {{ item.label }} · {{ item.sizeLabel
              }}{{ installed.includes(item.id) ? ' · Installed' : '' }}
            </option>
          </select>
          <label
            v-if="!installed.includes(chosenModel) && canDownload && !downloading"
            class="onboarding-check"
          >
            <input v-model="install" type="checkbox" /> Download this model when I open my workspace
          </label>
          <p v-else-if="!installed.includes(chosenModel)" class="onboarding-hint">
            Download your choice from Settings in the desktop app when the runtime is ready.
          </p>
          <label class="onboarding-check"
            ><input v-model="keepHistory" type="checkbox" /> Remember conversations on this
            device</label
          >
          <p class="onboarding-hint">
            Off by default: chats stay in memory. If enabled, history is saved unencrypted for this
            Windows user. Preferences are saved separately.
          </p>
        </Step>
      </Stepper>
    </section>
  </div>
</template>
