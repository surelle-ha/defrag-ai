// Dedicated native test app only. Does not seed regular user storage.
import { chromium, expect } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
const out = path.resolve('work/execution-answer-smoke')
const testModel = process.env.DEFRAG_TEST_MODEL || 'qwen3:1.7b'
await mkdir(out, { recursive: true })
const browser = await chromium.connectOverCDP('http://127.0.0.1:9228')
const page = browser
  .contexts()
  .flatMap((context) => context.pages())
  .find((page) => page.url().includes('1420'))
if (!page) throw Error('Start the dedicated native test app first.')
const call = (cmd, args = {}) =>
  page.evaluate(({ cmd, args }) => window.__TAURI_INTERNALS__.invoke(cmd, args), { cmd, args })
if ((await call('plugin:app|identifier')) !== 'com.defragai.agenttest') {
  await browser.close()
  throw Error('Refusing to seed regular user storage.')
}
const results = [],
  errors = [],
  answers = []
page.on('pageerror', (error) => errors.push(error.message))
async function ask(prompt) {
  await page.getByRole('button', { name: /^New conversation/ }).click()
  await page.getByRole('textbox', { name: 'Message Defrag AI', exact: true }).fill(prompt)
  await page.getByRole('button', { name: 'Send message', exact: true }).click()
  const deadline = Date.now() + 300000
  while (Date.now() < deadline) {
    const drawer = page.locator('.permission-drawer')
    if (await drawer.count()) {
      const code = await drawer.locator('.host-run-source').innerText()
      if (
        /\b(?:open|exec|eval|__import__)\s*\(|\b(?:os|subprocess|socket|urllib|http|requests|shutil|fs|child_process)\b/.test(
          code,
        )
      )
        throw Error('Unexpected host access in a calculation check.')
      await drawer.getByRole('button', { name: /^Run / }).click()
    }
    if (!(await page.getByRole('button', { name: 'Stop response', exact: true }).count())) {
      await expect(page.locator('.error-message')).toHaveCount(0)
      return page.evaluate(() =>
        JSON.parse(localStorage.getItem('defrag.history'))[0]
          .messages.filter((m) => m.role === 'assistant')
          .at(-1),
      )
    }
    await page.waitForTimeout(150)
  }
  throw Error('Execution answer did not finish within the test budget.')
}
try {
  await page.evaluate((testModel) => {
    localStorage.setItem(
      'defrag.preferences',
      JSON.stringify({
        version: 1,
        useCase: 'general',
        responseStyle: 'concise',
        userName: 'Preview',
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
      JSON.stringify({ maxSteps: 4, host: true, javascript: true }),
    )
  }, testModel)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Choose model', exact: true })).toContainText(
    testModel.split(':')[1].toUpperCase(),
    { timeout: 30000 },
  )
  await call('set_acceleration', { settings: { mode: 'cpu', threads: 0, gpuLayers: 16 } })
  for (const runtime of ['python', 'node'])
    await call('set_host_permission', { runtime, permission: 'ask' })
  for (const [name, prompt, runtime] of [
    [
      'cosine',
      'using python create a script to generate 2 vectors and compute their cosine similarity no numpy pure std or built in.',
      'python',
    ],
    [
      'norm',
      'how is euclidean norm computed. using std or built in operation of python create a function and output to do it.',
      'python',
    ],
    [
      'node',
      'Use Node.js and its built-in crypto module to print the SHA256 of the UTF-8 text "orbit".',
      'node',
    ],
  ]) {
    const answer = await ask(prompt)
    answers.push({ name, ...answer })
    const runs = answer.annotations.filter((note) => note.kind === 'execution')
    expect(runs.length).toBeGreaterThan(0)
    for (const record of runs) {
      const step = answer.steps.find((step) => step.id === record.execution.stepId)
      expect(record.execution.source).toBe(step.input)
      expect(step.tool).toBe(runtime)
      expect(step.status).toBe('done')
      const output = JSON.parse(step.output).stdout
      expect(output.trim()).not.toBe('')
      expect(record.content).toContain(output)
      const actualCard = page.locator(`.execution-record[data-step-id="${step.id}"]`)
      await expect(actualCard.locator('.execution-source code')).toHaveText(step.input)
      await expect(actualCard.locator('.execution-output')).toContainText(output.trim())
    }
    expect(answer.content).not.toMatch(/```|~~~/)
    await expect(page.locator('.assistant .markdown:not(.annotation-content) pre')).toHaveCount(0)
    const isBefore = await page.evaluate(() => {
      const record = document.querySelector('.execution-record')
      const prose = document.querySelector('.assistant .markdown:not(.annotation-content)')
      return !prose || !!(record.compareDocumentPosition(prose) & Node.DOCUMENT_POSITION_FOLLOWING)
    })
    expect(isBefore).toBe(true)
    await page.evaluate(() => {
      navigator.clipboard.writeText = async (text) => {
        window.__copiedExecution = text
      }
    })
    await page
      .locator('.execution-source')
      .last()
      .getByRole('button', { name: 'Copy code', exact: true })
      .click()
    expect(await page.evaluate(() => window.__copiedExecution)).toBe(runs.at(-1).execution.source)
    await page
      .locator('.execution-record')
      .last()
      .screenshot({ path: path.join(out, `${name}-record.png`) })
    await page.reload()
    await expect(page.locator('.execution-record')).toHaveCount(runs.length)
    results.push(
      `${name}: one recorded program/output pair, prose-only explanation, exact copy and persisted record`,
    )
    console.log('PASS ' + results.at(-1))
  }
  expect(errors).toEqual([])
} finally {
  await writeFile(
    path.join(out, 'results.json'),
    JSON.stringify({ results, errors, answers }, null, 2),
  )
  await browser.close()
}
