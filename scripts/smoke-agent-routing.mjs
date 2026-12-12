// Dedicated native test profile only. Never point this at regular user storage.
import { chromium, expect } from '@playwright/test'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
const out = path.resolve(process.env.DEFRAG_TEST_OUTPUT || 'work/agent-routing-smoke')
const fixtures = path.resolve('work/agent-routing-fixtures').replaceAll('\\', '/')
await mkdir(path.join(fixtures, 'sample-rust', 'src'), { recursive: true })
await writeFile(
  path.join(fixtures, 'sample-rust', 'Cargo.toml'),
  '[package]\nname = "routing-fixture"\nversion = "0.1.0"\n',
)
await mkdir(out, { recursive: true })
const url = process.env.DEFRAG_CDP_URL || 'http://127.0.0.1:9228'
await expect
  .poll(
    async () => {
      try {
        return (await fetch(url + '/json/version')).ok
      } catch {
        return false
      }
    },
    { timeout: 60000 },
  )
  .toBe(true)
const browser = await chromium.connectOverCDP(url)
await expect
  .poll(
    () =>
      browser
        .contexts()
        .flatMap((c) => c.pages())
        .some((p) => /1420|tauri.localhost/.test(p.url())),
    { timeout: 60000 },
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
const resumeFrom = Number(process.env.DEFRAG_SMOKE_FROM || 1)
let checkIndex = 0
if (resumeFrom > 1) {
  const prior = JSON.parse(await readFile(path.join(out, 'results.json'), 'utf8'))
  results.push(...prior.results)
  Object.assign(metrics, prior.metrics)
}
let docId
page.on('pageerror', (e) => errors.push(e.message))
const history = () =>
  page.evaluate(() => JSON.parse(localStorage.getItem('defrag.history') || '[]'))
const assistant = async () =>
  (await history())[0].messages.filter((m) => m.role === 'assistant').at(-1)
const stdout = (step) => JSON.parse(step.output).stdout
async function check(name, fn) {
  if (++checkIndex < resumeFrom) return
  await fn()
  results.push(name)
  console.log('PASS ' + name)
  await writeFile(
    path.join(out, 'results.json'),
    JSON.stringify({ results, errors, metrics }, null, 2),
  )
}
async function begin(text) {
  await page.getByRole('textbox', { name: 'Message Defrag AI', exact: true }).fill(text)
  await page.getByRole('button', { name: 'Send message', exact: true }).click()
}
async function finish() {
  await expect(page.getByRole('button', { name: 'Stop response', exact: true })).toHaveCount(0, {
    timeout: 180000,
  })
  await expect(page.locator('.error-message')).toHaveCount(0)
  return page.locator('.assistant .markdown').last().innerText()
}
async function send(text) {
  await begin(text)
  return finish()
}
async function newChat() {
  await page.getByRole('button', { name: /^New conversation/ }).click()
}
async function settings() {
  await page.getByRole('button', { name: /^Settings/ }).click()
  await page.getByRole('button', { name: 'Tools & agent', exact: true }).click()
}
async function closeSettings() {
  await page.getByRole('button', { name: 'Close settings', exact: true }).click()
}
try {
  await page.evaluate(() => {
    localStorage.setItem(
      'defrag.preferences',
      JSON.stringify({
        version: 1,
        useCase: 'general',
        responseStyle: 'concise',
        assistantName: 'Defrag AI',
        userName: 'Marin',
      }),
    )
    localStorage.setItem('defrag.model', 'qwen3:1.7b')
    localStorage.setItem('defrag.remember', 'true')
    localStorage.setItem('defrag.history', '[]')
    localStorage.setItem('defrag.autoTitles', 'false')
    localStorage.setItem('defrag.memoryEnabled', 'false')
    localStorage.setItem(
      'defrag.agentOptions',
      JSON.stringify({ maxSteps: 4, javascript: true, host: true }),
    )
  })
  await page.reload()
  await expect(page.getByRole('button', { name: 'Choose model', exact: true })).toContainText(
    '1.7B',
    { timeout: 30000 },
  )
  for (const runtime of ['python', 'rust', 'node'])
    await call('set_host_permission', { runtime, permission: 'ask' })
  await call('set_acceleration', { settings: { mode: 'cpu', threads: 0, gpuLayers: 16 } })
  await check(
    'Always-on agent answers profile and knowledge questions without executing code',
    async () => {
      await expect(page.getByRole('switch', { name: 'Agent mode', exact: true })).toHaveCount(0)
      metrics.name = await send('What is my name?')
      expect(metrics.name).toContain('Marin')
      expect((await assistant()).steps || []).toHaveLength(0)
      await newChat()
      metrics.knowledge = await send('Explain Rust ownership in two sentences.')
      expect((await assistant()).steps || []).toHaveLength(0)
      await expect(page.locator('.generation-complete').last()).toHaveText(
        /^Prepared in [\d.]+ seconds\s*$/,
      )
      await page.screenshot({ path: path.join(out, 'chat-light.png') })
    },
  )
  await check(
    'Incomplete hash request asks for inputs instead of inventing or hardcoding them',
    async () => {
      await newChat()
      metrics.missingHashInput = await send('Generate hash using python')
      expect((await assistant()).steps || []).toHaveLength(0)
      expect(metrics.missingHashInput).toMatch(
        /(?:what|which|provide|specify|input|text|data|string)/i,
      )
    },
  )
  await check(
    'Python is chosen automatically for actual Rust-project discovery; drawer grants session access',
    async () => {
      await newChat()
      await begin(
        `Find all Rust projects recursively under ${fixtures}. Return actual Cargo.toml paths, not a script sample.`,
      )
      const drawer = page.getByRole('dialog', { name: 'Run Python on your device?', exact: true })
      await expect(drawer).toBeVisible({ timeout: 90000 })
      await expect(drawer.locator('.host-run-source')).toContainText(/(?:os|pathlib)/)
      const box = await drawer.boundingBox()
      expect(box.x + box.width).toBeGreaterThanOrEqual((await page.evaluate(() => innerWidth)) - 2)
      expect(box.y).toBeGreaterThanOrEqual(40)
      await expect(page.getByRole('button', { name: 'Minimize', exact: true })).toBeVisible()
      await drawer.getByLabel('Run permission', { exact: true }).selectOption('runtime-session')
      await page.screenshot({ path: path.join(out, 'permission-drawer.png') })
      await drawer.getByRole('button', { name: 'Run Python', exact: true }).click()
      metrics.discovery = await finish()
      const step = (await assistant()).steps.find((s) => s.tool === 'python' && s.status === 'done')
      expect(step).toBeTruthy()
      expect(stdout(step).replaceAll('\\', '/')).toContain('sample-rust')
      expect((await call('host_permissions')).python).toBe('allow')
      expect((await call('host_permissions')).rust).not.toBe('allow')
    },
  )
  await check(
    'Hash request executes real Python and reuses the session grant without a second drawer',
    async () => {
      await newChat()
      metrics.hash = await send(
        'Generate the SHA256 hash of the UTF-8 string "orbit" using python. Return the digest.',
      )
      await expect(page.locator('.permission-drawer')).toHaveCount(0)
      const step = (await assistant()).steps.find((s) => s.tool === 'python' && s.status === 'done')
      expect(step).toBeTruthy()
      const expected = createHash('sha256').update('orbit').digest('hex')
      expect(stdout(step)).toContain(expected)
      expect(metrics.hash).toContain(expected)
    },
  )
  await check(
    'Settings revoke a session grant; denial stops execution and blocking is enforced',
    async () => {
      await call('set_host_permission', { runtime: 'python', permission: 'allow' })
      await settings()
      await page.getByLabel('Python session permission', { exact: true }).selectOption('ask')
      await expect.poll(async () => (await call('host_permissions')).python || 'ask').toBe('ask')
      await closeSettings()
      await newChat()
      await begin('Generate the SHA256 hash of "comet" using Python.')
      const drawer = page.getByRole('dialog', { name: 'Run Python on your device?', exact: true })
      await expect(drawer).toBeVisible({ timeout: 90000 })
      await drawer.getByLabel('Run permission', { exact: true }).selectOption('deny-session')
      await drawer.getByRole('button', { name: 'Block for session', exact: true }).click()
      await finish()
      expect(
        (await assistant()).steps.some((s) => s.tool === 'python' && s.status === 'done'),
      ).toBe(false)
      expect((await call('host_permissions')).python).toBe('deny')
      let denial = ''
      try {
        await call('prepare_host_run', { runtime: 'python', code: 'print(1)' })
      } catch (error) {
        denial = String(error)
      }
      expect(denial).toContain('blocked')
      await call('set_host_permission', { runtime: 'python', permission: 'ask' })
    },
  )
  await check(
    'Library retrieval supplies real inline citations and reference cards in always-on Agent mode',
    async () => {
      await call('rag_setup')
      const text =
        'Project Aster launch passphrase is VIOLET-COMET-82. The project coordinator is Neri Vale. These are fictional verification details.'
      docId = await call('rag_import', {
        name: 'agent-routing-reference.txt',
        data: Buffer.from(text).toString('base64'),
        pages: [{ page: 1, text }],
      })
      await newChat()
      await page.getByRole('switch', { name: 'Library search', exact: true }).click()
      metrics.library = await send(
        'What is the Project Aster launch passphrase? Cite the Library reference.',
      )
      expect(metrics.library).toContain('VIOLET-COMET-82')
      expect(metrics.library).toMatch(/\[L\d+\]/)
      const source = (await assistant()).sources.find((s) => s.documentId === docId)
      expect(source.excerpt).toContain('VIOLET-COMET-82')
      await expect(
        page.locator('.source-card').filter({ hasText: 'agent-routing-reference.txt' }),
      ).toBeVisible()
      await page.screenshot({ path: path.join(out, 'library-reference.png') })
      await page.locator('.source-card').filter({ hasText: 'agent-routing-reference.txt' }).click()
      await expect(
        page.getByRole('dialog', { name: 'Reference excerpt', exact: true }),
      ).toContainText('VIOLET-COMET-82')
      await page.getByRole('button', { name: 'Close reference', exact: true }).click()
      await page.getByRole('switch', { name: 'Library search', exact: true }).click()
    },
  )
  await check('No renderer errors', async () => expect(errors).toEqual([]))
} finally {
  if (docId) await call('rag_delete', { id: docId }).catch(() => {})
  await writeFile(
    path.join(out, 'results.json'),
    JSON.stringify({ results, errors, metrics }, null, 2),
  )
  await browser.close()
}
