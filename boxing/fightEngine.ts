import * as THREE from 'three'
import { BoxerRig } from './types'
import { Participant, PARTICIPANTS } from './characters'
import { buildBoxer } from './buildBoxer'
import { getBotPortrait } from './botPortraits'
import {
  createFootPinState,
  enforceFloorContact,
  FootPinState,
  pinStanceFootAndGround,
} from './ik'
import { applyKnockdownFallPose, applyTechnicalStandUpPose } from './animations'
import { applyClipPose, fetchAllArenaClips, RawClipData } from './clipPlayer'
import { ArenaRecorder } from './arenaRecorder'
import { CameraMode, DirectorBot, EnvPresetKey, ImpactSeverity } from './directorBot'
import {
  BracketSlot,
  FighterRecord,
  TournamentEngine,
  TournamentFormat,
} from './tournamentEngine'

// ============================================================================
// 1. LIVE COMBAT TUNING KNOBS (Edit these first to adjust fight feel)
// ============================================================================
const COMBAT_TUNING = {
  canvasY: 0.25,
  arenaRadius: 4.5,
  ringWalkLimit: 3.25,
  preFightSec: 2.0,
  minBodySeparationM: 0.86,

  // AI Reaction & Defense
  baseReactionDelaySec: 0.14,
  blockChipDamageMult: 0.2,
  counterWindowSec: 0.28,
  whiffPunishChance: 0.72,
  mirrorAttackChance: 0.22,

  // Ringcraft Speeds (m/s)
  runSpeed: 2.45,
  stepSpeed: 1.75,
  circleSpeed: 0.95,
  retreatSpeed: 1.15,
  staminaRegenPerSec: 21,
}

const FLOOR_SURFACE_Y = COMBAT_TUNING.canvasY + 0.02

// ============================================================================
// 2. TYPES & CLIP CLASSIFICATION
// ============================================================================
type ClipRole = 'idle' | 'walk' | 'block' | 'dodge' | 'knockdown' | 'attack'
type TacticalIntent = 'idle' | 'advance' | 'circle' | 'retreat' | 'attack' | 'block' | 'dodge'

interface StrikeSpec {
  effectiveDuration: number
  staminaCost: number
  damage: number
  hitStop: number
  target: 'head' | 'body' | 'legs'
  hand: 'left' | 'right' | 'both' | 'leftFoot' | 'rightFoot' | 'bothFeet'
  severity: 'light' | 'heavy' | 'crushing'
  windows: [number, number][]
  idealRangeM: number
  tripsOnHit?: boolean
  hitsDowned?: boolean
}

interface ArenaClip extends RawClipData {
  role: ClipRole
  strikeSpec?: StrikeSpec
}

interface ClipCatalog {
  all: ArenaClip[]
  idles: ArenaClip[]
  walks: ArenaClip[]
  blocks: ArenaClip[]
  dodges: ArenaClip[]
  knockdowns: ArenaClip[]
  attacks: ArenaClip[]
}

interface FighterIdentityOverrides {
  styleWeights?: Record<string, number>
  favoriteMoves?: string[]
  bannedMoves?: string[]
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
  intent: TacticalIntent
  activeClip: ArenaClip | null
  activeStrikeSpec: StrikeSpec | undefined
  stanceSign: 1 | -1
  baseStanceSign: 1 | -1
  actionTime: number
  actionDuration: number
  loopClip: boolean
  circleDir: 1 | -1
  lastAttackName: string
  oppRecentCategories: string[]
  reactedToOppActionId: number
  actionCounter: number
  counterWindowTimer: number
  exchangeCount: number
  hitWindowsUsed: Set<number>
  knockdownState: 'none' | 'falling' | 'down' | 'standing'
  knockdownTimer: number
  knockdownClip: ArenaClip | null
  slamPlayed: boolean
  recoilPitch: number
  recoilYaw: number
  recoilPitchVel: number
  recoilYawVel: number
  streak: number
}

export interface FighterHudCard {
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
  intent: string
}

export interface HudSnapshot {
  format: TournamentFormat
  formatLabel: string
  boutNumber: number
  roundLabel: string
  remainingCount: number
  upNextText: string
  roundTime: number
  statusText: string
  preFightVisible: boolean
  clipCount: number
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

export interface EngineCallbacks {
  onHudSync: (snapshot: HudSnapshot) => void
  onAudioUnlock: () => void
  onImpactFlash: (alpha: number) => void
  onRecordingStateChange: (isRecording: boolean, elapsedSeconds: number) => void
  onCameraModeChange: (mode: CameraMode) => void
  onPlayingChange: (playing: boolean) => void
  onSetupOpenChange: (open: boolean) => void
}

function resolveRole(clip: RawClipData): ClipRole {
  const cat = clip.category.toLowerCase()
  if (cat === 'idle') return 'idle'
  if (cat === 'walk') return 'walk'
  if (cat === 'block') return 'block'
  if (cat === 'dodge') return 'dodge'
  if (cat === 'knockdown') return 'knockdown'
  return 'attack'
}

function buildStrikeSpec(clip: RawClipData, role: ClipRole): StrikeSpec | undefined {
  if (role !== 'attack') return undefined

  const name = clip.moveName.toLowerCase()
  const tags = clip.tags
  const isCombo = clip.category === 'combo' || tags.includes('combo')
  const isSweep = tags.includes('sweep') || /sweep/.test(name)
  const isKick =
    clip.category === 'kick' ||
    tags.includes('kick') ||
    clip.strikeLimb === 'leftFoot' ||
    clip.strikeLimb === 'rightFoot'
  const isSnappy = tags.includes('snappy') || clip.durationSec <= 0.78
  const isHeavy = tags.includes('heavy') || tags.includes('power')
  const isAerial = tags.includes('aerial') || tags.includes('flashy')

  const speedScale = isCombo
    ? 1.15
    : clip.durationSec > 1.35
      ? 1.28
      : clip.durationSec > 0.95
        ? 1.15
        : 1.05
  const effectiveDuration = Math.max(0.32, clip.durationSec / speedScale)

  const hand: StrikeSpec['hand'] = isCombo
    ? isKick
      ? 'bothFeet'
      : 'both'
    : clip.strikeLimb === 'leftFist'
      ? 'left'
      : clip.strikeLimb === 'rightFist'
        ? 'right'
        : clip.strikeLimb === 'leftFoot'
          ? 'leftFoot'
          : 'rightFoot'

  const hitU = THREE.MathUtils.clamp(clip.impactU, 0.12, 0.88)
  let windows: [number, number][]
  if (isCombo) {
    const hits = clip.durationSec > 3.2 ? 4 : 3
    windows = []
    for (let i = 0; i < hits; i++) {
      const center = THREE.MathUtils.lerp(0.18, 0.82, i / Math.max(1, hits - 1))
      windows.push([Math.max(0.06, center - 0.08), Math.min(0.95, center + 0.09)])
    }
  } else {
    windows = [[Math.max(0.06, hitU - 0.12), Math.min(0.95, hitU + 0.14)]]
  }

  const target: StrikeSpec['target'] = isSweep
    ? 'legs'
    : /body|gut|quad/.test(name)
      ? 'body'
      : 'head'

  const idealRangeM = isSweep
    ? 1.22
    : isKick
      ? isAerial
        ? 1.48
        : 1.36
      : clip.category === 'elbow'
        ? 0.98
        : isCombo
          ? 1.14
          : 1.08

  return {
    effectiveDuration,
    staminaCost: isCombo ? 17 : isAerial ? 18 : isKick ? 14 : isSnappy ? 7 : 11,
    damage: isCombo ? 7 : isSweep ? 11 : isAerial ? 23 : isKick ? 19 : isSnappy ? 8 : isHeavy ? 15 : 11,
    hitStop: isAerial || isKick ? 0.052 : isHeavy ? 0.042 : 0.026,
    target,
    hand,
    severity: isAerial || isKick || isHeavy ? 'crushing' : isSnappy ? 'light' : 'heavy',
    windows,
    idealRangeM,
    tripsOnHit: isSweep,
    hitsDowned: clip.dummyDown,
  }
}

function buildCatalog(rawClips: RawClipData[]): ClipCatalog {
  const all: ArenaClip[] = rawClips.map((c) => {
    const role = resolveRole(c)
    return { ...c, role, strikeSpec: buildStrikeSpec(c, role) }
  })
  return {
    all,
    idles: all.filter((c) => c.role === 'idle'),
    walks: all.filter((c) => c.role === 'walk'),
    blocks: all.filter((c) => c.role === 'block'),
    dodges: all.filter((c) => c.role === 'dodge'),
    knockdowns: all.filter((c) => c.role === 'knockdown'),
    attacks: all.filter((c) => c.role === 'attack'),
  }
}

function scoreClipForFighter(clip: ArenaClip, profile: Participant): number {
  const ext = profile as Participant & FighterIdentityOverrides
  if (ext.bannedMoves?.includes(clip.moveName)) return 0

  let score = 1.0
  if (ext.favoriteMoves?.includes(clip.moveName)) score *= 5.5

  if (ext.styleWeights) {
    for (const tag of clip.tags) {
      const mult = ext.styleWeights[tag]
      if (typeof mult === 'number') score *= Math.max(0, mult)
    }
  }

  const spec = profile.specialty.toLowerCase()
  const mw = profile.moveWeights

  if (clip.tags.includes('heavy') || clip.tags.includes('power') || clip.tags.includes('brawler')) {
    if (/slugger|brawler|heavy|power|destroyer/.test(spec)) score *= 2.2
    if ((mw.overhand_right ?? 0) >= 2 || (mw.gut_punch ?? 0) >= 2) score *= 1.4
  }
  if (clip.tags.includes('snappy') || clip.tags.includes('technical')) {
    if (/boxer|technical|counter|speed|sniper/.test(spec)) score *= 2.2
    if ((mw.power_jab ?? 0) >= 2 || (mw.check_hook ?? 0) >= 2) score *= 1.4
  }
  if (clip.category === 'kick' || clip.tags.includes('flashy')) {
    if (/kick|taekwondo|muay|acrobat|ninja|capoeira/.test(spec)) score *= 2.4
    if ((mw.roundhouse_kick ?? 0) >= 2 || (mw.front_kick ?? 0) >= 2) score *= 1.5
  }
  if (clip.category === 'combo' || clip.tags.includes('combo')) {
    if ((mw.combo_123 ?? 0) >= 1.5 || (mw.combo_body_head ?? 0) >= 1.5) score *= 1.6
  }
  return score
}

// ============================================================================
// 3. FIGHT BRAIN (Windup Reads, Mirrored Blocks, Counters, Ringcraft)
// ============================================================================
function pickWeighted<T>(items: { item: T; w: number }[]): T {
  const total = items.reduce((s, x) => s + x.w, 0)
  let r = Math.random() * total
  for (const x of items) {
    r -= x.w
    if (r <= 0) return x.item
  }
  return items[0].item
}

function pickIdleClip(catalog: ClipCatalog, preferBouncy: boolean): ArenaClip | null {
  if (catalog.idles.length === 0) return catalog.attacks[0] ?? null
  if (preferBouncy) {
    const bouncy = catalog.idles.find((c) => c.tags.includes('snappy'))
    if (bouncy) return bouncy
  }
  return catalog.idles[Math.floor(Math.random() * catalog.idles.length)]
}

function assignFighterClip(
  f: FighterAgent,
  intent: TacticalIntent,
  clip: ArenaClip | null,
  opts: { duration?: number; stanceSign?: 1 | -1; loopClip?: boolean } = {}
) {
  f.intent = intent
  f.activeClip = clip
  f.stanceSign = opts.stanceSign ?? f.baseStanceSign
  f.actionTime = 0
  f.loopClip = Boolean(opts.loopClip)
  f.hitWindowsUsed.clear()
  f.actionCounter++

  if (intent === 'attack' && clip?.strikeSpec) {
    f.activeStrikeSpec = clip.strikeSpec
    f.actionDuration = opts.duration ?? clip.strikeSpec.effectiveDuration
    f.lastAttackName = clip.moveName
    f.stamina = Math.max(0, f.stamina - clip.strikeSpec.staminaCost)
    f.exchangeCount++
  } else {
    f.activeStrikeSpec = undefined
    f.actionDuration = opts.duration ?? clip?.durationSec ?? 0.45
  }
}

function fireCounterAttack(self: FighterAgent, dist: number, catalog: ClipCatalog): boolean {
  if (catalog.attacks.length === 0) return false
  const fastPool = catalog.attacks.filter(
    (c) =>
      c.strikeSpec &&
      (c.tags.includes('snappy') || c.strikeSpec.effectiveDuration <= 0.85) &&
      Math.abs(c.strikeSpec.idealRangeM - dist) < 0.5
  )
  const pool = fastPool.length > 0 ? fastPool : catalog.attacks

  const weighted = pool
    .filter((c) => c.moveName !== self.lastAttackName || pool.length === 1)
    .map((clip) => ({
      item: clip,
      w: Math.max(0.15, scoreClipForFighter(clip, self.profile)),
    }))

  const chosen = pickWeighted(weighted)
  const mirrorSign: 1 | -1 =
    Math.random() < 0.25 ? (self.baseStanceSign === 1 ? -1 : 1) : self.baseStanceSign
  assignFighterClip(self, 'attack', chosen, { stanceSign: mirrorSign })
  return true
}

function triggerMatchedDefense(self: FighterAgent, opp: FighterAgent, catalog: ClipCatalog): boolean {
  const oppClip = opp.activeClip!
  const oppSpec = opp.activeStrikeSpec!

  // Mirror defender's block/dodge to match the side the incoming strike is arriving from
  const incomingIsLeft =
    (oppClip.strikeLimb.startsWith('left') && opp.stanceSign === 1) ||
    (oppClip.strikeLimb.startsWith('right') && opp.stanceSign === -1)
  const mirrorBlockSign: 1 | -1 = incomingIsLeft ? 1 : -1

  if (
    catalog.dodges.length > 0 &&
    self.stamina > 28 &&
    (oppSpec.tripsOnHit || (oppSpec.severity === 'crushing' && Math.random() < 0.24))
  ) {
    const dodge = catalog.dodges[Math.floor(Math.random() * catalog.dodges.length)]
    assignFighterClip(self, 'dodge', dodge, {
      duration: Math.min(dodge.durationSec * 0.82, 1.15),
      stanceSign: mirrorBlockSign,
    })
    return true
  }

  if (catalog.blocks.length === 0) return false

  let preferred = catalog.blocks
  if (oppSpec.target === 'body' || oppClip.category === 'combo') {
    const shells = catalog.blocks.filter((b) => b.tags.includes('shell'))
    if (shells.length > 0) preferred = shells
  } else if (
    oppSpec.severity === 'light' ||
    oppClip.category === 'strike' ||
    oppClip.category === 'cross'
  ) {
    const parries = catalog.blocks.filter((b) => b.tags.includes('parry'))
    if (parries.length > 0) preferred = parries
  } else {
    const highGuards = catalog.blocks.filter((b) => b.tags.includes('high_guard'))
    if (highGuards.length > 0) preferred = highGuards
  }

  const chosenBlock = preferred[Math.floor(Math.random() * preferred.length)]
  const blockDur = Math.max(0.42, Math.min(0.78, opp.actionDuration * 0.62))
  assignFighterClip(self, 'block', chosenBlock, {
    duration: blockDur,
    stanceSign: mirrorBlockSign,
  })
  return true
}

function tryReactiveInterrupt(
  self: FighterAgent,
  opp: FighterAgent,
  dist: number,
  catalog: ClipCatalog
): boolean {
  if (self.knockdownState !== 'none' || opp.knockdownState !== 'none') return false

  // Instant counter right after a clean block
  if (self.counterWindowTimer > 0 && self.intent === 'block' && self.actionTime > 0.16) {
    self.counterWindowTimer = 0
    if (dist < 1.55 && self.stamina > 12) {
      return fireCounterAttack(self, dist, catalog)
    }
  }

  const isNeutral =
    self.intent === 'idle' ||
    self.intent === 'circle' ||
    self.intent === 'advance' ||
    self.intent === 'retreat'
  if (!isNeutral) return false

  if (opp.intent === 'attack' && opp.activeClip && opp.activeStrikeSpec) {
    const oppU = opp.actionTime / Math.max(0.05, opp.actionDuration)
    const impactU = opp.activeClip.impactU

    // A) Whiff punish during opponent's missed follow-through
    const recoveryLeft = (1 - oppU) * opp.actionDuration
    if (
      oppU > impactU + 0.12 &&
      recoveryLeft > 0.24 &&
      opp.hitWindowsUsed.size === 0 &&
      dist < 1.52 &&
      self.stamina > 14 &&
      self.reactedToOppActionId !== opp.actionCounter
    ) {
      self.reactedToOppActionId = opp.actionCounter
      if (Math.random() < COMBAT_TUNING.whiffPunishChance) {
        return fireCounterAttack(self, dist, catalog)
      }
    }

    // B) Windup read with fatigue-scaled human reaction gate
    const fatiguePenalty = (1 - self.stamina / self.maxStamina) * 0.12
    const reactionDelay = COMBAT_TUNING.baseReactionDelaySec + fatiguePenalty
    const timeToImpact = (impactU - oppU) * opp.actionDuration

    if (
      opp.actionTime >= reactionDelay &&
      timeToImpact > 0.06 &&
      timeToImpact < 0.65 &&
      dist < opp.activeStrikeSpec.idealRangeM + 0.42 &&
      self.reactedToOppActionId !== opp.actionCounter
    ) {
      self.reactedToOppActionId = opp.actionCounter
      const repeats = self.oppRecentCategories.filter(
        (c) => c === opp.activeClip?.category
      ).length
      const baseReadChance =
        opp.activeStrikeSpec.severity === 'crushing'
          ? 0.62
          : opp.activeStrikeSpec.severity === 'heavy'
            ? 0.48
            : 0.3
      const defenseChance = Math.min(0.84, baseReadChance + repeats * 0.12)

      if (self.stamina > 8 && Math.random() < defenseChance) {
        return triggerMatchedDefense(self, opp, catalog)
      }
    }
  }

  // Stop running as soon as we enter strike range
  if (self.intent === 'advance' && dist <= 1.28) {
    decideNextTacticalAction(self, opp, dist, catalog)
    return true
  }
  return false
}

function decideNextTacticalAction(
  self: FighterAgent,
  opp: FighterAgent,
  dist: number,
  catalog: ClipCatalog
) {
  if (catalog.all.length === 0) {
    assignFighterClip(self, 'idle', null, { duration: 0.4 })
    return
  }

  if (opp.knockdownState !== 'none') {
    assignFighterClip(self, dist < 1.5 ? 'retreat' : 'idle', pickIdleClip(catalog, false), {
      duration: 0.55,
      loopClip: true,
    })
    return
  }

  if (dist > 1.72) {
    const walkClip = catalog.walks[0] ?? pickIdleClip(catalog, true)
    assignFighterClip(self, 'advance', walkClip, { duration: 0.48, loopClip: true })
    return
  }

  const needsBreather =
    self.stamina < 20 || (self.exchangeCount >= 2 && Math.random() < 0.52)
  if (needsBreather) {
    self.exchangeCount = 0
    self.circleDir = Math.random() > 0.5 ? 1 : -1
    const moveIntent: TacticalIntent = dist < 1.05 && Math.random() < 0.55 ? 'retreat' : 'circle'
    assignFighterClip(self, moveIntent, pickIdleClip(catalog, self.stamina > 35), {
      duration: 0.5 + Math.random() * 0.45,
      loopClip: true,
    })
    return
  }

  if (dist > 1.48 && Math.random() < 0.38) {
    const walkClip = catalog.walks[0] ?? pickIdleClip(catalog, true)
    assignFighterClip(self, 'advance', walkClip, { duration: 0.28, loopClip: true })
    return
  }

  if (catalog.attacks.length === 0) {
    assignFighterClip(self, 'idle', pickIdleClip(catalog, false), { duration: 0.4, loopClip: true })
    return
  }

  const oppLowStamina = opp.stamina < 24
  const weightedAttacks = catalog.attacks.map((clip) => {
    const spec = clip.strikeSpec!
    let w = Math.max(0.1, scoreClipForFighter(clip, self.profile))
    if (clip.moveName === self.lastAttackName) w *= 0.12

    const rangeError = Math.abs(spec.idealRangeM - dist)
    w *= Math.exp(-rangeError * rangeError * 3.8)

    if (clip.category === 'combo' && (oppLowStamina || opp.hp < opp.maxHp * 0.45)) w *= 1.8
    if (clip.tags.includes('aerial')) w *= self.stamina > 45 ? 0.55 : 0.12
    if (self.stamina < spec.staminaCost + 6) w *= 0.2
    return { item: clip, w }
  })

  const chosen = pickWeighted(weightedAttacks)
  const stanceSign: 1 | -1 =
    Math.random() < COMBAT_TUNING.mirrorAttackChance
      ? self.baseStanceSign === 1
        ? -1
        : 1
      : self.baseStanceSign

  assignFighterClip(self, 'attack', chosen, { stanceSign })
}

// ============================================================================
// 4. PHYSICS & SIMULATION ENGINE
// ============================================================================
const _fistL = new THREE.Vector3()
const _fistR = new THREE.Vector3()
const _weaponPos = new THREE.Vector3()
const _targetPos = new THREE.Vector3()
const _guardA = new THREE.Vector3()
const _guardB = new THREE.Vector3()
const _contactPos = new THREE.Vector3()
const _dir = new THREE.Vector3()

function preventArmOverlap(rig: BoxerRig) {
  rig.root.updateMatrixWorld(true)
  rig.leftFist.getWorldPosition(_fistL)
  rig.rightFist.getWorldPosition(_fistR)
  const dist = _fistL.distanceTo(_fistR)
  if (dist < 0.22) {
    const pushOut = (0.22 - dist) * 1.4
    rig.leftShoulder.rotation.z += pushOut
    rig.rightShoulder.rotation.z -= pushOut
    rig.root.updateMatrixWorld(true)
  }
}

function resolveBodySeparation(a: FighterAgent, b: FighterAgent) {
  const isDown = a.knockdownState !== 'none' || b.knockdownState !== 'none'
  const minDist = isDown ? 0.72 : COMBAT_TUNING.minBodySeparationM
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

export class FightEngine {
  private mount: HTMLElement
  private callbacks: EngineCallbacks
  private renderer: THREE.WebGLRenderer
  private scene: THREE.Scene
  private camera: THREE.PerspectiveCamera
  private director: DirectorBot
  private recorder: ArenaRecorder
  private engine: TournamentEngine

  private catalog: ClipCatalog = buildCatalog([])
  private hero!: FighterAgent
  private rival!: FighterAgent
  private heroPortrait = ''
  private rivalPortrait = ''

  private playing = false
  private setupOpen = true
  private playbackSpeed = 1
  private cameraMode: CameraMode = 'free'
  private envKey: EnvPresetKey = 'underground'

  private preFightTimer = COMBAT_TUNING.preFightSec
  private roundTime = 0
  private simTime = 0
  private hitStopTimer = 0
  private slowMoTimer = 0
  private boutEndTimer = 0
  private clashCooldown = 0
  private cutIndex = 0
  private statusText = ''
  private pendingResult: { winner: FighterAgent; loser: FighterAgent } | null = null

  private raf = 0
  private disposed = false
  private lastFrame = 0
  private lastHudSync = 0

  constructor(
    mount: HTMLElement,
    initialFormat: TournamentFormat,
    initialEnv: EnvPresetKey,
    callbacks: EngineCallbacks
  ) {
    this.mount = mount
    this.callbacks = callbacks
    this.envKey = initialEnv
    this.engine = new TournamentEngine(initialFormat, PARTICIPANTS)

    mount.innerHTML = ''
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    })
    this.renderer.setSize(window.innerWidth, window.innerHeight)
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.domElement.style.display = 'block'
    this.renderer.domElement.style.width = '100%'
    this.renderer.domElement.style.height = '100%'
    mount.appendChild(this.renderer.domElement)

    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(
      38,
      window.innerWidth / window.innerHeight,
      0.1,
      200
    )
    this.camera.position.set(0, 2.2, 3.8)
    this.scene.add(this.camera)

    this.director = new DirectorBot({
      scene: this.scene,
      camera: this.camera,
      renderer: this.renderer,
      canvasY: COMBAT_TUNING.canvasY,
      arenaRadius: COMBAT_TUNING.arenaRadius,
      initialEnv,
      onAudioUnlock: callbacks.onAudioUnlock,
      onImpactFlash: callbacks.onImpactFlash,
    })

    this.recorder = new ArenaRecorder({
      renderer: this.renderer,
      camera: this.camera,
      getAudioStream: this.director.getAudioStream,
      ensureAudio: this.director.ensureAudio,
      getCameraMode: () => this.cameraMode,
      setCameraMode: (mode) => {
        this.cameraMode = mode
        callbacks.onCameraModeChange(mode)
      },
      isPlaying: () => this.playing,
      setPlaying: (val) => {
        this.playing = val
        callbacks.onPlayingChange(val)
      },
      onStateChange: ({ isRecording, elapsedSeconds }) => {
        callbacks.onRecordingStateChange(isRecording, elapsedSeconds)
      },
    })

    const startBout = this.engine.getCurrentBout()
    this.hero = this.spawnAgent('hero', startBout.fighterA, -1.05, Math.PI * 0.5, 0)
    this.rival = this.spawnAgent('rival', startBout.fighterB, 1.05, -Math.PI * 0.5, 0)
    this.heroPortrait = getBotPortrait(this.hero.profile)
    this.rivalPortrait = getBotPortrait(this.rival.profile)
    this.statusText = `${startBout.roundLabel} — ${this.hero.profile.archetype.name} VS ${this.rival.profile.archetype.name}`

    window.addEventListener('pointerdown', this.unlockAudio)
    window.addEventListener('keydown', this.unlockAudio)
    window.addEventListener('resize', this.onResize)

    void this.reloadClips()
    this.lastFrame = performance.now()
    this.syncHudNow()
    this.raf = requestAnimationFrame(this.tick)
  }

  public async reloadClips(): Promise<number> {
    const raw = await fetchAllArenaClips()
    this.catalog = buildCatalog(raw)
    if (this.catalog.idles.length > 0) {
      if (!this.hero.activeClip) {
        assignFighterClip(this.hero, 'idle', this.catalog.idles[0], { duration: 0.6, loopClip: true })
      }
      if (!this.rival.activeClip) {
        assignFighterClip(this.rival, 'idle', this.catalog.idles[0], { duration: 0.6, loopClip: true })
      }
    }
    this.syncHudNow()
    return this.catalog.all.length
  }

  public setPlaying(val: boolean) { this.playing = val }
  public setSetupOpen(val: boolean) { this.setupOpen = val; this.syncHudNow() }
  public setAudioEnabled(val: boolean) { this.director.setAudioEnabled(val) }
  public setPlaybackSpeed(speed: number) { this.playbackSpeed = speed; this.director.setPlaybackSpeed(speed) }
  public setCameraMode(mode: CameraMode) { this.cameraMode = mode }
  public setEnvironment(env: EnvPresetKey) {
    if (this.envKey === env) return
    this.envKey = env
    this.director.setEnvironment(env)
  }
  public setTournamentFormat(format: TournamentFormat) {
    this.engine.reset(format, PARTICIPANTS)
    const bout = this.engine.getCurrentBout()
    this.loadBoutIntoArena(bout.fighterA, bout.fighterB)
    this.syncHudNow()
  }
  public toggleRecording() {
    if (this.recorder.isRecording) this.recorder.stop()
    else this.recorder.start()
  }
  public dispose() {
    this.disposed = true
    cancelAnimationFrame(this.raf)
    this.recorder.dispose()
    this.director.dispose()
    window.removeEventListener('pointerdown', this.unlockAudio)
    window.removeEventListener('keydown', this.unlockAudio)
    window.removeEventListener('resize', this.onResize)
    this.renderer.dispose()
    this.mount.innerHTML = ''
  }

  private unlockAudio = () => this.director.ensureAudio()
  private onResize = () => {
    if (!this.recorder.isRecording) this.recorder.restoreViewportResolution()
  }

  private spawnAgent(
    side: 'hero' | 'rival',
    profile: Participant,
    startX: number,
    yaw: number,
    streak = 0
  ): FighterAgent {
    const rig = buildBoxer(this.scene, profile.archetype)
    this.director.registerFighter(rig)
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
      intent: 'idle',
      activeClip: this.catalog.idles[0] ?? null,
      activeStrikeSpec: undefined,
      stanceSign: 1,
      baseStanceSign: 1,
      actionTime: 0,
      actionDuration: 0.45,
      loopClip: true,
      circleDir: side === 'hero' ? 1 : -1,
      lastAttackName: '',
      oppRecentCategories: [],
      reactedToOppActionId: -1,
      actionCounter: 0,
      counterWindowTimer: 0,
      exchangeCount: 0,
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

  private loadBoutIntoArena(
    nextA: Participant,
    nextB: Participant,
    prevHero?: FighterAgent,
    prevRival?: FighterAgent
  ) {
    this.preFightTimer = COMBAT_TUNING.preFightSec
    this.roundTime = 0
    this.boutEndTimer = 0
    this.slowMoTimer = 0
    this.pendingResult = null
    this.director.reset()

    const heroStreak =
      prevHero?.profile.id === nextA.id
        ? prevHero.streak
        : prevRival?.profile.id === nextA.id
          ? prevRival.streak
          : 0
    const rivalStreak =
      prevRival?.profile.id === nextB.id
        ? prevRival.streak
        : prevHero?.profile.id === nextB.id
          ? prevHero.streak
          : 0

    this.scene.remove(this.hero.rig.root)
    this.scene.remove(this.rival.rig.root)

    this.hero = this.spawnAgent('hero', nextA, -1.05, Math.PI * 0.5, heroStreak)
    this.rival = this.spawnAgent('rival', nextB, 1.05, -Math.PI * 0.5, rivalStreak)
    this.heroPortrait = getBotPortrait(this.hero.profile)
    this.rivalPortrait = getBotPortrait(this.rival.profile)

    const snap = this.engine.getSnapshot()
    this.statusText = `${snap.roundLabel} — ${this.hero.profile.archetype.name} VS ${this.rival.profile.archetype.name}`
  }

  private commitBoutOutcomeAndNext() {
    if (!this.pendingResult) return
    const { winner, loser } = this.pendingResult
    const outcome = this.engine.recordBoutResult(winner.profile.id, loser.profile.id, this.roundTime)

    if (outcome.isChampionshipComplete && outcome.champion) {
      this.statusText = `URC CHAMPION CROWNED: ${outcome.champion.name}!`
      this.engine.reset()
      const fresh = this.engine.getCurrentBout()
      this.loadBoutIntoArena(fresh.fighterA, fresh.fighterB)
      this.setupOpen = true
      this.playing = false
      this.callbacks.onSetupOpenChange(true)
      this.callbacks.onPlayingChange(false)
      this.syncHudNow()
      return
    }
    this.loadBoutIntoArena(outcome.fighterA, outcome.fighterB, this.hero, this.rival)
  }

  private getWeaponNodes(attacker: FighterAgent): THREE.Object3D[] {
    const spec = attacker.activeStrikeSpec
    if (!spec) return []
    const m = attacker.stanceSign === -1
    switch (spec.hand) {
      case 'left':
        return [m ? attacker.rig.rightFist : attacker.rig.leftFist]
      case 'right':
        return [m ? attacker.rig.leftFist : attacker.rig.rightFist]
      case 'leftFoot':
        return [m ? attacker.rig.rightBall : attacker.rig.leftBall]
      case 'rightFoot':
        return [m ? attacker.rig.leftBall : attacker.rig.rightBall]
      case 'bothFeet':
        return [attacker.rig.leftBall, attacker.rig.rightBall]
      default:
        return [attacker.rig.leftFist, attacker.rig.rightFist]
    }
  }

  private checkMidAirClash() {
    if (this.clashCooldown > 0) return
    if (!this.hero.activeStrikeSpec || !this.rival.activeStrikeSpec) return

    const aWeapons = this.getWeaponNodes(this.hero)
    const bWeapons = this.getWeaponNodes(this.rival)

    for (const wa of aWeapons) {
      wa.getWorldPosition(_weaponPos)
      for (const wb of bWeapons) {
        wb.getWorldPosition(_targetPos)
        if (_weaponPos.distanceTo(_targetPos) < 0.24) {
          this.clashCooldown = 0.38
          _contactPos.copy(_weaponPos).lerp(_targetPos, 0.5)
          _dir.set(0, 1, 0)
          this.director.onImpact({ pos: _contactPos, dir: _dir, severity: 'clash' })
          this.hitStopTimer = 0.038
          this.hero.recoilPitchVel -= 4.2
          this.rival.recoilPitchVel -= 4.2
          this.statusText = 'URC STEEL CLASH!'
          return
        }
      }
    }
  }

  private checkStrikeHit(attacker: FighterAgent, defender: FighterAgent) {
    const spec = attacker.activeStrikeSpec
    if (!spec || attacker.intent !== 'attack') return
    if (defender.knockdownState !== 'none' && !spec.hitsDowned) return

    const u = attacker.actionTime / Math.max(0.001, attacker.actionDuration)
    const weapons = this.getWeaponNodes(attacker)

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

      for (const w of weapons) {
        w.getWorldPosition(_weaponPos)
        const distToHurt = _weaponPos.distanceTo(_targetPos)
        const distToGuard = Math.min(_weaponPos.distanceTo(_guardA), _weaponPos.distanceTo(_guardB))

        const hurtRadius = isLegs ? 0.44 : isBody ? 0.36 : 0.33
        const isBlocking = defender.intent === 'block'
        const guardRadius =
          defender.knockdownState !== 'none' || isLegs ? 0 : isBlocking ? 0.34 : 0.14

        const hitGuard =
          guardRadius > 0 && (isBlocking || (distToGuard <= guardRadius && distToGuard < distToHurt))
        const hitClean = distToHurt <= hurtRadius

        if (!hitClean && !(isBlocking && distToGuard <= guardRadius)) continue

        attacker.hitWindowsUsed.add(idx)

        if (attacker.activeClip) {
          defender.oppRecentCategories.push(attacker.activeClip.category)
          if (defender.oppRecentCategories.length > 5) defender.oppRecentCategories.shift()
        }

        if (defender.knockdownState === 'none' && defender.intent === 'dodge') {
          this.statusText = `${defender.profile.archetype.name} EVADES!`
          return
        }

        const blocked = isBlocking || (hitGuard && !hitClean)
        const dmg = blocked ? spec.damage * COMBAT_TUNING.blockChipDamageMult : spec.damage
        defender.hp = Math.max(0, defender.hp - dmg)

        if (blocked && defender.knockdownState === 'none') {
          defender.counterWindowTimer = COMBAT_TUNING.counterWindowSec
          this.statusText = `${defender.profile.archetype.name} BLOCKS!`
        }

        if (isBody || isLegs) defender.bodyDamage = Math.min(1, defender.bodyDamage + dmg / 75)
        else defender.headDamage = Math.min(1, defender.headDamage + dmg / 65)
        this.director.applyDamage(defender.rig, defender.headDamage, defender.bodyDamage)

        _contactPos.copy(_weaponPos).lerp(_targetPos, 0.5)
        _dir
          .set(
            defender.pin.worldPos.x - attacker.pin.worldPos.x,
            0.28,
            defender.pin.worldPos.z - attacker.pin.worldPos.z
          )
          .normalize()

        const severity: ImpactSeverity = blocked ? 'blocked' : spec.severity
        this.director.onImpact({
          pos: _contactPos,
          dir: _dir,
          severity,
          isBodyShot: isBody || isLegs,
        })

        this.hitStopTimer = blocked ? 0.022 : spec.hitStop
        this.cutIndex++

        if (defender.knockdownState === 'none') {
          const recoilScale = blocked ? 0.32 : spec.severity === 'crushing' ? 1.4 : 0.9
          defender.recoilPitchVel -= 9.5 * recoilScale
          defender.recoilYawVel += (Math.random() > 0.5 ? 1 : -1) * 10.5 * recoilScale

          const push = blocked ? 0.05 : spec.severity === 'crushing' ? 0.19 : 0.1
          defender.pin.worldPos.x += _dir.x * push
          defender.pin.worldPos.z += _dir.z * push
          defender.pin.lockedFootWorldPos.x += _dir.x * push
          defender.pin.lockedFootWorldPos.z += _dir.z * push
        }

        if (defender.hp <= 0) {
          this.triggerKnockdown(defender)
          if (!this.pendingResult) {
            attacker.streak++
            this.pendingResult = { winner: attacker, loser: defender }
            this.slowMoTimer = 1.65
            this.boutEndTimer = 3.9
            this.statusText = `URC KO! ${attacker.profile.archetype.name} ADVANCES!`
          }
          break
        }

        if (
          !blocked &&
          defender.knockdownState === 'none' &&
          (spec.tripsOnHit ||
            (spec.severity === 'crushing' &&
              defender.hp < defender.maxHp * 0.4 &&
              Math.random() < 0.28))
        ) {
          this.triggerKnockdown(defender)
          this.slowMoTimer = 0.55
          this.statusText = spec.tripsOnHit ? 'LEG SWEEP — DOWN!' : 'CRUSHING KNOCKDOWN!'
        }
        break
      }
    })
  }

  private triggerKnockdown(defender: FighterAgent) {
    if (defender.knockdownState !== 'none') return
    const koClips = this.catalog.knockdowns
    defender.knockdownState = 'falling'
    defender.knockdownTimer = 0
    defender.knockdownClip =
      koClips.length > 0 ? koClips[Math.floor(Math.random() * koClips.length)] : null
    defender.slamPlayed = false
    defender.activeStrikeSpec = undefined
  }

  private updateFighter(f: FighterAgent, opp: FighterAgent, dist: number, simDt: number) {
    if (f.knockdownState !== 'none') {
      f.knockdownTimer += simDt
      if (f.knockdownState === 'falling') {
        if (f.knockdownClip) {
          const p = Math.min(1, f.knockdownTimer / Math.max(0.5, f.knockdownClip.durationSec * 0.78))
          applyClipPose(f.rig, p, f.knockdownClip, 0.35, f.stanceSign)
          enforceFloorContact(f.rig, FLOOR_SURFACE_Y, true)
          if (p >= 0.65 && !f.slamPlayed) {
            f.slamPlayed = true
            this.director.onMatSlam(f.rig.root.position)
          }
          if (p >= 1) {
            f.knockdownState = 'down'
            f.knockdownTimer = 0
          }
        } else {
          const p = Math.min(1, f.knockdownTimer / 0.45)
          applyKnockdownFallPose(f.rig, p)
          enforceFloorContact(f.rig, FLOOR_SURFACE_Y, true)
          if (p >= 0.85 && !f.slamPlayed) {
            f.slamPlayed = true
            this.director.onMatSlam(f.rig.root.position)
          }
          if (p >= 1) {
            f.knockdownState = 'down'
            f.knockdownTimer = 0
          }
        }
      } else if (f.knockdownState === 'down') {
        if (f.knockdownClip) applyClipPose(f.rig, 1, f.knockdownClip, 0.3, f.stanceSign)
        else applyKnockdownFallPose(f.rig, 1)
        enforceFloorContact(f.rig, FLOOR_SURFACE_Y, true)
        if (f.hp > 0 && f.knockdownTimer > 1.15) {
          f.knockdownState = 'standing'
          f.knockdownTimer = 0
        }
      } else if (f.knockdownState === 'standing') {
        const p = Math.min(1, f.knockdownTimer / 1.1)
        applyTechnicalStandUpPose(f.rig, p)
        enforceFloorContact(f.rig, FLOOR_SURFACE_Y, true)
        if (p >= 1) {
          f.knockdownState = 'none'
          f.stamina = Math.min(f.maxStamina, f.stamina + 35)
          f.pin.hasLockedFoot = false
          assignFighterClip(f, 'idle', this.catalog.idles[0] ?? null, {
            duration: 0.35,
            loopClip: true,
          })
        }
      }
      return
    }

    if (f.intent !== 'attack') {
      f.stamina = Math.min(f.maxStamina, f.stamina + COMBAT_TUNING.staminaRegenPerSec * simDt)
    }
    if (f.counterWindowTimer > 0) f.counterWindowTimer = Math.max(0, f.counterWindowTimer - simDt)
    f.actionTime += simDt

    if (this.boutEndTimer <= 0) {
      const interrupted = tryReactiveInterrupt(f, opp, dist, this.catalog)
      if (
        !interrupted &&
        ((!f.activeClip && this.catalog.all.length > 0) || f.actionTime >= f.actionDuration)
      ) {
        decideNextTacticalAction(f, opp, dist, this.catalog)
      }
    } else if (f.intent !== 'idle') {
      assignFighterClip(f, 'idle', this.catalog.idles[0] ?? null, { duration: 1.5, loopClip: true })
    }

    const nx = (opp.pin.worldPos.x - f.pin.worldPos.x) / (dist || 1)
    const nz = (opp.pin.worldPos.z - f.pin.worldPos.z) / (dist || 1)

    if (f.intent === 'advance' && dist > 1.05) {
      const speed = dist > 1.7 ? COMBAT_TUNING.runSpeed : COMBAT_TUNING.stepSpeed
      f.pin.worldPos.x += nx * speed * simDt
      f.pin.worldPos.z += nz * speed * simDt
      f.pin.hasLockedFoot = false
    } else if (f.intent === 'circle') {
      const tx = -nz * f.circleDir
      const tz = nx * f.circleDir
      const wallDist = Math.hypot(f.pin.worldPos.x, f.pin.worldPos.z)
      const centerPullX = wallDist > 2.2 ? -f.pin.worldPos.x * 0.35 : 0
      const centerPullZ = wallDist > 2.2 ? -f.pin.worldPos.z * 0.35 : 0
      const rangeAdjust = dist < 1.2 ? -0.45 : dist > 1.65 ? 0.45 : 0

      f.pin.worldPos.x += (tx * COMBAT_TUNING.circleSpeed + nx * rangeAdjust + centerPullX) * simDt
      f.pin.worldPos.z += (tz * COMBAT_TUNING.circleSpeed + nz * rangeAdjust + centerPullZ) * simDt
      f.pin.hasLockedFoot = false
    } else if (f.intent === 'retreat' && dist < 1.85) {
      f.pin.worldPos.x -= nx * COMBAT_TUNING.retreatSpeed * simDt
      f.pin.worldPos.z -= nz * COMBAT_TUNING.retreatSpeed * simDt
      f.pin.hasLockedFoot = false
    }

    const blendRate =
      f.intent === 'attack' || f.intent === 'block'
        ? 1 - Math.exp(-42 * Math.max(simDt, 0.008))
        : 1 - Math.exp(-26 * Math.max(simDt, 0.008))

    let stanceFoot: 'left' | 'right' | 'none' = 'left'
    if (f.activeClip) {
      const clipSpan = Math.max(0.1, f.loopClip ? f.activeClip.durationSec : f.actionDuration)
      const u = f.loopClip
        ? (f.actionTime % clipSpan) / clipSpan
        : THREE.MathUtils.clamp(f.actionTime / clipSpan, 0, 1)
      stanceFoot = applyClipPose(f.rig, u, f.activeClip, blendRate, f.stanceSign)
    }

    preventArmOverlap(f.rig)

    const stiffness = 145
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
      COMBAT_TUNING.ringWalkLimit,
      desiredYaw,
      f.intent === 'attack' ? 0.1 : 0.2
    )
  }

  private buildHudSnapshot(): HudSnapshot {
    const snap = this.engine.getSnapshot()
    return {
      format: snap.format,
      formatLabel: snap.formatLabel,
      boutNumber: snap.boutNumber,
      roundLabel: snap.roundLabel,
      remainingCount: snap.remainingCount,
      upNextText: snap.upNextText,
      roundTime: this.roundTime,
      statusText: this.statusText,
      preFightVisible: this.preFightTimer > 0 && !this.setupOpen,
      clipCount: this.catalog.all.length,
      bracketSlots: snap.bracketSlots,
      standings: snap.standings,
      history: snap.history,
      hero: {
        id: this.hero.profile.id,
        name: this.hero.profile.name,
        codeName: this.hero.profile.archetype.name,
        specialty: this.hero.profile.specialty.replace(/_/g, ' '),
        portraitUrl: this.heroPortrait,
        hp: this.hero.hp,
        maxHp: this.hero.maxHp,
        stamina: this.hero.stamina,
        streak: this.hero.streak,
        mode: this.hero.activeClip ? this.hero.activeClip.moveName : 'loading',
        intent: this.hero.intent,
      },
      rival: {
        id: this.rival.profile.id,
        name: this.rival.profile.name,
        codeName: this.rival.profile.archetype.name,
        specialty: this.rival.profile.specialty.replace(/_/g, ' '),
        portraitUrl: this.rivalPortrait,
        hp: this.rival.hp,
        maxHp: this.rival.maxHp,
        stamina: this.rival.stamina,
        streak: this.rival.streak,
        mode: this.rival.activeClip ? this.rival.activeClip.moveName : 'loading',
        intent: this.rival.intent,
      },
    }
  }

  private syncHudNow() {
    this.callbacks.onHudSync(this.buildHudSnapshot())
  }

  private tick = (now: number) => {
    if (this.disposed) return
    this.raf = requestAnimationFrame(this.tick)

    const rawDt = Math.min((now - this.lastFrame) / 1000, 0.05)
    this.lastFrame = now

    if (this.clashCooldown > 0) this.clashCooldown -= rawDt

    let simDt = 0
    if (this.hitStopTimer > 0) {
      this.hitStopTimer -= rawDt
    } else if (this.playing && !this.setupOpen) {
      if (this.preFightTimer > 0) {
        this.preFightTimer = Math.max(0, this.preFightTimer - rawDt)
      } else {
        const timeScale = this.slowMoTimer > 0 ? 0.28 : 1.0
        if (this.slowMoTimer > 0) this.slowMoTimer = Math.max(0, this.slowMoTimer - rawDt)
        simDt = rawDt * this.playbackSpeed * timeScale
        this.simTime += simDt
        this.roundTime += simDt

        if (this.boutEndTimer > 0) {
          this.boutEndTimer -= rawDt
          if (this.boutEndTimer <= 0) this.commitBoutOutcomeAndNext()
        }
      }
    }

    const dist = Math.hypot(
      this.rival.pin.worldPos.x - this.hero.pin.worldPos.x,
      this.rival.pin.worldPos.z - this.hero.pin.worldPos.z
    )

    if (simDt > 0) {
      this.updateFighter(this.hero, this.rival, dist, simDt)
      this.updateFighter(this.rival, this.hero, dist, simDt)
      resolveBodySeparation(this.hero, this.rival)

      if (this.boutEndTimer <= 0) {
        this.hero.rig.root.updateMatrixWorld(true)
        this.rival.rig.root.updateMatrixWorld(true)
        this.checkMidAirClash()
        this.checkStrikeHit(this.hero, this.rival)
        this.checkStrikeHit(this.rival, this.hero)
      }
    } else {
      if (this.hero.activeClip && this.hero.knockdownState === 'none') {
        const idleU = (now * 0.0004) % 1
        const sfA = applyClipPose(this.hero.rig, idleU, this.hero.activeClip, 0.25, 1)
        pinStanceFootAndGround(
          this.hero.rig,
          sfA,
          this.hero.pin,
          FLOOR_SURFACE_Y,
          COMBAT_TUNING.ringWalkLimit,
          Math.PI * 0.5,
          1
        )
      }
      if (this.rival.activeClip && this.rival.knockdownState === 'none') {
        const idleU = (now * 0.0004 + 0.4) % 1
        const sfB = applyClipPose(this.rival.rig, idleU, this.rival.activeClip, 0.25, 1)
        pinStanceFootAndGround(
          this.rival.rig,
          sfB,
          this.rival.pin,
          FLOOR_SURFACE_Y,
          COMBAT_TUNING.ringWalkLimit,
          -Math.PI * 0.5,
          1
        )
      }
    }

    const isAnyDown = this.hero.knockdownState !== 'none' || this.rival.knockdownState !== 'none'

    this.recorder.update(rawDt, {
      beatIndex: this.cutIndex,
      phaseTime: this.hero.actionTime,
      duration: this.hero.actionDuration,
      isExchange: Boolean(this.hero.activeStrikeSpec || this.rival.activeStrikeSpec),
      isKnockdown: isAnyDown,
      attackerSide: this.hero.activeStrikeSpec ? 'hero' : 'rival',
      targetPart: 'chin',
      hitWaves: [],
    })

    this.director.update(rawDt, this.simTime, {
      fighterA: this.hero.rig,
      fighterB: this.rival.rig,
      cameraMode: this.cameraMode,
      isDefenderDown: isAnyDown,
      cutIndex: this.cutIndex,
    })

    this.renderer.render(this.scene, this.camera)

    if (now - this.lastHudSync > 65) {
      this.lastHudSync = now
      this.syncHudNow()
    }
  }
}