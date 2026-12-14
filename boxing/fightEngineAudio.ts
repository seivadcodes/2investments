export type SwingKind = 'jab' | 'heavy' | 'kick'
export type ImpactSoundKind = 'light' | 'heavy' | 'crushing' | 'mat_slam' | 'blocked' | 'clash'

export interface AudioDebugStats {
  state: AudioContextState | 'uninitialized'
  whooshReady: boolean
  activeNodes: number
  peakActiveNodes: number
  whooshesPlayed: number
  whooshesThrottled: number
  impactsPlayed: number
}

export class ArenaAudio {
  private ctx: AudioContext | null = null
  private masterGain: GainNode | null = null
  private dest: MediaStreamAudioDestinationNode | null = null
  private sharedNoiseBuffer: AudioBuffer | null = null
  private whooshBuffers: Partial<Record<SwingKind, AudioBuffer>> = {}
  private whooshBaking = false
  private whooshReady = false

  private enabled = true
  private playbackSpeed = 1
  private unlockedNotified = false
  private lastWhooshTime = 0
  private lastFallTime = 0
  private onUnlock?: () => void

  // Lightweight zero-allocation diagnostics
  private activeNodes = 0
  private peakActiveNodes = 0
  private whooshesPlayed = 0
  private whooshesThrottled = 0
  private impactsPlayed = 0

  constructor(onUnlock?: () => void) {
    this.onUnlock = onUnlock
  }

  public getDebugStats(): AudioDebugStats {
    return {
      state: this.ctx ? this.ctx.state : 'uninitialized',
      whooshReady: this.whooshReady,
      activeNodes: this.activeNodes,
      peakActiveNodes: this.peakActiveNodes,
      whooshesPlayed: this.whooshesPlayed,
      whooshesThrottled: this.whooshesThrottled,
      impactsPlayed: this.impactsPlayed,
    }
  }

  public resetDebugPeaks() {
    this.peakActiveNodes = this.activeNodes
    this.whooshesPlayed = 0
    this.whooshesThrottled = 0
    this.impactsPlayed = 0
  }

  private trackNodeStart(count = 1) {
    this.activeNodes += count
    if (this.activeNodes > this.peakActiveNodes) {
      this.peakActiveNodes = this.activeNodes
    }
  }

  private trackNodeEnd(count = 1) {
    this.activeNodes = Math.max(0, this.activeNodes - count)
  }

  public setEnabled(enabled: boolean) {
    this.enabled = enabled
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(enabled ? 1 : 0, this.ctx.currentTime)
    }
  }

  public setPlaybackSpeed(speed: number) {
    this.playbackSpeed = speed
  }

  public getStream = (): MediaStreamAudioDestinationNode | null => {
    this.ensureAudio()
    if (this.ctx && this.masterGain && !this.dest) {
      this.dest = this.ctx.createMediaStreamDestination()
      this.masterGain.connect(this.dest)

      const keepAliveOsc = this.ctx.createOscillator()
      const keepAliveGain = this.ctx.createGain()
      keepAliveOsc.frequency.value = 1
      keepAliveGain.gain.value = 0.00001
      keepAliveOsc.connect(keepAliveGain)
      keepAliveGain.connect(this.dest)
      keepAliveOsc.start()
    }
    return this.dest
  }

  public ensureAudio = () => {
    if (typeof window === 'undefined') return
    if (!this.ctx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      this.ctx = new Ctx({ latencyHint: 'interactive' })

      this.masterGain = this.ctx.createGain()
      this.masterGain.gain.value = this.enabled ? 1 : 0
      this.masterGain.connect(this.ctx.destination)

      // Pre-bake 2.5s of white noise once
      const len = Math.floor(this.ctx.sampleRate * 2.5)
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate)
      const data = buf.getChannelData(0)
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1
      }
      this.sharedNoiseBuffer = buf

      void this.bakeWhooshBuffers()
    }

    if (this.ctx.state === 'suspended') {
      this.ctx
        .resume()
        .then(() => {
          if (!this.unlockedNotified) {
            this.unlockedNotified = true
            this.onUnlock?.()
          }
        })
        .catch(() => {})
    } else if (this.ctx.state === 'running' && !this.unlockedNotified) {
      this.unlockedNotified = true
      this.onUnlock?.()
    }
  }

  private async bakeWhooshBuffers() {
    if (!this.ctx || !this.sharedNoiseBuffer || this.whooshBaking) return
    this.whooshBaking = true
    const sr = this.ctx.sampleRate

    const specs: {
      kind: SwingKind
      dur: number
      attack: number
      f0: number
      f1: number
      f2: number
      gain: number
    }[] = [
      { kind: 'jab', dur: 0.12, attack: 0.016, f0: 1950, f1: 780, f2: 210, gain: 0.55 },
      { kind: 'heavy', dur: 0.17, attack: 0.018, f0: 1400, f1: 460, f2: 120, gain: 0.72 },
      { kind: 'kick', dur: 0.23, attack: 0.024, f0: 1600, f1: 540, f2: 120, gain: 0.85 },
    ]

    try {
      for (const s of specs) {
        const offline = new OfflineAudioContext(1, Math.ceil(sr * (s.dur + 0.03)), sr)
        const src = offline.createBufferSource()
        src.buffer = this.sharedNoiseBuffer

        const bp = offline.createBiquadFilter()
        bp.type = 'bandpass'
        bp.Q.value = 1.2
        bp.frequency.setValueAtTime(s.f0, 0)
        bp.frequency.exponentialRampToValueAtTime(s.f1, s.attack + 0.03)
        bp.frequency.exponentialRampToValueAtTime(s.f2, s.dur)

        const env = offline.createGain()
        env.gain.setValueAtTime(0.001, 0)
        env.gain.linearRampToValueAtTime(s.gain, s.attack)
        env.gain.exponentialRampToValueAtTime(0.001, s.dur)

        src.connect(bp)
        bp.connect(env)
        env.connect(offline.destination)
        src.start(0, 0, s.dur + 0.02)

        this.whooshBuffers[s.kind] = await offline.startRendering()
      }
      this.whooshReady = true
    } catch {
      this.whooshReady = false
    } finally {
      this.whooshBaking = false
    }
  }

  private getPitchScale(): number {
    return Math.max(0.45, Math.min(1.25, this.playbackSpeed))
  }

  private routeToMaster(node: AudioNode) {
    if (this.masterGain) node.connect(this.masterGain)
  }

  private randomNoiseOffset(durationSec: number): number {
    const maxOffset = Math.max(0, 2.4 - durationSec)
    return Math.random() * maxOffset
  }

  public playLimbWhoosh(isFoot: boolean, speedMps: number) {
    const norm = Math.max(0, Math.min(1, (speedMps - 3.5) / 6.5))
    const kind: SwingKind = isFoot ? 'kick' : norm > 0.55 ? 'heavy' : 'jab'
    this.playSwingWhoosh(kind, 0.72 + norm * 0.45)
  }

  public playSwingWhoosh(kind: SwingKind, _intensity = 1.0) {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running' || !this.masterGain) return

    const buf = this.whooshBuffers[kind]
    if (!buf) return

    const now = this.ctx.currentTime
    if (now - this.lastWhooshTime < 0.12) {
      this.whooshesThrottled++
      return
    }
    this.lastWhooshTime = now
    this.whooshesPlayed++

    // Single-node playback: zero filters, zero ramps
    const src = this.ctx.createBufferSource()
    src.buffer = buf
    src.playbackRate.value = this.getPitchScale() * (0.94 + Math.random() * 0.12)
    src.connect(this.masterGain)
    this.trackNodeStart(1)

    src.onended = () => {
      src.disconnect()
      this.trackNodeEnd(1)
    }
    src.start(now)
  }

  public playEvade() {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running' || !this.sharedNoiseBuffer) return

    const ctx = this.ctx
    const now = ctx.currentTime
    const p = this.getPitchScale()
    const dur = 0.16 / p

    const noise = ctx.createBufferSource()
    noise.buffer = this.sharedNoiseBuffer

    const hp = ctx.createBiquadFilter()
    hp.type = 'bandpass'
    hp.Q.value = 1.8
    hp.frequency.setValueAtTime(620 * p, now)
    hp.frequency.exponentialRampToValueAtTime(1950 * p, now + dur)

    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0.001, now)
    gain.gain.linearRampToValueAtTime(0.38, now + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur)

    noise.connect(hp)
    hp.connect(gain)
    this.routeToMaster(gain)
    this.trackNodeStart(3)

    noise.onended = () => {
      noise.disconnect()
      hp.disconnect()
      gain.disconnect()
      this.trackNodeEnd(3)
    }
    noise.start(now, this.randomNoiseOffset(dur + 0.02), dur + 0.02)
  }

  public playServo(direction: 'up' | 'down' = 'up') {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return

    const ctx = this.ctx
    const now = ctx.currentTime
    const p = this.getPitchScale()
    const dur = 0.14 / p

    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime((direction === 'up' ? 210 : 420) * p, now)
    osc.frequency.exponentialRampToValueAtTime((direction === 'up' ? 460 : 190) * p, now + dur)

    gain.gain.setValueAtTime(0.001, now)
    gain.gain.linearRampToValueAtTime(0.07, now + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur)

    osc.connect(gain)
    this.routeToMaster(gain)
    this.trackNodeStart(2)

    osc.onended = () => {
      osc.disconnect()
      gain.disconnect()
      this.trackNodeEnd(2)
    }
    osc.start(now)
    osc.stop(now + dur + 0.01)
  }

  public playBell(type: 'start' | 'ko') {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return
    const strikes = type === 'ko' ? [0.08, 0.30, 0.52] : [0]
    strikes.forEach((delay) => this.triggerSingleBellStrike(delay, type === 'ko' ? 0.85 : 1.15))
  }

  private triggerSingleBellStrike(delaySec: number, decaySec: number) {
    if (!this.ctx) return
    const ctx = this.ctx
    const t0 = ctx.currentTime + delaySec
    const partials = [840, 1295, 1910, 2640]

    partials.forEach((freq, idx) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = idx % 2 === 0 ? 'sine' : 'triangle'
      osc.frequency.setValueAtTime(freq, t0)

      const amp = 0.2 / (idx + 1)
      const dur = decaySec / (1 + idx * 0.35)
      gain.gain.setValueAtTime(0.001, t0)
      gain.gain.linearRampToValueAtTime(amp, t0 + 0.006)
      gain.gain.exponentialRampToValueAtTime(0.0008, t0 + dur)

      osc.connect(gain)
      this.routeToMaster(gain)
      this.trackNodeStart(2)

      osc.onended = () => {
        osc.disconnect()
        gain.disconnect()
        this.trackNodeEnd(2)
      }
      osc.start(t0)
      osc.stop(t0 + dur + 0.02)
    })
  }

  public playCardSlam(type: 'intro' | 'result') {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return

    const ctx = this.ctx
    const now = ctx.currentTime
    const dur = type === 'result' ? 0.55 : 0.38

    const sub = ctx.createOscillator()
    const subGain = ctx.createGain()
    sub.type = 'sine'
    sub.frequency.setValueAtTime(type === 'result' ? 120 : 95, now)
    sub.frequency.exponentialRampToValueAtTime(28, now + dur)

    subGain.gain.setValueAtTime(0.001, now)
    subGain.gain.linearRampToValueAtTime(type === 'result' ? 0.52 : 0.38, now + 0.015)
    subGain.gain.exponentialRampToValueAtTime(0.001, now + dur)

    sub.connect(subGain)
    this.routeToMaster(subGain)
    this.trackNodeStart(2)

    sub.onended = () => {
      sub.disconnect()
      subGain.disconnect()
      this.trackNodeEnd(2)
    }
    sub.start(now)
    sub.stop(now + dur + 0.02)
  }

  // 5 staggered heavy thuds simulating different body/chassis parts hitting the mat
  public playBodyFall(intensity = 1.0) {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running' || !this.sharedNoiseBuffer) return

    const ctx = this.ctx
    const now = ctx.currentTime
    if (now - this.lastFallTime < 0.35) return
    this.lastFallTime = now

    const pitchScale = this.getPitchScale()
    const scale = Math.max(0.2, Math.min(1.5, intensity))

    const thuds = [
      { delay: 0.0, dur: 0.28, fStart: 96, fEnd: 22, gain: 0.96, noiseGain: 0.42 },
      { delay: 0.065, dur: 0.23, fStart: 80, fEnd: 21, gain: 0.88, noiseGain: 0.35 },
      { delay: 0.135, dur: 0.19, fStart: 110, fEnd: 26, gain: 0.72, noiseGain: 0.28 },
      { delay: 0.21, dur: 0.16, fStart: 132, fEnd: 32, gain: 0.54, noiseGain: 0.21 },
      { delay: 0.29, dur: 0.14, fStart: 88, fEnd: 25, gain: 0.40, noiseGain: 0.15 },
    ]

    for (const t of thuds) {
      const t0 = now + t.delay / pitchScale
      const dur = t.dur / pitchScale

      const subOsc = ctx.createOscillator()
      const subGain = ctx.createGain()
      subOsc.type = 'triangle'
      subOsc.frequency.setValueAtTime(t.fStart * pitchScale, t0)
      subOsc.frequency.exponentialRampToValueAtTime(t.fEnd * pitchScale, t0 + dur)

      const peakGain = Math.min(1.0, t.gain * scale)
      subGain.gain.setValueAtTime(0.001, t0)
      subGain.gain.linearRampToValueAtTime(peakGain, t0 + 0.007)
      subGain.gain.exponentialRampToValueAtTime(0.001, t0 + dur)

      subOsc.connect(subGain)
      this.routeToMaster(subGain)
      this.trackNodeStart(2)

      subOsc.onended = () => {
        subOsc.disconnect()
        subGain.disconnect()
        this.trackNodeEnd(2)
      }
      subOsc.start(t0)
      subOsc.stop(t0 + dur + 0.02)

      const noiseDur = Math.min(0.11, dur * 0.65)
      const noise = ctx.createBufferSource()
      noise.buffer = this.sharedNoiseBuffer

      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.setValueAtTime(660 * pitchScale, t0)
      lp.frequency.exponentialRampToValueAtTime(150 * pitchScale, t0 + noiseDur)

      const nGain = ctx.createGain()
      nGain.gain.setValueAtTime(0.001, t0)
      nGain.gain.linearRampToValueAtTime(Math.min(0.9, t.noiseGain * scale), t0 + 0.005)
      nGain.gain.exponentialRampToValueAtTime(0.001, t0 + noiseDur)

      noise.connect(lp)
      lp.connect(nGain)
      this.routeToMaster(nGain)
      this.trackNodeStart(3)

      noise.onended = () => {
        noise.disconnect()
        lp.disconnect()
        nGain.disconnect()
        this.trackNodeEnd(3)
      }
      noise.start(t0, this.randomNoiseOffset(noiseDur + 0.01), noiseDur + 0.01)
    }
  }

  public playImpact(severity: ImpactSoundKind) {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running' || !this.sharedNoiseBuffer) return

    this.impactsPlayed++

    if (severity === 'mat_slam') {
      this.playBodyFall(1.05)
      return
    }

    const ctx = this.ctx
    const now = ctx.currentTime
    const pitchScale = this.getPitchScale()

    const subOsc = ctx.createOscillator()
    const subGain = ctx.createGain()
    subOsc.type = 'triangle'
    const baseFreq = severity === 'crushing' ? 110 : severity === 'heavy' ? 140 : 175
    const subDur = (severity === 'crushing' ? 0.42 : 0.22) / pitchScale
    subOsc.frequency.setValueAtTime(baseFreq * pitchScale, now)
    subOsc.frequency.exponentialRampToValueAtTime(22 * pitchScale, now + subDur)
    subGain.gain.setValueAtTime(
      severity === 'crushing' ? 0.72 : severity === 'blocked' ? 0.25 : 0.48,
      now
    )
    subGain.gain.exponentialRampToValueAtTime(0.001, now + subDur)
    subOsc.connect(subGain)
    this.routeToMaster(subGain)
    this.trackNodeStart(2)

    subOsc.onended = () => {
      subOsc.disconnect()
      subGain.disconnect()
      this.trackNodeEnd(2)
    }
    subOsc.start(now)
    subOsc.stop(now + subDur + 0.02)

    const clangFreqs =
      severity === 'clash'
        ? [1180, 1790, 2450]
        : severity === 'blocked'
          ? [980, 1520]
          : severity === 'crushing'
            ? [520, 890]
            : [680, 1140]
    const clangDur =
      severity === 'clash'
        ? 0.34
        : severity === 'crushing'
          ? 0.26
          : severity === 'blocked'
            ? 0.14
            : 0.16

    clangFreqs.forEach((freq, i) => {
      const mOsc = ctx.createOscillator()
      const mGain = ctx.createGain()
      mOsc.type = i === 0 ? 'square' : 'sawtooth'
      mOsc.frequency.setValueAtTime(freq * pitchScale, now)
      mOsc.frequency.exponentialRampToValueAtTime(freq * 0.68 * pitchScale, now + clangDur)

      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = freq * 1.15 * pitchScale
      bp.Q.value = severity === 'clash' ? 7.0 : 4.5

      mGain.gain.setValueAtTime(
        severity === 'clash'
          ? 0.26
          : severity === 'crushing'
            ? 0.24
            : severity === 'blocked'
              ? 0.18
              : 0.14,
        now
      )
      mGain.gain.exponentialRampToValueAtTime(0.001, now + clangDur)

      mOsc.connect(bp)
      bp.connect(mGain)
      this.routeToMaster(mGain)
      this.trackNodeStart(3)

      mOsc.onended = () => {
        mOsc.disconnect()
        bp.disconnect()
        mGain.disconnect()
        this.trackNodeEnd(3)
      }
      mOsc.start(now)
      mOsc.stop(now + clangDur + 0.02)
    })

    const dur = severity === 'crushing' ? 0.18 : 0.09
    const noise = ctx.createBufferSource()
    noise.buffer = this.sharedNoiseBuffer
    const hp = ctx.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.value = 1800 * pitchScale
    const nGain = ctx.createGain()
    nGain.gain.setValueAtTime(severity === 'crushing' ? 0.42 : 0.22, now)
    nGain.gain.exponentialRampToValueAtTime(0.001, now + dur)
    noise.connect(hp)
    hp.connect(nGain)
    this.routeToMaster(nGain)
    this.trackNodeStart(3)

    noise.onended = () => {
      noise.disconnect()
      hp.disconnect()
      nGain.disconnect()
      this.trackNodeEnd(3)
    }
    noise.start(now, this.randomNoiseOffset(dur + 0.01), dur + 0.01)

    if (severity === 'crushing' || severity === 'clash') {
      const roarDur = 0.75
      const roar = ctx.createBufferSource()
      roar.buffer = this.sharedNoiseBuffer
      const lp = ctx.createBiquadFilter()
      lp.type = 'bandpass'
      lp.frequency.value = 520
      lp.Q.value = 0.9

      const rGain = ctx.createGain()
      rGain.gain.setValueAtTime(0.001, now)
      rGain.gain.linearRampToValueAtTime(severity === 'crushing' ? 0.16 : 0.11, now + 0.12)
      rGain.gain.exponentialRampToValueAtTime(0.001, now + roarDur)

      roar.connect(lp)
      lp.connect(rGain)
      this.routeToMaster(rGain)
      this.trackNodeStart(3)

      roar.onended = () => {
        roar.disconnect()
        lp.disconnect()
        rGain.disconnect()
        this.trackNodeEnd(3)
      }
      roar.start(now, this.randomNoiseOffset(roarDur + 0.02), roarDur + 0.02)
    }
  }

  public dispose() {
    if (this.ctx) this.ctx.close().catch(() => {})
  }
}