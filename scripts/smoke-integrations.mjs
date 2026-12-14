// Only run against the isolated com.defragai.featuretest desktop instance.
import { chromium, expect } from '@playwright/test'
import { ZipWriter, Uint8ArrayWriter, TextReader, Uint8ArrayReader } from '@zip.js/zip.js'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
const out = path.resolve('work/integrations-smoke')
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
    { timeout: 90000 },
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
if ((await call('plugin:app|identifier')) !== 'com.defragai.featuretest') {
  await browser.close()
  throw Error('Refusing to modify a production profile.')
}
const results = [],
  errors = [],
  ids = [],
  servers = []
let httpFixture
page.on('pageerror', (error) => errors.push(error.message))
async function check(name, fn) {
  await fn()
  results.push(name)
  console.log('PASS ' + name)
  await writeFile(path.join(out, 'results.json'), JSON.stringify({ results, errors }, null, 2))
}
async function archive(entries) {
  const z = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false })
  for (const [name, value] of Object.entries(entries)) {
    await z.add(
      name,
      typeof value === 'string' ? new TextReader(value) : new Uint8ArrayReader(value),
    )
  }
  return Buffer.from(await z.close())
}
const rel = 'http://schemas.openxmlformats.org/package/2006/relationships',
  r = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const xml = (body) => '<?xml version="1.0" encoding="UTF-8"?>' + body
const contentTypes = xml(
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/></Types>',
)
function pdfFixture() {
  const parts = ['%PDF-1.4\n'],
    offsets = [0]
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 300] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    null,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  const stream = 'BT /F1 18 Tf 40 240 Td (PDF preview fixture) Tj ET'
  objects[3] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`
  objects.forEach((obj, i) => {
    offsets.push(Buffer.byteLength(parts.join('')))
    parts.push(`${i + 1} 0 obj\n${obj}\nendobj\n`)
  })
  const start = Buffer.byteLength(parts.join(''))
  parts.push(
    `xref\n0 6\n0000000000 65535 f \n` +
      offsets
        .slice(1)
        .map((n) => String(n).padStart(10, '0') + ' 00000 n \n')
        .join('') +
      `trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n${start}\n%%EOF`,
  )
  return Buffer.from(parts.join(''))
}
try {
  await page.evaluate(() => {
    localStorage.setItem(
      'defrag.preferences',
      JSON.stringify({
        version: 1,
        userName: 'Preview',
        assistantName: 'Defrag AI',
        useCase: 'general',
        responseStyle: 'concise',
      }),
    )
    localStorage.setItem('defrag.history', '[]')
    localStorage.setItem('defrag.remember', 'true')
    localStorage.setItem('defrag.autoTitles', 'false')
    localStorage.setItem('defrag.memoryEnabled', 'false')
    localStorage.setItem('defrag.autoUpdates', 'false')
    localStorage.setItem('defrag.model', 'qwen3:1.7b')
  })
  for (const server of (await call('mcp_status')).servers)
    await call('mcp_remove', { id: server.id })
  await page.reload()
  await expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeVisible()
  await check('Clean empty state with varied, selectable suggestions', async () => {
    await expect(page.getByText('A LITTLE SPACE TO THINK')).toHaveCount(0)
    await expect(page.locator('.welcome-symbol')).toHaveCount(0)
    const prompts = page.locator('.prompt-grid>button')
    await expect(prompts).toHaveCount(4)
    const before = await prompts.allTextContents()
    await page.getByRole('button', { name: 'New ideas', exact: true }).click()
    expect(await prompts.allTextContents()).not.toEqual(before)
    await prompts.first().click()
    await expect(
      page.getByRole('textbox', { name: 'Message Defrag AI', exact: true }),
    ).not.toBeEmpty()
    await page.getByRole('textbox', { name: 'Message Defrag AI', exact: true }).fill('')
    await page.screenshot({ path: path.join(out, 'empty-state.png') })
  })
  await check(
    'Native stdio MCP discovery, single-use review, session grant and revocation',
    async () => {
      const config = {
        id: randomUUID(),
        name: 'Stdio fixture',
        transport: 'stdio',
        command: process.execPath,
        args: [path.resolve('scripts/fixtures/mcp-server.mjs')],
        url: '',
      }
      servers.push(config.id)
      await call('mcp_save', { config })
      await call('mcp_connect', { id: config.id, token: null, env: {} })
      const status = await call('mcp_status')
      expect(status.tools.some((t) => t.name === 'echo_fixture')).toBe(true)
      let review = await call('mcp_prepare', {
        serverId: config.id,
        name: 'echo_fixture',
        arguments: { text: 'Native MCP result' },
      })
      expect(review.approved).toBe(false)
      await call('mcp_cancel', { id: review.id })
      await expect(call('mcp_call', { id: review.id, scope: 'once' })).rejects.toBeTruthy()
      review = await call('mcp_prepare', {
        serverId: config.id,
        name: 'echo_fixture',
        arguments: { text: 'Native MCP result' },
      })
      const result = await call('mcp_call', { id: review.id, scope: 'session' })
      expect(result.content[0].text).toContain('Native MCP result')
      await expect(call('mcp_call', { id: review.id, scope: 'once' })).rejects.toBeTruthy()
      review = await call('mcp_prepare', {
        serverId: config.id,
        name: 'echo_fixture',
        arguments: { text: 'Revoked' },
      })
      expect(review.approved).toBe(true)
      await call('mcp_revoke', { id: config.id })
      await expect(call('mcp_call', { id: review.id, scope: 'once' })).rejects.toBeTruthy()
      review = await call('mcp_prepare', {
        serverId: config.id,
        name: 'slow_fixture',
        arguments: {},
      })
      const pending = call('mcp_call', { id: review.id, scope: 'once' }).then(
        () => false,
        () => true,
      )
      await page.waitForTimeout(300)
      await call('mcp_cancel', { id: review.id })
      expect(await pending).toBe(true)
    },
  )
  await check('Native Streamable HTTP MCP discovery and tool invocation', async () => {
    httpFixture = spawn(
      process.execPath,
      [path.resolve('scripts/fixtures/mcp-server.mjs'), '--http'],
      {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, MCP_FIXTURE_PORT: '19925' },
      },
    )
    await expect
      .poll(async () => {
        try {
          return (await fetch('http://127.0.0.1:19925')).status === 405
        } catch {
          return false
        }
      })
      .toBe(true)
    const config = {
      id: randomUUID(),
      name: 'HTTP fixture',
      transport: 'http',
      command: '',
      args: [],
      url: 'http://127.0.0.1:19925/mcp',
    }
    servers.push(config.id)
    await call('mcp_save', { config })
    await call('mcp_connect', { id: config.id, token: null, env: {} })
    const review = await call('mcp_prepare', {
      serverId: config.id,
      name: 'echo_fixture',
      arguments: { text: 'HTTP MCP result' },
    })
    const result = await call('mcp_call', { id: review.id, scope: 'once' })
    expect(result.content[0].text).toContain('HTTP MCP result')
  })
  await check('Settings exposes connected MCP catalogs and session controls', async () => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await page.getByText('MCP connections', { exact: true }).first().click()
    await expect(page.getByText('Stdio fixture', { exact: true })).toBeVisible()
    await expect(page.getByText('HTTP fixture', { exact: true })).toBeVisible()
    await page.screenshot({ path: path.join(out, 'mcp-settings.png') })
    await page.getByRole('button', { name: 'Close settings', exact: true }).click()
  })
  const fixtures = [
    ['fixture.txt', Buffer.from('Plain text preview fixture')],
    ['fixture.md', Buffer.from('# Markdown preview fixture\n\nText stays local.')],
    ['fixture.pdf', pdfFixture()],
    [
      'fixture.docx',
      await archive({
        '[Content_Types].xml': contentTypes,
        '_rels/.rels': xml(
          `<Relationships xmlns="${rel}"><Relationship Id="rId1" Type="${r}/officeDocument" Target="word/document.xml"/></Relationships>`,
        ),
        'word/document.xml': xml(
          '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Word preview fixture</w:t></w:r></w:p><w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>',
        ),
      }),
    ],
    [
      'fixture.xlsx',
      await archive({
        '[Content_Types].xml': contentTypes,
        'xl/workbook.xml': xml(
          `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${r}"><sheets><sheet name="Budget" sheetId="1" r:id="rId1"/></sheets></workbook>`,
        ),
        'xl/_rels/workbook.xml.rels': xml(
          `<Relationships xmlns="${rel}"><Relationship Id="rId1" Target="worksheets/sheet1.xml" Type="${r}/worksheet"/></Relationships>`,
        ),
        'xl/worksheets/sheet1.xml': xml(
          '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Workbook preview fixture</t></is></c><c r="B1"><v>42</v></c></row></sheetData></worksheet>',
        ),
      }),
    ],
    [
      'fixture.pptx',
      await archive({
        '[Content_Types].xml': contentTypes,
        'ppt/presentation.xml': xml(
          `<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="${r}"><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst></p:presentation>`,
        ),
        'ppt/_rels/presentation.xml.rels': xml(
          `<Relationships xmlns="${rel}"><Relationship Id="rId1" Target="slides/slide1.xml" Type="${r}/slide"/></Relationships>`,
        ),
        'ppt/slides/slide1.xml': xml(
          '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Presentation preview fixture</a:t></a:r></a:p><a:p><a:r><a:t>Slide content is visible.</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>',
        ),
      }),
    ],
  ]
  await check('Library imports independent copies and previews six document formats', async () => {
    await page.getByRole('button', { name: 'Library', exact: true }).first().click()
    await page
      .getByLabel('Library documents', { exact: true })
      .setInputFiles(
        fixtures.map(([name, buffer]) => ({ name, mimeType: 'application/octet-stream', buffer })),
      )
    await expect(page.getByRole('button', { name: 'View fixture.pptx', exact: true })).toBeVisible({
      timeout: 180000,
    })
    await expect(page.locator('.library-progress')).toHaveCount(0, { timeout: 120000 })
    const state = await call('rag_status')
    ids.push(...state.documents.filter((d) => d.name.startsWith('fixture.')).map((d) => d.id))
    expect(ids.length).toBe(6)
    for (const [name] of fixtures) {
      await page.getByRole('button', { name: `View ${name}`, exact: true }).click()
      await expect(page.getByRole('dialog', { name, exact: true })).toBeVisible()
      await expect(page.locator('.document-viewer-body [role=status]')).toHaveCount(0, {
        timeout: 30000,
      })
      await expect(page.locator('.document-viewer .error-message')).toHaveCount(0)
      if (name.endsWith('.pdf'))
        expect(
          await page.locator('.document-viewer canvas').evaluate((c) => c.width),
        ).toBeGreaterThan(0)
      else if (name.endsWith('.docx'))
        await expect(
          page.frameLocator('iframe[title="Word document"]').locator('body'),
        ).toContainText('Word preview fixture', { timeout: 30000 })
      else if (name.endsWith('.xlsx'))
        await expect(page.locator('.sheet-scroll')).toContainText('Workbook preview fixture')
      else if (name.endsWith('.pptx'))
        await expect(page.locator('.slide-view')).toContainText('Slide content is visible.')
      else
        await expect(page.locator('.document-viewer-body')).toContainText(
          name.endsWith('.md') ? 'Markdown preview fixture' : 'Plain text preview fixture',
        )
      await page.screenshot({ path: path.join(out, `preview-${name}.png`) })
      await page.getByRole('button', { name: 'Close document viewer', exact: true }).click()
    }
    await page.getByRole('button', { name: 'Close Library', exact: true }).click()
    await expect(call('rag_document', { id: '../outside' })).rejects.toBeTruthy()
  })
  await check(
    'Local speech downloads verify and real Whisper transcribes the WAV fixture',
    async () => {
      await call('voice_setup')
      const status = await call('voice_status')
      expect(status.ready).toBe(true)
      const wav = await readFile('work/voice-jfk.wav')
      const text = await call('voice_transcribe', { data: wav.toString('base64'), language: 'en' })
      expect(text.toLowerCase()).toContain('ask not')
      await writeFile(path.join(out, 'transcript.txt'), text)
      await expect(
        call('voice_transcribe', {
          data: Buffer.from('not audio').toString('base64'),
          language: 'en',
        }),
      ).rejects.toBeTruthy()
      await page.reload()
      await expect(
        page.getByRole('button', { name: 'Record voice message', exact: true }),
      ).toBeVisible()
    },
  )
  await check(
    'Release check resolves the public repository and blocks test-app installation',
    async () => {
      const update = await call('updates_check')
      expect(update.releaseUrl).toMatch(
        /^https:\/\/github.com\/surelle-ha\/defrag-ai\/releases\/tag\/v/,
      )
      expect(typeof update.available).toBe('boolean')
      await expect(call('updates_install')).rejects.toBeTruthy()
    },
  )
  expect(errors).toEqual([])
} finally {
  for (const id of ids) await call('rag_delete', { id }).catch(() => {})
  for (const id of servers) await call('mcp_remove', { id }).catch(() => {})
  httpFixture?.kill()
  await writeFile(path.join(out, 'results.json'), JSON.stringify({ results, errors }, null, 2))
  await browser.close()
}
