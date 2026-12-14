export type Attachment = {
  id: string
  name: string
  kind: 'document' | 'image'
  text?: string
  dataUrl?: string
}
export const DOCUMENT_ACCEPT = '.txt,.md,.csv,.json,.pdf,.docx,.xlsx,.pptx'
export const IMAGE_ACCEPT = '.png,.jpg,.jpeg,.webp'
export const MAX_DOCUMENT_CHARS = 12000

export async function readAttachment(file: File, kind: Attachment['kind']): Promise<Attachment> {
  if (file.size > 10 * 1024 * 1024) throw new Error('Choose a file smaller than 10 MB.')
  const result: Attachment = { id: crypto.randomUUID(), name: file.name, kind }
  const ext = file.name.split('.').at(-1)?.toLowerCase()
  if (kind === 'image') {
    if (!['png', 'jpg', 'jpeg', 'webp'].includes(ext || ''))
      throw new Error('Choose a PNG, JPEG, or WebP image.')
    const bitmap = await createImageBitmap(file)
    try {
      if (bitmap.width * bitmap.height > 40_000_000)
        throw new Error('Choose an image smaller than 40 megapixels.')
      const scale = Math.min(1, 768 / Math.max(bitmap.width, bitmap.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      const context = canvas.getContext('2d')!
      context.fillStyle = '#fff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      result.dataUrl = canvas.toDataURL('image/jpeg', 0.85)
      if (result.dataUrl.length > 2_000_000)
        throw new Error('This image is too large after resizing. Choose a smaller image.')
    } finally {
      bitmap.close()
    }
    return result
  }
  if (ext === 'xlsx' || ext === 'pptx') {
    const { readWorkbook, readPresentation } = await import('./office')
    const buffer = await file.arrayBuffer()
    result.text =
      ext === 'xlsx'
        ? (await readWorkbook(buffer))
            .map((s) => `${s.name}\n${s.rows.map((r) => r.join('\t')).join('\n')}`)
            .join('\n\n')
        : (await readPresentation(buffer))
            .map((s, i) => `Slide ${i + 1}: ${s.title}\n${s.text.join('\n')}`)
            .join('\n\n')
  } else if (ext === 'docx') {
    const { extractRawText } = await import('mammoth/mammoth.browser')
    result.text = (await extractRawText({ arrayBuffer: await file.arrayBuffer() })).value
  } else if (ext === 'pdf') {
    const pdfjs = await import('pdfjs-dist')
    const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default
    const loading = pdfjs.getDocument({
      data: new Uint8Array(await file.arrayBuffer()),
      useSystemFonts: true,
    })
    try {
      const pdf = await loading.promise
      if (pdf.numPages > 40) throw new Error('Choose a PDF with 40 pages or fewer.')
      let text = ''
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i)
        const content = await page.getTextContent()
        text += content.items.map((item) => ('str' in item ? item.str : '')).join(' ') + '\n'
        if (text.length > MAX_DOCUMENT_CHARS)
          throw new Error(
            'This PDF is too long. Upload a shorter excerpt (up to 12,000 characters).',
          )
      }
      result.text = text
    } finally {
      await loading.destroy()
    }
  } else if (['txt', 'md', 'csv', 'json'].includes(ext || '')) {
    result.text = await file.text()
    if (result.text.includes('\0')) throw new Error('This file does not contain plain text.')
  } else throw new Error('Choose TXT, Markdown, CSV, JSON, PDF, or DOCX.')
  result.text = result.text?.trim()
  if (!result.text) throw new Error('No readable text found. Scanned PDFs need OCR before upload.')
  if (result.text.length > MAX_DOCUMENT_CHARS)
    throw new Error('This document is too long. Upload an excerpt of up to 12,000 characters.')
  return result
}
