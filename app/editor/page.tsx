'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  captureVideoThumbnail,
  computeExportDimensions,
  detectSpeechSegments,
  drawFrameToCanvas,
  extractPeaks,
  formatTime,
} from '../../editor/engine'
import { Timeline } from '../../editor/Timeline'
import type {
  AspectPreset,
  AudioClip,
  AudioTrackType,
  DragAction,
  ExportFormat,
  ExportSettings,
  FitMode,
  MediaAsset,
  ResolutionPreset,
  SidebarTab,
  SpeechSegment,
  TextOverlay,
} from '../../editor/types'

export default function WrcStudioEditorPage() {
  // Adjustable Layout State
  const [activeTab, setActiveTab] = useState<SidebarTab | null>('media')
  const [drawerWidth, setDrawerWidth] = useState(300)
  const [timelineHeight, setTimelineHeight] = useState(275)

  // Media Bin
  const [assets, setAssets] = useState<MediaAsset[]>([])

  // Active Video State
  const [videoUrl, setVideoUrl] = useState<string | null>(null)
  const [videoName, setVideoName] = useState('')
  const [sourceDim, setSourceDim] = useState({ w: 720, h: 1280 })
  const [duration, setDuration] = useState(0)
  const [currentTime, setCurrentTime] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [playbackRate, setPlaybackRate] = useState(1)
  const [trimStart, setTrimStart] = useState(0)
  const [trimEnd, setTrimEnd] = useState(0)
  const [renderEnd, setRenderEnd] = useState(0)
  const [renderEndLocked, setRenderEndLocked] = useState(false)
  const [videoVol, setVideoVol] = useState(0.75)
  const [videoMuted, setVideoMuted] = useState(false)
  const [videoPeaks, setVideoPeaks] = useState<number[]>([])
  const [videoSpeechSegments, setVideoSpeechSegments] = useState<SpeechSegment[]>([])

  // Audio Clips & Text Overlays
  const [audioClips, setAudioClips] = useState<AudioClip[]>([])
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null)
  const [overlays, setOverlays] = useState<TextOverlay[]>([])
  const [selectedOverlayId, setSelectedOverlayId] = useState<string | null>(null)

  // Export Settings
  const [exportCfg, setExportCfg] = useState<ExportSettings>({
    aspect: 'auto',
    resolution: 1080,
    fitMode: 'contain',
    fps: 60,
    mbps: 20,
    format: 'auto',
  })
  const [showExportModal, setShowExportModal] = useState(false)
  const [isExporting, setIsExporting] = useState(false)
  const [exportProgress, setExportProgress] = useState(0)
  const [timelineZoom, setTimelineZoom] = useState(1)
  const [statusMsg, setStatusMsg] = useState('Ready')

  const exportDim = useMemo(
    () => computeExportDimensions(sourceDim, exportCfg.aspect, exportCfg.resolution),
    [sourceDim, exportCfg.aspect, exportCfg.resolution]
  )

  const timelineTotal = useMemo(() => {
    const maxAudio = audioClips.reduce(
      (acc, c) => Math.max(acc, c.timelineStart + (c.trimEnd - c.trimStart)),
      0
    )
    const maxOv = overlays.reduce((acc, o) => Math.max(acc, o.endSec), 0)
    return Math.max(duration, renderEnd, maxAudio, maxOv, 10)
  }, [duration, renderEnd, audioClips, overlays])

  // Refs
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const tracksContainerRef = useRef<HTMLDivElement>(null)

  const audioCtxRef = useRef<AudioContext | null>(null)
  const videoGainRef = useRef<GainNode | null>(null)
  const masterBusRef = useRef<GainNode | null>(null)
  const mediaDestRef = useRef<MediaStreamAudioDestinationNode | null>(null)
  const videoNodeConnectedRef = useRef(false)
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([])

  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const rafRef = useRef<number>(0)
  const dragRef = useRef<DragAction | null>(null)
  const resizeRef = useRef<
    | { kind: 'drawer'; startX: number; origW: number }
    | { kind: 'timeline'; startY: number; origH: number }
    | null
  >(null)
  const exportStartWallRef = useRef<number>(0)

  const stateRef = useRef({
    overlays,
    audioClips,
    trimStart,
    trimEnd,
    renderEnd,
    renderEndLocked,
    duration,
    timelineTotal,
    isExporting,
    fitMode: exportCfg.fitMode,
    playbackRate,
    currentTime,
  })
  stateRef.current = {
    overlays,
    audioClips,
    trimStart,
    trimEnd,
    renderEnd,
    renderEndLocked,
    duration,
    timelineTotal,
    isExporting,
    fitMode: exportCfg.fitMode,
    playbackRate,
    currentTime,
  }

  // Audio Graph
  const ensureAudioGraph = (): AudioContext => {
    if (!audioCtxRef.current) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      const ctx = new AudioCtx()
      const dest = ctx.createMediaStreamDestination()
      const bus = ctx.createGain()
      bus.connect(ctx.destination)
      bus.connect(dest)
      audioCtxRef.current = ctx
      masterBusRef.current = bus
      mediaDestRef.current = dest
    }
    const ctx = audioCtxRef.current
    if (ctx.state === 'suspended') void ctx.resume()

    if (!videoNodeConnectedRef.current && videoRef.current && masterBusRef.current) {
      const vSrc = ctx.createMediaElementSource(videoRef.current)
      const vGain = ctx.createGain()
      vGain.gain.value = videoMuted ? 0 : videoVol
      vSrc.connect(vGain)
      vGain.connect(masterBusRef.current)
      videoGainRef.current = vGain
      videoNodeConnectedRef.current = true
    }
    return ctx
  }

  const stopScheduledAudio = () => {
    for (const s of activeSourcesRef.current) {
      try {
        s.stop()
        s.disconnect()
      } catch {
        // ignore
      }
    }
    activeSourcesRef.current = []
  }

  const scheduleAudioFrom = (startSec: number, endSec: number) => {
    stopScheduledAudio()
    const ctx = ensureAudioGraph()
    const bus = masterBusRef.current
    if (!bus) return

    const now = ctx.currentTime
    const rate = stateRef.current.playbackRate

    for (const clip of stateRef.current.audioClips) {
      if (clip.muted || clip.volume <= 0) continue
      const clipDur = Math.max(0, clip.trimEnd - clip.trimStart)
      if (clipDur <= 0.01) continue
      const clipEnd = clip.timelineStart + clipDur
      if (clipEnd <= startSec || clip.timelineStart >= endSec) continue

      const src = ctx.createBufferSource()
      src.buffer = clip.buffer
      src.playbackRate.value = rate

      const gain = ctx.createGain()
      src.connect(gain)
      gain.connect(bus)

      const when = startSec > clip.timelineStart ? now : now + (clip.timelineStart - startSec) / rate
      const offsetInClip = startSec > clip.timelineStart ? startSec - clip.timelineStart : 0
      const playable = Math.min(clipEnd, endSec) - Math.max(clip.timelineStart, startSec)
      const bufOffset = clip.trimStart + offsetInClip
      const bufDur = Math.min(clip.trimEnd - bufOffset, playable)
      if (bufDur <= 0.01) continue

      const realDur = bufDur / rate
      const fadeInRem = Math.max(0, clip.fadeIn - offsetInClip)
      const fadeOutDur = Math.min(clip.fadeOut, realDur * 0.5)

      if (fadeInRem > 0.02) {
        gain.gain.setValueAtTime(clip.volume * (offsetInClip / Math.max(0.01, clip.fadeIn)), when)
        gain.gain.linearRampToValueAtTime(clip.volume, when + fadeInRem / rate)
      } else {
        gain.gain.setValueAtTime(clip.volume, when)
      }

      if (fadeOutDur > 0.02 && clipEnd <= endSec + 0.05) {
        const fStart = Math.max(when + fadeInRem / rate, when + realDur - fadeOutDur)
        gain.gain.setValueAtTime(clip.volume, fStart)
        gain.gain.linearRampToValueAtTime(0.0001, when + realDur)
      }

      src.start(when, bufOffset, bufDur)
      activeSourcesRef.current.push(src)
    }
  }

  useEffect(() => {
    if (videoGainRef.current) videoGainRef.current.gain.value = videoMuted ? 0 : videoVol
  }, [videoVol, videoMuted])

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate
      if (!videoRef.current.paused && !isExporting) {
        scheduleAudioFrom(videoRef.current.currentTime, renderEnd || trimEnd || duration)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playbackRate])

  useEffect(() => {
    const v = videoRef.current
    if (!v || !videoUrl) return
    v.load()
  }, [videoUrl])

  // Sync canvas dimensions
  useEffect(() => {
    const c = canvasRef.current
    if (!c) return
    c.width = exportDim.w
    c.height = exportDim.h
    drawFrameToCanvas(c, videoRef.current, exportCfg.fitMode, overlays, currentTime)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exportDim, videoUrl, exportCfg.fitMode, overlays])

  // 60fps loop (driven by video time + wall clock fallback if renderEnd > video.duration)
  useEffect(() => {
    const loop = () => {
      rafRef.current = requestAnimationFrame(loop)
      const video = videoRef.current
      const canvas = canvasRef.current
      if (!canvas) return

      const {
        trimStart: tStart,
        renderEnd: rEnd,
        isExporting: exporting,
        playbackRate: rate,
      } = stateRef.current

      let t = video ? video.currentTime : stateRef.current.currentTime

      if (exporting) {
        const wallElapsed = ((performance.now() - exportStartWallRef.current) / 1000) * rate
        const wallTimelineT = tStart + wallElapsed
        t = video && !video.paused && !video.ended ? video.currentTime : wallTimelineT
        setCurrentTime(t)
        const span = Math.max(0.1, rEnd - tStart)
        setExportProgress(Math.min(100, Math.round(((t - tStart) / span) * 100)))

        if (rEnd > 0 && t >= rEnd) {
          finishExport()
          return
        }
      } else if (video && !video.paused) {
        setCurrentTime(t)
        if (rEnd > 0 && t >= rEnd) {
          video.pause()
          stopScheduledAudio()
          video.currentTime = tStart
          setIsPlaying(false)
          setCurrentTime(tStart)
          t = tStart
        }
      }

      drawFrameToCanvas(canvas, video, stateRef.current.fitMode, stateRef.current.overlays, t)
    }

    rafRef.current = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(rafRef.current)
      stopScheduledAudio()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Panel Resizing + Timeline Dragging
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (resizeRef.current) {
        if (resizeRef.current.kind === 'drawer') {
          const next = Math.max(
            220,
            Math.min(480, resizeRef.current.origW + (e.clientX - resizeRef.current.startX))
          )
          setDrawerWidth(next)
        } else {
          const maxH = Math.round(window.innerHeight * 0.75)
          const next = Math.max(
            180,
            Math.min(maxH, resizeRef.current.origH - (e.clientY - resizeRef.current.startY))
          )
          setTimelineHeight(next)
        }
        return
      }

      const drag = dragRef.current
      const container = tracksContainerRef.current
      if (!drag || !container) return

      const rect = container.getBoundingClientRect()
      const total = stateRef.current.timelineTotal
      const pxToSec = (dx: number) => (dx / Math.max(1, rect.width)) * total

      if (drag.kind === 'scrub') {
        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)))
        seekTo(ratio * total)
      } else if (drag.kind === 'render-end') {
        const next = Math.max(
          stateRef.current.trimStart + 0.25,
          Number((drag.origRenderEnd + pxToSec(e.clientX - drag.startX)).toFixed(2))
        )
        setRenderEnd(next)
        setRenderEndLocked(true)
      } else if (drag.kind === 'video-trim-start') {
        const next = Math.max(
          0,
          Math.min(stateRef.current.trimEnd - 0.2, drag.origStart + pxToSec(e.clientX - drag.startX))
        )
        setTrimStart(Number(next.toFixed(2)))
      } else if (drag.kind === 'video-trim-end') {
        const next = Number(
          Math.max(
            stateRef.current.trimStart + 0.2,
            Math.min(stateRef.current.duration, drag.origEnd + pxToSec(e.clientX - drag.startX))
          ).toFixed(2)
        )
        setTrimEnd(next)
        if (!stateRef.current.renderEndLocked) {
          setRenderEnd(next)
        }
      } else if (drag.kind === 'audio-move') {
        const nextStart = Math.max(
          0,
          Number((drag.origTimelineStart + pxToSec(e.clientX - drag.startX)).toFixed(2))
        )
        setAudioClips((prev) =>
          prev.map((c) => (c.id === drag.id ? { ...c, timelineStart: nextStart } : c))
        )
      } else if (drag.kind === 'audio-trim-start') {
        const dt = pxToSec(e.clientX - drag.startX)
        setAudioClips((prev) =>
          prev.map((c) => {
            if (c.id !== drag.id) return c
            const clamped = Math.max(
              Math.max(-drag.origTrimStart, -drag.origTimelineStart),
              Math.min(drag.origTrimEnd - drag.origTrimStart - 0.15, dt)
            )
            return {
              ...c,
              timelineStart: Number((drag.origTimelineStart + clamped).toFixed(2)),
              trimStart: Number((drag.origTrimStart + clamped).toFixed(2)),
            }
          })
        )
      } else if (drag.kind === 'audio-trim-end') {
        const dt = pxToSec(e.clientX - drag.startX)
        setAudioClips((prev) =>
          prev.map((c) =>
            c.id === drag.id
              ? {
                  ...c,
                  trimEnd: Number(
                    Math.max(c.trimStart + 0.15, Math.min(c.sourceDuration, drag.origTrimEnd + dt)).toFixed(2)
                  ),
                }
              : c
          )
        )
      } else if (drag.kind === 'overlay-move') {
        const span = drag.origEnd - drag.origStart
        const nextStart = Math.max(
          0,
          Number((drag.origStart + pxToSec(e.clientX - drag.startX)).toFixed(2))
        )
        setOverlays((prev) =>
          prev.map((o) =>
            o.id === drag.id
              ? { ...o, startSec: nextStart, endSec: Number((nextStart + span).toFixed(2)) }
              : o
          )
        )
      } else if (drag.kind === 'overlay-trim-start') {
        const nextStart = Math.max(
          0,
          Math.min(drag.origEnd - 0.2, drag.origStart + pxToSec(e.clientX - drag.startX))
        )
        setOverlays((prev) =>
          prev.map((o) => (o.id === drag.id ? { ...o, startSec: Number(nextStart.toFixed(2)) } : o))
        )
      } else if (drag.kind === 'overlay-trim-end') {
        const nextEnd = Math.max(drag.origStart + 0.2, drag.origEnd + pxToSec(e.clientX - drag.startX))
        setOverlays((prev) =>
          prev.map((o) => (o.id === drag.id ? { ...o, endSec: Number(nextEnd.toFixed(2)) } : o))
        )
      }
    }

    const onPointerUp = () => {
      if (resizeRef.current) resizeRef.current = null
      if (dragRef.current) {
        dragRef.current = null
        const v = videoRef.current
        if (v && !v.paused && !stateRef.current.isExporting) {
          scheduleAudioFrom(v.currentTime, stateRef.current.renderEnd || stateRef.current.duration)
        }
      }
    }

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      if (e.code === 'Space') {
        e.preventDefault()
        togglePlay()
      } else if (e.key.toLowerCase() === 'e' && videoUrl) {
        e.preventDefault()
        const nextEnd = Math.max(trimStart + 0.25, Number(stateRef.current.currentTime.toFixed(2)))
        setRenderEnd(nextEnd)
        setRenderEndLocked(true)
        setStatusMsg(`Render End marked at ${formatTime(nextEnd)}`)
      } else if (e.key.toLowerCase() === 's' && selectedClipId) {
        e.preventDefault()
        splitAudioClip(selectedClipId)
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedClipId || selectedOverlayId) {
          e.preventDefault()
          deleteSelected()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedClipId, selectedOverlayId, videoUrl, isExporting, trimStart])

  // Upload into Media Bin (extracts peaks + speech talking points for both video and audio)
  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    for (const file of Array.from(files)) {
      const url = URL.createObjectURL(file)
      if (file.type.startsWith('video/')) {
        setStatusMsg(`Loading ${file.name}...`)
        const meta = await captureVideoThumbnail(url)
        let vPeaks: number[] = []
        let vSpeech: SpeechSegment[] = []
        try {
          const ctx = ensureAudioGraph()
          const buf = await ctx.decodeAudioData(await file.arrayBuffer())
          vPeaks = extractPeaks(buf, 120)
          vSpeech = detectSpeechSegments(buf)
        } catch {
          // Video may have no audio track
        }
        const asset: MediaAsset = {
          id: `vid_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          kind: 'video',
          name: file.name,
          url,
          duration: meta.duration,
          thumbnail: meta.thumbnail,
          width: meta.width,
          height: meta.height,
          peaks: vPeaks,
          speechSegments: vSpeech,
        }
        setAssets((prev) => [asset, ...prev])
        if (!videoUrl) loadVideoAsset(asset)
        setStatusMsg(`Imported ${file.name}`)
      } else if (file.type.startsWith('audio/')) {
        setStatusMsg(`Analyzing speech & waveform: ${file.name}...`)
        try {
          const ctx = ensureAudioGraph()
          const buf = await ctx.decodeAudioData(await file.arrayBuffer())
          const peaks = extractPeaks(buf, 120)
          const speech = detectSpeechSegments(buf)
          const asset: MediaAsset = {
            id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            kind: 'audio',
            name: file.name,
            url,
            duration: buf.duration,
            audioBuffer: buf,
            peaks,
            speechSegments: speech,
          }
          setAssets((prev) => [asset, ...prev])
          setStatusMsg(`Imported ${file.name} (${speech.length} talking segments detected)`)
        } catch {
          setStatusMsg(`Could not decode ${file.name}`)
        }
      }
    }
  }

  const loadVideoAsset = (asset: MediaAsset) => {
    setVideoUrl(asset.url)
    setVideoName(asset.name)
    setVideoPeaks(asset.peaks ?? [])
    setVideoSpeechSegments(asset.speechSegments ?? [])
    setRenderEndLocked(false)
    if (asset.width && asset.height) {
      setSourceDim({ w: asset.width, h: asset.height })
    }
    if (asset.duration > 0) {
      const d = Number(asset.duration.toFixed(2))
      setDuration(asset.duration)
      setTrimStart(0)
      setTrimEnd(d)
      setRenderEnd(d)
      setCurrentTime(0)
    }
  }

  const addAudioToTimeline = (asset: MediaAsset, track: AudioTrackType) => {
    if (!asset.audioBuffer || !asset.peaks) return
    const clip: AudioClip = {
      id: `${track}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      assetId: asset.id,
      name: asset.name,
      track,
      buffer: asset.audioBuffer,
      sourceDuration: asset.duration,
      timelineStart: track === 'bgm' ? 0 : Number(currentTime.toFixed(2)),
      trimStart: 0,
      trimEnd: Number(asset.duration.toFixed(2)),
      volume: track === 'bgm' ? 0.25 : 1.0,
      muted: false,
      fadeIn: track === 'bgm' ? 0.4 : 0,
      fadeOut: track === 'bgm' ? 0.8 : 0,
      peaks: asset.peaks,
      speechSegments: asset.speechSegments ?? [],
    }
    setAudioClips((prev) => [...prev, clip])
    setSelectedClipId(clip.id)
    setSelectedOverlayId(null)
  }

  const syncVideoMeta = () => {
    const v = videoRef.current
    if (!v) return
    if (v.videoWidth > 0 && v.videoHeight > 0) {
      setSourceDim({ w: v.videoWidth, h: v.videoHeight })
    }
    if (v.duration === Infinity) {
      v.currentTime = 1e101
      const onSeekBack = () => {
        v.removeEventListener('timeupdate', onSeekBack)
        const realDur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 30
        const d = Number(realDur.toFixed(2))
        v.currentTime = 0
        setDuration(realDur)
        setTrimStart(0)
        setTrimEnd(d)
        if (!stateRef.current.renderEndLocked) setRenderEnd(d)
      }
      v.addEventListener('timeupdate', onSeekBack)
    } else if (Number.isFinite(v.duration) && v.duration > 0) {
      const d = Number(v.duration.toFixed(2))
      setDuration(v.duration)
      setTrimStart(0)
      setTrimEnd(d)
      if (!stateRef.current.renderEndLocked) setRenderEnd(d)
    }
  }

  const togglePlay = () => {
    const v = videoRef.current
    if (!v || !videoUrl || isExporting) return
    ensureAudioGraph()
    if (v.paused) {
      const stopAt = renderEnd || trimEnd || duration
      const startAt = v.currentTime < trimStart || v.currentTime >= stopAt - 0.05 ? trimStart : v.currentTime
      v.currentTime = startAt
      void v.play()
      scheduleAudioFrom(startAt, stopAt)
      setIsPlaying(true)
    } else {
      v.pause()
      stopScheduledAudio()
      setIsPlaying(false)
    }
  }

  const seekTo = (t: number) => {
    const v = videoRef.current
    if (!v || isExporting) return
    const clamped = Math.max(0, Math.min(timelineTotal, t))
    v.currentTime = Math.min(duration || clamped, clamped)
    setCurrentTime(clamped)
    if (!v.paused) scheduleAudioFrom(clamped, renderEnd || trimEnd || duration)
  }

  const splitAudioClip = (id: string) => {
    const clip = audioClips.find((c) => c.id === id)
    if (!clip) return
    const t = stateRef.current.currentTime
    const clipEnd = clip.timelineStart + (clip.trimEnd - clip.trimStart)
    if (t <= clip.timelineStart + 0.15 || t >= clipEnd - 0.15) {
      setStatusMsg('Place playhead inside the clip to split.')
      return
    }
    const offset = Number((t - clip.timelineStart).toFixed(2))
    const left: AudioClip = { ...clip, trimEnd: Number((clip.trimStart + offset).toFixed(2)) }
    const right: AudioClip = {
      ...clip,
      id: `${clip.track}_${Date.now()}_s`,
      timelineStart: Number(t.toFixed(2)),
      trimStart: Number((clip.trimStart + offset).toFixed(2)),
    }
    setAudioClips((prev) => prev.flatMap((c) => (c.id === id ? [left, right] : [c])))
    setSelectedClipId(right.id)
  }

  // Auto-split selected audio clip around talking points and tighten silent gaps
  const autoCutSilence = (id: string) => {
    const clip = audioClips.find((c) => c.id === id)
    if (!clip) return
    const visibleSpeech = clip.speechSegments
      .map((s) => ({
        start: Math.max(s.start, clip.trimStart),
        end: Math.min(s.end, clip.trimEnd),
      }))
      .filter((s) => s.end - s.start >= 0.15)

    if (visibleSpeech.length === 0) {
      setStatusMsg('No distinct speech pauses detected in this clip.')
      return
    }

    let cursor = clip.timelineStart
    const newClips: AudioClip[] = visibleSpeech.map((seg, idx) => {
      const piece: AudioClip = {
        ...clip,
        id: `${clip.track}_${Date.now()}_${idx}`,
        timelineStart: Number(cursor.toFixed(2)),
        trimStart: Number(seg.start.toFixed(2)),
        trimEnd: Number(seg.end.toFixed(2)),
      }
      cursor += seg.end - seg.start + 0.08 // leave crisp 80ms breath between talking points
      return piece
    })

    setAudioClips((prev) => prev.flatMap((c) => (c.id === id ? newClips : [c])))
    setSelectedClipId(newClips[0]?.id ?? null)
    setStatusMsg(`Cut silence into ${newClips.length} talking clips`)
  }

  // Jump playhead to previous/next talking point across active audio or video
  const jumpSpeech = (dir: 'prev' | 'next') => {
    const points: number[] = []
    const targetClips = selectedClipId
      ? audioClips.filter((c) => c.id === selectedClipId)
      : audioClips

    for (const c of targetClips) {
      for (const s of c.speechSegments) {
        if (s.end > c.trimStart && s.start < c.trimEnd) {
          const tStart = c.timelineStart + Math.max(0, s.start - c.trimStart)
          points.push(Number(tStart.toFixed(2)))
        }
      }
    }
    if (points.length === 0) {
      for (const s of videoSpeechSegments) {
        points.push(Number(s.start.toFixed(2)))
      }
    }
    const unique = Array.from(new Set(points)).sort((a, b) => a - b)
    if (unique.length === 0) {
      setStatusMsg('No talking points detected yet.')
      return
    }

    const now = stateRef.current.currentTime
    if (dir === 'next') {
      const next = unique.find((p) => p > now + 0.08) ?? unique[0]
      seekTo(next)
    } else {
      const prev = [...unique].reverse().find((p) => p < now - 0.08) ?? unique[unique.length - 1]
      seekTo(prev)
    }
  }

  const deleteSelected = () => {
    if (selectedClipId) {
      setAudioClips((prev) => prev.filter((c) => c.id !== selectedClipId))
      setSelectedClipId(null)
    } else if (selectedOverlayId) {
      setOverlays((prev) => prev.filter((o) => o.id !== selectedOverlayId))
      setSelectedOverlayId(null)
    }
  }

  const addOverlay = () => {
    const id = `txt_${Date.now()}`
    setOverlays((prev) => [
      ...prev,
      {
        id,
        text: 'NEW TEXT HOOK',
        startSec: Number(currentTime.toFixed(1)),
        endSec: Number(Math.min(timelineTotal, currentTime + 4).toFixed(1)),
        yPercent: 20,
        fontSize: 40,
        color: '#ffffff',
        bgColor: '#dc2626',
      },
    ])
    setSelectedOverlayId(id)
    setSelectedClipId(null)
    setActiveTab('text')
  }

  const startExport = () => {
    const video = videoRef.current
    const canvas = canvasRef.current
    if (!video || !canvas || !videoUrl || isExporting) return

    const finalEnd = Math.max(trimStart + 0.25, renderEnd || trimEnd || duration)

    setShowExportModal(false)
    ensureAudioGraph()
    const dest = mediaDestRef.current
    if (!dest) return

    canvas.width = exportDim.w
    canvas.height = exportDim.h

    video.pause()
    stopScheduledAudio()
    video.currentTime = trimStart
    setIsPlaying(false)
    setIsExporting(true)
    setExportProgress(0)
    setStatusMsg(
      `Rendering ${formatTime(finalEnd - trimStart)} (${exportDim.w}×${exportDim.h} @ ${exportCfg.fps}fps)...`
    )

    const stream = new MediaStream([
      ...canvas.captureStream(exportCfg.fps).getVideoTracks(),
      ...dest.stream.getAudioTracks(),
    ])

    const mp4 = ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4']
    const webm = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
    const ordered = exportCfg.format === 'webm' ? [...webm, ...mp4] : [...mp4, ...webm]
    const mimeType = ordered.find((t) => MediaRecorder.isTypeSupported(t)) ?? ''

    chunksRef.current = []
    const rec = new MediaRecorder(stream, {
      videoBitsPerSecond: exportCfg.mbps * 1_000_000,
      audioBitsPerSecond: 192_000,
      ...(mimeType ? { mimeType } : {}),
    })

    rec.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data)
    }

    rec.onstop = () => {
      const actualMime = rec.mimeType || mimeType || 'video/mp4'
      const ext = actualMime.includes('webm') ? 'webm' : 'mp4'
      const blob = new Blob(chunksRef.current, { type: actualMime })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
      a.href = url
      a.download = `wrc-${exportDim.w}x${exportDim.h}-${stamp}.${ext}`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      window.setTimeout(() => URL.revokeObjectURL(url), 15_000)

      setIsExporting(false)
      setExportProgress(100)
      setStatusMsg(`Downloaded ${exportDim.w}×${exportDim.h} (${(blob.size / 1_048_576).toFixed(1)} MB)`)
    }

    recorderRef.current = rec
    rec.start(250)

    window.setTimeout(() => {
      exportStartWallRef.current = performance.now()
      drawFrameToCanvas(canvas, video, exportCfg.fitMode, overlays, trimStart)
      void video.play()
      scheduleAudioFrom(trimStart, finalEnd)
      setIsPlaying(true)
    }, 150)
  }

  const finishExport = () => {
    videoRef.current?.pause()
    stopScheduledAudio()
    setIsPlaying(false)
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop()
    }
  }

  const selectedClip = audioClips.find((c) => c.id === selectedClipId) ?? null
  const selectedOverlay = overlays.find((o) => o.id === selectedOverlayId) ?? null

  const railItems: { id: SidebarTab; icon: string; label: string }[] = [
    { id: 'media', icon: '🎞', label: 'Media' },
    { id: 'audio', icon: '♫', label: 'Audio' },
    { id: 'text', icon: 'T', label: 'Text' },
    { id: 'frame', icon: '⬒', label: 'Frame' },
  ]

  return (
    <div className="fixed inset-0 z-[9999] bg-slate-50 text-slate-900 flex flex-col h-[100dvh] w-screen overflow-hidden font-sans select-none">
      {/* Offscreen video element so Chrome/Edge always decodes frames */}
      <video
        ref={videoRef}
        src={videoUrl ?? undefined}
        onLoadedMetadata={syncVideoMeta}
        onLoadedData={() => {
          syncVideoMeta()
          if (canvasRef.current) {
            drawFrameToCanvas(canvasRef.current, videoRef.current, exportCfg.fitMode, overlays, 0)
          }
        }}
        onEnded={() => {
          // If renderEnd extends beyond video duration, let 60fps wall clock finish at renderEnd
          if (isExporting && stateRef.current.renderEnd <= stateRef.current.duration + 0.05) {
            finishExport()
          } else if (!isExporting) {
            stopScheduledAudio()
            setIsPlaying(false)
          }
        }}
        preload="auto"
        playsInline
        className="fixed -left-[9999px] top-0 w-px h-px opacity-0 pointer-events-none"
      />

      {/* COMPACT WHITE TOP BAR */}
      <header className="h-12 px-4 bg-white border-b border-slate-200 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <span className="text-xs font-black tracking-widest text-slate-900">WRC STUDIO</span>
          <span className="text-[11px] text-slate-500 hidden sm:inline">{statusMsg}</span>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="px-2.5 py-1 rounded-md bg-rose-50 border border-rose-200 text-[10px] font-mono font-bold text-rose-700">
            Render: {formatTime(Math.max(0, renderEnd - trimStart))}
          </span>
          <span className="px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 text-[10px] font-mono font-semibold text-slate-700">
            {exportDim.w}×{exportDim.h} • {exportCfg.fps}fps
          </span>
          <button
            disabled={!videoUrl || isExporting}
            onClick={() => setShowExportModal(true)}
            className="px-4 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 disabled:opacity-35 text-white text-xs font-bold shadow-sm transition"
          >
            {isExporting ? `Exporting ${exportProgress}%` : 'Export'}
          </button>
        </div>
      </header>

      {/* MAIN WORKSPACE */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Far-Left White Icon Rail */}
        <nav className="w-16 bg-white border-r border-slate-200 flex flex-col items-center py-2.5 gap-1.5 shrink-0">
          {railItems.map((item) => {
            const active = activeTab === item.id
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(active ? null : item.id)}
                className={`w-12 py-2 rounded-xl flex flex-col items-center gap-0.5 transition ${
                  active
                    ? 'bg-slate-100 text-slate-950 font-bold'
                    : 'text-slate-500 hover:text-slate-800 hover:bg-slate-50'
                }`}
              >
                <span className="text-base leading-none">{item.icon}</span>
                <span className="text-[10px] font-semibold">{item.label}</span>
              </button>
            )
          })}
        </nav>

        {/* Resizable Left White Drawer */}
        {activeTab && (
          <>
            <aside
              style={{ width: drawerWidth }}
              className="bg-white border-r border-slate-200 p-3 flex flex-col gap-3 overflow-y-auto shrink-0"
            >
              {/* MEDIA BIN TAB */}
              {activeTab === 'media' && (
                <>
                  <label className="cursor-pointer border border-dashed border-slate-300 hover:border-emerald-500 hover:bg-emerald-50/40 rounded-xl p-4 flex flex-col items-center justify-center gap-1 bg-slate-50 transition">
                    <span className="text-xs font-black text-slate-800">+ Upload Media</span>
                    <span className="text-[10px] text-slate-500">Videos & Audio (MP4, MP3, WAV)</span>
                    <input
                      type="file"
                      multiple
                      accept="video/*,audio/*"
                      className="hidden"
                      onChange={(e) => {
                        void handleUploadFiles(e.target.files)
                        e.target.value = ''
                      }}
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-2">
                    {assets.map((a) => (
                      <div
                        key={a.id}
                        className="rounded-lg overflow-hidden bg-white border border-slate-200 shadow-xs flex flex-col"
                      >
                        <div className="aspect-video bg-slate-100 relative flex items-center justify-center overflow-hidden">
                          {a.kind === 'video' && a.thumbnail ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={a.thumbnail} alt={a.name} className="w-full h-full object-cover" />
                          ) : (
                            <span className="text-2xl text-emerald-600">♫</span>
                          )}
                          <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/70 text-white text-[9px] font-mono">
                            {formatTime(a.duration)}
                          </span>
                        </div>
                        <div className="p-1.5 space-y-1">
                          <div className="text-[10px] font-bold text-slate-700 truncate">{a.name}</div>
                          {a.kind === 'video' ? (
                            <button
                              onClick={() => loadVideoAsset(a)}
                              className="w-full py-1 rounded bg-sky-50 hover:bg-sky-100 border border-sky-200 text-[9px] font-bold text-sky-700"
                            >
                              Load Video
                            </button>
                          ) : (
                            <div className="grid grid-cols-3 gap-1">
                              {(['vo', 'bgm', 'sfx'] as AudioTrackType[]).map((tr) => (
                                <button
                                  key={tr}
                                  onClick={() => addAudioToTimeline(a, tr)}
                                  className="py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-[8px] font-bold uppercase text-emerald-700"
                                >
                                  +{tr}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}

              {/* AUDIO & TALKING POINTS INSPECTOR TAB */}
              {activeTab === 'audio' && (
                <div className="space-y-3">
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                    <div className="flex justify-between text-[11px] font-bold text-slate-700">
                      <span>Video Volume</span>
                      <span>{videoMuted ? 'MUTED' : `${Math.round(videoVol * 100)}%`}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1.5}
                      step={0.05}
                      value={videoVol}
                      onChange={(e) => setVideoVol(parseFloat(e.target.value))}
                      className="w-full accent-emerald-600"
                    />
                  </div>

                  {selectedClip ? (
                    <div className="bg-emerald-50/50 border border-emerald-200 rounded-xl p-3 space-y-2.5 text-[11px]">
                      <div className="font-bold text-emerald-900 truncate">{selectedClip.name}</div>

                      <div className="flex gap-1.5">
                        <button
                          onClick={() => splitAudioClip(selectedClip.id)}
                          className="flex-1 py-1.5 rounded-lg bg-white hover:bg-emerald-100 border border-emerald-300 text-[10px] font-bold text-emerald-800"
                        >
                          ✂ Split at Playhead
                        </button>
                        <button
                          onClick={() => autoCutSilence(selectedClip.id)}
                          className="flex-1 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-[10px] font-bold text-white"
                        >
                          ⚡ Cut Dead Air
                        </button>
                      </div>

                      <div className="space-y-1">
                        <div className="flex justify-between text-[10px] text-slate-600">
                          <span>Volume</span>
                          <span className="font-bold">{Math.round(selectedClip.volume * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={1.5}
                          step={0.05}
                          value={selectedClip.volume}
                          onChange={(e) =>
                            setAudioClips((prev) =>
                              prev.map((c) =>
                                c.id === selectedClip.id ? { ...c, volume: parseFloat(e.target.value) } : c
                              )
                            )
                          }
                          className="w-full accent-emerald-600"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[10px]">
                        <label>
                          <span className="text-slate-500 block mb-0.5">Fade In (s)</span>
                          <input
                            type="number"
                            min={0}
                            max={5}
                            step={0.1}
                            value={selectedClip.fadeIn}
                            onChange={(e) =>
                              setAudioClips((prev) =>
                                prev.map((c) =>
                                  c.id === selectedClip.id
                                    ? { ...c, fadeIn: parseFloat(e.target.value) || 0 }
                                    : c
                                )
                              )
                            }
                            className="w-full bg-white border border-slate-300 rounded px-1.5 py-1 font-mono text-slate-800"
                          />
                        </label>
                        <label>
                          <span className="text-slate-500 block mb-0.5">Fade Out (s)</span>
                          <input
                            type="number"
                            min={0}
                            max={5}
                            step={0.1}
                            value={selectedClip.fadeOut}
                            onChange={(e) =>
                              setAudioClips((prev) =>
                                prev.map((c) =>
                                  c.id === selectedClip.id
                                    ? { ...c, fadeOut: parseFloat(e.target.value) || 0 }
                                    : c
                                )
                              )
                            }
                            className="w-full bg-white border border-slate-300 rounded px-1.5 py-1 font-mono text-slate-800"
                          />
                        </label>
                      </div>

                      {/* Detected Talking Points List */}
                      <div className="pt-2 border-t border-emerald-200/80 space-y-1.5">
                        <div className="text-[10px] font-black uppercase tracking-wider text-emerald-800">
                          Talking Points ({selectedClip.speechSegments.length})
                        </div>
                        <div className="max-h-40 overflow-y-auto space-y-1 pr-0.5">
                          {selectedClip.speechSegments.length === 0 ? (
                            <div className="text-[10px] text-slate-400">No speech segments found.</div>
                          ) : (
                            selectedClip.speechSegments.map((seg, idx) => {
                              const timelinePos =
                                selectedClip.timelineStart + Math.max(0, seg.start - selectedClip.trimStart)
                              return (
                                <button
                                  key={idx}
                                  onClick={() => seekTo(timelinePos)}
                                  className="w-full flex items-center justify-between px-2 py-1 rounded bg-white hover:bg-emerald-100 border border-emerald-200/80 text-[10px] font-mono text-slate-700"
                                >
                                  <span className="font-bold text-emerald-700">#{idx + 1}</span>
                                  <span>
                                    {formatTime(seg.start)} → {formatTime(seg.end)}
                                  </span>
                                  <span className="text-[9px] text-slate-400">
                                    {(seg.end - seg.start).toFixed(1)}s
                                  </span>
                                </button>
                              )
                            })
                          )}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="text-xs text-slate-400">
                      Select an audio clip on the timeline to inspect volume, fades, and detected talking points.
                    </div>
                  )}
                </div>
              )}

              {/* TEXT TAB */}
              {activeTab === 'text' && (
                <div className="space-y-3">
                  <button
                    onClick={addOverlay}
                    className="w-full py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
                  >
                    + Add Text Hook
                  </button>
                  {selectedOverlay && (
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2.5 text-xs">
                      <input
                        type="text"
                        value={selectedOverlay.text}
                        onChange={(e) =>
                          setOverlays((prev) =>
                            prev.map((o) =>
                              o.id === selectedOverlay.id ? { ...o, text: e.target.value } : o
                            )
                          )
                        }
                        className="w-full bg-white border border-slate-300 rounded px-2 py-1.5 font-bold text-slate-800"
                      />
                      <label className="block text-[10px]">
                        <span className="text-slate-500">Y Position ({selectedOverlay.yPercent}%)</span>
                        <input
                          type="range"
                          min={8}
                          max={92}
                          value={selectedOverlay.yPercent}
                          onChange={(e) =>
                            setOverlays((prev) =>
                              prev.map((o) =>
                                o.id === selectedOverlay.id
                                  ? { ...o, yPercent: parseInt(e.target.value, 10) }
                                  : o
                              )
                            )
                          }
                          className="w-full accent-slate-800"
                        />
                      </label>
                      <label className="block text-[10px]">
                        <span className="text-slate-500">Font Size ({selectedOverlay.fontSize})</span>
                        <input
                          type="range"
                          min={18}
                          max={72}
                          value={selectedOverlay.fontSize}
                          onChange={(e) =>
                            setOverlays((prev) =>
                              prev.map((o) =>
                                o.id === selectedOverlay.id
                                  ? { ...o, fontSize: parseInt(e.target.value, 10) }
                                  : o
                              )
                            )
                          }
                          className="w-full accent-slate-800"
                        />
                      </label>
                    </div>
                  )}
                </div>
              )}

              {/* FRAME & RENDER END TAB */}
              {activeTab === 'frame' && (
                <div className="space-y-3 text-xs">
                  <div className="space-y-1.5">
                    <span className="text-[10px] font-bold text-slate-500 uppercase">Aspect Ratio</span>
                    <div className="grid grid-cols-4 gap-1">
                      {(['auto', '9:16', '16:9', '1:1'] as AspectPreset[]).map((a) => (
                        <button
                          key={a}
                          onClick={() => setExportCfg((c) => ({ ...c, aspect: a }))}
                          className={`py-1.5 rounded font-bold border uppercase text-[10px] ${
                            exportCfg.aspect === a
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {a}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <span className="text-[10px] font-bold text-slate-500 uppercase">Framing</span>
                    <div className="grid grid-cols-3 gap-1">
                      {(['contain', 'cover', 'blur'] as FitMode[]).map((m) => (
                        <button
                          key={m}
                          onClick={() => setExportCfg((c) => ({ ...c, fitMode: m }))}
                          className={`py-1.5 rounded font-bold border capitalize text-[10px] ${
                            exportCfg.fitMode === m
                              ? 'bg-cyan-50 text-cyan-800 border-cyan-400'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <span className="text-[10px] font-bold text-slate-500 uppercase">Playback Speed</span>
                    <div className="grid grid-cols-4 gap-1">
                      {[0.75, 1, 1.15, 1.25].map((sp) => (
                        <button
                          key={sp}
                          onClick={() => setPlaybackRate(sp)}
                          className={`py-1.5 rounded font-bold border text-[10px] ${
                            playbackRate === sp
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {sp}x
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="pt-2 border-t border-slate-200 space-y-1.5">
                    <span className="text-[10px] font-bold text-rose-700 uppercase block">
                      Master Render End (sec)
                    </span>
                    <div className="flex gap-1.5">
                      <input
                        type="number"
                        min={0.5}
                        step={0.1}
                        value={renderEnd}
                        onChange={(e) => {
                          const v = Math.max(trimStart + 0.25, parseFloat(e.target.value) || 1)
                          setRenderEnd(Number(v.toFixed(2)))
                          setRenderEndLocked(true)
                        }}
                        className="flex-1 bg-white border border-slate-300 rounded px-2 py-1 font-mono text-slate-800"
                      />
                      <button
                        onClick={() => {
                          setRenderEnd(trimEnd)
                          setRenderEndLocked(false)
                        }}
                        className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-[10px] font-bold text-slate-700"
                      >
                        Match Video
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </aside>

            {/* Draggable Vertical Splitter */}
            <div
              onPointerDown={(e) => {
                e.preventDefault()
                e.currentTarget.setPointerCapture(e.pointerId)
                resizeRef.current = { kind: 'drawer', startX: e.clientX, origW: drawerWidth }
              }}
              className="w-1.5 bg-slate-100 hover:bg-cyan-400 cursor-col-resize transition shrink-0 touch-none"
            />
          </>
        )}

        {/* CENTER LIGHT-GRAY PREVIEW STAGE */}
        <main className="flex-1 bg-slate-100 flex items-center justify-center p-4 min-h-0 min-w-0 relative overflow-hidden">
          <div className="absolute top-3 left-3 bg-white border border-slate-200 shadow-xs rounded-lg p-1 text-[10px] font-bold z-10">
            <button
              onClick={() =>
                setExportCfg((c) => ({
                  ...c,
                  aspect: c.aspect === '9:16' ? '16:9' : c.aspect === '16:9' ? '1:1' : '9:16',
                }))
              }
              className="px-2 py-1 rounded hover:bg-slate-100 text-slate-700"
              title="Click to cycle aspect ratio"
            >
              {exportCfg.aspect === 'auto'
                ? exportDim.h > exportDim.w
                  ? '9:16'
                  : '16:9'
                : exportCfg.aspect}
            </button>
          </div>

          {!videoUrl ? (
            <div className="text-center space-y-1.5 text-slate-400">
              <div className="text-sm font-bold text-slate-700">No Video Loaded</div>
              <div className="text-xs">Upload a vertical or landscape video from the Media panel on the left.</div>
            </div>
          ) : (
            <div className="w-full h-full flex items-center justify-center min-h-0 min-w-0">
              <canvas
                ref={canvasRef}
                width={exportDim.w}
                height={exportDim.h}
                style={{ aspectRatio: `${exportDim.w} / ${exportDim.h}` }}
                className="max-w-full max-h-full w-auto h-auto rounded-lg border border-slate-300 shadow-lg bg-black"
              />
            </div>
          )}
        </main>
      </div>

      {/* CapCut-Style Cyan Resizable Timeline Divider */}
      <div
        onPointerDown={(e) => {
          e.preventDefault()
          e.currentTarget.setPointerCapture(e.pointerId)
          resizeRef.current = { kind: 'timeline', startY: e.clientY, origH: timelineHeight }
        }}
        onDoubleClick={() =>
          setTimelineHeight((h) => (h < 360 ? Math.round(window.innerHeight * 0.52) : 275))
        }
        title="Drag up or down to resize timeline (Double-click to expand/reset)"
        className="h-2.5 bg-white border-t-2 border-cyan-400 hover:border-cyan-500 cursor-row-resize flex items-center justify-center shrink-0 touch-none group transition"
      >
        <div className="w-12 h-1 rounded-full bg-slate-300 group-hover:bg-cyan-500 transition" />
      </div>

      {/* BOTTOM WHITE TIMELINE */}
      <Timeline
        height={timelineHeight}
        videoName={videoName}
        duration={duration}
        timelineTotal={timelineTotal}
        currentTime={currentTime}
        trimStart={trimStart}
        trimEnd={trimEnd}
        renderEnd={renderEnd}
        videoPeaks={videoPeaks}
        videoSpeechSegments={videoSpeechSegments}
        isPlaying={isPlaying}
        isExporting={isExporting}
        hasVideo={Boolean(videoUrl)}
        videoMuted={videoMuted}
        onToggleVideoMute={() => setVideoMuted((m) => !m)}
        audioClips={audioClips}
        overlays={overlays}
        selectedClipId={selectedClipId}
        selectedOverlayId={selectedOverlayId}
        timelineZoom={timelineZoom}
        onZoomChange={setTimelineZoom}
        onTogglePlay={togglePlay}
        onSeek={seekTo}
        onSetTrimIn={() => setTrimStart(Number(currentTime.toFixed(2)))}
        onSetTrimOut={() => {
          const next = Number(currentTime.toFixed(2))
          setTrimEnd(next)
          if (!renderEndLocked) setRenderEnd(next)
        }}
        onSetRenderEnd={() => {
          const next = Math.max(trimStart + 0.25, Number(currentTime.toFixed(2)))
          setRenderEnd(next)
          setRenderEndLocked(true)
          setStatusMsg(`Render End set to ${formatTime(next)}`)
        }}
        onSelectClip={(id) => {
          setSelectedClipId(id)
          if (id) setActiveTab('audio')
        }}
        onSelectOverlay={(id) => {
          setSelectedOverlayId(id)
          if (id) setActiveTab('text')
        }}
        onSplitClip={splitAudioClip}
        onAutoCutSilence={autoCutSilence}
        onJumpSpeech={jumpSpeech}
        onDeleteSelected={deleteSelected}
        onStartDrag={(a) => {
          dragRef.current = a
        }}
        tracksContainerRef={tracksContainerRef}
      />

      {/* LIGHT-MODE EXPORT QUALITY MODAL */}
      {showExportModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-2xl text-xs text-slate-800">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-black uppercase tracking-wider text-slate-900">Export Settings</h2>
              <button
                onClick={() => setShowExportModal(false)}
                className="text-slate-400 hover:text-slate-700 text-lg"
              >
                ×
              </button>
            </div>

            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 flex items-center justify-between font-mono text-[11px]">
              <span className="font-bold text-rose-800">
                Render Range: {formatTime(trimStart)} → {formatTime(renderEnd)}
              </span>
              <span className="font-black text-rose-700">
                {formatTime(Math.max(0.25, renderEnd - trimStart))}
              </span>
            </div>

            <div className="space-y-3">
              <div>
                <span className="text-slate-500 font-bold block mb-1">Resolution</span>
                <div className="grid grid-cols-4 gap-1.5">
                  {([720, 1080, 1440, 2160] as ResolutionPreset[]).map((r) => (
                    <button
                      key={r}
                      onClick={() => setExportCfg((c) => ({ ...c, resolution: r }))}
                      className={`py-1.5 rounded-lg font-bold border ${
                        exportCfg.resolution === r
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {r === 2160 ? '4K' : `${r}p`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <span className="text-slate-500 font-bold block mb-1">Frame Rate</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {([30, 60] as const).map((f) => (
                      <button
                        key={f}
                        onClick={() => setExportCfg((c) => ({ ...c, fps: f }))}
                        className={`py-1.5 rounded-lg font-bold border ${
                          exportCfg.fps === f
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {f} fps
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500 font-bold block mb-1">Format</span>
                  <div className="grid grid-cols-3 gap-1">
                    {(['auto', 'mp4', 'webm'] as ExportFormat[]).map((fmt) => (
                      <button
                        key={fmt}
                        onClick={() => setExportCfg((c) => ({ ...c, format: fmt }))}
                        className={`py-1.5 rounded-lg font-bold border uppercase text-[10px] ${
                          exportCfg.format === fmt
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {fmt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <span className="text-slate-500 font-bold block mb-1">Quality / Bitrate</span>
                <div className="grid grid-cols-4 gap-1.5">
                  {[
                    { label: 'Draft', mbps: 6 },
                    { label: 'Standard', mbps: 12 },
                    { label: 'High', mbps: 20 },
                    { label: 'Master', mbps: 35 },
                  ].map((q) => (
                    <button
                      key={q.mbps}
                      onClick={() => setExportCfg((c) => ({ ...c, mbps: q.mbps }))}
                      className={`py-1.5 rounded-lg font-bold border flex flex-col items-center ${
                        exportCfg.mbps === q.mbps
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <span>{q.label}</span>
                      <span className="text-[9px] opacity-75">{q.mbps} Mbps</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setShowExportModal(false)}
                className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold"
              >
                Cancel
              </button>
              <button
                onClick={startExport}
                className="px-5 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 text-white font-bold"
              >
                Render & Download
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}