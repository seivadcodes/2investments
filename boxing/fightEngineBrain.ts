import * as THREE from 'three'
import { AnimState, BoxerRig } from './types'
import { LeagueTier, Participant } from './characters'
import { FootPinState } from './ik'
import { RawClipData } from './clipPlayer'
import { CameraMode } from './directorBot'
import {
  BracketSlot,
  CountryStanding,
  FighterRecord,
  TournamentFormat,
} from './tournamentEngine'

// ============================================================================
// 1. LIVE COMBAT TUNING KNOBS
// ============================================================================
export const COMBAT_TUNING = {
  canvasY: 0.25,
  arenaRadius: 4.5,
  ringWalkLimit: 3.25,
  preFightSec: 2.6,
  boutEndTotalSec: 4.3,
  postFightCardDelaySec: 1.35,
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

export const FLOOR_SURFACE_Y = COMBAT_TUNING.canvasY + 0.02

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
// 2. SHARED TYPES & INTERFACES
// ============================================================================
export type ClipRole = 'idle' | 'walk' | 'block' | 'dodge' | 'knockdown' | 'standup' | 'attack'
export type TacticalIntent =
  | 'idle'
  | 'walk_in'
  | 'strafe_left'
  | 'strafe_right'
  | 'retreat'
  | 'attack'
  | 'block'
  | 'dodge'

export type RangeBand = 'clinch' | 'pocket' | 'kick'

export interface StrikeSpec {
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

export interface ArenaClip extends RawClipData {
  role: ClipRole
  strikeSpec?: StrikeSpec
}

export interface ClipCatalog {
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

export interface FighterAgent {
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
  whooshWindowsUsed: Set<number>
  limbTrackers: {
    prevRelPos: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]
    armed: [boolean, boolean, boolean, boolean]
    cooldown: [number, number, number, number]
    initialized: boolean
  }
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

// ============================================================================
// 3. CLIP CLASSIFICATION & FIGHTER MOVE SCORING
// ============================================================================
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

export function buildCatalog(rawClips: RawClipData[]): ClipCatalog {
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

export function scoreClipForFighter(clip: ArenaClip, profile: Participant): number {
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
// 4. SPATIAL & ROOT HELPERS
// ============================================================================
const _hipsA = new THREE.Vector3()
const _hipsB = new THREE.Vector3()

export function getWorldHipsXZ(f: FighterAgent, out: THREE.Vector3): THREE.Vector3 {
  f.rig.hips.getWorldPosition(out)
  out.y = FLOOR_SURFACE_Y
  return out
}

export function normalizeAngle(rad: number): number {
  let a = rad
  while (a > Math.PI) a -= Math.PI * 2
  while (a < -Math.PI) a += Math.PI * 2
  return a
}

export function getTrueCombatGeometry(self: FighterAgent, opp: FighterAgent) {
  getWorldHipsXZ(self, _hipsA)
  getWorldHipsXZ(opp, _hipsB)
  const dx = _hipsB.x - _hipsA.x
  const dz = _hipsB.z - _hipsA.z
  const dist = Math.hypot(dx, dz)
  const desiredYaw = Math.atan2(dx, dz)
  const angleErr = normalizeAngle(desiredYaw - self.pin.facingYaw)
  return { dist, desiredYaw, angleErr }
}

export function recenterRootUnderHips(f: FighterAgent) {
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

export function chooseSmartStrafe(self: FighterAgent): 'strafe_left' | 'strafe_right' {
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
// 5. FIGHT BRAIN (Tactical AI, Counters, Defense & Ringcraft)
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

export function assignAction(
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
  f.whooshWindowsUsed.clear()
  f.limbTrackers.armed = [true, true, true, true]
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

export function pickAttackForRange(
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

export function fireCounterAttack(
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

export function triggerMatchedDefense(
  self: FighterAgent,
  opp: FighterAgent,
  catalog: ClipCatalog
): boolean {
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

export function tryReactiveInterrupt(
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

export function decideNextTacticalAction(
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