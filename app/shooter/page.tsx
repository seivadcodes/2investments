'use client'

import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { AnimState, BoxerRig } from '../../boxing/types'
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
  ColliderHit,
  resetCollisionVelocities,
  resolveCombatCollisions,
  WeaponLimb,
} from '../../boxing/collisionSolver'
import { BOT_ROSTER, BotDNA } from '../../boxing/botRoster'

const CANVAS_Y = 0.25
const FLOOR_SURFACE_Y = CANVAS_Y + 0.02
const ARENA_RADIUS = 4.5
const RING_WALK_LIMIT = 3.25

interface StrikeSpec {
  duration: number
  staminaCost: number
  baseDamage: number
  hitStop: number
  target: 'head' | 'body' | 'legs'
  weapons: WeaponLimb[]
  severity: 'light' | 'heavy' | 'crushing'
  tripsOnHit?: boolean
}

const STRIKE_SPECS: Partial<Record<AnimState, StrikeSpec>> = {
  power_jab: {
    duration: 0.34,
    staminaCost: 7,
    baseDamage: 7,
    hitStop: 0.024,
    target: 'head',
    weapons: ['leftFist'],
    severity: 'light',
  },
  jab_cross: {
    duration: 0.5,
    staminaCost: 14,
    baseDamage: 10,
    hitStop: 0.034,
    target: 'head',
    weapons: ['leftFist', 'rightFist'],
    severity: 'heavy',
  },
  combo_123: {
    duration: 0.68,
    staminaCost: 20,
    baseDamage: 8,
    hitStop: 0.036,
    target: 'head',
    weapons: ['leftFist', 'rightFist'],
    severity: 'heavy',
  },
  combo_body_head: {
    duration: 0.88,
    staminaCost: 24,
    baseDamage: 9,
    hitStop: 0.042,
    target: 'head',
    weapons: ['leftFist', 'rightFist'],
    severity: 'crushing',
  },
  slip_hook: {
    duration: 0.46,
    staminaCost: 13,
    baseDamage: 14,
    hitStop: 0.044,
    target: 'head',
    weapons: ['leftFist'],
    severity: 'crushing',
  },
  check_hook: {
    duration: 0.38,
    staminaCost: 12,
    baseDamage: 12,
    hitStop: 0.036,
    target: 'head',
    weapons: ['leftFist'],
    severity: 'heavy',
  },
  overhand_right: {
    duration: 0.48,
    staminaCost: 18,
    baseDamage: 24,
    hitStop: 0.058,
    target: 'head',
    weapons: ['rightFist'],
    severity: 'crushing',
  },
  body_hook: {
    duration: 0.42,
    staminaCost: 13,
    baseDamage: 14,
    hitStop: 0.038,
    target: 'body',
    weapons: ['leftFist'],
    severity: 'heavy',
  },
  gut_punch: {
    duration: 0.38,
    staminaCost: 13,
    baseDamage: 17,
    hitStop: 0.046,
    target: 'body',
    weapons: ['rightFist'],
    severity: 'crushing',
  },
  uppercut: {
    duration: 0.42,
    staminaCost: 16,
    baseDamage: 21,
    hitStop: 0.052,
    target: 'head',
    weapons: ['rightFist'],
    severity: 'crushing',
  },
  roundhouse_kick: {
    duration: 0.48,
    staminaCost: 18,
    baseDamage: 26,
    hitStop: 0.062,
    target: 'head',
    weapons: ['rightFoot'],
    severity: 'crushing',
  },
  low_sweep: {
    duration: 0.48,
    staminaCost: 15,
    baseDamage: 12,
    hitStop: 0.045,
    target: 'legs',
    weapons: ['rightFoot'],
    severity: 'heavy',
    tripsOnHit: true,
  },
  ground_pound: {
    duration: 0.56,
    staminaCost: 14,
    baseDamage: 16,
    hitStop: 0.05,
    target: 'head',
    weapons: ['leftFist', 'rightFist'],
    severity: 'crushing',
  },
}

interface FighterAgent {
  side: 'hero' | 'rival'
  dna: BotDNA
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
  hitCooldown: number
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
  if (spec) {
    f.stamina = Math.max(0, f.stamina - spec.staminaCost)
  }
}

function decideNextAction(self: FighterAgent, opp: FighterAgent, dist: number) {
  // 0. NO MERCY: Ground-and-Pound downed opponents
  if (opp.knockdownState === 'down' || opp.knockdownState === 'falling') {
    if (opp.hp > 0 && Math.random() > self.dna.mercy) {
      if (dist > 1.05) {
        setFighterAction(self, 'walk_natural', 0.24)
      } else {
        setFighterAction(self, 'ground_pound', 0.54)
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
    if (Math.random() < 0.44) {
      const def = pickWeighted<AnimState>([
        ['slip_hook', 2.4],
        ['high_guard_block', 2.6],
        ['roll_under', 2.0],
        ['pull_back', 2.0],
        ['parry_deflect', 2.0],
      ])
      setFighterAction(self, def, def === 'high_guard_block' ? 0.4 : undefined)
      return
    }
  }

  // 2. Low Stamina Breath
  if (self.stamina < 16) {
    const rec = pickWeighted<AnimState>([
      ['idle_guard', 2.5],
      ['strafe_left', 2],
      ['strafe_right', 2],
      ['high_guard_block', 2],
    ])
    setFighterAction(self, rec, 0.45)
    return
  }

  // 3. Kick Range (1.15m - 1.55m)
  if (dist > 1.15 && dist < 1.55 && Math.random() < 0.65) {
    const kickChoice = pickWeighted<AnimState>([
      ['roundhouse_kick', (self.dna.moveWeights.roundhouse_kick ?? 2) * 1.4],
      ['low_sweep', (self.dna.moveWeights.low_sweep ?? 1.5) * 1.3],
      ['walk_natural', 1.8],
    ])
    setFighterAction(self, kickChoice, STRIKE_SPECS[kickChoice]?.duration ?? 0.28)
    return
  }

  // 4. Far Range: Rush in
  if (dist >= 1.55) {
    setFighterAction(self, 'walk_natural', 0.3)
    return
  }

  // 5. Pocket Carnage: Pull directly from this bot's unique DNA weights
  const pool: [AnimState, number][] = (
    Object.entries(self.dna.moveWeights) as [AnimState, number][]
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

    const spawnAgent = (
      side: 'hero' | 'rival',
      dna: BotDNA,
      startX: number,
      yaw: number
    ): FighterAgent => {
      const rig = buildBoxer(scene, dna.archetype)

      // Ensure meshes are actually built & rig is attached to scene
      let hasMesh = false
      rig.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) hasMesh = true
      })
      if (!hasMesh) {
        dna.archetype.buildBody(rig)
      }
      if (!rig.root.parent) {
        scene.add(rig.root)
      }
      rig.root.visible = true
      rig.root.position.set(startX, FLOOR_SURFACE_Y, 0)
      rig.root.rotation.set(0, yaw, 0)
      rig.root.updateMatrixWorld(true)

      director.registerFighter(rig)
      return {
        side,
        dna,
        rig,
        pin: createFootPinState(FLOOR_SURFACE_Y, startX, 0, yaw),
        hp: dna.maxHp,
        maxHp: dna.maxHp,
        stamina: 100,
        maxStamina: 100,
        headDamage: 0,
        bodyDamage: 0,
        mode: 'idle_guard',
        actionTime: 0,
        actionDuration: 0.35,
        hitCooldown: 0,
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
    let hero = spawnAgent('hero', BOT_ROSTER[0], -1.0, Math.PI * 0.5)
    let rival = spawnAgent('rival', BOT_ROSTER[1], 1.0, -Math.PI * 0.5)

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

    const startNextGauntletBout = (forceSwapBoth = false) => {
      boutNumber++
      roundTime = 0
      boutEndTimer = 0
      slowMoTimer = 0
      director.reset()
      resetCollisionVelocities()

      const refreshWinner = (f: FighterAgent, x: number, yaw: number) => {
        f.hp = f.maxHp
        f.stamina = f.maxStamina
        f.headDamage = 0
        f.bodyDamage = 0
        f.mode = 'idle_guard'
        f.actionTime = 0
        f.actionDuration = 0.35
        f.hitCooldown = 0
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
        const nextDna = BOT_ROSTER[nextChallengerIdx % BOT_ROSTER.length]
        nextChallengerIdx++
        hero = spawnAgent('hero', nextDna, -1.0, Math.PI * 0.5)
      } else {
        refreshWinner(hero, -1.0, Math.PI * 0.5)
      }

      if (forceSwapBoth || lastLoserSide === 'rival') {
        scene.remove(rival.rig.root)
        const nextDna = BOT_ROSTER[nextChallengerIdx % BOT_ROSTER.length]
        nextChallengerIdx++
        rival = spawnAgent('rival', nextDna, 1.0, -Math.PI * 0.5)
      } else {
        refreshWinner(rival, 1.0, -Math.PI * 0.5)
      }

      lastLoserSide = null
      statusText = `BOUT #${boutNumber} — NEW CHALLENGER!`
    }

    const _targetPos = new THREE.Vector3()
    const _pushDir = new THREE.Vector3()

    const handleColliderHit = (hit: ColliderHit) => {
      if (boutEndTimer > 0) return

      if (hit.part === 'clash') {
        if (clashCooldown <= 0) {
          clashCooldown = 0.24
          director.onImpact({ pos: hit.point, dir: hit.normal, severity: 'clash' })
          hitStopTimer = Math.max(hitStopTimer, 0.025)
          hero.recoilPitchVel -= 3.8
          rival.recoilPitchVel -= 3.8
          statusText = 'STEEL CLASH!'
        }
        return
      }

      const attacker = hit.attackerId === 'hero' ? hero : rival
      const defender = hit.defenderId === 'hero' ? hero : rival
      const spec = STRIKE_SPECS[attacker.mode]
      if (!spec || attacker.hitCooldown > 0) return

      attacker.hitCooldown = 0.16

      if (
        defender.knockdownState === 'none' &&
        (defender.mode === 'roll_under' || defender.mode === 'pull_back')
      ) {
        statusText = `${defender.dna.name.split(' ')[0]} EVADES!`
        return
      }

      const blocked =
        defender.knockdownState === 'none' &&
        (defender.mode === 'high_guard_block' || defender.mode === 'parry_deflect')

      const speedMult = THREE.MathUtils.clamp(hit.speed / 5.5, 0.75, 1.55)
      const partMult = hit.part === 'head' ? 1.2 : hit.part === 'legs' ? 0.75 : 0.95
      const dmg = (blocked ? spec.baseDamage * 0.2 : spec.baseDamage) * speedMult * partMult

      defender.hp = Math.max(0, defender.hp - dmg)
      if (hit.part === 'head') {
        defender.headDamage = Math.min(1, defender.headDamage + dmg / 65)
      } else {
        defender.bodyDamage = Math.min(1, defender.bodyDamage + dmg / 75)
      }
      director.applyDamage(defender.rig, defender.headDamage, defender.bodyDamage)

      const severity: ImpactSeverity = blocked ? 'blocked' : spec.severity
      director.onImpact({
        pos: hit.point,
        dir: hit.normal,
        severity,
        isBodyShot: hit.part !== 'head',
      })

      hitStopTimer = Math.max(hitStopTimer, blocked ? 0.02 : spec.hitStop)
      cutIndex++

      if (defender.knockdownState === 'none') {
        const recoilScale = blocked ? 0.3 : spec.severity === 'crushing' ? 1.45 : 0.9
        defender.recoilPitchVel -= 11.0 * recoilScale
        defender.recoilYawVel += (Math.random() > 0.5 ? 1 : -1) * 12.0 * recoilScale

        _pushDir
          .set(
            defender.pin.worldPos.x - attacker.pin.worldPos.x,
            0,
            defender.pin.worldPos.z - attacker.pin.worldPos.z
          )
          .normalize()
        const push = blocked ? 0.05 : spec.severity === 'crushing' ? 0.22 : 0.1
        defender.pin.worldPos.x += _pushDir.x * push
        defender.pin.worldPos.z += _pushDir.z * push
        defender.pin.lockedFootWorldPos.x += _pushDir.x * push
        defender.pin.lockedFootWorldPos.z += _pushDir.z * push
      }

      if (!blocked && spec.severity !== 'light') {
        defender.staggerProgress = spec.severity === 'crushing' ? 0.85 : 0.5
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
        statusText = `BRUTAL KO! ${attacker.dna.name.split(' ')[0]} WINS!`
        return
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
        startNextGauntletBout(true)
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
          if (boutEndTimer <= 0) startNextGauntletBout(false)
        }
      }

      const dist = Math.hypot(
        rival.pin.worldPos.x - hero.pin.worldPos.x,
        rival.pin.worldPos.z - hero.pin.worldPos.z
      )

      const updateFighter = (f: FighterAgent, opp: FighterAgent) => {
        if (f.hitCooldown > 0) f.hitCooldown = Math.max(0, f.hitCooldown - simDt)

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
            if (f.hp > 0 && f.knockdownTimer > 1.45) {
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
        f.staggerProgress = Math.max(0, f.staggerProgress - 1.4 * simDt)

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
          f.pin.worldPos.x += nx * 2.15 * simDt
          f.pin.worldPos.z += nz * 2.15 * simDt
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
          followThrough: 0.04,
        })
        preventArmOverlap(f.rig)

        // Damped-spring additive recoil
        const stiffness = 145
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

        const heroSpec = STRIKE_SPECS[hero.mode]
        const rivalSpec = STRIKE_SPECS[rival.mode]
        const hits = resolveCombatCollisions(
          {
            id: 'hero',
            rig: hero.rig,
            mass: hero.dna.mass,
            activeWeapons: hero.knockdownState === 'none' && heroSpec ? heroSpec.weapons : [],
          },
          {
            id: 'rival',
            rig: rival.rig,
            mass: rival.dna.mass,
            activeWeapons: rival.knockdownState === 'none' && rivalSpec ? rivalSpec.weapons : [],
          },
          simDt
        )
        for (const hit of hits) handleColliderHit(hit)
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
            name: hero.dna.name,
            hp: hero.hp,
            maxHp: hero.maxHp,
            stamina: hero.stamina,
            streak: hero.streak,
            mode: hero.mode,
          },
          rival: {
            name: rival.dna.name,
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