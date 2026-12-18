'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { buildActor } from '../../studio/actorBuilder'
import { EdgeVoiceEngine } from '../../studio/edgeVoiceEngine'
import {
  ActorBlueprint,
  ActorRig,
  EmotionKey,
  PostureKey,
  ScriptBeat,
  VisemeKey,
  VisemePose,
} from '../../studio/types'

const VISEME_POSES: Record<VisemeKey, VisemePose> = {
  sil: { jawOpen: 0.04, lipOpen: 0.02, lipWidth: 0, lipRound: 0, upperLipLift: 0, lowerLipDrop: 0, lowerLipTuck: 0, lipPress: 0.08, tongueRaise: 0, smile: 0.05 },
  AA: { jawOpen: 0.72, lipOpen: 0.65, lipWidth: 0.16, lipRound: 0, upperLipLift: 0.24, lowerLipDrop: 0.45, lowerLipTuck: 0, lipPress: 0, tongueRaise: 0.1, smile: 0.08 },
  EE: { jawOpen: 0.24, lipOpen: 0.26, lipWidth: 0.52, lipRound: 0, upperLipLift: 0.18, lowerLipDrop: 0.15, lowerLipTuck: 0, lipPress: 0, tongueRaise: 0.55, smile: 0.28 },
  OO: { jawOpen: 0.44, lipOpen: 0.36, lipWidth: -0.35, lipRound: 0.85, upperLipLift: 0.08, lowerLipDrop: 0.1, lowerLipTuck: 0.15, lipPress: 0, tongueRaise: 0.2, smile: -0.05 },
  BMP: { jawOpen: 0.02, lipOpen: 0, lipWidth: 0.04, lipRound: 0.12, upperLipLift: 0, lowerLipDrop: 0, lowerLipTuck: 0.18, lipPress: 0.9, tongueRaise: 0, smile: 0.04 },
  FV: { jawOpen: 0.12, lipOpen: 0.14, lipWidth: 0.18, lipRound: 0, upperLipLift: 0.34, lowerLipDrop: 0.05, lowerLipTuck: 0.55, lipPress: 0, tongueRaise: 0.15, smile: 0.04 },
  TH: { jawOpen: 0.24, lipOpen: 0.22, lipWidth: 0.22, lipRound: 0, upperLipLift: 0.14, lowerLipDrop: 0.16, lowerLipTuck: 0, lipPress: 0, tongueRaise: 0.85, smile: 0.05 },
  CH: { jawOpen: 0.28, lipOpen: 0.24, lipWidth: -0.1, lipRound: 0.55, upperLipLift: 0.16, lowerLipDrop: 0.12, lowerLipTuck: 0.08, lipPress: 0, tongueRaise: 0.65, smile: 0.02 },
}

// ============================================================================
// BRAND-NEW CAST: HOST + LADY + 5 MEN (US / UK VOICES)
// ============================================================================
const SHOW_CAST: Record<string, ActorBlueprint> = {
  host: {
    id: 'host',
    name: 'Chloe (Host)',
    gender: 'female',
    ageGroup: 'adult',
    heightScale: 0.98,
    skin: { baseHex: '#d8a68a', blushHex: 'rgba(205, 92, 86, 0.32)', lipHex: 0xa63c48, seed: 2011 },
    eyes: { irisInner: '#4f7a65', irisOuter: '#1c3329' },
    hair: { style: 'highBun', colorHex: 0x2b1d14 },
    outfit: { style: 'blazer', topHex: 0x9f1239, innerHex: 0xf8fafc, bottomHex: 0x111827, shoeHex: 0x0f172a, metalHex: 0xfacc15 },
    accessories: { earrings: true, necklace: true },
    voice: { pitch: 1.0, rate: 1.04, preferredNames: ['emma'] },
  },
  claire: {
    id: 'claire',
    name: 'Claire',
    gender: 'female',
    ageGroup: 'adult',
    heightScale: 0.95,
    skin: { baseHex: '#e4b89c', blushHex: 'rgba(214, 98, 92, 0.34)', lipHex: 0xb54856, seed: 3022 },
    eyes: { irisInner: '#4a76a8', irisOuter: '#1c3452' },
    hair: { style: 'highBun', colorHex: 0x5c3c24 },
    outfit: { style: 'wrapBlouse', topHex: 0xf8fafc, innerHex: 0xe2e8f0, bottomHex: 0x1e293b, shoeHex: 0x111827, metalHex: 0xd4af37 },
    accessories: { earrings: true, necklace: true },
    voice: { pitch: 1.02, rate: 1.02, preferredNames: ['ava'] },
  },
  brad: {
    id: 'brad',
    name: 'Brad',
    gender: 'male',
    ageGroup: 'adult',
    heightScale: 1.04,
    buildScale: { shoulders: 1.08, torso: 1.04 },
    skin: { baseHex: '#e2b296', blushHex: 'rgba(200, 96, 86, 0.28)', lipHex: 0xa8585e, seed: 4101 },
    eyes: { irisInner: '#4f7c9e', irisOuter: '#1e3547' },
    hair: { style: 'shortCrop', colorHex: 0x6b4c30 },
    outfit: { style: 'blazer', topHex: 0x1e3a8a, innerHex: 0xf8fafc, bottomHex: 0x0f172a, shoeHex: 0x291c15, metalHex: 0xcbd5e1 },
    accessories: { watch: true },
    voice: { pitch: 1.0, rate: 1.03, preferredNames: ['brian'] },
  },
  tyler: {
    id: 'tyler',
    name: 'Tyler',
    gender: 'male',
    ageGroup: 'adult',
    heightScale: 0.99,
    skin: { baseHex: '#d49d7e', blushHex: 'rgba(198, 92, 84, 0.3)', lipHex: 0xa15157, seed: 5202 },
    eyes: { irisInner: '#63462d', irisOuter: '#291a0e' },
    hair: { style: 'shortCrop', colorHex: 0x1c1715 },
    outfit: { style: 'studioJacket', topHex: 0xb91c1c, innerHex: 0xfef08a, bottomHex: 0x1f2937, shoeHex: 0x111827, metalHex: 0xfacc15 },
    accessories: { necklace: true },
    voice: { pitch: 1.04, rate: 1.06, preferredNames: ['guy'] },
  },
  liam: {
    id: 'liam',
    name: 'Liam',
    gender: 'male',
    ageGroup: 'adult',
    heightScale: 1.02,
    skin: { baseHex: '#e8bfa6', blushHex: 'rgba(205, 100, 92, 0.26)', lipHex: 0xad5e64, seed: 6303 },
    eyes: { irisInner: '#5d7c68', irisOuter: '#223328' },
    hair: { style: 'shortCrop', colorHex: 0x423023 },
    outfit: { style: 'turtleneck', topHex: 0x18181b, innerHex: 0x18181b, bottomHex: 0x27272a, shoeHex: 0x18181b, metalHex: 0xd4af37 },
    accessories: { glasses: true, watch: true },
    voice: { pitch: 0.98, rate: 1.0, preferredNames: ['ryan'] },
  },
  marcus: {
    id: 'marcus',
    name: 'Marcus',
    gender: 'male',
    ageGroup: 'adult',
    heightScale: 1.05,
    buildScale: { shoulders: 1.1, torso: 1.06 },
    skin: { baseHex: '#8d5538', blushHex: 'rgba(175, 78, 66, 0.32)', lipHex: 0x8f3e42, seed: 7404 },
    eyes: { irisInner: '#593a22', irisOuter: '#26170c' },
    hair: { style: 'shortCrop', colorHex: 0x161210 },
    outfit: { style: 'blazer', topHex: 0x065f46, innerHex: 0xf8fafc, bottomHex: 0x111827, shoeHex: 0x1c1917, metalHex: 0xd4af37 },
    accessories: { watch: true },
    voice: { pitch: 0.96, rate: 1.01, preferredNames: ['andrew'] },
  },
  derek: {
    id: 'derek',
    name: 'Derek',
    gender: 'male',
    ageGroup: 'adult',
    heightScale: 1.01,
    skin: { baseHex: '#cfa082', blushHex: 'rgba(196, 92, 82, 0.28)', lipHex: 0xa65359, seed: 8505 },
    eyes: { irisInner: '#5d6b7a', irisOuter: '#27313d' },
    hair: { style: 'shortCrop', colorHex: 0x3b3532 },
    outfit: { style: 'blazer', topHex: 0x44403c, innerHex: 0xe2e8f0, bottomHex: 0x1c1917, shoeHex: 0x1c1917, metalHex: 0xcbd5e1 },
    accessories: { watch: true },
    voice: { pitch: 0.95, rate: 0.99, preferredNames: ['brian'] },
  },
}

const SHOW_VOICES: Record<string, string> = {
  host: 'en-US-EmmaMultilingualNeural',
  claire: 'en-US-AvaMultilingualNeural',
  brad: 'en-US-BrianMultilingualNeural',
  tyler: 'en-US-GuyNeural',
  liam: 'en-GB-RyanNeural',
  marcus: 'en-US-AndrewMultilingualNeural',
  derek: 'en-US-BrianMultilingualNeural',
}

function playBalloonPopSfx(ctx: AudioContext, destNode: AudioNode) {
  const dur = 0.095
  const len = Math.floor(ctx.sampleRate * dur)
  const buf = ctx.createBuffer(1, len, ctx.sampleRate)
  const data = buf.getChannelData(0)
  for (let i = 0; i < len; i++) {
    const t = i / len
    data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 3.0) * 0.95
  }
  const src = ctx.createBufferSource()
  src.buffer = buf

  const filter = ctx.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.value = 950
  filter.Q.value = 0.8

  const gain = ctx.createGain()
  gain.gain.value = 0.9

  src.connect(filter)
  filter.connect(gain)
  gain.connect(destNode)
  src.start()
}

function attachHostMic(rig: ActorRig) {
  const mic = new THREE.Group()
  mic.position.set(0.02, -0.09, 0.05)
  mic.rotation.x = Math.PI * 0.42
  const handle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.015, 0.012, 0.18, 12),
    new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.4, metalness: 0.5 })
  )
  mic.add(handle)
  const flag = new THREE.Mesh(
    new THREE.BoxGeometry(0.052, 0.052, 0.052),
    new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.3 })
  )
  flag.position.y = 0.03
  mic.add(flag)
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.03, 12, 10),
    new THREE.MeshStandardMaterial({ color: 0x374151, roughness: 0.85 })
  )
  head.position.y = 0.1
  mic.add(head)
  rig.joints.rightWrist.add(mic)
}

// ============================================================================
// TRUE 3D TV STUDIO SET (Dark Depth, Raised Stage, Truss, Rim Lights, 5 Balloons)
// ============================================================================
interface BurstParticle {
  mesh: THREE.Mesh
  vel: THREE.Vector3
  life: number
}

interface StudioStageHandle {
  balloons: Record<string, THREE.Group>
  triggerBurst: (id: string) => void
  updateBursts: (dt: number) => void
  dispose: () => void
}

const MEN_SPOTS: Array<{ id: 'brad' | 'tyler' | 'liam' | 'marcus' | 'derek'; x: number; z: number; yaw: number }> = [
  { id: 'brad', x: -2.2, z: -1.1, yaw: 0.32 },
  { id: 'tyler', x: -1.1, z: -1.3, yaw: 0.16 },
  { id: 'liam', x: 0.0, z: -1.38, yaw: 0.0 },
  { id: 'marcus', x: 1.1, z: -1.3, yaw: -0.16 },
  { id: 'derek', x: 2.2, z: -1.1, yaw: -0.32 },
]

function build3DStudioSet(scene: THREE.Scene): StudioStageHandle {
  const group = new THREE.Group()
  scene.add(group)

  // Deep studio floor
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.22,
    metalness: 0.35,
  })
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(36, 36), floorMat)
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -0.18
  floor.receiveShadow = true
  group.add(floor)

  // Raised circular TV stage deck (top surface at y = 0)
  const stageDeck = new THREE.Mesh(
    new THREE.CylinderGeometry(4.4, 4.6, 0.18, 64),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.28, metalness: 0.25 })
  )
  stageDeck.position.set(0, -0.09, -0.35)
  stageDeck.receiveShadow = true
  group.add(stageDeck)

  // Glowing neon rim around the stage edge
  const stageRim = new THREE.Mesh(
    new THREE.TorusGeometry(4.42, 0.032, 12, 72),
    new THREE.MeshBasicMaterial({ color: 0xf43f5e })
  )
  stageRim.rotation.x = Math.PI / 2
  stageRim.position.set(0, -0.01, -0.35)
  group.add(stageRim)

  // Curved dark studio columns in the background for strong 3D parallax
  const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.5, metalness: 0.6 })
  const neonStripMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
  for (let i = -3; i <= 3; i++) {
    const angle = i * 0.34
    const r = 6.2
    const px = Math.sin(angle) * r
    const pz = -Math.cos(angle) * r - 0.5
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.32, 4.8, 0.32), pillarMat)
    pillar.position.set(px, 2.2, pz)
    pillar.lookAt(0, 2.2, 0)
    group.add(pillar)

    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 4.2, 0.05), neonStripMat)
    strip.position.set(px * 0.96, 2.2, pz * 0.96)
    group.add(strip)
  }

  // Overhead studio lighting truss
  const trussMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4, metalness: 0.8 })
  const trussBar = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.16, 0.16), trussMat)
  trussBar.position.set(0, 3.6, -1.2)
  group.add(trussBar)

  // 5 floor spots + floating glossy red balloons
  const balloons: Record<string, THREE.Group> = {}
  const balloonMat = new THREE.MeshPhysicalMaterial({
    color: 0xef4444,
    roughness: 0.14,
    metalness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  })
  const stringMat = new THREE.MeshBasicMaterial({ color: 0x94a3b8 })
  const discMat = new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.4, metalness: 0.3 })

  for (const spot of MEN_SPOTS) {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.36, 0.015, 24), discMat)
    disc.position.set(spot.x, 0.008, spot.z)
    disc.receiveShadow = true
    group.add(disc)

    const bGroup = new THREE.Group()
    bGroup.position.set(spot.x + 0.34, 1.82, spot.z + 0.12)

    const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.18, 24, 20), balloonMat)
    sphere.scale.set(0.92, 1.14, 0.92)
    sphere.castShadow = true
    bGroup.add(sphere)

    const knot = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.038, 10), balloonMat)
    knot.position.y = -0.21
    bGroup.add(knot)

    const str = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.72, 6), stringMat)
    str.position.y = -0.58
    bGroup.add(str)

    group.add(bGroup)
    balloons[spot.id] = bGroup
  }

  const burstParticles: BurstParticle[] = []
  const shardGeo = new THREE.TetrahedronGeometry(0.045, 0)
  const shardMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.25 })

  const triggerBurst = (id: string) => {
    const bGroup = balloons[id]
    if (!bGroup) return
    const origin = bGroup.position.clone()
    for (let i = 0; i < 18; i++) {
      const mesh = new THREE.Mesh(shardGeo, shardMat)
      mesh.position.copy(origin)
      const angle = (i / 18) * Math.PI * 2 + Math.random() * 0.3
      const speed = 1.4 + Math.random() * 2.0
      const vel = new THREE.Vector3(Math.cos(angle) * speed, 1.0 + Math.random() * 1.6, Math.sin(angle) * speed)
      group.add(mesh)
      burstParticles.push({ mesh, vel, life: 0.8 })
    }
  }

  const updateBursts = (dt: number) => {
    for (let i = burstParticles.length - 1; i >= 0; i--) {
      const p = burstParticles[i]
      p.life -= dt
      if (p.life <= 0) {
        group.remove(p.mesh)
        burstParticles.splice(i, 1)
        continue
      }
      p.vel.y -= 6.8 * dt
      p.mesh.position.addScaledVector(p.vel, dt)
      p.mesh.rotation.x += 8 * dt
      p.mesh.rotation.y += 10 * dt
      p.mesh.scale.setScalar(Math.max(0.01, p.life / 0.8))
    }
  }

  return {
    balloons,
    triggerBurst,
    updateBursts,
    dispose: () => {
      scene.remove(group)
      shardGeo.dispose()
      shardMat.dispose()
      group.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh
          m.geometry.dispose()
          if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose())
          else m.material.dispose()
        }
      })
    },
  }
}

// ============================================================================
// 5-MAN POP THE BALLOON SCRIPT (HOST INTRO + 5 DISTINCT GUYS)
// ============================================================================
type CameraShotType = 'wide' | 'host' | 'claire' | 'contestant' | 'popShot'

interface DatingBeat extends ScriptBeat {
  shot: CameraShotType
  focusId?: 'brad' | 'tyler' | 'liam' | 'marcus' | 'derek'
  popBalloonId?: 'brad' | 'tyler' | 'liam' | 'marcus' | 'derek'
  poppedBy?: string
  popAtProgress?: number
}

const DATING_SCRIPT: DatingBeat[] = [
  {
    speakerId: 'host',
    emotion: 'warm',
    text: 'Welcome to Pop the Balloon! Five single men are lined up right here. Before we get started, tell everybody your name and what you do.',
    pauseAfter: 0.25,
    shot: 'host',
    actions: { host: 'talkingEmphatic' },
    listenerEmotions: { claire: 'warm', brad: 'warm', tyler: 'amused', liam: 'neutral', marcus: 'warm', derek: 'neutral' },
    gazeTargets: { host: 'claire', claire: 'host', brad: 'claire', tyler: 'claire', liam: 'claire', marcus: 'claire', derek: 'claire' },
  },
  {
    speakerId: 'claire',
    emotion: 'warm',
    text: 'Hey guys! I’m Claire, I’m twenty-eight, and I’m a pediatric nurse. I just want a normal, emotionally stable guy who knows how to plan a date.',
    pauseAfter: 0.25,
    shot: 'claire',
    actions: { claire: 'talkingCalm', host: 'idle' },
    listenerEmotions: { host: 'warm', brad: 'intrigued', tyler: 'amused', liam: 'warm', marcus: 'warm', derek: 'intrigued' },
    gazeTargets: { claire: 'host', host: 'claire', brad: 'claire', tyler: 'claire', liam: 'claire', marcus: 'claire', derek: 'claire' },
  },
  {
    speakerId: 'host',
    emotion: 'amused',
    text: 'A nurse! Gentlemen, hold those balloons tight. Claire, the floor is all yours.',
    pauseAfter: 0.3,
    shot: 'wide',
    actions: { host: 'pointTo', claire: 'idle' },
    listenerEmotions: { claire: 'amused' },
    gazeTargets: { host: 'claire', claire: 'brad', brad: 'claire', tyler: 'claire', liam: 'claire', marcus: 'claire', derek: 'claire' },
  },
  // --- #1 BRAD ---
  {
    speakerId: 'brad',
    emotion: 'earnest',
    text: 'I’m Brad, I do sales. Quick question—if we go out, are you cool splitting the bill fifty-fifty on the first date?',
    pauseAfter: 0.2,
    shot: 'contestant',
    focusId: 'brad',
    actions: { brad: 'talkingCalm', claire: 'crossedArms' },
    listenerEmotions: { claire: 'deadpan', host: 'deadpan' },
    gazeTargets: { brad: 'claire', claire: 'brad', host: 'brad' },
  },
  {
    speakerId: 'claire',
    emotion: 'deadpan',
    text: 'You asked me out and you’re already doing math? Brad, pop your balloon right now.',
    pauseAfter: 0.35,
    shot: 'popShot',
    focusId: 'brad',
    popBalloonId: 'brad',
    poppedBy: 'Claire eliminated Brad (50/50 first date)',
    popAtProgress: 0.72,
    actions: { claire: 'wagFinger', brad: 'handsUp' },
    listenerEmotions: { brad: 'shocked', host: 'amused', tyler: 'amused' },
    gazeTargets: { claire: 'brad', brad: 'claire', host: 'brad' },
  },
  // --- #2 TYLER ---
  {
    speakerId: 'tyler',
    emotion: 'amused',
    text: 'Yo, I’m Tyler! I run a crypto podcast out of my mom’s basement, so our first date can be DoorDash at your place.',
    pauseAfter: 0.2,
    shot: 'contestant',
    focusId: 'tyler',
    actions: { tyler: 'talkingEmphatic', claire: 'rubTemples' },
    listenerEmotions: { claire: 'shocked', host: 'deadpan', liam: 'deadpan' },
    gazeTargets: { tyler: 'claire', claire: 'tyler', host: 'tyler' },
  },
  {
    speakerId: 'claire',
    emotion: 'angry',
    text: 'A crypto podcaster inviting himself to my apartment? Pop it! Pop it twice!',
    pauseAfter: 0.35,
    shot: 'popShot',
    focusId: 'tyler',
    popBalloonId: 'tyler',
    poppedBy: 'Claire eliminated Tyler (crypto podcast)',
    popAtProgress: 0.62,
    actions: { claire: 'handsUp', tyler: 'shrug' },
    listenerEmotions: { tyler: 'guilty', host: 'amused' },
    gazeTargets: { claire: 'tyler', tyler: 'claire', host: 'tyler' },
  },
  // --- #3 LIAM ---
  {
    speakerId: 'liam',
    emotion: 'earnest',
    text: 'Hi Claire, I’m Liam, I’m an architect. Honestly, I love your energy—except you’re a nurse, and I’m terrified of hospitals. I’m popping my own balloon.',
    pauseAfter: 0.4,
    shot: 'popShot',
    focusId: 'liam',
    popBalloonId: 'liam',
    poppedBy: 'Liam popped his own balloon!',
    popAtProgress: 0.82,
    actions: { liam: 'handsUp', claire: 'rubTemples' },
    listenerEmotions: { claire: 'shocked', host: 'amused', marcus: 'amused' },
    gazeTargets: { liam: 'claire', claire: 'liam', host: 'liam' },
  },
  // --- #4 MARCUS ---
  {
    speakerId: 'marcus',
    emotion: 'warm',
    text: 'I’m Marcus, software engineer, own my place, love cooking dinner. Only thing is—my dog sleeps in the bed, non-negotiable.',
    pauseAfter: 0.25,
    shot: 'contestant',
    focusId: 'marcus',
    actions: { marcus: 'talkingCalm', claire: 'idle' },
    listenerEmotions: { claire: 'warm', host: 'intrigued' },
    gazeTargets: { marcus: 'claire', claire: 'marcus', host: 'marcus' },
  },
  {
    speakerId: 'claire',
    emotion: 'warm',
    text: 'Wait—I actually love dogs! Marcus, you’re safe. Keep your balloon!',
    pauseAfter: 0.25,
    shot: 'claire',
    actions: { claire: 'talkingCalm', marcus: 'idle' },
    listenerEmotions: { marcus: 'amused', host: 'warm' },
    gazeTargets: { claire: 'marcus', marcus: 'claire', host: 'marcus' },
  },
  // --- #5 DEREK ---
  {
    speakerId: 'derek',
    emotion: 'deadpan',
    text: 'I’m Derek. I have a great job, no debt, no pets. But watching you eliminate two guys in thirty seconds gave me anxiety. I’m out.',
    pauseAfter: 0.45,
    shot: 'popShot',
    focusId: 'derek',
    popBalloonId: 'derek',
    poppedBy: 'Derek popped his own balloon!',
    popAtProgress: 0.84,
    actions: { derek: 'shrug', claire: 'handsUp' },
    listenerEmotions: { claire: 'shocked', host: 'amused', marcus: 'amused' },
    gazeTargets: { derek: 'claire', claire: 'derek', host: 'derek' },
  },
  // --- HOST OUTRO ---
  {
    speakerId: 'host',
    emotion: 'warm',
    text: 'And just like that, Marcus is the last man standing! Claire and Marcus, go enjoy that home-cooked dinner!',
    pauseAfter: 0.55,
    shot: 'wide',
    actions: { host: 'talkingEmphatic', marcus: 'handsUp', claire: 'idle' },
    listenerEmotions: { claire: 'amused', marcus: 'amused' },
    gazeTargets: { host: 'camera', claire: 'marcus', marcus: 'claire' },
  },
]

const INITIAL_PLACEMENTS: Record<
  string,
  { x: number; y: number; z: number; yaw: number; posture: PostureKey }
> = {
  host: { x: -3.0, y: 0, z: 0.55, yaw: 1.05, posture: 'standing' },
  claire: { x: -0.35, y: 0, z: 1.15, yaw: 2.75, posture: 'standing' },
  brad: { x: -2.2, y: 0, z: -1.1, yaw: 0.32, posture: 'standing' },
  tyler: { x: -1.1, y: 0, z: -1.3, yaw: 0.16, posture: 'standing' },
  liam: { x: 0.0, y: 0, z: -1.38, yaw: 0.0, posture: 'standing' },
  marcus: { x: 1.1, y: 0, z: -1.3, yaw: -0.16, posture: 'standing' },
  derek: { x: 2.2, y: 0, z: -1.1, yaw: -0.32, posture: 'standing' },
}

interface RuntimeActorState {
  rig: ActorRig
  x: number
  y: number
  z: number
  yaw: number
  posture: PostureKey
  blinkTimer: number
  blinkValue: number
}

export default function DatingShow3DPage() {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const voiceEngineRef = useRef<EdgeVoiceEngine | null>(null)
  const stageRef = useRef<StudioStageHandle | null>(null)
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null)
  const audioDestRef = useRef<MediaStreamAudioDestinationNode | null>(null)

  const [beatIndex, setBeatIndex] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [isPreparing, setIsPreparing] = useState(false)
  const [isRecording, setIsRecording] = useState(false)
  const [statusMsg, setStatusMsg] = useState('Ready — hit Play Show (or Record Dual 1080p + 720p).')
  const [poppedIds, setPoppedIds] = useState<Record<string, boolean>>({})
  const [popBanner, setPopBanner] = useState<string | null>(null)

  const beatIndexRef = useRef(0)
  const isPlayingRef = useRef(false)
  const isRecordingRef = useRef(false)
  const popBannerRef = useRef<string | null>(null)
  const runTokenRef = useRef(0)

  const activeSpeakerRef = useRef<string | null>(null)
  const activeClipRef = useRef<{
    events: Array<{ start: number; end: number; viseme: VisemeKey; isStressedVowel: boolean }>
    audioStartTime: number
    duration: number
    popTriggered: boolean
  } | null>(null)

  const runtimeActorsRef = useRef<Record<string, RuntimeActorState>>({})
  const controlsRef = useRef<OrbitControls | null>(null)

  // Dual 1080p landscape + 720p vertical recorder refs (ArenaRecorder pattern)
  const recRefs = useRef<{
    landCanvas: HTMLCanvasElement | null
    landCtx: CanvasRenderingContext2D | null
    vertCanvas: HTMLCanvasElement | null
    vertCtx: CanvasRenderingContext2D | null
    landRec: MediaRecorder | null
    vertRec: MediaRecorder | null
    landChunks: Blob[]
    vertChunks: Blob[]
    clones: MediaStreamTrack[]
  }>({
    landCanvas: null,
    landCtx: null,
    vertCanvas: null,
    vertCtx: null,
    landRec: null,
    vertRec: null,
    landChunks: [],
    vertChunks: [],
    clones: [],
  })

  const camCutRef = useRef<{
    pos: THREE.Vector3
    target: THREE.Vector3
    pushDir: THREE.Vector3
    needsSnap: boolean
  }>({
    pos: new THREE.Vector3(-0.4, 1.85, 4.35),
    target: new THREE.Vector3(0.0, 1.18, -0.85),
    pushDir: new THREE.Vector3(0, 0, -0.05),
    needsSnap: true,
  })

  const castIds = useMemo(() => ['host', 'claire', 'brad', 'tyler', 'liam', 'marcus', 'derek'], [])

  const triggerBalloonPopNow = (balloonId: string, bannerText?: string) => {
    setPoppedIds((prev) => ({ ...prev, [balloonId]: true }))
    if (stageRef.current) {
      const b = stageRef.current.balloons[balloonId]
      if (b && b.visible) {
        stageRef.current.triggerBurst(balloonId)
        b.visible = false
      }
    }
    if (voiceEngineRef.current) {
      const ctx = voiceEngineRef.current.getAudioContext()
      playBalloonPopSfx(ctx, voiceEngineRef.current.getMasterOutputNode())
    }
    if (bannerText) {
      popBannerRef.current = bannerText
      setPopBanner(bannerText)
    }
  }

  const syncPastBalloons = (idx: number) => {
    const popped: Record<string, boolean> = {}
    for (let i = 0; i < idx; i++) {
      const p = DATING_SCRIPT[i]?.popBalloonId
      if (p) popped[p] = true
    }
    setPoppedIds(popped)
    popBannerRef.current = null
    setPopBanner(null)
    if (stageRef.current) {
      for (const [id, mesh] of Object.entries(stageRef.current.balloons)) {
        mesh.visible = !popped[id]
      }
    }
  }

  const applyBeatCamera = (beat: DatingBeat) => {
    const actors = runtimeActorsRef.current
    const focus = beat.focusId ? actors[beat.focusId] : null

    // 3D angled cameras (never flat dead-center)
    let pos = new THREE.Vector3(-0.45, 1.88, 4.45)
    let target = new THREE.Vector3(0.0, 1.18, -0.85)

    if (beat.shot === 'host' && actors.host) {
      const h = actors.host
      pos = new THREE.Vector3(h.x + 1.45, 1.52, h.z + 1.05)
      target = new THREE.Vector3(h.x, 1.32, h.z)
    } else if (beat.shot === 'claire' && actors.claire) {
      const c = actors.claire
      pos = new THREE.Vector3(c.x + 0.85, 1.48, c.z - 1.55)
      target = new THREE.Vector3(c.x, 1.32, c.z)
    } else if (beat.shot === 'contestant' && focus) {
      pos = new THREE.Vector3(focus.x + 0.45, 1.42, focus.z + 1.85)
      target = new THREE.Vector3(focus.x + 0.1, 1.34, focus.z)
    } else if (beat.shot === 'popShot' && focus) {
      pos = new THREE.Vector3(focus.x + 0.55, 1.46, focus.z + 1.55)
      target = new THREE.Vector3(focus.x + 0.18, 1.46, focus.z)
    }

    const pushDir = target.clone().sub(pos).normalize().multiplyScalar(0.05)
    camCutRef.current = { pos, target, pushDir, needsSnap: true }
  }

  const applyBeatSetup = (idx: number, immediatePopIfManual = false) => {
    const safeIdx = ((idx % DATING_SCRIPT.length) + DATING_SCRIPT.length) % DATING_SCRIPT.length
    const beat = DATING_SCRIPT[safeIdx]
    beatIndexRef.current = safeIdx
    setBeatIndex(safeIdx)
    syncPastBalloons(safeIdx)
    applyBeatCamera(beat)
    if (immediatePopIfManual && beat.popBalloonId) {
      triggerBalloonPopNow(beat.popBalloonId, beat.poppedBy)
    }
  }

  // Burn-in HUD helper for the dual 1080p + 720p canvases
  const drawCompositeFrame = (
    ctx: CanvasRenderingContext2D,
    webgl: HTMLCanvasElement,
    W: number,
    H: number,
    centerCrop: boolean
  ) => {
    if (centerCrop) {
      const srcW = webgl.width
      const srcH = webgl.height
      const cropW = Math.min(srcW, Math.round(srcH * (W / H)))
      const cropX = Math.round((srcW - cropW) / 2)
      ctx.drawImage(webgl, cropX, 0, cropW, srcH, 0, 0, W, H)
    } else {
      ctx.drawImage(webgl, 0, 0, W, H)
    }

    const beat = DATING_SCRIPT[beatIndexRef.current] ?? DATING_SCRIPT[0]
    const speakerName = SHOW_CAST[beat.speakerId]?.name ?? beat.speakerId

    if (popBannerRef.current) {
      ctx.save()
      const bw = Math.min(W - 48, 620)
      ctx.fillStyle = 'rgba(225, 29, 72, 0.92)'
      ctx.beginPath()
      ctx.roundRect((W - bw) / 2, 42, bw, 46, 23)
      ctx.fill()
      ctx.font = 'bold 20px sans-serif'
      ctx.fillStyle = '#ffffff'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(`POP! — ${popBannerRef.current}`, W / 2, 65)
      ctx.restore()
    }

    // Bottom subtitle card
    ctx.save()
    const cardW = Math.min(W - 48, 920)
    const cardH = 110
    const cx = (W - cardW) / 2
    const cy = H - cardH - 36
    ctx.fillStyle = 'rgba(0, 0, 0, 0.78)'
    ctx.beginPath()
    ctx.roundRect(cx, cy, cardW, cardH, 14)
    ctx.fill()
    ctx.font = 'bold 18px sans-serif'
    ctx.fillStyle = '#fb7185'
    ctx.textAlign = 'center'
    ctx.fillText(speakerName.toUpperCase(), W / 2, cy + 28)
    ctx.font = '600 22px sans-serif'
    ctx.fillStyle = '#ffffff'
    ctx.fillText(beat.text.slice(0, 78), W / 2, cy + 62, cardW - 40)
    if (beat.text.length > 78) {
      ctx.fillText(beat.text.slice(78, 156), W / 2, cy + 90, cardW - 40)
    }
    ctx.restore()
  }

  const downloadBlob = (chunks: Blob[], mime: string, name: string) => {
    if (chunks.length === 0) return
    const ext = mime.includes('webm') ? 'webm' : 'mp4'
    const url = URL.createObjectURL(new Blob(chunks, { type: mime }))
    const a = document.createElement('a')
    a.href = url
    a.download = `${name}.${ext}`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    setTimeout(() => URL.revokeObjectURL(url), 8000)
  }

  const startDualRecording = () => {
    if (isRecordingRef.current || !voiceEngineRef.current) return
    const engine = voiceEngineRef.current
    const audioCtx = engine.getAudioContext()

    if (!audioDestRef.current) {
      const dest = audioCtx.createMediaStreamDestination()
      engine.getMasterOutputNode().connect(dest)
      audioDestRef.current = dest
    }

    const landCanvas = document.createElement('canvas')
    landCanvas.width = 1920
    landCanvas.height = 1080
    const landCtx = landCanvas.getContext('2d')!

    const vertCanvas = document.createElement('canvas')
    vertCanvas.width = 720
    vertCanvas.height = 1280
    const vertCtx = vertCanvas.getContext('2d')!

    const audioTracks = audioDestRef.current.stream.getAudioTracks()
    const clones = audioTracks.map((t) => t.clone())

    const mime =
      ['video/mp4;codecs=avc1,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm'].find((m) =>
        MediaRecorder.isTypeSupported(m)
      ) ?? ''

    const landStream = new MediaStream([...landCanvas.captureStream(30).getVideoTracks(), ...audioTracks])
    const vertStream = new MediaStream([...vertCanvas.captureStream(30).getVideoTracks(), ...clones])

    const landChunks: Blob[] = []
    const vertChunks: Blob[] = []
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)

    const landRec = new MediaRecorder(landStream, {
      videoBitsPerSecond: 14_000_000,
      ...(mime ? { mimeType: mime } : {}),
    })
    landRec.ondataavailable = (e) => e.data.size > 0 && landChunks.push(e.data)
    landRec.onstop = () => downloadBlob(landChunks, landRec.mimeType || mime, `pop-1080p-${stamp}`)

    const vertRec = new MediaRecorder(vertStream, {
      videoBitsPerSecond: 9_000_000,
      ...(mime ? { mimeType: mime } : {}),
    })
    vertRec.ondataavailable = (e) => e.data.size > 0 && vertChunks.push(e.data)
    vertRec.onstop = () =>
      setTimeout(() => downloadBlob(vertChunks, vertRec.mimeType || mime, `pop-720p-vertical-${stamp}`), 350)

    recRefs.current = { landCanvas, landCtx, vertCanvas, vertCtx, landRec, vertRec, landChunks, vertChunks, clones }
    isRecordingRef.current = true
    setIsRecording(true)
    landRec.start(250)
    vertRec.start(250)
  }

  const stopDualRecording = () => {
    if (!isRecordingRef.current) return
    isRecordingRef.current = false
    setIsRecording(false)
    const r = recRefs.current
    if (r.landRec && r.landRec.state !== 'inactive') r.landRec.stop()
    if (r.vertRec && r.vertRec.state !== 'inactive') r.vertRec.stop()
    r.clones.forEach((t) => t.stop())
  }

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const getSize = () => ({
      w: Math.max(container.clientWidth || window.innerWidth, 320),
      h: Math.max(container.clientHeight || window.innerHeight - 52, 240),
    })
    const { w: initW, h: initH } = getSize()

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x090d16)
    scene.fog = new THREE.FogExp2(0x090d16, 0.055)

    const camera = new THREE.PerspectiveCamera(42, initW / initH, 0.1, 60)
    camera.position.copy(camCutRef.current.pos)
    camera.lookAt(camCutRef.current.target)

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.setSize(initW, initH)
    renderer.domElement.style.display = 'block'
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.12
    container.appendChild(renderer.domElement)
    rendererRef.current = renderer

    // RoomEnvironment gives real 3D specular highlights on skin, suits, and balloons
    const pmrem = new THREE.PMREMGenerator(renderer)
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environment = envTex

    // OrbitControls enabled when paused so you can inspect the 3D stage freely
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.target.copy(camCutRef.current.target)
    controlsRef.current = controls

    // 3D Studio 3-point lighting (Key + Rim + Cool Fill)
    scene.add(new THREE.HemisphereLight(0xdbeafe, 0x0f172a, 0.45))

    const keyLight = new THREE.DirectionalLight(0xfff1e0, 2.2)
    keyLight.position.set(3.2, 5.5, 4.5)
    keyLight.castShadow = true
    keyLight.shadow.mapSize.set(1024, 1024)
    const d = 5.5
    keyLight.shadow.camera.left = -d
    keyLight.shadow.camera.right = d
    keyLight.shadow.camera.top = d
    keyLight.shadow.camera.bottom = -d
    scene.add(keyLight)

    const rimLight = new THREE.SpotLight(0x38bdf8, 4.5, 14, Math.PI / 3, 0.55, 1)
    rimLight.position.set(-3.8, 3.8, -3.2)
    rimLight.target.position.set(0, 1.2, -1.0)
    scene.add(rimLight)
    scene.add(rimLight.target)

    const stage = build3DStudioSet(scene)
    stageRef.current = stage

    const actors: Record<string, RuntimeActorState> = {}
    for (const id of castIds) {
      const bp = SHOW_CAST[id]
      if (!bp) continue
      const rig = buildActor(scene, bp)
      if (id === 'host') attachHostMic(rig)
      const p = INITIAL_PLACEMENTS[id]
      rig.setPlacement(p.x, p.y, p.z, p.yaw)
      actors[id] = {
        rig,
        x: p.x,
        y: p.y,
        z: p.z,
        yaw: p.yaw,
        posture: p.posture,
        blinkTimer: 1.5 + Math.random() * 2.5,
        blinkValue: 0,
      }
    }
    runtimeActorsRef.current = actors

    const engine = new EdgeVoiceEngine()
    voiceEngineRef.current = engine

    const handleResize = () => {
      const { w, h } = getSize()
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setSize(w, h)
    }

    const resizeObserver = new ResizeObserver(handleResize)
    resizeObserver.observe(container)
    window.addEventListener('resize', handleResize)

    let rafId = 0
    let lastNow = performance.now()
    const startTime = lastNow

    const computeGaze = (actorId: string, beat: DatingBeat) => {
      const actor = actors[actorId]
      if (!actor) return { yaw: 0, pitch: 0 }
      const targetKey = beat.gazeTargets?.[actorId]
      if (!targetKey || targetKey === 'camera') return { yaw: 0, pitch: 0 }
      const targetActor = actors[targetKey]
      if (!targetActor) return { yaw: 0, pitch: 0 }

      const dx = targetActor.x - actor.x
      const dz = targetActor.z - actor.z
      const worldYaw = Math.atan2(dx, dz)
      const relYaw = Math.atan2(Math.sin(worldYaw - actor.yaw), Math.cos(worldYaw - actor.yaw))
      return { yaw: relYaw, pitch: 0 }
    }

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate)
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000))
      lastNow = now
      const elapsed = (now - startTime) / 1000

      stage.updateBursts(dt)
      Object.entries(stage.balloons).forEach(([_id, bGroup], i) => {
        if (bGroup.visible) {
          bGroup.position.y = 1.82 + Math.sin(elapsed * 2.2 + i * 1.1) * 0.04
        }
      })

      const currentBeat = DATING_SCRIPT[beatIndexRef.current] ?? DATING_SCRIPT[0]
      const speakerId = activeSpeakerRef.current
      const clipData = activeClipRef.current
      const audioNow = engine.getCurrentAudioTime()

      if (isPlayingRef.current && clipData && currentBeat.popBalloonId && !clipData.popTriggered) {
        const progress = Math.max(0, audioNow - clipData.audioStartTime) / Math.max(0.1, clipData.duration)
        if (progress >= (currentBeat.popAtProgress ?? 0.5)) {
          clipData.popTriggered = true
          triggerBalloonPopNow(currentBeat.popBalloonId, currentBeat.poppedBy)
        }
      }

      for (const id of castIds) {
        const st = actors[id]
        if (!st) continue

        st.blinkTimer -= dt
        if (st.blinkTimer <= 0) {
          st.blinkValue = Math.min(1, st.blinkValue + dt * 11)
          if (st.blinkValue >= 1) st.blinkTimer = 2.0 + Math.random() * 3.0
        } else {
          st.blinkValue = Math.max(0, st.blinkValue - dt * 9)
        }

        const isSpeaking = Boolean(isPlayingRef.current && speakerId === id && clipData)
        let pose: VisemePose = VISEME_POSES.sil
        let speechEnergy = 0

        if (isSpeaking && clipData) {
          const tInClip = Math.max(0, audioNow - clipData.audioStartTime)
          const ev = clipData.events.find((e) => tInClip >= e.start && tInClip <= e.end)
          if (ev) {
            pose = VISEME_POSES[ev.viseme] ?? VISEME_POSES.sil
            speechEnergy = ev.viseme === 'sil' ? 0.15 : ev.isStressedVowel ? 1.0 : 0.72
          }
        }

        const emotion: EmotionKey = isSpeaking
          ? currentBeat.emotion
          : currentBeat.listenerEmotions?.[id] ?? 'neutral'
        const action = currentBeat.actions?.[id] ?? (isSpeaking ? 'talkingCalm' : 'idle')
        const { yaw: gazeYaw, pitch: gazePitch } = computeGaze(id, currentBeat)

        st.rig.updateActing({
          time: elapsed,
          dt,
          pose,
          isSpeaking,
          isPreparingToSpeak: false,
          posture: st.posture,
          emotion,
          action,
          moveSpeed: 0,
          speechEnergy,
          blink: st.blinkValue,
          lookX: 0,
          lookY: 0,
          gazeYaw,
          gazePitch,
        })
      }

      // Use TV camera cuts while playing; allow free 3D OrbitControls when paused
      controls.enabled = !isPlayingRef.current
      if (isPlayingRef.current || camCutRef.current.needsSnap) {
        if (camCutRef.current.needsSnap) {
          camera.position.copy(camCutRef.current.pos)
          controls.target.copy(camCutRef.current.target)
          camera.lookAt(camCutRef.current.target)
          camCutRef.current.needsSnap = false
        } else {
          camera.position.addScaledVector(camCutRef.current.pushDir, dt)
          camera.lookAt(camCutRef.current.target)
        }
      } else {
        controls.update()
      }

      renderer.render(scene, camera)

      // Feed dual 1080p + 720p vertical canvases when recording
      if (isRecordingRef.current && recRefs.current.landCtx && recRefs.current.vertCtx) {
        drawCompositeFrame(recRefs.current.landCtx, renderer.domElement, 1920, 1080, false)
        drawCompositeFrame(recRefs.current.vertCtx, renderer.domElement, 720, 1280, true)
      }
    }

    rafId = requestAnimationFrame(animate)

    return () => {
      cancelAnimationFrame(rafId)
      stopDualRecording()
      resizeObserver.disconnect()
      window.removeEventListener('resize', handleResize)
      controls.dispose()
      pmrem.dispose()
      envTex.dispose()
      engine.dispose()
      Object.values(actors).forEach((a) => a.rig.dispose())
      stage.dispose()
      renderer.dispose()
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement)
      }
    }
  }, [castIds])

  const stopPlayback = () => {
    runTokenRef.current += 1
    isPlayingRef.current = false
    setIsPlaying(false)
    activeSpeakerRef.current = null
    activeClipRef.current = null
    voiceEngineRef.current?.stop()
    setStatusMsg('Paused — drag with mouse to orbit the 3D stage.')
  }

  const playFromBeat = async (startIdx: number, autoRecord = false) => {
    const engine = voiceEngineRef.current
    if (!engine) return

    stopPlayback()
    const token = runTokenRef.current
    isPlayingRef.current = true
    setIsPlaying(true)
    setIsPreparing(true)

    const items = DATING_SCRIPT.map((beat) => {
      const bp = SHOW_CAST[beat.speakerId]
      const voiceId = SHOW_VOICES[beat.speakerId] ?? 'en-US-BrianMultilingualNeural'
      const rate = beat.voiceOverride?.rate ?? bp?.voice.rate ?? 1.0
      return { text: beat.text, voiceId, rate, audioUrl: beat.audioUrl }
    })

    const ok = await engine.preRenderBatch(
      items,
      (_done, _total, msg) => {
        if (runTokenRef.current === token) setStatusMsg(msg)
      },
      () => runTokenRef.current !== token
    )

    setIsPreparing(false)
    if (!ok || runTokenRef.current !== token) return

    if (autoRecord) startDualRecording()

    for (let idx = startIdx; idx < DATING_SCRIPT.length; idx++) {
      if (runTokenRef.current !== token) return
      applyBeatSetup(idx, false)
      const beat = DATING_SCRIPT[idx]
      const bp = SHOW_CAST[beat.speakerId]
      const voiceId = SHOW_VOICES[beat.speakerId] ?? 'en-US-BrianMultilingualNeural'
      const rate = beat.voiceOverride?.rate ?? bp?.voice.rate ?? 1.0

      setStatusMsg(`Beat ${idx + 1}/${DATING_SCRIPT.length} — ${bp?.name ?? beat.speakerId}`)

      const clip = beat.audioUrl
        ? await engine.loadAudioUrl(beat.audioUrl, beat.text)
        : await engine.synthesize(beat.text, voiceId, rate)

      if (runTokenRef.current !== token) return

      await new Promise<void>((resolve) => {
        engine.playClip(
          clip,
          (audioStartTime) => {
            activeSpeakerRef.current = beat.speakerId
            activeClipRef.current = {
              events: clip.timeline.events,
              audioStartTime,
              duration: clip.buffer.duration,
              popTriggered: false,
            }
          },
          () => {
            if (beat.popBalloonId && activeClipRef.current && !activeClipRef.current.popTriggered) {
              triggerBalloonPopNow(beat.popBalloonId, beat.poppedBy)
            }
            activeSpeakerRef.current = null
            activeClipRef.current = null
            resolve()
          }
        )
      })

      if (runTokenRef.current !== token) return
      if (beat.pauseAfter > 0) {
        await new Promise((r) => setTimeout(r, beat.pauseAfter * 1000))
      }
    }

    if (runTokenRef.current === token) {
      isPlayingRef.current = false
      setIsPlaying(false)
      if (isRecordingRef.current) stopDualRecording()
      setStatusMsg('Episode finished!')
    }
  }

  const activeBeat = DATING_SCRIPT[beatIndex] ?? DATING_SCRIPT[0]

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-neutral-950 text-neutral-100">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-neutral-800 bg-neutral-900 px-4 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isPreparing}
            onClick={() => (isPlaying ? stopPlayback() : void playFromBeat(beatIndex, false))}
            className="rounded bg-rose-500 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-rose-400 disabled:opacity-50"
          >
            {isPreparing ? 'Preparing Voices…' : isPlaying ? 'Pause' : 'Play Show'}
          </button>

          <button
            type="button"
            disabled={isPreparing}
            onClick={() => (isRecording ? stopDualRecording() : void playFromBeat(0, true))}
            className={`rounded px-3 py-1.5 text-sm font-semibold ${
              isRecording
                ? 'bg-red-600 text-white hover:bg-red-500'
                : 'border border-rose-500/60 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
            } disabled:opacity-50`}
          >
            {isRecording ? 'Stop & Save Dual MP4' : 'Rec 1080p + 720p'}
          </button>

          <button
            type="button"
            onClick={() => {
              stopPlayback()
              applyBeatSetup(beatIndex - 1, false)
            }}
            className="rounded border border-neutral-700 bg-neutral-800 px-2.5 py-1.5 text-sm hover:bg-neutral-700"
          >
            Prev
          </button>

          <button
            type="button"
            onClick={() => {
              stopPlayback()
              applyBeatSetup(beatIndex + 1, true)
            }}
            className="rounded border border-neutral-700 bg-neutral-800 px-2.5 py-1.5 text-sm hover:bg-neutral-700"
          >
            Next
          </button>

          <div className="ml-1 flex items-center gap-1 text-xs">
            {MEN_SPOTS.map((m) => (
              <span
                key={m.id}
                className={`rounded px-2 py-0.5 font-medium ${
                  poppedIds[m.id]
                    ? 'bg-neutral-800 text-neutral-500 line-through'
                    : 'bg-rose-500/20 text-rose-300'
                }`}
              >
                {SHOW_CAST[m.id]?.name}
              </span>
            ))}
          </div>
        </div>

        <div className="text-xs text-neutral-300">{statusMsg}</div>
      </div>

      <div ref={containerRef} className="relative min-h-0 flex-1 overflow-hidden">
        {popBanner && (
          <div className="pointer-events-none absolute inset-x-0 top-5 z-10 flex justify-center px-4">
            <div className="rounded-full border border-rose-400/50 bg-rose-600/90 px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-white shadow-lg">
              POP! — {popBanner}
            </div>
          </div>
        )}

        <div className="pointer-events-none absolute inset-x-0 bottom-5 z-10 flex justify-center px-4">
          <div className="max-w-2xl rounded-lg border border-white/10 bg-black/75 px-4 py-2.5 text-center backdrop-blur-sm">
            <div className="text-xs font-bold uppercase tracking-wider text-rose-400">
              {SHOW_CAST[activeBeat.speakerId]?.name ?? activeBeat.speakerId} · Beat{' '}
              {beatIndex + 1}/{DATING_SCRIPT.length}
            </div>
            <p className="mt-1 text-sm leading-snug text-white">{activeBeat.text}</p>
          </div>
        </div>
      </div>
    </div>
  )
}