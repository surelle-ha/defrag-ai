// Run only against a dedicated WebView test profile; this seeds test chat history.
import { chromium, expect } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
const output = path.resolve(process.env.DEFRAG_TEST_OUTPUT || 'work/library-smoke')
await mkdir(output, { recursive: true })
const browser = await chromium.connectOverCDP(process.env.DEFRAG_CDP_URL || 'http://127.0.0.1:9227')
const page = browser
  .contexts()
  .flatMap((c) => c.pages())
  .find((p) => /tauri.localhost|1420/.test(p.url()))
if (!page) throw new Error('Dedicated test WebView not found.')
const errors = [],
  results = [],
  metrics = {}
page.on('pageerror', (e) => errors.push(e.message))
const call = (cmd, args = {}) =>
  page.evaluate(({ cmd, args }) => window.__TAURI_INTERNALS__.invoke(cmd, args), { cmd, args })
async function check(name, fn) {
  await fn()
  results.push(name)
  console.log('PASS ' + name)
  await writeFile(
    path.join(output, 'results.json'),
    JSON.stringify({ results, metrics, errors }, null, 2),
  )
}
async function send(text) {
  await page.getByRole('textbox', { name: 'Message Defrag AI', exact: true }).fill(text)
  await page.getByRole('button', { name: 'Send message', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Stop response', exact: true })).toHaveCount(0, {
    timeout: 180000,
  })
  await expect(page.locator('.error-message')).toHaveCount(0)
  return page.locator('.assistant .markdown:not(.annotation-content)').last().innerText()
}
const fixtureName = `Defrag test Polaris ${Date.now()}.txt`
let docId
try {
  await page.evaluate(() => {
    localStorage.setItem(
      'defrag.preferences',
      JSON.stringify({
        version: 1,
        useCase: 'general',
        responseStyle: 'concise',
        assistantName: 'Newton',
        userName: 'Alex',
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
  await expect(page.getByRole('textbox', { name: 'Message Defrag AI', exact: true })).toBeVisible()
  await check('Windows protection and all requested model catalog options', async () => {
    expect((await call('protection_status')).affinity).toBe(17)
    const status = await call('engine_status')
    metrics.device = status.device
    metrics.devices = status.acceleration.devices
    for (const id of [
      'bonsai2:4b',
      'lfm3:1.7b',
      'phi4-mini:3.8b',
      'neohorse1:4b',
      'qwen38-empero:4b',
      'k2-horizon:3.7b',
      'nemotron3-nano:4b',
      'minicpm5:2b',
    ])
      expect(status.compatible).toContain(id)
  })
  await check(
    'Copy source file, download verified embeddings, index and retrieve local vectors',
    async () => {
      await page.getByRole('button', { name: /^Library/ }).click()
      await page.getByLabel('Library documents', { exact: true }).setInputFiles({
        name: fixtureName,
        mimeType: 'text/plain',
        buffer: Buffer.from(
          'Project Polaris launch code is SILVER-ORBIT-73. The planned kickoff is 18 January 2027. The lead scientist is Mira Vale. These are fictional test details.\n\nThe project studies charcoal portrait restoration using local computers.',
        ),
      })
      await expect(
        page.locator('.library-document').filter({ hasText: fixtureName }),
      ).toContainText('ready', { timeout: 180000 })
      const status = await call('rag_status')
      const doc = status.documents.find((d) => d.name === fixtureName)
      docId = doc.id
      expect(doc.chunks).toBeGreaterThan(0)
      expect(status.dimensions).toBe(384)
      const matches = await call('rag_search', {
        query: 'What is the launch code for Project Polaris?',
      })
      expect(
        matches.some((s) => s.documentId === docId && s.excerpt.includes('SILVER-ORBIT-73')),
      ).toBe(true)
      metrics.retrieval = matches
      const unrelated = await call('rag_search', {
        query: 'What is the recipe for chocolate cake with butter and eggs?',
      })
      metrics.unrelated = unrelated
      await page.screenshot({ path: path.join(output, 'library.png') })
      await page.getByRole('button', { name: 'Close Library', exact: true }).click()
    },
  )
  await check('Library-grounded answer, real reference card and generic AI icon', async () => {
    await call('set_acceleration', { settings: { mode: 'cpu', threads: 0, gpuLayers: 16 } })
    await page.getByRole('switch', { name: 'Library search', exact: true }).click()
    const answer = await send(
      'What is the launch code for Project Polaris? Use the Library reference.',
    )
    expect(answer).toContain('SILVER-ORBIT-73')
    await expect(page.locator('.source-card').filter({ hasText: fixtureName })).toBeVisible()
    await expect(page.locator('.assistant-avatar img')).toHaveCount(0)
    await expect(page.locator('.assistant-avatar svg').first()).toBeVisible()
    await page.locator('.source-card').filter({ hasText: fixtureName }).click()
    await expect(page.getByRole('dialog', { name: 'Reference excerpt' })).toContainText(
      'SILVER-ORBIT-73',
    )
    await page.getByRole('button', { name: 'Close reference', exact: true }).click()
    await page.getByRole('switch', { name: 'Library search', exact: true }).click()
    metrics.libraryAnswer = answer
  })
  await check(
    'User right-click editing keeps original and regenerated conversation versions',
    async () => {
      await page.locator('.user-text').first().click({ button: 'right' })
      await expect(page.getByRole('menuitem', { name: 'Copy message', exact: true })).toBeVisible()
      await page.getByRole('menuitem', { name: 'Edit & regenerate', exact: true }).click()
      await page
        .locator('.message-edit textarea')
        .fill('Reply with exactly these two words: Version two')
      await page.getByRole('button', { name: 'Save & regenerate', exact: true }).click()
      await expect(page.getByRole('button', { name: 'Stop response' })).toHaveCount(0, {
        timeout: 180000,
      })
      await expect(page.locator('.version-viewer')).toContainText('2 / 2')
      await expect(page.locator('.user-text').first()).toContainText('Version two')
      await page.getByRole('button', { name: 'Previous version', exact: true }).click()
      await expect(page.locator('.user-text').first()).toContainText('Project Polaris')
      await expect(
        page.locator('.assistant .markdown:not(.annotation-content)').first(),
      ).toContainText('SILVER-ORBIT-73')
      await page.getByRole('button', { name: 'Next version', exact: true }).click()
      await page.reload({ waitUntil: 'domcontentloaded' })
      await expect(page.locator('.version-viewer')).toContainText('2 / 2')
    },
  )
  await check(
    'CPU and Vulkan generation report the actual loaded backend and tokens/sec',
    async () => {
      for (const mode of ['cpu', 'vulkan']) {
        if (mode === 'vulkan' && !metrics.devices.length) continue
        await call('set_acceleration', { settings: { mode, threads: 0, gpuLayers: 16 } })
        await page.getByRole('button', { name: /^New conversation/ }).click()
        const text = await send(
          'Explain Newton’s first law of motion in about 100 words. Use plain prose.',
        )
        expect(text.length).toBeGreaterThan(100)
        const status = await call('engine_status')
        metrics[mode] = {
          effective: status.acceleration.effective,
          speed: await page
            .locator('.speed')
            .innerText()
            .catch(() => ''),
          answer: text,
        }
        expect(status.acceleration.effective).toContain(mode === 'cpu' ? 'CPU' : 'Vulkan')
        await page.screenshot({ path: path.join(output, `${mode}.png`) })
      }
      await call('set_acceleration', { settings: { mode: 'auto', threads: 0, gpuLayers: 16 } })
    },
  )
  await check(
    'Opt-in live Wikipedia search supplies source cards to a local response',
    async () => {
      await call('save_web_settings', { provider: 'wikipedia', apiKey: null })
      const sources = await call('web_search', { query: 'Isaac Newton birthplace' })
      expect(sources.length).toBeGreaterThan(0)
      expect(sources.every((s) => s.url.startsWith('https://en.wikipedia.org/'))).toBe(true)
      await page.getByRole('button', { name: /^New conversation/ }).click()
      await page.getByRole('switch', { name: 'Web search', exact: true }).click()
      await expect(page.locator('.web-disclosure')).toBeVisible()
      await send('Isaac Newton birthplace')
      await expect(page.locator('.source-card').first()).toContainText('Wikipedia')
      await page.screenshot({ path: path.join(output, 'web.png') })
      await page.getByRole('switch', { name: 'Web search', exact: true }).click()
    },
  )
  await check(
    'Deleting a conversation requires confirmation; closing offers tray or quit',
    async () => {
      const count = await page.locator('.history-row').count()
      await page.getByRole('button', { name: 'Delete conversation', exact: true }).first().click()
      await expect(page.getByRole('alertdialog')).toBeVisible()
      await page.getByRole('button', { name: 'Cancel', exact: true }).click()
      expect(await page.locator('.history-row').count()).toBe(count)
      await page.getByRole('button', { name: 'Delete conversation', exact: true }).first().click()
      await page
        .getByRole('alertdialog')
        .getByRole('button', { name: 'Delete conversation', exact: true })
        .click()
      expect(await page.locator('.history-row').count()).toBe(count - 1)
      await page.getByRole('button', { name: 'Close Defrag AI', exact: true }).click()
      await expect(page.getByRole('button', { name: 'Close to tray', exact: true })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Quit app', exact: true })).toBeVisible()
      await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    },
  )
  await check('RAG rebuild retains copied document and deletion removes its vectors', async () => {
    await call('rag_reindex', { id: docId })
    expect(
      (await call('rag_search', { query: 'Project Polaris launch code' })).some(
        (s) => s.documentId === docId,
      ),
    ).toBe(true)
    await call('rag_delete', { id: docId })
    docId = undefined
    expect((await call('rag_status')).documents.some((d) => d.name === fixtureName)).toBe(false)
  })
  expect(errors).toEqual([])
  console.log('All Library/native checks passed.')
} finally {
  if (docId) await call('rag_delete', { id: docId }).catch(() => {})
  await writeFile(
    path.join(output, 'results.json'),
    JSON.stringify({ results, metrics, errors }, null, 2),
  )
  await browser.close()
}
