# Local agent research and implementation

Defrag AI 0.7 adds a bounded tool loop around existing Hugging Face GGUF inference. It does not retrain the model or make training data current.

## Protocol and runtime options

[llama.cpp function calling](https://github.com/ggml-org/llama.cpp/blob/master/docs/function-calling.md) supports native and generic tool formats with the appropriate Jinja/template configuration. Efficiency and model willingness vary. This release uses JSON-mode action selection, validates names/arguments, and dispatches a fixed tool allowlist across the mixed small-model catalog. Native `tool_calls` can later be added for a separately tested subset of models.

[Hugging Face secure execution guidance](https://huggingface.co/docs/smolagents/en/tutorials/secure_code_execution) describes interpreters and more isolated execution backends. Full Node/Python coding agents are possible, but need an explicit workspace, filesystem/network/process restrictions, process-tree cleanup, and OS/container isolation. Ordinary host execution would inherit the Windows user's access. This release instead embeds QuickJS for calculations and validation.

[rquickjs runtime controls](https://docs.rs/rquickjs/0.15.0/rquickjs/struct.Runtime.html) support memory/stack limits and interrupts. Each synchronous execution gets a new context, two seconds, 32 MB interpreter heap, bounded input/output, and only logging/assertion callbacks. No module loader or host filesystem/shell/network bindings are exposed. This is an interpreter boundary, not a guarantee against bugs in native dependencies. A failed assertion remains a failure even if code catches its exception. Passing checks apply to the supplied program, not the correctness of the overall task.

[Tauri capabilities](https://tauri.app/security/capabilities/) govern application API/IPC exposure; controller checks also gate tools before invocation. Generated Markdown stays sanitized. The tool interface accepts no arbitrary executable, file path, request headers, or URL-fetch operation. Agent mode requires a text model and user opt-in; public/Library access follows the corresponding composer switches.

## Current data and privacy

A host-clock snapshot is injected immediately before every model request, including normal replies, continuations, titles, and tool planning. Normal chat also includes the host IANA timezone. This uses the device clock rather than an independently verified time service.

Public search queries only the current user question. The planner cannot copy private tool output into a newly generated search query. Library searches remain local. Device information excludes hostname, account name, and storage paths.

[Open-Meteo](https://open-meteo.com/en/docs) supplies current modelled conditions and a three-day forecast. Only a city explicitly present in the question is resolved; fixed endpoints, coordinate checks, response-size limits, and network timeouts apply. Returned evidence includes resolved place, units, timezone, observation/forecast times, fetch timestamp, and source URL. Weather does not infer a location from memory. [Attribution and licensing](https://open-meteo.com/en/licence) are linked near displayed references; deployment operators must follow [provider terms](https://open-meteo.com/en/terms).

## Validation and limits

Runs allow 2, 4, or 6 sequential actions. Duplicate calls do not execute again. Activity displays tool inputs/results/errors rather than hidden reasoning. The final answer gets bounded evidence and the references actually included. Failed required JavaScript validation or entirely failed tool work produces an explicit failure response instead of a guessed validated result. Stop prevents subsequent actions; in-flight network requests can last until their timeout.

Early native tests showed the 0.6B model copying placeholders or incorrect expected values. The planning prompt now uses concrete code, variable-based checks, printed intermediate values, and deterministic planning temperature. Qwen 3 1.7B executed/checked 37 × 19 = 703, retrieved live named-city weather, and generated/changing topic titles. Model reliability remains a practical limit; the catalog has not been exhaustively benchmarked for agent use.

Automatic titles use a separate bounded JSON generation after the first successful reply and after two further user turns. They use recent excerpts, execute no output, preserve the previous title on failure/cancellation, and persist with remembered conversations. Internal planning/title usage is recorded separately from reply-request counts.
