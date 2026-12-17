import * as THREE from 'three'

export interface LivingRoomSetHandle {
  group: THREE.Group
  dispose: () => void
}

function createParquetWoodTexture(): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = '#5c3a21'
  ctx.fillRect(0, 0, size, size)

  const plankH = size / 4
  const shades = ['#634026', '#54341d', '#6b462a', '#4d2f1a']
  for (let row = 0; row < 4; row++) {
    ctx.fillStyle = shades[row]
    ctx.fillRect(0, row * plankH, size, plankH - 2)
    ctx.fillStyle = '#361f0f'
    ctx.fillRect(0, (row + 1) * plankH - 2, size, 2)
    const seamX = ((row * 97) % (size - 40)) + 20
    ctx.fillRect(seamX, row * plankH, 2, plankH)
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(6, 6)
  return tex
}

function createWovenRugTexture(): THREE.CanvasTexture {
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = '#e7dfd3'
  ctx.fillRect(0, 0, size, size)

  ctx.strokeStyle = '#9a3412'
  ctx.lineWidth = 18
  ctx.strokeRect(24, 24, size - 48, size - 48)

  ctx.strokeStyle = '#1e3a5f'
  ctx.lineWidth = 8
  ctx.strokeRect(48, 48, size - 96, size - 96)

  // Geometric diamond motif in center
  ctx.strokeStyle = '#b45309'
  ctx.lineWidth = 6
  ctx.beginPath()
  ctx.moveTo(size / 2, 110)
  ctx.lineTo(size - 110, size / 2)
  ctx.lineTo(size / 2, size - 110)
  ctx.lineTo(110, size / 2)
  ctx.closePath()
  ctx.stroke()

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * Builds a warm, sunlit family living room set with parquet wood floor, patterned area rug,
 * plush 3-seater sofa with throw pillows, low coffee table with tea service, sunlit window
 * with curtains, framed wall art, potted plant, and an exit hallway on the right.
 */
export function buildLivingRoomSet(scene: THREE.Scene): LivingRoomSetHandle {
  const group = new THREE.Group()
  scene.add(group)

  const disposables: Array<{ dispose: () => void }> = []

  const woodTex = createParquetWoodTexture()
  const rugTex = createWovenRugTexture()
  disposables.push(woodTex, rugTex)

  const floorMat = new THREE.MeshStandardMaterial({
    map: woodTex,
    roughness: 0.42,
    metalness: 0.05,
  })
  const rugMat = new THREE.MeshStandardMaterial({
    map: rugTex,
    roughness: 0.9,
  })
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0xf5efe6,
    roughness: 0.85,
  })
  const sofaMat = new THREE.MeshStandardMaterial({
    color: 0x2b3a4a, // Deep slate-navy upholstery
    roughness: 0.82,
  })
  const pillowMatA = new THREE.MeshStandardMaterial({
    color: 0xd97706, // Warm ochre throw pillow
    roughness: 0.78,
  })
  const pillowMatB = new THREE.MeshStandardMaterial({
    color: 0x9a3412, // Terracotta throw pillow
    roughness: 0.78,
  })
  const walnutMat = new THREE.MeshStandardMaterial({
    color: 0x4a2c18,
    roughness: 0.55,
  })
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd4af37,
    roughness: 0.28,
    metalness: 0.85,
  })
  const curtainMat = new THREE.MeshStandardMaterial({
    color: 0xe2d5c1,
    roughness: 0.88,
  })

  // 1. Floor, Area Rug & Walls
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(9.5, 8.5), floorMat)
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  group.add(floor)

  const rug = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 2.5), rugMat)
  rug.rotation.x = -Math.PI / 2
  rug.position.set(0, 0.004, 0.1)
  rug.receiveShadow = true
  group.add(rug)

  const backWall = new THREE.Mesh(new THREE.BoxGeometry(8.6, 3.4, 0.16), wallMat)
  backWall.position.set(0, 1.7, -1.75)
  backWall.receiveShadow = true
  group.add(backWall)

  // Hallway exit doorway on the right (x = 2.3)
  const doorHeader = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.9, 1.25), walnutMat)
  doorHeader.position.set(2.3, 2.75, 0.35)
  group.add(doorHeader)

  for (const dz of [-0.25, 0.95]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.3, 0.1), walnutMat)
    post.position.set(2.3, 1.15, dz)
    group.add(post)
  }

  // 2. Sunlit Window & Drapes (back-right)
  const winFrame = new THREE.Mesh(new THREE.BoxGeometry(1.45, 1.5, 0.08), walnutMat)
  winFrame.position.set(1.2, 1.65, -1.66)
  group.add(winFrame)

  const winGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(1.3, 1.35),
    new THREE.MeshBasicMaterial({ color: 0xfffbeb })
  )
  winGlass.position.set(1.2, 1.65, -1.61)
  group.add(winGlass)

  for (const cx of [0.48, 1.92]) {
    const curtain = new THREE.Mesh(new THREE.BoxGeometry(0.26, 2.15, 0.08), curtainMat)
    curtain.position.set(cx, 1.45, -1.58)
    curtain.castShadow = true
    group.add(curtain)
  }

  // Framed Wall Art (back-left)
  const artFrame = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.78, 0.05), brassMat)
  artFrame.position.set(-0.85, 1.78, -1.65)
  group.add(artFrame)

  const artCanvas = new THREE.Mesh(
    new THREE.PlaneGeometry(0.92, 0.65),
    new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.6 })
  )
  artCanvas.position.set(-0.85, 1.78, -1.62)
  group.add(artCanvas)

  // 3. Plush 3-Seater Sofa (at z = -0.88 so foreground actors have full freedom of movement)
  const sofaBase = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.36, 0.78), sofaMat)
  sofaBase.position.set(-0.1, 0.24, -0.88)
  sofaBase.castShadow = true
  sofaBase.receiveShadow = true
  group.add(sofaBase)

  const sofaBack = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.56, 0.22), sofaMat)
  sofaBack.position.set(-0.1, 0.62, -1.16)
  sofaBack.castShadow = true
  group.add(sofaBack)

  for (const ax of [-1.18, 0.98]) {
    const armRest = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.48, 0.78), sofaMat)
    armRest.position.set(ax, 0.44, -0.88)
    armRest.castShadow = true
    group.add(armRest)
  }

  // Throw Pillows
  const pillowLeft = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.32, 0.12), pillowMatA)
  pillowLeft.position.set(-0.92, 0.55, -0.98)
  pillowLeft.rotation.z = 0.18
  pillowLeft.rotation.x = -0.2
  group.add(pillowLeft)

  const pillowRight = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.32, 0.12), pillowMatB)
  pillowRight.position.set(0.72, 0.55, -0.98)
  pillowRight.rotation.z = -0.18
  pillowRight.rotation.x = -0.2
  group.add(pillowRight)

  // 4. Low Walnut Coffee Table with Tea Service & Snacks (at z = -0.22)
  const tableTop = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.045, 0.52), walnutMat)
  tableTop.position.set(-0.1, 0.38, -0.22)
  tableTop.castShadow = true
  tableTop.receiveShadow = true
  group.add(tableTop)

  for (const lx of [-0.58, 0.38]) {
    for (const lz of [-0.42, -0.02]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.014, 0.38, 10), walnutMat)
      leg.position.set(lx, 0.19, lz)
      group.add(leg)
    }
  }

  // Ceramic Teapot & Teacups
  const teapot = new THREE.Mesh(
    new THREE.SphereGeometry(0.075, 20, 16),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.2 })
  )
  teapot.scale.set(1.1, 0.85, 1.1)
  teapot.position.set(-0.22, 0.455, -0.22)
  teapot.castShadow = true
  group.add(teapot)

  for (let c = 0; c < 3; c++) {
    const cup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.026, 0.055, 16),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.2 })
    )
    cup.position.set(-0.02 + c * 0.14, 0.43, -0.18 + (c % 2) * 0.06)
    group.add(cup)
  }

  // 5. Tall Potted Indoor Plant (far left corner) & Warm Floor Lamp
  const pot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.13, 0.34, 20),
    new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.7 })
  )
  pot.position.set(-1.85, 0.17, -1.1)
  pot.castShadow = true
  group.add(pot)

  const foliageMat = new THREE.MeshStandardMaterial({ color: 0x166534, roughness: 0.65 })
  for (let f = 0; f < 5; f++) {
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 14), foliageMat)
    leaf.scale.set(1.1, 0.75, 1.1)
    leaf.position.set(
      -1.85 + Math.cos(f * 1.3) * 0.12,
      0.52 + f * 0.14,
      -1.1 + Math.sin(f * 1.3) * 0.12
    )
    leaf.castShadow = true
    group.add(leaf)
  }

  const lampPole = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 1.75, 12), brassMat)
  lampPole.position.set(-1.65, 0.875, -0.65)
  group.add(lampPole)

  const lampShade = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.24, 0.32, 24, 1, true),
    new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xfde68a,
      emissiveIntensity: 0.35,
      side: THREE.DoubleSide,
    })
  )
  lampShade.position.set(-1.65, 1.72, -0.65)
  group.add(lampShade)

  return {
    group,
    dispose: () => {
      scene.remove(group)
      group.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh
          m.geometry.dispose()
          if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose())
          else m.material.dispose()
        }
      })
      disposables.forEach((d) => d.dispose())
    },
  }
}