'use client'

import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { BoxerRig } from '../../boxing/types'
import { PARTICIPANTS } from '../../boxing/characters'
import { buildBoxer } from '../../boxing/buildBoxer'
import { enforceFloorContact } from '../../boxing/ik'
import { applyBoxerPose } from '../../boxing/animations'
import { applyClipPose, fetchAllArenaClips, RawClipData } from '../../boxing/clipPlayer'

const CANVAS_Y = 0.25
const FLOOR_SURFACE_Y = CANVAS_Y + 0.02
const ARENA_RADIUS = 4.5
const WALL_APOTHEM = ARENA_RADIUS * Math.cos(Math.PI / 8) // ~4.157m distance from center to flat fence

const WALL_NORMALS: { nx: number; nz: number }[] = Array.from({ length: 8 }, (_, k) => {
  const a = (k * Math.PI) / 4
  return { nx: Math.cos(a), nz: Math.sin(a) }
})

const POST_POSITIONS: { x: number; z: number }[] = Array.from({ length: 8 }, (_, i) => {
  const ang = (i / 8) * Math.PI * 2 + Math.PI / 8
  return { x: Math.cos(ang) * ARENA_RADIUS, z: Math.sin(ang) * ARENA_RADIUS }
})

// ============================================================================
// VERLET / PBD COLLIDER RAGDOLL SYSTEM
// ============================================================================
type ParticleKey =
  | 'pelvis'
  | 'chest'
  | 'neck'
  | 'head'
  | 'lShoulder'
  | 'rShoulder'
  | 'lElbow'
  | 'rElbow'
  | 'lWrist'
  | 'rWrist'
  | 'lHip'
  | 'rHip'
  | 'lKnee'
  | 'rKnee'
  | 'lAnkle'
  | 'rAnkle'

interface VerletParticle {
  key: ParticleKey
  pos: THREE.Vector3
  prevPos: THREE.Vector3
  radius: number
  invMass: number
  grounded: boolean
}

interface DistanceConstraint {
  a: ParticleKey
  b: ParticleKey
  restLen: number
  stiffness: number
}

interface RagdollState {
  active: boolean
  elapsed: number
  particles: Record<ParticleKey, VerletParticle>
  constraints: DistanceConstraint[]
}

const PARTICLE_RADII: Record<ParticleKey, number> = {
  pelvis: 0.16,
  chest: 0.17,
  neck: 0.11,
  head: 0.14,
  lShoulder: 0.12,
  rShoulder: 0.12,
  lElbow: 0.085,
  rElbow: 0.085,
  lWrist: 0.075,
  rWrist: 0.075,
  lHip: 0.11,
  rHip: 0.11,
  lKnee: 0.095,
  rKnee: 0.095,
  lAnkle: 0.085,
  rAnkle: 0.085,
}

const ALL_KEYS = Object.keys(PARTICLE_RADII) as ParticleKey[]

function sampleRigWorldPoints(rig: BoxerRig): Record<ParticleKey, THREE.Vector3> {
  rig.root.updateMatrixWorld(true)
  const getPos = (obj: THREE.Object3D) => {
    const v = new THREE.Vector3()
    obj.getWorldPosition(v)
    return v
  }
  return {
    pelvis: getPos(rig.hips),
    chest: getPos(rig.chest),
    neck: getPos(rig.neck),
    head: getPos(rig.headTop),
    lShoulder: getPos(rig.leftShoulder),
    rShoulder: getPos(rig.rightShoulder),
    lElbow: getPos(rig.leftElbow),
    rElbow: getPos(rig.rightElbow),
    lWrist: getPos(rig.leftWrist),
    rWrist: getPos(rig.rightWrist),
    lHip: getPos(rig.leftHip),
    rHip: getPos(rig.rightHip),
    lKnee: getPos(rig.leftKnee),
    rKnee: getPos(rig.rightKnee),
    lAnkle: getPos(rig.leftAnkle),
    rAnkle: getPos(rig.rightAnkle),
  }
}

function createRagdollFromRig(
  rig: BoxerRig,
  impulseDir: THREE.Vector3,
  knockbackSpeed: number,
  upwardPop: number
): RagdollState {
  const pts = sampleRigWorldPoints(rig)
  const particles = {} as Record<ParticleKey, VerletParticle>

  const impulseScale: Record<ParticleKey, number> = {
    head: 1.35,
    neck: 1.25,
    chest: 1.15,
    lShoulder: 1.15,
    rShoulder: 1.15,
    lElbow: 1.05,
    rElbow: 1.05,
    lWrist: 1.0,
    rWrist: 1.0,
    pelvis: 0.9,
    lHip: 0.85,
    rHip: 0.85,
    lKnee: 0.45,
    rKnee: 0.45,
    lAnkle: 0.15,
    rAnkle: 0.15,
  }

  const fixedDt = 1 / 60
  for (const key of ALL_KEYS) {
    const p = pts[key].clone()
    const scale = impulseScale[key]
    const vel = impulseDir
      .clone()
      .multiplyScalar(knockbackSpeed * scale)
      .add(new THREE.Vector3(0, upwardPop * scale, 0))

    particles[key] = {
      key,
      pos: p,
      prevPos: p.clone().addScaledVector(vel, -fixedDt),
      radius: PARTICLE_RADII[key],
      invMass: key === 'pelvis' || key === 'chest' ? 0.7 : 1.0,
      grounded: false,
    }
  }

  const link = (a: ParticleKey, b: ParticleKey, stiffness = 1.0): DistanceConstraint => ({
    a,
    b,
    restLen: pts[a].distanceTo(pts[b]),
    stiffness,
  })

  const constraints: DistanceConstraint[] = [
    // Primary skeleton bones
    link('pelvis', 'chest', 1.0),
    link('chest', 'neck', 1.0),
    link('neck', 'head', 1.0),

    link('chest', 'lShoulder', 1.0),
    link('chest', 'rShoulder', 1.0),
    link('lShoulder', 'lElbow', 1.0),
    link('lElbow', 'lWrist', 1.0),
    link('rShoulder', 'rElbow', 1.0),
    link('rElbow', 'rWrist', 1.0),

    link('pelvis', 'lHip', 1.0),
    link('pelvis', 'rHip', 1.0),
    link('lHip', 'lKnee', 1.0),
    link('lKnee', 'lAnkle', 1.0),
    link('rHip', 'rKnee', 1.0),
    link('rKnee', 'rAnkle', 1.0),

    // Structural torso & pelvis cross-braces
    link('lShoulder', 'rShoulder', 0.95),
    link('lHip', 'rHip', 0.95),
    link('lShoulder', 'pelvis', 0.9),
    link('rShoulder', 'pelvis', 0.9),
    link('lShoulder', 'rHip', 0.85),
    link('rShoulder', 'lHip', 0.85),
    link('pelvis', 'neck', 0.9),
    link('lShoulder', 'neck', 0.95),
    link('rShoulder', 'neck', 0.95),

    // Soft anti-collapse braces
    link('chest', 'head', 0.35),
    link('lHip', 'lAnkle', 0.08),
    link('rHip', 'rAnkle', 0.08),
  ]

  return { active: true, elapsed: 0, particles, constraints }
}

function stepRagdollPhysics(ragdoll: RagdollState, dt: number) {
  if (!ragdoll.active) return
  ragdoll.elapsed += dt

  const clampedDt = Math.min(dt, 0.033)
  const gravityY = -16.5
  const airDrag = 0.992

  // 1. Verlet Integration
  for (const key of ALL_KEYS) {
    const p = ragdoll.particles[key]
    const vx = (p.pos.x - p.prevPos.x) * airDrag
    const vy = (p.pos.y - p.prevPos.y) * airDrag
    const vz = (p.pos.z - p.prevPos.z) * airDrag

    p.prevPos.copy(p.pos)
    p.pos.x += vx
    p.pos.y += vy + gravityY * clampedDt * clampedDt
    p.pos.z += vz
    p.grounded = false
  }

  // 2. Iterative PBD Solver: Bone Constraints + Solid Floor & Octagon Cage Colliders
  const iterations = 10
  for (let iter = 0; iter < iterations; iter++) {
    for (const c of ragdoll.constraints) {
      const pa = ragdoll.particles[c.a]
      const pb = ragdoll.particles[c.b]
      const dx = pb.pos.x - pa.pos.x
      const dy = pb.pos.y - pa.pos.y
      const dz = pb.pos.z - pa.pos.z
      const dist = Math.hypot(dx, dy, dz)
      if (dist < 1e-5) continue

      const diff = ((dist - c.restLen) / dist) * c.stiffness
      const totalInvMass = pa.invMass + pb.invMass
      if (totalInvMass <= 0) continue

      const wA = pa.invMass / totalInvMass
      const wB = pb.invMass / totalInvMass

      pa.pos.x += dx * diff * wA
      pa.pos.y += dy * diff * wA
      pa.pos.z += dz * diff * wA

      pb.pos.x -= dx * diff * wB
      pb.pos.y -= dy * diff * wB
      pb.pos.z -= dz * diff * wB
    }

    for (const key of ALL_KEYS) {
      const p = ragdoll.particles[key]

      // Floor Collider
      const minY = FLOOR_SURFACE_Y + p.radius
      if (p.pos.y < minY) {
        p.pos.y = minY
        p.grounded = true
      }

      // 8 Flat Octagon Fence Colliders
      for (const w of WALL_NORMALS) {
        const signedDist = p.pos.x * w.nx + p.pos.z * w.nz + p.radius
        if (signedDist > WALL_APOTHEM) {
          const pen = signedDist - WALL_APOTHEM
          p.pos.x -= w.nx * pen
          p.pos.z -= w.nz * pen

          const tangentVx = p.pos.x - p.prevPos.x
          const tangentVz = p.pos.z - p.prevPos.z
          p.prevPos.x += tangentVx * 0.28
          p.prevPos.z += tangentVz * 0.28
          p.prevPos.y += (p.pos.y - p.prevPos.y) * 0.18
        }
      }

      // 8 Corner Post Cylinder Colliders
      const postRadius = 0.11
      const minPostDist = postRadius + p.radius
      for (const post of POST_POSITIONS) {
        const dx = p.pos.x - post.x
        const dz = p.pos.z - post.z
        const d = Math.hypot(dx, dz)
        if (d < minPostDist && d > 1e-5) {
          const push = (minPostDist - d) / d
          p.pos.x += dx * push
          p.pos.z += dz * push
        }
      }
    }
  }

  // 3. Ground Friction
  for (const key of ALL_KEYS) {
    const p = ragdoll.particles[key]
    if (p.grounded) {
      const friction = 0.42
      p.prevPos.x += (p.pos.x - p.prevPos.x) * friction
      p.prevPos.z += (p.pos.z - p.prevPos.z) * friction
    }
  }
}

// ============================================================================
// SYNC SOLVED VERLET PARTICLES BACK TO BOXER RIG BONES
// ============================================================================
const _up = new THREE.Vector3()
const _right = new THREE.Vector3()
const _fwd = new THREE.Vector3()
const _basis = new THREE.Matrix4()
const _qPelvis = new THREE.Quaternion()
const _qChest = new THREE.Quaternion()
const _qNeck = new THREE.Quaternion()
const _qParentInv = new THREE.Quaternion()
const _dirWorld = new THREE.Vector3()
const _dirLocal = new THREE.Vector3()
const _midLimb = new THREE.Vector3()
const _hingeFwd = new THREE.Vector3()
const _downVec = new THREE.Vector3(0, -1, 0)

function makeFrameFromUpAndRight(upVec: THREE.Vector3, rightHint: THREE.Vector3, outQuat: THREE.Quaternion) {
  _up.copy(upVec).normalize()
  _fwd.crossVectors(rightHint, _up)
  if (_fwd.lengthSq() < 1e-6) _fwd.set(0, 0, 1)
  _fwd.normalize()
  _right.crossVectors(_up, _fwd).normalize()
  _basis.makeBasis(_right, _up, _fwd)
  outQuat.setFromRotationMatrix(_basis)
}

function orientLimbSegment(
  joint: THREE.Object3D,
  parentPos: THREE.Vector3,
  childPos: THREE.Vector3,
  forwardHintWorld?: THREE.Vector3
) {
  if (!joint.parent) return
  joint.parent.updateMatrixWorld(true)
  joint.parent.getWorldQuaternion(_qParentInv).invert()

  _dirWorld.subVectors(childPos, parentPos)
  if (_dirWorld.lengthSq() < 1e-6) return
  _dirWorld.normalize()

  if (forwardHintWorld && forwardHintWorld.lengthSq() > 1e-5) {
    _up.copy(_dirWorld).negate()
    _right.crossVectors(_up, forwardHintWorld)
    if (_right.lengthSq() > 1e-5) {
      _right.normalize()
      _fwd.crossVectors(_right, _up).normalize()
      _basis.makeBasis(_right, _up, _fwd)
      const qWorld = new THREE.Quaternion().setFromRotationMatrix(_basis)
      joint.quaternion.copy(_qParentInv).multiply(qWorld)
      return
    }
  }

  _dirLocal.copy(_dirWorld).applyQuaternion(_qParentInv).normalize()
  joint.quaternion.setFromUnitVectors(_downVec, _dirLocal)
}

function syncRigToRagdoll(rig: BoxerRig, ragdoll: RagdollState) {
  const P = ragdoll.particles

  rig.root.position.set(0, 0, 0)
  rig.root.rotation.set(0, 0, 0)

  // 1. Pelvis
  rig.hips.position.copy(P.pelvis.pos)
  _up.subVectors(P.chest.pos, P.pelvis.pos)
  _right.subVectors(P.rHip.pos, P.lHip.pos)
  makeFrameFromUpAndRight(_up, _right, _qPelvis)
  rig.hips.quaternion.copy(_qPelvis)

  // 2. Spine & Chest
  rig.lowerSpine.quaternion.identity()
  _up.subVectors(P.neck.pos, P.chest.pos)
  _right.subVectors(P.rShoulder.pos, P.lShoulder.pos)
  makeFrameFromUpAndRight(_up, _right, _qChest)
  rig.chest.quaternion.copy(_qPelvis).invert().multiply(_qChest)

  // 3. Neck & Head
  _up.subVectors(P.head.pos, P.neck.pos)
  makeFrameFromUpAndRight(_up, _right, _qNeck)
  rig.neck.quaternion.copy(_qChest).invert().multiply(_qNeck)

  rig.root.updateMatrixWorld(true)

  // 4. Arms
  const lShWorld = new THREE.Vector3()
  const rShWorld = new THREE.Vector3()
  rig.leftShoulder.getWorldPosition(lShWorld)
  rig.rightShoulder.getWorldPosition(rShWorld)

  orientLimbSegment(rig.leftShoulder, lShWorld, P.lElbow.pos)
  orientLimbSegment(rig.leftElbow, P.lElbow.pos, P.lWrist.pos)

  orientLimbSegment(rig.rightShoulder, rShWorld, P.rElbow.pos)
  orientLimbSegment(rig.rightElbow, P.rElbow.pos, P.rWrist.pos)

  // 5. Legs
  const lHipWorld = new THREE.Vector3()
  const rHipWorld = new THREE.Vector3()
  rig.leftHip.getWorldPosition(lHipWorld)
  rig.rightHip.getWorldPosition(rHipWorld)

  _midLimb.addVectors(lHipWorld, P.lAnkle.pos).multiplyScalar(0.5)
  _hingeFwd.subVectors(_midLimb, P.lKnee.pos)
  orientLimbSegment(rig.leftHip, lHipWorld, P.lKnee.pos, _hingeFwd)
  orientLimbSegment(rig.leftKnee, P.lKnee.pos, P.lAnkle.pos, _hingeFwd)

  _midLimb.addVectors(rHipWorld, P.rAnkle.pos).multiplyScalar(0.5)
  _hingeFwd.subVectors(_midLimb, P.rKnee.pos)
  orientLimbSegment(rig.rightHip, rHipWorld, P.rKnee.pos, _hingeFwd)
  orientLimbSegment(rig.rightKnee, P.rKnee.pos, P.rAnkle.pos, _hingeFwd)

  rig.leftAnkle.quaternion.set(-0.25, 0, 0, 1).normalize()
  rig.rightAnkle.quaternion.set(-0.25, 0, 0, 1).normalize()
}

function resetRigToStanding(rig: BoxerRig, startX: number, startZ: number, facingYaw: number) {
  rig.root.position.set(startX, FLOOR_SURFACE_Y, startZ)
  rig.root.rotation.set(0, facingYaw, 0)
  rig.hips.position.set(0, 0.88, 0)
  rig.hips.quaternion.identity()
  rig.lowerSpine.quaternion.identity()
  rig.chest.quaternion.identity()
  rig.neck.quaternion.identity()
  rig.leftClavicle.quaternion.identity()
  rig.rightClavicle.quaternion.identity()
  rig.leftShoulder.quaternion.identity()
  rig.leftElbow.quaternion.identity()
  rig.leftWrist.quaternion.identity()
  rig.rightShoulder.quaternion.identity()
  rig.rightElbow.quaternion.identity()
  rig.rightWrist.quaternion.identity()
  rig.leftHip.quaternion.identity()
  rig.leftKnee.quaternion.identity()
  rig.leftAnkle.quaternion.identity()
  rig.rightHip.quaternion.identity()
  rig.rightKnee.quaternion.identity()
  rig.rightAnkle.quaternion.identity()
  rig.root.updateMatrixWorld(true)
}

// ============================================================================
// TEST PAGE COMPONENT
// ============================================================================
export default function CageColliderRagdollTestPage() {
  const mountRef = useRef<HTMLDivElement>(null)

  const [idleClip, setIdleClip] = useState<RawClipData | null>(null)
  const [distFromCenter, setDistFromCenter] = useState(3.35)
  const [facingDeg, setFacingDeg] = useState(180)
  const [knockbackSpeed, setKnockbackSpeed] = useState(4.6)
  const [upwardPop, setUpwardPop] = useState(2.2)
  const [showColliders, setShowColliders] = useState(true)
  const [slowMo, setSlowMo] = useState(false)
  const [isRagdoll, setIsRagdoll] = useState(false)

  const triggerKoRef = useRef<() => void>(() => {})
  const resetFighterRef = useRef<() => void>(() => {})

  const configRef = useRef({
    idleClip: null as RawClipData | null,
    distFromCenter: 3.35,
    facingDeg: 180,
    knockbackSpeed: 4.6,
    upwardPop: 2.2,
    showColliders: true,
    slowMo: false,
  })
  configRef.current = {
    idleClip,
    distFromCenter,
    facingDeg,
    knockbackSpeed,
    upwardPop,
    showColliders,
    slowMo,
  }

  useEffect(() => {
    fetchAllArenaClips().then((all) => {
      const idle = all.find((c) => c.category.toLowerCase() === 'idle') ?? null
      setIdleClip(idle)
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
    camera.position.set(2.1, 2.05, 3.75)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.target.set(3.45, 0.85, 0)
    controls.enableDamping = true
    controls.update()

    scene.add(new THREE.HemisphereLight(0x64748b, 0x0f172a, 1.15))
    const spot = new THREE.SpotLight(0xf8fafc, 68, 30, Math.PI / 3, 0.4, 1)
    spot.position.set(0, 8.5, 0)
    spot.castShadow = true
    scene.add(spot)

    // Octagon Canvas & Cage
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

    // Fighter Rig
    const rig = buildBoxer(scene, PARTICIPANTS[0].archetype)

    // Debug Wireframe Collider Meshes
    const debugGroup = new THREE.Group()
    scene.add(debugGroup)
    const debugGeo = new THREE.SphereGeometry(1, 12, 10)
    const debugMat = new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      wireframe: true,
      transparent: true,
      opacity: 0.75,
    })
    const debugMeshes = {} as Record<ParticleKey, THREE.Mesh>
    for (const key of ALL_KEYS) {
      const m = new THREE.Mesh(debugGeo, debugMat)
      m.scale.setScalar(PARTICLE_RADII[key])
      debugGroup.add(m)
      debugMeshes[key] = m
    }

    let ragdoll: RagdollState | null = null
    let standTime = 0

    const resetFighter = () => {
      ragdoll = null
      setIsRagdoll(false)
      const st = configRef.current
      const yaw = THREE.MathUtils.degToRad(st.facingDeg) - Math.PI / 2
      resetRigToStanding(rig, st.distFromCenter, 0, yaw)
    }

    const triggerKnockdown = () => {
      const st = configRef.current
      if (!ragdoll) {
        const yaw = THREE.MathUtils.degToRad(st.facingDeg) - Math.PI / 2
        resetRigToStanding(rig, st.distFromCenter, 0, yaw)
        if (st.idleClip) applyClipPose(rig, 0.1, st.idleClip, 1, 1)
        else applyBoxerPose(rig, 0, 'walk_natural', 1)
        enforceFloorContact(rig, FLOOR_SURFACE_Y, true)
      }

      const rad = THREE.MathUtils.degToRad(st.facingDeg - 180)
      const impulseDir = new THREE.Vector3(Math.cos(rad), 0, Math.sin(rad)).normalize()

      ragdoll = createRagdollFromRig(rig, impulseDir, st.knockbackSpeed, st.upwardPop)
      setIsRagdoll(true)
    }

    triggerKoRef.current = triggerKnockdown
    resetFighterRef.current = resetFighter
    resetFighter()

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault()
        triggerKnockdown()
      }
      if (e.code === 'KeyR') {
        resetFighter()
      }
    }
    window.addEventListener('keydown', onKeyDown)

    let raf = 0
    let last = performance.now()

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      const rawDt = Math.min((now - last) / 1000, 0.05)
      last = now
      const st = configRef.current
      const dt = rawDt * (st.slowMo ? 0.25 : 1.0)

      if (ragdoll && ragdoll.active) {
        stepRagdollPhysics(ragdoll, dt)
        syncRigToRagdoll(rig, ragdoll)
      } else {
        standTime += dt
        const yaw = THREE.MathUtils.degToRad(st.facingDeg) - Math.PI / 2
        rig.root.position.set(st.distFromCenter, FLOOR_SURFACE_Y, 0)
        rig.root.rotation.set(0, yaw, 0)
        rig.hips.position.set(0, 0.88, 0)

        if (st.idleClip) {
          const u = (standTime / Math.max(0.4, st.idleClip.durationSec)) % 1
          applyClipPose(rig, u, st.idleClip, 0.3, 1)
        } else {
          applyBoxerPose(rig, standTime, 'walk_natural', 0.3)
        }
        enforceFloorContact(rig, FLOOR_SURFACE_Y, true)
      }

      debugGroup.visible = st.showColliders
      if (st.showColliders) {
        const pts = ragdoll ? null : sampleRigWorldPoints(rig)
        for (const key of ALL_KEYS) {
          const pos = ragdoll ? ragdoll.particles[key].pos : pts![key]
          debugMeshes[key].position.copy(pos)
        }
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
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', onResize)
      controls.dispose()
      renderer.dispose()
    }
  }, [])

  return (
    <div className="fixed inset-0 bg-black text-white font-sans select-none overflow-hidden">
      <div ref={mountRef} className="w-full h-full" />

      <div className="absolute top-4 left-4 w-80 bg-slate-950/90 backdrop-blur-md border border-white/15 rounded-xl p-4 space-y-3 text-xs">
        <div className="flex items-center justify-between">
          <span className="font-black text-amber-400 tracking-wider uppercase">
            Verlet Collider Ragdoll Test
          </span>
          <span
            className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${
              isRagdoll
                ? 'bg-red-500/25 text-red-300 border border-red-400/50'
                : 'bg-sky-500/20 text-sky-300 border border-sky-400/40'
            }`}
          >
            {isRagdoll ? 'Colliders Active' : 'Animated Stance'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => triggerKoRef.current()}
            className="py-2.5 rounded-lg font-black uppercase tracking-wider bg-red-600 hover:bg-red-500 text-white shadow-lg"
          >
            KO Hit (Space)
          </button>
          <button
            onClick={() => resetFighterRef.current()}
            className="py-2.5 rounded-lg font-black uppercase tracking-wider bg-slate-800 hover:bg-slate-700 text-slate-200 border border-white/15"
          >
            Reset (R)
          </button>
        </div>

        <div>
          <label className="flex justify-between text-slate-300 mb-1">
            <span>Distance from Ring Center</span>
            <span className="font-mono text-amber-300">{distFromCenter.toFixed(2)}m</span>
          </label>
          <input
            type="range"
            min={1.8}
            max={3.75}
            step={0.05}
            value={distFromCenter}
            onChange={(e) => {
              setDistFromCenter(parseFloat(e.target.value))
              if (!isRagdoll) resetFighterRef.current()
            }}
            className="w-full accent-amber-400"
          />
        </div>

        <div>
          <label className="flex justify-between text-slate-300 mb-1">
            <span>Knockback Speed</span>
            <span className="font-mono text-amber-300">{knockbackSpeed.toFixed(1)} m/s</span>
          </label>
          <input
            type="range"
            min={2.0}
            max={7.5}
            step={0.2}
            value={knockbackSpeed}
            onChange={(e) => setKnockbackSpeed(parseFloat(e.target.value))}
            className="w-full accent-amber-400"
          />
        </div>

        <div>
          <label className="flex justify-between text-slate-300 mb-1">
            <span>Upward Pop</span>
            <span className="font-mono text-amber-300">{upwardPop.toFixed(1)} m/s</span>
          </label>
          <input
            type="range"
            min={0.5}
            max={4.5}
            step={0.2}
            value={upwardPop}
            onChange={(e) => setUpwardPop(parseFloat(e.target.value))}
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
            min={90}
            max={270}
            step={5}
            value={facingDeg}
            onChange={(e) => {
              setFacingDeg(parseInt(e.target.value, 10))
              if (!isRagdoll) resetFighterRef.current()
            }}
            className="w-full accent-amber-400"
          />
        </div>

        <div className="flex gap-2 pt-1">
          <button
            onClick={() => setShowColliders((v) => !v)}
            className={`flex-1 py-1.5 rounded font-bold border ${
              showColliders
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                : 'bg-slate-800 border-white/10 text-slate-400'
            }`}
          >
            Spheres: {showColliders ? 'ON' : 'OFF'}
          </button>
          <button
            onClick={() => setSlowMo((s) => !s)}
            className={`flex-1 py-1.5 rounded font-bold ${
              slowMo ? 'bg-amber-500 text-black' : 'bg-slate-800 text-slate-200'
            }`}
          >
            {slowMo ? '0.25x Slow' : '1.0x Speed'}
          </button>
        </div>

        <div className="text-[10px] text-slate-400 leading-relaxed">
          Press <span className="text-white font-bold">Space</span> to hit the fighter into the octagon fence. Toggle <span className="text-emerald-300 font-bold">Spheres</span> off to inspect the armor plates resting against the cage.
        </div>
      </div>
    </div>
  )
}