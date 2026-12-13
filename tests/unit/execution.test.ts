import { it, expect } from 'vitest'
import { parseExecutionSummary } from '../../app/utils/execution'
import { agentAnnotations, readAnnotations } from '../../app/utils/annotations'
import { agentEvidence, type AgentStep } from '../../app/utils/agent'

const step: AgentStep = {
  id: 'real-run',
  tool: 'python',
  status: 'done',
  startedAt: 0,
  elapsedMs: 13,
  input: 'import math\nv = [3, 4, 5]\nprint(math.hypot(*v))',
  output: JSON.stringify({
    runtime: 'python',
    ok: true,
    stdout: '7.0710678118654755\r\n',
    stderr: '',
    exitCode: 0,
    executedAt: '2026-12-13T03:32:04Z',
  }),
}
it('pairs the exact submitted program and output in one persistent execution record', () => {
  const records = agentAnnotations([step])
  expect(records).toHaveLength(1)
  expect(records[0]!.kind).toBe('execution')
  expect(records[0]!.execution!.source).toBe(step.input)
  expect(records[0]!.content).toContain('7.0710678118654755\r\n')
  const restored = readAnnotations(JSON.parse(JSON.stringify(records)))!
  expect(restored[0]!.execution!.source).toBe(step.input)
  expect(restored[0]!.execution!.stepId).toBe('real-run')
  expect(
    agentAnnotations([{ ...step, status: 'error', output: 'Approval cancelled.' }])[0]!.kind,
  ).toBe('notice')
  expect(
    readAnnotations([
      { origin: 'app', kind: 'execution', tool: 'python', content: 'invented run' },
    ]),
  ).toEqual([])
})
it('grounds answer evidence in both source and result without cutting serialized JSON', () => {
  const evidence = agentEvidence([step], false)
  const record = JSON.parse(evidence.slice(evidence.indexOf('{'))).steps[0]
  expect(record.input).toBe(step.input)
  expect(record.output.stdout).toBe('7.0710678118654755\r\n')
  const bounded = agentEvidence(
    [{ ...step, input: 'λ'.repeat(16000), output: '界'.repeat(10000) }],
    false,
    1400,
  )
  expect(new TextEncoder().encode(bounded).length).toBeLessThanOrEqual(1400)
  const excerpt = JSON.parse(bounded.slice(bounded.indexOf('{'))).steps[0]
  expect(excerpt.inputExcerpt).toBe(true)
  expect(excerpt.outputExcerpt).toBe(true)
})
it('accepts model-written explanations and rejects competing code blocks instead of displaying them', () => {
  expect(
    parseExecutionSummary('{"explanation":"The norm is the square root of the sum of squares."}'),
  ).toBe('The norm is the square root of the sum of squares.')
  expect(parseExecutionSummary('{"explanation":""}')).toBe('')
  for (const explanation of ['```python\nprint(99)\n```', '    print(99)', '<pre>print(99)</pre>'])
    expect(() => parseExecutionSummary(JSON.stringify({ explanation }))).toThrow()
})
