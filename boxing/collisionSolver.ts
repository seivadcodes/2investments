import * as THREE from 'three'
import { BoxerRig } from './types'
import { solveArmPoleIK } from './ik'

export type WeaponLimb = 'leftFist' | 'rightFist' | 'leftFoot' | 'rightFoot'

export interface ColliderHit {
  attackerId: string
  defenderId: string
  weapon: WeaponLimb
  part: 'head' | 'chest' | 'legs' | 'clash'
  point: THREE.Vector3
  normal: THREE.Vector3
  speed: number // Real m/s impact speed
}

export interface CollidableFighter {
  id: string
  rig: BoxerRig
  mass: number
  /** Only limbs listed here can deal damage this frame */
  activeWeapons: WeaponLimb[]
}

const FIST_RADIUS = 0.08
const FOOT_RADIUS = 0.095
const HEAD_RADIUS = 0.135
const CHEST_RADIUS = 0.21
const LEG_RADIUS = 0.16

/** Minimum limb speed (m/s) required to trigger a real hit sound & damage */
const MIN_HIT_SPEED = 2.6
const MIN_CLASH_SPEED = 2.0

const _posA = new THREE.Vector3()
const _posB = new THREE.Vector3()
const _poleA = new THREE.Vector3()
const _poleB = new THREE.Vector3()
const _normal = new THREE.Vector3()
const _clamped = new THREE.Vector3()
const _headCenter = new THREE.Vector3()
const _chestCenter = new THREE.Vector3()
const _legCenter = new THREE.Vector3()

// Persistent velocity tracker per fighter+limb
const prevLimbPos = new Map<string, THREE.Vector3>()
const limbSpeeds = new Map<string, number>()

function getLimbObject(rig: BoxerRig, limb: WeaponLimb): THREE.Object3D {
  if (limb === 'leftFist') return rig.leftFist
  if (limb === 'rightFist') return rig.rightFist
  if (limb === 'leftFoot') return rig.leftBall
  return rig.rightBall
}

function updateLimbVelocities(f: CollidableFighter, dt: number) {
  const safeDt = Math.max(dt, 0.004)
  const limbs: WeaponLimb[] = ['leftFist', 'rightFist', 'leftFoot', 'rightFoot']
  for (const limb of limbs) {
    const key = `${f.id}_${limb}`
    getLimbObject(f.rig, limb).getWorldPosition(_posA)
    const prev = prevLimbPos.get(key)
    if (prev) {
      limbSpeeds.set(key, _posA.distanceTo(prev) / safeDt)
      prev.copy(_posA)
    } else {
      prevLimbPos.set(key, _posA.clone())
      limbSpeeds.set(key, 0)
    }
  }
}

export function resetCollisionVelocities() {
  prevLimbPos.clear()
  limbSpeeds.clear()
}

function snapFistToTarget(rig: BoxerRig, side: 'left' | 'right', worldTarget: THREE.Vector3) {
  const shoulder = side === 'left' ? rig.leftShoulder : rig.rightShoulder
  const elbow = side === 'left' ? rig.leftElbow : rig.rightElbow
  const arch = rig.archetype

  elbow.getWorldPosition(_poleA)
  solveArmPoleIK(
    shoulder,
    elbow,
    worldTarget,
    _poleA,
    arch.upperArmLen,
    arch.forearmLen + 0.06,
    1.0
  )
  rig.root.updateMatrixWorld(true)
}

/**
 * Velocity-Gated Geometric Collision Solver (Fists + Feet).
 * - Always prevents clipping silently.
 * - ONLY emits a ColliderHit if the limb is an active weapon moving faster than MIN_HIT_SPEED.
 */
export function resolveCombatCollisions(
  a: CollidableFighter,
  b: CollidableFighter,
  dt: number
): ColliderHit[] {
  const hits: ColliderHit[] = []

  a.rig.root.updateMatrixWorld(true)
  b.rig.root.updateMatrixWorld(true)

  updateLimbVelocities(a, dt)
  updateLimbVelocities(b, dt)

  // =========================================================================
  // PASS 1: FIST-VS-FIST DEFLECTION (Silent unless fast clash)
  // =========================================================================
  const sides: ('left' | 'right')[] = ['left', 'right']
  const minFistDist = FIST_RADIUS * 2

  for (const sideA of sides) {
    const limbA: WeaponLimb = sideA === 'left' ? 'leftFist' : 'rightFist'
    const fistA = getLimbObject(a.rig, limbA)
    const speedA = limbSpeeds.get(`${a.id}_${limbA}`) ?? 0
    const powerA = a.mass * (a.activeWeapons.includes(limbA) ? 1.8 : 1.0)

    for (const sideB of sides) {
      const limbB: WeaponLimb = sideB === 'left' ? 'leftFist' : 'rightFist'
      const fistB = getLimbObject(b.rig, limbB)
      const speedB = limbSpeeds.get(`${b.id}_${limbB}`) ?? 0
      const powerB = b.mass * (b.activeWeapons.includes(limbB) ? 1.8 : 1.0)

      fistA.getWorldPosition(_posA)
      fistB.getWorldPosition(_posB)
      const dist = _posA.distanceTo(_posB)

      if (dist < minFistDist && dist > 0.0001) {
        const overlap = minFistDist - dist
        _normal.subVectors(_posB, _posA).divideScalar(dist)

        const totalPower = powerA + powerB
        _clamped.copy(_posA).addScaledVector(_normal, -overlap * (powerB / totalPower))
        snapFistToTarget(a.rig, sideA, _clamped)

        _poleB.copy(_posB).addScaledVector(_normal, overlap * (powerA / totalPower))
        snapFistToTarget(b.rig, sideB, _poleB)

        // Only emit clash sound/sparks if at least one fist was actually swinging fast
        const maxSpeed = Math.max(speedA, speedB)
        if (maxSpeed >= MIN_CLASH_SPEED && (a.activeWeapons.includes(limbA) || b.activeWeapons.includes(limbB))) {
          hits.push({
            attackerId: powerA >= powerB ? a.id : b.id,
            defenderId: powerA >= powerB ? b.id : a.id,
            weapon: powerA >= powerB ? limbA : limbB,
            part: 'clash',
            point: _posA.clone().lerp(_posB, 0.5),
            normal: _normal.clone(),
            speed: maxSpeed,
          })
        }
      }
    }
  }

  // =========================================================================
  // PASS 2: WEAPONS (FISTS & FEET) VS HEAD / CHEST / LEGS
  // =========================================================================
  const checkWeaponsAgainstBody = (atk: CollidableFighter, def: CollidableFighter) => {
    def.rig.chinTarget.getWorldPosition(_headCenter)
    def.rig.chest.getWorldPosition(_chestCenter)
    _chestCenter.y += 0.14
    def.rig.leftKnee.getWorldPosition(_legCenter)
    def.rig.rightKnee.getWorldPosition(_posB)
    _legCenter.lerp(_posB, 0.5)

    const ts = def.rig.archetype.torsoScale
    const allLimbs: WeaponLimb[] = ['leftFist', 'rightFist', 'leftFoot', 'rightFoot']

    for (const weapon of allLimbs) {
      const isFist = weapon === 'leftFist' || weapon === 'rightFist'
      const isActive = atk.activeWeapons.includes(weapon)
      const speed = limbSpeeds.get(`${atk.id}_${weapon}`) ?? 0
      const wRadius = isFist ? FIST_RADIUS : FOOT_RADIUS

      getLimbObject(atk.rig, weapon).getWorldPosition(_posA)

      // 1. Head check
      const headMin = wRadius + HEAD_RADIUS * ts
      const distHead = _posA.distanceTo(_headCenter)
      if (distHead < headMin && distHead > 0.0001) {
        _normal.subVectors(_posA, _headCenter).divideScalar(distHead)
        _clamped.copy(_headCenter).addScaledVector(_normal, headMin)
        if (isFist) snapFistToTarget(atk.rig, weapon === 'leftFist' ? 'left' : 'right', _clamped)

        if (isActive && speed >= MIN_HIT_SPEED) {
          hits.push({
            attackerId: atk.id,
            defenderId: def.id,
            weapon,
            part: 'head',
            point: _clamped.clone(),
            normal: _normal.clone().negate(),
            speed,
          })
        }
        continue
      }

      // 2. Chest / Gut check
      const chestMin = wRadius + CHEST_RADIUS * ts
      const distChest = _posA.distanceTo(_chestCenter)
      if (distChest < chestMin && distChest > 0.0001) {
        _normal.subVectors(_posA, _chestCenter).divideScalar(distChest)
        _clamped.copy(_chestCenter).addScaledVector(_normal, chestMin)
        if (isFist) snapFistToTarget(atk.rig, weapon === 'leftFist' ? 'left' : 'right', _clamped)

        if (isActive && speed >= MIN_HIT_SPEED) {
          hits.push({
            attackerId: atk.id,
            defenderId: def.id,
            weapon,
            part: 'chest',
            point: _clamped.clone(),
            normal: _normal.clone().negate(),
            speed,
          })
        }
        continue
      }

      // 3. Legs check (for sweeps & low kicks)
      if (!isFist && isActive && speed >= MIN_HIT_SPEED * 0.85) {
        const legMin = wRadius + LEG_RADIUS * ts
        const distLeg = _posA.distanceTo(_legCenter)
        if (distLeg < legMin && distLeg > 0.0001) {
          _normal.subVectors(_posA, _legCenter).divideScalar(distLeg)
          hits.push({
            attackerId: atk.id,
            defenderId: def.id,
            weapon,
            part: 'legs',
            point: _posA.clone(),
            normal: _normal.clone().negate(),
            speed,
          })
        }
      }
    }
  }

  checkWeaponsAgainstBody(a, b)
  checkWeaponsAgainstBody(b, a)

  return hits
}