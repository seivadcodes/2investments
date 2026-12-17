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

interface DramaBeat extends ScriptBeat {
  preCue?: 'sigh' | 'sharpInhale'
  pitchHz?: number
  tensionLevel?: number // 0..1 drives subtle low-end ambience swell
}

interface ActorRuntimeState {
  x: number
  z: number
  yaw: number
  posture: PostureKey
  visible: boolean
  queue: BlockingWaypoint[]
}

const DEFAULT_DRAMA_VOICES: Record<string, string> = {
  miller: 'en-US-BrianMultilingualNeural',
  vance: 'en-US-EmmaMultilingualNeural',
  ricky: 'en-US-AndrewMultilingualNeural',
}

const INITIAL_ACTOR_STATES: Record<string, Omit<ActorRuntimeState, 'queue'>> = {
  ricky: { x: -1.0, z: -0.34, yaw: 1.12, posture: 'sitting', visible: true },
  miller: { x: 1.0, z: -0.34, yaw: -1.12, posture: 'sitting', visible: true },
  vance: { x: 0.35, z: -1.18, yaw: -0.45, posture: 'standing', visible: true },
}

const THREE_FOURTEEN_SCRIPT: DramaBeat[] = [
  {
    speakerId: 'miller',
    emotion: 'earnest',
    text: 'Three fourteen A.M., Harbor Avenue. A twenty-two-year-old paramedic finishes a double shift, crosses the street, and gets left bleeding on the asphalt.',
    pauseAfter: 0.65,
    cameraHint: 'speaker',
    actions: { miller: 'leanIn', ricky: 'idle', vance: 'crossedArms' },
    listenerEmotions: { ricky: 'deadpan', vance: 'earnest' },
    gazeTargets: { miller: 'ricky', ricky: 'miller', vance: 'ricky' },
    voiceOverride: { rate: 0.91 },
    pitchHz: -8,
    tensionLevel: 0.25,
  },
  {
    speakerId: 'miller',
    emotion: 'deadpan',
    text: 'Three minutes earlier, your car turns off Dockside. And at three eleven, that camera catches you walking away from the lot in that red jacket.',
    pauseAfter: 0.7,
    cameraHint: 'twoShot',
    actions: { miller: 'pointTo', ricky: 'idle', vance: 'crossedArms' },
    listenerEmotions: { ricky: 'earnest', vance: 'earnest' },
    gazeTargets: { miller: 'ricky', ricky: 'miller', vance: 'ricky' },
    voiceOverride: { rate: 0.92 },
    pitchHz: -8,
    tensionLevel: 0.35,
  },
  {
    speakerId: 'ricky',
    emotion: 'earnest',
    text: 'I already gave you my statement, Detective. I was driving home from the east side. Rain came down hard, I clipped something near the curb, I panicked, and I kept going.',
    pauseAfter: 0.55,
    cameraHint: 'speaker',
    actions: { ricky: 'talkingCalm', miller: 'idle', vance: 'crossedArms' },
    listenerEmotions: { miller: 'deadpan', vance: 'intrigued' },
    gazeTargets: { ricky: 'miller', miller: 'ricky', vance: 'ricky' },
    voiceOverride: { rate: 0.96 },
    pitchHz: -3,
    preCue: 'sigh',
    tensionLevel: 0.35,
  },
  {
    speakerId: 'ricky',
    emotion: 'deadpan',
    text: 'Charge me, read me my rights, whatever you have to do. Just stop dragging this out.',
    pauseAfter: 0.65,
    cameraHint: 'speaker',
    actions: { ricky: 'idle', miller: 'idle', vance: 'idle' },
    listenerEmotions: { miller: 'intrigued', vance: 'earnest' },
    gazeTargets: { ricky: 'miller', miller: 'ricky', vance: 'ricky' },
    voiceOverride: { rate: 0.94 },
    pitchHz: -5,
    tensionLevel: 0.4,
  },
  {
    speakerId: 'vance',
    emotion: 'earnest',
    text: 'That is a very neat confession, Ricky. Almost rehearsed. One problem—it did not rain last night. Not a single drop between midnight and sunrise.',
    pauseAfter: 0.65,
    cameraHint: 'wide',
    actions: { vance: 'talkingCalm', ricky: 'idle', miller: 'idle' },
    listenerEmotions: { ricky: 'guilty', miller: 'deadpan' },
    gazeTargets: { vance: 'ricky', ricky: 'vance', miller: 'ricky' },
    waypoints: {
      vance: [{ x: -0.15, z: -1.1, yaw: -0.58, posture: 'standing', speed: 0.85 }],
    },
    voiceOverride: { rate: 0.94 },
    pitchHz: -4,
    tensionLevel: 0.55,
  },
  {
    speakerId: 'ricky',
    emotion: 'guilty',
    text: 'Mist, fog, whatever—it was dark out there, my windshield was fogged up.',
    pauseAfter: 0.45,
    cameraHint: 'speaker',
    actions: { ricky: 'talkingCalm', miller: 'idle', vance: 'crossedArms' },
    listenerEmotions: { miller: 'deadpan', vance: 'deadpan' },
    gazeTargets: { ricky: 'vance', miller: 'ricky', vance: 'ricky' },
    voiceOverride: { rate: 1.03 },
    pitchHz: 2,
    tensionLevel: 0.58,
  },
  {
    speakerId: 'miller',
    emotion: 'earnest',
    text: 'And your seat was pushed all the way forward, Ricky. You are six feet tall. Forensics had to slide the seat back four inches just to get behind the wheel.',
    pauseAfter: 0.7,
    cameraHint: 'speaker',
    actions: { miller: 'leanIn', ricky: 'idle', vance: 'crossedArms' },
    listenerEmotions: { ricky: 'shocked', vance: 'earnest' },
    gazeTargets: { miller: 'ricky', ricky: 'miller', vance: 'ricky' },
    voiceOverride: { rate: 0.9 },
    pitchHz: -9,
    preCue: 'sigh',
    tensionLevel: 0.68,
  },
  {
    speakerId: 'vance',
    emotion: 'earnest',
    text: 'And we pulled your phone records. At three oh-six—eight minutes before the crash—your cell pinged a tower twelve miles north, at your apartment. Then at three sixteen, you received a forty-second call from your brother Marco.',
    pauseAfter: 0.6,
    cameraHint: 'speaker',
    actions: { vance: 'talkingEmphatic', ricky: 'rubTemples', miller: 'idle' },
    listenerEmotions: { ricky: 'guilty', miller: 'earnest' },
    gazeTargets: { vance: 'ricky', ricky: 'vance', miller: 'ricky' },
    voiceOverride: { rate: 0.95 },
    pitchHz: -3,
    tensionLevel: 0.78,
  },
  {
    speakerId: 'ricky',
    emotion: 'angry',
    text: 'Leave Marco out of this! He is nineteen years old, he was not even near that street!',
    pauseAfter: 0.42,
    cameraHint: 'speaker',
    actions: { ricky: 'talkingEmphatic', miller: 'idle', vance: 'idle' },
    listenerEmotions: { miller: 'deadpan', vance: 'earnest' },
    gazeTargets: { ricky: 'vance', miller: 'ricky', vance: 'ricky' },
    voiceOverride: { rate: 1.06 },
    pitchHz: 6,
    preCue: 'sharpInhale',
    tensionLevel: 0.85,
  },
  {
    speakerId: 'miller',
    emotion: 'earnest',
    text: 'You drove down there in a cab, Ricky. You wiped down the steering wheel, put your own jacket on in front of the dock camera, and walked in here hoping we would close the file before anyone looked at him.',
    pauseAfter: 0.6,
    cameraHint: 'twoShot',
    actions: { miller: 'talkingCalm', ricky: 'idle', vance: 'crossedArms' },
    listenerEmotions: { ricky: 'guilty', vance: 'earnest' },
    gazeTargets: { miller: 'ricky', ricky: 'miller', vance: 'ricky' },
    voiceOverride: { rate: 0.91 },
    pitchHz: -8,
    tensionLevel: 0.88,
  },
  {
    speakerId: 'ricky',
    emotion: 'angry',
    text: 'This conversation is over. I want a lawyer. I am not sitting here while you invent a story about my brother.',
    pauseAfter: 0.35,
    cameraHint: 'wide',
    actions: { ricky: 'talkingEmphatic', miller: 'idle', vance: 'idle' },
    listenerEmotions: { miller: 'deadpan', vance: 'earnest' },
    gazeTargets: { ricky: 'doorway', miller: 'ricky', vance: 'ricky' },
    waypoints: {
      ricky: [
        { x: -0.92, z: 0.24, yaw: 0.35, posture: 'standing', speed: 1.05 },
        { x: 0.65, z: 0.42, yaw: 1.4, posture: 'standing', speed: 1.15 },
      ],
    },
    voiceOverride: { rate: 1.02 },
    pitchHz: 4,
    tensionLevel: 0.92,
  },
  {
    speakerId: 'vance',
    emotion: 'earnest',
    text: 'Sit down, Ricky. You are not under arrest for the crash—you are about to be arrested for felony obstruction. And there is something your brother did not tell you.',
    pauseAfter: 0.7,
    cameraHint: 'wide',
    actions: { vance: 'pointTo', ricky: 'idle', miller: 'idle' },
    listenerEmotions: { ricky: 'shocked', miller: 'earnest' },
    gazeTargets: { vance: 'ricky', ricky: 'vance', miller: 'ricky' },
    waypoints: {
      vance: [
        { x: 1.54, z: -0.95, yaw: 0.9, posture: 'standing', speed: 1.25 },
        { x: 1.58, z: 0.12, yaw: -1.35, posture: 'standing', speed: 1.2 },
      ],
      ricky: [
        { x: -0.92, z: 0.24, yaw: -1.4, posture: 'standing', speed: 0.9 },
        { x: -1.0, z: -0.34, yaw: 1.12, posture: 'sitting', speed: 0.88 },
      ],
    },
    voiceOverride: { rate: 0.94 },
    pitchHz: -4,
    tensionLevel: 0.95,
  },
  {
    speakerId: 'ricky',
    emotion: 'shocked',
    text: 'What are you talking about? Is the paramedic... did she make it?',
    pauseAfter: 0.5,
    cameraHint: 'speaker',
    actions: { ricky: 'leanIn', miller: 'idle', vance: 'crossedArms' },
    listenerEmotions: { miller: 'earnest', vance: 'earnest' },
    gazeTargets: { ricky: 'vance', miller: 'ricky', vance: 'ricky' },
    voiceOverride: { rate: 0.96 },
    pitchHz: 2,
    preCue: 'sharpInhale',
    tensionLevel: 0.95,
  },
  {
    speakerId: 'miller',
    emotion: 'earnest',
    text: 'She came out of surgery twenty minutes ago. She is going to live. And she remembered the driver stepping out of the car for three seconds before he ran—a terrified kid with a scar over his left eyebrow.',
    pauseAfter: 0.8,
    cameraHint: 'twoShot',
    actions: { miller: 'leanIn', ricky: 'rubTemples', vance: 'idle' },
    listenerEmotions: { ricky: 'moved', vance: 'earnest' },
    gazeTargets: { miller: 'ricky', ricky: 'miller', vance: 'ricky' },
    voiceOverride: { rate: 0.88 },
    pitchHz: -10,
    tensionLevel: 1.0,
  },
  {
    speakerId: 'vance',
    emotion: 'deadpan',
    text: 'A patrol unit is already parked outside Marco’s building waiting on my call. If we kick his door in right now, he goes down for aggravated flight. If you call him and tell him to walk out peacefully, the prosecutor hears he surrendered.',
    pauseAfter: 0.65,
    cameraHint: 'doorway',
    actions: { vance: 'talkingCalm', ricky: 'rubTemples', miller: 'idle' },
    listenerEmotions: { ricky: 'guilty', miller: 'earnest' },
    gazeTargets: { vance: 'ricky', ricky: 'vance', miller: 'ricky' },
    voiceOverride: { rate: 0.93 },
    pitchHz: -5,
    tensionLevel: 1.0,
  },
  {
    speakerId: 'vance',
    emotion: 'deadpan',
    text: 'I am going to the hallway to make that call in sixty seconds. Decide what kind of brother you want to be.',
    pauseAfter: 0.9,
    cameraHint: 'doorway',
    actions: { vance: 'idle', ricky: 'rubTemples', miller: 'idle' },
    listenerEmotions: { ricky: 'moved', miller: 'earnest' },
    gazeTargets: { vance: 'doorway', ricky: 'doorway', miller: 'doorway' },
    waypoints: {
      vance: [
        { x: 2.95, z: -0.05, yaw: 1.55, posture: 'standing', speed: 1.15, hideOnArrive: true },
      ],
    },
    voiceOverride: { rate: 0.92 },
    pitchHz: -6,
    tensionLevel: 0.92,
  },
  {
    speakerId: 'miller',
    emotion: 'earnest',
    text: 'You cannot take this weight for him, Ricky. Tell me where he is before she dials.',
    pauseAfter: 0.85,
    cameraHint: 'twoShot',
    actions: { miller: 'leanIn', ricky: 'rubTemples', vance: 'idle' },
    listenerEmotions: { ricky: 'moved' },
    gazeTargets: { miller: 'ricky', ricky: 'miller' },
    voiceOverride: { rate: 0.87 },
    pitchHz: -10,
    preCue: 'sigh',
    tensionLevel: 0.85,
  },
  {
    speakerId: 'ricky',
    emotion: 'moved',
    text: 'Stop her. Please... tell her to wait. Give me my phone. I will bring him in myself.',
    pauseAfter: 1.2,
    cameraHint: 'speaker',
    actions: { ricky: 'talkingCalm', miller: 'idle', vance: 'idle' },
    listenerEmotions: { miller: 'earnest' },
    gazeTargets: { ricky: 'miller', miller: 'ricky' },
    voiceOverride: { rate: 0.86 },
    pitchHz: -6,
    preCue: 'sigh',
    tensionLevel: 0.5,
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

/**
 * Generates subtle dark interrogation room tone + low thriller sub-drone
 * routed into the master WebAudio output so dialogue never sits in sterile silence.
 */
class InterrogationAmbience {
  private oscLow: OscillatorNode | null = null
  private oscHum: OscillatorNode | null = null
  private droneGain: GainNode | null = null
  private active = false

  public start(ctx: AudioContext, destination: AudioNode): void {
    if (this.active) return
    this.active = true

    const droneGain = ctx.createGain()
    droneGain.gain.setValueAtTime(0.0001, ctx.currentTime)
    droneGain.gain.exponentialRampToValueAtTime(0.045, ctx.currentTime + 1.2)

    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 140

    const oscLow = ctx.createOscillator()
    oscLow.type = 'sine'
    oscLow.frequency.value = 55 // Low A1 brooding thriller undertone

    const oscHum = ctx.createOscillator()
    oscHum.type = 'triangle'
    oscHum.frequency.value = 110.4 // Subtle beating harmonic

    oscLow.connect(filter)
    oscHum.connect(filter)
    filter.connect(droneGain)
    droneGain.connect(destination)

    oscLow.start()
    oscHum.start()

    this.oscLow = oscLow
    this.oscHum = oscHum
    this.droneGain = droneGain
  }

  public setTension(ctx: AudioContext, level: number): void {
    if (!this.active || !this.droneGain) return
    const targetGain = 0.025 + THREE.MathUtils.clamp(level, 0, 1) * 0.055
    this.droneGain.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.8)
  }

  public stop(ctx?: AudioContext | null): void {
    if (!this.active) return
    this.active = false
    try {
      if (this.droneGain && ctx) {
        this.droneGain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.2)
      }
      this.oscLow?.stop()
      this.oscHum?.stop()
    } catch {
      // Ignore
    }
    this.oscLow = null
    this.oscHum = null
    this.droneGain = null
  }
}

export default function CrimeDramaPage() {
  const canvasHostRef = useRef<HTMLDivElement | null>(null)
  const rigsRef = useRef<Record<string, ActorRig>>({})
  const voiceEngineRef = useRef<EdgeVoiceEngine | null>(null)
  const ambienceRef = useRef<InterrogationAmbience>(new InterrogationAmbience())

  const [isPlaying, setIsPlaying] = useState(false)
  const [beatIndex, setBeatIndex] = useState(0)
  const [activeWordIdx, setActiveWordIdx] = useState(-1)
  const [displaySec, setDisplaySec] = useState(0)
  const [cameraMode, setCameraMode] = useState<CameraMode>('director')
  const [showVoicePanel, setShowVoicePanel] = useState(false)
  const [edgeCast, setEdgeCast] = useState<Record<string, string>>(DEFAULT_DRAMA_VOICES)
  const [voiceStatus, setVoiceStatus] = useState<string>('Multilingual Neural TTS Ready')
  const [renderProgress, setRenderProgress] = useState<{
    done: number
    total: number
    msg: string
  } | null>(null)

  const edgeCastRef = useRef<Record<string, string>>(DEFAULT_DRAMA_VOICES)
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
    timeline: buildLineTimeline(THREE_FOURTEEN_SCRIPT[0].text),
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
    ambienceRef.current.stop(voiceEngineRef.current?.getAudioContext())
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
    return THREE_FOURTEEN_SCRIPT.map((beat) => {
      const speakerBp = CAST_LIBRARY[beat.speakerId] ?? CAST_LIBRARY.miller
      const voiceId = edgeCastRef.current[beat.speakerId] ?? DEFAULT_DRAMA_VOICES[beat.speakerId]
      const rate = beat.voiceOverride?.rate ?? speakerBp.voice.rate
      const pitchHz = beat.pitchHz ?? 0
      return { text: beat.text, voiceId, rate, pitchHz, audioUrl: beat.audioUrl }
    })
  }, [])

  const testEdgeVoice = useCallback(
    async (actorId: string) => {
      stopAudio()
      const engine = getEngine()
      const voiceId = edgeCastRef.current[actorId] ?? DEFAULT_DRAMA_VOICES[actorId]
      const sample =
        actorId === 'miller'
          ? 'You cannot take this weight for him, Ricky. Tell me where he is before she dials.'
          : actorId === 'vance'
            ? 'Not a single drop of rain fell between midnight and sunrise.'
            : 'Leave Marco out of this. He is nineteen years old.'

      try {
        setVoiceStatus(`Testing ${CAST_LIBRARY[actorId].name}…`)
        const clip = await engine.synthesize(sample, voiceId, 0.94, actorId === 'miller' ? -8 : -2)
        setVoiceStatus('Multilingual Neural TTS Ready')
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
      if (idx >= THREE_FOURTEEN_SCRIPT.length) {
        stopScene()
        return
      }

      const beat = THREE_FOURTEEN_SCRIPT[idx]
      const speakerBp = CAST_LIBRARY[beat.speakerId] ?? CAST_LIBRARY.miller
      const voiceId = edgeCastRef.current[beat.speakerId] ?? DEFAULT_DRAMA_VOICES[beat.speakerId]
      const rate = beat.voiceOverride?.rate ?? speakerBp.voice.rate
      const pitchHz = beat.pitchHz ?? 0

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

      const engine = getEngine()
      const ctx = engine.getAudioContext()
      ambienceRef.current.start(ctx, engine.getMasterOutputNode())
      ambienceRef.current.setTension(ctx, beat.tensionLevel ?? 0.4)

      if (beat.preCue) {
        engine.playBreathCue(beat.preCue)
        await new Promise((r) => setTimeout(r, beat.preCue === 'sigh' ? 380 : 180))
        if (playbackRef.current.sessionToken !== sessionToken) return
      }

      const advanceAfterPause = () => {
        if (playbackRef.current.sessionToken !== sessionToken) return
        playbackRef.current.inPause = true
        lastWordRef.current = -1
        setActiveWordIdx(-1)
        setTimeout(() => {
          void playBeat(idx + 1, sessionToken)
        }, beat.pauseAfter * 1000)
      }

      try {
        let clip = engine.getMemoryCachedClip(beat.text, voiceId, rate, pitchHz, beat.audioUrl)
        if (!clip) {
          setVoiceStatus(`Loading ${speakerBp.name}…`)
          clip = beat.audioUrl
            ? await engine.loadAudioUrl(beat.audioUrl, beat.text)
            : await engine.synthesize(beat.text, voiceId, rate, pitchHz)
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
      const clamped = Math.max(0, Math.min(THREE_FOURTEEN_SCRIPT.length - 1, targetIdx))
      stopAudio()
      getEngine().getAudioContext()
      resetStage()

      for (let i = 0; i < clamped; i++) {
        const wpsMap = THREE_FOURTEEN_SCRIPT[i].waypoints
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
    scene.background = new THREE.Color(0x0b1018)
    scene.fog = new THREE.FogExp2(0x0b1018, 0.055)

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 40)
    camera.position.set(0.05, 1.38, 2.85)

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    })
    renderer.setSize(width, height)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 0.96 // Moodier dramatic contrast
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap

    host.innerHTML = ''
    host.appendChild(renderer.domElement)

    const pmrem = new THREE.PMREMGenerator(renderer)
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environment = envTex

    // Stark overhead interrogation pool + cold blue shadow fill
    const overheadSpot = new THREE.PointLight(0xffebd2, 5.2, 7.2, 1.5)
    overheadSpot.position.set(0, 2.08, -0.35)
    overheadSpot.castShadow = true
    overheadSpot.shadow.mapSize.set(1024, 1024)
    overheadSpot.shadow.bias = -0.0005
    scene.add(overheadSpot)

    const coldFill = new THREE.DirectionalLight(0x93c5fd, 0.95)
    coldFill.position.set(1.8, 2.2, 2.8)
    scene.add(coldFill)

    const steelRim = new THREE.DirectionalLight(0x3b82f6, 0.75)
    steelRim.position.set(-2.2, 2.0, -1.8)
    scene.add(steelRim)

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
      const speed = wp.speed ?? 1.1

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
      const activeBeat = THREE_FOURTEEN_SCRIPT[pb.beatIdx] ?? THREE_FOURTEEN_SCRIPT[0]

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

      const nextBeat = THREE_FOURTEEN_SCRIPT[pb.beatIdx + 1]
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

      // Thriller Camera Director (tighter framing as tension rises)
      if (!userDraggingCamRef.current) {
        const mode = cameraModeRef.current
        const rk = actorStatesRef.current.ricky
        const ml = actorStatesRef.current.miller
        const vn = actorStatesRef.current.vance
        const tensionZoom = (activeBeat.tensionLevel ?? 0.3) * 0.14

        const headY = (st: ActorRuntimeState, hScale: number) =>
          (st.posture === 'sitting' ? 1.14 : 1.54) * hScale

        if (mode === 'wide') {
          desiredCamPos.set(0.05, 1.4, 2.95)
          desiredCamTarget.set(0.05, 1.06, -0.42)
        } else if (mode === 'ricky') {
          desiredCamPos.set(rk.x + 0.82, headY(rk, 0.99) + 0.06, rk.z + 0.96)
          desiredCamTarget.set(rk.x + 0.04, headY(rk, 0.99) - 0.02, rk.z)
        } else if (mode === 'miller') {
          desiredCamPos.set(ml.x - 0.82, headY(ml, 1.03) + 0.06, ml.z + 0.96)
          desiredCamTarget.set(ml.x - 0.04, headY(ml, 1.03) - 0.02, ml.z)
        } else if (mode === 'vance') {
          desiredCamPos.set(vn.x - 0.22, headY(vn, 0.96) + 0.05, vn.z + 1.3)
          desiredCamTarget.set(vn.x, headY(vn, 0.96) - 0.02, vn.z)
        } else {
          if (!isPlayingRef.current) {
            desiredCamPos.set(0.05 + Math.sin(t * 0.2) * 0.12, 1.38, 2.85)
            desiredCamTarget.set(0, 1.08, -0.45)
          } else if (activeBeat.cameraHint === 'wide') {
            desiredCamPos.set(0.12, 1.42, 3.0)
            desiredCamTarget.set(0.1, 1.08, -0.35)
          } else if (activeBeat.cameraHint === 'twoShot') {
            desiredCamPos.set(0, 1.22, 1.88 - tensionZoom)
            desiredCamTarget.set(0, 1.08, -0.35)
          } else if (activeBeat.cameraHint === 'doorway') {
            desiredCamPos.set(0.85, 1.4, 2.35)
            desiredCamTarget.set(1.75, 1.15, -0.15)
          } else if (speaker === 'ricky') {
            desiredCamPos.set(rk.x + 0.88 - tensionZoom, headY(rk, 0.99) + 0.06, rk.z + 1.02 - tensionZoom)
            desiredCamTarget.set(rk.x + 0.05, headY(rk, 0.99) - 0.02, rk.z)
          } else if (speaker === 'miller') {
            desiredCamPos.set(ml.x - 0.88 + tensionZoom, headY(ml, 1.03) + 0.06, ml.z + 1.02 - tensionZoom)
            desiredCamTarget.set(ml.x - 0.05, headY(ml, 1.03) - 0.02, ml.z)
          } else {
            desiredCamPos.set(vn.x - 0.2, headY(vn, 0.96) + 0.05, vn.z + 1.38 - tensionZoom)
            desiredCamTarget.set(vn.x, headY(vn, 0.96) - 0.02, vn.z)
          }
        }

        const camLerp = 1 - Math.exp(-2.4 * dt) // Slower, cinematic drama camera drift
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

  const activeBeat = THREE_FOURTEEN_SCRIPT[beatIndex] ?? THREE_FOURTEEN_SCRIPT[0]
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
        backgroundColor: '#0b1018',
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
            backgroundColor: 'rgba(8, 12, 20, 0.72)',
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
            <div style={{ fontSize: '15px', fontWeight: 700, color: '#f8fafc' }}>
              Preparing Episode Audio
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
          backgroundColor: 'rgba(10, 14, 24, 0.88)',
          backdropFilter: 'blur(12px)',
          border: '1px solid rgba(255, 255, 255, 0.12)',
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
            EP 02: 3:14 AM • {voiceStatus}
          </span>
          <span style={{ color: '#94a3b8' }}>
            BEAT {beatIndex + 1}/{THREE_FOURTEEN_SCRIPT.length} • {formatClock(displaySec)}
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

      {/* Voice Casting Panel */}
      {showVoicePanel && (
        <div
          style={{
            position: 'fixed',
            bottom: '132px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 45,
            width: 'min(560px, 92vw)',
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
            <span>Cast Voices (MultilingualNeural recommended)</span>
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
          max={THREE_FOURTEEN_SCRIPT.length - 1}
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
              backgroundColor: '#dc2626',
              color: '#f8fafc',
              fontWeight: 700,
              fontSize: '15px',
              padding: '11px 28px',
              borderRadius: '999px',
              border: 'none',
              cursor: renderProgress ? 'wait' : 'pointer',
              boxShadow: '0 8px 24px rgba(220, 38, 38, 0.35)',
            }}
          >
            {isPlaying ? 'Restart' : 'Action!'}
          </button>

          <button
            type="button"
            onClick={() => handleJumpToBeat(beatIndex + 1)}
            disabled={beatIndex >= THREE_FOURTEEN_SCRIPT.length - 1}
            style={{
              backgroundColor: 'rgba(15, 23, 42, 0.92)',
              color: beatIndex >= THREE_FOURTEEN_SCRIPT.length - 1 ? '#475569' : '#f1f5f9',
              fontWeight: 600,
              fontSize: '13px',
              padding: '10px 16px',
              borderRadius: '999px',
              border: '1px solid rgba(255, 255, 255, 0.16)',
              cursor: beatIndex >= THREE_FOURTEEN_SCRIPT.length - 1 ? 'not-allowed' : 'pointer',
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