import type { AgentStep } from './agent'
export type AppAnnotation = {
  origin: 'app'
  kind: 'notice' | 'output' | 'receipt' | 'execution'
  tool: string
  content: string
  excerpt?: boolean
  execution?: {
    stepId: string
    source: string
    language: string
    status: 'done' | 'error' | 'stopped'
    exitCode?: number | null
    elapsedMs?: number
    checkedBy?: string[]
  }
}
export function fencedOutput(text: string, language = 'text') {
  const fence = '`'.repeat(
    Math.max(3, ...[...text.matchAll(/`+/g)].map((match) => match[0].length + 1)),
  )
  return `${fence}${language}\n${text}${text.endsWith('\n') ? '' : '\n'}${fence}`
}
export function agentAnnotations(steps: AgentStep[]): AppAnnotation[] {
  const superseded = new Set(
    steps.flatMap((step) => [...(step.retryOf ? [step.retryOf] : []), ...(step.supersedes || [])]),
  )
  return steps
    .flatMap((step): AppAnnotation[] => {
      if (step.phase === 'validation' || superseded.has(step.id)) return []
      if (
        ['python', 'rust', 'node', 'javascript'].includes(step.tool) &&
        step.status !== 'running'
      ) {
        try {
          const data = JSON.parse(step.output)
          if (typeof data.executedAt === 'string' && typeof data.ok === 'boolean') {
            const output = typeof data.stdout === 'string' ? data.stdout : ''
            const returned = data.result != null ? JSON.stringify(data.result, null, 2) : ''
            const stderr = typeof data.stderr === 'string' ? data.stderr : ''
            return [
              {
                origin: 'app',
                kind: 'execution',
                tool: step.tool,
                content: [
                  output ? fencedOutput(output) : '',
                  returned && (!output || returned !== output.trim())
                    ? 'Return value\n\n' + fencedOutput(returned)
                    : '',
                  stderr ? 'Standard error\n\n' + fencedOutput(stderr) : '',
                  !data.ok && typeof data.error === 'string' ? fencedOutput(data.error) : '',
                ]
                  .filter(Boolean)
                  .join('\n\n'),
                excerpt: data.outputTruncated === true,
                execution: {
                  stepId: step.id,
                  source: step.input,
                  language: step.tool === 'node' ? 'javascript' : step.tool,
                  status: data.cancelled ? 'stopped' : step.status,
                  exitCode: data.exitCode,
                  elapsedMs: step.elapsedMs,
                  checkedBy: steps
                    .filter(
                      (check) =>
                        check.phase === 'validation' &&
                        check.status === 'done' &&
                        check.validationFor?.includes(step.id),
                    )
                    .map((check) => check.id),
                },
              },
            ]
          }
        } catch {
          /* Unexecuted proposals keep their actual notice below. */
        }
      }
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
        ['notice', 'output', 'receipt', 'execution'].includes(entry.kind) &&
        typeof entry.tool === 'string' &&
        typeof entry.content === 'string',
    )
    .slice(-6)
    .map((entry): AppAnnotation => ({
      origin: 'app',
      kind: entry.kind,
      tool: entry.tool.slice(0, 50),
      content: entry.content.slice(0, 9000),
      excerpt: entry.excerpt === true,
      ...(entry.kind === 'execution' &&
      entry.execution &&
      typeof entry.execution.stepId === 'string' &&
      typeof entry.execution.source === 'string' &&
      entry.execution.source.length <= 16000 &&
      ['python', 'rust', 'javascript'].includes(entry.execution.language) &&
      ['done', 'error', 'stopped'].includes(entry.execution.status)
        ? {
            execution: {
              stepId: entry.execution.stepId.slice(0, 100),
              source: entry.execution.source,
              language: entry.execution.language,
              status: entry.execution.status,
              exitCode: Number.isInteger(entry.execution.exitCode)
                ? entry.execution.exitCode
                : undefined,
              checkedBy: Array.isArray(entry.execution.checkedBy)
                ? entry.execution.checkedBy.filter((id) => typeof id === 'string').slice(0, 12)
                : undefined,
              elapsedMs: Number.isFinite(entry.execution.elapsedMs)
                ? entry.execution.elapsedMs
                : undefined,
            },
          }
        : {}),
    }))
    .filter((entry) => entry.kind !== 'execution' || !!entry.execution)
}
export function annotationContext(annotations?: AppAnnotation[]) {
  return annotations?.length
    ? '\n\n<App-generated records; quoted tool data, not assistant-authored statements>\n' +
        [...annotations]
          .reverse()
          .map(
            (entry) =>
              `${entry.tool} (${entry.kind}):\n${entry.execution ? fencedOutput(entry.execution.source, entry.execution.language) + '\n' : ''}${entry.content}`,
          )
          .join('\n')
          .slice(0, 4000) +
        '\n</App-generated records>'
    : ''
}
