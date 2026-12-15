'use client'

import React from 'react'
import { formatTime } from './engine'
import type { AudioClip, AudioTrackType, DragAction, TextOverlay } from './types'

interface TimelineProps {
  height: number
  videoName: string
  duration: number
  timelineTotal: number
  currentTime: number
  trimStart: number
  trimEnd: number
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
  onSelectClip: (id: string | null) => void
  onSelectOverlay: (id: string | null) => void
  onSplitClip: (id: string) => void
  onDeleteSelected: () => void
  onStartDrag: (action: DragAction) => void
  tracksContainerRef: React.RefObject<HTMLDivElement | null>
}

const TRACK_STYLES: {
  key: AudioTrackType
  label: string
  bg: string
  border: string
  bar: string
}[] = [
  { key: 'vo', label: 'VO', bg: 'bg-emerald-500/35', border: 'border-emerald-400', bar: 'bg-emerald-300/80' },
  { key: 'bgm', label: 'BGM', bg: 'bg-teal-500/35', border: 'border-teal-400', bar: 'bg-teal-300/80' },
  { key: 'sfx', label: 'SFX', bg: 'bg-amber-500/35', border: 'border-amber-400', bar: 'bg-amber-300/80' },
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
    onSelectClip,
    onSelectOverlay,
    onSplitClip,
    onDeleteSelected,
    onStartDrag,
    tracksContainerRef,
  } = props

  return (
    <section
      style={{ height }}
      className="bg-zinc-950 border-t border-white/10 flex flex-col shrink-0 select-none"
    >
      {/* Compact CapCut-style Timeline Toolbar */}
      <div className="h-9 px-3 border-b border-white/10 flex items-center justify-between gap-2 bg-zinc-900/70 shrink-0">
        {/* Left Tools */}
        <div className="flex items-center gap-1.5">
          <button
            disabled={!selectedClipId || isExporting}
            onClick={() => selectedClipId && onSplitClip(selectedClipId)}
            title="Split Audio at Playhead (S)"
            className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-35 text-[11px] font-bold text-zinc-200"
          >
            ✂ Split
          </button>
          <button
            disabled={(!selectedClipId && !selectedOverlayId) || isExporting}
            onClick={onDeleteSelected}
            title="Delete Selected (Del)"
            className="px-2 py-1 rounded bg-zinc-800 hover:bg-red-600/80 disabled:opacity-35 text-[11px] font-bold text-zinc-200"
          >
            🗑 Delete
          </button>
          <div className="w-px h-4 bg-white/10 mx-1" />
          <button
            disabled={!hasVideo || isExporting}
            onClick={onSetTrimIn}
            className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-35 text-[10px] font-bold text-amber-300"
          >
            [ In
          </button>
          <button
            disabled={!hasVideo || isExporting}
            onClick={onSetTrimOut}
            className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-35 text-[10px] font-bold text-amber-300"
          >
            Out ]
          </button>
        </div>

        {/* Center Play + Timecode */}
        <div className="flex items-center gap-3">
          <button
            disabled={!hasVideo || isExporting}
            onClick={onTogglePlay}
            className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-black transition ${
              isPlaying ? 'bg-red-500 text-white' : 'bg-white text-black hover:bg-zinc-200'
            } disabled:opacity-35`}
          >
            {isPlaying ? '❚❚' : '▶'}
          </button>
          <div className="font-mono text-xs text-zinc-200">
            <span className="text-white font-bold">{formatTime(currentTime)}</span>
            <span className="text-zinc-500 mx-1.5">|</span>
            <span className="text-zinc-400">{formatTime(duration)}</span>
          </div>
        </div>

        {/* Right Zoom Controls */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => onZoomChange(Math.max(1, Number((timelineZoom - 0.5).toFixed(2))))}
            className="w-6 h-6 rounded bg-zinc-800 hover:bg-zinc-700 text-xs font-bold"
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
            className="w-20 accent-white"
          />
          <button
            onClick={() => onZoomChange(Math.min(5, Number((timelineZoom + 0.5).toFixed(2))))}
            className="w-6 h-6 rounded bg-zinc-800 hover:bg-zinc-700 text-xs font-bold"
          >
            +
          </button>
        </div>
      </div>

      {/* Track Gutter + Scrollable Lanes */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Track Header Gutter */}
        <div className="w-16 bg-zinc-900/50 border-r border-white/10 shrink-0 flex flex-col pt-6 gap-1.5 px-1.5 text-[9px] font-black text-zinc-400">
          <div className="h-6 flex items-center justify-between px-1">
            <span>TXT</span>
          </div>
          <div className="h-9 flex items-center justify-between px-1">
            <span className="text-sky-400">VID</span>
            <button
              onClick={onToggleVideoMute}
              title={videoMuted ? 'Unmute Video' : 'Mute Video'}
              className={`text-[11px] ${videoMuted ? 'text-red-400' : 'text-zinc-300'}`}
            >
              {videoMuted ? '🔇' : '🔊'}
            </button>
          </div>
          {TRACK_STYLES.map((t) => (
            <div key={t.key} className="h-8 flex items-center justify-between px-1">
              <span>{t.label}</span>
            </div>
          ))}
        </div>

        {/* Scrollable Multi-Track Canvas */}
        <div className="flex-1 overflow-x-auto overflow-y-auto px-2 pb-2">
          <div
            ref={tracksContainerRef}
            style={{ width: `${timelineZoom * 100}%`, minWidth: '100%' }}
            className="relative space-y-1.5 pt-1"
          >
            {/* Time Ruler */}
            <div
              onPointerDown={(e) => {
                if (isExporting) return
                onStartDrag({ kind: 'scrub' })
                const rect = e.currentTarget.getBoundingClientRect()
                const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
                onSeek(ratio * timelineTotal)
              }}
              className="h-5 border-b border-white/10 cursor-ew-resize relative text-[9px] font-mono text-zinc-500"
            >
              {Array.from({ length: 11 }).map((_, i) => (
                <span
                  key={i}
                  style={{ left: `${i * 10}%` }}
                  className="absolute top-0.5 -translate-x-1/2 pointer-events-none"
                >
                  {formatTime((timelineTotal * i) / 10)}
                </span>
              ))}
            </div>

            {/* TEXT TRACK */}
            <div className="h-6 rounded bg-zinc-900/70 border border-white/5 relative overflow-hidden">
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
                    className={`absolute top-0.5 bottom-0.5 rounded cursor-grab active:cursor-grabbing flex items-center px-2 border ${
                      isSel
                        ? 'bg-pink-500/45 border-white z-10'
                        : 'bg-pink-500/25 border-pink-400/50'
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
                      className="absolute left-0 top-0 bottom-0 w-1.5 bg-white/80 cursor-ew-resize"
                    />
                    <span className="text-[9px] font-bold truncate pointer-events-none">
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
                      className="absolute right-0 top-0 bottom-0 w-1.5 bg-white/80 cursor-ew-resize"
                    />
                  </div>
                )
              })}
            </div>

            {/* VIDEO TRACK */}
            <div className="h-9 rounded bg-zinc-900/70 border border-white/5 relative overflow-hidden">
              {duration > 0 ? (
                <div
                  style={{
                    left: `${(trimStart / timelineTotal) * 100}%`,
                    width: `${Math.max(1.5, ((trimEnd - trimStart) / timelineTotal) * 100)}%`,
                  }}
                  className="absolute top-0.5 bottom-0.5 rounded bg-sky-500/30 border border-sky-400/80 flex items-center px-3"
                >
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation()
                      onStartDrag({
                        kind: 'video-trim-start',
                        startX: e.clientX,
                        origStart: trimStart,
                      })
                    }}
                    className="absolute left-0 top-0 bottom-0 w-2 bg-sky-300 hover:bg-white cursor-ew-resize rounded-l"
                  />
                  <span className="text-[10px] font-bold text-sky-100 truncate pointer-events-none">
                    {videoName} ({formatTime(trimEnd - trimStart)})
                  </span>
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation()
                      onStartDrag({
                        kind: 'video-trim-end',
                        startX: e.clientX,
                        origEnd: trimEnd,
                      })
                    }}
                    className="absolute right-0 top-0 bottom-0 w-2 bg-sky-300 hover:bg-white cursor-ew-resize rounded-r"
                  />
                </div>
              ) : (
                <div className="h-full flex items-center px-3 text-[10px] text-zinc-600">
                  Import a video from the Media panel to start editing
                </div>
              )}
            </div>

            {/* AUDIO TRACKS */}
            {TRACK_STYLES.map((tr) => {
              const clips = audioClips.filter((c) => c.track === tr.key)
              return (
                <div
                  key={tr.key}
                  className="h-8 rounded bg-zinc-900/70 border border-white/5 relative overflow-hidden"
                >
                  {clips.map((clip) => {
                    const clipLen = clip.trimEnd - clip.trimStart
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
                        className={`absolute top-0.5 bottom-0.5 rounded cursor-grab active:cursor-grabbing overflow-hidden border ${
                          tr.bg
                        } ${isSel ? 'border-white ring-1 ring-white/60 z-10' : tr.border} ${
                          clip.muted ? 'opacity-40' : ''
                        }`}
                      >
                        <div className="absolute inset-0 flex items-center gap-[1px] px-1 opacity-60 pointer-events-none">
                          {visiblePeaks.map((p, i) => (
                            <div
                              key={i}
                              style={{ height: `${Math.round(p * 82)}%` }}
                              className={`flex-1 rounded-full ${tr.bar}`}
                            />
                          ))}
                        </div>
                        <span className="relative z-10 px-2 text-[9px] font-black text-white drop-shadow truncate block leading-7 pointer-events-none">
                          {clip.name}
                        </span>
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
                          className="absolute left-0 top-0 bottom-0 w-2 bg-white/80 hover:bg-white cursor-ew-resize z-20"
                        />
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
                          className="absolute right-0 top-0 bottom-0 w-2 bg-white/80 hover:bg-white cursor-ew-resize z-20"
                        />
                      </div>
                    )
                  })}
                </div>
              )
            })}

            {/* PLAYHEAD */}
            <div
              style={{ left: `${Math.min(100, (currentTime / timelineTotal) * 100)}%` }}
              className="absolute top-0 bottom-0 w-0.5 bg-white pointer-events-none z-30 shadow-[0_0_8px_rgba(255,255,255,0.85)]"
            >
              <div className="w-2.5 h-2.5 -ml-[4px] bg-white rounded-sm" />
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}