# Defrag AI

[Download the latest Windows release](https://github.com/surelle-ha/defrag-ai/releases/latest).

A quiet local desktop assistant built with **Nuxt 4, Vue, Tauri 2, Rust, pnpm, Tailwind CSS 4, and Lucide**. Downloads GGUF models directly from **Hugging Face** and runs them with bundled **llama.cpp** Windows CPU and Vulkan runtimes. No Ollama, Python, CUDA, HF account, or hosted inference service is required.

The interface uses a neutral black/charcoal palette with white accents. Anime.js animates the welcome screen, new messages, and Settings. Vue Bits ThoughtLine shows local response preparation, StatusMark displays agent steps, SwipeToast handles notifications, and Stepper guides first-open customization. The system’s reduced-motion preference is respected.

![Defrag AI desktop app](docs/preview.png)

The app uses a charcoal adaptation of Isaac Newton’s historical painted portrait in the Windows icon, tray, favicon, and first-open screen. AI responses use a generic sparkles icon. The master is `public/icon.png`; regenerate platform icons with `pnpm tauri icon public/icon.png`. See [the research and generation prompt](docs/branding.md).

## Build and release pipeline

Main-branch pushes and pull requests run frontend checks, release-metadata tests, Rust tests, and a Windows installer build. Pushing a version tag such as `v0.9.1` runs those checks for the tagged commit, uploads the installer and `SHA256SUMS.txt`, and publishes a GitHub Release. Prerelease tags are marked as prereleases. A published release is preserved on reruns.

The **Publish Windows release** workflow also accepts an existing tag through **Run workflow**. Version files must match the tag. See [release instructions](docs/RELEASING.md).

## Connections, previews and voice (0.10)

Settings → **MCP connections** adds local stdio programs and Streamable HTTP endpoints, with actual tool schemas supplied to the agent and one-use/session call approval. **Voice input** prepares a verified local multilingual speech model; Vue Bits VoicePill records dictation with cancellation, review-before-send and auto-send. The empty chat shows a rotating bank of 92 suggestions without the large introduction. Library copies now have local PDF, Word, spreadsheet, presentation, Markdown and text viewers. **About** checks stable releases and offers confirmed download, checksum verification, installation and restart. See [setup, limits and implementation](docs/INTEGRATIONS.md).

## General agent planning and app annotations (0.9.2)

Host-code and file permissions open in a right-hand drawer below the window controls. Runtime policies can allow a single run, allow one/all runtimes for the app session, deny a run, or block a runtime for the session. Settings → Tools & agent can revoke those choices. Folder access stays scoped to the approved folder; file changes retain their own review.

Agent is always enabled, with no composer toggle. One general planner chooses whether to answer from context, ask its own clarification, inspect files, or run an available tool. There are no question-keyword routes, built-in project-type catalogs, or scripted success/failure replies. The model chooses search filenames, globs, exclusions, and scope; it can inspect directories or generate Python for more complex analysis. The reusable read-only search skips junctions, bounds execution/output, and reports actual coverage. Whole-device searches can be partial. Programs still require permission and installed runtimes; no packages are downloaded.

Executed programs appear in one recorded-run card containing the exact submitted source and its actual output, before the model-written explanation. The final model receives both source and result and returns prose/math through a structured explanation mode; another code block is rejected instead of being displayed as a competing implementation. Source copying preserves the submitted code, and saved records retain the program/output association. Agent steps stay visible in the Vue Bits Status Mark stack, with detailed records available for inspection. Notices and file receipts remain labeled app annotations. Bounded evidence keeps complete JSON records and explicitly marks excerpts. Tool and explanation quality still depend on the model.

Library retrieval runs whenever its switch is enabled, independently of tool selection. References retain document IDs and page metadata, and long passages are excerpted to fit context instead of dropping the entire reference. Closest mode returns the nearest passages without applying the threshold-mode cutoff. Inline citations and inspectable source cards use only the excerpts supplied to the response.

The chat has a subtle violet/blue ambient light. Progress copy rotates through 384 unique combinations without repeating a full cycle; tool operations keep factual status labels, and completed preparation has one visible label. This is presentation copy rather than a model reasoning transcript.

`node scripts/smoke-agent-routing.mjs` checks the always-on flow, profile recall without code, Python selection, real hash output, session approval/revocation/blocking, drawer layout and Library citations in a dedicated native test profile. PC-wide scans are bounded by program/output limits and must report incomplete coverage honestly; inaccessible files are skipped.

## Files and folders (0.9)

Agent is always enabled. Name a file or folder in chat, for example:

- `Read Documents/Project/notes.md and summarize it.`
- `List the files in C:/Work/Project.`
- `Edit C:/Work/Project/config.json. Change the color from red to blue, keeping other values.`
- `Append a short changelog entry to Documents/Project/CHANGELOG.md.`
- `Create a Markdown note in Downloads/new-note.md.`

The first access asks you to approve that folder **for this session**. Agent can then list and read files inside it. **Settings → Tools & agent → File access** also accepts a folder path, provides Desktop/Documents/Downloads shortcuts, lists approved roots, and revokes access. Desktop, Documents and Downloads aliases use Windows Known Folders. Other folders use absolute paths. Direct network-share/device paths are unsupported.

Reading supports UTF-8, UTF-8 BOM and UTF-16 BOM text/code files up to **128 KB**, in bounded line excerpts. Long files may require further reads and remain subject to the tool-step/context budget. Binary files are rejected; PDF and Word extraction remains in Library. File contents are untrusted data and are never executed.

Existing-file changes require a fresh native read ID. Agent proposes an exact unique-text replacement or an append; the app shows the original and proposed changed region before **Save changes**. The native backend checks that the file still matches the read version, saves the original bytes and a manifest under the app's `file-backups` directory, then uses Windows `ReplaceFileW` for replacement and reads the result back. Original encoding and unrelated text are preserved. A changed file must be read/reviewed again. The final receipt includes the original backup path. New files use create-only semantics and cannot overwrite existing files. Cancellation writes nothing; revocation blocks later reads/edits. No file deletion or move tool is exposed.

`node scripts/smoke-file-workspace.mjs` checks scoped folder grants, native read/edit/create, original backups, stale-version rejection, actual model-selected read/edit outside Desktop, change review cancellation, Settings revocation, and preservation of existing models/Library. It removes only its own exact fixture paths.

## Desktop text files (0.8.1)

Ask naturally: `can you try to write something in txt file in my desktop`. The native Desktop file action needs no interpreter or named programming language. Defrag previews the destination and text, creates a new UTF-8 `.txt` file after **Create file**, and reads it back to verify its contents. Windows supplies the actual Desktop location, including redirected/OneDrive desktops. Existing files are never overwritten. If no filename was requested and the suggested name is taken, a free numbered name is chosen before review. Cancelling writes nothing.

The final success message comes from the verified native receipt. An unrelated JavaScript success cannot mask a failed file action, and identical failed actions stop without exhausting the tool budget. Arbitrary Python/Rust/Node programs keep their separate code-review flow; this text-file action does not grant general filesystem execution.

`node scripts/smoke-desktop-file.mjs` checks the exact natural-language request, recovery from a prior false refusal, real Desktop resolution, read-back, preview cancellation, filename validation, collision protection and one-use previews. It removes its uniquely named fixtures and intentionally leaves the model-created demonstration text file on Desktop.

## Reviewed Python, Rust, and Node.js execution (0.8)

Settings uses a Lucide icon for every branch and item. **Settings → Tools & agent** detects installed Python, Rust, and Node.js runtimes and offers a host-execution switch. Ask, for example: `Use Rust and assert to compute 37 * 19. Give the validated result.` The agent can generate a standalone Rust program, show its exact code and fixed commands for approval, compile it, run it, and supply actual stdout/stderr and exit codes to the answer. Python and Node.js work the same way. The planner is instructed to respect an explicitly requested execution language; the controller validates tool availability and permissions rather than interpreting language keywords in the question.

**Host programs run with your Windows account's permissions, including filesystem and network access. They are not sandboxed.** Cancel the review to run nothing. The permission drawer offers Allow once, always allow this runtime for the app session, allow all host runtimes for the session, deny once, and block a runtime for the session. Session choices are revocable in Tools & agent and reset when the app quits. Without a session grant, each code revision needs approval; there is no permanent approval. The backend stores the reviewed source immutably, expires approvals after five minutes, and consumes each run ID once. The model has no arbitrary executable or shell tool. Python uses `-I -S -B` with assertions enabled, Rust uses `rustc` with standard library only, and Node uses CommonJS built-ins with native addons disabled. No dependencies are downloaded. Embedded JavaScript remains the default for ordinary arithmetic and has no host bindings.

Prerequisites are optional for chat: install [Python](https://www.python.org/downloads/windows/), [Rust](https://www.rust-lang.org/tools/install), or [Node.js](https://nodejs.org/en/download), add them to PATH, restart Defrag, and refresh runtime detection. Rust on Windows also needs Visual Studio C++ x64 tools and a Windows SDK; Defrag detects the installed Microsoft linker environment automatically. The installer does not bundle these external runtimes.

Windows Job Objects bound the process tree to 1 GB and 16 processes, with 10-second execution, 30-second Rust compilation, and 16 KB per output stream. Children are assigned before starting code; Stop, timeout, output overflow, and app exit clean up the tree. These controls limit resource use, not what approved code can access. Native assertions are evidenced by the reviewed source and real process exit status; the UI does not invent host assertion counts. Activity is retained with remembered chats.

`node scripts/smoke-runtimes.mjs` exercises a dedicated WebView test profile, all three installed runtimes, denial/single-use approval, the Settings icons, and an actual local-model Rust request. It preserves model/Library files and exits its test app.

## Live time, agents, and automatic titles (0.7)

Every native model request receives a fresh host-clock snapshot: local/UTC time, weekday, and offset. Normal chat includes the host IANA timezone. This works offline without Web or an extra tool call, and relies on your device clock.

Agent is always on and decides whether a tool is needed before answering. General knowledge, personal recall, explanations and code samples are answered directly; programs are used for actual computation or requested actions. Tools include the clock, basic device information, JavaScript calculations/assertions, local Library retrieval, public search, and current weather. Settings → Tools & agent selects 2/4/6/8/12 actions (8 by default) and enables/disables JavaScript. Text models plan tools automatically; image-only models answer visual questions directly. Python is preferred for general automation, data processing and project discovery, while explicit execution-language requests are honored. Qwen 3 1.7B passed native tests; the 0.6B model made invalid plans/checks in early tests. Tool choice and task completion depend on model capability.

Recoverable errors return to the planner for diagnosis and a linked correction, with at most three corrections. Successful code work requires a separate check before completion. Python checks count assertions that actually execute and reject caught assertion failures, checks with no assertions, and common filesystem/process/network side effects. Embedded JavaScript checks use its actual assertion counter. These checks run in fresh processes/contexts; file saves should be checked by reading the existing destination and comparing its content. The action budget permits one extra final check, with at most three check attempts. Denial, Stop, an unrecoverable blocker, or exhausted limits ends recovery honestly. The Python check runner is a best-effort read-only checker, not an OS sandbox or a proof of correctness. Reviewed host work still runs with account permissions.

Host Python programs receive resolved known-folder paths through `DEFRAG_DESKTOP`, `DEFRAG_DOCUMENTS`, and `DEFRAG_DOWNLOADS`. The planner is instructed to use path APIs and these values rather than guessed account paths; relative paths refer to a fresh temporary working directory. Corrected runs replace superseded failures in the primary recorded-run cards, while the activity inspector retains the full attempt/check history. Cards wrap long code and output within the chat width.

`node scripts/smoke-recovery.mjs` uses the dedicated native test app, deterministic planner fixtures, real Python execution and assertion reports to reproduce a Windows path failure, reject an early finish, repair the script and check the saved Desktop result. `DEFRAG_TEST_LIVE_MODEL=1` instead uses the local model for recovery after the injected failure. Live Qwen 3 4B testing still encountered repeated incorrect path repairs; bounded retries do not guarantee that a model can solve every error. `node scripts/smoke-chat-layout.mjs` checks long recorded source/output at four window widths in a fresh browser context.

JavaScript uses a fresh embedded QuickJS context: 2-second execution limit, 32 MB interpreter heap, bounded output, and no filesystem, shell, network, Node/Python imports, or DOM. `assert(condition,message)`, `console.log(...)`, and synchronous return values are available. Activity records actual code, output, failed checks, and timings. Errors remain evidence for the planner to revise its approach and for the answer model to describe honestly; the app does not replace the reply with a canned refusal or completion. Passing assertions do not prove the whole solution is correct. Stop cancels planning and prevents new actions; in-flight provider requests can finish up to their timeout.

Web must be on for public tools. Search sends only the current question to the configured provider; Wikipedia supplies encyclopedia snippets, while broad/current web search uses a Brave key. Open-Meteo supplies current modelled weather and a three-day forecast without that key, using a city explicitly named in the question. The agent cannot send Library/host data as generated search queries or infer a saved location. Sources retain provider, resolved place, timestamps, and attribution. Library tools require Library on.

Automatic local titles replace the prompt excerpt after a successful first answer and refresh after two more user turns. Settings → Conversations disables this. Failure preserves the previous title. Vision chats can use an installed text model for naming. Title/tool-planning inference is included in usage totals.

See [research and architecture](docs/AGENT_RESEARCH.md). Run `node scripts/smoke-agent.mjs` only against a dedicated WebView test profile with Qwen 3 1.7B and live Open-Meteo access. It preserves existing model/Library files and exits its test app.

## Chat and workspace refinements (0.6)

User-message controls sit below the bubble; editing uses the same borderless surface. Preparation labels and timers align, the typing caret follows the last visible prose/code glyph, and code-copy controls float over code on hover or keyboard focus. Profile uses one SpotlightCard around identity, all metrics, and impact.

Models & device offers confirmed deletion of downloaded weights, including the image adapter when it is not shared by another installed model. Deleting a loaded model stops its owned inference process, and another installed model is selected when available. Conversations and Library data are retained. Names have a separate onboarding step; memory is one Markdown notebook, described below.

Run `node scripts/smoke-polish.mjs` only against a dedicated WebView test profile with Qwen3 0.6B and verified embeddings installed. It exercises onboarding, native notebook persistence, retrieval selection, deletion cancellation, and a real reply beyond the former length limit. Unit tests cover streamed automatic/manual continuation in the same reply. It preserves existing models/documents, removes its own Library fixture, and exits the test app.

## Window layout and global search (0.5)

The full-width topbar sits above the sidebar and holds horizontal Library and Settings buttons. The centered magnifier field opens **global search**, also available with **Ctrl K**. Search covers conversation titles, message text, saved versions, attachment text, indexed Library documents, compatible model names/IDs, memories, settings, and keyboard shortcuts. Filters narrow results; arrow keys and Enter open them. Chat matches navigate to the matching version and message. Document matches show an excerpt and open the selected document in Library. API-key searches open provider settings without searching or exposing stored credentials.

Library keyword search uses a local SQLite FTS5 index, populated from existing passages on upgrade and synchronized as documents change. It supports prefix terms and a literal substring fallback, without loading a model or making a network request. The prompt keeps its attachment button, model menu, Library/Web switches, and send/stop control on one compact row below the text field.

`node scripts/smoke-search.mjs` validates native layout, search navigation, document indexing/deletion, and a real reply. Run it only against a dedicated WebView profile with Qwen3 0.6B/1.7B and verified embeddings already installed. It removes its own document fixture and shuts down the test app.

## Windows setup

Target: Windows 11 x64 or Windows 10 x64 version 2004+ for capture exclusion. A modern x64 CPU and 8 GB RAM are a practical starting point for the included small model; 16 GB is preferable for larger models. CPU inference requires no discrete GPU. The installer includes CPU and Vulkan runtimes; GPU acceleration requires a compatible graphics driver. Allow several GB for build dependencies plus individually downloaded model weights (0.27–3.16 GB each).

Build prerequisites:

- Node.js 22.22.3+, 24.15.0+, or 26+ (Node 24 LTS recommended) and pnpm 12.25.1.
- Rust 1.87+ stable using the `x86_64-pc-windows-msvc` toolchain.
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

The model catalog contains fourteen text models and one small vision model. Use Settings to download and switch between them:

| Model ID             | Download | Use                                         |
| -------------------- | -------- | ------------------------------------------- |
| `smollm2:360m`       | 271 MB   | Tiny English assistant for simple questions |
| `qwen3:0.6b`         | 484 MB   | Lightweight everyday chat                   |
| `llama3.2:1b`        | 808 MB   | Compact general assistant                   |
| `qwen3:1.7b`         | 1.28 GB  | Balanced everyday assistant                 |
| `qwen2.5-coder:0.5b` | 398 MB   | Lightweight programming help                |
| `qwen3:4b`           | 2.50 GB  | More capable answers; slower on CPU         |

The setup script accepts any ID above with `-Model`. Model source repositories, immutable revisions, filenames, sizes, SHA-256 hashes, and UI descriptions share one catalog in `models.json`. The original entries use Bartowski GGUF quantizations; additional entries use the publishers listed in the catalog. Downloads are public and ungated; each model retains its upstream license (see `THIRD_PARTY.md`). Inference starts automatically on the first message, so that message can take a little longer. Only one model is loaded at a time.

## Vue Bits interface and Profile (0.4)

AI replies use the supplied **TextType** component with a streaming mode: incoming text is progressively revealed without restarting the sentence, inventing typos, or looping a reply. A render slot preserves sanitized Markdown, highlighted code, math, and code-copy controls. Completed/restored replies appear immediately; stop/final snapshots flush pending text. Reduced-motion preferences remove the reveal delay and moving cursor.

The supplied **PromptBar** replaces the composer. Its model menu lists actual installed local models; the topbar displays the conversation title. The plus menu connects to document/image attachment actions supported by the active model, Library search, web search, and model management. Existing source switches and the online-query disclosure remain visible. Unsupported demo connectors and reasoning-effort controls are not presented. Empty/invalid submissions retain their drafts, and the arrow morphs into a stop control during generation.

Short plain questions (up to 160 characters) use **LatticeLoader**. Other requests choose between LatticeLoader and the existing ThoughtLine once per message, using the random message ID for a stable selection. The preparation timer settles when the first answer arrives, and the chosen loader is retained with saved chat versions. Animations respect reduced motion and use the charcoal palette.

Click the sidebar footer to open **Profile**. SpotlightCard surfaces show the user name, assistant alias, lifetime chats, messages, assistant replies, runtime-generated tokens, conversations currently available, saved memories, downloaded models, and Library document count. Names can be edited in place. About credits Vue Bits and links to its website.

### Usage accounting

`usage.sqlite` records IDs, role counts, request kinds, reported prompt/completion token counts, runtime seconds, and completion status. It does not store prompts or replies. Available saved history is backfilled by ID; duplicate imports/reloads do not inflate counts. Aggregate counts survive conversation deletion and history being disabled. Older deleted chats and older token totals cannot be reconstructed. Requests stopped before a final runtime usage frame are marked as unreported instead of estimating tokens from character counts. Internal memory/compaction tokens and runtime are included. An explicitly selected `WEBVIEW2_USER_DATA_FOLDER` receives a separate usage database, allowing test profiles to remain isolated.

### Impact is an editable scenario

Profile labels its comparison **ESTIMATE**. Local energy is recorded runtime seconds × assumed device watts ÷ 3,600, in Wh. Cloud energy is tracked query turns × assumed Wh/query. Each is multiplied by its electricity intensity in g CO₂e/kWh ÷ 1,000. Avoided emissions are cloud minus local; negative results are shown when the local estimate is higher.

Defaults of **45 W** and **400 g CO₂e/kWh** are editable assumptions, not measured power or grid readings. The **2.9 Wh/query** cloud default uses the July 2026 average reported by [OpenAI](https://openai.com/index/how-much-water-and-electricity-does-ai-use/). This is a comparison scenario, not a like-for-like measurement: cloud and local models, query sizes, hardware, and electricity supplies differ. Document indexing, downloads, idle time, unrecorded work, training, and hardware manufacturing are excluded. The Profile methodology panel exposes the formulas, assumptions, source, and reset control.

Run `node scripts/smoke-vuebits.mjs` only against a dedicated WebView test profile with installed Qwen3 0.6B/1.7B models and a local debugging port. It seeds test history, validates native interactions and usage accounting, then shuts down that test app. Test usage stays with that profile.

## First-open customization

The four-step welcome separates names from purpose, then asks for an assistant alias (default Defrag AI), your optional name, what you mainly use the assistant for, how much detail you prefer, which model to use, and whether to remember conversations. Usage and answer-style choices become system instructions for subsequent requests. Choosing an uninstalled model can start its download on completion; progress and cancellation remain in Settings. Preferences are saved locally, separately from chat history, only when you complete setup. Settings → Customize reopens the same questions.

ThoughtLine measures preparation until the first answer text arrives, then settles above the response. Its status describes model loading and response preparation, rather than exposing internal reasoning. Notifications queue one at a time and support swipe dismissal, a close button, and automatic dismissal that pauses on hover or keyboard focus. Errors also remain visible near the composer or in Settings.

## Device compatibility and capabilities

Settings uses the supplied Vue Bits BranchedMenu to separate Models & device, Performance, RAG Engine, Web search, Preferences, Memories, Window & capture, and Conversations. The compact titlebar remains above modal backdrops, including onboarding.

The native backend detects the CPU, logical thread count, total/available memory, free disk space on the model drive, Windows x64 support, and AVX2. Profiles are Lightweight, Balanced, High capacity, or Unsupported. A model is visible only when the host meets its catalog RAM requirement and has enough space for its missing files plus a 128 MB reserve. Before loading, the app also checks available RAM against the model's working-memory estimate. These are conservative eligibility rules, not performance guarantees; other applications can change resource availability.

Capability badges and All compatible / Documents / Images filters describe the actual input paths. The six text models support extracted document text. `smolvlm:256m` (approximately 365 MB including its image adapter) supports images and requires an image in its conversation; it is not offered as a document assistant. Both vision files have immutable revisions and SHA-256 checksums and must be verified before the model is installed. The setup script also accepts `-Model smolvlm:256m`.

## Local attachments

The document button appears only for a selected, installed document-capable model; the image button appears only for a vision model. Switching to an incompatible model removes pending unsupported attachments.

- Documents: TXT, Markdown, CSV, JSON, PDF with text, DOCX, XLSX and PPTX. Files are parsed locally; extracted text is supplied as quoted context. Scanned PDFs need OCR beforehand. PDF limit: 40 pages. Text limit: 12,000 characters per document; shorter excerpts may be needed to fit the conversation budget.
- Images: PNG, JPEG, and WebP, resized locally to at most 768 pixels on the longest side and sent to the local vision runtime. Image data never goes to a hosted inference endpoint.
- Up to three attachments per message, including at most one image; 10 MB per source file. Model capability and image URL restrictions are checked again by Rust.
- Image data stays in the session. If conversation history is enabled, saved chats retain image names and document text, with raw images omitted.

## Persistent memory and context limits

Settings → Memories includes separate controls for remembering details across chats, auto-saving memories, and how much saved memory enters each request. Existing memories and preferences are retained on upgrade.

- **Remember details across chats:** includes saved memories in model context. Turning it off also stops saving facts from chat, without deleting existing entries.
- **Auto-save memories:** on by default for new profiles; an explicitly saved off choice is honored. Direct personal details save immediately. After a text-model reply, a local AI pass selects short verbatim excerpts worth retaining, including interests, ongoing projects, preferences, goals, and useful context. It does not require a remember command. Selected excerpts must actually occur in the user message; code blocks, assistant replies, full attachments, and obvious secret fields are not copied into memory. The memory pass can be stopped and has its own status while it runs. Review, edit, pin, or delete any entry in Settings.
- **Explicit capture:** “Remember that …” and `/remember …` work while cross-chat memory is enabled, independently of auto-save. New name, location, or work facts replace the previous entry of that type without rewriting other notebook content.
- **Memory profile:** Compact uses up to 128 estimated tokens / 5% of model context; Balanced up to 512 / 10%; Expanded up to 1,536 / 20%. The smaller of each pair applies. Larger profiles include more notebook text but leave less space for chat. The notebook is read from the top within the selected budget.

Memory is one editable Markdown notebook, up to 32,000 characters, saved unencrypted as `%LOCALAPPDATA%\com.defragai.desktop\memory.md`. Existing saved facts migrate into it on upgrade; the old item store is retained as a migration backup. New facts are merged into the notebook, duplicate facts are ignored, and recognized name/location/work changes replace the previous line. Settings offers Markdown editing, preview, and automatic saving. Clearing the notebook writes an empty document so old facts are not restored. A dedicated WebView test profile receives its own notebook.

Settings → Conversations has **Auto-compact long conversations**, enabled by default. As context fills up, older turns are summarized by the local text model into bounded continuity notes, retaining the two newest turns and current input. Original messages stay visible and are still retained when saving history. Vision models or failed summarization use bounded extractive notes. Notes can omit details; they do not become cross-chat memories. Turning compaction off uses full history and asks for compaction or a new chat when the context is full. Context selection reserves half the model context for output (minimum 1,024, maximum 8,192 tokens), plus a safety margin. Normal reply output uses the estimated remaining context, capped at 8,192 tokens per pass. A text reply that reaches its limit automatically continues once in the same bubble; a Continue control remains if it reaches the limit again. Continuation carries the current question and the tail of the answer, so very long replies can lose earlier details. Finite context and model stopping behavior still apply. Token budgets are estimates.

## About, storage, and image preview

Settings → About shows the app version and detected host name, OS/version, architecture, processor, logical threads, memory, device class, and model storage volume. The model selector also shows remaining and total storage immediately below the active model field. Device metrics refresh periodically and can be refreshed from About.

Click an uploaded image in a pending attachment or chat message to open a larger viewer. It supports fit/zoom, scrolling, a close button, Escape, keyboard focus trapping, and restoring focus to the original thumbnail. The full-width toolbar holds the conversation title, Library/Settings buttons, and global search above the sidebar. The header omits redundant Beta and local-model badges.

## Capture shield

The native window starts hidden, applies Tauri’s Windows content protection (`SetWindowDisplayAffinity` / `WDA_EXCLUDEFROMCAPTURE`), and then becomes visible. The UI checks `GetWindowDisplayAffinity` and reports active only when Windows returns `0x11`. Protection defaults to on at every launch, and settings show failures or an inactive state.

**This excludes the window from supported Windows capture APIs. It cannot guarantee invisibility to every recorder, screen-sharing implementation, remote-desktop environment, or privileged monitoring agent.** It does not hide the process from Task Manager or protect against a camera or malicious software. On Windows versions before 2004 the exclusion flag has different behavior. Test the actual recording/sharing software you plan to use. A successful API status check alone does not prove that every capture path honors it.

- **Ctrl + Shift + Space:** global show/hide.
- **Escape:** close Settings, or hide the main window.
- **Ctrl + N:** new conversation.
- **Ctrl + ,:** settings.
- **Enter:** send; **Shift + Enter:** newline.
- **Pin:** always on top.
- The close button asks whether to close to the tray or quit. Tray Quit and Alt+F4 use the same dialog. Quitting terminates the inference and embedding servers owned by the app.

Shortcut registration errors appear in Settings, with the tray menu available as a fallback. A second application launch restores the existing window.

## Data and network behavior

Chat uses an app-managed llama.cpp process bound to a random **127.0.0.1** port, protected with a per-process API key and launched with `--offline`. No prompt is sent to Hugging Face. Model and embedding downloads contact Hugging Face/CDN hosts; runtime setup contacts official GitHub releases. Optional web search sends the latest question’s text to the configured search provider only when its composer toggle is on. The app neither reads the screen nor accesses microphones or other applications. Its executable and local inference processes remain visible to the OS.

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

`pnpm test:options` verifies the version/host/storage display, header alignment, persisted memory options, automatic cross-chat recall, local conversation compaction and its off state, and pending/sent image viewing with keyboard focus. Use a dedicated test profile; this test seeds long conversations. The 0.2 release also fixes runtime checksum/extraction setup across Windows PowerShell 5.1 and PowerShell 7 on CI runners.

## Mathematics and syntax colors

Responses render display/inline LaTeX with KaTeX, including `$$...$$`, `$...$`, `\[...\]`, and `\(...\)` delimiters. Stray single Markdown line-break backslashes around display formulas are normalized. TeX inside code fences remains literal. Highlight.js colors common programming languages and script aliases, including JavaScript/TypeScript, Python, Rust, SQL, Bash/shell, PowerShell/ps1, and batch files. Unlabeled fences use limited language detection; unsupported labels remain readable plain text.

Math fonts and code themes are bundled locally. Model HTML is sanitized before trusted KaTeX markup is inserted; raw images, links, styles, scripts, and SVG remain blocked, and KaTeX trust features stay disabled. `pnpm test:rendering` checks the supplied vector formula, visible syntax colors/local fonts, the removed sidebar card, and proactive cross-chat recall in a dedicated native test profile.

## Library and local RAG (0.3)

Open **Library** from the topbar to import PDF, DOCX, TXT, Markdown, CSV, or JSON. The app explicitly copies the original into app-local storage, retains extracted text, splits it into overlapping passages, and indexes real 384-dimensional embeddings in SQLite. Documents can be filtered, reindexed, and deleted with confirmation. Deletion removes the copied file and vectors, while older chat reference cards retain their saved excerpts.

The first import or Settings → RAG Engine → Set up downloads the pinned **BGE small English v1.5 Q8** model (37 MB) from Hugging Face with SHA-256 verification. A separate authenticated loopback llama.cpp embedding process runs locally with two CPU threads. Indexing and cosine similarity search work offline after setup. This embedding model is optimized for English; scanned PDFs need OCR before import. Limits: 20 MB source, 2 million extracted UTF-8 bytes, 2,000 pages/passages per document. Settings shows documents, dimensions, passage counts, storage, indexing failures, and rebuild controls.

Enable **Library** beside the composer to retrieve passages using the mode in Settings → RAG Engine: closest three above the threshold, or all qualifying passages within the available context budget (the default). Minimum cosine similarity defaults to 0.5 and is editable; it is not a confidence percentage. Passages contain up to 400 Unicode characters with 60 characters of overlap. Retrieval uses at most 30% of model context / 4,096 estimated tokens, and less when the question or conversation needs more room. Relevant passages enter the local model context as untrusted quoted text, with [L1] citation instructions and reference cards showing the actual saved excerpts. A missing match is reported; retrieval does not guarantee that a small model uses or cites it correctly.

## Optional web search

**Web** is off at each app start. Enabling it sends only the latest question’s text to the provider configured under Settings → Web search. Library excerpts, attachments, saved memories, and earlier chat turns are not sent to search providers. Wikipedia encyclopedia search works without a key. Broad web search uses your Brave Search API key, stored in the app-local web settings file; your plan’s limits apply. Replies are generated locally from returned search excerpts, with [W1] instructions and source cards. Source links open externally only on click. This is retrieval, not autonomous browsing or unrestricted network access for the model.

## Generation performance

Settings → Performance offers Auto, CPU, and Vulkan, CPU thread counts, and GPU layer offloading (start with 16). Auto probes Vulkan devices and falls back to CPU if GPU model startup fails. The actual loaded backend and measured generation tokens per second are shown. Integrated GPUs share RAM and can be slower than CPU; compare measured results. These controls do not overclock or alter voltage, clocks, or drivers. `pnpm ai:gpu` prepares the pinned Vulkan runtime; development/build hooks include it automatically.

## Editing, versions, and closing

The default browser context menu is disabled. Right-click either author’s message to copy it; selected text and code blocks offer additional copy actions. User messages support Edit & regenerate. Assistant replies can regenerate. Each edit creates a new conversation path while preserving the entire original path, including later turns and references. Use the conversation version arrows to revisit paths (up to 20); saved history includes versions when history is enabled. User/assistant action buttons also expose these actions without a mouse context menu. Code blocks have a copy button that copies raw code without formatting.

Deleting a conversation or clearing history requires confirmation. Closing from the titlebar, Alt+F4, or tray Quit offers Cancel, Close to tray, and Quit app. Quit stops owned inference and embedding processes; hiding retains the session. The dialog warns when history is disabled or work is active.

### Additional model downloads

| Model              | Pinned quantization                             | Download |
| ------------------ | ----------------------------------------------- | -------- |
| Bonsai 2 4B        | Q2_0 (upstream-compatible; PQ2 requires a fork) | 1.21 GB  |
| LFM3 1.7B          | Q4_K_M                                          | 1.10 GB  |
| Phi-4 Mini 3.8B    | Q4_K_M                                          | 2.49 GB  |
| NeoHorse-1 4B      | Q4_K_M                                          | 2.71 GB  |
| Qwen3.8 Empero 4B  | Q4_K_M                                          | 2.78 GB  |
| K2 Horizon 3.7B    | Q4_K_M                                          | 3.16 GB  |
| Nemotron 3 Nano 4B | Q4_K_M                                          | 2.84 GB  |
| MiniCPM5 2B        | Q4_K_M                                          | 1.56 GB  |

Publisher repositories, immutable revisions, byte sizes, SHA-256 hashes, architecture, and license identifiers are in `models.json`. Headers were checked against llama.cpp b12977’s supported architecture list. These entries are text-only in Defrag AI; model cards may advertise additional capabilities that need separate adapters. Only download the models you choose. Individual answer quality and all GPU/model combinations are not exhaustively tested.

Research: [llama.cpp Vulkan backend](https://github.com/ggml-org/llama.cpp/tree/master/docs/backend), [Bonsai upstream compatibility](https://huggingface.co/prism-ml/Ternary-Bonsai-2-4B-gguf), [BGE embedding model](https://huggingface.co/ggml-org/bge-small-en-v1.5-Q8_0-GGUF), [Brave API](https://api-dashboard.search.brave.com/documentation/services/web-search), [MediaWiki search API](https://www.mediawiki.org/wiki/API:Search).
