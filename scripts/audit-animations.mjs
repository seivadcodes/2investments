import { readdir, readFile, writeFile } from 'fs/promises'
import path from 'path'

const ANIM_DIR = path.join(process.cwd(), 'public', 'animations')
const CLIPS_DIR = path.join(ANIM_DIR, 'clips')
const MANIFEST_PATH = path.join(ANIM_DIR, 'manifest.json')

const NON_COMBAT_CATEGORIES = new Set([
  'idle',
  'walk',
  'block',
  'dodge',
  'knockdown',
  'hit_react',
  'taunt',
])

function classifyClip(clip) {
  const name = String(clip.moveName || '').toLowerCase()
  const dur = Number(clip.durationSec) || 0.75
  const limb = String(clip.strikeLimb || 'leftFist')
  const kfs = Array.isArray(clip.keyframes) ? clip.keyframes : []

  // 1. Strict priority rules (prevents long clips from being mislabeled as "combo")
  let category = 'strike'

  if (/death|knockdown|dying|ko\b|fall_back|falling_back/.test(name)) {
    category = 'knockdown'
  } else if (/idle|stance/.test(name)) {
    category = 'idle'
  } else if (/^run|running|walk|strafe|jog|sprint|footwork/.test(name)) {
    category = 'walk'
  } else if (/block|parry/.test(name)) {
    category = 'block'
  } else if (/hit_react|hurt|stagger/.test(name)) {
    category = 'hit_react'
  } else if (/taunt|victory|cheer/.test(name)) {
    category = 'taunt'
  } else if (/dodge|slip|duck|weave|evade|esquiva\b|roll/.test(name) && !/kick|armada|punch|combo/.test(name)) {
    category = 'dodge'
  } else if (/flip|cartwheel|backflip|somersault/.test(name) && !/kick|punch/.test(name)) {
    category = 'dodge'
  } else if (
    /combo|quad|flurry|fist_fight|punching_bag|_to_|123/.test(name) ||
    (dur > 1.85 && !/idle|block|death|dodge|walk/.test(name))
  ) {
    category = 'combo'
  } else if (/sweep/.test(name)) {
    category = 'kick'
  } else if (/kick|roundhouse|armada|bencao|chapa|martelo|meia_lua|crescent|teep/.test(name)) {
    category = 'kick'
  } else if (/knee/.test(name)) {
    category = 'knee'
  } else if (/elbow/.test(name)) {
    category = 'elbow'
  } else if (/uppercut/.test(name)) {
    category = 'uppercut'
  } else if (/hook/.test(name)) {
    category = 'hook'
  } else if (/cross|straight/.test(name)) {
    category = 'cross'
  } else if (/jab/.test(name)) {
    category = 'jab'
  } else if (limb.includes('Foot') && !/punch|fist|box|fight/.test(name)) {
    category = 'kick'
  } else {
    category = 'strike'
  }

  // 2. Build clean, non-contradictory tags from filename + 3D keyframe physics
  const tags = new Set()

  const hasAirborne = kfs.some((kf) => kf?.stanceFoot === 'none')
  const maxHipTwist = kfs.reduce(
    (max, kf) => Math.max(max, Math.abs(Number(kf?.pose?.hips?.y) || 0)),
    0
  )

  if (category === 'block') {
    tags.add('technical')
    if (/body|chest|shell|tight/.test(name)) {
      tags.add('shell')
      tags.add('body_guard')
    } else if (/inward|outward|parry/.test(name)) {
      tags.add('parry')
      tags.add('high_guard')
    } else {
      tags.add('high_guard')
    }
  } else if (category === 'idle' || category === 'walk' || category === 'knockdown') {
    if (category === 'idle' && /bounc/.test(name)) tags.add('snappy')
    if (category === 'walk' && /run|sprint/.test(name)) tags.add('fast')
  } else if (category === 'dodge') {
    tags.add('evasive')
    if (/flip|spin|cartwheel|backflip/.test(name) || hasAirborne) {
      tags.add('flashy')
      tags.add('aerial')
    } else {
      tags.add('technical')
    }
  } else {
    // Offensive combat categories
    if (category === 'combo') tags.add('combo')
    if (dur <= 0.78) tags.add('snappy')
    else if (dur >= 1.1 && category !== 'combo') tags.add('heavy')

    if (maxHipTwist > 0.75) tags.add('power')
    else tags.add('technical')

    if (/sweep/.test(name)) {
      tags.add('sweep')
      tags.add('low')
    }
    if (/kick|armada|bencao|chapa|martelo|meia_lua|crescent/.test(name)) {
      tags.add('kick')
    }
    if (
      /spin|flip|flying|jump|tornado|armada|meia_lua|martelo|esquiva/.test(name) ||
      hasAirborne
    ) {
      tags.add('flashy')
    }
    if (hasAirborne || /flying|jump|flip/.test(name)) {
      tags.add('aerial')
    }
    if (/brawl|haymaker|wild|mutant|street|fist_fight/.test(name)) {
      tags.add('brawler')
    }

    if (limb.startsWith('left')) tags.add('lead_side')
    else tags.add('rear_side')
  }

  // Clean up dummyDown flag for non-combat moves
  const dummyDown = NON_COMBAT_CATEGORIES.has(category) ? false : Boolean(clip.dummyDown)

  return {
    category,
    tags: Array.from(tags),
    dummyDown,
  }
}

async function main() {
  const files = (await readdir(CLIPS_DIR)).filter((f) => f.endsWith('.json')).sort()
  if (files.length === 0) {
    console.log('No clip JSON files found in public/animations/clips/')
    return
  }

  let existingManifestMap = new Map()
  try {
    const rawManifest = JSON.parse(await readFile(MANIFEST_PATH, 'utf-8'))
    if (Array.isArray(rawManifest)) {
      for (const entry of rawManifest) {
        existingManifestMap.set(entry.moveName, entry)
      }
    }
  } catch {
    // Manifest will be rebuilt cleanly from clip files
  }

  const nextManifest = []
  let changedCount = 0

  for (const filename of files) {
    const fullPath = path.join(CLIPS_DIR, filename)
    const raw = await readFile(fullPath, 'utf-8')
    const clip = JSON.parse(raw)
    const moveName = String(clip.moveName || filename.replace(/\.json$/i, ''))

    const prevCat = clip.category
    const prevTags = Array.isArray(clip.tags) ? clip.tags.join(',') : ''

    const fixed = classifyClip({ ...clip, moveName })
    const updatedClip = {
      ...clip,
      moveName,
      category: fixed.category,
      tags: fixed.tags,
      dummyDown: fixed.dummyDown,
    }

    const nextTags = fixed.tags.join(',')
    const changed = prevCat !== fixed.category || prevTags !== nextTags

    if (changed) {
      changedCount++
      await writeFile(fullPath, JSON.stringify(updatedClip, null, 2), 'utf-8')
      console.log(
        `FIXED  ${moveName.padEnd(32)} ${String(prevCat).padEnd(10)} -> ${fixed.category.padEnd(10)} [${fixed.tags.join(', ')}]`
      )
    }

    const prevEntry = existingManifestMap.get(moveName)
    nextManifest.push({
      moveName,
      category: updatedClip.category,
      tags: updatedClip.tags,
      durationSec: Number(updatedClip.durationSec) || 0.75,
      impactU: Number(updatedClip.impactU) ?? 0.5,
      strikeLimb: String(updatedClip.strikeLimb || 'leftFist'),
      targetDistanceM: Number(updatedClip.targetDistanceM) || 1.2,
      dummyDown: Boolean(updatedClip.dummyDown),
      file: `/animations/clips/${filename}`,
      updatedAt: changed ? new Date().toISOString() : (prevEntry?.updatedAt ?? new Date().toISOString()),
    })
  }

  nextManifest.sort((a, b) => a.moveName.localeCompare(b.moveName))
  await writeFile(MANIFEST_PATH, JSON.stringify(nextManifest, null, 2), 'utf-8')

  const counts = nextManifest.reduce((acc, m) => {
    acc[m.category] = (acc[m.category] || 0) + 1
    return acc
  }, {})

  console.log('\n--- AUDIT COMPLETE ---')
  console.log(`Total clips: ${nextManifest.length} | Updated: ${changedCount}`)
  console.log('Category breakdown:', counts)
}

main().catch((err) => {
  console.error('Audit failed:', err)
  process.exit(1)
})