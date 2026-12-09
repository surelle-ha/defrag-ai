# Defrag AI

A quiet local desktop assistant built with **Nuxt 4, Vue, Tauri 2, Rust, pnpm, Tailwind CSS 4, and Lucide**. Downloads GGUF models directly from **Hugging Face** and runs them with a bundled **llama.cpp** Windows CPU runtime. No Ollama, Python, CUDA, HF account, or hosted inference service is required.

The interface uses a neutral black/charcoal palette with white accents. Anime.js animates the welcome screen, new messages, and Settings. Sidebar and hover transitions stay subtle, and the system’s reduced-motion preference is respected.

![Defrag AI desktop app](docs/preview.png)

## Windows setup

Target: Windows 11 x64 or Windows 10 x64 version 2004+ for capture exclusion. A modern x64 CPU and 8 GB RAM are a practical starting point for the included small model; 16 GB is preferable for larger models. The CPU build does not require a discrete GPU. Allow roughly 3 GB free for dependencies/build output, plus models (0.48–2.50 GB each); Rust release builds can need several additional GB.

Build prerequisites:

- Node.js 22+ (even-numbered release; Node 24 LTS recommended) and pnpm 12.25.1.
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

There is also a 4B model (~2.50 GB). Model source repository, immutable revision, filename, size, and SHA-256 are recorded in `models.json`. These are Bartowski GGUF quantizations of Qwen’s Hugging Face models. Downloads are public and ungated. Inference starts automatically on the first message, so that message can take a little longer.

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

For a native integration smoke test, start the development instance in a dedicated PowerShell with `$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--remote-debugging-port=9227'` before `pnpm desktop`, then run `pnpm test:native` in another terminal. It exercises real Windows capture-affinity readback, local streamed inference, conversation context, cancellation, and the memory-only default. Use only your own development session: this test creates chats and reloads the page. Do not distribute or leave an app running with a remote debugging port.

Tauri hooks ensure the runtime is set up before desktop development or release builds. The runtime is bundled with the installer; model weights are downloaded separately and are never committed to Git. Release artifacts are generated under `src-tauri/target/release/` and `src-tauri/target/release/bundle/nsis/`. Installers are unsigned unless you configure Windows code signing, so Windows may show a SmartScreen prompt.

The Nuxt frontend is a static client app. Rust handles Hugging Face downloads, verification, local inference streaming, cancellation, native capture protection, and the tray. Browser preview does not claim capture protection and cannot call the native backend. GPU inference, attachments, screen context, hosted APIs, and cross-platform capture exclusion are not implemented.

References: [Tauri + Nuxt](https://v2.tauri.app/start/frontend/nuxt/), [Windows display affinity](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setwindowdisplayaffinity), [llama.cpp server](https://github.com/ggml-org/llama.cpp/tree/master/tools/server), [model source](https://huggingface.co/bartowski/Qwen_Qwen3-0.6B-GGUF). See `THIRD_PARTY.md` for upstream licenses.
