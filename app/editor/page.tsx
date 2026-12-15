'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  captureVideoThumbnail,
  computeExportDimensions,
  detectSpeechSegments,
  drawFrameToCanvas,
  extractPeaks,
  formatTime,
  getVideoClipDuration,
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
  SelectedItem,
  SidebarTab,
  SpeechSegment,
  TextOverlay,
  VideoClip,
} from '../../editor/types'

interface EditorSnapshot {
  videoClips: VideoClip[]
  audioClips: AudioClip[]
  overlays: TextOverlay[]
  renderEnd: number
  renderEndLocked: boolean
}

function cloneSnapshot(snap: EditorSnapshot): EditorSnapshot {
  return {
    videoClips: snap.videoClips.map((c) => ({ ...c })),
    audioClips: snap.audioClips.map((c) => ({ ...c })),
    overlays: snap.overlays.map((o) => ({ ...o })),
    renderEnd: snap.renderEnd,
    renderEndLocked: snap.renderEndLocked,
  }
}

function snapshotsEqual(a: EditorSnapshot, b: EditorSnapshot): boolean {
  if (a.renderEnd !== b.renderEnd || a.renderEndLocked !== b.renderEndLocked) return false
  if (
    a.videoClips.length !== b.videoClips.length ||
    a.audioClips.length !== b.audioClips.length ||
    a.overlays.length !== b.overlays.length
  ) {
    return false
  }
  for (let i = 0; i < a.videoClips.length; i++) {
    const x = a.videoClips[i]
    const y = b.videoClips[i]
    if (
      x.id !== y.id ||
      x.timelineStart !== y.timelineStart ||
      x.trimStart !== y.trimStart ||
      x.trimEnd !== y.trimEnd ||
      x.speed !== y.speed ||
      x.volume !== y.volume ||
      x.muted !== y.muted
    ) {
      return false
    }
  }
  for (let i = 0; i < a.audioClips.length; i++) {
    const x = a.audioClips[i]
    const y = b.audioClips[i]
    if (
      x.id !== y.id ||
      x.timelineStart !== y.timelineStart ||
      x.trimStart !== y.trimStart ||
      x.trimEnd !== y.trimEnd ||
      x.volume !== y.volume ||
      x.muted !== y.muted ||
      x.fadeIn !== y.fadeIn ||
      x.fadeOut !== y.fadeOut
    ) {
      return false
    }
  }
  for (let i = 0; i < a.overlays.length; i++) {
    const x = a.overlays[i]
    const y = b.overlays[i]
    if (
      x.id !== y.id ||
      x.text !== y.text ||
      x.startSec !== y.startSec ||
      x.endSec !== y.endSec ||
      x.yPercent !== y.yPercent ||
      x.fontSize !== y.fontSize ||
      x.color !== y.color ||
      x.bgColor !== y.bgColor
    ) {
      return false
    }
  }
  return true
}

export default function WrcStudioEditorPage() {
  // Adjustable Layout State
  const [activeTab, setActiveTab] = useState<SidebarTab | null>('media')
  const [drawerWidth, setDrawerWidth] = useState(300)
  const [timelineHeight, setTimelineHeight] = useState(280)

  // Media Bin
  const [assets, setAssets] = useState<MediaAsset[]>([])

  // Multi-Clip Video & Audio Tracks
  const [videoClips, setVideoClips] = useState<VideoClip[]>([])
  const [audioClips, setAudioClips] = useState<AudioClip[]>([])
  const [overlays, setOverlays] = useState<TextOverlay[]>([])
  const [selected, setSelected] = useState<SelectedItem>(null)

  // Undo / Redo UI Flags
  const [canUndo, setCanUndo] = useState(false)
  const [canRedo, setCanRedo] = useState(false)

  // Master Transport & Render End
  const [sourceDim, setSourceDim] = useState({ w: 720, h: 1280 })
  const [currentTime, setCurrentTime] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [videoMuted, setVideoMuted] = useState(false)
  const [renderEnd, setRenderEnd] = useState(0)
  const [renderEndLocked, setRenderEndLocked] = useState(false)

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

  // Preview Viewport Zoom & Pan (non-destructive inspection)
  const [previewZoom, setPreviewZoom] = useState(1)
  const [previewPan, setPreviewPan] = useState({ x: 0, y: 0 })
  const [isPanningPreview, setIsPanningPreview] = useState(false)
  const previewStageRef = useRef<HTMLElement>(null)
  const previewPanRef = useRef<{
    startX: number
    startY: number
    origX: number
    origY: number
  } | null>(null)

  const exportDim = useMemo(
    () => computeExportDimensions(sourceDim, exportCfg.aspect, exportCfg.resolution),
    [sourceDim, exportCfg.aspect, exportCfg.resolution]
  )

  const naturalMediaEnd = useMemo(() => {
    const maxVid = videoClips.reduce(
      (acc, c) => Math.max(acc, c.timelineStart + getVideoClipDuration(c)),
      0
    )
    if (maxVid > 0) return Number(maxVid.toFixed(2))
    const maxAud = audioClips.reduce(
      (acc, c) => Math.max(acc, c.timelineStart + (c.trimEnd - c.trimStart)),
      0
    )
    return Number(maxAud.toFixed(2))
  }, [videoClips, audioClips])

  useEffect(() => {
    if (!renderEndLocked && naturalMediaEnd > 0) {
      setRenderEnd(naturalMediaEnd)
    }
  }, [naturalMediaEnd, renderEndLocked])

  const timelineTotal = useMemo(() => {
    const maxAud = audioClips.reduce(
      (acc, c) => Math.max(acc, c.timelineStart + (c.trimEnd - c.trimStart)),
      0
    )
    const maxOv = overlays.reduce((acc, o) => Math.max(acc, o.endSec), 0)
    return Math.max(naturalMediaEnd, renderEnd, maxAud, maxOv, 10)
  }, [naturalMediaEnd, renderEnd, audioClips, overlays])

  // Refs (single synchronous source of truth)
  const currentTimeRef = useRef<number>(0)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const loadedVideoSrcRef = useRef<string>('')
  const tracksContainerRef = useRef<HTMLDivElement>(null)

  const undoStackRef = useRef<EditorSnapshot[]>([])
  const redoStackRef = useRef<EditorSnapshot[]>([])
  const dragStartSnapshotRef = useRef<EditorSnapshot | null>(null)

  const audioCtxRef = useRef<AudioContext | null>(null)
  const videoGainRef = useRef<GainNode | null>(null)
  const masterBusRef = useRef<GainNode | null>(null)
  const mediaDestRef = useRef<MediaStreamAudioDestinationNode | null>(null)
  const videoNodeConnectedRef = useRef(false)
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([])

  const playStartTimelineRef = useRef<number>(0)
  const playStartAudioTimeRef = useRef<number>(0)
  const isPlayingRef = useRef<boolean>(false)

  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const rafRef = useRef<number>(0)
  const dragRef = useRef<DragAction | null>(null)
  const resizeRef = useRef<
    | { kind: 'drawer'; startX: number; origW: number }
    | { kind: 'timeline'; startY: number; origH: number }
    | null
  >(null)

  const stateRef = useRef({
    videoClips,
    audioClips,
    overlays,
    selected,
    renderEnd,
    renderEndLocked,
    timelineTotal,
    isExporting,
    fitMode: exportCfg.fitMode,
    videoMuted,
  })
  stateRef.current = {
    videoClips,
    audioClips,
    overlays,
    selected,
    renderEnd,
    renderEndLocked,
    timelineTotal,
    isExporting,
    fitMode: exportCfg.fitMode,
    videoMuted,
  }

  // Non-passive wheel listener on preview stage so browser zoom/scroll never hijacks
  useEffect(() => {
    const el = previewStageRef.current
    if (!el) return

    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      const cx = e.clientX - rect.left - rect.width / 2
      const cy = e.clientY - rect.top - rect.height / 2

      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15
      setPreviewZoom((prevZoom) => {
        const nextZoom = Math.min(5, Math.max(0.25, Number((prevZoom * factor).toFixed(3))))
        if (Math.abs(nextZoom - 1) < 0.04) {
          setPreviewPan({ x: 0, y: 0 })
          return 1
        }
        const ratio = nextZoom / prevZoom
        setPreviewPan((prevPan) => ({
          x: Number((cx - (cx - prevPan.x) * ratio).toFixed(1)),
          y: Number((cy - (cy - prevPan.y) * ratio).toFixed(1)),
        }))
        return nextZoom
      })
    }

    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // Undo / Redo Helpers
  const takeSnapshot = (): EditorSnapshot =>
    cloneSnapshot({
      videoClips: stateRef.current.videoClips,
      audioClips: stateRef.current.audioClips,
      overlays: stateRef.current.overlays,
      renderEnd: stateRef.current.renderEnd,
      renderEndLocked: stateRef.current.renderEndLocked,
    })

  const syncHistoryFlags = () => {
    setCanUndo(undoStackRef.current.length > 0)
    setCanRedo(redoStackRef.current.length > 0)
  }

  const pushUndoSnapshot = (snap?: EditorSnapshot) => {
    const entry = snap ? cloneSnapshot(snap) : takeSnapshot()
    const top = undoStackRef.current[undoStackRef.current.length - 1]
    if (top && snapshotsEqual(top, entry)) return
    undoStackRef.current.push(entry)
    if (undoStackRef.current.length > 60) {
      undoStackRef.current.shift()
    }
    redoStackRef.current = []
    syncHistoryFlags()
  }

  const applySnapshot = (snap: EditorSnapshot) => {
    const cloned = cloneSnapshot(snap)
    setVideoClips(cloned.videoClips)
    setAudioClips(cloned.audioClips)
    setOverlays(cloned.overlays)
    setRenderEnd(cloned.renderEnd)
    setRenderEndLocked(cloned.renderEndLocked)

    stateRef.current.videoClips = cloned.videoClips
    stateRef.current.audioClips = cloned.audioClips
    stateRef.current.overlays = cloned.overlays
    stateRef.current.renderEnd = cloned.renderEnd
    stateRef.current.renderEndLocked = cloned.renderEndLocked

    const sel = stateRef.current.selected
    if (sel) {
      const exists =
        (sel.kind === 'video' && cloned.videoClips.some((c) => c.id === sel.id)) ||
        (sel.kind === 'audio' && cloned.audioClips.some((c) => c.id === sel.id)) ||
        (sel.kind === 'overlay' && cloned.overlays.some((o) => o.id === sel.id))
      if (!exists) setSelected(null)
    }

    const cur = currentTimeRef.current
    syncVideoElementToTime(cur, isPlayingRef.current)
    if (isPlayingRef.current && audioCtxRef.current) {
      playStartTimelineRef.current = cur
      playStartAudioTimeRef.current = audioCtxRef.current.currentTime
      const stopAt = cloned.renderEnd > 0 ? cloned.renderEnd : stateRef.current.timelineTotal
      scheduleAudioFrom(cur, stopAt)
    }
  }

  const undo = () => {
    if (stateRef.current.isExporting || undoStackRef.current.length === 0) return
    const prev = undoStackRef.current.pop()!
    redoStackRef.current.push(takeSnapshot())
    applySnapshot(prev)
    syncHistoryFlags()
    setStatusMsg('Undid last action')
  }

  const redo = () => {
    if (stateRef.current.isExporting || redoStackRef.current.length === 0) return
    const next = redoStackRef.current.pop()!
    undoStackRef.current.push(takeSnapshot())
    applySnapshot(next)
    syncHistoryFlags()
    setStatusMsg('Redid action')
  }

  const setPlayheadTime = (t: number) => {
    currentTimeRef.current = t
    setCurrentTime(t)
  }

  const findVideoClipAt = (t: number, clips: VideoClip[]): VideoClip | null => {
    for (const c of clips) {
      const end = c.timelineStart + getVideoClipDuration(c)
      if (t >= c.timelineStart && t < end) return c
    }
    return null
  }

  const syncVideoElementToTime = (t: number, shouldPlay: boolean) => {
    const v = videoRef.current
    if (!v) return
    const clip = findVideoClipAt(t, stateRef.current.videoClips)
    if (!clip) {
      if (!v.paused) v.pause()
      return
    }

    if (loadedVideoSrcRef.current !== clip.url) {
      loadedVideoSrcRef.current = clip.url
      v.src = clip.url
      v.load()
    }

    if (videoGainRef.current) {
      videoGainRef.current.gain.value =
        stateRef.current.videoMuted || clip.muted ? 0 : clip.volume
    }
    v.playbackRate = clip.speed

    const sourceT = Math.min(
      clip.trimEnd,
      Math.max(clip.trimStart, clip.trimStart + (t - clip.timelineStart) * clip.speed)
    )

    if (v.readyState >= 1 && !v.seeking && Math.abs(v.currentTime - sourceT) > 0.18) {
      v.currentTime = sourceT
    }

    if (shouldPlay && v.paused && v.readyState >= 2) {
      void v.play().catch(() => {})
    } else if (!shouldPlay && !v.paused) {
      v.pause()
    }
  }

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
      vGain.gain.value = stateRef.current.videoMuted ? 0 : 0.75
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

    for (const clip of stateRef.current.audioClips) {
      if (clip.muted || clip.volume <= 0) continue
      const clipDur = Math.max(0, clip.trimEnd - clip.trimStart)
      if (clipDur <= 0.01) continue
      const clipEnd = clip.timelineStart + clipDur
      if (clipEnd <= startSec || clip.timelineStart >= endSec) continue

      const src = ctx.createBufferSource()
      src.buffer = clip.buffer

      const gain = ctx.createGain()
      src.connect(gain)
      gain.connect(bus)

      const when = startSec > clip.timelineStart ? now : now + (clip.timelineStart - startSec)
      const offsetInClip = startSec > clip.timelineStart ? startSec - clip.timelineStart : 0
      const playable = Math.min(clipEnd, endSec) - Math.max(clip.timelineStart, startSec)
      const bufOffset = clip.trimStart + offsetInClip
      const bufDur = Math.min(clip.trimEnd - bufOffset, playable)
      if (bufDur <= 0.01) continue

      const fadeInRem = Math.max(0, clip.fadeIn - offsetInClip)
      const fadeOutDur = Math.min(clip.fadeOut, bufDur * 0.5)

      if (fadeInRem > 0.02) {
        gain.gain.setValueAtTime(clip.volume * (offsetInClip / Math.max(0.01, clip.fadeIn)), when)
        gain.gain.linearRampToValueAtTime(clip.volume, when + fadeInRem)
      } else {
        gain.gain.setValueAtTime(clip.volume, when)
      }

      if (fadeOutDur > 0.02 && clipEnd <= endSec + 0.05) {
        const fStart = Math.max(when + fadeInRem, when + bufDur - fadeOutDur)
        gain.gain.setValueAtTime(clip.volume, fStart)
        gain.gain.linearRampToValueAtTime(0.0001, when + bufDur)
      }

      src.start(when, bufOffset, bufDur)
      activeSourcesRef.current.push(src)
    }
  }

  const seekTo = (t: number) => {
    if (stateRef.current.isExporting) return
    const total = stateRef.current.timelineTotal
    const clamped = Math.max(0, Math.min(total, Number(t.toFixed(3))))
    setPlayheadTime(clamped)
    syncVideoElementToTime(clamped, isPlayingRef.current)
    if (isPlayingRef.current && audioCtxRef.current) {
      playStartTimelineRef.current = clamped
      playStartAudioTimeRef.current = audioCtxRef.current.currentTime
      const stopAt = stateRef.current.renderEnd > 0 ? stateRef.current.renderEnd : total
      scheduleAudioFrom(clamped, stopAt)
    }
  }

  const togglePlay = () => {
    const {
      isExporting: exporting,
      videoClips: vClips,
      audioClips: aClips,
      renderEnd: rEnd,
      timelineTotal: total,
    } = stateRef.current
    if (exporting || (vClips.length === 0 && aClips.length === 0)) return
    const ctx = ensureAudioGraph()

    if (!isPlayingRef.current) {
      const stopAt = rEnd > 0 ? rEnd : total
      const cur = currentTimeRef.current
      const startAt = cur >= stopAt - 0.05 ? 0 : cur
      setPlayheadTime(startAt)
      playStartTimelineRef.current = startAt
      playStartAudioTimeRef.current = ctx.currentTime
      isPlayingRef.current = true
      setIsPlaying(true)
      syncVideoElementToTime(startAt, true)
      scheduleAudioFrom(startAt, stopAt)
    } else {
      isPlayingRef.current = false
      setIsPlaying(false)
      stopScheduledAudio()
      videoRef.current?.pause()
    }
  }

  useEffect(() => {
    const c = canvasRef.current
    if (!c) return
    c.width = exportDim.w
    c.height = exportDim.h
    const activeVid = findVideoClipAt(currentTimeRef.current, videoClips)
    drawFrameToCanvas(
      c,
      videoRef.current,
      Boolean(activeVid),
      exportCfg.fitMode,
      overlays,
      currentTimeRef.current
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exportDim, videoClips, exportCfg.fitMode, overlays])

  // Master 60fps AudioContext-clocked playback & render loop
  useEffect(() => {
    const loop = () => {
      rafRef.current = requestAnimationFrame(loop)
      const canvas = canvasRef.current
      if (!canvas) return

      const {
        videoClips: vClips,
        overlays: ovs,
        renderEnd: rEnd,
        isExporting: exporting,
        fitMode,
      } = stateRef.current

      let t = currentTimeRef.current

      if (isPlayingRef.current && audioCtxRef.current) {
        t =
          playStartTimelineRef.current +
          (audioCtxRef.current.currentTime - playStartAudioTimeRef.current)
        setPlayheadTime(t)
        syncVideoElementToTime(t, true)

        if (exporting) {
          setExportProgress(Math.min(100, Math.round((t / Math.max(0.1, rEnd)) * 100)))
        }

        if (rEnd > 0 && t >= rEnd) {
          if (exporting) {
            finishExport()
            return
          } else {
            isPlayingRef.current = false
            setIsPlaying(false)
            stopScheduledAudio()
            videoRef.current?.pause()
            setPlayheadTime(0)
            syncVideoElementToTime(0, false)
            t = 0
          }
        }
      }

      const activeVid = findVideoClipAt(t, vClips)
      drawFrameToCanvas(canvas, videoRef.current, Boolean(activeVid), fitMode, ovs, t)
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
          const maxH = Math.round(window.innerHeight * 0.82)
          const next = Math.max(
            150,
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
          0.25,
          Number((drag.origRenderEnd + pxToSec(e.clientX - drag.startX)).toFixed(2))
        )
        setRenderEnd(next)
        setRenderEndLocked(true)
      } else if (drag.kind === 'video-move') {
        const nextStart = Math.max(
          0,
          Number((drag.origTimelineStart + pxToSec(e.clientX - drag.startX)).toFixed(2))
        )
        setVideoClips((prev) =>
          prev.map((c) => (c.id === drag.id ? { ...c, timelineStart: nextStart } : c))
        )
      } else if (drag.kind === 'video-trim-start') {
        const dt = pxToSec(e.clientX - drag.startX)
        setVideoClips((prev) =>
          prev.map((c) => {
            if (c.id !== drag.id) return c
            const clamped = Math.max(
              Math.max(-drag.origTrimStart, -drag.origTimelineStart * c.speed),
              Math.min(drag.origTrimEnd - drag.origTrimStart - 0.15, dt * c.speed)
            )
            return {
              ...c,
              timelineStart: Number((drag.origTimelineStart + clamped / c.speed).toFixed(2)),
              trimStart: Number((drag.origTrimStart + clamped).toFixed(2)),
            }
          })
        )
      } else if (drag.kind === 'video-trim-end') {
        const dt = pxToSec(e.clientX - drag.startX)
        setVideoClips((prev) =>
          prev.map((c) =>
            c.id === drag.id
              ? {
                  ...c,
                  trimEnd: Number(
                    Math.max(
                      c.trimStart + 0.15,
                      Math.min(c.sourceDuration, drag.origTrimEnd + dt * c.speed)
                    ).toFixed(2)
                  ),
                }
              : c
          )
        )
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
                    Math.max(
                      c.trimStart + 0.15,
                      Math.min(c.sourceDuration, drag.origTrimEnd + dt)
                    ).toFixed(2)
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
        const nextEnd = Math.max(
          drag.origStart + 0.2,
          drag.origEnd + pxToSec(e.clientX - drag.startX)
        )
        setOverlays((prev) =>
          prev.map((o) => (o.id === drag.id ? { ...o, endSec: Number(nextEnd.toFixed(2)) } : o))
        )
      }
    }

    const onPointerUp = () => {
      if (resizeRef.current) resizeRef.current = null
      const finishedDrag = dragRef.current
      if (finishedDrag) {
        dragRef.current = null
        if (finishedDrag.kind !== 'scrub' && dragStartSnapshotRef.current) {
          const currentSnap = takeSnapshot()
          if (!snapshotsEqual(dragStartSnapshotRef.current, currentSnap)) {
            pushUndoSnapshot(dragStartSnapshotRef.current)
          }
          dragStartSnapshotRef.current = null
        }
        if (
          finishedDrag.kind === 'scrub' &&
          isPlayingRef.current &&
          audioCtxRef.current &&
          !stateRef.current.isExporting
        ) {
          const cur = currentTimeRef.current
          playStartTimelineRef.current = cur
          playStartAudioTimeRef.current = audioCtxRef.current.currentTime
          scheduleAudioFrom(cur, stateRef.current.renderEnd || stateRef.current.timelineTotal)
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

  // Keyboard shortcuts (Space, S, E, Del, Ctrl/Cmd+Z, Ctrl/Cmd+Y, Ctrl/Cmd+Shift+Z)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return

      const mod = e.ctrlKey || e.metaKey
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault()
        undo()
        return
      }
      if (
        (mod && e.key.toLowerCase() === 'y') ||
        (mod && e.shiftKey && e.key.toLowerCase() === 'z')
      ) {
        e.preventDefault()
        redo()
        return
      }

      if (e.code === 'Space') {
        e.preventDefault()
        togglePlay()
      } else if (e.key.toLowerCase() === 's') {
        e.preventDefault()
        splitAtPlayhead()
      } else if (e.key.toLowerCase() === 'e') {
        e.preventDefault()
        pushUndoSnapshot()
        const nextEnd = Math.max(0.25, Number(currentTimeRef.current.toFixed(2)))
        setRenderEnd(nextEnd)
        setRenderEndLocked(true)
        setStatusMsg(`Final video end set to ${formatTime(nextEnd)}`)
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (stateRef.current.selected) {
          e.preventDefault()
          deleteSelected()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Upload into Media Bin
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
          vPeaks = extractPeaks(buf, 140)
          vSpeech = detectSpeechSegments(buf)
        } catch {
          // Video may not contain an audio stream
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
        appendVideoToTimeline(asset)
        setStatusMsg(`Added ${file.name} to timeline`)
      } else if (file.type.startsWith('audio/')) {
        setStatusMsg(`Analyzing speech & waveform: ${file.name}...`)
        try {
          const ctx = ensureAudioGraph()
          const buf = await ctx.decodeAudioData(await file.arrayBuffer())
          const peaks = extractPeaks(buf, 140)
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

  const appendVideoToTimeline = (asset: MediaAsset) => {
    pushUndoSnapshot()
    const dur = asset.duration > 0 ? asset.duration : 10
    if (stateRef.current.videoClips.length === 0 && asset.width && asset.height) {
      setSourceDim({ w: asset.width, h: asset.height })
    }
    const startAt = stateRef.current.videoClips.reduce(
      (acc, c) => Math.max(acc, c.timelineStart + getVideoClipDuration(c)),
      0
    )
    const clip: VideoClip = {
      id: `vclip_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      assetId: asset.id,
      name: asset.name,
      url: asset.url,
      sourceDuration: dur,
      timelineStart: Number(startAt.toFixed(2)),
      trimStart: 0,
      trimEnd: Number(dur.toFixed(2)),
      volume: 0.75,
      muted: false,
      speed: 1,
      peaks: asset.peaks ?? [],
      speechSegments: asset.speechSegments ?? [],
    }
    setVideoClips((prev) => [...prev, clip])
    setSelected({ kind: 'video', id: clip.id })
    window.setTimeout(() => syncVideoElementToTime(currentTimeRef.current, false), 50)
  }

  const addAudioToTimeline = (asset: MediaAsset, track: AudioTrackType) => {
    if (!asset.audioBuffer || !asset.peaks) return
    pushUndoSnapshot()
    const clip: AudioClip = {
      id: `${track}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      assetId: asset.id,
      name: asset.name,
      track,
      buffer: asset.audioBuffer,
      sourceDuration: asset.duration,
      timelineStart: track === 'bgm' ? 0 : Number(currentTimeRef.current.toFixed(2)),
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
    setSelected({ kind: 'audio', id: clip.id })
  }

  const splitAtPlayhead = () => {
    const t = currentTimeRef.current
    const sel = stateRef.current.selected
    if (sel?.kind === 'video') {
      const clip = stateRef.current.videoClips.find((c) => c.id === sel.id)
      if (!clip) return
      const clipEnd = clip.timelineStart + getVideoClipDuration(clip)
      if (t <= clip.timelineStart + 0.15 || t >= clipEnd - 0.15) {
        setStatusMsg('Move playhead inside the selected video clip to split it.')
        return
      }
      pushUndoSnapshot()
      const sourceSplit = Number((clip.trimStart + (t - clip.timelineStart) * clip.speed).toFixed(2))
      const left: VideoClip = { ...clip, trimEnd: sourceSplit }
      const right: VideoClip = {
        ...clip,
        id: `vclip_${Date.now()}_s`,
        timelineStart: Number(t.toFixed(2)),
        trimStart: sourceSplit,
      }
      setVideoClips((prev) => prev.flatMap((c) => (c.id === clip.id ? [left, right] : [c])))
      setSelected({ kind: 'video', id: right.id })
      setStatusMsg(`Split video at ${formatTime(t)}`)
      return
    }

    if (sel?.kind === 'audio') {
      const clip = stateRef.current.audioClips.find((c) => c.id === sel.id)
      if (!clip) return
      const clipEnd = clip.timelineStart + (clip.trimEnd - clip.trimStart)
      if (t <= clip.timelineStart + 0.15 || t >= clipEnd - 0.15) {
        setStatusMsg('Move playhead inside the selected audio clip to split it.')
        return
      }
      pushUndoSnapshot()
      const offset = Number((t - clip.timelineStart).toFixed(2))
      const left: AudioClip = { ...clip, trimEnd: Number((clip.trimStart + offset).toFixed(2)) }
      const right: AudioClip = {
        ...clip,
        id: `${clip.track}_${Date.now()}_s`,
        timelineStart: Number(t.toFixed(2)),
        trimStart: Number((clip.trimStart + offset).toFixed(2)),
      }
      setAudioClips((prev) => prev.flatMap((c) => (c.id === clip.id ? [left, right] : [c])))
      setSelected({ kind: 'audio', id: right.id })
      setStatusMsg(`Split audio at ${formatTime(t)}`)
    }
  }

  const duplicateSelected = () => {
    const sel = stateRef.current.selected
    if (!sel) return
    if (sel.kind === 'video') {
      const src = stateRef.current.videoClips.find((c) => c.id === sel.id)
      if (!src) return
      pushUndoSnapshot()
      const copy: VideoClip = {
        ...src,
        id: `vclip_${Date.now()}_copy`,
        timelineStart: Number((src.timelineStart + getVideoClipDuration(src)).toFixed(2)),
      }
      setVideoClips((prev) => [...prev, copy])
      setSelected({ kind: 'video', id: copy.id })
    } else if (sel.kind === 'audio') {
      const src = stateRef.current.audioClips.find((c) => c.id === sel.id)
      if (!src) return
      pushUndoSnapshot()
      const copy: AudioClip = {
        ...src,
        id: `${src.track}_${Date.now()}_copy`,
        timelineStart: Number(
          (src.timelineStart + (src.trimEnd - src.trimStart) + 0.1).toFixed(2)
        ),
      }
      setAudioClips((prev) => [...prev, copy])
      setSelected({ kind: 'audio', id: copy.id })
    } else if (sel.kind === 'overlay') {
      const src = stateRef.current.overlays.find((o) => o.id === sel.id)
      if (!src) return
      pushUndoSnapshot()
      const span = src.endSec - src.startSec
      const copy: TextOverlay = {
        ...src,
        id: `txt_${Date.now()}_copy`,
        startSec: Number((src.endSec + 0.2).toFixed(2)),
        endSec: Number((src.endSec + 0.2 + span).toFixed(2)),
      }
      setOverlays((prev) => [...prev, copy])
      setSelected({ kind: 'overlay', id: copy.id })
    }
  }

  const deleteSelected = () => {
    const sel = stateRef.current.selected
    if (!sel) return
    pushUndoSnapshot()
    if (sel.kind === 'video') {
      setVideoClips((prev) => prev.filter((c) => c.id !== sel.id))
    } else if (sel.kind === 'audio') {
      setAudioClips((prev) => prev.filter((c) => c.id !== sel.id))
    } else if (sel.kind === 'overlay') {
      setOverlays((prev) => prev.filter((o) => o.id !== sel.id))
    }
    setSelected(null)
  }

  const autoCutSilence = (id: string) => {
    const clip = stateRef.current.audioClips.find((c) => c.id === id)
    if (!clip) return
    const visibleSpeech = clip.speechSegments
      .map((s) => ({
        start: Math.max(s.start, clip.trimStart),
        end: Math.min(s.end, clip.trimEnd),
      }))
      .filter((s) => s.end - s.start >= 0.15)

    if (visibleSpeech.length === 0) {
      setStatusMsg('No distinct silent pauses detected in this clip.')
      return
    }

    pushUndoSnapshot()
    let cursor = clip.timelineStart
    const newClips: AudioClip[] = visibleSpeech.map((seg, idx) => {
      const piece: AudioClip = {
        ...clip,
        id: `${clip.track}_${Date.now()}_${idx}`,
        timelineStart: Number(cursor.toFixed(2)),
        trimStart: Number(seg.start.toFixed(2)),
        trimEnd: Number(seg.end.toFixed(2)),
      }
      cursor += seg.end - seg.start + 0.08
      return piece
    })

    setAudioClips((prev) => prev.flatMap((c) => (c.id === id ? newClips : [c])))
    setSelected(newClips[0] ? { kind: 'audio', id: newClips[0].id } : null)
    setStatusMsg(`Cut dead air into ${newClips.length} talking clips`)
  }

  const jumpSpeech = (dir: 'prev' | 'next') => {
    const points: number[] = []
    for (const c of stateRef.current.audioClips) {
      for (const s of c.speechSegments) {
        if (s.end > c.trimStart && s.start < c.trimEnd) {
          points.push(Number((c.timelineStart + Math.max(0, s.start - c.trimStart)).toFixed(2)))
        }
      }
    }
    if (points.length === 0) {
      for (const c of stateRef.current.videoClips) {
        for (const s of c.speechSegments) {
          if (s.end > c.trimStart && s.start < c.trimEnd) {
            points.push(
              Number((c.timelineStart + Math.max(0, s.start - c.trimStart) / c.speed).toFixed(2))
            )
          }
        }
      }
    }
    const unique = Array.from(new Set(points)).sort((a, b) => a - b)
    if (unique.length === 0) {
      setStatusMsg('No talking points detected.')
      return
    }
    const now = currentTimeRef.current
    if (dir === 'next') {
      seekTo(unique.find((p) => p > now + 0.08) ?? unique[0])
    } else {
      seekTo([...unique].reverse().find((p) => p < now - 0.08) ?? unique[unique.length - 1])
    }
  }

  const addOverlay = () => {
    pushUndoSnapshot()
    const id = `txt_${Date.now()}`
    const cur = currentTimeRef.current
    setOverlays((prev) => [
      ...prev,
      {
        id,
        text: 'NEW TEXT HOOK',
        startSec: Number(cur.toFixed(1)),
        endSec: Number(Math.min(stateRef.current.timelineTotal, cur + 4).toFixed(1)),
        yPercent: 20,
        fontSize: 40,
        color: '#ffffff',
        bgColor: '#dc2626',
      },
    ])
    setSelected({ kind: 'overlay', id })
    setActiveTab('text')
  }

  const startExport = () => {
    const canvas = canvasRef.current
    if (!canvas || (videoClips.length === 0 && audioClips.length === 0) || isExporting) return

    const finalEnd = Math.max(0.25, renderEnd || naturalMediaEnd)
    setShowExportModal(false)
    const ctx = ensureAudioGraph()
    const dest = mediaDestRef.current
    if (!dest) return

    canvas.width = exportDim.w
    canvas.height = exportDim.h

    isPlayingRef.current = false
    stopScheduledAudio()
    videoRef.current?.pause()
    setPlayheadTime(0)
    syncVideoElementToTime(0, false)
    setIsExporting(true)
    setExportProgress(0)
    setStatusMsg(
      `Rendering ${formatTime(finalEnd)} (${exportDim.w}×${exportDim.h} @ ${exportCfg.fps}fps)...`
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
      setStatusMsg(
        `Downloaded ${exportDim.w}×${exportDim.h} (${(blob.size / 1_048_576).toFixed(1)} MB)`
      )
    }

    recorderRef.current = rec
    rec.start(250)

    window.setTimeout(() => {
      playStartTimelineRef.current = 0
      playStartAudioTimeRef.current = ctx.currentTime
      isPlayingRef.current = true
      setIsPlaying(true)
      syncVideoElementToTime(0, true)
      scheduleAudioFrom(0, finalEnd)
    }, 150)
  }

  const finishExport = () => {
    isPlayingRef.current = false
    setIsPlaying(false)
    videoRef.current?.pause()
    stopScheduledAudio()
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop()
    }
  }

  const selectedVideoClip =
    selected?.kind === 'video' ? videoClips.find((c) => c.id === selected.id) ?? null : null
  const selectedAudioClip =
    selected?.kind === 'audio' ? audioClips.find((c) => c.id === selected.id) ?? null : null
  const selectedOverlay =
    selected?.kind === 'overlay' ? overlays.find((o) => o.id === selected.id) ?? null : null

  const railItems: { id: SidebarTab; icon: string; label: string }[] = [
    { id: 'media', icon: '🎞', label: 'Media' },
    { id: 'audio', icon: '♫', label: 'Audio' },
    { id: 'text', icon: 'T', label: 'Text' },
    { id: 'frame', icon: '⬒', label: 'Frame' },
  ]

  return (
    <div
      style={{ backgroundColor: '#f8fafc', color: '#0f172a' }}
      className="fixed inset-0 z-[9999] flex flex-col h-[100dvh] w-screen overflow-hidden font-sans select-none"
    >
      <video
        ref={videoRef}
        onLoadedData={() => {
          const activeVid = findVideoClipAt(currentTimeRef.current, stateRef.current.videoClips)
          if (canvasRef.current) {
            drawFrameToCanvas(
              canvasRef.current,
              videoRef.current,
              Boolean(activeVid),
              exportCfg.fitMode,
              overlays,
              currentTimeRef.current
            )
          }
        }}
        preload="auto"
        playsInline
        className="fixed -left-[9999px] top-0 w-px h-px opacity-0 pointer-events-none"
      />

      {/* COMPACT WHITE TOP BAR */}
      <header
        style={{ backgroundColor: '#ffffff', borderBottom: '1px solid #e2e8f0' }}
        className="h-12 px-4 flex items-center justify-between shrink-0"
      >
        <div className="flex items-center gap-3">
          <span className="text-xs font-black tracking-widest text-slate-900">WRC STUDIO</span>
          <span className="text-[11px] text-slate-500 hidden sm:inline">{statusMsg}</span>
        </div>

        <div className="flex items-center gap-2.5">
          <span
            style={{ backgroundColor: '#fff1f2', border: '1px solid #fecdd3', color: '#be123c' }}
            className="px-2.5 py-1 rounded-md text-[10px] font-mono font-bold"
          >
            Final Length: {formatTime(renderEnd)}
          </span>
          <span
            style={{ backgroundColor: '#f1f5f9', border: '1px solid #e2e8f0', color: '#334155' }}
            className="px-2.5 py-1 rounded-md text-[10px] font-mono font-semibold"
          >
            {exportDim.w}×{exportDim.h} • {exportCfg.fps}fps
          </span>
          <button
            disabled={(videoClips.length === 0 && audioClips.length === 0) || isExporting}
            onClick={() => setShowExportModal(true)}
            style={{ backgroundColor: '#0f172a', color: '#ffffff' }}
            className="px-4 py-1.5 rounded-lg hover:opacity-90 disabled:opacity-35 text-xs font-bold shadow-xs transition"
          >
            {isExporting ? `Exporting ${exportProgress}%` : 'Export'}
          </button>
        </div>
      </header>

      {/* MAIN WORKSPACE */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Far-Left White Icon Rail */}
        <nav
          style={{ backgroundColor: '#ffffff', borderRight: '1px solid #e2e8f0' }}
          className="w-16 flex flex-col items-center py-2.5 gap-1.5 shrink-0"
        >
          {railItems.map((item) => {
            const active = activeTab === item.id
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(active ? null : item.id)}
                style={{
                  backgroundColor: active ? '#f1f5f9' : 'transparent',
                  color: active ? '#0f172a' : '#64748b',
                }}
                className="w-12 py-2 rounded-xl flex flex-col items-center gap-0.5 hover:bg-slate-50 transition"
              >
                <span className="text-base leading-none">{item.icon}</span>
                <span className="text-[10px] font-bold">{item.label}</span>
              </button>
            )
          })}
        </nav>

        {/* Resizable Left White Drawer */}
        {activeTab && (
          <>
            <aside
              style={{
                width: drawerWidth,
                backgroundColor: '#ffffff',
                borderRight: '1px solid #e2e8f0',
              }}
              className="p-3 flex flex-col gap-3 overflow-y-auto shrink-0"
            >
              {/* MEDIA BIN TAB */}
              {activeTab === 'media' && (
                <>
                  <label
                    style={{
                      backgroundColor: '#f8fafc',
                      border: '1.5px dashed #cbd5e1',
                    }}
                    className="cursor-pointer hover:border-emerald-500 rounded-xl p-4 flex flex-col items-center justify-center gap-1 transition"
                  >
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
                        style={{ backgroundColor: '#ffffff', border: '1px solid #e2e8f0' }}
                        className="rounded-lg overflow-hidden shadow-2xs flex flex-col"
                      >
                        <div
                          style={{ backgroundColor: '#f1f5f9' }}
                          className="aspect-video relative flex items-center justify-center overflow-hidden"
                        >
                          {a.kind === 'video' && a.thumbnail ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={a.thumbnail} alt={a.name} className="w-full h-full object-cover" />
                          ) : (
                            <span style={{ color: '#059669' }} className="text-2xl font-black">
                              ♫
                            </span>
                          )}
                          <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/75 text-white text-[9px] font-mono">
                            {formatTime(a.duration)}
                          </span>
                        </div>
                        <div className="p-1.5 space-y-1">
                          <div className="text-[10px] font-bold text-slate-700 truncate">{a.name}</div>
                          {a.kind === 'video' ? (
                            <button
                              onClick={() => appendVideoToTimeline(a)}
                              style={{
                                backgroundColor: '#e0f2fe',
                                color: '#0369a1',
                                border: '1px solid #bae6fd',
                              }}
                              className="w-full py-1 rounded text-[9px] font-bold"
                            >
                              + Add to Video Track
                            </button>
                          ) : (
                            <div className="grid grid-cols-3 gap-1">
                              {(['vo', 'bgm', 'sfx'] as AudioTrackType[]).map((tr) => (
                                <button
                                  key={tr}
                                  onClick={() => addAudioToTimeline(a, tr)}
                                  style={{
                                    backgroundColor: '#ecfdf5',
                                    color: '#047857',
                                    border: '1px solid #a7f3d0',
                                  }}
                                  className="py-0.5 rounded text-[8px] font-black uppercase"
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
                  {selectedAudioClip ? (
                    <div
                      style={{
                        backgroundColor: '#f0fdf4',
                        border: '1px solid #bbf7d0',
                      }}
                      className="rounded-xl p-3 space-y-2.5 text-[11px]"
                    >
                      <div className="font-bold text-emerald-900 truncate">{selectedAudioClip.name}</div>

                      <div className="flex gap-1.5">
                        <button
                          onClick={splitAtPlayhead}
                          style={{
                            backgroundColor: '#ffffff',
                            border: '1px solid #6ee7b7',
                            color: '#065f46',
                          }}
                          className="flex-1 py-1.5 rounded-lg text-[10px] font-bold"
                        >
                          ✂ Split (S)
                        </button>
                        <button
                          onClick={() => autoCutSilence(selectedAudioClip.id)}
                          style={{ backgroundColor: '#059669', color: '#ffffff' }}
                          className="flex-1 py-1.5 rounded-lg text-[10px] font-bold"
                        >
                          ⚡ Cut Silence
                        </button>
                      </div>

                      <div className="space-y-1">
                        <div className="flex justify-between text-[10px] text-slate-600">
                          <span>Clip Volume</span>
                          <span className="font-bold">{Math.round(selectedAudioClip.volume * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={1.5}
                          step={0.05}
                          value={selectedAudioClip.volume}
                          onPointerDown={() => pushUndoSnapshot()}
                          onChange={(e) =>
                            setAudioClips((prev) =>
                              prev.map((c) =>
                                c.id === selectedAudioClip.id
                                  ? { ...c, volume: parseFloat(e.target.value) }
                                  : c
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
                            value={selectedAudioClip.fadeIn}
                            onFocus={() => pushUndoSnapshot()}
                            onChange={(e) =>
                              setAudioClips((prev) =>
                                prev.map((c) =>
                                  c.id === selectedAudioClip.id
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
                            value={selectedAudioClip.fadeOut}
                            onFocus={() => pushUndoSnapshot()}
                            onChange={(e) =>
                              setAudioClips((prev) =>
                                prev.map((c) =>
                                  c.id === selectedAudioClip.id
                                    ? { ...c, fadeOut: parseFloat(e.target.value) || 0 }
                                    : c
                                )
                              )
                            }
                            className="w-full bg-white border border-slate-300 rounded px-1.5 py-1 font-mono text-slate-800"
                          />
                        </label>
                      </div>

                      <div className="pt-2 border-t border-emerald-200 space-y-1.5">
                        <div className="text-[10px] font-black uppercase tracking-wider text-emerald-800">
                          Talking Points ({selectedAudioClip.speechSegments.length})
                        </div>
                        <div className="max-h-44 overflow-y-auto space-y-1 pr-0.5">
                          {selectedAudioClip.speechSegments.length === 0 ? (
                            <div className="text-[10px] text-slate-400">No speech segments found.</div>
                          ) : (
                            selectedAudioClip.speechSegments.map((seg, idx) => {
                              const timelinePos =
                                selectedAudioClip.timelineStart +
                                Math.max(0, seg.start - selectedAudioClip.trimStart)
                              return (
                                <button
                                  key={idx}
                                  onClick={() => seekTo(timelinePos)}
                                  style={{
                                    backgroundColor: '#ffffff',
                                    border: '1px solid #a7f3d0',
                                  }}
                                  className="w-full flex items-center justify-between px-2 py-1 rounded hover:bg-emerald-100 text-[10px] font-mono text-slate-700"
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
                      Click any green audio clip on the timeline to split, cut dead air, or jump through talking points.
                    </div>
                  )}
                </div>
              )}

              {/* TEXT TAB */}
              {activeTab === 'text' && (
                <div className="space-y-3">
                  <button
                    onClick={addOverlay}
                    style={{ backgroundColor: '#0f172a', color: '#ffffff' }}
                    className="w-full py-2 rounded-lg text-xs font-bold"
                  >
                    + Add Text Hook
                  </button>
                  {selectedOverlay && (
                    <div
                      style={{ backgroundColor: '#f8fafc', border: '1px solid #e2e8f0' }}
                      className="rounded-xl p-3 space-y-2.5 text-xs"
                    >
                      <input
                        type="text"
                        value={selectedOverlay.text}
                        onFocus={() => pushUndoSnapshot()}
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
                          onPointerDown={() => pushUndoSnapshot()}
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
                          onPointerDown={() => pushUndoSnapshot()}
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

              {/* FRAME & SELECTED VIDEO CLIP INSPECTOR TAB */}
              {activeTab === 'frame' && (
                <div className="space-y-3 text-xs">
                  <div className="space-y-1.5">
                    <span className="text-[10px] font-bold text-slate-500 uppercase">Aspect Ratio</span>
                    <div className="grid grid-cols-4 gap-1">
                      {(['auto', '9:16', '16:9', '1:1'] as AspectPreset[]).map((a) => (
                        <button
                          key={a}
                          onClick={() => setExportCfg((c) => ({ ...c, aspect: a }))}
                          style={{
                            backgroundColor: exportCfg.aspect === a ? '#0f172a' : '#ffffff',
                            color: exportCfg.aspect === a ? '#ffffff' : '#334155',
                            border: '1px solid #cbd5e1',
                          }}
                          className="py-1.5 rounded font-bold uppercase text-[10px]"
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
                          style={{
                            backgroundColor: exportCfg.fitMode === m ? '#ecfeff' : '#ffffff',
                            color: exportCfg.fitMode === m ? '#0e7490' : '#475569',
                            border: `1px solid ${exportCfg.fitMode === m ? '#22d3ee' : '#cbd5e1'}`,
                          }}
                          className="py-1.5 rounded font-bold capitalize text-[10px]"
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>

                  {selectedVideoClip && (
                    <div
                      style={{ backgroundColor: '#f0f9ff', border: '1px solid #bae6fd' }}
                      className="rounded-xl p-3 space-y-2.5"
                    >
                      <div className="font-bold text-sky-900 truncate text-[11px]">
                        Selected Clip: {selectedVideoClip.name}
                      </div>
                      <button
                        onClick={splitAtPlayhead}
                        style={{
                          backgroundColor: '#0284c7',
                          color: '#ffffff',
                        }}
                        className="w-full py-1.5 rounded-lg text-[10px] font-bold"
                      >
                        ✂ Split Video Clip at Playhead (S)
                      </button>
                      <div className="space-y-1">
                        <span className="text-[10px] font-bold text-slate-500 uppercase block">
                          Clip Speed ({selectedVideoClip.speed}x)
                        </span>
                        <div className="grid grid-cols-4 gap-1">
                          {[0.75, 1, 1.15, 1.25].map((sp) => (
                            <button
                              key={sp}
                              onClick={() => {
                                pushUndoSnapshot()
                                setVideoClips((prev) =>
                                  prev.map((c) =>
                                    c.id === selectedVideoClip.id ? { ...c, speed: sp } : c
                                  )
                                )
                              }}
                              style={{
                                backgroundColor: selectedVideoClip.speed === sp ? '#0f172a' : '#ffffff',
                                color: selectedVideoClip.speed === sp ? '#ffffff' : '#334155',
                                border: '1px solid #cbd5e1',
                              }}
                              className="py-1 rounded font-bold text-[10px]"
                            >
                              {sp}x
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="pt-2 border-t border-slate-200 space-y-1.5">
                    <span className="text-[10px] font-bold text-rose-700 uppercase block">
                      Final Video End (sec)
                    </span>
                    <div className="flex gap-1.5">
                      <input
                        type="number"
                        min={0.25}
                        step={0.1}
                        value={renderEnd}
                        onFocus={() => pushUndoSnapshot()}
                        onChange={(e) => {
                          const v = Math.max(0.25, parseFloat(e.target.value) || 1)
                          setRenderEnd(Number(v.toFixed(2)))
                          setRenderEndLocked(true)
                        }}
                        className="flex-1 bg-white border border-slate-300 rounded px-2 py-1 font-mono text-slate-800"
                      />
                      <button
                        onClick={() => {
                          pushUndoSnapshot()
                          setRenderEndLocked(false)
                          if (naturalMediaEnd > 0) setRenderEnd(naturalMediaEnd)
                        }}
                        className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-[10px] font-bold text-slate-700"
                      >
                        Auto End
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

        {/* CENTER LIGHT-GRAY PREVIEW STAGE (Scroll Wheel Zoom + Drag Pan) */}
        <main
          ref={previewStageRef}
          onPointerDown={(e) => {
            if (e.button !== 0) return
            e.currentTarget.setPointerCapture(e.pointerId)
            setIsPanningPreview(true)
            previewPanRef.current = {
              startX: e.clientX,
              startY: e.clientY,
              origX: previewPan.x,
              origY: previewPan.y,
            }
          }}
          onPointerMove={(e) => {
            if (!previewPanRef.current) return
            setPreviewPan({
              x: previewPanRef.current.origX + (e.clientX - previewPanRef.current.startX),
              y: previewPanRef.current.origY + (e.clientY - previewPanRef.current.startY),
            })
          }}
          onPointerUp={() => {
            previewPanRef.current = null
            setIsPanningPreview(false)
          }}
          onPointerCancel={() => {
            previewPanRef.current = null
            setIsPanningPreview(false)
          }}
          onDoubleClick={() => {
            setPreviewZoom(1)
            setPreviewPan({ x: 0, y: 0 })
          }}
          style={{
            backgroundColor: '#f1f5f9',
            cursor: isPanningPreview ? 'grabbing' : previewZoom > 1 ? 'grab' : 'default',
          }}
          className="flex-1 flex items-center justify-center p-4 min-h-0 min-w-0 relative overflow-hidden"
        >
          {/* Top-Left Aspect Ratio Pill */}
          <div
            onPointerDown={(e) => e.stopPropagation()}
            style={{ backgroundColor: '#ffffff', border: '1px solid #e2e8f0' }}
            className="absolute top-3 left-3 shadow-2xs rounded-lg p-1 text-[10px] font-bold z-10"
          >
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

          {/* Top-Right Preview Zoom Indicator & Fit Reset Pill */}
          <div
            onPointerDown={(e) => e.stopPropagation()}
            style={{ backgroundColor: '#ffffff', border: '1px solid #e2e8f0' }}
            className="absolute top-3 right-3 shadow-2xs rounded-lg p-1 flex items-center gap-1 text-[10px] font-bold z-10"
          >
            <button
              onClick={() => setPreviewZoom((z) => Math.max(0.25, Number((z - 0.25).toFixed(2))))}
              className="px-1.5 py-0.5 rounded hover:bg-slate-100 text-slate-700"
              title="Zoom Out"
            >
              −
            </button>
            <span className="px-1.5 font-mono text-slate-800">
              {Math.round(previewZoom * 100)}%
            </span>
            <button
              onClick={() => setPreviewZoom((z) => Math.min(5, Number((z + 0.25).toFixed(2))))}
              className="px-1.5 py-0.5 rounded hover:bg-slate-100 text-slate-700"
              title="Zoom In"
            >
              +
            </button>
            {(previewZoom !== 1 || previewPan.x !== 0 || previewPan.y !== 0) && (
              <button
                onClick={() => {
                  setPreviewZoom(1)
                  setPreviewPan({ x: 0, y: 0 })
                }}
                className="ml-0.5 px-2 py-0.5 rounded bg-slate-900 text-white hover:bg-slate-700"
                title="Reset View (Double-click stage)"
              >
                Fit
              </button>
            )}
          </div>

          {videoClips.length === 0 && audioClips.length === 0 ? (
            <div className="text-center space-y-1.5 text-slate-400 pointer-events-none">
              <div className="text-sm font-bold text-slate-700">No Media on Timeline</div>
              <div className="text-xs">Upload a vertical or landscape video from the Media panel on the left.</div>
            </div>
          ) : (
            <div
              style={{
                transform: `translate(${previewPan.x}px, ${previewPan.y}px) scale(${previewZoom})`,
                transformOrigin: 'center center',
              }}
              className="w-full h-full flex items-center justify-center min-h-0 min-w-0 pointer-events-none"
            >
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

      {/* CapCut-Style Magnetic Timeline Resizer (24px invisible hit-zone + hover indicator) */}
      <div
        onPointerDown={(e) => {
          e.preventDefault()
          e.currentTarget.setPointerCapture(e.pointerId)
          resizeRef.current = { kind: 'timeline', startY: e.clientY, origH: timelineHeight }
        }}
        onDoubleClick={() =>
          setTimelineHeight((h) => (h < 380 ? Math.round(window.innerHeight * 0.55) : 280))
        }
        title="Drag up/down to resize timeline • Double-click to expand/collapse"
        style={{
          position: 'relative',
          height: 6,
          backgroundColor: '#f1f5f9',
          borderTop: '2px solid #22d3ee',
          cursor: 'ns-resize',
          flexShrink: 0,
          zIndex: 45,
          touchAction: 'none',
        }}
        className="group hover:border-cyan-500 transition-colors"
      >
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: -10,
            bottom: -10,
            cursor: 'ns-resize',
          }}
        />
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            transform: 'translate(-50%, -50%)',
            backgroundColor: '#ffffff',
            border: '1px solid #cbd5e1',
            borderRadius: 9999,
            padding: '1px 10px',
            fontSize: 9,
            fontWeight: 800,
            color: '#475569',
            boxShadow: '0 1px 3px rgba(0,0,0,0.12)',
            pointerEvents: 'none',
          }}
          className="opacity-75 group-hover:opacity-100 group-hover:border-cyan-500 group-hover:text-cyan-700 transition"
        >
          ⬍ Resize
        </div>
      </div>

      {/* BOTTOM WHITE TIMELINE */}
      <Timeline
        height={timelineHeight}
        timelineTotal={timelineTotal}
        currentTime={currentTime}
        renderEnd={renderEnd}
        isPlaying={isPlaying}
        isExporting={isExporting}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        videoClips={videoClips}
        audioClips={audioClips}
        overlays={overlays}
        videoMuted={videoMuted}
        onToggleVideoMute={() => setVideoMuted((m) => !m)}
        selected={selected}
        onSelect={(item) => {
          setSelected(item)
          if (item?.kind === 'audio') setActiveTab('audio')
          else if (item?.kind === 'overlay') setActiveTab('text')
          else if (item?.kind === 'video') setActiveTab('frame')
        }}
        timelineZoom={timelineZoom}
        onZoomChange={setTimelineZoom}
        onTogglePlay={togglePlay}
        onSeek={seekTo}
        onSplitAtPlayhead={splitAtPlayhead}
        onDuplicateSelected={duplicateSelected}
        onDeleteSelected={deleteSelected}
        onAutoCutSilence={autoCutSilence}
        onJumpSpeech={jumpSpeech}
        onSetRenderEndAtPlayhead={() => {
          pushUndoSnapshot()
          const next = Math.max(0.25, Number(currentTimeRef.current.toFixed(2)))
          setRenderEnd(next)
          setRenderEndLocked(true)
          setStatusMsg(`Final video end set to ${formatTime(next)}`)
        }}
        onStartDrag={(a) => {
          if (a.kind !== 'scrub') {
            dragStartSnapshotRef.current = takeSnapshot()
          }
          dragRef.current = a
        }}
        tracksContainerRef={tracksContainerRef}
      />

      {/* LIGHT-MODE EXPORT QUALITY MODAL */}
      {showExportModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            style={{ backgroundColor: '#ffffff', border: '1px solid #e2e8f0' }}
            className="w-full max-w-md rounded-2xl p-5 space-y-4 shadow-2xl text-xs text-slate-800"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-black uppercase tracking-wider text-slate-900">Export Settings</h2>
              <button
                onClick={() => setShowExportModal(false)}
                className="text-slate-400 hover:text-slate-700 text-lg"
              >
                ×
              </button>
            </div>

            <div
              style={{ backgroundColor: '#fff1f2', border: '1px solid #fecdd3' }}
              className="rounded-xl px-3 py-2 flex items-center justify-between font-mono text-[11px]"
            >
              <span className="font-bold text-rose-800">Final Video Length:</span>
              <span className="font-black text-rose-700">
                {formatTime(Math.max(0.25, renderEnd || naturalMediaEnd))}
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
                      style={{
                        backgroundColor: exportCfg.resolution === r ? '#0f172a' : '#f8fafc',
                        color: exportCfg.resolution === r ? '#ffffff' : '#334155',
                        border: '1px solid #cbd5e1',
                      }}
                      className="py-1.5 rounded-lg font-bold"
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
                        style={{
                          backgroundColor: exportCfg.fps === f ? '#0f172a' : '#f8fafc',
                          color: exportCfg.fps === f ? '#ffffff' : '#334155',
                          border: '1px solid #cbd5e1',
                        }}
                        className="py-1.5 rounded-lg font-bold"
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
                        style={{
                          backgroundColor: exportCfg.format === fmt ? '#0f172a' : '#f8fafc',
                          color: exportCfg.format === fmt ? '#ffffff' : '#334155',
                          border: '1px solid #cbd5e1',
                        }}
                        className="py-1.5 rounded-lg font-bold uppercase text-[10px]"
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
                      style={{
                        backgroundColor: exportCfg.mbps === q.mbps ? '#0f172a' : '#f8fafc',
                        color: exportCfg.mbps === q.mbps ? '#ffffff' : '#334155',
                        border: '1px solid #cbd5e1',
                      }}
                      className="py-1.5 rounded-lg font-bold flex flex-col items-center"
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
                style={{ backgroundColor: '#0f172a', color: '#ffffff' }}
                className="px-5 py-2 rounded-lg hover:opacity-90 font-bold"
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