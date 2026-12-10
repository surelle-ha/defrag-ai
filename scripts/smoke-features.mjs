// Run against a dedicated test profile, never a user's normal session.
import { chromium, expect } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const out = path.resolve(process.env.DEFRAG_TEST_OUTPUT || 'work/features-smoke')
await mkdir(out, { recursive: true })
const browser = await chromium.connectOverCDP(process.env.DEFRAG_CDP_URL || 'http://127.0.0.1:9227')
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
if (!page) throw new Error('Test WebView not found')
const results = [],
  errors = []
page.on('pageerror', (e) => errors.push(e.message))
async function check(name, fn) {
  await fn()
  results.push(name)
  console.log(`PASS ${name}`)
  await writeFile(
    path.join(out, 'results.json'),
    JSON.stringify({ passed: results, errors }, null, 2),
  )
}
const open = async (category = 'Models & device') => {
  await page.getByRole('button', { name: /^Settings/ }).click()
  if (category !== 'Models & device')
    await page.getByRole('button', { name: category, exact: true }).click()
  await expect(page.locator('.settings-modal')).toHaveCSS('opacity', '1')
}
const close = () => page.getByRole('button', { name: 'Close settings' }).click()
async function select(model) {
  await open()
  await page.getByLabel('Active model', { exact: true }).selectOption(model)
  await close()
}
async function send(text) {
  await page.getByRole('textbox', { name: 'Message Defrag AI' }).fill(text)
  await page.getByRole('button', { name: 'Send message', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Stop response' })).toHaveCount(0, {
    timeout: 180000,
  })
  await expect(page.locator('.error-message')).toHaveCount(0)
  await expect(page.locator('.assistant .markdown').last()).not.toBeEmpty()
  return page.locator('.assistant .markdown').last().innerText()
}
const newChat = () => page.getByRole('button', { name: /^New conversation/ }).click()

// Minimal valid ZIP for a DOCX fixture, with stored entries and real CRC-32.
function zip(files) {
  const chunks = [],
    directory = []
  let offset = 0
  for (const [filename, content] of Object.entries(files)) {
    const name = Buffer.from(filename),
      data = Buffer.from(content)
    let crc = 0xffffffff
    for (const byte of data) {
      crc ^= byte
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1))
    }
    crc = (crc ^ 0xffffffff) >>> 0
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50)
    header.writeUInt16LE(20, 4)
    header.writeUInt32LE(crc, 14)
    header.writeUInt32LE(data.length, 18)
    header.writeUInt32LE(data.length, 22)
    header.writeUInt16LE(name.length, 26)
    chunks.push(header, name, data)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50)
    entry.writeUInt16LE(20, 4)
    entry.writeUInt16LE(20, 6)
    entry.writeUInt32LE(crc, 16)
    entry.writeUInt32LE(data.length, 20)
    entry.writeUInt32LE(data.length, 24)
    entry.writeUInt16LE(name.length, 28)
    entry.writeUInt32LE(offset, 42)
    directory.push(entry, name)
    offset += header.length + name.length + data.length
  }
  const dir = Buffer.concat(directory),
    end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(Object.keys(files).length, 8)
  end.writeUInt16LE(Object.keys(files).length, 10)
  end.writeUInt32LE(dir.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...chunks, dir, end])
}
function pdf(text) {
  const stream = `BT /F1 16 Tf 40 700 Td (${text}) Tj ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ]
  let textPdf = '%PDF-1.4\n',
    offsets = [0]
  objects.forEach((object, i) => {
    offsets.push(Buffer.byteLength(textPdf))
    textPdf += `${i + 1} 0 obj\n${object}\nendobj\n`
  })
  const xref = Buffer.byteLength(textPdf)
  textPdf += `xref\n0 6\n0000000000 65535 f \n${offsets
    .slice(1)
    .map((o) => `${String(o).padStart(10, '0')} 00000 n \n`)
    .join('')}trailer << /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return Buffer.from(textPdf)
}

try {
  await check('Native host classification and compact chrome', async () => {
    const status = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('engine_status'))
    expect(status.device.supported).toBe(true)
    expect(status.device.totalRam).toBeGreaterThan(0)
    expect(status.device.cpu.length).toBeGreaterThan(0)
    expect(status.compatible).toContain('smolvlm:256m')
    expect(await page.locator('.titlebar').evaluate((e) => e.getBoundingClientRect().height)).toBe(
      44,
    )
    await open()
    expect(await page.getByRole('dialog').innerText()).not.toMatch(
      /Hugging Face|llama\.cpp|CPU runtime/i,
    )
    await expect(page.getByRole('button', { name: 'Memories', exact: true })).toBeVisible()
    const controls = page.getByRole('button', { name: 'Maximize or restore' })
    expect(
      await controls.evaluate((e) => {
        const r = e.getBoundingClientRect()
        return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
      }),
    ).toBe(true)
    await page.screenshot({ path: path.join(out, 'settings-models.png') })
    await page.getByRole('button', { name: 'Images', exact: true }).click()
    await expect(page.locator('.model-row')).toHaveCount(1)
    await expect(page.locator('.model-row')).toContainText('SmolVLM')
    await page.getByRole('button', { name: 'All compatible', exact: true }).click()
    await close()
  })
  await select('qwen3:1.7b')
  await check('Document controls and local TXT, PDF, DOCX extraction', async () => {
    await newChat()
    await page.getByLabel('Document file', { exact: true }).setInputFiles({
      name: 'invalid.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('invalid pdf'),
    })
    await expect(page.locator('.error-message')).toBeVisible()
    await page.getByRole('button', { name: 'Dismiss error', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Attach image', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Attach document', exact: true })).toBeVisible()
    const files = [
      {
        name: 'note.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('The text file code word is SILVER.'),
      },
      {
        name: 'note.pdf',
        mimeType: 'application/pdf',
        buffer: pdf('The PDF code word is ORCHID.'),
      },
      {
        name: 'note.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        buffer: zip({
          '[Content_Types].xml':
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
          '_rels/.rels':
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
          'word/document.xml':
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>The DOCX code word is MAPLE.</w:t></w:r></w:p></w:body></w:document>',
        }),
      },
    ]
    for (const file of files) {
      await page.getByLabel('Document file', { exact: true }).setInputFiles(file)
      await expect(page.locator('.attachment-chip').filter({ hasText: file.name })).toBeVisible({
        timeout: 20000,
      })
    }
    const answer = await send('List the three code words from the attached files.')
    for (const word of ['SILVER', 'ORCHID', 'MAPLE']) expect(answer.toUpperCase()).toContain(word)
    await writeFile(path.join(out, 'document-response.txt'), answer)
    await page.screenshot({ path: path.join(out, 'documents.png') })
  })
  await check('Persistent memory, recall, editing, pinning, and clearing', async () => {
    await open('Memories')
    if (await page.locator('.memory-item').count())
      await page.getByRole('button', { name: 'Clear all memories', exact: true }).click()
    await close()
    await newChat()
    await send('Remember that my name is River.')
    await page.reload()
    await open('Memories')
    const entry = page.locator('.memory-item').first()
    await expect(entry.locator('textarea')).toHaveValue('my name is River.')
    await entry.locator('textarea').fill('My name is Sky.')
    await entry.getByRole('button', { name: 'Save', exact: true }).click()
    await entry.getByRole('button', { name: /^Pin memory/ }).click()
    await expect(entry.getByRole('button', { name: /^Pin memory/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await close()
    await newChat()
    const reply = await send('What is my name? Reply briefly.')
    expect(reply).toContain('Sky')
    await writeFile(path.join(out, 'memory-response.txt'), reply)
    await open('Memories')
    await page.screenshot({ path: path.join(out, 'memories.png') })
    await page.getByRole('button', { name: 'Clear all memories', exact: true }).click()
    await expect(page.locator('.memory-item')).toHaveCount(0)
    await close()
    await newChat()
    await send('Say hello briefly.')
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('defrag.memories')))).toEqual(
      [],
    )
  })
  await check('Vision-only image upload and real multimodal inference', async () => {
    await select('smolvlm:256m')
    await newChat()
    await expect(page.getByRole('button', { name: 'Attach image', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Attach document', exact: true })).toHaveCount(0)
    const image = await page.evaluate(() => {
      const c = document.createElement('canvas')
      c.width = 256
      c.height = 256
      const ctx = c.getContext('2d')
      ctx.fillStyle = '#0000ff'
      ctx.fillRect(0, 0, 256, 256)
      return c.toDataURL('image/png').split(',')[1]
    })
    await page.getByLabel('Image file', { exact: true }).setInputFiles({
      name: 'blue.png',
      mimeType: 'image/png',
      buffer: Buffer.from(image, 'base64'),
    })
    await expect(page.locator('.attachment-chip')).toContainText('blue.png')
    const answer = await send('What is the main color of this image?')
    expect(answer.toLowerCase()).toContain('blue')
    await writeFile(path.join(out, 'vision-response.txt'), answer)
    await page.screenshot({ path: path.join(out, 'vision.png') })
    await select('qwen3:1.7b')
    await expect(page.getByRole('button', { name: 'Attach image', exact: true })).toHaveCount(0)
  })
  await check('No renderer errors', async () => expect(errors).toEqual([]))
} finally {
  await browser.close()
}
