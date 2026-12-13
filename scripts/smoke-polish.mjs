import { chromium, expect } from '@playwright/test'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
// Dedicated WebView profile only. Existing models/documents are never deleted.
const out = path.resolve(process.env.DEFRAG_TEST_OUTPUT || 'work/polish-smoke')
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
const call = (cmd, args = {}) =>
  page.evaluate(({ cmd, args }) => window.__TAURI_INTERNALS__.invoke(cmd, args), { cmd, args })
const results = [],
  errors = [],
  metrics = {}
page.on('pageerror', (e) => errors.push(e.message))
const fixtureName = `Defrag-polish-${randomUUID()}.txt`
let docId, originalIds
async function save() {
  await writeFile(
    path.join(out, 'results.json'),
    JSON.stringify({ results, errors, metrics }, null, 2),
  )
}
async function check(name, fn) {
  await fn()
  results.push(name)
  console.log('PASS ' + name)
  await save()
}
const input = () => page.getByRole('textbox', { name: 'Message Defrag AI', exact: true })
async function settings(term) {
  await page.keyboard.press('Control+k')
  await page.getByRole('searchbox', { name: 'Search your workspace' }).fill(term)
  await page.locator('.search-result').first().click()
}
async function closeSettings() {
  await page.getByRole('button', { name: 'Close settings' }).click()
}
async function send(text) {
  await input().fill(text)
  await page.getByRole('button', { name: 'Send message', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Stop response', exact: true })).toHaveCount(0, {
    timeout: 240000,
  })
  await expect(page.locator('.error-message')).toHaveCount(0)
}
try {
  originalIds = (await call('rag_status')).documents.map((d) => d.id).sort()
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.evaluate(() => {
    localStorage.clear()
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await check('Onboarding separates names from purpose and completes four steps', async () => {
    await expect(page.getByRole('heading', { name: 'Make this space yours.' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'What brings you here?' })).toHaveCount(0)
    await page.getByRole('textbox', { name: 'Assistant name', exact: true }).fill('Defrag AI')
    await page.getByRole('textbox', { name: /Your name/ }).fill('Alex')
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'What brings you here?' })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Assistant name', exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'How do you like your answers?' })).toBeVisible()
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await page.locator('#starter-model').selectOption('qwen3:0.6b')
    await page.getByRole('button', { name: 'Open workspace', exact: true }).click()
    await expect(input()).toBeVisible()
  })
  await call('write_memory', { markdown: '# Memory\n\nMy name is Alex.\n\nI prefer charcoal.' })
  await page.evaluate(() => {
    localStorage.setItem('defrag.remember', 'true')
    localStorage.setItem('defrag.model', 'qwen3:0.6b')
    localStorage.setItem('defrag.memoryEnabled', 'true')
    localStorage.setItem(
      'defrag.conversationOptions',
      JSON.stringify({ autoCompact: true, autoSaveMemories: true, memoryProfile: 'balanced' }),
    )
    localStorage.setItem(
      'defrag.history',
      JSON.stringify([
        {
          id: 'fixture',
          title: 'Orbital notes',
          createdAt: 1,
          messages: [
            { id: 'u', role: 'user', content: 'Write a short orbit example.' },
            {
              id: 'a',
              role: 'assistant',
              content: 'A small example.\n\n```ts\nconst orbit = 42;\n```',
              state: 'complete',
              thoughtSeconds: 2.4,
              loader: 'lattice',
            },
          ],
        },
      ]),
    )
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await check(
    'Message controls, borderless editing, timer and session bin align correctly',
    async () => {
      await page.evaluate(() => document.fonts.ready)
      await expect
        .poll(() =>
          page.evaluate(() => {
            const bubble = document.querySelector('.user-bubble').getBoundingClientRect(),
              tools = document.querySelector('.user-message-tools').getBoundingClientRect()
            return tools.y >= bubble.bottom
          }),
        )
        .toBe(true)
      await page.getByRole('button', { name: 'Edit message', exact: true }).click()
      expect(
        await page.locator('.message-edit').evaluate((e) => getComputedStyle(e).borderTopWidth),
      ).toBe('0px')
      expect(
        await page
          .locator('.message-edit .user-bubble')
          .evaluate((e) => getComputedStyle(e).backgroundColor),
      ).toBe('rgb(43, 43, 43)')
      await page.getByRole('button', { name: 'Cancel', exact: true }).click()
      const row = await page.locator('.history-row').boundingBox(),
        bin = await page
          .getByRole('button', { name: 'Delete conversation', exact: true })
          .boundingBox()
      expect(Math.abs(bin.y + bin.height / 2 - row.y - row.height / 2)).toBeLessThan(2)
      const label = await page.locator('.ll-text[data-active]').boundingBox(),
        timer = await page.locator('.ll-timer').boundingBox()
      expect(Math.abs(label.y + label.height / 2 - timer.y - timer.height / 2)).toBeLessThan(2)
      await page.screenshot({ path: path.join(out, 'chat.png') })
    },
  )
  await check('Profile contains one SpotlightCard for all eight metrics and impact', async () => {
    await page.getByRole('button', { name: 'Open profile', exact: true }).click()
    await expect(page.locator('.profile-modal .spotlight-card')).toHaveCount(1)
    await expect(page.locator('.profile-metric')).toHaveCount(8)
    await expect(
      page.locator('.profile-metric').filter({ hasText: 'Memory notebook' }).locator('strong'),
    ).toHaveText('1')
    await page.screenshot({ path: path.join(out, 'profile.png') })
    await page.getByRole('button', { name: 'Close profile', exact: true }).click()
  })
  await check(
    'One real memory.md updates automatically, preserves other notes, and survives reload',
    async () => {
      await settings('memory notebook')
      await expect(page.getByRole('textbox', { name: 'Memory notebook', exact: true })).toHaveValue(
        /My name is Alex\./,
      )
      await page
        .getByRole('textbox', { name: 'Memory notebook', exact: true })
        .fill(
          '# Memory\n\nMy name is Alex.\n\nI prefer charcoal.\n\n## Projects\nBuild a telescope.',
        )
      await expect
        .poll(async () => (await call('read_memory')).markdown)
        .toContain('Build a telescope.')
      await closeSettings()
      await send('My name is Taylor. Please greet me in one short sentence.')
      await expect
        .poll(async () => (await call('read_memory')).markdown)
        .toContain('My name is Taylor.')
      const memory = await call('read_memory')
      expect(memory.markdown).not.toContain('My name is Alex.')
      expect(memory.markdown).toContain('Build a telescope.')
      expect(path.basename(memory.path)).toBe('memory.md')
      expect(await readFile(memory.path, 'utf8')).toBe(memory.markdown)
      await page.reload({ waitUntil: 'domcontentloaded' })
      await settings('memory notebook')
      await expect(page.getByRole('textbox', { name: 'Memory notebook', exact: true })).toHaveValue(
        /Taylor/,
      )
      await closeSettings()
    },
  )
  await check(
    'RAG offers closest 3 or all qualifying passages within a context budget',
    async () => {
      const text =
        'The orbital observatory measures lunar motion with a reflector telescope. It records the Moon position, gravity, orbital periods and tidal forces for a physics research project.'
      const pages = Array.from({ length: 10 }, (_, i) => ({
        page: i + 1,
        text: text + ' Observatory record ' + (i + 1) + '.',
      }))
      docId = await call('rag_import', {
        name: fixtureName,
        data: Buffer.from(pages.map((p) => p.text).join('\n')).toString('base64'),
        pages,
      })
      const query = 'The orbital observatory measures lunar motion with a reflector telescope.'
      const closest = await call('rag_search', {
        query,
        options: { mode: 'closest', threshold: 0.3, maxTokens: 4096 },
      })
      const all = await call('rag_search', {
        query,
        options: { mode: 'threshold', threshold: 0.3, maxTokens: 4096 },
      })
      expect(closest).toHaveLength(3)
      expect(all.filter((s) => s.documentId === docId).length).toBeGreaterThan(3)
      expect(all.every((s) => s.score >= 0.3)).toBe(true)
      metrics.closestReferences = closest.length
      metrics.thresholdReferences = all.length
      await settings('RAG Engine')
      await page.getByLabel('Reference selection', { exact: true }).selectOption('closest')
      await page.getByLabel('Minimum cosine similarity', { exact: true }).fill('0.65')
      await closeSettings()
      await page.reload({ waitUntil: 'domcontentloaded' })
      await settings('RAG Engine')
      await expect(page.getByLabel('Reference selection', { exact: true })).toHaveValue('closest')
      await expect(page.getByLabel('Minimum cosine similarity', { exact: true })).toHaveValue(
        '0.65',
      )
      await closeSettings()
    },
  )
  await check(
    'Installed model deletion requires confirmation and Cancel preserves installed models',
    async () => {
      const before = (await call('engine_status')).models.map((m) => m.name).sort()
      await settings('Models & device')
      await page.getByRole('button', { name: /Delete Qwen 3.*0.6B/ }).click()
      await expect(
        page.getByRole('alertdialog', { name: 'Delete downloaded model?', exact: true }),
      ).toBeVisible()
      await page.getByRole('button', { name: 'Cancel', exact: true }).click()
      expect((await call('engine_status')).models.map((m) => m.name).sort()).toEqual(before)
      await closeSettings()
    },
  )
  await check(
    'A real local answer exceeds the former 1024-token limit without the old warning',
    async () => {
      await page.evaluate(() => {
        localStorage.setItem('defrag.memoryEnabled', 'false')
        localStorage.setItem(
          'defrag.conversationOptions',
          JSON.stringify({ autoCompact: true, autoSaveMemories: false, memoryProfile: 'balanced' }),
        )
      })
      await page.reload({ waitUntil: 'domcontentloaded' })
      await page.getByRole('button', { name: /New conversation/ }).click()
      const before = (await call('usage_status')).generatedTokens
      await send(
        'Write exactly 120 numbered facts about orbital mechanics. Each fact must be a complete sentence of at least 12 words. Start at 1 and finish at 120. Do not skip or group items. Do not summarize. This answer should exceed 1024 tokens.',
      )
      metrics.longReplyTokens = (await call('usage_status')).generatedTokens - before
      expect(metrics.longReplyTokens).toBeGreaterThan(1024)
      await expect(
        page.locator('.assistant .markdown:not(.annotation-content)').last(),
      ).not.toContainText('Response reached the length limit')
    },
  )
  expect(errors).toEqual([])
} catch (e) {
  await page.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {})
  throw e
} finally {
  try {
    await page.evaluate(() => window.restoreInvoke?.()).catch(() => {})
    for (const doc of (await call('rag_status')).documents.filter(
      (d) => d.id === docId || d.name === fixtureName,
    ))
      await call('rag_delete', { id: doc.id })
    if (originalIds)
      expect((await call('rag_status')).documents.map((d) => d.id).sort()).toEqual(originalIds)
    metrics.existingDocumentsPreserved = true
    await save()
  } finally {
    await call('quit_app').catch(() => {})
    await browser.close()
  }
}
