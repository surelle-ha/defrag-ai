import { describe, expect, it } from 'vitest'
import {
  automaticMemories,
  memoryBudget,
  memoryContext,
  memoryIdentity,
  suggestedMemories,
  memorySource,
  type Memory,
} from '../../app/utils/memory'
import {
  compactionPlan,
  readConversationOptions,
  fallbackSummary,
} from '../../app/utils/conversation'
import {
  contextMessages,
  readConversations,
  type Conversation,
  type Message,
} from '../../app/utils/chat'

const messages = Array.from({ length: 12 }, (_, i): Message => ({
  id: String(i),
  role: i % 2 ? 'assistant' : 'user',
  content: `${i === 0 ? 'Project codename is ORCHID.' : 'Continue the project.'} ${'detail '.repeat(210)}`,
  state: 'complete',
}))
describe('conversation options and compaction', () => {
  it('migrates existing installs and rejects invalid profiles', () => {
    expect(readConversationOptions(null)).toEqual({
      autoCompact: true,
      autoSaveMemories: true,
      memoryProfile: 'balanced',
    })
    expect(
      readConversationOptions(
        '{"autoCompact":false,"autoSaveMemories":true,"memoryProfile":"expanded"}',
      ),
    ).toEqual({ autoCompact: false, autoSaveMemories: true, memoryProfile: 'expanded' })
    expect(readConversationOptions('{"memoryProfile":"unlimited"}').memoryProfile).toBe('balanced')
  })
  it('plans a bounded summary of older turns and retains the newest two', () => {
    const conversation: Conversation = { id: 'c', title: 'Project', createdAt: 1, messages }
    const plan = compactionPlan(
      conversation,
      { id: 'new', role: 'user', content: 'What next?' },
      8192,
    )!
    expect(plan).not.toBeNull()
    expect(plan.throughId).toBe('7')
    expect(plan.transcript).toContain('ORCHID')
    expect(plan.transcript.length).toBeLessThan(10000)
    expect(fallbackSummary(plan.transcript).length).toBeLessThanOrEqual(1600)
    expect(
      compactionPlan(
        {
          ...conversation,
          messages: messages.slice(0, 2).map((m) => ({ ...m, content: 'short' })),
        },
        { id: 'new', role: 'user', content: 'Hello' },
        8192,
      ),
    ).toBeNull()
  })
  it('injects a saved summary once and uses only uncovered turns', () => {
    const summary = { text: 'Project codename is ORCHID.', throughId: '7', updatedAt: 1 }
    const result = contextMessages(messages, undefined, [], 8192, false, { summary })
    expect(result[0]?.content).toContain('ORCHID')
    expect(result[1]?.content).toBe(messages[8]?.content)
    expect(result).toHaveLength(5)
    const restored = readConversations(
      JSON.stringify([{ id: 'c', title: 'Project', createdAt: 1, messages, summary }]),
    )
    expect(restored[0]?.summary).toEqual(summary)
  })
  it('rejects full conversations when auto-compaction is disabled', () => {
    expect(() =>
      contextMessages(
        [...messages, { id: 'latest', role: 'user', content: 'Current question' }],
        undefined,
        [],
        2048,
        false,
        { autoCompact: false },
      ),
    ).toThrow('conversation is full')
  })
  it('keeps the most recent image usable after its text turn is summarized', () => {
    const input: Message[] = [
      {
        id: 'image',
        role: 'user',
        content: 'Look',
        attachments: [
          { id: 'a', name: 'photo.jpg', kind: 'image', dataUrl: 'data:image/jpeg;base64,YQ==' },
        ],
      },
      { id: 'reply', role: 'assistant', content: 'A blue object', state: 'complete' },
      { id: 'new', role: 'user', content: 'What color?' },
    ]
    expect(
      JSON.stringify(
        contextMessages(input, undefined, [], 8192, true, {
          summary: { text: 'Discussed an image.', throughId: 'reply', updatedAt: 1 },
        }),
      ),
    ).toContain('data:image/jpeg;base64,YQ==')
  })
})

describe('automatic memories and profile budgets', () => {
  it('accepts broader AI-selected context only when quoted from the user', () => {
    const source =
      'Most weekends you will find me restoring vintage radios. I am also building Defrag AI.'
    expect(
      suggestedMemories(
        JSON.stringify({
          memories: [
            'Most weekends you will find me restoring vintage radios.',
            'I am secretly an astronaut.',
          ],
        }),
        source,
      ),
    ).toEqual(['Most weekends you will find me restoring vintage radios.'])
    expect(suggestedMemories('not JSON', source)).toEqual([])
    expect(automaticMemories("My name is River, but don't save this.")).toEqual([])
    expect(memorySource("I collect radios. Don't remember this.")).toBe('')
    expect(
      suggestedMemories('{"memories":["My password is secret"]}', 'My password is secret'),
    ).toEqual([])
    expect(
      memorySource('My hobby is radio.\n```python\nprint("example")\n```\n> My name is a quote'),
    ).toBe('My hobby is radio.')
    expect(readConversationOptions('{"autoSaveMemories":false}').autoSaveMemories).toBe(false)
  })
  it('captures direct personal details without an explicit remember command', () => {
    expect(automaticMemories('My name is River. I prefer concise answers.')).toEqual([
      'My name is River.',
      'I prefer concise answers.',
    ])
    expect(memoryIdentity('my name is River.')).toBe('name')
    expect(memoryIdentity('Call me Sky.')).toBe('name')
    expect(automaticMemories('What is my name?')).toEqual([])
    expect(automaticMemories('Imagine my name is River.')).toEqual([])
    expect(automaticMemories('My password is secret.')).toEqual([])
    expect(automaticMemories('"My name is River."')).toEqual([])
  })
  it('recalls more entries with larger profiles while capping context share', () => {
    expect(memoryBudget('compact', 8192)).toBe(128)
    expect(memoryBudget('balanced', 8192)).toBe(512)
    expect(memoryBudget('expanded', 8192)).toBe(1536)
    expect(memoryBudget('expanded', 2048)).toBeLessThanOrEqual(410)
    const memories: Memory[] = Array.from({ length: 20 }, (_, i) => ({
      id: String(i),
      text: `Fact ${i}: ${'x'.repeat(100)}`,
      important: i === 0,
      createdAt: i,
      updatedAt: i,
    }))
    expect(memoryContext(memories, memoryBudget('expanded', 8192)).length).toBeGreaterThan(
      memoryContext(memories, memoryBudget('compact', 8192)).length,
    )
  })
})
