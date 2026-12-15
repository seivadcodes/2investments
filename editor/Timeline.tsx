'use client'

import React from 'react'
import { formatTime, getVideoClipDuration } from './engine'
import type {
  AudioClip,
  AudioTrackType,
  DragAction,
  SelectedItem,
  TextOverlay,
  VideoClip,
} from './types'

interface TimelineProps {
  height: number
  timelineTotal: number
  currentTime: number
  renderEnd: number
  isPlaying: boolean
  isExporting: boolean
  videoClips: VideoClip[]
  audioClips: AudioClip[]
  overlays: TextOverlay[]
  videoMuted: boolean
  onToggleVideoMute: () => void
  selected: SelectedItem
  onSelect: (item: SelectedItem) => void
  timelineZoom: number
  onZoomChange: (z: number) => void
  onTogglePlay: () => void
  onSeek: (t: number) => void
  onSplitAtPlayhead: () => void
  onDuplicateSelected: () => void
  onDeleteSelected: () => void
  onAutoCutSilence: (audioClipId: string) => void
  onJumpSpeech: (dir: 'prev' | 'next') => void
  onSetRenderEndAtPlayhead: () => void
  onStartDrag: (action: DragAction) => void
  tracksContainerRef: React.RefObject<HTMLDivElement | null>
}

const AUDIO_TRACKS: {
  key: AudioTrackType
  label: string
  labelColor: string
  clipBg: string
  clipBorder: string
  speechHighlight: string
  waveColor: string
}[] = [
  {
    key: 'vo',
    label: 'VO',
    labelColor: '#047857',
    clipBg: '#059669',
    clipBorder: '#065f46',
    speechHighlight: 'rgba(167, 243, 208, 0.36)',
    waveColor: '#ffffff',
  },
  {
    key: 'bgm',
    label: 'BGM',
    labelColor: '#15803d',
    clipBg: '#16a34a',
    clipBorder: '#166534',
    speechHighlight: 'rgba(187, 247, 208, 0.34)',
    waveColor: '#f0fdf4',
  },
  {
    key: 'sfx',
    label: 'SFX',
    labelColor: '#0f766e',
    clipBg: '#0d9488',
    clipBorder: '#115e59',
    speechHighlight: 'rgba(153, 246, 228, 0.36)',
    waveColor: '#ffffff',
  },
]

export function Timeline(props: TimelineProps) {
  const {
    height,
    timelineTotal,
    currentTime,
    renderEnd,
    isPlaying,
    isExporting,
    videoClips,
    audioClips,
    overlays,
    videoMuted,
    onToggleVideoMute,
    selected,
    onSelect,
    timelineZoom,
    onZoomChange,
    onTogglePlay,
    onSeek,
    onSplitAtPlayhead,
    onDuplicateSelected,
    onDeleteSelected,
    onAutoCutSilence,
    onJumpSpeech,
    onSetRenderEndAtPlayhead,
    onStartDrag,
    tracksContainerRef,
  } = props

  const majorTicks = Math.max(8, Math.round(10 * timelineZoom))
  const playheadPct = Math.min(100, Math.max(0, (currentTime / timelineTotal) * 100))
  const renderEndPct = Math.min(100, Math.max(0, (renderEnd / timelineTotal) * 100))

  const hasContent = videoClips.length > 0 || audioClips.length > 0
  const canSplit = selected?.kind === 'video' || selected?.kind === 'audio'

  // Click or drag ANYWHERE on empty timeline space -> moves playhead immediately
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
      style={{ height, backgroundColor: '#ffffff', color: '#0f172a' }}
      className="flex flex-col shrink-0 select-none"
    >
      {/* CONTEXTUAL EDITOR TOOLBAR */}
      <div
        style={{ backgroundColor: '#ffffff', borderBottom: '1px solid #e2e8f0' }}
        className="h-10 px-3 flex items-center justify-between gap-2 shrink-0 overflow-x-auto"
      >
        {/* Left: Selection-Aware Split / Silence / Duplicate / Delete + Talking Points */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            disabled={!canSplit || isExporting}
            onClick={onSplitAtPlayhead}
            title="Split Selected Video or Audio at Playhead (S)"
            style={{
              backgroundColor: canSplit ? '#0f172a' : '#f1f5f9',
              color: canSplit ? '#ffffff' : '#94a3b8',
            }}
            className="px-2.5 py-1 rounded-md text-[11px] font-bold transition shadow-2xs"
          >
            ✂ Split (S)
          </button>

          {selected?.kind === 'audio' && (
            <button
              disabled={isExporting}
              onClick={() => onAutoCutSilence(selected.id)}
              title="Automatically cut out silent pauses and tighten talking points"
              style={{
                backgroundColor: '#ecfdf5',
                color: '#047857',
                border: '1px solid #6ee7b7',
              }}
              className="px-2.5 py-1 rounded-md text-[11px] font-bold hover:opacity-90 transition"
            >
              ⚡ Cut Silence
            </button>
          )}

          <button
            disabled={!selected || isExporting}
            onClick={onDuplicateSelected}
            title="Duplicate Selected Clip"
            style={{
              backgroundColor: '#f8fafc',
              color: selected ? '#1e293b' : '#cbd5e1',
              border: '1px solid #e2e8f0',
            }}
            className="px-2 py-1 rounded-md text-[11px] font-bold"
          >
            📋 Duplicate
          </button>

          <button
            disabled={!selected || isExporting}
            onClick={onDeleteSelected}
            title="Delete Selected Clip (Del)"
            style={{
              backgroundColor: selected ? '#fef2f2' : '#f8fafc',
              color: selected ? '#dc2626' : '#cbd5e1',
              border: `1px solid ${selected ? '#fecaca' : '#e2e8f0'}`,
            }}
            className="px-2 py-1 rounded-md text-[11px] font-bold"
          >
            🗑 Delete
          </button>

          <div className="w-px h-4 bg-slate-200 mx-0.5" />

          {/* Talking Point Navigation */}
          <button
            disabled={isExporting}
            onClick={() => onJumpSpeech('prev')}
            title="Jump to Previous Talking Point"
            style={{
              backgroundColor: '#f0fdf4',
              color: '#15803d',
              border: '1px solid #bbf7d0',
            }}
            className="px-2 py-1 rounded-md text-[10px] font-bold hover:opacity-90"
          >
            ◀ Talk
          </button>
          <button
            disabled={isExporting}
            onClick={() => onJumpSpeech('next')}
            title="Jump to Next Talking Point"
            style={{
              backgroundColor: '#f0fdf4',
              color: '#15803d',
              border: '1px solid #bbf7d0',
            }}
            className="px-2 py-1 rounded-md text-[10px] font-bold hover:opacity-90"
          >
            Talk ▶
          </button>

          <button
            disabled={!hasContent || isExporting}
            onClick={onSetRenderEndAtPlayhead}
            title="Set Final Video End at Playhead (E)"
            style={{
              backgroundColor: '#fff1f2',
              color: '#be123c',
              border: '1px solid #fecdd3',
            }}
            className="px-2 py-1 rounded-md text-[10px] font-black"
          >
            ⇥ End Here (E)
          </button>
        </div>

        {/* Center: Play/Pause + Live Timecode */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            disabled={!hasContent || isExporting}
            onClick={onTogglePlay}
            style={{
              backgroundColor: isPlaying ? '#e11d48' : '#0f172a',
              color: '#ffffff',
            }}
            className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-black shadow-xs disabled:opacity-35"
          >
            {isPlaying ? '❚❚' : '▶'}
          </button>
          <div className="font-mono text-xs">
            <span className="font-bold text-slate-950">{formatTime(currentTime)}</span>
            <span className="text-slate-300 mx-1.5">|</span>
            <span className="font-bold text-rose-600">{formatTime(renderEnd)}</span>
          </div>
        </div>

        {/* Right: Zoom Slider */}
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
            className="w-24 accent-slate-900 cursor-pointer"
          />
          <button
            onClick={() => onZoomChange(Math.min(5, Number((timelineZoom + 0.5).toFixed(2))))}
            className="w-6 h-6 rounded-full border border-slate-300 hover:bg-slate-100 text-xs font-bold text-slate-700"
          >
            +
          </button>
        </div>
      </div>

      {/* TRACK HEADER GUTTER + SCROLLABLE TIMELINE */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Fixed Track Labels */}
        <div
          style={{ backgroundColor: '#ffffff', borderRight: '1px solid #e2e8f0' }}
          className="w-[74px] shrink-0 flex flex-col text-[10px] font-black"
        >
          <div
            style={{ backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#64748b' }}
            className="h-9 flex items-center justify-center text-[9px] tracking-wider"
          >
            TIME
          </div>
          <div className="flex-1 overflow-hidden flex flex-col gap-2 py-2 px-2">
            <div className="h-7 flex items-center justify-between">
              <span style={{ color: '#db2777' }}>TEXT</span>
            </div>
            <div className="h-12 flex items-center justify-between">
              <span style={{ color: '#0284c7' }}>VIDEO</span>
              <button
                onClick={onToggleVideoMute}
                title={videoMuted ? 'Unmute Video' : 'Mute Video'}
                className="text-xs px-1 py-0.5 rounded hover:bg-slate-100"
              >
                {videoMuted ? '🔇' : '🔊'}
              </button>
            </div>
            {AUDIO_TRACKS.map((t) => (
              <div key={t.key} className="h-12 flex items-center justify-between">
                <span style={{ color: t.labelColor }}>{t.label}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Scrollable Multi-Track Canvas (Click ANYWHERE empty to scrub!) */}
        <div className="flex-1 overflow-x-auto overflow-y-auto bg-white">
          <div
            ref={tracksContainerRef}
            onPointerDown={handleScrubPointerDown}
            style={{ width: `${timelineZoom * 100}%`, minWidth: '100%' }}
            className="relative min-h-full cursor-pointer"
          >
            {/* STICKY TIME RULER */}
            <div
              style={{ backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}
              className="sticky top-0 z-20 h-9 cursor-ew-resize relative"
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
                    <div
                      style={{ backgroundColor: '#cbd5e1' }}
                      className="absolute bottom-0 w-px h-3"
                    />
                    <span
                      style={{ color: '#64748b' }}
                      className={`absolute top-2.5 text-[10px] font-mono font-medium whitespace-nowrap ${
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
                    style={{ left: `${pct}%`, backgroundColor: '#e2e8f0' }}
                    className="absolute bottom-0 w-px h-1.5 pointer-events-none"
                  />
                )
              })}
            </div>

            {/* TRACK LANES */}
            <div className="py-2 px-1 space-y-2 relative">
              {/* TEXT TRACK */}
              <div
                style={{ backgroundColor: '#f1f5f9', border: '1px solid #e2e8f0' }}
                className="h-7 rounded-md relative overflow-hidden"
              >
                {overlays.map((ov) => {
                  const leftPct = (ov.startSec / timelineTotal) * 100
                  const widthPct = Math.max(1.5, ((ov.endSec - ov.startSec) / timelineTotal) * 100)
                  const isSel = selected?.kind === 'overlay' && selected.id === ov.id
                  return (
                    <div
                      key={ov.id}
                      onPointerDown={(e) => {
                        e.stopPropagation()
                        onSelect({ kind: 'overlay', id: ov.id })
                        onStartDrag({
                          kind: 'overlay-move',
                          id: ov.id,
                          startX: e.clientX,
                          origStart: ov.startSec,
                          origEnd: ov.endSec,
                        })
                      }}
                      style={{
                        left: `${leftPct}%`,
                        width: `${widthPct}%`,
                        backgroundColor: isSel ? '#db2777' : '#ec4899',
                        border: isSel ? '2px solid #0f172a' : '1px solid #be185d',
                      }}
                      className="absolute top-0.5 bottom-0.5 rounded cursor-grab active:cursor-grabbing flex items-center px-2.5 z-10"
                    >
                      <div
                        onPointerDown={(e) => {
                          e.stopPropagation()
                          onSelect({ kind: 'overlay', id: ov.id })
                          onStartDrag({
                            kind: 'overlay-trim-start',
                            id: ov.id,
                            startX: e.clientX,
                            origStart: ov.startSec,
                            origEnd: ov.endSec,
                          })
                        }}
                        className="absolute left-0 top-0 bottom-0 w-2 bg-white/95 hover:bg-white cursor-ew-resize rounded-l"
                      />
                      <span className="text-[10px] font-bold text-white truncate pointer-events-none">
                        {ov.text}
                      </span>
                      <div
                        onPointerDown={(e) => {
                          e.stopPropagation()
                          onSelect({ kind: 'overlay', id: ov.id })
                          onStartDrag({
                            kind: 'overlay-trim-end',
                            id: ov.id,
                            startX: e.clientX,
                            origStart: ov.startSec,
                            origEnd: ov.endSec,
                          })
                        }}
                        className="absolute right-0 top-0 bottom-0 w-2 bg-white/95 hover:bg-white cursor-ew-resize rounded-r"
                      />
                    </div>
                  )
                })}
              </div>

              {/* VIDEO TRACK (MULTI-CLIP, SPLITTABLE, DRAGGABLE, TRIMMABLE) */}
              <div
                style={{ backgroundColor: '#f1f5f9', border: '1px solid #e2e8f0' }}
                className="h-12 rounded-md relative overflow-hidden"
              >
                {videoClips.length === 0 ? (
                  <div className="h-full flex items-center px-3 text-xs text-slate-400 pointer-events-none">
                    Upload or load a video from the Media panel to start editing
                  </div>
                ) : (
                  videoClips.map((clip) => {
                    const clipDur = getVideoClipDuration(clip)
                    const leftPct = (clip.timelineStart / timelineTotal) * 100
                    const widthPct = Math.max(1.5, (clipDur / timelineTotal) * 100)
                    const isSel = selected?.kind === 'video' && selected.id === clip.id

                    return (
                      <div
                        key={clip.id}
                        onPointerDown={(e) => {
                          e.stopPropagation()
                          onSelect({ kind: 'video', id: clip.id })
                          onStartDrag({
                            kind: 'video-move',
                            id: clip.id,
                            startX: e.clientX,
                            origTimelineStart: clip.timelineStart,
                          })
                        }}
                        style={{
                          left: `${leftPct}%`,
                          width: `${widthPct}%`,
                          backgroundColor: isSel ? '#0284c7' : '#0ea5e9',
                          border: isSel ? '2px solid #0f172a' : '1px solid #0369a1',
                        }}
                        className="absolute top-0.5 bottom-0.5 rounded-md cursor-grab active:cursor-grabbing overflow-hidden shadow-xs z-10"
                      >
                        {/* Detected Speech Talking Points inside Video */}
                        {clip.speechSegments.map((seg, idx) => {
                          const visStart = Math.max(seg.start, clip.trimStart)
                          const visEnd = Math.min(seg.end, clip.trimEnd)
                          if (visEnd <= visStart) return null
                          const span = Math.max(0.1, clip.trimEnd - clip.trimStart)
                          const l = ((visStart - clip.trimStart) / span) * 100
                          const w = ((visEnd - visStart) / span) * 100
                          return (
                            <div
                              key={idx}
                              style={{
                                left: `${l}%`,
                                width: `${w}%`,
                                backgroundColor: 'rgba(167, 243, 208, 0.35)',
                                borderTop: '2px solid #a7f3d0',
                              }}
                              className="absolute top-0 bottom-0 pointer-events-none"
                            />
                          )
                        })}

                        {/* Video Audio Waveform */}
                        {clip.peaks.length > 0 && (
                          <svg
                            viewBox={`0 0 ${clip.peaks.length * 4} 100`}
                            preserveAspectRatio="none"
                            className="absolute inset-x-0 bottom-0 h-5 w-full opacity-75 pointer-events-none"
                          >
                            {clip.peaks.map((p, i) => {
                              const barH = Math.max(10, Math.round(p * 90))
                              return (
                                <rect
                                  key={i}
                                  x={i * 4 + 0.6}
                                  y={100 - barH}
                                  width={2.6}
                                  height={barH}
                                  fill="#ffffff"
                                />
                              )
                            })}
                          </svg>
                        )}

                        <div className="relative z-10 px-3 pt-1 pointer-events-none flex items-center gap-1.5">
                          <span className="text-[11px] font-bold text-white drop-shadow-2xs truncate">
                            🎞 {clip.name} ({formatTime(clipDur)})
                          </span>
                        </div>

                        {/* Left Trim Handle */}
                        <div
                          onPointerDown={(e) => {
                            e.stopPropagation()
                            onSelect({ kind: 'video', id: clip.id })
                            onStartDrag({
                              kind: 'video-trim-start',
                              id: clip.id,
                              startX: e.clientX,
                              origTimelineStart: clip.timelineStart,
                              origTrimStart: clip.trimStart,
                              origTrimEnd: clip.trimEnd,
                            })
                          }}
                          style={{ backgroundColor: '#ffffff', borderRight: '1px solid #0369a1' }}
                          className="absolute left-0 top-0 bottom-0 w-2.5 cursor-ew-resize rounded-l flex items-center justify-center z-20"
                        >
                          <div className="w-0.5 h-4 bg-sky-800 rounded-full" />
                        </div>

                        {/* Right Trim Handle */}
                        <div
                          onPointerDown={(e) => {
                            e.stopPropagation()
                            onSelect({ kind: 'video', id: clip.id })
                            onStartDrag({
                              kind: 'video-trim-end',
                              id: clip.id,
                              startX: e.clientX,
                              origTrimEnd: clip.trimEnd,
                            })
                          }}
                          style={{ backgroundColor: '#ffffff', borderLeft: '1px solid #0369a1' }}
                          className="absolute right-0 top-0 bottom-0 w-2.5 cursor-ew-resize rounded-r flex items-center justify-center z-20"
                        >
                          <div className="w-0.5 h-4 bg-sky-800 rounded-full" />
                        </div>
                      </div>
                    )
                  })
                )}
              </div>

              {/* VIVID GREEN AUDIO TRACKS WITH TALKING-POINT BLOCKS & WHITE WAVEFORMS */}
              {AUDIO_TRACKS.map((tr) => {
                const clips = audioClips.filter((c) => c.track === tr.key)
                return (
                  <div
                    key={tr.key}
                    style={{ backgroundColor: '#f1f5f9', border: '1px solid #e2e8f0' }}
                    className="h-12 rounded-md relative overflow-hidden"
                  >
                    {clips.map((clip) => {
                      const clipLen = Math.max(0.1, clip.trimEnd - clip.trimStart)
                      const leftPct = (clip.timelineStart / timelineTotal) * 100
                      const widthPct = Math.max(1.5, (clipLen / timelineTotal) * 100)
                      const isSel = selected?.kind === 'audio' && selected.id === clip.id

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
                            onSelect({ kind: 'audio', id: clip.id })
                            onStartDrag({
                              kind: 'audio-move',
                              id: clip.id,
                              startX: e.clientX,
                              origTimelineStart: clip.timelineStart,
                            })
                          }}
                          style={{
                            left: `${leftPct}%`,
                            width: `${widthPct}%`,
                            backgroundColor: tr.clipBg,
                            border: isSel ? '2px solid #0f172a' : `1px solid ${tr.clipBorder}`,
                            opacity: clip.muted ? 0.45 : 1,
                          }}
                          className="absolute top-0.5 bottom-0.5 rounded-md cursor-grab active:cursor-grabbing overflow-hidden shadow-xs z-10"
                        >
                          {/* Highlighted Talking Point Regions */}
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
                                  backgroundColor: tr.speechHighlight,
                                  borderTop: '2px solid #fef08a',
                                }}
                                className="absolute top-0 bottom-0 pointer-events-none"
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
                              const barH = Math.max(10, Math.round(p * 88))
                              const y = (100 - barH) / 2
                              return (
                                <rect
                                  key={i}
                                  x={i * 4 + 0.6}
                                  y={y}
                                  width={2.6}
                                  height={barH}
                                  rx={1.2}
                                  fill={tr.waveColor}
                                />
                              )
                            })}
                          </svg>

                          {/* Compact Clip Name + Talking Points Badge */}
                          <div className="relative z-10 px-3 pt-0.5 pointer-events-none flex items-center gap-1">
                            <span
                              style={{ backgroundColor: 'rgba(6, 78, 59, 0.78)' }}
                              className="inline-block max-w-full truncate px-1.5 py-0.5 rounded text-[9px] font-bold text-white"
                            >
                              {clip.name}
                            </span>
                            {clip.speechSegments.length > 0 && (
                              <span
                                style={{ backgroundColor: '#fef08a', color: '#14532d' }}
                                className="px-1 py-0.5 rounded text-[8px] font-black shrink-0"
                              >
                                🗣 {clip.speechSegments.length}
                              </span>
                            )}
                          </div>

                          {/* Left Trim Handle */}
                          <div
                            onPointerDown={(e) => {
                              e.stopPropagation()
                              onSelect({ kind: 'audio', id: clip.id })
                              onStartDrag({
                                kind: 'audio-trim-start',
                                id: clip.id,
                                startX: e.clientX,
                                origTimelineStart: clip.timelineStart,
                                origTrimStart: clip.trimStart,
                                origTrimEnd: clip.trimEnd,
                              })
                            }}
                            style={{ backgroundColor: '#ffffff' }}
                            className="absolute left-0 top-0 bottom-0 w-2.5 cursor-ew-resize z-20 flex items-center justify-center"
                          >
                            <div className="w-0.5 h-4 bg-emerald-900 rounded-full" />
                          </div>

                          {/* Right Trim Handle */}
                          <div
                            onPointerDown={(e) => {
                              e.stopPropagation()
                              onSelect({ kind: 'audio', id: clip.id })
                              onStartDrag({
                                kind: 'audio-trim-end',
                                id: clip.id,
                                startX: e.clientX,
                                origTrimEnd: clip.trimEnd,
                              })
                            }}
                            style={{ backgroundColor: '#ffffff' }}
                            className="absolute right-0 top-0 bottom-0 w-2.5 cursor-ew-resize z-20 flex items-center justify-center"
                          >
                            <div className="w-0.5 h-4 bg-emerald-900 rounded-full" />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )
              })}

              {/* DIMMED AREA BEYOND FINAL VIDEO END */}
              {renderEndPct < 100 && (
                <div
                  style={{
                    left: `${renderEndPct}%`,
                    right: '0%',
                    backgroundColor: 'rgba(15, 23, 42, 0.10)',
                  }}
                  className="absolute top-0 bottom-0 pointer-events-none z-20"
                />
              )}
            </div>

            {/* DRAGGABLE END-OF-VIDEO HANDLE AT THE END OF YOUR MEDIA */}
            {hasContent && (
              <div
                style={{ left: `${renderEndPct}%`, backgroundColor: '#e11d48' }}
                className="absolute top-0 bottom-0 w-[2.5px] pointer-events-none z-30"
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
                  title={`Drag left or right to set final video end (${formatTime(renderEnd)})`}
                  style={{
                    backgroundColor: '#e11d48',
                    color: '#ffffff',
                    border: '2px solid #ffffff',
                  }}
                  className="pointer-events-auto cursor-ew-resize -translate-x-1/2 mt-1 px-2 py-0.5 rounded-full text-[9px] font-black tracking-wider shadow-md whitespace-nowrap flex items-center gap-0.5 hover:scale-105 transition-transform"
                >
                  <span>END</span>
                  <span>⇥</span>
                </div>
              </div>
            )}

            {/* LONG T-SHAPED PLAYHEAD RUNNING TOP-TO-BOTTOM OF TIMELINE */}
            <div
              style={{ left: `${playheadPct}%` }}
              className="absolute top-0 bottom-0 z-40 pointer-events-none"
            >
              {/* Wide 16px invisible grab strip for easy dragging anywhere along the line */}
              <div
                onPointerDown={handleScrubPointerDown}
                className="pointer-events-auto cursor-ew-resize absolute top-0 bottom-0 -left-2 w-4"
              />
              {/* T-Bar Horizontal Cap at very top of timeline */}
              <div
                onPointerDown={handleScrubPointerDown}
                title="Drag Playhead to Scrub"
                style={{
                  backgroundColor: '#0f172a',
                  border: '1.5px solid #ffffff',
                }}
                className="pointer-events-auto cursor-ew-resize absolute top-0 -left-[9px] w-[18px] h-[7px] rounded-xs shadow-sm"
              />
              {/* Long Vertical Stem running all the way from top to bottom */}
              <div
                style={{ backgroundColor: '#0f172a' }}
                className="w-[2px] -ml-[1px] h-full"
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}