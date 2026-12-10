import * as THREE from 'three'
import { BoxerArchetype, BoxerRig } from './types'

interface BoxerColors {
  skinHex: number
  trunksHex: number
  trimHex: number
  gloveHex: number
  bootHex: number
  hairStyle: 'fade' | 'cornrows' | 'bald'
}

/**
 * Reusable mesh builder for standard shirtless boxers.
 * Any character calling this automatically gets full anatomy, trunks, gloves, and boots.
 */
function attachBoxerMeshes(rig: BoxerRig, c: BoxerColors) {
  const arch = rig.archetype
  const ts = arch.torsoScale
  const lt = arch.limbThickness

  const skinMat = new THREE.MeshStandardMaterial({ color: c.skinHex, roughness: 0.36, metalness: 0.05 })
  const sweatMat = new THREE.MeshStandardMaterial({ color: c.skinHex, roughness: 0.25, metalness: 0.1 })
  const trunksMat = new THREE.MeshStandardMaterial({ color: c.trunksHex, roughness: 0.42, metalness: 0.14 })
  const trimMat = new THREE.MeshStandardMaterial({ color: c.trimHex, roughness: 0.38, metalness: 0.25 })
  const gloveMat = new THREE.MeshStandardMaterial({ color: c.gloveHex, roughness: 0.3, metalness: 0.15 })
  const bootMat = new THREE.MeshStandardMaterial({ color: c.bootHex, roughness: 0.55, metalness: 0.1 })
  const soleMat = new THREE.MeshStandardMaterial({ color: 0x090a0f, roughness: 0.85 })
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x0a0b10, roughness: 0.88 })
  const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.25 })
  const irisMat = new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.1 })

  // Pelvis & Trunks
  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.18 * ts, 18, 16), trunksMat)
  pelvis.scale.set(1.12, 0.72, 0.78)
  pelvis.castShadow = true
  rig.hips.add(pelvis)

  const waistband = new THREE.Mesh(new THREE.CylinderGeometry(0.168 * ts, 0.172 * ts, 0.065, 18), trimMat)
  waistband.scale.set(1.15, 1, 0.78)
  waistband.position.y = 0.085
  rig.hips.add(waistband)

  const beltPatch = new THREE.Mesh(new THREE.BoxGeometry(0.085 * ts, 0.05, 0.025), trunksMat)
  beltPatch.position.set(0, 0.085, 0.132 * ts)
  rig.hips.add(beltPatch)

  // Abdomen & Six-Pack
  const abdomen = new THREE.Mesh(new THREE.CapsuleGeometry(0.145 * ts, 0.12, 10, 16), sweatMat)
  abdomen.scale.set(1.12, 1, 0.72)
  abdomen.position.y = 0.095
  abdomen.castShadow = true
  rig.lowerSpine.add(abdomen)

  for (let row = 0; row < 3; row++) {
    ;[-1, 1].forEach((side) => {
      const abBlock = new THREE.Mesh(new THREE.SphereGeometry(0.035 * ts, 10, 10), sweatMat)
      abBlock.scale.set(1.15, 0.82, 0.45)
      abBlock.position.set(side * 0.036 * ts, 0.045 + row * 0.046, 0.104 * ts)
      rig.lowerSpine.add(abBlock)
    })
  }

  // Chest & Shoulders
  const ribCage = new THREE.Mesh(new THREE.SphereGeometry(0.215 * ts, 22, 18), sweatMat)
  ribCage.scale.set(1.14, 0.88, 0.72)
  ribCage.position.y = 0.145
  ribCage.castShadow = true
  rig.chest.add(ribCage)

  const shoulderYoke = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.082 * ts, arch.shoulderSpan * 1.38, 10, 16),
    skinMat
  )
  shoulderYoke.rotation.z = Math.PI / 2
  shoulderYoke.scale.set(0.85, 1, 0.94)
  shoulderYoke.position.set(0, 0.252, -0.005)
  shoulderYoke.castShadow = true
  rig.chest.add(shoulderYoke)

  ;[-1, 1].forEach((side) => {
    const pec = new THREE.Mesh(new THREE.SphereGeometry(0.102 * ts, 14, 14), sweatMat)
    pec.scale.set(1.18, 0.88, 0.58)
    pec.position.set(side * 0.098 * ts, 0.175, 0.118 * ts)
    rig.chest.add(pec)

    const lat = new THREE.Mesh(new THREE.CapsuleGeometry(0.058 * ts, 0.14, 8, 10), skinMat)
    lat.rotation.z = side * -0.22
    lat.position.set(side * 0.184 * ts, 0.135, -0.022)
    rig.chest.add(lat)
  })

  // Neck & Head
  ;[-1, 1].forEach((side) => {
    const trap = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.086 * ts, 0.105, 10), skinMat)
    trap.rotation.z = side * 0.58
    trap.position.set(side * 0.096 * ts, 0.008, -0.012)
    rig.neck.add(trap)
  })

  const neckCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.056 * ts, 0.072 * ts, 0.11, 16), skinMat)
  neckCyl.position.y = 0.045
  neckCyl.castShadow = true
  rig.neck.add(neckCyl)

  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.108, 22, 22), skinMat)
  cranium.scale.set(0.86, 1.12, 0.98)
  cranium.position.y = 0.185
  cranium.castShadow = true
  rig.neck.add(cranium)

  ;[-1, 1].forEach((side) => {
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.034, 10, 10), skinMat)
    cheek.scale.set(0.88, 0.75, 1.02)
    cheek.position.set(side * 0.052, 0.156, 0.072)
    rig.neck.add(cheek)

    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 10), skinMat)
    ear.scale.set(0.42, 1.12, 0.72)
    ear.position.set(side * 0.093, 0.175, -0.008)
    rig.neck.add(ear)

    const eyeSocket = new THREE.Mesh(new THREE.SphereGeometry(0.013, 10, 10), eyeWhiteMat)
    eyeSocket.scale.set(1.15, 0.7, 0.68)
    eyeSocket.position.set(side * 0.033, 0.184, 0.093)
    rig.neck.add(eyeSocket)

    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.0072, 8, 8), irisMat)
    pupil.position.set(side * 0.033, 0.184, 0.101)
    rig.neck.add(pupil)
  })

  const jaw = new THREE.Mesh(new THREE.CylinderGeometry(0.074, 0.048, 0.09, 14), skinMat)
  jaw.scale.set(1.02, 1, 1.16)
  jaw.position.set(0, 0.116, 0.026)
  rig.neck.add(jaw)

  const chin = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 12), skinMat)
  chin.scale.set(1.02, 0.85, 1.12)
  chin.position.set(0, 0.092, 0.076)
  rig.neck.add(chin)

  const browRidge = new THREE.Mesh(new THREE.BoxGeometry(0.118, 0.018, 0.032), skinMat)
  browRidge.position.set(0, 0.197, 0.094)
  rig.neck.add(browRidge)

  const noseBridge = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.04, 0.026), skinMat)
  noseBridge.rotation.x = -0.22
  noseBridge.position.set(0, 0.17, 0.104)
  rig.neck.add(noseBridge)

  if (c.hairStyle === 'fade') {
    const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.112, 18, 16), hairMat)
    hairCap.scale.set(0.88, 0.84, 1.01)
    hairCap.position.set(0, 0.218, -0.012)
    rig.neck.add(hairCap)
  } else if (c.hairStyle === 'cornrows') {
    for (let r = -2; r <= 2; r++) {
      const braid = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.16, 6, 10), hairMat)
      braid.rotation.x = Math.PI * 0.42
      braid.rotation.z = r * 0.14
      braid.position.set(r * 0.028, 0.255 - Math.abs(r) * 0.008, -0.02)
      rig.neck.add(braid)
    }
  }

  // Arms & Gloves
  ;([-1, 1] as const).forEach((side) => {
    const clav = side === -1 ? rig.leftClavicle : rig.rightClavicle
    const sh = side === -1 ? rig.leftShoulder : rig.rightShoulder
    const elb = side === -1 ? rig.leftElbow : rig.rightElbow
    const wri = side === -1 ? rig.leftWrist : rig.rightWrist
    const fistAnchor = side === -1 ? rig.leftFist : rig.rightFist

    const clavLen = arch.shoulderSpan - 0.068
    const clavBridge = new THREE.Mesh(new THREE.CapsuleGeometry(0.064 * ts, clavLen * 0.78, 8, 14), skinMat)
    clavBridge.rotation.z = Math.PI / 2
    clavBridge.scale.set(0.92, 1, 1.08)
    clavBridge.position.set(side * (clavLen * 0.46), -0.006, -0.01)
    clavBridge.castShadow = true
    clav.add(clavBridge)

    const delt = new THREE.Mesh(new THREE.SphereGeometry(0.082 * lt, 16, 16), sweatMat)
    delt.scale.set(1.12, 1.18, 1.12)
    delt.castShadow = true
    sh.add(delt)

    const bicep = new THREE.Mesh(new THREE.CapsuleGeometry(0.057 * lt, arch.upperArmLen - 0.08, 10, 14), sweatMat)
    bicep.position.y = -arch.upperArmLen * 0.5
    bicep.castShadow = true
    sh.add(bicep)

    elb.add(new THREE.Mesh(new THREE.SphereGeometry(0.048 * lt, 12, 12), skinMat))

    const forearm = new THREE.Mesh(
      new THREE.CylinderGeometry(0.054 * lt, 0.038 * lt, arch.forearmLen - 0.05, 14),
      sweatMat
    )
    forearm.position.y = -(arch.forearmLen - 0.05) * 0.5
    forearm.castShadow = true
    elb.add(forearm)

    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.054 * lt, 0.048 * lt, 0.085, 14), gloveMat)
    cuff.position.y = -0.025
    wri.add(cuff)

    const cuffTrim = new THREE.Mesh(new THREE.CylinderGeometry(0.055 * lt, 0.055 * lt, 0.022, 14), trimMat)
    cuffTrim.position.y = 0.012
    wri.add(cuffTrim)

    const gloveMesh = new THREE.Mesh(new THREE.SphereGeometry(0.076 * lt, 16, 16), gloveMat)
    gloveMesh.scale.set(0.96, 1.18, 1.16)
    gloveMesh.castShadow = true
    fistAnchor.add(gloveMesh)

    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.022 * lt, 0.045, 8, 10), gloveMat)
    thumb.rotation.set(0.45, 0, side * -0.45)
    thumb.position.set(-side * 0.055 * lt, 0.01, 0.03)
    fistAnchor.add(thumb)
  })

  // Legs & Boots
  ;([-1, 1] as const).forEach((side) => {
    const hip = side === -1 ? rig.leftHip : rig.rightHip
    const knee = side === -1 ? rig.leftKnee : rig.rightKnee
    const ankle = side === -1 ? rig.leftAnkle : rig.rightAnkle

    const shortLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.104 * ts, 0.112 * ts, 0.22, 16), trunksMat)
    shortLeg.position.y = -0.095
    shortLeg.castShadow = true
    hip.add(shortLeg)

    const sideStripe = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.21, 0.048), trimMat)
    sideStripe.position.set(side * 0.106 * ts, -0.095, 0)
    hip.add(sideStripe)

    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.078 * lt, arch.thighLen - 0.12, 10, 14), sweatMat)
    thigh.position.y = -arch.thighLen * 0.5
    thigh.castShadow = true
    hip.add(thigh)

    knee.add(new THREE.Mesh(new THREE.SphereGeometry(0.058 * lt, 12, 12), skinMat))

    const calf = new THREE.Mesh(new THREE.CylinderGeometry(0.068 * lt, 0.044 * lt, 0.27, 14), sweatMat)
    calf.position.set(0, -0.135, -0.008)
    calf.castShadow = true
    knee.add(calf)

    const bootShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.052 * lt, 0.048 * lt, 0.15, 14), bootMat)
    bootShaft.position.y = -0.335
    bootShaft.castShadow = true
    knee.add(bootShaft)

    const bootCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.054 * lt, 0.054 * lt, 0.022, 14), trimMat)
    bootCollar.position.y = -0.262
    knee.add(bootCollar)

    const bootFoot = new THREE.Mesh(new THREE.BoxGeometry(0.098 * lt, 0.054, 0.24), bootMat)
    bootFoot.position.set(0, 0.004, 0.058)
    bootFoot.castShadow = true
    ankle.add(bootFoot)

    const bootSole = new THREE.Mesh(new THREE.BoxGeometry(0.102 * lt, 0.016, 0.246), soleMat)
    bootSole.position.set(0, -0.024, 0.058)
    ankle.add(bootSole)
  })
}

// =========================================================================
// CHARACTER ROSTER — PASTE ANY NEW CHARACTER BLOCK RIGHT HERE
// =========================================================================
export const CHARACTERS: Record<string, BoxerArchetype> = {
  agile: {
    id: 'agile',
    name: 'THE VIPER (Agile Out-Boxer)',
    shoulderSpan: 0.245,
    torsoScale: 0.98,
    limbThickness: 0.98,
    upperArmLen: 0.27,
    forearmLen: 0.26,
    thighLen: 0.41,
    shinLen: 0.42,
    buildBody(rig) {
      attachBoxerMeshes(rig, {
        skinHex: 0x6b4228,
        trunksHex: 0xf8fafc,
        trimHex: 0xd97706,
        gloveHex: 0x0f172a,
        bootHex: 0x1e293b,
        hairStyle: 'fade',
      })
    },
  },

  slugger: {
    id: 'slugger',
    name: 'IRON JAW (Heavy Pressure Slugger)',
    shoulderSpan: 0.285,
    torsoScale: 1.13,
    limbThickness: 1.15,
    upperArmLen: 0.28,
    forearmLen: 0.27,
    thighLen: 0.41,
    shinLen: 0.42,
    buildBody(rig) {
      attachBoxerMeshes(rig, {
        skinHex: 0x3f2314,
        trunksHex: 0x090d16,
        trimHex: 0xdc2626,
        gloveHex: 0x7f1d1d,
        bootHex: 0x111827,
        hairStyle: 'cornrows',
      })
    },
  },

  // --- REFEREE (All-in-one self-contained character block) ---
  referee: {
    id: 'referee',
    name: 'SENIOR OFFICIAL (Referee)',
    shoulderSpan: 0.255,
    torsoScale: 1.03,
    limbThickness: 1.02,
    upperArmLen: 0.275,
    forearmLen: 0.265,
    thighLen: 0.415,
    shinLen: 0.42,
    buildBody(rig) {
      const arch = rig.archetype
      const ts = arch.torsoScale
      const lt = arch.limbThickness

      const skinMat = new THREE.MeshStandardMaterial({ color: 0x8d5b3c, roughness: 0.36, metalness: 0.04 })
      const forearmMat = new THREE.MeshStandardMaterial({ color: 0x8d5b3c, roughness: 0.28, metalness: 0.06 })
      const shirtMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.55, metalness: 0.04 })
      const shirtDarkMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.65 })
      const slacksMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.62, metalness: 0.06 })
      const beltMat = new THREE.MeshStandardMaterial({ color: 0x090a0f, roughness: 0.3, metalness: 0.25 })
      const silverMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.2, metalness: 0.88 })
      const brassMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.22, metalness: 0.85 })
      const tieMat = new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.48 })
      const shoeMat = new THREE.MeshStandardMaterial({ color: 0x090a0f, roughness: 0.24, metalness: 0.22 })
      const soleMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.82 })
      const gloveMat = new THREE.MeshStandardMaterial({ color: 0x93c5fd, roughness: 0.34, metalness: 0.05 })
      const hairMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.65 })
      const beardMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.82 })
      const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.22 })
      const irisMat = new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.1 })

      // Pelvis, Slacks Waist & Silver Belt Buckle
      const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.182 * ts, 20, 18), slacksMat)
      pelvis.scale.set(1.12, 0.74, 0.8)
      pelvis.castShadow = true
      rig.hips.add(pelvis)

      const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.168 * ts, 0.172 * ts, 0.044, 20), beltMat)
      belt.scale.set(1.14, 1, 0.78)
      belt.position.y = 0.088
      rig.hips.add(belt)

      const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.054 * ts, 0.048, 0.022), silverMat)
      buckle.position.set(0, 0.088, 0.134 * ts)
      rig.hips.add(buckle)

      // Tucked Referee Shirt Torso & Placket
      const abdomen = new THREE.Mesh(new THREE.CapsuleGeometry(0.148 * ts, 0.125, 12, 18), shirtMat)
      abdomen.scale.set(1.12, 1, 0.74)
      abdomen.position.y = 0.095
      abdomen.castShadow = true
      rig.lowerSpine.add(abdomen)

      const ribCage = new THREE.Mesh(new THREE.SphereGeometry(0.214 * ts, 24, 20), shirtMat)
      ribCage.scale.set(1.13, 0.89, 0.74)
      ribCage.position.y = 0.145
      ribCage.castShadow = true
      rig.chest.add(ribCage)

      const shoulderYoke = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.082 * ts, arch.shoulderSpan * 1.38, 12, 18),
        shirtMat
      )
      shoulderYoke.rotation.z = Math.PI / 2
      shoulderYoke.scale.set(0.86, 1, 0.95)
      shoulderYoke.position.set(0, 0.252, -0.005)
      shoulderYoke.castShadow = true
      rig.chest.add(shoulderYoke)

      const placket = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.24, 0.015), shirtMat)
      placket.position.set(0, 0.15, 0.152 * ts)
      rig.chest.add(placket)

      // Brass Commission Badge & Whistle on Lanyard
      const badge = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.01, 16), brassMat)
      badge.rotation.set(Math.PI / 2 - 0.18, 0.22, 0)
      badge.position.set(0.105 * ts, 0.195, 0.154 * ts)
      rig.chest.add(badge)

      const lanyard = new THREE.Mesh(
        new THREE.TorusGeometry(0.095 * ts, 0.0045, 8, 24, Math.PI * 1.15),
        tieMat
      )
      lanyard.rotation.set(0.32, 0, Math.PI * 0.92)
      lanyard.position.set(0, 0.245, 0.095 * ts)
      rig.chest.add(lanyard)

      const whistle = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.036, 12), brassMat)
      whistle.rotation.z = Math.PI / 2
      whistle.position.set(0, 0.152, 0.168 * ts)
      rig.chest.add(whistle)

      // Collar, Black Bow Tie, Neck & Veteran Head Sculpt
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.068 * ts, 0.084 * ts, 0.042, 18), shirtMat)
      collar.position.set(0, 0.018, 0.004)
      rig.neck.add(collar)

      const bowTie = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.02, 0.016), tieMat)
      bowTie.position.set(0, 0.016, 0.078 * ts)
      rig.neck.add(bowTie)

      const neckCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.054 * ts, 0.068 * ts, 0.11, 18), skinMat)
      neckCyl.position.y = 0.05
      neckCyl.castShadow = true
      rig.neck.add(neckCyl)

      const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.107, 24, 24), skinMat)
      cranium.scale.set(0.86, 1.12, 0.98)
      cranium.position.y = 0.186
      cranium.castShadow = true
      rig.neck.add(cranium)

      ;[-1, 1].forEach((side) => {
        const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 12), skinMat)
        cheek.scale.set(0.9, 0.76, 1.04)
        cheek.position.set(side * 0.052, 0.156, 0.072)
        rig.neck.add(cheek)

        const ear = new THREE.Mesh(new THREE.SphereGeometry(0.023, 12, 12), skinMat)
        ear.scale.set(0.42, 1.14, 0.74)
        ear.position.set(side * 0.093, 0.175, -0.008)
        rig.neck.add(ear)

        const eyeSocket = new THREE.Mesh(new THREE.SphereGeometry(0.013, 12, 12), eyeWhiteMat)
        eyeSocket.scale.set(1.16, 0.68, 0.68)
        eyeSocket.position.set(side * 0.033, 0.184, 0.093)
        rig.neck.add(eyeSocket)

        const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.0072, 10, 10), irisMat)
        pupil.position.set(side * 0.033, 0.184, 0.101)
        rig.neck.add(pupil)

        const eyebrow = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.007, 0.014), beardMat)
        eyebrow.rotation.z = side * -0.08
        eyebrow.position.set(side * 0.034, 0.197, 0.1)
        rig.neck.add(eyebrow)
      })

      const jaw = new THREE.Mesh(new THREE.CylinderGeometry(0.074, 0.048, 0.09, 16), skinMat)
      jaw.scale.set(1.02, 1, 1.16)
      jaw.position.set(0, 0.116, 0.026)
      rig.neck.add(jaw)

      const chin = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 12), skinMat)
      chin.scale.set(1.02, 0.85, 1.12)
      chin.position.set(0, 0.092, 0.076)
      rig.neck.add(chin)

      const mustache = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.011, 0.018), beardMat)
      mustache.position.set(0, 0.136, 0.103)
      rig.neck.add(mustache)

      const noseBridge = new THREE.Mesh(new THREE.BoxGeometry(0.019, 0.042, 0.027), skinMat)
      noseBridge.rotation.x = -0.22
      noseBridge.position.set(0, 0.17, 0.104)
      rig.neck.add(noseBridge)

      const silverHair = new THREE.Mesh(new THREE.SphereGeometry(0.111, 20, 18), hairMat)
      silverHair.scale.set(0.88, 0.85, 1.02)
      silverHair.position.set(0, 0.219, -0.012)
      rig.neck.add(silverHair)

      // Rolled-Up Sleeves, Forearms, Silver Watch & Official Ring Gloves
      ;([-1, 1] as const).forEach((side) => {
        const clav = side === -1 ? rig.leftClavicle : rig.rightClavicle
        const sh = side === -1 ? rig.leftShoulder : rig.rightShoulder
        const elb = side === -1 ? rig.leftElbow : rig.rightElbow
        const wri = side === -1 ? rig.leftWrist : rig.rightWrist
        const fistAnchor = side === -1 ? rig.leftFist : rig.rightFist

        const clavLen = arch.shoulderSpan - 0.068
        const clavBridge = new THREE.Mesh(new THREE.CapsuleGeometry(0.064 * ts, clavLen * 0.78, 10, 16), shirtMat)
        clavBridge.rotation.z = Math.PI / 2
        clavBridge.scale.set(0.92, 1, 1.08)
        clavBridge.position.set(side * (clavLen * 0.46), -0.006, -0.01)
        clavBridge.castShadow = true
        clav.add(clavBridge)

        const sleeveCap = new THREE.Mesh(new THREE.SphereGeometry(0.083 * lt, 18, 18), shirtMat)
        sleeveCap.scale.set(1.12, 1.18, 1.12)
        sleeveCap.castShadow = true
        sh.add(sleeveCap)

        const sleeveBody = new THREE.Mesh(new THREE.CylinderGeometry(0.072 * lt, 0.068 * lt, 0.125, 16), shirtMat)
        sleeveBody.position.y = -0.062
        sleeveBody.castShadow = true
        sh.add(sleeveBody)

        const sleeveCuff = new THREE.Mesh(new THREE.TorusGeometry(0.068 * lt, 0.011 * lt, 10, 18), shirtDarkMat)
        sleeveCuff.rotation.x = Math.PI / 2
        sleeveCuff.position.y = -0.124
        sh.add(sleeveCuff)

        const lowerBicep = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.055 * lt, arch.upperArmLen - 0.14, 10, 14),
          skinMat
        )
        lowerBicep.position.y = -0.12 - (arch.upperArmLen - 0.12) * 0.5
        lowerBicep.castShadow = true
        sh.add(lowerBicep)

        elb.add(new THREE.Mesh(new THREE.SphereGeometry(0.048 * lt, 14, 14), skinMat))

        const forearm = new THREE.Mesh(
          new THREE.CylinderGeometry(0.054 * lt, 0.036 * lt, arch.forearmLen - 0.04, 16),
          forearmMat
        )
        forearm.position.y = -(arch.forearmLen - 0.04) * 0.5
        forearm.castShadow = true
        elb.add(forearm)

        if (side === -1) {
          const watchBand = new THREE.Mesh(new THREE.CylinderGeometry(0.041 * lt, 0.041 * lt, 0.018, 16), beltMat)
          watchBand.position.y = 0.006
          wri.add(watchBand)

          const watchDial = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.008, 14), silverMat)
          watchDial.rotation.z = Math.PI / 2
          watchDial.position.set(-0.04 * lt, 0.006, 0)
          wri.add(watchDial)
        }

        const gloveCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.04 * lt, 0.038 * lt, 0.045, 14), gloveMat)
        gloveCuff.position.y = -0.018
        wri.add(gloveCuff)

        const fistMesh = new THREE.Mesh(new THREE.SphereGeometry(0.056 * lt, 16, 16), gloveMat)
        fistMesh.scale.set(0.9, 1.12, 1.14)
        fistMesh.castShadow = true
        fistAnchor.add(fistMesh)
      })

      // Tailored Slacks (With Seamless Knee Caps) & Polished Ring Shoes
      ;([-1, 1] as const).forEach((side) => {
        const hip = side === -1 ? rig.leftHip : rig.rightHip
        const knee = side === -1 ? rig.leftKnee : rig.rightKnee
        const ankle = side === -1 ? rig.leftAnkle : rig.rightAnkle

        const hipSocket = new THREE.Mesh(new THREE.SphereGeometry(0.104 * ts, 16, 16), slacksMat)
        hipSocket.castShadow = true
        hip.add(hipSocket)

        const thighSlacks = new THREE.Mesh(
          new THREE.CylinderGeometry(0.104 * ts, 0.082 * lt, arch.thighLen, 18),
          slacksMat
        )
        thighSlacks.position.y = -arch.thighLen * 0.5
        thighSlacks.castShadow = true
        hip.add(thighSlacks)

        const kneeCap = new THREE.Mesh(new THREE.SphereGeometry(0.08 * lt, 16, 16), slacksMat)
        knee.add(kneeCap)

        const shinSlacks = new THREE.Mesh(
          new THREE.CylinderGeometry(0.08 * lt, 0.066 * lt, arch.shinLen - 0.035, 18),
          slacksMat
        )
        shinSlacks.position.y = -(arch.shinLen - 0.035) * 0.5
        shinSlacks.castShadow = true
        knee.add(shinSlacks)

        const shoeUpper = new THREE.Mesh(new THREE.BoxGeometry(0.094 * lt, 0.05, 0.22), shoeMat)
        shoeUpper.position.set(0, 0.002, 0.05)
        shoeUpper.castShadow = true
        ankle.add(shoeUpper)

        const shoeToe = new THREE.Mesh(new THREE.SphereGeometry(0.047 * lt, 14, 12), shoeMat)
        shoeToe.scale.set(1.0, 0.54, 1.25)
        shoeToe.position.set(0, -0.003, 0.15)
        shoeToe.castShadow = true
        ankle.add(shoeToe)

        const shoeSole = new THREE.Mesh(new THREE.BoxGeometry(0.098 * lt, 0.014, 0.242), soleMat)
        shoeSole.position.set(0, -0.025, 0.058)
        ankle.add(shoeSole)
      })
    },
  },

  // --- EXAMPLE: TO ADD "JOHN", JUST PASTE ONE BLOCK LIKE THIS ---
  // john: {
  //   id: 'john',
  //   name: 'JOHN (Tall Counter-Puncher)',
  //   shoulderSpan: 0.25,
  //   torsoScale: 1.0,
  //   limbThickness: 0.96,
  //   upperArmLen: 0.29,
  //   forearmLen: 0.28,
  //   thighLen: 0.43,
  //   shinLen: 0.44,
  //   buildBody(rig) {
  //     attachBoxerMeshes(rig, {
  //       skinHex: 0xc68642,
  //       trunksHex: 0x1d4ed8,
  //       trimHex: 0xfacc15,
  //       gloveHex: 0xdc2626,
  //       bootHex: 0xf8fafc,
  //       hairStyle: 'fade',
  //     })
  //   },
  // },
}