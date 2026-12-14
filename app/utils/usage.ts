export type UsageStats = {
  chats: number
  userMessages: number
  assistantReplies: number
  generatedTokens: number
  promptTokens: number
  replyRequests: number
  queryRequests?: number
  internalRequests: number
  unreportedRequests: number
  seconds: number
  started: string
}
export type ImpactAssumptions = {
  version?: number
  localWatts: number
  localGrid: number
  cloudWhPerRequest: number
  cloudGrid: number
}
export const DEFAULT_IMPACT: ImpactAssumptions = {
  version: 2,
  localWatts: 45,
  localGrid: 400,
  cloudWhPerRequest: 2.9,
  cloudGrid: 400,
}
export function readImpact(value: string | null): ImpactAssumptions {
  try {
    const input = JSON.parse(value || 'null')
    if (
      !input ||
      Object.entries(DEFAULT_IMPACT)
        .filter(([key]) => key !== 'version')
        .some(
          ([key]) =>
            typeof input[key] !== 'number' || !Number.isFinite(input[key]) || input[key] < 0,
        )
    )
      return { ...DEFAULT_IMPACT }
    if (
      input.localWatts > 2000 ||
      input.localGrid > 2000 ||
      input.cloudGrid > 2000 ||
      input.cloudWhPerRequest > 1000
    )
      return { ...DEFAULT_IMPACT }
    return {
      version: 2,
      localWatts: input.localWatts,
      localGrid: input.localGrid,
      cloudWhPerRequest:
        !input.version &&
        input.localWatts === 45 &&
        input.localGrid === 400 &&
        input.cloudGrid === 400 &&
        input.cloudWhPerRequest === 0.33
          ? 2.9
          : input.cloudWhPerRequest,
      cloudGrid: input.cloudGrid,
    }
  } catch {
    return { ...DEFAULT_IMPACT }
  }
}
export function estimateImpact(
  usage: Pick<UsageStats, 'seconds' | 'replyRequests' | 'queryRequests'>,
  assumptions: ImpactAssumptions,
) {
  const localWh = (usage.seconds * assumptions.localWatts) / 3600
  const queries = usage.queryRequests ?? usage.replyRequests
  const cloudWh = queries * assumptions.cloudWhPerRequest
  const localGrams = (localWh / 1000) * assumptions.localGrid
  const cloudGrams = (cloudWh / 1000) * assumptions.cloudGrid
  const breakEvenSeconds =
    assumptions.localWatts > 0
      ? (assumptions.cloudWhPerRequest * 3600) / assumptions.localWatts
      : null
  return {
    localWh,
    cloudWh,
    localGrams,
    cloudGrams,
    avoidedGrams: cloudGrams - localGrams,
    queries,
    breakEvenSeconds,
  }
}
