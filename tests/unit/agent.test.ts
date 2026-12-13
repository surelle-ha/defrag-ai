import { describe, it, expect, vi } from 'vitest'
import {
  runAgent,
  parseAgentAction,
  readAgentOptions,
  hostResultEvidence,
  type AgentStep,
} from '../../app/utils/agent'
import { titleDue, parseTitle, titleMessages } from '../../app/utils/titles'
import type { Conversation } from '../../app/utils/chat'
import type { Source } from '../../app/utils/sources'
function fixture() {
  return {
    question: 'Inspect the request',
    recent: '',
    options: { maxSteps: 4, javascript: true, host: true },
    availableRuntimes: ['python', 'rust', 'node'],
    web: false,
    library: false,
    steps: [] as AgentStep[],
    sources: [] as Source[],
    cancelled: () => false,
    status: vi.fn(),
    plan: vi.fn(),
    execute: vi.fn(),
  }
}
describe('general tool planning', () => {
  it('constrains action structure to the enabled capabilities without choosing an action', async () => {
    const f = { ...fixture(), options: { maxSteps: 4, javascript: false, host: false } }
    f.plan.mockResolvedValue('{"tool":"finish"}')
    await runAgent(f)
    const alternatives = f.plan.mock.calls[0][1].anyOf
    expect(alternatives.map((entry: any) => entry.properties.tool.const).sort()).toEqual(
      ['finish', 'clarify', 'clock', 'host_info'].sort(),
    )
    expect(alternatives.every((entry: any) => entry.additionalProperties === false)).toBe(true)
    expect(alternatives.every((entry: any) => entry.required.includes('tool'))).toBe(true)
    expect(f.execute).not.toHaveBeenCalled()
  })
  it.each([
    'Locate all Rust projects',
    'Find Elixir workspaces on my PC',
    'Inspect a custom game project',
    'What is my name?',
    'Generate a checksum',
  ])('lets the model choose its approach for %s', async (question) => {
    const f = { ...fixture(), question }
    f.plan.mockResolvedValue('{"tool":"finish"}')
    await runAgent(f)
    expect(f.execute).not.toHaveBeenCalled()
    expect(f.steps).toEqual([])
    expect(f.plan).toHaveBeenCalledTimes(1)
    const instructions = f.plan.mock.calls[0][0][0].content
    expect(instructions).not.toContain('Cargo.toml')
    expect(instructions).not.toContain('project_search')
    expect(instructions).not.toContain('Hello from')
  })
  it('uses arbitrary search criteria selected by the model without a project-type catalog', async () => {
    const f = { ...fixture(), question: 'Find custom workspaces under D:/Work' }
    const action = {
      tool: 'file_search',
      path: 'D:/Work',
      patterns: ['*.frobnicate', 'custom.buildspec'],
      exclude: ['generated-*'],
    }
    f.plan.mockResolvedValueOnce(JSON.stringify(action)).mockResolvedValue('{"tool":"finish"}')
    f.execute.mockResolvedValue({
      ok: true,
      output: '{"matches":["D:/Work/one/custom.buildspec"]}',
    })
    const result = await runAgent(f)
    expect(f.execute).toHaveBeenCalledTimes(1)
    expect(f.execute.mock.calls[0][0]).toMatchObject(action)
    expect(result.evidence).toContain('custom.buildspec')
  })
  it('executes the runtime selected by the model for general analysis', async () => {
    const f = { ...fixture(), question: 'Analyze these values' }
    f.plan
      .mockResolvedValueOnce('{"tool":"node","code":"console.log([2,5,8].reduce((a,b)=>a+b,0))"}')
      .mockResolvedValue('{"tool":"finish"}')
    f.execute.mockResolvedValue({ ok: true, output: '{"stdout":"15"}' })
    await runAgent(f)
    expect(f.execute.mock.calls[0][0].tool).toBe('node')
    expect(f.steps[0]?.status).toBe('done')
    const python = f.plan.mock.calls[0][1].anyOf.find(
      (entry: any) => entry.properties.tool.const === 'python',
    )
    expect(Object.keys(python.properties)).toEqual(['tool', 'code'])
  })
  it.each(['Which source data should I use?', 'What criteria identify your custom workspace?'])(
    'preserves the model-written clarification: %s',
    async (message) => {
      const f = fixture()
      f.plan.mockResolvedValue(JSON.stringify({ tool: 'clarify', message }))
      const result = await runAgent(f)
      expect(result.clarification).toBe(message)
      expect(f.execute).not.toHaveBeenCalled()
      expect(f.steps).toHaveLength(0)
    },
  )
  it('keeps actual failures as evidence and allows the model to revise its approach', async () => {
    const f = fixture()
    f.plan
      .mockResolvedValueOnce('{"tool":"python","code":"broken source"}')
      .mockResolvedValueOnce('{"tool":"python","code":"print(sum([2,3]))"}')
      .mockResolvedValue('{"tool":"finish"}')
    f.execute
      .mockResolvedValueOnce({ ok: false, output: 'SyntaxError: invalid syntax' })
      .mockResolvedValueOnce({ ok: true, output: '{"stdout":"5"}' })
    const result = await runAgent(f)
    expect(f.steps.map((s) => s.status)).toEqual(['error', 'done'])
    expect(result.evidence).toContain('SyntaxError')
    expect(result.evidence).toContain('5')
    expect(result).not.toHaveProperty('answer')
  })
  it('requires a real read before editing without forcing file-specific question routes', async () => {
    const f = fixture()
    f.plan
      .mockResolvedValueOnce(
        '{"tool":"file_edit","readId":"guessed","oldText":"red","newText":"blue"}',
      )
      .mockResolvedValueOnce('{"tool":"file_read","path":"D:/Work/data.txt"}')
      .mockResolvedValueOnce(
        '{"tool":"file_edit","readId":"real","oldText":"red","newText":"blue"}',
      )
      .mockResolvedValue('{"tool":"finish"}')
    f.execute
      .mockResolvedValueOnce({ ok: true, output: '{"readId":"real","content":"red"}' })
      .mockResolvedValueOnce({ ok: true, output: '{"verified":true,"path":"D:/Work/data.txt"}' })
    await runAgent(f)
    expect(f.execute).toHaveBeenCalledTimes(2)
    expect(f.steps.map((s) => s.status)).toEqual(['error', 'done', 'done'])
  })
  it.each(['python', 'file_read', 'file_write', 'file_search', 'desktop_write'])(
    'does not execute disabled host capability %s',
    async (tool) => {
      const f = { ...fixture(), options: { maxSteps: 4, javascript: true, host: false } }
      const args: Record<string, unknown> = {
        python: { code: 'print(1)' },
        file_read: { path: 'D:/a' },
        file_write: { path: 'D:/a', content: 'a' },
        file_search: { patterns: ['*'] },
        desktop_write: { filename: 'a.txt', content: 'a' },
      }
      f.plan
        .mockResolvedValueOnce(JSON.stringify({ tool, ...(args[tool] as object) }))
        .mockResolvedValue('{"tool":"finish"}')
      await runAgent(f)
      expect(f.execute).not.toHaveBeenCalled()
      expect(f.steps[0]?.status).toBe('error')
    },
  )
  it('blocks unavailable runtimes, disabled public tools and unprovided weather locations', async () => {
    const f = { ...fixture(), availableRuntimes: [], web: true }
    f.plan
      .mockResolvedValueOnce('{"tool":"python","code":"print(1)"}')
      .mockResolvedValueOnce('{"tool":"weather","city":"Unprovided location"}')
      .mockResolvedValue('{"tool":"finish"}')
    await runAgent(f)
    expect(f.execute).not.toHaveBeenCalled()
    const disabled = fixture()
    disabled.plan
      .mockResolvedValueOnce('{"tool":"web_search"}')
      .mockResolvedValue('{"tool":"finish"}')
    await runAgent(disabled)
    expect(disabled.execute).not.toHaveBeenCalled()
  })
  it('stops duplicate actions and declined permissions without another execution', async () => {
    const f = fixture()
    f.plan.mockResolvedValue('{"tool":"clock"}')
    f.execute.mockResolvedValue({ ok: true, output: 'actual timestamp' })
    expect((await runAgent(f)).limited).toBe(false)
    expect(f.execute).toHaveBeenCalledTimes(1)
    const declined = fixture()
    declined.plan.mockResolvedValue('{"tool":"python","code":"print(1)"}')
    declined.execute.mockResolvedValue({ ok: false, halt: true, output: 'Approval declined' })
    await runAgent(declined)
    expect(declined.plan).toHaveBeenCalledTimes(1)
  })
  it('does not execute after cancellation and preserves receipts for actions already completed', async () => {
    let cancelled = false
    const f = { ...fixture(), cancelled: () => cancelled }
    f.plan.mockImplementation(async () => {
      cancelled = true
      return '{"tool":"clock"}'
    })
    await runAgent(f)
    expect(f.execute).not.toHaveBeenCalled()
    cancelled = false
    const finished = { ...fixture(), cancelled: () => cancelled }
    finished.plan.mockResolvedValue(
      '{"tool":"file_write","path":"D:/Work/new.txt","content":"chosen by model"}',
    )
    finished.execute.mockImplementation(async () => {
      cancelled = true
      return { ok: true, output: '{"verified":true,"path":"D:/Work/new.txt"}' }
    })
    await runAgent(finished)
    expect(finished.steps[0]?.status).toBe('done')
    expect(finished.steps[0]?.output).toContain('verified')
  })
  it('bounds actual operations and merges reference provenance', async () => {
    const f = {
      ...fixture(),
      options: { maxSteps: 2, javascript: true, host: true },
      library: true,
    }
    f.plan
      .mockResolvedValueOnce('{"tool":"library_search","query":"criteria"}')
      .mockResolvedValueOnce('{"tool":"clock"}')
    const source: Source = {
      id: 'old',
      kind: 'library',
      title: 'Notes',
      documentId: 'd',
      excerpt: 'Actual data',
    }
    f.execute.mockResolvedValue({ output: 'actual result', sources: [source] })
    const result = await runAgent(f)
    expect(f.execute).toHaveBeenCalledTimes(2)
    expect(result.completion.status).not.toBe('complete')
    expect(f.sources).toHaveLength(1)
    expect(f.sources[0]?.id).toBe('L1')
  })
  it('validates protocol arguments without adding canned task replies', () => {
    expect(parseAgentAction('{"tool":"finish","content":{"unused":"data"}}')).toEqual({
      tool: 'finish',
    })
    expect(parseAgentAction('{"route":"clarify","question":"Which source?"}')).toEqual({
      tool: 'clarify',
      message: 'Which source?',
    })
    expect(parseAgentAction('{"name":"read_file","arguments":{"path":"D:/a"}}').tool).toBe(
      'file_read',
    )
    for (const bad of [
      '{"tool":"project_search","projectType":"rust"}',
      '{"tool":"shell","code":"bad"}',
      '{"tool":"file_search","patterns":[]}',
      '{"tool":"file_search","patterns":[5]}',
      '{"tool":"clarify"}',
      '{"tool":"python"}',
    ])
      expect(() => parseAgentAction(bad)).toThrow()
    expect(readAgentOptions('{"maxSteps":999}').maxSteps).toBe(8)
  })
  it('preserves bounded host output as data', () => {
    const result = hostResultEvidence({
      ok: true,
      runtime: 'python',
      executedAt: 'test',
      phases: [
        {
          phase: 'run',
          result: {
            stdout: '"\\'.repeat(8000),
            stderr: 'notice'.repeat(500),
            exitCode: 0,
            timedOut: false,
            cancelled: false,
            outputLimited: false,
          },
        },
      ],
    })
    expect(result.outputTruncated).toBe(true)
    expect(JSON.stringify(result).length).toBeLessThan(8000)
    expect(result).not.toHaveProperty('reply')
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
