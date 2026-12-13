# Defrag AI 0.9.2 verification — 13 December 2026

- Frontend: 73 tests passed. Rust: 31 tests passed. Release metadata: five tests passed.
- Dedicated native Qwen3 4B profile: six checks passed, with no renderer errors.
- Model-selected search criteria found both CMake and Elixir fixtures, then an arbitrary custom marker, without adding project definitions to app code.
- Personal recall used profile context without executing a program. Actual Python SHA256 output appeared in a labeled quote annotation and its copy button worked.
- Denied execution produced an app notice separate from the model reply; saved history retained annotation provenance after reload.
- Schema order is tested through native IPC serialization. Generic search was also executed against a Unicode Python fixture with model-selected exclusions and a junction outside the search scope.
- Evidence: `work/agent-generality-ordered-smoke/results.json` and screenshots. These fixtures use isolated storage and do not seed normal user conversations.
- Smaller models can still select poor criteria or malformed plans. These checks verify the general interface and the tested model, not exhaustive discovery or every model's reliability.

# Defrag AI 0.9.1 verification — 13 December 2026

Pulled `origin/main` through `9b68d71` before making these updates.

- Frontend: **74 tests passed**, including actual read-only Python discovery with Unicode paths, cache exclusions and a junction pointing outside the scan scope. Type checking, Prettier and Git whitespace checks passed.
- Native Rust: **30 tests passed**, including single-use approval, scoped session grants, revocation, blocking and clearing permissions on shutdown.
- Dedicated native UI profile: **7 checks passed** (`scripts/smoke-agent-routing.mjs`). Profile recall and knowledge questions used no code; missing hash input prompted a clarification; project discovery selected Python; real SHA-256 bytes were shown unchanged; session approval was reused, revoked and blocked; Library supplied a real inline citation and inspectable source card. No renderer errors occurred.
- The PC-wide Rust-project request executed a reviewed read-only Python scan. It visited **20,149 folders**, detected **36 matching markers**, and displayed a bounded set while reporting omitted matches, **249 skipped folders**, and a partial result at the eight-second budget. The repository's actual Cargo marker was among the results. This is evidence of discovery, not an exhaustive inventory of the PC.
- Project scanning uses real markers and prioritizes workspace folders before accessible local drives. It skips cache/system folders and reparse points, bounds output, and reports incomplete coverage. Generic host programs retain their 10-second process limit; session permissions remain memory-only and revocable.
- UI evidence: `work/agent-routing-smoke/permission-drawer.png`, `chat-light.png`, `library-reference.png`, and `pc-scan.png`. Test output and local paths remain in ignored test artifacts.

Installer target: `src-tauri/target/release/bundle/nsis/Defrag AI_0.9.1_x64-setup.exe`. The existing model downloads and regular app history are separate from the dedicated test profile.

# Defrag AI 0.9.0 verification

- **63 frontend tests**, Nuxt typecheck/formatting, and **28 Rust tests** passed. File workspace cases cover scoped folder grants, permission revocation, canonical path boundaries, stale reads/preview conflicts, create-only races, original backups, exact patching, ambiguous matches, UTF-16 preservation, binary/size restrictions, expiring IDs and contiguous paginated line ranges. Parser tests cover file-tool naming/casing normalization and deny unsupported deletion tools.
- **6 native file-workspace checks** passed using a dedicated WebView profile and Qwen 3 1.7B: folder access/cancellation/revocation; native read/list/create/edit outside Desktop; original backup verification; concurrent-change rejection; an actual model-selected file read followed by a reviewed edit; cancelling a later proposed edit; Settings folder management; and preservation of installed model/Library IDs. No renderer errors occurred and capture affinity remained **0x11**.
- The actual agent read a Markdown fixture in a project folder, reported its `Color: red` entry, then used the returned native read ID to replace `Color: red` with `Color: blue`. `Keep: unchanged` and all other content stayed intact. The saved bytes and original backup matched their expected contents. Cancelling a proposed purple revision left the blue version unchanged. All test source files were owned fixtures and were removed by exact path.
- Early testing found the small model returning unsupported tool names from a longer catalog. The planner now gives a shorter stage-specific instruction, with the actual read ID in the edit stage. Metadata precedes excerpt text so bounded planner evidence retains the read ID. Unknown tools stay blocked and saves require a fresh read, reviewed immutable preview and verified receipt.

- The final **0.9.0 NSIS package was installed** and all six checks passed against the installed executable. The folder-boundary check additionally created an NTFS junction to an unapproved sibling location and confirmed that reading through it was refused, then removed only the owned junction. The installed payload matches the final release build apart from the expected Tauri NSIS marker. Test app/debugger processes exited before the normal profile was relaunched.

## Earlier 0.8.1 verification

- **57 frontend tests**, Nuxt typecheck, formatting checks, and **21 Rust tests** passed. Desktop cases cover natural-language intent, rejecting simulated JavaScript writes, mixed-success completion guards, cancellation, repeated failed calls, filename traversal/device restrictions, byte-for-byte read-back, explicit-name collision errors, unnamed-file numbered previews, expiry and create-only races.
- **5 native Desktop checks** passed in a dedicated WebView profile: actual Windows Desktop resolution; cancelling previews without a write; real UTF-8/Unicode file creation and read-back; collision and one-use ID enforcement; exact-prompt recovery despite an earlier assistant refusal; UI cancellation; unchanged Library/model IDs and capture affinity **0x11**; and no renderer errors.
- The exact prompt `can you try to write something in txt file in my desktop` selected `desktop_write` without a programming language and created `defrag-note.txt` containing `Hello from Defrag AI.`. The native receipt verified **21 bytes** and returned a SHA-256 hash. The final response uses that receipt directly, avoiding another model pass that could contradict the successful action. The demonstration file was retained; uniquely named native/cancellation fixtures were removed or never created.

- The final **0.8.1 NSIS package was installed** and all five checks passed again against the installed executable. The exact prompt encountered the demonstration file from development, selected a numbered free filename before review, and verified the newly saved file. The installed payload matches the final build apart from Tauri's expected NSIS bundle marker. The test debugger exited before normal-profile relaunch.

## Earlier 0.8.0 verification

- **52 frontend tests**, Nuxt typecheck, formatting checks, and **19 Rust tests** passed. Runtime cases cover explicit-language detection, rejection before substituted execution, unavailable languages, cancelled approvals, one-use approval IDs, real native assertions, timeout/cancellation, bounded output, and descendant cleanup after the parent exits.
- **7 native runtime checks** passed with a dedicated WebView profile and Qwen 3 1.7B: detected Python/Rust/Node; blocked unapproved/cancelled/reused IDs; computed **37 × 19 = 703** in all three runtimes; reported failed assertions with nonzero exits; stopped a running Python loop; verified every Settings branch/item has an icon; and exercised actual model-generated Rust through the review dialog plus Python approval cancellation. No renderer errors occurred. Existing Library document and model IDs were preserved.
- The exact user prompt `Use Rust and assert to compute 37 * 19. Give the validated result.` produced a standalone Rust program containing `assert_eq!`, compiled successfully, printed **703**, and used that result in its answer. Repeated identical successful programs now finish using existing evidence instead of generating redundant activity errors or another review.
- This device has **Python 3.15.2**, **Rust 1.100.1**, **Node.js 26.14.0**, and Microsoft C++/SDK prerequisites installed. Defrag resolves rustup's compiler and the installed MSVC linker environment automatically. Host execution is opt-in per program with full Windows-user access, not a sandbox. Host assertion counts are not fabricated; traces contain actual compiler/program exit status and output.

- The final **0.8.0 NSIS package was installed** and all seven checks passed against the installed executable, including five immediate cancellation attempts around the approval handoff. The installed payload matches the final build apart from Tauri's expected NSIS bundle marker. Capture affinity remained **0x11**. Test processes/debugger exited before the normal profile was relaunched. An initial installed-model attempt hit the low-memory guard; the complete retry passed after available memory recovered, without closing unrelated apps.

## Earlier 0.7.0 verification

- **46 frontend tests**, Nuxt typecheck, and **16 Rust tests** passed. Additional cases cover tool-name/argument checks, permission gates, repeated-call budgets, cancellation, validation failure handling, title parsing/scheduling, and fresh clocks.
- **7 native agent checks** passed with a dedicated WebView profile and Qwen 3 1.7B: actual JavaScript calculations/assertions, failed checks that remain failed after being caught, a two-second infinite-loop interrupt, limited host information, model-selected computation, dynamic titles, offline time awareness, live weather, runtime-off enforcement, Stop, and 760×560 layout. Existing models and Library IDs were preserved; no renderer errors occurred.
- The selected model generated JavaScript for **37 × 19**, executed it in QuickJS, checked the real result **703**, and used that value in its reply. These are executed assertion counts, not a claim of general model correctness. The 0.6B model produced invalid plans/checks in earlier exploration; model capability remains a limit.
- The initial automatic topic title changed from a JavaScript calculation topic to **Woodland bird photography planning** after two further user turns and survived reload. Title generation failures/cancellation preserve the previous title.
- With Agent and Web off, the model returned the native clock's current local date and UTC offset. The clock snapshot includes separate local/UTC timestamps and weekday; it is refreshed for every model request.
- With Web enabled, the model selected live Tokyo weather, received current Open-Meteo data, and displayed a source with fetch timestamp and provider. No weather API key or saved/private location was used. Broad search still uses the configured provider; Brave requires its own user key.
- JavaScript has no Node/Python imports, filesystem, process, or network bindings. Native limits are 32 MB interpreter heap, a 256 KB stack, two seconds, 16 KB code, and bounded output. Tool evidence stays in test-profile history/usage. QuickJS/rquickjs licenses are bundled.
- The final **0.7.0 NSIS package was installed**, both runtime license files were present, and all seven native checks passed again against the installed executable. The installed payload matched the final build apart from Tauri's expected NSIS bundle marker. Test processes/debugger exited before the normal profile was restored.

## Earlier 0.6.0 verification

- **39 frontend unit tests**, Nuxt typecheck, and **12 Rust unit tests** passed. The continuation test streams both automatic passes, injects a late previous-pass chunk, and then manually continues the same reply; no duplicate chunk or extra assistant bubble remains.
- **7 native checks** passed using a dedicated WebView profile: separate four-step onboarding, message/edit/control geometry, preparation timer and session-bin alignment, one Profile SpotlightCard, physical Markdown notebook persistence and automatic identity updates, RAG retrieval modes, installed-model deletion confirmation/cancellation, and a real long answer. No renderer errors occurred.
- The real local model produced **3,523 completion tokens** in the final long-answer check, exceeding the previous 1,024-token cap without the old appended notice. An earlier run produced 1,827 tokens. Normal output is now estimated from available context, up to 8,192 tokens per pass; finite model context and model-chosen stopping still apply.
- The Library fixture returned **3 passages** in closest mode and **28 references** in threshold mode, within the requested context budget. This result includes the existing index; no original document names or excerpts are recorded here. Threshold settings survived reload. All preexisting document IDs were preserved and the fixture was removed.
- The notebook’s real `memory.md` content matched the editor. Updating the user’s name preserved an unrelated project section, replaced the previous recognized name, and survived reload. The notebook and usage database stayed inside the test profile.
- Browser geometry checks additionally placed the blinking cursor after the last prose/code glyph, confirmed code-copy hover visibility without header padding, and checked the same chat/Profile surfaces. Native tests cancelled deletion of an installed model; Rust tests actually removed only temporary owned weight/verification/partial files and preserved unrelated/shared files.
- Production frontend generation and Windows packaging passed. Test processes/debuggers were closed before installing and relaunching the normal profile. Two older orphaned inference processes with no live Defrag parent were stopped during restart.
- The installed final package was rechecked for version 0.6.0, capture affinity 0x11, one Profile card, persisted notebook content, and a real streamed reply. The test app exited cleanly; normal-profile launch has no remote debugger.

## Earlier 0.5.0 verification

- **34 frontend unit tests**, Nuxt typecheck, production generation, and **9 Rust unit tests** passed. Formatting, Rust formatting, and Git whitespace checks passed.
- **6 native integration checks** passed against the production Windows executable: full-width topbar and horizontal Library/Settings controls; compact prompt alignment; search navigation across saved chat versions; models, memories, API-key settings and shortcuts; indexed document passages and Library navigation; a real local response; and the smaller window with sidebar collapse.
- The centered search field and **Ctrl K** open global search. Opening a message result selected the correct saved version and highlighted the matching message. Model and memory results focused their corresponding Settings rows.
- SQLite FTS5 migration indexed preexisting passages in the Rust fixture. Prefix terms, multiword matching, Unicode substring fallback, updates, deletion, and repeated initialization passed. The native fixture returned its body-only keyword, page provenance, and preview; deleting it removed its search result. Keyword lookup did not start the embedding server or generate tokens.
- The native test preserved all preexisting Library document IDs and removed only its uniquely named fixture. Test history, memories, and usage stayed in a dedicated WebView profile. No renderer errors occurred, and the test app/debugger exited before installation.
- The Windows NSIS installer was built for **0.5.0**. Capture affinity was **0x11** during native verification. The normal user profile was relaunched after installation.

## Earlier 0.4.0 verification

- **30 frontend unit tests**, Nuxt typecheck, production generation, and **8 Rust unit tests** passed.
- **6 native Vue Bits checks** passed: the real model picker moved into PromptBar; short questions displayed LatticeLoader; TextType revealed the streamed reply and flushed the final snapshot; code/Markdown remained intact; source switches and an actual attachment chooser worked; and Stop, profile editing, persistence, aggregate counts, About credits, and compact layout were exercised.
- The first fixture reply reported **11 completion tokens and 143 prompt tokens** directly from llama.cpp. Reloads and usage refreshes did not duplicate them. Deleting the fixture chat preserved aggregate counts. An interrupted request was marked as missing final token telemetry instead of estimating it from text length.
- A zero-cloud-energy scenario produced a negative avoided-CO₂e result and displayed the higher-local-impact explanation. Inputs, reset controls, formulas, and the cloud baseline source are visible in Profile. These are estimates, not metered energy or measured carbon savings.
- The dedicated test WebView profile received its own `usage.sqlite`; the normal user usage database was absent before the final normal-profile launch. Fixture activity did not pollute normal-profile statistics. The test app was shut down before detaching the debugger.
- Browser layout checks covered the charcoal SpotlightCard profile, composer, code-copy controls, credit text, and reduced-motion layout at 1120×780 and 760×560.

## Earlier 0.3.0 verification

Built and installed the Windows NSIS package and relaunched the normal user profile. Native tests used separate WebView profiles; test document cleanup targeted only the fixture IDs. Existing Library documents were retained. Test profiles and raw retrieval results stay in gitignored `work/`.

- Frontend: **27 unit tests passed**, Nuxt typecheck and production generation passed.
- Rust: **7 unit tests passed**, including pinned asset validation, fragmented Unicode inference streams, dense Unicode passage boundaries, and reference URL restrictions.
- Formatting, Rust formatting, and Git whitespace checks passed.
- **8 native integration checks passed** for model options, verified embedding setup, copied documents and vector retrieval, grounded answers and reference cards, edited conversation versions after reload, CPU/Vulkan inference, opt-in live Wikipedia search, confirmations, reindexing, and vector deletion.
- Installed package additionally ingested PDF and DOCX fixtures, retained PDF page provenance, indexed dense Japanese text within the embedding model’s input budget, and exercised code-copy controls with the original code text.
- Installed **Bonsai 2 4B Q2_0** passed SHA-256 verification and generated a correct local first-law explanation, measured at about **8.5 tokens/sec**. Other new entries have verified publisher metadata, immutable download pins, and supported GGUF architecture headers; their full weights were not all downloaded or exhaustively tested.
- Windows large taskbar icon and owned shortcuts point at the new Newton portrait. The application ID is preserved. Capture affinity was **0x11** on the visible window.
- Native close requests while minimized and hidden opened the confirmation. Close to tray hid the actual Tauri window; Cancel restored the session; full Quit exited the test process and its owned inference processes. Tests identify the main window by its Tauri class and process ID because Windows keeps visible helper windows after the main window hides.

Hardware: Intel Core i5-13420H, 16 GB RAM, Intel UHD Graphics detected through Vulkan. Indicative single-prompt measurements, not a controlled benchmark:

| Model      | CPU, 6 threads  | Vulkan, 16 layers / 6 CPU threads |
| ---------- | --------------- | --------------------------------- |
| Qwen3 0.6B | 40.1 tokens/sec | 28.9 tokens/sec                   |
| Qwen3 1.7B | 16.6 tokens/sec | 13.1 tokens/sec                   |

CPU was retained on this machine. Vulkan remains selectable. Rates vary with prompt, model, load, driver, and layer count; no clock or voltage settings were changed. Brave provider code is implemented but a paid/key-backed request was not made without a user API key. Wikipedia search was tested live. BGE small English is optimized for English retrieval; successful Unicode ingestion does not imply multilingual search quality.

## Earlier release verification

### Defrag AI 0.2.0 — 10 December 2026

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
