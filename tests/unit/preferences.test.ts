import { describe, expect, it } from 'vitest'
import { readPreferences } from '../../app/utils/preferences'
import { contextMessages } from '../../app/utils/chat'

describe('onboarding preferences', () => {
  it('requires onboarding for missing, corrupt, old, or invalid preferences', () => {
    for (const value of [
      null,
      'oops',
      '{}',
      '{"version":0}',
      '{"version":1,"useCase":"unknown","responseStyle":"balanced"}',
    ]) {
      expect(readPreferences(value)).toBeNull()
    }
  })
  it('restores completed preferences and applies them to the system instructions', () => {
    const saved = readPreferences('{"version":1,"useCase":"coding","responseStyle":"concise"}')
    expect(saved).toEqual({ useCase: 'coding', responseStyle: 'concise' })
    const context = contextMessages([{ id: '1', role: 'user', content: 'Explain a loop' }], saved!)
    expect(context[0]?.content).toContain('Keep replies brief')
    expect(context[0]?.content).toContain('programming')
    expect(context[1]).toEqual({ role: 'user', content: 'Explain a loop' })
  })
})
