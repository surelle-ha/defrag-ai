import { estimatedTokens, type Conversation, type Message } from './chat'
import { annotationContext } from './annotations'

export type ConversationSummary = { text: string; throughId: string; updatedAt: number }
export type ConversationOptions = {
  autoCompact: boolean
  autoSaveMemories: boolean
  memoryProfile: 'compact' | 'balanced' | 'expanded'
}
export const DEFAULT_CONVERSATION_OPTIONS: ConversationOptions = {
  autoCompact: true,
  autoSaveMemories: true,
  memoryProfile: 'balanced',
}
export function readConversationOptions(value: string | null): ConversationOptions {
  try {
    const data = JSON.parse(value || '{}')
    return {
      autoCompact: typeof data.autoCompact === 'boolean' ? data.autoCompact : true,
      autoSaveMemories: typeof data.autoSaveMemories === 'boolean' ? data.autoSaveMemories : true,
      memoryProfile: ['compact', 'balanced', 'expanded'].includes(data.memoryProfile)
        ? data.memoryProfile
        : 'balanced',
    }
  } catch {
    return { ...DEFAULT_CONVERSATION_OPTIONS }
  }
}

export function afterSummary(messages: Message[], summary?: ConversationSummary) {
  const boundary = summary ? messages.findIndex((m) => m.id === summary.throughId) : -1
  return boundary >= 0 ? messages.slice(boundary + 1) : messages
}

export function compactionPlan(conversation: Conversation, pending: Message, contextSize: number) {
  const remaining = afterSummary(conversation.messages, conversation.summary).filter(
    (m) => m.role === 'user' || m.state === 'complete',
  )
  const weight =
    remaining.reduce(
      (n, m) =>
        n +
        estimatedTokens(m.content + annotationContext(m.annotations)) +
        (m.attachments || []).reduce(
          (total, a) => total + (a.kind === 'image' ? 1024 : estimatedTokens(a.text || '')),
          0,
        ),
      0,
    ) +
    estimatedTokens(pending.content) +
    (pending.attachments || []).reduce(
      (n, a) => n + (a.kind === 'image' ? 1024 : estimatedTokens(a.text || '')),
      0,
    )
  if (remaining.length < 6 || weight < (contextSize - 1536) * 0.65) return null
  // Preserve the two newest full user turns. Original messages stay visible in the UI.
  const userIndexes = remaining.flatMap((m, i) => (m.role === 'user' ? [i] : []))
  const boundary = userIndexes.at(-2) || 0
  const older = remaining.slice(0, boundary)
  if (!older.length) return null
  const perMessage = Math.max(
    80,
    Math.floor(Math.min(9000, (contextSize - 1800) * 2) / older.length),
  )
  const excerpt = (text: string, cap: number) =>
    text.length <= cap
      ? text
      : `${text.slice(0, Math.floor(cap * 0.6))}\n[…excerpt…]\n${text.slice(-Math.floor(cap * 0.4))}`
  const transcript = older
    .map(
      (m) =>
        `${m.role}: ${excerpt(m.content + annotationContext(m.annotations) + (m.attachments || []).map((a) => (a.text ? `\n${a.name}: ${a.text}` : `\n[Image: ${a.name}]`)).join(''), perMessage)}`,
    )
    .join('\n\n')
  return {
    throughId: older.at(-1)!.id,
    transcript: `${conversation.summary?.text ? `Previous notes:\n${excerpt(conversation.summary.text, 1600)}\n\n` : ''}${transcript}`,
  }
}

export function fallbackSummary(transcript: string) {
  // A bounded extractive fallback if local summarization fails or only a vision model is active.
  const lines = transcript.split('\n').filter((line) => line.trim())
  return lines
    .map((line) => line.slice(0, Math.max(32, Math.floor(1400 / lines.length))))
    .join('\n')
    .slice(0, 1600)
}
