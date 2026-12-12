// Ambient progress copy, not a transcript of model reasoning or claims that tools ran.
const actions = [
  'Gathering',
  'Untangling',
  'Exploring',
  'Following',
  'Tracing',
  'Connecting',
  'Considering',
  'Arranging',
  'Revisiting',
  'Weighing',
  'Examining',
  'Refining',
  'Sorting through',
  'Looking at',
  'Making sense of',
  'Working through',
  'Taking a closer look at',
  'Bringing together',
  'Finding a path through',
  'Turning over',
  'Drawing together',
  'Shaping',
  'Putting together',
  'Reflecting on',
]
const subjects = [
  'the threads',
  'the details',
  'the possibilities',
  'the pieces',
  'the connections',
  'the bigger picture',
  'a few different angles',
  'the context',
  'the useful bits',
  'the moving parts',
  'the ideas',
  'the next steps',
  'the subtle points',
  'the question',
  'the important parts',
  'the outline',
]
export const THINKING_LABELS = actions.flatMap((action) =>
  subjects.map((subject) => `${action} ${subject}…`),
)
let remaining: string[] = []
let last = ''
export function nextThinkingLabel() {
  if (!remaining.length) {
    remaining = [...THINKING_LABELS]
    for (let i = remaining.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[remaining[i], remaining[j]] = [remaining[j]!, remaining[i]!]
    }
    if (remaining.at(-1) === last)
      [remaining[0], remaining[remaining.length - 1]] = [remaining.at(-1)!, remaining[0]!]
  }
  last = remaining.pop()!
  return last
}
