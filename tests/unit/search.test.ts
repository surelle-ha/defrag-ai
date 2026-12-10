import { describe, it, expect } from 'vitest'
import { searchLocal, matchScore } from '../../app/utils/search'
import { modelLibrary } from '../../app/utils/models'
import type { Conversation } from '../../app/utils/chat'
const conversation: Conversation = {
  id: 'c',
  title: 'Orbital work',
  createdAt: 1,
  messages: [
    { id: 'u2', role: 'user', content: 'Use the current plan' },
    { id: 'a2', role: 'assistant', content: 'Current response', state: 'complete' },
  ],
  activeBranch: 1,
  branches: [
    {
      id: 'b0',
      label: 'Original',
      messages: [
        { id: 'u1', role: 'user', content: 'The launch keyword is NEBULA-42' },
        { id: 'a1', role: 'assistant', content: 'Original reply', state: 'complete' },
      ],
    },
    {
      id: 'b1',
      label: 'Edit',
      messages: [
        { id: 'u2', role: 'user', content: 'Use the current plan' },
        { id: 'a2', role: 'assistant', content: 'Current response', state: 'complete' },
      ],
    },
  ],
}
const input = {
  conversations: [conversation],
  memories: [
    { id: 'm', text: 'I prefer charcoal interfaces', createdAt: 1, updatedAt: 1, important: true },
  ],
  models: modelLibrary,
  installed: new Set(['qwen3:1.7b']),
}
describe('global workspace search', () => {
  it('finds archived message versions and preserves their navigation target', () => {
    const result = searchLocal('NEBULA-42', input).find((r) => r.messageId === 'u1')
    expect(result?.chatId).toBe('c')
    expect(result?.version).toBe(0)
  })
  it('deduplicates shared message IDs across current and saved branches', () => {
    expect(searchLocal('current response', input).filter((r) => r.messageId === 'a2')).toHaveLength(
      1,
    )
  })
  it('finds model IDs, memories and API-key settings without reading credentials', () => {
    expect(
      searchLocal('qwen3:1.7b', input).some(
        (r) => r.kind === 'model' && r.description.startsWith('Installed'),
      ),
    ).toBe(true)
    expect(searchLocal('charcoal', input).some((r) => r.focusId === 'm')).toBe(true)
    expect(searchLocal('api key', input).some((r) => r.target === 'web')).toBe(true)
    expect(searchLocal('keys', input).some((r) => r.kind === 'action')).toBe(true)
  })
  it('matches all words across title and content and handles accents and literal punctuation', () => {
    expect(matchScore('cafe orbit', 'Café notes', 'orbital science')).toBeGreaterThan(0)
    expect(matchScore('missing orbit', 'Café notes', 'orbital science')).toBe(0)
    expect(() => searchLocal('[.*', input)).not.toThrow()
  })
})
