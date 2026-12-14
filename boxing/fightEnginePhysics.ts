import * as THREE from 'three'
import { BoxerRig } from './types'
import { enforceFloorContact, solveArmPoleIK } from './ik'
import { applyKnockdownFallPose, applyTechnicalStandUpPose } from './animations'
import { applyClipPose } from './clipPlayer'
import { DirectorBot, ImpactSeverity } from './directorBot'
import { ArenaAudio, SwingKind } from './fightEngineAudio'
import {
  assignAction,
  ClipCatalog,
  COMBAT_TUNING,
  FighterAgent,
  FLOOR_SURFACE_Y,
  getWorldHipsXZ,
  normalizeAngle,
  recenterRootUnderHips,
} from './fightEngineBrain'

export interface CombatPhysicsHooks {
  director: DirectorBot
  catalog: ClipCatalog
  onHitStop: (sec: number) => void
  onCut: () => void
  onStatus: (text: string) => void
  onSlowMo: (sec: number) => void
  onEvade?: () => void
  onKnockout: (winner: FighterAgent, loser: FighterAgent, finishingMove: string) => void
}

const WALL_APOTHEM = COMBAT_TUNING.arenaRadius * Math.cos(Math.PI / 8)
const WALL_NORMALS: { nx: number; nz: number }[] = Array.from({ length: 8 }, (_, k) => {
  const a = (k * Math.PI) / 4
  return { nx: Math.cos(a), nz: Math.sin(a) }
})

const _fistL = new THREE.Vector3()
const _fistR = new THREE.Vector3()
const _weaponPos = new THREE.Vector3()
const _targetPos = new THREE.Vector3()
const _polePos = new THREE.Vector3()
const _guardA = new THREE.Vector3()
const _guardB = new THREE.Vector3()
const _contactPos = new THREE.Vector3()
const _dir = new THREE.Vector3()
const _sepA = new THREE.Vector3()
const _sepB = new THREE.Vector3()
const _hipsA = new THREE.Vector3()
const _hipsB = new THREE.Vector3()
const _jointWorld = new THREE.Vector3()
const _chestOrigin = new THREE.Vector3()
const _hipsOrigin = new THREE.Vector3()
const _curRel = new THREE.Vector3()
const _limbVel = new THREE.Vector3()
const _outwardDir = new THREE.Vector3()

export function preventArmOverlap(rig: BoxerRig) {
  rig.leftFist.getWorldPosition(_fistL)
  rig.rightFist.getWorldPosition(_fistR)
  const dist = _fistL.distanceTo(_fistR)
  if (dist < 0.22) {
    const pushOut = (0.22 - dist) * 1.4
    rig.leftShoulder.rotation.z += pushOut
    rig.rightShoulder.rotation.z -= pushOut
  }
}

export function updateStrikeWhooshAudio(f: FighterAgent, audio: ArenaAudio) {
  const spec = f.activeStrikeSpec
  if (!spec || f.intent !== 'attack' || f.knockdownState !== 'none') return

  const u = f.actionTime / Math.max(0.001, f.actionDuration)
  const kind: SwingKind = spec.isKick
    ? 'kick'
    : spec.severity === 'crushing' || spec.severity === 'heavy'
      ? 'heavy'
      : 'jab'

  for (let i = 0; i < spec.windows.length; i++) {
    if (f.whooshWindowsUsed.has(i)) continue
    const [wStart] = spec.windows[i]
    const triggerU = Math.max(0.04, wStart - 0.05)
    if (u >= triggerU) {
      f.whooshWindowsUsed.add(i)
      audio.playSwingWhoosh(kind, spec.severity === 'crushing' ? 1.15 : 0.9)
    }
  }
}

export function updateLimbSwingAudio(f: FighterAgent, simDt: number, audio: ArenaAudio) {
  if (simDt <= 0.0001) return

  f.rig.chest.getWorldPosition(_chestOrigin)
  f.rig.hips.getWorldPosition(_hipsOrigin)

  const tr = f.limbTrackers

  for (let i = 0; i < 4; i++) {
    if (tr.cooldown[i] > 0) {
      tr.cooldown[i] = Math.max(0, tr.cooldown[i] - simDt)
    }

    const isFoot = i >= 2
    const node =
      i === 0
        ? f.rig.leftFist
        : i === 1
          ? f.rig.rightFist
          : i === 2
            ? f.rig.leftBall
            : f.rig.rightBall

    const origin = isFoot ? _hipsOrigin : _chestOrigin
    node.getWorldPosition(_curRel).sub(origin)

    if (!tr.initialized) {
      tr.prevRelPos[i].copy(_curRel)
      continue
    }

    _limbVel.subVectors(_curRel, tr.prevRelPos[i]).divideScalar(simDt)
    tr.prevRelPos[i].copy(_curRel)

    const len = _curRel.length()
    if (len < 0.05) continue
    _outwardDir.copy(_curRel).divideScalar(len)

    const outwardSpeed = _limbVel.dot(_outwardDir)
    const triggerThresh = isFoot ? 4.8 : 4.2
    const rearmThresh = isFoot ? 1.5 : 1.3

    if (outwardSpeed < rearmThresh) {
      tr.armed[i] = true
    }

    if (
      f.intent === 'attack' &&
      f.knockdownState === 'none' &&
      f.actionTime > 0.05 &&
      tr.armed[i] &&
      tr.cooldown[i] <= 0 &&
      outwardSpeed >= triggerThresh &&
      outwardSpeed < 22
    ) {
      tr.armed[i] = false
      tr.cooldown[i] = 0.26
      audio.playLimbWhoosh(isFoot, outwardSpeed)
    }
  }

  tr.initialized = true
}

export function resolveBodySeparation(a: FighterAgent, b: FighterAgent) {
  if (a.knockdownState !== 'none' && b.knockdownState === 'none') {
    pushStandingClearOfDowned(b, a)
    return
  }
  if (b.knockdownState !== 'none' && a.knockdownState === 'none') {
    pushStandingClearOfDowned(a, b)
    return
  }

  getWorldHipsXZ(a, _sepA)
  getWorldHipsXZ(b, _sepB)

  const minDist = COMBAT_TUNING.minBodySeparationM
  const dx = _sepB.x - _sepA.x
  const dz = _sepB.z - _sepA.z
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

function pushStandingClearOfDowned(standing: FighterAgent, downed: FighterAgent) {
  getWorldHipsXZ(standing, _sepA)
  const downedParts = [downed.rig.hips, downed.rig.chest, downed.rig.headTop]
  const minClearance = 0.74

  for (const part of downedParts) {
    part.getWorldPosition(_sepB)
    const dx = _sepA.x - _sepB.x
    const dz = _sepA.z - _sepB.z
    const dist = Math.hypot(dx, dz)
    if (dist < minClearance && dist > 0.0001) {
      const push = minClearance - dist
      const nx = dx / dist
      const nz = dz / dist
      _sepA.x += nx * push
      _sepA.z += nz * push
      standing.pin.worldPos.x += nx * push
      standing.pin.worldPos.z += nz * push
      standing.pin.lockedFootWorldPos.x += nx * push
      standing.pin.lockedFootWorldPos.z += nz * push
      standing.rig.root.position.copy(standing.pin.worldPos)
    }
  }
}

export function applyPunchAimHoming(f: FighterAgent, opp: FighterAgent, dist: number) {
  if (
    f.intent !== 'attack' ||
    !f.activeClip ||
    !f.activeStrikeSpec ||
    f.activeStrikeSpec.isKick ||
    opp.intent === 'dodge' ||
    opp.knockdownState !== 'none'
  ) {
    return
  }

  const spec = f.activeStrikeSpec
  const isFistStrike = spec.hand === 'left' || spec.hand === 'right' || spec.hand === 'both'
  if (!isFistStrike || dist > spec.maxRangeM + 0.22) return

  const u = f.actionTime / Math.max(0.05, spec.effectiveDuration)
  const distToPeak = Math.abs(u - f.activeClip.impactU)
  const peakFactor = THREE.MathUtils.clamp(1 - distToPeak / 0.34, 0.25, 1)
  const aimBlend = peakFactor * (spec.isShortArm ? 0.88 : 0.78)
  const extraExtend =
    COMBAT_TUNING.basePunchExtendM + (spec.isShortArm ? COMBAT_TUNING.shortPunchExtraExtendM : 0)

  if (aimBlend <= 0.02) return

  const tObj = spec.target === 'body' ? opp.rig.bodyTarget : opp.rig.chinTarget
  tObj.getWorldPosition(_targetPos)
  getWorldHipsXZ(f, _hipsA)
  _dir.set(_targetPos.x - _hipsA.x, 0, _targetPos.z - _hipsA.z)
  if (_dir.lengthSq() > 1e-4) {
    _dir.normalize()
    _targetPos.addScaledVector(_dir, extraExtend * peakFactor)
  }

  const arch = f.rig.archetype
  const m = f.stanceSign === -1
  const useLeft =
    spec.hand === 'both' || (spec.hand === 'left' && !m) || (spec.hand === 'right' && m)
  const useRight =
    spec.hand === 'both' || (spec.hand === 'right' && !m) || (spec.hand === 'left' && m)

  if (useLeft && spec.hand !== 'both') {
    f.rig.leftElbow.getWorldPosition(_polePos)
    solveArmPoleIK(
      f.rig.leftShoulder,
      f.rig.leftElbow,
      _targetPos,
      _polePos,
      arch.upperArmLen,
      arch.forearmLen + 0.12,
      aimBlend
    )
  } else if (useRight && spec.hand !== 'both') {
    f.rig.rightElbow.getWorldPosition(_polePos)
    solveArmPoleIK(
      f.rig.rightShoulder,
      f.rig.rightElbow,
      _targetPos,
      _polePos,
      arch.upperArmLen,
      arch.forearmLen + 0.12,
      aimBlend
    )
  }
}

function getWeaponNodes(attacker: FighterAgent): THREE.Object3D[] {
  const spec = attacker.activeStrikeSpec
  if (!spec) return []
  const m = attacker.stanceSign === -1
  switch (spec.hand) {
    case 'left':
      return [m ? attacker.rig.rightFist : attacker.rig.leftFist]
    case 'right':
      return [m ? attacker.rig.leftFist : attacker.rig.rightFist]
    case 'leftFoot':
      return [m ? attacker.rig.rightBall : attacker.rig.leftBall]
    case 'rightFoot':
      return [m ? attacker.rig.leftBall : attacker.rig.rightBall]
    case 'bothFeet':
      return [attacker.rig.leftBall, attacker.rig.rightBall]
    default:
      return [attacker.rig.leftFist, attacker.rig.rightFist]
  }
}

export function checkMidAirClash(
  hero: FighterAgent,
  rival: FighterAgent,
  hooks: CombatPhysicsHooks
): boolean {
  if (!hero.activeStrikeSpec || !rival.activeStrikeSpec) return false

  const aWeapons = getWeaponNodes(hero)
  const bWeapons = getWeaponNodes(rival)

  for (const wa of aWeapons) {
    wa.getWorldPosition(_weaponPos)
    for (const wb of bWeapons) {
      wb.getWorldPosition(_targetPos)
      if (_weaponPos.distanceTo(_targetPos) < 0.23) {
        _contactPos.copy(_weaponPos).lerp(_targetPos, 0.5)
        _dir.set(0, 1, 0)
        hooks.director.onImpact({ pos: _contactPos, dir: _dir, severity: 'clash' })
        hooks.onHitStop(0.035)
        hero.recoilPitchVel -= 3.8
        rival.recoilPitchVel -= 3.8
        hooks.onStatus('WRC STEEL CLASH!')
        return true
      }
    }
  }
  return false
}

export function checkStrikeHit(
  attacker: FighterAgent,
  defender: FighterAgent,
  hooks: CombatPhysicsHooks
) {
  const spec = attacker.activeStrikeSpec
  if (!spec || attacker.intent !== 'attack') return
  if (defender.knockdownState !== 'none' && !spec.hitsDowned) return

  const u = attacker.actionTime / Math.max(0.001, attacker.actionDuration)
  const weapons = getWeaponNodes(attacker)

  spec.windows.forEach(([wStart, wEnd], idx) => {
    if (attacker.hitWindowsUsed.has(idx) || u < wStart || u > wEnd) return

    const isBody = spec.target === 'body'
    const isLegs = spec.target === 'legs'
    const targetObj = isLegs
      ? defender.rig.leftKnee
      : isBody
        ? defender.rig.bodyTarget
        : defender.rig.chinTarget
    targetObj.getWorldPosition(_targetPos)

    defender.rig.leftFist.getWorldPosition(_guardA)
    defender.rig.rightFist.getWorldPosition(_guardB)

    for (const w of weapons) {
      w.getWorldPosition(_weaponPos)
      const distToHurt = _weaponPos.distanceTo(_targetPos)
      const distToGuard = Math.min(_weaponPos.distanceTo(_guardA), _weaponPos.distanceTo(_guardB))

      const hurtRadius = isLegs ? 0.52 : spec.isKick ? 0.48 : isBody ? 0.4 : 0.38
      const isBlocking = defender.intent === 'block'
      const guardRadius =
        defender.knockdownState !== 'none' || isLegs ? 0 : isBlocking ? 0.36 : 0.14

      const hitGuard =
        guardRadius > 0 && (isBlocking || (distToGuard <= guardRadius && distToGuard < distToHurt))
      const hitClean = distToHurt <= hurtRadius

      if (!hitClean && !(isBlocking && distToGuard <= guardRadius)) continue

      attacker.hitWindowsUsed.add(idx)

      if (attacker.activeClip) {
        defender.oppRecentCategories.push(attacker.activeClip.category)
        if (defender.oppRecentCategories.length > 5) defender.oppRecentCategories.shift()
      }

      if (defender.knockdownState === 'none' && defender.intent === 'dodge') {
        hooks.onEvade?.()
        hooks.onStatus(`${defender.profile.archetype.name} EVADES!`)
        return
      }

      const blocked = isBlocking || (hitGuard && !hitClean)
      const dmg = blocked ? spec.damage * COMBAT_TUNING.blockChipDamageMult : spec.damage
      defender.hp = Math.max(0, defender.hp - dmg)

      if (blocked && defender.knockdownState === 'none') {
        defender.counterWindowTimer = COMBAT_TUNING.counterWindowSec
        hooks.onStatus(`${defender.profile.archetype.name} BLOCKS!`)
      } else if (!blocked && spec.isProbe) {
        attacker.followUpTimer = COMBAT_TUNING.followUpWindowSec
      }

      if (isBody || isLegs) defender.bodyDamage = Math.min(1, defender.bodyDamage + dmg / 75)
      else defender.headDamage = Math.min(1, defender.headDamage + dmg / 65)
      hooks.director.applyDamage(defender.rig, defender.headDamage, defender.bodyDamage)

      _contactPos.copy(_weaponPos).lerp(_targetPos, 0.5)
      getWorldHipsXZ(attacker, _sepA)
      getWorldHipsXZ(defender, _sepB)
      _dir.set(_sepB.x - _sepA.x, 0.28, _sepB.z - _sepA.z).normalize()

      const severity: ImpactSeverity = blocked ? 'blocked' : spec.severity
      hooks.director.onImpact({
        pos: _contactPos,
        dir: _dir,
        severity,
        isBodyShot: isBody || isLegs,
      })

      hooks.onHitStop(blocked ? 0.022 : spec.hitStop)
      hooks.onCut()

      if (defender.knockdownState === 'none') {
        const recoilScale = blocked ? 0.32 : spec.severity === 'crushing' ? 1.4 : 0.9
        defender.recoilPitchVel -= 9.5 * recoilScale
        defender.recoilYawVel += (Math.random() > 0.5 ? 1 : -1) * 10.5 * recoilScale

        const push = blocked ? 0.04 : spec.severity === 'crushing' ? 0.16 : 0.08
        defender.pin.worldPos.x += _dir.x * push
        defender.pin.worldPos.z += _dir.z * push
        defender.pin.lockedFootWorldPos.x += _dir.x * push
        defender.pin.lockedFootWorldPos.z += _dir.z * push
      }

      if (defender.hp <= 0) {
        triggerKnockdown(defender, hooks.catalog)
        const move = (attacker.activeClip?.moveName ?? 'knockout strike')
          .replace(/_/g, ' ')
          .toUpperCase()
        hooks.onKnockout(attacker, defender, move)
        break
      }

      if (
        !blocked &&
        defender.knockdownState === 'none' &&
        (spec.tripsOnHit ||
          (spec.severity === 'crushing' &&
            defender.hp < defender.maxHp * 0.4 &&
            Math.random() < 0.28))
      ) {
        triggerKnockdown(defender, hooks.catalog)
        hooks.onSlowMo(0.55)
        hooks.onStatus(spec.tripsOnHit ? 'LEG SWEEP — DOWN!' : 'CRUSHING KNOCKDOWN!')
      }
      break
    }
  })
}

export function triggerKnockdown(defender: FighterAgent, catalog: ClipCatalog) {
  if (defender.knockdownState !== 'none') return
  recenterRootUnderHips(defender)
  const koClips = catalog.knockdowns
  defender.knockdownState = 'falling'
  defender.knockdownTimer = 0
  defender.knockdownClip =
    koClips.length > 0 ? koClips[Math.floor(Math.random() * koClips.length)] : null
  defender.standupClip = null
  defender.knockdownAnchorX = defender.pin.worldPos.x
  defender.knockdownAnchorZ = defender.pin.worldPos.z
  defender.slamPlayed = false
  defender.activeStrikeSpec = undefined
}

function keepDownedBodyInsideCage(f: FighterAgent) {
  f.rig.root.updateMatrixWorld(true)
  const limit = WALL_APOTHEM - 0.18
  const checkNodes = [f.rig.hips, f.rig.chest, f.rig.headTop, f.rig.leftHeel, f.rig.rightHeel]

  for (const w of WALL_NORMALS) {
    let maxPen = 0
    for (const node of checkNodes) {
      node.getWorldPosition(_jointWorld)
      const pen = _jointWorld.x * w.nx + _jointWorld.z * w.nz - limit
      if (pen > maxPen) maxPen = pen
    }
    if (maxPen > 0) {
      f.knockdownAnchorX -= w.nx * maxPen
      f.knockdownAnchorZ -= w.nz * maxPen
      f.pin.worldPos.x = f.knockdownAnchorX
      f.pin.worldPos.z = f.knockdownAnchorZ
      f.rig.root.position.set(f.knockdownAnchorX, FLOOR_SURFACE_Y, f.knockdownAnchorZ)
      f.rig.root.updateMatrixWorld(true)
    }
  }
}

export function updateKnockdownPose(
  f: FighterAgent,
  opp: FighterAgent,
  simDt: number,
  hooks: CombatPhysicsHooks
) {
  f.knockdownTimer += simDt
  f.pin.worldPos.x = f.knockdownAnchorX
  f.pin.worldPos.z = f.knockdownAnchorZ
  f.pin.hasLockedFoot = false
  f.rig.root.position.set(f.knockdownAnchorX, FLOOR_SURFACE_Y, f.knockdownAnchorZ)

  if (f.knockdownState === 'falling') {
    if (f.knockdownClip) {
      const p = Math.min(1, f.knockdownTimer / Math.max(0.5, f.knockdownClip.durationSec * 0.78))
      applyClipPose(f.rig, p, f.knockdownClip, 0.35, f.stanceSign)
      keepDownedBodyInsideCage(f)
      enforceFloorContact(f.rig, FLOOR_SURFACE_Y, true)
      if (p >= 0.65 && !f.slamPlayed) {
        f.slamPlayed = true
        hooks.director.onMatSlam(f.rig.root.position)
      }
      if (p >= 1) {
        f.knockdownState = 'down'
        f.knockdownTimer = 0
      }
    } else {
      const p = Math.min(1, f.knockdownTimer / 0.45)
      applyKnockdownFallPose(f.rig, p)
      keepDownedBodyInsideCage(f)
      enforceFloorContact(f.rig, FLOOR_SURFACE_Y, true)
      if (p >= 0.85 && !f.slamPlayed) {
        f.slamPlayed = true
        hooks.director.onMatSlam(f.rig.root.position)
      }
      if (p >= 1) {
        f.knockdownState = 'down'
        f.knockdownTimer = 0
      }
    }
  } else if (f.knockdownState === 'down') {
    if (f.knockdownClip) applyClipPose(f.rig, 1, f.knockdownClip, 0.3, f.stanceSign)
    else applyKnockdownFallPose(f.rig, 1)
    keepDownedBodyInsideCage(f)
    enforceFloorContact(f.rig, FLOOR_SURFACE_Y, true)

    if (f.hp > 0 && f.knockdownTimer > 1.0) {
      f.rig.root.updateMatrixWorld(true)
      getWorldHipsXZ(f, _hipsA)
      const clamped = Math.hypot(_hipsA.x, _hipsA.z)
      const s = clamped > COMBAT_TUNING.ringWalkLimit ? COMBAT_TUNING.ringWalkLimit / clamped : 1
      f.knockdownAnchorX = _hipsA.x * s
      f.knockdownAnchorZ = _hipsA.z * s

      f.pin.worldPos.set(f.knockdownAnchorX, FLOOR_SURFACE_Y, f.knockdownAnchorZ)
      f.rig.root.position.set(f.knockdownAnchorX, FLOOR_SURFACE_Y, f.knockdownAnchorZ)
      f.rig.hips.position.x = 0
      f.rig.hips.position.z = 0

      const standups = hooks.catalog.standups
      f.standupClip =
        standups.length > 0 ? standups[Math.floor(Math.random() * standups.length)] : null
      f.knockdownState = 'standing'
      f.knockdownTimer = 0
    }
  } else if (f.knockdownState === 'standing') {
    opp.rig.root.updateMatrixWorld(true)
    getWorldHipsXZ(opp, _hipsB)
    const desiredYaw = Math.atan2(_hipsB.x - f.knockdownAnchorX, _hipsB.z - f.knockdownAnchorZ)

    if (f.standupClip) {
      const standDur = Math.max(0.9, f.standupClip.durationSec / 1.45)
      const p = Math.min(1, f.knockdownTimer / standDur)
      applyClipPose(f.rig, p, f.standupClip, 0.35, f.stanceSign)
      f.rig.hips.position.x = 0
      f.rig.hips.position.z = 0
      enforceFloorContact(f.rig, FLOOR_SURFACE_Y, true)

      if (p > 0.25) {
        const err = normalizeAngle(desiredYaw - f.pin.facingYaw)
        f.pin.facingYaw = normalizeAngle(f.pin.facingYaw + err * Math.min(1, simDt * 7.5))
        f.rig.root.rotation.y = f.pin.facingYaw
      }

      if (p >= 1) {
        f.knockdownState = 'none'
        f.standupClip = null
        f.stamina = Math.min(f.maxStamina, f.stamina + 35)
        f.pin.facingYaw = desiredYaw
        f.rig.root.rotation.y = desiredYaw
        f.pin.worldPos.set(f.knockdownAnchorX, FLOOR_SURFACE_Y, f.knockdownAnchorZ)
        assignAction(f, 'idle', hooks.catalog.idles[0] ?? null, { duration: 0.35, loopClip: true })
      }
    } else {
      const p = Math.min(1, f.knockdownTimer / 1.1)
      applyTechnicalStandUpPose(f.rig, p)
      f.rig.hips.position.x = 0
      f.rig.hips.position.z = 0
      enforceFloorContact(f.rig, FLOOR_SURFACE_Y, true)

      if (p > 0.25) {
        const err = normalizeAngle(desiredYaw - f.pin.facingYaw)
        f.pin.facingYaw = normalizeAngle(f.pin.facingYaw + err * Math.min(1, simDt * 7.5))
        f.rig.root.rotation.y = f.pin.facingYaw
      }

      if (p >= 1) {
        f.knockdownState = 'none'
        f.stamina = Math.min(f.maxStamina, f.stamina + 35)
        f.pin.facingYaw = desiredYaw
        f.rig.root.rotation.y = desiredYaw
        f.pin.worldPos.set(f.knockdownAnchorX, FLOOR_SURFACE_Y, f.knockdownAnchorZ)
        assignAction(f, 'idle', hooks.catalog.idles[0] ?? null, { duration: 0.35, loopClip: true })
      }
    }
  }

  f.rig.root.position.x = f.knockdownAnchorX
  f.rig.root.position.z = f.knockdownAnchorZ
}