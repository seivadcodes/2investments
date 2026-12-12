import * as THREE from 'three'
import { AnimState, BoxerRig } from './types'
import { Participant } from './characters'

export interface ClipVec3 {
  x: number
  y: number
  z: number
}

export interface ClipPoseData {
  hipPos: ClipVec3
  hips: ClipVec3
  lowerSpine: ClipVec3
  chest: ClipVec3
  neck: ClipVec3
  leftShoulder: ClipVec3
  leftElbowX: number
  rightShoulder: ClipVec3
  rightElbowX: number
  leftHip: ClipVec3
  leftKneeX: number
  leftAnkleX: number
  rightHip: ClipVec3
  rightKneeX: number
  rightAnkleX: number
}

export interface ClipKeyframe {
  u: number
  stanceFoot: 'left' | 'right' | 'none'
  pose: ClipPoseData
}

export interface CustomManifestEntry {
  moveName: string
  category: string
  tags: string[]
  durationSec: number
  impactU: number
  strikeLimb: 'leftFist' | 'rightFist' | 'leftFoot' | 'rightFoot'
  targetDistanceM: number
  dummyDown: boolean
  file: string
}

export interface LoadedCustomClip extends CustomManifestEntry {
  keyframes: ClipKeyframe[]
}

export interface FighterIdentityOverrides {
  styleWeights?: Record<string, number>
  favoriteMoves?: string[]
  bannedMoves?: string[]
}

const CATEGORY_TO_ANIM_STATE: Record<string, AnimState> = {
  jab: 'power_jab',
  cross: 'jab_cross',
  hook: 'slip_hook',
  uppercut: 'uppercut',
  combo: 'combo_123',
  kick: 'roundhouse_kick',
  knee: 'front_kick',
  elbow: 'check_hook',
  dodge: 'roll_under',
  block: 'high_guard_block',
  strike: 'overhand_right',
}

let manifestCache: CustomManifestEntry[] = []
let manifestLoaded = false
let manifestPromise: Promise<CustomManifestEntry[]> | null = null
const clipDataCache = new Map<string, LoadedCustomClip>()
const inFlightFetches = new Map<string, Promise<LoadedCustomClip | null>>()

/** Loads /animations/manifest.json once (safe if no clips have been saved yet). */
export async function initCustomAnimationLibrary(): Promise<CustomManifestEntry[]> {
  if (manifestLoaded) return manifestCache
  if (manifestPromise) return manifestPromise

  manifestPromise = (async () => {
    try {
      const res = await fetch('/animations/manifest.json', { cache: 'no-store' })
      if (!res.ok) {
        manifestLoaded = true
        return []
      }
      const data = await res.json()
      manifestCache = Array.isArray(data) ? data : []
      manifestLoaded = true
      return manifestCache
    } catch {
      manifestLoaded = true
      return []
    } finally {
      manifestPromise = null
    }
  })()

  return manifestPromise
}

export function getCustomManifest(): CustomManifestEntry[] {
  return manifestCache
}

export function getCachedCustomClip(moveName: string): LoadedCustomClip | undefined {
  return clipDataCache.get(moveName)
}

export async function fetchCustomClip(
  entry: CustomManifestEntry
): Promise<LoadedCustomClip | null> {
  const cached = clipDataCache.get(entry.moveName)
  if (cached) return cached

  const existing = inFlightFetches.get(entry.moveName)
  if (existing) return existing

  const promise = (async () => {
    try {
      const res = await fetch(entry.file, { cache: 'no-store' })
      if (!res.ok) return null
      const json = await res.json()
      if (!Array.isArray(json?.keyframes) || json.keyframes.length === 0) return null
      const loaded: LoadedCustomClip = {
        ...entry,
        keyframes: json.keyframes,
      }
      clipDataCache.set(entry.moveName, loaded)
      return loaded
    } catch {
      return null
    } finally {
      inFlightFetches.delete(entry.moveName)
    }
  })()

  inFlightFetches.set(entry.moveName, promise)
  return promise
}

/** Computes how strongly a fighter's identity favors a given clip. */
export function scoreClipForFighter(
  entry: CustomManifestEntry,
  profile: Participant
): number {
  const ext = profile as Participant & FighterIdentityOverrides

  if (ext.bannedMoves?.includes(entry.moveName)) return 0

  let score = 1.0

  // 1. Explicit signature moves get a strong priority boost
  if (ext.favoriteMoves?.includes(entry.moveName)) {
    score *= 6.0
  }

  // 2. Explicit tag multipliers if defined on the fighter
  if (ext.styleWeights) {
    for (const tag of entry.tags) {
      const mult = ext.styleWeights[tag]
      if (typeof mult === 'number') {
        score *= Math.max(0, mult)
      }
    }
  }

  // 3. Automatic affinity inferred from existing specialty & moveWeights
  const spec = profile.specialty.toLowerCase()
  const mw = profile.moveWeights

  if (entry.tags.includes('heavy') || entry.tags.includes('power') || entry.tags.includes('brawler')) {
    if (/slugger|brawler|heavy|power|destroyer/.test(spec)) score *= 2.2
    if ((mw.overhand_right ?? 0) >= 2 || (mw.gut_punch ?? 0) >= 2) score *= 1.5
  }

  if (entry.tags.includes('snappy') || entry.tags.includes('technical')) {
    if (/boxer|technical|counter|speed|sniper/.test(spec)) score *= 2.2
    if ((mw.power_jab ?? 0) >= 2 || (mw.check_hook ?? 0) >= 2) score *= 1.5
  }

  if (entry.category === 'kick' || entry.tags.includes('flashy')) {
    if (/kick|taekwondo|muay|acrobat|ninja/.test(spec)) score *= 2.5
    if ((mw.roundhouse_kick ?? 0) >= 2 || (mw.front_kick ?? 0) >= 2) score *= 1.6
  }

  if (entry.category === 'combo' || entry.tags.includes('combo')) {
    if ((mw.combo_123 ?? 0) >= 1.5 || (mw.combo_body_head ?? 0) >= 1.5) score *= 1.8
  }

  return score
}

/** Preloads top affinity-matched clips for the two fighters entering the cage. */
export async function preloadClipsForFighters(
  fighters: Participant[],
  maxPerFighter = 24
): Promise<void> {
  const manifest = await initCustomAnimationLibrary()
  if (manifest.length === 0) return

  const toFetch = new Map<string, CustomManifestEntry>()
  for (const fighter of fighters) {
    const ranked = manifest
      .map((entry) => ({ entry, weight: scoreClipForFighter(entry, fighter) }))
      .filter((x) => x.weight > 0)
      .sort((a, b) => b.weight - a.weight)
      .slice(0, maxPerFighter)

    for (const { entry } of ranked) {
      toFetch.set(entry.moveName, entry)
    }
  }

  await Promise.all(Array.from(toFetch.values()).map((entry) => fetchCustomClip(entry)))
}

/**
 * Picks a custom clip matching the AI's chosen AnimState (or a fighter's favorite move).
 * Returns a cached LoadedCustomClip if ready, or triggers background fetch and returns null
 * so the fighter seamlessly falls back to procedural animation on that turn.
 */
export function pickCustomClipForAction(
  desiredMode: AnimState,
  profile: Participant,
  dist: number
): LoadedCustomClip | null {
  if (manifestCache.length === 0) return null

  const ext = profile as Participant & FighterIdentityOverrides

  // Filter clips whose mapped AnimState matches desiredMode (or is in fighter's favoriteMoves at valid range)
  const candidates = manifestCache.filter((entry) => {
    if (ext.bannedMoves?.includes(entry.moveName)) return false
    const mappedState = CATEGORY_TO_ANIM_STATE[entry.category] ?? 'overhand_right'
    const isSameCategory = mappedState === desiredMode
    const isFavInRange =
      Boolean(ext.favoriteMoves?.includes(entry.moveName)) &&
      Math.abs(dist - entry.targetDistanceM) < 0.65 &&
      desiredMode !== 'idle_guard' &&
      desiredMode !== 'walk_natural'
    return isSameCategory || isFavInRange
  })

  if (candidates.length === 0) return null

  const weighted = candidates
    .map((entry) => ({ entry, w: scoreClipForFighter(entry, profile) }))
    .filter((x) => x.w > 0)

  if (weighted.length === 0) return null

  const total = weighted.reduce((sum, x) => sum + x.w, 0)
  let r = Math.random() * total
  let chosen = weighted[0].entry
  for (const item of weighted) {
    r -= item.w
    if (r <= 0) {
      chosen = item.entry
      break
    }
  }

  const cached = clipDataCache.get(chosen.moveName)
  if (cached) return cached

  // Kick off background fetch for next time and fall back to procedural this time
  void fetchCustomClip(chosen)
  return null
}

function lerpAngle(current: number, target: number, alpha: number): number {
  return THREE.MathUtils.lerp(current, target, alpha)
}

/**
 * Smoothly blends a saved Mixamo/Keyframe clip onto a BoxerRig at normalized progress u in [0, 1].
 * Returns the active stanceFoot for pinStanceFootAndGround().
 */
export function applyKeyframedMove(
  rig: BoxerRig,
  u: number,
  clip: LoadedCustomClip,
  blendRate = 1,
  stanceSign: 1 | -1 = 1
): 'left' | 'right' | 'none' {
  const kfs = clip.keyframes
  if (kfs.length === 0) return 'left'

  const clampedU = THREE.MathUtils.clamp(u, 0, 1)
  let a = kfs[0]
  let b = kfs[kfs.length - 1]
  let t = 0
  let rawT = 0

  if (clampedU <= a.u) {
    b = a
  } else if (clampedU >= b.u) {
    a = b
  } else {
    for (let i = 0; i < kfs.length - 1; i++) {
      if (clampedU >= kfs[i].u && clampedU <= kfs[i + 1].u) {
        a = kfs[i]
        b = kfs[i + 1]
        rawT = (clampedU - a.u) / Math.max(0.0001, b.u - a.u)
        t = rawT * rawT * (3 - 2 * rawT)
        break
      }
    }
  }

  const mirror = stanceSign === -1
  const pa = a.pose
  const pb = b.pose

  const tx = THREE.MathUtils.lerp(pa.hipPos.x, pb.hipPos.x, t) * stanceSign
  const ty = THREE.MathUtils.lerp(pa.hipPos.y, pb.hipPos.y, t)
  const tz = THREE.MathUtils.lerp(pa.hipPos.z, pb.hipPos.z, t)
  rig.hips.position.set(
    lerpAngle(rig.hips.position.x, tx, blendRate),
    lerpAngle(rig.hips.position.y, ty, blendRate),
    lerpAngle(rig.hips.position.z, tz, blendRate)
  )

  const blendEuler = (
    euler: THREE.Euler,
    va: ClipVec3,
    vb: ClipVec3,
    signY = stanceSign,
    signZ = stanceSign
  ) => {
    euler.set(
      lerpAngle(euler.x, THREE.MathUtils.lerp(va.x, vb.x, t), blendRate),
      lerpAngle(euler.y, THREE.MathUtils.lerp(va.y, vb.y, t) * signY, blendRate),
      lerpAngle(euler.z, THREE.MathUtils.lerp(va.z, vb.z, t) * signZ, blendRate)
    )
  }

  blendEuler(rig.hips.rotation, pa.hips, pb.hips)
  blendEuler(rig.lowerSpine.rotation, pa.lowerSpine, pb.lowerSpine)
  blendEuler(rig.chest.rotation, pa.chest, pb.chest)
  blendEuler(rig.neck.rotation, pa.neck, pb.neck)

  rig.leftClavicle.rotation.set(0, 0, 0)
  rig.rightClavicle.rotation.set(0, 0, 0)
  rig.leftWrist.rotation.set(0, 0, 0)
  rig.rightWrist.rotation.set(0, 0, 0)

  const lShA = mirror ? pa.rightShoulder : pa.leftShoulder
  const lShB = mirror ? pb.rightShoulder : pb.leftShoulder
  const rShA = mirror ? pa.leftShoulder : pa.rightShoulder
  const rShB = mirror ? pb.leftShoulder : pb.rightShoulder

  blendEuler(rig.leftShoulder.rotation, lShA, lShB)
  rig.leftElbow.rotation.set(
    lerpAngle(
      rig.leftElbow.rotation.x,
      THREE.MathUtils.lerp(
        mirror ? pa.rightElbowX : pa.leftElbowX,
        mirror ? pb.rightElbowX : pb.leftElbowX,
        t
      ),
      blendRate
    ),
    0,
    0
  )

  blendEuler(rig.rightShoulder.rotation, rShA, rShB)
  rig.rightElbow.rotation.set(
    lerpAngle(
      rig.rightElbow.rotation.x,
      THREE.MathUtils.lerp(
        mirror ? pa.leftElbowX : pa.rightElbowX,
        mirror ? pb.leftElbowX : pb.rightElbowX,
        t
      ),
      blendRate
    ),
    0,
    0
  )

  const lHpA = mirror ? pa.rightHip : pa.leftHip
  const lHpB = mirror ? pb.rightHip : pb.leftHip
  const rHpA = mirror ? pa.leftHip : pa.rightHip
  const rHpB = mirror ? pb.leftHip : pb.rightHip

  blendEuler(rig.leftHip.rotation, lHpA, lHpB)
  rig.leftKnee.rotation.set(
    lerpAngle(
      rig.leftKnee.rotation.x,
      THREE.MathUtils.lerp(
        mirror ? pa.rightKneeX : pa.leftKneeX,
        mirror ? pb.rightKneeX : pb.leftKneeX,
        t
      ),
      blendRate
    ),
    0,
    0
  )
  rig.leftAnkle.rotation.set(
    lerpAngle(
      rig.leftAnkle.rotation.x,
      THREE.MathUtils.lerp(
        mirror ? pa.rightAnkleX : pa.leftAnkleX,
        mirror ? pb.rightAnkleX : pb.leftAnkleX,
        t
      ),
      blendRate
    ),
    0,
    0
  )

  blendEuler(rig.rightHip.rotation, rHpA, rHpB)
  rig.rightKnee.rotation.set(
    lerpAngle(
      rig.rightKnee.rotation.x,
      THREE.MathUtils.lerp(
        mirror ? pa.leftKneeX : pa.rightKneeX,
        mirror ? pb.leftKneeX : pb.rightKneeX,
        t
      ),
      blendRate
    ),
    0,
    0
  )
  rig.rightAnkle.rotation.set(
    lerpAngle(
      rig.rightAnkle.rotation.x,
      THREE.MathUtils.lerp(
        mirror ? pa.leftAnkleX : pa.rightAnkleX,
        mirror ? pb.leftAnkleX : pb.rightAnkleX,
        t
      ),
      blendRate
    ),
    0,
    0
  )

  const foot = rawT < 0.5 ? a.stanceFoot : b.stanceFoot
  if (mirror && foot === 'left') return 'right'
  if (mirror && foot === 'right') return 'left'
  return foot
}