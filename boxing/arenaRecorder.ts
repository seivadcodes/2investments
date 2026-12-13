import * as THREE from 'three'

export type RecorderCameraMode =
  | 'auto'
  | 'free'
  | 'wide'
  | 'hero_ots'
  | 'rival_low'
  | 'top'

export interface RecorderFighterHud {
  codeName: string
  countryName: string
  countryCode: string
  flagUrl: string
  tier: 'premier' | 'qualifier' | 'junior'
  hp: number
  maxHp: number
  stamina: number
  streak: number
}

export interface RecorderHudData {
  roundLabel: string
  boutNumber: number
  roundTime: number
  statusText: string
  lastTierEvent?: string | null
  upNextText: string
  hero: RecorderFighterHud
  rival: RecorderFighterHud
}

export interface ArenaRecorderDeps {
  renderer: THREE.WebGLRenderer
  camera: THREE.PerspectiveCamera
  getAudioStream: () => MediaStreamAudioDestinationNode | null
  ensureAudio: () => void
  getCameraMode?: () => RecorderCameraMode
  setCameraMode?: (mode: RecorderCameraMode) => void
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
}

const DEFAULT_OPTIONS: Required<ArenaRecorderOptions> = {
  width: 1920,
  height: 1080,
  fps: 60,
  videoBitsPerSecond: 18_000_000,
  audioBitsPerSecond: 128_000,
}

const TIER_COLORS: Record<'premier' | 'qualifier' | 'junior', { bg: string; text: string }> = {
  premier: { bg: '#d97706', text: '#fef3c7' },
  qualifier: { bg: '#0284c7', text: '#e0f2fe' },
  junior: { bg: '#15803d', text: '#dcfce7' },
}

export class ArenaRecorder {
  private readonly deps: ArenaRecorderDeps
  private readonly opts: Required<ArenaRecorderOptions>

  private recording = false
  private mediaRecorder: MediaRecorder | null = null
  private chunks: Blob[] = []
  private canvasStream: MediaStream | null = null

  private compCanvas: HTMLCanvasElement
  private compCtx: CanvasRenderingContext2D
  private flagImgCache = new Map<string, HTMLImageElement>()

  private elapsedSeconds = 0
  private tickTimer: number | null = null

  constructor(deps: ArenaRecorderDeps, options?: ArenaRecorderOptions) {
    this.deps = deps
    this.opts = { ...DEFAULT_OPTIONS, ...options }

    this.compCanvas = document.createElement('canvas')
    this.compCanvas.width = this.opts.width
    this.compCanvas.height = this.opts.height
    this.compCtx = this.compCanvas.getContext('2d')!
  }

  public get isRecording(): boolean {
    return this.recording
  }

  public getElapsedSeconds(): number {
    return this.elapsedSeconds
  }

  /** Kept for backward compatibility; DirectorBot now owns all camera cuts. */
  public update(_rawDt?: number, _beat?: unknown): void {}

  /**
   * Call immediately AFTER `renderer.render(scene, camera)` each frame.
   * Composites the 3D arena + broadcast HUD onto the 1080p capture canvas.
   */
  public captureFrame(hud: RecorderHudData): void {
    if (!this.recording) return

    const ctx = this.compCtx
    const W = this.opts.width
    const H = this.opts.height

    // 1. Draw the 3D WebGL frame
    ctx.drawImage(this.deps.renderer.domElement, 0, 0, W, H)

    // 2. Draw Broadcast Top Bar (Corner A, Center Clock, Corner B)
    this.drawFighterBar(ctx, hud.hero, 'left', 48, 36, 620)
    this.drawCenterBug(ctx, hud, W / 2, 36)
    this.drawFighterBar(ctx, hud.rival, 'right', W - 48 - 620, 36, 620)

    // 3. Subtle Bottom-Right WRC Watermark / Up-Next Ticker
    if (hud.upNextText) {
      ctx.save()
      ctx.font = '700 18px Arial, sans-serif'
      const text = hud.upNextText.toUpperCase()
      const tw = ctx.measureText(text).width
      const bw = Math.min(W - 96, tw + 36)
      const bx = (W - bw) / 2
      const by = H - 56

      ctx.fillStyle = 'rgba(2, 6, 23, 0.72)'
      ctx.beginPath()
      ctx.roundRect(bx, by, bw, 34, 8)
      ctx.fill()
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)'
      ctx.lineWidth = 1.5
      ctx.stroke()

      ctx.fillStyle = '#7dd3fc'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(text, W / 2, by + 18)
      ctx.restore()
    }
  }

  public start(): void {
    if (this.recording) return

    this.deps.ensureAudio()
    this.applyCaptureResolution()

    this.canvasStream = this.compCanvas.captureStream(this.opts.fps)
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

  private getFlagImage(url: string): HTMLImageElement | null {
    if (!url) return null
    let img = this.flagImgCache.get(url)
    if (!img) {
      img = new Image()
      img.crossOrigin = 'anonymous'
      img.src = url
      this.flagImgCache.set(url, img)
    }
    return img.complete && img.naturalWidth > 0 ? img : null
  }

  private drawFighterBar(
    ctx: CanvasRenderingContext2D,
    f: RecorderFighterHud,
    side: 'left' | 'right',
    x: number,
    y: number,
    w: number
  ) {
    const h = 104
    const isLeft = side === 'left'
    const accent = isLeft ? '#38bdf8' : '#fb923c'

    ctx.save()

    // Card background
    ctx.fillStyle = 'rgba(2, 6, 23, 0.78)'
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, 12)
    ctx.fill()
    ctx.strokeStyle = isLeft ? 'rgba(56, 189, 248, 0.45)' : 'rgba(251, 146, 60, 0.45)'
    ctx.lineWidth = 2
    ctx.stroke()

    // Flag box
    const flagW = 76
    const flagH = 56
    const flagX = isLeft ? x + 16 : x + w - 16 - flagW
    const flagY = y + 24
    const flagImg = this.getFlagImage(f.flagUrl)
    if (flagImg) {
      ctx.drawImage(flagImg, flagX, flagY, flagW, flagH)
    } else {
      ctx.fillStyle = '#1e293b'
      ctx.fillRect(flagX, flagY, flagW, flagH)
    }
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)'
    ctx.lineWidth = 1.5
    ctx.strokeRect(flagX, flagY, flagW, flagH)

    // Text & Bar area
    const innerX = isLeft ? x + 108 : x + 18
    const innerW = w - 126

    // Fighter name + Tier badge
    ctx.font = '900 22px Arial Black, Impact, sans-serif'
    ctx.fillStyle = '#f8fafc'
    ctx.textAlign = isLeft ? 'left' : 'right'
    ctx.textBaseline = 'top'
    ctx.fillText(f.codeName, isLeft ? innerX : innerX + innerW, y + 14)

    // Country & Streak subline
    ctx.font = '700 14px Arial, sans-serif'
    ctx.fillStyle = accent
    const subText = `${f.countryName.toUpperCase()}  ·  ${f.tier.toUpperCase()}  ·  STK ${f.streak}`
    ctx.fillText(subText, isLeft ? innerX : innerX + innerW, y + 40)

    // Tier pill on opposite corner
    const tCol = TIER_COLORS[f.tier] ?? TIER_COLORS.premier
    const pillW = 88
    const pillH = 20
    const pillX = isLeft ? innerX + innerW - pillW : innerX
    const pillY = y + 14
    ctx.fillStyle = tCol.bg
    ctx.beginPath()
    ctx.roundRect(pillX, pillY, pillW, pillH, 5)
    ctx.fill()
    ctx.font = '800 11px Arial, sans-serif'
    ctx.fillStyle = tCol.text
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(f.tier.toUpperCase(), pillX + pillW / 2, pillY + pillH / 2 + 1)

    // HP Bar
    const hpRatio = Math.max(0, Math.min(1, f.hp / Math.max(1, f.maxHp)))
    const barY = y + 64
    const barH = 16
    ctx.fillStyle = '#1e293b'
    ctx.beginPath()
    ctx.roundRect(innerX, barY, innerW, barH, 4)
    ctx.fill()

    const hpGrad = ctx.createLinearGradient(innerX, 0, innerX + innerW, 0)
    if (isLeft) {
      hpGrad.addColorStop(0, '#0284c7')
      hpGrad.addColorStop(1, '#67e8f9')
    } else {
      hpGrad.addColorStop(0, '#fb923c')
      hpGrad.addColorStop(1, '#dc2626')
    }
    ctx.fillStyle = hpGrad
    const fillW = innerW * hpRatio
    ctx.beginPath()
    ctx.roundRect(isLeft ? innerX : innerX + (innerW - fillW), barY, fillW, barH, 4)
    ctx.fill()

    // Stamina Bar
    const stamRatio = Math.max(0, Math.min(1, f.stamina / 100))
    const stamY = barY + 22
    const stamH = 6
    ctx.fillStyle = '#0f172a'
    ctx.fillRect(innerX, stamY, innerW, stamH)
    ctx.fillStyle = '#fbbf24'
    const stamW = innerW * stamRatio
    ctx.fillRect(isLeft ? innerX : innerX + (innerW - stamW), stamY, stamW, stamH)

    ctx.restore()
  }

  private drawCenterBug(ctx: CanvasRenderingContext2D, hud: RecorderHudData, cx: number, y: number) {
    const w = 440
    const h = hud.lastTierEvent ? 124 : 104
    const x = cx - w / 2

    ctx.save()
    ctx.fillStyle = 'rgba(2, 6, 23, 0.84)'
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, 12)
    ctx.fill()
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.5)'
    ctx.lineWidth = 2
    ctx.stroke()

    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'

    // Round header
    ctx.font = '800 13px Arial, sans-serif'
    ctx.fillStyle = '#fbbf24'
    ctx.fillText(`WRC · ${hud.roundLabel} · BOUT #${hud.boutNumber}`, cx, y + 10)

    // Clock
    const mins = Math.floor(hud.roundTime / 60)
    const secs = String(Math.floor(hud.roundTime % 60)).padStart(2, '0')
    ctx.font = '900 34px Consolas, monospace'
    ctx.fillStyle = '#ffffff'
    ctx.fillText(`${mins}:${secs}`, cx, y + 28)

    // Status text
    ctx.font = '700 14px Arial, sans-serif'
    ctx.fillStyle = '#e2e8f0'
    ctx.fillText(hud.statusText.slice(0, 44), cx, y + 72)

    // Tier promotion/relegation banner
    if (hud.lastTierEvent) {
      ctx.font = '800 12px Arial, sans-serif'
      ctx.fillStyle = '#fcd34d'
      ctx.fillText(hud.lastTierEvent, cx, y + 96)
    }

    ctx.restore()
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
    link.download = `wrc-broadcast-1080p60-${stamp}.${ext}`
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