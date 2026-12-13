// Dedicated test WebView profile only. Seeds fixture history and closes the test app afterward.
import { chromium, expect } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
const out = path.resolve(process.env.DEFRAG_TEST_OUTPUT || 'work/vuebits-smoke')
await mkdir(out, { recursive: true })
const browser = await chromium.connectOverCDP(process.env.DEFRAG_CDP_URL || 'http://127.0.0.1:9227')
await expect
  .poll(
    () =>
      browser
        .contexts()
        .flatMap((c) => c.pages())
        .some((p) => /tauri.localhost|1420/.test(p.url())),
    { timeout: 30000 },
  )
  .toBe(true)
const page = browser
  .contexts()
  .flatMap((c) => c.pages())
  .find((p) => /tauri.localhost|1420/.test(p.url()))
if (!page) throw new Error('Dedicated test WebView not found.')
const call = (cmd, args = {}) =>
  page.evaluate(({ cmd, args }) => window.__TAURI_INTERNALS__.invoke(cmd, args), { cmd, args })
const results = [],
  errors = []
const evidence = {}
page.on('pageerror', (e) => errors.push(e.message))
async function save() {
  await writeFile(
    path.join(out, 'results.json'),
    JSON.stringify({ results, errors, evidence }, null, 2),
  )
}
async function check(name, fn) {
  await fn()
  results.push(name)
  console.log('PASS ' + name)
  await save()
}
const input = () => page.getByRole('textbox', { name: 'Message Defrag AI', exact: true })
async function waitReply() {
  await expect(page.getByRole('button', { name: 'Stop response', exact: true })).toHaveCount(0, {
    timeout: 180000,
  })
  await expect(page.locator('.error-message')).toHaveCount(0)
}
async function model(key) {
  await page.getByRole('button', { name: 'Choose model', exact: true }).click()
  await page.getByRole('option', { name: new RegExp(key) }).click()
}
try {
  await page.evaluate(() => {
    localStorage.setItem(
      'defrag.preferences',
      JSON.stringify({
        version: 1,
        useCase: 'general',
        responseStyle: 'balanced',
        userName: 'Alex',
        assistantName: 'Defrag AI',
      }),
    )
    localStorage.setItem('defrag.remember', 'true')
    localStorage.setItem('defrag.history', '[]')
    localStorage.setItem('defrag.model', 'qwen3:0.6b')
    localStorage.setItem('defrag.memoryEnabled', 'false')
    localStorage.setItem(
      'defrag.conversationOptions',
      JSON.stringify({ autoCompact: true, autoSaveMemories: false, memoryProfile: 'balanced' }),
    )
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(input()).toBeVisible()
  await check('PromptBar selects real installed models and removes the topbar picker', async () => {
    await expect(page.locator('.titlebar .model-picker')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Choose model' })).toContainText('0.6B')
    await model('1.7B')
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('defrag.model')))
      .toBe('qwen3:1.7b')
    await model('0.6B')
    await input().fill('A draft that stays while menus open')
    await page.getByRole('button', { name: 'Add files and sources' }).click()
    await expect(page.getByRole('option', { name: /Attach document/ })).toBeVisible()
    await input().press('Escape')
    await expect(input()).toHaveValue('A draft that stays while menus open')
    expect((await call('protection_status')).affinity).toBe(17)
  })
  await check(
    'Short requests use LatticeLoader and TextType animates the actual streamed reply',
    async () => {
      await input().fill('Write one friendly sentence containing the word orbit.')
      await page.getByRole('button', { name: 'Send message' }).click()
      await expect(page.locator('.assistant .ll-root').last()).toBeVisible()
      await expect(page.locator('.assistant .text-type--stream').last()).toBeVisible({
        timeout: 180000,
      })
      await expect(page.locator('.assistant .text-type__cursor').last()).toBeVisible()
      await waitReply()
      await expect(
        page.locator('.assistant .markdown:not(.annotation-content)').last(),
      ).not.toBeEmpty()
      await expect(page.locator('.assistant .message-empty')).toHaveCount(0)
      await expect(page.locator('.assistant .text-type__cursor')).toHaveCount(0)
      const history = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('defrag.history') || '[]'),
      )
      const message = history[0].messages.at(-1)
      expect(message.loader).toBe('lattice')
      expect(
        (
          await page.locator('.assistant .markdown:not(.annotation-content)').last().innerText()
        ).trim(),
      ).toBe(message.content.trim())
      evidence.firstReply = message.content
      await page.screenshot({ path: path.join(out, 'chat.png') })
    },
  )
  await check(
    'Profile shows persistent runtime counts and a signed, editable impact estimate',
    async () => {
      const before = await call('usage_status')
      expect(before.generatedTokens).toBeGreaterThan(0)
      expect(before.userMessages).toBe(1)
      expect(before.assistantReplies).toBe(1)
      expect(before.seconds).toBeGreaterThan(0)
      await page.getByRole('button', { name: 'Open profile' }).click()
      await expect(page.getByRole('dialog', { name: 'Your profile' })).toBeVisible()
      const tokenCard = page.locator('.profile-metric').filter({ hasText: 'Tokens generated' })
      await expect(tokenCard.locator('strong')).not.toHaveText('—')
      await page.screenshot({ path: path.join(out, 'profile.png') })
      await page.getByRole('button', { name: 'Refresh usage' }).click()
      expect((await call('usage_status')).generatedTokens).toBe(before.generatedTokens)
      await page.getByRole('button', { name: 'Assumptions & methodology' }).click()
      await page.getByLabel('Cloud energy per request (Wh)').fill('0')
      await page.getByLabel('Cloud energy per request (Wh)').press('Tab')
      await expect(page.locator('.impact-explanation')).toContainText('higher')
      expect(parseFloat(await page.locator('.impact-number strong').innerText())).toBeLessThan(0)
      await page.getByRole('button', { name: 'Reset assumptions' }).click()
      await page.getByRole('button', { name: 'Edit profile' }).click()
      await page.getByRole('textbox', { name: 'Your name', exact: true }).fill('Taylor')
      await page.getByRole('button', { name: 'Save profile' }).click()
      await expect(page.locator('.profile-identity h3')).toHaveText('Taylor')
      await page.getByRole('button', { name: 'Close profile' }).click()
      await page.reload({ waitUntil: 'domcontentloaded' })
      expect((await call('usage_status')).generatedTokens).toBe(before.generatedTokens)
      evidence.usageAfterFirstReply = before
    },
  )
  await check(
    'PromptBar attachment action and source switches preserve document and privacy controls',
    async () => {
      await page.getByRole('button', { name: 'Add files and sources' }).click()
      const chooser = page.waitForEvent('filechooser')
      await page.getByRole('option', { name: /Attach document/ }).click()
      const file = await chooser
      await file.setFiles({
        name: 'vuebits-note.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('The fixture codeword is QUIET-ORBIT-42.'),
      })
      await expect(page.locator('.attachment-chip')).toContainText('vuebits-note.txt')
      await input().fill('What is the codeword in the attached document? Give only the codeword.')
      await page.getByRole('button', { name: 'Send message' }).click()
      await waitReply()
      await expect(
        page.locator('.assistant .markdown:not(.annotation-content)').last(),
      ).toContainText('QUIET-ORBIT-42')
      await expect(page.locator('.attachment-chip')).toHaveCount(0)
      await page.getByRole('switch', { name: 'Library search', exact: true }).click()
      await expect(
        page.getByRole('switch', { name: 'Library search', exact: true }),
      ).toHaveAttribute('aria-checked', 'true')
      await page.getByRole('switch', { name: 'Library search', exact: true }).click()
      await page.getByRole('switch', { name: 'Web search', exact: true }).click()
      await expect(page.locator('.web-disclosure')).toBeVisible()
      await expect(page.locator('.composer-label')).toContainText('Generation stays local')
      await page.getByRole('switch', { name: 'Web search', exact: true }).click()
    },
  )
  await check(
    'Stop flushes visible TextType content, and deleted chats retain aggregate usage only',
    async () => {
      await input().fill(
        'Write a detailed 500-word explanation of planetary orbits and include many numbered examples. Use plain prose.',
      )
      await page.getByRole('button', { name: 'Send message' }).click()
      await expect(page.locator('.assistant .markdown:not(.annotation-content)')).toHaveCount(3, {
        timeout: 180000,
      })
      await expect(
        page.locator('.assistant .markdown:not(.annotation-content)').last(),
      ).not.toBeEmpty({ timeout: 180000 })
      await page.getByRole('button', { name: 'Stop response' }).click()
      await waitReply()
      const count = await call('usage_status')
      expect(count.replyRequests).toBe(3)
      await page.getByRole('button', { name: 'Delete conversation', exact: true }).first().click()
      await page
        .getByRole('alertdialog')
        .getByRole('button', { name: 'Delete conversation', exact: true })
        .click()
      const after = await call('usage_status')
      expect(after.generatedTokens).toBe(count.generatedTokens)
      expect(after.chats).toBe(count.chats)
      evidence.finalUsage = after
    },
  )
  await check(
    'About credits Vue Bits and compact layout retains an accessible composer',
    async () => {
      await page.getByRole('button', { name: /^Settings/ }).click()
      await page.getByRole('button', { name: 'About', exact: true }).click()
      await expect(page.getByText('Version 0.4.0', { exact: true })).toBeVisible()
      await expect(page.locator('.about-credits')).toContainText(
        'TextType, SpotlightCard, PromptBar, LatticeLoader',
      )
      await page.getByRole('button', { name: 'Close settings' }).click()
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.setViewportSize({ width: 760, height: 560 })
      await expect(input()).toBeInViewport()
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      )
      expect(errors).toEqual([])
    },
  )
} finally {
  await save()
  // Shut down the owned native test process before detaching its WebView debugger.
  await call('quit_app').catch(() => {})
  await browser.close().catch(() => {})
}
