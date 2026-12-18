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
// EVERYDAY CAST (MARCUS + FRIENDS / STRANGERS)
// ============================================================================
const CAST: Record<string, ActorBlueprint> = {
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
    outfit: { style: 'studioJacket', topHex: 0x065f46, innerHex: 0xf8fafc, bottomHex: 0x111827, shoeHex: 0x1c1917, metalHex: 0xd4af37 },
    accessories: { watch: true },
    voice: { pitch: 0.96, rate: 1.01, preferredNames: ['andrew'] },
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
  chloe: {
    id: 'chloe',
    name: 'Chloe',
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
    voice: { pitch: 0.95, rate: 0.99, preferredNames: ['ryan'] },
  },
}

const VOICES: Record<string, string> = {
  marcus: 'en-US-AndrewMultilingualNeural',
  claire: 'en-US-AvaMultilingualNeural',
  chloe: 'en-US-EmmaMultilingualNeural',
  brad: 'en-US-BrianMultilingualNeural',
  tyler: 'en-US-GuyNeural',
  derek: 'en-GB-RyanNeural',
}

function playPunchlineBoomSfx(ctx: AudioContext, destNode: AudioNode) {
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  const now = ctx.currentTime
  osc.type = 'sine'
  osc.frequency.setValueAtTime(135, now)
  osc.frequency.exponentialRampToValueAtTime(36, now + 0.35)
  gain.gain.setValueAtTime(0.65, now)
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42)
  osc.connect(gain)
  gain.connect(destNode)
  osc.start(now)
  osc.stop(now + 0.45)
}

// ============================================================================
// DYNAMIC 3D EVERYDAY SETS (BUS, CAFE, GYM, GROCERY, OFFICE, STREET)
// ============================================================================
type EnvType = 'bus' | 'cafe' | 'gym' | 'grocery' | 'office' | 'street'

function buildEverydaySet(scene: THREE.Scene, env: EnvType): { dispose: () => void } {
  const group = new THREE.Group()
  scene.add(group)

  const addBox = (
    w: number,
    h: number,
    d: number,
    color: number,
    x: number,
    y: number,
    z: number,
    roughness = 0.5,
    metalness = 0.1
  ) => {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshStandardMaterial({ color, roughness, metalness })
    )
    mesh.position.set(x, y, z)
    mesh.castShadow = true
    mesh.receiveShadow = true
    group.add(mesh)
    return mesh
  }

  if (env === 'bus') {
    scene.background = new THREE.Color(0x131926)
    addBox(3.4, 0.1, 10, 0x262b33, 0, -0.05, 0, 0.7)
    addBox(0.12, 2.5, 10, 0x334155, -1.7, 1.25, 0, 0.4, 0.3)
    addBox(0.12, 2.5, 10, 0x334155, 1.7, 1.25, 0, 0.4, 0.3)
    addBox(3.5, 0.12, 10, 0x1e293b, 0, 2.55, 0, 0.5)
    for (let z = -3.5; z <= 3.5; z += 1.75) {
      addBox(0.05, 0.95, 1.4, 0x38bdf8, -1.62, 1.65, z, 0.1, 0.2)
      addBox(0.05, 0.95, 1.4, 0x38bdf8, 1.62, 1.65, z, 0.1, 0.2)
    }
    for (let z = -3.2; z <= 2.4; z += 1.35) {
      addBox(0.75, 0.45, 0.55, 0x1d4ed8, -1.2, 0.24, z, 0.8)
      addBox(0.75, 0.75, 0.12, 0x1e40af, -1.2, 0.65, z - 0.24, 0.8)
      addBox(0.75, 0.45, 0.55, 0x1d4ed8, 1.2, 0.24, z, 0.8)
      addBox(0.75, 0.75, 0.12, 0x1e40af, 1.2, 0.65, z - 0.24, 0.8)
    }
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.25, metalness: 0.7 })
    for (const z of [-2.0, 0.2, 2.2]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 2.5, 10), poleMat)
      pole.position.set(-0.72, 1.25, z)
      group.add(pole)
    }
    const topRail = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 8.5, 10), poleMat)
    topRail.rotation.x = Math.PI / 2
    topRail.position.set(-0.72, 2.18, 0)
    group.add(topRail)
  } else if (env === 'cafe') {
    scene.background = new THREE.Color(0x1f1612)
    addBox(12, 0.1, 12, 0x3b2618, 0, -0.05, 0, 0.6)
    addBox(12, 4.2, 0.2, 0x291d18, 0, 2.0, -2.6, 0.8)
    addBox(4.8, 1.02, 0.9, 0x5c3a21, 0, 0.51, -1.45, 0.45)
    addBox(4.9, 0.06, 1.0, 0xe2e8f0, 0, 1.04, -1.45, 0.2)
    addBox(0.85, 0.55, 0.5, 0x94a3b8, -1.1, 1.35, -1.5, 0.2, 0.85)
    addBox(2.4, 1.1, 0.06, 0x111827, 0.2, 2.45, -2.46, 0.9)
    addBox(0.9, 0.05, 0.9, 0x78350f, 2.1, 0.76, 0.6, 0.4)
    addBox(0.08, 0.76, 0.08, 0x1f2937, 2.1, 0.38, 0.6, 0.4, 0.6)
  } else if (env === 'gym') {
    scene.background = new THREE.Color(0x0f172a)
    addBox(14, 0.1, 14, 0x18181b, 0, -0.05, 0, 0.85)
    addBox(14, 4.2, 0.2, 0x1e293b, 0, 2.0, -2.8, 0.7)
    addBox(6.5, 2.2, 0.05, 0x64748b, 0, 1.5, -2.68, 0.08, 0.9)
    addBox(2.8, 0.85, 0.55, 0x0f172a, -2.2, 0.42, -2.0, 0.4, 0.7)
    addBox(0.1, 2.4, 0.1, 0xdc2626, 1.4, 1.2, -1.8, 0.3, 0.7)
    addBox(0.1, 2.4, 0.1, 0xdc2626, 2.8, 1.2, -1.8, 0.3, 0.7)
    const bar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 2.2, 12),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.9, roughness: 0.2 })
    )
    bar.rotation.z = Math.PI / 2
    bar.position.set(2.1, 1.45, -1.8)
    group.add(bar)
    addBox(1.3, 0.12, 0.4, 0x09090b, 2.1, 0.48, -1.1, 0.6)
  } else if (env === 'grocery') {
    scene.background = new THREE.Color(0x18202c)
    addBox(14, 0.1, 14, 0xcbd5e1, 0, -0.05, 0, 0.3)
    addBox(6.0, 2.4, 0.6, 0x334155, 0, 1.2, -2.5, 0.5)
    const boxColors = [0xef4444, 0xf59e0b, 0x10b981, 0x3b82f6, 0xec4899]
    for (let i = 0; i < 10; i++) {
      addBox(0.38, 0.42, 0.25, boxColors[i % boxColors.length], -2.2 + i * 0.48, 1.65, -2.2, 0.4)
      addBox(0.38, 0.38, 0.25, boxColors[(i + 2) % boxColors.length], -2.2 + i * 0.48, 1.05, -2.2, 0.4)
    }
    addBox(2.4, 0.88, 0.75, 0x1e293b, 0.4, 0.44, -0.95, 0.4)
    addBox(1.8, 0.04, 0.55, 0x09090b, 0.2, 0.9, -0.95, 0.8)
  } else if (env === 'office') {
    scene.background = new THREE.Color(0x111827)
    addBox(14, 0.1, 14, 0x334155, 0, -0.05, 0, 0.25, 0.2)
    addBox(14, 4.4, 0.2, 0x1e293b, 0, 2.1, -2.7, 0.5)
    addBox(1.8, 2.5, 0.08, 0x94a3b8, 0, 1.25, -2.58, 0.25, 0.85)
    addBox(0.04, 2.5, 0.1, 0x0f172a, 0, 1.25, -2.56, 0.5)
    addBox(2.2, 1.0, 0.75, 0x0f172a, -2.4, 0.5, -1.6, 0.3, 0.2)
    addBox(0.6, 0.38, 0.05, 0x38bdf8, -2.4, 1.22, -1.6, 0.1, 0.3)
  } else {
    scene.background = new THREE.Color(0x0b1120)
    addBox(16, 0.12, 5.5, 0x475569, 0, -0.06, -0.5, 0.85)
    addBox(16, 0.05, 8.0, 0x1e293b, 0, -0.14, 5.0, 0.9)
    addBox(3.4, 0.1, 1.3, 0x0f172a, 0, 2.5, -1.8, 0.4, 0.6)
    addBox(3.2, 2.3, 0.08, 0x38bdf8, 0, 1.25, -2.35, 0.15, 0.3)
    addBox(2.2, 0.08, 0.45, 0x78350f, 0, 0.5, -1.9, 0.6)
    const lamp = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.07, 3.8, 10),
      new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.3 })
    )
    lamp.position.set(2.5, 1.9, -1.6)
    group.add(lamp)
  }

  return {
    dispose: () => {
      scene.remove(group)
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
// 12 CONTINUOUS EVERYDAY SCENES (6 MENACE COMEBACKS + 6 CHICK MAGNET)
// ============================================================================
type ShotType = 'wide' | 'speaker' | 'marcus'

interface EverydayBeat extends ScriptBeat {
  shot: ShotType
  focusId?: string
  bannerText?: string
  bannerAtProgress?: number
}

interface EverydayScene {
  title: string
  env: EnvType
  placements: Record<string, { x: number; y: number; z: number; yaw: number; posture: PostureKey }>
  beats: EverydayBeat[]
}

const EVERYDAY_SCENES: EverydayScene[] = [
  // --- PART 1: ABSOLUTE MENACE / KING OF COMEBACKS (6 SCENES) ---
  {
    title: 'Scene 1/12 · City Bus Seat Check',
    env: 'bus',
    placements: {
      marcus: { x: -0.25, y: 0, z: -0.2, yaw: 0.5, posture: 'standing' },
      brad: { x: 0.45, y: 0, z: 0.35, yaw: -2.5, posture: 'standing' },
      claire: { x: -0.55, y: 0, z: 0.9, yaw: 2.8, posture: 'standing' },
    },
    beats: [
      {
        speakerId: 'brad',
        emotion: 'angry',
        text: 'Yo, move back—you’re standing way too close to me on this bus. Do I look like I want to share air with you?',
        pauseAfter: 0.2,
        shot: 'speaker',
        focusId: 'brad',
        actions: { brad: 'wagFinger', marcus: 'crossedArms' },
        listenerEmotions: { marcus: 'deadpan', claire: 'shocked' },
        gazeTargets: { brad: 'marcus', marcus: 'brad', claire: 'brad' },
      },
      {
        speakerId: 'marcus',
        emotion: 'deadpan',
        text: 'Relax, Brad. If you wanted private air, you would’ve bought a car instead of fighting for legroom on the forty-two.',
        pauseAfter: 0.25,
        shot: 'marcus',
        focusId: 'marcus',
        bannerText: 'VIOLATION ON ROUTE 42',
        bannerAtProgress: 0.72,
        actions: { marcus: 'talkingCalm', brad: 'handsUp' },
        listenerEmotions: { brad: 'shocked', claire: 'amused' },
        gazeTargets: { marcus: 'brad', brad: 'marcus', claire: 'marcus' },
      },
      {
        speakerId: 'brad',
        emotion: 'angry',
        text: 'Watch your mouth! My car is in the shop!',
        pauseAfter: 0.15,
        shot: 'speaker',
        focusId: 'brad',
        actions: { brad: 'talkingEmphatic' },
        listenerEmotions: { marcus: 'amused', claire: 'amused' },
        gazeTargets: { brad: 'marcus', marcus: 'brad', claire: 'brad' },
      },
      {
        speakerId: 'marcus',
        emotion: 'amused',
        text: 'Yeah, the dealership shop—because you haven’t paid for it yet. Hold the yellow pole and humble yourself.',
        pauseAfter: 0.55,
        shot: 'wide',
        focusId: 'marcus',
        actions: { marcus: 'pointTo', brad: 'rubTemples', claire: 'idle' },
        listenerEmotions: { brad: 'guilty', claire: 'amused' },
        gazeTargets: { marcus: 'brad', brad: 'marcus', claire: 'marcus' },
      },
    ],
  },
  {
    title: 'Scene 2/12 · Coffee Shop Line Cutter',
    env: 'cafe',
    placements: {
      marcus: { x: -0.45, y: 0, z: 0.2, yaw: 0.7, posture: 'standing' },
      claire: { x: 0.45, y: 0, z: 0.05, yaw: -1.1, posture: 'standing' },
      chloe: { x: 0.0, y: 0, z: -2.05, yaw: 0.0, posture: 'standing' },
    },
    beats: [
      {
        speakerId: 'claire',
        emotion: 'deadpan',
        text: 'Excuse me, I’m cutting in front of you. I have eighty thousand followers and I’m late for a brunch shoot.',
        pauseAfter: 0.2,
        shot: 'speaker',
        focusId: 'claire',
        actions: { claire: 'crossedArms', marcus: 'idle' },
        listenerEmotions: { marcus: 'deadpan', chloe: 'shocked' },
        gazeTargets: { claire: 'marcus', marcus: 'claire', chloe: 'claire' },
      },
      {
        speakerId: 'marcus',
        emotion: 'warm',
        text: 'Eighty thousand followers? That’s crazy—and not a single one of them could pick up your iced latte for you?',
        pauseAfter: 0.25,
        shot: 'marcus',
        focusId: 'marcus',
        bannerText: 'INFLUENCER HUMBLED',
        bannerAtProgress: 0.75,
        actions: { marcus: 'talkingCalm', claire: 'handsUp' },
        listenerEmotions: { claire: 'shocked', chloe: 'amused' },
        gazeTargets: { marcus: 'claire', claire: 'marcus', chloe: 'marcus' },
      },
      {
        speakerId: 'claire',
        emotion: 'angry',
        text: 'Do you even know who I am?!',
        pauseAfter: 0.15,
        shot: 'speaker',
        focusId: 'claire',
        actions: { claire: 'wagFinger' },
        listenerEmotions: { marcus: 'amused', chloe: 'amused' },
        gazeTargets: { claire: 'marcus', marcus: 'claire', chloe: 'claire' },
      },
      {
        speakerId: 'marcus',
        emotion: 'deadpan',
        text: 'Yeah—you’re the person standing at the back of the line in three seconds. Chloe, make mine a double espresso.',
        pauseAfter: 0.55,
        shot: 'wide',
        focusId: 'marcus',
        actions: { marcus: 'pointTo', claire: 'rubTemples', chloe: 'talkingCalm' },
        listenerEmotions: { claire: 'angry', chloe: 'amused' },
        gazeTargets: { marcus: 'chloe', claire: 'marcus', chloe: 'marcus' },
      },
    ],
  },
  {
    title: 'Scene 3/12 · Gym Bro Bench Hog',
    env: 'gym',
    placements: {
      marcus: { x: -0.5, y: 0, z: 0.15, yaw: 0.85, posture: 'standing' },
      tyler: { x: 0.55, y: 0, z: 0.15, yaw: -0.85, posture: 'standing' },
      derek: { x: 0.0, y: 0, z: -1.1, yaw: 0.0, posture: 'standing' },
    },
    beats: [
      {
        speakerId: 'tyler',
        emotion: 'amused',
        text: 'Bro, step off the bench. I’m filming a fitness reel and you don’t really match the aesthetic of my channel.',
        pauseAfter: 0.2,
        shot: 'speaker',
        focusId: 'tyler',
        actions: { tyler: 'pointTo', marcus: 'crossedArms' },
        listenerEmotions: { marcus: 'amused', derek: 'shocked' },
        gazeTargets: { tyler: 'marcus', marcus: 'tyler', derek: 'tyler' },
      },
      {
        speakerId: 'marcus',
        emotion: 'deadpan',
        text: 'Tyler, you’ve been resting between sets for twenty-five minutes. Your channel isn’t fitness, it’s a podcast.',
        pauseAfter: 0.25,
        shot: 'marcus',
        focusId: 'marcus',
        bannerText: 'GYM BRO COOKED',
        bannerAtProgress: 0.72,
        actions: { marcus: 'talkingCalm', tyler: 'handsUp' },
        listenerEmotions: { tyler: 'shocked', derek: 'amused' },
        gazeTargets: { marcus: 'tyler', tyler: 'marcus', derek: 'marcus' },
      },
      {
        speakerId: 'tyler',
        emotion: 'angry',
        text: 'Bro, I lift heavy! Look at these arms!',
        pauseAfter: 0.15,
        shot: 'speaker',
        focusId: 'tyler',
        actions: { tyler: 'talkingEmphatic' },
        listenerEmotions: { marcus: 'deadpan', derek: 'amused' },
        gazeTargets: { tyler: 'marcus', marcus: 'tyler', derek: 'tyler' },
      },
      {
        speakerId: 'marcus',
        emotion: 'amused',
        text: 'The only heavy thing you lifted today is that tripod. Move it before I bench-press you and the ring light.',
        pauseAfter: 0.55,
        shot: 'wide',
        focusId: 'marcus',
        actions: { marcus: 'shrug', tyler: 'rubTemples', derek: 'handsUp' },
        listenerEmotions: { tyler: 'guilty', derek: 'amused' },
        gazeTargets: { marcus: 'tyler', tyler: 'marcus', derek: 'marcus' },
      },
    ],
  },
  {
    title: 'Scene 4/12 · Express Lane Police',
    env: 'grocery',
    placements: {
      marcus: { x: -0.45, y: 0, z: 0.35, yaw: 0.8, posture: 'standing' },
      claire: { x: 0.55, y: 0, z: 0.35, yaw: -0.8, posture: 'standing' },
      derek: { x: 0.05, y: 0, z: -1.45, yaw: 0.0, posture: 'standing' },
    },
    beats: [
      {
        speakerId: 'claire',
        emotion: 'angry',
        text: 'Excuse me! This is the ten-items-or-less lane and I just counted eleven things in your basket!',
        pauseAfter: 0.2,
        shot: 'speaker',
        focusId: 'claire',
        actions: { claire: 'wagFinger', marcus: 'idle' },
        listenerEmotions: { marcus: 'deadpan', derek: 'deadpan' },
        gazeTargets: { claire: 'marcus', marcus: 'claire', derek: 'claire' },
      },
      {
        speakerId: 'marcus',
        emotion: 'deadpan',
        text: 'Wow, you counted my groceries in three seconds? With math skills like that, how are you still unemployed on a Tuesday afternoon?',
        pauseAfter: 0.25,
        shot: 'marcus',
        focusId: 'marcus',
        bannerText: 'AISLE 4 VIOLATION',
        bannerAtProgress: 0.74,
        actions: { marcus: 'talkingCalm', claire: 'handsUp' },
        listenerEmotions: { claire: 'shocked', derek: 'amused' },
        gazeTargets: { marcus: 'claire', claire: 'marcus', derek: 'marcus' },
      },
      {
        speakerId: 'claire',
        emotion: 'angry',
        text: 'I am calling the manager right now!',
        pauseAfter: 0.15,
        shot: 'speaker',
        focusId: 'claire',
        actions: { claire: 'talkingEmphatic' },
        listenerEmotions: { marcus: 'amused', derek: 'amused' },
        gazeTargets: { claire: 'derek', marcus: 'claire', derek: 'claire' },
      },
      {
        speakerId: 'marcus',
        emotion: 'warm',
        text: 'Tell him to bring a badge and a whistle so you can finally get paid for patrolling the produce section.',
        pauseAfter: 0.55,
        shot: 'wide',
        focusId: 'marcus',
        actions: { marcus: 'shrug', claire: 'rubTemples', derek: 'idle' },
        listenerEmotions: { claire: 'angry', derek: 'amused' },
        gazeTargets: { marcus: 'claire', claire: 'marcus', derek: 'marcus' },
      },
    ],
  },
  {
    title: 'Scene 5/12 · Office Snitch Shutdown',
    env: 'office',
    placements: {
      marcus: { x: -0.5, y: 0, z: 0.2, yaw: 0.85, posture: 'standing' },
      derek: { x: 0.55, y: 0, z: 0.2, yaw: -0.85, posture: 'standing' },
      chloe: { x: -1.8, y: 0, z: -1.1, yaw: 0.5, posture: 'standing' },
    },
    beats: [
      {
        speakerId: 'derek',
        emotion: 'deadpan',
        text: 'Nice of you to join us, Marcus. It’s nine-oh-two. Some of us actually care about company culture.',
        pauseAfter: 0.2,
        shot: 'speaker',
        focusId: 'derek',
        actions: { derek: 'crossedArms', marcus: 'idle' },
        listenerEmotions: { marcus: 'amused', chloe: 'deadpan' },
        gazeTargets: { derek: 'marcus', marcus: 'derek', chloe: 'derek' },
      },
      {
        speakerId: 'marcus',
        emotion: 'deadpan',
        text: 'Derek, you’ve been here since seven-thirty and you still haven’t closed a single deal this quarter. Being early doesn’t fix being useless.',
        pauseAfter: 0.25,
        shot: 'marcus',
        focusId: 'marcus',
        bannerText: 'HR CANNOT SAVE HIM',
        bannerAtProgress: 0.76,
        actions: { marcus: 'talkingCalm', derek: 'handsUp' },
        listenerEmotions: { derek: 'shocked', chloe: 'amused' },
        gazeTargets: { marcus: 'derek', derek: 'marcus', chloe: 'marcus' },
      },
      {
        speakerId: 'derek',
        emotion: 'shocked',
        text: 'I’m—I’m putting that in an email to the director!',
        pauseAfter: 0.15,
        shot: 'speaker',
        focusId: 'derek',
        actions: { derek: 'wagFinger' },
        listenerEmotions: { marcus: 'amused', chloe: 'amused' },
        gazeTargets: { derek: 'marcus', marcus: 'derek', chloe: 'derek' },
      },
      {
        speakerId: 'marcus',
        emotion: 'warm',
        text: 'CC me on it, bro. It’ll be the first productive thing you’ve sent all week.',
        pauseAfter: 0.55,
        shot: 'wide',
        focusId: 'marcus',
        actions: { marcus: 'pointTo', derek: 'rubTemples', chloe: 'handsUp' },
        listenerEmotions: { derek: 'guilty', chloe: 'amused' },
        gazeTargets: { marcus: 'derek', derek: 'marcus', chloe: 'marcus' },
      },
    ],
  },
  {
    title: 'Scene 6/12 · Bus Stop Shoe Roast',
    env: 'street',
    placements: {
      marcus: { x: -0.55, y: 0, z: 0.25, yaw: 0.75, posture: 'standing' },
      brad: { x: 0.45, y: 0, z: 0.25, yaw: -0.75, posture: 'standing' },
      claire: { x: 1.25, y: 0, z: -0.1, yaw: -1.1, posture: 'standing' },
    },
    beats: [
      {
        speakerId: 'brad',
        emotion: 'amused',
        text: 'Yo Claire, look at this dude’s shoes. Bro, where’d you get those—lost and found?',
        pauseAfter: 0.2,
        shot: 'speaker',
        focusId: 'brad',
        actions: { brad: 'pointTo', marcus: 'idle' },
        listenerEmotions: { marcus: 'amused', claire: 'guilty' },
        gazeTargets: { brad: 'claire', marcus: 'brad', claire: 'marcus' },
      },
      {
        speakerId: 'marcus',
        emotion: 'deadpan',
        text: 'Brad, you’re wearing three-hundred-dollar sneakers while waiting for a two-dollar bus. Priorities are screaming for help.',
        pauseAfter: 0.25,
        shot: 'marcus',
        focusId: 'marcus',
        bannerText: 'EMOTIONAL DAMAGE',
        bannerAtProgress: 0.75,
        actions: { marcus: 'talkingCalm', brad: 'handsUp' },
        listenerEmotions: { brad: 'shocked', claire: 'amused' },
        gazeTargets: { marcus: 'brad', brad: 'marcus', claire: 'marcus' },
      },
      {
        speakerId: 'brad',
        emotion: 'angry',
        text: 'Man, shut up! At least I got drip!',
        pauseAfter: 0.15,
        shot: 'speaker',
        focusId: 'brad',
        actions: { brad: 'talkingEmphatic' },
        listenerEmotions: { marcus: 'amused', claire: 'deadpan' },
        gazeTargets: { brad: 'marcus', marcus: 'brad', claire: 'brad' },
      },
      {
        speakerId: 'marcus',
        emotion: 'amused',
        text: 'The only drip you have is rainwater when you miss this bus. Keep walking, champ.',
        pauseAfter: 0.6,
        shot: 'wide',
        focusId: 'marcus',
        actions: { marcus: 'shrug', brad: 'rubTemples', claire: 'idle' },
        listenerEmotions: { brad: 'guilty', claire: 'amused' },
        gazeTargets: { marcus: 'brad', brad: 'marcus', claire: 'marcus' },
      },
    ],
  },

  // --- PART 2: CHICK MAGNET / EFFORTLESS RIZZ (6 SCENES) ---
  {
    title: 'Scene 7/12 · City Bus Instant Fold',
    env: 'bus',
    placements: {
      marcus: { x: 0.0, y: 0, z: -0.25, yaw: 0.1, posture: 'standing' },
      claire: { x: -0.55, y: 0, z: 0.65, yaw: 2.5, posture: 'standing' },
      chloe: { x: 0.55, y: 0, z: 0.65, yaw: -2.5, posture: 'standing' },
    },
    beats: [
      {
        speakerId: 'marcus',
        emotion: 'warm',
        text: 'Careful—driver hits the brakes hard at the next light. Grab my arm if you need to.',
        pauseAfter: 0.25,
        shot: 'marcus',
        focusId: 'marcus',
        actions: { marcus: 'talkingCalm' },
        listenerEmotions: { claire: 'warm', chloe: 'intrigued' },
        gazeTargets: { marcus: 'claire', claire: 'marcus', chloe: 'marcus' },
      },
      {
        speakerId: 'claire',
        emotion: 'warm',
        text: 'Oh! Thank you… honestly, I might just hold on until my stop. Or—actually, what stop are you getting off at?',
        pauseAfter: 0.2,
        shot: 'speaker',
        focusId: 'claire',
        actions: { claire: 'handsUp' },
        listenerEmotions: { marcus: 'amused', chloe: 'angry' },
        gazeTargets: { claire: 'marcus', marcus: 'claire', chloe: 'claire' },
      },
      {
        speakerId: 'chloe',
        emotion: 'warm',
        text: 'Wait, I’m losing my balance too! Marcus—whatever your name is—do you have another arm? Because I’m suddenly dizzy.',
        pauseAfter: 0.2,
        shot: 'speaker',
        focusId: 'chloe',
        bannerText: '100% RIZZ RATE',
        bannerAtProgress: 0.72,
        actions: { chloe: 'talkingEmphatic', claire: 'crossedArms' },
        listenerEmotions: { marcus: 'amused', claire: 'shocked' },
        gazeTargets: { chloe: 'marcus', marcus: 'chloe', claire: 'chloe' },
      },
      {
        speakerId: 'marcus',
        emotion: 'amused',
        text: 'Easy, ladies. One coffee shop at the next stop, and I’ve got time to hear why you’re both missing your stops.',
        pauseAfter: 0.55,
        shot: 'wide',
        focusId: 'marcus',
        actions: { marcus: 'shrug', claire: 'idle', chloe: 'idle' },
        listenerEmotions: { claire: 'warm', chloe: 'warm' },
        gazeTargets: { marcus: 'camera', claire: 'marcus', chloe: 'marcus' },
      },
    ],
  },
  {
    title: 'Scene 8/12 · Free Coffee & Bidding War',
    env: 'cafe',
    placements: {
      marcus: { x: 0.0, y: 0, z: 0.15, yaw: 3.14, posture: 'standing' },
      chloe: { x: 0.0, y: 0, z: -2.0, yaw: 0.0, posture: 'standing' },
      claire: { x: 0.85, y: 0, z: 0.35, yaw: -1.3, posture: 'standing' },
    },
    beats: [
      {
        speakerId: 'chloe',
        emotion: 'warm',
        text: 'Hey handsome—your oat latte is on the house today. Oh, and I accidentally wrote my phone number on the cup.',
        pauseAfter: 0.25,
        shot: 'speaker',
        focusId: 'chloe',
        actions: { chloe: 'talkingCalm' },
        listenerEmotions: { marcus: 'warm', claire: 'shocked' },
        gazeTargets: { chloe: 'marcus', marcus: 'chloe', claire: 'chloe' },
      },
      {
        speakerId: 'claire',
        emotion: 'angry',
        text: 'Excuse me? I’ve been coming here for two years and never got a free napkin! Put his pastry on my card—and take my number instead.',
        pauseAfter: 0.2,
        shot: 'speaker',
        focusId: 'claire',
        bannerText: 'COFFEE SHOP CHAOS',
        bannerAtProgress: 0.72,
        actions: { claire: 'wagFinger', chloe: 'crossedArms' },
        listenerEmotions: { marcus: 'amused', chloe: 'shocked' },
        gazeTargets: { claire: 'chloe', marcus: 'claire', chloe: 'claire' },
      },
      {
        speakerId: 'marcus',
        emotion: 'warm',
        text: 'I literally just walked in to order water. You two are making my morning way too easy.',
        pauseAfter: 0.55,
        shot: 'marcus',
        focusId: 'marcus',
        actions: { marcus: 'shrug' },
        listenerEmotions: { claire: 'warm', chloe: 'warm' },
        gazeTargets: { marcus: 'claire', claire: 'marcus', chloe: 'marcus' },
      },
    ],
  },
  {
    title: 'Scene 9/12 · One Question at the Gym',
    env: 'gym',
    placements: {
      marcus: { x: -0.45, y: 0, z: 0.2, yaw: 0.85, posture: 'standing' },
      claire: { x: 0.5, y: 0, z: 0.2, yaw: -0.85, posture: 'standing' },
      tyler: { x: 1.4, y: 0, z: -0.8, yaw: -0.6, posture: 'standing' },
    },
    beats: [
      {
        speakerId: 'marcus',
        emotion: 'warm',
        text: 'Hey—quick question. How many sets do you have left on that bench?',
        pauseAfter: 0.2,
        shot: 'marcus',
        focusId: 'marcus',
        actions: { marcus: 'talkingCalm' },
        listenerEmotions: { claire: 'shocked', tyler: 'deadpan' },
        gazeTargets: { marcus: 'claire', claire: 'marcus', tyler: 'claire' },
      },
      {
        speakerId: 'claire',
        emotion: 'warm',
        text: 'Zero! I’m done! Actually—I can spot you! Or we can work in together! Wait, what day is it?',
        pauseAfter: 0.25,
        shot: 'speaker',
        focusId: 'claire',
        bannerText: 'FORGOT HOW TO COUNT REPS',
        bannerAtProgress: 0.72,
        actions: { claire: 'handsUp' },
        listenerEmotions: { marcus: 'amused', tyler: 'shocked' },
        gazeTargets: { claire: 'marcus', marcus: 'claire', tyler: 'marcus' },
      },
      {
        speakerId: 'tyler',
        emotion: 'deadpan',
        text: 'Bro, I asked her the exact same question five minutes ago and she told me to get lost. What kind of witchcraft is this?',
        pauseAfter: 0.55,
        shot: 'wide',
        focusId: 'tyler',
        actions: { tyler: 'rubTemples', marcus: 'shrug', claire: 'idle' },
        listenerEmotions: { marcus: 'amused', claire: 'warm' },
        gazeTargets: { tyler: 'marcus', marcus: 'tyler', claire: 'marcus' },
      },
    ],
  },
  {
    title: 'Scene 10/12 · Top Shelf Rizz',
    env: 'grocery',
    placements: {
      marcus: { x: -0.45, y: 0, z: 0.3, yaw: 0.85, posture: 'standing' },
      claire: { x: 0.5, y: 0, z: 0.3, yaw: -0.85, posture: 'standing' },
    },
    beats: [
      {
        speakerId: 'marcus',
        emotion: 'warm',
        text: 'Here you go—grabbed the pasta sauce off the top shelf for you. Good choice, by the way.',
        pauseAfter: 0.2,
        shot: 'marcus',
        focusId: 'marcus',
        actions: { marcus: 'talkingCalm' },
        listenerEmotions: { claire: 'warm' },
        gazeTargets: { marcus: 'claire', claire: 'marcus' },
      },
      {
        speakerId: 'claire',
        emotion: 'warm',
        text: 'Wait… you’re tall, you smell incredible, AND you know good pasta sauce? Are you free tonight at seven?',
        pauseAfter: 0.25,
        shot: 'speaker',
        focusId: 'claire',
        bannerText: 'SPEEDRUN TO DINNER',
        bannerAtProgress: 0.75,
        actions: { claire: 'handsUp' },
        listenerEmotions: { marcus: 'amused' },
        gazeTargets: { claire: 'marcus', marcus: 'claire' },
      },
      {
        speakerId: 'marcus',
        emotion: 'amused',
        text: 'Only if you let me cook it. Grab the garlic bread—we’re doing this right.',
        pauseAfter: 0.55,
        shot: 'wide',
        focusId: 'marcus',
        actions: { marcus: 'pointTo', claire: 'idle' },
        listenerEmotions: { claire: 'warm' },
        gazeTargets: { marcus: 'claire', claire: 'marcus' },
      },
    ],
  },
  {
    title: 'Scene 11/12 · Office Elevator Magnet',
    env: 'office',
    placements: {
      marcus: { x: 0.0, y: 0, z: 0.15, yaw: 0.0, posture: 'standing' },
      chloe: { x: -0.75, y: 0, z: 0.4, yaw: 1.2, posture: 'standing' },
      claire: { x: 0.75, y: 0, z: 0.4, yaw: -1.2, posture: 'standing' },
    },
    beats: [
      {
        speakerId: 'chloe',
        emotion: 'warm',
        text: 'Marcus! Thank goodness—I urgently need your help reviewing my presentation over lunch today. My treat.',
        pauseAfter: 0.2,
        shot: 'speaker',
        focusId: 'chloe',
        actions: { chloe: 'talkingCalm' },
        listenerEmotions: { marcus: 'warm', claire: 'angry' },
        gazeTargets: { chloe: 'marcus', marcus: 'chloe', claire: 'chloe' },
      },
      {
        speakerId: 'claire',
        emotion: 'earnest',
        text: 'Chloe, you’re in accounting—you don’t even have a presentation! Marcus, my Wi-Fi is acting up, can you walk me to my car?',
        pauseAfter: 0.2,
        shot: 'speaker',
        focusId: 'claire',
        bannerText: 'OFFICE PRODUCTIVITY: 0%',
        bannerAtProgress: 0.72,
        actions: { claire: 'wagFinger', chloe: 'crossedArms' },
        listenerEmotions: { marcus: 'amused', chloe: 'shocked' },
        gazeTargets: { claire: 'chloe', marcus: 'claire', chloe: 'claire' },
      },
      {
        speakerId: 'marcus',
        emotion: 'amused',
        text: 'Ladies, I’m just trying to get to the fourth floor. Tell you what—whoever presses the elevator button first gets lunch.',
        pauseAfter: 0.55,
        shot: 'wide',
        focusId: 'marcus',
        actions: { marcus: 'shrug', chloe: 'handsUp', claire: 'handsUp' },
        listenerEmotions: { chloe: 'warm', claire: 'warm' },
        gazeTargets: { marcus: 'camera', chloe: 'marcus', claire: 'marcus' },
      },
    ],
  },
  {
    title: 'Scene 12/12 · Canceled Her Uber on Sight',
    env: 'street',
    placements: {
      marcus: { x: -0.5, y: 0, z: 0.25, yaw: 0.85, posture: 'standing' },
      claire: { x: 0.55, y: 0, z: 0.25, yaw: -0.85, posture: 'standing' },
    },
    beats: [
      {
        speakerId: 'marcus',
        emotion: 'warm',
        text: 'Cold night to be standing out here without a jacket. You waiting on a ride, or just trying to make the street look better?',
        pauseAfter: 0.25,
        shot: 'marcus',
        focusId: 'marcus',
        actions: { marcus: 'talkingCalm' },
        listenerEmotions: { claire: 'warm' },
        gazeTargets: { marcus: 'claire', claire: 'marcus' },
      },
      {
        speakerId: 'claire',
        emotion: 'warm',
        text: 'Okay, stop—my Uber is literally two minutes away and I just hit cancel. Tell me there’s a warm restaurant around the corner.',
        pauseAfter: 0.25,
        shot: 'speaker',
        focusId: 'claire',
        bannerText: 'UBER CANCELED IN 2 SECONDS',
        bannerAtProgress: 0.72,
        actions: { claire: 'handsUp' },
        listenerEmotions: { marcus: 'amused' },
        gazeTargets: { claire: 'marcus', marcus: 'claire' },
      },
      {
        speakerId: 'marcus',
        emotion: 'warm',
        text: 'Right down the block. And don’t worry—I already know the chef.',
        pauseAfter: 0.6,
        shot: 'wide',
        focusId: 'marcus',
        actions: { marcus: 'pointTo', claire: 'idle' },
        listenerEmotions: { claire: 'warm' },
        gazeTargets: { marcus: 'claire', claire: 'marcus' },
      },
    ],
  },
]

interface ContinuousBeat extends EverydayBeat {
  sceneIndex: number
  sceneTitle: string
  env: EnvType
  placements: EverydayScene['placements']
}

const CONTINUOUS_SCRIPT: ContinuousBeat[] = EVERYDAY_SCENES.flatMap((sc, sceneIndex) =>
  sc.beats.map((b) => ({
    ...b,
    sceneIndex,
    sceneTitle: sc.title,
    env: sc.env,
    placements: sc.placements,
  }))
)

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

export default function EverydayContinuous3DPage() {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const sceneRef = useRef<THREE.Scene | null>(null)
  const envHandleRef = useRef<{ dispose: () => void } | null>(null)
  const mountedSceneIndexRef = useRef<number>(-1)
  const voiceEngineRef = useRef<EdgeVoiceEngine | null>(null)
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null)
  const audioDestRef = useRef<MediaStreamAudioDestinationNode | null>(null)

  const [beatIndex, setBeatIndex] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [isPreparing, setIsPreparing] = useState(false)
  const [isRecording, setIsRecording] = useState(false)
  const [statusMsg, setStatusMsg] = useState('Ready — hit Play Full Clip (or Rec 1080p + 720p) for all 12 scenes back-to-back.')
  const [banner, setBanner] = useState<string | null>(null)

  const beatIndexRef = useRef(0)
  const isPlayingRef = useRef(false)
  const isRecordingRef = useRef(false)
  const bannerRef = useRef<string | null>(null)
  const runTokenRef = useRef(0)

  const activeSpeakerRef = useRef<string | null>(null)
  const activeClipRef = useRef<{
    events: Array<{ start: number; end: number; viseme: VisemeKey; isStressedVowel: boolean }>
    audioStartTime: number
    duration: number
    bannerTriggered: boolean
  } | null>(null)

  const runtimeActorsRef = useRef<Record<string, RuntimeActorState>>({})
  const controlsRef = useRef<OrbitControls | null>(null)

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
    pos: new THREE.Vector3(0.0, 1.65, 3.2),
    target: new THREE.Vector3(0.0, 1.25, 0.0),
    pushDir: new THREE.Vector3(0, 0, -0.04),
    needsSnap: true,
  })

  const castIds = useMemo(() => ['marcus', 'claire', 'chloe', 'brad', 'tyler', 'derek'], [])

  const mountSceneForBeat = (beat: ContinuousBeat) => {
    if (mountedSceneIndexRef.current === beat.sceneIndex) return
    mountedSceneIndexRef.current = beat.sceneIndex

    if (sceneRef.current) {
      envHandleRef.current?.dispose()
      envHandleRef.current = buildEverydaySet(sceneRef.current, beat.env)
    }

    const actors = runtimeActorsRef.current
    for (const id of castIds) {
      const st = actors[id]
      if (!st) continue
      const p = beat.placements[id]
      if (p) {
        st.x = p.x
        st.y = p.y
        st.z = p.z
        st.yaw = p.yaw
        st.posture = p.posture
        st.rig.setPlacement(p.x, p.y, p.z, p.yaw)
      } else {
        st.x = 0
        st.y = -100
        st.z = 0
        st.rig.setPlacement(0, -100, 0, 0)
      }
    }
  }

  const applyBeatCamera = (beat: ContinuousBeat) => {
    const actors = runtimeActorsRef.current
    const focusKey = beat.focusId ?? beat.speakerId
    const focus = actors[focusKey]

    let pos = new THREE.Vector3(0.15, 1.68, beat.env === 'bus' ? 2.55 : 3.25)
    let target = new THREE.Vector3(0.0, 1.28, 0.0)

    if ((beat.shot === 'speaker' || beat.shot === 'marcus') && focus && beat.placements[focusKey]) {
      const sign = focus.x >= 0 ? -0.45 : 0.45
      const zDist = beat.env === 'bus' ? 1.45 : 1.75
      pos = new THREE.Vector3(focus.x + sign, 1.48, focus.z + zDist)
      target = new THREE.Vector3(focus.x, 1.38, focus.z)
    }

    const pushDir = target.clone().sub(pos).normalize().multiplyScalar(0.045)
    camCutRef.current = { pos, target, pushDir, needsSnap: true }
  }

  const applyBeatSetup = (idx: number) => {
    const safeIdx = ((idx % CONTINUOUS_SCRIPT.length) + CONTINUOUS_SCRIPT.length) % CONTINUOUS_SCRIPT.length
    const beat = CONTINUOUS_SCRIPT[safeIdx]
    beatIndexRef.current = safeIdx
    setBeatIndex(safeIdx)
    bannerRef.current = null
    setBanner(null)
    mountSceneForBeat(beat)
    applyBeatCamera(beat)
  }

  const triggerBannerNow = (text: string) => {
    bannerRef.current = text
    setBanner(text)
    if (voiceEngineRef.current) {
      const ctx = voiceEngineRef.current.getAudioContext()
      playPunchlineBoomSfx(ctx, voiceEngineRef.current.getMasterOutputNode())
    }
  }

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

    const beat = CONTINUOUS_SCRIPT[beatIndexRef.current] ?? CONTINUOUS_SCRIPT[0]
    const speakerName = CAST[beat.speakerId]?.name ?? beat.speakerId

    // Top-left scene pill
    ctx.save()
    ctx.fillStyle = 'rgba(0, 0, 0, 0.65)'
    ctx.beginPath()
    ctx.roundRect(24, 24, Math.min(W - 48, 380), 36, 18)
    ctx.fill()
    ctx.font = 'bold 14px sans-serif'
    ctx.fillStyle = '#34d399'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(beat.sceneTitle.toUpperCase(), 40, 42)
    ctx.restore()

    if (bannerRef.current) {
      ctx.save()
      const bw = Math.min(W - 48, 560)
      ctx.fillStyle = 'rgba(225, 29, 72, 0.92)'
      ctx.beginPath()
      ctx.roundRect((W - bw) / 2, 74, bw, 46, 23)
      ctx.fill()
      ctx.font = 'bold 20px sans-serif'
      ctx.fillStyle = '#ffffff'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(bannerRef.current, W / 2, 97)
      ctx.restore()
    }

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
    ctx.fillStyle = '#34d399'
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
    landRec.onstop = () => downloadBlob(landChunks, landRec.mimeType || mime, `marcus-12-scenes-1080p-${stamp}`)

    const vertRec = new MediaRecorder(vertStream, {
      videoBitsPerSecond: 9_000_000,
      ...(mime ? { mimeType: mime } : {}),
    })
    vertRec.ondataavailable = (e) => e.data.size > 0 && vertChunks.push(e.data)
    vertRec.onstop = () =>
      setTimeout(() => downloadBlob(vertChunks, vertRec.mimeType || mime, `marcus-12-scenes-720p-vertical-${stamp}`), 350)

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
    scene.background = new THREE.Color(0x131926)
    sceneRef.current = scene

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
    renderer.toneMappingExposure = 1.15
    container.appendChild(renderer.domElement)
    rendererRef.current = renderer

    const pmrem = new THREE.PMREMGenerator(renderer)
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environment = envTex

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.target.copy(camCutRef.current.target)
    controlsRef.current = controls

    scene.add(new THREE.HemisphereLight(0xf8fafc, 0x1e293b, 0.7))

    const keyLight = new THREE.DirectionalLight(0xfff4e6, 2.0)
    keyLight.position.set(3.0, 5.2, 4.2)
    keyLight.castShadow = true
    keyLight.shadow.mapSize.set(1024, 1024)
    const d = 5.5
    keyLight.shadow.camera.left = -d
    keyLight.shadow.camera.right = d
    keyLight.shadow.camera.top = d
    keyLight.shadow.camera.bottom = -d
    scene.add(keyLight)

    const actors: Record<string, RuntimeActorState> = {}
    for (const id of castIds) {
      const bp = CAST[id]
      if (!bp) continue
      const rig = buildActor(scene, bp)
      actors[id] = {
        rig,
        x: 0,
        y: -100,
        z: 0,
        yaw: 0,
        posture: 'standing',
        blinkTimer: 1.5 + Math.random() * 2.5,
        blinkValue: 0,
      }
    }
    runtimeActorsRef.current = actors

    // Mount Scene 1 immediately
    mountedSceneIndexRef.current = -1
    mountSceneForBeat(CONTINUOUS_SCRIPT[0])
    applyBeatCamera(CONTINUOUS_SCRIPT[0])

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

    const computeGaze = (actorId: string, beat: ContinuousBeat) => {
      const actor = actors[actorId]
      if (!actor) return { yaw: 0, pitch: 0 }
      const targetKey = beat.gazeTargets?.[actorId]
      if (!targetKey || targetKey === 'camera') return { yaw: 0, pitch: 0 }
      const targetActor = actors[targetKey]
      if (!targetActor || targetActor.y < -50) return { yaw: 0, pitch: 0 }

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

      const currentBeat = CONTINUOUS_SCRIPT[beatIndexRef.current] ?? CONTINUOUS_SCRIPT[0]
      const speakerId = activeSpeakerRef.current
      const clipData = activeClipRef.current
      const audioNow = engine.getCurrentAudioTime()

      if (isPlayingRef.current && clipData && currentBeat.bannerText && !clipData.bannerTriggered) {
        const progress = Math.max(0, audioNow - clipData.audioStartTime) / Math.max(0.1, clipData.duration)
        if (progress >= (currentBeat.bannerAtProgress ?? 0.65)) {
          clipData.bannerTriggered = true
          triggerBannerNow(currentBeat.bannerText)
        }
      }

      for (const id of castIds) {
        const st = actors[id]
        if (!st || st.y < -50) continue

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
      envHandleRef.current?.dispose()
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
    setStatusMsg('Paused — drag with mouse to orbit the 3D scene.')
  }

  const playFromBeat = async (startIdx: number, autoRecord = false) => {
    const engine = voiceEngineRef.current
    if (!engine) return

    stopPlayback()
    const token = runTokenRef.current
    isPlayingRef.current = true
    setIsPlaying(true)
    setIsPreparing(true)

    const items = CONTINUOUS_SCRIPT.map((beat) => {
      const bp = CAST[beat.speakerId]
      const voiceId = VOICES[beat.speakerId] ?? 'en-US-AndrewMultilingualNeural'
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

    for (let idx = startIdx; idx < CONTINUOUS_SCRIPT.length; idx++) {
      if (runTokenRef.current !== token) return
      applyBeatSetup(idx)
      const beat = CONTINUOUS_SCRIPT[idx]
      const bp = CAST[beat.speakerId]
      const voiceId = VOICES[beat.speakerId] ?? 'en-US-AndrewMultilingualNeural'
      const rate = beat.voiceOverride?.rate ?? bp?.voice.rate ?? 1.0

      setStatusMsg(`${beat.sceneTitle} · Beat ${idx + 1}/${CONTINUOUS_SCRIPT.length}`)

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
              bannerTriggered: false,
            }
          },
          () => {
            if (beat.bannerText && activeClipRef.current && !activeClipRef.current.bannerTriggered) {
              triggerBannerNow(beat.bannerText)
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
      setStatusMsg('All 12 scenes finished!')
    }
  }

  const activeBeat = CONTINUOUS_SCRIPT[beatIndex] ?? CONTINUOUS_SCRIPT[0]

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-neutral-950 text-neutral-100">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-neutral-800 bg-neutral-900 px-4 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isPreparing}
            onClick={() => (isPlaying ? stopPlayback() : void playFromBeat(beatIndex, false))}
            className="rounded bg-emerald-500 px-3.5 py-1.5 text-sm font-semibold text-neutral-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            {isPreparing ? 'Preparing Voices…' : isPlaying ? 'Pause' : 'Play Full Clip'}
          </button>

          <button
            type="button"
            disabled={isPreparing}
            onClick={() => (isRecording ? stopDualRecording() : void playFromBeat(0, true))}
            className={`rounded px-3 py-1.5 text-sm font-semibold ${
              isRecording
                ? 'bg-red-600 text-white hover:bg-red-500'
                : 'border border-emerald-500/60 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
            } disabled:opacity-50`}
          >
            {isRecording ? 'Stop & Save Dual MP4' : 'Rec 1080p + 720p'}
          </button>

          <button
            type="button"
            onClick={() => {
              stopPlayback()
              applyBeatSetup(beatIndex - 1)
            }}
            className="rounded border border-neutral-700 bg-neutral-800 px-2.5 py-1.5 text-sm hover:bg-neutral-700"
          >
            Prev
          </button>

          <button
            type="button"
            onClick={() => {
              stopPlayback()
              applyBeatSetup(beatIndex + 1)
            }}
            className="rounded border border-neutral-700 bg-neutral-800 px-2.5 py-1.5 text-sm hover:bg-neutral-700"
          >
            Next
          </button>

          <span className="ml-1 rounded bg-neutral-800 px-2.5 py-1 text-xs font-medium text-emerald-300">
            {activeBeat.sceneTitle}
          </span>
        </div>

        <div className="text-xs text-neutral-300">{statusMsg}</div>
      </div>

      <div ref={containerRef} className="relative min-h-0 flex-1 overflow-hidden">
        {banner && (
          <div className="pointer-events-none absolute inset-x-0 top-5 z-10 flex justify-center px-4">
            <div className="rounded-full border border-rose-400/50 bg-rose-600/90 px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-white shadow-lg">
              {banner}
            </div>
          </div>
        )}

        <div className="pointer-events-none absolute inset-x-0 bottom-5 z-10 flex justify-center px-4">
          <div className="max-w-2xl rounded-lg border border-white/10 bg-black/75 px-4 py-2.5 text-center backdrop-blur-sm">
            <div className="text-xs font-bold uppercase tracking-wider text-emerald-400">
              {CAST[activeBeat.speakerId]?.name ?? activeBeat.speakerId} · Beat{' '}
              {beatIndex + 1}/{CONTINUOUS_SCRIPT.length}
            </div>
            <p className="mt-1 text-sm leading-snug text-white">{activeBeat.text}</p>
          </div>
        </div>
      </div>
    </div>
  )
}