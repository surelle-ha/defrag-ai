// @vitest-environment jsdom
import { it, expect } from 'vitest'
import { renderLiteralCode } from '../../app/utils/markdown'

it('renders the submitted source literally, including nested fences, math and hostile HTML', () => {
  const source = 'text = "```\\n$$ \\sqrt{x} $$\\n<img src=x onerror=alert(1)>"\nprint(text)'
  const root = document.createElement('div')
  root.innerHTML = renderLiteralCode(source, 'python')
  expect(root.querySelector('code')!.textContent).toBe(source)
  expect(root.querySelectorAll('img, script, .katex')).toHaveLength(0)
  expect(root.querySelector('code')!.classList.contains('language-python')).toBe(true)
  expect(root.querySelectorAll('button.copy-code')).toHaveLength(1)
})
