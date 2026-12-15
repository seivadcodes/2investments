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
    ctx.bezierCurveTo(
      size * 0.35,
      (i * 41) % size,
      size * 0.65,
      (i * 17) % size,
      size,
      (i * 37) % size
    )
    ctx.stroke()
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * Builds the 3D kitchen set with tiled floor, sunlit window, cabinetry, fridge,
 * stove, sink with a towering stack of dirty dishes, kitchen exit doorway on the right,
 * center marble island, half-eaten chocolate cake, and a crumb trail leading to Leo.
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
    color: 0x2c4c48,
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
  const dishMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.18,
  })
  const cakeMat = new THREE.MeshStandardMaterial({
    color: 0x3b1d14,
    roughness: 0.65,
  })

  // 1. Kitchen Floor, Back Wall & Right-Side Exit Doorway
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(9, 8), floorMat)
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  group.add(floor)

  const backWall = new THREE.Mesh(new THREE.BoxGeometry(8.4, 3.4, 0.16), wallMat)
  backWall.position.set(0, 1.7, -1.75)
  backWall.receiveShadow = true
  group.add(backWall)

  // Kitchen Exit Doorway on the right wall (x = 2.35) where Leo tries to escape
  const doorFrameTop = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.9, 1.25), woodMat)
  doorFrameTop.position.set(2.35, 2.75, 0.35)
  group.add(doorFrameTop)

  for (const dz of [-0.25, 0.95]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.3, 0.1), woodMat)
    post.position.set(2.35, 1.15, dz)
    group.add(post)
  }

  // Sunlit Kitchen Window
  const windowFrame = new THREE.Mesh(new THREE.BoxGeometry(1.35, 1.15, 0.08), woodMat)
  windowFrame.position.set(1.25, 1.62, -1.66)
  group.add(windowFrame)

  const windowGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(1.2, 1.0),
    new THREE.MeshBasicMaterial({ color: 0xfffbeb })
  )
  windowGlass.position.set(1.25, 1.62, -1.61)
  group.add(windowGlass)

  // 2. Back Counter, Cabinets, Stove, Sink + Towering Dirty Dishes & Fridge
  const backCounterBase = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.88, 0.62), cabinetMat)
  backCounterBase.position.set(0.35, 0.44, -1.36)
  backCounterBase.castShadow = true
  backCounterBase.receiveShadow = true
  group.add(backCounterBase)

  const backCounterTop = new THREE.Mesh(new THREE.BoxGeometry(3.46, 0.05, 0.68), marbleMat)
  backCounterTop.position.set(0.35, 0.9, -1.35)
  backCounterTop.receiveShadow = true
  group.add(backCounterTop)

  // Sink Basin & Faucet on right side of back counter (x = 1.25)
  const sinkBasin = new THREE.Mesh(
    new THREE.BoxGeometry(0.62, 0.04, 0.44),
    new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.8, roughness: 0.25 })
  )
  sinkBasin.position.set(1.25, 0.915, -1.34)
  group.add(sinkBasin)

  const faucetNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.24, 12), steelMat)
  faucetNeck.position.set(1.25, 1.04, -1.52)
  group.add(faucetNeck)

  // Towering Wobbly Stack of Dirty Dishes next to the sink (comedy payoff!)
  for (let p = 0; p < 9; p++) {
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.11, 0.022, 24), dishMat)
    plate.position.set(
      1.68 + Math.sin(p * 1.4) * 0.012,
      0.94 + p * 0.026,
      -1.32 + Math.cos(p * 1.1) * 0.012
    )
    plate.rotation.z = Math.sin(p * 1.7) * 0.045
    plate.castShadow = true
    group.add(plate)
  }
  const topBowl = new THREE.Mesh(
    new THREE.SphereGeometry(0.1, 20, 12, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5),
    dishMat
  )
  topBowl.position.set(1.69, 1.25, -1.32)
  topBowl.rotation.z = 0.14
  group.add(topBowl)

  // Upper Sage Cabinets
  const upperCabinet = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.78, 0.38), cabinetMat)
  upperCabinet.position.set(-0.55, 2.05, -1.48)
  upperCabinet.castShadow = true
  group.add(upperCabinet)

  // Stainless Steel Refrigerator
  const fridge = new THREE.Mesh(new THREE.BoxGeometry(0.88, 2.05, 0.76), steelMat)
  fridge.position.set(-1.85, 1.025, -1.3)
  fridge.castShadow = true
  fridge.receiveShadow = true
  group.add(fridge)

  const fridgeHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.52, 12), brassMat)
  fridgeHandle.position.set(-1.52, 1.25, -0.89)
  group.add(fridgeHandle)

  // Stove & Range Hood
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

  // 3. Center Kitchen Island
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

  for (const px of [-0.65, 0, 0.65]) {
    const pull = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.016, 0.025), brassMat)
    pull.position.set(px, 0.72, -0.28)
    group.add(pull)
  }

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

  // 4. Cake Stand, Missing-Slice Chocolate Cake, Crumbs Trail & Coffee Mugs
  const cakeStandBase = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.09, 24), marbleMat)
  cakeStandBase.position.set(0.05, 0.955, -0.52)
  group.add(cakeStandBase)

  const cakePlate = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.18, 0.02, 32), marbleMat)
  cakePlate.position.set(0.05, 1.01, -0.52)
  cakePlate.castShadow = true
  group.add(cakePlate)

  const cakeMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.15, 0.15, 0.11, 32, 1, false, 0.4, Math.PI * 1.65),
    cakeMat
  )
  cakeMesh.position.set(0.05, 1.075, -0.52)
  cakeMesh.castShadow = true
  group.add(cakeMesh)

  // Incriminating trail of chocolate cake crumbs on the island & floor leading to Leo!
  const crumbPositions: [number, number, number][] = [
    [0.12, 0.92, -0.34],
    [0.06, 0.92, -0.28],
    [0.08, 0.012, -0.14],
    [0.04, 0.012, 0.02],
    [0.03, 0.012, 0.16],
    [0.02, 0.012, 0.26],
  ]
  crumbPositions.forEach(([cx, cy, cz], idx) => {
    const crumb = new THREE.Mesh(
      new THREE.DodecahedronGeometry(idx % 2 === 0 ? 0.014 : 0.01, 0),
      cakeMat
    )
    crumb.position.set(cx, cy, cz)
    group.add(crumb)
  })

  // Coffee Mugs & Yellow Dish Sponge on Island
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

  const sponge = new THREE.Mesh(
    new THREE.BoxGeometry(0.09, 0.032, 0.055),
    new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.9 })
  )
  sponge.position.set(0.42, 0.93, -0.34)
  sponge.rotation.y = 0.35
  group.add(sponge)

  // Brass Pendant Lamps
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