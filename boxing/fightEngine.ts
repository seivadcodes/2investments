import * as THREE from 'three'
import { AnimState, BoxerRig } from './types'
import { LeagueTier, Participant, PARTICIPANTS } from './characters'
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
  CountryStanding,
  FighterRecord,
  TournamentEngine,
  TournamentFormat,
} from './tournamentEngine'

// ============================================================================
// 1. LIVE COMBAT TUNING KNOBS
// ============================================================================
const COMBAT_TUNING = {
  canvasY: 0.25,
  arenaRadius: 4.5,
  ringWalkLimit: 3.25,
  preFightSec: 2.6,
  boutEndTotalSec: 4.3,
  postFightCardDelaySec: 1.35, // Let slow-mo KO fall play before result card slams in
  minBodySeparationM: 0.72,

  clinchMaxM: 0.94,
  punchMaxM: 1.16,
  kickMinM: 1.06,
  kickMaxM: 1.62,

  maxAttackAngleRad: 0.48,
  maxNeutralStateSec: 1.35,
  forceAttackAfterSec: 1.6,
  comboAbortAngleRad: 0.82,
  comboAbortExtraRangeM: 0.42,
  basePunchExtendM: 0.16,
  shortPunchExtraExtendM: 0.14,

  baseReactionDelaySec: 0.15,
  blockChipDamageMult: 0.22,
  counterWindowSec: 0.32,
  followUpWindowSec: 0.38,
  whiffPunishChance: 0.75,
  mirrorAttackChance: 0.15,

  walkCadence: 1.26,
  retreatCadence: 0.95,
  strafeCadence: 1.12,
  staminaRegenPerSec: 24,
}

const FLOOR_SURFACE_Y = COMBAT_TUNING.canvasY + 0.02

const SPINNY_LOOK_CLIPS = new Set([
  'chapa_2',
  'martelo_3',
  'meia_lua_de_frente',
  'spin_flip_kick',
  'armada_to_esquiva',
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
])

// ============================================================================
// 2. TYPES & CLIP CLASSIFICATION
// ============================================================================
type ClipRole = 'idle' | 'walk' | 'block' | 'dodge' | 'knockdown' | 'standup' | 'attack'
type TacticalIntent =
  | 'idle'
  | 'walk_in'
  | 'strafe_left'
  | 'strafe_right'
  | 'retreat'
  | 'attack'
  | 'block'
  | 'dodge'

type RangeBand = 'clinch' | 'pocket' | 'kick'

interface StrikeSpec {
  effectiveDuration: number
  staminaCost: number
  damage: number
  hitStop: number
  target: 'head' | 'body' | 'legs'
  hand: 'left' | 'right' | 'both' | 'leftFoot' | 'rightFoot' | 'bothFeet'
  severity: 'light' | 'heavy' | 'crushing'
  windows: [number, number][]
  minRangeM: number
  maxRangeM: number
  idealRangeM: number
  rangeBand: RangeBand
  isKick: boolean
  isProbe: boolean
  isShortArm: boolean
  isSpinny: boolean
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
  standups: ArenaClip[]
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
  exchangeCount: number
  hitWindowsUsed: Set<number>
  knockdownState: 'none' | 'falling' | 'down' | 'standing'
  knockdownTimer: number
  knockdownClip: ArenaClip | null
  standupClip: ArenaClip | null
  knockdownAnchorX: number
  knockdownAnchorZ: number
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
  countryCode: string
  countryName: string
  flagUrl: string
  tier: LeagueTier
  specialty: string
  portraitUrl: string
  hp: number
  maxHp: number
  stamina: number
  streak: number
  mode: string
  intent: string
}

export interface PostFightResult {
  winner: FighterHudCard
  loser: FighterHudCard
  finishingMove: string
  boutDurationSec: number
  roundLabel: string
  boutNumber: number
  tierEvent: string | null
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
  lastTierEvent: string | null
  preFightVisible: boolean
  preFightProgress: number
  postFightVisible: boolean
  postFightProgress: number
  postFightResult: PostFightResult | null
  clipCount: number
  bracketSlots: BracketSlot[]
  standings: FighterRecord[]
  countryStandings: CountryStanding[]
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
  const name = clip.moveName.toLowerCase()
  const cat = clip.category.toLowerCase()
  if (/get_up|getting_up|stand_up|standup|kip_up/.test(name) || cat === 'standup') return 'standup'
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
  const isSnappy = tags.includes('snappy') || clip.durationSec <= 0.78
  const isHeavy = tags.includes('heavy') || tags.includes('power')
  const isAerial = tags.includes('aerial') || tags.includes('flashy')
  const isShortArm = SHORT_ARM_CLIPS.has(name)
  const isSpinny = SPINNY_LOOK_CLIPS.has(name)

  const speedScale = isCombo
    ? 1.2
    : isKick
      ? 1.16
      : clip.durationSec > 1.35
        ? 1.28
        : clip.durationSec > 0.95
          ? 1.16
          : 1.06
  const effectiveDuration = Math.max(0.35, clip.durationSec / speedScale)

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
    const hits = clip.durationSec > 2.6 ? 4 : 3
    windows = []
    for (let i = 0; i < hits; i++) {
      const center = THREE.MathUtils.lerp(0.18, 0.82, i / Math.max(1, hits - 1))
      windows.push([Math.max(0.06, center - 0.09), Math.min(0.95, center + 0.1)])
    }
  } else {
    windows = [[Math.max(0.05, hitU - 0.16), Math.min(0.96, hitU + 0.18)]]
  }

  const target: StrikeSpec['target'] = isSweep
    ? 'legs'
    : /body|gut|quad/.test(name)
      ? 'body'
      : 'head'

  let rangeBand: RangeBand = 'pocket'
  let minRangeM = 0.65
  let maxRangeM = COMBAT_TUNING.punchMaxM
  let idealRangeM = 0.94

  if (isElbow && !isCombo) {
    rangeBand = 'clinch'
    minRangeM = 0.62
    maxRangeM = COMBAT_TUNING.clinchMaxM
    idealRangeM = 0.82
  } else if (isKick) {
    rangeBand = 'kick'
    minRangeM = isSweep ? 0.85 : COMBAT_TUNING.kickMinM
    maxRangeM = /flying_kick|armada|spin_flip_kick|kicking_1|kicking_2/.test(name)
      ? COMBAT_TUNING.kickMaxM
      : 1.48
    idealRangeM = isSweep ? 1.1 : 1.32
  } else if (isCombo) {
    rangeBand = 'pocket'
    minRangeM = 0.68
    maxRangeM = COMBAT_TUNING.punchMaxM
    idealRangeM = 0.92
  }

  const isProbe = isSnappy && !isCombo && !isAerial && !isKick

  return {
    effectiveDuration,
    staminaCost: isCombo ? 16 : isKick ? 15 : isSnappy ? 7 : 11,
    damage: isCombo ? 8 : isSweep ? 13 : isKick ? 24 : isSnappy ? 9 : isHeavy ? 17 : 12,
    hitStop: isKick ? 0.052 : isHeavy ? 0.042 : 0.026,
    target,
    hand,
    severity: isKick || isHeavy ? 'crushing' : isSnappy ? 'light' : 'heavy',
    windows,
    minRangeM,
    maxRangeM,
    idealRangeM,
    rangeBand,
    isKick,
    isProbe,
    isShortArm,
    isSpinny,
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
    standups: all.filter((c) => c.role === 'standup'),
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
    if (/kick|taekwondo|muay|acrobat|ninja|capoeira/.test(spec)) score *= 2.7
    if ((mw.roundhouse_kick ?? 0) >= 2 || (mw.front_kick ?? 0) >= 2) score *= 1.6
  }
  if (clip.category === 'combo' || clip.tags.includes('combo')) {
    if ((mw.combo_123 ?? 0) >= 1.5 || (mw.combo_body_head ?? 0) >= 1.5) score *= 1.5
  }

  if (clip.moveName === 'fist_fight_b' || clip.moveName === 'punching_bag') {
    score *= 0.25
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
  return { dist, desiredYaw, angleErr }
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
  if (wallDist > 2.25) {
    const rightX = Math.cos(self.pin.facingYaw)
    const rightZ = -Math.sin(self.pin.facingYaw)
    const dotTowardCenter = -_hipsA.x * rightX + -_hipsA.z * rightZ
    return dotTowardCenter >= 0 ? 'strafe_right' : 'strafe_left'
  }
  return Math.random() > 0.5 ? 'strafe_right' : 'strafe_left'
}

// ============================================================================
// 4. FIGHT BRAIN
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
  opts: { duration?: number; stanceSign?: 1 | -1; loopClip?: boolean; attackYaw?: number } = {}
) {
  recenterRootUnderHips(f)

  f.intent = intent
  f.activeClip = clip
  f.stanceSign = opts.stanceSign ?? f.baseStanceSign
  if (opts.attackYaw !== undefined) f.attackYaw = opts.attackYaw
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

function pickAttackForRange(
  self: FighterAgent,
  opp: FighterAgent,
  dist: number,
  catalog: ClipCatalog,
  preferFast: boolean,
  preferHeavyFinisher: boolean
): ArenaClip | null {
  const inRange = catalog.attacks.filter((clip) => {
    const s = clip.strikeSpec
    if (!s) return false
    const effectiveMin = s.isKick ? Math.max(0.88, s.minRangeM - 0.14) : s.minRangeM
    return dist >= effectiveMin && dist <= s.maxRangeM
  })

  if (inRange.length === 0) return null

  const pool = preferFast
    ? inRange.filter((c) => c.strikeSpec!.isProbe || c.strikeSpec!.effectiveDuration <= 0.85)
    : inRange
  const finalPool = pool.length > 0 ? pool : inRange

  const oppLowHp = opp.hp < opp.maxHp * 0.4
  const oppGassed = opp.stamina < 24
  const inKickBand = dist >= COMBAT_TUNING.kickMinM && dist <= COMBAT_TUNING.kickMaxM

  const weighted = finalPool.map((clip) => {
    const spec = clip.strikeSpec!
    let w = Math.max(0.15, scoreClipForFighter(clip, self.profile))

    if (clip.moveName === self.lastAttackName && finalPool.length > 1) w *= 0.08

    if (spec.isKick) {
      w *= inKickBand ? 3.2 : 0.65
      if (PRIORITY_KICKS.has(clip.moveName.toLowerCase())) w *= 1.35
    } else if (inKickBand) {
      w *= 0.42
    } else {
      w *= 1.4
    }

    const err = Math.abs(spec.idealRangeM - dist)
    w *= Math.exp(-err * err * 3.2)

    if (preferHeavyFinisher || oppLowHp || oppGassed) {
      if (spec.severity === 'crushing' || clip.category === 'combo' || spec.isKick) w *= 2.4
      if (spec.isProbe) w *= 0.35
    } else if (self.exchangeCount === 0 && !inKickBand) {
      if (spec.isProbe) w *= 1.8
    }

    if (spec.tripsOnHit && (opp.intent === 'walk_in' || oppGassed)) {
      w *= 2.0
    }

    if (self.stamina < spec.staminaCost + 6) w *= 0.2

    return { item: clip, w }
  })

  return pickWeighted(weighted)
}

function fireCounterAttack(
  self: FighterAgent,
  opp: FighterAgent,
  dist: number,
  desiredYaw: number,
  angleErr: number,
  catalog: ClipCatalog
): boolean {
  if (Math.abs(angleErr) > COMBAT_TUNING.maxAttackAngleRad) return false
  const chosen = pickAttackForRange(self, opp, dist, catalog, true, false)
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

  if (
    catalog.dodges.length > 0 &&
    self.stamina > 30 &&
    (oppSpec.tripsOnHit || (oppSpec.severity === 'crushing' && Math.random() < 0.18))
  ) {
    const dodge = catalog.dodges[Math.floor(Math.random() * catalog.dodges.length)]
    assignAction(self, 'dodge', dodge, {
      duration: Math.min(dodge.durationSec * 0.8, 1.05),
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
  const blockDur = Math.max(0.42, Math.min(0.75, opp.actionDuration * 0.6))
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
  desiredYaw: number,
  angleErr: number,
  oppAngleErr: number,
  catalog: ClipCatalog
): boolean {
  if (self.knockdownState !== 'none' || opp.knockdownState !== 'none') return false

  if (self.intent === 'attack' && self.activeStrikeSpec && self.actionTime > 0.45) {
    const spec = self.activeStrikeSpec
    const outOfRange = dist > spec.maxRangeM + COMBAT_TUNING.comboAbortExtraRangeM
    const offAxis = Math.abs(angleErr) > COMBAT_TUNING.comboAbortAngleRad
    if (outOfRange || offAxis) {
      decideNextTacticalAction(self, opp, dist, desiredYaw, angleErr, catalog)
      return true
    }
  }

  if (self.counterWindowTimer > 0 && self.intent === 'block' && self.actionTime > 0.16) {
    self.counterWindowTimer = 0
    if (self.stamina > 12 && fireCounterAttack(self, opp, dist, desiredYaw, angleErr, catalog)) {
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

  if (self.actionTime >= COMBAT_TUNING.maxNeutralStateSec) {
    decideNextTacticalAction(self, opp, dist, desiredYaw, angleErr, catalog)
    return true
  }

  if (self.intent === 'walk_in' && dist <= 1.38) {
    decideNextTacticalAction(self, opp, dist, desiredYaw, angleErr, catalog)
    return true
  }

  if (
    opp.intent === 'attack' &&
    opp.activeClip &&
    opp.activeStrikeSpec &&
    Math.abs(oppAngleErr) < 0.65
  ) {
    const oppU = opp.actionTime / Math.max(0.05, opp.actionDuration)
    const impactU = opp.activeClip.impactU

    const recoveryLeft = (1 - oppU) * opp.actionDuration
    if (
      oppU > impactU + 0.12 &&
      recoveryLeft > 0.24 &&
      opp.hitWindowsUsed.size === 0 &&
      dist <= COMBAT_TUNING.kickMaxM &&
      self.stamina > 14 &&
      self.reactedToOppActionId !== opp.actionCounter
    ) {
      self.reactedToOppActionId = opp.actionCounter
      if (Math.random() < COMBAT_TUNING.whiffPunishChance) {
        return fireCounterAttack(self, opp, dist, desiredYaw, angleErr, catalog)
      }
    }

    const fatiguePenalty = (1 - self.stamina / self.maxStamina) * 0.12
    const reactionDelay = COMBAT_TUNING.baseReactionDelaySec + fatiguePenalty
    const timeToImpact = (impactU - oppU) * opp.actionDuration

    if (
      opp.actionTime >= reactionDelay &&
      timeToImpact > 0.06 &&
      timeToImpact < 0.65 &&
      dist <= opp.activeStrikeSpec.maxRangeM + 0.22 &&
      self.reactedToOppActionId !== opp.actionCounter
    ) {
      self.reactedToOppActionId = opp.actionCounter
      const repeats = self.oppRecentCategories.filter(
        (c) => c === opp.activeClip?.category
      ).length
      const baseReadChance =
        opp.activeStrikeSpec.severity === 'crushing'
          ? 0.6
          : opp.activeStrikeSpec.severity === 'heavy'
            ? 0.46
            : 0.28
      const defenseChance = Math.min(0.82, baseReadChance + repeats * 0.12)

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
  desiredYaw: number,
  angleErr: number,
  catalog: ClipCatalog
) {
  if (catalog.all.length === 0) {
    assignAction(self, 'idle', null, { duration: 0.4 })
    return
  }

  if (opp.knockdownState !== 'none') {
    if (dist < 1.45) {
      assignAction(self, 'retreat', null, { duration: 0.45 })
    } else {
      assignAction(self, 'idle', pickIdleClip(catalog, false), { duration: 0.5, loopClip: true })
    }
    return
  }

  if (Math.abs(angleErr) > COMBAT_TUNING.maxAttackAngleRad) {
    self.pin.facingYaw = normalizeAngle(self.pin.facingYaw + angleErr * 0.65)
    self.rig.root.rotation.y = self.pin.facingYaw
  }

  if (dist > COMBAT_TUNING.kickMaxM) {
    assignAction(self, 'walk_in', null, { duration: 0.45 })
    return
  }

  const forceAttack = self.noAttackTimer >= COMBAT_TUNING.forceAttackAfterSec

  if (!forceAttack && self.followUpTimer > 0 && self.stamina > 18) {
    self.followUpTimer = 0
    const finisher = pickAttackForRange(self, opp, dist, catalog, false, true)
    if (finisher) {
      assignAction(self, 'attack', finisher, { attackYaw: desiredYaw })
      return
    }
  }

  const needsReset =
    !forceAttack && (self.stamina < 18 || (self.exchangeCount >= 3 && Math.random() < 0.42))
  if (needsReset) {
    self.exchangeCount = 0
    if (dist < 0.9 && Math.random() < 0.5) {
      assignAction(self, 'retreat', null, { duration: 0.42 })
    } else if (Math.random() < 0.72) {
      assignAction(self, chooseSmartStrafe(self), null, { duration: 0.45 + Math.random() * 0.25 })
    } else {
      assignAction(self, 'idle', pickIdleClip(catalog, self.stamina > 35), {
        duration: 0.38,
        loopClip: true,
      })
    }
    return
  }

  const chosen = pickAttackForRange(self, opp, dist, catalog, false, forceAttack)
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

  assignAction(self, 'walk_in', null, { duration: 0.32 })
}

// ============================================================================
// 5. PHYSICS & SIMULATION ENGINE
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
  const minDist = isDown ? 0.68 : COMBAT_TUNING.minBodySeparationM
  const dx = _sepB.x - _sepA.x
  const dz = _sepB.z - _sepA.z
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
  private finishingMoveName = 'KNOCKOUT STRIKE'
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
    this.refreshPortraits()
    this.statusText = `${startBout.roundLabel} — ${this.hero.profile.archetype.name} VS ${this.rival.profile.archetype.name}`

    window.addEventListener('pointerdown', this.unlockAudio)
    window.addEventListener('keydown', this.unlockAudio)
    window.addEventListener('resize', this.onResize)

    void this.reloadClips()
    this.lastFrame = performance.now()
    this.syncHudNow()
    this.raf = requestAnimationFrame(this.tick)
  }

  private refreshPortraits() {
    this.heroPortrait = getBotPortrait(this.hero.profile, (url) => {
      this.heroPortrait = url
      this.syncHudNow()
    })
    this.rivalPortrait = getBotPortrait(this.rival.profile, (url) => {
      this.rivalPortrait = url
      this.syncHudNow()
    })
  }

  public async reloadClips(): Promise<number> {
    const raw = await fetchAllArenaClips()
    this.catalog = buildCatalog(raw)
    if (this.catalog.idles.length > 0) {
      if (!this.hero.activeClip) {
        assignAction(this.hero, 'idle', this.catalog.idles[0], { duration: 0.6, loopClip: true })
      }
      if (!this.rival.activeClip) {
        assignAction(this.rival, 'idle', this.catalog.idles[0], { duration: 0.6, loopClip: true })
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
      actionDuration: 0.45,
      noAttackTimer: 0,
      loopClip: true,
      locoPhase: 1000,
      lastAttackName: '',
      oppRecentCategories: [],
      reactedToOppActionId: -1,
      actionCounter: 0,
      counterWindowTimer: 0,
      followUpTimer: 0,
      exchangeCount: 0,
      hitWindowsUsed: new Set(),
      knockdownState: 'none',
      knockdownTimer: 0,
      knockdownClip: null,
      standupClip: null,
      knockdownAnchorX: startX,
      knockdownAnchorZ: 0,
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
    this.finishingMoveName = 'KNOCKOUT STRIKE'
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
    this.refreshPortraits()

    const snap = this.engine.getSnapshot()
    this.statusText = `${snap.roundLabel} — ${this.hero.profile.archetype.name} VS ${this.rival.profile.archetype.name}`
  }

  private commitBoutOutcomeAndNext() {
    if (!this.pendingResult) return
    const { winner, loser } = this.pendingResult
    const outcome = this.engine.recordBoutResult(winner.profile.id, loser.profile.id, this.roundTime)

    if (outcome.isChampionshipComplete && outcome.champion) {
      this.statusText = `WRC CHAMPION CROWNED: ${outcome.champion.name}!`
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
        if (_weaponPos.distanceTo(_targetPos) < 0.23) {
          this.clashCooldown = 0.42
          _contactPos.copy(_weaponPos).lerp(_targetPos, 0.5)
          _dir.set(0, 1, 0)
          this.director.onImpact({ pos: _contactPos, dir: _dir, severity: 'clash' })
          this.hitStopTimer = 0.035
          this.hero.recoilPitchVel -= 3.8
          this.rival.recoilPitchVel -= 3.8
          this.statusText = 'WRC STEEL CLASH!'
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

        const hurtRadius = isLegs ? 0.52 : spec.isKick ? 0.48 : isBody ? 0.4 : 0.38
        const isBlocking = defender.intent === 'block'
        const guardRadius =
          defender.knockdownState !== 'none' || isLegs ? 0 : isBlocking ? 0.36 : 0.14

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
        } else if (!blocked && spec.isProbe) {
          attacker.followUpTimer = COMBAT_TUNING.followUpWindowSec
        }

        if (isBody || isLegs) defender.bodyDamage = Math.min(1, defender.bodyDamage + dmg / 75)
        else defender.headDamage = Math.min(1, defender.headDamage + dmg / 65)
        this.director.applyDamage(defender.rig, defender.headDamage, defender.bodyDamage)

        _contactPos.copy(_weaponPos).lerp(_targetPos, 0.5)
        getWorldHipsXZ(attacker, _sepA)
        getWorldHipsXZ(defender, _sepB)
        _dir.set(_sepB.x - _sepA.x, 0.28, _sepB.z - _sepA.z).normalize()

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

          const push = blocked ? 0.04 : spec.severity === 'crushing' ? 0.16 : 0.08
          defender.pin.worldPos.x += _dir.x * push
          defender.pin.worldPos.z += _dir.z * push
          defender.pin.lockedFootWorldPos.x += _dir.x * push
          defender.pin.lockedFootWorldPos.z += _dir.z * push
        }

        if (defender.hp <= 0) {
          this.triggerKnockdown(defender)
          if (!this.pendingResult) {
            attacker.streak++
            this.finishingMoveName = (attacker.activeClip?.moveName ?? 'knockout strike')
              .replace(/_/g, ' ')
              .toUpperCase()
            this.pendingResult = { winner: attacker, loser: defender }
            this.slowMoTimer = 1.65
            this.boutEndTimer = COMBAT_TUNING.boutEndTotalSec
            this.statusText = `WRC KO! ${attacker.profile.archetype.name} ADVANCES!`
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
    recenterRootUnderHips(defender)
    const koClips = this.catalog.knockdowns
    defender.knockdownState = 'falling'
    defender.knockdownTimer = 0
    defender.knockdownClip =
      koClips.length > 0 ? koClips[Math.floor(Math.random() * koClips.length)] : null
    defender.standupClip = null
    defender.knockdownAnchorX = defender.pin.worldPos.x
    defender.knockdownAnchorZ = defender.pin.worldPos.z
    defender.slamPlayed = false
    defender.activeStrikeSpec = undefined
  }

  private applyFrozenKnockdownPose(f: FighterAgent, opp: FighterAgent, simDt: number) {
    f.knockdownTimer += simDt
    f.pin.worldPos.x = f.knockdownAnchorX
    f.pin.worldPos.z = f.knockdownAnchorZ
    f.pin.hasLockedFoot = false
    f.rig.root.position.set(f.knockdownAnchorX, FLOOR_SURFACE_Y, f.knockdownAnchorZ)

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

      if (f.hp > 0 && f.knockdownTimer > 1.0) {
        f.rig.root.updateMatrixWorld(true)
        getWorldHipsXZ(f, _hipsA)
        const clamped = Math.hypot(_hipsA.x, _hipsA.z)
        const s = clamped > COMBAT_TUNING.ringWalkLimit ? COMBAT_TUNING.ringWalkLimit / clamped : 1
        f.knockdownAnchorX = _hipsA.x * s
        f.knockdownAnchorZ = _hipsA.z * s

        f.pin.worldPos.set(f.knockdownAnchorX, FLOOR_SURFACE_Y, f.knockdownAnchorZ)
        f.rig.root.position.set(f.knockdownAnchorX, FLOOR_SURFACE_Y, f.knockdownAnchorZ)
        f.rig.hips.position.x = 0
        f.rig.hips.position.z = 0

        const standups = this.catalog.standups
        f.standupClip =
          standups.length > 0 ? standups[Math.floor(Math.random() * standups.length)] : null
        f.knockdownState = 'standing'
        f.knockdownTimer = 0
      }
    } else if (f.knockdownState === 'standing') {
      opp.rig.root.updateMatrixWorld(true)
      getWorldHipsXZ(opp, _hipsB)
      const desiredYaw = Math.atan2(_hipsB.x - f.knockdownAnchorX, _hipsB.z - f.knockdownAnchorZ)

      if (f.standupClip) {
        const standDur = Math.max(0.9, f.standupClip.durationSec / 1.45)
        const p = Math.min(1, f.knockdownTimer / standDur)
        applyClipPose(f.rig, p, f.standupClip, 0.35, f.stanceSign)
        f.rig.hips.position.x = 0
        f.rig.hips.position.z = 0
        enforceFloorContact(f.rig, FLOOR_SURFACE_Y, true)

        if (p > 0.25) {
          const err = normalizeAngle(desiredYaw - f.pin.facingYaw)
          f.pin.facingYaw = normalizeAngle(f.pin.facingYaw + err * Math.min(1, simDt * 7.5))
          f.rig.root.rotation.y = f.pin.facingYaw
        }

        if (p >= 1) {
          f.knockdownState = 'none'
          f.standupClip = null
          f.stamina = Math.min(f.maxStamina, f.stamina + 35)
          f.pin.facingYaw = desiredYaw
          f.rig.root.rotation.y = desiredYaw
          f.pin.worldPos.set(f.knockdownAnchorX, FLOOR_SURFACE_Y, f.knockdownAnchorZ)
          assignAction(f, 'idle', this.catalog.idles[0] ?? null, { duration: 0.35, loopClip: true })
        }
      } else {
        const p = Math.min(1, f.knockdownTimer / 1.1)
        applyTechnicalStandUpPose(f.rig, p)
        f.rig.hips.position.x = 0
        f.rig.hips.position.z = 0
        enforceFloorContact(f.rig, FLOOR_SURFACE_Y, true)

        if (p > 0.25) {
          const err = normalizeAngle(desiredYaw - f.pin.facingYaw)
          f.pin.facingYaw = normalizeAngle(f.pin.facingYaw + err * Math.min(1, simDt * 7.5))
          f.rig.root.rotation.y = f.pin.facingYaw
        }

        if (p >= 1) {
          f.knockdownState = 'none'
          f.stamina = Math.min(f.maxStamina, f.stamina + 35)
          f.pin.facingYaw = desiredYaw
          f.rig.root.rotation.y = desiredYaw
          f.pin.worldPos.set(f.knockdownAnchorX, FLOOR_SURFACE_Y, f.knockdownAnchorZ)
          assignAction(f, 'idle', this.catalog.idles[0] ?? null, { duration: 0.35, loopClip: true })
        }
      }
    }

    f.rig.root.position.x = f.knockdownAnchorX
    f.rig.root.position.z = f.knockdownAnchorZ
  }

  private updateFighter(f: FighterAgent, opp: FighterAgent, simDt: number) {
    if (f.knockdownState !== 'none') {
      this.applyFrozenKnockdownPose(f, opp, simDt)
      return
    }

    f.rig.root.updateMatrixWorld(true)
    opp.rig.root.updateMatrixWorld(true)
    const geom = getTrueCombatGeometry(f, opp)
    const oppGeom = getTrueCombatGeometry(opp, f)

    if (f.intent !== 'attack') {
      f.stamina = Math.min(f.maxStamina, f.stamina + COMBAT_TUNING.staminaRegenPerSec * simDt)
    }
    if (f.counterWindowTimer > 0) f.counterWindowTimer = Math.max(0, f.counterWindowTimer - simDt)
    if (f.followUpTimer > 0) f.followUpTimer = Math.max(0, f.followUpTimer - simDt)
    f.actionTime += simDt

    if (f.intent === 'attack') {
      f.noAttackTimer = 0
    } else {
      f.noAttackTimer += simDt
    }

    if (this.boutEndTimer <= 0) {
      const interrupted = tryReactiveInterrupt(
        f,
        opp,
        geom.dist,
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
        decideNextTacticalAction(f, opp, geom.dist, geom.desiredYaw, geom.angleErr, this.catalog)
      }
    } else if (f.intent !== 'idle') {
      assignAction(f, 'idle', this.catalog.idles[0] ?? null, { duration: 1.5, loopClip: true })
    }

    const blendRate =
      f.intent === 'attack' || f.intent === 'block'
        ? 1 - Math.exp(-44 * Math.max(simDt, 0.008))
        : 1 - Math.exp(-30 * Math.max(simDt, 0.008))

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

      const maxHipXZ = f.activeStrikeSpec?.isKick ? 1.25 : 0.88
      const hDist = Math.hypot(f.rig.hips.position.x, f.rig.hips.position.z)
      if (hDist > maxHipXZ) {
        const s = maxHipXZ / hDist
        f.rig.hips.position.x *= s
        f.rig.hips.position.z *= s
      }
    }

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
      if (isFistStrike && geom.dist <= spec.maxRangeM + 0.22) {
        const u = f.actionTime / Math.max(0.05, spec.effectiveDuration)
        const distToPeak = Math.abs(u - f.activeClip.impactU)
        const peakFactor = THREE.MathUtils.clamp(1 - distToPeak / 0.34, 0.25, 1)
        const aimBlend = peakFactor * (spec.isShortArm ? 0.88 : 0.78)
        const extraExtend =
          COMBAT_TUNING.basePunchExtendM + (spec.isShortArm ? COMBAT_TUNING.shortPunchExtraExtendM : 0)

        if (aimBlend > 0.02) {
          f.rig.root.updateMatrixWorld(true)
          const tObj = spec.target === 'body' ? opp.rig.bodyTarget : opp.rig.chinTarget
          tObj.getWorldPosition(_targetPos)
          getWorldHipsXZ(f, _hipsA)
          _dir.set(_targetPos.x - _hipsA.x, 0, _targetPos.z - _hipsA.z)
          if (_dir.lengthSq() > 1e-4) {
            _dir.normalize()
            _targetPos.addScaledVector(_dir, extraExtend * peakFactor)
          }

          const arch = f.rig.archetype
          const m = f.stanceSign === -1
          const useLeft =
            spec.hand === 'both' || (spec.hand === 'left' && !m) || (spec.hand === 'right' && m)
          const useRight =
            spec.hand === 'both' || (spec.hand === 'right' && !m) || (spec.hand === 'left' && m)

          if (useLeft && spec.hand !== 'both') {
            f.rig.leftElbow.getWorldPosition(_polePos)
            solveArmPoleIK(
              f.rig.leftShoulder,
              f.rig.leftElbow,
              _targetPos,
              _polePos,
              arch.upperArmLen,
              arch.forearmLen + 0.12,
              aimBlend
            )
          } else if (useRight && spec.hand !== 'both') {
            f.rig.rightElbow.getWorldPosition(_polePos)
            solveArmPoleIK(
              f.rig.rightShoulder,
              f.rig.rightElbow,
              _targetPos,
              _polePos,
              arch.upperArmLen,
              arch.forearmLen + 0.12,
              aimBlend
            )
          }
        }
      }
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

    if (f.intent === 'attack') {
      const spinny = Boolean(f.activeStrikeSpec?.isSpinny)
      f.rig.chest.rotation.y *= spinny ? 0.45 : 0.85
      f.rig.neck.rotation.y *= spinny ? 0.15 : 0.25
      f.rig.neck.rotation.z *= spinny ? 0.15 : 0.25
    }

    let targetYaw = geom.desiredYaw
    let turnRate = 0.28
    if (f.intent === 'attack' && f.activeClip) {
      const u = f.actionTime / Math.max(0.05, f.actionDuration)
      if (u < f.activeClip.impactU * 0.72) {
        targetYaw = geom.desiredYaw
        turnRate = 0.26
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

  private buildFighterCard(f: FighterAgent, portraitUrl: string): FighterHudCard {
    const modeLabel =
      f.intent === 'walk_in'
        ? 'walk forward'
        : f.intent === 'retreat'
          ? 'step back'
          : f.intent === 'strafe_left'
            ? 'strafe left'
            : f.intent === 'strafe_right'
              ? 'strafe right'
              : f.activeClip
                ? f.activeClip.moveName
                : 'loading'

    return {
      id: f.profile.id,
      name: f.profile.name,
      codeName: f.profile.archetype.name,
      countryCode: f.profile.countryCode,
      countryName: f.profile.countryName,
      flagUrl: f.profile.flagUrl,
      tier: f.profile.tier,
      specialty: f.profile.specialty.replace(/_/g, ' '),
      portraitUrl,
      hp: f.hp,
      maxHp: f.maxHp,
      stamina: f.stamina,
      streak: f.streak,
      mode: modeLabel,
      intent: f.intent,
    }
  }

  private buildHudSnapshot(): HudSnapshot {
    const snap = this.engine.getSnapshot()
    const heroCard = this.buildFighterCard(this.hero, this.heroPortrait)
    const rivalCard = this.buildFighterCard(this.rival, this.rivalPortrait)

    const preFightVisible = this.preFightTimer > 0 && !this.setupOpen
    const preFightProgress = preFightVisible
      ? THREE.MathUtils.clamp(1 - this.preFightTimer / COMBAT_TUNING.preFightSec, 0, 1)
      : 0

    const postCardWindow = COMBAT_TUNING.boutEndTotalSec - COMBAT_TUNING.postFightCardDelaySec
    const postFightVisible =
      Boolean(this.pendingResult) &&
      !this.setupOpen &&
      this.boutEndTimer > 0 &&
      this.boutEndTimer <= postCardWindow

    const postFightProgress = postFightVisible
      ? THREE.MathUtils.clamp(1 - this.boutEndTimer / Math.max(0.1, postCardWindow), 0, 1)
      : 0

    let postFightResult: PostFightResult | null = null
    if (this.pendingResult && postFightVisible) {
      const winnerCard = this.pendingResult.winner.side === 'hero' ? heroCard : rivalCard
      const loserCard = this.pendingResult.loser.side === 'hero' ? heroCard : rivalCard
      postFightResult = {
        winner: winnerCard,
        loser: loserCard,
        finishingMove: this.finishingMoveName,
        boutDurationSec: this.roundTime,
        roundLabel: snap.roundLabel,
        boutNumber: snap.boutNumber,
        tierEvent: snap.lastTierEvent,
      }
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
      lastTierEvent: snap.lastTierEvent,
      preFightVisible,
      preFightProgress,
      postFightVisible,
      postFightProgress,
      postFightResult,
      clipCount: this.catalog.all.length,
      bracketSlots: snap.bracketSlots,
      standings: snap.standings,
      countryStandings: snap.countryStandings,
      history: snap.history,
      hero: heroCard,
      rival: rivalCard,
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
        if (this.boutEndTimer <= 0) this.roundTime += simDt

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
    } else if (this.setupOpen || this.preFightTimer > 0) {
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
    const heroAttacking = this.hero.intent === 'attack' && Boolean(this.hero.activeStrikeSpec)
    const rivalAttacking = this.rival.intent === 'attack' && Boolean(this.rival.activeStrikeSpec)
    const activeAttacker: 'hero' | 'rival' | null = heroAttacking
      ? 'hero'
      : rivalAttacking
        ? 'rival'
        : null
    const isHeavyAttack = Boolean(
      (heroAttacking &&
        (this.hero.activeStrikeSpec?.isKick ||
          this.hero.activeStrikeSpec?.severity === 'crushing')) ||
        (rivalAttacking &&
          (this.rival.activeStrikeSpec?.isKick ||
            this.rival.activeStrikeSpec?.severity === 'crushing'))
    )
    const downSide: 'hero' | 'rival' | null =
      this.hero.knockdownState !== 'none'
        ? 'hero'
        : this.rival.knockdownState !== 'none'
          ? 'rival'
          : null

    this.director.update(rawDt, this.simTime, {
      fighterA: this.hero.rig,
      fighterB: this.rival.rig,
      cameraMode: this.cameraMode,
      isDefenderDown: isAnyDown,
      cutIndex: this.cutIndex,
      isPreFight: this.preFightTimer > 0 && !this.setupOpen,
      isSlowMo: this.slowMoTimer > 0,
      isBoutEnd: this.boutEndTimer > 0,
      attackerSide: activeAttacker,
      isHeavyAttack,
      downSide,
      winnerSide: this.pendingResult ? this.pendingResult.winner.side : null,
    })

    this.renderer.render(this.scene, this.camera)

    const isCardAnimating =
      (this.preFightTimer > 0 && !this.setupOpen) ||
      (this.boutEndTimer > 0 && !this.setupOpen)

    if (this.recorder.isRecording) {
      this.recorder.captureFrame(this.buildHudSnapshot())
    }

    const hudInterval = isCardAnimating ? 16 : 60
    if (now - this.lastHudSync > hudInterval) {
      this.lastHudSync = now
      this.syncHudNow()
    }
  }
}