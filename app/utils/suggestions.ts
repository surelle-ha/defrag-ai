export type PromptSuggestion = { title: string; prompt: string; category: string }
const learning = [
  'binary search',
  'how batteries work',
  'probability',
  'the water cycle',
  'public-key encryption',
  'musical rhythm',
  'compound interest',
  'how compilers work',
  'the scientific method',
  'memory in computers',
  'the history of printing',
  'why seasons change',
  'how DNS works',
  'the difference between correlation and causation',
  'how satellites stay in orbit',
  'logical fallacies',
  'the basics of color theory',
  'how a bicycle changes gears',
  'how databases use indexes',
  'the Feynman learning technique',
  'how sound travels',
  'the basics of typography',
  'sorting algorithms',
  'how solar panels work',
]
const writing = [
  'a project update',
  'a meeting agenda',
  'a product description',
  'a thank-you note',
  'a short biography',
  'a friendly follow-up',
  'a concise bug report',
  'an event invitation',
  'a job application introduction',
  'a presentation opening',
  'a clear README',
  'a customer support reply',
  'a release announcement',
  'an interview introduction',
  'a constructive feedback message',
  'an article outline',
  'a study reflection',
  'a proposal summary',
  'a workshop description',
  'an onboarding checklist',
]
const code = [
  'a command-line timer',
  'a word-frequency counter',
  'a CSV summary',
  'a filename validator',
  'a unit converter',
  'a random password generator',
  'a JSON formatter',
  'a small text search function',
  'a binary search function',
  'a testable date parser',
  'a Markdown table generator',
  'a duplicate-line finder',
  'a simple HTTP client',
  'a file-size formatter',
  'a sorting benchmark',
  'a prime-number generator',
  'a string similarity function',
  'a directory tree printer',
  'a number guessing game',
  'a reusable debounce function',
  'a bounded retry helper',
  'a log line parser',
  'a queue implementation',
  'a small task scheduler',
]
const planning = [
  'a weekend creative project',
  'a beginner learning plan',
  'a focused work session',
  'a reading habit',
  'a weekly review',
  'an accessible slide presentation',
  'a personal knowledge notebook',
  'a small home organization project',
  'a practice interview',
  'a coding study group',
  'a short story',
  'a product prototype',
  'a project retrospective',
  'a language practice routine',
  'a portfolio project',
  'a community workshop',
  'a digital decluttering session',
  'a simple exercise in design',
  'a brainstorming session',
  'a research outline',
  'a team handoff',
  'a feature launch checklist',
  'a daily reflection habit',
  'a skill-building challenge',
]
const bank: PromptSuggestion[] = [
  ...learning.map((topic) => ({
    title: `Explain ${topic}`,
    category: 'Learn',
    prompt: `Explain ${topic} in plain language, give a concrete example, and ask one question to check my understanding.`,
  })),
  ...writing.map((kind) => ({
    title: `Draft ${kind}`,
    category: 'Write',
    prompt: `Help me draft ${kind}. Ask for the audience, key details and tone you need, then write a concise first version.`,
  })),
  ...code.map((project) => ({
    title: `Build ${project}`,
    category: 'Code',
    prompt: `Help me build ${project}. Ask which programming language I prefer, use standard libraries where practical, and explain how to test it.`,
  })),
  ...planning.map((topic) => ({
    title: `Plan ${topic}`,
    category: 'Plan',
    prompt: `Help me plan ${topic}. Start by asking about my goal and constraints, then suggest a manageable sequence of steps.`,
  })),
]
export function promptSuggestions(
  options: { images?: boolean; documents?: boolean; library?: boolean; mcp?: boolean },
  seed: number,
  count = 4,
) {
  const pool = [...bank]
  if (options.images)
    pool.push({
      title: 'Understand an image',
      category: 'Images',
      prompt:
        'I will attach an image. Describe what you can see, distinguish observations from guesses, and help me explore the details.',
    })
  if (options.documents)
    pool.push({
      title: 'Turn a document into notes',
      category: 'Documents',
      prompt:
        'I will attach a document. Summarize the main points, list open questions, and preserve the important details.',
    })
  if (options.library)
    pool.push({
      title: 'Explore my Library',
      category: 'Library',
      prompt:
        'Search my Library for useful passages related to the topic I give you. Cite the relevant documents and separate their contents from your own explanation.',
    })
  if (options.mcp)
    pool.push({
      title: 'Explore connected tools',
      category: 'Connections',
      prompt:
        'Which of my connected MCP tools could help with my work? Explain their capabilities before taking any action.',
    })
  let state = seed >>> 0
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j]!, pool[i]!]
  }
  const result: PromptSuggestion[] = [],
    seen = new Set<string>()
  for (const item of pool) {
    if (seen.has(item.category)) continue
    seen.add(item.category)
    result.push(item)
    if (result.length === count) break
  }
  return result
}
export const suggestionCount = bank.length
