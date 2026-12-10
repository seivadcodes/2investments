import * as THREE from 'three'
import { BoxerRig } from './types'

export interface FootPinState {
  worldPos: THREE.Vector3
  facingYaw: number
  plantedFoot: 'left' | 'right' | 'none'
  lockedFootWorldPos: THREE.Vector3
  hasLockedFoot: boolean
}

export function createFootPinState(
  floorY = 0.02,
  startX = 0,
  startZ = 0,
  startYaw = 0
): FootPinState {
  return {
    worldPos: new THREE.Vector3(startX, floorY, startZ),
    facingYaw: startYaw,
    plantedFoot: 'none',
    lockedFootWorldPos: new THREE.Vector3(),
    hasLockedFoot: false,
  }
}

// Scratch objects for zero-allocation IK
const _ikLocalTarget = new THREE.Vector3()
const _ikLocalPole = new THREE.Vector3()
const _ikToTarget = new THREE.Vector3()
const _ikTargetDir = new THREE.Vector3()
const _ikToPole = new THREE.Vector3()
const _ikBendDir = new THREE.Vector3()
const _ikUpperDir = new THREE.Vector3()
const _ikYAxis = new THREE.Vector3()
const _ikXAxis = new THREE.Vector3()
const _ikZAxis = new THREE.Vector3()
const _ikRotMat = new THREE.Matrix4()
const _ikQuat = new THREE.Quaternion()

/**
 * Twist-Stabilized Analytical Pole-Vector 2-Bone IK Solver (for Arms).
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

  _ikLocalTarget.copy(worldTarget)
  shoulder.parent.worldToLocal(_ikLocalTarget)

  _ikLocalPole.copy(worldPoleTarget)
  shoulder.parent.worldToLocal(_ikLocalPole)

  const rootPos = shoulder.position
  _ikToTarget.subVectors(_ikLocalTarget, rootPos)
  const rawDist = _ikToTarget.length()
  if (rawDist < 0.0001) return

  const maxReach = (len1 + len2) * 0.992
  const minReach = Math.abs(len1 - len2) + 0.02
  const d = THREE.MathUtils.clamp(rawDist, minReach, maxReach)

  _ikTargetDir.copy(_ikToTarget).divideScalar(rawDist)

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

  // Project pole onto plane perpendicular to targetDir with collinearity guard
  _ikToPole.subVectors(_ikLocalPole, rootPos)
  _ikBendDir
    .copy(_ikToPole)
    .addScaledVector(_ikTargetDir, -_ikToPole.dot(_ikTargetDir))

  if (_ikBendDir.lengthSq() < 1e-4) {
    // Fallback strictly downward/back to prevent 180-degree elbow flips on hooks/uppercuts
    _ikBendDir.set(0, -1, -0.25)
    _ikBendDir.addScaledVector(_ikTargetDir, -_ikBendDir.dot(_ikTargetDir))
  }
  _ikBendDir.normalize()

  _ikUpperDir
    .copy(_ikTargetDir)
    .multiplyScalar(cosAlpha)
    .addScaledVector(_ikBendDir, sinAlpha)
    .normalize()

  // Strictly orthonormal right-handed basis: -Y along upper arm, +Z bends back toward target
  _ikYAxis.copy(_ikUpperDir).negate()
  _ikXAxis.crossVectors(_ikUpperDir, _ikBendDir)
  if (_ikXAxis.lengthSq() < 1e-6) {
    _ikXAxis.set(1, 0, 0)
  } else {
    _ikXAxis.normalize()
  }
  _ikZAxis.crossVectors(_ikXAxis, _ikYAxis).normalize()

  _ikRotMat.makeBasis(_ikXAxis, _ikYAxis, _ikZAxis)
  _ikQuat.setFromRotationMatrix(_ikRotMat)

  shoulder.quaternion.slerp(_ikQuat, blend)

  // Strictly hinge elbow on X axis only (zero Y/Z forearm twist)
  const targetElbowX = -(Math.PI - beta)
  elbow.rotation.set(
    THREE.MathUtils.lerp(elbow.rotation.x, targetElbowX, blend),
    0,
    0
  )
}

/**
 * General Two-Bone Limb IK Solver.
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
 * Full-Body World-Space Ground Contact Solver (used during knockdowns).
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
 * Zero-Slide, Zero-Jitter World-Space Stance-Foot Pinning & Grounding Solver.
 */
export function pinStanceFootAndGround(
  rig: BoxerRig,
  stanceFoot: 'left' | 'right' | 'none',
  pinState: FootPinState,
  floorY = 0.02,
  arenaLimit = 3.4,
  desiredFacingYaw?: number,
  turnRate = 0.12
) {
  // 1. Smoothly pivot facingYaw BEFORE pinning so turns happen around the planted ball of foot
  if (desiredFacingYaw !== undefined) {
    let angleDiff = desiredFacingYaw - pinState.facingYaw
    while (angleDiff > Math.PI) angleDiff -= Math.PI * 2
    while (angleDiff < -Math.PI) angleDiff += Math.PI * 2
    pinState.facingYaw += angleDiff * turnRate
  }

  rig.root.position.copy(pinState.worldPos)
  rig.root.rotation.set(0, pinState.facingYaw, 0)
  rig.root.updateMatrixWorld(true)

  // 2. Pin planted ball-of-foot in world (X, Z) so translation comes strictly from real strides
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
  }

  // Soft boundary clamp only if physically hitting the cage fence
  const distFromCenter = Math.hypot(pinState.worldPos.x, pinState.worldPos.z)
  if (distFromCenter > arenaLimit) {
    const scale = arenaLimit / distFromCenter
    const newX = pinState.worldPos.x * scale
    const newZ = pinState.worldPos.z * scale
    pinState.lockedFootWorldPos.x += newX - pinState.worldPos.x
    pinState.lockedFootWorldPos.z += newZ - pinState.worldPos.z
    pinState.worldPos.x = newX
    pinState.worldPos.z = newZ
  }

  rig.root.position.copy(pinState.worldPos)
  rig.root.rotation.set(0, pinState.facingYaw, 0)
  rig.root.updateMatrixWorld(true)

  // 3. Delta-adjust Y cleanly to floorY (fixes the 60Hz vertical oscillation)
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
    pinState.worldPos.y += floorY - lowestY
    rig.root.position.y = pinState.worldPos.y
    rig.root.updateMatrixWorld(true)
  }
}