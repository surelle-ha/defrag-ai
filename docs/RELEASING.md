# Publishing a Windows release

The [release workflow](../.github/workflows/release.yml) publishes a Windows x64 NSIS installer and a SHA-256 checksum file after the reusable [build and test workflow](../.github/workflows/ci.yml) succeeds. Frontend validation runs on Ubuntu; native tests and the installer build run on Windows.

## Prepare the version

Use the same version in these files:

- `package.json`
- `src-tauri/tauri.conf.json`
- `src-tauri/Cargo.toml`
- The `defrag-ai` package entry in `src-tauri/Cargo.lock`

Add optional release notes at `docs/releases/vVERSION.md`. Without that file, GitHub generates notes from the commit history. A suffix such as `-beta.1` marks the release as a prerelease.

Run the normal checks and `pnpm test:release`, then commit and push the changes.

## Publish the tag

For example, after setting all version files to `0.9.2`:

```powershell
git tag -a v0.9.2 -m "Defrag AI 0.9.2"
git push origin main
git push origin v0.9.2
```

The workflow validates the version files and tag commit before building. It creates a draft, uploads `Defrag-AI_VERSION_x64-setup.exe` and `SHA256SUMS.txt`, then publishes it. Stable releases become Latest; prereleases do not.

## Retry a failed run

Rerun the failed workflow, or open **Actions → Publish Windows release → Run workflow** and enter the existing version tag. A draft can resume asset upload. Published releases and their assets are left unchanged. Version tags must already exist and point to the exact checkout being built.

Publishing uses the workflow's `GITHUB_TOKEN`; `contents: write` is granted only to the publishing job. No personal access token is required. The installer includes the app and local inference runtimes; model weights are downloaded separately in the app.

Verify a downloaded installer in PowerShell:

```powershell
Get-FileHash .\Defrag-AI_0.9.2_x64-setup.exe -Algorithm SHA256
```

Compare the value with the entry in `SHA256SUMS.txt` from the same release.
