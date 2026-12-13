// Run only against your own dedicated test instance, started with:
// $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--remote-debugging-port=9227'; pnpm desktop
// Never enable remote debugging in a distributed build.
import { chromium, expect } from '@playwright/test'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const out = path.resolve(process.env.DEFRAG_TEST_OUTPUT || 'work/native-smoke')
await mkdir(out, { recursive: true })
const browser = await chromium.connectOverCDP(process.env.DEFRAG_CDP_URL || 'http://127.0.0.1:9227')
await expect
  .poll(
    () =>
      browser
        .contexts()
        .flatMap((c) => c.pages())
        .some((p) => /127\.0\.0\.1:1420|tauri\.localhost/.test(p.url())),
    { timeout: 30000 },
  )
  .toBe(true)
const page = browser
  .contexts()
  .flatMap((c) => c.pages())
  .find((p) => /127\.0\.0\.1:1420|tauri\.localhost/.test(p.url()))
if (!page) throw new Error('Defrag AI test WebView was not found.')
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
  await writeFile(
    path.join(out, 'results.json'),
    JSON.stringify({ passed: results, errors }, null, 2),
  )
  console.log(`PASS ${name}`)
}

try {
  await check('First-open Stepper and saved customization', async () => {
    await page.evaluate(() => {
      localStorage.removeItem('defrag.preferences')
      localStorage.removeItem('defrag.history')
      localStorage.removeItem('defrag.remember')
    })
    await page.reload()
    const dialog = page.getByRole('dialog', { name: 'Welcome to Defrag.' })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('heading', { name: 'What brings you here?' })).toBeVisible()
    await page.screenshot({ path: path.join(out, 'onboarding.png') })
    await dialog.getByRole('button', { name: 'Code & problem solving' }).click()
    await dialog.getByRole('button', { name: 'Continue', exact: true }).click()
    await dialog.getByRole('button', { name: 'Keep it brief' }).click()
    await dialog.getByRole('button', { name: 'Back', exact: true }).click()
    await expect(dialog.getByRole('button', { name: 'Code & problem solving' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await dialog.getByRole('button', { name: 'Continue', exact: true }).click()
    await expect(dialog.getByRole('button', { name: 'Keep it brief' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await dialog.getByRole('button', { name: 'Continue', exact: true }).click()
    await dialog.getByLabel('Choose a local model').selectOption('qwen3:0.6b')
    await expect(
      dialog.getByRole('checkbox', { name: 'Remember conversations on this device' }),
    ).not.toBeChecked()
    await dialog.getByRole('button', { name: 'Open workspace', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    expect(
      await page.evaluate(() => JSON.parse(localStorage.getItem('defrag.preferences'))),
    ).toEqual({ version: 1, useCase: 'coding', responseStyle: 'concise' })
    await page.reload()
    await expect(dialog).toHaveCount(0)
    await page.getByRole('button', { name: /^Settings/ }).click()
    await page.getByRole('button', { name: 'Preferences', exact: true }).click()
    await page.getByRole('button', { name: 'Customize', exact: true }).click()
    await expect(dialog.getByRole('button', { name: 'Code & problem solving' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await dialog.getByRole('button', { name: 'A little of everything' }).click()
    await dialog.getByRole('button', { name: 'Continue', exact: true }).click()
    await dialog.getByRole('button', { name: 'A little context' }).click()
    await dialog.getByRole('button', { name: 'Continue', exact: true }).click()
    await dialog.getByRole('button', { name: 'Open workspace', exact: true }).click()
  })
  await check('SwipeToast notification and swipe dismissal', async () => {
    const toast = page.locator('[data-dismissible][data-phase="open"]')
    await expect(toast).toContainText('Your space is ready')
    const card = toast.locator('[role="status"]')
    const box = await card.boundingBox()
    await page.mouse.move(box.x + 30, box.y + 25)
    await page.mouse.down()
    await page.mouse.move(box.x + 30, box.y + 30, { steps: 2 })
    await page.mouse.move(box.x + 30, box.y + 110, { steps: 8 })
    await page.mouse.up()
    await expect(toast).toHaveCount(0)
  })
  await check('Native backend and verified Hugging Face model', async () => {
    const status = await invoke('engine_status')
    expect(status.ready).toBe(true)
    expect(status.models.length).toBeGreaterThan(0)
  })
  await check('Windows capture exclusion readback', async () => {
    const status = await invoke('protection_status')
    expect(status.active).toBe(true)
    expect(status.affinity).toBe(0x11)
    if (process.env.DEFRAG_ALLOW_SHORTCUT_CONFLICT === '1') {
      if (status.shortcutError) expect(status.shortcutError).toContain('already registered')
    } else expect(status.shortcutError).toBeNull()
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
    await expect(page.locator('.conversation-thought[data-working]')).toBeVisible()
    await page.screenshot({ path: path.join(out, 'thinking.png') })
    await expect(
      page.locator('.assistant .markdown:not(.annotation-content)').last(),
    ).toContainText('Defrag AI is running locally', { timeout: 180000 })
    await expect(page.getByRole('button', { name: 'Stop response' })).toHaveCount(0, {
      timeout: 180000,
    })
    await expect(page.locator('.error-message')).toHaveCount(0)
    await expect(page.locator('.conversation-thought').last()).toContainText('Prepared in')
  })
  await check('Follow-up conversation context', async () => {
    await page
      .getByRole('textbox', { name: 'Message Defrag AI' })
      .fill('What exact sentence did you just say? Repeat it, without any explanation.')
    await page.getByRole('button', { name: 'Send message', exact: true }).click()
    await expect(
      page.locator('.assistant .markdown:not(.annotation-content)').last(),
    ).toContainText('Defrag AI is running locally', { timeout: 180000 })
    await expect(page.getByRole('button', { name: 'Stop response' })).toHaveCount(0, {
      timeout: 180000,
    })
  })
  await page.screenshot({ path: path.join(out, 'chat.png') })
  await check('Stop generation', async () => {
    await page.getByRole('button', { name: /^New conversation/ }).click()
    await page
      .getByRole('textbox', { name: 'Message Defrag AI' })
      .fill('Write a detailed 2000-word guide to learning programming, with many examples.')
    await page.getByRole('button', { name: 'Send message', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Stop response' })).toBeVisible()
    await page.getByRole('button', { name: 'Stop response' }).click({ force: true })
    await expect(page.getByRole('button', { name: 'Stop response' })).toHaveCount(0, {
      timeout: 15000,
    })
    await expect(page.locator('.error-message')).toHaveCount(0)
  })
  await check('Settings and in-memory history default', async () => {
    await page.getByRole('button', { name: /^Settings/ }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByRole('button', { name: 'Conversations', exact: true }).click()
    await expect(page.getByRole('switch', { name: 'Remember conversations' })).toHaveAttribute(
      'aria-checked',
      'false',
    )
    await expect(page.locator('.settings-modal')).toHaveCSS('opacity', '1')
    await page.screenshot({ path: path.join(out, 'settings.png') })
    await page.getByRole('button', { name: 'Close settings' }).click()
    await page.reload()
    await expect(page.locator('h1')).toContainText('Clear your mind.')
    expect(await page.evaluate(() => localStorage.getItem('defrag.history'))).toBeNull()
  })
  const catalog = JSON.parse(await readFile(new URL('../models.json', import.meta.url), 'utf8'))
  if (process.env.DEFRAG_INSTALL_ALL === '1') {
    await page.getByRole('button', { name: /^Settings/ }).click()
    for (const model of catalog) {
      if ((await invoke('engine_status')).models.some((m) => m.name === model.id)) continue
      await check(`Download and verify through Settings: ${model.id}`, async () => {
        await page.getByRole('button', { name: `Download ${model.label}`, exact: true }).click()
        await expect(page.locator('.download-progress')).toBeVisible()
        await expect
          .poll(
            async () => (await invoke('engine_status')).models.some((m) => m.name === model.id),
            { timeout: 900000, intervals: [1000, 3000, 5000] },
          )
          .toBe(true)
        await expect(page.locator('.download-progress')).toHaveCount(0, { timeout: 30000 })
        await expect(page.locator('.error-message')).toHaveCount(0)
      })
    }
    await page.getByRole('button', { name: 'Close settings' }).click()
  }
  const responses = []
  for (const installed of (await invoke('engine_status')).models) {
    if (catalog.find((m) => m.id === installed.name)?.images) continue // Vision has a dedicated image test.
    await check(`Local inference through UI: ${installed.name}`, async () => {
      await page.getByRole('button', { name: /^New conversation/ }).click()
      await page.getByRole('button', { name: /^Settings/ }).click()
      await page.getByLabel('Active model', { exact: true }).selectOption(installed.name)
      await page.getByRole('button', { name: 'Close settings' }).click()
      const started = Date.now()
      await page
        .getByRole('textbox', { name: 'Message Defrag AI' })
        .fill('What is 2 + 2? Answer in one short sentence.')
      await page.getByRole('button', { name: 'Send message', exact: true }).click()
      await expect(page.getByRole('button', { name: 'Stop response' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Stop response' })).toHaveCount(0, {
        timeout: 240000,
      })
      await expect(page.locator('.error-message')).toHaveCount(0)
      await expect(
        page.locator('.assistant .markdown:not(.annotation-content)').last(),
      ).not.toBeEmpty()
      const answer = await page
        .locator('.assistant .markdown:not(.annotation-content)')
        .last()
        .innerText()
      responses.push({ model: installed.name, answer, elapsedMs: Date.now() - started })
      await writeFile(path.join(out, 'model-responses.json'), JSON.stringify(responses, null, 2))
    })
  }
  await page.getByRole('button', { name: /^Settings/ }).click()
  await page
    .getByLabel('Active model', { exact: true })
    .selectOption('qwen3:1.7b')
    .catch(() => {})
  await expect(page.locator('.settings-modal')).toHaveCSS('opacity', '1')
  await page.screenshot({ path: path.join(out, 'all-models.png') })
  await page.getByRole('button', { name: 'Close settings' }).click()
  await check('No renderer errors', async () => expect(errors).toEqual([]))
  await writeFile(
    path.join(out, 'results.json'),
    JSON.stringify({ passed: results, errors }, null, 2),
  )
} finally {
  await invoke('set_capture_protection', { enabled: true }).catch(() => {})
  await browser.close()
}
