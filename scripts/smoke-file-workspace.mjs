import { chromium, expect } from '@playwright/test'
import { mkdir, writeFile, readFile, unlink, rmdir, symlink } from 'node:fs/promises'
import path from 'node:path'
// Dedicated WebView test profile only; existing Library/model files are read-only.
const out = path.resolve(process.env.DEFRAG_TEST_OUTPUT || 'work/files-smoke')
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

const root = path.join(out, 'fixture-' + crypto.randomUUID()),
  note = path.join(root, 'notes.md'),
  fresh = path.join(root, 'created.json')
const outside = path.join(out, 'outside-' + crypto.randomUUID() + '.txt')
const escape = path.join(root, 'escape')
const original = '# Project note\nColor: red\nKeep: unchanged\n'
await mkdir(root, { recursive: true })
await writeFile(note, original)
await writeFile(outside, 'Outside the approved folder')
const simplePath = (p) => p.split(path.sep).join('/')
let originalDocs, originalModels
async function complete() {
  await expect(page.getByRole('button', { name: 'Stop response', exact: true })).toHaveCount(0, {
    timeout: 120000,
  })
  return (await latest()).messages.at(-1)
}
async function submit(question) {
  await input().fill(question)
  await page.getByRole('button', { name: 'Send message', exact: true }).click()
}
async function waitDialog(name) {
  const dialog = page.getByRole('dialog', { name, exact: true })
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
  await check('Native folder grants are explicit, scoped, cancellable and revocable', async () => {
    await expect(call('agent_file_read', { path: note })).rejects.toBeTruthy()
    const cancelled = await call('prepare_folder_access', { path: root })
    await call('cancel_file_action', { id: cancelled.id })
    await expect(call('grant_folder_access', { id: cancelled.id })).rejects.toBeTruthy()
    const grant = await call('prepare_folder_access', { path: root })
    await call('grant_folder_access', { id: grant.id })
    expect(
      (await call('agent_file_list', { path: root })).entries.some((e) => e.name === 'notes.md'),
    ).toBe(true)
    const read = await call('agent_file_read', { path: note })
    expect(read.content).toBe(original)
    await symlink(out, escape, 'junction')
    await expect(
      call('agent_file_read', { path: path.join(escape, path.basename(outside)) }),
    ).rejects.toBeTruthy()
    await rmdir(escape)
    await expect(call('agent_file_read', { path: outside })).rejects.toBeTruthy()
    await call('revoke_folder_access', { path: (await call('file_workspace_status')).roots[0] })
    await expect(call('agent_file_read', { path: note })).rejects.toBeTruthy()
  })
  await check(
    'Native edits back up originals and reject concurrent saves and reused previews',
    async () => {
      const grant = await call('prepare_folder_access', { path: root })
      await call('grant_folder_access', { id: grant.id })
      const read = await call('agent_file_read', { path: note })
      const preview = await call('prepare_file_edit', {
        readId: read.readId,
        oldText: 'Color: red',
        newText: 'Color: blue',
      })
      expect(preview.before).toBe(original)
      expect(await readFile(note, 'utf8')).toBe(original)
      const receipt = await call('apply_file_change', { id: preview.id })
      expect(receipt.verified).toBe(true)
      expect(await readFile(receipt.backupPath, 'utf8')).toBe(original)
      expect(await readFile(note, 'utf8')).toBe(original.replace('red', 'blue'))
      await expect(call('apply_file_change', { id: preview.id })).rejects.toBeTruthy()
      const current = await call('agent_file_read', { path: note })
      const pending = await call('prepare_file_edit', {
        readId: current.readId,
        oldText: 'Color: blue',
        newText: 'Color: purple',
      })
      await writeFile(note, 'external change')
      await expect(call('apply_file_change', { id: pending.id })).rejects.toThrow(/changed/i)
      expect(await readFile(note, 'utf8')).toBe('external change')
      await writeFile(note, original)
      const create = await call('prepare_file_write', {
        path: fresh,
        content: '{"created":true}\n',
      })
      expect(create.kind).toBe('create')
      expect((await call('apply_file_change', { id: create.id })).verified).toBe(true)
      expect(await readFile(fresh, 'utf8')).toBe('{"created":true}\n')
      await expect(
        call('prepare_file_write', { path: fresh, content: 'overwrite' }),
      ).rejects.toBeTruthy()
      await call('revoke_folder_access', { path: (await call('file_workspace_status')).roots[0] })
    },
  )
  await check(
    'Agent reads a real existing Markdown file outside Desktop after folder approval',
    async () => {
      await toggle('Agent mode', true)
      await submit(
        `Read "${simplePath(note)}" and tell me the color from the actual file contents.`,
      )
      const access = await waitDialog('Allow folder access?')
      await expect(access).toContainText('for this session')
      await page.screenshot({ path: path.join(out, 'folder-access.png') })
      await access.getByRole('button', { name: 'Allow folder for session', exact: true }).click()
      const answer = await complete()
      expect(answer.steps.some((s) => s.tool === 'file_read' && s.status === 'done')).toBe(true)
      expect(answer.content.toLowerCase()).toContain('red')
      expect(await readFile(note, 'utf8')).toBe(original)
      metrics.readReply = answer.content
    },
  )
  await check(
    'Agent reads then edits the existing file with a reviewed diff and verified backup',
    async () => {
      await submit(
        `Edit "${simplePath(note)}". Replace the exact text "Color: red" with "Color: blue". Keep every other line unchanged.`,
      )
      const edit = await waitDialog('Review file edit')
      await expect(edit.locator('.file-change-panes')).toContainText('Color: red')
      await expect(edit.locator('.file-change-panes')).toContainText('Color: blue')
      expect(await readFile(note, 'utf8')).toBe(original)
      await page.screenshot({ path: path.join(out, 'file-edit-preview.png') })
      await edit.getByRole('button', { name: 'Save changes', exact: true }).click()
      const answer = await complete()
      expect(
        answer.annotations.some((note) => note.origin === 'app' && note.kind === 'receipt'),
      ).toBe(true)
      expect(await readFile(note, 'utf8')).toBe(original.replace('red', 'blue'))
      const receipt = JSON.parse(
        answer.steps.find((s) => s.tool === 'file_edit' && s.status === 'done').output,
      )
      expect(receipt.verified).toBe(true)
      expect(await readFile(receipt.backupPath, 'utf8')).toBe(original)
      metrics.editReceipt = receipt
      await page
        .locator('.assistant .markdown:not(.annotation-content)')
        .last()
        .scrollIntoViewIfNeeded()
      await page.screenshot({ path: path.join(out, 'file-edited.png') })
    },
  )
  await check('Cancelling a proposed edit leaves the file unchanged', async () => {
    await submit(`Edit "${simplePath(note)}". Replace "Color: blue" with "Color: purple".`)
    const edit = await waitDialog('Review file edit')
    await edit.getByRole('button', { name: 'Cancel', exact: true }).click()
    const answer = await complete()
    expect(answer.annotations.some((note) => note.origin === 'app' && note.kind === 'notice')).toBe(
      true,
    )
    expect(await readFile(note, 'utf8')).toBe(original.replace('red', 'blue'))
  })
  await check(
    'Settings exposes approved folders and revocation, and preserves user data',
    async () => {
      await agentSettings()
      await expect(page.getByText('File access', { exact: true })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Revoke access', exact: true })).toHaveCount(1)
      await page.getByRole('button', { name: 'Revoke access', exact: true }).click()
      await expect(page.getByRole('button', { name: 'Revoke access', exact: true })).toHaveCount(0)
      await expect(call('agent_file_read', { path: note })).rejects.toBeTruthy()
      expect((await call('rag_status')).documents.map((d) => d.id).sort()).toEqual(originalDocs)
      expect((await call('engine_status')).models.map((m) => m.name).sort()).toEqual(originalModels)
      expect(errors).toEqual([])
      expect((await call('protection_status')).affinity).toBe(17)
    },
  )
} catch (e) {
  await page.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {})
  await writeFile(path.join(out, 'failure.txt'), String(e))
  throw e
} finally {
  // Exact fixture paths only; no recursive traversal or user file deletion.
  await rmdir(escape).catch(() => {})
  await unlink(note).catch(() => {})
  await unlink(fresh).catch(() => {})
  await unlink(outside).catch(() => {})
  await rmdir(root).catch(() => {})
  await save()
  await call('quit_app').catch(() => {})
  await browser.close()
}
