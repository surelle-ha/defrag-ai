import catalog from '../../models.json'

export const modelLibrary = catalog.map((entry) => ({
  ...entry,
  name: entry.id,
  sizeLabel: `${((entry.size + (entry.projection?.size || 0)) / 1e6).toFixed(0)} MB`,
  downloadSize: entry.size + (entry.projection?.size || 0),
}))

export type LibraryModel = (typeof modelLibrary)[number]
export type DeviceProfile = {
  cpu: string
  cores: number
  totalRam: number
  availableRam: number
  freeDisk: number
  supported: boolean
  class: string
}
