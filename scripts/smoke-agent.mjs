import { chromium, expect } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
// Dedicated WebView test profile only; existing Library/model files are read-only.
const out = path.resolve(process.env.DEFRAG_TEST_OUTPUT || 'work/agent-smoke')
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
    localStorage.setItem(
      'defrag.conversationOptions',
      JSON.stringify({ autoCompact: true, autoSaveMemories: false, memoryProfile: 'balanced' }),
    )
    localStorage.setItem('defrag.autoTitles', 'true')
    localStorage.setItem('defrag.agentOptions', JSON.stringify({ maxSteps: 4, javascript: true }))
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('button', { name: 'Choose model', exact: true })).toContainText(
    '1.7B',
  )
  await check(
    'Native clock and isolated JavaScript execute real checks and interrupt loops',
    async () => {
      const clock = await call('agent_clock')
      expect(Math.abs(Date.now() - clock.unixMilliseconds)).toBeLessThan(5000)
      expect(clock.local).toMatch(/[+-]\d\d:\d\d$/)
      const output = await call('agent_javascript', {
        code: 'const result=37*19; assert(result===703);assert(typeof fetch==="undefined" && typeof process==="undefined" && typeof require==="undefined");return result;',
      })
      expect(output.ok).toBe(true)
      expect(output.result).toBe(703)
      expect(output.assertionsPassed).toBe(2)
      const failed = await call('agent_javascript', {
        code: 'try{assert(false,"failed check")}catch{};return 1;',
      })
      expect(failed.ok).toBe(false)
      expect(failed.assertionsFailed).toBe(1)
      const timed = await call('agent_javascript', { code: 'while(true){}' })
      expect(timed.ok).toBe(false)
      const host = await call('agent_host_info')
      expect(host.logicalThreads).toBeGreaterThan(0)
      expect(host).not.toHaveProperty('hostName')
      expect((await call('protection_status')).affinity).toBe(17)
    },
  )
  await check(
    'The installed local model selects JavaScript, validates 703, and generates a topic title',
    async () => {
      await toggle('Agent mode', true)
      const reply = await send(
        'Use JavaScript to compute 37 * 19 and validate it with assert. Then give only the result.',
      )
      const c = await latest(),
        answer = c.messages.at(-1)
      expect(
        answer.steps.some(
          (s) =>
            s.tool === 'javascript' &&
            s.status === 'done' &&
            s.assertionsPassed > 0 &&
            JSON.parse(s.output).result === 703,
        ),
      ).toBe(true)
      expect(reply).toContain('703')
      expect(c.titleOrigin).toBe('auto')
      expect(c.title).not.toBe(c.messages[0].content.slice(0, 42))
      expect(c.title.length).toBeLessThanOrEqual(64)
      metrics.initialTitle = c.title
      metrics.validatedResult = 703
      await page.screenshot({ path: path.join(out, 'javascript.png') })
    },
  )
  await check('Conversation title changes with a new topic and persists after reload', async () => {
    await toggle('Agent mode', false)
    await send(
      'New topic: plan a woodland bird photography outing this weekend. Ask one useful planning question.',
    )
    await send(
      'Focus on a short sunrise walk in a public forest with beginner camera gear. Give a concise itinerary.',
    )
    const c = await latest()
    expect(c.title).not.toBe(metrics.initialTitle)
    expect(c.titleUserCount).toBe(3)
    metrics.updatedTitle = c.title
    await page.reload({ waitUntil: 'domcontentloaded' })
    expect((await latest()).title).toBe(c.title)
    await expect(page.locator('.history-row.selected')).toContainText(c.title)
  })
  await check('Time awareness works without Web or unnecessary tool calls', async () => {
    await newChat()
    const clock = await call('agent_clock')
    const reply = await send(
      'According to the host clock, give the current LOCAL date as YYYY-MM-DD and the LOCAL UTC offset. Do not use the UTC date.',
    )
    expect(reply).toContain(clock.local.slice(0, 10))
    expect(reply).toContain(clock.local.slice(-6))
    metrics.localDate = clock.local.slice(0, 10)
  })
  await check(
    'Agent retrieves actual Open-Meteo weather with timestamped references and no API key',
    async () => {
      await newChat()
      await toggle('Agent mode', true)
      await toggle('Web search', true)
      await send(
        'What is the current weather in Tokyo? Use the weather tool first. Report the temperature and its reference.',
      )
      const answer = (await latest()).messages.at(-1),
        step = answer.steps.find((s) => s.tool === 'weather' && s.status === 'done')
      expect(step).toBeTruthy()
      const data = JSON.parse(step.output)
      expect(typeof data.current.temperature_2m).toBe('number')
      expect(data.timezone).toBeTruthy()
      const source = answer.sources.find((s) => s.provider === 'Open-Meteo')
      expect(source).toBeTruthy()
      expect(Date.now() - Date.parse(source.retrievedAt)).toBeLessThan(180000)
      metrics.weather = {
        location: data.location,
        temperature: data.current.temperature_2m,
        observedAt: data.current.time,
        retrievedAt: source.retrievedAt,
      }
      await expect(page.locator('.source-card').filter({ hasText: 'Weather for' })).toBeVisible()
      await page.screenshot({ path: path.join(out, 'weather.png') })
    },
  )
  await check(
    'Disabling the runtime cannot turn failed validation into a guessed result',
    async () => {
      await toggle('Web search', false)
      await agentSettings()
      await page.getByLabel('Agent tool steps', { exact: true }).selectOption('2')
      await toggle('Agent JavaScript runtime', false)
      await page.getByRole('button', { name: 'Close settings', exact: true }).click()
      await newChat()
      const reply = await send(
        'Use JavaScript and assert to compute 37 * 19. Give the validated result.',
      )
      expect(reply).toContain('could not complete')
      expect(
        (await latest()).messages
          .at(-1)
          .steps.some((s) => s.tool === 'javascript' && s.status === 'done'),
      ).toBe(false)
      await agentSettings()
      await toggle('Agent JavaScript runtime', true)
      await page.getByLabel('Agent tool steps', { exact: true }).selectOption('4')
      await page.getByRole('button', { name: 'Close settings', exact: true }).click()
    },
  )
  await check('Stop cancels planning and compact controls fit the smaller window', async () => {
    await newChat()
    await input().fill(
      'Use JavaScript to implement a prime sieve, check it against trial division on many values, and report the count of primes below 100000.',
    )
    await page.getByRole('button', { name: 'Send message', exact: true }).click()
    await page.getByRole('button', { name: 'Stop response', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Stop response', exact: true })).toHaveCount(0, {
      timeout: 30000,
    })
    expect((await latest()).messages.at(-1).state).toBe('stopped')
    await page.setViewportSize({ width: 760, height: 560 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await expect(page.getByRole('switch', { name: 'Agent mode', exact: true })).toHaveCount(0)
    await expect(input()).toBeInViewport()
  })
  expect(errors).toEqual([])
} catch (e) {
  await writeFile(
    path.join(out, 'failed-fixture.json'),
    JSON.stringify(await latest(), null, 2),
  ).catch(() => {})
  await page.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {})
  throw e
} finally {
  try {
    if (originalDocs)
      expect((await call('rag_status')).documents.map((d) => d.id).sort()).toEqual(originalDocs)
    if (originalModels)
      expect((await call('engine_status')).models.map((m) => m.name).sort()).toEqual(originalModels)
    metrics.existingDocumentsAndModelsPreserved = true
    await save()
  } finally {
    await call('quit_app').catch(() => {})
    await browser.close()
  }
}
