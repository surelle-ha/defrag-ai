import { describe, expect, it } from 'vitest'
import { contextMessages, conversationTitle, readConversations } from '../../app/utils/chat'

describe('conversation boundaries', () => {
  it('omits interrupted assistant output from later context', () => {
    const result = contextMessages([
      { id: '1', role: 'user', content: 'Hello', state: 'complete' },
      { id: '2', role: 'assistant', content: 'unfinished', state: 'error' },
      { id: '3', role: 'assistant', content: 'Good morning', state: 'complete' },
    ])
    expect(result.map((m) => m.content)).not.toContain('unfinished')
    expect(result.at(-1)).toEqual({ role: 'assistant', content: 'Good morning' })
  })
  it('rejects corrupt persisted data and recovers interrupted conversations', () => {
    expect(readConversations('oops')).toEqual([])
    expect(readConversations('{"id":1}')).toEqual([])
    expect(readConversations('[{"id":"x","title":"x","messages":[null]}]')).toEqual([])
    const restored = readConversations(
      JSON.stringify([
        {
          id: 'a',
          title: 'A',
          createdAt: 1,
          messages: [{ id: 'b', role: 'assistant', content: 'part', state: 'streaming' }],
        },
      ]),
    )
    expect(restored[0]?.messages[0]?.state).toBe('stopped')
  })
  it('normalizes a compact conversation title', () => {
    expect(conversationTitle('  hello\nworld  ')).toBe('hello world')
    expect(conversationTitle('x'.repeat(80))).toHaveLength(42)
  })
})
