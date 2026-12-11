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
type DefenseOutcome = 'clean_hit' | 'blocked' | 'rolled' | 'slipped_counter'
type EnvPresetKey = 'underground' | 'sunset' | 'daylight' | 'neon'

interface EnvPreset {
  label: string
  bg: number
  fogColor: number
  fogDensity: number
  hemiSky: number
  hemiGround: number
  hemiIntensity: number
  mainColor: number
  mainIntensity: number
  mainPos: [number, number, number]
  rimAColor: number
  rimAIntensity: number
  rimBColor: number
  rimBIntensity: number
  exposure: number
}

const ENV_PRESETS: Record<EnvPresetKey, EnvPreset> = {
  underground: {
    label: 'Underground',
    bg: 0x07090e,
    fogColor: 0x07090e,
    fogDensity: 0.026,
    hemiSky: 0x334155,
    hemiGround: 0x05070a,
    hemiIntensity: 0.65,
    mainColor: 0xf8fafc,
    mainIntensity: 55,
    mainPos: [0, 8.8, 0],
    rimAColor: 0xdc2626,
    rimAIntensity: 32,
    rimBColor: 0x38bdf8,
    rimBIntensity: 28,
    exposure: 1.08,
  },
  sunset: {
    label: 'Sunset',
    bg: 0x2b141a,
    fogColor: 0x3b1a1e,
    fogDensity: 0.02,
    hemiSky: 0xfb923c,
    hemiGround: 0x1c1917,
    hemiIntensity: 1.15,
    mainColor: 0xfdba74,
    mainIntensity: 68,
    mainPos: [-6, 6.5, 4],
    rimAColor: 0xf97316,
    rimAIntensity: 40,
    rimBColor: 0x818cf8,
    rimBIntensity: 24,
    exposure: 1.18,
  },
  daylight: {
    label: 'Daylight',
    bg: 0x93c5fd,
    fogColor: 0xbfdbfe,
    fogDensity: 0.012,
    hemiSky: 0xe0f2fe,
    hemiGround: 0x475569,
    hemiIntensity: 1.6,
    mainColor: 0xfffbeb,
    mainIntensity: 78,
    mainPos: [4, 10, 5],
    rimAColor: 0xfef3c7,
    rimAIntensity: 22,
    rimBColor: 0xbae6fd,
    rimBIntensity: 22,
    exposure: 1.12,
  },
  neon: {
    label: 'Cyber Neon',
    bg: 0x090414,
    fogColor: 0x110524,
    fogDensity: 0.028,
    hemiSky: 0xc026d3,
    hemiGround: 0x064e3b,
    hemiIntensity: 0.85,
    mainColor: 0xe0f2fe,
    mainIntensity: 48,
    mainPos: [0, 8.8, 0],
    rimAColor: 0xe879f9,
    rimAIntensity: 46,
    rimBColor: 0x22d3ee,
    rimBIntensity: 46,
    exposure: 1.2,
  },
}

const ENV_ORDER: EnvPresetKey[] = ['underground', 'sunset', 'daylight', 'neon']

interface SparkParticle {
  mesh: THREE.Mesh
  vel: THREE.Vector3
  life: number
  isHotSpark: boolean
}

interface ArmorShard {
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

interface StrikeTemplate {
  move: AnimState
  label: string
  duration: number
  targetPart: 'chin' | 'body'
  hitWaves: { time: number; limb: 'left' | 'right'; severity: 'light' | 'heavy' | 'crushing' }[]
  isCounter?: boolean
}

interface ActiveExchange {
  label: string
  duration: number
  animDuration: number
  attackerSide: 'hero' | 'rival'
  attackerMove: AnimState
  defenderMove: AnimState
  defenseOutcome: DefenseOutcome
  targetPart: 'chin' | 'body'
  hitWaves: { time: number; limb: 'left' | 'right'; severity: 'light' | 'heavy' | 'crushing' }[]
  isKnockdown: boolean
}

const INTRO_DURATION = 1.0
const TOTAL_DURATION = 90
const CANVAS_Y = 0.25
const FLOOR_SURFACE_Y = CANVAS_Y + 0.02
const ARENA_RADIUS = 4.5
const RING_WALK_LIMIT = 3.25
const STAGGER_DURATION = 0.9
const MAX_KNOCKDOWNS_PER_BOUT = 2

const CAMERA_OPTIONS: { id: CameraMode; label: string; keyHint: string }[] = [
  { id: 'auto', label: 'Auto Cut', keyHint: '1' },
  { id: 'free', label: 'Free Orbit (Mouse)', keyHint: '2' },
  { id: 'wide', label: 'Ring Wide', keyHint: '3' },
  { id: 'hero_ots', label: 'Hero OTS', keyHint: '4' },
  { id: 'rival_low', label: 'Rival Low', keyHint: '5' },
  { id: 'top', label: 'Overhead', keyHint: '6' },
]

// Escalating rant / taunt script for "Settling Scores" Story Mode
const STORY_LINES: string[] = [
  'YOU STOLE MY WIFE!',
  'YOU LOOKED ME IN THE EYE AND SMILED!',
  'TEN YEARS — THROWN IN THE DIRT!',
  'KEEP YOUR HANDS UP! YOU WANTED THIS!',
  'EVERY NIGHT I WAITED FOR THIS MOMENT!',
  'NO APOLOGY. NO MERCY.',
  'EAT THAT! WE ARE NOT DONE!',
  'TELL HER WHO OWNS THIS RING!',
  'THAT WAS FOR EVERY LIE YOU TOLD!',
  'THE SCORE IS SETTLED.',
]

const STRIKE_POOL: StrikeTemplate[] = [
  {
    move: 'power_jab',
    label: 'PISTON JAB',
    duration: 0.32,
    targetPart: 'chin',
    hitWaves: [{ time: 0.09, limb: 'left', severity: 'light' }],
  },
  {
    move: 'jab_cross',
    label: '1-2 HYDRAULIC CROSS',
    duration: 0.46,
    targetPart: 'chin',
    hitWaves: [
      { time: 0.08, limb: 'left', severity: 'light' },
      { time: 0.22, limb: 'right', severity: 'heavy' },
    ],
  },
  {
    move: 'combo_123',
    label: '3-HIT OVERDRIVE COMBO',
    duration: 0.64,
    targetPart: 'chin',
    hitWaves: [
      { time: 0.08, limb: 'left', severity: 'light' },
      { time: 0.24, limb: 'right', severity: 'heavy' },
      { time: 0.44, limb: 'left', severity: 'crushing' },
    ],
  },
  {
    move: 'combo_body_head',
    label: '4-HIT CHASSIS BREAKER',
    duration: 0.86,
    targetPart: 'chin',
    hitWaves: [
      { time: 0.07, limb: 'left', severity: 'light' },
      { time: 0.24, limb: 'right', severity: 'heavy' },
      { time: 0.44, limb: 'left', severity: 'heavy' },
      { time: 0.66, limb: 'right', severity: 'crushing' },
    ],
  },
  {
    move: 'check_hook',
    label: 'STEEL CHECK HOOK',
    duration: 0.36,
    targetPart: 'chin',
    hitWaves: [{ time: 0.13, limb: 'left', severity: 'heavy' }],
    isCounter: true,
  },
  {
    move: 'overhand_right',
    label: 'HAMMER OVERHAND',
    duration: 0.44,
    targetPart: 'chin',
    hitWaves: [{ time: 0.16, limb: 'right', severity: 'crushing' }],
  },
  {
    move: 'body_hook',
    label: 'CORE CRUSHER HOOK',
    duration: 0.4,
    targetPart: 'body',
    hitWaves: [{ time: 0.14, limb: 'left', severity: 'crushing' }],
  },
  {
    move: 'uppercut',
    label: 'RISING UPPERCUT',
    duration: 0.38,
    targetPart: 'chin',
    hitWaves: [{ time: 0.14, limb: 'right', severity: 'heavy' }],
    isCounter: true,
  },
  {
    move: 'slip_hook',
    label: 'SLIP -> COUNTER HOOK',
    duration: 0.44,
    targetPart: 'chin',
    hitWaves: [{ time: 0.17, limb: 'left', severity: 'crushing' }],
    isCounter: true,
  },
]

const _fistL = new THREE.Vector3()
const _fistR = new THREE.Vector3()

/**
 * Post-pose arm separation pass: prevents bulky mech gauntlets from clipping into each other.
 */
function preventArmOverlap(rig: BoxerRig) {
  rig.root.updateMatrixWorld(true)
  rig.leftFist.getWorldPosition(_fistL)
  rig.rightFist.getWorldPosition(_fistR)

  const dist = _fistL.distanceTo(_fistR)
  const minClearance = 0.24
  if (dist < minClearance) {
    const pushOut = (minClearance - dist) * 1.45
    rig.leftShoulder.rotation.z += pushOut
    rig.rightShoulder.rotation.z -= pushOut
    rig.root.updateMatrixWorld(true)
  }
}

function pickNextExchange(
  attackerSide: 'hero' | 'rival',
  defenderDamage: FighterDamageState,
  forceCounter: boolean,
  isStoryMode: boolean,
  canKnockdown: boolean
): ActiveExchange {
  let candidates = forceCounter ? STRIKE_POOL.filter((s) => s.isCounter) : STRIKE_POOL

  if (isStoryMode && attackerSide === 'hero' && !forceCounter) {
    candidates = STRIKE_POOL.filter(
      (s) =>
        s.move === 'combo_123' ||
        s.move === 'combo_body_head' ||
        s.move === 'overhand_right' ||
        s.move === 'body_hook' ||
        s.move === 'uppercut' ||
        s.move === 'slip_hook'
    )
  } else if (isStoryMode && attackerSide === 'rival') {
    candidates = STRIKE_POOL.filter(
      (s) =>
        s.move === 'overhand_right' ||
        s.move === 'jab_cross' ||
        s.move === 'uppercut' ||
        s.move === 'check_hook' ||
        s.move === 'power_jab'
    )
  }

  const chosen = candidates[Math.floor(Math.random() * candidates.length)]

  let defenderMove: AnimState = 'idle_guard'
  let defenseOutcome: DefenseOutcome = 'clean_hit'

  if (isStoryMode && attackerSide === 'hero') {
    const r = Math.random()
    if (r < 0.74) {
      defenderMove = 'idle_guard'
      defenseOutcome = 'clean_hit'
    } else if (r < 0.92) {
      defenderMove = 'high_guard_block'
      defenseOutcome = 'blocked'
    } else {
      defenderMove = 'roll_under'
      defenseOutcome = 'rolled'
    }
  } else if (isStoryMode && attackerSide === 'rival') {
    const r = Math.random()
    if (r < 0.48) {
      defenderMove = Math.random() < 0.5 ? 'roll_under' : 'pull_back'
      defenseOutcome = 'slipped_counter'
    } else if (r < 0.82) {
      defenderMove = 'high_guard_block'
      defenseOutcome = 'blocked'
    } else {
      defenderMove = 'idle_guard'
      defenseOutcome = 'clean_hit'
    }
  } else if (forceCounter) {
    defenderMove = Math.random() < 0.2 ? 'high_guard_block' : 'idle_guard'
    defenseOutcome = defenderMove === 'high_guard_block' ? 'blocked' : 'clean_hit'
  } else if (defenderDamage.staggerTimer > 0) {
    defenderMove = Math.random() < 0.84 ? 'idle_guard' : 'high_guard_block'
    defenseOutcome = defenderMove === 'high_guard_block' ? 'blocked' : 'clean_hit'
  } else {
    const r = Math.random()
    if (r < 0.54) {
      defenderMove = 'idle_guard'
      defenseOutcome = 'clean_hit'
    } else if (r < 0.72) {
      defenderMove = 'high_guard_block'
      defenseOutcome = 'blocked'
    } else if (r < 0.86) {
      defenderMove = chosen.targetPart === 'chin' ? 'roll_under' : 'pull_back'
      defenseOutcome = 'rolled'
    } else {
      defenderMove = Math.random() < 0.5 ? 'pull_back' : 'parry_deflect'
      defenseOutcome = 'slipped_counter'
    }
  }

  const hasCrushing = chosen.hitWaves.some((w) => w.severity === 'crushing')
  const isKnockdown =
    canKnockdown &&
    defenseOutcome === 'clean_hit' &&
    hasCrushing &&
    defenderDamage.headDamage >= 0.85 &&
    Math.random() < 0.2

  const fighterTag = attackerSide === 'hero' ? 'VIPER-01' : 'IRON JAW-X'
  const prefix = forceCounter ? 'COUNTER! ' : ''
  const suffix = isKnockdown
    ? ' · SYSTEM DOWN!'
    : defenseOutcome === 'blocked'
      ? ' (DEFLECTED)'
      : defenseOutcome === 'rolled' || defenseOutcome === 'slipped_counter'
        ? ' (EVADED!)'
        : ''

  return {
    label: `${prefix}${fighterTag} ${chosen.label}${suffix}`,
    duration: isKnockdown ? 2.15 : chosen.duration,
    animDuration: chosen.duration,
    attackerSide,
    attackerMove: chosen.move,
    defenderMove,
    defenseOutcome,
    targetPart: chosen.targetPart,
    hitWaves: chosen.hitWaves,
    isKnockdown,
  }
}

function collectRigMaterials(rig: BoxerRig): {
  headMats: THREE.MeshStandardMaterial[]
  bodyMats: THREE.MeshStandardMaterial[]
} {
  const headMats: THREE.MeshStandardMaterial[] = []
  const bodyMats: THREE.MeshStandardMaterial[] = []
  const seen = new Set<THREE.Material>()

  const addUnique = (mat: THREE.Material, target: THREE.MeshStandardMaterial[]) => {
    // Skip emissive visor/core materials so we don't dull the glow
    if (
      mat instanceof THREE.MeshStandardMaterial &&
      mat.emissiveIntensity < 0.5 &&
      !seen.has(mat)
    ) {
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
  scanSubtree(rig.chest, bodyMats)
  scanSubtree(rig.lowerSpine, bodyMats)
  scanSubtree(rig.hips, bodyMats)

  return { headMats, bodyMats }
}

/**
 * Scorches/chars mech armor toward dark gunmetal as damage accumulates.
 */
function applyMechScorchDamage(
  mats: { headMats: THREE.MeshStandardMaterial[]; bodyMats: THREE.MeshStandardMaterial[] },
  baseHeadColors: THREE.Color[],
  baseBodyColors: THREE.Color[],
  state: FighterDamageState
): void {
  const scorchColor = new THREE.Color(0x18181b)

  mats.headMats.forEach((mat, idx) => {
    const base = baseHeadColors[idx]
    if (!base) return
    mat.color.copy(base).lerp(scorchColor, Math.min(0.62, state.headDamage * 0.65))
  })

  mats.bodyMats.forEach((mat, idx) => {
    const base = baseBodyColors[idx]
    if (!base) return
    mat.color.copy(base).lerp(scorchColor, Math.min(0.55, state.bodyDamage * 0.6))
  })
}

export default function UndergroundArenaPage() {
  const mountRef = useRef<HTMLDivElement>(null)
  const impactFlashRef = useRef<HTMLDivElement>(null)
  const [playing, setPlaying] = useState(true)
  const [currentTime, setCurrentTime] = useState(0)
  const [hudHidden, setHudHidden] = useState(false)
  const [comboLabel, setComboLabel] = useState('MECHS ONLINE')
  const [audioEnabled, setAudioEnabled] = useState(true)
  const [audioUnlocked, setAudioUnlocked] = useState(false)
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1)
  const [cameraMode, setCameraMode] = useState<CameraMode>('auto')
  const [envKey, setEnvKey] = useState<EnvPresetKey>('underground')
  const [isRecording, setIsRecording] = useState(false)
  const [recSeconds, setRecSeconds] = useState(0)

  const [storyMode, setStoryMode] = useState(false)
  const [storySubtitle, setStorySubtitle] = useState('')

  const playingRef = useRef(true)
  const timeRef = useRef(0)
  const audioEnabledRef = useRef(true)
  const speedRef = useRef<number>(1)
  const cameraModeRef = useRef<CameraMode>('auto')
  const envKeyRef = useRef<EnvPresetKey>('underground')
  const storyModeRef = useRef(false)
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

  useEffect(() => {
    envKeyRef.current = envKey
  }, [envKey])

  useEffect(() => {
    storyModeRef.current = storyMode
    if (!storyMode) {
      setStorySubtitle('')
    } else {
      setStorySubtitle(STORY_LINES[0])
    }
  }, [storyMode])

  const cycleEnvironment = () => {
    setEnvKey((prev) => ENV_ORDER[(ENV_ORDER.indexOf(prev) + 1) % ENV_ORDER.length])
  }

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
    // METALLIC MECH FOLEY ENGINE + STREAM CLOCK TAP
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

    const playMechImpact = (
      severity: 'light' | 'heavy' | 'crushing' | 'mat_slam' | 'blocked'
    ) => {
      if (!audioEnabledRef.current) return
      ensureAudio()
      if (!audioCtx || audioCtx.state !== 'running') return
      const now = audioCtx.currentTime
      const pitchScale = Math.max(0.5, Math.min(1.25, speedRef.current))

      // 1. Heavy steel chassis sub-bass boom
      const subOsc = audioCtx.createOscillator()
      const subGain = audioCtx.createGain()
      subOsc.type = 'triangle'
      const baseFreq =
        severity === 'mat_slam'
          ? 75
          : severity === 'crushing'
            ? 110
            : severity === 'heavy'
              ? 140
              : 175
      const subDur =
        (severity === 'crushing' || severity === 'mat_slam' ? 0.42 : 0.22) / pitchScale
      subOsc.frequency.setValueAtTime(baseFreq * pitchScale, now)
      subOsc.frequency.exponentialRampToValueAtTime(22 * pitchScale, now + subDur)
      subGain.gain.setValueAtTime(
        severity === 'crushing' || severity === 'mat_slam'
          ? 0.72
          : severity === 'blocked'
            ? 0.25
            : 0.48,
        now
      )
      subGain.gain.exponentialRampToValueAtTime(0.001, now + subDur)
      subOsc.connect(subGain)
      subGain.connect(audioCtx.destination)
      if (audioDest) subGain.connect(audioDest)
      subOsc.start(now)
      subOsc.stop(now + subDur + 0.02)

      // 2. Metallic armor clang (dual inharmonic steel ring)
      const clangFreqs =
        severity === 'blocked'
          ? [980, 1520]
          : severity === 'crushing'
            ? [520, 890]
            : [680, 1140]
      const clangDur = severity === 'crushing' ? 0.26 : severity === 'blocked' ? 0.14 : 0.16

      clangFreqs.forEach((freq, i) => {
        if (!audioCtx) return
        const mOsc = audioCtx.createOscillator()
        const mGain = audioCtx.createGain()
        mOsc.type = i === 0 ? 'square' : 'sawtooth'
        mOsc.frequency.setValueAtTime(freq * pitchScale, now)
        mOsc.frequency.exponentialRampToValueAtTime(freq * 0.68 * pitchScale, now + clangDur)

        const bp = audioCtx.createBiquadFilter()
        bp.type = 'bandpass'
        bp.frequency.value = freq * 1.15 * pitchScale
        bp.Q.value = 4.5

        mGain.gain.setValueAtTime(
          severity === 'crushing' ? 0.24 : severity === 'blocked' ? 0.18 : 0.14,
          now
        )
        mGain.gain.exponentialRampToValueAtTime(0.001, now + clangDur)

        mOsc.connect(bp)
        bp.connect(mGain)
        mGain.connect(audioCtx.destination)
        if (audioDest) mGain.connect(audioDest)
        mOsc.start(now)
        mOsc.stop(now + clangDur + 0.02)
      })

      // 3. Electric spark crackle burst
      const dur = severity === 'crushing' ? 0.18 : 0.09
      const buf = audioCtx.createBuffer(
        1,
        Math.floor(audioCtx.sampleRate * dur),
        audioCtx.sampleRate
      )
      const data = buf.getChannelData(0)
      for (let i = 0; i < data.length; i++) {
        const env = Math.exp(-i / (audioCtx.sampleRate * 0.025))
        data[i] = (Math.random() * 2 - 1) * env
      }
      const noise = audioCtx.createBufferSource()
      noise.buffer = buf
      const hp = audioCtx.createBiquadFilter()
      hp.type = 'highpass'
      hp.frequency.value = 1800 * pitchScale
      const nGain = audioCtx.createGain()
      nGain.gain.setValueAtTime(severity === 'crushing' ? 0.42 : 0.22, now)
      nGain.gain.exponentialRampToValueAtTime(0.001, now + dur)
      noise.connect(hp)
      hp.connect(nGain)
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
    const fog = new THREE.FogExp2(0x07090e, 0.026)
    scene.background = new THREE.Color(0x07090e)
    scene.fog = fog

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
      if (e.code === 'KeyT') setStoryMode((s) => !s)
      if (e.code === 'KeyE') {
        setEnvKey((prev) => ENV_ORDER[(ENV_ORDER.indexOf(prev) + 1) % ENV_ORDER.length])
      }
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
    // DYNAMIC LIGHTING & ARENA
    // =========================================================
    const hemiLight = new THREE.HemisphereLight(0x334155, 0x05070a, 0.65)
    scene.add(hemiLight)

    const mainOverhead = new THREE.SpotLight(0xf8fafc, 55, 34, Math.PI / 3.4, 0.45, 1.1)
    mainOverhead.position.set(0, 8.8, 0)
    mainOverhead.castShadow = true
    mainOverhead.shadow.mapSize.set(2048, 2048)
    mainOverhead.shadow.bias = -0.0004
    scene.add(mainOverhead)

    const rimLightA = new THREE.SpotLight(0xdc2626, 32, 26, Math.PI / 3, 0.55, 1.2)
    rimLightA.position.set(-6.5, 4.5, 6.5)
    scene.add(rimLightA)

    const rimLightB = new THREE.SpotLight(0x38bdf8, 28, 26, Math.PI / 3, 0.55, 1.2)
    rimLightB.position.set(6.5, 4.5, -6.5)
    scene.add(rimLightB)

    const applyEnvironment = (key: EnvPresetKey) => {
      const p = ENV_PRESETS[key]
      scene.background = new THREE.Color(p.bg)
      fog.color.setHex(p.fogColor)
      fog.density = p.fogDensity
      hemiLight.color.setHex(p.hemiSky)
      hemiLight.groundColor.setHex(p.hemiGround)
      hemiLight.intensity = p.hemiIntensity
      mainOverhead.color.setHex(p.mainColor)
      mainOverhead.intensity = p.mainIntensity
      mainOverhead.position.set(...p.mainPos)
      rimLightA.color.setHex(p.rimAColor)
      rimLightA.intensity = p.rimAIntensity
      rimLightB.color.setHex(p.rimBColor)
      rimLightB.intensity = p.rimBIntensity
      renderer.toneMappingExposure = p.exposure
    }
    let appliedEnvKey: EnvPresetKey = envKeyRef.current
    applyEnvironment(appliedEnvKey)

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(120, 120),
      new THREE.MeshStandardMaterial({ color: 0x090b10, roughness: 0.7 })
    )
    floor.rotation.x = -Math.PI / 2
    floor.receiveShadow = true
    scene.add(floor)

    const arenaBase = new THREE.Mesh(
      new THREE.CylinderGeometry(ARENA_RADIUS + 0.35, ARENA_RADIUS + 0.45, CANVAS_Y, 8),
      new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.6, metalness: 0.35 })
    )
    arenaBase.position.y = CANVAS_Y / 2
    arenaBase.receiveShadow = true
    scene.add(arenaBase)

    const fightCanvas = new THREE.Mesh(
      new THREE.CylinderGeometry(ARENA_RADIUS, ARENA_RADIUS, 0.02, 8),
      new THREE.MeshStandardMaterial({
        color: 0x1c2029,
        roughness: 0.7,
        metalness: 0.18,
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
      metalness: 0.85,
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
    // BUILD MECH FIGHTERS + FOOT PIN STATES
    // =========================================================
    const hero: BoxerRig = buildBoxer(scene, CHARACTERS.agile)
    const rival: BoxerRig = buildBoxer(scene, CHARACTERS.slugger)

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

    const heroPin = createFootPinState(FLOOR_SURFACE_Y, -0.54, 0, Math.PI * 0.5)
    const rivalPin = createFootPinState(FLOOR_SURFACE_Y, 0.54, 0, -Math.PI * 0.5)

    let fightPhase: 'exchange' | 'footwork' = 'exchange'
    let phaseTime = 0
    let footworkDuration = 0.35
    let circleDir: 1 | -1 = 1
    let globalBeatCount = 0
    let totalKnockdowns = 0
    let beatsSinceLastKD = 0
    let storyLineIdx = 0
    let activeExchange: ActiveExchange = pickNextExchange(
      'hero',
      rivalDamage,
      false,
      storyModeRef.current,
      false
    )

    // Flying metallic armor shards (replaces mouthguard)
    const shardGeo = new THREE.BoxGeometry(0.065, 0.018, 0.045)
    const shardMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.2,
      metalness: 0.92,
    })
    const armorShards: ArmorShard[] = []

    const spawnArmorShard = (origin: THREE.Vector3, impulseDir: THREE.Vector3) => {
      const mesh = new THREE.Mesh(shardGeo, shardMat)
      mesh.position.copy(origin)
      mesh.castShadow = true
      const vel = impulseDir
        .clone()
        .multiplyScalar(4.0 + Math.random() * 1.8)
        .add(
          new THREE.Vector3(
            (Math.random() - 0.5) * 2.2,
            2.6 + Math.random() * 1.4,
            (Math.random() - 0.5) * 2.2
          )
        )
      const rotVel = new THREE.Vector3(
        (Math.random() - 0.5) * 30,
        (Math.random() - 0.5) * 30,
        (Math.random() - 0.5) * 30
      )
      scene.add(mesh)
      armorShards.push({ mesh, vel, rotVel, life: 1.7 })
    }

    const resetBout = () => {
      heroPin.worldPos.set(-0.54, FLOOR_SURFACE_Y, 0)
      heroPin.facingYaw = Math.PI * 0.5
      heroPin.hasLockedFoot = false
      heroPin.plantedFoot = 'none'

      rivalPin.worldPos.set(0.54, FLOOR_SURFACE_Y, 0)
      rivalPin.facingYaw = -Math.PI * 0.5
      rivalPin.hasLockedFoot = false
      rivalPin.plantedFoot = 'none'

      heroDamage.headDamage = 0
      heroDamage.bodyDamage = 0
      heroDamage.staggerTimer = 0
      rivalDamage.headDamage = 0
      rivalDamage.bodyDamage = 0
      rivalDamage.staggerTimer = 0

      for (const sh of armorShards) {
        scene.remove(sh.mesh)
      }
      armorShards.length = 0

      fightPhase = 'exchange'
      phaseTime = 0
      footworkDuration = 0.35
      circleDir = 1
      globalBeatCount = 0
      totalKnockdowns = 0
      beatsSinceLastKD = 0
      storyLineIdx = 0
      if (storyModeRef.current) {
        setStorySubtitle(STORY_LINES[0])
      }
      activeExchange = pickNextExchange('hero', rivalDamage, false, storyModeRef.current, false)
      triggeredWavesRef.current.clear()
    }

    // =========================================================
    // WELDING SPARKS & HYDRAULIC OIL SPLATTERS
    // =========================================================
    const sparks: SparkParticle[] = []
    const sparkGeo = new THREE.BoxGeometry(0.014, 0.014, 0.065)
    const hotSparkMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xf97316,
      emissiveIntensity: 3.8,
      roughness: 0.1,
    })
    const arcSparkMat = new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: 0x38bdf8,
      emissiveIntensity: 3.4,
      roughness: 0.1,
    })

    const oilGeo = new THREE.CircleGeometry(0.14, 10)
    const oilSplatters: THREE.Mesh[] = []
    let oilIdx = 0
    for (let i = 0; i < 85; i++) {
      const m = new THREE.Mesh(
        oilGeo,
        new THREE.MeshStandardMaterial({
          color: 0x050507,
          roughness: 0.08,
          metalness: 0.45,
          transparent: true,
          opacity: 0.88,
        })
      )
      m.rotation.x = -Math.PI / 2
      m.visible = false
      scene.add(m)
      oilSplatters.push(m)
    }

    const leaveOilSplatter = (x: number, z: number, scale: number) => {
      const s = oilSplatters[oilIdx % oilSplatters.length]
      oilIdx++
      s.position.set(
        x + (Math.random() - 0.5) * 0.42,
        FLOOR_SURFACE_Y + 0.002,
        z + (Math.random() - 0.5) * 0.42
      )
      s.scale.setScalar(scale * (0.7 + Math.random() * 1.2))
      s.visible = true
    }

    const spawnMechSparks = (
      worldHitPos: THREE.Vector3,
      impulseDir: THREE.Vector3,
      severity: 'light' | 'heavy' | 'crushing' | 'blocked'
    ) => {
      const count =
        severity === 'crushing' ? 54 : severity === 'heavy' ? 30 : severity === 'blocked' ? 22 : 14
      for (let i = 0; i < count; i++) {
        const isHotSpark = i % 4 !== 0
        const mesh = new THREE.Mesh(sparkGeo, isHotSpark ? hotSparkMat : arcSparkMat)
        mesh.position.copy(worldHitPos)

        const spread = severity === 'crushing' ? 6.4 : 4.2
        const vel = impulseDir
          .clone()
          .multiplyScalar((severity === 'crushing' ? 7.2 : 4.6) + Math.random() * 3.0)
          .add(
            new THREE.Vector3(
              (Math.random() - 0.5) * spread,
              1.1 + Math.random() * 3.2,
              (Math.random() - 0.5) * spread
            )
          )

        scene.add(mesh)
        sparks.push({
          mesh,
          vel,
          life: 0.28 + Math.random() * 0.24,
          isHotSpark,
        })
      }

      if (severity === 'heavy' || severity === 'crushing') {
        leaveOilSplatter(worldHitPos.x, worldHitPos.z, severity === 'crushing' ? 1.8 : 1.0)
      }
    }

    // =========================================================
    // MAIN SIMULATION LOOP
    // =========================================================
    let lastFrame = performance.now()
    let lastUiSync = 0
    let hitStopTimer = 0
    let camShake = 0
    let camPunchZoom = 0
    let impactFlashAlpha = 0
    let prevCamMode: CameraMode = cameraModeRef.current
    const prevMidPoint = new THREE.Vector3(0, FLOOR_SURFACE_Y, 0)

    const tempStrikePos = new THREE.Vector3()
    const tempTargetPos = new THREE.Vector3()
    const tempContactPos = new THREE.Vector3()
    const tempStrikeDir = new THREE.Vector3()
    const tempGuardA = new THREE.Vector3()
    const tempGuardB = new THREE.Vector3()
    const heroWorldHip = new THREE.Vector3()
    const rivalWorldHip = new THREE.Vector3()

    const animate = (now: number) => {
      if (cancelled) return
      raf = requestAnimationFrame(animate)

      const rawDt = Math.min((now - lastFrame) / 1000, 0.05)
      lastFrame = now

      if (envKeyRef.current !== appliedEnvKey) {
        appliedEnvKey = envKeyRef.current
        applyEnvironment(appliedEnvKey)
      }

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

      if (impactFlashAlpha > 0.002) {
        impactFlashAlpha *= Math.pow(0.0005, rawDt)
        if (impactFlashRef.current) {
          impactFlashRef.current.style.opacity = String(impactFlashAlpha)
        }
      } else if (impactFlashAlpha > 0) {
        impactFlashAlpha = 0
        if (impactFlashRef.current) impactFlashRef.current.style.opacity = '0'
      }

      let simDt = 0
      if (hitStopTimer > 0) {
        hitStopTimer -= rawDt
      } else if (playingRef.current) {
        simDt = rawDt * speedRef.current
        timeRef.current += simDt
        if (timeRef.current >= INTRO_DURATION) {
          phaseTime += simDt
        }
        if (timeRef.current >= TOTAL_DURATION) {
          timeRef.current = 0
          resetBout()
        }
      }

      const t = timeRef.current
      const isIntro = t < INTRO_DURATION
      const isStory = storyModeRef.current

      // Update welding sparks
      for (let i = sparks.length - 1; i >= 0; i--) {
        const sp = sparks[i]
        sp.life -= rawDt
        sp.vel.y -= 14.0 * rawDt
        sp.mesh.position.addScaledVector(sp.vel, rawDt)
        sp.mesh.lookAt(
          sp.mesh.position.x + sp.vel.x,
          sp.mesh.position.y + sp.vel.y,
          sp.mesh.position.z + sp.vel.z
        )

        if (sp.mesh.position.y <= FLOOR_SURFACE_Y + 0.008) {
          sp.mesh.position.y = FLOOR_SURFACE_Y + 0.008
          sp.vel.y = Math.abs(sp.vel.y) * 0.45
          sp.vel.x *= 0.72
          sp.vel.z *= 0.72
        }

        if (sp.life <= 0) {
          scene.remove(sp.mesh)
          sparks.splice(i, 1)
        }
      }

      // Update spinning armor shards
      for (let i = armorShards.length - 1; i >= 0; i--) {
        const sh = armorShards[i]
        sh.life -= rawDt
        sh.vel.y -= 15.2 * rawDt
        sh.mesh.position.addScaledVector(sh.vel, rawDt)
        sh.mesh.rotation.x += sh.rotVel.x * rawDt
        sh.mesh.rotation.y += sh.rotVel.y * rawDt
        sh.mesh.rotation.z += sh.rotVel.z * rawDt

        if (sh.mesh.position.y <= FLOOR_SURFACE_Y + 0.02) {
          sh.mesh.position.y = FLOOR_SURFACE_Y + 0.02
          sh.vel.y = Math.abs(sh.vel.y) * 0.38
          sh.vel.x *= 0.65
          sh.vel.z *= 0.65
          sh.rotVel.multiplyScalar(0.6)
        }

        if (sh.life <= 0) {
          scene.remove(sh.mesh)
          armorShards.splice(i, 1)
        }
      }

      const beat = activeExchange
      const attacker: BoxerRig = beat.attackerSide === 'hero' ? hero : rival
      const defender: BoxerRig = beat.attackerSide === 'hero' ? rival : hero
      const attackerDamage: FighterDamageState =
        beat.attackerSide === 'hero' ? heroDamage : rivalDamage
      const defenderDamage: FighterDamageState =
        beat.attackerSide === 'hero' ? rivalDamage : heroDamage
      const attackerPin = beat.attackerSide === 'hero' ? heroPin : rivalPin
      const defenderPin = beat.attackerSide === 'hero' ? rivalPin : heroPin
      const targetMarker =
        beat.targetPart === 'body' ? defender.bodyTarget : defender.chinTarget

      const blendRate = 1 - Math.exp(-34 * Math.max(simDt, 0.008))
      const fatigue = Math.min(
        1,
        Math.max(0, t - INTRO_DURATION) / Math.max(1, TOTAL_DURATION - INTRO_DURATION)
      )

      const sepDx = rivalPin.worldPos.x - heroPin.worldPos.x
      const sepDz = rivalPin.worldPos.z - heroPin.worldPos.z
      const fighterDist = Math.hypot(sepDx, sepDz)
      const heroToRivalYaw = Math.atan2(sepDx, sepDz)
      const rivalToHeroYaw = Math.atan2(-sepDx, -sepDz)

      const attackerYaw = beat.attackerSide === 'hero' ? heroToRivalYaw : rivalToHeroYaw
      const defenderYaw = beat.attackerSide === 'hero' ? rivalToHeroYaw : heroToRivalYaw

      let isDefenderDown = false

      if (isIntro) {
        const heroFoot = applyBoxerPose(hero, t, 'idle_guard', blendRate, undefined, undefined, {
          stanceSign: 1,
        })
        preventArmOverlap(hero)
        pinStanceFootAndGround(
          hero,
          heroFoot,
          heroPin,
          FLOOR_SURFACE_Y,
          RING_WALK_LIMIT,
          heroToRivalYaw,
          0.18
        )

        const rivalFoot = applyBoxerPose(rival, t, 'idle_guard', blendRate, undefined, undefined, {
          stanceSign: -1,
        })
        preventArmOverlap(rival)
        pinStanceFootAndGround(
          rival,
          rivalFoot,
          rivalPin,
          FLOOR_SURFACE_Y,
          RING_WALK_LIMIT,
          rivalToHeroYaw,
          0.18
        )
      } else if (fightPhase === 'footwork') {
        const invDist = fighterDist > 0.001 ? 1 / fighterDist : 1
        const dirX = sepDx * invDist
        const dirZ = sepDz * invDist
        const perpX = -dirZ * circleDir
        const perpZ = dirX * circleDir

        const orbitSpeed = 2.4 * simDt
        const closeSpeed = (fighterDist > 1.04 ? 2.6 : fighterDist < 0.86 ? -1.4 : 0.2) * simDt

        attackerPin.worldPos.x +=
          perpX * orbitSpeed + (beat.attackerSide === 'hero' ? dirX : -dirX) * closeSpeed
        attackerPin.worldPos.z +=
          perpZ * orbitSpeed + (beat.attackerSide === 'hero' ? dirZ : -dirZ) * closeSpeed
        attackerPin.hasLockedFoot = false

        defenderPin.worldPos.x += perpX * orbitSpeed * 1.05
        defenderPin.worldPos.z += perpZ * orbitSpeed * 1.05
        defenderPin.hasLockedFoot = false

        const atkMove: AnimState =
          fighterDist > 1.14
            ? 'walk_natural'
            : circleDir === 1
              ? 'strafe_left'
              : 'strafe_right'
        const defMove: AnimState =
          fighterDist > 1.35
            ? 'walk_natural'
            : circleDir === 1
              ? 'strafe_right'
              : 'strafe_left'

        const defDynamics: BoxerPoseDynamics = {
          staggerProgress: defenderDamage.staggerTimer / STAGGER_DURATION,
          staggerSide: defenderDamage.staggerSide,
          fatigue,
          stanceSign: beat.attackerSide === 'hero' ? -1 : 1,
        }
        const defFoot = applyBoxerPose(
          defender,
          t,
          defMove,
          blendRate,
          undefined,
          undefined,
          defDynamics
        )
        preventArmOverlap(defender)
        pinStanceFootAndGround(
          defender,
          defFoot,
          defenderPin,
          FLOOR_SURFACE_Y,
          RING_WALK_LIMIT,
          defenderYaw,
          0.2
        )

        const atkDynamics: BoxerPoseDynamics = {
          staggerProgress: attackerDamage.staggerTimer / STAGGER_DURATION,
          staggerSide: attackerDamage.staggerSide,
          fatigue,
          stanceSign: beat.attackerSide === 'hero' ? 1 : -1,
        }
        const atkFoot = applyBoxerPose(
          attacker,
          t,
          atkMove,
          blendRate,
          undefined,
          undefined,
          atkDynamics
        )
        preventArmOverlap(attacker)
        pinStanceFootAndGround(
          attacker,
          atkFoot,
          attackerPin,
          FLOOR_SURFACE_Y,
          RING_WALK_LIMIT,
          attackerYaw,
          0.2
        )

        const inPocket = fighterDist >= 0.84 && fighterDist <= 1.1
        if ((phaseTime >= footworkDuration && inPocket) || phaseTime >= 0.95) {
          fightPhase = 'exchange'
          phaseTime = 0
        }
      } else {
        const kdStart = beat.hitWaves[beat.hitWaves.length - 1].time + 0.05
        isDefenderDown = Boolean(beat.isKnockdown && phaseTime >= kdStart)

        if (!isDefenderDown) {
          const defDynamics: BoxerPoseDynamics = {
            staggerProgress: defenderDamage.staggerTimer / STAGGER_DURATION,
            staggerSide: defenderDamage.staggerSide,
            fatigue,
            stanceSign: beat.attackerSide === 'hero' ? -1 : 1,
            animDuration: beat.animDuration,
          }
          const defFoot = applyBoxerPose(
            defender,
            phaseTime,
            beat.defenderMove,
            blendRate,
            undefined,
            undefined,
            defDynamics
          )
          preventArmOverlap(defender)
          pinStanceFootAndGround(
            defender,
            defFoot,
            defenderPin,
            FLOOR_SURFACE_Y,
            RING_WALK_LIMIT,
            defenderYaw,
            0.2
          )
        } else {
          defender.root.position.set(
            defenderPin.worldPos.x,
            FLOOR_SURFACE_Y,
            defenderPin.worldPos.z
          )
          defender.root.rotation.set(0, defenderYaw, 0)
          const downElapsed = phaseTime - kdStart
          const fallDuration = 0.28
          if (downElapsed < fallDuration) {
            applyKnockdownFallPose(defender, downElapsed / fallDuration)
          } else {
            const standProgress = Math.min(
              1,
              (downElapsed - fallDuration) / Math.max(0.01, beat.duration - kdStart - fallDuration)
            )
            applyTechnicalStandUpPose(defender, standProgress)
          }
          enforceFloorContact(defender, FLOOR_SURFACE_Y, true)
          defenderPin.hasLockedFoot = false
        }

        defender.root.updateMatrixWorld(true)
        targetMarker.getWorldPosition(tempTargetPos)

        if (phaseTime < 0.14 && fighterDist > 0.9) {
          const stepRate = 1.8 * simDt
          const invDist = fighterDist > 0.001 ? 1 / fighterDist : 1
          const fwdX = (beat.attackerSide === 'hero' ? sepDx : -sepDx) * invDist
          const fwdZ = (beat.attackerSide === 'hero' ? sepDz : -sepDz) * invDist
          attackerPin.worldPos.x += fwdX * stepRate
          attackerPin.worldPos.z += fwdZ * stepRate
          attackerPin.hasLockedFoot = false
        }

        const attackerFinishedKO = Boolean(beat.isKnockdown && phaseTime >= beat.animDuration)
        const atkMove: AnimState = attackerFinishedKO ? 'idle_guard' : beat.attackerMove
        const atkTime = attackerFinishedKO ? t : phaseTime
        const atkTarget = attackerFinishedKO ? undefined : tempTargetPos
        const atkDynamics: BoxerPoseDynamics = {
          staggerProgress: attackerDamage.staggerTimer / STAGGER_DURATION,
          staggerSide: attackerDamage.staggerSide,
          fatigue,
          stanceSign: beat.attackerSide === 'hero' ? 1 : -1,
          animDuration: beat.animDuration,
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
        preventArmOverlap(attacker)
        pinStanceFootAndGround(
          attacker,
          atkFoot,
          attackerPin,
          FLOOR_SURFACE_Y,
          RING_WALK_LIMIT,
          attackerYaw,
          0.2
        )

        const isEvaded =
          beat.defenseOutcome === 'rolled' || beat.defenseOutcome === 'slipped_counter'

        if (!isDefenderDown && !isEvaded) {
          let totalHit = 0
          let activeWaveIdx = 0
          let maxSeverity: 'light' | 'heavy' | 'crushing' = 'light'

          for (let idx = 0; idx < beat.hitWaves.length; idx++) {
            const hw = beat.hitWaves[idx]
            const w = whiplashCurve(phaseTime / beat.animDuration, hw.time / beat.animDuration)
            if (w > totalHit) {
              totalHit = w
              activeWaveIdx = idx
              maxSeverity = hw.severity
            }
          }

          if (totalHit > 0.001) {
            const blockScale = beat.defenseOutcome === 'blocked' ? 0.25 : 1.0
            const knock =
              (maxSeverity === 'crushing' ? 0.19 : maxSeverity === 'heavy' ? 0.13 : 0.07) *
              blockScale
            defender.hips.position.z -= totalHit * knock
            defender.hips.rotation.z +=
              totalHit * (activeWaveIdx === 0 ? -0.18 : 0.2) * blockScale
            defender.chest.rotation.x -=
              totalHit * (maxSeverity === 'crushing' ? 0.52 : 0.32) * blockScale
            defender.neck.rotation.x -=
              totalHit * (maxSeverity === 'crushing' ? 0.8 : 0.46) * blockScale
            defender.neck.rotation.y +=
              totalHit * (activeWaveIdx === 0 ? -0.58 : 0.62) * blockScale
          }
        }

        // Real 3D Hitbox / Hurtbox Contact Detection
        attacker.root.updateMatrixWorld(true)
        defender.root.updateMatrixWorld(true)

        for (let idx = 0; idx < beat.hitWaves.length; idx++) {
          const hw = beat.hitWaves[idx]
          const waveKey = `${globalBeatCount}_${idx}`
          if (triggeredWavesRef.current.has(waveKey) || !playingRef.current) continue

          const windowStart = Math.max(0, hw.time - 0.06)
          const windowEnd = hw.time + 0.14
          if (phaseTime < windowStart || phaseTime > windowEnd) continue

          const strikeLimb = hw.limb === 'left' ? attacker.leftFist : attacker.rightFist
          strikeLimb.getWorldPosition(tempStrikePos)

          const isBodyShot =
            beat.targetPart === 'body' ||
            (beat.attackerMove === 'combo_body_head' && idx === 2)
          const activeTargetMarker = isBodyShot ? defender.bodyTarget : defender.chinTarget
          activeTargetMarker.getWorldPosition(tempTargetPos)

          defender.leftFist.getWorldPosition(tempGuardA)
          defender.rightFist.getWorldPosition(tempGuardB)
          const distToGuard = Math.min(
            tempStrikePos.distanceTo(tempGuardA),
            tempStrikePos.distanceTo(tempGuardB)
          )
          const distToHurtbox = tempStrikePos.distanceTo(tempTargetPos)

          const hurtboxRadius = isBodyShot ? 0.29 : 0.25
          const guardRadius = beat.defenderMove === 'high_guard_block' ? 0.25 : 0.16

          const hitGuard = !isEvaded && distToGuard <= guardRadius && distToGuard < distToHurtbox
          const hitClean = !isEvaded && distToHurtbox <= hurtboxRadius

          if (!hitGuard && !hitClean) continue

          triggeredWavesRef.current.add(waveKey)
          tempContactPos.copy(tempStrikePos).lerp(tempTargetPos, 0.5)

          hero.hips.getWorldPosition(heroWorldHip)
          rival.hips.getWorldPosition(rivalWorldHip)
          tempStrikeDir.copy(rivalWorldHip).sub(heroWorldHip)
          if (attacker === rival) tempStrikeDir.negate()
          tempStrikeDir.normalize()
          tempStrikeDir.y = 0.28

          const isBlocked = hitGuard && !hitClean

          const knockDist = isBlocked
            ? 0.14
            : hw.severity === 'crushing'
              ? 0.6
              : hw.severity === 'heavy'
                ? 0.32
                : 0.12
          defenderPin.worldPos.x += tempStrikeDir.x * knockDist
          defenderPin.worldPos.z += tempStrikeDir.z * knockDist
          defenderPin.hasLockedFoot = false

          const dmgMult = isBlocked ? 0.2 : 1.0
          const dmgGain =
            (hw.severity === 'crushing' ? 0.28 : hw.severity === 'heavy' ? 0.16 : 0.07) *
            dmgMult
          if (!isBodyShot) {
            defenderDamage.headDamage = Math.min(1, defenderDamage.headDamage + dmgGain)
          } else {
            defenderDamage.bodyDamage = Math.min(1, defenderDamage.bodyDamage + dmgGain * 1.2)
          }

          if (isStory && beat.attackerSide === 'hero' && !isBlocked && hw.severity !== 'light') {
            setStorySubtitle(STORY_LINES[storyLineIdx % STORY_LINES.length])
            storyLineIdx++
          }

          if (!isBlocked && !beat.isKnockdown && !isBodyShot) {
            if (hw.severity === 'crushing' || (hw.severity === 'heavy' && Math.random() < 0.55)) {
              defenderDamage.staggerTimer = STAGGER_DURATION
              defenderDamage.staggerSide = defenderDamage.staggerSide === 1 ? -1 : 1
            }
            if (hw.severity === 'crushing' && Math.random() < 0.72) {
              spawnArmorShard(tempContactPos, tempStrikeDir)
            }
          }

          if (!isBlocked) {
            spawnMechSparks(tempContactPos, tempStrikeDir, hw.severity)
            playMechImpact(hw.severity)
            camShake =
              hw.severity === 'crushing' ? 0.24 : hw.severity === 'heavy' ? 0.12 : 0.05
            camPunchZoom = hw.severity === 'crushing' ? 6.8 : 3.0
            if (hw.severity === 'crushing') {
              hitStopTimer = 0.028
              impactFlashAlpha = 0.38
            }
          } else {
            // Metal-on-metal block still throws welding sparks!
            spawnMechSparks(tempContactPos, tempStrikeDir, 'blocked')
            playMechImpact('blocked')
            camShake = 0.05
          }
        }

        const slamKey = `${globalBeatCount}_slam`
        if (
          beat.isKnockdown &&
          phaseTime >= kdStart + 0.26 &&
          !triggeredWavesRef.current.has(slamKey) &&
          playingRef.current
        ) {
          triggeredWavesRef.current.add(slamKey)
          playMechImpact('mat_slam')
          camShake = 0.15
        }

        // End of exchange
        if (phaseTime >= beat.duration) {
          if (beat.isKnockdown) {
            defenderPin.worldPos.set(
              defender.root.position.x,
              FLOOR_SURFACE_Y,
              defender.root.position.z
            )
            defenderPin.hasLockedFoot = false
            defenderPin.plantedFoot = 'none'
            defenderDamage.headDamage = 0.45
            defenderDamage.staggerTimer = 0
            beatsSinceLastKD = 0
            totalKnockdowns++
          } else {
            beatsSinceLastKD++
          }

          globalBeatCount++
          const canKD = totalKnockdowns < MAX_KNOCKDOWNS_PER_BOUT && beatsSinceLastKD >= 24

          const shouldInstantCounter =
            (beat.defenseOutcome === 'slipped_counter' || beat.defenseOutcome === 'rolled') &&
            Math.random() < (isStory ? 0.92 : 0.8)

          if (shouldInstantCounter) {
            const nextAttacker = beat.attackerSide === 'hero' ? 'rival' : 'hero'
            const nextDefDmg = nextAttacker === 'hero' ? rivalDamage : heroDamage
            activeExchange = pickNextExchange(nextAttacker, nextDefDmg, true, isStory, canKD)
            fightPhase = 'exchange'
            phaseTime = 0
          } else {
            const nextAttacker: 'hero' | 'rival' = isStory
              ? Math.random() < 0.66
                ? 'hero'
                : 'rival'
              : heroDamage.staggerTimer > 0 && Math.random() < 0.75
                ? 'rival'
                : rivalDamage.staggerTimer > 0 && Math.random() < 0.75
                  ? 'hero'
                  : Math.random() < 0.52
                    ? beat.attackerSide === 'hero'
                      ? 'rival'
                      : 'hero'
                    : beat.attackerSide

            const nextDefDmg = nextAttacker === 'hero' ? rivalDamage : heroDamage
            activeExchange = pickNextExchange(nextAttacker, nextDefDmg, false, isStory, canKD)

            const chainImmediately =
              !beat.isKnockdown &&
              (nextDefDmg.staggerTimer > 0 || Math.random() < (isStory ? 0.68 : 0.52))

            if (chainImmediately) {
              fightPhase = 'exchange'
              phaseTime = 0
            } else {
              circleDir = Math.random() < 0.5 ? 1 : -1
              footworkDuration = isStory ? 0.14 + Math.random() * 0.16 : 0.18 + Math.random() * 0.22
              fightPhase = 'footwork'
              phaseTime = 0
            }
          }
        }
      }

      applyMechScorchDamage(heroMats, heroBaseHeadColors, heroBaseBodyColors, heroDamage)
      applyMechScorchDamage(rivalMats, rivalBaseHeadColors, rivalBaseBodyColors, rivalDamage)

      // Anti-clipping separation
      hero.root.updateMatrixWorld(true)
      rival.root.updateMatrixWorld(true)
      hero.hips.getWorldPosition(heroWorldHip)
      rival.hips.getWorldPosition(rivalWorldHip)

      const hdx = rivalWorldHip.x - heroWorldHip.x
      const hdz = rivalWorldHip.z - heroWorldHip.z
      const hipDist = Math.hypot(hdx, hdz)
      const minHipDist = isDefenderDown ? 1.28 : 0.86
      if (hipDist < minHipDist && hipDist > 0.001) {
        const push = (minHipDist - hipDist) * 0.52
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

      const midPoint = hero.root.position.clone().add(rival.root.position).multiplyScalar(0.5)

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
            .addScaledVector(dir, -1.25)
            .addScaledVector(right, 0.58 + swayX)
            .setY(FLOOR_SURFACE_Y + 1.42 + swayY)
          camera.lookAt(rival.root.position.x, FLOOR_SURFACE_Y + 1.15, rival.root.position.z)
        } else if (activeMode === 'rival_low') {
          const dir = hero.root.position.clone().sub(rival.root.position).normalize()
          const right = new THREE.Vector3(-dir.z, 0, dir.x)
          camera.fov = 40 - camPunchZoom
          camera.position
            .copy(rival.root.position)
            .addScaledVector(dir, -0.85)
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
              midPoint.x + Math.cos(kdAngle) * 2.6 + swayX,
              FLOOR_SURFACE_Y + 0.9 + swayY,
              midPoint.z + Math.sin(kdAngle) * 2.6
            )
            camera.lookAt(midPoint.x, FLOOR_SURFACE_Y + 0.65, midPoint.z)
          } else if (camCut === 0) {
            const a = ringAngle + 1.15
            camera.fov = 38 - camPunchZoom
            camera.position.set(
              midPoint.x + Math.cos(a) * 2.45 + swayX,
              FLOOR_SURFACE_Y + 1.0 + swayY,
              midPoint.z + Math.sin(a) * 2.45
            )
            camera.lookAt(midPoint.x, FLOOR_SURFACE_Y + 1.18, midPoint.z)
          } else if (camCut === 1) {
            const dir = rival.root.position.clone().sub(hero.root.position).normalize()
            const right = new THREE.Vector3(-dir.z, 0, dir.x)
            camera.fov = 35 - camPunchZoom
            camera.position
              .copy(hero.root.position)
              .addScaledVector(dir, -1.2)
              .addScaledVector(right, 0.56 + swayX)
              .setY(FLOOR_SURFACE_Y + 1.38 + swayY)
            camera.lookAt(rival.root.position.x, FLOOR_SURFACE_Y + 1.25, rival.root.position.z)
          } else {
            const orbit = ringAngle - 1.2
            camera.fov = 42 - camPunchZoom
            camera.position.set(
              midPoint.x + Math.cos(orbit) * 2.55 + swayX,
              FLOOR_SURFACE_Y + 1.22 + Math.sin(t * 3.4) * 0.12,
              midPoint.z + Math.sin(orbit) * 2.55
            )
            camera.lookAt(midPoint.x, FLOOR_SURFACE_Y + 1.12, midPoint.z)
          }
        }

        if (camShake > 0.001) {
          camera.position.x += (Math.random() - 0.5) * camShake * 2.4
          camera.position.y += (Math.random() - 0.5) * camShake * 2.4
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
        if (isIntro) {
          setComboLabel(isStory ? 'SETTLING SCORES · LOCKED IN' : 'MECHS ONLINE')
        } else {
          const statusPrefix = defenderDamage.staggerTimer > 0 ? 'SYSTEM STAGGER · ' : ''
          setComboLabel(
            fightPhase === 'footwork'
              ? `${statusPrefix}THRUSTERS · CLOSING RANGE`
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

      {/* Amber/Orange Spark Impact Edge Flash */}
      <div
        ref={impactFlashRef}
        style={{
          position: 'absolute',
          inset: 0,
          background:
            'radial-gradient(circle at center, transparent 42%, rgba(234, 88, 12, 0.72) 100%)',
          opacity: 0,
          pointerEvents: 'none',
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

      {/* SETTLING SCORES — Cinematic Story Subtitles (stays visible when HUD is hidden) */}
      {storyMode && storySubtitle && (
        <div
          style={{
            position: 'absolute',
            bottom: hudHidden ? '9vh' : '15.5vh',
            left: '50%',
            transform: 'translateX(-50%)',
            maxWidth: '82vw',
            textAlign: 'center',
            pointerEvents: 'none',
            zIndex: 20,
          }}
        >
          <div
            style={{
              display: 'inline-block',
              background: 'rgba(0, 0, 0, 0.78)',
              borderLeft: '4px solid #f97316',
              padding: '10px 22px',
              borderRadius: 6,
              color: '#fef08a',
              fontSize: 'clamp(18px, 2.6vw, 30px)',
              fontWeight: 900,
              letterSpacing: '0.04em',
              textTransform: 'uppercase',
              textShadow: '0 2px 10px rgba(0,0,0,0.95)',
            }}
          >
            “{storySubtitle}”
          </div>
        </div>
      )}

      {/* Director HUD */}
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
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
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

              {/* Environment / Time-of-Day Toggle */}
              <button
                onClick={cycleEnvironment}
                title="Cycle Arena Environment / Time of Day (Key: E)"
                style={{
                  background: '#1e293b',
                  color: '#38bdf8',
                  border: '1px solid #0284c7',
                  borderRadius: 8,
                  padding: '7px 12px',
                  fontSize: 12,
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                Env: {ENV_PRESETS[envKey].label} (E)
              </button>

              {/* Settling Scores Story Mode Toggle */}
              <button
                onClick={() => setStoryMode((s) => !s)}
                title="Settling Scores Story Mode: One-sided beatdown + taunt subtitles (Key: T)"
                style={{
                  background: storyMode ? '#eab308' : '#1e293b',
                  color: storyMode ? '#090d16' : '#facc15',
                  border: storyMode ? '1px solid #fef08a' : '1px solid #eab308',
                  borderRadius: 8,
                  padding: '7px 12px',
                  fontSize: 12,
                  fontWeight: 900,
                  cursor: 'pointer',
                }}
              >
                {storyMode ? 'STORY: SETTLING SCORES' : 'Story Mode (T)'}
              </button>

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
                {formatClock(currentTime)}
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
                    width: `${Math.min(100, (currentTime / TOTAL_DURATION) * 100)}%`,
                    height: '100%',
                    background: '#f97316',
                  }}
                />
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: 12, color: '#f97316', fontWeight: 800 }}>{comboLabel}</span>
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