export type LibraryDocument = {
  id: string
  name: string
  size: number
  added: number
  status: string
  error: string
  chunks: number
}
export type RagStatus = {
  ready: boolean
  documents: LibraryDocument[]
  chunks: number
  dimensions: number
  model: string
  size: number
  storage: string
  activity: string
  busy: boolean
  running: boolean
}
export async function readLibraryDocument(file: File) {
  if (file.size > 20 * 1024 * 1024) throw new Error('Library documents must be 20 MB or smaller.')
  const ext = file.name.split('.').at(-1)?.toLowerCase()
  const buffer = await file.arrayBuffer()
  let pages: { page: number; text: string }[] = []
  if (ext === 'pdf') {
    const pdfjs = await import('pdfjs-dist')
    const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default
    const loading = pdfjs.getDocument({
      data: new Uint8Array(buffer.slice(0)),
      useSystemFonts: true,
    })
    try {
      const pdf = await loading.promise
      if (pdf.numPages > 2000) throw new Error('Use a PDF with 2,000 pages or fewer.')
      let length = 0
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i)
        const content = await page.getTextContent()
        const text = content.items.map((item) => ('str' in item ? item.str : '')).join(' ')
        length += new TextEncoder().encode(text).length
        if (length > 2_000_000)
          throw new Error('Split this document into smaller files (2 million text bytes per file).')
        pages.push({ page: i, text })
      }
    } finally {
      await loading.destroy()
    }
  } else if (ext === 'xlsx' || ext === 'pptx') {
    const { readWorkbook, readPresentation } = await import('./office')
    pages =
      ext === 'xlsx'
        ? (await readWorkbook(buffer)).map((s, i) => ({
            page: i + 1,
            text: s.name + '\n' + s.rows.map((r) => r.join('\t')).join('\n'),
          }))
        : (await readPresentation(buffer)).map((s, i) => ({
            page: i + 1,
            text: s.title + '\n' + s.text.join('\n'),
          }))
  } else if (ext === 'docx') {
    const { extractRawText } = await import('mammoth/mammoth.browser')
    pages = [{ page: 0, text: (await extractRawText({ arrayBuffer: buffer })).value }]
  } else if (['txt', 'md', 'csv', 'json'].includes(ext || ''))
    pages = [{ page: 0, text: await file.text() }]
  else throw new Error('Choose PDF, DOCX, XLSX, PPTX, TXT, Markdown, CSV, or JSON.')
  if (!pages.some((p) => p.text.trim()) || pages.some((p) => p.text.includes('\0')))
    throw new Error('No readable text found. Scanned PDFs need OCR before import.')
  if (pages.reduce((n, p) => n + new TextEncoder().encode(p.text).length, 0) > 2_000_000)
    throw new Error('Split this document into smaller files (2 million text bytes per file).')
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 32768)
    binary += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return { name: file.name, data: btoa(binary), pages }
}
