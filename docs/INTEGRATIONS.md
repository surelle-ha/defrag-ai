# Connections, documents, voice and updates

## MCP

Open Settings → MCP connections. Add a stdio command with a JSON argument array, or a Streamable HTTP URL. Use HTTPS for remote services; local HTTP is accepted only on loopback. Connect explicitly to launch the program or contact the endpoint. Supply optional environment variables or a bearer token in the connection form; these are not persisted. Avoid putting secrets in program arguments or endpoint URLs, which are saved as configuration in `mcp.json`.

The client uses the [official Rust MCP SDK](https://github.com/modelcontextprotocol/rust-sdk). It negotiates the protocol and supports stdio plus JSON/SSE Streamable HTTP responses. The agent receives a bounded catalog excerpt and can search the connected catalog for complete argument schemas. No predefined operation catalog chooses server tools. Tool results are quoted evidence and do not grant permissions. Calls have a one-use review, a five-minute review lifetime, a 60-second timeout and bounded output. Stop sends cancellation; a remote server may already have made changes, so inspect state before retrying. Reconnect resets session approvals. Local programs use a cleaned environment plus explicitly supplied session values. Windows Job Objects contain their process trees for cleanup, not access isolation.

Authentication currently supports session bearer tokens and configured local program environments. OAuth login, roots, sampling, elicitation, server prompts and resource browsing are not advertised or implemented. Tool catalogs are bounded to 128 tools / 512 KB per server; discovery returns bounded results and requests a narrower query if necessary. Small models may select incorrect tools or arguments despite receiving their schemas.

## Library viewers

Original bytes are copied under the app's `library/originals` directory using UUID filenames. A viewer command accepts only an existing document ID, resolves the stored extension, checks the canonical storage boundary and reads at most 20 MB. It does not accept arbitrary paths. Deletion removes the copy and its index, preserving the user's original.

PDF uses PDF.js; Word uses docx-preview inside a script-disabled iframe. External network content is blocked by CSP. Spreadsheet and presentation XML is read locally through zip.js, with expanded archive/part limits and external relationships excluded. Cells are text, formula results are cached values, and no macros or formulas run. Spreadsheet preview and indexing cover up to 50 sheets, 1,000 rows and 100 columns per sheet; presentations cover up to 200 slides and show text plus embedded raster images. Layout, animations and charts are not reproduced for presentations. Older binary DOC/XLS/PPT formats are not supported. Scanned PDFs require OCR before search indexing.

## Voice

Settings → Voice input downloads the multilingual Whisper tiny weights (77,691,713 bytes) and whisper.cpp Windows x64 CPU build b5907 (9,168,428-byte archive). Both are SHA-256 pinned. Licenses are bundled under `licenses/`. The recording control is adapted from the supplied Vue Bits VoicePill source; its waveform uses the actual microphone stream. Audio is captured as mono PCM, resampled to 16 kHz and passed to the native recognizer as a bounded WAV. A fresh temporary directory contains each recording; known files are removed after execution and interrupted directories are swept on startup. Transcription uses the existing Windows process-tree limits with a 120-second deadline.

Recordings are limited to 60 seconds. Escape, sliding to cancel, pointer cancellation, loss of focus, changing chats and opening workspace modals discard recording rather than send it. Cancelled transcription responses are discarded even if the native process has just completed. Silence and very short captures are rejected before inference. Tiny is a small recognizer and can mishear speech, especially in noise. Review-before-send is available. Auto-send submits the actual transcript to the existing chat flow; its enabled tools or remote connections can then process the message. Audio capture and transcription are separate modules so a future streaming engine can replace the recorded-dictation path.

## Updates

The installed app checks the repository's public `releases/latest` redirect rather than GitHub's rate-limited API. Stable versions are compared numerically. Users can disable startup/six-hour checks or check manually in About. A confirmation authorizes download, checksum verification and running the per-user NSIS installer with passive update/relaunch flags. Only the installer selected from the pinned repository/version is accepted; its checksum is rechecked immediately before launch. Test identifiers and debug builds cannot install updates.

This flow verifies the release checksum over HTTPS; it is not Tauri's detached-signature updater plugin and depends on the repository publisher's account security. Installer updates preserve app-local data through the existing per-user installer. Models and Library content are separate from the application executable.

## Impact

The previous aggregate comparison used a median cost for every cloud reply. The [published OpenAI July 2026 study](https://openai.com/index/how-much-water-and-electricity-does-ai-use/) reports 0.33 Wh median, 2.9 Wh average and 2.7 Wh at the 90th percentile. The average is the default aggregate scenario, with alternatives and custom values exposed. Only unchanged legacy defaults migrate; custom assumptions remain intact.

Local energy is recorded model-request wall time × assumed additional AI watts ÷ 3,600. It includes internal inference and loading, not a power-meter reading. Cloud energy is tracked query turns × selected Wh/query. Request IDs group the agent/reply/compaction passes of a turn, excluding imported historical messages and standalone background memory/title requests from query counts. This is an approximate workload comparison; regeneration/continuation grouping follows the app's request IDs. Grid assumptions convert Wh to grams CO₂e. Downloads, external tools, transcription, indexing, idle power, training and manufacturing are not fully metered, and neither scenario is guaranteed to have lower emissions.

## Verification

`scripts/smoke-integrations.mjs` requires the dedicated `com.defragai.featuretest` app. It uses real local stdio/HTTP MCP fixtures, real Library indexing/viewing and a public-domain prerecorded speech fixture. `scripts/smoke-voice-ui.mjs` supplies synthetic microphone audio from that fixture, testing dictation, cancellation and automatic send without capturing hardware audio. Test profile data is isolated from the normal app.
