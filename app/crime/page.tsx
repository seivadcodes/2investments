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
import { buildInterrogationSet } from '../../studio/sets/interrogationSet'
import {
  ActorPerformanceController,
  BuiltLineTimeline,
  buildLineTimeline,
  sampleTimelinePose,
  VISEME_POSES,
} from '../../studio/animationEngine'
import {
  EDGE_VOICES,
  EdgeRenderItem,
  EdgeVoiceEngine,
} from '../../studio/edgeVoiceEngine'

type CameraMode = 'director' | 'wide' | 'ricky' | 'miller' | 'vance'

interface ActorRuntimeState {
  x: number
  z: number
  yaw: number
  posture: PostureKey
  visible: boolean
  queue: BlockingWaypoint[]
}

const DEFAULT_CRIME_VOICES: Record<string, string> = {
  miller: 'en-US-BrianNeural',
  vance: 'en-US-AriaNeural',
  ricky: 'en-US-GuyNeural',
}

const INITIAL_ACTOR_STATES: Record<string, Omit<ActorRuntimeState, 'queue'>> = {
  ricky: { x: -1.0, z: -0.34, yaw: 1.12, posture: 'sitting', visible: true },
  miller: { x: 1.0, z: -0.34, yaw: -1.12, posture: 'sitting', visible: true },
  vance: { x: 0.35, z: -1.18, yaw: -0.45, posture: 'standing', visible: true },
}

const ESPRESSO_HEIST_SCRIPT: ScriptBeat[] = [
  {
    speakerId: 'miller',
    emotion: 'deadpan',
    text: 'Ricky. Tell me one more time how a four-hundred-pound Italian espresso machine ended up in the back of your Honda Civic.',
    pauseAfter: 0.35,
    cameraHint: 'speaker',
    actions: { miller: 'talkingCalm', ricky: 'idle', vance: 'crossedArms' },
    listenerEmotions: { ricky: 'earnest', vance: 'deadpan' },
    gazeTargets: { miller: 'ricky', ricky: 'miller', vance: 'ricky' },
  },
  {
    speakerId: 'ricky',
    emotion: 'earnest',
    text: 'First of all, it is a 2014 Accord. Civic is a very different lifestyle. Second of all, I found it.',
    pauseAfter: 0.35,
    cameraHint: 'speaker',
    actions: { ricky: 'talkingCalm', miller: 'idle', vance: 'crossedArms' },
    listenerEmotions: { miller: 'deadpan', vance: 'amused' },
    gazeTargets: { ricky: 'miller', miller: 'ricky', vance: 'ricky' },
  },
  {
    speakerId: 'vance',
    emotion: 'deadpan',
    text: 'You found it. Inside a locked coffee shop. At three in the morning. Through a broken window.',
    pauseAfter: 0.38,
    cameraHint: 'speaker',
    actions: { vance: 'talkingCalm', ricky: 'idle', miller: 'sipTea' },
    listenerEmotions: { ricky: 'earnest', miller: 'deadpan' },
    gazeTargets: { vance: 'ricky', ricky: 'vance', miller: 'ricky' },
  },
  {
    speakerId: 'ricky',
    emotion: 'passionate',
    text: 'It looked abandoned! The chairs were upside down on the tables, Detective. That is universal body language for we are closing forever, take what you need.',
    pauseAfter: 0.4,
    cameraHint: 'speaker',
    actions: { ricky: 'talkingEmphatic', miller: 'rubTemples', vance: 'crossedArms' },
    listenerEmotions: { miller: 'deadpan', vance: 'deadpan' },
    gazeTargets: { ricky: 'vance', miller: 'ricky', vance: 'ricky' },
  },
  {
    speakerId: 'miller',
    emotion: 'deadpan',
    text: 'They were mopping the floor, Ricky.',
    pauseAfter: 0.42,
    cameraHint: 'twoShot',
    actions: { miller: 'idle', ricky: 'idle', vance: 'crossedArms' },
    listenerEmotions: { ricky: 'intrigued', vance: 'amused' },
    gazeTargets: { miller: 'ricky', ricky: 'miller', vance: 'ricky' },
  },
  {
    speakerId: 'ricky',
    emotion: 'intrigued',
    text: 'At three A.M.? Who mops that late? Frankly, I think we should be investigating their labor practices.',
    pauseAfter: 0.36,
    cameraHint: 'speaker',
    actions: { ricky: 'shrug', miller: 'idle', vance: 'idle' },
    listenerEmotions: { miller: 'deadpan', vance: 'amused' },
    gazeTargets: { ricky: 'miller', miller: 'ricky', vance: 'ricky' },
  },
  {
    speakerId: 'vance',
    emotion: 'amused',
    text: 'Before we call the Department of Labor, explain this security photo on the table. A man in a red satin jacket carrying a commercial espresso machine out the side door.',
    pauseAfter: 0.42,
    cameraHint: 'wide',
    actions: { vance: 'pointTo', ricky: 'idle', miller: 'idle' },
    listenerEmotions: { ricky: 'warm', miller: 'deadpan' },
    gazeTargets: { vance: 'ricky', ricky: 'vance', miller: 'ricky' },
    waypoints: {
      vance: [{ x: -0.15, z: -1.1, yaw: -0.58, posture: 'standing', speed: 0.95 }],
    },
  },
  {
    speakerId: 'ricky',
    emotion: 'warm',
    text: 'Could be anybody. Very handsome silhouette, obviously, great posture, terrible lighting.',
    pauseAfter: 0.38,
    cameraHint: 'speaker',
    actions: { ricky: 'shrug', miller: 'idle', vance: 'crossedArms' },
    listenerEmotions: { miller: 'deadpan', vance: 'deadpan' },
    gazeTargets: { ricky: 'vance', miller: 'ricky', vance: 'ricky' },
  },
  {
    speakerId: 'miller',
    emotion: 'deadpan',
    text: 'The back of the jacket says RICKY in four-inch gold letters. Underneath a picture of a bowling pin.',
    pauseAfter: 0.42,
    cameraHint: 'twoShot',
    actions: { miller: 'talkingCalm', ricky: 'idle', vance: 'crossedArms' },
    listenerEmotions: { ricky: 'earnest', vance: 'amused' },
    gazeTargets: { miller: 'ricky', ricky: 'miller', vance: 'ricky' },
  },
  {
    speakerId: 'ricky',
    emotion: 'earnest',
    text: 'Ricky is a vintage streetwear brand! It is huge in Milan. Very exclusive. You probably have not heard of it.',
    pauseAfter: 0.36,
    cameraHint: 'speaker',
    actions: { ricky: 'talkingCalm', miller: 'rubTemples', vance: 'idle' },
    listenerEmotions: { miller: 'deadpan', vance: 'amused' },
    gazeTargets: { ricky: 'miller', miller: 'ricky', vance: 'ricky' },
  },
  {
    speakerId: 'vance',
    emotion: 'amused',
    text: 'And Strike Force Lanes, Tuesday Night League—is that also Milan?',
    pauseAfter: 0.42,
    cameraHint: 'speaker',
    actions: { vance: 'talkingCalm', ricky: 'idle', miller: 'sipTea' },
    listenerEmotions: { ricky: 'guilty', miller: 'amused' },
    gazeTargets: { vance: 'ricky', ricky: 'vance', miller: 'ricky' },
  },
  {
    speakerId: 'ricky',
    emotion: 'guilty',
    text: 'It is a collaboration. Limited drop.',
    pauseAfter: 0.45,
    cameraHint: 'speaker',
    actions: { ricky: 'idle', miller: 'idle', vance: 'crossedArms' },
    listenerEmotions: { miller: 'deadpan', vance: 'deadpan' },
    gazeTargets: { ricky: 'vance', miller: 'ricky', vance: 'ricky' },
  },
  {
    speakerId: 'miller',
    emotion: 'earnest',
    text: 'Look, we also pulled the cafe’s Yelp page. At three-eighteen A.M., user RickyTwoTimes left a four-star review.',
    pauseAfter: 0.32,
    cameraHint: 'speaker',
    actions: { miller: 'talkingCalm', ricky: 'idle', vance: 'idle' },
    listenerEmotions: { ricky: 'shocked', vance: 'amused' },
    gazeTargets: { miller: 'ricky', ricky: 'miller', vance: 'ricky' },
  },
  {
    speakerId: 'vance',
    emotion: 'amused',
    text: 'Great atmosphere, smooth tile floors, espresso machine was way heavier than advertised. Knocking off one star because my lower back hurts.',
    pauseAfter: 0.5,
    cameraHint: 'wide',
    actions: { vance: 'talkingCalm', ricky: 'idle', miller: 'idle' },
    listenerEmotions: { ricky: 'passionate', miller: 'deadpan' },
    gazeTargets: { vance: 'ricky', ricky: 'vance', miller: 'ricky' },
  },
  {
    speakerId: 'ricky',
    emotion: 'passionate',
    text: 'Honest consumer feedback keeps small businesses accountable! That is it, I am walking out—you have to let me go if I do not consent to the vibe!',
    pauseAfter: 0.28,
    cameraHint: 'wide',
    actions: { ricky: 'talkingEmphatic', miller: 'idle', vance: 'idle' },
    listenerEmotions: { miller: 'deadpan', vance: 'deadpan' },
    gazeTargets: { ricky: 'doorway', miller: 'ricky', vance: 'ricky' },
    // Tease exit: Ricky stands up, walks around front of table toward steel door
    waypoints: {
      ricky: [
        { x: -0.92, z: 0.24, yaw: 0.35, posture: 'standing', speed: 1.1 },
        { x: 0.72, z: 0.44, yaw: 1.45, posture: 'standing', speed: 1.25 },
      ],
    },
  },
  {
    speakerId: 'vance',
    emotion: 'deadpan',
    text: 'Ricky. That steel door only opens from the outside. Also, you left your driver’s license on the counter next to the tip jar.',
    pauseAfter: 0.8,
    cameraHint: 'wide',
    actions: { vance: 'pointTo', ricky: 'idle', miller: 'sipTea' },
    listenerEmotions: { ricky: 'guilty', miller: 'amused' },
    gazeTargets: { vance: 'ricky', ricky: 'vance', miller: 'ricky' },
    // Vance walks cleanly behind Miller's chair to block the exit; Ricky trudges back to his seat
    waypoints: {
      vance: [
        { x: 1.56, z: -0.95, yaw: 0.9, posture: 'standing', speed: 1.4 },
        { x: 1.62, z: 0.12, yaw: -1.35, posture: 'standing', speed: 1.35 },
      ],
      ricky: [
        { x: -0.92, z: 0.24, yaw: -1.4, posture: 'standing', speed: 0.95 },
        { x: -1.0, z: -0.34, yaw: 1.12, posture: 'sitting', speed: 0.9 },
      ],
    },
  },
  {
    speakerId: 'ricky',
    emotion: 'guilty',
    text: 'Did I at least tip?',
    pauseAfter: 0.36,
    cameraHint: 'speaker',
    actions: { ricky: 'idle', miller: 'idle', vance: 'crossedArms' },
    listenerEmotions: { miller: 'deadpan', vance: 'amused' },
    gazeTargets: { ricky: 'miller', miller: 'ricky', vance: 'ricky' },
  },
  {
    speakerId: 'miller',
    emotion: 'deadpan',
    text: 'Three dollars and a coupon for free bowling shoe rental.',
    pauseAfter: 0.48,
    cameraHint: 'twoShot',
    actions: { miller: 'talkingCalm', ricky: 'rubTemples', vance: 'crossedArms' },
    listenerEmotions: { ricky: 'guilty', vance: 'amused' },
    gazeTargets: { miller: 'ricky', ricky: 'miller', vance: 'ricky' },
  },
  {
    speakerId: 'vance',
    emotion: 'warm',
    text: 'I am going to grab the second camera angle—the one where you paused halfway through the robbery to steam yourself an oat-milk latte. Back in two.',
    pauseAfter: 0.75,
    cameraHint: 'doorway',
    actions: { vance: 'talkingCalm', ricky: 'idle', miller: 'idle' },
    listenerEmotions: { ricky: 'shocked', miller: 'amused' },
    gazeTargets: { vance: 'doorway', ricky: 'doorway', miller: 'doorway' },
    // Vance walks cleanly through the heavy steel doorway and vanishes out of the room
    waypoints: {
      vance: [
        { x: 2.95, z: -0.05, yaw: 1.55, posture: 'standing', speed: 1.25, hideOnArrive: true },
      ],
    },
  },
  {
    speakerId: 'ricky',
    emotion: 'passionate',
    text: 'Wait—tell her it was almond milk! I am lactose intolerant, I have a reputation in this neighborhood!',
    pauseAfter: 0.42,
    cameraHint: 'speaker',
    actions: { ricky: 'handsUp', miller: 'idle', vance: 'idle' },
    listenerEmotions: { miller: 'deadpan' },
    gazeTargets: { ricky: 'doorway', miller: 'ricky' },
  },
  {
    speakerId: 'miller',
    emotion: 'deadpan',
    text: 'I will make sure the district attorney gets the milk right, Ricky.',
    pauseAfter: 0.8,
    cameraHint: 'twoShot',
    actions: { miller: 'sipTea', ricky: 'rubTemples', vance: 'idle' },
    listenerEmotions: { ricky: 'guilty' },
    gazeTargets: { miller: 'ricky', ricky: 'miller' },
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

export default function CrimeComedyPage() {
  const canvasHostRef = useRef<HTMLDivElement | null>(null)
  const rigsRef = useRef<Record<string, ActorRig>>({})
  const voiceEngineRef = useRef<EdgeVoiceEngine | null>(null)

  const [isPlaying, setIsPlaying] = useState(false)
  const [beatIndex, setBeatIndex] = useState(0)
  const [activeWordIdx, setActiveWordIdx] = useState(-1)
  const [displaySec, setDisplaySec] = useState(0)
  const [cameraMode, setCameraMode] = useState<CameraMode>('director')
  const [showVoicePanel, setShowVoicePanel] = useState(false)
  const [edgeCast, setEdgeCast] = useState<Record<string, string>>(DEFAULT_CRIME_VOICES)
  const [voiceStatus, setVoiceStatus] = useState<string>('Edge Neural TTS Ready')
  const [renderProgress, setRenderProgress] = useState<{
    done: number
    total: number
    msg: string
  } | null>(null)

  const edgeCastRef = useRef<Record<string, string>>(DEFAULT_CRIME_VOICES)
  const isPlayingRef = useRef(false)
  const cameraModeRef = useRef<CameraMode>('director')
  const userDraggingCamRef = useRef(false)

  const lastSecRef = useRef(-1)
  const lastWordRef = useRef(-1)

  const actorStatesRef = useRef<Record<string, ActorRuntimeState>>({
    ricky: { ...INITIAL_ACTOR_STATES.ricky, queue: [] },
    miller: { ...INITIAL_ACTOR_STATES.miller, queue: [] },
    vance: { ...INITIAL_ACTOR_STATES.vance, queue: [] },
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
    timeline: buildLineTimeline(ESPRESSO_HEIST_SCRIPT[0].text),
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
    ;(['ricky', 'miller', 'vance'] as const).forEach((id) => {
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
    return ESPRESSO_HEIST_SCRIPT.map((beat) => {
      const speakerBp = CAST_LIBRARY[beat.speakerId] ?? CAST_LIBRARY.miller
      const voiceId = edgeCastRef.current[beat.speakerId] ?? DEFAULT_CRIME_VOICES[beat.speakerId]
      const rate = beat.voiceOverride?.rate ?? speakerBp.voice.rate
      return { text: beat.text, voiceId, rate }
    })
  }, [])

  const testEdgeVoice = useCallback(
    async (actorId: string) => {
      stopAudio()
      const engine = getEngine()
      const voiceId = edgeCastRef.current[actorId] ?? DEFAULT_CRIME_VOICES[actorId]
      const sample =
        actorId === 'miller'
          ? 'They were mopping the floor, Ricky.'
          : actorId === 'vance'
            ? 'Strike Force Lanes, Tuesday Night League—is that also Milan?'
            : 'First of all, it is a 2014 Accord. Civic is a very different lifestyle.'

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
      if (idx >= ESPRESSO_HEIST_SCRIPT.length) {
        stopScene()
        return
      }

      const beat = ESPRESSO_HEIST_SCRIPT[idx]
      const speakerBp = CAST_LIBRARY[beat.speakerId] ?? CAST_LIBRARY.miller
      const voiceId = edgeCastRef.current[beat.speakerId] ?? DEFAULT_CRIME_VOICES[beat.speakerId]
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
      const clamped = Math.max(0, Math.min(ESPRESSO_HEIST_SCRIPT.length - 1, targetIdx))
      stopAudio()
      getEngine().getAudioContext()
      resetStage()

      for (let i = 0; i < clamped; i++) {
        const wpsMap = ESPRESSO_HEIST_SCRIPT[i].waypoints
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
    scene.background = new THREE.Color(0x111722)
    scene.fog = new THREE.FogExp2(0x111722, 0.045)

    const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 40)
    camera.position.set(0.05, 1.38, 2.85)

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    })
    renderer.setSize(width, height)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.06
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap

    host.innerHTML = ''
    host.appendChild(renderer.domElement)

    const pmrem = new THREE.PMREMGenerator(renderer)
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environment = envTex

    // Dramatic overhead interrogation light + cool noir fill from mirror wall
    const overheadSpot = new THREE.PointLight(0xfff1d6, 4.8, 7.5, 1.4)
    overheadSpot.position.set(0, 2.08, -0.35)
    overheadSpot.castShadow = true
    overheadSpot.shadow.mapSize.set(1024, 1024)
    overheadSpot.shadow.bias = -0.0005
    scene.add(overheadSpot)

    const keyFill = new THREE.DirectionalLight(0xdbeafe, 1.35)
    keyFill.position.set(1.8, 2.4, 2.8)
    scene.add(keyFill)

    const coolRim = new THREE.DirectionalLight(0x60a5fa, 0.9)
    coolRim.position.set(-2.2, 2.0, -1.8)
    scene.add(coolRim)

    const interrogationSet = buildInterrogationSet(scene)

    const ricky = buildActor(scene, CAST_LIBRARY.ricky)
    const miller = buildActor(scene, CAST_LIBRARY.miller)
    const vance = buildActor(scene, CAST_LIBRARY.vance)

    rigsRef.current = { ricky, miller, vance }
    ;(['ricky', 'miller', 'vance'] as const).forEach((id) => {
      const init = INITIAL_ACTOR_STATES[id]
      rigsRef.current[id].setPlacement(init.x, 0, init.z, init.yaw)
      rigsRef.current[id].setVisible(init.visible)
    })

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.target.set(0, 1.08, -0.45)
    controls.minDistance = 0.65
    controls.maxDistance = 5.4
    controls.addEventListener('start', () => {
      userDraggingCamRef.current = true
    })

    const perfs: Record<string, ActorPerformanceController> = {
      ricky: new ActorPerformanceController(),
      miller: new ActorPerformanceController(),
      vance: new ActorPerformanceController(),
    }

    const desiredCamPos = new THREE.Vector3(0.05, 1.38, 2.85)
    const desiredCamTarget = new THREE.Vector3(0, 1.08, -0.45)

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
        tz = -0.05
      } else if (targetId === 'camera') {
        tx = camera.position.x
        tz = camera.position.z
      } else {
        const targetSt = actorStatesRef.current[targetId]
        if (!targetSt || !targetSt.visible) {
          tx = 2.45
          tz = -0.05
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
      const activeBeat = ESPRESSO_HEIST_SCRIPT[pb.beatIdx] ?? ESPRESSO_HEIST_SCRIPT[0]

      const targetPoses: Record<string, typeof VISEME_POSES.sil> = {
        ricky: VISEME_POSES.sil,
        miller: VISEME_POSES.sil,
        vance: VISEME_POSES.sil,
      }
      const energies: Record<string, number> = { ricky: 0, miller: 0, vance: 0 }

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

      const nextBeat = ESPRESSO_HEIST_SCRIPT[pb.beatIdx + 1]
      const speaker = activeBeat.speakerId

      ;(['ricky', 'miller', 'vance'] as const).forEach((id) => {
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

      // Crime-Drama Shot / Reverse-Shot Camera Director
      if (!userDraggingCamRef.current) {
        const mode = cameraModeRef.current
        const rk = actorStatesRef.current.ricky
        const ml = actorStatesRef.current.miller
        const vn = actorStatesRef.current.vance

        const headY = (st: ActorRuntimeState, hScale: number) =>
          (st.posture === 'sitting' ? 1.14 : 1.54) * hScale

        if (mode === 'wide') {
          desiredCamPos.set(0.05, 1.4, 2.95)
          desiredCamTarget.set(0.05, 1.06, -0.42)
        } else if (mode === 'ricky') {
          desiredCamPos.set(rk.x + 0.85, headY(rk, 0.99) + 0.08, rk.z + 1.02)
          desiredCamTarget.set(rk.x + 0.04, headY(rk, 0.99) - 0.02, rk.z)
        } else if (mode === 'miller') {
          desiredCamPos.set(ml.x - 0.85, headY(ml, 1.03) + 0.08, ml.z + 1.02)
          desiredCamTarget.set(ml.x - 0.04, headY(ml, 1.03) - 0.02, ml.z)
        } else if (mode === 'vance') {
          desiredCamPos.set(vn.x - 0.25, headY(vn, 0.96) + 0.06, vn.z + 1.35)
          desiredCamTarget.set(vn.x, headY(vn, 0.96) - 0.02, vn.z)
        } else {
          if (!isPlayingRef.current) {
            desiredCamPos.set(0.05 + Math.sin(t * 0.22) * 0.14, 1.38, 2.85)
            desiredCamTarget.set(0, 1.08, -0.45)
          } else if (activeBeat.cameraHint === 'wide') {
            desiredCamPos.set(0.12, 1.42, 3.05)
            desiredCamTarget.set(0.1, 1.08, -0.35)
          } else if (activeBeat.cameraHint === 'twoShot') {
            desiredCamPos.set(0, 1.24, 1.95)
            desiredCamTarget.set(0, 1.08, -0.35)
          } else if (activeBeat.cameraHint === 'doorway') {
            desiredCamPos.set(0.85, 1.4, 2.35)
            desiredCamTarget.set(1.75, 1.15, -0.15)
          } else if (speaker === 'ricky') {
            desiredCamPos.set(rk.x + 0.92, headY(rk, 0.99) + 0.08, rk.z + 1.08)
            desiredCamTarget.set(rk.x + 0.06, headY(rk, 0.99) - 0.02, rk.z)
          } else if (speaker === 'miller') {
            desiredCamPos.set(ml.x - 0.92, headY(ml, 1.03) + 0.08, ml.z + 1.08)
            desiredCamTarget.set(ml.x - 0.06, headY(ml, 1.03) - 0.02, ml.z)
          } else {
            desiredCamPos.set(vn.x - 0.22, headY(vn, 0.96) + 0.06, vn.z + 1.45)
            desiredCamTarget.set(vn.x, headY(vn, 0.96) - 0.02, vn.z)
          }
        }

        const camLerp = 1 - Math.exp(-3.1 * dt)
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
      ricky.dispose()
      miller.dispose()
      vance.dispose()
      interrogationSet.dispose()
      envTex.dispose()
      pmrem.dispose()
      renderer.dispose()
    }
  }, [stopScene])

  const activeBeat = ESPRESSO_HEIST_SCRIPT[beatIndex] ?? ESPRESSO_HEIST_SCRIPT[0]
  const activeWords = activeBeat.text.split(/\s+/).filter(Boolean)
  const speakerActor = CAST_LIBRARY[activeBeat.speakerId] ?? CAST_LIBRARY.miller

  const badgeColor =
    activeBeat.speakerId === 'ricky'
      ? '#f87171'
      : activeBeat.speakerId === 'miller'
        ? '#fbbf24'
        : '#38bdf8'

  return (
    <main
      style={{
        position: 'relative',
        width: '100vw',
        height: '100vh',
        overflow: 'hidden',
        backgroundColor: '#111722',
        color: '#f8fafc',
        fontFamily: 'system-ui, -apple-system, sans-serif',
      }}
    >
      <div
        ref={canvasHostRef}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', zIndex: 1 }}
      />

      {/* Pre-Render Progress Overlay */}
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
            <div style={{ fontSize: '15px', fontWeight: 700, color: '#f87171' }}>
              Preparing Interrogation Audio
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
                  backgroundColor: '#ef4444',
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

      {/* Top Dialogue HUD */}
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
          <span style={{ color: '#94a3b8', fontWeight: 600 }}>
            EP 02: THE ESPRESSO HEIST • {voiceStatus}
          </span>
          <span style={{ color: '#94a3b8' }}>
            BEAT {beatIndex + 1}/{ESPRESSO_HEIST_SCRIPT.length} • {formatClock(displaySec)}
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
            <span>American Crime Cast Voices (/api/tts)</span>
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
          {(['miller', 'vance', 'ricky'] as const).map((id) => (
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
                  backgroundColor: 'rgba(239, 68, 68, 0.25)',
                  color: '#fca5a5',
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
          max={ESPRESSO_HEIST_SCRIPT.length - 1}
          step={1}
          value={beatIndex}
          onChange={(e) => handleJumpToBeat(Number(e.target.value))}
          title="Scrub scene beats"
          style={{ width: '100%', accentColor: '#ef4444', cursor: 'pointer' }}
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
              ['wide', 'Room Wide'],
              ['ricky', 'Ricky'],
              ['miller', 'Det. Miller'],
              ['vance', 'Det. Vance'],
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
                  cameraMode === mode ? 'rgba(239, 68, 68, 0.25)' : 'transparent',
                color: cameraMode === mode ? '#f87171' : '#cbd5e1',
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
              backgroundColor: '#ef4444',
              color: '#f8fafc',
              fontWeight: 700,
              fontSize: '15px',
              padding: '11px 28px',
              borderRadius: '999px',
              border: 'none',
              cursor: renderProgress ? 'wait' : 'pointer',
              boxShadow: '0 8px 24px rgba(239, 68, 68, 0.35)',
            }}
          >
            {isPlaying ? 'Restart' : 'Action!'}
          </button>

          <button
            type="button"
            onClick={() => handleJumpToBeat(beatIndex + 1)}
            disabled={beatIndex >= ESPRESSO_HEIST_SCRIPT.length - 1}
            style={{
              backgroundColor: 'rgba(15, 23, 42, 0.92)',
              color: beatIndex >= ESPRESSO_HEIST_SCRIPT.length - 1 ? '#475569' : '#f1f5f9',
              fontWeight: 600,
              fontSize: '13px',
              padding: '10px 16px',
              borderRadius: '999px',
              border: '1px solid rgba(255, 255, 255, 0.16)',
              cursor: beatIndex >= ESPRESSO_HEIST_SCRIPT.length - 1 ? 'not-allowed' : 'pointer',
            }}
          >
            Next
          </button>

          {isPlaying && (
            <button
              type="button"
              onClick={stopScene}
              style={{
                backgroundColor: 'rgba(15, 23, 42, 0.92)',
                color: '#f8fafc',
                fontWeight: 600,
                fontSize: '13px',
                padding: '10px 18px',
                borderRadius: '999px',
                border: '1px solid rgba(255, 255, 255, 0.2)',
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