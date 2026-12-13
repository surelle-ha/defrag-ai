export async function copyCode(event: MouseEvent, content?: string) {
  const target = (event.target as HTMLElement).closest<HTMLButtonElement>('button.copy-code')
  if (!target) return
  try {
    await navigator.clipboard.writeText(
      content ?? target.parentElement?.querySelector('code')?.textContent ?? '',
    )
    target.textContent = 'Copied'
    target.dataset.state = 'copied'
    target.setAttribute('aria-label', 'Code copied')
    setTimeout(() => {
      if (target.isConnected) {
        target.textContent = 'Copy code'
        delete target.dataset.state
        target.setAttribute('aria-label', 'Copy code')
      }
    }, 1500)
  } catch {
    target.textContent = 'Copy failed'
  }
}
