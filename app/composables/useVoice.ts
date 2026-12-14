import { ref, watch, onMounted, onUnmounted } from 'vue'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { pcmWav, bytesBase64 } from '~/utils/audio'
export function useVoice() {
  const status = ref({
      ready: false,
      model: 'Whisper tiny · multilingual',
      supported: true,
      modelBytes: 77691713,
      storage: '',
    }),
    working = ref(false),
    recording = ref(false),
    transcribing = ref(false),
    error = ref(''),
    progress = ref(0),
    autoSend = ref(true),
    language = ref('auto'),
    transcript = ref('')
  let generation = 0
  let audio: AudioContext | undefined,
    source: MediaStreamAudioSourceNode | undefined,
    processor: ScriptProcessorNode | undefined,
    chunks: Float32Array[] = [],
    rate = 48000,
    length = 0,
    unlisten: UnlistenFn | undefined
  async function refresh() {
    if (isTauri()) status.value = await invoke('voice_status')
  }
  async function setup() {
    if (working.value) return
    working.value = true
    error.value = ''
    try {
      await invoke('voice_setup')
      await refresh()
    } catch (e) {
      error.value = String(e)
    } finally {
      working.value = false
    }
  }
  async function dispose() {
    processor?.disconnect()
    source?.disconnect()
    if (processor) processor.onaudioprocess = null
    await audio?.close().catch(() => {})
    audio = undefined
    processor = undefined
    source = undefined
    recording.value = false
  }
  async function begin(stream: MediaStream) {
    const token = ++generation
    await dispose()
    if (token !== generation) return
    chunks = []
    length = 0
    error.value = ''
    transcript.value = ''
    audio = new AudioContext()
    rate = audio.sampleRate
    source = audio.createMediaStreamSource(stream)
    processor = audio.createScriptProcessor(4096, 1, 1)
    processor.onaudioprocess = (event) => {
      if (length >= rate * 60) return
      const data = event.inputBuffer
        .getChannelData(0)
        .slice(0, Math.min(4096, Math.floor(rate * 60 - length)))
      chunks.push(data)
      length += data.length
    }
    source.connect(processor)
    processor.connect(audio.destination)
    await audio.resume()
    recording.value = true
  }
  async function stop(reason: string) {
    const token = ++generation
    const captured = chunks
    chunks = []
    await dispose()
    if (!['tap', 'release', 'key'].includes(reason)) return null
    error.value = ''
    const wav = pcmWav(captured, rate)
    if (!wav) {
      error.value = 'No speech captured. Try speaking closer to the microphone.'
      return null
    }
    transcribing.value = true
    try {
      const value = await invoke<string>('voice_transcribe', {
        data: bytesBase64(wav),
        language: language.value,
      })
      if (token !== generation) return null
      transcript.value = value
      return transcript.value || null
    } catch (e) {
      error.value = String(e)
      return null
    } finally {
      transcribing.value = false
    }
  }
  async function cancel() {
    generation++
    await dispose()
    chunks = []
    if (isTauri()) await invoke('voice_cancel')
  }
  onMounted(async () => {
    try {
      const saved = JSON.parse(localStorage.getItem('defrag.voice') || '{}')
      autoSend.value = saved.autoSend !== false
      language.value = ['auto', 'en', 'tl', 'es', 'fr', 'de', 'ja', 'zh', 'ko', 'hi'].includes(
        saved.language,
      )
        ? saved.language
        : 'auto'
      await refresh()
      if (isTauri())
        unlisten = await listen<{ received: number; total: number }>('voice-progress', (e) => {
          progress.value = Math.round((e.payload.received / Math.max(1, e.payload.total)) * 100)
        })
    } catch (e) {
      error.value = String(e)
    }
  })
  watch([autoSend, language], () =>
    localStorage.setItem(
      'defrag.voice',
      JSON.stringify({ autoSend: autoSend.value, language: language.value }),
    ),
  )
  onUnmounted(() => {
    unlisten?.()
    void cancel()
  })
  return {
    status,
    working,
    recording,
    transcribing,
    error,
    progress,
    autoSend,
    language,
    transcript,
    setup,
    refresh,
    begin,
    stop,
    cancel,
  }
}
