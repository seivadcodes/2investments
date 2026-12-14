'use client'

import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { BoxerRig } from '../../boxing/types'
import { PARTICIPANTS } from '../../boxing/characters'
import { buildBoxer } from '../../boxing/buildBoxer'
import { enforceFloorContact } from '../../boxing/ik'
import { applyKnockdownFallPose } from '../../boxing/animations'
import { applyClipPose, fetchAllArenaClips, RawClipData } from '../../boxing/clipPlayer'

const CANVAS_Y = 0.25
const FLOOR_SURFACE_Y = CANVAS_Y + 0.02
const ARENA_RADIUS = 4.5
// Octagon corners are at i*PI/4 + PI/8, so the 8 flat wall normals are at k*PI/4
const WALL_APOTHEM = ARENA_RADIUS * Math.cos(Math.PI / 8) // ~4.157m
const WALL_NORMALS: { nx: number; nz: number }[] = Array.from({ length: 8 }, (_, k) => {
  const a = (k * Math.PI) / 4
  return { nx: Math.cos(a), nz: Math.sin(a) }
})

const _tmpPos = new THREE.Vector3()
const _tmpQuat = new THREE.Quaternion()
const _localNormal = new THREE.Vector3()

/**
 * UFC Cage Slump Solver:
 * - Stops pelvis/feet at the 8 flat octagon walls without piercing.
 * - When the chest/head/shoulders hit the fence, folds the spine & neck
 *   against the cage instead of sliding the fighter's feet across the mat.
 */
function enforceOctagonCageContact(rig: BoxerRig, floorY: number, wallMargin = 0.16) {
  const limit = WALL_APOTHEM - wallMargin

  // 1. Keep hips & feet strictly inside the octagon
  rig.root.updateMatrixWorld(true)
  const baseNodes = [rig.hips, rig.leftHeel, rig.rightHeel, rig.leftToe, rig.rightToe]
  let rootPushX = 0
  let rootPushZ = 0

  for (const w of WALL_NORMALS) {
    let maxPen = 0
    for (const node of baseNodes) {
      node.getWorldPosition(_tmpPos)
      const pen = _tmpPos.x * w.nx + _tmpPos.z * w.nz - limit
      if (pen > maxPen) maxPen = pen
    }
    if (maxPen > 0) {
      rootPushX -= w.nx * maxPen
      rootPushZ -= w.nz * maxPen
    }
  }

  if (rootPushX !== 0 || rootPushZ !== 0) {
    rig.root.position.x += rootPushX
    rig.root.position.z += rootPushZ
    rig.root.updateMatrixWorld(true)
  }

  // 2. Fold upper body (lowerSpine, chest, neck) away from any penetrated wall
  const upperNodes = [rig.chest, rig.headTop, rig.leftShoulder, rig.rightShoulder]
  const maxFoldRad = 1.25

  for (let iter = 0; iter < 6; iter++) {
    let worstPen = 0
    let worstNx = 0
    let worstNz = 0

    for (const w of WALL_NORMALS) {
      for (const node of upperNodes) {
        node.getWorldPosition(_tmpPos)
        const pen = _tmpPos.x * w.nx + _tmpPos.z * w.nz - limit
        if (pen > worstPen) {
          worstPen = pen
          worstNx = w.nx
          worstNz = w.nz
        }
      }
    }

    if (worstPen <= 0.004) break

    // Transform the wall's outward normal into the fighter's hips local space
    rig.hips.getWorldQuaternion(_tmpQuat).invert()
    _localNormal.set(worstNx, 0, worstNz).applyQuaternion(_tmpQuat)

    // Pitch forward/back (+X pitches forward, -X pitches back) and side-bend (Z)
    const gain = Math.min(0.45, worstPen * 2.1)
    const pitchDelta = -_localNormal.z * gain
    const rollDelta = _localNormal.x * gain * 0.65

    const prevSpineX = rig.lowerSpine.rotation.x
    const prevChestX = rig.chest.rotation.x

    rig.lowerSpine.rotation.x = THREE.MathUtils.clamp(
      rig.lowerSpine.rotation.x + pitchDelta * 0.55,
      -maxFoldRad,
      maxFoldRad
    )
    rig.chest.rotation.x = THREE.MathUtils.clamp(
      rig.chest.rotation.x + pitchDelta * 0.45,
      -maxFoldRad,
      maxFoldRad
    )
    rig.neck.rotation.x = THREE.MathUtils.clamp(
      rig.neck.rotation.x + pitchDelta * 0.35,
      -0.9,
      0.9
    )

    rig.lowerSpine.rotation.z = THREE.MathUtils.clamp(
      rig.lowerSpine.rotation.z + rollDelta * 0.5,
      -0.7,
      0.7
    )
    rig.chest.rotation.z = THREE.MathUtils.clamp(
      rig.chest.rotation.z + rollDelta * 0.5,
      -0.7,
      0.7
    )

    rig.root.updateMatrixWorld(true)

    // If spine hit its max fold limit and head still penetrates, apply tiny residual nudge
    const spineMoved =
      Math.abs(rig.lowerSpine.rotation.x - prevSpineX) +
      Math.abs(rig.chest.rotation.x - prevChestX)
    if (spineMoved < 0.002) {
      rig.root.position.x -= worstNx * worstPen * 0.6
      rig.root.position.z -= worstNz * worstPen * 0.6
      rig.root.updateMatrixWorld(true)
    }
  }

  // 3. Re-seat on the mat so folding never dips elbows/head below the floor
  enforceFloorContact(rig, floorY, true)
}

export default function CageCollisionTestPage() {
  const mountRef = useRef<HTMLDivElement>(null)

  const [clips, setClips] = useState<RawClipData[]>([])
  const [selectedClipIdx, setSelectedClipIdx] = useState(0)
  const [solverEnabled, setSolverEnabled] = useState(true)
  const [distFromCenter, setDistFromCenter] = useState(3.45)
  const [facingDeg, setFacingDeg] = useState(180) // 180 = facing center, falls backward into +X wall
  const [progress, setProgress] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [slowMo, setSlowMo] = useState(false)

  const stateRef = useRef({
    clips: [] as RawClipData[],
    selectedClipIdx: 0,
    solverEnabled: true,
    distFromCenter: 3.45,
    facingDeg: 180,
    progress: 0,
    playing: true,
    slowMo: false,
  })

  stateRef.current = {
    clips,
    selectedClipIdx,
    solverEnabled,
    distFromCenter,
    facingDeg,
    progress,
    playing,
    slowMo,
  }

  useEffect(() => {
    fetchAllArenaClips().then((all) => {
      const kds = all.filter((c) => c.category.toLowerCase() === 'knockdown')
      setClips(kds)
    })
  }, [])

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return

    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setSize(window.innerWidth, window.innerHeight)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    mount.innerHTML = ''
    mount.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x07090e)

    const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 100)
    // Position camera right near the +X cage wall so you can clearly see wall contact
    camera.position.set(2.4, 2.0, 3.6)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.target.set(3.4, 0.8, 0)
    controls.enableDamping = true
    controls.update()

    scene.add(new THREE.HemisphereLight(0x64748b, 0x0f172a, 1.1))
    const spot = new THREE.SpotLight(0xf8fafc, 65, 30, Math.PI / 3, 0.4, 1)
    spot.position.set(0, 8.5, 0)
    spot.castShadow = true
    scene.add(spot)

    // Octagon Canvas & Cage (matches DirectorBot dimensions)
    const mat = new THREE.Mesh(
      new THREE.CylinderGeometry(ARENA_RADIUS, ARENA_RADIUS, 0.02, 8),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.65 })
    )
    mat.position.y = CANVAS_Y + 0.01
    mat.receiveShadow = true
    scene.add(mat)

    const postMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.45 })
    const railMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.85, roughness: 0.3 })
    const wireMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      wireframe: true,
      transparent: true,
      opacity: 0.35,
    })

    const corners: THREE.Vector3[] = []
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + Math.PI / 8
      const px = Math.cos(ang) * ARENA_RADIUS
      const pz = Math.sin(ang) * ARENA_RADIUS
      corners.push(new THREE.Vector3(px, CANVAS_Y, pz))

      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.85, 12), postMat)
      post.position.set(px, CANVAS_Y + 0.925, pz)
      scene.add(post)
    }

    for (let i = 0; i < 8; i++) {
      const p1 = corners[i]
      const p2 = corners[(i + 1) % 8]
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

    // Spawn Kenya #01 fighter for testing
    const rig = buildBoxer(scene, PARTICIPANTS[0].archetype)

    let raf = 0
    let last = performance.now()
    let localP = 0

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      const dt = Math.min((now - last) / 1000, 0.05)
      last = now

      const st = stateRef.current
      const clip = st.clips[st.selectedClipIdx] ?? null

      if (st.playing) {
        const dur = clip ? Math.max(0.6, clip.durationSec * 0.85) : 0.8
        const speed = st.slowMo ? 0.3 : 1.0
        localP += (dt * speed) / dur
        if (localP > 1.35) localP = 0 // brief pause on mat before looping
        setProgress(Math.min(1, localP))
      } else {
        localP = st.progress
      }

      const u = Math.min(1, localP)

      // Reset root to test position right near the +X cage wall
      rig.root.position.set(st.distFromCenter, FLOOR_SURFACE_Y, 0)
      rig.root.rotation.set(0, THREE.MathUtils.degToRad(st.facingDeg) - Math.PI / 2, 0)

      if (clip) {
        applyClipPose(rig, u, clip, 1.0, 1)
      } else {
        applyKnockdownFallPose(rig, u)
      }

      if (st.solverEnabled) {
        enforceOctagonCageContact(rig, FLOOR_SURFACE_Y, 0.16)
      } else {
        enforceFloorContact(rig, FLOOR_SURFACE_Y, true)
      }

      controls.update()
      renderer.render(scene, camera)
    }

    raf = requestAnimationFrame(tick)

    const onResize = () => {
      camera.aspect = window.innerWidth / window.innerHeight
      camera.updateProjectionMatrix()
      renderer.setSize(window.innerWidth, window.innerHeight)
    }
    window.addEventListener('resize', onResize)

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', onResize)
      controls.dispose()
      renderer.dispose()
    }
  }, [])

  return (
    <div className="fixed inset-0 bg-black text-white font-sans select-none overflow-hidden">
      <div ref={mountRef} className="w-full h-full" />

      <div className="absolute top-4 left-4 w-80 bg-slate-950/90 backdrop-blur-md border border-white/15 rounded-xl p-4 space-y-3 text-xs">
        <div className="font-black text-amber-400 tracking-wider uppercase">
          UFC Cage Slump Collision Test
        </div>

        <button
          onClick={() => setSolverEnabled((v) => !v)}
          className={`w-full py-2 rounded-lg font-black uppercase tracking-wider border ${
            solverEnabled
              ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
              : 'bg-red-500/20 border-red-400 text-red-300'
          }`}
        >
          Cage Slump Solver: {solverEnabled ? 'ON (No Piercing)' : 'OFF (Raw Clip)'}
        </button>

        <div>
          <label className="flex justify-between text-slate-300 mb-1">
            <span>Distance from Center</span>
            <span className="font-mono text-amber-300">{distFromCenter.toFixed(2)}m</span>
          </label>
          <input
            type="range"
            min={2.2}
            max={3.95}
            step={0.05}
            value={distFromCenter}
            onChange={(e) => setDistFromCenter(parseFloat(e.target.value))}
            className="w-full accent-amber-400"
          />
        </div>

        <div>
          <label className="flex justify-between text-slate-300 mb-1">
            <span>Facing Angle (180° = Back to Cage)</span>
            <span className="font-mono text-amber-300">{facingDeg}°</span>
          </label>
          <input
            type="range"
            min={0}
            max={360}
            step={5}
            value={facingDeg}
            onChange={(e) => setFacingDeg(parseInt(e.target.value, 10))}
            className="w-full accent-amber-400"
          />
        </div>

        <div>
          <label className="flex justify-between text-slate-300 mb-1">
            <span>Knockdown Clip ({clips.length} loaded)</span>
          </label>
          <select
            value={selectedClipIdx}
            onChange={(e) => setSelectedClipIdx(parseInt(e.target.value, 10))}
            className="w-full bg-slate-900 border border-white/15 rounded px-2 py-1.5 text-white"
          >
            {clips.length === 0 && <option value={0}>Procedural Fallback</option>}
            {clips.map((c, idx) => (
              <option key={c.moveName} value={idx}>
                {c.moveName}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="flex justify-between text-slate-300 mb-1">
            <span>Fall Timeline</span>
            <span className="font-mono text-sky-300">{Math.round(progress * 100)}%</span>
          </label>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={progress}
            onChange={(e) => {
              setPlaying(false)
              setProgress(parseFloat(e.target.value))
            }}
            className="w-full accent-sky-400"
          />
        </div>

        <div className="flex gap-2">
          <button
            onClick={() => setPlaying((p) => !p)}
            className="flex-1 py-1.5 rounded bg-sky-600 font-bold"
          >
            {playing ? 'Pause' : 'Play'}
          </button>
          <button
            onClick={() => setSlowMo((s) => !s)}
            className={`flex-1 py-1.5 rounded font-bold ${
              slowMo ? 'bg-amber-500 text-black' : 'bg-slate-800 text-slate-200'
            }`}
          >
            {slowMo ? '0.3x Slow' : '1.0x Speed'}
          </button>
        </div>

        <div className="text-[10px] text-slate-400">
          Drag to orbit outside/inside the blue cage fence and compare Solver ON vs OFF.
        </div>
      </div>
    </div>
  )
}