import type { AspectPreset, FitMode, ResolutionPreset, TextOverlay } from './types'

export function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00.0'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  const t = Math.floor((sec - Math.floor(sec)) * 10)
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${t}`
}

export function extractPeaks(buffer: AudioBuffer, buckets = 90): number[] {
  const data = buffer.getChannelData(0)
  const step = Math.max(1, Math.floor(data.length / buckets))
  const peaks: number[] = []
  let maxPeak = 0.01
  for (let i = 0; i < buckets; i++) {
    const start = i * step
    const end = Math.min(data.length, start + step)
    let peak = 0
    for (let j = start; j < end; j += Math.max(1, Math.floor(step / 32))) {
      const v = Math.abs(data[j])
      if (v > peak) peak = v
    }
    if (peak > maxPeak) maxPeak = peak
    peaks.push(peak)
  }
  return peaks.map((p) => Math.max(0.08, p / maxPeak))
}

export function computeExportDimensions(
  source: { w: number; h: number },
  aspect: AspectPreset,
  res: ResolutionPreset
): { w: number; h: number } {
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)
  if (aspect === '9:16') return { w: res, h: even((res * 16) / 9) }
  if (aspect === '16:9') return { w: even((res * 16) / 9), h: res }
  if (aspect === '1:1') return { w: res, h: res }

  const sw = source.w || 720
  const sh = source.h || 1280
  return sh > sw
    ? { w: res, h: even((res * sh) / sw) }
    : { w: even((res * sw) / sh), h: res }
}

export function captureVideoThumbnail(
  fileUrl: string
): Promise<{ thumbnail: string; duration: number; width: number; height: number }> {
  return new Promise((resolve) => {
    const v = document.createElement('video')
    v.src = fileUrl
    v.muted = true
    v.playsInline = true
    v.preload = 'metadata'

    v.onloadedmetadata = () => {
      v.currentTime = Math.min(0.5, (v.duration || 1) * 0.1)
    }

    v.onseeked = () => {
      const c = document.createElement('canvas')
      const scale = Math.min(1, 240 / Math.max(1, v.videoWidth))
      c.width = Math.max(1, Math.round(v.videoWidth * scale))
      c.height = Math.max(1, Math.round(v.videoHeight * scale))
      const ctx = c.getContext('2d')
      if (ctx) ctx.drawImage(v, 0, 0, c.width, c.height)
      resolve({
        thumbnail: c.toDataURL('image/jpeg', 0.72),
        duration: Number.isFinite(v.duration) ? v.duration : 0,
        width: v.videoWidth || 720,
        height: v.videoHeight || 1280,
      })
    }

    v.onerror = () => resolve({ thumbnail: '', duration: 0, width: 720, height: 1280 })
  })
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/)
  const lines: string[] = []
  let current = ''
  for (const word of words) {
    const test = current ? `${current} ${word}` : word
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current)
      current = word
    } else {
      current = test
    }
  }
  if (current) lines.push(current)
  return lines
}

export function drawFrameToCanvas(
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement | null,
  fitMode: FitMode,
  overlays: TextOverlay[],
  currentTime: number
) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const W = canvas.width
  const H = canvas.height

  ctx.fillStyle = '#09090b'
  ctx.fillRect(0, 0, W, H)

  if (video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
    const vw = video.videoWidth
    const vh = video.videoHeight
    const srcRatio = vw / vh
    const dstRatio = W / H

    if (fitMode === 'blur' && Math.abs(srcRatio - dstRatio) > 0.02) {
      ctx.save()
      ctx.filter = 'blur(28px) brightness(0.45)'
      const bgScale = Math.max(W / vw, H / vh) * 1.08
      ctx.drawImage(video, (W - vw * bgScale) / 2, (H - vh * bgScale) / 2, vw * bgScale, vh * bgScale)
      ctx.restore()
    }

    const scale = fitMode === 'cover' ? Math.max(W / vw, H / vh) : Math.min(W / vw, H / vh)
    const dw = vw * scale
    const dh = vh * scale
    ctx.drawImage(video, (W - dw) / 2, (H - dh) / 2, dw, dh)
  }

  const active = overlays.filter(
    (ov) => currentTime >= ov.startSec && currentTime <= ov.endSec && ov.text.trim().length > 0
  )

  for (const ov of active) {
    ctx.save()
    const scale = Math.min(W, H) / 720
    const px = Math.round(ov.fontSize * scale)
    ctx.font = `900 ${px}px "Arial Black", Impact, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'

    const lines = wrapText(ctx, ov.text.toUpperCase(), W * 0.88)
    const lineH = px * 1.22
    const totalH = lines.length * lineH
    const centerY = (ov.yPercent / 100) * H

    lines.forEach((line, idx) => {
      const y = centerY - totalH / 2 + lineH * (idx + 0.5)
      const tw = ctx.measureText(line).width
      const padX = px * 0.36
      const padY = px * 0.18

      if (ov.bgColor && ov.bgColor !== 'transparent') {
        ctx.fillStyle = ov.bgColor
        ctx.beginPath()
        ctx.roundRect(
          W / 2 - tw / 2 - padX,
          y - px / 2 - padY,
          tw + padX * 2,
          px + padY * 2,
          Math.round(10 * scale)
        )
        ctx.fill()
      }

      ctx.lineWidth = Math.max(3, px * 0.1)
      ctx.strokeStyle = 'rgba(0,0,0,0.85)'
      ctx.strokeText(line, W / 2, y)

      ctx.fillStyle = ov.color
      ctx.fillText(line, W / 2, y)
    })
    ctx.restore()
  }
}