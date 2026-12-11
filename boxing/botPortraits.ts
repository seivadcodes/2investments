import * as THREE from 'three'
import { Participant } from './characters'
import { buildBoxer } from './buildBoxer'

const portraitCache = new Map<string, string>()

let sharedRenderer: THREE.WebGLRenderer | null = null
let sharedScene: THREE.Scene | null = null
let sharedCamera: THREE.PerspectiveCamera | null = null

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

  // Framed to capture full helmet, glowing optics/visor, and upper shoulders
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 20)
  camera.position.set(0, 1.54, 1.24)
  camera.lookAt(0, 1.44, 0)

  sharedRenderer = renderer
  sharedScene = scene
  sharedCamera = camera
  return { renderer, scene, camera }
}

export function getBotPortrait(participant: Participant): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return ''
  }

  const cached = portraitCache.get(participant.id)
  if (cached) return cached

  const rigContext = ensurePortraitRig()
  if (!rigContext) return ''

  const { renderer, scene, camera } = rigContext
  const rig = buildBoxer(scene, participant.archetype)
  rig.root.position.set(0, 0, 0)
  rig.root.rotation.set(0, 0.2, 0)
  rig.root.updateMatrixWorld(true)

  renderer.render(scene, camera)
  const url = renderer.domElement.toDataURL('image/png')

  scene.remove(rig.root)
  portraitCache.set(participant.id, url)
  return url
}