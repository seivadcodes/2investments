import * as THREE from 'three'

export type RecorderCameraMode =
  | 'auto'
  | 'free'
  | 'wide'
  | 'hero_ots'
  | 'rival_low'
  | 'top'

export interface RecorderBeatContext {
  beatIndex: number
  phaseTime: number
  duration: number
  isExchange: boolean
  isKnockdown: boolean
  attackerSide: 'hero' | 'rival'
  targetPart: 'chin' | 'body'
  hitWaves: {
    time: number
    limb: 'left' | 'right'
    severity: 'light' | 'heavy' | 'crushing'
  }[]
}

export interface ArenaRecorderDeps {
  renderer: THREE.WebGLRenderer
  camera: THREE.PerspectiveCamera
  getAudioStream: () => MediaStreamAudioDestinationNode | null
  ensureAudio: () => void
  getCameraMode: () => RecorderCameraMode
  setCameraMode: (mode: RecorderCameraMode) => void
  isPlaying: () => boolean
  setPlaying: (playing: boolean) => void
  onStateChange?: (state: { isRecording: boolean; elapsedSeconds: number }) => void
}

export interface ArenaRecorderOptions {
  width?: number
  height?: number
  fps?: number
  videoBitsPerSecond?: number
  audioBitsPerSecond?: number
  /** Minimum seconds between automatic camera cuts so cuts feel intentional */
  minCutHoldSeconds?: number
}

const DEFAULT_OPTIONS: Required<ArenaRecorderOptions> = {
  width: 1920,
  height: 1080,
  fps: 60,
  videoBitsPerSecond: 16_000_000,
  audioBitsPerSecond: 128_000,
  minCutHoldSeconds: 0.42,
}

export class ArenaRecorder {
  private readonly deps: ArenaRecorderDeps
  private readonly opts: Required<ArenaRecorderOptions>

  private recording = false
  private previousMode: RecorderCameraMode = 'auto'
  private mediaRecorder: MediaRecorder | null = null
  private chunks: Blob[] = []
  private canvasStream: MediaStream | null = null

  private elapsedSeconds = 0
  private tickTimer: number | null = null
  private cutCooldown = 0
  private lastCutKey = ''

  constructor(deps: ArenaRecorderDeps, options?: ArenaRecorderOptions) {
    this.deps = deps
    this.opts = { ...DEFAULT_OPTIONS, ...options }
  }

  public get isRecording(): boolean {
    return this.recording
  }

  public getElapsedSeconds(): number {
    return this.elapsedSeconds
  }

  /**
   * Call from the animation loop using frame delta (`rawDt`) and current beat state.
   * Automatically switches angles on knockdowns, crushing/heavy hit waves, and exchanges.
   */
  public update(rawDt: number, beat: RecorderBeatContext): void {
    if (!this.recording) return

    if (this.cutCooldown > 0) {
      this.cutCooldown = Math.max(0, this.cutCooldown - rawDt)
    }

    const nextMode = this.resolveSmartCameraAngle(beat)
    if (nextMode && nextMode !== this.deps.getCameraMode()) {
      this.deps.setCameraMode(nextMode)
      this.cutCooldown = this.opts.minCutHoldSeconds
    }
  }

  public start(): void {
    if (this.recording) return

    this.previousMode = this.deps.getCameraMode()
    this.cutCooldown = 0
    this.lastCutKey = ''

    this.deps.ensureAudio()
    this.applyCaptureResolution()

    this.canvasStream = this.deps.renderer.domElement.captureStream(this.opts.fps)
    const audioDest = this.deps.getAudioStream()
    const audioTracks = audioDest ? audioDest.stream.getAudioTracks() : []

    const combinedStream = new MediaStream([
      ...this.canvasStream.getVideoTracks(),
      ...audioTracks,
    ])

    const mimeType = this.pickSupportedMimeType()
    const recorderOptions: MediaRecorderOptions = {
      videoBitsPerSecond: this.opts.videoBitsPerSecond,
      audioBitsPerSecond: this.opts.audioBitsPerSecond,
      ...(mimeType ? { mimeType } : {}),
    }

    this.chunks = []
    const recorder = new MediaRecorder(combinedStream, recorderOptions)

    recorder.ondataavailable = (event: BlobEvent) => {
      if (event.data && event.data.size > 0) {
        this.chunks.push(event.data)
      }
    }

    recorder.onstop = () => {
      this.finalizeDownload(recorder.mimeType || mimeType || 'video/mp4')
      this.cleanupCaptureState()
    }

    this.mediaRecorder = recorder
    this.recording = true
    this.elapsedSeconds = 0
    this.emitState()

    this.tickTimer = window.setInterval(() => {
      if (!this.recording) return
      this.elapsedSeconds += 1
      this.emitState()
    }, 1000)

    if (!this.deps.isPlaying()) {
      this.deps.setPlaying(true)
    }

    recorder.start(250)
  }

  public stop(): void {
    if (!this.recording) return
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      this.mediaRecorder.stop()
    } else {
      this.cleanupCaptureState()
    }
  }

  public dispose(): void {
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      this.mediaRecorder.onstop = null
      this.mediaRecorder.stop()
    }
    this.cleanupCaptureState()
  }

  private resolveSmartCameraAngle(beat: RecorderBeatContext): RecorderCameraMode | null {
    // 1. Knockdown sequence: low dramatic angle on impact, overhead check during recovery/count
    if (beat.isKnockdown) {
      const kdKey = `${beat.beatIndex}_kd_${beat.phaseTime >= 1.15 ? 'top' : 'low'}`
      if (kdKey !== this.lastCutKey) {
        this.lastCutKey = kdKey
        return beat.phaseTime >= 1.15 ? 'top' : 'rival_low'
      }
      return null
    }

    // 2. Active hit wave anticipation / impact within an exchange
    if (beat.isExchange) {
      for (let i = 0; i < beat.hitWaves.length; i++) {
        const hw = beat.hitWaves[i]
        // Lead the punch by ~0.14s so the camera is settled right at the impact frame
        const cueStart = Math.max(0, hw.time - 0.14)
        const cueEnd = hw.time + 0.22

        if (beat.phaseTime >= cueStart && beat.phaseTime <= cueEnd) {
          const waveKey = `${beat.beatIndex}_wave_${i}`
          if (waveKey !== this.lastCutKey && this.cutCooldown <= 0) {
            this.lastCutKey = waveKey
            if (hw.severity === 'crushing') {
              return beat.targetPart === 'body' ? 'rival_low' : 'hero_ots'
            }
            if (hw.severity === 'heavy') {
              return beat.attackerSide === 'hero' ? 'hero_ots' : 'rival_low'
            }
            return 'auto'
          }
        }
      }
    }

    // 3. Footwork / range-finding: widen out so movement around the cage reads clearly
    if (!beat.isExchange && this.cutCooldown <= 0) {
      const footworkKey = `${beat.beatIndex}_footwork`
      if (footworkKey !== this.lastCutKey) {
        this.lastCutKey = footworkKey
        return beat.beatIndex % 3 === 0 ? 'wide' : 'auto'
      }
    }

    return null
  }

  private applyCaptureResolution(): void {
    const { renderer, camera } = this.deps
    renderer.setPixelRatio(1)
    renderer.setSize(this.opts.width, this.opts.height, false)
    camera.aspect = this.opts.width / this.opts.height
    camera.updateProjectionMatrix()
  }

  public restoreViewportResolution(): void {
    const { renderer, camera } = this.deps
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(window.innerWidth, window.innerHeight)
    camera.aspect = window.innerWidth / window.innerHeight
    camera.updateProjectionMatrix()
  }

  private pickSupportedMimeType(): string {
    const candidates = [
      'video/mp4;codecs=avc1,mp4a.40.2',
      'video/mp4',
      'video/webm;codecs=vp9,opus',
      'video/webm',
    ]
    return candidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? ''
  }

  private finalizeDownload(actualMime: string): void {
    if (this.chunks.length === 0) return
    const ext = actualMime.includes('webm') ? 'webm' : 'mp4'
    const blob = new Blob(this.chunks, { type: actualMime })
    const url = URL.createObjectURL(blob)

    const link = document.createElement('a')
    link.href = url
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    link.download = `arena-smart-1080p60-${stamp}.${ext}`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }

  private cleanupCaptureState(): void {
    if (this.tickTimer !== null) {
      window.clearInterval(this.tickTimer)
      this.tickTimer = null
    }
    if (this.canvasStream) {
      this.canvasStream.getVideoTracks().forEach((track) => track.stop())
      this.canvasStream = null
    }
    this.mediaRecorder = null
    this.chunks = []
    this.elapsedSeconds = 0

    const wasRecording = this.recording
    this.recording = false

    if (wasRecording) {
      this.deps.setCameraMode(this.previousMode)
      this.restoreViewportResolution()
    }
    this.emitState()
  }

  private emitState(): void {
    this.deps.onStateChange?.({
      isRecording: this.recording,
      elapsedSeconds: this.elapsedSeconds,
    })
  }
}