'use client'

import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { AnimState, BoxerArchetype, BoxerRig } from '../../boxing/types'
import { attachMechMeshes, MechPalette } from '../../boxing/characters'
import { buildBoxer } from '../../boxing/buildBoxer'
import {
  createFootPinState,
  enforceFloorContact,
  FootPinState,
  pinStanceFootAndGround,
} from '../../boxing/ik'
import {
  applyBoxerPose,
  applyKnockdownFallPose,
  applyTechnicalStandUpPose,
} from '../../boxing/animations'
import { ArenaRecorder } from '../../boxing/arenaRecorder'
import {
  CAMERA_OPTIONS,
  CameraMode,
  DirectorBot,
  ENV_ORDER,
  ENV_PRESETS,
  EnvPresetKey,
  ImpactSeverity,
} from '../../boxing/directorBot'

const CANVAS_Y = 0.25
const FLOOR_SURFACE_Y = CANVAS_Y + 0.02
const ARENA_RADIUS = 4.5
const RING_WALK_LIMIT = 3.25

// =========================================================================
// 1. 100-BOT PROCEDURAL ROSTER (Full 4-Channel Weathered PBR Palettes)
// =========================================================================
type Specialty =
  | 'HEADHUNTER'
  | 'KICKBOXER'
  | 'LEG_REAPER'
  | 'GROUND_EXECUTIONER'
  | 'HEAVY_BRAWLER'
  | 'COUNTER_ASSASSIN'

interface BotProfile {
  id: string
  name: string
  specialty: Specialty
  maxHp: number
  mercy: number
  moveWeights: Partial<Record<AnimState, number>>
  archetype: BoxerArchetype
}

const PREFIXES = [
  'COBALT', 'CRIMSON', 'APEX', 'VORTEX', 'REAPER', 'TITAN', 'VIPER', 'KRAKEN',
  'IRON', 'PHANTOM', 'RAZOR', 'ONYX', 'SOLAR', 'VENOM', 'STRIKER', 'HAVOC',
  'ANVIL', 'SHOGUN', 'DRAKE', 'SPECTRE',
]

const SPECIALTIES: Specialty[] = [
  'HEADHUNTER',
  'HEAVY_BRAWLER',
  'KICKBOXER',
  'LEG_REAPER',
  'GROUND_EXECUTIONER',
  'COUNTER_ASSASSIN',
]

const PALETTES: MechPalette[] = [
  {
    armorHex: 0x3b6fa6, // Battle-worn Steel Blue
    secondaryHex: 0xdce4ee,
    chassisHex: 0x161b22,
    trimHex: 0x708094,
    glowHex: 0x38bdf8,
    glowCoreHex: 0xe0f2fe,
    hasTacticalStripes: true,
    emblemType: 'shield',
  },
  {
    armorHex: 0x8f2222, // Scuffed Battle Crimson
    secondaryHex: 0x541616,
    chassisHex: 0x141820,
    trimHex: 0x5c6675,
    glowHex: 0xf97316,
    glowCoreHex: 0xfef08a,
    hasTacticalStripes: false,
    emblemType: 'chevron',
  },
  {
    armorHex: 0x27272a, // Obsidian & Amber Gold
    secondaryHex: 0xd97706,
    chassisHex: 0x111318,
    trimHex: 0x71717a,
    glowHex: 0xfacc15,
    glowCoreHex: 0xfef9c3,
    hasTacticalStripes: true,
    emblemType: 'chevron',
  },
  {
    armorHex: 0x166534, // Tactical Jade & Steel
    secondaryHex: 0x94a3b8,
    chassisHex: 0x121816,
    trimHex: 0x64748b,
    glowHex: 0x4ade80,
    glowCoreHex: 0xdcfce7,
    hasTacticalStripes: true,
    emblemType: 'shield',
  },
  {
    armorHex: 0x581c87, // Cyber Violet & Silver
    secondaryHex: 0xe2e8f0,
    chassisHex: 0x161220,
    trimHex: 0x6b7280,
    glowHex: 0xe879f9,
    glowCoreHex: 0xfaf5ff,
    hasTacticalStripes: false,
    emblemType: 'chevron',
  },
  {
    armorHex: 0x334155, // Gunmetal & Blood Red
    secondaryHex: 0x991b1b,
    chassisHex: 0x0f172a,
    trimHex: 0x94a3b8,
    glowHex: 0xef4444,
    glowCoreHex: 0xfee2e2,
    hasTacticalStripes: true,
    emblemType: 'shield',
  },
  {
    armorHex: 0x9a3412, // Industrial Rust & Sand
    secondaryHex: 0xfdba74,
    chassisHex: 0x1c1412,
    trimHex: 0x78716c,
    glowHex: 0x38bdf8,
    glowCoreHex: 0xe0f2fe,
    hasTacticalStripes: false,
    emblemType: 'chevron',
  },
  {
    armorHex: 0x0f766e, // Carbon Teal & Chrome
    secondaryHex: 0xcbd5e1,
    chassisHex: 0x111c1c,
    trimHex: 0x64748b,
    glowHex: 0x2dd4bf,
    glowCoreHex: 0xccfbf1,
    hasTacticalStripes: true,
    emblemType: 'shield',
  },
]

function build100Bots(): BotProfile[] {
  const list: BotProfile[] = []
  let seed = 1337
  const rand = () => {
    seed = (seed * 16807) % 2147483647
    return (seed - 1) / 2147483646
  }

  for (let i = 0; i < 100; i++) {
    const spec = SPECIALTIES[i % SPECIALTIES.length]
    const isHeavy = spec === 'HEAVY_BRAWLER' || spec === 'GROUND_EXECUTIONER'
    const palette = PALETTES[i % PALETTES.length]

    const w: Partial<Record<AnimState, number>> = {
      power_jab: 1.5,
      jab_cross: 2.0,
      combo_123: 1.8,
      combo_body_head: 1.6,
      overhand_right: 1.8,
      uppercut: 1.8,
      body_hook: 1.8,
      slip_hook: 1.4,
      check_hook: 1.4,
      roundhouse_kick: 2.0,
      low_sweep: 1.6,
      gut_punch: 1.8,
    }

    if (spec === 'KICKBOXER') {
      w.roundhouse_kick = 5.5
      w.low_sweep = 3.2
    } else if (spec === 'LEG_REAPER') {
      w.low_sweep = 6.0
      w.roundhouse_kick = 3.5
    } else if (spec === 'HEAVY_BRAWLER') {
      w.overhand_right = 5.2
      w.uppercut = 4.5
      w.gut_punch = 4.2
    } else if (spec === 'HEADHUNTER') {
      w.combo_123 = 4.8
      w.jab_cross = 4.2
      w.uppercut = 4.0
    } else if (spec === 'COUNTER_ASSASSIN') {
      w.slip_hook = 4.8
      w.check_hook = 4.5
      w.uppercut = 3.8
    } else if (spec === 'GROUND_EXECUTIONER') {
      w.low_sweep = 4.5
      w.gut_punch = 4.5
      w.overhand_right = 4.0
    }

    for (const k of Object.keys(w) as AnimState[]) {
      w[k] = (w[k] ?? 1) * (0.85 + rand() * 0.35)
    }

    const codeName = `${PREFIXES[i % PREFIXES.length]}-${String(i + 1).padStart(2, '0')}`
    const torsoScale = isHeavy ? 1.12 : 1.0
    const limbThickness = isHeavy ? 1.14 : 1.0

    list.push({
      id: `bot_${i + 1}`,
      name: `${codeName} [${spec.replace('_', ' ')}]`,
      specialty: spec,
      maxHp: isHeavy ? 125 : 105,
      mercy: spec === 'GROUND_EXECUTIONER' ? 0.0 : rand() * 0.25,
      moveWeights: w,
      archetype: {
        id: `bot_${i + 1}`,
        name: codeName,
        shoulderSpan: isHeavy ? 0.29 : 0.255,
        torsoScale,
        limbThickness,
        upperArmLen: isHeavy ? 0.28 : 0.27,
        forearmLen: isHeavy ? 0.27 : 0.26,
        thighLen: 0.41,
        shinLen: 0.42,
        buildBody(rig) {
          attachMechMeshes(rig, palette)
        },
      },
    })
  }
  return list
}

const BOT_ROSTER = build100Bots()

// =========================================================================
// 2. BRUTAL STRIKE SPECS (Punches, Kicks, Sweeps, Gut Punch, Ground & Pound)
// =========================================================================
interface StrikeSpec {
  duration: number
  staminaCost: number
  damage: number
  hitStop: number
  target: 'head' | 'body' | 'legs'
  hand: 'left' | 'right' | 'both' | 'rightFoot'
  severity: 'light' | 'heavy' | 'crushing'
  windows: [number, number][]
  tripsOnHit?: boolean
  hitsDowned?: boolean
}

const STRIKE_SPECS: Partial<Record<AnimState, StrikeSpec>> = {
  power_jab: {
    duration: 0.34,
    staminaCost: 7,
    damage: 6,
    hitStop: 0.024,
    target: 'head',
    hand: 'left',
    severity: 'light',
    windows: [[0.14, 0.38]],
  },
  jab_cross: {
    duration: 0.5,
    staminaCost: 14,
    damage: 9,
    hitStop: 0.036,
    target: 'head',
    hand: 'both',
    severity: 'heavy',
    windows: [
      [0.1, 0.28],
      [0.36, 0.58],
    ],
  },
  combo_123: {
    duration: 0.68,
    staminaCost: 20,
    damage: 6,
    hitStop: 0.038,
    target: 'head',
    hand: 'both',
    severity: 'heavy',
    windows: [
      [0.08, 0.22],
      [0.3, 0.45],
      [0.58, 0.78],
    ],
  },
  combo_body_head: {
    duration: 0.88,
    staminaCost: 24,
    damage: 6,
    hitStop: 0.044,
    target: 'head',
    hand: 'both',
    severity: 'crushing',
    windows: [
      [0.08, 0.2],
      [0.26, 0.38],
      [0.48, 0.62],
      [0.72, 0.88],
    ],
  },
  slip_hook: {
    duration: 0.46,
    staminaCost: 13,
    damage: 13,
    hitStop: 0.044,
    target: 'head',
    hand: 'left',
    severity: 'crushing',
    windows: [[0.28, 0.54]],
  },
  check_hook: {
    duration: 0.38,
    staminaCost: 12,
    damage: 11,
    hitStop: 0.036,
    target: 'head',
    hand: 'left',
    severity: 'heavy',
    windows: [[0.22, 0.48]],
  },
  overhand_right: {
    duration: 0.48,
    staminaCost: 18,
    damage: 21,
    hitStop: 0.056,
    target: 'head',
    hand: 'right',
    severity: 'crushing',
    windows: [[0.26, 0.52]],
  },
  body_hook: {
    duration: 0.42,
    staminaCost: 13,
    damage: 13,
    hitStop: 0.04,
    target: 'body',
    hand: 'left',
    severity: 'heavy',
    windows: [[0.24, 0.48]],
  },
  gut_punch: {
    duration: 0.38,
    staminaCost: 13,
    damage: 16,
    hitStop: 0.048,
    target: 'body',
    hand: 'right',
    severity: 'crushing',
    windows: [[0.2, 0.48]],
  },
  uppercut: {
    duration: 0.42,
    staminaCost: 16,
    damage: 19,
    hitStop: 0.052,
    target: 'head',
    hand: 'right',
    severity: 'crushing',
    windows: [[0.24, 0.5]],
  },
  roundhouse_kick: {
    duration: 0.48,
    staminaCost: 18,
    damage: 24,
    hitStop: 0.062,
    target: 'head',
    hand: 'rightFoot',
    severity: 'crushing',
    windows: [[0.24, 0.54]],
  },
  low_sweep: {
    duration: 0.48,
    staminaCost: 15,
    damage: 11,
    hitStop: 0.045,
    target: 'legs',
    hand: 'rightFoot',
    severity: 'heavy',
    windows: [[0.22, 0.54]],
    tripsOnHit: true,
  },
  ground_pound: {
    duration: 0.56,
    staminaCost: 14,
    damage: 14,
    hitStop: 0.048,
    target: 'head',
    hand: 'both',
    severity: 'crushing',
    windows: [
      [0.14, 0.36],
      [0.54, 0.78],
    ],
    hitsDowned: true,
  },
}

interface FighterAgent {
  side: 'hero' | 'rival'
  profile: BotProfile
  rig: BoxerRig
  pin: FootPinState
  hp: number
  maxHp: number
  stamina: number
  maxStamina: number
  headDamage: number
  bodyDamage: number
  mode: AnimState
  actionTime: number
  actionDuration: number
  hitWindowsUsed: Set<number>
  staggerProgress: number
  staggerSide: 1 | -1
  knockdownState: 'none' | 'falling' | 'down' | 'standing'
  knockdownTimer: number
  slamPlayed: boolean
  recoilPitch: number
  recoilYaw: number
  recoilPitchVel: number
  recoilYawVel: number
  streak: number
}

interface HudSnapshot {
  boutNumber: number
  rosterRemaining: number
  roundTime: number
  statusText: string
  hero: { name: string; hp: number; maxHp: number; stamina: number; streak: number; mode: string }
  rival: { name: string; hp: number; maxHp: number; stamina: number; streak: number; mode: string }
}

const _fistL = new THREE.Vector3()
const _fistR = new THREE.Vector3()

function preventArmOverlap(rig: BoxerRig) {
  rig.root.updateMatrixWorld(true)
  rig.leftFist.getWorldPosition(_fistL)
  rig.rightFist.getWorldPosition(_fistR)
  const dist = _fistL.distanceTo(_fistR)
  if (dist < 0.24) {
    const pushOut = (0.24 - dist) * 1.45
    rig.leftShoulder.rotation.z += pushOut
    rig.rightShoulder.rotation.z -= pushOut
    rig.root.updateMatrixWorld(true)
  }
}

function pickWeighted<T>(items: [T, number][]): T {
  const total = items.reduce((s, [, w]) => s + w, 0)
  let r = Math.random() * total
  for (const [item, w] of items) {
    r -= w
    if (r <= 0) return item
  }
  return items[0][0]
}

function setFighterAction(f: FighterAgent, mode: AnimState, duration?: number) {
  const spec = STRIKE_SPECS[mode]
  f.mode = mode
  f.actionTime = 0
  f.actionDuration = duration ?? spec?.duration ?? 0.4
  f.hitWindowsUsed.clear()
  if (spec) {
    f.stamina = Math.max(0, f.stamina - spec.staminaCost)
  }
}

function decideNextAction(self: FighterAgent, opp: FighterAgent, dist: number) {
  // 0. NO MERCY: Ground-and-Pound downed opponents
  if (opp.knockdownState === 'down' || opp.knockdownState === 'falling') {
    if (opp.hp > 0 && Math.random() > self.profile.mercy) {
      if (dist > 1.05) {
        setFighterAction(self, 'walk_natural', 0.24)
      } else {
        setFighterAction(self, 'ground_pound', 0.56)
      }
      return
    }
    setFighterAction(self, 'idle_guard', 0.4)
    return
  }

  const oppSpec = STRIKE_SPECS[opp.mode]
  const oppU = opp.actionDuration > 0 ? opp.actionTime / opp.actionDuration : 1

  // 1. Reactive Defense
  if (oppSpec && oppU > 0.04 && oppU < 0.4 && dist < 1.38 && self.stamina > 10) {
    if (Math.random() < 0.45) {
      const def = pickWeighted<AnimState>([
        ['slip_hook', 2.4],
        ['high_guard_block', 2.6],
        ['roll_under', 2.0],
        ['pull_back', 2.0],
        ['parry_deflect', 2.0],
      ])
      setFighterAction(self, def, def === 'high_guard_block' ? 0.42 : undefined)
      return
    }
  }

  // 2. Low Stamina Recovery
  if (self.stamina < 16) {
    const recovery = pickWeighted<AnimState>([
      ['idle_guard', 2.5],
      ['strafe_left', 2],
      ['strafe_right', 2],
      ['high_guard_block', 2],
    ])
    setFighterAction(self, recovery, 0.45)
    return
  }

  // 3. Kick / Sweep Range (1.15m - 1.55m)
  if (dist > 1.15 && dist < 1.55 && Math.random() < 0.65) {
    const kickChoice = pickWeighted<AnimState>([
      ['roundhouse_kick', (self.profile.moveWeights.roundhouse_kick ?? 2) * 1.4],
      ['low_sweep', (self.profile.moveWeights.low_sweep ?? 1.5) * 1.3],
      ['walk_natural', 1.8],
    ])
    setFighterAction(self, kickChoice, STRIKE_SPECS[kickChoice]?.duration ?? 0.28)
    return
  }

  // 4. Close Distance
  if (dist >= 1.55) {
    setFighterAction(self, 'walk_natural', 0.3)
    return
  }

  // 5. Pocket Carnage (weighted by this bot's unique specialty)
  const pool: [AnimState, number][] = (
    Object.entries(self.profile.moveWeights) as [AnimState, number][]
  ).filter(([, w]) => w > 0)
  pool.push(['strafe_left', 0.9], ['strafe_right', 0.9])

  const chosen = pickWeighted(pool)
  setFighterAction(self, chosen, STRIKE_SPECS[chosen]?.duration ?? 0.36)
}

function resolveBodySeparation(a: FighterAgent, b: FighterAgent) {
  const isDown = a.knockdownState !== 'none' || b.knockdownState !== 'none'
  const minDist = isDown ? 0.72 : 0.84
  const dx = b.pin.worldPos.x - a.pin.worldPos.x
  const dz = b.pin.worldPos.z - a.pin.worldPos.z
  const dist = Math.hypot(dx, dz)

  if (dist < minDist && dist > 0.0001) {
    const overlap = (minDist - dist) * 0.52
    const nx = dx / dist
    const nz = dz / dist

    if (a.knockdownState === 'none') {
      a.pin.worldPos.x -= nx * overlap
      a.pin.worldPos.z -= nz * overlap
      a.pin.lockedFootWorldPos.x -= nx * overlap
      a.pin.lockedFootWorldPos.z -= nz * overlap
      a.rig.root.position.copy(a.pin.worldPos)
    }
    if (b.knockdownState === 'none') {
      b.pin.worldPos.x += nx * overlap
      b.pin.worldPos.z += nz * overlap
      b.pin.lockedFootWorldPos.x += nx * overlap
      b.pin.lockedFootWorldPos.z += nz * overlap
      b.rig.root.position.copy(b.pin.worldPos)
    }
  }
}

export default function AutonomousArenaPage() {
  const mountRef = useRef<HTMLDivElement>(null)
  const impactFlashRef = useRef<HTMLDivElement>(null)

  const [playing, setPlaying] = useState(true)
  const [hudHidden, setHudHidden] = useState(false)
  const [audioEnabled, setAudioEnabled] = useState(true)
  const [audioUnlocked, setAudioUnlocked] = useState(false)
  const [playbackSpeed, setPlaybackSpeed] = useState(1)
  const [cameraMode, setCameraMode] = useState<CameraMode>('auto')
  const [envKey, setEnvKey] = useState<EnvPresetKey>('underground')
  const [isRecording, setIsRecording] = useState(false)
  const [recSeconds, setRecSeconds] = useState(0)

  const [hud, setHud] = useState<HudSnapshot>({
    boutNumber: 1,
    rosterRemaining: 98,
    roundTime: 0,
    statusText: '100-BOT GAUNTLET — NO MERCY',
    hero: {
      name: BOT_ROSTER[0].name,
      hp: BOT_ROSTER[0].maxHp,
      maxHp: BOT_ROSTER[0].maxHp,
      stamina: 100,
      streak: 0,
      mode: 'idle_guard',
    },
    rival: {
      name: BOT_ROSTER[1].name,
      hp: BOT_ROSTER[1].maxHp,
      maxHp: BOT_ROSTER[1].maxHp,
      stamina: 100,
      streak: 0,
      mode: 'idle_guard',
    },
  })

  const playingRef = useRef(playing)
  playingRef.current = playing
  const audioEnabledRef = useRef(audioEnabled)
  audioEnabledRef.current = audioEnabled
  const speedRef = useRef(playbackSpeed)
  speedRef.current = playbackSpeed
  const cameraModeRef = useRef<CameraMode>(cameraMode)
  cameraModeRef.current = cameraMode
  const envKeyRef = useRef<EnvPresetKey>(envKey)
  envKeyRef.current = envKey
  const nextMatchRef = useRef(false)
  const recorderRef = useRef<ArenaRecorder | null>(null)

  const cycleEnvironment = () =>
    setEnvKey((prev) => ENV_ORDER[(ENV_ORDER.indexOf(prev) + 1) % ENV_ORDER.length])

  const toggleRecording = () => {
    const rec = recorderRef.current
    if (!rec) return
    if (rec.isRecording) rec.stop()
    else rec.start()
  }

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return

    let cancelled = false
    let raf = 0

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
    renderer.domElement.style.display = 'block'
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    mount.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(
      38,
      window.innerWidth / window.innerHeight,
      0.1,
      200
    )
    camera.position.set(0, 2.2, 3.8)
    scene.add(camera)

    const director = new DirectorBot({
      scene,
      camera,
      renderer,
      canvasY: CANVAS_Y,
      arenaRadius: ARENA_RADIUS,
      initialEnv: envKeyRef.current,
      onAudioUnlock: () => setAudioUnlocked(true),
      onImpactFlash: (alpha) => {
        if (impactFlashRef.current) impactFlashRef.current.style.opacity = String(alpha)
      },
    })

    const unlockGesture = () => director.ensureAudio()
    window.addEventListener('pointerdown', unlockGesture)
    window.addEventListener('keydown', unlockGesture)

    const recorder = new ArenaRecorder({
      renderer,
      camera,
      getAudioStream: director.getAudioStream,
      ensureAudio: director.ensureAudio,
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
      if (e.code === 'KeyE') {
        setEnvKey((prev) => ENV_ORDER[(ENV_ORDER.indexOf(prev) + 1) % ENV_ORDER.length])
      }
      if (e.code === 'KeyR') {
        if (recorder.isRecording) recorder.stop()
        else recorder.start()
      }
      if (e.code === 'KeyS') setPlaybackSpeed((prev) => (prev < 0.8 ? 1 : 0.25))
      if (e.code === 'Digit1') setCameraMode('auto')
      if (e.code === 'Digit2') setCameraMode('free')
      if (e.code === 'Digit3') setCameraMode('wide')
      if (e.code === 'Digit4') setCameraMode('hero_ots')
      if (e.code === 'Digit5') setCameraMode('rival_low')
      if (e.code === 'Digit6') setCameraMode('top')
    }
    window.addEventListener('keydown', onKeyDown)

    // BUILD AUTONOMOUS FIGHTERS WITH FULL PBR PALETTES
    const spawnAgent = (
      side: 'hero' | 'rival',
      profile: BotProfile,
      startX: number,
      yaw: number
    ): FighterAgent => {
      const rig = buildBoxer(scene, profile.archetype)
      director.registerFighter(rig)
      return {
        side,
        profile,
        rig,
        pin: createFootPinState(FLOOR_SURFACE_Y, startX, 0, yaw),
        hp: profile.maxHp,
        maxHp: profile.maxHp,
        stamina: 100,
        maxStamina: 100,
        headDamage: 0,
        bodyDamage: 0,
        mode: 'idle_guard',
        actionTime: 0,
        actionDuration: 0.35,
        hitWindowsUsed: new Set(),
        staggerProgress: 0,
        staggerSide: side === 'hero' ? 1 : -1,
        knockdownState: 'none',
        knockdownTimer: 0,
        slamPlayed: false,
        recoilPitch: 0,
        recoilYaw: 0,
        recoilPitchVel: 0,
        recoilYawVel: 0,
        streak: 0,
      }
    }

    let nextChallengerIdx = 2
    let hero = spawnAgent('hero', BOT_ROSTER[0], -0.95, Math.PI * 0.5)
    let rival = spawnAgent('rival', BOT_ROSTER[1], 0.95, -Math.PI * 0.5)

    let boutNumber = 1
    let roundTime = 0
    let simTime = 0
    let hitStopTimer = 0
    let slowMoTimer = 0
    let boutEndTimer = 0
    let lastLoserSide: 'hero' | 'rival' | null = null
    let clashCooldown = 0
    let cutIndex = 0
    let statusText = 'FIGHT!'
    let appliedEnvKey = envKeyRef.current

    const startNextBout = (forceSwapBoth = false) => {
      boutNumber++
      roundTime = 0
      boutEndTimer = 0
      slowMoTimer = 0
      director.reset()

      const refreshWinner = (f: FighterAgent, x: number, yaw: number) => {
        f.hp = f.maxHp
        f.stamina = f.maxStamina
        f.headDamage = 0
        f.bodyDamage = 0
        f.mode = 'idle_guard'
        f.actionTime = 0
        f.actionDuration = 0.35
        f.hitWindowsUsed.clear()
        f.staggerProgress = 0
        f.knockdownState = 'none'
        f.knockdownTimer = 0
        f.slamPlayed = false
        f.recoilPitch = f.recoilYaw = f.recoilPitchVel = f.recoilYawVel = 0
        f.pin = createFootPinState(FLOOR_SURFACE_Y, x, 0, yaw)
        director.applyDamage(f.rig, 0, 0)
      }

      if (forceSwapBoth || lastLoserSide === 'hero') {
        scene.remove(hero.rig.root)
        hero = spawnAgent(
          'hero',
          BOT_ROSTER[nextChallengerIdx++ % BOT_ROSTER.length],
          -0.95,
          Math.PI * 0.5
        )
      } else {
        refreshWinner(hero, -0.95, Math.PI * 0.5)
      }

      if (forceSwapBoth || lastLoserSide === 'rival') {
        scene.remove(rival.rig.root)
        rival = spawnAgent(
          'rival',
          BOT_ROSTER[nextChallengerIdx++ % BOT_ROSTER.length],
          0.95,
          -Math.PI * 0.5
        )
      } else {
        refreshWinner(rival, 0.95, -Math.PI * 0.5)
      }

      lastLoserSide = null
      statusText = `BOUT #${boutNumber} — NEW CHALLENGER!`
    }

    const _weaponPos = new THREE.Vector3()
    const _targetPos = new THREE.Vector3()
    const _guardA = new THREE.Vector3()
    const _guardB = new THREE.Vector3()
    const _contactPos = new THREE.Vector3()
    const _dir = new THREE.Vector3()

    const checkMidAirClash = () => {
      if (clashCooldown > 0) return
      const specA = STRIKE_SPECS[hero.mode]
      const specB = STRIKE_SPECS[rival.mode]
      if (!specA || !specB) return

      const aHands = [hero.rig.leftFist, hero.rig.rightFist]
      const bHands = [rival.rig.leftFist, rival.rig.rightFist]

      for (const ha of aHands) {
        ha.getWorldPosition(_weaponPos)
        for (const hb of bHands) {
          hb.getWorldPosition(_targetPos)
          if (_weaponPos.distanceTo(_targetPos) < 0.22) {
            clashCooldown = 0.35
            _contactPos.copy(_weaponPos).lerp(_targetPos, 0.5)
            _dir.set(0, 1, 0)
            director.onImpact({ pos: _contactPos, dir: _dir, severity: 'clash' })
            hitStopTimer = 0.035
            hero.recoilPitchVel -= 4.5
            rival.recoilPitchVel -= 4.5
            statusText = 'STEEL CLASH!'
            return
          }
        }
      }
    }

    const checkStrikeHit = (attacker: FighterAgent, defender: FighterAgent) => {
      const spec = STRIKE_SPECS[attacker.mode]
      if (!spec) return
      if (defender.knockdownState !== 'none' && !spec.hitsDowned) return

      const u = attacker.actionTime / Math.max(0.001, attacker.actionDuration)
      spec.windows.forEach(([wStart, wEnd], idx) => {
        if (attacker.hitWindowsUsed.has(idx) || u < wStart || u > wEnd) return

        const isBody = spec.target === 'body' || (attacker.mode === 'combo_body_head' && idx === 2)
        const isLegs = spec.target === 'legs'
        const targetObj = isLegs
          ? defender.rig.leftKnee
          : isBody
            ? defender.rig.bodyTarget
            : defender.rig.chinTarget
        targetObj.getWorldPosition(_targetPos)

        defender.rig.leftFist.getWorldPosition(_guardA)
        defender.rig.rightFist.getWorldPosition(_guardB)

        const weapons =
          spec.hand === 'rightFoot'
            ? [attacker.rig.rightBall]
            : spec.hand === 'left'
              ? [attacker.rig.leftFist]
              : spec.hand === 'right'
                ? [attacker.rig.rightFist]
                : [attacker.rig.leftFist, attacker.rig.rightFist]

        for (const w of weapons) {
          w.getWorldPosition(_weaponPos)
          const distToHurt = _weaponPos.distanceTo(_targetPos)
          const distToGuard = Math.min(
            _weaponPos.distanceTo(_guardA),
            _weaponPos.distanceTo(_guardB)
          )

          const hurtRadius = spec.hitsDowned ? 0.55 : isLegs ? 0.42 : isBody ? 0.32 : 0.28
          const guardRadius =
            defender.knockdownState !== 'none' || isLegs
              ? 0
              : defender.mode === 'high_guard_block'
                ? 0.26
                : 0.15

          const hitGuard = guardRadius > 0 && distToGuard <= guardRadius && distToGuard < distToHurt
          const hitClean = distToHurt <= hurtRadius
          if (!hitGuard && !hitClean) continue

          attacker.hitWindowsUsed.add(idx)

          if (
            defender.knockdownState === 'none' &&
            (defender.mode === 'roll_under' || defender.mode === 'pull_back')
          ) {
            statusText = `${defender.profile.name.split(' ')[0]} EVADES!`
            return
          }

          const blocked = hitGuard && !hitClean
          const dmg = blocked ? spec.damage * 0.22 : spec.damage
          defender.hp = Math.max(0, defender.hp - dmg)

          if (isBody || isLegs) defender.bodyDamage = Math.min(1, defender.bodyDamage + dmg / 75)
          else defender.headDamage = Math.min(1, defender.headDamage + dmg / 65)
          director.applyDamage(defender.rig, defender.headDamage, defender.bodyDamage)

          _contactPos.copy(_weaponPos).lerp(_targetPos, 0.5)
          _dir
            .set(
              defender.pin.worldPos.x - attacker.pin.worldPos.x,
              0.28,
              defender.pin.worldPos.z - attacker.pin.worldPos.z
            )
            .normalize()

          const severity: ImpactSeverity = blocked ? 'blocked' : spec.severity
          director.onImpact({
            pos: _contactPos,
            dir: _dir,
            severity,
            isBodyShot: isBody || isLegs,
          })

          hitStopTimer = blocked ? 0.02 : spec.hitStop
          cutIndex++

          if (defender.knockdownState === 'none') {
            const recoilScale = blocked ? 0.35 : spec.severity === 'crushing' ? 1.45 : 0.9
            defender.recoilPitchVel -= 10.5 * recoilScale
            defender.recoilYawVel += (Math.random() > 0.5 ? 1 : -1) * 11.5 * recoilScale

            const push = blocked ? 0.06 : spec.severity === 'crushing' ? 0.22 : 0.11
            defender.pin.worldPos.x += _dir.x * push
            defender.pin.worldPos.z += _dir.z * push
            defender.pin.lockedFootWorldPos.x += _dir.x * push
            defender.pin.lockedFootWorldPos.z += _dir.z * push
          }

          if (!blocked && spec.severity !== 'light') {
            defender.staggerProgress = 0.85
            defender.staggerSide = Math.random() > 0.5 ? 1 : -1
          }

          // KO Check
          if (defender.hp <= 0) {
            if (defender.knockdownState === 'none') {
              defender.knockdownState = 'falling'
              defender.knockdownTimer = 0
              defender.slamPlayed = false
            }
            slowMoTimer = 1.6
            attacker.streak++
            lastLoserSide = defender.side
            boutEndTimer = 3.8
            statusText = `BRUTAL KO! ${attacker.profile.name.split(' ')[0]} WINS!`
            break
          }

          // Sweep Trip OR Heavy Knockdown
          if (
            !blocked &&
            defender.knockdownState === 'none' &&
            (spec.tripsOnHit ||
              (spec.severity === 'crushing' &&
                defender.hp < defender.maxHp * 0.45 &&
                Math.random() < 0.35))
          ) {
            defender.knockdownState = 'falling'
            defender.knockdownTimer = 0
            defender.slamPlayed = false
            slowMoTimer = 0.55
            statusText = spec.tripsOnHit ? 'LEG SWEEP — DOWN!' : 'CRUSHING KNOCKDOWN!'
          }
          break
        }
      })
    }

    let lastFrame = performance.now()
    let lastHudSync = 0

    const animate = (now: number) => {
      if (cancelled) return
      raf = requestAnimationFrame(animate)

      const rawDt = Math.min((now - lastFrame) / 1000, 0.05)
      lastFrame = now

      director.setAudioEnabled(audioEnabledRef.current)
      director.setPlaybackSpeed(speedRef.current)

      if (envKeyRef.current !== appliedEnvKey) {
        appliedEnvKey = envKeyRef.current
        director.setEnvironment(appliedEnvKey)
      }

      if (nextMatchRef.current) {
        nextMatchRef.current = false
        startNextBout(true)
      }

      if (clashCooldown > 0) clashCooldown -= rawDt

      let simDt = 0
      if (hitStopTimer > 0) {
        hitStopTimer -= rawDt
      } else if (playingRef.current) {
        const timeScale = slowMoTimer > 0 ? 0.28 : 1.0
        if (slowMoTimer > 0) slowMoTimer = Math.max(0, slowMoTimer - rawDt)
        simDt = rawDt * speedRef.current * timeScale
        simTime += simDt
        roundTime += simDt

        if (boutEndTimer > 0) {
          boutEndTimer -= rawDt
          if (boutEndTimer <= 0) startNextBout(false)
        }
      }

      const dist = Math.hypot(
        rival.pin.worldPos.x - hero.pin.worldPos.x,
        rival.pin.worldPos.z - hero.pin.worldPos.z
      )

      const updateFighter = (f: FighterAgent, opp: FighterAgent) => {
        if (f.knockdownState !== 'none') {
          f.knockdownTimer += simDt
          if (f.knockdownState === 'falling') {
            const p = Math.min(1, f.knockdownTimer / 0.45)
            applyKnockdownFallPose(f.rig, p)
            enforceFloorContact(f.rig, FLOOR_SURFACE_Y, true)
            if (p >= 0.85 && !f.slamPlayed) {
              f.slamPlayed = true
              director.onMatSlam(f.rig.root.position)
            }
            if (p >= 1) {
              f.knockdownState = 'down'
              f.knockdownTimer = 0
            }
          } else if (f.knockdownState === 'down') {
            applyKnockdownFallPose(f.rig, 1)
            enforceFloorContact(f.rig, FLOOR_SURFACE_Y, true)
            if (f.hp > 0 && f.knockdownTimer > 1.4) {
              f.knockdownState = 'standing'
              f.knockdownTimer = 0
            }
          } else if (f.knockdownState === 'standing') {
            const p = Math.min(1, f.knockdownTimer / 1.25)
            applyTechnicalStandUpPose(f.rig, p)
            enforceFloorContact(f.rig, FLOOR_SURFACE_Y, true)
            if (p >= 1) {
              f.knockdownState = 'none'
              f.stamina = Math.min(f.maxStamina, f.stamina + 30)
              f.pin.hasLockedFoot = false
              setFighterAction(f, 'idle_guard', 0.3)
            }
          }
          return
        }

        if (!STRIKE_SPECS[f.mode]) {
          f.stamina = Math.min(f.maxStamina, f.stamina + 20 * simDt)
        }
        f.staggerProgress = Math.max(0, f.staggerProgress - 1.35 * simDt)

        f.actionTime += simDt
        if (boutEndTimer <= 0) {
          if (f.actionTime >= f.actionDuration) {
            decideNextAction(f, opp, dist)
          }
        } else if (f.mode !== 'idle_guard') {
          setFighterAction(f, 'idle_guard', 1.0)
        }

        if (f.mode === 'walk_natural' && dist > 0.88) {
          const nx = (opp.pin.worldPos.x - f.pin.worldPos.x) / (dist || 1)
          const nz = (opp.pin.worldPos.z - f.pin.worldPos.z) / (dist || 1)
          f.pin.worldPos.x += nx * 2.1 * simDt
          f.pin.worldPos.z += nz * 2.1 * simDt
          f.pin.hasLockedFoot = false
        }

        const spec = STRIKE_SPECS[f.mode]
        let strikeTarget: THREE.Vector3 | undefined
        if (spec) {
          const tObj = spec.target === 'body' ? opp.rig.bodyTarget : opp.rig.chinTarget
          tObj.getWorldPosition(_targetPos)
          strikeTarget = _targetPos.clone()
        }

        const clampedT = spec ? Math.min(f.actionTime, f.actionDuration * 0.995) : f.actionTime
        const blendRate = 1 - Math.exp(-32 * Math.max(simDt, 0.008))
        const stanceFoot = applyBoxerPose(f.rig, clampedT, f.mode, blendRate, undefined, strikeTarget, {
          staggerProgress: f.staggerProgress,
          staggerSide: f.staggerSide,
          fatigue: 1 - f.stamina / f.maxStamina,
          stanceSign: 1,
          animDuration: f.actionDuration,
        })
        preventArmOverlap(f.rig)

        // Damped-spring additive recoil
        const stiffness = 140
        const damping = 14
        f.recoilPitchVel += (-stiffness * f.recoilPitch - damping * f.recoilPitchVel) * simDt
        f.recoilYawVel += (-stiffness * f.recoilYaw - damping * f.recoilYawVel) * simDt
        f.recoilPitch += f.recoilPitchVel * simDt
        f.recoilYaw += f.recoilYawVel * simDt

        f.rig.chest.rotation.x += f.recoilPitch * 0.55
        f.rig.chest.rotation.y += f.recoilYaw * 0.45
        f.rig.neck.rotation.x += f.recoilPitch * 0.75
        f.rig.neck.rotation.y += f.recoilYaw * 0.85

        const desiredYaw = Math.atan2(
          opp.pin.worldPos.x - f.pin.worldPos.x,
          opp.pin.worldPos.z - f.pin.worldPos.z
        )
        pinStanceFootAndGround(
          f.rig,
          stanceFoot,
          f.pin,
          FLOOR_SURFACE_Y,
          RING_WALK_LIMIT,
          desiredYaw,
          0.18
        )
      }

      if (simDt > 0) {
        updateFighter(hero, rival)
        updateFighter(rival, hero)
        resolveBodySeparation(hero, rival)

        if (boutEndTimer <= 0) {
          hero.rig.root.updateMatrixWorld(true)
          rival.rig.root.updateMatrixWorld(true)
          checkMidAirClash()
          checkStrikeHit(hero, rival)
          checkStrikeHit(rival, hero)
        }
      }

      const isAnyDown = hero.knockdownState !== 'none' || rival.knockdownState !== 'none'

      recorder.update(rawDt, {
        beatIndex: cutIndex,
        phaseTime: hero.actionTime,
        duration: hero.actionDuration,
        isExchange: Boolean(STRIKE_SPECS[hero.mode] || STRIKE_SPECS[rival.mode]),
        isKnockdown: isAnyDown,
        attackerSide: STRIKE_SPECS[hero.mode] ? 'hero' : 'rival',
        targetPart: 'chin',
        hitWaves: [],
      })

      director.update(rawDt, simTime, {
        fighterA: hero.rig,
        fighterB: rival.rig,
        cameraMode: cameraModeRef.current,
        isDefenderDown: isAnyDown,
        cutIndex,
      })

      renderer.render(scene, camera)

      if (now - lastHudSync > 65) {
        lastHudSync = now
        setHud({
          boutNumber,
          rosterRemaining: Math.max(0, BOT_ROSTER.length - nextChallengerIdx),
          roundTime,
          statusText,
          hero: {
            name: hero.profile.name,
            hp: hero.hp,
            maxHp: hero.maxHp,
            stamina: hero.stamina,
            streak: hero.streak,
            mode: hero.mode,
          },
          rival: {
            name: rival.profile.name,
            hp: rival.hp,
            maxHp: rival.maxHp,
            stamina: rival.stamina,
            streak: rival.streak,
            mode: rival.mode,
          },
        })
      }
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
      director.dispose()
      window.removeEventListener('pointerdown', unlockGesture)
      window.removeEventListener('keydown', unlockGesture)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', onResize)
      renderer.dispose()
      mount.innerHTML = ''
    }
  }, [])

  const formatClock = (sec: number) =>
    `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`

  return (
    <div className="fixed inset-0 z-[9999] w-screen h-[100dvh] bg-black overflow-hidden font-sans select-none text-white">
      <div
        ref={mountRef}
        className="w-full h-full"
        style={{ cursor: cameraMode === 'free' ? 'grab' : 'default' }}
      />

      {/* Spark Impact Flash */}
      <div
        ref={impactFlashRef}
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at center, transparent 42%, rgba(234, 88, 12, 0.72) 100%)',
          opacity: 0,
        }}
      />

      {/* Broadcast Fight HUD */}
      {!hudHidden && (
        <>
          <div className="pointer-events-none absolute top-4 left-6 right-6 flex items-start justify-between gap-6">
            {/* Hero Bar */}
            <div className="w-2/5 max-w-md bg-black/65 backdrop-blur-md border border-sky-400/30 rounded-lg p-3">
              <div className="flex justify-between text-xs uppercase tracking-wider mb-1.5">
                <span className="font-bold text-sky-300 truncate">{hud.hero.name}</span>
                <span className="text-slate-300 shrink-0 ml-2">STREAK: {hud.hero.streak}</span>
              </div>
              <div className="w-full h-3.5 bg-slate-800 rounded overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-sky-500 to-cyan-300 transition-all duration-100"
                  style={{ width: `${(hud.hero.hp / hud.hero.maxHp) * 100}%` }}
                />
              </div>
              <div className="w-full h-1.5 bg-slate-900 rounded overflow-hidden mt-1.5">
                <div
                  className="h-full bg-amber-400 transition-all duration-75"
                  style={{ width: `${hud.hero.stamina}%` }}
                />
              </div>
              <div className="mt-1 text-[10px] uppercase tracking-widest text-slate-400">
                MOVE: {hud.hero.mode.replace(/_/g, ' ')}
              </div>
            </div>

            {/* Center Gauntlet Clock */}
            <div className="flex flex-col items-center bg-black/70 backdrop-blur-md border border-white/15 rounded-lg px-5 py-2">
              <span className="text-[10px] uppercase tracking-widest text-slate-400">
                BOUT #{hud.boutNumber} · {hud.rosterRemaining} LEFT
              </span>
              <span className="text-2xl font-mono font-bold">{formatClock(hud.roundTime)}</span>
              <span className="text-[11px] font-semibold text-amber-300 tracking-wide text-center">
                {hud.statusText}
              </span>
            </div>

            {/* Rival Bar */}
            <div className="w-2/5 max-w-md bg-black/65 backdrop-blur-md border border-orange-500/30 rounded-lg p-3">
              <div className="flex justify-between text-xs uppercase tracking-wider mb-1.5">
                <span className="text-slate-300 shrink-0 mr-2">STREAK: {hud.rival.streak}</span>
                <span className="font-bold text-orange-400 truncate">{hud.rival.name}</span>
              </div>
              <div className="w-full h-3.5 bg-slate-800 rounded overflow-hidden">
                <div
                  className="h-full bg-gradient-to-l from-red-600 to-orange-400 transition-all duration-100 ml-auto"
                  style={{ width: `${(hud.rival.hp / hud.rival.maxHp) * 100}%` }}
                />
              </div>
              <div className="w-full h-1.5 bg-slate-900 rounded overflow-hidden mt-1.5">
                <div
                  className="h-full bg-amber-400 transition-all duration-75 ml-auto"
                  style={{ width: `${hud.rival.stamina}%` }}
                />
              </div>
              <div className="mt-1 text-right text-[10px] uppercase tracking-widest text-slate-400">
                MOVE: {hud.rival.mode.replace(/_/g, ' ')}
              </div>
            </div>
          </div>

          {/* Bottom Controls + Camera Dock */}
          <div className="absolute bottom-5 left-1/2 -translate-x-1/2 flex flex-wrap items-center justify-center gap-2 bg-black/80 backdrop-blur-md border border-white/15 rounded-xl px-3 py-2 max-w-[95vw]">
            <button
              onClick={() => setPlaying((p) => !p)}
              className={`px-3 py-1 rounded-md text-xs font-bold ${
                playing ? 'bg-red-600' : 'bg-emerald-600'
              }`}
            >
              {playing ? 'Pause' : 'Play'}
            </button>
            <button
              onClick={cycleEnvironment}
              className="px-2.5 py-1 rounded-md text-xs font-bold bg-slate-800 text-sky-400 border border-sky-600/50"
            >
              Env: {ENV_PRESETS[envKey].label} (E)
            </button>
            <button
              onClick={toggleRecording}
              className={`px-2.5 py-1 rounded-md text-xs font-bold border ${
                isRecording ? 'bg-red-600 border-red-300' : 'bg-slate-900 border-red-500/60'
              }`}
            >
              {isRecording ? `Stop (${formatClock(recSeconds)})` : 'Rec 1080p (R)'}
            </button>
            <button
              onClick={() => setPlaybackSpeed((s) => (s < 0.8 ? 1 : 0.25))}
              className="px-2.5 py-1 rounded-md text-xs font-bold bg-slate-800 text-amber-300"
            >
              {playbackSpeed < 0.8 ? '0.25x' : '1.0x'} (S)
            </button>
            <button
              onClick={() => setAudioEnabled((a) => !a)}
              className="px-2.5 py-1 rounded-md text-xs font-bold bg-slate-800 text-sky-300"
            >
              {audioEnabled ? (audioUnlocked ? 'SFX On' : 'Click SFX') : 'SFX Off'}
            </button>
            <button
              onClick={() => (nextMatchRef.current = true)}
              className="px-2.5 py-1 rounded-md text-xs font-bold bg-amber-500 text-black"
            >
              Next 2 Bots
            </button>
            <div className="w-px h-4 bg-white/20 mx-1" />
            {CAMERA_OPTIONS.map((cam) => (
              <button
                key={cam.id}
                onClick={() => setCameraMode(cam.id)}
                className={`px-2 py-1 rounded-md text-xs font-bold ${
                  cameraMode === cam.id ? 'bg-red-600 text-white' : 'bg-slate-800 text-slate-300'
                }`}
              >
                [{cam.keyHint}] {cam.label}
              </button>
            ))}
            <button
              onClick={() => setHudHidden(true)}
              className="px-2.5 py-1 rounded-md text-xs font-bold bg-slate-200 text-black"
            >
              Hide (H)
            </button>
          </div>
        </>
      )}
    </div>
  )
}