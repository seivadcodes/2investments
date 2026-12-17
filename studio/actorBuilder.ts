import * as THREE from 'three'
import { ActorBlueprint, ActorRig, ActingFrameInput } from './types'

function createSkinTexture(baseHex: string, blushHex: string, seedInit: number): THREE.CanvasTexture {
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = baseHex
  ctx.fillRect(0, 0, size, size)

  const addBlush = (u: number, v: number, rx: number, ry: number, color: string) => {
    const x = u * size
    const y = (1 - v) * size
    const r = Math.max(rx, ry) * size
    const grad = ctx.createRadialGradient(x, y, 2, x, y, r)
    grad.addColorStop(0, color)
    grad.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(rx / Math.max(rx, ry), ry / Math.max(rx, ry))
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.arc(0, 0, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  addBlush(0.36, 0.48, 0.11, 0.08, blushHex)
  addBlush(0.64, 0.48, 0.11, 0.08, blushHex)
  addBlush(0.5, 0.5, 0.06, 0.08, blushHex)
  addBlush(0.39, 0.58, 0.065, 0.035, 'rgba(110, 74, 66, 0.24)')
  addBlush(0.61, 0.58, 0.065, 0.035, 'rgba(110, 74, 66, 0.24)')

  let seed = seedInit
  const rand = () => {
    seed = (seed * 16807) % 2147483647
    return (seed - 1) / 2147483646
  }

  for (let i = 0; i < 5500; i++) {
    const x = rand() * size
    const y = rand() * size
    ctx.fillStyle = rand() > 0.45 ? 'rgba(95, 55, 42, 0.05)' : 'rgba(255, 235, 222, 0.05)'
    ctx.fillRect(x, y, 1.5, 1.5)
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function createIrisTexture(irisInner: string, irisOuter: string): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  const cx = size / 2
  const cy = size / 2
  ctx.fillStyle = '#f5f5f4'
  ctx.fillRect(0, 0, size, size)

  const irisR = size * 0.25
  const grad = ctx.createRadialGradient(cx, cy, irisR * 0.2, cx, cy, irisR)
  grad.addColorStop(0, irisInner)
  grad.addColorStop(0.7, irisOuter)
  grad.addColorStop(1, '#111827')
  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.arc(cx, cy, irisR, 0, Math.PI * 2)
  ctx.fill()

  ctx.strokeStyle = 'rgba(225, 238, 245, 0.28)'
  ctx.lineWidth = 1
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2
    ctx.beginPath()
    ctx.moveTo(cx + Math.cos(a) * irisR * 0.35, cy + Math.sin(a) * irisR * 0.35)
    ctx.lineTo(cx + Math.cos(a) * irisR * 0.95, cy + Math.sin(a) * irisR * 0.95)
    ctx.stroke()
  }

  ctx.fillStyle = '#09090b'
  ctx.beginPath()
  ctx.arc(cx, cy, irisR * 0.44, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.arc(cx - irisR * 0.24, cy - irisR * 0.24, irisR * 0.15, 0, Math.PI * 2)
  ctx.fill()

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

let sharedFabricBump: THREE.CanvasTexture | null = null

function getSharedFabricBump(): THREE.CanvasTexture {
  if (sharedFabricBump) return sharedFabricBump
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#808080'
  ctx.fillRect(0, 0, size, size)
  for (let y = 0; y < size; y += 4) {
    for (let x = 0; x < size; x += 4) {
      const diag = ((x + y) / 4) % 2 === 0
      ctx.fillStyle = diag ? '#989898' : '#686868'
      ctx.fillRect(x, y, 2, 2)
    }
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(16, 16)
  sharedFabricBump = tex
  return tex
}

function createCurvedLipGeometry(isUpper: boolean, fullness = 1.0): THREE.BufferGeometry {
  const segsU = 36
  const segsV = 12
  const halfW = 0.172
  const halfH = (isUpper ? 0.023 : 0.026) * fullness
  const depthZ = 0.046 * fullness

  const positions: number[] = []
  const indices: number[] = []

  for (let iv = 0; iv <= segsV; iv++) {
    const vNorm = (iv / segsV) * 2 - 1
    for (let iu = 0; iu <= segsU; iu++) {
      const uNorm = (iu / segsU) * 2 - 1
      const x = uNorm * halfW

      const archCurve = (1 - uNorm * uNorm) * (isUpper ? 0.012 : -0.01)
      const bowDip = isUpper ? Math.exp(-Math.pow(uNorm / 0.14, 2)) * 0.0075 : 0
      const cornerTaper = Math.sqrt(Math.max(0.04, 1 - Math.pow(Math.abs(uNorm), 2.1)))

      const y = vNorm * halfH * cornerTaper + archCurve - bowDip
      const archWrapZ = (1 - uNorm * uNorm) * 0.042
      const plumpZ = Math.cos(vNorm * Math.PI * 0.5) * depthZ * cornerTaper
      const z = archWrapZ + plumpZ

      positions.push(x, y, z)
    }
  }

  const rowStride = segsU + 1
  for (let iv = 0; iv < segsV; iv++) {
    for (let iu = 0; iu < segsU; iu++) {
      const a = iv * rowStride + iu
      const b = (iv + 1) * rowStride + iu
      const c = (iv + 1) * rowStride + (iu + 1)
      const d = iv * rowStride + (iu + 1)
      indices.push(a, d, b)
      indices.push(b, d, c)
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

function createCurvedTeethArch(isUpper: boolean, mat: THREE.Material): THREE.Group {
  const archGroup = new THREE.Group()
  const toothCount = 10
  const rx = 0.124
  const rz = 0.064

  for (let i = 0; i < toothCount; i++) {
    const t = (i / (toothCount - 1)) * 2 - 1
    const angle = t * 1.15
    const x = Math.sin(angle) * rx
    const z = Math.cos(angle) * rz

    const wScale = 1 - Math.abs(t) * 0.25
    const hScale = isUpper ? 1 - Math.abs(t) * 0.15 : 0.85 * (1 - Math.abs(t) * 0.15)

    const toothGeo = new THREE.SphereGeometry(0.018, 12, 10)
    toothGeo.scale(wScale, hScale * 1.25, 0.72)
    const tooth = new THREE.Mesh(toothGeo, mat)
    tooth.position.set(x, isUpper ? 0.016 : -0.014, z)
    tooth.rotation.y = angle
    archGroup.add(tooth)
  }

  return archGroup
}

function createCurvedEyebrow(side: -1 | 1, radius: number, mat: THREE.Material): THREE.Mesh {
  const pts = [
    new THREE.Vector3(side * -0.085, -0.011, -0.02),
    new THREE.Vector3(side * -0.03, 0.014, 0.025),
    new THREE.Vector3(side * 0.035, 0.017, 0.035),
    new THREE.Vector3(side * 0.09, -0.008, 0.005),
  ]
  const curve = new THREE.CatmullRomCurve3(pts)
  const geo = new THREE.TubeGeometry(curve, 18, radius, 10, false)

  const pos = geo.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const normX = Math.min(1, Math.abs(x) / 0.095)
    const taper = 1 - Math.pow(normX, 2.2) * 0.65
    const centerY = curve.getPoint(Math.min(1, Math.max(0, (x * side + 0.085) / 0.175))).y
    pos.setY(i, centerY + (pos.getY(i) - centerY) * taper)
  }
  geo.computeVertexNormals()

  const mesh = new THREE.Mesh(geo, mat)
  mesh.position.set(side * 0.225, 0.295, 0.74)
  mesh.rotation.y = side * -0.18
  return mesh
}

export function buildActor(scene: THREE.Scene, bp: ActorBlueprint): ActorRig {
  const isFemale = bp.gender === 'female'
  const isChild = bp.ageGroup === 'child'
  const shoulderMult = bp.buildScale?.shoulders ?? (isChild ? 0.92 : 1.0)
  const torsoMult = bp.buildScale?.torso ?? (isChild ? 0.96 : 1.0)
  const hipMult = bp.buildScale?.hips ?? (isChild ? 0.94 : 1.0)

  const disposables: Array<{ dispose: () => void }> = []
  const fabricBump = getSharedFabricBump()

  const root = new THREE.Group()
  root.scale.setScalar(bp.heightScale)
  scene.add(root)

  const skinTex = createSkinTexture(bp.skin.baseHex, bp.skin.blushHex, bp.skin.seed)
  disposables.push(skinTex)

  const skinMat = new THREE.MeshPhysicalMaterial({
    map: skinTex,
    roughness: isFemale || isChild ? 0.41 : 0.46,
    metalness: 0.02,
    sheen: 0.35,
    sheenRoughness: 0.65,
    sheenColor: new THREE.Color(0xffd8c4),
    clearcoat: 0.05,
    clearcoatRoughness: 0.65,
  })
  const lipMat = new THREE.MeshPhysicalMaterial({
    color: bp.skin.lipHex,
    roughness: isFemale ? 0.25 : 0.32,
    metalness: 0.02,
    clearcoat: isFemale ? 0.28 : 0.12,
    clearcoatRoughness: 0.35,
  })
  const cavityMat = new THREE.MeshStandardMaterial({ color: 0x26070b, roughness: 0.9 })
  const toothMat = new THREE.MeshPhysicalMaterial({
    color: 0xf7f5f0,
    roughness: 0.18,
    clearcoat: 0.4,
  })
  const tongueMat = new THREE.MeshStandardMaterial({ color: 0xc8525b, roughness: 0.38 })
  const hairMat = new THREE.MeshStandardMaterial({
    color: bp.hair.colorHex,
    roughness: isFemale ? 0.56 : 0.76,
  })
  const frostingMat = new THREE.MeshStandardMaterial({
    color: 0x3b1b11,
    roughness: 0.35,
  })

  const topMat = new THREE.MeshStandardMaterial({
    color: bp.outfit.topHex,
    bumpMap: fabricBump,
    bumpScale: 0.0035,
    roughness: 0.76,
    metalness: 0.04,
  })
  const innerMat = new THREE.MeshStandardMaterial({
    color: bp.outfit.innerHex,
    bumpMap: fabricBump,
    bumpScale: 0.0025,
    roughness: 0.82,
  })
  const bottomMat = new THREE.MeshStandardMaterial({
    color: bp.outfit.bottomHex,
    bumpMap: fabricBump,
    bumpScale: 0.0035,
    roughness: 0.74,
    metalness: 0.05,
  })
  const shoeMat = new THREE.MeshStandardMaterial({
    color: bp.outfit.shoeHex,
    roughness: 0.34,
    metalness: 0.14,
  })
  const metalMat = new THREE.MeshStandardMaterial({
    color: bp.outfit.metalHex,
    roughness: 0.24,
    metalness: 0.88,
  })

  // ==========================================================================
  // 1. ARTICULATED SKELETON & WARDROBE
  // ==========================================================================
  const baseHipY = 0.97
  const hips = new THREE.Group()
  hips.position.set(0, baseHipY, 0)
  root.add(hips)

  const pelvisTopR = (isFemale ? 0.132 : 0.148) * hipMult
  const pelvisBotR = (isFemale ? 0.155 : 0.152) * hipMult
  const pelvisGeo = new THREE.CylinderGeometry(pelvisTopR, pelvisBotR, 0.2, 32)
  pelvisGeo.scale(isFemale ? 1.2 : 1.12, 1, 0.78)
  const pelvis = new THREE.Mesh(pelvisGeo, bottomMat)
  pelvis.castShadow = true
  pelvis.receiveShadow = true
  hips.add(pelvis)

  const belt = new THREE.Mesh(
    new THREE.CylinderGeometry(pelvisTopR * 0.99, pelvisTopR, 0.032, 32),
    bp.outfit.style === 'wrapBlouse' ||
      bp.outfit.style === 'hoodie' ||
      bp.outfit.style === 'auntieDress'
      ? innerMat
      : shoeMat
  )
  belt.scale.set(isFemale ? 1.18 : 1.12, 1, 0.79)
  belt.position.y = 0.092
  hips.add(belt)

  if (bp.outfit.style !== 'hoodie') {
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.034, 0.012), metalMat)
    buckle.position.set(0, 0.092, pelvisTopR * 0.8)
    hips.add(buckle)
  }

  // Flowing midi-skirt drape for Auntie's formal dress
  if (bp.outfit.style === 'auntieDress') {
    const skirtGeo = new THREE.CylinderGeometry(pelvisTopR * 1.02, pelvisBotR * 1.26, 0.56, 32)
    skirtGeo.scale(1.22, 1, 0.84)
    const skirt = new THREE.Mesh(skirtGeo, bottomMat)
    skirt.position.set(0, -0.22, 0)
    skirt.castShadow = true
    hips.add(skirt)

    const hemTrim = new THREE.Mesh(
      new THREE.CylinderGeometry(pelvisBotR * 1.26, pelvisBotR * 1.28, 0.04, 32),
      innerMat
    )
    hemTrim.scale.set(1.22, 1, 0.84)
    hemTrim.position.set(0, -0.5, 0)
    hips.add(hemTrim)
  }

  const buildLeg = (side: -1 | 1) => {
    const hipJoint = new THREE.Group()
    hipJoint.position.set(side * (isFemale ? 0.088 : 0.095) * hipMult, -0.06, 0)
    hips.add(hipJoint)

    const thigh = new THREE.Mesh(
      new THREE.CapsuleGeometry(isFemale ? 0.064 : 0.072, 0.34, 14, 24),
      bottomMat
    )
    thigh.scale.set(1.0, 1.0, 0.94)
    thigh.position.set(0, -0.18, 0)
    thigh.castShadow = true
    hipJoint.add(thigh)

    const knee = new THREE.Mesh(
      new THREE.SphereGeometry(isFemale ? 0.056 : 0.064, 18, 16),
      bottomMat
    )
    knee.position.set(0, -0.38, 0.005)
    hipJoint.add(knee)

    const shin = new THREE.Mesh(
      new THREE.CapsuleGeometry(isFemale ? 0.052 : 0.06, 0.35, 14, 24),
      bp.outfit.style === 'auntieDress' ? skinMat : bottomMat
    )
    shin.position.set(0, -0.59, -0.005)
    shin.castShadow = true
    hipJoint.add(shin)

    if (bp.outfit.style !== 'auntieDress') {
      const cuff = new THREE.Mesh(
        new THREE.CylinderGeometry(
          isFemale ? 0.054 : 0.062,
          isFemale ? 0.056 : 0.064,
          0.04,
          24
        ),
        bottomMat
      )
      cuff.position.set(0, -0.78, -0.004)
      hipJoint.add(cuff)
    }

    const shoe = new THREE.Mesh(
      new THREE.CapsuleGeometry(isFemale ? 0.042 : 0.049, 0.115, 12, 18),
      shoeMat
    )
    shoe.rotation.x = Math.PI / 2
    shoe.scale.set(1.04, 1.0, 0.74)
    shoe.position.set(0, -0.875, 0.046)
    shoe.castShadow = true
    hipJoint.add(shoe)

    if (bp.outfit.style === 'hoodie') {
      const sole = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.118, 8, 14), innerMat)
      sole.rotation.x = Math.PI / 2
      sole.scale.set(1.06, 1.02, 0.32)
      sole.position.set(0, -0.9, 0.046)
      hipJoint.add(sole)
    } else if (isFemale) {
      const heel = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.055, 0.032), shoeMat)
      heel.position.set(0, -0.882, -0.036)
      hipJoint.add(heel)
    }

    return hipJoint
  }

  const leftHip = buildLeg(-1)
  const rightHip = buildLeg(1)

  const spine = new THREE.Group()
  spine.position.set(0, 0.09, 0)
  hips.add(spine)

  const waistMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(
      (isFemale ? 0.132 : 0.162) * torsoMult,
      (isFemale ? 0.122 : 0.148) * torsoMult,
      0.22,
      32
    ),
    bp.outfit.style === 'turtleneck' ||
      bp.outfit.style === 'hoodie' ||
      bp.outfit.style === 'auntieDress'
      ? topMat
      : innerMat
  )
  waistMesh.scale.set(1.16, 1, 0.74)
  waistMesh.position.y = 0.11
  waistMesh.castShadow = true
  spine.add(waistMesh)

  const chest = new THREE.Group()
  chest.position.set(0, 0.22, 0)
  spine.add(chest)

  const chestTopR = (isFemale ? 0.156 : 0.198) * shoulderMult
  const chestBotR = (isFemale ? 0.13 : 0.164) * torsoMult
  const chestGeo = new THREE.CylinderGeometry(chestTopR, chestBotR, 0.27, 36)
  chestGeo.scale(1.18, 1, 0.74)
  const chestMesh = new THREE.Mesh(chestGeo, topMat)
  chestMesh.position.y = 0.12
  chestMesh.castShadow = true
  chestMesh.receiveShadow = true
  chest.add(chestMesh)

  const collarRing = new THREE.Mesh(
    new THREE.TorusGeometry(isFemale ? 0.068 : 0.078, 0.012, 12, 32),
    bp.outfit.style === 'auntieDress' ? innerMat : topMat
  )
  collarRing.rotation.x = Math.PI * 0.44
  collarRing.position.set(0, 0.252, 0.008)
  chest.add(collarRing)

  if (bp.outfit.style === 'blazer') {
    const teeInsert = new THREE.Mesh(
      new THREE.CylinderGeometry(0.082, 0.056, 0.24, 24),
      innerMat
    )
    teeInsert.scale.set(1.1, 1, 0.5)
    teeInsert.position.set(0, 0.135, 0.088 * torsoMult)
    chest.add(teeInsert)

    for (const side of [-1, 1] as const) {
      const lapel = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.22, 0.022), topMat)
      lapel.position.set(side * 0.066, 0.142, 0.114 * torsoMult)
      lapel.rotation.z = side * -0.18
      lapel.rotation.y = side * 0.24
      lapel.castShadow = true
      chest.add(lapel)
    }

    const pocketSquare = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.018, 0.014), innerMat)
    pocketSquare.position.set(0.11 * shoulderMult, 0.175, 0.118 * torsoMult)
    pocketSquare.rotation.z = 0.12
    chest.add(pocketSquare)
  } else if (bp.outfit.style === 'wrapBlouse') {
    const wrapDrape = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, 0.025), topMat)
    wrapDrape.position.set(0, 0.125, 0.096 * torsoMult)
    wrapDrape.rotation.z = 0.22
    chest.add(wrapDrape)
  } else if (bp.outfit.style === 'auntieDress') {
    // Embroidered shoulder shawl & gold brooch
    const shawl = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.28, 0.028), innerMat)
    shawl.position.set(-0.12 * shoulderMult, 0.13, 0.098 * torsoMult)
    shawl.rotation.z = -0.12
    chest.add(shawl)

    const brooch = new THREE.Mesh(new THREE.SphereGeometry(0.016, 14, 14), metalMat)
    brooch.scale.set(1.2, 1.2, 0.45)
    brooch.position.set(-0.11 * shoulderMult, 0.19, 0.115 * torsoMult)
    chest.add(brooch)
  } else if (bp.outfit.style === 'studioJacket') {
    const zipper = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.25, 0.014), metalMat)
    zipper.position.set(0, 0.125, 0.118 * torsoMult)
    chest.add(zipper)
  } else if (bp.outfit.style === 'turtleneck') {
    const turtleCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.056, 0.064, 0.065, 24),
      topMat
    )
    turtleCollar.position.set(0, 0.275, 0.008)
    chest.add(turtleCollar)
  } else if (bp.outfit.style === 'hoodie') {
    const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.03), innerMat)
    pouch.position.set(0, 0.02, 0.118 * torsoMult)
    chest.add(pouch)

    for (const side of [-1, 1] as const) {
      const string = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.09, 8), innerMat)
      string.position.set(side * 0.028, 0.18, 0.116 * torsoMult)
      chest.add(string)
    }

    if (bp.accessories?.frostingSmudge) {
      const hoodieSmudge = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 12), frostingMat)
      hoodieSmudge.scale.set(1.4, 0.8, 0.25)
      hoodieSmudge.position.set(0.065, 0.11, 0.125 * torsoMult)
      chest.add(hoodieSmudge)
    }
  }

  if (bp.accessories?.necklace) {
    const necklace = new THREE.Mesh(
      new THREE.TorusGeometry(0.068, 0.0038, 10, 32, Math.PI * 1.15),
      metalMat
    )
    necklace.rotation.x = Math.PI * 0.42
    necklace.rotation.z = Math.PI * 0.92
    necklace.position.set(0, 0.232, 0.068 * torsoMult)
    chest.add(necklace)

    const pendant = new THREE.Mesh(new THREE.SphereGeometry(0.0075, 12, 12), metalMat)
    pendant.position.set(0, 0.168, 0.106 * torsoMult)
    chest.add(pendant)
  }

  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group()
    shoulder.position.set(side * (isFemale ? 0.188 : 0.228) * shoulderMult, 0.222, 0)
    chest.add(shoulder)

    const deltoid = new THREE.Mesh(
      new THREE.SphereGeometry(isFemale ? 0.052 : 0.064, 20, 20),
      topMat
    )
    deltoid.castShadow = true
    shoulder.add(deltoid)

    const upperArm = new THREE.Mesh(
      new THREE.CapsuleGeometry(isFemale ? 0.041 : 0.052, 0.21, 12, 20),
      topMat
    )
    upperArm.position.set(0, -0.13, 0)
    upperArm.castShadow = true
    shoulder.add(upperArm)

    const elbow = new THREE.Group()
    elbow.position.set(0, -0.26, 0)
    shoulder.add(elbow)

    const longSleeves = bp.outfit.style !== 'wrapBlouse' && bp.outfit.style !== 'auntieDress'
    const forearm = new THREE.Mesh(
      new THREE.CapsuleGeometry(isFemale ? 0.034 : 0.042, 0.19, 12, 20),
      longSleeves ? topMat : skinMat
    )
    forearm.position.set(0, -0.11, 0)
    forearm.castShadow = true
    elbow.add(forearm)

    if (longSleeves) {
      const shirtCuff = new THREE.Mesh(
        new THREE.CylinderGeometry(0.036, 0.038, 0.026, 20),
        innerMat
      )
      shirtCuff.position.set(0, -0.215, 0)
      elbow.add(shirtCuff)
    }

    if (bp.accessories?.watch && side === -1) {
      const watchStrap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.038, 0.038, 0.016, 20),
        shoeMat
      )
      watchStrap.position.set(0, -0.226, 0)
      elbow.add(watchStrap)

      const watchDial = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.008, 18), metalMat)
      watchDial.rotation.z = Math.PI / 2
      watchDial.position.set(-0.036, -0.226, 0)
      elbow.add(watchDial)
    }

    const handGroup = new THREE.Group()
    handGroup.position.set(0, -0.232, 0)
    elbow.add(handGroup)

    const palm = new THREE.Mesh(
      new THREE.BoxGeometry(isFemale ? 0.023 : 0.029, 0.072, isFemale ? 0.056 : 0.066),
      skinMat
    )
    palm.position.y = -0.032
    palm.castShadow = true
    handGroup.add(palm)

    for (let f = -1.5; f <= 1.5; f += 1) {
      const finger = new THREE.Mesh(
        new THREE.CapsuleGeometry(isFemale ? 0.0054 : 0.0066, 0.044, 8, 12),
        skinMat
      )
      finger.position.set(0, -0.088, f * 0.014)
      finger.rotation.z = side * 0.14
      handGroup.add(finger)
    }

    const thumb = new THREE.Mesh(
      new THREE.CapsuleGeometry(isFemale ? 0.0064 : 0.0076, 0.032, 8, 12),
      skinMat
    )
    thumb.position.set(-side * 0.012, -0.042, 0.035)
    thumb.rotation.x = 0.55
    handGroup.add(thumb)

    // Iconic Auntie Handbag carried in left hand
    if (bp.accessories?.handbag && side === -1) {
      const bagHandle = new THREE.Mesh(
        new THREE.TorusGeometry(0.055, 0.006, 8, 20, Math.PI),
        shoeMat
      )
      bagHandle.position.set(0, -0.095, 0)
      handGroup.add(bagHandle)

      const bagBody = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.14, 0.19), shoeMat)
      bagBody.position.set(0, -0.165, 0)
      bagBody.castShadow = true
      handGroup.add(bagBody)

      const bagClasp = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.022, 0.04), metalMat)
      bagClasp.position.set(0, -0.135, 0)
      handGroup.add(bagClasp)
    }

    return { shoulder, elbow }
  }

  const leftArm = buildArm(-1)
  const rightArm = buildArm(1)

  // ==========================================================================
  // 2. SCULPTED HEAD ASSEMBLY
  // ==========================================================================
  const neck = new THREE.Group()
  neck.position.set(0, 0.255, 0.006)
  chest.add(neck)

  const neckMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(isFemale ? 0.045 : 0.055, isFemale ? 0.054 : 0.066, 0.125, 28),
    skinMat
  )
  neckMesh.position.y = 0.048
  neckMesh.castShadow = true
  neck.add(neckMesh)

  const headPivot = new THREE.Group()
  headPivot.position.set(0, 0.1, 0.008)
  neck.add(headPivot)

  const headUnitScale = 0.162 * (isChild ? 1.18 : 1.0)
  const headUnit = new THREE.Group()
  headUnit.scale.setScalar(headUnitScale)
  headUnit.position.set(0, isChild ? 0.155 : 0.135, 0.006)
  headPivot.add(headUnit)

  const headGeo = new THREE.SphereGeometry(0.82, 64, 64)
  const hPos = headGeo.attributes.position as THREE.BufferAttribute
  const baseHeadPos = new Float32Array(hPos.array.length)
  const jawWeights = new Float32Array(hPos.count)
  const cornerWeights = new Float32Array(hPos.count)
  const cheekWeights = new Float32Array(hPos.count)

  for (let i = 0; i < hPos.count; i++) {
    const x0 = hPos.getX(i)
    const y0 = hPos.getY(i)
    const z0 = hPos.getZ(i)
    const len = Math.hypot(x0, y0, z0) || 1
    const nx = x0 / len
    const ny = y0 / len
    const nz = z0 / len

    let x = nx * (isFemale || isChild ? 0.69 : 0.71)
    let y = ny * (isChild ? 0.89 : isFemale ? 0.92 : 0.94)
    let z = nz * 0.78

    if (ny < 0.0) {
      const t = Math.min(1, -ny / 0.92)
      x *= 1 - t * (isChild ? 0.34 : isFemale ? 0.37 : 0.32)
      if (nz > 0) z += t * 0.042
    }

    let cheekVal = 0
    if (nz > 0.2 && ny > -0.25 && ny < 0.15) {
      cheekVal = Math.exp(-Math.pow((Math.abs(nx) - 0.55) / 0.28, 2))
      x += Math.sign(nx) * cheekVal * (isChild ? 0.045 : isFemale ? 0.036 : 0.028)
      z += cheekVal * (isChild ? 0.056 : isFemale ? 0.05 : 0.042)
    }

    if (nz > 0.35 && ny > 0.04 && ny < 0.32) {
      const dx = (Math.abs(nx) - 0.32) / 0.18
      const dy = (ny - 0.18) / 0.11
      z -= Math.exp(-(dx * dx + dy * dy)) * 0.055
    }

    const finalY = y + 0.04
    hPos.setXYZ(i, x, finalY, z)
    baseHeadPos[i * 3] = x
    baseHeadPos[i * 3 + 1] = finalY
    baseHeadPos[i * 3 + 2] = z

    if (finalY < -0.23 && z > -0.15) {
      const vFac = THREE.MathUtils.clamp((-0.23 - finalY) / 0.45, 0, 1)
      const fFac = THREE.MathUtils.clamp((z + 0.15) / 0.85, 0, 1)
      jawWeights[i] = vFac * fFac
    }
    const cDist = Math.hypot(Math.abs(x) - 0.17, finalY + 0.235)
    if (z > 0.3 && cDist < 0.24) {
      cornerWeights[i] = 1 - cDist / 0.24
    }
    cheekWeights[i] = cheekVal
  }
  headGeo.computeVertexNormals()
  disposables.push(headGeo)

  const headMesh = new THREE.Mesh(headGeo, skinMat)
  headMesh.castShadow = true
  headMesh.receiveShadow = true
  headUnit.add(headMesh)

  const noseScale = isChild ? 0.84 : 1.0
  const noseBridge = new THREE.Mesh(
    new THREE.CylinderGeometry(
      (isFemale ? 0.026 : 0.032) * noseScale,
      (isFemale ? 0.044 : 0.052) * noseScale,
      0.21 * noseScale,
      16
    ),
    skinMat
  )
  noseBridge.scale.set(0.88, 1, 1.15)
  noseBridge.position.set(0, 0.05, 0.76)
  noseBridge.rotation.x = -0.28
  noseBridge.castShadow = true
  headUnit.add(noseBridge)

  const noseTip = new THREE.Mesh(
    new THREE.SphereGeometry((isFemale ? 0.055 : 0.064) * noseScale, 20, 18),
    skinMat
  )
  noseTip.scale.set(1.06, 0.86, 1.05)
  noseTip.position.set(0, -0.042, 0.818)
  noseTip.castShadow = true
  headUnit.add(noseTip)

  if (bp.accessories?.frostingSmudge) {
    const noseSmudge = new THREE.Mesh(new THREE.SphereGeometry(0.034, 14, 14), frostingMat)
    noseSmudge.scale.set(1.15, 0.75, 0.65)
    noseSmudge.position.set(0.012, -0.04, 0.862)
    headUnit.add(noseSmudge)

    const cheekSmudge = new THREE.Mesh(new THREE.SphereGeometry(0.052, 14, 14), frostingMat)
    cheekSmudge.scale.set(1.3, 0.65, 0.35)
    cheekSmudge.position.set(-0.26, -0.14, 0.69)
    cheekSmudge.rotation.z = 0.25
    headUnit.add(cheekSmudge)
  }

  for (const side of [-1, 1] as const) {
    const ala = new THREE.Mesh(
      new THREE.SphereGeometry((isFemale ? 0.036 : 0.042) * noseScale, 16, 14),
      skinMat
    )
    ala.scale.set(0.85, 0.72, 1.15)
    ala.position.set(side * 0.048, -0.055, 0.79)
    ala.castShadow = true
    headUnit.add(ala)
  }

  for (const side of [-1, 1] as const) {
    const earOuter = new THREE.Mesh(
      new THREE.SphereGeometry(isFemale ? 0.095 : 0.112, 20, 18),
      skinMat
    )
    earOuter.scale.set(0.35, 1.22, 0.7)
    earOuter.position.set(side * (isFemale ? 0.65 : 0.68), 0.035, -0.02)
    earOuter.castShadow = true
    headUnit.add(earOuter)

    if (bp.accessories?.earrings) {
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.013, 8, 22), metalMat)
      hoop.position.set(side * 0.66, -0.09, -0.015)
      hoop.rotation.y = Math.PI / 2
      headUnit.add(hoop)
    }
  }

  const irisTex = createIrisTexture(bp.eyes.irisInner, bp.eyes.irisOuter)
  disposables.push(irisTex)
  const eyeMat = new THREE.MeshPhysicalMaterial({
    map: irisTex,
    roughness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
  })

  const eyeRadius = isChild ? 0.095 : isFemale ? 0.09 : 0.086
  const makeEye = (side: -1 | 1) => {
    const eyeBall = new THREE.Mesh(new THREE.SphereGeometry(eyeRadius, 28, 24), eyeMat)
    eyeBall.rotation.y = -Math.PI / 2
    eyeBall.position.set(side * 0.21, 0.165, 0.672)
    headUnit.add(eyeBall)

    const eyelid = new THREE.Mesh(
      new THREE.SphereGeometry(eyeRadius + 0.006, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.48),
      skinMat
    )
    eyelid.position.copy(eyeBall.position)
    eyelid.rotation.x = -0.88
    headUnit.add(eyelid)

    const brow = createCurvedEyebrow(side, isFemale ? 0.009 : 0.0125, hairMat)
    headUnit.add(brow)

    return { eyeBall, eyelid, brow }
  }

  const lEye = makeEye(-1)
  const rEye = makeEye(1)

  if (bp.accessories?.glasses) {
    for (const side of [-1, 1] as const) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.014, 10, 28), metalMat)
      rim.position.set(side * 0.215, 0.155, 0.785)
      rim.rotation.y = side * -0.12
      headUnit.add(rim)
    }
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.016, 0.016), metalMat)
    bridge.position.set(0, 0.17, 0.8)
    headUnit.add(bridge)
  }

  const mouthY = -0.235
  const mouthZ = 0.722

  const mouthCavity = new THREE.Mesh(new THREE.SphereGeometry(0.142, 20, 16), cavityMat)
  mouthCavity.scale.set(1.04, 0.72, 0.75)
  mouthCavity.position.set(0, mouthY, mouthZ - 0.025)
  headUnit.add(mouthCavity)

  const upperTeeth = createCurvedTeethArch(true, toothMat)
  upperTeeth.position.set(0, mouthY + 0.006, mouthZ - 0.01)
  headUnit.add(upperTeeth)

  const jawPivot = new THREE.Group()
  jawPivot.position.set(0, mouthY - 0.012, mouthZ - 0.03)
  headUnit.add(jawPivot)

  const lowerTeeth = createCurvedTeethArch(false, toothMat)
  lowerTeeth.position.set(0, -0.012, 0.018)
  jawPivot.add(lowerTeeth)

  const tongueGeo = new THREE.SphereGeometry(0.074, 20, 16)
  tongueGeo.scale(1.04, 0.36, 1.32)
  const tongue = new THREE.Mesh(tongueGeo, tongueMat)
  tongue.position.set(0, -0.018, 0.028)
  jawPivot.add(tongue)

  const lipFullness = isFemale ? 1.15 : 0.96
  const upperLipGeo = createCurvedLipGeometry(true, lipFullness)
  const lowerLipGeo = createCurvedLipGeometry(false, lipFullness)
  disposables.push(upperLipGeo, lowerLipGeo)

  const upperLip = new THREE.Mesh(upperLipGeo, lipMat)
  upperLip.position.set(0, mouthY + 0.022, mouthZ + 0.018)
  upperLip.castShadow = true
  headUnit.add(upperLip)

  const lowerLip = new THREE.Mesh(lowerLipGeo, lipMat)
  lowerLip.position.set(0, -0.018, 0.048)
  lowerLip.castShadow = true
  jawPivot.add(lowerLip)

  const chinGeo = new THREE.SphereGeometry(isFemale ? 0.14 : 0.155, 24, 20)
  chinGeo.scale(0.98, 0.76, 0.86)
  const chin = new THREE.Mesh(chinGeo, skinMat)
  chin.position.set(0, -0.105, 0.03)
  chin.castShadow = true
  jawPivot.add(chin)

  // Hair & Headwrap Styles
  if (bp.hair.style === 'headwrap') {
    const wrapBase = new THREE.Mesh(new THREE.SphereGeometry(0.76, 36, 28), innerMat)
    wrapBase.scale.set(0.99, 0.84, 1.04)
    wrapBase.position.set(0, 0.45, -0.11)
    wrapBase.castShadow = true
    headUnit.add(wrapBase)

    const wrapBand = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.13, 14, 36), topMat)
    wrapBand.rotation.x = Math.PI * 0.42
    wrapBand.position.set(0, 0.46, 0.02)
    wrapBand.castShadow = true
    headUnit.add(wrapBand)

    const wrapKnot = new THREE.Mesh(new THREE.SphereGeometry(0.28, 22, 20), innerMat)
    wrapKnot.scale.set(1.25, 0.85, 0.9)
    wrapKnot.position.set(0, 0.84, 0.18)
    wrapKnot.castShadow = true
    headUnit.add(wrapKnot)
  } else if (bp.hair.style === 'longWaves') {
    const hairTop = new THREE.Mesh(new THREE.SphereGeometry(0.75, 36, 28), hairMat)
    hairTop.scale.set(0.96, 0.78, 1.02)
    hairTop.position.set(0, 0.44, -0.12)
    hairTop.castShadow = true
    headUnit.add(hairTop)

    for (const side of [-1, 1] as const) {
      const sideLock = new THREE.Mesh(new THREE.CapsuleGeometry(0.115, 0.58, 10, 16), hairMat)
      sideLock.scale.set(0.86, 1, 1.15)
      sideLock.position.set(side * 0.65, -0.18, -0.12)
      sideLock.rotation.z = side * 0.07
      sideLock.castShadow = true
      headUnit.add(sideLock)
    }

    const backHair = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 0.56, 12, 18), hairMat)
    backHair.position.set(0, -0.18, -0.52)
    backHair.castShadow = true
    headUnit.add(backHair)
  } else if (bp.hair.style === 'highBun') {
    const hairTop = new THREE.Mesh(new THREE.SphereGeometry(0.74, 36, 28), hairMat)
    hairTop.scale.set(0.95, 0.76, 1.01)
    hairTop.position.set(0, 0.43, -0.12)
    hairTop.castShadow = true
    headUnit.add(hairTop)

    const bun = new THREE.Mesh(new THREE.SphereGeometry(0.32, 24, 24), hairMat)
    bun.position.set(0, 0.74, -0.45)
    bun.castShadow = true
    headUnit.add(bun)
  } else if (bp.hair.style === 'messyKid') {
    const hairTop = new THREE.Mesh(new THREE.SphereGeometry(0.74, 36, 28), hairMat)
    hairTop.scale.set(0.98, 0.76, 1.02)
    hairTop.position.set(0, 0.44, -0.1)
    hairTop.castShadow = true
    headUnit.add(hairTop)

    const backCrown = new THREE.Mesh(new THREE.SphereGeometry(0.71, 28, 24), hairMat)
    backCrown.scale.set(0.95, 0.88, 0.75)
    backCrown.position.set(0, 0.16, -0.34)
    headUnit.add(backCrown)

    for (let t = -2; t <= 2; t++) {
      const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.26, 10), hairMat)
      tuft.position.set(t * 0.13, 0.94 - Math.abs(t) * 0.03, 0.1 + (t % 2) * 0.08)
      tuft.rotation.z = -t * 0.22
      tuft.rotation.x = 0.25
      headUnit.add(tuft)
    }
  } else {
    const hairTop = new THREE.Mesh(new THREE.SphereGeometry(0.74, 36, 28), hairMat)
    hairTop.scale.set(0.96, 0.72, 1.0)
    hairTop.position.set(0, 0.45, -0.1)
    hairTop.castShadow = true
    headUnit.add(hairTop)

    const backCrown = new THREE.Mesh(new THREE.SphereGeometry(0.72, 28, 24), hairMat)
    backCrown.scale.set(0.95, 0.9, 0.75)
    backCrown.position.set(0, 0.16, -0.34)
    backCrown.castShadow = true
    headUnit.add(backCrown)
  }

  // ==========================================================================
  // 3. RUNTIME ACTING, EMOTIONS & PHYSICAL ACTION CHOREOGRAPHY
  // ==========================================================================
  let smoothBrow = 0
  let smoothSmile = 0.08
  let smoothHeadYaw = 0
  let smoothHeadPitch = 0
  let smoothHeadRoll = 0
  let smoothLeanX = 0
  let smoothLeanZ = 0

  const updateActing = ({
    time,
    dt,
    pose,
    isSpeaking,
    isPreparingToSpeak,
    emotion,
    action = 'idle',
    isMoving = false,
    speechEnergy,
    blink,
    lookX,
    lookY,
    partnerDirection,
    gazeBias = 0,
    pitchBias = 0,
  }: ActingFrameInput) => {
    const k = 1 - Math.exp(-13 * dt)

    let targetBrow = 0
    let targetSmile = isChild ? 0.22 : isFemale ? 0.14 : 0.08
    let extraJawDrop = 0
    let extraLipPress = 0
    let extraLookX = lookX
    let extraPitch = pitchBias

    if (emotion === 'warm') {
      targetBrow = 0.25
      targetSmile = 0.36
    } else if (emotion === 'amused') {
      targetBrow = 0.45
      targetSmile = 0.62
    } else if (emotion === 'earnest') {
      targetBrow = -0.22
      targetSmile = 0.04
    } else if (emotion === 'intrigued') {
      targetBrow = 0.55
      targetSmile = 0.2
    } else if (emotion === 'passionate') {
      targetBrow = 0.42
      targetSmile = 0.24
    } else if (emotion === 'moved') {
      targetBrow = 0.4
      targetSmile = 0.36
    } else if (emotion === 'angry') {
      targetBrow = -0.52
      targetSmile = -0.1
    } else if (emotion === 'shocked') {
      targetBrow = 0.88
      targetSmile = -0.05
      if (!isSpeaking) extraJawDrop = 0.42
    } else if (emotion === 'guilty') {
      targetBrow = 0.32
      targetSmile = 0.28
      if (!isSpeaking) extraLipPress = 0.65
      extraLookX = Math.sin(time * 7.5) * 0.14
      extraPitch += 0.18
    }

    if (!isSpeaking && emotion !== 'shocked' && emotion !== 'guilty') {
      targetSmile *= 0.72
      targetBrow *= 0.65
    }

    smoothBrow = THREE.MathUtils.lerp(smoothBrow, targetBrow + speechEnergy * 0.22, k)
    smoothSmile = THREE.MathUtils.lerp(smoothSmile, targetSmile, k)

    const effectiveJaw = Math.max(pose.jawOpen, extraJawDrop)
    const effectivePress = Math.max(pose.lipPress, extraLipPress)

    const jawDropY = effectiveJaw * 0.095
    const jawBackZ = effectiveJaw * 0.032
    const smileLift = (pose.smile + smoothSmile * 0.45) * 0.035
    const widthDelta = pose.lipWidth * 0.034

    for (let i = 0; i < hPos.count; i++) {
      const jw = jawWeights[i]
      const cw = cornerWeights[i]
      const chW = cheekWeights[i]
      if (jw === 0 && cw === 0 && chW === 0) continue

      const bx = baseHeadPos[i * 3]
      const by = baseHeadPos[i * 3 + 1]
      const bz = baseHeadPos[i * 3 + 2]

      const nx = bx + Math.sign(bx) * (cw * widthDelta + chW * smileLift * 0.45)
      const ny = by - jw * jawDropY + cw * smileLift + chW * smileLift * 0.5
      const nz = bz - jw * jawBackZ + chW * smileLift * 0.35

      hPos.setXYZ(i, nx, ny, nz)
    }
    hPos.needsUpdate = true

    const widthScale = THREE.MathUtils.clamp(
      1 + pose.lipWidth * 0.32 + smoothSmile * 0.12,
      0.58,
      1.4
    )
    const roundForward = pose.lipRound * 0.042

    upperLip.position.y =
      mouthY +
      0.022 +
      pose.upperLipLift * 0.038 +
      pose.lipOpen * 0.02 -
      effectivePress * 0.012 +
      smoothSmile * 0.01
    upperLip.position.z = mouthZ + 0.018 + roundForward
    upperLip.scale.set(widthScale, 1 + pose.lipOpen * 0.14, 1 + pose.lipRound * 0.24)

    jawPivot.rotation.x = effectiveJaw * 0.28 + pose.lipOpen * 0.12
    jawPivot.position.y = mouthY - 0.012 - pose.lipOpen * 0.032

    lowerLip.position.z = 0.048 + roundForward - pose.lowerLipTuck * 0.042
    lowerLip.position.y =
      -0.018 - pose.lowerLipDrop * 0.014 + pose.lowerLipTuck * 0.026 + effectivePress * 0.012
    lowerLip.scale.set(widthScale, 1 + pose.lipOpen * 0.14, 1 + pose.lipRound * 0.24)

    tongue.position.y = -0.018 + pose.tongueRaise * 0.052
    tongue.position.z = 0.028 + pose.tongueRaise * 0.034

    const browOffsetY = 0.295 + smoothBrow * 0.016
    lEye.brow.position.y = browOffsetY
    rEye.brow.position.y = browOffsetY
    lEye.brow.rotation.z = -0.08 + smoothBrow * 0.08
    rEye.brow.rotation.z = 0.08 - smoothBrow * 0.08

    const lidRot = THREE.MathUtils.lerp(-0.88, 0.35, emotion === 'shocked' ? 0 : blink)
    lEye.eyelid.rotation.x = lidRot
    rEye.eyelid.rotation.x = lidRot

    const effectiveDir = gazeBias !== 0 ? gazeBias : partnerDirection
    const baseEyeY = -Math.PI / 2 + effectiveDir * 0.12 + extraLookX
    lEye.eyeBall.rotation.y = THREE.MathUtils.lerp(lEye.eyeBall.rotation.y, baseEyeY, 14 * dt)
    rEye.eyeBall.rotation.y = THREE.MathUtils.lerp(rEye.eyeBall.rotation.y, baseEyeY, 14 * dt)
    lEye.eyeBall.rotation.z = THREE.MathUtils.lerp(
      lEye.eyeBall.rotation.z,
      lookY - extraPitch * 0.2,
      14 * dt
    )
    rEye.eyeBall.rotation.z = THREE.MathUtils.lerp(
      rEye.eyeBall.rotation.z,
      lookY - extraPitch * 0.2,
      14 * dt
    )

    const energyMult = isChild ? 1.35 : 1.0
    const breathPhase = time * (isChild ? 2.1 : 1.65) + bp.skin.seed * 0.01
    const inhaleBoost = isPreparingToSpeak ? 0.014 : 0
    chest.position.y = 0.22 + Math.sin(breathPhase) * 0.0045 + inhaleBoost
    chest.scale.z = 1 + Math.sin(breathPhase) * 0.015 + inhaleBoost * 1.4

    const targetYaw =
      action === 'runEscape'
        ? 0
        : effectiveDir * 0.26 + Math.sin(time * 0.8 + bp.skin.seed) * 0.035 * energyMult
    const nodWave = isSpeaking
      ? Math.sin(time * 6.0 + bp.skin.seed) * 0.032 * speechEnergy * energyMult
      : Math.sin(time * 2.1) * 0.02
    const targetPitch =
      extraPitch +
      (emotion === 'earnest' || emotion === 'passionate' || emotion === 'angry' ? 0.035 : -0.015) +
      nodWave +
      (action === 'clutchTummy' ? 0.22 : action === 'facepalm' ? 0.18 : 0)
    const targetRoll =
      (emotion === 'intrigued' || emotion === 'amused' ? -effectiveDir * 0.06 : 0) +
      (action === 'facepalm' ? Math.sin(time * 4.5) * 0.12 : 0) +
      (action === 'wagFinger' ? Math.sin(time * 5.0) * 0.07 : 0) +
      Math.sin(time * 0.95 + bp.skin.seed) * 0.022 * energyMult

    smoothHeadYaw = THREE.MathUtils.lerp(smoothHeadYaw, targetYaw, k)
    smoothHeadPitch = THREE.MathUtils.lerp(smoothHeadPitch, targetPitch, k)
    smoothHeadRoll = THREE.MathUtils.lerp(smoothHeadRoll, targetRoll, k)

    headPivot.rotation.set(smoothHeadPitch, smoothHeadYaw, smoothHeadRoll)
    neck.rotation.y = smoothHeadYaw * 0.35

    const innerSign = effectiveDir === 0 ? 1 : effectiveDir > 0 ? 1 : -1
    const innerArm = innerSign === 1 ? rightArm : leftArm
    const outerArm = innerSign === 1 ? leftArm : rightArm

    let targetHipY = baseHipY
    let targetLeftHipX = 0
    let targetRightHipX = 0
    let targetSpineX =
      isSpeaking && (emotion === 'earnest' || emotion === 'passionate' || emotion === 'angry')
        ? 0.045
        : 0.01
    let targetSpineZ = 0

    let targetInnerShX = -0.08
    let targetInnerShZ = innerSign * 0.06
    let targetInnerElX = -0.26
    let targetInnerElY = 0

    let targetOuterShX = -0.05
    let targetOuterShZ = -innerSign * (isFemale ? 0.05 : 0.07)
    let targetOuterElX = bp.accessories?.handbag ? -0.45 : isFemale ? -0.32 : -0.2

    if (isSpeaking) {
      const beat = Math.sin(time * 4.6) * (0.08 + speechEnergy * 0.15) * energyMult
      const secondaryBeat = Math.cos(time * 3.2) * 0.075 * energyMult
      targetInnerShX = -0.34 - speechEnergy * 0.22 + beat * 0.35
      targetInnerShZ = innerSign * 0.14
      targetInnerElX = -0.78 - speechEnergy * 0.25 + secondaryBeat
      targetInnerElY = -innerSign * 0.28

      if (emotion === 'passionate' || emotion === 'amused' || emotion === 'angry' || isChild) {
        targetOuterShX = -0.24 + secondaryBeat * 0.3
        targetOuterElX = -0.62 + beat * 0.25
      }
    }

    if (action === 'pointAccuse') {
      targetSpineX = 0.09
      targetInnerShX = -1.32 + Math.sin(time * 8) * 0.06
      targetInnerShZ = innerSign * 0.18
      targetInnerElX = -0.14
      targetInnerElY = -innerSign * 0.15
    } else if (action === 'wagFinger') {
      targetSpineX = 0.07
      targetInnerShX = -0.95
      targetInnerShZ = innerSign * (0.24 + Math.sin(time * 14) * 0.22)
      targetInnerElX = -1.18
      targetInnerElY = -innerSign * 0.2
    } else if (action === 'crossedArms') {
      targetSpineX = -0.03
      targetInnerShX = -0.45
      targetInnerShZ = -innerSign * 0.24
      targetInnerElX = -1.35
      targetInnerElY = -innerSign * 0.55
      targetOuterShX = -0.45
      targetOuterShZ = innerSign * 0.24
      targetOuterElX = -1.35
    } else if (action === 'handsUp') {
      targetSpineX = -0.06
      targetInnerShX = -2.45 + Math.sin(time * 6) * 0.08
      targetInnerShZ = innerSign * 0.32
      targetInnerElX = -0.45
      targetOuterShX = -2.45 + Math.cos(time * 6) * 0.08
      targetOuterShZ = -innerSign * 0.32
      targetOuterElX = -0.45
    } else if (action === 'clutchTummy') {
      targetHipY = baseHipY - 0.045
      targetSpineX = 0.36 + Math.sin(time * 7) * 0.03
      targetLeftHipX = -0.18
      targetRightHipX = -0.18
      targetInnerShX = -0.62
      targetInnerShZ = innerSign * -0.18
      targetInnerElX = -1.38
      targetInnerElY = -innerSign * 0.45
      targetOuterShX = -0.62
      targetOuterShZ = innerSign * 0.18
      targetOuterElX = -1.38
    } else if (action === 'stepBack') {
      targetSpineX = -0.12
      targetLeftHipX = 0.16
      targetRightHipX = -0.14
      targetInnerShX = -0.75
      targetInnerShZ = innerSign * 0.2
      targetInnerElX = -0.95
      targetOuterShX = -0.75
      targetOuterShZ = -innerSign * 0.2
      targetOuterElX = -0.95
    } else if (action === 'facepalm') {
      targetSpineX = 0.06
      targetInnerShX = -1.78
      targetInnerShZ = innerSign * -0.22
      targetInnerElX = -1.85
      targetInnerElY = -innerSign * 0.35
    } else if (action === 'inspectEvidence') {
      targetSpineX = 0.16
      targetInnerShX = -0.55
      targetInnerShZ = innerSign * 0.1
      targetInnerElX = -1.25
      targetInnerElY = -innerSign * 0.4
      targetOuterShX = 0.15
      targetOuterShZ = -innerSign * 0.28
      targetOuterElX = -0.85
    }

    if (action === 'runEscape' || isMoving) {
      const freq = action === 'runEscape' ? 15.0 : 9.5
      const amp = action === 'runEscape' ? 0.78 : 0.42
      const stride = Math.sin(time * freq)
      targetLeftHipX = stride * amp
      targetRightHipX = -stride * amp
      targetHipY = baseHipY + Math.abs(Math.cos(time * freq)) * (action === 'runEscape' ? 0.042 : 0.018)
      targetSpineX = action === 'runEscape' ? 0.22 : 0.06
      targetSpineZ = Math.cos(time * freq) * 0.05

      if (action === 'runEscape') {
        targetInnerShX = -stride * 0.72 - 0.35
        targetInnerElX = -1.15
        targetOuterShX = stride * 0.72 - 0.35
        targetOuterElX = -1.15
      }
    } else {
      hips.rotation.z =
        Math.sin(time * (isChild ? 0.95 : 0.55) + bp.skin.seed * 0.01) * 0.018 * energyMult
      hips.position.x =
        Math.sin(time * (isChild ? 0.95 : 0.55) + bp.skin.seed * 0.01) * 0.008 * energyMult
    }

    hips.position.y = THREE.MathUtils.lerp(hips.position.y, targetHipY, k)
    leftHip.rotation.x = THREE.MathUtils.lerp(leftHip.rotation.x, targetLeftHipX, k)
    rightHip.rotation.x = THREE.MathUtils.lerp(rightHip.rotation.x, targetRightHipX, k)

    smoothLeanX = THREE.MathUtils.lerp(smoothLeanX, targetSpineX, k)
    smoothLeanZ = THREE.MathUtils.lerp(smoothLeanZ, targetSpineZ, k)
    spine.rotation.x = smoothLeanX
    spine.rotation.z = smoothLeanZ

    innerArm.shoulder.rotation.x = THREE.MathUtils.lerp(
      innerArm.shoulder.rotation.x,
      targetInnerShX,
      k
    )
    innerArm.shoulder.rotation.z = THREE.MathUtils.lerp(
      innerArm.shoulder.rotation.z,
      targetInnerShZ,
      k
    )
    innerArm.elbow.rotation.x = THREE.MathUtils.lerp(
      innerArm.elbow.rotation.x,
      targetInnerElX,
      k
    )
    innerArm.elbow.rotation.y = THREE.MathUtils.lerp(
      innerArm.elbow.rotation.y,
      targetInnerElY,
      k
    )

    outerArm.shoulder.rotation.x = THREE.MathUtils.lerp(
      outerArm.shoulder.rotation.x,
      targetOuterShX,
      k
    )
    outerArm.shoulder.rotation.z = THREE.MathUtils.lerp(
      outerArm.shoulder.rotation.z,
      targetOuterShZ,
      k
    )
    outerArm.elbow.rotation.x = THREE.MathUtils.lerp(
      outerArm.elbow.rotation.x,
      targetOuterElX,
      k
    )
  }

  return {
    blueprint: bp,
    root,
    joints: {
      hips,
      spine,
      chest,
      neck,
      headPivot,
      jawPivot,
      leftShoulder: leftArm.shoulder,
      leftElbow: leftArm.elbow,
      rightShoulder: rightArm.shoulder,
      rightElbow: rightArm.elbow,
      leftHip,
      rightHip,
    },
    setPlacement: (x: number, y: number, z: number, yaw: number) => {
      root.position.set(x, y, z)
      root.rotation.y = yaw
    },
    updateActing,
    dispose: () => {
      scene.remove(root)
      disposables.forEach((d) => d.dispose())
    },
  }
}

export const CAST_LIBRARY: Record<string, ActorBlueprint> = {
  auntie: {
    id: 'auntie',
    name: 'Auntie Grace',
    gender: 'female',
    ageGroup: 'adult',
    heightScale: 0.97,
    buildScale: { shoulders: 1.12, torso: 1.18, hips: 1.24 },
    skin: {
      baseHex: '#73422a',
      blushHex: 'rgba(155, 68, 52, 0.34)',
      lipHex: 0x7c3438,
      seed: 8821,
    },
    eyes: { irisInner: '#4a2e18', irisOuter: '#1c1008' },
    hair: { style: 'headwrap', colorHex: 0x1a1412 },
    outfit: {
      style: 'auntieDress',
      topHex: 0x9a3412, // Vibrant burnt-orange kitenge/print dress
      innerHex: 0xf59e0b, // Gold-amber shawl & headwrap trim
      bottomHex: 0x7c2d12,
      shoeHex: 0x1c1917,
      metalHex: 0xd4af37,
    },
    accessories: { glasses: true, necklace: true, earrings: true, handbag: true },
    voice: {
      pitch: 0.98,
      rate: 0.95,
      preferredNames: ['victoria', 'moira', 'tessa', 'karen', 'samantha', 'female'],
    },
  },

  alex: {
    id: 'alex',
    name: 'Alex',
    gender: 'male',
    ageGroup: 'adult',
    heightScale: 1.02,
    skin: {
      baseHex: '#8d5538',
      blushHex: 'rgba(175, 78, 66, 0.32)',
      lipHex: 0x8f3e42,
      seed: 1337,
    },
    eyes: { irisInner: '#593a22', irisOuter: '#26170c' },
    hair: { style: 'shortCrop', colorHex: 0x181412 },
    outfit: {
      style: 'blazer',
      topHex: 0x1e293b,
      innerHex: 0xe2e8f0,
      bottomHex: 0x131822,
      shoeHex: 0x2b1b14,
      metalHex: 0xcbd5e1,
    },
    accessories: { watch: true },
    voice: {
      pitch: 0.91,
      rate: 0.98,
      preferredNames: ['daniel', 'alex', 'david', 'guy', 'ryan', 'aaron', 'male'],
    },
  },

  maya: {
    id: 'maya',
    name: 'Maya',
    gender: 'female',
    ageGroup: 'adult',
    heightScale: 0.94,
    skin: {
      baseHex: '#9e6343',
      blushHex: 'rgba(185, 82, 74, 0.36)',
      lipHex: 0x9c454a,
      seed: 7331,
    },
    eyes: { irisInner: '#5c3c24', irisOuter: '#24150b' },
    hair: { style: 'highBun', colorHex: 0x1c1412 },
    outfit: {
      style: 'wrapBlouse',
      topHex: 0x1d4ed8,
      innerHex: 0x1e40af,
      bottomHex: 0x181e2c,
      shoeHex: 0x1c1413,
      metalHex: 0xd4af37,
    },
    accessories: { necklace: true, earrings: true },
    voice: {
      pitch: 1.14,
      rate: 1.02,
      preferredNames: ['samantha', 'aria', 'jenny', 'zira', 'victoria', 'female'],
    },
  },

  leo: {
    id: 'leo',
    name: 'Leo',
    gender: 'male',
    ageGroup: 'child',
    heightScale: 0.72,
    skin: {
      baseHex: '#de9f82',
      blushHex: 'rgba(224, 96, 92, 0.42)',
      lipHex: 0xc25b60,
      seed: 5511,
    },
    eyes: { irisInner: '#6b4728', irisOuter: '#2e1b0d' },
    hair: { style: 'messyKid', colorHex: 0x261a14 },
    outfit: {
      style: 'hoodie',
      topHex: 0x2563eb,
      innerHex: 0xf8fafc,
      bottomHex: 0x1e293b,
      shoeHex: 0xdc2626,
      metalHex: 0xcbd5e1,
    },
    voice: {
      pitch: 1.44,
      rate: 1.06,
      preferredNames: ['junior', 'aria', 'jenny', 'samantha', 'zira', 'victoria', 'female'],
    },
  },
}