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

  for (let i = 0; i < 4500; i++) {
    const x = rand() * size
    const y = rand() * size
    ctx.fillStyle = rand() > 0.45 ? 'rgba(95, 55, 42, 0.045)' : 'rgba(255, 235, 222, 0.045)'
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
  const segsU = 32
  const segsV = 10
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
    roughness: isFemale || isChild ? 0.42 : 0.46,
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
  // 1. ARTICULATED SKELETON WITH REAL KNEES, WRISTS & SITTING KINEMATICS
  // ==========================================================================
  const STANDING_HIP_Y = 0.97
  const SITTING_HIP_Y = 0.565

  const hips = new THREE.Group()
  hips.position.set(0, STANDING_HIP_Y, 0)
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
    bp.outfit.style === 'wrapBlouse' || bp.outfit.style === 'auntieSuit' ? innerMat : shoeMat
  )
  belt.scale.set(isFemale ? 1.18 : 1.12, 1, 0.79)
  belt.position.y = 0.092
  hips.add(belt)

  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.034, 0.012), metalMat)
  buckle.position.set(0, 0.092, pelvisTopR * 0.8)
  hips.add(buckle)

  // Real two-segment legs (Hip -> Thigh -> Knee -> Shin -> Shoe)
  const buildLeg = (side: -1 | 1) => {
    const hipJoint = new THREE.Group()
    hipJoint.position.set(side * (isFemale ? 0.09 : 0.098) * hipMult, -0.06, 0)
    hips.add(hipJoint)

    const thighRadius = (isFemale ? 0.065 : 0.072) * (bp.outfit.style === 'auntieSuit' ? 1.12 : 1.0)
    const thigh = new THREE.Mesh(
      new THREE.CapsuleGeometry(thighRadius, 0.28, 12, 22),
      bottomMat
    )
    thigh.scale.set(1.0, 1.0, 0.95)
    thigh.position.set(0, -0.2, 0)
    thigh.castShadow = true
    hipJoint.add(thigh)

    const kneeJoint = new THREE.Group()
    kneeJoint.position.set(0, -0.4, 0)
    hipJoint.add(kneeJoint)

    const kneeCap = new THREE.Mesh(
      new THREE.SphereGeometry(thighRadius * 0.88, 16, 14),
      bottomMat
    )
    kneeJoint.add(kneeCap)

    const shinRadius = (isFemale ? 0.052 : 0.058) * (bp.outfit.style === 'auntieSuit' ? 1.18 : 1.0)
    const shin = new THREE.Mesh(
      new THREE.CapsuleGeometry(shinRadius, 0.3, 12, 22),
      bottomMat
    )
    shin.position.set(0, -0.22, -0.004)
    shin.castShadow = true
    kneeJoint.add(shin)

    const cuff = new THREE.Mesh(
      new THREE.CylinderGeometry(shinRadius * 1.02, shinRadius * 1.08, 0.04, 22),
      bottomMat
    )
    cuff.position.set(0, -0.4, -0.004)
    kneeJoint.add(cuff)

    const shoe = new THREE.Mesh(
      new THREE.CapsuleGeometry(isFemale ? 0.041 : 0.048, 0.115, 10, 16),
      shoeMat
    )
    shoe.rotation.x = Math.PI / 2
    shoe.scale.set(1.04, 1.0, 0.72)
    shoe.position.set(0, -0.475, 0.048)
    shoe.castShadow = true
    kneeJoint.add(shoe)

    if (isFemale) {
      const heel = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.05, 0.03), shoeMat)
      heel.position.set(0, -0.482, -0.034)
      kneeJoint.add(heel)
    }

    return { hipJoint, kneeJoint }
  }

  // Note: Facing +Z, x = -0.098 is actor's anatomical right, x = +0.098 is actor's anatomical left
  const rightLeg = buildLeg(-1)
  const leftLeg = buildLeg(1)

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
    bp.outfit.style === 'auntieSuit' || bp.outfit.style === 'turtleneck' ? topMat : innerMat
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
    bp.outfit.style === 'auntieSuit' ? innerMat : topMat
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
  } else if (bp.outfit.style === 'auntieSuit') {
    // Draped embroidered shoulder shawl + gold brooch
    const shawl = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.28, 0.028), innerMat)
    shawl.position.set(0.115 * shoulderMult, 0.13, 0.098 * torsoMult)
    shawl.rotation.z = 0.12
    chest.add(shawl)

    const brooch = new THREE.Mesh(new THREE.SphereGeometry(0.016, 14, 14), metalMat)
    brooch.scale.set(1.2, 1.2, 0.45)
    brooch.position.set(0.11 * shoulderMult, 0.19, 0.115 * torsoMult)
    chest.add(brooch)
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

  let teaCupGroup: THREE.Group | null = null

  // Real 3-joint arms (Shoulder -> Elbow -> Wrist)
  const buildArm = (side: -1 | 1) => {
    // side = -1 is actor's anatomical right (-X); side = +1 is actor's anatomical left (+X)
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

    const longSleeves = bp.outfit.style !== 'wrapBlouse' && bp.outfit.style !== 'auntieSuit'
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

    if (bp.accessories?.watch && side === 1) {
      const watchStrap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.038, 0.038, 0.016, 20),
        shoeMat
      )
      watchStrap.position.set(0, -0.226, 0)
      elbow.add(watchStrap)

      const watchDial = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.008, 18), metalMat)
      watchDial.rotation.z = Math.PI / 2
      watchDial.position.set(0.036, -0.226, 0)
      elbow.add(watchDial)
    }

    const wrist = new THREE.Group()
    wrist.position.set(0, -0.232, 0)
    elbow.add(wrist)

    const palm = new THREE.Mesh(
      new THREE.BoxGeometry(isFemale ? 0.023 : 0.029, 0.072, isFemale ? 0.056 : 0.066),
      skinMat
    )
    palm.position.y = -0.032
    palm.castShadow = true
    wrist.add(palm)

    for (let f = -1.5; f <= 1.5; f += 1) {
      const finger = new THREE.Mesh(
        new THREE.CapsuleGeometry(isFemale ? 0.0054 : 0.0066, 0.044, 8, 12),
        skinMat
      )
      finger.position.set(0, -0.088, f * 0.014)
      finger.rotation.z = side * 0.14
      wrist.add(finger)
    }

    const thumb = new THREE.Mesh(
      new THREE.CapsuleGeometry(isFemale ? 0.0064 : 0.0076, 0.032, 8, 12),
      skinMat
    )
    thumb.position.set(-side * 0.012, -0.042, 0.035)
    thumb.rotation.x = 0.55
    wrist.add(thumb)

    // Porcelain teacup held neatly in actor's left hand (+X) when sipping tea
    if (bp.accessories?.teaCup && side === 1) {
      teaCupGroup = new THREE.Group()
      teaCupGroup.position.set(-0.02, -0.06, 0.045)
      teaCupGroup.rotation.x = Math.PI * 0.45

      const cupMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.18 })
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.026, 0.062, 18), cupMat)
      teaCupGroup.add(cup)

      const teaSurface = new THREE.Mesh(
        new THREE.CircleGeometry(0.031, 16),
        new THREE.MeshStandardMaterial({ color: 0x6b3e26, roughness: 0.12 })
      )
      teaSurface.rotation.x = -Math.PI / 2
      teaSurface.position.y = 0.024
      teaCupGroup.add(teaSurface)

      teaCupGroup.visible = false
      wrist.add(teaCupGroup)
    }

    return { shoulder, elbow, wrist }
  }

  const rightArm = buildArm(-1) // Anatomical right (-X)
  const leftArm = buildArm(1) // Anatomical left (+X)

  // ==========================================================================
  // 2. SCULPTED HEAD ASSEMBLY (With Live Smooth Normal Updates)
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

  const headGeo = new THREE.SphereGeometry(0.82, 42, 42)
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

  const noseBridge = new THREE.Mesh(
    new THREE.CylinderGeometry(isFemale ? 0.026 : 0.032, isFemale ? 0.044 : 0.052, 0.21, 16),
    skinMat
  )
  noseBridge.scale.set(0.88, 1, 1.15)
  noseBridge.position.set(0, 0.05, 0.76)
  noseBridge.rotation.x = -0.28
  noseBridge.castShadow = true
  headUnit.add(noseBridge)

  const noseTip = new THREE.Mesh(
    new THREE.SphereGeometry(isFemale ? 0.055 : 0.064, 20, 18),
    skinMat
  )
  noseTip.scale.set(1.06, 0.86, 1.05)
  noseTip.position.set(0, -0.042, 0.818)
  noseTip.castShadow = true
  headUnit.add(noseTip)

  for (const side of [-1, 1] as const) {
    const ala = new THREE.Mesh(
      new THREE.SphereGeometry(isFemale ? 0.036 : 0.042, 16, 14),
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
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.013, 8, 22), metalMat)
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

  const eyeRadius = isFemale ? 0.09 : 0.086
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

  const rEye = makeEye(-1)
  const lEye = makeEye(1)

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

  // Hair & Headwrap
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
  // 3. SMOOTH, ZERO-JITTER ACTING & SITTING/WALKING KINEMATICS
  // ==========================================================================
  let smoothBrow = 0
  let smoothSmile = 0.05
  let smoothSit = 0
  let walkPhase = 0
  let lastFaceHash = -1

  const updateActing = ({
    time,
    dt,
    pose,
    isSpeaking,
    isPreparingToSpeak,
    posture,
    emotion,
    action = 'idle',
    moveSpeed = 0,
    speechEnergy,
    blink,
    lookX,
    lookY,
    gazeYaw = 0,
    gazePitch = 0,
  }: ActingFrameInput) => {
    // Layered damping rates create organic follow-through (no robotic lockstep)
    const kPosture = 1 - Math.exp(-5.5 * dt)
    const kTorso = 1 - Math.exp(-6.5 * dt)
    const kArm = 1 - Math.exp(-7.5 * dt)
    const kWrist = 1 - Math.exp(-10.5 * dt)
    const kHead = 1 - Math.exp(-7.0 * dt)
    const kEye = 1 - Math.exp(-16.0 * dt)
    const kFace = 1 - Math.exp(-10.0 * dt)

    // 1. Facial Expression (strictly disciplined: subtle for listeners, clear for speaker)
    let targetBrow = 0
    let targetSmile = 0.05
    let extraJawDrop = 0
    let extraLipPress = 0
    let extraLookX = lookX

    if (emotion === 'warm') {
      targetBrow = 0.2
      targetSmile = 0.3
    } else if (emotion === 'amused') {
      targetBrow = 0.3
      targetSmile = 0.48
    } else if (emotion === 'earnest') {
      targetBrow = -0.18
      targetSmile = 0.02
    } else if (emotion === 'intrigued') {
      targetBrow = 0.42
      targetSmile = 0.12
    } else if (emotion === 'passionate') {
      targetBrow = 0.3
      targetSmile = 0.14
    } else if (emotion === 'angry') {
      targetBrow = -0.45
      targetSmile = -0.06
    } else if (emotion === 'shocked') {
      targetBrow = 0.72
      targetSmile = -0.04
      if (!isSpeaking) extraJawDrop = 0.28
    } else if (emotion === 'guilty') {
      targetBrow = 0.22
      targetSmile = 0.12
      if (!isSpeaking) extraLipPress = 0.45
      extraLookX = Math.sin(time * 2.2) * 0.06
    } else if (emotion === 'deadpan') {
      targetBrow = -0.08
      targetSmile = 0.0
    }

    smoothBrow = THREE.MathUtils.lerp(
      smoothBrow,
      targetBrow + (isSpeaking ? speechEnergy * 0.14 : 0),
      kFace
    )
    smoothSmile = THREE.MathUtils.lerp(smoothSmile, targetSmile, kFace)

    const effectiveJaw = Math.max(pose.jawOpen, extraJawDrop)
    const effectivePress = Math.max(pose.lipPress, extraLipPress)

    // Deform head vertices & refresh normals smoothly only when face moves
    const faceHash =
      Math.round(effectiveJaw * 100) * 10000 +
      Math.round(smoothSmile * 100) * 100 +
      Math.round(pose.lipWidth * 100)
    if (faceHash !== lastFaceHash) {
      lastFaceHash = faceHash
      const jawDropY = effectiveJaw * 0.09
      const jawBackZ = effectiveJaw * 0.03
      const smileLift = (pose.smile + smoothSmile * 0.45) * 0.032
      const widthDelta = pose.lipWidth * 0.03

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
      headGeo.computeVertexNormals()
    }

    const widthScale = THREE.MathUtils.clamp(
      1 + pose.lipWidth * 0.3 + smoothSmile * 0.1,
      0.62,
      1.36
    )
    const roundForward = pose.lipRound * 0.038

    upperLip.position.y =
      mouthY +
      0.022 +
      pose.upperLipLift * 0.035 +
      pose.lipOpen * 0.018 -
      effectivePress * 0.011 +
      smoothSmile * 0.008
    upperLip.position.z = mouthZ + 0.018 + roundForward
    upperLip.scale.set(widthScale, 1 + pose.lipOpen * 0.12, 1 + pose.lipRound * 0.22)

    jawPivot.rotation.x = effectiveJaw * 0.26 + pose.lipOpen * 0.11
    jawPivot.position.y = mouthY - 0.012 - pose.lipOpen * 0.028

    lowerLip.position.z = 0.048 + roundForward - pose.lowerLipTuck * 0.038
    lowerLip.position.y =
      -0.018 - pose.lowerLipDrop * 0.012 + pose.lowerLipTuck * 0.024 + effectivePress * 0.011
    lowerLip.scale.set(widthScale, 1 + pose.lipOpen * 0.12, 1 + pose.lipRound * 0.22)

    tongue.position.y = -0.018 + pose.tongueRaise * 0.048
    tongue.position.z = 0.028 + pose.tongueRaise * 0.03

    // Brows, Blinks & Eyes (eyes lead head slightly)
    const browOffsetY = 0.295 + smoothBrow * 0.015
    lEye.brow.position.y = browOffsetY
    rEye.brow.position.y = browOffsetY
    lEye.brow.rotation.z = 0.08 - smoothBrow * 0.08
    rEye.brow.rotation.z = -0.08 + smoothBrow * 0.08

    const lidRot = THREE.MathUtils.lerp(-0.88, 0.35, emotion === 'shocked' ? 0 : blink)
    lEye.eyelid.rotation.x = lidRot
    rEye.eyelid.rotation.x = lidRot

    const clampedGazeYaw = THREE.MathUtils.clamp(gazeYaw, -0.65, 0.65)
    const targetEyeY = -Math.PI / 2 + clampedGazeYaw * 0.24 + extraLookX
    const targetEyeZ = lookY - gazePitch * 0.2
    lEye.eyeBall.rotation.y = THREE.MathUtils.lerp(lEye.eyeBall.rotation.y, targetEyeY, kEye)
    rEye.eyeBall.rotation.y = THREE.MathUtils.lerp(rEye.eyeBall.rotation.y, targetEyeY, kEye)
    lEye.eyeBall.rotation.z = THREE.MathUtils.lerp(lEye.eyeBall.rotation.z, targetEyeZ, kEye)
    rEye.eyeBall.rotation.z = THREE.MathUtils.lerp(rEye.eyeBall.rotation.z, targetEyeZ, kEye)

    // 2. Smooth Posture Blending (Standing <-> Sitting) & Velocity-Driven Walking
    const isWalking = moveSpeed > 0.04
    const targetSit = posture === 'sitting' && !isWalking ? 1 : 0
    smoothSit = THREE.MathUtils.lerp(smoothSit, targetSit, kPosture)

    const walkBlend = THREE.MathUtils.clamp(moveSpeed / 0.65, 0, 1)
    if (isWalking) {
      walkPhase += moveSpeed * dt * 4.8
    }

    // Leg kinematics: clean blend between sitting (-90° hip, +90° knee), standing, and walking
    const sitHipX = -1.52
    const sitKneeX = 1.52

    const walkLeftHipX = Math.sin(walkPhase) * 0.52 * walkBlend
    const walkRightHipX = -Math.sin(walkPhase) * 0.52 * walkBlend
    const walkLeftKneeX = Math.max(0, Math.sin(walkPhase + 0.75)) * 0.68 * walkBlend
    const walkRightKneeX = Math.max(0, -Math.sin(walkPhase + 0.75)) * 0.68 * walkBlend
    const walkBounceY = Math.abs(Math.cos(walkPhase)) * 0.022 * walkBlend

    const targetHipY =
      THREE.MathUtils.lerp(STANDING_HIP_Y, SITTING_HIP_Y, smoothSit) + walkBounceY

    hips.position.y = THREE.MathUtils.lerp(hips.position.y, targetHipY, kPosture)
    hips.rotation.z = THREE.MathUtils.lerp(
      hips.rotation.z,
      isWalking ? Math.cos(walkPhase) * 0.025 * walkBlend : 0,
      kTorso
    )

    // Slight natural knee separation when sitting
    leftLeg.hipJoint.rotation.x = THREE.MathUtils.lerp(
      leftLeg.hipJoint.rotation.x,
      THREE.MathUtils.lerp(walkLeftHipX, sitHipX, smoothSit),
      kPosture
    )
    rightLeg.hipJoint.rotation.x = THREE.MathUtils.lerp(
      rightLeg.hipJoint.rotation.x,
      THREE.MathUtils.lerp(walkRightHipX, sitHipX, smoothSit),
      kPosture
    )
    leftLeg.hipJoint.rotation.y = THREE.MathUtils.lerp(
      leftLeg.hipJoint.rotation.y,
      smoothSit * (isFemale ? 0.04 : 0.14),
      kPosture
    )
    rightLeg.hipJoint.rotation.y = THREE.MathUtils.lerp(
      rightLeg.hipJoint.rotation.y,
      -smoothSit * (isFemale ? 0.04 : 0.14),
      kPosture
    )

    leftLeg.kneeJoint.rotation.x = THREE.MathUtils.lerp(
      leftLeg.kneeJoint.rotation.x,
      THREE.MathUtils.lerp(walkLeftKneeX, sitKneeX, smoothSit),
      kPosture
    )
    rightLeg.kneeJoint.rotation.x = THREE.MathUtils.lerp(
      rightLeg.kneeJoint.rotation.x,
      THREE.MathUtils.lerp(walkRightKneeX, sitKneeX, smoothSit),
      kPosture
    )

    // 3. Breathing, Torso Lean & Smooth Head Orientation
    const breathPhase = time * 1.45 + bp.skin.seed * 0.01
    const inhaleBoost = isPreparingToSpeak ? 0.01 : 0
    chest.position.y = 0.22 + Math.sin(breathPhase) * 0.0035 + inhaleBoost
    chest.scale.z = 1 + Math.sin(breathPhase) * 0.012 + inhaleBoost * 1.2

    let targetSpineX = smoothSit * -0.04 // Comfortable upright seated posture
    if (action === 'leanIn') targetSpineX = 0.11
    else if (action === 'rubTemples') targetSpineX = 0.08
    else if (isWalking) targetSpineX = 0.05 * walkBlend

    spine.rotation.x = THREE.MathUtils.lerp(spine.rotation.x, targetSpineX, kTorso)
    spine.rotation.y = THREE.MathUtils.lerp(
      spine.rotation.y,
      isWalking ? 0 : clampedGazeYaw * 0.18,
      kTorso
    )

    const speakNod = isSpeaking ? Math.sin(time * 3.4 + bp.skin.seed) * 0.022 * speechEnergy : 0
    const targetHeadYaw = isWalking ? 0 : clampedGazeYaw * 0.62
    const targetHeadPitch =
      gazePitch +
      speakNod +
      (action === 'rubTemples' ? 0.14 : action === 'sipTea' ? 0.05 : 0)
    const targetHeadRoll =
      emotion === 'amused' || emotion === 'intrigued'
        ? clampedGazeYaw * -0.06
        : emotion === 'deadpan'
          ? 0
          : Math.sin(time * 0.6 + bp.skin.seed) * 0.015

    headPivot.rotation.y = THREE.MathUtils.lerp(headPivot.rotation.y, targetHeadYaw, kHead)
    headPivot.rotation.x = THREE.MathUtils.lerp(headPivot.rotation.x, targetHeadPitch, kHead)
    headPivot.rotation.z = THREE.MathUtils.lerp(headPivot.rotation.z, targetHeadRoll, kHead)
    neck.rotation.y = THREE.MathUtils.lerp(neck.rotation.y, targetHeadYaw * 0.35, kHead)

    // 4. Explicit Left & Right Arm Choreography (No role swapping, strict speaker discipline)
    // Default calm resting poses: lap when seated, relaxed at sides when standing
    let rShX = THREE.MathUtils.lerp(-0.06, -0.34, smoothSit)
    let rShZ = THREE.MathUtils.lerp(-0.06, -0.04, smoothSit)
    let rElX = THREE.MathUtils.lerp(-0.18, -0.92, smoothSit)
    let rElY = THREE.MathUtils.lerp(0.0, 0.24, smoothSit)
    let rWrX = 0
    let rWrZ = 0

    let lShX = THREE.MathUtils.lerp(-0.06, -0.34, smoothSit)
    let lShZ = THREE.MathUtils.lerp(0.06, 0.04, smoothSit)
    let lElX = THREE.MathUtils.lerp(-0.18, -0.92, smoothSit)
    let lElY = THREE.MathUtils.lerp(0.0, -0.24, smoothSit)
    let lWrX = 0
    let lWrZ = 0

    if (teaCupGroup) {
      teaCupGroup.visible = action === 'sipTea'
    }

    if (isWalking) {
      // Natural reciprocal walking arm swing
      rShX = Math.sin(walkPhase) * 0.38 * walkBlend
      lShX = -Math.sin(walkPhase) * 0.38 * walkBlend
      rElX = -0.22 - Math.max(0, -Math.sin(walkPhase)) * 0.25 * walkBlend
      lElX = -0.22 - Math.max(0, Math.sin(walkPhase)) * 0.25 * walkBlend
      rElY = 0
      lElY = 0
    } else if (action === 'crossedArms') {
      // Properly folded arms across the chest (both elbows angled inward!)
      rShX = -0.44
      rShZ = 0.14
      rElX = -1.42
      rElY = 0.88

      lShX = -0.52
      lShZ = -0.14
      lElX = -1.46
      lElY = -0.88
    } else if (action === 'sipTea') {
      // Left hand smoothly raises teacup toward lips; right hand stays poised in lap
      lShX = -0.74
      lShZ = -0.16
      lElX = -1.52
      lElY = -0.46
      lWrX = 0.22
    } else if (action === 'rubTemples') {
      // Calm exasperated hand-to-forehead (no clipping)
      rShX = -1.36
      rShZ = 0.16
      rElX = -1.68
      rElY = 0.42
      rWrX = -0.2
    } else if (action === 'shrug' && isSpeaking) {
      // Open-palm dry comedic shrug
      rShX = -0.42
      rShZ = -0.24
      rElX = -1.18
      rElY = -0.18
      rWrZ = -0.35

      lShX = -0.42
      lShZ = 0.24
      lElX = -1.18
      lElY = 0.18
      lWrZ = 0.35
    } else if (action === 'handsUp') {
      rShX = -1.05
      rShZ = -0.26
      rElX = -1.12
      rElY = -0.1
      lShX = -1.05
      lShZ = 0.26
      lElX = -1.12
      lElY = 0.1
    } else if (action === 'pointTo' && isSpeaking) {
      // Clean conversational point with right hand
      rShX = -0.95
      rShZ = -0.12
      rElX = -0.35
      rElY = THREE.MathUtils.clamp(clampedGazeYaw * 0.45, -0.35, 0.35)
    } else if (action === 'wagFinger' && isSpeaking) {
      // Subtle forearm/wrist accent (no frantic upper-arm flapping!)
      rShX = -0.78
      rShZ = -0.12
      rElX = -1.15
      rElY = 0.15
      rWrZ = Math.sin(time * 5.2) * 0.24
    } else if (isSpeaking) {
      // Disciplined, organic conversational hand beats ONLY while speaking
      const phrase = Math.sin(time * 2.5 + bp.skin.seed) * speechEnergy
      const accent = Math.cos(time * 1.9 + bp.skin.seed) * speechEnergy

      if (action === 'talkingEmphatic') {
        rShX = -0.48 - speechEnergy * 0.16 + phrase * 0.08
        rShZ = -0.14
        rElX = -1.12 + accent * 0.14
        rElY = 0.12
        rWrX = phrase * 0.18

        lShX = -0.42 - speechEnergy * 0.12 - phrase * 0.06
        lShZ = 0.12
        lElX = -1.05 - accent * 0.12
        lElY = -0.12
        lWrX = -phrase * 0.14
      } else {
        // talkingCalm / default speaking gesture: right hand gestures lightly, left rests
        rShX = -0.42 - speechEnergy * 0.1 + phrase * 0.06
        rShZ = -0.1
        rElX = -1.04 + accent * 0.1
        rElY = 0.14
        rWrX = phrase * 0.14
      }
    }

    rightArm.shoulder.rotation.x = THREE.MathUtils.lerp(rightArm.shoulder.rotation.x, rShX, kArm)
    rightArm.shoulder.rotation.z = THREE.MathUtils.lerp(rightArm.shoulder.rotation.z, rShZ, kArm)
    rightArm.elbow.rotation.x = THREE.MathUtils.lerp(rightArm.elbow.rotation.x, rElX, kArm)
    rightArm.elbow.rotation.y = THREE.MathUtils.lerp(rightArm.elbow.rotation.y, rElY, kArm)
    rightArm.wrist.rotation.x = THREE.MathUtils.lerp(rightArm.wrist.rotation.x, rWrX, kWrist)
    rightArm.wrist.rotation.z = THREE.MathUtils.lerp(rightArm.wrist.rotation.z, rWrZ, kWrist)

    leftArm.shoulder.rotation.x = THREE.MathUtils.lerp(leftArm.shoulder.rotation.x, lShX, kArm)
    leftArm.shoulder.rotation.z = THREE.MathUtils.lerp(leftArm.shoulder.rotation.z, lShZ, kArm)
    leftArm.elbow.rotation.x = THREE.MathUtils.lerp(leftArm.elbow.rotation.x, lElX, kArm)
    leftArm.elbow.rotation.y = THREE.MathUtils.lerp(leftArm.elbow.rotation.y, lElY, kArm)
    leftArm.wrist.rotation.x = THREE.MathUtils.lerp(leftArm.wrist.rotation.x, lWrX, kWrist)
    leftArm.wrist.rotation.z = THREE.MathUtils.lerp(leftArm.wrist.rotation.z, lWrZ, kWrist)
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
      leftWrist: leftArm.wrist,
      rightShoulder: rightArm.shoulder,
      rightElbow: rightArm.elbow,
      rightWrist: rightArm.wrist,
      leftHip: leftLeg.hipJoint,
      leftKnee: leftLeg.kneeJoint,
      rightHip: rightLeg.hipJoint,
      rightKnee: rightLeg.kneeJoint,
    },
    setPlacement: (x: number, y: number, z: number, yaw: number) => {
      root.position.set(x, y, z)
      root.rotation.y = yaw
    },
    setVisible: (visible: boolean) => {
      root.visible = visible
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
    buildScale: { shoulders: 1.1, torso: 1.16, hips: 1.2 },
    skin: {
      baseHex: '#73422a',
      blushHex: 'rgba(155, 68, 52, 0.34)',
      lipHex: 0x7c3438,
      seed: 8821,
    },
    eyes: { irisInner: '#4a2e18', irisOuter: '#1c1008' },
    hair: { style: 'headwrap', colorHex: 0x1a1412 },
    outfit: {
      style: 'auntieSuit',
      topHex: 0x9a3412,
      innerHex: 0xf59e0b,
      bottomHex: 0x7c2d12,
      shoeHex: 0x1c1917,
      metalHex: 0xd4af37,
    },
    accessories: { glasses: true, necklace: true, earrings: true, teaCup: true },
    voice: {
      pitch: 0.96,
      rate: 0.95,
      preferredNames: ['sonia', 'libby', 'victoria', 'google uk english female', 'moira', 'emma'],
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
      pitch: 0.97,
      rate: 0.98,
      preferredNames: ['andrew', 'brian', 'guy', 'ryan', 'google uk english male', 'daniel'],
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
      pitch: 1.04,
      rate: 1.0,
      preferredNames: ['aria', 'ava', 'jenny', 'michelle', 'google us english', 'samantha'],
    },
  },

  miller: {
    id: 'miller',
    name: 'Det. Miller',
    gender: 'male',
    ageGroup: 'adult',
    heightScale: 1.03,
    buildScale: { shoulders: 1.06, torso: 1.06 },
    skin: {
      baseHex: '#d9a487',
      blushHex: 'rgba(195, 92, 82, 0.28)',
      lipHex: 0xa65359,
      seed: 3104,
    },
    eyes: { irisInner: '#5d6b7a', irisOuter: '#27313d' },
    hair: { style: 'shortCrop', colorHex: 0x3b3532 },
    outfit: {
      style: 'blazer',
      topHex: 0x574c3f, // Classic weathered detective tan-brown jacket
      innerHex: 0xe2e8f0,
      bottomHex: 0x1e242b,
      shoeHex: 0x1f1916,
      metalHex: 0xcbd5e1,
    },
    accessories: { watch: true, teaCup: true },
    voice: {
      pitch: 0.94,
      rate: 0.96,
      preferredNames: ['brian', 'andrew', 'guy'],
    },
  },

  vance: {
    id: 'vance',
    name: 'Det. Vance',
    gender: 'female',
    ageGroup: 'adult',
    heightScale: 0.96,
    skin: {
      baseHex: '#c98e6b',
      blushHex: 'rgba(198, 86, 78, 0.34)',
      lipHex: 0xa8484f,
      seed: 6412,
    },
    eyes: { irisInner: '#593b22', irisOuter: '#24160b' },
    hair: { style: 'highBun', colorHex: 0x1a1412 },
    outfit: {
      style: 'blazer',
      topHex: 0x1e293b, // Sharp navy precinct blazer
      innerHex: 0xcbd5e1,
      bottomHex: 0x0f172a,
      shoeHex: 0x171413,
      metalHex: 0xd4af37,
    },
    accessories: { earrings: true, watch: true },
    voice: {
      pitch: 1.0,
      rate: 1.0,
      preferredNames: ['aria', 'ava', 'emma'],
    },
  },

  ricky: {
    id: 'ricky',
    name: 'Ricky',
    gender: 'male',
    ageGroup: 'adult',
    heightScale: 0.99,
    buildScale: { shoulders: 0.98, torso: 1.0 },
    skin: {
      baseHex: '#cfa082',
      blushHex: 'rgba(206, 94, 86, 0.36)',
      lipHex: 0xb0545a,
      seed: 9182,
    },
    eyes: { irisInner: '#614226', irisOuter: '#291a0d' },
    hair: { style: 'shortCrop', colorHex: 0x1c1614 },
    outfit: {
      style: 'studioJacket',
      topHex: 0x991b1b, // Infamous red satin bowling-league jacket
      innerHex: 0xfacc15, // Gold trim/tee
      bottomHex: 0x1f2937,
      shoeHex: 0x111827,
      metalHex: 0xfacc15,
    },
    accessories: { necklace: true },
    voice: {
      pitch: 1.04,
      rate: 1.04,
      preferredNames: ['guy', 'andrew', 'brian'],
    },
  },
}