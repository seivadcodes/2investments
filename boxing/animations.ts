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
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

export function ballisticPunchCurve(u: number): number {
  if (u <= 0 || u >= 0.85) return 0
  if (u < 0.13) {
    const p = u / 0.13
    return 1 - Math.pow(1 - p, 3)
  }
  if (u < 0.27) {
    const impactPhase = (u - 0.13) / 0.14
    return 1.0 - Math.sin(impactPhase * Math.PI * 2) * 0.025
  }
  const r = (u - 0.27) / 0.58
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

export function whiplashCurve(u: number, triggerPoint = 0.21): number {
  if (u < triggerPoint) return 0
  const p = (u - triggerPoint) / (1 - triggerPoint)
  return Math.sin(Math.min(1, p * 2.1) * Math.PI) * Math.exp(-p * 1.35)
}

const smoothLerp = (cur: number, target: number, alpha: number) =>
  THREE.MathUtils.lerp(cur, target, alpha)

/**
 * Proportion-Aware Combat, Defense, Showmanship & Locomotion Controller.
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
  const standHipY = arch.thighLen + arch.shinLen + 0.035
  const armReach = arch.upperArmLen + arch.forearmLen
  const reachScale = armReach / 0.53
  const shoulderHeight = standHipY + 0.56

  const fatigue = Math.max(0, Math.min(1, dynamics?.fatigue ?? 0))
  const staggerP = Math.max(0, Math.min(1, dynamics?.staggerProgress ?? 0))
  const staggerDir = dynamics?.staggerSide ?? 1

  const breathRate = 3.1 + fatigue * 2.4
  const breathAmp = 0.008 + fatigue * 0.01
  const breath = Math.sin(t * breathRate) * breathAmp
  const pendulum = Math.sin(t * (5.6 - fatigue * 1.4))

  // 1. BASE ORTHODOX BOXING STANCE
  let hipX = 0
  let hipY = standHipY + Math.abs(pendulum) * (0.012 * (1 - fatigue * 0.45))
  let hipZ = 0
  let hipRotX = 0.02 + fatigue * 0.04
  let hipRotY = 0.34
  let hipRotZ = 0

  let lSpineRotX = 0.03 + breath + fatigue * 0.05
  let lSpineRotY = -0.04
  let lSpineRotZ = 0

  let chestRotX = 0.05 + breath + fatigue * 0.07
  let chestRotY = -0.08
  let chestRotZ = 0

  let neckRotX = -0.14
  let neckRotY = -0.22
  let neckRotZ = 0

  let lClavY = 0.06, lClavZ = -0.04
  let lShX = -1.18 + pendulum * 0.025 + fatigue * 0.16, lShY = 0.24, lShZ = 0.18
  let lElbX = -2.02 + fatigue * 0.12
  let lWriX = 0.12, lWriY = -0.28, lWriZ = 0

  let rClavY = -0.06, rClavZ = 0.04
  let rShX = -1.16 - pendulum * 0.02 + fatigue * 0.18, rShY = -0.22, rShZ = -0.18
  let rElbX = -2.22 + fatigue * 0.12
  let rWriX = 0.12, rWriY = 0.28, rWriZ = 0

  // 2. BASE STANCE LEGS (positive heelLift = heel UP, toe DOWN)
  let lHipX = -0.28, lHipY = -0.08, lHipZ = -0.06
  let lKneeX = 0.38 + fatigue * 0.08
  let lHeelLift = 0.0
  let lAnkY = 0.0, lAnkZ = 0.03

  let rHipX = 0.26, rHipY = 0.24, rHipZ = 0.07
  let rKneeX = 0.42 + fatigue * 0.08
  let rHeelLift = 0.08
  let rAnkY = 0.0, rAnkZ = -0.04

  let activeStanceFoot: 'left' | 'right' | 'none' = 'left'

  // Deferred IK descriptors
  let leftIkBlend = 0
  let leftIkTargetLocal: THREE.Vector3 | null = null
  let leftIkPoleLocal: THREE.Vector3 | null = null
  let leftIkUseWorldTarget = false
  let leftIkForearmExtra = 0.07

  let rightIkBlend = 0
  let rightIkTargetLocal: THREE.Vector3 | null = null
  let rightIkPoleLocal: THREE.Vector3 | null = null
  let rightIkUseWorldTarget = false
  let rightIkForearmExtra = 0.07

  if (manual?.enabled) {
    const j = manual.joints
    hipY = standHipY - j.squatDepth
    hipRotY = j.hipYaw
    chestRotY = j.spineTwist
    lSpineRotZ = j.lateralBend * 0.5
    chestRotZ = j.lateralBend * 0.5
    neckRotZ = -j.lateralBend * 0.9
    lShX = -1.18 - j.guardHeight
    rShX = -1.16 - j.guardHeight
    lKneeX = 0.38 + j.squatDepth * 2.4
    rKneeX = 0.42 + j.squatDepth * 2.4
    activeStanceFoot = 'left'
  } else if (mode === 'idle_guard') {
    const shift = Math.sin(t * 2.8)
    hipX = shift * 0.02
    hipZ = Math.cos(t * 2.8) * 0.012
    hipY = standHipY - 0.003 - Math.abs(shift) * 0.012
    lSpineRotZ = shift * 0.035
    chestRotZ = shift * 0.045
    chestRotY = -0.08 + Math.cos(t * 2.8) * 0.065
    neckRotZ = -shift * 0.08
    lKneeX = 0.38 + Math.max(0, -shift) * 0.12
    rKneeX = 0.42 + Math.max(0, shift) * 0.12
    rHeelLift = 0.06 + Math.max(0, -shift) * 0.08
    activeStanceFoot = 'left'
  } else if (mode === 'walk_natural') {
    hipRotY = 0.0
    lSpineRotY = 0.0
    chestRotY = 0.0
    neckRotX = -0.06
    neckRotY = 0.0
    lHipY = 0.0
    rHipY = 0.0
    lHipZ = 0.0
    rHipZ = 0.0

    const cycle = (t * 4.6) % (Math.PI * 2)
    const lSin = Math.sin(cycle)
    const rSin = Math.sin(cycle + Math.PI)
    const lCos = Math.cos(cycle)
    const rCos = Math.cos(cycle + Math.PI)
    const lLift = Math.max(0, lSin)
    const rLift = Math.max(0, rSin)

    activeStanceFoot = lLift > 0.05 ? 'right' : 'left'

    hipY = standHipY + 0.01 + Math.abs(Math.sin(cycle)) * 0.022
    hipRotY = -lCos * 0.09
    chestRotY = lCos * 0.11

    lShX = -0.25 + rCos * 0.35
    lShY = 0.05
    lShZ = 0.08
    lElbX = -0.45 - Math.max(0, rCos) * 0.35

    rShX = -0.25 + lCos * 0.35
    rShY = -0.05
    rShZ = -0.08
    rElbX = -0.45 - Math.max(0, lCos) * 0.35

    lHipX = -0.02 + lCos * 0.38
    lKneeX = 0.1 + lLift * 0.74 + Math.max(0, -lCos) * 0.08
    lHeelLift = lLift > 0.05 ? -0.1 : Math.max(0, lCos) * 0.26

    rHipX = -0.02 + rCos * 0.38
    rKneeX = 0.1 + rLift * 0.74 + Math.max(0, -rCos) * 0.08
    rHeelLift = rLift > 0.05 ? -0.1 : Math.max(0, rCos) * 0.26
  } else if (mode === 'power_jab') {
    activeStanceFoot = 'right'
    const u = (t % 1.05) / 1.05
    const preCoil = coilCurve(u, 0.0, 0.12)
    const drive = kineticPhase(u, 0.06, 1.08)
    const torsoSnap = kineticPhase(u, 0.08, 1.12)
    const fistSnap = kineticPhase(u, 0.1, 1.16)

    hipZ = -preCoil * 0.03 + drive * 0.24
    hipY = standHipY - preCoil * 0.035 - drive * 0.075
    hipRotX = 0.02 + drive * 0.05
    hipRotY = 0.34 - preCoil * 0.05 + drive * 0.1
    lSpineRotY = -0.04 + torsoSnap * 0.08
    chestRotY = -0.08 + torsoSnap * 0.15
    chestRotX = 0.05 + torsoSnap * 0.07
    neckRotY = -(hipRotY + lSpineRotY + chestRotY)
    neckRotX = -0.14 - torsoSnap * 0.08

    lHipX = -0.28 - drive * 0.32
    lKneeX = 0.38 + preCoil * 0.12 + drive * 0.34
    lHeelLift = 0.0

    rHipX = 0.26 + drive * 0.28
    rKneeX = 0.42 + preCoil * 0.12 - drive * 0.14
    rHeelLift = 0.08 + drive * 0.44

    lClavY = 0.06 + fistSnap * 0.18
    lClavZ = -0.04 - fistSnap * 0.14
    lWriY = -0.28 - fistSnap * 1.45

    rShX = -1.26
    rShY = -0.28
    rShZ = -0.24
    rElbX = -2.28

    leftIkBlend = fistSnap
    leftIkUseWorldTarget = true
    leftIkTargetLocal = new THREE.Vector3(-0.04, shoulderHeight - 0.01, 0.8 * reachScale + drive * 0.24)
    leftIkPoleLocal = new THREE.Vector3(-0.36, standHipY + 0.03, 0.32 + drive * 0.2)
  } else if (mode === 'jab_cross') {
    activeStanceFoot = 'left'
    const u = (t % 1.48) / 1.48
    const jab = kineticPhase(u, 0.0, 1.24)
    const crossHip = kineticPhase(u, 0.28, 1.28)
    const crossChest = kineticPhase(u, 0.31, 1.32)
    const crossFist = kineticPhase(u, 0.33, 1.36)

    hipZ = jab * 0.14 + crossHip * 0.18
    hipX = -crossHip * 0.045
    hipY = standHipY - jab * 0.04 - crossHip * 0.085
    hipRotX = 0.02 + crossHip * 0.07

    hipRotY = 0.34 + jab * 0.08 - crossHip * 0.62
    lSpineRotY = -0.04 + jab * 0.08 - crossChest * 0.18
    chestRotY = -0.08 + jab * 0.14 - crossChest * 0.28
    chestRotX = 0.05 + jab * 0.04 + crossChest * 0.09
    chestRotZ = -crossChest * 0.1
    neckRotY = -(hipRotY + lSpineRotY + chestRotY)
    neckRotX = -0.14 - crossChest * 0.08

    lHipX = -0.28 - Math.max(jab, crossHip) * 0.14
    lKneeX = 0.38 + Math.max(jab, crossHip) * 0.24
    lHeelLift = 0.0

    rHipX = 0.26 + crossHip * 0.18
    rHipY = 0.24 + crossHip * 0.44
    rKneeX = 0.42 + crossHip * 0.16
    rHeelLift = 0.08 + crossHip * 0.48
    rAnkY = -crossHip * 0.42

    lClavY = 0.06 + jab * 0.18 - crossChest * 0.08
    lClavZ = -0.04 - jab * 0.14
    lWriY = -0.28 - jab * 1.44

    rClavY = -0.06 - crossFist * 0.2
    rClavZ = 0.04 + crossFist * 0.14
    rWriY = 0.28 + crossFist * 1.48

    lShX = -1.26
    lShY = 0.32
    lShZ = 0.24
    lElbX = -2.28

    const targetZ = 0.8 * reachScale + hipZ
    leftIkBlend = jab
    leftIkUseWorldTarget = true
    leftIkTargetLocal = new THREE.Vector3(-0.01, shoulderHeight - 0.03, targetZ)
    leftIkPoleLocal = new THREE.Vector3(-0.36, standHipY + 0.03, 0.3)

    rightIkBlend = crossFist
    rightIkUseWorldTarget = true
    rightIkTargetLocal = new THREE.Vector3(-0.01, shoulderHeight - 0.03, targetZ)
    rightIkPoleLocal = new THREE.Vector3(0.36, standHipY + 0.03, 0.34)
  } else if (mode === 'strafe_left' || mode === 'strafe_right') {
    const dir = mode === 'strafe_left' ? -1 : 1
    const cycle = (t * 5.0) % (Math.PI * 2)
    const leadIsLeft = dir === -1

    if (cycle < Math.PI) {
      activeStanceFoot = leadIsLeft ? 'right' : 'left'
      const p = cycle / Math.PI
      const swing = Math.sin(p * Math.PI)
      const stepOut = -Math.cos(p * Math.PI)

      hipY = standHipY - 0.007 + swing * 0.016
      if (leadIsLeft) {
        lHipZ = -0.06 - (stepOut + 1) * 0.18
        lKneeX = 0.38 + swing * 0.36
        rHipZ = 0.07 + (stepOut + 1) * 0.13
      } else {
        rHipZ = 0.07 + (stepOut + 1) * 0.18
        rKneeX = 0.42 + swing * 0.36
        lHipZ = -0.06 - (stepOut + 1) * 0.13
      }
    } else {
      activeStanceFoot = leadIsLeft ? 'left' : 'right'
      const p = (cycle - Math.PI) / Math.PI
      const swing = Math.sin(p * Math.PI)
      const closeIn = Math.cos(p * Math.PI)

      hipY = standHipY - 0.007 + swing * 0.016
      if (leadIsLeft) {
        rHipZ = 0.07 + (closeIn + 1) * 0.15
        rKneeX = 0.42 + swing * 0.32
        lHipZ = -0.06 - (closeIn + 1) * 0.13
      } else {
        lHipZ = -0.06 - (closeIn + 1) * 0.15
        lKneeX = 0.38 + swing * 0.32
        rHipZ = 0.07 + (closeIn + 1) * 0.13
      }
    }
  } else if (mode === 'sprint_burst') {
    hipRotY = 0.0
    chestRotY = 0.0
    neckRotX = -0.14
    neckRotY = 0.0
    lHipY = 0.0
    rHipY = 0.0
    lHipZ = 0.0
    rHipZ = 0.0

    const cycle = (t * 8.0) % (Math.PI * 2)
    const lSin = Math.sin(cycle)
    const rSin = Math.sin(cycle + Math.PI)
    const lCos = Math.cos(cycle)
    const rCos = Math.cos(cycle + Math.PI)
    activeStanceFoot = lSin > 0 ? 'right' : 'left'

    const lLift = Math.max(0, lSin)
    const rLift = Math.max(0, rSin)

    hipY = standHipY - 0.005 + Math.abs(Math.sin(cycle * 2)) * 0.035
    hipRotX = 0.1
    hipRotY = -lCos * 0.14
    chestRotX = 0.1
    chestRotY = lCos * 0.18

    lShX = -0.55 + rCos * 0.85
    lElbX = -1.55 - Math.max(0, -rCos) * 0.4
    rShX = -0.55 + lCos * 0.85
    rElbX = -1.55 - Math.max(0, -lCos) * 0.4

    lHipX = -0.12 + lCos * 0.72
    lKneeX = 0.22 + lLift * 1.38 + Math.max(0, lCos) * 0.35
    lHeelLift = lLift > 0.05 ? -0.1 : 0.28

    rHipX = -0.12 + rCos * 0.72
    rKneeX = 0.22 + rLift * 1.38 + Math.max(0, rCos) * 0.35
    rHeelLift = rLift > 0.05 ? -0.1 : 0.28
  } else if (mode === 'slip_hook') {
    activeStanceFoot = 'left'
    const u = (t % 1.4) / 1.4
    const slip = ballisticPunchCurve(u * 1.32)
    const hookHip = kineticPhase(u, 0.22, 1.32)
    const hookTorso = kineticPhase(u, 0.25, 1.36)

    hipX = -0.075 * slip + 0.06 * hookHip
    hipY = standHipY - 0.135 * slip + 0.055 * hookHip
    hipRotX = 0.02 + slip * 0.06 - hookHip * 0.04

    hipRotY = 0.34 + slip * 0.22 - hookHip * 0.52
    lSpineRotY = -0.04 + slip * 0.07 - hookTorso * 0.16
    chestRotY = -0.08 + slip * 0.09 - hookTorso * 0.24
    chestRotZ = -slip * 0.16 + hookTorso * 0.12
    neckRotZ = slip * 0.14 - hookTorso * 0.08
    neckRotY = -(hipRotY + lSpineRotY + chestRotY)
    neckRotX = -0.14 - slip * 0.06

    lKneeX = 0.38 + slip * 0.44 - hookHip * 0.1
    rKneeX = 0.42 + slip * 0.34
    lHipY = -0.08 + hookHip * 0.38
    lAnkY = -hookHip * 0.32
    lHeelLift = hookHip * 0.22

    lClavY = 0.06 - slip * 0.1 + hookTorso * 0.16
    lClavZ = -0.04 - hookTorso * 0.12
    lWriY = -0.28 - hookTorso * 0.48
    lWriZ = hookTorso * 0.22

    rShX = -1.26
    rShY = -0.3
    rShZ = -0.24
    rElbX = -2.3

    const arcAngle = THREE.MathUtils.lerp(-1.05, 0.22, hookTorso)
    const arcRadius = 0.53 * reachScale
    leftIkBlend = hookTorso
    leftIkUseWorldTarget = true
    leftIkForearmExtra = 0.05
    leftIkTargetLocal = new THREE.Vector3(
      Math.sin(arcAngle) * arcRadius,
      THREE.MathUtils.lerp(shoulderHeight - 0.28, shoulderHeight - 0.1, hookTorso),
      0.1 + Math.cos(arcAngle) * arcRadius
    )
    leftIkPoleLocal = new THREE.Vector3(-0.68 * reachScale, shoulderHeight - 0.1, 0.26)
  } else if (mode === 'check_hook') {
    // Lateral pivot check-hook catching an incoming rush to the side of the head
    activeStanceFoot = 'left'
    const u = (t % 1.15) / 1.15
    const pivot = coilCurve(u, 0.0, 0.25)
    const whip = kineticPhase(u, 0.18, 1.25)

    hipX = -0.11 * pivot - 0.06 * whip
    hipY = standHipY - 0.05 * pivot - 0.04 * whip
    hipRotY = 0.34 + pivot * 0.34 - whip * 0.68
    lSpineRotY = -0.04 + pivot * 0.1 - whip * 0.2
    chestRotY = -0.08 + pivot * 0.12 - whip * 0.28
    chestRotZ = -whip * 0.14
    neckRotY = -(hipRotY + lSpineRotY + chestRotY) * 0.75

    lKneeX = 0.38 + pivot * 0.24 + whip * 0.12
    lHeelLift = whip * 0.18
    rHipX = 0.26 - pivot * 0.18
    rKneeX = 0.42 + pivot * 0.22

    rShX = -1.28
    rShY = -0.26
    rShZ = -0.22
    rElbX = -2.32

    const sweep = THREE.MathUtils.lerp(-1.15, 0.38, whip)
    const rad = 0.54 * reachScale
    leftIkBlend = whip
    leftIkUseWorldTarget = true
    leftIkForearmExtra = 0.05
    leftIkTargetLocal = new THREE.Vector3(
      Math.sin(sweep) * rad,
      shoulderHeight - 0.04,
      0.12 + Math.cos(sweep) * rad
    )
    leftIkPoleLocal = new THREE.Vector3(-0.64 * reachScale, shoulderHeight - 0.05, 0.24)
  } else if (mode === 'overhand_right') {
    // Heavy rear overhand dipping level and arcing over high guard
    activeStanceFoot = 'left'
    const u = (t % 1.35) / 1.35
    const dip = coilCurve(u, 0.0, 0.28)
    const over = kineticPhase(u, 0.22, 1.25)

    hipZ = dip * 0.06 + over * 0.22
    hipY = standHipY - dip * 0.09 - over * 0.06
    hipRotX = 0.02 + dip * 0.08 + over * 0.09
    hipRotY = 0.34 + dip * 0.26 - over * 0.65
    chestRotX = 0.05 + dip * 0.12 + over * 0.18
    chestRotY = -0.08 + dip * 0.18 - over * 0.32
    chestRotZ = -over * 0.18
    neckRotX = -0.14 - over * 0.12
    neckRotY = -(hipRotY + chestRotY) * 0.6

    lKneeX = 0.38 + dip * 0.35 + over * 0.2
    rHipX = 0.26 + over * 0.25
    rHipY = 0.24 + over * 0.42
    rHeelLift = 0.08 + over * 0.45

    lShX = -1.24
    lShY = 0.28
    lShZ = 0.2
    lElbX = -2.24

    const arcP = Math.sin(Math.min(1, over) * Math.PI * 0.5)
    const rad = 0.56 * reachScale
    rightIkBlend = over
    rightIkUseWorldTarget = true
    rightIkForearmExtra = 0.06
    rightIkTargetLocal = new THREE.Vector3(
      THREE.MathUtils.lerp(0.36, -0.04, arcP),
      THREE.MathUtils.lerp(shoulderHeight + 0.16, shoulderHeight - 0.05, arcP),
      0.1 + arcP * (0.72 * reachScale)
    )
    rightIkPoleLocal = new THREE.Vector3(0.45 * reachScale, shoulderHeight + 0.28, 0.25)
  } else if (mode === 'body_hook') {
    // Low shovel/liver hook dropping hip and attacking torso/bodyTarget
    activeStanceFoot = 'left'
    const u = (t % 1.28) / 1.28
    const drop = coilCurve(u, 0.0, 0.24)
    const rip = kineticPhase(u, 0.2, 1.26)

    hipX = -0.08 * drop + 0.07 * rip
    hipY = standHipY - 0.16 * drop - 0.04 * rip
    hipRotX = 0.02 + drop * 0.08 + rip * 0.06
    hipRotY = 0.34 + drop * 0.18 - rip * 0.56
    chestRotX = 0.05 + drop * 0.14 + rip * 0.12
    chestRotY = -0.08 - rip * 0.26
    chestRotZ = -drop * 0.14 + rip * 0.14
    neckRotX = -0.14 - rip * 0.08

    lKneeX = 0.38 + drop * 0.48 + rip * 0.15
    rKneeX = 0.42 + drop * 0.38

    rShX = -1.25
    rShY = -0.26
    rShZ = -0.22
    rElbX = -2.26

    const sweep = THREE.MathUtils.lerp(-0.95, 0.25, rip)
    const rad = 0.5 * reachScale
    leftIkBlend = rip
    leftIkUseWorldTarget = true
    leftIkForearmExtra = 0.05
    leftIkTargetLocal = new THREE.Vector3(
      Math.sin(sweep) * rad,
      THREE.MathUtils.lerp(standHipY + 0.18, standHipY + 0.32, rip),
      0.1 + Math.cos(sweep) * rad
    )
    leftIkPoleLocal = new THREE.Vector3(-0.62 * reachScale, standHipY + 0.1, 0.22)
  } else if (mode === 'uppercut') {
    // Rising uppercut from a dipped stance snapping upward under the chin
    activeStanceFoot = 'left'
    const u = (t % 1.2) / 1.2
    const dip = coilCurve(u, 0.0, 0.24)
    const rise = kineticPhase(u, 0.2, 1.28)

    hipZ = dip * 0.05 + rise * 0.16
    hipY = standHipY - dip * 0.17 + rise * 0.05
    hipRotX = 0.02 + dip * 0.08 - rise * 0.06
    hipRotY = 0.34 - rise * 0.54
    chestRotX = 0.05 + dip * 0.16 - rise * 0.14
    chestRotY = -0.08 - rise * 0.24
    neckRotX = -0.14 - rise * 0.14

    lKneeX = 0.38 + dip * 0.52 - rise * 0.12
    rKneeX = 0.42 + dip * 0.42
    rHeelLift = 0.08 + rise * 0.38

    lShX = -1.24
    lShY = 0.28
    lShZ = 0.2
    lElbX = -2.24

    const rad = 0.48 * reachScale
    rightIkBlend = rise
    rightIkUseWorldTarget = true
    rightIkForearmExtra = 0.05
    rightIkTargetLocal = new THREE.Vector3(
      THREE.MathUtils.lerp(0.28, -0.02, rise),
      THREE.MathUtils.lerp(standHipY + 0.22, shoulderHeight + 0.02, rise),
      THREE.MathUtils.lerp(0.22, 0.58 * reachScale, rise)
    )
    rightIkPoleLocal = new THREE.Vector3(0.32 * reachScale, standHipY + 0.05, 0.18)
  } else if (mode === 'feint_step') {
    // Quick shoulder/level fake to bait a reaction without full extension
    activeStanceFoot = 'left'
    const u = (t % 0.85) / 0.85
    const fake = coilCurve(u, 0.05, 0.55)
    hipZ = fake * 0.1
    hipY = standHipY - fake * 0.05
    hipRotY = 0.34 - fake * 0.22
    chestRotX = 0.05 + fake * 0.12
    chestRotY = -0.08 - fake * 0.18
    lKneeX = 0.38 + fake * 0.24
    rKneeX = 0.42 + fake * 0.2
    lShX = -1.18 - fake * 0.28
    lElbX = -2.02 + fake * 0.45
  } else if (mode === 'high_guard_block') {
    // Tight high shell absorbing impacts with forearm/glove brace & recoil
    activeStanceFoot = 'left'
    const pulse = Math.sin(t * 7.5) * 0.04
    hipY = standHipY - 0.045 + pulse
    hipRotX = 0.06
    chestRotX = 0.16
    neckRotX = -0.04
    lKneeX = 0.5
    rKneeX = 0.54
    lShX = -1.48 + pulse
    lShY = 0.36
    lShZ = 0.32
    lElbX = -2.42
    rShX = -1.46 - pulse
    rShY = -0.36
    rShZ = -0.32
    rElbX = -2.44
  } else if (mode === 'roll_under') {
    // Smooth U-shaped duck/weave beneath a wide hook
    activeStanceFoot = 'left'
    const u = (t % 1.1) / 1.1
    const uCurve = Math.sin(u * Math.PI)
    const sweepX = Math.cos(u * Math.PI) * 0.14
    hipX = sweepX
    hipY = standHipY - uCurve * 0.22
    hipRotX = 0.02 + uCurve * 0.08
    chestRotX = 0.05 + uCurve * 0.24
    chestRotZ = -sweepX * 1.4
    neckRotX = -0.14 - uCurve * 0.14
    neckRotZ = sweepX * 1.2
    lKneeX = 0.38 + uCurve * 0.62
    rKneeX = 0.42 + uCurve * 0.54
    lShX = -1.32
    lElbX = -2.18
    rShX = -1.3
    rElbX = -2.2
  } else if (mode === 'pull_back') {
    // Leaning back/away from straight shots while keeping balance
    activeStanceFoot = 'right'
    const u = (t % 0.95) / 0.95
    const pull = coilCurve(u, 0.05, 0.7)
    hipZ = -pull * 0.14
    hipY = standHipY - pull * 0.04
    hipRotX = 0.02 - pull * 0.06
    chestRotX = 0.05 - pull * 0.22
    neckRotX = -0.14 + pull * 0.18
    lKneeX = 0.38 + pull * 0.22
    rKneeX = 0.42 + pull * 0.32
    rHeelLift = 0.08 + pull * 0.22
    lShX = -1.24 - pull * 0.14
    rShX = -1.22 - pull * 0.14
  } else if (mode === 'parry_deflect') {
    // Lead hand parry/deflection snapping across to redirect incoming strike
    activeStanceFoot = 'left'
    const u = (t % 0.85) / 0.85
    const parry = coilCurve(u, 0.08, 0.55)
    hipRotY = 0.34 + parry * 0.2
    chestRotY = -0.08 + parry * 0.22
    lShX = -1.05 - parry * 0.25
    lShY = 0.24 + parry * 0.45
    lShZ = 0.18 + parry * 0.28
    lElbX = -1.55 + parry * 0.45
    lWriZ = parry * 0.35
  } else if (mode === 'clinch_tie') {
    // Close-range collar/shoulder tie-up with tight stance
    activeStanceFoot = 'left'
    const grapple = Math.sin(t * 4.2) * 0.04
    hipZ = 0.12 + grapple
    hipY = standHipY - 0.05
    hipRotX = 0.08
    chestRotX = 0.18
    neckRotX = -0.08
    lKneeX = 0.48
    rKneeX = 0.5
    lShX = -1.52 + grapple
    lShY = 0.18
    lShZ = 0.35
    lElbX = -1.35
    rShX = -1.56 - grapple
    rShY = -0.18
    rShZ = -0.35
    rElbX = -1.35
  } else if (mode === 'taunt_wave') {
    // Confident chest-out wave-on beckoning opponent in
    activeStanceFoot = 'left'
    const wave = Math.sin(t * 8.5)
    hipRotY = 0.24
    chestRotX = -0.04
    chestRotY = -0.05
    neckRotX = -0.08
    lShX = -1.12
    lShY = 0.2
    lShZ = 0.22
    lElbX = -1.85
    rShX = -1.25 + wave * 0.22
    rShY = -0.35
    rShZ = -0.55 - Math.max(0, wave) * 0.25
    rElbX = -1.15 - wave * 0.35
  } else if (mode === 'touch_gloves') {
    // Fighter leans slightly forward extending lead glove for pre-bout touch
    activeStanceFoot = 'left'
    const reach = 0.5 + 0.5 * Math.sin(Math.min(1, (t % 1.4) / 0.7) * Math.PI)
    hipZ = reach * 0.12
    hipY = standHipY - reach * 0.03
    hipRotX = 0.05 * reach
    hipRotY = 0.25
    chestRotX = 0.1 * reach
    neckRotX = -0.1
    lKneeX = 0.38 + reach * 0.16
    rKneeX = 0.42 + reach * 0.12
    lShX = -1.35 - reach * 0.25
    lShY = 0.12
    lShZ = 0.1
    lElbX = -0.65 - reach * 0.35
    rShX = -1.15
    rElbX = -2.05
  } else if (mode === 'flex_biceps') {
    // Front double-bicep / chest-out showmanship flex before/after bout
    activeStanceFoot = 'left'
    const pulse = Math.sin(t * 3.4) * 0.04
    hipRotY = 0.04 + pulse
    chestRotX = -0.08 + pulse
    chestRotY = 0
    neckRotX = -0.12
    neckRotY = 0
    lKneeX = 0.32
    rKneeX = 0.34
    lShX = -1.38 + pulse
    lShY = 0.15
    lShZ = 1.15 + pulse
    lElbX = -2.15 - pulse * 0.5
    rShX = -1.38 + pulse
    rShY = -0.15
    rShZ = -1.15 - pulse
    rElbX = -2.15 - pulse * 0.5
  } else if (mode === 'victory_pose') {
    // Raised arms / chest-up celebration after winning
    activeStanceFoot = 'left'
    const pump = Math.sin(t * 4.5) * 0.08
    hipRotY = 0.08
    chestRotX = -0.14 + pump * 0.4
    neckRotX = -0.22
    lKneeX = 0.24
    rKneeX = 0.26
    lShX = -2.45 + pump
    lShY = 0.2
    lShZ = 0.55 + pump * 0.5
    lElbX = -0.65 - pump * 0.4
    rShX = -2.45 - pump
    rShY = -0.2
    rShZ = -0.55 - pump * 0.5
    rElbX = -0.65 + pump * 0.4
  }

  // 3. APPLY ROCKED STAGGER DYNAMICS (keeps stance/balance believable)
  if (staggerP > 0.001) {
    const phase = (1 - staggerP) * Math.PI * 5.5
    const wobble = Math.sin(phase) * staggerP * staggerDir
    hipY -= Math.abs(Math.sin(phase * 0.65)) * staggerP * 0.085
    hipRotZ += wobble * 0.14
    chestRotX += staggerP * 0.13
    chestRotZ -= wobble * 0.11
    neckRotX += staggerP * 0.18
    neckRotY += wobble * 0.24
    lElbX += staggerP * 0.22
    rElbX += staggerP * 0.22
  }

  // Exact flat-sole ankle angles
  const lAnkX = -(hipRotX + lHipX + lKneeX) + lHeelLift
  const rAnkX = -(hipRotX + rHipX + rKneeX) + rHeelLift

  // Unified smooth blend for hips, spine, clavicles, wrists, and legs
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

  // Arms: IK when striking, smooth lerp otherwise
  if (leftIkBlend > 0.005 && leftIkTargetLocal && leftIkPoleLocal) {
    b.leftShoulder.rotation.set(lShX, lShY, lShZ)
    b.leftElbow.rotation.set(lElbX, 0, 0)
    b.root.updateMatrixWorld(true)
    const defaultWorld = b.root.localToWorld(leftIkTargetLocal.clone())
    const finalTarget =
      leftIkUseWorldTarget && worldStrikeTarget
        ? mode === 'slip_hook' || mode === 'check_hook' || mode === 'body_hook'
          ? defaultWorld.lerp(worldStrikeTarget, Math.min(1, leftIkBlend * 1.15))
          : worldStrikeTarget.clone()
        : defaultWorld
    const poleWorld = b.root.localToWorld(leftIkPoleLocal.clone())
    solveArmPoleIK(
      b.leftShoulder,
      b.leftElbow,
      finalTarget,
      poleWorld,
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

  if (rightIkBlend > 0.005 && rightIkTargetLocal && rightIkPoleLocal) {
    b.rightShoulder.rotation.set(rShX, rShY, rShZ)
    b.rightElbow.rotation.set(rElbX, 0, 0)
    b.root.updateMatrixWorld(true)
    const defaultWorld = b.root.localToWorld(rightIkTargetLocal.clone())
    const finalTarget =
      rightIkUseWorldTarget && worldStrikeTarget ? worldStrikeTarget.clone() : defaultWorld
    const poleWorld = b.root.localToWorld(rightIkPoleLocal.clone())
    solveArmPoleIK(
      b.rightShoulder,
      b.rightElbow,
      finalTarget,
      poleWorld,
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
 * Realistic Crumple & Canvas Drop (`dropProgress` from 0 = standing to 1 = down on canvas).
 */
export function applyKnockdownFallPose(f: BoxerRig, dropProgress: number): void {
  const p = smoothstep(0, 1, Math.max(0, Math.min(1, dropProgress)))
  const standHipY = f.archetype.thighLen + f.archetype.shinLen + 0.015
  const buckle = smoothstep(0, 0.45, p)
  const tip = smoothstep(0.35, 1.0, p)

  f.lowerSpine.rotation.set(0.18 * buckle, 0, -0.14 * tip)
  f.leftClavicle.rotation.set(0, 0, 0)
  f.rightClavicle.rotation.set(0, 0, 0)
  f.leftWrist.rotation.set(0, 0, 0)
  f.rightWrist.rotation.set(0, 0, 0)

  f.hips.position.set(
    -0.14 * tip,
    THREE.MathUtils.lerp(standHipY, 0.14, p),
    -0.18 * buckle - 0.42 * tip
  )
  f.hips.rotation.set(
    THREE.MathUtils.lerp(0.02, -Math.PI * 0.44, tip),
    0.34 * (1 - tip * 0.75),
    -0.28 * tip
  )
  f.chest.rotation.set(
    THREE.MathUtils.lerp(0.05, 0.28, buckle) - 0.24 * tip,
    -0.16 * tip,
    0.18 * tip
  )
  f.neck.rotation.set(
    THREE.MathUtils.lerp(-0.14, 0.32, buckle) - 0.18 * tip,
    0.28 * tip,
    -0.15 * tip
  )

  // Arms drop/flail outward as balance goes
  f.leftShoulder.rotation.set(-1.2 + 0.95 * tip, 0.15, 0.22 + 0.75 * tip)
  f.leftElbow.rotation.set(-2.0 + 1.45 * tip, 0, 0)
  f.rightShoulder.rotation.set(-1.16 + 1.15 * tip, -0.15, -0.22 - 0.85 * tip)
  f.rightElbow.rotation.set(-2.1 + 1.55 * tip, 0, 0)

  // Legs buckle and fold naturally
  f.leftHip.rotation.set(-0.28 - 0.95 * buckle, -0.15, -0.16 * tip)
  f.leftKnee.rotation.set(0.38 + 1.45 * buckle, 0, 0)
  f.leftAnkle.rotation.set(0.25 * tip, 0, 0)

  f.rightHip.rotation.set(0.26 - 0.75 * buckle, 0.16, 0.22 * tip)
  f.rightKnee.rotation.set(0.42 + 1.25 * buckle, 0, 0)
  f.rightAnkle.rotation.set(0.32 * tip, 0, 0)
}

/**
 * 5-Stage Knockdown & Technical Stand-Up for `BoxerRig`.
 */
export function applyTechnicalStandUpPose(f: BoxerRig, kd: number) {
  const standHipY = f.archetype.thighLen + f.archetype.shinLen + 0.015
  f.lowerSpine.rotation.set(0, 0, 0)
  f.leftClavicle.rotation.set(0, 0, 0)
  f.rightClavicle.rotation.set(0, 0, 0)
  f.leftWrist.rotation.set(0, 0, 0)
  f.rightWrist.rotation.set(0, 0, 0)

  if (kd < 0.1) {
    const p = smoothstep(0.0, 0.1, kd)
    f.hips.position.set(0, THREE.MathUtils.lerp(standHipY, 0.62, p), -0.14 * p)
    f.hips.rotation.set(-0.22 * p, 0.36 * (1 - p * 0.5), 0.08 * p)
    f.chest.rotation.set(0.08 - 0.38 * p, -0.1 * (1 - p), 0)
    f.neck.rotation.set(-0.48 * p, 0.35 * p, 0)

    f.leftShoulder.rotation.set(-1.24 + 0.6 * p, 0.2, 0.22 + 0.35 * p)
    f.leftElbow.rotation.set(-1.98 + 0.9 * p, 0, 0)
    f.rightShoulder.rotation.set(-1.2 + 0.65 * p, -0.2, -0.22 - 0.4 * p)
    f.rightElbow.rotation.set(-2.14 + 1.0 * p, 0, 0)

    f.leftHip.rotation.set(-0.32 - 0.55 * p, -0.14, -0.07)
    f.leftKnee.rotation.set(0.44 + 0.85 * p, 0, 0)
    f.leftAnkle.rotation.set(-0.3 * p, 0, 0)
    f.rightHip.rotation.set(0.3 - 0.65 * p, 0.16, 0.08)
    f.rightKnee.rotation.set(0.48 + 0.8 * p, 0, 0)
    f.rightAnkle.rotation.set(-0.5 * p, 0, 0)
  } else if (kd < 0.26) {
    const raw = (kd - 0.1) / 0.16
    const p = smoothstep(0, 1, Math.min(1, raw * 1.15))
    const settle = raw > 0.78 ? Math.sin(((raw - 0.78) / 0.22) * Math.PI) * 0.025 : 0

    f.hips.position.set(
      0,
      THREE.MathUtils.lerp(0.62, 0.14, p) + settle,
      THREE.MathUtils.lerp(-0.14, -0.62, p)
    )
    f.hips.rotation.set(
      THREE.MathUtils.lerp(-0.22, -Math.PI * 0.46, p),
      0.18 * (1 - p),
      0.08 * (1 - p)
    )
    f.chest.rotation.set(THREE.MathUtils.lerp(-0.3, 0.06, p) - settle * 1.8, 0, 0)
    f.neck.rotation.set(
      THREE.MathUtils.lerp(-0.48, 0.14, p) - settle * 2.2,
      0.35 * (1 - p * 0.5),
      0
    )

    f.leftShoulder.rotation.set(
      THREE.MathUtils.lerp(-0.64, -0.15, p),
      0,
      THREE.MathUtils.lerp(0.57, 0.95, p)
    )
    f.leftElbow.rotation.set(THREE.MathUtils.lerp(-1.08, -0.35, p), 0, 0)
    f.rightShoulder.rotation.set(
      THREE.MathUtils.lerp(-0.55, -0.1, p),
      0,
      THREE.MathUtils.lerp(-0.62, -1.05, p)
    )
    f.rightElbow.rotation.set(THREE.MathUtils.lerp(-1.14, -0.3, p), 0, 0)

    f.leftHip.rotation.set(THREE.MathUtils.lerp(-0.87, -0.22, p), -0.15, -0.18)
    f.leftKnee.rotation.set(THREE.MathUtils.lerp(1.29, 0.38, p), 0, 0)
    f.leftAnkle.rotation.set(0.35 * p, 0, 0)
    f.rightHip.rotation.set(THREE.MathUtils.lerp(-0.35, -0.18, p), 0.15, 0.22)
    f.rightKnee.rotation.set(THREE.MathUtils.lerp(1.28, 0.32, p), 0, 0)
    f.rightAnkle.rotation.set(0.35 * p, 0, 0)
  } else if (kd < 0.46) {
    const p = smoothstep(0.26, 0.46, kd)
    f.hips.position.set(-0.08 * p, THREE.MathUtils.lerp(0.14, 0.21, p), -0.62)
    f.hips.rotation.set(
      THREE.MathUtils.lerp(-Math.PI * 0.46, -0.38, p),
      0.34 * p,
      -0.3 * p
    )
    f.chest.rotation.set(THREE.MathUtils.lerp(0.06, 0.24, p), -0.2 * p, 0.18 * p)
    f.neck.rotation.set(THREE.MathUtils.lerp(0.14, -0.16, p), 0.16 * (1 - p), 0)

    f.rightShoulder.rotation.set(
      THREE.MathUtils.lerp(-0.1, 0.66, p),
      -0.2 * p,
      THREE.MathUtils.lerp(-1.05, -0.42, p)
    )
    f.rightElbow.rotation.set(THREE.MathUtils.lerp(-0.3, -0.16, p), 0, 0)

    f.leftShoulder.rotation.set(
      THREE.MathUtils.lerp(-0.15, -1.24, p),
      0.22 * p,
      THREE.MathUtils.lerp(0.95, 0.22, p)
    )
    f.leftElbow.rotation.set(THREE.MathUtils.lerp(-0.35, -1.98, p), 0, 0)

    f.leftHip.rotation.set(THREE.MathUtils.lerp(-0.22, -1.42, p), -0.18, -0.1)
    f.leftKnee.rotation.set(THREE.MathUtils.lerp(0.38, 1.82, p), 0, 0)
    f.leftAnkle.rotation.set(THREE.MathUtils.lerp(0.35, -0.4, p), 0, 0)

    f.rightHip.rotation.set(
      THREE.MathUtils.lerp(-0.18, -0.72, p),
      0.28 * p,
      THREE.MathUtils.lerp(0.22, 0.52, p)
    )
    f.rightKnee.rotation.set(THREE.MathUtils.lerp(0.32, 1.42, p), 0, 0)
    f.rightAnkle.rotation.set(0.2 * (1 - p), 0, 0)
  } else if (kd < 0.74) {
    const p = smoothstep(0.46, 0.74, kd)
    f.hips.position.set(
      THREE.MathUtils.lerp(-0.08, 0, p),
      THREE.MathUtils.lerp(0.21, 0.56, p),
      THREE.MathUtils.lerp(-0.62, -0.28, p)
    )
    f.hips.rotation.set(
      THREE.MathUtils.lerp(-0.38, -0.2, p),
      THREE.MathUtils.lerp(0.34, 0.36, p),
      THREE.MathUtils.lerp(-0.3, 0, p)
    )
    f.chest.rotation.set(THREE.MathUtils.lerp(0.24, 0.26, p), -0.1, THREE.MathUtils.lerp(0.18, 0, p))
    f.neck.rotation.set(-0.2, -0.18, 0)

    f.rightShoulder.rotation.set(
      THREE.MathUtils.lerp(0.66, -0.88, p),
      -0.22,
      THREE.MathUtils.lerp(-0.42, -0.22, p)
    )
    f.rightElbow.rotation.set(THREE.MathUtils.lerp(-0.16, -1.75, p), 0, 0)
    f.leftShoulder.rotation.set(-1.24, 0.22, 0.22)
    f.leftElbow.rotation.set(-1.98, 0, 0)

    f.leftHip.rotation.set(THREE.MathUtils.lerp(-1.42, -0.82, p), -0.14, -0.07)
    f.leftKnee.rotation.set(THREE.MathUtils.lerp(1.82, 1.15, p), 0, 0)
    f.leftAnkle.rotation.set(THREE.MathUtils.lerp(-0.4, -0.32, p), 0, 0)

    f.rightHip.rotation.set(THREE.MathUtils.lerp(-0.72, 0.42, p), 0.16, 0.08)
    f.rightKnee.rotation.set(THREE.MathUtils.lerp(1.42, 0.76, p), 0, 0)
    f.rightAnkle.rotation.set(THREE.MathUtils.lerp(0, -0.85, p), 0, 0)
  } else {
    const p = smoothstep(0.74, 1.0, kd)
    f.hips.position.set(
      0,
      THREE.MathUtils.lerp(0.56, standHipY, p),
      THREE.MathUtils.lerp(-0.28, 0, p)
    )
    f.hips.rotation.set(THREE.MathUtils.lerp(-0.2, 0, p), 0.36, 0)
    f.chest.rotation.set(THREE.MathUtils.lerp(0.26, 0.08, p), -0.1, 0)
    f.neck.rotation.set(THREE.MathUtils.lerp(-0.2, -0.12, p), -0.22, 0)

    f.rightShoulder.rotation.set(THREE.MathUtils.lerp(-0.88, -1.2, p), -0.22, -0.22)
    f.rightElbow.rotation.set(THREE.MathUtils.lerp(-1.75, -2.14, p), 0, 0)
    f.leftShoulder.rotation.set(-1.24, 0.22, 0.22)
    f.leftElbow.rotation.set(-1.98, 0, 0)

    f.leftHip.rotation.set(THREE.MathUtils.lerp(-0.82, -0.32, p), -0.14, -0.07)
    f.leftKnee.rotation.set(THREE.MathUtils.lerp(1.15, 0.44, p), 0, 0)
    f.leftAnkle.rotation.set(THREE.MathUtils.lerp(-0.32, -0.12, p), 0, 0.02)

    f.rightHip.rotation.set(THREE.MathUtils.lerp(0.42, 0.3, p), 0.16, 0.08)
    f.rightKnee.rotation.set(THREE.MathUtils.lerp(0.76, 0.48, p), 0, 0)
    f.rightAnkle.rotation.set(THREE.MathUtils.lerp(-0.85, -0.68, p), 0, -0.03)
  }
}