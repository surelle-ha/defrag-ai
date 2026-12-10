import { describe, it, expect } from 'vitest'
import { forkConversation, saveBranch, selectBranch } from '../../app/utils/versions'
import { readConversations, storedConversations, type Conversation } from '../../app/utils/chat'
describe('conversation edits and response versions', () => {
  it('keeps the full original path, forks at the edited user turn, and restores both versions after persistence', () => {
    const c: Conversation = {
      id: 'c',
      title: 'Gravity',
      createdAt: 1,
      messages: [
        { id: 'u1', role: 'user', content: 'What is gravity?' },
        { id: 'a1', role: 'assistant', content: 'Original answer', state: 'complete' },
        { id: 'u2', role: 'user', content: 'More detail' },
        { id: 'a2', role: 'assistant', content: 'Later answer', state: 'complete' },
      ],
    }
    forkConversation(c, 'u1', 'Edited prompt')
    expect(c.messages).toEqual([])
    c.messages.push(
      { id: 'u3', role: 'user', content: 'Explain gravity in one sentence' },
      { id: 'a3', role: 'assistant', content: 'New answer', state: 'complete' },
    )
    saveBranch(c)
    selectBranch(c, 0)
    expect(c.messages.map((m) => m.id)).toEqual(['u1', 'a1', 'u2', 'a2'])
    selectBranch(c, 1)
    expect(c.messages.at(-1)?.content).toBe('New answer')
    const restored = readConversations(JSON.stringify(storedConversations([c])))[0]!
    selectBranch(restored, 0)
    expect(restored.messages.at(-1)?.content).toBe('Later answer')
    selectBranch(restored, 1)
    expect(restored.messages.at(-1)?.content).toBe('New answer')
  })
  it('strips image pixels from every stored branch while preserving references', () => {
    const c: Conversation = {
      id: 'c',
      title: 'image',
      createdAt: 1,
      messages: [
        {
          id: 'u1',
          role: 'user',
          content: 'Image',
          attachments: [
            { id: 'f', name: 'a.jpg', kind: 'image', dataUrl: 'data:image/jpeg;base64,secret' },
          ],
        },
        {
          id: 'a1',
          role: 'assistant',
          content: 'Reply',
          state: 'complete',
          sources: [{ id: 'L1', kind: 'library', title: 'Notes', excerpt: 'Relevant paragraph' }],
        },
      ],
    }
    forkConversation(c, 'u1', 'Edit')
    expect(JSON.stringify(storedConversations([c]))).not.toContain('base64,secret')
    expect(JSON.stringify(storedConversations([c]))).toContain('Relevant paragraph')
  })
})
