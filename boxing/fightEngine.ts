import * as THREE from 'three'
import { AnimState, BoxerRig } from './types'
import { Participant, PARTICIPANTS } from './characters'
import { buildBoxer } from './buildBoxer'
import { getBotPortrait } from './botPortraits'
import {
  createFootPinState,
  enforceFloorContact,
  FootPinState,
  pinStanceFootAndGround,
  solveArmPoleIK,
} from './ik'
import {
  applyBoxerPose,
  applyKnockdownFallPose,
  applyTechnicalStandUpPose,
} from './animations'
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
// 1. LIVE COMBAT TUNING KNOBS (BRUTAL / REALISTIC EDITION)
// ============================================================================
const COMBAT_TUNING = {
  canvasY: 0.25,
  arenaRadius: 4.5,
  ringWalkLimit: 3.3,
  preFightSec: 1.8,
  minBodySeparationM: 0.7,

  // Range Bands (torso-to-torso meters)
  clinchMaxM: 0.94,
  punchMaxM: 1.18,
  kickMinM: 1.02,
  kickMaxM: 1.62,
  ambushMaxM: 2.12, // Gap-closing BIG_TRAVEL kicks & lunges

  // Facing, Reach & Anti-Deadlock Gates
  maxAttackAngleRad: 0.52,
  maxNeutralStateSec: 1.05, // Aggressive pace: no passive staring contests
  forceAttackAfterSec: 1.35, // Hard stalemate breaker
  comboAbortAngleRad: 0.88,
  comboAbortExtraRangeM: 0.45,
  basePunchExtendM: 0.16,
  shortPunchExtraExtendM: 0.16,

  // AI Reaction, Defense & Brutality Mechanics
  baseReactionDelaySec: 0.14,
  blockChipDamageMult: 0.2,
  blockStaminaDrainMult: 1.35,
  counterHitDamageMult: 1.35,
  counterWindowSec: 0.36,
  followUpWindowSec: 0.45,
  whiffPunishChance: 0.84,
  mirrorAttackChance: 0.18,

  // Hit-Stun, Guard Break & Rocked States
  guardBreakStunSec: 0.68,
  rockedBurstThreshold: 30, // Damage taken in 2.6s window triggers Rocked
  rockedDurationSec: 2.8,
  hitConfirmCancelMinU: 0.62, // Earliest u to cancel clean hit into next strike

  // Foot-Pinned Locomotion Cadence
  walkCadence: 1.38,
  retreatCadence: 1.02,
  strafeCadence: 1.22,
  staminaRegenPerSec: 22,
}

const FLOOR_SURFACE_Y = COMBAT_TUNING.canvasY + 0.02

// Telemetry-derived clip sets from inspect-clips.mjs
const SPINNY_LOOK_CLIPS = new Set([
  'chapa_2',
  'martelo_3',
  'meia_lua_de_frente',
  'spin_flip_kick',
  'armada_to_esquiva',
])

const BIG_TRAVEL_CLIPS = new Set([
  'armada',
  'armada_to_esquiva',
  'fist_fight_b',
  'flying_kick',
  'front_flip',
  'kicking_1',
  'kicking_2',
  'kicking_3',
  'martelo_3',
  'meia_lua_de_frente',
  'spin_flip_kick',
])

const SHORT_ARM_CLIPS = new Set([
  'punching',
  'punching_1',
  'punching_2',
  'punching_3',
  'punching_4',
  'hook_punch',
  'mutant_punch',
  'quad_punch',
  'elbow_punching',
  'punching_bag',
])

const PRIORITY_KICKS = new Set([
  'roundhouse_kick',
  'side_kick',
  'bencao',
  'leg_sweep',
  'flying_kick',
  'armada',
  'inside_crescent_kick',
  'kicking',
  'chapa_2',
])

const HOOK_OR_SIDE_STRIKES = new Set([
  'hook_punch',
  'roundhouse_kick',
  'armada',
  'armada_to_esquiva',
  'inside_crescent_kick',
  'martelo_3',
  'meia_lua_de_frente',
  'spin_flip_kick',
  'elbow_punch',
  'elbow_punching',
  'mutant_punch',
])

// ============================================================================
// 2. TYPES & CLIP CLASSIFICATION
// ============================================================================
type ClipRole = 'idle' | 'walk' | 'block' | 'dodge' | 'knockdown' | 'attack'
type TacticalIntent =
  | 'idle'
  | 'walk_in'
  | 'strafe_left'
  | 'strafe_right'
  | 'retreat'
  | 'attack'
  | 'block'
  | 'dodge'
  | 'stunned'

type RangeBand = 'clinch' | 'pocket' | 'kick' | 'ambush'
type RecoilStyle = 'straight' | 'hook' | 'body' | 'sweep'

interface StrikeSpec {
  effectiveDuration: number
  staminaCost: number
  damage: number
  hitStop: number
  target: 'head' | 'body' | 'legs'
  hand: 'left' | 'right' | 'both' | 'leftFoot' | 'rightFoot' | 'bothFeet'
  severity: 'light' | 'heavy' | 'crushing'
  recoilStyle: RecoilStyle
  windows: [number, number][]
  minRangeM: number
  maxRangeM: number
  idealRangeM: number
  rangeBand: RangeBand
  isKick: boolean
  isCombo: boolean
  isProbe: boolean
  isShortArm: boolean
  isSpinny: boolean
  isBigTravel: boolean
  isAntiRush: boolean
  canHitConfirmCancel: boolean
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
  attackYaw: number
  actionTime: number
  actionDuration: number
  noAttackTimer: number
  loopClip: boolean
  locoPhase: number
  lastAttackName: string
  oppRecentCategories: string[]
  reactedToOppActionId: number
  actionCounter: number
  counterWindowTimer: number
  followUpTimer: number
  hitConfirmedThisAction: boolean
  chainDepth: number
  exchangeCount: number
  hitWindowsUsed: Set<number>
  // Brutality & momentum states
  hitStunTimer: number
  rockedTimer: number
  recentDamageTaken: number
  recentDamageDecayTimer: number
  staggerVelX: number
  staggerVelZ: number
  // Knockdown state
  knockdownState: 'none' | 'falling' | 'down' | 'standing'
  knockdownTimer: number
  knockdownClip: ArenaClip | null
  knockdownAnchorX: number
  knockdownAnchorZ: number
  slamPlayed: boolean
  // Physics spring recoil
  recoilPitch: number
  recoilYaw: number
  recoilRoll: number
  recoilPitchVel: number
  recoilYawVel: number
  recoilRollVel: number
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
  const isElbow = clip.category === 'elbow' || /elbow/.test(name)
  const isKick =
    clip.category === 'kick' ||
    tags.includes('kick') ||
    clip.strikeLimb === 'leftFoot' ||
    clip.strikeLimb === 'rightFoot'
  const isSnappy = tags.includes('snappy') || clip.durationSec <= 0.86
  const isHeavy =
    tags.includes('heavy') ||
    tags.includes('power') ||
    /cross_punch|hook_punch|mutant_punch|elbow_punch|roundhouse|side_kick|flying_kick|spin_flip|martelo|armada/.test(
      name
    )
  const isAerial = tags.includes('aerial') || tags.includes('flashy') || /flying|spin_flip/.test(name)
  const isShortArm = SHORT_ARM_CLIPS.has(name)
  const isSpinny = SPINNY_LOOK_CLIPS.has(name)
  const isBigTravel = BIG_TRAVEL_CLIPS.has(name)
  const isAntiRush = /bencao|side_kick|chapa_2|elbow_punch|leg_sweep/.test(name)

  // Faster, snappier base durations so every move feels lethal instead of sluggish
  const speedScale =
    name === 'fist_fight_b'
      ? 1.65
      : name === 'punching_bag'
        ? 1.48
        : isCombo
          ? 1.32
          : isKick
            ? isBigTravel
              ? 1.24
              : 1.22
            : clip.durationSec > 1.35
              ? 1.36
              : clip.durationSec > 0.9
                ? 1.24
                : 1.14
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

  const hitU = THREE.MathUtils.clamp(clip.impactU, 0.14, 0.86)
  let windows: [number, number][]
  if (isCombo) {
    const hits = name === 'fist_fight_b' ? 5 : name === 'quad_punch' || name === 'punching_bag' ? 4 : 3
    windows = []
    for (let i = 0; i < hits; i++) {
      const center = THREE.MathUtils.lerp(0.16, 0.84, i / Math.max(1, hits - 1))
      windows.push([Math.max(0.05, center - 0.08), Math.min(0.95, center + 0.09)])
    }
  } else {
    windows = [[Math.max(0.05, hitU - 0.14), Math.min(0.96, hitU + 0.16)]]
  }

  const target: StrikeSpec['target'] = isSweep
    ? 'legs'
    : /body|gut|quad|bencao|side_kick|chapa_2/.test(name)
      ? 'body'
      : 'head'

  const recoilStyle: RecoilStyle = isSweep
    ? 'sweep'
    : target === 'body'
      ? 'body'
      : HOOK_OR_SIDE_STRIKES.has(name)
        ? 'hook'
        : 'straight'

  let rangeBand: RangeBand = 'pocket'
  let minRangeM = 0.64
  let maxRangeM = COMBAT_TUNING.punchMaxM
  let idealRangeM = 0.92

  if (isBigTravel && isKick) {
    // Ambush gap-closers: fire from outside kicking range and crash into target
    rangeBand = 'ambush'
    minRangeM = 1.24
    maxRangeM = COMBAT_TUNING.ambushMaxM
    idealRangeM = 1.68
  } else if (isElbow && !isCombo) {
    rangeBand = 'clinch'
    minRangeM = 0.6
    maxRangeM = name === 'elbow_punch' ? 1.12 : COMBAT_TUNING.clinchMaxM
    idealRangeM = name === 'elbow_punch' ? 0.92 : 0.78
  } else if (isKick) {
    rangeBand = 'kick'
    minRangeM = isSweep ? 0.82 : COMBAT_TUNING.kickMinM
    maxRangeM = COMBAT_TUNING.kickMaxM
    idealRangeM = isSweep ? 1.08 : 1.32
  } else if (isCombo) {
    rangeBand = isBigTravel ? 'kick' : 'pocket'
    minRangeM = isBigTravel ? 0.88 : 0.66
    maxRangeM = isBigTravel ? 1.52 : COMBAT_TUNING.punchMaxM
    idealRangeM = isBigTravel ? 1.18 : 0.92
  } else if (name === 'cross_punch') {
    rangeBand = 'pocket'
    minRangeM = 0.76
    maxRangeM = 1.26
    idealRangeM = 1.04
  }

  const isProbe = isSnappy && !isCombo && !isAerial && !isKick
  const canHitConfirmCancel = !isCombo && !isAerial && !isBigTravel && !isSweep

  const damage = isCombo
    ? name === 'fist_fight_b'
      ? 9
      : 10
    : isSweep
      ? 14
      : isKick
        ? isBigTravel || /roundhouse|spin_flip|martelo/.test(name)
          ? 27
          : 22
        : isElbow
          ? 18
          : isSnappy
            ? 10
            : isHeavy
              ? 19
              : 13

  return {
    effectiveDuration,
    staminaCost: isCombo ? 15 : isKick ? 14 : isSnappy ? 6 : 10,
    damage,
    hitStop: isKick ? 0.056 : isHeavy || isElbow ? 0.044 : 0.028,
    target,
    hand,
    severity: isKick || isHeavy || isElbow ? 'crushing' : isSnappy ? 'light' : 'heavy',
    recoilStyle,
    windows,
    minRangeM,
    maxRangeM,
    idealRangeM,
    rangeBand,
    isKick,
    isCombo,
    isProbe,
    isShortArm,
    isSpinny,
    isBigTravel,
    isAntiRush,
    canHitConfirmCancel,
    tripsOnHit: isSweep,
    hitsDowned: clip.dummyDown,
  }
}

function buildCatalog(rawClips: RawClipData[]): ClipCatalog {
  const filtered = rawClips.filter((c) => c.moveName.toLowerCase() !== 'running')
  const all: ArenaClip[] = filtered.map((c) => {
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
    if (/slugger|brawler|heavy|power|destroyer/.test(spec)) score *= 2.3
    if ((mw.overhand_right ?? 0) >= 2 || (mw.gut_punch ?? 0) >= 2) score *= 1.4
  }
  if (clip.tags.includes('snappy') || clip.tags.includes('technical')) {
    if (/boxer|technical|counter|speed|sniper/.test(spec)) score *= 2.2
    if ((mw.power_jab ?? 0) >= 2 || (mw.check_hook ?? 0) >= 2) score *= 1.4
  }
  if (clip.category === 'kick' || clip.tags.includes('flashy')) {
    if (/kick|taekwondo|muay|acrobat|ninja|capoeira/.test(spec)) score *= 2.8
    if ((mw.roundhouse_kick ?? 0) >= 2 || (mw.front_kick ?? 0) >= 2) score *= 1.6
  }
  if (clip.category === 'combo' || clip.tags.includes('combo')) {
    if ((mw.combo_123 ?? 0) >= 1.5 || (mw.combo_body_head ?? 0) >= 1.5) score *= 1.6
  }

  // Keep ultra-long flurries special rather than spammed in neutral
  if (clip.moveName === 'fist_fight_b' || clip.moveName === 'punching_bag') {
    score *= 0.35
  }
  return score
}

// ============================================================================
// 3. SPATIAL HELPERS
// ============================================================================
const _hipsA = new THREE.Vector3()
const _hipsB = new THREE.Vector3()

function getWorldHipsXZ(f: FighterAgent, out: THREE.Vector3): THREE.Vector3 {
  f.rig.hips.getWorldPosition(out)
  out.y = FLOOR_SURFACE_Y
  return out
}

function normalizeAngle(rad: number): number {
  let a = rad
  while (a > Math.PI) a -= Math.PI * 2
  while (a < -Math.PI) a += Math.PI * 2
  return a
}

function getTrueCombatGeometry(self: FighterAgent, opp: FighterAgent) {
  getWorldHipsXZ(self, _hipsA)
  getWorldHipsXZ(opp, _hipsB)
  const dx = _hipsB.x - _hipsA.x
  const dz = _hipsB.z - _hipsA.z
  const dist = Math.hypot(dx, dz)
  const desiredYaw = Math.atan2(dx, dz)
  const angleErr = normalizeAngle(desiredYaw - self.pin.facingYaw)
  const oppWallDist = Math.hypot(_hipsB.x, _hipsB.z)
  const selfWallDist = Math.hypot(_hipsA.x, _hipsA.z)
  return { dist, desiredYaw, angleErr, oppWallDist, selfWallDist }
}

function recenterRootUnderHips(f: FighterAgent) {
  f.pin.hasLockedFoot = false
  const hx = f.rig.hips.position.x
  const hz = f.rig.hips.position.z
  if (Math.hypot(hx, hz) < 0.02) return

  f.rig.root.updateMatrixWorld(true)
  f.rig.hips.getWorldPosition(_hipsA)

  let nextX = _hipsA.x
  let nextZ = _hipsA.z
  const clampedDist = Math.hypot(nextX, nextZ)
  if (clampedDist > COMBAT_TUNING.ringWalkLimit) {
    const s = COMBAT_TUNING.ringWalkLimit / clampedDist
    nextX *= s
    nextZ *= s
  }

  f.pin.worldPos.x = nextX
  f.pin.worldPos.z = nextZ
  f.rig.hips.position.x = 0
  f.rig.hips.position.z = 0
  f.rig.root.position.copy(f.pin.worldPos)
  f.rig.root.updateMatrixWorld(true)
}

function chooseSmartStrafe(self: FighterAgent): 'strafe_left' | 'strafe_right' {
  getWorldHipsXZ(self, _hipsA)
  const wallDist = Math.hypot(_hipsA.x, _hipsA.z)
  if (wallDist > 2.2) {
    const rightX = Math.cos(self.pin.facingYaw)
    const rightZ = -Math.sin(self.pin.facingYaw)
    const dotTowardCenter = -_hipsA.x * rightX + -_hipsA.z * rightZ
    return dotTowardCenter >= 0 ? 'strafe_right' : 'strafe_left'
  }
  return Math.random() > 0.5 ? 'strafe_right' : 'strafe_left'
}

// ============================================================================
// 4. FIGHT BRAIN (KILLER INSTINCT, CHAINING & DISTANCE WARFARE)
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
  if (catalog.idles.length === 0) return null
  if (preferBouncy) {
    const bouncy = catalog.idles.find((c) => c.tags.includes('snappy'))
    if (bouncy) return bouncy
  }
  return catalog.idles[Math.floor(Math.random() * catalog.idles.length)]
}

function assignAction(
  f: FighterAgent,
  intent: TacticalIntent,
  clip: ArenaClip | null,
  opts: {
    duration?: number
    stanceSign?: 1 | -1
    loopClip?: boolean
    attackYaw?: number
    preserveChain?: boolean
  } = {}
) {
  recenterRootUnderHips(f)

  f.intent = intent
  f.activeClip = clip
  f.stanceSign = opts.stanceSign ?? f.baseStanceSign
  if (opts.attackYaw !== undefined) f.attackYaw = opts.attackYaw
  f.actionTime = 0
  f.loopClip = Boolean(opts.loopClip)
  f.hitWindowsUsed.clear()
  f.hitConfirmedThisAction = false
  f.actionCounter++

  if (intent === 'attack' && clip?.strikeSpec) {
    f.activeStrikeSpec = clip.strikeSpec
    f.actionDuration = opts.duration ?? clip.strikeSpec.effectiveDuration
    f.lastAttackName = clip.moveName
    f.stamina = Math.max(0, f.stamina - clip.strikeSpec.staminaCost)
    f.exchangeCount++
    if (!opts.preserveChain) f.chainDepth = 0
  } else {
    f.activeStrikeSpec = undefined
    f.actionDuration = opts.duration ?? clip?.durationSec ?? 0.42
    f.chainDepth = 0
  }
}

function pickAttackForRange(
  self: FighterAgent,
  opp: FighterAgent,
  dist: number,
  oppWallDist: number,
  catalog: ClipCatalog,
  preferFast: boolean,
  killerInstinct: boolean
): ArenaClip | null {
  const inRange = catalog.attacks.filter((clip) => {
    const s = clip.strikeSpec
    if (!s) return false
    const effectiveMin = s.isKick && !s.isBigTravel ? Math.max(0.84, s.minRangeM - 0.12) : s.minRangeM
    return dist >= effectiveMin && dist <= s.maxRangeM
  })

  if (inRange.length === 0) return null

  const pool = preferFast
    ? inRange.filter((c) => c.strikeSpec!.isProbe || c.strikeSpec!.effectiveDuration <= 0.78)
    : inRange
  const finalPool = pool.length > 0 ? pool : inRange

  const oppLowHp = opp.hp < opp.maxHp * 0.35
  const oppRockedOrStunned = opp.rockedTimer > 0 || opp.hitStunTimer > 0
  const oppGassed = opp.stamina < 22
  const oppCornered = oppWallDist > 2.35
  const inKickBand = dist >= COMBAT_TUNING.kickMinM && dist <= COMBAT_TUNING.kickMaxM
  const inAmbushBand = dist > COMBAT_TUNING.kickMaxM

  const weighted = finalPool.map((clip) => {
    const spec = clip.strikeSpec!
    let w = Math.max(0.15, scoreClipForFighter(clip, self.profile))

    // Never spam the same clip back-to-back
    if (clip.moveName === self.lastAttackName && finalPool.length > 1) w *= 0.05

    // Distance-driven priority
    if (inAmbushBand) {
      w *= spec.isBigTravel ? 3.5 : 0.4
    } else if (spec.isKick) {
      w *= inKickBand ? 3.2 : 0.55
      if (PRIORITY_KICKS.has(clip.moveName.toLowerCase())) w *= 1.4
    } else if (inKickBand) {
      w *= 0.45
    } else {
      w *= 1.5
    }

    // Distance fit curve
    const err = Math.abs(spec.idealRangeM - dist)
    w *= Math.exp(-err * err * 3.0)

    // Anti-rush intercept (bencao / side_kick / elbow when opponent charges in)
    if (opp.intent === 'walk_in' && spec.isAntiRush) {
      w *= 2.6
    }

    // Cornering / Rocked / Killer Instinct: unleash brutal combos & finishers
    if (killerInstinct || oppRockedOrStunned || oppLowHp || oppGassed) {
      if (spec.severity === 'crushing' || spec.isCombo || spec.isKick) w *= 2.8
      if (clip.moveName === 'punching_bag' || clip.moveName === 'fist_fight_b') {
        w *= oppCornered || oppRockedOrStunned ? 4.2 : 1.5
      }
      if (spec.isProbe && self.chainDepth >= 1) w *= 0.25
    } else if (self.exchangeCount === 0 && !inKickBand && !inAmbushBand) {
      // Open pocket exchanges with crisp setups
      if (spec.isProbe) w *= 1.9
    }

    // Chain escalation: light probe -> heavy hook/elbow/kick finisher
    if (self.chainDepth >= 1) {
      if (spec.severity === 'crushing' || spec.isKick || spec.tripsOnHit) w *= 2.6
      if (spec.isProbe) w *= 0.3
    }

    if (spec.tripsOnHit && (opp.intent === 'walk_in' || oppGassed || oppRockedOrStunned)) {
      w *= 2.2
    }

    if (self.stamina < spec.staminaCost + 5) w *= 0.22

    return { item: clip, w }
  })

  return pickWeighted(weighted)
}

function fireCounterAttack(
  self: FighterAgent,
  opp: FighterAgent,
  dist: number,
  oppWallDist: number,
  desiredYaw: number,
  angleErr: number,
  catalog: ClipCatalog,
  preferHeavy = false
): boolean {
  if (Math.abs(angleErr) > COMBAT_TUNING.maxAttackAngleRad + 0.12) return false
  const chosen = pickAttackForRange(self, opp, dist, oppWallDist, catalog, !preferHeavy, preferHeavy)
  if (!chosen) return false
  const mirrorSign: 1 | -1 =
    Math.random() < COMBAT_TUNING.mirrorAttackChance
      ? self.baseStanceSign === 1
        ? -1
        : 1
      : self.baseStanceSign
  assignAction(self, 'attack', chosen, { stanceSign: mirrorSign, attackYaw: desiredYaw })
  return true
}

function triggerMatchedDefense(self: FighterAgent, opp: FighterAgent, catalog: ClipCatalog): boolean {
  const oppClip = opp.activeClip!
  const oppSpec = opp.activeStrikeSpec!

  const incomingIsLeft =
    (oppClip.strikeLimb.startsWith('left') && opp.stanceSign === 1) ||
    (oppClip.strikeLimb.startsWith('right') && opp.stanceSign === -1)
  const mirrorBlockSign: 1 | -1 = incomingIsLeft ? 1 : -1

  // Acrobatic evade against sweeps or telegraphed crushing head kicks
  if (
    catalog.dodges.length > 0 &&
    self.stamina > 28 &&
    self.rockedTimer <= 0 &&
    (oppSpec.tripsOnHit || (oppSpec.severity === 'crushing' && Math.random() < 0.22))
  ) {
    const dodge = catalog.dodges[Math.floor(Math.random() * catalog.dodges.length)]
    assignAction(self, 'dodge', dodge, {
      duration: Math.min(dodge.durationSec * 0.72, 0.92),
      stanceSign: mirrorBlockSign,
    })
    return true
  }

  if (catalog.blocks.length === 0) return false

  let preferred = catalog.blocks
  if (oppSpec.target === 'body' || oppSpec.isCombo) {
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
  const blockDur = Math.max(0.38, Math.min(0.72, opp.actionDuration * 0.56))
  assignAction(self, 'block', chosenBlock, {
    duration: blockDur,
    stanceSign: mirrorBlockSign,
  })
  return true
}

function tryReactiveInterrupt(
  self: FighterAgent,
  opp: FighterAgent,
  dist: number,
  oppWallDist: number,
  desiredYaw: number,
  angleErr: number,
  oppAngleErr: number,
  catalog: ClipCatalog
): boolean {
  if (self.knockdownState !== 'none' || opp.knockdownState !== 'none') return false
  if (self.hitStunTimer > 0) return false

  // 1. HIT-CONFIRM COMBO CANCEL: Landed clean strike -> cancel recovery straight into heavy follow-up!
  if (
    self.intent === 'attack' &&
    self.hitConfirmedThisAction &&
    self.activeStrikeSpec?.canHitConfirmCancel &&
    self.chainDepth < 2 &&
    self.stamina > 16
  ) {
    const u = self.actionTime / Math.max(0.05, self.actionDuration)
    const oppVulnerable = opp.hitStunTimer > 0 || opp.rockedTimer > 0 || opp.hp < opp.maxHp * 0.35
    const cancelChance = oppVulnerable ? 0.88 : 0.55
    if (u >= COMBAT_TUNING.hitConfirmCancelMinU && dist <= COMBAT_TUNING.kickMaxM) {
      self.hitConfirmedThisAction = false // Evaluate once per hit
      if (Math.random() < cancelChance) {
        const nextStrike = pickAttackForRange(
          self,
          opp,
          dist,
          oppWallDist,
          catalog,
          false,
          true
        )
        if (nextStrike) {
          self.chainDepth++
          assignAction(self, 'attack', nextStrike, {
            attackYaw: desiredYaw,
            preserveChain: true,
          })
          return true
        }
      }
    }
  }

  // 2. Abort whiffed/off-axis long combos so fighters don't punch air
  if (self.intent === 'attack' && self.activeStrikeSpec && self.actionTime > 0.38) {
    const spec = self.activeStrikeSpec
    const outOfRange = dist > spec.maxRangeM + COMBAT_TUNING.comboAbortExtraRangeM
    const offAxis = Math.abs(angleErr) > COMBAT_TUNING.comboAbortAngleRad
    if (outOfRange || offAxis) {
      decideNextTacticalAction(self, opp, dist, oppWallDist, desiredYaw, angleErr, catalog)
      return true
    }
  }

  // 3. Guard-Parry Riposte: Snap out of a successful block straight into a counter
  if (self.counterWindowTimer > 0 && self.intent === 'block' && self.actionTime > 0.14) {
    self.counterWindowTimer = 0
    if (
      self.stamina > 10 &&
      fireCounterAttack(self, opp, dist, oppWallDist, desiredYaw, angleErr, catalog, false)
    ) {
      return true
    }
  }

  const isNeutral =
    self.intent === 'idle' ||
    self.intent === 'walk_in' ||
    self.intent === 'strafe_left' ||
    self.intent === 'strafe_right' ||
    self.intent === 'retreat'
  if (!isNeutral) return false

  // Watchdog: break neutral loops immediately
  if (self.actionTime >= COMBAT_TUNING.maxNeutralStateSec) {
    decideNextTacticalAction(self, opp, dist, oppWallDist, desiredYaw, angleErr, catalog)
    return true
  }

  // Stop walking the instant we enter striking or ambush range
  if (self.intent === 'walk_in') {
    const oppVulnerable = opp.rockedTimer > 0 || opp.hitStunTimer > 0
    if (dist <= 1.38 || (dist <= 1.85 && (oppVulnerable || Math.random() < 0.08))) {
      decideNextTacticalAction(self, opp, dist, oppWallDist, desiredYaw, angleErr, catalog)
      return true
    }
  }

  // 4. Read Opponent's Active Attack: Whiff Punish OR Matched Defense
  if (
    opp.intent === 'attack' &&
    opp.activeClip &&
    opp.activeStrikeSpec &&
    Math.abs(oppAngleErr) < 0.72
  ) {
    const oppU = opp.actionTime / Math.max(0.05, opp.actionDuration)
    const impactU = opp.activeClip.impactU

    // Whiff punish: opponent missed and is exposed in recovery
    const recoveryLeft = (1 - oppU) * opp.actionDuration
    if (
      oppU > impactU + 0.1 &&
      recoveryLeft > 0.2 &&
      opp.hitWindowsUsed.size === 0 &&
      dist <= COMBAT_TUNING.ambushMaxM &&
      self.stamina > 12 &&
      self.reactedToOppActionId !== opp.actionCounter
    ) {
      self.reactedToOppActionId = opp.actionCounter
      if (Math.random() < COMBAT_TUNING.whiffPunishChance) {
        return fireCounterAttack(self, opp, dist, oppWallDist, desiredYaw, angleErr, catalog, true)
      }
    }

    // Active defense read (degraded if rocked or exhausted)
    const fatiguePenalty = (1 - self.stamina / self.maxStamina) * 0.14
    const rockedPenalty = self.rockedTimer > 0 ? 0.14 : 0
    const reactionDelay = COMBAT_TUNING.baseReactionDelaySec + fatiguePenalty + rockedPenalty
    const timeToImpact = (impactU - oppU) * opp.actionDuration

    if (
      opp.actionTime >= reactionDelay &&
      timeToImpact > 0.05 &&
      timeToImpact < 0.65 &&
      dist <= opp.activeStrikeSpec.maxRangeM + 0.24 &&
      self.reactedToOppActionId !== opp.actionCounter
    ) {
      self.reactedToOppActionId = opp.actionCounter
      const repeats = self.oppRecentCategories.filter(
        (c) => c === opp.activeClip?.category
      ).length
      const baseReadChance =
        opp.activeStrikeSpec.severity === 'crushing'
          ? 0.56
          : opp.activeStrikeSpec.severity === 'heavy'
            ? 0.44
            : 0.26
      const rockedDebuff = self.rockedTimer > 0 ? 0.5 : 1.0
      const defenseChance = Math.min(0.78, (baseReadChance + repeats * 0.12) * rockedDebuff)

      if (self.stamina > 8 && Math.random() < defenseChance) {
        return triggerMatchedDefense(self, opp, catalog)
      }
    }
  }

  return false
}

function decideNextTacticalAction(
  self: FighterAgent,
  opp: FighterAgent,
  dist: number,
  oppWallDist: number,
  desiredYaw: number,
  angleErr: number,
  catalog: ClipCatalog
) {
  if (catalog.all.length === 0) {
    assignAction(self, 'idle', null, { duration: 0.35 })
    return
  }

  // Opponent is down: stalk right outside range ready to punish their standup
  if (opp.knockdownState !== 'none') {
    if (dist < 1.32) {
      assignAction(self, 'retreat', null, { duration: 0.36 })
    } else if (dist > 1.75) {
      assignAction(self, 'walk_in', null, { duration: 0.35 })
    } else {
      assignAction(self, 'idle', pickIdleClip(catalog, true), { duration: 0.35, loopClip: true })
    }
    return
  }

  // Snap facing toward opponent so we never deadlock in a pivot
  if (Math.abs(angleErr) > COMBAT_TUNING.maxAttackAngleRad) {
    self.pin.facingYaw = normalizeAngle(self.pin.facingYaw + angleErr * 0.72)
    self.rig.root.rotation.y = self.pin.facingYaw
  }

  const killerInstinct =
    opp.rockedTimer > 0 || opp.hitStunTimer > 0 || opp.hp < opp.maxHp * 0.32 || opp.stamina < 16

  // Out of ambush range -> aggressively close distance
  if (dist > COMBAT_TUNING.ambushMaxM) {
    assignAction(self, 'walk_in', null, { duration: 0.38 })
    return
  }

  // Between kickMax and ambushMax -> either launch a violent gap-closer or close in
  if (dist > COMBAT_TUNING.kickMaxM) {
    if (self.stamina > 28 && (killerInstinct || Math.random() < 0.55)) {
      const ambush = pickAttackForRange(self, opp, dist, oppWallDist, catalog, false, true)
      if (ambush) {
        assignAction(self, 'attack', ambush, { attackYaw: desiredYaw })
        return
      }
    }
    assignAction(self, 'walk_in', null, { duration: 0.34 })
    return
  }

  const forceAttack = self.noAttackTimer >= COMBAT_TUNING.forceAttackAfterSec || killerInstinct

  if (!forceAttack && self.followUpTimer > 0 && self.stamina > 16) {
    self.followUpTimer = 0
    const finisher = pickAttackForRange(self, opp, dist, oppWallDist, catalog, false, true)
    if (finisher) {
      assignAction(self, 'attack', finisher, { attackYaw: desiredYaw })
      return
    }
  }

  // Tactical breathers only when NOT smelling blood
  const needsReset =
    !forceAttack && (self.stamina < 15 || (self.exchangeCount >= 4 && Math.random() < 0.38))
  if (needsReset) {
    self.exchangeCount = 0
    if (dist < 0.88 && Math.random() < 0.45) {
      assignAction(self, 'retreat', null, { duration: 0.36 })
    } else if (Math.random() < 0.78) {
      assignAction(self, chooseSmartStrafe(self), null, { duration: 0.38 + Math.random() * 0.2 })
    } else {
      assignAction(self, 'idle', pickIdleClip(catalog, self.stamina > 30), {
        duration: 0.32,
        loopClip: true,
      })
    }
    return
  }

  const chosen = pickAttackForRange(self, opp, dist, oppWallDist, catalog, false, forceAttack)
  if (chosen) {
    const stanceSign: 1 | -1 =
      Math.random() < COMBAT_TUNING.mirrorAttackChance
        ? self.baseStanceSign === 1
          ? -1
          : 1
        : self.baseStanceSign
    assignAction(self, 'attack', chosen, { stanceSign, attackYaw: desiredYaw })
    return
  }

  assignAction(self, 'walk_in', null, { duration: 0.28 })
}

// ============================================================================
// 5. PHYSICS, KINETICS & SIMULATION ENGINE
// ============================================================================
const _fistL = new THREE.Vector3()
const _fistR = new THREE.Vector3()
const _weaponPos = new THREE.Vector3()
const _targetPos = new THREE.Vector3()
const _polePos = new THREE.Vector3()
const _guardA = new THREE.Vector3()
const _guardB = new THREE.Vector3()
const _contactPos = new THREE.Vector3()
const _dir = new THREE.Vector3()
const _sepA = new THREE.Vector3()
const _sepB = new THREE.Vector3()
const _selfWorldHips = new THREE.Vector3()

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
  a.rig.root.updateMatrixWorld(true)
  b.rig.root.updateMatrixWorld(true)
  getWorldHipsXZ(a, _sepA)
  getWorldHipsXZ(b, _sepB)

  const isDown = a.knockdownState !== 'none' || b.knockdownState !== 'none'
  const minDist = isDown ? 0.66 : COMBAT_TUNING.minBodySeparationM
  const dx = _sepB.x - _sepA.x
  const dz = _sepB.z - _sepA.z
  const dist = Math.hypot(dx, dz)

  if (dist < minDist && dist > 0.0001) {
    const overlap = (minDist - dist) * 0.54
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
    this.hero = this.spawnAgent('hero', startBout.fighterA, -1.15, Math.PI * 0.5, 0)
    this.rival = this.spawnAgent('rival', startBout.fighterB, 1.15, -Math.PI * 0.5, 0)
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
        assignAction(this.hero, 'idle', this.catalog.idles[0], { duration: 0.45, loopClip: true })
      }
      if (!this.rival.activeClip) {
        assignAction(this.rival, 'idle', this.catalog.idles[0], { duration: 0.45, loopClip: true })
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
    rig.root.position.set(startX, FLOOR_SURFACE_Y, 0)
    rig.root.rotation.set(0, yaw, 0)
    rig.root.updateMatrixWorld(true)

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
      attackYaw: yaw,
      actionTime: 0,
      actionDuration: 0.4,
      noAttackTimer: 0,
      loopClip: true,
      locoPhase: 1000,
      lastAttackName: '',
      oppRecentCategories: [],
      reactedToOppActionId: -1,
      actionCounter: 0,
      counterWindowTimer: 0,
      followUpTimer: 0,
      hitConfirmedThisAction: false,
      chainDepth: 0,
      exchangeCount: 0,
      hitWindowsUsed: new Set(),
      hitStunTimer: 0,
      rockedTimer: 0,
      recentDamageTaken: 0,
      recentDamageDecayTimer: 0,
      staggerVelX: 0,
      staggerVelZ: 0,
      knockdownState: 'none',
      knockdownTimer: 0,
      knockdownClip: null,
      knockdownAnchorX: startX,
      knockdownAnchorZ: 0,
      slamPlayed: false,
      recoilPitch: 0,
      recoilYaw: 0,
      recoilRoll: 0,
      recoilPitchVel: 0,
      recoilYawVel: 0,
      recoilRollVel: 0,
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

    this.hero = this.spawnAgent('hero', nextA, -1.15, Math.PI * 0.5, heroStreak)
    this.rival = this.spawnAgent('rival', nextB, 1.15, -Math.PI * 0.5, rivalStreak)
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
          this.clashCooldown = 0.45
          _contactPos.copy(_weaponPos).lerp(_targetPos, 0.5)
          _dir.set(0, 1, 0)
          this.director.onImpact({ pos: _contactPos, dir: _dir, severity: 'clash' })
          this.hitStopTimer = 0.045
          this.hero.recoilPitchVel -= 5.2
          this.rival.recoilPitchVel -= 5.2
          this.statusText = 'BRUTAL STEEL CLASH!'
          return
        }
      }
    }
  }

  private applyDirectionalRecoil(
    defender: FighterAgent,
    spec: StrikeSpec,
    attackerStance: 1 | -1,
    blocked: boolean,
    isCounterHit: boolean
  ) {
    const mult =
      (blocked ? 0.32 : spec.severity === 'crushing' ? 1.55 : spec.severity === 'heavy' ? 1.1 : 0.72) *
      (isCounterHit ? 1.25 : 1.0)
    const handSide =
      (spec.hand === 'left' || spec.hand === 'leftFoot' ? 1 : -1) * attackerStance

    if (spec.recoilStyle === 'hook') {
      // Violent sideways whiplash + head roll
      defender.recoilYawVel += handSide * 17.5 * mult
      defender.recoilRollVel += handSide * 8.5 * mult
      defender.recoilPitchVel -= 5.5 * mult
    } else if (spec.recoilStyle === 'body') {
      // Fold forward gasping from gut/rib impact
      defender.recoilPitchVel += 12.5 * mult
      defender.recoilYawVel += handSide * 4.5 * mult
    } else {
      // Snap head straight back
      defender.recoilPitchVel -= 13.5 * mult
      defender.recoilYawVel += handSide * 6.5 * mult
    }
  }

  private inflictHitStun(defender: FighterAgent, duration: number, dirX: number, dirZ: number, pushSpeed: number) {
    defender.hitStunTimer = Math.max(defender.hitStunTimer, duration)
    defender.staggerVelX = dirX * pushSpeed
    defender.staggerVelZ = dirZ * pushSpeed
    // Interrupt windups / neutral actions into staggered stun
    if (defender.intent !== 'stunned') {
      assignAction(defender, 'stunned', pickIdleClip(this.catalog, false), {
        duration,
        loopClip: true,
      })
    } else {
      defender.actionDuration = Math.max(defender.actionDuration, defender.actionTime + duration)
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

        const hurtRadius = isLegs ? 0.54 : spec.isKick ? 0.5 : isBody ? 0.42 : 0.4
        const isBlocking = defender.intent === 'block'
        const guardRadius =
          defender.knockdownState !== 'none' || isLegs || defender.hitStunTimer > 0
            ? 0
            : isBlocking
              ? 0.36
              : 0.13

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
          this.statusText = `${defender.profile.archetype.name} SLIPS CLEAN!`
          return
        }

        const blocked = isBlocking || (hitGuard && !hitClean)

        // Counter-hit check: catching the defender mid-attack before their strike lands
        const isCounterHit =
          !blocked &&
          defender.intent === 'attack' &&
          defender.activeClip !== null &&
          defender.actionTime / Math.max(0.05, defender.actionDuration) < defender.activeClip.impactU

        let dmg = blocked
          ? spec.damage * COMBAT_TUNING.blockChipDamageMult
          : spec.damage * (isCounterHit ? COMBAT_TUNING.counterHitDamageMult : 1.0)

        // Guard Break check
        let guardBroken = false
        if (blocked && defender.knockdownState === 'none') {
          const staminaDrain = spec.damage * COMBAT_TUNING.blockStaminaDrainMult
          defender.stamina = Math.max(0, defender.stamina - staminaDrain)
          if (defender.stamina <= 0 && spec.severity !== 'light') {
            guardBroken = true
            dmg *= 1.6
          }
        }

        defender.hp = Math.max(0, defender.hp - dmg)

        // Track burst damage for Rocked state
        if (!blocked || guardBroken) {
          defender.recentDamageTaken += dmg
          defender.recentDamageDecayTimer = 2.6
          if (
            defender.knockdownState === 'none' &&
            defender.hp > 0 &&
            (defender.recentDamageTaken >= COMBAT_TUNING.rockedBurstThreshold ||
              (defender.hp < defender.maxHp * 0.28 && spec.severity === 'crushing'))
          ) {
            defender.rockedTimer = COMBAT_TUNING.rockedDurationSec
            defender.recentDamageTaken = 0
            this.statusText = `${defender.profile.archetype.name} IS ROCKED!`
          }
        }

        // Hit-confirm & counter windows
        if (blocked && !guardBroken && defender.knockdownState === 'none') {
          defender.counterWindowTimer = COMBAT_TUNING.counterWindowSec
          this.statusText = `${defender.profile.archetype.name} SHELLS UP!`
        } else if (!blocked) {
          attacker.hitConfirmedThisAction = true
          if (spec.isProbe) attacker.followUpTimer = COMBAT_TUNING.followUpWindowSec
          if (isCounterHit) {
            this.statusText = `BRUTAL COUNTER BY ${attacker.profile.archetype.name}!`
          }
        }

        if (isBody || isLegs) defender.bodyDamage = Math.min(1, defender.bodyDamage + dmg / 65)
        else defender.headDamage = Math.min(1, defender.headDamage + dmg / 58)
        this.director.applyDamage(defender.rig, defender.headDamage, defender.bodyDamage)

        _contactPos.copy(_weaponPos).lerp(_targetPos, 0.5)
        getWorldHipsXZ(attacker, _sepA)
        getWorldHipsXZ(defender, _sepB)
        _dir.set(_sepB.x - _sepA.x, 0.26, _sepB.z - _sepA.z).normalize()

        const severity: ImpactSeverity =
          guardBroken ? 'crushing' : blocked ? 'blocked' : isCounterHit ? 'crushing' : spec.severity
        this.director.onImpact({
          pos: _contactPos,
          dir: _dir,
          severity,
          isBodyShot: isBody || isLegs,
        })

        // Visceral hit-stop freeze frames
        this.hitStopTimer = guardBroken
          ? 0.068
          : blocked
            ? 0.024
            : spec.hitStop + (isCounterHit ? 0.026 : 0)
        this.cutIndex++

        if (defender.knockdownState === 'none') {
          this.applyDirectionalRecoil(defender, spec, attacker.stanceSign, blocked && !guardBroken, isCounterHit)

          const instantPush = guardBroken
            ? 0.24
            : blocked
              ? 0.05
              : spec.severity === 'crushing'
                ? 0.2
                : 0.1
          defender.pin.worldPos.x += _dir.x * instantPush
          defender.pin.worldPos.z += _dir.z * instantPush
          defender.pin.lockedFootWorldPos.x += _dir.x * instantPush
          defender.pin.lockedFootWorldPos.z += _dir.z * instantPush

          if (guardBroken) {
            this.inflictHitStun(defender, COMBAT_TUNING.guardBreakStunSec, _dir.x, _dir.z, 1.8)
            this.statusText = `GUARD SHATTERED! ${defender.profile.archetype.name} WIDE OPEN!`
          } else if (!blocked && (isCounterHit || spec.severity === 'crushing' || defender.rockedTimer > 0)) {
            const stunSec = isCounterHit ? 0.38 : spec.severity === 'crushing' ? 0.3 : 0.2
            this.inflictHitStun(defender, stunSec, _dir.x, _dir.z, spec.isKick ? 1.9 : 1.15)
          }
        }

        // LETHAL KO
        if (defender.hp <= 0) {
          this.triggerKnockdown(defender)
          if (!this.pendingResult) {
            attacker.streak++
            this.pendingResult = { winner: attacker, loser: defender }
            this.slowMoTimer = 1.9
            this.boutEndTimer = 4.0
            this.statusText = isCounterHit
              ? `COUNTER KO! ${attacker.profile.archetype.name} OBLITERATES ${defender.profile.archetype.name}!`
              : `URC KO! ${attacker.profile.archetype.name} ADVANCES!`
          }
          break
        }

        // FLASH KNOCKDOWN / SWEEP
        const flashKdChance =
          defender.rockedTimer > 0 ? 0.45 : isCounterHit ? 0.36 : defender.hp < defender.maxHp * 0.38 ? 0.28 : 0
        if (
          !blocked &&
          defender.knockdownState === 'none' &&
          (spec.tripsOnHit || (spec.severity === 'crushing' && Math.random() < flashKdChance))
        ) {
          this.triggerKnockdown(defender)
          this.slowMoTimer = 0.65
          this.statusText = spec.tripsOnHit
            ? 'VICIOUS LEG SWEEP — DOWN!'
            : isCounterHit
              ? 'FLASH COUNTER KNOCKDOWN!'
              : 'CRUSHING KNOCKDOWN!'
        }
        break
      }
    })
  }

  private triggerKnockdown(defender: FighterAgent) {
    if (defender.knockdownState !== 'none') return
    recenterRootUnderHips(defender)
    const koClips = this.catalog.knockdowns
    defender.knockdownState = 'falling'
    defender.knockdownTimer = 0
    defender.hitStunTimer = 0
    defender.rockedTimer = 0
    defender.staggerVelX = 0
    defender.staggerVelZ = 0
    defender.knockdownClip =
      koClips.length > 0 ? koClips[Math.floor(Math.random() * koClips.length)] : null
    defender.knockdownAnchorX = defender.pin.worldPos.x
    defender.knockdownAnchorZ = defender.pin.worldPos.z
    defender.slamPlayed = false
    defender.activeStrikeSpec = undefined
  }

  private applyFrozenKnockdownPose(f: FighterAgent, simDt: number) {
    f.knockdownTimer += simDt
    f.pin.worldPos.x = f.knockdownAnchorX
    f.pin.worldPos.z = f.knockdownAnchorZ
    f.pin.hasLockedFoot = false
    f.rig.root.position.set(f.knockdownAnchorX, FLOOR_SURFACE_Y, f.knockdownAnchorZ)

    if (f.knockdownState === 'falling') {
      if (f.knockdownClip) {
        const p = Math.min(1, f.knockdownTimer / Math.max(0.45, f.knockdownClip.durationSec * 0.72))
        applyClipPose(f.rig, p, f.knockdownClip, 0.38, f.stanceSign)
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
        const p = Math.min(1, f.knockdownTimer / 0.42)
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
      if (f.hp > 0 && f.knockdownTimer > 1.05) {
        f.knockdownState = 'standing'
        f.knockdownTimer = 0
      }
    } else if (f.knockdownState === 'standing') {
      const p = Math.min(1, f.knockdownTimer / 1.0)
      applyTechnicalStandUpPose(f.rig, p)
      enforceFloorContact(f.rig, FLOOR_SURFACE_Y, true)
      if (p >= 1) {
        f.knockdownState = 'none'
        f.stamina = Math.min(f.maxStamina, f.stamina + 35)
        f.pin.worldPos.set(f.knockdownAnchorX, FLOOR_SURFACE_Y, f.knockdownAnchorZ)
        assignAction(f, 'idle', this.catalog.idles[0] ?? null, { duration: 0.25, loopClip: true })
      }
    }
    f.rig.root.position.x = f.knockdownAnchorX
    f.rig.root.position.z = f.knockdownAnchorZ
  }

  private updateFighter(f: FighterAgent, opp: FighterAgent, simDt: number) {
    if (f.knockdownState !== 'none') {
      this.applyFrozenKnockdownPose(f, simDt)
      return
    }

    f.rig.root.updateMatrixWorld(true)
    opp.rig.root.updateMatrixWorld(true)
    const geom = getTrueCombatGeometry(f, opp)
    const oppGeom = getTrueCombatGeometry(opp, f)

    // Timers & stamina regen
    if (f.intent !== 'attack' && f.intent !== 'block' && f.hitStunTimer <= 0) {
      f.stamina = Math.min(f.maxStamina, f.stamina + COMBAT_TUNING.staminaRegenPerSec * simDt)
    }
    if (f.counterWindowTimer > 0) f.counterWindowTimer = Math.max(0, f.counterWindowTimer - simDt)
    if (f.followUpTimer > 0) f.followUpTimer = Math.max(0, f.followUpTimer - simDt)
    if (f.rockedTimer > 0) f.rockedTimer = Math.max(0, f.rockedTimer - simDt)
    if (f.recentDamageDecayTimer > 0) {
      f.recentDamageDecayTimer -= simDt
      if (f.recentDamageDecayTimer <= 0) f.recentDamageTaken = 0
    }

    // Apply decaying stagger momentum from heavy impacts
    if (Math.hypot(f.staggerVelX, f.staggerVelZ) > 0.02) {
      const nextX = f.pin.worldPos.x + f.staggerVelX * simDt
      const nextZ = f.pin.worldPos.z + f.staggerVelZ * simDt
      const r = Math.hypot(nextX, nextZ)
      const clampScale = r > COMBAT_TUNING.ringWalkLimit ? COMBAT_TUNING.ringWalkLimit / r : 1
      const dx = nextX * clampScale - f.pin.worldPos.x
      const dz = nextZ * clampScale - f.pin.worldPos.z
      f.pin.worldPos.x += dx
      f.pin.worldPos.z += dz
      f.pin.lockedFootWorldPos.x += dx
      f.pin.lockedFootWorldPos.z += dz
      const damp = Math.exp(-9.5 * simDt)
      f.staggerVelX *= damp
      f.staggerVelZ *= damp
    }

    // Hit-stun countdown
    if (f.hitStunTimer > 0) {
      f.hitStunTimer = Math.max(0, f.hitStunTimer - simDt)
      if (f.hitStunTimer <= 0 && f.intent === 'stunned') {
        decideNextTacticalAction(f, opp, geom.dist, geom.oppWallDist, geom.desiredYaw, geom.angleErr, this.catalog)
      }
    }

    // Non-linear whip-and-snap attack timing: explode through impactU, weighty recovery
    let actionDt = simDt
    if (f.intent === 'attack' && f.activeClip && f.activeStrikeSpec && !f.activeStrikeSpec.isCombo) {
      const u = f.actionTime / Math.max(0.05, f.actionDuration)
      const imp = f.activeClip.impactU
      if (u >= imp - 0.16 && u <= imp + 0.08) {
        actionDt = simDt * 1.46 // Explosive whip through impact
      } else if (u < imp - 0.16) {
        actionDt = simDt * 1.08 // Fast coil
      } else {
        actionDt = simDt * 0.9 // Heavy follow-through
      }
    }
    f.actionTime += actionDt

    if (f.intent === 'attack') {
      f.noAttackTimer = 0
    } else {
      f.noAttackTimer += simDt
    }

    if (this.boutEndTimer <= 0 && f.hitStunTimer <= 0) {
      const interrupted = tryReactiveInterrupt(
        f,
        opp,
        geom.dist,
        geom.oppWallDist,
        geom.desiredYaw,
        geom.angleErr,
        oppGeom.angleErr,
        this.catalog
      )
      if (
        !interrupted &&
        ((!f.activeClip && this.catalog.all.length > 0 && f.intent === 'idle') ||
          f.actionTime >= f.actionDuration)
      ) {
        decideNextTacticalAction(
          f,
          opp,
          geom.dist,
          geom.oppWallDist,
          geom.desiredYaw,
          geom.angleErr,
          this.catalog
        )
      }
    } else if (this.boutEndTimer > 0 && f.intent !== 'idle') {
      assignAction(f, 'idle', this.catalog.idles[0] ?? null, { duration: 1.5, loopClip: true })
    }

    const blendRate =
      f.intent === 'attack' || f.intent === 'block' || f.intent === 'stunned'
        ? 1 - Math.exp(-48 * Math.max(simDt, 0.008))
        : 1 - Math.exp(-32 * Math.max(simDt, 0.008))

    let stanceFoot: 'left' | 'right' | 'none' = 'left'

    if (
      f.intent === 'walk_in' ||
      f.intent === 'retreat' ||
      f.intent === 'strafe_left' ||
      f.intent === 'strafe_right'
    ) {
      let locoMode: AnimState = 'walk_natural'
      if (f.intent === 'walk_in') {
        f.locoPhase += simDt * COMBAT_TUNING.walkCadence
        locoMode = 'walk_natural'
      } else if (f.intent === 'retreat') {
        f.locoPhase = Math.max(10, f.locoPhase - simDt * COMBAT_TUNING.retreatCadence)
        locoMode = 'walk_natural'
      } else if (f.intent === 'strafe_left') {
        f.locoPhase += simDt * COMBAT_TUNING.strafeCadence
        locoMode = 'strafe_left'
      } else {
        f.locoPhase += simDt * COMBAT_TUNING.strafeCadence
        locoMode = 'strafe_right'
      }

      stanceFoot = applyBoxerPose(f.rig, f.locoPhase, locoMode, blendRate, undefined, undefined, {
        fatigue: 1 - f.stamina / f.maxStamina,
        stanceSign: 1,
      })
    } else if (f.activeClip) {
      const clipSpan = Math.max(0.1, f.loopClip ? f.activeClip.durationSec : f.actionDuration)
      const u = f.loopClip
        ? (f.actionTime % clipSpan) / clipSpan
        : THREE.MathUtils.clamp(f.actionTime / clipSpan, 0, 1)
      stanceFoot = applyClipPose(f.rig, u, f.activeClip, blendRate, f.stanceSign)

      // Smart forward hip clamping: prevents BIG_TRAVEL kicks/lunges from overshooting past opponent
      const rootToOppDist = Math.hypot(
        opp.pin.worldPos.x - f.pin.worldPos.x,
        opp.pin.worldPos.z - f.pin.worldPos.z
      )
      const maxForwardZ = Math.max(0.28, rootToOppDist - 0.62)
      if (f.rig.hips.position.z > maxForwardZ) {
        f.rig.hips.position.z = maxForwardZ
      }
      const maxHipXZ = f.activeStrikeSpec?.isBigTravel ? 1.55 : f.activeStrikeSpec?.isKick ? 1.25 : 0.88
      const hDist = Math.hypot(f.rig.hips.position.x, f.rig.hips.position.z)
      if (hDist > maxHipXZ) {
        const s = maxHipXZ / hDist
        f.rig.hips.position.x *= s
        f.rig.hips.position.z *= s
      }
    }

    // Live World-Space Aim-Homing IK (supports single punches AND multi-hit combos!)
    if (
      f.intent === 'attack' &&
      f.activeClip &&
      f.activeStrikeSpec &&
      !f.activeStrikeSpec.isKick &&
      opp.intent !== 'dodge' &&
      opp.knockdownState === 'none'
    ) {
      const spec = f.activeStrikeSpec
      const isFistStrike = spec.hand === 'left' || spec.hand === 'right' || spec.hand === 'both'
      if (isFistStrike && geom.dist <= spec.maxRangeM + 0.28) {
        const u = f.actionTime / Math.max(0.05, f.actionDuration)

        // For combos, find nearest active window center; for singles, use impactU
        let peakCenter = f.activeClip.impactU
        let activeWinIdx = 0
        if (spec.isCombo && spec.windows.length > 0) {
          let bestDist = 99
          spec.windows.forEach(([ws, we], i) => {
            const c = (ws + we) * 0.5
            const d = Math.abs(u - c)
            if (d < bestDist) {
              bestDist = d
              peakCenter = c
              activeWinIdx = i
            }
          })
        }

        const distToPeak = Math.abs(u - peakCenter)
        const peakFactor = THREE.MathUtils.clamp(1 - distToPeak / 0.3, 0.2, 1)
        const aimBlend = peakFactor * (spec.isShortArm ? 0.9 : 0.82)
        const extraExtend =
          COMBAT_TUNING.basePunchExtendM +
          (spec.isShortArm ? COMBAT_TUNING.shortPunchExtraExtendM : 0)

        if (aimBlend > 0.02) {
          f.rig.root.updateMatrixWorld(true)
          getWorldHipsXZ(f, _selfWorldHips)
          const tObj = spec.target === 'body' ? opp.rig.bodyTarget : opp.rig.chinTarget
          tObj.getWorldPosition(_targetPos)

          // Fixed world-space direction vector toward opponent target
          _dir.set(_targetPos.x - _selfWorldHips.x, 0, _targetPos.z - _selfWorldHips.z)
          if (_dir.lengthSq() > 1e-4) {
            _dir.normalize()
            _targetPos.addScaledVector(_dir, extraExtend * peakFactor)
          }

          const arch = f.rig.archetype
          const m = f.stanceSign === -1
          let useLeft = false
          let useRight = false

          if (spec.hand === 'both') {
            // Alternate left/right fists across combo windows, favoring whichever fist is closer
            f.rig.leftFist.getWorldPosition(_fistL)
            f.rig.rightFist.getWorldPosition(_fistR)
            const leftCloser = _fistL.distanceTo(_targetPos) < _fistR.distanceTo(_targetPos)
            useLeft = activeWinIdx % 2 === 0 ? leftCloser : !leftCloser
            useRight = !useLeft
          } else {
            useLeft = (spec.hand === 'left' && !m) || (spec.hand === 'right' && m)
            useRight = (spec.hand === 'right' && !m) || (spec.hand === 'left' && m)
          }

          if (useLeft) {
            f.rig.leftElbow.getWorldPosition(_polePos)
            solveArmPoleIK(
              f.rig.leftShoulder,
              f.rig.leftElbow,
              _targetPos,
              _polePos,
              arch.upperArmLen,
              arch.forearmLen + 0.13,
              aimBlend
            )
          } else if (useRight) {
            f.rig.rightElbow.getWorldPosition(_polePos)
            solveArmPoleIK(
              f.rig.rightShoulder,
              f.rig.rightElbow,
              _targetPos,
              _polePos,
              arch.upperArmLen,
              arch.forearmLen + 0.13,
              aimBlend
            )
          }
        }
      }
    }

    preventArmOverlap(f.rig)

    // Spring-damper physical recoil (pitch, yaw, roll) + rocked wobble
    const stiffness = 135
    const damping = 12.5
    f.recoilPitchVel += (-stiffness * f.recoilPitch - damping * f.recoilPitchVel) * simDt
    f.recoilYawVel += (-stiffness * f.recoilYaw - damping * f.recoilYawVel) * simDt
    f.recoilRollVel += (-stiffness * f.recoilRoll - damping * f.recoilRollVel) * simDt
    f.recoilPitch += f.recoilPitchVel * simDt
    f.recoilYaw += f.recoilYawVel * simDt
    f.recoilRoll += f.recoilRollVel * simDt

    const rockedSway = f.rockedTimer > 0 ? Math.sin(this.simTime * 8.5) * 0.12 : 0
    f.rig.chest.rotation.x += f.recoilPitch * 0.48
    f.rig.chest.rotation.y += f.recoilYaw * 0.36
    f.rig.chest.rotation.z += f.recoilRoll * 0.32 + rockedSway
    f.rig.neck.rotation.x += f.recoilPitch * 0.72
    f.rig.neck.rotation.y += f.recoilYaw * 0.8
    f.rig.neck.rotation.z += f.recoilRoll * 0.55 + rockedSway * 1.3

    // Stabilize chest twist & head gaze on spinny clips so fighters lock eyes on target
    if (f.intent === 'attack') {
      const spinny = Boolean(f.activeStrikeSpec?.isSpinny)
      f.rig.chest.rotation.y *= spinny ? 0.42 : 0.85
      f.rig.neck.rotation.y *= spinny ? 0.14 : 0.24
      f.rig.neck.rotation.z *= spinny ? 0.14 : 0.24
    }

    let targetYaw = geom.desiredYaw
    let turnRate = 0.3
    if (f.intent === 'attack' && f.activeClip) {
      const u = f.actionTime / Math.max(0.05, f.actionDuration)
      if (u < f.activeClip.impactU * 0.75) {
        targetYaw = geom.desiredYaw
        turnRate = 0.28
      } else {
        targetYaw = f.attackYaw
        turnRate = 0.12
      }
    }

    pinStanceFootAndGround(
      f.rig,
      stanceFoot,
      f.pin,
      FLOOR_SURFACE_Y,
      COMBAT_TUNING.ringWalkLimit,
      targetYaw,
      turnRate
    )
  }

  private buildHudSnapshot(): HudSnapshot {
    const snap = this.engine.getSnapshot()
    const formatModeLabel = (f: FighterAgent) => {
      if (f.intent === 'stunned') return 'STAGGERED'
      if (f.rockedTimer > 0 && f.intent !== 'attack') return 'ROCKED'
      if (f.intent === 'walk_in') return 'press forward'
      if (f.intent === 'retreat') return 'step back'
      if (f.intent === 'strafe_left') return 'circle left'
      if (f.intent === 'strafe_right') return 'circle right'
      return f.activeClip ? f.activeClip.moveName : 'loading'
    }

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
        mode: formatModeLabel(this.hero),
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
        mode: formatModeLabel(this.rival),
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
        const timeScale = this.slowMoTimer > 0 ? 0.24 : 1.0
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

    if (simDt > 0) {
      this.updateFighter(this.hero, this.rival, simDt)
      this.updateFighter(this.rival, this.hero, simDt)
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