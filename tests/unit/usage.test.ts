import { describe, it, expect } from 'vitest'
import { estimateImpact, readImpact, DEFAULT_IMPACT } from '../../app/utils/usage'
import { chooseLoader } from '../../app/utils/generation'
describe('usage impact estimates', () => {
  it('converts watts and runtime into Wh and signed CO2e without claiming guaranteed savings', () => {
    const impact = estimateImpact(
      { seconds: 3600, replyRequests: 10 },
      { localWatts: 10, localGrid: 400, cloudWhPerRequest: 1, cloudGrid: 200 },
    )
    expect(impact).toEqual({
      localWh: 10,
      cloudWh: 10,
      localGrams: 4,
      cloudGrams: 2,
      avoidedGrams: -2,
      queries: 10,
      breakEvenSeconds: 360,
    })
    expect(estimateImpact({ seconds: 0, replyRequests: 0 }, DEFAULT_IMPACT).avoidedGrams).toBe(0)
  })
  it('restores valid scenario settings and rejects corrupt or nonsensical data', () => {
    expect(readImpact(JSON.stringify({ ...DEFAULT_IMPACT, localWatts: 65 })).localWatts).toBe(65)
    for (const value of [
      null,
      'oops',
      '{}',
      JSON.stringify({ ...DEFAULT_IMPACT, localWatts: -1 }),
      JSON.stringify({ ...DEFAULT_IMPACT, cloudGrid: 10000 }),
      JSON.stringify({ ...DEFAULT_IMPACT, localWatts: '45' }),
    ])
      expect(readImpact(value)).toEqual(DEFAULT_IMPACT)
  })
})
describe('stable generation loader selection', () => {
  it('uses lattice for short plain questions and keeps longer-request selection stable across token updates', () => {
    expect(chooseLoader('What is gravity?', false, 'id')).toBe('lattice')
    const text = 'A long attached document request. '.repeat(20)
    expect(chooseLoader(text, true, 'a')).toBe(chooseLoader(text, true, 'a'))
    expect(new Set(['a', 'b', 'c', 'd'].map((id) => chooseLoader(text, true, id))).size).toBe(2)
  })
})
