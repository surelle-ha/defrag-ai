import { chromium, expect } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
// Dedicated WebView test profile only; existing Library/model files are read-only.
const out = path.resolve(process.env.DEFRAG_TEST_OUTPUT || 'work/runtime-smoke')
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

let originalDocs, originalModels
try {
  originalDocs = (await call('rag_status')).documents.map((d) => d.id).sort()
  originalModels = (await call('engine_status')).models.map((m) => m.name).sort()
  await page.evaluate(() => {
    localStorage.setItem(
      'defrag.preferences',
      JSON.stringify({
        version: 1,
        useCase: 'general',
        responseStyle: 'concise',
        assistantName: 'Defrag AI',
        userName: 'Alex',
      }),
    )
    localStorage.setItem('defrag.remember', 'true')
    localStorage.setItem('defrag.history', '[]')
    localStorage.setItem('defrag.model', 'qwen3:1.7b')
    localStorage.setItem('defrag.memoryEnabled', 'false')
    localStorage.setItem('defrag.autoTitles', 'false')
    localStorage.setItem(
      'defrag.agentOptions',
      JSON.stringify({ maxSteps: 4, javascript: true, host: true }),
    )
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('button', { name: 'Choose model', exact: true })).toContainText(
    '1.7B',
    { timeout: 30000 },
  )
  await check(
    'Installed Python/Rust/Node are detected and unapproved IDs cannot execute',
    async () => {
      const runtimes = await call('host_runtimes', { refresh: true })
      expect(
        runtimes
          .filter((r) => r.available)
          .map((r) => r.id)
          .sort(),
      ).toEqual(['node', 'python', 'rust'])
      metrics.runtimeVersions = runtimes.map(({ id, version }) => ({ id, version }))
      const run = await call('prepare_host_run', { runtime: 'python', code: 'print(703)' })
      let denied = false
      try {
        await call('execute_host_run', { id: run.id })
      } catch (e) {
        denied = String(e).includes('approve')
      }
      expect(denied).toBe(true)
      await call('cancel_host_run', { id: run.id })
      await expect(call('approve_host_run', { id: run.id })).rejects.toBeTruthy()
    },
  )
  await check('All host runtimes execute real assertions with output and exit codes', async () => {
    for (const [runtime, code] of [
      ['python', 'a,b=37,19\nx=a*b\nassert x//b==a\nprint(x)'],
      ['rust', 'fn main(){let a=37;let b=19;let x=a*b;assert_eq!(x/b,a);println!("{x}");}'],
      [
        'node',
        "const assert=require('node:assert/strict');const a=37,b=19,x=a*b;assert.equal(x/b,a);console.log(x);",
      ],
    ]) {
      const run = await call('prepare_host_run', { runtime, code })
      expect(run.code).toBe(code)
      await call('approve_host_run', { id: run.id })
      const result = await call('execute_host_run', { id: run.id })
      expect(result.ok, JSON.stringify(result)).toBe(true)
      expect(result.phases.at(-1).result.stdout.trim()).toBe('703')
      expect(result.phases.at(-1).result.exitCode).toBe(0)
      metrics[runtime] = result
      await expect(call('execute_host_run', { id: run.id })).rejects.toBeTruthy()
    }
  })
  await check('Failed native assertions and Stop report failure and kill the program', async () => {
    for (const [runtime, code] of [
      ['python', "assert False, 'expected failure'"],
      ['rust', 'fn main(){assert_eq!(1,2);}'],
      ['node', "require('node:assert/strict').equal(1,2);"],
    ]) {
      const run = await call('prepare_host_run', { runtime, code })
      await call('approve_host_run', { id: run.id })
      const result = await call('execute_host_run', { id: run.id })
      expect(result.ok).toBe(false)
      expect(result.phases.at(-1).result.exitCode).not.toBe(0)
    }
    const run = await call('prepare_host_run', { runtime: 'python', code: 'while True: pass' })
    await call('approve_host_run', { id: run.id })
    const execution = call('execute_host_run', { id: run.id })
    // Wait for the native blocking task to start before cancellation.
    await new Promise((resolve) => setTimeout(resolve, 400))
    await call('cancel_host_run', { id: run.id })
    const stopped = await execution
    expect(stopped.ok).toBe(false)
    expect(stopped.phases[0].result.cancelled).toBe(true)
    // Race Stop with the approval-to-active handoff. It must either consume
    // cancellation before starting or terminate the active process, never miss it.
    for (let i = 0; i < 5; i++) {
      const next = await call('prepare_host_run', { runtime: 'python', code: 'while True: pass' })
      await call('approve_host_run', { id: next.id })
      const execution = call('execute_host_run', { id: next.id }).then(
        (value) => ({ value }),
        (error) => ({ error: String(error) }),
      )
      await call('cancel_host_run', { id: next.id })
      const outcome = await execution
      if (outcome.value) {
        expect(outcome.value.ok).toBe(false)
        if (outcome.value.phases?.length)
          expect(outcome.value.phases.at(-1).result.cancelled).toBe(true)
        else expect(outcome.value.cancelled).toBe(true)
      } else expect(outcome.error).toMatch(/cancelled|expired/)
    }
  })
  await check(
    'Settings shows an icon for each branch/item and detected host controls',
    async () => {
      await agentSettings()
      const nav = page.getByRole('navigation', { name: 'Settings sections' })
      await expect(nav).toBeVisible()
      const missing = await nav
        .locator('button')
        .evaluateAll((buttons) =>
          buttons.filter((b) => !b.querySelector('svg')).map((b) => b.textContent),
        )
      expect(missing).toEqual([])
      await expect(
        page.getByRole('switch', { name: 'Agent host runtimes', exact: true }),
      ).toHaveAttribute('aria-checked', 'true')
      await expect(page.getByText('Ready · ask per run', { exact: true })).toHaveCount(3)
      await page.screenshot({ path: path.join(out, 'settings-runtimes.png') })
      await page.getByRole('button', { name: 'Close settings', exact: true }).click()
    },
  )
  await check('The exact Rust prompt runs Rust through review and returns 703', async () => {
    await toggle('Agent mode', true)
    await input().fill('Use Rust and assert to compute 37 * 19. Give the validated result.')
    await page.getByRole('button', { name: 'Send message', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Run Rust on your device?' })
    await expect(dialog).toBeVisible({ timeout: 180000 })
    await expect(dialog.locator('.host-run-source')).toContainText('assert')
    await expect(dialog).toContainText('not make it a sandbox')
    await page.screenshot({ path: path.join(out, 'rust-review.png') })
    await dialog.getByRole('button', { name: 'Run Rust', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Stop response', exact: true })).toHaveCount(0, {
      timeout: 180000,
    })
    const text = await page
      .locator('.assistant .markdown:not(.annotation-content)')
      .last()
      .innerText()
    await expect(page.locator('.execution-output').last()).toContainText('703')
    const latestChat = await latest()
    const answer = latestChat.messages.at(-1)
    expect(
      answer.steps.filter(
        (s) => s.status === 'done' && ['javascript', 'python', 'node'].includes(s.tool),
      ),
    ).toEqual([])
    expect(answer.steps.some((s) => s.tool === 'rust' && s.status === 'done')).toBe(true)
    metrics.rustAnswer = { text, steps: answer.steps }
    await page.locator('.agent-step-inspect').last().click()
    await page.screenshot({ path: path.join(out, 'rust-validated.png') })
  })
  await check(
    'Python request can be declined without execution or another approval prompt',
    async () => {
      await newChat()
      await input().fill('Use Python and assert to compute 37 * 19. Give the validated result.')
      await page.getByRole('button', { name: 'Send message', exact: true }).click()
      const dialog = page.getByRole('dialog', { name: 'Run Python on your device?' })
      await expect(dialog).toBeVisible({ timeout: 180000 })
      await dialog.getByRole('button', { name: 'Deny once', exact: true }).click()
      await expect(page.getByRole('button', { name: 'Stop response', exact: true })).toHaveCount(
        0,
        { timeout: 180000 },
      )
      await expect(dialog).toHaveCount(0)
      const answer = (await latest()).messages.at(-1)
      expect(answer.steps.filter((s) => s.status === 'done')).toEqual([])
      expect(answer.content).toContain('could not complete')
    },
  )
  await check('No renderer errors and original Library/model files preserved', async () => {
    expect(errors).toEqual([])
    expect((await call('rag_status')).documents.map((d) => d.id).sort()).toEqual(originalDocs)
    expect((await call('engine_status')).models.map((m) => m.name).sort()).toEqual(originalModels)
    expect((await call('protection_status')).affinity).toBe(17)
  })
} catch (e) {
  await page.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {})
  await writeFile(path.join(out, 'failure.txt'), String(e))
  throw e
} finally {
  await save()
  await call('quit_app').catch(() => {})
  await browser.close()
}
