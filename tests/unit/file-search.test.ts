import { it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, symlinkSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileSearchCode } from '../../app/utils/fileSearch'
it('validates generic search criteria and local scopes', () => {
  expect(() => fileSearchCode([])).toThrow()
  expect(() => fileSearchCode(['*'], '../private')).toThrow()
  expect(() => fileSearchCode(['*'], '\\\\server\\share')).toThrow()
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
      const cache = path.join(scope, 'generated-cache', 'dependency')
      const outside = path.join(root, 'outside')
      for (const folder of [real, cache, outside]) {
        mkdirSync(folder, { recursive: true })
        writeFileSync(path.join(folder, 'custom.workspace'), '[package]\nname="fixture"\n')
      }
      symlinkSync(outside, path.join(scope, 'junction'), 'junction')
      const data = JSON.parse(
        execFileSync(
          'python',
          ['-I', '-S', '-B', '-c', fileSearchCode(['*.workspace'], scope, ['generated-*'])],
          {
            encoding: 'utf8',
            timeout: 10000,
          },
        ),
      )
      expect(data.matches.map((m: { path: string }) => m.path)).toEqual([
        path.join(real, 'custom.workspace'),
      ])
      expect(data.skippedEntries).toBeGreaterThanOrEqual(2)
      expect(data.partial).toBe(true)
      expect(readFileSync(path.join(real, 'custom.workspace'), 'utf8')).toBe(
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
