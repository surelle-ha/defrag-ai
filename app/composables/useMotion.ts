import { animate, stagger } from 'animejs'

type MotionOptions = Parameters<typeof animate>[1]

export function useMotion() {
  let reduced =
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  let preference: MediaQueryList | undefined
  const active = new Set<{ targets: Element[]; finish: () => void }>()

  function run(target: Element | Element[], options: MotionOptions, done?: () => void) {
    if (reduced) {
      done?.()
      return
    }
    const targets = Array.isArray(target) ? target : [target]
    let finished = false
    const entry = {
      targets,
      finish: () => {
        if (finished) return
        finished = true
        animation.revert()
        active.delete(entry)
        done?.()
      },
    }
    const animation = animate(targets, {
      ease: 'out(3)',
      ...options,
      onComplete: () => entry.finish(),
    })
    active.add(entry)
  }

  function cancel(root: Element) {
    for (const entry of [...active]) {
      if (entry.targets.some((target) => target === root || root.contains(target))) entry.finish()
    }
  }

  function welcome(root: Element, done: () => void) {
    const elements = Array.from(
      root.querySelectorAll(
        '.welcome-topline, .welcome-symbol, h1, .welcome-description, .prompt-grid > button, .private-note',
      ),
    )
    run(elements, { opacity: [0, 1], y: [14, 0], duration: 450, delay: stagger(40) }, done)
  }

  function message(root: Element, done: () => void) {
    run(root, { opacity: [0, 1], y: [10, 0], duration: 260 }, done)
  }

  function openSettings(root: Element, done: () => void) {
    cancel(root)
    run(root, { opacity: [0, 1], duration: 180 })
    const panel = root.querySelector('.settings-modal')
    if (panel) run(panel, { opacity: [0, 1], y: [16, 0], scale: [0.97, 1], duration: 280 }, done)
    else done()
  }

  function closeSettings(root: Element, done: () => void) {
    cancel(root)
    const panel = root.querySelector('.settings-modal')
    if (panel) run(panel, { y: [0, 8], scale: [1, 0.985], duration: 150 })
    run(root, { opacity: [1, 0], duration: 160 }, done)
  }

  function changePreference() {
    reduced = preference?.matches ?? false
    if (reduced) for (const entry of [...active]) entry.finish()
  }
  onMounted(() => {
    preference = matchMedia('(prefers-reduced-motion: reduce)')
    changePreference()
    preference.addEventListener('change', changePreference)
  })
  onBeforeUnmount(() => {
    preference?.removeEventListener('change', changePreference)
    for (const entry of [...active]) entry.finish()
  })
  return { welcome, message, openSettings, closeSettings, cancel }
}
