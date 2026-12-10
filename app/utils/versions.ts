import type { Conversation, Message } from './chat'
import type { ConversationSummary } from './conversation'
export type Branch = {
  id: string
  label: string
  messages: Message[]
  summary?: ConversationSummary
}
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value))
export function saveBranch(c: Conversation) {
  if (c.branches?.length) {
    const index = c.activeBranch || 0
    const branch = c.branches[index]
    if (branch) {
      branch.messages = clone(c.messages)
      branch.summary = c.summary ? clone(c.summary) : undefined
    }
  }
}
export function forkConversation(c: Conversation, messageId: string, label: string) {
  const index = c.messages.findIndex((m) => m.id === messageId)
  if (index < 0) throw new Error('Message no longer exists.')
  if ((c.branches?.length || 0) >= 20)
    throw new Error('This chat has 20 versions. Start a new conversation for more edits.')
  if (!c.branches?.length)
    c.branches = [
      {
        id: crypto.randomUUID(),
        label: 'Original',
        messages: clone(c.messages),
        summary: c.summary ? clone(c.summary) : undefined,
      },
    ]
  saveBranch(c)
  c.messages = clone(c.messages.slice(0, index))
  c.summary = undefined
  c.branches.push({ id: crypto.randomUUID(), label, messages: clone(c.messages) })
  c.activeBranch = c.branches.length - 1
}
export function selectBranch(c: Conversation, index: number) {
  const branch = c.branches?.[index]
  if (!branch || index === (c.activeBranch || 0)) return
  saveBranch(c)
  c.messages = clone(branch.messages)
  c.summary = branch.summary ? clone(branch.summary) : undefined
  c.activeBranch = index
}
