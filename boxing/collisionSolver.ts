import * as THREE from 'three'
import { BoxerRig } from './types'
import { solveArmPoleIK } from './ik'

export interface ColliderHit {
  attackerId: string
  defenderId: string
  part: 'head' | 'chest' | 'clash'
  point: THREE.Vector3
  normal: THREE.Vector3
  /** How hard the fist tried to penetrate (meters) — great for scaling damage & sparks */
  penetration: number
}

export interface CollidableFighter {
  id: string
  rig: BoxerRig
  /** Higher mass wins fist-vs-fist deflections (e.g., 1.0 for Cobalt, 1.35 for Crimson) */
  mass: number
  isStrikingLeft: boolean
  isStrikingRight: boolean
}

const FIST_RADIUS = 0.08
const HEAD_RADIUS = 0.135
const CHEST_RADIUS = 0.21

const _posA = new THREE.Vector3()
const _posB = new THREE.Vector3()
const _poleA = new THREE.Vector3()
const _poleB = new THREE.Vector3()
const _normal = new THREE.Vector3()
const _clampedTarget = new THREE.Vector3()
const _headCenter = new THREE.Vector3()
const _chestCenter = new THREE.Vector3()

/**
 * Pulls a penetrating fist back onto the collider surface via 2-bone IK.
 * Uses the elbow's current world position as the pole vector so there is zero elbow flip or wobble.
 */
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
 * Pure geometric post-pose collision solver.
 * Guarantees fists and bodies never clip into each other with zero ragdoll wobble.
 */
export function resolveCombatCollisions(
  a: CollidableFighter,
  b: CollidableFighter
): ColliderHit[] {
  const hits: ColliderHit[] = []

  a.rig.root.updateMatrixWorld(true)
  b.rig.root.updateMatrixWorld(true)

  // =========================================================================
  // PASS 1: FIST-VS-FIST DEFLECTION (Weighted by mass + strike momentum)
  // =========================================================================
  const sides: ('left' | 'right')[] = ['left', 'right']
  const minFistDist = FIST_RADIUS * 2

  for (const sideA of sides) {
    const fistA = sideA === 'left' ? a.rig.leftFist : a.rig.rightFist
    const powerA = a.mass * (sideA === 'left' ? (a.isStrikingLeft ? 1.8 : 1.0) : a.isStrikingRight ? 1.8 : 1.0)

    for (const sideB of sides) {
      const fistB = sideB === 'left' ? b.rig.leftFist : b.rig.rightFist
      const powerB = b.mass * (sideB === 'left' ? (b.isStrikingLeft ? 1.8 : 1.0) : b.isStrikingRight ? 1.8 : 1.0)

      fistA.getWorldPosition(_posA)
      fistB.getWorldPosition(_posB)
      const dist = _posA.distanceTo(_posB)

      if (dist < minFistDist && dist > 0.0001) {
        const overlap = minFistDist - dist
        _normal.subVectors(_posB, _posA).divideScalar(dist)

        // Weaker fist gets pushed further out of the way
        const totalPower = powerA + powerB
        const pushA = overlap * (powerB / totalPower)
        const pushB = overlap * (powerA / totalPower)

        _clampedTarget.copy(_posA).addScaledVector(_normal, -pushA)
        snapFistToTarget(a.rig, sideA, _clampedTarget)

        _poleB.copy(_posB).addScaledVector(_normal, pushB)
        snapFistToTarget(b.rig, sideB, _poleB)

        hits.push({
          attackerId: powerA >= powerB ? a.id : b.id,
          defenderId: powerA >= powerB ? b.id : a.id,
          part: 'clash',
          point: _posA.clone().lerp(_posB, 0.5),
          normal: _normal.clone(),
          penetration: overlap,
        })
      }
    }
  }

  // =========================================================================
  // PASS 2: FIST-VS-HEAD & FIST-VS-CHEST SURFACE CLAMPING
  // =========================================================================
  const checkFistsAgainstBody = (atk: CollidableFighter, def: CollidableFighter) => {
    // Head center sits slightly behind chinTarget (center of cranium)
    def.rig.chinTarget.getWorldPosition(_headCenter)
    def.rig.chest.getWorldPosition(_chestCenter)
    _chestCenter.y += 0.14

    const headMinDist = FIST_RADIUS + HEAD_RADIUS * def.rig.archetype.torsoScale
    const chestMinDist = FIST_RADIUS + CHEST_RADIUS * def.rig.archetype.torsoScale

    for (const side of sides) {
      const fist = side === 'left' ? atk.rig.leftFist : atk.rig.rightFist
      fist.getWorldPosition(_posA)

      // Check Head Sphere
      const distHead = _posA.distanceTo(_headCenter)
      if (distHead < headMinDist && distHead > 0.0001) {
        const overlap = headMinDist - distHead
        _normal.subVectors(_posA, _headCenter).divideScalar(distHead)
        _clampedTarget.copy(_headCenter).addScaledVector(_normal, headMinDist)

        snapFistToTarget(atk.rig, side, _clampedTarget)

        hits.push({
          attackerId: atk.id,
          defenderId: def.id,
          part: 'head',
          point: _clampedTarget.clone(),
          normal: _normal.clone().negate(), // Points into defender
          penetration: overlap,
        })
        continue
      }

      // Check Chest Sphere
      const distChest = _posA.distanceTo(_chestCenter)
      if (distChest < chestMinDist && distChest > 0.0001) {
        const overlap = chestMinDist - distChest
        _normal.subVectors(_posA, _chestCenter).divideScalar(distChest)
        _clampedTarget.copy(_chestCenter).addScaledVector(_normal, chestMinDist)

        snapFistToTarget(atk.rig, side, _clampedTarget)

        hits.push({
          attackerId: atk.id,
          defenderId: def.id,
          part: 'chest',
          point: _clampedTarget.clone(),
          normal: _normal.clone().negate(),
          penetration: overlap,
        })
      }
    }
  }

  checkFistsAgainstBody(a, b)
  checkFistsAgainstBody(b, a)

  return hits
}