import { readdir, readFile } from 'fs/promises'
import path from 'path'

const CLIPS_DIR = path.join(process.cwd(), 'public', 'animations', 'clips')

function analyzeClip(clip, fallbackName) {
  const name = String(clip.moveName || fallbackName)
  const category = String(clip.category || 'strike')
  const dur = Number(clip.durationSec) || 0
  const impactU = Number(clip.impactU) ?? 0.5
  const limb = String(clip.strikeLimb || 'leftFist')
  const kfs = Array.isArray(clip.keyframes) ? clip.keyframes : []

  let maxHipXZ = 0
  let maxHipY = 0
  let minHipY = Infinity
  let maxChestTwist = 0
  let maxHipTwist = 0
  let maxHeadYaw = 0
  let maxHeadPitch = 0
  let maxArmAngle = 0
  let maxLegLift = 0
  let airborneFrames = 0

  for (const kf of kfs) {
    if (kf?.stanceFoot === 'none') airborneFrames++
    const p = kf?.pose || {}
    const hp = p.hipPos || {}
    const hips = p.hips || {}
    const chest = p.chest || {}
    const neck = p.neck || {}

    const hipXZ = Math.hypot(Number(hp.x) || 0, Number(hp.z) || 0)
    const hipY = Number(hp.y) || 0
    if (hipXZ > maxHipXZ) maxHipXZ = hipXZ
    if (hipY > maxHipY) maxHipY = hipY
    if (hipY < minHipY) minHipY = hipY

    maxHipTwist = Math.max(maxHipTwist, Math.abs(Number(hips.y) || 0))
    maxChestTwist = Math.max(maxChestTwist, Math.abs(Number(chest.y) || 0))
    maxHeadYaw = Math.max(maxHeadYaw, Math.abs(Number(neck.y) || 0))
    maxHeadPitch = Math.max(maxHeadPitch, Math.abs(Number(neck.x) || 0))

    const lSh = p.leftShoulder || {}
    const rSh = p.rightShoulder || {}
    const armMag = Math.max(
      Math.hypot(Number(lSh.x) || 0, Number(lSh.y) || 0, Number(lSh.z) || 0),
      Math.hypot(Number(rSh.x) || 0, Number(rSh.y) || 0, Number(rSh.z) || 0)
    )
    if (armMag > maxArmAngle) maxArmAngle = armMag

    const lHp = p.leftHip || {}
    const rHp = p.rightHip || {}
    const legMag = Math.max(
      Math.hypot(Number(lHp.x) || 0, Number(lHp.z) || 0),
      Math.hypot(Number(rHp.x) || 0, Number(rHp.z) || 0)
    )
    if (legMag > maxLegLift) maxLegLift = legMag
  }

  const flags = []
  if (maxHeadYaw > 0.45 || maxChestTwist > 0.65) flags.push('LOOKS_AWAY')
  if (category !== 'block' && category !== 'idle' && category !== 'walk' && category !== 'knockdown') {
    if (limb.includes('Fist') && armMagIsShort(maxArmAngle, maxHipXZ)) flags.push('SHORT_PUNCH')
    if (limb.includes('Foot') && maxLegLift < 0.75) flags.push('LOW_LEG_LIFT')
  }
  if (maxHipXZ > 0.9) flags.push('BIG_TRAVEL')
  if (airborneFrames > 0) flags.push(`AIR(${airborneFrames})`)

  return {
    name,
    category,
    dur: dur.toFixed(2),
    impactU: impactU.toFixed(2),
    limb,
    hipXZ: maxHipXZ.toFixed(2),
    chestY: maxChestTwist.toFixed(2),
    headY: maxHeadYaw.toFixed(2),
    arm: maxArmAngle.toFixed(2),
    leg: maxLegLift.toFixed(2),
    flags: flags.join(',') || 'OK',
  }
}

function armMagIsShort(maxArmAngle, maxHipXZ) {
  return maxArmAngle < 1.15 && maxHipXZ < 0.35
}

async function main() {
  const files = (await readdir(CLIPS_DIR)).filter((f) => f.endsWith('.json')).sort()
  if (files.length === 0) {
    console.log('No JSON files found in', CLIPS_DIR)
    return
  }

  const rows = []
  for (const file of files) {
    const raw = await readFile(path.join(CLIPS_DIR, file), 'utf-8')
    const clip = JSON.parse(raw)
    rows.push(analyzeClip(clip, file.replace(/\.json$/i, '')))
  }

  console.log(
    'MOVE'.padEnd(28) +
      'CAT'.padEnd(10) +
      'DUR'.padEnd(6) +
      'IMP'.padEnd(6) +
      'LIMB'.padEnd(10) +
      'HIPXZ'.padEnd(7) +
      'CHST_Y'.padEnd(8) +
      'HEAD_Y'.padEnd(8) +
      'ARM'.padEnd(6) +
      'LEG'.padEnd(6) +
      'FLAGS'
  )
  console.log('-'.repeat(106))

  for (const r of rows) {
    console.log(
      r.name.padEnd(28) +
        r.category.padEnd(10) +
        r.dur.padEnd(6) +
        r.impactU.padEnd(6) +
        r.limb.padEnd(10) +
        r.hipXZ.padEnd(7) +
        r.chestY.padEnd(8) +
        r.headY.padEnd(8) +
        r.arm.padEnd(6) +
        r.leg.padEnd(6) +
        r.flags
    )
  }
}

main().catch((err) => {
  console.error('Inspect failed:', err)
  process.exit(1)
})