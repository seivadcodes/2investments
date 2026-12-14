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
  private compressor: DynamicsCompressorNode | null = null
  private arenaReverb: ConvolverNode | null = null
  private reverbSend: GainNode | null = null
  private crowdGain: GainNode | null = null
  private dest: MediaStreamAudioDestinationNode | null = null
  private sharedNoiseBuffer: AudioBuffer | null = null
  private whooshBuffers: Partial<Record<SwingKind, AudioBuffer>> = {}
  private whooshBaking = false
  private whooshReady = false

  private enabled = true
  private playbackSpeed = 1
  private unlockedNotified = false
  private lastWhooshTime = 0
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
      this.masterGain.gain.setTargetAtTime(enabled ? 1 : 0, this.ctx.currentTime, 0.02)
    }
  }

  public setPlaybackSpeed(speed: number) {
    this.playbackSpeed = speed
  }

  public getStream = (): MediaStreamAudioDestinationNode | null => {
    this.ensureAudio()
    if (this.ctx && this.compressor && !this.dest) {
      this.dest = this.ctx.createMediaStreamDestination()
      this.compressor.connect(this.dest)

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

  private createArenaImpulse(ctx: AudioContext, durationSec = 1.35, decay = 2.8): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * durationSec)
    const impulse = ctx.createBuffer(2, len, ctx.sampleRate)
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch)
      for (let i = 0; i < len; i++) {
        const t = i / len
        // Early cage reflections + smooth arena tail
        const early = i < ctx.sampleRate * 0.045 && Math.random() > 0.72 ? 0.65 : 0
        data[i] = ((Math.random() * 2 - 1) * Math.pow(1 - t, decay)) + early * (Math.random() * 2 - 1)
      }
    }
    return impulse
  }

  private setupCrowdBed(ctx: AudioContext, noiseBuf: AudioBuffer, targetBus: AudioNode) {
    const src = ctx.createBufferSource()
    src.buffer = noiseBuf
    src.loop = true

    const lp = ctx.createBiquadFilter()
    lp.type = 'bandpass'
    lp.frequency.value = 440
    lp.Q.value = 0.55

    const crowdGain = ctx.createGain()
    crowdGain.gain.value = 0.035

    src.connect(lp)
    lp.connect(crowdGain)
    crowdGain.connect(targetBus)
    src.start()
    this.crowdGain = crowdGain
  }

  private swellCrowd(amount: number, holdSec = 0.35) {
    if (!this.ctx || !this.crowdGain) return
    const now = this.ctx.currentTime
    const peak = Math.min(0.22, 0.035 + amount)
    this.crowdGain.gain.cancelScheduledValues(now)
    this.crowdGain.gain.setTargetAtTime(peak, now, 0.04)
    this.crowdGain.gain.setTargetAtTime(0.035, now + holdSec, 0.45)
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

      // Glue compressor + limiter so heavy robot impacts hit hard without clipping
      this.compressor = this.ctx.createDynamicsCompressor()
      this.compressor.threshold.value = -14
      this.compressor.knee.value = 18
      this.compressor.ratio.value = 6
      this.compressor.attack.value = 0.004
      this.compressor.release.value = 0.14

      // Subtle arena space reverb send
      this.arenaReverb = this.ctx.createConvolver()
      this.arenaReverb.buffer = this.createArenaImpulse(this.ctx, 1.2, 3.0)
      this.reverbSend = this.ctx.createGain()
      this.reverbSend.gain.value = 0.22

      this.masterGain.connect(this.compressor)
      this.masterGain.connect(this.reverbSend)
      this.reverbSend.connect(this.arenaReverb)
      this.arenaReverb.connect(this.compressor)
      this.compressor.connect(this.ctx.destination)

      // Pre-bake 2.5s of white noise once
      const len = Math.floor(this.ctx.sampleRate * 2.5)
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate)
      const data = buf.getChannelData(0)
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1
      }
      this.sharedNoiseBuffer = buf

      this.setupCrowdBed(this.ctx, buf, this.masterGain)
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
      { kind: 'jab', dur: 0.14, attack: 0.015, f0: 2200, f1: 860, f2: 190, gain: 0.68 },
      { kind: 'heavy', dur: 0.21, attack: 0.02, f0: 1550, f1: 420, f2: 95, gain: 0.88 },
      { kind: 'kick', dur: 0.28, attack: 0.025, f0: 1750, f1: 510, f2: 105, gain: 1.0 },
    ]

    try {
      for (const s of specs) {
        const offline = new OfflineAudioContext(1, Math.ceil(sr * (s.dur + 0.04)), sr)
        const src = offline.createBufferSource()
        src.buffer = this.sharedNoiseBuffer

        const bp = offline.createBiquadFilter()
        bp.type = 'bandpass'
        bp.Q.value = 1.45
        bp.frequency.setValueAtTime(s.f0, 0)
        bp.frequency.exponentialRampToValueAtTime(s.f1, s.attack + 0.035)
        bp.frequency.exponentialRampToValueAtTime(s.f2, s.dur)

        // Low-end air thump layer for heavy swings & kicks
        const sub = offline.createOscillator()
        sub.type = 'sine'
        sub.frequency.setValueAtTime(s.kind === 'jab' ? 130 : 105, 0)
        sub.frequency.exponentialRampToValueAtTime(38, s.dur)
        const subGain = offline.createGain()
        subGain.gain.setValueAtTime(0.001, 0)
        subGain.gain.linearRampToValueAtTime(s.kind === 'jab' ? 0.14 : 0.32, s.attack)
        subGain.gain.exponentialRampToValueAtTime(0.001, s.dur)

        const env = offline.createGain()
        env.gain.setValueAtTime(0.001, 0)
        env.gain.linearRampToValueAtTime(s.gain, s.attack)
        env.gain.exponentialRampToValueAtTime(0.001, s.dur)

        src.connect(bp)
        bp.connect(env)
        sub.connect(subGain)
        subGain.connect(env)
        env.connect(offline.destination)

        src.start(0, 0, s.dur + 0.02)
        sub.start(0)
        sub.stop(s.dur + 0.02)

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
    if (now - this.lastWhooshTime < 0.1) {
      this.whooshesThrottled++
      return
    }
    this.lastWhooshTime = now
    this.whooshesPlayed++

    const src = this.ctx.createBufferSource()
    src.buffer = buf
    src.playbackRate.value = this.getPitchScale() * (0.93 + Math.random() * 0.14)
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
    const dur = 0.18 / p

    const noise = ctx.createBufferSource()
    noise.buffer = this.sharedNoiseBuffer

    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.Q.value = 2.2
    bp.frequency.setValueAtTime(750 * p, now)
    bp.frequency.exponentialRampToValueAtTime(2400 * p, now + dur)

    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0.001, now)
    gain.gain.linearRampToValueAtTime(0.45, now + 0.018)
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur)

    noise.connect(bp)
    bp.connect(gain)
    this.routeToMaster(gain)
    this.trackNodeStart(3)

    noise.onended = () => {
      noise.disconnect()
      bp.disconnect()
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
    const dur = 0.16 / p

    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sawtooth'
    osc.frequency.setValueAtTime((direction === 'up' ? 185 : 390) * p, now)
    osc.frequency.exponentialRampToValueAtTime((direction === 'up' ? 520 : 165) * p, now + dur)

    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 1350 * p

    gain.gain.setValueAtTime(0.001, now)
    gain.gain.linearRampToValueAtTime(0.085, now + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur)

    osc.connect(lp)
    lp.connect(gain)
    this.routeToMaster(gain)
    this.trackNodeStart(3)

    osc.onended = () => {
      osc.disconnect()
      lp.disconnect()
      gain.disconnect()
      this.trackNodeEnd(3)
    }
    osc.start(now)
    osc.stop(now + dur + 0.01)
  }

  public playBell(type: 'start' | 'ko') {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return
    const strikes = type === 'ko' ? [0.08, 0.34, 0.60] : [0]
    strikes.forEach((delay) => this.triggerSingleBellStrike(delay, type === 'ko' ? 1.15 : 1.55))
    this.swellCrowd(type === 'ko' ? 0.16 : 0.11, type === 'ko' ? 1.1 : 0.6)
  }

  private triggerSingleBellStrike(delaySec: number, decaySec: number) {
    if (!this.ctx) return
    const ctx = this.ctx
    const t0 = ctx.currentTime + delaySec
    // Deep arena ring bell partials
    const partials = [520, 815, 1245, 1890, 2760]

    partials.forEach((freq, idx) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = idx % 2 === 0 ? 'sine' : 'triangle'
      osc.frequency.setValueAtTime(freq, t0)

      const amp = 0.28 / (idx + 0.75)
      const dur = decaySec / (1 + idx * 0.32)
      gain.gain.setValueAtTime(0.001, t0)
      gain.gain.linearRampToValueAtTime(amp, t0 + 0.005)
      gain.gain.exponentialRampToValueAtTime(0.0006, t0 + dur)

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
    const dur = type === 'result' ? 0.72 : 0.48

    const sub = ctx.createOscillator()
    const subGain = ctx.createGain()
    sub.type = 'sine'
    sub.frequency.setValueAtTime(type === 'result' ? 135 : 105, now)
    sub.frequency.exponentialRampToValueAtTime(24, now + dur)

    subGain.gain.setValueAtTime(0.001, now)
    subGain.gain.linearRampToValueAtTime(type === 'result' ? 0.72 : 0.52, now + 0.012)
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
    this.swellCrowd(type === 'result' ? 0.15 : 0.09, 0.55)
  }

  // Alias so call sites can say what they mean
  public playFallingThud(intensity = 1) {
    this.playImpact('mat_slam', intensity)
  }

  public playImpact(severity: ImpactSoundKind, intensity = 1) {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running' || !this.sharedNoiseBuffer) return

    // Falling / mat_slam gets its own dedicated body + mat sound.
    // It must NOT go through the robot clang / spark path.
    if (severity === 'mat_slam') {
      this.playMatSlam(intensity)
      return
    }

    this.impactsPlayed++
    const ctx = this.ctx
    const now = ctx.currentTime
    const pitchScale = this.getPitchScale()
    const isBig = severity === 'crushing'

    if (isBig || severity === 'clash') {
      this.swellCrowd(isBig ? 0.17 : 0.12, isBig ? 0.75 : 0.45)
    }

    // 1. Sub-bass chest punch
    const subOsc = ctx.createOscillator()
    const subGain = ctx.createGain()
    subOsc.type = 'sine'
    const baseFreq =
      severity === 'crushing'
        ? 118
        : severity === 'heavy'
          ? 145
          : 180
    const subDur = (isBig ? 0.52 : 0.25) / pitchScale
    subOsc.frequency.setValueAtTime(baseFreq * pitchScale, now)
    subOsc.frequency.exponentialRampToValueAtTime(20 * pitchScale, now + subDur)
    subGain.gain.setValueAtTime(isBig ? 0.88 : severity === 'blocked' ? 0.3 : 0.58, now)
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

    // 2. Armored robot / cage metallic transient
    const clangFreqs =
      severity === 'clash'
        ? [1040, 1620, 2380, 3190]
        : severity === 'blocked'
          ? [890, 1410, 2110]
          : isBig
            ? [480, 820, 1360]
            : [640, 1080]
    const clangDur =
      severity === 'clash'
        ? 0.42
        : isBig
          ? 0.34
          : severity === 'blocked'
            ? 0.16
            : 0.18

    clangFreqs.forEach((freq, i) => {
      const mOsc = ctx.createOscillator()
      const mGain = ctx.createGain()
      mOsc.type = i % 2 === 0 ? 'triangle' : 'sawtooth'
      mOsc.frequency.setValueAtTime(freq * pitchScale, now)
      mOsc.frequency.exponentialRampToValueAtTime(freq * 0.64 * pitchScale, now + clangDur)

      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = freq * 1.1 * pitchScale
      bp.Q.value = severity === 'clash' ? 8.0 : 5.0

      const peakGain =
        severity === 'clash'
          ? 0.32 / (i * 0.4 + 1)
          : isBig
            ? 0.28 / (i * 0.4 + 1)
            : severity === 'blocked'
              ? 0.2
              : 0.16
      mGain.gain.setValueAtTime(peakGain, now)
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

    // 3. Sharp spark/shrapnel crack
    const dur = isBig ? 0.22 : 0.1
    const noise = ctx.createBufferSource()
    noise.buffer = this.sharedNoiseBuffer
    const hp = ctx.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.value = 1750 * pitchScale
    const nGain = ctx.createGain()
    nGain.gain.setValueAtTime(isBig ? 0.5 : 0.26, now)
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

    // 4. Arena shockwave wash on heavy hits & clashes
    if (isBig || severity === 'clash') {
      const roarDur = 0.85
      const roar = ctx.createBufferSource()
      roar.buffer = this.sharedNoiseBuffer
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = 460
      bp.Q.value = 0.85

      const rGain = ctx.createGain()
      rGain.gain.setValueAtTime(0.001, now)
      rGain.gain.linearRampToValueAtTime(isBig ? 0.2 : 0.14, now + 0.09)
      rGain.gain.exponentialRampToValueAtTime(0.001, now + roarDur)

      roar.connect(bp)
      bp.connect(rGain)
      this.routeToMaster(rGain)
      this.trackNodeStart(3)

      roar.onended = () => {
        roar.disconnect()
        bp.disconnect()
        rGain.disconnect()
        this.trackNodeEnd(3)
      }
      roar.start(now, this.randomNoiseOffset(roarDur + 0.02), roarDur + 0.02)
    }
  }

  private playMatSlam(intensity = 1) {
    if (!this.ctx || !this.sharedNoiseBuffer) return
    this.impactsPlayed++

    const ctx = this.ctx
    const now = ctx.currentTime
    const p = this.getPitchScale()
    const vol = Math.max(0.5, Math.min(1.6, intensity))
    // Tiny human variation so every fall doesn't sound like a sample loop
    const vary = 0.96 + Math.random() * 0.08

    this.swellCrowd(0.18, 0.8)

    // 1. Main body weight — deep sub drop, no click, long decay
    {
      const subDur = 0.68 / p
      const sub = ctx.createOscillator()
      const subGain = ctx.createGain()
      sub.type = 'sine'
      sub.frequency.setValueAtTime(72 * p * vary, now)
      sub.frequency.exponentialRampToValueAtTime(26 * p, now + subDur)
      subGain.gain.setValueAtTime(0.001, now)
      subGain.gain.linearRampToValueAtTime(1.0 * vol, now + 0.008)
      subGain.gain.exponentialRampToValueAtTime(0.001, now + subDur)
      sub.connect(subGain)
      this.routeToMaster(subGain)
      this.trackNodeStart(2)
      sub.onended = () => {
        sub.disconnect()
        subGain.disconnect()
        this.trackNodeEnd(2)
      }
      sub.start(now)
      sub.stop(now + subDur + 0.02)
    }

    // 2. Mat thud — dull lowpassed noise, NOT a spark crack
    {
      const dur = 0.32 / p
      const noise = ctx.createBufferSource()
      noise.buffer = this.sharedNoiseBuffer
      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = 420 * p
      lp.Q.value = 0.7
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.001, now)
      g.gain.linearRampToValueAtTime(0.72 * vol, now + 0.01)
      g.gain.exponentialRampToValueAtTime(0.001, now + dur)
      noise.connect(lp)
      lp.connect(g)
      this.routeToMaster(g)
      this.trackNodeStart(3)
      noise.onended = () => {
        noise.disconnect()
        lp.disconnect()
        g.disconnect()
        this.trackNodeEnd(3)
      }
      noise.start(now, this.randomNoiseOffset(dur + 0.02), dur + 0.02)
    }

    // 3. Mat membrane — the mat flexing / ringing low after the hit
    {
      const dur = 0.5 / p
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(105 * p * vary, now)
      osc.frequency.exponentialRampToValueAtTime(48 * p, now + dur)
      g.gain.setValueAtTime(0.001, now)
      g.gain.linearRampToValueAtTime(0.42 * vol, now + 0.012)
      g.gain.exponentialRampToValueAtTime(0.001, now + dur)
      osc.connect(g)
      this.routeToMaster(g)
      this.trackNodeStart(2)
      osc.onended = () => {
        osc.disconnect()
        g.disconnect()
        this.trackNodeEnd(2)
      }
      osc.start(now)
      osc.stop(now + dur + 0.02)
    }

    // 4. Low rumble wash — weight pressing into the mat
    {
      const dur = 0.62 / p
      const roar = ctx.createBufferSource()
      roar.buffer = this.sharedNoiseBuffer
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = 175 * p
      bp.Q.value = 0.65
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.001, now)
      g.gain.linearRampToValueAtTime(0.22 * vol, now + 0.06)
      g.gain.exponentialRampToValueAtTime(0.001, now + dur)
      roar.connect(bp)
      bp.connect(g)
      this.routeToMaster(g)
      this.trackNodeStart(3)
      roar.onended = () => {
        roar.disconnect()
        bp.disconnect()
        g.disconnect()
        this.trackNodeEnd(3)
      }
      roar.start(now, this.randomNoiseOffset(dur + 0.02), dur + 0.02)
    }

    // 5. Cloth / air exhale — soft, short, sells that it's a body
    {
      const t0 = now + 0.015
      const dur = 0.22 / p
      const noise = ctx.createBufferSource()
      noise.buffer = this.sharedNoiseBuffer
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = 780 * p
      bp.Q.value = 0.8
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.001, t0)
      g.gain.linearRampToValueAtTime(0.13 * vol, t0 + 0.02)
      g.gain.exponentialRampToValueAtTime(0.001, t0 + dur)
      noise.connect(bp)
      bp.connect(g)
      this.routeToMaster(g)
      this.trackNodeStart(3)
      noise.onended = () => {
        noise.disconnect()
        bp.disconnect()
        g.disconnect()
        this.trackNodeEnd(3)
      }
      noise.start(t0, this.randomNoiseOffset(dur + 0.02), dur + 0.02)
    }

    // 6. Settle bounce — second, quieter thump as the body settles
    // This is what makes it feel like a fall, not a single punch.
    {
      const t1 = now + 0.13 + Math.random() * 0.03
      const subDur = 0.42 / p
      const sub = ctx.createOscillator()
      const subGain = ctx.createGain()
      sub.type = 'sine'
      sub.frequency.setValueAtTime(58 * p * vary, t1)
      sub.frequency.exponentialRampToValueAtTime(30 * p, t1 + subDur)
      subGain.gain.setValueAtTime(0.001, t1)
      subGain.gain.linearRampToValueAtTime(0.42 * vol, t1 + 0.01)
      subGain.gain.exponentialRampToValueAtTime(0.001, t1 + subDur)
      sub.connect(subGain)
      this.routeToMaster(subGain)
      this.trackNodeStart(2)
      sub.onended = () => {
        sub.disconnect()
        subGain.disconnect()
        this.trackNodeEnd(2)
      }
      sub.start(t1)
      sub.stop(t1 + subDur + 0.02)

      const dur = 0.18 / p
      const noise = ctx.createBufferSource()
      noise.buffer = this.sharedNoiseBuffer
      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = 230 * p
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.001, t1)
      g.gain.linearRampToValueAtTime(0.24 * vol, t1 + 0.008)
      g.gain.exponentialRampToValueAtTime(0.001, t1 + dur)
      noise.connect(lp)
      lp.connect(g)
      this.routeToMaster(g)
      this.trackNodeStart(3)
      noise.onended = () => {
        noise.disconnect()
        lp.disconnect()
        g.disconnect()
        this.trackNodeEnd(3)
      }
      noise.start(t1, this.randomNoiseOffset(dur + 0.02), dur + 0.02)
    }
  }

  public dispose() {
    if (this.ctx) this.ctx.close().catch(() => {})
  }
}