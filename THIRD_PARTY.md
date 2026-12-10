# Third-party components

- **Vue Bits TextType, SpotlightCard, PromptBar, and LatticeLoader**: Vue/TypeScript component source supplied by the user from [Vue Bits](https://vue-bits.dev/). Adapted for streamed Markdown, local model selection, real attachment/search actions, profile data, reduced motion, and the charcoal theme. The About screen includes a Vue Bits acknowledgement and link.
- **GSAP**: used by the supplied TextType component. Motion for Vue and Hugeicons are used by PromptBar. Dependency versions are recorded in `pnpm-lock.yaml`; their upstream license terms apply.

- **llama.cpp**: MIT. Official CPU runtime release [b12977](https://github.com/ggml-org/llama.cpp/releases/tag/b12977), archive SHA-256 `1c61e1b217253870cd32b1f8b066c8d9873776b30a3f26720f33468361dd78f8`. Its MIT license is downloaded to `src-tauri/runtime/LICENSE-llama.cpp` and included in packaged resources. The runtime archive’s `LICENSE-LLVM-OpenMP` is preserved and bundled with its OpenMP component.
- **Qwen3 models**: Apache-2.0, originally published by [Qwen on Hugging Face](https://huggingface.co/Qwen/Qwen3-0.6B), quantized by [Bartowski](https://huggingface.co/bartowski/Qwen_Qwen3-0.6B-GGUF). Weights are downloaded separately, not included in this repository or installer. See each source model card and license. Pinned files, repository revisions, and checksums are in `models.json`.
- **SmolLM2-360M-Instruct**: Apache-2.0. [Original model](https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct), [Bartowski quantization](https://huggingface.co/bartowski/SmolLM2-360M-Instruct-GGUF).
- **Qwen2.5-Coder-0.5B-Instruct**: Apache-2.0. [Original model](https://huggingface.co/Qwen/Qwen2.5-Coder-0.5B-Instruct), [Bartowski quantization](https://huggingface.co/bartowski/Qwen2.5-Coder-0.5B-Instruct-GGUF).
- **Llama-3.2-1B-Instruct**: [Llama 3.2 Community License and acceptable use policy](https://huggingface.co/meta-llama/Llama-3.2-1B-Instruct). [Bartowski quantization](https://huggingface.co/bartowski/Llama-3.2-1B-Instruct-GGUF). Model weights remain separate downloads.
- **Vue Bits ThoughtLine, SwipeToast, and Stepper**: component source supplied for this integration from [Vue Bits](https://vue-bits.dev/), with local compatibility adjustments. Hugeicons and Motion for Vue dependencies retain their upstream licenses.
- **Nuxt, Vue, Tauri, Tailwind CSS, Lucide, Anime.js, DOMPurify, marked** and other package/crate dependencies retain their upstream licenses. Dependency versions are recorded in `pnpm-lock.yaml` and `src-tauri/Cargo.lock`.

- **SmolVLM-256M-Instruct**: Apache-2.0. [Original model](https://huggingface.co/HuggingFaceTB/SmolVLM-256M-Instruct), [GGUF and vision adapter](https://huggingface.co/ggml-org/SmolVLM-256M-Instruct-GGUF). Model and adapter weights remain separate downloads.
- **Vue Bits BranchedMenu**: supplied component source from [Vue Bits](https://vue-bits.dev/) integrated as settings navigation. **PDF.js, Mammoth, sysinfo, Husky, and Commitlint** retain their upstream licenses.

- **KaTeX, marked-katex-extension, marked-highlight, and Highlight.js**: MIT; upstream licenses retained by the dependencies. KaTeX font assets retain their bundled license notices. Assets are served locally.

- **llama.cpp Vulkan runtime b12977**: MIT, official Windows x64 archive SHA-256 `7eb25d19b6279242eadcd6bca45a1ffb2660b7de7fe074014ae6e2dc739c511f`. Runtime licenses are bundled in `runtime-vulkan/`.
- **BGE small English v1.5 Q8**: MIT, [ggml-org model card](https://huggingface.co/ggml-org/bge-small-en-v1.5-Q8_0-GGUF); downloaded separately for local embeddings.
- **SQLite/rusqlite, base64, scraper** retain their upstream licenses.
- **Newton icon**: built-in image_gen adaptation of a [public-domain historical portrait](https://en.wikisource.org/wiki/File:GodfreyKneller-IsaacNewton-1689.jpg); see `docs/branding.md`.
- **Bonsai 2 · 4B**: `apache-2.0` according to the [publisher model card](https://huggingface.co/prism-ml/Ternary-Bonsai-2-4B-gguf). Weights are separate optional downloads; consult the publisher’s full terms. Exact files and revisions are pinned in `models.json`.
- **LFM3 · 1.7B**: `other` according to the [publisher model card](https://huggingface.co/LiquidAI/LFM3-1.7B-GGUF). Weights are separate optional downloads; consult the publisher’s full terms. Exact files and revisions are pinned in `models.json`.
- **Phi-4 Mini · 3.8B**: `mit` according to the [publisher model card](https://huggingface.co/unsloth/Phi-4-mini-instruct-GGUF). Weights are separate optional downloads; consult the publisher’s full terms. Exact files and revisions are pinned in `models.json`.
- **NeoHorse-1 · 4B**: `apache-2.0` according to the [publisher model card](https://huggingface.co/TokenRhythm/NeoHorse-1-4B-GGUF). Weights are separate optional downloads; consult the publisher’s full terms. Exact files and revisions are pinned in `models.json`.
- **Qwen3.8 Empero · 4B**: `apache-2.0` according to the [publisher model card](https://huggingface.co/empero-ai/Qwen3.8-4B-Distill-GGUF). Weights are separate optional downloads; consult the publisher’s full terms. Exact files and revisions are pinned in `models.json`.
- **K2 Horizon · 3.7B**: `apache-2.0` according to the [publisher model card](https://huggingface.co/IFM/K2-Horizon-3.7B-GGUF). Weights are separate optional downloads; consult the publisher’s full terms. Exact files and revisions are pinned in `models.json`.
- **Nemotron 3 Nano · 4B**: `other` according to the [publisher model card](https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Nano-4B-GGUF). Weights are separate optional downloads; consult the publisher’s full terms. Exact files and revisions are pinned in `models.json`.
- **MiniCPM5 · 2B**: `apache-2.0` according to the [publisher model card](https://huggingface.co/openbmb/MiniCPM5-2B-GGUF). Weights are separate optional downloads; consult the publisher’s full terms. Exact files and revisions are pinned in `models.json`.
