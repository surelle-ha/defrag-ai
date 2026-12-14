// Constrain the action protocol, without choosing a tool or interpreting the question.
export function agentActionSchema(
  enabledTools: string[],
  runtimes: string[] = [],
  failedIds: string[] = [],
  pendingIds: string[] = [],
) {
  const text = { type: 'string', maxLength: 16000 }
  const path = { type: 'string', minLength: 1, maxLength: 32000 }
  const patterns = {
    type: 'array',
    items: { type: 'string', minLength: 1, maxLength: 256 },
    maxItems: 24,
  }
  const fields: Record<string, Record<string, unknown>> = {
    mcp: {
      serverId: { type: 'string', maxLength: 100 },
      name: { type: 'string', maxLength: 256 },
      arguments: { type: 'object', additionalProperties: true },
    },
    mcp_discover: { query: { type: 'string', maxLength: 500 } },
    clarify: { message: { type: 'string', minLength: 1, maxLength: 1000 } },
    blocked: { message: { type: 'string', minLength: 1, maxLength: 1000 } },
    validate: {
      runtime: { type: 'string', enum: runtimes },
      code: text,
      forSteps: {
        type: 'array',
        items: { type: 'string', enum: pendingIds },
        minItems: 1,
        maxItems: 12,
      },
    },
    javascript: { code: text },
    python: { code: text },
    rust: { code: text },
    node: { code: text },
    file_search: { path, patterns: { ...patterns, minItems: 1 }, exclude: patterns },
    desktop_write: { filename: text, content: text },
    file_list: { path },
    file_read: { path, startLine: { type: 'integer', minimum: 1, maximum: 131072 } },
    file_write: { path, content: text },
    file_edit: {
      readId: text,
      mode: { type: 'string', enum: ['replace', 'append'] },
      oldText: text,
      newText: text,
    },
    weather: { city: { type: 'string', minLength: 1, maxLength: 80 } },
    library_search: { query: { type: 'string', minLength: 1, maxLength: 3000 } },
  }
  const optional = new Set(['exclude', 'startLine', 'mode', 'oldText'])
  return {
    anyOf: enabledTools.map((tool) => ({
      type: 'object',
      properties: {
        tool: { const: tool },
        ...(failedIds.length && !['finish', 'blocked', 'clarify'].includes(tool)
          ? {
              retryOf: { type: 'string', enum: failedIds },
              change: { type: 'string', minLength: 1, maxLength: 400 },
            }
          : {}),
        ...fields[tool],
      },
      required: [
        'tool',
        ...Object.keys(fields[tool] || {}).filter((key) => !optional.has(key)),
        ...(failedIds.length && ['python', 'rust', 'node', 'javascript', 'validate'].includes(tool)
          ? ['retryOf', 'change']
          : []),
      ],
      additionalProperties: false,
    })),
  }
}
