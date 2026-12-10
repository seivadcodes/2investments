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
  applyKnockdownFallPose,
  applyTechnicalStandUpPose,
  BoxerPoseDynamics,
  whiplashCurve,
} from '../../boxing/animations'
import { ArenaRecorder } from '../../boxing/arenaRecorder'

type CameraMode = 'auto' | 'free' | 'wide' | 'hero_ots' | 'rival_low' | 'top'

interface Droplet {
  mesh: THREE.Mesh
  vel: THREE.Vector3
  life: number
  isCrimson: boolean
}

interface MouthguardParticle {
  mesh: THREE.Mesh
  vel: THREE.Vector3
  rotVel: THREE.Vector3
  life: number
}

interface FighterDamageState {
  headDamage: number
  bodyDamage: number
  staggerTimer: number
  staggerSide: 1 | -1
}

interface BoxingBeat {
  label: string
  duration: number
  attackerSide: 'hero' | 'rival'
  attackerMove: AnimState
  targetPart: 'chin' | 'body'
  hitWaves: { time: number; limb: 'left' | 'right'; severity: 'light' | 'heavy' | 'crushing' }[]
  isKnockdown?: boolean
}

const INTRO_DURATION = 4.4
const TOUCH_GLOVES_START = 2.2
const TOTAL_DURATION = 90
const CANVAS_Y = 0.25
const FLOOR_SURFACE_Y = CANVAS_Y + 0.02
const ARENA_RADIUS = 4.5
const RING_WALK_LIMIT = 3.3
const STAGGER_DURATION = 1.15

const CAMERA_OPTIONS: { id: CameraMode; label: string; keyHint: string }[] = [
  { id: 'auto', label: 'Auto Cut', keyHint: '1' },
  { id: 'free', label: 'Free Orbit (Mouse)', keyHint: '2' },
  { id: 'wide', label: 'Ring Wide', keyHint: '3' },
  { id: 'hero_ots', label: 'Hero OTS', keyHint: '4' },
  { id: 'rival_low', label: 'Rival Low', keyHint: '5' },
  { id: 'top', label: 'Overhead', keyHint: '6' },
]

// Impact timestamps (seconds) aligned to ballistic strike peaks in `applyBoxerPose`
const BOXING_BEATS: BoxingBeat[] = [
  {
    label: 'EXCHANGE 01 · VIPER STEP-IN RAMROD JAB',
    duration: 1.05,
    attackerSide: 'hero',
    attackerMove: 'power_jab',
    targetPart: 'chin',
    hitWaves: [{ time: 0.23, limb: 'left', severity: 'light' }],
  },
  {
    label: 'EXCHANGE 02 · VIPER PIVOT CHECK HOOK',
    duration: 1.15,
    attackerSide: 'hero',
    attackerMove: 'check_hook',
    targetPart: 'chin',
    hitWaves: [{ time: 0.34, limb: 'left', severity: 'heavy' }],
  },
  {
    label: 'EXCHANGE 03 · SLUGGER OVERHAND RIGHT BOMB',
    duration: 1.35,
    attackerSide: 'rival',
    attackerMove: 'overhand_right',
    targetPart: 'chin',
    hitWaves: [{ time: 0.42, limb: 'right', severity: 'crushing' }],
  },
  {
    label: 'EXCHANGE 04 · VIPER LIVER / BODY HOOK',
    duration: 1.28,
    attackerSide: 'hero',
    attackerMove: 'body_hook',
    targetPart: 'body',
    hitWaves: [{ time: 0.38, limb: 'left', severity: 'crushing' }],
  },
  {
    label: 'EXCHANGE 05 · SLUGGER RISING UPPERCUT',
    duration: 1.2,
    attackerSide: 'rival',
    attackerMove: 'uppercut',
    targetPart: 'chin',
    hitWaves: [{ time: 0.36, limb: 'right', severity: 'heavy' }],
  },
  {
    label: 'EXCHANGE 06 · VIPER HEAVY 1–2 JAB → CROSS',
    duration: 1.48,
    attackerSide: 'hero',
    attackerMove: 'jab_cross',
    targetPart: 'chin',
    hitWaves: [
      { time: 0.16, limb: 'left', severity: 'light' },
      { time: 0.63, limb: 'right', severity: 'heavy' },
    ],
  },
  {
    label: 'EXCHANGE 07 · SLUGGER OUTSIDE SLIP → HOOK',
    duration: 1.4,
    attackerSide: 'rival',
    attackerMove: 'slip_hook',
    targetPart: 'body',
    hitWaves: [{ time: 0.49, limb: 'left', severity: 'crushing' }],
  },
  {
    label: 'EXCHANGE 08 · KNOCKDOWN OVERHAND! RECOVERY',
    duration: 3.1,
    attackerSide: 'hero',
    attackerMove: 'overhand_right',
    targetPart: 'chin',
    hitWaves: [{ time: 0.45, limb: 'right', severity: 'crushing' }],
    isKnockdown: true,
  },
]

function collectRigMaterials(rig: BoxerRig): {
  headMats: THREE.MeshStandardMaterial[]
  bodyMats: THREE.MeshStandardMaterial[]
} {
  const headMats: THREE.MeshStandardMaterial[] = []
  const bodyMats: THREE.MeshStandardMaterial[] = []
  const seen = new Set<THREE.Material>()

  const addUnique = (mat: THREE.Material, target: THREE.MeshStandardMaterial[]) => {
    if (mat instanceof THREE.MeshStandardMaterial && !seen.has(mat)) {
      seen.add(mat)
      target.push(mat)
    }
  }

  const scanSubtree = (
    rootObj: THREE.Object3D | undefined,
    target: THREE.MeshStandardMaterial[]
  ) => {
    if (!rootObj) return
    rootObj.traverse((child) => {
      if (child instanceof THREE.Mesh && child.material) {
        const mats = Array.isArray(child.material) ? child.material : [child.material]
        for (const m of mats) addUnique(m, target)
      }
    })
  }

  scanSubtree(rig.neck, headMats)
  scanSubtree(rig.headTop, headMats)
  if (rig.chinTarget?.parent && rig.chinTarget.parent !== rig.neck) {
    scanSubtree(rig.chinTarget.parent, headMats)
  }
  if (rig.templeTarget?.parent && rig.templeTarget.parent !== rig.neck) {
    scanSubtree(rig.templeTarget.parent, headMats)
  }

  scanSubtree(rig.chest, bodyMats)
  scanSubtree(rig.lowerSpine, bodyMats)
  scanSubtree(rig.hips, bodyMats)
  if (
    rig.bodyTarget?.parent &&
    rig.bodyTarget.parent !== rig.chest &&
    rig.bodyTarget.parent !== rig.lowerSpine &&
    rig.bodyTarget.parent !== rig.hips
  ) {
    scanSubtree(rig.bodyTarget.parent, bodyMats)
  }

  return { headMats, bodyMats }
}

function applyCumulativeBruising(
  mats: { headMats: THREE.MeshStandardMaterial[]; bodyMats: THREE.MeshStandardMaterial[] },
  baseHeadColors: THREE.Color[],
  baseBodyColors: THREE.Color[],
  state: FighterDamageState
): void {
  const bruiseHeadTarget = new THREE.Color(0x5c1818)
  const bruiseBodyTarget = new THREE.Color(0x4a1622)

  mats.headMats.forEach((mat, idx) => {
    const base = baseHeadColors[idx]
    if (!base) return
    mat.color.copy(base).lerp(bruiseHeadTarget, Math.min(0.65, state.headDamage * 0.7))
  })

  mats.bodyMats.forEach((mat, idx) => {
    const base = baseBodyColors[idx]
    if (!base) return
    mat.color.copy(base).lerp(bruiseBodyTarget, Math.min(0.55, state.bodyDamage * 0.6))
  })
}

export default function UndergroundArenaPage() {
  const mountRef = useRef<HTMLDivElement>(null)
  const [playing, setPlaying] = useState(true)
  const [currentTime, setCurrentTime] = useState(0)
  const [hudHidden, setHudHidden] = useState(false)
  const [comboLabel, setComboLabel] = useState('PRE-BOUT · DOUBLE BICEP FLEX')
  const [audioEnabled, setAudioEnabled] = useState(true)
  const [audioUnlocked, setAudioUnlocked] = useState(false)
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1)
  const [cameraMode, setCameraMode] = useState<CameraMode>('auto')
  const [isRecording, setIsRecording] = useState(false)
  const [recSeconds, setRecSeconds] = useState(0)

  const playingRef = useRef(true)
  const timeRef = useRef(0)
  const audioEnabledRef = useRef(true)
  const speedRef = useRef<number>(1)
  const cameraModeRef = useRef<CameraMode>('auto')
  const triggeredWavesRef = useRef<Set<string>>(new Set())
  const resetBoutRef = useRef(false)
  const recorderRef = useRef<ArenaRecorder | null>(null)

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

  const toggleRecording = () => {
    const recorder = recorderRef.current
    if (!recorder) return
    if (recorder.isRecording) {
      recorder.stop()
    } else {
      recorder.start()
    }
  }

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return

    let cancelled = false
    let raf = 0

    // =========================================================
    // COMBAT FOLEY ENGINE + CONTINUOUS STREAM CLOCK TAP
    // =========================================================
    let audioCtx: AudioContext | null = null
    let audioDest: MediaStreamAudioDestinationNode | null = null
    const triggeredWaves = triggeredWavesRef.current
    triggeredWaves.clear()

    const ensureAudio = () => {
      if (!audioCtx) {
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
        audioCtx = new Ctx()
        audioDest = audioCtx.createMediaStreamDestination()

        const keepAliveOsc = audioCtx.createOscillator()
        const keepAliveGain = audioCtx.createGain()
        keepAliveOsc.frequency.value = 1
        keepAliveGain.gain.value = 0.00001
        keepAliveOsc.connect(keepAliveGain)
        keepAliveGain.connect(audioDest)
        keepAliveOsc.start()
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
      if (audioDest) g.connect(audioDest)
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
      if (audioDest) nGain.connect(audioDest)
      noise.start(now)
    }

    mount.innerHTML = ''
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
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

    // =========================================================
    // SMART MULTI-ANGLE 1080p60 RECORDER
    // =========================================================
    const recorder = new ArenaRecorder({
      renderer,
      camera,
      getAudioStream: () => audioDest,
      ensureAudio,
      getCameraMode: () => cameraModeRef.current,
      setCameraMode: (mode) => {
        cameraModeRef.current = mode
        setCameraMode(mode)
      },
      isPlaying: () => playingRef.current,
      setPlaying: (val) => {
        playingRef.current = val
        setPlaying(val)
      },
      onStateChange: ({ isRecording: rec, elapsedSeconds }) => {
        setIsRecording(rec)
        setRecSeconds(elapsedSeconds)
      },
    })
    recorderRef.current = recorder

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault()
        setPlaying((p) => !p)
      }
      if (e.code === 'KeyH') setHudHidden((h) => !h)
      if (e.code === 'KeyR') {
        if (recorder.isRecording) {
          recorder.stop()
        } else {
          recorder.start()
        }
      }
      if (e.code === 'KeyS') {
        setPlaybackSpeed((prev) => (prev < 0.8 ? 1 : 0.25))
      }
      if (e.code === 'Digit1') setCameraMode('auto')
      if (e.code === 'Digit2') setCameraMode('free')
      if (e.code === 'Digit3') setCameraMode('wide')
      if (e.code === 'Digit4') setCameraMode('hero_ots')
      if (e.code === 'Digit5') setCameraMode('rival_low')
      if (e.code === 'Digit6') setCameraMode('top')
    }
    window.addEventListener('keydown', onKeyDown)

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

    const heroMats = collectRigMaterials(hero)
    const rivalMats = collectRigMaterials(rival)
    const heroBaseHeadColors = heroMats.headMats.map((m) => m.color.clone())
    const heroBaseBodyColors = heroMats.bodyMats.map((m) => m.color.clone())
    const rivalBaseHeadColors = rivalMats.headMats.map((m) => m.color.clone())
    const rivalBaseBodyColors = rivalMats.bodyMats.map((m) => m.color.clone())

    const heroDamage: FighterDamageState = {
      headDamage: 0,
      bodyDamage: 0,
      staggerTimer: 0,
      staggerSide: 1,
    }
    const rivalDamage: FighterDamageState = {
      headDamage: 0,
      bodyDamage: 0,
      staggerTimer: 0,
      staggerSide: -1,
    }

    const heroPin = createFootPinState(FLOOR_SURFACE_Y, -0.49, 0, Math.PI * 0.5)
    const rivalPin = createFootPinState(FLOOR_SURFACE_Y, 0.49, 0, -Math.PI * 0.5)
    const refPin = createFootPinState(FLOOR_SURFACE_Y, 0, -1.85, 0)

    let fightPhase: 'exchange' | 'footwork' = 'exchange'
    let phaseTime = 0
    let beatIdx = 0
    let globalBeatCount = 0

    let refSideSign: 1 | -1 = 1
    let refMoveState: AnimState = 'idle_guard'
    let refStateTimer = 0

    const mouthguardGeo = new THREE.TorusGeometry(0.032, 0.011, 8, 14, Math.PI * 1.15)
    const mouthguardMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.25,
      metalness: 0.05,
    })
    const mouthguards: MouthguardParticle[] = []

    const spawnFlyingMouthguard = (origin: THREE.Vector3, impulseDir: THREE.Vector3) => {
      const mesh = new THREE.Mesh(mouthguardGeo, mouthguardMat)
      mesh.position.copy(origin)
      mesh.castShadow = true
      const vel = impulseDir
        .clone()
        .multiplyScalar(3.4 + Math.random() * 1.4)
        .add(
          new THREE.Vector3(
            (Math.random() - 0.5) * 1.8,
            2.4 + Math.random() * 1.2,
            (Math.random() - 0.5) * 1.8
          )
        )
      const rotVel = new THREE.Vector3(
        (Math.random() - 0.5) * 24,
        (Math.random() - 0.5) * 24,
        (Math.random() - 0.5) * 24
      )
      scene.add(mesh)
      mouthguards.push({ mesh, vel, rotVel, life: 1.6 })
    }

    const resetBout = () => {
      heroPin.worldPos.set(-0.49, FLOOR_SURFACE_Y, 0)
      heroPin.facingYaw = Math.PI * 0.5
      heroPin.hasLockedFoot = false
      heroPin.plantedFoot = 'none'

      rivalPin.worldPos.set(0.49, FLOOR_SURFACE_Y, 0)
      rivalPin.facingYaw = -Math.PI * 0.5
      rivalPin.hasLockedFoot = false
      rivalPin.plantedFoot = 'none'

      refPin.worldPos.set(0, FLOOR_SURFACE_Y, -1.85)
      refPin.facingYaw = 0
      refPin.hasLockedFoot = false
      refPin.plantedFoot = 'none'

      heroDamage.headDamage = 0
      heroDamage.bodyDamage = 0
      heroDamage.staggerTimer = 0
      rivalDamage.headDamage = 0
      rivalDamage.bodyDamage = 0
      rivalDamage.staggerTimer = 0

      for (const mg of mouthguards) {
        scene.remove(mg.mesh)
      }
      mouthguards.length = 0

      fightPhase = 'exchange'
      phaseTime = 0
      beatIdx = 0
      globalBeatCount = 0
      refSideSign = 1
      refMoveState = 'idle_guard'
      refStateTimer = 0
      triggeredWavesRef.current.clear()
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
    // MAIN SIMULATION LOOP
    // =========================================================
    let lastFrame = performance.now()
    let lastUiSync = 0
    let hitStopTimer = 0
    let microSlowMoTimer = 0
    let camShake = 0
    let camPunchZoom = 0
    let prevCamMode: CameraMode = cameraModeRef.current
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

      if (resetBoutRef.current) {
        resetBoutRef.current = false
        resetBout()
      }

      if (heroDamage.staggerTimer > 0) {
        heroDamage.staggerTimer = Math.max(0, heroDamage.staggerTimer - rawDt)
      }
      if (rivalDamage.staggerTimer > 0) {
        rivalDamage.staggerTimer = Math.max(0, rivalDamage.staggerTimer - rawDt)
      }

      let simDt = 0
      if (hitStopTimer > 0) {
        hitStopTimer -= rawDt
      } else if (playingRef.current) {
        let effectiveSpeed = speedRef.current
        if (microSlowMoTimer > 0) {
          microSlowMoTimer = Math.max(0, microSlowMoTimer - rawDt)
          effectiveSpeed = Math.min(effectiveSpeed, 0.35)
        }
        simDt = rawDt * effectiveSpeed
        timeRef.current += simDt
        if (timeRef.current >= INTRO_DURATION) {
          phaseTime += simDt
          refStateTimer += simDt
        }
        if (timeRef.current >= TOTAL_DURATION) {
          timeRef.current = 0
          resetBout()
        }
      }

      const t = timeRef.current
      const isIntro = t < INTRO_DURATION

      // Update sweat/crimson droplets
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

      // Update flying mouthguards
      for (let i = mouthguards.length - 1; i >= 0; i--) {
        const mg = mouthguards[i]
        mg.life -= rawDt
        mg.vel.y -= 14.8 * rawDt
        mg.mesh.position.addScaledVector(mg.vel, rawDt)
        mg.mesh.rotation.x += mg.rotVel.x * rawDt
        mg.mesh.rotation.y += mg.rotVel.y * rawDt
        mg.mesh.rotation.z += mg.rotVel.z * rawDt

        if (mg.mesh.position.y <= FLOOR_SURFACE_Y + 0.025) {
          mg.mesh.position.y = FLOOR_SURFACE_Y + 0.025
          mg.vel.y = Math.abs(mg.vel.y) * 0.42
          mg.vel.x *= 0.68
          mg.vel.z *= 0.68
          mg.rotVel.multiplyScalar(0.65)
        }

        if (mg.life <= 0) {
          scene.remove(mg.mesh)
          mouthguards.splice(i, 1)
        }
      }

      const beat = BOXING_BEATS[beatIdx]
      const attacker: BoxerRig = beat.attackerSide === 'hero' ? hero : rival
      const defender: BoxerRig = beat.attackerSide === 'hero' ? rival : hero
      const defenderDamage: FighterDamageState =
        beat.attackerSide === 'hero' ? rivalDamage : heroDamage
      const attackerPin = beat.attackerSide === 'hero' ? heroPin : rivalPin
      const defenderPin = beat.attackerSide === 'hero' ? rivalPin : heroPin
      const targetMarker =
        beat.targetPart === 'body' ? defender.bodyTarget : defender.chinTarget

      const blendRate = Math.min(1, Math.max(simDt, 0.016) * 16)
      const fatigue = Math.min(1, Math.max(0, t - INTRO_DURATION) / Math.max(1, TOTAL_DURATION - INTRO_DURATION))

      const sepDx = rivalPin.worldPos.x - heroPin.worldPos.x
      const sepDz = rivalPin.worldPos.z - heroPin.worldPos.z
      const fighterDist = Math.hypot(sepDx, sepDz)
      const heroToRivalYaw = Math.atan2(sepDx, sepDz)
      const rivalToHeroYaw = Math.atan2(-sepDx, -sepDz)

      const attackerYaw = beat.attackerSide === 'hero' ? heroToRivalYaw : rivalToHeroYaw
      const defenderYaw = beat.attackerSide === 'hero' ? rivalToHeroYaw : heroToRivalYaw

      let isDefenderDown = false

      if (isIntro) {
        const isGloveTouch = t >= TOUCH_GLOVES_START
        const introMove: AnimState = isGloveTouch ? 'touch_gloves' : 'flex_biceps'
        const touchProgress = isGloveTouch
          ? Math.sin(Math.min(1, (t - TOUCH_GLOVES_START) / (INTRO_DURATION - TOUCH_GLOVES_START)) * Math.PI)
          : 0

        heroPin.worldPos.x = -0.49 + touchProgress * 0.14
        rivalPin.worldPos.x = 0.49 - touchProgress * 0.14

        const heroFoot = applyBoxerPose(hero, t, introMove, blendRate)
        pinStanceFootAndGround(
          hero,
          heroFoot,
          heroPin,
          FLOOR_SURFACE_Y,
          RING_WALK_LIMIT,
          heroToRivalYaw,
          0.14
        )

        const rivalFoot = applyBoxerPose(rival, t, introMove, blendRate)
        pinStanceFootAndGround(
          rival,
          rivalFoot,
          rivalPin,
          FLOOR_SURFACE_Y,
          RING_WALK_LIMIT,
          rivalToHeroYaw,
          0.14
        )
      } else if (fightPhase === 'footwork') {
        let atkMove: AnimState = 'idle_guard'
        let defMove: AnimState = 'idle_guard'

        if (fighterDist > 1.04) {
          atkMove = 'walk_natural'
          if (fighterDist > 1.38) defMove = 'walk_natural'
        } else if (fighterDist < 0.84) {
          defMove = globalBeatCount % 2 === 0 ? 'strafe_right' : 'strafe_left'
        } else {
          atkMove = globalBeatCount % 2 === 0 ? 'strafe_left' : 'strafe_right'
        }

        const defDynamics: BoxerPoseDynamics = {
          staggerProgress: defenderDamage.staggerTimer / STAGGER_DURATION,
          staggerSide: defenderDamage.staggerSide,
          fatigue,
        }
        const defFoot = applyBoxerPose(defender, t, defMove, blendRate, undefined, undefined, defDynamics)
        pinStanceFootAndGround(
          defender,
          defFoot,
          defenderPin,
          FLOOR_SURFACE_Y,
          RING_WALK_LIMIT,
          defenderYaw,
          0.12
        )

        const atkDamage = beat.attackerSide === 'hero' ? heroDamage : rivalDamage
        const atkDynamics: BoxerPoseDynamics = {
          staggerProgress: atkDamage.staggerTimer / STAGGER_DURATION,
          staggerSide: atkDamage.staggerSide,
          fatigue,
        }
        const atkFoot = applyBoxerPose(attacker, t, atkMove, blendRate, undefined, undefined, atkDynamics)
        pinStanceFootAndGround(
          attacker,
          atkFoot,
          attackerPin,
          FLOOR_SURFACE_Y,
          RING_WALK_LIMIT,
          attackerYaw,
          0.12
        )

        const inPocket = fighterDist >= 0.82 && fighterDist <= 1.08
        if ((phaseTime >= 0.65 && inPocket) || phaseTime >= 2.2) {
          fightPhase = 'exchange'
          phaseTime = 0
        }
      } else {
        isDefenderDown = Boolean(beat.isKnockdown && phaseTime >= 0.63)

        if (!isDefenderDown) {
          const defDynamics: BoxerPoseDynamics = {
            staggerProgress: defenderDamage.staggerTimer / STAGGER_DURATION,
            staggerSide: defenderDamage.staggerSide,
            fatigue,
          }
          const defFoot = applyBoxerPose(
            defender,
            t,
            'idle_guard',
            blendRate,
            undefined,
            undefined,
            defDynamics
          )
          pinStanceFootAndGround(
            defender,
            defFoot,
            defenderPin,
            FLOOR_SURFACE_Y,
            RING_WALK_LIMIT,
            defenderYaw,
            0.14
          )
        } else {
          defender.root.position.set(
            defenderPin.worldPos.x,
            FLOOR_SURFACE_Y,
            defenderPin.worldPos.z
          )
          defender.root.rotation.set(0, defenderYaw, 0)
          const downElapsed = phaseTime - 0.63
          const fallDuration = 0.55
          if (downElapsed < fallDuration) {
            applyKnockdownFallPose(defender, downElapsed / fallDuration)
          } else {
            const standProgress = Math.min(
              1,
              (downElapsed - fallDuration) / Math.max(0.01, beat.duration - 0.63 - fallDuration)
            )
            applyTechnicalStandUpPose(defender, standProgress)
          }
          enforceFloorContact(defender, FLOOR_SURFACE_Y, true)
          defenderPin.hasLockedFoot = false
        }

        defender.root.updateMatrixWorld(true)
        targetMarker.getWorldPosition(tempTargetPos)

        const attackerFinishedKO = Boolean(beat.isKnockdown && phaseTime >= 1.48)
        const atkMove: AnimState = attackerFinishedKO ? 'idle_guard' : beat.attackerMove
        const atkTime = attackerFinishedKO ? t : phaseTime
        const atkTarget = attackerFinishedKO ? undefined : tempTargetPos
        const atkDamage = beat.attackerSide === 'hero' ? heroDamage : rivalDamage
        const atkDynamics: BoxerPoseDynamics = {
          staggerProgress: atkDamage.staggerTimer / STAGGER_DURATION,
          staggerSide: atkDamage.staggerSide,
          fatigue,
        }

        const atkFoot = applyBoxerPose(
          attacker,
          atkTime,
          atkMove,
          blendRate,
          undefined,
          atkTarget,
          atkDynamics
        )
        pinStanceFootAndGround(
          attacker,
          atkFoot,
          attackerPin,
          FLOOR_SURFACE_Y,
          RING_WALK_LIMIT,
          attackerYaw,
          0.14
        )

        if (!isDefenderDown) {
          let totalHit = 0
          let activeWaveIdx = 0
          let maxSeverity: 'light' | 'heavy' | 'crushing' = 'light'

          for (let idx = 0; idx < beat.hitWaves.length; idx++) {
            const hw = beat.hitWaves[idx]
            const w = whiplashCurve(phaseTime / beat.duration, hw.time / beat.duration)
            if (w > totalHit) {
              totalHit = w
              activeWaveIdx = idx
              maxSeverity = hw.severity
            }
          }

          if (totalHit > 0.001) {
            const knock =
              maxSeverity === 'crushing' ? 0.14 : maxSeverity === 'heavy' ? 0.1 : 0.06
            defender.hips.position.z -= totalHit * knock
            defender.hips.rotation.z += totalHit * (activeWaveIdx === 0 ? -0.14 : 0.16)
            defender.chest.rotation.x -= totalHit * (maxSeverity === 'crushing' ? 0.42 : 0.26)
            defender.neck.rotation.x -= totalHit * (maxSeverity === 'crushing' ? 0.65 : 0.38)
            defender.neck.rotation.y += totalHit * (activeWaveIdx === 0 ? -0.48 : 0.52)
          }
        }

        for (let idx = 0; idx < beat.hitWaves.length; idx++) {
          const hw = beat.hitWaves[idx]
          const waveKey = `${globalBeatCount}_${idx}`
          if (phaseTime >= hw.time && !triggeredWavesRef.current.has(waveKey) && playingRef.current) {
            triggeredWavesRef.current.add(waveKey)
            const strikeLimb = hw.limb === 'left' ? attacker.leftFist : attacker.rightFist
            strikeLimb.getWorldPosition(tempStrikePos)
            targetMarker.getWorldPosition(tempTargetPos)
            tempContactPos.copy(tempStrikePos).lerp(tempTargetPos, 0.55)

            hero.hips.getWorldPosition(heroWorldHip)
            rival.hips.getWorldPosition(rivalWorldHip)
            tempStrikeDir.copy(rivalWorldHip).sub(heroWorldHip)
            if (attacker === rival) tempStrikeDir.negate()
            tempStrikeDir.normalize()
            tempStrikeDir.y = 0.28

            const dmgGain =
              hw.severity === 'crushing' ? 0.24 : hw.severity === 'heavy' ? 0.13 : 0.06
            if (beat.targetPart === 'chin') {
              defenderDamage.headDamage = Math.min(1, defenderDamage.headDamage + dmgGain)
            } else {
              defenderDamage.bodyDamage = Math.min(1, defenderDamage.bodyDamage + dmgGain * 1.15)
            }

            if (hw.severity === 'crushing') {
              if (!beat.isKnockdown && beat.targetPart === 'chin') {
                defenderDamage.staggerTimer = STAGGER_DURATION
                defenderDamage.staggerSide = defenderDamage.staggerSide === 1 ? -1 : 1
              }
              if (beat.targetPart === 'chin') {
                spawnFlyingMouthguard(tempContactPos, tempStrikeDir)
              }
              if (beat.isKnockdown) {
                microSlowMoTimer = 0.45
              }
            }

            spawnVisceralSpray(tempContactPos, tempStrikeDir, hw.severity)
            playBrutalImpact(hw.severity)

            camShake =
              hw.severity === 'crushing' ? 0.14 : hw.severity === 'heavy' ? 0.075 : 0.038
            camPunchZoom = hw.severity === 'crushing' ? 4.8 : 2.1
            if (hw.severity === 'crushing') hitStopTimer = 0.055
          }
        }

        const slamKey = `${globalBeatCount}_slam`
        if (
          beat.isKnockdown &&
          phaseTime >= 1.18 &&
          !triggeredWavesRef.current.has(slamKey) &&
          playingRef.current
        ) {
          triggeredWavesRef.current.add(slamKey)
          playBrutalImpact('mat_slam')
          camShake = 0.11
        }

        if (phaseTime >= beat.duration) {
          if (beat.isKnockdown) {
            defenderPin.worldPos.set(
              defender.root.position.x,
              FLOOR_SURFACE_Y,
              defender.root.position.z
            )
            defenderPin.hasLockedFoot = false
            defenderPin.plantedFoot = 'none'
          }
          beatIdx = (beatIdx + 1) % BOXING_BEATS.length
          globalBeatCount++
          fightPhase = 'footwork'
          phaseTime = 0
        }
      }

      applyCumulativeBruising(heroMats, heroBaseHeadColors, heroBaseBodyColors, heroDamage)
      applyCumulativeBruising(rivalMats, rivalBaseHeadColors, rivalBaseBodyColors, rivalDamage)

      // Soft anti-clipping separation
      hero.root.updateMatrixWorld(true)
      rival.root.updateMatrixWorld(true)
      hero.hips.getWorldPosition(heroWorldHip)
      rival.hips.getWorldPosition(rivalWorldHip)

      const hdx = rivalWorldHip.x - heroWorldHip.x
      const hdz = rivalWorldHip.z - heroWorldHip.z
      const hipDist = Math.hypot(hdx, hdz)
      const minHipDist = isIntro ? 0.78 : isDefenderDown ? 0.85 : 0.68
      if (hipDist < minHipDist && hipDist > 0.001) {
        const push = (minHipDist - hipDist) * 0.5
        const nx = hdx / hipDist
        const nz = hdz / hipDist
        heroPin.worldPos.x -= nx * push
        heroPin.worldPos.z -= nz * push
        heroPin.lockedFootWorldPos.x -= nx * push
        heroPin.lockedFootWorldPos.z -= nz * push

        rivalPin.worldPos.x += nx * push
        rivalPin.worldPos.z += nz * push
        rivalPin.lockedFootWorldPos.x += nx * push
        rivalPin.lockedFootWorldPos.z += nz * push

        hero.root.position.copy(heroPin.worldPos)
        rival.root.position.copy(rivalPin.worldPos)
      }

      // =========================================================
      // CALM, ZERO-SPINNING REFEREE AI (WITH HYSTERESIS)
      // =========================================================
      const midPoint = hero.root.position.clone().add(rival.root.position).multiplyScalar(0.5)
      const fightAxis = rival.root.position.clone().sub(hero.root.position).setY(0)
      if (fightAxis.lengthSq() < 1e-5) fightAxis.set(1, 0, 0)
      fightAxis.normalize()

      const perpPos = new THREE.Vector3(-fightAxis.z, 0, fightAxis.x)
      const candPos = midPoint.clone().addScaledVector(perpPos, 1.85)
      const candNeg = midPoint.clone().addScaledVector(perpPos, -1.85)

      const currentCand = refSideSign === 1 ? candPos : candNeg
      const otherCand = refSideSign === 1 ? candNeg : candPos
      if (currentCand.length() > 3.1 && otherCand.length() < 2.2) {
        refSideSign = refSideSign === 1 ? -1 : 1
      }

      const chosenPerp = perpPos.clone().multiplyScalar(refSideSign)
      const focusPt = isDefenderDown ? defender.root.position : midPoint
      const vantageDist = isDefenderDown ? 1.25 : 1.85
      const desiredRefPos = focusPt.clone().addScaledVector(chosenPerp, vantageDist)

      const refDesiredLen = Math.hypot(desiredRefPos.x, desiredRefPos.z)
      if (refDesiredLen > RING_WALK_LIMIT) {
        desiredRefPos.x = (desiredRefPos.x / refDesiredLen) * RING_WALK_LIMIT
        desiredRefPos.z = (desiredRefPos.z / refDesiredLen) * RING_WALK_LIMIT
      }

      const toVantageX = desiredRefPos.x - refPin.worldPos.x
      const toVantageZ = desiredRefPos.z - refPin.worldPos.z
      const distToVantage = Math.hypot(toVantageX, toVantageZ)

      const yawToFighters = Math.atan2(
        focusPt.x - refPin.worldPos.x,
        focusPt.z - refPin.worldPos.z
      )
      const yawToVantage = Math.atan2(toVantageX, toVantageZ)

      if (refMoveState === 'idle_guard') {
        if (distToVantage > 1.85) {
          refMoveState = 'sprint_burst'
          refStateTimer = 0
        } else if (distToVantage > 0.95 && refStateTimer > 0.4) {
          refMoveState = 'walk_natural'
          refStateTimer = 0
        }
      } else {
        if (distToVantage < 0.42 && refStateTimer > 0.35) {
          refMoveState = 'idle_guard'
          refStateTimer = 0
        } else if (refMoveState === 'sprint_burst' && distToVantage < 1.15 && refStateTimer > 0.35) {
          refMoveState = 'walk_natural'
          refStateTimer = 0
        }
      }

      const refTargetYaw = refMoveState === 'idle_guard' ? yawToFighters : yawToVantage
      const refStanceFoot = applyBoxerPose(referee, t, refMoveState, blendRate)

      if (refMoveState === 'idle_guard') {
        const countWave = isDefenderDown && phaseTime > 1.0 ? Math.sin(t * 9.5) * 0.35 : 0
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
        0.09
      )

      // =========================================================
      // SMART RECORDER ANGLE DIRECTOR UPDATE
      // =========================================================
      recorder.update(rawDt, {
        beatIndex: globalBeatCount,
        phaseTime,
        duration: beat.duration,
        isExchange: !isIntro && fightPhase === 'exchange',
        isKnockdown: Boolean(!isIntro && beat.isKnockdown && fightPhase === 'exchange'),
        attackerSide: beat.attackerSide,
        targetPart: beat.targetPart,
        hitWaves: beat.hitWaves,
      })

      // =========================================================
      // MULTI-CAMERA DIRECTOR
      // =========================================================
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
        const swayX = Math.sin(t * 4.3) * 0.03
        const swayY = Math.cos(t * 5.7) * 0.02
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
            .addScaledVector(dir, -0.75)
            .addScaledVector(right, 1.05 + swayX)
            .setY(FLOOR_SURFACE_Y + 0.88 + swayY)
          camera.lookAt(hero.root.position.x, FLOOR_SURFACE_Y + 1.15, hero.root.position.z)
        } else if (activeMode === 'top') {
          camera.fov = 46
          camera.position.set(midPoint.x, FLOOR_SURFACE_Y + 5.6, midPoint.z + 0.35)
          camera.lookAt(midPoint.x, FLOOR_SURFACE_Y + 0.9, midPoint.z)
        } else {
          const camCut = Math.floor(globalBeatCount / 2) % 3
          if (isDefenderDown) {
            const kdAngle = ringAngle + 1.15
            camera.fov = 42 - camPunchZoom * 0.5
            camera.position.set(
              midPoint.x + Math.cos(kdAngle) * 2.55 + swayX,
              FLOOR_SURFACE_Y + 0.85 + swayY,
              midPoint.z + Math.sin(kdAngle) * 2.55
            )
            camera.lookAt(midPoint.x, FLOOR_SURFACE_Y + 0.65, midPoint.z)
          } else if (camCut === 0) {
            const a = ringAngle + 1.15
            camera.fov = 38 - camPunchZoom
            camera.position.set(
              midPoint.x + Math.cos(a) * 2.4 + swayX,
              FLOOR_SURFACE_Y + 0.98 + swayY,
              midPoint.z + Math.sin(a) * 2.4
            )
            camera.lookAt(midPoint.x, FLOOR_SURFACE_Y + 1.18, midPoint.z)
          } else if (camCut === 1) {
            const dir = rival.root.position.clone().sub(hero.root.position).normalize()
            const right = new THREE.Vector3(-dir.z, 0, dir.x)
            camera.fov = 35 - camPunchZoom
            camera.position
              .copy(hero.root.position)
              .addScaledVector(dir, -1.15)
              .addScaledVector(right, 0.56 + swayX)
              .setY(FLOOR_SURFACE_Y + 1.38 + swayY)
            camera.lookAt(rival.root.position.x, FLOOR_SURFACE_Y + 1.25, rival.root.position.z)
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
        const statusPrefix = defenderDamage.staggerTimer > 0 ? 'ROCKED · ' : ''
        if (isIntro) {
          setComboLabel(
            t >= TOUCH_GLOVES_START
              ? 'PRE-BOUT · GLOVE TOUCH'
              : 'PRE-BOUT · DOUBLE BICEP FLEX'
          )
        } else {
          setComboLabel(
            fightPhase === 'footwork'
              ? `${statusPrefix}FOOTWORK · ESTABLISHING RANGE`
              : `${statusPrefix}${beat.label}`
          )
        }
      }

      renderer.render(scene, camera)
    }

    raf = requestAnimationFrame(animate)

    const onResize = () => {
      if (recorder.isRecording) return
      recorder.restoreViewportResolution()
    }
    window.addEventListener('resize', onResize)

    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
      recorder.dispose()
      recorderRef.current = null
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

      {/* Director HUD (Press H to Hide Completely; Canvas Recording Stays Clean Either Way) */}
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

              {/* Built-in Smart Multi-Angle 1080p 60fps MP4 + Audio Recorder */}
              <button
                onClick={toggleRecording}
                title="Smart multi-angle 1920x1080 60fps recording with foley audio (Key: R)"
                style={{
                  background: isRecording ? '#ef4444' : '#0f172a',
                  color: '#fff',
                  border: isRecording ? '1px solid #fca5a5' : '1px solid #ef4444',
                  borderRadius: 8,
                  padding: '7px 12px',
                  fontSize: 12,
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: isRecording ? '#fff' : '#ef4444',
                    display: 'inline-block',
                  }}
                />
                {isRecording
                  ? `Stop & Save (${formatClock(recSeconds)})`
                  : 'Smart Rec 1080p (R)'}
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

              <button
                onClick={() => {
                  timeRef.current = 0
                  resetBoutRef.current = true
                }}
                style={{
                  background: '#1e293b',
                  color: '#e2e8f0',
                  border: '1px solid #334155',
                  borderRadius: 8,
                  padding: '7px 10px',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Reset Bout
              </button>
            </div>

            <div style={{ flex: 1, minWidth: 160, display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontFamily: 'monospace', fontSize: 13, color: '#94a3b8' }}>
                {formatClock(currentTime)} / 1:30
              </span>
              <div
                style={{
                  flex: 1,
                  height: 6,
                  background: '#1e293b',
                  borderRadius: 4,
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${(currentTime / TOTAL_DURATION) * 100}%`,
                    height: '100%',
                    background: '#ef4444',
                  }}
                />
              </div>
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
                Hide HUD (H)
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