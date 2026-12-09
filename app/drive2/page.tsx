'use client'
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'

type CamMode = 'Cockpit' | 'Chase' | 'Hood' | 'Drone'

interface Point2D {
  x: number
  z: number
}

interface NairobiRoad {
  id: number
  name: string
  highway: string
  width: number
  points: Point2D[]
}

interface NairobiBuilding {
  id: number
  name: string
  cx: number
  cz: number
  w: number
  d: number
  h: number
  yaw: number
  points?: Point2D[]
}

interface TileData {
  tx: number
  tz: number
  roads: NairobiRoad[]
  buildings: NairobiBuilding[]
}

interface Landmark {
  name: string
  x: number
  z: number
  h: number
  tx: number
  tz: number
}

interface MajorRoad {
  name: string
  highway: string
  points: Point2D[]
}

interface ManifestData {
  city: string
  originLat: number
  originLng: number
  tileSize: number
  tileKeys: string[]
  landmarks: Landmark[]
  majorRoads: MajorRoad[]
}

interface LoadedTile {
  key: string
  group: THREE.Group
  buildings: NairobiBuilding[]
  roads: NairobiRoad[]
  disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[]
}

const QUICK_HUBS = [
  { label: 'Nairobi CBD (KICC)', x: 0, z: 0 },
  { label: 'Westlands', x: -1020, z: -2600 },
  { label: 'Kilimani / Yaya', x: -3150, z: 420 },
  { label: 'Kenyatta University', x: 12150, z: -11850 },
  { label: 'JKIA Airport', x: 12200, z: 3750 },
  { label: 'Karen', x: -12400, z: 5300 },
]

export default function DrivePage() {
  const mountRef = useRef<HTMLDivElement>(null)
  const minimapRef = useRef<HTMLCanvasElement>(null)
  const fullMapRef = useRef<HTMLCanvasElement>(null)
  const speedRef = useRef<HTMLDivElement>(null)
  const streetRef = useRef<HTMLDivElement>(null)
  const altRef = useRef<HTMLDivElement>(null)
  const coordsRef = useRef<HTMLDivElement>(null)

  const [camMode, setCamMode] = useState<CamMode>('Cockpit')
  const [status, setStatus] = useState<string>('Loading Nairobi manifest...')
  const [mapOpen, setMapOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [landmarks, setLandmarks] = useState<Landmark[]>([])

  const camModeRef = useRef<CamMode>('Cockpit')
  const mapOpenRef = useRef(false)
  const teleportFnRef = useRef<(x: number, z: number) => void>(() => {})

  useEffect(() => {
    mapOpenRef.current = mapOpen
  }, [mapOpen])

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return

    let cancelled = false
    let raf = 0
    const keys: Record<string, boolean> = {}

    // Drone Sky Camera State
    const dronePos = new THREE.Vector3(0, 140, 180)
    let droneYaw = Math.PI
    let dronePitch = -0.58
    let droneSpeed = 120
    let isDragging = false
    let prevMouseX = 0
    let prevMouseY = 0

    // Player Car State
    let speed = 0
    let heading = 0
    let steering = 0
    const pos = new THREE.Vector3(0, 0.16, 0)

    // City Streaming State
    let manifest: ManifestData | null = null
    let tileSize = 500
    const validTileSet = new Set<string>()
    const loadedTiles = new Map<string, LoadedTile>()
    const loadingTiles = new Set<string>()
    let lastTileCenterKey = ''

    const cycleCamera = () => {
      const order: CamMode[] = ['Cockpit', 'Chase', 'Hood', 'Drone']
      const next = order[(order.indexOf(camModeRef.current) + 1) % order.length]
      if (next === 'Drone') {
        const backX = Math.sin(heading) * 75
        const backZ = Math.cos(heading) * 75
        dronePos.set(pos.x - backX, 110, pos.z - backZ)
        droneYaw = heading
        dronePitch = -0.62
      }
      camModeRef.current = next
      setCamMode(next)
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (document.activeElement?.tagName === 'INPUT') return

      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault()
      }
      keys[e.code] = true
      keys[e.key.toLowerCase()] = true

      if (e.code === 'KeyC' && !e.repeat) {
        cycleCamera()
      }
      if (e.code === 'KeyM' && !e.repeat) {
        setMapOpen((prev) => !prev)
      }
      if (e.code === 'Escape' && mapOpenRef.current) {
        setMapOpen(false)
      }
    }

    const onKeyUp = (e: KeyboardEvent) => {
      keys[e.code] = false
      keys[e.key.toLowerCase()] = false
    }

    const onMouseDown = (e: MouseEvent) => {
      if (camModeRef.current !== 'Drone' || mapOpenRef.current) return
      isDragging = true
      prevMouseX = e.clientX
      prevMouseY = e.clientY
    }

    const onMouseMove = (e: MouseEvent) => {
      if (!isDragging || camModeRef.current !== 'Drone' || mapOpenRef.current) return
      const dx = e.clientX - prevMouseX
      const dy = e.clientY - prevMouseY
      prevMouseX = e.clientX
      prevMouseY = e.clientY

      droneYaw -= dx * 0.004
      dronePitch = Math.max(
        -Math.PI / 2 + 0.05,
        Math.min(Math.PI / 2 - 0.05, dronePitch - dy * 0.004)
      )
    }

    const onMouseUp = () => {
      isDragging = false
    }

    const onWheel = (e: WheelEvent) => {
      if (camModeRef.current !== 'Drone' || mapOpenRef.current) return
      droneSpeed = Math.max(20, Math.min(650, droneSpeed - e.deltaY * 0.15))
    }

    window.addEventListener('keydown', onKeyDown, { passive: false })
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('mousedown', onMouseDown)
    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
    window.addEventListener('wheel', onWheel, { passive: true })

    mount.innerHTML = ''

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    })
    renderer.setSize(window.innerWidth, window.innerHeight)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
    renderer.domElement.style.display = 'block'
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    mount.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x88c6ed)
    const fog = new THREE.Fog(0x88c6ed, 260, 1450)
    scene.fog = fog

    const camera = new THREE.PerspectiveCamera(
      72,
      window.innerWidth / window.innerHeight,
      0.1,
      4500
    )
    scene.add(camera)

    // Lighting
    scene.add(new THREE.HemisphereLight(0xe0f2fe, 0x4b6344, 0.95))
    const sun = new THREE.DirectionalLight(0xfff7ed, 1.45)
    sun.position.set(220, 340, 180)
    scene.add(sun)

    // Ground Plane covering Greater Nairobi (45 km x 45 km)
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(45000, 45000),
      new THREE.MeshStandardMaterial({ color: 0x4b6b43, roughness: 0.95 })
    )
    ground.rotation.x = -Math.PI / 2
    scene.add(ground)

    // Shared Unit Geometry & Materials
    const unitBox = new THREE.BoxGeometry(1, 1, 1)
    const sidewalkMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.9 })
    const asphaltMat = new THREE.MeshStandardMaterial({ color: 0x26282c, roughness: 0.85 })
    const stripeMat = new THREE.MeshBasicMaterial({ color: 0xf6c90e })
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.9 })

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
      tex.repeat.set(2, 3)
      return tex
    }

    const styleConfigs = [
      { color: '#3b5978', glass: true },
      { color: '#d6c7b2', glass: false },
      { color: '#2b4459', glass: true },
      { color: '#cbd5e1', glass: false },
    ]
    const sharedWallMats = styleConfigs.map(
      (st) =>
        new THREE.MeshStandardMaterial({
          map: createBuildingTexture(st.color, st.glass),
          roughness: st.glass ? 0.25 : 0.85,
          metalness: st.glass ? 0.45 : 0.05,
        })
    )

    // Floating 3D Landmark Name Sign
    const createLabelSprite = (text: string) => {
      const canvas = document.createElement('canvas')
      canvas.width = 512
      canvas.height = 96
      const ctx = canvas.getContext('2d')!

      ctx.fillStyle = 'rgba(10, 15, 28, 0.82)'
      ctx.beginPath()
      ctx.roundRect(16, 14, 480, 68, 18)
      ctx.fill()

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.75)'
      ctx.lineWidth = 3
      ctx.stroke()

      ctx.fillStyle = '#f8fafc'
      ctx.font = 'bold 28px sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      const clipped = text.length > 28 ? text.slice(0, 27) + '…' : text
      ctx.fillText(clipped, 256, 49)

      const tex = new THREE.CanvasTexture(canvas)
      const mat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthTest: true,
      })
      const sprite = new THREE.Sprite(mat)
      sprite.scale.set(26, 4.9, 1)
      return { sprite, tex, mat }
    }

    // =========================================================
    // TILE STREAMER (Loads 7x7 Grid = 3.5km x 3.5km around camera)
    // =========================================================
    const loadTile = async (tx: number, tz: number) => {
      const key = `${tx}_${tz}`
      if (!validTileSet.has(key) || loadedTiles.has(key) || loadingTiles.has(key)) return
      loadingTiles.add(key)

      try {
        const res = await fetch(`/tiles/nairobi/${key}.json?v=2`)
        if (!res.ok) return
        const data: TileData = await res.json()
        if (cancelled) return

        const tileGroup = new THREE.Group()
        const disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[] = []
        const dummy = new THREE.Object3D()

        // 1. Batch Tile Roads (ALL roads get yellow center lines; wide roads get white lane lines)
        interface Seg {
          midX: number
          midZ: number
          len: number
          width: number
          angle: number
          isWide: boolean
        }
        const segs: Seg[] = []

        for (const r of data.roads) {
          const width = r.width || 7
          const isWide = width >= 9
          for (let i = 0; i < r.points.length - 1; i++) {
            const p1 = r.points[i]
            const p2 = r.points[i + 1]
            const dx = p2.x - p1.x
            const dz = p2.z - p1.z
            const len = Math.hypot(dx, dz)
            if (len < 0.3) continue
            segs.push({
              midX: (p1.x + p2.x) / 2,
              midZ: (p1.z + p2.z) / 2,
              len,
              width,
              angle: Math.atan2(dx, dz),
              isWide,
            })
          }
        }

        const whiteDashMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc })
        disposables.push(whiteDashMat)

        if (segs.length > 0) {
          const walkInst = new THREE.InstancedMesh(unitBox, sidewalkMat, segs.length)
          const roadInst = new THREE.InstancedMesh(unitBox, asphaltMat, segs.length)

          const centerSegs = segs.filter((s) => s.len >= 1.2)
          const stripeInst =
            centerSegs.length > 0
              ? new THREE.InstancedMesh(unitBox, stripeMat, centerSegs.length)
              : null

          const wideSegs = segs.filter((s) => s.isWide && s.len >= 3.5)
          const dashInst =
            wideSegs.length > 0
              ? new THREE.InstancedMesh(unitBox, whiteDashMat, wideSegs.length * 2)
              : null

          segs.forEach((s, i) => {
            dummy.position.set(s.midX, 0.05, s.midZ)
            dummy.rotation.set(0, s.angle, 0)
            dummy.scale.set(s.width + 2.2, 0.1, s.len + s.width * 0.55)
            dummy.updateMatrix()
            walkInst.setMatrixAt(i, dummy.matrix)

            dummy.position.set(s.midX, 0.085, s.midZ)
            dummy.scale.set(s.width, 0.15, s.len + s.width * 0.45)
            dummy.updateMatrix()
            roadInst.setMatrixAt(i, dummy.matrix)
          })

          if (stripeInst) {
            centerSegs.forEach((s, i) => {
              dummy.position.set(s.midX, 0.168, s.midZ)
              dummy.rotation.set(0, s.angle, 0)
              dummy.scale.set(0.2, 0.015, Math.max(1.0, s.len * 0.85))
              dummy.updateMatrix()
              stripeInst.setMatrixAt(i, dummy.matrix)
            })
            stripeInst.instanceMatrix.needsUpdate = true
            tileGroup.add(stripeInst)
          }

          if (dashInst) {
            let dIdx = 0
            wideSegs.forEach((s) => {
              const nx = Math.cos(s.angle)
              const nz = -Math.sin(s.angle)
              for (const side of [-1, 1]) {
                const offset = side * (s.width * 0.26)
                dummy.position.set(s.midX + nx * offset, 0.17, s.midZ + nz * offset)
                dummy.rotation.set(0, s.angle, 0)
                dummy.scale.set(0.14, 0.015, s.len * 0.52)
                dummy.updateMatrix()
                dashInst.setMatrixAt(dIdx++, dummy.matrix)
              }
            })
            dashInst.instanceMatrix.needsUpdate = true
            tileGroup.add(dashInst)
          }

          walkInst.instanceMatrix.needsUpdate = true
          roadInst.instanceMatrix.needsUpdate = true
          tileGroup.add(walkInst, roadInst)
        }

        // 2. Batch Tile Buildings with Exact Oriented Yaw + Floating Name Sprites
        const buckets: NairobiBuilding[][] = [[], [], [], []]
        let labelCount = 0

        data.buildings.forEach((b, idx) => {
          const styleIdx = b.h >= 18 ? (idx % 2 === 0 ? 0 : 2) : idx % 2 === 0 ? 1 : 3
          buckets[styleIdx].push(b)

          if (b.name && labelCount < 14) {
            labelCount++
            const { sprite, tex, mat } = createLabelSprite(b.name)
            sprite.position.set(b.cx, b.h + 5.5, b.cz)
            tileGroup.add(sprite)
            disposables.push(tex, mat)
          }
        })

        buckets.forEach((list, sIdx) => {
          if (list.length === 0) return
          const mat = sharedWallMats[sIdx]
          const inst = new THREE.InstancedMesh(
            unitBox,
            [mat, mat, roofMat, roofMat, mat, mat],
            list.length
          )
          list.forEach((b, i) => {
            dummy.position.set(b.cx, b.h / 2, b.cz)
            dummy.rotation.set(0, b.yaw || 0, 0)
            dummy.scale.set(b.w, b.h, b.d)
            dummy.updateMatrix()
            inst.setMatrixAt(i, dummy.matrix)
          })
          inst.instanceMatrix.needsUpdate = true
          tileGroup.add(inst)
        })

        scene.add(tileGroup)
        loadedTiles.set(key, {
          key,
          group: tileGroup,
          buildings: data.buildings,
          roads: data.roads,
          disposables,
        })
      } finally {
        loadingTiles.delete(key)
      }
    }

    const updateStreamingTiles = (centerX: number, centerZ: number, force = false) => {
      const cx = Math.floor(centerX / tileSize)
      const cz = Math.floor(centerZ / tileSize)
      const centerKey = `${cx}_${cz}`
      if (!force && centerKey === lastTileCenterKey) return
      lastTileCenterKey = centerKey

      const radius = camModeRef.current === 'Drone' ? 4 : 3
      const needed = new Set<string>()

      for (let dx = -radius; dx <= radius; dx++) {
        for (let dz = -radius; dz <= radius; dz++) {
          const tx = cx + dx
          const tz = cz + dz
          const key = `${tx}_${tz}`
          needed.add(key)
          if (validTileSet.has(key) && !loadedTiles.has(key)) {
            loadTile(tx, tz)
          }
        }
      }

      for (const [key, tile] of loadedTiles.entries()) {
        if (!needed.has(key)) {
          scene.remove(tile.group)
          for (const d of tile.disposables) d.dispose()
          loadedTiles.delete(key)
        }
      }
    }

    // =========================================================
    // ORIENTED BOUNDING BOX (OBB) COLLISION AGAINST LOADED TILES
    // =========================================================
    const carRadius = 1.45
    const resolveCollisions = (p: THREE.Vector3, currentSpeed: number) => {
      let collided = false
      const cx = Math.floor(p.x / tileSize)
      const cz = Math.floor(p.z / tileSize)

      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const tile = loadedTiles.get(`${cx + dx}_${cz + dz}`)
          if (!tile) continue

          for (const b of tile.buildings) {
            const maxSpan = Math.max(b.w, b.d) * 0.75 + carRadius
            const relX = p.x - b.cx
            const relZ = p.z - b.cz
            if (Math.abs(relX) > maxSpan || Math.abs(relZ) > maxSpan) continue

            const cos = Math.cos(-(b.yaw || 0))
            const sin = Math.sin(-(b.yaw || 0))
            const localX = relX * cos - relZ * sin
            const localZ = relX * sin + relZ * cos

            const halfW = b.w / 2
            const halfD = b.d / 2
            const closestX = Math.max(-halfW, Math.min(localX, halfW))
            const closestZ = Math.max(-halfD, Math.min(localZ, halfD))

            const ldx = localX - closestX
            const ldz = localZ - closestZ
            const distSq = ldx * ldx + ldz * ldz

            if (distSq < carRadius * carRadius) {
              collided = true
              const dist = Math.sqrt(distSq) || 0.001
              const overlap = carRadius - dist
              const pushLocalX = (ldx / dist) * overlap
              const pushLocalZ = (ldz / dist) * overlap

              const wCos = Math.cos(b.yaw || 0)
              const wSin = Math.sin(b.yaw || 0)
              p.x += pushLocalX * wCos - pushLocalZ * wSin
              p.z += pushLocalX * wSin + pushLocalZ * wCos
            }
          }
        }
      }
      return collided ? currentSpeed * 0.35 : currentSpeed
    }

    // =========================================================
    // TELEPORT HELPER (From Map Click or Quick Hub)
    // =========================================================
    const teleportTo = async (targetX: number, targetZ: number) => {
      speed = 0
      steering = 0

      const tx = Math.floor(targetX / tileSize)
      const tz = Math.floor(targetZ / tileSize)
      await loadTile(tx, tz)

      const tile = loadedTiles.get(`${tx}_${tz}`)
      let snapX = targetX
      let snapZ = targetZ

      if (tile && tile.roads.length > 0) {
        let bestDist = Infinity
        for (const r of tile.roads) {
          for (let i = 0; i < r.points.length; i++) {
            const pt = r.points[i]
            const d = Math.hypot(pt.x - targetX, pt.z - targetZ)
            if (d < bestDist) {
              bestDist = d
              snapX = pt.x
              snapZ = pt.z
              if (i < r.points.length - 1) {
                heading = Math.atan2(r.points[i + 1].x - pt.x, r.points[i + 1].z - pt.z)
              }
            }
          }
        }
      }

      pos.set(snapX, 0.16, snapZ)
      if (camModeRef.current === 'Drone') {
        dronePos.set(snapX, 130, snapZ + 90)
        droneYaw = Math.PI
        dronePitch = -0.65
      }
      updateStreamingTiles(snapX, snapZ, true)
      setMapOpen(false)
    }

    teleportFnRef.current = teleportTo

    // =========================================================
    // DIGITAL DASHBOARD + PLAYER CAR + COCKPIT INTERIOR
    // =========================================================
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

      const ratio = Math.min(1, kmh / 140)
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
      dashCtx.fillText('KM/H   NAIROBI', 128, 114)
      dashTex.needsUpdate = true
    }
    updateDashDisplay(0)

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
    // INITIALIZE NAIROBI MANIFEST
    // =========================================================
    const initCity = async () => {
      try {
        const res = await fetch('/tiles/nairobi/manifest.json?v=2')
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        manifest = await res.json()
        if (cancelled || !manifest) return

        tileSize = manifest.tileSize || 500
        for (const k of manifest.tileKeys) validTileSet.add(k)
        setLandmarks(manifest.landmarks || [])

        await teleportTo(0, 0)
        setStatus(
          `Greater Nairobi Live · ${manifest.tileKeys.length} tiles · ${manifest.landmarks.length} landmarks`
        )
      } catch (err) {
        console.error(err)
        setStatus('Failed to load /tiles/nairobi/manifest.json')
      }
    }

    initCity()

    // =========================================================
    // MINIMAP RADAR DRAWER
    // =========================================================
    const drawMinimap = () => {
      const canvas = minimapRef.current
      if (!canvas || !manifest) return
      const ctx = canvas.getContext('2d')
      if (!ctx) return

      const w = canvas.width
      const h = canvas.height
      const cx = w / 2
      const cy = h / 2
      const scale = 0.22

      ctx.clearRect(0, 0, w, h)
      ctx.save()
      ctx.beginPath()
      ctx.arc(cx, cy, cx - 2, 0, Math.PI * 2)
      ctx.clip()

      ctx.fillStyle = 'rgba(10, 16, 28, 0.88)'
      ctx.fillRect(0, 0, w, h)

      const refX = camModeRef.current === 'Drone' ? dronePos.x : pos.x
      const refZ = camModeRef.current === 'Drone' ? dronePos.z : pos.z
      const rot = camModeRef.current === 'Drone' ? droneYaw : heading

      ctx.translate(cx, cy)
      ctx.rotate(rot - Math.PI)

      ctx.fillStyle = 'rgba(148, 163, 184, 0.28)'
      const tx0 = Math.floor(refX / tileSize)
      const tz0 = Math.floor(refZ / tileSize)
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const tile = loadedTiles.get(`${tx0 + dx}_${tz0 + dz}`)
          if (!tile) continue
          for (const b of tile.buildings) {
            const bx = (b.cx - refX) * scale
            const bz = (b.cz - refZ) * scale
            if (Math.abs(bx) > cx || Math.abs(bz) > cy) continue
            ctx.fillRect(bx - (b.w * scale) / 2, bz - (b.d * scale) / 2, b.w * scale, b.d * scale)
          }
        }
      }

      ctx.strokeStyle = '#38bdf8'
      ctx.lineWidth = 2.2
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const tile = loadedTiles.get(`${tx0 + dx}_${tz0 + dz}`)
          if (!tile) continue
          for (const r of tile.roads) {
            if (r.points.length < 2) continue
            ctx.beginPath()
            r.points.forEach((pt, i) => {
              const rx = (pt.x - refX) * scale
              const rz = (pt.z - refZ) * scale
              if (i === 0) ctx.moveTo(rx, rz)
              else ctx.lineTo(rx, rz)
            })
            ctx.stroke()
          }
        }
      }

      ctx.restore()

      ctx.fillStyle = '#facc15'
      ctx.beginPath()
      ctx.moveTo(cx, cy - 8)
      ctx.lineTo(cx + 6, cy + 7)
      ctx.lineTo(cx, cy + 4)
      ctx.lineTo(cx - 6, cy + 7)
      ctx.closePath()
      ctx.fill()
    }

    // =========================================================
    // SIMULATION LOOP
    // =========================================================
    let lastTime = performance.now()
    let lastDashUpdate = 0
    let lastHudUpdate = 0

    const animate = (now: number) => {
      if (cancelled) return
      raf = requestAnimationFrame(animate)

      const dt = Math.min((now - lastTime) / 1000, 0.05)
      lastTime = now

      const isDrone = camModeRef.current === 'Drone'

      if (isDrone) {
        speed *= Math.pow(0.05, dt)
        if (Math.abs(speed) < 0.05) speed = 0

        if (!mapOpenRef.current) {
          const forwardMove =
            (keys['KeyW'] || keys['ArrowUp'] || keys['w'] ? 1 : 0) -
            (keys['KeyS'] || keys['ArrowDown'] || keys['s'] ? 1 : 0)
          const strafeMove =
            (keys['KeyD'] || keys['ArrowRight'] || keys['d'] ? 1 : 0) -
            (keys['KeyA'] || keys['ArrowLeft'] || keys['a'] ? 1 : 0)
          const verticalMove =
            (keys['KeyE'] || keys['Space'] || keys['e'] || keys[' '] ? 1 : 0) -
            (keys['KeyQ'] || keys['ShiftLeft'] || keys['ShiftRight'] || keys['q'] ? 1 : 0)

          const lookDir = new THREE.Vector3(
            Math.sin(droneYaw) * Math.cos(dronePitch),
            Math.sin(dronePitch),
            Math.cos(droneYaw) * Math.cos(dronePitch)
          ).normalize()

          const rightDir = new THREE.Vector3(-Math.cos(droneYaw), 0, Math.sin(droneYaw)).normalize()

          dronePos.addScaledVector(lookDir, forwardMove * droneSpeed * dt)
          dronePos.addScaledVector(rightDir, strafeMove * droneSpeed * dt)
          dronePos.y += verticalMove * droneSpeed * 0.9 * dt
          dronePos.y = Math.max(4, Math.min(1800, dronePos.y))

          camera.position.copy(dronePos)
          camera.lookAt(dronePos.clone().add(lookDir))
        }

        fog.near = 350 + dronePos.y * 1.5
        fog.far = 1600 + dronePos.y * 3.5
        updateStreamingTiles(dronePos.x, dronePos.z)
      } else {
        fog.near = 260
        fog.far = 1450

        if (!mapOpenRef.current) {
          const steerLeft = keys['KeyA'] || keys['ArrowLeft'] || keys['a']
          const steerRight = keys['KeyD'] || keys['ArrowRight'] || keys['d']
          const gas = keys['KeyW'] || keys['ArrowUp'] || keys['w']
          const brake = keys['KeyS'] || keys['ArrowDown'] || keys['s']
          const handbrake = keys['Space'] || keys[' ']

          const targetSteer = steerLeft ? 0.55 : steerRight ? -0.55 : 0
          steering += (targetSteer - steering) * Math.min(1, dt * 8)

          if (gas) speed += 15 * dt
          if (brake) speed -= 20 * dt
          if (handbrake) speed *= Math.pow(0.06, dt)
        }

        speed -= speed * 0.38 * dt
        if (Math.abs(speed) < 0.02) speed = 0
        speed = Math.max(-12, Math.min(44, speed))

        heading += steering * speed * dt * 0.05
        pos.x += Math.sin(heading) * speed * dt
        pos.z += Math.cos(heading) * speed * dt

        speed = resolveCollisions(pos, speed)
        updateStreamingTiles(pos.x, pos.z)
      }

      carGroup.position.copy(pos)
      carGroup.rotation.y = heading
      steeringPivot.rotation.z = -steering * 2.1

      for (const tire of tireMeshes) {
        tire.rotation.x += (speed * dt) / 0.36
      }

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
      } else if (camModeRef.current === 'Chase') {
        camera.position
          .copy(pos)
          .add(new THREE.Vector3(0, 3.8, 0))
          .add(forward.clone().multiplyScalar(-8.5))
        camera.lookAt(pos.clone().add(new THREE.Vector3(0, 1.1, 0)))
      }

      if (camModeRef.current === 'Cockpit') {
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
      }

      renderer.render(scene, camera)

      const kmh = Math.round(Math.abs(speed * 3.6))
      if (speedRef.current) speedRef.current.textContent = String(kmh)
      if (altRef.current) altRef.current.textContent = `${Math.round(dronePos.y)} m`

      if (now - lastDashUpdate > 90) {
        updateDashDisplay(kmh)
        drawMinimap()
        lastDashUpdate = now
      }

      if (now - lastHudUpdate > 600) {
        lastHudUpdate = now
        const refPos = isDrone ? dronePos : pos
        if (coordsRef.current) {
          coordsRef.current.textContent = `X: ${Math.round(refPos.x)}m  Z: ${Math.round(refPos.z)}m`
        }

        const tx = Math.floor(refPos.x / tileSize)
        const tz = Math.floor(refPos.z / tileSize)
        const tile = loadedTiles.get(`${tx}_${tz}`)
        if (tile && streetRef.current) {
          let bestName = ''
          let bestDist = isDrone ? 200 : 55
          for (const r of tile.roads) {
            if (!r.name) continue
            for (const pt of r.points) {
              const d = Math.hypot(pt.x - refPos.x, pt.z - refPos.z)
              if (d < bestDist) {
                bestDist = d
                bestName = r.name
              }
            }
          }
          if (bestName) streetRef.current.textContent = bestName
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
      window.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
      window.removeEventListener('wheel', onWheel)
      window.removeEventListener('resize', onResize)
      rearRT.dispose()
      leftRT.dispose()
      rightRT.dispose()
      dashTex.dispose()
      renderer.dispose()
      mount.innerHTML = ''
    }
  }, [])

  // Draw Full-Screen Nairobi City Map when M is pressed
  useEffect(() => {
    if (!mapOpen) return
    let active = true

    const renderFullMap = async () => {
      const res = await fetch('/tiles/nairobi/manifest.json?v=2')
      if (!res.ok || !active) return
      const data: ManifestData = await res.json()
      const canvas = fullMapRef.current
      if (!canvas || !active) return

      const ctx = canvas.getContext('2d')!
      const w = (canvas.width = 900)
      const h = (canvas.height = 640)

      ctx.fillStyle = '#090d16'
      ctx.fillRect(0, 0, w, h)

      const scale = 0.025
      const ox = w / 2
      const oy = h / 2

      for (const r of data.majorRoads) {
        if (r.points.length < 2) continue
        ctx.strokeStyle =
          r.highway.startsWith('motorway') || r.highway.startsWith('trunk')
            ? '#f59e0b'
            : r.highway.startsWith('primary')
            ? '#38bdf8'
            : 'rgba(148, 163, 184, 0.35)'
        ctx.lineWidth = r.highway.startsWith('trunk') ? 2.2 : 1.1
        ctx.beginPath()
        r.points.forEach((pt, idx) => {
          const sx = ox + pt.x * scale
          const sy = oy + pt.z * scale
          if (idx === 0) ctx.moveTo(sx, sy)
          else ctx.lineTo(sx, sy)
        })
        ctx.stroke()
      }

      ctx.fillStyle = '#22c55e'
      for (const lm of data.landmarks) {
        const lx = ox + lm.x * scale
        const ly = oy + lm.z * scale
        ctx.fillRect(lx - 1.5, ly - 1.5, 3, 3)
      }

      ctx.font = 'bold 12px sans-serif'
      for (const hub of QUICK_HUBS) {
        const hx = ox + hub.x * scale
        const hy = oy + hub.z * scale
        ctx.beginPath()
        ctx.arc(hx, hy, 4, 0, Math.PI * 2)
        ctx.fillStyle = '#ef4444'
        ctx.fill()
        ctx.fillStyle = '#f8fafc'
        ctx.fillText(hub.label, hx + 7, hy + 4)
      }

      canvas.onclick = (ev) => {
        const rect = canvas.getBoundingClientRect()
        const clickX = ((ev.clientX - rect.left) / rect.width) * w
        const clickY = ((ev.clientY - rect.top) / rect.height) * h
        const worldX = (clickX - ox) / scale
        const worldZ = (clickY - oy) / scale
        teleportFnRef.current(worldX, worldZ)
      }
    }

    renderFullMap()
    return () => {
      active = false
    }
  }, [mapOpen])

  const filteredLandmarks = searchQuery.trim()
    ? landmarks
        .filter((l) => l.name.toLowerCase().includes(searchQuery.toLowerCase()))
        .slice(0, 12)
    : []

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
        cursor: camMode === 'Drone' && !mapOpen ? 'grab' : 'default',
      }}
    >
      <div ref={mountRef} style={{ width: '100%', height: '100%' }} />

      {/* Top-Left Street & Telemetry HUD */}
      <div
        style={{
          position: 'absolute',
          top: 16,
          left: 16,
          color: 'white',
          background: 'rgba(10, 15, 25, 0.8)',
          backdropFilter: 'blur(8px)',
          padding: '12px 16px',
          borderRadius: 12,
          border: '1px solid rgba(255,255,255,0.14)',
          fontFamily: 'sans-serif',
          maxWidth: 480,
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <div ref={streetRef} style={{ fontWeight: 800, fontSize: 16, color: '#f8fafc' }}>
            Kenyatta Avenue, Nairobi
          </div>
          <div ref={coordsRef} style={{ fontSize: 11, color: '#94a3b8', fontFamily: 'monospace' }}>
            X: 0m Z: 0m
          </div>
        </div>
        <div style={{ fontSize: 12, color: '#38bdf8', marginTop: 3 }}>{status}</div>

        {camMode === 'Drone' ? (
          <div style={{ fontSize: 12, color: '#cbd5e1', marginTop: 6, lineHeight: 1.45 }}>
            <b>WASD</b> Fly · <b>E/Space</b> Up · <b>Q/Shift</b> Down · <b>Drag</b> Look ·{' '}
            <b>Scroll</b> Speed · <b>M</b> Map · <b>C</b> Camera:{' '}
            <span style={{ color: '#facc15', fontWeight: 700 }}>Drone</span>
          </div>
        ) : (
          <div style={{ fontSize: 12, color: '#cbd5e1', marginTop: 6 }}>
            <b>W/S</b> Gas/Brake · <b>A/D</b> Steer · <b>Space</b> Handbrake · <b>M</b> City Map ·{' '}
            <b>C</b> Camera: <span style={{ color: '#facc15', fontWeight: 700 }}>{camMode}</span>
          </div>
        )}
      </div>

      {/* Bottom-Left Circular GPS Radar */}
      <div
        onClick={() => setMapOpen(true)}
        title="Click or press M for Full Nairobi Map"
        style={{
          position: 'absolute',
          bottom: 20,
          left: 20,
          width: 168,
          height: 168,
          borderRadius: '50%',
          border: '2px solid rgba(56, 189, 248, 0.5)',
          boxShadow: '0 8px 24px rgba(0,0,0,0.6)',
          overflow: 'hidden',
          cursor: 'pointer',
        }}
      >
        <canvas ref={minimapRef} width={168} height={168} />
        <div
          style={{
            position: 'absolute',
            bottom: 8,
            width: '100%',
            textAlign: 'center',
            fontSize: 10,
            fontWeight: 700,
            color: '#e2e8f0',
            textShadow: '0 1px 3px #000',
            fontFamily: 'sans-serif',
          }}
        >
          PRESS M · MAP
        </div>
      </div>

      {/* Bottom-Right Digital Speedometer / Sky Altitude */}
      <div
        style={{
          position: 'absolute',
          bottom: 20,
          right: 20,
          color: 'white',
          background: 'rgba(10, 15, 25, 0.82)',
          backdropFilter: 'blur(8px)',
          padding: '12px 18px',
          borderRadius: 14,
          border: '1px solid rgba(255,255,255,0.14)',
          fontFamily: 'sans-serif',
          textAlign: 'right',
        }}
      >
        {camMode === 'Drone' ? (
          <div>
            <div style={{ fontSize: 11, color: '#38bdf8', fontWeight: 700, letterSpacing: 1 }}>
              SKY CAM ALTITUDE
            </div>
            <div ref={altRef} style={{ fontSize: 30, fontWeight: 800, lineHeight: 1.1 }}>
              110 m
            </div>
          </div>
        ) : (
          <div style={{ fontSize: 32, fontWeight: 800, lineHeight: 1 }}>
            <span ref={speedRef}>0</span>{' '}
            <span style={{ fontSize: 14, color: '#94a3b8' }}>km/h</span>
          </div>
        )}
      </div>

      {/* Full-Screen Nairobi GPS Map & Landmark Fast-Travel Modal (M Key) */}
      {mapOpen && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: 'rgba(5, 8, 16, 0.88)',
            backdropFilter: 'blur(10px)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
            fontFamily: 'sans-serif',
            color: 'white',
            zIndex: 10000,
          }}
        >
          <div style={{ width: '100%', maxWidth: 900, marginBottom: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>
                  Greater Nairobi GPS Map ({landmarks.length} Named Landmarks)
                </h2>
                <div style={{ fontSize: 12, color: '#94a3b8' }}>
                  Click anywhere on the map or pick a landmark below to teleport immediately
                </div>
              </div>
              <button
                onClick={() => setMapOpen(false)}
                style={{
                  background: '#ef4444',
                  color: 'white',
                  border: 'none',
                  borderRadius: 8,
                  padding: '8px 14px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Close (M / Esc)
              </button>
            </div>

            <div style={{ position: 'relative', marginTop: 10 }}>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search any Nairobi building, mall, university, or landmark (e.g. KICC, Sarit, Kenyatta University)..."
                style={{
                  width: '100%',
                  padding: '10px 14px',
                  borderRadius: 8,
                  border: '1px solid #334155',
                  background: '#0f172a',
                  color: 'white',
                  fontSize: 14,
                  outline: 'none',
                }}
              />
              {filteredLandmarks.length > 0 && (
                <div
                  style={{
                    position: 'absolute',
                    top: '100%',
                    left: 0,
                    right: 0,
                    background: '#0f172a',
                    border: '1px solid #334155',
                    borderRadius: 8,
                    marginTop: 4,
                    maxHeight: 220,
                    overflowY: 'auto',
                    zIndex: 20,
                  }}
                >
                  {filteredLandmarks.map((lm, i) => (
                    <div
                      key={`${lm.name}-${i}`}
                      onClick={() => {
                        setSearchQuery('')
                        teleportFnRef.current(lm.x, lm.z)
                      }}
                      style={{
                        padding: '8px 14px',
                        cursor: 'pointer',
                        borderBottom: '1px solid #1e293b',
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontSize: 13,
                      }}
                    >
                      <span style={{ fontWeight: 600 }}>{lm.name}</span>
                      <span style={{ color: '#38bdf8' }}>Teleport →</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
              {QUICK_HUBS.map((hub) => (
                <button
                  key={hub.label}
                  onClick={() => teleportFnRef.current(hub.x, hub.z)}
                  style={{
                    background: '#1e293b',
                    color: '#e2e8f0',
                    border: '1px solid #334155',
                    borderRadius: 999,
                    padding: '5px 12px',
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {hub.label}
                </button>
              ))}
            </div>
          </div>

          <canvas
            ref={fullMapRef}
            style={{
              width: '100%',
              maxWidth: 900,
              height: 'auto',
              borderRadius: 12,
              border: '1px solid #334155',
              cursor: 'crosshair',
            }}
          />
        </div>
      )}
    </div>
  )
}