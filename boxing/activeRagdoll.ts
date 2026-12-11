import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { BoxerRig } from './types'

export type BodyPartTag = 'chest' | 'head' | 'leftArm' | 'leftFist' | 'rightArm' | 'rightFist'

export interface PhysicsImpact {
  fighterAId: string
  partA: BodyPartTag
  fighterBId: string
  partB: BodyPartTag
  force: number
  point: THREE.Vector3
  normal: THREE.Vector3
}

interface LimbLink {
  part: BodyPartTag
  bone: THREE.Object3D
  body: RAPIER.RigidBody
  colliderHandle: number
  /** Local offset from bone origin to the center of the rigid body */
  centerOffset: THREE.Vector3
  /** Target world quaternion captured from the kinematic animation */
  targetQuat: THREE.Quaternion
  /** Stiffness & damping for the PD torque motor */
  kp: number
  kd: number
  maxTorque: number
}

export interface PhysicsFighter {
  id: string
  rig: BoxerRig
  hipsAnchor: RAPIER.RigidBody
  limbs: LimbLink[]
  /** 1.0 = full combat strength, 0.25 = rocked/staggered, 0.0 = limp KO ragdoll */
  motorStrength: number
}

// Scratch math objects (zero per-frame GC)
const _pos = new THREE.Vector3()
const _quat = new THREE.Quaternion()
const _parentQuat = new THREE.Quaternion()
const _curQuat = new THREE.Quaternion()
const _errQuat = new THREE.Quaternion()
const _axis = new THREE.Vector3()
const _offsetWorld = new THREE.Vector3()
const _normal = new THREE.Vector3()
const _hitPoint = new THREE.Vector3()

export class ActiveRagdollWorld {
  public world: RAPIER.World
  private eventQueue: RAPIER.EventQueue
  private fighters: PhysicsFighter[] = []
  private colliderMeta = new Map<number, { fighterId: string; part: BodyPartTag; body: RAPIER.RigidBody }>()
  private nextGroupBit = 0

  private constructor() {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 })
    this.eventQueue = new RAPIER.EventQueue(true)
  }

  public static async create(): Promise<ActiveRagdollWorld> {
    await RAPIER.init()
    return new ActiveRagdollWorld()
  }

  /**
   * Registers a BoxerRig's upper body as a motorized active ragdoll.
   * Each fighter gets its own collision group so limbs collide with the opponent, not themselves.
   */
  public addFighter(id: string, rig: BoxerRig, massScale = 1.0): PhysicsFighter {
    rig.root.updateMatrixWorld(true)

    // Bitmask: member of (1 << bit), collides with everything EXCEPT itself
    const bit = 1 << (this.nextGroupBit++ % 16)
    const filter = 0xffff & ~bit
    const collisionGroups = (bit << 16) | filter

    const arch = rig.archetype
    const ts = arch.torsoScale
    const lt = arch.limbThickness

    // 1. Kinematic Hips Anchor (follows your rock-solid IK foot-pinning)
    rig.hips.getWorldPosition(_pos)
    rig.hips.getWorldQuaternion(_quat)
    const hipsAnchor = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased()
        .setTranslation(_pos.x, _pos.y, _pos.z)
        .setRotation({ x: _quat.x, y: _quat.y, z: _quat.z, w: _quat.w })
    )

    const limbs: LimbLink[] = []

    const createLimb = (opts: {
      part: BodyPartTag
      bone: THREE.Object3D
      parentBody: RAPIER.RigidBody
      parentAnchorLocal: [number, number, number]
      childAnchorLocal: [number, number, number]
      centerOffset: [number, number, number]
      colliderDesc: RAPIER.ColliderDesc
      mass: number
      kp: number
      kd: number
      maxTorque: number
    }): RAPIER.RigidBody => {
      const offset = new THREE.Vector3(...opts.centerOffset)
      opts.bone.getWorldPosition(_pos)
      opts.bone.getWorldQuaternion(_quat)
      _offsetWorld.copy(offset).applyQuaternion(_quat)
      _pos.add(_offsetWorld)

      const body = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(_pos.x, _pos.y, _pos.z)
          .setRotation({ x: _quat.x, y: _quat.y, z: _quat.z, w: _quat.w })
          .setLinearDamping(1.2)
          .setAngularDamping(2.5)
          .setCcdEnabled(true) // Prevents fast punches from tunneling through heads!
      )

      const collider = this.world.createCollider(
        opts.colliderDesc
          .setMass(opts.mass * massScale)
          .setRestitution(0.18)
          .setFriction(0.45)
          .setCollisionGroups(collisionGroups)
          .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
          .setContactForceEventThreshold(25),
        body
      )

      this.colliderMeta.set(collider.handle, { fighterId: id, part: opts.part, body })

      // Spherical joint connecting this limb to its parent
      const joint = RAPIER.JointData.spherical(
        { x: opts.parentAnchorLocal[0], y: opts.parentAnchorLocal[1], z: opts.parentAnchorLocal[2] },
        { x: opts.childAnchorLocal[0], y: opts.childAnchorLocal[1], z: opts.childAnchorLocal[2] }
      )
      this.world.createImpulseJoint(joint, opts.parentBody, body, true)

      limbs.push({
        part: opts.part,
        bone: opts.bone,
        body,
        colliderHandle: collider.handle,
        centerOffset: offset,
        targetQuat: _quat.clone(),
        kp: opts.kp * massScale,
        kd: opts.kd * massScale,
        maxTorque: opts.maxTorque * massScale,
      })

      return body
    }

    // 2. Chest (Torso)
    const chestBody = createLimb({
      part: 'chest',
      bone: rig.chest,
      parentBody: hipsAnchor,
      parentAnchorLocal: [0, 0.24, 0],
      childAnchorLocal: [0, -0.14, 0],
      centerOffset: [0, 0.14, 0],
      colliderDesc: RAPIER.ColliderDesc.capsule(0.12, 0.17 * ts),
      mass: 18,
      kp: 420,
      kd: 36,
      maxTorque: 260,
    })

    // 3. Head (Neck)
    createLimb({
      part: 'head',
      bone: rig.neck,
      parentBody: chestBody,
      parentAnchorLocal: [0, 0.15, 0],
      childAnchorLocal: [0, -0.17, 0],
      centerOffset: [0, 0.17, 0],
      colliderDesc: RAPIER.ColliderDesc.ball(0.115),
      mass: 4.5,
      kp: 160,
      kd: 14,
      maxTorque: 95,
    })

    // 4. Left & Right Arms (Upper Arm + Forearm/Fist)
    const buildArm = (side: -1 | 1) => {
      const shBone = side === -1 ? rig.leftShoulder : rig.rightShoulder
      const elbBone = side === -1 ? rig.leftElbow : rig.rightElbow
      const armTag: BodyPartTag = side === -1 ? 'leftArm' : 'rightArm'
      const fistTag: BodyPartTag = side === -1 ? 'leftFist' : 'rightFist'

      const upperBody = createLimb({
        part: armTag,
        bone: shBone,
        parentBody: chestBody,
        parentAnchorLocal: [side * arch.shoulderSpan, 0.1, 0],
        childAnchorLocal: [0, arch.upperArmLen * 0.5, 0],
        centerOffset: [0, -arch.upperArmLen * 0.5, 0],
        colliderDesc: RAPIER.ColliderDesc.capsule(arch.upperArmLen * 0.35, 0.065 * lt),
        mass: 3.5,
        kp: 240,
        kd: 18,
        maxTorque: 180,
      })

      createLimb({
        part: fistTag,
        bone: elbBone,
        parentBody: upperBody,
        parentAnchorLocal: [0, -arch.upperArmLen * 0.5, 0],
        childAnchorLocal: [0, arch.forearmLen * 0.5, 0],
        centerOffset: [0, -arch.forearmLen * 0.5, 0],
        colliderDesc: RAPIER.ColliderDesc.capsule(arch.forearmLen * 0.38, 0.085 * lt),
        mass: 4.2, // Heavy mech gauntlets!
        kp: 260,
        kd: 18,
        maxTorque: 210,
      })
    }

    buildArm(-1)
    buildArm(1)

    const fighter: PhysicsFighter = {
      id,
      rig,
      hipsAnchor,
      limbs,
      motorStrength: 1.0,
    }
    this.fighters.push(fighter)
    return fighter
  }

  /**
   * Call AFTER applyBoxerPose() & pinStanceFootAndGround().
   * Captures the kinematic ghost pose and drives the dynamic rigid bodies toward it via torque.
   */
  public syncTargetsFromRig(fighter: PhysicsFighter) {
    fighter.rig.root.updateMatrixWorld(true)

    // Move kinematic hips anchor
    fighter.rig.hips.getWorldPosition(_pos)
    fighter.rig.hips.getWorldQuaternion(_quat)
    fighter.hipsAnchor.setNextKinematicTranslation({ x: _pos.x, y: _pos.y, z: _pos.z })
    fighter.hipsAnchor.setNextKinematicRotation({ x: _quat.x, y: _quat.y, z: _quat.z, w: _quat.w })

    // Capture target world rotations for each upper-body limb
    for (const limb of fighter.limbs) {
      limb.bone.getWorldQuaternion(limb.targetQuat)
    }
  }

  /**
   * Steps the Rapier3D physics world and emits real force-based collision events.
   */
  public step(dt: number, onImpact?: (ev: PhysicsImpact) => void) {
    const substeps = 2
    const subDt = Math.min(dt, 0.033) / substeps
    this.world.timestep = subDt

    for (let s = 0; s < substeps; s++) {
      // Apply Quaternion PD torque to every motorized limb
      for (const f of this.fighters) {
        if (f.motorStrength <= 0.001) continue
        for (const limb of f.limbs) {
          const rot = limb.body.rotation()
          _curQuat.set(rot.x, rot.y, rot.z, rot.w)

          // Shortest-arc quaternion error: target * inv(current)
          _errQuat.copy(limb.targetQuat).multiply(_curQuat.invert())
          if (_errQuat.w < 0) _errQuat.set(-_errQuat.x, -_errQuat.y, -_errQuat.z, -_errQuat.w)

          const sinHalf = Math.sqrt(_errQuat.x ** 2 + _errQuat.y ** 2 + _errQuat.z ** 2)
          let angle = 0
          if (sinHalf > 1e-5) {
            angle = 2 * Math.atan2(sinHalf, _errQuat.w)
            _axis.set(_errQuat.x / sinHalf, _errQuat.y / sinHalf, _errQuat.z / sinHalf)
          } else {
            _axis.set(0, 0, 0)
          }

          const angvel = limb.body.angvel()
          const strength = f.motorStrength

          // PD Torque = (kp * angle * axis - kd * angvel) * strength
          let tx = (limb.kp * angle * _axis.x - limb.kd * angvel.x) * strength
          let ty = (limb.kp * angle * _axis.y - limb.kd * angvel.y) * strength
          let tz = (limb.kp * angle * _axis.z - limb.kd * angvel.z) * strength

          const mag = Math.hypot(tx, ty, tz)
          const limit = limb.maxTorque * strength
          if (mag > limit && mag > 1e-5) {
            const scale = limit / mag
            tx *= scale
            ty *= scale
            tz *= scale
          }

          limb.body.applyTorqueImpulse({ x: tx * subDt, y: ty * subDt, z: tz * subDt }, true)
        }
      }

      this.world.step(this.eventQueue)

      if (onImpact) {
        this.eventQueue.drainContactForceEvents((ev) => {
          const metaA = this.colliderMeta.get(ev.collider1())
          const metaB = this.colliderMeta.get(ev.collider2())
          if (!metaA || !metaB || metaA.fighterId === metaB.fighterId) return

          const force = ev.totalForceMagnitude()
          if (force < 35) return

          const pA = metaA.body.translation()
          const pB = metaB.body.translation()
          _hitPoint.set((pA.x + pB.x) * 0.5, (pA.y + pB.y) * 0.5, (pA.z + pB.z) * 0.5)

          const dir = ev.maxForceDirection()
          _normal.set(dir.x, dir.y, dir.z).normalize()

          onImpact({
            fighterAId: metaA.fighterId,
            partA: metaA.part,
            fighterBId: metaB.fighterId,
            partB: metaB.part,
            force,
            point: _hitPoint.clone(),
            normal: _normal.clone(),
          })
        })
      } else {
        this.eventQueue.drainContactForceEvents(() => {})
      }
    }
  }

  /**
   * Writes the collision-resolved Rapier rotations back into the Three.js BoxerRig bones.
   * Must be called in parent-to-child order (chest -> head/upperArms -> forearms).
   */
  public applyPhysicsToRig(fighter: PhysicsFighter) {
    fighter.rig.root.updateMatrixWorld(true)

    for (const limb of fighter.limbs) {
      const rot = limb.body.rotation()
      _curQuat.set(rot.x, rot.y, rot.z, rot.w)

      if (limb.bone.parent) {
        limb.bone.parent.updateMatrixWorld(true)
        limb.bone.parent.getWorldQuaternion(_parentQuat)
        limb.bone.quaternion.copy(_parentQuat.invert()).multiply(_curQuat)
      } else {
        limb.bone.quaternion.copy(_curQuat)
      }
    }
    fighter.rig.root.updateMatrixWorld(true)
  }

  /** Snaps all rigid bodies cleanly to the rig's current pose (call on bout reset). */
  public resetFighter(fighter: PhysicsFighter) {
    fighter.rig.root.updateMatrixWorld(true)
    fighter.motorStrength = 1.0

    fighter.rig.hips.getWorldPosition(_pos)
    fighter.rig.hips.getWorldQuaternion(_quat)
    fighter.hipsAnchor.setTranslation({ x: _pos.x, y: _pos.y, z: _pos.z }, true)
    fighter.hipsAnchor.setRotation({ x: _quat.x, y: _quat.y, z: _quat.z, w: _quat.w }, true)

    for (const limb of fighter.limbs) {
      limb.bone.getWorldPosition(_pos)
      limb.bone.getWorldQuaternion(_quat)
      _offsetWorld.copy(limb.centerOffset).applyQuaternion(_quat)
      _pos.add(_offsetWorld)

      limb.body.setTranslation({ x: _pos.x, y: _pos.y, z: _pos.z }, true)
      limb.body.setRotation({ x: _quat.x, y: _quat.y, z: _quat.z, w: _quat.w }, true)
      limb.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
      limb.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
    }
  }

  public dispose() {
    this.eventQueue.free()
    this.world.free()
  }
}