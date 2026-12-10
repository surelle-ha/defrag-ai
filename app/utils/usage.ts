export type UsageStats = {
  chats: number
  userMessages: number
  assistantReplies: number
  generatedTokens: number
  promptTokens: number
  replyRequests: number
  internalRequests: number
  unreportedRequests: number
  seconds: number
  started: string
}
export type ImpactAssumptions = {
  localWatts: number
  localGrid: number
  cloudWhPerRequest: number
  cloudGrid: number
}
export const DEFAULT_IMPACT: ImpactAssumptions = {
  localWatts: 45,
  localGrid: 400,
  cloudWhPerRequest: 0.33,
  cloudGrid: 400,
}
export function readImpact(value: string | null): ImpactAssumptions {
  try {
    const input = JSON.parse(value || 'null')
    if (
      !input ||
      Object.entries(DEFAULT_IMPACT).some(
        ([key]) => typeof input[key] !== 'number' || !Number.isFinite(input[key]) || input[key] < 0,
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
      localWatts: input.localWatts,
      localGrid: input.localGrid,
      cloudWhPerRequest: input.cloudWhPerRequest,
      cloudGrid: input.cloudGrid,
    }
  } catch {
    return { ...DEFAULT_IMPACT }
  }
}
export function estimateImpact(
  usage: Pick<UsageStats, 'seconds' | 'replyRequests'>,
  assumptions: ImpactAssumptions,
) {
  const localWh = (usage.seconds * assumptions.localWatts) / 3600
  const cloudWh = usage.replyRequests * assumptions.cloudWhPerRequest
  const localGrams = (localWh / 1000) * assumptions.localGrid
  const cloudGrams = (cloudWh / 1000) * assumptions.cloudGrid
  return { localWh, cloudWh, localGrams, cloudGrams, avoidedGrams: cloudGrams - localGrams }
}
