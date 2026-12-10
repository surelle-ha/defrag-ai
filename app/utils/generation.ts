export function chooseLoader(
  text: string,
  hasAttachments: boolean,
  id: string,
): 'lattice' | 'thought' {
  if (!hasAttachments && Array.from(text.trim()).length <= 160) return 'lattice'
  let hash = 0
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) | 0
  return hash & 1 ? 'lattice' : 'thought'
}
