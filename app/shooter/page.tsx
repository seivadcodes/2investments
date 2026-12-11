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
import {
  ActiveRagdollWorld,
  PhysicsFighter,
  PhysicsImpact,
} from '../../boxing/activeRagdoll'

const CANVAS_Y = 0.25
const FLOOR_SURFACE_Y = CANVAS_Y + 0.02
const ARENA_RADIUS = 4.5
const RING_WALK_LIMIT = 3.25

interface StrikeSpec {
  duration: number
  staminaCost: number
  baseDamage: number
  hitStop: number
  target: 'head' | 'body'
  severity: 'light' | 'heavy' | 'crushing'
}

const STRIKE_SPECS: Partial<Record<AnimState, StrikeSpec>> = {
  power_jab: {
    duration: 0.34,
    staminaCost: 8,
    baseDamage: 6,
    hitStop: 0.022,
    target: 'head',
    severity: 'light',
  },
  jab_cross: {
    duration: 0.5,
    staminaCost: 15,
    baseDamage: 9,
    hitStop: 0.032,
    target: 'head',
    severity: 'heavy',
  },
  combo_123: {
    duration: 0.68,
    staminaCost: 22,
    baseDamage: 5,
    hitStop: 0.035,
    target: 'head',
    severity: 'heavy',
  },
  combo_body_head: {
    duration: 0.9,
    staminaCost: 26,
    baseDamage: 5,
    hitStop: 0.04,
    target: 'head',
    severity: 'crushing',
  },
  slip_hook: {
    duration: 0.46,
    staminaCost: 14,
    baseDamage: 12,
    hitStop: 0.042,
    target: 'head',
    severity: 'crushing',
  },
  check_hook: {
    duration: 0.38,
    staminaCost: 12,
    baseDamage: 10,
    hitStop: 0.034,
    target: 'head',
    severity: 'heavy',
  },
  overhand_right: {
    duration: 0.48,
    staminaCost: 18,
    baseDamage: 20,
    hitStop: 0.055,
    target: 'head',
    severity: 'crushing',
  },
  body_hook: {
    duration: 0.42,
    staminaCost: 14,
    baseDamage: 13,
    hitStop: 0.038,
    target: 'body',
    severity: 'heavy',
  },
  uppercut: {
    duration: 0.42,
    staminaCost: 16,
    baseDamage: 18,
    hitStop: 0.048,
    target: 'head',
    severity: 'crushing',
  },
}

interface FighterAgent {
  side: 'hero' | 'rival'
  rig: BoxerRig
  phys: PhysicsFighter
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
  /** Per-fighter cooldown so a single physical contact doesn't fire 5 damage ticks */
  hitCooldown: number
  staggerProgress: number
  staggerSide: 1 | -1
  knockdownState: 'none' | 'falling' | 'down' | 'standing'
  knockdownTimer: number
  knockdownsTaken: number
  slamPlayed: boolean
  wins: number
}

interface HudSnapshot {
  boutNumber: number
  roundTime: number
  statusText: string
  hero: { name: string; hp: number; maxHp: number; stamina: number; wins: number; mode: string }
  rival: { name: string; hp: number; maxHp: number; stamina: number; wins: number; mode: string }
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
  if (spec) {
    f.stamina = Math.max(0, f.stamina - spec.staminaCost)
  }
}

function decideNextAction(self: FighterAgent, opp: FighterAgent, dist: number) {
  const isAgile = self.rig.archetype.id === 'agile'
  const oppSpec = STRIKE_SPECS[opp.mode]
  const oppU = opp.actionDuration > 0 ? opp.actionTime / opp.actionDuration : 1

  // 1. Reactive Defense (balanced odds)
  if (oppSpec && oppU > 0.04 && oppU < 0.42 && dist < 1.32 && self.stamina > 12) {
    const reactChance = isAgile ? 0.48 : 0.46
    if (Math.random() < reactChance) {
      const choice = isAgile
        ? pickWeighted<AnimState>([
            ['slip_hook', 2.8],
            ['roll_under', 2.2],
            ['pull_back', 2.2],
            ['parry_deflect', 2.0],
            ['high_guard_block', 1.8],
          ])
        : pickWeighted<AnimState>([
            ['high_guard_block', 3.5],
            ['parry_deflect', 2.4],
            ['check_hook', 2.4],
            ['pull_back', 1.6],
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
  if (dist > 1.16) {
    setFighterAction(self, 'walk_natural', 0.32 + Math.random() * 0.22)
    return
  }

  // 4. Pocket Offense / Angle-off
  const lowHpDesperation = self.hp < self.maxHp * 0.3 ? 1.35 : 1.0
  const choice = isAgile
    ? pickWeighted<AnimState>([
        ['power_jab', 3.5],
        ['jab_cross', 3.5],
        ['combo_123', 2.8 * lowHpDesperation],
        ['combo_body_head', 2.0 * lowHpDesperation],
        ['slip_hook', 2.2],
        ['check_hook', 2.0],
        ['body_hook', 1.8],
        ['strafe_left', 1.4],
        ['strafe_right', 1.4],
        ['idle_guard', 0.8],
      ])
    : pickWeighted<AnimState>([
        ['overhand_right', 3.6 * lowHpDesperation],
        ['uppercut', 3.2 * lowHpDesperation],
        ['body_hook', 2.8],
        ['jab_cross', 2.6],
        ['combo_body_head', 2.0],
        ['power_jab', 1.8],
        ['high_guard_block', 1.3],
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
    statusText: 'INITIALIZING PHYSICS...',
    hero: { name: CHARACTERS.agile.name, hp: 100, maxHp: 100, stamina: 100, wins: 0, mode: 'idle_guard' },
    rival: { name: CHARACTERS.slugger.name, hp: 130, maxHp: 130, stamina: 100, wins: 0, mode: 'idle_guard' },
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
    let renderer: THREE.WebGLRenderer | null = null
    let director: DirectorBot | null = null
    let recorder: ArenaRecorder | null = null
    let ragdoll: ActiveRagdollWorld | null = null
    let unlockGesture: (() => void) | null = null
    let onKeyDown: ((e: KeyboardEvent) => void) | null = null
    let onResize: (() => void) | null = null

    async function init() {
      // 1. Boot Rapier3D WebAssembly physics
      const physWorld = await ActiveRagdollWorld.create()
      if (cancelled) {
        physWorld.dispose()
        return
      }
      ragdoll = physWorld

      mount!.innerHTML = ''
      renderer = new THREE.WebGLRenderer({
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
      mount!.appendChild(renderer.domElement)

      const scene = new THREE.Scene()
      const camera = new THREE.PerspectiveCamera(
        38,
        window.innerWidth / window.innerHeight,
        0.1,
        200
      )
      camera.position.set(0, 2.2, 3.8)
      scene.add(camera)

      // 2. Pluggable Director (Swap for DirectorHumans later)
      director = new DirectorBot({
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

      unlockGesture = () => director?.ensureAudio()
      window.addEventListener('pointerdown', unlockGesture)
      window.addEventListener('keydown', unlockGesture)

      // 3. 1080p60 Smart Recorder
      recorder = new ArenaRecorder({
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

      onKeyDown = (e: KeyboardEvent) => {
        if (e.code === 'Space') {
          e.preventDefault()
          setPlaying((p) => !p)
        }
        if (e.code === 'KeyH') setHudHidden((h) => !h)
        if (e.code === 'KeyE') {
          setEnvKey((prev) => ENV_ORDER[(ENV_ORDER.indexOf(prev) + 1) % ENV_ORDER.length])
        }
        if (e.code === 'KeyR' && recorder) {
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

      // 4. Build Autonomous Active-Ragdoll Fighters
      const makeAgent = (
        side: 'hero' | 'rival',
        archKey: 'agile' | 'slugger',
        startX: number,
        yaw: number
      ): FighterAgent => {
        const isHeavy = archKey === 'slugger'
        const rig = buildBoxer(scene, CHARACTERS[archKey])
        rig.root.position.set(startX, FLOOR_SURFACE_Y, 0)
        rig.root.rotation.set(0, yaw, 0)
        rig.root.updateMatrixWorld(true)

        director!.registerFighter(rig)
        const phys = physWorld.addFighter(side, rig, isHeavy ? 1.25 : 1.0)

        return {
          side,
          rig,
          phys,
          pin: createFootPinState(FLOOR_SURFACE_Y, startX, 0, yaw),
          stanceSign: 1, // Orthodox for both so right overhands/uppercuts have full reach
          hp: isHeavy ? 130 : 100,
          maxHp: isHeavy ? 130 : 100,
          stamina: 100,
          maxStamina: 100,
          headDamage: 0,
          bodyDamage: 0,
          mode: 'idle_guard',
          actionTime: 0,
          actionDuration: 0.4,
          hitCooldown: 0,
          staggerProgress: 0,
          staggerSide: side === 'hero' ? 1 : -1,
          knockdownState: 'none',
          knockdownTimer: 0,
          knockdownsTaken: 0,
          slamPlayed: false,
          wins: 0,
        }
      }

      const hero = makeAgent('hero', 'agile', -0.95, Math.PI * 0.5)
      const rival = makeAgent('rival', 'slugger', 0.95, -Math.PI * 0.5)
      const byId: Record<string, FighterAgent> = { hero, rival }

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
        director!.reset()

        const resetOne = (f: FighterAgent, x: number, yaw: number) => {
          f.hp = f.maxHp
          f.stamina = f.maxStamina
          f.headDamage = 0
          f.bodyDamage = 0
          f.mode = 'idle_guard'
          f.actionTime = 0
          f.actionDuration = 0.4
          f.hitCooldown = 0
          f.staggerProgress = 0
          f.knockdownState = 'none'
          f.knockdownTimer = 0
          f.knockdownsTaken = 0
          f.slamPlayed = false
          f.pin = createFootPinState(FLOOR_SURFACE_Y, x, 0, yaw)
          f.rig.root.position.set(x, FLOOR_SURFACE_Y, 0)
          f.rig.root.rotation.set(0, yaw, 0)
          physWorld.resetFighter(f.phys)
        }
        resetOne(hero, -0.95, Math.PI * 0.5)
        resetOne(rival, 0.95, -Math.PI * 0.5)
      }

      const _targetPos = new THREE.Vector3()
      const _pushDir = new THREE.Vector3()

      // 5. Force-Based Physics Impact Handler (No hardcoded hitboxes!)
      const handlePhysicsImpact = (impact: PhysicsImpact) => {
        if (boutEndTimer > 0) return
        const fA = byId[impact.fighterAId]
        const fB = byId[impact.fighterBId]
        if (!fA || !fB) return
        if (fA.knockdownState !== 'none' || fB.knockdownState !== 'none') return

        const aIsFist = impact.partA === 'leftFist' || impact.partA === 'rightFist'
        const bIsFist = impact.partB === 'leftFist' || impact.partB === 'rightFist'

        // A) Metal-on-Metal Fist Clash or Physical Guard Block
        if (aIsFist && bIsFist) {
          if (clashCooldown <= 0 && impact.force > 55) {
            clashCooldown = 0.22
            director!.onImpact({ pos: impact.point, dir: impact.normal, severity: 'clash' })
            hitStopTimer = Math.max(hitStopTimer, 0.025)
            statusText = 'STEEL CLASH!'
          }
          return
        }

        // B) Determine Attacker (fist/arm) vs Defender (head/chest)
        let attacker: FighterAgent | null = null
        let defender: FighterAgent | null = null
        let hitPart: 'head' | 'chest' = 'chest'

        if (aIsFist && (impact.partB === 'head' || impact.partB === 'chest')) {
          attacker = fA
          defender = fB
          hitPart = impact.partB
        } else if (bIsFist && (impact.partA === 'head' || impact.partA === 'chest')) {
          attacker = fB
          defender = fA
          hitPart = impact.partA
        } else {
          return
        }

        const spec = STRIKE_SPECS[attacker.mode]
        if (!spec || attacker.hitCooldown > 0) return

        // Minimum force threshold so gentle incidental brushes don't register as knockouts
        if (impact.force < 55) return
        attacker.hitCooldown = 0.14

        // Scale damage by real physical contact force
        const forceMult = THREE.MathUtils.clamp(impact.force / 130, 0.55, 1.85)
        const headMult = hitPart === 'head' ? 1.25 : 0.85
        const dmg = spec.baseDamage * forceMult * headMult

        defender.hp = Math.max(0, defender.hp - dmg)
        if (hitPart === 'head') {
          defender.headDamage = Math.min(1, defender.headDamage + dmg / 65)
        } else {
          defender.bodyDamage = Math.min(1, defender.bodyDamage + dmg / 75)
        }
        director!.applyDamage(defender.rig, defender.headDamage, defender.bodyDamage)

        const severity: ImpactSeverity =
          impact.force > 175 || dmg >= 16
            ? 'crushing'
            : impact.force > 105 || dmg >= 9
              ? 'heavy'
              : 'light'

        director!.onImpact({
          pos: impact.point,
          dir: impact.normal,
          severity,
          isBodyShot: hitPart === 'chest',
        })

        hitStopTimer = Math.max(hitStopTimer, severity === 'crushing' ? spec.hitStop : 0.02)
        cutIndex++

        // Physical root pushback along attack vector
        _pushDir
          .set(
            defender.pin.worldPos.x - attacker.pin.worldPos.x,
            0,
            defender.pin.worldPos.z - attacker.pin.worldPos.z
          )
          .normalize()
        const push = severity === 'crushing' ? 0.2 : severity === 'heavy' ? 0.1 : 0.05
        defender.pin.worldPos.x += _pushDir.x * push
        defender.pin.worldPos.z += _pushDir.z * push
        defender.pin.lockedFootWorldPos.x += _pushDir.x * push
        defender.pin.lockedFootWorldPos.z += _pushDir.z * push

        if (severity !== 'light') {
          defender.staggerProgress = severity === 'crushing' ? 0.9 : 0.55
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
          severity === 'crushing' &&
          defender.hp < defender.maxHp * 0.35 &&
          defender.knockdownsTaken === 0 &&
          Math.random() < 0.38
        ) {
          defender.knockdownState = 'falling'
          defender.knockdownTimer = 0
          defender.slamPlayed = false
          defender.knockdownsTaken++
          slowMoTimer = 0.85
          statusText = 'SYSTEM DOWN — KNOCKDOWN!'
        }
      }

      let lastFrame = performance.now()
      let lastHudSync = 0

      const animate = (now: number) => {
        if (cancelled) return
        raf = requestAnimationFrame(animate)

        const rawDt = Math.min((now - lastFrame) / 1000, 0.05)
        lastFrame = now

        director!.setAudioEnabled(audioEnabledRef.current)
        director!.setPlaybackSpeed(speedRef.current)

        if (envKeyRef.current !== appliedEnvKey) {
          appliedEnvKey = envKeyRef.current
          director!.setEnvironment(appliedEnvKey)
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

        const updateKinematicTarget = (f: FighterAgent, opp: FighterAgent) => {
          if (f.hitCooldown > 0) f.hitCooldown = Math.max(0, f.hitCooldown - simDt)

          if (f.knockdownState !== 'none') {
            f.knockdownTimer += simDt
            if (f.knockdownState === 'falling') {
              const p = Math.min(1, f.knockdownTimer / 0.5)
              applyKnockdownFallPose(f.rig, p)
              enforceFloorContact(f.rig, FLOOR_SURFACE_Y, true)
              if (p >= 0.85 && !f.slamPlayed) {
                f.slamPlayed = true
                director!.onMatSlam(f.rig.root.position)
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
                physWorld.resetFighter(f.phys)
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

          if (f.mode === 'walk_natural' && dist > 0.94) {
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

          const desiredYaw = Math.atan2(
            opp.pin.worldPos.x - f.pin.worldPos.x,
            opp.pin.worldPos.z - f.pin.worldPos.z
          )
          pinStanceFootAndGround(f.rig, stanceFoot, f.pin, FLOOR_SURFACE_Y, RING_WALK_LIMIT, desiredYaw, 0.16)
        }

        if (simDt > 0) {
          // 1. Compute ghost kinematic poses & foot-pinning
          updateKinematicTarget(hero, rival)
          updateKinematicTarget(rival, hero)
          resolveBodySeparation(hero, rival)

          // 2. Drive Rapier3D motorized upper bodies toward ghost targets
          hero.phys.motorStrength =
            hero.knockdownState !== 'none' ? 0.0 : hero.staggerProgress > 0.2 ? 0.35 : 1.0
          rival.phys.motorStrength =
            rival.knockdownState !== 'none' ? 0.0 : rival.staggerProgress > 0.2 ? 0.35 : 1.0

          physWorld.syncTargetsFromRig(hero.phys)
          physWorld.syncTargetsFromRig(rival.phys)

          // 3. Step real physics & fire force-based impacts
          physWorld.step(simDt, handlePhysicsImpact)

          // 4. Write collision-resolved rotations back onto the 3D meshes
          if (hero.knockdownState === 'none') physWorld.applyPhysicsToRig(hero.phys)
          if (rival.knockdownState === 'none') physWorld.applyPhysicsToRig(rival.phys)
        }

        const isAnyDown = hero.knockdownState !== 'none' || rival.knockdownState !== 'none'

        recorder!.update(rawDt, {
          beatIndex: cutIndex,
          phaseTime: hero.actionTime,
          duration: hero.actionDuration,
          isExchange: Boolean(STRIKE_SPECS[hero.mode] || STRIKE_SPECS[rival.mode]),
          isKnockdown: isAnyDown,
          attackerSide: STRIKE_SPECS[hero.mode] ? 'hero' : 'rival',
          targetPart: 'chin',
          hitWaves: [],
        })

        director!.update(rawDt, simTime, {
          fighterA: hero.rig,
          fighterB: rival.rig,
          cameraMode: cameraModeRef.current,
          isDefenderDown: isAnyDown,
          cutIndex,
        })

        renderer!.render(scene, camera)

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

      onResize = () => {
        if (recorder?.isRecording) return
        recorder?.restoreViewportResolution()
      }
      window.addEventListener('resize', onResize)
    }

    init()

    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
      recorder?.dispose()
      recorderRef.current = null
      director?.dispose()
      ragdoll?.dispose()
      if (unlockGesture) {
        window.removeEventListener('pointerdown', unlockGesture)
        window.removeEventListener('keydown', unlockGesture)
      }
      if (onKeyDown) window.removeEventListener('keydown', onKeyDown)
      if (onResize) window.removeEventListener('resize', onResize)
      renderer?.dispose()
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