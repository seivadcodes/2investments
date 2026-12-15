import * as THREE from 'three'

export type RecorderCameraMode =
  | 'auto'
  | 'free'
  | 'wide'
  | 'hero_ots'
  | 'rival_low'
  | 'top'

export type RecordingPreset = '1080p_landscape' | '720p_vertical' | 'dual_1080p_720p'

export interface RecorderFighterHud {
  codeName: string
  countryName: string
  countryCode: string
  flagUrl: string
  portraitUrl?: string
  specialty?: string
  tier: 'premier' | 'qualifier' | 'junior'
  hp: number
  maxHp: number
  stamina: number
  streak: number
}

export interface RecorderPostFightResult {
  winner: RecorderFighterHud
  loser: RecorderFighterHud
  finishingMove: string
  boutDurationSec: number
  roundLabel: string
  boutNumber: number
  tierEvent: string | null
}

export interface RecorderHudData {
  formatLabel?: string
  roundLabel: string
  boutNumber: number
  roundTime: number
  statusText: string
  lastTierEvent?: string | null
  preFightVisible?: boolean
  preFightProgress?: number
  postFightVisible?: boolean
  postFightProgress?: number
  postFightResult?: RecorderPostFightResult | null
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
  onStateChange?: (state: {
    isRecording: boolean
    elapsedSeconds: number
    preset: RecordingPreset
  }) => void
}

export interface ArenaRecorderOptions {
  preset?: RecordingPreset
  fps?: number
  videoBitsPerSecond?: number
  audioBitsPerSecond?: number
}

const PRESET_DIMENSIONS: Record<
  RecordingPreset,
  { width: number; height: number; tag: string; bitrate: number }
> = {
  '1080p_landscape': {
    width: 1920,
    height: 1080,
    tag: '1080p60',
    bitrate: 18_000_000,
  },
  '720p_vertical': {
    width: 720,
    height: 1280,
    tag: 'tiktok-720x1280',
    bitrate: 10_000_000,
  },
  'dual_1080p_720p': {
    width: 1920,
    height: 1080,
    tag: 'dual-1080p-720p',
    bitrate: 16_000_000,
  },
}

const TIER_COLORS: Record<'premier' | 'qualifier' | 'junior', { bg: string; text: string }> = {
  premier: { bg: '#d97706', text: '#fef3c7' },
  qualifier: { bg: '#0284c7', text: '#e0f2fe' },
  junior: { bg: '#15803d', text: '#dcfce7' },
}

function easeOutExpo(t: number): number {
  return t >= 1 ? 1 : 1 - Math.pow(2, -10 * Math.max(0, t))
}

function easeOutBack(t: number): number {
  const c1 = 1.70158
  const c3 = c1 + 1
  const x = Math.max(0, Math.min(1, t))
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2)
}

function formatClock(sec: number): string {
  return `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`
}

function formatLogTimestamp(sec: number): string {
  const clamped = Math.max(0, sec)
  const mins = Math.floor(clamped / 60)
  const secs = Math.floor(clamped % 60)
  const tenths = Math.floor((clamped - Math.floor(clamped)) * 10)
  return `[${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}]`
}

export class ArenaRecorder {
  private readonly deps: ArenaRecorderDeps
  private preset: RecordingPreset
  private readonly fps: number
  private readonly audioBitsPerSecond: number
  private customBitrate?: number

  private recording = false
  private mediaRecorder: MediaRecorder | null = null
  private chunks: Blob[] = []
  private canvasStream: MediaStream | null = null

  // Secondary vertical recorder for simultaneous dual capture
  private vertCanvas: HTMLCanvasElement
  private vertCtx: CanvasRenderingContext2D
  private vertRecorder: MediaRecorder | null = null
  private vertChunks: Blob[] = []
  private vertStream: MediaStream | null = null
  private vertAudioClones: MediaStreamTrack[] = []

  private compCanvas: HTMLCanvasElement
  private compCtx: CanvasRenderingContext2D
  private imgCache = new Map<string, HTMLImageElement>()

  // Second-accurate action log synced to recording start
  private recordStartMs = 0
  private actionLog: string[] = []
  private lastLogText = ''
  private lastLogMs = 0
  private currentStamp = ''

  private elapsedSeconds = 0
  private tickTimer: number | null = null

  constructor(deps: ArenaRecorderDeps, options?: ArenaRecorderOptions) {
    this.deps = deps
    this.preset = options?.preset ?? '1080p_landscape'
    this.fps = options?.fps ?? 60
    this.audioBitsPerSecond = options?.audioBitsPerSecond ?? 128_000
    this.customBitrate = options?.videoBitsPerSecond

    const dim = PRESET_DIMENSIONS[this.preset]
    this.compCanvas = document.createElement('canvas')
    this.compCanvas.width = dim.width
    this.compCanvas.height = dim.height
    this.compCtx = this.compCanvas.getContext('2d')!

    this.vertCanvas = document.createElement('canvas')
    this.vertCanvas.width = 720
    this.vertCanvas.height = 1280
    this.vertCtx = this.vertCanvas.getContext('2d')!
  }

  public get isRecording(): boolean {
    return this.recording
  }

  public getPreset(): RecordingPreset {
    return this.preset
  }

  public setPreset(next: RecordingPreset): void {
    if (this.recording) return
    this.preset = next
    const dim = PRESET_DIMENSIONS[this.preset]
    this.compCanvas.width = dim.width
    this.compCanvas.height = dim.height
    this.emitState()
  }

  public getElapsedSeconds(): number {
    return this.elapsedSeconds
  }

  public logEvent(text: string): void {
    if (!this.recording) return
    const clean = text.trim()
    if (!clean) return
    const now = performance.now()
    if (clean === this.lastLogText && now - this.lastLogMs < 400) return
    this.lastLogText = clean
    this.lastLogMs = now

    const elapsedSec = (now - this.recordStartMs) / 1000
    this.actionLog.push(`${formatLogTimestamp(elapsedSec)} ${clean}`)
  }

  public update(_rawDt?: number, _beat?: unknown): void {}

  public captureFrame(hud: RecorderHudData): void {
    if (!this.recording) return

    const webgl = this.deps.renderer.domElement

    if (this.preset === 'dual_1080p_720p') {
      this.renderCompositeToCanvas(this.compCtx, webgl, hud, 1920, 1080, false, false)
      this.renderCompositeToCanvas(this.vertCtx, webgl, hud, 720, 1280, true, true)
      return
    }

    const W = this.compCanvas.width
    const H = this.compCanvas.height
    this.renderCompositeToCanvas(this.compCtx, webgl, hud, W, H, H > W, false)
  }

  private renderCompositeToCanvas(
    ctx: CanvasRenderingContext2D,
    webgl: HTMLCanvasElement,
    hud: RecorderHudData,
    W: number,
    H: number,
    isVertical: boolean,
    centerCropFromLandscape: boolean
  ): void {
    if (centerCropFromLandscape) {
      const srcW = webgl.width
      const srcH = webgl.height
      const targetAspect = W / H
      const cropW = Math.min(srcW, Math.round(srcH * targetAspect))
      const cropX = Math.round((srcW - cropW) / 2)
      ctx.drawImage(webgl, cropX, 0, cropW, srcH, 0, 0, W, H)
    } else {
      ctx.drawImage(webgl, 0, 0, W, H)
    }

    if (isVertical) {
      const topY = 76
      this.drawCenterBug(ctx, hud, W / 2, topY, true)
      const bugH = hud.lastTierEvent ? 96 : 78
      const barY = topY + bugH + 10
      const gap = 12
      const barW = (W - 40 - gap) / 2
      this.drawFighterBar(ctx, hud.hero, 'left', 20, barY, barW, true)
      this.drawFighterBar(ctx, hud.rival, 'right', 20 + barW + gap, barY, barW, true)
    } else {
      const barW = 500
      this.drawFighterBar(ctx, hud.hero, 'left', 36, 24, barW, false)
      this.drawCenterBug(ctx, hud, W / 2, 24, false)
      this.drawFighterBar(ctx, hud.rival, 'right', W - 36 - barW, 24, barW, false)
    }

    if (hud.preFightVisible) {
      this.drawPreFightCard(ctx, hud, W, H, hud.preFightProgress ?? 0.5)
    }

    if (hud.postFightVisible && hud.postFightResult) {
      this.drawPostFightCard(ctx, hud.postFightResult, W, H, hud.postFightProgress ?? 0.5)
    }
  }

  public start(presetOverride?: RecordingPreset): void {
    if (this.recording) return
    if (presetOverride && presetOverride !== this.preset) {
      this.setPreset(presetOverride)
    }

    const dim = PRESET_DIMENSIONS[this.preset]
    this.compCanvas.width = dim.width
    this.compCanvas.height = dim.height

    this.deps.ensureAudio()
    this.applyCaptureResolution()

    this.currentStamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    this.recordStartMs = performance.now()
    this.actionLog = [
      `WRC ACTION LOG — ${this.currentStamp}`,
      `PRESET: ${this.preset}`,
      '------------------------------------------------------------',
    ]
    this.lastLogText = ''
    this.lastLogMs = 0

    // Paint an initial black frame on both canvases so captureStream immediately has a valid frame
    this.compCtx.fillStyle = '#000000'
    this.compCtx.fillRect(0, 0, this.compCanvas.width, this.compCanvas.height)

    this.canvasStream = this.compCanvas.captureStream(this.fps)
    const audioDest = this.deps.getAudioStream()
    const audioTracks = audioDest ? audioDest.stream.getAudioTracks() : []

    const combinedStream = new MediaStream([
      ...this.canvasStream.getVideoTracks(),
      ...audioTracks,
    ])

    const mimeType = this.pickSupportedMimeType()
    const recorderOptions: MediaRecorderOptions = {
      videoBitsPerSecond: this.customBitrate ?? dim.bitrate,
      audioBitsPerSecond: this.audioBitsPerSecond,
      ...(mimeType ? { mimeType } : {}),
    }

    this.chunks = []
    const recorder = new MediaRecorder(combinedStream, recorderOptions)
    recorder.ondataavailable = (event: BlobEvent) => {
      if (event.data && event.data.size > 0) this.chunks.push(event.data)
    }

    const isDual = this.preset === 'dual_1080p_720p'
    let pendingStops = isDual ? 2 : 1

    const onAnyRecorderStopped = () => {
      pendingStops -= 1
      if (pendingStops > 0) return

      // Snapshot all buffers BEFORE cleanupCaptureState() clears them
      const primaryChunks = [...this.chunks]
      const verticalChunks = [...this.vertChunks]
      const logLines = [...this.actionLog]
      const stamp = this.currentStamp
      const primaryMime = recorder.mimeType || mimeType || 'video/mp4'
      const vertMime = this.vertRecorder?.mimeType || mimeType || 'video/mp4'

      this.cleanupCaptureState()

      const primaryTag = isDual ? '1080p60' : dim.tag
      this.finalizeDownload(primaryChunks, primaryMime, `wrc-${primaryTag}-${stamp}`)

      if (isDual && verticalChunks.length > 0) {
        window.setTimeout(() => {
          this.finalizeDownload(verticalChunks, vertMime, `wrc-tiktok-720x1280-${stamp}`)
        }, 350)
      }

      if (logLines.length > 3) {
        window.setTimeout(() => {
          this.finalizeTextLogDownload(logLines, `wrc-action-log-${stamp}.txt`)
        }, isDual ? 700 : 350)
      }
    }

    recorder.onstop = onAnyRecorderStopped
    this.mediaRecorder = recorder

    if (isDual) {
      this.vertCanvas.width = 720
      this.vertCanvas.height = 1280
      this.vertCtx.fillStyle = '#000000'
      this.vertCtx.fillRect(0, 0, 720, 1280)

      this.vertStream = this.vertCanvas.captureStream(this.fps)
      // Clone audio tracks so both MediaRecorders have independent audio feeds
      this.vertAudioClones = audioTracks.map((t) => t.clone())
      const vertCombined = new MediaStream([
        ...this.vertStream.getVideoTracks(),
        ...this.vertAudioClones,
      ])

      this.vertChunks = []
      const vRec = new MediaRecorder(vertCombined, {
        videoBitsPerSecond: 10_000_000,
        audioBitsPerSecond: this.audioBitsPerSecond,
        ...(mimeType ? { mimeType } : {}),
      })
      vRec.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) this.vertChunks.push(event.data)
      }
      vRec.onstop = onAnyRecorderStopped
      this.vertRecorder = vRec
    }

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
    if (this.vertRecorder) {
      this.vertRecorder.start(250)
    }
  }

  public stop(): void {
    if (!this.recording) return
    let stoppedAny = false
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      this.mediaRecorder.stop()
      stoppedAny = true
    }
    if (this.vertRecorder && this.vertRecorder.state !== 'inactive') {
      this.vertRecorder.stop()
      stoppedAny = true
    }
    if (!stoppedAny) {
      this.cleanupCaptureState()
    }
  }

  public dispose(): void {
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      this.mediaRecorder.onstop = null
      this.mediaRecorder.stop()
    }
    if (this.vertRecorder && this.vertRecorder.state !== 'inactive') {
      this.vertRecorder.onstop = null
      this.vertRecorder.stop()
    }
    this.cleanupCaptureState()
  }

  private getCachedImage(url?: string): HTMLImageElement | null {
    if (!url) return null
    let img = this.imgCache.get(url)
    if (!img) {
      img = new Image()
      img.crossOrigin = 'anonymous'
      img.src = url
      this.imgCache.set(url, img)
    }
    return img.complete && img.naturalWidth > 0 ? img : null
  }

  private drawPreFightCard(
    ctx: CanvasRenderingContext2D,
    hud: RecorderHudData,
    W: number,
    H: number,
    p: number
  ) {
    const isVertical = H > W
    const enterT = easeOutExpo(Math.min(1, p / 0.24))
    const exitT = p > 0.84 ? easeOutExpo((p - 0.84) / 0.16) : 0
    const alpha = Math.max(0, Math.min(1, enterT * (1 - exitT)))
    const slideOffset = (1 - enterT) * (isVertical ? 180 : 260) + exitT * (isVertical ? 180 : 260)
    const vsScale = easeOutBack(Math.min(1, Math.max(0, (p - 0.08) / 0.2))) * (1 - exitT * 0.5)

    ctx.save()
    ctx.globalAlpha = alpha

    ctx.fillStyle = 'rgba(2, 6, 23, 0.56)'
    ctx.fillRect(0, 0, W, H)

    const cx = W / 2
    const cy = H / 2

    if (isVertical) {
      const cardW = W - 56
      const plateH = 190
      const gap = 58
      const totalH = plateH * 2 + gap
      const topY = cy - totalH / 2

      ctx.fillStyle = 'rgba(15, 23, 42, 0.94)'
      ctx.beginPath()
      ctx.roundRect(cx - cardW / 2, topY - 56, cardW, 40, 8)
      ctx.fill()
      ctx.strokeStyle = '#f59e0b'
      ctx.lineWidth = 2
      ctx.stroke()

      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = '900 13px Arial Black, Impact, sans-serif'
      ctx.fillStyle = '#fbbf24'
      ctx.fillText(
        `WRC · ${hud.roundLabel.toUpperCase()} · BOUT #${hud.boutNumber}`,
        cx,
        topY - 36
      )

      this.drawPreFightCorner(
        ctx,
        hud.hero,
        'left',
        cx - cardW / 2 - slideOffset,
        topY,
        cardW,
        plateH
      )
      this.drawPreFightCorner(
        ctx,
        hud.rival,
        'right',
        cx - cardW / 2 + slideOffset,
        topY + plateH + gap,
        cardW,
        plateH
      )

      ctx.save()
      ctx.translate(cx, topY + plateH + gap / 2)
      ctx.scale(vsScale * 0.82, vsScale * 0.82)
      ctx.fillStyle = '#dc2626'
      ctx.beginPath()
      ctx.moveTo(0, -48)
      ctx.lineTo(48, 0)
      ctx.lineTo(0, 48)
      ctx.lineTo(-48, 0)
      ctx.closePath()
      ctx.fill()
      ctx.strokeStyle = '#fbbf24'
      ctx.lineWidth = 4
      ctx.stroke()
      ctx.font = 'italic 900 34px Arial Black, Impact, sans-serif'
      ctx.fillStyle = '#ffffff'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('VS', 0, 2)
      ctx.restore()

      ctx.restore()
      return
    }

    const cardW = 1220
    const cardH = 380
    const x = cx - cardW / 2
    const y = cy - cardH / 2

    ctx.fillStyle = 'rgba(15, 23, 42, 0.94)'
    ctx.beginPath()
    ctx.roundRect(cx - 420, y - 22, 840, 44, 8)
    ctx.fill()
    ctx.strokeStyle = '#f59e0b'
    ctx.lineWidth = 2
    ctx.stroke()

    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = '900 17px Arial Black, Impact, sans-serif'
    ctx.fillStyle = '#fbbf24'
    ctx.fillText(
      `WRC · ${(hud.formatLabel ?? 'WORLD CHAMPIONSHIP').toUpperCase()} · ${hud.roundLabel.toUpperCase()} · BOUT #${hud.boutNumber}`,
      cx,
      y
    )

    const plateW = 540
    const plateH = 220
    const plateY = cy - plateH / 2 + 8

    this.drawPreFightCorner(ctx, hud.hero, 'left', x - slideOffset, plateY, plateW, plateH)
    this.drawPreFightCorner(
      ctx,
      hud.rival,
      'right',
      x + cardW - plateW + slideOffset,
      plateY,
      plateW,
      plateH
    )

    ctx.save()
    ctx.translate(cx, plateY + plateH / 2)
    ctx.scale(vsScale, vsScale)

    ctx.fillStyle = '#dc2626'
    ctx.beginPath()
    ctx.moveTo(0, -56)
    ctx.lineTo(56, 0)
    ctx.lineTo(0, 56)
    ctx.lineTo(-56, 0)
    ctx.closePath()
    ctx.fill()
    ctx.strokeStyle = '#fbbf24'
    ctx.lineWidth = 4
    ctx.stroke()

    ctx.font = 'italic 900 42px Arial Black, Impact, sans-serif'
    ctx.fillStyle = '#ffffff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('VS', 0, 2)
    ctx.restore()

    ctx.restore()
  }

  private drawPreFightCorner(
    ctx: CanvasRenderingContext2D,
    f: RecorderFighterHud,
    side: 'left' | 'right',
    x: number,
    y: number,
    w: number,
    h: number
  ) {
    const isLeft = side === 'left'

    ctx.save()
    const grad = ctx.createLinearGradient(x, y, x + w, y + h)
    if (isLeft) {
      grad.addColorStop(0, 'rgba(7, 89, 133, 0.92)')
      grad.addColorStop(1, 'rgba(15, 23, 42, 0.96)')
    } else {
      grad.addColorStop(0, 'rgba(15, 23, 42, 0.96)')
      grad.addColorStop(1, 'rgba(154, 52, 18, 0.92)')
    }
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, 14)
    ctx.fill()
    ctx.strokeStyle = isLeft ? '#38bdf8' : '#f97316'
    ctx.lineWidth = 3
    ctx.stroke()

    const pSize = Math.min(156, h - 38)
    const px = isLeft ? x + 20 : x + w - 20 - pSize
    const py = y + (h - pSize) / 2
    const portrait = this.getCachedImage(f.portraitUrl)
    if (portrait) {
      ctx.drawImage(portrait, px, py, pSize, pSize)
    } else {
      ctx.fillStyle = '#0f172a'
      ctx.fillRect(px, py, pSize, pSize)
    }
    ctx.strokeStyle = isLeft ? '#7dd3fc' : '#fdba74'
    ctx.lineWidth = 2.5
    ctx.strokeRect(px, py, pSize, pSize)

    const textX = isLeft ? px + pSize + 20 : px - 20
    const flagW = 42
    const flagH = 30
    const flagImg = this.getCachedImage(f.flagUrl)
    const tCol = TIER_COLORS[f.tier] ?? TIER_COLORS.premier
    const pillW = 90
    const pillH = 24

    if (isLeft) {
      if (flagImg) ctx.drawImage(flagImg, textX, py + 4, flagW, flagH)
      ctx.fillStyle = tCol.bg
      ctx.beginPath()
      ctx.roundRect(textX + flagW + 10, py + 7, pillW, pillH, 5)
      ctx.fill()
      ctx.font = '900 11px Arial, sans-serif'
      ctx.fillStyle = tCol.text
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(f.tier.toUpperCase(), textX + flagW + 10 + pillW / 2, py + 19)
    } else {
      if (flagImg) ctx.drawImage(flagImg, textX - flagW, py + 4, flagW, flagH)
      ctx.fillStyle = tCol.bg
      ctx.beginPath()
      ctx.roundRect(textX - flagW - 10 - pillW, py + 7, pillW, pillH, 5)
      ctx.fill()
      ctx.font = '900 11px Arial, sans-serif'
      ctx.fillStyle = tCol.text
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(f.tier.toUpperCase(), textX - flagW - 10 - pillW / 2, py + 19)
    }

    ctx.textAlign = isLeft ? 'left' : 'right'
    ctx.textBaseline = 'top'
    ctx.font = '900 28px Arial Black, Impact, sans-serif'
    ctx.fillStyle = '#ffffff'
    ctx.fillText(f.codeName, textX, py + 46)

    ctx.font = '800 15px Arial, sans-serif'
    ctx.fillStyle = isLeft ? '#7dd3fc' : '#fdba74'
    ctx.fillText(f.countryName.toUpperCase(), textX, py + 84)

    ctx.font = '700 13px Arial, sans-serif'
    ctx.fillStyle = '#cbd5e1'
    ctx.fillText(`${f.specialty ?? 'FIGHTER'} · HP ${f.maxHp} · STK ${f.streak}`, textX, py + 112)

    ctx.restore()
  }

  private drawPostFightCard(
    ctx: CanvasRenderingContext2D,
    res: RecorderPostFightResult,
    W: number,
    H: number,
    p: number
  ) {
    const isVertical = H > W
    const isChampion = res.roundLabel.toUpperCase().includes('CHAMPION')
    const enterT = easeOutBack(Math.min(1, p / 0.22))
    const exitT = !isChampion && p > 0.88 ? easeOutExpo((p - 0.88) / 0.12) : 0
    const alpha = Math.max(0, Math.min(1, Math.min(1, p / 0.14) * (1 - exitT)))

    ctx.save()
    ctx.globalAlpha = alpha

    ctx.fillStyle = 'rgba(2, 6, 23, 0.56)'
    ctx.fillRect(0, 0, W, H)

    const cx = W / 2
    const cy = H / 2
    ctx.translate(cx, cy)
    ctx.scale(0.85 + 0.15 * enterT, 0.85 + 0.15 * enterT)

    const cardW = isVertical ? W - 64 : 920
    const cardH = isVertical ? (res.tierEvent ? 460 : 410) : res.tierEvent ? 390 : 340
    const x = -cardW / 2
    const y = -cardH / 2
    const winnerBannerLabel = isChampion
      ? res.roundLabel.toUpperCase()
      : `${res.roundLabel.toUpperCase()} WINNER`

    const bgGrad = ctx.createLinearGradient(x, y, x + cardW, y + cardH)
    bgGrad.addColorStop(0, 'rgba(15, 23, 42, 0.96)')
    bgGrad.addColorStop(1, 'rgba(30, 20, 8, 0.96)')
    ctx.fillStyle = bgGrad
    ctx.beginPath()
    ctx.roundRect(x, y, cardW, cardH, 18)
    ctx.fill()
    ctx.strokeStyle = '#f59e0b'
    ctx.lineWidth = 3.5
    ctx.stroke()

    ctx.fillStyle = '#f59e0b'
    ctx.beginPath()
    ctx.roundRect(x, y, cardW, 48, [16, 16, 0, 0])
    ctx.fill()

    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = isVertical
      ? '900 19px Arial Black, Impact, sans-serif'
      : '900 22px Arial Black, Impact, sans-serif'
    ctx.fillStyle = '#020617'
    ctx.fillText(winnerBannerLabel, 0, y + 25)

    if (isVertical) {
      const pSize = 152
      const px = -pSize / 2
      const py = y + 66
      const portrait = this.getCachedImage(res.winner.portraitUrl)
      if (portrait) ctx.drawImage(portrait, px, py, pSize, pSize)
      ctx.strokeStyle = '#fbbf24'
      ctx.lineWidth = 3
      ctx.strokeRect(px, py, pSize, pSize)

      ctx.textAlign = 'center'
      ctx.textBaseline = 'top'
      ctx.font = '900 13px Arial, sans-serif'
      ctx.fillStyle = '#fbbf24'
      ctx.fillText(
        `${winnerBannerLabel} · ${res.winner.countryName.toUpperCase()}`,
        0,
        py + pSize + 14
      )

      ctx.font = '900 34px Arial Black, Impact, sans-serif'
      ctx.fillStyle = '#ffffff'
      ctx.fillText(res.winner.codeName, 0, py + pSize + 36)

      ctx.font = '800 16px Arial, sans-serif'
      ctx.fillStyle = '#34d399'
      ctx.fillText(`TIME: ${formatClock(res.boutDurationSec)}`, 0, py + pSize + 80)

      ctx.font = '700 13px Arial, sans-serif'
      ctx.fillStyle = '#94a3b8'
      ctx.fillText(
        `DEFEATED: ${res.loser.codeName} · NEW STREAK: ${res.winner.streak}`,
        0,
        py + pSize + 108
      )

      if (res.tierEvent) {
        ctx.fillStyle = 'rgba(245, 158, 11, 0.2)'
        ctx.beginPath()
        ctx.roundRect(x + 28, y + cardH - 54, cardW - 56, 36, 8)
        ctx.fill()
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.65)'
        ctx.lineWidth = 1.5
        ctx.stroke()

        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.font = '900 14px Arial, sans-serif'
        ctx.fillStyle = '#fde68a'
        ctx.fillText(res.tierEvent.toUpperCase(), 0, y + cardH - 36)
      }

      ctx.restore()
      return
    }

    const pSize = 180
    const px = x + 44
    const py = y + 84
    const portrait = this.getCachedImage(res.winner.portraitUrl)
    if (portrait) ctx.drawImage(portrait, px, py, pSize, pSize)
    ctx.strokeStyle = '#fbbf24'
    ctx.lineWidth = 3
    ctx.strokeRect(px, py, pSize, pSize)

    const tx = px + pSize + 34
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'

    const flagImg = this.getCachedImage(res.winner.flagUrl)
    if (flagImg) ctx.drawImage(flagImg, tx, py + 4, 54, 38)

    ctx.font = '900 15px Arial, sans-serif'
    ctx.fillStyle = '#fbbf24'
    ctx.fillText(winnerBannerLabel, tx + 68, py + 6)
    ctx.font = '700 14px Arial, sans-serif'
    ctx.fillStyle = '#cbd5e1'
    ctx.fillText(
      `${res.winner.countryName.toUpperCase()}  ·  ${res.winner.tier.toUpperCase()}`,
      tx + 68,
      py + 26
    )

    ctx.font = '900 44px Arial Black, Impact, sans-serif'
    ctx.fillStyle = '#ffffff'
    ctx.fillText(res.winner.codeName, tx, py + 54)

    ctx.font = '800 18px Arial, sans-serif'
    ctx.fillStyle = '#34d399'
    ctx.fillText(`TIME: ${formatClock(res.boutDurationSec)}`, tx, py + 114)

    ctx.font = '700 15px Arial, sans-serif'
    ctx.fillStyle = '#94a3b8'
    ctx.fillText(
      `DEFEATED: ${res.loser.codeName} (${res.loser.countryName.toUpperCase()})   ·   NEW STREAK: ${res.winner.streak}`,
      tx,
      py + 148
    )

    if (res.tierEvent) {
      ctx.fillStyle = 'rgba(245, 158, 11, 0.2)'
      ctx.beginPath()
      ctx.roundRect(x + 44, y + cardH - 64, cardW - 88, 42, 8)
      ctx.fill()
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.65)'
      ctx.lineWidth = 1.5
      ctx.stroke()

      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = '900 17px Arial, sans-serif'
      ctx.fillStyle = '#fde68a'
      ctx.fillText(res.tierEvent.toUpperCase(), 0, y + cardH - 43)
    }

    ctx.restore()
  }

  private drawFighterBar(
    ctx: CanvasRenderingContext2D,
    f: RecorderFighterHud,
    side: 'left' | 'right',
    x: number,
    y: number,
    w: number,
    compact = false
  ) {
    const h = compact ? 74 : 84
    const isLeft = side === 'left'
    const accent = isLeft ? '#38bdf8' : '#fb923c'

    ctx.save()

    ctx.fillStyle = 'rgba(2, 6, 23, 0.78)'
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, 10)
    ctx.fill()
    ctx.strokeStyle = isLeft ? 'rgba(56, 189, 248, 0.45)' : 'rgba(251, 146, 60, 0.45)'
    ctx.lineWidth = 1.5
    ctx.stroke()

    const flagW = compact ? 42 : 58
    const flagH = compact ? 30 : 42
    const pad = compact ? 10 : 14
    const flagX = isLeft ? x + pad : x + w - pad - flagW
    const flagY = y + (h - flagH) / 2
    const flagImg = this.getCachedImage(f.flagUrl)
    if (flagImg) {
      ctx.drawImage(flagImg, flagX, flagY, flagW, flagH)
    } else {
      ctx.fillStyle = '#1e293b'
      ctx.fillRect(flagX, flagY, flagW, flagH)
    }
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)'
    ctx.lineWidth = 1.25
    ctx.strokeRect(flagX, flagY, flagW, flagH)

    const innerX = isLeft ? x + pad + flagW + 10 : x + pad
    const innerW = w - (pad * 2 + flagW + 10)

    ctx.font = compact
      ? '900 15px Arial Black, Impact, sans-serif'
      : '900 18px Arial Black, Impact, sans-serif'
    ctx.fillStyle = '#f8fafc'
    ctx.textAlign = isLeft ? 'left' : 'right'
    ctx.textBaseline = 'top'
    ctx.fillText(f.codeName, isLeft ? innerX : innerX + innerW, y + 9, innerW - (compact ? 0 : 84))

    ctx.font = compact ? '700 10px Arial, sans-serif' : '700 11.5px Arial, sans-serif'
    ctx.fillStyle = accent
    const subText = compact
      ? `${f.countryCode} · ${f.tier.toUpperCase()} · STK ${f.streak}`
      : `${f.countryName.toUpperCase()} · ${f.tier.toUpperCase()} · STK ${f.streak}`
    ctx.fillText(subText, isLeft ? innerX : innerX + innerW, y + (compact ? 28 : 31), innerW)

    if (!compact) {
      const tCol = TIER_COLORS[f.tier] ?? TIER_COLORS.premier
      const pillW = 78
      const pillH = 18
      const pillX = isLeft ? innerX + innerW - pillW : innerX
      const pillY = y + 11
      ctx.fillStyle = tCol.bg
      ctx.beginPath()
      ctx.roundRect(pillX, pillY, pillW, pillH, 4)
      ctx.fill()
      ctx.font = '800 10px Arial, sans-serif'
      ctx.fillStyle = tCol.text
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(f.tier.toUpperCase(), pillX + pillW / 2, pillY + pillH / 2 + 0.5)
    }

    const hpRatio = Math.max(0, Math.min(1, f.hp / Math.max(1, f.maxHp)))
    const barY = y + (compact ? 45 : 51)
    const barH = compact ? 10 : 12
    ctx.fillStyle = '#1e293b'
    ctx.beginPath()
    ctx.roundRect(innerX, barY, innerW, barH, 3)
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
    ctx.roundRect(isLeft ? innerX : innerX + (innerW - fillW), barY, fillW, barH, 3)
    ctx.fill()

    const stamRatio = Math.max(0, Math.min(1, f.stamina / 100))
    const stamY = barY + (compact ? 14 : 16)
    const stamH = compact ? 4 : 5
    ctx.fillStyle = '#0f172a'
    ctx.fillRect(innerX, stamY, innerW, stamH)
    ctx.fillStyle = '#fbbf24'
    const stamW = innerW * stamRatio
    ctx.fillRect(isLeft ? innerX : innerX + (innerW - stamW), stamY, stamW, stamH)

    ctx.restore()
  }

  private drawCenterBug(
    ctx: CanvasRenderingContext2D,
    hud: RecorderHudData,
    cx: number,
    y: number,
    compact = false
  ) {
    const w = compact ? 310 : 340
    const h = hud.lastTierEvent ? (compact ? 96 : 104) : compact ? 78 : 84
    const x = cx - w / 2

    ctx.save()
    ctx.fillStyle = 'rgba(2, 6, 23, 0.8)'
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, 10)
    ctx.fill()
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)'
    ctx.lineWidth = 1.5
    ctx.stroke()

    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'

    ctx.font = compact ? '800 10px Arial, sans-serif' : '800 11px Arial, sans-serif'
    ctx.fillStyle = '#fbbf24'
    ctx.fillText(`WRC · ${hud.roundLabel} · BOUT #${hud.boutNumber}`, cx, y + 7)

    ctx.font = compact ? '900 25px Consolas, monospace' : '900 28px Consolas, monospace'
    ctx.fillStyle = '#ffffff'
    ctx.fillText(formatClock(hud.roundTime), cx, y + 20)

    ctx.font = compact ? '700 11px Arial, sans-serif' : '700 12px Arial, sans-serif'
    ctx.fillStyle = '#e2e8f0'
    ctx.fillText(hud.statusText.slice(0, 44), cx, y + (compact ? 52 : 58), w - 20)

    if (hud.lastTierEvent) {
      ctx.font = '800 10.5px Arial, sans-serif'
      ctx.fillStyle = '#fcd34d'
      ctx.fillText(hud.lastTierEvent, cx, y + (compact ? 72 : 78), w - 20)
    }

    ctx.restore()
  }

  private applyCaptureResolution(): void {
    const { renderer, camera } = this.deps
    const dim = PRESET_DIMENSIONS[this.preset]
    renderer.setPixelRatio(1)
    renderer.setSize(dim.width, dim.height, false)
    camera.aspect = dim.width / dim.height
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

  private finalizeDownload(chunks: Blob[], actualMime: string, baseFilename: string): void {
    if (chunks.length === 0) return
    const ext = actualMime.includes('webm') ? 'webm' : 'mp4'
    const blob = new Blob(chunks, { type: actualMime })
    const url = URL.createObjectURL(blob)

    const link = document.createElement('a')
    link.href = url
    link.download = `${baseFilename}.${ext}`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }

  private finalizeTextLogDownload(lines: string[], filename: string): void {
    const content = lines.join('\n') + '\n'
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)

    const link = document.createElement('a')
    link.href = url
    link.download = filename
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
    if (this.vertStream) {
      this.vertStream.getVideoTracks().forEach((track) => track.stop())
      this.vertStream = null
    }
    if (this.vertAudioClones.length > 0) {
      this.vertAudioClones.forEach((track) => track.stop())
      this.vertAudioClones = []
    }
    this.mediaRecorder = null
    this.vertRecorder = null
    this.chunks = []
    this.vertChunks = []
    this.actionLog = []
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
      preset: this.preset,
    })
  }
}