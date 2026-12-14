'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { LeagueTier, PARTICIPANTS, Participant } from '../../boxing/characters'
import { getBotPortrait } from '../../boxing/botPortraits'
import {
  CAMERA_OPTIONS,
  CameraMode,
  ENV_ORDER,
  ENV_PRESETS,
  EnvPresetKey,
} from '../../boxing/directorBot'
import { BracketSlot, TournamentFormat } from '../../boxing/tournamentEngine'
import { FightEngine, HudSnapshot, ScriptedFinishIntensity } from '../../boxing/fightEngine'
import { RecordingPreset } from '../../boxing/arenaRecorder'
import {
  clearSandboxSession,
  deleteTeamPreset,
  loadSandboxSession,
  loadTeamPresets,
  SandboxMode,
  SavedTeamPreset,
  saveSandboxSession,
  ScriptedWinnerChoice,
  upsertTeamPreset,
} from '../../boxing/sandboxStorage'

const CASUAL_ROUND_PRESETS = [
  'ROUND 1',
  'NATIONAL #1 TRIAL',
  'GRUDGE MATCH',
  'TITLE EXHIBITION',
  'CHAMPIONSHIP SPAR',
]

const FORMAT_CYCLE: TournamentFormat[] = [
  'bracket_8',
  'world_premier_64',
  'continental_qualifiers_32',
  'junior_stage_32',
  'bracket_4',
  'bracket_16',
  'bracket_64',
  'survival_100',
  'gauntlet_100',
]

const FORMAT_CHOICES: {
  id: TournamentFormat
  shortLabel: string
  fightersCount: string
  description: string
}[] = [
  {
    id: 'bracket_8',
    shortLabel: '8-Bot Quarterfinals',
    fightersCount: '8 Bots',
    description: 'Fast international clash: Quarterfinals, Semifinals, and Grand Final.',
  },
  {
    id: 'world_premier_64',
    shortLabel: 'Premier World Stage',
    fightersCount: '64 Premier',
    description: 'Top-tier global championship across selected or all 193 nations.',
  },
  {
    id: 'continental_qualifiers_32',
    shortLabel: 'Continental Qualifiers',
    fightersCount: '32 Qualifiers',
    description: 'Mid-tier nations battling for 2-win streaks to earn promotion.',
  },
  {
    id: 'junior_stage_32',
    shortLabel: 'Junior / Challenger',
    fightersCount: '32 Juniors',
    description: 'Rookie & relegated bots fighting to climb back into Qualifiers.',
  },
  {
    id: 'bracket_16',
    shortLabel: '16-Bot Sweet 16',
    fightersCount: '16 Bots',
    description: 'Four knockout rounds from Round of 16 to the WRC title.',
  },
  {
    id: 'gauntlet_100',
    shortLabel: '100-Nation Gauntlet',
    fightersCount: '100 Bots',
    description: 'Winner stays in the cage as challengers step up one by one.',
  },
]

const TIER_STYLES: Record<LeagueTier, { cls: string; label: string }> = {
  premier: { cls: 'bg-amber-500/25 text-amber-300 border-amber-400/50', label: 'PREMIER' },
  qualifier: { cls: 'bg-sky-500/25 text-sky-300 border-sky-400/50', label: 'QUALIFIER' },
  junior: { cls: 'bg-emerald-500/25 text-emerald-300 border-emerald-400/50', label: 'JUNIOR' },
}

function getFighterStyle(p: Participant): string {
  return p.specialty.replace(/_/g, ' ')
}

function TierBadge({ tier, compact = false }: { tier: LeagueTier; compact?: boolean }) {
  const s = TIER_STYLES[tier] ?? TIER_STYLES.premier
  return (
    <span
      className={`inline-block rounded border font-black uppercase tracking-wider shrink-0 ${s.cls} ${
        compact ? 'px-1 py-0 text-[8px]' : 'px-1.5 py-0.5 text-[9px]'
      }`}
    >
      {s.label}
    </span>
  )
}

function FlagIcon({
  url,
  code,
  sizeClass = 'w-5 h-3.5',
}: {
  url: string
  code: string
  sizeClass?: string
}) {
  return (
    <img
      src={url}
      alt={code}
      className={`${sizeClass} rounded-[2px] object-cover shrink-0 border border-white/20 shadow-sm`}
    />
  )
}

function BotAvatar({
  p,
  mounted,
  sizeClass,
  priority = false,
}: {
  p: Participant
  mounted: boolean
  sizeClass: string
  priority?: boolean
}) {
  const [src, setSrc] = useState('')

  useEffect(() => {
    if (!mounted) return
    let active = true
    const immediate = getBotPortrait(
      p,
      (readyUrl) => {
        if (active) setSrc(readyUrl)
      },
      priority
    )
    if (immediate) setSrc(immediate)
    return () => {
      active = false
    }
  }, [p, mounted, priority])

  return (
    <img
      src={src || p.flagUrl}
      alt={p.archetype.name}
      className={`${sizeClass} rounded object-cover shrink-0 border border-white/20`}
    />
  )
}

function BracketMatchBox({
  slot,
  mounted,
  highlightHeroId,
  highlightRivalId,
}: {
  slot: BracketSlot
  mounted: boolean
  highlightHeroId: string
  highlightRivalId: string
}) {
  const renderRow = (p: Participant, side: 'A' | 'B') => {
    const isWon = slot.winnerId === p.id
    const isLost = slot.loserId === p.id
    const isFightingNow =
      slot.isActive || p.id === highlightHeroId || p.id === highlightRivalId

    return (
      <div
        className={`flex items-center justify-between gap-2 px-2 py-1 rounded text-[11px] ${
          isWon
            ? 'bg-emerald-950/70 border border-emerald-400/50 text-emerald-200 font-bold'
            : isLost
              ? 'bg-black/40 text-slate-500 line-through opacity-60'
              : isFightingNow
                ? 'bg-amber-500/20 border border-amber-400/50 text-white font-semibold'
                : 'bg-white/5 text-slate-200'
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <BotAvatar p={p} mounted={mounted} sizeClass="w-5 h-5" />
          <FlagIcon url={p.flagUrl} code={p.countryCode} sizeClass="w-4 h-3" />
          <span className="truncate">{p.archetype.name}</span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <TierBadge tier={p.tier} compact />
          <span className="text-[9px] font-black uppercase">
            {isWon ? 'ADV' : isLost ? 'KO' : side === 'A' ? 'L' : 'R'}
          </span>
        </div>
      </div>
    )
  }

  return (
    <div
      className={`rounded-lg p-1.5 border space-y-1 ${
        slot.isActive
          ? 'bg-amber-950/35 border-amber-400 shadow-md shadow-amber-500/10'
          : 'bg-slate-900/80 border-white/10'
      }`}
    >
      {renderRow(slot.fighterA, 'A')}
      {renderRow(slot.fighterB, 'B')}
    </div>
  )
}

export default function WrcSandboxPage() {
  const mountRef = useRef<HTMLDivElement>(null)
  const impactFlashRef = useRef<HTMLDivElement>(null)
  const engineRef = useRef<FightEngine | null>(null)

  const [mounted, setMounted] = useState(false)
  const [setupOpen, setSetupOpen] = useState(true)
  const [sandboxMode, setSandboxMode] = useState<SandboxMode>('exhibition')

  // Country & Player Selection State
  const [leftCountry, setLeftCountry] = useState<string>('ALL')
  const [rightCountry, setRightCountry] = useState<string>('ALL')
  const [leftSearch, setLeftSearch] = useState('')
  const [rightSearch, setRightSearch] = useState('')
  const [tierFilter, setTierFilter] = useState<'ALL' | LeagueTier>('ALL')

  // Tournament Team Pool Filter (empty = all 193 nations)
  const [allowedCountries, setAllowedCountries] = useState<string[]>([])
  const [teamPickerCountry, setTeamPickerCountry] = useState<string>('US')

  const [selectedLeft, setSelectedLeft] = useState<Participant>(() => PARTICIPANTS[0])
  const [selectedRight, setSelectedRight] = useState<Participant>(
    () => PARTICIPANTS[5] ?? PARTICIPANTS[1] ?? PARTICIPANTS[0]
  )

  // Multi-Round Series / National #1 Controls
  const [casualRoundLabel, setCasualRoundLabel] = useState('ROUND 1')
  const [seriesBestOf, setSeriesBestOf] = useState<1 | 3 | 5 | 7>(1)
  const [seriesRoundNum, setSeriesRoundNum] = useState(1)
  const [seriesScore, setSeriesScore] = useState({ left: 0, right: 0 })
  const lastCountedBoutRef = useRef<number>(-1)

  // Outcome / Rigging Director Controls
  const [winnerScript, setWinnerScript] = useState<ScriptedWinnerChoice>('fair')
  const [finishIntensity, setFinishIntensity] = useState<ScriptedFinishIntensity>('natural')

  // Saved Sessions & Presets
  const [presets, setPresets] = useState<SavedTeamPreset[]>([])
  const [presetNameInput, setPresetNameInput] = useState('')
  const [saveToast, setSaveToast] = useState<string | null>(null)

  // Engine & HUD State
  const [playing, setPlaying] = useState(false)
  const [hudHidden, setHudHidden] = useState(false)
  const [audioEnabled, setAudioEnabled] = useState(true)
  const [audioUnlocked, setAudioUnlocked] = useState(false)
  const [playbackSpeed, setPlaybackSpeed] = useState(1)
  const [cameraMode, setCameraMode] = useState<CameraMode>('auto')
  const [envKey, setEnvKey] = useState<EnvPresetKey>('underground')
  const [formatKey, setFormatKey] = useState<TournamentFormat>('bracket_8')
  const [isRecording, setIsRecording] = useState(false)
  const [recSeconds, setRecSeconds] = useState(0)
  const [reloadStatus, setReloadStatus] = useState<string | null>(null)
  const [hud, setHud] = useState<HudSnapshot | null>(null)

  const setupOpenRef = useRef(setupOpen)
  setupOpenRef.current = setupOpen
  const formatKeyRef = useRef(formatKey)
  formatKeyRef.current = formatKey
  const winnerScriptRef = useRef(winnerScript)
  winnerScriptRef.current = winnerScript
  const finishIntensityRef = useRef(finishIntensity)
  finishIntensityRef.current = finishIntensity
  const sandboxModeRef = useRef(sandboxMode)
  sandboxModeRef.current = sandboxMode
  const casualRoundLabelRef = useRef(casualRoundLabel)
  casualRoundLabelRef.current = casualRoundLabel
  const allowedCountriesRef = useRef(allowedCountries)
  allowedCountriesRef.current = allowedCountries
  const seriesBestOfRef = useRef(seriesBestOf)
  seriesBestOfRef.current = seriesBestOf
  const seriesRoundNumRef = useRef(seriesRoundNum)
  seriesRoundNumRef.current = seriesRoundNum
  const seriesScoreRef = useRef(seriesScore)
  seriesScoreRef.current = seriesScore
  const selectedLeftRef = useRef(selectedLeft)
  selectedLeftRef.current = selectedLeft
  const selectedRightRef = useRef(selectedRight)
  selectedRightRef.current = selectedRight

  const flashToast = (msg: string) => {
    setSaveToast(msg)
    window.setTimeout(() => setSaveToast(null), 2000)
  }

  const persistCurrentSession = (overrides?: {
    mode?: SandboxMode
    format?: TournamentFormat
    allowed?: string[]
    left?: Participant
    right?: Participant
    label?: string
    bestOf?: 1 | 3 | 5 | 7
    roundNum?: number
    score?: { left: number; right: number }
    script?: ScriptedWinnerChoice
    intensity?: ScriptedFinishIntensity
  }) => {
    const mode = overrides?.mode ?? sandboxModeRef.current
    const format = overrides?.format ?? formatKeyRef.current
    const allowed = overrides?.allowed ?? allowedCountriesRef.current
    const left = overrides?.left ?? selectedLeftRef.current
    const right = overrides?.right ?? selectedRightRef.current
    const label = overrides?.label ?? casualRoundLabelRef.current
    const bestOf = overrides?.bestOf ?? seriesBestOfRef.current
    const roundNum = overrides?.roundNum ?? seriesRoundNumRef.current
    const score = overrides?.score ?? seriesScoreRef.current
    const script = overrides?.script ?? winnerScriptRef.current
    const intensity = overrides?.intensity ?? finishIntensityRef.current

    saveSandboxSession({
      version: 1,
      savedAt: Date.now(),
      mode,
      format,
      allowedCountries: allowed,
      leftFighterId: left.id,
      rightFighterId: right.id,
      casualRoundLabel: label,
      seriesBestOf: bestOf,
      seriesRoundNum: roundNum,
      seriesScore: score,
      winnerScript: script,
      finishIntensity: intensity,
      tournament: engineRef.current?.exportTournamentState() ?? null,
    })
  }

  useEffect(() => {
    setMounted(true)
    setPresets(loadTeamPresets())
  }, [])

  const countries = useMemo(() => {
    const map = new Map<string, { code: string; name: string; flagUrl: string; count: number }>()
    for (const p of PARTICIPANTS) {
      const existing = map.get(p.countryCode)
      if (existing) {
        existing.count += 1
      } else {
        map.set(p.countryCode, {
          code: p.countryCode,
          name: p.countryName,
          flagUrl: p.flagUrl,
          count: 1,
        })
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name))
  }, [])

  const filteredLeftPool = useMemo(() => {
    const q = leftSearch.trim().toLowerCase()
    return PARTICIPANTS.filter((p) => {
      if (leftCountry !== 'ALL' && p.countryCode !== leftCountry) return false
      if (tierFilter !== 'ALL' && p.tier !== tierFilter) return false
      if (!q) return true
      return (
        p.archetype.name.toLowerCase().includes(q) ||
        p.countryName.toLowerCase().includes(q) ||
        p.countryCode.toLowerCase().includes(q) ||
        p.specialty.toLowerCase().includes(q)
      )
    })
  }, [leftCountry, tierFilter, leftSearch])

  const filteredRightPool = useMemo(() => {
    const q = rightSearch.trim().toLowerCase()
    return PARTICIPANTS.filter((p) => {
      if (rightCountry !== 'ALL' && p.countryCode !== rightCountry) return false
      if (tierFilter !== 'ALL' && p.tier !== tierFilter) return false
      if (!q) return true
      return (
        p.archetype.name.toLowerCase().includes(q) ||
        p.countryName.toLowerCase().includes(q) ||
        p.countryCode.toLowerCase().includes(q) ||
        p.specialty.toLowerCase().includes(q)
      )
    })
  }, [rightCountry, tierFilter, rightSearch])

  const syncMatchupToEngine = (
    engine: FightEngine | null,
    hero: Participant,
    rival: Participant,
    mode: SandboxMode,
    format: TournamentFormat,
    roundLabelOverride?: string,
    allowedOverride?: string[],
    bestOfOverride?: 1 | 3 | 5 | 7,
    roundNumOverride?: number,
    scoreOverride?: { left: number; right: number }
  ) => {
    if (!engine) return

    const isExhibition = mode === 'exhibition'
    const targetFormat: TournamentFormat = isExhibition ? 'bracket_4' : format
    const label = isExhibition ? (roundLabelOverride ?? casualRoundLabelRef.current) : null
    const teams = isExhibition ? [] : (allowedOverride ?? allowedCountriesRef.current)

    engine.setCustomMatchup(hero, rival, targetFormat, label, isExhibition, teams)

    if (isExhibition) {
      const bo = bestOfOverride ?? seriesBestOfRef.current
      const rNum = roundNumOverride ?? seriesRoundNumRef.current
      const sc = scoreOverride ?? seriesScoreRef.current
      engine.configureExhibitionSeries(
        bo,
        roundLabelOverride ?? casualRoundLabelRef.current,
        rNum,
        sc.left,
        sc.right
      )
    }

    const scriptSide =
      winnerScriptRef.current === 'left'
        ? 'hero'
        : winnerScriptRef.current === 'right'
          ? 'rival'
          : null
    engine.setForcedWinner(scriptSide, finishIntensityRef.current)
  }

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return

    const saved = loadSandboxSession()
    let initialLeft = selectedLeft
    let initialRight = selectedRight
    let initialMode: SandboxMode = 'exhibition'
    let initialFormat: TournamentFormat = 'bracket_8'
    let initialAllowed: string[] = []
    let initialLabel = 'ROUND 1'
    let initialBestOf: 1 | 3 | 5 | 7 = 1
    let initialRoundNum = 1
    let initialScore = { left: 0, right: 0 }

    if (saved) {
      const foundL = PARTICIPANTS.find((p) => p.id === saved.leftFighterId)
      const foundR = PARTICIPANTS.find((p) => p.id === saved.rightFighterId)
      if (foundL) initialLeft = foundL
      if (foundR) initialRight = foundR
      initialMode = saved.mode
      initialFormat = saved.format
      initialAllowed = saved.allowedCountries ?? []
      initialLabel = saved.casualRoundLabel || 'ROUND 1'
      initialBestOf = saved.seriesBestOf ?? 1
      initialRoundNum = saved.seriesRoundNum ?? 1
      initialScore = saved.seriesScore ?? { left: 0, right: 0 }

      setSelectedLeft(initialLeft)
      setSelectedRight(initialRight)
      setSandboxMode(initialMode)
      setFormatKey(initialFormat)
      setAllowedCountries(initialAllowed)
      setCasualRoundLabel(initialLabel)
      setSeriesBestOf(initialBestOf)
      setSeriesRoundNum(initialRoundNum)
      setSeriesScore(initialScore)
      setWinnerScript(saved.winnerScript ?? 'fair')
      setFinishIntensity(saved.finishIntensity ?? 'natural')
    }

    const engine = new FightEngine(mount, initialFormat, envKey, {
      onHudSync: (snap) => {
        setHud(snap)

        if (sandboxModeRef.current === 'exhibition' && engineRef.current) {
          const engSeries = engineRef.current.getExhibitionSeriesState()
          if (
            engSeries.heroWins !== seriesScoreRef.current.left ||
            engSeries.rivalWins !== seriesScoreRef.current.right
          ) {
            const nextScore = { left: engSeries.heroWins, right: engSeries.rivalWins }
            setSeriesScore(nextScore)
            persistCurrentSession({ score: nextScore, roundNum: engSeries.round })
          }
          if (engSeries.round !== seriesRoundNumRef.current) {
            setSeriesRoundNum(engSeries.round)
            persistCurrentSession({ roundNum: engSeries.round })
          }
        }

        if (
          snap.postFightVisible &&
          snap.postFightResult &&
          lastCountedBoutRef.current !== snap.boutNumber
        ) {
          lastCountedBoutRef.current = snap.boutNumber
          if (sandboxModeRef.current !== 'exhibition') {
            persistCurrentSession()
          }
        }
      },
      onAudioUnlock: () => setAudioUnlocked(true),
      onImpactFlash: (alpha) => {
        if (impactFlashRef.current) impactFlashRef.current.style.opacity = String(alpha)
      },
      onRecordingStateChange: (rec, sec) => {
        setIsRecording(rec)
        setRecSeconds(sec)
      },
      onCameraModeChange: (mode) => setCameraMode(mode),
      onPlayingChange: (val) => setPlaying(val),
      onSetupOpenChange: (open) => setSetupOpen(open),
    })

    engine.setCameraMode('auto')
    engineRef.current = engine

    if (saved?.tournament && initialMode === 'tournament') {
      const restored = engine.restoreTournamentState(saved.tournament, null, false)
      if (!restored) {
        syncMatchupToEngine(
          engine,
          initialLeft,
          initialRight,
          initialMode,
          initialFormat,
          initialLabel,
          initialAllowed,
          initialBestOf,
          initialRoundNum,
          initialScore
        )
      }
      const scriptSide =
        saved.winnerScript === 'left'
          ? 'hero'
          : saved.winnerScript === 'right'
            ? 'rival'
            : null
      engine.setForcedWinner(scriptSide, saved.finishIntensity ?? 'natural')
    } else {
      syncMatchupToEngine(
        engine,
        initialLeft,
        initialRight,
        initialMode,
        initialFormat,
        initialLabel,
        initialAllowed,
        initialBestOf,
        initialRoundNum,
        initialScore
      )
    }

    return () => {
      engine.dispose()
      engineRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const scriptSide =
      winnerScript === 'left' ? 'hero' : winnerScript === 'right' ? 'rival' : null
    engineRef.current?.setForcedWinner(scriptSide, finishIntensity)
  }, [winnerScript, finishIntensity])

  useEffect(() => {
    engineRef.current?.setPlaying(playing)
  }, [playing])

  useEffect(() => {
    engineRef.current?.setSetupOpen(setupOpen)
  }, [setupOpen])

  useEffect(() => {
    engineRef.current?.setAudioEnabled(audioEnabled)
  }, [audioEnabled])

  useEffect(() => {
    engineRef.current?.setPlaybackSpeed(playbackSpeed)
  }, [playbackSpeed])

  useEffect(() => {
    engineRef.current?.setCameraMode(cameraMode)
  }, [cameraMode])

  useEffect(() => {
    engineRef.current?.setEnvironment(envKey)
  }, [envKey])

  const handleSelectLeft = (p: Participant) => {
    setSelectedLeft(p)
    setSeriesRoundNum(1)
    setSeriesScore({ left: 0, right: 0 })
    syncMatchupToEngine(
      engineRef.current,
      p,
      selectedRight,
      sandboxMode,
      formatKey,
      undefined,
      undefined,
      seriesBestOf,
      1,
      { left: 0, right: 0 }
    )
    persistCurrentSession({ left: p, roundNum: 1, score: { left: 0, right: 0 } })
  }

  const handleSelectRight = (p: Participant) => {
    setSelectedRight(p)
    setSeriesRoundNum(1)
    setSeriesScore({ left: 0, right: 0 })
    syncMatchupToEngine(
      engineRef.current,
      selectedLeft,
      p,
      sandboxMode,
      formatKey,
      undefined,
      undefined,
      seriesBestOf,
      1,
      { left: 0, right: 0 }
    )
    persistCurrentSession({ right: p, roundNum: 1, score: { left: 0, right: 0 } })
  }

  const swapCorners = () => {
    const nextLeft = selectedRight
    const nextRight = selectedLeft
    const nextScore = { left: seriesScore.right, right: seriesScore.left }
    setSelectedLeft(nextLeft)
    setSelectedRight(nextRight)
    setSeriesScore(nextScore)
    syncMatchupToEngine(
      engineRef.current,
      nextLeft,
      nextRight,
      sandboxMode,
      formatKey,
      undefined,
      undefined,
      seriesBestOf,
      seriesRoundNum,
      nextScore
    )
    persistCurrentSession({ left: nextLeft, right: nextRight, score: nextScore })
  }

  const randomizeSide = (side: 'left' | 'right' | 'both') => {
    const poolL = filteredLeftPool.length > 0 ? filteredLeftPool : PARTICIPANTS
    const poolR = filteredRightPool.length > 0 ? filteredRightPool : PARTICIPANTS

    let nextLeft = selectedLeft
    let nextRight = selectedRight

    if (side === 'left' || side === 'both') {
      const candidates = poolL.filter((p) => p.id !== nextRight.id)
      const pickFrom = candidates.length > 0 ? candidates : poolL
      nextLeft = pickFrom[Math.floor(Math.random() * pickFrom.length)]
    }
    if (side === 'right' || side === 'both') {
      const candidates = poolR.filter((p) => p.id !== nextLeft.id)
      const pickFrom = candidates.length > 0 ? candidates : poolR
      nextRight = pickFrom[Math.floor(Math.random() * pickFrom.length)]
    }

    setSelectedLeft(nextLeft)
    setSelectedRight(nextRight)
    setSeriesRoundNum(1)
    setSeriesScore({ left: 0, right: 0 })
    syncMatchupToEngine(
      engineRef.current,
      nextLeft,
      nextRight,
      sandboxMode,
      formatKey,
      undefined,
      undefined,
      seriesBestOf,
      1,
      { left: 0, right: 0 }
    )
    persistCurrentSession({ left: nextLeft, right: nextRight, roundNum: 1, score: { left: 0, right: 0 } })
  }

  const setupNationalNumberOneTrial = (countryCode: string) => {
    const squad = PARTICIPANTS.filter((p) => p.countryCode === countryCode)
    if (squad.length < 2) return

    const cName = squad[0].countryName.toUpperCase()
    const label = `${cName} #1 TRIAL`
    setSandboxMode('exhibition')
    setLeftCountry(countryCode)
    setRightCountry(countryCode)
    setSelectedLeft(squad[0])
    setSelectedRight(squad[1])
    setCasualRoundLabel(label)
    setSeriesBestOf(3)
    setSeriesRoundNum(1)
    setSeriesScore({ left: 0, right: 0 })
    lastCountedBoutRef.current = -1

    syncMatchupToEngine(
      engineRef.current,
      squad[0],
      squad[1],
      'exhibition',
      formatKey,
      label,
      [],
      3,
      1,
      { left: 0, right: 0 }
    )
    persistCurrentSession({
      mode: 'exhibition',
      left: squad[0],
      right: squad[1],
      label,
      bestOf: 3,
      roundNum: 1,
      score: { left: 0, right: 0 },
    })
    flashToast(`${squad[0].countryName} #1 Trial Ready (Best of 3)`)
  }

  const toggleTournamentCountry = (code: string) => {
    const upper = code.toUpperCase()
    const next = allowedCountries.includes(upper)
      ? allowedCountries.filter((c) => c !== upper)
      : [...allowedCountries, upper]
    setAllowedCountries(next)
    syncMatchupToEngine(
      engineRef.current,
      selectedLeft,
      selectedRight,
      'tournament',
      formatKey,
      undefined,
      next
    )
    persistCurrentSession({ allowed: next })
  }

  const switchSandboxMode = (nextMode: SandboxMode) => {
    setSandboxMode(nextMode)
    setSeriesRoundNum(1)
    setSeriesScore({ left: 0, right: 0 })
    lastCountedBoutRef.current = -1
    syncMatchupToEngine(
      engineRef.current,
      selectedLeft,
      selectedRight,
      nextMode,
      formatKey,
      undefined,
      undefined,
      seriesBestOf,
      1,
      { left: 0, right: 0 }
    )
    persistCurrentSession({
      mode: nextMode,
      roundNum: 1,
      score: { left: 0, right: 0 },
    })
  }

  const selectTournamentFormat = (next: TournamentFormat) => {
    formatKeyRef.current = next
    setFormatKey(next)
    setSandboxMode('tournament')
    setSetupOpen(true)
    setPlaying(false)
    syncMatchupToEngine(engineRef.current, selectedLeft, selectedRight, 'tournament', next)
    persistCurrentSession({ mode: 'tournament', format: next })
  }

  const cycleTournamentFormat = () => {
    const cur = formatKeyRef.current
    const next = FORMAT_CYCLE[(FORMAT_CYCLE.indexOf(cur) + 1) % FORMAT_CYCLE.length]
    selectTournamentFormat(next)
  }

  const startBoutFromSetup = () => {
    const winsNeeded = Math.ceil(seriesBestOf / 2)
    const isSeriesOver =
      sandboxMode === 'exhibition' &&
      seriesBestOf > 1 &&
      (seriesScore.left >= winsNeeded || seriesScore.right >= winsNeeded)

    const startRound = isSeriesOver ? 1 : seriesRoundNum
    const startScore = isSeriesOver ? { left: 0, right: 0 } : seriesScore

    if (isSeriesOver) {
      setSeriesRoundNum(1)
      setSeriesScore({ left: 0, right: 0 })
    }

    lastCountedBoutRef.current = -1
    syncMatchupToEngine(
      engineRef.current,
      selectedLeft,
      selectedRight,
      sandboxMode,
      formatKey,
      casualRoundLabel,
      allowedCountries,
      seriesBestOf,
      startRound,
      startScore
    )
    persistCurrentSession({ roundNum: startRound, score: startScore })
    setSetupOpen(false)
    setPlaying(true)
  }

  const handleSavePreset = () => {
    const fallbackName = `${selectedLeft.countryCode} vs ${selectedRight.countryCode} (${
      sandboxMode === 'exhibition' ? `Bo${seriesBestOf}` : formatKey
    })`
    const name = presetNameInput.trim() || fallbackName
    const nextPresets = upsertTeamPreset({
      id: `preset_${Date.now()}`,
      name,
      updatedAt: Date.now(),
      mode: sandboxMode,
      format: formatKey,
      allowedCountries,
      leftFighterId: selectedLeft.id,
      rightFighterId: selectedRight.id,
      roundLabel: casualRoundLabel,
      seriesBestOf,
      winnerScript,
      finishIntensity,
    })
    setPresets(nextPresets)
    setPresetNameInput('')
    persistCurrentSession()
    flashToast(`Saved "${name}"`)
  }

  const handleApplyPreset = (preset: SavedTeamPreset) => {
    const left = PARTICIPANTS.find((p) => p.id === preset.leftFighterId) ?? selectedLeft
    const right = PARTICIPANTS.find((p) => p.id === preset.rightFighterId) ?? selectedRight
    const bo = preset.seriesBestOf ?? 1

    setSandboxMode(preset.mode)
    setFormatKey(preset.format)
    setAllowedCountries(preset.allowedCountries ?? [])
    setSelectedLeft(left)
    setSelectedRight(right)
    setCasualRoundLabel(preset.roundLabel || 'ROUND 1')
    setSeriesBestOf(bo)
    setSeriesRoundNum(1)
    setSeriesScore({ left: 0, right: 0 })
    setWinnerScript(preset.winnerScript ?? 'fair')
    setFinishIntensity(preset.finishIntensity ?? 'natural')
    lastCountedBoutRef.current = -1

    syncMatchupToEngine(
      engineRef.current,
      left,
      right,
      preset.mode,
      preset.format,
      preset.roundLabel,
      preset.allowedCountries ?? [],
      bo,
      1,
      { left: 0, right: 0 }
    )
    persistCurrentSession({
      mode: preset.mode,
      format: preset.format,
      allowed: preset.allowedCountries ?? [],
      left,
      right,
      label: preset.roundLabel,
      bestOf: bo,
      roundNum: 1,
      score: { left: 0, right: 0 },
      script: preset.winnerScript ?? 'fair',
      intensity: preset.finishIntensity ?? 'natural',
    })
    flashToast(`Loaded "${preset.name}"`)
  }

  const handleResetSavedSession = () => {
    clearSandboxSession()
    setAllowedCountries([])
    setSeriesBestOf(1)
    setSeriesRoundNum(1)
    setSeriesScore({ left: 0, right: 0 })
    setWinnerScript('fair')
    syncMatchupToEngine(
      engineRef.current,
      selectedLeft,
      selectedRight,
      sandboxMode,
      formatKey,
      'ROUND 1',
      [],
      1,
      1,
      { left: 0, right: 0 }
    )
    flashToast('Saved session cleared')
  }

  const triggerInstantScriptedKO = () => {
    const side =
      winnerScriptRef.current === 'right'
        ? 'rival'
        : winnerScriptRef.current === 'left'
          ? 'hero'
          : undefined
    engineRef.current?.triggerScriptedKnockout(side)
  }

  const startRecordingWithPreset = (preset?: RecordingPreset) => {
    engineRef.current?.toggleRecording(preset)
  }

  const reloadClips = async () => {
    if (!engineRef.current) return
    setReloadStatus('Loading...')
    const count = await engineRef.current.reloadClips()
    setReloadStatus(`Loaded ${count}`)
    setTimeout(() => setReloadStatus(null), 1800)
  }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return

      if (e.code === 'Space') {
        e.preventDefault()
        if (setupOpenRef.current) startBoutFromSetup()
        else setPlaying((p) => !p)
      }
      if (e.code === 'KeyH') setHudHidden((h) => !h)
      if (e.code === 'KeyB') {
        setSetupOpen((prev) => {
          const next = !prev
          if (next) setPlaying(false)
          return next
        })
      }
      if (e.code === 'KeyE') {
        setEnvKey((prev) => ENV_ORDER[(ENV_ORDER.indexOf(prev) + 1) % ENV_ORDER.length])
      }
      if (e.code === 'KeyT') cycleTournamentFormat()
      if (e.code === 'KeyK') triggerInstantScriptedKO()
      if (e.code === 'KeyR') startRecordingWithPreset('1080p_landscape')
      if (e.code === 'KeyV') startRecordingWithPreset('720p_vertical')
      if (e.code === 'KeyS') setPlaybackSpeed((prev) => (prev < 0.8 ? 1 : 0.25))
      if (e.code === 'Digit1') setCameraMode('auto')
      if (e.code === 'Digit2') setCameraMode('free')
      if (e.code === 'Digit3') setCameraMode('wide')
      if (e.code === 'Digit4') setCameraMode('hero_ots')
      if (e.code === 'Digit5') setCameraMode('rival_low')
      if (e.code === 'Digit6') setCameraMode('top')
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedLeft, selectedRight, sandboxMode, formatKey, seriesBestOf, seriesRoundNum, seriesScore])

  const formatClock = (sec: number) =>
    `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`

  const winsNeeded = Math.ceil(seriesBestOf / 2)
  const seriesWinnerName =
    seriesBestOf > 1
      ? seriesScore.left >= winsNeeded
        ? selectedLeft.archetype.name
        : seriesScore.right >= winsNeeded
          ? selectedRight.archetype.name
          : null
      : null

  const isChampionScreen = Boolean(
  typeof engineRef.current?.isChampionshipComplete === 'function'
    ? engineRef.current.isChampionshipComplete()
    : hud?.postFightResult?.roundLabel.toUpperCase().includes('CHAMPION')
)

  const activeRoundBanner =
    sandboxMode === 'exhibition'
      ? hud?.roundLabel ?? casualRoundLabel
      : hud?.roundLabel ?? 'TOURNAMENT'

  const leftSlots = hud ? hud.bracketSlots.filter((s) => s.side === 'left') : []
  const rightSlots = hud ? hud.bracketSlots.filter((s) => s.side === 'right') : []

  return (
    <div className="fixed inset-0 z-[9999] w-screen h-[100dvh] bg-black overflow-hidden font-sans select-none text-white">
      <style>{`
        @keyframes wrcSlideLeft {
          0% { opacity: 0; transform: translate3d(-120px, 0, 0); }
          100% { opacity: 1; transform: translate3d(0, 0, 0); }
        }
        @keyframes wrcSlideRight {
          0% { opacity: 0; transform: translate3d(120px, 0, 0); }
          100% { opacity: 1; transform: translate3d(0, 0, 0); }
        }
        @keyframes wrcDiamondPop {
          0% { opacity: 0; transform: scale(0.2) rotate(45deg); }
          70% { opacity: 1; transform: scale(1.12) rotate(45deg); }
          100% { opacity: 1; transform: scale(1) rotate(45deg); }
        }
        @keyframes wrcResultPop {
          0% { opacity: 0; transform: scale(0.86); }
          100% { opacity: 1; transform: scale(1); }
        }
        .wrc-anim-left { animation: wrcSlideLeft 0.42s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
        .wrc-anim-right { animation: wrcSlideRight 0.42s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
        .wrc-anim-vs { animation: wrcDiamondPop 0.45s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
        .wrc-anim-result { animation: wrcResultPop 0.36s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
      `}</style>

      <div
        ref={mountRef}
        className="w-full h-full"
        style={{ cursor: cameraMode === 'free' ? 'grab' : 'default' }}
      />

      <div
        ref={impactFlashRef}
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at center, transparent 42%, rgba(234, 88, 12, 0.72) 100%)',
          opacity: 0,
        }}
      />

      {/* SANDBOX DIRECTOR & MATCHMAKER OVERLAY */}
      {!hudHidden && setupOpen && (
        <div className="absolute inset-0 z-30 bg-slate-950/95 p-4 md:p-6 flex flex-col justify-between overflow-y-auto">
          <div className="space-y-3 pb-3 border-b border-white/15">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-black tracking-[0.22em] text-amber-400 uppercase">
                    WRC DIRECTOR SANDBOX · {countries.length} NATIONS · {PARTICIPANTS.length} FIGHTERS
                    {hud ? ` · ${hud.clipCount} MOVES` : ''}
                  </span>
                  {saveToast && (
                    <span className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/50 text-[10px] font-bold text-emerald-300">
                      {saveToast}
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-300 mt-0.5">
                  Multi-Round Series auto-advance round-by-round until a fighter wins the majority—or filter Tournament Brackets to specific teams.
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex rounded-lg bg-slate-900 border border-white/15 p-0.5 text-xs font-black">
                  <button
                    onClick={() => switchSandboxMode('exhibition')}
                    className={`px-3 py-1.5 rounded-md transition ${
                      sandboxMode === 'exhibition'
                        ? 'bg-sky-500 text-black'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Multi-Round Series (1v1)
                  </button>
                  <button
                    onClick={() => switchSandboxMode('tournament')}
                    className={`px-3 py-1.5 rounded-md transition ${
                      sandboxMode === 'tournament'
                        ? 'bg-amber-500 text-black'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Tournament Bracket
                  </button>
                </div>

                <button
                  onClick={() => randomizeSide('both')}
                  className="px-3 py-2 rounded-lg text-xs font-black bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-400/50"
                >
                  Randomize Match
                </button>
                <button
                  onClick={reloadClips}
                  className="px-3 py-2 rounded-lg text-xs font-black bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-400/50"
                >
                  {reloadStatus ?? `Reload Clips${hud ? ` (${hud.clipCount})` : ''}`}
                </button>
                <button
                  onClick={startBoutFromSetup}
                  className="px-5 py-2 rounded-lg text-xs font-black bg-emerald-500 hover:bg-emerald-400 text-black uppercase tracking-wider shadow-lg"
                >
                  {seriesWinnerName ? 'Rematch Series (Space)' : 'Launch Fight (Space)'}
                </button>
              </div>
            </div>

            {sandboxMode === 'exhibition' ? (
              <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900/80 border border-sky-400/25 rounded-xl p-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-black uppercase tracking-wider text-sky-400 mr-1">
                    Series Title:
                  </span>
                  {CASUAL_ROUND_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      onClick={() => {
                        setCasualRoundLabel(preset)
                        engineRef.current?.configureExhibitionSeries(
                          seriesBestOf,
                          preset,
                          seriesRoundNum,
                          seriesScore.left,
                          seriesScore.right
                        )
                        persistCurrentSession({ label: preset })
                      }}
                      className={`px-2.5 py-1 rounded text-[11px] font-bold border ${
                        casualRoundLabel === preset
                          ? 'bg-sky-500 text-black border-sky-300'
                          : 'bg-black/40 text-slate-300 border-white/10 hover:border-white/30'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                  <input
                    type="text"
                    value={casualRoundLabel}
                    onChange={(e) => {
                      const val = e.target.value.toUpperCase()
                      setCasualRoundLabel(val)
                      engineRef.current?.configureExhibitionSeries(
                        seriesBestOf,
                        val,
                        seriesRoundNum,
                        seriesScore.left,
                        seriesScore.right
                      )
                    }}
                    placeholder="Custom title..."
                    className="ml-1 px-2.5 py-1 rounded bg-black/60 border border-white/20 text-xs font-bold text-white w-44 focus:outline-none focus:border-sky-400"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                    Rounds:
                  </span>
                  {([1, 3, 5, 7] as const).map((bo) => (
                    <button
                      key={bo}
                      onClick={() => {
                        setSeriesBestOf(bo)
                        setSeriesRoundNum(1)
                        setSeriesScore({ left: 0, right: 0 })
                        engineRef.current?.configureExhibitionSeries(
                          bo,
                          casualRoundLabel,
                          1,
                          0,
                          0
                        )
                        persistCurrentSession({ bestOf: bo, roundNum: 1, score: { left: 0, right: 0 } })
                      }}
                      className={`px-2.5 py-1 rounded text-[11px] font-black border ${
                        seriesBestOf === bo
                          ? 'bg-amber-500 text-black border-amber-300'
                          : 'bg-black/40 text-slate-300 border-white/10'
                      }`}
                    >
                      {bo === 1 ? '1 Round' : `Best of ${bo}`}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                  {FORMAT_CHOICES.map((choice) => {
                    const active = formatKey === choice.id
                    return (
                      <button
                        key={choice.id}
                        onClick={() => selectTournamentFormat(choice.id)}
                        className={`text-left rounded-xl p-2.5 border transition ${
                          active
                            ? 'bg-amber-500/20 border-amber-400 text-white shadow-md'
                            : 'bg-slate-900/75 border-white/10 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-black truncate">{choice.shortLabel}</span>
                          <span className="text-[10px] font-bold text-amber-300 shrink-0">
                            {choice.fightersCount}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-400 mt-1 line-clamp-2">
                          {choice.description}
                        </div>
                      </button>
                    )
                  })}
                </div>

                {/* TOURNAMENT TEAM / COUNTRY POOL FILTER */}
                <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900/80 border border-amber-400/25 rounded-xl p-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-black uppercase tracking-wider text-amber-400">
                      Teams in Tournament:
                    </span>
                    <select
                      value={teamPickerCountry}
                      onChange={(e) => setTeamPickerCountry(e.target.value)}
                      className="bg-black/60 border border-white/20 rounded px-2 py-1 text-xs text-white focus:outline-none focus:border-amber-400"
                    >
                      {countries.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.name} ({c.code})
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={() => toggleTournamentCountry(teamPickerCountry)}
                      className="px-2.5 py-1 rounded text-xs font-black bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-400/50"
                    >
                      {allowedCountries.includes(teamPickerCountry) ? 'Remove Team' : '+ Add Team'}
                    </button>
                    <button
                      onClick={() => {
                        const pair = Array.from(
                          new Set([selectedLeft.countryCode, selectedRight.countryCode])
                        )
                        setAllowedCountries(pair)
                        syncMatchupToEngine(
                          engineRef.current,
                          selectedLeft,
                          selectedRight,
                          'tournament',
                          formatKey,
                          undefined,
                          pair
                        )
                        persistCurrentSession({ allowed: pair })
                      }}
                      className="px-2.5 py-1 rounded text-[11px] font-bold bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-400/40"
                    >
                      Use Active 2 Nations ({selectedLeft.countryCode} & {selectedRight.countryCode})
                    </button>
                    {allowedCountries.length > 0 && (
                      <button
                        onClick={() => {
                          setAllowedCountries([])
                          syncMatchupToEngine(
                            engineRef.current,
                            selectedLeft,
                            selectedRight,
                            'tournament',
                            formatKey,
                            undefined,
                            []
                          )
                          persistCurrentSession({ allowed: [] })
                        }}
                        className="px-2 py-1 rounded text-[11px] font-bold bg-white/10 hover:bg-white/20 text-slate-300"
                      >
                        Reset to All 193 Nations
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    {allowedCountries.length === 0 ? (
                      <span className="text-[11px] text-slate-400">All 193 Nations Eligible</span>
                    ) : (
                      allowedCountries.map((code) => (
                        <button
                          key={code}
                          onClick={() => toggleTournamentCountry(code)}
                          className="px-2 py-0.5 rounded bg-amber-500/25 border border-amber-400/60 text-[10px] font-black text-amber-200 hover:bg-red-500/30"
                          title="Click to remove team"
                        >
                          {code} ×
                        </button>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[1.05fr_1.15fr_1.05fr] gap-4 my-3 flex-1 min-h-0">
            {/* LEFT ROSTER */}
            <div className="bg-sky-950/20 border border-sky-400/30 rounded-xl p-3 flex flex-col min-h-[320px]">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-[11px] font-black uppercase tracking-widest text-sky-400">
                  BLUE CORNER ({filteredLeftPool.length})
                </span>
                <div className="flex items-center gap-1">
                  {leftCountry !== 'ALL' && (
                    <button
                      onClick={() => setupNationalNumberOneTrial(leftCountry)}
                      className="px-2 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-[10px] font-black text-emerald-300"
                      title="Run a Best-of-3 series between top fighters of this country"
                    >
                      {leftCountry} #1 Trial
                    </button>
                  )}
                  <button
                    onClick={() => randomizeSide('left')}
                    className="px-2 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-[10px] font-bold text-sky-200"
                  >
                    Random Blue
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5 mb-2">
                <select
                  value={leftCountry}
                  onChange={(e) => setLeftCountry(e.target.value)}
                  className="bg-slate-900 border border-white/15 rounded-lg px-2 py-1.5 text-xs text-white focus:outline-none focus:border-sky-400"
                >
                  <option value="ALL">All Countries ({countries.length})</option>
                  {countries.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name} ({c.count})
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={leftSearch}
                  onChange={(e) => setLeftSearch(e.target.value)}
                  placeholder="Search fighter / style..."
                  className="bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-sky-400"
                />
              </div>

              <div className="space-y-1 overflow-y-auto pr-1 flex-1">
                {filteredLeftPool.map((p) => {
                  const isPicked = selectedLeft.id === p.id
                  return (
                    <button
                      key={p.id}
                      onClick={() => handleSelectLeft(p)}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-left transition ${
                        isPicked
                          ? 'bg-sky-500/25 border-sky-400 text-white shadow'
                          : 'bg-slate-900/70 border-white/10 text-slate-300 hover:border-white/25'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <BotAvatar p={p} mounted={mounted} sizeClass="w-7 h-7" priority={isPicked} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <FlagIcon url={p.flagUrl} code={p.countryCode} sizeClass="w-4 h-3" />
                            <span className="text-xs font-black truncate">{p.archetype.name}</span>
                          </div>
                          <div className="text-[10px] text-slate-400 truncate">
                            {p.countryName} · {getFighterStyle(p)}
                          </div>
                        </div>
                      </div>
                      <TierBadge tier={p.tier} compact />
                    </button>
                  )
                })}
              </div>
            </div>

            {/* CENTER FACEOFF, OUTCOME SCRIPT & SAVE PRESETS */}
            <div className="bg-gradient-to-b from-slate-900/95 via-slate-900/85 to-slate-950 border border-amber-400/40 rounded-xl p-4 flex flex-col justify-between gap-2.5">
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-[10px] font-black uppercase tracking-[0.22em] text-amber-400">
                    {seriesWinnerName
                      ? `SERIES WINNER: ${seriesWinnerName} (${seriesScore.left}-${seriesScore.right})`
                      : activeRoundBanner}
                  </span>
                  <div className="flex items-center gap-1">
                    {(['ALL', 'premier', 'qualifier', 'junior'] as const).map((t) => (
                      <button
                        key={t}
                        onClick={() => setTierFilter(t)}
                        className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase border ${
                          tierFilter === t
                            ? 'bg-amber-500 text-black border-amber-300'
                            : 'bg-black/40 text-slate-400 border-white/10'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2.5">
                  <div className="flex flex-col items-center bg-sky-950/45 border border-sky-400/40 rounded-xl p-2.5 text-center">
                    <BotAvatar p={selectedLeft} mounted={mounted} sizeClass="w-14 h-14 mb-1.5" priority />
                    <div className="flex items-center gap-1.5 mb-1">
                      <FlagIcon url={selectedLeft.flagUrl} code={selectedLeft.countryCode} />
                      <TierBadge tier={selectedLeft.tier} compact />
                    </div>
                    <div className="text-xs font-black text-white truncate max-w-full">
                      {selectedLeft.archetype.name}
                    </div>
                    <div className="text-[10px] text-slate-300 truncate max-w-full">
                      {selectedLeft.countryName}
                    </div>
                  </div>

                  <div className="flex flex-col items-center gap-1.5">
                    <div className="text-xl font-black italic text-amber-400">VS</div>
                    {sandboxMode === 'exhibition' && seriesBestOf > 1 && (
                      <div className="px-2 py-0.5 rounded bg-black/70 border border-amber-400/40 text-xs font-mono font-black text-amber-300">
                        {seriesScore.left} - {seriesScore.right}
                      </div>
                    )}
                    <button
                      onClick={swapCorners}
                      title="Swap Corners"
                      className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px] font-bold text-slate-200 border border-white/15"
                    >
                      ⇄ Swap
                    </button>
                  </div>

                  <div className="flex flex-col items-center bg-orange-950/45 border border-orange-500/40 rounded-xl p-2.5 text-center">
                    <BotAvatar p={selectedRight} mounted={mounted} sizeClass="w-14 h-14 mb-1.5" priority />
                    <div className="flex items-center gap-1.5 mb-1">
                      <FlagIcon url={selectedRight.flagUrl} code={selectedRight.countryCode} />
                      <TierBadge tier={selectedRight.tier} compact />
                    </div>
                    <div className="text-xs font-black text-white truncate max-w-full">
                      {selectedRight.archetype.name}
                    </div>
                    <div className="text-[10px] text-slate-300 truncate max-w-full">
                      {selectedRight.countryName}
                    </div>
                  </div>
                </div>
              </div>

              {/* OUTCOME DIRECTOR */}
              <div className="bg-black/55 border border-amber-500/35 rounded-xl p-2.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-widest text-amber-400">
                    OUTCOME DIRECTOR (SCRIPT WINNER)
                  </span>
                  <span className="text-[10px] text-slate-400">
                    {winnerScript === 'fair' ? '100% Organic AI' : 'Protected Finish'}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    onClick={() => {
                      setWinnerScript('left')
                      persistCurrentSession({ script: 'left' })
                    }}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-black border transition truncate ${
                      winnerScript === 'left'
                        ? 'bg-sky-500 text-black border-sky-300'
                        : 'bg-slate-900 text-sky-300 border-sky-500/30'
                    }`}
                  >
                    Blue ({selectedLeft.archetype.name})
                  </button>
                  <button
                    onClick={() => {
                      setWinnerScript('fair')
                      persistCurrentSession({ script: 'fair' })
                    }}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-black border transition ${
                      winnerScript === 'fair'
                        ? 'bg-emerald-500 text-black border-emerald-300'
                        : 'bg-slate-900 text-slate-300 border-white/15'
                    }`}
                  >
                    Fair AI
                  </button>
                  <button
                    onClick={() => {
                      setWinnerScript('right')
                      persistCurrentSession({ script: 'right' })
                    }}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-black border transition truncate ${
                      winnerScript === 'right'
                        ? 'bg-orange-500 text-black border-orange-300'
                        : 'bg-slate-900 text-orange-300 border-orange-500/30'
                    }`}
                  >
                    Red ({selectedRight.archetype.name})
                  </button>
                </div>

                {winnerScript !== 'fair' && (
                  <div className="flex items-center justify-between gap-2 text-[10px]">
                    <span className="text-slate-300">Finish Style:</span>
                    <div className="flex gap-1.5">
                      <button
                        onClick={() => {
                          setFinishIntensity('natural')
                          persistCurrentSession({ intensity: 'natural' })
                        }}
                        className={`px-2 py-0.5 rounded font-bold border ${
                          finishIntensity === 'natural'
                            ? 'bg-amber-500/30 border-amber-400 text-amber-200'
                            : 'bg-slate-900 border-white/10 text-slate-400'
                        }`}
                      >
                        Competitive Comeback
                      </button>
                      <button
                        onClick={() => {
                          setFinishIntensity('dominant')
                          persistCurrentSession({ intensity: 'dominant' })
                        }}
                        className={`px-2 py-0.5 rounded font-bold border ${
                          finishIntensity === 'dominant'
                            ? 'bg-amber-500/30 border-amber-400 text-amber-200'
                            : 'bg-slate-900 border-white/10 text-slate-400'
                        }`}
                      >
                        Dominant Beatdown
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* SAVED PRESETS & SESSION PERSISTENCE */}
              <div className="bg-black/55 border border-white/15 rounded-xl p-2.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-widest text-emerald-400">
                    SAVED MATCHUPS & TOURNAMENTS ({presets.length})
                  </span>
                  <button
                    onClick={handleResetSavedSession}
                    className="text-[10px] text-slate-400 hover:text-red-300 underline"
                  >
                    Clear Session
                  </button>
                </div>

                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={presetNameInput}
                    onChange={(e) => setPresetNameInput(e.target.value)}
                    placeholder="Preset name (e.g. Kenya #1 Trial, USA vs RUS)..."
                    className="flex-1 bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1 text-xs text-white focus:outline-none focus:border-emerald-400"
                  />
                  <button
                    onClick={handleSavePreset}
                    className="px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-black shrink-0"
                  >
                    Save Setup
                  </button>
                </div>

                {presets.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto pt-0.5">
                    {presets.map((pr) => (
                      <div
                        key={pr.id}
                        className="flex items-center bg-slate-900 border border-white/15 rounded-md overflow-hidden text-[10px]"
                      >
                        <button
                          onClick={() => handleApplyPreset(pr)}
                          className="px-2 py-1 font-bold text-slate-200 hover:bg-white/10 truncate max-w-[175px]"
                        >
                          {pr.name}
                        </button>
                        <button
                          onClick={() => setPresets(deleteTeamPreset(pr.id))}
                          className="px-1.5 py-1 text-slate-400 hover:text-red-400 hover:bg-white/5"
                          title="Delete preset"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {sandboxMode === 'tournament' && hud && (
                <div className="grid grid-cols-2 gap-2 max-h-28 overflow-y-auto pt-1 border-t border-white/10">
                  <div className="space-y-1">
                    <div className="text-[9px] font-black text-sky-400 uppercase">
                      Left Conference
                    </div>
                    {leftSlots.slice(0, 2).map((slot) => (
                      <BracketMatchBox
                        key={slot.id}
                        slot={slot}
                        mounted={mounted}
                        highlightHeroId={selectedLeft.id}
                        highlightRivalId={selectedRight.id}
                      />
                    ))}
                  </div>
                  <div className="space-y-1">
                    <div className="text-[9px] font-black text-orange-400 uppercase">
                      Right Conference
                    </div>
                    {rightSlots.slice(0, 2).map((slot) => (
                      <BracketMatchBox
                        key={slot.id}
                        slot={slot}
                        mounted={mounted}
                        highlightHeroId={selectedLeft.id}
                        highlightRivalId={selectedRight.id}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* RIGHT ROSTER */}
            <div className="bg-orange-950/20 border border-orange-500/30 rounded-xl p-3 flex flex-col min-h-[320px]">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-[11px] font-black uppercase tracking-widest text-orange-400">
                  RED CORNER ({filteredRightPool.length})
                </span>
                <div className="flex items-center gap-1">
                  {rightCountry !== 'ALL' && (
                    <button
                      onClick={() => setupNationalNumberOneTrial(rightCountry)}
                      className="px-2 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-[10px] font-black text-emerald-300"
                      title="Run a Best-of-3 series between top fighters of this country"
                    >
                      {rightCountry} #1 Trial
                    </button>
                  )}
                  <button
                    onClick={() => randomizeSide('right')}
                    className="px-2 py-0.5 rounded bg-orange-500/20 hover:bg-orange-500/30 border border-orange-500/40 text-[10px] font-bold text-orange-200"
                  >
                    Random Red
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5 mb-2">
                <select
                  value={rightCountry}
                  onChange={(e) => setRightCountry(e.target.value)}
                  className="bg-slate-900 border border-white/15 rounded-lg px-2 py-1.5 text-xs text-white focus:outline-none focus:border-orange-400"
                >
                  <option value="ALL">All Countries ({countries.length})</option>
                  {countries.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name} ({c.count})
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={rightSearch}
                  onChange={(e) => setRightSearch(e.target.value)}
                  placeholder="Search fighter / style..."
                  className="bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-orange-400"
                />
              </div>

              <div className="space-y-1 overflow-y-auto pr-1 flex-1">
                {filteredRightPool.map((p) => {
                  const isPicked = selectedRight.id === p.id
                  return (
                    <button
                      key={p.id}
                      onClick={() => handleSelectRight(p)}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-left transition ${
                        isPicked
                          ? 'bg-orange-500/25 border-orange-400 text-white shadow'
                          : 'bg-slate-900/70 border-white/10 text-slate-300 hover:border-white/25'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <BotAvatar p={p} mounted={mounted} sizeClass="w-7 h-7" priority={isPicked} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <FlagIcon url={p.flagUrl} code={p.countryCode} sizeClass="w-4 h-3" />
                            <span className="text-xs font-black truncate">{p.archetype.name}</span>
                          </div>
                          <div className="text-[10px] text-slate-400 truncate">
                            {p.countryName} · {getFighterStyle(p)}
                          </div>
                        </div>
                      </div>
                      <TierBadge tier={p.tier} compact />
                    </button>
                  )
                })}
              </div>
            </div>
          </div>

          <div className="text-center text-[11px] text-slate-400">
            <span className="text-white font-bold">Space</span> Launch ·{' '}
            <span className="text-white font-bold">B</span> Sandbox Menu ·{' '}
            <span className="text-white font-bold">K</span> Instant Scripted KO ·{' '}
            <span className="text-white font-bold">R</span> 1080p Rec ·{' '}
            <span className="text-white font-bold">V</span> 720p Vertical
          </div>
        </div>
      )}

      {/* PRE-FIGHT TALE OF THE TAPE */}
      {!hudHidden && !setupOpen && hud?.preFightVisible && (
        <div
          key={`pre_${hud.boutNumber}`}
          className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-slate-950/60 z-20 px-6"
        >
          <div className="mb-4 px-6 py-1.5 rounded-lg bg-slate-900/95 border-2 border-amber-500 text-center shadow-2xl">
            <span className="text-xs md:text-sm font-black tracking-[0.22em] text-amber-400 uppercase">
              WRC · {activeRoundBanner}
            </span>
          </div>

          <div className="w-full max-w-5xl grid grid-cols-[1fr_auto_1fr] items-center gap-4">
            <div className="wrc-anim-left flex items-center gap-4 bg-gradient-to-r from-sky-950/95 to-slate-950/95 border-2 border-sky-400 rounded-xl p-4 shadow-2xl">
              {mounted && hud.hero.portraitUrl && (
                <img
                  src={hud.hero.portraitUrl}
                  alt={hud.hero.name}
                  className="w-24 h-24 rounded-lg object-cover border-2 border-sky-300 shrink-0"
                />
              )}
              <div className="min-w-0">
                <div className="flex items-center gap-2 mb-1.5">
                  <FlagIcon url={hud.hero.flagUrl} code={hud.hero.countryCode} sizeClass="w-7 h-5" />
                  <TierBadge tier={hud.hero.tier} />
                </div>
                <div className="text-xl md:text-2xl font-black text-white truncate">
                  {hud.hero.codeName}
                </div>
                <div className="text-xs font-bold uppercase tracking-wider text-sky-300 truncate">
                  {hud.hero.countryName}
                </div>
                <div className="text-[11px] text-slate-300 mt-1">
                  {hud.hero.specialty} · HP {hud.hero.maxHp}
                </div>
              </div>
            </div>

            <div className="wrc-anim-vs w-16 h-16 md:w-20 md:h-20 bg-red-600 border-4 border-amber-400 flex items-center justify-center shadow-2xl mx-2">
              <span className="-rotate-45 text-2xl md:text-3xl font-black italic text-white">
                VS
              </span>
            </div>

            <div className="wrc-anim-right flex items-center justify-end gap-4 bg-gradient-to-l from-orange-950/95 to-slate-950/95 border-2 border-orange-500 rounded-xl p-4 text-right shadow-2xl">
              <div className="min-w-0">
                <div className="flex items-center justify-end gap-2 mb-1.5">
                  <TierBadge tier={hud.rival.tier} />
                  <FlagIcon
                    url={hud.rival.flagUrl}
                    code={hud.rival.countryCode}
                    sizeClass="w-7 h-5"
                  />
                </div>
                <div className="text-xl md:text-2xl font-black text-white truncate">
                  {hud.rival.codeName}
                </div>
                <div className="text-xs font-bold uppercase tracking-wider text-orange-300 truncate">
                  {hud.rival.countryName}
                </div>
                <div className="text-[11px] text-slate-300 mt-1">
                  HP {hud.rival.maxHp} · {hud.rival.specialty}
                </div>
              </div>
              {mounted && hud.rival.portraitUrl && (
                <img
                  src={hud.rival.portraitUrl}
                  alt={hud.rival.name}
                  className="w-24 h-24 rounded-lg object-cover border-2 border-orange-300 shrink-0"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* POST-FIGHT / CHAMPION WINNER CARD */}
      {!hudHidden && !setupOpen && hud?.postFightVisible && hud.postFightResult && (
        <div
          key={`post_${hud.boutNumber}_${isChampionScreen ? 'champ' : 'bout'}`}
          className={`${isChampionScreen ? '' : 'pointer-events-none'} absolute inset-0 flex items-center justify-center bg-slate-950/65 z-20 px-6`}
        >
          <div className="wrc-anim-result w-full max-w-3xl rounded-2xl overflow-hidden border-[3px] border-amber-500 bg-gradient-to-br from-slate-950 to-amber-950/95 shadow-2xl">
            <div className="bg-amber-500 py-2.5 px-4 text-center text-sm md:text-base font-black tracking-[0.2em] text-slate-950 uppercase">
              {isChampionScreen
                ? hud.postFightResult.roundLabel
                : `${activeRoundBanner} WINNER`}
            </div>

            <div className="p-6 flex items-center gap-6">
              {mounted && hud.postFightResult.winner.portraitUrl && (
                <img
                  src={hud.postFightResult.winner.portraitUrl}
                  alt={hud.postFightResult.winner.codeName}
                  className="w-28 h-28 md:w-32 md:h-32 rounded-xl object-cover border-[3px] border-amber-400 shrink-0"
                />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2.5 mb-1">
                  <FlagIcon
                    url={hud.postFightResult.winner.flagUrl}
                    code={hud.postFightResult.winner.countryCode}
                    sizeClass="w-8 h-6"
                  />
                  <TierBadge tier={hud.postFightResult.winner.tier} />
                </div>
                <div className="text-2xl md:text-4xl font-black text-white truncate">
                  {hud.postFightResult.winner.codeName}
                </div>
                <div className="text-sm font-bold text-emerald-400 mt-1.5 uppercase">
                  TIME: {formatClock(hud.postFightResult.boutDurationSec)}
                  {sandboxMode === 'exhibition' && seriesBestOf > 1
                    ? ` · FINAL SERIES: ${seriesScore.left}-${seriesScore.right}`
                    : ''}
                </div>
                <div className="text-xs text-slate-300 mt-1 uppercase">
                  DEFEATED: {hud.postFightResult.loser.codeName} (
                  {hud.postFightResult.loser.countryName})
                </div>

                {!isChampionScreen && sandboxMode === 'exhibition' && seriesBestOf > 1 && !seriesWinnerName && (
                  <div className="mt-2 text-xs font-black tracking-wider text-amber-300 uppercase">
                    AUTO-ADVANCING TO ROUND {seriesRoundNum + 1}...
                  </div>
                )}

                {isChampionScreen && (
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => {
                        setPlaying(false)
                        setSetupOpen(true)
                      }}
                      className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-xs font-black uppercase tracking-wider"
                    >
                      Back to Sandbox Setup
                    </button>
                    <button
                      onClick={startBoutFromSetup}
                      className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-black uppercase tracking-wider"
                    >
                      Rematch / New Run
                    </button>
                    {isRecording && (
                      <span className="text-[11px] font-bold text-amber-300 ml-1">
                        Finishing recording & auto-downloading...
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* LIVE TOP HUD & BOTTOM CONTROLS */}
      {!hudHidden && hud && (
        <>
          {!setupOpen && (
            <div className="pointer-events-none absolute top-2.5 left-4 right-4 flex items-start justify-between gap-2.5 z-10">
              <div className="w-[31%] max-w-[350px] bg-slate-950/80 backdrop-blur-sm border border-sky-400/35 rounded-lg px-2.5 py-1.5 flex items-center gap-2.5 shadow-lg">
                {mounted && hud.hero.portraitUrl && (
                  <img
                    src={hud.hero.portraitUrl}
                    alt={hud.hero.name}
                    className="w-11 h-11 rounded object-cover border border-sky-400/40 shrink-0"
                  />
                )}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1.5 text-[11px] uppercase tracking-wider leading-tight mb-1">
                    <div className="flex items-center gap-1 min-w-0">
                      <FlagIcon url={hud.hero.flagUrl} code={hud.hero.countryCode} sizeClass="w-4 h-3" />
                      <span className="font-black text-sky-300 truncate">{hud.hero.codeName}</span>
                      <TierBadge tier={hud.hero.tier} compact />
                    </div>
                    {sandboxMode === 'exhibition' && seriesBestOf > 1 && (
                      <span className="text-sky-300 shrink-0 text-[10px] font-black">
                        {seriesScore.left}/{winsNeeded}W
                      </span>
                    )}
                  </div>
                  <div className="w-full h-2 bg-slate-800/90 rounded-sm overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-sky-500 to-cyan-300 transition-all duration-100"
                      style={{ width: `${(hud.hero.hp / hud.hero.maxHp) * 100}%` }}
                    />
                  </div>
                  <div className="w-full h-1 bg-slate-900/90 rounded-sm overflow-hidden mt-1">
                    <div
                      className="h-full bg-amber-400 transition-all duration-75"
                      style={{ width: `${hud.hero.stamina}%` }}
                    />
                  </div>
                  <div className="mt-1 text-[9px] uppercase tracking-wider text-amber-300/95 truncate leading-none">
                    {hud.hero.countryName} · [{hud.hero.intent}] {hud.hero.mode.replace(/_/g, ' ')}
                  </div>
                </div>
              </div>

              <div className="flex flex-col items-center bg-slate-950/85 backdrop-blur-sm border border-amber-500/40 rounded-lg px-3.5 py-1.5 min-w-[210px] max-w-[300px] shadow-lg">
                <span className="text-[9px] uppercase tracking-widest text-amber-400 font-black leading-none">
                  WRC · {activeRoundBanner}
                </span>
                <span className="text-xl font-mono font-black leading-tight my-0.5">
                  {formatClock(hud.roundTime)}
                </span>
                <span className="text-[10px] font-bold text-white tracking-wide text-center truncate max-w-full leading-tight">
                  {hud.statusText}
                </span>
              </div>

              <div className="w-[31%] max-w-[350px] bg-slate-950/80 backdrop-blur-sm border border-orange-500/35 rounded-lg px-2.5 py-1.5 flex items-center justify-end gap-2.5 shadow-lg">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1.5 text-[11px] uppercase tracking-wider leading-tight mb-1">
                    {sandboxMode === 'exhibition' && seriesBestOf > 1 ? (
                      <span className="text-orange-300 shrink-0 text-[10px] font-black">
                        {seriesScore.right}/{winsNeeded}W
                      </span>
                    ) : (
                      <span />
                    )}
                    <div className="flex items-center gap-1 min-w-0 justify-end">
                      <TierBadge tier={hud.rival.tier} compact />
                      <span className="font-black text-orange-400 truncate">
                        {hud.rival.codeName}
                      </span>
                      <FlagIcon
                        url={hud.rival.flagUrl}
                        code={hud.rival.countryCode}
                        sizeClass="w-4 h-3"
                      />
                    </div>
                  </div>
                  <div className="w-full h-2 bg-slate-800/90 rounded-sm overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-l from-red-600 to-orange-400 transition-all duration-100 ml-auto"
                      style={{ width: `${(hud.rival.hp / hud.rival.maxHp) * 100}%` }}
                    />
                  </div>
                  <div className="w-full h-1 bg-slate-900/90 rounded-sm overflow-hidden mt-1">
                    <div
                      className="h-full bg-amber-400 transition-all duration-75 ml-auto"
                      style={{ width: `${hud.rival.stamina}%` }}
                    />
                  </div>
                  <div className="mt-1 text-right text-[9px] uppercase tracking-wider text-amber-300/95 truncate leading-none">
                    {hud.rival.mode.replace(/_/g, ' ')} [{hud.rival.intent}] ·{' '}
                    {hud.rival.countryName}
                  </div>
                </div>
                {mounted && hud.rival.portraitUrl && (
                  <img
                    src={hud.rival.portraitUrl}
                    alt={hud.rival.name}
                    className="w-11 h-11 rounded object-cover border border-orange-500/40 shrink-0"
                  />
                )}
              </div>
            </div>
          )}

          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex flex-wrap items-center justify-center gap-1.5 bg-slate-950/85 backdrop-blur-sm border border-white/15 rounded-xl px-2.5 py-1.5 max-w-[96vw] z-10">
            <button
              onClick={() => setPlaying((p) => !p)}
              className={`px-3 py-1 rounded-md text-xs font-bold ${
                playing ? 'bg-red-600' : 'bg-emerald-600'
              }`}
            >
              {playing ? 'Pause' : 'Play'}
            </button>
            <button
              onClick={() =>
                setSetupOpen((prev) => {
                  const next = !prev
                  if (next) setPlaying(false)
                  return next
                })
              }
              className="px-2.5 py-1 rounded-md text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/50"
            >
              Sandbox Setup (B)
            </button>

            <button
              onClick={() =>
                setWinnerScript((prev) => {
                  const next = prev === 'fair' ? 'left' : prev === 'left' ? 'right' : 'fair'
                  persistCurrentSession({ script: next })
                  return next
                })
              }
              className={`px-2.5 py-1 rounded-md text-xs font-bold border ${
                winnerScript === 'left'
                  ? 'bg-sky-500/25 text-sky-300 border-sky-400'
                  : winnerScript === 'right'
                    ? 'bg-orange-500/25 text-orange-300 border-orange-400'
                    : 'bg-slate-800 text-slate-300 border-white/15'
              }`}
            >
              Outcome:{' '}
              {winnerScript === 'fair'
                ? 'Fair AI'
                : winnerScript === 'left'
                  ? 'Blue Favored'
                  : 'Red Favored'}
            </button>

            {!setupOpen && !isChampionScreen && (
              <button
                onClick={triggerInstantScriptedKO}
                className="px-2.5 py-1 rounded-md text-xs font-black bg-amber-500 text-black"
                title="Trigger immediate KO for the favored fighter (K)"
              >
                Finish KO (K)
              </button>
            )}

            <button
              onClick={() =>
                setEnvKey((prev) => ENV_ORDER[(ENV_ORDER.indexOf(prev) + 1) % ENV_ORDER.length])
              }
              className="px-2.5 py-1 rounded-md text-xs font-bold bg-slate-800 text-sky-400 border border-sky-600/50"
            >
              Env: {ENV_PRESETS[envKey].label} (E)
            </button>
            <button
              onClick={() => startRecordingWithPreset('1080p_landscape')}
              className={`px-2.5 py-1 rounded-md text-xs font-bold border ${
                isRecording ? 'bg-red-600 border-red-300' : 'bg-slate-900 border-red-500/60'
              }`}
            >
              {isRecording ? `Stop (${formatClock(recSeconds)})` : 'Rec 1080p (R)'}
            </button>
            {!isRecording && (
              <button
                onClick={() => startRecordingWithPreset('720p_vertical')}
                className="px-2.5 py-1 rounded-md text-xs font-bold border bg-slate-900 text-pink-300 border-pink-500/60"
              >
                TikTok 720p (V)
              </button>
            )}
            <button
              onClick={() => setPlaybackSpeed((s) => (s < 0.8 ? 1 : 0.25))}
              className="px-2.5 py-1 rounded-md text-xs font-bold bg-slate-800 text-amber-300"
            >
              {playbackSpeed < 0.8 ? '0.25x' : '1.0x'} (S)
            </button>
            <button
              onClick={() => {
                if (!audioUnlocked && audioEnabled) return
                setAudioEnabled((a) => !a)
              }}
              className="px-2.5 py-1 rounded-md text-xs font-bold bg-slate-800 text-sky-300"
            >
              {audioEnabled ? (audioUnlocked ? 'SFX On' : 'Click SFX') : 'SFX Off'}
            </button>
            <div className="w-px h-4 bg-white/20 mx-1" />
            {CAMERA_OPTIONS.map((cam) => (
              <button
                key={cam.id}
                onClick={() => setCameraMode(cam.id)}
                className={`px-2 py-1 rounded-md text-xs font-bold ${
                  cameraMode === cam.id ? 'bg-red-600 text-white' : 'bg-slate-800 text-slate-300'
                }`}
              >
                [{cam.keyHint}] {cam.label}
              </button>
            ))}
            <button
              onClick={() => setHudHidden(true)}
              className="px-2.5 py-1 rounded-md text-xs font-bold bg-slate-200 text-black"
            >
              Hide (H)
            </button>
          </div>
        </>
      )}
    </div>
  )
}