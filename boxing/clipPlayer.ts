import * as THREE from 'three'
import { BoxerRig } from './types'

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

export type StrikeLimb = 'leftFist' | 'rightFist' | 'leftFoot' | 'rightFoot'

export interface RawClipData {
  moveName: string
  category: string
  tags: string[]
  durationSec: number
  impactU: number
  strikeLimb: StrikeLimb
  targetDistanceM: number
  dummyDown: boolean
  file: string
  keyframes: ClipKeyframe[]
}

/** Loads /animations/manifest.json and all referenced clip keyframe JSONs. */
export async function fetchAllArenaClips(): Promise<RawClipData[]> {
  try {
    const res = await fetch('/animations/manifest.json', { cache: 'no-store' })
    if (!res.ok) return []
    const manifest = await res.json()
    if (!Array.isArray(manifest)) return []

    const loaded = await Promise.all(
      manifest.map(async (entry): Promise<RawClipData | null> => {
        try {
          const clipRes = await fetch(entry.file, { cache: 'no-store' })
          if (!clipRes.ok) return null
          const json = await clipRes.json()
          if (!Array.isArray(json?.keyframes) || json.keyframes.length === 0) return null
          return {
            moveName: entry.moveName,
            category: entry.category,
            tags: Array.isArray(entry.tags) ? entry.tags : [],
            durationSec: Number(entry.durationSec) || 0.75,
            impactU: Number(entry.impactU) ?? 0.5,
            strikeLimb: entry.strikeLimb || 'leftFist',
            targetDistanceM: Number(entry.targetDistanceM) || 1.2,
            dummyDown: Boolean(entry.dummyDown),
            file: entry.file,
            keyframes: json.keyframes,
          }
        } catch {
          return null
        }
      })
    )

    return loaded.filter((c): c is RawClipData => c !== null)
  } catch {
    return []
  }
}

// Zero-allocation scratch objects for Quaternion SLERP
const _eA = new THREE.Euler()
const _eB = new THREE.Euler()
const _qA = new THREE.Quaternion()
const _qB = new THREE.Quaternion()

function slerpBoneEuler(
  bone: THREE.Object3D,
  va: ClipVec3,
  vb: ClipVec3,
  t: number,
  blendRate: number,
  stanceSign: 1 | -1
) {
  _eA.set(va.x, va.y * stanceSign, va.z * stanceSign, 'XYZ')
  _eB.set(vb.x, vb.y * stanceSign, vb.z * stanceSign, 'XYZ')
  _qA.setFromEuler(_eA)
  _qB.setFromEuler(_eB)
  _qA.slerp(_qB, t)
  bone.quaternion.slerp(_qA, blendRate)
}

/**
 * Applies a saved Mixamo clip onto a BoxerRig using Quaternion SLERP.
 * Pass `stanceSign = -1` to mirror left/right limbs and twists in real time.
 */
export function applyClipPose(
  rig: BoxerRig,
  u: number,
  clip: { keyframes: ClipKeyframe[] },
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
    THREE.MathUtils.lerp(rig.hips.position.x, tx, blendRate),
    THREE.MathUtils.lerp(rig.hips.position.y, ty, blendRate),
    THREE.MathUtils.lerp(rig.hips.position.z, tz, blendRate)
  )

  slerpBoneEuler(rig.hips, pa.hips, pb.hips, t, blendRate, stanceSign)
  slerpBoneEuler(rig.lowerSpine, pa.lowerSpine, pb.lowerSpine, t, blendRate, stanceSign)
  slerpBoneEuler(rig.chest, pa.chest, pb.chest, t, blendRate, stanceSign)
  slerpBoneEuler(rig.neck, pa.neck, pb.neck, t, blendRate, stanceSign)

  rig.leftClavicle.rotation.set(0, 0, 0)
  rig.rightClavicle.rotation.set(0, 0, 0)
  rig.leftWrist.rotation.set(0, 0, 0)
  rig.rightWrist.rotation.set(0, 0, 0)

  const lShA = mirror ? pa.rightShoulder : pa.leftShoulder
  const lShB = mirror ? pb.rightShoulder : pb.leftShoulder
  const rShA = mirror ? pa.leftShoulder : pa.rightShoulder
  const rShB = mirror ? pb.leftShoulder : pb.rightShoulder

  slerpBoneEuler(rig.leftShoulder, lShA, lShB, t, blendRate, stanceSign)
  rig.leftElbow.rotation.set(
    THREE.MathUtils.lerp(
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

  slerpBoneEuler(rig.rightShoulder, rShA, rShB, t, blendRate, stanceSign)
  rig.rightElbow.rotation.set(
    THREE.MathUtils.lerp(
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

  slerpBoneEuler(rig.leftHip, lHpA, lHpB, t, blendRate, stanceSign)
  rig.leftKnee.rotation.set(
    THREE.MathUtils.lerp(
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
    THREE.MathUtils.lerp(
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

  slerpBoneEuler(rig.rightHip, rHpA, rHpB, t, blendRate, stanceSign)
  rig.rightKnee.rotation.set(
    THREE.MathUtils.lerp(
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
    THREE.MathUtils.lerp(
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