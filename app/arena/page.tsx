'use client'

import { useEffect, useRef, useState } from 'react'
import { Participant } from '../../boxing/characters'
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

const FORMAT_CYCLE: TournamentFormat[] = [
  'bracket_8',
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
  { id: 'bracket_4', shortLabel: '4-Bot Final Four', fightersCount: '4 Bots', description: 'Fast 2-round single elimination straight to the URC Grand Final.' },
  { id: 'bracket_8', shortLabel: '8-Bot Quarterfinals', fightersCount: '8 Bots', description: 'Default URC bracket: Quarterfinals, Semifinals, and Grand Final.' },
  { id: 'bracket_16', shortLabel: '16-Bot Sweet 16', fightersCount: '16 Bots', description: 'Four knockout rounds from Round of 16 to the URC title.' },
  { id: 'bracket_64', shortLabel: '64-Bot Bracket', fightersCount: '64 Bots', description: 'Full 6-round championship tree from Round of 64 to the belt.' },
  { id: 'survival_100', shortLabel: '100-Bot Survival', fightersCount: '100 Bots', description: '72-bot play-in + 28 byes feeding into the 64-bot knockout bracket.' },
  { id: 'gauntlet_100', shortLabel: '100-Bot Gauntlet', fightersCount: '100 Bots', description: 'Winner stays in the cage as challengers step up one by one.' },
]

function BotAvatar({ p, mounted, sizeClass }: { p: Participant; mounted: boolean; sizeClass: string }) {
  const src = mounted ? getBotPortrait(p) : ''
  if (src) {
    return <img src={src} alt={p.archetype.name} className={`${sizeClass} rounded object-cover shrink-0 border border-white/15`} />
  }
  return (
    <div className={`${sizeClass} rounded shrink-0 border border-white/15 bg-slate-800 flex items-center justify-center text-[9px] font-black text-amber-400`}>
      {p.archetype.name.slice(0, 3)}
    </div>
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
    const isFightingNow = slot.isActive || p.id === highlightHeroId || p.id === highlightRivalId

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
          <span className="truncate">{p.archetype.name}</span>
        </div>
        <span className="text-[9px] font-black uppercase shrink-0">
          {isWon ? 'ADV' : isLost ? 'KO' : side === 'A' ? 'L' : 'R'}
        </span>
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

export default function UrcArenaPage() {
  const mountRef = useRef<HTMLDivElement>(null)
  const impactFlashRef = useRef<HTMLDivElement>(null)
  const engineRef = useRef<FightEngine | null>(null)

  const [mounted, setMounted] = useState(false)
  const [setupOpen, setSetupOpen] = useState(true)
  const [playing, setPlaying] = useState(false)
  const [hudHidden, setHudHidden] = useState(false)
  const [audioEnabled, setAudioEnabled] = useState(true)
  const [audioUnlocked, setAudioUnlocked] = useState(false)
  const [playbackSpeed, setPlaybackSpeed] = useState(1)
  const [cameraMode, setCameraMode] = useState<CameraMode>('free')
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

  useEffect(() => {
    setMounted(true)
  }, [])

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
    engineRef.current = engine

    return () => {
      engine.dispose()
      engineRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => { engineRef.current?.setPlaying(playing) }, [playing])
  useEffect(() => { engineRef.current?.setSetupOpen(setupOpen) }, [setupOpen])
  useEffect(() => { engineRef.current?.setAudioEnabled(audioEnabled) }, [audioEnabled])
  useEffect(() => { engineRef.current?.setPlaybackSpeed(playbackSpeed) }, [playbackSpeed])
  useEffect(() => { engineRef.current?.setCameraMode(cameraMode) }, [cameraMode])
  useEffect(() => { engineRef.current?.setEnvironment(envKey) }, [envKey])

  const selectTournamentFormat = (next: TournamentFormat) => {
    formatKeyRef.current = next
    setFormatKey(next)
    setSetupOpen(true)
    setPlaying(false)
    engineRef.current?.setTournamentFormat(next)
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
      if (e.code === 'KeyE') setEnvKey((prev) => ENV_ORDER[(ENV_ORDER.indexOf(prev) + 1) % ENV_ORDER.length])
      if (e.code === 'KeyT') cycleTournamentFormat()
      if (e.code === 'KeyR') engineRef.current?.toggleRecording()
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
  const topStandings = hud ? hud.standings.filter((r) => r.wins > 0 || r.losses > 0).slice(0, 12) : []

  return (
    <div className="fixed inset-0 z-[9999] w-screen h-[100dvh] bg-black overflow-hidden font-sans select-none text-white">
      <div
        ref={mountRef}
        className="w-full h-full"
        style={{ cursor: cameraMode === 'free' ? 'grab' : 'default' }}
      />

      <div
        ref={impactFlashRef}
        className="pointer-events-none absolute inset-0"
        style={{
          background: 'radial-gradient(circle at center, transparent 42%, rgba(234, 88, 12, 0.72) 100%)',
          opacity: 0,
        }}
      />

      {!hudHidden && setupOpen && hud && (
        <div className="absolute inset-0 z-30 bg-slate-950/90 backdrop-blur-md p-4 md:p-6 flex flex-col justify-between overflow-y-auto">
          <div className="space-y-3 pb-3 border-b border-white/15">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-black tracking-[0.22em] text-amber-400 uppercase">
                  URC · ULTIMATE ROBOT CHAMPIONSHIP · {hud.clipCount} MIXAMO MOVES LOADED
                </div>
                <div className="text-sm text-slate-300 mt-0.5">
                  Reactive AI active: windup reads, mirrored blocks, whiff punishes, and ring circling.
                </div>
              </div>
              <div className="flex items-center gap-2">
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
                      <span className="text-[10px] font-bold text-amber-300 shrink-0">{choice.fightersCount}</span>
                    </div>
                    <div className="text-[10px] text-slate-400 mt-1 line-clamp-2">{choice.description}</div>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.1fr_1fr_0.85fr] gap-4 my-4 flex-1 min-h-0">
            <div className="bg-black/40 border border-sky-400/25 rounded-xl p-3 flex flex-col min-h-0">
              <div className="text-[10px] font-black uppercase tracking-widest text-sky-400 mb-2">
                LEFT CONFERENCE ({leftSlots.length})
              </div>
              <div className="space-y-2 overflow-y-auto pr-1 flex-1">
                {leftSlots.length > 0 ? (
                  leftSlots.map((slot) => (
                    <BracketMatchBox key={slot.id} slot={slot} mounted={mounted} highlightHeroId={hud.hero.id} highlightRivalId={hud.rival.id} />
                  ))
                ) : (
                  <div className="text-xs text-slate-500 py-6 text-center">ADVANCING TO FINALS</div>
                )}
              </div>
            </div>

            <div className="bg-gradient-to-b from-amber-950/35 via-slate-900/80 to-slate-950/90 border border-amber-400/40 rounded-xl p-4 flex flex-col justify-center items-center text-center">
              <div className="text-[10px] font-black uppercase tracking-[0.25em] text-amber-400">
                {finalSlots.length > 0 ? 'URC CHAMPIONSHIP FINALE' : `STAGED BOUT #${hud.boutNumber}`}
              </div>
              <div className="text-xs text-slate-300 mt-0.5 mb-3">{hud.roundLabel}</div>

              <div className="w-full grid grid-cols-[1fr_auto_1fr] items-center gap-2.5">
                <div className="flex flex-col items-center bg-sky-950/40 border border-sky-400/35 rounded-xl p-3">
                  {mounted && hud.hero.portraitUrl && (
                    <img src={hud.hero.portraitUrl} alt={hud.hero.name} className="w-16 h-16 mb-2 rounded object-cover border border-sky-400/40" />
                  )}
                  <div className="text-sm font-black text-white truncate max-w-full">{hud.hero.codeName}</div>
                  <div className="text-[10px] text-sky-300 uppercase truncate max-w-full">{hud.hero.specialty}</div>
                </div>

                <div className="text-2xl font-black italic text-amber-400 px-1">VS</div>

                <div className="flex flex-col items-center bg-orange-950/40 border border-orange-500/35 rounded-xl p-3">
                  {mounted && hud.rival.portraitUrl && (
                    <img src={hud.rival.portraitUrl} alt={hud.rival.name} className="w-16 h-16 mb-2 rounded object-cover border border-orange-500/40" />
                  )}
                  <div className="text-sm font-black text-white truncate max-w-full">{hud.rival.codeName}</div>
                  <div className="text-[10px] text-orange-400 uppercase truncate max-w-full">{hud.rival.specialty}</div>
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
                    <BracketMatchBox key={slot.id} slot={slot} mounted={mounted} highlightHeroId={hud.hero.id} highlightRivalId={hud.rival.id} />
                  ))
                ) : (
                  <div className="text-xs text-slate-500 py-6 text-center">ADVANCING TO FINALS</div>
                )}
              </div>
            </div>

            <div className="bg-black/50 border border-white/15 rounded-xl p-3 flex flex-col min-h-0">
              <div className="text-[10px] font-black uppercase tracking-widest text-amber-400 mb-2">URC STANDINGS & KOs</div>
              <div className="space-y-1.5 overflow-y-auto flex-1 pr-1">
                {topStandings.length > 0 ? (
                  topStandings.map((row, idx) => (
                    <div key={row.id} className="flex items-center justify-between text-[11px] bg-white/5 rounded px-2 py-1">
                      <span className="truncate font-semibold text-slate-200">#{idx + 1} {row.codeName}</span>
                      <span className="text-[10px] font-mono text-emerald-300 shrink-0 ml-2">
                        {row.wins}W-{row.losses}L · {row.kos}KO
                      </span>
                    </div>
                  ))
                ) : (
                  <div className="text-xs text-slate-500 py-4 text-center">NO BOUTS COMPLETED YET</div>
                )}

                {hud.history.length > 0 && (
                  <div className="pt-2 mt-2 border-t border-white/10 space-y-1">
                    <div className="text-[9px] font-bold uppercase tracking-widest text-slate-400">RECENT RESULTS</div>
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

      {!hudHidden && !setupOpen && hud?.preFightVisible && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/45 backdrop-blur-[2px] z-20 px-4">
          <div className="w-full max-w-3xl bg-slate-950/90 border border-amber-500/40 rounded-2xl p-6 shadow-2xl">
            <div className="text-center mb-4">
              <div className="text-[11px] font-bold tracking-[0.25em] text-amber-400 uppercase">
                URC · {hud.formatLabel} · {hud.roundLabel}
              </div>
              <div className="text-xs text-slate-400 mt-0.5">BOUT #{hud.boutNumber} · FIGHTERS ENTERING CAGE</div>
            </div>

            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4">
              <div className="flex items-center gap-3.5 bg-sky-950/35 border border-sky-400/30 rounded-xl p-3">
                {mounted && hud.hero.portraitUrl && (
                  <img src={hud.hero.portraitUrl} alt={hud.hero.name} className="w-20 h-20 rounded-lg object-cover border border-sky-400/40 shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="text-[10px] font-bold uppercase tracking-widest text-sky-400">CORNER A · STREAK {hud.hero.streak}</div>
                  <div className="text-lg font-black text-white truncate">{hud.hero.codeName}</div>
                  <div className="text-[11px] text-slate-300 truncate">{hud.hero.specialty}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">HP {hud.hero.maxHp}</div>
                </div>
              </div>

              <span className="text-3xl font-black italic tracking-tighter text-amber-400 px-2">VS</span>

              <div className="flex items-center justify-end gap-3.5 bg-orange-950/35 border border-orange-500/30 rounded-xl p-3 text-right">
                <div className="min-w-0">
                  <div className="text-[10px] font-bold uppercase tracking-widest text-orange-400">STREAK {hud.rival.streak} · CORNER B</div>
                  <div className="text-lg font-black text-white truncate">{hud.rival.codeName}</div>
                  <div className="text-[11px] text-slate-300 truncate">{hud.rival.specialty}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">HP {hud.rival.maxHp}</div>
                </div>
                {mounted && hud.rival.portraitUrl && (
                  <img src={hud.rival.portraitUrl} alt={hud.rival.name} className="w-20 h-20 rounded-lg object-cover border border-orange-500/40 shrink-0" />
                )}
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-white/10 text-center text-[11px] font-semibold tracking-wider text-sky-300 uppercase">
              {hud.upNextText}
            </div>
          </div>
        </div>
      )}

      {!hudHidden && hud && (
        <>
          <div className="pointer-events-none absolute top-4 left-6 right-6 flex items-start justify-between gap-6 z-10">
            <div className="w-2/5 max-w-md bg-black/70 backdrop-blur-md border border-sky-400/30 rounded-lg p-2.5 flex items-center gap-3">
              {mounted && hud.hero.portraitUrl && (
                <img src={hud.hero.portraitUrl} alt={hud.hero.name} className="w-14 h-14 rounded-md object-cover border border-sky-400/40 shrink-0" />
              )}
              <div className="flex-1 min-w-0">
                <div className="flex justify-between text-xs uppercase tracking-wider mb-1">
                  <span className="font-bold text-sky-300 truncate">{hud.hero.name}</span>
                  <span className="text-slate-300 shrink-0 ml-2">STREAK: {hud.hero.streak}</span>
                </div>
                <div className="w-full h-3 bg-slate-800 rounded overflow-hidden">
                  <div className="h-full bg-gradient-to-r from-sky-500 to-cyan-300 transition-all duration-100" style={{ width: `${(hud.hero.hp / hud.hero.maxHp) * 100}%` }} />
                </div>
                <div className="w-full h-1.5 bg-slate-900 rounded overflow-hidden mt-1.5">
                  <div className="h-full bg-amber-400 transition-all duration-75" style={{ width: `${hud.hero.stamina}%` }} />
                </div>
                <div className="mt-1 text-[10px] uppercase tracking-widest text-amber-300 truncate">
                  [{hud.hero.intent}] {hud.hero.mode.replace(/_/g, ' ')}
                </div>
              </div>
            </div>

            <div className="flex flex-col items-center bg-black/75 backdrop-blur-md border border-amber-500/30 rounded-lg px-5 py-2 min-w-[260px]">
              <span className="text-[10px] uppercase tracking-widest text-amber-400 font-bold">
                URC · {hud.roundLabel} · BOUT #{hud.boutNumber}
              </span>
              <span className="text-2xl font-mono font-bold">{formatClock(hud.roundTime)}</span>
              <span className="text-[11px] font-semibold text-white tracking-wide text-center">{hud.statusText}</span>
              <span className="mt-1 text-[10px] uppercase tracking-wider text-sky-300 text-center">
                {hud.upNextText} · {hud.remainingCount} BOTS IN POOL
              </span>
            </div>

            <div className="w-2/5 max-w-md bg-black/70 backdrop-blur-md border border-orange-500/30 rounded-lg p-2.5 flex items-center justify-end gap-3">
              <div className="flex-1 min-w-0">
                <div className="flex justify-between text-xs uppercase tracking-wider mb-1">
                  <span className="text-slate-300 shrink-0 mr-2">STREAK: {hud.rival.streak}</span>
                  <span className="font-bold text-orange-400 truncate">{hud.rival.name}</span>
                </div>
                <div className="w-full h-3 bg-slate-800 rounded overflow-hidden">
                  <div className="h-full bg-gradient-to-l from-red-600 to-orange-400 transition-all duration-100 ml-auto" style={{ width: `${(hud.rival.hp / hud.rival.maxHp) * 100}%` }} />
                </div>
                <div className="w-full h-1.5 bg-slate-900 rounded overflow-hidden mt-1.5">
                  <div className="h-full bg-amber-400 transition-all duration-75 ml-auto" style={{ width: `${hud.rival.stamina}%` }} />
                </div>
                <div className="mt-1 text-right text-[10px] uppercase tracking-widest text-amber-300 truncate">
                  {hud.rival.mode.replace(/_/g, ' ')} [{hud.rival.intent}]
                </div>
              </div>
              {mounted && hud.rival.portraitUrl && (
                <img src={hud.rival.portraitUrl} alt={hud.rival.name} className="w-14 h-14 rounded-md object-cover border border-orange-500/40 shrink-0" />
              )}
            </div>
          </div>

          <div className="absolute bottom-5 left-1/2 -translate-x-1/2 flex flex-wrap items-center justify-center gap-2 bg-black/80 backdrop-blur-md border border-white/15 rounded-xl px-3 py-2 max-w-[95vw] z-10">
            <button onClick={() => setPlaying((p) => !p)} className={`px-3 py-1 rounded-md text-xs font-bold ${playing ? 'bg-red-600' : 'bg-emerald-600'}`}>
              {playing ? 'Pause' : 'Play'}
            </button>
            <button onClick={reloadClips} className="px-2.5 py-1 rounded-md text-xs font-black bg-amber-500 text-black">
              {reloadStatus ?? `Reload (${hud.clipCount})`}
            </button>
            <button
              onClick={() => setSetupOpen((prev) => { const next = !prev; if (next) setPlaying(false); return next })}
              className="px-2.5 py-1 rounded-md text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/50"
            >
              Bracket (B)
            </button>
            <button onClick={cycleTournamentFormat} className="px-2.5 py-1 rounded-md text-xs font-bold bg-amber-500/20 text-amber-300 border border-amber-500/50">
              {hud.formatLabel} (T)
            </button>
            <button onClick={() => setEnvKey((prev) => ENV_ORDER[(ENV_ORDER.indexOf(prev) + 1) % ENV_ORDER.length])} className="px-2.5 py-1 rounded-md text-xs font-bold bg-slate-800 text-sky-400 border border-sky-600/50">
              Env: {ENV_PRESETS[envKey].label} (E)
            </button>
            <button
              onClick={() => engineRef.current?.toggleRecording()}
              className={`px-2.5 py-1 rounded-md text-xs font-bold border ${isRecording ? 'bg-red-600 border-red-300' : 'bg-slate-900 border-red-500/60'}`}
            >
              {isRecording ? `Stop (${formatClock(recSeconds)})` : 'Rec 1080p (R)'}
            </button>
            <button onClick={() => setPlaybackSpeed((s) => (s < 0.8 ? 1 : 0.25))} className="px-2.5 py-1 rounded-md text-xs font-bold bg-slate-800 text-amber-300">
              {playbackSpeed < 0.8 ? '0.25x' : '1.0x'} (S)
            </button>
            <button onClick={() => setAudioEnabled((a) => !a)} className="px-2.5 py-1 rounded-md text-xs font-bold bg-slate-800 text-sky-300">
              {audioEnabled ? (audioUnlocked ? 'SFX On' : 'Click SFX') : 'SFX Off'}
            </button>
            <div className="w-px h-4 bg-white/20 mx-1" />
            {CAMERA_OPTIONS.map((cam) => (
              <button
                key={cam.id}
                onClick={() => setCameraMode(cam.id)}
                className={`px-2 py-1 rounded-md text-xs font-bold ${cameraMode === cam.id ? 'bg-red-600 text-white' : 'bg-slate-800 text-slate-300'}`}
              >
                [{cam.keyHint}] {cam.label}
              </button>
            ))}
            <button onClick={() => setHudHidden(true)} className="px-2.5 py-1 rounded-md text-xs font-bold bg-slate-200 text-black">
              Hide (H)
            </button>
          </div>
        </>
      )}
    </div>
  )
}