import { describe, it, expect } from 'vitest'
import { fitSources, sourceContext, type Source } from '../../app/utils/sources'
describe('reference budgeting', () => {
  it('retains a cited excerpt when a whole long source would exceed the context budget', () => {
    const source: Source = {
      id: 'L1',
      kind: 'library',
      title: 'Project notes',
      documentId: 'original-id',
      page: 2,
      excerpt: 'Orchid launches on Friday. '.repeat(1500),
    }
    const result = fitSources([source], 650)
    expect(result).toHaveLength(1)
    expect(result[0]!.excerpt).toContain('Orchid launches on Friday')
    expect(result[0]).toMatchObject({ id: 'L1', documentId: 'original-id', page: 2 })
    expect(new TextEncoder().encode(sourceContext(result)).length).toBeLessThanOrEqual(650 * 3)
    expect(source.excerpt.length).toBeGreaterThan(result[0]!.excerpt.length)
  })
  it('bounds Unicode and multiple references without inventing citations', () => {
    const sources: Source[] = [1, 2, 3].map((i) => ({
      id: `L${i}`,
      kind: 'library',
      title: `日本語 ${i}`,
      excerpt: '資料です '.repeat(100),
    }))
    const result = fitSources(sources, 1400)
    expect(new TextEncoder().encode(sourceContext(result)).length).toBeLessThanOrEqual(4200)
    expect(result.map((s) => s.id)).toEqual(sources.slice(0, result.length).map((s) => s.id))
    expect(fitSources(sources, 0)).toEqual([])
  })
})
