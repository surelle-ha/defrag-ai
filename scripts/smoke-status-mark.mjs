// UI fixtures use a fresh browser context; no native app or user data is touched.
// Start pnpm dev first, then run node scripts/smoke-status-mark.mjs.
import { chromium, expect } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const out = path.resolve('work/status-mark-smoke')
await mkdir(out, { recursive: true })
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const context = await browser.newContext({ viewport: { width: 1120, height: 780 } })
const page = await context.newPage()
const errors = [],
  results = []
page.on('pageerror', (error) => errors.push(error.message))
const startedAt = Date.now() - 5000
const step = (id, tool, status, input, output) => ({
  id,
  tool,
  status,
  input,
  output,
  startedAt,
  elapsedMs: 240,
})
const conversation = {
  id: 'status-mark-ui-fixture',
  title: 'Status Mark UI verification',
  createdAt: startedAt,
  messages: [
    { id: 'user', role: 'user', content: 'UI preview: show the recorded steps for this task.' },
    {
      id: 'assistant',
      role: 'assistant',
      state: 'complete',
      content: 'The task activity is shown above.',
      steps: [
        step('list', 'file_list', 'done', '{"path":"D:/Example"}', '{"entries":["sample.txt"]}'),
        step(
          'search',
          'file_search',
          'done',
          '{"patterns":["*.txt"]}',
          '{"matches":["sample.txt"]}',
        ),
        step('python', 'python', 'error', 'print(total)', 'NameError: total is not defined'),
        step('library', 'library_search', 'stopped', '{"query":"notes"}', 'Search stopped.'),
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
const activity = page.getByRole('region', { name: 'Agent activity', exact: true })
async function changeStep(index, changes) {
  await activity.evaluate(
    (element, { index, changes }) => {
      const steps = element.__vueParentComponent.props.steps
      Object.assign(steps[index], changes)
    },
    { index, changes },
  )
}
async function check(name, run) {
  await run()
  results.push(name)
  console.log('PASS ' + name)
}
try {
  await page.goto('http://127.0.0.1:1420')
  await expect(activity).toBeVisible()
  await check('Actual chat renders stacked marks instead of nested accordions', async () => {
    await expect(activity.locator('.agent-step')).toHaveCount(4)
    await expect(activity.locator('details, summary')).toHaveCount(0)
    for (const [index, status] of ['done', 'done', 'failed', 'cancelled'].entries())
      await expect(activity.locator('.agent-step-mark').nth(index)).toHaveAttribute(
        'data-status',
        status,
      )
    await expect(activity).toContainText('Failed')
    await expect(activity).toContainText('Stopped')
    await changeStep(1, { status: 'running', elapsedMs: undefined, output: '' })
    const mark = activity.locator('.agent-step-mark').nth(1)
    await expect(mark).toHaveAttribute('data-indeterminate', '')
    const ring = mark.locator('circle').nth(1)
    const initial = await ring.getAttribute('stroke-dashoffset')
    await expect.poll(() => ring.getAttribute('stroke-dashoffset')).not.toBe(initial)
    await page.screenshot({ path: path.join(out, 'stack-running.png') })
  })
  await check('Keyboard inspection, switching, Escape and focus restoration work', async () => {
    const first = activity.getByRole('button', { name: 'Inspect List folder step 1', exact: true })
    await first.focus()
    await first.press('Enter')
    await expect(first).toHaveAttribute('aria-expanded', 'true')
    await expect(activity.getByRole('region', { name: 'List folder details' })).toContainText(
      'sample.txt',
    )
    await first.press('Escape')
    await expect(activity.locator('.agent-step-detail')).toHaveCount(0)
    await expect(first).toBeFocused()
    await first.click()
    await activity
      .getByRole('button', { name: 'Inspect Python execution step 3', exact: true })
      .click()
    await expect(activity.locator('.agent-step-detail')).toHaveCount(1)
    await expect(activity.locator('.agent-step-detail')).toContainText('NameError')
    await page.screenshot({ path: path.join(out, 'step-inspector.png') })
    await activity.getByRole('button', { name: 'Close step details', exact: true }).click()
    await expect(
      activity.getByRole('button', { name: 'Inspect Python execution step 3', exact: true }),
    ).toBeFocused()
  })
  await check('Running marks settle to a completed check and stop spinning', async () => {
    await changeStep(1, { status: 'done', elapsedMs: 420, output: '{"matches":["sample.txt"]}' })
    const mark = activity.locator('.agent-step-mark').nth(1)
    await expect(mark).toHaveAttribute('data-status', 'done')
    await expect
      .poll(() => mark.locator('svg').evaluate((element) => getComputedStyle(element).color))
      .toBe('rgb(145, 188, 162)')
    await expect
      .poll(() => mark.locator('circle').nth(1).getAttribute('stroke-dashoffset'))
      .toBe('0')
    await page.screenshot({ path: path.join(out, 'stack-completed.png') })
  })
  await check(
    'Reduced motion stops arc rotation and narrow layouts keep controls visible',
    async () => {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await changeStep(1, { status: 'running', elapsedMs: undefined })
      const ring = activity.locator('.agent-step-mark').nth(1).locator('circle').nth(1)
      await expect.poll(() => ring.getAttribute('stroke-dashoffset')).toBe('0')
      await page.waitForTimeout(200)
      expect(await ring.getAttribute('stroke-dashoffset')).toBe('0')
      await page.setViewportSize({ width: 560, height: 800 })
      await page.screenshot({ path: path.join(out, 'stack-narrow.png') })
      const bounds = await activity.boundingBox()
      for (const button of await activity.locator('.agent-step-inspect').all()) {
        const box = await button.boundingBox()
        expect(box.x).toBeGreaterThanOrEqual(bounds.x)
        expect(box.x + box.width).toBeLessThanOrEqual(bounds.x + bounds.width + 1)
      }
    },
  )
  await check('Unmounting an active mark produces no renderer errors', async () => {
    await page.setViewportSize({ width: 1120, height: 780 })
    await page.getByRole('button', { name: /^New conversation/ }).click()
    await expect(activity).toHaveCount(0)
    await page.waitForTimeout(100)
    expect(errors).toEqual([])
  })
} finally {
  await writeFile(path.join(out, 'results.json'), JSON.stringify({ results, errors }, null, 2))
  await browser.close()
}
