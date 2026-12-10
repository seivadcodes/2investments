import * as THREE from 'three'
import { BoxerRig } from './types'

export interface FootPinState {
  worldPos: THREE.Vector3
  facingYaw: number
  plantedFoot: 'left' | 'right' | 'none'
  lockedFootWorldPos: THREE.Vector3
  hasLockedFoot: boolean
}

export function createFootPinState(floorY = 0.02): FootPinState {
  return {
    worldPos: new THREE.Vector3(0, floorY, 0),
    facingYaw: 0,
    plantedFoot: 'none',
    lockedFootWorldPos: new THREE.Vector3(),
    hasLockedFoot: false,
  }
}

/**
 * Exact Analytical Pole-Vector 2-Bone IK Solver (for Arms).
 * Eliminates arbitrary bone-roll twist and always bends the elbow cleanly
 * toward `worldPoleTarget`, blending smoothly from the joint's base pose.
 */
export function solveArmPoleIK(
  shoulder: THREE.Object3D,
  elbow: THREE.Object3D,
  worldTarget: THREE.Vector3,
  worldPoleTarget: THREE.Vector3,
  len1: number,
  len2: number,
  blend: number
) {
  if (blend <= 0.001 || !shoulder.parent) return
  shoulder.parent.updateMatrixWorld(true)

  const localTarget = shoulder.parent.worldToLocal(worldTarget.clone())
  const localPole = shoulder.parent.worldToLocal(worldPoleTarget.clone())

  const rootPos = shoulder.position
  const toTarget = localTarget.sub(rootPos)
  const rawDist = toTarget.length()
  if (rawDist < 0.0001) return

  const maxReach = (len1 + len2) * 0.992
  const minReach = Math.abs(len1 - len2) + 0.02
  const d = THREE.MathUtils.clamp(rawDist, minReach, maxReach)

  const targetDir = toTarget.clone().normalize()

  const cosAlpha = THREE.MathUtils.clamp(
    (len1 * len1 + d * d - len2 * len2) / (2 * len1 * d),
    -1,
    1
  )
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha))

  const cosBeta = THREE.MathUtils.clamp(
    (len1 * len1 + len2 * len2 - d * d) / (2 * len1 * len2),
    -1,
    1
  )
  const beta = Math.acos(cosBeta)

  const toPole = localPole.sub(rootPos)
  const bendDir = toPole.sub(targetDir.clone().multiplyScalar(toPole.dot(targetDir)))
  if (bendDir.lengthSq() < 1e-6) {
    bendDir.set(0, -1, 0)
  } else {
    bendDir.normalize()
  }

  const upperDir = targetDir
    .clone()
    .multiplyScalar(cosAlpha)
    .add(bendDir.clone().multiplyScalar(sinAlpha))
    .normalize()

  const yAxis = upperDir.clone().negate()
  const xAxis = new THREE.Vector3().crossVectors(upperDir, bendDir)
  if (xAxis.lengthSq() < 1e-6) {
    xAxis.set(1, 0, 0)
  } else {
    xAxis.normalize()
  }
  const zAxis = new THREE.Vector3().crossVectors(xAxis, yAxis).normalize()

  const rotMatrix = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis)
  const ikQuat = new THREE.Quaternion().setFromRotationMatrix(rotMatrix)

  shoulder.quaternion.slerp(ikQuat, blend)

  const targetElbowX = -(Math.PI - beta)
  elbow.rotation.x = THREE.MathUtils.lerp(elbow.rotation.x, targetElbowX, blend)
  elbow.rotation.y = THREE.MathUtils.lerp(elbow.rotation.y, 0, blend)
  elbow.rotation.z = THREE.MathUtils.lerp(elbow.rotation.z, 0, blend)
}

/**
 * General Two-Bone Limb IK Solver (used by the 90-second arena for kicks, knees, and elbows).
 */
export function solveTwoBoneLimbIK(
  rootJoint: THREE.Object3D,
  midJoint: THREE.Object3D,
  worldTarget: THREE.Vector3,
  len1: number,
  len2: number,
  bendSign: 1 | -1,
  blend: number,
  poleOffset = new THREE.Vector3(0, 0, 0)
) {
  if (blend <= 0.001 || !rootJoint.parent) return
  rootJoint.parent.updateMatrixWorld(true)

  const localTarget = rootJoint.parent.worldToLocal(worldTarget.clone())
  const toTarget = localTarget.sub(rootJoint.position)
  const rawDist = toTarget.length()
  if (rawDist < 0.0001) return

  const maxReach = (len1 + len2) * 0.985
  const minReach = Math.abs(len1 - len2) + 0.04
  const d = THREE.MathUtils.clamp(rawDist, minReach, maxReach)

  const alpha = Math.acos(
    THREE.MathUtils.clamp((len1 * len1 + d * d - len2 * len2) / (2 * len1 * d), -1, 1)
  )
  const beta = Math.acos(
    THREE.MathUtils.clamp((len1 * len1 + len2 * len2 - d * d) / (2 * len1 * len2), -1, 1)
  )
  const targetMidX = bendSign * (Math.PI - beta)

  const baseQuat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, -1, 0),
    toTarget.normalize()
  )
  const offsetQuat = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(-bendSign * alpha + poleOffset.x, poleOffset.y, poleOffset.z, 'XYZ')
  )

  rootJoint.quaternion.slerp(baseQuat.multiply(offsetQuat), blend)
  midJoint.rotation.x = THREE.MathUtils.lerp(midJoint.rotation.x, targetMidX, blend)
  midJoint.rotation.y = THREE.MathUtils.lerp(midJoint.rotation.y, 0, blend)
  midJoint.rotation.z = THREE.MathUtils.lerp(midJoint.rotation.z, 0, blend)
}

const _samplePt = new THREE.Vector3()
const _currentFootWorld = new THREE.Vector3()

/**
 * Full-Body World-Space Ground Contact Solver (for the 90-second fight arena).
 * Prevents heels, balls, toes, knees, hips, elbows, or head from sinking below `floorY`.
 */
export function enforceFloorContact(
  rig: BoxerRig,
  floorY: number,
  isGroundedMotion = false
) {
  rig.root.position.y = floorY
  rig.root.updateMatrixWorld(true)

  let lowestY = Infinity
  const check = (obj: THREE.Object3D, radiusOffset: number) => {
    obj.getWorldPosition(_samplePt)
    if (_samplePt.y - radiusOffset < lowestY) {
      lowestY = _samplePt.y - radiusOffset
    }
  }

  check(rig.leftHeel, 0.002)
  check(rig.leftBall, 0.002)
  check(rig.leftToe, 0.002)
  check(rig.rightHeel, 0.002)
  check(rig.rightBall, 0.002)
  check(rig.rightToe, 0.002)

  if (isGroundedMotion) {
    const ts = rig.archetype.torsoScale
    check(rig.hips, 0.13 * ts)
    check(rig.chest, 0.14 * ts)
    check(rig.headTop, 0.095)
    check(rig.leftKnee, 0.062)
    check(rig.rightKnee, 0.062)
    check(rig.leftElbow, 0.05)
    check(rig.rightElbow, 0.05)
    check(rig.leftFist, 0.068)
    check(rig.rightFist, 0.068)
  }

  if (Number.isFinite(lowestY)) {
    rig.root.position.y += floorY - lowestY
    rig.root.updateMatrixWorld(true)
  }
}

/**
 * World-Space Stance-Foot Pinning & Grounding Solver (for single-boxer locomotion testbed).
 * Locks the planted ball-of-foot in world space during strides/punches so footsteps never slide.
 */
export function pinStanceFootAndGround(
  rig: BoxerRig,
  stanceFoot: 'left' | 'right' | 'none',
  pinState: FootPinState,
  floorY = 0.02,
  arenaLimit = 3.1
) {
  rig.root.position.copy(pinState.worldPos)
  rig.root.rotation.y = pinState.facingYaw
  rig.root.updateMatrixWorld(true)

  if (stanceFoot === 'none') {
    pinState.hasLockedFoot = false
    pinState.plantedFoot = 'none'
  } else {
    const footObj = stanceFoot === 'left' ? rig.leftBall : rig.rightBall
    footObj.getWorldPosition(_currentFootWorld)

    if (!pinState.hasLockedFoot || pinState.plantedFoot !== stanceFoot) {
      pinState.plantedFoot = stanceFoot
      pinState.lockedFootWorldPos.copy(_currentFootWorld)
      pinState.hasLockedFoot = true
    } else {
      pinState.worldPos.x += pinState.lockedFootWorldPos.x - _currentFootWorld.x
      pinState.worldPos.z += pinState.lockedFootWorldPos.z - _currentFootWorld.z
    }

    const distFromCenter = Math.hypot(pinState.worldPos.x, pinState.worldPos.z)
    if (distFromCenter > arenaLimit) {
      const toCenterYaw = Math.atan2(-pinState.worldPos.x, -pinState.worldPos.z)
      let angleDiff = toCenterYaw - pinState.facingYaw
      while (angleDiff > Math.PI) angleDiff -= Math.PI * 2
      while (angleDiff < -Math.PI) angleDiff += Math.PI * 2
      pinState.facingYaw += angleDiff * 0.06
      rig.root.position.copy(pinState.worldPos)
      rig.root.rotation.y = pinState.facingYaw
      rig.root.updateMatrixWorld(true)
      footObj.getWorldPosition(pinState.lockedFootWorldPos)
    }
  }

  rig.root.position.copy(pinState.worldPos)
  rig.root.rotation.y = pinState.facingYaw
  rig.root.updateMatrixWorld(true)

  let lowestY = Infinity
  ;[
    rig.leftHeel,
    rig.leftBall,
    rig.leftToe,
    rig.rightHeel,
    rig.rightBall,
    rig.rightToe,
  ].forEach((obj) => {
    obj.getWorldPosition(_samplePt)
    if (_samplePt.y < lowestY) lowestY = _samplePt.y
  })

  if (Number.isFinite(lowestY)) {
    pinState.worldPos.y = floorY + (floorY - lowestY)
    rig.root.position.copy(pinState.worldPos)
    rig.root.updateMatrixWorld(true)
  }
}