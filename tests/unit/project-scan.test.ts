import { it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, symlinkSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { projectScanCode } from '../../app/utils/projectScan'
it('rejects unsupported markers and scopes instead of expanding access silently', () => {
  expect(() => projectScanCode('unknown')).toThrow()
  expect(() => projectScanCode('rust', '../private')).toThrow()
  expect(() => projectScanCode('rust', '\\\\server\\share')).toThrow()
})
it.skipIf(process.platform !== 'win32')(
  'executes the read-only Python skill and skips caches and junctions',
  () => {
    const temporary = path.resolve(os.tmpdir())
    const root = path.resolve(mkdtempSync(path.join(temporary, 'defrag-project-scan-')))
    if (
      !root.startsWith(temporary + path.sep) ||
      !path.basename(root).startsWith('defrag-project-scan-')
    )
      throw Error('Unexpected fixture location')
    try {
      const scope = path.join(root, 'scope')
      const real = path.join(scope, 'real-日本語')
      const cache = path.join(scope, 'node_modules', 'dependency')
      const outside = path.join(root, 'outside')
      for (const folder of [real, cache, outside]) {
        mkdirSync(folder, { recursive: true })
        writeFileSync(path.join(folder, 'Cargo.toml'), '[package]\nname="fixture"\n')
      }
      symlinkSync(outside, path.join(scope, 'junction'), 'junction')
      const data = JSON.parse(
        execFileSync('python', ['-I', '-S', '-B', '-c', projectScanCode('rust', scope)], {
          encoding: 'utf8',
          timeout: 10000,
        }),
      )
      expect(data.matches.map((m: { marker: string }) => m.marker)).toEqual([
        path.join(real, 'Cargo.toml'),
      ])
      expect(data.skippedFolders).toBeGreaterThanOrEqual(2)
      expect(data.partial).toBe(true)
      expect(readFileSync(path.join(real, 'Cargo.toml'), 'utf8')).toBe(
        '[package]\nname="fixture"\n',
      )
    } finally {
      if (
        !root.startsWith(temporary + path.sep) ||
        !path.basename(root).startsWith('defrag-project-scan-')
      )
        throw Error('Refusing fixture cleanup')
      rmSync(root, { recursive: true, force: true })
    }
  },
)
