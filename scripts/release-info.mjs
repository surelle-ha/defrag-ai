import { readFileSync, appendFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

export function validateRelease({ tag, versions, head, tagCommit }) {
  if (
    !/^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.test(
      tag || '',
    )
  )
    throw new Error('Use an existing vMAJOR.MINOR.PATCH tag, optionally with a prerelease suffix.')
  const version = tag.slice(1)
  for (const [file, value] of Object.entries(versions))
    if (value !== version)
      throw new Error(`${file} version ${String(value)} does not match ${tag}.`)
  if (!head || !tagCommit || head !== tagCommit)
    throw new Error('The checkout must be the exact commit referenced by the release tag.')
  return { tag, version, prerelease: version.includes('-') }
}

export function releaseInfo(tag) {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
  // The ref is an argument, never shell source. Verify its format before Git sees it.
  validateRelease({ tag, versions: {}, head: 'validation', tagCommit: 'validation' })
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
  return validateRelease({
    tag,
    versions: {
      'package.json': JSON.parse(read('package.json')).version,
      'src-tauri/tauri.conf.json': JSON.parse(read('src-tauri/tauri.conf.json')).version,
      'src-tauri/Cargo.toml': read('src-tauri/Cargo.toml').match(/^version\s*=\s*"([^"]+)"/m)?.[1],
      'src-tauri/Cargo.lock': read('src-tauri/Cargo.lock').match(
        /\[\[package\]\]\r?\nname = "defrag-ai"\r?\nversion = "([^"]+)"/,
      )?.[1],
    },
    head: git('rev-parse', 'HEAD'),
    tagCommit: git('rev-parse', '--verify', `refs/tags/${tag}^{commit}`),
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const info = releaseInfo(process.env.RELEASE_TAG)
    if (process.env.GITHUB_OUTPUT)
      appendFileSync(
        process.env.GITHUB_OUTPUT,
        Object.entries(info)
          .map(([key, value]) => `${key}=${value}\n`)
          .join(''),
      )
    console.log(JSON.stringify(info))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
