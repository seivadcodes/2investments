import * as THREE from 'three'

export interface KitchenSetHandle {
  group: THREE.Group
  dispose: () => void
}

function createCheckeredTileTexture(): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  const half = size / 2
  ctx.fillStyle = '#e7e2d8'
  ctx.fillRect(0, 0, half, half)
  ctx.fillRect(half, half, half, half)

  ctx.fillStyle = '#cbc3b4'
  ctx.fillRect(half, 0, half, half)
  ctx.fillRect(0, half, half, half)

  ctx.strokeStyle = '#9c9384'
  ctx.lineWidth = 3
  ctx.strokeRect(0, 0, size, size)
  ctx.beginPath()
  ctx.moveTo(half, 0)
  ctx.lineTo(half, size)
  ctx.moveTo(0, half)
  ctx.lineTo(size, half)
  ctx.stroke()

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(9, 9)
  return tex
}

function createMarbleTexture(): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = '#f8fafc'
  ctx.fillRect(0, 0, size, size)

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)'
  ctx.lineWidth = 2
  for (let i = 0; i < 14; i++) {
    ctx.beginPath()
    ctx.moveTo(0, (i * 23) % size)
    ctx.bezierCurveTo(size * 0.35, (i * 41) % size, size * 0.65, (i * 17) % size, size, (i * 37) % size)
    ctx.stroke()
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * Builds a complete, sunlit 3D kitchen set with tiled floor, back wall, window,
 * cabinets, stainless refrigerator, stove & range hood, center island with barstools,
 * pendant lamps, coffee mugs, and a half-eaten chocolate cake on a stand.
 */
export function buildKitchenSet(scene: THREE.Scene): KitchenSetHandle {
  const group = new THREE.Group()
  scene.add(group)

  const disposables: Array<{ dispose: () => void }> = []

  const tileTex = createCheckeredTileTexture()
  const marbleTex = createMarbleTexture()
  disposables.push(tileTex, marbleTex)

  const floorMat = new THREE.MeshStandardMaterial({
    map: tileTex,
    roughness: 0.35,
    metalness: 0.05,
  })
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0xf1ece1,
    roughness: 0.85,
  })
  const cabinetMat = new THREE.MeshStandardMaterial({
    color: 0x2c4c48, // Deep sage-teal cabinetry
    roughness: 0.55,
    metalness: 0.08,
  })
  const marbleMat = new THREE.MeshStandardMaterial({
    map: marbleTex,
    roughness: 0.2,
    metalness: 0.05,
  })
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.25,
    metalness: 0.85,
  })
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd4af37,
    roughness: 0.28,
    metalness: 0.85,
  })
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x7c4d2b,
    roughness: 0.62,
  })

  // 1. Kitchen Floor & Walls
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), floorMat)
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  group.add(floor)

  const backWall = new THREE.Mesh(new THREE.BoxGeometry(7.6, 3.4, 0.16), wallMat)
  backWall.position.set(0, 1.7, -1.75)
  backWall.receiveShadow = true
  group.add(backWall)

  // Sunlit Kitchen Window on right back wall
  const windowFrame = new THREE.Mesh(new THREE.BoxGeometry(1.35, 1.15, 0.08), woodMat)
  windowFrame.position.set(1.25, 1.62, -1.66)
  group.add(windowFrame)

  const windowGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(1.2, 1.0),
    new THREE.MeshBasicMaterial({ color: 0xfffbeb })
  )
  windowGlass.position.set(1.25, 1.62, -1.61)
  group.add(windowGlass)

  // 2. Back Counter, Cabinets, Stove & Stainless Refrigerator
  const backCounterBase = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.88, 0.62), cabinetMat)
  backCounterBase.position.set(0.35, 0.44, -1.36)
  backCounterBase.castShadow = true
  backCounterBase.receiveShadow = true
  group.add(backCounterBase)

  const backCounterTop = new THREE.Mesh(new THREE.BoxGeometry(3.46, 0.05, 0.68), marbleMat)
  backCounterTop.position.set(0.35, 0.9, -1.35)
  backCounterTop.receiveShadow = true
  group.add(backCounterTop)

  // Upper Sage Cabinets (left of window)
  const upperCabinet = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.78, 0.38), cabinetMat)
  upperCabinet.position.set(-0.55, 2.05, -1.48)
  upperCabinet.castShadow = true
  group.add(upperCabinet)

  // Stainless Steel Refrigerator (far left)
  const fridge = new THREE.Mesh(new THREE.BoxGeometry(0.88, 2.05, 0.76), steelMat)
  fridge.position.set(-1.85, 1.025, -1.3)
  fridge.castShadow = true
  fridge.receiveShadow = true
  group.add(fridge)

  for (const hx of [-1.52, -1.52]) {
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.52, 12), brassMat)
    handle.position.set(hx, 1.25, -0.89)
    group.add(handle)
  }

  // Stove & Range Hood (center-left)
  const stoveTop = new THREE.Mesh(
    new THREE.BoxGeometry(0.76, 0.03, 0.56),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.2 })
  )
  stoveTop.position.set(-0.35, 0.935, -1.35)
  group.add(stoveTop)

  const hood = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.45, 4), steelMat)
  hood.rotation.y = Math.PI / 4
  hood.position.set(-0.35, 1.72, -1.38)
  group.add(hood)

  const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.9, 0.24), steelMat)
  chimney.position.set(-0.35, 2.35, -1.45)
  group.add(chimney)

  // 3. Center Kitchen Island (Placed behind the actors at z = -0.58 so full bodies stay visible)
  const islandBase = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.86, 0.58), cabinetMat)
  islandBase.position.set(0, 0.43, -0.58)
  islandBase.castShadow = true
  islandBase.receiveShadow = true
  group.add(islandBase)

  const islandTop = new THREE.Mesh(new THREE.BoxGeometry(2.22, 0.055, 0.68), marbleMat)
  islandTop.position.set(0, 0.885, -0.58)
  islandTop.castShadow = true
  islandTop.receiveShadow = true
  group.add(islandTop)

  // Brass cabinet pulls on island
  for (const px of [-0.65, 0, 0.65]) {
    const pull = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.016, 0.025), brassMat)
    pull.position.set(px, 0.72, -0.28)
    group.add(pull)
  }

  // Two Wooden Barstools tucked by the island ends
  for (const sx of [-1.25, 1.25]) {
    const stoolSeat = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.04, 24), woodMat)
    stoolSeat.position.set(sx, 0.62, -0.58)
    stoolSeat.castShadow = true
    group.add(stoolSeat)

    for (let l = 0; l < 4; l++) {
      const a = (l / 4) * Math.PI * 2 + 0.4
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.012, 0.62, 10), woodMat)
      leg.position.set(sx + Math.cos(a) * 0.11, 0.31, -0.58 + Math.sin(a) * 0.11)
      leg.rotation.z = -Math.cos(a) * 0.08
      leg.rotation.x = Math.sin(a) * 0.08
      group.add(leg)
    }
  }

  // 4. Comedy Props on the Kitchen Island: Cake Stand with Missing Slice + Coffee Mugs
  const cakeStandBase = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.09, 24), marbleMat)
  cakeStandBase.position.set(0.05, 0.955, -0.52)
  group.add(cakeStandBase)

  const cakePlate = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.18, 0.02, 32), marbleMat)
  cakePlate.position.set(0.05, 1.01, -0.52)
  cakePlate.castShadow = true
  group.add(cakePlate)

  // Double-Fudge Chocolate Cake with a big slice missing (thetaLength = 1.65 * Math.PI)
  const cakeMat = new THREE.MeshStandardMaterial({ color: 0x3b1d14, roughness: 0.65 })
  const cakeMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.15, 0.15, 0.11, 32, 1, false, 0.4, Math.PI * 1.65),
    cakeMat
  )
  cakeMesh.position.set(0.05, 1.075, -0.52)
  cakeMesh.castShadow = true
  group.add(cakeMesh)

  // Coffee Mugs for Alex & Maya
  const mugColors = [0x0ea5e9, 0xf43f5e]
  mugColors.forEach((hex, idx) => {
    const mug = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042, 0.038, 0.095, 20),
      new THREE.MeshStandardMaterial({ color: hex, roughness: 0.25 })
    )
    mug.position.set(-0.55 + idx * 1.15, 0.96, -0.5)
    mug.castShadow = true
    group.add(mug)
  })

  // Hanging Brass Pendant Lamps above the Island
  for (const lx of [-0.55, 0.55]) {
    const cord = new THREE.Mesh(
      new THREE.CylinderGeometry(0.006, 0.006, 0.85, 8),
      new THREE.MeshBasicMaterial({ color: 0x1e293b })
    )
    cord.position.set(lx, 2.75, -0.58)
    group.add(cord)

    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.16, 24, 1, true), brassMat)
    shade.position.set(lx, 2.28, -0.58)
    group.add(shade)
  }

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