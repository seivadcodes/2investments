'use client'

import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { AnimState, BoxerRig } from '../../boxing/types'
import { Participant, PARTICIPANTS } from '../../boxing/characters'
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
  damage: number
  hitStop: number
  target: 'head' | 'body' | 'legs'
  hand: 'left' | 'right' | 'both' | 'rightFoot'
  severity: 'light' | 'heavy' | 'crushing'
  windows: [number, number][]
  tripsOnHit?: boolean
}

const TESTABLE_MOVES: AnimState[] = [
  'front_kick',
  'roundhouse_kick',
  'low_sweep',
  'power_jab',
  'jab_cross',
  'combo_123',
  'combo_body_head',
  'slip_hook',
  'check_hook',
  'overhand_right',
  'body_hook',
  'gut_punch',
  'uppercut',
  'ground_pound',
]

const STRIKE_SPECS: Partial<Record<AnimState, StrikeSpec>> = {
  power_jab: {
    duration: 0.34,
    damage: 6,
    hitStop: 0.024,
    target: 'head',
    hand: 'left',
    severity: 'light',
    windows: [[0.14, 0.38]],
  },
  jab_cross: {
    duration: 0.5,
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
    damage: 13,
    hitStop: 0.044,
    target: 'head',
    hand: 'left',
    severity: 'crushing',
    windows: [[0.28, 0.54]],
  },
  check_hook: {
    duration: 0.38,
    damage: 11,
    hitStop: 0.036,
    target: 'head',
    hand: 'left',
    severity: 'heavy',
    windows: [[0.22, 0.48]],
  },
  overhand_right: {
    duration: 0.48,
    damage: 21,
    hitStop: 0.056,
    target: 'head',
    hand: 'right',
    severity: 'crushing',
    windows: [[0.26, 0.52]],
  },
  body_hook: {
    duration: 0.42,
    damage: 13,
    hitStop: 0.04,
    target: 'body',
    hand: 'left',
    severity: 'heavy',
    windows: [[0.24, 0.48]],
  },
  gut_punch: {
    duration: 0.38,
    damage: 16,
    hitStop: 0.048,
    target: 'body',
    hand: 'right',
    severity: 'crushing',
    windows: [[0.2, 0.48]],
  },
  uppercut: {
    duration: 0.42,
    damage: 19,
    hitStop: 0.052,
    target: 'head',
    hand: 'right',
    severity: 'crushing',
    windows: [[0.24, 0.5]],
  },
  roundhouse_kick: {
    duration: 0.65,
    damage: 24,
    hitStop: 0.062,
    target: 'head',
    hand: 'rightFoot',
    severity: 'crushing',
    windows: [[0.32, 0.56]],
  },
  front_kick: {
    duration: 0.62,
    damage: 22,
    hitStop: 0.058,
    target: 'head',
    hand: 'rightFoot',
    severity: 'crushing',
    windows: [[0.28, 0.52]],
  },
  low_sweep: {
    duration: 0.48,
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
    damage: 14,
    hitStop: 0.048,
    target: 'head',
    hand: 'both',
    severity: 'crushing',
    windows: [
      [0.14, 0.36],
      [0.54, 0.78],
    ],
  },
}

interface TestFighter {
  profile: Participant
  rig: BoxerRig
  pin: FootPinState
  mode: AnimState
  actionTime: number
  actionDuration: number
  hitWindowsUsed: Set<number>
  staggerProgress: number
  staggerSide: 1 | -1
  knockdownState: 'none' | 'falling' | 'down' | 'standing'
  knockdownTimer: number
  recoilPitch: number
  recoilYaw: number
  recoilPitchVel: number
  recoilYawVel: number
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

function resolveBodySeparation(a: TestFighter, b: TestFighter) {
  const minDist = 0.84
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
    a.rig.root.position.copy(a.pin.worldPos)

    b.pin.worldPos.x += nx * overlap
    b.pin.worldPos.z += nz * overlap
    b.pin.lockedFootWorldPos.x += nx * overlap
    b.pin.lockedFootWorldPos.z += nz * overlap
    b.rig.root.position.copy(b.pin.worldPos)
  }
}

export default function UrcArenaTestPage() {
  const mountRef = useRef<HTMLDivElement>(null)
  const impactFlashRef = useRef<HTMLDivElement>(null)

  const [activePool, setActivePool] = useState<AnimState[]>(['front_kick'])
  const [rivalMode, setRivalMode] = useState<'dummy' | 'block' | 'spar'>('dummy')
  const [playing, setPlaying] = useState(true)
  const [speed, setSpeed] = useState(0.5)
  const [blendSnap, setBlendSnap] = useState(48) // 100 = instant (like /animate)
  const [startDist, setStartDist] = useState(1.25)
  const [autoResetDist, setAutoResetDist] = useState(true)
  const [pauseBetween, setPauseBetween] = useState(0.45)
  const [cameraMode, setCameraMode] = useState<CameraMode>('free')
  const [envKey, setEnvKey] = useState<EnvPresetKey>('underground')

  const [telemetry, setTelemetry] = useState({
    heroMove: 'front_kick',
    u: 0,
    distM: 1.25,
    minWeaponDistCm: 999,
    lastResult: 'READY',
  })

  // Refs for 60fps loop
  const poolRef = useRef(activePool)
  poolRef.current = activePool
  const rivalModeRef = useRef(rivalMode)
  rivalModeRef.current = rivalMode
  const playingRef = useRef(playing)
  playingRef.current = playing
  const speedRef = useRef(speed)
  speedRef.current = speed
  const blendSnapRef = useRef(blendSnap)
  blendSnapRef.current = blendSnap
  const startDistRef = useRef(startDist)
  startDistRef.current = startDist
  const autoResetRef = useRef(autoResetDist)
  autoResetRef.current = autoResetDist
  const pauseBetweenRef = useRef(pauseBetween)
  pauseBetweenRef.current = pauseBetween
  const camRef = useRef<CameraMode>(cameraMode)
  camRef.current = cameraMode
  const envRef = useRef<EnvPresetKey>(envKey)
  envRef.current = envKey

  const forceFireNonceRef = useRef(0)
  const resetPosNonceRef = useRef(0)

  const toggleMoveInPool = (m: AnimState) => {
    setActivePool((prev) => {
      if (prev.includes(m)) {
        return prev.length > 1 ? prev.filter((x) => x !== m) : prev
      }
      return [...prev, m]
    })
  }

  const soloMove = (m: AnimState) => {
    setActivePool([m])
    forceFireNonceRef.current++
    setPlaying(true)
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
    camera.position.set(0, 1.9, 3.4)
    scene.add(camera)

    const director = new DirectorBot({
      scene,
      camera,
      renderer,
      canvasY: CANVAS_Y,
      arenaRadius: ARENA_RADIUS,
      initialEnv: envRef.current,
      onImpactFlash: (alpha) => {
        if (impactFlashRef.current) impactFlashRef.current.style.opacity = String(alpha)
      },
    })

    const spawn = (profile: Participant, x: number, yaw: number): TestFighter => {
      const rig = buildBoxer(scene, profile.archetype)
      director.registerFighter(rig)
      return {
        profile,
        rig,
        pin: createFootPinState(FLOOR_SURFACE_Y, x, 0, yaw),
        mode: 'idle_guard',
        actionTime: 0,
        actionDuration: 0.4,
        hitWindowsUsed: new Set(),
        staggerProgress: 0,
        staggerSide: 1,
        knockdownState: 'none',
        knockdownTimer: 0,
        recoilPitch: 0,
        recoilYaw: 0,
        recoilPitchVel: 0,
        recoilYawVel: 0,
      }
    }

    const hero = spawn(PARTICIPANTS[0], -startDistRef.current * 0.5, Math.PI * 0.5)
    const rival = spawn(PARTICIPANTS[1] ?? PARTICIPANTS[0], startDistRef.current * 0.5, -Math.PI * 0.5)

    const resetPositions = () => {
      const half = Math.max(0.45, Math.min(1.4, startDistRef.current * 0.5))
      hero.pin.worldPos.set(-half, FLOOR_SURFACE_Y, 0)
      hero.pin.hasLockedFoot = false
      rival.pin.worldPos.set(half, FLOOR_SURFACE_Y, 0)
      rival.pin.hasLockedFoot = false
    }

    const setAction = (f: TestFighter, mode: AnimState, durOverride?: number) => {
      const spec = STRIKE_SPECS[mode]
      f.mode = mode
      f.actionTime = 0
      f.actionDuration = durOverride ?? spec?.duration ?? 0.45
      f.hitWindowsUsed.clear()
    }

    const pickFromPool = (): AnimState => {
      const p = poolRef.current
      return p[Math.floor(Math.random() * p.length)] ?? 'front_kick'
    }

    let simTime = 0
    let hitStopTimer = 0
    let appliedEnv = envRef.current
    let lastForceFire = forceFireNonceRef.current
    let lastResetPos = resetPosNonceRef.current
    let lastTelemetry = 0
    let minWeaponDistCm = 999
    let lastResult = 'READY'
    let cutIndex = 0

    const _weaponPos = new THREE.Vector3()
    const _targetPos = new THREE.Vector3()
    const _guardA = new THREE.Vector3()
    const _guardB = new THREE.Vector3()
    const _contactPos = new THREE.Vector3()
    const _dir = new THREE.Vector3()

    const checkStrikeHit = (attacker: TestFighter, defender: TestFighter, trackTelemetry: boolean) => {
      const spec = STRIKE_SPECS[attacker.mode]
      if (!spec || defender.knockdownState !== 'none') return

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
          if (trackTelemetry) {
            minWeaponDistCm = Math.min(minWeaponDistCm, distToHurt * 100)
          }

          const distToGuard = Math.min(
            _weaponPos.distanceTo(_guardA),
            _weaponPos.distanceTo(_guardB)
          )

          const hurtRadius = isLegs ? 0.42 : isBody ? 0.34 : 0.28
          const guardRadius =
            isLegs
              ? 0
              : defender.mode === 'high_guard_block'
                ? 0.26
                : 0.15

          const hitGuard = guardRadius > 0 && distToGuard <= guardRadius && distToGuard < distToHurt
          const hitClean = distToHurt <= hurtRadius
          if (!hitGuard && !hitClean) continue

          attacker.hitWindowsUsed.add(idx)
          const blocked = hitGuard && !hitClean

          if (trackTelemetry) {
            lastResult = blocked
              ? `BLOCKED @ u=${u.toFixed(2)}`
              : `CLEAN HIT! (${(distToHurt * 100).toFixed(0)}cm @ u=${u.toFixed(2)})`
          }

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

          const recoilScale = blocked ? 0.35 : spec.severity === 'crushing' ? 1.45 : 0.9
          defender.recoilPitchVel -= 10.5 * recoilScale
          defender.recoilYawVel += (Math.random() > 0.5 ? 1 : -1) * 11.5 * recoilScale

          const push = blocked ? 0.05 : spec.severity === 'crushing' ? 0.18 : 0.1
          defender.pin.worldPos.x += _dir.x * push
          defender.pin.worldPos.z += _dir.z * push
          defender.pin.lockedFootWorldPos.x += _dir.x * push
          defender.pin.lockedFootWorldPos.z += _dir.z * push

          if (!blocked && spec.tripsOnHit) {
            defender.knockdownState = 'falling'
            defender.knockdownTimer = 0
          }
          break
        }
      })
    }

    let lastFrame = performance.now()

    const animate = (now: number) => {
      if (cancelled) return
      raf = requestAnimationFrame(animate)

      const rawDt = Math.min((now - lastFrame) / 1000, 0.05)
      lastFrame = now

      if (envRef.current !== appliedEnv) {
        appliedEnv = envRef.current
        director.setEnvironment(appliedEnv)
      }

      if (resetPosNonceRef.current !== lastResetPos) {
        lastResetPos = resetPosNonceRef.current
        resetPositions()
      }

      if (forceFireNonceRef.current !== lastForceFire) {
        lastForceFire = forceFireNonceRef.current
        if (autoResetRef.current) resetPositions()
        minWeaponDistCm = 999
        lastResult = 'FIRING...'
        setAction(hero, pickFromPool())
      }

      let simDt = 0
      if (hitStopTimer > 0) {
        hitStopTimer -= rawDt
      } else if (playingRef.current) {
        simDt = rawDt * speedRef.current
        simTime += simDt
      }

      const dist = Math.hypot(
        rival.pin.worldPos.x - hero.pin.worldPos.x,
        rival.pin.worldPos.z - hero.pin.worldPos.z
      )

      const updateAgent = (f: TestFighter, opp: TestFighter, isHero: boolean) => {
        if (f.knockdownState !== 'none') {
          f.knockdownTimer += simDt
          if (f.knockdownState === 'falling') {
            const p = Math.min(1, f.knockdownTimer / 0.45)
            applyKnockdownFallPose(f.rig, p)
            enforceFloorContact(f.rig, FLOOR_SURFACE_Y, true)
            if (p >= 1) {
              f.knockdownState = 'down'
              f.knockdownTimer = 0
            }
          } else if (f.knockdownState === 'down') {
            applyKnockdownFallPose(f.rig, 1)
            enforceFloorContact(f.rig, FLOOR_SURFACE_Y, true)
            if (f.knockdownTimer > 0.9) {
              f.knockdownState = 'standing'
              f.knockdownTimer = 0
            }
          } else if (f.knockdownState === 'standing') {
            const p = Math.min(1, f.knockdownTimer / 1.0)
            applyTechnicalStandUpPose(f.rig, p)
            enforceFloorContact(f.rig, FLOOR_SURFACE_Y, true)
            if (p >= 1) {
              f.knockdownState = 'none'
              f.pin.hasLockedFoot = false
              setAction(f, 'idle_guard', 0.3)
            }
          }
          return
        }

        f.actionTime += simDt
        if (f.actionTime >= f.actionDuration) {
          if (isHero) {
            if (f.mode === 'idle_guard') {
              if (autoResetRef.current) resetPositions()
              minWeaponDistCm = 999
              lastResult = 'FIRING...'
              setAction(f, pickFromPool())
            } else {
              if (lastResult === 'FIRING...') {
                lastResult = `WHIFF (closest: ${minWeaponDistCm.toFixed(0)}cm)`
              }
              setAction(f, 'idle_guard', Math.max(0.15, pauseBetweenRef.current))
            }
          } else {
            if (rivalModeRef.current === 'dummy') {
              setAction(f, 'idle_guard', 0.5)
            } else if (rivalModeRef.current === 'block') {
              setAction(f, 'high_guard_block', 0.5)
            } else {
              if (f.mode === 'idle_guard') setAction(f, pickFromPool())
              else setAction(f, 'idle_guard', Math.max(0.25, pauseBetweenRef.current + 0.2))
            }
          }
        }

        const spec = STRIKE_SPECS[f.mode]
        let strikeTarget: THREE.Vector3 | undefined
        if (spec) {
          const tObj = spec.target === 'body' ? opp.rig.bodyTarget : opp.rig.chinTarget
          tObj.getWorldPosition(_targetPos)
          strikeTarget = _targetPos.clone()
        }

        const clampedT = spec ? Math.min(f.actionTime, f.actionDuration * 0.995) : f.actionTime
        const snap = blendSnapRef.current
        const blendRate = snap >= 100 ? 1 : 1 - Math.exp(-snap * Math.max(simDt, 0.008))

        const stanceFoot = applyBoxerPose(f.rig, clampedT, f.mode, blendRate, undefined, strikeTarget, {
          staggerProgress: f.staggerProgress,
          staggerSide: f.staggerSide,
          fatigue: 0,
          stanceSign: 1,
          animDuration: f.actionDuration,
        })
        if (f.mode !== 'high_guard_block') {
          preventArmOverlap(f.rig)
        }

        // Recoil spring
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
        updateAgent(hero, rival, true)
        updateAgent(rival, hero, false)
        resolveBodySeparation(hero, rival)

        hero.rig.root.updateMatrixWorld(true)
        rival.rig.root.updateMatrixWorld(true)
        checkStrikeHit(hero, rival, true)
        if (rivalModeRef.current === 'spar') {
          checkStrikeHit(rival, hero, false)
        }
      }

      director.update(rawDt, simTime, {
        fighterA: hero.rig,
        fighterB: rival.rig,
        cameraMode: camRef.current,
        isDefenderDown: rival.knockdownState !== 'none',
        cutIndex,
      })

      renderer.render(scene, camera)

      if (now - lastTelemetry > 60) {
        lastTelemetry = now
        setTelemetry({
          heroMove: hero.mode,
          u: Math.min(1, hero.actionTime / Math.max(0.01, hero.actionDuration)),
          distM: dist,
          minWeaponDistCm: minWeaponDistCm < 500 ? minWeaponDistCm : 0,
          lastResult,
        })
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
      window.removeEventListener('resize', onResize)
      director.dispose()
      renderer.dispose()
      mount.innerHTML = ''
    }
  }, [])

  return (
    <div className="fixed inset-0 z-[9999] w-screen h-[100dvh] bg-black overflow-hidden font-sans select-none text-white">
      <div
        ref={mountRef}
        className="w-full h-full"
        style={{ cursor: cameraMode === 'free' ? 'grab' : 'default' }}
      />

      <div
        ref={impactFlashRef}
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at center, transparent 42%, rgba(234, 88, 12, 0.72) 100%)',
          opacity: 0,
        }}
      />

      {/* Top Live Combat Telemetry */}
      <div className="pointer-events-none absolute top-4 left-4 right-4 flex flex-wrap items-center justify-between gap-3 z-10">
        <div className="bg-black/80 backdrop-blur-md border border-amber-500/40 rounded-xl px-4 py-2.5">
          <div className="text-[10px] font-black tracking-[0.2em] text-amber-400 uppercase">
            URC ARENA MOVE TESTBED (LIVE COMBAT PHYSICS)
          </div>
          <div className="text-sm font-black text-white mt-0.5">
            {telemetry.heroMove.replace(/_/g, ' ').toUpperCase()} · u={telemetry.u.toFixed(2)} · Dist: {telemetry.distM.toFixed(2)}m
          </div>
          <div
            className={`text-xs font-mono font-bold mt-0.5 ${
              telemetry.lastResult.startsWith('CLEAN')
                ? 'text-emerald-400'
                : telemetry.lastResult.startsWith('WHIFF')
                  ? 'text-red-400'
                  : 'text-sky-300'
            }`}
          >
            {telemetry.lastResult}
          </div>
        </div>

        <div className="pointer-events-auto flex flex-wrap items-center gap-2 bg-black/80 backdrop-blur-md border border-white/15 rounded-xl px-3 py-2">
          <button
            onClick={() => setPlaying((p) => !p)}
            className={`px-3 py-1 rounded-md text-xs font-black ${
              playing ? 'bg-amber-500 text-black' : 'bg-emerald-600 text-white'
            }`}
          >
            {playing ? 'Pause' : 'Play'}
          </button>
          <button
            onClick={() => {
              forceFireNonceRef.current++
              setPlaying(true)
            }}
            className="px-3 py-1 rounded-md text-xs font-black bg-sky-600 hover:bg-sky-500 text-white"
          >
            Fire Now
          </button>
          <button
            onClick={() => {
              resetPosNonceRef.current++
            }}
            className="px-2.5 py-1 rounded-md text-xs font-bold bg-slate-800 text-slate-200 border border-white/15"
          >
            Reset Dist
          </button>
          <div className="w-px h-4 bg-white/20" />
          {(['dummy', 'block', 'spar'] as const).map((m) => (
            <button
              key={m}
              onClick={() => setRivalMode(m)}
              className={`px-2.5 py-1 rounded-md text-xs font-bold uppercase ${
                rivalMode === m ? 'bg-purple-600 text-white' : 'bg-slate-800 text-slate-300'
              }`}
            >
              Rival: {m}
            </button>
          ))}
        </div>
      </div>

      {/* Left Move Pool Selector */}
      <div className="absolute left-4 top-24 bottom-20 w-56 bg-black/85 backdrop-blur-md border border-white/15 rounded-xl p-2.5 flex flex-col z-10">
        <div className="text-[10px] font-black uppercase tracking-widest text-amber-400 mb-1">
          ACTIVE MOVE POOL ({activePool.length})
        </div>
        <div className="text-[10px] text-slate-400 mb-2">
          Click name to solo · Checkbox to mix
        </div>
        <div className="space-y-1 overflow-y-auto pr-1 flex-1">
          {TESTABLE_MOVES.map((m) => {
            const checked = activePool.includes(m)
            return (
              <div
                key={m}
                className={`flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs font-bold transition ${
                  checked ? 'bg-amber-500/20 border border-amber-400/50 text-white' : 'bg-white/5 text-slate-300'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleMoveInPool(m)}
                  className="accent-amber-400 cursor-pointer"
                />
                <button
                  onClick={() => soloMove(m)}
                  className="flex-1 text-left truncate hover:text-amber-300"
                >
                  {m.replace(/_/g, ' ')}
                </button>
              </div>
            )
          })}
        </div>
      </div>

      {/* Right Arena Tuning Sliders */}
      <div className="absolute right-4 top-24 w-64 bg-black/85 backdrop-blur-md border border-white/15 rounded-xl p-3 space-y-3 z-10 text-xs">
        <div className="text-[10px] font-black uppercase tracking-widest text-sky-400">
          ARENA TUNING
        </div>

        <div>
          <div className="flex justify-between text-slate-300 mb-1">
            <span>Speed</span>
            <span className="font-mono">{speed.toFixed(2)}x</span>
          </div>
          <input
            type="range"
            min={0.1}
            max={1.2}
            step={0.05}
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
            className="w-full accent-amber-400"
          />
        </div>

        <div>
          <div className="flex justify-between text-slate-300 mb-1">
            <span>Blend Snap</span>
            <span className="font-mono">{blendSnap >= 100 ? 'INSTANT' : blendSnap}</span>
          </div>
          <input
            type="range"
            min={12}
            max={100}
            step={4}
            value={blendSnap}
            onChange={(e) => setBlendSnap(Number(e.target.value))}
            className="w-full accent-purple-400"
          />
        </div>

        <div>
          <div className="flex justify-between text-slate-300 mb-1">
            <span>Start Distance</span>
            <span className="font-mono">{startDist.toFixed(2)}m</span>
          </div>
          <input
            type="range"
            min={0.85}
            max={1.8}
            step={0.05}
            value={startDist}
            onChange={(e) => {
              setStartDist(Number(e.target.value))
              resetPosNonceRef.current++
            }}
            className="w-full accent-amber-400"
          />
        </div>

        <div>
          <div className="flex justify-between text-slate-300 mb-1">
            <span>Pause Between</span>
            <span className="font-mono">{pauseBetween.toFixed(2)}s</span>
          </div>
          <input
            type="range"
            min={0.15}
            max={1.5}
            step={0.05}
            value={pauseBetween}
            onChange={(e) => setPauseBetween(Number(e.target.value))}
            className="w-full accent-sky-400"
          />
        </div>

        <div className="flex items-center justify-between pt-1 border-t border-white/10">
          <span className="text-slate-300">Auto-Reset Distance:</span>
          <button
            onClick={() => setAutoResetDist((a) => !a)}
            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
              autoResetDist
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/50'
                : 'bg-slate-800 text-slate-400'
            }`}
          >
            {autoResetDist ? 'ON' : 'OFF'}
          </button>
        </div>
      </div>

      {/* Bottom Camera & Env Bar */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex flex-wrap items-center justify-center gap-2 bg-black/80 backdrop-blur-md border border-white/15 rounded-xl px-3 py-2 max-w-[95vw] z-10">
        {CAMERA_OPTIONS.map((cam) => (
          <button
            key={cam.id}
            onClick={() => setCameraMode(cam.id)}
            className={`px-2 py-1 rounded-md text-xs font-bold ${
              cameraMode === cam.id ? 'bg-red-600 text-white' : 'bg-slate-800 text-slate-300'
            }`}
          >
            {cam.label}
          </button>
        ))}
        <div className="w-px h-4 bg-white/20 mx-1" />
        <button
          onClick={() =>
            setEnvKey((prev) => ENV_ORDER[(ENV_ORDER.indexOf(prev) + 1) % ENV_ORDER.length])
          }
          className="px-2.5 py-1 rounded-md text-xs font-bold bg-slate-800 text-sky-400 border border-sky-600/50"
        >
          Env: {ENV_PRESETS[envKey].label}
        </button>
      </div>
    </div>
  )
}