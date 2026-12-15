export type AspectPreset = 'auto' | '9:16' | '16:9' | '1:1'
export type ResolutionPreset = 720 | 1080 | 1440 | 2160
export type FitMode = 'contain' | 'cover' | 'blur'
export type AudioTrackType = 'vo' | 'bgm' | 'sfx'
export type ExportFormat = 'auto' | 'mp4' | 'webm'
export type SidebarTab = 'media' | 'audio' | 'text' | 'frame'

export interface SpeechSegment {
  start: number
  end: number
}

export interface MediaAsset {
  id: string
  kind: 'video' | 'audio'
  name: string
  url: string
  duration: number
  thumbnail?: string
  width?: number
  height?: number
  audioBuffer?: AudioBuffer
  peaks?: number[]
  speechSegments?: SpeechSegment[]
}

export interface VideoClip {
  id: string
  assetId: string
  name: string
  url: string
  sourceDuration: number
  timelineStart: number
  trimStart: number
  trimEnd: number
  volume: number
  muted: boolean
  speed: number
  peaks: number[]
  speechSegments: SpeechSegment[]
}

export interface AudioClip {
  id: string
  assetId: string
  name: string
  track: AudioTrackType
  buffer: AudioBuffer
  sourceDuration: number
  timelineStart: number
  trimStart: number
  trimEnd: number
  volume: number
  muted: boolean
  fadeIn: number
  fadeOut: number
  peaks: number[]
  speechSegments: SpeechSegment[]
}

export interface TextOverlay {
  id: string
  text: string
  startSec: number
  endSec: number
  yPercent: number
  fontSize: number
  color: string
  bgColor: string
}

export interface ExportSettings {
  aspect: AspectPreset
  resolution: ResolutionPreset
  fitMode: FitMode
  fps: 30 | 60
  mbps: number
  format: ExportFormat
}

export type SelectedItem =
  | { kind: 'video'; id: string }
  | { kind: 'audio'; id: string }
  | { kind: 'overlay'; id: string }
  | null

export type DragAction =
  | { kind: 'scrub' }
  | { kind: 'render-end'; startX: number; origRenderEnd: number }
  | { kind: 'video-move'; id: string; startX: number; origTimelineStart: number }
  | {
      kind: 'video-trim-start'
      id: string
      startX: number
      origTimelineStart: number
      origTrimStart: number
      origTrimEnd: number
    }
  | { kind: 'video-trim-end'; id: string; startX: number; origTrimEnd: number }
  | { kind: 'audio-move'; id: string; startX: number; origTimelineStart: number }
  | {
      kind: 'audio-trim-start'
      id: string
      startX: number
      origTimelineStart: number
      origTrimStart: number
      origTrimEnd: number
    }
  | { kind: 'audio-trim-end'; id: string; startX: number; origTrimEnd: number }
  | { kind: 'overlay-move'; id: string; startX: number; origStart: number; origEnd: number }
  | { kind: 'overlay-trim-start'; id: string; startX: number; origStart: number; origEnd: number }
  | { kind: 'overlay-trim-end'; id: string; startX: number; origStart: number; origEnd: number }