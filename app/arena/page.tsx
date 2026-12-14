'use client'

import { useEffect, useRef, useState } from 'react'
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
import { FightEngine, HudSnapshot } from '../../boxing/fightEngine'
import { RecordingPreset } from '../../boxing/arenaRecorder'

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
    description: 'Top-tier global championship featuring promoted Premier fighters across 193 nations.',
  },
  {
    id: 'continental_qualifiers_32',
    shortLabel: 'Continental Qualifiers',
    fightersCount: '32 Qualifiers',
    description: 'Mid-tier nations battling for 2-win streaks to earn promotion to WRC Premier.',
  },
  {
    id: 'junior_stage_32',
    shortLabel: 'Junior / Challenger',
    fightersCount: '32 Juniors',
    description: 'Rookie & relegated bots fighting to climb back into Continental Qualifiers.',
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
    description: 'Winner stays in the cage as challengers from 100 nations step up one by one.',
  },
]

const TIER_STYLES: Record<LeagueTier, { cls: string; label: string }> = {
  premier: { cls: 'bg-amber-500/25 text-amber-300 border-amber-400/50', label: 'PREMIER' },
  qualifier: { cls: 'bg-sky-500/25 text-sky-300 border-sky-400/50', label: 'QUALIFIER' },
  junior: { cls: 'bg-emerald-500/25 text-emerald-300 border-emerald-400/50', label: 'JUNIOR' },
}

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

function createRandomFighterPair(pool: Participant[]): [Participant, Participant] {
  const source = pool.length >= 2 ? pool : PARTICIPANTS
  const firstIdx = Math.floor(Math.random() * source.length)
  let secondIdx = Math.floor(Math.random() * (source.length - 1))
  if (secondIdx >= firstIdx) secondIdx += 1
  return [source[firstIdx], source[secondIdx]]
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
}: {
  p: Participant
  mounted: boolean
  sizeClass: string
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
      true
    )
    if (immediate) setSrc(immediate)
    return () => {
      active = false
    }
  }, [p, mounted])

  if (src) {
    return (
      <img
        src={src}
        alt={p.archetype.name}
        className={`${sizeClass} rounded object-cover shrink-0 border border-white/15`}
      />
    )
  }
  return (
    <img
      src={p.flagUrl}
      alt={p.countryCode}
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

export default function WrcArenaPage() {
  const mountRef = useRef<HTMLDivElement>(null)
  const impactFlashRef = useRef<HTMLDivElement>(null)
  const engineRef = useRef<FightEngine | null>(null)

  const [mounted, setMounted] = useState(false)
  const [setupOpen, setSetupOpen] = useState(true)
  const [standingsTab, setStandingsTab] = useState<'nations' | 'fighters'>('nations')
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
  const [randomSeed, setRandomSeed] = useState(0)

  const setupOpenRef = useRef(setupOpen)
  setupOpenRef.current = setupOpen
  const formatKeyRef = useRef(formatKey)
  formatKeyRef.current = formatKey

  useEffect(() => {
    setMounted(true)
  }, [])

  const applyRandomPairingToEngine = (engine: FightEngine | null) => {
    if (!engine) return
    const shuffled = shuffleArray(PARTICIPANTS)
    const [fighterA, fighterB] = createRandomFighterPair(shuffled)

    const maybeEngine = engine as unknown as {
      setRoster?: (list: Participant[]) => void
      setMatchup?: (a: Participant, b: Participant) => void
      setFighters?: (a: Participant, b: Participant) => void
      resetTournament?: (list?: Participant[]) => void
    }

    if (typeof maybeEngine.setRoster === 'function') {
      maybeEngine.setRoster(shuffled)
    }
    if (typeof maybeEngine.setMatchup === 'function') {
      maybeEngine.setMatchup(fighterA, fighterB)
    } else if (typeof maybeEngine.setFighters === 'function') {
      maybeEngine.setFighters(fighterA, fighterB)
    } else if (typeof maybeEngine.resetTournament === 'function') {
      maybeEngine.resetTournament(shuffled)
    }
  }

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return

    const engine = new FightEngine(mount, formatKeyRef.current, envKey, {
      onHudSync: (snap) => setHud(snap),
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
    applyRandomPairingToEngine(engine)

    return () => {
      engine.dispose()
      engineRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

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

  const randomizeMatchup = () => {
    setRandomSeed((s) => s + 1)
    engineRef.current?.setTournamentFormat(formatKeyRef.current)
    applyRandomPairingToEngine(engineRef.current)
  }

  const selectTournamentFormat = (next: TournamentFormat) => {
    formatKeyRef.current = next
    setFormatKey(next)
    setSetupOpen(true)
    setPlaying(false)
    setRandomSeed((s) => s + 1)
    engineRef.current?.setTournamentFormat(next)
    applyRandomPairingToEngine(engineRef.current)
  }

  const cycleTournamentFormat = () => {
    const cur = formatKeyRef.current
    const next = FORMAT_CYCLE[(FORMAT_CYCLE.indexOf(cur) + 1) % FORMAT_CYCLE.length]
    selectTournamentFormat(next)
  }

  const startBoutFromSetup = () => {
    setSetupOpen(false)
    setPlaying(true)
  }

  const startRecordingWithPreset = (preset?: RecordingPreset) => {
    const recorderHost = engineRef.current as unknown as {
      toggleRecording?: (p?: RecordingPreset) => void
    } | null
    recorderHost?.toggleRecording?.(preset)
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
  }, [])

  const formatClock = (sec: number) =>
    `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`

  const leftSlots = hud ? hud.bracketSlots.filter((s) => s.side === 'left') : []
  const rightSlots = hud ? hud.bracketSlots.filter((s) => s.side === 'right') : []
  const finalSlots = hud ? hud.bracketSlots.filter((s) => s.side === 'final') : []
  const topStandings = hud
    ? hud.standings.filter((r) => r.wins > 0 || r.losses > 0).slice(0, 12)
    : []
  const topCountries = hud
    ? hud.countryStandings.filter((c) => c.wins > 0 || c.losses > 0).slice(0, 12)
    : []

  return (
    <div
      data-matchup-seed={randomSeed}
      className="fixed inset-0 z-[9999] w-screen h-[100dvh] bg-black overflow-hidden font-sans select-none text-white"
    >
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

      {/* SETUP / BRACKET OVERLAY */}
      {!hudHidden && setupOpen && hud && (
        <div className="absolute inset-0 z-30 bg-slate-950/95 p-4 md:p-6 flex flex-col justify-between overflow-y-auto">
          <div className="space-y-3 pb-3 border-b border-white/15">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-black tracking-[0.22em] text-amber-400 uppercase">
                  WRC · WORLD ROBOT CHAMPIONSHIP · 193 NATIONS · {hud.clipCount} MIXAMO MOVES
                </div>
                <div className="text-sm text-slate-300 mt-0.5">
                  Randomized matchups across national squads with live Premier / Qualifier / Junior tiers.
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={randomizeMatchup}
                  className="px-3 py-2 rounded-lg text-xs font-black bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-400/50"
                >
                  Randomize Pairings
                </button>
                <button
                  onClick={reloadClips}
                  className="px-3 py-2 rounded-lg text-xs font-black bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-400/50"
                >
                  {reloadStatus ?? `Reload Clips (${hud.clipCount})`}
                </button>
                <button
                  onClick={startBoutFromSetup}
                  className="px-5 py-2 rounded-lg text-xs font-black bg-emerald-500 hover:bg-emerald-400 text-black uppercase tracking-wider shadow-lg"
                >
                  Start Bout (Space)
                </button>
              </div>
            </div>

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
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.1fr_1fr_0.9fr] gap-4 my-4 flex-1 min-h-0">
            <div className="bg-black/40 border border-sky-400/25 rounded-xl p-3 flex flex-col min-h-0">
              <div className="text-[10px] font-black uppercase tracking-widest text-sky-400 mb-2">
                LEFT CONFERENCE ({leftSlots.length})
              </div>
              <div className="space-y-2 overflow-y-auto pr-1 flex-1">
                {leftSlots.length > 0 ? (
                  leftSlots.map((slot) => (
                    <BracketMatchBox
                      key={slot.id}
                      slot={slot}
                      mounted={mounted}
                      highlightHeroId={hud.hero.id}
                      highlightRivalId={hud.rival.id}
                    />
                  ))
                ) : (
                  <div className="text-xs text-slate-500 py-6 text-center">ADVANCING TO FINALS</div>
                )}
              </div>
            </div>

            <div className="bg-gradient-to-b from-amber-950/35 via-slate-900/80 to-slate-950/90 border border-amber-400/40 rounded-xl p-4 flex flex-col justify-center items-center text-center">
              <div className="text-[10px] font-black uppercase tracking-[0.25em] text-amber-400">
                {finalSlots.length > 0 ? 'WRC CHAMPIONSHIP FINALE' : `STAGED BOUT #${hud.boutNumber}`}
              </div>
              <div className="text-xs text-slate-300 mt-0.5 mb-3">{hud.roundLabel}</div>

              <div className="w-full grid grid-cols-[1fr_auto_1fr] items-center gap-2.5">
                <div className="flex flex-col items-center bg-sky-950/40 border border-sky-400/35 rounded-xl p-3">
                  {mounted && hud.hero.portraitUrl && (
                    <img
                      src={hud.hero.portraitUrl}
                      alt={hud.hero.name}
                      className="w-16 h-16 mb-2 rounded object-cover border border-sky-400/40"
                    />
                  )}
                  <div className="flex items-center gap-1.5 mb-1">
                    <FlagIcon url={hud.hero.flagUrl} code={hud.hero.countryCode} />
                    <TierBadge tier={hud.hero.tier} compact />
                  </div>
                  <div className="text-sm font-black text-white truncate max-w-full">
                    {hud.hero.codeName}
                  </div>
                  <div className="text-[10px] text-slate-300 truncate max-w-full">
                    {hud.hero.countryName}
                  </div>
                  <div className="text-[10px] text-sky-300 uppercase truncate max-w-full">
                    {hud.hero.specialty}
                  </div>
                </div>

                <div className="text-2xl font-black italic text-amber-400 px-1">VS</div>

                <div className="flex flex-col items-center bg-orange-950/40 border border-orange-500/35 rounded-xl p-3">
                  {mounted && hud.rival.portraitUrl && (
                    <img
                      src={hud.rival.portraitUrl}
                      alt={hud.rival.name}
                      className="w-16 h-16 mb-2 rounded object-cover border border-orange-500/40"
                    />
                  )}
                  <div className="flex items-center gap-1.5 mb-1">
                    <FlagIcon url={hud.rival.flagUrl} code={hud.rival.countryCode} />
                    <TierBadge tier={hud.rival.tier} compact />
                  </div>
                  <div className="text-sm font-black text-white truncate max-w-full">
                    {hud.rival.codeName}
                  </div>
                  <div className="text-[10px] text-slate-300 truncate max-w-full">
                    {hud.rival.countryName}
                  </div>
                  <div className="text-[10px] text-orange-400 uppercase truncate max-w-full">
                    {hud.rival.specialty}
                  </div>
                </div>
              </div>

              <div className="mt-3 text-[11px] text-slate-300">{hud.upNextText}</div>
            </div>

            <div className="bg-black/40 border border-orange-500/25 rounded-xl p-3 flex flex-col min-h-0">
              <div className="text-[10px] font-black uppercase tracking-widest text-orange-400 mb-2 text-right">
                RIGHT CONFERENCE ({rightSlots.length})
              </div>
              <div className="space-y-2 overflow-y-auto pr-1 flex-1">
                {rightSlots.length > 0 ? (
                  rightSlots.map((slot) => (
                    <BracketMatchBox
                      key={slot.id}
                      slot={slot}
                      mounted={mounted}
                      highlightHeroId={hud.hero.id}
                      highlightRivalId={hud.rival.id}
                    />
                  ))
                ) : (
                  <div className="text-xs text-slate-500 py-6 text-center">ADVANCING TO FINALS</div>
                )}
              </div>
            </div>

            <div className="bg-black/50 border border-white/15 rounded-xl p-3 flex flex-col min-h-0">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-[10px] font-black uppercase tracking-widest text-amber-400">
                  STANDINGS
                </span>
                <div className="flex rounded bg-white/5 p-0.5 text-[9px] font-bold">
                  <button
                    onClick={() => setStandingsTab('nations')}
                    className={`px-2 py-0.5 rounded ${
                      standingsTab === 'nations' ? 'bg-amber-500 text-black' : 'text-slate-300'
                    }`}
                  >
                    Nations
                  </button>
                  <button
                    onClick={() => setStandingsTab('fighters')}
                    className={`px-2 py-0.5 rounded ${
                      standingsTab === 'fighters' ? 'bg-amber-500 text-black' : 'text-slate-300'
                    }`}
                  >
                    Fighters
                  </button>
                </div>
              </div>

              <div className="space-y-1.5 overflow-y-auto flex-1 pr-1">
                {standingsTab === 'nations' ? (
                  topCountries.length > 0 ? (
                    topCountries.map((c, idx) => (
                      <div
                        key={c.countryCode}
                        className="flex items-center justify-between text-[11px] bg-white/5 rounded px-2 py-1"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-slate-400 text-[10px]">#{idx + 1}</span>
                          <FlagIcon url={c.flagUrl} code={c.countryCode} sizeClass="w-4 h-3" />
                          <span className="truncate font-semibold text-slate-200">
                            {c.countryName}
                          </span>
                        </div>
                        <span className="text-[10px] font-mono text-emerald-300 shrink-0 ml-2">
                          {c.wins}W-{c.losses}L
                        </span>
                      </div>
                    ))
                  ) : (
                    <div className="text-xs text-slate-500 py-4 text-center">
                      NO BOUTS COMPLETED YET
                    </div>
                  )
                ) : topStandings.length > 0 ? (
                  topStandings.map((row, idx) => (
                    <div
                      key={row.id}
                      className="flex items-center justify-between text-[11px] bg-white/5 rounded px-2 py-1"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-slate-400 text-[10px]">#{idx + 1}</span>
                        <FlagIcon url={row.flagUrl} code={row.countryCode} sizeClass="w-4 h-3" />
                        <span className="truncate font-semibold text-slate-200">
                          {row.codeName}
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-emerald-300 shrink-0 ml-2">
                        {row.wins}W-{row.losses}L
                      </span>
                    </div>
                  ))
                ) : (
                  <div className="text-xs text-slate-500 py-4 text-center">
                    NO BOUTS COMPLETED YET
                  </div>
                )}

                {hud.history.length > 0 && (
                  <div className="pt-2 mt-2 border-t border-white/10 space-y-1">
                    <div className="text-[9px] font-bold uppercase tracking-widest text-slate-400">
                      RECENT RESULTS
                    </div>
                    {hud.history.slice(0, 6).map((h) => (
                      <div key={h.boutNumber} className="text-[10px] text-slate-300 truncate">
                        <span className="text-emerald-400 font-bold">{h.winnerName}</span> KO{' '}
                        <span className="text-slate-500">{h.loserName}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="text-center text-[11px] text-slate-400">
            Press <span className="text-white font-bold">T</span> to cycle format ·{' '}
            <span className="text-white font-bold">Space</span> to start ·{' '}
            <span className="text-white font-bold">B</span> for setup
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
              WRC · {hud.formatLabel} · {hud.roundLabel} · BOUT #{hud.boutNumber}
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
                  {hud.hero.specialty} · HP {hud.hero.maxHp} · STK {hud.hero.streak}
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
                  <FlagIcon url={hud.rival.flagUrl} code={hud.rival.countryCode} sizeClass="w-7 h-5" />
                </div>
                <div className="text-xl md:text-2xl font-black text-white truncate">
                  {hud.rival.codeName}
                </div>
                <div className="text-xs font-bold uppercase tracking-wider text-orange-300 truncate">
                  {hud.rival.countryName}
                </div>
                <div className="text-[11px] text-slate-300 mt-1">
                  STK {hud.rival.streak} · HP {hud.rival.maxHp} · {hud.rival.specialty}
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

          <div className="mt-4 px-5 py-1.5 rounded-lg bg-slate-950/95 border border-sky-400/40 text-xs font-bold tracking-wider text-sky-300 uppercase">
            {hud.upNextText}
          </div>
        </div>
      )}

      {/* POST-FIGHT WINNER CARD */}
      {!hudHidden && !setupOpen && hud?.postFightVisible && hud.postFightResult && (
        <div
          key={`post_${hud.boutNumber}`}
          className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-950/65 z-20 px-6"
        >
          <div className="wrc-anim-result w-full max-w-3xl rounded-2xl overflow-hidden border-[3px] border-amber-500 bg-gradient-to-br from-slate-950 to-amber-950/95 shadow-2xl">
            <div className="bg-amber-500 py-2 px-4 text-center text-sm md:text-base font-black tracking-[0.2em] text-slate-950 uppercase">
              {hud.postFightResult.roundLabel} WINNER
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
                  <span className="text-xs font-black tracking-widest text-amber-400 uppercase">
                    {hud.postFightResult.roundLabel} WINNER
                  </span>
                  <TierBadge tier={hud.postFightResult.winner.tier} />
                </div>
                <div className="text-2xl md:text-4xl font-black text-white truncate">
                  {hud.postFightResult.winner.codeName}
                </div>
                <div className="text-sm font-bold text-emerald-400 mt-1.5 uppercase">
                  TIME: {formatClock(hud.postFightResult.boutDurationSec)}
                </div>
                <div className="text-xs text-slate-300 mt-1 uppercase">
                  DEFEATED: {hud.postFightResult.loser.codeName} (
                  {hud.postFightResult.loser.countryName}) · NEW STREAK:{' '}
                  {hud.postFightResult.winner.streak}
                </div>
              </div>
            </div>

            {hud.postFightResult.tierEvent && (
              <div className="mx-6 mb-5 py-2 px-4 rounded-lg bg-amber-500/20 border border-amber-400/60 text-center text-xs font-black tracking-widest text-amber-200 uppercase">
                {hud.postFightResult.tierEvent}
              </div>
            )}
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
                    <span className="text-slate-300 shrink-0 text-[9px] font-bold">
                      STK {hud.hero.streak}
                    </span>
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
                  WRC · {hud.roundLabel} · BOUT #{hud.boutNumber}
                </span>
                <span className="text-xl font-mono font-black leading-tight my-0.5">
                  {formatClock(hud.roundTime)}
                </span>
                <span className="text-[10px] font-bold text-white tracking-wide text-center truncate max-w-full leading-tight">
                  {hud.statusText}
                </span>
                {hud.lastTierEvent && (
                  <span className="mt-1 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-[8px] font-black text-amber-300 uppercase truncate max-w-full">
                    {hud.lastTierEvent}
                  </span>
                )}
                <span className="mt-1 text-[9px] uppercase tracking-wider text-sky-300 text-center truncate max-w-full leading-tight">
                  {hud.upNextText} · {hud.remainingCount} BOTS IN POOL
                </span>
              </div>

              <div className="w-[31%] max-w-[350px] bg-slate-950/80 backdrop-blur-sm border border-orange-500/35 rounded-lg px-2.5 py-1.5 flex items-center justify-end gap-2.5 shadow-lg">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1.5 text-[11px] uppercase tracking-wider leading-tight mb-1">
                    <span className="text-slate-300 shrink-0 text-[9px] font-bold">
                      STK {hud.rival.streak}
                    </span>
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

          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex flex-wrap items-center justify-center gap-1.5 bg-slate-950/85 backdrop-blur-sm border border-white/15 rounded-xl px-2.5 py-1.5 max-w-[95vw] z-10">
            <button
              onClick={() => setPlaying((p) => !p)}
              className={`px-3 py-1 rounded-md text-xs font-bold ${
                playing ? 'bg-red-600' : 'bg-emerald-600'
              }`}
            >
              {playing ? 'Pause' : 'Play'}
            </button>
            <button
              onClick={reloadClips}
              className="px-2.5 py-1 rounded-md text-xs font-black bg-amber-500 text-black"
            >
              {reloadStatus ?? `Reload (${hud.clipCount})`}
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
              Bracket (B)
            </button>
            <button
              onClick={cycleTournamentFormat}
              className="px-2.5 py-1 rounded-md text-xs font-bold bg-amber-500/20 text-amber-300 border border-amber-500/50"
            >
              {hud.formatLabel} (T)
            </button>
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
                isRecording
                  ? 'bg-red-600 border-red-300'
                  : 'bg-slate-900 border-red-500/60'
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
                  cameraMode === cam.id
                    ? 'bg-red-600 text-white'
                    : 'bg-slate-800 text-slate-300'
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