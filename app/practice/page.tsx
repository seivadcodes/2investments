'use client'

import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { AnimState, BoxerRig } from '../../boxing/types'
import { PARTICIPANTS } from '../../boxing/characters'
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
} from '../../boxing/animations'
import {
  CAMERA_OPTIONS,
  CameraMode,
  DirectorBot,
  ENV_ORDER,
  ENV_PRESETS,
  EnvPresetKey,
} from '../../boxing/directorBot'

const CANVAS_Y = 0.25
const FLOOR_SURFACE_Y = CANVAS_Y + 0.02
const ARENA_RADIUS = 4.5
const RING_WALK_LIMIT = 3.25

const ALL_MOVES: AnimState[] = [
  'idle_guard',
  'walk_natural',
  'strafe_left',
  'strafe_right',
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
  'roundhouse_kick',
  'low_sweep',
  'ground_pound',
  'high_guard_block',
  'roll_under',
  'pull_back',
  'parry_deflect',
]

const MOVE_DURATIONS: Partial<Record<AnimState, number>> = {
  power_jab: 0.38,
  jab_cross: 0.58,
  combo_123: 0.85,
  combo_body_head: 1.05,
  slip_hook: 0.52,
  check_hook: 0.44,
  overhand_right: 0.58,
  body_hook: 0.48,
  gut_punch: 0.44,
  uppercut: 0.48,
  roundhouse_kick: 0.68,
  low_sweep: 0.62,
  ground_pound: 0.64,
  high_guard_block: 0.45,
  roll_under: 0.46,
  pull_back: 0.4,
  parry_deflect: 0.36,
}

const GUARD_MOVES = new Set<AnimState>([
  'high_guard_block',
  'parry_deflect',
  'roll_under',
])

const DEFAULT_SANDBOX_SNIPPET = `// Available args: rig, u (0..1), t (sec), dur, stanceSign (1|-1), targetPos, THREE
// Return stance foot: 'left' | 'right' (defaults to 'left')

// Example test wave on lead shoulder:
const snap = Math.sin(u * Math.PI);
rig.leftShoulder.rotation.x = -0.6 - snap * 1.1;
rig.rightShoulder.rotation.x = -0.5;
return 'left';`

type CustomAnimFn = (
  rig: BoxerRig,
  u: number,
  t: number,
  dur: number,
  stanceSign: 1 | -1,
  targetPos: THREE.Vector3,
  three: typeof THREE
) => 'left' | 'right' | void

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

export default function UrcPracticePage() {
  const mountRef = useRef<HTMLDivElement>(null)
  const impactFlashRef = useRef<HTMLDivElement>(null)

  const [selectedMove, setSelectedMove] = useState<AnimState>('roundhouse_kick')
  const [loopMove, setLoopMove] = useState(true)
  const [playing, setPlaying] = useState(true)
  const [speed, setSpeed] = useState(0.5)
  const [distance, setDistance] = useState(1.25)
  const [dummyDown, setDummyDown] = useState(false)
  const [stanceSign, setStanceSign] = useState<1 | -1>(1)
  const [fatigue, setFatigue] = useState(0)
  const [stagger, setStagger] = useState(0)
  const [followThrough, setFollowThrough] = useState(0.1)
  const [cameraMode, setCameraMode] = useState<CameraMode>('free')
  const [envKey, setEnvKey] = useState<EnvPresetKey>('underground')
  const [fighterIdx, setFighterIdx] = useState(0)
  const [replayNonce, setReplayNonce] = useState(0)

  // Live Sandbox Mode state
  const [sandboxMode, setSandboxMode] = useState(false)
  const [sandboxOpen, setSandboxOpen] = useState(true)
  const [customCode, setCustomCode] = useState(DEFAULT_SANDBOX_SNIPPET)
  const [customDuration, setCustomDuration] = useState(0.65)
  const [customError, setCustomError] = useState<string | null>(null)

  const [telemetry, setTelemetry] = useState({
    u: 0,
    footHeight: 0,
    fistHeight: 0,
  })

  // Refs for 60fps loop access
  const moveRef = useRef(selectedMove)
  moveRef.current = selectedMove
  const loopRef = useRef(loopMove)
  loopRef.current = loopMove
  const playingRef = useRef(playing)
  playingRef.current = playing
  const speedRef = useRef(speed)
  speedRef.current = speed
  const distRef = useRef(distance)
  distRef.current = distance
  const dummyDownRef = useRef(dummyDown)
  dummyDownRef.current = dummyDown
  const stanceRef = useRef<1 | -1>(stanceSign)
  stanceRef.current = stanceSign
  const fatigueRef = useRef(fatigue)
  fatigueRef.current = fatigue
  const staggerRef = useRef(stagger)
  staggerRef.current = stagger
  const followRef = useRef(followThrough)
  followRef.current = followThrough
  const camRef = useRef<CameraMode>(cameraMode)
  camRef.current = cameraMode
  const envRef = useRef<EnvPresetKey>(envKey)
  envRef.current = envKey
  const fighterIdxRef = useRef(fighterIdx)
  fighterIdxRef.current = fighterIdx
  const replayRef = useRef(0)

  const sandboxModeRef = useRef(sandboxMode)
  sandboxModeRef.current = sandboxMode
  const customDurRef = useRef(customDuration)
  customDurRef.current = customDuration
  const customFnRef = useRef<CustomAnimFn | null>(null)

  const compileAndPlay = (code: string) => {
    try {
      const fn = new Function(
        'rig',
        'u',
        't',
        'dur',
        'stanceSign',
        'targetPos',
        'THREE',
        code
      ) as CustomAnimFn
      customFnRef.current = fn
      setCustomError(null)
      setSandboxMode(true)
      replayRef.current++
      setReplayNonce((n) => n + 1)
      setPlaying(true)
    } catch (err) {
      setCustomError(err instanceof Error ? err.message : String(err))
    }
  }

  const triggerMove = (move: AnimState) => {
    setSandboxMode(false)
    setSelectedMove(move)
    moveRef.current = move
    replayRef.current++
    setReplayNonce((n) => n + 1)
    setPlaying(true)
  }

  useEffect(() => {
    replayRef.current = replayNonce
  }, [replayNonce])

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
    camera.position.set(0, 1.9, 3.3)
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

    let activeFighterIdx = fighterIdxRef.current
    let profile = PARTICIPANTS[activeFighterIdx] ?? PARTICIPANTS[0]
    let rig = buildBoxer(scene, profile.archetype)
    director.registerFighter(rig)
    let pin: FootPinState = createFootPinState(
      FLOOR_SURFACE_Y,
      -distRef.current * 0.5,
      0,
      Math.PI * 0.5
    )

    const dummyProfile = PARTICIPANTS[1] ?? PARTICIPANTS[0]
    const dummyRig = buildBoxer(scene, dummyProfile.archetype)
    const dummyPin: FootPinState = createFootPinState(
      FLOOR_SURFACE_Y,
      distRef.current * 0.5,
      0,
      -Math.PI * 0.5
    )

    let actionTime = 0
    let simTime = 0
    let lastReplay = replayRef.current
    let lastDist = distRef.current
    let appliedEnv = envRef.current
    let lastTelemetrySync = 0

    const _targetPos = new THREE.Vector3()
    const _footPos = new THREE.Vector3()
    const _fistPos = new THREE.Vector3()
    let lastFrame = performance.now()

    const resetPositions = () => {
      const halfD = Math.max(0.4, Math.min(1.6, distRef.current * 0.5))
      pin.worldPos.set(-halfD, FLOOR_SURFACE_Y, 0)
      pin.hasLockedFoot = false
      dummyPin.worldPos.set(halfD, FLOOR_SURFACE_Y, 0)
      dummyPin.hasLockedFoot = false
    }

    const animate = (now: number) => {
      if (cancelled) return
      raf = requestAnimationFrame(animate)

      const rawDt = Math.min((now - lastFrame) / 1000, 0.05)
      lastFrame = now

      if (envRef.current !== appliedEnv) {
        appliedEnv = envRef.current
        director.setEnvironment(appliedEnv)
      }

      if (fighterIdxRef.current !== activeFighterIdx) {
        activeFighterIdx = fighterIdxRef.current
        scene.remove(rig.root)
        profile = PARTICIPANTS[activeFighterIdx] ?? PARTICIPANTS[0]
        rig = buildBoxer(scene, profile.archetype)
        director.registerFighter(rig)
        pin = createFootPinState(FLOOR_SURFACE_Y, -distRef.current * 0.5, 0, Math.PI * 0.5)
        actionTime = 0
      }

      if (replayRef.current !== lastReplay || distRef.current !== lastDist) {
        lastReplay = replayRef.current
        lastDist = distRef.current
        actionTime = 0
        resetPositions()
      }

      const isSandbox = sandboxModeRef.current
      const currentMove = moveRef.current
      const dur = isSandbox ? Math.max(0.1, customDurRef.current) : (MOVE_DURATIONS[currentMove] ?? 0.65)

      if (playingRef.current) {
        const dt = rawDt * speedRef.current
        simTime += dt
        actionTime += dt
        if (actionTime >= dur) {
          if (loopRef.current) {
            actionTime = actionTime % dur
            resetPositions()
          } else {
            actionTime = dur
          }
        }
      }

      // Dummy pose
      if (dummyDownRef.current) {
        applyKnockdownFallPose(dummyRig, 1)
        dummyRig.root.position.set(dummyPin.worldPos.x, FLOOR_SURFACE_Y, dummyPin.worldPos.z)
        dummyRig.root.rotation.set(0, -Math.PI * 0.5, 0)
        enforceFloorContact(dummyRig, FLOOR_SURFACE_Y, true)
      } else {
        applyBoxerPose(dummyRig, simTime, 'idle_guard', 1, undefined, undefined, {
          stanceSign: 1,
        })
        pinStanceFootAndGround(
          dummyRig,
          'left',
          dummyPin,
          FLOOR_SURFACE_Y,
          RING_WALK_LIMIT,
          -Math.PI * 0.5,
          1
        )
      }

      dummyRig.root.updateMatrixWorld(true)

      // Accurate target height selection
      if (currentMove === 'low_sweep') {
        _targetPos.set(dummyPin.worldPos.x, FLOOR_SURFACE_Y + 0.15, dummyPin.worldPos.z)
      } else if (currentMove === 'ground_pound') {
        _targetPos.set(dummyPin.worldPos.x, FLOOR_SURFACE_Y + 0.25, dummyPin.worldPos.z)
      } else if (currentMove === 'gut_punch' || currentMove === 'body_hook') {
        dummyRig.bodyTarget.getWorldPosition(_targetPos)
      } else {
        dummyRig.chinTarget.getWorldPosition(_targetPos)
      }

      const u = Math.min(1, actionTime / Math.max(0.01, dur))
      const blendRate = 1 - Math.exp(-32 * Math.max(rawDt, 0.008))
      let stanceFoot: 'left' | 'right' = 'left'

      if (isSandbox && customFnRef.current) {
        // Start from a clean idle base so custom snippets only override what they need
        applyBoxerPose(rig, 0, 'idle_guard', 1, undefined, _targetPos, {
          stanceSign: stanceRef.current,
        })
        try {
          const result = customFnRef.current(
            rig,
            u,
            actionTime,
            dur,
            stanceRef.current,
            _targetPos,
            THREE
          )
          if (result === 'left' || result === 'right') stanceFoot = result
        } catch (err) {
          setCustomError(err instanceof Error ? err.message : String(err))
          setPlaying(false)
        }
      } else {
        type CustomAnimFn = (
  rig: BoxerRig,
  u: number,
  t: number,
  dur: number,
  stanceSign: 1 | -1,
  targetPos: THREE.Vector3,
  three: typeof THREE
) => 'left' | 'right' | 'none' | void
        if (!GUARD_MOVES.has(currentMove)) {
          preventArmOverlap(rig)
        }
      }

      const desiredYaw = Math.atan2(
        dummyPin.worldPos.x - pin.worldPos.x,
        dummyPin.worldPos.z - pin.worldPos.z
      )
      pinStanceFootAndGround(
        rig,
        stanceFoot,
        pin,
        FLOOR_SURFACE_Y,
        RING_WALK_LIMIT,
        desiredYaw,
        0.25
      )

      rig.root.updateMatrixWorld(true)
      rig.rightBall.getWorldPosition(_footPos)
      rig.rightFist.getWorldPosition(_fistPos)

      director.update(rawDt, simTime, {
        fighterA: rig,
        fighterB: dummyRig,
        cameraMode: camRef.current,
        isDefenderDown: dummyDownRef.current,
        cutIndex: 0,
      })

      renderer.render(scene, camera)

      if (now - lastTelemetrySync > 70) {
        lastTelemetrySync = now
        setTelemetry({
          u,
          footHeight: Math.max(0, (_footPos.y - FLOOR_SURFACE_Y) * 100),
          fistHeight: Math.max(0, (_fistPos.y - FLOOR_SURFACE_Y) * 100),
        })
      }
    }

    raf = requestAnimationFrame(animate)

    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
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

      {/* Top Telemetry Bar */}
      <div className="pointer-events-none absolute top-4 left-4 right-4 flex flex-wrap items-center justify-between gap-3 z-10">
        <div className="bg-black/75 backdrop-blur-md border border-amber-500/40 rounded-xl px-4 py-2.5">
          <div className="text-[10px] font-black tracking-[0.2em] text-amber-400 uppercase">
            {sandboxMode ? 'URC LIVE SANDBOX MODE' : 'URC ANIMATION PRACTICE LAB'}
          </div>
          <div className="text-sm font-black text-white mt-0.5">
            {sandboxMode ? 'CUSTOM SNIPPET' : selectedMove.replace(/_/g, ' ').toUpperCase()} · u={telemetry.u.toFixed(2)}
          </div>
          <div className="text-[11px] text-slate-300 font-mono mt-0.5">
            R-Foot Y: {telemetry.footHeight.toFixed(1)}cm · R-Fist Y: {telemetry.fistHeight.toFixed(1)}cm
          </div>
        </div>

        <div className="pointer-events-auto flex flex-wrap items-center gap-2 bg-black/75 backdrop-blur-md border border-white/15 rounded-xl px-3 py-2">
          <button
            onClick={() => {
              if (!sandboxMode) {
                setSandboxOpen(true)
                compileAndPlay(customCode)
              } else {
                setSandboxMode(false)
              }
            }}
            className={`px-3 py-1 rounded-md text-xs font-bold border ${
              sandboxMode
                ? 'bg-purple-600 text-white border-purple-300'
                : 'bg-slate-800 text-purple-300 border-purple-500/40'
            }`}
          >
            {sandboxMode ? 'Mode: SANDBOX' : 'Mode: animations.ts'}
          </button>
          <button
            onClick={() => setPlaying((p) => !p)}
            className={`px-3 py-1 rounded-md text-xs font-bold ${
              playing ? 'bg-amber-500 text-black' : 'bg-emerald-600 text-white'
            }`}
          >
            {playing ? 'Pause' : 'Play'}
          </button>
          <button
            onClick={() => {
              replayRef.current++
              setReplayNonce((n) => n + 1)
              setPlaying(true)
            }}
            className="px-3 py-1 rounded-md text-xs font-bold bg-sky-600 text-white"
          >
            Replay
          </button>
          <button
            onClick={() => setLoopMove((l) => !l)}
            className={`px-3 py-1 rounded-md text-xs font-bold border ${
              loopMove
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50'
                : 'bg-slate-800 text-slate-400 border-white/10'
            }`}
          >
            {loopMove ? 'Loop: ON' : 'Loop: OFF'}
          </button>
          <button
            onClick={() => setDummyDown((d) => !d)}
            className={`px-3 py-1 rounded-md text-xs font-bold border ${
              dummyDown
                ? 'bg-red-600 text-white border-red-300'
                : 'bg-slate-800 text-slate-200 border-white/15'
            }`}
          >
            Dummy: {dummyDown ? 'ON MAT' : 'STANDING'}
          </button>
          <button
            onClick={() => setStanceSign((s) => (s === 1 ? -1 : 1))}
            className="px-3 py-1 rounded-md text-xs font-bold bg-slate-800 text-amber-300 border border-white/15"
          >
            {stanceSign === 1 ? 'Orthodox' : 'Southpaw'}
          </button>
        </div>
      </div>

      {/* Left Move Palette */}
      <div className="absolute left-4 top-24 bottom-24 w-48 bg-black/80 backdrop-blur-md border border-white/15 rounded-xl p-2.5 flex flex-col z-10">
        <div className="text-[10px] font-black uppercase tracking-widest text-amber-400 mb-2">
          MOVES ({ALL_MOVES.length})
        </div>
        <div className="space-y-1 overflow-y-auto pr-1 flex-1">
          {ALL_MOVES.map((m) => (
            <button
              key={m}
              onClick={() => triggerMove(m)}
              className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-bold transition ${
                !sandboxMode && selectedMove === m
                  ? 'bg-amber-500 text-black'
                  : 'bg-white/5 text-slate-200 hover:bg-white/10'
              }`}
            >
              {m.replace(/_/g, ' ')}
            </button>
          ))}
        </div>
      </div>

      {/* Live Sandbox Snippet Editor */}
      {sandboxMode && (
        <div className="absolute left-56 top-24 w-[420px] max-w-[45vw] bg-black/85 backdrop-blur-md border border-purple-500/50 rounded-xl p-3 flex flex-col gap-2 z-20 select-text">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-widest text-purple-300">
              LIVE ANIMATION SNIPPET
            </span>
            <div className="flex items-center gap-2">
              <label className="text-[11px] text-slate-300 flex items-center gap-1">
                Dur(s):
                <input
                  type="number"
                  step={0.05}
                  min={0.1}
                  max={3}
                  value={customDuration}
                  onChange={(e) => setCustomDuration(Number(e.target.value) || 0.5)}
                  className="w-14 bg-slate-900 border border-white/20 rounded px-1.5 py-0.5 text-xs font-mono text-white"
                />
              </label>
              <button
                onClick={() => setSandboxOpen((o) => !o)}
                className="text-xs text-slate-400 hover:text-white px-1.5"
              >
                {sandboxOpen ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>

          {sandboxOpen && (
            <>
              <textarea
                value={customCode}
                onChange={(e) => setCustomCode(e.target.value)}
                spellCheck={false}
                rows={12}
                className="w-full bg-slate-950/90 border border-white/15 rounded-lg p-2.5 text-xs font-mono text-emerald-300 focus:outline-none focus:border-purple-400 resize-y"
              />
              {customError && (
                <div className="text-[11px] font-mono text-red-300 bg-red-950/70 border border-red-500/40 rounded px-2 py-1">
                  Error: {customError}
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <button
                  onClick={() => compileAndPlay(customCode)}
                  className="flex-1 py-1.5 rounded-lg text-xs font-black bg-purple-600 hover:bg-purple-500 text-white"
                >
                  Apply & Play Snippet
                </button>
                <button
                  onClick={() => navigator.clipboard?.writeText(customCode)}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-white/15"
                >
                  Copy
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Right Tuning Sliders */}
      <div className="absolute right-4 top-24 w-64 bg-black/80 backdrop-blur-md border border-white/15 rounded-xl p-3 space-y-3 z-10 text-xs">
        <div className="text-[10px] font-black uppercase tracking-widest text-sky-400">
          TUNING PARAMETERS
        </div>

        <div>
          <div className="flex justify-between text-slate-300 mb-1">
            <span>Speed</span>
            <span className="font-mono">{speed.toFixed(2)}x</span>
          </div>
          <input
            type="range"
            min={0.1}
            max={1.5}
            step={0.05}
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
            className="w-full accent-amber-400"
          />
        </div>

        <div>
          <div className="flex justify-between text-slate-300 mb-1">
            <span>Target Distance</span>
            <span className="font-mono">{distance.toFixed(2)}m</span>
          </div>
          <input
            type="range"
            min={0.8}
            max={2.2}
            step={0.05}
            value={distance}
            onChange={(e) => setDistance(Number(e.target.value))}
            className="w-full accent-amber-400"
          />
        </div>

        <div>
          <div className="flex justify-between text-slate-300 mb-1">
            <span>Follow-Through</span>
            <span className="font-mono">{followThrough.toFixed(2)}m</span>
          </div>
          <input
            type="range"
            min={0}
            max={0.35}
            step={0.02}
            value={followThrough}
            onChange={(e) => setFollowThrough(Number(e.target.value))}
            className="w-full accent-amber-400"
          />
        </div>

        <div>
          <div className="flex justify-between text-slate-300 mb-1">
            <span>Fatigue</span>
            <span className="font-mono">{Math.round(fatigue * 100)}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={fatigue}
            onChange={(e) => setFatigue(Number(e.target.value))}
            className="w-full accent-sky-400"
          />
        </div>

        <div>
          <div className="flex justify-between text-slate-300 mb-1">
            <span>Stagger Wobble</span>
            <span className="font-mono">{Math.round(stagger * 100)}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={stagger}
            onChange={(e) => setStagger(Number(e.target.value))}
            className="w-full accent-sky-400"
          />
        </div>

        <div className="pt-1 border-t border-white/10 flex items-center justify-between gap-2">
          <span className="text-slate-400">Bot Rig:</span>
          <select
            value={fighterIdx}
            onChange={(e) => setFighterIdx(Number(e.target.value))}
            className="bg-slate-900 border border-white/15 rounded px-2 py-1 text-xs text-white flex-1 truncate"
          >
            {PARTICIPANTS.slice(0, 24).map((p, i) => (
              <option key={p.id} value={i}>
                {p.archetype.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Bottom Camera & Environment Bar */}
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