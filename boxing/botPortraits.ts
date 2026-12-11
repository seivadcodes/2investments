import * as THREE from 'three'
import { Participant } from './characters'
import { buildBoxer } from './buildBoxer'

const portraitCache = new Map<string, string>()

let sharedRenderer: THREE.WebGLRenderer | null = null
let sharedScene: THREE.Scene | null = null
let sharedCamera: THREE.PerspectiveCamera | null = null

function ensurePortraitRig() {
  if (sharedRenderer && sharedScene && sharedCamera) {
    return { renderer: sharedRenderer, scene: sharedScene, camera: sharedCamera }
  }

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  })
  renderer.setSize(160, 160)
  renderer.setPixelRatio(1)
  renderer.toneMapping = THREE.ACESFilmicToneMapping

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x0b1120)

  const key = new THREE.DirectionalLight(0xffffff, 2.6)
  key.position.set(1.2, 2.2, 2.0)
  scene.add(key)

  const rim = new THREE.DirectionalLight(0x38bdf8, 1.8)
  rim.position.set(-1.6, 1.5, -1.2)
  scene.add(rim)

  const warm = new THREE.PointLight(0xf97316, 1.5, 4)
  warm.position.set(0.8, 1.3, 1.2)
  scene.add(warm)

  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 20)
  camera.position.set(0, 1.48, 0.92)
  camera.lookAt(0, 1.38, 0)

  sharedRenderer = renderer
  sharedScene = scene
  sharedCamera = camera
  return { renderer, scene, camera }
}

export function getBotPortrait(participant: Participant): string {
  const cached = portraitCache.get(participant.id)
  if (cached) return cached

  const { renderer, scene, camera } = ensurePortraitRig()
  const rig = buildBoxer(scene, participant.archetype)
  rig.root.position.set(0, 0, 0)
  rig.root.rotation.set(0, 0.18, 0)
  rig.root.updateMatrixWorld(true)

  renderer.render(scene, camera)
  const url = renderer.domElement.toDataURL('image/png')

  scene.remove(rig.root)
  portraitCache.set(participant.id, url)
  return url
}