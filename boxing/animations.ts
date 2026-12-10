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

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/**
 * Explosive cubic-snap punch envelope with impact shudder & disciplined retraction.
 */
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

/**
 * Pre-punch anticipation coil: compresses legs & loads hips right before launch.
 */
export function coilCurve(u: number, start: number, duration: number): number {
  if (u < start || u > start + duration) return 0
  const p = (u - start) / duration
  return Math.sin(p * Math.PI)
}

export function kineticPhase(u: number, delay: number, scale = 1): number {
  return ballisticPunchCurve(Math.max(0, (u - delay) * scale))
}

/**
 * Staggered Kinetic Chain Curve (used in the 90-second fight arena):
 * Delays start time from Ground (0.00) -> Hips (0.04) -> Ribs (0.08) -> Fist/Foot (0.11).
 */
export function chainCurve(u: number, delay = 0): number {
  if (u <= 0) return 0
  const start = 0.13 + delay
  if (u < start) return -0.14 * Math.sin((u / start) * Math.PI)
  if (u < 0.34) return Math.pow((u - start) / (0.34 - start), 0.38)
  if (u < 0.5) return 1.0
  return Math.max(0, 1 - Math.pow((u - 0.5) / 0.5, 1.3))
}

export function whiplashCurve(u: number, triggerPoint = 0.33): number {
  if (u < triggerPoint) return 0
  const p = (u - triggerPoint) / (1 - triggerPoint)
  return Math.sin(Math.min(1, p * 1.9) * Math.PI) * Math.exp(-p * 1.15)
}

const smoothLerp = (cur: number, target: number, alpha: number) =>
  THREE.MathUtils.lerp(cur, target, alpha)

/**
 * Proportion-Aware Single-Fighter Animation & Locomotion Controller.
 * Scales hip height and punch reach automatically from `rig.archetype`.
 */
export function applyBoxerPose(
  b: BoxerRig,
  t: number,
  mode: AnimState,
  blendRate: number,
  manual?: { enabled: boolean; joints: ManualJointParams }
): 'left' | 'right' | 'none' {
  const arch = b.archetype
  const standHipY = arch.thighLen + arch.shinLen + 0.035
  const armReach = arch.upperArmLen + arch.forearmLen
  const reachScale = armReach / 0.53
  const shoulderHeight = standHipY + 0.56

  const breath = Math.sin(t * 3.1) * 0.008
  const pendulum = Math.sin(t * 5.6)

  // 1. BASE ORTHODOX BOXING STANCE
  let hipX = 0
  let hipY = standHipY + Math.abs(pendulum) * 0.012
  let hipZ = 0
  let hipRotX = 0.02
  let hipRotY = 0.34
  let hipRotZ = 0

  let lSpineRotX = 0.03 + breath
  let lSpineRotY = -0.04
  let lSpineRotZ = 0

  let chestRotX = 0.05 + breath
  let chestRotY = -0.08
  let chestRotZ = 0

  let neckRotX = -0.14
  let neckRotY = -0.22
  let neckRotZ = 0

  let lClavY = 0.06, lClavZ = -0.04
  let lShX = -1.18 + pendulum * 0.025, lShY = 0.24, lShZ = 0.18
  let lElbX = -2.02
  let lWriX = 0.12, lWriY = -0.28, lWriZ = 0

  let rClavY = -0.06, rClavZ = 0.04
  let rShX = -1.16 - pendulum * 0.02, rShY = -0.22, rShZ = -0.18
  let rElbX = -2.22
  let rWriX = 0.12, rWriY = 0.28, rWriZ = 0

  // 2. BASE STANCE LEGS (positive heelLift = heel UP, toe DOWN)
  let lHipX = -0.28, lHipY = -0.08, lHipZ = -0.06
  let lKneeX = 0.38
  let lHeelLift = 0.0
  let lAnkY = 0.0, lAnkZ = 0.03

  let rHipX = 0.26, rHipY = 0.24, rHipZ = 0.07
  let rKneeX = 0.42
  let rHeelLift = 0.08
  let rAnkY = 0.0, rAnkZ = -0.04

  let activeStanceFoot: 'left' | 'right' | 'none' = 'none'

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
  } else if (mode === 'idle_guard') {
    const shift = Math.sin(t * 2.8)
    hipX = shift * 0.024
    hipZ = Math.cos(t * 2.8) * 0.015
    hipY = standHipY - 0.003 - Math.abs(shift) * 0.014
    lSpineRotZ = shift * 0.035
    chestRotZ = shift * 0.045
    chestRotY = -0.08 + Math.cos(t * 2.8) * 0.065
    neckRotZ = -shift * 0.08
    lKneeX = 0.38 + Math.max(0, -shift) * 0.14
    rKneeX = 0.42 + Math.max(0, shift) * 0.14
    rHeelLift = 0.06 + Math.max(0, -shift) * 0.08
    activeStanceFoot = 'none'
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

    const cycle = (t * 4.4) % (Math.PI * 2)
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

    lHipX = -0.02 + lCos * 0.36
    lKneeX = 0.1 + lLift * 0.72 + Math.max(0, -lCos) * 0.08
    lHeelLift = lLift > 0.05 ? -0.1 : Math.max(0, lCos) * 0.26

    rHipX = -0.02 + rCos * 0.36
    rKneeX = 0.1 + rLift * 0.72 + Math.max(0, -rCos) * 0.08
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

    const lAnkX = -(hipRotX + lHipX + lKneeX) + lHeelLift
    const rAnkX = -(hipRotX + rHipX + rKneeX) + rHeelLift

    b.hips.position.set(hipX, hipY, hipZ)
    b.hips.rotation.set(hipRotX, hipRotY, hipRotZ)
    b.lowerSpine.rotation.set(lSpineRotX, lSpineRotY, lSpineRotZ)
    b.chest.rotation.set(chestRotX, chestRotY, chestRotZ)
    b.neck.rotation.set(neckRotX, neckRotY, neckRotZ)
    b.leftClavicle.rotation.set(0, lClavY, lClavZ)
    b.rightClavicle.rotation.set(0, rClavY, rClavZ)
    b.leftWrist.rotation.set(lWriX, lWriY, lWriZ)
    b.rightWrist.rotation.set(rWriX, rWriY, rWriZ)

    b.leftShoulder.rotation.set(lShX, lShY, lShZ)
    b.leftElbow.rotation.set(lElbX, 0, 0)
    b.rightShoulder.rotation.set(-1.26, -0.28, -0.24)
    b.rightElbow.rotation.set(-2.28, 0, 0)

    b.leftHip.rotation.set(lHipX, lHipY, lHipZ)
    b.leftKnee.rotation.x = lKneeX
    b.leftAnkle.rotation.set(lAnkX, lAnkY, lAnkZ)
    b.rightHip.rotation.set(rHipX, rHipY, rHipZ)
    b.rightKnee.rotation.x = rKneeX
    b.rightAnkle.rotation.set(rAnkX, rAnkY, rAnkZ)

    if (fistSnap > 0.005) {
      b.root.updateMatrixWorld(true)
      const jabTarget = b.root.localToWorld(
        new THREE.Vector3(-0.04, shoulderHeight - 0.01, 0.8 * reachScale + drive * 0.24)
      )
      const jabPole = b.root.localToWorld(
        new THREE.Vector3(-0.36, standHipY + 0.03, 0.32 + drive * 0.2)
      )
      solveArmPoleIK(
        b.leftShoulder,
        b.leftElbow,
        jabTarget,
        jabPole,
        arch.upperArmLen,
        arch.forearmLen + 0.07,
        fistSnap
      )
    }
    return activeStanceFoot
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

    const lAnkX = -(hipRotX + lHipX + lKneeX) + lHeelLift
    const rAnkX = -(hipRotX + rHipX + rKneeX) + rHeelLift

    b.hips.position.set(hipX, hipY, hipZ)
    b.hips.rotation.set(hipRotX, hipRotY, hipRotZ)
    b.lowerSpine.rotation.set(lSpineRotX, lSpineRotY, lSpineRotZ)
    b.chest.rotation.set(chestRotX, chestRotY, chestRotZ)
    b.neck.rotation.set(neckRotX, neckRotY, neckRotZ)
    b.leftClavicle.rotation.set(0, lClavY, lClavZ)
    b.rightClavicle.rotation.set(0, rClavY, rClavZ)
    b.leftWrist.rotation.set(lWriX, lWriY, lWriZ)
    b.rightWrist.rotation.set(rWriX, rWriY, rWriZ)
    b.leftHip.rotation.set(lHipX, lHipY, lHipZ)
    b.leftKnee.rotation.x = lKneeX
    b.leftAnkle.rotation.set(lAnkX, lAnkY, lAnkZ)
    b.rightHip.rotation.set(rHipX, rHipY, rHipZ)
    b.rightKnee.rotation.x = rKneeX
    b.rightAnkle.rotation.set(rAnkX, rAnkY, rAnkZ)

    b.leftShoulder.rotation.set(-1.26, 0.32, 0.24)
    b.leftElbow.rotation.set(-2.28, 0, 0)
    b.rightShoulder.rotation.set(rShX, rShY, rShZ)
    b.rightElbow.rotation.set(rElbX, 0, 0)

    b.root.updateMatrixWorld(true)
    const targetZ = 0.8 * reachScale + hipZ
    const target = b.root.localToWorld(
      new THREE.Vector3(-0.01, shoulderHeight - 0.03, targetZ)
    )

    if (jab > 0.005) {
      const jabPole = b.root.localToWorld(new THREE.Vector3(-0.36, standHipY + 0.03, 0.3))
      solveArmPoleIK(
        b.leftShoulder,
        b.leftElbow,
        target,
        jabPole,
        arch.upperArmLen,
        arch.forearmLen + 0.07,
        jab
      )
    }

    if (crossFist > 0.005) {
      const crossPole = b.root.localToWorld(new THREE.Vector3(0.36, standHipY + 0.03, 0.34))
      solveArmPoleIK(
        b.rightShoulder,
        b.rightElbow,
        target,
        crossPole,
        arch.upperArmLen,
        arch.forearmLen + 0.07,
        crossFist
      )
    }
    return activeStanceFoot
  } else if (mode === 'strafe_left' || mode === 'strafe_right') {
    const dir = mode === 'strafe_left' ? -1 : 1
    const cycle = (t * 4.4) % (Math.PI * 2)
    const leadIsLeft = dir === -1

    if (cycle < Math.PI) {
      activeStanceFoot = leadIsLeft ? 'right' : 'left'
      const p = cycle / Math.PI
      const swing = Math.sin(p * Math.PI)
      const stepOut = -Math.cos(p * Math.PI)

      hipY = standHipY - 0.007 + swing * 0.014
      if (leadIsLeft) {
        lHipZ = -0.06 - (stepOut + 1) * 0.14
        lKneeX = 0.38 + swing * 0.34
        rHipZ = 0.07 + (stepOut + 1) * 0.11
      } else {
        rHipZ = 0.07 + (stepOut + 1) * 0.14
        rKneeX = 0.42 + swing * 0.34
        lHipZ = -0.06 - (stepOut + 1) * 0.11
      }
    } else {
      activeStanceFoot = leadIsLeft ? 'left' : 'right'
      const p = (cycle - Math.PI) / Math.PI
      const swing = Math.sin(p * Math.PI)
      const closeIn = Math.cos(p * Math.PI)

      hipY = standHipY - 0.007 + swing * 0.014
      if (leadIsLeft) {
        rHipZ = 0.07 + (closeIn + 1) * 0.12
        rKneeX = 0.42 + swing * 0.3
        lHipZ = -0.06 - (closeIn + 1) * 0.11
      } else {
        lHipZ = -0.06 - (closeIn + 1) * 0.12
        lKneeX = 0.38 + swing * 0.3
        rHipZ = 0.07 + (closeIn + 1) * 0.11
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

    const cycle = (t * 8.4) % (Math.PI * 2)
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

    const lAnkX = -(hipRotX + lHipX + lKneeX) + lHeelLift
    const rAnkX = -(hipRotX + rHipX + rKneeX) + rHeelLift

    b.hips.position.set(hipX, hipY, hipZ)
    b.hips.rotation.set(hipRotX, hipRotY, hipRotZ)
    b.lowerSpine.rotation.set(lSpineRotX, lSpineRotY, lSpineRotZ)
    b.chest.rotation.set(chestRotX, chestRotY, chestRotZ)
    b.neck.rotation.set(neckRotX, neckRotY, neckRotZ)
    b.leftClavicle.rotation.set(0, lClavY, lClavZ)
    b.rightClavicle.rotation.set(0, rClavY, rClavZ)
    b.leftWrist.rotation.set(lWriX, lWriY, lWriZ)
    b.rightWrist.rotation.set(rWriX, rWriY, rWriZ)

    b.leftShoulder.rotation.set(lShX, lShY, lShZ)
    b.leftElbow.rotation.set(lElbX, 0, 0)
    b.rightShoulder.rotation.set(-1.26, -0.3, -0.24)
    b.rightElbow.rotation.set(-2.3, 0, 0)

    b.leftHip.rotation.set(lHipX, lHipY, lHipZ)
    b.leftKnee.rotation.x = lKneeX
    b.leftAnkle.rotation.set(lAnkX, lAnkY, lAnkZ)
    b.rightHip.rotation.set(rHipX, rHipY, rHipZ)
    b.rightKnee.rotation.x = rKneeX
    b.rightAnkle.rotation.set(rAnkX, rAnkY, rAnkZ)

    if (hookTorso > 0.005) {
      b.root.updateMatrixWorld(true)
      const arcAngle = THREE.MathUtils.lerp(-1.05, 0.22, hookTorso)
      const arcRadius = 0.53 * reachScale
      const targetX = Math.sin(arcAngle) * arcRadius
      const targetZ = 0.1 + Math.cos(arcAngle) * arcRadius
      const targetY = THREE.MathUtils.lerp(
        shoulderHeight - 0.28,
        shoulderHeight - 0.1,
        hookTorso
      )

      const target = b.root.localToWorld(new THREE.Vector3(targetX, targetY, targetZ))
      const hookPole = b.root.localToWorld(
        new THREE.Vector3(-0.68 * reachScale, shoulderHeight - 0.1, 0.26)
      )
      solveArmPoleIK(
        b.leftShoulder,
        b.leftElbow,
        target,
        hookPole,
        arch.upperArmLen,
        arch.forearmLen + 0.05,
        hookTorso
      )
    }
    return activeStanceFoot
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
  b.leftShoulder.rotation.set(
    smoothLerp(b.leftShoulder.rotation.x, lShX, blendRate),
    smoothLerp(b.leftShoulder.rotation.y, lShY, blendRate),
    smoothLerp(b.leftShoulder.rotation.z, lShZ, blendRate)
  )
  b.leftElbow.rotation.x = smoothLerp(b.leftElbow.rotation.x, lElbX, blendRate)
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
  b.rightShoulder.rotation.set(
    smoothLerp(b.rightShoulder.rotation.x, rShX, blendRate),
    smoothLerp(b.rightShoulder.rotation.y, rShY, blendRate),
    smoothLerp(b.rightShoulder.rotation.z, rShZ, blendRate)
  )
  b.rightElbow.rotation.x = smoothLerp(b.rightElbow.rotation.x, rElbX, blendRate)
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

  return activeStanceFoot
}

/**
 * Resets all articulated joints on `BoxerRig` to a clean combat guard
 * for the 90-second 2-fighter arena before each frame's exchange overrides.
 */
export function applyCombatGuard(f: BoxerRig, bounce: number) {
  const standHipY = f.archetype.thighLen + f.archetype.shinLen + 0.015
  f.root.rotation.set(0, 0, 0)
  f.hips.position.set(0, standHipY + bounce, 0)
  f.hips.rotation.set(0, 0.36, 0)
  f.lowerSpine.rotation.set(0.03, -0.04, 0)
  f.chest.rotation.set(0.08, -0.1, 0)
  f.neck.rotation.set(-0.12, -0.22, 0)

  f.leftClavicle.rotation.set(0, 0.06, -0.04)
  f.leftShoulder.rotation.set(-1.24, 0.22, 0.22)
  f.leftElbow.rotation.set(-1.98, 0, 0)
  f.leftWrist.rotation.set(0.12, -0.28, 0)

  f.rightClavicle.rotation.set(0, -0.06, 0.04)
  f.rightShoulder.rotation.set(-1.2, -0.22, -0.22)
  f.rightElbow.rotation.set(-2.14, 0, 0)
  f.rightWrist.rotation.set(0.12, 0.28, 0)

  f.leftHip.rotation.set(-0.32, -0.14, -0.07)
  f.leftKnee.rotation.set(0.44, 0, 0)
  f.leftAnkle.rotation.set(-0.12, 0, 0.02)

  f.rightHip.rotation.set(0.3, 0.16, 0.08)
  f.rightKnee.rotation.set(0.48, 0, 0)
  f.rightAnkle.rotation.set(-0.68, 0, -0.03)
}

/**
 * 5-Stage Knockdown & Technical Stand-Up updated for the articulated `BoxerRig`
 * (`lowerSpine`, `clavicle`, `wrist`, and `leftAnkle`/`rightAnkle`).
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