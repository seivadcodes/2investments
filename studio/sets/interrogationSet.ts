import * as THREE from 'three'

export interface InterrogationSetHandle {
  group: THREE.Group
  dispose: () => void
}

function createLinoleumFloorTexture(): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  const half = size / 2
  ctx.fillStyle = '#333b48'
  ctx.fillRect(0, 0, half, half)
  ctx.fillRect(half, half, half, half)

  ctx.fillStyle = '#2b323e'
  ctx.fillRect(half, 0, half, half)
  ctx.fillRect(0, half, half, half)

  ctx.strokeStyle = '#1f252e'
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
  tex.repeat.set(8, 8)
  return tex
}

function createConcreteWallTexture(): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = '#475261'
  ctx.fillRect(0, 0, size, size)

  // Subtle cinderblock lines
  ctx.strokeStyle = 'rgba(30, 38, 48, 0.45)'
  ctx.lineWidth = 2
  const rowH = 32
  for (let y = 0; y < size; y += rowH) {
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(size, y)
    ctx.stroke()
    const offset = (y / rowH) % 2 === 0 ? 0 : 32
    for (let x = offset; x < size; x += 64) {
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x, y + rowH)
      ctx.stroke()
    }
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(4, 2)
  return tex
}

function createEvidencePhotoTexture(): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  // Grainy CCTV freeze-frame aesthetic
  ctx.fillStyle = '#1e293b'
  ctx.fillRect(0, 0, size, size)
  ctx.strokeStyle = '#f8fafc'
  ctx.lineWidth = 10
  ctx.strokeRect(5, 5, size - 10, size - 10)

  // Red jacket silhouette on CCTV photo
  ctx.fillStyle = '#991b1b'
  ctx.fillRect(62, 74, 132, 128)

  // Gold "RICKY" lettering on the back of the jacket
  ctx.fillStyle = '#facc15'
  ctx.font = 'bold 34px sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText('RICKY', 128, 125)

  ctx.font = 'bold 13px monospace'
  ctx.fillText('STRIKE FORCE LANES', 128, 152)

  ctx.fillStyle = '#94a3b8'
  ctx.font = 'bold 16px monospace'
  ctx.fillText('CAM 02  03:11 AM', 128, 42)

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * Builds an American police interrogation room with cinderblock walls, one-way mirror,
 * glowing REC light, center-pedestal steel table with case file & evidence photo,
 * two steel chairs aligned to actor sitting height (y = 0.42), hanging overhead lamp,
 * and an open steel exit doorway in the right wall (x = 2.45).
 */
export function buildInterrogationSet(scene: THREE.Scene): InterrogationSetHandle {
  const group = new THREE.Group()
  scene.add(group)

  const disposables: Array<{ dispose: () => void }> = []

  const floorTex = createLinoleumFloorTexture()
  const wallTex = createConcreteWallTexture()
  const photoTex = createEvidencePhotoTexture()
  disposables.push(floorTex, wallTex, photoTex)

  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex,
    roughness: 0.45,
    metalness: 0.1,
  })
  const wallMat = new THREE.MeshStandardMaterial({
    map: wallTex,
    roughness: 0.9,
  })
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.34,
    metalness: 0.78,
  })
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x262e3a,
    roughness: 0.48,
    metalness: 0.65,
  })
  const mirrorMat = new THREE.MeshPhysicalMaterial({
    color: 0x111c2b,
    roughness: 0.08,
    metalness: 0.85,
    clearcoat: 1.0,
  })
  const folderMat = new THREE.MeshStandardMaterial({
    color: 0xd6b47c,
    roughness: 0.82,
  })

  // 1. Floor & Concrete Walls
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(10, 9), floorMat)
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  group.add(floor)

  const backWall = new THREE.Mesh(new THREE.BoxGeometry(8.8, 3.4, 0.16), wallMat)
  backWall.position.set(0.2, 1.7, -1.75)
  backWall.receiveShadow = true
  group.add(backWall)

  const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.4, 6.5), wallMat)
  leftWall.position.set(-2.65, 1.7, 0.2)
  leftWall.receiveShadow = true
  group.add(leftWall)

  // Right Wall with heavy steel interrogation doorway (x = 2.45, opening z = [-0.50, +0.40])
  const rightWallBack = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.4, 1.25), wallMat)
  rightWallBack.position.set(2.45, 1.7, -1.14)
  rightWallBack.receiveShadow = true
  group.add(rightWallBack)

  const rightWallFront = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.4, 1.4), wallMat)
  rightWallFront.position.set(2.45, 1.7, 1.1)
  rightWallFront.receiveShadow = true
  group.add(rightWallFront)

  const rightWallHeader = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.22, 0.92), wallMat)
  rightWallHeader.position.set(2.45, 2.79, -0.05)
  group.add(rightWallHeader)

  // Steel Door Frame & Dark Precinct Corridor behind doorway
  const doorHeader = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.98), darkMetalMat)
  doorHeader.position.set(2.45, 2.18, -0.05)
  group.add(doorHeader)

  for (const dz of [-0.52, 0.42]) {
    const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.2, 0.07), darkMetalMat)
    jamb.position.set(2.45, 1.1, dz)
    group.add(jamb)
  }

  // Heavy steel door swung open slightly into the corridor
  const openDoor = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.12, 0.86), darkMetalMat)
  openDoor.position.set(2.86, 1.06, -0.52)
  openDoor.rotation.y = Math.PI / 2 - 0.12
  group.add(openDoor)

  const corridorBackdrop = new THREE.Mesh(
    new THREE.BoxGeometry(0.1, 2.6, 1.6),
    new THREE.MeshStandardMaterial({ color: 0x0f1520, roughness: 0.95 })
  )
  corridorBackdrop.position.set(3.35, 1.3, -0.05)
  group.add(corridorBackdrop)

  // 2. One-Way Observation Mirror + Glowing Red "REC" Indicator on Back Wall
  const mirrorFrame = new THREE.Mesh(new THREE.BoxGeometry(2.55, 1.18, 0.07), darkMetalMat)
  mirrorFrame.position.set(-0.1, 1.56, -1.66)
  group.add(mirrorFrame)

  const mirrorGlass = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.04), mirrorMat)
  mirrorGlass.position.set(-0.1, 1.56, -1.62)
  group.add(mirrorGlass)

  const recBox = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.09, 0.06), darkMetalMat)
  recBox.position.set(-0.1, 2.32, -1.65)
  group.add(recBox)

  const recLed = new THREE.Mesh(
    new THREE.SphereGeometry(0.022, 12, 12),
    new THREE.MeshBasicMaterial({ color: 0xef4444 })
  )
  recLed.position.set(-0.1, 2.32, -1.61)
  group.add(recLed)

  // 3. Bolted Center-Pedestal Steel Interrogation Table (x = 0, z = -0.35, top y = 0.75)
  const tableTop = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.05, 0.78), steelMat)
  tableTop.position.set(0, 0.725, -0.35)
  tableTop.castShadow = true
  tableTop.receiveShadow = true
  group.add(tableTop)

  const tablePedestal = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.7, 0.28), darkMetalMat)
  tablePedestal.position.set(0, 0.35, -0.35)
  tablePedestal.castShadow = true
  group.add(tablePedestal)

  const tableBasePlate = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.03, 0.48), darkMetalMat)
  tableBasePlate.position.set(0, 0.015, -0.35)
  group.add(tableBasePlate)

  // Handcuff ring bolted to suspect's side of the table
  const cuffRing = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.006, 8, 18), steelMat)
  cuffRing.rotation.x = Math.PI / 2
  cuffRing.position.set(-0.56, 0.755, -0.35)
  group.add(cuffRing)

  // 4. Crime-Comedy Evidence Props on Table: Manila Case File, CCTV Photo, Recorder & Coffee Cup
  const folder = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.014, 0.32), folderMat)
  folder.position.set(0.18, 0.757, -0.36)
  folder.rotation.y = 0.22
  folder.castShadow = true
  group.add(folder)

  const evidencePhoto = new THREE.Mesh(
    new THREE.PlaneGeometry(0.2, 0.2),
    new THREE.MeshStandardMaterial({ map: photoTex, roughness: 0.35 })
  )
  evidencePhoto.rotation.x = -Math.PI / 2
  evidencePhoto.rotation.z = -0.18
  evidencePhoto.position.set(-0.14, 0.755, -0.32)
  group.add(evidencePhoto)

  const recorderBody = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.026, 0.14), darkMetalMat)
  recorderBody.position.set(0.04, 0.763, -0.58)
  recorderBody.rotation.y = -0.15
  group.add(recorderBody)

  const recorderLed = new THREE.Mesh(
    new THREE.SphereGeometry(0.007, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xef4444 })
  )
  recorderLed.position.set(0.04, 0.778, -0.54)
  group.add(recorderLed)

  const paperCup = new THREE.Mesh(
    new THREE.CylinderGeometry(0.038, 0.028, 0.105, 18),
    new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.75 })
  )
  paperCup.position.set(0.46, 0.802, -0.22)
  paperCup.castShadow = true
  group.add(paperCup)

  // 5. Two Steel Interrogation Chairs aligned to sitting height (seat top y = 0.42)
  const buildSteelChair = (x: number, z: number, yaw: number) => {
    const chair = new THREE.Group()
    chair.position.set(x, 0, z)
    chair.rotation.y = yaw
    group.add(chair)

    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.04, 0.44), darkMetalMat)
    seat.position.set(0, 0.4, 0)
    seat.castShadow = true
    seat.receiveShadow = true
    chair.add(seat)

    const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.42, 0.035), darkMetalMat)
    backrest.position.set(0, 0.68, -0.22)
    backrest.castShadow = true
    chair.add(backrest)

    for (const lx of [-0.19, 0.19]) {
      for (const lz of [-0.19, 0.19]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.4, 10), steelMat)
        leg.position.set(lx, 0.2, lz)
        chair.add(leg)
      }
      // Backrest support posts
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.48, 10), steelMat)
      post.position.set(lx, 0.62, -0.21)
      chair.add(post)
    }
  }

  // Ricky's chair (left) & Detective Miller's chair (right)
  buildSteelChair(-1.04, -0.36, 1.12)
  buildSteelChair(1.04, -0.36, -1.12)

  // 6. Hanging Overhead Interrogation Lamp
  const lampCord = new THREE.Mesh(
    new THREE.CylinderGeometry(0.008, 0.008, 1.1, 8),
    new THREE.MeshBasicMaterial({ color: 0x0f172a })
  )
  lampCord.position.set(0, 2.75, -0.35)
  group.add(lampCord)

  const lampShade = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.18, 24, 1, true), darkMetalMat)
  lampShade.position.set(0, 2.18, -0.35)
  group.add(lampShade)

  const lampBulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 16, 16),
    new THREE.MeshBasicMaterial({ color: 0xfffbeb })
  )
  lampBulb.position.set(0, 2.13, -0.35)
  group.add(lampBulb)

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