import * as THREE from 'three'
import { LeagueTier, Participant } from './characters'
import { buildBoxer } from './buildBoxer'
import { loadFlagPalette } from './flagPalette'

const portraitCache = new Map<string, string>()

let sharedRenderer: THREE.WebGLRenderer | null = null
let sharedScene: THREE.Scene | null = null
let sharedCamera: THREE.PerspectiveCamera | null = null

const TIER_BADGE_STYLES: Record<LeagueTier, { bg: string; text: string; label: string }> = {
  premier: { bg: '#d97706', text: '#fef3c7', label: 'PREMIER' },
  qualifier: { bg: '#0284c7', text: '#e0f2fe', label: 'QUALIFIER' },
  junior: { bg: '#15803d', text: '#dcfce7', label: 'JUNIOR' },
}

function ensurePortraitRig() {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null
  }

  if (sharedRenderer && sharedScene && sharedCamera) {
    return { renderer: sharedRenderer, scene: sharedScene, camera: sharedCamera }
  }

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  })
  renderer.setSize(180, 180)
  renderer.setPixelRatio(1)
  renderer.toneMapping = THREE.ACESFilmicToneMapping

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x090e1a)

  const key = new THREE.DirectionalLight(0xffffff, 2.8)
  key.position.set(1.2, 2.4, 2.1)
  scene.add(key)

  const rim = new THREE.DirectionalLight(0x38bdf8, 2.0)
  rim.position.set(-1.6, 1.6, -1.2)
  scene.add(rim)

  const warm = new THREE.PointLight(0xf97316, 1.6, 4.5)
  warm.position.set(0.9, 1.4, 1.3)
  scene.add(warm)

  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 20)
  camera.position.set(0, 1.54, 1.24)
  camera.lookAt(0, 1.44, 0)

  sharedRenderer = renderer
  sharedScene = scene
  sharedCamera = camera
  return { renderer, scene, camera }
}

function compositePortraitWithBadges(
  webglCanvas: HTMLCanvasElement,
  participant: Participant,
  flagCanvas?: HTMLCanvasElement
): string {
  const size = 180
  const out = document.createElement('canvas')
  out.width = size
  out.height = size
  const ctx = out.getContext('2d')!

  // 1. 3D Robot Headshot
  ctx.drawImage(webglCanvas, 0, 0, size, size)

  // 2. Bottom vignette for crisp badge readability
  const grad = ctx.createLinearGradient(0, size * 0.65, 0, size)
  grad.addColorStop(0, 'rgba(9, 14, 26, 0)')
  grad.addColorStop(1, 'rgba(9, 14, 26, 0.88)')
  ctx.fillStyle = grad
  ctx.fillRect(0, size * 0.65, size, size * 0.35)

  // 3. Real SVG Flag (top-left)
  if (flagCanvas) {
    const fw = 40
    const fh = 30
    ctx.fillStyle = 'rgba(0, 0, 0, 0.6)'
    ctx.fillRect(7, 7, fw + 2, fh + 2)
    ctx.drawImage(flagCanvas, 8, 8, fw, fh)
  }

  // 4. Squad Code (bottom-left, e.g. KE-01)
  const codeTag = `${participant.countryCode}-${String(participant.squadNumber).padStart(2, '0')}`
  ctx.font = '800 12px Arial, sans-serif'
  ctx.fillStyle = '#f8fafc'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'bottom'
  ctx.fillText(codeTag, 8, size - 7)

  // 5. Tier Badge Pill (bottom-right)
  const tierStyle = TIER_BADGE_STYLES[participant.tier] ?? TIER_BADGE_STYLES.premier
  ctx.font = '800 10px Arial, sans-serif'
  const textW = ctx.measureText(tierStyle.label).width
  const pillW = textW + 12
  const pillH = 18
  const px = size - pillW - 6
  const py = size - pillH - 6

  ctx.fillStyle = tierStyle.bg
  ctx.beginPath()
  ctx.roundRect(px, py, pillW, pillH, 4)
  ctx.fill()

  ctx.fillStyle = tierStyle.text
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(tierStyle.label, px + pillW / 2, py + pillH / 2 + 0.5)

  return out.toDataURL('image/png')
}

export function getBotPortrait(
  participant: Participant,
  onReady?: (url: string) => void
): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return ''
  }

  // Cache key includes tier so promotions/relegations refresh the badge
  const cacheKey = `${participant.id}_${participant.tier}`
  const cached = portraitCache.get(cacheKey)
  if (cached) return cached

  const rigContext = ensurePortraitRig()
  if (!rigContext) return ''

  // Render once asynchronously after the real SVG flag + armor colors resolve
  loadFlagPalette(participant.countryCode)
    .then((pal) => {
      const { renderer, scene, camera } = rigContext
      const rig = buildBoxer(scene, participant.archetype)
      rig.root.position.set(0, 0, 0)
      rig.root.rotation.set(0, 0.2, 0)
      rig.root.updateMatrixWorld(true)

      // Allow applyFlagLiveryAsync (already cached) to flush on next microtask
      queueMicrotask(() => {
        renderer.render(scene, camera)
        const url = compositePortraitWithBadges(
          renderer.domElement,
          participant,
          pal.flagTexture.image as HTMLCanvasElement
        )
        scene.remove(rig.root)
        portraitCache.set(cacheKey, url)
        onReady?.(url)
      })
    })
    .catch(() => {
      // Fallback without flag if SVG fails
      const { renderer, scene, camera } = rigContext
      const rig = buildBoxer(scene, participant.archetype)
      rig.root.position.set(0, 0, 0)
      rig.root.rotation.set(0, 0.2, 0)
      rig.root.updateMatrixWorld(true)
      renderer.render(scene, camera)
      const url = compositePortraitWithBadges(renderer.domElement, participant)
      scene.remove(rig.root)
      portraitCache.set(cacheKey, url)
      onReady?.(url)
    })

  return ''
}