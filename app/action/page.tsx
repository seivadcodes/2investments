'use client'
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { AnimState, BoxerRig } from '../../boxing/types'
import { CHARACTERS } from '../../boxing/characters'
import { buildBoxer } from '../../boxing/buildBoxer'
import {
  createFootPinState,
  enforceFloorContact,
  pinStanceFootAndGround,
} from '../../boxing/ik'
import {
  applyBoxerPose,
  applyTechnicalStandUpPose,
  whiplashCurve,
} from '../../boxing/animations'

type CameraMode = 'auto' | 'free' | 'wide' | 'hero_ots' | 'rival_low' | 'top'

interface Droplet {
  mesh: THREE.Mesh
  vel: THREE.Vector3
  life: number
  isCrimson: boolean
}

interface BoxingBeat {
  label: string
  duration: number
  attackerSide: 'hero' | 'rival'
  attackerMove: AnimState
  defenderMove: AnimState
  targetPart: 'chin' | 'body'
  hitWaves: { u: number; limb: 'left' | 'right'; severity: 'light' | 'heavy' | 'crushing' }[]
  isKnockdown?: boolean
}

const TOTAL_DURATION = 90
const CANVAS_Y = 0.25
const FLOOR_SURFACE_Y = CANVAS_Y + 0.02
const ARENA_RADIUS = 4.5
const RING_WALK_LIMIT = 3.35

const CAMERA_OPTIONS: { id: CameraMode; label: string; keyHint: string }[] = [
  { id: 'auto', label: 'Auto Cut', keyHint: '1' },
  { id: 'free', label: 'Free Orbit (Mouse)', keyHint: '2' },
  { id: 'wide', label: 'Ring Wide', keyHint: '3' },
  { id: 'hero_ots', label: 'Hero OTS', keyHint: '4' },
  { id: 'rival_low', label: 'Rival Low', keyHint: '5' },
  { id: 'top', label: 'Overhead', keyHint: '6' },
]

const BOXING_BEATS: BoxingBeat[] = [
  {
    label: 'EXCHANGE 01 · VIPER STEP-IN RAMROD JAB',
    duration: 1.05,
    attackerSide: 'hero',
    attackerMove: 'power_jab',
    defenderMove: 'idle_guard',
    targetPart: 'chin',
    hitWaves: [{ u: 0.21, limb: 'left', severity: 'light' }],
  },
  {
    label: 'EXCHANGE 02 · VIPER HEAVY 1–2 JAB → CROSS',
    duration: 1.48,
    attackerSide: 'hero',
    attackerMove: 'jab_cross',
    defenderMove: 'strafe_right',
    targetPart: 'chin',
    hitWaves: [
      { u: 0.11, limb: 'left', severity: 'light' },
      { u: 0.43, limb: 'right', severity: 'heavy' },
    ],
  },
  {
    label: 'EXCHANGE 03 · SLUGGER COUNTER JAB → CROSS',
    duration: 1.48,
    attackerSide: 'rival',
    attackerMove: 'jab_cross',
    defenderMove: 'strafe_left',
    targetPart: 'chin',
    hitWaves: [
      { u: 0.11, limb: 'left', severity: 'light' },
      { u: 0.43, limb: 'right', severity: 'heavy' },
    ],
  },
  {
    label: 'EXCHANGE 04 · VIPER OUTSIDE SLIP → LIVER HOOK',
    duration: 1.4,
    attackerSide: 'hero',
    attackerMove: 'slip_hook',
    defenderMove: 'idle_guard',
    targetPart: 'body',
    hitWaves: [{ u: 0.35, limb: 'left', severity: 'crushing' }],
  },
  {
    label: 'EXCHANGE 05 · SLUGGER STEP-IN POWER JAB',
    duration: 1.05,
    attackerSide: 'rival',
    attackerMove: 'power_jab',
    defenderMove: 'strafe_left',
    targetPart: 'chin',
    hitWaves: [{ u: 0.21, limb: 'left', severity: 'heavy' }],
  },
  {
    label: 'EXCHANGE 06 · SLUGGER OUTSIDE SLIP → BODY HOOK',
    duration: 1.4,
    attackerSide: 'rival',
    attackerMove: 'slip_hook',
    defenderMove: 'idle_guard',
    targetPart: 'body',
    hitWaves: [{ u: 0.35, limb: 'left', severity: 'crushing' }],
  },
  {
    label: 'EXCHANGE 07 · KNOCKDOWN 1–2 CROSS! RECOVERY',
    duration: 2.8,
    attackerSide: 'hero',
    attackerMove: 'jab_cross',
    defenderMove: 'idle_guard',
    targetPart: 'chin',
    hitWaves: [{ u: 0.22, limb: 'right', severity: 'crushing' }],
    isKnockdown: true,
  },
]

const CYCLE_DURATION = BOXING_BEATS.reduce((acc, b) => acc + b.duration, 0)

export default function UndergroundArenaPage() {
  const mountRef = useRef<HTMLDivElement>(null)
  const [playing, setPlaying] = useState(true)
  const [currentTime, setCurrentTime] = useState(0)
  const [hudHidden, setHudHidden] = useState(false)
  const [comboLabel, setComboLabel] = useState(BOXING_BEATS[0].label)
  const [audioEnabled, setAudioEnabled] = useState(true)
  const [audioUnlocked, setAudioUnlocked] = useState(false)
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1)
  const [cameraMode, setCameraMode] = useState<CameraMode>('auto')

  const playingRef = useRef(true)
  const timeRef = useRef(0)
  const audioEnabledRef = useRef(true)
  const speedRef = useRef<number>(1)
  const cameraModeRef = useRef<CameraMode>('auto')
  const triggeredWavesRef = useRef<Set<string>>(new Set())
  const resetPinsRef = useRef(false)

  useEffect(() => {
    playingRef.current = playing
  }, [playing])

  useEffect(() => {
    audioEnabledRef.current = audioEnabled
  }, [audioEnabled])

  useEffect(() => {
    speedRef.current = playbackSpeed
  }, [playbackSpeed])

  useEffect(() => {
    cameraModeRef.current = cameraMode
  }, [cameraMode])

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return

    let cancelled = false
    let raf = 0

    // =========================================================
    // COMBAT FOLEY ENGINE
    // =========================================================
    let audioCtx: AudioContext | null = null
    const triggeredWaves = triggeredWavesRef.current
    triggeredWaves.clear()

    const ensureAudio = () => {
      if (!audioCtx) {
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
        audioCtx = new Ctx()
      }
      if (audioCtx.state === 'suspended') {
        audioCtx
          .resume()
          .then(() => setAudioUnlocked(true))
          .catch(() => {})
      } else if (audioCtx.state === 'running') {
        setAudioUnlocked(true)
      }
    }

    const unlockOnGesture = () => ensureAudio()
    window.addEventListener('pointerdown', unlockOnGesture)
    window.addEventListener('keydown', unlockOnGesture)

    const playBrutalImpact = (severity: 'light' | 'heavy' | 'crushing' | 'mat_slam') => {
      if (!audioEnabledRef.current) return
      ensureAudio()
      if (!audioCtx || audioCtx.state !== 'running') return
      const now = audioCtx.currentTime
      const pitchScale = Math.max(0.45, Math.min(1.2, speedRef.current))

      const osc = audioCtx.createOscillator()
      const g = audioCtx.createGain()
      osc.type = severity === 'crushing' || severity === 'mat_slam' ? 'triangle' : 'sine'
      const baseFreq =
        severity === 'mat_slam'
          ? 92
          : severity === 'crushing'
            ? 125
            : severity === 'heavy'
              ? 155
              : 195
      const subDur =
        (severity === 'crushing' || severity === 'mat_slam'
          ? 0.44
          : severity === 'heavy'
            ? 0.26
            : 0.14) / Math.max(0.5, pitchScale)

      osc.frequency.setValueAtTime(baseFreq * pitchScale, now)
      osc.frequency.exponentialRampToValueAtTime(18 * pitchScale, now + subDur)
      g.gain.setValueAtTime(
        severity === 'crushing' || severity === 'mat_slam'
          ? 0.65
          : severity === 'heavy'
            ? 0.45
            : 0.28,
        now
      )
      g.gain.exponentialRampToValueAtTime(0.001, now + subDur)
      osc.connect(g)
      g.connect(audioCtx.destination)
      osc.start(now)
      osc.stop(now + subDur + 0.02)

      const dur = severity === 'crushing' ? 0.22 : 0.12
      const buf = audioCtx.createBuffer(
        1,
        Math.floor(audioCtx.sampleRate * dur),
        audioCtx.sampleRate
      )
      const data = buf.getChannelData(0)
      for (let i = 0; i < data.length; i++) {
        const env = Math.exp(-i / (audioCtx.sampleRate * (severity === 'crushing' ? 0.038 : 0.02)))
        data[i] = (Math.random() * 2 - 1) * env
      }
      const noise = audioCtx.createBufferSource()
      noise.buffer = buf

      const filter = audioCtx.createBiquadFilter()
      filter.type = 'bandpass'
      filter.frequency.value = (severity === 'crushing' ? 680 : 1250) * pitchScale
      filter.Q.value = 1.5

      const nGain = audioCtx.createGain()
      nGain.gain.setValueAtTime(
        severity === 'mat_slam' ? 0.16 : severity === 'crushing' ? 0.45 : 0.28,
        now
      )
      nGain.gain.exponentialRampToValueAtTime(0.001, now + dur)
      noise.connect(filter)
      filter.connect(nGain)
      nGain.connect(audioCtx.destination)
      noise.start(now)
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault()
        setPlaying((p) => !p)
      }
      if (e.code === 'KeyH') setHudHidden((h) => !h)
      if (e.code === 'KeyS') {
        setPlaybackSpeed((prev) => (prev < 0.8 ? 1 : 0.25))
      }
      if (e.code === 'Digit1') setCameraMode('auto')
      if (e.code === 'Digit2') setCameraMode('free')
      if (e.code === 'Digit3') setCameraMode('wide')
      if (e.code === 'Digit4') setCameraMode('hero_ots')
      if (e.code === 'Digit5') setCameraMode('rival_low')
      if (e.code === 'Digit6') setCameraMode('top')
      if (e.code === 'ArrowRight') {
        triggeredWavesRef.current.clear()
        resetPinsRef.current = true
        timeRef.current = Math.min(TOTAL_DURATION, timeRef.current + 3)
        setCurrentTime(timeRef.current)
      }
      if (e.code === 'ArrowLeft') {
        triggeredWavesRef.current.clear()
        resetPinsRef.current = true
        timeRef.current = Math.max(0, timeRef.current - 3)
        setCurrentTime(timeRef.current)
      }
    }
    window.addEventListener('keydown', onKeyDown)

    mount.innerHTML = ''
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    })
    renderer.setSize(window.innerWidth, window.innerHeight)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.08
    renderer.domElement.style.display = 'block'
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    mount.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x07090e)
    scene.fog = new THREE.FogExp2(0x07090e, 0.026)

    const camera = new THREE.PerspectiveCamera(
      38,
      window.innerWidth / window.innerHeight,
      0.1,
      200
    )
    camera.position.set(0, 2.2, 3.8)
    scene.add(camera)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.07
    controls.minDistance = 1.1
    controls.maxDistance = 11.5
    controls.maxPolarAngle = Math.PI / 2 - 0.03
    controls.target.set(0, 1.35, 0)
    controls.enabled = false

    // =========================================================
    // FIGHT ARENA & CAGE
    // =========================================================
    scene.add(new THREE.HemisphereLight(0x334155, 0x05070a, 0.65))

    const mainOverhead = new THREE.SpotLight(0xf8fafc, 55, 32, Math.PI / 3.4, 0.45, 1.1)
    mainOverhead.position.set(0, 8.8, 0)
    mainOverhead.castShadow = true
    mainOverhead.shadow.mapSize.set(2048, 2048)
    mainOverhead.shadow.bias = -0.0004
    scene.add(mainOverhead)

    const crimsonRim = new THREE.SpotLight(0xdc2626, 32, 26, Math.PI / 3, 0.55, 1.2)
    crimsonRim.position.set(-6.5, 4.5, 6.5)
    scene.add(crimsonRim)

    const iceRim = new THREE.SpotLight(0x38bdf8, 28, 26, Math.PI / 3, 0.55, 1.2)
    iceRim.position.set(6.5, 4.5, -6.5)
    scene.add(iceRim)

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(120, 120),
      new THREE.MeshStandardMaterial({ color: 0x090b10, roughness: 0.7 })
    )
    floor.rotation.x = -Math.PI / 2
    floor.receiveShadow = true
    scene.add(floor)

    const arenaBase = new THREE.Mesh(
      new THREE.CylinderGeometry(ARENA_RADIUS + 0.35, ARENA_RADIUS + 0.45, CANVAS_Y, 8),
      new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.6, metalness: 0.3 })
    )
    arenaBase.position.y = CANVAS_Y / 2
    arenaBase.receiveShadow = true
    scene.add(arenaBase)

    const fightCanvas = new THREE.Mesh(
      new THREE.CylinderGeometry(ARENA_RADIUS, ARENA_RADIUS, 0.02, 8),
      new THREE.MeshStandardMaterial({
        color: 0x1c2029,
        roughness: 0.78,
        metalness: 0.08,
      })
    )
    fightCanvas.position.y = CANVAS_Y + 0.01
    fightCanvas.receiveShadow = true
    scene.add(fightCanvas)

    const outerRingLine = new THREE.Mesh(
      new THREE.RingGeometry(2.35, 2.44, 48),
      new THREE.MeshBasicMaterial({ color: 0x991b1b, side: THREE.DoubleSide })
    )
    outerRingLine.rotation.x = -Math.PI / 2
    outerRingLine.position.y = FLOOR_SURFACE_Y + 0.002
    scene.add(outerRingLine)

    const innerRingLine = new THREE.Mesh(
      new THREE.RingGeometry(0.85, 0.91, 36),
      new THREE.MeshBasicMaterial({ color: 0x475569, side: THREE.DoubleSide })
    )
    innerRingLine.rotation.x = -Math.PI / 2
    innerRingLine.position.y = FLOOR_SURFACE_Y + 0.002
    scene.add(innerRingLine)

    const postMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.45 })
    const redPadMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.5 })
    const railMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.35,
      metalness: 0.8,
    })
    const wireMat = new THREE.MeshBasicMaterial({
      color: 0x475569,
      wireframe: true,
      transparent: true,
      opacity: 0.32,
    })

    const octCorners: THREE.Vector3[] = []
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + Math.PI / 8
      const px = Math.cos(ang) * ARENA_RADIUS
      const pz = Math.sin(ang) * ARENA_RADIUS
      octCorners.push(new THREE.Vector3(px, CANVAS_Y, pz))

      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.11, 1.85, 12),
        i % 4 === 0 ? redPadMat : postMat
      )
      post.position.set(px, CANVAS_Y + 0.925, pz)
      post.castShadow = true
      scene.add(post)
    }

    for (let i = 0; i < 8; i++) {
      const p1 = octCorners[i]
      const p2 = octCorners[(i + 1) % 8]
      const mid = p1.clone().add(p2).multiplyScalar(0.5)
      const len = p1.distanceTo(p2)
      const yaw = Math.atan2(p2.x - p1.x, p2.z - p1.z)

      ;[0.22, 1.78].forEach((ry) => {
        const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, len, 10), railMat)
        rail.position.set(mid.x, CANVAS_Y + ry, mid.z)
        rail.rotation.set(Math.PI / 2, 0, -yaw)
        scene.add(rail)
      })

      const fence = new THREE.Mesh(new THREE.PlaneGeometry(len, 1.54, 14, 8), wireMat)
      fence.position.set(mid.x, CANVAS_Y + 1.0, mid.z)
      fence.rotation.y = yaw + Math.PI / 2
      scene.add(fence)
    }

    // =========================================================
    // BUILD FIGHTERS & REFEREE + ZERO-SLIDE FOOT PIN STATES
    // =========================================================
    const hero: BoxerRig = buildBoxer(scene, CHARACTERS.agile)
    const rival: BoxerRig = buildBoxer(scene, CHARACTERS.slugger)
    const referee: BoxerRig = buildBoxer(scene, CHARACTERS.referee)

    const heroPin = createFootPinState(FLOOR_SURFACE_Y, -0.52, 0, Math.PI * 0.5)
    const rivalPin = createFootPinState(FLOOR_SURFACE_Y, 0.52, 0, -Math.PI * 0.5)
    const refPin = createFootPinState(FLOOR_SURFACE_Y, 0, -1.75, 0)

    const resetAllFootPins = () => {
      heroPin.worldPos.set(-0.52, FLOOR_SURFACE_Y, 0)
      heroPin.facingYaw = Math.PI * 0.5
      heroPin.hasLockedFoot = false
      heroPin.plantedFoot = 'none'

      rivalPin.worldPos.set(0.52, FLOOR_SURFACE_Y, 0)
      rivalPin.facingYaw = -Math.PI * 0.5
      rivalPin.hasLockedFoot = false
      rivalPin.plantedFoot = 'none'

      refPin.worldPos.set(0, FLOOR_SURFACE_Y, -1.75)
      refPin.facingYaw = 0
      refPin.hasLockedFoot = false
      refPin.plantedFoot = 'none'
    }

    // =========================================================
    // SWEAT/CRIMSON SPRAY & PERSISTENT CANVAS SPLATTERS
    // =========================================================
    const droplets: Droplet[] = []
    const dropGeo = new THREE.SphereGeometry(0.022, 6, 6)
    const sweatMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.1,
      transparent: true,
      opacity: 0.85,
    })
    const crimsonMat = new THREE.MeshStandardMaterial({
      color: 0x7f1d1d,
      roughness: 0.2,
    })

    const splatterGeo = new THREE.CircleGeometry(0.13, 10)
    const splatters: THREE.Mesh[] = []
    let splatterIdx = 0
    for (let i = 0; i < 65; i++) {
      const m = new THREE.Mesh(
        splatterGeo,
        new THREE.MeshStandardMaterial({
          color: 0x450a0a,
          roughness: 0.25,
          transparent: true,
          opacity: 0.82,
        })
      )
      m.rotation.x = -Math.PI / 2
      m.visible = false
      scene.add(m)
      splatters.push(m)
    }

    const leaveCanvasSplatter = (x: number, z: number, scale: number) => {
      const s = splatters[splatterIdx % splatters.length]
      splatterIdx++
      s.position.set(
        x + (Math.random() - 0.5) * 0.35,
        FLOOR_SURFACE_Y + 0.002,
        z + (Math.random() - 0.5) * 0.35
      )
      s.scale.setScalar(scale * (0.65 + Math.random() * 1.15))
      s.visible = true
    }

    const spawnVisceralSpray = (
      worldHitPos: THREE.Vector3,
      impulseDir: THREE.Vector3,
      severity: 'light' | 'heavy' | 'crushing'
    ) => {
      const count = severity === 'crushing' ? 32 : severity === 'heavy' ? 18 : 10
      for (let i = 0; i < count; i++) {
        const isCrimson = i % 3 !== 0
        const mesh = new THREE.Mesh(dropGeo, isCrimson ? crimsonMat : sweatMat)
        mesh.position.copy(worldHitPos)

        const spread = severity === 'crushing' ? 4.2 : 2.6
        const vel = impulseDir
          .clone()
          .multiplyScalar((severity === 'crushing' ? 5.6 : 3.5) + Math.random() * 2.5)
          .add(
            new THREE.Vector3(
              (Math.random() - 0.5) * spread,
              0.9 + Math.random() * 2.8,
              (Math.random() - 0.5) * spread
            )
          )

        scene.add(mesh)
        droplets.push({
          mesh,
          vel,
          life: 0.38 + Math.random() * 0.24,
          isCrimson,
        })
      }

      if (severity !== 'light') {
        leaveCanvasSplatter(worldHitPos.x, worldHitPos.z, severity === 'crushing' ? 1.65 : 0.95)
      }
    }

    // =========================================================
    // 90-SECOND ZERO-SLIDE BOXING BOUT + REFEREE OFFICIATING
    // =========================================================
    let lastFrame = performance.now()
    let lastUiSync = 0
    let hitStopTimer = 0
    let camShake = 0
    let camPunchZoom = 0
    let prevCamMode: CameraMode = cameraModeRef.current
    let wasDefenderDown = false
    const prevMidPoint = new THREE.Vector3(0, FLOOR_SURFACE_Y, 0)

    const tempStrikePos = new THREE.Vector3()
    const tempTargetPos = new THREE.Vector3()
    const tempContactPos = new THREE.Vector3()
    const tempStrikeDir = new THREE.Vector3()
    const heroWorldHip = new THREE.Vector3()
    const rivalWorldHip = new THREE.Vector3()

    const animate = (now: number) => {
      if (cancelled) return
      raf = requestAnimationFrame(animate)

      const rawDt = Math.min((now - lastFrame) / 1000, 0.05)
      lastFrame = now

      if (resetPinsRef.current) {
        resetPinsRef.current = false
        resetAllFootPins()
      }

      if (hitStopTimer > 0) {
        hitStopTimer -= rawDt
      } else if (playingRef.current) {
        timeRef.current += rawDt * speedRef.current
        if (timeRef.current >= TOTAL_DURATION) {
          timeRef.current = 0
          triggeredWavesRef.current.clear()
          resetAllFootPins()
        }
      }

      const t = timeRef.current

      for (let i = droplets.length - 1; i >= 0; i--) {
        const d = droplets[i]
        d.life -= rawDt
        d.vel.y -= 16.5 * rawDt
        d.mesh.position.addScaledVector(d.vel, rawDt)

        if (d.mesh.position.y <= FLOOR_SURFACE_Y + 0.005) {
          if (d.isCrimson && Math.random() < 0.4) {
            leaveCanvasSplatter(d.mesh.position.x, d.mesh.position.z, 0.6)
          }
          scene.remove(d.mesh)
          droplets.splice(i, 1)
          continue
        }

        if (d.life <= 0) {
          scene.remove(d.mesh)
          droplets.splice(i, 1)
        }
      }

      // Active boxing beat & local elapsed time
      const cycleIndex = Math.floor(t / CYCLE_DURATION)
      let rem = t % CYCLE_DURATION
      let beatIdxInCycle = 0
      for (let i = 0; i < BOXING_BEATS.length; i++) {
        if (rem < BOXING_BEATS[i].duration || i === BOXING_BEATS.length - 1) {
          beatIdxInCycle = i
          break
        }
        rem -= BOXING_BEATS[i].duration
      }

      const beat = BOXING_BEATS[beatIdxInCycle]
      const globalBeatIndex = cycleIndex * BOXING_BEATS.length + beatIdxInCycle
      const localT = rem
      const u = Math.min(1, localT / beat.duration)

      const attacker: BoxerRig = beat.attackerSide === 'hero' ? hero : rival
      const defender: BoxerRig = beat.attackerSide === 'hero' ? rival : hero
      const attackerPin = beat.attackerSide === 'hero' ? heroPin : rivalPin
      const defenderPin = beat.attackerSide === 'hero' ? rivalPin : heroPin
      const targetMarker =
        beat.targetPart === 'body' ? defender.bodyTarget : defender.chinTarget

      const blendRate = Math.min(1, Math.max(rawDt, 0.016) * 18)
      const isDefenderDown = Boolean(beat.isKnockdown && u >= 0.22)

      // When defender rises from a knockdown, sync their foot pin seamlessly without sliding
      if (wasDefenderDown && !isDefenderDown) {
        defenderPin.worldPos.set(
          defender.root.position.x,
          FLOOR_SURFACE_Y,
          defender.root.position.z
        )
        defenderPin.hasLockedFoot = false
        defenderPin.plantedFoot = 'none'
      }
      wasDefenderDown = isDefenderDown

      // Real-time distance & facing angles between fighters
      const sepDx = rivalPin.worldPos.x - heroPin.worldPos.x
      const sepDz = rivalPin.worldPos.z - heroPin.worldPos.z
      const fighterDist = Math.hypot(sepDx, sepDz)
      const heroDesiredYaw = Math.atan2(sepDx, sepDz)
      const rivalDesiredYaw = Math.atan2(-sepDx, -sepDz)

      const attackerDesiredYaw =
        beat.attackerSide === 'hero' ? heroDesiredYaw : rivalDesiredYaw
      const defenderDesiredYaw =
        beat.attackerSide === 'hero' ? rivalDesiredYaw : heroDesiredYaw

      // 1. Defender Footwork & Pose (steps if out of pocket, otherwise holds planted guard)
      if (!isDefenderDown) {
        let defMove: AnimState = beat.defenderMove
        if (fighterDist > 1.25) {
          defMove = 'walk_natural' // Step in to close gap
        } else if (fighterDist < 0.78) {
          defMove = beat.attackerSide === 'hero' ? 'strafe_right' : 'strafe_left' // Circle out when crowded
        }
        const defStanceFoot = applyBoxerPose(defender, t, defMove, blendRate)
        pinStanceFootAndGround(
          defender,
          defStanceFoot,
          defenderPin,
          FLOOR_SURFACE_Y,
          RING_WALK_LIMIT,
          defenderDesiredYaw,
          0.16
        )
      }

      // 2. Attacker Footwork & Strike Pose (steps in if out of punching range, then fires combo)
      defender.root.updateMatrixWorld(true)
      targetMarker.getWorldPosition(tempTargetPos)

      let atkMove: AnimState = beat.attackerMove
      let atkTime = beat.isKnockdown ? Math.min(localT, 1.48) : localT
      let useStrikeTarget: THREE.Vector3 | undefined = tempTargetPos

      if (!beat.isKnockdown && fighterDist > 1.18 && u < 0.45) {
        // Walk forward into punching range first—zero sliding!
        atkMove = 'walk_natural'
        atkTime = t
        useStrikeTarget = undefined
      }

      const atkStanceFoot = applyBoxerPose(
        attacker,
        atkTime,
        atkMove,
        blendRate,
        undefined,
        useStrikeTarget
      )
      pinStanceFootAndGround(
        attacker,
        atkStanceFoot,
        attackerPin,
        FLOOR_SURFACE_Y,
        RING_WALK_LIMIT,
        attackerDesiredYaw,
        0.18
      )

      // 3. Knockdown or Visceral Whiplash on Defender
      if (isDefenderDown) {
        defender.root.position.set(
          defenderPin.worldPos.x,
          FLOOR_SURFACE_Y,
          defenderPin.worldPos.z
        )
        defender.root.rotation.set(0, defenderDesiredYaw, 0)
        applyTechnicalStandUpPose(defender, (u - 0.22) / 0.78)
        defenderPin.hasLockedFoot = false
      } else {
        let totalHit = 0
        let activeWaveIdx = 0
        let maxSeverity: 'light' | 'heavy' | 'crushing' = 'light'

        for (let idx = 0; idx < beat.hitWaves.length; idx++) {
          const hw = beat.hitWaves[idx]
          const w = whiplashCurve(u, hw.u)
          if (w > totalHit) {
            totalHit = w
            activeWaveIdx = idx
            maxSeverity = hw.severity
          }
        }

        if (totalHit > 0.001) {
          const knock =
            maxSeverity === 'crushing' ? 0.16 : maxSeverity === 'heavy' ? 0.11 : 0.07
          defender.hips.position.z -= totalHit * knock
          defender.hips.rotation.z += totalHit * (activeWaveIdx === 0 ? -0.14 : 0.16)
          defender.chest.rotation.x -= totalHit * (maxSeverity === 'crushing' ? 0.42 : 0.26)
          defender.neck.rotation.x -= totalHit * (maxSeverity === 'crushing' ? 0.65 : 0.38)
          defender.neck.rotation.y += totalHit * (activeWaveIdx === 0 ? -0.48 : 0.52)
        }
      }

      // 4. Ground Contact Check (only overrides Y during knockdown so planted feet never slide)
      if (isDefenderDown) {
        enforceFloorContact(defender, FLOOR_SURFACE_Y, true)
      }

      hero.root.updateMatrixWorld(true)
      rival.root.updateMatrixWorld(true)
      hero.hips.getWorldPosition(heroWorldHip)
      rival.hips.getWorldPosition(rivalWorldHip)

      // 5. Referee Zero-Slide Footwork & Officiating
      const midPoint = hero.root.position.clone().add(rival.root.position).multiplyScalar(0.5)
      const fightAxis = rival.root.position.clone().sub(hero.root.position).setY(0)
      if (fightAxis.lengthSq() < 1e-5) fightAxis.set(1, 0, 0)
      fightAxis.normalize()

      const perpA = new THREE.Vector3(-fightAxis.z, 0, fightAxis.x)
      const perpB = perpA.clone().negate()
      const candA = midPoint.clone().addScaledVector(perpA, 1.75)
      const candB = midPoint.clone().addScaledVector(perpB, 1.75)
      const openSide = candA.lengthSq() <= candB.lengthSq() ? perpA : perpB

      const focusPt = isDefenderDown ? defender.root.position : midPoint
      const vantageDist = isDefenderDown ? 1.18 : 1.75
      const desiredRefPos = focusPt.clone().addScaledVector(openSide, vantageDist)

      // Clamp vantage point inside ring
      const refDesiredLen = Math.hypot(desiredRefPos.x, desiredRefPos.z)
      if (refDesiredLen > RING_WALK_LIMIT) {
        desiredRefPos.x = (desiredRefPos.x / refDesiredLen) * RING_WALK_LIMIT
        desiredRefPos.z = (desiredRefPos.z / refDesiredLen) * RING_WALK_LIMIT
      }

      const toVantageX = desiredRefPos.x - refPin.worldPos.x
      const toVantageZ = desiredRefPos.z - refPin.worldPos.z
      const distToVantage = Math.hypot(toVantageX, toVantageZ)

      // Face the direction of travel when sprinting/walking, or face the fighters when strafing/idle
      const yawToFighters = Math.atan2(
        focusPt.x - refPin.worldPos.x,
        focusPt.z - refPin.worldPos.z
      )
      const yawToVantage = Math.atan2(toVantageX, toVantageZ)

      let refMove: AnimState = 'idle_guard'
      let refTargetYaw = yawToFighters

      if (distToVantage > 0.9) {
        refMove = 'sprint_burst'
        refTargetYaw = yawToVantage
      } else if (distToVantage > 0.24) {
        // Decide whether to step sideways (strafe) or walk forward
        const fwdX = Math.sin(yawToFighters)
        const fwdZ = Math.cos(yawToFighters)
        const rightX = Math.cos(yawToFighters)
        const rightZ = -Math.sin(yawToFighters)

        const fwdDot = toVantageX * fwdX + toVantageZ * fwdZ
        const sideDot = toVantageX * rightX + toVantageZ * rightZ

        if (Math.abs(sideDot) > Math.abs(fwdDot) * 0.9) {
          refMove = sideDot < 0 ? 'strafe_left' : 'strafe_right'
          refTargetYaw = yawToFighters
        } else {
          refMove = 'walk_natural'
          refTargetYaw = yawToVantage
        }
      }

      const refStanceFoot = applyBoxerPose(referee, t, refMove, blendRate)

      // Alert officiating arm posture (or knockdown count wave)
      if (refMove !== 'sprint_burst' && refMove !== 'walk_natural') {
        const countWave = isDefenderDown && u > 0.35 ? Math.sin(t * 9.5) * 0.32 : 0
        referee.leftShoulder.rotation.set(-0.46, 0.18, 0.22)
        referee.leftElbow.rotation.set(-1.12, 0, 0)
        referee.rightShoulder.rotation.set(
          -0.46 - Math.max(0, countWave),
          -0.18,
          -0.22 - countWave * 0.4
        )
        referee.rightElbow.rotation.set(-1.12 + countWave * 0.5, 0, 0)
      }

      pinStanceFootAndGround(
        referee,
        refStanceFoot,
        refPin,
        FLOOR_SURFACE_Y,
        RING_WALK_LIMIT,
        refTargetYaw,
        0.15
      )

      // 6. Trigger Hit Effects & Audio at Exact Ballistic Peak Frames
      for (let idx = 0; idx < beat.hitWaves.length; idx++) {
        const hw = beat.hitWaves[idx]
        const waveKey = `${globalBeatIndex}_${idx}`
        if (u >= hw.u && !triggeredWavesRef.current.has(waveKey) && playingRef.current) {
          triggeredWavesRef.current.add(waveKey)
          const strikeLimb = hw.limb === 'left' ? attacker.leftFist : attacker.rightFist
          strikeLimb.getWorldPosition(tempStrikePos)
          targetMarker.getWorldPosition(tempTargetPos)
          tempContactPos.copy(tempStrikePos).lerp(tempTargetPos, 0.55)

          tempStrikeDir.copy(rivalWorldHip).sub(heroWorldHip)
          if (attacker === rival) tempStrikeDir.negate()
          tempStrikeDir.normalize()
          tempStrikeDir.y = 0.28

          spawnVisceralSpray(tempContactPos, tempStrikeDir, hw.severity)
          playBrutalImpact(hw.severity)

          camShake =
            hw.severity === 'crushing' ? 0.14 : hw.severity === 'heavy' ? 0.075 : 0.038
          camPunchZoom = hw.severity === 'crushing' ? 4.8 : 2.1
          if (hw.severity === 'crushing') hitStopTimer = 0.055
        }
      }

      const slamKey = `${globalBeatIndex}_slam`
      if (
        beat.isKnockdown &&
        u >= 0.42 &&
        !triggeredWavesRef.current.has(slamKey) &&
        playingRef.current
      ) {
        triggeredWavesRef.current.add(slamKey)
        playBrutalImpact('mat_slam')
        camShake = 0.11
      }

      // 7. Multi-Camera Director
      const activeMode = cameraModeRef.current

      if (activeMode !== prevCamMode) {
        prevCamMode = activeMode
        if (activeMode === 'free') {
          controls.enabled = true
          controls.target.set(midPoint.x, FLOOR_SURFACE_Y + 1.15, midPoint.z)
          camera.fov = 42
          camera.updateProjectionMatrix()
        } else {
          controls.enabled = false
        }
      }

      if (activeMode === 'free') {
        const deltaX = midPoint.x - prevMidPoint.x
        const deltaZ = midPoint.z - prevMidPoint.z
        controls.target.x += deltaX
        controls.target.z += deltaZ
        camera.position.x += deltaX
        camera.position.z += deltaZ
        controls.update()
      } else {
        const swayX = Math.sin(t * 4.3) * 0.035
        const swayY = Math.cos(t * 5.7) * 0.025
        const ringAngle = Math.atan2(
          hero.root.position.z - rival.root.position.z,
          hero.root.position.x - rival.root.position.x
        )

        if (activeMode === 'wide') {
          camera.fov = 44 - camPunchZoom * 0.4
          camera.position.set(0, FLOOR_SURFACE_Y + 2.55, 5.45)
          camera.lookAt(midPoint.x * 0.45, FLOOR_SURFACE_Y + 1.05, midPoint.z * 0.45)
        } else if (activeMode === 'hero_ots') {
          const dir = rival.root.position.clone().sub(hero.root.position).normalize()
          const right = new THREE.Vector3(-dir.z, 0, dir.x)
          camera.fov = 36 - camPunchZoom
          camera.position
            .copy(hero.root.position)
            .addScaledVector(dir, -1.15)
            .addScaledVector(right, 0.56 + swayX)
            .setY(FLOOR_SURFACE_Y + 1.42 + swayY)
          camera.lookAt(rival.root.position.x, FLOOR_SURFACE_Y + 1.15, rival.root.position.z)
        } else if (activeMode === 'rival_low') {
          const dir = hero.root.position.clone().sub(rival.root.position).normalize()
          const right = new THREE.Vector3(-dir.z, 0, dir.x)
          camera.fov = 40 - camPunchZoom
          camera.position
            .copy(rival.root.position)
            .addScaledVector(dir, -1.2)
            .addScaledVector(right, -0.56 + swayX)
            .setY(FLOOR_SURFACE_Y + 0.84 + swayY)
          camera.lookAt(hero.root.position.x, FLOOR_SURFACE_Y + 1.15, hero.root.position.z)
        } else if (activeMode === 'top') {
          camera.fov = 46
          camera.position.set(midPoint.x, FLOOR_SURFACE_Y + 5.6, midPoint.z + 0.35)
          camera.lookAt(midPoint.x, FLOOR_SURFACE_Y + 0.9, midPoint.z)
        } else {
          const camCut = Math.floor(globalBeatIndex / 2) % 4
          if (beat.isKnockdown) {
            const kdAngle = ringAngle + 1.15
            camera.fov = 42 - camPunchZoom * 0.5
            camera.position.set(
              midPoint.x + Math.cos(kdAngle) * 2.55 + swayX,
              FLOOR_SURFACE_Y + 0.85 + swayY,
              midPoint.z + Math.sin(kdAngle) * 2.55
            )
            camera.lookAt(midPoint.x, FLOOR_SURFACE_Y + 0.65, midPoint.z)
          } else if (camCut === 0) {
            const a = ringAngle + 1.1
            camera.fov = 38 - camPunchZoom
            camera.position.set(
              midPoint.x + Math.cos(a) * 2.35 + swayX,
              FLOOR_SURFACE_Y + 0.92 + swayY,
              midPoint.z + Math.sin(a) * 2.35
            )
            camera.lookAt(midPoint.x, FLOOR_SURFACE_Y + 1.18, midPoint.z)
          } else if (camCut === 1) {
            const dir = rival.root.position.clone().sub(hero.root.position).normalize()
            const right = new THREE.Vector3(-dir.z, 0, dir.x)
            camera.fov = 35 - camPunchZoom
            camera.position
              .copy(hero.root.position)
              .addScaledVector(dir, -1.1)
              .addScaledVector(right, 0.55 + swayX)
              .setY(FLOOR_SURFACE_Y + 1.38 + swayY)
            camera.lookAt(rival.root.position.x, FLOOR_SURFACE_Y + 1.25, rival.root.position.z)
          } else if (camCut === 2) {
            const dir = hero.root.position.clone().sub(rival.root.position).normalize()
            const right = new THREE.Vector3(-dir.z, 0, dir.x)
            camera.fov = 40 - camPunchZoom
            camera.position
              .copy(rival.root.position)
              .addScaledVector(dir, -1.18)
              .addScaledVector(right, -0.56 + swayX)
              .setY(FLOOR_SURFACE_Y + 0.84 + swayY)
            camera.lookAt(hero.root.position.x, FLOOR_SURFACE_Y + 1.25, hero.root.position.z)
          } else {
            const orbit = ringAngle - 1.2
            camera.fov = 42 - camPunchZoom
            camera.position.set(
              midPoint.x + Math.cos(orbit) * 2.5 + swayX,
              FLOOR_SURFACE_Y + 1.22 + Math.sin(t * 3.4) * 0.12,
              midPoint.z + Math.sin(orbit) * 2.5
            )
            camera.lookAt(midPoint.x, FLOOR_SURFACE_Y + 1.12, midPoint.z)
          }
        }

        if (camShake > 0.001) {
          camera.position.x += (Math.random() - 0.5) * camShake * 2.2
          camera.position.y += (Math.random() - 0.5) * camShake * 2.2
          camShake *= Math.pow(0.0008, rawDt)
        }
        if (camPunchZoom > 0.01) {
          camPunchZoom *= Math.pow(0.002, rawDt)
        }
        camera.updateProjectionMatrix()
      }

      prevMidPoint.copy(midPoint)

      if (now - lastUiSync > 70) {
        lastUiSync = now
        setCurrentTime(t)
        setComboLabel(beat.label)
      }

      renderer.render(scene, camera)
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
      window.removeEventListener('pointerdown', unlockOnGesture)
      window.removeEventListener('keydown', unlockOnGesture)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', onResize)
      controls.dispose()
      if (audioCtx) audioCtx.close().catch(() => {})
      renderer.dispose()
      mount.innerHTML = ''
    }
  }, [])

  const formatClock = (sec: number) => {
    const m = Math.floor(sec / 60)
    const s = Math.floor(sec % 60)
    return `${m}:${String(s).padStart(2, '0')}`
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
      <div
        ref={mountRef}
        style={{
          width: '100%',
          height: '100%',
          cursor: cameraMode === 'free' ? 'grab' : 'default',
        }}
      />

      {/* Cinema Vignette */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background:
            'radial-gradient(circle at center, transparent 58%, rgba(0, 0, 0, 0.78) 100%)',
          pointerEvents: 'none',
        }}
      />

      {/* 2.39:1 Widescreen Cinema Letterbox Bars */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: '6.5vh',
          background: '#000',
          pointerEvents: 'none',
        }}
      />
      <div
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          height: '6.5vh',
          background: '#000',
          pointerEvents: 'none',
        }}
      />

      {/* Director HUD (Press H to Hide Completely for Clean Screen Recording) */}
      {!hudHidden && (
        <>
          <div
            style={{
              position: 'absolute',
              top: '8vh',
              left: 20,
              right: 20,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              background: 'rgba(10, 12, 18, 0.88)',
              backdropFilter: 'blur(8px)',
              padding: '10px 16px',
              borderRadius: 12,
              border: '1px solid rgba(255,255,255,0.12)',
              color: 'white',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button
                onClick={() => setPlaying((p) => !p)}
                style={{
                  background: playing ? '#dc2626' : '#22c55e',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 8,
                  padding: '7px 14px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {playing ? 'Pause' : 'Play'}
              </button>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  background: '#1e293b',
                  border: '1px solid #334155',
                  borderRadius: 8,
                  padding: '4px 10px',
                }}
              >
                <button
                  onClick={() => setPlaybackSpeed((s) => (s < 0.8 ? 1 : 0.25))}
                  title="Toggle 0.25x Slow-Mo (Key: S)"
                  style={{
                    background: playbackSpeed < 0.8 ? '#facc15' : '#334155',
                    color: playbackSpeed < 0.8 ? '#090d16' : '#facc15',
                    border: 'none',
                    borderRadius: 5,
                    padding: '3px 7px',
                    fontSize: 11,
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  {playbackSpeed < 0.8 ? 'SLOW-MO' : 'SPEED'}
                </button>
                <input
                  type="range"
                  min={0.1}
                  max={2.0}
                  step={0.05}
                  value={playbackSpeed}
                  onChange={(e) => setPlaybackSpeed(parseFloat(e.target.value))}
                  style={{ width: 85, cursor: 'pointer' }}
                />
                <span
                  style={{
                    fontFamily: 'monospace',
                    fontSize: 12,
                    fontWeight: 800,
                    color: '#facc15',
                    minWidth: 42,
                    textAlign: 'right',
                  }}
                >
                  {playbackSpeed.toFixed(2)}x
                </span>
              </div>

              <button
                onClick={() => setAudioEnabled((a) => !a)}
                style={{
                  background: '#1e293b',
                  color: audioEnabled ? '#38bdf8' : '#94a3b8',
                  border: '1px solid #334155',
                  borderRadius: 8,
                  padding: '7px 10px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {audioEnabled ? (audioUnlocked ? 'SFX On' : 'Click for SFX') : 'SFX Off'}
              </button>
            </div>

            <div style={{ flex: 1, minWidth: 180, display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontFamily: 'monospace', fontSize: 13, color: '#94a3b8' }}>
                {formatClock(currentTime)} / 1:30
              </span>
              <input
                type="range"
                min={0}
                max={TOTAL_DURATION}
                step={0.05}
                value={currentTime}
                onChange={(e) => {
                  triggeredWavesRef.current.clear()
                  resetPinsRef.current = true
                  const v = parseFloat(e.target.value)
                  timeRef.current = v
                  setCurrentTime(v)
                }}
                style={{ flex: 1, cursor: 'pointer' }}
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: 12, color: '#ef4444', fontWeight: 800 }}>{comboLabel}</span>
              <button
                onClick={() => setHudHidden(true)}
                style={{
                  background: '#e2e8f0',
                  color: '#090d16',
                  border: 'none',
                  borderRadius: 8,
                  padding: '7px 12px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                Clean Record (H)
              </button>
            </div>
          </div>

          {/* Bottom Camera Switcher Dock */}
          <div
            style={{
              position: 'absolute',
              bottom: '8.2vh',
              left: '50%',
              transform: 'translateX(-50%)',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              background: 'rgba(10, 12, 18, 0.9)',
              backdropFilter: 'blur(8px)',
              padding: '7px 12px',
              borderRadius: 12,
              border: '1px solid rgba(255,255,255,0.14)',
              color: 'white',
            }}
          >
            <span
              style={{
                fontSize: 11,
                fontWeight: 800,
                color: '#94a3b8',
                marginRight: 4,
                letterSpacing: '0.06em',
              }}
            >
              CAMERAS:
            </span>
            {CAMERA_OPTIONS.map((cam) => {
              const active = cameraMode === cam.id
              return (
                <button
                  key={cam.id}
                  onClick={() => setCameraMode(cam.id)}
                  style={{
                    background: active ? '#dc2626' : '#1e293b',
                    color: active ? '#fff' : '#cbd5e1',
                    border: active ? '1px solid #f87171' : '1px solid #334155',
                    borderRadius: 8,
                    padding: '6px 10px',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  [{cam.keyHint}] {cam.label}
                </button>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}