import * as THREE from 'three'
import { BoxerArchetype, BoxerRig } from './types'

export function buildBoxer(scene: THREE.Scene, arch: BoxerArchetype): BoxerRig {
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

  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.18 * ts, 18, 16), trunksMat)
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

  const beltPatch = new THREE.Mesh(new THREE.BoxGeometry(0.085 * ts, 0.05, 0.025), trunksMat)
  beltPatch.position.set(0, 0.085, 0.132 * ts)
  hips.add(beltPatch)

  // 2. LOWER SPINE & RIBCAGE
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

  const ribCage = new THREE.Mesh(new THREE.SphereGeometry(0.215 * ts, 22, 18), sweatMat)
  ribCage.scale.set(1.14, 0.88, 0.72)
  ribCage.position.y = 0.145
  ribCage.castShadow = true
  chest.add(ribCage)

  // Arena body hit marker
  const bodyTarget = new THREE.Object3D()
  bodyTarget.position.set(0, 0.08, 0.15 * ts)
  chest.add(bodyTarget)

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

  // 3. NECK & HEAD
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

  // Arena head hit markers
  const chinTarget = new THREE.Object3D()
  chinTarget.position.set(0, 0.105, 0.115)
  neck.add(chinTarget)

  const templeTarget = new THREE.Object3D()
  templeTarget.position.set(0.09, 0.19, 0.04)
  neck.add(templeTarget)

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
  } else if (arch.hairStyle === 'cornrows') {
    for (let r = -2; r <= 2; r++) {
      const braid = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.16, 6, 10), hairMat)
      braid.rotation.x = Math.PI * 0.42
      braid.rotation.z = r * 0.14
      braid.position.set(r * 0.028, 0.255 - Math.abs(r) * 0.008, -0.02)
      neck.add(braid)
    }
  }

  // 4. CLAVICLE -> SHOULDER -> ELBOW -> WRIST -> GLOVE
  const buildArm = (side: -1 | 1) => {
    const clavicle = new THREE.Group()
    clavicle.position.set(side * 0.055, 0.252, 0.012)
    chest.add(clavicle)

    const clavLen = arch.shoulderSpan - 0.068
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

    const delt = new THREE.Mesh(new THREE.SphereGeometry(0.082 * lt, 16, 16), sweatMat)
    delt.scale.set(1.12, 1.18, 1.12)
    delt.castShadow = true
    shoulder.add(delt)

    const bicep = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.057 * lt, arch.upperArmLen - 0.08, 10, 14),
      sweatMat
    )
    bicep.position.y = -arch.upperArmLen * 0.5
    bicep.castShadow = true
    shoulder.add(bicep)

    const elbow = new THREE.Group()
    elbow.position.y = -arch.upperArmLen
    shoulder.add(elbow)

    const elbowCap = new THREE.Mesh(new THREE.SphereGeometry(0.048 * lt, 12, 12), skinMat)
    elbow.add(elbowCap)

    const forearm = new THREE.Mesh(
      new THREE.CylinderGeometry(0.054 * lt, 0.038 * lt, arch.forearmLen - 0.05, 14),
      sweatMat
    )
    forearm.position.y = -(arch.forearmLen - 0.05) * 0.5
    forearm.castShadow = true
    elbow.add(forearm)

    const wrist = new THREE.Group()
    wrist.position.y = -arch.forearmLen + 0.04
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

    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.022 * lt, 0.045, 8, 10), gloveMat)
    thumb.rotation.set(0.45, 0, side * -0.45)
    thumb.position.set(-side * 0.055 * lt, -0.085, 0.042)
    wrist.add(thumb)

    return { clavicle, shoulder, elbow, wrist, fist }
  }

  const lArm = buildArm(-1)
  const rArm = buildArm(1)

  // 5. HIP -> KNEE -> ANKLE -> HEEL / BALL / TOE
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
      new THREE.CapsuleGeometry(0.078 * lt, arch.thighLen - 0.12, 10, 14),
      sweatMat
    )
    thigh.position.y = -arch.thighLen * 0.5
    thigh.castShadow = true
    hip.add(thigh)

    const knee = new THREE.Group()
    knee.position.y = -arch.thighLen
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
    ankle.position.set(0, -arch.shinLen + 0.032, 0)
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
}