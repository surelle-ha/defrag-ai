import { describe, expect, it } from 'vitest'
import { memoryContext, readMemories, rememberRequest, type Memory } from '../../app/utils/memory'
import {
  contextMessages,
  estimatedTokens,
  storedConversations,
  type Message,
} from '../../app/utils/chat'

const memory = (text: string, important = false, updatedAt = 1): Memory => ({
  id: text,
  text,
  important,
  createdAt: updatedAt,
  updatedAt,
})
describe('persistent memory boundaries', () => {
  it('saves only explicit remember requests', () => {
    expect(rememberRequest('Remember that my name is Harold')).toBe('my name is Harold')
    expect(rememberRequest('/remember I prefer concise answers')).toBe('I prefer concise answers')
    expect(rememberRequest('My name is Harold')).toBeNull()
    expect(rememberRequest('What do you remember about me?')).toBeNull()
  })
  it('prioritizes pinned facts, then newer entries within a strict budget', () => {
    const context = memoryContext(
      [memory('older', false, 1), memory('newer', false, 2), memory('name', true, 0)],
      17,
    )
    expect(context).toContain('- name')
    expect(context).toContain('- newer')
    expect(context).not.toContain('- older')
    expect(memoryContext([memory('x'.repeat(240))], 10)).toBe('')
  })
  it('rejects corrupt storage and bounds restored records', () => {
    expect(readMemories('broken')).toEqual([])
    expect(readMemories('[null, {}]')).toEqual([])
    expect(
      readMemories(JSON.stringify(Array.from({ length: 60 }, (_, i) => memory(String(i))))),
    ).toHaveLength(50)
    expect(readMemories(JSON.stringify([memory('x'.repeat(241))]))).toEqual([])
  })
})

describe('bounded conversation and attachment context', () => {
  it('drops oldest complete turns while keeping the latest user message', () => {
    const messages: Message[] = []
    for (let i = 0; i < 20; i++)
      messages.push(
        { id: String(i), role: 'user', content: `Turn ${i}: ${'a'.repeat(200)}` },
        { id: `a${i}`, role: 'assistant', content: 'b'.repeat(200), state: 'complete' },
      )
    messages.push({ id: 'latest', role: 'user', content: 'Current question' })
    const result = contextMessages(messages, undefined, [], 2048)
    expect(result[1]?.role).toBe('user')
    expect(result.at(-1)?.content).toBe('Current question')
    expect(result.map((m) => m.content).join('')).not.toContain('Turn 0:')
    expect(result.reduce((n, m) => n + estimatedTokens(m.content), 0) + 1024).toBeLessThanOrEqual(
      2048,
    )
  })
  it('rejects oversized current input instead of silently trimming it', () => {
    expect(() =>
      contextMessages([{ id: 'x', role: 'user', content: 'x'.repeat(12000) }], undefined, [], 2048),
    ).toThrow('too long')
  })
  it('includes document text and passes images only to vision models', () => {
    const messages: Message[] = [
      {
        id: 'x',
        role: 'user',
        content: 'Summarize',
        attachments: [
          { id: 'a', kind: 'document', name: 'note.txt', text: 'Project code is BLUE' },
          { id: 'b', kind: 'image', name: 'image.jpg', dataUrl: 'data:image/jpeg;base64,YQ==' },
        ],
      },
    ]
    expect(contextMessages(messages).at(-1)?.content).toContain('Project code is BLUE')
    expect(contextMessages(messages, undefined, [], 8192, true).at(-1)?.content).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'image_url' })]),
    )
    expect(
      JSON.stringify(storedConversations([{ id: 'c', title: 'A', createdAt: 1, messages }])),
    ).not.toContain('base64')
  })
})
