import { NextRequest, NextResponse } from 'next/server'
import { mkdir, readFile, writeFile } from 'fs/promises'
import path from 'path'

export interface AnimationManifestEntry {
  moveName: string
  category: string
  tags: string[]
  durationSec: number
  impactU: number
  strikeLimb: string
  targetDistanceM: number
  dummyDown: boolean
  file: string
  updatedAt: string
}

const ANIM_DIR = path.join(process.cwd(), 'public', 'animations')
const CLIPS_DIR = path.join(ANIM_DIR, 'clips')
const MANIFEST_PATH = path.join(ANIM_DIR, 'manifest.json')

async function readManifest(): Promise<AnimationManifestEntry[]> {
  try {
    const raw = await readFile(MANIFEST_PATH, 'utf-8')
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export async function GET() {
  const manifest = await readManifest()
  return NextResponse.json({ count: manifest.length, animations: manifest })
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const rawName = String(body?.moveName || '').trim()
    const safeName = rawName
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')

    if (!safeName) {
      return NextResponse.json({ error: 'Valid moveName is required' }, { status: 400 })
    }
    if (!Array.isArray(body?.keyframes) || body.keyframes.length === 0) {
      return NextResponse.json({ error: 'Keyframes array is required' }, { status: 400 })
    }

    await mkdir(CLIPS_DIR, { recursive: true })

    const clipFilename = `${safeName}.json`
    const clipPath = path.join(CLIPS_DIR, clipFilename)
    const clipPayload = {
      ...body,
      moveName: safeName,
    }

    await writeFile(clipPath, JSON.stringify(clipPayload, null, 2), 'utf-8')

    const manifest = await readManifest()
    const entry: AnimationManifestEntry = {
      moveName: safeName,
      category: String(body.category || 'strike'),
      tags: Array.isArray(body.tags) ? body.tags.map(String) : [],
      durationSec: Number(body.durationSec) || 0.65,
      impactU: Number(body.impactU) ?? 0.5,
      strikeLimb: String(body.strikeLimb || 'leftFist'),
      targetDistanceM: Number(body.targetDistanceM) || 1.2,
      dummyDown: Boolean(body.dummyDown),
      file: `/animations/clips/${clipFilename}`,
      updatedAt: new Date().toISOString(),
    }

    const existingIdx = manifest.findIndex((m) => m.moveName === safeName)
    if (existingIdx >= 0) {
      manifest[existingIdx] = entry
    } else {
      manifest.push(entry)
    }

    manifest.sort((a, b) => a.moveName.localeCompare(b.moveName))
    await writeFile(MANIFEST_PATH, JSON.stringify(manifest, null, 2), 'utf-8')

    return NextResponse.json({
      ok: true,
      savedTo: `public/animations/clips/${clipFilename}`,
      totalAnimations: manifest.length,
      entry,
    })
  } catch (err) {
    console.error('Failed to save animation:', err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to save animation' },
      { status: 500 }
    )
  }
}