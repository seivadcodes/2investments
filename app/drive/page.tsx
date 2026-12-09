'use client'
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'

type CamMode = 'Cockpit' | 'Chase' | 'Hood'
type TimeOfDay = 'Day' | 'Sunset' | 'Night'
type MissionState = 'WAITING_PICKUP' | 'BOARDING' | 'IN_TRANSIT' | 'EXITING'

interface BoxCollider {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

interface CircleCollider {
  x: number
  z: number
  r: number
}

interface OBB {
  x: number
  z: number
  heading: number
  halfW: number
  halfL: number
}

interface TrafficLightPole {
  x: number
  z: number
  axis: 'loop' | 'cross'
  redMesh: THREE.Mesh
  amberMesh: THREE.Mesh
  greenMesh: THREE.Mesh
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
  loopCurve: THREE.CatmullRomCurve3
  loopLen: number
  t: number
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
  t: number
  speed: number
  lane: number
  heading: number
  pos: THREE.Vector3
  chasing: boolean
  halfW: number
  halfL: number
}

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

  const speedRef = useRef<HTMLSpanElement>(null)
  const gearRef = useRef<HTMLSpanElement>(null)
  const earningsRef = useRef<HTMLSpanElement>(null)
  const tripsRef = useRef<HTMLSpanElement>(null)
  const ratingRef = useRef<HTMLSpanElement>(null)
  const wantedRef = useRef<HTMLSpanElement>(null)
  const timerRef = useRef<HTMLSpanElement>(null)
  const statusBannerRef = useRef<HTMLDivElement>(null)

  const [camMode, setCamMode] = useState<CamMode>('Cockpit')
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>('Day')
  const [soundMuted, setSoundMuted] = useState(false)

  const camModeRef = useRef<CamMode>('Cockpit')
  const timeOfDayRef = useRef<TimeOfDay>('Day')
  const soundMutedRef = useRef<boolean>(false)

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return

    let cancelled = false
    let raf = 0
    const keys: Record<string, boolean> = {}

    // =========================================================
    // PROCEDURAL WEB AUDIO ENGINE (ENGINE, SCREECH, HORN, SIREN)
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

        // Tire screech noise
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

        // Police Siren Oscillator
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
    // NAIROBI LEFT-HAND LANE SPAWN, MISSION & POLICE STATE
    // =========================================================
    const SPAWN_POS = new THREE.Vector3(0, 0.12, -65.0)
    const SPAWN_HEADING = Math.PI / 2

    let speed = 0
    let heading = SPAWN_HEADING
    let steering = 0
    const pos = SPAWN_POS.clone()

    let earnings = 1500
    let completedTrips = 0
    let driverRating = 5.0
    let wantedLevel = 0 // 0 = Clean, 1-3 = Active Kenya Police Pursuit
    let wantedCooldown = 0
    let missionTimer = 50
    let missionState: MissionState = 'WAITING_PICKUP'
    let currentFareReward = 450
    let bannerTimeout = 0
    let boardingTimer = 0
    let exitingWalkTimer = 0
    const exitingTargetPos = new THREE.Vector3()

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
      const order: CamMode[] = ['Cockpit', 'Chase', 'Hood']
      const next = order[(order.indexOf(camModeRef.current) + 1) % order.length]
      camModeRef.current = next
      setCamMode(next)
    }

    const cycleTimeOfDay = () => {
      const order: TimeOfDay[] = ['Day', 'Sunset', 'Night']
      const next = order[(order.indexOf(timeOfDayRef.current) + 1) % order.length]
      timeOfDayRef.current = next
      setTimeOfDay(next)
    }

    const resetCar = () => {
      pos.copy(SPAWN_POS)
      heading = SPAWN_HEADING
      speed = 0
      steering = 0
      showBanner('Vehicle Recovered to Left-Hand Lane', '#94a3b8')
    }

    const onKeyDown = (e: KeyboardEvent) => {
      initAudio()
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault()
      }
      keys[e.code] = true
      keys[e.key.toLowerCase()] = true

      if (e.code === 'KeyC' && !e.repeat) cycleCamera()
      if (e.code === 'KeyR' && !e.repeat) resetCar()
      if (e.code === 'KeyT' && !e.repeat) cycleTimeOfDay()
      if (e.code === 'KeyH' && !e.repeat) playHorn()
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
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.05
    renderer.domElement.style.display = 'block'
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    mount.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const skyColor = new THREE.Color(0x90ccf4)
    scene.background = skyColor
    const fog = new THREE.FogExp2(0x90ccf4, 0.002)
    scene.fog = fog

    const camera = new THREE.PerspectiveCamera(
      68,
      window.innerWidth / window.innerHeight,
      0.08,
      700
    )
    scene.add(camera)

    // Lighting
    const hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x3f5b38, 0.9)
    scene.add(hemiLight)

    const sun = new THREE.DirectionalLight(0xfff7ed, 1.75)
    sun.position.set(95, 145, 65)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    sun.shadow.bias = -0.0005
    sun.shadow.camera.near = 10
    sun.shadow.camera.far = 380
    const d = 155
    sun.shadow.camera.left = -d
    sun.shadow.camera.right = d
    sun.shadow.camera.top = d
    sun.shadow.camera.bottom = -d
    scene.add(sun)

    // Procedural Window Texture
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
          if (glass) {
            ctx.fillStyle = lit ? '#fef08a' : '#1e3a5f'
          } else {
            ctx.fillStyle = lit ? '#fef9c3' : '#1e293b'
          }
          ctx.fillRect(padX + c * (winW + padX), padY + r * (winH + padY), winW, winH)
        }
      }
      const tex = new THREE.CanvasTexture(canvas)
      tex.wrapS = THREE.RepeatWrapping
      tex.wrapT = THREE.RepeatWrapping
      return tex
    }

    // Procedural Dash Canvas Texture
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

    // Ground
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(750, 750),
      new THREE.MeshStandardMaterial({ color: 0x46683e, roughness: 0.95 })
    )
    ground.rotation.x = -Math.PI / 2
    ground.receiveShadow = true
    scene.add(ground)

    const boxColliders: BoxCollider[] = []
    const circleColliders: CircleCollider[] = []

    // =========================================================
    // ROAD NETWORK & TWO-WAY CLOSED-LOOP SPLINES
    // =========================================================
    const loopPoints = [
      new THREE.Vector3(-95, 0.05, -50),
      new THREE.Vector3(0, 0.05, -62),
      new THREE.Vector3(95, 0.05, -50),
      new THREE.Vector3(110, 0.05, 0),
      new THREE.Vector3(95, 0.05, 50),
      new THREE.Vector3(0, 0.05, 62),
      new THREE.Vector3(-95, 0.05, 50),
      new THREE.Vector3(-110, 0.05, 0),
    ]
    const outerCurve = new THREE.CatmullRomCurve3(loopPoints, true, 'catmullrom', 0.55)
    const outerCurveLength = outerCurve.getLength()

    const innerCrossPoints = [
      new THREE.Vector3(0, 0.05, -60),
      new THREE.Vector3(0, 0.05, -24),
      new THREE.Vector3(11.5, 0.05, -11.5),
      new THREE.Vector3(24, 0.05, 0),
      new THREE.Vector3(108, 0.05, 0),
      new THREE.Vector3(95, 0.05, 50),
      new THREE.Vector3(0, 0.05, 60),
      new THREE.Vector3(0, 0.05, 24),
      new THREE.Vector3(-11.5, 0.05, 11.5),
      new THREE.Vector3(-24, 0.05, 0),
      new THREE.Vector3(-108, 0.05, 0),
      new THREE.Vector3(-95, 0.05, -50),
    ]
    const innerCurve = new THREE.CatmullRomCurve3(innerCrossPoints, true, 'catmullrom', 0.45)
    const innerCurveLength = innerCurve.getLength()

    const roadSamplePoints: THREE.Vector3[] = []
    const sampleCount = 360
    for (let i = 0; i < sampleCount; i++) {
      roadSamplePoints.push(outerCurve.getPointAt(i / sampleCount))
    }

    const isFootprintClearOfRoads = (
      cx: number,
      cz: number,
      halfW: number,
      halfD: number,
      margin = 2.5
    ): boolean => {
      const checkMinX = cx - halfW - margin
      const checkMaxX = cx + halfW + margin
      const checkMinZ = cz - halfD - margin
      const checkMaxZ = cz + halfD + margin

      if (checkMaxX > -8.5 && checkMinX < 8.5 && checkMaxZ > -68 && checkMinZ < 68) return false
      if (checkMaxZ > -8.5 && checkMinZ < 8.5 && checkMaxX > -116 && checkMinX < 116) return false

      const closestRoundX = Math.max(checkMinX, Math.min(0, checkMaxX))
      const closestRoundZ = Math.max(checkMinZ, Math.min(0, checkMaxZ))
      if (closestRoundX * closestRoundX + closestRoundZ * closestRoundZ < 17.5 * 17.5) return false

      const roadClearance = 8.4
      for (const pt of roadSamplePoints) {
        const closestX = Math.max(checkMinX, Math.min(pt.x, checkMaxX))
        const closestZ = Math.max(checkMinZ, Math.min(pt.z, checkMaxZ))
        const dx = pt.x - closestX
        const dz = pt.z - closestZ
        if (dx * dx + dz * dz < roadClearance * roadClearance) return false
      }

      for (const b of boxColliders) {
        if (
          checkMaxX > b.minX - 2 &&
          checkMinX < b.maxX + 2 &&
          checkMaxZ > b.minZ - 2 &&
          checkMinZ < b.maxZ + 2
        ) {
          return false
        }
      }

      return true
    }

    const roadMat = new THREE.MeshStandardMaterial({ color: 0x242629, roughness: 0.85 })
    const sidewalkMat = new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.9 })
    const yellowLineMat = new THREE.MeshStandardMaterial({ color: 0xfacc15 })
    const whiteLineMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc })

    const roadSegments = 120
    for (let i = 0; i < roadSegments; i++) {
      const t1 = i / roadSegments
      const t2 = (i + 1) / roadSegments
      const p1 = outerCurve.getPointAt(t1)
      const p2 = outerCurve.getPointAt(t2)
      const len = p1.distanceTo(p2)
      const angle = Math.atan2(p2.x - p1.x, p2.z - p1.z)
      const midX = (p1.x + p2.x) / 2
      const midZ = (p1.z + p2.z) / 2

      const walk = new THREE.Mesh(new THREE.BoxGeometry(16, 0.16, len + 1.4), sidewalkMat)
      walk.position.set(midX, 0.08, midZ)
      walk.rotation.y = angle
      walk.receiveShadow = true
      scene.add(walk)

      const road = new THREE.Mesh(new THREE.BoxGeometry(12, 0.2, len + 1.4), roadMat)
      road.position.set(midX, 0.1, midZ)
      road.rotation.y = angle
      road.receiveShadow = true
      scene.add(road)

      const centerLine = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.22, len + 0.8), yellowLineMat)
      centerLine.position.set(midX, 0.11, midZ)
      centerLine.rotation.y = angle
      scene.add(centerLine)

      if (i % 2 === 0) {
        for (const laneOffset of [-3.0, 3.0]) {
          const dash = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.22, len * 0.55), whiteLineMat)
          dash.position.set(
            midX + Math.cos(angle) * laneOffset,
            0.11,
            midZ - Math.sin(angle) * laneOffset
          )
          dash.rotation.y = angle
          scene.add(dash)
        }
      }
    }

    // Cross Avenues
    const nsWalk = new THREE.Mesh(new THREE.BoxGeometry(14.5, 0.16, 124), sidewalkMat)
    nsWalk.position.set(0, 0.08, 0)
    scene.add(nsWalk)
    const nsRoad = new THREE.Mesh(new THREE.BoxGeometry(11, 0.2, 124), roadMat)
    nsRoad.position.set(0, 0.1, 0)
    nsRoad.receiveShadow = true
    scene.add(nsRoad)

    const ewWalk = new THREE.Mesh(new THREE.BoxGeometry(220, 0.16, 14.5), sidewalkMat)
    ewWalk.position.set(0, 0.08, 0)
    scene.add(ewWalk)
    const ewRoad = new THREE.Mesh(new THREE.BoxGeometry(220, 0.2, 11), roadMat)
    ewRoad.position.set(0, 0.1, 0)
    ewRoad.receiveShadow = true
    scene.add(ewRoad)

    // Central Roundabout
    const roundAsphalt = new THREE.Mesh(new THREE.CylinderGeometry(16.5, 16.5, 0.22, 40), roadMat)
    roundAsphalt.position.y = 0.11
    roundAsphalt.receiveShadow = true
    scene.add(roundAsphalt)

    const roundCurb = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 7.5, 0.45, 36), sidewalkMat)
    roundCurb.position.y = 0.22
    roundCurb.castShadow = true
    scene.add(roundCurb)

    const roundGrass = new THREE.Mesh(
      new THREE.CylinderGeometry(6.6, 6.6, 0.5, 36),
      new THREE.MeshStandardMaterial({ color: 0x3b7a47 })
    )
    roundGrass.position.y = 0.25
    scene.add(roundGrass)

    const monument = new THREE.Mesh(
      new THREE.CylinderGeometry(0.6, 1.1, 7.5, 16),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.35, roughness: 0.35 })
    )
    monument.position.y = 3.75
    monument.castShadow = true
    scene.add(monument)

    circleColliders.push({ x: 0, z: 0, r: 7.4 })

    // =========================================================
    // WORKING 4-WAY TRAFFIC LIGHTS
    // =========================================================
    const trafficLights: TrafficLightPole[] = []
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.6 })

    const addTrafficSignal = (x: number, z: number, rotY: number, axis: 'loop' | 'cross') => {
      const g = new THREE.Group()
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 5.6, 8), poleMat)
      post.position.y = 2.8
      post.castShadow = true
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 3.4), poleMat)
      arm.position.set(0, 5.5, 1.6)

      const housing = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.95, 0.26),
        new THREE.MeshStandardMaterial({ color: 0x0f172a })
      )
      housing.position.set(0, 5.3, 3.1)

      const redMesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.1, 10, 10),
        new THREE.MeshBasicMaterial({ color: 0x3f1111 })
      )
      redMesh.position.set(0, 5.56, 3.22)

      const amberMesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.1, 10, 10),
        new THREE.MeshBasicMaterial({ color: 0x3f2e08 })
      )
      amberMesh.position.set(0, 5.3, 3.22)

      const greenMesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.1, 10, 10),
        new THREE.MeshBasicMaterial({ color: 0x064e3b })
      )
      greenMesh.position.set(0, 5.04, 3.22)

      g.add(post, arm, housing, redMesh, amberMesh, greenMesh)
      g.position.set(x, 0, z)
      g.rotation.y = rotY
      scene.add(g)

      circleColliders.push({ x, z, r: 0.35 })
      trafficLights.push({ x, z, axis, redMesh, amberMesh, greenMesh })
    }

    addTrafficSignal(-7.5, -69, 0, 'loop')
    addTrafficSignal(7.5, 69, Math.PI, 'loop')
    addTrafficSignal(117, -7.5, -Math.PI / 2, 'loop')
    addTrafficSignal(-117, 7.5, Math.PI / 2, 'loop')

    addTrafficSignal(7.5, -53, Math.PI, 'cross')
    addTrafficSignal(-7.5, 53, 0, 'cross')
    addTrafficSignal(101, 7.5, Math.PI / 2, 'cross')
    addTrafficSignal(-101, -7.5, -Math.PI / 2, 'cross')

    // =========================================================
    // SOLID TREES & STREETLAMPS
    // =========================================================
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4033 })
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x2d6a4f })
    const addTree = (x: number, z: number) => {
      if (!isFootprintClearOfRoads(x, z, 0.9, 0.9, 1.3)) return
      const g = new THREE.Group()
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.4, 2.5, 8), trunkMat)
      trunk.position.y = 1.25
      trunk.castShadow = true
      const canopy = new THREE.Mesh(new THREE.DodecahedronGeometry(1.75, 1), leafMat)
      canopy.position.y = 3.2
      canopy.scale.set(1.2, 0.85, 1.2)
      canopy.castShadow = true
      g.add(trunk, canopy)
      g.position.set(x, 0, z)
      scene.add(g)
      circleColliders.push({ x, z, r: 0.65 })
    }

    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xfef3c7 })
    const addStreetLamp = (x: number, z: number, rotY: number) => {
      const g = new THREE.Group()
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 6.5, 8), poleMat)
      pole.position.y = 3.25
      pole.castShadow = true
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 1.8), poleMat)
      arm.position.set(0, 6.4, 0.8)
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.12, 0.6), bulbMat)
      lamp.position.set(0, 6.32, 1.5)
      g.add(pole, arm, lamp)
      g.position.set(x, 0, z)
      g.rotation.y = rotY
      scene.add(g)
      circleColliders.push({ x, z, r: 0.35 })
    }

    for (let i = 0; i < 28; i++) {
      const t = i / 28
      const p = outerCurve.getPointAt(t)
      const tan = outerCurve.getTangentAt(t)
      const norm = new THREE.Vector3(-tan.z, 0, tan.x)
      const yaw = Math.atan2(tan.x, tan.z)

      const outerPos = p.clone().add(norm.clone().multiplyScalar(8.3))
      if (Math.abs(outerPos.x) > 10 && Math.abs(outerPos.z) > 10) {
        addStreetLamp(outerPos.x, outerPos.z, yaw - Math.PI / 2)
      }

      if (i % 2 === 0) {
        const treePos = p.clone().add(norm.clone().multiplyScalar(11.2))
        addTree(treePos.x, treePos.z)
      }
    }

    // =========================================================
    // SHARED HUMAN MESH BUILDER (STANDING & PROPER SEATED POSE)
    // =========================================================
    const shirtColors = [
      0xef4444, 0x3b82f6, 0x10b981, 0xf59e0b, 0x8b5cf6, 0xec4899, 0xf8fafc, 0x0f172a, 0x14b8a6,
      0xf97316,
    ]
    const skinTones = [0x5c3824, 0x7c4d34, 0x432818, 0x8d5b4c]

    const createHumanRig = (idx: number): HumanRig => {
      const g = new THREE.Group()
      const skinMat = new THREE.MeshStandardMaterial({ color: skinTones[idx % skinTones.length] })
      const shirtMat = new THREE.MeshStandardMaterial({
        color: shirtColors[idx % shirtColors.length],
      })
      const pantsMat = new THREE.MeshStandardMaterial({
        color: idx % 2 === 0 ? 0x1e293b : 0x334155,
      })

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 10), skinMat)
      head.position.y = 1.6
      head.castShadow = true

      const torso = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.52, 0.19), shirtMat)
      torso.position.y = 1.18
      torso.castShadow = true

      const legGeo = new THREE.BoxGeometry(0.12, 0.7, 0.13)
      legGeo.translate(0, -0.35, 0)
      const leftLeg = new THREE.Mesh(legGeo, pantsMat)
      leftLeg.position.set(-0.09, 0.9, 0)
      const rightLeg = new THREE.Mesh(legGeo, pantsMat)
      rightLeg.position.set(0.09, 0.9, 0)

      const armGeo = new THREE.BoxGeometry(0.09, 0.48, 0.09)
      armGeo.translate(0, -0.24, 0)
      const leftArm = new THREE.Mesh(armGeo, skinMat)
      leftArm.position.set(-0.22, 1.42, 0)
      const rightArm = new THREE.Mesh(armGeo, skinMat)
      rightArm.position.set(0.22, 1.42, 0)

      g.add(head, torso, leftLeg, rightLeg, leftArm, rightArm)
      return { group: g, head, torso, leftLeg, rightLeg, leftArm, rightArm }
    }

    // =========================================================
    // CONTINUOUS ONE-WAY SIDEWALK PEDESTRIANS (NEVER WALK BACKWARD)
    // =========================================================
    // Closed sidewalk block loops inside each of the 4 city quadrants
    const nwBlockCurve = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(-6.3, 0.16, -18),
        new THREE.Vector3(-6.3, 0.16, -54),
        new THREE.Vector3(-88, 0.16, -44),
        new THREE.Vector3(-102, 0.16, -6.3),
        new THREE.Vector3(-18, 0.16, -6.3),
      ],
      true,
      'catmullrom',
      0.25
    )
    const neBlockCurve = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(6.3, 0.16, -18),
        new THREE.Vector3(18, 0.16, -6.3),
        new THREE.Vector3(102, 0.16, -6.3),
        new THREE.Vector3(88, 0.16, -44),
        new THREE.Vector3(6.3, 0.16, -54),
      ],
      true,
      'catmullrom',
      0.25
    )
    const swBlockCurve = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(-6.3, 0.16, 18),
        new THREE.Vector3(-18, 0.16, 6.3),
        new THREE.Vector3(-102, 0.16, 6.3),
        new THREE.Vector3(-88, 0.16, 44),
        new THREE.Vector3(-6.3, 0.16, 54),
      ],
      true,
      'catmullrom',
      0.25
    )
    const seBlockCurve = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(6.3, 0.16, 18),
        new THREE.Vector3(6.3, 0.16, 54),
        new THREE.Vector3(88, 0.16, 44),
        new THREE.Vector3(102, 0.16, 6.3),
        new THREE.Vector3(18, 0.16, 6.3),
      ],
      true,
      'catmullrom',
      0.25
    )

    const pedestrians: Pedestrian[] = []

    const computePedestrianPos = (ped: Pedestrian, out: THREE.Vector3): number => {
      const p = ped.loopCurve.getPointAt(ped.t)
      const tan = ped.loopCurve.getTangentAt(ped.t)
      const norm = new THREE.Vector3(-tan.z, 0, tan.x)
      out.copy(p).add(norm.multiplyScalar(ped.sideOffset))
      out.y = 0.16
      const dirTan = tan.multiplyScalar(ped.dir)
      return Math.atan2(dirTan.x, dirTan.z)
    }

    // 28 Pedestrians along the outer highway concrete sidewalks (±6.9m)
    for (let i = 0; i < 28; i++) {
      const rig = createHumanRig(i)
      const sideOffset = i % 2 === 0 ? 6.9 : -6.9
      const dir: 1 | -1 = i % 4 < 2 ? 1 : -1
      const ped: Pedestrian = {
        ...rig,
        loopCurve: outerCurve,
        loopLen: outerCurveLength,
        t: (i / 28) % 1,
        dir,
        sideOffset,
        speed: 1.15 + (i % 4) * 0.2,
        walkPhase: i * 0.8,
        knockedTimer: 0,
        knockVelX: 0,
        knockVelZ: 0,
      }
      ped.group.rotation.y = computePedestrianPos(ped, ped.group.position)
      scene.add(ped.group)
      pedestrians.push(ped)
    }

    // 20 Pedestrians walking continuous one-way loops around the 4 inner city blocks
    const blockCurves = [nwBlockCurve, neBlockCurve, swBlockCurve, seBlockCurve]
    blockCurves.forEach((bCurve, bIdx) => {
      const bLen = bCurve.getLength()
      for (let k = 0; k < 5; k++) {
        const idx = 28 + bIdx * 5 + k
        const rig = createHumanRig(idx)
        const dir: 1 | -1 = k % 2 === 0 ? 1 : -1
        const ped: Pedestrian = {
          ...rig,
          loopCurve: bCurve,
          loopLen: bLen,
          t: (k / 5) % 1,
          dir,
          sideOffset: 0,
          speed: 1.1 + (k % 3) * 0.22,
          walkPhase: idx * 0.9,
          knockedTimer: 0,
          knockVelX: 0,
          knockVelZ: 0,
        }
        ped.group.rotation.y = computePedestrianPos(ped, ped.group.position)
        scene.add(ped.group)
        pedestrians.push(ped)
      }
    })

    // =========================================================
    // BUILDINGS
    // =========================================================
    const buildingStyles = [
      { color: '#3b5978', glass: true },
      { color: '#d6c7b2', glass: false },
      { color: '#4a6b82', glass: true },
      { color: '#cbd5e1', glass: false },
      { color: '#2b4459', glass: true },
      { color: '#cfa987', glass: false },
    ]

    const addBuilding = (x: number, z: number, w: number, d: number, h: number, styleIdx: number) => {
      if (!isFootprintClearOfRoads(x, z, w / 2, d / 2, 2.2)) return

      const style = buildingStyles[styleIdx % buildingStyles.length]
      const tex = createBuildingTexture(style.color, style.glass)
      tex.repeat.set(Math.max(1, Math.round(w / 8)), Math.max(1, Math.round(h / 10)))

      const mat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: style.glass ? 0.25 : 0.8,
        metalness: style.glass ? 0.5 : 0.05,
      })
      const roofMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.9 })

      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        [mat, mat, roofMat, roofMat, mat, mat]
      )
      mesh.position.set(x, h / 2, z)
      mesh.castShadow = true
      mesh.receiveShadow = true
      scene.add(mesh)

      if (h > 22) {
        const cap = new THREE.Mesh(new THREE.BoxGeometry(w * 0.45, 2.5, d * 0.45), roofMat)
        cap.position.set(x, h + 1.25, z)
        scene.add(cap)
      }

      boxColliders.push({
        minX: x - w / 2,
        maxX: x + w / 2,
        minZ: z - d / 2,
        maxZ: z + d / 2,
      })
    }

    const innerPlots: [number, number, number, number, number][] = [
      [-48, -28, 22, 18, 28],
      [-72, -24, 16, 14, 18],
      [-24, -34, 16, 16, 36],
      [48, -28, 22, 18, 32],
      [72, -24, 16, 14, 20],
      [24, -34, 16, 16, 42],
      [-48, 28, 22, 18, 24],
      [-72, 24, 16, 14, 16],
      [-24, 34, 16, 16, 30],
      [48, 28, 22, 18, 38],
      [72, 24, 16, 14, 22],
      [24, 34, 16, 16, 26],
    ]
    innerPlots.forEach(([bx, bz, bw, bd, bh], idx) => {
      addBuilding(bx, bz, bw, bd, bh, idx)
    })

    for (let i = 0; i < 48; i++) {
      const angle = (i / 48) * Math.PI * 2
      const rx = Math.cos(angle) * (138 + (i % 3) * 28)
      const rz = Math.sin(angle) * (92 + (i % 3) * 25)
      const w = 14 + (i % 4) * 4
      const d = 14 + ((i + 1) % 4) * 4
      const h = 15 + ((i * 7) % 40)
      addBuilding(rx, rz, w, d, h, i)
    }

    // =========================================================
    // PLAYER CAR (RHD DRIVER ON RIGHT -X, PASSENGER ON LEFT +X)
    // =========================================================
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
    chassis.castShadow = true
    sprungBody.add(chassis)

    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.16, 1.35), paintMat)
    hood.position.set(0, 0.86, 1.38)
    hood.castShadow = true
    sprungBody.add(hood)

    const trunk = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.22, 0.85), paintMat)
    trunk.position.set(0, 0.9, -1.65)
    trunk.castShadow = true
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
    roof.castShadow = true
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
      tire.castShadow = true
      pivot.add(tire)
      carGroup.add(pivot)
      tireMeshes.push(tire)
      if (idx < 2) frontWheelPivots.push(pivot)
    })

    // =========================================================
    // SPLINE-ALIGNED PICKUP & DROPOFF ZONES + TRUE SEATED POSE
    // =========================================================
    const createSplineStation = (name: string, tVal: number) => {
      const p = outerCurve.getPointAt(tVal)
      const tan = outerCurve.getTangentAt(tVal)
      const norm = new THREE.Vector3(-tan.z, 0, tan.x)
      return {
        name,
        roadPos: p.clone().add(norm.clone().multiplyScalar(-3.0)).setY(0.15),
        curbPos: p.clone().add(norm.clone().multiplyScalar(-6.8)).setY(0.16),
      }
    }

    const missionSpots = [
      createSplineStation('Sarit Centre Stage', 0.33),
      createSplineStation('Chiromo Highway Stop', 0.56),
      createSplineStation('Mpaka Road Corner', 0.44),
      createSplineStation('Rhapta Road Junction', 0.72),
      createSplineStation('Waiyaki Way West', 0.92),
      createSplineStation('Westlands North Stage', 0.14),
    ]

    let targetSpotIdx = 0
    const waypointGroup = new THREE.Group()
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    })
    const waypointRing = new THREE.Mesh(new THREE.RingGeometry(2.6, 3.4, 32), ringMat)
    waypointRing.rotation.x = -Math.PI / 2
    waypointRing.position.y = 0.16

    const beamMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
    })
    const waypointBeam = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 22, 24, 1, true), beamMat)
    waypointBeam.position.y = 11

    waypointGroup.add(waypointRing, waypointBeam)
    waypointGroup.position.copy(missionSpots[targetSpotIdx].roadPos)
    scene.add(waypointGroup)

    let passengerCounter = 1
    let activePassenger: HumanRig = createHumanRig(passengerCounter)
    let passengerWalkPhase = 0
    activePassenger.group.position.copy(missionSpots[targetSpotIdx].curbPos)
    scene.add(activePassenger.group)

    // Properly repositions body parts so seated head (y ~ 1.48m total) stays completely under the 1.72m car roof!
    const setPassengerSeatedPose = (rig: HumanRig, seated: boolean) => {
      if (seated) {
        rig.head.position.set(0, 1.06, -0.02)
        rig.torso.position.set(0, 0.72, -0.04)
        rig.torso.rotation.x = -0.14
        rig.leftLeg.position.set(-0.09, 0.48, 0.04)
        rig.rightLeg.position.set(0.09, 0.48, 0.04)
        rig.leftLeg.rotation.x = -Math.PI / 2
        rig.rightLeg.rotation.x = -Math.PI / 2
        rig.leftArm.position.set(-0.21, 0.92, 0.02)
        rig.rightArm.position.set(0.21, 0.92, 0.02)
        rig.leftArm.rotation.x = -0.55
        rig.rightArm.rotation.x = -0.55
        rig.rightArm.rotation.z = 0
        rig.leftArm.rotation.z = 0
      } else {
        rig.head.position.set(0, 1.6, 0)
        rig.torso.position.set(0, 1.18, 0)
        rig.torso.rotation.x = 0
        rig.leftLeg.position.set(-0.09, 0.9, 0)
        rig.rightLeg.position.set(0.09, 0.9, 0)
        rig.leftLeg.rotation.x = 0
        rig.rightLeg.rotation.x = 0
        rig.leftArm.position.set(-0.22, 1.42, 0)
        rig.rightArm.position.set(0.22, 1.42, 0)
        rig.leftArm.rotation.x = 0
        rig.rightArm.rotation.x = 0
        rig.rightArm.rotation.z = 0
        rig.leftArm.rotation.z = 0
      }
    }

    const spawnNewRiderAtSpot = (spotIdx: number) => {
      if (activePassenger.group.parent) {
        activePassenger.group.parent.remove(activePassenger.group)
      }
      passengerCounter += 1
      activePassenger = createHumanRig(passengerCounter)
      setPassengerSeatedPose(activePassenger, false)
      activePassenger.group.position.copy(missionSpots[spotIdx].curbPos)
      scene.add(activePassenger.group)
    }

    const pickNextSpot = () => {
      let nextIdx = Math.floor(Math.random() * missionSpots.length)
      if (nextIdx === targetSpotIdx) nextIdx = (nextIdx + 1) % missionSpots.length
      targetSpotIdx = nextIdx
      waypointGroup.position.copy(missionSpots[targetSpotIdx].roadPos)

      const isPickup = missionState === 'WAITING_PICKUP'
      const hex = isPickup ? 0x10b981 : 0x38bdf8
      ringMat.color.setHex(hex)
      beamMat.color.setHex(hex)
    }

    // Rearview & Side Mirrors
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
      for (let i = 0; i < uv.count; i++) {
        uv.setX(i, 1 - uv.getX(i))
      }

      const glass = new THREE.Mesh(mirrorGeo, new THREE.MeshBasicMaterial({ map: rt.texture }))
      glass.position.set(x, y, z - 0.018)
      glass.rotation.y = yaw
      sprungBody.add(glass)
    }

    makeMirror(rearRT, 0.36, 0.11, -0.05, 1.58, 0.44, Math.PI)
    makeMirror(leftRT, 0.24, 0.14, -1.02, 1.18, 0.48, Math.PI - 0.25)
    makeMirror(rightRT, 0.24, 0.14, 1.02, 1.18, 0.48, Math.PI + 0.25)

    const rearCam = new THREE.PerspectiveCamera(62, 320 / 120, 0.1, 300)
    const leftCam = new THREE.PerspectiveCamera(65, 2, 0.1, 300)
    const rightCam = new THREE.PerspectiveCamera(65, 2, 0.1, 300)
    scene.add(rearCam, leftCam, rightCam)

    const mirrorPixelBuffer = new Uint8Array(320 * 120 * 4)
    const mirrorImageData = new ImageData(320, 120)

    // =========================================================
    // KENYA TRAFFIC POLICE PATROL & PURSUIT UNITS
    // =========================================================
    const policeCars: PoliceCar[] = []
    const policeWhiteMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      metalness: 0.3,
      roughness: 0.35,
    })
    const policeNavyMat = new THREE.MeshStandardMaterial({
      color: 0x1e3a8a,
      metalness: 0.4,
      roughness: 0.35,
    })

    for (let i = 0; i < 2; i++) {
      const g = new THREE.Group()
      const lower = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.62, 4.25), policeWhiteMat)
      lower.position.y = 0.56
      lower.castShadow = true

      const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.93, 0.22, 4.28), policeNavyMat)
      stripe.position.y = 0.62

      const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.56, 2.1), policeWhiteMat)
      cabin.position.set(0, 1.14, -0.15)
      cabin.castShadow = true

      // Roof Emergency Lightbar (Red & Blue)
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

      const initT = i === 0 ? 0.62 : 0.88
      const p = outerCurve.getPointAt(initT)
      const tan = outerCurve.getTangentAt(initT)
      const norm = new THREE.Vector3(-tan.z, 0, tan.x)
      const lane = -3.0
      const startPos = p.clone().add(norm.multiplyScalar(lane)).setY(0.12)
      g.position.copy(startPos)
      scene.add(g)

      policeCars.push({
        mesh: g,
        redBeacon,
        blueBeacon,
        t: initT,
        speed: 11,
        lane,
        heading: Math.atan2(tan.x, tan.z),
        pos: startPos,
        chasing: false,
        halfW: 0.96,
        halfL: 2.12,
      })
    }

    // =========================================================
    // TWO-WAY OPPOSING AI TRAFFIC
    // =========================================================
    type AICar = {
      mesh: THREE.Group
      brakeMat: THREE.MeshBasicMaterial
      leftSignalMat: THREE.MeshBasicMaterial
      rightSignalMat: THREE.MeshBasicMaterial
      curve: THREE.CatmullRomCurve3
      curveLen: number
      dir: 1 | -1
      t: number
      speed: number
      cruiseSpeed: number
      lane: number
      targetLane: number
      heading: number
      pos: THREE.Vector3
      halfW: number
      halfL: number
    }
    const aiCars: AICar[] = []
    const aiColors = [0xdc2626, 0xf8fafc, 0x334155, 0xf59e0b, 0x059669, 0x7c3aed, 0x0284c7, 0xe11d48]

    const spawnAICar = (
      targetCurve: THREE.CatmullRomCurve3,
      targetCurveLen: number,
      dir: 1 | -1,
      idx: number,
      total: number
    ) => {
      const lane = dir === 1 ? -3.0 : 3.0
      let initT = ((idx + 0.5) / total) % 1
      let initP = targetCurve.getPointAt(initT)
      let initTan = targetCurve.getTangentAt(initT)
      let initNorm = new THREE.Vector3(-initTan.z, 0, initTan.x)
      let candidatePos = initP.clone().add(initNorm.clone().multiplyScalar(lane)).setY(0.12)

      if (candidatePos.distanceTo(SPAWN_POS) < 38) {
        initT = (initT + 0.18) % 1
        initP = targetCurve.getPointAt(initT)
        initTan = targetCurve.getTangentAt(initT)
        initNorm = new THREE.Vector3(-initTan.z, 0, initTan.x)
        candidatePos = initP.clone().add(initNorm.clone().multiplyScalar(lane)).setY(0.12)
      }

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
      b2.castShadow = true

      const c2 = new THREE.Mesh(
        new THREE.BoxGeometry(1.62, 0.56, 2.05),
        new THREE.MeshStandardMaterial({ color: 0x1e293b })
      )
      c2.position.set(0, 1.15, -0.15)
      c2.castShadow = true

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

      scene.add(g)

      const cruiseSpeed = 9.2 + (idx % 4) * 2.0
      const dirTan = initTan.clone().multiplyScalar(dir)

      aiCars.push({
        mesh: g,
        brakeMat,
        leftSignalMat,
        rightSignalMat,
        curve: targetCurve,
        curveLen: targetCurveLen,
        dir,
        t: initT,
        speed: cruiseSpeed,
        cruiseSpeed,
        lane,
        targetLane: lane,
        heading: Math.atan2(dirTan.x, dirTan.z),
        pos: candidatePos,
        halfW: 0.96,
        halfL: 2.1,
      })
    }

    for (let i = 0; i < 6; i++) spawnAICar(outerCurve, outerCurveLength, 1, i, 6)
    for (let i = 0; i < 6; i++) spawnAICar(outerCurve, outerCurveLength, -1, i + 6, 6)
    for (let i = 0; i < 3; i++) spawnAICar(innerCurve, innerCurveLength, 1, i + 2, 3)
    for (let i = 0; i < 3; i++) spawnAICar(innerCurve, innerCurveLength, -1, i + 5, 3)

    // =========================================================
    // STATIC COLLISION RESOLUTION
    // =========================================================
    const playerHalfW = 0.96
    const playerHalfL = 2.15
    const carRadius = 1.45

    const resolveStaticCollisions = (p: THREE.Vector3, currentSpeed: number) => {
      let collided = false

      for (const b of boxColliders) {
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

      for (const c of circleColliders) {
        const dx = p.x - c.x
        const dz = p.z - c.z
        const minDist = carRadius + c.r
        const distSq = dx * dx + dz * dz
        if (distSq < minDist * minDist) {
          collided = true
          const dist = Math.sqrt(distSq) || 0.001
          const overlap = minDist - dist
          p.x += (dx / dist) * overlap
          p.z += (dz / dist) * overlap
        }
      }

      if (collided && Math.abs(currentSpeed) > 3) {
        playBump()
        driverRating = Math.max(1.0, +(driverRating - 0.1).toFixed(1))
      }

      return collided ? currentSpeed * 0.4 : currentSpeed
    }

    // =========================================================
    // SIMULATION LOOP
    // =========================================================
    let lastDashUpdate = 0
    let lastMirrorHudUpdate = 0
    let lastTime = performance.now()
    let trafficClock = 0
    let lastRedLightPenalty = 0
    let lastPedestrianHitTime = 0
    let lastPoliceFineTime = 0
    const chaseCamCurrentPos = new THREE.Vector3(-8.2, 3.8, -65.0)
    const tempPedTarget = new THREE.Vector3()

    const animate = (now: number) => {
      if (cancelled) return
      raf = requestAnimationFrame(animate)

      const dt = Math.min((now - lastTime) / 1000, 0.05)
      lastTime = now
      trafficClock = (trafficClock + dt) % 24
      const blinkerOn = Math.floor(now / 320) % 2 === 0
      const strobeRed = Math.floor(now / 140) % 2 === 0

      // Traffic Light Cycle
      const loopGreen = trafficClock < 9
      const loopAmber = trafficClock >= 9 && trafficClock < 12
      const crossGreen = trafficClock >= 12 && trafficClock < 21
      const crossAmber = trafficClock >= 21

      for (const tl of trafficLights) {
        if (tl.axis === 'loop') {
          ;(tl.greenMesh.material as THREE.MeshBasicMaterial).color.setHex(
            loopGreen ? 0x22c55e : 0x052e16
          )
          ;(tl.amberMesh.material as THREE.MeshBasicMaterial).color.setHex(
            loopAmber ? 0xfacc15 : 0x3f2e08
          )
          ;(tl.redMesh.material as THREE.MeshBasicMaterial).color.setHex(
            !loopGreen && !loopAmber ? 0xef4444 : 0x3f1111
          )
        } else {
          ;(tl.greenMesh.material as THREE.MeshBasicMaterial).color.setHex(
            crossGreen ? 0x22c55e : 0x052e16
          )
          ;(tl.amberMesh.material as THREE.MeshBasicMaterial).color.setHex(
            crossAmber ? 0xfacc15 : 0x3f2e08
          )
          ;(tl.redMesh.material as THREE.MeshBasicMaterial).color.setHex(
            !crossGreen && !crossAmber ? 0xef4444 : 0x3f1111
          )
        }
      }

      // Time-of-Day Lighting
      const tod = timeOfDayRef.current
      if (tod === 'Day') {
        skyColor.lerp(new THREE.Color(0x90ccf4), dt * 3)
        fog.color.copy(skyColor)
        hemiLight.intensity += (0.9 - hemiLight.intensity) * dt * 3
        sun.intensity += (1.75 - sun.intensity) * dt * 3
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

      // Player Controls (Fixed: isDoorBusy holds speed = 0 instead of engaging reverse!)
      const isDoorBusy = missionState === 'BOARDING' || missionState === 'EXITING'
      const steerLeft = !isDoorBusy && (keys['KeyA'] || keys['ArrowLeft'] || keys['a'])
      const steerRight = !isDoorBusy && (keys['KeyD'] || keys['ArrowRight'] || keys['d'])
      const gas = !isDoorBusy && (keys['KeyW'] || keys['ArrowUp'] || keys['w'])
      const brake = !isDoorBusy && (keys['KeyS'] || keys['ArrowDown'] || keys['s'])
      const handbrake = !isDoorBusy && (keys['Space'] || keys[' '])

      const speedFactor = Math.min(1, Math.abs(speed) / 28)
      const maxSteerAngle = 0.56 * (1 - speedFactor * 0.45)
      const targetSteer = steerLeft ? maxSteerAngle : steerRight ? -maxSteerAngle : 0
      steering += (targetSteer - steering) * Math.min(1, dt * 8.5)

      if (isDoorBusy) {
        speed = 0
        steering = 0
      } else {
        if (gas) speed += (speed < 0 ? 24 : 13.5) * dt
        if (brake) speed -= (speed > 0 ? 22 : 11) * dt
        if (handbrake) speed *= Math.pow(0.05, dt)

        speed -= speed * (0.35 + Math.abs(speed) * 0.006) * dt
        if (Math.abs(speed) < 0.03 && !gas && !brake) speed = 0
        speed = Math.max(-11, Math.min(36, speed))
      }

      const isBraking = isDoorBusy || (brake && speed > 0.2) || handbrake || (gas && speed < -0.2)
      playerTailMat.color.setHex(isBraking ? 0xff2a2a : tod === 'Night' ? 0xb91c1c : 0x7f1d1d)

      heading += steering * speed * dt * 0.052
      pos.x += Math.sin(heading) * speed * dt
      pos.z += Math.cos(heading) * speed * dt

      pos.x = Math.max(-250, Math.min(250, pos.x))
      pos.z = Math.max(-250, Math.min(250, pos.z))

      speed = resolveStaticCollisions(pos, speed)

      // Red Light Violation Check
      if (!loopGreen && !loopAmber && Math.abs(speed) > 6 && now - lastRedLightPenalty > 4000) {
        const atNSJunction =
          Math.abs(pos.x) < 4.5 && (Math.abs(pos.z + 61) < 3.5 || Math.abs(pos.z - 61) < 3.5)
        const atEWJunction =
          Math.abs(pos.z) < 4.5 && (Math.abs(pos.x + 109) < 3.5 || Math.abs(pos.x - 109) < 3.5)
        if (atNSJunction || atEWJunction) {
          lastRedLightPenalty = now
          driverRating = Math.max(1.0, +(driverRating - 0.15).toFixed(1))
          wantedLevel = Math.min(3, wantedLevel + 1)
          wantedCooldown = 25
          playChime(false)
          showBanner('Red Light Violation! Kenya Police Alerted', '#ef4444')
        }
      }

      // Wanted level gradual decay if out of sight
      if (wantedLevel > 0) {
        wantedCooldown -= dt
        if (wantedCooldown <= 0) {
          wantedLevel = Math.max(0, wantedLevel - 1)
          wantedCooldown = 20
        }
      }

      // Update Web Audio (Engine, Tire Screech, and Police Siren)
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
          engineGain.gain.setTargetAtTime(0.035 + (absSpd / 36) * 0.045, audioCtx.currentTime, 0.08)

          const isSliding =
            (handbrake && absSpd > 5) || (Math.abs(steering) > 0.35 && absSpd > 22)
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
      // CONTINUOUS ONE-WAY SIDEWALK PEDESTRIAN MOVEMENT & COLLISIONS
      // =========================================================
      for (const ped of pedestrians) {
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

          // Always advances in one continuous closed loop (never reverses!)
          ped.t = (ped.t + (ped.dir * ped.speed * dt) / ped.loopLen + 1) % 1
          const targetYaw = computePedestrianPos(ped, tempPedTarget)
          ped.group.position.lerp(tempPedTarget, Math.min(1, dt * 10))
          ped.group.rotation.y = targetYaw

          ped.walkPhase += dt * ped.speed * 5.2
          const swing = Math.sin(ped.walkPhase) * 0.55
          ped.leftLeg.rotation.x = swing
          ped.rightLeg.rotation.x = -swing
          ped.leftArm.rotation.x = -swing * 0.75
          ped.rightArm.rotation.x = swing * 0.75
        }
      }

      // =========================================================
      // KENYA TRAFFIC POLICE PATROL, PURSUIT & FINES
      // =========================================================
      for (const cop of policeCars) {
        cop.chasing = wantedLevel > 0

        if (!cop.chasing) {
          cop.redBeacon.color.setHex(0x7f1d1d)
          cop.blueBeacon.color.setHex(0x1e3a8a)
          cop.speed += (11 - cop.speed) * Math.min(1, dt * 3)
          cop.t = (cop.t + (cop.speed * dt) / outerCurveLength) % 1
          const p = outerCurve.getPointAt(cop.t)
          const tan = outerCurve.getTangentAt(cop.t)
          const norm = new THREE.Vector3(-tan.z, 0, tan.x)
          cop.pos.copy(p).add(norm.multiplyScalar(cop.lane)).setY(0.12)
          cop.heading = Math.atan2(tan.x, tan.z)
        } else {
          // Flashing red & blue strobe beacons
          cop.redBeacon.color.setHex(strobeRed ? 0xff1e1e : 0x450a0a)
          cop.blueBeacon.color.setHex(!strobeRed ? 0x3b82f6 : 0x172554)

          // Steer aggressively toward player's car
          const dx = pos.x - cop.pos.x
          const dz = pos.z - cop.pos.z
          const distToPlayer = Math.hypot(dx, dz)
          const targetAngle = Math.atan2(dx, dz)

          let angleDiff = targetAngle - cop.heading
          while (angleDiff > Math.PI) angleDiff -= Math.PI * 2
          while (angleDiff < -Math.PI) angleDiff += Math.PI * 2
          cop.heading += Math.max(-2.6 * dt, Math.min(2.6 * dt, angleDiff))

          const chaseTargetSpeed = distToPlayer > 10 ? 25 + wantedLevel * 2.5 : 8
          cop.speed += (chaseTargetSpeed - cop.speed) * Math.min(1, dt * 4)
          cop.pos.x += Math.sin(cop.heading) * cop.speed * dt
          cop.pos.z += Math.cos(cop.heading) * cop.speed * dt
          resolveStaticCollisions(cop.pos, cop.speed)

          // Pullover / Arrest check when police cruiser traps you at low speed
          if (distToPlayer < 4.8 && Math.abs(speed) < 3.5 && now - lastPoliceFineTime > 5000) {
            lastPoliceFineTime = now
            const fine = wantedLevel * 1000
            earnings = Math.max(0, earnings - fine)
            wantedLevel = 0
            speed = 0
            playChime(false)
            showBanner(`PULLED OVER! Paid KES ${fine.toLocaleString()} Traffic Fine`, '#fbbf24')
          }
        }

        // Solid OBB collision between Police Car & Player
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
      // REAL 3D PASSENGER BOARDING, SEATED RIDING & EXITING LOOP
      // =========================================================
      const forward = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading))
      const localPlusX = new THREE.Vector3(Math.cos(heading), 0, -Math.sin(heading))

      if (missionState === 'WAITING_PICKUP' || missionState === 'IN_TRANSIT') {
        missionTimer -= dt
        if (missionTimer <= 0) {
          missionState = 'WAITING_PICKUP'
          missionTimer = 50
          driverRating = Math.max(1.0, +(driverRating - 0.2).toFixed(1))
          playChime(false)
          showBanner('Fare Timed Out! New Rider Assigned', '#f59e0b')
          pickNextSpot()
          spawnNewRiderAtSpot(targetSpotIdx)
        }
      }

      waypointRing.rotation.z += dt * 1.8
      const distToWaypoint = pos.distanceTo(waypointGroup.position)

      if (missionState === 'WAITING_PICKUP') {
        const dxToCar = pos.x - activePassenger.group.position.x
        const dzToCar = pos.z - activePassenger.group.position.z
        activePassenger.group.rotation.y = Math.atan2(dxToCar, dzToCar)

        if (distToWaypoint < 32) {
          activePassenger.rightArm.rotation.z = -2.5 + Math.sin(now * 0.015) * 0.4
        } else {
          activePassenger.rightArm.rotation.z = 0
        }

        if (distToWaypoint < 6.0 && Math.abs(speed) < 3.5) {
          missionState = 'BOARDING'
          boardingTimer = 2.6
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
          // Seat passenger cleanly inside front-left passenger seat (head stays under roof!)
          scene.remove(activePassenger.group)
          sprungBody.add(activePassenger.group)
          activePassenger.group.position.set(0.42, 0.44, -0.14)
          activePassenger.group.rotation.set(0, 0, 0)
          setPassengerSeatedPose(activePassenger, true)

          missionState = 'IN_TRANSIT'
          pickNextSpot()
          const tripDist = waypointGroup.position.distanceTo(pos)
          currentFareReward = Math.round(320 + tripDist * 2.6)
          missionTimer = Math.max(35, Math.round(tripDist * 0.45))
          playChime(true)
          showBanner(`Passenger Seated! Drive to ${missionSpots[targetSpotIdx].name}`, '#38bdf8')
        }
      } else if (missionState === 'IN_TRANSIT') {
        if (distToWaypoint < 6.0 && Math.abs(speed) < 3.5) {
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

          exitingTargetPos.copy(missionSpots[targetSpotIdx].curbPos)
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
          missionTimer = 50
          playChime(true)
          showBanner(`Trip Complete! +KES ${currentFareReward + tip} Earned`, '#10b981')
          pickNextSpot()
          spawnNewRiderAtSpot(targetSpotIdx)
        }
      }

      // =========================================================
      // TWO-WAY AI TRAFFIC SENSORS, SIGNALS & LANE DISCIPLINE
      // =========================================================
      for (let i = 0; i < aiCars.length; i++) {
        const ai = aiCars[i]
        const aiForward = new THREE.Vector3(Math.sin(ai.heading), 0, Math.cos(ai.heading))

        let desiredSpeed = ai.cruiseSpeed
        let blockedAhead = false

        if (ai.curve === outerCurve && !loopGreen) {
          if (ai.dir === 1) {
            const nearNorth = ai.pos.z < -50 && ai.pos.x > -24 && ai.pos.x < -7
            const nearSouth = ai.pos.z > 50 && ai.pos.x < 24 && ai.pos.x > 7
            const nearEast = ai.pos.x > 95 && ai.pos.z > -24 && ai.pos.z < -7
            const nearWest = ai.pos.x < -95 && ai.pos.z < 24 && ai.pos.z > 7
            if (nearNorth || nearSouth || nearEast || nearWest) desiredSpeed = 0
          } else {
            const nearNorth = ai.pos.z < -50 && ai.pos.x < 24 && ai.pos.x > 7
            const nearSouth = ai.pos.z > 50 && ai.pos.x > -24 && ai.pos.x < -7
            const nearEast = ai.pos.x > 95 && ai.pos.z < 24 && ai.pos.z > 7
            const nearWest = ai.pos.x < -95 && ai.pos.z > -24 && ai.pos.z < -7
            if (nearNorth || nearSouth || nearEast || nearWest) desiredSpeed = 0
          }
        } else if (ai.curve === innerCurve && !crossGreen) {
          const approachingLoopFromCenter =
            (Math.abs(ai.pos.x) < 6 && Math.abs(ai.pos.z) > 42 && Math.abs(ai.pos.z) < 54) ||
            (Math.abs(ai.pos.z) < 6 && Math.abs(ai.pos.x) > 88 && Math.abs(ai.pos.x) < 102)
          if (approachingLoopFromCenter) desiredSpeed = 0
        }

        const distCenter = Math.hypot(ai.pos.x, ai.pos.z)
        if (distCenter > 15 && distCenter < 23 && pos.distanceTo(ai.pos) < 17) {
          desiredSpeed = 0
        }

        const toPlayer = new THREE.Vector3().subVectors(pos, ai.pos)
        const forwardDistPlayer = toPlayer.dot(aiForward)
        const lateralDistPlayer = Math.abs(toPlayer.x * aiForward.z - toPlayer.z * aiForward.x)

        if (forwardDistPlayer > 0 && forwardDistPlayer < 18 && lateralDistPlayer < 2.4) {
          blockedAhead = true
          desiredSpeed =
            forwardDistPlayer < 8.5 ? 0 : Math.min(desiredSpeed, Math.max(0, speed * 0.85))
        }

        for (let j = 0; j < aiCars.length; j++) {
          if (i === j) continue
          const other = aiCars[j]
          const toOther = new THREE.Vector3().subVectors(other.pos, ai.pos)
          const forwardDist = toOther.dot(aiForward)
          const lateralDist = Math.abs(toOther.x * aiForward.z - toOther.z * aiForward.x)

          if (forwardDist > 0 && forwardDist < 17 && lateralDist < 2.3) {
            blockedAhead = true
            const otherForward = new THREE.Vector3(
              Math.sin(other.heading),
              0,
              Math.cos(other.heading)
            )
            const sameDir = aiForward.dot(otherForward) > 0
            desiredSpeed =
              forwardDist < 8.2 || !sameDir ? 0 : Math.min(desiredSpeed, other.speed * 0.85)
          }
        }

        const homeLane = ai.dir === 1 ? -3.0 : 3.0
        const passLane = ai.dir === 1 ? -0.9 : 0.9
        const isOvertaking = Math.abs(ai.targetLane - passLane) < 0.2

        if (
          ai.curve === outerCurve &&
          blockedAhead &&
          !isOvertaking &&
          desiredSpeed < ai.cruiseSpeed * 0.85 &&
          ai.speed > 2
        ) {
          let passClear = pos.distanceTo(ai.pos) > 18
          for (let j = 0; j < aiCars.length; j++) {
            if (i === j) continue
            const other = aiCars[j]
            if (other.pos.distanceTo(ai.pos) < 22 && Math.abs(other.lane) < 3.4) {
              passClear = false
              break
            }
          }
          if (passClear) ai.targetLane = passLane
        } else if (isOvertaking && !blockedAhead) {
          let homeClear = pos.distanceTo(ai.pos) > 16
          for (let j = 0; j < aiCars.length; j++) {
            if (i === j) continue
            const other = aiCars[j]
            if (Math.abs(other.lane - homeLane) < 1.8 && other.pos.distanceTo(ai.pos) < 18) {
              homeClear = false
              break
            }
          }
          if (homeClear) ai.targetLane = homeLane
        }

        const laneDelta = (ai.targetLane - ai.lane) * ai.dir
        const signalingRight = laneDelta > 0.2
        const signalingLeft = laneDelta < -0.2
        ai.rightSignalMat.color.setHex(signalingRight && blinkerOn ? 0xf59e0b : 0x451a03)
        ai.leftSignalMat.color.setHex(signalingLeft && blinkerOn ? 0xf59e0b : 0x451a03)

        const isAIBraking = desiredSpeed < ai.speed - 0.5 || ai.speed < 0.3
        ai.brakeMat.color.setHex(isAIBraking ? 0xff2a2a : 0x7f1d1d)
        const accelRate = desiredSpeed < ai.speed ? 16 : 6
        ai.speed += (desiredSpeed - ai.speed) * Math.min(1, dt * (accelRate / 10))
        ai.speed = Math.max(0, ai.speed)

        ai.t = (ai.t + (ai.dir * ai.speed * dt) / ai.curveLen + 1) % 1
        const p = ai.curve.getPointAt(ai.t)
        const tan = ai.curve.getTangentAt(ai.t)
        const normal = new THREE.Vector3(-tan.z, 0, tan.x)
        const dirTan = tan.clone().multiplyScalar(ai.dir)

        ai.lane += (ai.targetLane - ai.lane) * Math.min(1, dt * 2.4)
        ai.pos.copy(p).add(normal.multiplyScalar(ai.lane))
        ai.pos.y = 0.12
        ai.heading = Math.atan2(dirTan.x, dirTan.z)
      }

      // =========================================================
      // EXACT OBB CAR-TO-CAR COLLISION RESOLUTION
      // =========================================================
      for (const ai of aiCars) {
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
      }

      for (let i = 0; i < aiCars.length; i++) {
        for (let j = i + 1; j < aiCars.length; j++) {
          const a = aiCars[i]
          const b = aiCars[j]
          const mtv = resolveOBBCollision(
            { x: a.pos.x, z: a.pos.z, heading: a.heading, halfW: a.halfW, halfL: a.halfL },
            { x: b.pos.x, z: b.pos.z, heading: b.heading, halfW: b.halfW, halfL: b.halfL }
          )
          if (mtv) {
            a.pos.x += mtv.x * 0.5
            a.pos.z += mtv.z * 0.5
            b.pos.x -= mtv.x * 0.5
            b.pos.z -= mtv.z * 0.5
            a.speed = Math.min(a.speed, b.speed)
          }
        }
      }

      for (const ai of aiCars) {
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

      // Camera Modes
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
      } else {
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
      renderer.setRenderTarget(leftRT)
      renderer.render(scene, leftCam)
      renderer.setRenderTarget(rightRT)
      renderer.render(scene, rightCam)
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

      // Draw Live Rotating GPS Minimap (including Police Cruisers!)
      if (minimapCanvasRef.current) {
        const mmCtx = minimapCanvasRef.current.getContext('2d')
        if (mmCtx) {
          const size = 156
          const half = size / 2
          const scale = 0.62

          mmCtx.clearRect(0, 0, size, size)
          mmCtx.save()
          mmCtx.beginPath()
          mmCtx.arc(half, half, half - 2, 0, Math.PI * 2)
          mmCtx.clip()

          mmCtx.fillStyle = '#090f1a'
          mmCtx.fillRect(0, 0, size, size)

          mmCtx.translate(half, half)
          mmCtx.rotate(heading - Math.PI)
          mmCtx.scale(scale, scale)
          mmCtx.translate(-pos.x, -pos.z)

          mmCtx.strokeStyle = '#334155'
          mmCtx.lineWidth = 11
          mmCtx.beginPath()
          roadSamplePoints.forEach((pt, idx) => {
            if (idx === 0) mmCtx.moveTo(pt.x, pt.z)
            else mmCtx.lineTo(pt.x, pt.z)
          })
          mmCtx.closePath()
          mmCtx.stroke()

          mmCtx.fillStyle = '#334155'
          mmCtx.fillRect(-5.5, -62, 11, 124)
          mmCtx.fillRect(-110, -5.5, 220, 11)
          mmCtx.beginPath()
          mmCtx.arc(0, 0, 16, 0, Math.PI * 2)
          mmCtx.fill()

          for (const ai of aiCars) {
            mmCtx.fillStyle = ai.dir === 1 ? '#94a3b8' : '#fbbf24'
            mmCtx.beginPath()
            mmCtx.arc(ai.pos.x, ai.pos.z, 3.0, 0, Math.PI * 2)
            mmCtx.fill()
          }

          // Police Cruisers on Minimap (Flashing Red/Blue)
          for (const cop of policeCars) {
            mmCtx.fillStyle = strobeRed ? '#ef4444' : '#3b82f6'
            mmCtx.beginPath()
            mmCtx.arc(cop.pos.x, cop.pos.z, 4.8, 0, Math.PI * 2)
            mmCtx.fill()
          }

          const wp = waypointGroup.position
          mmCtx.fillStyle = missionState === 'WAITING_PICKUP' ? '#10b981' : '#38bdf8'
          mmCtx.beginPath()
          mmCtx.arc(wp.x, wp.z, 6.5, 0, Math.PI * 2)
          mmCtx.fill()

          mmCtx.restore()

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
      if (earningsRef.current) earningsRef.current.textContent = earnings.toLocaleString()
      if (tripsRef.current) tripsRef.current.textContent = String(completedTrips)
      if (ratingRef.current) ratingRef.current.textContent = driverRating.toFixed(1)
      if (wantedRef.current) {
        wantedRef.current.textContent = wantedLevel === 0 ? 'CLEAR' : '★'.repeat(wantedLevel)
        wantedRef.current.style.color = wantedLevel === 0 ? '#10b981' : '#ef4444'
      }
      if (timerRef.current) timerRef.current.textContent = `${Math.max(0, Math.ceil(missionTimer))}s`

      if (now - lastDashUpdate > 75) {
        updateDashDisplay(kmh, gearLabel)
        lastDashUpdate = now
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
      if (audioCtx) audioCtx.close().catch(() => {})
      rearRT.dispose()
      leftRT.dispose()
      rightRT.dispose()
      dashTex.dispose()
      renderer.dispose()
      mount.innerHTML = ''
    }
  }, [])

  const toggleMute = () => {
    const next = !soundMutedRef.current
    soundMutedRef.current = next
    setSoundMuted(next)
  }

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
      }}
    >
      <div ref={mountRef} style={{ width: '100%', height: '100%' }} />

      {/* Top-Left Controls & Telemetry */}
      <div
        style={{
          position: 'absolute',
          top: 16,
          left: 16,
          color: 'white',
          background: 'rgba(10, 15, 25, 0.76)',
          backdropFilter: 'blur(8px)',
          padding: '12px 16px',
          borderRadius: 12,
          border: '1px solid rgba(255,255,255,0.12)',
          maxWidth: 340,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontWeight: 700, fontSize: 15 }}>Westlands City Drive</span>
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
        <div style={{ fontSize: 12, color: '#cbd5e1', marginTop: 6, lineHeight: 1.5 }}>
          <b>W/S</b> Gas & Brake · <b>A/D</b> Steer · <b>Space</b> Handbrake · <b>H</b> Horn
          <br />
          <b>C</b> Cam (<span style={{ color: '#38bdf8', fontWeight: 700 }}>{camMode}</span>) ·{' '}
          <b>T</b> Sky (<span style={{ color: '#fbbf24', fontWeight: 700 }}>{timeOfDay}</span>) ·{' '}
          <b>R</b> Reset
        </div>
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
          minWidth: 225,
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
            Timer: <b ref={timerRef} style={{ color: '#38bdf8' }}>50s</b>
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

      {/* Bottom-Left GPS Minimap */}
      <div
        style={{
          position: 'absolute',
          bottom: 20,
          left: 20,
          width: 156,
          height: 156,
          borderRadius: '50%',
          border: '3px solid rgba(56, 189, 248, 0.55)',
          boxShadow: '0 8px 24px rgba(0,0,0,0.6)',
          overflow: 'hidden',
          background: '#090f1a',
        }}
      >
        <canvas ref={minimapCanvasRef} width={156} height={156} />
      </div>

      {/* Bottom-Right Digital Speedometer */}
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
        <div style={{ fontSize: 32, fontWeight: 800, lineHeight: 1 }}>
          <span ref={gearRef} style={{ fontSize: 16, color: '#38bdf8', marginRight: 10 }}>
            P
          </span>
          <span ref={speedRef}>0</span> <span style={{ fontSize: 14, color: '#94a3b8' }}>km/h</span>
        </div>
      </div>
    </div>
  )
}