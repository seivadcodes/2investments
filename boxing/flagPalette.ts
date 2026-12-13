import * as THREE from 'three'

export interface ExtractedFlagPalette {
  armorHex: number
  secondaryHex: number
  trimHex: number
  glowHex: number
  glowCoreHex: number
  flagTexture: THREE.CanvasTexture
}

export interface LiveryTargets {
  applyArmorColor: (hex: number) => void
  applySecondaryColor: (hex: number) => void
  trimMat: THREE.MeshStandardMaterial
  glowOuterMat: THREE.MeshStandardMaterial
  glowCoreMat: THREE.MeshStandardMaterial
  lights: THREE.PointLight[]
  flagBadgeMat: THREE.MeshStandardMaterial
}

const paletteCache = new Map<string, Promise<ExtractedFlagPalette>>()

function rgbToHsl(r: number, g: number, b: number) {
  r /= 255
  g /= 255
  b /= 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
  return { s, l }
}

function colorDist(a: [number, number, number], b: [number, number, number]) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

function toHex(r: number, g: number, b: number): number {
  return ((r & 0xff) << 16) | ((g & 0xff) << 8) | (b & 0xff)
}

function brightenHex(hex: number, factor = 0.65): number {
  const c = new THREE.Color(hex)
  c.lerp(new THREE.Color(0xffffff), factor)
  return c.getHex()
}

function extractColorsFromImage(img: HTMLImageElement): Omit<ExtractedFlagPalette, 'flagTexture'> {
  const w = 48
  const h = 36
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(img, 0, 0, w, h)

  const data = ctx.getImageData(0, 0, w, h).data
  const buckets = new Map<string, { r: number; g: number; b: number; count: number }>()

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 200) continue
    // Quantize to 24-step buckets to ignore SVG anti-aliasing fringes
    const r = Math.round(data[i] / 24) * 24
    const g = Math.round(data[i + 1] / 24) * 24
    const b = Math.round(data[i + 2] / 24) * 24
    const key = `${r},${g},${b}`
    const cur = buckets.get(key)
    if (cur) cur.count++
    else buckets.set(key, { r: Math.min(255, r), g: Math.min(255, g), b: Math.min(255, b), count: 1 })
  }

  const sorted = Array.from(buckets.values()).sort((a, b) => b.count - a.count)

  // Deduplicate visually similar shades so armor & secondary always contrast
  const distinct: [number, number, number][] = []
  for (const b of sorted) {
    const rgb: [number, number, number] = [b.r, b.g, b.b]
    if (distinct.every((d) => colorDist(d, rgb) > 68)) {
      distinct.push(rgb)
      if (distinct.length >= 4) break
    }
  }

  const c1 = distinct[0] ?? [59, 111, 166]
  const c2 = distinct[1] ?? [220, 228, 238]
  const c3 = distinct[2] ?? [148, 163, 184]

  // Pick the most saturated distinct color for visor/reactor glow
  let glowRgb = c1
  let bestScore = -1
  for (const rgb of distinct) {
    const { s, l } = rgbToHsl(rgb[0], rgb[1], rgb[2])
    const score = s * (1 - Math.abs(l - 0.5) * 1.4)
    if (score > bestScore) {
      bestScore = score
      glowRgb = rgb
    }
  }

  const armorHex = toHex(...c1)
  const secondaryHex = toHex(...c2)
  const trimHex = toHex(...c3)
  const glowHex = bestScore > 0.25 ? toHex(...glowRgb) : 0x38bdf8
  const glowCoreHex = brightenHex(glowHex, 0.72)

  return { armorHex, secondaryHex, trimHex, glowHex, glowCoreHex }
}

function createFlagTextureFromImage(img: HTMLImageElement): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 192
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)

  // Subtle dark steel frame around the flag patch
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.75)'
  ctx.lineWidth = 10
  ctx.strokeRect(0, 0, canvas.width, canvas.height)

  const tex = new THREE.CanvasTexture(canvas)
  if ('colorSpace' in tex) {
    ;(tex as THREE.Texture & { colorSpace: string }).colorSpace = THREE.SRGBColorSpace
  }
  tex.anisotropy = 4
  return tex
}

export function loadFlagPalette(iso2Code: string): Promise<ExtractedFlagPalette> {
  const key = iso2Code.toLowerCase()
  const cached = paletteCache.get(key)
  if (cached) return cached

  const promise = new Promise<ExtractedFlagPalette>((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      const colors = extractColorsFromImage(img)
      const flagTexture = createFlagTextureFromImage(img)
      resolve({ ...colors, flagTexture })
    }
    img.onerror = (err) => reject(err)
    img.src = `/flags/${key}.svg`
  })

  paletteCache.set(key, promise)
  return promise
}

/**
 * Asynchronously applies the real SVG flag texture + extracted colors
 * onto an already-built robot rig without blocking buildBoxer().
 */
export function applyFlagLiveryAsync(
  iso2Code: string,
  targets: LiveryTargets,
  invertAccent = false
) {
  loadFlagPalette(iso2Code)
    .then((pal) => {
      const primary = invertAccent ? pal.secondaryHex : pal.armorHex
      const secondary = invertAccent ? pal.armorHex : pal.secondaryHex

      targets.applyArmorColor(primary)
      targets.applySecondaryColor(secondary)
      targets.trimMat.color.setHex(pal.trimHex)

      targets.glowOuterMat.color.setHex(pal.glowHex)
      targets.glowOuterMat.emissive.setHex(pal.glowHex)
      targets.glowCoreMat.color.setHex(pal.glowCoreHex)
      targets.glowCoreMat.emissive.setHex(pal.glowCoreHex)
      targets.lights.forEach((l) => l.color.setHex(pal.glowHex))

      targets.flagBadgeMat.map = pal.flagTexture
      targets.flagBadgeMat.color.setHex(0xffffff)
      targets.flagBadgeMat.needsUpdate = true
    })
    .catch(() => {
      // Silently keep fallback palette if SVG is missing
    })
}