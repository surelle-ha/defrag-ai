import type { Conversation } from './chat'
export function titleDue(conversation: Conversation) {
  const count = conversation.messages.filter((m) => m.role === 'user').length
  return (
    conversation.titleOrigin !== 'manual' &&
    (!conversation.titleUserCount || (count >= 3 && count - conversation.titleUserCount >= 2))
  )
}
export function parseTitle(raw: string) {
  try {
    const data = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1))
    if (typeof data.title !== 'string') return null
    const title = data.title
      .replace(/<[^>]*>|[\r\n`#*]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^["“]+|["”]+$/g, '')
      .trim()
    if (
      title.length < 3 ||
      title.length > 64 ||
      title.split(' ').length > 10 ||
      /^(?:new conversation|untitled|title)$/i.test(title) ||
      /[A-Za-z0-9_-]{30,}/.test(title)
    )
      return null
    return title
  } catch {
    return null
  }
}
export function titleMessages(conversation: Conversation) {
  return [
    {
      role: 'system',
      content:
        'Name this conversation with a concise specific title of 3 to 7 words, at most 64 characters. Reflect the actual topic and recent direction. Do not answer the conversation. Do not include secrets, keys, raw identifiers, dates, or generic greetings. Return ONLY JSON: {"title":"Short topic title"}.',
    },
    {
      role: 'user',
      content: JSON.stringify({
        previousTitle: conversation.title,
        firstQuestion: conversation.messages.find((m) => m.role === 'user')?.content.slice(0, 350),
        recent: conversation.messages
          .filter((m) => m.role === 'user' || m.state === 'complete')
          .slice(-6)
          .map((m) => ({ role: m.role, text: m.content.slice(0, 400) })),
      }),
    },
  ]
}
