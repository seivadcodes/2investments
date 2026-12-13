'use client'

import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { BoxerRig } from '../../boxing/types'
import { Participant, PARTICIPANTS } from '../../boxing/characters'
import { buildBoxer } from '../../boxing/buildBoxer'
import { getBotPortrait } from '../../boxing/botPortraits'
import {
  createFootPinState,
  enforceFloorContact,
  FootPinState,
  pinStanceFootAndGround,
} from '../../boxing/ik'
import { applyKnockdownFallPose } from '../../boxing/animations'
import {
  applyKeyframedMove,
  CustomManifestEntry,
  LoadedCustomClip,
  scoreClipForFighter,
} from '../../boxing/customClipPlayer'
import { ArenaRecorder } from '../../boxing/arenaRecorder'
import {
  CAMERA_OPTIONS,
  CameraMode,
  DirectorBot,
  ENV_ORDER,
  ENV_PRESETS,
  EnvPresetKey,
  ImpactSeverity,
} from '../../boxing/directorBot'
import {
  BracketSlot,
  FighterRecord,
  TournamentEngine,
  TournamentFormat,
} from '../../boxing/tournamentEngine'

const CANVAS_Y = 0.25
const FLOOR_SURFACE_Y = CANVAS_Y + 0.02
const ARENA_RADIUS = 4.5
const RING_WALK_LIMIT = 3.25
const PREFIGHT_DURATION = 2.0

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
  {
    id: 'bracket_4',
    shortLabel: '4-Bot Final Four',
    fightersCount: '4 Bots',
    description: 'Fast 2-round single elimination straight to the URC Grand Final.',
  },
  {
    id: 'bracket_8',
    shortLabel: '8-Bot Quarterfinals',
    fightersCount: '8 Bots',
    description: 'Default URC bracket: Quarterfinals, Semifinals, and Grand Final.',
  },
  {
    id: 'bracket_16',
    shortLabel: '16-Bot Sweet 16',
    fightersCount: '16 Bots',
    description: 'Four knockout rounds from Round of 16 to the URC title.',
  },
  {
    id: 'bracket_64',
    shortLabel: '64-Bot Bracket',
    fightersCount: '64 Bots',
    description: 'Full 6-round championship tree from Round of 64 to the belt.',
  },
  {
    id: 'survival_100',
    shortLabel: '100-Bot Survival',
    fightersCount: '100 Bots',
    description: '72-bot play-in + 28 byes feeding into the 64-bot knockout bracket.',
  },
  {
    id: 'gauntlet_100',
    shortLabel: '100-Bot Gauntlet',
    fightersCount: '100 Bots',
    description: 'Winner stays in the cage as challengers step up one by one.',
  },
]

type ClipRole = 'idle' | 'walk' | 'knockdown' | 'combat'

interface CategorizedClip extends LoadedCustomClip {
  role: ClipRole
}

interface StrikeSpec {
  duration: number
  staminaCost: number
  damage: number
  hitStop: number
  target: 'head' | 'body' | 'legs'
  hand: 'left' | 'right' | 'both' | 'leftFoot' | 'rightFoot'
  severity: 'light' | 'heavy' | 'crushing'
  windows: [number, number][]
  tripsOnHit?: boolean
  hitsDowned?: boolean
}

function classifyClipRole(entry: CustomManifestEntry): ClipRole {
  const cat = entry.category.toLowerCase()
  const name = entry.moveName.toLowerCase()
  if (cat === 'idle' || /\b(idle|guard|stance)\b/.test(name)) return 'idle'
  if (cat === 'walk' || /\b(walk|step|strafe|advance|footwork)\b/.test(name)) return 'walk'
  if (cat === 'knockdown' || /\b(knockdown|fall|ko|death)\b/.test(name)) return 'knockdown'
  return 'combat'
}

function buildStrikeSpecFromClip(clip: CategorizedClip): StrikeSpec | undefined {
  if (clip.role !== 'combat') return undefined
  if (['dodge', 'block', 'taunt', 'hit_react'].includes(clip.category)) {
    return undefined
  }

  const isHeavy = clip.tags.includes('heavy') || clip.tags.includes('power')
  const isCombo = clip.category === 'combo' || clip.tags.includes('combo')
  const isKick = clip.strikeLimb === 'leftFoot' || clip.strikeLimb === 'rightFoot'

  const hand: StrikeSpec['hand'] = isCombo
    ? 'both'
    : clip.strikeLimb === 'leftFist'
      ? 'left'
      : clip.strikeLimb === 'rightFist'
        ? 'right'
        : clip.strikeLimb === 'leftFoot'
          ? 'leftFoot'
          : 'rightFoot'

  const hitU = THREE.MathUtils.clamp(clip.impactU, 0.08, 0.92)
  const windows: [number, number][] = isCombo
    ? [
        [Math.max(0.06, hitU * 0.35 - 0.07), Math.min(0.95, hitU * 0.35 + 0.08)],
        [Math.max(0.08, hitU * 0.7 - 0.07), Math.min(0.95, hitU * 0.7 + 0.08)],
        [Math.max(0.1, hitU - 0.08), Math.min(0.96, hitU + 0.1)],
      ]
    : [[Math.max(0.06, hitU - 0.12), Math.min(0.95, hitU + 0.14)]]

  return {
    duration: clip.durationSec,
    staminaCost: isCombo ? 16 : isKick ? 14 : isHeavy ? 13 : 8,
    damage: isCombo ? 8 : isKick ? 22 : isHeavy ? 18 : 10,
    hitStop: isHeavy || isKick ? 0.05 : 0.032,
    target: 'head',
    hand,
    severity: isHeavy || isKick ? 'crushing' : 'heavy',
    windows,
    hitsDowned: clip.dummyDown,
  }
}

async function fetchAllSavedMixamoClips(): Promise<CategorizedClip[]> {
  try {
    const res = await fetch('/animations/manifest.json', { cache: 'no-store' })
    if (!res.ok) return []
    const manifest: CustomManifestEntry[] = await res.json()
    if (!Array.isArray(manifest) || manifest.length === 0) return []

    const loaded = await Promise.all(
      manifest.map(async (entry): Promise<CategorizedClip | null> => {
        try {
          const clipRes = await fetch(entry.file, { cache: 'no-store' })
          if (!clipRes.ok) return null
          const json = await clipRes.json()
          if (!Array.isArray(json?.keyframes) || json.keyframes.length === 0) return null
          return {
            ...entry,
            keyframes: json.keyframes,
            role: classifyClipRole(entry),
          }
        } catch {
          return null
        }
      })
    )

    return loaded.filter((c): c is CategorizedClip => c !== null)
  } catch {
    return []
  }
}

interface FighterAgent {
  side: 'hero' | 'rival'
  profile: Participant
  rig: BoxerRig
  pin: FootPinState
  hp: number
  maxHp: number
  stamina: number
  maxStamina: number
  headDamage: number
  bodyDamage: number
  activeClip: CategorizedClip | null
  lastClipName: string
  activeStrikeSpec: StrikeSpec | undefined
  isAdvancing: boolean
  holdGuardPause: number
  justAttacked: boolean
  actionTime: number
  actionDuration: number
  hitWindowsUsed: Set<number>
  knockdownState: 'none' | 'falling' | 'down'
  knockdownTimer: number
  knockdownClip: CategorizedClip | null
  slamPlayed: boolean
  recoilPitch: number
  recoilYaw: number
  recoilPitchVel: number
  recoilYawVel: number
  streak: number
}

interface FighterHudCard {
  id: string
  name: string
  codeName: string
  specialty: string
  portraitUrl: string
  hp: number
  maxHp: number
  stamina: number
  streak: number
  mode: string
}

interface HudSnapshot {
  format: TournamentFormat
  formatLabel: string
  boutNumber: number
  roundLabel: string
  remainingCount: number
  upNextText: string
  roundTime: number
  statusText: string
  preFightVisible: boolean
  bracketSlots: BracketSlot[]
  standings: FighterRecord[]
  history: {
    boutNumber: number
    roundLabel: string
    winnerName: string
    loserName: string
    durationSec: number
  }[]
  hero: FighterHudCard
  rival: FighterHudCard
}

function buildFighterCard(p: Participant, portraitUrl: string, streak = 0): FighterHudCard {
  return {
    id: p.id,
    name: p.name,
    codeName: p.archetype.name,
    specialty: p.specialty.replace(/_/g, ' '),
    portraitUrl,
    hp: p.maxHp,
    maxHp: p.maxHp,
    stamina: 100,
    streak,
    mode: 'waiting for mixamo clip',
  }
}

const _fistL = new THREE.Vector3()
const _fistR = new THREE.Vector3()

function preventArmOverlap(rig: BoxerRig) {
  rig.root.updateMatrixWorld(true)
  rig.leftFist.getWorldPosition(_fistL)
  rig.rightFist.getWorldPosition(_fistR)
  const dist = _fistL.distanceTo(_fistR)
  if (dist < 0.24) {
    const pushOut = (0.24 - dist) * 1.45
    rig.leftShoulder.rotation.z += pushOut
    rig.rightShoulder.rotation.z -= pushOut
    rig.root.updateMatrixWorld(true)
  }
}

function pickWeightedClip(clips: CategorizedClip[], profile: Participant, avoidName?: string): CategorizedClip {
  const pool =
    avoidName && clips.length > 1
      ? clips.filter((c) => c.moveName !== avoidName)
      : clips

  const weighted = pool.map((clip) => ({
    clip,
    w: Math.max(0.1, scoreClipForFighter(clip, profile)),
  }))

  const total = weighted.reduce((s, item) => s + item.w, 0)
  let r = Math.random() * total
  for (const item of weighted) {
    r -= item.w
    if (r <= 0) return item.clip
  }
  return weighted[0].clip
}

function assignMixamoClip(
  f: FighterAgent,
  clip: CategorizedClip | null,
  opts: { isAdvancing?: boolean; holdGuardPause?: number; overrideDuration?: number } = {}
) {
  f.activeClip = clip
  f.isAdvancing = Boolean(opts.isAdvancing)
  f.holdGuardPause = opts.holdGuardPause ?? 0
  f.actionTime = 0
  f.hitWindowsUsed.clear()

  if (!clip) {
    f.activeStrikeSpec = undefined
    f.actionDuration = 0.4
    return
  }

  if (f.isAdvancing || f.holdGuardPause > 0 || clip.role !== 'combat') {
    f.activeStrikeSpec = undefined
    f.actionDuration = opts.overrideDuration ?? clip.durationSec
  } else {
    f.lastClipName = clip.moveName
    f.activeStrikeSpec = buildStrikeSpecFromClip(clip)
    f.actionDuration = opts.overrideDuration ?? clip.durationSec
    if (f.activeStrikeSpec) {
      f.stamina = Math.max(0, f.stamina - f.activeStrikeSpec.staminaCost)
    }
  }
}

/** Chooses the next action strictly from the loaded Mixamo clip pool. */
function decideNextMixamoOnlyAction(
  self: FighterAgent,
  opp: FighterAgent,
  dist: number,
  allClips: CategorizedClip[]
) {
  if (allClips.length === 0) {
    assignMixamoClip(self, null)
    return
  }

  const idleClips = allClips.filter((c) => c.role === 'idle')
  const walkClips = allClips.filter((c) => c.role === 'walk')
  const rawCombat = allClips.filter((c) => c.role === 'combat')
  const combatClips = rawCombat.length > 0 ? rawCombat : allClips

  // 1. If opponent is down, only continue if we have a ground-enabled Mixamo clip
  if (opp.knockdownState !== 'none') {
    const groundClips = combatClips.filter((c) => c.dummyDown)
    if (opp.hp > 0 && groundClips.length > 0 && Math.random() > self.profile.mercy) {
      const chosen = pickWeightedClip(groundClips, self.profile)
      assignMixamoClip(self, chosen)
      return
    }
    const restClip = idleClips[0] ?? combatClips[0]
    assignMixamoClip(self, restClip, {
      holdGuardPause: idleClips.length > 0 ? 0 : 0.4,
      overrideDuration: 0.45,
    })
    return
  }

  // 2. Close distance if outside Mixamo strike range
  const targetRange = self.activeClip?.targetDistanceM ?? 1.25
  if (dist > Math.max(1.38, targetRange + 0.18)) {
    if (walkClips.length > 0) {
      const walk = pickWeightedClip(walkClips, self.profile)
      assignMixamoClip(self, walk, { isAdvancing: true, overrideDuration: Math.min(walk.durationSec, 0.45) })
    } else if (idleClips.length > 0) {
      const idle = pickWeightedClip(idleClips, self.profile)
      assignMixamoClip(self, idle, { isAdvancing: true, overrideDuration: 0.35 })
    } else {
      // Hold frame 0 of the upcoming Mixamo combat move while closing distance
      const nextStrike = pickWeightedClip(combatClips, self.profile, self.lastClipName)
      assignMixamoClip(self, nextStrike, { isAdvancing: true, holdGuardPause: 0.3, overrideDuration: 0.3 })
    }
    return
  }

  // 3. Brief guard recovery beat between exchanges (uses Mixamo idle if available, or u=0 guard hold)
  if (self.justAttacked && (self.stamina < 18 || Math.random() < 0.35)) {
    self.justAttacked = false
    if (idleClips.length > 0) {
      const idle = pickWeightedClip(idleClips, self.profile)
      assignMixamoClip(self, idle, { overrideDuration: Math.min(idle.durationSec, 0.45) })
    } else {
      const nextStrike = pickWeightedClip(combatClips, self.profile, self.lastClipName)
      assignMixamoClip(self, nextStrike, { holdGuardPause: 0.22, overrideDuration: 0.22 })
    }
    return
  }

  // 4. Execute a saved Mixamo combat move
  const chosen = pickWeightedClip(combatClips, self.profile, self.lastClipName)
  self.justAttacked = true
  assignMixamoClip(self, chosen)
}

function resolveBodySeparation(a: FighterAgent, b: FighterAgent) {
  const isDown = a.knockdownState !== 'none' || b.knockdownState !== 'none'
  const minDist = isDown ? 0.72 : 0.84
  const dx = b.pin.worldPos.x - a.pin.worldPos.x
  const dz = b.pin.worldPos.z - a.pin.worldPos.z
  const dist = Math.hypot(dx, dz)

  if (dist < minDist && dist > 0.0001) {
    const overlap = (minDist - dist) * 0.52
    const nx = dx / dist
    const nz = dz / dist

    if (a.knockdownState === 'none') {
      a.pin.worldPos.x -= nx * overlap
      a.pin.worldPos.z -= nz * overlap
      a.pin.lockedFootWorldPos.x -= nx * overlap
      a.pin.lockedFootWorldPos.z -= nz * overlap
      a.rig.root.position.copy(a.pin.worldPos)
    }
    if (b.knockdownState === 'none') {
      b.pin.worldPos.x += nx * overlap
      b.pin.worldPos.z += nz * overlap
      b.pin.lockedFootWorldPos.x += nx * overlap
      b.pin.lockedFootWorldPos.z += nz * overlap
      b.rig.root.position.copy(b.pin.worldPos)
    }
  }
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
  const src = mounted ? getBotPortrait(p) : ''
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
    <div
      className={`${sizeClass} rounded shrink-0 border border-white/15 bg-slate-800 flex items-center justify-center text-[9px] font-black text-amber-400`}
    >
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

export default function MixamoOnlyTestArenaPage() {
  const mountRef = useRef<HTMLDivElement>(null)
  const impactFlashRef = useRef<HTMLDivElement>(null)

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
  const [clipCount, setClipCount] = useState(0)
  const [reloadStatus, setReloadStatus] = useState<string | null>(null)

  const allClipsRef = useRef<CategorizedClip[]>([])

  const reloadMixamoClips = async () => {
    setReloadStatus('Loading...')
    const clips = await fetchAllSavedMixamoClips()
    allClipsRef.current = clips
    setClipCount(clips.length)
    setReloadStatus(`Loaded ${clips.length}`)
    setTimeout(() => setReloadStatus(null), 1800)
  }

  useEffect(() => {
    setMounted(true)
    void reloadMixamoClips()
  }, [])

  const tournamentRef = useRef<TournamentEngine | null>(null)
  if (!tournamentRef.current) {
    tournamentRef.current = new TournamentEngine('bracket_8', PARTICIPANTS)
  }

  const initialSnap = tournamentRef.current.getSnapshot()
  const initialBout = tournamentRef.current.getCurrentBout()

  const [hud, setHud] = useState<HudSnapshot>(() => ({
    format: initialSnap.format,
    formatLabel: initialSnap.formatLabel,
    boutNumber: initialSnap.boutNumber,
    roundLabel: initialSnap.roundLabel,
    remainingCount: initialSnap.remainingCount,
    upNextText: initialSnap.upNextText,
    roundTime: 0,
    statusText: `${initialSnap.roundLabel} — ${initialBout.fighterA.archetype.name} VS ${initialBout.fighterB.archetype.name}`,
    preFightVisible: false,
    bracketSlots: initialSnap.bracketSlots,
    standings: initialSnap.standings,
    history: initialSnap.history,
    hero: buildFighterCard(initialBout.fighterA, '', 0),
    rival: buildFighterCard(initialBout.fighterB, '', 0),
  }))

  const playingRef = useRef(playing)
  playingRef.current = playing
  const setupOpenRef = useRef(setupOpen)
  setupOpenRef.current = setupOpen
  const audioEnabledRef = useRef(audioEnabled)
  audioEnabledRef.current = audioEnabled
  const speedRef = useRef(playbackSpeed)
  speedRef.current = playbackSpeed
  const cameraModeRef = useRef<CameraMode>(cameraMode)
  cameraModeRef.current = cameraMode
  const envKeyRef = useRef<EnvPresetKey>(envKey)
  envKeyRef.current = envKey
  const formatKeyRef = useRef<TournamentFormat>(formatKey)
  formatKeyRef.current = formatKey
  const pendingFormatRef = useRef<TournamentFormat | null>(null)
  const recorderRef = useRef<ArenaRecorder | null>(null)

  const cycleEnvironment = () =>
    setEnvKey((prev) => ENV_ORDER[(ENV_ORDER.indexOf(prev) + 1) % ENV_ORDER.length])

  const selectTournamentFormat = (next: TournamentFormat) => {
    formatKeyRef.current = next
    pendingFormatRef.current = next
    setFormatKey(next)
    setSetupOpen(true)
    setPlaying(false)
  }

  const cycleTournamentFormat = () => {
    const cur = pendingFormatRef.current ?? formatKeyRef.current
    const next = FORMAT_CYCLE[(FORMAT_CYCLE.indexOf(cur) + 1) % FORMAT_CYCLE.length]
    selectTournamentFormat(next)
  }

  const startBoutFromSetup = () => {
    setSetupOpen(false)
    setPlaying(true)
  }

  const toggleRecording = () => {
    const rec = recorderRef.current
    if (!rec) return
    if (rec.isRecording) rec.stop()
    else rec.start()
  }

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return

    let cancelled = false
    let raf = 0

    mount.innerHTML = ''
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    })
    renderer.setSize(window.innerWidth, window.innerHeight)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.domElement.style.display = 'block'
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    mount.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(
      38,
      window.innerWidth / window.innerHeight,
      0.1,
      200
    )
    camera.position.set(0, 2.2, 3.8)
    scene.add(camera)

    const director = new DirectorBot({
      scene,
      camera,
      renderer,
      canvasY: CANVAS_Y,
      arenaRadius: ARENA_RADIUS,
      initialEnv: envKeyRef.current,
      onAudioUnlock: () => setAudioUnlocked(true),
      onImpactFlash: (alpha) => {
        if (impactFlashRef.current) impactFlashRef.current.style.opacity = String(alpha)
      },
    })

    const unlockGesture = () => director.ensureAudio()
    window.addEventListener('pointerdown', unlockGesture)
    window.addEventListener('keydown', unlockGesture)

    const recorder = new ArenaRecorder({
      renderer,
      camera,
      getAudioStream: director.getAudioStream,
      ensureAudio: director.ensureAudio,
      getCameraMode: () => cameraModeRef.current,
      setCameraMode: (mode) => {
        cameraModeRef.current = mode
        setCameraMode(mode)
      },
      isPlaying: () => playingRef.current,
      setPlaying: (val) => {
        playingRef.current = val
        setPlaying(val)
      },
      onStateChange: ({ isRecording: rec, elapsedSeconds }) => {
        setIsRecording(rec)
        setRecSeconds(elapsedSeconds)
      },
    })
    recorderRef.current = recorder

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault()
        if (setupOpenRef.current) {
          startBoutFromSetup()
        } else {
          setPlaying((p) => !p)
        }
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
      if (e.code === 'KeyT') {
        cycleTournamentFormat()
      }
      if (e.code === 'KeyR') {
        if (recorder.isRecording) recorder.stop()
        else recorder.start()
      }
      if (e.code === 'KeyS') setPlaybackSpeed((prev) => (prev < 0.8 ? 1 : 0.25))
      if (e.code === 'Digit1') setCameraMode('auto')
      if (e.code === 'Digit2') setCameraMode('free')
      if (e.code === 'Digit3') setCameraMode('wide')
      if (e.code === 'Digit4') setCameraMode('hero_ots')
      if (e.code === 'Digit5') setCameraMode('rival_low')
      if (e.code === 'Digit6') setCameraMode('top')
    }
    window.addEventListener('keydown', onKeyDown)

    const engine = tournamentRef.current!

    const spawnAgent = (
      side: 'hero' | 'rival',
      profile: Participant,
      startX: number,
      yaw: number,
      streak = 0
    ): FighterAgent => {
      const rig = buildBoxer(scene, profile.archetype)
      director.registerFighter(rig)
      return {
        side,
        profile,
        rig,
        pin: createFootPinState(FLOOR_SURFACE_Y, startX, 0, yaw),
        hp: profile.maxHp,
        maxHp: profile.maxHp,
        stamina: 100,
        maxStamina: 100,
        headDamage: 0,
        bodyDamage: 0,
        activeClip: null,
        lastClipName: '',
        activeStrikeSpec: undefined,
        isAdvancing: false,
        holdGuardPause: 0,
        justAttacked: false,
        actionTime: 0,
        actionDuration: 0.4,
        hitWindowsUsed: new Set(),
        knockdownState: 'none',
        knockdownTimer: 0,
        knockdownClip: null,
        slamPlayed: false,
        recoilPitch: 0,
        recoilYaw: 0,
        recoilPitchVel: 0,
        recoilYawVel: 0,
        streak,
      }
    }

    const startBout = engine.getCurrentBout()
    let hero = spawnAgent('hero', startBout.fighterA, -0.95, Math.PI * 0.5, 0)
    let rival = spawnAgent('rival', startBout.fighterB, 0.95, -Math.PI * 0.5, 0)
    let heroPortrait = getBotPortrait(hero.profile)
    let rivalPortrait = getBotPortrait(rival.profile)

    let preFightTimer = PREFIGHT_DURATION
    let roundTime = 0
    let simTime = 0
    let hitStopTimer = 0
    let slowMoTimer = 0
    let boutEndTimer = 0
    let pendingResult: { winner: FighterAgent; loser: FighterAgent } | null = null
    let clashCooldown = 0
    let cutIndex = 0
    let statusText = `${startBout.roundLabel} — ${hero.profile.archetype.name} VS ${rival.profile.archetype.name}`
    let appliedEnvKey = envKeyRef.current

    const loadBoutIntoArena = (
      nextA: Participant,
      nextB: Participant,
      prevHero?: FighterAgent,
      prevRival?: FighterAgent
    ) => {
      preFightTimer = PREFIGHT_DURATION
      roundTime = 0
      boutEndTimer = 0
      slowMoTimer = 0
      pendingResult = null
      director.reset()

      const heroStreak =
        prevHero && prevHero.profile.id === nextA.id
          ? prevHero.streak
          : prevRival && prevRival.profile.id === nextA.id
            ? prevRival.streak
            : 0
      const rivalStreak =
        prevRival && prevRival.profile.id === nextB.id
          ? prevRival.streak
          : prevHero && prevHero.profile.id === nextB.id
            ? prevHero.streak
            : 0

      scene.remove(hero.rig.root)
      scene.remove(rival.rig.root)

      hero = spawnAgent('hero', nextA, -0.95, Math.PI * 0.5, heroStreak)
      rival = spawnAgent('rival', nextB, 0.95, -Math.PI * 0.5, rivalStreak)
      heroPortrait = getBotPortrait(hero.profile)
      rivalPortrait = getBotPortrait(rival.profile)

      const snap = engine.getSnapshot()
      statusText = `${snap.roundLabel} — ${hero.profile.archetype.name} VS ${rival.profile.archetype.name}`
    }

    const commitBoutOutcomeAndNext = () => {
      if (!pendingResult) return
      const { winner, loser } = pendingResult
      const outcome = engine.recordBoutResult(winner.profile.id, loser.profile.id, roundTime)

      if (outcome.isChampionshipComplete && outcome.champion) {
        statusText = `URC CHAMPION CROWNED: ${outcome.champion.name}!`
        engine.reset()
        const fresh = engine.getCurrentBout()
        loadBoutIntoArena(fresh.fighterA, fresh.fighterB)
        setSetupOpen(true)
        setPlaying(false)
        return
      }

      loadBoutIntoArena(outcome.fighterA, outcome.fighterB, hero, rival)
    }

    const _weaponPos = new THREE.Vector3()
    const _targetPos = new THREE.Vector3()
    const _guardA = new THREE.Vector3()
    const _guardB = new THREE.Vector3()
    const _contactPos = new THREE.Vector3()
    const _dir = new THREE.Vector3()

    const checkMidAirClash = () => {
      if (clashCooldown > 0) return
      const specA = hero.activeStrikeSpec
      const specB = rival.activeStrikeSpec
      if (!specA || !specB) return

      const aHands = [hero.rig.leftFist, hero.rig.rightFist]
      const bHands = [rival.rig.leftFist, rival.rig.rightFist]

      for (const ha of aHands) {
        ha.getWorldPosition(_weaponPos)
        for (const hb of bHands) {
          hb.getWorldPosition(_targetPos)
          if (_weaponPos.distanceTo(_targetPos) < 0.22) {
            clashCooldown = 0.35
            _contactPos.copy(_weaponPos).lerp(_targetPos, 0.5)
            _dir.set(0, 1, 0)
            director.onImpact({ pos: _contactPos, dir: _dir, severity: 'clash' })
            hitStopTimer = 0.035
            hero.recoilPitchVel -= 4.5
            rival.recoilPitchVel -= 4.5
            statusText = 'URC STEEL CLASH!'
            return
          }
        }
      }
    }

    const checkStrikeHit = (attacker: FighterAgent, defender: FighterAgent) => {
      const spec = attacker.activeStrikeSpec
      if (!spec) return
      if (defender.knockdownState !== 'none' && !spec.hitsDowned) return

      const u = attacker.actionTime / Math.max(0.001, attacker.actionDuration)
      spec.windows.forEach(([wStart, wEnd], idx) => {
        if (attacker.hitWindowsUsed.has(idx) || u < wStart || u > wEnd) return

        const isBody = spec.target === 'body'
        const isLegs = spec.target === 'legs'
        const targetObj = isLegs
          ? defender.rig.leftKnee
          : isBody
            ? defender.rig.bodyTarget
            : defender.rig.chinTarget
        targetObj.getWorldPosition(_targetPos)

        defender.rig.leftFist.getWorldPosition(_guardA)
        defender.rig.rightFist.getWorldPosition(_guardB)

        const weapons =
          spec.hand === 'rightFoot'
            ? [attacker.rig.rightBall]
            : spec.hand === 'leftFoot'
              ? [attacker.rig.leftBall]
              : spec.hand === 'left'
                ? [attacker.rig.leftFist]
                : spec.hand === 'right'
                  ? [attacker.rig.rightFist]
                  : [attacker.rig.leftFist, attacker.rig.rightFist]

        for (const w of weapons) {
          w.getWorldPosition(_weaponPos)
          const distToHurt = _weaponPos.distanceTo(_targetPos)
          const distToGuard = Math.min(
            _weaponPos.distanceTo(_guardA),
            _weaponPos.distanceTo(_guardB)
          )

          const hurtRadius = spec.hitsDowned ? 0.55 : isLegs ? 0.42 : isBody ? 0.34 : 0.32
          const isDefending =
            defender.activeClip?.category === 'block' || defender.activeClip?.category === 'dodge'
          const guardRadius =
            defender.knockdownState !== 'none' || isLegs ? 0 : isDefending ? 0.28 : 0.14

          const hitGuard = guardRadius > 0 && distToGuard <= guardRadius && distToGuard < distToHurt
          const hitClean = distToHurt <= hurtRadius
          if (!hitGuard && !hitClean) continue

          attacker.hitWindowsUsed.add(idx)

          if (defender.knockdownState === 'none' && defender.activeClip?.category === 'dodge') {
            statusText = `${defender.profile.archetype.name} EVADES!`
            return
          }

          const blocked = hitGuard && !hitClean
          const dmg = blocked ? spec.damage * 0.22 : spec.damage
          defender.hp = Math.max(0, defender.hp - dmg)

          if (isBody || isLegs) defender.bodyDamage = Math.min(1, defender.bodyDamage + dmg / 75)
          else defender.headDamage = Math.min(1, defender.headDamage + dmg / 65)
          director.applyDamage(defender.rig, defender.headDamage, defender.bodyDamage)

          _contactPos.copy(_weaponPos).lerp(_targetPos, 0.5)
          _dir
            .set(
              defender.pin.worldPos.x - attacker.pin.worldPos.x,
              0.28,
              defender.pin.worldPos.z - attacker.pin.worldPos.z
            )
            .normalize()

          const severity: ImpactSeverity = blocked ? 'blocked' : spec.severity
          director.onImpact({
            pos: _contactPos,
            dir: _dir,
            severity,
            isBodyShot: isBody || isLegs,
          })

          hitStopTimer = blocked ? 0.02 : spec.hitStop
          cutIndex++

          if (defender.knockdownState === 'none') {
            const recoilScale = blocked ? 0.35 : spec.severity === 'crushing' ? 1.35 : 0.85
            defender.recoilPitchVel -= 9.5 * recoilScale
            defender.recoilYawVel += (Math.random() > 0.5 ? 1 : -1) * 10.5 * recoilScale

            const push = blocked ? 0.05 : spec.severity === 'crushing' ? 0.18 : 0.1
            defender.pin.worldPos.x += _dir.x * push
            defender.pin.worldPos.z += _dir.z * push
            defender.pin.lockedFootWorldPos.x += _dir.x * push
            defender.pin.lockedFootWorldPos.z += _dir.z * push
          }

          if (defender.hp <= 0) {
            if (defender.knockdownState === 'none') {
              const koClips = allClipsRef.current.filter((c) => c.role === 'knockdown')
              defender.knockdownState = 'falling'
              defender.knockdownTimer = 0
              defender.knockdownClip = koClips.length > 0 ? koClips[0] : null
              defender.slamPlayed = false
            }
            if (!pendingResult) {
              attacker.streak++
              pendingResult = { winner: attacker, loser: defender }
              slowMoTimer = 1.6
              boutEndTimer = 3.8
              statusText = `URC KO! ${attacker.profile.archetype.name} ADVANCES!`
            }
            break
          }
          break
        }
      })
    }

    let lastFrame = performance.now()
    let lastHudSync = 0

    const animate = (now: number) => {
      if (cancelled) return
      raf = requestAnimationFrame(animate)

      const rawDt = Math.min((now - lastFrame) / 1000, 0.05)
      lastFrame = now

      director.setAudioEnabled(audioEnabledRef.current)
      director.setPlaybackSpeed(speedRef.current)

      if (envKeyRef.current !== appliedEnvKey) {
        appliedEnvKey = envKeyRef.current
        director.setEnvironment(appliedEnvKey)
      }

      if (pendingFormatRef.current) {
        const nextFmt = pendingFormatRef.current
        pendingFormatRef.current = null
        engine.reset(nextFmt, PARTICIPANTS)
        const b = engine.getCurrentBout()
        loadBoutIntoArena(b.fighterA, b.fighterB)
      }

      if (clashCooldown > 0) clashCooldown -= rawDt

      let simDt = 0
      if (hitStopTimer > 0) {
        hitStopTimer -= rawDt
      } else if (playingRef.current && !setupOpenRef.current) {
        if (preFightTimer > 0) {
          preFightTimer = Math.max(0, preFightTimer - rawDt)
        } else {
          const timeScale = slowMoTimer > 0 ? 0.28 : 1.0
          if (slowMoTimer > 0) slowMoTimer = Math.max(0, slowMoTimer - rawDt)
          simDt = rawDt * speedRef.current * timeScale
          simTime += simDt
          roundTime += simDt

          if (boutEndTimer > 0) {
            boutEndTimer -= rawDt
            if (boutEndTimer <= 0) commitBoutOutcomeAndNext()
          }
        }
      }

      const dist = Math.hypot(
        rival.pin.worldPos.x - hero.pin.worldPos.x,
        rival.pin.worldPos.z - hero.pin.worldPos.z
      )

      const updateFighter = (f: FighterAgent, opp: FighterAgent) => {
        const availableClips = allClipsRef.current

        // Knockdown handling (uses Mixamo knockdown clip if saved, otherwise final KO pose)
        if (f.knockdownState !== 'none') {
          f.knockdownTimer += simDt
          if (f.knockdownClip) {
            const p = Math.min(1, f.knockdownTimer / Math.max(0.3, f.knockdownClip.durationSec))
            applyKeyframedMove(f.rig, p, f.knockdownClip, 0.4, 1)
            enforceFloorContact(f.rig, FLOOR_SURFACE_Y, true)
            if (p >= 0.8 && !f.slamPlayed) {
              f.slamPlayed = true
              director.onMatSlam(f.rig.root.position)
            }
          } else {
            const p = f.knockdownState === 'falling' ? Math.min(1, f.knockdownTimer / 0.45) : 1
            applyKnockdownFallPose(f.rig, p)
            enforceFloorContact(f.rig, FLOOR_SURFACE_Y, true)
            if (p >= 0.85 && !f.slamPlayed) {
              f.slamPlayed = true
              director.onMatSlam(f.rig.root.position)
            }
            if (p >= 1) f.knockdownState = 'down'
          }
          return
        }

        if (!f.activeStrikeSpec) {
          f.stamina = Math.min(f.maxStamina, f.stamina + 22 * simDt)
        }

        f.actionTime += simDt

        // Pick next Mixamo clip if none active, library just loaded, or current clip finished
        if (
          boutEndTimer <= 0 &&
          ((!f.activeClip && availableClips.length > 0) || f.actionTime >= f.actionDuration)
        ) {
          decideNextMixamoOnlyAction(f, opp, dist, availableClips)
        }

        // Advance toward opponent when closing distance
        if (f.isAdvancing && dist > 1.05) {
          const nx = (opp.pin.worldPos.x - f.pin.worldPos.x) / (dist || 1)
          const nz = (opp.pin.worldPos.z - f.pin.worldPos.z) / (dist || 1)
          f.pin.worldPos.x += nx * 1.9 * simDt
          f.pin.worldPos.z += nz * 1.9 * simDt
          f.pin.hasLockedFoot = false
        }

        const blendRate = 1 - Math.exp(-38 * Math.max(simDt, 0.008))
        let stanceFoot: 'left' | 'right' | 'none' = 'left'

        if (f.activeClip) {
          const u =
            f.holdGuardPause > 0
              ? 0
              : THREE.MathUtils.clamp(f.actionTime / Math.max(0.05, f.actionDuration), 0, 1)
          stanceFoot = applyKeyframedMove(f.rig, u, f.activeClip, blendRate, 1)
        }

        preventArmOverlap(f.rig)

        // Subtle physical head/chest recoil on impact
        const stiffness = 140
        const damping = 14
        f.recoilPitchVel += (-stiffness * f.recoilPitch - damping * f.recoilPitchVel) * simDt
        f.recoilYawVel += (-stiffness * f.recoilYaw - damping * f.recoilYawVel) * simDt
        f.recoilPitch += f.recoilPitchVel * simDt
        f.recoilYaw += f.recoilYawVel * simDt

        f.rig.chest.rotation.x += f.recoilPitch * 0.45
        f.rig.chest.rotation.y += f.recoilYaw * 0.35
        f.rig.neck.rotation.x += f.recoilPitch * 0.65
        f.rig.neck.rotation.y += f.recoilYaw * 0.75

        const desiredYaw = Math.atan2(
          opp.pin.worldPos.x - f.pin.worldPos.x,
          opp.pin.worldPos.z - f.pin.worldPos.z
        )
        pinStanceFootAndGround(
          f.rig,
          stanceFoot,
          f.pin,
          FLOOR_SURFACE_Y,
          RING_WALK_LIMIT,
          desiredYaw,
          0.18
        )
      }

      if (simDt > 0) {
        updateFighter(hero, rival)
        updateFighter(rival, hero)
        resolveBodySeparation(hero, rival)

        if (boutEndTimer <= 0) {
          hero.rig.root.updateMatrixWorld(true)
          rival.rig.root.updateMatrixWorld(true)
          checkMidAirClash()
          checkStrikeHit(hero, rival)
          checkStrikeHit(rival, hero)
        }
      }

      const isAnyDown = hero.knockdownState !== 'none' || rival.knockdownState !== 'none'

      recorder.update(rawDt, {
        beatIndex: cutIndex,
        phaseTime: hero.actionTime,
        duration: hero.actionDuration,
        isExchange: Boolean(hero.activeStrikeSpec || rival.activeStrikeSpec),
        isKnockdown: isAnyDown,
        attackerSide: hero.activeStrikeSpec ? 'hero' : 'rival',
        targetPart: 'chin',
        hitWaves: [],
      })

      director.update(rawDt, simTime, {
        fighterA: hero.rig,
        fighterB: rival.rig,
        cameraMode: cameraModeRef.current,
        isDefenderDown: isAnyDown,
        cutIndex,
      })

      renderer.render(scene, camera)

      if (now - lastHudSync > 65) {
        lastHudSync = now
        const snap = engine.getSnapshot()
        setHud({
          format: snap.format,
          formatLabel: snap.formatLabel,
          boutNumber: snap.boutNumber,
          roundLabel: snap.roundLabel,
          remainingCount: snap.remainingCount,
          upNextText: snap.upNextText,
          roundTime,
          statusText,
          preFightVisible: preFightTimer > 0 && !setupOpenRef.current,
          bracketSlots: snap.bracketSlots,
          standings: snap.standings,
          history: snap.history,
          hero: {
            id: hero.profile.id,
            name: hero.profile.name,
            codeName: hero.profile.archetype.name,
            specialty: hero.profile.specialty.replace(/_/g, ' '),
            portraitUrl: heroPortrait,
            hp: hero.hp,
            maxHp: hero.maxHp,
            stamina: hero.stamina,
            streak: hero.streak,
            mode: hero.activeClip
              ? `${hero.activeClip.moveName}${hero.isAdvancing ? ' (closing)' : ''}`
              : 'no mixamo clips saved',
          },
          rival: {
            id: rival.profile.id,
            name: rival.profile.name,
            codeName: rival.profile.archetype.name,
            specialty: rival.profile.specialty.replace(/_/g, ' '),
            portraitUrl: rivalPortrait,
            hp: rival.hp,
            maxHp: rival.maxHp,
            stamina: rival.stamina,
            streak: rival.streak,
            mode: rival.activeClip
              ? `${rival.activeClip.moveName}${rival.isAdvancing ? ' (closing)' : ''}`
              : 'no mixamo clips saved',
          },
        })
      }
    }

    raf = requestAnimationFrame(animate)

    const onResize = () => {
      if (recorder.isRecording) return
      recorder.restoreViewportResolution()
    }
    window.addEventListener('resize', onResize)

    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
      recorder.dispose()
      recorderRef.current = null
      director.dispose()
      window.removeEventListener('pointerdown', unlockGesture)
      window.removeEventListener('keydown', unlockGesture)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', onResize)
      renderer.dispose()
      mount.innerHTML = ''
    }
  }, [])

  const formatClock = (sec: number) =>
    `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`

  const leftSlots = hud.bracketSlots.filter((s) => s.side === 'left')
  const rightSlots = hud.bracketSlots.filter((s) => s.side === 'right')
  const finalSlots = hud.bracketSlots.filter((s) => s.side === 'final')
  const topStandings = hud.standings.filter((r) => r.wins > 0 || r.losses > 0).slice(0, 12)

  return (
    <div className="fixed inset-0 z-[9999] w-screen h-[100dvh] bg-black overflow-hidden font-sans select-none text-white">
      <div
        ref={mountRef}
        className="w-full h-full"
        style={{ cursor: cameraMode === 'free' ? 'grab' : 'default' }}
      />

      {/* Spark Impact Flash */}
      <div
        ref={impactFlashRef}
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at center, transparent 42%, rgba(234, 88, 12, 0.72) 100%)',
          opacity: 0,
        }}
      />

      {/* Empty Library Warning Banner */}
      {!hudHidden && !setupOpen && clipCount === 0 && (
        <div className="absolute top-28 left-1/2 -translate-x-1/2 z-20 bg-rose-950/90 border border-rose-400 rounded-xl px-4 py-2 text-xs text-rose-100 flex items-center gap-3 shadow-xl">
          <span>
            No saved Mixamo clips found in <code className="font-mono">public/animations/</code> yet.
          </span>
          <button
            onClick={reloadMixamoClips}
            className="px-2.5 py-1 rounded bg-amber-400 text-black font-black text-[11px]"
          >
            Reload Clips
          </button>
        </div>
      )}

      {/* Format Selection & Bracket Setup Overlay */}
      {!hudHidden && setupOpen && (
        <div className="absolute inset-0 z-30 bg-slate-950/90 backdrop-blur-md p-4 md:p-6 flex flex-col justify-between overflow-y-auto">
          <div className="space-y-3 pb-3 border-b border-white/15">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-black tracking-[0.22em] text-amber-400 uppercase">
                  URC · MIXAMO-ONLY TEST ARENA ({clipCount} SAVED CLIPS)
                </div>
                <div className="text-sm text-slate-300 mt-0.5">
                  Fighters use strictly your saved Mixamo animations—no procedural strikes or movement.
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={reloadMixamoClips}
                  className="px-3 py-2 rounded-lg text-xs font-black bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-400/50"
                >
                  {reloadStatus ?? `Reload Clips (${clipCount})`}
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

          <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.1fr_1fr_0.85fr] gap-4 my-4 flex-1 min-h-0">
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
                  <div className="text-xs text-slate-500 py-6 text-center">
                    ADVANCING TO FINALS
                  </div>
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
                  <BotAvatar p={initialBout.fighterA} mounted={mounted} sizeClass="w-16 h-16 mb-2" />
                  <div className="text-sm font-black text-white truncate max-w-full">
                    {hud.hero.codeName}
                  </div>
                  <div className="text-[10px] text-sky-300 uppercase truncate max-w-full">
                    {hud.hero.specialty}
                  </div>
                </div>

                <div className="text-2xl font-black italic text-amber-400 px-1">VS</div>

                <div className="flex flex-col items-center bg-orange-950/40 border border-orange-500/35 rounded-xl p-3">
                  <BotAvatar p={initialBout.fighterB} mounted={mounted} sizeClass="w-16 h-16 mb-2" />
                  <div className="text-sm font-black text-white truncate max-w-full">
                    {hud.rival.codeName}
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
                  <div className="text-xs text-slate-500 py-6 text-center">
                    ADVANCING TO FINALS
                  </div>
                )}
              </div>
            </div>

            <div className="bg-black/50 border border-white/15 rounded-xl p-3 flex flex-col min-h-0">
              <div className="text-[10px] font-black uppercase tracking-widest text-amber-400 mb-2">
                URC STANDINGS & KOs
              </div>
              <div className="space-y-1.5 overflow-y-auto flex-1 pr-1">
                {topStandings.length > 0 ? (
                  topStandings.map((row, idx) => (
                    <div
                      key={row.id}
                      className="flex items-center justify-between text-[11px] bg-white/5 rounded px-2 py-1"
                    >
                      <span className="truncate font-semibold text-slate-200">
                        #{idx + 1} {row.codeName}
                      </span>
                      <span className="text-[10px] font-mono text-emerald-300 shrink-0 ml-2">
                        {row.wins}W-{row.losses}L · {row.kos}KO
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
            Click any format above or press <span className="text-white font-bold">T</span> to cycle ·
            Press <span className="text-white font-bold">Space</span> to start fighting ·
            Press <span className="text-white font-bold">B</span> anytime to return to setup
          </div>
        </div>
      )}

      {/* Pre-Fight URC VS Face-Off Card */}
      {!hudHidden && !setupOpen && hud.preFightVisible && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/45 backdrop-blur-[2px] z-20 px-4">
          <div className="w-full max-w-3xl bg-slate-950/90 border border-amber-500/40 rounded-2xl p-6 shadow-2xl">
            <div className="text-center mb-4">
              <div className="text-[11px] font-bold tracking-[0.25em] text-amber-400 uppercase">
                MIXAMO-ONLY TEST · {hud.formatLabel} · {hud.roundLabel}
              </div>
              <div className="text-xs text-slate-400 mt-0.5">
                BOUT #{hud.boutNumber} · {clipCount} SAVED CLIPS IN POOL
              </div>
            </div>

            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4">
              <div className="flex items-center gap-3.5 bg-sky-950/35 border border-sky-400/30 rounded-xl p-3">
                {mounted && hud.hero.portraitUrl && (
                  <img
                    src={hud.hero.portraitUrl}
                    alt={hud.hero.name}
                    className="w-20 h-20 rounded-lg object-cover border border-sky-400/40 shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <div className="text-[10px] font-bold uppercase tracking-widest text-sky-400">
                    CORNER A · STREAK {hud.hero.streak}
                  </div>
                  <div className="text-lg font-black text-white truncate">{hud.hero.codeName}</div>
                  <div className="text-[11px] text-slate-300 truncate">{hud.hero.specialty}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">HP {hud.hero.maxHp}</div>
                </div>
              </div>

              <div className="flex flex-col items-center justify-center px-2">
                <span className="text-3xl font-black italic tracking-tighter text-amber-400">
                  VS
                </span>
              </div>

              <div className="flex items-center justify-end gap-3.5 bg-orange-950/35 border border-orange-500/30 rounded-xl p-3 text-right">
                <div className="min-w-0">
                  <div className="text-[10px] font-bold uppercase tracking-widest text-orange-400">
                    STREAK {hud.rival.streak} · CORNER B
                  </div>
                  <div className="text-lg font-black text-white truncate">{hud.rival.codeName}</div>
                  <div className="text-[11px] text-slate-300 truncate">{hud.rival.specialty}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">HP {hud.rival.maxHp}</div>
                </div>
                {mounted && hud.rival.portraitUrl && (
                  <img
                    src={hud.rival.portraitUrl}
                    alt={hud.rival.name}
                    className="w-20 h-20 rounded-lg object-cover border border-orange-500/40 shrink-0"
                  />
                )}
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-white/10 text-center text-[11px] font-semibold tracking-wider text-sky-300 uppercase">
              {hud.upNextText}
            </div>
          </div>
        </div>
      )}

      {/* URC Broadcast Fight HUD */}
      {!hudHidden && (
        <>
          <div className="pointer-events-none absolute top-4 left-6 right-6 flex items-start justify-between gap-6 z-10">
            <div className="w-2/5 max-w-md bg-black/70 backdrop-blur-md border border-sky-400/30 rounded-lg p-2.5 flex items-center gap-3">
              {mounted && hud.hero.portraitUrl && (
                <img
                  src={hud.hero.portraitUrl}
                  alt={hud.hero.name}
                  className="w-14 h-14 rounded-md object-cover border border-sky-400/40 shrink-0"
                />
              )}
              <div className="flex-1 min-w-0">
                <div className="flex justify-between text-xs uppercase tracking-wider mb-1">
                  <span className="font-bold text-sky-300 truncate">{hud.hero.name}</span>
                  <span className="text-slate-300 shrink-0 ml-2">STREAK: {hud.hero.streak}</span>
                </div>
                <div className="w-full h-3 bg-slate-800 rounded overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-sky-500 to-cyan-300 transition-all duration-100"
                    style={{ width: `${(hud.hero.hp / hud.hero.maxHp) * 100}%` }}
                  />
                </div>
                <div className="w-full h-1.5 bg-slate-900 rounded overflow-hidden mt-1.5">
                  <div
                    className="h-full bg-amber-400 transition-all duration-75"
                    style={{ width: `${hud.hero.stamina}%` }}
                  />
                </div>
                <div className="mt-1 text-[10px] uppercase tracking-widest text-amber-300 truncate">
                  MIXAMO CLIP: {hud.hero.mode.replace(/_/g, ' ')}
                </div>
              </div>
            </div>

            <div className="flex flex-col items-center bg-black/75 backdrop-blur-md border border-amber-500/30 rounded-lg px-5 py-2 min-w-[260px]">
              <span className="text-[10px] uppercase tracking-widest text-amber-400 font-bold">
                MIXAMO-ONLY · {clipCount} CLIPS · BOUT #{hud.boutNumber}
              </span>
              <span className="text-2xl font-mono font-bold">{formatClock(hud.roundTime)}</span>
              <span className="text-[11px] font-semibold text-white tracking-wide text-center">
                {hud.statusText}
              </span>
              <span className="mt-1 text-[10px] uppercase tracking-wider text-sky-300 text-center">
                {hud.upNextText}
              </span>
            </div>

            <div className="w-2/5 max-w-md bg-black/70 backdrop-blur-md border border-orange-500/30 rounded-lg p-2.5 flex items-center justify-end gap-3">
              <div className="flex-1 min-w-0">
                <div className="flex justify-between text-xs uppercase tracking-wider mb-1">
                  <span className="text-slate-300 shrink-0 mr-2">STREAK: {hud.rival.streak}</span>
                  <span className="font-bold text-orange-400 truncate">{hud.rival.name}</span>
                </div>
                <div className="w-full h-3 bg-slate-800 rounded overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-l from-red-600 to-orange-400 transition-all duration-100 ml-auto"
                    style={{ width: `${(hud.rival.hp / hud.rival.maxHp) * 100}%` }}
                  />
                </div>
                <div className="w-full h-1.5 bg-slate-900 rounded overflow-hidden mt-1.5">
                  <div
                    className="h-full bg-amber-400 transition-all duration-75 ml-auto"
                    style={{ width: `${hud.rival.stamina}%` }}
                  />
                </div>
                <div className="mt-1 text-right text-[10px] uppercase tracking-widest text-amber-300 truncate">
                  MIXAMO CLIP: {hud.rival.mode.replace(/_/g, ' ')}
                </div>
              </div>
              {mounted && hud.rival.portraitUrl && (
                <img
                  src={hud.rival.portraitUrl}
                  alt={hud.rival.name}
                  className="w-14 h-14 rounded-md object-cover border border-orange-500/40 shrink-0"
                />
              )}
            </div>
          </div>

          <div className="absolute bottom-5 left-1/2 -translate-x-1/2 flex flex-wrap items-center justify-center gap-2 bg-black/80 backdrop-blur-md border border-white/15 rounded-xl px-3 py-2 max-w-[95vw] z-10">
            <button
              onClick={() => setPlaying((p) => !p)}
              className={`px-3 py-1 rounded-md text-xs font-bold ${
                playing ? 'bg-red-600' : 'bg-emerald-600'
              }`}
            >
              {playing ? 'Pause' : 'Play'}
            </button>
            <button
              onClick={reloadMixamoClips}
              className="px-2.5 py-1 rounded-md text-xs font-black bg-amber-500 text-black"
              title="Re-fetch public/animations/manifest.json after saving new clips"
            >
              {reloadStatus ?? `Reload Clips (${clipCount})`}
            </button>
            <button
              onClick={() => {
                setSetupOpen((prev) => {
                  const next = !prev
                  if (next) setPlaying(false)
                  return next
                })
              }}
              className="px-2.5 py-1 rounded-md text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/50"
            >
              Setup & Bracket (B)
            </button>
            <button
              onClick={cycleEnvironment}
              className="px-2.5 py-1 rounded-md text-xs font-bold bg-slate-800 text-sky-400 border border-sky-600/50"
            >
              Env: {ENV_PRESETS[envKey].label} (E)
            </button>
            <button
              onClick={toggleRecording}
              className={`px-2.5 py-1 rounded-md text-xs font-bold border ${
                isRecording ? 'bg-red-600 border-red-300' : 'bg-slate-900 border-red-500/60'
              }`}
            >
              {isRecording ? `Stop (${formatClock(recSeconds)})` : 'Rec 1080p (R)'}
            </button>
            <button
              onClick={() => setPlaybackSpeed((s) => (s < 0.8 ? 1 : 0.25))}
              className="px-2.5 py-1 rounded-md text-xs font-bold bg-slate-800 text-amber-300"
            >
              {playbackSpeed < 0.8 ? '0.25x' : '1.0x'} (S)
            </button>
            <button
              onClick={() => setAudioEnabled((a) => !a)}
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