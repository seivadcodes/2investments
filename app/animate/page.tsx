'use client'

import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import { BoxerRig } from '../../boxing/types'
import { PARTICIPANTS } from '../../boxing/characters'
import { buildBoxer } from '../../boxing/buildBoxer'
import {
  createFootPinState,
  enforceFloorContact,
  FootPinState,
  pinStanceFootAndGround,
  solveArmPoleIK,
} from '../../boxing/ik'
import { applyBoxerPose, applyKnockdownFallPose } from '../../boxing/animations'
import {
  DirectorBot,
  ENV_ORDER,
  ENV_PRESETS,
  EnvPresetKey,
} from '../../boxing/directorBot'

const CANVAS_Y = 0.25
const FLOOR_SURFACE_Y = CANVAS_Y + 0.02
const ARENA_RADIUS = 4.5
const RING_WALK_LIMIT = 3.25

type StanceFoot = 'left' | 'right' | 'none'
type GizmoMode = 'rotate' | 'translate' | 'off'
type StrikeLimb = 'leftFist' | 'rightFist' | 'leftFoot' | 'rightFoot'

const MOVE_CATEGORIES = [
  'jab',
  'cross',
  'hook',
  'uppercut',
  'combo',
  'kick',
  'knee',
  'elbow',
  'dodge',
  'block',
  'hit_react',
  'knockdown',
  'taunt',
  'strike',
] as const

const ALL_STYLE_TAGS = [
  'snappy',
  'heavy',
  'power',
  'technical',
  'brawler',
  'flashy',
  'combo',
  'lead_side',
  'rear_side',
] as const

type BoneKey =
  | 'hips'
  | 'lowerSpine'
  | 'chest'
  | 'neck'
  | 'leftShoulder'
  | 'leftElbow'
  | 'rightShoulder'
  | 'rightElbow'
  | 'leftHip'
  | 'leftKnee'
  | 'leftAnkle'
  | 'rightHip'
  | 'rightKnee'
  | 'rightAnkle'

interface Vec3 {
  x: number
  y: number
  z: number
}

interface PoseData {
  hipPos: Vec3
  hips: Vec3
  lowerSpine: Vec3
  chest: Vec3
  neck: Vec3
  leftShoulder: Vec3
  leftElbowX: number
  rightShoulder: Vec3
  rightElbowX: number
  leftHip: Vec3
  leftKneeX: number
  leftAnkleX: number
  rightHip: Vec3
  rightKneeX: number
  rightAnkleX: number
}

interface Keyframe {
  id: string
  u: number
  stanceFoot: StanceFoot
  pose: PoseData
}

type JointGroupId =
  | 'hips'
  | 'spine'
  | 'leftArm'
  | 'rightArm'
  | 'leftLeg'
  | 'rightLeg'

const JOINT_GROUPS: { id: JointGroupId; label: string }[] = [
  { id: 'hips', label: 'Hips / Root' },
  { id: 'spine', label: 'Spine / Head' },
  { id: 'leftArm', label: 'Left Arm' },
  { id: 'rightArm', label: 'Right Arm' },
  { id: 'leftLeg', label: 'Left Leg' },
  { id: 'rightLeg', label: 'Right Leg' },
]

const BONE_TO_GROUP: Record<BoneKey, JointGroupId> = {
  hips: 'hips',
  lowerSpine: 'spine',
  chest: 'spine',
  neck: 'spine',
  leftShoulder: 'leftArm',
  leftElbow: 'leftArm',
  rightShoulder: 'rightArm',
  rightElbow: 'rightArm',
  leftHip: 'leftLeg',
  leftKnee: 'leftLeg',
  leftAnkle: 'leftLeg',
  rightHip: 'rightLeg',
  rightKnee: 'rightLeg',
  rightAnkle: 'rightLeg',
}

const round3 = (n: number) => Math.round(n * 1000) / 1000

function clonePose(p: PoseData): PoseData {
  return {
    hipPos: { ...p.hipPos },
    hips: { ...p.hips },
    lowerSpine: { ...p.lowerSpine },
    chest: { ...p.chest },
    neck: { ...p.neck },
    leftShoulder: { ...p.leftShoulder },
    leftElbowX: p.leftElbowX,
    rightShoulder: { ...p.rightShoulder },
    rightElbowX: p.rightElbowX,
    leftHip: { ...p.leftHip },
    leftKneeX: p.leftKneeX,
    leftAnkleX: p.leftAnkleX,
    rightHip: { ...p.rightHip },
    rightKneeX: p.rightKneeX,
    rightAnkleX: p.rightAnkleX,
  }
}

function defaultIdlePose(): PoseData {
  return {
    hipPos: { x: 0, y: 0.94, z: 0 },
    hips: { x: 0.04, y: -0.36, z: 0 },
    lowerSpine: { x: 0.04, y: 0.05, z: 0 },
    chest: { x: 0.06, y: 0.09, z: 0 },
    neck: { x: -0.14, y: 0.22, z: 0 },
    leftShoulder: { x: -0.92, y: 0.14, z: 0.11 },
    leftElbowX: -1.52,
    rightShoulder: { x: -0.76, y: -0.06, z: -0.11 },
    rightElbowX: -2.16,
    leftHip: { x: -0.32, y: -0.1, z: -0.09 },
    leftKneeX: 0.36,
    leftAnkleX: -0.08,
    rightHip: { x: 0.28, y: 0.22, z: 0.09 },
    rightKneeX: 0.44,
    rightAnkleX: -0.66,
  }
}

function samplePoseFromRig(rig: BoxerRig): PoseData {
  return {
    hipPos: {
      x: round3(rig.hips.position.x),
      y: round3(rig.hips.position.y),
      z: round3(rig.hips.position.z),
    },
    hips: {
      x: round3(rig.hips.rotation.x),
      y: round3(rig.hips.rotation.y),
      z: round3(rig.hips.rotation.z),
    },
    lowerSpine: {
      x: round3(rig.lowerSpine.rotation.x),
      y: round3(rig.lowerSpine.rotation.y),
      z: round3(rig.lowerSpine.rotation.z),
    },
    chest: {
      x: round3(rig.chest.rotation.x),
      y: round3(rig.chest.rotation.y),
      z: round3(rig.chest.rotation.z),
    },
    neck: {
      x: round3(rig.neck.rotation.x),
      y: round3(rig.neck.rotation.y),
      z: round3(rig.neck.rotation.z),
    },
    leftShoulder: {
      x: round3(rig.leftShoulder.rotation.x),
      y: round3(rig.leftShoulder.rotation.y),
      z: round3(rig.leftShoulder.rotation.z),
    },
    leftElbowX: round3(rig.leftElbow.rotation.x),
    rightShoulder: {
      x: round3(rig.rightShoulder.rotation.x),
      y: round3(rig.rightShoulder.rotation.y),
      z: round3(rig.rightShoulder.rotation.z),
    },
    rightElbowX: round3(rig.rightElbow.rotation.x),
    leftHip: {
      x: round3(rig.leftHip.rotation.x),
      y: round3(rig.leftHip.rotation.y),
      z: round3(rig.leftHip.rotation.z),
    },
    leftKneeX: round3(rig.leftKnee.rotation.x),
    leftAnkleX: round3(rig.leftAnkle.rotation.x),
    rightHip: {
      x: round3(rig.rightHip.rotation.x),
      y: round3(rig.rightHip.rotation.y),
      z: round3(rig.rightHip.rotation.z),
    },
    rightKneeX: round3(rig.rightKnee.rotation.x),
    rightAnkleX: round3(rig.rightAnkle.rotation.x),
  }
}

function clampHipToLegReach(p: PoseData, rig: BoxerRig | null, stanceFoot: StanceFoot): PoseData {
  if (!rig || stanceFoot === 'none') return p
  const maxLeg = (rig.archetype.thighLen + rig.archetype.shinLen) * 0.98
  const maxHoriz = maxLeg * 0.62

  const horizDist = Math.hypot(p.hipPos.x, p.hipPos.z)
  if (horizDist > maxHoriz) {
    const scale = maxHoriz / horizDist
    p.hipPos.x = round3(p.hipPos.x * scale)
    p.hipPos.z = round3(p.hipPos.z * scale)
  }

  const clampedHoriz = Math.hypot(p.hipPos.x, p.hipPos.z)
  const maxY = Math.sqrt(Math.max(0.15, maxLeg * maxLeg - clampedHoriz * clampedHoriz)) + 0.05
  p.hipPos.y = round3(Math.max(0.24, Math.min(maxY, p.hipPos.y)))
  return p
}

function applyPoseDataToRig(rig: BoxerRig, p: PoseData) {
  rig.hips.position.set(p.hipPos.x, p.hipPos.y, p.hipPos.z)
  rig.hips.rotation.set(p.hips.x, p.hips.y, p.hips.z)
  rig.lowerSpine.rotation.set(p.lowerSpine.x, p.lowerSpine.y, p.lowerSpine.z)
  rig.chest.rotation.set(p.chest.x, p.chest.y, p.chest.z)
  rig.neck.rotation.set(p.neck.x, p.neck.y, p.neck.z)

  rig.leftClavicle.rotation.set(0, 0, 0)
  rig.rightClavicle.rotation.set(0, 0, 0)
  rig.leftWrist.rotation.set(0, 0, 0)
  rig.rightWrist.rotation.set(0, 0, 0)

  rig.leftShoulder.rotation.set(p.leftShoulder.x, p.leftShoulder.y, p.leftShoulder.z)
  rig.leftElbow.rotation.set(p.leftElbowX, 0, 0)
  rig.rightShoulder.rotation.set(p.rightShoulder.x, p.rightShoulder.y, p.rightShoulder.z)
  rig.rightElbow.rotation.set(p.rightElbowX, 0, 0)

  rig.leftHip.rotation.set(p.leftHip.x, p.leftHip.y, p.leftHip.z)
  rig.leftKnee.rotation.set(p.leftKneeX, 0, 0)
  rig.leftAnkle.rotation.set(p.leftAnkleX, 0, 0)

  rig.rightHip.rotation.set(p.rightHip.x, p.rightHip.y, p.rightHip.z)
  rig.rightKnee.rotation.set(p.rightKneeX, 0, 0)
  rig.rightAnkle.rotation.set(p.rightAnkleX, 0, 0)
}

function solveLegPoleIK(
  hip: THREE.Object3D,
  knee: THREE.Object3D,
  worldAnkleTarget: THREE.Vector3,
  worldKneePoleTarget: THREE.Vector3,
  len1: number,
  len2: number
) {
  if (!hip.parent) return
  hip.parent.updateMatrixWorld(true)

  const localTarget = hip.parent.worldToLocal(worldAnkleTarget.clone())
  const localPole = hip.parent.worldToLocal(worldKneePoleTarget.clone())

  const rootPos = hip.position
  const toTarget = localTarget.sub(rootPos)
  const rawDist = toTarget.length()
  if (rawDist < 0.0001) return

  const maxReach = (len1 + len2) * 0.992
  const minReach = Math.abs(len1 - len2) + 0.02
  const d = THREE.MathUtils.clamp(rawDist, minReach, maxReach)
  const targetDir = toTarget.divideScalar(rawDist)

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
  const bendDir = toPole.addScaledVector(targetDir, -toPole.dot(targetDir))
  if (bendDir.lengthSq() < 1e-4) {
    bendDir.set(0, 0, 1)
    bendDir.addScaledVector(targetDir, -bendDir.dot(targetDir))
  }
  bendDir.normalize()

  const upperDir = targetDir
    .clone()
    .multiplyScalar(cosAlpha)
    .addScaledVector(bendDir, sinAlpha)
    .normalize()

  const yAxis = upperDir.clone().negate()
  const xAxis = new THREE.Vector3().crossVectors(bendDir, upperDir)
  if (xAxis.lengthSq() < 1e-6) {
    xAxis.set(1, 0, 0)
  } else {
    xAxis.normalize()
  }
  const zAxis = new THREE.Vector3().crossVectors(xAxis, yAxis).normalize()

  const rotMat = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis)
  hip.quaternion.setFromRotationMatrix(rotMat)
  knee.rotation.set(Math.PI - beta, 0, 0)
}

function solveExactAnkleX(knee: THREE.Object3D, targetWorldPitch = 0): number {
  knee.updateMatrixWorld(true)
  const q = new THREE.Quaternion()
  knee.getWorldQuaternion(q)

  const kneeYWorld = new THREE.Vector3(0, 1, 0).applyQuaternion(q)
  const kneeZWorld = new THREE.Vector3(0, 0, 1).applyQuaternion(q)

  const A = kneeZWorld.y
  const B = -kneeYWorld.y
  const R = Math.hypot(A, B)
  if (R < 1e-5) return 0

  const sinTarget = THREE.MathUtils.clamp(Math.sin(targetWorldPitch), -R * 0.99, R * 0.99)
  const phi = Math.atan2(B, A)
  const ax = phi + Math.acos(sinTarget / R)
  const wrapped = Math.atan2(Math.sin(ax), Math.cos(ax))
  return round3(THREE.MathUtils.clamp(wrapped, -1.1, 0.9))
}

function solveLocalEulerToward(
  bone: THREE.Object3D,
  restChildPos: THREE.Vector3,
  targetWorldDir: THREE.Vector3
): Vec3 {
  const parent = bone.parent
  if (!parent || restChildPos.lengthSq() < 1e-6 || targetWorldDir.lengthSq() < 1e-6) {
    return { x: 0, y: 0, z: 0 }
  }
  const parentWorldQuat = new THREE.Quaternion()
  parent.getWorldQuaternion(parentWorldQuat)

  const localRestDir = restChildPos.clone().normalize()
  const localTargetDir = targetWorldDir
    .clone()
    .normalize()
    .applyQuaternion(parentWorldQuat.clone().invert())
    .normalize()

  const q = new THREE.Quaternion().setFromUnitVectors(localRestDir, localTargetDir)
  const e = new THREE.Euler().setFromQuaternion(q, 'XYZ')
  return { x: round3(e.x), y: round3(e.y), z: round3(e.z) }
}

function autoClassifyMove(
  fileName: string,
  durationSec: number,
  strikeLimb: StrikeLimb,
  keyframes: Keyframe[]
): { category: string; tags: string[] } {
  const lower = fileName.toLowerCase()
  const tags = new Set<string>()

  const isExplicitKick = /kick|roundhouse|sweep|knee/.test(lower)
  const isExplicitPunch = /punch|fist|jab|cross|hook|uppercut|box|fight/.test(lower)
  const isAcrobatic = /flip|cartwheel|backflip|somersault|tornado|spin/.test(lower)

  let category =
    strikeLimb.includes('Foot') && !isExplicitPunch
      ? 'kick'
      : durationSec > 1.8
        ? 'combo'
        : 'strike'

  if (/jab/.test(lower)) category = 'jab'
  else if (/cross|straight/.test(lower)) category = 'cross'
  else if (/hook/.test(lower)) category = 'hook'
  else if (/uppercut/.test(lower)) category = 'uppercut'
  else if (/combo|fight|flurry/.test(lower) || durationSec > 1.8) category = 'combo'
  else if (isExplicitKick) category = /knee/.test(lower) ? 'knee' : 'kick'
  else if (/elbow/.test(lower)) category = 'elbow'
  else if (/dodge|slip|duck|weave|evade/.test(lower)) category = 'dodge'
  else if (/block|parry/.test(lower)) category = 'block'
  else if (/knockdown|fall|ko|death/.test(lower)) category = 'knockdown'
  else if (/hit|react|hurt|stagger/.test(lower)) category = 'hit_react'
  else if (/taunt|victory|idle/.test(lower)) category = 'taunt'
  else if (isAcrobatic) category = 'dodge'

  if (category === 'combo') tags.add('combo')
  if (durationSec <= 0.65) tags.add('snappy')
  else if (durationSec >= 1.1 && category !== 'combo') tags.add('heavy')

  const maxHipTwist = Math.max(...keyframes.map((k) => Math.abs(k.pose.hips.y)))
  if (maxHipTwist > 0.75) tags.add('power')
  else tags.add('technical')

  if (isAcrobatic || /flying|jump/.test(lower)) tags.add('flashy')
  if (/brawl|haymaker|wild|street|fight/.test(lower)) tags.add('brawler')
  if (strikeLimb.startsWith('left')) tags.add('lead_side')
  else tags.add('rear_side')

  return { category, tags: Array.from(tags) }
}

async function importMixamoFbxToKeyframes(
  file: File,
  rig: BoxerRig,
  maxTravelM = 1.65
): Promise<{
  durationSec: number
  keyframes: Keyframe[]
  impactU: number
  strikeLimb: StrikeLimb
  category: string
  tags: string[]
}> {
  const buffer = await file.arrayBuffer()
  const fbx = new FBXLoader().parse(buffer, '')
  const clip = fbx.animations[0]
  if (!clip) {
    throw new Error('No animation clip found inside this FBX file.')
  }

  const allNodes: THREE.Object3D[] = []
  fbx.traverse((obj) => allNodes.push(obj))

  const getWorldPos = (boneName: string): THREE.Vector3 | null => {
    const pattern = new RegExp(`(?:^|:|mixamorig\\d*)${boneName}$`)
    const node = allNodes.find((o) => pattern.test(o.name))
    if (!node) return null
    const v = new THREE.Vector3()
    node.getWorldPosition(v)
    return v
  }

  const prevRootPos = rig.root.position.clone()
  const prevRootRot = rig.root.rotation.clone()
  rig.root.position.set(0, 0, 0)
  rig.root.rotation.set(0, 0, 0)

  const mixer = new THREE.AnimationMixer(fbx)
  const action = mixer.clipAction(clip)
  action.setLoop(THREE.LoopOnce, 1)
  action.clampWhenFinished = true
  action.play()

  mixer.setTime(0)
  fbx.updateMatrixWorld(true)

  const mHips0 = getWorldPos('Hips') ?? new THREE.Vector3(0, 94, 0)
  const mLUpleg0 = getWorldPos('LeftUpLeg') ?? new THREE.Vector3(10, 90, 0)
  const mRUpleg0 = getWorldPos('RightUpLeg') ?? new THREE.Vector3(-10, 90, 0)
  const mLFoot0 = getWorldPos('LeftFoot') ?? new THREE.Vector3(10, 5, 0)
  const mRFoot0 = getWorldPos('RightFoot') ?? new THREE.Vector3(-10, 5, 0)
  const mLToe0 = getWorldPos('LeftToeBase')
  const mRToe0 = getWorldPos('RightToeBase')

  const mFloorY = Math.min(
    mLFoot0.y,
    mRFoot0.y,
    mLToe0 ? mLToe0.y : Infinity,
    mRToe0 ? mRToe0.y : Infinity
  )
  const mixamoHipH = Math.max(0.01, mHips0.y - mFloorY)
  const boxerHipH = rig.archetype.thighLen + rig.archetype.shinLen
  const scale = boxerHipH / mixamoHipH

  const right0 = mRUpleg0.clone().sub(mLUpleg0)
  right0.y = 0
  if (right0.lengthSq() < 1e-6) right0.set(-1, 0, 0)
  right0.normalize()
  const fwd0 = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), right0).normalize()
  const yaw0 = Math.atan2(fwd0.x, fwd0.z)
  const cosY = Math.cos(-yaw0)
  const sinY = Math.sin(-yaw0)

  const toRigSpace = (v: THREE.Vector3): THREE.Vector3 => {
    const dx = v.x - mHips0.x
    const dy = v.y - mFloorY
    const dz = v.z - mHips0.z
    const alignedX = dx * cosY + dz * sinY
    const alignedZ = -dx * sinY + dz * cosY
    return new THREE.Vector3(-alignedX * scale, dy * scale, alignedZ * scale)
  }

  const calcFootSlope = (ankle: THREE.Vector3 | null, toe: THREE.Vector3 | null) => {
    if (!ankle || !toe) return -0.45
    const a = toRigSpace(ankle)
    const t = toRigSpace(toe)
    const d = t.sub(a)
    return Math.atan2(d.y, Math.max(0.02, Math.hypot(d.x, d.z)))
  }
  const restLeftAnkleY = toRigSpace(mLFoot0).y
  const restRightAnkleY = toRigSpace(mRFoot0).y
  const restLeftFootSlope = calcFootSlope(mLFoot0, mLToe0)
  const restRightFootSlope = calcFootSlope(mRFoot0, mRToe0)

  const boxerUpperArm = rig.archetype.upperArmLen
  const boxerForeArm = Math.max(0.05, rig.archetype.forearmLen - 0.04)
  const boxerArmReach = boxerUpperArm + boxerForeArm

  const boxerThigh = rig.archetype.thighLen
  const boxerShin = Math.max(0.05, rig.archetype.shinLen - 0.032)
  const boxerLegReach = boxerThigh + boxerShin

  const sampleCount = Math.min(48, Math.max(14, Math.round(clip.duration * 18)))
  const keyframes: Keyframe[] = []

  const leftFootPts: THREE.Vector3[] = []
  const rightFootPts: THREE.Vector3[] = []
  const limbStrikeScores: Record<StrikeLimb, number[]> = {
    leftFist: [],
    rightFist: [],
    leftFoot: [],
    rightFoot: [],
  }

  for (let i = 0; i < sampleCount; i++) {
    const u = round3(i / (sampleCount - 1))
    const sampleTime = Math.min(clip.duration * 0.9999, u * clip.duration)
    mixer.setTime(sampleTime)
    fbx.updateMatrixWorld(true)

    const p = defaultIdlePose()

    const rHips = getWorldPos('Hips')
    const rSpine = getWorldPos('Spine')
    const rChest = getWorldPos('Spine2') ?? getWorldPos('Spine1') ?? rSpine
    const rNeck = getWorldPos('Neck')
    const rHead = getWorldPos('Head')
    const rHeadTop = getWorldPos('HeadTop_End')

    const rLArm = getWorldPos('LeftArm')
    const rLFore = getWorldPos('LeftForeArm')
    const rLHand = getWorldPos('LeftHand')

    const rRArm = getWorldPos('RightArm')
    const rRFore = getWorldPos('RightForeArm')
    const rRHand = getWorldPos('RightHand')

    const rLUpLeg = getWorldPos('LeftUpLeg')
    const rLLeg = getWorldPos('LeftLeg')
    const rLFoot = getWorldPos('LeftFoot')
    const rLToe = getWorldPos('LeftToeBase')

    const rRUpLeg = getWorldPos('RightUpLeg')
    const rRLeg = getWorldPos('RightLeg')
    const rRFoot = getWorldPos('RightFoot')
    const rRToe = getWorldPos('RightToeBase')

    const hips = rHips ? toRigSpace(rHips) : new THREE.Vector3(0, 0.88, 0)
    const spine = rSpine ? toRigSpace(rSpine) : hips.clone().add(new THREE.Vector3(0, 0.1, 0))
    const chest = rChest ? toRigSpace(rChest) : spine.clone().add(new THREE.Vector3(0, 0.18, 0))
    const neck = rNeck ? toRigSpace(rNeck) : chest.clone().add(new THREE.Vector3(0, 0.28, 0))
    const head = rHead ? toRigSpace(rHead) : neck.clone().add(new THREE.Vector3(0, 0.1, 0.04))
    const headTop = rHeadTop
      ? toRigSpace(rHeadTop)
      : head.clone().add(new THREE.Vector3(0, 0.22, -0.02))

    p.hipPos = {
      x: round3(hips.x),
      y: round3(Math.max(0.24, hips.y)),
      z: round3(hips.z),
    }

    let pelvisRight = new THREE.Vector3(1, 0, 0)
    if (rLUpLeg && rRUpLeg) {
      const lHipPos = toRigSpace(rLUpLeg)
      const rHipPos = toRigSpace(rRUpLeg)
      pelvisRight = rHipPos.clone().sub(lHipPos).normalize()
      const torsoUpRaw = chest.clone().sub(hips).normalize()
      const pelvisForward = new THREE.Vector3().crossVectors(pelvisRight, torsoUpRaw).normalize()
      const pelvisUp = new THREE.Vector3().crossVectors(pelvisForward, pelvisRight).normalize()
      const basis = new THREE.Matrix4().makeBasis(pelvisRight, pelvisUp, pelvisForward)
      const hipEuler = new THREE.Euler().setFromRotationMatrix(basis, 'XYZ')
      p.hips = {
        x: round3(hipEuler.x),
        y: round3(hipEuler.y),
        z: round3(hipEuler.z),
      }
    } else {
      p.hips = { x: 0, y: 0, z: 0 }
    }

    applyPoseDataToRig(rig, {
      ...p,
      lowerSpine: { x: 0, y: 0, z: 0 },
      chest: { x: 0, y: 0, z: 0 },
      neck: { x: 0, y: 0, z: 0 },
      leftShoulder: { x: 0, y: 0, z: 0 },
      leftElbowX: 0,
      rightShoulder: { x: 0, y: 0, z: 0 },
      rightElbowX: 0,
      leftHip: { x: 0, y: 0, z: 0 },
      leftKneeX: 0,
      leftAnkleX: 0,
      rightHip: { x: 0, y: 0, z: 0 },
      rightKneeX: 0,
      rightAnkleX: 0,
    })
    rig.root.updateMatrixWorld(true)

    const upperBend = solveLocalEulerToward(
      rig.lowerSpine,
      rig.chest.position,
      neck.clone().sub(chest)
    )
    let shoulderTwistY = 0
    if (rLArm && rRArm) {
      const shoulderRight = toRigSpace(rRArm).sub(toRigSpace(rLArm))
      shoulderRight.y = 0
      const pelvFlat = pelvisRight.clone()
      pelvFlat.y = 0
      if (shoulderRight.lengthSq() > 1e-5 && pelvFlat.lengthSq() > 1e-5) {
        shoulderRight.normalize()
        pelvFlat.normalize()
        const crossY = new THREE.Vector3().crossVectors(pelvFlat, shoulderRight).y
        const dot = THREE.MathUtils.clamp(pelvFlat.dot(shoulderRight), -1, 1)
        shoulderTwistY = Math.atan2(crossY, dot)
      }
    }

    p.lowerSpine = {
      x: round3(upperBend.x * 0.45),
      y: round3(shoulderTwistY * 0.35),
      z: round3(upperBend.z * 0.45),
    }
    rig.lowerSpine.rotation.set(p.lowerSpine.x, p.lowerSpine.y, p.lowerSpine.z)
    rig.root.updateMatrixWorld(true)

    p.chest = {
      x: round3(upperBend.x * 0.55),
      y: round3(shoulderTwistY * 0.65),
      z: round3(upperBend.z * 0.55),
    }
    rig.chest.rotation.set(p.chest.x, p.chest.y, p.chest.z)
    rig.root.updateMatrixWorld(true)

    const headUpVec = headTop.clone().sub(head)
    p.neck = solveLocalEulerToward(
      rig.neck,
      new THREE.Vector3(0, 0.305, 0),
      headUpVec.lengthSq() > 1e-5 ? headUpVec : new THREE.Vector3(0, 1, 0)
    )
    rig.neck.rotation.set(p.neck.x, p.neck.y, p.neck.z)
    rig.root.updateMatrixWorld(true)

    if (rLArm && rLFore && rLHand) {
      const mSh = toRigSpace(rLArm)
      const mEl = toRigSpace(rLFore)
      const mWr = toRigSpace(rLHand)
      const mReach = Math.max(0.01, mEl.distanceTo(mSh) + mWr.distanceTo(mEl))
      const armScale = boxerArmReach / mReach

      const rigShWorld = new THREE.Vector3()
      rig.leftShoulder.getWorldPosition(rigShWorld)
      const targetW = rigShWorld.clone().add(mWr.clone().sub(mSh).multiplyScalar(armScale))
      const poleW = rigShWorld.clone().add(mEl.clone().sub(mSh).multiplyScalar(armScale))

      solveArmPoleIK(rig.leftShoulder, rig.leftElbow, targetW, poleW, boxerUpperArm, boxerForeArm, 1)
      p.leftShoulder = {
        x: round3(rig.leftShoulder.rotation.x),
        y: round3(rig.leftShoulder.rotation.y),
        z: round3(rig.leftShoulder.rotation.z),
      }
      p.leftElbowX = round3(rig.leftElbow.rotation.x)
      limbStrikeScores.leftFist.push(mWr.distanceTo(chest))
    } else {
      limbStrikeScores.leftFist.push(0)
    }

    if (rRArm && rRFore && rRHand) {
      const mSh = toRigSpace(rRArm)
      const mEl = toRigSpace(rRFore)
      const mWr = toRigSpace(rRHand)
      const mReach = Math.max(0.01, mEl.distanceTo(mSh) + mWr.distanceTo(mEl))
      const armScale = boxerArmReach / mReach

      const rigShWorld = new THREE.Vector3()
      rig.rightShoulder.getWorldPosition(rigShWorld)
      const targetW = rigShWorld.clone().add(mWr.clone().sub(mSh).multiplyScalar(armScale))
      const poleW = rigShWorld.clone().add(mEl.clone().sub(mSh).multiplyScalar(armScale))

      solveArmPoleIK(rig.rightShoulder, rig.rightElbow, targetW, poleW, boxerUpperArm, boxerForeArm, 1)
      p.rightShoulder = {
        x: round3(rig.rightShoulder.rotation.x),
        y: round3(rig.rightShoulder.rotation.y),
        z: round3(rig.rightShoulder.rotation.z),
      }
      p.rightElbowX = round3(rig.rightElbow.rotation.x)
      limbStrikeScores.rightFist.push(mWr.distanceTo(chest))
    } else {
      limbStrikeScores.rightFist.push(0)
    }

    let lAnkleRigY = restLeftAnkleY
    if (rLUpLeg && rLLeg && rLFoot) {
      const mHp = toRigSpace(rLUpLeg)
      const mKn = toRigSpace(rLLeg)
      const mAn = toRigSpace(rLFoot)
      lAnkleRigY = mAn.y
      leftFootPts.push(mAn.clone())
      limbStrikeScores.leftFoot.push(mAn.distanceTo(hips) + Math.max(0, mAn.y - 0.35) * 0.6)

      const mReach = Math.max(0.01, mKn.distanceTo(mHp) + mAn.distanceTo(mKn))
      const legScale = boxerLegReach / mReach

      const rigHpWorld = new THREE.Vector3()
      rig.leftHip.getWorldPosition(rigHpWorld)
      const ankleTargetW = rigHpWorld.clone().add(mAn.clone().sub(mHp).multiplyScalar(legScale))
      const kneePoleW = rigHpWorld.clone().add(mKn.clone().sub(mHp).multiplyScalar(legScale))

      solveLegPoleIK(rig.leftHip, rig.leftKnee, ankleTargetW, kneePoleW, boxerThigh, boxerShin)
      rig.root.updateMatrixWorld(true)

      p.leftHip = {
        x: round3(rig.leftHip.rotation.x),
        y: round3(rig.leftHip.rotation.y),
        z: round3(rig.leftHip.rotation.z),
      }
      p.leftKneeX = round3(rig.leftKnee.rotation.x)

      const lift = Math.max(0, mAn.y - restLeftAnkleY)
      const liftBlend = THREE.MathUtils.smoothstep(lift, 0.025, 0.12)
      const desiredPitch = (calcFootSlope(rLFoot, rLToe) - restLeftFootSlope) * liftBlend
      p.leftAnkleX = solveExactAnkleX(rig.leftKnee, desiredPitch)
    } else {
      leftFootPts.push(new THREE.Vector3())
      limbStrikeScores.leftFoot.push(0)
    }

    let rAnkleRigY = restRightAnkleY
    if (rRUpLeg && rRLeg && rRFoot) {
      const mHp = toRigSpace(rRUpLeg)
      const mKn = toRigSpace(rRLeg)
      const mAn = toRigSpace(rRFoot)
      rAnkleRigY = mAn.y
      rightFootPts.push(mAn.clone())
      limbStrikeScores.rightFoot.push(mAn.distanceTo(hips) + Math.max(0, mAn.y - 0.35) * 0.6)

      const mReach = Math.max(0.01, mKn.distanceTo(mHp) + mAn.distanceTo(mKn))
      const legScale = boxerLegReach / mReach

      const rigHpWorld = new THREE.Vector3()
      rig.rightHip.getWorldPosition(rigHpWorld)
      const ankleTargetW = rigHpWorld.clone().add(mAn.clone().sub(mHp).multiplyScalar(legScale))
      const kneePoleW = rigHpWorld.clone().add(mKn.clone().sub(mHp).multiplyScalar(legScale))

      solveLegPoleIK(rig.rightHip, rig.rightKnee, ankleTargetW, kneePoleW, boxerThigh, boxerShin)
      rig.root.updateMatrixWorld(true)

      p.rightHip = {
        x: round3(rig.rightHip.rotation.x),
        y: round3(rig.rightHip.rotation.y),
        z: round3(rig.rightHip.rotation.z),
      }
      p.rightKneeX = round3(rig.rightKnee.rotation.x)

      const lift = Math.max(0, mAn.y - restRightAnkleY)
      const liftBlend = THREE.MathUtils.smoothstep(lift, 0.025, 0.12)
      const desiredPitch = (calcFootSlope(rRFoot, rRToe) - restRightFootSlope) * liftBlend
      p.rightAnkleX = solveExactAnkleX(rig.rightKnee, desiredPitch)
    } else {
      rightFootPts.push(new THREE.Vector3())
      limbStrikeScores.rightFoot.push(0)
    }

    const leftAirborne = lAnkleRigY > restLeftAnkleY + 0.11
    const rightAirborne = rAnkleRigY > restRightAnkleY + 0.11
    const rawFoot: StanceFoot =
      leftAirborne && rightAirborne
        ? 'none'
        : lAnkleRigY <= rAnkleRigY
          ? 'left'
          : 'right'

    keyframes.push({
      id: `mixamo_${i}`,
      u,
      stanceFoot: rawFoot,
      pose: p,
    })
  }

  // Scale horizontal XZ root travel to maxTravelM while preserving 100% of vertical jump height
  if (maxTravelM > 0 && keyframes.length > 1) {
    let maxHoriz = 0
    for (const kf of keyframes) {
      maxHoriz = Math.max(maxHoriz, Math.hypot(kf.pose.hipPos.x, kf.pose.hipPos.z))
    }
    if (maxHoriz > maxTravelM) {
      const xzScale = maxTravelM / maxHoriz
      for (const kf of keyframes) {
        kf.pose.hipPos.x = round3(kf.pose.hipPos.x * xzScale)
        kf.pose.hipPos.z = round3(kf.pose.hipPos.z * xzScale)
      }
    }
  }

  const hasAirbornePhase = keyframes.some((kf) => kf.stanceFoot === 'none')
  if (!hasAirbornePhase) {
    const calcFootTravel = (pts: THREE.Vector3[]) => {
      if (pts.length < 2) return 0
      let travel = 0
      let maxLift = 0
      const baseY = pts[0].y
      for (let i = 1; i < pts.length; i++) {
        travel += pts[i].distanceTo(pts[i - 1])
        maxLift = Math.max(maxLift, pts[i].y - baseY)
      }
      return travel + maxLift * 2
    }
    const leftTravel = calcFootTravel(leftFootPts)
    const rightTravel = calcFootTravel(rightFootPts)
    if (leftTravel < 0.16 && rightTravel > leftTravel * 1.35) {
      keyframes.forEach((kf) => (kf.stanceFoot = 'left'))
    } else if (rightTravel < 0.16 && leftTravel > rightTravel * 1.35) {
      keyframes.forEach((kf) => (kf.stanceFoot = 'right'))
    }
  }

  const lowerName = file.name.toLowerCase()
  const isPunchName = /punch|fist|jab|cross|hook|uppercut|box|fight/.test(lowerName)
  const candidateLimbs: StrikeLimb[] = isPunchName
    ? ['leftFist', 'rightFist']
    : ['leftFist', 'rightFist', 'leftFoot', 'rightFoot']

  let bestLimb: StrikeLimb = 'leftFist'
  let bestScore = -1
  let bestIdx = Math.floor(sampleCount * 0.5)

  candidateLimbs.forEach((limb) => {
    const scores = limbStrikeScores[limb]
    for (let i = 1; i < scores.length - 1; i++) {
      if (scores[i] > bestScore) {
        bestScore = scores[i]
        bestLimb = limb
        bestIdx = i
      }
    }
  })

  const impactU = keyframes[bestIdx]?.u ?? 0.5
  const durationSec = round3(Math.max(0.15, clip.duration))
  const { category, tags } = autoClassifyMove(file.name, durationSec, bestLimb, keyframes)

  rig.root.position.copy(prevRootPos)
  rig.root.rotation.copy(prevRootRot)
  rig.root.updateMatrixWorld(true)

  return {
    durationSec,
    keyframes,
    impactU,
    strikeLimb: bestLimb,
    category,
    tags,
  }
}

function lerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return {
    x: THREE.MathUtils.lerp(a.x, b.x, t),
    y: THREE.MathUtils.lerp(a.y, b.y, t),
    z: THREE.MathUtils.lerp(a.z, b.z, t),
  }
}

const _slerpEA = new THREE.Euler()
const _slerpEB = new THREE.Euler()
const _slerpQA = new THREE.Quaternion()
const _slerpQB = new THREE.Quaternion()

function slerpEulerVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  _slerpEA.set(a.x, a.y, a.z, 'XYZ')
  _slerpEB.set(b.x, b.y, b.z, 'XYZ')
  _slerpQA.setFromEuler(_slerpEA)
  _slerpQB.setFromEuler(_slerpEB)
  _slerpQA.slerp(_slerpQB, t)
  _slerpEA.setFromQuaternion(_slerpQA, 'XYZ')
  return { x: _slerpEA.x, y: _slerpEA.y, z: _slerpEA.z }
}

function interpolateKeyframes(
  kfs: Keyframe[],
  u: number
): { pose: PoseData; stanceFoot: StanceFoot } {
  if (kfs.length === 0) {
    return { pose: defaultIdlePose(), stanceFoot: 'left' }
  }
  const sorted = [...kfs].sort((a, b) => a.u - b.u)
  if (u <= sorted[0].u) {
    return { pose: sorted[0].pose, stanceFoot: sorted[0].stanceFoot }
  }
  if (u >= sorted[sorted.length - 1].u) {
    const last = sorted[sorted.length - 1]
    return { pose: last.pose, stanceFoot: last.stanceFoot }
  }
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i]
    const b = sorted[i + 1]
    if (u >= a.u && u <= b.u) {
      const span = Math.max(0.0001, b.u - a.u)
      const rawT = (u - a.u) / span
      const t = rawT * rawT * (3 - 2 * rawT)
      return {
        stanceFoot: rawT < 0.5 ? a.stanceFoot : b.stanceFoot,
        pose: {
          hipPos: lerpVec3(a.pose.hipPos, b.pose.hipPos, t),
          hips: slerpEulerVec3(a.pose.hips, b.pose.hips, t),
          lowerSpine: slerpEulerVec3(a.pose.lowerSpine, b.pose.lowerSpine, t),
          chest: slerpEulerVec3(a.pose.chest, b.pose.chest, t),
          neck: slerpEulerVec3(a.pose.neck, b.pose.neck, t),
          leftShoulder: slerpEulerVec3(a.pose.leftShoulder, b.pose.leftShoulder, t),
          leftElbowX: THREE.MathUtils.lerp(a.pose.leftElbowX, b.pose.leftElbowX, t),
          rightShoulder: slerpEulerVec3(a.pose.rightShoulder, b.pose.rightShoulder, t),
          rightElbowX: THREE.MathUtils.lerp(a.pose.rightElbowX, b.pose.rightElbowX, t),
          leftHip: slerpEulerVec3(a.pose.leftHip, b.pose.leftHip, t),
          leftKneeX: THREE.MathUtils.lerp(a.pose.leftKneeX, b.pose.leftKneeX, t),
          leftAnkleX: THREE.MathUtils.lerp(a.pose.leftAnkleX, b.pose.leftAnkleX, t),
          rightHip: slerpEulerVec3(a.pose.rightHip, b.pose.rightHip, t),
          rightKneeX: THREE.MathUtils.lerp(a.pose.rightKneeX, b.pose.rightKneeX, t),
          rightAnkleX: THREE.MathUtils.lerp(a.pose.rightAnkleX, b.pose.rightAnkleX, t),
        },
      }
    }
  }
  return { pose: sorted[0].pose, stanceFoot: sorted[0].stanceFoot }
}

function SliderRow({
  label,
  value,
  min,
  max,
  step = 0.02,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  onChange: (v: number) => void
}) {
  return (
    <div className="space-y-0.5">
      <div className="flex justify-between text-[11px] text-slate-300">
        <span>{label}</span>
        <span className="font-mono text-amber-300">{value.toFixed(2)}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-amber-400 h-1.5"
      />
    </div>
  )
}

export default function UrcAnimatorPage() {
  const mountRef = useRef<HTMLDivElement>(null)
  const fbxInputRef = useRef<HTMLInputElement>(null)

  const [moveName, setMoveName] = useState('custom_move')
  const [category, setCategory] = useState('strike')
  const [autoTags, setAutoTags] = useState<string[]>([])
  const [duration, setDuration] = useState(0.65)
  const [impactU, setImpactU] = useState(0.5)
  const [strikeLimb, setStrikeLimb] = useState<StrikeLimb>('leftFist')
  const [maxTravelM, setMaxTravelM] = useState(1.65)
  const [u, setU] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(0.5)
  const [distance, setDistance] = useState(1.2)
  const [dummyDown, setDummyDown] = useState(false)
  const [envKey, setEnvKey] = useState<EnvPresetKey>('underground')
  const [activeGroup, setActiveGroup] = useState<JointGroupId>('rightLeg')
  const [stanceFoot, setStanceFoot] = useState<StanceFoot>('left')
  const [lockFoot, setLockFoot] = useState(true)
  const [selectedBone, setSelectedBone] = useState<BoneKey | null>('rightHip')
  const [gizmoMode, setGizmoMode] = useState<GizmoMode>('rotate')
  const [copyStatus, setCopyStatus] = useState<string | null>(null)
  const [saveStatus, setSaveStatus] = useState<string | null>(null)
  const [importStatus, setImportStatus] = useState<string | null>(null)

  const [currentPose, setCurrentPose] = useState<PoseData>(() => defaultIdlePose())
  const [keyframes, setKeyframes] = useState<Keyframe[]>(() => [
    { id: 'kf_start', u: 0, stanceFoot: 'left', pose: defaultIdlePose() },
    { id: 'kf_end', u: 1, stanceFoot: 'left', pose: defaultIdlePose() },
  ])

  const playingRef = useRef(playing)
  playingRef.current = playing
  const uRef = useRef(u)
  uRef.current = u
  const durRef = useRef(duration)
  durRef.current = duration
  const speedRef = useRef(speed)
  speedRef.current = speed
  const distRef = useRef(distance)
  distRef.current = distance
  const dummyDownRef = useRef(dummyDown)
  dummyDownRef.current = dummyDown
  const envRef = useRef(envKey)
  envRef.current = envKey
  const poseRef = useRef(currentPose)
  poseRef.current = currentPose
  const stanceFootRef = useRef(stanceFoot)
  stanceFootRef.current = stanceFoot
  const lockFootRef = useRef(lockFoot)
  lockFootRef.current = lockFoot
  const selectedBoneRef = useRef(selectedBone)
  selectedBoneRef.current = selectedBone
  const gizmoModeRef = useRef(gizmoMode)
  gizmoModeRef.current = gizmoMode
  const keyframesRef = useRef(keyframes)
  keyframesRef.current = keyframes
  const rigRef = useRef<BoxerRig | null>(null)
  const isGizmoDraggingRef = useRef(false)
  const resetPinNonceRef = useRef(0)

  const toggleTag = (tag: string) => {
    setAutoTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]))
  }

  const updatePose = (updater: (p: PoseData) => void) => {
    setPlaying(false)
    setCurrentPose((prev) => {
      const next = clonePose(prev)
      updater(next)
      if (lockFootRef.current) {
        clampHipToLegReach(next, rigRef.current, stanceFootRef.current)
      }
      poseRef.current = next
      const curU = uRef.current
      setKeyframes((kfs) =>
        kfs.map((kf) =>
          Math.abs(kf.u - curU) < 0.015 ? { ...kf, pose: clonePose(next) } : kf
        )
      )
      return next
    })
  }

  const scrubTo = (nextU: number) => {
    const clamped = Math.max(0, Math.min(1, round3(nextU)))
    setPlaying(false)
    setU(clamped)
    const interp = interpolateKeyframes(keyframesRef.current, clamped)
    setCurrentPose(clonePose(interp.pose))
    setStanceFoot(interp.stanceFoot)
  }

  const captureKeyframe = () => {
    const curU = round3(uRef.current)
    const snap = clonePose(poseRef.current)
    setKeyframes((prev) => {
      const existingIdx = prev.findIndex((k) => Math.abs(k.u - curU) < 0.015)
      if (existingIdx >= 0) {
        const copy = [...prev]
        copy[existingIdx] = {
          ...copy[existingIdx],
          u: curU,
          stanceFoot: stanceFootRef.current,
          pose: snap,
        }
        return copy.sort((a, b) => a.u - b.u)
      }
      return [
        ...prev,
        {
          id: `kf_${Date.now()}`,
          u: curU,
          stanceFoot: stanceFootRef.current,
          pose: snap,
        },
      ].sort((a, b) => a.u - b.u)
    })
  }

  /** Cuts off run-up frames before current `u`, re-zeros hipPos XZ at takeoff, and rescales u to [0, 1] */
  const trimStartAtCurrentU = () => {
    const cutU = uRef.current
    if (cutU <= 0.02 || cutU >= 0.9) return
    setPlaying(false)

    const sorted = [...keyframesRef.current].sort((a, b) => a.u - b.u)
    const startSnap = interpolateKeyframes(sorted, cutU)
    const kept = sorted.filter((k) => k.u > cutU + 0.005)

    const baseX = startSnap.pose.hipPos.x
    const baseZ = startSnap.pose.hipPos.z
    const span = Math.max(0.05, 1 - cutU)

    const trimmed: Keyframe[] = [
      {
        id: `kf_trim0_${Date.now()}`,
        u: 0,
        stanceFoot: startSnap.stanceFoot,
        pose: {
          ...clonePose(startSnap.pose),
          hipPos: { x: 0, y: startSnap.pose.hipPos.y, z: 0 },
        },
      },
      ...kept.map((k) => ({
        ...k,
        u: round3((k.u - cutU) / span),
        pose: {
          ...clonePose(k.pose),
          hipPos: {
            x: round3(k.pose.hipPos.x - baseX),
            y: k.pose.hipPos.y,
            z: round3(k.pose.hipPos.z - baseZ),
          },
        },
      })),
    ]

    setKeyframes(trimmed)
    setDuration(round3(Math.max(0.2, duration * span)))
    setImpactU(round3(THREE.MathUtils.clamp((impactU - cutU) / span, 0.05, 0.95)))
    setU(0)
    uRef.current = 0
    setCurrentPose(clonePose(trimmed[0].pose))
    poseRef.current = clonePose(trimmed[0].pose)
    setStanceFoot(trimmed[0].stanceFoot)
    resetPinNonceRef.current++
  }

  const deleteKeyframeAtCurrentU = () => {
    const curU = uRef.current
    setKeyframes((prev) => {
      if (prev.length <= 1) return prev
      return prev.filter((k) => Math.abs(k.u - curU) >= 0.015)
    })
  }

  const resetCurrentPoseToIdle = () => {
    if (rigRef.current) {
      applyBoxerPose(rigRef.current, 0, 'idle_guard', 1, undefined, undefined, {
        stanceSign: 1,
      })
      const sampled = samplePoseFromRig(rigRef.current)
      setCurrentPose(sampled)
      poseRef.current = sampled
      resetPinNonceRef.current++
      return
    }
    const idle = defaultIdlePose()
    setCurrentPose(idle)
    poseRef.current = idle
  }

  const handleImportMixamo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !rigRef.current) return

    setPlaying(false)
    setImportStatus('Importing...')
    try {
      const {
        durationSec,
        keyframes: imported,
        impactU: detImpact,
        strikeLimb: detLimb,
        category: detCat,
        tags: detTags,
      } = await importMixamoFbxToKeyframes(file, rigRef.current, maxTravelM)

      const cleanName = file.name
        .replace(/\.fbx$/i, '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '')

      setMoveName(cleanName || 'mixamo_move')
      setCategory(detCat)
      setAutoTags(detTags)
      setDuration(durationSec)
      setImpactU(detImpact)
      setStrikeLimb(detLimb)
      setKeyframes(imported)
      setU(0)
      uRef.current = 0
      const firstPose = clonePose(imported[0].pose)
      setCurrentPose(firstPose)
      poseRef.current = firstPose
      setStanceFoot(imported[0].stanceFoot)
      resetPinNonceRef.current++
      setImportStatus(`Loaded ${imported.length} KFs!`)
      setTimeout(() => setImportStatus(null), 2200)
    } catch (err) {
      console.error('Mixamo import failed:', err)
      setImportStatus('FBX Error')
      setTimeout(() => setImportStatus(null), 2200)
    }
  }

  const buildExportPayload = () => {
    const sorted = [...keyframes].sort((a, b) => a.u - b.u)
    return {
      moveName,
      category,
      tags: autoTags,
      durationSec: duration,
      impactU,
      strikeLimb,
      targetDistanceM: distance,
      dummyDown,
      keyframes: sorted.map((kf) => ({
        u: round3(kf.u),
        stanceFoot: kf.stanceFoot,
        pose: kf.pose,
      })),
    }
  }

  const handleSaveToLibrary = async () => {
    setSaveStatus('Saving...')
    try {
      const res = await fetch('/api/animations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildExportPayload()),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Save failed')
      setSaveStatus(`Saved! (${data.totalAnimations})`)
      setTimeout(() => setSaveStatus(null), 2500)
    } catch (err) {
      console.error('Save to library failed:', err)
      setSaveStatus('Save Error')
      setTimeout(() => setSaveStatus(null), 2500)
    }
  }

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(buildExportPayload(), null, 2))
      setCopyStatus('Copied!')
      setTimeout(() => setCopyStatus(null), 1800)
    } catch {
      setCopyStatus('Copy failed')
      setTimeout(() => setCopyStatus(null), 1800)
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (e.code === 'KeyE') setGizmoMode('rotate')
      if (e.code === 'KeyW') {
        if (!selectedBoneRef.current) {
          setSelectedBone('hips')
          setActiveGroup('hips')
        }
        setGizmoMode('translate')
      }
      if (e.code === 'KeyQ') setGizmoMode('off')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return

    let cancelled = false
    let raf = 0

    mount.innerHTML = ''
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    })
    renderer.setSize(window.innerWidth, window.innerHeight)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.domElement.style.display = 'block'
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    mount.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(
      38,
      window.innerWidth / window.innerHeight,
      0.1,
      200
    )
    camera.position.set(0, 1.85, 3.4)
    scene.add(camera)

    const director = new DirectorBot({
      scene,
      camera,
      renderer,
      canvasY: CANVAS_Y,
      arenaRadius: ARENA_RADIUS,
      initialEnv: envRef.current,
    })

    const profile = PARTICIPANTS[0]
    const rig = buildBoxer(scene, profile.archetype)
    rigRef.current = rig
    director.registerFighter(rig)
    const pin: FootPinState = createFootPinState(
      FLOOR_SURFACE_Y,
      -distRef.current * 0.5,
      0,
      Math.PI * 0.5
    )

    const dummyProfile = PARTICIPANTS[1] ?? PARTICIPANTS[0]
    const dummyRig = buildBoxer(scene, dummyProfile.archetype)
    const dummyPin: FootPinState = createFootPinState(
      FLOOR_SURFACE_Y,
      distRef.current * 0.5,
      0,
      -Math.PI * 0.5
    )

    const boneMap: Record<BoneKey, THREE.Group> = {
      hips: rig.hips,
      lowerSpine: rig.lowerSpine,
      chest: rig.chest,
      neck: rig.neck,
      leftShoulder: rig.leftShoulder,
      leftElbow: rig.leftElbow,
      rightShoulder: rig.rightShoulder,
      rightElbow: rig.rightElbow,
      leftHip: rig.leftHip,
      leftKnee: rig.leftKnee,
      leftAnkle: rig.leftAnkle,
      rightHip: rig.rightHip,
      rightKnee: rig.rightKnee,
      rightAnkle: rig.rightAnkle,
    }
    const objToBoneKey = new Map<THREE.Object3D, BoneKey>()
    ;(Object.keys(boneMap) as BoneKey[]).forEach((k) => {
      objToBoneKey.set(boneMap[k], k)
    })

    const restLocalPos = new Map<BoneKey, THREE.Vector3>()
    ;(Object.keys(boneMap) as BoneKey[]).forEach((k) => {
      restLocalPos.set(k, boneMap[k].position.clone())
    })

    const tc = new TransformControls(camera, renderer.domElement)
    tc.setSpace('local')
    tc.setSize(0.75)
    const tcHelper =
      typeof (tc as unknown as { getHelper?: () => THREE.Object3D }).getHelper === 'function'
        ? (tc as unknown as { getHelper: () => THREE.Object3D }).getHelper()
        : (tc as unknown as THREE.Object3D)
    scene.add(tcHelper)

    const dragStartWorldPos = new THREE.Vector3()
    const dragStartQuat = new THREE.Quaternion()

    tc.addEventListener('dragging-changed', (event) => {
      const dragging = Boolean((event as { value?: boolean }).value)
      isGizmoDraggingRef.current = dragging
      const activeBone = selectedBoneRef.current
      if (dragging && activeBone && activeBone !== 'hips') {
        const obj = boneMap[activeBone]
        obj.getWorldPosition(dragStartWorldPos)
        obj.getWorldQuaternion(dragStartQuat)
      }
    })

    tc.addEventListener('objectChange', () => {
      if (!isGizmoDraggingRef.current) return
      setPlaying(false)

      const activeBone = selectedBoneRef.current
      if (activeBone && activeBone !== 'hips' && gizmoModeRef.current === 'translate') {
        const obj = boneMap[activeBone]
        const restPos = restLocalPos.get(activeBone)
        const currentWorldPos = new THREE.Vector3()
        obj.getWorldPosition(currentWorldPos)

        if (restPos) {
          obj.position.copy(restPos)
        }
        obj.updateMatrixWorld(true)

        const parentObj = obj.parent
        const originWorld = new THREE.Vector3()
        obj.getWorldPosition(originWorld)

        const dragVec = currentWorldPos.clone().sub(originWorld)
        if (dragVec.lengthSq() > 1e-6 && parentObj) {
          const toStart = dragStartWorldPos.clone().sub(originWorld)
          const toNow = currentWorldPos.clone().sub(originWorld)
          if (toStart.lengthSq() > 1e-6 && toNow.lengthSq() > 1e-6) {
            const deltaQuat = new THREE.Quaternion().setFromUnitVectors(
              toStart.normalize(),
              toNow.normalize()
            )
            const nextWorldQuat = deltaQuat.multiply(dragStartQuat)
            const parentWorldQuat = new THREE.Quaternion()
            parentObj.getWorldQuaternion(parentWorldQuat)
            obj.quaternion.copy(parentWorldQuat.invert().multiply(nextWorldQuat))
            dragStartWorldPos.copy(currentWorldPos)
            dragStartQuat.copy(nextWorldQuat)
          }
        }
      }

      const sampled = samplePoseFromRig(rig)
      if (lockFootRef.current) {
        clampHipToLegReach(sampled, rig, stanceFootRef.current)
        rig.hips.position.set(sampled.hipPos.x, sampled.hipPos.y, sampled.hipPos.z)
      }
      poseRef.current = sampled
      setCurrentPose(sampled)
      const curU = uRef.current
      setKeyframes((kfs) =>
        kfs.map((kf) =>
          Math.abs(kf.u - curU) < 0.015 ? { ...kf, pose: clonePose(sampled) } : kf
        )
      )
    })

    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    let downPos = { x: 0, y: 0 }

    const onPointerDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY }
    }

    const onPointerUp = (e: PointerEvent) => {
      if (isGizmoDraggingRef.current) return
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 5) return

      const rect = renderer.domElement.getBoundingClientRect()
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1

      raycaster.setFromCamera(pointer, camera)
      const hits = raycaster.intersectObject(rig.root, true)
      for (const hit of hits) {
        let cur: THREE.Object3D | null = hit.object
        while (cur) {
          const found = objToBoneKey.get(cur)
          if (found) {
            setSelectedBone(found)
            setActiveGroup(BONE_TO_GROUP[found])
            if (gizmoModeRef.current === 'off') setGizmoMode('rotate')
            return
          }
          cur = cur.parent
        }
      }
    }

    renderer.domElement.addEventListener('pointerdown', onPointerDown)
    renderer.domElement.addEventListener('pointerup', onPointerUp)

    let simTime = 0
    let appliedEnv = envRef.current
    let lastDist = distRef.current
    let lastStanceFoot = stanceFootRef.current
    let lastResetNonce = resetPinNonceRef.current
    let lastAttachedBone: BoneKey | null = null
    let lastGizmoMode: GizmoMode = 'off'
    let lastFrame = performance.now()
    let lastUiSync = 0

    const animate = (now: number) => {
      if (cancelled) return
      raf = requestAnimationFrame(animate)

      const rawDt = Math.min((now - lastFrame) / 1000, 0.05)
      lastFrame = now
      simTime += rawDt

      if (envRef.current !== appliedEnv) {
        appliedEnv = envRef.current
        director.setEnvironment(appliedEnv)
      }

      const wantBone =
        playingRef.current || gizmoModeRef.current === 'off' ? null : selectedBoneRef.current
      const wantMode: GizmoMode = gizmoModeRef.current

      if (wantBone !== lastAttachedBone || wantMode !== lastGizmoMode) {
        lastAttachedBone = wantBone
        lastGizmoMode = wantMode
        if (wantBone && wantMode !== 'off') {
          tc.attach(boneMap[wantBone])
          tc.setMode(wantMode)
        } else {
          tc.detach()
        }
      }

      const halfD = Math.max(0.4, Math.min(1.6, distRef.current * 0.5))
      if (
        distRef.current !== lastDist ||
        stanceFootRef.current !== lastStanceFoot ||
        resetPinNonceRef.current !== lastResetNonce ||
        !lockFootRef.current
      ) {
        lastDist = distRef.current
        lastStanceFoot = stanceFootRef.current
        lastResetNonce = resetPinNonceRef.current
        pin.worldPos.set(-halfD, FLOOR_SURFACE_Y, 0)
        pin.hasLockedFoot = false
        dummyPin.worldPos.set(halfD, FLOOR_SURFACE_Y, 0)
        dummyPin.hasLockedFoot = false
      }

      if (dummyDownRef.current) {
        applyKnockdownFallPose(dummyRig, 1)
        dummyRig.root.position.set(dummyPin.worldPos.x, FLOOR_SURFACE_Y, dummyPin.worldPos.z)
        dummyRig.root.rotation.set(0, -Math.PI * 0.5, 0)
        enforceFloorContact(dummyRig, FLOOR_SURFACE_Y, true)
      } else {
        applyBoxerPose(dummyRig, simTime, 'idle_guard', 1, undefined, undefined, {
          stanceSign: 1,
        })
        pinStanceFootAndGround(
          dummyRig,
          'left',
          dummyPin,
          FLOOR_SURFACE_Y,
          RING_WALK_LIMIT,
          -Math.PI * 0.5,
          1
        )
      }

      let activePose = poseRef.current
      let activeFoot = stanceFootRef.current

      if (playingRef.current) {
        const prevU = uRef.current
        const nextU = (prevU + (rawDt * speedRef.current) / Math.max(0.1, durRef.current)) % 1
        if (nextU < prevU) {
          pin.worldPos.set(-halfD, FLOOR_SURFACE_Y, 0)
          pin.hasLockedFoot = false
        }
        uRef.current = nextU
        const interp = interpolateKeyframes(keyframesRef.current, nextU)
        activePose = interp.pose
        activeFoot = interp.stanceFoot
        if (now - lastUiSync > 50) {
          lastUiSync = now
          setU(nextU)
        }
      }

      if (!isGizmoDraggingRef.current) {
        applyPoseDataToRig(rig, activePose)
      }

      pinStanceFootAndGround(
        rig,
        activeFoot,
        pin,
        FLOOR_SURFACE_Y,
        RING_WALK_LIMIT,
        Math.PI * 0.5,
        1
      )

      if (!isGizmoDraggingRef.current) {
        director.update(rawDt, simTime, {
          fighterA: rig,
          fighterB: dummyRig,
          cameraMode: 'free',
          isDefenderDown: dummyDownRef.current,
          cutIndex: 0,
        })
      }

      renderer.render(scene, camera)
    }

    raf = requestAnimationFrame(animate)

    const onResize = () => {
      camera.aspect = window.innerWidth / window.innerHeight
      camera.updateProjectionMatrix()
      renderer.setSize(window.innerWidth, window.innerHeight)
    }
    window.addEventListener('resize', onResize)

    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      renderer.domElement.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('resize', onResize)
      tc.dispose()
      director.dispose()
      renderer.dispose()
      mount.innerHTML = ''
    }
  }, [])

  const isOnKeyframe = keyframes.some((k) => Math.abs(k.u - u) < 0.015)

  return (
    <div className="fixed inset-0 z-[9999] w-screen h-[100dvh] bg-black overflow-hidden font-sans select-none text-white">
      <div ref={mountRef} className="w-full h-full cursor-grab" />

      <input
        ref={fbxInputRef}
        type="file"
        accept=".fbx"
        onChange={handleImportMixamo}
        className="hidden"
      />

      {/* Top Bar: Move Info + Auto-Tags + Gizmo Controls + Save to Library */}
      <div className="absolute top-4 left-4 right-4 flex flex-wrap items-start justify-between gap-3 z-10 pointer-events-none">
        <div className="pointer-events-auto bg-black/80 backdrop-blur-md border border-amber-500/40 rounded-xl px-4 py-2.5 space-y-2 max-w-md">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-black tracking-[0.2em] text-amber-400 uppercase">
              URC KEYFRAME ANIMATOR
            </span>
            <label className="text-[10px] font-mono text-sky-300 flex items-center gap-1">
              MaxTravel(m):
              <input
                type="number"
                step={0.15}
                min={0.4}
                max={4}
                value={maxTravelM}
                onChange={(e) => setMaxTravelM(Number(e.target.value) || 1.65)}
                className="w-12 bg-slate-900 border border-sky-500/40 rounded px-1 py-0.2 text-[10px] font-mono text-white"
                title="Max horizontal travel (m) when importing non-In-Place Mixamo clips"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              value={moveName}
              onChange={(e) => setMoveName(e.target.value)}
              className="bg-slate-900 border border-white/20 rounded px-2 py-0.5 text-xs font-mono text-white w-36"
              placeholder="move_name"
            />
            <label className="text-[11px] text-slate-300 flex items-center gap-1">
              Dur(s):
              <input
                type="number"
                step={0.05}
                min={0.15}
                max={10}
                value={duration}
                onChange={(e) => setDuration(Number(e.target.value) || 0.6)}
                className="w-14 bg-slate-900 border border-white/20 rounded px-1.5 py-0.5 text-xs font-mono text-white"
              />
            </label>
            <label className="text-[11px] text-slate-300 flex items-center gap-1">
              Hit(u):
              <input
                type="number"
                step={0.05}
                min={0}
                max={1}
                value={impactU}
                onChange={(e) => setImpactU(Number(e.target.value) || 0.5)}
                className="w-14 bg-slate-900 border border-white/20 rounded px-1.5 py-0.5 text-xs font-mono text-white"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-white/10">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="bg-amber-500/20 border border-amber-500/40 rounded px-1.5 py-0.5 text-[10px] font-mono font-bold text-amber-300"
            >
              {MOVE_CATEGORIES.map((c) => (
                <option key={c} value={c} className="bg-slate-900 text-white">
                  {c}
                </option>
              ))}
            </select>

            <select
              value={strikeLimb}
              onChange={(e) => setStrikeLimb(e.target.value as StrikeLimb)}
              className="bg-sky-500/20 border border-sky-500/40 rounded px-1.5 py-0.5 text-[10px] font-mono font-bold text-sky-300"
            >
              <option value="leftFist" className="bg-slate-900 text-white">leftFist</option>
              <option value="rightFist" className="bg-slate-900 text-white">rightFist</option>
              <option value="leftFoot" className="bg-slate-900 text-white">leftFoot</option>
              <option value="rightFoot" className="bg-slate-900 text-white">rightFoot</option>
            </select>

            {ALL_STYLE_TAGS.map((tag) => {
              const active = autoTags.includes(tag)
              return (
                <button
                  key={tag}
                  onClick={() => toggleTag(tag)}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono transition ${
                    active
                      ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-400/50'
                      : 'bg-white/5 text-slate-400 border border-white/10 hover:bg-white/10'
                  }`}
                >
                  {tag}
                </button>
              )
            })}
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5 bg-black/80 backdrop-blur-md border border-purple-500/40 rounded-xl px-3 py-2 text-xs">
          <span className="text-[10px] font-black uppercase tracking-wider text-purple-300 mr-1">
            Gizmo:
          </span>
          <button
            onClick={() => setGizmoMode('rotate')}
            className={`px-2.5 py-1 rounded font-bold ${
              gizmoMode === 'rotate' ? 'bg-purple-600 text-white' : 'bg-slate-800 text-slate-300'
            }`}
          >
            Rotate (E)
          </button>
          <button
            onClick={() => {
              if (!selectedBone) {
                setSelectedBone('hips')
                setActiveGroup('hips')
              }
              setGizmoMode('translate')
            }}
            className={`px-2.5 py-1 rounded font-bold ${
              gizmoMode === 'translate' ? 'bg-purple-600 text-white' : 'bg-slate-800 text-slate-300'
            }`}
          >
            Move Arrows (W)
          </button>
          <button
            onClick={() => setGizmoMode('off')}
            className={`px-2.5 py-1 rounded font-bold ${
              gizmoMode === 'off' ? 'bg-slate-600 text-white' : 'bg-slate-800 text-slate-300'
            }`}
          >
            Off (Q)
          </button>
          {selectedBone && gizmoMode !== 'off' && (
            <span className="ml-1.5 text-[11px] font-mono text-amber-300">
              [{selectedBone}]
            </span>
          )}
        </div>

        <div className="pointer-events-auto flex flex-wrap items-center gap-2 bg-black/80 backdrop-blur-md border border-white/15 rounded-xl px-3 py-2">
          <button
            onClick={() => fbxInputRef.current?.click()}
            className="px-3 py-1 rounded-md text-xs font-black bg-amber-500 hover:bg-amber-400 text-black"
          >
            {importStatus ?? 'Import Mixamo FBX'}
          </button>
          <button
            onClick={handleSaveToLibrary}
            className="px-3 py-1 rounded-md text-xs font-black bg-emerald-500 hover:bg-emerald-400 text-black"
          >
            {saveStatus ?? 'Save to Library'}
          </button>
          <button
            onClick={() => setDummyDown((d) => !d)}
            className={`px-2.5 py-1 rounded-md text-xs font-bold border ${
              dummyDown
                ? 'bg-red-600 text-white border-red-300'
                : 'bg-slate-800 text-slate-200 border-white/15'
            }`}
          >
            Dummy: {dummyDown ? 'ON MAT' : 'STANDING'}
          </button>
          <button
            onClick={() =>
              setEnvKey((prev) => ENV_ORDER[(ENV_ORDER.indexOf(prev) + 1) % ENV_ORDER.length])
            }
            className="px-2.5 py-1 rounded-md text-xs font-bold bg-slate-800 text-sky-400 border border-sky-600/50"
          >
            Env: {ENV_PRESETS[envKey].label}
          </button>
          <button
            onClick={handleCopyJson}
            className="px-3 py-1 rounded-md text-xs font-black bg-purple-600 hover:bg-purple-500 text-white"
          >
            {copyStatus ?? 'Copy JSON'}
          </button>
        </div>
      </div>

      {/* Left Panel: Joint Pose Controls */}
      <div className="absolute left-4 top-36 bottom-28 w-72 bg-black/85 backdrop-blur-md border border-white/15 rounded-xl p-3 flex flex-col gap-3 z-10">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-black uppercase tracking-widest text-amber-400">
            POSE JOINTS (OR CLICK 3D)
          </span>
          <button
            onClick={resetCurrentPoseToIdle}
            className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-white/15"
          >
            Reset Idle
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1">
          {JOINT_GROUPS.map((g) => (
            <button
              key={g.id}
              onClick={() => {
                setActiveGroup(g.id)
                if (g.id === 'hips') setSelectedBone('hips')
                if (g.id === 'spine') setSelectedBone('chest')
                if (g.id === 'leftArm') setSelectedBone('leftShoulder')
                if (g.id === 'rightArm') setSelectedBone('rightShoulder')
                if (g.id === 'leftLeg') setSelectedBone('leftHip')
                if (g.id === 'rightLeg') setSelectedBone('rightHip')
              }}
              className={`px-2 py-1.5 rounded-lg text-[11px] font-bold transition ${
                activeGroup === g.id
                  ? 'bg-amber-500 text-black'
                  : 'bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              {g.label}
            </button>
          ))}
        </div>

        <div className="space-y-3 overflow-y-auto pr-1 flex-1">
          {activeGroup === 'hips' && (
            <>
              <SliderRow label="Hip Pos X" value={currentPose.hipPos.x} min={-1.5} max={1.5} onChange={(v) => updatePose((p) => { p.hipPos.x = v })} />
              <SliderRow label="Hip Pos Y (Height)" value={currentPose.hipPos.y} min={0.24} max={2.2} onChange={(v) => updatePose((p) => { p.hipPos.y = v })} />
              <SliderRow label="Hip Pos Z (Step)" value={currentPose.hipPos.z} min={-1.5} max={2.2} onChange={(v) => updatePose((p) => { p.hipPos.z = v })} />
              <div className="border-t border-white/10 pt-2" />
              <SliderRow label="Hips Rot X (Pitch)" value={currentPose.hips.x} min={-3.14} max={3.14} onChange={(v) => updatePose((p) => { p.hips.x = v })} />
              <SliderRow label="Hips Rot Y (Twist)" value={currentPose.hips.y} min={-3.14} max={3.14} onChange={(v) => updatePose((p) => { p.hips.y = v })} />
              <SliderRow label="Hips Rot Z (Lean)" value={currentPose.hips.z} min={-3.14} max={3.14} onChange={(v) => updatePose((p) => { p.hips.z = v })} />
            </>
          )}

          {activeGroup === 'spine' && (
            <>
              <SliderRow label="Lower Spine X" value={currentPose.lowerSpine.x} min={-1.2} max={1.2} onChange={(v) => updatePose((p) => { p.lowerSpine.x = v })} />
              <SliderRow label="Lower Spine Y" value={currentPose.lowerSpine.y} min={-1.2} max={1.2} onChange={(v) => updatePose((p) => { p.lowerSpine.y = v })} />
              <SliderRow label="Lower Spine Z" value={currentPose.lowerSpine.z} min={-1.2} max={1.2} onChange={(v) => updatePose((p) => { p.lowerSpine.z = v })} />
              <div className="border-t border-white/10 pt-2" />
              <SliderRow label="Chest X" value={currentPose.chest.x} min={-1.2} max={1.2} onChange={(v) => updatePose((p) => { p.chest.x = v })} />
              <SliderRow label="Chest Y" value={currentPose.chest.y} min={-1.5} max={1.5} onChange={(v) => updatePose((p) => { p.chest.y = v })} />
              <SliderRow label="Chest Z" value={currentPose.chest.z} min={-1.2} max={1.2} onChange={(v) => updatePose((p) => { p.chest.z = v })} />
              <div className="border-t border-white/10 pt-2" />
              <SliderRow label="Neck X" value={currentPose.neck.x} min={-1.0} max={1.0} onChange={(v) => updatePose((p) => { p.neck.x = v })} />
              <SliderRow label="Neck Y" value={currentPose.neck.y} min={-1.5} max={1.5} onChange={(v) => updatePose((p) => { p.neck.y = v })} />
              <SliderRow label="Neck Z" value={currentPose.neck.z} min={-1.0} max={1.0} onChange={(v) => updatePose((p) => { p.neck.z = v })} />
            </>
          )}

          {activeGroup === 'leftArm' && (
            <>
              <SliderRow label="L-Shoulder X" value={currentPose.leftShoulder.x} min={-3.14} max={3.14} onChange={(v) => updatePose((p) => { p.leftShoulder.x = v })} />
              <SliderRow label="L-Shoulder Y" value={currentPose.leftShoulder.y} min={-3.14} max={3.14} onChange={(v) => updatePose((p) => { p.leftShoulder.y = v })} />
              <SliderRow label="L-Shoulder Z" value={currentPose.leftShoulder.z} min={-3.14} max={3.14} onChange={(v) => updatePose((p) => { p.leftShoulder.z = v })} />
              <div className="border-t border-white/10 pt-2" />
              <SliderRow label="L-Elbow Bend (X)" value={currentPose.leftElbowX} min={-2.6} max={0.1} onChange={(v) => updatePose((p) => { p.leftElbowX = v })} />
            </>
          )}

          {activeGroup === 'rightArm' && (
            <>
              <SliderRow label="R-Shoulder X" value={currentPose.rightShoulder.x} min={-3.14} max={3.14} onChange={(v) => updatePose((p) => { p.rightShoulder.x = v })} />
              <SliderRow label="R-Shoulder Y" value={currentPose.rightShoulder.y} min={-3.14} max={3.14} onChange={(v) => updatePose((p) => { p.rightShoulder.y = v })} />
              <SliderRow label="R-Shoulder Z" value={currentPose.rightShoulder.z} min={-3.14} max={3.14} onChange={(v) => updatePose((p) => { p.rightShoulder.z = v })} />
              <div className="border-t border-white/10 pt-2" />
              <SliderRow label="R-Elbow Bend (X)" value={currentPose.rightElbowX} min={-2.6} max={0.1} onChange={(v) => updatePose((p) => { p.rightElbowX = v })} />
            </>
          )}

          {activeGroup === 'leftLeg' && (
            <>
              <SliderRow label="L-Hip X (Lift)" value={currentPose.leftHip.x} min={-2.4} max={1.6} onChange={(v) => updatePose((p) => { p.leftHip.x = v })} />
              <SliderRow label="L-Hip Y (Roll)" value={currentPose.leftHip.y} min={-2.0} max={2.0} onChange={(v) => updatePose((p) => { p.leftHip.y = v })} />
              <SliderRow label="L-Hip Z (Side)" value={currentPose.leftHip.z} min={-2.0} max={1.6} onChange={(v) => updatePose((p) => { p.leftHip.z = v })} />
              <div className="border-t border-white/10 pt-2" />
              <SliderRow label="L-Knee Bend (X)" value={currentPose.leftKneeX} min={-0.1} max={2.5} onChange={(v) => updatePose((p) => { p.leftKneeX = v })} />
              <SliderRow label="L-Ankle (X)" value={currentPose.leftAnkleX} min={-1.2} max={1.2} onChange={(v) => updatePose((p) => { p.leftAnkleX = v })} />
            </>
          )}

          {activeGroup === 'rightLeg' && (
            <>
              <SliderRow label="R-Hip X (Lift)" value={currentPose.rightHip.x} min={-2.4} max={1.6} onChange={(v) => updatePose((p) => { p.rightHip.x = v })} />
              <SliderRow label="R-Hip Y (Roll)" value={currentPose.rightHip.y} min={-2.0} max={2.0} onChange={(v) => updatePose((p) => { p.rightHip.y = v })} />
              <SliderRow label="R-Hip Z (Side)" value={currentPose.rightHip.z} min={-1.6} max={2.0} onChange={(v) => updatePose((p) => { p.rightHip.z = v })} />
              <div className="border-t border-white/10 pt-2" />
              <SliderRow label="R-Knee Bend (X)" value={currentPose.rightKneeX} min={-0.1} max={2.5} onChange={(v) => updatePose((p) => { p.rightKneeX = v })} />
              <SliderRow label="R-Ankle (X)" value={currentPose.rightAnkleX} min={-1.2} max={1.2} onChange={(v) => updatePose((p) => { p.rightAnkleX = v })} />
            </>
          )}
        </div>

        <div className="border-t border-white/10 pt-2 space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-400">Pinned Foot:</span>
            <div className="flex gap-1">
              {(['left', 'right', 'none'] as StanceFoot[]).map((f) => (
                <button
                  key={f}
                  onClick={() => setStanceFoot(f)}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                    stanceFoot === f ? 'bg-sky-500 text-black' : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-400">Foot Lock & Reach Clamp:</span>
            <button
              onClick={() => setLockFoot((l) => !l)}
              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                lockFoot
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/50'
                  : 'bg-slate-800 text-slate-400 border border-white/10'
              }`}
            >
              {lockFoot ? 'LOCKED' : 'FREE'}
            </button>
          </div>
          <SliderRow label="Dummy Distance (m)" value={distance} min={0.7} max={2.2} step={0.05} onChange={setDistance} />
        </div>
      </div>

      {/* Bottom Timeline & Keyframe Bar */}
      <div className="absolute bottom-4 left-4 right-4 bg-black/85 backdrop-blur-md border border-white/15 rounded-xl px-4 py-3 z-10 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setPlaying((p) => !p)}
              className={`px-3 py-1 rounded-md text-xs font-black ${
                playing ? 'bg-amber-500 text-black' : 'bg-emerald-600 text-white'
              }`}
            >
              {playing ? 'Pause' : 'Play'}
            </button>
            <button
              onClick={captureKeyframe}
              className="px-3 py-1 rounded-md text-xs font-black bg-sky-600 hover:bg-sky-500 text-white"
            >
              {isOnKeyframe ? 'Update Keyframe' : `+ Add Keyframe (u=${u.toFixed(2)})`}
            </button>
            <button
              onClick={trimStartAtCurrentU}
              disabled={u <= 0.02 || u >= 0.9}
              className="px-2.5 py-1 rounded-md text-xs font-bold bg-amber-600/80 hover:bg-amber-500 disabled:opacity-35 text-black"
              title="Cuts off run-up frames before current u and re-zeros starting position"
            >
              Trim Start Here
            </button>
            <button
              onClick={deleteKeyframeAtCurrentU}
              disabled={!isOnKeyframe || keyframes.length <= 1}
              className="px-2.5 py-1 rounded-md text-xs font-bold bg-red-900/70 hover:bg-red-800 disabled:opacity-35 text-red-200 border border-red-500/40"
            >
              Delete KF
            </button>
          </div>

          <div className="flex items-center gap-3 text-xs">
            <span className="font-mono text-amber-300">
              u = {u.toFixed(2)} ({(u * duration).toFixed(2)}s / {duration.toFixed(2)}s)
            </span>
            <label className="flex items-center gap-1.5 text-slate-300">
              Speed:
              <select
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))}
                className="bg-slate-900 border border-white/15 rounded px-1.5 py-0.5 text-xs text-white"
              >
                <option value={0.25}>0.25x</option>
                <option value={0.5}>0.5x</option>
                <option value={1}>1.0x</option>
              </select>
            </label>
          </div>
        </div>

        <div className="relative pt-3 pb-1">
          <div className="absolute top-0 left-0 right-0 h-3 pointer-events-none">
            {keyframes.map((kf) => (
              <button
                key={kf.id}
                onClick={() => scrubTo(kf.u)}
                title={`Jump to u=${kf.u.toFixed(2)}`}
                style={{ left: `${kf.u * 100}%` }}
                className={`pointer-events-auto absolute -translate-x-1/2 w-3 h-3 rotate-45 border transition ${
                  Math.abs(kf.u - u) < 0.015
                    ? 'bg-amber-400 border-white scale-110'
                    : 'bg-sky-500 border-sky-200 hover:bg-amber-300'
                }`}
              />
            ))}
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={u}
            onChange={(e) => scrubTo(Number(e.target.value))}
            className="w-full accent-amber-400"
          />
        </div>
      </div>
    </div>
  )
}