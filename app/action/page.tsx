'use client'
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'

type CameraMode = 'auto' | 'free' | 'wide' | 'hero_ots' | 'rival_low' | 'top'

interface FighterRig {
  root: THREE.Group
  hips: THREE.Group
  chest: THREE.Group
  neck: THREE.Group
  headTop: THREE.Object3D
  leftShoulder: THREE.Group
  leftElbow: THREE.Group
  leftFist: THREE.Object3D
  rightShoulder: THREE.Group
  rightElbow: THREE.Group
  rightFist: THREE.Object3D
  leftHip: THREE.Group
  leftKnee: THREE.Group
  leftFoot: THREE.Group
  leftToe: THREE.Object3D
  rightHip: THREE.Group
  rightKnee: THREE.Group
  rightFoot: THREE.Group
  rightToe: THREE.Object3D
  chinTarget: THREE.Object3D
  templeTarget: THREE.Object3D
  bodyTarget: THREE.Object3D
}

interface Droplet {
  mesh: THREE.Mesh
  vel: THREE.Vector3
  life: number
  isCrimson: boolean
}

const TOTAL_DURATION = 90
const CANVAS_Y = 0.25
const FLOOR_SURFACE_Y = CANVAS_Y + 0.02

// Exact segment lengths matching the mesh geometry
const UPPER_ARM_LEN = 0.27
const FOREARM_LEN = 0.29
const THIGH_LEN = 0.41
const SHIN_LEN = 0.42

const CAMERA_OPTIONS: { id: CameraMode; label: string; keyHint: string }[] = [
  { id: 'auto', label: 'Auto Cut', keyHint: '1' },
  { id: 'free', label: 'Free Orbit (Mouse)', keyHint: '2' },
  { id: 'wide', label: 'Cage Wide', keyHint: '3' },
  { id: 'hero_ots', label: 'Hero OTS', keyHint: '4' },
  { id: 'rival_low', label: 'Rival Low', keyHint: '5' },
  { id: 'top', label: 'Overhead', keyHint: '6' },
]

const COMBO_NAMES = [
  'EXCHANGE 01 · SNAP JAB → OVERHAND CROSS',
  'EXCHANGE 02 · WHIPPING HIGH HEAD KICK TO TEMPLE',
  'EXCHANGE 03 · RIVAL SPINNING ELBOW SLASH',
  'EXCHANGE 04 · LIVER HOOK → UPPERCUT LAUNCH',
  'EXCHANGE 05 · RIVAL SWITCH HEAD KICK AMBUSH',
  'EXCHANGE 06 · MUAY THAI CLINCH KNEE TO RIBS',
  'EXCHANGE 07 · HEAVY KNOCKDOWN! TECHNICAL STAND-UP RECOVERY',
  'EXCHANGE 08 · SPINNING WHEEL HEAD KICK FINISHER',
]

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/**
 * Staggered Kinetic Chain Curve:
 * Delays start time from Ground (0.00) -> Hips (0.04) -> Ribs (0.08) -> Fist/Foot (0.11)
 * while locking peak extension at u = 0.34 for explosive whip acceleration.
 */
function chainCurve(u: number, delay = 0): number {
  if (u <= 0) return 0
  const start = 0.13 + delay
  if (u < start) return -0.14 * Math.sin((u / start) * Math.PI)
  if (u < 0.34) return Math.pow((u - start) / (0.34 - start), 0.38)
  if (u < 0.5) return 1.0
  return Math.max(0, 1 - Math.pow((u - 0.5) / 0.5, 1.3))
}

function whiplashCurve(u: number, triggerPoint = 0.33): number {
  if (u < triggerPoint) return 0
  const p = (u - triggerPoint) / (1 - triggerPoint)
  return Math.sin(Math.min(1, p * 1.9) * Math.PI) * Math.exp(-p * 1.15)
}

/**
 * Analytic Two-Bone IK Solver (Law of Cosines)
 * Orients a 2-segment limb (shoulder->elbow->fist or hip->knee->foot)
 * so the end-effector lands accurately on `worldTarget`.
 */
function solveTwoBoneLimbIK(
  rootJoint: THREE.Group,
  midJoint: THREE.Group,
  worldTarget: THREE.Vector3,
  len1: number,
  len2: number,
  bendSign: 1 | -1,
  blend: number,
  poleOffset = new THREE.Vector3(0, 0, 0)
) {
  if (blend <= 0.001) return
  rootJoint.parent?.updateMatrixWorld(true)

  const localTarget = rootJoint.parent!.worldToLocal(worldTarget.clone())
  const toTarget = localTarget.sub(rootJoint.position)
  const rawDist = toTarget.length()
  if (rawDist < 0.0001) return

  const maxReach = (len1 + len2) * 0.985
  const minReach = Math.abs(len1 - len2) + 0.04
  const d = THREE.MathUtils.clamp(rawDist, minReach, maxReach)

  const alpha = Math.acos(
    THREE.MathUtils.clamp((len1 * len1 + d * d - len2 * len2) / (2 * len1 * d), -1, 1)
  )
  const beta = Math.acos(
    THREE.MathUtils.clamp((len1 * len1 + len2 * len2 - d * d) / (2 * len1 * len2), -1, 1)
  )
  const targetMidX = bendSign * (Math.PI - beta)

  const baseQuat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, -1, 0),
    toTarget.normalize()
  )
  const offsetQuat = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(-bendSign * alpha + poleOffset.x, poleOffset.y, poleOffset.z, 'XYZ')
  )

  rootJoint.quaternion.slerp(baseQuat.multiply(offsetQuat), blend)
  midJoint.rotation.x = THREE.MathUtils.lerp(midJoint.rotation.x, targetMidX, blend)
  midJoint.rotation.y = THREE.MathUtils.lerp(midJoint.rotation.y, 0, blend)
  midJoint.rotation.z = THREE.MathUtils.lerp(midJoint.rotation.z, 0, blend)
}

export default function UndergroundArenaPage() {
  const mountRef = useRef<HTMLDivElement>(null)
  const [playing, setPlaying] = useState(true)
  const [currentTime, setCurrentTime] = useState(0)
  const [hudHidden, setHudHidden] = useState(false)
  const [comboLabel, setComboLabel] = useState(COMBO_NAMES[0])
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
    // GUARANTEED-TRIGGER COMBAT FOLEY ENGINE (SPEED-ADAPTIVE)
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
        (severity === 'crushing' || severity === 'mat_slam' ? 0.44 : severity === 'heavy' ? 0.26 : 0.14) /
        Math.max(0.5, pitchScale)

      osc.frequency.setValueAtTime(baseFreq * pitchScale, now)
      osc.frequency.exponentialRampToValueAtTime(18 * pitchScale, now + subDur)
      g.gain.setValueAtTime(
        severity === 'crushing' || severity === 'mat_slam' ? 0.65 : severity === 'heavy' ? 0.45 : 0.28,
        now
      )
      g.gain.exponentialRampToValueAtTime(0.001, now + subDur)
      osc.connect(g)
      g.connect(audioCtx.destination)
      osc.start(now)
      osc.stop(now + subDur + 0.02)

      const dur = severity === 'crushing' ? 0.22 : 0.12
      const buf = audioCtx.createBuffer(1, Math.floor(audioCtx.sampleRate * dur), audioCtx.sampleRate)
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
      nGain.gain.setValueAtTime(severity === 'mat_slam' ? 0.16 : severity === 'crushing' ? 0.45 : 0.28, now)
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
        timeRef.current = Math.min(TOTAL_DURATION, timeRef.current + 3)
        setCurrentTime(timeRef.current)
      }
      if (e.code === 'ArrowLeft') {
        triggeredWavesRef.current.clear()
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

    // =========================================================
    // INTERACTIVE MOUSE ORBIT CONTROLS
    // =========================================================
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.07
    controls.minDistance = 1.1
    controls.maxDistance = 11.5
    controls.maxPolarAngle = Math.PI / 2 - 0.03
    controls.target.set(0, 1.35, 0)
    controls.enabled = false

    // =========================================================
    // UNDERGROUND FIGHT ARENA & OCTAGON CAGE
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

    const ARENA_RADIUS = 4.5

    const arenaBase = new THREE.Mesh(
      new THREE.CylinderGeometry(ARENA_RADIUS + 0.35, ARENA_RADIUS + 0.45, CANVAS_Y, 8),
      new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.6, metalness: 0.3 })
    )
    arenaBase.position.y = CANVAS_Y / 2
    arenaBase.receiveShadow = true
    scene.add(arenaBase)

    const canvasMat = new THREE.MeshStandardMaterial({
      color: 0x1c2029,
      roughness: 0.78,
      metalness: 0.08,
    })
    const fightCanvas = new THREE.Mesh(
      new THREE.CylinderGeometry(ARENA_RADIUS, ARENA_RADIUS, 0.02, 8),
      canvasMat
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

    const truss = new THREE.Mesh(
      new THREE.RingGeometry(3.2, 3.45, 8),
      new THREE.MeshBasicMaterial({ color: 0x1e293b, side: THREE.DoubleSide })
    )
    truss.rotation.x = Math.PI / 2
    truss.position.y = 7.8
    scene.add(truss)

    // =========================================================
    // HIGH-DETAIL ANATOMICAL FIGHTER RIG
    // =========================================================
    const createFighter = (
      skinHex: number,
      shortsHex: number,
      trimHex: number,
      gloveHex: number
    ): FighterRig => {
      const root = new THREE.Group()
      scene.add(root)

      const skinMat = new THREE.MeshStandardMaterial({
        color: skinHex,
        roughness: 0.3,
        metalness: 0.08,
      })
      const shortsMat = new THREE.MeshStandardMaterial({
        color: shortsHex,
        roughness: 0.55,
        metalness: 0.12,
      })
      const trimMat = new THREE.MeshStandardMaterial({ color: trimHex, roughness: 0.45 })
      const gloveMat = new THREE.MeshStandardMaterial({
        color: gloveHex,
        roughness: 0.35,
        metalness: 0.15,
      })
      const wrapMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.8 })
      const hairMat = new THREE.MeshStandardMaterial({ color: 0x090a0f, roughness: 0.9 })

      const hips = new THREE.Group()
      hips.position.y = 0.86
      root.add(hips)

      const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.175, 0.22, 16), shortsMat)
      pelvis.scale.set(1.16, 1, 0.76)
      pelvis.castShadow = true
      hips.add(pelvis)

      const waistband = new THREE.Mesh(new THREE.CylinderGeometry(0.168, 0.168, 0.055, 16), trimMat)
      waistband.scale.set(1.17, 1, 0.77)
      waistband.position.y = 0.09
      hips.add(waistband)

      const chest = new THREE.Group()
      chest.position.y = 0.11
      hips.add(chest)

      const abdomen = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.155, 0.24, 16), skinMat)
      abdomen.scale.set(1.08, 1, 0.68)
      abdomen.position.y = 0.11
      abdomen.castShadow = true
      chest.add(abdomen)

      const upperTorso = new THREE.Mesh(new THREE.CylinderGeometry(0.225, 0.175, 0.28, 18), skinMat)
      upperTorso.scale.set(1.16, 1, 0.7)
      upperTorso.position.y = 0.34
      upperTorso.castShadow = true
      chest.add(upperTorso)

      ;[-1, 1].forEach((side) => {
        const pec = new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 12), skinMat)
        pec.scale.set(1.15, 0.85, 0.55)
        pec.position.set(side * 0.095, 0.36, 0.115)
        chest.add(pec)
      })

      const bodyTarget = new THREE.Object3D()
      bodyTarget.position.set(0, 0.22, 0.15)
      chest.add(bodyTarget)

      const neck = new THREE.Group()
      neck.position.y = 0.49
      chest.add(neck)

      const neckCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.072, 0.11, 14), skinMat)
      neckCyl.position.y = 0.045
      neck.add(neckCyl)

      const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.11, 18, 18), skinMat)
      cranium.scale.set(0.86, 1.12, 0.98)
      cranium.position.y = 0.185
      cranium.castShadow = true
      neck.add(cranium)

      const headTop = new THREE.Object3D()
      headTop.position.set(0, 0.29, -0.04)
      neck.add(headTop)

      const jaw = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.052, 0.09, 12), skinMat)
      jaw.scale.set(1.05, 1, 1.15)
      jaw.position.set(0, 0.118, 0.025)
      neck.add(jaw)

      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.022, 0.04), skinMat)
      brow.position.set(0, 0.195, 0.095)
      neck.add(brow)

      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.045, 6), skinMat)
      nose.rotation.x = 0.35
      nose.position.set(0, 0.165, 0.112)
      neck.add(nose)

      ;[-1, 1].forEach((side) => {
        const ear = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), skinMat)
        ear.scale.set(0.45, 1.1, 0.75)
        ear.position.set(side * 0.094, 0.175, -0.005)
        neck.add(ear)
      })

      const hair = new THREE.Mesh(new THREE.SphereGeometry(0.113, 16, 14), hairMat)
      hair.scale.set(0.88, 0.88, 1.02)
      hair.position.set(0, 0.215, -0.012)
      neck.add(hair)

      const chinTarget = new THREE.Object3D()
      chinTarget.position.set(0, 0.12, 0.12)
      neck.add(chinTarget)

      const templeTarget = new THREE.Object3D()
      templeTarget.position.set(0.09, 0.19, 0.04)
      neck.add(templeTarget)

      const buildArm = (side: -1 | 1) => {
        const shoulder = new THREE.Group()
        shoulder.position.set(side * 0.26, 0.43, 0)
        chest.add(shoulder)

        const delt = new THREE.Mesh(new THREE.SphereGeometry(0.076, 14, 14), skinMat)
        delt.scale.set(1.05, 1.15, 1.05)
        shoulder.add(delt)

        const upper = new THREE.Mesh(
          new THREE.CylinderGeometry(0.066, 0.052, UPPER_ARM_LEN, 14),
          skinMat
        )
        upper.position.y = -UPPER_ARM_LEN * 0.5
        upper.castShadow = true
        shoulder.add(upper)

        const elbow = new THREE.Group()
        elbow.position.y = -UPPER_ARM_LEN
        shoulder.add(elbow)

        const elbowJoint = new THREE.Mesh(new THREE.SphereGeometry(0.048, 12, 12), skinMat)
        elbow.add(elbowJoint)

        const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.054, 0.036, 0.25, 14), skinMat)
        forearm.position.y = -0.125
        forearm.castShadow = true
        elbow.add(forearm)

        const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.04, 0.055, 12), wrapMat)
        wrist.position.y = -0.24
        elbow.add(wrist)

        const fist = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 12), gloveMat)
        fist.scale.set(0.95, 1.1, 1.15)
        fist.position.y = -FOREARM_LEN
        fist.castShadow = true
        elbow.add(fist)

        return { shoulder, elbow, fist }
      }

      const lArm = buildArm(-1)
      const rArm = buildArm(1)

      const buildLeg = (side: -1 | 1) => {
        const hip = new THREE.Group()
        hip.position.set(side * 0.115, -0.05, 0)
        hips.add(hip)

        const shortLeg = new THREE.Mesh(
          new THREE.CylinderGeometry(0.098, 0.105, 0.22, 14),
          shortsMat
        )
        shortLeg.position.y = -0.1
        shortLeg.castShadow = true
        hip.add(shortLeg)

        const thigh = new THREE.Mesh(
          new THREE.CylinderGeometry(0.09, 0.066, THIGH_LEN, 14),
          skinMat
        )
        thigh.position.y = -THIGH_LEN * 0.5
        thigh.castShadow = true
        hip.add(thigh)

        const knee = new THREE.Group()
        knee.position.y = -THIGH_LEN
        hip.add(knee)

        const kneeCap = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 12), skinMat)
        knee.add(kneeCap)

        const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.044, 0.41, 14), skinMat)
        shin.position.y = -0.205
        shin.castShadow = true
        knee.add(shin)

        const ankleWrap = new THREE.Mesh(
          new THREE.CylinderGeometry(0.048, 0.052, 0.09, 12),
          wrapMat
        )
        ankleWrap.position.y = -0.37
        knee.add(ankleWrap)

        // Dedicated ankle pivot group so foot/toe rotations stay exact
        const foot = new THREE.Group()
        foot.position.set(0, -SHIN_LEN + 0.028, 0)
        knee.add(foot)

        const footMesh = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.055, 0.23), skinMat)
        footMesh.position.set(0, 0, 0.055)
        footMesh.castShadow = true
        foot.add(footMesh)

        const toe = new THREE.Object3D()
        toe.position.set(0, -0.0275, 0.165)
        foot.add(toe)

        return { hip, knee, foot, toe }
      }

      const lLeg = buildLeg(-1)
      const rLeg = buildLeg(1)

      return {
        root,
        hips,
        chest,
        neck,
        headTop,
        leftShoulder: lArm.shoulder,
        leftElbow: lArm.elbow,
        leftFist: lArm.fist,
        rightShoulder: rArm.shoulder,
        rightElbow: rArm.elbow,
        rightFist: rArm.fist,
        leftHip: lLeg.hip,
        leftKnee: lLeg.knee,
        leftFoot: lLeg.foot,
        leftToe: lLeg.toe,
        rightHip: rLeg.hip,
        rightKnee: rLeg.knee,
        rightFoot: rLeg.foot,
        rightToe: rLeg.toe,
        chinTarget,
        templeTarget,
        bodyTarget,
      }
    }

    const hero = createFighter(0x633b24, 0xf1f5f9, 0xd97706, 0x0f172a)
    const rival = createFighter(0x3b2113, 0x090d16, 0x991b1b, 0x7f1d1d)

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

    const applyCombatGuard = (f: FighterRig, bounce: number) => {
      f.root.rotation.set(0, 0, 0)
      f.hips.position.set(0, 0.84 + bounce, 0)
      f.hips.rotation.set(0, 0.42, 0)
      f.chest.rotation.set(0.14, -0.2, 0)
      f.neck.rotation.set(-0.1, -0.22, 0)

      f.leftShoulder.rotation.set(-1.28, 0.2, 0.26)
      f.leftElbow.rotation.set(-1.88, 0, 0)

      f.rightShoulder.rotation.set(-1.22, -0.2, -0.26)
      f.rightElbow.rotation.set(-1.98, 0, 0)

      f.leftHip.rotation.set(-0.36, -0.22, -0.09)
      f.leftKnee.rotation.set(0.48, 0, 0)
      f.leftFoot.rotation.set(-0.12, 0, 0)

      f.rightHip.rotation.set(0.36, -0.22, 0.09)
      f.rightKnee.rotation.set(0.52, 0, 0)
      f.rightFoot.rotation.set(-0.88, 0, 0)
    }

    /**
     * SMOOTH 5-STAGE BIOMECHANICAL KNOCKDOWN & TECHNICAL STAND-UP (ZERO SEIZURE / ZERO SINKING)
     * Stage 1 (0.00..0.10): Chin snap & knees buckling downward
     * Stage 2 (0.10..0.26): Heavy gravity fall onto back + single damped mat settle
     * Stage 3 (0.26..0.46): Momentary stun stillness -> rolling onto right hip & bracing base hand
     * Stage 4 (0.46..0.74): Planting left foot flat & pushing hips up via base hand + lead leg
     * Stage 5 (0.74..1.00): Threading rear leg back into balanced combat guard
     */
    const applyTechnicalStandUpPose = (f: FighterRig, kd: number) => {
      if (kd < 0.1) {
        // Stage 1: Chin snap & knees buckling downward
        const p = smoothstep(0.0, 0.1, kd)
        f.hips.position.set(0, THREE.MathUtils.lerp(0.84, 0.62, p), -0.14 * p)
        f.hips.rotation.set(-0.22 * p, 0.42 * (1 - p * 0.5), 0.08 * p)
        f.chest.rotation.set(0.14 - 0.38 * p, -0.2 * (1 - p), 0)
        f.neck.rotation.set(-0.48 * p, 0.35 * p, 0)

        f.leftShoulder.rotation.set(-1.28 + 0.6 * p, 0.2, 0.26 + 0.35 * p)
        f.leftElbow.rotation.set(-1.88 + 0.9 * p, 0, 0)
        f.rightShoulder.rotation.set(-1.22 + 0.65 * p, -0.2, -0.26 - 0.4 * p)
        f.rightElbow.rotation.set(-1.98 + 1.0 * p, 0, 0)

        f.leftHip.rotation.set(-0.36 - 0.55 * p, -0.15, -0.09)
        f.leftKnee.rotation.set(0.48 + 0.85 * p, 0, 0)
        f.leftFoot.rotation.set(-0.3 * p, 0, 0)
        f.rightHip.rotation.set(0.36 - 0.65 * p, -0.15, 0.09)
        f.rightKnee.rotation.set(0.52 + 0.8 * p, 0, 0)
        f.rightFoot.rotation.set(-0.5 * p, 0, 0)
      } else if (kd < 0.26) {
        // Stage 2: Smooth gravity fall onto canvas + heavy damped mat settle
        const raw = (kd - 0.1) / 0.16
        const p = smoothstep(0, 1, Math.min(1, raw * 1.15))
        const settle = raw > 0.78 ? Math.sin(((raw - 0.78) / 0.22) * Math.PI) * 0.025 : 0

        f.hips.position.set(
          0,
          THREE.MathUtils.lerp(0.62, 0.14, p) + settle,
          THREE.MathUtils.lerp(-0.14, -0.62, p)
        )
        f.hips.rotation.set(
          THREE.MathUtils.lerp(-0.22, -Math.PI * 0.46, p),
          0.21 * (1 - p),
          0.08 * (1 - p)
        )
        f.chest.rotation.set(THREE.MathUtils.lerp(-0.24, 0.06, p) - settle * 1.8, 0, 0)
        f.neck.rotation.set(
          THREE.MathUtils.lerp(-0.48, 0.14, p) - settle * 2.2,
          0.35 * (1 - p * 0.5),
          0
        )

        f.leftShoulder.rotation.set(
          THREE.MathUtils.lerp(-0.68, -0.15, p),
          0,
          THREE.MathUtils.lerp(0.61, 0.95, p)
        )
        f.leftElbow.rotation.set(THREE.MathUtils.lerp(-0.98, -0.35, p), 0, 0)
        f.rightShoulder.rotation.set(
          THREE.MathUtils.lerp(-0.57, -0.1, p),
          0,
          THREE.MathUtils.lerp(-0.66, -1.05, p)
        )
        f.rightElbow.rotation.set(THREE.MathUtils.lerp(-0.98, -0.3, p), 0, 0)

        f.leftHip.rotation.set(THREE.MathUtils.lerp(-0.91, -0.22, p), -0.15, -0.18)
        f.leftKnee.rotation.set(THREE.MathUtils.lerp(1.33, 0.38, p), 0, 0)
        f.leftFoot.rotation.set(0.35 * p, 0, 0)
        f.rightHip.rotation.set(THREE.MathUtils.lerp(-0.29, -0.18, p), 0.15, 0.22)
        f.rightKnee.rotation.set(THREE.MathUtils.lerp(1.32, 0.32, p), 0, 0)
        f.rightFoot.rotation.set(0.35 * p, 0, 0)
      } else if (kd < 0.46) {
        // Stage 3: Rolling onto right hip, posting right base hand behind, planting left foot
        const p = smoothstep(0.26, 0.46, kd)
        f.hips.position.set(-0.08 * p, THREE.MathUtils.lerp(0.14, 0.21, p), -0.62)
        f.hips.rotation.set(
          THREE.MathUtils.lerp(-Math.PI * 0.46, -0.38, p),
          0.34 * p,
          -0.3 * p
        )
        f.chest.rotation.set(THREE.MathUtils.lerp(0.06, 0.26, p), -0.24 * p, 0.2 * p)
        f.neck.rotation.set(THREE.MathUtils.lerp(0.14, -0.16, p), 0.16 * (1 - p), 0)

        f.rightShoulder.rotation.set(
          THREE.MathUtils.lerp(-0.1, 0.66, p),
          -0.2 * p,
          THREE.MathUtils.lerp(-1.05, -0.42, p)
        )
        f.rightElbow.rotation.set(THREE.MathUtils.lerp(-0.3, -0.16, p), 0, 0)

        f.leftShoulder.rotation.set(
          THREE.MathUtils.lerp(-0.15, -1.32, p),
          0.22 * p,
          THREE.MathUtils.lerp(0.95, 0.24, p)
        )
        f.leftElbow.rotation.set(THREE.MathUtils.lerp(-0.35, -1.92, p), 0, 0)

        f.leftHip.rotation.set(THREE.MathUtils.lerp(-0.22, -1.42, p), -0.18, -0.1)
        f.leftKnee.rotation.set(THREE.MathUtils.lerp(0.38, 1.82, p), 0, 0)
        f.leftFoot.rotation.set(THREE.MathUtils.lerp(0.35, -0.4, p), 0, 0)

        f.rightHip.rotation.set(
          THREE.MathUtils.lerp(-0.18, -0.72, p),
          0.28 * p,
          THREE.MathUtils.lerp(0.22, 0.52, p)
        )
        f.rightKnee.rotation.set(THREE.MathUtils.lerp(0.32, 1.42, p), 0, 0)
        f.rightFoot.rotation.set(0.2 * (1 - p), 0, 0)
      } else if (kd < 0.74) {
        // Stage 4: Technical hip lift off canvas, threading right leg back into stance
        const p = smoothstep(0.46, 0.74, kd)
        f.hips.position.set(
          THREE.MathUtils.lerp(-0.08, 0, p),
          THREE.MathUtils.lerp(0.21, 0.56, p),
          THREE.MathUtils.lerp(-0.62, -0.28, p)
        )
        f.hips.rotation.set(
          THREE.MathUtils.lerp(-0.38, -0.2, p),
          THREE.MathUtils.lerp(0.34, 0.42, p),
          THREE.MathUtils.lerp(-0.3, 0, p)
        )
        f.chest.rotation.set(THREE.MathUtils.lerp(0.26, 0.3, p), -0.2, THREE.MathUtils.lerp(0.2, 0, p))
        f.neck.rotation.set(-0.2, -0.18, 0)

        f.rightShoulder.rotation.set(
          THREE.MathUtils.lerp(0.66, -0.88, p),
          -0.2,
          THREE.MathUtils.lerp(-0.42, -0.26, p)
        )
        f.rightElbow.rotation.set(THREE.MathUtils.lerp(-0.16, -1.68, p), 0, 0)
        f.leftShoulder.rotation.set(-1.3, 0.2, 0.26)
        f.leftElbow.rotation.set(-1.9, 0, 0)

        f.leftHip.rotation.set(THREE.MathUtils.lerp(-1.42, -0.82, p), -0.22, -0.09)
        f.leftKnee.rotation.set(THREE.MathUtils.lerp(1.82, 1.15, p), 0, 0)
        f.leftFoot.rotation.set(THREE.MathUtils.lerp(-0.4, -0.32, p), 0, 0)

        f.rightHip.rotation.set(THREE.MathUtils.lerp(-0.72, 0.46, p), -0.22, 0.09)
        f.rightKnee.rotation.set(THREE.MathUtils.lerp(1.42, 0.76, p), 0, 0)
        f.rightFoot.rotation.set(THREE.MathUtils.lerp(0, -1.0, p), 0, 0)
      } else {
        // Stage 5: Rising cleanly into standing combat guard
        const p = smoothstep(0.74, 1.0, kd)
        f.hips.position.set(
          0,
          THREE.MathUtils.lerp(0.56, 0.84, p),
          THREE.MathUtils.lerp(-0.28, 0, p)
        )
        f.hips.rotation.set(THREE.MathUtils.lerp(-0.2, 0, p), 0.42, 0)
        f.chest.rotation.set(THREE.MathUtils.lerp(0.3, 0.14, p), -0.2, 0)
        f.neck.rotation.set(THREE.MathUtils.lerp(-0.2, -0.1, p), -0.22, 0)

        f.rightShoulder.rotation.set(THREE.MathUtils.lerp(-0.88, -1.22, p), -0.2, -0.26)
        f.rightElbow.rotation.set(THREE.MathUtils.lerp(-1.68, -1.98, p), 0, 0)
        f.leftShoulder.rotation.set(-1.28, 0.2, 0.26)
        f.leftElbow.rotation.set(-1.88, 0, 0)

        f.leftHip.rotation.set(THREE.MathUtils.lerp(-0.82, -0.36, p), -0.22, -0.09)
        f.leftKnee.rotation.set(THREE.MathUtils.lerp(1.15, 0.48, p), 0, 0)
        f.leftFoot.rotation.set(THREE.MathUtils.lerp(-0.32, -0.12, p), 0, 0)

        f.rightHip.rotation.set(THREE.MathUtils.lerp(0.46, 0.36, p), -0.22, 0.09)
        f.rightKnee.rotation.set(THREE.MathUtils.lerp(0.76, 0.52, p), 0, 0)
        f.rightFoot.rotation.set(THREE.MathUtils.lerp(-1.0, -0.88, p), 0, 0)
      }
    }

    /**
     * FULL-BODY WORLD-SPACE GROUND CONTACT SOLVER:
     * Checks heels, toe tips, knees, pelvis, chest, elbows, and crown of head so NO part
     * of either fighter can ever sink beneath FLOOR_SURFACE_Y or float above it.
     */
    const samplePt = new THREE.Vector3()
    const enforceFloorContact = (f: FighterRig, isGroundedMotion: boolean) => {
      f.root.position.y = FLOOR_SURFACE_Y
      f.root.updateMatrixWorld(true)

      let lowestY = Infinity
      const check = (obj: THREE.Object3D, radiusOffset: number) => {
        obj.getWorldPosition(samplePt)
        if (samplePt.y - radiusOffset < lowestY) lowestY = samplePt.y - radiusOffset
      }

      check(f.leftFoot, 0.028)
      check(f.leftToe, 0.002)
      check(f.rightFoot, 0.028)
      check(f.rightToe, 0.002)

      if (isGroundedMotion) {
        check(f.hips, 0.125)
        check(f.chest, 0.13)
        check(f.headTop, 0.095)
        check(f.leftKnee, 0.062)
        check(f.rightKnee, 0.062)
        check(f.leftElbow, 0.05)
        check(f.rightElbow, 0.05)
        check(f.rightFist, 0.062)
      }

      f.root.position.y += FLOOR_SURFACE_Y - lowestY
      f.root.updateMatrixWorld(true)
    }

    // =========================================================
    // 90-SECOND ARENA FIGHT + KINETIC CHAIN + GROUNDING SOLVER
    // =========================================================
    let lastFrame = performance.now()
    let lastUiSync = 0
    let hitStopTimer = 0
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

      if (hitStopTimer > 0) {
        hitStopTimer -= rawDt
      } else if (playingRef.current) {
        timeRef.current += rawDt * speedRef.current
        if (timeRef.current >= TOTAL_DURATION) {
          timeRef.current = 0
          triggeredWavesRef.current.clear()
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

      const cycleDuration = 6 * 0.96 + 2.5 + 0.96
      const cycleIndex = Math.floor(t / cycleDuration)
      const cycleTime = t % cycleDuration

      let comboType = 0
      let u = 0
      let beatIndex = cycleIndex * 8

      if (cycleTime < 6 * 0.96) {
        comboType = Math.floor(cycleTime / 0.96)
        u = (cycleTime % 0.96) / 0.96
        beatIndex += comboType
      } else if (cycleTime < 6 * 0.96 + 2.5) {
        comboType = 6
        u = (cycleTime - 6 * 0.96) / 2.5
        beatIndex += 6
      } else {
        comboType = 7
        u = (cycleTime - (6 * 0.96 + 2.5)) / 0.96
        beatIndex += 7
      }

      const bounce = Math.abs(Math.sin(t * 10.5)) * 0.025
      applyCombatGuard(hero, bounce)
      applyCombatGuard(rival, bounce)

      const isKickExchange = comboType === 1 || comboType === 4 || comboType === 7
      const isClinch = comboType === 5
      const isKnockdownBeat = comboType === 6

      const baseSpacing = isKnockdownBeat
        ? 1.18
        : isKickExchange
          ? 1.12
          : isClinch
            ? 0.72
            : 0.88
      const activeExtend = Math.max(0, chainCurve(u, 0.04), chainCurve(u - 0.34, 0.04))
      const desiredDist = isKnockdownBeat
        ? baseSpacing
        : baseSpacing - activeExtend * (isKickExchange ? 0.14 : 0.16)

      const ringAngle = t * 0.42 + Math.sin(t * 0.85) * 0.35
      const arenaOffsetX = Math.cos(t * 0.22) * 1.1
      const arenaOffsetZ = Math.sin(t * 0.27) * 1.1

      hero.root.position.set(
        arenaOffsetX + Math.cos(ringAngle) * (desiredDist * 0.5),
        FLOOR_SURFACE_Y,
        arenaOffsetZ + Math.sin(ringAngle) * (desiredDist * 0.5)
      )
      rival.root.position.set(
        arenaOffsetX - Math.cos(ringAngle) * (desiredDist * 0.5),
        FLOOR_SURFACE_Y,
        arenaOffsetZ - Math.sin(ringAngle) * (desiredDist * 0.5)
      )
      hero.root.lookAt(rival.root.position)
      rival.root.lookAt(hero.root.position)

      hero.root.updateMatrixWorld(true)
      rival.root.updateMatrixWorld(true)

      let attacker = hero
      let defender = rival
      let strikeLimb: THREE.Object3D = hero.leftFist
      let targetMarker: THREE.Object3D = rival.chinTarget
      let severity: 'light' | 'heavy' | 'crushing' = 'heavy'
      let activeHitWave = 1

      if (comboType === 0) {
        // 1. Snap Jab -> Overhand Cross with Full Kinetic Chain & Rear-Heel Pivot
        const foot1 = chainCurve(u, 0.0), hip1 = chainCurve(u, 0.04), rib1 = chainCurve(u, 0.08), fist1 = chainCurve(u, 0.11)
        const foot2 = chainCurve(u - 0.34, 0.0), hip2 = chainCurve(u - 0.34, 0.04), rib2 = chainCurve(u - 0.34, 0.08), fist2 = chainCurve(u - 0.34, 0.11)

        hero.hips.position.set(-0.08 * hip2 + 0.04 * hip1, 0.84 - 0.045 * Math.max(hip1, hip2) + bounce, Math.max(hip1, hip2) * 0.14)
        hero.hips.rotation.y = 0.42 + hip1 * 0.22 - hip2 * 0.88
        hero.chest.rotation.set(0.14 + rib2 * 0.12, -0.2 - rib1 * 0.42 + rib2 * 0.96, -rib2 * 0.14)

        // Rear foot pivots onto ball of foot as hip drives forward
        hero.rightHip.rotation.y = -0.22 + foot2 * 0.62
        hero.rightFoot.rotation.x = -0.88 - foot2 * 0.42
        hero.leftFoot.rotation.x = -0.12 - foot1 * 0.18

        rival.chinTarget.getWorldPosition(tempTargetPos)

        if (fist1 > 0.01) {
          solveTwoBoneLimbIK(
            hero.leftShoulder,
            hero.leftElbow,
            tempTargetPos,
            UPPER_ARM_LEN,
            FOREARM_LEN,
            -1,
            fist1,
            new THREE.Vector3(0, 0, -0.2)
          )
        }
        if (fist2 > 0.01) {
          // Non-punching left hand recoils tight to jaw for rotational counter-torque
          hero.leftShoulder.rotation.set(-1.38, 0.35, 0.32)
          hero.leftElbow.rotation.x = -2.15
          solveTwoBoneLimbIK(
            hero.rightShoulder,
            hero.rightElbow,
            tempTargetPos,
            UPPER_ARM_LEN,
            FOREARM_LEN,
            -1,
            fist2,
            new THREE.Vector3(0, 0, 0.25)
          )
        }

        if (u < 0.48) {
          strikeLimb = hero.leftFist
          targetMarker = rival.chinTarget
          severity = 'light'
          activeHitWave = 1
        } else {
          strikeLimb = hero.rightFist
          targetMarker = rival.chinTarget
          severity = 'heavy'
          activeHitWave = 2
        }
      } else if (comboType === 1) {
        // 2. Whipping High Head Kick with Standing-Foot Pivot & Hip Chamber
        const pivot = chainCurve(u, 0.0), hipTurn = chainCurve(u, 0.04), lean = chainCurve(u, 0.07), kickSnap = chainCurve(u, 0.11)
        strikeLimb = hero.rightFoot
        targetMarker = rival.templeTarget
        severity = 'crushing'

        hero.hips.position.set(-0.11 * pivot, 0.84 - 0.03 * pivot + bounce, 0.06 * hipTurn)
        hero.hips.rotation.y = 0.42 - hipTurn * 1.22
        hero.chest.rotation.set(-0.18 * lean, 0.32 * lean, 0.52 * lean)
        hero.leftHip.rotation.y = -0.22 - pivot * 0.75
        hero.leftFoot.rotation.x = -0.12 - pivot * 0.25

        rival.templeTarget.getWorldPosition(tempTargetPos)
        solveTwoBoneLimbIK(
          hero.rightHip,
          hero.rightKnee,
          tempTargetPos,
          THIGH_LEN,
          SHIN_LEN,
          1,
          Math.max(0, kickSnap),
          new THREE.Vector3(0, 0, -0.45)
        )
      } else if (comboType === 2) {
        // 3. Rival Spinning Elbow Slash
        attacker = rival
        defender = hero
        strikeLimb = rival.rightElbow
        targetMarker = hero.chinTarget
        severity = 'crushing'

        const hipDrive = chainCurve(u, 0.02), elbowWhip = chainCurve(u, 0.09)
        const spin = smoothstep(0.0, 0.42, u) * Math.PI * 2
        rival.root.rotation.y += spin
        rival.hips.position.set(0, 0.84 - 0.04 * hipDrive + bounce, Math.max(0, hipDrive) * 0.14)
        rival.root.updateMatrixWorld(true)

        hero.chinTarget.getWorldPosition(tempTargetPos)
        solveTwoBoneLimbIK(
          rival.rightShoulder,
          rival.rightElbow,
          tempTargetPos.clone().add(new THREE.Vector3(0, -0.05, 0)),
          UPPER_ARM_LEN,
          FOREARM_LEN * 0.45,
          -1,
          Math.max(0, elbowWhip),
          new THREE.Vector3(0, 0, 0.5)
        )
        rival.rightElbow.rotation.x = -2.35
      } else if (comboType === 3) {
        // 4. Level-Change Liver Hook -> Rising Chin Uppercut
        const h1 = chainCurve(u, 0.03), r1 = chainCurve(u, 0.07), f1 = chainCurve(u, 0.1)
        const h2 = chainCurve(u - 0.34, 0.03), r2 = chainCurve(u - 0.34, 0.07), f2 = chainCurve(u - 0.34, 0.1)

        hero.hips.position.set(
          0.08 * h1 - 0.07 * h2,
          0.84 - 0.13 * Math.max(0, h1) + 0.09 * Math.max(0, h2) + bounce,
          Math.max(h1, h2) * 0.14
        )
        hero.hips.rotation.y = 0.42 + h1 * 0.52 - h2 * 0.82
        hero.chest.rotation.set(0.2 * h1 - 0.16 * h2, -0.58 * h1 + 0.76 * h2, -0.2 * h1 + 0.14 * h2)
        hero.rightHip.rotation.y = -0.22 + Math.max(0, h2) * 0.58
        hero.rightFoot.rotation.x = -0.88 - Math.max(0, h2) * 0.4

        if (f1 > 0.01) {
          rival.bodyTarget.getWorldPosition(tempTargetPos)
          solveTwoBoneLimbIK(
            hero.leftShoulder,
            hero.leftElbow,
            tempTargetPos,
            UPPER_ARM_LEN,
            FOREARM_LEN,
            -1,
            f1,
            new THREE.Vector3(0, 0, -0.55)
          )
        }
        if (f2 > 0.01) {
          rival.chinTarget.getWorldPosition(tempTargetPos)
          solveTwoBoneLimbIK(
            hero.rightShoulder,
            hero.rightElbow,
            tempTargetPos,
            UPPER_ARM_LEN,
            FOREARM_LEN,
            -1,
            f2,
            new THREE.Vector3(0, 0, 0.1)
          )
        }

        if (u < 0.48) {
          strikeLimb = hero.leftFist
          targetMarker = rival.bodyTarget
          severity = 'heavy'
          activeHitWave = 1
        } else {
          strikeLimb = hero.rightFist
          targetMarker = rival.chinTarget
          severity = 'crushing'
          activeHitWave = 2
        }
      } else if (comboType === 4) {
        // 5. Rival Switch Head Kick Ambush
        attacker = rival
        defender = hero
        strikeLimb = rival.leftFoot
        targetMarker = hero.templeTarget
        severity = 'crushing'

        const pivot = chainCurve(u, 0.0), hipTurn = chainCurve(u, 0.04), kickSnap = chainCurve(u, 0.1)
        rival.hips.position.set(0.11 * pivot, 0.84 - 0.03 * pivot + bounce, 0.06 * hipTurn)
        rival.hips.rotation.y = 0.42 + hipTurn * 1.15
        rival.chest.rotation.set(-0.16 * hipTurn, -0.3 * hipTurn, -0.5 * hipTurn)

        hero.templeTarget.getWorldPosition(tempTargetPos)
        solveTwoBoneLimbIK(
          rival.leftHip,
          rival.leftKnee,
          tempTargetPos,
          THIGH_LEN,
          SHIN_LEN,
          1,
          Math.max(0, kickSnap),
          new THREE.Vector3(0, 0, 0.45)
        )
      } else if (comboType === 5) {
        // 6. Muay Thai Clinch Knee to Ribs
        strikeLimb = hero.rightKnee
        targetMarker = rival.bodyTarget
        severity = 'crushing'

        const pull = chainCurve(u, 0.02), kneeThrust = chainCurve(u, 0.08)
        hero.hips.position.z = Math.max(0, kneeThrust) * 0.12
        hero.chest.rotation.x = 0.14 - Math.max(0, pull) * 0.24
        hero.leftShoulder.rotation.set(-1.58 * Math.max(0, pull), 0.28, 0.1)
        hero.leftElbow.rotation.x = -0.75
        hero.rightShoulder.rotation.set(-1.58 * Math.max(0, pull), -0.28, -0.1)
        hero.rightElbow.rotation.x = -0.75

        rival.bodyTarget.getWorldPosition(tempTargetPos)
        solveTwoBoneLimbIK(
          hero.rightHip,
          hero.rightKnee,
          tempTargetPos,
          THIGH_LEN,
          SHIN_LEN * 0.25,
          1,
          Math.max(0, kneeThrust)
        )
        hero.rightKnee.rotation.x = 0.52 + Math.max(0, kneeThrust) * 1.45
        rival.chest.rotation.x = 0.14 + Math.max(0, kneeThrust) * 0.42
        rival.neck.rotation.x = 0.3 * Math.max(0, kneeThrust)
      } else if (comboType === 6) {
        // 7. Heavy Overhand Knockdown + Smooth Technical Stand-Up
        const heroDropsRival = cycleIndex % 2 === 0
        attacker = heroDropsRival ? hero : rival
        defender = heroDropsRival ? rival : hero
        strikeLimb = attacker.rightFist
        targetMarker = defender.chinTarget
        severity = 'crushing'

        const punchU = Math.min(1, u / 0.24)
        const hipDrive = chainCurve(punchU, 0.02), ribWhip = chainCurve(punchU, 0.06), fistSnap = chainCurve(punchU, 0.09)
        attacker.hips.position.set(
          -0.09 * Math.max(0, hipDrive),
          0.84 - 0.05 * Math.max(0, hipDrive) + bounce,
          Math.max(0, hipDrive) * 0.24
        )
        attacker.hips.rotation.y = 0.42 - Math.max(0, hipDrive) * 0.88
        attacker.chest.rotation.y = -0.2 + Math.max(0, ribWhip) * 0.98
        attacker.rightFoot.rotation.x = -0.88 - Math.max(0, hipDrive) * 0.45

        if (fistSnap > 0.01) {
          defender.chinTarget.getWorldPosition(tempTargetPos)
          solveTwoBoneLimbIK(
            attacker.rightShoulder,
            attacker.rightElbow,
            tempTargetPos,
            UPPER_ARM_LEN,
            FOREARM_LEN,
            -1,
            fistSnap,
            new THREE.Vector3(0, 0, 0.35)
          )
        }

        if (u >= 0.08) {
          applyTechnicalStandUpPose(defender, (u - 0.08) / 0.92)
        }
      } else {
        // 8. Spinning Wheel Head Kick Finisher
        strikeLimb = hero.rightFoot
        targetMarker = rival.chinTarget
        severity = 'crushing'

        const spin = smoothstep(0.0, 0.48, u) * Math.PI * 2
        hero.root.rotation.y += spin
        const kBlend = Math.max(0, chainCurve(u, 0.08))
        hero.chest.rotation.set(-0.24 * kBlend, 0, 0.52 * kBlend)
        hero.root.updateMatrixWorld(true)

        rival.chinTarget.getWorldPosition(tempTargetPos)
        solveTwoBoneLimbIK(
          hero.rightHip,
          hero.rightKnee,
          tempTargetPos,
          THIGH_LEN,
          SHIN_LEN,
          1,
          kBlend,
          new THREE.Vector3(0, 0, -0.45)
        )
      }

      // Apply Visceral Whiplash & Knockback on standing exchanges
      if (!isKnockdownBeat) {
        const hit1 = whiplashCurve(u, 0.32)
        const hit2 = comboType === 0 || comboType === 3 ? whiplashCurve(u, 0.66) : 0
        const totalHit = Math.max(hit1, hit2)

        if (totalHit > 0) {
          const knock = severity === 'crushing' ? 0.3 : severity === 'heavy' ? 0.2 : 0.12
          defender.hips.position.z -= totalHit * knock
          defender.hips.rotation.z = totalHit * (comboType % 2 === 0 ? -0.2 : 0.2)
          defender.chest.rotation.x = -totalHit * (severity === 'crushing' ? 0.62 : 0.38)
          defender.neck.rotation.x = -totalHit * (severity === 'crushing' ? 0.8 : 0.45)
          defender.neck.rotation.y += totalHit * (activeHitWave === 1 ? -0.58 : 0.62)
          defender.leftShoulder.rotation.x += totalHit * 0.45
          defender.rightShoulder.rotation.x += totalHit * 0.45
        }
      }

      // =========================================================
      // HARD BODY CAPSULE COLLISION SOLVER (ZERO PASS-THROUGH)
      // =========================================================
      hero.root.updateMatrixWorld(true)
      rival.root.updateMatrixWorld(true)
      hero.hips.getWorldPosition(heroWorldHip)
      rival.hips.getWorldPosition(rivalWorldHip)

      const dx = rivalWorldHip.x - heroWorldHip.x
      const dz = rivalWorldHip.z - heroWorldHip.z
      const currentBodyDist = Math.hypot(dx, dz)
      const minAllowedBodyDist = comboType === 5 ? 0.56 : isKnockdownBeat ? 0.88 : 0.68

      if (currentBodyDist < minAllowedBodyDist && currentBodyDist > 0.001) {
        const overlap = (minAllowedBodyDist - currentBodyDist) * 0.5
        const nx = dx / currentBodyDist
        const nz = dz / currentBodyDist
        hero.root.position.x -= nx * overlap
        hero.root.position.z -= nz * overlap
        rival.root.position.x += nx * overlap
        rival.root.position.z += nz * overlap
      }

      // =========================================================
      // FULL-BODY FLOOR CONTACT & TOE/LIMB ANTI-SINK LOCK
      // =========================================================
      const heroGrounded = isKnockdownBeat && cycleIndex % 2 === 1 && u >= 0.08
      const rivalGrounded = isKnockdownBeat && cycleIndex % 2 === 0 && u >= 0.08
      enforceFloorContact(hero, heroGrounded)
      enforceFloorContact(rival, rivalGrounded)

      // =========================================================
      // DETERMINISTIC THRESHOLD AUDIO & IMPACT SPAWN
      // =========================================================
      const wave1Key = `${beatIndex}_1`
      const wave2Key = `${beatIndex}_2`
      const slamKey = `${beatIndex}_slam`

      const triggerU1 = isKnockdownBeat ? 0.085 : 0.32
      if (u >= triggerU1 && !triggeredWavesRef.current.has(wave1Key) && playingRef.current) {
        triggeredWavesRef.current.add(wave1Key)
        strikeLimb.getWorldPosition(tempStrikePos)
        targetMarker.getWorldPosition(tempTargetPos)
        tempContactPos.copy(tempStrikePos).lerp(tempTargetPos, 0.55)

        tempStrikeDir.copy(rivalWorldHip).sub(heroWorldHip)
        if (attacker === rival) tempStrikeDir.negate()
        tempStrikeDir.normalize()
        tempStrikeDir.y = 0.28

        spawnVisceralSpray(tempContactPos, tempStrikeDir, severity)
        playBrutalImpact(severity)

        camShake = severity === 'crushing' ? 0.14 : severity === 'heavy' ? 0.075 : 0.038
        camPunchZoom = severity === 'crushing' ? 4.8 : 2.1
        if (severity === 'crushing') hitStopTimer = 0.055
      }

      // Heavy body-slam thud when the knocked-down fighter hits the canvas mat
      if (isKnockdownBeat && u >= 0.26 && !triggeredWavesRef.current.has(slamKey) && playingRef.current) {
        triggeredWavesRef.current.add(slamKey)
        playBrutalImpact('mat_slam')
        camShake = 0.11
      }

      if (
        (comboType === 0 || comboType === 3) &&
        u >= 0.66 &&
        !triggeredWavesRef.current.has(wave2Key) &&
        playingRef.current
      ) {
        triggeredWavesRef.current.add(wave2Key)
        strikeLimb.getWorldPosition(tempStrikePos)
        targetMarker.getWorldPosition(tempTargetPos)
        tempContactPos.copy(tempStrikePos).lerp(tempTargetPos, 0.55)

        tempStrikeDir.copy(rivalWorldHip).sub(heroWorldHip)
        if (attacker === rival) tempStrikeDir.negate()
        tempStrikeDir.normalize()
        tempStrikeDir.y = 0.28

        spawnVisceralSpray(tempContactPos, tempStrikeDir, severity)
        playBrutalImpact(severity)

        camShake = severity === 'crushing' ? 0.13 : 0.08
        camPunchZoom = severity === 'crushing' ? 4.4 : 2.2
        if (severity === 'crushing') hitStopTimer = 0.052
      }

      // =========================================================
      // MULTI-CAMERA DIRECTOR + FREE-ROAM MOUSE ORBIT CONTROLS
      // =========================================================
      const activeMode = cameraModeRef.current
      const midPoint = hero.root.position.clone().add(rival.root.position).multiplyScalar(0.5)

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
          const camCut = Math.floor(beatIndex / 3) % 4
          if (isKnockdownBeat) {
            const kdAngle = ringAngle + 1.15
            camera.fov = 42 - camPunchZoom * 0.5
            camera.position.set(
              midPoint.x + Math.cos(kdAngle) * 2.55 + swayX,
              FLOOR_SURFACE_Y + 0.85 + swayY,
              midPoint.z + Math.sin(kdAngle) * 2.55
            )
            camera.lookAt(midPoint.x, FLOOR_SURFACE_Y + 0.65, midPoint.z)
          } else if (camCut === 0) {
            const a = t * 0.38 + 0.55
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
            const orbit = t * 0.85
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
        setComboLabel(COMBO_NAMES[comboType])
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
          {/* Top Playback, Speed Slider & Timeline Bar */}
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

              {/* Continuous Slow-Mo / Speed Slider (0.1x to 2.0x) */}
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