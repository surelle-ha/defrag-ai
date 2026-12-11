import { describe, it, expect, vi } from 'vitest'
import {
  agentFailure,
  parseAgentAction,
  runAgent,
  readAgentOptions,
  type AgentStep,
  requestedRuntime,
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
  it('detects explicit runtime requests without treating explanations as executions', () => {
    expect(requestedRuntime('Use Rust and assert to compute 37 * 19.')).toBe('rust')
    expect(requestedRuntime('Please calculate 37 * 19 in Python.')).toBe('python')
    expect(requestedRuntime('Run Node.js to check it')).toBe('node')
    expect(requestedRuntime('Use C++ and assert')).toBe('c++')
    expect(requestedRuntime('Explain Rust ownership and Python imports.')).toBeNull()
    expect(requestedRuntime('Explain how to use Rust.')).toBeNull()
    expect(requestedRuntime('Can you use Python to validate 37 * 19?')).toBe('python')
  })
  it('rejects a substituted runtime before execution and runs the requested Rust', async () => {
    const f = {
      ...fixture(),
      question: 'Use Rust and assert to compute 37 * 19.',
      options: { maxSteps: 4, javascript: true, host: true },
      availableRuntimes: ['rust'],
    }
    f.plan
      .mockResolvedValueOnce('{"tool":"javascript","code":"return 703"}')
      .mockResolvedValueOnce(
        JSON.stringify({
          tool: 'rust',
          code: 'fn main(){let a=37;let b=19;let n=a*b;assert_eq!(n/b,a);println!("{n}");}',
        }),
      )
      .mockResolvedValue('{"tool":"finish"}')
    f.execute.mockResolvedValue({ output: 'rust run: exitCode 0, stdout 703', ok: true })
    await runAgent(f)
    expect(f.execute).toHaveBeenCalledTimes(1)
    expect(f.execute.mock.calls[0]?.[0].tool).toBe('rust')
    expect(f.steps[0]?.output).toContain('substituting javascript is forbidden')
    expect(agentFailure(f.question, f.steps)).toBeNull()
    expect(
      agentFailure(f.question, [{ ...f.steps[0]!, tool: 'javascript', status: 'done' }]),
    ).toContain('could not complete')
  })
  it.each(['python', 'node'])(
    'supports %s through the actual executor and stops on declined approval',
    async (runtime) => {
      const f = {
        ...fixture(),
        question: `Use ${runtime} to calculate 37 * 19`,
        options: { maxSteps: 4, javascript: true, host: true },
        availableRuntimes: [runtime],
      }
      f.plan.mockResolvedValue(
        JSON.stringify({ tool: runtime, code: 'source reviewed by the user' }),
      )
      f.execute.mockResolvedValue({
        output: 'Approval cancelled; code did not run',
        ok: false,
        halt: true,
      })
      const result = await runAgent(f)
      expect(f.execute).toHaveBeenCalledTimes(1)
      expect(f.plan).toHaveBeenCalledTimes(1)
      expect(result.limited).toBe(false)
      expect(f.steps[0]?.status).toBe('error')
    },
  )
  it('explains unavailable and unsupported languages without invoking a fallback', async () => {
    for (const language of ['Rust', 'Python', 'Go', 'C++']) {
      const f = { ...fixture(), question: `Use ${language} to calculate 37 * 19` }
      await runAgent(f)
      expect(f.plan).not.toHaveBeenCalled()
      expect(f.execute).not.toHaveBeenCalled()
      expect(agentFailure(f.question, f.steps)).toMatch(/unavailable|not supported/)
    }
  })
  it('finishes from real evidence when the planner repeats a successful program', async () => {
    const f = {
      ...fixture(),
      question: 'Use Rust to calculate 37 * 19',
      options: { maxSteps: 4, javascript: true, host: true },
      availableRuntimes: ['rust'],
    }
    f.plan.mockResolvedValue(
      JSON.stringify({ tool: 'rust', code: 'fn main(){println!("{}",37*19);}' }),
    )
    f.execute.mockResolvedValue({ output: 'exitCode 0, stdout 703', ok: true })
    expect((await runAgent(f)).limited).toBe(false)
    expect(f.steps).toHaveLength(1)
    expect(f.execute).toHaveBeenCalledTimes(1)
    expect(f.plan).toHaveBeenCalledTimes(2)
  })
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
