'use client'

import React, { useEffect, useRef, useState, useCallback } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { ActionKey, ActorBlocking, ActorRig, EmotionKey, ScriptBeat } from '../../studio/types'
import { buildActor, CAST_LIBRARY } from '../../studio/actorBuilder'
import { buildKitchenSet } from '../../studio/sets/kitchenSet'
import {
  ActorPerformanceController,
  BuiltLineTimeline,
  buildLineTimeline,
  pickVoiceForBlueprint,
  sampleTimelinePose,
  VISEME_POSES,
} from '../../studio/animationEngine'

type CameraMode = 'director' | 'wide' | 'alex' | 'maya' | 'leo'

const DEFAULT_STAGE_POSITIONS: Record<string, ActorBlocking> = {
  alex: { x: -0.58, z: 0.22, yaw: 0.42 },
  leo: { x: 0.02, z: 0.34, yaw: -0.05 },
  maya: { x: 0.58, z: 0.22, yaw: -0.44 },
}

const KITCHEN_COMEDY_SCRIPT: ScriptBeat[] = [
  // ACT 1: THE CRIME SCENE
  {
    speakerId: 'maya',
    emotion: 'angry',
    text: 'Hold everything. Nobody breathe. Who ate the last slice of double-fudge chocolate cake?',
    pauseAfter: 0.3,
    cameraHint: 'wide',
    actions: { maya: 'pointAccuse', alex: 'stepBack', leo: 'handsUp' },
    listenerEmotions: { alex: 'shocked', leo: 'shocked' },
  },
  {
    speakerId: 'alex',
    emotion: 'shocked',
    text: "Whoa, put the finger down! I've been standing by the stove making coffee for five whole minutes!",
    pauseAfter: 0.28,
    cameraHint: 'speaker',
    actions: { alex: 'handsUp', maya: 'inspectEvidence', leo: 'idle' },
    listenerEmotions: { maya: 'angry', leo: 'guilty' },
  },
  {
    speakerId: 'maya',
    emotion: 'angry',
    text: 'Funny, Alex, because yesterday you said one slice was never enough for a grown man.',
    pauseAfter: 0.32,
    cameraHint: 'speaker',
    actions: { maya: 'pointAccuse', alex: 'stepBack', leo: 'idle' },
    listenerEmotions: { alex: 'earnest', leo: 'amused' },
  },
  {
    speakerId: 'leo',
    emotion: 'warm',
    text: 'Yeah, Alex! Stealing cake is a serious crime. We should probably call the F.B.I. right now.',
    pauseAfter: 0.35,
    cameraHint: 'speaker',
    actions: { leo: 'pointAccuse', alex: 'facepalm', maya: 'intrigued' },
    listenerEmotions: { alex: 'amused', maya: 'intrigued' },
  },
  {
    speakerId: 'alex',
    emotion: 'earnest',
    text: "Wait a second... why is the witness sweating and licking his lips while blaming me?",
    pauseAfter: 0.35,
    cameraHint: 'speaker',
    actions: { alex: 'inspectEvidence', leo: 'stepBack', maya: 'inspectEvidence' },
    listenerEmotions: { leo: 'guilty', maya: 'intrigued' },
  },

  // ACT 2: DETECTIVE WORK & FROSTING EVIDENCE
  {
    speakerId: 'maya',
    emotion: 'intrigued',
    text: 'Hold on. Look at the floor. There is a trail of chocolate crumbs leading straight from the island...',
    pauseAfter: 0.25,
    cameraHint: 'action',
    actions: { maya: 'inspectEvidence', alex: 'inspectEvidence', leo: 'handsUp' },
    listenerEmotions: { leo: 'shocked' },
  },
  {
    speakerId: 'maya',
    emotion: 'shocked',
    text: 'Right to Leo’s sneakers! And Leo—why is there chocolate frosting on your nose and your hoodie?!',
    pauseAfter: 0.45,
    cameraHint: 'speaker',
    actions: { maya: 'pointAccuse', alex: 'pointAccuse', leo: 'stepBack' },
    listenerEmotions: { alex: 'amused', leo: 'guilty' },
  },
  {
    speakerId: 'leo',
    emotion: 'guilty',
    text: 'This brown stuff? Oh! That is... mud. From when I was fighting a bear in the backyard.',
    pauseAfter: 0.55,
    cameraHint: 'speaker',
    actions: { leo: 'handsUp', alex: 'facepalm', maya: 'idle' },
    listenerEmotions: { alex: 'amused', maya: 'angry' },
    voiceOverride: { rate: 1.15 },
  },
  {
    speakerId: 'alex',
    emotion: 'amused',
    text: 'A bear. In our fenced backyard. In the middle of Tuesday morning.',
    pauseAfter: 0.4,
    cameraHint: 'speaker',
    actions: { alex: 'facepalm', maya: 'idle', leo: 'guilty' },
    listenerEmotions: { maya: 'amused', leo: 'guilty' },
  },
  {
    speakerId: 'leo',
    emotion: 'passionate',
    text: 'Okay fine, not a bear! I was testing the kitchen air quality with my tongue to make sure the cake was not poisoned!',
    pauseAfter: 0.38,
    cameraHint: 'speaker',
    actions: { leo: 'passionate' as unknown as ActionKey, alex: 'stepBack', maya: 'facepalm' },
    listenerEmotions: { alex: 'shocked', maya: 'amused' },
    voiceOverride: { rate: 1.16, pitch: 1.48 },
  },

  // ACT 3: SCIENTIFIC EXCUSES
  {
    speakerId: 'maya',
    emotion: 'amused',
    text: 'Testing the air quality. By eating an entire quarter of a double-fudge cake.',
    pauseAfter: 0.35,
    cameraHint: 'speaker',
    actions: { maya: 'inspectEvidence', leo: 'idle', alex: 'amused' as unknown as ActionKey },
    listenerEmotions: { leo: 'earnest', alex: 'amused' },
  },
  {
    speakerId: 'leo',
    emotion: 'earnest',
    text: "Science requires thorough samples, Maya! If I stopped at one bite, the data wouldn't be accurate!",
    pauseAfter: 0.36,
    cameraHint: 'speaker',
    actions: { leo: 'pointAccuse', alex: 'amused' as unknown as ActionKey, maya: 'idle' },
    listenerEmotions: { alex: 'amused', maya: 'amused' },
  },
  {
    speakerId: 'alex',
    emotion: 'amused',
    text: 'He has a point, Maya. You cannot rush peer-reviewed dessert research.',
    pauseAfter: 0.3,
    cameraHint: 'speaker',
    actions: { alex: 'idle', maya: 'pointAccuse', leo: 'warm' },
    listenerEmotions: { maya: 'angry', leo: 'warm' },
  },
  {
    speakerId: 'maya',
    emotion: 'angry',
    text: 'Do not encourage him, Alex! Or you are joining him on cleanup duty!',
    pauseAfter: 0.32,
    cameraHint: 'speaker',
    actions: { maya: 'pointAccuse', alex: 'handsUp', leo: 'stepBack' },
    listenerEmotions: { alex: 'shocked', leo: 'shocked' },
  },
  {
    speakerId: 'alex',
    emotion: 'warm',
    text: 'I withdraw my statement! Lock him up, Detective!',
    pauseAfter: 0.34,
    cameraHint: 'speaker',
    actions: { alex: 'handsUp', maya: 'idle', leo: 'guilty' },
    listenerEmotions: { maya: 'amused', leo: 'guilty' },
  },

  // ACT 4: THE SENTENCE & GREAT ESCAPE
  {
    speakerId: 'maya',
    emotion: 'amused',
    text: 'Well, Doctor Leo, your next big scientific experiment is washing that entire tower of dirty dishes by the sink.',
    pauseAfter: 0.38,
    cameraHint: 'wide',
    actions: { maya: 'pointAccuse', leo: 'shocked' as unknown as ActionKey, alex: 'idle' },
    listenerEmotions: { leo: 'shocked', alex: 'amused' },
  },
  {
    speakerId: 'leo',
    emotion: 'shocked',
    text: 'Wash all nine plates?! Even the bowl with the crusted oatmeal on top?!',
    pauseAfter: 0.35,
    cameraHint: 'speaker',
    actions: { leo: 'handsUp', maya: 'idle', alex: 'idle' },
    listenerEmotions: { maya: 'amused', alex: 'amused' },
    voiceOverride: { pitch: 1.54, rate: 1.12 },
  },
  {
    speakerId: 'maya',
    emotion: 'warm',
    text: 'Every single dish. Yellow sponge is right there on the counter.',
    pauseAfter: 0.35,
    cameraHint: 'speaker',
    actions: { maya: 'pointAccuse', leo: 'guilty', alex: 'idle' },
    listenerEmotions: { leo: 'guilty', alex: 'warm' },
  },
  {
    speakerId: 'leo',
    emotion: 'moved',
    text: 'Oh no... ouch! Suddenly my tummy hurts! I think the cake actually WAS poisoned! Farewell, cruel world!',
    pauseAfter: 0.3,
    cameraHint: 'action',
    actions: { leo: 'clutchTummy', alex: 'facepalm', maya: 'facepalm' },
    listenerEmotions: { alex: 'amused', maya: 'amused' },
    voiceOverride: { rate: 0.84, pitch: 1.32 },
  },
  {
    speakerId: 'leo',
    emotion: 'guilty',
    text: 'I better go lie down in my room for three weeks—bye!',
    pauseAfter: 0.25,
    cameraHint: 'action',
    actions: { leo: 'runEscape', alex: 'pointAccuse', maya: 'shocked' as unknown as ActionKey },
    blocking: {
      leo: { x: 1.35, z: 0.42, yaw: 1.45, speed: 2.3 },
      alex: { x: 0.78, z: 0.44, yaw: 1.1, speed: 2.4 },
    },
    listenerEmotions: { alex: 'angry', maya: 'shocked' },
    voiceOverride: { rate: 1.24, pitch: 1.5 },
  },
  {
    speakerId: 'alex',
    emotion: 'amused',
    text: 'Not so fast, Houdini! You made a miraculous recovery the second you saw the exit door.',
    pauseAfter: 0.36,
    cameraHint: 'action',
    actions: { alex: 'pointAccuse', leo: 'handsUp', maya: 'amused' as unknown as ActionKey },
    blocking: {
      leo: { x: 1.15, z: 0.42, yaw: -1.2, speed: 1.8 },
    },
    listenerEmotions: { leo: 'guilty', maya: 'amused' },
  },
  {
    speakerId: 'leo',
    emotion: 'guilty',
    text: 'Okay, okay, the poison wore off! Can I at least eat one more crumb for strength?',
    pauseAfter: 0.32,
    cameraHint: 'speaker',
    actions: { leo: 'stepBack', alex: 'pointAccuse', maya: 'pointAccuse' },
    blocking: {
      leo: { x: 0.04, z: 0.34, yaw: -0.05, speed: 1.6 },
      alex: { x: -0.56, z: 0.22, yaw: 0.42, speed: 1.6 },
    },
    listenerEmotions: { alex: 'angry', maya: 'angry' },
  },
  {
    speakerId: 'maya',
    emotion: 'angry',
    text: 'Don’t you dare touch that cake stand!',
    pauseAfter: 0.25,
    cameraHint: 'speaker',
    actions: { maya: 'pointAccuse', leo: 'handsUp', alex: 'idle' },
    listenerEmotions: { leo: 'shocked', alex: 'amused' },
  },
  {
    speakerId: 'leo',
    emotion: 'warm',
    text: 'Fine! I am grabbing the yellow sponge. But I am charging twenty dollars an hour for lab work.',
    pauseAfter: 0.36,
    cameraHint: 'speaker',
    actions: { leo: 'idle', alex: 'amused' as unknown as ActionKey, maya: 'amused' as unknown as ActionKey },
    listenerEmotions: { alex: 'amused', maya: 'amused' },
  },
  {
    speakerId: 'alex',
    emotion: 'warm',
    text: 'Tell you what—finish those dishes, and we will bake a fresh cake tonight.',
    pauseAfter: 0.36,
    cameraHint: 'wide',
    actions: { alex: 'warm' as unknown as ActionKey, leo: 'handsUp', maya: 'warm' as unknown as ActionKey },
    listenerEmotions: { leo: 'warm', maya: 'warm' },
  },
  {
    speakerId: 'leo',
    emotion: 'amused',
    text: 'Deal! And I volunteer to be the official safety tester again!',
    pauseAfter: 0.6,
    cameraHint: 'wide',
    actions: { leo: 'handsUp', alex: 'facepalm', maya: 'amused' as unknown as ActionKey },
    listenerEmotions: { alex: 'amused', maya: 'amused' },
  },
]

function formatClock(sec: number): string {
  const clamped = Math.max(0, Math.floor(sec))
  const m = Math.floor(clamped / 60)
  const s = clamped % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

export default function KitchenComedyPage() {
  const canvasHostRef = useRef<HTMLDivElement | null>(null)
  const alexRigRef = useRef<ActorRig | null>(null)
  const mayaRigRef = useRef<ActorRig | null>(null)
  const leoRigRef = useRef<ActorRig | null>(null)

  const [isPlaying, setIsPlaying] = useState(false)
  const [beatIndex, setBeatIndex] = useState(0)
  const [activeWordIdx, setActiveWordIdx] = useState(-1)
  const [elapsedSec, setElapsedSec] = useState(0)
  const [cameraMode, setCameraMode] = useState<CameraMode>('director')

  const isPlayingRef = useRef(false)
  const cameraModeRef = useRef<CameraMode>('director')
  const userDraggingCamRef = useRef(false)

  // Live target blocking positions for each actor on stage
  const stageTargetsRef = useRef<Record<string, ActorBlocking>>({
    alex: { ...DEFAULT_STAGE_POSITIONS.alex },
    leo: { ...DEFAULT_STAGE_POSITIONS.leo },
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
    timeline: buildLineTimeline(KITCHEN_COMEDY_SCRIPT[0].text),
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
      alex: { ...DEFAULT_STAGE_POSITIONS.alex },
      leo: { ...DEFAULT_STAGE_POSITIONS.leo },
      maya: { ...DEFAULT_STAGE_POSITIONS.maya },
    }
    alexRigRef.current?.setPlacement(
      DEFAULT_STAGE_POSITIONS.alex.x,
      0,
      DEFAULT_STAGE_POSITIONS.alex.z,
      DEFAULT_STAGE_POSITIONS.alex.yaw
    )
    leoRigRef.current?.setPlacement(
      DEFAULT_STAGE_POSITIONS.leo.x,
      0,
      DEFAULT_STAGE_POSITIONS.leo.z,
      DEFAULT_STAGE_POSITIONS.leo.yaw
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
      if (idx >= KITCHEN_COMEDY_SCRIPT.length) {
        stopScene()
        return
      }

      const beat = KITCHEN_COMEDY_SCRIPT[idx]
      const timeline = buildLineTimeline(beat.text)
      const speakerBp = CAST_LIBRARY[beat.speakerId] ?? CAST_LIBRARY.alex

      // Apply any blocking updates for this beat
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
      const clamped = Math.max(0, Math.min(KITCHEN_COMEDY_SCRIPT.length - 1, targetIdx))
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel()
      }
      resetStagePositions()
      // Replay blocking up to target beat so actors stand in the right spots
      for (let i = 0; i <= clamped; i++) {
        const b = KITCHEN_COMEDY_SCRIPT[i].blocking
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
    scene.background = new THREE.Color(0x1b2432)
    scene.fog = new THREE.FogExp2(0x1b2432, 0.042)

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 40)
    camera.position.set(0, 1.36, 3.1)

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

    const islandWarmth = new THREE.PointLight(0xffedd5, 1.8, 5)
    islandWarmth.position.set(0, 2.1, -0.4)
    scene.add(islandWarmth)

    const kitchenSet = buildKitchenSet(scene)

    const alex = buildActor(scene, CAST_LIBRARY.alex)
    alex.setPlacement(
      DEFAULT_STAGE_POSITIONS.alex.x,
      0,
      DEFAULT_STAGE_POSITIONS.alex.z,
      DEFAULT_STAGE_POSITIONS.alex.yaw
    )
    alexRigRef.current = alex

    const leo = buildActor(scene, CAST_LIBRARY.leo)
    leo.setPlacement(
      DEFAULT_STAGE_POSITIONS.leo.x,
      0,
      DEFAULT_STAGE_POSITIONS.leo.z,
      DEFAULT_STAGE_POSITIONS.leo.yaw
    )
    leoRigRef.current = leo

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
    controls.target.set(0, 1.14, 0.15)
    controls.minDistance = 0.55
    controls.maxDistance = 5.2
    controls.addEventListener('start', () => {
      userDraggingCamRef.current = true
    })

    const alexPerf = new ActorPerformanceController()
    const mayaPerf = new ActorPerformanceController()
    const leoPerf = new ActorPerformanceController()

    const desiredCamPos = new THREE.Vector3(0, 1.36, 3.1)
    const desiredCamTarget = new THREE.Vector3(0, 1.14, 0.15)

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
        // Face direction of travel while moving
        const moveYaw = Math.atan2(dx, dz)
        rig.root.rotation.y = THREE.MathUtils.lerp(rig.root.rotation.y, moveYaw, 1 - Math.exp(-12 * dt))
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
      const activeBeat = KITCHEN_COMEDY_SCRIPT[pb.beatIdx] ?? KITCHEN_COMEDY_SCRIPT[0]

      let alexTarget = VISEME_POSES.sil
      let mayaTarget = VISEME_POSES.sil
      let leoTarget = VISEME_POSES.sil
      let alexEnergy = 0
      let mayaEnergy = 0
      let leoEnergy = 0

      if (isPlayingRef.current) {
        setElapsedSec((now - pb.sceneStartedAt) / 1000)

        if (!pb.inPause) {
          const lineElapsed = (now - pb.lineStartedAt) / 1000 + pb.timeOffset
          const sampled = sampleTimelinePose(pb.timeline, lineElapsed)
          if (sampled.wordIdx >= 0) setActiveWordIdx(sampled.wordIdx)

          if (activeBeat.speakerId === 'alex') {
            alexTarget = sampled.targetPose
            alexEnergy = sampled.energy
          } else if (activeBeat.speakerId === 'maya') {
            mayaTarget = sampled.targetPose
            mayaEnergy = sampled.energy
          } else {
            leoTarget = sampled.targetPose
            leoEnergy = sampled.energy
          }
        }
      }

      // Smoothly translate actors across the kitchen floor when blocking changes
      const alexMoving = moveRigTowardTarget(alex, stageTargetsRef.current.alex, dt)
      const leoMoving = moveRigTowardTarget(leo, stageTargetsRef.current.leo, dt)
      const mayaMoving = moveRigTowardTarget(maya, stageTargetsRef.current.maya, dt)

      const alexFrame = alexPerf.step(t, dt, alexTarget)
      const mayaFrame = mayaPerf.step(t, dt, mayaTarget)
      const leoFrame = leoPerf.step(t, dt, leoTarget)

      const nextBeat = KITCHEN_COMEDY_SCRIPT[pb.beatIdx + 1]
      const speaker = activeBeat.speakerId

      const getEmotionFor = (actorId: string): EmotionKey => {
        if (speaker === actorId) return activeBeat.emotion
        return activeBeat.listenerEmotions?.[actorId] ?? 'neutral'
      }

      const getActionFor = (actorId: string): ActionKey => {
        if (!isPlayingRef.current) return 'idle'
        return activeBeat.actions?.[actorId] ?? 'idle'
      }

      // Dynamic 3-person eye-lines based on current positions
      const alexToLeo = leo.root.position.x > alex.root.position.x ? 0.65 : -0.65
      const alexGaze = speaker === 'leo' ? alexToLeo : 1.0
      const alexPitch = speaker === 'leo' ? 0.16 : 0.02

      const mayaToLeo = leo.root.position.x > maya.root.position.x ? 0.65 : -0.65
      const mayaGaze = speaker === 'leo' ? mayaToLeo : -1.0
      const mayaPitch = speaker === 'leo' ? 0.16 : 0.02

      const leoGaze =
        speaker === 'alex'
          ? -0.95
          : speaker === 'maya'
            ? 0.95
            : Math.sin(t * 1.4) > 0
              ? 0.85
              : -0.85
      const leoPitch = -0.22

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
        partnerDirection: 1,
        gazeBias: alexGaze,
        pitchBias: alexPitch,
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
        pitchBias: mayaPitch,
      })

      leo.updateActing({
        time: t,
        dt,
        pose: leoFrame.pose,
        isSpeaking: isPlayingRef.current && !pb.inPause && speaker === 'leo',
        isPreparingToSpeak: isPlayingRef.current && pb.inPause && nextBeat?.speakerId === 'leo',
        emotion: getEmotionFor('leo'),
        action: getActionFor('leo'),
        isMoving: leoMoving,
        speechEnergy: leoEnergy,
        blink: leoFrame.blink,
        lookX: leoFrame.lookX,
        lookY: leoFrame.lookY,
        partnerDirection: 0,
        gazeBias: leoGaze,
        pitchBias: leoPitch,
      })

      // Auto-Director Camera Framing (tracks Leo & Alex during the escape chase!)
      if (!userDraggingCamRef.current) {
        const mode = cameraModeRef.current
        const ax = alex.root.position.x
        const az = alex.root.position.z
        const lx = leo.root.position.x
        const lz = leo.root.position.z
        const mx = maya.root.position.x
        const mz = maya.root.position.z

        if (mode === 'wide') {
          desiredCamPos.set(0.1, 1.34, 3.25)
          desiredCamTarget.set(0.1, 1.12, 0.1)
        } else if (mode === 'alex') {
          desiredCamPos.set(ax + 0.25, 1.58, az + 1.15)
          desiredCamTarget.set(ax, 1.52, az)
        } else if (mode === 'maya') {
          desiredCamPos.set(mx - 0.25, 1.48, mz + 1.15)
          desiredCamTarget.set(mx, 1.42, mz)
        } else if (mode === 'leo') {
          desiredCamPos.set(lx, 1.18, lz + 1.05)
          desiredCamTarget.set(lx, 1.1, lz)
        } else {
          if (!isPlayingRef.current) {
            desiredCamPos.set(Math.sin(t * 0.25) * 0.18, 1.34, 3.1)
            desiredCamTarget.set(0, 1.14, 0.1)
          } else if (activeBeat.cameraHint === 'wide') {
            desiredCamPos.set(0.08, 1.34, 3.05)
            desiredCamTarget.set(0.08, 1.14, 0.12)
          } else if (activeBeat.cameraHint === 'action') {
            // Dynamic action wide/medium framing that follows Leo's escape
            const focusX = (lx + ax) * 0.5
            desiredCamPos.set(focusX + 0.15, 1.32, 2.35)
            desiredCamTarget.set(focusX, 1.15, (lz + az) * 0.5)
          } else if (speaker === 'alex') {
            desiredCamPos.set(ax + 0.34, 1.56, az + 1.32)
            desiredCamTarget.set(ax + 0.08, 1.48, az)
          } else if (speaker === 'maya') {
            desiredCamPos.set(mx - 0.34, 1.48, mz + 1.32)
            desiredCamTarget.set(mx - 0.08, 1.4, mz)
          } else {
            desiredCamPos.set(lx, 1.18, lz + 1.15)
            desiredCamTarget.set(lx, 1.09, lz)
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
      alex.dispose()
      maya.dispose()
      leo.dispose()
      kitchenSet.dispose()
      envTex.dispose()
      pmrem.dispose()
      renderer.dispose()
    }
  }, [stopScene])

  const activeBeat = KITCHEN_COMEDY_SCRIPT[beatIndex] ?? KITCHEN_COMEDY_SCRIPT[0]
  const activeWords = activeBeat.text.split(/\s+/).filter(Boolean)
  const speakerActor = CAST_LIBRARY[activeBeat.speakerId] ?? CAST_LIBRARY.alex

  const badgeColor =
    activeBeat.speakerId === 'alex'
      ? '#38bdf8'
      : activeBeat.speakerId === 'maya'
        ? '#f472b6'
        : '#facc15'

  return (
    <main
      style={{
        position: 'relative',
        width: '100vw',
        height: '100vh',
        overflow: 'hidden',
        backgroundColor: '#1b2432',
        color: '#f8fafc',
        fontFamily: 'system-ui, -apple-system, sans-serif',
      }}
    >
      <div
        ref={canvasHostRef}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', zIndex: 1 }}
      />

      {/* Top Comedy Subtitle HUD */}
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
            KITCHEN COMEDY • BEAT {beatIndex + 1}/{KITCHEN_COMEDY_SCRIPT.length} •{' '}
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
          width: 'min(640px, 94vw)',
        }}
      >
        {/* Beat Scrubber Bar */}
        <input
          type="range"
          min={0}
          max={KITCHEN_COMEDY_SCRIPT.length - 1}
          step={1}
          value={beatIndex}
          onChange={(e) => handleJumpToBeat(Number(e.target.value))}
          title="Scrub scene beats"
          style={{ width: '100%', accentColor: '#0ea5e9', cursor: 'pointer' }}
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
              ['wide', 'Kitchen Wide'],
              ['alex', 'Alex'],
              ['maya', 'Maya'],
              ['leo', 'Leo (Boy)'],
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
                  cameraMode === mode ? 'rgba(56, 189, 248, 0.25)' : 'transparent',
                color: cameraMode === mode ? '#38bdf8' : '#cbd5e1',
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
              backgroundColor: '#0ea5e9',
              color: '#070b14',
              fontWeight: 700,
              fontSize: '15px',
              padding: '11px 28px',
              borderRadius: '999px',
              border: 'none',
              cursor: 'pointer',
              boxShadow: '0 8px 24px rgba(14, 165, 233, 0.35)',
            }}
          >
            {isPlaying ? 'Restart' : 'Action!'}
          </button>

          <button
            type="button"
            onClick={() => handleJumpToBeat(beatIndex + 1)}
            disabled={beatIndex >= KITCHEN_COMEDY_SCRIPT.length - 1}
            style={{
              backgroundColor: 'rgba(15, 23, 42, 0.92)',
              color: beatIndex >= KITCHEN_COMEDY_SCRIPT.length - 1 ? '#475569' : '#f1f5f9',
              fontWeight: 600,
              fontSize: '13px',
              padding: '10px 16px',
              borderRadius: '999px',
              border: '1px solid rgba(255, 255, 255, 0.16)',
              cursor: beatIndex >= KITCHEN_COMEDY_SCRIPT.length - 1 ? 'not-allowed' : 'pointer',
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