'use client'
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'

type CamMode = 'Cockpit' | 'Chase' | 'Hood'

interface Point2D {
  x: number
  z: number
}

interface OsmRoad {
  id: number
  name: string
  highway?: string
  points: Point2D[]
}

interface OsmBuilding {
  id: number
  name?: string
  center: Point2D
  w: number
  d: number
  h: number
  points: Point2D[]
}

interface CityData {
  city: string
  centerLat: number
  centerLng: number
  roads: OsmRoad[]
  buildings: OsmBuilding[]
}

interface BoxCollider {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

export default function DrivePage() {
  const mountRef = useRef<HTMLDivElement>(null)
  const speedRef = useRef<HTMLDivElement>(null)
  const streetRef = useRef<HTMLDivElement>(null)
  const [camMode, setCamMode] = useState<CamMode>('Cockpit')
  const [status, setStatus] = useState<string>('Loading Westlands map data...')
  const camModeRef = useRef<CamMode>('Cockpit')

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return

    let cancelled = false
    let raf = 0
    const keys: Record<string, boolean> = {}

    const cycleCamera = () => {
      const order: CamMode[] = ['Cockpit', 'Chase', 'Hood']
      const next = order[(order.indexOf(camModeRef.current) + 1) % order.length]
      camModeRef.current = next
      setCamMode(next)
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault()
      }
      keys[e.code] = true
      keys[e.key.toLowerCase()] = true

      if (e.code === 'KeyC' && !e.repeat) {
        cycleCamera()
      }
    }

    const onKeyUp = (e: KeyboardEvent) => {
      keys[e.code] = false
      keys[e.key.toLowerCase()] = false
    }

    window.addEventListener('keydown', onKeyDown, { passive: false })
    window.addEventListener('keyup', onKeyUp)

    mount.innerHTML = ''

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    renderer.setSize(window.innerWidth, window.innerHeight)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
    renderer.domElement.style.display = 'block'
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    mount.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x88c6ed)
    scene.fog = new THREE.Fog(0x88c6ed, 140, 520)

    const camera = new THREE.PerspectiveCamera(
      72,
      window.innerWidth / window.innerHeight,
      0.08,
      700
    )
    scene.add(camera)

    // Lighting
    scene.add(new THREE.HemisphereLight(0xe0f2fe, 0x4b6344, 0.95))
    const sun = new THREE.DirectionalLight(0xfff7ed, 1.45)
    sun.position.set(160, 260, 120)
    scene.add(sun)

    // Ground Plane covering the whole Westlands bounding box (~4.5km x 4.5km)
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(5500, 5500),
      new THREE.MeshStandardMaterial({ color: 0x4b6b43, roughness: 0.95 })
    )
    ground.rotation.x = -Math.PI / 2
    scene.add(ground)

    // Procedural Facade Textures for Instanced Buildings
    const createBuildingTexture = (baseHex: string, glass: boolean) => {
      const canvas = document.createElement('canvas')
      canvas.width = 128
      canvas.height = 256
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = baseHex
      ctx.fillRect(0, 0, 128, 256)

      const cols = 6
      const rows = 14
      const padX = 5
      const padY = 5
      const winW = (128 - padX * (cols + 1)) / cols
      const winH = (256 - padY * (rows + 1)) / rows

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const lit = Math.random() > 0.74
          ctx.fillStyle = glass
            ? lit
              ? '#fef08a'
              : '#1e3a5f'
            : lit
            ? '#fde68a'
            : '#27303f'
          ctx.fillRect(padX + c * (winW + padX), padY + r * (winH + padY), winW, winH)
        }
      }
      const tex = new THREE.CanvasTexture(canvas)
      tex.wrapS = THREE.RepeatWrapping
      tex.wrapT = THREE.RepeatWrapping
      return tex
    }

    // Procedural Digital Dashboard Canvas
    const dashCanvas = document.createElement('canvas')
    dashCanvas.width = 256
    dashCanvas.height = 128
    const dashCtx = dashCanvas.getContext('2d')!
    const dashTex = new THREE.CanvasTexture(dashCanvas)

    const updateDashDisplay = (kmh: number) => {
      dashCtx.fillStyle = '#070b12'
      dashCtx.fillRect(0, 0, 256, 128)
      dashCtx.strokeStyle = '#1e3a5f'
      dashCtx.lineWidth = 4
      dashCtx.strokeRect(4, 4, 248, 120)

      const ratio = Math.min(1, kmh / 130)
      dashCtx.fillStyle = '#162436'
      dashCtx.fillRect(24, 20, 208, 14)
      dashCtx.fillStyle = ratio > 0.8 ? '#ff4757' : '#2ed573'
      dashCtx.fillRect(24, 20, 208 * ratio, 14)

      dashCtx.fillStyle = '#00e5ff'
      dashCtx.font = 'bold 54px monospace'
      dashCtx.textAlign = 'center'
      dashCtx.fillText(String(Math.round(kmh)).padStart(3, '0'), 128, 92)

      dashCtx.fillStyle = '#94a3b8'
      dashCtx.font = 'bold 14px sans-serif'
      dashCtx.fillText('KM/H   WESTLANDS', 128, 114)
      dashTex.needsUpdate = true
    }
    updateDashDisplay(0)

    // =========================================================
    // PLAYER CAR + FULL COCKPIT INTERIOR
    // =========================================================
    const carGroup = new THREE.Group()
    scene.add(carGroup)

    const paintMat = new THREE.MeshStandardMaterial({
      color: 0x1d4ed8,
      metalness: 0.45,
      roughness: 0.3,
    })
    const interiorMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.85 })
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x3f3f46, roughness: 0.6 })
    const seatMat = new THREE.MeshStandardMaterial({ color: 0x27272a, roughness: 0.9 })
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      transparent: true,
      opacity: 0.14,
      roughness: 0.1,
    })

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.55, 4.3), paintMat)
    chassis.position.y = 0.55
    carGroup.add(chassis)

    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.16, 1.35), paintMat)
    hood.position.set(0, 0.86, 1.38)
    carGroup.add(hood)

    const trunk = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.22, 0.85), paintMat)
    trunk.position.set(0, 0.9, -1.65)
    carGroup.add(trunk)

    for (const side of [-1, 1]) {
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.45, 2.2), paintMat)
      door.position.set(side * 0.89, 0.95, -0.1)
      carGroup.add(door)

      const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.4, 2.0), interiorMat)
      doorPanel.position.set(side * 0.82, 0.95, -0.1)
      carGroup.add(doorPanel)

      const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.68, 0.1), interiorMat)
      aPillar.position.set(side * 0.82, 1.42, 0.62)
      aPillar.rotation.x = -0.45
      carGroup.add(aPillar)

      const cPillar = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.64, 0.14), paintMat)
      cPillar.position.set(side * 0.82, 1.42, -1.05)
      cPillar.rotation.x = 0.42
      carGroup.add(cPillar)
    }

    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.08, 1.55), paintMat)
    roof.position.set(0, 1.72, -0.25)
    carGroup.add(roof)

    const windshield = new THREE.Mesh(new THREE.PlaneGeometry(1.56, 0.72), glassMat)
    windshield.position.set(0, 1.42, 0.62)
    windshield.rotation.x = -0.45
    carGroup.add(windshield)

    const dash = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.34, 0.55), interiorMat)
    dash.position.set(0, 1.02, 0.58)
    carGroup.add(dash)

    const dashHood = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.12, 0.34), trimMat)
    dashHood.position.set(-0.38, 1.22, 0.48)
    carGroup.add(dashHood)

    const clusterScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.46, 0.2),
      new THREE.MeshBasicMaterial({ map: dashTex })
    )
    clusterScreen.position.set(-0.38, 1.16, 0.33)
    clusterScreen.rotation.y = Math.PI
    clusterScreen.rotation.x = 0.2
    carGroup.add(clusterScreen)

    const consoleBox = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.26, 1.4), trimMat)
    consoleBox.position.set(0, 0.88, -0.1)
    carGroup.add(consoleBox)

    const shifter = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.18, 8), interiorMat)
    shifter.position.set(0, 1.08, 0.15)
    carGroup.add(shifter)

    for (const sx of [-0.42, 0.42]) {
      const seatBase = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.14, 0.5), seatMat)
      seatBase.position.set(sx, 0.85, -0.15)
      const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.62, 0.14), seatMat)
      seatBack.position.set(sx, 1.18, -0.38)
      seatBack.rotation.x = -0.15
      carGroup.add(seatBase, seatBack)
    }

    const steeringPivot = new THREE.Group()
    steeringPivot.position.set(-0.38, 1.12, 0.24)
    steeringPivot.rotation.x = -0.38
    carGroup.add(steeringPivot)

    const wheelRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.18, 0.022, 10, 28),
      interiorMat
    )
    const wheelSpoke = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.04, 0.02), trimMat)
    const wheelHub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 12), interiorMat)
    wheelHub.rotation.x = Math.PI / 2
    steeringPivot.add(wheelRim, wheelSpoke, wheelHub)

    const headLightMat = new THREE.MeshBasicMaterial({ color: 0xffffff })
    const tailLightMat = new THREE.MeshBasicMaterial({ color: 0xef4444 })
    for (const lx of [-0.62, 0.62]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.14, 0.06), headLightMat)
      hl.position.set(lx, 0.72, 2.15)
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.06), tailLightMat)
      tl.position.set(lx, 0.76, -2.15)
      carGroup.add(hl, tl)
    }

    const tireMeshes: THREE.Mesh[] = []
    const tireGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.26, 16)
    tireGeo.rotateZ(Math.PI / 2)
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9 })
    const wheelOffsets: [number, number, number][] = [
      [-0.95, 0.36, 1.32],
      [0.95, 0.36, 1.32],
      [-0.95, 0.36, -1.32],
      [0.95, 0.36, -1.32],
    ]
    for (const [wx, wy, wz] of wheelOffsets) {
      const tire = new THREE.Mesh(tireGeo, tireMat)
      tire.position.set(wx, wy, wz)
      carGroup.add(tire)
      tireMeshes.push(tire)
    }

    // Mirrors
    const rearRT = new THREE.WebGLRenderTarget(256, 128)
    const leftRT = new THREE.WebGLRenderTarget(192, 96)
    const rightRT = new THREE.WebGLRenderTarget(192, 96)

    const makeMirror = (
      rt: THREE.WebGLRenderTarget,
      w: number,
      h: number,
      x: number,
      y: number,
      z: number,
      yaw = Math.PI
    ) => {
      const frame = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.03, h + 0.03, 0.03),
        interiorMat
      )
      frame.position.set(x, y, z)
      frame.rotation.y = yaw
      carGroup.add(frame)

      const glass = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ map: rt.texture })
      )
      glass.position.set(x, y, z - 0.018)
      glass.rotation.y = yaw
      carGroup.add(glass)
    }

    makeMirror(rearRT, 0.34, 0.1, 0, 1.58, 0.44, Math.PI)
    makeMirror(leftRT, 0.24, 0.14, -1.02, 1.18, 0.48, Math.PI - 0.25)
    makeMirror(rightRT, 0.24, 0.14, 1.02, 1.18, 0.48, Math.PI + 0.25)

    const rearCam = new THREE.PerspectiveCamera(65, 256 / 128, 0.1, 350)
    const leftCam = new THREE.PerspectiveCamera(65, 2, 0.1, 350)
    const rightCam = new THREE.PerspectiveCamera(65, 2, 0.1, 350)
    scene.add(rearCam, leftCam, rightCam)

    // =========================================================
    // SPATIAL HASH GRID FOR 14,046 BUILDING COLLIDERS
    // =========================================================
    const CELL_SIZE = 40
    const spatialGrid = new Map<string, BoxCollider[]>()

    const getCellKeys = (minX: number, maxX: number, minZ: number, maxZ: number) => {
      const cx0 = Math.floor(minX / CELL_SIZE)
      const cx1 = Math.floor(maxX / CELL_SIZE)
      const cz0 = Math.floor(minZ / CELL_SIZE)
      const cz1 = Math.floor(maxZ / CELL_SIZE)
      const result: string[] = []
      for (let cx = cx0; cx <= cx1; cx++) {
        for (let cz = cz0; cz <= cz1; cz++) {
          result.push(`${cx},${cz}`)
        }
      }
      return result
    }

    const insertCollider = (box: BoxCollider) => {
      for (const key of getCellKeys(box.minX, box.maxX, box.minZ, box.maxZ)) {
        let list = spatialGrid.get(key)
        if (!list) {
          list = []
          spatialGrid.set(key, list)
        }
        list.push(box)
      }
    }

    const carRadius = 1.45
    const resolveBuildingCollisions = (p: THREE.Vector3, currentSpeed: number) => {
      let collided = false
      const keysToCheck = getCellKeys(
        p.x - carRadius,
        p.x + carRadius,
        p.z - carRadius,
        p.z + carRadius
      )
      const checked = new Set<BoxCollider>()

      for (const key of keysToCheck) {
        const list = spatialGrid.get(key)
        if (!list) continue
        for (const b of list) {
          if (checked.has(b)) continue
          checked.add(b)

          const closestX = Math.max(b.minX, Math.min(p.x, b.maxX))
          const closestZ = Math.max(b.minZ, Math.min(p.z, b.maxZ))
          const dx = p.x - closestX
          const dz = p.z - closestZ
          const distSq = dx * dx + dz * dz

          if (distSq < carRadius * carRadius) {
            collided = true
            const dist = Math.sqrt(distSq)
            if (dist > 0.0001) {
              const overlap = carRadius - dist
              p.x += (dx / dist) * overlap
              p.z += (dz / dist) * overlap
            } else {
              p.z -= carRadius
            }
          }
        }
      }
      return collided ? currentSpeed * 0.35 : currentSpeed
    }

    // =========================================================
    // AI TRAFFIC ALONG REAL WESTLANDS OSM ROADS
    // =========================================================
    type AICar = {
      mesh: THREE.Group
      road: OsmRoad
      segIdx: number
      segT: number
      speed: number
      laneOffset: number
      pos: THREE.Vector3
    }
    const aiCars: AICar[] = []

    const getRoadWidth = (hw?: string) => {
      switch (hw) {
        case 'motorway':
        case 'trunk':
          return 13
        case 'primary':
          return 11
        case 'secondary':
          return 9.5
        case 'tertiary':
          return 8
        case 'residential':
        case 'unclassified':
          return 6.5
        default:
          return 5
      }
    }

    // Simulation State
    let speed = 0
    let heading = 0
    let steering = 0
    let lastDashUpdate = 0
    let lastStreetCheck = 0
    const pos = new THREE.Vector3(0, 0.14, 0)
    let drivableRoads: OsmRoad[] = []

    // =========================================================
    // LOAD & INSTANCED-BATCH /tiles/westlands.json
    // =========================================================
    const loadCity = async () => {
      try {
        const res = await fetch('/tiles/westlands.json')
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const data: CityData = await res.json()
        if (cancelled) return

        // 1. Batch All Road Segments into InstancedMeshes
        interface RoadSeg {
          midX: number
          midZ: number
          len: number
          width: number
          angle: number
          isMajor: boolean
        }
        const segments: RoadSeg[] = []

        for (const road of data.roads) {
          const width = getRoadWidth(road.highway)
          const isMajor = ['motorway', 'trunk', 'primary', 'secondary'].includes(
            road.highway || ''
          )
          for (let i = 0; i < road.points.length - 1; i++) {
            const p1 = road.points[i]
            const p2 = road.points[i + 1]
            const dx = p2.x - p1.x
            const dz = p2.z - p1.z
            const len = Math.hypot(dx, dz)
            if (len < 0.5) continue
            segments.push({
              midX: (p1.x + p2.x) / 2,
              midZ: (p1.z + p2.z) / 2,
              len,
              width,
              angle: Math.atan2(dx, dz),
              isMajor,
            })
          }
        }

        const unitBox = new THREE.BoxGeometry(1, 1, 1)
        const sidewalkMesh = new THREE.InstancedMesh(
          unitBox,
          new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.9 }),
          segments.length
        )
        const asphaltMesh = new THREE.InstancedMesh(
          unitBox,
          new THREE.MeshStandardMaterial({ color: 0x26282c, roughness: 0.85 }),
          segments.length
        )

        const majorSegments = segments.filter((s) => s.isMajor && s.len > 4)
        const stripeMesh = new THREE.InstancedMesh(
          unitBox,
          new THREE.MeshBasicMaterial({ color: 0xf6c90e }),
          majorSegments.length
        )

        const dummy = new THREE.Object3D()
        segments.forEach((seg, idx) => {
          // Sidewalk curb
          dummy.position.set(seg.midX, 0.06, seg.midZ)
          dummy.rotation.set(0, seg.angle, 0)
          dummy.scale.set(seg.width + 2.4, 0.12, seg.len + seg.width * 0.6)
          dummy.updateMatrix()
          sidewalkMesh.setMatrixAt(idx, dummy.matrix)

          // Asphalt surface
          dummy.position.set(seg.midX, 0.09, seg.midZ)
          dummy.scale.set(seg.width, 0.16, seg.len + seg.width * 0.45)
          dummy.updateMatrix()
          asphaltMesh.setMatrixAt(idx, dummy.matrix)
        })

        majorSegments.forEach((seg, idx) => {
          dummy.position.set(seg.midX, 0.175, seg.midZ)
          dummy.rotation.set(0, seg.angle, 0)
          dummy.scale.set(0.22, 0.02, seg.len * 0.7)
          dummy.updateMatrix()
          stripeMesh.setMatrixAt(idx, dummy.matrix)
        })

        sidewalkMesh.instanceMatrix.needsUpdate = true
        asphaltMesh.instanceMatrix.needsUpdate = true
        stripeMesh.instanceMatrix.needsUpdate = true
        scene.add(sidewalkMesh, asphaltMesh, stripeMesh)

        // 2. Batch All 14,046 Buildings into 4 Styled InstancedMeshes + Spatial Colliders
        const styles = [
          { color: '#3b5978', glass: true },
          { color: '#d6c7b2', glass: false },
          { color: '#2b4459', glass: true },
          { color: '#cbd5e1', glass: false },
        ]
        const buckets: OsmBuilding[][] = [[], [], [], []]

        data.buildings.forEach((b, idx) => {
          // Glass towers for taller structures, concrete/plaster for low-rise
          const styleIdx = b.h >= 18 ? (idx % 2 === 0 ? 0 : 2) : idx % 2 === 0 ? 1 : 3
          buckets[styleIdx].push(b)

          insertCollider({
            minX: b.center.x - b.w / 2,
            maxX: b.center.x + b.w / 2,
            minZ: b.center.z - b.d / 2,
            maxZ: b.center.z + b.d / 2,
          })
        })

        buckets.forEach((list, sIdx) => {
          if (list.length === 0) return
          const st = styles[sIdx]
          const tex = createBuildingTexture(st.color, st.glass)
          tex.repeat.set(2, 3)

          const wallMat = new THREE.MeshStandardMaterial({
            map: tex,
            roughness: st.glass ? 0.25 : 0.85,
            metalness: st.glass ? 0.45 : 0.05,
          })
          const roofMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.9 })

          const inst = new THREE.InstancedMesh(
            unitBox,
            [wallMat, wallMat, roofMat, roofMat, wallMat, wallMat],
            list.length
          )

          list.forEach((b, i) => {
            // Compute dominant wall orientation from first footprint edge if available
            let rotY = 0
            if (b.points && b.points.length >= 2) {
              const dx = b.points[1].x - b.points[0].x
              const dz = b.points[1].z - b.points[0].z
              if (Math.hypot(dx, dz) > 2) {
                rotY = Math.atan2(dx, dz)
              }
            }
            dummy.position.set(b.center.x, b.h / 2, b.center.z)
            dummy.rotation.set(0, rotY, 0)
            dummy.scale.set(b.w, b.h, b.d)
            dummy.updateMatrix()
            inst.setMatrixAt(i, dummy.matrix)
          })

          inst.instanceMatrix.needsUpdate = true
          scene.add(inst)
        })

        // 3. Pick Spawn Road Closest to Westlands Center (0, 0)
        drivableRoads = data.roads.filter(
          (r) =>
            r.points.length >= 2 &&
            ['primary', 'secondary', 'tertiary', 'trunk', 'residential'].includes(
              r.highway || ''
            )
        )

        let bestRoad: OsmRoad | null = null
        let bestDist = Infinity
        for (const r of drivableRoads) {
          const p0 = r.points[0]
          const dist = Math.hypot(p0.x, p0.z)
          if (dist < bestDist) {
            bestDist = dist
            bestRoad = r
          }
        }

        if (bestRoad && bestRoad.points.length >= 2) {
          const p0 = bestRoad.points[0]
          const p1 = bestRoad.points[1]
          pos.set(p0.x, 0.16, p0.z)
          heading = Math.atan2(p1.x - p0.x, p1.z - p0.z)
          if (streetRef.current) {
            streetRef.current.textContent = bestRoad.name || 'Westlands Road'
          }
        }

        // 4. Spawn 28 AI Traffic Cars on Real Westlands Roads
        const aiColors = [0xdc2626, 0xf8fafc, 0x334155, 0xf59e0b, 0x059669, 0x7c3aed]
        const longRoads = drivableRoads.filter((r) => r.points.length >= 4)
        const pool = longRoads.length > 0 ? longRoads : drivableRoads

        for (let i = 0; i < Math.min(28, pool.length); i++) {
          const road = pool[(i * 7) % pool.length]
          const g = new THREE.Group()
          const b2 = new THREE.Mesh(
            new THREE.BoxGeometry(1.85, 0.65, 4.1),
            new THREE.MeshStandardMaterial({
              color: aiColors[i % aiColors.length],
              metalness: 0.35,
              roughness: 0.4,
            })
          )
          b2.position.y = 0.58

          const c2 = new THREE.Mesh(
            new THREE.BoxGeometry(1.62, 0.56, 2.05),
            new THREE.MeshStandardMaterial({ color: 0x1e293b })
          )
          c2.position.set(0, 1.15, -0.15)
          g.add(b2, c2)

          for (const [wx, wy, wz] of wheelOffsets) {
            const tMesh = new THREE.Mesh(tireGeo, tireMat)
            tMesh.position.set(wx * 0.96, wy, wz * 0.95)
            g.add(tMesh)
          }

          scene.add(g)
          aiCars.push({
            mesh: g,
            road,
            segIdx: 0,
            segT: 0,
            speed: 7 + (i % 5) * 2.2,
            laneOffset: i % 2 === 0 ? -2.1 : 2.1,
            pos: new THREE.Vector3(road.points[0].x, 0.16, road.points[0].z),
          })
        }

        setStatus(`Westlands Live · ${data.roads.length} roads · ${data.buildings.length} buildings`)
      } catch (err) {
        console.error('Failed to load westlands.json:', err)
        setStatus('Could not load /tiles/westlands.json')
      }
    }

    loadCity()

    // =========================================================
    // SIMULATION LOOP
    // =========================================================
    let lastTime = performance.now()

    const animate = (now: number) => {
      if (cancelled) return
      raf = requestAnimationFrame(animate)

      const dt = Math.min((now - lastTime) / 1000, 0.05)
      lastTime = now

      const steerLeft = keys['KeyA'] || keys['ArrowLeft'] || keys['a']
      const steerRight = keys['KeyD'] || keys['ArrowRight'] || keys['d']
      const gas = keys['KeyW'] || keys['ArrowUp'] || keys['w']
      const brake = keys['KeyS'] || keys['ArrowDown'] || keys['s']
      const handbrake = keys['Space'] || keys[' ']

      const targetSteer = steerLeft ? 0.55 : steerRight ? -0.55 : 0
      steering += (targetSteer - steering) * Math.min(1, dt * 8)

      if (gas) speed += 14 * dt
      if (brake) speed -= 19 * dt
      if (handbrake) speed *= Math.pow(0.06, dt)

      speed -= speed * 0.4 * dt
      if (Math.abs(speed) < 0.02 && !gas && !brake) speed = 0
      speed = Math.max(-10, Math.min(38, speed))

      heading += steering * speed * dt * 0.05
      pos.x += Math.sin(heading) * speed * dt
      pos.z += Math.cos(heading) * speed * dt

      // Solid Spatial-Grid Building Collisions
      speed = resolveBuildingCollisions(pos, speed)

      // Update AI Cars on Real OSM Ways + Player <-> AI Collisions
      for (const ai of aiCars) {
        const pts = ai.road.points
        if (pts.length < 2) continue

        const pA = pts[ai.segIdx]
        const pB = pts[ai.segIdx + 1]
        const dx = pB.x - pA.x
        const dz = pB.z - pA.z
        const segLen = Math.hypot(dx, dz) || 1

        ai.segT += (ai.speed * dt) / segLen
        if (ai.segT >= 1) {
          ai.segT = 0
          ai.segIdx++
          if (ai.segIdx >= pts.length - 1) {
            ai.segIdx = 0
          }
        }

        const curA = pts[ai.segIdx]
        const curB = pts[ai.segIdx + 1]
        const sdx = curB.x - curA.x
        const sdz = curB.z - curA.z
        const sLen = Math.hypot(sdx, sdz) || 1
        const nx = -sdz / sLen
        const nz = sdx / sLen

        ai.pos.set(
          curA.x + sdx * ai.segT + nx * ai.laneOffset,
          0.16,
          curA.z + sdz * ai.segT + nz * ai.laneOffset
        )

        // Solid Player <-> AI Car Separation
        const cdx = pos.x - ai.pos.x
        const cdz = pos.z - ai.pos.z
        const minCarDist = 2.6
        const dSq = cdx * cdx + cdz * cdz
        if (dSq < minCarDist * minCarDist) {
          const dist = Math.sqrt(dSq) || 0.001
          const overlap = minCarDist - dist
          pos.x += (cdx / dist) * (overlap * 0.75)
          pos.z += (cdz / dist) * (overlap * 0.75)
          ai.pos.x -= (cdx / dist) * (overlap * 0.25)
          ai.pos.z -= (cdz / dist) * (overlap * 0.25)
          speed *= 0.45
        }

        ai.mesh.position.copy(ai.pos)
        ai.mesh.rotation.y = Math.atan2(sdx, sdz)
      }

      // Apply Player Car Transform
      carGroup.position.copy(pos)
      carGroup.rotation.y = heading
      steeringPivot.rotation.z = -steering * 2.1

      for (const tire of tireMeshes) {
        tire.rotation.x += (speed * dt) / 0.36
      }

      // Camera Modes
      const forward = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading))
      const right = new THREE.Vector3(Math.cos(heading), 0, -Math.sin(heading))

      if (camModeRef.current === 'Cockpit') {
        const eyePos = pos
          .clone()
          .add(new THREE.Vector3(0, 1.36, 0))
          .add(right.clone().multiplyScalar(-0.38))
          .add(forward.clone().multiplyScalar(-0.08))
        camera.position.copy(eyePos)
        camera.lookAt(
          eyePos
            .clone()
            .add(forward.clone().multiplyScalar(22))
            .add(new THREE.Vector3(0, -0.06, 0))
        )
      } else if (camModeRef.current === 'Hood') {
        const hoodCamPos = pos
          .clone()
          .add(new THREE.Vector3(0, 1.25, 0))
          .add(forward.clone().multiplyScalar(0.85))
        camera.position.copy(hoodCamPos)
        camera.lookAt(hoodCamPos.clone().add(forward.clone().multiplyScalar(24)))
      } else {
        camera.position
          .copy(pos)
          .add(new THREE.Vector3(0, 3.8, 0))
          .add(forward.clone().multiplyScalar(-8.5))
        camera.lookAt(pos.clone().add(new THREE.Vector3(0, 1.1, 0)))
      }

      // Mirrors
      const setMirrorCam = (
        cam: THREE.PerspectiveCamera,
        offset: THREE.Vector3,
        yaw: number
      ) => {
        cam.position.copy(pos).add(offset)
        cam.rotation.set(0, heading + yaw, 0, 'YXZ')
      }

      setMirrorCam(rearCam, new THREE.Vector3(0, 1.56, 0), Math.PI)
      setMirrorCam(
        leftCam,
        right.clone().multiplyScalar(-1.05).add(new THREE.Vector3(0, 1.2, 0)),
        Math.PI + 0.35
      )
      setMirrorCam(
        rightCam,
        right.clone().multiplyScalar(1.05).add(new THREE.Vector3(0, 1.2, 0)),
        Math.PI - 0.35
      )

      renderer.setRenderTarget(rearRT)
      renderer.render(scene, rearCam)
      renderer.setRenderTarget(leftRT)
      renderer.render(scene, leftCam)
      renderer.setRenderTarget(rightRT)
      renderer.render(scene, rightCam)
      renderer.setRenderTarget(null)
      renderer.render(scene, camera)

      const kmh = Math.round(Math.abs(speed * 3.6))
      if (speedRef.current) {
        speedRef.current.textContent = String(kmh)
      }
      if (now - lastDashUpdate > 80) {
        updateDashDisplay(kmh)
        lastDashUpdate = now
      }

      // Periodically detect nearest named Westlands street
      if (now - lastStreetCheck > 900 && drivableRoads.length > 0 && streetRef.current) {
        lastStreetCheck = now
        let nearestName = ''
        let nearestDist = 45
        for (const r of drivableRoads) {
          if (!r.name) continue
          const p0 = r.points[0]
          const d = Math.hypot(p0.x - pos.x, p0.z - pos.z)
          if (d < nearestDist) {
            nearestDist = d
            nearestName = r.name
          }
        }
        if (nearestName) {
          streetRef.current.textContent = nearestName
        }
      }
    }

    raf = requestAnimationFrame(animate)

    const onResize = () => {
      camera.aspect = window.innerWidth / window.innerHeight
      camera.updateProjectionMatrix()
      renderer.setSize(window.innerWidth, window.innerHeight)
    }
    window.addEventListener('resize', onResize)

    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('resize', onResize)
      rearRT.dispose()
      leftRT.dispose()
      rightRT.dispose()
      dashTex.dispose()
      renderer.dispose()
      mount.innerHTML = ''
    }
  }, [])

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        width: '100vw',
        height: '100dvh',
        background: '#000',
        overflow: 'hidden',
      }}
    >
      <div ref={mountRef} style={{ width: '100%', height: '100%' }} />

      {/* Top-Left HUD */}
      <div
        style={{
          position: 'absolute',
          top: 16,
          left: 16,
          color: 'white',
          background: 'rgba(10, 15, 25, 0.76)',
          backdropFilter: 'blur(6px)',
          padding: '12px 16px',
          borderRadius: 12,
          border: '1px solid rgba(255,255,255,0.12)',
          fontFamily: 'sans-serif',
        }}
      >
        <div style={{ fontWeight: 700, fontSize: 15 }}>
          <span ref={streetRef}>Westlands, Nairobi</span>
        </div>
        <div style={{ fontSize: 12, color: '#38bdf8', marginTop: 2 }}>{status}</div>
        <div style={{ fontSize: 13, color: '#cbd5e1', marginTop: 6 }}>
          <b>W/S</b> Gas & Brake · <b>A/D</b> Steer · <b>Space</b> Handbrake · <b>C</b> Camera:{' '}
          <span style={{ color: '#facc15', fontWeight: 700 }}>{camMode}</span>
        </div>
      </div>

      {/* Bottom-Right Digital Speedometer */}
      <div
        style={{
          position: 'absolute',
          bottom: 20,
          right: 20,
          color: 'white',
          background: 'rgba(10, 15, 25, 0.8)',
          backdropFilter: 'blur(6px)',
          padding: '12px 18px',
          borderRadius: 14,
          border: '1px solid rgba(255,255,255,0.12)',
          fontFamily: 'sans-serif',
          textAlign: 'right',
        }}
      >
        <div style={{ fontSize: 32, fontWeight: 800, lineHeight: 1 }}>
          <span ref={speedRef}>0</span> <span style={{ fontSize: 14, color: '#94a3b8' }}>km/h</span>
        </div>
      </div>
    </div>
  )
}