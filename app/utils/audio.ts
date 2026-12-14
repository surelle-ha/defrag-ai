export function pcmWav(chunks: Float32Array[], sourceRate: number) {
  if (!Number.isFinite(sourceRate) || sourceRate < 8000 || sourceRate > 192000)
    throw Error('Unsupported microphone sample rate.')
  const length = chunks.reduce((n, c) => n + c.length, 0)
  if (length > sourceRate * 60) throw Error('Record up to 60 seconds at a time.')
  const input = new Float32Array(length)
  let offset = 0,
    energy = 0
  for (const chunk of chunks) {
    input.set(chunk, offset)
    offset += chunk.length
    for (const n of chunk) energy += n * n
  }
  if (length < sourceRate * 0.4 || Math.sqrt(energy / Math.max(1, length)) < 0.003) return null
  const samples = Math.floor((length * 16000) / sourceRate),
    buffer = new ArrayBuffer(44 + samples * 2),
    view = new DataView(buffer)
  const text = (at: number, value: string) =>
    [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'RIFF')
  view.setUint32(4, 36 + samples * 2, true)
  text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, 16000, true)
  view.setUint32(28, 32000, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, samples * 2, true)
  for (let i = 0; i < samples; i++) {
    const pos = (i * sourceRate) / 16000,
      a = Math.floor(pos),
      t = pos - a
    const n = Math.max(
      -1,
      Math.min(1, input[a]! * (1 - t) + input[Math.min(a + 1, length - 1)]! * t),
    )
    view.setInt16(44 + i * 2, Math.round(n * (n < 0 ? 32768 : 32767)), true)
  }
  return new Uint8Array(buffer)
}
export function bytesBase64(bytes: Uint8Array) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 32768)
    binary += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return btoa(binary)
}
