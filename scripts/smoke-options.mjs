// Use a dedicated native test profile: this script seeds and clears test conversations.
import { chromium, expect } from '@playwright/test'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import path from 'node:path'
const appVersion = JSON.parse(
  await readFile(new URL('../package.json', import.meta.url), 'utf8'),
).version
const out = path.resolve(process.env.DEFRAG_TEST_OUTPUT || 'work/options-smoke')
await mkdir(out, { recursive: true })
const browser = await chromium.connectOverCDP(process.env.DEFRAG_CDP_URL || 'http://127.0.0.1:9227')
const page = browser
  .contexts()
  .flatMap((c) => c.pages())
  .find((p) => /1420|tauri.localhost/.test(p.url()))
if (!page) throw new Error('Test WebView not found.')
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
  if (await page.getByRole('button', { name: 'Close settings' }).count()) {
    await page.getByRole('button', { name: 'Close settings' }).click()
    await expect(page.getByRole('button', { name: 'Close settings' })).toHaveCount(0)
  }
}
async function open(category) {
  await close()
  await page.getByRole('button', { name: /^Settings/ }).click()
  await page.getByRole('button', { name: category, exact: true }).click()
  await expect(page.locator('.settings-modal')).toHaveCSS('opacity', '1')
}
async function toggle(name, value) {
  const control = page.getByRole('switch', { name, exact: true })
  if ((await control.getAttribute('aria-checked')) !== String(value)) await control.click()
}
async function choose(model) {
  await open('Models & device')
  await page.getByLabel('Active model', { exact: true }).selectOption(model)
  await close()
}
async function send(text) {
  const input = page.getByRole('textbox', { name: 'Message Defrag AI' })
  await input.fill(text)
  await input.press('Enter')
  await expect(page.getByRole('button', { name: 'Stop response' })).toHaveCount(0, {
    timeout: 180000,
  })
  await expect(page.locator('.error-message')).toHaveCount(0)
  await expect(page.locator('.assistant .markdown:not(.annotation-content)').last()).not.toBeEmpty()
  return page.locator('.assistant .markdown:not(.annotation-content)').last().innerText()
}
async function newChat() {
  await page.getByRole('button', { name: /^New conversation/ }).click()
}
try {
  await check('Aligned header, remaining storage, and About host details', async () => {
    await open('Models & device')
    await expect(page.locator('.storage-remaining')).toContainText('remaining storage')
    const centers = await page.evaluate(() =>
      ['.brand', '.brand-mark', '.model-picker'].map((s) => {
        const b = document.querySelector(s).getBoundingClientRect()
        return b.y + b.height / 2
      }),
    )
    expect(Math.max(...centers) - Math.min(...centers)).toBeLessThan(1.5)
    await expect(page.locator('.brand .version')).toHaveCount(0)
    await expect(page.locator('.titlebar .local-label')).toHaveCount(0)
    await expect(page.getByText('YOUR WORKSPACE', { exact: true })).toHaveCount(0)
    expect(
      (await page.locator('.settings-modal .modal-header').boundingBox()).height,
    ).toBeLessThanOrEqual(54)
    await page.getByRole('button', { name: 'About', exact: true }).click()
    await expect(page.locator('.about-brand')).toContainText(appVersion)
    await expect(page.locator('.device-details')).toContainText('Processor')
    await expect(page.locator('.device-details')).toContainText('x86_64')
    await page.screenshot({ path: path.join(out, 'about.png') })
    await close()
  })
  await choose('qwen3:1.7b')
  await check('Memory options persist; automatic facts are recalled across chats', async () => {
    await open('Memories')
    await toggle('Use saved memories', true)
    await page.getByRole('textbox', { name: 'Memory notebook', exact: true }).fill('')
    await toggle('Auto-save memories', true)
    await page.getByLabel('Memory profile', { exact: true }).selectOption('expanded')
    await page.reload()
    await open('Memories')
    await expect(
      page.getByRole('switch', { name: 'Auto-save memories', exact: true }),
    ).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByLabel('Memory profile', { exact: true })).toHaveValue('expanded')
    await close()
    await newChat()
    await send('My name is Willow.')
    await open('Memories')
    await expect(page.getByRole('textbox', { name: 'Memory notebook', exact: true })).toHaveValue(
      /My name is Willow\./,
    )
    await page.screenshot({ path: path.join(out, 'memory-options.png') })
    await close()
    await newChat()
    const response = await send('What is my name? Reply briefly.')
    expect(response).toContain('Willow')
    await writeFile(path.join(out, 'automatic-memory.txt'), response)
    await open('Memories')
    await toggle('Use saved memories', false)
    await expect(
      page.getByRole('switch', { name: 'Auto-save memories', exact: true }),
    ).toBeDisabled()
    await close()
    await newChat()
    await send('My name is Juniper.')
    await open('Memories')
    await expect(page.getByRole('textbox', { name: 'Memory notebook', exact: true })).toHaveValue(
      /My name is Willow\./,
    )
    await toggle('Use saved memories', true)
    await toggle('Auto-save memories', false)
    await page.getByLabel('Memory profile', { exact: true }).selectOption('balanced')
    await close()
  })
  await check('Long conversation compacts locally without removing visible turns', async () => {
    await open('Conversations')
    await toggle('Auto-compact long conversations', true)
    await close()
    await page.evaluate(() => {
      const messages = Array.from({ length: 12 }, (_, i) => ({
        id: `seed-${i}`,
        role: i % 2 ? 'assistant' : 'user',
        state: 'complete',
        content: `${i === 0 ? 'Our project codename is ORCHID. Preserve it.' : 'Continue the project review.'} ${'We will verify the interface, keep content local, and track the next steps. '.repeat(26)}`,
      }))
      localStorage.setItem(
        'defrag.history',
        JSON.stringify([
          { id: 'compaction-test', title: 'Compaction test', createdAt: Date.now(), messages },
        ]),
      )
      localStorage.setItem('defrag.remember', 'true')
    })
    await page.reload()
    const response = await send(
      'What project codename did I share at the start? Reply with just the codename.',
    )
    expect(response.toUpperCase()).toContain('ORCHID')
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('defrag.history'))[0])
    expect(saved.summary.text.toUpperCase()).toContain('ORCHID')
    expect(saved.summary.throughId).toBe('seed-7')
    expect(saved.messages).toHaveLength(14)
    await writeFile(
      path.join(out, 'compaction.json'),
      JSON.stringify({ summary: saved.summary, answer: response }, null, 2),
    )
    await page.screenshot({ path: path.join(out, 'compacted-chat.png') })
    await open('Conversations')
    await toggle('Auto-compact long conversations', false)
    await close()
    const input = page.getByRole('textbox', { name: 'Message Defrag AI' })
    await input.fill('Another short question')
    await input.press('Enter')
    await expect(page.locator('.error-message')).toContainText('conversation is full')
    await open('Conversations')
    await toggle('Auto-compact long conversations', true)
    await toggle('Remember conversations', false)
    await close()
    await page.getByRole('button', { name: 'Dismiss error', exact: true }).click()
  })
  await check('Uploaded images open, zoom, close with Escape, and restore focus', async () => {
    await choose('smolvlm:256m')
    await newChat()
    const data = await page.evaluate(() => {
      const c = document.createElement('canvas')
      c.width = 256
      c.height = 256
      const ctx = c.getContext('2d')
      ctx.fillStyle = 'blue'
      ctx.fillRect(0, 0, 256, 256)
      return c.toDataURL('image/png').split(',')[1]
    })
    await page.getByLabel('Image file', { exact: true }).setInputFiles({
      name: 'preview.png',
      mimeType: 'image/png',
      buffer: Buffer.from(data, 'base64'),
    })
    await page.getByRole('button', { name: 'View image preview.png', exact: true }).click()
    const viewer = page.getByRole('dialog', { name: 'Image viewer: preview.png', exact: true })
    await expect(viewer).toBeVisible()
    await viewer.getByRole('button', { name: 'Zoom image', exact: true }).click()
    await expect(viewer.getByRole('button', { name: 'Fit image', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await page.screenshot({ path: path.join(out, 'image-viewer.png') })
    await page.keyboard.press('Escape')
    await expect(viewer).toHaveCount(0)
    await expect(
      page.getByRole('button', { name: 'View image preview.png', exact: true }),
    ).toBeFocused()
    await send('What color is this image?')
    await page.getByRole('button', { name: 'View image preview.png', exact: true }).click()
    await expect(viewer).toBeVisible()
    await viewer.getByRole('button', { name: 'Close image viewer' }).click()
    await expect(viewer).toHaveCount(0)
    await choose('qwen3:1.7b')
  })
  await check('No renderer errors', async () => expect(errors).toEqual([]))
} finally {
  await browser.close()
}
