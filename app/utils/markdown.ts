import { Marked } from 'marked'
import markedKatex from 'marked-katex-extension'
import { markedHighlight } from 'marked-highlight'
import katex from 'katex'
import hljs from 'highlight.js/lib/common'
import powershell from 'highlight.js/lib/languages/powershell'
import dos from 'highlight.js/lib/languages/dos'
import DOMPurify from 'dompurify'

hljs.registerLanguage('powershell', powershell)
hljs.registerLanguage('dos', dos)
const aliases: Record<string, string> = {
  vue: 'xml',
  html: 'xml',
  js: 'javascript',
  ts: 'typescript',
  python3: 'python',
  ps1: 'powershell',
  shell: 'bash',
  shellscript: 'bash',
  cmd: 'dos',
  bat: 'dos',
  batch: 'dos',
}

export function normalizeMath(source: string) {
  // Keep code fences and inline code literal, including while a fence is streaming.
  return source
    .split(/(```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]+`)/g)
    .map((part, i) =>
      i % 2
        ? part
        : part
            .replace(/(?<!\\)\\\[([\s\S]*?)\\\]/g, (_match, math: string) => `\n$$\n${math}\n$$\n`)
            .replace(/(?<!\\)\\\(([\s\S]*?)\\\)/g, (_match, math: string) => `$${math}$`)
            .replace(/\$\$\\[ \t]*\r?\n/g, () => '$$\n')
            .replace(/(?<!\\)\\[ \t]*(\r?\n[ \t]*\$\$)/g, '$1')
            .replace(
              /(?:^|\n)[ \t]*\$\$[ \t]*\n([\s\S]*?)\n[ \t]*\$\$(?=[ \t]*(?:\n|$))/g,
              (_match, body: string) => `\n\n$$\n${body}\n$$\n\n`,
            ),
    )
    .join('')
}

export function renderLiteralCode(source: string, language: string): string {
  const pre = document.createElement('pre')
  const code = document.createElement('code')
  const selected = aliases[language.toLowerCase()] || language.toLowerCase()
  code.className = 'hljs'
  if (/^[a-z0-9-]+$/.test(selected) && hljs.getLanguage(selected)) {
    code.classList.add(`language-${selected}`)
    code.innerHTML = DOMPurify.sanitize(
      hljs.highlight(source, { language: selected, ignoreIllegals: true }).value,
      {
        ALLOWED_TAGS: ['span'],
        ALLOWED_ATTR: ['class'],
      },
    )
  } else code.textContent = source
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'copy-code'
  button.textContent = 'Copy code'
  button.setAttribute('aria-label', 'Copy code')
  pre.append(code, button)
  return pre.outerHTML
}

export function renderMarkdown(content: string): string {
  const math = new Map<string, string>()
  const prefix = crypto.randomUUID()
  const extension = markedKatex({
    throwOnError: false,
    trust: false,
    output: 'html',
    maxExpand: 500,
    maxSize: 20,
  })
  for (const entry of extension.extensions || []) {
    if ('renderer' in entry)
      entry.renderer = (token) => {
        const value = token as typeof token & { text: string; displayMode: boolean }
        const id = `${prefix}-${math.size}`
        math.set(
          id,
          katex.renderToString(value.text, {
            throwOnError: false,
            trust: false,
            output: 'html',
            maxExpand: 500,
            maxSize: 20,
            displayMode: value.displayMode,
          }),
        )
        return 'level' in entry && entry.level === 'block'
          ? `<div data-defrag-math="${id}"></div>\n`
          : `<span data-defrag-math="${id}"></span>`
      }
  }
  const parser = new Marked(
    extension,
    markedHighlight({
      emptyLangClass: 'hljs',
      langPrefix: 'hljs language-',
      highlight(code, language) {
        const selected = aliases[language.toLowerCase()] || language.toLowerCase()
        if (selected && hljs.getLanguage(selected))
          return hljs.highlight(code, { language: selected, ignoreIllegals: true }).value
        if (!selected && code.length <= 20000)
          return hljs.highlightAuto(code, [
            'javascript',
            'python',
            'bash',
            'powershell',
            'rust',
            'json',
            'sql',
            'xml',
            'css',
            'cpp',
          ]).value
        return hljs.highlight(code, { language: 'plaintext' }).value
      },
    }),
  )
  const sanitized = DOMPurify.sanitize(
    parser.parse(normalizeMath(content), { async: false, breaks: true }),
    {
      FORBID_TAGS: [
        'button',
        'img',
        'a',
        'video',
        'audio',
        'iframe',
        'style',
        'form',
        'input',
        'svg',
        'math',
      ],
      FORBID_ATTR: ['style', 'src', 'srcset'],
    },
  )
  const template = document.createElement('template')
  template.innerHTML = sanitized
  // Only trusted KaTeX output may add the layout styles/SVG needed for math.
  // Model-provided HTML is sanitized before these unpredictable placeholders are replaced.
  for (const placeholder of template.content.querySelectorAll('[data-defrag-math]')) {
    const rendered = math.get(placeholder.getAttribute('data-defrag-math') || '')
    if (rendered) placeholder.innerHTML = rendered
    placeholder.removeAttribute('data-defrag-math')
  }
  for (const pre of template.content.querySelectorAll('pre')) {
    if (!pre.querySelector('code')) continue
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'copy-code'
    button.textContent = 'Copy code'
    button.setAttribute('aria-label', 'Copy code')
    button.title = 'Copy code'
    pre.append(button)
  }
  return template.innerHTML
}
