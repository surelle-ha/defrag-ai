# Defrag AI

A quiet local desktop assistant built with **Nuxt 4, Vue, Tauri 2, Rust, pnpm, Tailwind CSS 4, and Lucide**. Downloads GGUF models directly from **Hugging Face** and runs them with a bundled **llama.cpp** Windows CPU runtime. No Ollama, Python, CUDA, HF account, or hosted inference service is required.

The interface uses a neutral black/charcoal palette with white accents. Anime.js animates the welcome screen, new messages, and Settings. Vue Bits ThoughtLine shows local response preparation, SwipeToast handles notifications, and Stepper guides first-open customization. The system’s reduced-motion preference is respected.

![Defrag AI desktop app](docs/preview.png)

## Windows setup

Target: Windows 11 x64 or Windows 10 x64 version 2004+ for capture exclusion. A modern x64 CPU and 8 GB RAM are a practical starting point for the included small model; 16 GB is preferable for larger models. The CPU build does not require a discrete GPU. Allow roughly 3 GB free for dependencies/build output, plus models (0.27–2.50 GB each, 6.11 GB for all seven); Rust release builds can need several additional GB.

Build prerequisites:

- Node.js 22.22.3+, 24.15.0+, or 26+ (Node 24 LTS recommended) and pnpm 12.25.1.
- Rust stable using the `x86_64-pc-windows-msvc` toolchain.
- Visual Studio 2022 Build Tools or Community with **Desktop development with C++**, MSVC x64 tools, and a Windows 10/11 SDK.
- Microsoft Edge WebView2 Runtime (normally already on Windows 11; the installer bootstraps it when needed).
- Microsoft Visual C++ 2015–2022 Redistributable x64 if `llama-server.exe --version` fails on a clean machine.

```powershell
cd C:\Users\user\Developer\Defrag-ai
pnpm install
pnpm check:prerequisites
pnpm ai:setup
pnpm desktop
```

`ai:setup` installs a project-local, pinned official llama.cpp CPU runtime and downloads **Qwen3 0.6B Q4_K_M (~484 MB)** from Hugging Face. Both downloads are checked against pinned SHA-256 hashes. Interrupted model downloads can resume by running the command again. The model is deliberately small for a quick first run; its answers are less capable than larger models.

For the more capable 1.7B model (~1.28 GB), use the app’s Settings → model download, or:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/setup-ai.ps1 -Model qwen3:1.7b
```

The library contains six text models and one small vision model. Use Settings to download and switch between them:

| Model ID             | Download | Use                                         |
| -------------------- | -------- | ------------------------------------------- |
| `smollm2:360m`       | 271 MB   | Tiny English assistant for simple questions |
| `qwen3:0.6b`         | 484 MB   | Lightweight everyday chat                   |
| `llama3.2:1b`        | 808 MB   | Compact general assistant                   |
| `qwen3:1.7b`         | 1.28 GB  | Balanced everyday assistant                 |
| `qwen2.5-coder:0.5b` | 398 MB   | Lightweight programming help                |
| `qwen3:4b`           | 2.50 GB  | More capable answers; slower on CPU         |

The setup script accepts any ID above with `-Model`. Model source repositories, immutable revisions, filenames, sizes, SHA-256 hashes, and UI descriptions share one catalog in `models.json`. These are Bartowski GGUF quantizations. Downloads are public and ungated; each model retains its upstream license (see `THIRD_PARTY.md`). Inference starts automatically on the first message, so that message can take a little longer. Only one model is loaded at a time.

## First-open customization

The three-step welcome asks what you mainly use the assistant for, how much detail you prefer, which model to use, and whether to remember conversations. Usage and answer-style choices become system instructions for subsequent requests. Choosing an uninstalled model can start its download on completion; progress and cancellation remain in Settings. Preferences are saved locally, separately from chat history, only when you complete setup. Settings → Customize reopens the same questions.

ThoughtLine measures preparation until the first answer text arrives, then settles above the response. Its status describes model loading and response preparation, rather than exposing internal reasoning. Notifications queue one at a time and support swipe dismissal, a close button, and automatic dismissal that pauses on hover or keyboard focus. Errors also remain visible near the composer or in Settings.

## Device compatibility and capabilities

Settings uses the supplied Vue Bits BranchedMenu to separate Models & device, Preferences, Memories, Window & capture, and Conversations. The compact titlebar remains above modal backdrops, including onboarding.

The native backend detects the CPU, logical thread count, total/available memory, free disk space on the model drive, Windows x64 support, and AVX2. Profiles are Lightweight, Balanced, High capacity, or Unsupported. A model is visible only when the host meets its catalog RAM requirement and has enough space for its missing files plus a 128 MB reserve. Before loading, the app also checks available RAM against the model's working-memory estimate. These are conservative eligibility rules, not performance guarantees; other applications can change resource availability.

Capability badges and All compatible / Documents / Images filters describe the actual input paths. The six text models support extracted document text. `smolvlm:256m` (approximately 365 MB including its image adapter) supports images and requires an image in its conversation; it is not offered as a document assistant. Both vision files have immutable revisions and SHA-256 checksums and must be verified before the model is installed. The setup script also accepts `-Model smolvlm:256m`.

## Local attachments

The document button appears only for a selected, installed document-capable model; the image button appears only for a vision model. Switching to an incompatible model removes pending unsupported attachments.

- Documents: TXT, Markdown, CSV, JSON, PDF with text, and DOCX. Files are parsed locally; extracted text is supplied as quoted context. Scanned PDFs need OCR beforehand. PDF limit: 40 pages. Text limit: 12,000 characters per document; shorter excerpts may be needed to fit the conversation budget.
- Images: PNG, JPEG, and WebP, resized locally to at most 768 pixels on the longest side and sent to the local vision runtime. Image data never goes to a hosted inference endpoint.
- Up to three attachments per message, including at most one image; 10 MB per source file. Model capability and image URL restrictions are checked again by Rust.
- Image data stays in the session. If conversation history is enabled, saved chats retain image names and document text, with raw images omitted.

## Persistent memory and context limits

Say “Remember that my name is …” or `/remember …`, or add a fact in Settings → Memories. Only explicit remember requests save facts from chat. Memories are stored unencrypted in this Windows user's local app storage, independently of conversation history. They can be edited, pinned, deleted individually, or cleared together. Turning off Use saved memories stops chat capture and excludes existing memories from requests without deleting them.

Up to 50 entries of 240 characters are retained. When full, the oldest unpinned entry is replaced; if every entry is pinned, adding another requires unpinning or deleting one. Request context prioritizes pinned memories, then newer entries, within a conservative budget of at most 512 tokens (and at most 10% of model context). Older conversation turns are removed first when needed, with 1,024 tokens reserved for a reply and an additional safety margin. Oversized current input is rejected with a request for a shorter excerpt. Context estimates are conservative approximations, not exact tokenizer counts.

## Capture shield

The native window starts hidden, applies Tauri’s Windows content protection (`SetWindowDisplayAffinity` / `WDA_EXCLUDEFROMCAPTURE`), and then becomes visible. The UI checks `GetWindowDisplayAffinity` and reports active only when Windows returns `0x11`. Protection defaults to on at every launch, and settings show failures or an inactive state.

**This excludes the window from supported Windows capture APIs. It cannot guarantee invisibility to every recorder, screen-sharing implementation, remote-desktop environment, or privileged monitoring agent.** It does not hide the process from Task Manager or protect against a camera or malicious software. On Windows versions before 2004 the exclusion flag has different behavior. Test the actual recording/sharing software you plan to use. A successful API status check alone does not prove that every capture path honors it.

- **Ctrl + Shift + Space:** global show/hide.
- **Escape:** close Settings, or hide the main window.
- **Ctrl + N:** new conversation.
- **Ctrl + ,:** settings.
- **Enter:** send; **Shift + Enter:** newline.
- **Pin:** always on top.
- The close button hides to the tray. Use the tray menu to quit; quitting also terminates the inference server started by the app.

Shortcut registration errors appear in Settings, with the tray menu available as a fallback. A second application launch restores the existing window.

## Data and network behavior

Chat uses an app-managed llama.cpp process bound to a random **127.0.0.1** port, protected with a per-process API key and launched with `--offline`. No prompt is sent to Hugging Face. Only model downloads contact Hugging Face/CDN hosts; runtime setup contacts official GitHub releases. The app neither reads the screen nor accesses microphones or other applications. Its executable and local inference process remain visible to the OS.

Conversations live in memory by default. Opting into “Remember conversations” saves **unencrypted** history in this Windows user’s WebView storage. Disabling that option removes saved history while retaining the current in-memory session. “Clear all conversations” removes both. Models and an inference diagnostic log live under:

```text
%LOCALAPPDATA%\com.defragai.desktop\
  models\*.gguf
  models\*.gguf.verified
  llama-server.log
```

The diagnostic log is overwritten when an inference server starts. Do not treat it as a secret store; inference diagnostics can contain request metadata. Generated Markdown is sanitized; model-supplied images and active hyperlinks are removed to avoid remote fetches. Downloads are resumable and validated before they appear as installed. No general remote endpoint or arbitrary executable can be configured through the UI.

## Development and distribution

```powershell
pnpm dev                 # Browser design preview; native features unavailable
pnpm typecheck
pnpm test                # Conversation persistence/context tests
cargo test --manifest-path src-tauri/Cargo.toml
pnpm desktop             # Native desktop development
pnpm desktop:build       # Release executable + per-user NSIS installer
```

For a native integration smoke test, start the development instance in a dedicated PowerShell with `$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--remote-debugging-port=9227'` before `pnpm desktop`, then run `pnpm test:native` in another terminal. It exercises first-open onboarding, saved customization, swipe notifications, the thinking indicator, real Windows capture-affinity readback, local streamed inference, conversation context, cancellation, and the memory-only default. It also sends a short prompt through the UI with every installed model and records responses and elapsed times in `work/native-smoke/`. Set `$env:DEFRAG_INSTALL_ALL='1'` before the test to download and verify every missing catalog model through Settings first. Use only your own development session: this test resets onboarding preferences and saved history, creates chats, and reloads the page. Do not distribute or leave an app running with a remote debugging port.

Tauri hooks ensure the runtime is set up before desktop development or release builds. The runtime is bundled with the installer; model weights are downloaded separately and are never committed to Git. Release artifacts are generated under `src-tauri/target/release/` and `src-tauri/target/release/bundle/nsis/`. Installers are unsigned unless you configure Windows code signing, so Windows may show a SmartScreen prompt.

The Nuxt frontend is a static client app. Rust handles Hugging Face downloads, verification, local inference streaming, cancellation, native capture protection, and the tray. Browser preview does not claim capture protection and cannot call the native backend. GPU acceleration, automatic screen context, hosted inference, and cross-platform capture exclusion are not implemented.

References: [Tauri + Nuxt](https://v2.tauri.app/start/frontend/nuxt/), [Windows display affinity](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setwindowdisplayaffinity), [llama.cpp server](https://github.com/ggml-org/llama.cpp/tree/master/tools/server), [model source](https://huggingface.co/bartowski/Qwen_Qwen3-0.6B-GGUF). See `THIRD_PARTY.md` for upstream licenses.

## Git hooks and CI

`pnpm install` runs Husky's prepare step. The commit-msg hook enforces Conventional Commits with a 100-character header limit, for example `feat(models): add device compatibility checks`. Generated hook internals are ignored. To verify the hook without creating a commit, use `git hook run commit-msg -- <message-file>`.

`.github/workflows/ci.yml` runs formatting, type checks, frontend tests and generation on Linux, validates pull request commit messages, and runs Rust tests plus the Windows desktop build on Windows. The Windows installer is uploaded as an artifact with a 14-day retention period. It downloads the pinned runtime but does not download model weights or run interactive model tests. GitHub execution begins after the workflow is pushed.

`pnpm test:features` adds native checks for host classification, category navigation and unobstructed window controls, local TXT/PDF/DOCX extraction, persistent memory editing/recall, and an uploaded image through SmolVLM. Use a dedicated test WebView profile with Qwen 3 1.7B and SmolVLM installed. The feature test changes only its test profile's memories. Keep remote debugging limited to local test sessions and close those sessions afterward.
