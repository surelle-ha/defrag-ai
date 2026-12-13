import { chromium, expect } from '@playwright/test'
import { mkdir, writeFile, readFile, unlink } from 'node:fs/promises'
import path from 'node:path'
// Dedicated WebView test profile only; existing Library/model files are read-only.
const out = path.resolve(process.env.DEFRAG_TEST_OUTPUT || 'work/desktop-smoke')
await mkdir(out, { recursive: true })
const cdpUrl = process.env.DEFRAG_CDP_URL || 'http://127.0.0.1:9227'
await expect
  .poll(
    async () => {
      try {
        return (await fetch(cdpUrl + '/json/version')).ok
      } catch {
        return false
      }
    },
    { timeout: 30000 },
  )
  .toBe(true)
const browser = await chromium.connectOverCDP(cdpUrl)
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
const call = (cmd, args = {}) =>
  page.evaluate(({ cmd, args }) => window.__TAURI_INTERNALS__.invoke(cmd, args), { cmd, args })
const results = [],
  errors = [],
  metrics = {}
page.on('pageerror', (e) => errors.push(e.message))
const history = () =>
  page.evaluate(() => JSON.parse(localStorage.getItem('defrag.history') || '[]'))
const latest = async () => (await history())[0]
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
async function send(text) {
  await input().fill(text)
  await page.getByRole('button', { name: 'Send message', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Stop response', exact: true })).toHaveCount(0, {
    timeout: 180000,
  })
  await expect(page.locator('.error-message')).toHaveCount(0)
  return page.locator('.assistant .markdown:not(.annotation-content)').last().innerText()
}
async function toggle(name, on) {
  if (name === 'Agent mode') {
    await expect(page.getByRole('switch', { name, exact: true })).toHaveCount(0)
    return // Agent is always enabled.
  }
  const button = page.getByRole('switch', { name, exact: true })
  if ((await button.getAttribute('aria-checked')) !== String(on)) await button.click()
}
async function newChat() {
  await page.getByRole('button', { name: /^New conversation/ }).click()
}
async function agentSettings() {
  await page.keyboard.press('Control+k')
  await page.getByRole('searchbox', { name: 'Search your workspace' }).fill('Tools & agent')
  await page.locator('.search-result').first().click()
}

let originalDocs, originalModels, desktop
const owned = []
async function absent(file) {
  try {
    await readFile(file)
    return false
  } catch (e) {
    if (e.code === 'ENOENT') return true
    throw e
  }
}
async function submitAndReview(question) {
  await input().fill(question)
  await page.getByRole('button', { name: 'Send message', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Create Desktop text file?' })
  await expect
    .poll(
      async () => {
        if (await dialog.isVisible()) return 'review'
        if (!(await page.getByRole('button', { name: 'Stop response', exact: true }).count()))
          throw new Error(
            (await page
              .locator('.assistant .markdown:not(.annotation-content)')
              .last()
              .innerText()) +
              '\n' +
              (await page.locator('.agent-step-detail').allTextContents()).join('\n'),
          )
        return 'working'
      },
      { timeout: 120000 },
    )
    .toBe('review')
  return dialog
}
try {
  originalDocs = (await call('rag_status')).documents.map((d) => d.id).sort()
  originalModels = (await call('engine_status')).models.map((m) => m.name).sort()
  desktop = await call('desktop_directory')
  metrics.desktop = desktop
  await page.evaluate(() => {
    localStorage.setItem(
      'defrag.preferences',
      JSON.stringify({
        version: 1,
        useCase: 'general',
        responseStyle: 'concise',
        assistantName: 'Jose',
        userName: 'Alex',
      }),
    )
    localStorage.setItem('defrag.remember', 'true')
    localStorage.setItem('defrag.model', 'qwen3:1.7b')
    localStorage.setItem('defrag.memoryEnabled', 'false')
    localStorage.setItem('defrag.autoTitles', 'false')
    localStorage.setItem(
      'defrag.agentOptions',
      JSON.stringify({ maxSteps: 4, javascript: true, host: true }),
    )
    localStorage.setItem(
      'defrag.history',
      JSON.stringify([
        {
          id: 'desktop-recovery',
          title: 'Desktop file request',
          createdAt: Date.now(),
          messages: [
            { id: 'old-user', role: 'user', content: 'Can you write a txt file on my desktop?' },
            {
              id: 'old-assistant',
              role: 'assistant',
              content:
                'I cannot write to your Desktop because client-side JavaScript has no filesystem API.',
              state: 'complete',
            },
          ],
        },
      ]),
    )
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('button', { name: 'Choose model', exact: true })).toContainText(
    '1.7B',
    { timeout: 30000 },
  )
  await check(
    'Native file previews use the real Desktop and cancellation writes nothing',
    async () => {
      const filename = `defrag-cancel-test-${crypto.randomUUID()}.txt`
      const preview = await call('prepare_desktop_file', {
        filename,
        content: 'This must not be written.',
      })
      expect(path.dirname(preview.path).toLowerCase()).toBe(desktop.toLowerCase())
      expect(await absent(preview.path)).toBe(true)
      await call('cancel_desktop_file', { id: preview.id })
      await expect(call('create_desktop_file', { id: preview.id })).rejects.toBeTruthy()
      expect(await absent(preview.path)).toBe(true)
      for (const filename of ['../escape.txt', 'C:\\escape.txt', 'CON.txt', 'script.exe'])
        await expect(
          call('prepare_desktop_file', { filename, content: 'invalid' }),
        ).rejects.toBeTruthy()
    },
  )
  await check(
    'Native create/read-back, collision protection, and one-use previews work',
    async () => {
      const filename = `defrag-native-test-${crypto.randomUUID()}.txt`,
        content = 'Hello from Defrag AI.\nUnicode: José 🌎\n'
      const preview = await call('prepare_desktop_file', { filename, content })
      const receipt = await call('create_desktop_file', { id: preview.id })
      owned.push(receipt.path)
      expect(receipt.verified).toBe(true)
      expect(await readFile(receipt.path, 'utf8')).toBe(content)
      expect(receipt.bytes).toBe(Buffer.byteLength(content))
      await expect(call('create_desktop_file', { id: preview.id })).rejects.toBeTruthy()
      await expect(
        call('prepare_desktop_file', { filename, content: 'overwrite forbidden' }),
      ).rejects.toBeTruthy()
      expect(await readFile(receipt.path, 'utf8')).toBe(content)
    },
  )
  await check(
    'The exact natural-language request creates a verified file despite earlier refusal',
    async () => {
      await toggle('Agent mode', true)
      const dialog = await submitAndReview(
        'can you try to write something in txt file in my desktop',
      )
      const pendingText = await dialog.locator('.desktop-file-preview').innerText()
      expect(pendingText.length).toBeGreaterThan(0)
      await page.screenshot({ path: path.join(out, 'desktop-review.png') })
      await dialog.getByRole('button', { name: 'Create file', exact: true }).click()
      await expect(page.getByRole('button', { name: 'Stop response', exact: true })).toHaveCount(
        0,
        { timeout: 30000 },
      )
      const answer = (await latest()).messages.at(-1)
      expect(answer.steps.some((s) => s.tool === 'desktop_write' && s.status === 'done')).toBe(true)
      expect(answer.steps.filter((s) => s.status === 'done' && s.tool !== 'desktop_write')).toEqual(
        [],
      )
      const receipt = JSON.parse(
        answer.steps.find((s) => s.tool === 'desktop_write' && s.status === 'done').output,
      )
      expect(await readFile(receipt.path, 'utf8')).toBe(pendingText)
      expect(path.dirname(receipt.path).toLowerCase()).toBe(desktop.toLowerCase())
      expect(answer.annotations).toEqual(
        expect.arrayContaining([expect.objectContaining({ origin: 'app', kind: 'receipt' })]),
      )
      expect(answer.annotations.map((note) => note.content).join('\n')).toContain(receipt.path)
      metrics.createdFile = receipt
      metrics.content = pendingText
      await writeFile(path.join(out, 'created-file.json'), JSON.stringify(receipt, null, 2))
      const inspector = page.locator('.agent-step-inspect').last()
      if ((await inspector.getAttribute('aria-expanded')) === 'true') await inspector.click()
      await expect(
        page.locator('.app-annotation[data-kind="receipt"] summary').last(),
      ).toContainText('File operation')
      await page
        .locator('.assistant .markdown:not(.annotation-content)')
        .last()
        .scrollIntoViewIfNeeded()
      await page.screenshot({ path: path.join(out, 'desktop-created.png') })
    },
  )
  await check(
    'Cancelling the in-app file preview creates no file or invented success',
    async () => {
      await newChat()
      const filename = `defrag-ui-cancel-${crypto.randomUUID()}.txt`
      const dialog = await submitAndReview(
        `Create a text file named ${filename} on my Desktop containing Cancel this test.`,
      )
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
      await expect(page.getByRole('button', { name: 'Stop response', exact: true })).toHaveCount(
        0,
        { timeout: 30000 },
      )
      expect(await absent(path.join(desktop, filename))).toBe(true)
      const answer = (await latest()).messages.at(-1)
      expect(
        answer.annotations.some((note) => note.origin === 'app' && note.kind === 'notice'),
      ).toBe(true)
    },
  )
  await check('Library/models remain intact and no renderer errors occur', async () => {
    expect((await call('rag_status')).documents.map((d) => d.id).sort()).toEqual(originalDocs)
    expect((await call('engine_status')).models.map((m) => m.name).sort()).toEqual(originalModels)
    expect(errors).toEqual([])
    expect((await call('protection_status')).affinity).toBe(17)
  })
} catch (e) {
  await page.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {})
  await writeFile(path.join(out, 'failure.txt'), String(e))
  throw e
} finally {
  // Only delete exact, uniquely named fixtures created and recorded by this test.
  for (const file of owned) {
    if (
      path.dirname(file).toLowerCase() === desktop?.toLowerCase() &&
      path.basename(file).startsWith('defrag-native-test-')
    )
      await unlink(file)
  }
  await save()
  await call('quit_app').catch(() => {})
  await browser.close()
}
