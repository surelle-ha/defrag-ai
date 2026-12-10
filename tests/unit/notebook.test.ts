import { describe, it, expect } from 'vitest'
import { migrateMemoryMarkdown, mergeMemoryMarkdown, memoryContext } from '../../app/utils/memory'
import { continuationContext, estimatedTokens, responseReserve } from '../../app/utils/chat'
describe('Markdown memory notebook', () => {
  it('migrates all legacy facts once and respects an intentionally empty notebook', () => {
    const legacy = JSON.stringify([
      { id: 'm', text: 'I prefer charcoal.', important: true, createdAt: 1, updatedAt: 1 },
    ])
    expect(migrateMemoryMarkdown(null, legacy)).toBe('# Memory\n\nI prefer charcoal.')
    expect(migrateMemoryMarkdown('', legacy)).toBe('')
  })
  it('merges new facts and updates recognized identities without rewriting other notes', () => {
    const first = mergeMemoryMarkdown(
      '# Memory\n\nMy name is Alex.\n\n## Projects\nA telescope.',
      'My name is Taylor.',
    )
    expect(first).not.toContain('Alex')
    expect(first).toContain('## Projects\nA telescope.')
    expect(mergeMemoryMarkdown(first, 'My name is Taylor')).toBe(first)
    expect(mergeMemoryMarkdown(first, 'I prefer charcoal.')).toContain('I prefer charcoal.')
  })
  it('includes a bounded Unicode-safe excerpt rather than skipping an oversized notebook', () => {
    const context = memoryContext(
      [
        {
          id: 'notebook',
          text: '# Memory\n\n日本語'.repeat(800),
          important: false,
          createdAt: 0,
          updatedAt: 0,
        },
      ],
      128,
    )
    expect(context).toContain('日本語')
    expect(context).toContain('Memory excerpt ends here')
    expect(new TextEncoder().encode(context).length).toBeLessThanOrEqual(128 * 3)
  })
})
describe('response context and continuation', () => {
  it('reserves a larger reply budget and retains the end of unfinished code', () => {
    expect(responseReserve(8192)).toBe(4096)
    const answer = 'Long explanation '.repeat(4000) + '\n```ts\nconst orbit = '
    const context = continuationContext(
      [
        { role: 'system', content: 'Local assistant.' },
        { role: 'user', content: 'Write a function.' },
      ],
      answer,
      8192,
    )
    expect(context.at(-2)?.content).toMatch(/const orbit = $/)
    expect(context.at(-1)?.content).toContain('Do not repeat')
    expect(
      context.reduce((n, m) => n + estimatedTokens(m.content), 0) + responseReserve(8192),
    ).toBeLessThan(8192)
  })
})
