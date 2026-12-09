export type Message = {
  id: string
  role: 'user' | 'assistant'
  content: string
  state?: 'streaming' | 'complete' | 'stopped' | 'error'
}
export type Conversation = { id: string; title: string; createdAt: number; messages: Message[] }
export const SYSTEM_PROMPT =
  'You are Defrag AI, a thoughtful and practical local desktop assistant. Answer clearly, use Markdown when useful, and be honest about uncertainty. You have no screen, file, microphone, or web access. Never claim to have performed actions outside this conversation.'

export function contextMessages(messages: Message[]) {
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    ...messages
      .filter((m) => m.content && (m.role === 'user' || m.state === 'complete'))
      .map(({ role, content }) => ({ role, content })),
  ]
}

export function readConversations(value: string | null): Conversation[] {
  try {
    const data: unknown = JSON.parse(value || '[]')
    if (!Array.isArray(data)) return []
    return data
      .filter(
        (c): c is Conversation =>
          typeof c?.id === 'string' &&
          typeof c.title === 'string' &&
          typeof c.createdAt === 'number' &&
          Array.isArray(c.messages) &&
          c.messages.every(
            (m: Message) =>
              typeof m?.id === 'string' &&
              ['user', 'assistant'].includes(m.role) &&
              typeof m.content === 'string',
          ),
      )
      .map((c) => ({
        ...c,
        messages: c.messages.map((m: Message) => ({
          ...m,
          state: m.state === 'streaming' ? 'stopped' : m.state,
        })),
      }))
  } catch {
    return []
  }
}

export function conversationTitle(text: string) {
  return text.replace(/\s+/g, ' ').trim().slice(0, 42) || 'New conversation'
}
