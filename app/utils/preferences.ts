export type Preferences = {
  assistantName?: string
  userName?: string
  useCase: 'general' | 'writing' | 'coding' | 'learning'
  responseStyle: 'concise' | 'balanced' | 'detailed'
}

export const DEFAULT_PREFERENCES: Preferences = { useCase: 'general', responseStyle: 'balanced' }

export function readPreferences(value: string | null): Preferences | null {
  try {
    const data = JSON.parse(value || 'null')
    if (
      data?.version !== 1 ||
      !['general', 'writing', 'coding', 'learning'].includes(data.useCase) ||
      !['concise', 'balanced', 'detailed'].includes(data.responseStyle)
    )
      return null
    return {
      useCase: data.useCase,
      responseStyle: data.responseStyle,
      ...(typeof data.assistantName === 'string'
        ? {
            assistantName:
              data.assistantName
                .replace(/[\r\n]/g, ' ')
                .trim()
                .slice(0, 60) || 'Defrag AI',
          }
        : {}),
      ...(typeof data.userName === 'string'
        ? {
            userName: data.userName
              .replace(/[\r\n]/g, ' ')
              .trim()
              .slice(0, 60),
          }
        : {}),
    }
  } catch {
    return null
  }
}

export function preferencePrompt(preferences: Preferences) {
  const styles = {
    concise: 'Keep replies brief and direct unless I ask for detail.',
    balanced: 'Use a balanced amount of detail appropriate to my question.',
    detailed: 'Explain thoroughly with useful examples and clear steps when appropriate.',
  }
  const interests = {
    general: 'Help with everyday questions and ideas.',
    writing: 'I mainly use this assistant for writing and brainstorming.',
    coding: 'I mainly use this assistant for programming. Prefer concrete, correct code examples.',
    learning: 'I mainly use this assistant for learning. Explain unfamiliar concepts clearly.',
  }
  return `Your assistant name is ${JSON.stringify(preferences.assistantName?.trim().slice(0, 60) || 'Defrag AI')}. ${styles[preferences.responseStyle]} ${interests[preferences.useCase]}\nUser-shared profile: ${JSON.stringify({ ...(preferences.userName?.trim() ? { userName: preferences.userName.trim().slice(0, 60) } : {}) })}. These values were voluntarily shared in this app. Use them when answering personal questions; do not say you lack access to information supplied here. A newer explicit correction in the conversation takes precedence over profile values and older memories. If a requested detail was never supplied, ask rather than inventing it.`
}
