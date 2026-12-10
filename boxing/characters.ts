import * as THREE from 'three'
import { BoxerArchetype, BoxerRig } from './types'

interface MechColors {
  armorHex: number
  secondaryHex: number
  chassisHex: number
  trimHex: number
  glowHex: number
  crestStyle: 'v_fin' | 'horns'
}

/**
 * Hard-surface Transformer / Combat Mech mesh builder.
 * Attaches layered armor, hydraulic joints, pauldrons, back fins, and glowing visors
 * directly onto the existing BoxerRig skeleton.
 */
function attachMechMeshes(rig: BoxerRig, c: MechColors) {
  const arch = rig.archetype
  const ts = arch.torsoScale
  const lt = arch.limbThickness

  const armorMat = new THREE.MeshStandardMaterial({
    color: c.armorHex,
    roughness: 0.24,
    metalness: 0.78,
  })
  const secondaryMat = new THREE.MeshStandardMaterial({
    color: c.secondaryHex,
    roughness: 0.32,
    metalness: 0.72,
  })
  const chassisMat = new THREE.MeshStandardMaterial({
    color: c.chassisHex,
    roughness: 0.45,
    metalness: 0.88,
  })
  const trimMat = new THREE.MeshStandardMaterial({
    color: c.trimHex,
    roughness: 0.22,
    metalness: 0.9,
  })
  const glowMat = new THREE.MeshStandardMaterial({
    color: c.glowHex,
    emissive: c.glowHex,
    emissiveIntensity: 2.8,
    roughness: 0.15,
    metalness: 0.1,
  })

  // 1. PELVIS & WAIST SKIRT ARMOR
  const pelvisCore = new THREE.Mesh(
    new THREE.BoxGeometry(0.32 * ts, 0.14, 0.22 * ts),
    chassisMat
  )
  pelvisCore.castShadow = true
  rig.hips.add(pelvisCore)

  const codpiece = new THREE.Mesh(
    new THREE.BoxGeometry(0.12 * ts, 0.18, 0.1 * ts),
    armorMat
  )
  codpiece.position.set(0, -0.02, 0.1 * ts)
  codpiece.castShadow = true
  rig.hips.add(codpiece)

  ;[-1, 1].forEach((side) => {
    const hipSkirt = new THREE.Mesh(
      new THREE.BoxGeometry(0.11 * ts, 0.16, 0.21 * ts),
      secondaryMat
    )
    hipSkirt.rotation.z = side * 0.14
    hipSkirt.position.set(side * 0.16 * ts, -0.02, 0)
    hipSkirt.castShadow = true
    rig.hips.add(hipSkirt)
  })

  // 2. HYDRAULIC ABDOMEN
  const spineCore = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11 * ts, 0.12 * ts, 0.2, 8),
    chassisMat
  )
  spineCore.position.y = 0.095
  spineCore.castShadow = true
  rig.lowerSpine.add(spineCore)

  for (let row = 0; row < 2; row++) {
    const abPlate = new THREE.Mesh(
      new THREE.BoxGeometry(0.22 * ts, 0.065, 0.16 * ts),
      secondaryMat
    )
    abPlate.position.set(0, 0.055 + row * 0.075, 0.03 * ts)
    abPlate.castShadow = true
    rig.lowerSpine.add(abPlate)
  }

  // 3. ARMORED CHEST, GLOWING CORE & BACK THRUSTER FINS
  const chestCore = new THREE.Mesh(
    new THREE.BoxGeometry(0.4 * ts, 0.28, 0.26 * ts),
    chassisMat
  )
  chestCore.position.y = 0.155
  chestCore.castShadow = true
  rig.chest.add(chestCore)

  // Angled chest armor plates
  ;[-1, 1].forEach((side) => {
    const pecArmor = new THREE.Mesh(
      new THREE.BoxGeometry(0.18 * ts, 0.18, 0.12 * ts),
      armorMat
    )
    pecArmor.rotation.y = side * -0.18
    pecArmor.rotation.x = 0.1
    pecArmor.position.set(side * 0.11 * ts, 0.17, 0.12 * ts)
    pecArmor.castShadow = true
    rig.chest.add(pecArmor)

    // Back wing / thruster fins (classic Transformer silhouette)
    const wingFin = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 0.34, 0.16),
      armorMat
    )
    wingFin.rotation.z = side * -0.34
    wingFin.rotation.x = -0.22
    wingFin.position.set(side * 0.17 * ts, 0.26, -0.17 * ts)
    wingFin.castShadow = true
    rig.chest.add(wingFin)

    const thruster = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.048, 0.09, 10),
      trimMat
    )
    thruster.rotation.x = 0.3
    thruster.position.set(side * 0.11 * ts, 0.14, -0.16 * ts)
    rig.chest.add(thruster)
  })

  // Glowing reactor core in center of chest
  const coreHousing = new THREE.Mesh(
    new THREE.CylinderGeometry(0.062 * ts, 0.068 * ts, 0.04, 6),
    trimMat
  )
  coreHousing.rotation.x = Math.PI / 2
  coreHousing.position.set(0, 0.175, 0.145 * ts)
  rig.chest.add(coreHousing)

  const coreLight = new THREE.Mesh(
    new THREE.CylinderGeometry(0.044 * ts, 0.044 * ts, 0.045, 6),
    glowMat
  )
  coreLight.rotation.x = Math.PI / 2
  coreLight.position.set(0, 0.175, 0.148 * ts)
  rig.chest.add(coreLight)

  // Collar guard
  const collarArmor = new THREE.Mesh(
    new THREE.BoxGeometry(0.26 * ts, 0.055, 0.2 * ts),
    secondaryMat
  )
  collarArmor.position.set(0, 0.285, -0.01)
  rig.chest.add(collarArmor)

  // 4. NECK & FACETED MECH HELMET WITH GLOWING VISOR
  const neckPiston = new THREE.Mesh(
    new THREE.CylinderGeometry(0.052 * ts, 0.065 * ts, 0.11, 8),
    chassisMat
  )
  neckPiston.position.y = 0.048
  rig.neck.add(neckPiston)

  const helmetMain = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.21, 0.21),
    armorMat
  )
  helmetMain.position.set(0, 0.18, 0.0)
  helmetMain.castShadow = true
  rig.neck.add(helmetMain)

  const facePlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.135, 0.11, 0.06),
    secondaryMat
  )
  facePlate.position.set(0, 0.135, 0.092)
  rig.neck.add(facePlate)

  const visor = new THREE.Mesh(
    new THREE.BoxGeometry(0.155, 0.032, 0.045),
    glowMat
  )
  visor.position.set(0, 0.195, 0.096)
  rig.neck.add(visor)

  const browGuard = new THREE.Mesh(
    new THREE.BoxGeometry(0.19, 0.036, 0.22),
    trimMat
  )
  browGuard.rotation.x = 0.08
  browGuard.position.set(0, 0.235, 0.01)
  rig.neck.add(browGuard)

  // Helmet crest / antenna fins
  if (c.crestStyle === 'v_fin') {
    ;[-1, 1].forEach((side) => {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.13, 0.018), trimMat)
      fin.rotation.z = side * -0.58
      fin.position.set(side * 0.065, 0.285, 0.08)
      rig.neck.add(fin)
    })
  } else {
    ;[-1, 1].forEach((side) => {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.13, 4), trimMat)
      horn.rotation.z = side * -0.35
      horn.rotation.x = 0.22
      horn.position.set(side * 0.085, 0.285, 0.03)
      rig.neck.add(horn)
    })
  }

  // 5. ARMS: BALL JOINTS, PAULDRONS & PISTON GAUNTLETS
  ;([-1, 1] as const).forEach((side) => {
    const clav = side === -1 ? rig.leftClavicle : rig.rightClavicle
    const sh = side === -1 ? rig.leftShoulder : rig.rightShoulder
    const elb = side === -1 ? rig.leftElbow : rig.rightElbow
    const wri = side === -1 ? rig.leftWrist : rig.rightWrist
    const fistAnchor = side === -1 ? rig.leftFist : rig.rightFist

    const clavLen = arch.shoulderSpan - 0.068
    const clavBar = new THREE.Mesh(
      new THREE.BoxGeometry(clavLen, 0.07 * ts, 0.09 * ts),
      chassisMat
    )
    clavBar.position.set(side * (clavLen * 0.45), -0.005, -0.01)
    clav.add(clavBar)

    // Hydraulic shoulder ball joint
    const shoulderJoint = new THREE.Mesh(
      new THREE.SphereGeometry(0.072 * lt, 12, 12),
      chassisMat
    )
    sh.add(shoulderJoint)

    // Angled Transformer shoulder pauldron
    const pauldron = new THREE.Mesh(
      new THREE.BoxGeometry(0.17 * lt, 0.14 * lt, 0.18 * lt),
      armorMat
    )
    pauldron.rotation.z = side * -0.22
    pauldron.position.set(side * 0.025 * lt, 0.035, 0)
    pauldron.castShadow = true
    sh.add(pauldron)

    const pauldronTrim = new THREE.Mesh(
      new THREE.BoxGeometry(0.178 * lt, 0.025, 0.186 * lt),
      trimMat
    )
    pauldronTrim.rotation.z = side * -0.22
    pauldronTrim.position.set(side * 0.025 * lt, 0.08, 0)
    sh.add(pauldronTrim)

    // Upper arm frame + plate
    const upperArm = new THREE.Mesh(
      new THREE.BoxGeometry(0.105 * lt, arch.upperArmLen - 0.05, 0.11 * lt),
      secondaryMat
    )
    upperArm.position.y = -arch.upperArmLen * 0.5
    upperArm.castShadow = true
    sh.add(upperArm)

    // Elbow actuator
    const elbowJoint = new THREE.Mesh(
      new THREE.CylinderGeometry(0.048 * lt, 0.048 * lt, 0.11 * lt, 10),
      chassisMat
    )
    elbowJoint.rotation.z = Math.PI / 2
    elb.add(elbowJoint)

    // Heavy forearm armor
    const forearm = new THREE.Mesh(
      new THREE.BoxGeometry(0.115 * lt, arch.forearmLen - 0.04, 0.125 * lt),
      armorMat
    )
    forearm.position.y = -(arch.forearmLen - 0.04) * 0.5
    forearm.castShadow = true
    elb.add(forearm)

    // Wrist collar
    const wristCollar = new THREE.Mesh(
      new THREE.BoxGeometry(0.11 * lt, 0.06, 0.11 * lt),
      chassisMat
    )
    wristCollar.position.y = -0.02
    wri.add(wristCollar)

    // Oversized mechanical piston gauntlet
    const gauntlet = new THREE.Mesh(
      new THREE.BoxGeometry(0.135 * lt, 0.155 * lt, 0.145 * lt),
      armorMat
    )
    gauntlet.castShadow = true
    fistAnchor.add(gauntlet)

    const knuckleBar = new THREE.Mesh(
      new THREE.BoxGeometry(0.142 * lt, 0.042 * lt, 0.04 * lt),
      trimMat
    )
    knuckleBar.position.set(0, -0.02, 0.068 * lt)
    fistAnchor.add(knuckleBar)
  })

  // 6. LEGS: HYDRAULIC THIGHS, KNEE GUARDS & MECH BOOTS
  ;([-1, 1] as const).forEach((side) => {
    const hip = side === -1 ? rig.leftHip : rig.rightHip
    const knee = side === -1 ? rig.leftKnee : rig.rightKnee
    const ankle = side === -1 ? rig.leftAnkle : rig.rightAnkle

    const hipJoint = new THREE.Mesh(
      new THREE.SphereGeometry(0.08 * ts, 12, 12),
      chassisMat
    )
    hip.add(hipJoint)

    const thighArmor = new THREE.Mesh(
      new THREE.BoxGeometry(0.16 * lt, arch.thighLen - 0.05, 0.17 * lt),
      secondaryMat
    )
    thighArmor.position.y = -arch.thighLen * 0.5
    thighArmor.castShadow = true
    hip.add(thighArmor)

    const kneeJoint = new THREE.Mesh(
      new THREE.CylinderGeometry(0.058 * lt, 0.058 * lt, 0.15 * lt, 10),
      chassisMat
    )
    kneeJoint.rotation.z = Math.PI / 2
    knee.add(kneeJoint)

    const kneeShield = new THREE.Mesh(
      new THREE.BoxGeometry(0.13 * lt, 0.13, 0.06),
      trimMat
    )
    kneeShield.position.set(0, 0.015, 0.09 * lt)
    knee.add(kneeShield)

    // Heavy shin greave
    const shinGreave = new THREE.Mesh(
      new THREE.BoxGeometry(0.15 * lt, arch.shinLen - 0.06, 0.165 * lt),
      armorMat
    )
    shinGreave.position.y = -(arch.shinLen - 0.06) * 0.5
    shinGreave.castShadow = true
    knee.add(shinGreave)

    // Armored mech foot
    const mechFoot = new THREE.Mesh(
      new THREE.BoxGeometry(0.135 * lt, 0.062, 0.26),
      secondaryMat
    )
    mechFoot.position.set(0, 0.0, 0.055)
    mechFoot.castShadow = true
    ankle.add(mechFoot)

    const toeCap = new THREE.Mesh(
      new THREE.BoxGeometry(0.14 * lt, 0.045, 0.08),
      trimMat
    )
    toeCap.position.set(0, -0.008, 0.155)
    ankle.add(toeCap)
  })
}

// =========================================================================
// CHARACTER ROSTER — TRANSFORMER / MECH FIGHTERS
// =========================================================================
export const CHARACTERS: Record<string, BoxerArchetype> = {
  agile: {
    id: 'agile',
    name: 'VIPER-01 (Strike Mech)',
    shoulderSpan: 0.255,
    torsoScale: 1.0,
    limbThickness: 1.0,
    upperArmLen: 0.27,
    forearmLen: 0.26,
    thighLen: 0.41,
    shinLen: 0.42,
    buildBody(rig) {
      attachMechMeshes(rig, {
        armorHex: 0x1d4ed8, // Cobalt Blue
        secondaryHex: 0xe2e8f0, // Silver-White
        chassisHex: 0x1e293b, // Dark Gunmetal
        trimHex: 0xf59e0b, // Gold Trim
        glowHex: 0x38bdf8, // Cyan Visor & Core
        crestStyle: 'v_fin',
      })
    },
  },

  slugger: {
    id: 'slugger',
    name: 'IRON JAW-X (Heavy Brawler Mech)',
    shoulderSpan: 0.295,
    torsoScale: 1.14,
    limbThickness: 1.15,
    upperArmLen: 0.28,
    forearmLen: 0.27,
    thighLen: 0.41,
    shinLen: 0.42,
    buildBody(rig) {
      attachMechMeshes(rig, {
        armorHex: 0x991b1b, // Crimson Red
        secondaryHex: 0x111827, // Matte Obsidian
        chassisHex: 0x0f172a, // Dark Steel
        trimHex: 0x94a3b8, // Brushed Chrome
        glowHex: 0xef4444, // Red Visor & Core
        crestStyle: 'horns',
      })
    },
  },
}