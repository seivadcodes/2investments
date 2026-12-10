'use client'
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'

interface Point2D {
  x: number
  z: number
}

interface NairobiRoad {
  id: number
  name: string
  highway: string
  width: number
  points: Point2D[]
}

interface NairobiBuilding {
  id: number
  name: string
  cx: number
  cz: number
  w: number
  d: number
  h: number
  yaw: number
}

interface TileData {
  tx: number
  tz: number
  roads: NairobiRoad[]
  buildings: NairobiBuilding[]
}

interface ManifestData {
  city: string
  originLat: number
  originLng: number
  tileSize: number
  tileKeys: string[]
  landmarks: { name: string; x: number; z: number; h: number; tx: number; tz: number }[]
}

interface LoadedTile {
  key: string
  group: THREE.Group
  buildings: NairobiBuilding[]
  roads: NairobiRoad[]
  disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[]
}

type WeaponId = 'ak47' | 'm4a1s' | 'awp' | 'glock' | 'knife'

interface WeaponSpec {
  id: WeaponId
  slot: string
  name: string
  price: number
  damage: number
  headshotMult: number
  fireInterval: number // seconds
  magSize: number
  reserveMax: number
  reloadTime: number
  auto: boolean
  recoilKick: number
  baseSpread: number
  moveSpeedMult: number
  color: number
}

const WEAPONS: Record<WeaponId, WeaponSpec> = {
  ak47: {
    id: 'ak47',
    slot: '1',
    name: 'AK-47',
    price: 2700,
    damage: 36,
    headshotMult: 3.0,
    fireInterval: 0.1,
    magSize: 30,
    reserveMax: 90,
    reloadTime: 2.1,
    auto: true,
    recoilKick: 0.026,
    baseSpread: 0.006,
    moveSpeedMult: 0.92,
    color: 0x78350f,
  },
  m4a1s: {
    id: 'm4a1s',
    slot: '2',
    name: 'M4A1-S',
    price: 2900,
    damage: 31,
    headshotMult: 2.8,
    fireInterval: 0.088,
    magSize: 25,
    reserveMax: 75,
    reloadTime: 1.9,
    auto: true,
    recoilKick: 0.016,
    baseSpread: 0.0035,
    moveSpeedMult: 0.95,
    color: 0x1e293b,
  },
  awp: {
    id: 'awp',
    slot: '3',
    name: 'AWP',
    price: 4750,
    damage: 115,
    headshotMult: 3.5,
    fireInterval: 1.25,
    magSize: 5,
    reserveMax: 20,
    reloadTime: 2.8,
    auto: false,
    recoilKick: 0.075,
    baseSpread: 0.0005,
    moveSpeedMult: 0.82,
    color: 0x14532d,
  },
  glock: {
    id: 'glock',
    slot: '4',
    name: 'Glock-18',
    price: 200,
    damage: 24,
    headshotMult: 2.6,
    fireInterval: 0.15,
    magSize: 20,
    reserveMax: 120,
    reloadTime: 1.5,
    auto: false,
    recoilKick: 0.012,
    baseSpread: 0.008,
    moveSpeedMult: 1.0,
    color: 0x334155,
  },
  knife: {
    id: 'knife',
    slot: '5',
    name: 'Karambit Knife',
    price: 0,
    damage: 65,
    headshotMult: 2.0,
    fireInterval: 0.45,
    magSize: 1,
    reserveMax: 1,
    reloadTime: 0,
    auto: false,
    recoilKick: 0.005,
    baseSpread: 0,
    moveSpeedMult: 1.12,
    color: 0x94a3b8,
  },
}

const ARENA_HUBS = [
  { label: 'Nairobi CBD (KICC)', x: 0, z: 0 },
  { label: 'Westlands', x: -1020, z: -2600 },
  { label: 'Kenyatta University', x: 12150, z: -11850 },
  { label: 'Kilimani', x: -3150, z: 420 },
  { label: 'JKIA Terminal', x: 12200, z: 3750 },
  { label: 'Karen', x: -12400, z: 5300 },
]

interface EnemyBot {
  id: number
  group: THREE.Group
  headMesh: THREE.Mesh
  bodyMesh: THREE.Mesh
  leftLeg: THREE.Mesh
  rightLeg: THREE.Mesh
  hp: number
  maxHp: number
  pos: THREE.Vector3
  yaw: number
  strafeDir: number
  strafeTimer: number
  fireCooldown: number
  walkPhase: number
  alive: boolean
  respawnTimer: number
}

interface Tracer {
  mesh: THREE.Mesh
  vel: THREE.Vector3
  life: number
}

export default function NairobiShooterPage() {
  const mountRef = useRef<HTMLDivElement>(null)
  const radarRef = useRef<HTMLCanvasElement>(null)

  const hpRef = useRef<HTMLSpanElement>(null)
  const armorRef = useRef<HTMLSpanElement>(null)
  const cashRef = useRef<HTMLSpanElement>(null)
  const ammoRef = useRef<HTMLSpanElement>(null)
  const weaponNameRef = useRef<HTMLDivElement>(null)
  const killsRef = useRef<HTMLSpanElement>(null)
  const sectorRef = useRef<HTMLDivElement>(null)
  const killFeedRef = useRef<HTMLDivElement>(null)

  const [pointerLocked, setPointerLocked] = useState(false)
  const [buyMenuOpen, setBuyMenuOpen] = useState(false)
  const [scopeLevel, setScopeLevel] = useState<0 | 1 | 2>(0)
  const [hitMarker, setHitMarker] = useState<'none' | 'body' | 'head'>('none')
  const [activeSlot, setActiveSlot] = useState<WeaponId>('ak47')
  const [status, setStatus] = useState('Loading Greater Nairobi Tactical Map...')
  const [isDead, setIsDead] = useState(false)

  const buyMenuOpenRef = useRef(false)
  const scopeLevelRef = useRef<0 | 1 | 2>(0)
  const activeWeaponRef = useRef<WeaponId>('ak47')

  const buyWeaponFnRef = useRef<(id: WeaponId) => void>(() => {})
  const buyArmorFnRef = useRef<() => void>(() => {})
  const deploySectorFnRef = useRef<(x: number, z: number, label: string) => void>(() => {})
  const respawnPlayerFnRef = useRef<() => void>(() => {})

  useEffect(() => {
    buyMenuOpenRef.current = buyMenuOpen
  }, [buyMenuOpen])

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return

    let cancelled = false
    let raf = 0
    const keys: Record<string, boolean> = {}

    // =========================================================
    // PROCEDURAL CS2 BALLISTIC & FOLEY WEB AUDIO
    // =========================================================
    let audioCtx: AudioContext | null = null
    const ensureAudio = () => {
      if (!audioCtx) {
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
        audioCtx = new Ctx()
      }
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {})
    }

    const playGunshot = (wId: WeaponId) => {
      ensureAudio()
      if (!audioCtx) return
      const now = audioCtx.currentTime

      if (wId === 'knife') {
        const osc = audioCtx.createOscillator()
        const g = audioCtx.createGain()
        osc.type = 'sine'
        osc.frequency.setValueAtTime(320, now)
        osc.frequency.exponentialRampToValueAtTime(90, now + 0.12)
        g.gain.setValueAtTime(0.12, now)
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.13)
        osc.connect(g)
        g.connect(audioCtx.destination)
        osc.start(now)
        osc.stop(now + 0.14)
        return
      }

      // Noise burst for gunfire crack
      const dur = wId === 'awp' ? 0.45 : wId === 'm4a1s' ? 0.11 : 0.18
      const buf = audioCtx.createBuffer(1, Math.floor(audioCtx.sampleRate * dur), audioCtx.sampleRate)
      const data = buf.getChannelData(0)
      for (let i = 0; i < data.length; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (audioCtx.sampleRate * (dur * 0.35)))
      }
      const src = audioCtx.createBufferSource()
      src.buffer = buf

      const filter = audioCtx.createBiquadFilter()
      filter.type = wId === 'm4a1s' ? 'lowpass' : 'bandpass'
      filter.frequency.value = wId === 'awp' ? 620 : wId === 'm4a1s' ? 950 : 1200

      const gain = audioCtx.createGain()
      gain.gain.setValueAtTime(wId === 'awp' ? 0.38 : wId === 'm4a1s' ? 0.12 : 0.24, now)
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur)

      src.connect(filter)
      filter.connect(gain)
      gain.connect(audioCtx.destination)
      src.start(now)

      // Sub punch
      const punch = audioCtx.createOscillator()
      const pGain = audioCtx.createGain()
      punch.type = 'triangle'
      punch.frequency.setValueAtTime(wId === 'awp' ? 140 : 110, now)
      punch.frequency.exponentialRampToValueAtTime(28, now + 0.12)
      pGain.gain.setValueAtTime(0.25, now)
      pGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13)
      punch.connect(pGain)
      pGain.connect(audioCtx.destination)
      punch.start(now)
      punch.stop(now + 0.14)
    }

    const playHitSound = (headshot: boolean) => {
      ensureAudio()
      if (!audioCtx) return
      const now = audioCtx.currentTime
      const osc = audioCtx.createOscillator()
      const g = audioCtx.createGain()
      osc.type = headshot ? 'sine' : 'triangle'
      osc.frequency.setValueAtTime(headshot ? 1480 : 420, now)
      osc.frequency.exponentialRampToValueAtTime(headshot ? 980 : 180, now + 0.09)
      g.gain.setValueAtTime(headshot ? 0.22 : 0.1, now)
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.1)
      osc.connect(g)
      g.connect(audioCtx.destination)
      osc.start(now)
      osc.stop(now + 0.11)
    }

    // =========================================================
    // PLAYER FPS STATE & WEAPON INVENTORY
    // =========================================================
    const playerPos = new THREE.Vector3(0, 1.72, 0)
    let playerVelY = 0
    let onGround = true
    let yaw = 0
    let pitch = 0
    let recoilPitch = 0
    let recoilYaw = 0

    let hp = 100
    let armor = 100
    let cash = 3600
    let kills = 0
    let dead = false

    const ownedWeapons = new Set<WeaponId>(['ak47', 'glock', 'knife'])
    const magAmmo: Record<WeaponId, number> = {
      ak47: 30,
      m4a1s: 25,
      awp: 5,
      glock: 20,
      knife: 1,
    }
    const reserveAmmo: Record<WeaponId, number> = {
      ak47: 90,
      m4a1s: 75,
      awp: 20,
      glock: 120,
      knife: 1,
    }

    let fireTimer = 0
    let reloadTimer = 0
    let mouseDownLeft = false
    let weaponBobPhase = 0
    let muzzleFlashTimer = 0

    // =========================================================
    // THREE.JS SCENE, CAMERA & FIRST-PERSON VIEWMODEL
    // =========================================================
    mount.innerHTML = ''
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    })
    renderer.setSize(window.innerWidth, window.innerHeight)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
    renderer.domElement.style.display = 'block'
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    mount.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x88c6ed)
    scene.fog = new THREE.Fog(0x88c6ed, 160, 950)

    const camera = new THREE.PerspectiveCamera(
      75,
      window.innerWidth / window.innerHeight,
      0.08,
      1800
    )
    scene.add(camera)

    scene.add(new THREE.HemisphereLight(0xe0f2fe, 0x4b6344, 0.95))
    const sun = new THREE.DirectionalLight(0xfff7ed, 1.5)
    sun.position.set(180, 280, 140)
    scene.add(sun)

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(45000, 45000),
      new THREE.MeshStandardMaterial({ color: 0x4b6b43, roughness: 0.95 })
    )
    ground.rotation.x = -Math.PI / 2
    scene.add(ground)

    // First-Person Weapon Viewmodel attached to Camera
    const viewmodelGroup = new THREE.Group()
    camera.add(viewmodelGroup)

    const gunMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.65, roughness: 0.3 })
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.7 })
    const gunReceiver = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.085, 0.44), gunMat)
    const gunBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.36, 8), gunMat)
    gunBarrel.rotation.x = Math.PI / 2
    gunBarrel.position.set(0, 0.015, -0.36)

    const gunMag = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.16, 0.07), woodMat)
    gunMag.position.set(0, -0.1, -0.06)
    gunMag.rotation.x = 0.25

    const muzzleFlash = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.065, 0),
      new THREE.MeshBasicMaterial({ color: 0xfef08a })
    )
    muzzleFlash.position.set(0, 0.015, -0.56)
    muzzleFlash.visible = false

    viewmodelGroup.add(gunReceiver, gunBarrel, gunMag, muzzleFlash)
    viewmodelGroup.position.set(0.24, -0.22, -0.42)

    const syncViewmodelAppearance = (wId: WeaponId) => {
      const spec = WEAPONS[wId]
      gunMag.material = new THREE.MeshStandardMaterial({ color: spec.color, roughness: 0.5 })
      gunBarrel.scale.set(1, wId === 'awp' ? 1.45 : wId === 'glock' ? 0.55 : 1, 1)
      gunMag.visible = wId !== 'knife'
      gunReceiver.visible = wId !== 'knife'
    }

    // =========================================================
    // NAIROBI TILE STREAMING & BUILDING COLLIDERS
    // =========================================================
    let manifest: ManifestData | null = null
    let tileSize = 500
    const validTileSet = new Set<string>()
    const loadedTiles = new Map<string, LoadedTile>()
    const loadingTiles = new Set<string>()
    const tileRoadSegCache = new Map<
      string,
      { ax: number; az: number; bx: number; bz: number; halfW: number }[]
    >()
    let lastTileCenterKey = ''

    const unitBox = new THREE.BoxGeometry(1, 1, 1)
    const jointGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 12)
    const sidewalkMat = new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.9 })
    const asphaltMat = new THREE.MeshStandardMaterial({ color: 0x242629, roughness: 0.85 })
    const stripeMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 })
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.9 })

    const createBuildingTexture = (baseHex: string, glass: boolean) => {
      const canvas = document.createElement('canvas')
      canvas.width = 128
      canvas.height = 256
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = baseHex
      ctx.fillRect(0, 0, 128, 256)
      const cols = 6,
        rows = 14,
        padX = 5,
        padY = 5
      const winW = (128 - padX * (cols + 1)) / cols
      const winH = (256 - padY * (rows + 1)) / rows
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const lit = Math.random() > 0.74
          ctx.fillStyle = glass
            ? lit
              ? '#fef08a'
              : '#1e3a5f'
            : lit
            ? '#fef9c3'
            : '#1e293b'
          ctx.fillRect(padX + c * (winW + padX), padY + r * (winH + padY), winW, winH)
        }
      }
      const tex = new THREE.CanvasTexture(canvas)
      tex.wrapS = THREE.RepeatWrapping
      tex.wrapT = THREE.RepeatWrapping
      tex.repeat.set(2, 3)
      return tex
    }

    const sharedWallMats = [
      { color: '#3b5978', glass: true },
      { color: '#d6c7b2', glass: false },
      { color: '#2b4459', glass: true },
      { color: '#cbd5e1', glass: false },
    ].map(
      (st) =>
        new THREE.MeshStandardMaterial({
          map: createBuildingTexture(st.color, st.glass),
          roughness: st.glass ? 0.25 : 0.85,
          metalness: st.glass ? 0.45 : 0.05,
        })
    )

    const loadTile = async (tx: number, tz: number) => {
      const key = `${tx}_${tz}`
      if (!validTileSet.has(key) || loadedTiles.has(key) || loadingTiles.has(key)) return
      loadingTiles.add(key)

      try {
        const res = await fetch(`/tiles/nairobi/${key}.json?v=3`)
        if (!res.ok) return
        const data: TileData = await res.json()
        if (cancelled) return

        const tileGroup = new THREE.Group()
        const disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[] = []
        const dummy = new THREE.Object3D()

        const segs: {
          midX: number
          midZ: number
          len: number
          width: number
          angle: number
          ax: number
          az: number
          bx: number
          bz: number
        }[] = []
        const jointPoints: { x: number; z: number; width: number }[] = []

        for (const r of data.roads) {
          const width = r.width || 7
          for (let i = 0; i < r.points.length; i++) {
            const pt = r.points[i]
            if (i > 0 && i < r.points.length - 1) jointPoints.push({ x: pt.x, z: pt.z, width })
            if (i === r.points.length - 1) continue
            const p2 = r.points[i + 1]
            const dx = p2.x - pt.x
            const dz = p2.z - pt.z
            const len = Math.hypot(dx, dz)
            if (len < 0.4) continue
            segs.push({
              midX: (pt.x + p2.x) / 2,
              midZ: (pt.z + p2.z) / 2,
              len,
              width,
              angle: Math.atan2(dx, dz),
              ax: pt.x,
              az: pt.z,
              bx: p2.x,
              bz: p2.z,
            })
          }
        }

        tileRoadSegCache.set(
          key,
          segs.map((s) => ({
            ax: s.ax,
            az: s.az,
            bx: s.bx,
            bz: s.bz,
            halfW: s.width * 0.5 + 1.2,
          }))
        )

        if (segs.length > 0) {
          const walkInst = new THREE.InstancedMesh(unitBox, sidewalkMat, segs.length)
          const roadInst = new THREE.InstancedMesh(unitBox, asphaltMat, segs.length)
          const centerSegs = segs.filter((s) => s.len >= 1.5)
          const stripeInst =
            centerSegs.length > 0
              ? new THREE.InstancedMesh(unitBox, stripeMat, centerSegs.length)
              : null

          segs.forEach((s, i) => {
            dummy.position.set(s.midX, 0.05, s.midZ)
            dummy.rotation.set(0, s.angle, 0)
            dummy.scale.set(s.width + 2.0, 0.1, s.len + 0.4)
            dummy.updateMatrix()
            walkInst.setMatrixAt(i, dummy.matrix)

            dummy.position.set(s.midX, 0.085, s.midZ)
            dummy.scale.set(s.width, 0.15, s.len + 0.3)
            dummy.updateMatrix()
            roadInst.setMatrixAt(i, dummy.matrix)
          })

          if (jointPoints.length > 0) {
            const jointInst = new THREE.InstancedMesh(jointGeo, asphaltMat, jointPoints.length)
            jointPoints.forEach((jp, i) => {
              dummy.position.set(jp.x, 0.085, jp.z)
              dummy.rotation.set(0, 0, 0)
              dummy.scale.set(jp.width, 0.15, jp.width)
              dummy.updateMatrix()
              jointInst.setMatrixAt(i, dummy.matrix)
            })
            jointInst.instanceMatrix.needsUpdate = true
            tileGroup.add(jointInst)
          }

          if (stripeInst) {
            centerSegs.forEach((s, i) => {
              dummy.position.set(s.midX, 0.168, s.midZ)
              dummy.rotation.set(0, s.angle, 0)
              dummy.scale.set(0.2, 0.015, Math.max(1.0, s.len * 0.85))
              dummy.updateMatrix()
              stripeInst.setMatrixAt(i, dummy.matrix)
            })
            stripeInst.instanceMatrix.needsUpdate = true
            tileGroup.add(stripeInst)
          }

          walkInst.instanceMatrix.needsUpdate = true
          roadInst.instanceMatrix.needsUpdate = true
          tileGroup.add(walkInst, roadInst)
        }

        // Cross-tile road clearance check
        const nearbyRoadSegs: { ax: number; az: number; bx: number; bz: number; halfW: number }[] = []
        for (let dx = -1; dx <= 1; dx++) {
          for (let dz = -1; dz <= 1; dz++) {
            const cached = tileRoadSegCache.get(`${tx + dx}_${tz + dz}`)
            if (cached) nearbyRoadSegs.push(...cached)
          }
        }

        const ptToSeg = (px: number, pz: number, ax: number, az: number, bx: number, bz: number) => {
          const dx = bx - ax
          const dz = bz - az
          const l2 = dx * dx + dz * dz
          if (l2 === 0) return Math.hypot(px - ax, pz - az)
          const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2))
          return Math.hypot(px - (ax + t * dx), pz - (az + t * dz))
        }

        const isBuildingOnAnyRoad = (b: NairobiBuilding) => {
          const hw = b.w / 2
          const hd = b.d / 2
          const cos = Math.cos(b.yaw || 0)
          const sin = Math.sin(b.yaw || 0)
          const invCos = Math.cos(-(b.yaw || 0))
          const invSin = Math.sin(-(b.yaw || 0))
          const pts = [
            { x: b.cx, z: b.cz },
            ...[
              [-hw, -hd],
              [hw, -hd],
              [hw, hd],
              [-hw, hd],
              [0, -hd],
              [0, hd],
              [-hw, 0],
              [hw, 0],
            ].map(([lx, lz]) => ({
              x: b.cx + lx * cos - lz * sin,
              z: b.cz + lx * sin + lz * cos,
            })),
          ]
          for (const s of nearbyRoadSegs) {
            for (const p of pts) {
              if (ptToSeg(p.x, p.z, s.ax, s.az, s.bx, s.bz) < s.halfW) return true
            }
            const mx = (s.ax + s.bx) / 2 - b.cx
            const mz = (s.az + s.bz) / 2 - b.cz
            const lx = mx * invCos - mz * invSin
            const lz = mx * invSin + mz * invCos
            if (Math.abs(lx) < hw + s.halfW && Math.abs(lz) < hd + s.halfW) return true
          }
          return false
        }

        const cleanBuildings: NairobiBuilding[] = []
        const buckets: NairobiBuilding[][] = [[], [], [], []]

        data.buildings.forEach((b, idx) => {
          if (isBuildingOnAnyRoad(b)) return
          cleanBuildings.push(b)
          const styleIdx = b.h >= 18 ? (idx % 2 === 0 ? 0 : 2) : idx % 2 === 0 ? 1 : 3
          buckets[styleIdx].push(b)
        })

        buckets.forEach((list, sIdx) => {
          if (list.length === 0) return
          const mat = sharedWallMats[sIdx]
          const inst = new THREE.InstancedMesh(
            unitBox,
            [mat, mat, roofMat, roofMat, mat, mat],
            list.length
          )
          list.forEach((b, i) => {
            dummy.position.set(b.cx, b.h / 2, b.cz)
            dummy.rotation.set(0, b.yaw || 0, 0)
            dummy.scale.set(b.w, b.h, b.d)
            dummy.updateMatrix()
            inst.setMatrixAt(i, dummy.matrix)
          })
          inst.instanceMatrix.needsUpdate = true
          tileGroup.add(inst)
        })

        scene.add(tileGroup)
        loadedTiles.set(key, {
          key,
          group: tileGroup,
          buildings: cleanBuildings,
          roads: data.roads,
          disposables,
        })
      } finally {
        loadingTiles.delete(key)
      }
    }

    const updateStreamingTiles = (centerX: number, centerZ: number, force = false) => {
      const cx = Math.floor(centerX / tileSize)
      const cz = Math.floor(centerZ / tileSize)
      const centerKey = `${cx}_${cz}`
      if (!force && centerKey === lastTileCenterKey) return
      lastTileCenterKey = centerKey

      const radius = 2
      const needed = new Set<string>()
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dz = -radius; dz <= radius; dz++) {
          const tx = cx + dx
          const tz = cz + dz
          const key = `${tx}_${tz}`
          needed.add(key)
          if (validTileSet.has(key) && !loadedTiles.has(key)) loadTile(tx, tz)
        }
      }
      for (const [key, tile] of loadedTiles.entries()) {
        if (!needed.has(key)) {
          scene.remove(tile.group)
          for (const d of tile.disposables) d.dispose()
          loadedTiles.delete(key)
        }
      }
    }

    // =========================================================
    // SOLID BUILDING COLLISION & RAYCAST BULLET BLOCKING
    // =========================================================
    const resolvePlayerBuildingCollisions = (p: THREE.Vector3, radius = 0.55) => {
      const cx = Math.floor(p.x / tileSize)
      const cz = Math.floor(p.z / tileSize)
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const tile = loadedTiles.get(`${cx + dx}_${cz + dz}`)
          if (!tile) continue
          for (const b of tile.buildings) {
            const maxSpan = Math.max(b.w, b.d) * 0.75 + radius
            const relX = p.x - b.cx
            const relZ = p.z - b.cz
            if (Math.abs(relX) > maxSpan || Math.abs(relZ) > maxSpan) continue

            const cos = Math.cos(-(b.yaw || 0))
            const sin = Math.sin(-(b.yaw || 0))
            const localX = relX * cos - relZ * sin
            const localZ = relX * sin + relZ * cos

            const halfW = b.w / 2
            const halfD = b.d / 2
            const closestX = Math.max(-halfW, Math.min(localX, halfW))
            const closestZ = Math.max(-halfD, Math.min(localZ, halfD))
            const ldx = localX - closestX
            const ldz = localZ - closestZ
            const distSq = ldx * ldx + ldz * ldz

            if (distSq < radius * radius) {
              const dist = Math.sqrt(distSq) || 0.001
              const overlap = radius - dist
              const pushLocalX = (ldx / dist) * overlap
              const pushLocalZ = (ldz / dist) * overlap
              const wCos = Math.cos(b.yaw || 0)
              const wSin = Math.sin(b.yaw || 0)
              p.x += pushLocalX * wCos - pushLocalZ * wSin
              p.z += pushLocalX * wSin + pushLocalZ * wCos
            }
          }
        }
      }
    }

    // Check distance to nearest wall along a 3D ray so bullets & bot line-of-sight don't pass through buildings
    const raycastBuildingDistance = (
      origin: THREE.Vector3,
      dir: THREE.Vector3,
      maxDist: number
    ): number => {
      let minHitDist = maxDist
      const cx = Math.floor(origin.x / tileSize)
      const cz = Math.floor(origin.z / tileSize)

      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const tile = loadedTiles.get(`${cx + dx}_${cz + dz}`)
          if (!tile) continue
          for (const b of tile.buildings) {
            if (origin.y > b.h && dir.y >= 0) continue
            const relX = origin.x - b.cx
            const relZ = origin.z - b.cz
            const maxSpan = Math.max(b.w, b.d) + maxDist
            if (Math.abs(relX) > maxSpan || Math.abs(relZ) > maxSpan) continue

            const cos = Math.cos(-(b.yaw || 0))
            const sin = Math.sin(-(b.yaw || 0))
            const ox = relX * cos - relZ * sin
            const oz = relX * sin + relZ * cos
            const dxLocal = dir.x * cos - dir.z * sin
            const dzLocal = dir.x * sin + dir.z * cos

            const hw = b.w / 2
            const hd = b.d / 2

            let tmin = 0
            let tmax = minHitDist

            if (Math.abs(dxLocal) < 1e-6) {
              if (ox < -hw || ox > hw) continue
            } else {
              const t1 = (-hw - ox) / dxLocal
              const t2 = (hw - ox) / dxLocal
              tmin = Math.max(tmin, Math.min(t1, t2))
              tmax = Math.min(tmax, Math.max(t1, t2))
            }

            if (Math.abs(dzLocal) < 1e-6) {
              if (oz < -hd || oz > hd) continue
            } else {
              const t1 = (-hd - oz) / dzLocal
              const t2 = (hd - oz) / dzLocal
              tmin = Math.max(tmin, Math.min(t1, t2))
              tmax = Math.min(tmax, Math.max(t1, t2))
            }

            if (tmax >= tmin && tmin > 0 && tmin < minHitDist) {
              const hitY = origin.y + dir.y * tmin
              if (hitY >= 0 && hitY <= b.h) {
                minHitDist = tmin
              }
            }
          }
        }
      }
      return minHitDist
    }

    // =========================================================
    // TACTICAL HOSTILE BOTS & TRACER EFFECTS
    // =========================================================
    const bots: EnemyBot[] = []
    const tracers: Tracer[] = []
    const tracerGeo = new THREE.BoxGeometry(0.04, 0.04, 1.4)
    const playerTracerMat = new THREE.MeshBasicMaterial({ color: 0xfef08a })
    const botTracerMat = new THREE.MeshBasicMaterial({ color: 0xf87171 })

    const spawnTracer = (start: THREE.Vector3, dir: THREE.Vector3, isPlayer: boolean) => {
      const mesh = new THREE.Mesh(tracerGeo, isPlayer ? playerTracerMat : botTracerMat)
      mesh.position.copy(start).addScaledVector(dir, 1.2)
      mesh.lookAt(start.clone().addScaledVector(dir, 10))
      scene.add(mesh)
      tracers.push({ mesh, vel: dir.clone().multiplyScalar(140), life: 0.25 })
    }

    const createBot = (id: number): EnemyBot => {
      const g = new THREE.Group()
      const vestMat = new THREE.MeshStandardMaterial({ color: 0x7f1d1d, roughness: 0.7 })
      const pantsMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 })
      const skinMat = new THREE.MeshStandardMaterial({ color: 0x5c3824 })
      const helmetMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.5 })

      const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 12), skinMat)
      headMesh.position.y = 1.62
      const helmet = new THREE.Mesh(
        new THREE.SphereGeometry(0.175, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
        helmetMat
      )
      helmet.position.y = 1.64

      const bodyMesh = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.62, 0.26), vestMat)
      bodyMesh.position.y = 1.15

      const legGeo = new THREE.BoxGeometry(0.15, 0.74, 0.16)
      legGeo.translate(0, -0.37, 0)
      const leftLeg = new THREE.Mesh(legGeo, pantsMat)
      leftLeg.position.set(-0.12, 0.86, 0)
      const rightLeg = new THREE.Mesh(legGeo, pantsMat)
      rightLeg.position.set(0.12, 0.86, 0)

      const rifle = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 0.08, 0.55),
        new THREE.MeshStandardMaterial({ color: 0x090d16 })
      )
      rifle.position.set(0.22, 1.22, 0.22)

      g.add(headMesh, helmet, bodyMesh, leftLeg, rightLeg, rifle)
      scene.add(g)

      return {
        id,
        group: g,
        headMesh,
        bodyMesh,
        leftLeg,
        rightLeg,
        hp: 100,
        maxHp: 100,
        pos: new THREE.Vector3(0, 0.16, 0),
        yaw: 0,
        strafeDir: id % 2 === 0 ? 1 : -1,
        strafeTimer: 1.5,
        fireCooldown: 1 + Math.random(),
        walkPhase: id,
        alive: true,
        respawnTimer: 0,
      }
    }

    for (let i = 0; i < 12; i++) {
      bots.push(createBot(i))
    }

    const placeBotOnNearbyRoad = (bot: EnemyBot, centerX: number, centerZ: number) => {
      const cx = Math.floor(centerX / tileSize)
      const cz = Math.floor(centerZ / tileSize)
      const roads: NairobiRoad[] = []
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const t = loadedTiles.get(`${cx + dx}_${cz + dz}`)
          if (t) roads.push(...t.roads)
        }
      }

      for (let attempt = 0; attempt < 30 && roads.length > 0; attempt++) {
        const r = roads[Math.floor(Math.random() * roads.length)]
        if (r.points.length === 0) continue
        const pt = r.points[Math.floor(Math.random() * r.points.length)]
        const dist = Math.hypot(pt.x - centerX, pt.z - centerZ)
        if (dist >= 28 && dist <= 180) {
          bot.pos.set(pt.x, 0.16, pt.z)
          bot.hp = 100
          bot.alive = true
          bot.group.visible = true
          bot.group.rotation.x = 0
          bot.group.position.copy(bot.pos)
          return
        }
      }

      const angle = (bot.id / bots.length) * Math.PI * 2
      bot.pos.set(centerX + Math.cos(angle) * 45, 0.16, centerZ + Math.sin(angle) * 45)
      bot.hp = 100
      bot.alive = true
      bot.group.visible = true
      bot.group.rotation.x = 0
      bot.group.position.copy(bot.pos)
    }

    // =========================================================
    // PLAYER SHOOTING & RAYCAST BALLISTICS
    // =========================================================
    const pushKillFeed = (msg: string) => {
      if (!killFeedRef.current) return
      const line = document.createElement('div')
      line.textContent = msg
      line.style.background = 'rgba(10, 15, 25, 0.82)'
      line.style.padding = '4px 10px'
      line.style.borderRadius = '6px'
      line.style.borderLeft = '3px solid #ef4444'
      line.style.fontSize = '12px'
      line.style.fontWeight = '700'
      killFeedRef.current.prepend(line)
      while (killFeedRef.current.children.length > 4) {
        killFeedRef.current.removeChild(killFeedRef.current.lastChild!)
      }
      setTimeout(() => line.remove(), 4500)
    }

    const firePlayerWeapon = () => {
      if (dead || buyMenuOpenRef.current || reloadTimer > 0 || fireTimer > 0) return
      const wId = activeWeaponRef.current
      const spec = WEAPONS[wId]

      if (wId !== 'knife' && magAmmo[wId] <= 0) {
        if (reserveAmmo[wId] > 0) {
          reloadTimer = spec.reloadTime
        }
        return
      }

      fireTimer = spec.fireInterval
      if (wId !== 'knife') {
        magAmmo[wId] -= 1
        muzzleFlash.visible = true
        muzzleFlashTimer = 0.045
      }
      playGunshot(wId)

      // Compute ray direction with movement + recoil spread
      const forward = new THREE.Vector3()
      camera.getWorldDirection(forward)

      const isMoving =
        keys['KeyW'] || keys['KeyS'] || keys['KeyA'] || keys['KeyD'] || !onGround
      const isCrouching = keys['ControlLeft'] || keys['KeyC']
      const spread =
        spec.baseSpread * (isMoving ? 3.2 : isCrouching ? 0.55 : 1.0) + recoilPitch * 0.25

      forward.x += (Math.random() - 0.5) * spread
      forward.y += (Math.random() - 0.5) * spread
      forward.z += (Math.random() - 0.5) * spread
      forward.normalize()

      const maxRange = wId === 'knife' ? 3.4 : 320
      const wallDist = raycastBuildingDistance(camera.position, forward, maxRange)

      if (wId !== 'knife') {
        spawnTracer(camera.position, forward, true)
      }

      // Check Bot Head & Body Hitboxes
      let hitBot: EnemyBot | null = null
      let hitHead = false
      let closestBotDist = wallDist

      for (const bot of bots) {
        if (!bot.alive) continue

        // Head Sphere Center (y = bot.pos.y + 1.62, radius = 0.24)
        const headCenter = new THREE.Vector3(bot.pos.x, bot.pos.y + 1.62, bot.pos.z)
        const toHead = headCenter.clone().sub(camera.position)
        const projH = toHead.dot(forward)
        if (projH > 0 && projH < closestBotDist) {
          const perpSq = toHead.lengthSq() - projH * projH
          if (perpSq < 0.25 * 0.25) {
            closestBotDist = projH
            hitBot = bot
            hitHead = true
            continue
          }
        }

        // Torso Cylinder/Sphere Center (y = bot.pos.y + 1.05, radius = 0.36)
        const bodyCenter = new THREE.Vector3(bot.pos.x, bot.pos.y + 1.05, bot.pos.z)
        const toBody = bodyCenter.clone().sub(camera.position)
        const projB = toBody.dot(forward)
        if (projB > 0 && projB < closestBotDist) {
          const perpSq = toBody.lengthSq() - projB * projB
          if (perpSq < 0.38 * 0.38) {
            closestBotDist = projB
            hitBot = bot
            hitHead = false
          }
        }
      }

      if (hitBot) {
        const dmg = Math.round(spec.damage * (hitHead ? spec.headshotMult : 1))
        hitBot.hp -= dmg
        playHitSound(hitHead)
        setHitMarker(hitHead ? 'head' : 'body')
        setTimeout(() => setHitMarker('none'), 130)

        if (hitBot.hp <= 0) {
          hitBot.alive = false
          hitBot.respawnTimer = 6.0
          kills += 1
          const bounty = hitHead ? 450 : 300
          cash += bounty
          pushKillFeed(
            `You [${spec.name}${hitHead ? ' ⌖ HEADSHOT' : ''}] Eliminated Hostile (+$${bounty})`
          )
        }
      }

      // Apply CS2 Recoil Kick
      recoilPitch = Math.min(0.28, recoilPitch + spec.recoilKick)
      recoilYaw += (Math.random() - 0.5) * spec.recoilKick * 0.7
      viewmodelGroup.position.z = -0.34
    }

    // =========================================================
    // BUY MENU, SECTOR DEPLOY & RESPAWN HANDLERS
    // =========================================================
    buyWeaponFnRef.current = (wId: WeaponId) => {
      const spec = WEAPONS[wId]
      if (!ownedWeapons.has(wId)) {
        if (cash < spec.price) return
        cash -= spec.price
        ownedWeapons.add(wId)
      }
      magAmmo[wId] = spec.magSize
      reserveAmmo[wId] = spec.reserveMax
      activeWeaponRef.current = wId
      setActiveSlot(wId)
      syncViewmodelAppearance(wId)
      setBuyMenuOpen(false)
      mount.requestPointerLock?.()
    }

    buyArmorFnRef.current = () => {
      if (cash < 1000 || armor >= 100) return
      cash -= 1000
      armor = 100
      setBuyMenuOpen(false)
      mount.requestPointerLock?.()
    }

    const deployToSector = async (targetX: number, targetZ: number, label: string) => {
      const tx = Math.floor(targetX / tileSize)
      const tz = Math.floor(targetZ / tileSize)
      await loadTile(tx, tz)

      const tile = loadedTiles.get(`${tx}_${tz}`)
      let snapX = targetX
      let snapZ = targetZ
      if (tile && tile.roads.length > 0) {
        const pt = tile.roads[0].points[0]
        snapX = pt.x
        snapZ = pt.z
      }

      playerPos.set(snapX, 1.72, snapZ)
      playerVelY = 0
      updateStreamingTiles(snapX, snapZ, true)
      await new Promise((r) => setTimeout(r, 120))
      bots.forEach((b) => placeBotOnNearbyRoad(b, snapX, snapZ))
      if (sectorRef.current) sectorRef.current.textContent = label
      setBuyMenuOpen(false)
      mount.requestPointerLock?.()
    }

    deploySectorFnRef.current = deployToSector

    respawnPlayerFnRef.current = () => {
      hp = 100
      armor = 100
      dead = false
      setIsDead(false)
      deployToSector(playerPos.x, playerPos.z, sectorRef.current?.textContent || 'Nairobi CBD')
    }

    // =========================================================
    // POINTER LOCK, MOUSE & KEYBOARD CONTROLS
    // =========================================================
    const onPointerLockChange = () => {
      const locked = document.pointerLockElement === mount
      setPointerLocked(locked)
      if (!locked) {
        mouseDownLeft = false
        scopeLevelRef.current = 0
        setScopeLevel(0)
      }
    }

    const onMouseMove = (e: MouseEvent) => {
      if (document.pointerLockElement !== mount || dead) return
      const sens = scopeLevelRef.current === 2 ? 0.0007 : scopeLevelRef.current === 1 ? 0.0012 : 0.0022
      yaw -= e.movementX * sens
      pitch = Math.max(-Math.PI / 2 + 0.05, Math.min(Math.PI / 2 - 0.05, pitch - e.movementY * sens))
    }

    const onMouseDown = (e: MouseEvent) => {
      if (buyMenuOpenRef.current || dead) return
      if (document.pointerLockElement !== mount) {
        mount.requestPointerLock?.()
        return
      }
      if (e.button === 0) {
        mouseDownLeft = true
        firePlayerWeapon()
      } else if (e.button === 2 && activeWeaponRef.current === 'awp') {
        const nextScope = ((scopeLevelRef.current + 1) % 3) as 0 | 1 | 2
        scopeLevelRef.current = nextScope
        setScopeLevel(nextScope)
      }
    }

    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 0) mouseDownLeft = false
    }

    const onContextMenu = (e: MouseEvent) => e.preventDefault()

    const onKeyDown = (e: KeyboardEvent) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault()
      }
      keys[e.code] = true

      if (e.code === 'KeyB' && !e.repeat && !dead) {
        setBuyMenuOpen((prev) => {
          const next = !prev
          if (next && document.pointerLockElement) document.exitPointerLock()
          if (!next) mount.requestPointerLock?.()
          return next
        })
      }

      if (e.code === 'KeyR' && !e.repeat && reloadTimer <= 0) {
        const wId = activeWeaponRef.current
        const spec = WEAPONS[wId]
        if (wId !== 'knife' && magAmmo[wId] < spec.magSize && reserveAmmo[wId] > 0) {
          reloadTimer = spec.reloadTime
          scopeLevelRef.current = 0
          setScopeLevel(0)
        }
      }

      const slotMap: Record<string, WeaponId> = {
        Digit1: 'ak47',
        Digit2: 'm4a1s',
        Digit3: 'awp',
        Digit4: 'glock',
        Digit5: 'knife',
      }
      const chosen = slotMap[e.code]
      if (chosen && ownedWeapons.has(chosen) && activeWeaponRef.current !== chosen) {
        activeWeaponRef.current = chosen
        setActiveSlot(chosen)
        syncViewmodelAppearance(chosen)
        reloadTimer = 0
        scopeLevelRef.current = 0
        setScopeLevel(0)
      }
    }

    const onKeyUp = (e: KeyboardEvent) => {
      keys[e.code] = false
    }

    document.addEventListener('pointerlockchange', onPointerLockChange)
    window.addEventListener('mousemove', onMouseMove)
    mount.addEventListener('mousedown', onMouseDown)
    window.addEventListener('mouseup', onMouseUp)
    mount.addEventListener('contextmenu', onContextMenu)
    window.addEventListener('keydown', onKeyDown, { passive: false })
    window.addEventListener('keyup', onKeyUp)

    // =========================================================
    // INIT GREATER NAIROBI MANIFEST
    // =========================================================
    const initMap = async () => {
      try {
        const res = await fetch('/tiles/nairobi/manifest.json?v=3')
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        manifest = await res.json()
        if (cancelled || !manifest) return

        tileSize = manifest.tileSize || 500
        for (const k of manifest.tileKeys) validTileSet.add(k)
        await deployToSector(0, 0, 'Nairobi CBD (KICC)')
        setStatus(`Greater Nairobi CS2 · ${manifest.tileKeys.length} Sectors Active`)
      } catch (err) {
        console.error(err)
        setStatus('Failed to load /tiles/nairobi/manifest.json')
      }
    }
    initMap()

    // =========================================================
    // MAIN 60FPS TACTICAL LOOP
    // =========================================================
    let lastTime = performance.now()

    const animate = (now: number) => {
      if (cancelled) return
      raf = requestAnimationFrame(animate)

      const dt = Math.min((now - lastTime) / 1000, 0.05)
      lastTime = now

      const spec = WEAPONS[activeWeaponRef.current]

      // Handle Reload & Automatic Fire
      if (reloadTimer > 0) {
        reloadTimer -= dt
        if (reloadTimer <= 0) {
          const wId = activeWeaponRef.current
          const needed = WEAPONS[wId].magSize - magAmmo[wId]
          const transfer = Math.min(needed, reserveAmmo[wId])
          magAmmo[wId] += transfer
          reserveAmmo[wId] -= transfer
        }
      }
      if (fireTimer > 0) fireTimer -= dt
      if (mouseDownLeft && spec.auto && fireTimer <= 0 && reloadTimer <= 0) {
        firePlayerWeapon()
      }

      if (muzzleFlashTimer > 0) {
        muzzleFlashTimer -= dt
        if (muzzleFlashTimer <= 0) muzzleFlash.visible = false
      }

      // Smooth Recoil Recovery & Viewmodel Return
      recoilPitch *= Math.pow(0.02, dt)
      recoilYaw *= Math.pow(0.02, dt)
      viewmodelGroup.position.z += (-0.42 - viewmodelGroup.position.z) * Math.min(1, dt * 14)

      // Scope FOV Zoom
      const targetFov = scopeLevelRef.current === 2 ? 18 : scopeLevelRef.current === 1 ? 38 : 75
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 16)
      camera.updateProjectionMatrix()
      viewmodelGroup.visible = scopeLevelRef.current === 0

      // Player Movement (CS2 Walk/Crouch/Jump Physics)
      if (!dead && !buyMenuOpenRef.current) {
        const isCrouching = keys['ControlLeft'] || keys['KeyC']
        const isWalking = keys['ShiftLeft'] || keys['ShiftRight']
        const baseMoveSpeed = isCrouching ? 3.8 : isWalking ? 5.2 : 8.8
        const moveSpeed = baseMoveSpeed * spec.moveSpeedMult

        const moveForward = (keys['KeyW'] ? 1 : 0) - (keys['KeyS'] ? 1 : 0)
        const moveStrafe = (keys['KeyD'] ? 1 : 0) - (keys['KeyA'] ? 1 : 0)

        const fwdX = -Math.sin(yaw)
        const fwdZ = -Math.cos(yaw)
        const rightX = Math.cos(yaw)
        const rightZ = -Math.sin(yaw)

        let vx = fwdX * moveForward + rightX * moveStrafe
        let vz = fwdZ * moveForward + rightZ * moveStrafe
        const vLen = Math.hypot(vx, vz)
        if (vLen > 0) {
          vx = (vx / vLen) * moveSpeed
          vz = (vz / vLen) * moveSpeed
          weaponBobPhase += dt * moveSpeed * 1.4
        }

        playerPos.x += vx * dt
        playerPos.z += vz * dt

        if (keys['Space'] && onGround) {
          playerVelY = 6.8
          onGround = false
        }

        const eyeTargetY = isCrouching ? 1.15 : 1.72
        playerVelY -= 19.5 * dt
        playerPos.y += playerVelY * dt
        if (playerPos.y <= eyeTargetY) {
          playerPos.y = eyeTargetY
          playerVelY = 0
          onGround = true
        }

        resolvePlayerBuildingCollisions(playerPos)
        updateStreamingTiles(playerPos.x, playerPos.z)
      }

      // Apply Camera Orientation + Weapon Bob
      camera.position.copy(playerPos)
      camera.rotation.order = 'YXZ'
      camera.rotation.y = yaw + recoilYaw
      camera.rotation.x = Math.max(
        -Math.PI / 2 + 0.04,
        Math.min(Math.PI / 2 - 0.04, pitch + recoilPitch)
      )

      viewmodelGroup.position.x = 0.24 + Math.cos(weaponBobPhase) * 0.008
      viewmodelGroup.position.y =
        (reloadTimer > 0 ? -0.34 : -0.22) + Math.abs(Math.sin(weaponBobPhase)) * 0.008

      // Update Bullets / Tracers
      for (let i = tracers.length - 1; i >= 0; i--) {
        const tr = tracers[i]
        tr.life -= dt
        tr.mesh.position.addScaledVector(tr.vel, dt)
        if (tr.life <= 0) {
          scene.remove(tr.mesh)
          tracers.splice(i, 1)
        }
      }

      // =========================================================
      // TACTICAL AI BOTS (Patrol, Line-of-Sight & Return Fire)
      // =========================================================
      for (const bot of bots) {
        if (!bot.alive) {
          bot.group.rotation.x = Math.min(Math.PI / 2, bot.group.rotation.x + dt * 7)
          bot.respawnTimer -= dt
          if (bot.respawnTimer <= 0) {
            placeBotOnNearbyRoad(bot, playerPos.x, playerPos.z)
          }
          continue
        }

        const toPlayer = new THREE.Vector3(
          playerPos.x - bot.pos.x,
          playerPos.y - (bot.pos.y + 1.45),
          playerPos.z - bot.pos.z
        )
        const dist = toPlayer.length()

        if (dist > 220) {
          placeBotOnNearbyRoad(bot, playerPos.x, playerPos.z)
          continue
        }

        const dirToPlayer = toPlayer.clone().normalize()
        const eyeOrigin = new THREE.Vector3(bot.pos.x, bot.pos.y + 1.45, bot.pos.z)
        const wallDist = raycastBuildingDistance(eyeOrigin, dirToPlayer, dist)
        const hasLOS = wallDist >= dist - 0.6

        if (hasLOS && !dead) {
          bot.yaw = Math.atan2(dirToPlayer.x, dirToPlayer.z)
          bot.strafeTimer -= dt
          if (bot.strafeTimer <= 0) {
            bot.strafeDir *= -1
            bot.strafeTimer = 1.1 + Math.random() * 1.2
          }

          const strafeX = Math.cos(bot.yaw) * bot.strafeDir * 2.8
          const strafeZ = -Math.sin(bot.yaw) * bot.strafeDir * 2.8
          bot.pos.x += strafeX * dt
          bot.pos.z += strafeZ * dt
          resolvePlayerBuildingCollisions(bot.pos, 0.5)

          bot.fireCooldown -= dt
          if (bot.fireCooldown <= 0 && dist < 95) {
            bot.fireCooldown = 0.75 + Math.random() * 0.85
            const spreadDir = dirToPlayer.clone()
            spreadDir.x += (Math.random() - 0.5) * 0.08
            spreadDir.y += (Math.random() - 0.5) * 0.06
            spreadDir.z += (Math.random() - 0.5) * 0.08
            spreadDir.normalize()
            spawnTracer(eyeOrigin, spreadDir, false)

            // Hit probability scales inversely with distance
            if (Math.random() < Math.max(0.12, 0.45 - dist * 0.004)) {
              const rawDmg = 14
              const armorAbsorb = Math.min(armor, Math.round(rawDmg * 0.5))
              armor -= armorAbsorb
              hp = Math.max(0, hp - (rawDmg - armorAbsorb))
              if (hp <= 0 && !dead) {
                dead = true
                setIsDead(true)
                if (document.pointerLockElement) document.exitPointerLock()
                pushKillFeed('Hostile [AK-47] Eliminated You')
              }
            }
          }
        } else {
          // Patrol forward along street
          bot.pos.x += Math.sin(bot.yaw) * 2.4 * dt
          bot.pos.z += Math.cos(bot.yaw) * 2.4 * dt
          resolvePlayerBuildingCollisions(bot.pos, 0.5)
          if (Math.random() < 0.01) bot.yaw += (Math.random() - 0.5) * 1.5
        }

        bot.walkPhase += dt * 7
        const swing = Math.sin(bot.walkPhase) * 0.45
        bot.leftLeg.rotation.x = swing
        bot.rightLeg.rotation.x = -swing
        bot.group.position.copy(bot.pos)
        bot.group.rotation.y = bot.yaw
      }

      renderer.render(scene, camera)

      // =========================================================
      // TACTICAL CORNER RADAR
      // =========================================================
      if (radarRef.current) {
        const ctx = radarRef.current.getContext('2d')
        if (ctx) {
          const size = 160
          const half = size / 2
          const scale = 0.36
          ctx.clearRect(0, 0, size, size)
          ctx.save()
          ctx.beginPath()
          ctx.arc(half, half, half - 2, 0, Math.PI * 2)
          ctx.clip()

          ctx.fillStyle = 'rgba(9, 14, 24, 0.88)'
          ctx.fillRect(0, 0, size, size)

          ctx.translate(half, half)
          ctx.rotate(yaw)
          ctx.scale(scale, scale)
          ctx.translate(-playerPos.x, -playerPos.z)

          const tx0 = Math.floor(playerPos.x / tileSize)
          const tz0 = Math.floor(playerPos.z / tileSize)
          ctx.fillStyle = 'rgba(148, 163, 184, 0.35)'
          for (let dx = -1; dx <= 1; dx++) {
            for (let dz = -1; dz <= 1; dz++) {
              const t = loadedTiles.get(`${tx0 + dx}_${tz0 + dz}`)
              if (!t) continue
              for (const b of t.buildings) {
                ctx.fillRect(b.cx - b.w / 2, b.cz - b.d / 2, b.w, b.d)
              }
            }
          }

          for (const bot of bots) {
            if (!bot.alive) continue
            ctx.fillStyle = '#ef4444'
            ctx.beginPath()
            ctx.arc(bot.pos.x, bot.pos.z, 5.5, 0, Math.PI * 2)
            ctx.fill()
          }

          ctx.restore()

          ctx.fillStyle = '#38bdf8'
          ctx.beginPath()
          ctx.moveTo(half, half - 7)
          ctx.lineTo(half + 5, half + 5)
          ctx.lineTo(half, half + 2)
          ctx.lineTo(half - 5, half + 5)
          ctx.closePath()
          ctx.fill()
        }
      }

      // Sync HUD Readouts
      const wId = activeWeaponRef.current
      if (hpRef.current) hpRef.current.textContent = String(hp)
      if (armorRef.current) armorRef.current.textContent = String(armor)
      if (cashRef.current) cashRef.current.textContent = cash.toLocaleString()
      if (killsRef.current) killsRef.current.textContent = String(kills)
      if (weaponNameRef.current) {
        weaponNameRef.current.textContent =
          reloadTimer > 0 ? `${WEAPONS[wId].name} (RELOADING...)` : WEAPONS[wId].name
      }
      if (ammoRef.current) {
        ammoRef.current.textContent =
          wId === 'knife' ? '∞' : `${magAmmo[wId]} / ${reserveAmmo[wId]}`
      }
    }

    raf = requestAnimationFrame(animate)

    const onResize = () => {
      camera.aspect = window.innerWidth / window.innerHeight
      camera.updateProjectionMatrix()
      renderer.setSize(window.innerWidth, window.innerHeight)
    }
    window.addEventListener('resize', onResize)

    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
      document.removeEventListener('pointerlockchange', onPointerLockChange)
      window.removeEventListener('mousemove', onMouseMove)
      mount.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('mouseup', onMouseUp)
      mount.removeEventListener('contextmenu', onContextMenu)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('resize', onResize)
      if (audioCtx) audioCtx.close().catch(() => {})
      renderer.dispose()
      mount.innerHTML = ''
    }
  }, [])

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        width: '100vw',
        height: '100dvh',
        background: '#000',
        overflow: 'hidden',
        fontFamily: 'system-ui, -apple-system, sans-serif',
        userSelect: 'none',
      }}
    >
      <div ref={mountRef} style={{ width: '100%', height: '100%' }} />

      {/* AWP Sniper Scope Overlay */}
      {scopeLevel > 0 && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            background:
              'radial-gradient(circle at center, transparent 34%, rgba(0,0,0,0.96) 36%)',
          }}
        >
          <div
            style={{
              position: 'absolute',
              top: '50%',
              left: 0,
              right: 0,
              height: 1.5,
              background: 'rgba(15, 23, 42, 0.9)',
            }}
          />
          <div
            style={{
              position: 'absolute',
              left: '50%',
              top: 0,
              bottom: 0,
              width: 1.5,
              background: 'rgba(15, 23, 42, 0.9)',
            }}
          />
        </div>
      )}

      {/* Dynamic CS2 Crosshair + Hitmarker */}
      {scopeLevel === 0 && (
        <div
          style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            pointerEvents: 'none',
          }}
        >
          <div
            style={{
              position: 'absolute',
              top: -11,
              left: -1,
              width: 2,
              height: 7,
              background: '#22c55e',
            }}
          />
          <div
            style={{
              position: 'absolute',
              top: 4,
              left: -1,
              width: 2,
              height: 7,
              background: '#22c55e',
            }}
          />
          <div
            style={{
              position: 'absolute',
              left: -11,
              top: -1,
              width: 7,
              height: 2,
              background: '#22c55e',
            }}
          />
          <div
            style={{
              position: 'absolute',
              left: 4,
              top: -1,
              width: 7,
              height: 2,
              background: '#22c55e',
            }}
          />
          {hitMarker !== 'none' && (
            <div
              style={{
                position: 'absolute',
                top: -8,
                left: -8,
                width: 16,
                height: 16,
                border: `2px solid ${hitMarker === 'head' ? '#ef4444' : '#facc15'}`,
                transform: 'rotate(45deg)',
              }}
            />
          )}
        </div>
      )}

      {/* Top-Left Tactical Radar & Sector Info */}
      <div
        style={{
          position: 'absolute',
          top: 16,
          left: 16,
          display: 'flex',
          gap: 14,
          alignItems: 'flex-start',
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            width: 160,
            height: 160,
            borderRadius: '50%',
            border: '2px solid rgba(56, 189, 248, 0.5)',
            boxShadow: '0 8px 24px rgba(0,0,0,0.6)',
            overflow: 'hidden',
          }}
        >
          <canvas ref={radarRef} width={160} height={160} />
        </div>

        <div
          style={{
            color: 'white',
            background: 'rgba(10, 15, 25, 0.78)',
            backdropFilter: 'blur(8px)',
            padding: '10px 14px',
            borderRadius: 12,
            border: '1px solid rgba(255,255,255,0.12)',
          }}
        >
          <div ref={sectorRef} style={{ fontWeight: 800, fontSize: 15, color: '#f8fafc' }}>
            Nairobi CBD (KICC)
          </div>
          <div style={{ fontSize: 11, color: '#38bdf8', marginTop: 2 }}>{status}</div>
          <div style={{ fontSize: 12, color: '#cbd5e1', marginTop: 6, lineHeight: 1.45 }}>
            <b>WASD</b> Move · <b>Shift</b> Walk · <b>Ctrl</b> Crouch · <b>Space</b> Jump
            <br />
            <b>LMB</b> Fire · <b>RMB</b> AWP Zoom · <b>R</b> Reload · <b>1-5</b> Weapons ·{' '}
            <b style={{ color: '#facc15' }}>B</b> Buy / Deploy
          </div>
        </div>
      </div>

      {/* Top-Right Scoreboard & Kill Feed */}
      <div
        style={{
          position: 'absolute',
          top: 16,
          right: 16,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-end',
          gap: 8,
          color: 'white',
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            background: 'rgba(10, 15, 25, 0.8)',
            backdropFilter: 'blur(8px)',
            padding: '10px 16px',
            borderRadius: 12,
            border: '1px solid rgba(255,255,255,0.12)',
            display: 'flex',
            gap: 18,
          }}
        >
          <div>
            <div style={{ fontSize: 10, color: '#94a3b8' }}>CASH</div>
            <div style={{ fontSize: 18, fontWeight: 800, color: '#22c55e' }}>
              $<span ref={cashRef}>3,600</span>
            </div>
          </div>
          <div>
            <div style={{ fontSize: 10, color: '#94a3b8' }}>ELIMINATIONS</div>
            <div style={{ fontSize: 18, fontWeight: 800, color: '#facc15' }}>
              <span ref={killsRef}>0</span>
            </div>
          </div>
        </div>
        <div
          ref={killFeedRef}
          style={{ display: 'flex', flexDirection: 'column', gap: 5, alignItems: 'flex-end' }}
        />
      </div>

      {/* Bottom-Left Health & Kevlar Armor */}
      <div
        style={{
          position: 'absolute',
          bottom: 20,
          left: 20,
          display: 'flex',
          gap: 14,
          color: 'white',
          background: 'rgba(10, 15, 25, 0.82)',
          backdropFilter: 'blur(8px)',
          padding: '12px 18px',
          borderRadius: 14,
          border: '1px solid rgba(255,255,255,0.12)',
          pointerEvents: 'none',
        }}
      >
        <div>
          <div style={{ fontSize: 10, color: '#94a3b8', fontWeight: 700 }}>HEALTH</div>
          <div style={{ fontSize: 30, fontWeight: 900, color: '#f8fafc', lineHeight: 1.1 }}>
            +<span ref={hpRef}>100</span>
          </div>
        </div>
        <div style={{ width: 1, background: 'rgba(255,255,255,0.12)' }} />
        <div>
          <div style={{ fontSize: 10, color: '#94a3b8', fontWeight: 700 }}>KEVLAR</div>
          <div style={{ fontSize: 30, fontWeight: 900, color: '#38bdf8', lineHeight: 1.1 }}>
            <span ref={armorRef}>100</span>
          </div>
        </div>
      </div>

      {/* Bottom-Right Weapon Slot & Ammo Counter */}
      <div
        style={{
          position: 'absolute',
          bottom: 20,
          right: 20,
          color: 'white',
          background: 'rgba(10, 15, 25, 0.82)',
          backdropFilter: 'blur(8px)',
          padding: '12px 18px',
          borderRadius: 14,
          border: '1px solid rgba(255,255,255,0.12)',
          textAlign: 'right',
          pointerEvents: 'none',
        }}
      >
        <div
          ref={weaponNameRef}
          style={{ fontSize: 12, fontWeight: 800, color: '#facc15', letterSpacing: 0.6 }}
        >
          AK-47
        </div>
        <div style={{ fontSize: 30, fontWeight: 900, lineHeight: 1.1, marginTop: 2 }}>
          <span ref={ammoRef}>30 / 90</span>
        </div>
        <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', marginTop: 6 }}>
          {(['ak47', 'm4a1s', 'awp', 'glock', 'knife'] as WeaponId[]).map((w) => (
            <span
              key={w}
              style={{
                fontSize: 10,
                fontWeight: 800,
                padding: '2px 6px',
                borderRadius: 4,
                background: activeSlot === w ? '#38bdf8' : 'rgba(255,255,255,0.08)',
                color: activeSlot === w ? '#090d16' : '#94a3b8',
              }}
            >
              [{WEAPONS[w].slot}] {w.toUpperCase()}
            </span>
          ))}
        </div>
      </div>

      {/* Click-to-Lock Aim Prompt */}
      {!pointerLocked && !buyMenuOpen && !isDead && (
        <div
          onClick={() => mountRef.current?.requestPointerLock?.()}
          style={{
            position: 'absolute',
            top: '58%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            background: 'rgba(10, 15, 25, 0.88)',
            color: 'white',
            padding: '12px 22px',
            borderRadius: 999,
            border: '1px solid rgba(56, 189, 248, 0.6)',
            fontWeight: 700,
            fontSize: 14,
            cursor: 'pointer',
          }}
        >
          Click Anywhere to Lock Aim · Press B for Buy Menu
        </div>
      )}

      {/* CS2 Buy Menu & Nairobi Sector Deployment (B Key) */}
      {buyMenuOpen && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: 'rgba(5, 8, 16, 0.86)',
            backdropFilter: 'blur(10px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
            color: 'white',
            zIndex: 10000,
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: 780,
              background: '#0f172a',
              borderRadius: 16,
              border: '1px solid #334155',
              padding: 24,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>
                  CS2 Tactical Buy & Nairobi Deployment
                </h2>
                <div style={{ fontSize: 13, color: '#94a3b8' }}>
                  Purchase weapons/ammo or redeploy to another Nairobi district
                </div>
              </div>
              <button
                onClick={() => {
                  setBuyMenuOpen(false)
                  mountRef.current?.requestPointerLock?.()
                }}
                style={{
                  background: '#ef4444',
                  color: 'white',
                  border: 'none',
                  borderRadius: 8,
                  padding: '8px 14px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Resume (B)
              </button>
            </div>

            <div style={{ marginTop: 18, fontSize: 12, fontWeight: 700, color: '#38bdf8' }}>
              WEAPONS & EQUIPMENT
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
                gap: 10,
                marginTop: 8,
              }}
            >
              {(['ak47', 'm4a1s', 'awp', 'glock'] as WeaponId[]).map((w) => {
                const sp = WEAPONS[w]
                return (
                  <button
                    key={w}
                    onClick={() => buyWeaponFnRef.current(w)}
                    style={{
                      background: '#1e293b',
                      border: '1px solid #334155',
                      borderRadius: 10,
                      padding: 12,
                      color: 'white',
                      textAlign: 'left',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ fontWeight: 800, fontSize: 15 }}>
                      [{sp.slot}] {sp.name}
                    </div>
                    <div style={{ color: '#22c55e', fontWeight: 700, marginTop: 4 }}>
                      ${sp.price.toLocaleString()}
                    </div>
                    <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
                      DMG {sp.damage} · MAG {sp.magSize}
                    </div>
                  </button>
                )
              })}

              <button
                onClick={() => buyArmorFnRef.current()}
                style={{
                  background: '#1e293b',
                  border: '1px solid #334155',
                  borderRadius: 10,
                  padding: 12,
                  color: 'white',
                  textAlign: 'left',
                  cursor: 'pointer',
                }}
              >
                <div style={{ fontWeight: 800, fontSize: 15 }}>Kevlar + Helmet</div>
                <div style={{ color: '#38bdf8', fontWeight: 700, marginTop: 4 }}>$1,000</div>
                <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
                  50% Ballistic Reduction
                </div>
              </button>
            </div>

            <div style={{ marginTop: 20, fontSize: 12, fontWeight: 700, color: '#facc15' }}>
              DEPLOY TO NAIROBI SECTOR
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
              {ARENA_HUBS.map((hub) => (
                <button
                  key={hub.label}
                  onClick={() => deploySectorFnRef.current(hub.x, hub.z, hub.label)}
                  style={{
                    background: '#1e293b',
                    color: '#f8fafc',
                    border: '1px solid #475569',
                    borderRadius: 999,
                    padding: '7px 14px',
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {hub.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Eliminated Respawn Overlay */}
      {isDead && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: 'rgba(127, 29, 29, 0.72)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'white',
            zIndex: 10001,
          }}
        >
          <h1 style={{ fontSize: 38, fontWeight: 900, margin: 0 }}>YOU WERE ELIMINATED</h1>
          <button
            onClick={() => respawnPlayerFnRef.current()}
            style={{
              marginTop: 18,
              background: '#22c55e',
              color: '#052e16',
              border: 'none',
              borderRadius: 10,
              padding: '12px 26px',
              fontSize: 16,
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            Respawn in Nairobi
          </button>
        </div>
      )}
    </div>
  )
}