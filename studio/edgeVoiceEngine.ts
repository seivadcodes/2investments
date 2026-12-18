import {
  BuiltLineTimeline,
  TimelineEvent,
  analyzeWordPhonemes,
  buildLineTimeline,
} from './animationEngine'

export interface EdgeVoiceOption {
  id: string
  label: string
  region: string
  gender: 'male' | 'female'
}

export const EDGE_VOICES: EdgeVoiceOption[] = [
  // Newer MultilingualNeural voices — significantly more natural & conversational
  { id: 'en-US-BrianMultilingualNeural', label: 'Brian Multilingual (US Male - Natural)', region: 'US', gender: 'male' },
  { id: 'en-US-AndrewMultilingualNeural', label: 'Andrew Multilingual (US Male - Natural)', region: 'US', gender: 'male' },
  { id: 'en-US-EmmaMultilingualNeural', label: 'Emma Multilingual (US Female - Natural)', region: 'US', gender: 'female' },
  { id: 'en-US-AvaMultilingualNeural', label: 'Ava Multilingual (US Female - Natural)', region: 'US', gender: 'female' },
  // Regional & standard Neural voices
  { id: 'en-KE-AsiliaNeural', label: 'Asilia (Kenya Female)', region: 'KE', gender: 'female' },
  { id: 'en-KE-ChilembaNeural', label: 'Chilemba (Kenya Male)', region: 'KE', gender: 'male' },
  { id: 'en-TZ-ImaniNeural', label: 'Imani (Tanzania Female)', region: 'TZ', gender: 'female' },
  { id: 'en-TZ-ElimuNeural', label: 'Elimu (Tanzania Male)', region: 'TZ', gender: 'male' },
  { id: 'en-NG-EzinneNeural', label: 'Ezinne (Nigeria Female)', region: 'NG', gender: 'female' },
  { id: 'en-NG-AbeoNeural', label: 'Abeo (Nigeria Male)', region: 'NG', gender: 'male' },
  { id: 'en-ZA-LeahNeural', label: 'Leah (South Africa Female)', region: 'ZA', gender: 'female' },
  { id: 'en-ZA-LukeNeural', label: 'Luke (South Africa Male)', region: 'ZA', gender: 'male' },
  { id: 'en-GB-SoniaNeural', label: 'Sonia (UK Female)', region: 'UK', gender: 'female' },
  { id: 'en-GB-LibbyNeural', label: 'Libby (UK Female)', region: 'UK', gender: 'female' },
  { id: 'en-GB-RyanNeural', label: 'Ryan (UK Male)', region: 'UK', gender: 'male' },
  { id: 'en-US-AriaNeural', label: 'Aria (US Female)', region: 'US', gender: 'female' },
  { id: 'en-US-GuyNeural', label: 'Guy (US Male)', region: 'US', gender: 'male' },
]

export const DEFAULT_EDGE_CAST: Record<string, string> = {
  auntie: 'en-KE-AsiliaNeural',
  alex: 'en-KE-ChilembaNeural',
  maya: 'en-ZA-LeahNeural',
}

export interface EdgeClip {
  buffer: AudioBuffer
  timeline: BuiltLineTimeline
  words: string[]
}

export interface EdgeRenderItem {
  text: string
  voiceId: string
  rate: number
  pitchHz?: number
  audioUrl?: string
}

interface ApiWordTiming {
  text: string
  start: number
  end: number
}

interface ApiTtsResponse {
  audioBase64: string
  mimeType: string
  words: ApiWordTiming[]
  error?: string
}

// ============================================================================
// INDEXEDDB CACHE
// ============================================================================

const DB_NAME = 'StudioEdgeTtsCacheV1'
const STORE_NAME = 'clips'

interface StoredEdgeRecord {
  key: string
  sampleRate: number
  channelData: Float32Array[]
  timeline: BuiltLineTimeline
}

function openCacheDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  return new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'key' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => resolve(null)
  })
}

async function readClipFromDB(key: string): Promise<StoredEdgeRecord | null> {
  const db = await openCacheDB()
  if (!db) return null
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readonly')
    const req = tx.objectStore(STORE_NAME).get(key)
    req.onsuccess = () => resolve((req.result as StoredEdgeRecord) ?? null)
    req.onerror = () => resolve(null)
  })
}

async function writeClipToDB(record: StoredEdgeRecord): Promise<void> {
  const db = await openCacheDB()
  if (!db) return
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    tx.objectStore(STORE_NAME).put(record)
    tx.oncomplete = () => resolve()
    tx.onerror = () => resolve()
  })
}

async function clearClipsDB(): Promise<void> {
  const db = await openCacheDB()
  if (!db) return
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    tx.objectStore(STORE_NAME).clear()
    tx.oncomplete = () => resolve()
    tx.onerror = () => resolve()
  })
}

function hydrateClip(ctx: AudioContext, rec: StoredEdgeRecord): EdgeClip {
  const numChannels = Math.max(1, rec.channelData.length)
  const length = Math.max(1, rec.channelData[0]?.length ?? 1)
  const buffer = ctx.createBuffer(numChannels, length, rec.sampleRate)
  for (let ch = 0; ch < numChannels; ch++) {
    buffer.getChannelData(ch).set(rec.channelData[ch])
  }
  return {
    buffer,
    timeline: rec.timeline,
    words: rec.timeline.words,
  }
}

function makeCacheKey(text: string, voiceId: string, rate: number, pitchHz = 0): string {
  return `${voiceId}|${rate.toFixed(2)}|${Math.round(pitchHz)}|${text}`
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes.buffer
}

function buildTimelineFromWordBoundaries(
  originalText: string,
  apiWords: ApiWordTiming[],
  durationSec: number
): BuiltLineTimeline {
  const scriptWords = originalText.split(/\s+/).filter(Boolean)
  if (!apiWords || apiWords.length === 0) {
    return scaleTimelineToDuration(buildLineTimeline(originalText), durationSec)
  }

  const events: TimelineEvent[] = []
  const wordStartTimes: number[] = []
  let prevEnd = 0

  for (let i = 0; i < apiWords.length; i++) {
    const w = apiWords[i]
    const wordIdx = Math.min(scriptWords.length - 1, i)
    const start = Math.max(prevEnd, w.start)
    const end = Math.max(start + 0.05, w.end)

    if (start - prevEnd > 0.09) {
      events.push({
        start: prevEnd,
        end: start,
        viseme: 'sil',
        wordIdx: Math.max(0, wordIdx - 1),
        isStressedVowel: false,
      })
    }

    wordStartTimes.push(start)
    const tokens = analyzeWordPhonemes(w.text)
    const totalWeight = tokens.reduce((sum, tok) => sum + tok.weight, 0) || 1
    let cursor = start
    const dur = end - start

    for (const tok of tokens) {
      const segDur = (tok.weight / totalWeight) * dur
      events.push({
        start: cursor,
        end: cursor + segDur,
        viseme: tok.v,
        wordIdx,
        isStressedVowel: tok.isVowel && tok.weight >= 1.25,
      })
      cursor += segDur
    }

    prevEnd = end
  }

  if (durationSec > prevEnd + 0.04) {
    events.push({
      start: prevEnd,
      end: durationSec,
      viseme: 'sil',
      wordIdx: Math.max(0, scriptWords.length - 1),
      isStressedVowel: false,
    })
  }

  return {
    words: scriptWords,
    wordStartTimes,
    events,
    totalDuration: durationSec,
  }
}

function scaleTimelineToDuration(tl: BuiltLineTimeline, targetDur: number): BuiltLineTimeline {
  const ratio = tl.totalDuration > 0 ? targetDur / tl.totalDuration : 1
  return {
    words: tl.words,
    wordStartTimes: tl.wordStartTimes.map((t) => t * ratio),
    events: tl.events.map((e) => ({
      ...e,
      start: e.start * ratio,
      end: e.end * ratio,
    })),
    totalDuration: targetDur,
  }
}

// ============================================================================
// EDGE VOICE ENGINE (+ ELEVENLABS / CUSTOM MP3 SUPPORT + BREATH CUES)
// ============================================================================

export class EdgeVoiceEngine {
  private audioCtx: AudioContext | null = null
  private masterGain: GainNode | null = null
  private activeSource: AudioBufferSourceNode | null = null
  private cache = new Map<string, EdgeClip>()

  public getAudioContext(): AudioContext {
    if (!this.audioCtx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      this.audioCtx = new Ctx()
      this.masterGain = this.audioCtx.createGain()
      this.masterGain.connect(this.audioCtx.destination)
    }
    if (this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume()
    }
    return this.audioCtx
  }

  public getMasterOutputNode(): GainNode {
    this.getAudioContext()
    return this.masterGain!
  }

  public getMemoryCachedClip(
    text: string,
    voiceId: string,
    rate = 1.0,
    pitchHz = 0,
    audioUrl?: string
  ): EdgeClip | null {
    const key = audioUrl ? `url|${audioUrl}` : makeCacheKey(text, voiceId, rate, pitchHz)
    return this.cache.get(key) ?? null
  }

  public async clearAllCache(): Promise<void> {
    this.cache.clear()
    await clearClipsDB()
  }

  public async loadAudioUrl(audioUrl: string, text: string): Promise<EdgeClip> {
    const key = `url|${audioUrl}`
    const hit = this.cache.get(key)
    if (hit) return hit

    const ctx = this.getAudioContext()
    const res = await fetch(audioUrl)
    if (!res.ok) throw new Error(`Failed to fetch audioUrl ${audioUrl}`)
    const arrayBuf = await res.arrayBuffer()
    const decoded = await ctx.decodeAudioData(arrayBuf)
    const timeline = scaleTimelineToDuration(buildLineTimeline(text), decoded.duration)
    const clip: EdgeClip = { buffer: decoded, timeline, words: timeline.words }
    this.cache.set(key, clip)
    return clip
  }

  public playBreathCue(type: 'sigh' | 'sharpInhale'): void {
    const ctx = this.getAudioContext()
    const dur = type === 'sigh' ? 0.62 : 0.28
    const len = Math.floor(ctx.sampleRate * dur)
    const buf = ctx.createBuffer(1, len, ctx.sampleRate)
    const data = buf.getChannelData(0)

    for (let i = 0; i < len; i++) {
      const u = i / len
      const env =
        type === 'sigh'
          ? Math.sin(u * Math.PI) * Math.pow(1 - u, 0.75)
          : Math.sin(u * Math.PI) * Math.pow(u, 0.5)
      data[i] = (Math.random() * 2 - 1) * env * 0.22
    }

    const src = ctx.createBufferSource()
    src.buffer = buf

    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.setValueAtTime(type === 'sigh' ? 760 : 1200, ctx.currentTime)
    filter.frequency.exponentialRampToValueAtTime(type === 'sigh' ? 420 : 1650, ctx.currentTime + dur)
    filter.Q.value = 1.6

    const gain = ctx.createGain()
    gain.gain.value = type === 'sigh' ? 0.24 : 0.16

    src.connect(filter)
    filter.connect(gain)
    gain.connect(this.masterGain!)
    src.start()
  }

  public async synthesize(
    text: string,
    voiceId: string,
    rate = 1.0,
    pitchHz = 0
  ): Promise<EdgeClip> {
    const key = makeCacheKey(text, voiceId, rate, pitchHz)
    const memHit = this.cache.get(key)
    if (memHit) return memHit

    const ctx = this.getAudioContext()
    const dbHit = await readClipFromDB(key)
    if (dbHit) {
      const hydrated = hydrateClip(ctx, dbHit)
      this.cache.set(key, hydrated)
      return hydrated
    }

    const fallbackVoice =
      voiceId.includes('Emma') ||
      voiceId.includes('Ava') ||
      voiceId.includes('Aria') ||
      voiceId.includes('Sonia') ||
      voiceId.includes('Libby') ||
      voiceId.includes('Asilia') ||
      voiceId.includes('Leah')
        ? 'en-US-AriaNeural'
        : 'en-US-GuyNeural'

    const attempts = voiceId === fallbackVoice ? [voiceId, voiceId] : [voiceId, fallbackVoice]

    let lastError = 'Unknown TTS error'
    for (const v of attempts) {
      try {
        const res = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, voice: v, rate, pitchHz }),
        })

        const data = (await res.json()) as ApiTtsResponse
        if (!res.ok || !data.audioBase64) {
          lastError = data.error ?? `HTTP ${res.status} from /api/tts`
          await new Promise((r) => setTimeout(r, 350))
          continue
        }

        const rawBuf = base64ToArrayBuffer(data.audioBase64)
        const decoded = await ctx.decodeAudioData(rawBuf)
        const timeline = buildTimelineFromWordBoundaries(text, data.words ?? [], decoded.duration)

        const clip: EdgeClip = {
          buffer: decoded,
          timeline,
          words: timeline.words,
        }

        this.cache.set(key, clip)

        const channelData: Float32Array[] = []
        for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
          channelData.push(new Float32Array(decoded.getChannelData(ch)))
        }
        void writeClipToDB({
          key,
          sampleRate: decoded.sampleRate,
          channelData,
          timeline,
        })

        return clip
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err)
        await new Promise((r) => setTimeout(r, 350))
      }
    }

    // Graceful fallback: keep the show running with lip-sync instead of crashing
    console.warn(`[EdgeVoiceEngine] /api/tts failed (${lastError}). Using silent timed fallback.`)
    const timeline = buildLineTimeline(text)
    const dur = Math.max(1.2, timeline.totalDuration)
    const silentBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate)
    return { buffer: silentBuf, timeline, words: timeline.words }
  }

  public async preRenderBatch(
    items: EdgeRenderItem[],
    onProgress?: (done: number, total: number, msg: string) => void,
    shouldAbort?: () => boolean
  ): Promise<boolean> {
    const ctx = this.getAudioContext()
    const missing: EdgeRenderItem[] = []
    let done = 0

    for (const item of items) {
      if (shouldAbort?.()) return false
      if (item.audioUrl) {
        if (this.cache.has(`url|${item.audioUrl}`)) {
          done += 1
        } else {
          missing.push(item)
        }
        continue
      }

      const key = makeCacheKey(item.text, item.voiceId, item.rate, item.pitchHz ?? 0)
      if (this.cache.has(key)) {
        done += 1
        continue
      }
      const stored = await readClipFromDB(key)
      if (stored) {
        this.cache.set(key, hydrateClip(ctx, stored))
        done += 1
      } else {
        missing.push(item)
      }
    }

    if (missing.length === 0) {
      onProgress?.(items.length, items.length, 'Loaded all voices from cache')
      return true
    }

    onProgress?.(done, items.length, `Generating ${missing.length} voice lines…`)

    for (const item of missing) {
      if (shouldAbort?.()) return false
      if (item.audioUrl) {
        await this.loadAudioUrl(item.audioUrl, item.text)
      } else {
        await this.synthesize(item.text, item.voiceId, item.rate, item.pitchHz ?? 0)
        await new Promise((r) => setTimeout(r, 120))
      }
      done += 1
      onProgress?.(done, items.length, `Generated ${done} / ${items.length} lines`)
    }

    return !shouldAbort?.()
  }

  public playClip(
    clip: EdgeClip,
    onStart: (audioStartTime: number) => void,
    onEnded: () => void
  ): void {
    this.stop()
    const ctx = this.getAudioContext()
    const source = ctx.createBufferSource()
    source.buffer = clip.buffer
    source.connect(this.masterGain!)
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
    if (this.audioCtx) {
      void this.audioCtx.close()
      this.audioCtx = null
      this.masterGain = null
    }
    this.cache.clear()
  }
}