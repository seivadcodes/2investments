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
  canUndo: boolean
  canRedo: boolean
  onUndo: () => void
  onRedo: () => void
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
    speechHighlight: 'rgba(167, 243, 208, 0.38)',
    waveColor: '#ffffff',
  },
  {
    key: 'bgm',
    label: 'BGM',
    labelColor: '#15803d',
    clipBg: '#16a34a',
    clipBorder: '#166534',
    speechHighlight: 'rgba(187, 247, 208, 0.35)',
    waveColor: '#f0fdf4',
  },
  {
    key: 'sfx',
    label: 'SFX',
    labelColor: '#0f766e',
    clipBg: '#0d9488',
    clipBorder: '#115e59',
    speechHighlight: 'rgba(153, 246, 228, 0.38)',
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
    canUndo,
    canRedo,
    onUndo,
    onRedo,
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

  const handleScrubPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation()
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
      style={{
        height,
        backgroundColor: '#ffffff',
        color: '#0f172a',
        display: 'flex',
        flexDirection: 'column',
        flexShrink: 0,
        userSelect: 'none',
      }}
    >
      {/* CONTEXTUAL EDITOR TOOLBAR */}
      <div
        style={{
          height: 40,
          padding: '0 12px',
          backgroundColor: '#ffffff',
          borderBottom: '1px solid #e2e8f0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          flexShrink: 0,
          overflowX: 'auto',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          {/* Undo / Redo Buttons */}
          <button
            disabled={!canUndo || isExporting}
            onClick={onUndo}
            title="Undo (Ctrl+Z)"
            style={{
              padding: '4px 8px',
              borderRadius: 6,
              backgroundColor: '#f8fafc',
              color: canUndo ? '#0f172a' : '#cbd5e1',
              border: '1px solid #e2e8f0',
              fontSize: 11,
              fontWeight: 800,
              cursor: canUndo && !isExporting ? 'pointer' : 'not-allowed',
            }}
          >
            ↶ Undo
          </button>
          <button
            disabled={!canRedo || isExporting}
            onClick={onRedo}
            title="Redo (Ctrl+Y / Ctrl+Shift+Z)"
            style={{
              padding: '4px 8px',
              borderRadius: 6,
              backgroundColor: '#f8fafc',
              color: canRedo ? '#0f172a' : '#cbd5e1',
              border: '1px solid #e2e8f0',
              fontSize: 11,
              fontWeight: 800,
              cursor: canRedo && !isExporting ? 'pointer' : 'not-allowed',
            }}
          >
            ↷ Redo
          </button>

          <div style={{ width: 1, height: 16, backgroundColor: '#e2e8f0', margin: '0 2px' }} />

          <button
            disabled={!canSplit || isExporting}
            onClick={onSplitAtPlayhead}
            title="Split Selected Video or Audio at Playhead (S)"
            style={{
              padding: '4px 10px',
              borderRadius: 6,
              backgroundColor: canSplit ? '#0f172a' : '#f1f5f9',
              color: canSplit ? '#ffffff' : '#94a3b8',
              fontSize: 11,
              fontWeight: 700,
              border: 'none',
              cursor: canSplit ? 'pointer' : 'not-allowed',
            }}
          >
            ✂ Split (S)
          </button>

          {selected?.kind === 'audio' && (
            <button
              disabled={isExporting}
              onClick={() => onAutoCutSilence(selected.id)}
              title="Cut out silent dead air and tighten talking points"
              style={{
                padding: '4px 10px',
                borderRadius: 6,
                backgroundColor: '#ecfdf5',
                color: '#047857',
                border: '1px solid #6ee7b7',
                fontSize: 11,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              ⚡ Cut Silence
            </button>
          )}

          <button
            disabled={!selected || isExporting}
            onClick={onDuplicateSelected}
            title="Duplicate Selected Clip"
            style={{
              padding: '4px 8px',
              borderRadius: 6,
              backgroundColor: '#f8fafc',
              color: selected ? '#1e293b' : '#cbd5e1',
              border: '1px solid #e2e8f0',
              fontSize: 11,
              fontWeight: 700,
              cursor: selected ? 'pointer' : 'not-allowed',
            }}
          >
            📋 Duplicate
          </button>

          <button
            disabled={!selected || isExporting}
            onClick={onDeleteSelected}
            title="Delete Selected Clip (Del)"
            style={{
              padding: '4px 8px',
              borderRadius: 6,
              backgroundColor: selected ? '#fef2f2' : '#f8fafc',
              color: selected ? '#dc2626' : '#cbd5e1',
              border: `1px solid ${selected ? '#fecaca' : '#e2e8f0'}`,
              fontSize: 11,
              fontWeight: 700,
              cursor: selected ? 'pointer' : 'not-allowed',
            }}
          >
            🗑 Delete
          </button>

          <div style={{ width: 1, height: 16, backgroundColor: '#e2e8f0', margin: '0 2px' }} />

          <button
            disabled={isExporting}
            onClick={() => onJumpSpeech('prev')}
            title="Jump to Previous Talking Point"
            style={{
              padding: '4px 8px',
              borderRadius: 6,
              backgroundColor: '#f0fdf4',
              color: '#15803d',
              border: '1px solid #bbf7d0',
              fontSize: 10,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            ◀ Talk
          </button>
          <button
            disabled={isExporting}
            onClick={() => onJumpSpeech('next')}
            title="Jump to Next Talking Point"
            style={{
              padding: '4px 8px',
              borderRadius: 6,
              backgroundColor: '#f0fdf4',
              color: '#15803d',
              border: '1px solid #bbf7d0',
              fontSize: 10,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Talk ▶
          </button>

          <button
            disabled={!hasContent || isExporting}
            onClick={onSetRenderEndAtPlayhead}
            title="Set Final Video End at Playhead (E)"
            style={{
              padding: '4px 8px',
              borderRadius: 6,
              backgroundColor: '#fff1f2',
              color: '#be123c',
              border: '1px solid #fecdd3',
              fontSize: 10,
              fontWeight: 800,
              cursor: hasContent ? 'pointer' : 'not-allowed',
            }}
          >
            ⇥ End Here (E)
          </button>
        </div>

        {/* Center: Play/Pause + Timecode */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexShrink: 0 }}>
          <button
            disabled={!hasContent || isExporting}
            onClick={onTogglePlay}
            style={{
              width: 28,
              height: 28,
              borderRadius: 9999,
              backgroundColor: isPlaying ? '#e11d48' : '#0f172a',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 11,
              fontWeight: 900,
              border: 'none',
              cursor: hasContent ? 'pointer' : 'not-allowed',
              opacity: hasContent ? 1 : 0.35,
            }}
          >
            {isPlaying ? '❚❚' : '▶'}
          </button>
          <div style={{ fontFamily: 'monospace', fontSize: 12 }}>
            <span style={{ fontWeight: 800, color: '#020617' }}>{formatTime(currentTime)}</span>
            <span style={{ color: '#cbd5e1', margin: '0 6px' }}>|</span>
            <span style={{ fontWeight: 700, color: '#e11d48' }}>{formatTime(renderEnd)}</span>
          </div>
        </div>

        {/* Right: Zoom Controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          <button
            onClick={() => onZoomChange(Math.max(1, Number((timelineZoom - 0.5).toFixed(2))))}
            style={{
              width: 24,
              height: 24,
              borderRadius: 9999,
              border: '1px solid #cbd5e1',
              backgroundColor: '#ffffff',
              color: '#334155',
              fontWeight: 700,
              cursor: 'pointer',
            }}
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
            style={{ width: 96, accentColor: '#0f172a', cursor: 'pointer' }}
          />
          <button
            onClick={() => onZoomChange(Math.min(5, Number((timelineZoom + 0.5).toFixed(2))))}
            style={{
              width: 24,
              height: 24,
              borderRadius: 9999,
              border: '1px solid #cbd5e1',
              backgroundColor: '#ffffff',
              color: '#334155',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            +
          </button>
        </div>
      </div>

      {/* TRACK GUTTER + SCROLLABLE TIMELINE */}
      <div style={{ flex: 1, minHeight: 0, display: 'flex', overflow: 'hidden' }}>
        {/* Left Fixed Track Labels */}
        <div
          style={{
            width: 74,
            backgroundColor: '#ffffff',
            borderRight: '1px solid #e2e8f0',
            flexShrink: 0,
            display: 'flex',
            flexDirection: 'column',
            fontSize: 10,
            fontWeight: 900,
          }}
        >
          <div
            style={{
              height: 36,
              backgroundColor: '#f8fafc',
              borderBottom: '1px solid #e2e8f0',
              color: '#64748b',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 9,
              letterSpacing: '0.06em',
            }}
          >
            TIME
          </div>
          <div
            style={{
              flex: 1,
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              padding: '8px 8px',
            }}
          >
            <div style={{ height: 28, display: 'flex', alignItems: 'center' }}>
              <span style={{ color: '#db2777' }}>TEXT</span>
            </div>
            <div
              style={{
                height: 48,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <span style={{ color: '#0284c7' }}>VIDEO</span>
              <button
                onClick={onToggleVideoMute}
                title={videoMuted ? 'Unmute Video' : 'Mute Video'}
                style={{
                  fontSize: 12,
                  padding: '2px 4px',
                  borderRadius: 4,
                  border: 'none',
                  backgroundColor: 'transparent',
                  cursor: 'pointer',
                }}
              >
                {videoMuted ? '🔇' : '🔊'}
              </button>
            </div>
            {AUDIO_TRACKS.map((t) => (
              <div key={t.key} style={{ height: 48, display: 'flex', alignItems: 'center' }}>
                <span style={{ color: t.labelColor }}>{t.label}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Scrollable Timeline Viewport */}
        <div
          style={{
            flex: 1,
            overflowX: 'auto',
            overflowY: 'auto',
            backgroundColor: '#ffffff',
            position: 'relative',
          }}
        >
          <div
            onPointerDown={handleScrubPointerDown}
            style={{
              width: `${timelineZoom * 100}%`,
              minWidth: '100%',
              minHeight: '100%',
              paddingLeft: 14,
              paddingRight: 22,
              boxSizing: 'border-box',
              cursor: 'pointer',
              position: 'relative',
            }}
          >
            <div
              ref={tracksContainerRef}
              style={{
                position: 'relative',
                width: '100%',
                minHeight: '100%',
              }}
            >
              {/* STICKY TIME RULER */}
              <div
                style={{
                  position: 'sticky',
                  top: 0,
                  zIndex: 20,
                  height: 36,
                  backgroundColor: '#f8fafc',
                  borderBottom: '1px solid #e2e8f0',
                  cursor: 'ew-resize',
                }}
              >
                {Array.from({ length: majorTicks + 1 }).map((_, i) => {
                  const pct = (i / majorTicks) * 100
                  const sec = (timelineTotal * i) / majorTicks
                  return (
                    <div
                      key={i}
                      style={{
                        position: 'absolute',
                        left: `${pct}%`,
                        top: 0,
                        bottom: 0,
                        pointerEvents: 'none',
                      }}
                    >
                      <div
                        style={{
                          position: 'absolute',
                          bottom: 0,
                          width: 1,
                          height: 12,
                          backgroundColor: '#cbd5e1',
                        }}
                      />
                      <span
                        style={{
                          position: 'absolute',
                          top: 10,
                          fontSize: 10,
                          fontFamily: 'monospace',
                          fontWeight: 600,
                          color: '#64748b',
                          whiteSpace: 'nowrap',
                          transform:
                            i === 0
                              ? 'translateX(4px)'
                              : i === majorTicks
                                ? 'translateX(-100%)'
                                : 'translateX(-50%)',
                        }}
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
                      style={{
                        position: 'absolute',
                        left: `${pct}%`,
                        bottom: 0,
                        width: 1,
                        height: 6,
                        backgroundColor: '#e2e8f0',
                        pointerEvents: 'none',
                      }}
                    />
                  )
                })}
              </div>

              {/* TRACK LANES */}
              <div
                style={{
                  padding: '8px 0',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  position: 'relative',
                }}
              >
                {/* TEXT TRACK */}
                <div
                  style={{
                    height: 28,
                    borderRadius: 6,
                    backgroundColor: '#f1f5f9',
                    border: '1px solid #e2e8f0',
                    position: 'relative',
                    overflow: 'hidden',
                  }}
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
                          position: 'absolute',
                          left: `${leftPct}%`,
                          width: `${widthPct}%`,
                          top: 2,
                          bottom: 2,
                          borderRadius: 4,
                          backgroundColor: isSel ? '#db2777' : '#ec4899',
                          border: isSel ? '2px solid #0f172a' : '1px solid #be185d',
                          display: 'flex',
                          alignItems: 'center',
                          padding: '0 10px',
                          cursor: 'grab',
                          zIndex: 10,
                          boxSizing: 'border-box',
                        }}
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
                          style={{
                            position: 'absolute',
                            left: 0,
                            top: 0,
                            bottom: 0,
                            width: 8,
                            backgroundColor: 'rgba(255,255,255,0.9)',
                            cursor: 'ew-resize',
                          }}
                        />
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 700,
                            color: '#ffffff',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            pointerEvents: 'none',
                          }}
                        >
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
                          style={{
                            position: 'absolute',
                            right: 0,
                            top: 0,
                            bottom: 0,
                            width: 8,
                            backgroundColor: 'rgba(255,255,255,0.9)',
                            cursor: 'ew-resize',
                          }}
                        />
                      </div>
                    )
                  })}
                </div>

                {/* VIDEO TRACK */}
                <div
                  style={{
                    height: 48,
                    borderRadius: 6,
                    backgroundColor: '#f1f5f9',
                    border: '1px solid #e2e8f0',
                    position: 'relative',
                    overflow: 'hidden',
                  }}
                >
                  {videoClips.length === 0 ? (
                    <div
                      style={{
                        height: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        padding: '0 12px',
                        fontSize: 12,
                        color: '#94a3b8',
                        pointerEvents: 'none',
                      }}
                    >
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
                            position: 'absolute',
                            left: `${leftPct}%`,
                            width: `${widthPct}%`,
                            top: 2,
                            bottom: 2,
                            borderRadius: 6,
                            backgroundColor: isSel ? '#0284c7' : '#0ea5e9',
                            border: isSel ? '2px solid #0f172a' : '1px solid #0369a1',
                            cursor: 'grab',
                            overflow: 'hidden',
                            zIndex: 10,
                            boxSizing: 'border-box',
                          }}
                        >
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
                                  position: 'absolute',
                                  left: `${l}%`,
                                  width: `${w}%`,
                                  top: 0,
                                  bottom: 0,
                                  backgroundColor: 'rgba(167, 243, 208, 0.35)',
                                  borderTop: '2px solid #a7f3d0',
                                  pointerEvents: 'none',
                                }}
                              />
                            )
                          })}

                          {clip.peaks.length > 0 && (
                            <svg
                              viewBox={`0 0 ${clip.peaks.length * 4} 100`}
                              preserveAspectRatio="none"
                              style={{
                                position: 'absolute',
                                left: 0,
                                right: 0,
                                bottom: 0,
                                height: 20,
                                width: '100%',
                                opacity: 0.75,
                                pointerEvents: 'none',
                              }}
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

                          <div
                            style={{
                              position: 'relative',
                              zIndex: 10,
                              padding: '4px 12px 0 12px',
                              pointerEvents: 'none',
                            }}
                          >
                            <span
                              style={{
                                fontSize: 11,
                                fontWeight: 700,
                                color: '#ffffff',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                                display: 'block',
                              }}
                            >
                              🎞 {clip.name} ({formatTime(clipDur)})
                            </span>
                          </div>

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
                            style={{
                              position: 'absolute',
                              left: 0,
                              top: 0,
                              bottom: 0,
                              width: 10,
                              backgroundColor: '#ffffff',
                              borderRight: '1px solid #0369a1',
                              cursor: 'ew-resize',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              zIndex: 20,
                            }}
                          >
                            <div style={{ width: 2, height: 16, backgroundColor: '#075985', borderRadius: 2 }} />
                          </div>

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
                            style={{
                              position: 'absolute',
                              right: 0,
                              top: 0,
                              bottom: 0,
                              width: 10,
                              backgroundColor: '#ffffff',
                              borderLeft: '1px solid #0369a1',
                              cursor: 'ew-resize',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              zIndex: 20,
                            }}
                          >
                            <div style={{ width: 2, height: 16, backgroundColor: '#075985', borderRadius: 2 }} />
                          </div>
                        </div>
                      )
                    })
                  )}
                </div>

                {/* VIVID GREEN AUDIO TRACKS */}
                {AUDIO_TRACKS.map((tr) => {
                  const clips = audioClips.filter((c) => c.track === tr.key)
                  return (
                    <div
                      key={tr.key}
                      style={{
                        height: 48,
                        borderRadius: 6,
                        backgroundColor: '#f1f5f9',
                        border: '1px solid #e2e8f0',
                        position: 'relative',
                        overflow: 'hidden',
                      }}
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
                              position: 'absolute',
                              left: `${leftPct}%`,
                              width: `${widthPct}%`,
                              top: 2,
                              bottom: 2,
                              borderRadius: 6,
                              backgroundColor: tr.clipBg,
                              border: isSel ? '2px solid #0f172a' : `1px solid ${tr.clipBorder}`,
                              opacity: clip.muted ? 0.45 : 1,
                              cursor: 'grab',
                              overflow: 'hidden',
                              zIndex: 10,
                              boxSizing: 'border-box',
                            }}
                          >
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
                                    position: 'absolute',
                                    left: `${segLeft}%`,
                                    width: `${segWidth}%`,
                                    top: 0,
                                    bottom: 0,
                                    backgroundColor: tr.speechHighlight,
                                    borderTop: '2px solid #fef08a',
                                    pointerEvents: 'none',
                                  }}
                                />
                              )
                            })}

                            <svg
                              viewBox={`0 0 ${Math.max(1, visiblePeaks.length) * 4} 100`}
                              preserveAspectRatio="none"
                              style={{
                                position: 'absolute',
                                inset: 0,
                                width: '100%',
                                height: '100%',
                                pointerEvents: 'none',
                              }}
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

                            <div
                              style={{
                                position: 'relative',
                                zIndex: 10,
                                padding: '2px 12px 0 12px',
                                display: 'flex',
                                alignItems: 'center',
                                gap: 4,
                                pointerEvents: 'none',
                              }}
                            >
                              <span
                                style={{
                                  backgroundColor: 'rgba(6, 78, 59, 0.82)',
                                  color: '#ffffff',
                                  fontSize: 9,
                                  fontWeight: 700,
                                  padding: '1px 6px',
                                  borderRadius: 4,
                                  maxWidth: '100%',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {clip.name}
                              </span>
                              {clip.speechSegments.length > 0 && (
                                <span
                                  style={{
                                    backgroundColor: '#fef08a',
                                    color: '#14532d',
                                    fontSize: 8,
                                    fontWeight: 900,
                                    padding: '1px 4px',
                                    borderRadius: 4,
                                    flexShrink: 0,
                                  }}
                                >
                                  🗣 {clip.speechSegments.length}
                                </span>
                              )}
                            </div>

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
                              style={{
                                position: 'absolute',
                                left: 0,
                                top: 0,
                                bottom: 0,
                                width: 10,
                                backgroundColor: '#ffffff',
                                cursor: 'ew-resize',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                zIndex: 20,
                              }}
                            >
                              <div style={{ width: 2, height: 16, backgroundColor: '#064e3b', borderRadius: 2 }} />
                            </div>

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
                              style={{
                                position: 'absolute',
                                right: 0,
                                top: 0,
                                bottom: 0,
                                width: 10,
                                backgroundColor: '#ffffff',
                                cursor: 'ew-resize',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                zIndex: 20,
                              }}
                            >
                              <div style={{ width: 2, height: 16, backgroundColor: '#064e3b', borderRadius: 2 }} />
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )
                })}

                {/* DIMMED REGION BEYOND END OF FINAL VIDEO */}
                {renderEndPct < 100 && (
                  <div
                    style={{
                      position: 'absolute',
                      left: `${renderEndPct}%`,
                      right: 0,
                      top: 0,
                      bottom: 0,
                      backgroundColor: 'rgba(15, 23, 42, 0.11)',
                      pointerEvents: 'none',
                      zIndex: 25,
                    }}
                  />
                )}
              </div>

              {/* DRAGGABLE FINAL VIDEO END HANDLE */}
              {hasContent && (
                <div
                  style={{
                    position: 'absolute',
                    left: `${renderEndPct}%`,
                    top: 0,
                    bottom: 0,
                    width: 3,
                    marginLeft: -1.5,
                    backgroundColor: '#e11d48',
                    pointerEvents: 'none',
                    zIndex: 35,
                  }}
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
                      position: 'absolute',
                      top: 4,
                      left: '50%',
                      transform: 'translateX(-50%)',
                      pointerEvents: 'auto',
                      cursor: 'ew-resize',
                      backgroundColor: '#e11d48',
                      color: '#ffffff',
                      border: '2px solid #ffffff',
                      padding: '2px 7px',
                      borderRadius: 9999,
                      fontSize: 9,
                      fontWeight: 900,
                      letterSpacing: '0.05em',
                      boxShadow: '0 2px 6px rgba(0,0,0,0.25)',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    END ⇥
                  </div>
                </div>
              )}

              {/* LONG T-SHAPED PLAYHEAD RUNNING TOP-TO-BOTTOM OF TIMELINE */}
              <div
                style={{
                  position: 'absolute',
                  left: `${playheadPct}%`,
                  top: 0,
                  bottom: 0,
                  zIndex: 50,
                  pointerEvents: 'none',
                }}
              >
                <div
                  onPointerDown={handleScrubPointerDown}
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    left: -10,
                    width: 20,
                    pointerEvents: 'auto',
                    cursor: 'ew-resize',
                  }}
                />
                <div
                  onPointerDown={handleScrubPointerDown}
                  title="Drag Playhead to Scrub"
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: -12,
                    width: 24,
                    height: 8,
                    backgroundColor: '#0f172a',
                    border: '1.5px solid #ffffff',
                    borderRadius: 3,
                    boxShadow: '0 2px 5px rgba(0,0,0,0.35)',
                    pointerEvents: 'auto',
                    cursor: 'ew-resize',
                  }}
                />
                <div
                  onPointerDown={handleScrubPointerDown}
                  style={{
                    position: 'absolute',
                    top: 7,
                    left: -4,
                    width: 8,
                    height: 6,
                    backgroundColor: '#0f172a',
                    borderLeft: '1px solid #ffffff',
                    borderRight: '1px solid #ffffff',
                    pointerEvents: 'auto',
                    cursor: 'ew-resize',
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    left: -1.5,
                    width: 3,
                    backgroundColor: '#0f172a',
                    boxShadow: '0 0 0 1px rgba(255,255,255,0.85)',
                  }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}