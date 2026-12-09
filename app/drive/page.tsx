'use client'
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'

type CamMode = 'Cockpit' | 'Chase' | 'Hood' | 'Drone'
type TimeOfDay = 'Day' | 'Sunset' | 'Night'
type MissionState = 'WAITING_PICKUP' | 'BOARDING' | 'IN_TRANSIT' | 'EXITING'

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

interface OBB {
  x: number
  z: number
  heading: number
  halfW: number
  halfL: number
}

interface HumanRig {
  group: THREE.Group
  head: THREE.Mesh
  torso: THREE.Mesh
  leftLeg: THREE.Mesh
  rightLeg: THREE.Mesh
  leftArm: THREE.Mesh
  rightArm: THREE.Mesh
}

interface Pedestrian extends HumanRig {
  road: NairobiRoad
  segIdx: number
  segT: number
  dir: 1 | -1
  sideOffset: number
  speed: number
  walkPhase: number
  knockedTimer: number
  knockVelX: number
  knockVelZ: number
}

interface PoliceCar {
  mesh: THREE.Group
  redBeacon: THREE.MeshBasicMaterial
  blueBeacon: THREE.MeshBasicMaterial
  road: NairobiRoad | null
  segIdx: number
  segT: number
  dir: 1 | -1
  speed: number
  lane: number
  heading: number
  pos: THREE.Vector3
  chasing: boolean
  halfW: number
  halfL: number
}

interface AICar {
  mesh: THREE.Group
  brakeMat: THREE.MeshBasicMaterial
  leftSignalMat: THREE.MeshBasicMaterial
  rightSignalMat: THREE.MeshBasicMaterial
  road: NairobiRoad
  segIdx: number
  segT: number
  dir: 1 | -1
  speed: number
  cruiseSpeed: number
  lane: number
  heading: number
  pos: THREE.Vector3
  halfW: number
  halfL: number
}

const QUICK_HUBS = [
  { label: 'Nairobi CBD (KICC)', x: 0, z: 0 },
  { label: 'Westlands', x: -1020, z: -2600 },
  { label: 'Kilimani / Yaya', x: -3150, z: 420 },
  { label: 'Kenyatta University', x: 12150, z: -11850 },
  { label: 'JKIA Airport', x: 12200, z: 3750 },
  { label: 'Karen', x: -12400, z: 5300 },
]

function resolveOBBCollision(a: OBB, b: OBB): { x: number; z: number } | null {
  const axes = [
    { x: Math.sin(a.heading), z: Math.cos(a.heading) },
    { x: Math.cos(a.heading), z: -Math.sin(a.heading) },
    { x: Math.sin(b.heading), z: Math.cos(b.heading) },
    { x: Math.cos(b.heading), z: -Math.sin(b.heading) },
  ]

  let minOverlap = Infinity
  let smallestAxis = { x: 0, z: 0 }

  const dx = a.x - b.x
  const dz = a.z - b.z

  for (const axis of axes) {
    const aForward = { x: Math.sin(a.heading), z: Math.cos(a.heading) }
    const aRight = { x: Math.cos(a.heading), z: -Math.sin(a.heading) }
    const bForward = { x: Math.sin(b.heading), z: Math.cos(b.heading) }
    const bRight = { x: Math.cos(b.heading), z: -Math.sin(b.heading) }

    const projA =
      Math.abs(aForward.x * axis.x + aForward.z * axis.z) * a.halfL +
      Math.abs(aRight.x * axis.x + aRight.z * axis.z) * a.halfW

    const projB =
      Math.abs(bForward.x * axis.x + bForward.z * axis.z) * b.halfL +
      Math.abs(bRight.x * axis.x + bRight.z * axis.z) * b.halfW

    const centerDist = Math.abs(dx * axis.x + dz * axis.z)
    const overlap = projA + projB - centerDist

    if (overlap <= 0) return null

    if (overlap < minOverlap) {
      minOverlap = overlap
      const dir = dx * axis.x + dz * axis.z < 0 ? -1 : 1
      smallestAxis = { x: axis.x * dir, z: axis.z * dir }
    }
  }

  return {
    x: smallestAxis.x * minOverlap,
    z: smallestAxis.z * minOverlap,
  }
}

export default function DrivePage() {
  const mountRef = useRef<HTMLDivElement>(null)
  const mirrorCanvasRef = useRef<HTMLCanvasElement>(null)
  const minimapCanvasRef = useRef<HTMLCanvasElement>(null)
  const fullMapRef = useRef<HTMLCanvasElement>(null)

  const speedRef = useRef<HTMLSpanElement>(null)
  const gearRef = useRef<HTMLSpanElement>(null)
  const altRef = useRef<HTMLSpanElement>(null)
  const streetRef = useRef<HTMLDivElement>(null)
  const coordsRef = useRef<HTMLDivElement>(null)
  const earningsRef = useRef<HTMLSpanElement>(null)
  const tripsRef = useRef<HTMLSpanElement>(null)
  const ratingRef = useRef<HTMLSpanElement>(null)
  const wantedRef = useRef<HTMLSpanElement>(null)
  const timerRef = useRef<HTMLSpanElement>(null)
  const destinationLabelRef = useRef<HTMLDivElement>(null)
  const statusBannerRef = useRef<HTMLDivElement>(null)

  const [camMode, setCamMode] = useState<CamMode>('Cockpit')
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>('Day')
  const [soundMuted, setSoundMuted] = useState(false)
  const [status, setStatus] = useState<string>('Loading Greater Nairobi...')
  const [mapOpen, setMapOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [landmarks, setLandmarks] = useState<Landmark[]>([])

  const camModeRef = useRef<CamMode>('Cockpit')
  const timeOfDayRef = useRef<TimeOfDay>('Day')
  const soundMutedRef = useRef<boolean>(false)
  const mapOpenRef = useRef<boolean>(false)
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

    // =========================================================
    // PROCEDURAL WEB AUDIO ENGINE
    // =========================================================
    let audioCtx: AudioContext | null = null
    let engineOsc: OscillatorNode | null = null
    let engineSubOsc: OscillatorNode | null = null
    let engineGain: GainNode | null = null
    let screechGain: GainNode | null = null
    let sirenOsc: OscillatorNode | null = null
    let sirenGain: GainNode | null = null
    let audioInitialized = false

    const initAudio = () => {
      if (audioInitialized) return
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
        audioCtx = new AudioCtx()

        const filter = audioCtx.createBiquadFilter()
        filter.type = 'lowpass'
        filter.frequency.value = 240

        engineGain = audioCtx.createGain()
        engineGain.gain.value = 0.04

        engineOsc = audioCtx.createOscillator()
        engineOsc.type = 'sawtooth'
        engineOsc.frequency.value = 48

        engineSubOsc = audioCtx.createOscillator()
        engineSubOsc.type = 'triangle'
        engineSubOsc.frequency.value = 24

        engineOsc.connect(filter)
        engineSubOsc.connect(filter)
        filter.connect(engineGain)
        engineGain.connect(audioCtx.destination)

        engineOsc.start()
        engineSubOsc.start()

        const bufferSize = audioCtx.sampleRate * 2
        const noiseBuffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate)
        const data = noiseBuffer.getChannelData(0)
        for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1

        const noiseSource = audioCtx.createBufferSource()
        noiseSource.buffer = noiseBuffer
        noiseSource.loop = true

        const screechFilter = audioCtx.createBiquadFilter()
        screechFilter.type = 'bandpass'
        screechFilter.frequency.value = 1450
        screechFilter.Q.value = 6

        screechGain = audioCtx.createGain()
        screechGain.gain.value = 0

        noiseSource.connect(screechFilter)
        screechFilter.connect(screechGain)
        screechGain.connect(audioCtx.destination)
        noiseSource.start()

        sirenOsc = audioCtx.createOscillator()
        sirenOsc.type = 'triangle'
        sirenOsc.frequency.value = 680
        sirenGain = audioCtx.createGain()
        sirenGain.gain.value = 0
        sirenOsc.connect(sirenGain)
        sirenGain.connect(audioCtx.destination)
        sirenOsc.start()

        audioInitialized = true
      } catch {
        // Ignore blocked audio
      }
    }

    const playHorn = () => {
      initAudio()
      if (!audioCtx || soundMutedRef.current) return
      const now = audioCtx.currentTime
      for (const freq of [410, 515]) {
        const osc = audioCtx.createOscillator()
        const g = audioCtx.createGain()
        osc.type = 'sawtooth'
        osc.frequency.setValueAtTime(freq, now)
        g.gain.setValueAtTime(0.06, now)
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.32)
        osc.connect(g)
        g.connect(audioCtx.destination)
        osc.start(now)
        osc.stop(now + 0.33)
      }
    }

    const playChime = (positive: boolean) => {
      initAudio()
      if (!audioCtx || soundMutedRef.current) return
      const now = audioCtx.currentTime
      const notes = positive ? [523.25, 659.25, 783.99] : [220, 175]
      notes.forEach((freq, idx) => {
        if (!audioCtx) return
        const osc = audioCtx.createOscillator()
        const g = audioCtx.createGain()
        osc.type = 'sine'
        osc.frequency.setValueAtTime(freq, now + idx * 0.08)
        g.gain.setValueAtTime(0.08, now + idx * 0.08)
        g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.08 + 0.28)
        osc.connect(g)
        g.connect(audioCtx.destination)
        osc.start(now + idx * 0.08)
        osc.stop(now + idx * 0.08 + 0.3)
      })
    }

    let lastBumpSound = 0
    const playBump = () => {
      initAudio()
      if (!audioCtx || soundMutedRef.current) return
      const nowMs = performance.now()
      if (nowMs - lastBumpSound < 350) return
      lastBumpSound = nowMs

      const now = audioCtx.currentTime
      const osc = audioCtx.createOscillator()
      const g = audioCtx.createGain()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(115, now)
      osc.frequency.exponentialRampToValueAtTime(32, now + 0.18)
      g.gain.setValueAtTime(0.16, now)
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.2)
      osc.connect(g)
      g.connect(audioCtx.destination)
      osc.start(now)
      osc.stop(now + 0.22)
    }

    // =========================================================
    // PLAYER, DRONE, MISSION & CITY STREAMING STATE
    // =========================================================
    const lastSafeSpawn = new THREE.Vector3(0, 0.16, 0)
    let lastSafeHeading = 0

    let speed = 0
    let heading = 0
    let steering = 0
    const pos = new THREE.Vector3(0, 0.16, 0)

    // Sky Drone Free Camera State
    const dronePos = new THREE.Vector3(0, 140, 180)
    let droneYaw = Math.PI
    let dronePitch = -0.58
    let droneSpeed = 120
    let isDragging = false
    let prevMouseX = 0
    let prevMouseY = 0

    // Ride-hailing & Police State
    let earnings = 1500
    let completedTrips = 0
    let driverRating = 5.0
    let wantedLevel = 0
    let wantedCooldown = 0
    let missionTimer = 65
    let missionState: MissionState = 'WAITING_PICKUP'
    let currentFareReward = 450
    let currentDestinationName = 'Kenyatta Avenue Stage'
    const currentRoadTarget = new THREE.Vector3(0, 0.16, 0)
    const currentCurbTarget = new THREE.Vector3(3.5, 0.16, 0)
    let bannerTimeout = 0
    let boardingTimer = 0
    let exitingWalkTimer = 0
    const exitingTargetPos = new THREE.Vector3()

    // Nairobi Tile Streaming State
    let manifest: ManifestData | null = null
    let tileSize = 500
    const validTileSet = new Set<string>()
    const loadedTiles = new Map<string, LoadedTile>()
    const loadingTiles = new Set<string>()
    const tileRoadSegCache = new Map<
      string,
      { ax: number; az: number; bx: number; bz: number; halfW: number }[]
    >()
    let lastTileCenterKey = ''

    const showBanner = (text: string, color = '#38bdf8') => {
      if (!statusBannerRef.current) return
      statusBannerRef.current.textContent = text
      statusBannerRef.current.style.color = color
      statusBannerRef.current.style.opacity = '1'
      window.clearTimeout(bannerTimeout)
      bannerTimeout = window.setTimeout(() => {
        if (statusBannerRef.current) statusBannerRef.current.style.opacity = '0'
      }, 3000)
    }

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

    const cycleTimeOfDay = () => {
      const order: TimeOfDay[] = ['Day', 'Sunset', 'Night']
      const next = order[(order.indexOf(timeOfDayRef.current) + 1) % order.length]
      timeOfDayRef.current = next
      setTimeOfDay(next)
    }

    const resetCarToNearestRoad = () => {
      const cx = Math.floor(pos.x / tileSize)
      const cz = Math.floor(pos.z / tileSize)
      let bestDist = Infinity
      let snapX = lastSafeSpawn.x
      let snapZ = lastSafeSpawn.z
      let snapYaw = lastSafeHeading

      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const tile = loadedTiles.get(`${cx + dx}_${cz + dz}`)
          if (!tile) continue
          for (const r of tile.roads) {
            for (let i = 0; i < r.points.length; i++) {
              const pt = r.points[i]
              const d = Math.hypot(pt.x - pos.x, pt.z - pos.z)
              if (d < bestDist) {
                bestDist = d
                snapX = pt.x
                snapZ = pt.z
                if (i < r.points.length - 1) {
                  snapYaw = Math.atan2(r.points[i + 1].x - pt.x, r.points[i + 1].z - pt.z)
                }
              }
            }
          }
        }
      }

      pos.set(snapX, 0.16, snapZ)
      heading = snapYaw
      speed = 0
      steering = 0
      showBanner('Vehicle Recovered to Nearest Road', '#94a3b8')
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (document.activeElement?.tagName === 'INPUT') return
      initAudio()
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault()
      }
      keys[e.code] = true
      keys[e.key.toLowerCase()] = true

      if (e.code === 'KeyC' && !e.repeat) cycleCamera()
      if (e.code === 'KeyR' && !e.repeat) resetCarToNearestRoad()
      if (e.code === 'KeyT' && !e.repeat) cycleTimeOfDay()
      if (e.code === 'KeyH' && !e.repeat) playHorn()
      if (e.code === 'KeyM' && !e.repeat) setMapOpen((prev) => !prev)
      if (e.code === 'Escape' && mapOpenRef.current) setMapOpen(false)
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
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.05
    renderer.domElement.style.display = 'block'
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    mount.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const skyColor = new THREE.Color(0x90ccf4)
    scene.background = skyColor
    const fog = new THREE.Fog(0x90ccf4, 280, 1500)
    scene.fog = fog

    const camera = new THREE.PerspectiveCamera(
      68,
      window.innerWidth / window.innerHeight,
      0.08,
      4500
    )
    scene.add(camera)

    const hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x3f5b38, 0.92)
    scene.add(hemiLight)

    const sun = new THREE.DirectionalLight(0xfff7ed, 1.65)
    sun.position.set(220, 340, 180)
    scene.add(sun)

    // 45 km x 45 km Greater Nairobi Ground
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(45000, 45000),
      new THREE.MeshStandardMaterial({ color: 0x46683e, roughness: 0.95 })
    )
    ground.rotation.x = -Math.PI / 2
    scene.add(ground)

    // Shared World Materials & Geometries
    const unitBox = new THREE.BoxGeometry(1, 1, 1)
    const jointGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 12)
    const sidewalkMat = new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.9 })
    const asphaltMat = new THREE.MeshStandardMaterial({ color: 0x242629, roughness: 0.85 })
    const stripeMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 })
    const whiteDashMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc })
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
          const lit = Math.random() > 0.72
          ctx.fillStyle = glass
            ? lit
              ? '#fef08a'
              : '#1e3a5f'
            : lit
            ? '#fef9c3'
            : '#1e293b'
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

    const createLabelSprite = (text: string) => {
      const canvas = document.createElement('canvas')
      canvas.width = 512
      canvas.height = 96
      const ctx = canvas.getContext('2d')!

      ctx.fillStyle = 'rgba(10, 15, 28, 0.84)'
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
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: true })
      const sprite = new THREE.Sprite(mat)
      sprite.scale.set(26, 4.9, 1)
      return { sprite, tex, mat }
    }

    // =========================================================
    // TILE STREAMER WITH CROSS-TILE ROAD CLEARANCE & FULL STRIPES
    // =========================================================
    const loadTile = async (tx: number, tz: number) => {
      const key = `${tx}_${tz}`
      if (!validTileSet.has(key) || loadedTiles.has(key) || loadingTiles.has(key)) return
      loadingTiles.add(key)

      try {
        const res = await fetch(`/tiles/nairobi/${key}.json?v=3`)
        if (!res.ok) return
        const data: TileData = await res.json()
        if (cancelled) return

        const tileGroup = new THREE.Group()
        const disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[] = []
        const dummy = new THREE.Object3D()

        interface Seg {
          midX: number
          midZ: number
          len: number
          width: number
          angle: number
          isWide: boolean
          isExpress: boolean
          ax: number
          az: number
          bx: number
          bz: number
        }
        const segs: Seg[] = []
        const jointPoints: { x: number; z: number; width: number }[] = []

        for (const r of data.roads) {
          const width = r.width || 7
          const isWide = width >= 9
          const isExpress = r.highway === 'motorway' || r.highway === 'trunk'

          for (let i = 0; i < r.points.length; i++) {
            const pt = r.points[i]
            if (i > 0 && i < r.points.length - 1) {
              jointPoints.push({ x: pt.x, z: pt.z, width })
            }
            if (i === r.points.length - 1) continue

            const p2 = r.points[i + 1]
            const dx = p2.x - pt.x
            const dz = p2.z - pt.z
            const len = Math.hypot(dx, dz)
            if (len < 0.4) continue

            segs.push({
              midX: (pt.x + p2.x) / 2,
              midZ: (pt.z + p2.z) / 2,
              len,
              width,
              angle: Math.atan2(dx, dz),
              isWide,
              isExpress,
              ax: pt.x,
              az: pt.z,
              bx: p2.x,
              bz: p2.z,
            })
          }
        }

        tileRoadSegCache.set(
          key,
          segs.map((s) => ({
            ax: s.ax,
            az: s.az,
            bx: s.bx,
            bz: s.bz,
            halfW: s.width * 0.5 + 1.2,
          }))
        )

        if (segs.length > 0) {
          const walkInst = new THREE.InstancedMesh(unitBox, sidewalkMat, segs.length)
          const roadInst = new THREE.InstancedMesh(unitBox, asphaltMat, segs.length)

          const centerSegs = segs.filter((s) => s.len >= 1.5)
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
            const yLift = s.isExpress ? 0.03 : 0
            dummy.position.set(s.midX, 0.05 + yLift, s.midZ)
            dummy.rotation.set(0, s.angle, 0)
            dummy.scale.set(s.width + 2.0, 0.1, s.len + 0.4)
            dummy.updateMatrix()
            walkInst.setMatrixAt(i, dummy.matrix)

            dummy.position.set(s.midX, 0.085 + yLift, s.midZ)
            dummy.scale.set(s.width, 0.15, s.len + 0.3)
            dummy.updateMatrix()
            roadInst.setMatrixAt(i, dummy.matrix)
          })

          if (jointPoints.length > 0) {
            const jointInst = new THREE.InstancedMesh(jointGeo, asphaltMat, jointPoints.length)
            jointPoints.forEach((jp, i) => {
              dummy.position.set(jp.x, 0.085, jp.z)
              dummy.rotation.set(0, 0, 0)
              dummy.scale.set(jp.width, 0.15, jp.width)
              dummy.updateMatrix()
              jointInst.setMatrixAt(i, dummy.matrix)
            })
            jointInst.instanceMatrix.needsUpdate = true
            tileGroup.add(jointInst)
          }

          if (stripeInst) {
            centerSegs.forEach((s, i) => {
              const yLift = s.isExpress ? 0.03 : 0
              dummy.position.set(s.midX, 0.168 + yLift, s.midZ)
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
              const yLift = s.isExpress ? 0.03 : 0
              const nx = Math.cos(s.angle)
              const nz = -Math.sin(s.angle)
              for (const side of [-1, 1]) {
                const offset = side * (s.width * 0.26)
                dummy.position.set(s.midX + nx * offset, 0.17 + yLift, s.midZ + nz * offset)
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

        // Cross-tile road clearance check
        const nearbyRoadSegs: { ax: number; az: number; bx: number; bz: number; halfW: number }[] = []
        for (let dx = -1; dx <= 1; dx++) {
          for (let dz = -1; dz <= 1; dz++) {
            const cached = tileRoadSegCache.get(`${tx + dx}_${tz + dz}`)
            if (cached) nearbyRoadSegs.push(...cached)
          }
        }

        const ptToSeg = (px: number, pz: number, ax: number, az: number, bx: number, bz: number) => {
          const dx = bx - ax
          const dz = bz - az
          const l2 = dx * dx + dz * dz
          if (l2 === 0) return Math.hypot(px - ax, pz - az)
          const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2))
          return Math.hypot(px - (ax + t * dx), pz - (az + t * dz))
        }

        const isBuildingOnAnyRoad = (b: NairobiBuilding) => {
          const hw = b.w / 2
          const hd = b.d / 2
          const cos = Math.cos(b.yaw || 0)
          const sin = Math.sin(b.yaw || 0)
          const invCos = Math.cos(-(b.yaw || 0))
          const invSin = Math.sin(-(b.yaw || 0))

          const pts = [
            { x: b.cx, z: b.cz },
            ...[
              [-hw, -hd],
              [hw, -hd],
              [hw, hd],
              [-hw, hd],
              [0, -hd],
              [0, hd],
              [-hw, 0],
              [hw, 0],
            ].map(([lx, lz]) => ({
              x: b.cx + lx * cos - lz * sin,
              z: b.cz + lx * sin + lz * cos,
            })),
          ]

          for (const s of nearbyRoadSegs) {
            for (const p of pts) {
              if (ptToSeg(p.x, p.z, s.ax, s.az, s.bx, s.bz) < s.halfW) return true
            }
            const mx = (s.ax + s.bx) / 2 - b.cx
            const mz = (s.az + s.bz) / 2 - b.cz
            const lx = mx * invCos - mz * invSin
            const lz = mx * invSin + mz * invCos
            if (Math.abs(lx) < hw + s.halfW && Math.abs(lz) < hd + s.halfW) return true
          }
          return false
        }

        const cleanBuildings: NairobiBuilding[] = []
        const buckets: NairobiBuilding[][] = [[], [], [], []]
        let labelCount = 0

        data.buildings.forEach((b, idx) => {
          if (isBuildingOnAnyRoad(b)) return
          cleanBuildings.push(b)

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
          buildings: cleanBuildings,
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
    // OBB BUILDING COLLISION AGAINST LOADED NAIROBI TILES
    // =========================================================
    const playerHalfW = 0.96
    const playerHalfL = 2.15
    const carRadius = 1.45

    const resolveStaticCollisions = (p: THREE.Vector3, currentSpeed: number) => {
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

      if (collided && Math.abs(currentSpeed) > 3) {
        playBump()
        driverRating = Math.max(1.0, +(driverRating - 0.1).toFixed(1))
      }

      return collided ? currentSpeed * 0.4 : currentSpeed
    }

    // =========================================================
    // PROCEDURAL DASHBOARD & PLAYER CAR (RHD KENYA SPEC)
    // =========================================================
    const dashCanvas = document.createElement('canvas')
    dashCanvas.width = 256
    dashCanvas.height = 128
    const dashCtx = dashCanvas.getContext('2d')!
    const dashTex = new THREE.CanvasTexture(dashCanvas)

    const updateDashDisplay = (kmh: number, gearLabel: string) => {
      dashCtx.fillStyle = '#060a10'
      dashCtx.fillRect(0, 0, 256, 128)
      dashCtx.strokeStyle = '#1e3a5f'
      dashCtx.lineWidth = 4
      dashCtx.strokeRect(4, 4, 248, 120)

      const ratio = Math.min(1, kmh / 130)
      dashCtx.fillStyle = '#132030'
      dashCtx.fillRect(24, 18, 208, 14)
      dashCtx.fillStyle = ratio > 0.82 ? '#ef4444' : '#10b981'
      dashCtx.fillRect(24, 18, 208 * ratio, 14)

      dashCtx.fillStyle = '#38bdf8'
      dashCtx.font = 'bold 54px monospace'
      dashCtx.textAlign = 'center'
      dashCtx.fillText(String(Math.round(kmh)).padStart(3, '0'), 128, 90)

      dashCtx.fillStyle = '#94a3b8'
      dashCtx.font = 'bold 15px sans-serif'
      dashCtx.fillText(`KM/H   [${gearLabel}]`, 128, 114)
      dashTex.needsUpdate = true
    }
    updateDashDisplay(0, 'P')

    const carGroup = new THREE.Group()
    scene.add(carGroup)

    const sprungBody = new THREE.Group()
    carGroup.add(sprungBody)

    const paintMat = new THREE.MeshStandardMaterial({
      color: 0x1d4ed8,
      metalness: 0.45,
      roughness: 0.28,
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
    sprungBody.add(chassis)

    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.16, 1.35), paintMat)
    hood.position.set(0, 0.86, 1.38)
    sprungBody.add(hood)

    const trunk = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.22, 0.85), paintMat)
    trunk.position.set(0, 0.9, -1.65)
    sprungBody.add(trunk)

    for (const side of [-1, 1]) {
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.45, 2.2), paintMat)
      door.position.set(side * 0.89, 0.95, -0.1)
      sprungBody.add(door)

      const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.4, 2.0), interiorMat)
      doorPanel.position.set(side * 0.82, 0.95, -0.1)
      sprungBody.add(doorPanel)

      const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.68, 0.1), interiorMat)
      aPillar.position.set(side * 0.82, 1.42, 0.62)
      aPillar.rotation.x = -0.45
      sprungBody.add(aPillar)

      const cPillar = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.64, 0.14), paintMat)
      cPillar.position.set(side * 0.82, 1.42, -1.05)
      cPillar.rotation.x = 0.42
      sprungBody.add(cPillar)
    }

    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.08, 1.55), paintMat)
    roof.position.set(0, 1.72, -0.25)
    sprungBody.add(roof)

    const windshield = new THREE.Mesh(new THREE.PlaneGeometry(1.56, 0.72), glassMat)
    windshield.position.set(0, 1.42, 0.62)
    windshield.rotation.x = -0.45
    sprungBody.add(windshield)

    const dash = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.34, 0.55), interiorMat)
    dash.position.set(0, 1.02, 0.58)
    sprungBody.add(dash)

    const driverOffsetX = -0.38

    const dashHood = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.12, 0.34), trimMat)
    dashHood.position.set(driverOffsetX, 1.22, 0.48)
    sprungBody.add(dashHood)

    const clusterScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.46, 0.2),
      new THREE.MeshBasicMaterial({ map: dashTex })
    )
    clusterScreen.position.set(driverOffsetX, 1.16, 0.33)
    clusterScreen.rotation.y = Math.PI
    clusterScreen.rotation.x = 0.2
    sprungBody.add(clusterScreen)

    const consoleBox = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.26, 1.4), trimMat)
    consoleBox.position.set(0, 0.88, -0.1)
    sprungBody.add(consoleBox)

    const shifter = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.18, 8), interiorMat)
    shifter.position.set(0, 1.08, 0.15)
    sprungBody.add(shifter)

    for (const sx of [-0.42, 0.42]) {
      const seatBase = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.14, 0.5), seatMat)
      seatBase.position.set(sx, 0.85, -0.15)
      const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.62, 0.14), seatMat)
      seatBack.position.set(sx, 1.18, -0.38)
      seatBack.rotation.x = -0.15
      sprungBody.add(seatBase, seatBack)
    }

    const steeringPivot = new THREE.Group()
    steeringPivot.position.set(driverOffsetX, 1.12, 0.24)
    steeringPivot.rotation.x = -0.38
    sprungBody.add(steeringPivot)

    const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.022, 10, 28), interiorMat)
    const wheelSpoke = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.04, 0.02), trimMat)
    const wheelHub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 12), interiorMat)
    wheelHub.rotation.x = Math.PI / 2
    steeringPivot.add(wheelRim, wheelSpoke, wheelHub)

    const headLightMat = new THREE.MeshBasicMaterial({ color: 0xffffff })
    const playerTailMat = new THREE.MeshBasicMaterial({ color: 0x7f1d1d })
    const headlightSpot = new THREE.SpotLight(0xfffbeb, 0, 65, Math.PI / 5, 0.4, 1.2)
    headlightSpot.position.set(0, 0.95, 2.0)
    const headlightTarget = new THREE.Object3D()
    headlightTarget.position.set(0, 0.2, 22)
    sprungBody.add(headlightSpot, headlightTarget)
    headlightSpot.target = headlightTarget

    for (const lx of [-0.62, 0.62]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.14, 0.06), headLightMat)
      hl.position.set(lx, 0.72, 2.15)
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.06), playerTailMat)
      tl.position.set(lx, 0.76, -2.15)
      sprungBody.add(hl, tl)
    }

    const tireMeshes: THREE.Mesh[] = []
    const frontWheelPivots: THREE.Group[] = []
    const tireGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.26, 20)
    tireGeo.rotateZ(Math.PI / 2)
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9 })
    const wheelOffsets: [number, number, number][] = [
      [-0.95, 0.36, 1.32],
      [0.95, 0.36, 1.32],
      [-0.95, 0.36, -1.32],
      [0.95, 0.36, -1.32],
    ]
    wheelOffsets.forEach(([wx, wy, wz], idx) => {
      const pivot = new THREE.Group()
      pivot.position.set(wx, wy, wz)
      const tire = new THREE.Mesh(tireGeo, tireMat)
      pivot.add(tire)
      carGroup.add(pivot)
      tireMeshes.push(tire)
      if (idx < 2) frontWheelPivots.push(pivot)
    })

    // =========================================================
    // SHARED HUMAN RIG & RIDE-HAILING PASSENGER SYSTEM
    // =========================================================
    const shirtColors = [
      0xef4444, 0x3b82f6, 0x10b981, 0xf59e0b, 0x8b5cf6, 0xec4899, 0xf8fafc, 0x0f172a, 0x14b8a6,
      0xf97316,
    ]
    const skinTones = [0x5c3824, 0x7c4d34, 0x432818, 0x8d5b4c]

    const createHumanRig = (idx: number, highlight = false): HumanRig => {
      const g = new THREE.Group()
      const skinMat = new THREE.MeshStandardMaterial({ color: skinTones[idx % skinTones.length] })
      const shirtMat = new THREE.MeshStandardMaterial({
        color: highlight ? 0xfacc15 : shirtColors[idx % shirtColors.length],
        emissive: highlight ? 0x854d0e : 0x000000,
        emissiveIntensity: highlight ? 0.55 : 0,
      })
      const pantsMat = new THREE.MeshStandardMaterial({
        color: highlight ? 0x0f172a : idx % 2 === 0 ? 0x1e293b : 0x334155,
      })

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 12), skinMat)
      head.position.y = 1.62

      const torso = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.54, 0.22), shirtMat)
      torso.position.y = 1.18

      const legGeo = new THREE.BoxGeometry(0.13, 0.72, 0.14)
      legGeo.translate(0, -0.36, 0)
      const leftLeg = new THREE.Mesh(legGeo, pantsMat)
      leftLeg.position.set(-0.1, 0.9, 0)
      const rightLeg = new THREE.Mesh(legGeo, pantsMat)
      rightLeg.position.set(0.1, 0.9, 0)

      const armGeo = new THREE.BoxGeometry(0.1, 0.5, 0.1)
      armGeo.translate(0, -0.25, 0)
      const leftArm = new THREE.Mesh(armGeo, skinMat)
      leftArm.position.set(-0.24, 1.42, 0)
      const rightArm = new THREE.Mesh(armGeo, skinMat)
      rightArm.position.set(0.24, 1.42, 0)

      g.add(head, torso, leftLeg, rightLeg, leftArm, rightArm)
      return { group: g, head, torso, leftLeg, rightLeg, leftArm, rightArm }
    }

    const waypointGroup = new THREE.Group()
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
    })
    const waypointRing = new THREE.Mesh(new THREE.RingGeometry(2.6, 3.5, 32), ringMat)
    waypointRing.rotation.x = -Math.PI / 2
    waypointRing.position.y = 0.19

    const beamMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.26,
      side: THREE.DoubleSide,
    })
    const waypointBeam = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 28, 24, 1, true), beamMat)
    waypointBeam.position.y = 14

    waypointGroup.add(waypointRing, waypointBeam)
    scene.add(waypointGroup)

    const riderBeacon = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.32, 0),
      new THREE.MeshBasicMaterial({ color: 0xfacc15 })
    )
    riderBeacon.position.y = 2.35

    let passengerCounter = 1
    let activePassenger: HumanRig = createHumanRig(passengerCounter, true)
    let passengerWalkPhase = 0
    activePassenger.group.add(riderBeacon)
    scene.add(activePassenger.group)

    const setPassengerSeatedPose = (rig: HumanRig, seated: boolean) => {
      if (seated) {
        rig.head.position.set(0, 1.04, 0.02)
        rig.torso.position.set(0, 0.7, -0.02)
        rig.torso.rotation.x = -0.12
        rig.leftLeg.position.set(-0.09, 0.46, 0.06)
        rig.rightLeg.position.set(0.09, 0.46, 0.06)
        rig.leftLeg.rotation.x = -Math.PI / 2
        rig.rightLeg.rotation.x = -Math.PI / 2
        rig.leftArm.position.set(-0.21, 0.9, 0.04)
        rig.rightArm.position.set(0.21, 0.9, 0.04)
        rig.leftArm.rotation.x = -0.55
        rig.rightArm.rotation.x = -0.55
        rig.rightArm.rotation.z = 0
        rig.leftArm.rotation.z = 0
      } else {
        rig.head.position.set(0, 1.62, 0)
        rig.torso.position.set(0, 1.18, 0)
        rig.torso.rotation.x = 0
        rig.leftLeg.position.set(-0.1, 0.9, 0)
        rig.rightLeg.position.set(0.1, 0.9, 0)
        rig.leftLeg.rotation.x = 0
        rig.rightLeg.rotation.x = 0
        rig.leftArm.position.set(-0.24, 1.42, 0)
        rig.rightArm.position.set(0.24, 1.42, 0)
        rig.leftArm.rotation.x = 0
        rig.rightArm.rotation.x = 0
        rig.rightArm.rotation.z = 0
        rig.leftArm.rotation.z = 0
      }
    }

    const assignLocalNairobiWaypoint = (spawnRider: boolean) => {
      const cx = Math.floor(pos.x / tileSize)
      const cz = Math.floor(pos.z / tileSize)
      const candidateRoads: NairobiRoad[] = []
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const t = loadedTiles.get(`${cx + dx}_${cz + dz}`)
          if (t) candidateRoads.push(...t.roads)
        }
      }

      // Pick a road point 140m - 480m away from the car
      let chosenRoad: NairobiRoad | null = null
      let chosenIdx = 0
      for (let attempt = 0; attempt < 40 && candidateRoads.length > 0; attempt++) {
        const r = candidateRoads[Math.floor(Math.random() * candidateRoads.length)]
        if (r.points.length < 2) continue
        const idx = Math.floor(Math.random() * (r.points.length - 1))
        const pt = r.points[idx]
        const dist = Math.hypot(pt.x - pos.x, pt.z - pos.z)
        if (dist >= 120 && dist <= 520) {
          chosenRoad = r
          chosenIdx = idx
          break
        }
      }

      if (!chosenRoad && candidateRoads.length > 0) {
        chosenRoad = candidateRoads[0]
        chosenIdx = 0
      }

      if (chosenRoad && chosenRoad.points.length >= 2) {
        const p1 = chosenRoad.points[chosenIdx]
        const p2 = chosenRoad.points[Math.min(chosenIdx + 1, chosenRoad.points.length - 1)]
        const dx = p2.x - p1.x
        const dz = p2.z - p1.z
        const len = Math.hypot(dx, dz) || 1
        const nx = -dz / len
        const nz = dx / len
        const halfW = (chosenRoad.width || 7) * 0.5

        currentRoadTarget.set(p1.x + nx * (-halfW * 0.45), 0.16, p1.z + nz * (-halfW * 0.45))
        currentCurbTarget.set(p1.x + nx * (-halfW - 0.8), 0.16, p1.z + nz * (-halfW - 0.8))
        currentDestinationName = chosenRoad.name || 'Nairobi Avenue Stage'
      } else {
        currentRoadTarget.set(pos.x + 150, 0.16, pos.z)
        currentCurbTarget.set(pos.x + 150, 0.16, pos.z + 4)
        currentDestinationName = 'Nairobi Stage'
      }

      waypointGroup.position.copy(currentRoadTarget)
      const isPickup = missionState === 'WAITING_PICKUP'
      const hex = isPickup ? 0x10b981 : 0x38bdf8
      ringMat.color.setHex(hex)
      beamMat.color.setHex(hex)

      if (spawnRider) {
        if (activePassenger.group.parent) activePassenger.group.parent.remove(activePassenger.group)
        passengerCounter += 1
        activePassenger = createHumanRig(passengerCounter, true)
        setPassengerSeatedPose(activePassenger, false)
        activePassenger.group.position.copy(currentCurbTarget)
        riderBeacon.visible = true
        activePassenger.group.add(riderBeacon)
        scene.add(activePassenger.group)
      }
    }

    // =========================================================
    // DYNAMIC LOCAL AI TRAFFIC, PEDESTRIANS & KENYA POLICE
    // =========================================================
    const aiCars: AICar[] = []
    const pedestrians: Pedestrian[] = []
    const policeCars: PoliceCar[] = []

    const aiColors = [0xdc2626, 0xf8fafc, 0x334155, 0xf59e0b, 0x059669, 0x7c3aed, 0x0284c7, 0xe11d48]
    const policeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.3, roughness: 0.35 })
    const policeNavyMat = new THREE.MeshStandardMaterial({ color: 0x1e3a8a, metalness: 0.4, roughness: 0.35 })

    // Create 2 Kenya Police Cruisers
    for (let i = 0; i < 2; i++) {
      const g = new THREE.Group()
      const lower = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.62, 4.25), policeWhiteMat)
      lower.position.y = 0.56
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.93, 0.22, 4.28), policeNavyMat)
      stripe.position.y = 0.62
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.56, 2.1), policeWhiteMat)
      cabin.position.set(0, 1.14, -0.15)
      const barBase = new THREE.Mesh(
        new THREE.BoxGeometry(1.1, 0.08, 0.22),
        new THREE.MeshStandardMaterial({ color: 0x0f172a })
      )
      barBase.position.set(0, 1.46, -0.1)

      const redBeacon = new THREE.MeshBasicMaterial({ color: 0x7f1d1d })
      const blueBeacon = new THREE.MeshBasicMaterial({ color: 0x1e3a8a })
      const redLight = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.1, 0.18), redBeacon)
      redLight.position.set(-0.28, 1.51, -0.1)
      const blueLight = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.1, 0.18), blueBeacon)
      blueLight.position.set(0.28, 1.51, -0.1)

      g.add(lower, stripe, cabin, barBase, redLight, blueLight)
      for (const [wx, wy, wz] of wheelOffsets) {
        const tMesh = new THREE.Mesh(tireGeo, tireMat)
        tMesh.position.set(wx * 0.96, wy, wz * 0.95)
        g.add(tMesh)
      }
      scene.add(g)

      policeCars.push({
        mesh: g,
        redBeacon,
        blueBeacon,
        road: null,
        segIdx: 0,
        segT: 0,
        dir: 1,
        speed: 11,
        lane: -2.5,
        heading: 0,
        pos: new THREE.Vector3(0, -50, 0),
        chasing: false,
        halfW: 0.96,
        halfL: 2.12,
      })
    }

    // Create 18 Reusable AI Traffic Cars
    for (let idx = 0; idx < 18; idx++) {
      const g = new THREE.Group()
      const b2 = new THREE.Mesh(
        new THREE.BoxGeometry(1.88, 0.65, 4.15),
        new THREE.MeshStandardMaterial({
          color: aiColors[idx % aiColors.length],
          metalness: 0.35,
          roughness: 0.38,
        })
      )
      b2.position.y = 0.58

      const c2 = new THREE.Mesh(
        new THREE.BoxGeometry(1.62, 0.56, 2.05),
        new THREE.MeshStandardMaterial({ color: 0x1e293b })
      )
      c2.position.set(0, 1.15, -0.15)

      const brakeMat = new THREE.MeshBasicMaterial({ color: 0x7f1d1d })
      const leftSignalMat = new THREE.MeshBasicMaterial({ color: 0x451a03 })
      const rightSignalMat = new THREE.MeshBasicMaterial({ color: 0x451a03 })

      for (const lx of [-0.62, 0.62]) {
        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.13, 0.06), headLightMat)
        hl.position.set(lx, 0.68, 2.08)
        const tl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.13, 0.06), brakeMat)
        tl.position.set(lx, 0.72, -2.08)
        g.add(hl, tl)
      }

      for (const zCorner of [2.07, -2.07]) {
        const sigL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.13, 0.08), leftSignalMat)
        sigL.position.set(0.84, 0.7, zCorner)
        const sigR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.13, 0.08), rightSignalMat)
        sigR.position.set(-0.84, 0.7, zCorner)
        g.add(sigL, sigR)
      }

      g.add(b2, c2)
      for (const [wx, wy, wz] of wheelOffsets) {
        const tMesh = new THREE.Mesh(tireGeo, tireMat)
        tMesh.position.set(wx * 0.96, wy, wz * 0.95)
        g.add(tMesh)
      }
      g.visible = false
      scene.add(g)

      aiCars.push({
        mesh: g,
        brakeMat,
        leftSignalMat,
        rightSignalMat,
        road: { id: 0, name: '', highway: 'primary', width: 8, points: [] },
        segIdx: 0,
        segT: 0,
        dir: idx % 2 === 0 ? 1 : -1,
        speed: 10,
        cruiseSpeed: 9 + (idx % 4) * 2.1,
        lane: idx % 2 === 0 ? -2.2 : 2.2,
        heading: 0,
        pos: new THREE.Vector3(0, -50, 0),
        halfW: 0.96,
        halfL: 2.1,
      })
    }

    // Create 24 Reusable Sidewalk Pedestrians
    for (let i = 0; i < 24; i++) {
      const rig = createHumanRig(i)
      rig.group.visible = false
      scene.add(rig.group)
      pedestrians.push({
        ...rig,
        road: { id: 0, name: '', highway: 'primary', width: 8, points: [] },
        segIdx: 0,
        segT: 0,
        dir: i % 2 === 0 ? 1 : -1,
        sideOffset: i % 2 === 0 ? -4.8 : 4.8,
        speed: 1.15 + (i % 4) * 0.2,
        walkPhase: i * 0.8,
        knockedTimer: 0,
        knockVelX: 0,
        knockVelZ: 0,
      })
    }

    const getNearbyLoadedRoads = (refX: number, refZ: number): NairobiRoad[] => {
      const cx = Math.floor(refX / tileSize)
      const cz = Math.floor(refZ / tileSize)
      const pool: NairobiRoad[] = []
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const t = loadedTiles.get(`${cx + dx}_${cz + dz}`)
          if (t) {
            for (const r of t.roads) {
              if (r.points.length >= 3) pool.push(r)
            }
          }
        }
      }
      return pool
    }

    const assignRoadToAI = (ai: AICar, pool: NairobiRoad[]) => {
      if (pool.length === 0) return
      const r = pool[Math.floor(Math.random() * pool.length)]
      ai.road = r
      ai.segIdx = ai.dir === 1 ? 0 : r.points.length - 2
      ai.segT = 0
      const halfW = (r.width || 7) * 0.5
      ai.lane = ai.dir === 1 ? -halfW * 0.45 : halfW * 0.45
      const p0 = r.points[ai.segIdx]
      ai.pos.set(p0.x, 0.16, p0.z)
      ai.mesh.visible = true
    }

    const assignRoadToPed = (ped: Pedestrian, pool: NairobiRoad[]) => {
      if (pool.length === 0) return
      const r = pool[Math.floor(Math.random() * pool.length)]
      ped.road = r
      ped.segIdx = ped.dir === 1 ? 0 : r.points.length - 2
      ped.segT = Math.random() * 0.8
      const halfW = (r.width || 7) * 0.5
      ped.sideOffset = ped.dir === 1 ? -halfW - 0.65 : halfW + 0.65
      ped.group.visible = true
    }

    // Mirrors
    const rearRT = new THREE.WebGLRenderTarget(320, 120)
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
      const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.03, h + 0.03, 0.03), interiorMat)
      frame.position.set(x, y, z)
      frame.rotation.y = yaw
      sprungBody.add(frame)

      const mirrorGeo = new THREE.PlaneGeometry(w, h)
      const uv = mirrorGeo.attributes.uv
      for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i))

      const glass = new THREE.Mesh(mirrorGeo, new THREE.MeshBasicMaterial({ map: rt.texture }))
      glass.position.set(x, y, z - 0.018)
      glass.rotation.y = yaw
      sprungBody.add(glass)
    }

    makeMirror(rearRT, 0.36, 0.11, -0.05, 1.58, 0.44, Math.PI)
    makeMirror(leftRT, 0.24, 0.14, -1.02, 1.18, 0.48, Math.PI - 0.25)
    makeMirror(rightRT, 0.24, 0.14, 1.02, 1.18, 0.48, Math.PI + 0.25)

    const rearCam = new THREE.PerspectiveCamera(62, 320 / 120, 0.1, 350)
    const leftCam = new THREE.PerspectiveCamera(65, 2, 0.1, 350)
    const rightCam = new THREE.PerspectiveCamera(65, 2, 0.1, 350)
    scene.add(rearCam, leftCam, rightCam)

    const mirrorPixelBuffer = new Uint8Array(320 * 120 * 4)
    const mirrorImageData = new ImageData(320, 120)

    // =========================================================
    // TELEPORT HELPER (From Map Click, Search, or Quick Hub)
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
      lastSafeSpawn.copy(pos)
      lastSafeHeading = heading

      if (camModeRef.current === 'Drone') {
        dronePos.set(snapX, 130, snapZ + 90)
        droneYaw = Math.PI
        dronePitch = -0.65
      }

      updateStreamingTiles(snapX, snapZ, true)
      await new Promise((r) => setTimeout(r, 120))

      const pool = getNearbyLoadedRoads(snapX, snapZ)
      aiCars.forEach((ai) => assignRoadToAI(ai, pool))
      pedestrians.forEach((ped) => assignRoadToPed(ped, pool))
      policeCars.forEach((cop, idx) => {
        if (pool.length > 0) {
          const r = pool[(idx * 5) % pool.length]
          cop.road = r
          cop.segIdx = 0
          cop.segT = 0
          cop.pos.set(r.points[0].x, 0.16, r.points[0].z)
        }
      })

      if (missionState === 'WAITING_PICKUP') {
        assignLocalNairobiWaypoint(true)
      } else {
        assignLocalNairobiWaypoint(false)
      }

      setMapOpen(false)
    }

    teleportFnRef.current = teleportTo

    // =========================================================
    // INITIALIZE GREATER NAIROBI MANIFEST
    // =========================================================
    const initCity = async () => {
      try {
        const res = await fetch('/tiles/nairobi/manifest.json?v=3')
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
    // SIMULATION LOOP
    // =========================================================
    let lastDashUpdate = 0
    let lastMirrorHudUpdate = 0
    let lastHudStreetCheck = 0
    let lastTime = performance.now()
    let lastPedestrianHitTime = 0
    let lastPoliceFineTime = 0
    const chaseCamCurrentPos = new THREE.Vector3(0, 3.8, -8.5)

    const animate = (now: number) => {
      if (cancelled) return
      raf = requestAnimationFrame(animate)

      const dt = Math.min((now - lastTime) / 1000, 0.05)
      lastTime = now
      const strobeRed = Math.floor(now / 140) % 2 === 0
      const isDrone = camModeRef.current === 'Drone'

      // Time-of-Day Lighting
      const tod = timeOfDayRef.current
      if (tod === 'Day') {
        skyColor.lerp(new THREE.Color(0x90ccf4), dt * 3)
        fog.color.copy(skyColor)
        hemiLight.intensity += (0.92 - hemiLight.intensity) * dt * 3
        sun.intensity += (1.65 - sun.intensity) * dt * 3
        sun.color.lerp(new THREE.Color(0xfff7ed), dt * 3)
        headlightSpot.intensity = 0
      } else if (tod === 'Sunset') {
        skyColor.lerp(new THREE.Color(0xf97316), dt * 3)
        fog.color.copy(skyColor)
        hemiLight.intensity += (0.65 - hemiLight.intensity) * dt * 3
        sun.intensity += (1.3 - sun.intensity) * dt * 3
        sun.color.lerp(new THREE.Color(0xfdba74), dt * 3)
        headlightSpot.intensity = 1.5
      } else {
        skyColor.lerp(new THREE.Color(0x090d16), dt * 3)
        fog.color.copy(skyColor)
        hemiLight.intensity += (0.28 - hemiLight.intensity) * dt * 3
        sun.intensity += (0.18 - sun.intensity) * dt * 3
        sun.color.lerp(new THREE.Color(0x93c5fd), dt * 3)
        headlightSpot.intensity = 4.5
      }

      const isDoorBusy = missionState === 'BOARDING' || missionState === 'EXITING'
      let isBraking = false
      let gas = false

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
        fog.near = 280
        fog.far = 1500

        const steerLeft =
          !isDoorBusy && !mapOpenRef.current && (keys['KeyA'] || keys['ArrowLeft'] || keys['a'])
        const steerRight =
          !isDoorBusy && !mapOpenRef.current && (keys['KeyD'] || keys['ArrowRight'] || keys['d'])
        gas =
          !isDoorBusy && !mapOpenRef.current && (keys['KeyW'] || keys['ArrowUp'] || keys['w'])
        const brake =
          !isDoorBusy && !mapOpenRef.current && (keys['KeyS'] || keys['ArrowDown'] || keys['s'])
        const handbrake = !isDoorBusy && !mapOpenRef.current && (keys['Space'] || keys[' '])

        const speedFactor = Math.min(1, Math.abs(speed) / 30)
        const maxSteerAngle = 0.56 * (1 - speedFactor * 0.45)
        const targetSteer = steerLeft ? maxSteerAngle : steerRight ? -maxSteerAngle : 0
        steering += (targetSteer - steering) * Math.min(1, dt * 8.5)

        if (isDoorBusy) {
          speed = 0
          steering = 0
        } else {
          if (gas) speed += (speed < 0 ? 25 : 14.5) * dt
          if (brake) speed -= (speed > 0 ? 23 : 12) * dt
          if (handbrake) speed *= Math.pow(0.05, dt)

          speed -= speed * (0.34 + Math.abs(speed) * 0.005) * dt
          if (Math.abs(speed) < 0.03 && !gas && !brake) speed = 0
          speed = Math.max(-12, Math.min(42, speed))
        }

        isBraking =
          isDoorBusy || (brake && speed > 0.2) || Boolean(handbrake) || (gas && speed < -0.2)
        playerTailMat.color.setHex(isBraking ? 0xff2a2a : tod === 'Night' ? 0xb91c1c : 0x7f1d1d)

        heading += steering * speed * dt * 0.052
        pos.x += Math.sin(heading) * speed * dt
        pos.z += Math.cos(heading) * speed * dt

        speed = resolveStaticCollisions(pos, speed)
        updateStreamingTiles(pos.x, pos.z)
      }

      if (wantedLevel > 0) {
        wantedCooldown -= dt
        if (wantedCooldown <= 0) {
          wantedLevel = Math.max(0, wantedLevel - 1)
          wantedCooldown = 20
        }
      }

      // Web Audio Update
      if (audioInitialized && audioCtx && engineOsc && engineSubOsc && engineGain && screechGain) {
        if (soundMutedRef.current) {
          engineGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.05)
          screechGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.05)
          if (sirenGain) sirenGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.05)
        } else {
          const absSpd = Math.abs(speed)
          const rpmFreq = 44 + (absSpd % 12) * 7.5 + absSpd * 1.4
          engineOsc.frequency.setTargetAtTime(rpmFreq, audioCtx.currentTime, 0.06)
          engineSubOsc.frequency.setTargetAtTime(rpmFreq * 0.5, audioCtx.currentTime, 0.06)
          engineGain.gain.setTargetAtTime(0.035 + (absSpd / 40) * 0.045, audioCtx.currentTime, 0.08)

          const isSliding =
            (Boolean(keys['Space'] || keys[' ']) && absSpd > 5) ||
            (Math.abs(steering) > 0.35 && absSpd > 24)
          screechGain.gain.setTargetAtTime(isSliding ? 0.045 : 0, audioCtx.currentTime, 0.05)

          if (sirenOsc && sirenGain) {
            if (wantedLevel > 0) {
              const wailFreq = 680 + Math.sin(now * 0.008) * 210
              sirenOsc.frequency.setTargetAtTime(wailFreq, audioCtx.currentTime, 0.05)
              sirenGain.gain.setTargetAtTime(0.035, audioCtx.currentTime, 0.08)
            } else {
              sirenGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.08)
            }
          }
        }
      }

      // =========================================================
      // LOCAL SIDEWALK PEDESTRIANS
      // =========================================================
      const refX = isDrone ? dronePos.x : pos.x
      const refZ = isDrone ? dronePos.z : pos.z

      for (const ped of pedestrians) {
        if (
          !ped.group.visible ||
          ped.road.points.length < 2 ||
          Math.hypot(ped.group.position.x - refX, ped.group.position.z - refZ) > 480
        ) {
          const pool = getNearbyLoadedRoads(refX, refZ)
          if (pool.length > 0) assignRoadToPed(ped, pool)
          continue
        }

        const dxCar = ped.group.position.x - pos.x
        const dzCar = ped.group.position.z - pos.z
        const distCar = Math.hypot(dxCar, dzCar)
        const minPedDist = 1.65

        if (distCar < minPedDist) {
          const nx = distCar > 0.001 ? dxCar / distCar : Math.sin(heading)
          const nz = distCar > 0.001 ? dzCar / distCar : Math.cos(heading)
          const overlap = minPedDist - distCar

          ped.group.position.x += nx * (overlap + 0.35)
          ped.group.position.z += nz * (overlap + 0.35)
          pos.x -= nx * (overlap * 0.25)
          pos.z -= nz * (overlap * 0.25)

          if (Math.abs(speed) > 1.8 && ped.knockedTimer <= 0) {
            ped.knockedTimer = 2.6
            ped.knockVelX = nx * Math.min(9, Math.abs(speed) * 0.65)
            ped.knockVelZ = nz * Math.min(9, Math.abs(speed) * 0.65)
            speed *= 0.25
            playBump()

            if (now - lastPedestrianHitTime > 1800) {
              lastPedestrianHitTime = now
              driverRating = Math.max(1.0, +(driverRating - 0.5).toFixed(1))
              wantedLevel = Math.min(3, wantedLevel + 2)
              wantedCooldown = 35
              playChime(false)
              showBanner('HIT & RUN! Kenya Police Dispatched (Wanted ★★)', '#ef4444')
            }
          }
        }

        if (ped.knockedTimer > 0) {
          ped.knockedTimer -= dt
          ped.group.position.x += ped.knockVelX * dt
          ped.group.position.z += ped.knockVelZ * dt
          ped.knockVelX *= Math.pow(0.05, dt)
          ped.knockVelZ *= Math.pow(0.05, dt)
          ped.group.rotation.x = Math.min(Math.PI / 2, ped.group.rotation.x + dt * 8)
          ped.group.position.y = 0.28
        } else {
          ped.group.rotation.x += (0 - ped.group.rotation.x) * Math.min(1, dt * 8)
          ped.group.position.y = 0.16

          const pts = ped.road.points
          const pA = pts[ped.segIdx]
          const pB = pts[ped.segIdx + 1]
          if (pA && pB) {
            const sdx = pB.x - pA.x
            const sdz = pB.z - pA.z
            const sLen = Math.hypot(sdx, sdz) || 1
            ped.segT += (ped.dir * ped.speed * dt) / sLen

            if (ped.segT >= 1) {
              ped.segT = 0
              ped.segIdx++
              if (ped.segIdx >= pts.length - 1) ped.dir = -1
              ped.segIdx = Math.max(0, Math.min(pts.length - 2, ped.segIdx))
            } else if (ped.segT < 0) {
              ped.segT = 1
              ped.segIdx--
              if (ped.segIdx < 0) ped.dir = 1
              ped.segIdx = Math.max(0, Math.min(pts.length - 2, ped.segIdx))
            }

            const curA = pts[ped.segIdx]
            const curB = pts[ped.segIdx + 1]
            const cdx = curB.x - curA.x
            const cdz = curB.z - curA.z
            const cLen = Math.hypot(cdx, cdz) || 1
            const nx = -cdz / cLen
            const nz = cdx / cLen

            ped.group.position.set(
              curA.x + cdx * ped.segT + nx * ped.sideOffset,
              0.16,
              curA.z + cdz * ped.segT + nz * ped.sideOffset
            )
            ped.group.rotation.y = Math.atan2(cdx * ped.dir, cdz * ped.dir)
          }

          ped.walkPhase += dt * ped.speed * 5.2
          const swing = Math.sin(ped.walkPhase) * 0.55
          ped.leftLeg.rotation.x = swing
          ped.rightLeg.rotation.x = -swing
          ped.leftArm.rotation.x = -swing * 0.75
          ped.rightArm.rotation.x = swing * 0.75
        }
      }

      // =========================================================
      // KENYA POLICE PATROL & PURSUIT UNITS
      // =========================================================
      for (let idx = 0; idx < policeCars.length; idx++) {
        const cop = policeCars[idx]
        cop.chasing = wantedLevel > 0

        if (!cop.road || cop.road.points.length < 2 || cop.pos.distanceTo(pos) > 550) {
          const pool = getNearbyLoadedRoads(pos.x, pos.z)
          if (pool.length > 0) {
            const r = pool[(idx * 7) % pool.length]
            cop.road = r
            cop.segIdx = 0
            cop.segT = 0
            cop.pos.set(r.points[0].x, 0.16, r.points[0].z)
          }
        }

        if (!cop.chasing) {
          cop.redBeacon.color.setHex(0x7f1d1d)
          cop.blueBeacon.color.setHex(0x1e3a8a)

          if (cop.road && cop.road.points.length >= 2) {
            const pts = cop.road.points
            const pA = pts[cop.segIdx]
            const pB = pts[cop.segIdx + 1]
            const sdx = pB.x - pA.x
            const sdz = pB.z - pA.z
            const sLen = Math.hypot(sdx, sdz) || 1
            cop.segT += (cop.dir * 10.5 * dt) / sLen
            if (cop.segT >= 1 || cop.segT < 0) {
              cop.segIdx += cop.dir
              cop.segT = cop.dir === 1 ? 0 : 1
              if (cop.segIdx >= pts.length - 1 || cop.segIdx < 0) {
                cop.dir = cop.dir === 1 ? -1 : 1
                cop.segIdx = Math.max(0, Math.min(pts.length - 2, cop.segIdx))
              }
            }
            const curA = pts[cop.segIdx]
            const curB = pts[cop.segIdx + 1]
            const cdx = curB.x - curA.x
            const cdz = curB.z - curA.z
            const cLen = Math.hypot(cdx, cdz) || 1
            const nx = -cdz / cLen
            const nz = cdx / cLen
            cop.pos.set(
              curA.x + cdx * cop.segT + nx * (-2.2 * cop.dir),
              0.16,
              curA.z + cdz * cop.segT + nz * (-2.2 * cop.dir)
            )
            cop.heading = Math.atan2(cdx * cop.dir, cdz * cop.dir)
          }
        } else {
          cop.redBeacon.color.setHex(strobeRed ? 0xff1e1e : 0x450a0a)
          cop.blueBeacon.color.setHex(!strobeRed ? 0x3b82f6 : 0x172554)

          const flankOffset = idx === 0 ? -3.2 : 3.2
          const targetX = pos.x + Math.cos(heading) * flankOffset - Math.sin(heading) * 6
          const targetZ = pos.z - Math.sin(heading) * flankOffset - Math.cos(heading) * 6
          const dx = targetX - cop.pos.x
          const dz = targetZ - cop.pos.z
          const dist = Math.hypot(dx, dz) || 1

          const desiredHeading = Math.atan2(dx, dz)
          let diff = desiredHeading - cop.heading
          while (diff > Math.PI) diff -= Math.PI * 2
          while (diff < -Math.PI) diff += Math.PI * 2
          cop.heading += diff * Math.min(1, dt * 4)

          const pursuitSpeed = dist > 10 ? 23 + wantedLevel * 2 : Math.max(0, Math.abs(speed) * 0.9)
          cop.pos.x += Math.sin(cop.heading) * pursuitSpeed * dt
          cop.pos.z += Math.cos(cop.heading) * pursuitSpeed * dt
          resolveStaticCollisions(cop.pos, pursuitSpeed)

          if (pos.distanceTo(cop.pos) < 6.5 && Math.abs(speed) < 3.5 && now - lastPoliceFineTime > 5000) {
            lastPoliceFineTime = now
            const fine = wantedLevel * 1000
            earnings = Math.max(0, earnings - fine)
            wantedLevel = 0
            speed = 0
            playChime(false)
            showBanner(`PULLED OVER! Paid KES ${fine.toLocaleString()} Traffic Fine`, '#fbbf24')
          }
        }

        const mtv = resolveOBBCollision(
          { x: pos.x, z: pos.z, heading, halfW: playerHalfW, halfL: playerHalfL },
          { x: cop.pos.x, z: cop.pos.z, heading: cop.heading, halfW: cop.halfW, halfL: cop.halfL }
        )
        if (mtv) {
          pos.x += mtv.x * 0.7
          pos.z += mtv.z * 0.7
          cop.pos.x -= mtv.x * 0.3
          cop.pos.z -= mtv.z * 0.3
          if (Math.abs(speed) > 3) playBump()
          speed *= 0.45
          if (wantedLevel === 0) {
            wantedLevel = 1
            wantedCooldown = 25
            showBanner('You Hit a Police Cruiser! Wanted ★', '#ef4444')
          }
        }

        cop.mesh.position.copy(cop.pos)
        cop.mesh.rotation.y = cop.heading
      }

      // =========================================================
      // RIDE-HAILING PASSENGER BOARDING, TRANSIT & DROPOFF
      // =========================================================
      const forward = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading))
      const localPlusX = new THREE.Vector3(Math.cos(heading), 0, -Math.sin(heading))

      if (missionState === 'WAITING_PICKUP' || missionState === 'IN_TRANSIT') {
        missionTimer -= dt
        if (missionTimer <= 0) {
          missionState = 'WAITING_PICKUP'
          missionTimer = 65
          driverRating = Math.max(1.0, +(driverRating - 0.2).toFixed(1))
          playChime(false)
          showBanner('Fare Timed Out! New Rider Assigned', '#f59e0b')
          assignLocalNairobiWaypoint(true)
        }
      }

      waypointRing.rotation.z += dt * 1.8
      riderBeacon.rotation.y += dt * 3.0
      riderBeacon.position.y = 2.35 + Math.sin(now * 0.006) * 0.14
      const distToWaypoint = pos.distanceTo(waypointGroup.position)

      if (missionState === 'WAITING_PICKUP') {
        const dxToCar = pos.x - activePassenger.group.position.x
        const dzToCar = pos.z - activePassenger.group.position.z
        activePassenger.group.rotation.y = Math.atan2(dxToCar, dzToCar)

        if (distToWaypoint < 40) {
          activePassenger.rightArm.rotation.z = -2.5 + Math.sin(now * 0.015) * 0.4
        } else {
          activePassenger.rightArm.rotation.z = 0
        }

        if (distToWaypoint < 7.0 && Math.abs(speed) < 3.5) {
          missionState = 'BOARDING'
          boardingTimer = 2.5
          speed = 0
          activePassenger.rightArm.rotation.z = 0
          showBanner('Passenger Boarding...', '#10b981')
        }
      } else if (missionState === 'BOARDING') {
        boardingTimer -= dt
        const doorWorldPos = pos
          .clone()
          .add(localPlusX.clone().multiplyScalar(0.95))
          .add(forward.clone().multiplyScalar(-0.1))
        doorWorldPos.y = 0.16

        const dx = doorWorldPos.x - activePassenger.group.position.x
        const dz = doorWorldPos.z - activePassenger.group.position.z
        const distDoor = Math.hypot(dx, dz)

        if (distDoor > 0.35 && boardingTimer > 0) {
          const step = Math.min(distDoor, 2.8 * dt)
          activePassenger.group.position.x += (dx / distDoor) * step
          activePassenger.group.position.z += (dz / distDoor) * step
          activePassenger.group.rotation.y = Math.atan2(dx, dz)

          passengerWalkPhase += dt * 12
          const swing = Math.sin(passengerWalkPhase) * 0.6
          activePassenger.leftLeg.rotation.x = swing
          activePassenger.rightLeg.rotation.x = -swing
          activePassenger.leftArm.rotation.x = -swing * 0.7
          activePassenger.rightArm.rotation.x = swing * 0.7
        } else {
          riderBeacon.visible = false
          scene.remove(activePassenger.group)
          sprungBody.add(activePassenger.group)
          activePassenger.group.position.set(0.42, 0.56, -0.14)
          activePassenger.group.rotation.set(0, 0, 0)
          setPassengerSeatedPose(activePassenger, true)

          missionState = 'IN_TRANSIT'
          assignLocalNairobiWaypoint(false)
          const tripDist = waypointGroup.position.distanceTo(pos)
          currentFareReward = Math.round(350 + tripDist * 2.4)
          missionTimer = Math.max(45, Math.round(tripDist * 0.45))
          playChime(true)
          showBanner(`Passenger Seated! Drive to ${currentDestinationName}`, '#38bdf8')
        }
      } else if (missionState === 'IN_TRANSIT') {
        if (distToWaypoint < 7.0 && Math.abs(speed) < 3.5) {
          missionState = 'EXITING'
          speed = 0

          sprungBody.remove(activePassenger.group)
          scene.add(activePassenger.group)
          const doorWorldPos = pos
            .clone()
            .add(localPlusX.clone().multiplyScalar(1.05))
            .add(forward.clone().multiplyScalar(-0.1))
          doorWorldPos.y = 0.16
          activePassenger.group.position.copy(doorWorldPos)
          setPassengerSeatedPose(activePassenger, false)

          exitingTargetPos.copy(currentCurbTarget)
          exitingWalkTimer = 2.2
          showBanner('Passenger Exiting...', '#38bdf8')
        }
      } else if (missionState === 'EXITING') {
        exitingWalkTimer -= dt
        const dx = exitingTargetPos.x - activePassenger.group.position.x
        const dz = exitingTargetPos.z - activePassenger.group.position.z
        const distCurb = Math.hypot(dx, dz)

        if (distCurb > 0.35 && exitingWalkTimer > 0) {
          const step = Math.min(distCurb, 2.8 * dt)
          activePassenger.group.position.x += (dx / distCurb) * step
          activePassenger.group.position.z += (dz / distCurb) * step
          activePassenger.group.rotation.y = Math.atan2(dx, dz)

          passengerWalkPhase += dt * 12
          const swing = Math.sin(passengerWalkPhase) * 0.6
          activePassenger.leftLeg.rotation.x = swing
          activePassenger.rightLeg.rotation.x = -swing
          activePassenger.leftArm.rotation.x = -swing * 0.7
          activePassenger.rightArm.rotation.x = swing * 0.7
        } else {
          const tip = Math.round(currentFareReward * (driverRating / 5) * 0.25)
          earnings += currentFareReward + tip
          completedTrips += 1
          driverRating = Math.min(5.0, +(driverRating + 0.05).toFixed(2))
          missionState = 'WAITING_PICKUP'
          missionTimer = 65
          playChime(true)
          showBanner(`Trip Complete! +KES ${currentFareReward + tip} Earned`, '#10b981')
          assignLocalNairobiWaypoint(true)
        }
      }

      // =========================================================
      // LOCAL AI TRAFFIC ON REAL NAIROBI ROADS + OBB COLLISIONS
      // =========================================================
      for (let i = 0; i < aiCars.length; i++) {
        const ai = aiCars[i]
        if (
          !ai.mesh.visible ||
          ai.road.points.length < 2 ||
          Math.hypot(ai.pos.x - refX, ai.pos.z - refZ) > 650
        ) {
          const pool = getNearbyLoadedRoads(refX, refZ)
          if (pool.length > 0) assignRoadToAI(ai, pool)
          continue
        }

        const aiForward = new THREE.Vector3(Math.sin(ai.heading), 0, Math.cos(ai.heading))
        let desiredSpeed = ai.cruiseSpeed

        const toPlayer = new THREE.Vector3().subVectors(pos, ai.pos)
        const forwardDistPlayer = toPlayer.dot(aiForward)
        const lateralDistPlayer = Math.abs(toPlayer.x * aiForward.z - toPlayer.z * aiForward.x)
        if (forwardDistPlayer > 0 && forwardDistPlayer < 16 && lateralDistPlayer < 2.3) {
          desiredSpeed = forwardDistPlayer < 8 ? 0 : Math.min(desiredSpeed, Math.max(0, speed * 0.85))
        }

        const isAIBraking = desiredSpeed < ai.speed - 0.5 || ai.speed < 0.3
        ai.brakeMat.color.setHex(isAIBraking ? 0xff2a2a : 0x7f1d1d)
        ai.speed += (desiredSpeed - ai.speed) * Math.min(1, dt * 1.4)
        ai.speed = Math.max(0, ai.speed)

        const pts = ai.road.points
        const pA = pts[ai.segIdx]
        const pB = pts[ai.segIdx + 1]
        if (pA && pB) {
          const sdx = pB.x - pA.x
          const sdz = pB.z - pA.z
          const sLen = Math.hypot(sdx, sdz) || 1
          ai.segT += (ai.dir * ai.speed * dt) / sLen

          if (ai.segT >= 1) {
            ai.segT = 0
            ai.segIdx++
            if (ai.segIdx >= pts.length - 1) {
              const pool = getNearbyLoadedRoads(refX, refZ)
              assignRoadToAI(ai, pool)
              continue
            }
          } else if (ai.segT < 0) {
            ai.segT = 1
            ai.segIdx--
            if (ai.segIdx < 0) {
              const pool = getNearbyLoadedRoads(refX, refZ)
              assignRoadToAI(ai, pool)
              continue
            }
          }

          const curA = pts[ai.segIdx]
          const curB = pts[ai.segIdx + 1]
          const cdx = curB.x - curA.x
          const cdz = curB.z - curA.z
          const cLen = Math.hypot(cdx, cdz) || 1
          const nx = -cdz / cLen
          const nz = cdx / cLen

          ai.pos.set(
            curA.x + cdx * ai.segT + nx * ai.lane,
            0.16,
            curA.z + cdz * ai.segT + nz * ai.lane
          )
          ai.heading = Math.atan2(cdx * ai.dir, cdz * ai.dir)
        }

        const mtv = resolveOBBCollision(
          { x: pos.x, z: pos.z, heading, halfW: playerHalfW, halfL: playerHalfL },
          { x: ai.pos.x, z: ai.pos.z, heading: ai.heading, halfW: ai.halfW, halfL: ai.halfL }
        )
        if (mtv) {
          pos.x += mtv.x * 0.75
          pos.z += mtv.z * 0.75
          ai.pos.x -= mtv.x * 0.25
          ai.pos.z -= mtv.z * 0.25
          if (Math.abs(speed) > 3) {
            playBump()
            driverRating = Math.max(1.0, +(driverRating - 0.1).toFixed(1))
          }
          speed *= 0.5
          ai.speed *= 0.4
        }

        ai.mesh.position.copy(ai.pos)
        ai.mesh.rotation.y = ai.heading
      }

      // Apply Player Transform & Suspension
      carGroup.position.copy(pos)
      carGroup.rotation.y = heading

      const targetRoll = -steering * (speed / 32) * 0.065
      const targetPitch = isBraking ? 0.025 : gas && speed > 1 ? -0.018 : 0
      sprungBody.rotation.z += (targetRoll - sprungBody.rotation.z) * Math.min(1, dt * 8)
      sprungBody.rotation.x += (targetPitch - sprungBody.rotation.x) * Math.min(1, dt * 8)

      steeringPivot.rotation.z = -steering * 2.2
      for (const fp of frontWheelPivots) fp.rotation.y = steering * 0.75
      for (const tire of tireMeshes) tire.rotation.x += (speed * dt) / 0.36

      // Non-Drone Camera Modes
      if (camModeRef.current === 'Cockpit') {
        const eyePos = pos
          .clone()
          .add(new THREE.Vector3(0, 1.36, 0))
          .add(localPlusX.clone().multiplyScalar(driverOffsetX))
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
        const desiredChasePos = pos
          .clone()
          .add(new THREE.Vector3(0, 3.6, 0))
          .add(forward.clone().multiplyScalar(-8.2))
        chaseCamCurrentPos.lerp(desiredChasePos, Math.min(1, dt * 10))
        camera.position.copy(chaseCamCurrentPos)
        camera.lookAt(
          pos.clone().add(new THREE.Vector3(0, 1.15, 0)).add(forward.clone().multiplyScalar(3))
        )
      }

      // Render Mirrors
      const setMirrorCam = (cam: THREE.PerspectiveCamera, offset: THREE.Vector3, yaw: number) => {
        cam.position.copy(pos).add(offset)
        cam.rotation.set(0, heading + yaw, 0, 'YXZ')
      }

      setMirrorCam(
        rearCam,
        new THREE.Vector3(0, 1.52, 0).add(forward.clone().multiplyScalar(-1.6)),
        Math.PI
      )
      setMirrorCam(
        leftCam,
        localPlusX.clone().multiplyScalar(-1.05).add(new THREE.Vector3(0, 1.2, 0)),
        Math.PI + 0.35
      )
      setMirrorCam(
        rightCam,
        localPlusX.clone().multiplyScalar(1.05).add(new THREE.Vector3(0, 1.2, 0)),
        Math.PI - 0.35
      )

      renderer.setRenderTarget(rearRT)
      renderer.render(scene, rearCam)
      if (camModeRef.current === 'Cockpit') {
        renderer.setRenderTarget(leftRT)
        renderer.render(scene, leftCam)
        renderer.setRenderTarget(rightRT)
        renderer.render(scene, rightCam)
      }
      renderer.setRenderTarget(null)
      renderer.render(scene, camera)

      if (now - lastMirrorHudUpdate > 33 && mirrorCanvasRef.current) {
        lastMirrorHudUpdate = now
        const mCtx = mirrorCanvasRef.current.getContext('2d')
        if (mCtx) {
          renderer.readRenderTargetPixels(rearRT, 0, 0, 320, 120, mirrorPixelBuffer)
          const dst = mirrorImageData.data
          for (let y = 0; y < 120; y++) {
            const srcRow = (119 - y) * 320 * 4
            const dstRow = y * 320 * 4
            for (let x = 0; x < 320; x++) {
              const sIdx = srcRow + (319 - x) * 4
              const dIdx = dstRow + x * 4
              dst[dIdx] = mirrorPixelBuffer[sIdx]
              dst[dIdx + 1] = mirrorPixelBuffer[sIdx + 1]
              dst[dIdx + 2] = mirrorPixelBuffer[sIdx + 2]
              dst[dIdx + 3] = 255
            }
          }
          mCtx.putImageData(mirrorImageData, 0, 0)
        }
      }

      // =========================================================
      // LIVE GPS RADAR MINIMAP WITH ROUTE GUIDE & EDGE POINTER
      // =========================================================
      if (minimapCanvasRef.current) {
        const mmCtx = minimapCanvasRef.current.getContext('2d')
        if (mmCtx) {
          const size = 164
          const half = size / 2
          const scale = 0.24
          const wp = waypointGroup.position
          const activeRouteColor = missionState === 'WAITING_PICKUP' ? '#10b981' : '#38bdf8'
          const mapCenterX = isDrone ? dronePos.x : pos.x
          const mapCenterZ = isDrone ? dronePos.z : pos.z
          const mapRot = isDrone ? droneYaw : heading

          mmCtx.clearRect(0, 0, size, size)
          mmCtx.save()
          mmCtx.beginPath()
          mmCtx.arc(half, half, half - 2, 0, Math.PI * 2)
          mmCtx.clip()

          mmCtx.fillStyle = '#090f1a'
          mmCtx.fillRect(0, 0, size, size)

          mmCtx.translate(half, half)
          mmCtx.rotate(mapRot - Math.PI)
          mmCtx.scale(scale, scale)
          mmCtx.translate(-mapCenterX, -mapCenterZ)

          // Draw nearby Nairobi tile buildings & roads
          const tx0 = Math.floor(mapCenterX / tileSize)
          const tz0 = Math.floor(mapCenterZ / tileSize)
          mmCtx.fillStyle = 'rgba(148, 163, 184, 0.28)'
          for (let dx = -1; dx <= 1; dx++) {
            for (let dz = -1; dz <= 1; dz++) {
              const tile = loadedTiles.get(`${tx0 + dx}_${tz0 + dz}`)
              if (!tile) continue
              for (const b of tile.buildings) {
                mmCtx.fillRect(b.cx - b.w / 2, b.cz - b.d / 2, b.w, b.d)
              }
            }
          }

          mmCtx.strokeStyle = '#38bdf8'
          mmCtx.lineWidth = 7
          for (let dx = -1; dx <= 1; dx++) {
            for (let dz = -1; dz <= 1; dz++) {
              const tile = loadedTiles.get(`${tx0 + dx}_${tz0 + dz}`)
              if (!tile) continue
              for (const r of tile.roads) {
                if (r.points.length < 2) continue
                mmCtx.beginPath()
                r.points.forEach((pt, i) => {
                  if (i === 0) mmCtx.moveTo(pt.x, pt.z)
                  else mmCtx.lineTo(pt.x, pt.z)
                })
                mmCtx.stroke()
              }
            }
          }

          // GPS Line from Car to Active Passenger / Dropoff
          mmCtx.save()
          mmCtx.strokeStyle = activeRouteColor
          mmCtx.lineWidth = 8
          mmCtx.setLineDash([14, 10])
          mmCtx.beginPath()
          mmCtx.moveTo(pos.x, pos.z)
          mmCtx.lineTo(wp.x, wp.z)
          mmCtx.stroke()
          mmCtx.restore()

          // AI Traffic Dots
          for (const ai of aiCars) {
            if (!ai.mesh.visible) continue
            mmCtx.fillStyle = '#fbbf24'
            mmCtx.beginPath()
            mmCtx.arc(ai.pos.x, ai.pos.z, 6, 0, Math.PI * 2)
            mmCtx.fill()
          }

          // Police Dots
          for (const cop of policeCars) {
            mmCtx.fillStyle = strobeRed ? '#ef4444' : '#3b82f6'
            mmCtx.beginPath()
            mmCtx.arc(cop.pos.x, cop.pos.z, 8, 0, Math.PI * 2)
            mmCtx.fill()
          }

          // Destination Circle
          mmCtx.fillStyle = activeRouteColor
          mmCtx.beginPath()
          mmCtx.arc(wp.x, wp.z, 13, 0, Math.PI * 2)
          mmCtx.fill()

          mmCtx.restore()

          // Edge Pointer Arrow
          const relX = (wp.x - mapCenterX) * scale
          const relZ = (wp.z - mapCenterZ) * scale
          const rotAngle = mapRot - Math.PI
          const screenX = relX * Math.cos(rotAngle) - relZ * Math.sin(rotAngle)
          const screenY = relX * Math.sin(rotAngle) + relZ * Math.cos(rotAngle)
          const screenDist = Math.hypot(screenX, screenY)

          if (screenDist > half - 14) {
            const edgeAngle = Math.atan2(screenY, screenX)
            const edgeR = half - 11
            const px = half + Math.cos(edgeAngle) * edgeR
            const py = half + Math.sin(edgeAngle) * edgeR

            mmCtx.save()
            mmCtx.translate(px, py)
            mmCtx.rotate(edgeAngle)
            mmCtx.fillStyle = activeRouteColor
            mmCtx.beginPath()
            mmCtx.moveTo(7, 0)
            mmCtx.lineTo(-5, -5)
            mmCtx.lineTo(-3, 0)
            mmCtx.lineTo(-5, 5)
            mmCtx.closePath()
            mmCtx.fill()
            mmCtx.restore()
          }

          // Center Arrow
          mmCtx.save()
          mmCtx.translate(half, half)
          mmCtx.fillStyle = '#ffffff'
          mmCtx.beginPath()
          mmCtx.moveTo(0, -7)
          mmCtx.lineTo(5, 6)
          mmCtx.lineTo(0, 3)
          mmCtx.lineTo(-5, 6)
          mmCtx.closePath()
          mmCtx.fill()
          mmCtx.restore()
        }
      }

      const kmh = Math.round(Math.abs(speed * 3.6))
      const gearLabel = speed < -0.2 ? 'R' : kmh === 0 ? 'P' : 'D'
      if (speedRef.current) speedRef.current.textContent = String(kmh)
      if (gearRef.current) gearRef.current.textContent = gearLabel
      if (altRef.current) altRef.current.textContent = `${Math.round(dronePos.y)} m`
      if (earningsRef.current) earningsRef.current.textContent = earnings.toLocaleString()
      if (tripsRef.current) tripsRef.current.textContent = String(completedTrips)
      if (ratingRef.current) ratingRef.current.textContent = driverRating.toFixed(1)
      if (wantedRef.current) {
        wantedRef.current.textContent = wantedLevel === 0 ? 'CLEAR' : '★'.repeat(wantedLevel)
        wantedRef.current.style.color = wantedLevel === 0 ? '#10b981' : '#ef4444'
      }
      if (timerRef.current) timerRef.current.textContent = `${Math.max(0, Math.ceil(missionTimer))}s`
      if (destinationLabelRef.current) {
        const prefix =
          missionState === 'WAITING_PICKUP' || missionState === 'BOARDING' ? 'PICKUP:' : 'DROP-OFF:'
        const distMeters = Math.round(distToWaypoint)
        destinationLabelRef.current.textContent = `${prefix} ${currentDestinationName} (${distMeters}m)`
        destinationLabelRef.current.style.color =
          missionState === 'WAITING_PICKUP' || missionState === 'BOARDING' ? '#10b981' : '#38bdf8'
      }

      if (now - lastDashUpdate > 75) {
        updateDashDisplay(kmh, gearLabel)
        lastDashUpdate = now
      }

      if (now - lastHudStreetCheck > 600) {
        lastHudStreetCheck = now
        if (coordsRef.current) {
          coordsRef.current.textContent = `X: ${Math.round(refX)}m  Z: ${Math.round(refZ)}m`
        }
        const tx = Math.floor(refX / tileSize)
        const tz = Math.floor(refZ / tileSize)
        const tile = loadedTiles.get(`${tx}_${tz}`)
        if (tile && streetRef.current) {
          let bestName = ''
          let bestDist = isDrone ? 220 : 60
          for (const r of tile.roads) {
            if (!r.name) continue
            for (const pt of r.points) {
              const d = Math.hypot(pt.x - refX, pt.z - refZ)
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
      if (audioCtx) audioCtx.close().catch(() => {})
      rearRT.dispose()
      leftRT.dispose()
      rightRT.dispose()
      dashTex.dispose()
      renderer.dispose()
      mount.innerHTML = ''
    }
  }, [])

  // Render Full Greater Nairobi GPS Map (M Key)
  useEffect(() => {
    if (!mapOpen) return
    let active = true

    const renderFullMap = async () => {
      const res = await fetch('/tiles/nairobi/manifest.json?v=3')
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

  const toggleMute = () => {
    const next = !soundMutedRef.current
    soundMutedRef.current = next
    setSoundMuted(next)
  }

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
        fontFamily: 'system-ui, -apple-system, sans-serif',
        cursor: camMode === 'Drone' && !mapOpen ? 'grab' : 'default',
      }}
    >
      <div ref={mountRef} style={{ width: '100%', height: '100%' }} />

      {/* Top-Left Street, Status & Controls */}
      <div
        style={{
          position: 'absolute',
          top: 16,
          left: 16,
          color: 'white',
          background: 'rgba(10, 15, 25, 0.78)',
          backdropFilter: 'blur(8px)',
          padding: '12px 16px',
          borderRadius: 12,
          border: '1px solid rgba(255,255,255,0.12)',
          maxWidth: 360,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <span ref={streetRef} style={{ fontWeight: 800, fontSize: 15 }}>
            Nairobi CBD
          </span>
          <button
            onClick={toggleMute}
            style={{
              background: 'rgba(255,255,255,0.1)',
              border: '1px solid rgba(255,255,255,0.18)',
              color: '#e2e8f0',
              borderRadius: 6,
              padding: '2px 8px',
              fontSize: 11,
              cursor: 'pointer',
            }}
          >
            {soundMuted ? 'Audio Off' : 'Audio On'}
          </button>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#38bdf8', marginTop: 2 }}>
          <span>{status}</span>
          <span ref={coordsRef} style={{ color: '#94a3b8', fontFamily: 'monospace' }}>
            X: 0m Z: 0m
          </span>
        </div>

        {camMode === 'Drone' ? (
          <div style={{ fontSize: 12, color: '#cbd5e1', marginTop: 6, lineHeight: 1.5 }}>
            <b>WASD</b> Fly · <b>E/Space</b> Up · <b>Q/Shift</b> Down · <b>Drag</b> Look ·{' '}
            <b>Scroll</b> Speed · <b>M</b> Map · <b>C</b> Cam:{' '}
            <span style={{ color: '#facc15', fontWeight: 700 }}>Drone</span>
          </div>
        ) : (
          <div style={{ fontSize: 12, color: '#cbd5e1', marginTop: 6, lineHeight: 1.5 }}>
            <b>W/S</b> Gas & Brake · <b>A/D</b> Steer · <b>Space</b> Handbrake · <b>H</b> Horn
            <br />
            <b>C</b> Cam (<span style={{ color: '#38bdf8', fontWeight: 700 }}>{camMode}</span>) ·{' '}
            <b>T</b> Sky (<span style={{ color: '#fbbf24', fontWeight: 700 }}>{timeOfDay}</span>) ·{' '}
            <b>M</b> Map · <b>R</b> Reset
          </div>
        )}
      </div>

      {/* Top-Center Optical Rearview Mirror */}
      <div
        style={{
          position: 'absolute',
          top: 14,
          left: '50%',
          transform: 'translateX(-50%)',
          background: '#0f172a',
          padding: '4px 4px 2px 4px',
          borderRadius: 12,
          border: '2px solid #334155',
          boxShadow: '0 10px 25px rgba(0,0,0,0.55)',
          textAlign: 'center',
        }}
      >
        <canvas
          ref={mirrorCanvasRef}
          width={320}
          height={120}
          style={{
            width: 260,
            height: 78,
            borderRadius: 8,
            display: 'block',
            background: '#020617',
          }}
        />
        <div style={{ fontSize: 9, letterSpacing: 1.4, color: '#64748b', marginTop: 2 }}>
          REARVIEW
        </div>
      </div>

      {/* Top-Right Ride-Hailing & Kenya Police HUD */}
      <div
        style={{
          position: 'absolute',
          top: 16,
          right: 16,
          color: 'white',
          background: 'rgba(10, 15, 25, 0.78)',
          backdropFilter: 'blur(8px)',
          padding: '12px 16px',
          borderRadius: 12,
          border: '1px solid rgba(255,255,255,0.12)',
          minWidth: 235,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#94a3b8' }}>
          <span>EARNINGS</span>
          <span>RATING</span>
          <span>POLICE</span>
        </div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'baseline',
            marginTop: 2,
          }}
        >
          <span style={{ fontSize: 17, fontWeight: 800, color: '#10b981' }}>
            KES <span ref={earningsRef}>1,500</span>
          </span>
          <span style={{ fontSize: 15, fontWeight: 700, color: '#fbbf24' }}>
            <span ref={ratingRef}>5.0</span> ★
          </span>
          <span ref={wantedRef} style={{ fontSize: 13, fontWeight: 800, color: '#10b981' }}>
            CLEAR
          </span>
        </div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: 12,
            color: '#cbd5e1',
            marginTop: 8,
            paddingTop: 6,
            borderTop: '1px solid rgba(255,255,255,0.1)',
          }}
        >
          <span>
            Trips: <b ref={tripsRef}>0</b>
          </span>
          <span>
            Timer: <b ref={timerRef} style={{ color: '#38bdf8' }}>65s</b>
          </span>
        </div>
      </div>

      {/* Center Status Toast */}
      <div
        ref={statusBannerRef}
        style={{
          position: 'absolute',
          top: 122,
          left: '50%',
          transform: 'translateX(-50%)',
          background: 'rgba(10, 15, 25, 0.85)',
          padding: '8px 18px',
          borderRadius: 999,
          border: '1px solid rgba(255,255,255,0.16)',
          fontSize: 13,
          fontWeight: 700,
          opacity: 0,
          transition: 'opacity 0.25s ease',
          pointerEvents: 'none',
          whiteSpace: 'nowrap',
        }}
      />

      {/* Bottom-Left GPS Radar Minimap + Active Destination Label */}
      <div
        style={{
          position: 'absolute',
          bottom: 20,
          left: 20,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          gap: 8,
        }}
      >
        <div
          ref={destinationLabelRef}
          style={{
            background: 'rgba(10, 15, 25, 0.82)',
            backdropFilter: 'blur(8px)',
            padding: '5px 12px',
            borderRadius: 8,
            border: '1px solid rgba(255,255,255,0.14)',
            fontSize: 12,
            fontWeight: 700,
            color: '#10b981',
          }}
        >
          PICKUP: Nairobi Stage
        </div>
        <div
          onClick={() => setMapOpen(true)}
          title="Click or press M for Full Nairobi Map"
          style={{
            position: 'relative',
            width: 164,
            height: 164,
            borderRadius: '50%',
            border: '3px solid rgba(56, 189, 248, 0.55)',
            boxShadow: '0 8px 24px rgba(0,0,0,0.6)',
            overflow: 'hidden',
            background: '#090f1a',
            cursor: 'pointer',
          }}
        >
          <canvas ref={minimapCanvasRef} width={164} height={164} />
          <div
            style={{
              position: 'absolute',
              bottom: 6,
              width: '100%',
              textAlign: 'center',
              fontSize: 9,
              fontWeight: 800,
              color: '#e2e8f0',
              textShadow: '0 1px 3px #000',
            }}
          >
            PRESS M · MAP
          </div>
        </div>
      </div>

      {/* Bottom-Right Digital Speedometer / Sky Altitude */}
      <div
        style={{
          position: 'absolute',
          bottom: 20,
          right: 20,
          color: 'white',
          background: 'rgba(10, 15, 25, 0.78)',
          backdropFilter: 'blur(8px)',
          padding: '12px 18px',
          borderRadius: 14,
          border: '1px solid rgba(255,255,255,0.12)',
          textAlign: 'right',
        }}
      >
        {camMode === 'Drone' ? (
          <div>
            <div style={{ fontSize: 10, color: '#38bdf8', fontWeight: 700, letterSpacing: 1 }}>
              SKY CAM ALTITUDE
            </div>
            <div style={{ fontSize: 30, fontWeight: 800, lineHeight: 1.1 }}>
              <span ref={altRef}>110 m</span>
            </div>
          </div>
        ) : (
          <div style={{ fontSize: 32, fontWeight: 800, lineHeight: 1 }}>
            <span ref={gearRef} style={{ fontSize: 16, color: '#38bdf8', marginRight: 10 }}>
              P
            </span>
            <span ref={speedRef}>0</span> <span style={{ fontSize: 14, color: '#94a3b8' }}>km/h</span>
          </div>
        )}
      </div>

      {/* Full-Screen Greater Nairobi GPS Map Modal (M Key) */}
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
                  Click anywhere on the map or search a landmark below to teleport immediately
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