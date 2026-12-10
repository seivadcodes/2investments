import * as THREE from 'three'
import { BoxerArchetype, BoxerRig } from './types'

export function buildBoxer(scene: THREE.Scene, arch: BoxerArchetype): BoxerRig {
  const root = new THREE.Group()
  scene.add(root)

  const ts = arch.torsoScale

  // 1. Pelvis
  const hips = new THREE.Group()
  hips.position.y = 0.88
  root.add(hips)

  // 2. Spine & Chest
  const lowerSpine = new THREE.Group()
  lowerSpine.position.y = 0.095
  hips.add(lowerSpine)

  const chest = new THREE.Group()
  chest.position.y = 0.185
  lowerSpine.add(chest)

  const bodyTarget = new THREE.Object3D()
  bodyTarget.position.set(0, 0.08, 0.15 * ts)
  chest.add(bodyTarget)

  // 3. Neck & Head Markers
  const neck = new THREE.Group()
  neck.position.y = 0.295
  chest.add(neck)

  const headTop = new THREE.Object3D()
  headTop.position.set(0, 0.305, -0.02)
  neck.add(headTop)

  const chinTarget = new THREE.Object3D()
  chinTarget.position.set(0, 0.105, 0.115)
  neck.add(chinTarget)

  const templeTarget = new THREE.Object3D()
  templeTarget.position.set(0.09, 0.19, 0.04)
  neck.add(templeTarget)

  // 4. Arm Joint Chains
  const buildArmChain = (side: -1 | 1) => {
    const clavicle = new THREE.Group()
    clavicle.position.set(side * 0.055, 0.252, 0.012)
    chest.add(clavicle)

    const shoulder = new THREE.Group()
    shoulder.position.set(side * (arch.shoulderSpan - 0.068), -0.012, -0.012)
    clavicle.add(shoulder)

    const elbow = new THREE.Group()
    elbow.position.y = -arch.upperArmLen
    shoulder.add(elbow)

    const wrist = new THREE.Group()
    wrist.position.y = -arch.forearmLen + 0.04
    elbow.add(wrist)

    const fist = new THREE.Group()
    fist.position.set(0, -0.095, 0.012)
    wrist.add(fist)

    return { clavicle, shoulder, elbow, wrist, fist }
  }

  const lArm = buildArmChain(-1)
  const rArm = buildArmChain(1)

  // 5. Leg Joint Chains & Floor Contact Points
  const buildLegChain = (side: -1 | 1) => {
    const hip = new THREE.Group()
    hip.position.set(side * 0.125 * ts, -0.045, 0)
    hips.add(hip)

    const knee = new THREE.Group()
    knee.position.y = -arch.thighLen
    hip.add(knee)

    const ankle = new THREE.Group()
    ankle.position.set(0, -arch.shinLen + 0.032, 0)
    knee.add(ankle)

    const heel = new THREE.Object3D()
    heel.position.set(0, -0.032, -0.055)
    ankle.add(heel)

    const ball = new THREE.Object3D()
    ball.position.set(0, -0.032, 0.095)
    ankle.add(ball)

    const toe = new THREE.Object3D()
    toe.position.set(0, -0.032, 0.175)
    ankle.add(toe)

    return { hip, knee, ankle, heel, ball, toe }
  }

  const lLeg = buildLegChain(-1)
  const rLeg = buildLegChain(1)

  const rig: BoxerRig = {
    root,
    archetype: arch,
    hips,
    lowerSpine,
    chest,
    neck,
    headTop,
    leftClavicle: lArm.clavicle,
    leftShoulder: lArm.shoulder,
    leftElbow: lArm.elbow,
    leftWrist: lArm.wrist,
    leftFist: lArm.fist,
    rightClavicle: rArm.clavicle,
    rightShoulder: rArm.shoulder,
    rightElbow: rArm.elbow,
    rightWrist: rArm.wrist,
    rightFist: rArm.fist,
    leftHip: lLeg.hip,
    leftKnee: lLeg.knee,
    leftAnkle: lLeg.ankle,
    leftFoot: lLeg.ankle,
    leftHeel: lLeg.heel,
    leftBall: lLeg.ball,
    leftToe: lLeg.toe,
    rightHip: rLeg.hip,
    rightKnee: rLeg.knee,
    rightAnkle: rLeg.ankle,
    rightFoot: rLeg.ankle,
    rightHeel: rLeg.heel,
    rightBall: rLeg.ball,
    rightToe: rLeg.toe,
    chinTarget,
    templeTarget,
    bodyTarget,
  }

  // Attach this character's custom 3D body meshes onto the skeleton
  arch.buildBody(rig)

  return rig
}