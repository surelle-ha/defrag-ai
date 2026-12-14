import { it, expect, vi } from 'vitest'
import { pcmWav } from '../../app/utils/audio'
import { promptSuggestions, suggestionCount } from '../../app/utils/suggestions'
import { estimateImpact, readImpact, DEFAULT_IMPACT } from '../../app/utils/usage'
import { runAgent, parseAgentAction, type AgentStep } from '../../app/utils/agent'
it('encodes microphone audio as bounded mono PCM16 and rejects silence or oversized recordings', () => {
  const wave = pcmWav([new Float32Array(48000).fill(0.25)], 48000)!,
    v = new DataView(wave.buffer)
  expect(wave.length).toBe(32044)
  expect(v.getUint32(24, true)).toBe(16000)
  expect(v.getUint16(22, true)).toBe(1)
  expect(v.getUint32(40, true)).toBe(32000)
  expect(v.getInt16(44, true)).toBe(8192)
  expect(pcmWav([new Float32Array(48000)], 48000)).toBeNull()
  expect(() => pcmWav([new Float32Array(16000 * 61)], 16000)).toThrow(/60 seconds/)
})
it('varies a diverse suggestion bank and only includes optional capabilities when available', () => {
  expect(suggestionCount).toBeGreaterThan(90)
  const seen = new Set<string>()
  for (let seed = 1; seed < 50; seed++) {
    const sample = promptSuggestions({}, seed)
    expect(sample).toHaveLength(4)
    expect(new Set(sample.map((p) => p.category)).size).toBe(4)
    sample.forEach((p) => {
      seen.add(p.title)
      expect(['Images', 'Documents', 'Library', 'Connections']).not.toContain(p.category)
    })
  }
  expect(seen.size).toBeGreaterThan(50)
  expect(promptSuggestions({}, 10)).toEqual(promptSuggestions({}, 10))
  expect(promptSuggestions({}, 10)).not.toEqual(promptSuggestions({}, 11))
})
it('compares aggregate queries using an explicit scenario without forcing local to win', () => {
  const local = estimateImpact({ seconds: 60, replyRequests: 3, queryRequests: 1 }, DEFAULT_IMPACT)
  expect(local.cloudWh).toBe(2.9)
  expect(local.avoidedGrams).toBeGreaterThan(0)
  expect(
    estimateImpact({ seconds: 3600, replyRequests: 3, queryRequests: 1 }, DEFAULT_IMPACT)
      .avoidedGrams,
  ).toBeLessThan(0)
  expect(
    readImpact(
      JSON.stringify({ localWatts: 45, localGrid: 400, cloudGrid: 400, cloudWhPerRequest: 0.33 }),
    ).cloudWhPerRequest,
  ).toBe(2.9)
  expect(
    readImpact(JSON.stringify({ ...DEFAULT_IMPACT, cloudWhPerRequest: 0.33 })).cloudWhPerRequest,
  ).toBe(0.33)
  expect(
    readImpact(
      JSON.stringify({ localWatts: 10, localGrid: 400, cloudGrid: 400, cloudWhPerRequest: 0.33 }),
    ).localWatts,
  ).toBe(10)
})
it('supplies actual MCP tool metadata to the planner and preserves tool arguments without task catalogs', async () => {
  const action = {
    tool: 'mcp',
    serverId: 'fixture',
    name: 'find_parts',
    arguments: { query: 'arbitrary material', limit: 2 },
  }
  expect(parseAgentAction(JSON.stringify(action))).toMatchObject(action)
  const steps: AgentStep[] = []
  let calls = 0
  const execute = vi.fn(async () => ({
    ok: true,
    output: '{"content":[{"type":"text","text":"two real records"}]}',
  }))
  const result = await runAgent({
    question: 'Use the connected inventory service.',
    recent: '',
    options: { maxSteps: 4, javascript: false, host: false },
    web: false,
    library: false,
    steps,
    sources: [],
    mcpTools: [
      {
        serverId: 'fixture',
        serverName: 'Connected inventory',
        name: 'find_parts',
        description: 'Query the connected inventory',
        inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
      },
    ],
    cancelled: () => false,
    status: () => {},
    execute,
    plan: async (messages, schema) => {
      expect(messages[0]!.content).toContain('find_parts')
      expect(messages[0]!.content).toContain('Connected inventory')
      expect(messages[0]!.content).toContain('Query the connected inventory')
      expect(JSON.stringify(schema)).toContain('mcp')
      return JSON.stringify(++calls === 1 ? action : { tool: 'finish' })
    },
  })
  expect(result.completion.status).toBe('complete')
  expect(execute).toHaveBeenCalledWith(expect.objectContaining(action))
  expect(steps[0]!.tool).toBe('mcp')
})
