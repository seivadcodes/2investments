import * as THREE from 'three'
import { LeagueTier, Participant } from './characters'
import { buildBoxer } from './buildBoxer'
import { loadFlagPalette } from './flagPalette'

type QueueItem = {
  participant: Participant
  cacheKey: string
  priority: boolean
}

const PORTRAIT_SIZE = 128

const portraitCache = new Map<string, string>()
const pendingCallbacks = new Map<string, ((url: string) => void)[]>()
const renderQueue: QueueItem[] = []
let queueRunning = false
let queuePaused = false

let sharedRenderer: THREE.WebGLRenderer | null = null
let sharedScene: THREE.Scene | null = null
let sharedCamera: THREE.PerspectiveCamera | null = null

const TIER_BADGE_STYLES: Record<LeagueTier, { bg: string; text: string; label: string }> = {
  premier: { bg: '#d97706', text: '#fef3c7', label: 'PREMIER' },
  qualifier: { bg: '#0284c7', text: '#e0f2fe', label: 'QUALIFIER' },
  junior: { bg: '#15803d', text: '#dcfce7', label: 'JUNIOR' },
}

function buildCacheKey(participant: Participant): string {
  return `${participant.id}_${participant.tier}_${participant.countryCode}`
}

function nextAnimationFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve())
  })
}

export function setPortraitQueuePaused(paused: boolean) {
  queuePaused = paused
  if (!paused && renderQueue.length > 0 && !queueRunning) {
    void drainPortraitQueue()
  }
}

export function clearPortraitCache() {
  portraitCache.clear()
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
    alpha: false,
    preserveDrawingBuffer: true,
  })
  renderer.setSize(PORTRAIT_SIZE, PORTRAIT_SIZE, false)
  renderer.setPixelRatio(1)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.08

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x090e1a)

  const hemi = new THREE.HemisphereLight(0xf8fafc, 0x1e293b, 1.35)
  scene.add(hemi)

  const key = new THREE.DirectionalLight(0xffffff, 2.2)
  key.position.set(1.4, 2.5, 2.2)
  scene.add(key)

  const fill = new THREE.DirectionalLight(0xf1f5f9, 1.05)
  fill.position.set(-1.6, 1.5, 1.6)
  scene.add(fill)

  const backRim = new THREE.DirectionalLight(0xe2e8f0, 0.9)
  backRim.position.set(0.0, 2.0, -2.2)
  scene.add(backRim)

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
  const size = PORTRAIT_SIZE
  const out = document.createElement('canvas')
  out.width = size
  out.height = size
  const ctx = out.getContext('2d')!

  ctx.drawImage(webglCanvas, 0, 0, size, size)

  const grad = ctx.createLinearGradient(0, size * 0.65, 0, size)
  grad.addColorStop(0, 'rgba(9, 14, 26, 0)')
  grad.addColorStop(1, 'rgba(9, 14, 26, 0.88)')
  ctx.fillStyle = grad
  ctx.fillRect(0, size * 0.65, size, size * 0.35)

  if (flagCanvas) {
    const fw = 30
    const fh = 22
    ctx.fillStyle = 'rgba(0, 0, 0, 0.6)'
    ctx.fillRect(5, 5, fw + 2, fh + 2)
    ctx.drawImage(flagCanvas, 6, 6, fw, fh)
  }

  const codeTag = `${participant.countryCode}-${String(participant.squadNumber).padStart(2, '0')}`
  ctx.font = '800 10px Arial, sans-serif'
  ctx.fillStyle = '#f8fafc'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'bottom'
  ctx.fillText(codeTag, 6, size - 5)

  const tierStyle = TIER_BADGE_STYLES[participant.tier] ?? TIER_BADGE_STYLES.premier
  ctx.font = '800 8px Arial, sans-serif'
  const textW = ctx.measureText(tierStyle.label).width
  const pillW = textW + 8
  const pillH = 14
  const px = size - pillW - 5
  const py = size - pillH - 5

  ctx.fillStyle = tierStyle.bg
  ctx.beginPath()
  ctx.roundRect(px, py, pillW, pillH, 3)
  ctx.fill()

  ctx.fillStyle = tierStyle.text
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(tierStyle.label, px + pillW / 2, py + pillH / 2 + 0.5)

  return out.toDataURL('image/webp', 0.85)
}

function flushCallbacks(cacheKey: string, url: string) {
  const cbs = pendingCallbacks.get(cacheKey) ?? []
  pendingCallbacks.delete(cacheKey)
  for (const cb of cbs) {
    cb(url)
  }
}

async function drainPortraitQueue() {
  if (queueRunning) return
  queueRunning = true

  try {
    while (renderQueue.length > 0) {
      // When paused during live fights, still allow priority (active fighter) portraits to render
      const nextIdx = queuePaused
        ? renderQueue.findIndex((q) => q.priority)
        : 0

      if (nextIdx === -1) {
        return
      }

      const [item] = renderQueue.splice(nextIdx, 1)
      const { participant, cacheKey } = item

      const cachedUrl = portraitCache.get(cacheKey)
      if (cachedUrl) {
        flushCallbacks(cacheKey, cachedUrl)
        continue
      }

      const rigContext = ensurePortraitRig()
      if (!rigContext) break

      let flagCanvas: HTMLCanvasElement | undefined
      try {
        const pal = await loadFlagPalette(participant.countryCode)
        const img = pal?.flagTexture?.image
        if (img instanceof HTMLCanvasElement) {
          flagCanvas = img
        }
      } catch {
        // Fallback without flag badge if texture load fails
      }

      if (queuePaused && !item.priority) {
        renderQueue.unshift(item)
        return
      }

      try {
        const { renderer, scene, camera } = rigContext
        const rig = buildBoxer(scene, participant.archetype)
        rig.root.position.set(0, 0, 0)
        rig.root.rotation.set(0, 0.2, 0)
        rig.root.updateMatrixWorld(true)

        // Allow async flag livery textures to settle
        await nextAnimationFrame()
        await nextAnimationFrame()

        if (queuePaused && !item.priority) {
          scene.remove(rig.root)
          renderQueue.unshift(item)
          return
        }

        rig.root.updateMatrixWorld(true)
        renderer.render(scene, camera)
        const url = compositePortraitWithBadges(renderer.domElement, participant, flagCanvas)
        scene.remove(rig.root)

        portraitCache.set(cacheKey, url)
        flushCallbacks(cacheKey, url)
      } catch {
        // Skip broken item without stalling the rest of the queue
        pendingCallbacks.delete(cacheKey)
      }
    }
  } finally {
    queueRunning = false
  }
}

export function getBotPortrait(
  participant: Participant,
  onReady?: (url: string) => void,
  priority = false
): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return ''
  }

  const cacheKey = buildCacheKey(participant)
  const cached = portraitCache.get(cacheKey)
  if (cached) {
    if (onReady) onReady(cached)
    return cached
  }

  const existingCbs = pendingCallbacks.get(cacheKey)
  if (existingCbs) {
    if (onReady && !existingCbs.includes(onReady)) {
      existingCbs.push(onReady)
    }
    // Promote already-queued item to front if requested with priority
    if (priority) {
      const idx = renderQueue.findIndex((q) => q.cacheKey === cacheKey)
      if (idx > 0) {
        const [item] = renderQueue.splice(idx, 1)
        item.priority = true
        renderQueue.unshift(item)
      } else if (idx === 0) {
        renderQueue[0].priority = true
      }
      void drainPortraitQueue()
    }
    return ''
  }

  pendingCallbacks.set(cacheKey, onReady ? [onReady] : [])

  const existingIdx = renderQueue.findIndex((q) => q.cacheKey === cacheKey)
  if (existingIdx === -1) {
    const item: QueueItem = { participant, cacheKey, priority }
    if (priority) renderQueue.unshift(item)
    else renderQueue.push(item)
  } else if (priority) {
    const [item] = renderQueue.splice(existingIdx, 1)
    item.priority = true
    renderQueue.unshift(item)
  }

  void drainPortraitQueue()
  return ''
}