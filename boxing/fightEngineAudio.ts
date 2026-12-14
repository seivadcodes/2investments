export type SwingKind = 'jab' | 'heavy' | 'kick'
export type ImpactSoundKind = 'light' | 'heavy' | 'crushing' | 'mat_slam' | 'blocked' | 'clash'

const OPTIONAL_SAMPLES: Record<string, string> = {
  whoosh_jab: '/sfx/whoosh_jab.mp3',
  whoosh_heavy: '/sfx/whoosh_heavy.mp3',
  whoosh_kick: '/sfx/whoosh_kick.mp3',
  evade: '/sfx/evade.mp3',
  bell_start: '/sfx/bell_start.mp3',
  bell_ko: '/sfx/bell_ko.mp3',
  card_slam: '/sfx/card_slam.mp3',
}

export class ArenaAudio {
  private ctx: AudioContext | null = null
  private dest: MediaStreamAudioDestinationNode | null = null
  private enabled = true
  private playbackSpeed = 1
  private onUnlock?: () => void

  private sampleBuffers = new Map<string, AudioBuffer | null>()
  private samplesChecked = false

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
      this.ctx = new Ctx()
      this.dest = this.ctx.createMediaStreamDestination()

      const keepAliveOsc = this.ctx.createOscillator()
      const keepAliveGain = this.ctx.createGain()
      keepAliveOsc.frequency.value = 1
      keepAliveGain.gain.value = 0.00001
      keepAliveOsc.connect(keepAliveGain)
      keepAliveGain.connect(this.dest)
      keepAliveOsc.start()

      void this.preloadOptionalSamples()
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

  private async preloadOptionalSamples() {
    if (this.samplesChecked || !this.ctx) return
    this.samplesChecked = true

    for (const [key, url] of Object.entries(OPTIONAL_SAMPLES)) {
      try {
        const res = await fetch(url)
        if (!res.ok) {
          this.sampleBuffers.set(key, null)
          continue
        }
        const arr = await res.arrayBuffer()
        const decoded = await this.ctx.decodeAudioData(arr)
        this.sampleBuffers.set(key, decoded)
      } catch {
        this.sampleBuffers.set(key, null)
      }
    }
  }

  private tryPlaySample(key: string, volume = 0.75, pitchJitter = 0.06): boolean {
    if (!this.ctx || this.ctx.state !== 'running') return false
    const buf = this.sampleBuffers.get(key)
    if (!buf) return false

    const src = this.ctx.createBufferSource()
    src.buffer = buf
    const jitter = 1 + (Math.random() * 2 - 1) * pitchJitter
    src.playbackRate.value = this.getPitchScale() * jitter

    const gain = this.ctx.createGain()
    gain.gain.value = volume
    src.connect(gain)
    this.routeToOutputs(gain)
    src.start(this.ctx.currentTime)
    return true
  }

  private getPitchScale(): number {
    return Math.max(0.45, Math.min(1.25, this.playbackSpeed))
  }

  private routeToOutputs(node: AudioNode) {
    if (!this.ctx) return
    node.connect(this.ctx.destination)
    if (this.dest) node.connect(this.dest)
  }

  private createNoiseBuffer(durationSec: number): AudioBuffer {
    const ctx = this.ctx!
    const len = Math.max(1, Math.floor(ctx.sampleRate * durationSec))
    const buf = ctx.createBuffer(1, len, ctx.sampleRate)
    const data = buf.getChannelData(0)
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1
    }
    return buf
  }

  // =========================================================================
  // 1. MOVIE-STYLE SWING / MISS WHOOSH (Clear Air Whip + Low Doppler Sweep)
  // =========================================================================
  public playSwingWhoosh(kind: SwingKind) {
    if (!this.enabled) return
    this.ensureAudio()
    if (!this.ctx || this.ctx.state !== 'running') return

    const sampleKey = `whoosh_${kind}`
    if (this.tryPlaySample(sampleKey, kind === 'kick' ? 0.85 : 0.7)) return

    const ctx = this.ctx
    const now = ctx.currentTime
    const p = this.getPitchScale()
    const jitter = 0.94 + Math.random() * 0.12

    const dur = (kind === 'kick' ? 0.3 : kind === 'heavy' ? 0.23 : 0.15) / p
    const startFreq = (kind === 'jab' ? 1800 : kind === 'heavy' ? 1300 : 1550) * p * jitter
    const peakFreq = (kind === 'jab' ? 760 : kind === 'heavy' ? 460 : 580) * p * jitter
    const endFreq = (kind === 'jab' ? 210 : 120) * p
    const peakGain = kind === 'kick' ? 0.85 : kind === 'heavy' ? 0.72 : 0.55

    // Layer A: Broad air-whip noise sweep (low Q so it cuts loudly through the mix)
    const noise = ctx.createBufferSource()
    noise.buffer = this.createNoiseBuffer(dur + 0.03)

    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.Q.value = 1.25
    bp.frequency.setValueAtTime(startFreq, now)
    bp.frequency.exponentialRampToValueAtTime(peakFreq, now + dur * 0.42)
    bp.frequency.exponentialRampToValueAtTime(endFreq, now + dur)

    const env = ctx.createGain()
    env.gain.setValueAtTime(0.001, now)
    env.gain.linearRampToValueAtTime(peakGain, now + dur * 0.36)
    env.gain.exponentialRampToValueAtTime(0.001, now + dur)

    noise.connect(bp)
    bp.connect(env)
    this.routeToOutputs(env)
    noise.start(now)
    noise.stop(now + dur + 0.02)

    // Layer B: Low-end air pressure wave ("fwoom" chest feel)
    const subWhoosh = ctx.createOscillator()
    const subGain = ctx.createGain()
    subWhoosh.type = 'sine'
    subWhoosh.frequency.setValueAtTime((kind === 'jab' ? 185 : 155) * p, now)
    subWhoosh.frequency.exponentialRampToValueAtTime((kind === 'jab' ? 68 : 48) * p, now + dur)

    subGain.gain.setValueAtTime(0.001, now)
    subGain.gain.linearRampToValueAtTime(kind === 'kick' ? 0.34 : kind === 'heavy' ? 0.28 : 0.18, now + dur * 0.35)
    subGain.gain.exponentialRampToValueAtTime(0.001, now + dur)

    subWhoosh.connect(subGain)
    this.routeToOutputs(subGain)
    subWhoosh.start(now)
    subWhoosh.stop(now + dur + 0.02)

    // Layer C: Hydraulic actuator whine on heavy punches & kicks
    if (kind !== 'jab') {
      const servo = ctx.createOscillator()
      const sGain = ctx.createGain()
      servo.type = 'triangle'
      servo.frequency.setValueAtTime((kind === 'kick' ? 310 : 230) * p, now)
      servo.frequency.exponentialRampToValueAtTime((kind === 'kick' ? 720 : 510) * p, now + dur * 0.72)

      sGain.gain.setValueAtTime(0.001, now)
      sGain.gain.linearRampToValueAtTime(0.075, now + dur * 0.28)
      sGain.gain.exponentialRampToValueAtTime(0.001, now + dur * 0.9)

      servo.connect(sGain)
      this.routeToOutputs(sGain)
      servo.start(now)
      servo.stop(now + dur + 0.02)
    }
  }

  // =========================================================================
  // 2. DODGE / SLIP AIR ZIP
  // =========================================================================
  public playEvade() {
    if (!this.enabled) return
    this.ensureAudio()
    if (!this.ctx || this.ctx.state !== 'running') return
    if (this.tryPlaySample('evade', 0.65)) return

    const ctx = this.ctx
    const now = ctx.currentTime
    const p = this.getPitchScale()
    const dur = 0.17 / p

    const noise = ctx.createBufferSource()
    noise.buffer = this.createNoiseBuffer(dur + 0.02)

    const hp = ctx.createBiquadFilter()
    hp.type = 'bandpass'
    hp.Q.value = 1.8
    hp.frequency.setValueAtTime(620 * p, now)
    hp.frequency.exponentialRampToValueAtTime(1950 * p, now + dur)

    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0.001, now)
    gain.gain.linearRampToValueAtTime(0.38, now + dur * 0.3)
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur)

    noise.connect(hp)
    hp.connect(gain)
    this.routeToOutputs(gain)
    noise.start(now)
    noise.stop(now + dur + 0.01)
  }

  // =========================================================================
  // 3. ROBOTIC ACTUATOR SERVO (BLOCK / STAND-UP)
  // =========================================================================
  public playServo(direction: 'up' | 'down' = 'up') {
    if (!this.enabled) return
    this.ensureAudio()
    if (!this.ctx || this.ctx.state !== 'running') return

    const ctx = this.ctx
    const now = ctx.currentTime
    const p = this.getPitchScale()
    const dur = 0.15 / p

    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'triangle'
    const f0 = (direction === 'up' ? 210 : 420) * p
    const f1 = (direction === 'up' ? 460 : 190) * p
    osc.frequency.setValueAtTime(f0, now)
    osc.frequency.exponentialRampToValueAtTime(f1, now + dur)

    gain.gain.setValueAtTime(0.001, now)
    gain.gain.linearRampToValueAtTime(0.07, now + dur * 0.2)
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur)

    osc.connect(gain)
    this.routeToOutputs(gain)
    osc.start(now)
    osc.stop(now + dur + 0.01)
  }

  // =========================================================================
  // 4. ARENA RING BELL (BOUT START & TRIPLE-CLANG KO)
  // =========================================================================
  public playBell(type: 'start' | 'ko') {
    if (!this.enabled) return
    this.ensureAudio()
    if (!this.ctx || this.ctx.state !== 'running') return

    const sampleKey = type === 'ko' ? 'bell_ko' : 'bell_start'
    if (this.tryPlaySample(sampleKey, 0.85, 0.01)) return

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

  // =========================================================================
  // 5. UFC BROADCAST CARD SLAM
  // =========================================================================
  public playCardSlam(type: 'intro' | 'result') {
    if (!this.enabled) return
    this.ensureAudio()
    if (!this.ctx || this.ctx.state !== 'running') return
    if (this.tryPlaySample('card_slam', 0.75, 0.02)) return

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

  // =========================================================================
  // 6. IMPACTS, BLOCKS, STEEL CLASHES & CRUSHING CROWD SWELL
  // =========================================================================
  public playImpact(severity: ImpactSoundKind) {
    if (!this.enabled) return
    this.ensureAudio()
    if (!this.ctx || this.ctx.state !== 'running') return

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
    noise.buffer = this.createNoiseBuffer(dur)
    const data = noise.buffer.getChannelData(0)
    for (let i = 0; i < data.length; i++) {
      data[i] *= Math.exp(-i / (ctx.sampleRate * 0.025))
    }
    const hp = ctx.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.value = 1800 * pitchScale
    const nGain = ctx.createGain()
    nGain.gain.setValueAtTime(severity === 'crushing' ? 0.42 : 0.22, now)
    nGain.gain.exponentialRampToValueAtTime(0.001, now + dur)
    noise.connect(hp)
    hp.connect(nGain)
    this.routeToOutputs(nGain)
    noise.start(now)

    if (severity === 'crushing' || severity === 'clash') {
      const roarDur = 0.75
      const roar = ctx.createBufferSource()
      roar.buffer = this.createNoiseBuffer(roarDur)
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
      roar.start(now)
      roar.stop(now + roarDur + 0.02)
    }
  }

  public dispose() {
    if (this.ctx) this.ctx.close().catch(() => {})
  }
}