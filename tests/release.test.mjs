import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validateRelease } from '../scripts/release-info.mjs'
const valid = {
  tag: 'v0.9.1',
  versions: { package: '0.9.1', tauri: '0.9.1', cargo: '0.9.1', lock: '0.9.1' },
  head: 'same-commit',
  tagCommit: 'same-commit',
}
test('stable release metadata matches all manifests and the tagged commit', () => {
  assert.deepEqual(validateRelease(valid), { tag: 'v0.9.1', version: '0.9.1', prerelease: false })
})
test('prereleases stay distinct from stable latest releases', () => {
  assert.equal(
    validateRelease({ ...valid, tag: 'v1.0.0-beta.1', versions: { package: '1.0.0-beta.1' } })
      .prerelease,
    true,
  )
})
test('a manifest mismatch stops publication', () => {
  assert.throws(
    () => validateRelease({ ...valid, versions: { ...valid.versions, tauri: '0.9.0' } }),
    /does not match/,
  )
})
test('a missing or different tag commit stops publication', () => {
  assert.throws(() => validateRelease({ ...valid, tagCommit: 'other-commit' }), /exact commit/)
  assert.throws(() => validateRelease({ ...valid, tagCommit: '' }), /exact commit/)
})
test('invalid tags and expression-like input never reach Git or workflow outputs', () => {
  for (const tag of ['main', 'v01.0.0', 'v1.0', 'v1.0.0\nextra=bad', 'v1.0.0;echo bad', '--help'])
    assert.throws(() => validateRelease({ ...valid, tag }), /existing vMAJOR/)
})
