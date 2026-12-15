'use client'

import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import { BoxerRig, AnimState } from '../../boxing/types'
import { PARTICIPANTS } from '../../boxing/characters'
import { buildBoxer } from '../../boxing/buildBoxer'
import {
  createFootPinState,
  enforceFloorContact,
  FootPinState,
  pinStanceFootAndGround,
} from '../../boxing/ik'
import { applyBoxerPose, applyKnockdownFallPose } from '../../boxing/animations'
import {
  CAMERA_OPTIONS,
  CameraMode,
  DirectorBot,
  ENV_ORDER,
  ENV_PRESETS,
  EnvPresetKey,
} from '../../boxing/directorBot'

const CANVAS_Y = 0.25
const FLOOR_SURFACE_Y = CANVAS_Y + 0.02
const ARENA_RADIUS = 4.5
const RING_WALK_LIMIT = 3.1

const IDB_DB_NAME = 'wrc_mixamo_arena_db_v1'
const IDB_STORE_NAME = 'fbx_characters'

type StanceFoot = 'left' | 'right' | 'none'
type StrikeLimb = 'leftFist' | 'rightFist' | 'leftFoot' | 'rightFoot'

interface Vec3 {
  x: number
  y: number
  z: number
}

interface PoseData {
  hipPos: Vec3
  hips: Vec3
  lowerSpine: Vec3
  chest: Vec3
  neck: Vec3
  leftShoulder: Vec3
  leftElbowX: number
  rightShoulder: Vec3
  rightElbowX: number
  leftHip: Vec3
  leftKneeX: number
  leftAnkleX: number
  rightHip: Vec3
  rightKneeX: number
  rightAnkleX: number
}

interface SavedKeyframe {
  u: number
  stanceFoot: StanceFoot
  pose: PoseData
}

export interface SavedAnimationClip {
  moveName: string
  category?: string
  tags?: string[]
  durationSec: number
  impactU: number
  strikeLimb: StrikeLimb
  targetDistanceM?: number
  dummyDown?: boolean
  keyframes: SavedKeyframe[]
}

interface StoredCharacterRecord {
  id: string
  name: string
  fileName: string
  heightM: number
  savedAt: number
  buffer: ArrayBuffer
}

interface SavedCharacterMeta {
  id: string
  name: string
  fileName: string
  heightM: number
  savedAt: number
}

interface LoadedCharacterRuntime extends SavedCharacterMeta {
  object: THREE.Object3D
}

interface FighterRuntime {
  name: string
  rig: BoxerRig
  customChar: LoadedCharacterRuntime | null
  pin: FootPinState
  hp: number
  maxHp: number
  stamina: number
  posX: number
  posZ: number
  facingYaw: number
  animState: AnimState
  activeSavedMove: SavedAnimationClip | null
  moveElapsed: number
  hasDealtImpact: boolean
  knockedDown: boolean
  koProgress: number
  aiCooldown: number
}

const round3 = (n: number) => Math.round(n * 1000) / 1000

function openCharacterDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB unavailable'))
      return
    }
    const req = window.indexedDB.open(IDB_DB_NAME, 1)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
        db.createObjectStore(IDB_STORE_NAME, { keyPath: 'id' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function idbPutCharacter(record: StoredCharacterRecord): Promise<void> {
  const db = await openCharacterDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE_NAME, 'readwrite')
    tx.objectStore(IDB_STORE_NAME).put(record)
    tx.oncomplete = () => {
      db.close()
      resolve()
    }
    tx.onerror = () => {
      db.close()
      reject(tx.error)
    }
  })
}

async function idbGetAllCharacters(): Promise<StoredCharacterRecord[]> {
  const db = await openCharacterDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE_NAME, 'readonly')
    const req = tx.objectStore(IDB_STORE_NAME).getAll()
    req.onsuccess = () => {
      const rows = Array.isArray(req.result) ? (req.result as StoredCharacterRecord[]) : []
      rows.sort((a, b) => b.savedAt - a.savedAt)
      db.close()
      resolve(rows)
    }
    req.onerror = () => {
      db.close()
      reject(req.error)
    }
  })
}

async function idbDeleteCharacter(id: string): Promise<void> {
  const db = await openCharacterDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE_NAME, 'readwrite')
    tx.objectStore(IDB_STORE_NAME).delete(id)
    tx.oncomplete = () => {
      db.close()
      resolve()
    }
    tx.onerror = () => {
      db.close()
      reject(tx.error)
    }
  })
}

function normalizeClip(raw: unknown, fallbackName = 'saved_move'): SavedAnimationClip | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  const keyframes = Array.isArray(obj.keyframes) ? (obj.keyframes as SavedKeyframe[]) : []
  const moveName =
    typeof obj.moveName === 'string' && obj.moveName.trim()
      ? obj.moveName.trim()
      : fallbackName

  const strikeLimb: StrikeLimb =
    obj.strikeLimb === 'leftFist' ||
    obj.strikeLimb === 'rightFist' ||
    obj.strikeLimb === 'leftFoot' ||
    obj.strikeLimb === 'rightFoot'
      ? obj.strikeLimb
      : 'leftFist'

  return {
    moveName,
    category: typeof obj.category === 'string' ? obj.category : 'strike',
    tags: Array.isArray(obj.tags) ? (obj.tags as string[]) : [],
    durationSec: Number(obj.durationSec) > 0 ? Number(obj.durationSec) : 0.8,
    impactU:
      typeof obj.impactU === 'number' && !Number.isNaN(obj.impactU)
        ? Math.max(0, Math.min(1, obj.impactU))
        : 0.5,
    strikeLimb,
    targetDistanceM:
      typeof obj.targetDistanceM === 'number' ? obj.targetDistanceM : 1.2,
    dummyDown: Boolean(obj.dummyDown),
    keyframes,
  }
}

function applyPoseDataToRig(rig: BoxerRig, p: PoseData) {
  rig.hips.position.set(p.hipPos.x, p.hipPos.y, p.hipPos.z)
  rig.hips.rotation.set(p.hips.x, p.hips.y, p.hips.z)
  rig.lowerSpine.rotation.set(p.lowerSpine.x, p.lowerSpine.y, p.lowerSpine.z)
  rig.chest.rotation.set(p.chest.x, p.chest.y, p.chest.z)
  rig.neck.rotation.set(p.neck.x, p.neck.y, p.neck.z)

  rig.leftClavicle.rotation.set(0, 0, 0)
  rig.rightClavicle.rotation.set(0, 0, 0)
  rig.leftWrist.rotation.set(0, 0, 0)
  rig.rightWrist.rotation.set(0, 0, 0)

  rig.leftShoulder.rotation.set(p.leftShoulder.x, p.leftShoulder.y, p.leftShoulder.z)
  rig.leftElbow.rotation.set(p.leftElbowX, 0, 0)
  rig.rightShoulder.rotation.set(p.rightShoulder.x, p.rightShoulder.y, p.rightShoulder.z)
  rig.rightElbow.rotation.set(p.rightElbowX, 0, 0)

  rig.leftHip.rotation.set(p.leftHip.x, p.leftHip.y, p.leftHip.z)
  rig.leftKnee.rotation.set(p.leftKneeX, 0, 0)
  rig.leftAnkle.rotation.set(p.leftAnkleX, 0, 0)

  rig.rightHip.rotation.set(p.rightHip.x, p.rightHip.y, p.rightHip.z)
  rig.rightKnee.rotation.set(p.rightKneeX, 0, 0)
  rig.rightAnkle.rotation.set(p.rightAnkleX, 0, 0)
}

function lerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return {
    x: THREE.MathUtils.lerp(a.x, b.x, t),
    y: THREE.MathUtils.lerp(a.y, b.y, t),
    z: THREE.MathUtils.lerp(a.z, b.z, t),
  }
}

const _ea = new THREE.Euler()
const _eb = new THREE.Euler()
const _qa = new THREE.Quaternion()
const _qb = new THREE.Quaternion()

function slerpEulerVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  _ea.set(a.x, a.y, a.z, 'XYZ')
  _eb.set(b.x, b.y, b.z, 'XYZ')
  _qa.setFromEuler(_ea)
  _qb.setFromEuler(_eb)
  _qa.slerp(_qb, t)
  _ea.setFromQuaternion(_qa, 'XYZ')
  return { x: _ea.x, y: _ea.y, z: _ea.z }
}

function sampleSavedAnimation(
  clip: SavedAnimationClip,
  u: number
): { pose: PoseData; stanceFoot: StanceFoot } {
  const kfs = Array.isArray(clip.keyframes) ? clip.keyframes : []
  const sorted = [...kfs].sort((a, b) => a.u - b.u)
  if (sorted.length === 0) {
    return {
      stanceFoot: 'left',
      pose: {
        hipPos: { x: 0, y: 0.94, z: 0 },
        hips: { x: 0, y: 0, z: 0 },
        lowerSpine: { x: 0, y: 0, z: 0 },
        chest: { x: 0, y: 0, z: 0 },
        neck: { x: 0, y: 0, z: 0 },
        leftShoulder: { x: -0.9, y: 0, z: 0.1 },
        leftElbowX: -1.5,
        rightShoulder: { x: -0.9, y: 0, z: -0.1 },
        rightElbowX: -1.5,
        leftHip: { x: -0.25, y: 0, z: -0.08 },
        leftKneeX: 0.35,
        leftAnkleX: -0.1,
        rightHip: { x: 0.25, y: 0, z: 0.08 },
        rightKneeX: 0.35,
        rightAnkleX: -0.1,
      },
    }
  }

  if (u <= sorted[0].u) {
    return { pose: sorted[0].pose, stanceFoot: sorted[0].stanceFoot }
  }
  if (u >= sorted[sorted.length - 1].u) {
    const last = sorted[sorted.length - 1]
    return { pose: last.pose, stanceFoot: last.stanceFoot }
  }

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i]
    const b = sorted[i + 1]
    if (u >= a.u && u <= b.u) {
      const span = Math.max(0.0001, b.u - a.u)
      const rawT = (u - a.u) / span
      const t = rawT * rawT * (3 - 2 * rawT)
      return {
        stanceFoot: rawT < 0.5 ? a.stanceFoot : b.stanceFoot,
        pose: {
          hipPos: lerpVec3(a.pose.hipPos, b.pose.hipPos, t),
          hips: slerpEulerVec3(a.pose.hips, b.pose.hips, t),
          lowerSpine: slerpEulerVec3(a.pose.lowerSpine, b.pose.lowerSpine, t),
          chest: slerpEulerVec3(a.pose.chest, b.pose.chest, t),
          neck: slerpEulerVec3(a.pose.neck, b.pose.neck, t),
          leftShoulder: slerpEulerVec3(a.pose.leftShoulder, b.pose.leftShoulder, t),
          leftElbowX: THREE.MathUtils.lerp(a.pose.leftElbowX, b.pose.leftElbowX, t),
          rightShoulder: slerpEulerVec3(a.pose.rightShoulder, b.pose.rightShoulder, t),
          rightElbowX: THREE.MathUtils.lerp(a.pose.rightElbowX, b.pose.rightElbowX, t),
          leftHip: slerpEulerVec3(a.pose.leftHip, b.pose.leftHip, t),
          leftKneeX: THREE.MathUtils.lerp(a.pose.leftKneeX, b.pose.leftKneeX, t),
          leftAnkleX: THREE.MathUtils.lerp(a.pose.leftAnkleX, b.pose.leftAnkleX, t),
          rightHip: slerpEulerVec3(a.pose.rightHip, b.pose.rightHip, t),
          rightKneeX: THREE.MathUtils.lerp(a.pose.rightKneeX, b.pose.rightKneeX, t),
          rightAnkleX: THREE.MathUtils.lerp(a.pose.rightAnkleX, b.pose.rightAnkleX, t),
        },
      }
    }
  }

  return { pose: sorted[0].pose, stanceFoot: sorted[0].stanceFoot }
}

function buildCharacterRuntimeFromBuffer(
  buffer: ArrayBuffer,
  meta: SavedCharacterMeta,
  targetHeightM = 1.78
): LoadedCharacterRuntime {
  const object = new FBXLoader().parse(buffer.slice(0), '')
  object.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const m = child as THREE.Mesh
      m.castShadow = true
      m.receiveShadow = true
    }
  })

  object.position.set(0, 0, 0)
  object.rotation.set(0, 0, 0)
  object.scale.setScalar(1)
  object.updateMatrixWorld(true)

  const box = new THREE.Box3().setFromObject(object)
  const height = Math.max(0.2, box.max.y - box.min.y)
  object.scale.setScalar(targetHeightM / height)
  object.updateMatrixWorld(true)

  const scaledBox = new THREE.Box3().setFromObject(object)
  object.position.y = -scaledBox.min.y

  return {
    ...meta,
    heightM: round3(height),
    object,
  }
}

function getLimbWorldPos(fighter: FighterRuntime, limb: StrikeLimb): THREE.Vector3 {
  fighter.rig.root.updateMatrixWorld(true)
  const out = new THREE.Vector3()
  if (limb === 'leftFist') fighter.rig.leftWrist.getWorldPosition(out)
  else if (limb === 'rightFist') fighter.rig.rightWrist.getWorldPosition(out)
  else if (limb === 'leftFoot') fighter.rig.leftAnkle.getWorldPosition(out)
  else fighter.rig.rightAnkle.getWorldPosition(out)
  return out
}

function getTorsoCenterWorld(fighter: FighterRuntime): THREE.Vector3 {
  fighter.rig.root.updateMatrixWorld(true)
  const out = new THREE.Vector3()
  fighter.rig.chest.getWorldPosition(out)
  return out
}

export default function SavedAnimationsFightPage() {
  const mountRef = useRef<HTMLDivElement>(null)
  const charInputRef = useRef<HTMLInputElement>(null)
  const jsonInputRef = useRef<HTMLInputElement>(null)

  const [lobbyOpen, setLobbyOpen] = useState(true)
  const [playing, setPlaying] = useState(false)
  const [envKey, setEnvKey] = useState<EnvPresetKey>('underground')
  const [cameraMode, setCameraMode] = useState<CameraMode>('auto')
  const [statusBanner, setStatusBanner] = useState(
    'Restoring saved characters & animations...'
  )

  const [savedMetas, setSavedMetas] = useState<SavedCharacterMeta[]>([])
  const [loadedCharacters, setLoadedCharacters] = useState<Record<string, LoadedCharacterRuntime>>({})
  const [leftCharId, setLeftCharId] = useState<string>('')
  const [rightCharId, setRightCharId] = useState<string>('')

  const [savedAnimations, setSavedAnimations] = useState<SavedAnimationClip[]>([])
  const [enabledMoveNames, setEnabledMoveNames] = useState<string[]>([])

  const [hudState, setHudState] = useState({
    leftName: 'Left Fighter',
    leftHp: 100,
    leftMaxHp: 100,
    leftStamina: 100,
    leftAction: 'idle_guard',
    rightName: 'Right Fighter',
    rightHp: 100,
    rightMaxHp: 100,
    rightStamina: 100,
    rightAction: 'idle_guard',
    winner: null as string | null,
    roundSec: 0,
  })

  const lobbyOpenRef = useRef(lobbyOpen)
  lobbyOpenRef.current = lobbyOpen
  const playingRef = useRef(playing)
  playingRef.current = playing
  const envRef = useRef(envKey)
  envRef.current = envKey
  const camModeRef = useRef(cameraMode)
  camModeRef.current = cameraMode

  const savedAnimationsRef = useRef(savedAnimations)
  savedAnimationsRef.current = savedAnimations
  const enabledMoveNamesRef = useRef(enabledMoveNames)
  enabledMoveNamesRef.current = enabledMoveNames

  const fightersRef = useRef<{ left: FighterRuntime; right: FighterRuntime } | null>(null)
  const winnerRef = useRef<string | null>(null)
  const roundSecRef = useRef(0)

  const activeLeftChar = leftCharId ? loadedCharacters[leftCharId] ?? null : null
  const activeRightChar = rightCharId ? loadedCharacters[rightCharId] ?? null : null
  const readyCharacterList = Object.values(loadedCharacters)

  const attachCharacterToSide = (
    side: 'left' | 'right',
    entry: LoadedCharacterRuntime | null
  ) => {
    const pair = fightersRef.current
    if (!pair) return
    const f = pair[side]

    if (f.customChar && f.customChar.object.parent) {
      f.customChar.object.parent.remove(f.customChar.object)
    }

    f.customChar = entry
    if (entry) {
      f.name = entry.name
      f.rig.root.visible = true
      f.rig.root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) obj.visible = false
      })
      f.rig.root.add(entry.object)
      entry.object.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) obj.visible = true
      })
    } else {
      f.rig.root.visible = false
    }
  }

  // Restore saved characters from IndexedDB and saved moves from /api/animations on mount
  useEffect(() => {
    let active = true

    ;(async () => {
      try {
        const records = await idbGetAllCharacters()
        if (!active) return

        const metas: SavedCharacterMeta[] = []
        const runtimeMap: Record<string, LoadedCharacterRuntime> = {}

        for (const rec of records) {
          const meta: SavedCharacterMeta = {
            id: rec.id,
            name: rec.name,
            fileName: rec.fileName,
            heightM: rec.heightM,
            savedAt: rec.savedAt,
          }
          metas.push(meta)
          try {
            runtimeMap[rec.id] = buildCharacterRuntimeFromBuffer(rec.buffer, meta, 1.78)
          } catch (err) {
            console.error(`Failed to reconstruct cached character ${rec.name}:`, err)
          }
        }

        setSavedMetas(metas)
        setLoadedCharacters(runtimeMap)

        const readyList = Object.values(runtimeMap)
        if (readyList.length >= 1) {
          setLeftCharId(readyList[0].id)
          attachCharacterToSide('left', readyList[0])
        }
        if (readyList.length >= 2) {
          setRightCharId(readyList[1].id)
          attachCharacterToSide('right', readyList[1])
        }

        setStatusBanner(
          readyList.length > 0
            ? `Restored ${readyList.length} saved character(s) from storage.`
            : 'Upload characters, load saved animation JSONs, pair two fighters, and launch.'
        )
      } catch {
        if (active) {
          setStatusBanner('Upload characters, load saved animation JSONs, pair two fighters, and launch.')
        }
      }
    })()

    fetch('/api/animations')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return
        const rawList: unknown[] = Array.isArray(data)
          ? data
          : Array.isArray(data?.animations)
            ? data.animations
            : []
        const normalized = rawList
          .map((item, i) => normalizeClip(item, `saved_move_${i + 1}`))
          .filter((item): item is SavedAnimationClip => Boolean(item))

        if (normalized.length > 0) {
          setSavedAnimations((prev) => {
            const map = new Map<string, SavedAnimationClip>()
            for (const m of prev) map.set(m.moveName, m)
            for (const m of normalized) map.set(m.moveName, m)
            const merged = Array.from(map.values())
            setEnabledMoveNames((en) =>
              Array.from(new Set([...en, ...merged.map((x) => x.moveName)]))
            )
            return merged
          })
        }
      })
      .catch(() => {})

    return () => {
      active = false
    }
  }, [])

  const handleCharacterUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (!files.length) return

    setStatusBanner(`Uploading & saving ${files.length} character .FBX file(s)...`)
    const newlyLoaded: LoadedCharacterRuntime[] = []

    for (const file of files) {
      try {
        const buffer = await file.arrayBuffer()
        const cleanName =
          file.name.replace(/\.fbx$/i, '').replace(/[_-]+/g, ' ').trim() || 'Uploaded Fighter'
        const id = `char_${file.name.toLowerCase()}`
        const meta: SavedCharacterMeta = {
          id,
          name: cleanName,
          fileName: file.name,
          heightM: 1.78,
          savedAt: Date.now(),
        }
        const runtime = buildCharacterRuntimeFromBuffer(buffer, meta, 1.78)
        newlyLoaded.push(runtime)

        await idbPutCharacter({
          ...meta,
          heightM: runtime.heightM,
          buffer,
        })
      } catch (err) {
        console.error(err)
      }
    }

    if (!newlyLoaded.length) {
      setStatusBanner('Could not parse uploaded .FBX character files.')
      return
    }

    setLoadedCharacters((prev) => {
      const next = { ...prev }
      for (const item of newlyLoaded) next[item.id] = item
      return next
    })

    setSavedMetas((prev) => {
      let merged = [...prev]
      for (const item of newlyLoaded) {
        const meta: SavedCharacterMeta = {
          id: item.id,
          name: item.name,
          fileName: item.fileName,
          heightM: item.heightM,
          savedAt: item.savedAt,
        }
        merged = [meta, ...merged.filter((m) => m.id !== meta.id)]
      }
      return merged
    })

    let nextLeft = leftCharId
    let nextRight = rightCharId
    for (const item of newlyLoaded) {
      if (!nextLeft || !loadedCharacters[nextLeft]) {
        nextLeft = item.id
        setLeftCharId(item.id)
        attachCharacterToSide('left', item)
      } else if ((!nextRight || !loadedCharacters[nextRight]) && item.id !== nextLeft) {
        nextRight = item.id
        setRightCharId(item.id)
        attachCharacterToSide('right', item)
      }
    }

    setStatusBanner(`Saved ${newlyLoaded.length} character(s) to IndexedDB.`)
  }

  const assignCharacterToCorner = (side: 'left' | 'right', id: string) => {
    const found = loadedCharacters[id] ?? null
    if (!found) {
      setStatusBanner('Character mesh is still loading or missing.')
      return
    }
    if (side === 'left') {
      setLeftCharId(id)
      attachCharacterToSide('left', found)
    } else {
      setRightCharId(id)
      attachCharacterToSide('right', found)
    }
  }

  const handleDeleteSavedCharacter = async (id: string) => {
    try {
      await idbDeleteCharacter(id)
    } catch {
      // Ignore delete error
    }
    setSavedMetas((prev) => prev.filter((m) => m.id !== id))
    setLoadedCharacters((prev) => {
      const copy = { ...prev }
      delete copy[id]
      return copy
    })
    if (leftCharId === id) {
      setLeftCharId('')
      attachCharacterToSide('left', null)
    }
    if (rightCharId === id) {
      setRightCharId('')
      attachCharacterToSide('right', null)
    }
  }

  const handleAnimationJsonUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (!files.length) return

    const imported: SavedAnimationClip[] = []
    for (const file of files) {
      try {
        const text = await file.text()
        const parsed = JSON.parse(text) as unknown
        const fallback = file.name.replace(/\.json$/i, '')

        if (Array.isArray(parsed)) {
          parsed.forEach((item, idx) => {
            const norm = normalizeClip(item, `${fallback}_${idx + 1}`)
            if (norm) imported.push(norm)
          })
        } else if (parsed && typeof parsed === 'object') {
          const rec = parsed as Record<string, unknown>
          if (Array.isArray(rec.animations)) {
            rec.animations.forEach((item, idx) => {
              const norm = normalizeClip(item, `${fallback}_${idx + 1}`)
              if (norm) imported.push(norm)
            })
          } else {
            const norm = normalizeClip(rec, fallback)
            if (norm) imported.push(norm)
          }
        }
      } catch (err) {
        console.error(`Failed to parse JSON ${file.name}:`, err)
      }
    }

    if (imported.length > 0) {
      setSavedAnimations((prev) => {
        const map = new Map<string, SavedAnimationClip>()
        for (const m of prev) map.set(m.moveName, m)
        for (const m of imported) map.set(m.moveName, m)
        const merged = Array.from(map.values())
        setEnabledMoveNames((en) =>
          Array.from(new Set([...en, ...imported.map((x) => x.moveName)]))
        )
        return merged
      })
      setStatusBanner(
        `Loaded ${imported.length} saved animation(s): ${imported.map((m) => m.moveName).join(', ')}`
      )
    } else {
      setStatusBanner('No valid saved animation JSON found.')
    }
  }

  const triggerSavedMoveOnFighter = (side: 'left' | 'right', moveName: string) => {
    const pair = fightersRef.current
    if (!pair || winnerRef.current) return
    const actor = side === 'left' ? pair.left : pair.right
    if (!actor.customChar || actor.knockedDown) return
    const mv = savedAnimationsRef.current.find((m) => m.moveName === moveName)
    if (!mv) return

    actor.activeSavedMove = mv
    actor.moveElapsed = 0
    actor.hasDealtImpact = false
    actor.stamina = Math.max(0, actor.stamina - 10)
  }

  const resetMatchState = () => {
    const pair = fightersRef.current
    if (!pair) return
    winnerRef.current = null
    roundSecRef.current = 0

    const resetOne = (f: FighterRuntime, x: number, yaw: number) => {
      f.hp = f.maxHp
      f.stamina = 100
      f.posX = x
      f.posZ = 0
      f.facingYaw = yaw
      f.animState = 'idle_guard'
      f.activeSavedMove = null
      f.moveElapsed = 0
      f.hasDealtImpact = false
      f.knockedDown = false
      f.koProgress = 0
      f.aiCooldown = 0.5
      f.pin.worldPos.set(x, FLOOR_SURFACE_Y, 0)
      f.pin.hasLockedFoot = false
    }

    resetOne(pair.left, -0.85, Math.PI * 0.5)
    resetOne(pair.right, 0.85, -Math.PI * 0.5)
  }

  const launchFight = () => {
    if (!activeLeftChar || !activeRightChar) {
      setStatusBanner('Select a saved character for BOTH Left and Right corners to fight.')
      return
    }
    attachCharacterToSide('left', activeLeftChar)
    attachCharacterToSide('right', activeRightChar)
    resetMatchState()
    setLobbyOpen(false)
    setPlaying(true)
    setStatusBanner(`${activeLeftChar.name} vs ${activeRightChar.name}`)
  }

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return

    let cancelled = false
    let raf = 0
    mount.innerHTML = ''

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    })
    renderer.setSize(window.innerWidth, window.innerHeight)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.domElement.style.display = 'block'
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    mount.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(
      38,
      window.innerWidth / window.innerHeight,
      0.1,
      200
    )
    camera.position.set(0, 1.9, 3.6)
    scene.add(camera)

    const director = new DirectorBot({
      scene,
      camera,
      renderer,
      canvasY: CANVAS_Y,
      arenaRadius: ARENA_RADIUS,
      initialEnv: envRef.current,
    })

    const archA = PARTICIPANTS[0].archetype
    const archB = (PARTICIPANTS[1] ?? PARTICIPANTS[0]).archetype
    const rigA = buildBoxer(scene, archA)
    const rigB = buildBoxer(scene, archB)
    rigA.root.visible = false
    rigB.root.visible = false

    const leftFighter: FighterRuntime = {
      name: 'Left Fighter',
      rig: rigA,
      customChar: null,
      pin: createFootPinState(FLOOR_SURFACE_Y, -0.85, 0, Math.PI * 0.5),
      hp: 100,
      maxHp: 100,
      stamina: 100,
      posX: -0.85,
      posZ: 0,
      facingYaw: Math.PI * 0.5,
      animState: 'idle_guard',
      activeSavedMove: null,
      moveElapsed: 0,
      hasDealtImpact: false,
      knockedDown: false,
      koProgress: 0,
      aiCooldown: 0.6,
    }

    const rightFighter: FighterRuntime = {
      name: 'Right Fighter',
      rig: rigB,
      customChar: null,
      pin: createFootPinState(FLOOR_SURFACE_Y, 0.85, 0, -Math.PI * 0.5),
      hp: 100,
      maxHp: 100,
      stamina: 100,
      posX: 0.85,
      posZ: 0,
      facingYaw: -Math.PI * 0.5,
      animState: 'idle_guard',
      activeSavedMove: null,
      moveElapsed: 0,
      hasDealtImpact: false,
      knockedDown: false,
      koProgress: 0,
      aiCooldown: 0.8,
    }

    fightersRef.current = { left: leftFighter, right: rightFighter }

    let appliedEnv = envRef.current
    let simTime = 0
    let lastFrame = performance.now()
    let lastUiSync = 0

    const pickSavedMove = (actor: FighterRuntime) => {
      const pool = savedAnimationsRef.current.filter((m) =>
        enabledMoveNamesRef.current.includes(m.moveName)
      )
      if (!pool.length) return
      const chosen = pool[Math.floor(Math.random() * pool.length)]
      actor.activeSavedMove = chosen
      actor.moveElapsed = 0
      actor.hasDealtImpact = false
      actor.stamina = Math.max(0, actor.stamina - 10)
    }

    const stepFighter = (actor: FighterRuntime, opponent: FighterRuntime, dt: number) => {
      if (!actor.customChar) return
      actor.stamina = Math.min(100, actor.stamina + dt * 14)

      if (actor.knockedDown) {
        actor.koProgress = Math.min(1, actor.koProgress + dt * 1.4)
        applyKnockdownFallPose(actor.rig, actor.koProgress)
        actor.rig.root.position.set(actor.posX, FLOOR_SURFACE_Y, actor.posZ)
        actor.rig.root.rotation.set(0, actor.facingYaw, 0)
        enforceFloorContact(actor.rig, FLOOR_SURFACE_Y, true)
        return
      }

      const dx = opponent.posX - actor.posX
      const dz = opponent.posZ - actor.posZ
      const dist = Math.hypot(dx, dz)
      actor.facingYaw = Math.atan2(dx, dz)

      let stanceFoot: StanceFoot = 'left'

      if (actor.activeSavedMove) {
        actor.moveElapsed += dt
        const mv = actor.activeSavedMove
        const u = Math.min(1, actor.moveElapsed / Math.max(0.15, mv.durationSec))
        const sampled = sampleSavedAnimation(mv, u)
        stanceFoot = sampled.stanceFoot
        applyPoseDataToRig(actor.rig, sampled.pose)

        if (u > 0.1 && u < 0.75 && dist > 0.78) {
          const stepSpeed = 1.6 * dt
          actor.posX = THREE.MathUtils.clamp(
            actor.posX + (dx / Math.max(0.01, dist)) * stepSpeed,
            -RING_WALK_LIMIT,
            RING_WALK_LIMIT
          )
          actor.posZ = THREE.MathUtils.clamp(
            actor.posZ + (dz / Math.max(0.01, dist)) * stepSpeed,
            -RING_WALK_LIMIT,
            RING_WALK_LIMIT
          )
        }

        if (!actor.hasDealtImpact && u >= mv.impactU && !winnerRef.current) {
          actor.hasDealtImpact = true
          const limbW = getLimbWorldPos(actor, mv.strikeLimb)
          const torsoW = getTorsoCenterWorld(opponent)
          if (limbW.distanceTo(torsoW) <= 1.35 || dist <= 1.4) {
            const isHeavy =
              mv.tags?.includes('heavy') || mv.tags?.includes('power') || mv.category === 'elbow'
            const dmg = isHeavy ? 20 : 14
            opponent.hp = Math.max(0, opponent.hp - dmg)
            director.onImpact({
              pos: torsoW,
              dir: new THREE.Vector3(dx, 0.25, dz).normalize(),
              severity: isHeavy ? 'heavy' : 'light',
            })
            if (opponent.hp <= 0 && !opponent.knockedDown) {
              opponent.knockedDown = true
              opponent.koProgress = 0
              winnerRef.current = actor.name
              director.onMatSlam(new THREE.Vector3(opponent.posX, FLOOR_SURFACE_Y, opponent.posZ))
              setStatusBanner(`${actor.name} wins by KO!`)
            }
          }
        }

        if (u >= 1) {
          actor.activeSavedMove = null
          actor.moveElapsed = 0
          actor.aiCooldown = 0.4 + Math.random() * 0.45
        }
      } else if (!winnerRef.current) {
        actor.aiCooldown -= dt
        if (dist > 1.05) {
          actor.animState = 'walk_natural'
          const walkSpeed = 1.25 * dt
          actor.posX = THREE.MathUtils.clamp(
            actor.posX + (dx / Math.max(0.01, dist)) * walkSpeed,
            -RING_WALK_LIMIT,
            RING_WALK_LIMIT
          )
          actor.posZ = THREE.MathUtils.clamp(
            actor.posZ + (dz / Math.max(0.01, dist)) * walkSpeed,
            -RING_WALK_LIMIT,
            RING_WALK_LIMIT
          )
          stanceFoot = applyBoxerPose(actor.rig, simTime, 'walk_natural', 0.35)
        } else {
          actor.animState = 'idle_guard'
          stanceFoot = applyBoxerPose(actor.rig, simTime, 'idle_guard', 0.35)
          if (actor.aiCooldown <= 0) {
            pickSavedMove(actor)
          }
        }
      } else {
        stanceFoot = applyBoxerPose(actor.rig, simTime, 'idle_guard', 0.3)
      }

      actor.pin.worldPos.set(actor.posX, FLOOR_SURFACE_Y, actor.posZ)
      pinStanceFootAndGround(
        actor.rig,
        stanceFoot,
        actor.pin,
        FLOOR_SURFACE_Y,
        RING_WALK_LIMIT,
        actor.facingYaw,
        0.55
      )
    }

    const animate = (now: number) => {
      if (cancelled) return
      raf = requestAnimationFrame(animate)

      const rawDt = Math.min((now - lastFrame) / 1000, 0.05)
      lastFrame = now

      if (envRef.current !== appliedEnv) {
        appliedEnv = envRef.current
        director.setEnvironment(appliedEnv)
      }

      if (!lobbyOpenRef.current && playingRef.current) {
        simTime += rawDt
        if (!winnerRef.current) {
          roundSecRef.current += rawDt
        }
        stepFighter(leftFighter, rightFighter, rawDt)
        stepFighter(rightFighter, leftFighter, rawDt)
      }

      director.update(rawDt, simTime, {
        fighterA: leftFighter.rig,
        fighterB: rightFighter.rig,
        cameraMode: camModeRef.current,
        isDefenderDown: leftFighter.knockedDown || rightFighter.knockedDown,
        cutIndex: 0,
      })

      renderer.render(scene, camera)

      if (now - lastUiSync > 90) {
        lastUiSync = now
        setHudState({
          leftName: leftFighter.name,
          leftHp: leftFighter.hp,
          leftMaxHp: leftFighter.maxHp,
          leftStamina: leftFighter.stamina,
          leftAction: leftFighter.activeSavedMove
            ? leftFighter.activeSavedMove.moveName
            : leftFighter.animState,
          rightName: rightFighter.name,
          rightHp: rightFighter.hp,
          rightMaxHp: rightFighter.maxHp,
          rightStamina: rightFighter.stamina,
          rightAction: rightFighter.activeSavedMove
            ? rightFighter.activeSavedMove.moveName
            : rightFighter.animState,
          winner: winnerRef.current,
          roundSec: roundSecRef.current,
        })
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
      window.removeEventListener('resize', onResize)
      director.dispose()
      renderer.dispose()
      mount.innerHTML = ''
    }
  }, [])

  const toggleMove = (moveName: string) => {
    setEnabledMoveNames((prev) =>
      prev.includes(moveName) ? prev.filter((m) => m !== moveName) : [...prev, moveName]
    )
  }

  const canLaunch = Boolean(activeLeftChar && activeRightChar)

  return (
    <div className="fixed inset-0 z-[9999] w-screen h-[100dvh] bg-black overflow-hidden font-sans select-none text-white">
      <div ref={mountRef} className="w-full h-full" />

      <input
        ref={charInputRef}
        type="file"
        accept=".fbx"
        multiple
        onChange={handleCharacterUpload}
        className="hidden"
      />
      <input
        ref={jsonInputRef}
        type="file"
        accept=".json"
        multiple
        onChange={handleAnimationJsonUpload}
        className="hidden"
      />

      {/* DEFAULT ENTRY LOBBY */}
      {lobbyOpen && (
        <div className="absolute inset-0 z-30 bg-slate-950/95 p-4 md:p-6 flex flex-col gap-4 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/15 shrink-0">
            <div>
              <div className="text-xs font-black tracking-[0.22em] text-amber-400 uppercase">
                SAVED ANIMATIONS FIGHT LAB
              </div>
              <div className="text-xs text-slate-300 mt-0.5">{statusBanner}</div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => charInputRef.current?.click()}
                className="px-4 py-2 rounded-lg text-xs font-black bg-amber-500 hover:bg-amber-400 text-black uppercase tracking-wider"
              >
                + Upload Characters (.FBX)
              </button>
              <button
                onClick={() => jsonInputRef.current?.click()}
                className="px-4 py-2 rounded-lg text-xs font-black bg-sky-500 hover:bg-sky-400 text-black uppercase tracking-wider"
              >
                + Load Saved Moves (.JSON)
              </button>
              <button
                onClick={launchFight}
                disabled={!canLaunch}
                className="px-5 py-2 rounded-lg text-xs font-black bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 text-black uppercase tracking-wider"
              >
                Launch Fight
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[1.1fr_1fr_1.1fr] gap-4 flex-1 min-h-0">
            {/* Column 1: Characters (Persisted in IndexedDB) */}
            <div className="bg-slate-900/80 border border-white/15 rounded-xl p-4 flex flex-col gap-3 min-h-0">
              <div className="flex items-center justify-between shrink-0">
                <span className="text-xs font-black uppercase tracking-wider text-amber-400">
                  1. Characters ({readyCharacterList.length} Ready)
                </span>
                <button
                  onClick={() => charInputRef.current?.click()}
                  className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 text-[11px] font-bold"
                >
                  + Add .FBX
                </button>
              </div>

              {savedMetas.length === 0 ? (
                <div
                  onClick={() => charInputRef.current?.click()}
                  className="flex-1 border-2 border-dashed border-amber-400/40 hover:border-amber-400 rounded-xl flex flex-col items-center justify-center p-6 text-center cursor-pointer bg-black/30"
                >
                  <div className="text-sm font-black text-amber-300 uppercase">
                    Upload Character .FBX Files
                  </div>
                  <div className="text-xs text-slate-400 mt-1">
                    Uploaded characters are saved in IndexedDB and stay selectable across refreshes.
                  </div>
                </div>
              ) : (
                <div className="space-y-2 overflow-y-auto pr-1 flex-1 min-h-0">
                  {savedMetas.map((m) => {
                    const loaded = loadedCharacters[m.id]
                    const isLeft = leftCharId === m.id && Boolean(loaded)
                    const isRight = rightCharId === m.id && Boolean(loaded)

                    return (
                      <div
                        key={m.id}
                        className={`rounded-xl border p-3 flex items-center justify-between gap-2 ${
                          isLeft
                            ? 'bg-sky-950/40 border-sky-400'
                            : isRight
                              ? 'bg-orange-950/40 border-orange-400'
                              : 'bg-black/45 border-white/10'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                loaded ? 'bg-emerald-400' : 'bg-slate-600'
                              }`}
                            />
                            <span className="text-sm font-black text-white truncate">{m.name}</span>
                          </div>
                          <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                            {m.heightM}m{!loaded ? ' · Loading from cache...' : ''}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            disabled={!loaded}
                            onClick={() => assignCharacterToCorner('left', m.id)}
                            className={`px-2.5 py-1 rounded text-[11px] font-black border disabled:opacity-40 ${
                              isLeft
                                ? 'bg-sky-500 text-black border-sky-300'
                                : 'bg-sky-500/20 text-sky-300 border-sky-400/40'
                            }`}
                          >
                            Left
                          </button>
                          <button
                            disabled={!loaded}
                            onClick={() => assignCharacterToCorner('right', m.id)}
                            className={`px-2.5 py-1 rounded text-[11px] font-black border disabled:opacity-40 ${
                              isRight
                                ? 'bg-orange-500 text-black border-orange-300'
                                : 'bg-orange-500/20 text-orange-300 border-orange-400/40'
                            }`}
                          >
                            Right
                          </button>
                          <button
                            onClick={() => handleDeleteSavedCharacter(m.id)}
                            className="px-1.5 py-1 text-slate-500 hover:text-red-400 text-xs font-bold"
                          >
                            ×
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Column 2: Pair & Launch */}
            <div className="bg-slate-900/80 border border-amber-400/35 rounded-xl p-4 flex flex-col justify-between gap-4 min-h-0">
              <div>
                <div className="text-xs font-black uppercase tracking-wider text-amber-400 mb-3">
                  2. Matchup Pair
                </div>
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                  <div className="bg-sky-950/35 border border-sky-400/40 rounded-xl p-3 text-center">
                    <div className="text-[10px] font-black uppercase text-sky-400 mb-1">LEFT</div>
                    <div className="text-sm font-black text-white truncate">
                      {activeLeftChar ? activeLeftChar.name : 'Not Selected'}
                    </div>
                  </div>
                  <div className="text-xl font-black italic text-amber-400">VS</div>
                  <div className="bg-orange-950/35 border border-orange-500/40 rounded-xl p-3 text-center">
                    <div className="text-[10px] font-black uppercase text-orange-400 mb-1">
                      RIGHT
                    </div>
                    <div className="text-sm font-black text-white truncate">
                      {activeRightChar ? activeRightChar.name : 'Not Selected'}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs bg-black/40 border border-white/10 rounded-xl p-3">
                <span className="text-slate-300">Environment:</span>
                <button
                  onClick={() =>
                    setEnvKey((prev) => ENV_ORDER[(ENV_ORDER.indexOf(prev) + 1) % ENV_ORDER.length])
                  }
                  className="px-2.5 py-1 rounded bg-slate-800 text-sky-300 border border-sky-500/40 font-bold"
                >
                  {ENV_PRESETS[envKey].label}
                </button>
              </div>

              <button
                onClick={launchFight}
                disabled={!canLaunch}
                className="w-full py-3 rounded-xl text-sm font-black bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 text-black uppercase tracking-widest"
              >
                {canLaunch ? 'Launch Fight' : 'Select Left & Right Characters'}
              </button>
            </div>

            {/* Column 3: Saved Animations (JSON) */}
            <div className="bg-slate-900/80 border border-white/15 rounded-xl p-4 flex flex-col gap-3 min-h-0">
              <div className="flex items-center justify-between shrink-0">
                <span className="text-xs font-black uppercase tracking-wider text-emerald-400">
                  3. Saved Animations ({savedAnimations.length})
                </span>
                <button
                  onClick={() => jsonInputRef.current?.click()}
                  className="px-2.5 py-1 rounded bg-emerald-500 hover:bg-emerald-400 text-black text-[11px] font-black"
                >
                  + Load .JSON
                </button>
              </div>

              {savedAnimations.length === 0 ? (
                <div
                  onClick={() => jsonInputRef.current?.click()}
                  className="flex-1 border-2 border-dashed border-emerald-400/40 hover:border-emerald-400 rounded-xl flex flex-col items-center justify-center p-6 text-center cursor-pointer bg-black/30"
                >
                  <div className="text-sm font-black text-emerald-300 uppercase">
                    Load Saved Animation JSONs
                  </div>
                  <div className="text-xs text-slate-400 mt-1">
                    Upload saved JSON clips (such as `elbow_punching`) with `durationSec`,
                    `impactU`, `strikeLimb`, and `keyframes`.
                  </div>
                </div>
              ) : (
                <div className="space-y-2 overflow-y-auto pr-1 flex-1 min-h-0">
                  {savedAnimations.map((mv) => {
                    const active = enabledMoveNames.includes(mv.moveName)
                    const kfCount = Array.isArray(mv.keyframes) ? mv.keyframes.length : 0
                    return (
                      <button
                        key={mv.moveName}
                        onClick={() => toggleMove(mv.moveName)}
                        className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl border text-left ${
                          active
                            ? 'bg-emerald-950/35 border-emerald-400/50 text-white'
                            : 'bg-black/40 border-white/10 text-slate-400'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-black truncate">{mv.moveName}</div>
                          <div className="text-[10px] font-mono text-slate-400">
                            {mv.durationSec}s · hit u={mv.impactU} · {mv.strikeLimb} · {kfCount} KFs
                          </div>
                        </div>
                        <span className="text-[10px] font-black uppercase">
                          {active ? 'ACTIVE' : 'OFF'}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* LIVE BOUT HUD */}
      {!lobbyOpen && (
        <>
          <div className="pointer-events-none absolute top-3 left-3 right-3 flex items-start justify-between gap-2 z-10">
            <div className="w-72 bg-slate-950/85 backdrop-blur border border-sky-400/40 rounded-xl p-2.5">
              <div className="flex items-center justify-between text-xs font-black">
                <span className="text-sky-300 truncate">{hudState.leftName}</span>
                <span className="font-mono text-slate-300">{Math.ceil(hudState.leftHp)} HP</span>
              </div>
              <div className="w-full h-2 bg-slate-800 rounded overflow-hidden mt-1">
                <div
                  className="h-full bg-gradient-to-r from-sky-500 to-cyan-300 transition-all duration-100"
                  style={{ width: `${(hudState.leftHp / hudState.leftMaxHp) * 100}%` }}
                />
              </div>
              <div className="text-[10px] font-mono text-amber-300 mt-1 truncate">
                {hudState.leftAction}
              </div>
            </div>

            <div className="bg-slate-950/90 backdrop-blur border border-amber-400/50 rounded-xl px-4 py-2 text-center max-w-md">
              <div className="text-[10px] font-black tracking-widest text-amber-400 uppercase">
                SAVED ANIMATION BOUT
              </div>
              <div className="text-xl font-mono font-black">
                {Math.floor(hudState.roundSec / 60)}:
                {String(Math.floor(hudState.roundSec % 60)).padStart(2, '0')}
              </div>
              <div className="text-[11px] text-slate-200 truncate">{statusBanner}</div>
            </div>

            <div className="w-72 bg-slate-950/85 backdrop-blur border border-orange-500/40 rounded-xl p-2.5">
              <div className="flex items-center justify-between text-xs font-black">
                <span className="font-mono text-slate-300">{Math.ceil(hudState.rightHp)} HP</span>
                <span className="text-orange-400 truncate">{hudState.rightName}</span>
              </div>
              <div className="w-full h-2 bg-slate-800 rounded overflow-hidden mt-1">
                <div
                  className="h-full bg-gradient-to-l from-red-600 to-orange-400 transition-all duration-100 ml-auto"
                  style={{ width: `${(hudState.rightHp / hudState.rightMaxHp) * 100}%` }}
                />
              </div>
              <div className="text-[10px] font-mono text-amber-300 mt-1 text-right truncate">
                {hudState.rightAction}
              </div>
            </div>
          </div>

          {savedAnimations.length > 0 && (
            <div className="absolute right-3 top-24 w-64 max-h-[60vh] overflow-y-auto bg-slate-950/85 backdrop-blur border border-white/15 rounded-xl p-2.5 z-10 space-y-1.5">
              <div className="text-[10px] font-black uppercase tracking-wider text-emerald-400">
                Fire Saved Move
              </div>
              {savedAnimations.map((mv) => (
                <div
                  key={mv.moveName}
                  className="flex items-center justify-between gap-1 bg-slate-900/90 border border-white/10 rounded px-2 py-1"
                >
                  <span className="text-[11px] font-bold truncate">{mv.moveName}</span>
                  <div className="flex gap-1 shrink-0">
                    <button
                      onClick={() => triggerSavedMoveOnFighter('left', mv.moveName)}
                      className="px-1.5 py-0.5 rounded bg-sky-500/30 text-sky-200 text-[9px] font-black"
                    >
                      L
                    </button>
                    <button
                      onClick={() => triggerSavedMoveOnFighter('right', mv.moveName)}
                      className="px-1.5 py-0.5 rounded bg-orange-500/30 text-orange-200 text-[9px] font-black"
                    >
                      R
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex flex-wrap items-center justify-center gap-1.5 bg-slate-950/88 backdrop-blur border border-white/15 rounded-xl px-3 py-1.5 z-10">
            <button
              onClick={() => {
                setPlaying(false)
                setLobbyOpen(true)
              }}
              className="px-3 py-1 rounded text-xs font-black bg-amber-500 text-black"
            >
              Setup Lobby
            </button>
            <button
              onClick={() => setPlaying((p) => !p)}
              className={`px-3 py-1 rounded text-xs font-bold ${
                playing ? 'bg-red-600' : 'bg-emerald-600'
              }`}
            >
              {playing ? 'Pause' : 'Play'}
            </button>
            <button
              onClick={() => {
                resetMatchState()
                setPlaying(true)
              }}
              className="px-2.5 py-1 rounded text-xs font-bold bg-slate-800 text-white"
            >
              Rematch
            </button>
            {CAMERA_OPTIONS.map((cam) => (
              <button
                key={cam.id}
                onClick={() => setCameraMode(cam.id)}
                className={`px-2 py-1 rounded text-[11px] font-bold ${
                  cameraMode === cam.id ? 'bg-red-600 text-white' : 'bg-slate-800 text-slate-300'
                }`}
              >
                {cam.label}
              </button>
            ))}
            <button
              onClick={() =>
                setEnvKey((prev) => ENV_ORDER[(ENV_ORDER.indexOf(prev) + 1) % ENV_ORDER.length])
              }
              className="px-2.5 py-1 rounded text-[11px] font-bold bg-slate-800 text-sky-400 border border-sky-600/40"
            >
              Env: {ENV_PRESETS[envKey].label}
            </button>
          </div>
        </>
      )}
    </div>
  )
}