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

export class ArenaRecorder {
  private readonly deps: ArenaRecorderDeps
  private readonly opts: Required<ArenaRecorderOptions>

  private recording = false
  private mediaRecorder: MediaRecorder | null = null
  private chunks: Blob[] = []
  private canvasStream: MediaStream | null = null

  private compCanvas: HTMLCanvasElement
  private compCtx: CanvasRenderingContext2D
  private imgCache = new Map<string, HTMLImageElement>()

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

  public update(_rawDt?: number, _beat?: unknown): void {}

  public captureFrame(hud: RecorderHudData): void {
    if (!this.recording) return

    const ctx = this.compCtx
    const W = this.opts.width
    const H = this.opts.height

    // 1. 3D WebGL Arena
    ctx.drawImage(this.deps.renderer.domElement, 0, 0, W, H)

    // 2. Top Broadcast HUD
    this.drawFighterBar(ctx, hud.hero, 'left', 48, 36, 620)
    this.drawCenterBug(ctx, hud, W / 2, 36)
    this.drawFighterBar(ctx, hud.rival, 'right', W - 48 - 620, 36, 620)

    // 3. Animated UFC-Style Pre-Fight Card
    if (hud.preFightVisible) {
      this.drawPreFightCard(ctx, hud, W, H, hud.preFightProgress ?? 0.5)
    }

    // 4. Animated UFC-Style Post-Fight Official Result Card
    if (hud.postFightVisible && hud.postFightResult) {
      this.drawPostFightCard(ctx, hud.postFightResult, W, H, hud.postFightProgress ?? 0.5)
    }

    // 5. Bottom Up-Next Ticker
    if (hud.upNextText && !hud.preFightVisible && !hud.postFightVisible) {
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
    const enterT = easeOutExpo(Math.min(1, p / 0.24))
    const exitT = p > 0.84 ? easeOutExpo((p - 0.84) / 0.16) : 0
    const alpha = Math.max(0, Math.min(1, enterT * (1 - exitT)))
    const slideOffset = (1 - enterT) * 260 + exitT * 260
    const vsScale = easeOutBack(Math.min(1, Math.max(0, (p - 0.08) / 0.2))) * (1 - exitT * 0.5)

    ctx.save()
    ctx.globalAlpha = alpha

    // Cinematic dim backdrop
    ctx.fillStyle = 'rgba(2, 6, 23, 0.52)'
    ctx.fillRect(0, 0, W, H)

    const cx = W / 2
    const cy = H / 2
    const cardW = 1220
    const cardH = 380
    const x = cx - cardW / 2
    const y = cy - cardH / 2

    // Top Gold PPV Header Bar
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

    // Left & Right Fighter Plates sliding in from edges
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

    // Center VS Diamond Emblem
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

    // Bottom Up-Next Ribbon
    ctx.fillStyle = 'rgba(2, 6, 23, 0.88)'
    ctx.beginPath()
    ctx.roundRect(cx - 460, y + cardH - 36, 920, 38, 8)
    ctx.fill()
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.4)'
    ctx.lineWidth = 1.5
    ctx.stroke()

    ctx.font = '800 15px Arial, sans-serif'
    ctx.fillStyle = '#7dd3fc'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(hud.upNextText.toUpperCase(), cx, y + cardH - 17)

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

    // Portrait
    const pSize = 156
    const px = isLeft ? x + 22 : x + w - 22 - pSize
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

    const textX = isLeft ? px + pSize + 22 : px - 22
    const flagW = 46
    const flagH = 32
    const flagImg = this.getCachedImage(f.flagUrl)
    const tCol = TIER_COLORS[f.tier] ?? TIER_COLORS.premier
    const pillW = 96
    const pillH = 26

    if (isLeft) {
      if (flagImg) ctx.drawImage(flagImg, textX, y + 28, flagW, flagH)
      ctx.fillStyle = tCol.bg
      ctx.beginPath()
      ctx.roundRect(textX + flagW + 12, y + 31, pillW, pillH, 5)
      ctx.fill()
      ctx.font = '900 12px Arial, sans-serif'
      ctx.fillStyle = tCol.text
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(f.tier.toUpperCase(), textX + flagW + 12 + pillW / 2, y + 44)
    } else {
      if (flagImg) ctx.drawImage(flagImg, textX - flagW, y + 28, flagW, flagH)
      ctx.fillStyle = tCol.bg
      ctx.beginPath()
      ctx.roundRect(textX - flagW - 12 - pillW, y + 31, pillW, pillH, 5)
      ctx.fill()
      ctx.font = '900 12px Arial, sans-serif'
      ctx.fillStyle = tCol.text
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(f.tier.toUpperCase(), textX - flagW - 12 - pillW / 2, y + 44)
    }

    ctx.textAlign = isLeft ? 'left' : 'right'
    ctx.textBaseline = 'top'
    ctx.font = '900 30px Arial Black, Impact, sans-serif'
    ctx.fillStyle = '#ffffff'
    ctx.fillText(f.codeName, textX, y + 76)

    ctx.font = '800 16px Arial, sans-serif'
    ctx.fillStyle = isLeft ? '#7dd3fc' : '#fdba74'
    ctx.fillText(f.countryName.toUpperCase(), textX, y + 116)

    ctx.font = '700 14px Arial, sans-serif'
    ctx.fillStyle = '#cbd5e1'
    ctx.fillText(`${f.specialty ?? 'FIGHTER'}  ·  HP ${f.maxHp}  ·  STREAK ${f.streak}`, textX, y + 148)

    ctx.restore()
  }

  private drawPostFightCard(
    ctx: CanvasRenderingContext2D,
    res: RecorderPostFightResult,
    W: number,
    H: number,
    p: number
  ) {
    const enterT = easeOutBack(Math.min(1, p / 0.22))
    const exitT = p > 0.88 ? easeOutExpo((p - 0.88) / 0.12) : 0
    const alpha = Math.max(0, Math.min(1, Math.min(1, p / 0.14) * (1 - exitT)))

    ctx.save()
    ctx.globalAlpha = alpha

    ctx.fillStyle = 'rgba(2, 6, 23, 0.56)'
    ctx.fillRect(0, 0, W, H)

    const cx = W / 2
    const cy = H / 2
    ctx.translate(cx, cy)
    ctx.scale(0.85 + 0.15 * enterT, 0.85 + 0.15 * enterT)

    const cardW = 920
    const cardH = res.tierEvent ? 390 : 340
    const x = -cardW / 2
    const y = -cardH / 2

    // Gold/Obsidian Official Result Panel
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

    // Top Gold Banner
    ctx.fillStyle = '#f59e0b'
    ctx.beginPath()
    ctx.roundRect(x, y, cardW, 52, [16, 16, 0, 0])
    ctx.fill()

    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = '900 22px Arial Black, Impact, sans-serif'
    ctx.fillStyle = '#020617'
    ctx.fillText(
      `OFFICIAL RESULT  ·  KNOCKOUT  ·  ${res.roundLabel.toUpperCase()}`,
      0,
      y + 27
    )

    // Winner Portrait
    const pSize = 180
    const px = x + 44
    const py = y + 84
    const portrait = this.getCachedImage(res.winner.portraitUrl)
    if (portrait) ctx.drawImage(portrait, px, py, pSize, pSize)
    ctx.strokeStyle = '#fbbf24'
    ctx.lineWidth = 3
    ctx.strokeRect(px, py, pSize, pSize)

    // Winner Details
    const tx = px + pSize + 34
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'

    const flagImg = this.getCachedImage(res.winner.flagUrl)
    if (flagImg) ctx.drawImage(flagImg, tx, py + 4, 54, 38)

    ctx.font = '900 15px Arial, sans-serif'
    ctx.fillStyle = '#fbbf24'
    ctx.fillText('WINNER BY KNOCKOUT', tx + 68, py + 6)
    ctx.font = '700 14px Arial, sans-serif'
    ctx.fillStyle = '#cbd5e1'
    ctx.fillText(`${res.winner.countryName.toUpperCase()}  ·  ${res.winner.tier.toUpperCase()}`, tx + 68, py + 26)

    ctx.font = '900 44px Arial Black, Impact, sans-serif'
    ctx.fillStyle = '#ffffff'
    ctx.fillText(res.winner.codeName, tx, py + 54)

    ctx.font = '800 18px Arial, sans-serif'
    ctx.fillStyle = '#34d399'
    ctx.fillText(
      `METHOD: KO (${res.finishingMove})   ·   TIME: ${formatClock(res.boutDurationSec)}`,
      tx,
      py + 114
    )

    ctx.font = '700 15px Arial, sans-serif'
    ctx.fillStyle = '#94a3b8'
    ctx.fillText(
      `DEFEATED: ${res.loser.codeName} (${res.loser.countryName.toUpperCase()})   ·   NEW STREAK: ${res.winner.streak}`,
      tx,
      py + 148
    )

    // Promotion / Relegation Alert Strip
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
    w: number
  ) {
    const h = 104
    const isLeft = side === 'left'
    const accent = isLeft ? '#38bdf8' : '#fb923c'

    ctx.save()

    ctx.fillStyle = 'rgba(2, 6, 23, 0.78)'
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, 12)
    ctx.fill()
    ctx.strokeStyle = isLeft ? 'rgba(56, 189, 248, 0.45)' : 'rgba(251, 146, 60, 0.45)'
    ctx.lineWidth = 2
    ctx.stroke()

    const flagW = 76
    const flagH = 56
    const flagX = isLeft ? x + 16 : x + w - 16 - flagW
    const flagY = y + 24
    const flagImg = this.getCachedImage(f.flagUrl)
    if (flagImg) {
      ctx.drawImage(flagImg, flagX, flagY, flagW, flagH)
    } else {
      ctx.fillStyle = '#1e293b'
      ctx.fillRect(flagX, flagY, flagW, flagH)
    }
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)'
    ctx.lineWidth = 1.5
    ctx.strokeRect(flagX, flagY, flagW, flagH)

    const innerX = isLeft ? x + 108 : x + 18
    const innerW = w - 126

    ctx.font = '900 22px Arial Black, Impact, sans-serif'
    ctx.fillStyle = '#f8fafc'
    ctx.textAlign = isLeft ? 'left' : 'right'
    ctx.textBaseline = 'top'
    ctx.fillText(f.codeName, isLeft ? innerX : innerX + innerW, y + 14)

    ctx.font = '700 14px Arial, sans-serif'
    ctx.fillStyle = accent
    const subText = `${f.countryName.toUpperCase()}  ·  ${f.tier.toUpperCase()}  ·  STK ${f.streak}`
    ctx.fillText(subText, isLeft ? innerX : innerX + innerW, y + 40)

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

    ctx.font = '800 13px Arial, sans-serif'
    ctx.fillStyle = '#fbbf24'
    ctx.fillText(`WRC · ${hud.roundLabel} · BOUT #${hud.boutNumber}`, cx, y + 10)

    ctx.font = '900 34px Consolas, monospace'
    ctx.fillStyle = '#ffffff'
    ctx.fillText(formatClock(hud.roundTime), cx, y + 28)

    ctx.font = '700 14px Arial, sans-serif'
    ctx.fillStyle = '#e2e8f0'
    ctx.fillText(hud.statusText.slice(0, 44), cx, y + 72)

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