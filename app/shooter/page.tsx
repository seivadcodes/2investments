'use client'
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { AnimState } from '../../boxing/types'
import { CHARACTERS } from '../../boxing/characters'
import { buildBoxer } from '../../boxing/buildBoxer'
import { createFootPinState, pinStanceFootAndGround } from '../../boxing/ik'
import { applyBoxerPose, ManualJointParams } from '../../boxing/animations'

const FLOOR_Y = 0.02
const ARENA_LIMIT = 3.1

export default function FighterTestPage() {
  const mountRef = useRef<HTMLDivElement>(null)
  const [archetypeKey, setArchetypeKey] = useState<string>('agile')
  const [animState, setAnimState] = useState<AnimState>('idle_guard')
  const [paused, setPaused] = useState(false)
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1)
  const [showSkeletonDebug, setShowSkeletonDebug] = useState(false)
  const [followCamera, setFollowCamera] = useState(true)
  const [manualOverride, setManualOverride] = useState(false)
  const [manualJoints, setManualJoints] = useState<ManualJointParams>({
    hipYaw: 0.34,
    spineTwist: -0.08,
    lateralBend: 0,
    guardHeight: 0,
    squatDepth: 0,
  })

  const stateRef = useRef<AnimState>(animState)
  const pausedRef = useRef<boolean>(paused)
  const speedRef = useRef<number>(playbackSpeed)
  const debugRef = useRef<boolean>(showSkeletonDebug)
  const followRef = useRef<boolean>(followCamera)
  const manualRef = useRef<boolean>(manualOverride)
  const jointsRef = useRef<ManualJointParams>(manualJoints)
  const resetPosTriggerRef = useRef(false)
  const stepFrameRef = useRef<number>(0)
  const cameraPresetRef = useRef<'front_34' | 'lead_side' | 'rear_side' | 'top' | null>(null)

  useEffect(() => {
    stateRef.current = animState
  }, [animState])
  useEffect(() => {
    pausedRef.current = paused
  }, [paused])
  useEffect(() => {
    speedRef.current = playbackSpeed
  }, [playbackSpeed])
  useEffect(() => {
    debugRef.current = showSkeletonDebug
  }, [showSkeletonDebug])
  useEffect(() => {
    followRef.current = followCamera
  }, [followCamera])
  useEffect(() => {
    manualRef.current = manualOverride
  }, [manualOverride])
  useEffect(() => {
    jointsRef.current = manualJoints
  }, [manualJoints])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault()
        setPaused((p) => !p)
      }
      if (e.code === 'ArrowRight') {
        setPaused(true)
        stepFrameRef.current += 1
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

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
    renderer.toneMappingExposure = 1.12
    mount.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x090c12)
    scene.fog = new THREE.FogExp2(0x090c12, 0.032)

    const camera = new THREE.PerspectiveCamera(
      38,
      window.innerWidth / window.innerHeight,
      0.1,
      100
    )
    camera.position.set(-2.35, 1.35, 0.85)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.07
    controls.target.set(0, 1.05, 0.1)
    controls.minDistance = 0.75
    controls.maxDistance = 9.5
    controls.maxPolarAngle = Math.PI / 2 - 0.02

    // Studio & Arena Lighting
    scene.add(new THREE.HemisphereLight(0x475569, 0x090d16, 0.72))

    const keyLight = new THREE.SpotLight(0xffffff, 52, 28, Math.PI / 3.2, 0.45, 1.1)
    keyLight.position.set(2.5, 6.8, 3.2)
    keyLight.castShadow = true
    keyLight.shadow.mapSize.set(2048, 2048)
    keyLight.shadow.bias = -0.0004
    scene.add(keyLight)

    const warmRim = new THREE.SpotLight(0xf59e0b, 26, 22, Math.PI / 3, 0.5, 1.2)
    warmRim.position.set(-4.0, 3.5, -3.5)
    scene.add(warmRim)

    const coolRim = new THREE.SpotLight(0x38bdf8, 22, 22, Math.PI / 3, 0.5, 1.2)
    coolRim.position.set(4.0, 3.0, -3.5)
    scene.add(coolRim)

    // Canvas Platform
    const platform = new THREE.Mesh(
      new THREE.CylinderGeometry(4.5, 4.6, 0.04, 48),
      new THREE.MeshStandardMaterial({ color: 0x171c26, roughness: 0.78 })
    )
    platform.position.y = 0
    platform.receiveShadow = true
    scene.add(platform)

    const ringBorder = new THREE.Mesh(
      new THREE.RingGeometry(3.4, 3.48, 48),
      new THREE.MeshBasicMaterial({ color: 0x991b1b, side: THREE.DoubleSide })
    )
    ringBorder.rotation.x = -Math.PI / 2
    ringBorder.position.y = FLOOR_Y + 0.001
    scene.add(ringBorder)

    const gridHelper = new THREE.GridHelper(6.8, 16, 0x334155, 0x222938)
    gridHelper.position.y = FLOOR_Y + 0.001
    scene.add(gridHelper)

    // Build selected character from shared boxing/ module
    const selectedArch = CHARACTERS[archetypeKey] ?? Object.values(CHARACTERS)[0]
    const boxer = buildBoxer(scene, selectedArch)
    const pinState = createFootPinState(FLOOR_Y)

    // Pivot Debug Markers
    const debugMarkers: THREE.Mesh[] = []
    const markerGeo = new THREE.SphereGeometry(0.026, 8, 8)
    const markerMat = new THREE.MeshBasicMaterial({ color: 0x22c55e, depthTest: false })
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(markerGeo, markerMat)
      m.visible = false
      scene.add(m)
      debugMarkers.push(m)
    }

    let lastFrame = performance.now()
    let simTime = 0
    let lastHandledStep = 0
    const prevRootPos = new THREE.Vector3()

    const animate = (now: number) => {
      if (cancelled) return
      raf = requestAnimationFrame(animate)

      const rawDt = Math.min((now - lastFrame) / 1000, 0.05)
      lastFrame = now

      if (resetPosTriggerRef.current) {
        resetPosTriggerRef.current = false
        pinState.worldPos.set(0, FLOOR_Y, 0)
        pinState.facingYaw = 0
        pinState.hasLockedFoot = false
        pinState.plantedFoot = 'none'
      }

      if (cameraPresetRef.current) {
        const p = cameraPresetRef.current
        cameraPresetRef.current = null
        const wx = pinState.worldPos.x
        const wz = pinState.worldPos.z
        controls.target.set(wx, 1.05, wz + 0.1)
        if (p === 'front_34') camera.position.set(wx - 1.45, 1.45, wz + 2.45)
        if (p === 'lead_side') camera.position.set(wx - 2.35, 1.35, wz + 0.35)
        if (p === 'rear_side') camera.position.set(wx + 2.35, 1.35, wz + 0.35)
        if (p === 'top') camera.position.set(wx, 3.6, wz + 0.45)
      }

      let activeDt = 0
      if (!pausedRef.current) {
        activeDt = rawDt * speedRef.current
        simTime += activeDt
      } else if (stepFrameRef.current !== lastHandledStep) {
        lastHandledStep = stepFrameRef.current
        activeDt = (1 / 60) * speedRef.current
        simTime += activeDt
      }

      prevRootPos.copy(pinState.worldPos)

      const blendRate =
        pausedRef.current && activeDt === 0 ? 1 : Math.min(1, Math.max(activeDt, 0.016) * 16)

      const activeStanceFoot = applyBoxerPose(boxer, simTime, stateRef.current, blendRate, {
        enabled: manualRef.current,
        joints: jointsRef.current,
      })
      pinStanceFootAndGround(boxer, activeStanceFoot, pinState, FLOOR_Y, ARENA_LIMIT)

      if (followRef.current) {
        const delta = pinState.worldPos.clone().sub(prevRootPos)
        controls.target.add(delta)
        camera.position.add(delta)
      }

      const jointsToShow = [
        boxer.hips,
        boxer.lowerSpine,
        boxer.chest,
        boxer.leftShoulder,
        boxer.leftElbow,
        boxer.rightShoulder,
        boxer.rightElbow,
        boxer.leftKnee,
        boxer.rightKnee,
        boxer.leftAnkle,
      ]
      jointsToShow.forEach((j, idx) => {
        debugMarkers[idx].visible = debugRef.current
        if (debugRef.current) {
          j.getWorldPosition(debugMarkers[idx].position)
        }
      })

      controls.update()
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
      controls.dispose()
      renderer.dispose()
      mount.innerHTML = ''
    }
  }, [archetypeKey])

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: '#090c12',
        color: '#f8fafc',
        fontFamily: 'system-ui, -apple-system, sans-serif',
      }}
    >
      <div ref={mountRef} style={{ width: '100%', height: '100%' }} />

      {/* Left Control Panel */}
      <div
        style={{
          position: 'absolute',
          top: 20,
          left: 20,
          width: 295,
          background: 'rgba(13, 17, 26, 0.92)',
          backdropFilter: 'blur(10px)',
          border: '1px solid rgba(255,255,255,0.14)',
          borderRadius: 12,
          padding: 16,
          display: 'flex',
          flexDirection: 'column',
          gap: 11,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 12, fontWeight: 800, color: '#f59e0b', letterSpacing: '0.06em' }}>
            POWER BOXER TESTBED
          </span>
          <span style={{ fontSize: 10, color: '#94a3b8' }}>SPACE: PAUSE</span>
        </div>

        <div style={{ display: 'flex', gap: 6 }}>
          <button
            onClick={() => setPaused((p) => !p)}
            style={{
              flex: 1.4,
              padding: '8px 10px',
              borderRadius: 8,
              border: 'none',
              background: paused ? '#22c55e' : '#ef4444',
              color: '#fff',
              fontSize: 12,
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            {paused ? '▶ Resume' : '⏸ Pause Frame'}
          </button>
          <button
            onClick={() => {
              setPaused(true)
              stepFrameRef.current += 1
            }}
            style={{
              flex: 1,
              padding: '8px 10px',
              borderRadius: 8,
              border: '1px solid #475569',
              background: '#1e293b',
              color: '#f8fafc',
              fontSize: 11,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Step +1F →
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
          {(
            [
              ['front_34', 'Cam: Front 3/4'],
              ['lead_side', 'Cam: Lead Side'],
              ['rear_side', 'Cam: Rear Side'],
              ['top', 'Cam: Footwork Top'],
            ] as const
          ).map(([preset, label]) => (
            <button
              key={preset}
              onClick={() => {
                cameraPresetRef.current = preset
              }}
              style={{
                padding: '5px 7px',
                borderRadius: 6,
                border: '1px solid #334155',
                background: '#0f172a',
                color: '#cbd5e1',
                fontSize: 11,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Dynamic Character Switcher (Reads directly from CHARACTERS) */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {Object.entries(CHARACTERS).map(([key, arch]) => (
            <button
              key={key}
              onClick={() => setArchetypeKey(key)}
              style={{
                flex: '1 1 45%',
                padding: '6px 8px',
                borderRadius: 8,
                border: archetypeKey === key ? '1px solid #f59e0b' : '1px solid #334155',
                background: archetypeKey === key ? '#b45309' : '#1e293b',
                color: '#fff',
                fontSize: 11,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {arch.name.split(' (')[0]}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontSize: 11, color: '#94a3b8', fontWeight: 700 }}>TECHNIQUES & FOOTWORK</span>
          {(
            [
              ['idle_guard', '1. Balanced Guard (Pendulum Rhythm)'],
              ['walk_natural', '2. Natural Walk (Forward Stride)'],
              ['power_jab', '3. Power Step-In Jab (Ramrod)'],
              ['jab_cross', '4. Heavy 1–2 Jab → Cross'],
              ['strafe_left', '5. Step-Drag Left (Circle Outside)'],
              ['strafe_right', '6. Step-Drag Right (Circle Inside)'],
              ['sprint_burst', '7. Sprint / Explosive Burst'],
              ['slip_hook', '8. Outside Slip → Arcing Lead Hook'],
            ] as [AnimState, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => {
                setManualOverride(false)
                setAnimState(id)
              }}
              style={{
                textAlign: 'left',
                padding: '6px 10px',
                borderRadius: 7,
                border: !manualOverride && animState === id ? '1px solid #ef4444' : '1px solid #1e293b',
                background: !manualOverride && animState === id ? '#dc2626' : '#151c2c',
                color: '#f8fafc',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 5,
            paddingTop: 6,
            borderTop: '1px solid #1e293b',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
            <span style={{ color: '#94a3b8' }}>Playback Speed</span>
            <span style={{ fontFamily: 'monospace', color: '#facc15' }}>
              {playbackSpeed.toFixed(2)}x
            </span>
          </div>
          <input
            type="range"
            min={0.1}
            max={1.5}
            step={0.05}
            value={playbackSpeed}
            onChange={(e) => setPlaybackSpeed(parseFloat(e.target.value))}
          />

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginTop: 2,
            }}
          >
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={followCamera}
                onChange={(e) => setFollowCamera(e.target.checked)}
              />
              Track Boxer
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={showSkeletonDebug}
                onChange={(e) => setShowSkeletonDebug(e.target.checked)}
              />
              Show Pivots
            </label>
          </div>

          <button
            onClick={() => {
              resetPosTriggerRef.current = true
            }}
            style={{
              marginTop: 2,
              padding: '5px 8px',
              borderRadius: 7,
              border: '1px solid #334155',
              background: '#1e293b',
              color: '#e2e8f0',
              fontSize: 11,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Re-Center on Canvas
          </button>
        </div>
      </div>

      {/* Right Panel: Joint Inspector */}
      <div
        style={{
          position: 'absolute',
          top: 20,
          right: 20,
          width: 245,
          background: 'rgba(13, 17, 26, 0.9)',
          backdropFilter: 'blur(10px)',
          border: '1px solid rgba(255,255,255,0.12)',
          borderRadius: 12,
          padding: 14,
          display: 'flex',
          flexDirection: 'column',
          gap: 9,
          fontSize: 12,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontWeight: 800, fontSize: 11, color: '#38bdf8' }}>JOINT INSPECTOR</span>
          <button
            onClick={() => setManualOverride((m) => !m)}
            style={{
              background: manualOverride ? '#0284c7' : '#1e293b',
              color: '#fff',
              border: '1px solid #38bdf8',
              borderRadius: 6,
              padding: '3px 8px',
              fontSize: 11,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {manualOverride ? 'Active' : 'Enable'}
          </button>
        </div>

        {(
          [
            ['hipYaw', 'Hip Angle', -1.2, 1.2],
            ['spineTwist', 'Torso Twist', -1.2, 1.2],
            ['lateralBend', 'Lateral Flex', -0.6, 0.6],
            ['guardHeight', 'Guard Height', -0.4, 0.5],
            ['squatDepth', 'Knee Bend', 0, 0.28],
          ] as [keyof ManualJointParams, string, number, number][]
        ).map(([key, label, min, max]) => (
          <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#cbd5e1' }}>
              <span>{label}</span>
              <span style={{ fontFamily: 'monospace' }}>{manualJoints[key].toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={min}
              max={max}
              step={0.02}
              value={manualJoints[key]}
              onChange={(e) => {
                setManualOverride(true)
                setManualJoints((prev) => ({ ...prev, [key]: parseFloat(e.target.value) }))
              }}
            />
          </div>
        ))}
      </div>
    </div>
  )
}