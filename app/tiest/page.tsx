'use client'

import React, { useEffect, useRef, useState, useCallback } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'

// ============================================================================
// 1. VISEME & PHONEME TIMELINE DEFINITIONS
// ============================================================================
type VisemeKey = 'sil' | 'AA' | 'EE' | 'OO' | 'BMP' | 'FV' | 'TH' | 'CH'

interface VisemePose {
  jawOpen: number
  lipWidth: number
  lipRound: number
  upperLipLift: number
  lowerLipTuck: number
  tongueRaise: number
}

const VISEME_POSES: Record<VisemeKey, VisemePose> = {
  sil: { jawOpen: 0.02, lipWidth: 0.0, lipRound: 0.0, upperLipLift: 0.0, lowerLipTuck: 0.0, tongueRaise: 0.0 },
  AA: { jawOpen: 0.85, lipWidth: 0.15, lipRound: 0.0, upperLipLift: 0.25, lowerLipTuck: 0.0, tongueRaise: 0.05 },
  EE: { jawOpen: 0.34, lipWidth: 0.88, lipRound: 0.0, upperLipLift: 0.35, lowerLipTuck: 0.0, tongueRaise: 0.2 },
  OO: { jawOpen: 0.42, lipWidth: -0.85, lipRound: 0.95, upperLipLift: 0.1, lowerLipTuck: 0.0, tongueRaise: 0.0 },
  BMP: { jawOpen: 0.0, lipWidth: -0.1, lipRound: 0.15, upperLipLift: -0.15, lowerLipTuck: 0.15, tongueRaise: 0.0 },
  FV: { jawOpen: 0.16, lipWidth: 0.25, lipRound: 0.0, upperLipLift: 0.22, lowerLipTuck: 0.85, tongueRaise: 0.0 },
  TH: { jawOpen: 0.28, lipWidth: 0.32, lipRound: 0.0, upperLipLift: 0.18, lowerLipTuck: 0.0, tongueRaise: 0.82 },
  CH: { jawOpen: 0.32, lipWidth: -0.35, lipRound: 0.55, upperLipLift: 0.28, lowerLipTuck: 0.0, tongueRaise: 0.35 },
}

interface TimelineCue {
  t: number
  v: VisemeKey
  word: string
}

const SCRIPT_TEXT = 'Hey, there. We are going to create awesome stories together.'

const PHONEME_TIMELINE: TimelineCue[] = [
  { t: 0.0, v: 'sil', word: 'Hey,' },
  { t: 0.05, v: 'AA', word: 'Hey,' },
  { t: 0.14, v: 'EE', word: 'Hey,' },
  { t: 0.32, v: 'TH', word: 'there.' },
  { t: 0.44, v: 'AA', word: 'there.' },
  { t: 0.56, v: 'CH', word: 'there.' },
  { t: 0.72, v: 'sil', word: 'there.' },

  { t: 1.02, v: 'OO', word: 'We' },
  { t: 1.12, v: 'EE', word: 'We' },
  { t: 1.24, v: 'AA', word: 'are' },
  { t: 1.35, v: 'CH', word: 'are' },
  { t: 1.46, v: 'TH', word: 'going' },
  { t: 1.54, v: 'OO', word: 'going' },
  { t: 1.66, v: 'EE', word: 'going' },
  { t: 1.78, v: 'TH', word: 'to' },
  { t: 1.85, v: 'OO', word: 'to' },
  { t: 1.96, v: 'TH', word: 'create' },
  { t: 2.04, v: 'CH', word: 'create' },
  { t: 2.13, v: 'EE', word: 'create' },
  { t: 2.25, v: 'AA', word: 'create' },
  { t: 2.38, v: 'TH', word: 'create' },
  { t: 2.52, v: 'AA', word: 'awesome' },
  { t: 2.68, v: 'TH', word: 'awesome' },
  { t: 2.78, v: 'BMP', word: 'awesome' },
  { t: 2.92, v: 'TH', word: 'stories' },
  { t: 3.04, v: 'OO', word: 'stories' },
  { t: 3.16, v: 'CH', word: 'stories' },
  { t: 3.26, v: 'EE', word: 'stories' },
  { t: 3.42, v: 'TH', word: 'together.' },
  { t: 3.5, v: 'OO', word: 'together.' },
  { t: 3.6, v: 'AA', word: 'together.' },
  { t: 3.72, v: 'TH', word: 'together.' },
  { t: 3.84, v: 'AA', word: 'together.' },
  { t: 4.05, v: 'sil', word: '' },
]

// ============================================================================
// 2. PROCEDURAL TEXTURES & HUMAN HEAD BUILDER
// ============================================================================
function createSkinTexture(): THREE.CanvasTexture {
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = '#d99e82'
  ctx.fillRect(0, 0, size, size)

  const addZone = (u: number, v: number, rx: number, ry: number, color: string) => {
    const x = u * size
    const y = (1 - v) * size
    const r = Math.max(rx, ry) * size
    const grad = ctx.createRadialGradient(x, y, 2, x, y, r)
    grad.addColorStop(0, color)
    grad.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(rx / Math.max(rx, ry), ry / Math.max(rx, ry))
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.arc(0, 0, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  addZone(0.36, 0.48, 0.11, 0.08, 'rgba(196, 98, 86, 0.28)')
  addZone(0.64, 0.48, 0.11, 0.08, 'rgba(196, 98, 86, 0.28)')
  addZone(0.5, 0.5, 0.06, 0.08, 'rgba(202, 102, 90, 0.30)')
  addZone(0.5, 0.37, 0.095, 0.036, 'rgba(162, 68, 74, 0.72)')
  addZone(0.39, 0.58, 0.065, 0.035, 'rgba(110, 74, 66, 0.28)')
  addZone(0.61, 0.58, 0.065, 0.035, 'rgba(110, 74, 66, 0.28)')

  let seed = 1337
  const rand = () => {
    seed = (seed * 16807) % 2147483647
    return (seed - 1) / 2147483646
  }

  for (let i = 0; i < 5000; i++) {
    const x = rand() * size
    const y = rand() * size
    ctx.fillStyle = rand() > 0.45 ? 'rgba(115, 68, 52, 0.06)' : 'rgba(255, 228, 212, 0.06)'
    ctx.fillRect(x, y, 1.5, 1.5)
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function createIrisTexture(): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  const cx = size / 2
  const cy = size / 2
  ctx.fillStyle = '#f4f1ee'
  ctx.fillRect(0, 0, size, size)

  const irisR = size * 0.24
  const grad = ctx.createRadialGradient(cx, cy, irisR * 0.25, cx, cy, irisR)
  grad.addColorStop(0, '#5c7a52')
  grad.addColorStop(0.65, '#3b5742')
  grad.addColorStop(1, '#1b2822')
  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.arc(cx, cy, irisR, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = '#090a0d'
  ctx.beginPath()
  ctx.arc(cx, cy, irisR * 0.42, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = 'rgba(255,255,255,0.88)'
  ctx.beginPath()
  ctx.arc(cx - irisR * 0.24, cy - irisR * 0.24, irisR * 0.14, 0, Math.PI * 2)
  ctx.fill()

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

interface HeadRig {
  root: THREE.Group
  headPivot: THREE.Group
  leftEye: THREE.Mesh
  rightEye: THREE.Mesh
  leftUpperLid: THREE.Mesh
  rightUpperLid: THREE.Mesh
  lowerTeeth: THREE.Group
  tongue: THREE.Mesh
  updateViseme: (pose: VisemePose, browRaise: number) => void
}

function buildHumanHead(scene: THREE.Scene): HeadRig {
  const root = new THREE.Group()
  scene.add(root)

  const headPivot = new THREE.Group()
  root.add(headPivot)

  const skinTex = createSkinTexture()
  const skinMat = new THREE.MeshStandardMaterial({
    map: skinTex,
    roughness: 0.48,
    metalness: 0.02,
  })

  const segW = 80
  const segH = 80
  const headGeo = new THREE.SphereGeometry(1, segW, segH)
  const posAttr = headGeo.attributes.position as THREE.BufferAttribute
  const uvAttr = headGeo.attributes.uv as THREE.BufferAttribute
  const basePositions = new Float32Array(posAttr.count * 3)

  for (let i = 0; i < posAttr.count; i++) {
    const rawX = posAttr.getX(i)
    const rawY = posAttr.getY(i)
    const rawZ = posAttr.getZ(i)
    const len = Math.hypot(rawX, rawY, rawZ) || 1
    const nx = rawX / len
    const ny = rawY / len
    const nz = rawZ / len

    let x = nx * 0.78
    let y = ny * 1.04
    let z = nz * 0.88

    if (nz < 0 && ny > -0.2) {
      z += nz * 0.12 * Math.cos(ny * 1.4)
    }

    if (ny < 0.05) {
      const t = Math.min(1, (-ny + 0.05) / 1.05)
      x *= 1 - t * 0.34
      if (nz > 0) z += t * 0.06
    }

    if (ny < -0.68) {
      const neckT = Math.min(1, (-ny - 0.68) / 0.32)
      x = THREE.MathUtils.lerp(x, nx * 0.44, neckT * 0.85)
      z = THREE.MathUtils.lerp(z, nz * 0.46 - 0.14, neckT * 0.85)
      y -= neckT * 0.38
    }

    if (nz > 0.15) {
      const frontMask = Math.pow(Math.max(0, nz), 1.4)

      const browDist = Math.exp(-Math.pow((ny - 0.24) / 0.085, 2)) * Math.exp(-Math.pow(nx / 0.55, 2))
      z += browDist * 0.075 * frontMask

      const eyeDx = (Math.abs(nx) - 0.27) / 0.13
      const eyeDy = (ny - 0.13) / 0.075
      z -= Math.exp(-(eyeDx * eyeDx + eyeDy * eyeDy)) * 0.095 * frontMask

      const cheekDx = (Math.abs(nx) - 0.36) / 0.18
      const cheekDy = (ny + 0.02) / 0.13
      const cheekMask = Math.exp(-(cheekDx * cheekDx + cheekDy * cheekDy))
      z += cheekMask * 0.065 * frontMask
      x += Math.sign(nx) * cheekMask * 0.03

      const noseWidth = Math.exp(-Math.pow(nx / 0.085, 2))
      const noseProfile =
        ny > -0.11 && ny < 0.22
          ? Math.sin(((ny + 0.11) / 0.33) * Math.PI) * (ny < 0.02 ? 1.25 : 0.75)
          : 0
      z += noseWidth * Math.max(0, noseProfile) * 0.19 * frontMask

      const nostrilDx = (Math.abs(nx) - 0.085) / 0.045
      const nostrilDy = (ny + 0.09) / 0.035
      z += Math.exp(-(nostrilDx * nostrilDx + nostrilDy * nostrilDy)) * 0.055 * frontMask

      const muzzleMask = Math.exp(-Math.pow(nx / 0.34, 2)) * Math.exp(-Math.pow((ny + 0.32) / 0.18, 2))
      z += muzzleMask * 0.065 * frontMask

      const lipXMask = Math.exp(-Math.pow(nx / 0.22, 2))
      const upperLip = Math.exp(-Math.pow((ny + 0.255) / 0.028, 2)) * lipXMask
      const lowerLip = Math.exp(-Math.pow((ny + 0.315) / 0.032, 2)) * lipXMask
      z += (upperLip * 0.068 + lowerLip * 0.062) * frontMask

      const seam = Math.exp(-Math.pow((ny + 0.285) / 0.011, 2)) * lipXMask
      z -= seam * 0.042 * frontMask

      const chinMask = Math.exp(-Math.pow(nx / 0.18, 2)) * Math.exp(-Math.pow((ny + 0.52) / 0.11, 2))
      z += chinMask * 0.095 * frontMask
    }

    const earDx = (Math.abs(nx) - 0.94) / 0.15
    const earDy = (ny - 0.01) / 0.14
    const earDz = (nz + 0.04) / 0.11
    x += Math.sign(nx) * Math.exp(-(earDx * earDx + earDy * earDy + earDz * earDz)) * 0.085

    basePositions[i * 3] = x
    basePositions[i * 3 + 1] = y
    basePositions[i * 3 + 2] = z
    posAttr.setXYZ(i, x, y, z)

    const u = 0.5 + Math.atan2(nx, Math.max(0.05, nz + 0.35)) / (Math.PI * 1.15)
    const v = 0.5 + ny * 0.48
    uvAttr.setXY(i, THREE.MathUtils.clamp(u, 0.01, 0.99), THREE.MathUtils.clamp(v, 0.01, 0.99))
  }

  headGeo.computeVertexNormals()

  const headMesh = new THREE.Mesh(headGeo, skinMat)
  headMesh.castShadow = true
  headMesh.receiveShadow = true
  headPivot.add(headMesh)

  const mouthCavity = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 20, 16),
    new THREE.MeshStandardMaterial({ color: 0x2b0b0e, roughness: 0.85, side: THREE.BackSide })
  )
  mouthCavity.scale.set(0.95, 0.75, 1.1)
  mouthCavity.position.set(0, -0.3, 0.64)
  headPivot.add(mouthCavity)

  const toothMat = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.25 })
  const makeTeethArch = (isUpper: boolean) => {
    const group = new THREE.Group()
    for (let t = -4; t <= 4; t++) {
      const ang = t * 0.14
      const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.032, 0.016), toothMat)
      tooth.position.set(Math.sin(ang) * 0.135, 0, Math.cos(ang) * 0.135)
      tooth.rotation.y = ang
      group.add(tooth)
    }
    group.position.set(0, isUpper ? -0.268 : -0.305, 0.685)
    return group
  }
  headPivot.add(makeTeethArch(true))
  const lowerTeeth = makeTeethArch(false)
  headPivot.add(lowerTeeth)

  const tongue = new THREE.Mesh(
    new THREE.SphereGeometry(0.085, 16, 12),
    new THREE.MeshStandardMaterial({ color: 0xb84a52, roughness: 0.45 })
  )
  tongue.scale.set(0.95, 0.42, 1.35)
  tongue.position.set(0, -0.325, 0.68)
  headPivot.add(tongue)

  const irisTex = createIrisTexture()
  const eyeMat = new THREE.MeshStandardMaterial({ map: irisTex, roughness: 0.12 })

  const makeEye = (side: -1 | 1) => {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.082, 24, 24), eyeMat)
    eye.rotation.y = -Math.PI / 2
    eye.position.set(side * 0.215, 0.132, 0.725)
    headPivot.add(eye)

    const lid = new THREE.Mesh(
      new THREE.SphereGeometry(0.087, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.52),
      skinMat
    )
    lid.position.copy(eye.position)
    lid.rotation.x = -0.35
    headPivot.add(lid)

    const brow = new THREE.Mesh(
      new THREE.BoxGeometry(0.165, 0.022, 0.028),
      new THREE.MeshStandardMaterial({ color: 0x261c18, roughness: 0.85 })
    )
    brow.position.set(side * 0.22, 0.238, 0.785)
    brow.rotation.z = side * -0.07
    brow.rotation.y = side * -0.22
    headPivot.add(brow)

    return { eye, lid }
  }

  const lEye = makeEye(-1)
  const rEye = makeEye(1)

  const hairMat = new THREE.MeshStandardMaterial({ color: 0x1e1714, roughness: 0.78 })
  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.84, 32, 24, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hairMat
  )
  hairCap.scale.set(0.96, 1.24, 1.1)
  hairCap.position.set(0, 0.06, -0.05)
  hairCap.rotation.x = -0.18
  hairCap.castShadow = true
  headPivot.add(hairCap)

  const updateViseme = (pose: VisemePose, browRaise: number) => {
    const jawDrop = pose.jawOpen * 0.165
    const widthScale = 1 + pose.lipWidth * 0.22
    const puckerZ = pose.lipRound * 0.055 - Math.abs(pose.lipWidth) * 0.015

    for (let i = 0; i < posAttr.count; i++) {
      const bx = basePositions[i * 3]
      const by = basePositions[i * 3 + 1]
      const bz = basePositions[i * 3 + 2]

      let x = bx
      let y = by
      let z = bz

      if (by < -0.27 && bz > 0.12) {
        const jawWeight =
          THREE.MathUtils.smoothstep(by, -0.78, -0.29) *
          THREE.MathUtils.smoothstep(bz, 0.12, 0.72) *
          Math.exp(-Math.pow(bx / 0.48, 2))
        y -= jawDrop * jawWeight
        z -= jawDrop * 0.24 * jawWeight
      }

      if (bz > 0.55 && by > -0.45 && by < -0.16) {
        const mouthXMask = Math.exp(-Math.pow(bx / 0.24, 2))
        const mouthYMask = Math.exp(-Math.pow((by + 0.285) / 0.085, 2))
        const lipMask = mouthXMask * mouthYMask

        x = THREE.MathUtils.lerp(x, bx * widthScale, lipMask)
        z += puckerZ * lipMask

        if (by >= -0.285) {
          const upperMask = Math.exp(-Math.pow((by + 0.25) / 0.04, 2)) * mouthXMask
          y += pose.upperLipLift * 0.028 * upperMask
        } else {
          const lowerMask = Math.exp(-Math.pow((by + 0.315) / 0.045, 2)) * mouthXMask
          z -= pose.lowerLipTuck * 0.032 * lowerMask
          y += pose.lowerLipTuck * 0.018 * lowerMask
        }
      }

      if (bz > 0.55 && by > 0.16 && by < 0.38) {
        const browMask = Math.exp(-Math.pow((by - 0.24) / 0.08, 2)) * Math.exp(-Math.pow(bx / 0.42, 2))
        y += browRaise * 0.022 * browMask
      }

      posAttr.setXYZ(i, x, y, z)
    }

    posAttr.needsUpdate = true
    headGeo.computeVertexNormals()

    lowerTeeth.position.y = -0.305 - jawDrop * 0.85
    lowerTeeth.position.z = 0.685 - jawDrop * 0.22
    tongue.position.y = -0.325 - jawDrop * 0.65 + pose.tongueRaise * 0.038
    tongue.position.z = 0.68 + pose.tongueRaise * 0.035
  }

  return {
    root,
    headPivot,
    leftEye: lEye.eye,
    rightEye: rEye.eye,
    leftUpperLid: lEye.lid,
    rightUpperLid: rEye.lid,
    lowerTeeth,
    tongue,
    updateViseme,
  }
}

// ============================================================================
// 3. STANDALONE PAGE COMPONENT
// ============================================================================
export default function TalkingHeadPage() {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [activeWord, setActiveWord] = useState<string>('')
  const [progress, setProgress] = useState(0)
  const [renderError, setRenderError] = useState<string | null>(null)

  const isPlayingRef = useRef(false)
  const speechStartTimeRef = useRef(0)
  const speechDoneRef = useRef(false)

  const stopSpeech = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel()
    }
    isPlayingRef.current = false
    setIsPlaying(false)
    setActiveWord('')
    setProgress(0)
  }, [])

  const handlePlay = useCallback(() => {
    stopSpeech()
    isPlayingRef.current = true
    speechDoneRef.current = false
    speechStartTimeRef.current = performance.now()
    setIsPlaying(true)

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const utter = new SpeechSynthesisUtterance(SCRIPT_TEXT)
      utter.rate = 0.96
      utter.pitch = 1.0

      const voices = window.speechSynthesis.getVoices()
      const preferred =
        voices.find((v) => /en(-|_)US/i.test(v.lang) && /(Natural|Google|Daniel|Alex|Samantha|Microsoft)/i.test(v.name)) ||
        voices.find((v) => /^en/i.test(v.lang))
      if (preferred) utter.voice = preferred

      utter.onstart = () => {
        speechStartTimeRef.current = performance.now()
      }
      utter.onend = () => {
        speechDoneRef.current = true
      }
      window.speechSynthesis.speak(utter)
    }
  }, [stopSpeech])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    let rafId = 0
    let renderer: THREE.WebGLRenderer | null = null
    let controls: OrbitControls | null = null

    try {
      const getSize = () => ({
        w: Math.max(300, container.clientWidth || window.innerWidth),
        h: Math.max(300, container.clientHeight || window.innerHeight),
      })

      const { w, h } = getSize()
      const scene = new THREE.Scene()
      scene.background = new THREE.Color(0x0b0f17)
      scene.fog = new THREE.FogExp2(0x0b0f17, 0.08)

      const camera = new THREE.PerspectiveCamera(34, w / h, 0.1, 50)
      camera.position.set(0, 0.05, 3.65)

      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
      renderer.setSize(w, h)
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
      renderer.toneMapping = THREE.ACESFilmicToneMapping
      renderer.toneMappingExposure = 1.12
      renderer.shadowMap.enabled = true
      renderer.shadowMap.type = THREE.PCFSoftShadowMap
      container.innerHTML = ''
      container.appendChild(renderer.domElement)

      controls = new OrbitControls(camera, renderer.domElement)
      controls.enableDamping = true
      controls.dampingFactor = 0.06
      controls.minDistance = 2.1
      controls.maxDistance = 6.0
      controls.target.set(0, -0.05, 0)

      const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e1b18, 0.85)
      scene.add(hemi)

      const keyLight = new THREE.SpotLight(0xfff5eb, 42, 18, Math.PI / 4, 0.55, 1.2)
      keyLight.position.set(2.4, 2.2, 3.6)
      keyLight.castShadow = true
      keyLight.shadow.mapSize.set(1024, 1024)
      keyLight.shadow.bias = -0.0004
      scene.add(keyLight)

      const fillLight = new THREE.PointLight(0x93c5fd, 8.0, 12)
      fillLight.position.set(-2.8, 0.4, 2.6)
      scene.add(fillLight)

      const rimLight = new THREE.SpotLight(0xfdba74, 22, 14, Math.PI / 3, 0.6, 1.2)
      rimLight.position.set(-1.6, 2.4, -2.8)
      scene.add(rimLight)

      const headRig = buildHumanHead(scene)

      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.getVoices()
      }

      const currentPose: VisemePose = { ...VISEME_POSES.sil }
      let nextBlinkTime = 1.8
      let blinkProgress = 0
      let eyeTargetX = 0
      let eyeTargetY = 0
      let nextSaccadeTime = 1.2

      const totalDuration = PHONEME_TIMELINE[PHONEME_TIMELINE.length - 1].t + 0.25
      let lastTime = performance.now()

      const animate = (now: number) => {
        rafId = requestAnimationFrame(animate)
        const dt = Math.min(0.05, (now - lastTime) / 1000)
        lastTime = now
        const t = now / 1000

        let targetViseme: VisemeKey = 'sil'
        let browRaise = 0

        if (isPlayingRef.current) {
          const elapsed = (now - speechStartTimeRef.current) / 1000
          setProgress(Math.min(1, elapsed / totalDuration))

          let activeCue = PHONEME_TIMELINE[0]
          for (let i = 0; i < PHONEME_TIMELINE.length; i++) {
            if (elapsed >= PHONEME_TIMELINE[i].t) {
              activeCue = PHONEME_TIMELINE[i]
            } else {
              break
            }
          }
          targetViseme = activeCue.v
          setActiveWord(activeCue.word)

          if (
            (elapsed > 0.05 && elapsed < 0.45) ||
            (elapsed > 2.48 && elapsed < 2.9) ||
            (elapsed > 3.4 && elapsed < 3.95)
          ) {
            browRaise = 0.75
          }

          if (elapsed >= totalDuration && (speechDoneRef.current || elapsed >= totalDuration + 0.4)) {
            isPlayingRef.current = false
            setIsPlaying(false)
            setActiveWord('')
            setProgress(0)
            targetViseme = 'sil'
          }
        }

        const targetPose = VISEME_POSES[targetViseme]
        const lerpSpeed = 1 - Math.exp(-24 * dt)
        currentPose.jawOpen = THREE.MathUtils.lerp(currentPose.jawOpen, targetPose.jawOpen, lerpSpeed)
        currentPose.lipWidth = THREE.MathUtils.lerp(currentPose.lipWidth, targetPose.lipWidth, lerpSpeed)
        currentPose.lipRound = THREE.MathUtils.lerp(currentPose.lipRound, targetPose.lipRound, lerpSpeed)
        currentPose.upperLipLift = THREE.MathUtils.lerp(currentPose.upperLipLift, targetPose.upperLipLift, lerpSpeed)
        currentPose.lowerLipTuck = THREE.MathUtils.lerp(currentPose.lowerLipTuck, targetPose.lowerLipTuck, lerpSpeed)
        currentPose.tongueRaise = THREE.MathUtils.lerp(currentPose.tongueRaise, targetPose.tongueRaise, lerpSpeed)

        headRig.updateViseme(currentPose, browRaise)

        const speakEnergy = isPlayingRef.current ? 1 : 0.25
        headRig.headPivot.rotation.y = Math.sin(t * 0.9) * 0.055 * speakEnergy
        headRig.headPivot.rotation.x =
          Math.sin(t * 1.4) * 0.03 * speakEnergy + (isPlayingRef.current ? Math.sin(t * 4.2) * 0.018 : 0)
        headRig.headPivot.rotation.z = Math.cos(t * 0.75) * 0.022 * speakEnergy

        if (t >= nextSaccadeTime) {
          eyeTargetX = (Math.random() - 0.5) * 0.08
          eyeTargetY = (Math.random() - 0.5) * 0.05
          nextSaccadeTime = t + 0.8 + Math.random() * 2.2
        }
        const baseEyeY = -Math.PI / 2
        headRig.leftEye.rotation.y = THREE.MathUtils.lerp(headRig.leftEye.rotation.y, baseEyeY + eyeTargetX, 12 * dt)
        headRig.rightEye.rotation.y = THREE.MathUtils.lerp(headRig.rightEye.rotation.y, baseEyeY + eyeTargetX, 12 * dt)
        headRig.leftEye.rotation.z = THREE.MathUtils.lerp(headRig.leftEye.rotation.z, eyeTargetY, 12 * dt)
        headRig.rightEye.rotation.z = THREE.MathUtils.lerp(headRig.rightEye.rotation.z, eyeTargetY, 12 * dt)

        if (t >= nextBlinkTime && blinkProgress === 0) {
          blinkProgress = 0.001
          nextBlinkTime = t + 2.4 + Math.random() * 3.0
        }
        if (blinkProgress > 0) {
          blinkProgress += dt * 7.5
          const blinkAmt = Math.sin(Math.min(1, blinkProgress) * Math.PI)
          const lidAngle = THREE.MathUtils.lerp(-0.35, 0.22, blinkAmt)
          headRig.leftUpperLid.rotation.x = lidAngle
          headRig.rightUpperLid.rotation.x = lidAngle
          if (blinkProgress >= 1) blinkProgress = 0
        }

        controls?.update()
        renderer?.render(scene, camera)
      }

      rafId = requestAnimationFrame(animate)

      const onResize = () => {
        if (!renderer) return
        const next = getSize()
        camera.aspect = next.w / next.h
        camera.updateProjectionMatrix()
        renderer.setSize(next.w, next.h)
      }

      const resizeObserver =
        typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null
      resizeObserver?.observe(container)
      window.addEventListener('resize', onResize)

      return () => {
        cancelAnimationFrame(rafId)
        resizeObserver?.disconnect()
        window.removeEventListener('resize', onResize)
        stopSpeech()
        controls?.dispose()
        renderer?.dispose()
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setRenderError(msg)
      return () => {
        cancelAnimationFrame(rafId)
        stopSpeech()
      }
    }
  }, [stopSpeech])

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-slate-950 text-slate-100 select-none">
      <div ref={containerRef} className="h-full w-full" />

      {renderError && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-950/90 p-6">
          <div className="max-w-md rounded-xl border border-red-500/40 bg-red-950/50 p-4 text-sm text-red-200">
            <p className="font-bold">3D Initialization Error</p>
            <p className="mt-1 font-mono text-xs">{renderError}</p>
          </div>
        </div>
      )}

      <div className="pointer-events-none absolute inset-x-0 top-6 flex flex-col items-center px-4">
        <div className="rounded-2xl border border-white/10 bg-slate-900/75 px-6 py-3.5 text-center shadow-2xl backdrop-blur-md">
          <p className="text-xs font-semibold uppercase tracking-widest text-sky-400">
            3D Viseme Lipsync Engine
          </p>
          <p className="mt-1.5 text-lg font-medium tracking-wide text-slate-100 sm:text-xl">
            {SCRIPT_TEXT.split(' ').map((word, idx) => {
              const highlighted =
                activeWord &&
                word.toLowerCase().replace(/[^a-z]/g, '') ===
                  activeWord.toLowerCase().replace(/[^a-z]/g, '')
              return (
                <span
                  key={idx}
                  className={`mx-1 inline-block transition-colors duration-100 ${
                    highlighted ? 'scale-105 font-bold text-amber-300' : 'text-slate-200'
                  }`}
                >
                  {word}
                </span>
              )
            })}
          </p>
        </div>
      </div>

      <div className="absolute inset-x-0 bottom-8 flex flex-col items-center gap-3 px-4">
        {isPlaying && (
          <div className="h-1.5 w-64 overflow-hidden rounded-full bg-slate-800/90">
            <div
              className="h-full bg-sky-400 transition-all duration-75"
              style={{ width: `${Math.round(progress * 100)}%` }}
            />
          </div>
        )}

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handlePlay}
            className="flex items-center gap-2.5 rounded-full bg-sky-500 px-7 py-3 text-sm font-bold tracking-wide text-slate-950 shadow-lg shadow-sky-500/25 transition hover:bg-sky-400 active:scale-95"
          >
            <svg className="h-4 w-4 fill-current" viewBox="0 0 24 24">
              <path d="M8 5v14l11-7z" />
            </svg>
            {isPlaying ? 'Replay' : 'Play'}
          </button>

          {isPlaying && (
            <button
              type="button"
              onClick={stopSpeech}
              className="rounded-full border border-white/15 bg-slate-900/85 px-5 py-3 text-sm font-semibold text-slate-200 backdrop-blur-md transition hover:bg-slate-800"
            >
              Stop
            </button>
          )}
        </div>
      </div>
    </main>
  )
}