'use client'

import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { BoxerRig } from '../../boxing/types'
import { PARTICIPANTS } from '../../boxing/characters'
import { buildBoxer } from '../../boxing/buildBoxer'
import {
  createFootPinState,
  enforceFloorContact,
  FootPinState,
  pinStanceFootAndGround,
} from '../../boxing/ik'
import { applyBoxerPose, applyKnockdownFallPose } from '../../boxing/animations'
import {
  DirectorBot,
  ENV_ORDER,
  ENV_PRESETS,
  EnvPresetKey,
} from '../../boxing/directorBot'

const CANVAS_Y = 0.25
const FLOOR_SURFACE_Y = CANVAS_Y + 0.02
const ARENA_RADIUS = 4.5
const RING_WALK_LIMIT = 3.25

type StanceFoot = 'left' | 'right' | 'none'

interface Vec3 {
  x: number
  y: number
  z: number
}

interface PoseData {
  hipPos: Vec3
  hips: Vec3
  lowerSpine: Vec3
  chest: Vec3
  neck: Vec3
  leftShoulder: Vec3
  leftElbowX: number
  rightShoulder: Vec3
  rightElbowX: number
  leftHip: Vec3
  leftKneeX: number
  leftAnkleX: number
  rightHip: Vec3
  rightKneeX: number
  rightAnkleX: number
}

interface Keyframe {
  id: string
  u: number
  stanceFoot: StanceFoot
  pose: PoseData
}

type JointGroupId =
  | 'hips'
  | 'spine'
  | 'leftArm'
  | 'rightArm'
  | 'leftLeg'
  | 'rightLeg'

const JOINT_GROUPS: { id: JointGroupId; label: string }[] = [
  { id: 'hips', label: 'Hips / Root' },
  { id: 'spine', label: 'Spine / Head' },
  { id: 'leftArm', label: 'Left Arm' },
  { id: 'rightArm', label: 'Right Arm' },
  { id: 'leftLeg', label: 'Left Leg' },
  { id: 'rightLeg', label: 'Right Leg' },
]

const round3 = (n: number) => Math.round(n * 1000) / 1000

function clonePose(p: PoseData): PoseData {
  return {
    hipPos: { ...p.hipPos },
    hips: { ...p.hips },
    lowerSpine: { ...p.lowerSpine },
    chest: { ...p.chest },
    neck: { ...p.neck },
    leftShoulder: { ...p.leftShoulder },
    leftElbowX: p.leftElbowX,
    rightShoulder: { ...p.rightShoulder },
    rightElbowX: p.rightElbowX,
    leftHip: { ...p.leftHip },
    leftKneeX: p.leftKneeX,
    leftAnkleX: p.leftAnkleX,
    rightHip: { ...p.rightHip },
    rightKneeX: p.rightKneeX,
    rightAnkleX: p.rightAnkleX,
  }
}

function defaultIdlePose(): PoseData {
  return {
    hipPos: { x: 0, y: 0.94, z: 0 },
    hips: { x: 0.04, y: -0.36, z: 0 },
    lowerSpine: { x: 0.04, y: 0.05, z: 0 },
    chest: { x: 0.06, y: 0.09, z: 0 },
    neck: { x: -0.14, y: 0.22, z: 0 },
    leftShoulder: { x: -0.92, y: 0.14, z: 0.11 },
    leftElbowX: -1.52,
    rightShoulder: { x: -0.76, y: -0.06, z: -0.11 },
    rightElbowX: -2.16,
    leftHip: { x: -0.32, y: -0.1, z: -0.09 },
    leftKneeX: 0.36,
    leftAnkleX: -0.08,
    rightHip: { x: 0.28, y: 0.22, z: 0.09 },
    rightKneeX: 0.44,
    rightAnkleX: -0.66,
  }
}

function samplePoseFromRig(rig: BoxerRig): PoseData {
  return {
    hipPos: {
      x: round3(rig.hips.position.x),
      y: round3(rig.hips.position.y),
      z: round3(rig.hips.position.z),
    },
    hips: {
      x: round3(rig.hips.rotation.x),
      y: round3(rig.hips.rotation.y),
      z: round3(rig.hips.rotation.z),
    },
    lowerSpine: {
      x: round3(rig.lowerSpine.rotation.x),
      y: round3(rig.lowerSpine.rotation.y),
      z: round3(rig.lowerSpine.rotation.z),
    },
    chest: {
      x: round3(rig.chest.rotation.x),
      y: round3(rig.chest.rotation.y),
      z: round3(rig.chest.rotation.z),
    },
    neck: {
      x: round3(rig.neck.rotation.x),
      y: round3(rig.neck.rotation.y),
      z: round3(rig.neck.rotation.z),
    },
    leftShoulder: {
      x: round3(rig.leftShoulder.rotation.x),
      y: round3(rig.leftShoulder.rotation.y),
      z: round3(rig.leftShoulder.rotation.z),
    },
    leftElbowX: round3(rig.leftElbow.rotation.x),
    rightShoulder: {
      x: round3(rig.rightShoulder.rotation.x),
      y: round3(rig.rightShoulder.rotation.y),
      z: round3(rig.rightShoulder.rotation.z),
    },
    rightElbowX: round3(rig.rightElbow.rotation.x),
    leftHip: {
      x: round3(rig.leftHip.rotation.x),
      y: round3(rig.leftHip.rotation.y),
      z: round3(rig.leftHip.rotation.z),
    },
    leftKneeX: round3(rig.leftKnee.rotation.x),
    leftAnkleX: round3(rig.leftAnkle.rotation.x),
    rightHip: {
      x: round3(rig.rightHip.rotation.x),
      y: round3(rig.rightHip.rotation.y),
      z: round3(rig.rightHip.rotation.z),
    },
    rightKneeX: round3(rig.rightKnee.rotation.x),
    rightAnkleX: round3(rig.rightAnkle.rotation.x),
  }
}

function applyPoseDataToRig(rig: BoxerRig, p: PoseData) {
  rig.hips.position.set(p.hipPos.x, p.hipPos.y, p.hipPos.z)
  rig.hips.rotation.set(p.hips.x, p.hips.y, p.hips.z)
  rig.lowerSpine.rotation.set(p.lowerSpine.x, p.lowerSpine.y, p.lowerSpine.z)
  rig.chest.rotation.set(p.chest.x, p.chest.y, p.chest.z)
  rig.neck.rotation.set(p.neck.x, p.neck.y, p.neck.z)

  rig.leftClavicle.rotation.set(0, 0, 0)
  rig.rightClavicle.rotation.set(0, 0, 0)
  rig.leftWrist.rotation.set(0, 0, 0)
  rig.rightWrist.rotation.set(0, 0, 0)

  rig.leftShoulder.rotation.set(p.leftShoulder.x, p.leftShoulder.y, p.leftShoulder.z)
  rig.leftElbow.rotation.set(p.leftElbowX, 0, 0)
  rig.rightShoulder.rotation.set(p.rightShoulder.x, p.rightShoulder.y, p.rightShoulder.z)
  rig.rightElbow.rotation.set(p.rightElbowX, 0, 0)

  rig.leftHip.rotation.set(p.leftHip.x, p.leftHip.y, p.leftHip.z)
  rig.leftKnee.rotation.set(p.leftKneeX, 0, 0)
  rig.leftAnkle.rotation.set(p.leftAnkleX, 0, 0)

  rig.rightHip.rotation.set(p.rightHip.x, p.rightHip.y, p.rightHip.z)
  rig.rightKnee.rotation.set(p.rightKneeX, 0, 0)
  rig.rightAnkle.rotation.set(p.rightAnkleX, 0, 0)
}

function lerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return {
    x: THREE.MathUtils.lerp(a.x, b.x, t),
    y: THREE.MathUtils.lerp(a.y, b.y, t),
    z: THREE.MathUtils.lerp(a.z, b.z, t),
  }
}

function interpolateKeyframes(
  kfs: Keyframe[],
  u: number
): { pose: PoseData; stanceFoot: StanceFoot } {
  if (kfs.length === 0) {
    return { pose: defaultIdlePose(), stanceFoot: 'left' }
  }
  const sorted = [...kfs].sort((a, b) => a.u - b.u)
  if (u <= sorted[0].u) {
    return { pose: sorted[0].pose, stanceFoot: sorted[0].stanceFoot }
  }
  if (u >= sorted[sorted.length - 1].u) {
    const last = sorted[sorted.length - 1]
    return { pose: last.pose, stanceFoot: last.stanceFoot }
  }
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i]
    const b = sorted[i + 1]
    if (u >= a.u && u <= b.u) {
      const span = Math.max(0.0001, b.u - a.u)
      const rawT = (u - a.u) / span
      const t = rawT * rawT * (3 - 2 * rawT) // smoothstep
      return {
        stanceFoot: rawT < 0.5 ? a.stanceFoot : b.stanceFoot,
        pose: {
          hipPos: lerpVec3(a.pose.hipPos, b.pose.hipPos, t),
          hips: lerpVec3(a.pose.hips, b.pose.hips, t),
          lowerSpine: lerpVec3(a.pose.lowerSpine, b.pose.lowerSpine, t),
          chest: lerpVec3(a.pose.chest, b.pose.chest, t),
          neck: lerpVec3(a.pose.neck, b.pose.neck, t),
          leftShoulder: lerpVec3(a.pose.leftShoulder, b.pose.leftShoulder, t),
          leftElbowX: THREE.MathUtils.lerp(a.pose.leftElbowX, b.pose.leftElbowX, t),
          rightShoulder: lerpVec3(a.pose.rightShoulder, b.pose.rightShoulder, t),
          rightElbowX: THREE.MathUtils.lerp(a.pose.rightElbowX, b.pose.rightElbowX, t),
          leftHip: lerpVec3(a.pose.leftHip, b.pose.leftHip, t),
          leftKneeX: THREE.MathUtils.lerp(a.pose.leftKneeX, b.pose.leftKneeX, t),
          leftAnkleX: THREE.MathUtils.lerp(a.pose.leftAnkleX, b.pose.leftAnkleX, t),
          rightHip: lerpVec3(a.pose.rightHip, b.pose.rightHip, t),
          rightKneeX: THREE.MathUtils.lerp(a.pose.rightKneeX, b.pose.rightKneeX, t),
          rightAnkleX: THREE.MathUtils.lerp(a.pose.rightAnkleX, b.pose.rightAnkleX, t),
        },
      }
    }
  }
  return { pose: sorted[0].pose, stanceFoot: sorted[0].stanceFoot }
}

function SliderRow({
  label,
  value,
  min,
  max,
  step = 0.02,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  onChange: (v: number) => void
}) {
  return (
    <div className="space-y-0.5">
      <div className="flex justify-between text-[11px] text-slate-300">
        <span>{label}</span>
        <span className="font-mono text-amber-300">{value.toFixed(2)}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-amber-400 h-1.5"
      />
    </div>
  )
}

export default function UrcAnimatorPage() {
  const mountRef = useRef<HTMLDivElement>(null)

  const [moveName, setMoveName] = useState('custom_move')
  const [duration, setDuration] = useState(0.65)
  const [u, setU] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(0.5)
  const [distance, setDistance] = useState(1.2)
  const [dummyDown, setDummyDown] = useState(false)
  const [envKey, setEnvKey] = useState<EnvPresetKey>('underground')
  const [activeGroup, setActiveGroup] = useState<JointGroupId>('rightLeg')
  const [stanceFoot, setStanceFoot] = useState<StanceFoot>('left')
  const [copyStatus, setCopyStatus] = useState<string | null>(null)

  const [currentPose, setCurrentPose] = useState<PoseData>(() => defaultIdlePose())
  const [keyframes, setKeyframes] = useState<Keyframe[]>(() => [
    { id: 'kf_start', u: 0, stanceFoot: 'left', pose: defaultIdlePose() },
    { id: 'kf_end', u: 1, stanceFoot: 'left', pose: defaultIdlePose() },
  ])

  // Refs for 60fps loop
  const playingRef = useRef(playing)
  playingRef.current = playing
  const uRef = useRef(u)
  uRef.current = u
  const durRef = useRef(duration)
  durRef.current = duration
  const speedRef = useRef(speed)
  speedRef.current = speed
  const distRef = useRef(distance)
  distRef.current = distance
  const dummyDownRef = useRef(dummyDown)
  dummyDownRef.current = dummyDown
  const envRef = useRef(envKey)
  envRef.current = envKey
  const poseRef = useRef(currentPose)
  poseRef.current = currentPose
  const stanceFootRef = useRef(stanceFoot)
  stanceFootRef.current = stanceFoot
  const keyframesRef = useRef(keyframes)
  keyframesRef.current = keyframes
  const rigRef = useRef<BoxerRig | null>(null)

  const updatePose = (updater: (p: PoseData) => void) => {
    setPlaying(false)
    setCurrentPose((prev) => {
      const next = clonePose(prev)
      updater(next)
      // Auto-update keyframe if we are sitting directly on one
      const curU = uRef.current
      setKeyframes((kfs) =>
        kfs.map((kf) =>
          Math.abs(kf.u - curU) < 0.015 ? { ...kf, pose: clonePose(next) } : kf
        )
      )
      return next
    })
  }

  const scrubTo = (nextU: number) => {
    const clamped = Math.max(0, Math.min(1, round3(nextU)))
    setPlaying(false)
    setU(clamped)
    const interp = interpolateKeyframes(keyframesRef.current, clamped)
    setCurrentPose(clonePose(interp.pose))
    setStanceFoot(interp.stanceFoot)
  }

  const captureKeyframe = () => {
    const curU = round3(uRef.current)
    const snap = clonePose(poseRef.current)
    setKeyframes((prev) => {
      const existingIdx = prev.findIndex((k) => Math.abs(k.u - curU) < 0.015)
      if (existingIdx >= 0) {
        const copy = [...prev]
        copy[existingIdx] = {
          ...copy[existingIdx],
          u: curU,
          stanceFoot: stanceFootRef.current,
          pose: snap,
        }
        return copy.sort((a, b) => a.u - b.u)
      }
      return [
        ...prev,
        {
          id: `kf_${Date.now()}`,
          u: curU,
          stanceFoot: stanceFootRef.current,
          pose: snap,
        },
      ].sort((a, b) => a.u - b.u)
    })
  }

  const deleteKeyframeAtCurrentU = () => {
    const curU = uRef.current
    setKeyframes((prev) => {
      if (prev.length <= 1) return prev
      return prev.filter((k) => Math.abs(k.u - curU) >= 0.015)
    })
  }

  const resetCurrentPoseToIdle = () => {
    const idle = defaultIdlePose()
    if (rigRef.current) {
      applyBoxerPose(rigRef.current, 0, 'idle_guard', 1, undefined, undefined, {
        stanceSign: 1,
      })
      const sampled = samplePoseFromRig(rigRef.current)
      setCurrentPose(sampled)
      return
    }
    setCurrentPose(idle)
  }

  const buildExportJson = () => {
    const sorted = [...keyframes].sort((a, b) => a.u - b.u)
    return JSON.stringify(
      {
        moveName,
        durationSec: duration,
        targetDistanceM: distance,
        dummyDown,
        keyframes: sorted.map((kf) => ({
          u: round3(kf.u),
          stanceFoot: kf.stanceFoot,
          pose: kf.pose,
        })),
      },
      null,
      2
    )
  }

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(buildExportJson())
      setCopyStatus('Copied!')
      setTimeout(() => setCopyStatus(null), 1800)
    } catch {
      setCopyStatus('Copy failed')
      setTimeout(() => setCopyStatus(null), 1800)
    }
  }

  const handleDownloadJson = () => {
    const blob = new Blob([buildExportJson()], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${moveName || 'animation'}_keyframes.json`
    a.click()
    URL.revokeObjectURL(url)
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
    camera.position.set(0, 1.85, 3.4)
    scene.add(camera)

    const director = new DirectorBot({
      scene,
      camera,
      renderer,
      canvasY: CANVAS_Y,
      arenaRadius: ARENA_RADIUS,
      initialEnv: envRef.current,
    })

    const profile = PARTICIPANTS[0]
    const rig = buildBoxer(scene, profile.archetype)
    rigRef.current = rig
    director.registerFighter(rig)
    const pin: FootPinState = createFootPinState(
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

    let simTime = 0
    let appliedEnv = envRef.current
    let lastFrame = performance.now()
    let lastUiSync = 0

    const animate = (now: number) => {
      if (cancelled) return
      raf = requestAnimationFrame(animate)

      const rawDt = Math.min((now - lastFrame) / 1000, 0.05)
      lastFrame = now
      simTime += rawDt

      if (envRef.current !== appliedEnv) {
        appliedEnv = envRef.current
        director.setEnvironment(appliedEnv)
      }

      const halfD = Math.max(0.4, Math.min(1.6, distRef.current * 0.5))
      pin.worldPos.set(-halfD, FLOOR_SURFACE_Y, 0)
      pin.hasLockedFoot = false
      dummyPin.worldPos.set(halfD, FLOOR_SURFACE_Y, 0)
      dummyPin.hasLockedFoot = false

      // Dummy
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

      // Active fighter pose: playback interpolation vs manual posing
      let activePose = poseRef.current
      let activeFoot = stanceFootRef.current

      if (playingRef.current) {
        const nextU = (uRef.current + (rawDt * speedRef.current) / Math.max(0.1, durRef.current)) % 1
        uRef.current = nextU
        const interp = interpolateKeyframes(keyframesRef.current, nextU)
        activePose = interp.pose
        activeFoot = interp.stanceFoot
        if (now - lastUiSync > 50) {
          lastUiSync = now
          setU(nextU)
        }
      }

      applyPoseDataToRig(rig, activePose)
      pinStanceFootAndGround(
        rig,
        activeFoot,
        pin,
        FLOOR_SURFACE_Y,
        RING_WALK_LIMIT,
        Math.PI * 0.5,
        1
      )

      director.update(rawDt, simTime, {
        fighterA: rig,
        fighterB: dummyRig,
        cameraMode: 'free',
        isDefenderDown: dummyDownRef.current,
        cutIndex: 0,
      })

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
      window.removeEventListener('resize', onResize)
      director.dispose()
      renderer.dispose()
      mount.innerHTML = ''
    }
  }, [])

  const isOnKeyframe = keyframes.some((k) => Math.abs(k.u - u) < 0.015)

  return (
    <div className="fixed inset-0 z-[9999] w-screen h-[100dvh] bg-black overflow-hidden font-sans select-none text-white">
      <div ref={mountRef} className="w-full h-full cursor-grab" />

      {/* Top Bar: Move Info + Export */}
      <div className="absolute top-4 left-4 right-4 flex flex-wrap items-center justify-between gap-3 z-10 pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-3 bg-black/80 backdrop-blur-md border border-amber-500/40 rounded-xl px-4 py-2">
          <div>
            <div className="text-[10px] font-black tracking-[0.2em] text-amber-400 uppercase">
              URC KEYFRAME ANIMATOR
            </div>
            <div className="flex items-center gap-2 mt-1">
              <input
                value={moveName}
                onChange={(e) => setMoveName(e.target.value)}
                className="bg-slate-900 border border-white/20 rounded px-2 py-0.5 text-xs font-mono text-white w-36"
                placeholder="move_name"
              />
              <label className="text-[11px] text-slate-300 flex items-center gap-1">
                Dur(s):
                <input
                  type="number"
                  step={0.05}
                  min={0.15}
                  max={3}
                  value={duration}
                  onChange={(e) => setDuration(Number(e.target.value) || 0.6)}
                  className="w-14 bg-slate-900 border border-white/20 rounded px-1.5 py-0.5 text-xs font-mono text-white"
                />
              </label>
            </div>
          </div>
        </div>

        <div className="pointer-events-auto flex flex-wrap items-center gap-2 bg-black/80 backdrop-blur-md border border-white/15 rounded-xl px-3 py-2">
          <button
            onClick={() => setDummyDown((d) => !d)}
            className={`px-2.5 py-1 rounded-md text-xs font-bold border ${
              dummyDown
                ? 'bg-red-600 text-white border-red-300'
                : 'bg-slate-800 text-slate-200 border-white/15'
            }`}
          >
            Dummy: {dummyDown ? 'ON MAT' : 'STANDING'}
          </button>
          <button
            onClick={() =>
              setEnvKey((prev) => ENV_ORDER[(ENV_ORDER.indexOf(prev) + 1) % ENV_ORDER.length])
            }
            className="px-2.5 py-1 rounded-md text-xs font-bold bg-slate-800 text-sky-400 border border-sky-600/50"
          >
            Env: {ENV_PRESETS[envKey].label}
          </button>
          <button
            onClick={handleCopyJson}
            className="px-3 py-1 rounded-md text-xs font-black bg-purple-600 hover:bg-purple-500 text-white"
          >
            {copyStatus ?? 'Copy JSON'}
          </button>
          <button
            onClick={handleDownloadJson}
            className="px-3 py-1 rounded-md text-xs font-black bg-emerald-500 hover:bg-emerald-400 text-black"
          >
            Download JSON
          </button>
        </div>
      </div>

      {/* Left Panel: Joint Pose Controls */}
      <div className="absolute left-4 top-24 bottom-28 w-72 bg-black/85 backdrop-blur-md border border-white/15 rounded-xl p-3 flex flex-col gap-3 z-10">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-black uppercase tracking-widest text-amber-400">
            POSE JOINTS
          </span>
          <button
            onClick={resetCurrentPoseToIdle}
            className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-white/15"
          >
            Reset to Idle
          </button>
        </div>

        {/* Body Part Tabs */}
        <div className="grid grid-cols-2 gap-1">
          {JOINT_GROUPS.map((g) => (
            <button
              key={g.id}
              onClick={() => setActiveGroup(g.id)}
              className={`px-2 py-1.5 rounded-lg text-[11px] font-bold transition ${
                activeGroup === g.id
                  ? 'bg-amber-500 text-black'
                  : 'bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              {g.label}
            </button>
          ))}
        </div>

        {/* Sliders for Selected Body Part */}
        <div className="space-y-3 overflow-y-auto pr-1 flex-1">
          {activeGroup === 'hips' && (
            <>
              <SliderRow label="Hip Pos X" value={currentPose.hipPos.x} min={-0.6} max={0.6} onChange={(v) => updatePose((p) => { p.hipPos.x = v })} />
              <SliderRow label="Hip Pos Y (Height)" value={currentPose.hipPos.y} min={0.2} max={1.3} onChange={(v) => updatePose((p) => { p.hipPos.y = v })} />
              <SliderRow label="Hip Pos Z (Step)" value={currentPose.hipPos.z} min={-0.6} max={0.8} onChange={(v) => updatePose((p) => { p.hipPos.z = v })} />
              <div className="border-t border-white/10 pt-2" />
              <SliderRow label="Hips Rot X (Pitch)" value={currentPose.hips.x} min={-1.8} max={1.8} onChange={(v) => updatePose((p) => { p.hips.x = v })} />
              <SliderRow label="Hips Rot Y (Twist)" value={currentPose.hips.y} min={-2.5} max={2.5} onChange={(v) => updatePose((p) => { p.hips.y = v })} />
              <SliderRow label="Hips Rot Z (Lean)" value={currentPose.hips.z} min={-1.5} max={1.5} onChange={(v) => updatePose((p) => { p.hips.z = v })} />
            </>
          )}

          {activeGroup === 'spine' && (
            <>
              <SliderRow label="Lower Spine X" value={currentPose.lowerSpine.x} min={-1.2} max={1.2} onChange={(v) => updatePose((p) => { p.lowerSpine.x = v })} />
              <SliderRow label="Lower Spine Y" value={currentPose.lowerSpine.y} min={-1.2} max={1.2} onChange={(v) => updatePose((p) => { p.lowerSpine.y = v })} />
              <SliderRow label="Lower Spine Z" value={currentPose.lowerSpine.z} min={-1.2} max={1.2} onChange={(v) => updatePose((p) => { p.lowerSpine.z = v })} />
              <div className="border-t border-white/10 pt-2" />
              <SliderRow label="Chest X" value={currentPose.chest.x} min={-1.2} max={1.2} onChange={(v) => updatePose((p) => { p.chest.x = v })} />
              <SliderRow label="Chest Y" value={currentPose.chest.y} min={-1.5} max={1.5} onChange={(v) => updatePose((p) => { p.chest.y = v })} />
              <SliderRow label="Chest Z" value={currentPose.chest.z} min={-1.2} max={1.2} onChange={(v) => updatePose((p) => { p.chest.z = v })} />
              <div className="border-t border-white/10 pt-2" />
              <SliderRow label="Neck X" value={currentPose.neck.x} min={-1.0} max={1.0} onChange={(v) => updatePose((p) => { p.neck.x = v })} />
              <SliderRow label="Neck Y" value={currentPose.neck.y} min={-1.5} max={1.5} onChange={(v) => updatePose((p) => { p.neck.y = v })} />
              <SliderRow label="Neck Z" value={currentPose.neck.z} min={-1.0} max={1.0} onChange={(v) => updatePose((p) => { p.neck.z = v })} />
            </>
          )}

          {activeGroup === 'leftArm' && (
            <>
              <SliderRow label="L-Shoulder X" value={currentPose.leftShoulder.x} min={-3.1} max={1.6} onChange={(v) => updatePose((p) => { p.leftShoulder.x = v })} />
              <SliderRow label="L-Shoulder Y" value={currentPose.leftShoulder.y} min={-2.0} max={2.0} onChange={(v) => updatePose((p) => { p.leftShoulder.y = v })} />
              <SliderRow label="L-Shoulder Z" value={currentPose.leftShoulder.z} min={-2.0} max={2.5} onChange={(v) => updatePose((p) => { p.leftShoulder.z = v })} />
              <div className="border-t border-white/10 pt-2" />
              <SliderRow label="L-Elbow Bend (X)" value={currentPose.leftElbowX} min={-2.6} max={0.1} onChange={(v) => updatePose((p) => { p.leftElbowX = v })} />
            </>
          )}

          {activeGroup === 'rightArm' && (
            <>
              <SliderRow label="R-Shoulder X" value={currentPose.rightShoulder.x} min={-3.1} max={1.6} onChange={(v) => updatePose((p) => { p.rightShoulder.x = v })} />
              <SliderRow label="R-Shoulder Y" value={currentPose.rightShoulder.y} min={-2.0} max={2.0} onChange={(v) => updatePose((p) => { p.rightShoulder.y = v })} />
              <SliderRow label="R-Shoulder Z" value={currentPose.rightShoulder.z} min={-2.5} max={2.0} onChange={(v) => updatePose((p) => { p.rightShoulder.z = v })} />
              <div className="border-t border-white/10 pt-2" />
              <SliderRow label="R-Elbow Bend (X)" value={currentPose.rightElbowX} min={-2.6} max={0.1} onChange={(v) => updatePose((p) => { p.rightElbowX = v })} />
            </>
          )}

          {activeGroup === 'leftLeg' && (
            <>
              <SliderRow label="L-Hip X (Lift)" value={currentPose.leftHip.x} min={-2.4} max={1.6} onChange={(v) => updatePose((p) => { p.leftHip.x = v })} />
              <SliderRow label="L-Hip Y (Roll)" value={currentPose.leftHip.y} min={-2.0} max={2.0} onChange={(v) => updatePose((p) => { p.leftHip.y = v })} />
              <SliderRow label="L-Hip Z (Side)" value={currentPose.leftHip.z} min={-2.0} max={1.6} onChange={(v) => updatePose((p) => { p.leftHip.z = v })} />
              <div className="border-t border-white/10 pt-2" />
              <SliderRow label="L-Knee Bend (X)" value={currentPose.leftKneeX} min={-0.1} max={2.5} onChange={(v) => updatePose((p) => { p.leftKneeX = v })} />
              <SliderRow label="L-Ankle (X)" value={currentPose.leftAnkleX} min={-1.2} max={1.2} onChange={(v) => updatePose((p) => { p.leftAnkleX = v })} />
            </>
          )}

          {activeGroup === 'rightLeg' && (
            <>
              <SliderRow label="R-Hip X (Lift)" value={currentPose.rightHip.x} min={-2.4} max={1.6} onChange={(v) => updatePose((p) => { p.rightHip.x = v })} />
              <SliderRow label="R-Hip Y (Roll)" value={currentPose.rightHip.y} min={-2.0} max={2.0} onChange={(v) => updatePose((p) => { p.rightHip.y = v })} />
              <SliderRow label="R-Hip Z (Side)" value={currentPose.rightHip.z} min={-1.6} max={2.0} onChange={(v) => updatePose((p) => { p.rightHip.z = v })} />
              <div className="border-t border-white/10 pt-2" />
              <SliderRow label="R-Knee Bend (X)" value={currentPose.rightKneeX} min={-0.1} max={2.5} onChange={(v) => updatePose((p) => { p.rightKneeX = v })} />
              <SliderRow label="R-Ankle (X)" value={currentPose.rightAnkleX} min={-1.2} max={1.2} onChange={(v) => updatePose((p) => { p.rightAnkleX = v })} />
            </>
          )}
        </div>

        {/* Stance Foot & Dummy Distance */}
        <div className="border-t border-white/10 pt-2 space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-400">Pinned Foot:</span>
            <div className="flex gap-1">
              {(['left', 'right', 'none'] as StanceFoot[]).map((f) => (
                <button
                  key={f}
                  onClick={() => setStanceFoot(f)}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                    stanceFoot === f ? 'bg-sky-500 text-black' : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>
          <SliderRow label="Dummy Distance (m)" value={distance} min={0.7} max={2.2} step={0.05} onChange={setDistance} />
        </div>
      </div>

      {/* Bottom Timeline & Keyframe Bar */}
      <div className="absolute bottom-4 left-4 right-4 bg-black/85 backdrop-blur-md border border-white/15 rounded-xl px-4 py-3 z-10 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setPlaying((p) => !p)}
              className={`px-3 py-1 rounded-md text-xs font-black ${
                playing ? 'bg-amber-500 text-black' : 'bg-emerald-600 text-white'
              }`}
            >
              {playing ? 'Pause' : 'Play'}
            </button>
            <button
              onClick={captureKeyframe}
              className="px-3 py-1 rounded-md text-xs font-black bg-sky-600 hover:bg-sky-500 text-white"
            >
              {isOnKeyframe ? 'Update Keyframe' : `+ Add Keyframe (u=${u.toFixed(2)})`}
            </button>
            <button
              onClick={deleteKeyframeAtCurrentU}
              disabled={!isOnKeyframe || keyframes.length <= 1}
              className="px-2.5 py-1 rounded-md text-xs font-bold bg-red-900/70 hover:bg-red-800 disabled:opacity-35 text-red-200 border border-red-500/40"
            >
              Delete KF
            </button>
          </div>

          <div className="flex items-center gap-3 text-xs">
            <span className="font-mono text-amber-300">
              u = {u.toFixed(2)} ({(u * duration).toFixed(2)}s / {duration.toFixed(2)}s)
            </span>
            <label className="flex items-center gap-1.5 text-slate-300">
              Speed:
              <select
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))}
                className="bg-slate-900 border border-white/15 rounded px-1.5 py-0.5 text-xs text-white"
              >
                <option value={0.25}>0.25x</option>
                <option value={0.5}>0.5x</option>
                <option value={1}>1.0x</option>
              </select>
            </label>
          </div>
        </div>

        {/* Scrubber + Keyframe Diamonds */}
        <div className="relative pt-3 pb-1">
          <div className="absolute top-0 left-0 right-0 h-3 pointer-events-none">
            {keyframes.map((kf) => (
              <button
                key={kf.id}
                onClick={() => scrubTo(kf.u)}
                title={`Jump to u=${kf.u.toFixed(2)}`}
                style={{ left: `${kf.u * 100}%` }}
                className={`pointer-events-auto absolute -translate-x-1/2 w-3 h-3 rotate-45 border transition ${
                  Math.abs(kf.u - u) < 0.015
                    ? 'bg-amber-400 border-white scale-110'
                    : 'bg-sky-500 border-sky-200 hover:bg-amber-300'
                }`}
              />
            ))}
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={u}
            onChange={(e) => scrubTo(Number(e.target.value))}
            className="w-full accent-amber-400"
          />
        </div>
      </div>
    </div>
  )
}