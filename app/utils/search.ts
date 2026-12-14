import type { Conversation } from './chat'
import type { Memory } from './memory'
import type { LibraryModel } from './models'
export type SearchKind = 'chat' | 'document' | 'model' | 'memory' | 'setting' | 'action'
export type SearchResult = {
  id: string
  kind: SearchKind
  title: string
  description: string
  keywords?: string
  chatId?: string
  messageId?: string
  version?: number
  documentId?: string
  page?: number
  status?: string
  target?: string
  focusId?: string
  score?: number
}
export const SEARCH_PAGES = [
  {
    target: 'mcp',
    title: 'MCP connections',
    description: 'Connect local and remote Model Context Protocol tools',
    keywords: 'mcp servers stdio http integrations tools',
  },
  {
    target: 'voice',
    title: 'Voice input',
    description: 'Local speech model, microphone dictation and auto-send',
    keywords: 'voice whisper microphone transcription audio speech',
  },
  {
    target: 'agent',
    title: 'Tools & agent',
    description:
      'Current time, JavaScript, Python, Rust, Node.js runtimes, live weather and tool permissions',
    keywords: 'agentic autonomous code execution runtime clock date timezone assert tools steps',
  },
  {
    target: 'models',
    title: 'Models & device',
    description: 'Installed models, downloads, storage and device details',
    keywords: 'model weights gguf cpu ram disk',
  },
  {
    target: 'performance',
    title: 'Performance',
    description: 'GPU acceleration, CPU threads and GPU layers',
    keywords: 'speed hardware accelerate vulkan compute',
  },
  {
    target: 'rag',
    title: 'RAG Engine',
    description: 'Local embeddings, vector index and rebuild controls',
    keywords: 'library documents indexed ingestion search engine',
  },
  {
    target: 'web',
    title: 'Web search',
    description: 'Search provider and API key settings',
    keywords: 'internet online brave wikipedia api key keys',
  },
  {
    target: 'preferences',
    title: 'Preferences',
    description: 'Your name, assistant alias and response preferences',
    keywords: 'personalization identity profile style',
  },
  {
    target: 'memories',
    title: 'Memories',
    description: 'Saved details and memory controls',
    keywords: 'remember facts context pin',
  },
  {
    target: 'window',
    title: 'Window & capture',
    description: 'Capture shield and always-on-top controls',
    keywords: 'privacy recording screenshare hide protected shortcut keyboard keys hotkey',
  },
  {
    target: 'history',
    title: 'Conversations',
    description: 'Conversation history, compaction and clear controls',
    keywords: 'chat messages delete retain archive',
  },
  {
    target: 'about',
    title: 'About',
    description: 'App version, host details and Vue Bits credits',
    keywords: 'help credits components update version',
  },
]
const normalize = (value: string) =>
  value.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase()
export function matchScore(query: string, title: string, body = '') {
  const q = normalize(query.trim()),
    heading = normalize(title),
    text = normalize(body)
  if (!q) return 1
  const words = q.split(/\s+/)
  if (!words.every((word) => heading.includes(word) || text.includes(word))) return 0
  return heading === q
    ? 100
    : heading.startsWith(q)
      ? 85
      : heading.includes(q)
        ? 70
        : text.includes(q)
          ? 50
          : 30
}
export function excerpt(text: string, query: string, length = 145) {
  const plain = text.replace(/\s+/g, ' ').trim()
  const at = normalize(plain).indexOf(normalize(query.trim()))
  const start = at > 45 ? at - 40 : 0
  return (
    (start ? '…' : '') +
    plain.slice(start, start + length) +
    (plain.length > start + length ? '…' : '')
  )
}
export function searchLocal(
  query: string,
  input: {
    conversations: Conversation[]
    memories: Memory[]
    models: LibraryModel[]
    installed: Set<string>
  },
) {
  const results: SearchResult[] = []
  const add = (item: SearchResult, body = '') => {
    const score = matchScore(
      query,
      item.title,
      `${item.description} ${item.keywords || ''} ${body}`,
    )
    if (score) results.push({ ...item, score })
  }
  for (const c of input.conversations) {
    if (!c.messages.length) continue
    if (matchScore(query, c.title) > 0)
      add({
        id: `chat:${c.id}`,
        kind: 'chat',
        title: c.title,
        description: 'Conversation',
        chatId: c.id,
      })
    const seen = new Set<string>()
    const paths = [
      { messages: c.messages, version: c.branches?.length ? c.activeBranch || 0 : undefined },
      ...(c.branches || []).map((b, version) => ({ messages: b.messages, version })),
    ]
    for (const path of paths)
      for (const m of path.messages) {
        if (seen.has(m.id)) continue
        seen.add(m.id)
        if (
          !query.trim() ||
          !matchScore(
            query,
            m.content,
            m.attachments?.map((a) => `${a.name} ${a.text || ''}`).join(' '),
          )
        )
          continue
        add(
          {
            id: `message:${c.id}:${m.id}`,
            kind: 'chat',
            title: c.title,
            description: `${m.role === 'user' ? 'You' : 'Assistant'}${path.version != null ? ` · version ${path.version + 1}` : ''}: ${excerpt([m.content, ...(m.attachments || []).map((a) => `${a.name} ${a.text || ''}`)].join(' '), query)}`,
            chatId: c.id,
            messageId: m.id,
            version: path.version,
          },
          m.content +
            ' ' +
            (m.attachments?.map((a) => `${a.name} ${a.text || ''}`).join(' ') || ''),
        )
      }
  }
  for (const m of input.memories)
    add({
      id: `memory:${m.id}`,
      kind: 'memory',
      title: m.id === 'notebook' ? 'Memory notebook' : m.text,
      description:
        m.id === 'notebook'
          ? excerpt(m.text, query)
          : m.important
            ? 'Pinned memory'
            : 'Saved memory',
      keywords: m.id === 'notebook' ? m.text : undefined,
      target: 'memories',
      focusId: m.id,
    })
  for (const m of input.models)
    add({
      id: `model:${m.id}`,
      kind: 'model',
      title: m.label,
      description: `${input.installed.has(m.id) ? 'Installed' : 'Available to download'} · ${m.sizeLabel}`,
      keywords: `${m.id} ${m.repo} ${m.file} ${m.description || ''}`,
      target: 'models',
      focusId: m.id,
    })
  for (const page of SEARCH_PAGES) add({ id: `setting:${page.target}`, kind: 'setting', ...page })
  for (const item of [
    {
      target: 'new',
      title: 'New conversation',
      description: 'Ctrl N',
      keywords: 'new chat keyboard shortcut keys',
    },
    {
      target: 'library',
      title: 'Open Library',
      description: 'Manage local documents',
      keywords: 'upload files indexed documents',
    },
    {
      target: 'profile',
      title: 'Your profile',
      description: 'Usage, tokens and impact estimates',
      keywords: 'co2 carbon emissions user name statistics',
    },
    {
      target: 'search',
      title: 'Global search',
      description: 'Ctrl K · Escape to close',
      keywords: 'find keyboard shortcut key keys',
    },
    {
      target: 'window',
      title: 'Show / hide window',
      description: 'Ctrl Shift Space',
      keywords: 'keyboard shortcut key keys hotkey tray',
    },
  ])
    add({ id: `action:${item.target}`, kind: 'action', ...item })
  return results.sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 60)
}
