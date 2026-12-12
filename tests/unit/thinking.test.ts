import { it, expect } from 'vitest'
import { nextThinkingLabel, THINKING_LABELS } from '../../app/utils/thinking'
it('uses hundreds of unique progress labels without repeating until the pool is exhausted', () => {
  expect(new Set(THINKING_LABELS).size).toBeGreaterThan(300)
  const cycle = Array.from({ length: THINKING_LABELS.length }, () => nextThinkingLabel())
  expect(new Set(cycle).size).toBe(THINKING_LABELS.length)
  expect(nextThinkingLabel()).not.toBe(cycle.at(-1))
})
