// Run only against your own development instance, started with:
// $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--remote-debugging-port=9227'; pnpm desktop
// Never enable remote debugging in a distributed build.
import { chromium, expect } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const out = path.resolve(process.env.DEFRAG_TEST_OUTPUT || 'work/native-smoke')
await mkdir(out, { recursive: true })
const browser = await chromium.connectOverCDP(process.env.DEFRAG_CDP_URL || 'http://127.0.0.1:9227')
const page = browser
  .contexts()
  .flatMap((c) => c.pages())
  .find((p) => /127\.0\.0\.1:1420|tauri\.localhost/.test(p.url()))
if (!page) throw new Error('Defrag AI development WebView was not found.')
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const invoke = (command, args = {}) =>
  page.evaluate(({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args), {
    command,
    args,
  })
const results = []
async function check(name, fn) {
  await fn()
  results.push(name)
  console.log(`PASS ${name}`)
}

try {
  await check('Native backend and verified Hugging Face model', async () => {
    const status = await invoke('engine_status')
    expect(status.ready).toBe(true)
    expect(status.models.length).toBeGreaterThan(0)
  })
  await check('Windows capture exclusion readback', async () => {
    const status = await invoke('protection_status')
    expect(status.active).toBe(true)
    expect(status.affinity).toBe(0x11)
    expect(status.shortcutError).toBeNull()
    expect((await invoke('set_capture_protection', { enabled: false })).active).toBe(false)
    expect((await invoke('set_capture_protection', { enabled: true })).active).toBe(true)
  })
  await check('Pin control', async () => {
    await invoke('set_always_on_top', { enabled: true })
    await invoke('set_always_on_top', { enabled: false })
  })
  await page.screenshot({ path: path.join(out, 'welcome.png') })
  await check('Streamed local response through the chat UI', async () => {
    await page
      .getByRole('textbox', { name: 'Message Defrag AI' })
      .fill('Reply with exactly this sentence: Defrag AI is running locally.')
    await page.getByRole('button', { name: 'Send message', exact: true }).click()
    await expect(page.locator('.assistant .markdown').last()).toContainText(
      'Defrag AI is running locally',
      { timeout: 180000 },
    )
    await expect(page.getByRole('button', { name: 'Stop response' })).toHaveCount(0, {
      timeout: 180000,
    })
    await expect(page.locator('.error-message')).toHaveCount(0)
  })
  await check('Follow-up conversation context', async () => {
    await page
      .getByRole('textbox', { name: 'Message Defrag AI' })
      .fill('What exact sentence did you just say? Repeat it, without any explanation.')
    await page.getByRole('button', { name: 'Send message', exact: true }).click()
    await expect(page.locator('.assistant .markdown').last()).toContainText(
      'Defrag AI is running locally',
      { timeout: 180000 },
    )
    await expect(page.getByRole('button', { name: 'Stop response' })).toHaveCount(0, {
      timeout: 180000,
    })
  })
  await page.screenshot({ path: path.join(out, 'chat.png') })
  await check('Stop generation', async () => {
    await page
      .getByRole('textbox', { name: 'Message Defrag AI' })
      .fill('Write a detailed 2000-word guide to learning programming, with many examples.')
    await page.getByRole('button', { name: 'Send message', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Stop response' })).toBeVisible()
    await page.getByRole('button', { name: 'Stop response' }).click()
    await expect(page.getByRole('button', { name: 'Stop response' })).toHaveCount(0, {
      timeout: 15000,
    })
    await expect(page.locator('.error-message')).toHaveCount(0)
  })
  await check('Settings and in-memory history default', async () => {
    await page.getByRole('button', { name: /^Settings/ }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(page.getByRole('switch', { name: 'Remember conversations' })).toHaveAttribute(
      'aria-checked',
      'false',
    )
    await page.screenshot({ path: path.join(out, 'settings.png') })
    await page.getByRole('button', { name: 'Close settings' }).click()
    await page.reload()
    await expect(page.locator('h1')).toContainText('Clear your mind.')
    expect(await page.evaluate(() => localStorage.getItem('defrag.history'))).toBeNull()
  })
  await check('No renderer errors', async () => expect(errors).toEqual([]))
  await writeFile(
    path.join(out, 'results.json'),
    JSON.stringify({ passed: results, errors }, null, 2),
  )
} finally {
  await invoke('set_capture_protection', { enabled: true }).catch(() => {})
  await browser.close()
}
