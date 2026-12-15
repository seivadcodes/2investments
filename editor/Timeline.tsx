'use client'

import React from 'react'
import { formatTime } from './engine'
import type {
  AudioClip,
  AudioTrackType,
  DragAction,
  SpeechSegment,
  TextOverlay,
} from './types'

interface TimelineProps {
  height: number
  videoName: string
  duration: number
  timelineTotal: number
  currentTime: number
  trimStart: number
  trimEnd: number
  renderEnd: number
  videoPeaks: number[]
  videoSpeechSegments: SpeechSegment[]
  isPlaying: boolean
  isExporting: boolean
  hasVideo: boolean
  videoMuted: boolean
  onToggleVideoMute: () => void
  audioClips: AudioClip[]
  overlays: TextOverlay[]
  selectedClipId: string | null
  selectedOverlayId: string | null
  timelineZoom: number
  onZoomChange: (z: number) => void
  onTogglePlay: () => void
  onSeek: (t: number) => void
  onSetTrimIn: () => void
  onSetTrimOut: () => void
  onSetRenderEnd: () => void
  onSelectClip: (id: string | null) => void
  onSelectOverlay: (id: string | null) => void
  onSplitClip: (id: string) => void
  onAutoCutSilence: (id: string) => void
  onJumpSpeech: (dir: 'prev' | 'next') => void
  onDeleteSelected: () => void
  onStartDrag: (action: DragAction) => void
  tracksContainerRef: React.RefObject<HTMLDivElement | null>
}

// All-Green CapCut-inspired audio track palette
const TRACK_STYLES: {
  key: AudioTrackType
  label: string
  badge: string
  clipBg: string
  clipBorder: string
  speechFill: string
  waveFill: string
}[] = [
  {
    key: 'vo',
    label: 'VO',
    badge: 'text-emerald-700',
    clipBg: 'bg-emerald-600/85',
    clipBorder: 'border-emerald-700',
    speechFill: 'rgba(110, 231, 183, 0.35)',
    waveFill: 'rgba(255, 255, 255, 0.95)',
  },
  {
    key: 'bgm',
    label: 'BGM',
    badge: 'text-green-700',
    clipBg: 'bg-green-600/85',
    clipBorder: 'border-green-700',
    speechFill: 'rgba(134, 239, 172, 0.3)',
    waveFill: 'rgba(240, 253, 244, 0.9)',
  },
  {
    key: 'sfx',
    label: 'SFX',
    badge: 'text-teal-700',
    clipBg: 'bg-teal-600/85',
    clipBorder: 'border-teal-700',
    speechFill: 'rgba(94, 234, 212, 0.35)',
    waveFill: 'rgba(255, 255, 255, 0.92)',
  },
]

export function Timeline(props: TimelineProps) {
  const {
    height,
    videoName,
    duration,
    timelineTotal,
    currentTime,
    trimStart,
    trimEnd,
    renderEnd,
    videoPeaks,
    videoSpeechSegments,
    isPlaying,
    isExporting,
    hasVideo,
    videoMuted,
    onToggleVideoMute,
    audioClips,
    overlays,
    selectedClipId,
    selectedOverlayId,
    timelineZoom,
    onZoomChange,
    onTogglePlay,
    onSeek,
    onSetTrimIn,
    onSetTrimOut,
    onSetRenderEnd,
    onSelectClip,
    onSelectOverlay,
    onSplitClip,
    onAutoCutSilence,
    onJumpSpeech,
    onDeleteSelected,
    onStartDrag,
    tracksContainerRef,
  } = props

  const majorTicks = Math.max(8, Math.round(10 * timelineZoom))
  const playheadPct = Math.min(100, Math.max(0, (currentTime / timelineTotal) * 100))
  const renderEndPct = Math.min(100, Math.max(0, (renderEnd / timelineTotal) * 100))

  const handleScrubPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isExporting) return
    const container = tracksContainerRef.current
    if (!container) return
    onStartDrag({ kind: 'scrub' })
    const rect = container.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)))
    onSeek(ratio * timelineTotal)
  }

  return (
    <section
      style={{ height }}
      className="bg-white flex flex-col shrink-0 select-none text-slate-800"
    >
      {/* CapCut-Style White Timeline Header Toolbar */}
      <div className="h-10 px-3 border-b border-slate-200 flex items-center justify-between gap-2 bg-white shrink-0 overflow-x-auto">
        {/* Left Edit & Speech Tools */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            disabled={!selectedClipId || isExporting}
            onClick={() => selectedClipId && onSplitClip(selectedClipId)}
            title="Split Audio at Playhead (S)"
            className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 disabled:opacity-35 text-[11px] font-bold text-slate-700 border border-slate-200 transition"
          >
            ✂ Split
          </button>
          <button
            disabled={!selectedClipId || isExporting}
            onClick={() => selectedClipId && onAutoCutSilence(selectedClipId)}
            title="Remove Silent Dead Air from Selected Audio"
            className="px-2.5 py-1 rounded-md bg-emerald-50 hover:bg-emerald-100 disabled:opacity-35 text-[11px] font-bold text-emerald-700 border border-emerald-200 transition"
          >
            ⚡ Cut Silence
          </button>
          <button
            disabled={(!selectedClipId && !selectedOverlayId) || isExporting}
            onClick={onDeleteSelected}
            title="Delete Selected (Del)"
            className="px-2 py-1 rounded-md bg-slate-100 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 disabled:opacity-35 text-[11px] font-bold text-slate-700 border border-slate-200 transition"
          >
            🗑
          </button>

          <div className="w-px h-4 bg-slate-200 mx-0.5" />

          {/* Talking Point Jump Controls */}
          <button
            disabled={isExporting}
            onClick={() => onJumpSpeech('prev')}
            title="Jump to Previous Talking Point"
            className="px-2 py-1 rounded-md bg-emerald-50/70 hover:bg-emerald-100 text-[10px] font-bold text-emerald-800 border border-emerald-200"
          >
            ◀ Talk
          </button>
          <button
            disabled={isExporting}
            onClick={() => onJumpSpeech('next')}
            title="Jump to Next Talking Point"
            className="px-2 py-1 rounded-md bg-emerald-50/70 hover:bg-emerald-100 text-[10px] font-bold text-emerald-800 border border-emerald-200"
          >
            Talk ▶
          </button>

          <div className="w-px h-4 bg-slate-200 mx-0.5" />

          {/* Video Trim & Master Render End Controls */}
          <button
            disabled={!hasVideo || isExporting}
            onClick={onSetTrimIn}
            title="Set Video Start at Playhead"
            className="px-2 py-1 rounded-md bg-slate-50 hover:bg-slate-100 disabled:opacity-35 text-[10px] font-bold text-slate-700 border border-slate-200"
          >
            [ In
          </button>
          <button
            disabled={!hasVideo || isExporting}
            onClick={onSetTrimOut}
            title="Set Video End at Playhead"
            className="px-2 py-1 rounded-md bg-slate-50 hover:bg-slate-100 disabled:opacity-35 text-[10px] font-bold text-slate-700 border border-slate-200"
          >
            Out ]
          </button>
          <button
            disabled={!hasVideo || isExporting}
            onClick={onSetRenderEnd}
            title="Mark Final Export End at Playhead (E)"
            className="px-2.5 py-1 rounded-md bg-rose-50 hover:bg-rose-100 disabled:opacity-35 text-[10px] font-black text-rose-700 border border-rose-300"
          >
            🏁 Set Render End (E)
          </button>
        </div>

        {/* Center Transport & Timecode */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            disabled={!hasVideo || isExporting}
            onClick={onTogglePlay}
            className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-black shadow-sm transition ${
              isPlaying
                ? 'bg-rose-600 hover:bg-rose-500 text-white'
                : 'bg-slate-900 hover:bg-slate-700 text-white'
            } disabled:opacity-35`}
          >
            {isPlaying ? '❚❚' : '▶'}
          </button>
          <div className="font-mono text-xs text-slate-700">
            <span className="text-slate-950 font-bold">{formatTime(currentTime)}</span>
            <span className="text-slate-300 mx-1.5">|</span>
            <span className="text-rose-600 font-bold" title="Render End Time">
              End {formatTime(renderEnd)}
            </span>
          </div>
        </div>

        {/* Right Zoom Controls */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => onZoomChange(Math.max(1, Number((timelineZoom - 0.5).toFixed(2))))}
            className="w-6 h-6 rounded-full border border-slate-300 hover:bg-slate-100 text-xs font-bold text-slate-700"
          >
            −
          </button>
          <input
            type="range"
            min={1}
            max={5}
            step={0.25}
            value={timelineZoom}
            onChange={(e) => onZoomChange(parseFloat(e.target.value))}
            className="w-24 accent-slate-800 cursor-pointer"
          />
          <button
            onClick={() => onZoomChange(Math.min(5, Number((timelineZoom + 0.5).toFixed(2))))}
            className="w-6 h-6 rounded-full border border-slate-300 hover:bg-slate-100 text-xs font-bold text-slate-700"
          >
            +
          </button>
        </div>
      </div>

      {/* Track Gutter + Scrollable Lanes */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Track Header Gutter */}
        <div className="w-[74px] bg-white border-r border-slate-200 shrink-0 flex flex-col text-[10px] font-black text-slate-500">
          <div className="h-9 border-b border-slate-200 flex items-center justify-center text-[9px] text-slate-400 tracking-wider bg-slate-50/70">
            TIME
          </div>
          <div className="flex-1 overflow-hidden flex flex-col gap-2 py-2 px-2">
            <div className="h-7 flex items-center justify-between">
              <span className="text-pink-600">TEXT</span>
            </div>
            <div className="h-12 flex items-center justify-between">
              <span className="text-sky-700">VIDEO</span>
              <button
                onClick={onToggleVideoMute}
                title={videoMuted ? 'Unmute Video' : 'Mute Video'}
                className={`text-xs px-1 py-0.5 rounded hover:bg-slate-100 ${
                  videoMuted ? 'bg-rose-50 text-rose-600' : 'text-slate-600'
                }`}
              >
                {videoMuted ? '🔇' : '🔊'}
              </button>
            </div>
            {TRACK_STYLES.map((t) => (
              <div key={t.key} className="h-12 flex items-center justify-between">
                <span className={t.badge}>{t.label}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Scrollable Multi-Track Canvas */}
        <div className="flex-1 overflow-x-auto overflow-y-auto bg-white">
          <div
            ref={tracksContainerRef}
            style={{ width: `${timelineZoom * 100}%`, minWidth: '100%' }}
            className="relative min-h-full"
          >
            {/* STICKY LIGHT-MODE TIME RULER */}
            <div
              onPointerDown={handleScrubPointerDown}
              className="sticky top-0 z-20 h-9 bg-slate-50 border-b border-slate-200 cursor-ew-resize relative"
            >
              {Array.from({ length: majorTicks + 1 }).map((_, i) => {
                const pct = (i / majorTicks) * 100
                const sec = (timelineTotal * i) / majorTicks
                return (
                  <div
                    key={i}
                    style={{ left: `${pct}%` }}
                    className="absolute top-0 bottom-0 pointer-events-none"
                  >
                    <div className="absolute bottom-0 w-px h-3 bg-slate-300" />
                    <span
                      className={`absolute top-2 text-[10px] font-mono font-medium text-slate-500 whitespace-nowrap ${
                        i === 0
                          ? 'left-1.5'
                          : i === majorTicks
                            ? '-translate-x-full -ml-1.5'
                            : '-translate-x-1/2'
                      }`}
                    >
                      {formatTime(sec)}
                    </span>
                  </div>
                )
              })}

              {Array.from({ length: majorTicks * 4 }).map((_, i) => {
                if (i % 4 === 0) return null
                const pct = (i / (majorTicks * 4)) * 100
                return (
                  <div
                    key={`sub_${i}`}
                    style={{ left: `${pct}%` }}
                    className="absolute bottom-0 w-px h-1.5 bg-slate-200 pointer-events-none"
                  />
                )
              })}
            </div>

            {/* TRACK LANES */}
            <div className="py-2 px-1 space-y-2 relative">
              {/* TEXT TRACK */}
              <div className="h-7 rounded-md bg-slate-100/90 border border-slate-200/80 relative overflow-hidden">
                {overlays.map((ov) => {
                  const leftPct = (ov.startSec / timelineTotal) * 100
                  const widthPct = Math.max(1.5, ((ov.endSec - ov.startSec) / timelineTotal) * 100)
                  const isSel = selectedOverlayId === ov.id
                  return (
                    <div
                      key={ov.id}
                      onPointerDown={(e) => {
                        e.stopPropagation()
                        onSelectOverlay(ov.id)
                        onSelectClip(null)
                        onStartDrag({
                          kind: 'overlay-move',
                          id: ov.id,
                          startX: e.clientX,
                          origStart: ov.startSec,
                          origEnd: ov.endSec,
                        })
                      }}
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      className={`absolute top-0.5 bottom-0.5 rounded cursor-grab active:cursor-grabbing flex items-center px-2.5 border ${
                        isSel
                          ? 'bg-pink-500 border-slate-900 ring-1 ring-slate-900 z-10'
                          : 'bg-pink-500/85 border-pink-600'
                      }`}
                    >
                      <div
                        onPointerDown={(e) => {
                          e.stopPropagation()
                          onStartDrag({
                            kind: 'overlay-trim-start',
                            id: ov.id,
                            startX: e.clientX,
                            origStart: ov.startSec,
                            origEnd: ov.endSec,
                          })
                        }}
                        className="absolute left-0 top-0 bottom-0 w-2 bg-white/90 hover:bg-white cursor-ew-resize rounded-l"
                      />
                      <span className="text-[10px] font-bold text-white truncate pointer-events-none">
                        {ov.text}
                      </span>
                      <div
                        onPointerDown={(e) => {
                          e.stopPropagation()
                          onStartDrag({
                            kind: 'overlay-trim-end',
                            id: ov.id,
                            startX: e.clientX,
                            origStart: ov.startSec,
                            origEnd: ov.endSec,
                          })
                        }}
                        className="absolute right-0 top-0 bottom-0 w-2 bg-white/90 hover:bg-white cursor-ew-resize rounded-r"
                      />
                    </div>
                  )
                })}
              </div>

              {/* VIDEO TRACK (WITH TALKING-POINT HIGHLIGHTS & WAVEFORM) */}
              <div className="h-12 rounded-md bg-slate-100/90 border border-slate-200/80 relative overflow-hidden">
                {duration > 0 ? (
                  <div
                    style={{
                      left: `${(trimStart / timelineTotal) * 100}%`,
                      width: `${Math.max(1.5, ((trimEnd - trimStart) / timelineTotal) * 100)}%`,
                    }}
                    className="absolute top-0.5 bottom-0.5 rounded-md bg-sky-500 border border-sky-600 overflow-hidden shadow-sm"
                  >
                    {/* Speech Talking-Point Highlights inside Video Track */}
                    {videoSpeechSegments.map((seg, idx) => {
                      const visStart = Math.max(seg.start, trimStart)
                      const visEnd = Math.min(seg.end, trimEnd)
                      if (visEnd <= visStart) return null
                      const span = Math.max(0.1, trimEnd - trimStart)
                      const l = ((visStart - trimStart) / span) * 100
                      const w = ((visEnd - visStart) / span) * 100
                      return (
                        <div
                          key={idx}
                          style={{ left: `${l}%`, width: `${w}%` }}
                          className="absolute top-0 bottom-0 bg-emerald-300/35 border-t-2 border-emerald-200 pointer-events-none"
                        />
                      )
                    })}

                    {/* Video Audio Waveform if available */}
                    {videoPeaks.length > 0 && (
                      <svg
                        viewBox={`0 0 ${videoPeaks.length * 4} 100`}
                        preserveAspectRatio="none"
                        className="absolute inset-x-0 bottom-0 h-5 w-full opacity-70 pointer-events-none"
                      >
                        {videoPeaks.map((p, i) => {
                          const barH = Math.max(10, Math.round(p * 90))
                          return (
                            <rect
                              key={i}
                              x={i * 4 + 0.6}
                              y={100 - barH}
                              width={2.6}
                              height={barH}
                              fill="rgba(255,255,255,0.85)"
                            />
                          )
                        })}
                      </svg>
                    )}

                    {/* Left Trim Handle */}
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation()
                        onStartDrag({
                          kind: 'video-trim-start',
                          startX: e.clientX,
                          origStart: trimStart,
                        })
                      }}
                      className="absolute left-0 top-0 bottom-0 w-2.5 bg-white hover:bg-sky-50 cursor-ew-resize rounded-l flex items-center justify-center border-r border-sky-600/30 z-20"
                    >
                      <div className="w-0.5 h-4 bg-sky-700 rounded-full" />
                    </div>

                    <div className="relative z-10 px-3.5 pt-1 pointer-events-none">
                      <span className="text-xs font-bold text-white drop-shadow-sm truncate block">
                        🎞 {videoName} ({formatTime(trimEnd - trimStart)})
                      </span>
                    </div>

                    {/* Right Trim Handle */}
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation()
                        onStartDrag({
                          kind: 'video-trim-end',
                          startX: e.clientX,
                          origEnd: trimEnd,
                        })
                      }}
                      className="absolute right-0 top-0 bottom-0 w-2.5 bg-white hover:bg-sky-50 cursor-ew-resize rounded-r flex items-center justify-center border-l border-sky-600/30 z-20"
                    >
                      <div className="w-0.5 h-4 bg-sky-700 rounded-full" />
                    </div>
                  </div>
                ) : (
                  <div className="h-full flex items-center px-3 text-xs text-slate-400">
                    Load a video from the Media panel to start editing
                  </div>
                )}
              </div>

              {/* ALL-GREEN AUDIO TRACKS WITH TALKING-POINT HIGHLIGHTS & SVG WAVEFORMS */}
              {TRACK_STYLES.map((tr) => {
                const clips = audioClips.filter((c) => c.track === tr.key)
                return (
                  <div
                    key={tr.key}
                    className="h-12 rounded-md bg-slate-100/90 border border-slate-200/80 relative overflow-hidden"
                  >
                    {clips.map((clip) => {
                      const clipLen = Math.max(0.1, clip.trimEnd - clip.trimStart)
                      const leftPct = (clip.timelineStart / timelineTotal) * 100
                      const widthPct = Math.max(1.5, (clipLen / timelineTotal) * 100)
                      const isSel = selectedClipId === clip.id

                      const sIdx = Math.floor((clip.trimStart / clip.sourceDuration) * clip.peaks.length)
                      const eIdx = Math.max(
                        sIdx + 1,
                        Math.ceil((clip.trimEnd / clip.sourceDuration) * clip.peaks.length)
                      )
                      const visiblePeaks = clip.peaks.slice(sIdx, eIdx)

                      return (
                        <div
                          key={clip.id}
                          onPointerDown={(e) => {
                            e.stopPropagation()
                            onSelectClip(clip.id)
                            onSelectOverlay(null)
                            onStartDrag({
                              kind: 'audio-move',
                              id: clip.id,
                              startX: e.clientX,
                              origTimelineStart: clip.timelineStart,
                            })
                          }}
                          style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                          className={`absolute top-0.5 bottom-0.5 rounded-md cursor-grab active:cursor-grabbing overflow-hidden border shadow-sm ${
                            tr.clipBg
                          } ${isSel ? 'border-slate-950 ring-2 ring-emerald-300 z-10' : tr.clipBorder} ${
                            clip.muted ? 'opacity-40 grayscale' : ''
                          }`}
                        >
                          {/* Detected Speech Talking-Point Blocks */}
                          {clip.speechSegments.map((seg, idx) => {
                            const visStart = Math.max(seg.start, clip.trimStart)
                            const visEnd = Math.min(seg.end, clip.trimEnd)
                            if (visEnd <= visStart) return null
                            const segLeft = ((visStart - clip.trimStart) / clipLen) * 100
                            const segWidth = ((visEnd - visStart) / clipLen) * 100
                            return (
                              <div
                                key={idx}
                                style={{
                                  left: `${segLeft}%`,
                                  width: `${segWidth}%`,
                                  backgroundColor: tr.speechFill,
                                }}
                                className="absolute top-0 bottom-0 border-t-2 border-lime-200 pointer-events-none"
                              />
                            )
                          })}

                          {/* Centered Mirrored SVG Waveform */}
                          <svg
                            viewBox={`0 0 ${Math.max(1, visiblePeaks.length) * 4} 100`}
                            preserveAspectRatio="none"
                            className="absolute inset-0 w-full h-full pointer-events-none"
                          >
                            {visiblePeaks.map((p, i) => {
                              const barH = Math.max(8, Math.round(p * 88))
                              const y = (100 - barH) / 2
                              return (
                                <rect
                                  key={i}
                                  x={i * 4 + 0.6}
                                  y={y}
                                  width={2.6}
                                  height={barH}
                                  rx={1.2}
                                  fill={tr.waveFill}
                                />
                              )
                            })}
                          </svg>

                          {/* Compact Clip Name Pill */}
                          <div className="relative z-10 px-2.5 pt-0.5 pointer-events-none">
                            <span className="inline-block max-w-full truncate px-1.5 py-0.5 rounded bg-black/45 text-[9px] font-bold text-white">
                              {clip.name}
                            </span>
                          </div>

                          {/* Left Trim Handle */}
                          <div
                            onPointerDown={(e) => {
                              e.stopPropagation()
                              onSelectClip(clip.id)
                              onStartDrag({
                                kind: 'audio-trim-start',
                                id: clip.id,
                                startX: e.clientX,
                                origTimelineStart: clip.timelineStart,
                                origTrimStart: clip.trimStart,
                                origTrimEnd: clip.trimEnd,
                              })
                            }}
                            className="absolute left-0 top-0 bottom-0 w-2.5 bg-white/95 hover:bg-white cursor-ew-resize z-20 flex items-center justify-center"
                          >
                            <div className="w-0.5 h-4 bg-emerald-900 rounded-full" />
                          </div>

                          {/* Right Trim Handle */}
                          <div
                            onPointerDown={(e) => {
                              e.stopPropagation()
                              onSelectClip(clip.id)
                              onStartDrag({
                                kind: 'audio-trim-end',
                                id: clip.id,
                                startX: e.clientX,
                                origTrimEnd: clip.trimEnd,
                              })
                            }}
                            className="absolute right-0 top-0 bottom-0 w-2.5 bg-white/95 hover:bg-white cursor-ew-resize z-20 flex items-center justify-center"
                          >
                            <div className="w-0.5 h-4 bg-emerald-900 rounded-full" />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )
              })}

              {/* DIMMED EXCLUDED REGION AFTER RENDER END */}
              {renderEndPct < 100 && (
                <div
                  style={{ left: `${renderEndPct}%`, right: '0%' }}
                  className="absolute top-0 bottom-0 bg-slate-900/15 pointer-events-none z-20 backdrop-grayscale-[60%]"
                />
              )}
            </div>

            {/* DRAGGABLE MASTER RENDER END MARKER */}
            <div
              style={{ left: `${renderEndPct}%` }}
              className="absolute top-0 bottom-0 w-[2px] bg-rose-600 pointer-events-none z-30"
            >
              <div
                onPointerDown={(e) => {
                  e.stopPropagation()
                  if (isExporting) return
                  onStartDrag({
                    kind: 'render-end',
                    startX: e.clientX,
                    origRenderEnd: renderEnd,
                  })
                }}
                title={`Render End: ${formatTime(renderEnd)} (Drag to adjust)`}
                className="pointer-events-auto cursor-ew-resize -translate-x-1/2 mt-0.5 px-1.5 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white text-[9px] font-black tracking-wider shadow-md whitespace-nowrap"
              >
                END
              </div>
            </div>

            {/* LARGE, EASY-TO-GRAB PLAYHEAD HANDLE & NEEDLE */}
            <div
              style={{ left: `${playheadPct}%` }}
              className="absolute top-0 bottom-0 z-40 pointer-events-none"
            >
              {/* Wide 16px invisible grab strip along the entire vertical line */}
              <div
                onPointerDown={handleScrubPointerDown}
                className="pointer-events-auto cursor-ew-resize absolute top-0 bottom-0 -left-2 w-4"
              />
              {/* Solid 2.5px vertical needle */}
              <div className="w-[2.5px] -ml-[1.25px] h-full bg-slate-950 shadow-[0_0_6px_rgba(0,0,0,0.25)]" />
              {/* Large 22px x 24px Shield Handle Cap in Ruler */}
              <div
                onPointerDown={handleScrubPointerDown}
                title="Drag to Scrub Timeline"
                className="pointer-events-auto cursor-ew-resize absolute top-0 -left-[11px] w-[22px] h-6 bg-slate-950 hover:bg-cyan-600 text-white flex items-center justify-center rounded-t-md shadow-md transition-colors"
                style={{ clipPath: 'polygon(0 0, 100% 0, 100% 68%, 50% 100%, 0 68%)' }}
              >
                <div className="flex gap-[2px] mb-1">
                  <span className="w-[1.5px] h-2.5 bg-white/85 rounded-full" />
                  <span className="w-[1.5px] h-2.5 bg-white/85 rounded-full" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}