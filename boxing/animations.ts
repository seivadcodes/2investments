import * as THREE from 'three'
import { AnimState, BoxerRig } from './types'
import { solveArmPoleIK } from './ik'

export interface ManualJointParams {
  hipYaw: number
  spineTwist: number
  lateralBend: number
  guardHeight: number
  squatDepth: number
}

export interface BoxerPoseDynamics {
  /** 0..1 where 1 = just rocked, 0 = recovered */
  staggerProgress?: number
  /** Direction of stagger wobble */
  staggerSide?: 1 | -1
  /** 0..1 cumulative fatigue lowering guard and adding slight heavy breathing */
  fatigue?: number
  /** 1 = orthodox (left lead), -1 = southpaw (right lead) */
  stanceSign?: 1 | -1
  /** Duration of the active strike/defense animation */
  animDuration?: number
  /** Extra meters to drive the ghost IK target past the impact point for Rapier motor force */
  followThrough?: number
}

// Reusable scratch vectors to avoid per-frame GC allocations
const _leftTargetLocal = new THREE.Vector3()
const _leftPoleLocal = new THREE.Vector3()
const _rightTargetLocal = new THREE.Vector3()
const _rightPoleLocal = new THREE.Vector3()
const _defaultWorld = new THREE.Vector3()
const _finalTarget = new THREE.Vector3()
const _poleWorld = new THREE.Vector3()
const _standHandWorld = new THREE.Vector3()
const _standPoleWorld = new THREE.Vector3()
const _driveDir = new THREE.Vector3()
const _rootPos = new THREE.Vector3()

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/**
 * High-snap ballistic punch curve tuned for Active Ragdoll angular velocity.
 */
export function ballisticPunchCurve(u: number): number {
  if (u <= 0 || u >= 0.94) return 0
  if (u < 0.18) {
    const p = u / 0.18
    return 1 - Math.pow(1 - p, 3.2)
  }
  if (u < 0.34) {
    return 1.0
  }
  const r = (u - 0.34) / 0.6
  return Math.max(0, 1 - Math.pow(r, 1.45))
}

export function coilCurve(u: number, start: number, duration: number): number {
  if (u < start || u > start + duration) return 0
  const p = (u - start) / duration
  return Math.sin(p * Math.PI)
}

export function kineticPhase(u: number, delay: number, scale = 1): number {
  return ballisticPunchCurve(Math.max(0, (u - delay) * scale))
}

export function whiplashCurve(u: number, triggerPoint = 0.22): number {
  if (u < triggerPoint) return 0
  const p = (u - triggerPoint) / Math.max(0.001, 1 - triggerPoint)
  return Math.sin(Math.min(1, p * 2.5) * Math.PI) * Math.exp(-p * 1.4)
}

const smoothLerp = (cur: number, target: number, alpha: number) =>
  THREE.MathUtils.lerp(cur, target, alpha)

const getStandHipY = (b: BoxerRig) =>
  b.archetype.thighLen + b.archetype.shinLen + 0.03

/**
 * Proportion-Aware Combat, Defense & Locomotion Controller (Ghost Target for Rapier3D).
 */
export function applyBoxerPose(
  b: BoxerRig,
  t: number,
  mode: AnimState,
  blendRate: number,
  manual?: { enabled: boolean; joints: ManualJointParams },
  worldStrikeTarget?: THREE.Vector3,
  dynamics?: BoxerPoseDynamics
): 'left' | 'right' | 'none' {
  const arch = b.archetype
  const standHipY = getStandHipY(b)
  const armReach = arch.upperArmLen + arch.forearmLen
  const reachScale = armReach / 0.53
  const shoulderHeight = standHipY + 0.56

  const s = dynamics?.stanceSign ?? 1
  const isOrtho = s === 1
  const fatigue = Math.max(0, Math.min(1, dynamics?.fatigue ?? 0))
  const staggerP = Math.max(0, Math.min(1, dynamics?.staggerProgress ?? 0))
  const staggerDir = dynamics?.staggerSide ?? 1
  const dur = dynamics?.animDuration
  const followThrough = dynamics?.followThrough ?? 0.1

  const breathRate = 4.2 + fatigue * 2.4
  const breathAmp = 0.006 + fatigue * 0.009
  const breath = Math.sin(t * breathRate) * breathAmp
  const pendulum = Math.sin(t * (9.0 - fatigue * 1.6))

  // Helper: normalized one-shot progress (never wraps if animDuration is supplied)
  const normU = (fallbackDur: number) => {
    const d = dur ?? fallbackDur
    return dur ? Math.min(0.999, Math.max(0, t / d)) : Math.min(0.999, (t % d) / d)
  }

  // 1. BASE BOXING STANCE
  let hipX = 0
  let hipY = standHipY + Math.abs(pendulum) * (0.011 * (1 - fatigue * 0.4))
  let hipZ = 0
  let hipRotX = 0.04 + fatigue * 0.04
  let hipRotY = -0.36 * s
  let hipRotZ = 0

  let lSpineRotX = 0.04 + breath + fatigue * 0.04
  let lSpineRotY = 0.05 * s
  let lSpineRotZ = 0

  let chestRotX = 0.06 + breath + fatigue * 0.05
  let chestRotY = 0.09 * s
  let chestRotZ = 0

  let neckRotX = -0.14
  let neckRotY = 0.22 * s
  let neckRotZ = 0

  let lClavY = -0.04 * s
  let lClavZ = -0.02
  let lShX = (isOrtho ? -0.92 : -0.76) + pendulum * 0.03 + fatigue * 0.12
  let lShY = isOrtho ? 0.14 : 0.06
  let lShZ = 0.11
  let lElbX = (isOrtho ? -1.52 : -2.16) + fatigue * 0.12
  let lWriX = 0.08
  let lWriY = -0.18
  let lWriZ = 0

  let rClavY = 0.04 * s
  let rClavZ = 0.02
  let rShX = (isOrtho ? -0.76 : -0.92) - pendulum * 0.025 + fatigue * 0.14
  let rShY = isOrtho ? -0.06 : -0.14
  let rShZ = -0.11
  let rElbX = (isOrtho ? -2.16 : -1.52) + fatigue * 0.12
  let rWriX = 0.08
  let rWriY = 0.18
  let rWriZ = 0

  // 2. BASE STANCE LEGS
  let lHipX = isOrtho ? -0.32 : 0.28
  let lHipY = -0.1 * s
  let lHipZ = -0.09
  let lKneeX = (isOrtho ? 0.36 : 0.44) + fatigue * 0.08
  let lHeelLift = isOrtho ? 0.0 : 0.1
  let lAnkY = 0.0
  let lAnkZ = 0.03

  let rHipX = isOrtho ? 0.28 : -0.32
  let rHipY = 0.22 * s
  let rHipZ = 0.09
  let rKneeX = (isOrtho ? 0.44 : 0.36) + fatigue * 0.08
  let rHeelLift = isOrtho ? 0.1 : 0.0
  let rAnkY = 0.0
  let rAnkZ = -0.04

  let activeStanceFoot: 'left' | 'right' | 'none' = isOrtho ? 'left' : 'right'

  let leftIkBlend = 0
  let hasLeftIk = false
  let leftIkUseWorldTarget = false
  let leftIkForearmExtra = 0.08

  let rightIkBlend = 0
  let hasRightIk = false
  let rightIkUseWorldTarget = false
  let rightIkForearmExtra = 0.08

  if (manual?.enabled) {
    const j = manual.joints
    hipY = standHipY - j.squatDepth
    hipRotY = j.hipYaw
    chestRotY = j.spineTwist
    lSpineRotZ = j.lateralBend * 0.5
    chestRotZ = j.lateralBend * 0.5
    neckRotZ = -j.lateralBend * 0.9
    lShX = -0.92 - j.guardHeight
    rShX = -0.76 - j.guardHeight
    lKneeX = 0.38 + j.squatDepth * 2.4
    rKneeX = 0.42 + j.squatDepth * 2.4
    activeStanceFoot = 'left'
  } else if (mode === 'idle_guard') {
    const shift = Math.sin(t * 5.6)
    hipX = shift * 0.025
    hipZ = Math.cos(t * 5.6) * 0.014
    hipY = standHipY - 0.008 - Math.abs(shift) * 0.014
    lSpineRotZ = shift * 0.04
    chestRotZ = shift * 0.05
    chestRotY = 0.09 * s + Math.cos(t * 5.6) * 0.065
    neckRotZ = -shift * 0.08
    lKneeX += Math.max(0, -shift) * 0.12
    rKneeX += Math.max(0, shift) * 0.12
    rHeelLift += Math.max(0, -shift) * 0.08
  } else if (mode === 'walk_natural') {
    hipRotY = -0.14 * s
    lSpineRotY = 0.0
    chestRotY = 0.0
    neckRotX = -0.08
    neckRotY = 0.0
    lHipY = 0.0
    rHipY = 0.0
    lHipZ = -0.08
    rHipZ = 0.08

    const cycle = (t * 8.6) % (Math.PI * 2)
    const lSin = Math.sin(cycle)
    const rSin = Math.sin(cycle + Math.PI)
    const lCos = Math.cos(cycle)
    const rCos = Math.cos(cycle + Math.PI)
    const lLift = Math.max(0, lSin)
    const rLift = Math.max(0, rSin)

    activeStanceFoot = lLift > 0.05 ? 'right' : 'left'

    hipY = standHipY + 0.006 + Math.abs(Math.sin(cycle)) * 0.022
    hipRotY = -lCos * 0.1
    chestRotY = lCos * 0.12

    lShX = (isOrtho ? -0.88 : -0.74) + rCos * 0.12
    lShY = isOrtho ? 0.12 : 0.06
    lShZ = 0.12
    lElbX = (isOrtho ? -1.48 : -2.08) - Math.max(0, rCos) * 0.14

    rShX = (isOrtho ? -0.74 : -0.88) + lCos * 0.12
    rShY = isOrtho ? -0.06 : -0.12
    rShZ = -0.12
    rElbX = (isOrtho ? -2.08 : -1.48) - Math.max(0, lCos) * 0.14

    lHipX = -0.04 + lCos * 0.4
    lKneeX = 0.16 + lLift * 0.72 + Math.max(0, -lCos) * 0.1
    lHeelLift = lLift > 0.05 ? -0.1 : Math.max(0, lCos) * 0.28

    rHipX = -0.04 + rCos * 0.4
    rKneeX = 0.16 + rLift * 0.72 + Math.max(0, -rCos) * 0.1
    rHeelLift = rLift > 0.05 ? -0.1 : Math.max(0, rCos) * 0.28
  } else if (mode === 'power_jab') {
    activeStanceFoot = 'left'
    const u = normU(0.32)
    const preCoil = coilCurve(u, 0.0, 0.09)
    const drive = kineticPhase(u, 0.03, 1.15)
    const torsoSnap = kineticPhase(u, 0.05, 1.18)
    const fistSnap = kineticPhase(u, 0.07, 1.22)

    hipZ = -preCoil * 0.025 + drive * 0.24
    hipY = standHipY - preCoil * 0.03 - drive * 0.07
    hipRotX = 0.04 + drive * 0.06
    hipRotY = -0.36 * s - preCoil * 0.06 - drive * 0.16
    lSpineRotY = 0.05 * s - torsoSnap * 0.1
    chestRotY = 0.09 * s - torsoSnap * 0.18
    chestRotX = 0.06 + torsoSnap * 0.08
    neckRotY = -(hipRotY + lSpineRotY + chestRotY)
    neckRotX = -0.14 - torsoSnap * 0.08

    lHipX = -0.32 - drive * 0.28
    lKneeX = 0.36 + preCoil * 0.12 + drive * 0.3
    lHeelLift = 0.0

    rHipX = 0.28 + drive * 0.24
    rKneeX = 0.44 + preCoil * 0.12 - drive * 0.12
    rHeelLift = 0.1 + drive * 0.44

    lClavY = -0.04 - fistSnap * 0.18
    lClavZ = -0.02 - fistSnap * 0.1
    lWriY = -0.18 - fistSnap * 1.4

    rShX = -0.82
    rShY = -0.08
    rShZ = -0.12
    rElbX = -2.18

    leftIkBlend = fistSnap
    hasLeftIk = true
    leftIkUseWorldTarget = true
    _leftTargetLocal.set(-0.06, shoulderHeight - 0.01, 0.82 * reachScale + drive * 0.22)
    _leftPoleLocal.set(-0.22, standHipY - 0.08, 0.24 + drive * 0.16)
  } else if (mode === 'jab_cross') {
    activeStanceFoot = 'left'
    const u = normU(0.46)
    const jab = kineticPhase(u, 0.0, 1.32)
    const crossHip = kineticPhase(u, 0.25, 1.35)
    const crossChest = kineticPhase(u, 0.28, 1.38)
    const crossFist = kineticPhase(u, 0.31, 1.4)

    hipZ = jab * 0.14 + crossHip * 0.2
    hipX = -crossHip * 0.045
    hipY = standHipY - jab * 0.035 - crossHip * 0.08
    hipRotX = 0.04 + crossHip * 0.08

    hipRotY = -0.36 * s - jab * 0.1 + crossHip * 0.72
    lSpineRotY = 0.05 * s - jab * 0.08 + crossChest * 0.2
    chestRotY = 0.09 * s - jab * 0.14 + crossChest * 0.32
    chestRotX = 0.06 + jab * 0.04 + crossChest * 0.1
    chestRotZ = -crossChest * 0.12
    neckRotY = -(hipRotY + lSpineRotY + chestRotY)
    neckRotX = -0.14 - crossChest * 0.08

    lHipX = -0.32 - Math.max(jab, crossHip) * 0.14
    lKneeX = 0.36 + Math.max(jab, crossHip) * 0.24
    lHeelLift = 0.0

    rHipX = 0.28 + crossHip * 0.18
    rHipY = 0.22 - crossHip * 0.42
    rKneeX = 0.44 + crossHip * 0.16
    rHeelLift = 0.1 + crossHip * 0.48
    rAnkY = crossHip * 0.4

    lClavY = -0.04 - jab * 0.18 + crossChest * 0.08
    lClavZ = -0.02 - jab * 0.1
    lWriY = -0.18 - jab * 1.4

    rClavY = 0.04 + crossFist * 0.2
    rClavZ = 0.02 + crossFist * 0.1
    rWriY = 0.18 + crossFist * 1.44

    lShX = -0.82
    lShY = 0.08
    lShZ = 0.12
    lElbX = -2.14

    const targetZ = 0.82 * reachScale + hipZ
    leftIkBlend = jab
    hasLeftIk = true
    leftIkUseWorldTarget = true
    _leftTargetLocal.set(-0.06, shoulderHeight - 0.03, targetZ)
    _leftPoleLocal.set(-0.22, standHipY - 0.08, 0.24)

    rightIkBlend = crossFist
    hasRightIk = true
    rightIkUseWorldTarget = true
    _rightTargetLocal.set(0.06, shoulderHeight - 0.03, targetZ)
    _rightPoleLocal.set(0.22, standHipY - 0.08, 0.28)
  } else if (mode === 'combo_123') {
    activeStanceFoot = 'left'
    const u = normU(0.64)
    const jab = kineticPhase(u, 0.0, 2.2)
    const cross = kineticPhase(u, 0.24, 2.2)
    const hook = kineticPhase(u, 0.52, 2.1)

    hipZ = jab * 0.1 + cross * 0.18 + hook * 0.12
    hipY = standHipY - jab * 0.03 - cross * 0.07 - hook * 0.05
    hipRotX = 0.04 + (cross + hook) * 0.06
    hipRotY = -0.36 * s - jab * 0.1 + cross * 0.68 - hook * 0.72
    lSpineRotY = 0.05 * s - jab * 0.06 + cross * 0.18 - hook * 0.2
    chestRotY = 0.09 * s - jab * 0.12 + cross * 0.3 - hook * 0.34
    neckRotY = -(hipRotY + lSpineRotY + chestRotY) * 0.85

    lKneeX = 0.36 + Math.max(jab, cross, hook) * 0.24
    rKneeX = 0.44 + cross * 0.16
    rHeelLift = 0.1 + cross * 0.45

    const targetZ = 0.8 * reachScale + hipZ

    if (u < 0.45) {
      leftIkBlend = jab
      hasLeftIk = true
      leftIkUseWorldTarget = true
      _leftTargetLocal.set(-0.06, shoulderHeight - 0.02, targetZ)
      _leftPoleLocal.set(-0.22, standHipY - 0.08, 0.24)
    } else {
      const arcAngle = THREE.MathUtils.lerp(-1.05, 0.3, hook)
      const rad = 0.56 * reachScale
      leftIkBlend = hook
      hasLeftIk = true
      leftIkUseWorldTarget = true
      leftIkForearmExtra = 0.06
      _leftTargetLocal.set(
        Math.sin(arcAngle) * rad,
        shoulderHeight - 0.04,
        0.12 + Math.cos(arcAngle) * rad
      )
      _leftPoleLocal.set(-0.62 * reachScale, shoulderHeight - 0.04, 0.22)
    }

    rightIkBlend = cross
    hasRightIk = true
    rightIkUseWorldTarget = true
    _rightTargetLocal.set(0.06, shoulderHeight - 0.03, targetZ)
    _rightPoleLocal.set(0.22, standHipY - 0.08, 0.28)
  } else if (mode === 'combo_body_head') {
    activeStanceFoot = 'left'
    const u = normU(0.86)
    const jab = kineticPhase(u, 0.0, 2.7)
    const cross = kineticPhase(u, 0.2, 2.7)
    const bodyHook = kineticPhase(u, 0.42, 2.6)
    const overhand = kineticPhase(u, 0.66, 2.5)

    hipZ = jab * 0.08 + cross * 0.14 + bodyHook * 0.1 + overhand * 0.22
    hipY = standHipY - jab * 0.02 - cross * 0.06 - bodyHook * 0.15 - overhand * 0.06
    hipRotX = 0.04 + bodyHook * 0.09 + overhand * 0.1
    hipRotY = -0.36 * s - jab * 0.08 + cross * 0.62 - bodyHook * 0.65 + overhand * 0.78
    chestRotY = 0.09 * s - jab * 0.1 + cross * 0.26 - bodyHook * 0.28 + overhand * 0.36
    neckRotY = -(hipRotY + chestRotY) * 0.75

    lKneeX = 0.36 + bodyHook * 0.45 + overhand * 0.2
    rKneeX = 0.44 + bodyHook * 0.32
    rHeelLift = 0.1 + Math.max(cross, overhand) * 0.46

    const targetZ = 0.8 * reachScale + hipZ

    if (u < 0.38) {
      leftIkBlend = jab
      hasLeftIk = true
      leftIkUseWorldTarget = true
      _leftTargetLocal.set(-0.06, shoulderHeight - 0.02, targetZ)
      _leftPoleLocal.set(-0.22, standHipY - 0.08, 0.24)
    } else {
      const sweep = THREE.MathUtils.lerp(-0.98, 0.28, bodyHook)
      const rad = 0.54 * reachScale
      leftIkBlend = bodyHook
      hasLeftIk = true
      leftIkUseWorldTarget = true
      leftIkForearmExtra = 0.06
      _leftTargetLocal.set(
        Math.sin(sweep) * rad,
        THREE.MathUtils.lerp(standHipY + 0.16, standHipY + 0.3, bodyHook),
        0.1 + Math.cos(sweep) * rad
      )
      _leftPoleLocal.set(-0.56 * reachScale, standHipY + 0.06, 0.2)
    }

    if (u < 0.56) {
      rightIkBlend = cross
      hasRightIk = true
      rightIkUseWorldTarget = true
      _rightTargetLocal.set(0.06, shoulderHeight - 0.03, targetZ)
      _rightPoleLocal.set(0.22, standHipY - 0.08, 0.28)
    } else {
      const arcP = Math.sin(Math.min(1, overhand) * Math.PI * 0.5)
      rightIkBlend = overhand
      hasRightIk = true
      rightIkUseWorldTarget = true
      rightIkForearmExtra = 0.07
      _rightTargetLocal.set(
        THREE.MathUtils.lerp(0.36, -0.02, arcP),
        THREE.MathUtils.lerp(shoulderHeight + 0.16, shoulderHeight - 0.04, arcP),
        0.12 + arcP * (0.76 * reachScale)
      )
      _rightPoleLocal.set(0.46 * reachScale, shoulderHeight + 0.22, 0.22)
    }
  } else if (mode === 'strafe_left' || mode === 'strafe_right') {
    const dir = mode === 'strafe_left' ? -1 : 1
    const cycle = (t * 9.2) % (Math.PI * 2)
    const leadIsLeft = dir === -1

    if (cycle < Math.PI) {
      activeStanceFoot = leadIsLeft ? 'right' : 'left'
      const p = cycle / Math.PI
      const swing = Math.sin(p * Math.PI)
      const stepOut = -Math.cos(p * Math.PI)

      hipY = standHipY - 0.01 + swing * 0.016
      if (leadIsLeft) {
        lHipZ = -0.09 - (stepOut + 1) * 0.18
        lKneeX = 0.38 + swing * 0.34
        rHipZ = 0.09 + (stepOut + 1) * 0.12
      } else {
        rHipZ = 0.09 + (stepOut + 1) * 0.18
        rKneeX = 0.42 + swing * 0.34
        lHipZ = -0.09 - (stepOut + 1) * 0.12
      }
    } else {
      activeStanceFoot = leadIsLeft ? 'left' : 'right'
      const p = (cycle - Math.PI) / Math.PI
      const swing = Math.sin(p * Math.PI)
      const closeIn = Math.cos(p * Math.PI)

      hipY = standHipY - 0.01 + swing * 0.016
      if (leadIsLeft) {
        rHipZ = 0.09 + (closeIn + 1) * 0.15
        rKneeX = 0.42 + swing * 0.3
        lHipZ = -0.09 - (closeIn + 1) * 0.12
      } else {
        lHipZ = -0.09 - (closeIn + 1) * 0.15
        lKneeX = 0.38 + swing * 0.3
        rHipZ = 0.09 + (closeIn + 1) * 0.12
      }
    }
  } else if (mode === 'slip_hook') {
    activeStanceFoot = 'left'
    const u = normU(0.44)
    const slip = ballisticPunchCurve(u * 1.32)
    const hookHip = kineticPhase(u, 0.18, 1.34)
    const hookTorso = kineticPhase(u, 0.22, 1.38)

    hipX = -0.08 * slip + 0.065 * hookHip
    hipY = standHipY - 0.13 * slip + 0.05 * hookHip
    hipRotX = 0.04 + slip * 0.07 - hookHip * 0.04

    hipRotY = -0.36 * s + slip * 0.22 - hookHip * 0.58
    lSpineRotY = 0.05 * s + slip * 0.07 - hookTorso * 0.18
    chestRotY = 0.09 * s + slip * 0.1 - hookTorso * 0.28
    chestRotZ = -slip * 0.18 + hookTorso * 0.14
    neckRotZ = slip * 0.15 - hookTorso * 0.09
    neckRotY = -(hipRotY + lSpineRotY + chestRotY)
    neckRotX = -0.14 - slip * 0.06

    lKneeX = 0.36 + slip * 0.44 - hookHip * 0.1
    rKneeX = 0.44 + slip * 0.34
    lHipY = -0.1 + hookHip * 0.36
    lAnkY = -hookHip * 0.3
    lHeelLift = hookHip * 0.2

    lClavY = -0.04 - slip * 0.1 - hookTorso * 0.15
    lClavZ = -0.02 - hookTorso * 0.08
    lWriY = -0.18 - hookTorso * 0.46
    lWriZ = hookTorso * 0.2

    rShX = -0.82
    rShY = -0.08
    rShZ = -0.12
    rElbX = -2.18

    const arcAngle = THREE.MathUtils.lerp(-1.05, 0.24, hookTorso)
    const arcRadius = 0.56 * reachScale
    leftIkBlend = hookTorso
    hasLeftIk = true
    leftIkUseWorldTarget = true
    leftIkForearmExtra = 0.06
    _leftTargetLocal.set(
      Math.sin(arcAngle) * arcRadius,
      THREE.MathUtils.lerp(shoulderHeight - 0.24, shoulderHeight - 0.06, hookTorso),
      0.1 + Math.cos(arcAngle) * arcRadius
    )
    _leftPoleLocal.set(-0.62 * reachScale, shoulderHeight - 0.04, 0.22)
  } else if (mode === 'check_hook') {
    activeStanceFoot = 'left'
    const u = normU(0.36)
    const pivot = coilCurve(u, 0.0, 0.2)
    const whip = kineticPhase(u, 0.14, 1.32)

    hipX = -0.11 * pivot - 0.06 * whip
    hipY = standHipY - 0.05 * pivot - 0.04 * whip
    hipRotY = -0.36 * s + pivot * 0.3 - whip * 0.7
    lSpineRotY = 0.05 * s + pivot * 0.1 - whip * 0.2
    chestRotY = 0.09 * s + pivot * 0.12 - whip * 0.28
    chestRotZ = -whip * 0.14
    neckRotY = -(hipRotY + lSpineRotY + chestRotY) * 0.75

    lKneeX = 0.36 + pivot * 0.24 + whip * 0.12
    lHeelLift = whip * 0.18
    rHipX = 0.28 - pivot * 0.16
    rKneeX = 0.44 + pivot * 0.22

    rShX = -0.82
    rShY = -0.08
    rShZ = -0.12
    rElbX = -2.18

    const sweep = THREE.MathUtils.lerp(-1.12, 0.38, whip)
    const rad = 0.56 * reachScale
    leftIkBlend = whip
    hasLeftIk = true
    leftIkUseWorldTarget = true
    leftIkForearmExtra = 0.06
    _leftTargetLocal.set(
      Math.sin(sweep) * rad,
      shoulderHeight - 0.04,
      0.12 + Math.cos(sweep) * rad
    )
    _leftPoleLocal.set(-0.62 * reachScale, shoulderHeight - 0.04, 0.22)
  } else if (mode === 'overhand_right') {
    activeStanceFoot = 'left'
    const u = normU(0.44)
    const dip = coilCurve(u, 0.0, 0.22)
    const hipWhip = kineticPhase(u, 0.15, 1.3)
    const over = kineticPhase(u, 0.19, 1.34)

    hipZ = dip * 0.05 + hipWhip * 0.24
    hipY = standHipY - dip * 0.09 - over * 0.06
    hipRotX = 0.04 + dip * 0.08 + over * 0.1
    hipRotY = -0.36 * s - dip * 0.2 + hipWhip * 0.76
    chestRotX = 0.06 + dip * 0.13 + over * 0.18
    chestRotY = 0.09 * s - dip * 0.15 + over * 0.34
    chestRotZ = -over * 0.18
    neckRotX = -0.14 - over * 0.12
    neckRotY = -(hipRotY + chestRotY) * 0.6

    lKneeX = 0.36 + dip * 0.34 + over * 0.2
    rHipX = 0.28 + over * 0.24
    rHipY = 0.22 - over * 0.4
    rHeelLift = 0.1 + over * 0.46

    lShX = -0.82
    lShY = 0.08
    lShZ = 0.12
    lElbX = -2.14

    const arcP = Math.sin(Math.min(1, over) * Math.PI * 0.5)
    rightIkBlend = over
    hasRightIk = true
    rightIkUseWorldTarget = true
    rightIkForearmExtra = 0.07
    _rightTargetLocal.set(
      THREE.MathUtils.lerp(0.36, -0.02, arcP),
      THREE.MathUtils.lerp(shoulderHeight + 0.16, shoulderHeight - 0.04, arcP),
      0.12 + arcP * (0.76 * reachScale)
    )
    _rightPoleLocal.set(0.46 * reachScale, shoulderHeight + 0.22, 0.22)
  } else if (mode === 'body_hook') {
    activeStanceFoot = 'left'
    const u = normU(0.4)
    const drop = coilCurve(u, 0.0, 0.2)
    const hipRip = kineticPhase(u, 0.14, 1.32)
    const rip = kineticPhase(u, 0.18, 1.34)

    hipX = -0.09 * drop + 0.07 * hipRip
    hipY = standHipY - 0.16 * drop - 0.04 * rip
    hipRotX = 0.04 + drop * 0.09 + rip * 0.07
    hipRotY = -0.36 * s + drop * 0.18 - hipRip * 0.62
    chestRotX = 0.06 + drop * 0.14 + rip * 0.12
    chestRotY = 0.09 * s - rip * 0.26
    chestRotZ = -drop * 0.14 + rip * 0.14
    neckRotX = -0.14 - rip * 0.08

    lKneeX = 0.36 + drop * 0.48 + rip * 0.15
    rKneeX = 0.44 + drop * 0.38

    rShX = -0.82
    rShY = -0.08
    rShZ = -0.12
    rElbX = -2.18

    const sweep = THREE.MathUtils.lerp(-0.98, 0.26, rip)
    const rad = 0.54 * reachScale
    leftIkBlend = rip
    hasLeftIk = true
    leftIkUseWorldTarget = true
    leftIkForearmExtra = 0.06
    _leftTargetLocal.set(
      Math.sin(sweep) * rad,
      THREE.MathUtils.lerp(standHipY + 0.18, standHipY + 0.32, rip),
      0.1 + Math.cos(sweep) * rad
    )
    _leftPoleLocal.set(-0.56 * reachScale, standHipY + 0.06, 0.2)
  } else if (mode === 'uppercut') {
    activeStanceFoot = 'left'
    const u = normU(0.38)
    const dip = coilCurve(u, 0.0, 0.2)
    const hipDrive = kineticPhase(u, 0.14, 1.32)
    const rise = kineticPhase(u, 0.18, 1.36)

    hipZ = dip * 0.05 + hipDrive * 0.16
    hipY = standHipY - dip * 0.16 + rise * 0.06
    hipRotX = 0.04 + dip * 0.09 - rise * 0.07
    hipRotY = -0.36 * s + hipDrive * 0.62
    chestRotX = 0.06 + dip * 0.15 - rise * 0.14
    chestRotY = 0.09 * s + rise * 0.26
    neckRotX = -0.14 - rise * 0.14

    lKneeX = 0.36 + dip * 0.5 - rise * 0.12
    rKneeX = 0.44 + dip * 0.4
    rHeelLift = 0.1 + rise * 0.38

    lShX = -0.82
    lShY = 0.08
    lShZ = 0.12
    lElbX = -2.14

    rightIkBlend = rise
    hasRightIk = true
    rightIkUseWorldTarget = true
    rightIkForearmExtra = 0.06
    _rightTargetLocal.set(
      THREE.MathUtils.lerp(0.24, 0.02, rise),
      THREE.MathUtils.lerp(standHipY + 0.22, shoulderHeight + 0.03, rise),
      THREE.MathUtils.lerp(0.22, 0.62 * reachScale, rise)
    )
    _rightPoleLocal.set(0.26 * reachScale, standHipY - 0.06, 0.16)
  } else if (mode === 'high_guard_block') {
    activeStanceFoot = 'left'
    const pulse = Math.sin(t * 11.0) * 0.025
    hipY = standHipY - 0.05 + pulse
    hipRotX = 0.08
    chestRotX = 0.14
    neckRotX = -0.04
    lKneeX = 0.5
    rKneeX = 0.54
    lShX = -1.18 + pulse
    lShY = 0.16
    lShZ = 0.14
    lElbX = -2.12
    rShX = -1.16 - pulse
    rShY = -0.16
    rShZ = -0.14
    rElbX = -2.14
  } else if (mode === 'roll_under') {
    activeStanceFoot = 'left'
    const u = normU(0.38)
    const uCurve = Math.sin(u * Math.PI)
    const sweepX = Math.cos(u * Math.PI) * 0.16
    hipX = sweepX
    hipY = standHipY - uCurve * 0.23
    hipRotX = 0.04 + uCurve * 0.09
    chestRotX = 0.06 + uCurve * 0.22
    chestRotZ = -sweepX * 1.4
    neckRotX = -0.14 - uCurve * 0.14
    neckRotZ = sweepX * 1.2
    lKneeX = 0.36 + uCurve * 0.62
    rKneeX = 0.44 + uCurve * 0.54
    lShX = -0.96
    lShZ = 0.12
    lElbX = -1.84
    rShX = -0.84
    rShZ = -0.12
    rElbX = -2.12
  } else if (mode === 'pull_back') {
    activeStanceFoot = 'right'
    const u = normU(0.36)
    const pull = coilCurve(u, 0.04, 0.72)
    hipZ = -pull * 0.16
    hipY = standHipY - pull * 0.04
    hipRotX = 0.04 - pull * 0.07
    chestRotX = 0.06 - pull * 0.24
    neckRotX = -0.14 + pull * 0.18
    lKneeX = 0.36 + pull * 0.22
    rKneeX = 0.44 + pull * 0.32
    rHeelLift = 0.1 + pull * 0.22
    lShX = -0.96 - pull * 0.1
    rShX = -0.8 - pull * 0.1
  } else if (mode === 'parry_deflect') {
    activeStanceFoot = 'left'
    const u = normU(0.34)
    const parry = coilCurve(u, 0.06, 0.55)
    hipRotY = -0.36 * s - parry * 0.22
    chestRotY = 0.09 * s - parry * 0.22
    lShX = -0.94 - parry * 0.2
    lShY = 0.14 + parry * 0.26
    lShZ = 0.14 + parry * 0.16
    lElbX = -1.46 + parry * 0.36
    lWriZ = parry * 0.32
  } else if (mode === 'roundhouse_kick') {
    activeStanceFoot = isOrtho ? 'left' : 'right'
    const u = normU(0.65)

    // 0.00-0.28 chamber & arc | 0.28-0.50 horizontal whip | 0.55-1.00 retract
    const lift = smoothstep(0.0, 0.28, u) * (1 - smoothstep(0.65, 1.0, u))
    const snap = smoothstep(0.26, 0.46, u) * (1 - smoothstep(0.54, 0.78, u))

    // 1. Deeper torso tilt away from kicking leg to unlock height
    hipY = standHipY - 0.03 + lift * 0.04
    hipRotY = -0.36 * s + s * (0.55 * lift)
    hipRotZ = s * (0.38 * lift)
    lSpineRotZ = s * (0.32 * lift)
    chestRotY = 0.09 * s - s * (0.2 * lift)
    neckRotY = -s * (0.45 * lift)

    // 2. Kicking leg (high arc + hip roll so instep strikes horizontally) vs planted leg
    const kHipX = -(1.72 * lift + 0.25 * snap)
    const kHipZ = -s * (0.68 * lift - 0.3 * snap)
    const kHipY = s * (0.95 * lift)
    const kKneeX = 1.65 * lift - 1.6 * snap

    if (isOrtho) {
      lHipX = -0.18
      lKneeX = 0.22 + lift * 0.1
      lHeelLift = lift * 0.12

      rHipX = kHipX
      rHipZ = kHipZ
      rHipY = kHipY
      rKneeX = kKneeX
      rHeelLift = 0.45 * snap
    } else {
      rHipX = -0.18
      rKneeX = 0.22 + lift * 0.1
      rHeelLift = lift * 0.12

      lHipX = kHipX
      lHipZ = kHipZ
      lHipY = kHipY
      lKneeX = kKneeX
      lHeelLift = 0.45 * snap
    }

    // 3. Guard & counter-whip arm
    lShX = -1.25 + (!isOrtho ? 1.05 * snap : 0)
    lElbX = -1.85 + (!isOrtho ? 0.65 * snap : 0)
    rShX = -1.25 + (isOrtho ? 1.05 * snap : 0)
    rElbX = -1.85 + (isOrtho ? 0.65 * snap : 0)
  } else if (mode === 'front_kick') {
    activeStanceFoot = isOrtho ? 'left' : 'right'
    const u = normU(0.62)

    // 0.00-0.22 chamber knee | 0.22-0.46 thrust to face | 0.54-1.00 retract
    const chamber = smoothstep(0.0, 0.22, u) * (1 - smoothstep(0.68, 1.0, u))
    const thrust = smoothstep(0.2, 0.44, u) * (1 - smoothstep(0.54, 0.82, u))

    // Square hips & lean torso back for high-kick counterbalance
    hipY = standHipY - 0.14 * thrust
    hipZ = 0.06 * thrust
    hipRotY = THREE.MathUtils.lerp(-0.36 * s, 0.04 * s, Math.max(chamber, thrust))
    hipRotZ = 0.08 * s * thrust
    lSpineRotX = 0.04 - 0.78 * thrust
    lSpineRotY = 0.08 * s * thrust
    chestRotX = 0.06 - 0.12 * thrust
    neckRotX = -0.14 + 0.32 * thrust

    // Kicking leg: tight high chamber -> full straight-leg snap (-2.4 rad)
    const kHipX = -(1.45 * chamber + 0.95 * thrust)
    const kHipY = -0.04 * s * thrust
    const kHipZ = 0.34 * s * thrust
    const kKneeX = 1.85 * chamber - 1.9 * thrust

    if (isOrtho) {
      lHipX = -0.26 - 0.06 * thrust
      lKneeX = 0.36 + 0.14 * thrust
      lHeelLift = 0.08 * thrust

      rHipX = kHipX
      rHipY = kHipY
      rHipZ = kHipZ
      rKneeX = kKneeX
      rHeelLift = -0.25 * thrust
    } else {
      rHipX = -0.26 - 0.06 * thrust
      rKneeX = 0.36 + 0.14 * thrust
      rHeelLift = 0.08 * thrust

      lHipX = kHipX
      lHipY = kHipY
      lHipZ = kHipZ
      lKneeX = kKneeX
      lHeelLift = -0.25 * thrust
    }

    // Tight guard + slight rear-arm whip for balance
    lShX = -0.92 + (!isOrtho ? 0.55 * thrust : 0)
    lElbX = -1.52 + (!isOrtho ? 0.35 * thrust : 0)
    rShX = -0.76 + (isOrtho ? 0.55 * thrust : 0)
    rElbX = -2.16 + (isOrtho ? 0.45 * thrust : 0)
  } else if (mode === 'low_sweep') {
    activeStanceFoot = 'left'
    const u = normU(0.48)
    const drop = coilCurve(u, 0.0, 0.2)
    const sweep = kineticPhase(u, 0.14, 1.32)

    // Sink hips low while sweeping the right leg horizontally across the ankle/shin line
    hipY = standHipY - 0.34 * Math.max(drop, sweep)
    hipRotX = 0.14 + sweep * 0.22
    hipRotY = -0.36 * s - drop * 0.25 + sweep * 1.55
    hipRotZ = -sweep * 0.22
    chestRotX = 0.2 + sweep * 0.22
    neckRotY = -(hipRotY + chestRotY) * 0.55

    lHipX = -0.82 * Math.max(drop, sweep)
    lKneeX = 1.48 * Math.max(drop, sweep)
    lHeelLift = 0.0

    rHipX = -0.32 * sweep
    rHipZ = 0.55 * sweep
    rHipY = -0.75 * sweep
    rKneeX = 0.28 + 0.12 * sweep
    rHeelLift = 0.28 * sweep

    lShX = -0.95
    lElbX = -1.85
    rShX = -0.85
    rElbX = -1.95
  } else if (mode === 'gut_punch') {
    activeStanceFoot = 'left'
    const u = normU(0.38)
    const coil = coilCurve(u, 0.0, 0.18)
    const drive = kineticPhase(u, 0.1, 1.32)

    hipZ = -coil * 0.04 + drive * 0.32
    hipY = standHipY - 0.2 * Math.max(coil, drive)
    hipRotX = 0.12 + drive * 0.2
    hipRotY = -0.36 * s - coil * 0.2 + drive * 0.88
    chestRotX = 0.18 + drive * 0.24
    chestRotY = 0.09 * s + drive * 0.38
    neckRotX = -0.2 - drive * 0.12
    neckRotY = -(hipRotY + chestRotY) * 0.78

    lHipX = -0.48 - drive * 0.24
    lKneeX = 0.68 + drive * 0.36
    rHipX = 0.36 + drive * 0.22
    rKneeX = 0.56
    rHeelLift = 0.15 + drive * 0.46

    lShX = -1.0
    lElbX = -2.12

    rightIkBlend = drive
    hasRightIk = true
    rightIkUseWorldTarget = true
    rightIkForearmExtra = 0.1
    _rightTargetLocal.set(0.03, standHipY + 0.12, 0.9 * reachScale + drive * 0.22)
    _rightPoleLocal.set(0.28 * reachScale, standHipY - 0.14, 0.22)
  } else if (mode === 'ground_pound') {
    // Drop low over the downed opponent and drive fists down to mat level
    activeStanceFoot = 'left'
    const u = normU(0.56)
    const slam1 = kineticPhase(u, 0.04, 2.0)
    const slam2 = kineticPhase(u, 0.48, 2.0)
    const crouch = Math.sin(Math.min(1, u * 1.12) * Math.PI * 0.88)

    hipZ = crouch * 0.32
    hipY = Math.max(0.32, standHipY - 0.52 * crouch)
    hipRotX = 0.22 + crouch * 0.58
    hipRotY = -0.2 * s + slam1 * 0.45 - slam2 * 0.45
    chestRotX = 0.28 + crouch * 0.52
    chestRotY = slam1 * 0.28 - slam2 * 0.28
    neckRotX = -0.32

    lHipX = -0.95 * crouch
    lKneeX = 1.55 * crouch
    rHipX = 0.28 * crouch
    rKneeX = 1.35 * crouch
    rHeelLift = 0.32 * crouch

    rightIkBlend = slam1
    hasRightIk = true
    rightIkUseWorldTarget = true
    rightIkForearmExtra = 0.1
    _rightTargetLocal.set(0.06, THREE.MathUtils.lerp(standHipY * 0.65, 0.08, slam1), 0.72)
    _rightPoleLocal.set(0.38, standHipY * 0.5, 0.24)

    leftIkBlend = slam2
    hasLeftIk = true
    leftIkUseWorldTarget = true
    leftIkForearmExtra = 0.1
    _leftTargetLocal.set(-0.06, THREE.MathUtils.lerp(standHipY * 0.65, 0.08, slam2), 0.72)
    _leftPoleLocal.set(-0.38, standHipY * 0.5, 0.24)
  }

  // 3. APPLY ROCKED STAGGER DYNAMICS
  if (staggerP > 0.001) {
    const phase = (1 - staggerP) * Math.PI * 6.5
    const wobble = Math.sin(phase) * staggerP * staggerDir
    hipY -= Math.abs(Math.sin(phase * 0.65)) * staggerP * 0.085
    hipRotZ += wobble * 0.15
    chestRotX += staggerP * 0.13
    chestRotZ -= wobble * 0.11
    neckRotX += staggerP * 0.16
    neckRotY += wobble * 0.22
    lElbX += staggerP * 0.2
    rElbX += staggerP * 0.2
  }

  const lAnkX = -(hipRotX + lHipX + lKneeX) + lHeelLift
  const rAnkX = -(hipRotX + rHipX + rKneeX) + rHeelLift

  b.hips.position.set(
    smoothLerp(b.hips.position.x, hipX, blendRate),
    smoothLerp(b.hips.position.y, hipY, blendRate),
    smoothLerp(b.hips.position.z, hipZ, blendRate)
  )
  b.hips.rotation.set(
    smoothLerp(b.hips.rotation.x, hipRotX, blendRate),
    smoothLerp(b.hips.rotation.y, hipRotY, blendRate),
    smoothLerp(b.hips.rotation.z, hipRotZ, blendRate)
  )
  b.lowerSpine.rotation.set(
    smoothLerp(b.lowerSpine.rotation.x, lSpineRotX, blendRate),
    smoothLerp(b.lowerSpine.rotation.y, lSpineRotY, blendRate),
    smoothLerp(b.lowerSpine.rotation.z, lSpineRotZ, blendRate)
  )
  b.chest.rotation.set(
    smoothLerp(b.chest.rotation.x, chestRotX, blendRate),
    smoothLerp(b.chest.rotation.y, chestRotY, blendRate),
    smoothLerp(b.chest.rotation.z, chestRotZ, blendRate)
  )
  b.neck.rotation.set(
    smoothLerp(b.neck.rotation.x, neckRotX, blendRate),
    smoothLerp(b.neck.rotation.y, neckRotY, blendRate),
    smoothLerp(b.neck.rotation.z, neckRotZ, blendRate)
  )

  b.leftClavicle.rotation.set(
    0,
    smoothLerp(b.leftClavicle.rotation.y, lClavY, blendRate),
    smoothLerp(b.leftClavicle.rotation.z, lClavZ, blendRate)
  )
  b.leftWrist.rotation.set(
    smoothLerp(b.leftWrist.rotation.x, lWriX, blendRate),
    smoothLerp(b.leftWrist.rotation.y, lWriY, blendRate),
    smoothLerp(b.leftWrist.rotation.z, lWriZ, blendRate)
  )

  b.rightClavicle.rotation.set(
    0,
    smoothLerp(b.rightClavicle.rotation.y, rClavY, blendRate),
    smoothLerp(b.rightClavicle.rotation.z, rClavZ, blendRate)
  )
  b.rightWrist.rotation.set(
    smoothLerp(b.rightWrist.rotation.x, rWriX, blendRate),
    smoothLerp(b.rightWrist.rotation.y, rWriY, blendRate),
    smoothLerp(b.rightWrist.rotation.z, rWriZ, blendRate)
  )

  b.leftHip.rotation.set(
    smoothLerp(b.leftHip.rotation.x, lHipX, blendRate),
    smoothLerp(b.leftHip.rotation.y, lHipY, blendRate),
    smoothLerp(b.leftHip.rotation.z, lHipZ, blendRate)
  )
  b.leftKnee.rotation.x = smoothLerp(b.leftKnee.rotation.x, lKneeX, blendRate)
  b.leftAnkle.rotation.set(
    smoothLerp(b.leftAnkle.rotation.x, lAnkX, blendRate),
    smoothLerp(b.leftAnkle.rotation.y, lAnkY, blendRate),
    smoothLerp(b.leftAnkle.rotation.z, lAnkZ, blendRate)
  )

  b.rightHip.rotation.set(
    smoothLerp(b.rightHip.rotation.x, rHipX, blendRate),
    smoothLerp(b.rightHip.rotation.y, rHipY, blendRate),
    smoothLerp(b.rightHip.rotation.z, rHipZ, blendRate)
  )
  b.rightKnee.rotation.x = smoothLerp(b.rightKnee.rotation.x, rKneeX, blendRate)
  b.rightAnkle.rotation.set(
    smoothLerp(b.rightAnkle.rotation.x, rAnkX, blendRate),
    smoothLerp(b.rightAnkle.rotation.y, rAnkY, blendRate),
    smoothLerp(b.rightAnkle.rotation.z, rAnkZ, blendRate)
  )

  // Helper: apply slight follow-through past worldStrikeTarget so Rapier motors punch *through*
  const applyFollowThrough = (target: THREE.Vector3) => {
    if (followThrough <= 0.001) return
    b.root.getWorldPosition(_rootPos)
    _driveDir.set(target.x - _rootPos.x, 0, target.z - _rootPos.z)
    if (_driveDir.lengthSq() > 1e-4) {
      _driveDir.normalize()
      target.addScaledVector(_driveDir, followThrough)
    }
  }

  // Arms: IK lands with follow-through drive
  if (leftIkBlend > 0.005 && hasLeftIk) {
    b.leftShoulder.rotation.set(lShX, lShY, lShZ)
    b.leftElbow.rotation.set(lElbX, 0, 0)
    b.root.updateMatrixWorld(true)
    _defaultWorld.copy(_leftTargetLocal)
    b.root.localToWorld(_defaultWorld)
    if (leftIkUseWorldTarget && worldStrikeTarget) {
      if (
        mode === 'slip_hook' ||
        mode === 'check_hook' ||
        mode === 'body_hook' ||
        mode === 'combo_123' ||
        mode === 'combo_body_head'
      ) {
        _finalTarget.copy(_defaultWorld).lerp(worldStrikeTarget, Math.min(1, leftIkBlend * 1.15))
      } else {
        _finalTarget.copy(worldStrikeTarget)
      }
      applyFollowThrough(_finalTarget)
    } else {
      _finalTarget.copy(_defaultWorld)
    }
    _poleWorld.copy(_leftPoleLocal)
    b.root.localToWorld(_poleWorld)
    solveArmPoleIK(
      b.leftShoulder,
      b.leftElbow,
      _finalTarget,
      _poleWorld,
      arch.upperArmLen,
      arch.forearmLen + leftIkForearmExtra,
      leftIkBlend
    )
  } else {
    b.leftShoulder.rotation.set(
      smoothLerp(b.leftShoulder.rotation.x, lShX, blendRate),
      smoothLerp(b.leftShoulder.rotation.y, lShY, blendRate),
      smoothLerp(b.leftShoulder.rotation.z, lShZ, blendRate)
    )
    b.leftElbow.rotation.x = smoothLerp(b.leftElbow.rotation.x, lElbX, blendRate)
  }

  if (rightIkBlend > 0.005 && hasRightIk) {
    b.rightShoulder.rotation.set(rShX, rShY, rShZ)
    b.rightElbow.rotation.set(rElbX, 0, 0)
    b.root.updateMatrixWorld(true)
    _defaultWorld.copy(_rightTargetLocal)
    b.root.localToWorld(_defaultWorld)
    if (rightIkUseWorldTarget && worldStrikeTarget) {
      _finalTarget.copy(worldStrikeTarget)
      applyFollowThrough(_finalTarget)
    } else {
      _finalTarget.copy(_defaultWorld)
    }
    _poleWorld.copy(_rightPoleLocal)
    b.root.localToWorld(_poleWorld)
    solveArmPoleIK(
      b.rightShoulder,
      b.rightElbow,
      _finalTarget,
      _poleWorld,
      arch.upperArmLen,
      arch.forearmLen + rightIkForearmExtra,
      rightIkBlend
    )
  } else {
    b.rightShoulder.rotation.set(
      smoothLerp(b.rightShoulder.rotation.x, rShX, blendRate),
      smoothLerp(b.rightShoulder.rotation.y, rShY, blendRate),
      smoothLerp(b.rightShoulder.rotation.z, rShZ, blendRate)
    )
    b.rightElbow.rotation.x = smoothLerp(b.rightElbow.rotation.x, rElbX, blendRate)
  }

  return activeStanceFoot
}

/**
 * Sharp, Heavy Drop to the Canvas (monotonic gravity fall, zero bounce).
 */
export function applyKnockdownFallPose(f: BoxerRig, dropProgress: number): void {
  const p = Math.max(0, Math.min(1, dropProgress))
  const g = p * p
  const standHipY = getStandHipY(f)

  f.lowerSpine.rotation.set(0.08 * (1 - g), 0, 0)
  f.leftClavicle.rotation.set(0, 0, 0)
  f.rightClavicle.rotation.set(0, 0, 0)
  f.leftWrist.rotation.set(0, 0, 0)
  f.rightWrist.rotation.set(0, 0, 0)

  f.hips.position.set(
    0,
    THREE.MathUtils.lerp(standHipY, 0.14, g),
    THREE.MathUtils.lerp(0, -0.45, g)
  )
  f.hips.rotation.set(
    THREE.MathUtils.lerp(0.04, -Math.PI * 0.48, g),
    THREE.MathUtils.lerp(-0.36, 0, g),
    0
  )
  f.chest.rotation.set(THREE.MathUtils.lerp(0.06, 0.04, g), 0, 0)
  f.neck.rotation.set(THREE.MathUtils.lerp(-0.14, 0.12, g), 0, 0)

  f.leftShoulder.rotation.set(
    THREE.MathUtils.lerp(-0.92, -0.1, g),
    0,
    THREE.MathUtils.lerp(0.11, 0.9, g)
  )
  f.leftElbow.rotation.set(THREE.MathUtils.lerp(-1.52, -0.35, g), 0, 0)
  f.rightShoulder.rotation.set(
    THREE.MathUtils.lerp(-0.76, -0.1, g),
    0,
    THREE.MathUtils.lerp(-0.11, -0.9, g)
  )
  f.rightElbow.rotation.set(THREE.MathUtils.lerp(-2.16, -0.35, g), 0, 0)

  f.leftHip.rotation.set(THREE.MathUtils.lerp(-0.32, -0.06, g), -0.1, -0.12)
  f.leftKnee.rotation.set(THREE.MathUtils.lerp(0.36, 0.18, g), 0, 0)
  f.leftAnkle.rotation.set(0.2 * g, 0, 0)

  f.rightHip.rotation.set(THREE.MathUtils.lerp(0.28, -0.04, g), 0.1, 0.12)
  f.rightKnee.rotation.set(THREE.MathUtils.lerp(0.44, 0.15, g), 0, 0)
  f.rightAnkle.rotation.set(0.2 * g, 0, 0)
}

/**
 * Grounded Technical Stand-Up from Canvas (`kd` 0 = flat on canvas, 1 = back in stance).
 */
export function applyTechnicalStandUpPose(f: BoxerRig, kd: number): void {
  const standHipY = getStandHipY(f)
  const arch = f.archetype
  f.lowerSpine.rotation.set(0, 0, 0)
  f.leftClavicle.rotation.set(0, 0, 0)
  f.rightClavicle.rotation.set(0, 0, 0)
  f.leftWrist.rotation.set(0, 0, 0)
  f.rightWrist.rotation.set(0, 0, 0)

  if (kd < 0.2) {
    applyKnockdownFallPose(f, 1)
    return
  }

  const u = (kd - 0.2) / 0.8
  const plant = smoothstep(0.0, 0.35, u)
  const push = smoothstep(0.3, 0.72, u)
  const stand = smoothstep(0.68, 1.0, u)

  f.hips.position.set(
    -0.06 * plant * (1 - stand),
    THREE.MathUtils.lerp(0.14, 0.24, plant) +
      0.34 * push * (1 - stand) +
      (standHipY - 0.24) * stand,
    THREE.MathUtils.lerp(-0.45, -0.34, plant) * (1 - push) - 0.18 * push * (1 - stand)
  )
  f.hips.rotation.set(
    THREE.MathUtils.lerp(-Math.PI * 0.48, -0.42, plant) * (1 - push) -
      0.16 * push * (1 - stand) +
      0.04 * stand,
    -0.36 * plant,
    -0.18 * plant * (1 - push)
  )
  f.chest.rotation.set(0.04 + 0.22 * plant * (1 - stand) + 0.02 * stand, 0.09 * stand, 0)
  f.neck.rotation.set(THREE.MathUtils.lerp(0.12, -0.14, plant), 0.22 * stand, 0)

  f.leftShoulder.rotation.set(
    THREE.MathUtils.lerp(-0.1, -0.92, plant),
    0.14 * plant,
    THREE.MathUtils.lerp(0.9, 0.11, plant)
  )
  f.leftElbow.rotation.set(THREE.MathUtils.lerp(-0.35, -1.52, plant), 0, 0)

  f.rightShoulder.rotation.set(
    THREE.MathUtils.lerp(-0.1, -0.76, stand),
    -0.06 * stand,
    THREE.MathUtils.lerp(-0.9, -0.11, stand)
  )
  f.rightElbow.rotation.set(THREE.MathUtils.lerp(-0.35, -2.16, stand), 0, 0)

  f.leftHip.rotation.set(
    THREE.MathUtils.lerp(-0.06, -1.32, plant) * (1 - stand) - 0.32 * stand,
    -0.1,
    -0.09
  )
  f.leftKnee.rotation.set(
    THREE.MathUtils.lerp(0.18, 1.72, plant) * (1 - stand) + 0.36 * stand,
    0,
    0
  )
  f.leftAnkle.rotation.set(THREE.MathUtils.lerp(0.2, -0.35, plant) * (1 - stand), 0, 0.03 * stand)

  f.rightHip.rotation.set(
    THREE.MathUtils.lerp(-0.04, -0.78, plant) * (1 - push) +
      0.34 * push * (1 - stand) +
      0.28 * stand,
    0.1 + 0.12 * stand,
    0.09
  )
  f.rightKnee.rotation.set(
    THREE.MathUtils.lerp(0.15, 1.4, plant) * (1 - stand) + 0.44 * stand,
    0,
    0
  )
  f.rightAnkle.rotation.set(
    THREE.MathUtils.lerp(0.2, -0.6, push) * (1 - stand),
    0,
    -0.04 * stand
  )

  const handPlantWeight = plant * (1 - stand)
  if (handPlantWeight > 0.01) {
    f.root.updateMatrixWorld(true)
    _standHandWorld.set(0.28, 0.05, -0.38)
    f.root.localToWorld(_standHandWorld)
    _standPoleWorld.set(0.42, 0.25, -0.58)
    f.root.localToWorld(_standPoleWorld)

    solveArmPoleIK(
      f.rightShoulder,
      f.rightElbow,
      _standHandWorld,
      _standPoleWorld,
      arch.upperArmLen,
      arch.forearmLen + 0.06,
      handPlantWeight
    )
  }
}