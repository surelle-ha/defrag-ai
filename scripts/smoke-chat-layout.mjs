// Fresh browser context only. Run pnpm dev first.
import { chromium, expect } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
const out = path.resolve('work/chat-layout-smoke')
await mkdir(out, { recursive: true })
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const context = await browser.newContext({ viewport: { width: 1120, height: 800 } })
const page = await context.newPage()
const source = 'payload = "' + 'long_unbroken_path_segment_'.repeat(150) + '"\nprint(payload)'
const stdout = 'C:\\Example\\' + 'very_long_directory\\'.repeat(120) + 'result.txt'
const conversation = {
  id: 'layout',
  title: 'Layout verification',
  createdAt: Date.now(),
  messages: [
    { id: 'user', role: 'user', content: 'UI fixture: long recorded code and output.' },
    {
      id: 'assistant',
      role: 'assistant',
      state: 'complete',
      content: 'The recorded execution stays within the chat column.',
      annotations: [
        {
          origin: 'app',
          kind: 'execution',
          tool: 'python',
          content: '```text\n' + stdout + '\n```',
          execution: {
            stepId: 'work',
            source,
            language: 'python',
            status: 'done',
            exitCode: 0,
            checkedBy: ['check'],
          },
        },
      ],
    },
  ],
}
await context.addInitScript((conversation) => {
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
  localStorage.setItem('defrag.remember', 'true')
  localStorage.setItem('defrag.history', JSON.stringify([conversation]))
}, conversation)
const results = [],
  errors = []
page.on('pageerror', (e) => errors.push(e.message))
try {
  await page.goto('http://127.0.0.1:1420')
  await expect(page.locator('.execution-record')).toBeVisible()
  const nav = page.getByRole('navigation', { name: 'Workspace tools' })
  await expect(nav.getByRole('button', { name: 'Toggle always on top', exact: true })).toHaveCount(
    1,
  )
  await expect(
    page
      .locator('.titlebar-right')
      .getByRole('button', { name: 'Toggle always on top', exact: true }),
  ).toHaveCount(0)
  const settings = await nav.getByRole('button', { name: 'Settings', exact: true }).boundingBox()
  const pin = await nav
    .getByRole('button', { name: 'Toggle always on top', exact: true })
    .boundingBox()
  expect(pin.x).toBeGreaterThan(settings.x)
  results.push('Always on Top is beside Library and Settings on the left')
  for (const width of [1440, 1120, 820, 560]) {
    await page.setViewportSize({ width, height: 850 })
    const dimensions = await page.locator('.execution-record').evaluate((element) => {
      const body = element.closest('.message-body'),
        column = element.closest('.messages')
      return {
        record: element.getBoundingClientRect().toJSON(),
        body: body.getBoundingClientRect().toJSON(),
        column: column.getBoundingClientRect().toJSON(),
        pre: [...element.querySelectorAll('pre')].map((pre) => ({
          width: pre.clientWidth,
          scroll: pre.scrollWidth,
        })),
      }
    })
    expect(dimensions.record.right).toBeLessThanOrEqual(dimensions.body.right + 1)
    expect(dimensions.body.right).toBeLessThanOrEqual(dimensions.column.right + 1)
    expect(dimensions.column.width).toBeLessThanOrEqual(720)
    for (const pre of dimensions.pre) expect(pre.scroll).toBeLessThanOrEqual(pre.width + 1)
    await expect(page.locator('.execution-source code')).toHaveText(source)
    await expect(page.locator('.execution-output code')).toHaveText(stdout)
    await page.screenshot({ path: path.join(out, `width-${width}.png`) })
    results.push(`${width}px: source/output wrap without horizontal scrolling or changing text`)
  }
  expect(errors).toEqual([])
  console.log(results.join('\n'))
} finally {
  await writeFile(path.join(out, 'results.json'), JSON.stringify({ results, errors }, null, 2))
  await browser.close()
}
