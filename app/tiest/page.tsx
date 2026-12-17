'use client'

import React, { useEffect, useRef, useState, useCallback } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { ActionKey, ActorBlocking, ActorRig, EmotionKey, ScriptBeat } from '../../studio/types'
import { buildActor, CAST_LIBRARY } from '../../studio/actorBuilder'
import { buildLivingRoomSet } from '../../studio/sets/livingRoomSet'
import {
  ActorPerformanceController,
  BuiltLineTimeline,
  buildLineTimeline,
  pickVoiceForBlueprint,
  sampleTimelinePose,
  VISEME_POSES,
} from '../../studio/animationEngine'

type CameraMode = 'director' | 'wide' | 'auntie' | 'alex' | 'maya'

const DEFAULT_STAGE_POSITIONS: Record<string, ActorBlocking> = {
  auntie: { x: -0.56, z: 0.28, yaw: 0.48 },
  alex: { x: 0.04, z: 0.36, yaw: -0.18 },
  maya: { x: 0.62, z: 0.26, yaw: -0.46 },
}

const UNMARRIED_AMBUSH_SCRIPT: ScriptBeat[] = [
  // 2-SECOND SCROLL-STOPPING HOOK
  {
    speakerId: 'auntie',
    emotion: 'angry',
    text: 'So, Alex... thirty-one years old, two university degrees, and STILL no wife?!',
    pauseAfter: 0.35,
    cameraHint: 'speaker',
    actions: { auntie: 'wagFinger', alex: 'stepBack', maya: 'crossedArms' },
    listenerEmotions: { alex: 'shocked', maya: 'amused' },
  },
  {
    speakerId: 'alex',
    emotion: 'shocked',
    text: 'Auntie Grace! You literally just walked through the front door two seconds ago!',
    pauseAfter: 0.3,
    cameraHint: 'speaker',
    actions: { alex: 'handsUp', auntie: 'crossedArms', maya: 'idle' },
    listenerEmotions: { auntie: 'angry', maya: 'amused' },
  },
  {
    speakerId: 'auntie',
    emotion: 'earnest',
    text: 'Look at your neck—so thin! Nobody is cooking for you! You are surviving on air and Wi-Fi!',
    pauseAfter: 0.32,
    cameraHint: 'speaker',
    actions: { auntie: 'pointAccuse', alex: 'facepalm', maya: 'idle' },
    listenerEmotions: { alex: 'guilty', maya: 'amused' },
  },
  {
    speakerId: 'alex',
    emotion: 'earnest',
    text: 'I meal-prep every Sunday, Auntie! Right now I am focused on building my animation studio—',
    pauseAfter: 0.12, // Quick comedic interruption!
    cameraHint: 'speaker',
    actions: { alex: 'idle', auntie: 'wagFinger', maya: 'idle' },
    listenerEmotions: { auntie: 'angry', maya: 'intrigued' },
  },
  {
    speakerId: 'auntie',
    emotion: 'angry',
    text: 'Can a laptop warm your feet in July?! Can a hard drive bring me grand-nieces to hold?!',
    pauseAfter: 0.38,
    cameraHint: 'wide',
    actions: { auntie: 'wagFinger', alex: 'stepBack', maya: 'facepalm' },
    listenerEmotions: { alex: 'shocked', maya: 'amused' },
  },

  // THE COUSIN COMPARISON TRAP
  {
    speakerId: 'auntie',
    emotion: 'passionate',
    text: 'Your cousin Kevin is younger than you—he just got married, bought land, and is expecting twins!',
    pauseAfter: 0.36,
    cameraHint: 'speaker',
    actions: { auntie: 'pointAccuse', alex: 'facepalm', maya: 'crossedArms' },
    listenerEmotions: { alex: 'guilty', maya: 'amused' },
  },
  {
    speakerId: 'alex',
    emotion: 'amused',
    text: 'Kevin still owes me forty dollars from last Christmas, Auntie. Let us not canonize him yet.',
    pauseAfter: 0.32,
    cameraHint: 'speaker',
    actions: { alex: 'idle', auntie: 'crossedArms', maya: 'idle' },
    listenerEmotions: { auntie: 'angry', maya: 'amused' },
  },

  // THE SIBLING BETRAYAL
  {
    speakerId: 'alex',
    emotion: 'guilty',
    text: 'Maya, back me up here! Tell her how busy we have been at work!',
    pauseAfter: 0.25,
    cameraHint: 'wide',
    actions: { alex: 'pointAccuse', maya: 'inspectEvidence', auntie: 'crossedArms' },
    listenerEmotions: { maya: 'amused', auntie: 'intrigued' },
  },
  {
    speakerId: 'maya',
    emotion: 'amused',
    text: 'Oh, super busy, Auntie! Especially at two in the morning when he is replying to mysterious heart emojis!',
    pauseAfter: 0.38,
    cameraHint: 'speaker',
    actions: { maya: 'pointAccuse', alex: 'shocked' as unknown as ActionKey, auntie: 'inspectEvidence' },
    listenerEmotions: { alex: 'shocked', auntie: 'shocked' },
  },
  {
    speakerId: 'alex',
    emotion: 'angry',
    text: 'Maya! You traitor! That was a client thanking me for a logo!',
    pauseAfter: 0.22,
    cameraHint: 'speaker',
    actions: { alex: 'pointAccuse', maya: 'handsUp', auntie: 'wagFinger' },
    listenerEmotions: { maya: 'amused', auntie: 'intrigued' },
  },
  {
    speakerId: 'auntie',
    emotion: 'intrigued',
    text: 'Aha! So there IS a girl! Bring her here on Sunday so I can inspect her posture and her cooking!',
    pauseAfter: 0.35,
    cameraHint: 'speaker',
    actions: { auntie: 'wagFinger', alex: 'facepalm', maya: 'idle' },
    listenerEmotions: { alex: 'guilty', maya: 'amused' },
  },

  // THE ESCAPE ATTEMPT & UNO REVERSE
  {
    speakerId: 'alex',
    emotion: 'moved',
    text: 'Oh! My phone is vibrating in the kitchen! Urgent server emergency—be right back!',
    pauseAfter: 0.24,
    cameraHint: 'action',
    actions: { alex: 'runEscape', auntie: 'pointAccuse', maya: 'idle' },
    blocking: {
      alex: { x: 1.38, z: 0.42, yaw: 1.45, speed: 2.3 },
      auntie: { x: -0.15, z: 0.36, yaw: 0.85, speed: 1.6 },
    },
    listenerEmotions: { auntie: 'angry', maya: 'amused' },
    voiceOverride: { rate: 1.15 },
  },
  {
    speakerId: 'auntie',
    emotion: 'angry',
    text: 'Sit down! Your phone is sitting right there on the coffee table! Do not test my eyesight!',
    pauseAfter: 0.35,
    cameraHint: 'action',
    actions: { auntie: 'wagFinger', alex: 'handsUp', maya: 'facepalm' },
    blocking: {
      alex: { x: 0.95, z: 0.4, yaw: -1.35, speed: 1.8 },
    },
    listenerEmotions: { alex: 'guilty', maya: 'amused' },
  },
  {
    speakerId: 'alex',
    emotion: 'guilty',
    text: 'Busted. Okay, Auntie—if I let you set me up with Pastor Kamau’s daughter, will you let me eat in peace?',
    pauseAfter: 0.35,
    cameraHint: 'speaker',
    actions: { alex: 'handsUp', auntie: 'warm' as unknown as ActionKey, maya: 'idle' },
    blocking: {
      alex: { x: 0.06, z: 0.36, yaw: -0.25, speed: 1.6 },
      auntie: { x: -0.54, z: 0.28, yaw: 0.48, speed: 1.5 },
    },
    listenerEmotions: { auntie: 'warm', maya: 'shocked' },
  },
  {
    speakerId: 'auntie',
    emotion: 'amused',
    text: 'Now you are talking! Wait right here—I already brought twenty printed photos in my handbag!',
    pauseAfter: 0.34,
    cameraHint: 'speaker',
    actions: { auntie: 'inspectEvidence', alex: 'facepalm', maya: 'amused' as unknown as ActionKey },
    listenerEmotions: { alex: 'shocked', maya: 'amused' },
  },
  {
    speakerId: 'auntie',
    emotion: 'intrigued',
    text: 'And Maya—do not smile too fast. You are next on my list as soon as we finish his wedding!',
    pauseAfter: 0.35,
    cameraHint: 'wide',
    actions: { auntie: 'pointAccuse', maya: 'shocked' as unknown as ActionKey, alex: 'amused' as unknown as ActionKey },
    listenerEmotions: { maya: 'shocked', alex: 'amused' },
  },
  {
    speakerId: 'maya',
    emotion: 'shocked',
    text: 'Wait—what?! Actually, I just remembered I left my iron plugged in—bye!',
    pauseAfter: 0.55,
    cameraHint: 'action',
    actions: { maya: 'runEscape', alex: 'pointAccuse', auntie: 'wagFinger' },
    blocking: {
      maya: { x: 1.55, z: 0.42, yaw: 1.48, speed: 2.5 },
    },
    listenerEmotions: { alex: 'amused', auntie: 'angry' },
    voiceOverride: { rate: 1.18, pitch: 1.22 },
  },
]

// Clean up any emotion-named action fallbacks to strict ActionKey
const SANITIZED_SCRIPT: ScriptBeat[] = UNMARRIED_AMBUSH_SCRIPT.map((beat) => {
  if (!beat.actions) return beat
  const cleanActions: Record<string, ActionKey> = {}
  const validActions = new Set<ActionKey>([
    'idle',
    'pointAccuse',
    'wagFinger',
    'handsUp',
    'clutchTummy',
    'stepBack',
    'facepalm',
    'inspectEvidence',
    'crossedArms',
    'runEscape',
  ])
  Object.entries(beat.actions).forEach(([actorId, act]) => {
    cleanActions[actorId] = validActions.has(act) ? act : 'idle'
  })
  return { ...beat, actions: cleanActions }
})

function formatClock(sec: number): string {
  const clamped = Math.max(0, Math.floor(sec))
  const m = Math.floor(clamped / 60)
  const s = clamped % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

export default function UnmarriedAmbushPage() {
  const canvasHostRef = useRef<HTMLDivElement | null>(null)
  const auntieRigRef = useRef<ActorRig | null>(null)
  const alexRigRef = useRef<ActorRig | null>(null)
  const mayaRigRef = useRef<ActorRig | null>(null)

  const [isPlaying, setIsPlaying] = useState(false)
  const [beatIndex, setBeatIndex] = useState(0)
  const [activeWordIdx, setActiveWordIdx] = useState(-1)
  const [elapsedSec, setElapsedSec] = useState(0)
  const [cameraMode, setCameraMode] = useState<CameraMode>('director')

  const isPlayingRef = useRef(false)
  const cameraModeRef = useRef<CameraMode>('director')
  const userDraggingCamRef = useRef(false)

  const stageTargetsRef = useRef<Record<string, ActorBlocking>>({
    auntie: { ...DEFAULT_STAGE_POSITIONS.auntie },
    alex: { ...DEFAULT_STAGE_POSITIONS.alex },
    maya: { ...DEFAULT_STAGE_POSITIONS.maya },
  })

  const playbackRef = useRef<{
    beatIdx: number
    timeline: BuiltLineTimeline
    lineStartedAt: number
    timeOffset: number
    inPause: boolean
    sceneStartedAt: number
    sessionToken: number
  }>({
    beatIdx: 0,
    timeline: buildLineTimeline(SANITIZED_SCRIPT[0].text),
    lineStartedAt: 0,
    timeOffset: 0,
    inPause: false,
    sceneStartedAt: 0,
    sessionToken: 0,
  })

  useEffect(() => {
    cameraModeRef.current = cameraMode
    userDraggingCamRef.current = false
  }, [cameraMode])

  const resetStagePositions = useCallback(() => {
    stageTargetsRef.current = {
      auntie: { ...DEFAULT_STAGE_POSITIONS.auntie },
      alex: { ...DEFAULT_STAGE_POSITIONS.alex },
      maya: { ...DEFAULT_STAGE_POSITIONS.maya },
    }
    auntieRigRef.current?.setPlacement(
      DEFAULT_STAGE_POSITIONS.auntie.x,
      0,
      DEFAULT_STAGE_POSITIONS.auntie.z,
      DEFAULT_STAGE_POSITIONS.auntie.yaw
    )
    alexRigRef.current?.setPlacement(
      DEFAULT_STAGE_POSITIONS.alex.x,
      0,
      DEFAULT_STAGE_POSITIONS.alex.z,
      DEFAULT_STAGE_POSITIONS.alex.yaw
    )
    mayaRigRef.current?.setPlacement(
      DEFAULT_STAGE_POSITIONS.maya.x,
      0,
      DEFAULT_STAGE_POSITIONS.maya.z,
      DEFAULT_STAGE_POSITIONS.maya.yaw
    )
  }, [])

  const stopScene = useCallback(() => {
    playbackRef.current.sessionToken += 1
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel()
    }
    isPlayingRef.current = false
    setIsPlaying(false)
    setActiveWordIdx(-1)
    setElapsedSec(0)
    resetStagePositions()
  }, [resetStagePositions])

  const playBeat = useCallback(
    (idx: number, sessionToken: number) => {
      if (playbackRef.current.sessionToken !== sessionToken) return
      if (idx >= SANITIZED_SCRIPT.length) {
        stopScene()
        return
      }

      const beat = SANITIZED_SCRIPT[idx]
      const timeline = buildLineTimeline(beat.text)
      const speakerBp = CAST_LIBRARY[beat.speakerId] ?? CAST_LIBRARY.auntie

      if (beat.blocking) {
        Object.entries(beat.blocking).forEach(([actorId, target]) => {
          stageTargetsRef.current[actorId] = { ...target }
        })
      }

      playbackRef.current.beatIdx = idx
      playbackRef.current.timeline = timeline
      playbackRef.current.lineStartedAt = performance.now()
      playbackRef.current.timeOffset = 0
      playbackRef.current.inPause = false

      setBeatIndex(idx)
      setActiveWordIdx(0)

      const advanceAfterPause = () => {
        if (playbackRef.current.sessionToken !== sessionToken) return
        playbackRef.current.inPause = true
        setActiveWordIdx(-1)
        setTimeout(() => {
          playBeat(idx + 1, sessionToken)
        }, beat.pauseAfter * 1000)
      }

      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel()
        const utterance = new SpeechSynthesisUtterance(beat.text)
        const voice = pickVoiceForBlueprint(speakerBp)
        if (voice) utterance.voice = voice
        utterance.rate = beat.voiceOverride?.rate ?? speakerBp.voice.rate
        utterance.pitch = beat.voiceOverride?.pitch ?? speakerBp.voice.pitch

        utterance.onstart = () => {
          if (playbackRef.current.sessionToken !== sessionToken) return
          playbackRef.current.lineStartedAt = performance.now()
          playbackRef.current.timeOffset = 0
        }

        utterance.onboundary = (ev) => {
          if (playbackRef.current.sessionToken !== sessionToken) return
          if (typeof ev.name === 'string' && ev.name !== 'word') return
          const prefix = beat.text.slice(0, ev.charIndex)
          const wordIdx = prefix.trim() ? prefix.trim().split(/\s+/).length : 0
          const expectedStart = timeline.wordStartTimes[wordIdx]
          if (expectedStart !== undefined) {
            const actualElapsed = (performance.now() - playbackRef.current.lineStartedAt) / 1000
            playbackRef.current.timeOffset = expectedStart - actualElapsed
          }
        }

        utterance.onend = () => advanceAfterPause()
        utterance.onerror = () => {
          setTimeout(advanceAfterPause, timeline.totalDuration * 1000)
        }

        window.speechSynthesis.speak(utterance)
      } else {
        setTimeout(advanceAfterPause, timeline.totalDuration * 1000)
      }
    },
    [stopScene]
  )

  const handleStart = useCallback(() => {
    stopScene()
    const token = playbackRef.current.sessionToken + 1
    playbackRef.current.sessionToken = token
    playbackRef.current.sceneStartedAt = performance.now()
    isPlayingRef.current = true
    setIsPlaying(true)
    setCameraMode('director')
    playBeat(0, token)
  }, [playBeat, stopScene])

  const handleJumpToBeat = useCallback(
    (targetIdx: number) => {
      const clamped = Math.max(0, Math.min(SANITIZED_SCRIPT.length - 1, targetIdx))
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel()
      }
      resetStagePositions()
      for (let i = 0; i <= clamped; i++) {
        const b = SANITIZED_SCRIPT[i].blocking
        if (b) {
          Object.entries(b).forEach(([actorId, t]) => {
            stageTargetsRef.current[actorId] = { ...t }
          })
        }
      }
      const token = playbackRef.current.sessionToken + 1
      playbackRef.current.sessionToken = token
      if (!isPlayingRef.current) {
        playbackRef.current.sceneStartedAt = performance.now()
        isPlayingRef.current = true
        setIsPlaying(true)
      }
      playBeat(clamped, token)
    },
    [playBeat, resetStagePositions]
  )

  useEffect(() => {
    const host = canvasHostRef.current
    if (!host) return

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.getVoices()
    }

    const width = Math.max(320, host.clientWidth || window.innerWidth)
    const height = Math.max(320, host.clientHeight || window.innerHeight)

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x1e2533)
    scene.fog = new THREE.FogExp2(0x1e2533, 0.04)

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 40)
    camera.position.set(0, 1.38, 3.05)

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    })
    renderer.setSize(width, height)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.08
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap

    host.innerHTML = ''
    host.appendChild(renderer.domElement)

    const pmrem = new THREE.PMREMGenerator(renderer)
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environment = envTex

    const sunKey = new THREE.DirectionalLight(0xfff1d6, 2.5)
    sunKey.position.set(2.4, 3.2, 2.6)
    sunKey.castShadow = true
    sunKey.shadow.mapSize.set(1024, 1024)
    sunKey.shadow.bias = -0.0005
    scene.add(sunKey)

    const coolFill = new THREE.DirectionalLight(0xdbeafe, 1.1)
    coolFill.position.set(-2.6, 2.0, 2.4)
    scene.add(coolFill)

    const warmLampLight = new THREE.PointLight(0xffedd5, 1.6, 5)
    warmLampLight.position.set(-1.5, 1.8, -0.5)
    scene.add(warmLampLight)

    // 1. Build Living Room Set
    const livingRoomSet = buildLivingRoomSet(scene)

    // 2. Cast Auntie Grace (left), Alex (center), and Maya (right)
    const auntie = buildActor(scene, CAST_LIBRARY.auntie)
    auntie.setPlacement(
      DEFAULT_STAGE_POSITIONS.auntie.x,
      0,
      DEFAULT_STAGE_POSITIONS.auntie.z,
      DEFAULT_STAGE_POSITIONS.auntie.yaw
    )
    auntieRigRef.current = auntie

    const alex = buildActor(scene, CAST_LIBRARY.alex)
    alex.setPlacement(
      DEFAULT_STAGE_POSITIONS.alex.x,
      0,
      DEFAULT_STAGE_POSITIONS.alex.z,
      DEFAULT_STAGE_POSITIONS.alex.yaw
    )
    alexRigRef.current = alex

    const maya = buildActor(scene, CAST_LIBRARY.maya)
    maya.setPlacement(
      DEFAULT_STAGE_POSITIONS.maya.x,
      0,
      DEFAULT_STAGE_POSITIONS.maya.z,
      DEFAULT_STAGE_POSITIONS.maya.yaw
    )
    mayaRigRef.current = maya

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.target.set(0, 1.22, 0.15)
    controls.minDistance = 0.55
    controls.maxDistance = 5.2
    controls.addEventListener('start', () => {
      userDraggingCamRef.current = true
    })

    const auntiePerf = new ActorPerformanceController()
    const alexPerf = new ActorPerformanceController()
    const mayaPerf = new ActorPerformanceController()

    const desiredCamPos = new THREE.Vector3(0, 1.38, 3.05)
    const desiredCamTarget = new THREE.Vector3(0, 1.22, 0.15)

    let lastNow = performance.now()
    let rafId = 0

    const moveRigTowardTarget = (rig: ActorRig, target: ActorBlocking, dt: number): boolean => {
      const dx = target.x - rig.root.position.x
      const dz = target.z - rig.root.position.z
      const dist = Math.hypot(dx, dz)
      const speed = target.speed ?? 1.8

      if (dist > 0.015) {
        const step = Math.min(dist, speed * dt)
        rig.root.position.x += (dx / dist) * step
        rig.root.position.z += (dz / dist) * step
        const moveYaw = Math.atan2(dx, dz)
        rig.root.rotation.y = THREE.MathUtils.lerp(
          rig.root.rotation.y,
          moveYaw,
          1 - Math.exp(-12 * dt)
        )
        return true
      } else {
        rig.root.position.x = target.x
        rig.root.position.z = target.z
        rig.root.rotation.y = THREE.MathUtils.lerp(
          rig.root.rotation.y,
          target.yaw,
          1 - Math.exp(-10 * dt)
        )
        return false
      }
    }

    const loop = (now: number) => {
      rafId = requestAnimationFrame(loop)
      const dt = Math.min(0.05, (now - lastNow) / 1000)
      lastNow = now
      const t = now / 1000

      const pb = playbackRef.current
      const activeBeat = SANITIZED_SCRIPT[pb.beatIdx] ?? SANITIZED_SCRIPT[0]

      let auntieTarget = VISEME_POSES.sil
      let alexTarget = VISEME_POSES.sil
      let mayaTarget = VISEME_POSES.sil
      let auntieEnergy = 0
      let alexEnergy = 0
      let mayaEnergy = 0

      if (isPlayingRef.current) {
        setElapsedSec((now - pb.sceneStartedAt) / 1000)

        if (!pb.inPause) {
          const lineElapsed = (now - pb.lineStartedAt) / 1000 + pb.timeOffset
          const sampled = sampleTimelinePose(pb.timeline, lineElapsed)
          if (sampled.wordIdx >= 0) setActiveWordIdx(sampled.wordIdx)

          if (activeBeat.speakerId === 'auntie') {
            auntieTarget = sampled.targetPose
            auntieEnergy = sampled.energy
          } else if (activeBeat.speakerId === 'alex') {
            alexTarget = sampled.targetPose
            alexEnergy = sampled.energy
          } else {
            mayaTarget = sampled.targetPose
            mayaEnergy = sampled.energy
          }
        }
      }

      const auntieMoving = moveRigTowardTarget(auntie, stageTargetsRef.current.auntie, dt)
      const alexMoving = moveRigTowardTarget(alex, stageTargetsRef.current.alex, dt)
      const mayaMoving = moveRigTowardTarget(maya, stageTargetsRef.current.maya, dt)

      const auntieFrame = auntiePerf.step(t, dt, auntieTarget)
      const alexFrame = alexPerf.step(t, dt, alexTarget)
      const mayaFrame = mayaPerf.step(t, dt, mayaTarget)

      const nextBeat = SANITIZED_SCRIPT[pb.beatIdx + 1]
      const speaker = activeBeat.speakerId

      const getEmotionFor = (actorId: string): EmotionKey => {
        if (speaker === actorId) return activeBeat.emotion
        return activeBeat.listenerEmotions?.[actorId] ?? 'neutral'
      }

      const getActionFor = (actorId: string): ActionKey => {
        if (!isPlayingRef.current) return 'idle'
        return activeBeat.actions?.[actorId] ?? 'idle'
      }

      // 3-person eye-lines across the living room
      const auntieGaze = speaker === 'maya' ? 1.0 : 0.72
      const alexGaze = speaker === 'auntie' ? -0.85 : speaker === 'maya' ? 0.85 : -0.45
      const mayaGaze = speaker === 'auntie' ? -1.0 : -0.68

      auntie.updateActing({
        time: t,
        dt,
        pose: auntieFrame.pose,
        isSpeaking: isPlayingRef.current && !pb.inPause && speaker === 'auntie',
        isPreparingToSpeak: isPlayingRef.current && pb.inPause && nextBeat?.speakerId === 'auntie',
        emotion: getEmotionFor('auntie'),
        action: getActionFor('auntie'),
        isMoving: auntieMoving,
        speechEnergy: auntieEnergy,
        blink: auntieFrame.blink,
        lookX: auntieFrame.lookX,
        lookY: auntieFrame.lookY,
        partnerDirection: 1,
        gazeBias: auntieGaze,
        pitchBias: 0.02,
      })

      alex.updateActing({
        time: t,
        dt,
        pose: alexFrame.pose,
        isSpeaking: isPlayingRef.current && !pb.inPause && speaker === 'alex',
        isPreparingToSpeak: isPlayingRef.current && pb.inPause && nextBeat?.speakerId === 'alex',
        emotion: getEmotionFor('alex'),
        action: getActionFor('alex'),
        isMoving: alexMoving,
        speechEnergy: alexEnergy,
        blink: alexFrame.blink,
        lookX: alexFrame.lookX,
        lookY: alexFrame.lookY,
        partnerDirection: -1,
        gazeBias: alexGaze,
        pitchBias: 0.02,
      })

      maya.updateActing({
        time: t,
        dt,
        pose: mayaFrame.pose,
        isSpeaking: isPlayingRef.current && !pb.inPause && speaker === 'maya',
        isPreparingToSpeak: isPlayingRef.current && pb.inPause && nextBeat?.speakerId === 'maya',
        emotion: getEmotionFor('maya'),
        action: getActionFor('maya'),
        isMoving: mayaMoving,
        speechEnergy: mayaEnergy,
        blink: mayaFrame.blink,
        lookX: mayaFrame.lookX,
        lookY: mayaFrame.lookY,
        partnerDirection: -1,
        gazeBias: mayaGaze,
        pitchBias: 0.02,
      })

      // Auto-Director Camera Framing
      if (!userDraggingCamRef.current) {
        const mode = cameraModeRef.current
        const ux = auntie.root.position.x
        const uz = auntie.root.position.z
        const ax = alex.root.position.x
        const az = alex.root.position.z
        const mx = maya.root.position.x
        const mz = maya.root.position.z

        if (mode === 'wide') {
          desiredCamPos.set(0.08, 1.38, 3.2)
          desiredCamTarget.set(0.08, 1.2, 0.1)
        } else if (mode === 'auntie') {
          desiredCamPos.set(ux + 0.28, 1.52, uz + 1.12)
          desiredCamTarget.set(ux, 1.44, uz)
        } else if (mode === 'alex') {
          desiredCamPos.set(ax, 1.58, az + 1.15)
          desiredCamTarget.set(ax, 1.52, az)
        } else if (mode === 'maya') {
          desiredCamPos.set(mx - 0.28, 1.48, mz + 1.12)
          desiredCamTarget.set(mx, 1.42, mz)
        } else {
          if (!isPlayingRef.current) {
            desiredCamPos.set(Math.sin(t * 0.25) * 0.18, 1.36, 3.05)
            desiredCamTarget.set(0, 1.2, 0.1)
          } else if (activeBeat.cameraHint === 'wide') {
            desiredCamPos.set(0.05, 1.36, 3.0)
            desiredCamTarget.set(0.05, 1.2, 0.12)
          } else if (activeBeat.cameraHint === 'action') {
            const focusX = speaker === 'maya' ? (ax + mx) * 0.5 : (ux + ax) * 0.5
            desiredCamPos.set(focusX + 0.15, 1.38, 2.45)
            desiredCamTarget.set(focusX, 1.24, 0.25)
          } else if (speaker === 'auntie') {
            desiredCamPos.set(ux + 0.34, 1.5, uz + 1.24)
            desiredCamTarget.set(ux + 0.08, 1.43, uz)
          } else if (speaker === 'alex') {
            desiredCamPos.set(ax - 0.12, 1.58, az + 1.26)
            desiredCamTarget.set(ax, 1.51, az)
          } else {
            desiredCamPos.set(mx - 0.34, 1.48, mz + 1.24)
            desiredCamTarget.set(mx - 0.08, 1.41, mz)
          }
        }

        const camLerp = 1 - Math.exp(-3.6 * dt)
        camera.position.lerp(desiredCamPos, camLerp)
        controls.target.lerp(desiredCamTarget, camLerp)
      }

      controls.update()
      renderer.render(scene, camera)
    }

    rafId = requestAnimationFrame(loop)

    const handleResize = () => {
      if (!host) return
      const w = Math.max(320, host.clientWidth || window.innerWidth)
      const h = Math.max(320, host.clientHeight || window.innerHeight)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setSize(w, h)
    }
    window.addEventListener('resize', handleResize)

    return () => {
      cancelAnimationFrame(rafId)
      window.removeEventListener('resize', handleResize)
      stopScene()
      controls.dispose()
      auntie.dispose()
      alex.dispose()
      maya.dispose()
      livingRoomSet.dispose()
      envTex.dispose()
      pmrem.dispose()
      renderer.dispose()
    }
  }, [stopScene])

  const activeBeat = SANITIZED_SCRIPT[beatIndex] ?? SANITIZED_SCRIPT[0]
  const activeWords = activeBeat.text.split(/\s+/).filter(Boolean)
  const speakerActor = CAST_LIBRARY[activeBeat.speakerId] ?? CAST_LIBRARY.auntie

  const badgeColor =
    activeBeat.speakerId === 'auntie'
      ? '#fb923c'
      : activeBeat.speakerId === 'alex'
        ? '#38bdf8'
        : '#f472b6'

  return (
    <main
      style={{
        position: 'relative',
        width: '100vw',
        height: '100vh',
        overflow: 'hidden',
        backgroundColor: '#1e2533',
        color: '#f8fafc',
        fontFamily: 'system-ui, -apple-system, sans-serif',
      }}
    >
      <div
        ref={canvasHostRef}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', zIndex: 1 }}
      />

      {/* Top Dialogue Subtitle HUD */}
      <div
        style={{
          position: 'fixed',
          top: '18px',
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 30,
          width: 'min(760px, 92vw)',
          backgroundColor: 'rgba(12, 17, 29, 0.88)',
          backdropFilter: 'blur(12px)',
          border: '1px solid rgba(255, 255, 255, 0.14)',
          borderRadius: '16px',
          padding: '14px 22px',
          textAlign: 'center',
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: '11px',
            letterSpacing: '0.12em',
            fontWeight: 700,
          }}
        >
          <span style={{ color: badgeColor, textTransform: 'uppercase' }}>
            {speakerActor.name} • <span style={{ color: '#94a3b8' }}>{activeBeat.emotion}</span>
          </span>
          <span style={{ color: '#94a3b8' }}>
            EP 01: UNMARRIED AMBUSH • BEAT {beatIndex + 1}/{SANITIZED_SCRIPT.length} •{' '}
            {formatClock(elapsedSec)}
          </span>
        </div>

        <div style={{ marginTop: '8px', fontSize: '17px', lineHeight: 1.45 }}>
          {activeWords.map((word: string, idx: number) => {
            const isCurrent = isPlaying && idx === activeWordIdx
            return (
              <span
                key={idx}
                style={{
                  margin: '0 3.5px',
                  color: isCurrent ? '#fcd34d' : '#f1f5f9',
                  fontWeight: isCurrent ? 700 : 400,
                  transition: 'color 0.08s ease',
                }}
              >
                {word}
              </span>
            )
          })}
        </div>
      </div>

      {/* Bottom Camera Angles, Beat Scrubber & Action Controls */}
      <div
        style={{
          position: 'fixed',
          bottom: '22px',
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 40,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '10px',
          width: 'min(660px, 94vw)',
        }}
      >
        <input
          type="range"
          min={0}
          max={SANITIZED_SCRIPT.length - 1}
          step={1}
          value={beatIndex}
          onChange={(e) => handleJumpToBeat(Number(e.target.value))}
          title="Scrub episode beats"
          style={{ width: '100%', accentColor: '#f59e0b', cursor: 'pointer' }}
        />

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            backgroundColor: 'rgba(12, 17, 29, 0.88)',
            backdropFilter: 'blur(12px)',
            border: '1px solid rgba(255, 255, 255, 0.14)',
            borderRadius: '999px',
            padding: '5px 12px',
          }}
        >
          {(
            [
              ['director', 'Auto Cam'],
              ['wide', 'Living Room'],
              ['auntie', 'Auntie Grace'],
              ['alex', 'Alex'],
              ['maya', 'Maya'],
            ] as [CameraMode, string][]
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => setCameraMode(mode)}
              style={{
                fontSize: '12px',
                fontWeight: 600,
                padding: '5px 11px',
                borderRadius: '999px',
                border: 'none',
                cursor: 'pointer',
                backgroundColor:
                  cameraMode === mode ? 'rgba(245, 158, 11, 0.25)' : 'transparent',
                color: cameraMode === mode ? '#fbbf24' : '#cbd5e1',
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button
            type="button"
            onClick={() => handleJumpToBeat(beatIndex - 1)}
            disabled={beatIndex === 0}
            style={{
              backgroundColor: 'rgba(15, 23, 42, 0.92)',
              color: beatIndex === 0 ? '#475569' : '#f1f5f9',
              fontWeight: 600,
              fontSize: '13px',
              padding: '10px 16px',
              borderRadius: '999px',
              border: '1px solid rgba(255, 255, 255, 0.16)',
              cursor: beatIndex === 0 ? 'not-allowed' : 'pointer',
            }}
          >
            Prev
          </button>

          <button
            type="button"
            onClick={handleStart}
            style={{
              backgroundColor: '#f59e0b',
              color: '#070b14',
              fontWeight: 700,
              fontSize: '15px',
              padding: '11px 28px',
              borderRadius: '999px',
              border: 'none',
              cursor: 'pointer',
              boxShadow: '0 8px 24px rgba(245, 158, 11, 0.35)',
            }}
          >
            {isPlaying ? 'Restart' : 'Action!'}
          </button>

          <button
            type="button"
            onClick={() => handleJumpToBeat(beatIndex + 1)}
            disabled={beatIndex >= SANITIZED_SCRIPT.length - 1}
            style={{
              backgroundColor: 'rgba(15, 23, 42, 0.92)',
              color: beatIndex >= SANITIZED_SCRIPT.length - 1 ? '#475569' : '#f1f5f9',
              fontWeight: 600,
              fontSize: '13px',
              padding: '10px 16px',
              borderRadius: '999px',
              border: '1px solid rgba(255, 255, 255, 0.16)',
              cursor: beatIndex >= SANITIZED_SCRIPT.length - 1 ? 'not-allowed' : 'pointer',
            }}
          >
            Next
          </button>

          {isPlaying && (
            <button
              type="button"
              onClick={stopScene}
              style={{
                backgroundColor: 'rgba(220, 38, 38, 0.85)',
                color: '#f8fafc',
                fontWeight: 600,
                fontSize: '13px',
                padding: '10px 18px',
                borderRadius: '999px',
                border: 'none',
                cursor: 'pointer',
              }}
            >
              Cut
            </button>
          )}
        </div>
      </div>
    </main>
  )
}