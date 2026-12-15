'use client'

import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import { BoxerRig, AnimState } from '../../boxing/types'
import { PARTICIPANTS, Participant } from '../../boxing/characters'
import { buildBoxer } from '../../boxing/buildBoxer'
import {
  createFootPinState,
  enforceFloorContact,
  FootPinState,
  pinStanceFootAndGround,
  solveArmPoleIK,
} from '../../boxing/ik'
import {
  applyBoxerPose,
  applyKnockdownFallPose,
  ballisticPunchCurve,
  coilCurve,
  kineticPhase,
} from '../../boxing/animations'
import {
  CAMERA_OPTIONS,
  CameraMode,
  DirectorBot,
  ENV_ORDER,
  ENV_PRESETS,
  EnvPresetKey,
} from '../../boxing/directorBot'

const CANVAS_Y = 0.25
const FLOOR_SURFACE_Y = CANVAS_Y + 0.02
const ARENA_RADIUS = 4.5
const RING_WALK_LIMIT = 3.1
const STORAGE_CHARS_KEY = 'wrc_mixamo_saved_characters_v1'

type StrikeLimb = 'leftFist' | 'rightFist' | 'leftFoot' | 'rightFoot'
type StanceFoot = 'left' | 'right' | 'none'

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
  u: number
  stanceFoot: StanceFoot
  pose: PoseData
}

interface CustomMoveClip {
  id: string
  name: string
  durationSec: number
  impactU: number
  strikeLimb: StrikeLimb
  damage: number
  keyframes: Keyframe[]
}

interface SavedCharacterMeta {
  id: string
  name: string
  fileName: string
  heightM: number
  matchedBones: string[]
  missingBones: string[]
  hasEmbeddedClip: boolean
  savedAt: number
}

interface LoadedCharacterRuntime extends SavedCharacterMeta {
  object: THREE.Object3D
  mixer: THREE.AnimationMixer | null
  bones: Partial<Record<MixamoBoneKey, THREE.Object3D>>
  restQuats: Partial<Record<MixamoBoneKey, THREE.Quaternion>>
  restHipsPos: THREE.Vector3
  hipsScale: number
}

type MixamoBoneKey =
  | 'hips'
  | 'spine'
  | 'chest'
  | 'neck'
  | 'head'
  | 'leftShoulder'
  | 'leftArm'
  | 'leftForeArm'
  | 'leftHand'
  | 'rightShoulder'
  | 'rightArm'
  | 'rightForeArm'
  | 'rightHand'
  | 'leftUpLeg'
  | 'leftLeg'
  | 'leftFoot'
  | 'rightUpLeg'
  | 'rightLeg'
  | 'rightFoot'

const MIXAMO_BONE_SUFFIXES: Record<MixamoBoneKey, string> = {
  hips: 'Hips',
  spine: 'Spine',
  chest: 'Spine2',
  neck: 'Neck',
  head: 'Head',
  leftShoulder: 'LeftShoulder',
  leftArm: 'LeftArm',
  leftForeArm: 'LeftForeArm',
  leftHand: 'LeftHand',
  rightShoulder: 'RightShoulder',
  rightArm: 'RightArm',
  rightForeArm: 'RightForeArm',
  rightHand: 'RightHand',
  leftUpLeg: 'LeftUpLeg',
  leftLeg: 'LeftLeg',
  leftFoot: 'LeftFoot',
  rightUpLeg: 'RightUpLeg',
  rightLeg: 'RightLeg',
  rightFoot: 'RightFoot',
}

const REQUIRED_TEST_BONES: MixamoBoneKey[] = [
  'hips',
  'spine',
  'chest',
  'neck',
  'leftArm',
  'leftForeArm',
  'rightArm',
  'rightForeArm',
  'leftUpLeg',
  'leftLeg',
  'rightUpLeg',
  'rightLeg',
]

interface FighterRuntime {
  id: string
  name: string
  rig: BoxerRig
  customChar: LoadedCharacterRuntime | null
  pin: FootPinState
  hp: number
  maxHp: number
  stamina: number
  posX: number
  posZ: number
  facingYaw: number
  animState: AnimState
  activeCustomMove: CustomMoveClip | null
  moveElapsed: number
  hasDealtImpact: boolean
  knockedDown: boolean
  koProgress: number
  aiCooldown: number
  lastPose: PoseData
}

const DEFAULT_BUILT_IN_MOVES: AnimState[] = [
  'power_jab',
  'jab_cross',
  'combo_123',
  'combo_body_head',
  'overhand_right',
  'body_hook',
  'uppercut',
  'roundhouse_kick',
  'front_kick',
  'low_sweep',
  'gut_punch',
  'slip_hook',
  'check_hook',
]

const round3 = (n: number) => Math.round(n * 1000) / 1000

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

/**
 * Mirrors retargeted PoseData onto a Mixamo humanoid character's bones so you can test
 * compatibility and motion fidelity directly on your uploaded Mixamo character.
 */
const _tmpEuler = new THREE.Euler()
const _tmpQuat = new THREE.Quaternion()

function applyPoseToCustomMixamoCharacter(
  custom: LoadedCharacterRuntime,
  pose: PoseData,
  mirrorX = false
) {
  const sx = mirrorX ? -1 : 1
  const applyLocalEuler = (
    key: MixamoBoneKey,
    rx: number,
    ry: number,
    rz: number,
    weight = 0.85
  ) => {
    const bone = custom.bones[key]
    const rest = custom.restQuats[key]
    if (!bone || !rest) return
    _tmpEuler.set(rx * sx, ry * sx, rz * sx, 'XYZ')
    _tmpQuat.setFromEuler(_tmpEuler)
    bone.quaternion.copy(rest).multiply(_tmpQuat)
    if (weight < 1) {
      bone.quaternion.slerp(rest, 1 - weight)
    }
  }

  const hipsBone = custom.bones.hips
  if (hipsBone) {
    hipsBone.position.set(
      custom.restHipsPos.x + pose.hipPos.x * custom.hipsScale * sx,
      custom.restHipsPos.y + (pose.hipPos.y - 0.94) * custom.hipsScale,
      custom.restHipsPos.z + pose.hipPos.z * custom.hipsScale
    )
    applyLocalEuler('hips', pose.hips.x, pose.hips.y, pose.hips.z, 0.9)
  }

  applyLocalEuler('spine', pose.lowerSpine.x, pose.lowerSpine.y, pose.lowerSpine.z, 0.85)
  applyLocalEuler('chest', pose.chest.x, pose.chest.y, pose.chest.z, 0.85)
  applyLocalEuler('neck', pose.neck.x, pose.neck.y, pose.neck.z, 0.8)

  // Mixamo arm bones hang down (-Y in T-pose/A-pose), so map rig rotations into Mixamo local space
  applyLocalEuler('leftArm', -pose.leftShoulder.z, pose.leftShoulder.y, -pose.leftShoulder.x, 0.75)
  applyLocalEuler('leftForeArm', 0, Math.abs(pose.leftElbowX) * 0.75, 0, 0.8)

  applyLocalEuler('rightArm', -pose.rightShoulder.z, pose.rightShoulder.y, -pose.rightShoulder.x, 0.75)
  applyLocalEuler('rightForeArm', 0, -Math.abs(pose.rightElbowX) * 0.75, 0, 0.8)

  applyLocalEuler('leftUpLeg', -pose.leftHip.x, pose.leftHip.y, -pose.leftHip.z, 0.75)
  applyLocalEuler('leftLeg', -Math.abs(pose.leftKneeX) * 0.8, 0, 0, 0.8)
  applyLocalEuler('leftFoot', -pose.leftAnkleX * 0.6, 0, 0, 0.7)

  applyLocalEuler('rightUpLeg', -pose.rightHip.x, pose.rightHip.y, -pose.rightHip.z, 0.75)
  applyLocalEuler('rightLeg', -Math.abs(pose.rightKneeX) * 0.8, 0, 0, 0.8)
  applyLocalEuler('rightFoot', -pose.rightAnkleX * 0.6, 0, 0, 0.7)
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
  if (xAxis.lengthSq() < 1e-6) xAxis.set(1, 0, 0)
  else xAxis.normalize()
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

async function parseMixamoMoveFbx(
  file: File,
  rig: BoxerRig,
  maxTravelM = 1.65
): Promise<CustomMoveClip> {
  const buffer = await file.arrayBuffer()
  const fbx = new FBXLoader().parse(buffer, '')
  const clip = fbx.animations[0]
  if (!clip) {
    throw new Error('No animation clip inside FBX.')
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

  const prevPos = rig.root.position.clone()
  const prevRot = rig.root.rotation.clone()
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
  const scale =
    (rig.archetype.thighLen + rig.archetype.shinLen) / Math.max(0.01, mHips0.y - mFloorY)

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
    const ax = dx * cosY + dz * sinY
    const az = -dx * sinY + dz * cosY
    return new THREE.Vector3(-ax * scale, dy * scale, az * scale)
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

  const sampleCount = Math.min(44, Math.max(12, Math.round(clip.duration * 16)))
  const keyframes: Keyframe[] = []
  const limbScores: Record<StrikeLimb, number[]> = {
    leftFist: [],
    rightFist: [],
    leftFoot: [],
    rightFoot: [],
  }

  for (let i = 0; i < sampleCount; i++) {
    const u = round3(i / (sampleCount - 1))
    mixer.setTime(Math.min(clip.duration * 0.9999, u * clip.duration))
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

    p.hipPos = { x: round3(hips.x), y: round3(Math.max(0.24, hips.y)), z: round3(hips.z) }

    let pelvisRight = new THREE.Vector3(1, 0, 0)
    if (rLUpLeg && rRUpLeg) {
      const lHipPos = toRigSpace(rLUpLeg)
      const rHipPos = toRigSpace(rRUpLeg)
      pelvisRight = rHipPos.clone().sub(lHipPos).normalize()
      const torsoUp = chest.clone().sub(hips).normalize()
      const pelvisFwd = new THREE.Vector3().crossVectors(pelvisRight, torsoUp).normalize()
      const pelvisUp = new THREE.Vector3().crossVectors(pelvisFwd, pelvisRight).normalize()
      const hipEuler = new THREE.Euler().setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(pelvisRight, pelvisUp, pelvisFwd),
        'XYZ'
      )
      p.hips = { x: round3(hipEuler.x), y: round3(hipEuler.y), z: round3(hipEuler.z) }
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
    let twistY = 0
    if (rLArm && rRArm) {
      const shRight = toRigSpace(rRArm).sub(toRigSpace(rLArm))
      shRight.y = 0
      const pFlat = pelvisRight.clone()
      pFlat.y = 0
      if (shRight.lengthSq() > 1e-5 && pFlat.lengthSq() > 1e-5) {
        shRight.normalize()
        pFlat.normalize()
        twistY = Math.atan2(
          new THREE.Vector3().crossVectors(pFlat, shRight).y,
          THREE.MathUtils.clamp(pFlat.dot(shRight), -1, 1)
        )
      }
    }

    p.lowerSpine = {
      x: round3(upperBend.x * 0.45),
      y: round3(twistY * 0.35),
      z: round3(upperBend.z * 0.45),
    }
    rig.lowerSpine.rotation.set(p.lowerSpine.x, p.lowerSpine.y, p.lowerSpine.z)
    rig.root.updateMatrixWorld(true)

    p.chest = {
      x: round3(upperBend.x * 0.55),
      y: round3(twistY * 0.65),
      z: round3(upperBend.z * 0.55),
    }
    rig.chest.rotation.set(p.chest.x, p.chest.y, p.chest.z)
    rig.root.updateMatrixWorld(true)

    const headUp = headTop.clone().sub(head)
    p.neck = solveLocalEulerToward(
      rig.neck,
      new THREE.Vector3(0, 0.305, 0),
      headUp.lengthSq() > 1e-5 ? headUp : new THREE.Vector3(0, 1, 0)
    )
    rig.neck.rotation.set(p.neck.x, p.neck.y, p.neck.z)
    rig.root.updateMatrixWorld(true)

    if (rLArm && rLFore && rLHand) {
      const mSh = toRigSpace(rLArm)
      const mEl = toRigSpace(rLFore)
      const mWr = toRigSpace(rLHand)
      const armScale = boxerArmReach / Math.max(0.01, mEl.distanceTo(mSh) + mWr.distanceTo(mEl))
      const shW = new THREE.Vector3()
      rig.leftShoulder.getWorldPosition(shW)
      solveArmPoleIK(
        rig.leftShoulder,
        rig.leftElbow,
        shW.clone().add(mWr.clone().sub(mSh).multiplyScalar(armScale)),
        shW.clone().add(mEl.clone().sub(mSh).multiplyScalar(armScale)),
        boxerUpperArm,
        boxerForeArm,
        1
      )
      p.leftShoulder = {
        x: round3(rig.leftShoulder.rotation.x),
        y: round3(rig.leftShoulder.rotation.y),
        z: round3(rig.leftShoulder.rotation.z),
      }
      p.leftElbowX = round3(rig.leftElbow.rotation.x)
      limbScores.leftFist.push(mWr.distanceTo(chest))
    } else limbScores.leftFist.push(0)

    if (rRArm && rRFore && rRHand) {
      const mSh = toRigSpace(rRArm)
      const mEl = toRigSpace(rRFore)
      const mWr = toRigSpace(rRHand)
      const armScale = boxerArmReach / Math.max(0.01, mEl.distanceTo(mSh) + mWr.distanceTo(mEl))
      const shW = new THREE.Vector3()
      rig.rightShoulder.getWorldPosition(shW)
      solveArmPoleIK(
        rig.rightShoulder,
        rig.rightElbow,
        shW.clone().add(mWr.clone().sub(mSh).multiplyScalar(armScale)),
        shW.clone().add(mEl.clone().sub(mSh).multiplyScalar(armScale)),
        boxerUpperArm,
        boxerForeArm,
        1
      )
      p.rightShoulder = {
        x: round3(rig.rightShoulder.rotation.x),
        y: round3(rig.rightShoulder.rotation.y),
        z: round3(rig.rightShoulder.rotation.z),
      }
      p.rightElbowX = round3(rig.rightElbow.rotation.x)
      limbScores.rightFist.push(mWr.distanceTo(chest))
    } else limbScores.rightFist.push(0)

    let lAnkleY = restLeftAnkleY
    if (rLUpLeg && rLLeg && rLFoot) {
      const mHp = toRigSpace(rLUpLeg)
      const mKn = toRigSpace(rLLeg)
      const mAn = toRigSpace(rLFoot)
      lAnkleY = mAn.y
      limbScores.leftFoot.push(mAn.distanceTo(hips) + Math.max(0, mAn.y - 0.35) * 0.6)
      const legScale = boxerLegReach / Math.max(0.01, mKn.distanceTo(mHp) + mAn.distanceTo(mKn))
      const hpW = new THREE.Vector3()
      rig.leftHip.getWorldPosition(hpW)
      solveLegPoleIK(
        rig.leftHip,
        rig.leftKnee,
        hpW.clone().add(mAn.clone().sub(mHp).multiplyScalar(legScale)),
        hpW.clone().add(mKn.clone().sub(mHp).multiplyScalar(legScale)),
        boxerThigh,
        boxerShin
      )
      rig.root.updateMatrixWorld(true)
      p.leftHip = {
        x: round3(rig.leftHip.rotation.x),
        y: round3(rig.leftHip.rotation.y),
        z: round3(rig.leftHip.rotation.z),
      }
      p.leftKneeX = round3(rig.leftKnee.rotation.x)
      const liftBlend = THREE.MathUtils.smoothstep(
        Math.max(0, mAn.y - restLeftAnkleY),
        0.025,
        0.12
      )
      p.leftAnkleX = solveExactAnkleX(
        rig.leftKnee,
        (calcFootSlope(rLFoot, rLToe) - restLeftFootSlope) * liftBlend
      )
    } else limbScores.leftFoot.push(0)

    let rAnkleY = restRightAnkleY
    if (rRUpLeg && rRLeg && rRFoot) {
      const mHp = toRigSpace(rRUpLeg)
      const mKn = toRigSpace(rRLeg)
      const mAn = toRigSpace(rRFoot)
      rAnkleY = mAn.y
      limbScores.rightFoot.push(mAn.distanceTo(hips) + Math.max(0, mAn.y - 0.35) * 0.6)
      const legScale = boxerLegReach / Math.max(0.01, mKn.distanceTo(mHp) + mAn.distanceTo(mKn))
      const hpW = new THREE.Vector3()
      rig.rightHip.getWorldPosition(hpW)
      solveLegPoleIK(
        rig.rightHip,
        rig.rightKnee,
        hpW.clone().add(mAn.clone().sub(mHp).multiplyScalar(legScale)),
        hpW.clone().add(mKn.clone().sub(mHp).multiplyScalar(legScale)),
        boxerThigh,
        boxerShin
      )
      rig.root.updateMatrixWorld(true)
      p.rightHip = {
        x: round3(rig.rightHip.rotation.x),
        y: round3(rig.rightHip.rotation.y),
        z: round3(rig.rightHip.rotation.z),
      }
      p.rightKneeX = round3(rig.rightKnee.rotation.x)
      const liftBlend = THREE.MathUtils.smoothstep(
        Math.max(0, mAn.y - restRightAnkleY),
        0.025,
        0.12
      )
      p.rightAnkleX = solveExactAnkleX(
        rig.rightKnee,
        (calcFootSlope(rRFoot, rRToe) - restRightFootSlope) * liftBlend
      )
    } else limbScores.rightFoot.push(0)

    const stanceFoot: StanceFoot = lAnkleY <= rAnkleY ? 'left' : 'right'
    keyframes.push({ u, stanceFoot, pose: p })
  }

  if (maxTravelM > 0 && keyframes.length > 1) {
    let maxHoriz = 0
    for (const kf of keyframes) {
      maxHoriz = Math.max(maxHoriz, Math.hypot(kf.pose.hipPos.x, kf.pose.hipPos.z))
    }
    if (maxHoriz > maxTravelM) {
      const sXZ = maxTravelM / maxHoriz
      for (const kf of keyframes) {
        kf.pose.hipPos.x = round3(kf.pose.hipPos.x * sXZ)
        kf.pose.hipPos.z = round3(kf.pose.hipPos.z * sXZ)
      }
    }
  }

  let bestLimb: StrikeLimb = 'rightFist'
  let bestScore = -1
  let bestIdx = Math.floor(sampleCount * 0.5)
  ;(['leftFist', 'rightFist', 'leftFoot', 'rightFoot'] as StrikeLimb[]).forEach((limb) => {
    const arr = limbScores[limb]
    for (let i = 1; i < arr.length - 1; i++) {
      if (arr[i] > bestScore) {
        bestScore = arr[i]
        bestLimb = limb
        bestIdx = i
      }
    }
  })

  rig.root.position.copy(prevPos)
  rig.root.rotation.copy(prevRot)
  rig.root.updateMatrixWorld(true)

  const cleanName =
    file.name.replace(/\.fbx$/i, '').replace(/[_-]+/g, ' ').trim() || 'Mixamo Move'
  return {
    id: `move_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    durationSec: round3(Math.max(0.2, clip.duration)),
    impactU: keyframes[bestIdx]?.u ?? 0.5,
    strikeLimb: bestLimb,
    damage: bestLimb.includes('Foot') ? 22 : 16,
    keyframes,
  }
}

async function parseMixamoCharacterFbx(
  file: File,
  targetHeightM = 1.78
): Promise<LoadedCharacterRuntime> {
  const buffer = await file.arrayBuffer()
  const object = new FBXLoader().parse(buffer, '')
  const allNodes: THREE.Object3D[] = []

  object.traverse((child) => {
    allNodes.push(child)
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh
      mesh.castShadow = true
      mesh.receiveShadow = true
    }
  })

  object.position.set(0, 0, 0)
  object.rotation.set(0, 0, 0)
  object.scale.setScalar(1)
  object.updateMatrixWorld(true)

  const box = new THREE.Box3().setFromObject(object)
  const height = Math.max(0.2, box.max.y - box.min.y)
  const scale = targetHeightM / height
  object.scale.setScalar(scale)
  object.updateMatrixWorld(true)

  const scaledBox = new THREE.Box3().setFromObject(object)
  object.position.y = -scaledBox.min.y

  const bones: Partial<Record<MixamoBoneKey, THREE.Object3D>> = {}
  const restQuats: Partial<Record<MixamoBoneKey, THREE.Quaternion>> = {}
  const matchedBones: string[] = []
  const missingBones: string[] = []

  ;(Object.keys(MIXAMO_BONE_SUFFIXES) as MixamoBoneKey[]).forEach((key) => {
    const suffix = MIXAMO_BONE_SUFFIXES[key]
    const found = allNodes.find((o) => new RegExp(`(?:^|:|mixamorig\\d*)${suffix}$`).test(o.name))
    if (found) {
      bones[key] = found
      restQuats[key] = found.quaternion.clone()
      if (REQUIRED_TEST_BONES.includes(key)) matchedBones.push(suffix)
    } else if (REQUIRED_TEST_BONES.includes(key)) {
      missingBones.push(suffix)
    }
  })

  const restHipsPos = bones.hips ? bones.hips.position.clone() : new THREE.Vector3(0, 0.94, 0)
  const hipsScale = Math.max(0.01, restHipsPos.y / 0.94)

  const clip = object.animations?.[0] ?? null
  let mixer: THREE.AnimationMixer | null = null
  if (clip) {
    mixer = new THREE.AnimationMixer(object)
    const action = mixer.clipAction(clip)
    action.setLoop(THREE.LoopRepeat, Infinity)
    action.play()
  }

  const cleanName =
    file.name.replace(/\.fbx$/i, '').replace(/[_-]+/g, ' ').trim() || 'Mixamo Human'

  return {
    id: `char_${file.name.toLowerCase()}_${Math.round(height * 100)}`,
    name: cleanName,
    fileName: file.name,
    heightM: round3(height),
    matchedBones,
    missingBones,
    hasEmbeddedClip: Boolean(clip),
    savedAt: Date.now(),
    object,
    mixer,
    bones,
    restQuats,
    restHipsPos,
    hipsScale,
  }
}

const _ea = new THREE.Euler()
const _eb = new THREE.Euler()
const _qa = new THREE.Quaternion()
const _qb = new THREE.Quaternion()

function slerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  _ea.set(a.x, a.y, a.z, 'XYZ')
  _eb.set(b.x, b.y, b.z, 'XYZ')
  _qa.setFromEuler(_ea)
  _qb.setFromEuler(_eb)
  _qa.slerp(_qb, t)
  _ea.setFromQuaternion(_qa, 'XYZ')
  return { x: _ea.x, y: _ea.y, z: _ea.z }
}

function sampleCustomMove(
  move: CustomMoveClip,
  u: number
): { pose: PoseData; stanceFoot: StanceFoot } {
  const kfs = move.keyframes
  if (!kfs.length) return { pose: defaultIdlePose(), stanceFoot: 'left' }
  if (u <= kfs[0].u) return { pose: kfs[0].pose, stanceFoot: kfs[0].stanceFoot }
  if (u >= kfs[kfs.length - 1].u) {
    const last = kfs[kfs.length - 1]
    return { pose: last.pose, stanceFoot: last.stanceFoot }
  }
  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i]
    const b = kfs[i + 1]
    if (u >= a.u && u <= b.u) {
      const span = Math.max(0.0001, b.u - a.u)
      const rawT = (u - a.u) / span
      const t = rawT * rawT * (3 - 2 * rawT)
      return {
        stanceFoot: rawT < 0.5 ? a.stanceFoot : b.stanceFoot,
        pose: {
          hipPos: {
            x: THREE.MathUtils.lerp(a.pose.hipPos.x, b.pose.hipPos.x, t),
            y: THREE.MathUtils.lerp(a.pose.hipPos.y, b.pose.hipPos.y, t),
            z: THREE.MathUtils.lerp(a.pose.hipPos.z, b.pose.hipPos.z, t),
          },
          hips: slerpVec3(a.pose.hips, b.pose.hips, t),
          lowerSpine: slerpVec3(a.pose.lowerSpine, b.pose.lowerSpine, t),
          chest: slerpVec3(a.pose.chest, b.pose.chest, t),
          neck: slerpVec3(a.pose.neck, b.pose.neck, t),
          leftShoulder: slerpVec3(a.pose.leftShoulder, b.pose.leftShoulder, t),
          leftElbowX: THREE.MathUtils.lerp(a.pose.leftElbowX, b.pose.leftElbowX, t),
          rightShoulder: slerpVec3(a.pose.rightShoulder, b.pose.rightShoulder, t),
          rightElbowX: THREE.MathUtils.lerp(a.pose.rightElbowX, b.pose.rightElbowX, t),
          leftHip: slerpVec3(a.pose.leftHip, b.pose.leftHip, t),
          leftKneeX: THREE.MathUtils.lerp(a.pose.leftKneeX, b.pose.leftKneeX, t),
          leftAnkleX: THREE.MathUtils.lerp(a.pose.leftAnkleX, b.pose.leftAnkleX, t),
          rightHip: slerpVec3(a.pose.rightHip, b.pose.rightHip, t),
          rightKneeX: THREE.MathUtils.lerp(a.pose.rightKneeX, b.pose.rightKneeX, t),
          rightAnkleX: THREE.MathUtils.lerp(a.pose.rightAnkleX, b.pose.rightAnkleX, t),
        },
      }
    }
  }
  return { pose: kfs[0].pose, stanceFoot: kfs[0].stanceFoot }
}

function getLimbWorldPos(fighter: FighterRuntime, limb: StrikeLimb): THREE.Vector3 {
  fighter.rig.root.updateMatrixWorld(true)
  const out = new THREE.Vector3()
  if (limb === 'leftFist') fighter.rig.leftWrist.getWorldPosition(out)
  else if (limb === 'rightFist') fighter.rig.rightWrist.getWorldPosition(out)
  else if (limb === 'leftFoot') fighter.rig.leftAnkle.getWorldPosition(out)
  else fighter.rig.rightAnkle.getWorldPosition(out)
  return out
}

function getTorsoCenterWorld(fighter: FighterRuntime): THREE.Vector3 {
  fighter.rig.root.updateMatrixWorld(true)
  const out = new THREE.Vector3()
  fighter.rig.chest.getWorldPosition(out)
  return out
}

function loadSavedCharacterMetas(): SavedCharacterMeta[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(STORAGE_CHARS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function persistSavedCharacterMetas(list: SavedCharacterMeta[]) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_CHARS_KEY, JSON.stringify(list))
  } catch {
    // Ignore storage quota errors
  }
}

export default function MixamoCharacterAnimTrialPage() {
  const mountRef = useRef<HTMLDivElement>(null)
  const charLeftInputRef = useRef<HTMLInputElement>(null)
  const charRightInputRef = useRef<HTMLInputElement>(null)
  const moveInputRef = useRef<HTMLInputElement>(null)

  const [playing, setPlaying] = useState(true)
  const [envKey, setEnvKey] = useState<EnvPresetKey>('underground')
  const [cameraMode, setCameraMode] = useState<CameraMode>('auto')
  const [mirrorCustomRig, setMirrorCustomRig] = useState(false)
  const [statusBanner, setStatusBanner] = useState(
    'Upload & save Mixamo human characters, then test how they play your Mixamo animations.'
  )

  const [leftPreset] = useState<Participant>(() => PARTICIPANTS[0])
  const [rightPreset] = useState<Participant>(() => PARTICIPANTS[1] ?? PARTICIPANTS[0])

  const [savedMetas, setSavedMetas] = useState<SavedCharacterMeta[]>([])
  const [loadedCharacters, setLoadedCharacters] = useState<Record<string, LoadedCharacterRuntime>>({})
  const [leftCharId, setLeftCharId] = useState<string>('builtin')
  const [rightCharId, setRightCharId] = useState<string>('builtin')

  const [customMoves, setCustomMoves] = useState<CustomMoveClip[]>([])
  const [enabledBuiltInMoves, setEnabledBuiltInMoves] = useState<AnimState[]>(DEFAULT_BUILT_IN_MOVES)
  const [enabledCustomMoveIds, setEnabledCustomMoveIds] = useState<string[]>([])
  const [useOnlyUploadedMoves, setUseOnlyUploadedMoves] = useState(false)

  const [hudState, setHudState] = useState({
    leftName: PARTICIPANTS[0].archetype.name,
    leftHp: 100,
    leftMaxHp: 100,
    leftStamina: 100,
    leftAction: 'idle_guard',
    rightName: (PARTICIPANTS[1] ?? PARTICIPANTS[0]).archetype.name,
    rightHp: 100,
    rightMaxHp: 100,
    rightStamina: 100,
    rightAction: 'idle_guard',
    winner: null as string | null,
    roundSec: 0,
  })

  useEffect(() => {
    setSavedMetas(loadSavedCharacterMetas())
  }, [])

  const playingRef = useRef(playing)
  playingRef.current = playing
  const envRef = useRef(envKey)
  envRef.current = envKey
  const camModeRef = useRef(cameraMode)
  camModeRef.current = cameraMode
  const mirrorRef = useRef(mirrorCustomRig)
  mirrorRef.current = mirrorCustomRig

  const customMovesRef = useRef(customMoves)
  customMovesRef.current = customMoves
  const enabledBuiltInRef = useRef(enabledBuiltInMoves)
  enabledBuiltInRef.current = enabledBuiltInMoves
  const enabledCustomIdsRef = useRef(enabledCustomMoveIds)
  enabledCustomIdsRef.current = enabledCustomMoveIds
  const onlyUploadedRef = useRef(useOnlyUploadedMoves)
  onlyUploadedRef.current = useOnlyUploadedMoves

  const fightersRef = useRef<{ left: FighterRuntime; right: FighterRuntime } | null>(null)
  const winnerRef = useRef<string | null>(null)
  const roundSecRef = useRef(0)

  const activeLeftCustom = leftCharId !== 'builtin' ? loadedCharacters[leftCharId] ?? null : null
  const activeRightCustom = rightCharId !== 'builtin' ? loadedCharacters[rightCharId] ?? null : null

  const attachCharacterToSide = (
    side: 'left' | 'right',
    entry: LoadedCharacterRuntime | null
  ) => {
    const pair = fightersRef.current
    if (!pair) return
    const f = pair[side]

    if (f.customChar && f.customChar.object.parent) {
      f.customChar.object.parent.remove(f.customChar.object)
    }

    f.customChar = entry
    if (entry) {
      f.name = entry.name
      f.rig.root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          obj.visible = false
        }
      })
      f.rig.root.add(entry.object)
      const compatMsg =
        entry.missingBones.length === 0
          ? `12/12 core Mixamo bones matched (${entry.name})`
          : `Matched ${entry.matchedBones.length}/12 bones; missing: ${entry.missingBones.join(', ')}`
      setStatusBanner(compatMsg)
    } else {
      const preset = side === 'left' ? leftPreset : rightPreset
      f.name = preset.archetype.name
      f.rig.root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          obj.visible = true
        }
      })
    }
  }

  const handleCharacterUpload = async (
    side: 'left' | 'right',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    setStatusBanner(`Parsing & saving Mixamo character ${file.name}...`)
    try {
      const loaded = await parseMixamoCharacterFbx(file, 1.78)
      setLoadedCharacters((prev) => ({ ...prev, [loaded.id]: loaded }))

      const meta: SavedCharacterMeta = {
        id: loaded.id,
        name: loaded.name,
        fileName: loaded.fileName,
        heightM: loaded.heightM,
        matchedBones: loaded.matchedBones,
        missingBones: loaded.missingBones,
        hasEmbeddedClip: loaded.hasEmbeddedClip,
        savedAt: loaded.savedAt,
      }

      setSavedMetas((prev) => {
        const filtered = prev.filter((item) => item.id !== meta.id)
        const next = [meta, ...filtered]
        persistSavedCharacterMetas(next)
        return next
      })

      if (side === 'left') {
        setLeftCharId(loaded.id)
        attachCharacterToSide('left', loaded)
      } else {
        setRightCharId(loaded.id)
        attachCharacterToSide('right', loaded)
      }
    } catch (err) {
      console.error(err)
      setStatusBanner(`Failed to parse character FBX: ${file.name}`)
    }
  }

  const handleSelectCharacter = (side: 'left' | 'right', id: string) => {
    if (side === 'left') setLeftCharId(id)
    else setRightCharId(id)

    if (id === 'builtin') {
      attachCharacterToSide(side, null)
      return
    }

    const found = loadedCharacters[id]
    if (found) {
      attachCharacterToSide(side, found)
    } else {
      const meta = savedMetas.find((m) => m.id === id)
      setStatusBanner(
        meta
          ? `"${meta.name}" is saved in roster — click Upload .FBX (${meta.fileName}) to bind its mesh & skeleton in this session.`
          : 'Character not loaded in session.'
      )
      attachCharacterToSide(side, null)
    }
  }

  const handleDeleteSavedCharacter = (id: string) => {
    setSavedMetas((prev) => {
      const next = prev.filter((m) => m.id !== id)
      persistSavedCharacterMetas(next)
      return next
    })
    if (leftCharId === id) {
      setLeftCharId('builtin')
      attachCharacterToSide('left', null)
    }
    if (rightCharId === id) {
      setRightCharId('builtin')
      attachCharacterToSide('right', null)
    }
  }

  const handleMoveUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''
    const rig = fightersRef.current?.left.rig
    if (!files.length || !rig) return

    setStatusBanner(`Importing ${files.length} Mixamo animation clip(s)...`)
    const added: CustomMoveClip[] = []
    for (const file of files) {
      try {
        const move = await parseMixamoMoveFbx(file, rig, 1.65)
        added.push(move)
      } catch (err) {
        console.error(`Move import failed for ${file.name}:`, err)
      }
    }

    if (added.length > 0) {
      setCustomMoves((prev) => [...prev, ...added])
      setEnabledCustomMoveIds((prev) => [...prev, ...added.map((m) => m.id)])
      setStatusBanner(`Imported ${added.length} move(s): ${added.map((m) => m.name).join(', ')}`)
    } else {
      setStatusBanner('No valid animation clips found in uploaded FBX.')
    }
  }

  const triggerMoveOnFighter = (
    side: 'left' | 'right',
    kind: 'builtin' | 'custom',
    idOrState: string
  ) => {
    const pair = fightersRef.current
    if (!pair || winnerRef.current) return
    const actor = side === 'left' ? pair.left : pair.right
    if (actor.knockedDown) return

    actor.moveElapsed = 0
    actor.hasDealtImpact = false
    if (kind === 'custom') {
      const mv = customMovesRef.current.find((m) => m.id === idOrState)
      if (mv) {
        actor.activeCustomMove = mv
        actor.animState = 'power_jab'
        actor.stamina = Math.max(0, actor.stamina - 10)
      }
    } else {
      actor.activeCustomMove = null
      actor.animState = idOrState as AnimState
      actor.stamina = Math.max(0, actor.stamina - 8)
    }
  }

  const resetMatch = () => {
    const pair = fightersRef.current
    if (!pair) return
    winnerRef.current = null
    roundSecRef.current = 0

    const resetOne = (f: FighterRuntime, x: number, yaw: number) => {
      f.hp = f.maxHp
      f.stamina = 100
      f.posX = x
      f.posZ = 0
      f.facingYaw = yaw
      f.animState = 'idle_guard'
      f.activeCustomMove = null
      f.moveElapsed = 0
      f.hasDealtImpact = false
      f.knockedDown = false
      f.koProgress = 0
      f.aiCooldown = 0.6
      f.pin.worldPos.set(x, FLOOR_SURFACE_Y, 0)
      f.pin.hasLockedFoot = false
    }

    resetOne(pair.left, -0.85, Math.PI * 0.5)
    resetOne(pair.right, 0.85, -Math.PI * 0.5)
    setStatusBanner('Bout reset — testing character & animation compatibility.')
  }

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
    camera.position.set(0, 1.9, 3.6)
    scene.add(camera)

    const director = new DirectorBot({
      scene,
      camera,
      renderer,
      canvasY: CANVAS_Y,
      arenaRadius: ARENA_RADIUS,
      initialEnv: envRef.current,
    })

    const rigA = buildBoxer(scene, leftPreset.archetype)
    const rigB = buildBoxer(scene, rightPreset.archetype)
    director.registerFighter(rigA)
    director.registerFighter(rigB)

    const leftFighter: FighterRuntime = {
      id: leftPreset.id,
      name: leftPreset.archetype.name,
      rig: rigA,
      customChar: null,
      pin: createFootPinState(FLOOR_SURFACE_Y, -0.85, 0, Math.PI * 0.5),
      hp: 100,
      maxHp: 100,
      stamina: 100,
      posX: -0.85,
      posZ: 0,
      facingYaw: Math.PI * 0.5,
      animState: 'idle_guard',
      activeCustomMove: null,
      moveElapsed: 0,
      hasDealtImpact: false,
      knockedDown: false,
      koProgress: 0,
      aiCooldown: 0.7,
      lastPose: defaultIdlePose(),
    }

    const rightFighter: FighterRuntime = {
      id: rightPreset.id,
      name: rightPreset.archetype.name,
      rig: rigB,
      customChar: null,
      pin: createFootPinState(FLOOR_SURFACE_Y, 0.85, 0, -Math.PI * 0.5),
      hp: 100,
      maxHp: 100,
      stamina: 100,
      posX: 0.85,
      posZ: 0,
      facingYaw: -Math.PI * 0.5,
      animState: 'idle_guard',
      activeCustomMove: null,
      moveElapsed: 0,
      hasDealtImpact: false,
      knockedDown: false,
      koProgress: 0,
      aiCooldown: 0.9,
      lastPose: defaultIdlePose(),
    }

    fightersRef.current = { left: leftFighter, right: rightFighter }

    let appliedEnv = envRef.current
    let simTime = 0
    let lastFrame = performance.now()
    let lastUiSync = 0

    const chooseNextMove = (actor: FighterRuntime) => {
      const customPool = customMovesRef.current.filter((m) =>
        enabledCustomIdsRef.current.includes(m.id)
      )
      const builtInPool = enabledBuiltInRef.current

      if (onlyUploadedRef.current && customPool.length > 0) {
        const picked = customPool[Math.floor(Math.random() * customPool.length)]
        actor.activeCustomMove = picked
        actor.animState = 'power_jab'
        actor.moveElapsed = 0
        actor.hasDealtImpact = false
        actor.stamina = Math.max(0, actor.stamina - 10)
        return
      }

      const combinedCount = customPool.length + builtInPool.length
      if (combinedCount === 0) return

      const idx = Math.floor(Math.random() * combinedCount)
      if (idx < customPool.length) {
        actor.activeCustomMove = customPool[idx]
        actor.animState = 'power_jab'
      } else {
        actor.activeCustomMove = null
        actor.animState = builtInPool[idx - customPool.length]
      }
      actor.moveElapsed = 0
      actor.hasDealtImpact = false
      actor.stamina = Math.max(0, actor.stamina - 8)
    }

    const stepFighter = (actor: FighterRuntime, opponent: FighterRuntime, dt: number) => {
      actor.stamina = Math.min(100, actor.stamina + dt * 14)

      if (actor.knockedDown) {
        actor.koProgress = Math.min(1, actor.koProgress + dt * 1.4)
        applyKnockdownFallPose(actor.rig, actor.koProgress)
        actor.rig.root.position.set(actor.posX, FLOOR_SURFACE_Y, actor.posZ)
        actor.rig.root.rotation.set(0, actor.facingYaw, 0)
        enforceFloorContact(actor.rig, FLOOR_SURFACE_Y, true)
        actor.lastPose = samplePoseFromRig(actor.rig)
        if (actor.customChar) {
          applyPoseToCustomMixamoCharacter(actor.customChar, actor.lastPose, mirrorRef.current)
        }
        return
      }

      const dx = opponent.posX - actor.posX
      const dz = opponent.posZ - actor.posZ
      const dist = Math.hypot(dx, dz)
      actor.facingYaw = Math.atan2(dx, dz)

      let stanceFoot: StanceFoot = 'left'

      if (actor.activeCustomMove) {
        actor.moveElapsed += dt
        const mv = actor.activeCustomMove
        const u = Math.min(1, actor.moveElapsed / Math.max(0.15, mv.durationSec))
        const sampled = sampleCustomMove(mv, u)
        stanceFoot = sampled.stanceFoot
        applyPoseDataToRig(actor.rig, sampled.pose)
        actor.lastPose = sampled.pose

        if (u > 0.15 && u < 0.7 && dist > 0.78) {
          const stepSpeed = 1.65 * dt
          actor.posX = THREE.MathUtils.clamp(
            actor.posX + (dx / Math.max(0.01, dist)) * stepSpeed,
            -RING_WALK_LIMIT,
            RING_WALK_LIMIT
          )
          actor.posZ = THREE.MathUtils.clamp(
            actor.posZ + (dz / Math.max(0.01, dist)) * stepSpeed,
            -RING_WALK_LIMIT,
            RING_WALK_LIMIT
          )
        }

        if (!actor.hasDealtImpact && u >= mv.impactU && !winnerRef.current) {
          actor.hasDealtImpact = true
          const limbW = getLimbWorldPos(actor, mv.strikeLimb)
          const torsoW = getTorsoCenterWorld(opponent)
          if (limbW.distanceTo(torsoW) <= 1.25 || dist <= 1.35) {
            opponent.hp = Math.max(0, opponent.hp - mv.damage)
            const hitDir = new THREE.Vector3(dx, 0.25, dz).normalize()
            director.onImpact({
              pos: torsoW,
              dir: hitDir,
              severity: mv.damage >= 20 ? 'crushing' : 'heavy',
            })
            if (opponent.hp <= 0 && !opponent.knockedDown) {
              opponent.knockedDown = true
              opponent.koProgress = 0
              winnerRef.current = actor.name
              director.onMatSlam(new THREE.Vector3(opponent.posX, FLOOR_SURFACE_Y, opponent.posZ))
              setStatusBanner(`${actor.name} wins by KO!`)
            }
          }
        }

        if (u >= 1) {
          actor.activeCustomMove = null
          actor.animState = 'idle_guard'
          actor.moveElapsed = 0
          actor.aiCooldown = 0.45 + Math.random() * 0.45
        }
      } else if (actor.animState !== 'idle_guard' && actor.animState !== 'walk_natural') {
        actor.moveElapsed += dt
        const dur = 0.48
        const u = Math.min(1, actor.moveElapsed / dur)
        const targetVec = new THREE.Vector3(opponent.posX, FLOOR_SURFACE_Y + 1.15, opponent.posZ)
        stanceFoot = applyBoxerPose(
          actor.rig,
          actor.moveElapsed,
          actor.animState,
          0.45,
          undefined,
          targetVec,
          { animDuration: dur }
        )
        actor.lastPose = samplePoseFromRig(actor.rig)

        const pulse = Math.max(
          ballisticPunchCurve(u),
          coilCurve(u, 0.2, 0.35),
          kineticPhase(u, 0.15, 1.3)
        )
        if (!actor.hasDealtImpact && pulse > 0.78 && !winnerRef.current) {
          actor.hasDealtImpact = true
          if (dist <= 1.35) {
            const dmg =
              actor.animState.includes('kick') || actor.animState.includes('overhand') ? 18 : 11
            opponent.hp = Math.max(0, opponent.hp - dmg)
            const torsoW = getTorsoCenterWorld(opponent)
            const hitDir = new THREE.Vector3(dx, 0.2, dz).normalize()
            director.onImpact({
              pos: torsoW,
              dir: hitDir,
              severity: dmg >= 18 ? 'heavy' : 'light',
            })
            if (opponent.hp <= 0 && !opponent.knockedDown) {
              opponent.knockedDown = true
              opponent.koProgress = 0
              winnerRef.current = actor.name
              director.onMatSlam(new THREE.Vector3(opponent.posX, FLOOR_SURFACE_Y, opponent.posZ))
              setStatusBanner(`${actor.name} wins by KO!`)
            }
          }
        }

        if (u >= 1) {
          actor.animState = 'idle_guard'
          actor.moveElapsed = 0
          actor.aiCooldown = 0.4 + Math.random() * 0.45
        }
      } else if (!winnerRef.current) {
        actor.aiCooldown -= dt
        if (dist > 1.05) {
          actor.animState = 'walk_natural'
          const walkSpeed = 1.25 * dt
          actor.posX = THREE.MathUtils.clamp(
            actor.posX + (dx / Math.max(0.01, dist)) * walkSpeed,
            -RING_WALK_LIMIT,
            RING_WALK_LIMIT
          )
          actor.posZ = THREE.MathUtils.clamp(
            actor.posZ + (dz / Math.max(0.01, dist)) * walkSpeed,
            -RING_WALK_LIMIT,
            RING_WALK_LIMIT
          )
          stanceFoot = applyBoxerPose(actor.rig, simTime, 'walk_natural', 0.35)
        } else {
          actor.animState = 'idle_guard'
          stanceFoot = applyBoxerPose(actor.rig, simTime, 'idle_guard', 0.35)
          if (actor.aiCooldown <= 0) {
            chooseNextMove(actor)
          }
        }
        actor.lastPose = samplePoseFromRig(actor.rig)
      } else {
        stanceFoot = applyBoxerPose(actor.rig, simTime, 'idle_guard', 0.3)
        actor.lastPose = samplePoseFromRig(actor.rig)
      }

      actor.pin.worldPos.set(actor.posX, FLOOR_SURFACE_Y, actor.posZ)
      pinStanceFootAndGround(
        actor.rig,
        stanceFoot,
        actor.pin,
        FLOOR_SURFACE_Y,
        RING_WALK_LIMIT,
        actor.facingYaw,
        0.55
      )

      if (actor.customChar) {
        applyPoseToCustomMixamoCharacter(actor.customChar, actor.lastPose, mirrorRef.current)
      }
    }

    const animate = (now: number) => {
      if (cancelled) return
      raf = requestAnimationFrame(animate)

      const rawDt = Math.min((now - lastFrame) / 1000, 0.05)
      lastFrame = now

      if (envRef.current !== appliedEnv) {
        appliedEnv = envRef.current
        director.setEnvironment(appliedEnv)
      }

      if (playingRef.current) {
        simTime += rawDt
        if (!winnerRef.current) {
          roundSecRef.current += rawDt
        }
        stepFighter(leftFighter, rightFighter, rawDt)
        stepFighter(rightFighter, leftFighter, rawDt)
      }

      director.update(rawDt, simTime, {
        fighterA: leftFighter.rig,
        fighterB: rightFighter.rig,
        cameraMode: camModeRef.current,
        isDefenderDown: leftFighter.knockedDown || rightFighter.knockedDown,
        cutIndex: 0,
      })

      renderer.render(scene, camera)

      if (now - lastUiSync > 90) {
        lastUiSync = now
        setHudState({
          leftName: leftFighter.name,
          leftHp: leftFighter.hp,
          leftMaxHp: leftFighter.maxHp,
          leftStamina: leftFighter.stamina,
          leftAction: leftFighter.activeCustomMove
            ? `FBX: ${leftFighter.activeCustomMove.name}`
            : leftFighter.animState,
          rightName: rightFighter.name,
          rightHp: rightFighter.hp,
          rightMaxHp: rightFighter.maxHp,
          rightStamina: rightFighter.stamina,
          rightAction: rightFighter.activeCustomMove
            ? `FBX: ${rightFighter.activeCustomMove.name}`
            : rightFighter.animState,
          winner: winnerRef.current,
          roundSec: roundSecRef.current,
        })
      }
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
      window.removeEventListener('resize', onResize)
      director.dispose()
      renderer.dispose()
      mount.innerHTML = ''
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const toggleBuiltInMove = (m: AnimState) => {
    setEnabledBuiltInMoves((prev) =>
      prev.includes(m) ? prev.filter((item) => item !== m) : [...prev, m]
    )
  }

  const toggleCustomMove = (id: string) => {
    setEnabledCustomMoveIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
  }

  const inspectedChar = activeLeftCustom ?? activeRightCustom

  return (
    <div className="fixed inset-0 z-[9999] w-screen h-[100dvh] bg-black overflow-hidden font-sans select-none text-white">
      <div ref={mountRef} className="w-full h-full" />

      {/* Hidden File Inputs */}
      <input
        ref={charLeftInputRef}
        type="file"
        accept=".fbx"
        onChange={(e) => handleCharacterUpload('left', e)}
        className="hidden"
      />
      <input
        ref={charRightInputRef}
        type="file"
        accept=".fbx"
        onChange={(e) => handleCharacterUpload('right', e)}
        className="hidden"
      />
      <input
        ref={moveInputRef}
        type="file"
        accept=".fbx"
        multiple
        onChange={handleMoveUpload}
        className="hidden"
      />

      {/* Top HUD */}
      <div className="pointer-events-none absolute top-3 left-3 right-3 flex items-start justify-between gap-2 z-10">
        <div className="w-72 bg-slate-950/85 backdrop-blur border border-sky-400/40 rounded-xl p-2.5">
          <div className="flex items-center justify-between text-xs font-black">
            <span className="text-sky-300 truncate">{hudState.leftName}</span>
            <span className="font-mono text-slate-300">{Math.ceil(hudState.leftHp)} HP</span>
          </div>
          <div className="w-full h-2 bg-slate-800 rounded overflow-hidden mt-1">
            <div
              className="h-full bg-gradient-to-r from-sky-500 to-cyan-300 transition-all duration-100"
              style={{ width: `${(hudState.leftHp / hudState.leftMaxHp) * 100}%` }}
            />
          </div>
          <div className="w-full h-1 bg-slate-900 rounded overflow-hidden mt-1">
            <div
              className="h-full bg-amber-400 transition-all duration-75"
              style={{ width: `${hudState.leftStamina}%` }}
            />
          </div>
          <div className="text-[10px] font-mono text-amber-300 mt-1 truncate">
            {hudState.leftAction}
          </div>
        </div>

        <div className="bg-slate-950/90 backdrop-blur border border-amber-400/50 rounded-xl px-4 py-2 text-center max-w-md">
          <div className="text-[10px] font-black tracking-widest text-amber-400 uppercase">
            MIXAMO CHARACTER + ANIMATION LAB
          </div>
          <div className="text-xl font-mono font-black">
            {Math.floor(hudState.roundSec / 60)}:
            {String(Math.floor(hudState.roundSec % 60)).padStart(2, '0')}
          </div>
          <div className="text-[11px] text-slate-200 truncate">{statusBanner}</div>
        </div>

        <div className="w-72 bg-slate-950/85 backdrop-blur border border-orange-500/40 rounded-xl p-2.5">
          <div className="flex items-center justify-between text-xs font-black">
            <span className="font-mono text-slate-300">{Math.ceil(hudState.rightHp)} HP</span>
            <span className="text-orange-400 truncate">{hudState.rightName}</span>
          </div>
          <div className="w-full h-2 bg-slate-800 rounded overflow-hidden mt-1">
            <div
              className="h-full bg-gradient-to-l from-red-600 to-orange-400 transition-all duration-100 ml-auto"
              style={{ width: `${(hudState.rightHp / hudState.rightMaxHp) * 100}%` }}
            />
          </div>
          <div className="w-full h-1 bg-slate-900 rounded overflow-hidden mt-1">
            <div
              className="h-full bg-amber-400 transition-all duration-75 ml-auto"
              style={{ width: `${hudState.rightStamina}%` }}
            />
          </div>
          <div className="text-[10px] font-mono text-amber-300 mt-1 text-right truncate">
            {hudState.rightAction}
          </div>
        </div>
      </div>

      {/* Left Panel: Upload, Save & Test Mixamo Human Characters */}
      <div className="absolute left-3 top-28 bottom-16 w-80 bg-slate-950/88 backdrop-blur border border-white/15 rounded-xl p-3 z-10 flex flex-col gap-2.5 overflow-y-auto">
        <div className="text-[10px] font-black uppercase tracking-widest text-amber-400">
          1. MIXAMO HUMANS ({savedMetas.length} SAVED)
        </div>

        <div className="space-y-1.5 bg-sky-950/25 border border-sky-400/30 rounded-lg p-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black text-sky-300">Left Fighter</span>
            <button
              onClick={() => charLeftInputRef.current?.click()}
              className="px-2 py-0.5 rounded bg-sky-500 hover:bg-sky-400 text-black text-[10px] font-black"
            >
              Upload & Save .FBX
            </button>
          </div>
          <select
            value={leftCharId}
            onChange={(e) => handleSelectCharacter('left', e.target.value)}
            className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1 text-xs text-white"
          >
            <option value="builtin">Default Rig: {leftPreset.archetype.name}</option>
            {savedMetas.map((m) => (
              <option key={m.id} value={m.id}>
                {loadedCharacters[m.id] ? '● ' : '○ '}
                {m.name} ({m.matchedBones.length}/12 bones)
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5 bg-orange-950/25 border border-orange-500/30 rounded-lg p-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black text-orange-300">Right Fighter</span>
            <button
              onClick={() => charRightInputRef.current?.click()}
              className="px-2 py-0.5 rounded bg-orange-500 hover:bg-orange-400 text-black text-[10px] font-black"
            >
              Upload & Save .FBX
            </button>
          </div>
          <select
            value={rightCharId}
            onChange={(e) => handleSelectCharacter('right', e.target.value)}
            className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1 text-xs text-white"
          >
            <option value="builtin">Default Rig: {rightPreset.archetype.name}</option>
            {savedMetas.map((m) => (
              <option key={m.id} value={m.id}>
                {loadedCharacters[m.id] ? '● ' : '○ '}
                {m.name} ({m.matchedBones.length}/12 bones)
              </option>
            ))}
          </select>
        </div>

        {/* Saved Roster List */}
        {savedMetas.length > 0 && (
          <div className="space-y-1 bg-black/40 border border-white/10 rounded-lg p-2">
            <div className="text-[9px] font-black uppercase tracking-wider text-slate-400">
              Saved Roster (● Ready · ○ Re-pick .FBX)
            </div>
            {savedMetas.map((m) => {
              const isReady = Boolean(loadedCharacters[m.id])
              return (
                <div
                  key={m.id}
                  className="flex items-center justify-between gap-1 text-[10px] bg-slate-900/80 rounded px-2 py-1"
                >
                  <button
                    onClick={() => handleSelectCharacter('left', m.id)}
                    className="truncate text-left flex-1 font-bold text-slate-200 hover:text-sky-300"
                    title={m.fileName}
                  >
                    {isReady ? '● ' : '○ '}
                    {m.name}
                  </button>
                  <span className="font-mono text-[9px] text-emerald-300 shrink-0">
                    {m.matchedBones.length}/12
                  </span>
                  <button
                    onClick={() => handleDeleteSavedCharacter(m.id)}
                    className="text-slate-500 hover:text-red-400 px-1"
                    title="Remove from saved roster"
                  >
                    ×
                  </button>
                </div>
              )
            })}
          </div>
        )}

        {/* Bone Compatibility & Retargeting Diagnostic */}
        <div className="bg-black/50 border border-amber-500/30 rounded-lg p-2 space-y-1.5">
          <div className="text-[9px] font-black uppercase tracking-wider text-amber-300">
            Mixamo Compatibility Check
          </div>
          {inspectedChar ? (
            <>
              <div className="text-[10px] text-slate-200 font-mono">
                {inspectedChar.name} · {inspectedChar.heightM}m ·{' '}
                {inspectedChar.matchedBones.length}/12 bones
              </div>
              {inspectedChar.missingBones.length > 0 ? (
                <div className="text-[10px] text-amber-400 font-mono">
                  Missing: {inspectedChar.missingBones.join(', ')}
                </div>
              ) : (
                <div className="text-[10px] text-emerald-300">
                  All core Mixamo limb & spine bones detected.
                </div>
              )}
              <label className="flex items-center justify-between text-[10px] text-slate-300 pt-1 border-t border-white/10 cursor-pointer">
                <span>Mirror X axis on custom rig</span>
                <input
                  type="checkbox"
                  checked={mirrorCustomRig}
                  onChange={(e) => setMirrorCustomRig(e.target.checked)}
                  className="accent-amber-400"
                />
              </label>
            </>
          ) : (
            <div className="text-[10px] text-slate-400">
              Upload a Mixamo character .FBX to verify bone mapping and test how your Mixamo animations drive its skeleton.
            </div>
          )}
        </div>

        <div className="flex gap-1.5 mt-auto">
          <button
            onClick={() => setPlaying((p) => !p)}
            className={`flex-1 py-1.5 rounded-lg text-xs font-black ${
              playing ? 'bg-amber-500 text-black' : 'bg-emerald-600 text-white'
            }`}
          >
            {playing ? 'Pause' : 'Play'}
          </button>
          <button
            onClick={resetMatch}
            className="flex-1 py-1.5 rounded-lg text-xs font-black bg-red-600 hover:bg-red-500 text-white"
          >
            Reset Fight
          </button>
        </div>
      </div>

      {/* Right Panel: Upload & Test Mixamo Animations */}
      <div className="absolute right-3 top-28 bottom-16 w-80 bg-slate-950/88 backdrop-blur border border-white/15 rounded-xl p-3 z-10 flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-black uppercase tracking-widest text-emerald-400">
            2. MIXAMO MOVES ({customMoves.length})
          </span>
          <button
            onClick={() => moveInputRef.current?.click()}
            className="px-2.5 py-1 rounded bg-emerald-500 hover:bg-emerald-400 text-black text-[10px] font-black"
          >
            + Upload FBX Moves
          </button>
        </div>

        <label className="flex items-center justify-between text-[11px] bg-white/5 border border-white/10 rounded-lg px-2.5 py-1.5 cursor-pointer">
          <span className="text-slate-200 font-bold">Fight using ONLY uploaded moves</span>
          <input
            type="checkbox"
            checked={useOnlyUploadedMoves}
            onChange={(e) => setUseOnlyUploadedMoves(e.target.checked)}
            className="accent-emerald-400"
          />
        </label>

        <div className="space-y-1.5 overflow-y-auto pr-1 flex-1">
          {customMoves.length === 0 ? (
            <div className="text-[11px] text-slate-400 bg-black/40 border border-dashed border-white/15 rounded-lg p-3 text-center">
              Upload Mixamo animation `.fbx` files and press <span className="text-sky-300 font-bold">L</span> or{' '}
              <span className="text-orange-300 font-bold">R</span> to test them on your uploaded character.
            </div>
          ) : (
            customMoves.map((mv) => {
              const active = enabledCustomMoveIds.includes(mv.id)
              return (
                <div
                  key={mv.id}
                  className="bg-slate-900/90 border border-white/10 rounded-lg p-2 flex items-center justify-between gap-1.5"
                >
                  <button
                    onClick={() => toggleCustomMove(mv.id)}
                    className="flex items-center gap-1.5 min-w-0 text-left"
                  >
                    <span
                      className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                        active ? 'bg-emerald-400' : 'bg-slate-600'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-white truncate">{mv.name}</div>
                      <div className="text-[9px] text-slate-400 font-mono">
                        {mv.durationSec}s · {mv.strikeLimb} · {mv.damage} DMG
                      </div>
                    </div>
                  </button>
                  <div className="flex gap-1 shrink-0">
                    <button
                      onClick={() => triggerMoveOnFighter('left', 'custom', mv.id)}
                      className="px-1.5 py-0.5 rounded bg-sky-500/25 hover:bg-sky-500/40 text-sky-200 border border-sky-400/40 text-[9px] font-black"
                      title="Test move on Left fighter"
                    >
                      L
                    </button>
                    <button
                      onClick={() => triggerMoveOnFighter('right', 'custom', mv.id)}
                      className="px-1.5 py-0.5 rounded bg-orange-500/25 hover:bg-orange-500/40 text-orange-200 border border-orange-500/40 text-[9px] font-black"
                      title="Test move on Right fighter"
                    >
                      R
                    </button>
                  </div>
                </div>
              )
            })
          )}

          <div className="pt-2 border-t border-white/10">
            <div className="text-[9px] font-black uppercase tracking-wider text-slate-400 mb-1">
              Built-in Moves (Test on L / R)
            </div>
            <div className="flex flex-wrap gap-1">
              {DEFAULT_BUILT_IN_MOVES.map((m) => {
                const on = enabledBuiltInMoves.includes(m)
                return (
                  <button
                    key={m}
                    onClick={() => toggleBuiltInMove(m)}
                    className={`px-1.5 py-0.5 rounded text-[9px] font-mono border ${
                      on
                        ? 'bg-amber-500/20 text-amber-300 border-amber-400/40'
                        : 'bg-slate-900 text-slate-500 border-white/10'
                    }`}
                  >
                    {m.replace(/_/g, ' ')}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Camera & Environment Bar */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex flex-wrap items-center justify-center gap-1.5 bg-slate-950/88 backdrop-blur border border-white/15 rounded-xl px-3 py-1.5 z-10">
        {CAMERA_OPTIONS.map((cam) => (
          <button
            key={cam.id}
            onClick={() => setCameraMode(cam.id)}
            className={`px-2 py-1 rounded text-[11px] font-bold ${
              cameraMode === cam.id ? 'bg-red-600 text-white' : 'bg-slate-800 text-slate-300'
            }`}
          >
            {cam.label}
          </button>
        ))}
        <button
          onClick={() =>
            setEnvKey((prev) => ENV_ORDER[(ENV_ORDER.indexOf(prev) + 1) % ENV_ORDER.length])
          }
          className="px-2.5 py-1 rounded text-[11px] font-bold bg-slate-800 text-sky-400 border border-sky-600/40"
        >
          Env: {ENV_PRESETS[envKey].label}
        </button>
      </div>
    </div>
  )
}