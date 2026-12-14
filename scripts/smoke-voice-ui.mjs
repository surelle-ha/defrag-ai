// Synthetic microphone audio only. Never captures a hardware microphone.
import { chromium, expect } from '@playwright/test'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
const out = path.resolve('work/voice-ui-smoke')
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
const browser = await chromium.connectOverCDP('http://127.0.0.1:9228'),
  page = browser
    .contexts()[0]
    .pages()
    .find((p) => p.url().includes('1420'))
if (
  (await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('plugin:app|identifier'))) !==
  'com.defragai.featuretest'
) {
  await browser.close()
  throw Error('Use the isolated feature test app.')
}
const results = [],
  errors = [],
  wav = (await readFile('work/voice-jfk.wav')).toString('base64')
page.on('pageerror', (e) => errors.push(e.message))
async function microphone() {
  await page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext(),
        buffer = await ctx.decodeAudioData(bytes.buffer.slice(0)),
        source = ctx.createBufferSource(),
        dest = ctx.createMediaStreamDestination()
      source.buffer = buffer
      source.connect(dest)
      await ctx.resume()
      source.start()
      for (const track of dest.stream.getTracks())
        track.addEventListener(
          'ended',
          () => {
            source.stop()
            void ctx.close()
          },
          { once: true },
        )
      return dest.stream
    }
  }, wav)
}
async function load(autoSend) {
  await page.evaluate((value) => {
    localStorage.setItem('defrag.voice', JSON.stringify({ autoSend: value, language: 'en' }))
    localStorage.setItem('defrag.history', '[]')
    localStorage.setItem('defrag.autoUpdates', 'false')
  }, autoSend)
  await page.reload()
  await expect(
    page.getByRole('button', { name: 'Record voice message', exact: true }),
  ).toBeVisible()
  await microphone()
}
const pill = () => page.getByRole('button', { name: 'Record voice message', exact: true })
try {
  await load(false)
  await pill().click()
  await expect(pill()).toHaveAttribute('aria-pressed', 'true')
  await page.waitForTimeout(12000)
  await page.screenshot({ path: path.join(out, 'recording.png') })
  await pill().click()
  await expect(page.getByRole('textbox', { name: 'Message Defrag AI', exact: true })).toHaveValue(
    /ask not/i,
    { timeout: 60000 },
  )
  await expect(page.locator('.message.user')).toHaveCount(0)
  results.push(
    'Real VoicePill recording and local transcription populate the draft when review is enabled',
  )
  await page.getByRole('textbox', { name: 'Message Defrag AI', exact: true }).fill('')
  await pill().click()
  await page.waitForTimeout(1500)
  await page.keyboard.press('Escape')
  await expect(pill()).toHaveAttribute('aria-pressed', 'false')
  await page.waitForTimeout(1200)
  await expect(page.getByRole('textbox', { name: 'Message Defrag AI', exact: true })).toHaveValue(
    '',
  )
  results.push('Escape discards audio and does not send or transcribe')
  await load(true)
  await pill().click()
  await page.waitForTimeout(12000)
  await pill().click()
  await expect(page.locator('.message.user')).toContainText(/ask not/i, { timeout: 60000 })
  results.push('Auto-send submits the actual transcript to the conversation')
  const stop = page.getByRole('button', { name: 'Stop response', exact: true })
  if (await stop.count()) await stop.click()
  await page.screenshot({ path: path.join(out, 'auto-sent.png') })
  expect(errors).toEqual([])
  console.log(results.join('\n'))
} finally {
  const stop = page.getByRole('button', { name: 'Stop response', exact: true })
  if (await stop.count()) await stop.click().catch(() => {})
  await writeFile(path.join(out, 'results.json'), JSON.stringify({ results, errors }, null, 2))
  await browser.close()
}
