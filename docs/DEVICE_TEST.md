# Device verification — 10 December 2026

The updated app was built, installed, and tested on this device. The six text models and the new SmolVLM 256M vision model (including its adapter) are downloaded and verified, approximately 6.11 GB in total. Test browser profiles were isolated from normal app preferences, history, and memories.

## Device classification

Windows 11 Pro, AMD Ryzen 5 8500G (12 logical threads), approximately 16 GB physical RAM, Windows x64 with AVX2. The app classifies this host as **Balanced**. All seven catalog models meet its CPU and total-RAM requirements and fit the available model storage. The runtime remains CPU-based; the RTX 5060 is not used for inference.

Compatibility uses catalog RAM estimates, CPU/platform support, and remaining download storage with a reserve. Available RAM is checked again before loading. Lower-RAM threshold behavior and attachment validation have Rust unit coverage. These rules are eligibility estimates, not a benchmark or a guarantee under arbitrary background load.

## Automated checks

- Frontend unit tests: **11 passed**, covering history, preferences, memory ordering/budgets, explicit remember requests, context trimming, document/image context, and image data exclusion from saved history.
- Rust unit tests: **5 passed**, covering host memory thresholds, catalog/adapter metadata, attachment capability and URL validation, SSE parsing, and checksums.
- Type check, frontend generation, Rust formatting, Prettier, frozen-lockfile installation, and Git whitespace checks: passed.
- Windows release build and NSIS installation: passed.
- The actual Husky `commit-msg` hook accepted `feat: test commit hook` and rejected `bad commit`, without creating a commit.
- Installed-app regression suite: **16 checks passed**, including all six text models, conversation context, stopping generation, onboarding/preferences, swipe notifications, native window controls, memory-only history, and renderer errors.
- Installed-app feature suite: **5 checks passed**, with no renderer errors.

## Feature evidence

- Settings uses the supplied Vue Bits BranchedMenu. Models, preferences, memories, window/capture, and conversation controls occupy separate categories. The titlebar is 44 pixels tall; modal hit testing confirms the native maximize control remains unobstructed. Sidebar width is 202 pixels.
- Model rows show Documents/Images capabilities and can filter to image-capable models only. Image attachment controls are absent for text models; document controls are absent for the dedicated vision model. The removed runtime banner and model-service branding are absent from the dialog text.
- TXT, PDF, and DOCX fixtures were uploaded through the UI. Qwen 3 1.7B correctly identified SILVER, ORCHID, and MAPLE from the three files. A malformed PDF was rejected, followed by successful valid uploads.
- An explicit remember request stored a name, which survived a reload. Editing it to Sky, pinning it, and asking in a fresh chat produced “Your name is Sky.” Clearing all memories removed the saved entries. The normal user's data was not reset.
- A locally uploaded blue image was normalized to JPEG and sent through the installed vision runtime with its verified adapter. The answer identified blue. This is an integration sanity check, not an image-understanding benchmark; a tiny vision model can still add incorrect details.
- The packaged PDF worker, document parser, image preview, and native inference worked under the release CSP with the development server stopped.

## Build and CI

The GitHub workflow runs frontend formatting/type checks/tests/generation, pull-request commit linting, Windows Rust tests, and Windows installer builds. It uploads the installer as an artifact. The workflow has been added to the local working tree; GitHub execution requires pushing these changes. No remote CI run is claimed.

The device has Node 24.13.1, below Nuxt's declared 24.15.0 minimum; all local checks passed. CI is configured for supported Node 24.15.0. pnpm 12.25.1 and Rust 1.93.1 were used locally.

## Files and installation

- Installed application: `C:\Users\Harold Eustaquio\AppData\Local\Defrag AI\defrag-ai.exe`.
- Installer: `src-tauri/target/release/bundle/nsis/Defrag AI_0.1.1_x64-setup.exe`.
- Regression evidence: `work/release-features-base/results.json`, model responses, and screenshots.
- Feature evidence: `work/release-features/results.json`, document/memory/vision responses, and screenshots.
- Source workflow: `.github/workflows/ci.yml`; commit policy: `commitlint.config.js` and `.husky/commit-msg`.

After verification, test app processes and remote debugging are closed. The updated installed app is reopened with its normal browser profile. Saved user preferences and history are preserved.
