'use client'

import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { AnimState, BoxerRig } from '../../boxing/types'
import { CHARACTERS } from '../../boxing/characters'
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

interface StrikeSpec {
  duration: number
  staminaCost: number
  damage: number
  hitStop: number
  target: 'head' | 'body'
  hand: 'left' | 'right' | 'both'
  severity: 'light' | 'heavy' | 'crushing'
  windows: [number, number][]
}

const STRIKE_SPECS: Partial<Record<AnimState, StrikeSpec>> = {
  power_jab: {
    duration: 0.34,
    staminaCost: 8,
    damage: 6,
    hitStop: 0.024,
    target: 'head',
    hand: 'left',
    severity: 'light',
    windows: [[0.14, 0.38]],
  },
  jab_cross: {
    duration: 0.5,
    staminaCost: 15,
    damage: 10,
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
    staminaCost: 22,
    damage: 9,
    hitStop: 0.04,
    target: 'head',
    hand: 'both',
    severity: 'crushing',
    windows: [
      [0.08, 0.22],
      [0.3, 0.45],
      [0.58, 0.78],
    ],
  },
  combo_body_head: {
    duration: 0.9,
    staminaCost: 26,
    damage: 10,
    hitStop: 0.048,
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
    staminaCost: 14,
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
    damage: 16,
    hitStop: 0.055,
    target: 'head',
    hand: 'right',
    severity: 'crushing',
    windows: [[0.26, 0.52]],
  },
  body_hook: {
    duration: 0.42,
    staminaCost: 14,
    damage: 12,
    hitStop: 0.04,
    target: 'body',
    hand: 'left',
    severity: 'heavy',
    windows: [[0.24, 0.48]],
  },
  uppercut: {
    duration: 0.42,
    staminaCost: 16,
    damage: 15,
    hitStop: 0.05,
    target: 'head',
    hand: 'right',
    severity: 'crushing',
    windows: [[0.24, 0.5]],
  },
}

interface FighterAgent {
  side: 'hero' | 'rival'
  rig: BoxerRig
  pin: FootPinState
  stanceSign: 1 | -1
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
  knockdownsTaken: number
  slamPlayed: boolean
  recoilPitch: number
  recoilYaw: number
  recoilPitchVel: number
  recoilYawVel: number
  wins: number
}

interface HudSnapshot {
  boutNumber: number
  roundTime: number
  statusText: string
  hero: { name: string; hp: number; maxHp: number; stamina: number; wins: number; mode: string }
  rival: { name: string; hp: number; maxHp: number; stamina: number; wins: number; mode: string }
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
  f.actionDuration = duration ?? spec?.duration ?? 0.42
  f.hitWindowsUsed.clear()
  if (spec) {
    f.stamina = Math.max(0, f.stamina - spec.staminaCost)
  }
}

function decideNextAction(self: FighterAgent, opp: FighterAgent, dist: number) {
  const isAgile = self.rig.archetype.id === 'agile'
  const oppSpec = STRIKE_SPECS[opp.mode]
  const oppU = opp.actionDuration > 0 ? opp.actionTime / opp.actionDuration : 1

  // 1. Reactive Defense
  if (oppSpec && oppU > 0.04 && oppU < 0.42 && dist < 1.32 && self.stamina > 12) {
    const reactChance = isAgile ? 0.62 : 0.44
    if (Math.random() < reactChance) {
      const choice = isAgile
        ? pickWeighted<AnimState>([
            ['slip_hook', 3],
            ['roll_under', 2.5],
            ['pull_back', 2.5],
            ['parry_deflect', 2],
            ['high_guard_block', 1.5],
          ])
        : pickWeighted<AnimState>([
            ['high_guard_block', 4],
            ['parry_deflect', 2],
            ['pull_back', 1.5],
            ['check_hook', 2],
          ])
      setFighterAction(self, choice, choice === 'high_guard_block' ? 0.44 : undefined)
      return
    }
  }

  // 2. Low Stamina Recovery
  if (self.stamina < 20) {
    const recovery = pickWeighted<AnimState>([
      ['idle_guard', 3],
      ['strafe_left', 2],
      ['strafe_right', 2],
      ['high_guard_block', 2],
    ])
    setFighterAction(self, recovery, 0.5 + Math.random() * 0.3)
    return
  }

  // 3. Close Distance
  if (dist > 1.18) {
    setFighterAction(self, 'walk_natural', 0.32 + Math.random() * 0.22)
    return
  }

  // 4. Pocket Offense / Angle-off
  const lowHpDesperation = self.hp < 30 ? 1.4 : 1.0
  const choice = isAgile
    ? pickWeighted<AnimState>([
        ['power_jab', 3.5],
        ['jab_cross', 3.5],
        ['combo_123', 3.0 * lowHpDesperation],
        ['combo_body_head', 2.2 * lowHpDesperation],
        ['slip_hook', 2.2],
        ['check_hook', 2.0],
        ['body_hook', 1.8],
        ['strafe_left', 1.4],
        ['strafe_right', 1.4],
        ['idle_guard', 0.8],
      ])
    : pickWeighted<AnimState>([
        ['overhand_right', 3.6 * lowHpDesperation],
        ['uppercut', 3.0 * lowHpDesperation],
        ['body_hook', 2.8],
        ['jab_cross', 2.5],
        ['combo_body_head', 2.2],
        ['power_jab', 1.8],
        ['high_guard_block', 1.4],
        ['strafe_left', 0.9],
        ['idle_guard', 0.8],
      ])

  setFighterAction(self, choice, STRIKE_SPECS[choice]?.duration ?? 0.36 + Math.random() * 0.2)
}

function resolveBodySeparation(a: FighterAgent, b: FighterAgent) {
  const isDown = a.knockdownState !== 'none' || b.knockdownState !== 'none'
  const minDist = isDown ? 1.24 : 0.84
  const dx = b.pin.worldPos.x - a.pin.worldPos.x
  const dz = b.pin.worldPos.z - a.pin.worldPos.z
  const dist = Math.hypot(dx, dz)

  if (dist < minDist && dist > 0.0001) {
    const overlap = (minDist - dist) * 0.52
    const nx = dx / dist
    const nz = dz / dist

    a.pin.worldPos.x -= nx * overlap
    a.pin.worldPos.z -= nz * overlap
    a.pin.lockedFootWorldPos.x -= nx * overlap
    a.pin.lockedFootWorldPos.z -= nz * overlap

    b.pin.worldPos.x += nx * overlap
    b.pin.worldPos.z += nz * overlap
    b.pin.lockedFootWorldPos.x += nx * overlap
    b.pin.lockedFootWorldPos.z += nz * overlap

    a.rig.root.position.copy(a.pin.worldPos)
    b.rig.root.position.copy(b.pin.worldPos)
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
    roundTime: 0,
    statusText: 'AUTONOMOUS COMBAT ONLINE',
    hero: { name: CHARACTERS.agile.name, hp: 100, maxHp: 100, stamina: 100, wins: 0, mode: 'idle_guard' },
    rival: { name: CHARACTERS.slugger.name, hp: 100, maxHp: 100, stamina: 100, wins: 0, mode: 'idle_guard' },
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
  const resetBoutRef = useRef(false)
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

    // PLUGGABLE DIRECTOR (Swap for DirectorHumans later)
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

    // 1080p60 SMART RECORDER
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

    // BUILD AUTONOMOUS FIGHTERS
    const makeAgent = (
      side: 'hero' | 'rival',
      archKey: 'agile' | 'slugger',
      startX: number,
      yaw: number,
      stanceSign: 1 | -1
    ): FighterAgent => {
      const rig = buildBoxer(scene, CHARACTERS[archKey])
      director.registerFighter(rig)
      return {
        side,
        rig,
        pin: createFootPinState(FLOOR_SURFACE_Y, startX, 0, yaw),
        stanceSign,
        hp: 100,
        maxHp: 100,
        stamina: 100,
        maxStamina: 100,
        headDamage: 0,
        bodyDamage: 0,
        mode: 'idle_guard',
        actionTime: 0,
        actionDuration: 0.4,
        hitWindowsUsed: new Set(),
        staggerProgress: 0,
        staggerSide: stanceSign,
        knockdownState: 'none',
        knockdownTimer: 0,
        knockdownsTaken: 0,
        slamPlayed: false,
        recoilPitch: 0,
        recoilYaw: 0,
        recoilPitchVel: 0,
        recoilYawVel: 0,
        wins: 0,
      }
    }

    const hero = makeAgent('hero', 'agile', -0.95, Math.PI * 0.5, 1)
    const rival = makeAgent('rival', 'slugger', 0.95, -Math.PI * 0.5, -1)

    let boutNumber = 1
    let roundTime = 0
    let simTime = 0
    let hitStopTimer = 0
    let slowMoTimer = 0
    let boutEndTimer = 0
    let clashCooldown = 0
    let cutIndex = 0
    let statusText = 'FIGHT!'
    let appliedEnvKey = envKeyRef.current

    const resetBout = (incrementBout = true) => {
      if (incrementBout) boutNumber++
      roundTime = 0
      boutEndTimer = 0
      slowMoTimer = 0
      statusText = `BOUT #${boutNumber} — FIGHT!`
      director.reset()

      const resetOne = (f: FighterAgent, x: number, yaw: number) => {
        f.hp = f.maxHp
        f.stamina = f.maxStamina
        f.headDamage = 0
        f.bodyDamage = 0
        f.mode = 'idle_guard'
        f.actionTime = 0
        f.actionDuration = 0.4
        f.hitWindowsUsed.clear()
        f.staggerProgress = 0
        f.knockdownState = 'none'
        f.knockdownTimer = 0
        f.knockdownsTaken = 0
        f.slamPlayed = false
        f.recoilPitch = f.recoilYaw = f.recoilPitchVel = f.recoilYawVel = 0
        f.pin = createFootPinState(FLOOR_SURFACE_Y, x, 0, yaw)
      }
      resetOne(hero, -0.95, Math.PI * 0.5)
      resetOne(rival, 0.95, -Math.PI * 0.5)
    }

    // Scratch vectors
    const _fistPos = new THREE.Vector3()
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
        ha.getWorldPosition(_fistPos)
        for (const hb of bHands) {
          hb.getWorldPosition(_targetPos)
          if (_fistPos.distanceTo(_targetPos) < 0.22) {
            clashCooldown = 0.35
            _contactPos.copy(_fistPos).lerp(_targetPos, 0.5)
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
      if (!spec || defender.knockdownState !== 'none') return

      const u = attacker.actionTime / Math.max(0.001, attacker.actionDuration)
      spec.windows.forEach(([wStart, wEnd], idx) => {
        if (attacker.hitWindowsUsed.has(idx) || u < wStart || u > wEnd) return

        const isBody = spec.target === 'body' || (attacker.mode === 'combo_body_head' && idx === 2)
        const targetObj = isBody ? defender.rig.bodyTarget : defender.rig.chinTarget
        targetObj.getWorldPosition(_targetPos)

        defender.rig.leftFist.getWorldPosition(_guardA)
        defender.rig.rightFist.getWorldPosition(_guardB)

        const hands =
          spec.hand === 'left'
            ? [attacker.rig.leftFist]
            : spec.hand === 'right'
              ? [attacker.rig.rightFist]
              : [attacker.rig.leftFist, attacker.rig.rightFist]

        for (const hand of hands) {
          hand.getWorldPosition(_fistPos)
          const distToHurt = _fistPos.distanceTo(_targetPos)
          const distToGuard = Math.min(_fistPos.distanceTo(_guardA), _fistPos.distanceTo(_guardB))

          const hurtRadius = isBody ? 0.3 : 0.27
          const guardRadius = defender.mode === 'high_guard_block' ? 0.26 : 0.16

          const hitGuard = distToGuard <= guardRadius && distToGuard < distToHurt
          const hitClean = distToHurt <= hurtRadius
          if (!hitGuard && !hitClean) continue

          attacker.hitWindowsUsed.add(idx)

          // Evade check
          if (defender.mode === 'roll_under' || defender.mode === 'pull_back') {
            statusText = `${defender.rig.archetype.id.toUpperCase()} EVADES!`
            return
          }

          const blocked = hitGuard && !hitClean
          const dmg = blocked ? spec.damage * 0.22 : spec.damage
          defender.hp = Math.max(0, defender.hp - dmg)

          if (isBody) defender.bodyDamage = Math.min(1, defender.bodyDamage + dmg / 75)
          else defender.headDamage = Math.min(1, defender.headDamage + dmg / 65)
          director.applyDamage(defender.rig, defender.headDamage, defender.bodyDamage)

          _contactPos.copy(_fistPos).lerp(_targetPos, 0.5)
          _dir
            .set(
              defender.pin.worldPos.x - attacker.pin.worldPos.x,
              0.28,
              defender.pin.worldPos.z - attacker.pin.worldPos.z
            )
            .normalize()

          const severity: ImpactSeverity = blocked ? 'blocked' : spec.severity
          director.onImpact({ pos: _contactPos, dir: _dir, severity, isBodyShot: isBody })

          hitStopTimer = blocked ? 0.02 : spec.hitStop
          cutIndex++

          // Damped-spring recoil
          const recoilScale = blocked ? 0.35 : spec.severity === 'crushing' ? 1.4 : 0.9
          defender.recoilPitchVel -= 10.5 * recoilScale
          defender.recoilYawVel += (Math.random() > 0.5 ? 1 : -1) * 11.5 * recoilScale

          // Physical pushback
          const push = blocked ? 0.06 : spec.severity === 'crushing' ? 0.22 : 0.11
          defender.pin.worldPos.x += _dir.x * push
          defender.pin.worldPos.z += _dir.z * push
          defender.pin.lockedFootWorldPos.x += _dir.x * push
          defender.pin.lockedFootWorldPos.z += _dir.z * push

          if (!blocked && spec.severity !== 'light') {
            defender.staggerProgress = 0.85
            defender.staggerSide = Math.random() > 0.5 ? 1 : -1
          }

          // Knockdown / KO
          if (defender.hp <= 0) {
            defender.knockdownState = 'falling'
            defender.knockdownTimer = 0
            defender.slamPlayed = false
            defender.knockdownsTaken++
            slowMoTimer = 1.6
            attacker.wins++
            boutEndTimer = 4.2
            statusText = `KO! ${attacker.rig.archetype.name} WINS!`
          } else if (
            !blocked &&
            spec.severity === 'crushing' &&
            defender.hp < 35 &&
            defender.knockdownsTaken === 0 &&
            Math.random() < 0.35
          ) {
            defender.knockdownState = 'falling'
            defender.knockdownTimer = 0
            defender.slamPlayed = false
            defender.knockdownsTaken++
            slowMoTimer = 0.8
            statusText = 'SYSTEM DOWN — KNOCKDOWN!'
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

      if (resetBoutRef.current) {
        resetBoutRef.current = false
        resetBout(false)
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
          if (boutEndTimer <= 0) resetBout(true)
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
            const p = Math.min(1, f.knockdownTimer / 0.5)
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
            if (f.hp > 0 && f.knockdownTimer > 1.1) {
              f.knockdownState = 'standing'
              f.knockdownTimer = 0
            }
          } else if (f.knockdownState === 'standing') {
            const p = Math.min(1, f.knockdownTimer / 1.4)
            applyTechnicalStandUpPose(f.rig, p)
            enforceFloorContact(f.rig, FLOOR_SURFACE_Y, true)
            if (p >= 1) {
              f.knockdownState = 'none'
              f.stamina = Math.min(f.maxStamina, f.stamina + 35)
              f.pin.hasLockedFoot = false
              setFighterAction(f, 'idle_guard', 0.35)
            }
          }
          return
        }

        if (!STRIKE_SPECS[f.mode]) {
          f.stamina = Math.min(f.maxStamina, f.stamina + 18 * simDt)
        }
        f.staggerProgress = Math.max(0, f.staggerProgress - 1.35 * simDt)

        f.actionTime += simDt
        if (boutEndTimer <= 0 && opp.knockdownState === 'none') {
          if (f.actionTime >= f.actionDuration) {
            decideNextAction(f, opp, dist)
          }
        } else if (f.mode !== 'idle_guard') {
          setFighterAction(f, 'idle_guard', 1.0)
        }

        // Advance forward during walk_natural
        if (f.mode === 'walk_natural' && dist > 0.95) {
          const nx = (opp.pin.worldPos.x - f.pin.worldPos.x) / (dist || 1)
          const nz = (opp.pin.worldPos.z - f.pin.worldPos.z) / (dist || 1)
          f.pin.worldPos.x += nx * 1.9 * simDt
          f.pin.worldPos.z += nz * 1.9 * simDt
          f.pin.hasLockedFoot = false
        }

        const spec = STRIKE_SPECS[f.mode]
        let strikeTarget: THREE.Vector3 | undefined
        if (spec) {
          const tObj = spec.target === 'head' ? opp.rig.chinTarget : opp.rig.bodyTarget
          tObj.getWorldPosition(_targetPos)
          strikeTarget = _targetPos.clone()
        }

        const clampedT = spec ? Math.min(f.actionTime, f.actionDuration * 0.995) : f.actionTime
        const blendRate = 1 - Math.exp(-30 * Math.max(simDt, 0.008))
        const stanceFoot = applyBoxerPose(f.rig, clampedT, f.mode, blendRate, undefined, strikeTarget, {
          staggerProgress: f.staggerProgress,
          staggerSide: f.staggerSide,
          fatigue: 1 - f.stamina / f.maxStamina,
          stanceSign: f.stanceSign,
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
        pinStanceFootAndGround(f.rig, stanceFoot, f.pin, FLOOR_SURFACE_Y, RING_WALK_LIMIT, desiredYaw, 0.16)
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
          roundTime,
          statusText,
          hero: {
            name: hero.rig.archetype.name,
            hp: hero.hp,
            maxHp: hero.maxHp,
            stamina: hero.stamina,
            wins: hero.wins,
            mode: hero.mode,
          },
          rival: {
            name: rival.rig.archetype.name,
            hp: rival.hp,
            maxHp: rival.maxHp,
            stamina: rival.stamina,
            wins: rival.wins,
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
          background: 'radial-gradient(circle at center, transparent 42%, rgba(234, 88, 12, 0.72) 100%)',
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
                <span className="font-bold text-sky-300">{hud.hero.name}</span>
                <span className="text-slate-300">WINS: {hud.hero.wins}</span>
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
                AI: {hud.hero.mode.replace(/_/g, ' ')}
              </div>
            </div>

            {/* Center Clock */}
            <div className="flex flex-col items-center bg-black/70 backdrop-blur-md border border-white/15 rounded-lg px-5 py-2">
              <span className="text-[10px] uppercase tracking-widest text-slate-400">
                BOUT #{hud.boutNumber}
              </span>
              <span className="text-2xl font-mono font-bold">{formatClock(hud.roundTime)}</span>
              <span className="text-[11px] font-semibold text-amber-300 tracking-wide">
                {hud.statusText}
              </span>
            </div>

            {/* Rival Bar */}
            <div className="w-2/5 max-w-md bg-black/65 backdrop-blur-md border border-orange-500/30 rounded-lg p-3">
              <div className="flex justify-between text-xs uppercase tracking-wider mb-1.5">
                <span className="text-slate-300">WINS: {hud.rival.wins}</span>
                <span className="font-bold text-orange-400">{hud.rival.name}</span>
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
                AI: {hud.rival.mode.replace(/_/g, ' ')}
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
                isRecording
                  ? 'bg-red-600 border-red-300'
                  : 'bg-slate-900 border-red-500/60'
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
              onClick={() => (resetBoutRef.current = true)}
              className="px-2.5 py-1 rounded-md text-xs font-bold bg-slate-800 text-slate-200"
            >
              Reset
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