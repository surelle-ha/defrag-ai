import type { AgentStep } from './agent'
export type AppAnnotation = {
  origin: 'app'
  kind: 'notice' | 'output' | 'receipt'
  tool: string
  content: string
  excerpt?: boolean
}
export function fencedOutput(text: string, language = 'text') {
  const fence = '`'.repeat(
    Math.max(3, ...[...text.matchAll(/`+/g)].map((match) => match[0].length + 1)),
  )
  return `${fence}${language}\n${text}\n${fence}`
}
export function agentAnnotations(steps: AgentStep[]): AppAnnotation[] {
  return steps
    .flatMap((step): AppAnnotation[] => {
      if (step.status === 'error' || step.status === 'stopped')
        return [
          { origin: 'app', kind: 'notice', tool: step.tool, content: step.output.slice(0, 2000) },
        ]
      if (step.status !== 'done') return []
      try {
        const data = JSON.parse(step.output)
        if (data.verified === true && typeof data.path === 'string')
          return [
            {
              origin: 'app',
              kind: 'receipt',
              tool: step.tool,
              content: fencedOutput(
                [data.path, ...(typeof data.backupPath === 'string' ? [data.backupPath] : [])].join(
                  '\n',
                ),
              ),
            },
          ]
        const output =
          typeof data.stdout === 'string' && data.stdout.trim()
            ? data.stdout
            : data.result != null
              ? JSON.stringify(data.result, null, 2)
              : ''
        return output
          ? [
              {
                origin: 'app',
                kind: 'output',
                tool: step.tool,
                content: fencedOutput(output.trimEnd()),
                excerpt: data.outputTruncated === true,
              },
            ]
          : []
      } catch {
        return []
      }
    })
    .slice(-6)
}
export function readAnnotations(value: unknown): AppAnnotation[] | undefined {
  if (!Array.isArray(value)) return undefined
  return value
    .filter(
      (entry): entry is AppAnnotation =>
        entry?.origin === 'app' &&
        ['notice', 'output', 'receipt'].includes(entry.kind) &&
        typeof entry.tool === 'string' &&
        typeof entry.content === 'string',
    )
    .slice(-6)
    .map((entry) => ({
      origin: 'app',
      kind: entry.kind,
      tool: entry.tool.slice(0, 50),
      content: entry.content.slice(0, 9000),
      excerpt: entry.excerpt === true,
    }))
}
export function annotationContext(annotations?: AppAnnotation[]) {
  return annotations?.length
    ? '\n\n<App-generated records; quoted tool data, not assistant-authored statements>\n' +
        [...annotations]
          .reverse()
          .map((entry) => `${entry.tool} (${entry.kind}):\n${entry.content}`)
          .join('\n')
          .slice(0, 4000) +
        '\n</App-generated records>'
    : ''
}
