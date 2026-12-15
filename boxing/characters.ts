import * as THREE from 'three'
import rawCountries from 'flag-icons/country.json'
import { AnimState, BoxerArchetype, BoxerRig } from './types'
import { applyFlagLiveryAsync } from './flagPalette'

export type HeadStyle = 'standard' | 'cyclops' | 'crowned'
export type PauldronStyle = 'standard' | 'heavy_bulk' | 'sleek'
export type BackStyle = 'vents' | 'fins' | 'reactor'
export type LeagueTier = 'premier' | 'qualifier' | 'junior'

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
  flagIso2?: string
  invertAccent?: boolean
}

export interface Participant {
  id: string
  name: string
  countryCode: string
  countryName: string
  continent: string
  flagUrl: string
  squadNumber: number
  tier: LeagueTier
  specialty: Specialty
  maxHp: number
  mercy: number
  moveWeights: Partial<Record<AnimState, number>>
  archetype: BoxerArchetype
}

export interface ParticipantOverride {
  id: string
  name: string
  countryCode: string
  countryName: string
  continent: string
  squadNumber: number
  tier?: LeagueTier
  specialty: Specialty
  maxHp?: number
  mercy?: number
  scale?: { torso?: number; limbs?: number; armBonus?: number }
  palette?: Partial<MechPalette>
  moveWeights?: Partial<Record<AnimState, number>>
}

// =========================================================================
// 1. PROCEDURAL STUDIO ENVIRONMENT MAP & PBR TEXTURES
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
  }

  for (let i = 0; i < 280; i++) {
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
// 2. HARD-SURFACE GEOMETRY & LAYERED SUB-ASSEMBLY BUILDERS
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

  return g
}

/**
 * Adds a multi-tiered mech pauldron assembly (top dome, outer overlapping skirt,
 * front/rear armor fins, and heavy/crested silhouette accents) on a shoulder joint.
 */
function appendLayeredPauldron(
  sh: THREE.Object3D,
  side: -1 | 1,
  lt: number,
  pScale: number,
  style: PauldronStyle,
  armorMat: THREE.Material,
  secondaryMat: THREE.Material,
  trimMat: THREE.Material,
  chassisMat: THREE.Material
) {
  const s = lt * pScale

  const upperDome = new THREE.Mesh(
    createLoftedArmor([
      { y: -0.025 * s, rx: 0.098 * s, rz: 0.106 * s, squareness: 3.3 },
      { y: 0.032 * s, rx: 0.092 * s, rz: 0.102 * s, squareness: 3.1 },
      { y: 0.078 * s, rx: 0.064 * s, rz: 0.072 * s, squareness: 2.7 },
      { y: 0.098 * s, rx: 0.016 * s, rz: 0.02 * s, squareness: 2.2 },
    ]),
    armorMat
  )
  upperDome.rotation.z = side * -0.34
  upperDome.position.set(side * 0.03 * s, 0.028 * s, 0)
  upperDome.castShadow = true
  sh.add(upperDome)

  // Overlapping lower tier skirt for dense mech silhouette
  const lowerSkirt = new THREE.Mesh(
    createLoftedArmor([
      { y: -0.078 * s, rx: 0.088 * s, rz: 0.096 * s, squareness: 3.1 },
      { y: -0.036 * s, rx: 0.096 * s, rz: 0.104 * s, squareness: 3.2 },
      { y: 0.004 * s, rx: 0.082 * s, rz: 0.09 * s, squareness: 2.9 },
    ]),
    secondaryMat
  )
  lowerSkirt.rotation.z = side * -0.26
  lowerSkirt.position.set(side * 0.042 * s, -0.016 * s, 0)
  lowerSkirt.castShadow = true
  sh.add(lowerSkirt)

  // Front & rear beveled shoulder baffles
  for (const zDir of [-1, 1] as const) {
    const baffle = new THREE.Mesh(
      createBeveledPlate(
        [
          [-0.038 * s, 0.046 * s],
          [0.046 * s, 0.056 * s],
          [0.054 * s, -0.042 * s],
          [-0.028 * s, -0.034 * s],
        ],
        0.022 * lt,
        0.006
      ),
      zDir > 0 ? armorMat : chassisMat
    )
    baffle.rotation.y = side * 0.35 + (zDir > 0 ? -0.28 : 0.28)
    baffle.rotation.z = side * -0.25
    baffle.position.set(side * 0.048 * s, 0.014 * s, zDir * 0.084 * s)
    baffle.castShadow = true
    sh.add(baffle)
  }

  // Top edge trim spine
  const crownSpine = new THREE.Mesh(
    createBeveledPlate(
      [
        [-0.024 * s, 0.055 * s],
        [0.024 * s, 0.055 * s],
        [0.018 * s, -0.055 * s],
        [-0.018 * s, -0.055 * s],
      ],
      0.024 * lt,
      0.005
    ),
    trimMat
  )
  crownSpine.rotation.z = side * -0.34
  crownSpine.position.set(side * 0.036 * s, 0.044 * s, 0)
  sh.add(crownSpine)

  if (style === 'heavy_bulk') {
    // Twin angled shoulder spikes / reactor fins
    for (const zOff of [-0.045 * s, 0.045 * s]) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.022 * lt, 0.095 * lt, 6), trimMat)
      spike.position.set(side * 0.105 * s, 0.078 * s, zOff)
      spike.rotation.z = side * -0.68
      spike.rotation.x = zOff > 0 ? 0.16 : -0.16
      spike.castShadow = true
      sh.add(spike)
    }
  } else if (style === 'standard') {
    const ventBlock = new THREE.Mesh(
      new THREE.BoxGeometry(0.034 * lt, 0.046 * lt, 0.072 * lt),
      chassisMat
    )
    ventBlock.rotation.z = side * -0.3
    ventBlock.position.set(side * 0.086 * s, 0.024 * s, 0)
    sh.add(ventBlock)
  }
}

/**
 * Adds a sculpted multi-part mech hand (chassis palm, beveled backplate,
 * angled knuckle guard, 4 two-segment curled fingers, and 2-segment thumb)
 * directly to `fistAnchor`.
 */
function appendArticulatedMechHand(
  fistAnchor: THREE.Group,
  side: -1 | 1,
  lt: number,
  chassisMat: THREE.Material,
  armorMat: THREE.Material,
  secondaryMat: THREE.Material,
  trimMat: THREE.Material
) {
  const palmCore = new THREE.Mesh(
    new THREE.BoxGeometry(0.094 * lt, 0.074 * lt, 0.056 * lt),
    chassisMat
  )
  palmCore.position.set(0, 0.012 * lt, 0)
  palmCore.castShadow = true
  fistAnchor.add(palmCore)

  const handBack = new THREE.Mesh(
    createBeveledPlate(
      [
        [-0.048 * lt, 0.036 * lt],
        [0.048 * lt, 0.036 * lt],
        [0.054 * lt, -0.024 * lt],
        [-0.054 * lt, -0.024 * lt],
      ],
      0.032 * lt,
      0.007
    ),
    armorMat
  )
  handBack.position.set(0, 0.01 * lt, 0.025 * lt)
  handBack.castShadow = true
  fistAnchor.add(handBack)

  // Center dorsal accent rib
  const dorsalRib = new THREE.Mesh(
    new THREE.BoxGeometry(0.024 * lt, 0.052 * lt, 0.016 * lt),
    trimMat
  )
  dorsalRib.position.set(0, 0.012 * lt, 0.044 * lt)
  fistAnchor.add(dorsalRib)

  // Heavy knuckle guard bar
  const knuckleBar = new THREE.Mesh(
    createBeveledPlate(
      [
        [-0.052 * lt, 0.017 * lt],
        [0.052 * lt, 0.017 * lt],
        [0.048 * lt, -0.017 * lt],
        [-0.048 * lt, -0.017 * lt],
      ],
      0.026 * lt,
      0.006
    ),
    secondaryMat
  )
  knuckleBar.position.set(0, -0.018 * lt, 0.03 * lt)
  knuckleBar.castShadow = true
  fistAnchor.add(knuckleBar)

  // 4 two-segment curled fingers
  for (let f = 0; f < 4; f++) {
    const fx = (-0.034 + f * 0.0226) * lt
    const fingerDrop = (f === 1 || f === 2 ? 0.004 : -0.002) * lt

    const proximal = new THREE.Mesh(
      new THREE.BoxGeometry(0.018 * lt, 0.024 * lt, 0.034 * lt),
      armorMat
    )
    proximal.position.set(fx, -0.032 * lt + fingerDrop, 0.03 * lt)
    proximal.rotation.set(0.45, 0, 0)
    proximal.castShadow = true
    fistAnchor.add(proximal)

    const distal = new THREE.Mesh(
      new THREE.BoxGeometry(0.017 * lt, 0.028 * lt, 0.022 * lt),
      trimMat
    )
    distal.position.set(fx, -0.046 * lt + fingerDrop, 0.012 * lt)
    distal.rotation.set(1.12, 0, 0)
    distal.castShadow = true
    fistAnchor.add(distal)
  }

  // Opposed thumb (proximal + tip)
  const thumbProximal = new THREE.Mesh(
    new THREE.BoxGeometry(0.022 * lt, 0.034 * lt, 0.024 * lt),
    secondaryMat
  )
  thumbProximal.position.set(-side * 0.052 * lt, 0.002 * lt, 0.026 * lt)
  thumbProximal.rotation.set(0.25, 0, side * -0.45)
  thumbProximal.castShadow = true
  fistAnchor.add(thumbProximal)

  const thumbTip = new THREE.Mesh(
    new THREE.BoxGeometry(0.02 * lt, 0.026 * lt, 0.022 * lt),
    trimMat
  )
  thumbTip.position.set(-side * 0.038 * lt, -0.024 * lt, 0.036 * lt)
  thumbTip.rotation.set(0.75, 0, side * -0.95)
  fistAnchor.add(thumbTip)
}

// =========================================================================
// 3. MASTER EXO-COMBAT ANDROID BUILDER (AUTO-FLAG LIVERY + SHOULDER PATCH)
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

  const flagBadgeMat = new THREE.MeshStandardMaterial({
    color: c.secondaryHex,
    envMap,
    envMapIntensity: 0.85,
    roughness: 0.35,
    metalness: 0.4,
  })

  // A. PELVIS, GROIN & HIP TASSETS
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

    const sideTasset = new THREE.Mesh(
      createBeveledPlate(
        [
          [-0.048 * ts, 0.042],
          [0.048 * ts, 0.042],
          [0.038 * ts, -0.058],
          [-0.038 * ts, -0.058],
        ],
        0.024 * ts,
        0.006
      ),
      armorMat
    )
    sideTasset.rotation.y = side * (Math.PI / 2)
    sideTasset.rotation.x = side * -0.24
    sideTasset.position.set(side * 0.162 * ts, -0.038, 0)
    sideTasset.castShadow = true
    rig.hips.add(sideTasset)
  })

  // B. SEGMENTED ABDOMEN & PISTONS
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

    // Lateral rib-flank armor tabs
    for (const side of [-1, 1] as const) {
      const flankTab = new THREE.Mesh(
        createBeveledPlate(
          [
            [-0.022 * ts, 0.018],
            [0.022 * ts, 0.018],
            [0.018 * ts, -0.018],
            [-0.018 * ts, -0.018],
          ],
          0.024 * ts,
          0.005
        ),
        trimMat
      )
      flankTab.rotation.y = side * 0.88
      flankTab.position.set(side * 0.112 * ts, 0.042 + row * 0.052, 0.048 * ts)
      rig.lowerSpine.add(flankTab)
    }
  }

  // C. LAYERED CHEST, REACTOR CORE & MODULAR BACKPACK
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

    const lowerRibPlate = new THREE.Mesh(
      createBeveledPlate(
        [
          [side * 0.02 * ts, 0.024],
          [side * 0.128 * ts, 0.018],
          [side * 0.112 * ts, -0.026],
          [side * 0.018 * ts, -0.022],
        ],
        0.028 * ts,
        0.006
      ),
      trimMat
    )
    lowerRibPlate.rotation.y = side * -0.22
    lowerRibPlate.rotation.x = 0.12
    lowerRibPlate.position.set(side * 0.088 * ts, 0.088, 0.112 * ts)
    rig.chest.add(lowerRibPlate)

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

  // D. HELMET & MODULAR HEAD
  const neckColumn = new THREE.Mesh(
    createLoftedArmor([
      { y: 0.0, rx: 0.058 * ts, rz: 0.056 * ts, squareness: 2.0 },
      { y: 0.055, rx: 0.046 * ts, rz: 0.045 * ts, squareness: 2.0 },
      { y: 0.118, rx: 0.052 * ts, rz: 0.05 * ts, squareness: 2.0 },
    ]),
    chassisMat
  )
  rig.neck.add(neckColumn)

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

  // E. LAYERED PAULDRONS, ARMS, ARTICULATED HANDS & REAL SVG FLAG PATCH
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

    appendLayeredPauldron(
      sh,
      side,
      lt,
      pScale,
      pauldronStyle,
      armorMat,
      secondaryMat,
      trimMat,
      chassisMat
    )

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
      outerBadge.position.set(side * 0.098 * lt * pScale, -0.012, 0)
      outerBadge.castShadow = true
      sh.add(outerBadge)
    }

    if (c.flagIso2) {
      const patchW = 0.086 * lt * Math.max(0.88, pScale * 0.92)
      const flagPatch = new THREE.Mesh(
        new THREE.PlaneGeometry(patchW, patchW * 0.75),
        flagBadgeMat
      )
      flagPatch.rotation.y = side * (Math.PI / 2)
      flagPatch.rotation.z = side * -0.22
      const outX = pauldronStyle === 'sleek' ? 0.096 : 0.122
      flagPatch.position.set(side * outX * lt * pScale, -0.008, 0)
      sh.add(flagPatch)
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

    const bicepPlate = new THREE.Mesh(
      createBeveledPlate(
        [
          [-0.026 * lt, arch.upperArmLen * 0.22],
          [0.026 * lt, arch.upperArmLen * 0.22],
          [0.02 * lt, -arch.upperArmLen * 0.22],
          [-0.02 * lt, -arch.upperArmLen * 0.22],
        ],
        0.02 * lt,
        0.005
      ),
      armorMat
    )
    bicepPlate.rotation.y = side * (Math.PI / 2)
    bicepPlate.position.set(side * 0.058 * lt, -arch.upperArmLen * 0.48, 0)
    sh.add(bicepPlate)

    elb.add(createBearingDrum(0.048 * lt, 0.096 * lt, chassisMat, trimMat, armorMat))

    const elbowFin = new THREE.Mesh(
      createBeveledPlate(
        [
          [0, 0.032 * lt],
          [0.046 * lt, 0.014 * lt],
          [0.032 * lt, -0.024 * lt],
          [0, -0.028 * lt],
        ],
        0.018 * lt,
        0.004
      ),
      trimMat
    )
    elbowFin.rotation.y = side * (Math.PI / 2)
    elbowFin.position.set(side * 0.046 * lt, 0.006 * lt, -0.032 * lt)
    elb.add(elbowFin)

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

    const forearmSpine = new THREE.Mesh(
      new THREE.BoxGeometry(0.024 * lt, arch.forearmLen * 0.64, 0.018 * lt),
      trimMat
    )
    forearmSpine.position.set(0, -arch.forearmLen * 0.52, 0.064 * lt)
    elb.add(forearmSpine)

    const wristCuff = new THREE.Mesh(
      new THREE.CylinderGeometry(0.044 * lt, 0.048 * lt, 0.05, 16),
      chassisMat
    )
    wristCuff.position.y = -0.015
    wri.add(wristCuff)

    appendArticulatedMechHand(
      fistAnchor,
      side,
      lt,
      chassisMat,
      armorMat,
      secondaryMat,
      trimMat
    )
  })

  // F. LAYERED LEGS, KNEE GUARDS & ARMORED BOOTS
  ;([-1, 1] as const).forEach((side) => {
    const hip = side === -1 ? rig.leftHip : rig.rightHip
    const knee = side === -1 ? rig.leftKnee : rig.rightKnee
    const ankle = side === -1 ? rig.leftAnkle : rig.rightAnkle

    hip.add(new THREE.Mesh(new THREE.SphereGeometry(0.07 * ts, 16, 16), chassisMat))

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

    const thighFrontPlate = new THREE.Mesh(
      createBeveledPlate(
        [
          [-0.046 * lt, arch.thighLen * 0.34],
          [0.046 * lt, arch.thighLen * 0.34],
          [0.036 * lt, -arch.thighLen * 0.34],
          [-0.036 * lt, -arch.thighLen * 0.34],
        ],
        0.024 * lt,
        0.006
      ),
      secondaryMat
    )
    thighFrontPlate.position.set(0, -arch.thighLen * 0.52, 0.086 * lt)
    thighFrontPlate.castShadow = true
    hip.add(thighFrontPlate)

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

    const patellaLip = new THREE.Mesh(
      new THREE.BoxGeometry(0.038 * lt, 0.022 * lt, 0.024 * lt),
      trimMat
    )
    patellaLip.position.set(0, 0.032 * lt, 0.098 * lt)
    knee.add(patellaLip)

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

    const calfPlate = new THREE.Mesh(
      createBeveledPlate(
        [
          [-0.038 * lt, arch.shinLen * 0.28],
          [0.038 * lt, arch.shinLen * 0.28],
          [0.028 * lt, -arch.shinLen * 0.28],
          [-0.028 * lt, -arch.shinLen * 0.28],
        ],
        0.022 * lt,
        0.006
      ),
      chassisMat
    )
    calfPlate.position.set(0, -arch.shinLen * 0.48, -0.068 * lt)
    knee.add(calfPlate)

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

    const bootSole = new THREE.Mesh(
      new THREE.BoxGeometry(0.118 * lt, 0.014, 0.235),
      chassisMat
    )
    bootSole.position.set(0, -0.025, 0.056)
    ankle.add(bootSole)
  })

  // Auto-apply real SVG flag colors & shoulder texture
  if (c.flagIso2) {
    applyFlagLiveryAsync(
      c.flagIso2,
      {
        applyArmorColor: (hex) => {
          const set = getWeatheredArmorTextures(hex, 0xdbe4ee)
          armorMat.map = set.map
          armorMat.roughnessMap = set.roughnessMap
          armorMat.metalnessMap = set.metalnessMap
          armorMat.bumpMap = set.bumpMap
          armorMat.needsUpdate = true
        },
        applySecondaryColor: (hex) => {
          const set = getWeatheredArmorTextures(hex, 0xf1f5f9)
          secondaryMat.map = set.map
          secondaryMat.roughnessMap = set.roughnessMap
          secondaryMat.metalnessMap = set.metalnessMap
          secondaryMat.bumpMap = set.bumpMap
          secondaryMat.needsUpdate = true
        },
        trimMat,
        glowOuterMat,
        glowCoreMat,
        lights: [chestLight, visorLight],
        flagBadgeMat,
      },
      Boolean(c.invertAccent)
    )
  }
}

// =========================================================================
// 4. 193 UN MEMBER STATES + CURATED & REGIONAL NAME POOLS
// =========================================================================
const UN_193_ISO2 = new Set([
  'af','al','dz','ad','ao','ag','ar','am','au','at','az','bs','bh','bd','bb','by','be','bz','bj','bt',
  'bo','ba','bw','br','bn','bg','bf','bi','cv','kh','cm','ca','cf','td','cl','cn','co','km','cg','cd',
  'cr','ci','hr','cu','cy','cz','dk','dj','dm','do','ec','eg','sv','gq','er','ee','sz','et','fj','fi',
  'fr','ga','gm','ge','de','gh','gr','gd','gt','gn','gw','gy','ht','hn','hu','is','in','id','ir','iq',
  'ie','il','it','jm','jp','jo','kz','ke','ki','kp','kr','kw','kg','la','lv','lb','ls','lr','ly','li',
  'lt','lu','mg','mw','my','mv','ml','mt','mh','mr','mu','mx','fm','md','mc','mn','me','ma','mz','mm',
  'na','nr','np','nl','nz','ni','ne','ng','mk','no','om','pk','pw','pa','pg','py','pe','ph','pl','pt',
  'qa','ro','ru','rw','kn','lc','vc','ws','sm','st','sa','sn','rs','sc','sl','sg','sk','si','sb','so',
  'za','ss','es','lk','sd','sr','se','ch','sy','tj','tz','th','tl','tg','to','tt','tn','tr','tm','tv',
  'ug','ua','ae','gb','us','uy','uz','vu','ve','vn','ye','zm','zw',
])

const CUSTOM_SQUADS: Record<string, string[]> = {
  ke: ['Njoroge', 'Kamau', 'Ochieng', 'Wanjiku', 'Kipchoge'],
  jp: ['Kenji', 'Takeshi', 'Haruto', 'Daiki', 'Ren'],
  br: ['Silva', 'Santos', 'Oliveira', 'Costa', 'Rocha'],
  us: ['Vance', 'Brooks', 'Reyes', 'Carter', 'Cole'],
  ng: ['Chidi', 'Tunde', 'Emeka', 'Femi', 'Obi'],
  gb: ['Ashford', 'Sterling', 'Mercer', 'Shaw', 'Reid'],
  mx: ['Mateo', 'Diego', 'Cruz', 'Vargas', 'Mendoza'],
  th: ['Somchai', 'Arthit', 'Niran', 'Kiet', 'Chai'],
  za: ['Themba', 'Sipho', 'Lerato', 'Kagiso', 'Piet'],
  de: ['Richter', 'Weber', 'Bauer', 'Kruger', 'Wolf'],
  fr: ['Laurent', 'Moreau', 'Dupont', 'Girard', 'Lefevre'],
  kr: ['Minho', 'Jihoon', 'Hyun', 'Taeyang', 'Jin'],
  cn: ['Wei', 'Liang', 'Chen', 'Zhao', 'Feng'],
  in: ['Arjun', 'Vikram', 'Rohan', 'Kabir', 'Dev'],
  eg: ['Tariq', 'Omar', 'Hassan', 'Karim', 'Ziad'],
}

const CONTINENT_NAME_POOLS: Record<string, string[]> = {
  Africa: [
    'Kofi', 'Kwame', 'Juma', 'Bakari', 'Tarek', 'Moussa', 'Idris', 'Sadio', 'Amina', 'Zuri',
    'Chinedu', 'Bongani', 'Youssef', 'Hamza', 'Dawit', 'Abebe', 'Mensah', 'Diallo', 'Traore', 'Banda',
  ],
  Asia: [
    'Akira', 'Sora', 'Riku', 'Taro', 'Hadi', 'Rami', 'Nabil', 'Sami', 'Farid', 'Zayn',
    'Kiran', 'Nikhil', 'Budi', 'Putra', 'Rizal', 'Min', 'Jun', 'Bao', 'Long', 'Dara',
  ],
  Europe: [
    'Lukas', 'Matteo', 'Stefan', 'Viktor', 'Nikola', 'Tomas', 'Marek', 'Soren', 'Henrik', 'Mikkel',
    'Ivan', 'Dmitri', 'Alexei', 'Andrei', 'Hugo', 'Leo', 'Bruno', 'Tiago', 'Elias', 'Oskar',
  ],
  'North America': [
    'Marcus', 'Devon', 'Caleb', 'Jordan', 'Logan', 'Hunter', 'Gavin', 'Blake', 'Rafael', 'Hector',
    'Andre', 'Dante', 'Malik', 'Xavier', 'Nolan', 'Tyson', 'Grant', 'Miles', 'Chase', 'Bryce',
  ],
  'South America': [
    'Thiago', 'Gabriel', 'Lucas', 'Matias', 'Nicolas', 'Santiago', 'Joaquin', 'Emiliano', 'Bruno', 'Rafael',
    'Alonso', 'Esteban', 'Rodrigo', 'Felipe', 'Gustavo', 'Camilo', 'Andres', 'Tomas', 'Cristian', 'Lautaro',
  ],
  Oceania: [
    'Lachlan', 'Callum', 'Cooper', 'Riley', 'Mitchell', 'Tane', 'Koa', 'Manaia', 'Sione', 'Tevita',
    'Brodie', 'Liam', 'Hamish', 'Flynn', 'Kieran', 'Rory', 'Jaxon', 'Zane', 'Beau', 'Kai',
  ],
}

// =========================================================================
// 5. PRESETS & 965-FIGHTER GENERATOR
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

const SPECIALTY_ROTATION: Specialty[] = [
  'HEADHUNTER',
  'HEAVY_BRAWLER',
  'KICKBOXER',
  'COUNTER_ASSASSIN',
  'LEG_REAPER',
  'GROUND_EXECUTIONER',
]

const SQUAD_SILHOUETTES: {
  headStyle: HeadStyle
  pauldronStyle: PauldronStyle
  backStyle: BackStyle
  emblemType: 'shield' | 'chevron'
  hasTacticalStripes: boolean
  invertAccent: boolean
  defaultTier: LeagueTier
}[] = [
  { headStyle: 'crowned', pauldronStyle: 'standard', backStyle: 'fins', emblemType: 'shield', hasTacticalStripes: true, invertAccent: false, defaultTier: 'premier' },
  { headStyle: 'cyclops', pauldronStyle: 'heavy_bulk', backStyle: 'reactor', emblemType: 'chevron', hasTacticalStripes: false, invertAccent: true, defaultTier: 'qualifier' },
  { headStyle: 'standard', pauldronStyle: 'sleek', backStyle: 'fins', emblemType: 'shield', hasTacticalStripes: true, invertAccent: false, defaultTier: 'qualifier' },
  { headStyle: 'standard', pauldronStyle: 'standard', backStyle: 'vents', emblemType: 'chevron', hasTacticalStripes: false, invertAccent: true, defaultTier: 'junior' },
  { headStyle: 'cyclops', pauldronStyle: 'sleek', backStyle: 'reactor', emblemType: 'shield', hasTacticalStripes: true, invertAccent: false, defaultTier: 'junior' },
]

export function createParticipant(ov: ParticipantOverride): Participant {
  const preset = SPECIALTY_PRESETS[ov.specialty]
  const palette: MechPalette = { ...BASE_PALETTE, ...ov.palette }
  const torsoScale = ov.scale?.torso ?? preset.torso
  const limbThickness = ov.scale?.limbs ?? preset.limbs
  const armBonus = ov.scale?.armBonus ?? preset.armBonus
  const codeUpper = ov.countryCode.toUpperCase()
  const numTag = String(ov.squadNumber).padStart(2, '0')
  const callsign = `${codeUpper}-${numTag} ${ov.name.toUpperCase()}`

  return {
    id: ov.id,
    name: `${ov.name} • ${codeUpper}-${numTag} [${ov.specialty.replace('_', ' ')}]`,
    countryCode: codeUpper,
    countryName: ov.countryName,
    continent: ov.continent,
    flagUrl: `/flags/${ov.countryCode.toLowerCase()}.svg`,
    squadNumber: ov.squadNumber,
    tier: ov.tier ?? 'premier',
    specialty: ov.specialty,
    maxHp: ov.maxHp ?? preset.maxHp,
    mercy: ov.mercy ?? preset.mercy,
    moveWeights: { ...BASE_WEIGHTS, ...preset.weights, ...ov.moveWeights },
    archetype: {
      id: ov.id,
      name: callsign,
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

interface RawFlagCountry {
  code: string
  name: string
  continent?: string
  iso: boolean
}

function hashCode(str: string): number {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h)
}

function buildWorldRoster(fightersPerCountry = 5): Participant[] {
  const countries = (rawCountries as RawFlagCountry[])
    .filter((c) => c.iso && UN_193_ISO2.has(c.code.toLowerCase()))
    .sort((a, b) => (a.code === 'ke' ? -1 : b.code === 'ke' ? 1 : a.name.localeCompare(b.name)))

  const roster: Participant[] = []

  for (const country of countries) {
    const code = country.code.toLowerCase()
    const continent = country.continent || 'Europe'
    const custom = CUSTOM_SQUADS[code]
    const pool = CONTINENT_NAME_POOLS[continent] ?? CONTINENT_NAME_POOLS.Europe
    const seed = hashCode(code)

    for (let idx = 0; idx < fightersPerCountry; idx++) {
      const squadNumber = idx + 1
      const sil = SQUAD_SILHOUETTES[idx % SQUAD_SILHOUETTES.length]
      const fighterName = custom?.[idx] ?? pool[(seed + idx * 3) % pool.length]
      const specialty = SPECIALTY_ROTATION[(seed + idx) % SPECIALTY_ROTATION.length]

      roster.push(
        createParticipant({
          id: `${code}_${String(squadNumber).padStart(2, '0')}`,
          name: fighterName,
          countryCode: code,
          countryName: country.name,
          continent,
          squadNumber,
          tier: sil.defaultTier,
          specialty,
          palette: {
            headStyle: sil.headStyle,
            pauldronStyle: sil.pauldronStyle,
            backStyle: sil.backStyle,
            emblemType: sil.emblemType,
            hasTacticalStripes: sil.hasTacticalStripes,
            flagIso2: code,
            invertAccent: sil.invertAccent,
          },
        })
      )
    }
  }

  return roster
}

export const PARTICIPANTS: Participant[] = buildWorldRoster(5)

export const CHARACTERS: Record<string, BoxerArchetype> = {
  agile: PARTICIPANTS[0].archetype,
  slugger: PARTICIPANTS[5].archetype,
}