# Defrag AI 0.2.0 verification — 10 December 2026

The previous updates were pushed to `main` as `9c7246d` before work on this release began.

## Device and checks

Windows 11 Pro, Ryzen 5 8500G (12 logical threads), approximately 16 GB RAM, Windows x64/AVX2. Classification: Balanced. Seven models remain installed with their verified files. Processing is CPU-based.

- Frontend unit tests: **18 passed**.
- Rust unit tests: **5 passed**.
- Type check, frontend generation, Rust formatting, Prettier, and Git whitespace checks: passed.
- Native options suite: **5 checks passed** in the dedicated development profile.
- Native existing-feature suite: **5 checks passed**, including local TXT/PDF/DOCX reading, memory editing, and real vision inference.
- Windows release executable and NSIS installer build: passed.

## New behavior verified

- The sidebar title and Beta badge have the same vertical center as the model picker, including with an open modal.
- Free/total storage appears below active model selection. About displays version 0.2.0 and the detected host details.
- Auto-save and the Expanded memory profile survive reload. “My name is Willow.” saves without a remember command; a new chat recalls Willow. With cross-chat memory disabled, “My name is Juniper.” does not overwrite the saved name.
- Long seeded history is summarized locally. The summary preserved the project codename ORCHID, a follow-up retrieved it, and all 14 original/current messages remained visible. Disabling compaction caused a full conversation to request compaction or a new chat.
- Pending and sent image attachments open in the viewer. Zoom, Escape, the close button, and keyboard focus restoration passed.
- No renderer errors occurred in these native suites.

## CI and setup

The initial GitHub run passed frontend checks but exposed PowerShell module incompatibilities on the hosted Windows runner. Runtime setup now verifies SHA-256 using .NET and extracts ZIP entries using framework-compatible APIs with a destination-path guard. Extraction and retry were tested under both Windows PowerShell 5.1 and PowerShell 7 against the pinned official archive. Workflow actions have been updated to Node 24-compatible versions. GitHub run results are available in the repository's Actions tab.

The device has Node 24.13.1, below Nuxt's declared 24.15.0 minimum; local checks passed. CI uses supported Node 24.15.0 and pnpm 12.25.1.

## Evidence and installation

- Options evidence: `work/options-smoke/results.json`, `compaction.json`, and screenshots.
- Existing-feature evidence: `work/features-smoke/results.json` and screenshots.
- Installer: `src-tauri/target/release/bundle/nsis/Defrag AI_0.2.0_x64-setup.exe`.
- Installed app: `%LOCALAPPDATA%\Defrag AI\defrag-ai.exe`.

Tests use dedicated browser storage, keeping normal app history, preferences, and memories separate. Tiny-model answers and continuity notes can be incomplete or inaccurate; these checks verify integration rather than general model quality.

## 0.2.1 rendering and proactive memory follow-up

- Frontend unit suite: **24 passed**, including the supplied vector equation with stray line-break backslashes, formulas directly after prose, inline/bracket math, literal TeX code, language highlighting, and hostile HTML/LaTeX resource tests.
- Native rendering suite: **3 checks passed** in dedicated development storage. The vector formula rendered with local KaTeX fonts; Python and PowerShell tokens had distinct colors. The redundant Local intelligence sidebar card was absent.
- The statement “Most weekends you'll find me restoring vintage radios.” was selected by the local AI without a phrase template or remember command. A new chat replied “You spend your weekends restoring vintage radios.”
- Automatic capture defaults to on for new profiles, while saved off choices remain honored. The normal app's automatic-memory option is enabled as explicitly requested by the user.
- GitHub CI for the preceding pushed 0.2.0 commit passed both jobs: https://github.com/surelle-ha/defrag-ai/actions/runs/48455890350. Further run results are available in Actions.
- The follow-up installer is `src-tauri/target/release/bundle/nsis/Defrag AI_0.2.1_x64-setup.exe`. Rendering evidence is in `work/rendering-smoke/`.
