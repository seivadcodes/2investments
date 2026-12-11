import * as THREE from 'three'
import { AnimState, BoxerArchetype, BoxerRig } from './types'

export type HeadStyle = 'standard' | 'cyclops' | 'crowned'
export type PauldronStyle = 'standard' | 'heavy_bulk' | 'sleek'
export type BackStyle = 'vents' | 'fins' | 'reactor'

export type Specialty =
  | 'HEADHUNTER'
  | 'KICKBOXER'
  | 'LEG_REAPER'
  | 'GROUND_EXECUTIONER'
  | 'HEAVY_BRAWLER'
  | 'COUNTER_ASSASSIN'

export interface MechPalette {
  armorHex: number
  secondaryHex: number
  chassisHex: number
  trimHex: number
  glowHex: number
  glowCoreHex: number
  hasTacticalStripes?: boolean
  emblemType: 'shield' | 'chevron'
  headStyle?: HeadStyle
  pauldronStyle?: PauldronStyle
  backStyle?: BackStyle
}

export interface Participant {
  id: string
  name: string
  specialty: Specialty
  maxHp: number
  mercy: number
  moveWeights: Partial<Record<AnimState, number>>
  archetype: BoxerArchetype
}

export interface ParticipantOverride {
  id: string
  name: string
  specialty: Specialty
  maxHp?: number
  mercy?: number
  scale?: { torso?: number; limbs?: number; armBonus?: number }
  palette?: Partial<MechPalette>
  moveWeights?: Partial<Record<AnimState, number>>
}

// =========================================================================
// 1. PROCEDURAL STUDIO ENVIRONMENT MAP (REALISTIC METAL PBR)
// =========================================================================
let cachedStudioEnv: THREE.Texture | null = null

function getStudioEnvMap(): THREE.Texture {
  if (cachedStudioEnv) return cachedStudioEnv

  const w = 512
  const h = 256
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!

  const bg = ctx.createLinearGradient(0, 0, 0, h)
  bg.addColorStop(0.0, '#1e293b')
  bg.addColorStop(0.45, '#334155')
  bg.addColorStop(0.52, '#0f172a')
  bg.addColorStop(1.0, '#090d16')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, w, h)

  const lights = [
    { x: 90, y: 36, rx: 75, ry: 18, color: 'rgba(240, 248, 255, 0.95)' },
    { x: 256, y: 28, rx: 110, ry: 22, color: 'rgba(255, 255, 255, 1.0)' },
    { x: 420, y: 38, rx: 75, ry: 18, color: 'rgba(224, 242, 254, 0.9)' },
    { x: 45, y: 120, rx: 22, ry: 55, color: 'rgba(251, 146, 60, 0.55)' },
    { x: 468, y: 120, rx: 22, ry: 55, color: 'rgba(56, 189, 248, 0.55)' },
  ]

  for (const l of lights) {
    const grad = ctx.createRadialGradient(l.x, l.y, 2, l.x, l.y, Math.max(l.rx, l.ry))
    grad.addColorStop(0, l.color)
    grad.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.save()
    ctx.translate(l.x, l.y)
    ctx.scale(l.rx / Math.max(l.rx, l.ry), l.ry / Math.max(l.rx, l.ry))
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.arc(0, 0, Math.max(l.rx, l.ry), 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.mapping = THREE.EquirectangularReflectionMapping
  if ('colorSpace' in tex) {
    ;(tex as THREE.Texture & { colorSpace: string }).colorSpace = THREE.SRGBColorSpace
  }
  cachedStudioEnv = tex
  return tex
}

// =========================================================================
// 2. 4-CHANNEL 512x512 WEATHERED ARMOR & CARBON-FIBER PBR TEXTURES
// =========================================================================
interface PBRTextureSet {
  map: THREE.CanvasTexture
  roughnessMap: THREE.CanvasTexture
  metalnessMap: THREE.CanvasTexture
  bumpMap: THREE.CanvasTexture
}

const pbrCache = new Map<string, PBRTextureSet>()

function getWeatheredArmorTextures(baseHex: number, scratchHex = 0xdbe4ee): PBRTextureSet {
  const key = `${baseHex}_${scratchHex}`
  const existing = pbrCache.get(key)
  if (existing) return existing

  const size = 512
  const cCanvas = document.createElement('canvas')
  const rCanvas = document.createElement('canvas')
  const mCanvas = document.createElement('canvas')
  const bCanvas = document.createElement('canvas')
  cCanvas.width = rCanvas.width = mCanvas.width = bCanvas.width = size
  cCanvas.height = rCanvas.height = mCanvas.height = bCanvas.height = size

  const cCtx = cCanvas.getContext('2d')!
  const rCtx = rCanvas.getContext('2d')!
  const mCtx = mCanvas.getContext('2d')!
  const bCtx = bCanvas.getContext('2d')!

  const base = new THREE.Color(baseHex)
  const scratchCol = new THREE.Color(scratchHex)

  cCtx.fillStyle = `#${base.getHexString()}`
  cCtx.fillRect(0, 0, size, size)
  rCtx.fillStyle = 'rgb(92, 92, 92)'
  rCtx.fillRect(0, 0, size, size)
  mCtx.fillStyle = 'rgb(174, 174, 174)'
  mCtx.fillRect(0, 0, size, size)
  bCtx.fillStyle = 'rgb(128, 128, 128)'
  bCtx.fillRect(0, 0, size, size)

  let seed = (baseHex & 0xfffff) + 4242
  const rand = () => {
    seed = (seed * 16807) % 2147483647
    return (seed - 1) / 2147483646
  }

  for (let i = 0; i < 1200; i++) {
    const x = rand() * size
    const y = rand() * size
    const len = 12 + rand() * 45
    cCtx.strokeStyle = rand() > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.04)'
    cCtx.lineWidth = 1
    cCtx.beginPath()
    cCtx.moveTo(x, y)
    cCtx.lineTo(x + len, y + (rand() - 0.5) * 2)
    cCtx.stroke()
  }

  for (let i = 0; i < 45; i++) {
    const gx = rand() * size
    const gy = rand() * size
    const gr = 18 + rand() * 55
    const gGrad = cCtx.createRadialGradient(gx, gy, 2, gx, gy, gr)
    gGrad.addColorStop(0, 'rgba(10, 13, 18, 0.16)')
    gGrad.addColorStop(1, 'rgba(10, 13, 18, 0)')
    cCtx.fillStyle = gGrad
    cCtx.beginPath()
    cCtx.arc(gx, gy, gr, 0, Math.PI * 2)
    cCtx.fill()

    const rGrad = rCtx.createRadialGradient(gx, gy, 2, gx, gy, gr)
    rGrad.addColorStop(0, 'rgba(210, 210, 210, 0.35)')
    rGrad.addColorStop(1, 'rgba(210, 210, 210, 0)')
    rCtx.fillStyle = rGrad
    rCtx.beginPath()
    rCtx.arc(gx, gy, gr, 0, Math.PI * 2)
    rCtx.fill()
  }

  const seams = [96, 256, 416]
  for (const s of seams) {
    cCtx.strokeStyle = 'rgba(8, 11, 16, 0.55)'
    bCtx.strokeStyle = 'rgb(28, 28, 28)'
    cCtx.lineWidth = bCtx.lineWidth = 2.5
    cCtx.beginPath()
    cCtx.moveTo(0, s)
    cCtx.lineTo(size, s)
    cCtx.stroke()
    bCtx.beginPath()
    bCtx.moveTo(0, s)
    bCtx.lineTo(size, s)
    bCtx.stroke()

    cCtx.strokeStyle = `rgba(${Math.round(scratchCol.r * 255)}, ${Math.round(
      scratchCol.g * 255
    )}, ${Math.round(scratchCol.b * 255)}, 0.32)`
    mCtx.strokeStyle = 'rgb(245, 245, 245)'
    rCtx.strokeStyle = 'rgb(42, 42, 42)'
    cCtx.lineWidth = mCtx.lineWidth = rCtx.lineWidth = 1.5
    for (const ctx of [cCtx, mCtx, rCtx]) {
      ctx.beginPath()
      ctx.moveTo(0, s + 3)
      ctx.lineTo(size, s + 3)
      ctx.stroke()
    }

    for (let rx = 24; rx < size; rx += 48) {
      for (const offset of [-10, 10]) {
        bCtx.fillStyle = 'rgb(45, 45, 45)'
        bCtx.beginPath()
        bCtx.arc(rx, s + offset, 3.2, 0, Math.PI * 2)
        bCtx.fill()

        bCtx.fillStyle = 'rgb(195, 195, 195)'
        bCtx.beginPath()
        bCtx.arc(rx, s + offset, 2.0, 0, Math.PI * 2)
        bCtx.fill()

        mCtx.fillStyle = 'rgb(250, 250, 250)'
        mCtx.beginPath()
        mCtx.arc(rx, s + offset, 2.2, 0, Math.PI * 2)
        mCtx.fill()
      }
    }
  }

  for (let i = 0; i < 340; i++) {
    const x = rand() * size
    const y = rand() * size
    const len = 5 + rand() * 38
    const ang = rand() * Math.PI * 2
    const dx = Math.cos(ang) * len
    const dy = Math.sin(ang) * len
    const isBareSteel = rand() > 0.36

    if (isBareSteel) {
      cCtx.strokeStyle = `rgba(${Math.round(scratchCol.r * 255)}, ${Math.round(
        scratchCol.g * 255
      )}, ${Math.round(scratchCol.b * 255)}, ${0.25 + rand() * 0.35})`
      mCtx.strokeStyle = 'rgb(252, 252, 252)'
      rCtx.strokeStyle = 'rgb(36, 36, 36)'
      bCtx.strokeStyle = 'rgb(85, 85, 85)'
    } else {
      cCtx.strokeStyle = 'rgba(10, 12, 16, 0.38)'
      mCtx.strokeStyle = 'rgb(120, 120, 120)'
      rCtx.strokeStyle = 'rgb(195, 195, 195)'
      bCtx.strokeStyle = 'rgb(65, 65, 65)'
    }

    const lw = 0.6 + rand() * 1.8
    cCtx.lineWidth = mCtx.lineWidth = rCtx.lineWidth = bCtx.lineWidth = lw
    for (const ctx of [cCtx, mCtx, rCtx, bCtx]) {
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x + dx, y + dy)
      ctx.stroke()
    }
  }

  const wrap = (canvas: HTMLCanvasElement, isSRGB = false) => {
    const t = new THREE.CanvasTexture(canvas)
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.anisotropy = 4
    if (isSRGB && 'colorSpace' in t) {
      ;(t as THREE.Texture & { colorSpace: string }).colorSpace = THREE.SRGBColorSpace
    }
    return t
  }

  const set: PBRTextureSet = {
    map: wrap(cCanvas, true),
    roughnessMap: wrap(rCanvas),
    metalnessMap: wrap(mCanvas),
    bumpMap: wrap(bCanvas),
  }
  pbrCache.set(key, set)
  return set
}

let cachedCarbonSet: PBRTextureSet | null = null

function getCarbonWeaveTextures(): PBRTextureSet {
  if (cachedCarbonSet) return cachedCarbonSet

  const size = 128
  const cCanvas = document.createElement('canvas')
  const rCanvas = document.createElement('canvas')
  const bCanvas = document.createElement('canvas')
  const mCanvas = document.createElement('canvas')
  cCanvas.width = rCanvas.width = bCanvas.width = mCanvas.width = size
  cCanvas.height = rCanvas.height = bCanvas.height = mCanvas.height = size

  const cCtx = cCanvas.getContext('2d')!
  const rCtx = rCanvas.getContext('2d')!
  const bCtx = bCanvas.getContext('2d')!
  const mCtx = mCanvas.getContext('2d')!

  cCtx.fillStyle = '#14181f'
  cCtx.fillRect(0, 0, size, size)
  rCtx.fillStyle = 'rgb(135,135,135)'
  rCtx.fillRect(0, 0, size, size)
  bCtx.fillStyle = 'rgb(110,110,110)'
  bCtx.fillRect(0, 0, size, size)
  mCtx.fillStyle = 'rgb(95,95,95)'
  mCtx.fillRect(0, 0, size, size)

  const step = 8
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      const diag = ((x + y) / step) % 2 === 0
      cCtx.fillStyle = diag ? '#222834' : '#11141a'
      cCtx.fillRect(x, y, step - 1, step - 1)
      bCtx.fillStyle = diag ? 'rgb(165,165,165)' : 'rgb(85,85,85)'
      bCtx.fillRect(x, y, step - 1, step - 1)
      rCtx.fillStyle = diag ? 'rgb(85,85,85)' : 'rgb(165,165,165)'
      rCtx.fillRect(x, y, step - 1, step - 1)
    }
  }

  const wrap = (c: HTMLCanvasElement, srgb = false) => {
    const t = new THREE.CanvasTexture(c)
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.repeat.set(4, 4)
    if (srgb && 'colorSpace' in t) {
      ;(t as THREE.Texture & { colorSpace: string }).colorSpace = THREE.SRGBColorSpace
    }
    return t
  }

  cachedCarbonSet = {
    map: wrap(cCanvas, true),
    roughnessMap: wrap(rCanvas),
    metalnessMap: wrap(mCanvas),
    bumpMap: wrap(bCanvas),
  }
  return cachedCarbonSet
}

// =========================================================================
// 3. HARD-SURFACE GEOMETRY BUILDERS
// =========================================================================
interface LoftSection {
  y: number
  rx: number
  rz: number
  zOffset?: number
  squareness?: number
}

function createLoftedArmor(sections: LoftSection[], radialSegs = 28): THREE.BufferGeometry {
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const ringCount = sections.length
  const cols = radialSegs + 1

  for (let i = 0; i < ringCount; i++) {
    const s = sections[i]
    const n = s.squareness ?? 2.6
    const exp = 2 / n
    const v = i / (ringCount - 1)
    const zOff = s.zOffset ?? 0

    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs
      const theta = u * Math.PI * 2
      const cosT = Math.cos(theta)
      const sinT = Math.sin(theta)
      const x = Math.sign(cosT) * Math.pow(Math.abs(cosT), exp) * s.rx
      const z = Math.sign(sinT) * Math.pow(Math.abs(sinT), exp) * s.rz + zOff
      positions.push(x, s.y, z)
      uvs.push(u * 2, v * 2)
    }
  }

  for (let i = 0; i < ringCount - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * cols + j
      const b = (i + 1) * cols + j
      const c = (i + 1) * cols + (j + 1)
      const d = i * cols + (j + 1)
      indices.push(a, d, b)
      indices.push(b, d, c)
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

function createBeveledPlate(
  pts: [number, number][],
  depth: number,
  bevel = 0.008
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape()
  shape.moveTo(pts[0][0], pts[0][1])
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1])
  shape.closePath()

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 10,
  })
  geo.center()

  // Scale meter-space UVs so 512x512 panel seams, rivets & scratches pop on plates
  const uv = geo.attributes.uv
  if (uv) {
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * 4.5, uv.getY(i) * 4.5)
    }
    uv.needsUpdate = true
  }

  geo.computeVertexNormals()
  return geo
}

function createHydraulicHose(
  points: [number, number, number][],
  radius: number,
  mat: THREE.Material
): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)))
  const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, radius, 8, false), mat)
  mesh.castShadow = true
  return mesh
}

function createTelescopicPiston(
  p1: [number, number, number],
  p2: [number, number, number],
  radius: number,
  sleeveMat: THREE.Material,
  rodMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group()
  const v1 = new THREE.Vector3(...p1)
  const v2 = new THREE.Vector3(...p2)
  const dir = new THREE.Vector3().subVectors(v2, v1)
  const len = dir.length()
  const mid = new THREE.Vector3().addVectors(v1, v2).multiplyScalar(0.5)
  const quat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    dir.clone().normalize()
  )

  const rod = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.62, radius * 0.62, len, 10), rodMat)
  rod.position.copy(mid)
  rod.quaternion.copy(quat)
  g.add(rod)

  const sleeve = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, len * 0.56, 12),
    sleeveMat
  )
  sleeve.position.copy(v1).addScaledVector(dir, 0.28)
  sleeve.quaternion.copy(quat)
  sleeve.castShadow = true
  g.add(sleeve)
  return g
}

function createBearingDrum(
  radius: number,
  width: number,
  housingMat: THREE.Material,
  ringMat: THREE.Material,
  coreMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group()
  const outer = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, width, 24), housingMat)
  outer.rotation.z = Math.PI / 2
  outer.castShadow = true
  g.add(outer)

  const bevelLip = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.84, radius * 0.88, width * 1.08, 24),
    ringMat
  )
  bevelLip.rotation.z = Math.PI / 2
  g.add(bevelLip)

  const innerWell = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.58, radius * 0.58, width * 1.12, 20),
    coreMat
  )
  innerWell.rotation.z = Math.PI / 2
  g.add(innerWell)

  const hubCap = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.28, radius * 0.28, width * 1.18, 14),
    ringMat
  )
  hubCap.rotation.z = Math.PI / 2
  g.add(hubCap)

  const boltGeo = new THREE.CylinderGeometry(radius * 0.065, radius * 0.065, width * 1.14, 6)
  boltGeo.rotateZ(Math.PI / 2)
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2
    const bolt = new THREE.Mesh(boltGeo, housingMat)
    bolt.position.set(0, Math.cos(a) * radius * 0.71, Math.sin(a) * radius * 0.71)
    g.add(bolt)
  }
  return g
}

// =========================================================================
// 4. MASTER EXO-COMBAT ANDROID BUILDER (WITH MODULAR SILHOUETTES)
// =========================================================================
export function attachMechMeshes(rig: BoxerRig, c: MechPalette) {
  const arch = rig.archetype
  const ts = arch.torsoScale
  const lt = arch.limbThickness
  const headStyle = c.headStyle ?? 'standard'
  const pauldronStyle = c.pauldronStyle ?? 'standard'
  const backStyle = c.backStyle ?? 'vents'

  const envMap = getStudioEnvMap()
  const armorTex = getWeatheredArmorTextures(c.armorHex, 0xdbe4ee)
  const secTex = getWeatheredArmorTextures(c.secondaryHex, 0xf1f5f9)
  const carbonTex = getCarbonWeaveTextures()

  const armorMat = new THREE.MeshStandardMaterial({
    map: armorTex.map,
    roughnessMap: armorTex.roughnessMap,
    metalnessMap: armorTex.metalnessMap,
    bumpMap: armorTex.bumpMap,
    bumpScale: 0.01,
    envMap,
    envMapIntensity: 1.15,
    roughness: 0.44,
    metalness: 0.82,
  })

  const secondaryMat = new THREE.MeshStandardMaterial({
    map: secTex.map,
    roughnessMap: secTex.roughnessMap,
    metalnessMap: secTex.metalnessMap,
    bumpMap: secTex.bumpMap,
    bumpScale: 0.008,
    envMap,
    envMapIntensity: 1.1,
    roughness: 0.4,
    metalness: 0.78,
  })

  const chassisMat = new THREE.MeshStandardMaterial({
    map: carbonTex.map,
    roughnessMap: carbonTex.roughnessMap,
    metalnessMap: carbonTex.metalnessMap,
    bumpMap: carbonTex.bumpMap,
    bumpScale: 0.007,
    envMap,
    envMapIntensity: 0.9,
    roughness: 0.52,
    metalness: 0.65,
  })

  const trimMat = new THREE.MeshStandardMaterial({
    color: c.trimHex,
    envMap,
    envMapIntensity: 1.35,
    roughness: 0.24,
    metalness: 0.94,
  })

  const glowOuterMat = new THREE.MeshStandardMaterial({
    color: c.glowHex,
    emissive: c.glowHex,
    emissiveIntensity: 3.6,
    roughness: 0.1,
    metalness: 0.05,
  })

  const glowCoreMat = new THREE.MeshStandardMaterial({
    color: c.glowCoreHex,
    emissive: c.glowCoreHex,
    emissiveIntensity: 5.2,
    roughness: 0.05,
    metalness: 0.0,
  })

  // A. PELVIS & GROIN
  const pelvisInner = new THREE.Mesh(
    createLoftedArmor([
      { y: -0.095, rx: 0.055 * ts, rz: 0.055 * ts, squareness: 2.2 },
      { y: -0.035, rx: 0.125 * ts, rz: 0.095 * ts, squareness: 2.6 },
      { y: 0.045, rx: 0.155 * ts, rz: 0.115 * ts, squareness: 2.8 },
      { y: 0.085, rx: 0.135 * ts, rz: 0.105 * ts, squareness: 2.4 },
    ]),
    chassisMat
  )
  pelvisInner.castShadow = true
  rig.hips.add(pelvisInner)

  const groinGuard = new THREE.Mesh(
    createBeveledPlate(
      [
        [-0.082 * ts, 0.068],
        [0.082 * ts, 0.068],
        [0.054 * ts, -0.042],
        [0, -0.088],
        [-0.054 * ts, -0.042],
      ],
      0.044 * ts,
      0.011
    ),
    armorMat
  )
  groinGuard.rotation.x = 0.2
  groinGuard.position.set(0, -0.012, 0.096 * ts)
  groinGuard.castShadow = true
  rig.hips.add(groinGuard)

  const groinRidge = new THREE.Mesh(
    createBeveledPlate(
      [
        [-0.024 * ts, 0.058],
        [0.024 * ts, 0.058],
        [0.015 * ts, -0.065],
        [-0.015 * ts, -0.065],
      ],
      0.018 * ts,
      0.005
    ),
    secondaryMat
  )
  groinRidge.rotation.x = 0.2
  groinRidge.position.set(0, -0.012, 0.122 * ts)
  rig.hips.add(groinRidge)

  ;[-1, 1].forEach((side) => {
    const hipBelt = new THREE.Mesh(
      createBeveledPlate(
        [
          [-0.055 * ts, 0.034],
          [0.068 * ts, 0.048],
          [0.072 * ts, -0.036],
          [-0.048 * ts, -0.026],
        ],
        0.034 * ts,
        0.008
      ),
      secondaryMat
    )
    hipBelt.rotation.y = side * 0.76
    hipBelt.rotation.z = side * 0.18
    hipBelt.position.set(side * 0.138 * ts, 0.022, 0.046 * ts)
    hipBelt.castShadow = true
    rig.hips.add(hipBelt)
  })

  // B. ABDOMEN & PISTONS
  const waistCore = new THREE.Mesh(
    createLoftedArmor([
      { y: -0.01, rx: 0.115 * ts, rz: 0.092 * ts, squareness: 2.2 },
      { y: 0.095, rx: 0.104 * ts, rz: 0.085 * ts, squareness: 2.2 },
      { y: 0.195, rx: 0.126 * ts, rz: 0.098 * ts, squareness: 2.4 },
    ]),
    chassisMat
  )
  waistCore.castShadow = true
  rig.lowerSpine.add(waistCore)

  ;[-1, 1].forEach((side) => {
    rig.lowerSpine.add(
      createTelescopicPiston(
        [side * 0.118 * ts, 0.005, 0.028],
        [side * 0.135 * ts, 0.185, 0.022],
        0.015 * ts,
        chassisMat,
        trimMat
      )
    )
    rig.lowerSpine.add(
      createHydraulicHose(
        [
          [side * 0.102 * ts, 0.005, -0.048],
          [side * 0.094 * ts, 0.095, -0.062],
          [side * 0.112 * ts, 0.185, -0.045],
        ],
        0.012 * ts,
        trimMat
      )
    )
  })

  for (let row = 0; row < 3; row++) {
    const w = (0.086 + row * 0.014) * ts
    const abPlate = new THREE.Mesh(
      createBeveledPlate(
        [
          [-w, 0.024],
          [0, 0.011],
          [w, 0.024],
          [w * 0.85, -0.017],
          [0, -0.028],
          [-w * 0.85, -0.017],
        ],
        0.038 * ts,
        0.008
      ),
      row === 1 ? secondaryMat : armorMat
    )
    abPlate.rotation.x = 0.13
    abPlate.position.set(0, 0.038 + row * 0.053, 0.086 * ts)
    abPlate.castShadow = true
    rig.lowerSpine.add(abPlate)
  }

  // C. CHEST, REACTOR CORE & MODULAR BACKPACK
  const ribCage = new THREE.Mesh(
    createLoftedArmor([
      { y: 0.01, rx: 0.132 * ts, rz: 0.098 * ts, squareness: 2.6 },
      { y: 0.135, rx: 0.188 * ts, rz: 0.132 * ts, squareness: 3.1 },
      { y: 0.245, rx: 0.212 * ts, rz: 0.138 * ts, squareness: 3.2 },
      { y: 0.295, rx: 0.142 * ts, rz: 0.105 * ts, squareness: 2.5 },
    ]),
    chassisMat
  )
  ribCage.castShadow = true
  rig.chest.add(ribCage)

  ;[-1, 1].forEach((side) => {
    const pecMain = new THREE.Mesh(
      createBeveledPlate(
        [
          [0, 0.082],
          [side * 0.155 * ts, 0.098],
          [side * 0.188 * ts, 0.018],
          [side * 0.148 * ts, -0.072],
          [side * 0.016 * ts, -0.084],
        ],
        0.054 * ts,
        0.013
      ),
      armorMat
    )
    pecMain.rotation.y = side * -0.27
    pecMain.rotation.x = 0.14
    pecMain.position.set(side * 0.098 * ts, 0.175, 0.118 * ts)
    pecMain.castShadow = true
    rig.chest.add(pecMain)

    const pecAccent = new THREE.Mesh(
      createBeveledPlate(
        [
          [side * 0.02 * ts, 0.028],
          [side * 0.145 * ts, 0.036],
          [side * 0.155 * ts, -0.012],
          [side * 0.025 * ts, -0.018],
        ],
        0.022 * ts,
        0.006
      ),
      secondaryMat
    )
    pecAccent.rotation.y = side * -0.27
    pecAccent.rotation.x = 0.05
    pecAccent.position.set(side * 0.102 * ts, 0.242, 0.136 * ts)
    rig.chest.add(pecAccent)

    const yoke = new THREE.Mesh(
      createBeveledPlate(
        [
          [-0.062 * ts, 0.026],
          [0.072 * ts, 0.022],
          [0.062 * ts, -0.026],
          [-0.066 * ts, -0.022],
        ],
        0.145 * ts,
        0.009
      ),
      secondaryMat
    )
    yoke.rotation.z = side * -0.22
    yoke.position.set(side * 0.132 * ts, 0.278, 0.004)
    yoke.castShadow = true
    rig.chest.add(yoke)

    const backPlate = new THREE.Mesh(
      createBeveledPlate(
        [
          [0, 0.096],
          [side * 0.132 * ts, 0.082],
          [side * 0.112 * ts, -0.09],
          [0, -0.07],
        ],
        0.044 * ts,
        0.011
      ),
      armorMat
    )
    backPlate.rotation.y = side * 0.2
    backPlate.rotation.x = -0.1
    backPlate.position.set(side * 0.078 * ts, 0.185, -0.122 * ts)
    backPlate.castShadow = true
    rig.chest.add(backPlate)

    // Modular Back Silhouette
    if (backStyle === 'fins') {
      const fin = new THREE.Mesh(
        createBeveledPlate(
          [
            [0, 0],
            [side * 0.045 * ts, 0.17 * ts],
            [side * 0.095 * ts, 0.14 * ts],
            [side * 0.03 * ts, -0.06 * ts],
          ],
          0.018 * ts,
          0.004
        ),
        secondaryMat
      )
      fin.rotation.y = side * 0.45
      fin.rotation.x = -0.25
      fin.position.set(side * 0.11 * ts, 0.22, -0.155 * ts)
      fin.castShadow = true
      rig.chest.add(fin)
    } else {
      const ventRing = new THREE.Mesh(
        new THREE.CylinderGeometry(0.026 * ts, 0.032 * ts, 0.028, 14),
        trimMat
      )
      ventRing.rotation.x = Math.PI / 2 - 0.15
      ventRing.position.set(side * 0.082 * ts, 0.145, -0.145 * ts)
      rig.chest.add(ventRing)
    }
  })

  if (backStyle === 'reactor') {
    const spinePod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032 * ts, 0.038 * ts, 0.18 * ts, 8),
      chassisMat
    )
    spinePod.position.set(0, 0.18, -0.152 * ts)
    rig.chest.add(spinePod)

    const spineGlow = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018 * ts, 0.018 * ts, 0.14 * ts, 8),
      glowOuterMat
    )
    spineGlow.position.set(0, 0.18, -0.168 * ts)
    rig.chest.add(spineGlow)
  }

  const sternum = new THREE.Mesh(
    createBeveledPlate(
      [
        [-0.04 * ts, 0.088],
        [0.04 * ts, 0.088],
        [0.028 * ts, -0.09],
        [-0.028 * ts, -0.09],
      ],
      0.042 * ts,
      0.008
    ),
    secondaryMat
  )
  sternum.rotation.x = 0.1
  sternum.position.set(0, 0.172, 0.144 * ts)
  rig.chest.add(sternum)

  const coreHousing = new THREE.Mesh(
    new THREE.CylinderGeometry(0.026 * ts, 0.03 * ts, 0.022, 6),
    chassisMat
  )
  coreHousing.rotation.x = Math.PI / 2 + 0.1
  coreHousing.position.set(0, 0.178, 0.165 * ts)
  rig.chest.add(coreHousing)

  const coreHalo = new THREE.Mesh(
    new THREE.CylinderGeometry(0.02 * ts, 0.02 * ts, 0.024, 6),
    glowOuterMat
  )
  coreHalo.rotation.x = Math.PI / 2 + 0.1
  coreHalo.position.set(0, 0.178, 0.167 * ts)
  rig.chest.add(coreHalo)

  const coreHot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.011 * ts, 0.011 * ts, 0.026, 6),
    glowCoreMat
  )
  coreHot.rotation.x = Math.PI / 2 + 0.1
  coreHot.position.set(0, 0.178, 0.168 * ts)
  rig.chest.add(coreHot)

  const chestLight = new THREE.PointLight(c.glowHex, 0.45, 0.55, 2)
  chestLight.position.set(0, 0.18, 0.23 * ts)
  rig.chest.add(chestLight)

  const collar = new THREE.Mesh(
    new THREE.TorusGeometry(0.086 * ts, 0.022 * ts, 12, 24),
    armorMat
  )
  collar.rotation.x = Math.PI / 2 + 0.14
  collar.position.set(0, 0.288, 0.004)
  rig.chest.add(collar)

  // D. HELMET & MODULAR HEAD SILHOUETTE
  const neckColumn = new THREE.Mesh(
    createLoftedArmor([
      { y: 0.0, rx: 0.058 * ts, rz: 0.056 * ts, squareness: 2.0 },
      { y: 0.055, rx: 0.046 * ts, rz: 0.045 * ts, squareness: 2.0 },
      { y: 0.118, rx: 0.052 * ts, rz: 0.05 * ts, squareness: 2.0 },
    ]),
    chassisMat
  )
  rig.neck.add(neckColumn)

  ;[-1, 1].forEach((side) => {
    rig.neck.add(
      createTelescopicPiston(
        [side * 0.054 * ts, 0.002, 0.026],
        [side * 0.038 * ts, 0.112, 0.022],
        0.011,
        chassisMat,
        trimMat
      )
    )
    rig.neck.add(
      createHydraulicHose(
        [
          [side * 0.048 * ts, 0.0, -0.028],
          [side * 0.044 * ts, 0.058, -0.038],
          [side * 0.036 * ts, 0.116, -0.022],
        ],
        0.01,
        trimMat
      )
    )
  })

  const cranium = new THREE.Mesh(
    createLoftedArmor(
      [
        { y: 0.115, rx: 0.068, rz: 0.082, zOffset: -0.012, squareness: 2.5 },
        { y: 0.155, rx: 0.084, rz: 0.102, zOffset: -0.008, squareness: 2.4 },
        { y: 0.198, rx: 0.086, rz: 0.108, zOffset: -0.005, squareness: 2.2 },
        { y: 0.242, rx: 0.072, rz: 0.092, zOffset: -0.008, squareness: 2.0 },
        { y: 0.272, rx: 0.038, rz: 0.052, zOffset: -0.012, squareness: 2.0 },
        { y: 0.282, rx: 0.004, rz: 0.006, zOffset: -0.012, squareness: 2.0 },
      ],
      32
    ),
    armorMat
  )
  cranium.castShadow = true
  rig.neck.add(cranium)

  const crownCrest = new THREE.Mesh(
    new THREE.TorusGeometry(0.091, 0.017, 10, 24, Math.PI * 0.94),
    secondaryMat
  )
  crownCrest.rotation.y = Math.PI / 2
  crownCrest.rotation.z = -0.14
  crownCrest.scale.set(1.16, 1.02, 1.35)
  crownCrest.position.set(0, 0.194, -0.006)
  rig.neck.add(crownCrest)

  if (headStyle === 'crowned') {
    const vCrest = new THREE.Mesh(
      createBeveledPlate(
        [
          [-0.075, 0.048],
          [0, 0.012],
          [0.075, 0.048],
          [0.058, 0.018],
          [0, -0.012],
          [-0.058, 0.018],
        ],
        0.014,
        0.003
      ),
      trimMat
    )
    vCrest.rotation.x = -0.18
    vCrest.position.set(0, 0.232, 0.095)
    rig.neck.add(vCrest)
  }

  const browPlate = new THREE.Mesh(
    createBeveledPlate(
      [
        [-0.072, 0.016],
        [0, 0.003],
        [0.072, 0.016],
        [0.062, -0.011],
        [0, -0.019],
        [-0.062, -0.011],
      ],
      0.042,
      0.006
    ),
    armorMat
  )
  browPlate.rotation.x = 0.24
  browPlate.position.set(0, 0.195, 0.086)
  rig.neck.add(browPlate)

  const visorSocket = new THREE.Mesh(new THREE.SphereGeometry(0.074, 18, 12), chassisMat)
  visorSocket.scale.set(0.95, 0.44, 0.92)
  visorSocket.position.set(0, 0.173, 0.042)
  rig.neck.add(visorSocket)

  if (headStyle === 'cyclops') {
    const visorBar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.082, 0.082, 0.018, 20, 1, true, -Math.PI * 0.34, Math.PI * 0.68),
      glowOuterMat
    )
    visorBar.position.set(0, 0.174, 0.025)
    rig.neck.add(visorBar)

    const visorCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0835, 0.0835, 0.008, 20, 1, true, -Math.PI * 0.26, Math.PI * 0.52),
      glowCoreMat
    )
    visorCore.position.set(0, 0.174, 0.025)
    rig.neck.add(visorCore)
  } else {
    ;[-1, 1].forEach((side) => {
      const outerEye = new THREE.Mesh(
        createBeveledPlate(
          [
            [-0.024, 0.0045],
            [0.024, 0.008],
            [0.02, -0.0055],
            [-0.022, -0.0065],
          ],
          0.008,
          0.002
        ),
        glowOuterMat
      )
      outerEye.rotation.z = side * -0.15
      outerEye.rotation.y = side * -0.26
      outerEye.position.set(side * 0.033, 0.175, 0.098)
      rig.neck.add(outerEye)

      const innerEye = new THREE.Mesh(
        createBeveledPlate(
          [
            [-0.014, 0.002],
            [0.014, 0.004],
            [0.012, -0.0025],
            [-0.013, -0.003],
          ],
          0.009,
          0.001
        ),
        glowCoreMat
      )
      innerEye.rotation.z = side * -0.15
      innerEye.rotation.y = side * -0.26
      innerEye.position.set(side * 0.033, 0.175, 0.1)
      rig.neck.add(innerEye)
    })
  }

  const visorLight = new THREE.PointLight(c.glowHex, 0.4, 0.48, 2)
  visorLight.position.set(0, 0.172, 0.15)
  rig.neck.add(visorLight)

  const faceMask = new THREE.Mesh(
    createBeveledPlate(
      [
        [-0.06, 0.034],
        [0.06, 0.034],
        [0.046, -0.022],
        [0.025, -0.044],
        [-0.025, -0.044],
        [-0.046, -0.022],
      ],
      0.058,
      0.009
    ),
    secondaryMat
  )
  faceMask.rotation.x = -0.18
  faceMask.position.set(0, 0.132, 0.07)
  faceMask.castShadow = true
  rig.neck.add(faceMask)

  const chinPlate = new THREE.Mesh(
    createBeveledPlate(
      [
        [-0.028, 0.014],
        [0.028, 0.014],
        [0.02, -0.016],
        [-0.02, -0.016],
      ],
      0.032,
      0.006
    ),
    armorMat
  )
  chinPlate.position.set(0, 0.098, 0.088)
  rig.neck.add(chinPlate)

  ;[-1, 1].forEach((side) => {
    const earDrum = createBearingDrum(0.041, 0.026, trimMat, armorMat, chassisMat)
    earDrum.position.set(side * 0.084, 0.176, -0.006)
    rig.neck.add(earDrum)
  })

  // E. ARMS & MODULAR PAULDRONS
  const pScale = pauldronStyle === 'heavy_bulk' ? 1.28 : pauldronStyle === 'sleek' ? 0.78 : 1.0

  ;([-1, 1] as const).forEach((side) => {
    const clav = side === -1 ? rig.leftClavicle : rig.rightClavicle
    const sh = side === -1 ? rig.leftShoulder : rig.rightShoulder
    const elb = side === -1 ? rig.leftElbow : rig.rightElbow
    const wri = side === -1 ? rig.leftWrist : rig.rightWrist
    const fistAnchor = side === -1 ? rig.leftFist : rig.rightFist

    const clavLen = arch.shoulderSpan - 0.062
    const clavStrut = new THREE.Mesh(
      new THREE.CylinderGeometry(0.034 * ts, 0.04 * ts, clavLen, 12),
      chassisMat
    )
    clavStrut.rotation.z = Math.PI / 2
    clavStrut.position.set(side * (clavLen * 0.45), -0.005, -0.005)
    clav.add(clavStrut)

    const shoulderDrum = createBearingDrum(0.064 * lt, 0.094 * lt, chassisMat, trimMat, armorMat)
    shoulderDrum.rotation.y = Math.PI / 2
    sh.add(shoulderDrum)

    const pauldronCap = new THREE.Mesh(
      createLoftedArmor([
        { y: -0.045 * lt * pScale, rx: 0.088 * lt * pScale, rz: 0.096 * lt * pScale, squareness: 3.2 },
        { y: 0.015 * lt * pScale, rx: 0.082 * lt * pScale, rz: 0.09 * lt * pScale, squareness: 3.0 },
        { y: 0.065 * lt * pScale, rx: 0.056 * lt * pScale, rz: 0.064 * lt * pScale, squareness: 2.6 },
        { y: 0.082 * lt * pScale, rx: 0.012 * lt * pScale, rz: 0.014 * lt * pScale, squareness: 2.2 },
      ]),
      armorMat
    )
    pauldronCap.rotation.z = side * -0.32
    pauldronCap.position.set(side * 0.028 * lt * pScale, 0.018 * lt * pScale, 0)
    pauldronCap.castShadow = true
    sh.add(pauldronCap)

    if (pauldronStyle !== 'sleek') {
      const outerBadge = new THREE.Mesh(
        createBeveledPlate(
          [
            [-0.056 * lt * pScale, 0.056 * lt * pScale],
            [0.056 * lt * pScale, 0.056 * lt * pScale],
            [0.068 * lt * pScale, -0.042 * lt * pScale],
            [0, -0.074 * lt * pScale],
            [-0.068 * lt * pScale, -0.042 * lt * pScale],
          ],
          0.026 * lt,
          0.008
        ),
        c.emblemType === 'shield' ? secondaryMat : armorMat
      )
      outerBadge.rotation.y = side * (Math.PI / 2)
      outerBadge.rotation.z = side * -0.22
      outerBadge.position.set(side * 0.092 * lt * pScale, -0.008, 0)
      outerBadge.castShadow = true
      sh.add(outerBadge)
    }

    const upperCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042 * lt, 0.038 * lt, arch.upperArmLen, 12),
      chassisMat
    )
    upperCore.position.y = -arch.upperArmLen * 0.5
    sh.add(upperCore)

    const bicepArmor = new THREE.Mesh(
      createLoftedArmor([
        { y: -arch.upperArmLen * 0.86, rx: 0.044 * lt, rz: 0.048 * lt, squareness: 2.8 },
        { y: -arch.upperArmLen * 0.62, rx: 0.06 * lt, rz: 0.066 * lt, squareness: 2.9 },
        { y: -arch.upperArmLen * 0.35, rx: 0.064 * lt, rz: 0.07 * lt, squareness: 2.8 },
        { y: -arch.upperArmLen * 0.18, rx: 0.048 * lt, rz: 0.052 * lt, squareness: 2.5 },
      ]),
      secondaryMat
    )
    bicepArmor.castShadow = true
    sh.add(bicepArmor)

    const elbowDrum = createBearingDrum(0.048 * lt, 0.096 * lt, chassisMat, trimMat, armorMat)
    elb.add(elbowDrum)

    const forearmArmor = new THREE.Mesh(
      createLoftedArmor([
        { y: -(arch.forearmLen - 0.018), rx: 0.046 * lt, rz: 0.052 * lt, squareness: 3.1 },
        { y: -(arch.forearmLen * 0.56), rx: 0.06 * lt, rz: 0.068 * lt, squareness: 3.2 },
        { y: -(arch.forearmLen * 0.22), rx: 0.065 * lt, rz: 0.072 * lt, squareness: 3.0 },
        { y: -0.034, rx: 0.048 * lt, rz: 0.054 * lt, squareness: 2.6 },
      ]),
      armorMat
    )
    forearmArmor.castShadow = true
    elb.add(forearmArmor)

    const vambrace = new THREE.Mesh(
      createBeveledPlate(
        [
          [-0.032 * lt, arch.forearmLen * 0.38],
          [0.032 * lt, arch.forearmLen * 0.38],
          [0.024 * lt, -arch.forearmLen * 0.38],
          [-0.024 * lt, -arch.forearmLen * 0.38],
        ],
        0.024 * lt,
        0.007
      ),
      secondaryMat
    )
    vambrace.rotation.y = side * (Math.PI / 2)
    vambrace.position.set(side * 0.055 * lt, -arch.forearmLen * 0.52, -0.006)
    elb.add(vambrace)

    const wristCuff = new THREE.Mesh(
      new THREE.CylinderGeometry(0.044 * lt, 0.048 * lt, 0.05, 16),
      chassisMat
    )
    wristCuff.position.y = -0.015
    wri.add(wristCuff)

    const handBack = new THREE.Mesh(
      createBeveledPlate(
        [
          [-0.048 * lt, 0.054 * lt],
          [0.048 * lt, 0.054 * lt],
          [0.054 * lt, -0.044 * lt],
          [-0.054 * lt, -0.044 * lt],
        ],
        0.072 * lt,
        0.012
      ),
      armorMat
    )
    handBack.castShadow = true
    fistAnchor.add(handBack)

    for (let f = 0; f < 4; f++) {
      const fy = (0.034 - f * 0.022) * lt
      const fingerGroup = new THREE.Group()
      fingerGroup.position.set(0, fy, 0.042 * lt)

      const knucklePin = new THREE.Mesh(
        new THREE.CylinderGeometry(0.011 * lt, 0.011 * lt, 0.088 * lt, 10),
        trimMat
      )
      knucklePin.rotation.z = Math.PI / 2
      fingerGroup.add(knucklePin)

      const proxPhalanx = new THREE.Mesh(
        createBeveledPlate(
          [
            [-0.042 * lt, 0.008 * lt],
            [0.042 * lt, 0.008 * lt],
            [0.04 * lt, -0.008 * lt],
            [-0.04 * lt, -0.008 * lt],
          ],
          0.024 * lt,
          0.003
        ),
        secondaryMat
      )
      proxPhalanx.position.set(0, 0, 0.014 * lt)
      fingerGroup.add(proxPhalanx)

      const distPhalanx = new THREE.Mesh(
        createBeveledPlate(
          [
            [-0.038 * lt, 0.007 * lt],
            [0.038 * lt, 0.007 * lt],
            [0.036 * lt, -0.007 * lt],
            [-0.036 * lt, -0.007 * lt],
          ],
          0.022 * lt,
          0.003
        ),
        trimMat
      )
      distPhalanx.rotation.y = side * 0.45
      distPhalanx.position.set(-side * 0.016 * lt, -0.002 * lt, 0.026 * lt)
      fingerGroup.add(distPhalanx)

      fistAnchor.add(fingerGroup)
    }

    const thumbBase = new THREE.Mesh(
      createBeveledPlate(
        [
          [-0.016 * lt, 0.028 * lt],
          [0.016 * lt, 0.028 * lt],
          [0.014 * lt, -0.024 * lt],
          [-0.014 * lt, -0.024 * lt],
        ],
        0.026 * lt,
        0.005
      ),
      secondaryMat
    )
    thumbBase.rotation.z = side * 0.42
    thumbBase.rotation.y = side * -0.35
    thumbBase.position.set(-side * 0.052 * lt, 0.014 * lt, 0.034 * lt)
    fistAnchor.add(thumbBase)
  })

  // F. LEGS & BOOTS
  ;([-1, 1] as const).forEach((side) => {
    const hip = side === -1 ? rig.leftHip : rig.rightHip
    const knee = side === -1 ? rig.leftKnee : rig.rightKnee
    const ankle = side === -1 ? rig.leftAnkle : rig.rightAnkle

    hip.add(new THREE.Mesh(new THREE.SphereGeometry(0.07 * ts, 16, 16), chassisMat))

    const thighCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.062 * lt, 0.052 * lt, arch.thighLen, 14),
      chassisMat
    )
    thighCore.position.y = -arch.thighLen * 0.5
    hip.add(thighCore)

    const thighShell = new THREE.Mesh(
      createLoftedArmor([
        { y: -(arch.thighLen - 0.028), rx: 0.064 * lt, rz: 0.072 * lt, squareness: 3.0 },
        { y: -(arch.thighLen * 0.58), rx: 0.084 * lt, rz: 0.094 * lt, squareness: 3.1 },
        { y: -(arch.thighLen * 0.24), rx: 0.092 * lt, rz: 0.104 * lt, squareness: 2.9 },
        { y: -0.038, rx: 0.074 * lt, rz: 0.084 * lt, squareness: 2.5 },
      ]),
      armorMat
    )
    thighShell.castShadow = true
    hip.add(thighShell)

    const quadPlate = new THREE.Mesh(
      createBeveledPlate(
        [
          [-0.05 * lt, arch.thighLen * 0.36],
          [0.05 * lt, arch.thighLen * 0.36],
          [0.038 * lt, -arch.thighLen * 0.36],
          [-0.038 * lt, -arch.thighLen * 0.36],
        ],
        0.026 * lt,
        0.008
      ),
      armorMat
    )
    quadPlate.position.set(0, -arch.thighLen * 0.48, 0.08 * lt)
    quadPlate.castShadow = true
    hip.add(quadPlate)

    if (c.hasTacticalStripes) {
      const band1 = new THREE.Mesh(
        new THREE.TorusGeometry(0.089 * lt, 0.011 * lt, 8, 24),
        secondaryMat
      )
      band1.rotation.x = Math.PI / 2 + 0.44
      band1.rotation.y = side * 0.26
      band1.scale.set(0.96, 1.12, 1)
      band1.position.set(0, -arch.thighLen * 0.5, 0.002)
      hip.add(band1)

      const band2 = new THREE.Mesh(
        new THREE.TorusGeometry(0.085 * lt, 0.006 * lt, 8, 24),
        secondaryMat
      )
      band2.rotation.x = Math.PI / 2 + 0.44
      band2.rotation.y = side * 0.26
      band2.scale.set(0.96, 1.12, 1)
      band2.position.set(0, -arch.thighLen * 0.58, 0.002)
      hip.add(band2)
    }

    knee.add(createBearingDrum(0.058 * lt, 0.132 * lt, chassisMat, trimMat, armorMat))

    const patella = new THREE.Mesh(
      createBeveledPlate(
        [
          [-0.044 * lt, 0.05],
          [0.044 * lt, 0.05],
          [0.036 * lt, -0.046],
          [0, -0.064],
          [-0.036 * lt, -0.046],
        ],
        0.03 * lt,
        0.009
      ),
      secondaryMat
    )
    patella.rotation.x = -0.14
    patella.position.set(0, 0.012, 0.082 * lt)
    patella.castShadow = true
    knee.add(patella)

    const shinShell = new THREE.Mesh(
      createLoftedArmor([
        { y: -(arch.shinLen - 0.018), rx: 0.05 * lt, rz: 0.058 * lt, squareness: 2.9 },
        { y: -(arch.shinLen * 0.58), rx: 0.068 * lt, rz: 0.082 * lt, squareness: 3.1 },
        { y: -(arch.shinLen * 0.26), rx: 0.082 * lt, rz: 0.096 * lt, squareness: 3.0 },
        { y: -0.038, rx: 0.064 * lt, rz: 0.074 * lt, squareness: 2.6 },
      ]),
      armorMat
    )
    shinShell.castShadow = true
    knee.add(shinShell)

    const shinCrest = new THREE.Mesh(
      createBeveledPlate(
        [
          [-0.036 * lt, arch.shinLen * 0.36],
          [0.036 * lt, arch.shinLen * 0.36],
          [0.025 * lt, -arch.shinLen * 0.36],
          [-0.025 * lt, -arch.shinLen * 0.36],
        ],
        0.028 * lt,
        0.008
      ),
      secondaryMat
    )
    shinCrest.position.set(0, -arch.shinLen * 0.48, 0.074 * lt)
    knee.add(shinCrest)

    knee.add(
      createTelescopicPiston(
        [0, -arch.shinLen * 0.28, -0.088 * lt],
        [0, -(arch.shinLen - 0.015), -0.062 * lt],
        0.014 * lt,
        chassisMat,
        trimMat
      )
    )

    const ankleDrum = createBearingDrum(0.046 * lt, 0.108 * lt, chassisMat, trimMat, armorMat)
    ankleDrum.position.y = 0.02
    ankle.add(ankleDrum)

    const bootMid = new THREE.Mesh(
      createBeveledPlate(
        [
          [-0.058 * lt, 0.088],
          [0.058 * lt, 0.088],
          [0.064 * lt, -0.058],
          [-0.064 * lt, -0.058],
        ],
        0.048,
        0.009
      ),
      armorMat
    )
    bootMid.rotation.x = Math.PI / 2
    bootMid.position.set(0, -0.004, 0.036)
    bootMid.castShadow = true
    ankle.add(bootMid)

    const bootToe = new THREE.Mesh(
      createBeveledPlate(
        [
          [-0.054 * lt, 0.05],
          [0.054 * lt, 0.05],
          [0.044 * lt, -0.044],
          [-0.044 * lt, -0.044],
        ],
        0.036,
        0.008
      ),
      secondaryMat
    )
    bootToe.rotation.x = Math.PI / 2 + 0.14
    bootToe.position.set(0, -0.008, 0.138)
    bootToe.castShadow = true
    ankle.add(bootToe)

    const heelClaw = new THREE.Mesh(
      createBeveledPlate(
        [
          [-0.048 * lt, 0.028],
          [0.048 * lt, 0.028],
          [0.042 * lt, -0.028],
          [-0.042 * lt, -0.028],
        ],
        0.038,
        0.007
      ),
      trimMat
    )
    heelClaw.rotation.x = Math.PI / 2
    heelClaw.position.set(0, -0.006, -0.062)
    ankle.add(heelClaw)
  })
}

// =========================================================================
// 5. BASELINE + OVERRIDE FACTORY & 100-BOT ROSTER
// =========================================================================
const BASE_PALETTE: MechPalette = {
  armorHex: 0x3b6fa6,
  secondaryHex: 0xdce4ee,
  chassisHex: 0x161b22,
  trimHex: 0x708094,
  glowHex: 0x38bdf8,
  glowCoreHex: 0xe0f2fe,
  hasTacticalStripes: false,
  emblemType: 'shield',
  headStyle: 'standard',
  pauldronStyle: 'standard',
  backStyle: 'vents',
}

const BASE_WEIGHTS: Partial<Record<AnimState, number>> = {
  power_jab: 1.5,
  jab_cross: 2.0,
  combo_123: 1.8,
  combo_body_head: 1.6,
  overhand_right: 1.8,
  uppercut: 1.8,
  body_hook: 1.8,
  slip_hook: 1.4,
  check_hook: 1.4,
  roundhouse_kick: 2.0,
  low_sweep: 1.6,
  gut_punch: 1.8,
}

const SPECIALTY_PRESETS: Record<
  Specialty,
  {
    maxHp: number
    mercy: number
    torso: number
    limbs: number
    armBonus: number
    weights: Partial<Record<AnimState, number>>
  }
> = {
  HEADHUNTER: {
    maxHp: 105,
    mercy: 0.2,
    torso: 1.0,
    limbs: 1.0,
    armBonus: 0,
    weights: { combo_123: 4.8, jab_cross: 4.2, uppercut: 4.0 },
  },
  HEAVY_BRAWLER: {
    maxHp: 128,
    mercy: 0.15,
    torso: 1.12,
    limbs: 1.14,
    armBonus: 0.01,
    weights: { overhand_right: 5.2, uppercut: 4.5, gut_punch: 4.2 },
  },
  KICKBOXER: {
    maxHp: 108,
    mercy: 0.18,
    torso: 0.98,
    limbs: 1.02,
    armBonus: 0,
    weights: { roundhouse_kick: 5.5, low_sweep: 3.2 },
  },
  LEG_REAPER: {
    maxHp: 110,
    mercy: 0.1,
    torso: 1.02,
    limbs: 1.04,
    armBonus: 0,
    weights: { low_sweep: 6.0, roundhouse_kick: 3.5 },
  },
  GROUND_EXECUTIONER: {
    maxHp: 122,
    mercy: 0.0,
    torso: 1.1,
    limbs: 1.12,
    armBonus: 0.01,
    weights: { low_sweep: 4.5, gut_punch: 4.5, overhand_right: 4.0 },
  },
  COUNTER_ASSASSIN: {
    maxHp: 102,
    mercy: 0.2,
    torso: 0.96,
    limbs: 0.98,
    armBonus: 0,
    weights: { slip_hook: 4.8, check_hook: 4.5, uppercut: 3.8 },
  },
}

/** Creates a complete Participant by merging only what differs from the baseline */
export function createParticipant(ov: ParticipantOverride): Participant {
  const preset = SPECIALTY_PRESETS[ov.specialty]
  const palette: MechPalette = { ...BASE_PALETTE, ...ov.palette }
  const torsoScale = ov.scale?.torso ?? preset.torso
  const limbThickness = ov.scale?.limbs ?? preset.limbs
  const armBonus = ov.scale?.armBonus ?? preset.armBonus

  return {
    id: ov.id,
    name: `${ov.name} [${ov.specialty.replace('_', ' ')}]`,
    specialty: ov.specialty,
    maxHp: ov.maxHp ?? preset.maxHp,
    mercy: ov.mercy ?? preset.mercy,
    moveWeights: { ...BASE_WEIGHTS, ...preset.weights, ...ov.moveWeights },
    archetype: {
      id: ov.id,
      name: ov.name,
      shoulderSpan: 0.255 * torsoScale,
      torsoScale,
      limbThickness,
      upperArmLen: 0.27 + armBonus,
      forearmLen: 0.26 + armBonus,
      thighLen: 0.41,
      shinLen: 0.42,
      buildBody(rig) {
        attachMechMeshes(rig, palette)
      },
    },
  }
}

// Hand-crafted signature fighters (add new bosses here in 5 lines!)
const NAMED_FIGHTERS: ParticipantOverride[] = [
  {
    id: 'cobalt_07',
    name: 'COBALT-07',
    specialty: 'HEADHUNTER',
    palette: {
      armorHex: 0x3b6fa6,
      secondaryHex: 0xdce4ee,
      glowHex: 0x38bdf8,
      glowCoreHex: 0xe0f2fe,
      hasTacticalStripes: true,
      headStyle: 'standard',
      pauldronStyle: 'standard',
      backStyle: 'fins',
    },
  },
  {
    id: 'crimson_09',
    name: 'CRIMSON-09',
    specialty: 'HEAVY_BRAWLER',
    palette: {
      armorHex: 0x8f2222,
      secondaryHex: 0x541616,
      glowHex: 0xf97316,
      glowCoreHex: 0xfef08a,
      emblemType: 'chevron',
      headStyle: 'cyclops',
      pauldronStyle: 'heavy_bulk',
      backStyle: 'reactor',
    },
  },
  {
    id: 'shogun_03',
    name: 'SHOGUN-03',
    specialty: 'KICKBOXER',
    palette: {
      armorHex: 0x27272a,
      secondaryHex: 0xd97706,
      glowHex: 0xfacc15,
      glowCoreHex: 0xfef9c3,
      hasTacticalStripes: true,
      headStyle: 'crowned',
      pauldronStyle: 'sleek',
      backStyle: 'fins',
    },
  },
  {
    id: 'reaper_04',
    name: 'REAPER-04',
    specialty: 'GROUND_EXECUTIONER',
    palette: {
      armorHex: 0x166534,
      secondaryHex: 0x94a3b8,
      glowHex: 0x4ade80,
      glowCoreHex: 0xdcfce7,
      headStyle: 'cyclops',
      pauldronStyle: 'heavy_bulk',
      backStyle: 'reactor',
    },
  },
]

const PROCEDURAL_PALETTES: Partial<MechPalette>[] = [
  { armorHex: 0x3b6fa6, secondaryHex: 0xdce4ee, glowHex: 0x38bdf8, glowCoreHex: 0xe0f2fe },
  { armorHex: 0x8f2222, secondaryHex: 0x541616, glowHex: 0xf97316, glowCoreHex: 0xfef08a },
  { armorHex: 0x27272a, secondaryHex: 0xd97706, glowHex: 0xfacc15, glowCoreHex: 0xfef9c3 },
  { armorHex: 0x166534, secondaryHex: 0x94a3b8, glowHex: 0x4ade80, glowCoreHex: 0xdcfce7 },
  { armorHex: 0x581c87, secondaryHex: 0xe2e8f0, glowHex: 0xe879f9, glowCoreHex: 0xfaf5ff },
  { armorHex: 0x334155, secondaryHex: 0x991b1b, glowHex: 0xef4444, glowCoreHex: 0xfee2e2 },
  { armorHex: 0x9a3412, secondaryHex: 0xfdba74, glowHex: 0x38bdf8, glowCoreHex: 0xe0f2fe },
  { armorHex: 0x0f766e, secondaryHex: 0xcbd5e1, glowHex: 0x2dd4bf, glowCoreHex: 0xccfbf1 },
]

const PREFIXES = [
  'APEX', 'VORTEX', 'TITAN', 'VIPER', 'KRAKEN', 'IRON', 'PHANTOM', 'RAZOR',
  'ONYX', 'SOLAR', 'VENOM', 'STRIKER', 'HAVOC', 'ANVIL', 'DRAKE', 'SPECTRE',
]
const SPECIALTY_LIST: Specialty[] = [
  'HEADHUNTER', 'HEAVY_BRAWLER', 'KICKBOXER', 'LEG_REAPER', 'GROUND_EXECUTIONER', 'COUNTER_ASSASSIN',
]
const HEAD_STYLES: HeadStyle[] = ['standard', 'cyclops', 'crowned']
const PAULDRON_STYLES: PauldronStyle[] = ['standard', 'heavy_bulk', 'sleek']
const BACK_STYLES: BackStyle[] = ['vents', 'fins', 'reactor']

function buildParticipantRoster(total = 100): Participant[] {
  const roster: Participant[] = NAMED_FIGHTERS.map(createParticipant)
  let seed = 1337
  const rand = () => {
    seed = (seed * 16807) % 2147483647
    return (seed - 1) / 2147483646
  }

  for (let i = roster.length; i < total; i++) {
    const spec = SPECIALTY_LIST[i % SPECIALTY_LIST.length]
    const pal = PROCEDURAL_PALETTES[i % PROCEDURAL_PALETTES.length]
    const code = `${PREFIXES[i % PREFIXES.length]}-${String(i + 1).padStart(2, '0')}`

    roster.push(
      createParticipant({
        id: `bot_${i + 1}`,
        name: code,
        specialty: spec,
        palette: {
          ...pal,
          hasTacticalStripes: rand() > 0.5,
          emblemType: rand() > 0.5 ? 'shield' : 'chevron',
          headStyle: HEAD_STYLES[Math.floor(rand() * HEAD_STYLES.length)],
          pauldronStyle: PAULDRON_STYLES[Math.floor(rand() * PAULDRON_STYLES.length)],
          backStyle: BACK_STYLES[Math.floor(rand() * BACK_STYLES.length)],
        },
      })
    )
  }
  return roster
}

export const PARTICIPANTS: Participant[] = buildParticipantRoster(100)

// Backward-compatible export for testbed/action pages
export const CHARACTERS: Record<string, BoxerArchetype> = {
  agile: PARTICIPANTS[0].archetype,
  slugger: PARTICIPANTS[1].archetype,
}