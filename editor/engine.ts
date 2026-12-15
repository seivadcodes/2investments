import type {
  AspectPreset,
  FitMode,
  ResolutionPreset,
  SpeechSegment,
  TextOverlay,
  VideoClip,
} from './types'

export function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00.0'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  const t = Math.floor((sec - Math.floor(sec)) * 10)
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${t}`
}

export function getVideoClipDuration(clip: VideoClip): number {
  return Math.max(0.1, (clip.trimEnd - clip.trimStart) / Math.max(0.25, clip.speed))
}

export function extractPeaks(buffer: AudioBuffer, buckets = 140): number[] {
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

/**
 * Voice Activity Detection (VAD) using 30ms RMS loudness windows and an
 * adaptive noise-floor threshold to isolate spoken phrases from dead air.
 */
export function detectSpeechSegments(buffer: AudioBuffer): SpeechSegment[] {
  const data = buffer.getChannelData(0)
  const sampleRate = buffer.sampleRate
  const winSec = 0.03
  const winSamples = Math.max(1, Math.floor(sampleRate * winSec))
  const totalWins = Math.floor(data.length / winSamples)
  if (totalWins === 0) return []

  const rmsList = new Float32Array(totalWins)
  for (let w = 0; w < totalWins; w++) {
    const offset = w * winSamples
    let sumSq = 0
    for (let i = 0; i < winSamples; i += 2) {
      const s = data[offset + i]
      sumSq += s * s
    }
    rmsList[w] = Math.sqrt(sumSq / Math.max(1, winSamples / 2))
  }

  const sorted = Array.from(rmsList).sort((a, b) => a - b)
  const noiseFloor = sorted[Math.floor(sorted.length * 0.18)] || 0.002
  const speechHigh = sorted[Math.floor(sorted.length * 0.85)] || 0.05
  const threshold = Math.max(
    noiseFloor * 2.1,
    noiseFloor + (speechHigh - noiseFloor) * 0.2,
    0.012
  )

  const active = new Uint8Array(totalWins)
  for (let w = 0; w < totalWins; w++) {
    if (rmsList[w] >= threshold) active[w] = 1
  }

  // Bridge short pauses inside a sentence (< 240ms)
  const bridgeWins = 8
  let lastActive = -999
  for (let w = 0; w < totalWins; w++) {
    if (active[w] === 1) {
      if (w - lastActive > 1 && w - lastActive <= bridgeWins) {
        for (let k = lastActive + 1; k < w; k++) active[k] = 1
      }
      lastActive = w
    }
  }

  const segments: SpeechSegment[] = []
  let segStart = -1
  for (let w = 0; w < totalWins; w++) {
    if (active[w] === 1 && segStart === -1) {
      segStart = w
    } else if (active[w] === 0 && segStart !== -1) {
      if (w - segStart >= 4) {
        segments.push({
          start: Number(Math.max(0, segStart * winSec - 0.06).toFixed(2)),
          end: Number(Math.min(buffer.duration, w * winSec + 0.06).toFixed(2)),
        })
      }
      segStart = -1
    }
  }
  if (segStart !== -1 && totalWins - segStart >= 4) {
    segments.push({
      start: Number(Math.max(0, segStart * winSec - 0.06).toFixed(2)),
      end: Number(buffer.duration.toFixed(2)),
    })
  }

  return segments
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
    v.preload = 'auto'

    let done = false
    const finish = () => {
      if (done) return
      done = true
      const c = document.createElement('canvas')
      const vw = v.videoWidth || 720
      const vh = v.videoHeight || 1280
      const scale = Math.min(1, 240 / Math.max(1, vw))
      c.width = Math.max(1, Math.round(vw * scale))
      c.height = Math.max(1, Math.round(vh * scale))
      const ctx = c.getContext('2d')
      if (ctx && v.readyState >= 2) ctx.drawImage(v, 0, 0, c.width, c.height)
      const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0
      resolve({
        thumbnail: v.readyState >= 2 ? c.toDataURL('image/jpeg', 0.72) : '',
        duration: dur,
        width: vw,
        height: vh,
      })
    }

    const timer = window.setTimeout(finish, 2500)

    v.onloadeddata = () => {
      if (v.duration === Infinity) {
        v.currentTime = 1e101
      } else {
        v.currentTime = Math.min(0.2, (v.duration || 1) * 0.05)
      }
    }

    v.onseeked = () => {
      if (v.currentTime > 1e5) {
        v.currentTime = 0.05
        return
      }
      window.clearTimeout(timer)
      finish()
    }

    v.onerror = () => {
      window.clearTimeout(timer)
      finish()
    }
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
  hasActiveVideoClip: boolean,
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

  if (
    hasActiveVideoClip &&
    video &&
    video.readyState >= 2 &&
    video.videoWidth > 0 &&
    video.videoHeight > 0
  ) {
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