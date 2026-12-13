// Run only against the dedicated native test profile.
import { chromium, expect } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
const out = path.resolve(process.env.DEFRAG_TEST_OUTPUT || 'work/agent-generality-smoke')
const testModel = process.env.DEFRAG_TEST_MODEL || 'qwen3:1.7b'
const fixtures = path.resolve('work/agent-generality-fixtures').replaceAll('\\', '/')
for (const [folder, name, text] of [
  ['cmake-app', 'CMakeLists.txt', 'cmake_minimum_required(VERSION 3.20)\nproject(Example)\n'],
  ['beam-app', 'mix.exs', 'defmodule Example.MixProject do\n  use Mix.Project\nend\n'],
  ['bespoke-app', 'custom.projectspec', '{"workspace":"bespoke"}\n'],
]) {
  await mkdir(path.join(fixtures, folder), { recursive: true })
  await writeFile(path.join(fixtures, folder, name), text)
}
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
if ((await call('plugin:app|identifier')) !== 'com.defragai.agenttest') {
  await browser.close()
  throw Error(
    'Use the dedicated com.defragai.agenttest app; regular user storage must not be seeded.',
  )
}
const results = [],
  errors = [],
  metrics = {}
const failures = []
page.on('pageerror', (error) => errors.push(error.message))
const latest = () =>
  page.evaluate(() =>
    JSON.parse(localStorage.getItem('defrag.history'))[0]
      .messages.filter((m) => m.role === 'assistant')
      .at(-1),
  )
async function check(name, fn) {
  try {
    await fn()
    results.push(name)
    console.log('PASS ' + name)
  } catch (error) {
    failures.push({ name, error: String(error), answer: await latest().catch(() => null) })
    console.error('FAIL ' + name + ': ' + String(error))
  }
  await writeFile(
    path.join(out, 'results.json'),
    JSON.stringify({ results, failures, errors, metrics }, null, 2),
  )
}
async function newChat() {
  await page.getByRole('button', { name: /^New conversation/ }).click()
}
async function ask(text, { direct = false, deny = false } = {}) {
  await newChat()
  await page.getByRole('textbox', { name: 'Message Defrag AI', exact: true }).fill(text)
  await page.getByRole('button', { name: 'Send message', exact: true }).click()
  const deadline = Date.now() + 300000
  while (Date.now() < deadline) {
    const drawer = page.locator('.permission-drawer')
    if (await drawer.count()) {
      if (direct) throw Error('A direct-answer question requested an unexpected tool permission')
      if (await drawer.locator('.host-run-source').count()) {
        const code = await drawer.locator('.host-run-source').innerText()
        if (
          /os\.(?:remove|unlink|rmdir)|shutil\.(?:rmtree|move)|open\([^\n]+,[ ]*["'](?:w|a)/.test(
            code,
          )
        )
          throw Error('Unexpected modifying code during a read-only check')
        if (deny) await drawer.getByRole('button', { name: 'Deny once', exact: true }).click()
        else await drawer.getByRole('button', { name: /^Run / }).click()
      } else if (
        await drawer.getByRole('button', { name: 'Allow folder for session', exact: true }).count()
      ) {
        await drawer.getByRole('button', { name: 'Allow folder for session', exact: true }).click()
      } else throw Error('Unexpected file-change permission during a read-only check')
    }
    if (!(await page.getByRole('button', { name: 'Stop response', exact: true }).count())) {
      await expect(page.locator('.error-message')).toHaveCount(0)
      return latest()
    }
    await page.waitForTimeout(150)
  }
  const stop = page.getByRole('button', { name: 'Stop response', exact: true })
  if (await stop.count()) await stop.click()
  throw Error('Answer did not finish within the test budget')
}
try {
  await page.evaluate((testModel) => {
    localStorage.setItem(
      'defrag.preferences',
      JSON.stringify({
        version: 1,
        useCase: 'general',
        responseStyle: 'concise',
        userName: 'Lena',
        assistantName: 'Defrag AI',
      }),
    )
    localStorage.setItem('defrag.model', testModel)
    localStorage.setItem('defrag.remember', 'true')
    localStorage.setItem('defrag.history', '[]')
    localStorage.setItem('defrag.memoryEnabled', 'false')
    localStorage.setItem('defrag.autoTitles', 'false')
    localStorage.setItem(
      'defrag.agentOptions',
      JSON.stringify({ maxSteps: 6, host: true, javascript: true }),
    )
  }, testModel)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Choose model', exact: true })).toContainText(
    testModel.split(':')[1].toUpperCase(),
    { timeout: 30000 },
  )
  await call('set_acceleration', { settings: { mode: 'cpu', threads: 0, gpuLayers: 16 } })
  for (const runtime of ['python', 'rust', 'node'])
    await call('set_host_permission', { runtime, permission: 'ask' })
  await check('Personal recall is model-authored and uses no forced program', async () => {
    const answer = await ask('What is my name?', { direct: true })
    expect(answer.content).toContain('Lena')
    expect((answer.steps || []).filter((step) => step.tool !== 'planner')).toHaveLength(0)
    expect((answer.annotations || []).filter((note) => note.kind !== 'notice')).toHaveLength(0)
    metrics.personal = answer.content
  })
  await check(
    'The model derives search criteria for CMake and Elixir without an application project catalog',
    async () => {
      const answer = await ask(
        `Locate CMake and Elixir project folders under ${fixtures}. Inspect local files and tell me which folders you find.`,
      )
      expect(answer.steps.some((step) => step.status === 'done')).toBe(true)
      const evidence = answer.steps
        .filter((step) => step.status === 'done')
        .map((step) => step.output)
        .join('\n')
      expect(evidence).toContain('cmake-app')
      expect(evidence).toContain('beam-app')
      metrics.frameworks = { content: answer.content, tools: answer.steps.map((step) => step.tool) }
      await page.screenshot({ path: path.join(out, 'general-project-search.png') })
    },
  )
  await check(
    'A bespoke project marker works without adding a project type to the app',
    async () => {
      const answer = await ask(
        `Our internal workspace format uses a file named custom.projectspec. Find folders containing that file under ${fixtures}.`,
      )
      expect(answer.steps.some((step) => step.status === 'done')).toBe(true)
      expect(answer.steps.map((step) => step.output).join('\n')).toContain('bespoke-app')
      expect(answer.annotations.every((note) => note.origin === 'app')).toBe(true)
      metrics.bespoke = { content: answer.content, tools: answer.steps.map((step) => step.tool) }
    },
  )
  await check(
    'Exact tool output appears in a labeled quote annotation alongside an AI-written answer',
    async () => {
      const answer = await ask('Use Python to compute the SHA256 digest of the UTF-8 text "orbit".')
      const digest = createHash('sha256').update('orbit').digest('hex')
      const output = answer.annotations.find(
        (note) => note.kind === 'execution' && note.content.includes(digest),
      )
      expect(output).toBeTruthy()
      const annotation = page.locator('blockquote.app-annotation[data-kind="execution"]').last()
      await expect(annotation.locator('.execution-record-title')).toContainText(
        'Recorded execution',
      )
      await expect(annotation).toContainText(digest)
      await annotation
        .locator('.execution-output')
        .getByRole('button', { name: 'Copy code', exact: true })
        .click()
      await expect(
        annotation.getByRole('button', { name: 'Code copied', exact: true }),
      ).toBeVisible()
      await page.screenshot({ path: path.join(out, 'tool-output-annotation.png') })
      metrics.digest = { content: answer.content, annotation: output }
    },
  )
  await check(
    'App-generated denial text is clearly annotated and is not substituted for the AI reply',
    async () => {
      const answer = await ask('Use Python to compute the product of 37 and 19.', { deny: true })
      const notice = answer.annotations.find((note) => note.kind === 'notice')
      expect(notice).toBeTruthy()
      expect(answer.content).not.toBe(notice.content)
      await expect(
        page.locator('blockquote.app-annotation[data-kind="notice"] summary').last(),
      ).toContainText('App notice')
      await page.screenshot({ path: path.join(out, 'app-notice-annotation.png') })
      const text = answer.content
      await page.reload()
      expect((await latest()).content).toBe(text)
      expect(
        (await latest()).annotations.some(
          (note) => note.origin === 'app' && note.kind === 'notice',
        ),
      ).toBe(true)
    },
  )
  await check('No renderer errors', async () => expect(errors).toEqual([]))
} finally {
  await writeFile(
    path.join(out, 'results.json'),
    JSON.stringify({ results, failures, errors, metrics }, null, 2),
  )
  await browser.close()
}
if (failures.length) throw Error(`${failures.length} native checks failed; see ${out}/results.json`)
