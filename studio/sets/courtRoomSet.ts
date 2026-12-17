import * as THREE from 'three'

export interface EvidenceScreenData {
  header?: string // e.g. "EXHIBIT A — CAM 02"
  title: string // e.g. "BANK STATEMENT"
  lines: string[] // Bullet/row lines shown on screen
  accentHex?: string // e.g. "#ef4444" or "#facc15"
  footer?: string // e.g. "CASE #014  |  03:11 AM"
}

export interface CourtroomSetHandle {
  group: THREE.Group
  gavelPivot: THREE.Group
  updateEvidence: (data: EvidenceScreenData) => void
  dispose: () => void
}

function createCourtFloorTexture(): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  const half = size / 2
  ctx.fillStyle = '#3a322a'
  ctx.fillRect(0, 0, half, half)
  ctx.fillRect(half, half, half, half)

  ctx.fillStyle = '#302822'
  ctx.fillRect(half, 0, half, half)
  ctx.fillRect(0, half, half, half)

  ctx.strokeStyle = '#1f1914'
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

function createWoodPanelTexture(): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = '#4a2e1d'
  ctx.fillRect(0, 0, size, size)

  // Subtle vertical wood grain streaks
  for (let i = 0; i < 90; i++) {
    const x = (i / 90) * size
    ctx.fillStyle = i % 2 === 0 ? 'rgba(35, 18, 10, 0.22)' : 'rgba(98, 62, 38, 0.16)'
    ctx.fillRect(x, 0, 2, size)
  }

  // Raised wainscoting panel frames
  ctx.strokeStyle = '#2d1a0f'
  ctx.lineWidth = 6
  ctx.strokeRect(14, 14, size - 28, size - 28)
  ctx.strokeStyle = '#633f28'
  ctx.lineWidth = 2
  ctx.strokeRect(20, 20, size - 40, size - 40)

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(6, 2)
  return tex
}

function drawEvidenceCanvas(
  canvas: HTMLCanvasElement,
  data: EvidenceScreenData
): void {
  const ctx = canvas.getContext('2d')!
  const w = canvas.width
  const h = canvas.height
  const accent = data.accentHex ?? '#facc15'

  // Dark broadcast monitor background
  ctx.fillStyle = '#0f172a'
  ctx.fillRect(0, 0, w, h)

  // Top header bar
  ctx.fillStyle = accent
  ctx.fillRect(0, 0, w, 52)
  ctx.fillStyle = '#0f172a'
  ctx.font = 'bold 26px monospace'
  ctx.textAlign = 'left'
  ctx.fillText(data.header ?? 'EXHIBIT A — EVIDENCE', 24, 35)

  // Main title
  ctx.fillStyle = '#f8fafc'
  ctx.font = 'bold 34px sans-serif'
  ctx.fillText(data.title, 24, 106)

  // Subtle divider
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(24, 124)
  ctx.lineTo(w - 24, 124)
  ctx.stroke()

  // Evidence lines
  ctx.fillStyle = '#e2e8f0'
  ctx.font = '24px monospace'
  let y = 166
  for (const line of data.lines.slice(0, 6)) {
    ctx.fillText(line, 28, y)
    y += 38
  }

  // Footer
  ctx.fillStyle = '#94a3b8'
  ctx.font = 'bold 18px monospace'
  ctx.fillText(data.footer ?? 'COURT EXHIBIT  |  VERIFIED RECORD', 24, h - 22)
}

/**
 * Builds a warm, wood-paneled courtroom set with:
 * - Raised judge's bench (x = 0, z = -1.15) with chair, mic, nameplate & animated gavelPivot
 * - Dynamic evidence TV screen on the back wall (updateEvidence)
 * - Brass Scales of Justice emblem above the bench
 * - Plaintiff (left) & Defendant (right) podiums angled slightly toward the bench
 * - Right-wall doorway for bailiff/witness entrances
 */
export function buildCourtroomSet(
  scene: THREE.Scene,
  initialEvidence?: EvidenceScreenData
): CourtroomSetHandle {
  const group = new THREE.Group()
  scene.add(group)

  const disposables: Array<{ dispose: () => void }> = []

  const floorTex = createCourtFloorTexture()
  const woodTex = createWoodPanelTexture()
  disposables.push(floorTex, woodTex)

  const evidenceCanvas = document.createElement('canvas')
  evidenceCanvas.width = 640
  evidenceCanvas.height = 420
  drawEvidenceCanvas(
    evidenceCanvas,
    initialEvidence ?? {
      header: 'EXHIBIT A — DOCKET',
      title: 'COURT IN SESSION',
      lines: [
        '• Case: Petty Claims Division',
        '• Presiding: Hon. Judge Grace',
        '• Status: Awaiting Evidence',
      ],
      accentHex: '#f59e0b',
      footer: 'CASE #001  |  LIVE RECORDING',
    }
  )
  const evidenceTex = new THREE.CanvasTexture(evidenceCanvas)
  evidenceTex.colorSpace = THREE.SRGBColorSpace
  disposables.push(evidenceTex)

  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex,
    roughness: 0.42,
    metalness: 0.08,
  })
  const wallWoodMat = new THREE.MeshStandardMaterial({
    map: woodTex,
    roughness: 0.72,
  })
  const benchWoodMat = new THREE.MeshStandardMaterial({
    color: 0x3b2314,
    roughness: 0.45,
    metalness: 0.06,
  })
  const darkWoodMat = new THREE.MeshStandardMaterial({
    color: 0x26160c,
    roughness: 0.52,
  })
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd4af37,
    roughness: 0.24,
    metalness: 0.88,
  })
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.45,
    metalness: 0.7,
  })
  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0x1c1917,
    roughness: 0.58,
  })

  // 1. Floor & Wood-Paneled Walls
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(11, 9.5), floorMat)
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  group.add(floor)

  const backWall = new THREE.Mesh(new THREE.BoxGeometry(9.6, 3.8, 0.16), wallWoodMat)
  backWall.position.set(0.2, 1.9, -2.05)
  backWall.receiveShadow = true
  group.add(backWall)

  const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.8, 7.0), wallWoodMat)
  leftWall.position.set(-3.1, 1.9, 0.4)
  leftWall.receiveShadow = true
  group.add(leftWall)

  // Right Wall with courtroom doorway (x = 3.1, opening z = [-0.45, +0.45])
  const rightWallBack = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.8, 1.6), wallWoodMat)
  rightWallBack.position.set(3.1, 1.9, -1.25)
  rightWallBack.receiveShadow = true
  group.add(rightWallBack)

  const rightWallFront = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.8, 1.8), wallWoodMat)
  rightWallFront.position.set(3.1, 1.9, 1.35)
  rightWallFront.receiveShadow = true
  group.add(rightWallFront)

  const rightWallHeader = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.6, 0.92), wallWoodMat)
  rightWallHeader.position.set(3.1, 3.0, 0)
  group.add(rightWallHeader)

  const doorHeader = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.98), darkWoodMat)
  doorHeader.position.set(3.1, 2.2, 0)
  group.add(doorHeader)
  for (const dz of [-0.48, 0.48]) {
    const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.2, 0.07), darkWoodMat)
    jamb.position.set(3.1, 1.1, dz)
    group.add(jamb)
  }

  // 2. Raised Dais & Judge's Bench (top deck y = 0.24, bench top y = 1.18)
  const dais = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.24, 1.55), darkWoodMat)
  dais.position.set(0, 0.12, -1.22)
  dais.receiveShadow = true
  group.add(dais)

  const benchFront = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.96, 0.14), benchWoodMat)
  benchFront.position.set(0, 0.72, -0.68)
  benchFront.castShadow = true
  benchFront.receiveShadow = true
  group.add(benchFront)

  const benchTop = new THREE.Mesh(new THREE.BoxGeometry(2.48, 0.08, 0.68), darkWoodMat)
  benchTop.position.set(0, 1.2, -0.92)
  benchTop.castShadow = true
  benchTop.receiveShadow = true
  group.add(benchTop)

  for (const sx of [-1.14, 1.14]) {
    const sidePanel = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.96, 0.64), benchWoodMat)
    sidePanel.position.set(sx, 0.72, -0.96)
    sidePanel.castShadow = true
    group.add(sidePanel)
  }

  // Brass nameplate trim on front of bench
  const trimBar = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.035, 0.02), brassMat)
  trimBar.position.set(0, 1.06, -0.6)
  group.add(trimBar)

  const nameplate = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.12, 0.03), brassMat)
  nameplate.position.set(0, 1.26, -0.62)
  group.add(nameplate)

  // Judge's chair behind bench (place sitting judge at y = 0.24 dais height)
  const judgeChairSeat = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.06, 0.52), leatherMat)
  judgeChairSeat.position.set(0, 0.64, -1.42)
  group.add(judgeChairSeat)
  const judgeChairBack = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.68, 0.07), leatherMat)
  judgeChairBack.position.set(0, 1.0, -1.66)
  group.add(judgeChairBack)

  // Bench microphone
  const micBase = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.025, 16), darkMetalMat)
  micBase.position.set(-0.28, 1.252, -0.78)
  group.add(micBase)
  const micStem = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.22, 8), darkMetalMat)
  micStem.position.set(-0.28, 1.35, -0.79)
  micStem.rotation.x = 0.22
  group.add(micStem)

  // 3. Gavel & Sound Block (returned gavelPivot rotates on X for gavelSlam)
  const soundBlock = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.032, 20), darkWoodMat)
  soundBlock.position.set(0.46, 1.256, -0.82)
  group.add(soundBlock)

  const gavelPivot = new THREE.Group()
  gavelPivot.position.set(0.58, 1.28, -0.82)
  group.add(gavelPivot)

  const gavelHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.013, 0.22, 12), benchWoodMat)
  gavelHandle.rotation.z = Math.PI / 2
  gavelHandle.position.set(-0.08, 0, 0)
  gavelPivot.add(gavelHandle)

  const gavelHead = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.095, 16), darkWoodMat)
  gavelHead.rotation.x = Math.PI / 2
  gavelHead.position.set(-0.18, 0, 0)
  gavelPivot.add(gavelHead)

  // 4. Brass Scales of Justice Emblem on Back Wall
  const emblemRing = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.022, 10, 32), brassMat)
  emblemRing.position.set(0, 2.55, -1.94)
  group.add(emblemRing)
  const scalePost = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.44, 12), brassMat)
  scalePost.position.set(0, 2.52, -1.93)
  group.add(scalePost)
  const scaleBeam = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.018, 0.02), brassMat)
  scaleBeam.position.set(0, 2.66, -1.93)
  group.add(scaleBeam)
  for (const sx of [-0.19, 0.19]) {
    const pan = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.04, 14), brassMat)
    pan.rotation.x = Math.PI
    pan.position.set(sx, 2.48, -1.93)
    group.add(pan)
  }

  // 5. Dynamic Evidence Screen on Back-Left Wall
  const screenFrame = new THREE.Mesh(new THREE.BoxGeometry(1.72, 1.16, 0.08), darkMetalMat)
  screenFrame.position.set(-1.95, 2.05, -1.95)
  screenFrame.rotation.y = 0.22
  group.add(screenFrame)

  const screenMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.58, 1.04),
    new THREE.MeshBasicMaterial({ map: evidenceTex })
  )
  screenMesh.position.set(0, 0, 0.045)
  screenFrame.add(screenMesh)

  // 6. Plaintiff (left) & Defendant (right) Podiums
  const buildPodium = (x: number, z: number, yaw: number) => {
    const podium = new THREE.Group()
    podium.position.set(x, 0, z)
    podium.rotation.y = yaw
    group.add(podium)

    const base = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.06, 0.52), darkWoodMat)
    base.position.y = 0.03
    base.receiveShadow = true
    podium.add(base)

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.56, 1.02, 0.4), benchWoodMat)
    body.position.y = 0.57
    body.castShadow = true
    body.receiveShadow = true
    podium.add(body)

    const topSlope = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.05, 0.48), darkWoodMat)
    topSlope.position.set(0, 1.1, 0.02)
    topSlope.rotation.x = -0.22
    topSlope.castShadow = true
    podium.add(topSlope)

    const sheet = new THREE.Mesh(
      new THREE.PlaneGeometry(0.22, 0.28),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.9 })
    )
    sheet.position.set(0, 1.132, 0.02)
    sheet.rotation.x = -Math.PI / 2 - 0.22
    podium.add(sheet)
  }

  // Plaintiff podium (left), Defendant podium (right)
  buildPodium(-1.18, 0.55, 0.35)
  buildPodium(1.18, 0.55, -0.35)

  // Overhead warm courtroom light bar
  const overheadFixture = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.08, 0.28), darkMetalMat)
  overheadFixture.position.set(0, 3.2, -0.45)
  group.add(overheadFixture)

  const updateEvidence = (data: EvidenceScreenData) => {
    drawEvidenceCanvas(evidenceCanvas, data)
    evidenceTex.needsUpdate = true
  }

  return {
    group,
    gavelPivot,
    updateEvidence,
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