import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { BoxerRig } from './types'

export type CameraMode = 'auto' | 'free' | 'wide' | 'hero_ots' | 'rival_low' | 'top'
export type EnvPresetKey = 'underground' | 'sunset' | 'daylight' | 'neon'
export type ImpactSeverity = 'light' | 'heavy' | 'crushing' | 'blocked' | 'clash'

export interface EnvPreset {
  label: string
  bg: number
  fogColor: number
  fogDensity: number
  hemiSky: number
  hemiGround: number
  hemiIntensity: number
  mainColor: number
  mainIntensity: number
  mainPos: [number, number, number]
  rimAColor: number
  rimAIntensity: number
  rimBColor: number
  rimBIntensity: number
  exposure: number
}

export const ENV_PRESETS: Record<EnvPresetKey, EnvPreset> = {
  underground: {
    label: 'WRC Underground',
    bg: 0x07090e,
    fogColor: 0x07090e,
    fogDensity: 0.024,
    hemiSky: 0x334155,
    hemiGround: 0x05070a,
    hemiIntensity: 0.72,
    mainColor: 0xf8fafc,
    mainIntensity: 58,
    mainPos: [0, 8.8, 0],
    rimAColor: 0xdc2626,
    rimAIntensity: 32,
    rimBColor: 0x38bdf8,
    rimBIntensity: 28,
    exposure: 1.1,
  },
  sunset: {
    label: 'WRC Sunset',
    bg: 0x2b141a,
    fogColor: 0x3b1a1e,
    fogDensity: 0.018,
    hemiSky: 0xfb923c,
    hemiGround: 0x1c1917,
    hemiIntensity: 1.15,
    mainColor: 0xfdba74,
    mainIntensity: 68,
    mainPos: [-6, 6.5, 4],
    rimAColor: 0xf97316,
    rimAIntensity: 40,
    rimBColor: 0x818cf8,
    rimBIntensity: 24,
    exposure: 1.18,
  },
  daylight: {
    label: 'WRC Stadium',
    bg: 0x93c5fd,
    fogColor: 0xbfdbfe,
    fogDensity: 0.011,
    hemiSky: 0xe0f2fe,
    hemiGround: 0x475569,
    hemiIntensity: 1.6,
    mainColor: 0xfffbeb,
    mainIntensity: 78,
    mainPos: [4, 10, 5],
    rimAColor: 0xfef3c7,
    rimAIntensity: 22,
    rimBColor: 0xbae6fd,
    rimBIntensity: 22,
    exposure: 1.12,
  },
  neon: {
    label: 'WRC Cyber Neon',
    bg: 0x090414,
    fogColor: 0x110524,
    fogDensity: 0.025,
    hemiSky: 0xc026d3,
    hemiGround: 0x064e3b,
    hemiIntensity: 0.88,
    mainColor: 0xe0f2fe,
    mainIntensity: 50,
    mainPos: [0, 8.8, 0],
    rimAColor: 0xe879f9,
    rimAIntensity: 46,
    rimBColor: 0x22d3ee,
    rimBIntensity: 46,
    exposure: 1.2,
  },
}

export const ENV_ORDER: EnvPresetKey[] = ['underground', 'sunset', 'daylight', 'neon']

export const CAMERA_OPTIONS: { id: CameraMode; label: string; keyHint: string }[] = [
  { id: 'auto', label: 'Auto Broadcast', keyHint: '1' },
  { id: 'free', label: 'Free Orbit', keyHint: '2' },
  { id: 'wide', label: 'Ring Wide', keyHint: '3' },
  { id: 'hero_ots', label: 'Side Angle A', keyHint: '4' },
  { id: 'rival_low', label: 'Low Dramatic', keyHint: '5' },
  { id: 'top', label: 'Overhead', keyHint: '6' },
]

export interface ImpactEvent {
  pos: THREE.Vector3
  dir: THREE.Vector3
  severity: ImpactSeverity
  isBodyShot?: boolean
}

export interface DirectorUpdateState {
  fighterA: BoxerRig
  fighterB: BoxerRig
  cameraMode: CameraMode
  isDefenderDown: boolean
  cutIndex: number
  isPreFight?: boolean
  isSlowMo?: boolean
  isBoutEnd?: boolean
  attackerSide?: 'hero' | 'rival' | null
  isHeavyAttack?: boolean
  downSide?: 'hero' | 'rival' | null
  winnerSide?: 'hero' | 'rival' | null
}

interface SparkParticle {
  mesh: THREE.Mesh
  vel: THREE.Vector3
  life: number
}

interface ArmorShard {
  mesh: THREE.Mesh
  vel: THREE.Vector3
  rotVel: THREE.Vector3
  life: number
}

interface ScorchEntry {
  headMats: THREE.MeshStandardMaterial[]
  bodyMats: THREE.MeshStandardMaterial[]
  baseHeadColors: THREE.Color[]
  baseBodyColors: THREE.Color[]
}

function createWrcMatTexture(): THREE.CanvasTexture {
  const size = 1024
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = '#181c24'
  ctx.fillRect(0, 0, size, size)

  const radGrad = ctx.createRadialGradient(size / 2, size / 2, 40, size / 2, size / 2, size * 0.5)
  radGrad.addColorStop(0, '#222834')
  radGrad.addColorStop(0.75, '#171b23')
  radGrad.addColorStop(1, '#0e1117')
  ctx.fillStyle = radGrad
  ctx.fillRect(0, 0, size, size)

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)'
  ctx.lineWidth = 2
  for (let i = 64; i < size; i += 64) {
    ctx.beginPath()
    ctx.moveTo(i, 0)
    ctx.lineTo(i, size)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(0, i)
    ctx.lineTo(size, i)
    ctx.stroke()
  }

  const cx = size / 2
  const cy = size / 2
  ctx.save()
  ctx.translate(cx, cy)

  ctx.strokeStyle = '#dc2626'
  ctx.lineWidth = 10
  ctx.beginPath()
  ctx.arc(0, 0, 225, 0, Math.PI * 2)
  ctx.stroke()

  ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)'
  ctx.lineWidth = 4
  ctx.beginPath()
  ctx.arc(0, 0, 208, 0, Math.PI * 2)
  ctx.stroke()

  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)'
  ctx.beginPath()
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8
    const px = Math.cos(a) * 185
    const py = Math.sin(a) * 185
    if (i === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  }
  ctx.closePath()
  ctx.fill()
  ctx.strokeStyle = '#f59e0b'
  ctx.lineWidth = 5
  ctx.stroke()

  ctx.fillStyle = '#f8fafc'
  ctx.font = '900 108px Arial Black, Impact, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('WRC', 0, -14)

  ctx.fillStyle = '#ef4444'
  ctx.font = '800 22px Arial, sans-serif'
  ctx.fillText('WORLD ROBOT CHAMPIONSHIP', 0, 58)

  const ringLabel = 'WORLD ROBOT CHAMPIONSHIP • WRC • '
  ctx.fillStyle = 'rgba(248, 250, 252, 0.42)'
  ctx.font = '800 18px Arial, sans-serif'
  for (let i = 0; i < ringLabel.length; i++) {
    const angle = -Math.PI / 2 + (i / ringLabel.length) * Math.PI * 2
    ctx.save()
    ctx.rotate(angle)
    ctx.fillText(ringLabel[i], 0, -246)
    ctx.restore()
  }

  ctx.restore()

  const tex = new THREE.CanvasTexture(canvas)
  if ('colorSpace' in tex) {
    ;(tex as THREE.Texture & { colorSpace: string }).colorSpace = THREE.SRGBColorSpace
  }
  tex.anisotropy = 4
  return tex
}

function createWrcBannerTexture(label: string, accentHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 128
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = '#0f172a'
  ctx.fillRect(0, 0, canvas.width, canvas.height)

  ctx.fillStyle = accentHex
  ctx.fillRect(0, 0, canvas.width, 10)
  ctx.fillRect(0, canvas.height - 10, canvas.width, 10)

  ctx.fillStyle = '#f8fafc'
  ctx.font = '900 32px Arial Black, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(label, canvas.width / 2, canvas.height / 2 + 2)

  const tex = new THREE.CanvasTexture(canvas)
  if ('colorSpace' in tex) {
    ;(tex as THREE.Texture & { colorSpace: string }).colorSpace = THREE.SRGBColorSpace
  }
  return tex
}

function normalizeAngle(rad: number): number {
  let a = rad
  while (a > Math.PI) a -= Math.PI * 2
  while (a < -Math.PI) a += Math.PI * 2
  return a
}

export class DirectorBot {
  private scene: THREE.Scene
  private camera: THREE.PerspectiveCamera
  private renderer: THREE.WebGLRenderer
  private controls: OrbitControls
  private fog: THREE.FogExp2

  private hemiLight: THREE.HemisphereLight
  private mainOverhead: THREE.SpotLight
  private rimLightA: THREE.SpotLight
  private rimLightB: THREE.SpotLight

  private canvasY: number
  private floorSurfaceY: number
  private arenaRadius: number

  // Audio
  private audioCtx: AudioContext | null = null
  private audioDest: MediaStreamAudioDestinationNode | null = null
  private audioEnabled = true
  private playbackSpeed = 1
  private onAudioUnlock?: () => void
  private onImpactFlash?: (alpha: number) => void

  // FX Pools
  private sparks: SparkParticle[] = []
  private sparkGeo = new THREE.BoxGeometry(0.014, 0.014, 0.065)
  private hotSparkMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: 0xf97316,
    emissiveIntensity: 3.8,
    roughness: 0.1,
  })
  private arcSparkMat = new THREE.MeshStandardMaterial({
    color: 0xe0f2fe,
    emissive: 0x38bdf8,
    emissiveIntensity: 3.4,
    roughness: 0.1,
  })

  private armorShards: ArmorShard[] = []
  private shardGeo = new THREE.BoxGeometry(0.065, 0.018, 0.045)
  private shardMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.2,
    metalness: 0.92,
  })

  private oilSplatters: THREE.Mesh[] = []
  private oilIdx = 0
  private scorchRegistry = new Map<BoxerRig, ScorchEntry>()
  private scorchColor = new THREE.Color(0x18181b)

  // Broadcast Switcher Camera State
  private camShake = 0
  private camPunchZoom = 0
  private camRoll = 0
  private impactFlashAlpha = 0
  private prevCamMode: CameraMode = 'auto'
  private smoothedRingAngle = 0

  private activeAutoShot:
    | 'master'
    | 'tight_pocket'
    | 'low_power'
    | 'high_corner'
    | 'ko_orbit'
    | 'staredown'
    | 'victory' = 'master'
  private autoShotHoldTimer = 0
  private lastCutIndex = 0
  private koOrbitAngle = 0
  private lastImpactPos = new THREE.Vector3(0, 1.2, 0)
  private impactFocusTimer = 0

  private currentCamPos = new THREE.Vector3(0, 2.2, 4.2)
  private currentLookAt = new THREE.Vector3(0, 1.15, 0)
  private desiredCamPos = new THREE.Vector3(0, 2.2, 4.2)
  private desiredLookAt = new THREE.Vector3(0, 1.15, 0)
  private currentFov = 42

  private prevMidPoint = new THREE.Vector3()
  private _midPoint = new THREE.Vector3()
  private _hipsA = new THREE.Vector3()
  private _hipsB = new THREE.Vector3()

  constructor(opts: {
    scene: THREE.Scene
    camera: THREE.PerspectiveCamera
    renderer: THREE.WebGLRenderer
    canvasY?: number
    arenaRadius?: number
    initialEnv?: EnvPresetKey
    onAudioUnlock?: () => void
    onImpactFlash?: (alpha: number) => void
  }) {
    this.scene = opts.scene
    this.camera = opts.camera
    this.renderer = opts.renderer
    this.canvasY = opts.canvasY ?? 0.25
    this.floorSurfaceY = this.canvasY + 0.02
    this.arenaRadius = opts.arenaRadius ?? 4.5
    this.onAudioUnlock = opts.onAudioUnlock
    this.onImpactFlash = opts.onImpactFlash
    this.prevMidPoint.set(0, this.floorSurfaceY, 0)

    this.fog = new THREE.FogExp2(0x07090e, 0.024)
    this.scene.background = new THREE.Color(0x07090e)
    this.scene.fog = this.fog

    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.07
    this.controls.minDistance = 1.4
    this.controls.maxDistance = 11.5
    this.controls.maxPolarAngle = Math.PI / 2 - 0.03
    this.controls.target.set(0, 1.25, 0)
    this.controls.enabled = false

    this.hemiLight = new THREE.HemisphereLight(0x334155, 0x05070a, 0.72)
    this.scene.add(this.hemiLight)

    this.mainOverhead = new THREE.SpotLight(0xf8fafc, 58, 34, Math.PI / 3.4, 0.45, 1.1)
    this.mainOverhead.position.set(0, 8.8, 0)
    this.mainOverhead.castShadow = true
    this.mainOverhead.shadow.mapSize.set(2048, 2048)
    this.mainOverhead.shadow.bias = -0.0004
    this.scene.add(this.mainOverhead)

    this.rimLightA = new THREE.SpotLight(0xdc2626, 32, 26, Math.PI / 3, 0.55, 1.2)
    this.rimLightA.position.set(-6.5, 4.5, 6.5)
    this.scene.add(this.rimLightA)

    this.rimLightB = new THREE.SpotLight(0x38bdf8, 28, 26, Math.PI / 3, 0.55, 1.2)
    this.rimLightB.position.set(6.5, 4.5, -6.5)
    this.scene.add(this.rimLightB)

    this.buildArenaCage()
    this.initOilPool()
    this.setEnvironment(opts.initialEnv ?? 'underground')
  }

  private buildArenaCage() {
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(120, 120),
      new THREE.MeshStandardMaterial({ color: 0x090b10, roughness: 0.7 })
    )
    floor.rotation.x = -Math.PI / 2
    floor.receiveShadow = true
    this.scene.add(floor)

    const arenaBase = new THREE.Mesh(
      new THREE.CylinderGeometry(
        this.arenaRadius + 0.35,
        this.arenaRadius + 0.45,
        this.canvasY,
        8
      ),
      new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.6, metalness: 0.35 })
    )
    arenaBase.position.y = this.canvasY / 2
    arenaBase.receiveShadow = true
    this.scene.add(arenaBase)

    const matTex = createWrcMatTexture()
    const fightCanvas = new THREE.Mesh(
      new THREE.CylinderGeometry(this.arenaRadius, this.arenaRadius, 0.02, 8),
      new THREE.MeshStandardMaterial({
        map: matTex,
        roughness: 0.62,
        metalness: 0.22,
      })
    )
    fightCanvas.position.y = this.canvasY + 0.01
    fightCanvas.receiveShadow = true
    this.scene.add(fightCanvas)

    const outerRingLine = new THREE.Mesh(
      new THREE.RingGeometry(2.35, 2.44, 48),
      new THREE.MeshBasicMaterial({ color: 0xdc2626, side: THREE.DoubleSide })
    )
    outerRingLine.rotation.x = -Math.PI / 2
    outerRingLine.position.y = this.floorSurfaceY + 0.002
    this.scene.add(outerRingLine)

    const innerRingLine = new THREE.Mesh(
      new THREE.RingGeometry(0.85, 0.91, 36),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide })
    )
    innerRingLine.rotation.x = -Math.PI / 2
    innerRingLine.position.y = this.floorSurfaceY + 0.002
    this.scene.add(innerRingLine)

    const postMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.45 })
    const redPadMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.5 })
    const railMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.35,
      metalness: 0.85,
    })
    const wireMat = new THREE.MeshBasicMaterial({
      color: 0x475569,
      wireframe: true,
      transparent: true,
      opacity: 0.28,
    })

    const wrcBannerTex = createWrcBannerTexture('WRC • WORLD ROBOT CHAMPIONSHIP', '#ef4444')
    const wrcBannerMat = new THREE.MeshBasicMaterial({ map: wrcBannerTex, side: THREE.DoubleSide })

    const octCorners: THREE.Vector3[] = []
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + Math.PI / 8
      const px = Math.cos(ang) * this.arenaRadius
      const pz = Math.sin(ang) * this.arenaRadius
      octCorners.push(new THREE.Vector3(px, this.canvasY, pz))

      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.11, 1.85, 12),
        i % 4 === 0 ? redPadMat : postMat
      )
      post.position.set(px, this.canvasY + 0.925, pz)
      post.castShadow = true
      this.scene.add(post)
    }

    for (let i = 0; i < 8; i++) {
      const p1 = octCorners[i]
      const p2 = octCorners[(i + 1) % 8]
      const mid = p1.clone().add(p2).multiplyScalar(0.5)
      const len = p1.distanceTo(p2)
      const yaw = Math.atan2(p2.x - p1.x, p2.z - p1.z)

      ;[0.22, 1.78].forEach((ry) => {
        const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, len, 10), railMat)
        rail.position.set(mid.x, this.canvasY + ry, mid.z)
        rail.rotation.set(Math.PI / 2, 0, -yaw)
        this.scene.add(rail)
      })

      const fence = new THREE.Mesh(new THREE.PlaneGeometry(len, 1.54, 14, 8), wireMat)
      fence.position.set(mid.x, this.canvasY + 1.0, mid.z)
      fence.rotation.y = yaw + Math.PI / 2
      this.scene.add(fence)

      if (i % 2 === 0) {
        const banner = new THREE.Mesh(new THREE.PlaneGeometry(len * 0.92, 0.42), wrcBannerMat)
        banner.position.set(mid.x * 0.99, this.canvasY + 1.48, mid.z * 0.99)
        banner.rotation.y = yaw + Math.PI / 2
        this.scene.add(banner)
      }
    }
  }

  private initOilPool() {
    const oilGeo = new THREE.CircleGeometry(0.14, 10)
    const oilMat = new THREE.MeshStandardMaterial({
      color: 0x050507,
      roughness: 0.08,
      metalness: 0.45,
      transparent: true,
      opacity: 0.88,
    })
    for (let i = 0; i < 85; i++) {
      const m = new THREE.Mesh(oilGeo, oilMat)
      m.rotation.x = -Math.PI / 2
      m.visible = false
      this.scene.add(m)
      this.oilSplatters.push(m)
    }
  }

  public setEnvironment(key: EnvPresetKey) {
    const p = ENV_PRESETS[key]
    this.scene.background = new THREE.Color(p.bg)
    this.fog.color.setHex(p.fogColor)
    this.fog.density = p.fogDensity
    this.hemiLight.color.setHex(p.hemiSky)
    this.hemiLight.groundColor.setHex(p.hemiGround)
    this.hemiLight.intensity = p.hemiIntensity
    this.mainOverhead.color.setHex(p.mainColor)
    this.mainOverhead.intensity = p.mainIntensity
    this.mainOverhead.position.set(...p.mainPos)
    this.rimLightA.color.setHex(p.rimAColor)
    this.rimLightA.intensity = p.rimAIntensity
    this.rimLightB.color.setHex(p.rimBColor)
    this.rimLightB.intensity = p.rimBIntensity
    this.renderer.toneMappingExposure = p.exposure
  }

  public setAudioEnabled(enabled: boolean) {
    this.audioEnabled = enabled
  }

  public setPlaybackSpeed(speed: number) {
    this.playbackSpeed = speed
  }

  public ensureAudio = () => {
    if (!this.audioCtx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      this.audioCtx = new Ctx()
      this.audioDest = this.audioCtx.createMediaStreamDestination()

      const keepAliveOsc = this.audioCtx.createOscillator()
      const keepAliveGain = this.audioCtx.createGain()
      keepAliveOsc.frequency.value = 1
      keepAliveGain.gain.value = 0.00001
      keepAliveOsc.connect(keepAliveGain)
      keepAliveGain.connect(this.audioDest)
      keepAliveOsc.start()
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx
        .resume()
        .then(() => this.onAudioUnlock?.())
        .catch(() => {})
    } else if (this.audioCtx.state === 'running') {
      this.onAudioUnlock?.()
    }
  }

  public getAudioStream = () => this.audioDest

  public registerFighter(rig: BoxerRig) {
    const headMats: THREE.MeshStandardMaterial[] = []
    const bodyMats: THREE.MeshStandardMaterial[] = []
    const seen = new Set<THREE.Material>()

    const addUnique = (mat: THREE.Material, target: THREE.MeshStandardMaterial[]) => {
      if (
        mat instanceof THREE.MeshStandardMaterial &&
        mat.emissiveIntensity < 0.5 &&
        !seen.has(mat)
      ) {
        seen.add(mat)
        target.push(mat)
      }
    }

    const scan = (obj: THREE.Object3D | undefined, target: THREE.MeshStandardMaterial[]) => {
      if (!obj) return
      obj.traverse((child) => {
        if (child instanceof THREE.Mesh && child.material) {
          const mats = Array.isArray(child.material) ? child.material : [child.material]
          for (const m of mats) addUnique(m, target)
        }
      })
    }

    scan(rig.neck, headMats)
    scan(rig.chest, bodyMats)
    scan(rig.lowerSpine, bodyMats)
    scan(rig.hips, bodyMats)

    this.scorchRegistry.set(rig, {
      headMats,
      bodyMats,
      baseHeadColors: headMats.map((m) => m.color.clone()),
      baseBodyColors: bodyMats.map((m) => m.color.clone()),
    })
  }

  public applyDamage(rig: BoxerRig, headDamage: number, bodyDamage: number) {
    const entry = this.scorchRegistry.get(rig)
    if (!entry) return
    entry.headMats.forEach((mat, i) => {
      mat.color
        .copy(entry.baseHeadColors[i])
        .lerp(this.scorchColor, Math.min(0.62, headDamage * 0.65))
    })
    entry.bodyMats.forEach((mat, i) => {
      mat.color
        .copy(entry.baseBodyColors[i])
        .lerp(this.scorchColor, Math.min(0.55, bodyDamage * 0.6))
    })
  }

  public onImpact(ev: ImpactEvent) {
    const { pos, dir, severity } = ev
    this.spawnSparks(pos, dir, severity)
    this.playImpactSound(severity === 'clash' ? 'blocked' : severity)

    this.lastImpactPos.copy(pos)
    this.impactFocusTimer = severity === 'crushing' ? 0.85 : severity === 'heavy' ? 0.45 : 0
    if (severity === 'crushing') this.camRoll = (Math.random() > 0.5 ? 1 : -1) * 0.065

    // Controlled shake & punch-zoom so hits feel brutal without blurring the fight
    if (severity === 'crushing') {
      this.camShake = 0.14
      this.camPunchZoom = 4.2
      this.impactFlashAlpha = 0.28
      if (Math.random() < 0.72) this.spawnArmorShard(pos, dir)
    } else if (severity === 'heavy') {
      this.camShake = 0.08
      this.camPunchZoom = 2.0
    } else if (severity === 'clash') {
      this.camShake = 0.06
      this.camPunchZoom = 1.5
    } else {
      this.camShake = 0.03
    }
  }

  public onMatSlam(pos: THREE.Vector3) {
    this.playImpactSound('mat_slam')
    this.camShake = 0.12
    this.leaveOilSplatter(pos.x, pos.z, 1.4)
  }

  public reset() {
    for (const sh of this.armorShards) this.scene.remove(sh.mesh)
    this.armorShards.length = 0
    for (const oil of this.oilSplatters) oil.visible = false
    this.oilIdx = 0
    this.autoShotHoldTimer = 0
    this.activeAutoShot = 'staredown'
    this.lastCutIndex = 0
    this.impactFocusTimer = 0
    this.camRoll = 0
    this.scorchRegistry.forEach((_, rig) => this.applyDamage(rig, 0, 0))
  }

  public update(rawDt: number, t: number, state: DirectorUpdateState) {
    if (this.impactFlashAlpha > 0.002) {
      this.impactFlashAlpha *= Math.pow(0.0005, rawDt)
      this.onImpactFlash?.(this.impactFlashAlpha)
    } else if (this.impactFlashAlpha > 0) {
      this.impactFlashAlpha = 0
      this.onImpactFlash?.(0)
    }

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i]
      sp.life -= rawDt
      sp.vel.y -= 14.0 * rawDt
      sp.mesh.position.addScaledVector(sp.vel, rawDt)
      sp.mesh.lookAt(
        sp.mesh.position.x + sp.vel.x,
        sp.mesh.position.y + sp.vel.y,
        sp.mesh.position.z + sp.vel.z
      )
      if (sp.mesh.position.y <= this.floorSurfaceY + 0.008) {
        sp.mesh.position.y = this.floorSurfaceY + 0.008
        sp.vel.y = Math.abs(sp.vel.y) * 0.45
        sp.vel.x *= 0.72
        sp.vel.z *= 0.72
      }
      if (sp.life <= 0) {
        this.scene.remove(sp.mesh)
        this.sparks.splice(i, 1)
      }
    }

    for (let i = this.armorShards.length - 1; i >= 0; i--) {
      const sh = this.armorShards[i]
      sh.life -= rawDt
      sh.vel.y -= 15.2 * rawDt
      sh.mesh.position.addScaledVector(sh.vel, rawDt)
      sh.mesh.rotation.x += sh.rotVel.x * rawDt
      sh.mesh.rotation.y += sh.rotVel.y * rawDt
      sh.mesh.rotation.z += sh.rotVel.z * rawDt
      if (sh.mesh.position.y <= this.floorSurfaceY + 0.02) {
        sh.mesh.position.y = this.floorSurfaceY + 0.02
        sh.vel.y = Math.abs(sh.vel.y) * 0.38
        sh.vel.x *= 0.65
        sh.vel.z *= 0.65
        sh.rotVel.multiplyScalar(0.6)
      }
      if (sh.life <= 0) {
        this.scene.remove(sh.mesh)
        this.armorShards.splice(i, 1)
      }
    }

    this.updateCamera(rawDt, t, state)
  }

  private updateCamera(rawDt: number, t: number, state: DirectorUpdateState) {
    const {
      fighterA: hero,
      fighterB: rival,
      cameraMode,
      isDefenderDown,
      cutIndex,
      isPreFight = false,
      isSlowMo = false,
      isBoutEnd = false,
      isHeavyAttack = false,
      downSide = null,
      winnerSide = null,
    } = state

    hero.hips.getWorldPosition(this._hipsA)
    rival.hips.getWorldPosition(this._hipsB)
    this._midPoint.copy(this._hipsA).add(this._hipsB).multiplyScalar(0.5)
    const fighterSep = Math.hypot(
      this._hipsA.x - this._hipsB.x,
      this._hipsA.z - this._hipsB.z
    )

    if (this.impactFocusTimer > 0) this.impactFocusTimer = Math.max(0, this.impactFocusTimer - rawDt)

    if (cameraMode !== this.prevCamMode) {
      this.prevCamMode = cameraMode
      if (cameraMode === 'free') {
        this.controls.enabled = true
        this.controls.target.set(this._midPoint.x, this.floorSurfaceY + 1.12, this._midPoint.z)
        this.camera.fov = 44
        this.camera.updateProjectionMatrix()
      } else {
        this.controls.enabled = false
        this.currentCamPos.copy(this.camera.position)
      }
    }

    if (cameraMode === 'free') {
      const dx = this._midPoint.x - this.prevMidPoint.x
      const dz = this._midPoint.z - this.prevMidPoint.z
      this.controls.target.x += dx
      this.controls.target.z += dz
      this.camera.position.x += dx
      this.camera.position.z += dz
      this.controls.update()
      this.prevMidPoint.copy(this._midPoint)
      return
    }

    // Smoothly track the line of action so circling never whips the camera
    const rawRingAngle = Math.atan2(
      this._hipsA.z - this._hipsB.z,
      this._hipsA.x - this._hipsB.x
    )
    const angleDiff = normalizeAngle(rawRingAngle - this.smoothedRingAngle)
    this.smoothedRingAngle = normalizeAngle(
      this.smoothedRingAngle + angleDiff * (1 - Math.exp(-2.8 * rawDt))
    )

    // ------------------------------------------------------------------
    // BROADCAST SWITCHER LOGIC (Hard cuts on real events, 180° rule locked)
    // ------------------------------------------------------------------
    let triggerHardCut = false
    const setShot = (next: typeof this.activeAutoShot) => {
      if (this.activeAutoShot !== next) {
        this.activeAutoShot = next
        this.autoShotHoldTimer = 0
        triggerHardCut = true
      }
    }

    this.autoShotHoldTimer += rawDt

    if (cameraMode === 'auto') {
      if (isPreFight) {
        setShot('staredown')
      } else if (isBoutEnd && winnerSide && this.autoShotHoldTimer > 1.35) {
        setShot('victory')
      } else if (isSlowMo || isDefenderDown) {
        if (this.activeAutoShot !== 'ko_orbit') {
          this.koOrbitAngle = this.smoothedRingAngle + 1.15
          setShot('ko_orbit')
        }
      } else {
        // Active combat: cut cleanly on heavy exchanges or every 3.5-5.5s
        const newHit = cutIndex !== this.lastCutIndex
        if (newHit) this.lastCutIndex = cutIndex

        const shouldCut =
          this.activeAutoShot === 'staredown' ||
          this.activeAutoShot === 'ko_orbit' ||
          this.activeAutoShot === 'victory' ||
          (isHeavyAttack && this.autoShotHoldTimer >= 1.8) ||
          (newHit && this.autoShotHoldTimer >= 2.4) ||
          this.autoShotHoldTimer >= 5.2

        if (shouldCut) {
          // Stay strictly on the +side of the 180° line (Hero stays Left, Rival stays Right)
          if (fighterSep < 1.15 && this.activeAutoShot !== 'tight_pocket') {
            setShot('tight_pocket')
          } else if (isHeavyAttack && this.activeAutoShot !== 'low_power') {
            setShot('low_power')
          } else {
            const cycle: ('master' | 'tight_pocket' | 'low_power' | 'high_corner')[] = [
              'master',
              'low_power',
              'tight_pocket',
              'high_corner',
            ]
            const next = cycle[(cycle.indexOf(this.activeAutoShot as never) + 1) % cycle.length]
            setShot(next)
          }
        }
      }
    }

    // Dynamic pullback so both fighters stay framed with breathing room
    const distPad = Math.max(0, fighterSep - 1.05) * 0.65
    // Subtle handheld operator breathing (feels like a real camera operator)
    const breatheX = Math.sin(t * 1.1) * 0.04
    const breatheY = Math.cos(t * 0.85) * 0.03
    let targetFov = 38

    if (cameraMode === 'wide') {
      targetFov = 46 - this.camPunchZoom * 0.35
      this.desiredCamPos.set(this._midPoint.x * 0.35, this.floorSurfaceY + 2.45, 5.35 + distPad)
      this.desiredLookAt.set(this._midPoint.x * 0.6, this.floorSurfaceY + 1.05, this._midPoint.z * 0.6)
    } else if (cameraMode === 'hero_ots') {
      const a = this.smoothedRingAngle + 1.15
      const r = 3.25 + distPad
      targetFov = 38 - this.camPunchZoom * 0.6
      this.desiredCamPos.set(
        this._midPoint.x + Math.cos(a) * r,
        this.floorSurfaceY + 1.48,
        this._midPoint.z + Math.sin(a) * r
      )
      this.desiredLookAt.set(this._midPoint.x, this.floorSurfaceY + 1.12, this._midPoint.z)
    } else if (cameraMode === 'rival_low') {
      const a = this.smoothedRingAngle + 1.95
      const r = 3.05 + distPad
      targetFov = 38 - this.camPunchZoom * 0.7
      this.desiredCamPos.set(
        this._midPoint.x + Math.cos(a) * r,
        this.floorSurfaceY + 0.88,
        this._midPoint.z + Math.sin(a) * r
      )
      this.desiredLookAt.set(this._midPoint.x, this.floorSurfaceY + 1.08, this._midPoint.z)
    } else if (cameraMode === 'top') {
      targetFov = 46
      this.desiredCamPos.set(
        this._midPoint.x,
        this.floorSurfaceY + 5.8 + distPad * 0.5,
        this._midPoint.z + 0.4
      )
      this.desiredLookAt.set(this._midPoint.x, this.floorSurfaceY + 0.85, this._midPoint.z)
    } else {
      // AUTO BROADCAST RIGS (All on the same side of the 180° line)
      if (this.activeAutoShot === 'staredown') {
        // Cinematic pre-fight dolly-in
        const a = this.smoothedRingAngle + Math.PI * 0.5
        const r = Math.max(2.6, 3.8 - this.autoShotHoldTimer * 0.45)
        targetFov = 34
        this.desiredCamPos.set(
          this._midPoint.x + Math.cos(a) * r,
          this.floorSurfaceY + 1.28,
          this._midPoint.z + Math.sin(a) * r
        )
        this.desiredLookAt.set(this._midPoint.x, this.floorSurfaceY + 1.22, this._midPoint.z)
      } else if (this.activeAutoShot === 'ko_orbit') {
        // Bullet-time low orbit around the falling fighter / impact
        this.koOrbitAngle += rawDt * 0.55
        const focus =
          downSide === 'hero' ? this._hipsA : downSide === 'rival' ? this._hipsB : this._midPoint
        const r = 2.65
        targetFov = 34 - this.camPunchZoom * 0.5
        this.desiredCamPos.set(
          focus.x + Math.cos(this.koOrbitAngle) * r,
          this.floorSurfaceY + 0.92,
          focus.z + Math.sin(this.koOrbitAngle) * r
        )
        this.desiredLookAt.set(focus.x, this.floorSurfaceY + 0.68, focus.z)
      } else if (this.activeAutoShot === 'victory') {
        // Hero push-in on the standing winner
        const winnerPos = winnerSide === 'hero' ? this._hipsA : this._hipsB
        const a = this.smoothedRingAngle + 1.35
        const r = Math.max(2.1, 2.9 - this.autoShotHoldTimer * 0.25)
        targetFov = 34
        this.desiredCamPos.set(
          winnerPos.x + Math.cos(a) * r,
          this.floorSurfaceY + 1.12,
          winnerPos.z + Math.sin(a) * r
        )
        this.desiredLookAt.set(winnerPos.x, this.floorSurfaceY + 1.28, winnerPos.z)
      } else if (this.activeAutoShot === 'master') {
        // Classic HBO/UFC Broadcast Master (clean side profile, readable footwork)
        const a = this.smoothedRingAngle + Math.PI * 0.5
        const r = 3.55 + distPad
        targetFov = 38 - this.camPunchZoom * 0.55
        this.desiredCamPos.set(
          this._midPoint.x + Math.cos(a) * r + breatheX,
          this.floorSurfaceY + 1.48 + breatheY,
          this._midPoint.z + Math.sin(a) * r
        )
        this.desiredLookAt.set(this._midPoint.x, this.floorSurfaceY + 1.12, this._midPoint.z)
      } else if (this.activeAutoShot === 'tight_pocket') {
        // Tight 3/4 Exchange Cam (long lens compression, makes punches feel brutal)
        const a = this.smoothedRingAngle + 1.18
        const r = 2.85 + distPad * 0.75
        targetFov = 33 - this.camPunchZoom * 0.75
        this.desiredCamPos.set(
          this._midPoint.x + Math.cos(a) * r + breatheX,
          this.floorSurfaceY + 1.32 + breatheY,
          this._midPoint.z + Math.sin(a) * r
        )
        this.desiredLookAt.set(this._midPoint.x, this.floorSurfaceY + 1.16, this._midPoint.z)
      } else if (this.activeAutoShot === 'low_power') {
        // Canvas-level heroic angle (makes the bots look massive)
        const a = this.smoothedRingAngle + 1.92
        const r = 2.95 + distPad * 0.8
        targetFov = 36 - this.camPunchZoom * 0.8
        this.desiredCamPos.set(
          this._midPoint.x + Math.cos(a) * r + breatheX,
          this.floorSurfaceY + 0.78 + breatheY,
          this._midPoint.z + Math.sin(a) * r
        )
        this.desiredLookAt.set(this._midPoint.x, this.floorSurfaceY + 1.18, this._midPoint.z)
      } else {
        // High-corner tactical crane
        const a = this.smoothedRingAngle + 1.28
        const r = 4.05 + distPad
        targetFov = 40 - this.camPunchZoom * 0.45
        this.desiredCamPos.set(
          this._midPoint.x + Math.cos(a) * r,
          this.floorSurfaceY + 2.15,
          this._midPoint.z + Math.sin(a) * r
        )
        this.desiredLookAt.set(this._midPoint.x, this.floorSurfaceY + 1.05, this._midPoint.z)
      }
    }

    // Subtle look-at pull toward the actual impact point right after a heavy hit
    if (this.impactFocusTimer > 0 && cameraMode === 'auto') {
      this.desiredLookAt.lerp(this.lastImpactPos, 0.25)
    }

    // HARD CUT on camera switch; smooth operator tracking within the same shot
    if (triggerHardCut) {
      this.currentCamPos.copy(this.desiredCamPos)
      this.currentLookAt.copy(this.desiredLookAt)
      this.currentFov = targetFov
    } else {
      const posLerp = 1 - Math.exp(-6.5 * rawDt)
      const lookLerp = 1 - Math.exp(-10.0 * rawDt)
      this.currentCamPos.lerp(this.desiredCamPos, posLerp)
      this.currentLookAt.lerp(this.desiredLookAt, lookLerp)
      this.currentFov = THREE.MathUtils.lerp(this.currentFov, targetFov, 1 - Math.exp(-10.0 * rawDt))
    }

    this.camera.position.copy(this.currentCamPos)
    this.camera.fov = this.currentFov

    if (this.camShake > 0.001) {
      this.camera.position.x += (Math.random() - 0.5) * this.camShake * 1.4
      this.camera.position.y += (Math.random() - 0.5) * this.camShake * 1.4
      this.camShake *= Math.pow(0.0005, rawDt)
    }
    if (this.camPunchZoom > 0.01) {
      this.camPunchZoom *= Math.pow(0.0015, rawDt)
    }

    this.camera.lookAt(this.currentLookAt)

    // Brief Dutch-tilt snap on crushing impacts
    if (Math.abs(this.camRoll) > 0.0005) {
      this.camera.rotateZ(this.camRoll)
      this.camRoll *= Math.pow(0.004, rawDt)
    }

    this.camera.updateProjectionMatrix()
    this.prevMidPoint.copy(this._midPoint)
  }

  private spawnSparks(pos: THREE.Vector3, dir: THREE.Vector3, severity: ImpactSeverity) {
    const count =
      severity === 'crushing'
        ? 50
        : severity === 'heavy'
          ? 28
          : severity === 'clash'
            ? 24
            : severity === 'blocked'
              ? 18
              : 12
    for (let i = 0; i < count; i++) {
      const isHot = severity === 'clash' ? i % 2 === 0 : i % 4 !== 0
      const mesh = new THREE.Mesh(this.sparkGeo, isHot ? this.hotSparkMat : this.arcSparkMat)
      mesh.position.copy(pos)
      const spread = severity === 'crushing' ? 6.4 : 4.2
      const vel = dir
        .clone()
        .multiplyScalar((severity === 'crushing' ? 7.0 : 4.5) + Math.random() * 2.8)
        .add(
          new THREE.Vector3(
            (Math.random() - 0.5) * spread,
            1.1 + Math.random() * 3.2,
            (Math.random() - 0.5) * spread
          )
        )
      this.scene.add(mesh)
      this.sparks.push({ mesh, vel, life: 0.26 + Math.random() * 0.24 })
    }

    if (severity === 'heavy' || severity === 'crushing') {
      this.leaveOilSplatter(pos.x, pos.z, severity === 'crushing' ? 1.8 : 1.0)
    }
  }

  private spawnArmorShard(origin: THREE.Vector3, dir: THREE.Vector3) {
    const mesh = new THREE.Mesh(this.shardGeo, this.shardMat)
    mesh.position.copy(origin)
    mesh.castShadow = true
    const vel = dir
      .clone()
      .multiplyScalar(4.0 + Math.random() * 1.8)
      .add(
        new THREE.Vector3(
          (Math.random() - 0.5) * 2.2,
          2.6 + Math.random() * 1.4,
          (Math.random() - 0.5) * 2.2
        )
      )
    const rotVel = new THREE.Vector3(
      (Math.random() - 0.5) * 30,
      (Math.random() - 0.5) * 30,
      (Math.random() - 0.5) * 30
    )
    this.scene.add(mesh)
    this.armorShards.push({ mesh, vel, rotVel, life: 1.7 })
  }

  private leaveOilSplatter(x: number, z: number, scale: number) {
    const s = this.oilSplatters[this.oilIdx % this.oilSplatters.length]
    this.oilIdx++
    s.position.set(
      x + (Math.random() - 0.5) * 0.42,
      this.floorSurfaceY + 0.002,
      z + (Math.random() - 0.5) * 0.42
    )
    s.scale.setScalar(scale * (0.7 + Math.random() * 1.2))
    s.visible = true
  }

  private playImpactSound(severity: 'light' | 'heavy' | 'crushing' | 'mat_slam' | 'blocked') {
    if (!this.audioEnabled) return
    this.ensureAudio()
    if (!this.audioCtx || this.audioCtx.state !== 'running') return
    const ctx = this.audioCtx
    const now = ctx.currentTime
    const pitchScale = Math.max(0.5, Math.min(1.25, this.playbackSpeed))

    const subOsc = ctx.createOscillator()
    const subGain = ctx.createGain()
    subOsc.type = 'triangle'
    const baseFreq =
      severity === 'mat_slam'
        ? 75
        : severity === 'crushing'
          ? 110
          : severity === 'heavy'
            ? 140
            : 175
    const subDur =
      (severity === 'crushing' || severity === 'mat_slam' ? 0.42 : 0.22) / pitchScale
    subOsc.frequency.setValueAtTime(baseFreq * pitchScale, now)
    subOsc.frequency.exponentialRampToValueAtTime(22 * pitchScale, now + subDur)
    subGain.gain.setValueAtTime(
      severity === 'crushing' || severity === 'mat_slam'
        ? 0.72
        : severity === 'blocked'
          ? 0.25
          : 0.48,
      now
    )
    subGain.gain.exponentialRampToValueAtTime(0.001, now + subDur)
    subOsc.connect(subGain)
    subGain.connect(ctx.destination)
    if (this.audioDest) subGain.connect(this.audioDest)
    subOsc.start(now)
    subOsc.stop(now + subDur + 0.02)

    const clangFreqs =
      severity === 'blocked'
        ? [980, 1520]
        : severity === 'crushing'
          ? [520, 890]
          : [680, 1140]
    const clangDur = severity === 'crushing' ? 0.26 : severity === 'blocked' ? 0.14 : 0.16

    clangFreqs.forEach((freq, i) => {
      const mOsc = ctx.createOscillator()
      const mGain = ctx.createGain()
      mOsc.type = i === 0 ? 'square' : 'sawtooth'
      mOsc.frequency.setValueAtTime(freq * pitchScale, now)
      mOsc.frequency.exponentialRampToValueAtTime(freq * 0.68 * pitchScale, now + clangDur)

      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = freq * 1.15 * pitchScale
      bp.Q.value = 4.5

      mGain.gain.setValueAtTime(
        severity === 'crushing' ? 0.24 : severity === 'blocked' ? 0.18 : 0.14,
        now
      )
      mGain.gain.exponentialRampToValueAtTime(0.001, now + clangDur)

      mOsc.connect(bp)
      bp.connect(mGain)
      mGain.connect(ctx.destination)
      if (this.audioDest) mGain.connect(this.audioDest)
      mOsc.start(now)
      mOsc.stop(now + clangDur + 0.02)
    })

    const dur = severity === 'crushing' ? 0.18 : 0.09
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate)
    const data = buf.getChannelData(0)
    for (let i = 0; i < data.length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.025))
    }
    const noise = ctx.createBufferSource()
    noise.buffer = buf
    const hp = ctx.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.value = 1800 * pitchScale
    const nGain = ctx.createGain()
    nGain.gain.setValueAtTime(severity === 'crushing' ? 0.42 : 0.22, now)
    nGain.gain.exponentialRampToValueAtTime(0.001, now + dur)
    noise.connect(hp)
    hp.connect(nGain)
    nGain.connect(ctx.destination)
    if (this.audioDest) nGain.connect(this.audioDest)
    noise.start(now)
  }

  public dispose() {
    this.controls.dispose()
    if (this.audioCtx) this.audioCtx.close().catch(() => {})
  }
}