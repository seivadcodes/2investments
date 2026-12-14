import { TournamentFormat } from './tournamentEngine'

export type ScriptedWinnerChoice = 'fair' | 'left' | 'right'
export type ScriptedFinishMode = 'natural' | 'dominant'
export type SandboxMode = 'exhibition' | 'tournament'

export interface SerializedTournamentState {
  format: TournamentFormat
  allowedCountries: string[]
  pinnedIds: [string, string] | null
  activeRosterIds: string[]
  records: {
    id: string
    tier: 'premier' | 'qualifier' | 'junior'
    wins: number
    losses: number
    lossStreak: number
    kos: number
    streak: number
    eliminated: boolean
  }[]
  queue: {
    id: string
    side: 'left' | 'right' | 'final'
    roundLabel: string
    aId: string
    bId: string
    isFinal: boolean
  }[]
  roundSlots: {
    id: string
    side: 'left' | 'right' | 'final'
    roundLabel: string
    fighterAId: string
    fighterBId: string
    winnerId: string | null
    loserId: string | null
    isActive: boolean
  }[]
  nextRoundWinnerIds: string[]
  activeSlotId: string | null
  gauntletChampionId: string | null
  gauntletChallengerIndex: number
  gauntletFinished: boolean
  boutNumber: number
  activeBout: {
    boutNumber: number
    roundLabel: string
    fighterAId: string
    fighterBId: string
    isFinal: boolean
  } | null
  championId: string | null
  lastTierEvent: string | null
  history: {
    boutNumber: number
    roundLabel: string
    winnerName: string
    loserName: string
    durationSec: number
  }[]
}

export interface SavedTeamPreset {
  id: string
  name: string
  updatedAt: number
  mode: SandboxMode
  format: TournamentFormat
  allowedCountries: string[]
  leftFighterId: string
  rightFighterId: string
  roundLabel: string
  seriesBestOf: 1 | 3 | 5 | 7
  winnerScript: ScriptedWinnerChoice
  finishIntensity: ScriptedFinishMode
}

export interface SavedSessionState {
  version: 1
  savedAt: number
  mode: SandboxMode
  format: TournamentFormat
  allowedCountries: string[]
  leftFighterId: string
  rightFighterId: string
  casualRoundLabel: string
  seriesBestOf: 1 | 3 | 5 | 7
  seriesRoundNum: number
  seriesScore: { left: number; right: number }
  winnerScript: ScriptedWinnerChoice
  finishIntensity: ScriptedFinishMode
  tournament: SerializedTournamentState | null
}

const STORAGE_KEYS = {
  SESSION: 'wrc_sandbox_session_v1',
  PRESETS: 'wrc_sandbox_presets_v1',
} as const

export function saveSandboxSession(session: SavedSessionState): void {
  try {
    localStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify(session))
  } catch {
    // Ignore storage quota errors so live 3D playback is never blocked
  }
}

export function loadSandboxSession(): SavedSessionState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SESSION)
    if (!raw) return null
    const parsed = JSON.parse(raw) as SavedSessionState
    if (parsed?.version !== 1) return null
    return parsed
  } catch {
    return null
  }
}

export function clearSandboxSession(): void {
  try {
    localStorage.removeItem(STORAGE_KEYS.SESSION)
  } catch {
    // No-op
  }
}

export function loadTeamPresets(): SavedTeamPreset[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.PRESETS)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as SavedTeamPreset[]) : []
  } catch {
    return []
  }
}

export function upsertTeamPreset(preset: SavedTeamPreset): SavedTeamPreset[] {
  const current = loadTeamPresets().filter((p) => p.id !== preset.id)
  const next = [preset, ...current].slice(0, 30)
  try {
    localStorage.setItem(STORAGE_KEYS.PRESETS, JSON.stringify(next))
  } catch {
    // No-op
  }
  return next
}

export function deleteTeamPreset(id: string): SavedTeamPreset[] {
  const next = loadTeamPresets().filter((p) => p.id !== id)
  try {
    localStorage.setItem(STORAGE_KEYS.PRESETS, JSON.stringify(next))
  } catch {
    // No-op
  }
  return next
}