// Use a dedicated WebView profile with Qwen3 0.6B and verified embeddings installed.
// Seeds only that profile, removes its own Library fixture, and quits the test app.
import { chromium, expect } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
const out = path.resolve(process.env.DEFRAG_TEST_OUTPUT || 'work/search-smoke')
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
const fixtureName = `Defrag-search-fixture-${randomUUID()}.txt`
const word = 'ORBITAL' + randomUUID().replaceAll('-', '').toUpperCase()
let originalIds, docId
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
async function search(query) {
  if (!(await page.locator('.global-search').count())) await page.keyboard.press('Control+k')
  await page.getByRole('searchbox', { name: 'Search your workspace' }).fill(query)
}
async function closeSearch() {
  await page.getByRole('button', { name: 'Close search', exact: true }).click()
}
const input = () => page.getByRole('textbox', { name: 'Message Defrag AI', exact: true })
try {
  originalIds = (await call('rag_status')).documents.map((d) => d.id).sort()
  await page.evaluate(() => {
    const original = [
      { id: 'original-u', role: 'user', content: 'The keyword is NEBULA-42.' },
      { id: 'original-a', role: 'assistant', content: 'An archived reply.', state: 'complete' },
    ]
    const current = [
      { id: 'current-u', role: 'user', content: 'The revised plan.' },
      { id: 'current-a', role: 'assistant', content: 'The current reply.', state: 'complete' },
    ]
    localStorage.setItem(
      'defrag.preferences',
      JSON.stringify({
        version: 1,
        useCase: 'general',
        responseStyle: 'concise',
        userName: 'Alex',
        assistantName: 'Defrag AI',
      }),
    )
    localStorage.setItem('defrag.remember', 'true')
    localStorage.setItem(
      'defrag.history',
      JSON.stringify([
        {
          id: 'orbital',
          title: 'Orbital notebook',
          createdAt: 1,
          messages: current,
          activeBranch: 1,
          branches: [
            { id: 'b0', label: 'Original', messages: original },
            { id: 'b1', label: 'Edited', messages: current },
          ],
        },
      ]),
    )
    localStorage.setItem(
      'defrag.memories',
      JSON.stringify([
        {
          id: 'charcoal',
          text: 'I prefer charcoal interfaces',
          createdAt: 1,
          updatedAt: 1,
          important: true,
        },
      ]),
    )
    localStorage.setItem('defrag.memoryEnabled', 'false')
    localStorage.setItem('defrag.model', 'qwen3:0.6b')
    localStorage.setItem(
      'defrag.conversationOptions',
      JSON.stringify({ autoCompact: true, autoSaveMemories: false, memoryProfile: 'balanced' }),
    )
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(input()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Choose model', exact: true })).toContainText(
    '0.6B',
  )
  await check(
    'Full-width topbar, horizontal Library/Settings, and compact prompt controls',
    async () => {
      await expect(page.locator('.sidebar .brand')).toHaveCount(0)
      await expect(page.locator('.sidebar .settings-button')).toHaveCount(0)
      const header = await page.locator('.titlebar').boundingBox(),
        side = await page.locator('.sidebar').boundingBox()
      expect(header.x).toBeLessThan(2)
      expect(side.y).toBeGreaterThanOrEqual(header.y + header.height)
      const center = await page
        .getByRole('button', { name: 'Global search', exact: true })
        .boundingBox()
      expect(Math.abs(center.x + center.width / 2 - (header.x + header.width / 2))).toBeLessThan(2)
      const controls = [
        page.getByRole('button', { name: 'Add files and sources' }),
        page.getByRole('button', { name: 'Choose model', exact: true }),
        page.getByRole('switch', { name: 'Library search', exact: true }),
        page.getByRole('switch', { name: 'Web search', exact: true }),
        page.getByRole('button', { name: 'Send message', exact: true }),
      ]
      const boxes = await Promise.all(controls.map((c) => c.boundingBox()))
      for (const box of boxes)
        expect(Math.abs(box.y + box.height / 2 - (boxes[0].y + boxes[0].height / 2))).toBeLessThan(
          2,
        )
      metrics.promptHeight = (await page.locator('.prompt-bar__field').boundingBox()).height
      expect(metrics.promptHeight).toBeLessThanOrEqual(90)
      await page.getByRole('button', { name: 'Library', exact: true }).click()
      await expect(page.getByRole('dialog', { name: 'Library', exact: true })).toBeVisible()
      await page.getByRole('button', { name: 'Close Library', exact: true }).click()
      await page.getByRole('button', { name: 'Settings', exact: true }).click()
      await expect(page.locator('.settings-category-title')).toHaveText('Models & device')
      await page.getByRole('button', { name: 'Close settings' }).click()
      expect((await call('protection_status')).affinity).toBe(17)
      await page.screenshot({ path: path.join(out, 'layout.png') })
    },
  )
  await check('Search opens archived versions and highlights the matching message', async () => {
    await page.getByRole('button', { name: 'Global search', exact: true }).click()
    await search('NEBULA-42')
    await expect(page.locator('.search-result').first()).toContainText('version 1')
    await page.getByRole('searchbox', { name: 'Search your workspace' }).press('Enter')
    await expect(page.locator('[data-message-id="original-u"]')).toHaveClass(/search-highlight/)
    await expect(page.locator('.version-viewer strong')).toHaveText('1 / 2')
    await search('revised plan')
    await page.locator('.search-result').first().click()
    await expect(page.locator('[data-message-id="current-u"]')).toHaveClass(/search-highlight/)
    await expect(page.locator('.version-viewer strong')).toHaveText('2 / 2')
  })
  await check('Search navigates to models, memories, API-key settings, and shortcuts', async () => {
    for (const [term, category, focus] of [
      ['qwen3:0.6b', 'Models & device', 'qwen3:0.6b'],
      ['charcoal', 'Memories', 'charcoal'],
      ['api key', 'Web search', null],
    ]) {
      await search(term)
      await page.locator('.search-result').first().click()
      await expect(page.locator('.settings-category-title')).toHaveText(category)
      if (focus)
        expect(
          await page.locator('.search-highlight[data-search-id]').getAttribute('data-search-id'),
        ).toBe(focus)
      await page.getByRole('button', { name: 'Close settings' }).click()
    }
    await search('keys')
    await page.getByRole('button', { name: 'Settings & keys', exact: true }).click()
    await expect(
      page.locator('.search-result').filter({ hasText: 'Show / hide window' }),
    ).toBeVisible()
    await closeSearch()
    await page.getByRole('button', { name: 'Add files and sources' }).click()
    await page.getByRole('option', { name: /Manage models/ }).click()
    await expect(page.locator('.settings-category-title')).toHaveText('Models & device')
    await page.getByRole('button', { name: 'Close settings' }).click()
  })
  await check(
    'Local keyword search needs no inference server and returns copied document passages',
    async () => {
      const before = await call('rag_status')
      const tokens = (await call('usage_status')).generatedTokens
      await search('no-match-' + randomUUID())
      await expect(page.locator('.search-empty')).toContainText('No matches found')
      await closeSearch()
      expect((await call('rag_status')).running).toBe(before.running)
      expect((await call('usage_status')).generatedTokens).toBe(tokens)
      expect(before.ready).toBe(true)
      const text = `The observatory codeword is ${word}. Newton studied lunar motion.`
      docId = await call('rag_import', {
        name: fixtureName,
        data: Buffer.from(text).toString('base64'),
        pages: [{ page: 3, text }],
      })
      const hits = await call('rag_keyword_search', { query: word.slice(0, -6) })
      expect(
        hits.some((h) => h.documentId === docId && h.page === 3 && h.excerpt.includes(word)),
      ).toBe(true)
      await search(word)
      await page.getByRole('button', { name: 'Documents', exact: true }).click()
      await expect(page.locator('.search-result').filter({ hasText: fixtureName })).toBeVisible()
      await page.locator('.search-result').filter({ hasText: fixtureName }).click()
      await expect(page.locator('.search-document-preview')).toContainText(word)
      await expect(page.locator('.search-preview-meta')).toContainText('Page 3')
      await page.screenshot({ path: path.join(out, 'document-search.png') })
      await page.getByRole('button', { name: 'Open in Library', exact: true }).click()
      await expect(page.getByRole('searchbox', { name: 'Find a document' })).toHaveValue(
        fixtureName,
      )
      expect(
        await page.locator('.library-document.search-highlight').getAttribute('data-document-id'),
      ).toBe(docId)
      await page.getByRole('button', { name: 'Close Library', exact: true }).click()
      await call('rag_delete', { id: docId })
      docId = undefined
      expect(await call('rag_keyword_search', { query: word })).toEqual([])
    },
  )
  await check(
    'Compact prompt selects an installed model and generates a real local reply',
    async () => {
      await page.getByRole('button', { name: 'Choose model', exact: true }).click()
      await page.getByRole('option', { name: /Qwen 3.*1.7B/ }).click()
      await expect(page.getByRole('button', { name: 'Choose model', exact: true })).toContainText(
        '1.7B',
      )
      await page.getByRole('button', { name: 'Choose model', exact: true }).click()
      await page.getByRole('option', { name: /0.6B/ }).click()
      await page.getByRole('switch', { name: 'Library search', exact: true }).click()
      await expect(
        page.getByRole('switch', { name: 'Library search', exact: true }),
      ).toHaveAttribute('aria-checked', 'true')
      await page.getByRole('switch', { name: 'Library search', exact: true }).click()
      await input().fill('Reply with only the word Orbit.')
      await page.getByRole('button', { name: 'Send message', exact: true }).click()
      await expect(page.getByRole('button', { name: 'Stop response', exact: true })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Stop response', exact: true })).toHaveCount(
        0,
        { timeout: 180000 },
      )
      await expect(page.locator('.error-message')).toHaveCount(0)
      await expect(page.locator('.assistant .markdown').last()).not.toBeEmpty()
      metrics.generatedTokens = (await call('usage_status')).generatedTokens
      expect(metrics.generatedTokens).toBeGreaterThan(0)
      await page.screenshot({ path: path.join(out, 'chat.png') })
    },
  )
  await check('Small-window layout keeps controls visible and collapses the sidebar', async () => {
    await page.setViewportSize({ width: 760, height: 560 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await expect(input()).toBeInViewport()
    await expect(page.getByRole('button', { name: 'Choose model', exact: true })).toBeInViewport()
    await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeInViewport()
    await page.getByRole('button', { name: 'Toggle sidebar', exact: true }).click()
    await expect.poll(async () => (await page.locator('.main').boundingBox()).x).toBeLessThan(3)
  })
  expect(errors).toEqual([])
} finally {
  try {
    const docs = (await call('rag_status')).documents
    // Match only our UUID-named fixture, including an interrupted import whose ID was not returned.
    for (const doc of docs.filter((d) => d.id === docId || d.name === fixtureName))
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
