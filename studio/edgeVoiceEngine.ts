import {
  BuiltLineTimeline,
  TimelineEvent,
  analyzeWordPhonemes,
  buildLineTimeline,
} from './animationEngine'
import { VocalFxMode } from './types'

export interface EdgeVoiceOption {
  id: string
  label: string
  region: string
  gender: 'male' | 'female'
}

export const EDGE_VOICES: EdgeVoiceOption[] = [
  { id: 'en-US-BrianMultilingualNeural', label: 'Brian Multilingual (US Male - Natural)', region: 'US', gender: 'male' },
  { id: 'en-US-AndrewMultilingualNeural', label: 'Andrew Multilingual (US Male - Natural)', region: 'US', gender: 'male' },
  { id: 'en-US-EmmaMultilingualNeural', label: 'Emma Multilingual (US Female - Natural)', region: 'US', gender: 'female' },
  { id: 'en-US-AvaMultilingualNeural', label: 'Ava Multilingual (US Female - Natural)', region: 'US', gender: 'female' },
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

export type BreathCueType = 'sigh' | 'sharpInhale' | 'whimper' | 'sob' | 'tableSlam'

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

function createSoftClipCurve(drive: number) {
  const samples = 512
  const curve = new Float32Array(samples)
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1
    curve[i] = Math.tanh(x * drive) / Math.tanh(drive)
  }
  return curve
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

export class EdgeVoiceEngine {
  private audioCtx: AudioContext | null = null
  private masterGain: GainNode | null = null
  private activeSource: AudioBufferSourceNode | null = null
  private activeCleanups: Array<() => void> = []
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

  public getExistingAudioContext(): AudioContext | null {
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

  public playBreathCue(type: BreathCueType): void {
    const ctx = this.getAudioContext()
    const now = ctx.currentTime

    if (type === 'tableSlam') {
      const osc = ctx.createOscillator()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(125, now)
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.16)

      const thudGain = ctx.createGain()
      thudGain.gain.setValueAtTime(0.85, now)
      thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22)

      osc.connect(thudGain)
      thudGain.connect(this.masterGain!)
      osc.start(now)
      osc.stop(now + 0.24)

      const len = Math.floor(ctx.sampleRate * 0.14)
      const noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate)
      const d = noiseBuf.getChannelData(0)
      for (let i = 0; i < len; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.exp((-i / len) * 8)
      }
      const nSrc = ctx.createBufferSource()
      nSrc.buffer = noiseBuf
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = 680
      bp.Q.value = 0.9
      const nGain = ctx.createGain()
      nGain.gain.value = 0.68
      nSrc.connect(bp)
      bp.connect(nGain)
      nGain.connect(this.masterGain!)
      nSrc.start(now)
      return
    }

    if (type === 'whimper') {
      const dur = 0.34
      const osc = ctx.createOscillator()
      osc.type = 'sawtooth'
      osc.frequency.setValueAtTime(235, now)
      osc.frequency.exponentialRampToValueAtTime(185, now + dur)

      const lfo = ctx.createOscillator()
      lfo.frequency.value = 8.5
      const lfoGain = ctx.createGain()
      lfoGain.gain.value = 14
      lfo.connect(lfoGain)
      lfoGain.connect(osc.frequency)

      const formant = ctx.createBiquadFilter()
      formant.type = 'bandpass'
      formant.frequency.value = 540
      formant.Q.value = 4.2

      const g = ctx.createGain()
      g.gain.setValueAtTime(0.001, now)
      g.gain.linearRampToValueAtTime(0.16, now + 0.07)
      g.gain.exponentialRampToValueAtTime(0.001, now + dur)

      osc.connect(formant)
      formant.connect(g)
      g.connect(this.masterGain!)
      osc.start(now)
      lfo.start(now)
      osc.stop(now + dur + 0.02)
      lfo.stop(now + dur + 0.02)
      return
    }

    if (type === 'sob') {
      const pulses = [0, 0.2]
      pulses.forEach((offset, idx) => {
        const dur = idx === 0 ? 0.16 : 0.24
        const len = Math.floor(ctx.sampleRate * dur)
        const buf = ctx.createBuffer(1, len, ctx.sampleRate)
        const data = buf.getChannelData(0)
        for (let i = 0; i < len; i++) {
          const u = i / len
          data[i] = (Math.random() * 2 - 1) * Math.sin(u * Math.PI) * 0.28
        }
        const src = ctx.createBufferSource()
        src.buffer = buf
        const bp = ctx.createBiquadFilter()
        bp.type = 'bandpass'
        bp.frequency.setValueAtTime(idx === 0 ? 1150 : 720, now + offset)
        bp.frequency.exponentialRampToValueAtTime(idx === 0 ? 1550 : 460, now + offset + dur)
        bp.Q.value = 2.2
        const g = ctx.createGain()
        g.gain.value = idx === 0 ? 0.22 : 0.26
        src.connect(bp)
        bp.connect(g)
        g.connect(this.masterGain!)
        src.start(now + offset)
      })
      return
    }

    const dur = type === 'sigh' ? 0.55 : 0.24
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
    filter.frequency.setValueAtTime(type === 'sigh' ? 760 : 1200, now)
    filter.frequency.exponentialRampToValueAtTime(type === 'sigh' ? 420 : 1650, now + dur)
    filter.Q.value = 1.6
    const gain = ctx.createGain()
    gain.gain.value = type === 'sigh' ? 0.22 : 0.16
    src.connect(filter)
    filter.connect(gain)
    gain.connect(this.masterGain!)
    src.start(now)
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

    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, voice: voiceId, rate, pitchHz }),
    })

    const data = (await res.json()) as ApiTtsResponse
    if (!res.ok || !data.audioBase64) {
      throw new Error(data.error ?? `HTTP ${res.status} from /api/tts`)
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

    let cursor = 0
    const concurrency = 3

    const worker = async () => {
      while (cursor < missing.length) {
        if (shouldAbort?.()) return
        const idx = cursor
        cursor += 1
        const item = missing[idx]
        if (item.audioUrl) {
          await this.loadAudioUrl(item.audioUrl, item.text)
        } else {
          await this.synthesize(item.text, item.voiceId, item.rate, item.pitchHz ?? 0)
        }
        done += 1
        onProgress?.(done, items.length, `Generated ${done} / ${items.length} lines`)
      }
    }

    await Promise.all(Array.from({ length: Math.min(concurrency, missing.length) }, () => worker()))
    return !shouldAbort?.()
  }

  public playClip(
    clip: EdgeClip,
    onStart: (audioStartTime: number) => void,
    onEnded: () => void,
    fxMode: VocalFxMode = 'normal'
  ): void {
    this.stop()
    const ctx = this.getAudioContext()
    const source = ctx.createBufferSource()
    source.buffer = clip.buffer
    this.activeSource = source

    const cleanups: Array<() => void> = []

    if (fxMode === 'yell') {
      const presence = ctx.createBiquadFilter()
      presence.type = 'peaking'
      presence.frequency.value = 2300
      presence.Q.value = 1.1
      presence.gain.value = 5.0

      const shaper = ctx.createWaveShaper()
      shaper.curve = createSoftClipCurve(2.4)
      shaper.oversample = '2x'

      const loudGain = ctx.createGain()
      loudGain.gain.value = 1.28

      const slapDelay = ctx.createDelay(0.1)
      slapDelay.delayTime.value = 0.036
      const slapGain = ctx.createGain()
      slapGain.gain.value = 0.16

      source.connect(presence)
      presence.connect(shaper)
      shaper.connect(loudGain)
      loudGain.connect(this.masterGain!)

      loudGain.connect(slapDelay)
      slapDelay.connect(slapGain)
      slapGain.connect(this.masterGain!)

      cleanups.push(() => {
        loudGain.disconnect()
        slapGain.disconnect()
      })
    } else if (fxMode === 'whimper' || fxMode === 'cry') {
      const voiceGain = ctx.createGain()
      voiceGain.gain.value = fxMode === 'cry' ? 0.92 : 0.88

      const pitchLfo = ctx.createOscillator()
      pitchLfo.frequency.value = fxMode === 'cry' ? 6.2 : 7.4
      const pitchDepth = ctx.createGain()
      pitchDepth.gain.value = fxMode === 'cry' ? 24 : 16
      pitchLfo.connect(pitchDepth)
      pitchDepth.connect(source.detune)

      const ampLfo = ctx.createOscillator()
      ampLfo.frequency.value = fxMode === 'cry' ? 5.6 : 6.8
      const ampDepth = ctx.createGain()
      ampDepth.gain.value = fxMode === 'cry' ? 0.15 : 0.1
      ampLfo.connect(ampDepth)
      ampDepth.connect(voiceGain.gain)

      source.connect(voiceGain)
      voiceGain.connect(this.masterGain!)

      pitchLfo.start()
      ampLfo.start()

      cleanups.push(() => {
        try {
          pitchLfo.stop()
          ampLfo.stop()
        } catch {
          // Ignore
        }
        voiceGain.disconnect()
      })
    } else {
      source.connect(this.masterGain!)
    }

    this.activeCleanups = cleanups

    source.onended = () => {
      if (this.activeSource === source) {
        this.activeSource = null
        this.runCleanups()
        onEnded()
      }
    }

    const startAt = ctx.currentTime + 0.02
    source.start(startAt)
    onStart(startAt)
  }

  private runCleanups(): void {
    const list = this.activeCleanups
    this.activeCleanups = []
    list.forEach((fn) => {
      try {
        fn()
      } catch {
        // Ignore
      }
    })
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
        // Ignore
      }
    }
    this.runCleanups()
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