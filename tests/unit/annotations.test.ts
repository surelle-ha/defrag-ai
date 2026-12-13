import { describe, it, expect } from 'vitest'
import { agentAnnotations, annotationContext, readAnnotations } from '../../app/utils/annotations'
import {
  readConversations,
  storedConversations,
  contextMessages,
  type Conversation,
} from '../../app/utils/chat'
import type { AgentStep } from '../../app/utils/agent'
const step = (changes: Partial<AgentStep>): AgentStep => ({
  id: 's',
  tool: 'python',
  status: 'done',
  input: 'source',
  output: '',
  startedAt: 0,
  ...changes,
})
describe('app record provenance', () => {
  it('keeps exact output, file receipts and app failures separate from AI prose', () => {
    const records = agentAnnotations([
      step({ output: JSON.stringify({ stdout: 'exact-id\n```\n<opaque data>', ok: true }) }),
      step({
        tool: 'file_edit',
        output: JSON.stringify({ verified: true, path: 'D:/Work/a', backupPath: 'D:/Backup/a' }),
      }),
      step({ tool: 'planner', status: 'error', output: 'The selected tool was disabled.' }),
    ])
    expect(records.map((record) => record.kind)).toEqual(['output', 'receipt', 'notice'])
    expect(records.every((record) => record.origin === 'app')).toBe(true)
    expect(records[0]!.content).toContain('````text\nexact-id\n```\n<opaque data>\n````')
    expect(records[1]!.content).toContain('D:/Backup/a')
    expect(records[2]!.content).toBe('The selected tool was disabled.')
    expect(agentAnnotations([step({ status: 'running' })])).toEqual([])
  })
  it('preserves annotation provenance across saved chats and conversation context', () => {
    const annotations = agentAnnotations([step({ output: '{"stdout":"actual-output"}' })])
    const conversation: Conversation = {
      id: 'c',
      title: 'topic',
      createdAt: 0,
      messages: [
        { id: 'u', role: 'user', content: 'Analyze input' },
        {
          id: 'a',
          role: 'assistant',
          content: 'A model-written explanation.',
          state: 'complete',
          annotations,
        },
      ],
    }
    const saved = readConversations(JSON.stringify(storedConversations([conversation])))[0]!
    expect(saved.messages[1]!.content).toBe('A model-written explanation.')
    expect(saved.messages[1]!.annotations).toEqual(
      annotations.map((value) => ({ ...value, excerpt: false })),
    )
    const modelContext = contextMessages(saved.messages)
    expect(modelContext.at(-1)!.content).toContain('App-generated records')
    expect(modelContext.at(-1)!.content).toContain('actual-output')
    expect(annotationContext(annotations)).not.toBe(conversation.messages[1]!.content)
  })
  it('rejects invalid annotation data and bounds saved records', () => {
    expect(
      readAnnotations([
        { origin: 'model', kind: 'notice', tool: 'x', content: 'pretend app text' },
      ]),
    ).toEqual([])
    const value = readAnnotations(
      Array.from({ length: 12 }, () => ({
        origin: 'app',
        kind: 'output',
        tool: 'x',
        content: 'a'.repeat(10000),
      })),
    )!
    expect(value).toHaveLength(6)
    expect(value[0]!.content.length).toBeLessThanOrEqual(9000)
  })
})
