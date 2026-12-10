// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { normalizeMath, renderMarkdown } from '../../app/utils/markdown'

function fragment(source: string) {
  const node = document.createElement('div')
  node.innerHTML = renderMarkdown(source)
  return node
}
describe('math and code rendering', () => {
  it('adds trusted copy controls only to code blocks and preserves the raw code text', () => {
    const node = fragment(
      '```javascript\nconst label = "<Newton>";\n```\n<button class="copy-code" onclick="alert(1)">Fake control</button>',
    )
    expect(node.querySelectorAll('button.copy-code')).toHaveLength(1)
    expect(node.querySelector('pre code')?.textContent).toBe('const label = "<Newton>";\n')
    expect(node.querySelector('button.copy-code')?.textContent).toBe('Copy code')
    expect(node.querySelector('[onclick]')).toBeNull()
  })
  it('renders the user vector formula with stray Markdown line-break slashes', () => {
    const source = String.raw`Vector length:
$$\
|v| = \sqrt{v_1^2 + v_2^2 + \dots + v_n^2}\
$$`
    const node = fragment(source)
    expect(node.querySelector('.katex-display .katex')).not.toBeNull()
    expect(node.querySelector('.katex-error')).toBeNull()
    expect(node.textContent).not.toContain('$$')
    expect(node.querySelector('.sqrt')).not.toBeNull()
  })
  it('supports inline and bracket delimiters while leaving code literal', () => {
    expect(fragment(String.raw`Length $x^2$ and \(y^2\).`).querySelectorAll('.katex')).toHaveLength(
      2,
    )
    expect(fragment(String.raw`\[\frac{a}{b}\]`).querySelector('.katex-display')).not.toBeNull()
    const source = '```latex\n$$\\\nx^2\\\n$$\n```\n`$literal$`'
    expect(normalizeMath(source)).toBe(source)
    expect(fragment(source).querySelector('.katex')).toBeNull()
  })
  it('highlights named languages, script aliases, and unlabeled code', () => {
    const node = fragment(
      '```python\ndef greet(name):\n    return "hello"\n```\n```ps1\nGet-ChildItem -Path "C:/"\n```\n```\nconst answer = 42;\n```',
    )
    expect(node.querySelector('code.language-python .hljs-keyword')).not.toBeNull()
    expect(node.querySelector('code.language-ps1 .hljs-built_in')).not.toBeNull()
    expect(node.querySelectorAll('code.hljs')).toHaveLength(3)
    expect(node.querySelectorAll('.hljs-string').length).toBeGreaterThan(0)
  })
  it('keeps unknown languages readable and removes hostile model HTML', () => {
    const node = fragment(
      '```unknownlang\n<script>alert(1)</script>\n```\n<img src="https://example.com/pixel" onerror="alert(1)"><span style="background:url(https://example.com/pixel)">unsafe</span><svg onload="alert(1)"></svg>[link](https://example.com)',
    )
    expect(node.querySelector('code')?.textContent).toContain('<script>')
    expect(node.querySelector('script,img,a,svg,style')).toBeNull()
    expect(node.querySelector('[style],[onerror],[onload]')).toBeNull()
  })
  it('does not enable trusted LaTeX HTML or remote resources', () => {
    const node = fragment(
      String.raw`$\href{https://example.com}{remote}$ $\includegraphics{https://example.com/image.png}$`,
    )
    expect(node.querySelector('a,img,iframe')).toBeNull()
    expect(node.querySelector('[src],[href]')).toBeNull()
  })
})
