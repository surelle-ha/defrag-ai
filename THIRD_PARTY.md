# Third-party components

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
