import { it, expect, vi } from 'vitest'
import { runAgent, type AgentStep, type AgentAction } from '../../app/utils/agent'
import { agentAnnotations } from '../../app/utils/annotations'
function fixture() {
  return {
    question: 'Perform the requested work and save its result.',
    recent: '',
    options: { maxSteps: 6, javascript: true, host: true },
    availableRuntimes: ['python'],
    web: false,
    library: false,
    steps: [] as AgentStep[],
    sources: [],
    cancelled: () => false,
    status: vi.fn(),
    plan: vi.fn(),
    execute: vi.fn(),
  }
}
const output = (stdout: string, ok = true) => ({
  ok,
  output: JSON.stringify({
    runtime: 'python',
    ok,
    stdout,
    stderr: ok ? '' : 'actual error',
    exitCode: ok ? 0 : 1,
    executedAt: 'test',
  }),
})
it('rejects early finish, corrects a real failed step, and requires a successful independent check', async () => {
  const f = fixture()
  let plans = 0
  f.plan.mockImplementation(async (_messages, schema) => {
    plans++
    if (plans === 1) return JSON.stringify({ tool: 'python', code: 'broken source' })
    if (plans === 2) {
      const repair = schema.anyOf.find((entry: any) => entry.properties.tool.const === 'python')
      expect(repair.required).toContain('change')
      expect(Object.keys(repair.properties)).toEqual(['tool', 'retryOf', 'change', 'code'])
      expect(schema.anyOf.some((entry: any) => entry.properties.tool.const === 'finish')).toBe(
        false,
      )
      return '{"tool":"finish"}'
    }
    if (plans === 3)
      return JSON.stringify({ tool: 'python', code: 'corrected work', retryOf: f.steps[0]!.id })
    if (plans === 4) return '{"tool":"finish"}'
    if (plans === 5)
      return JSON.stringify({
        tool: 'validate',
        runtime: 'python',
        code: 'assert actual == expected',
        forSteps: [f.steps[1]!.id],
      })
    return '{"tool":"finish"}'
  })
  f.execute
    .mockResolvedValueOnce(output('', false))
    .mockResolvedValueOnce(output('real result'))
    .mockResolvedValueOnce(output('checked'))
  const result = await runAgent(f)
  expect(f.steps.map((step) => [step.phase, step.status])).toEqual([
    ['work', 'error'],
    ['work', 'done'],
    ['validation', 'done'],
  ])
  expect(f.execute).toHaveBeenCalledTimes(3)
  expect(result.completion).toMatchObject({
    status: 'complete',
    pendingFailures: [],
    pendingChecks: [],
  })
  const cards = agentAnnotations(f.steps)
  expect(cards).toHaveLength(1)
  expect(cards[0]!.execution!.source).toBe('corrected work')
  expect(cards[0]!.execution!.checkedBy).toEqual([f.steps[2]!.id])
})
it('repairs work after a failed check instead of accepting its zero exit as completion', async () => {
  const f = fixture()
  let plans = 0
  f.plan.mockImplementation(async () => {
    switch (++plans) {
      case 1:
        return '{"tool":"python","code":"work with wrong result"}'
      case 2:
        return JSON.stringify({
          tool: 'validate',
          runtime: 'python',
          code: 'assert result_is_correct',
          forSteps: [f.steps[0]!.id],
        })
      case 3:
        return JSON.stringify({
          tool: 'python',
          code: 'correct the result',
          retryOf: f.steps[1]!.id,
        })
      case 4:
        return JSON.stringify({
          tool: 'validate',
          runtime: 'python',
          code: 'read back and compare',
          forSteps: [f.steps[2]!.id],
        })
      default:
        return '{"tool":"finish"}'
    }
  })
  f.execute
    .mockResolvedValueOnce(output('wrong'))
    .mockResolvedValueOnce(output('', false))
    .mockResolvedValueOnce(output('correct'))
    .mockResolvedValueOnce(output('checked'))
  const result = await runAgent(f)
  expect(result.completion.status).toBe('complete')
  expect(f.steps[2]!.supersedes).toEqual([f.steps[0]!.id])
  expect(agentAnnotations(f.steps).map((note) => note.execution?.source)).toEqual([
    'correct the result',
  ])
})
it('does not let an unrelated observation mask a failed program', async () => {
  const f = fixture()
  let plans = 0
  f.plan.mockImplementation(async () =>
    ++plans === 1
      ? ' {"tool":"python","code":"bad"}'
      : plans === 2
        ? JSON.stringify({ tool: 'clock', retryOf: f.steps[0]!.id })
        : '{"tool":"finish"}',
  )
  f.execute.mockResolvedValue(output('', false))
  const result = await runAgent(f)
  expect(f.execute).toHaveBeenCalledTimes(1)
  expect(result.completion.status).not.toBe('complete')
  expect(result.completion.pendingFailures).toEqual([f.steps[0]!.id])
})
it('caps failed correction attempts and never reruns identical source', async () => {
  const f = fixture()
  let sequence = 0
  f.plan.mockImplementation(async () =>
    JSON.stringify({
      tool: 'python',
      code: `attempt ${++sequence}`,
      ...(f.steps.length ? { retryOf: f.steps.at(-1)!.id } : {}),
    }),
  )
  f.execute.mockResolvedValue(output('', false))
  const result = await runAgent(f)
  expect(f.execute).toHaveBeenCalledTimes(4)
  expect(result.completion.status).toBe('blocked')
  const repeated = fixture()
  repeated.plan.mockResolvedValue('{"tool":"python","code":"same"}')
  repeated.execute.mockResolvedValue(output('', false))
  expect((await runAgent(repeated)).completion.status).toBe('blocked')
  expect(repeated.execute).toHaveBeenCalledTimes(1)
  const relinked = fixture()
  relinked.plan.mockImplementation(async () =>
    JSON.stringify({
      tool: 'python',
      code: 'identical source',
      ...(relinked.steps.length ? { retryOf: relinked.steps.at(-1)!.id } : {}),
    }),
  )
  relinked.execute.mockResolvedValue(output('', false))
  expect((await runAgent(relinked)).completion.status).toBe('blocked')
  expect(relinked.execute).toHaveBeenCalledTimes(1)
})
it('reserves one last check when the work action budget is consumed', async () => {
  const f = { ...fixture(), options: { maxSteps: 2, javascript: true, host: true } }
  let plans = 0
  f.plan.mockImplementation(async () =>
    ++plans === 1
      ? '{"tool":"python","code":"bad"}'
      : plans === 2
        ? JSON.stringify({ tool: 'python', code: 'fixed', retryOf: f.steps[0]!.id })
        : plans === 3
          ? JSON.stringify({
              tool: 'validate',
              runtime: 'python',
              code: 'check',
              forSteps: [f.steps[1]!.id],
            })
          : '{"tool":"finish"}',
  )
  f.execute
    .mockResolvedValueOnce(output('', false))
    .mockResolvedValueOnce(output('ok'))
    .mockResolvedValueOnce(output('checked'))
  const result = await runAgent(f)
  expect(result.completion.status).toBe('complete')
  expect(f.execute).toHaveBeenCalledTimes(3)
})
it('stops for denied permission or cancellation without retrying', async () => {
  const f = fixture()
  f.plan.mockResolvedValue('{"tool":"python","code":"requested"}')
  f.execute.mockResolvedValue({ ok: false, halt: true, output: 'Approval declined' })
  expect((await runAgent(f)).completion.status).toBe('blocked')
  expect(f.execute).toHaveBeenCalledTimes(1)
  const stopped = { ...fixture(), cancelled: () => true }
  expect((await runAgent(stopped)).completion.status).toBe('cancelled')
  expect(stopped.execute).not.toHaveBeenCalled()
})
