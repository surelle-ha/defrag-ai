// Isolated test app; only unique, owned Desktop files are created and removed.
import { chromium, expect } from '@playwright/test'
import { mkdir, readFile, writeFile, unlink, access } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
const out = path.resolve('work/recovery-smoke')
await mkdir(out, { recursive: true })
await expect
  .poll(
    async () => {
      try {
        return (await fetch('http://127.0.0.1:9228/json/version')).ok
      } catch {
        return false
      }
    },
    { timeout: 60000 },
  )
  .toBe(true)
const browser = await chromium.connectOverCDP('http://127.0.0.1:9228')
await expect
  .poll(
    () =>
      browser
        .contexts()
        .flatMap((c) => c.pages())
        .some((p) => p.url().includes('1420')),
    { timeout: 30000 },
  )
  .toBe(true)
const page = browser
  .contexts()
  .flatMap((c) => c.pages())
  .find((p) => p.url().includes('1420'))
const call = (cmd, args = {}) =>
  page.evaluate(({ cmd, args }) => window.__TAURI_INTERNALS__.invoke(cmd, args), { cmd, args })
if ((await call('plugin:app|identifier')) !== 'com.defragai.agenttest') {
  await browser.close()
  throw Error('Use the dedicated test app only.')
}
// Tauri's invoke API is immutable. Inject one planner fixture through the dev
// module response instead. Default plans are deterministic test fixtures; use
// DEFRAG_TEST_LIVE_MODEL=1 to exercise model-written recovery. Execution is native.
await page.route(/\/utils\/agent\.ts(?:\?|$)/, async (route) => {
  const response = await route.fetch()
  const body = await response.text()
  const entry = 'export async function runAgent(input) {'
  if (!body.includes(entry)) throw Error('Planner fixture entry not found')
  await route.fulfill({
    response,
    body: body.replace(
      entry,
      entry +
        `
    const fixture = window.__defragTestFirstPlan;
    if (fixture) {
      delete window.__defragTestFirstPlan;
      const realPlan = input.plan;
      let sequence = 0;
      input.plan = async (...args) => {
        sequence++;
        if (sequence === 1) return JSON.stringify({tool:'python',code:fixture.broken});
        if (${process.env.DEFRAG_TEST_LIVE_MODEL !== '1'}) {
          if (sequence === 2) return JSON.stringify({tool:'finish'});
          if (sequence === 3) return JSON.stringify({tool:'python',code:fixture.corrected,retryOf:input.steps[0].id,change:'Resolve the destination through the known-folder environment instead of an unescaped literal.'});
          if (sequence === 4) return JSON.stringify({tool:'validate',runtime:'python',code:fixture.check,forSteps:[input.steps[1].id]});
          return JSON.stringify({tool:'finish'});
        }
        return realPlan(...args);
      };
    }
  `,
    ),
  })
})
const results = [],
  answers = [],
  errors = [],
  owned = []
page.on('pageerror', (e) => errors.push(e.message))
const desktop = (await call('file_workspace_status')).locations.Desktop
const expected = 35 / 55
async function exists(file) {
  try {
    await access(file)
    return true
  } catch {
    return false
  }
}
async function ask(prompt, filename) {
  await page.getByRole('button', { name: /^New conversation/ }).click()
  await page.getByRole('textbox', { name: 'Message Defrag AI', exact: true }).fill(prompt)
  await page.getByRole('button', { name: 'Send message', exact: true }).click()
  const deadline = Date.now() + 600000
  while (Date.now() < deadline) {
    const drawer = page.locator('.permission-drawer')
    if (await drawer.count()) {
      if (await drawer.locator('.host-run-source').count()) {
        const code = await drawer.locator('.host-run-source').innerText()
        if (
          /\b(?:remove|unlink|rmtree|rmdir|subprocess|socket|urllib|requests|exec|eval)\b/.test(
            code,
          )
        )
          throw Error('Unexpected side effect in recovery check')
        if (/\b(?:open|write_text|read_text)\b/.test(code) && !code.includes(filename))
          throw Error('File operation does not identify the owned fixture')
        await drawer.getByRole('button', { name: /^Run / }).click()
      } else if (
        await drawer.getByRole('button', { name: 'Allow folder for session', exact: true }).count()
      ) {
        await expect(drawer).toContainText(desktop)
        await drawer.getByRole('button', { name: 'Allow folder for session', exact: true }).click()
      } else {
        await expect(drawer).toContainText(filename)
        await drawer.getByRole('button', { name: 'Create file', exact: true }).click()
      }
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
  throw Error('Recovery did not finish within the test budget')
}
try {
  await page.evaluate(() => {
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
    localStorage.setItem('defrag.model', 'qwen3:4b')
    localStorage.setItem('defrag.remember', 'true')
    localStorage.setItem('defrag.history', '[]')
    localStorage.setItem('defrag.memoryEnabled', 'false')
    localStorage.setItem('defrag.autoTitles', 'false')
    localStorage.setItem(
      'defrag.agentOptions',
      JSON.stringify({ maxSteps: 8, host: true, javascript: true }),
    )
  })
  await page.reload()
  await expect(page.getByRole('button', { name: 'Choose model', exact: true })).toContainText(
    '4B',
    { timeout: 30000 },
  )
  await call('set_acceleration', { settings: { mode: 'cpu', threads: 0, gpuLayers: 16 } })
  await call('set_host_permission', { runtime: 'python', permission: 'ask' })
  for (const injected of process.env.DEFRAG_TEST_BASELINE ? [false, true] : [true]) {
    const filename = `defrag-recovery-${randomUUID()}.txt`,
      target = path.resolve(desktop, filename)
    if (await exists(target)) throw Error('Fixture collision')
    owned.push(target)
    if (injected)
      await page.evaluate(
        ({ filename, desktop }) => {
          const broken =
            "import math\na=[1,2,3,4,5]\nb=[5,4,3,2,1]\ndef cosine(x,y):\n    return sum(i*j for i,j in zip(x,y))/(math.sqrt(sum(i*i for i in x))*math.sqrt(sum(j*j for j in y)))\nvalue=cosine(a,b)\ntarget='" +
            desktop +
            '\\' +
            filename +
            "'\nwith open(target,'x') as f:\n    f.write(str(value))\nprint(value)"
          const corrected = `import math, os
from pathlib import Path
a = [1, 2, 3, 4, 5]
b = [5, 4, 3, 2, 1]
def cosine(x, y):
    return sum(i*j for i,j in zip(x,y)) / (math.sqrt(sum(i*i for i in x)) * math.sqrt(sum(j*j for j in y)))
value = cosine(a, b)
target = Path(os.environ['DEFRAG_DESKTOP']) / '${filename}'
with target.open('x', encoding='utf-8') as f:
    f.write(str(value))
print(value)
`
          const check = `import math, os
from pathlib import Path
p = Path(os.environ['DEFRAG_DESKTOP']) / '${filename}'
assert p.is_file(), 'Destination is missing'
actual = float(p.read_text(encoding='utf-8'))
x, y = [1,2,3,4,5], [5,4,3,2,1]
expected = sum(a*b for a,b in zip(x,y)) / (math.hypot(*x) * math.hypot(*y))
assert math.isclose(actual, expected, rel_tol=1e-12), 'Saved value is incorrect'
print('Destination exists and numeric content matches the recomputed result')
`
          window.__defragTestFirstPlan = { broken, corrected, check }
        },
        { filename, desktop },
      )
    const answer = await ask(
      `using python generate a 2 vectors and create a function to compute cosine similarity then store the result value in a txt file in desktop. Use vectors [1,2,3,4,5] and [5,4,3,2,1], save only the numeric result in ${filename}.`,
      filename,
    )
    answers.push({ injected, ...answer })
    expect(answer.agentLimited).toBe(false)
    const checks = answer.steps.filter(
      (step) => step.phase === 'validation' && step.status === 'done',
    )
    expect(checks.length).toBeGreaterThan(0)
    expect(
      checks.some((step) => step.input.includes(filename) && /(?:read|open)/.test(step.input)) ||
        answer.steps.some(
          (step) =>
            step.tool === 'file_read' && step.status === 'done' && step.input.includes(filename),
        ),
    ).toBe(true)
    const value = Number((await readFile(target, 'utf8')).trim())
    expect(value).toBeCloseTo(expected, 12)
    if (injected) {
      expect(answer.steps[0].status).toBe('error')
      expect(answer.steps[0].output).toContain('unicodeescape')
      expect(
        answer.steps.some((step) => step.retryOf === answer.steps[0].id && step.status === 'done'),
      ).toBe(true)
      expect(answer.annotations.some((note) => note.execution?.stepId === answer.steps[0].id)).toBe(
        false,
      )
    }
    expect(answer.annotations.some((note) => note.execution?.checkedBy?.length)).toBe(true)
    await page.screenshot({
      path: path.join(out, injected ? 'corrected-and-checked.png' : 'saved-and-checked.png'),
    })
    results.push(
      injected
        ? process.env.DEFRAG_TEST_LIVE_MODEL === '1'
          ? 'Actual unicodeescape failure repaired by the model, file saved and checked'
          : 'Controller rejected premature finish, ran a fixture repair, and natively checked the Desktop file'
        : 'Desktop result saved and independently checked',
    )
    console.log('PASS ' + results.at(-1))
    await writeFile(
      path.join(out, 'results.json'),
      JSON.stringify({ results, errors, answers }, null, 2),
    )
    await page.reload()
  }
  expect(errors).toEqual([])
} finally {
  const stop = page.getByRole('button', { name: 'Stop response', exact: true })
  if (await stop.count()) {
    await stop.click()
    await expect(stop).toHaveCount(0, { timeout: 30000 })
  }
  await writeFile(
    path.join(out, 'results.json'),
    JSON.stringify({ results, errors, answers }, null, 2),
  )
  for (const target of owned) {
    if (
      path.dirname(path.resolve(target)).toLowerCase() !== path.resolve(desktop).toLowerCase() ||
      !path.basename(target).startsWith('defrag-recovery-')
    )
      throw Error('Refusing fixture cleanup')
    if (await exists(target)) await unlink(target)
  }
  await browser.close()
}
