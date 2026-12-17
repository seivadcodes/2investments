'use client'

import React, { useEffect, useRef, useState, useCallback } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import {
  ActionKey,
  ActorRig,
  BlockingWaypoint,
  EmotionKey,
  PostureKey,
  ScriptBeat,
} from '../../studio/types'
import { buildActor, CAST_LIBRARY } from '../../studio/actorBuilder'
import { buildLivingRoomSet } from '../../studio/sets/livingRoomSet'
import {
  ActorPerformanceController,
  BuiltLineTimeline,
  buildLineTimeline,
  sampleTimelinePose,
  VISEME_POSES,
} from '../../studio/animationEngine'
import {
  DEFAULT_EDGE_CAST,
  EDGE_VOICES,
  EdgeRenderItem,
  EdgeVoiceEngine,
} from '../../studio/edgeVoiceEngine'

type CameraMode = 'director' | 'wide' | 'auntie' | 'alex' | 'maya'

interface ActorRuntimeState {
  x: number
  z: number
  yaw: number
  posture: PostureKey
  visible: boolean
  queue: BlockingWaypoint[]
}

const INITIAL_ACTOR_STATES: Record<string, Omit<ActorRuntimeState, 'queue'>> = {
  auntie: { x: -0.78, z: -0.82, yaw: 0.28, posture: 'sitting', visible: true },
  alex: { x: 0.22, z: -0.82, yaw: -0.32, posture: 'sitting', visible: true },
  maya: { x: 1.44, z: -0.62, yaw: -0.62, posture: 'sitting', visible: true },
}

const SUNDAY_VISIT_SCRIPT: ScriptBeat[] = [
  {
    speakerId: 'auntie',
    emotion: 'warm',
    text: 'Alex. You look very rested. Peaceful, even. Almost suspiciously peaceful.',
    pauseAfter: 0.35,
    cameraHint: 'speaker',
    actions: { auntie: 'sipTea', alex: 'idle', maya: 'idle' },
    listenerEmotions: { alex: 'deadpan', maya: 'amused' },
    gazeTargets: { auntie: 'alex', alex: 'auntie', maya: 'alex' },
  },
  {
    speakerId: 'alex',
    emotion: 'deadpan',
    text: 'Thanks, Auntie. Eight hours of sleep and minding my own business does wonders.',
    pauseAfter: 0.32,
    cameraHint: 'speaker',
    actions: { alex: 'talkingCalm', auntie: 'sipTea', maya: 'idle' },
    listenerEmotions: { auntie: 'intrigued', maya: 'amused' },
    gazeTargets: { alex: 'auntie', auntie: 'alex', maya: 'alex' },
  },
  {
    speakerId: 'auntie',
    emotion: 'earnest',
    text: 'Yes. That is what happens when nobody is in the house to remind you that you forgot to defrost the chicken.',
    pauseAfter: 0.38,
    cameraHint: 'twoShot',
    actions: { auntie: 'talkingCalm', alex: 'idle', maya: 'idle' },
    listenerEmotions: { alex: 'deadpan', maya: 'amused' },
    gazeTargets: { auntie: 'alex', alex: 'auntie', maya: 'auntie' },
  },
  {
    speakerId: 'alex',
    emotion: 'deadpan',
    text: 'I own a microwave, Auntie. Technology has solved chicken.',
    pauseAfter: 0.38,
    cameraHint: 'speaker',
    actions: { alex: 'shrug', auntie: 'crossedArms', maya: 'idle' },
    listenerEmotions: { auntie: 'deadpan', maya: 'amused' },
    gazeTargets: { alex: 'auntie', auntie: 'alex', maya: 'alex' },
  },
  {
    speakerId: 'auntie',
    emotion: 'earnest',
    text: 'Let us do simple arithmetic. You are thirty-one. Suppose you meet a sensible woman this Friday. Two years of dating, thirty-three. Engagement, thirty-four. By the time the baby can say Auntie Grace, my knees will be in a museum.',
    pauseAfter: 0.45,
    cameraHint: 'speaker',
    actions: { auntie: 'talkingEmphatic', alex: 'rubTemples', maya: 'idle' },
    listenerEmotions: { alex: 'deadpan', maya: 'amused' },
    gazeTargets: { auntie: 'alex', alex: 'auntie', maya: 'alex' },
  },
  {
    speakerId: 'maya',
    emotion: 'amused',
    text: 'To be fair, Auntie, give him credit. He did go on a lovely dinner date last month.',
    pauseAfter: 0.25,
    cameraHint: 'speaker',
    actions: { maya: 'talkingCalm', alex: 'idle', auntie: 'idle' },
    listenerEmotions: { alex: 'earnest', auntie: 'intrigued' },
    gazeTargets: { maya: 'auntie', alex: 'maya', auntie: 'maya' },
  },
  {
    speakerId: 'alex',
    emotion: 'earnest',
    text: 'Maya. Please. Just stay on your side of the room.',
    pauseAfter: 0.24,
    cameraHint: 'speaker',
    actions: { alex: 'pointTo', maya: 'idle', auntie: 'idle' },
    listenerEmotions: { maya: 'amused', auntie: 'intrigued' },
    gazeTargets: { alex: 'maya', maya: 'alex', auntie: 'alex' },
  },
  {
    speakerId: 'maya',
    emotion: 'amused',
    text: 'The waiter had not even brought the water yet, and she asked for his five-year plan. So Alex opened a spreadsheet on his phone.',
    pauseAfter: 0.45,
    cameraHint: 'wide',
    actions: { maya: 'talkingCalm', alex: 'rubTemples', auntie: 'idle' },
    listenerEmotions: { alex: 'guilty', auntie: 'shocked' },
    gazeTargets: { maya: 'auntie', alex: 'auntie', auntie: 'alex' },
  },
  {
    speakerId: 'auntie',
    emotion: 'shocked',
    text: 'A spreadsheet. On a first date. Alex, are you looking for a wife or an auditor?',
    pauseAfter: 0.38,
    cameraHint: 'speaker',
    actions: { auntie: 'wagFinger', alex: 'idle', maya: 'idle' },
    listenerEmotions: { alex: 'earnest', maya: 'amused' },
    gazeTargets: { auntie: 'alex', alex: 'auntie', maya: 'alex' },
  },
  {
    speakerId: 'alex',
    emotion: 'passionate',
    text: 'It had color-coded milestones! Anyone can respect clean formatting!',
    pauseAfter: 0.32,
    cameraHint: 'speaker',
    actions: { alex: 'talkingEmphatic', auntie: 'crossedArms', maya: 'idle' },
    listenerEmotions: { auntie: 'deadpan', maya: 'amused' },
    gazeTargets: { alex: 'auntie', auntie: 'alex', maya: 'alex' },
  },
  {
    speakerId: 'auntie',
    emotion: 'warm',
    text: 'Your cousin Brian did not use a spreadsheet. Brian met his wife in a supermarket aisle over avocados. Today they have a dog and a joint mortgage.',
    pauseAfter: 0.38,
    cameraHint: 'speaker',
    actions: { auntie: 'talkingCalm', alex: 'idle', maya: 'idle' },
    listenerEmotions: { alex: 'deadpan', maya: 'amused' },
    gazeTargets: { auntie: 'alex', alex: 'auntie', maya: 'alex' },
  },
  {
    speakerId: 'alex',
    emotion: 'deadpan',
    text: 'Brian also believes the moon is a government projector, Auntie. Anyway, I should go check my laundry before it develops a personality.',
    pauseAfter: 0.22,
    cameraHint: 'wide',
    actions: { alex: 'talkingCalm', auntie: 'idle', maya: 'idle' },
    listenerEmotions: { auntie: 'deadpan', maya: 'amused' },
    gazeTargets: { alex: 'doorway', auntie: 'alex', maya: 'alex' },
    waypoints: {
      alex: [
        { x: 0.22, z: -0.34, yaw: 0.4, posture: 'standing', speed: 1.05 },
        { x: 1.05, z: -0.1, yaw: 1.35, posture: 'standing', speed: 1.15 },
      ],
    },
  },
  {
    speakerId: 'auntie',
    emotion: 'deadpan',
    text: 'Sit back down, Alex. Your washing machine has been off since noon. I checked when I walked in.',
    pauseAfter: 0.85,
    cameraHint: 'wide',
    actions: { auntie: 'sipTea', alex: 'idle', maya: 'idle' },
    listenerEmotions: { alex: 'guilty', maya: 'amused' },
    gazeTargets: { auntie: 'alex', alex: 'auntie', maya: 'alex' },
    waypoints: {
      alex: [
        { x: 0.22, z: -0.34, yaw: -1.4, posture: 'standing', speed: 1.0 },
        { x: 0.22, z: -0.82, yaw: -0.32, posture: 'sitting', speed: 0.95 },
      ],
    },
  },
  {
    speakerId: 'alex',
    emotion: 'deadpan',
    text: 'You inspected my laundry room.',
    pauseAfter: 0.32,
    cameraHint: 'speaker',
    actions: { alex: 'idle', auntie: 'sipTea', maya: 'idle' },
    listenerEmotions: { auntie: 'warm', maya: 'amused' },
    gazeTargets: { alex: 'auntie', auntie: 'alex', maya: 'alex' },
  },
  {
    speakerId: 'auntie',
    emotion: 'warm',
    text: 'I inspect everything I love. Now relax. Pastor’s niece is dropping off fresh mangoes in ten minutes. I told her you are tall and you own a blender.',
    pauseAfter: 0.42,
    cameraHint: 'twoShot',
    actions: { auntie: 'talkingCalm', alex: 'idle', maya: 'idle' },
    listenerEmotions: { alex: 'shocked', maya: 'amused' },
    gazeTargets: { auntie: 'alex', alex: 'auntie', maya: 'alex' },
  },
  {
    speakerId: 'alex',
    emotion: 'shocked',
    text: 'You invited a stranger to my living room? With mangoes?',
    pauseAfter: 0.3,
    cameraHint: 'speaker',
    actions: { alex: 'handsUp', auntie: 'idle', maya: 'idle' },
    listenerEmotions: { auntie: 'warm', maya: 'amused' },
    gazeTargets: { alex: 'auntie', auntie: 'alex', maya: 'alex' },
  },
  {
    speakerId: 'auntie',
    emotion: 'intrigued',
    text: 'You are welcome. And Maya—stop smiling like a tourist. Her older brother is driving the car. He is an accountant, and he arrives early.',
    pauseAfter: 0.48,
    cameraHint: 'wide',
    actions: { auntie: 'pointTo', maya: 'idle', alex: 'idle' },
    listenerEmotions: { maya: 'shocked', alex: 'amused' },
    gazeTargets: { auntie: 'maya', maya: 'auntie', alex: 'maya' },
  },
  {
    speakerId: 'maya',
    emotion: 'deadpan',
    text: 'Right. I just remembered I do not live here. Good luck, Alex.',
    pauseAfter: 0.75,
    cameraHint: 'doorway',
    actions: { maya: 'talkingCalm', alex: 'idle', auntie: 'idle' },
    listenerEmotions: { alex: 'amused', auntie: 'intrigued' },
    gazeTargets: { maya: 'doorway', alex: 'doorway', auntie: 'doorway' },
    waypoints: {
      maya: [
        { x: 1.18, z: -0.16, yaw: 0.4, posture: 'standing', speed: 1.15 },
        { x: 2.95, z: -0.06, yaw: 1.5, posture: 'standing', speed: 1.35, hideOnArrive: true },
      ],
    },
  },
  {
    speakerId: 'alex',
    emotion: 'deadpan',
    text: 'She did not even take her purse.',
    pauseAfter: 0.38,
    cameraHint: 'twoShot',
    actions: { alex: 'idle', auntie: 'sipTea', maya: 'idle' },
    listenerEmotions: { auntie: 'amused' },
    gazeTargets: { alex: 'doorway', auntie: 'alex' },
  },
  {
    speakerId: 'auntie',
    emotion: 'warm',
    text: 'Good. That means she has to come back right after the mangoes arrive.',
    pauseAfter: 0.75,
    cameraHint: 'twoShot',
    actions: { auntie: 'sipTea', alex: 'rubTemples', maya: 'idle' },
    listenerEmotions: { alex: 'deadpan' },
    gazeTargets: { auntie: 'alex', alex: 'auntie' },
  },
]

function formatClock(sec: number): string {
  const clamped = Math.max(0, Math.floor(sec))
  const m = Math.floor(clamped / 60)
  const s = clamped % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

function normalizeAngle(a: number): number {
  let out = a
  while (out > Math.PI) out -= Math.PI * 2
  while (out < -Math.PI) out += Math.PI * 2
  return out
}

function lerpAngle(a: number, b: number, t: number): number {
  const diff = normalizeAngle(b - a)
  return a + diff * t
}

export default function SundayVisitEdgeTtsPage() {
  const canvasHostRef = useRef<HTMLDivElement | null>(null)
  const rigsRef = useRef<Record<string, ActorRig>>({})
  const voiceEngineRef = useRef<EdgeVoiceEngine | null>(null)

  const [isPlaying, setIsPlaying] = useState(false)
  const [beatIndex, setBeatIndex] = useState(0)
  const [activeWordIdx, setActiveWordIdx] = useState(-1)
  const [displaySec, setDisplaySec] = useState(0)
  const [cameraMode, setCameraMode] = useState<CameraMode>('director')
  const [showVoicePanel, setShowVoicePanel] = useState(false)
  const [edgeCast, setEdgeCast] = useState<Record<string, string>>(DEFAULT_EDGE_CAST)
  const [voiceStatus, setVoiceStatus] = useState<string>('Edge Neural TTS Ready')
  const [renderProgress, setRenderProgress] = useState<{
    done: number
    total: number
    msg: string
  } | null>(null)

  const edgeCastRef = useRef<Record<string, string>>(DEFAULT_EDGE_CAST)
  const isPlayingRef = useRef(false)
  const cameraModeRef = useRef<CameraMode>('director')
  const userDraggingCamRef = useRef(false)

  const lastSecRef = useRef(-1)
  const lastWordRef = useRef(-1)

  const actorStatesRef = useRef<Record<string, ActorRuntimeState>>({
    auntie: { ...INITIAL_ACTOR_STATES.auntie, queue: [] },
    alex: { ...INITIAL_ACTOR_STATES.alex, queue: [] },
    maya: { ...INITIAL_ACTOR_STATES.maya, queue: [] },
  })

  const playbackRef = useRef<{
    beatIdx: number
    timeline: BuiltLineTimeline
    clockMode: 'audio' | 'perf'
    audioStartTime: number
    lineStartedAt: number
    timeOffset: number
    inPause: boolean
    sceneStartedAt: number
    sessionToken: number
  }>({
    beatIdx: 0,
    timeline: buildLineTimeline(SUNDAY_VISIT_SCRIPT[0].text),
    clockMode: 'perf',
    audioStartTime: 0,
    lineStartedAt: 0,
    timeOffset: 0,
    inPause: false,
    sceneStartedAt: 0,
    sessionToken: 0,
  })

  useEffect(() => {
    edgeCastRef.current = edgeCast
  }, [edgeCast])

  useEffect(() => {
    cameraModeRef.current = cameraMode
    userDraggingCamRef.current = false
  }, [cameraMode])

  const getEngine = useCallback((): EdgeVoiceEngine => {
    if (!voiceEngineRef.current) {
      voiceEngineRef.current = new EdgeVoiceEngine()
    }
    return voiceEngineRef.current
  }, [])

  const resetStage = useCallback(() => {
    ;(['auntie', 'alex', 'maya'] as const).forEach((id) => {
      const init = INITIAL_ACTOR_STATES[id]
      actorStatesRef.current[id] = { ...init, queue: [] }
      const rig = rigsRef.current[id]
      if (rig) {
        rig.setPlacement(init.x, 0, init.z, init.yaw)
        rig.setVisible(init.visible)
      }
    })
  }, [])

  const stopAudio = useCallback(() => {
    voiceEngineRef.current?.stop()
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel()
    }
  }, [])

  const stopScene = useCallback(() => {
    playbackRef.current.sessionToken += 1
    setRenderProgress(null)
    stopAudio()
    isPlayingRef.current = false
    setIsPlaying(false)
    lastWordRef.current = -1
    lastSecRef.current = 0
    setActiveWordIdx(-1)
    setDisplaySec(0)
    resetStage()
  }, [resetStage, stopAudio])

  const buildPreRenderQueue = useCallback((): EdgeRenderItem[] => {
    return SUNDAY_VISIT_SCRIPT.map((beat) => {
      const speakerBp = CAST_LIBRARY[beat.speakerId] ?? CAST_LIBRARY.auntie
      const voiceId = edgeCastRef.current[beat.speakerId] ?? DEFAULT_EDGE_CAST[beat.speakerId]
      const rate = beat.voiceOverride?.rate ?? speakerBp.voice.rate
      return { text: beat.text, voiceId, rate }
    })
  }, [])

  const testEdgeVoice = useCallback(
    async (actorId: string) => {
      stopAudio()
      const engine = getEngine()
      const voiceId = edgeCastRef.current[actorId] ?? DEFAULT_EDGE_CAST[actorId]
      const sample =
        actorId === 'auntie'
          ? 'By the time the baby can say Auntie Grace, my knees will be in a museum.'
          : actorId === 'alex'
            ? 'It had color-coded milestones. Anyone can respect clean formatting.'
            : 'Right. I just remembered I do not live here.'

      try {
        setVoiceStatus(`Testing ${CAST_LIBRARY[actorId].name}…`)
        const clip = await engine.synthesize(sample, voiceId, CAST_LIBRARY[actorId].voice.rate)
        setVoiceStatus('Edge Neural TTS Ready')
        engine.playClip(
          clip,
          () => undefined,
          () => undefined
        )
      } catch (err) {
        console.error('Edge TTS test failed:', err)
        setVoiceStatus('TTS API error — check terminal')
      }
    },
    [getEngine, stopAudio]
  )

  const handleClearCache = useCallback(async () => {
    stopScene()
    await getEngine().clearAllCache()
    setVoiceStatus('Voice cache cleared')
  }, [getEngine, stopScene])

  const playBeat = useCallback(
    async (idx: number, sessionToken: number) => {
      if (playbackRef.current.sessionToken !== sessionToken) return
      if (idx >= SUNDAY_VISIT_SCRIPT.length) {
        stopScene()
        return
      }

      const beat = SUNDAY_VISIT_SCRIPT[idx]
      const speakerBp = CAST_LIBRARY[beat.speakerId] ?? CAST_LIBRARY.auntie
      const voiceId = edgeCastRef.current[beat.speakerId] ?? DEFAULT_EDGE_CAST[beat.speakerId]
      const rate = beat.voiceOverride?.rate ?? speakerBp.voice.rate

      if (beat.waypoints) {
        Object.entries(beat.waypoints).forEach(([actorId, wps]) => {
          const st = actorStatesRef.current[actorId]
          if (st) {
            st.queue = wps.map((wp) => ({ ...wp }))
          }
        })
      }

      playbackRef.current.beatIdx = idx
      playbackRef.current.inPause = true
      setBeatIndex(idx)
      lastWordRef.current = 0
      setActiveWordIdx(0)

      const advanceAfterPause = () => {
        if (playbackRef.current.sessionToken !== sessionToken) return
        playbackRef.current.inPause = true
        lastWordRef.current = -1
        setActiveWordIdx(-1)
        setTimeout(() => {
          void playBeat(idx + 1, sessionToken)
        }, beat.pauseAfter * 1000)
      }

      const engine = getEngine()

      try {
        let clip = engine.getMemoryCachedClip(beat.text, voiceId, rate)
        if (!clip) {
          setVoiceStatus(`Fetching ${speakerBp.name}…`)
          clip = await engine.synthesize(beat.text, voiceId, rate)
        }
        if (playbackRef.current.sessionToken !== sessionToken) return

        setVoiceStatus(`Speaking: ${speakerBp.name}`)
        playbackRef.current.timeline = clip.timeline
        playbackRef.current.clockMode = 'audio'
        playbackRef.current.inPause = false

        engine.playClip(
          clip,
          (audioStartTime) => {
            if (playbackRef.current.sessionToken !== sessionToken) return
            playbackRef.current.audioStartTime = audioStartTime
          },
          () => advanceAfterPause()
        )
        return
      } catch (err) {
        console.warn('Edge TTS route failed, falling back to browser SpeechSynthesis:', err)
        setVoiceStatus('Fallback: Browser SpeechSynthesis')
      }

      if (playbackRef.current.sessionToken !== sessionToken) return
      const fallbackTimeline = buildLineTimeline(beat.text)
      playbackRef.current.timeline = fallbackTimeline
      playbackRef.current.clockMode = 'perf'
      playbackRef.current.lineStartedAt = performance.now()
      playbackRef.current.timeOffset = 0
      playbackRef.current.inPause = false

      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel()
        const utterance = new SpeechSynthesisUtterance(beat.text)
        utterance.rate = rate
        utterance.pitch = speakerBp.voice.pitch
        utterance.onstart = () => {
          if (playbackRef.current.sessionToken !== sessionToken) return
          playbackRef.current.lineStartedAt = performance.now()
          playbackRef.current.timeOffset = 0
        }
        utterance.onend = () => advanceAfterPause()
        utterance.onerror = () => setTimeout(advanceAfterPause, fallbackTimeline.totalDuration * 1000)
        window.speechSynthesis.speak(utterance)
      } else {
        setTimeout(advanceAfterPause, fallbackTimeline.totalDuration * 1000)
      }
    },
    [getEngine, stopScene]
  )

  const handleStart = useCallback(async () => {
    stopScene()
    const engine = getEngine()
    engine.getAudioContext()

    const token = playbackRef.current.sessionToken + 1
    playbackRef.current.sessionToken = token

    const queue = buildPreRenderQueue()

    try {
      const ok = await engine.preRenderBatch(
        queue,
        (done, total, msg) => {
          if (playbackRef.current.sessionToken !== token) return
          setVoiceStatus(msg)
          if (done < total) {
            setRenderProgress({ done, total, msg })
          }
        },
        () => playbackRef.current.sessionToken !== token
      )

      setRenderProgress(null)
      if (!ok || playbackRef.current.sessionToken !== token) return
    } catch (err) {
      setRenderProgress(null)
      console.warn('Edge TTS pre-render failed, proceeding with fallback:', err)
    }

    playbackRef.current.sceneStartedAt = performance.now()
    isPlayingRef.current = true
    setIsPlaying(true)
    setCameraMode('director')
    void playBeat(0, token)
  }, [buildPreRenderQueue, getEngine, playBeat, stopScene])

  const handleJumpToBeat = useCallback(
    (targetIdx: number) => {
      const clamped = Math.max(0, Math.min(SUNDAY_VISIT_SCRIPT.length - 1, targetIdx))
      stopAudio()
      getEngine().getAudioContext()
      resetStage()

      for (let i = 0; i < clamped; i++) {
        const wpsMap = SUNDAY_VISIT_SCRIPT[i].waypoints
        if (!wpsMap) continue
        Object.entries(wpsMap).forEach(([actorId, wps]) => {
          const lastWp = wps[wps.length - 1]
          const st = actorStatesRef.current[actorId]
          const rig = rigsRef.current[actorId]
          if (st && lastWp) {
            st.x = lastWp.x
            st.z = lastWp.z
            if (lastWp.yaw !== undefined) st.yaw = lastWp.yaw
            if (lastWp.posture) st.posture = lastWp.posture
            if (lastWp.hideOnArrive) st.visible = false
            rig?.setPlacement(st.x, 0, st.z, st.yaw)
            rig?.setVisible(st.visible)
          }
        })
      }

      const token = playbackRef.current.sessionToken + 1
      playbackRef.current.sessionToken = token
      if (!isPlayingRef.current) {
        playbackRef.current.sceneStartedAt = performance.now()
        isPlayingRef.current = true
        setIsPlaying(true)
      }
      void playBeat(clamped, token)
    },
    [getEngine, playBeat, resetStage, stopAudio]
  )

  useEffect(() => {
    const host = canvasHostRef.current
    if (!host) return

    const width = Math.max(320, host.clientWidth || window.innerWidth)
    const height = Math.max(320, host.clientHeight || window.innerHeight)

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x1b2230)
    scene.fog = new THREE.FogExp2(0x1b2230, 0.038)

    const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 40)
    camera.position.set(0.15, 1.32, 2.85)

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    })
    renderer.setSize(width, height)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.08
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap

    host.innerHTML = ''
    host.appendChild(renderer.domElement)

    const pmrem = new THREE.PMREMGenerator(renderer)
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environment = envTex

    const sunKey = new THREE.DirectionalLight(0xfff1d6, 2.45)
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

    const livingRoomSet = buildLivingRoomSet(scene)

    const auntie = buildActor(scene, CAST_LIBRARY.auntie)
    const alex = buildActor(scene, CAST_LIBRARY.alex)
    const maya = buildActor(scene, CAST_LIBRARY.maya)

    rigsRef.current = { auntie, alex, maya }
    ;(['auntie', 'alex', 'maya'] as const).forEach((id) => {
      const init = INITIAL_ACTOR_STATES[id]
      rigsRef.current[id].setPlacement(init.x, 0, init.z, init.yaw)
      rigsRef.current[id].setVisible(init.visible)
    })

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.target.set(0.1, 1.05, -0.55)
    controls.minDistance = 0.65
    controls.maxDistance = 5.4
    controls.addEventListener('start', () => {
      userDraggingCamRef.current = true
    })

    const perfs: Record<string, ActorPerformanceController> = {
      auntie: new ActorPerformanceController(),
      alex: new ActorPerformanceController(),
      maya: new ActorPerformanceController(),
    }

    const desiredCamPos = new THREE.Vector3(0.15, 1.32, 2.85)
    const desiredCamTarget = new THREE.Vector3(0.1, 1.05, -0.55)

    let lastNow = performance.now()
    let rafId = 0

    const stepActorLocomotion = (id: string, dt: number): number => {
      const st = actorStatesRef.current[id]
      const rig = rigsRef.current[id]
      if (!st || !rig || !st.visible) return 0

      if (st.queue.length === 0) {
        rig.root.rotation.y = lerpAngle(rig.root.rotation.y, st.yaw, 1 - Math.exp(-7 * dt))
        return 0
      }

      const wp = st.queue[0]
      if (wp.posture === 'standing' && st.posture === 'sitting') {
        st.posture = 'standing'
      }

      const dx = wp.x - st.x
      const dz = wp.z - st.z
      const dist = Math.hypot(dx, dz)
      const speed = wp.speed ?? 1.2

      if (dist > 0.018) {
        const step = Math.min(dist, speed * dt)
        st.x += (dx / dist) * step
        st.z += (dz / dist) * step
        rig.root.position.set(st.x, 0, st.z)

        const travelYaw = Math.atan2(dx, dz)
        rig.root.rotation.y = lerpAngle(rig.root.rotation.y, travelYaw, 1 - Math.exp(-9 * dt))

        if (wp.hideOnArrive && st.x > 2.58) {
          st.visible = false
          rig.setVisible(false)
          st.queue.shift()
          return 0
        }

        return step / Math.max(dt, 0.001)
      } else {
        st.x = wp.x
        st.z = wp.z
        if (wp.yaw !== undefined) st.yaw = wp.yaw
        if (wp.posture) st.posture = wp.posture
        rig.root.position.set(st.x, 0, st.z)

        if (wp.hideOnArrive) {
          st.visible = false
          rig.setVisible(false)
        }
        st.queue.shift()
        return 0
      }
    }

    const computeGazeYaw = (actorId: string, targetId?: string): number => {
      const st = actorStatesRef.current[actorId]
      const rig = rigsRef.current[actorId]
      if (!st || !rig || !targetId) return 0

      let tx = 0
      let tz = 0
      if (targetId === 'doorway') {
        tx = 2.45
        tz = -0.08
      } else if (targetId === 'camera') {
        tx = camera.position.x
        tz = camera.position.z
      } else {
        const targetSt = actorStatesRef.current[targetId]
        if (!targetSt || !targetSt.visible) {
          tx = 2.45
          tz = -0.08
        } else {
          tx = targetSt.x
          tz = targetSt.z
        }
      }

      const worldAngle = Math.atan2(tx - st.x, tz - st.z)
      return normalizeAngle(worldAngle - rig.root.rotation.y)
    }

    const loop = (now: number) => {
      rafId = requestAnimationFrame(loop)
      const dt = Math.min(0.05, (now - lastNow) / 1000)
      lastNow = now
      const t = now / 1000

      const pb = playbackRef.current
      const activeBeat = SUNDAY_VISIT_SCRIPT[pb.beatIdx] ?? SUNDAY_VISIT_SCRIPT[0]

      const targetPoses: Record<string, typeof VISEME_POSES.sil> = {
        auntie: VISEME_POSES.sil,
        alex: VISEME_POSES.sil,
        maya: VISEME_POSES.sil,
      }
      const energies: Record<string, number> = { auntie: 0, alex: 0, maya: 0 }

      if (isPlayingRef.current) {
        const secFloor = Math.floor((now - pb.sceneStartedAt) / 1000)
        if (secFloor !== lastSecRef.current) {
          lastSecRef.current = secFloor
          setDisplaySec(secFloor)
        }

        if (!pb.inPause) {
          const lineElapsed =
            pb.clockMode === 'audio' && voiceEngineRef.current
              ? Math.max(0, voiceEngineRef.current.getCurrentAudioTime() - pb.audioStartTime)
              : (now - pb.lineStartedAt) / 1000 + pb.timeOffset

          const sampled = sampleTimelinePose(pb.timeline, lineElapsed)
          if (sampled.wordIdx >= 0 && sampled.wordIdx !== lastWordRef.current) {
            lastWordRef.current = sampled.wordIdx
            setActiveWordIdx(sampled.wordIdx)
          }
          targetPoses[activeBeat.speakerId] = sampled.targetPose
          energies[activeBeat.speakerId] = sampled.energy
        }
      }

      const nextBeat = SUNDAY_VISIT_SCRIPT[pb.beatIdx + 1]
      const speaker = activeBeat.speakerId

      ;(['auntie', 'alex', 'maya'] as const).forEach((id) => {
        const moveSpeed = stepActorLocomotion(id, dt)
        const st = actorStatesRef.current[id]
        const rig = rigsRef.current[id]
        if (!st.visible) return

        const frame = perfs[id].step(t, dt, targetPoses[id])
        const isSpeaking = isPlayingRef.current && !pb.inPause && speaker === id
        const isPreparing = isPlayingRef.current && pb.inPause && nextBeat?.speakerId === id

        const emotion: EmotionKey =
          speaker === id
            ? activeBeat.emotion
            : (activeBeat.listenerEmotions?.[id] ?? 'neutral')
        const action: ActionKey = isPlayingRef.current
          ? (activeBeat.actions?.[id] ?? 'idle')
          : 'idle'

        const gazeTarget = activeBeat.gazeTargets?.[id] ?? (speaker === id ? undefined : speaker)
        const gazeYaw = computeGazeYaw(id, gazeTarget)

        let gazePitch = 0
        if (gazeTarget && actorStatesRef.current[gazeTarget]) {
          const targetPosture = actorStatesRef.current[gazeTarget].posture
          if (st.posture === 'sitting' && targetPosture === 'standing') gazePitch = -0.18
          else if (st.posture === 'standing' && targetPosture === 'sitting') gazePitch = 0.16
        }

        rig.updateActing({
          time: t,
          dt,
          pose: frame.pose,
          isSpeaking,
          isPreparingToSpeak: isPreparing,
          posture: st.posture,
          emotion,
          action,
          moveSpeed,
          speechEnergy: energies[id],
          blink: frame.blink,
          lookX: frame.lookX,
          lookY: frame.lookY,
          gazeYaw,
          gazePitch,
        })
      })

      if (!userDraggingCamRef.current) {
        const mode = cameraModeRef.current
        const au = actorStatesRef.current.auntie
        const al = actorStatesRef.current.alex
        const ma = actorStatesRef.current.maya

        const headY = (st: ActorRuntimeState, hScale: number) =>
          (st.posture === 'sitting' ? 1.14 : 1.54) * hScale

        if (mode === 'wide') {
          desiredCamPos.set(0.2, 1.38, 2.95)
          desiredCamTarget.set(0.15, 1.0, -0.58)
        } else if (mode === 'auntie') {
          desiredCamPos.set(au.x + 0.3, headY(au, 0.97) + 0.08, au.z + 1.25)
          desiredCamTarget.set(au.x, headY(au, 0.97), au.z)
        } else if (mode === 'alex') {
          desiredCamPos.set(al.x - 0.18, headY(al, 1.02) + 0.08, al.z + 1.25)
          desiredCamTarget.set(al.x, headY(al, 1.02), al.z)
        } else if (mode === 'maya') {
          desiredCamPos.set(ma.x - 0.45, headY(ma, 0.94) + 0.08, ma.z + 1.25)
          desiredCamTarget.set(ma.x, headY(ma, 0.94), ma.z)
        } else {
          if (!isPlayingRef.current) {
            desiredCamPos.set(0.15 + Math.sin(t * 0.22) * 0.14, 1.34, 2.85)
            desiredCamTarget.set(0.15, 1.02, -0.58)
          } else if (activeBeat.cameraHint === 'wide') {
            desiredCamPos.set(0.22, 1.38, 2.95)
            desiredCamTarget.set(0.2, 1.02, -0.52)
          } else if (activeBeat.cameraHint === 'twoShot') {
            desiredCamPos.set(-0.26, 1.24, 1.48)
            desiredCamTarget.set(-0.28, 1.08, -0.78)
          } else if (activeBeat.cameraHint === 'doorway') {
            desiredCamPos.set(0.85, 1.38, 2.35)
            desiredCamTarget.set(1.65, 1.12, -0.25)
          } else if (speaker === 'auntie') {
            desiredCamPos.set(au.x + 0.42, headY(au, 0.97) + 0.08, au.z + 1.42)
            desiredCamTarget.set(au.x + 0.08, headY(au, 0.97) - 0.02, au.z)
          } else if (speaker === 'alex') {
            desiredCamPos.set(al.x - 0.28, headY(al, 1.02) + 0.08, al.z + 1.42)
            desiredCamTarget.set(al.x - 0.04, headY(al, 1.02) - 0.02, al.z)
          } else {
            desiredCamPos.set(ma.x - 0.55, headY(ma, 0.94) + 0.08, ma.z + 1.42)
            desiredCamTarget.set(ma.x - 0.08, headY(ma, 0.94) - 0.02, ma.z)
          }
        }

        const camLerp = 1 - Math.exp(-3.0 * dt)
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
      voiceEngineRef.current?.dispose()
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

  const activeBeat = SUNDAY_VISIT_SCRIPT[beatIndex] ?? SUNDAY_VISIT_SCRIPT[0]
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
        backgroundColor: '#1b2230',
        color: '#f8fafc',
        fontFamily: 'system-ui, -apple-system, sans-serif',
      }}
    >
      <div
        ref={canvasHostRef}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', zIndex: 1 }}
      />

      {/* Quick Pre-Render Overlay (~2-3s once, 0s on cached replays) */}
      {renderProgress && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 50,
            backgroundColor: 'rgba(11, 16, 27, 0.65)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div
            style={{
              width: 'min(400px, 90vw)',
              backgroundColor: 'rgba(15, 23, 42, 0.96)',
              border: '1px solid rgba(255, 255, 255, 0.16)',
              borderRadius: '16px',
              padding: '20px 24px',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ fontSize: '15px', fontWeight: 700, color: '#fbbf24' }}>
              Generating Episode Voices
            </div>
            <div style={{ fontSize: '13px', color: '#cbd5e1' }}>{renderProgress.msg}</div>
            <div
              style={{
                width: '100%',
                height: '8px',
                borderRadius: '999px',
                backgroundColor: '#1e293b',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${Math.round((renderProgress.done / Math.max(1, renderProgress.total)) * 100)}%`,
                  height: '100%',
                  backgroundColor: '#f59e0b',
                  transition: 'width 0.15s ease',
                }}
              />
            </div>
            <button
              type="button"
              onClick={stopScene}
              style={{
                alignSelf: 'center',
                backgroundColor: 'rgba(220, 38, 38, 0.85)',
                color: '#f8fafc',
                border: 'none',
                borderRadius: '999px',
                padding: '6px 16px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Top Subtitle & Status HUD */}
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
            letterSpacing: '0.1em',
            fontWeight: 700,
          }}
        >
          <span style={{ color: badgeColor, textTransform: 'uppercase' }}>
            {speakerActor.name}
          </span>
          <span style={{ color: '#38bdf8', fontWeight: 600 }}>{voiceStatus}</span>
          <span style={{ color: '#94a3b8' }}>
            BEAT {beatIndex + 1}/{SUNDAY_VISIT_SCRIPT.length} • {formatClock(displaySec)}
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
                }}
              >
                {word}
              </span>
            )
          })}
        </div>
      </div>

      {/* Edge Neural Voice Casting Panel */}
      {showVoicePanel && (
        <div
          style={{
            position: 'fixed',
            bottom: '132px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 45,
            width: 'min(540px, 92vw)',
            backgroundColor: 'rgba(12, 17, 29, 0.95)',
            backdropFilter: 'blur(14px)',
            border: '1px solid rgba(255, 255, 255, 0.16)',
            borderRadius: '14px',
            padding: '14px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: '12px',
              color: '#94a3b8',
              fontWeight: 600,
            }}
          >
            <span>Microsoft Edge Neural Voices (/api/tts)</span>
            <button
              type="button"
              onClick={() => void handleClearCache()}
              style={{
                backgroundColor: 'rgba(239, 68, 68, 0.2)',
                color: '#fca5a5',
                border: 'none',
                borderRadius: '6px',
                padding: '3px 8px',
                fontSize: '11px',
                cursor: 'pointer',
              }}
            >
              Clear Cache
            </button>
          </div>
          {(['auntie', 'alex', 'maya'] as const).map((id) => (
            <div key={id} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ width: '92px', fontSize: '12px', fontWeight: 700 }}>
                {CAST_LIBRARY[id].name}
              </span>
              <select
                value={edgeCast[id]}
                onChange={(e) =>
                  setEdgeCast((prev) => ({ ...prev, [id]: e.target.value }))
                }
                style={{
                  flex: 1,
                  backgroundColor: '#1e293b',
                  color: '#f8fafc',
                  border: '1px solid rgba(255,255,255,0.16)',
                  borderRadius: '8px',
                  padding: '5px 8px',
                  fontSize: '12px',
                }}
              >
                {EDGE_VOICES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void testEdgeVoice(id)}
                style={{
                  backgroundColor: 'rgba(245, 158, 11, 0.22)',
                  color: '#fbbf24',
                  border: 'none',
                  borderRadius: '8px',
                  padding: '5px 10px',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Test
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Bottom Camera Angles, Beat Scrubber & Action Controls */}
      <div
        style={{
          position: 'fixed',
          bottom: '20px',
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 40,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '10px',
          width: 'min(680px, 94vw)',
        }}
      >
        <input
          type="range"
          min={0}
          max={SUNDAY_VISIT_SCRIPT.length - 1}
          step={1}
          value={beatIndex}
          onChange={(e) => handleJumpToBeat(Number(e.target.value))}
          title="Scrub scene beats"
          style={{ width: '100%', accentColor: '#f59e0b', cursor: 'pointer' }}
        />

        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'center',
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

          <div style={{ width: '1px', height: '16px', backgroundColor: 'rgba(255,255,255,0.16)' }} />

          <button
            type="button"
            onClick={() => setShowVoicePanel((v) => !v)}
            style={{
              fontSize: '12px',
              fontWeight: 600,
              padding: '5px 11px',
              borderRadius: '999px',
              border: 'none',
              cursor: 'pointer',
              backgroundColor: showVoicePanel ? 'rgba(56, 189, 248, 0.25)' : 'transparent',
              color: showVoicePanel ? '#38bdf8' : '#cbd5e1',
            }}
          >
            Voices
          </button>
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
            onClick={() => void handleStart()}
            disabled={Boolean(renderProgress)}
            style={{
              backgroundColor: '#f59e0b',
              color: '#070b14',
              fontWeight: 700,
              fontSize: '15px',
              padding: '11px 28px',
              borderRadius: '999px',
              border: 'none',
              cursor: renderProgress ? 'wait' : 'pointer',
              boxShadow: '0 8px 24px rgba(245, 158, 11, 0.35)',
            }}
          >
            {isPlaying ? 'Restart' : 'Action!'}
          </button>

          <button
            type="button"
            onClick={() => handleJumpToBeat(beatIndex + 1)}
            disabled={beatIndex >= SUNDAY_VISIT_SCRIPT.length - 1}
            style={{
              backgroundColor: 'rgba(15, 23, 42, 0.92)',
              color: beatIndex >= SUNDAY_VISIT_SCRIPT.length - 1 ? '#475569' : '#f1f5f9',
              fontWeight: 600,
              fontSize: '13px',
              padding: '10px 16px',
              borderRadius: '999px',
              border: '1px solid rgba(255, 255, 255, 0.16)',
              cursor: beatIndex >= SUNDAY_VISIT_SCRIPT.length - 1 ? 'not-allowed' : 'pointer',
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