import { BlobReader, ZipReader, TextWriter, BlobWriter, type Entry } from '@zip.js/zip.js'
export async function officeArchive(buffer: ArrayBuffer) {
  const zip = new ZipReader(new BlobReader(new Blob([buffer])), { useWebWorkers: false })
  const entries = await zip.getEntries()
  if (
    entries.length > 10000 ||
    entries.reduce((n, e) => n + e.uncompressedSize, 0) > 64 * 1024 * 1024
  ) {
    await zip.close()
    throw Error('This Office document expands beyond the 64 MB viewer limit.')
  }
  const files = new Map(entries.map((e) => [e.filename, e]))
  async function text(name: string) {
    const entry = files.get(name)
    if (!entry || !('getData' in entry)) return ''
    if (entry.uncompressedSize > 10 * 1024 * 1024) throw Error('An Office XML part exceeds 10 MB.')
    return entry.getData(new TextWriter())
  }
  async function xml(name: string) {
    const value = await text(name)
    if (/<!DOCTYPE|<!ENTITY/i.test(value))
      throw Error('Document XML declarations are not supported.')
    const parsed = new DOMParser().parseFromString(value, 'application/xml')
    if (parsed.querySelector('parsererror')) throw Error('Invalid Office XML.')
    return parsed
  }
  async function image(name: string) {
    const entry = files.get(name)
    if (!entry || !('getData' in entry) || entry.uncompressedSize > 8 * 1024 * 1024) return ''
    const ext = name.split('.').at(-1)?.toLowerCase()
    const type = (
      {
        png: 'image/png',
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        gif: 'image/gif',
        webp: 'image/webp',
      } as Record<string, string>
    )[ext || '']
    if (!type) return ''
    const blob = await entry.getData(new BlobWriter(type))
    return new Promise<string>((resolve, reject) => {
      const r = new FileReader()
      r.onload = () => resolve(String(r.result))
      r.onerror = reject
      r.readAsDataURL(blob)
    })
  }
  return { files, text, xml, image, close: () => zip.close() }
}
const nodes = (doc: Document | Element, name: string) =>
  Array.from(doc.getElementsByTagNameNS('*', name))
function resolvePart(base: string, target: string) {
  if (target.includes('://') || target.startsWith('/')) return ''
  const parts = base.split('/').slice(0, -1)
  for (const p of target.split('/')) {
    if (p === '..') parts.pop()
    else if (p !== '.' && p) parts.push(p)
  }
  return parts.join('/')
}
export type SheetView = { name: string; rows: string[][]; truncated: boolean }
export async function readWorkbook(buffer: ArrayBuffer) {
  const z = await officeArchive(buffer)
  try {
    const workbook = await z.xml('xl/workbook.xml'),
      rels = await z.xml('xl/_rels/workbook.xml.rels'),
      strings = z.files.has('xl/sharedStrings.xml')
        ? nodes(await z.xml('xl/sharedStrings.xml'), 'si').map((si) =>
            nodes(si, 't')
              .map((t) => t.textContent || '')
              .join(''),
          )
        : []
    const refs = new Map(
      nodes(rels, 'Relationship')
        .filter((r) => r.getAttribute('TargetMode') !== 'External')
        .map((r) => [
          r.getAttribute('Id'),
          resolvePart('xl/workbook.xml', r.getAttribute('Target') || ''),
        ]),
    )
    const result: SheetView[] = []
    for (const sheet of nodes(workbook, 'sheet').slice(0, 50)) {
      const rel =
          sheet.getAttributeNS(
            'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
            'id',
          ) || sheet.getAttribute('r:id'),
        file = refs.get(rel)
      if (!file) continue
      const doc = await z.xml(file),
        data = nodes(doc, 'row'),
        rows: string[][] = []
      let truncated = data.length > 1000
      for (const row of data.slice(0, 1000)) {
        const cells: string[] = []
        for (const c of nodes(row, 'c')) {
          const letters = (c.getAttribute('r') || 'A').match(/^[A-Z]+/)?.[0] || 'A'
          const col = [...letters].reduce((v, l) => v * 26 + l.charCodeAt(0) - 64, 0) - 1
          if (col >= 100) {
            truncated = true
            continue
          }
          const value = nodes(c, 'v')[0]?.textContent || ''
          cells[col] =
            c.getAttribute('t') === 's'
              ? strings[Number(value)] || ''
              : c.getAttribute('t') === 'inlineStr'
                ? nodes(c, 't')
                    .map((t) => t.textContent || '')
                    .join('')
                : c.getAttribute('t') === 'b'
                  ? value === '1'
                    ? 'TRUE'
                    : 'FALSE'
                  : value
        }
        rows.push(cells)
      }
      result.push({
        name: sheet.getAttribute('name') || `Sheet ${result.length + 1}`,
        rows,
        truncated,
      })
    }
    return result
  } finally {
    await z.close()
  }
}
export type SlideView = { title: string; text: string[]; images: string[] }
export async function readPresentation(buffer: ArrayBuffer) {
  const z = await officeArchive(buffer)
  try {
    const pres = await z.xml('ppt/presentation.xml'),
      rels = await z.xml('ppt/_rels/presentation.xml.rels'),
      refs = new Map(
        nodes(rels, 'Relationship')
          .filter((r) => r.getAttribute('TargetMode') !== 'External')
          .map((r) => [
            r.getAttribute('Id'),
            resolvePart('ppt/presentation.xml', r.getAttribute('Target') || ''),
          ]),
      )
    const slides: SlideView[] = []
    for (const item of nodes(pres, 'sldId').slice(0, 200)) {
      const id = item.getAttribute('r:id'),
        file = refs.get(id)
      if (!file) continue
      const doc = await z.xml(file)
      const paragraphs = nodes(doc, 'p')
        .map((p) =>
          nodes(p, 't')
            .map((t) => t.textContent || '')
            .join(''),
        )
        .filter(Boolean)
      const relPath = file.replace(/([^/]+)$/, '_rels/$1.rels')
      const images: string[] = []
      if (z.files.has(relPath)) {
        const relationships = await z.xml(relPath)
        const imageRefs = new Map(
          nodes(relationships, 'Relationship')
            .filter((r) => r.getAttribute('TargetMode') !== 'External')
            .map((r) => [r.getAttribute('Id'), resolvePart(file, r.getAttribute('Target') || '')]),
        )
        for (const blip of nodes(doc, 'blip').slice(0, 12)) {
          const part = imageRefs.get(blip.getAttribute('r:embed'))
          if (part) {
            const image = await z.image(part)
            if (image) images.push(image)
          }
        }
      }
      slides.push({
        title: paragraphs[0] || `Slide ${slides.length + 1}`,
        text: paragraphs.slice(1),
        images,
      })
    }
    return slides
  } finally {
    await z.close()
  }
}
