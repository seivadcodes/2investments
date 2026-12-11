import * as THREE from 'three'
import { BoxerArchetype, BoxerRig } from './types'

interface MechColors {
  armorHex: number
  secondaryHex: number
  chassisHex: number
  trimHex: number
  glowHex: number
  hasThighStripes?: boolean
}

// =========================================================================
// PROCEDURAL WEATHERED METAL TEXTURES (ALBEDO + ROUGHNESS + BUMP SEAMS)
// =========================================================================
function createWeatheredMetalMaps(baseHex: number) {
  const size = 256
  const colorCanvas = document.createElement('canvas')
  const roughCanvas = document.createElement('canvas')
  const bumpCanvas = document.createElement('canvas')
  colorCanvas.width = roughCanvas.width = bumpCanvas.width = size
  colorCanvas.height = roughCanvas.height = bumpCanvas.height = size

  const cCtx = colorCanvas.getContext('2d')!
  const rCtx = roughCanvas.getContext('2d')!
  const bCtx = bumpCanvas.getContext('2d')!

  const base = new THREE.Color(baseHex)
  cCtx.fillStyle = `#${base.getHexString()}`
  cCtx.fillRect(0, 0, size, size)

  rCtx.fillStyle = 'rgb(110, 110, 110)'
  rCtx.fillRect(0, 0, size, size)

  bCtx.fillStyle = 'rgb(128, 128, 128)'
  bCtx.fillRect(0, 0, size, size)

  let seed = (baseHex & 0xffff) + 1337
  const rand = () => {
    seed = (seed * 16807) % 2147483647
    return (seed - 1) / 2147483646
  }

  // Subtle panel seam lines & rivets on bump/color
  cCtx.strokeStyle = 'rgba(10, 14, 20, 0.35)'
  bCtx.strokeStyle = 'rgb(40, 40, 40)'
  cCtx.lineWidth = bCtx.lineWidth = 2
  for (const pos of [64, 192]) {
    cCtx.beginPath()
    cCtx.moveTo(0, pos)
    cCtx.lineTo(size, pos)
    cCtx.stroke()
    bCtx.beginPath()
    bCtx.moveTo(0, pos)
    bCtx.lineTo(size, pos)
    bCtx.stroke()
  }

  // Scratches, battle scrapes & chipped paint revealing bright steel
  for (let i = 0; i < 220; i++) {
    const x = rand() * size
    const y = rand() * size
    const len = 4 + rand() * 30
    const ang = rand() * Math.PI * 2
    const dx = Math.cos(ang) * len
    const dy = Math.sin(ang) * len
    const isBrightChip = rand() > 0.42

    cCtx.strokeStyle = isBrightChip
      ? 'rgba(215, 224, 235, 0.28)'
      : 'rgba(12, 16, 22, 0.32)'
    cCtx.lineWidth = 0.7 + rand() * 1.6
    cCtx.beginPath()
    cCtx.moveTo(x, y)
    cCtx.lineTo(x + dx, y + dy)
    cCtx.stroke()

    rCtx.strokeStyle = isBrightChip
      ? 'rgba(40, 40, 40, 0.55)'
      : 'rgba(190, 190, 190, 0.45)'
    rCtx.lineWidth = 1.4
    rCtx.beginPath()
    rCtx.moveTo(x, y)
    rCtx.lineTo(x + dx, y + dy)
    rCtx.stroke()

    bCtx.strokeStyle = isBrightChip ? 'rgb(95,95,95)' : 'rgb(155,155,155)'
    bCtx.lineWidth = 1
    bCtx.beginPath()
    bCtx.moveTo(x, y)
    bCtx.lineTo(x + dx, y + dy)
    bCtx.stroke()
  }

  const map = new THREE.CanvasTexture(colorCanvas)
  const roughnessMap = new THREE.CanvasTexture(roughCanvas)
  const bumpMap = new THREE.CanvasTexture(bumpCanvas)
  ;[map, roughnessMap, bumpMap].forEach((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping
  })
  return { map, roughnessMap, bumpMap }
}

// =========================================================================
// SCULPTED HARD-SURFACE GEOMETRY HELPERS (NO BOXGEOMETRY)
// =========================================================================

/** Creates a centered, chamfered/beveled armor plate from a 2D polygon */
function createBeveledPlate(
  pts: [number, number][],
  depth: number,
  bevel = 0.008
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape()
  shape.moveTo(pts[0][0], pts[0][1])
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], pts[i][1])
  }
  shape.closePath()

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 8,
  })
  geo.center()
  return geo
}

/** Creates an anatomically contoured, tapered tubular armor shell via LatheGeometry */
function createContouredShell(
  profile: [number, number][], // [radius, y]
  radialSegments = 18
): THREE.LatheGeometry {
  const vecs = profile.map(([r, y]) => new THREE.Vector2(r, y))
  return new THREE.LatheGeometry(vecs, radialSegments)
}

/** Creates a flexible curved hydraulic cable/hose between 3D control points */
function createHydraulicCable(
  points: [number, number, number][],
  radius: number,
  mat: THREE.Material
): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(
    points.map(([x, y, z]) => new THREE.Vector3(x, y, z))
  )
  const mesh = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 12, radius, 8, false),
    mat
  )
  mesh.castShadow = true
  return mesh
}

/** Machined circular mechanical drum joint (ear hubs, shoulders, elbows, knees) */
function createMechanicalDrum(
  radius: number,
  width: number,
  outerMat: THREE.Material,
  innerMat: THREE.Material,
  accentMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group()

  const housing = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, width, 20),
    outerMat
  )
  housing.rotation.z = Math.PI / 2
  housing.castShadow = true
  g.add(housing)

  const bevelRing = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.82, radius * 0.82, width * 1.06, 20),
    accentMat
  )
  bevelRing.rotation.z = Math.PI / 2
  g.add(bevelRing)

  const recess = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, width * 1.1, 16),
    innerMat
  )
  recess.rotation.z = Math.PI / 2
  g.add(recess)

  const axle = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.26, radius * 0.26, width * 1.16, 12),
    accentMat
  )
  axle.rotation.z = Math.PI / 2
  g.add(axle)

  return g
}

// =========================================================================
// MAIN SCULPTED EXO-COMBAT ANDROID BUILDER
// =========================================================================
function attachMechMeshes(rig: BoxerRig, c: MechColors) {
  const arch = rig.archetype
  const ts = arch.torsoScale
  const lt = arch.limbThickness

  const armorMaps = createWeatheredMetalMaps(c.armorHex)
  const secMaps = createWeatheredMetalMaps(c.secondaryHex)

  const armorMat = new THREE.MeshStandardMaterial({
    map: armorMaps.map,
    roughnessMap: armorMaps.roughnessMap,
    bumpMap: armorMaps.bumpMap,
    bumpScale: 0.008,
    roughness: 0.42,
    metalness: 0.76,
  })
  const secondaryMat = new THREE.MeshStandardMaterial({
    map: secMaps.map,
    roughnessMap: secMaps.roughnessMap,
    bumpMap: secMaps.bumpMap,
    bumpScale: 0.006,
    roughness: 0.36,
    metalness: 0.72,
  })
  const chassisMat = new THREE.MeshStandardMaterial({
    color: c.chassisHex,
    roughness: 0.46,
    metalness: 0.88,
  })
  const trimMat = new THREE.MeshStandardMaterial({
    color: c.trimHex,
    roughness: 0.28,
    metalness: 0.9,
  })
  const glowMat = new THREE.MeshStandardMaterial({
    color: c.glowHex,
    emissive: c.glowHex,
    emissiveIntensity: 3.4,
    roughness: 0.12,
    metalness: 0.1,
  })

  // =========================================================================
  // 1. SCULPTED PELVIS & V-TAPERED GROIN ARMOR
  // =========================================================================
  const pelvisCore = new THREE.Mesh(
    createContouredShell([
      [0.06 * ts, -0.09],
      [0.12 * ts, -0.04],
      [0.15 * ts, 0.04],
      [0.135 * ts, 0.08],
    ]),
    chassisMat
  )
  pelvisCore.scale.set(1.12, 1, 0.82)
  pelvisCore.castShadow = true
  rig.hips.add(pelvisCore)

  // V-shaped beveled codpiece shield
  const groinPlate = new THREE.Mesh(
    createBeveledPlate(
      [
        [-0.085 * ts, 0.065],
        [0.085 * ts, 0.065],
        [0.055 * ts, -0.045],
        [0, -0.085],
        [-0.055 * ts, -0.045],
      ],
      0.045 * ts,
      0.01
    ),
    armorMat
  )
  groinPlate.rotation.x = 0.18
  groinPlate.position.set(0, -0.015, 0.095 * ts)
  groinPlate.castShadow = true
  rig.hips.add(groinPlate)

  // Sculpted pelvic hip belts
  ;[-1, 1].forEach((side) => {
    const beltPlate = new THREE.Mesh(
      createBeveledPlate(
        [
          [-0.05 * ts, 0.03],
          [0.06 * ts, 0.045],
          [0.065 * ts, -0.035],
          [-0.045 * ts, -0.025],
        ],
        0.035 * ts,
        0.007
      ),
      secondaryMat
    )
    beltPlate.rotation.y = side * 0.72
    beltPlate.rotation.z = side * 0.18
    beltPlate.position.set(side * 0.135 * ts, 0.02, 0.045 * ts)
    beltPlate.castShadow = true
    rig.hips.add(beltPlate)
  })

  // =========================================================================
  // 2. EXPOSED HYDRAULIC WAIST & INTERLOCKING SEGMENTED ABDOMEN
  // =========================================================================
  const spineCore = new THREE.Mesh(
    createContouredShell([
      [0.095 * ts, 0.0],
      [0.088 * ts, 0.09],
      [0.105 * ts, 0.19],
    ]),
    chassisMat
  )
  spineCore.scale.set(1.12, 1, 0.85)
  spineCore.castShadow = true
  rig.lowerSpine.add(spineCore)

  // Curved hydraulic waist pistons & cables along the obliques
  ;[-1, 1].forEach((side) => {
    rig.lowerSpine.add(
      createHydraulicCable(
        [
          [side * 0.115 * ts, 0.01, 0.02],
          [side * 0.105 * ts, 0.095, 0.035],
          [side * 0.125 * ts, 0.185, 0.02],
        ],
        0.014 * ts,
        trimMat
      )
    )
    rig.lowerSpine.add(
      createHydraulicCable(
        [
          [side * 0.095 * ts, 0.01, -0.045],
          [side * 0.088 * ts, 0.095, -0.055],
          [side * 0.105 * ts, 0.185, -0.04],
        ],
        0.012 * ts,
        chassisMat
      )
    )
  })

  // 3 stacked chevron-shaped abdominal armor segments
  for (let row = 0; row < 3; row++) {
    const w = (0.085 + row * 0.012) * ts
    const abGeo = createBeveledPlate(
      [
        [-w, 0.022],
        [0, 0.012],
        [w, 0.022],
        [w * 0.86, -0.016],
        [0, -0.026],
        [-w * 0.86, -0.016],
      ],
      0.036 * ts,
      0.007
    )
    const abMesh = new THREE.Mesh(abGeo, row === 1 ? secondaryMat : armorMat)
    abMesh.rotation.x = 0.12
    abMesh.position.set(0, 0.04 + row * 0.052, 0.085 * ts)
    abMesh.castShadow = true
    rig.lowerSpine.add(abMesh)
  }

  // =========================================================================
  // 3. SCULPTED ANATOMICAL CHEST, COLLAR & BACK ARMOR
  // =========================================================================
  const ribCore = new THREE.Mesh(
    createContouredShell([
      [0.11 * ts, 0.02],
      [0.155 * ts, 0.14],
      [0.175 * ts, 0.25],
      [0.12 * ts, 0.29],
    ]),
    chassisMat
  )
  ribCore.scale.set(1.18, 1, 0.78)
  ribCore.castShadow = true
  rig.chest.add(ribCore)

  // Swept, beveled left & right pectoral plates
  ;[-1, 1].forEach((side) => {
    const pecGeo = createBeveledPlate(
      [
        [0, 0.075],
        [side * 0.145 * ts, 0.09],
        [side * 0.175 * ts, 0.015],
        [side * 0.14 * ts, -0.068],
        [side * 0.015 * ts, -0.078],
      ],
      0.052 * ts,
      0.012
    )
    const pec = new THREE.Mesh(pecGeo, armorMat)
    pec.rotation.y = side * -0.26
    pec.rotation.x = 0.14
    pec.position.set(side * 0.095 * ts, 0.175, 0.115 * ts)
    pec.castShadow = true
    rig.chest.add(pec)

    // Raised trapezius / collar-bone armor strap
    const trapGeo = createBeveledPlate(
      [
        [-0.055 * ts, 0.025],
        [0.065 * ts, 0.02],
        [0.055 * ts, -0.025],
        [-0.06 * ts, -0.02],
      ],
      0.13 * ts,
      0.008
    )
    const trap = new THREE.Mesh(trapGeo, secondaryMat)
    trap.rotation.z = side * -0.22
    trap.position.set(side * 0.125 * ts, 0.275, 0.005)
    trap.castShadow = true
    rig.chest.add(trap)

    // Contoured scapula / dorsal back plates (sleek, no giant wings)
    const backGeo = createBeveledPlate(
      [
        [0, 0.09],
        [side * 0.12 * ts, 0.075],
        [side * 0.1 * ts, -0.085],
        [0, -0.065],
      ],
      0.042 * ts,
      0.01
    )
    const backPlate = new THREE.Mesh(backGeo, armorMat)
    backPlate.rotation.y = side * 0.18
    backPlate.rotation.x = -0.1
    backPlate.position.set(side * 0.075 * ts, 0.185, -0.118 * ts)
    backPlate.castShadow = true
    rig.chest.add(backPlate)
  })

  // Central sternum armor spine & subtle recessed reactor slit
  const sternum = new THREE.Mesh(
    createBeveledPlate(
      [
        [-0.036 * ts, 0.08],
        [0.036 * ts, 0.08],
        [0.026 * ts, -0.085],
        [-0.026 * ts, -0.085],
      ],
      0.04 * ts,
      0.007
    ),
    secondaryMat
  )
  sternum.rotation.x = 0.1
  sternum.position.set(0, 0.17, 0.138 * ts)
  rig.chest.add(sternum)

  const sternumSlit = new THREE.Mesh(
    createBeveledPlate(
      [
        [-0.016 * ts, 0.008],
        [0.016 * ts, 0.008],
        [0.012 * ts, -0.008],
        [-0.012 * ts, -0.008],
      ],
      0.01,
      0.002
    ),
    glowMat
  )
  sternumSlit.position.set(0, 0.175, 0.162 * ts)
  rig.chest.add(sternumSlit)

  // Sculpted armored collar ring
  const collar = new THREE.Mesh(
    new THREE.TorusGeometry(0.082 * ts, 0.022 * ts, 10, 20),
    armorMat
  )
  collar.rotation.x = Math.PI / 2 + 0.12
  collar.position.set(0, 0.285, 0.005)
  rig.chest.add(collar)

  // =========================================================================
  // 4. DOMED ANDROID HELMET, EAR DRUMS, HYDRAULIC NECK & TWIN OPTIC SLITS
  // =========================================================================
  const neckColumn = new THREE.Mesh(
    createContouredShell([
      [0.054 * ts, 0.0],
      [0.044 * ts, 0.055],
      [0.048 * ts, 0.115],
    ]),
    chassisMat
  )
  rig.neck.add(neckColumn)

  // Exposed hydraulic neck tendons (distinctive Real Steel detail)
  ;[-1, 1].forEach((side) => {
    rig.neck.add(
      createHydraulicCable(
        [
          [side * 0.052 * ts, 0.0, 0.025],
          [side * 0.044 * ts, 0.055, 0.032],
          [side * 0.036 * ts, 0.11, 0.02],
        ],
        0.011,
        trimMat
      )
    )
    rig.neck.add(
      createHydraulicCable(
        [
          [side * 0.046 * ts, 0.0, -0.025],
          [side * 0.042 * ts, 0.055, -0.035],
          [side * 0.035 * ts, 0.115, -0.02],
        ],
        0.01,
        chassisMat
      )
    )
  })

  // Smooth anatomical domed cranium
  const cranium = new THREE.Mesh(
    new THREE.SphereGeometry(0.094, 24, 20),
    armorMat
  )
  cranium.scale.set(0.88, 1.06, 1.12)
  cranium.position.set(0, 0.195, -0.008)
  cranium.castShadow = true
  rig.neck.add(cranium)

  // Curved crown racing stripe running forehead-to-nape
  const crownStripe = new THREE.Mesh(
    new THREE.TorusGeometry(0.089, 0.016, 8, 20, Math.PI * 0.92),
    secondaryMat
  )
  crownStripe.rotation.y = Math.PI / 2
  crownStripe.rotation.z = -0.15
  crownStripe.scale.set(1.12, 1.04, 1.45)
  crownStripe.position.set(0, 0.195, -0.006)
  rig.neck.add(crownStripe)

  // Sculpted angular brow ridge
  const brow = new THREE.Mesh(
    createBeveledPlate(
      [
        [-0.068, 0.014],
        [0, 0.004],
        [0.068, 0.014],
        [0.058, -0.01],
        [0, -0.016],
        [-0.058, -0.01],
      ],
      0.038,
      0.005
    ),
    armorMat
  )
  brow.rotation.x = 0.22
  brow.position.set(0, 0.194, 0.082)
  rig.neck.add(brow)

  // Recessed dark visor socket
  const eyeSocket = new THREE.Mesh(
    new THREE.SphereGeometry(0.072, 16, 12),
    chassisMat
  )
  eyeSocket.scale.set(0.95, 0.45, 0.9)
  eyeSocket.position.set(0, 0.172, 0.038)
  rig.neck.add(eyeSocket)

  // Twin slanted glowing optic slits
  ;[-1, 1].forEach((side) => {
    const eye = new THREE.Mesh(
      createBeveledPlate(
        [
          [-0.022, 0.004],
          [0.022, 0.007],
          [0.018, -0.005],
          [-0.02, -0.006],
        ],
        0.008,
        0.002
      ),
      glowMat
    )
    eye.rotation.z = side * -0.14
    eye.rotation.y = side * -0.26
    eye.position.set(side * 0.032, 0.174, 0.095)
    rig.neck.add(eye)
  })

  // Tapered armored faceplate & mandible jaw
  const facePlate = new THREE.Mesh(
    createBeveledPlate(
      [
        [-0.058, 0.032],
        [0.058, 0.032],
        [0.044, -0.022],
        [0.024, -0.042],
        [-0.024, -0.042],
        [-0.044, -0.022],
      ],
      0.055,
      0.008
    ),
    secondaryMat
  )
  facePlate.rotation.x = -0.18
  facePlate.position.set(0, 0.132, 0.068)
  facePlate.castShadow = true
  rig.neck.add(facePlate)

  // Signature circular mechanical ear drums
  ;[-1, 1].forEach((side) => {
    const earDrum = createMechanicalDrum(0.04, 0.024, trimMat, chassisMat, armorMat)
    earDrum.position.set(side * 0.084, 0.175, -0.008)
    rig.neck.add(earDrum)
  })

  // =========================================================================
  // 5. ARMS: LAYERED PAULDRONS, CONTOURED SHELLS, DRUM JOINTS & KNUCKLES
  // =========================================================================
  ;([-1, 1] as const).forEach((side) => {
    const clav = side === -1 ? rig.leftClavicle : rig.rightClavicle
    const sh = side === -1 ? rig.leftShoulder : rig.rightShoulder
    const elb = side === -1 ? rig.leftElbow : rig.rightElbow
    const wri = side === -1 ? rig.leftWrist : rig.rightWrist
    const fistAnchor = side === -1 ? rig.leftFist : rig.rightFist

    const clavLen = arch.shoulderSpan - 0.065
    const clavBar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032 * ts, 0.038 * ts, clavLen, 12),
      chassisMat
    )
    clavBar.rotation.z = Math.PI / 2
    clavBar.position.set(side * (clavLen * 0.45), -0.005, -0.005)
    clav.add(clavBar)

    // Exposed mechanical shoulder rotor
    const shoulderDrum = createMechanicalDrum(
      0.062 * lt,
      0.09 * lt,
      chassisMat,
      trimMat,
      trimMat
    )
    shoulderDrum.rotation.y = Math.PI / 2
    sh.add(shoulderDrum)

    // Curved sculpted shoulder pauldron shell (Lathe cap + beveled outer flange)
    const pauldronDome = new THREE.Mesh(
      new THREE.SphereGeometry(0.088 * lt, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.62),
      armorMat
    )
    pauldronDome.scale.set(1.05, 0.92, 1.15)
    pauldronDome.rotation.z = side * -0.45
    pauldronDome.position.set(side * 0.025 * lt, 0.015, 0)
    pauldronDome.castShadow = true
    sh.add(pauldronDome)

    const pauldronFlange = new THREE.Mesh(
      createBeveledPlate(
        [
          [-0.055 * lt, 0.055 * lt],
          [0.055 * lt, 0.055 * lt],
          [0.068 * lt, -0.045 * lt],
          [0, -0.072 * lt],
          [-0.068 * lt, -0.045 * lt],
        ],
        0.026 * lt,
        0.007
      ),
      armorMat
    )
    pauldronFlange.rotation.y = side * (Math.PI / 2)
    pauldronFlange.rotation.z = side * -0.2
    pauldronFlange.position.set(side * 0.088 * lt, -0.01, 0)
    pauldronFlange.castShadow = true
    sh.add(pauldronFlange)

    // Inner bicep frame + contoured muscular bicep armor shell
    const bicepCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04 * lt, 0.036 * lt, arch.upperArmLen, 12),
      chassisMat
    )
    bicepCore.position.y = -arch.upperArmLen * 0.5
    sh.add(bicepCore)

    const bicepShell = new THREE.Mesh(
      createContouredShell([
        [0.042 * lt, -arch.upperArmLen * 0.86],
        [0.058 * lt, -arch.upperArmLen * 0.62],
        [0.062 * lt, -arch.upperArmLen * 0.36],
        [0.048 * lt, -arch.upperArmLen * 0.2],
      ]),
      secondaryMat
    )
    bicepShell.scale.set(0.95, 1, 1.08)
    bicepShell.castShadow = true
    sh.add(bicepShell)

    // Exposed circular elbow drum joint
    const elbowDrum = createMechanicalDrum(
      0.046 * lt,
      0.092 * lt,
      chassisMat,
      trimMat,
      armorMat
    )
    elb.add(elbowDrum)

    // Tapered contoured forearm gauntlet shell
    const forearmShell = new THREE.Mesh(
      createContouredShell([
        [0.044 * lt, -(arch.forearmLen - 0.02)],
        [0.058 * lt, -(arch.forearmLen * 0.55)],
        [0.062 * lt, -(arch.forearmLen * 0.22)],
        [0.048 * lt, -0.035],
      ]),
      armorMat
    )
    forearmShell.scale.set(0.92, 1, 1.12)
    forearmShell.castShadow = true
    elb.add(forearmShell)

    // Sculpted outer forearm vambrace plate
    const vambrace = new THREE.Mesh(
      createBeveledPlate(
        [
          [-0.028 * lt, arch.forearmLen * 0.38],
          [0.028 * lt, arch.forearmLen * 0.38],
          [0.022 * lt, -arch.forearmLen * 0.38],
          [-0.022 * lt, -arch.forearmLen * 0.38],
        ],
        0.024 * lt,
        0.006
      ),
      secondaryMat
    )
    vambrace.rotation.y = side * (Math.PI / 2)
    vambrace.position.set(side * 0.052 * lt, -arch.forearmLen * 0.52, -0.008)
    elb.add(vambrace)

    // Wrist collar
    const wristCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042 * lt, 0.046 * lt, 0.048, 14),
      chassisMat
    )
    wristCollar.position.y = -0.015
    wri.add(wristCollar)

    // Sculpted armored fist & 4 articulated metallic knuckles
    const handCore = new THREE.Mesh(
      createBeveledPlate(
        [
          [-0.046 * lt, 0.052 * lt],
          [0.046 * lt, 0.052 * lt],
          [0.052 * lt, -0.042 * lt],
          [-0.052 * lt, -0.042 * lt],
        ],
        0.075 * lt,
        0.012
      ),
      armorMat
    )
    handCore.castShadow = true
    fistAnchor.add(handCore)

    for (let f = 0; f < 4; f++) {
      const knuckle = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.012 * lt, 0.055 * lt, 4, 8),
        trimMat
      )
      knuckle.rotation.z = Math.PI / 2
      knuckle.position.set(0, (0.032 - f * 0.022) * lt, 0.048 * lt)
      fistAnchor.add(knuckle)
    }

    const thumb = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.015 * lt, 0.038 * lt, 4, 8),
      secondaryMat
    )
    thumb.rotation.z = side * 0.35
    thumb.position.set(-side * 0.052 * lt, 0.012 * lt, 0.03 * lt)
    fistAnchor.add(thumb)
  })

  // =========================================================================
  // 6. LEGS: CONTOURED THIGH ARMOR, KNEE DRUMS, GREAVES & ARTICULATED BOOTS
  // =========================================================================
  ;([-1, 1] as const).forEach((side) => {
    const hip = side === -1 ? rig.leftHip : rig.rightHip
    const knee = side === -1 ? rig.leftKnee : rig.rightKnee
    const ankle = side === -1 ? rig.leftAnkle : rig.rightAnkle

    // Hip mechanical ball & socket
    const hipBall = new THREE.Mesh(
      new THREE.SphereGeometry(0.068 * ts, 16, 16),
      chassisMat
    )
    hip.add(hipBall)

    // Inner thigh hydraulic frame
    const thighCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06 * lt, 0.05 * lt, arch.thighLen, 12),
      chassisMat
    )
    thighCore.position.y = -arch.thighLen * 0.5
    hip.add(thighCore)

    // Anatomically sculpted thigh armor shell (tapered toward knee)
    const thighShell = new THREE.Mesh(
      createContouredShell([
        [0.062 * lt, -(arch.thighLen - 0.03)],
        [0.08 * lt, -(arch.thighLen * 0.58)],
        [0.088 * lt, -(arch.thighLen * 0.25)],
        [0.072 * lt, -0.04],
      ]),
      armorMat
    )
    thighShell.scale.set(0.94, 1, 1.12)
    thighShell.castShadow = true
    hip.add(thighShell)

    // Raised beveled front quadriceps armor plate
    const quadPlate = new THREE.Mesh(
      createBeveledPlate(
        [
          [-0.048 * lt, arch.thighLen * 0.36],
          [0.048 * lt, arch.thighLen * 0.36],
          [0.036 * lt, -arch.thighLen * 0.36],
          [-0.036 * lt, -arch.thighLen * 0.36],
        ],
        0.025 * lt,
        0.008
      ),
      armorMat
    )
    quadPlate.position.set(0, -arch.thighLen * 0.48, 0.075 * lt)
    quadPlate.castShadow = true
    hip.add(quadPlate)

    // Diagonal tactical stripe on the blue fighter's thigh
    if (c.hasThighStripes) {
      const stripe = new THREE.Mesh(
        new THREE.TorusGeometry(0.084 * lt, 0.011 * lt, 6, 20),
        secondaryMat
      )
      stripe.rotation.x = Math.PI / 2 + 0.42
      stripe.rotation.y = side * 0.25
      stripe.scale.set(0.96, 1.12, 1)
      stripe.position.set(0, -arch.thighLen * 0.52, 0.002)
      hip.add(stripe)
    }

    // Exposed circular knee drum + sculpted patella shield
    const kneeDrum = createMechanicalDrum(
      0.056 * lt,
      0.128 * lt,
      chassisMat,
      trimMat,
      armorMat
    )
    knee.add(kneeDrum)

    const patella = new THREE.Mesh(
      createBeveledPlate(
        [
          [-0.042 * lt, 0.048],
          [0.042 * lt, 0.048],
          [0.034 * lt, -0.044],
          [0, -0.06],
          [-0.034 * lt, -0.044],
        ],
        0.028 * lt,
        0.008
      ),
      secondaryMat
    )
    patella.rotation.x = -0.14
    patella.position.set(0, 0.01, 0.078 * lt)
    patella.castShadow = true
    knee.add(patella)

    // Anatomically flared calf & shin greave shell
    const shinShell = new THREE.Mesh(
      createContouredShell([
        [0.048 * lt, -(arch.shinLen - 0.02)],
        [0.066 * lt, -(arch.shinLen * 0.58)],
        [0.078 * lt, -(arch.shinLen * 0.28)],
        [0.062 * lt, -0.04],
      ]),
      armorMat
    )
    shinShell.scale.set(0.92, 1, 1.15)
    shinShell.castShadow = true
    knee.add(shinShell)

    // Sharp beveled shin crest guard
    const shinCrest = new THREE.Mesh(
      createBeveledPlate(
        [
          [-0.035 * lt, arch.shinLen * 0.36],
          [0.035 * lt, arch.shinLen * 0.36],
          [0.024 * lt, -arch.shinLen * 0.36],
          [-0.024 * lt, -arch.shinLen * 0.36],
        ],
        0.026 * lt,
        0.008
      ),
      secondaryMat
    )
    shinCrest.position.set(0, -arch.shinLen * 0.48, 0.068 * lt)
    knee.add(shinCrest)

    // Ankle hydraulic joint & multi-part sculpted combat boot
    const ankleDrum = createMechanicalDrum(
      0.044 * lt,
      0.105 * lt,
      chassisMat,
      trimMat,
      trimMat
    )
    ankleDrum.position.y = 0.02
    ankle.add(ankleDrum)

    const bootChassis = new THREE.Mesh(
      createBeveledPlate(
        [
          [-0.056 * lt, 0.085],
          [0.056 * lt, 0.085],
          [0.062 * lt, -0.055],
          [-0.062 * lt, -0.055],
        ],
        0.046,
        0.008
      ),
      armorMat
    )
    bootChassis.rotation.x = Math.PI / 2
    bootChassis.position.set(0, -0.004, 0.035)
    bootChassis.castShadow = true
    ankle.add(bootChassis)

    const toeCap = new THREE.Mesh(
      createBeveledPlate(
        [
          [-0.052 * lt, 0.048],
          [0.052 * lt, 0.048],
          [0.042 * lt, -0.042],
          [-0.042 * lt, -0.042],
        ],
        0.034,
        0.008
      ),
      secondaryMat
    )
    toeCap.rotation.x = Math.PI / 2 + 0.14
    toeCap.position.set(0, -0.008, 0.135)
    toeCap.castShadow = true
    ankle.add(toeCap)
  })
}

// =========================================================================
// CHARACTER ROSTER — SCULPTED EXO-COMBAT ANDROIDS
// =========================================================================
export const CHARACTERS: Record<string, BoxerArchetype> = {
  agile: {
    id: 'agile',
    name: 'COBALT-07 (Tactical Striker)',
    shoulderSpan: 0.255,
    torsoScale: 1.0,
    limbThickness: 1.0,
    upperArmLen: 0.27,
    forearmLen: 0.26,
    thighLen: 0.41,
    shinLen: 0.42,
    buildBody(rig) {
      attachMechMeshes(rig, {
        armorHex: 0x3d70a6, // Battle-worn Steel Blue
        secondaryHex: 0xdbe4ee, // Off-white / Silver Armor Panels
        chassisHex: 0x1a2029, // Dark Gunmetal Inner Frame
        trimHex: 0x6b7a8f, // Brushed Titanium Drums
        glowHex: 0x7dd3fc, // Ice Cyan Optics
        hasThighStripes: true,
      })
    },
  },

  slugger: {
    id: 'slugger',
    name: 'CRIMSON-09 (Heavy Brawler)',
    shoulderSpan: 0.285,
    torsoScale: 1.1,
    limbThickness: 1.12,
    upperArmLen: 0.28,
    forearmLen: 0.27,
    thighLen: 0.41,
    shinLen: 0.42,
    buildBody(rig) {
      attachMechMeshes(rig, {
        armorHex: 0x8f2424, // Weathered Crimson Armor
        secondaryHex: 0x5c1919, // Deep Maroon Accent Plates
        chassisHex: 0x181c24, // Dark Steel Inner Frame
        trimHex: 0x566070, // Brushed Gunmetal Drums
        glowHex: 0xf97316, // Amber-Orange Optics
        hasThighStripes: false,
      })
    },
  },
}