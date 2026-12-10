'use client'
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'

type AnimState =
  | 'idle_guard'
  | 'walk_natural'
  | 'power_jab'
  | 'jab_cross'
  | 'strafe_left'
  | 'strafe_right'
  | 'sprint_burst'
  | 'slip_hook'

interface BoxerArchetype {
  name: string
  skinHex: number
  trunksHex: number
  trimHex: number
  gloveHex: number
  bootHex: number
  hairStyle: 'fade' | 'cornrows'
  shoulderSpan: number
  torsoScale: number
  limbThickness: number
}

interface DetailedBoxerRig {
  root: THREE.Group
  hips: THREE.Group
  lowerSpine: THREE.Group
  chest: THREE.Group
  neck: THREE.Group
  headTop: THREE.Object3D
  leftClavicle: THREE.Group
  leftShoulder: THREE.Group
  leftElbow: THREE.Group
  leftWrist: THREE.Group
  leftFist: THREE.Object3D
  rightClavicle: THREE.Group
  rightShoulder: THREE.Group
  rightElbow: THREE.Group
  rightWrist: THREE.Group
  rightFist: THREE.Object3D
  leftHip: THREE.Group
  leftKnee: THREE.Group
  leftAnkle: THREE.Group
  leftHeel: THREE.Object3D
  leftBall: THREE.Object3D
  leftToe: THREE.Object3D
  rightHip: THREE.Group
  rightKnee: THREE.Group
  rightAnkle: THREE.Group
  rightHeel: THREE.Object3D
  rightBall: THREE.Object3D
  rightToe: THREE.Object3D
}

const ARCHETYPES: Record<'agile' | 'slugger', BoxerArchetype> = {
  agile: {
    name: 'THE VIPER (Agile Out-Boxer)',
    skinHex: 0x6b4228,
    trunksHex: 0xf8fafc,
    trimHex: 0xd97706,
    gloveHex: 0x0f172a,
    bootHex: 0x1e293b,
    hairStyle: 'fade',
    shoulderSpan: 0.245,
    torsoScale: 0.98,
    limbThickness: 0.98,
  },
  slugger: {
    name: 'IRON JAW (Heavy Pressure Slugger)',
    skinHex: 0x3f2314,
    trunksHex: 0x090d16,
    trimHex: 0xdc2626,
    gloveHex: 0x7f1d1d,
    bootHex: 0x111827,
    hairStyle: 'cornrows',
    shoulderSpan: 0.285,
    torsoScale: 1.13,
    limbThickness: 1.15,
  },
}

const UPPER_ARM_LEN = 0.27
const FOREARM_LEN = 0.26
const THIGH_LEN = 0.41
const SHIN_LEN = 0.42
const FLOOR_Y = 0.02
const ARENA_LIMIT = 3.1

/**
 * Explosive cubic-snap punch envelope:
 * 0.00 - 0.13: Whip-like acceleration to peak velocity
 * 0.13 - 0.27: Impact hit-stop with micro-recoil impulse
 * 0.27 - 0.85: Disciplined, weighted retraction back to guard
 */
function ballisticPunchCurve(u: number): number {
  if (u <= 0 || u >= 0.85) return 0
  if (u < 0.13) {
    const p = u / 0.13
    return 1 - Math.pow(1 - p, 3)
  }
  if (u < 0.27) {
    // Subtle kinetic impact shudder at full extension
    const impactPhase = (u - 0.13) / 0.14
    return 1.0 - Math.sin(impactPhase * Math.PI * 2) * 0.025
  }
  const r = (u - 0.27) / 0.58
  return Math.max(0, 1 - Math.pow(r, 1.45))
}

/**
 * Pre-punch anticipation coil: compresses legs & loads hips right before launch.
 */
function coilCurve(u: number, start: number, duration: number): number {
  if (u < start || u > start + duration) return 0
  const p = (u - start) / duration
  return Math.sin(p * Math.PI)
}

function kineticPhase(u: number, delay: number, scale = 1): number {
  return ballisticPunchCurve(Math.max(0, (u - delay) * scale))
}

/**
 * Exact Analytical Pole-Vector 2-Bone IK Solver.
 * Always bends the elbow cleanly toward worldPoleTarget without twist.
 */
function solveArmPoleIK(
  shoulder: THREE.Group,
  elbow: THREE.Group,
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

function buildDetailedBoxer(
  scene: THREE.Scene,
  arch: BoxerArchetype
): DetailedBoxerRig {
  const root = new THREE.Group()
  scene.add(root)

  const skinMat = new THREE.MeshStandardMaterial({
    color: arch.skinHex,
    roughness: 0.36,
    metalness: 0.05,
  })
  const sweatMat = new THREE.MeshStandardMaterial({
    color: arch.skinHex,
    roughness: 0.25,
    metalness: 0.1,
  })
  const trunksMat = new THREE.MeshStandardMaterial({
    color: arch.trunksHex,
    roughness: 0.42,
    metalness: 0.14,
  })
  const trimMat = new THREE.MeshStandardMaterial({
    color: arch.trimHex,
    roughness: 0.38,
    metalness: 0.25,
  })
  const gloveMat = new THREE.MeshStandardMaterial({
    color: arch.gloveHex,
    roughness: 0.3,
    metalness: 0.15,
  })
  const bootMat = new THREE.MeshStandardMaterial({
    color: arch.bootHex,
    roughness: 0.55,
    metalness: 0.1,
  })
  const soleMat = new THREE.MeshStandardMaterial({
    color: 0x090a0f,
    roughness: 0.85,
  })
  const hairMat = new THREE.MeshStandardMaterial({
    color: 0x0a0b10,
    roughness: 0.88,
  })
  const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.25 })
  const irisMat = new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.1 })

  const ts = arch.torsoScale
  const lt = arch.limbThickness

  // 1. PELVIS & SATIN BOXING TRUNKS
  const hips = new THREE.Group()
  hips.position.y = 0.88
  root.add(hips)

  const pelvis = new THREE.Mesh(
    new THREE.SphereGeometry(0.18 * ts, 18, 16),
    trunksMat
  )
  pelvis.scale.set(1.12, 0.72, 0.78)
  pelvis.castShadow = true
  hips.add(pelvis)

  const waistband = new THREE.Mesh(
    new THREE.CylinderGeometry(0.168 * ts, 0.172 * ts, 0.065, 18),
    trimMat
  )
  waistband.scale.set(1.15, 1, 0.78)
  waistband.position.y = 0.085
  hips.add(waistband)

  const beltPatch = new THREE.Mesh(
    new THREE.BoxGeometry(0.085 * ts, 0.05, 0.025),
    trunksMat
  )
  beltPatch.position.set(0, 0.085, 0.132 * ts)
  hips.add(beltPatch)

  // 2. SCULPTED ROUNDED SPINE & RIBCAGE
  const lowerSpine = new THREE.Group()
  lowerSpine.position.y = 0.095
  hips.add(lowerSpine)

  const abdomen = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.145 * ts, 0.12, 10, 16),
    sweatMat
  )
  abdomen.scale.set(1.12, 1, 0.72)
  abdomen.position.y = 0.095
  abdomen.castShadow = true
  lowerSpine.add(abdomen)

  for (let row = 0; row < 3; row++) {
    ;[-1, 1].forEach((side) => {
      const abBlock = new THREE.Mesh(new THREE.SphereGeometry(0.035 * ts, 10, 10), sweatMat)
      abBlock.scale.set(1.15, 0.82, 0.45)
      abBlock.position.set(side * 0.036 * ts, 0.045 + row * 0.046, 0.104 * ts)
      lowerSpine.add(abBlock)
    })
  }

  const chest = new THREE.Group()
  chest.position.y = 0.185
  lowerSpine.add(chest)

  const ribCage = new THREE.Mesh(
    new THREE.SphereGeometry(0.215 * ts, 22, 18),
    sweatMat
  )
  ribCage.scale.set(1.14, 0.88, 0.72)
  ribCage.position.y = 0.145
  ribCage.castShadow = true
  chest.add(ribCage)

  const shoulderYoke = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.082 * ts, arch.shoulderSpan * 1.38, 10, 16),
    skinMat
  )
  shoulderYoke.rotation.z = Math.PI / 2
  shoulderYoke.scale.set(0.85, 1, 0.94)
  shoulderYoke.position.set(0, 0.252, -0.005)
  shoulderYoke.castShadow = true
  chest.add(shoulderYoke)

  ;[-1, 1].forEach((side) => {
    const pec = new THREE.Mesh(new THREE.SphereGeometry(0.102 * ts, 14, 14), sweatMat)
    pec.scale.set(1.18, 0.88, 0.58)
    pec.position.set(side * 0.098 * ts, 0.175, 0.118 * ts)
    chest.add(pec)

    const lat = new THREE.Mesh(new THREE.CapsuleGeometry(0.058 * ts, 0.14, 8, 10), skinMat)
    lat.rotation.z = side * -0.22
    lat.position.set(side * 0.184 * ts, 0.135, -0.022)
    chest.add(lat)
  })

  // 3. CERVICAL NECK & SCULPTED HEAD
  const neck = new THREE.Group()
  neck.position.y = 0.295
  chest.add(neck)

  ;[-1, 1].forEach((side) => {
    const trap = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.086 * ts, 0.105, 10), skinMat)
    trap.rotation.z = side * 0.58
    trap.position.set(side * 0.096 * ts, 0.008, -0.012)
    neck.add(trap)
  })

  const neckCyl = new THREE.Mesh(
    new THREE.CylinderGeometry(0.056 * ts, 0.072 * ts, 0.11, 16),
    skinMat
  )
  neckCyl.position.y = 0.045
  neckCyl.castShadow = true
  neck.add(neckCyl)

  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.108, 22, 22), skinMat)
  cranium.scale.set(0.86, 1.12, 0.98)
  cranium.position.y = 0.185
  cranium.castShadow = true
  neck.add(cranium)

  const headTop = new THREE.Object3D()
  headTop.position.set(0, 0.305, -0.02)
  neck.add(headTop)

  ;[-1, 1].forEach((side) => {
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.034, 10, 10), skinMat)
    cheek.scale.set(0.88, 0.75, 1.02)
    cheek.position.set(side * 0.052, 0.156, 0.072)
    neck.add(cheek)

    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 10), skinMat)
    ear.scale.set(0.42, 1.12, 0.72)
    ear.position.set(side * 0.093, 0.175, -0.008)
    neck.add(ear)

    const eyeSocket = new THREE.Mesh(new THREE.SphereGeometry(0.013, 10, 10), eyeWhiteMat)
    eyeSocket.scale.set(1.15, 0.7, 0.68)
    eyeSocket.position.set(side * 0.033, 0.184, 0.093)
    neck.add(eyeSocket)

    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.0072, 8, 8), irisMat)
    pupil.position.set(side * 0.033, 0.184, 0.101)
    neck.add(pupil)
  })

  const jaw = new THREE.Mesh(new THREE.CylinderGeometry(0.074, 0.048, 0.09, 14), skinMat)
  jaw.scale.set(1.02, 1, 1.16)
  jaw.position.set(0, 0.116, 0.026)
  neck.add(jaw)

  const chin = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 12), skinMat)
  chin.scale.set(1.02, 0.85, 1.12)
  chin.position.set(0, 0.092, 0.076)
  neck.add(chin)

  const browRidge = new THREE.Mesh(new THREE.BoxGeometry(0.118, 0.018, 0.032), skinMat)
  browRidge.position.set(0, 0.197, 0.094)
  neck.add(browRidge)

  const noseBridge = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.04, 0.026), skinMat)
  noseBridge.rotation.x = -0.22
  noseBridge.position.set(0, 0.17, 0.104)
  neck.add(noseBridge)

  if (arch.hairStyle === 'fade') {
    const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.112, 18, 16), hairMat)
    hairCap.scale.set(0.88, 0.84, 1.01)
    hairCap.position.set(0, 0.218, -0.012)
    neck.add(hairCap)
  } else {
    for (let r = -2; r <= 2; r++) {
      const braid = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.16, 6, 10), hairMat)
      braid.rotation.x = Math.PI * 0.42
      braid.rotation.z = r * 0.14
      braid.position.set(r * 0.028, 0.255 - Math.abs(r) * 0.008, -0.02)
      neck.add(braid)
    }
  }

  // 4. CLAVICLE (WITH MOVING BRIDGE) -> SHOULDER -> ELBOW -> WRIST -> GLOVE
  const buildArm = (side: -1 | 1) => {
    const clavicle = new THREE.Group()
    clavicle.position.set(side * 0.055, 0.252, 0.012)
    chest.add(clavicle)

    // Seated deeper into the torso so deltoid never detaches during protraction
    const clavLen = arch.shoulderSpan - 0.068

    // Moving clavicle/upper-trap bridge mesh that travels WITH the shoulder socket
    const clavBridge = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.064 * ts, clavLen * 0.78, 8, 14),
      skinMat
    )
    clavBridge.rotation.z = Math.PI / 2
    clavBridge.scale.set(0.92, 1, 1.08)
    clavBridge.position.set(side * (clavLen * 0.46), -0.006, -0.01)
    clavBridge.castShadow = true
    clavicle.add(clavBridge)

    const shoulder = new THREE.Group()
    shoulder.position.set(side * clavLen, -0.012, -0.012)
    clavicle.add(shoulder)

    // Full anatomical deltoid cap seated into the clavicle bridge
    const delt = new THREE.Mesh(new THREE.SphereGeometry(0.082 * lt, 16, 16), sweatMat)
    delt.scale.set(1.12, 1.18, 1.12)
    delt.castShadow = true
    shoulder.add(delt)

    const bicep = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.057 * lt, UPPER_ARM_LEN - 0.08, 10, 14),
      sweatMat
    )
    bicep.position.y = -UPPER_ARM_LEN * 0.5
    bicep.castShadow = true
    shoulder.add(bicep)

    const elbow = new THREE.Group()
    elbow.position.y = -UPPER_ARM_LEN
    shoulder.add(elbow)

    const elbowCap = new THREE.Mesh(new THREE.SphereGeometry(0.048 * lt, 12, 12), skinMat)
    elbow.add(elbowCap)

    const forearm = new THREE.Mesh(
      new THREE.CylinderGeometry(0.054 * lt, 0.038 * lt, FOREARM_LEN - 0.05, 14),
      sweatMat
    )
    forearm.position.y = -(FOREARM_LEN - 0.05) * 0.5
    forearm.castShadow = true
    elbow.add(forearm)

    const wrist = new THREE.Group()
    wrist.position.y = -FOREARM_LEN + 0.04
    elbow.add(wrist)

    const cuff = new THREE.Mesh(
      new THREE.CylinderGeometry(0.054 * lt, 0.048 * lt, 0.085, 14),
      gloveMat
    )
    cuff.position.y = -0.025
    wrist.add(cuff)

    const cuffTrim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055 * lt, 0.055 * lt, 0.022, 14),
      trimMat
    )
    cuffTrim.position.y = 0.012
    wrist.add(cuffTrim)

    const fist = new THREE.Mesh(new THREE.SphereGeometry(0.076 * lt, 16, 16), gloveMat)
    fist.scale.set(0.96, 1.18, 1.16)
    fist.position.set(0, -0.095, 0.012)
    fist.castShadow = true
    wrist.add(fist)

    const thumb = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.022 * lt, 0.045, 8, 10),
      gloveMat
    )
    thumb.rotation.set(0.45, 0, side * -0.45)
    thumb.position.set(-side * 0.055 * lt, -0.085, 0.042)
    wrist.add(thumb)

    return { clavicle, shoulder, elbow, wrist, fist }
  }

  const lArm = buildArm(-1)
  const rArm = buildArm(1)

  // 5. HIP -> KNEE -> ANKLE -> HEEL / BALL / TOE CONTACT MARKERS
  const buildLeg = (side: -1 | 1) => {
    const hip = new THREE.Group()
    hip.position.set(side * 0.125 * ts, -0.045, 0)
    hips.add(hip)

    const shortLeg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.104 * ts, 0.112 * ts, 0.22, 16),
      trunksMat
    )
    shortLeg.position.y = -0.095
    shortLeg.castShadow = true
    hip.add(shortLeg)

    const sideStripe = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.21, 0.048), trimMat)
    sideStripe.position.set(side * 0.106 * ts, -0.095, 0)
    hip.add(sideStripe)

    const thigh = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.078 * lt, THIGH_LEN - 0.12, 10, 14),
      sweatMat
    )
    thigh.position.y = -THIGH_LEN * 0.5
    thigh.castShadow = true
    hip.add(thigh)

    const knee = new THREE.Group()
    knee.position.y = -THIGH_LEN
    hip.add(knee)

    const kneeCap = new THREE.Mesh(new THREE.SphereGeometry(0.058 * lt, 12, 12), skinMat)
    knee.add(kneeCap)

    const calf = new THREE.Mesh(
      new THREE.CylinderGeometry(0.068 * lt, 0.044 * lt, 0.27, 14),
      sweatMat
    )
    calf.position.set(0, -0.135, -0.008)
    calf.castShadow = true
    knee.add(calf)

    const bootShaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.052 * lt, 0.048 * lt, 0.15, 14),
      bootMat
    )
    bootShaft.position.y = -0.335
    bootShaft.castShadow = true
    knee.add(bootShaft)

    const bootCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.054 * lt, 0.054 * lt, 0.022, 14),
      trimMat
    )
    bootCollar.position.y = -0.262
    knee.add(bootCollar)

    const ankle = new THREE.Group()
    ankle.position.set(0, -SHIN_LEN + 0.032, 0)
    knee.add(ankle)

    const bootFoot = new THREE.Mesh(new THREE.BoxGeometry(0.098 * lt, 0.054, 0.24), bootMat)
    bootFoot.position.set(0, 0.004, 0.058)
    bootFoot.castShadow = true
    ankle.add(bootFoot)

    const bootSole = new THREE.Mesh(new THREE.BoxGeometry(0.102 * lt, 0.016, 0.246), soleMat)
    bootSole.position.set(0, -0.024, 0.058)
    ankle.add(bootSole)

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

  const lLeg = buildLeg(-1)
  const rLeg = buildLeg(1)

  return {
    root,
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
    leftHeel: lLeg.heel,
    leftBall: lLeg.ball,
    leftToe: lLeg.toe,
    rightHip: rLeg.hip,
    rightKnee: rLeg.knee,
    rightAnkle: rLeg.ankle,
    rightHeel: rLeg.heel,
    rightBall: rLeg.ball,
    rightToe: rLeg.toe,
  }
}

export default function FighterTestPage() {
  const mountRef = useRef<HTMLDivElement>(null)
  const [archetypeKey, setArchetypeKey] = useState<'agile' | 'slugger'>('agile')
  const [animState, setAnimState] = useState<AnimState>('idle_guard')
  const [paused, setPaused] = useState(false)
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1)
  const [showSkeletonDebug, setShowSkeletonDebug] = useState(false)
  const [followCamera, setFollowCamera] = useState(true)
  const [manualOverride, setManualOverride] = useState(false)
  const [manualJoints, setManualJoints] = useState({
    hipYaw: 0.34,
    spineTwist: -0.08,
    lateralBend: 0,
    guardHeight: 0,
    squatDepth: 0,
  })

  const stateRef = useRef<AnimState>(animState)
  const pausedRef = useRef<boolean>(paused)
  const speedRef = useRef<number>(playbackSpeed)
  const debugRef = useRef<boolean>(showSkeletonDebug)
  const followRef = useRef<boolean>(followCamera)
  const manualRef = useRef<boolean>(manualOverride)
  const jointsRef = useRef(manualJoints)
  const resetPosTriggerRef = useRef(false)
  const stepFrameRef = useRef<number>(0)
  const cameraPresetRef = useRef<'front_34' | 'lead_side' | 'rear_side' | 'top' | null>(null)

  useEffect(() => {
    stateRef.current = animState
  }, [animState])
  useEffect(() => {
    pausedRef.current = paused
  }, [paused])
  useEffect(() => {
    speedRef.current = playbackSpeed
  }, [playbackSpeed])
  useEffect(() => {
    debugRef.current = showSkeletonDebug
  }, [showSkeletonDebug])
  useEffect(() => {
    followRef.current = followCamera
  }, [followCamera])
  useEffect(() => {
    manualRef.current = manualOverride
  }, [manualOverride])
  useEffect(() => {
    jointsRef.current = manualJoints
  }, [manualJoints])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault()
        setPaused((p) => !p)
      }
      if (e.code === 'ArrowRight') {
        setPaused(true)
        stepFrameRef.current += 1
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return

    let cancelled = false
    let raf = 0

    mount.innerHTML = ''
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    renderer.setSize(window.innerWidth, window.innerHeight)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.12
    mount.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x090c12)
    scene.fog = new THREE.FogExp2(0x090c12, 0.032)

    const camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.1, 100)
    camera.position.set(-2.35, 1.35, 0.85)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.07
    controls.target.set(0, 1.05, 0.1)
    controls.minDistance = 0.75
    controls.maxDistance = 9.5
    controls.maxPolarAngle = Math.PI / 2 - 0.02

    scene.add(new THREE.HemisphereLight(0x475569, 0x090d16, 0.72))

    const keyLight = new THREE.SpotLight(0xffffff, 52, 28, Math.PI / 3.2, 0.45, 1.1)
    keyLight.position.set(2.5, 6.8, 3.2)
    keyLight.castShadow = true
    keyLight.shadow.mapSize.set(2048, 2048)
    keyLight.shadow.bias = -0.0004
    scene.add(keyLight)

    const warmRim = new THREE.SpotLight(0xf59e0b, 26, 22, Math.PI / 3, 0.5, 1.2)
    warmRim.position.set(-4.0, 3.5, -3.5)
    scene.add(warmRim)

    const coolRim = new THREE.SpotLight(0x38bdf8, 22, 22, Math.PI / 3, 0.5, 1.2)
    coolRim.position.set(4.0, 3.0, -3.5)
    scene.add(coolRim)

    const platform = new THREE.Mesh(
      new THREE.CylinderGeometry(4.5, 4.6, 0.04, 48),
      new THREE.MeshStandardMaterial({ color: 0x171c26, roughness: 0.78 })
    )
    platform.position.y = 0
    platform.receiveShadow = true
    scene.add(platform)

    const ringBorder = new THREE.Mesh(
      new THREE.RingGeometry(3.4, 3.48, 48),
      new THREE.MeshBasicMaterial({ color: 0x991b1b, side: THREE.DoubleSide })
    )
    ringBorder.rotation.x = -Math.PI / 2
    ringBorder.position.y = FLOOR_Y + 0.001
    scene.add(ringBorder)

    const gridHelper = new THREE.GridHelper(6.8, 16, 0x334155, 0x222938)
    gridHelper.position.y = FLOOR_Y + 0.001
    scene.add(gridHelper)

    const boxer = buildDetailedBoxer(scene, ARCHETYPES[archetypeKey])

    const debugMarkers: THREE.Mesh[] = []
    const markerGeo = new THREE.SphereGeometry(0.026, 8, 8)
    const markerMat = new THREE.MeshBasicMaterial({ color: 0x22c55e, depthTest: false })
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(markerGeo, markerMat)
      m.visible = false
      scene.add(m)
      debugMarkers.push(m)
    }

    const boxerWorldPos = new THREE.Vector3(0, FLOOR_Y, 0)
    let boxerFacingYaw = 0

    let plantedFoot: 'left' | 'right' | 'none' = 'none'
    const lockedFootWorldPos = new THREE.Vector3()
    let hasLockedFoot = false

    const smoothLerp = (cur: number, target: number, alpha: number) =>
      THREE.MathUtils.lerp(cur, target, alpha)

    const applyBoxerPose = (
      b: DetailedBoxerRig,
      t: number,
      mode: AnimState,
      blendRate: number
    ): 'left' | 'right' | 'none' => {
      const breath = Math.sin(t * 3.1) * 0.008
      const pendulum = Math.sin(t * 5.6)

      // 1. BASE ORTHODOX BOXING STANCE
      let hipX = 0
      let hipY = 0.865 + Math.abs(pendulum) * 0.012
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

      if (manualRef.current) {
        const j = jointsRef.current
        hipY = 0.865 - j.squatDepth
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
        hipY = 0.862 - Math.abs(shift) * 0.014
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

        hipY = 0.875 + Math.abs(Math.sin(cycle)) * 0.022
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
        // EXPLOSIVE STEP-IN RAMROD JAB:
        // Brief knee-drop coil -> explosive rear-foot push -> sitting down into impact
        activeStanceFoot = 'right'
        const u = (t % 1.05) / 1.05
        const preCoil = coilCurve(u, 0.0, 0.12)
        const drive = kineticPhase(u, 0.06, 1.08)
        const torsoSnap = kineticPhase(u, 0.08, 1.12)
        const fistSnap = kineticPhase(u, 0.1, 1.16)

        hipZ = -preCoil * 0.03 + drive * 0.24
        hipY = 0.865 - preCoil * 0.035 - drive * 0.075 // Sit down into the jab for mass!
        hipRotX = 0.02 + drive * 0.05
        hipRotY = 0.34 - preCoil * 0.05 + drive * 0.1
        lSpineRotY = -0.04 + torsoSnap * 0.08
        chestRotY = -0.08 + torsoSnap * 0.15
        chestRotX = 0.05 + torsoSnap * 0.07 // Slight forward crunch transfers body weight
        neckRotY = -(hipRotY + lSpineRotY + chestRotY)
        neckRotX = -0.14 - torsoSnap * 0.08

        lHipX = -0.28 - drive * 0.32
        lKneeX = 0.38 + preCoil * 0.12 + drive * 0.34
        lHeelLift = 0.0

        // Explosive rear-leg drive
        rHipX = 0.26 + drive * 0.28
        rKneeX = 0.42 + preCoil * 0.12 - drive * 0.14
        rHeelLift = 0.08 + drive * 0.44

        // Anatomical clavicle protraction & elevation (kept attached to socket)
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
            new THREE.Vector3(-0.04, 1.42, 0.8 + drive * 0.24)
          )
          const jabPole = b.root.localToWorld(
            new THREE.Vector3(-0.36, 0.9, 0.32 + drive * 0.2)
          )
          solveArmPoleIK(
            b.leftShoulder,
            b.leftElbow,
            jabTarget,
            jabPole,
            UPPER_ARM_LEN,
            FOREARM_LEN + 0.07,
            fistSnap
          )
        }
        return activeStanceFoot
      } else if (mode === 'jab_cross') {
        // HEAVY 1-2 COMBINATION:
        // Sharp jab sets range -> rear hip & knee violently torque inward ->
        // full body weight sits down into a straight-down-the-pipe knockout cross.
        activeStanceFoot = 'left'
        const u = (t % 1.48) / 1.48
        const jab = kineticPhase(u, 0.0, 1.24)
        const crossHip = kineticPhase(u, 0.28, 1.28)
        const crossChest = kineticPhase(u, 0.31, 1.32)
        const crossFist = kineticPhase(u, 0.33, 1.36)

        hipZ = jab * 0.14 + crossHip * 0.18
        hipX = -crossHip * 0.045 // Head & center of mass slip slightly left off centerline
        hipY = 0.865 - jab * 0.04 - crossHip * 0.085 // Deep sit-down on the cross!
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

        // Rear knee drives inward & forward, heel pivots high on the ball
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
        const targetZ = 0.8 + hipZ
        const target = b.root.localToWorld(new THREE.Vector3(-0.01, 1.4, targetZ))

        if (jab > 0.005) {
          const jabPole = b.root.localToWorld(new THREE.Vector3(-0.36, 0.9, 0.3))
          solveArmPoleIK(
            b.leftShoulder,
            b.leftElbow,
            target,
            jabPole,
            UPPER_ARM_LEN,
            FOREARM_LEN + 0.07,
            jab
          )
        }

        if (crossFist > 0.005) {
          const crossPole = b.root.localToWorld(new THREE.Vector3(0.36, 0.9, 0.34))
          solveArmPoleIK(
            b.rightShoulder,
            b.rightElbow,
            target,
            crossPole,
            UPPER_ARM_LEN,
            FOREARM_LEN + 0.07,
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

          hipY = 0.858 + swing * 0.014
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

          hipY = 0.858 + swing * 0.014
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

        hipY = 0.86 + Math.abs(Math.sin(cycle * 2)) * 0.035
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
        // EXPLOSIVE OUTSIDE SLIP -> SPRING-LOADED LEAD HOOK:
        // Deep weight-load onto lead thigh -> violent hip/heel uncoil ->
        // tight 90° shovel-hook arc driving upward & across the centerline.
        activeStanceFoot = 'left'
        const u = (t % 1.4) / 1.4
        const slip = ballisticPunchCurve(u * 1.32)
        const hookHip = kineticPhase(u, 0.22, 1.32)
        const hookTorso = kineticPhase(u, 0.25, 1.36)

        hipX = -0.075 * slip + 0.06 * hookHip
        hipY = 0.865 - 0.135 * slip + 0.055 * hookHip // Spring upward out of the slip!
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
          const arcRadius = 0.53
          const targetX = Math.sin(arcAngle) * arcRadius
          const targetZ = 0.1 + Math.cos(arcAngle) * arcRadius
          const targetY = THREE.MathUtils.lerp(1.14, 1.32, hookTorso)

          const target = b.root.localToWorld(new THREE.Vector3(targetX, targetY, targetZ))
          const hookPole = b.root.localToWorld(new THREE.Vector3(-0.68, 1.32, 0.26))
          solveArmPoleIK(
            b.leftShoulder,
            b.leftElbow,
            target,
            hookPole,
            UPPER_ARM_LEN,
            FOREARM_LEN + 0.05,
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

      b.leftClavicle.rotation.set(0, smoothLerp(b.leftClavicle.rotation.y, lClavY, blendRate), smoothLerp(b.leftClavicle.rotation.z, lClavZ, blendRate))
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

      b.rightClavicle.rotation.set(0, smoothLerp(b.rightClavicle.rotation.y, rClavY, blendRate), smoothLerp(b.rightClavicle.rotation.z, rClavZ, blendRate))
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

    // =========================================================
    // WORLD-SPACE FOOT-PLANT PINNING SOLVER (HEEL + BALL + TOE)
    // =========================================================
    const currentFootWorld = new THREE.Vector3()
    const samplePt = new THREE.Vector3()

    const pinStanceFootAndGround = (
      b: DetailedBoxerRig,
      stanceFoot: 'left' | 'right' | 'none'
    ) => {
      b.root.position.copy(boxerWorldPos)
      b.root.rotation.y = boxerFacingYaw
      b.root.updateMatrixWorld(true)

      if (stanceFoot === 'none') {
        hasLockedFoot = false
        plantedFoot = 'none'
      } else {
        const footObj = stanceFoot === 'left' ? b.leftBall : b.rightBall
        footObj.getWorldPosition(currentFootWorld)

        if (!hasLockedFoot || plantedFoot !== stanceFoot) {
          plantedFoot = stanceFoot
          lockedFootWorldPos.copy(currentFootWorld)
          hasLockedFoot = true
        } else {
          boxerWorldPos.x += lockedFootWorldPos.x - currentFootWorld.x
          boxerWorldPos.z += lockedFootWorldPos.z - currentFootWorld.z
        }

        const distFromCenter = Math.hypot(boxerWorldPos.x, boxerWorldPos.z)
        if (distFromCenter > ARENA_LIMIT) {
          const toCenterYaw = Math.atan2(-boxerWorldPos.x, -boxerWorldPos.z)
          let angleDiff = toCenterYaw - boxerFacingYaw
          while (angleDiff > Math.PI) angleDiff -= Math.PI * 2
          while (angleDiff < -Math.PI) angleDiff += Math.PI * 2
          boxerFacingYaw += angleDiff * 0.06
          b.root.position.copy(boxerWorldPos)
          b.root.rotation.y = boxerFacingYaw
          b.root.updateMatrixWorld(true)
          footObj.getWorldPosition(lockedFootWorldPos)
        }
      }

      b.root.position.copy(boxerWorldPos)
      b.root.rotation.y = boxerFacingYaw
      b.root.updateMatrixWorld(true)

      let lowestY = Infinity
      ;[b.leftHeel, b.leftBall, b.leftToe, b.rightHeel, b.rightBall, b.rightToe].forEach((obj) => {
        obj.getWorldPosition(samplePt)
        if (samplePt.y < lowestY) lowestY = samplePt.y
      })

      boxerWorldPos.y = FLOOR_Y + (FLOOR_Y - lowestY)
      b.root.position.copy(boxerWorldPos)
      b.root.updateMatrixWorld(true)
    }

    let lastFrame = performance.now()
    let simTime = 0
    let lastHandledStep = 0
    const prevRootPos = new THREE.Vector3()

    const animate = (now: number) => {
      if (cancelled) return
      raf = requestAnimationFrame(animate)

      const rawDt = Math.min((now - lastFrame) / 1000, 0.05)
      lastFrame = now

      if (resetPosTriggerRef.current) {
        resetPosTriggerRef.current = false
        boxerWorldPos.set(0, FLOOR_Y, 0)
        boxerFacingYaw = 0
        hasLockedFoot = false
      }

      if (cameraPresetRef.current) {
        const p = cameraPresetRef.current
        cameraPresetRef.current = null
        controls.target.set(boxerWorldPos.x, 1.05, boxerWorldPos.z + 0.1)
        if (p === 'front_34') camera.position.set(boxerWorldPos.x - 1.45, 1.45, boxerWorldPos.z + 2.45)
        if (p === 'lead_side') camera.position.set(boxerWorldPos.x - 2.35, 1.35, boxerWorldPos.z + 0.35)
        if (p === 'rear_side') camera.position.set(boxerWorldPos.x + 2.35, 1.35, boxerWorldPos.z + 0.35)
        if (p === 'top') camera.position.set(boxerWorldPos.x, 3.6, boxerWorldPos.z + 0.45)
      }

      let activeDt = 0
      if (!pausedRef.current) {
        activeDt = rawDt * speedRef.current
        simTime += activeDt
      } else if (stepFrameRef.current !== lastHandledStep) {
        lastHandledStep = stepFrameRef.current
        activeDt = (1 / 60) * speedRef.current
        simTime += activeDt
      }

      prevRootPos.copy(boxerWorldPos)

      const blendRate = pausedRef.current && activeDt === 0 ? 1 : Math.min(1, Math.max(activeDt, 0.016) * 16)
      const activeStanceFoot = applyBoxerPose(boxer, simTime, stateRef.current, blendRate)
      pinStanceFootAndGround(boxer, activeStanceFoot)

      if (followRef.current) {
        const delta = boxerWorldPos.clone().sub(prevRootPos)
        controls.target.add(delta)
        camera.position.add(delta)
      }

      const jointsToShow = [
        boxer.hips,
        boxer.lowerSpine,
        boxer.chest,
        boxer.leftShoulder,
        boxer.leftElbow,
        boxer.rightShoulder,
        boxer.rightElbow,
        boxer.leftKnee,
        boxer.rightKnee,
        boxer.leftAnkle,
      ]
      jointsToShow.forEach((j, idx) => {
        debugMarkers[idx].visible = debugRef.current
        if (debugRef.current) {
          j.getWorldPosition(debugMarkers[idx].position)
        }
      })

      controls.update()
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
      window.removeEventListener('resize', onResize)
      controls.dispose()
      renderer.dispose()
      mount.innerHTML = ''
    }
  }, [archetypeKey])

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: '#090c12',
        color: '#f8fafc',
        fontFamily: 'system-ui, -apple-system, sans-serif',
      }}
    >
      <div ref={mountRef} style={{ width: '100%', height: '100%' }} />

      {/* Left Panel */}
      <div
        style={{
          position: 'absolute',
          top: 20,
          left: 20,
          width: 295,
          background: 'rgba(13, 17, 26, 0.92)',
          backdropFilter: 'blur(10px)',
          border: '1px solid rgba(255,255,255,0.14)',
          borderRadius: 12,
          padding: 16,
          display: 'flex',
          flexDirection: 'column',
          gap: 11,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 12, fontWeight: 800, color: '#f59e0b', letterSpacing: '0.06em' }}>
            POWER BOXER TESTBED
          </span>
          <span style={{ fontSize: 10, color: '#94a3b8' }}>SPACE: PAUSE</span>
        </div>

        <div style={{ display: 'flex', gap: 6 }}>
          <button
            onClick={() => setPaused((p) => !p)}
            style={{
              flex: 1.4,
              padding: '8px 10px',
              borderRadius: 8,
              border: 'none',
              background: paused ? '#22c55e' : '#ef4444',
              color: '#fff',
              fontSize: 12,
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            {paused ? '▶ Resume' : '⏸ Pause Frame'}
          </button>
          <button
            onClick={() => {
              setPaused(true)
              stepFrameRef.current += 1
            }}
            style={{
              flex: 1,
              padding: '8px 10px',
              borderRadius: 8,
              border: '1px solid #475569',
              background: '#1e293b',
              color: '#f8fafc',
              fontSize: 11,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Step +1F →
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
          {(
            [
              ['front_34', 'Cam: Front 3/4'],
              ['lead_side', 'Cam: Lead Side'],
              ['rear_side', 'Cam: Rear Side'],
              ['top', 'Cam: Footwork Top'],
            ] as const
          ).map(([preset, label]) => (
            <button
              key={preset}
              onClick={() => {
                cameraPresetRef.current = preset
              }}
              style={{
                padding: '5px 7px',
                borderRadius: 6,
                border: '1px solid #334155',
                background: '#0f172a',
                color: '#cbd5e1',
                fontSize: 11,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 6 }}>
          {(['agile', 'slugger'] as const).map((key) => (
            <button
              key={key}
              onClick={() => setArchetypeKey(key)}
              style={{
                flex: 1,
                padding: '6px 8px',
                borderRadius: 8,
                border: archetypeKey === key ? '1px solid #f59e0b' : '1px solid #334155',
                background: archetypeKey === key ? '#b45309' : '#1e293b',
                color: '#fff',
                fontSize: 11,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {key === 'agile' ? 'Agile Boxer' : 'Heavy Slugger'}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontSize: 11, color: '#94a3b8', fontWeight: 700 }}>TECHNIQUES & FOOTWORK</span>
          {(
            [
              ['idle_guard', '1. Balanced Guard (Pendulum Rhythm)'],
              ['walk_natural', '2. Natural Walk (Forward Stride)'],
              ['power_jab', '3. Power Step-In Jab (Ramrod)'],
              ['jab_cross', '4. Heavy 1–2 Jab → Cross'],
              ['strafe_left', '5. Step-Drag Left (Circle Outside)'],
              ['strafe_right', '6. Step-Drag Right (Circle Inside)'],
              ['sprint_burst', '7. Sprint / Explosive Burst'],
              ['slip_hook', '8. Outside Slip → Arcing Lead Hook'],
            ] as [AnimState, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => {
                setManualOverride(false)
                setAnimState(id)
              }}
              style={{
                textAlign: 'left',
                padding: '6px 10px',
                borderRadius: 7,
                border: !manualOverride && animState === id ? '1px solid #ef4444' : '1px solid #1e293b',
                background: !manualOverride && animState === id ? '#dc2626' : '#151c2c',
                color: '#f8fafc',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 5, paddingTop: 6, borderTop: '1px solid #1e293b' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
            <span style={{ color: '#94a3b8' }}>Playback Speed</span>
            <span style={{ fontFamily: 'monospace', color: '#facc15' }}>{playbackSpeed.toFixed(2)}x</span>
          </div>
          <input
            type="range"
            min={0.1}
            max={1.5}
            step={0.05}
            value={playbackSpeed}
            onChange={(e) => setPlaybackSpeed(parseFloat(e.target.value))}
          />

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 2 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={followCamera}
                onChange={(e) => setFollowCamera(e.target.checked)}
              />
              Track Boxer
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={showSkeletonDebug}
                onChange={(e) => setShowSkeletonDebug(e.target.checked)}
              />
              Show Pivots
            </label>
          </div>

          <button
            onClick={() => {
              resetPosTriggerRef.current = true
            }}
            style={{
              marginTop: 2,
              padding: '5px 8px',
              borderRadius: 7,
              border: '1px solid #334155',
              background: '#1e293b',
              color: '#e2e8f0',
              fontSize: 11,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Re-Center on Canvas
          </button>
        </div>
      </div>

      {/* Right Panel: Joint Tester */}
      <div
        style={{
          position: 'absolute',
          top: 20,
          right: 20,
          width: 245,
          background: 'rgba(13, 17, 26, 0.9)',
          backdropFilter: 'blur(10px)',
          border: '1px solid rgba(255,255,255,0.12)',
          borderRadius: 12,
          padding: 14,
          display: 'flex',
          flexDirection: 'column',
          gap: 9,
          fontSize: 12,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontWeight: 800, fontSize: 11, color: '#38bdf8' }}>JOINT INSPECTOR</span>
          <button
            onClick={() => setManualOverride((m) => !m)}
            style={{
              background: manualOverride ? '#0284c7' : '#1e293b',
              color: '#fff',
              border: '1px solid #38bdf8',
              borderRadius: 6,
              padding: '3px 8px',
              fontSize: 11,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {manualOverride ? 'Active' : 'Enable'}
          </button>
        </div>

        {(
          [
            ['hipYaw', 'Hip Angle', -1.2, 1.2],
            ['spineTwist', 'Torso Twist', -1.2, 1.2],
            ['lateralBend', 'Lateral Flex', -0.6, 0.6],
            ['guardHeight', 'Guard Height', -0.4, 0.5],
            ['squatDepth', 'Knee Bend', 0, 0.28],
          ] as [keyof typeof manualJoints, string, number, number][]
        ).map(([key, label, min, max]) => (
          <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#cbd5e1' }}>
              <span>{label}</span>
              <span style={{ fontFamily: 'monospace' }}>{manualJoints[key].toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={min}
              max={max}
              step={0.02}
              value={manualJoints[key]}
              onChange={(e) => {
                setManualOverride(true)
                setManualJoints((prev) => ({ ...prev, [key]: parseFloat(e.target.value) }))
              }}
            />
          </div>
        ))}
      </div>
    </div>
  )
}