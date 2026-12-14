// Real local-model planning against the isolated native MCP fixture.
import { chromium, expect } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
const out = path.resolve('work/mcp-agent-smoke')
await mkdir(out, { recursive: true })
const browser = await chromium.connectOverCDP('http://127.0.0.1:9228'),
  page = browser
    .contexts()[0]
    .pages()
    .find((p) => p.url().includes('1420'))
const call = (cmd, args = {}) =>
  page.evaluate(({ cmd, args }) => window.__TAURI_INTERNALS__.invoke(cmd, args), { cmd, args })
if ((await call('plugin:app|identifier')) !== 'com.defragai.featuretest') {
  await browser.close()
  throw Error('Use the isolated test app.')
}
const config = {
  id: randomUUID(),
  name: 'MCP agent fixture',
  transport: 'stdio',
  command: process.execPath,
  args: [path.resolve('scripts/fixtures/mcp-server.mjs')],
  url: '',
}
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
let answer
try {
  await call('mcp_save', { config })
  await call('mcp_connect', { id: config.id, token: null, env: {} })
  await page.evaluate(() => {
    localStorage.setItem('defrag.history', '[]')
    localStorage.setItem('defrag.remember', 'true')
    localStorage.setItem('defrag.model', 'qwen3:1.7b')
    localStorage.setItem('defrag.autoTitles', 'false')
    localStorage.setItem('defrag.memoryEnabled', 'false')
    localStorage.setItem(
      'defrag.agentOptions',
      JSON.stringify({ maxSteps: 6, host: false, javascript: false }),
    )
  })
  await page.reload()
  await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeVisible()
  await page
    .getByRole('textbox', { name: 'Message Defrag AI', exact: true })
    .fill(
      'Use my connected MCP tool echo_fixture to echo the text "MCP integration verified". Report the value returned by the tool.',
    )
  await page.getByRole('button', { name: 'Send message', exact: true }).click()
  const deadline = Date.now() + 240000
  while (Date.now() < deadline) {
    const allow = page.getByRole('button', { name: 'Allow once', exact: true })
    if (await allow.count()) {
      await expect(
        page.getByRole('dialog', { name: 'Allow MCP tool?', exact: true }),
      ).toContainText('MCP integration verified')
      await allow.click()
    }
    if (!(await page.getByRole('button', { name: 'Stop response', exact: true }).count())) break
    await page.waitForTimeout(200)
  }
  await expect(page.getByRole('button', { name: 'Stop response', exact: true })).toHaveCount(0)
  await expect(page.locator('.error-message')).toHaveCount(0)
  answer = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('defrag.history'))[0]
      .messages.filter((m) => m.role === 'assistant')
      .at(-1),
  )
  expect(
    answer.steps.some(
      (s) =>
        s.tool === 'mcp' && s.status === 'done' && s.output.includes('MCP integration verified'),
    ),
  ).toBe(true)
  await expect(page.locator('.message.assistant')).toContainText('MCP integration verified')
  expect(errors).toEqual([])
  await page.screenshot({ path: path.join(out, 'model-mcp-result.png') })
  console.log(
    'PASS Real Qwen 3 1.7B discovered and called the native MCP tool through a permission review',
  )
} finally {
  const stop = page.getByRole('button', { name: 'Stop response', exact: true })
  if (await stop.count()) await stop.click().catch(() => {})
  await call('mcp_remove', { id: config.id }).catch(() => {})
  await writeFile(path.join(out, 'results.json'), JSON.stringify({ answer, errors }, null, 2))
  await browser.close()
}
