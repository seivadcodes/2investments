import { HeadTTS, HeadTTSAudioData, HeadTTSMessage } from '@met4citizen/headtts'
import { BuiltLineTimeline, TimelineEvent, buildLineTimeline } from './animationEngine'
import { VisemeKey } from './types'

export interface KokoroVoiceOption {
  id: string
  label: string
  accent: 'US' | 'UK'
  gender: 'male' | 'female'
}

export const KOKORO_VOICES: KokoroVoiceOption[] = [
  { id: 'bf_emma', label: 'Emma (British Female)', accent: 'UK', gender: 'female' },
  { id: 'bf_isabella', label: 'Isabella (British Female)', accent: 'UK', gender: 'female' },
  { id: 'bf_alice', label: 'Alice (British Female)', accent: 'UK', gender: 'female' },
  { id: 'bf_lily', label: 'Lily (British Female)', accent: 'UK', gender: 'female' },
  { id: 'af_bella', label: 'Bella (US Female)', accent: 'US', gender: 'female' },
  { id: 'af_heart', label: 'Heart (US Female)', accent: 'US', gender: 'female' },
  { id: 'af_sarah', label: 'Sarah (US Female)', accent: 'US', gender: 'female' },
  { id: 'af_nova', label: 'Nova (US Female)', accent: 'US', gender: 'female' },
  { id: 'am_michael', label: 'Michael (US Male)', accent: 'US', gender: 'male' },
  { id: 'am_fenrir', label: 'Fenrir (US Male)', accent: 'US', gender: 'male' },
  { id: 'am_adam', label: 'Adam (US Male)', accent: 'US', gender: 'male' },
  { id: 'am_eric', label: 'Eric (US Male)', accent: 'US', gender: 'male' },
  { id: 'bm_george', label: 'George (British Male)', accent: 'UK', gender: 'male' },
  { id: 'bm_daniel', label: 'Daniel (British Male)', accent: 'UK', gender: 'male' },
]

export const DEFAULT_KOKORO_CAST: Record<string, string> = {
  auntie: 'bf_emma',
  alex: 'am_michael',
  maya: 'af_bella',
}

export interface NeuralClip {
  buffer: AudioBuffer
  timeline: BuiltLineTimeline
  words: string[]
}

function mapOculusViseme(oculus: string): { key: VisemeKey; isVowel: boolean } {
  switch (oculus) {
    case 'aa':
      return { key: 'AA', isVowel: true }
    case 'E':
    case 'I':
      return { key: 'EE', isVowel: true }
    case 'O':
    case 'U':
      return { key: 'OO', isVowel: true }
    case 'PP':
      return { key: 'BMP', isVowel: false }
    case 'FF':
      return { key: 'FV', isVowel: false }
    case 'TH':
    case 'DD':
    case 'nn':
    case 'RR':
      return { key: 'TH', isVowel: false }
    case 'CH':
    case 'SS':
    case 'kk':
      return { key: 'CH', isVowel: false }
    case 'sil':
    default:
      return { key: 'sil', isVowel: false }
  }
}

function buildTimelineFromHeadTTS(
  data: HeadTTSAudioData,
  fallbackText: string,
  durationSec: number
): BuiltLineTimeline {
  const words =
    data.words && data.words.length > 0 ? data.words : fallbackText.split(/\s+/).filter(Boolean)
  const wtimesSec = (data.wtimes ?? []).map((ms) => ms / 1000)

  if (!data.visemes || !data.vtimes || data.visemes.length === 0) {
    return buildLineTimeline(fallbackText)
  }

  const events: TimelineEvent[] = []
  const count = Math.min(data.visemes.length, data.vtimes.length)

  for (let i = 0; i < count; i++) {
    const startSec = data.vtimes[i] / 1000
    const durMs = data.vdurations?.[i] ?? 85
    const endSec = Math.max(startSec + 0.02, startSec + durMs / 1000)
    const mapped = mapOculusViseme(data.visemes[i])

    let wordIdx = 0
    for (let w = 0; w < wtimesSec.length; w++) {
      if (startSec >= wtimesSec[w] - 0.02) {
        wordIdx = w
      } else {
        break
      }
    }

    events.push({
      start: startSec,
      end: endSec,
      viseme: mapped.key,
      wordIdx: Math.min(Math.max(0, words.length - 1), wordIdx),
      isStressedVowel: mapped.isVowel && durMs >= 75,
    })
  }

  return {
    words,
    wordStartTimes: wtimesSec.length > 0 ? wtimesSec : buildLineTimeline(fallbackText).wordStartTimes,
    events,
    totalDuration: durationSec,
  }
}

function concatAudioBuffers(ctx: AudioContext, buffers: AudioBuffer[]): AudioBuffer {
  if (buffers.length === 1) return buffers[0]
  const sampleRate = buffers[0].sampleRate
  const numChannels = buffers[0].numberOfChannels
  const totalLength = buffers.reduce((sum, b) => sum + b.length, 0)
  const merged = ctx.createBuffer(numChannels, totalLength, sampleRate)

  for (let ch = 0; ch < numChannels; ch++) {
    const out = merged.getChannelData(ch)
    let offset = 0
    for (const buf of buffers) {
      const channelData = buf.getChannelData(Math.min(ch, buf.numberOfChannels - 1))
      out.set(channelData, offset)
      offset += buf.length
    }
  }
  return merged
}

export class NeuralVoiceEngine {
  private headtts: HeadTTS | null = null
  private audioCtx: AudioContext | null = null
  private activeSource: AudioBufferSourceNode | null = null
  private initPromise: Promise<void> | null = null
  private synthLock: Promise<unknown> = Promise.resolve()
  private cache = new Map<string, NeuralClip>()
  public isReady = false

  public getAudioContext(): AudioContext {
    if (!this.audioCtx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      this.audioCtx = new Ctx()
    }
    if (this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume()
    }
    return this.audioCtx
  }

  public async init(
    preloadVoices: string[],
    onStatus?: (msg: string) => void
  ): Promise<void> {
    if (this.isReady) return
    if (this.initPromise) return this.initPromise

    this.initPromise = (async () => {
      const audioCtx = this.getAudioContext()
      onStatus?.('Loading Kokoro neural voice model (cached after first load)…')

      const tts = new HeadTTS({
        endpoints: ['webgpu', 'wasm'],
        languages: ['en-us'], // HeadTTS only ships en-us (used for both US & UK voices)
        voices: Array.from(new Set(preloadVoices)),
        audioCtx,
        workerModule:
          'https://cdn.jsdelivr.net/npm/@met4citizen/headtts@1.4/modules/worker-tts.mjs',
        dictionaryURL:
          'https://cdn.jsdelivr.net/npm/@met4citizen/headtts@1.4/dictionaries/',
        defaultLanguage: 'en-us',
        defaultAudioEncoding: 'wav',
      })

      await tts.connect(undefined, (ev) => {
        if (ev && ev.lengthComputable && ev.total > 0) {
          const pct = Math.min(100, Math.round((ev.loaded / ev.total) * 100))
          onStatus?.(`Loading Kokoro neural model… ${pct}%`)
        }
      })

      this.headtts = tts
      this.isReady = true
      onStatus?.('Kokoro neural voices ready')
    })()

    try {
      await this.initPromise
    } catch (err) {
      this.initPromise = null
      throw err
    }
  }

  public synthesize(text: string, voiceId: string, speed = 1.0): Promise<NeuralClip> {
    const cacheKey = `${voiceId}|${speed.toFixed(2)}|${text}`
    const cached = this.cache.get(cacheKey)
    if (cached) return Promise.resolve(cached)

    const task = this.synthLock.then(async () => {
      const again = this.cache.get(cacheKey)
      if (again) return again

      if (!this.headtts || !this.isReady) {
        throw new Error('NeuralVoiceEngine not initialized')
      }

      const ctx = this.getAudioContext()

      this.headtts.setup({
        voice: voiceId,
        language: 'en-us',
        speed,
        audioEncoding: 'wav',
      })

      const messages: HeadTTSMessage[] = await this.headtts.synthesize({ input: text })
      const errorMsg = messages.find((m) => m.type === 'error')
      const audioMsgs = messages.filter((m) => m.type === 'audio')

      if (audioMsgs.length === 0) {
        const detail = errorMsg ? JSON.stringify(errorMsg.data) : 'no audio frames'
        throw new Error(`HeadTTS synthesis error: ${detail}`)
      }

      const buffers: AudioBuffer[] = []
      const mergedWords: string[] = []
      const mergedWtimes: number[] = []
      const mergedVisemes: string[] = []
      const mergedVtimes: number[] = []
      const mergedVdurations: number[] = []
      let offsetMs = 0

      for (const msg of audioMsgs) {
        const d = msg.data as HeadTTSAudioData
        let buf: AudioBuffer
        if (d.audio instanceof AudioBuffer) {
          buf = d.audio
        } else if (d.audio instanceof ArrayBuffer) {
          buf = await ctx.decodeAudioData(d.audio.slice(0))
        } else {
          continue
        }

        buffers.push(buf)

        if (d.words && d.wtimes) {
          for (let i = 0; i < d.words.length; i++) {
            mergedWords.push(d.words[i])
            mergedWtimes.push((d.wtimes[i] ?? 0) + offsetMs)
          }
        }
        if (d.visemes && d.vtimes) {
          for (let i = 0; i < d.visemes.length; i++) {
            mergedVisemes.push(d.visemes[i])
            mergedVtimes.push((d.vtimes[i] ?? 0) + offsetMs)
            mergedVdurations.push(d.vdurations?.[i] ?? 85)
          }
        }

        offsetMs += buf.duration * 1000
      }

      if (buffers.length === 0) {
        throw new Error('Could not decode HeadTTS audio')
      }

      const fullBuffer = concatAudioBuffers(ctx, buffers)
      const timeline = buildTimelineFromHeadTTS(
        {
          audio: fullBuffer,
          words: mergedWords,
          wtimes: mergedWtimes,
          visemes: mergedVisemes,
          vtimes: mergedVtimes,
          vdurations: mergedVdurations,
        },
        text,
        fullBuffer.duration
      )

      const clip: NeuralClip = {
        buffer: fullBuffer,
        timeline,
        words: timeline.words,
      }

      this.cache.set(cacheKey, clip)
      return clip
    })

    this.synthLock = task.catch(() => undefined)
    return task
  }

  public playClip(
    clip: NeuralClip,
    onStart: (audioStartTime: number) => void,
    onEnded: () => void
  ): void {
    this.stop()
    const ctx = this.getAudioContext()
    const source = ctx.createBufferSource()
    source.buffer = clip.buffer
    source.connect(ctx.destination)
    this.activeSource = source

    source.onended = () => {
      if (this.activeSource === source) {
        this.activeSource = null
        onEnded()
      }
    }

    const startAt = ctx.currentTime + 0.02
    source.start(startAt)
    onStart(startAt)
  }

  public getCurrentAudioTime(): number {
    return this.audioCtx ? this.audioCtx.currentTime : 0
  }

  public stop(): void {
    if (this.activeSource) {
      const src = this.activeSource
      this.activeSource = null
      src.onended = null
      try {
        src.stop()
      } catch {
        // Ignore if already stopped
      }
    }
  }

  public dispose(): void {
    this.stop()
    this.headtts?.clear()
    if (this.audioCtx) {
      void this.audioCtx.close()
      this.audioCtx = null
    }
    this.cache.clear()
  }
}