import { describe, it, expect, vi } from 'vitest'
import {
  agentFailure,
  parseAgentAction,
  runAgent,
  readAgentOptions,
  type AgentStep,
} from '../../app/utils/agent'
import { parseTitle, titleDue, titleMessages } from '../../app/utils/titles'
import type { Conversation } from '../../app/utils/chat'
function fixture() {
  return {
    question: 'Check 2 + 3',
    recent: '',
    options: { maxSteps: 4, javascript: true },
    web: false,
    library: false,
    steps: [] as AgentStep[],
    sources: [],
    cancelled: () => false,
    status: () => {},
    plan: vi.fn(),
    execute: vi.fn(),
  }
}
describe('bounded local agent', () => {
  it('withholds claimed validation when the requested tool did not succeed', () => {
    const failed: AgentStep[] = [
      {
        id: 's',
        tool: 'javascript',
        status: 'error',
        input: 'assert(false)',
        output: 'failed',
        startedAt: 1,
      },
    ]
    expect(agentFailure('Use JavaScript and assert', failed)).toContain('could not complete')
    expect(agentFailure('Explain the history of JavaScript.', [])).toBeNull()
    expect(
      agentFailure('Use JavaScript and assert', [
        { ...failed[0]!, status: 'done', assertionsPassed: 1 },
      ]),
    ).toBeNull()
  })
  it('rejects unknown tools and malformed arguments', () => {
    expect(() => parseAgentAction('{"tool":"shell","code":"whoami"}')).toThrow()
    expect(() => parseAgentAction('{"tool":"javascript"}')).toThrow()
    expect(readAgentOptions('{"maxSteps":100}').maxSteps).toBe(4)
  })
  it('never executes disabled tools or a saved location absent from the question', async () => {
    const f = fixture()
    f.plan
      .mockResolvedValueOnce('{"tool":"web_search"}')
      .mockResolvedValueOnce('{"tool":"weather","city":"Private city"}')
      .mockResolvedValue('{"tool":"finish"}')
    await runAgent(f)
    expect(f.execute).not.toHaveBeenCalled()
    expect(f.steps.every((s) => s.status === 'error')).toBe(true)
  })
  it('records failed code and a corrected check using actual executor results', async () => {
    const f = fixture()
    f.plan
      .mockResolvedValueOnce('{"tool":"javascript","code":"assert(false)"}')
      .mockResolvedValueOnce('{"tool":"javascript","code":"assert(2+3===5);return 5"}')
      .mockResolvedValue('{"tool":"finish"}')
    f.execute
      .mockResolvedValueOnce({ output: 'assertion failed', ok: false })
      .mockResolvedValueOnce({ output: 'result 5', ok: true, assertionsPassed: 1 })
    const result = await runAgent(f)
    expect(f.steps.map((s) => s.status)).toEqual(['error', 'done'])
    expect(f.steps[1]?.assertionsPassed).toBe(1)
    expect(result.limited).toBe(false)
    expect(result.evidence).toContain('result 5')
  })
  it('bounds repeated tool calls and stops before executing after cancellation', async () => {
    const f = fixture()
    f.options.maxSteps = 2
    f.plan.mockResolvedValue('{"tool":"clock"}')
    f.execute.mockResolvedValue({ output: 'now' })
    expect((await runAgent(f)).limited).toBe(true)
    expect(f.execute).toHaveBeenCalledTimes(1)
    const stopped = fixture()
    let cancel = false
    stopped.cancelled = () => cancel
    stopped.plan.mockImplementation(async () => {
      cancel = true
      return '{"tool":"host_info"}'
    })
    await runAgent(stopped)
    expect(stopped.execute).not.toHaveBeenCalled()
  })
})
describe('automatic topic titles', () => {
  const c: Conversation = {
    id: 'c',
    title: 'Long first question',
    createdAt: 1,
    messages: [
      { id: 'u', role: 'user', content: 'Plan an observatory.' },
      { id: 'a', role: 'assistant', content: 'A telescope and a dome.', state: 'complete' },
    ],
  }
  it('uses a topic title, refreshes later, and preserves manual names', () => {
    expect(titleDue(c)).toBe(true)
    expect(titleDue({ ...c, titleUserCount: 1 })).toBe(false)
    expect(titleDue({ ...c, titleOrigin: 'manual' })).toBe(false)
    expect(
      titleDue({
        ...c,
        titleUserCount: 1,
        messages: [
          ...c.messages,
          { id: 'u2', role: 'user', content: 'Now compare lenses' },
          { id: 'u3', role: 'user', content: 'What about mirrors?' },
        ],
      }),
    ).toBe(true)
    expect(titleMessages(c)[1]?.content).toContain('telescope')
  })
  it('accepts bounded JSON titles and rejects invalid or identifier-shaped output', () => {
    expect(parseTitle('{"title":"Planning a Home Observatory"}')).toBe(
      'Planning a Home Observatory',
    )
    expect(parseTitle('random prose')).toBeNull()
    expect(parseTitle('{"title":"New conversation"}')).toBeNull()
    expect(parseTitle(JSON.stringify({ title: 'a'.repeat(40) }))).toBeNull()
  })
})
