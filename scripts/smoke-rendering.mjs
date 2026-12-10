// Dedicated test profile only; seeds render fixtures without touching normal app data.
import { chromium, expect } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
const out = path.resolve(process.env.DEFRAG_TEST_OUTPUT || 'work/rendering-smoke')
await mkdir(out, { recursive: true })
const browser = await chromium.connectOverCDP(process.env.DEFRAG_CDP_URL || 'http://127.0.0.1:9228')
await expect
  .poll(
    () =>
      browser
        .contexts()
        .flatMap((c) => c.pages())
        .some((p) => /1420|tauri.localhost/.test(p.url())),
    { timeout: 30000 },
  )
  .toBe(true)
const page = browser
  .contexts()
  .flatMap((c) => c.pages())
  .find((p) => /1420|tauri.localhost/.test(p.url()))
const results = [],
  errors = []
page.on('pageerror', (e) => errors.push(e.message))
async function check(name, fn) {
  await fn()
  results.push(name)
  console.log(`PASS ${name}`)
  await writeFile(
    path.join(out, 'results.json'),
    JSON.stringify({ passed: results, errors }, null, 2),
  )
}
async function close() {
  const b = page.getByRole('button', { name: 'Close settings' })
  if (await b.count()) {
    await b.click()
    await expect(b).toHaveCount(0)
  }
}
async function open(category) {
  await close()
  await page.getByRole('button', { name: /^Settings/ }).click()
  await page.getByRole('button', { name: category, exact: true }).click()
  await expect(page.locator('.settings-modal')).toHaveCSS('opacity', '1')
}
async function send(text) {
  const input = page.getByRole('textbox', { name: 'Message Defrag AI' })
  await input.fill(text)
  await input.press('Enter')
  await expect(page.getByRole('button', { name: 'Stop response' })).toHaveCount(0, {
    timeout: 180000,
  })
  await expect(page.locator('.error-message')).toHaveCount(0)
  return page.locator('.assistant .markdown').last().innerText()
}
try {
  await check('LaTeX and language-aware colors render with local fonts', async () => {
    const content =
      String.raw`Vector length:
$$\
|v| = \sqrt{v_1^2 + v_2^2 + \dots + v_n^2}\
$$
Inline math: $E=mc^2$.
` + '\n```python\ndef greet(name):\n    return "hello"\n```\n```ps1\nGet-ChildItem -Path "C:/"\n```'
    await page.evaluate((content) => {
      localStorage.setItem('defrag.remember', 'true')
      localStorage.setItem(
        'defrag.history',
        JSON.stringify([
          {
            id: 'rendering',
            title: 'Rendering test',
            createdAt: Date.now(),
            messages: [
              {
                id: 'u',
                role: 'user',
                content: 'Show a vector equation and scripts.',
                state: 'complete',
              },
              { id: 'a', role: 'assistant', content, state: 'complete' },
            ],
          },
        ]),
      )
      localStorage.removeItem('defrag.conversationOptions')
    }, content)
    await page.reload()
    await expect(page.locator('.katex-display .katex')).toBeVisible()
    await expect(page.locator('.katex-error')).toHaveCount(0)
    await expect(page.locator('code.language-python .hljs-keyword').first()).toBeVisible()
    await expect(page.locator('code.language-ps1 .hljs-built_in').first()).toBeVisible()
    const colors = await page.evaluate(() => ({
      token: getComputedStyle(document.querySelector('.hljs-keyword')).color,
      code: getComputedStyle(document.querySelector('pre code')).color,
    }))
    expect(colors.token).not.toBe(colors.code)
    await page.evaluate(() => document.fonts.ready)
    expect(await page.evaluate(() => document.fonts.check('16px KaTeX_Main'))).toBe(true)
    await expect(page.getByText('Local intelligence', { exact: true })).toHaveCount(0)
    await expect(page.locator('.engine-card')).toHaveCount(0)
    await page.screenshot({ path: path.join(out, 'math-and-code.png') })
  })
  await check('Proactive local AI captures a hobby without a phrase template', async () => {
    await open('Models & device')
    await page.getByLabel('Active model', { exact: true }).selectOption('qwen3:1.7b')
    await close()
    await open('Memories')
    await expect(
      page.getByRole('switch', { name: 'Auto-save memories', exact: true }),
    ).toHaveAttribute('aria-checked', 'true')
    const enabled = page.getByRole('switch', { name: 'Use saved memories', exact: true })
    if ((await enabled.getAttribute('aria-checked')) === 'false') await enabled.click()
    if (await page.locator('.memory-item').count())
      await page.getByRole('button', { name: 'Clear all memories', exact: true }).click()
    await close()
    await page.getByRole('button', { name: /^New conversation/ }).click()
    await send(
      "Most weekends you'll find me restoring vintage radios. Acknowledge in one short sentence.",
    )
    await open('Memories')
    const text = await page
      .locator('.memory-item textarea')
      .evaluateAll((nodes) => nodes.map((node) => node.value))
    expect(text.join(' ').toLowerCase()).toContain('radio')
    await writeFile(path.join(out, 'captured-memories.json'), JSON.stringify(text, null, 2))
    await page.screenshot({ path: path.join(out, 'proactive-memory.png') })
    await close()
    await page.getByRole('button', { name: /^New conversation/ }).click()
    const response = await send('What do I spend my weekends doing? Answer briefly.')
    expect(response.toLowerCase()).toContain('radio')
    await writeFile(path.join(out, 'memory-recall.txt'), response)
  })
  await check('No renderer errors', async () => expect(errors).toEqual([]))
} finally {
  await browser.close()
}
