export type SwingKind = 'jab' | 'heavy' | 'kick'
export type ImpactSoundKind = 'light' | 'heavy' | 'crushing' | 'mat_slam' | 'blocked' | 'clash'

export class ArenaAudio {
  private ctx: AudioContext | null = null
  private dest: MediaStreamAudioDestinationNode | null = null
  private sharedNoiseBuffer: AudioBuffer | null = null
  private enabled = true
  private playbackSpeed = 1
  private onUnlock?: () => void

  constructor(onUnlock?: () => void) {
    this.onUnlock = onUnlock
  }

  public setEnabled(enabled: boolean) {
    this.enabled = enabled
  }

  public setPlaybackSpeed(speed: number) {
    this.playbackSpeed = speed
  }

  public getStream = (): MediaStreamAudioDestinationNode | null => this.dest

  public ensureAudio = () => {
    if (typeof window === 'undefined') return
    if (!this.ctx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      this.ctx = new Ctx({ latencyHint: 'interactive' })
      this.dest = this.ctx.createMediaStreamDestination()

      // Pre-bake 2.5 seconds of white noise once so combat never allocates AudioBuffers
      const len = Math.floor(this.ctx.sampleRate * 2.5)
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate)
      const data = buf.getChannelData(0)
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1
      }
      this.sharedNoiseBuffer = buf

      const keepAliveOsc = this.ctx.createOscillator()
      const keepAliveGain = this.ctx.createGain()
      keepAliveOsc.frequency.value = 1
      keepAliveGain.gain.value = 0.00001
      keepAliveOsc.connect(keepAliveGain)
      keepAliveGain.connect(this.dest)
      keepAliveOsc.start()
    }

    if (this.ctx.state === 'suspended') {
      this.ctx
        .resume()
        .then(() => this.onUnlock?.())
        .catch(() => {})
    } else if (this.ctx.state === 'running') {
      this.onUnlock?.()
    }
  }

  private getPitchScale(): number {
    return Math.max(0.45, Math.min(1.25, this.playbackSpeed))
  }

  private routeToOutputs(node: AudioNode) {
    if (!this.ctx) return
    node.connect(this.ctx.destination)
    if (this.dest) node.connect(this.dest)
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

  public playSwingWhoosh(kind: SwingKind, intensity = 1.0) {
    if (!this.enabled) return
    this.ensureAudio()
    if (!this.ctx || this.ctx.state !== 'running' || !this.sharedNoiseBuffer) return

    const ctx = this.ctx
    const now = ctx.currentTime
    const p = this.getPitchScale()
    const jitter = 0.95 + Math.random() * 0.1

    const dur = (kind === 'kick' ? 0.24 : kind === 'heavy' ? 0.18 : 0.12) / p
    const attackSec = kind === 'kick' ? 0.026 : 0.018
    const startFreq = (kind === 'jab' ? 1950 : kind === 'heavy' ? 1400 : 1600) * p * jitter
    const peakFreq = (kind === 'jab' ? 780 : kind === 'heavy' ? 460 : 540) * p * jitter
    const endFreq = (kind === 'jab' ? 210 : 120) * p
    const peakGain = (kind === 'kick' ? 0.88 : kind === 'heavy' ? 0.74 : 0.56) * intensity

    const noise = ctx.createBufferSource()
    noise.buffer = this.sharedNoiseBuffer

    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.Q.value = 1.2
    bp.frequency.setValueAtTime(startFreq, now)
    bp.frequency.exponentialRampToValueAtTime(peakFreq, now + attackSec + 0.03)
    bp.frequency.exponentialRampToValueAtTime(endFreq, now + dur)

    const env = ctx.createGain()
    env.gain.setValueAtTime(0.001, now)
    env.gain.linearRampToValueAtTime(peakGain, now + attackSec)
    env.gain.exponentialRampToValueAtTime(0.001, now + dur)

    noise.connect(bp)
    bp.connect(env)
    this.routeToOutputs(env)
    noise.start(now, this.randomNoiseOffset(dur + 0.02), dur + 0.02)

    const subWhoosh = ctx.createOscillator()
    const subGain = ctx.createGain()
    subWhoosh.type = 'sine'
    subWhoosh.frequency.setValueAtTime((kind === 'jab' ? 190 : 155) * p, now)
    subWhoosh.frequency.exponentialRampToValueAtTime((kind === 'jab' ? 65 : 46) * p, now + dur)

    subGain.gain.setValueAtTime(0.001, now)
    subGain.gain.linearRampToValueAtTime(
      (kind === 'kick' ? 0.34 : kind === 'heavy' ? 0.28 : 0.18) * intensity,
      now + attackSec
    )
    subGain.gain.exponentialRampToValueAtTime(0.001, now + dur)

    subWhoosh.connect(subGain)
    this.routeToOutputs(subGain)
    subWhoosh.start(now)
    subWhoosh.stop(now + dur + 0.02)

    if (kind !== 'jab') {
      const servo = ctx.createOscillator()
      const sGain = ctx.createGain()
      servo.type = 'triangle'
      servo.frequency.setValueAtTime((kind === 'kick' ? 320 : 240) * p, now)
      servo.frequency.exponentialRampToValueAtTime(
        (kind === 'kick' ? 740 : 520) * p,
        now + dur * 0.75
      )

      sGain.gain.setValueAtTime(0.001, now)
      sGain.gain.linearRampToValueAtTime(0.075 * intensity, now + attackSec)
      sGain.gain.exponentialRampToValueAtTime(0.001, now + dur * 0.9)

      servo.connect(sGain)
      this.routeToOutputs(sGain)
      servo.start(now)
      servo.stop(now + dur + 0.02)
    }
  }

  public playEvade() {
    if (!this.enabled) return
    this.ensureAudio()
    if (!this.ctx || this.ctx.state !== 'running' || !this.sharedNoiseBuffer) return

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
    this.routeToOutputs(gain)
    noise.start(now, this.randomNoiseOffset(dur + 0.02), dur + 0.02)
  }

  public playServo(direction: 'up' | 'down' = 'up') {
    if (!this.enabled) return
    this.ensureAudio()
    if (!this.ctx || this.ctx.state !== 'running') return

    const ctx = this.ctx
    const now = ctx.currentTime
    const p = this.getPitchScale()
    const dur = 0.14 / p

    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'triangle'
    const f0 = (direction === 'up' ? 210 : 420) * p
    const f1 = (direction === 'up' ? 460 : 190) * p
    osc.frequency.setValueAtTime(f0, now)
    osc.frequency.exponentialRampToValueAtTime(f1, now + dur)

    gain.gain.setValueAtTime(0.001, now)
    gain.gain.linearRampToValueAtTime(0.07, now + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur)

    osc.connect(gain)
    this.routeToOutputs(gain)
    osc.start(now)
    osc.stop(now + dur + 0.01)
  }

  public playBell(type: 'start' | 'ko') {
    if (!this.enabled) return
    this.ensureAudio()
    if (!this.ctx || this.ctx.state !== 'running') return

    const strikes = type === 'ko' ? [0, 0.22, 0.44] : [0]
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
      this.routeToOutputs(gain)
      osc.start(t0)
      osc.stop(t0 + dur + 0.02)
    })
  }

  public playCardSlam(type: 'intro' | 'result') {
    if (!this.enabled) return
    this.ensureAudio()
    if (!this.ctx || this.ctx.state !== 'running') return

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
    this.routeToOutputs(subGain)
    sub.start(now)
    sub.stop(now + dur + 0.02)
  }

  public playImpact(severity: ImpactSoundKind) {
    if (!this.enabled) return
    this.ensureAudio()
    if (!this.ctx || this.ctx.state !== 'running' || !this.sharedNoiseBuffer) return

    const ctx = this.ctx
    const now = ctx.currentTime
    const pitchScale = this.getPitchScale()

    const subOsc = ctx.createOscillator()
    const subGain = ctx.createGain()
    subOsc.type = 'triangle'
    const baseFreq =
      severity === 'mat_slam'
        ? 75
        : severity === 'crushing'
          ? 110
          : severity === 'heavy'
            ? 140
            : 175
    const subDur =
      (severity === 'crushing' || severity === 'mat_slam' ? 0.42 : 0.22) / pitchScale
    subOsc.frequency.setValueAtTime(baseFreq * pitchScale, now)
    subOsc.frequency.exponentialRampToValueAtTime(22 * pitchScale, now + subDur)
    subGain.gain.setValueAtTime(
      severity === 'crushing' || severity === 'mat_slam'
        ? 0.72
        : severity === 'blocked'
          ? 0.25
          : 0.48,
      now
    )
    subGain.gain.exponentialRampToValueAtTime(0.001, now + subDur)
    subOsc.connect(subGain)
    this.routeToOutputs(subGain)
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
      this.routeToOutputs(mGain)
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
    this.routeToOutputs(nGain)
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
      this.routeToOutputs(rGain)
      roar.start(now, this.randomNoiseOffset(roarDur + 0.02), roarDur + 0.02)
    }
  }

  public dispose() {
    if (this.ctx) this.ctx.close().catch(() => {})
  }
}