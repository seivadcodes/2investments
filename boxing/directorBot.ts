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
    label: 'URC Underground',
    bg: 0x07090e,
    fogColor: 0x07090e,
    fogDensity: 0.026,
    hemiSky: 0x334155,
    hemiGround: 0x05070a,
    hemiIntensity: 0.65,
    mainColor: 0xf8fafc,
    mainIntensity: 55,
    mainPos: [0, 8.8, 0],
    rimAColor: 0xdc2626,
    rimAIntensity: 32,
    rimBColor: 0x38bdf8,
    rimBIntensity: 28,
    exposure: 1.08,
  },
  sunset: {
    label: 'URC Sunset',
    bg: 0x2b141a,
    fogColor: 0x3b1a1e,
    fogDensity: 0.02,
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
    label: 'URC Daylight',
    bg: 0x93c5fd,
    fogColor: 0xbfdbfe,
    fogDensity: 0.012,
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
    label: 'URC Cyber Neon',
    bg: 0x090414,
    fogColor: 0x110524,
    fogDensity: 0.028,
    hemiSky: 0xc026d3,
    hemiGround: 0x064e3b,
    hemiIntensity: 0.85,
    mainColor: 0xe0f2fe,
    mainIntensity: 48,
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
  { id: 'auto', label: 'Auto Cut', keyHint: '1' },
  { id: 'free', label: 'Free Orbit', keyHint: '2' },
  { id: 'wide', label: 'Ring Wide', keyHint: '3' },
  { id: 'hero_ots', label: 'Hero OTS', keyHint: '4' },
  { id: 'rival_low', label: 'Rival Low', keyHint: '5' },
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

function createUrcMatTexture(): THREE.CanvasTexture {
  const size = 1024
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  // Dark brushed combat mat base
  ctx.fillStyle = '#181c24'
  ctx.fillRect(0, 0, size, size)

  // Subtle radial arena wear & grip grid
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

  // Center URC Championship Emblem
  const cx = size / 2
  const cy = size / 2

  ctx.save()
  ctx.translate(cx, cy)

  // Outer crimson & gold championship ring
  ctx.strokeStyle = '#dc2626'
  ctx.lineWidth = 10
  ctx.beginPath()
  ctx.arc(0, 0, 225, 0, Math.PI * 2)
  ctx.stroke()

  ctx.strokeStyle = 'rgba(250, 204, 21, 0.7)'
  ctx.lineWidth = 4
  ctx.beginPath()
  ctx.arc(0, 0, 208, 0, Math.PI * 2)
  ctx.stroke()

  // Octagonal shield backing
  ctx.fillStyle = 'rgba(15, 23, 42, 0.85)'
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

  // URC Bold Wordmark
  ctx.fillStyle = '#f8fafc'
  ctx.font = '900 112px Arial Black, Impact, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('URC', 0, -14)

  // Sub-banner inside emblem
  ctx.fillStyle = '#ef4444'
  ctx.font = '800 22px Arial, sans-serif'
  ctx.fillText('ULTIMATE ROBOT CHAMPIONSHIP', 0, 58)

  // Curved outer perimeter text
  const ringLabel = 'ULTIMATE ROBOT CHAMPIONSHIP • URC • '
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

function createUrcBannerTexture(label: string, accentHex: string): THREE.CanvasTexture {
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
  ctx.font = '900 34px Arial Black, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(label, canvas.width / 2, canvas.height / 2 + 2)

  const tex = new THREE.CanvasTexture(canvas)
  if ('colorSpace' in tex) {
    ;(tex as THREE.Texture & { colorSpace: string }).colorSpace = THREE.SRGBColorSpace
  }
  return tex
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

  // Camera state
  private camShake = 0
  private camPunchZoom = 0
  private impactFlashAlpha = 0
  private prevCamMode: CameraMode = 'auto'
  private prevMidPoint = new THREE.Vector3()
  private _midPoint = new THREE.Vector3()
  private _dir = new THREE.Vector3()
  private _right = new THREE.Vector3()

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

    this.fog = new THREE.FogExp2(0x07090e, 0.026)
    this.scene.background = new THREE.Color(0x07090e)
    this.scene.fog = this.fog

    // Orbit controls for 'free' camera mode
    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.07
    this.controls.minDistance = 1.1
    this.controls.maxDistance = 11.5
    this.controls.maxPolarAngle = Math.PI / 2 - 0.03
    this.controls.target.set(0, 1.35, 0)
    this.controls.enabled = false

    // Lights
    this.hemiLight = new THREE.HemisphereLight(0x334155, 0x05070a, 0.65)
    this.scene.add(this.hemiLight)

    this.mainOverhead = new THREE.SpotLight(0xf8fafc, 55, 34, Math.PI / 3.4, 0.45, 1.1)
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

    // URC Branded Octagon Fight Canvas
    const matTex = createUrcMatTexture()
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
      opacity: 0.32,
    })

    const urcBannerTex = createUrcBannerTexture('URC • ULTIMATE ROBOT CHAMPIONSHIP', '#ef4444')
    const urcBannerMat = new THREE.MeshBasicMaterial({ map: urcBannerTex, side: THREE.DoubleSide })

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

      // URC championship header banner on alternating cage walls
      if (i % 2 === 0) {
        const banner = new THREE.Mesh(new THREE.PlaneGeometry(len * 0.92, 0.42), urcBannerMat)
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

  // =========================================================
  // PUBLIC API (Mirror this interface in DirectorHumans later)
  // =========================================================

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

    if (severity === 'crushing') {
      this.camShake = 0.24
      this.camPunchZoom = 6.8
      this.impactFlashAlpha = 0.38
      if (Math.random() < 0.72) this.spawnArmorShard(pos, dir)
    } else if (severity === 'heavy') {
      this.camShake = 0.12
      this.camPunchZoom = 3.0
    } else if (severity === 'clash') {
      this.camShake = 0.09
      this.camPunchZoom = 2.2
    } else {
      this.camShake = 0.05
    }
  }

  public onMatSlam(pos: THREE.Vector3) {
    this.playImpactSound('mat_slam')
    this.camShake = 0.16
    this.leaveOilSplatter(pos.x, pos.z, 1.4)
  }

  public reset() {
    for (const sh of this.armorShards) this.scene.remove(sh.mesh)
    this.armorShards.length = 0
    for (const oil of this.oilSplatters) oil.visible = false
    this.oilIdx = 0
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
    const { fighterA: hero, fighterB: rival, cameraMode, isDefenderDown, cutIndex } = state
    this._midPoint.copy(hero.root.position).add(rival.root.position).multiplyScalar(0.5)

    if (cameraMode !== this.prevCamMode) {
      this.prevCamMode = cameraMode
      if (cameraMode === 'free') {
        this.controls.enabled = true
        this.controls.target.set(this._midPoint.x, this.floorSurfaceY + 1.15, this._midPoint.z)
        this.camera.fov = 42
        this.camera.updateProjectionMatrix()
      } else {
        this.controls.enabled = false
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
    } else {
      const swayX = Math.sin(t * 4.3) * 0.03
      const swayY = Math.cos(t * 5.7) * 0.02
      const ringAngle = Math.atan2(
        hero.root.position.z - rival.root.position.z,
        hero.root.position.x - rival.root.position.x
      )

      if (cameraMode === 'wide') {
        this.camera.fov = 44 - this.camPunchZoom * 0.4
        this.camera.position.set(0, this.floorSurfaceY + 2.55, 5.45)
        this.camera.lookAt(
          this._midPoint.x * 0.45,
          this.floorSurfaceY + 1.05,
          this._midPoint.z * 0.45
        )
      } else if (cameraMode === 'hero_ots') {
        this._dir.subVectors(rival.root.position, hero.root.position).normalize()
        this._right.set(-this._dir.z, 0, this._dir.x)
        this.camera.fov = 36 - this.camPunchZoom
        this.camera.position
          .copy(hero.root.position)
          .addScaledVector(this._dir, -1.25)
          .addScaledVector(this._right, 0.58 + swayX)
          .setY(this.floorSurfaceY + 1.42 + swayY)
        this.camera.lookAt(rival.root.position.x, this.floorSurfaceY + 1.15, rival.root.position.z)
      } else if (cameraMode === 'rival_low') {
        this._dir.subVectors(hero.root.position, rival.root.position).normalize()
        this._right.set(-this._dir.z, 0, this._dir.x)
        this.camera.fov = 40 - this.camPunchZoom
        this.camera.position
          .copy(rival.root.position)
          .addScaledVector(this._dir, -0.85)
          .addScaledVector(this._right, 1.05 + swayX)
          .setY(this.floorSurfaceY + 0.88 + swayY)
        this.camera.lookAt(hero.root.position.x, this.floorSurfaceY + 1.15, hero.root.position.z)
      } else if (cameraMode === 'top') {
        this.camera.fov = 46
        this.camera.position.set(
          this._midPoint.x,
          this.floorSurfaceY + 5.6,
          this._midPoint.z + 0.35
        )
        this.camera.lookAt(this._midPoint.x, this.floorSurfaceY + 0.9, this._midPoint.z)
      } else {
        const camCut = Math.floor(cutIndex / 3) % 3
        if (isDefenderDown) {
          const kdAngle = ringAngle + 1.15
          this.camera.fov = 42 - this.camPunchZoom * 0.5
          this.camera.position.set(
            this._midPoint.x + Math.cos(kdAngle) * 2.6 + swayX,
            this.floorSurfaceY + 0.9 + swayY,
            this._midPoint.z + Math.sin(kdAngle) * 2.6
          )
          this.camera.lookAt(this._midPoint.x, this.floorSurfaceY + 0.65, this._midPoint.z)
        } else if (camCut === 0) {
          const a = ringAngle + 1.15
          this.camera.fov = 38 - this.camPunchZoom
          this.camera.position.set(
            this._midPoint.x + Math.cos(a) * 2.55 + swayX,
            this.floorSurfaceY + 1.05 + swayY,
            this._midPoint.z + Math.sin(a) * 2.55
          )
          this.camera.lookAt(this._midPoint.x, this.floorSurfaceY + 1.18, this._midPoint.z)
        } else if (camCut === 1) {
          this._dir.subVectors(rival.root.position, hero.root.position).normalize()
          this._right.set(-this._dir.z, 0, this._dir.x)
          this.camera.fov = 35 - this.camPunchZoom
          this.camera.position
            .copy(hero.root.position)
            .addScaledVector(this._dir, -1.25)
            .addScaledVector(this._right, 0.56 + swayX)
            .setY(this.floorSurfaceY + 1.38 + swayY)
          this.camera.lookAt(rival.root.position.x, this.floorSurfaceY + 1.25, rival.root.position.z)
        } else {
          const orbit = ringAngle - 1.2
          this.camera.fov = 42 - this.camPunchZoom
          this.camera.position.set(
            this._midPoint.x + Math.cos(orbit) * 2.6 + swayX,
            this.floorSurfaceY + 1.22 + Math.sin(t * 3.4) * 0.12,
            this._midPoint.z + Math.sin(orbit) * 2.6
          )
          this.camera.lookAt(this._midPoint.x, this.floorSurfaceY + 1.12, this._midPoint.z)
        }
      }

      if (this.camShake > 0.001) {
        this.camera.position.x += (Math.random() - 0.5) * this.camShake * 2.4
        this.camera.position.y += (Math.random() - 0.5) * this.camShake * 2.4
        this.camShake *= Math.pow(0.0008, rawDt)
      }
      if (this.camPunchZoom > 0.01) {
        this.camPunchZoom *= Math.pow(0.002, rawDt)
      }
      this.camera.updateProjectionMatrix()
    }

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
