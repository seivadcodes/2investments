'use client'

import React, { useEffect, useRef, useState, useCallback } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import {
  ActionKey,
  ActorBlueprint,
  ActorRig,
  EmotionKey,
  PostureKey,
  ScriptBeat,
  VocalFxMode,
} from '../../studio/types'
import { buildActor } from '../../studio/actorBuilder'
import { buildInterrogationSet } from '../../studio/sets/interrogationSet'
import {
  ActorPerformanceController,
  BuiltLineTimeline,
  buildLineTimeline,
  sampleTimelinePose,
  VISEME_POSES,
} from '../../studio/animationEngine'
import {
  BreathCueType,
  EDGE_VOICES,
  EdgeRenderItem,
  EdgeVoiceEngine,
} from '../../studio/edgeVoiceEngine'

type CameraMode = 'director' | 'wide' | 'ricky' | 'miller' | 'vance'

interface IntenseBeat extends ScriptBeat {
  preCue?: BreathCueType
  postCue?: BreathCueType
  slamAtSec?: number
  pitchHz?: number
  vocalFx?: VocalFxMode
  tensionLevel?: number
}

interface ActorRuntimeState {
  x: number
  z: number
  yaw: number
  posture: PostureKey
  visible: boolean
}

const DEFAULT_VOICES: Record<string, string> = {
  miller: 'en-US-BrianMultilingualNeural',
  vance: 'en-US-EmmaMultilingualNeural',
  ricky: 'en-US-AndrewMultilingualNeural',
}

const CRIME_CAST: Record<string, ActorBlueprint> = {
  miller: {
    id: 'miller',
    name: 'Det. Miller',
    gender: 'male',
    ageGroup: 'adult',
    heightScale: 1.03,
    buildScale: { shoulders: 1.06, torso: 1.06 },
    skin: {
      baseHex: '#d9a487',
      blushHex: 'rgba(195, 92, 82, 0.28)',
      lipHex: 0xa65359,
      seed: 3104,
    },
    eyes: { irisInner: '#5d6b7a', irisOuter: '#27313d' },
    hair: { style: 'shortCrop', colorHex: 0x3b3532 },
    outfit: {
      style: 'blazer',
      topHex: 0x574c3f,
      innerHex: 0xe2e8f0,
      bottomHex: 0x1e242b,
      shoeHex: 0x1f1916,
      metalHex: 0xcbd5e1,
    },
    accessories: { watch: true },
    voice: { pitch: 0.94, rate: 0.96, preferredNames: ['brian', 'andrew', 'guy'] },
  },

  vance: {
    id: 'vance',
    name: 'Det. Vance',
    gender: 'female',
    ageGroup: 'adult',
    heightScale: 0.96,
    skin: {
      baseHex: '#c98e6b',
      blushHex: 'rgba(198, 86, 78, 0.34)',
      lipHex: 0xa8484f,
      seed: 6412,
    },
    eyes: { irisInner: '#593b22', irisOuter: '#24160b' },
    hair: { style: 'highBun', colorHex: 0x1a1412 },
    outfit: {
      style: 'blazer',
      topHex: 0x1e293b,
      innerHex: 0xcbd5e1,
      bottomHex: 0x0f172a,
      shoeHex: 0x171413,
      metalHex: 0xd4af37,
    },
    accessories: { earrings: true, watch: true },
    voice: { pitch: 1.0, rate: 1.0, preferredNames: ['aria', 'ava', 'emma'] },
  },

  ricky: {
    id: 'ricky',
    name: 'Ricky',
    gender: 'male',
    ageGroup: 'adult',
    heightScale: 0.99,
    buildScale: { shoulders: 0.98, torso: 1.0 },
    skin: {
      baseHex: '#cfa082',
      blushHex: 'rgba(206, 94, 86, 0.36)',
      lipHex: 0xb0545a,
      seed: 9182,
    },
    eyes: { irisInner: '#614226', irisOuter: '#291a0d' },
    hair: { style: 'shortCrop', colorHex: 0x1c1614 },
    outfit: {
      style: 'studioJacket',
      topHex: 0x991b1b,
      innerHex: 0xfacc15,
      bottomHex: 0x1f2937,
      shoeHex: 0x111827,
      metalHex: 0xfacc15,
    },
    accessories: { necklace: true },
    voice: { pitch: 1.04, rate: 1.04, preferredNames: ['guy', 'andrew', 'brian'] },
  },
}

const INITIAL_ACTOR_STATES: Record<string, ActorRuntimeState> = {
  ricky: { x: -1.0, z: -0.34, yaw: 1.12, posture: 'sitting', visible: true },
  miller: { x: 1.0, z: -0.34, yaw: -1.12, posture: 'sitting', visible: true },
  vance: { x: 0.25, z: -1.16, yaw: -0.42, posture: 'standing', visible: true },
}

// ~5.5s Emotional Arc: Anger + Table Slam -> Flinch + Whimper -> Breakdown + Crying
const BREAKPOINT_SCRIPT: IntenseBeat[] = [
  {
    speakerId: 'miller',
    emotion: 'furious',
    text: 'LOOK AT ME! STOP LYING TO MY FACE!',
    pauseAfter: 0.08,
    cameraHint: 'speaker',
    actions: { miller: 'slamTable', ricky: 'flinch', vance: 'crossedArms' },
    listenerEmotions: { ricky: 'shocked', vance: 'earnest' },
    gazeTargets: { miller: 'ricky', ricky: 'miller', vance: 'ricky' },
    voiceOverride: { rate: 1.14 },
    pitchHz: 10,
    vocalFx: 'yell',
    slamAtSec: 0.16,
    tensionLevel: 0.95,
  },
  {
    speakerId: 'ricky',
    emotion: 'whimpering',
    text: 'Please—stop—I did not mean to!',
    pauseAfter: 0.12,
    cameraHint: 'speaker',
    actions: { ricky: 'flinch', miller: 'leanIn', vance: 'crossedArms' },
    listenerEmotions: { miller: 'angry', vance: 'earnest' },
    gazeTargets: { ricky: 'miller', miller: 'ricky', vance: 'ricky' },
    voiceOverride: { rate: 1.05 },
    pitchHz: 14,
    vocalFx: 'whimper',
    preCue: 'whimper',
    tensionLevel: 1.0,
  },
  {
    speakerId: 'ricky',
    emotion: 'crying',
    text: 'I was terrified, okay?! I could not stop!',
    pauseAfter: 0.65,
    cameraHint: 'speaker',
    actions: { ricky: 'breakDown', miller: 'idle', vance: 'crossedArms' },
    listenerEmotions: { miller: 'earnest', vance: 'earnest' },
    gazeTargets: { ricky: 'miller', miller: 'ricky', vance: 'ricky' },
    voiceOverride: { rate: 0.92 },
    pitchHz: 8,
    vocalFx: 'cry',
    preCue: 'sob',
    postCue: 'sob',
    tensionLevel: 0.72,
  },
]

function formatClock(sec: number): string {
  return `${Math.max(0, sec).toFixed(1)}s`
}

function normalizeAngle(a: number): number {
  let out = a
  while (out > Math.PI) out -= Math.PI * 2
  while (out < -Math.PI) out += Math.PI * 2
  return out
}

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
    droneGain.gain.exponentialRampToValueAtTime(0.05, ctx.currentTime + 0.4)

    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 140

    const oscLow = ctx.createOscillator()
    oscLow.type = 'sine'
    oscLow.frequency.value = 55

    const oscHum = ctx.createOscillator()
    oscHum.type = 'triangle'
    oscHum.frequency.value = 110.5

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
    const targetGain = 0.025 + THREE.MathUtils.clamp(level, 0, 1) * 0.06
    this.droneGain.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.35)
  }

  public stop(ctx?: AudioContext | null): void {
    if (!this.active) return
    this.active = false
    try {
      if (this.droneGain && ctx) {
        this.droneGain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.15)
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

export default function IntenseCrimeScenePage() {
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
  const [edgeCast, setEdgeCast] = useState<Record<string, string>>(DEFAULT_VOICES)
  const [voiceStatus, setVoiceStatus] = useState<string>('Ready (~5.5s Emotional Reel)')
  const [renderProgress, setRenderProgress] = useState<{
    done: number
    total: number
    msg: string
  } | null>(null)

  const edgeCastRef = useRef<Record<string, string>>(DEFAULT_VOICES)
  const isPlayingRef = useRef(false)
  const cameraModeRef = useRef<CameraMode>('director')
  const userDraggingCamRef = useRef(false)
  const camShakeRef = useRef(0)

  const lastTenthRef = useRef(-1)
  const lastWordRef = useRef(-1)

  const actorStatesRef = useRef<Record<string, ActorRuntimeState>>({
    ricky: { ...INITIAL_ACTOR_STATES.ricky },
    miller: { ...INITIAL_ACTOR_STATES.miller },
    vance: { ...INITIAL_ACTOR_STATES.vance },
  })

  const playbackRef = useRef<{
    beatIdx: number
    beatStartedAt: number
    timeline: BuiltLineTimeline
    clockMode: 'audio' | 'perf'
    audioStartTime: number
    lineStartedAt: number
    inPause: boolean
    sceneStartedAt: number
    sessionToken: number
  }>({
    beatIdx: 0,
    beatStartedAt: 0,
    timeline: buildLineTimeline(BREAKPOINT_SCRIPT[0].text),
    clockMode: 'perf',
    audioStartTime: 0,
    lineStartedAt: 0,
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
      actorStatesRef.current[id] = { ...init }
      const rig = rigsRef.current[id]
      if (rig) {
        rig.setPlacement(init.x, 0, init.z, init.yaw)
        rig.setVisible(init.visible)
      }
    })
    camShakeRef.current = 0
  }, [])

  const stopAudio = useCallback(() => {
    voiceEngineRef.current?.stop()
    ambienceRef.current.stop(voiceEngineRef.current?.getExistingAudioContext())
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
    lastTenthRef.current = 0
    setActiveWordIdx(-1)
    setDisplaySec(0)
    resetStage()
  }, [resetStage, stopAudio])

  const buildPreRenderQueue = useCallback((): EdgeRenderItem[] => {
    return BREAKPOINT_SCRIPT.map((beat) => {
      const speakerBp = CRIME_CAST[beat.speakerId] ?? CRIME_CAST.miller
      const voiceId = edgeCastRef.current[beat.speakerId] ?? DEFAULT_VOICES[beat.speakerId]
      const rate = beat.voiceOverride?.rate ?? speakerBp.voice.rate
      const pitchHz = beat.pitchHz ?? 0
      return { text: beat.text, voiceId, rate, pitchHz, audioUrl: beat.audioUrl }
    })
  }, [])

  const testEdgeVoice = useCallback(
    async (actorId: string) => {
      stopAudio()
      const engine = getEngine()
      const voiceId = edgeCastRef.current[actorId] ?? DEFAULT_VOICES[actorId]
      const sample =
        actorId === 'miller'
          ? 'LOOK AT ME! STOP LYING TO MY FACE!'
          : actorId === 'ricky'
            ? 'I was terrified, okay?! I could not stop!'
            : 'Tell him the truth before this gets worse.'
      const fx: VocalFxMode =
        actorId === 'miller' ? 'yell' : actorId === 'ricky' ? 'cry' : 'normal'

      try {
        setVoiceStatus(`Testing ${CRIME_CAST[actorId].name}…`)
        const clip = await engine.synthesize(sample, voiceId, actorId === 'miller' ? 1.12 : 0.94, 8)
        setVoiceStatus('Ready (~5.5s Emotional Reel)')
        engine.playClip(
          clip,
          () => undefined,
          () => undefined,
          fx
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
      if (idx >= BREAKPOINT_SCRIPT.length) {
        stopScene()
        return
      }

      const beat = BREAKPOINT_SCRIPT[idx]
      const speakerBp = CRIME_CAST[beat.speakerId] ?? CRIME_CAST.miller
      const voiceId = edgeCastRef.current[beat.speakerId] ?? DEFAULT_VOICES[beat.speakerId]
      const rate = beat.voiceOverride?.rate ?? speakerBp.voice.rate
      const pitchHz = beat.pitchHz ?? 0

      playbackRef.current.beatIdx = idx
      playbackRef.current.beatStartedAt = performance.now()
      playbackRef.current.inPause = true
      setBeatIndex(idx)
      lastWordRef.current = 0
      setActiveWordIdx(0)

      const engine = getEngine()
      const ctx = engine.getAudioContext()
      ambienceRef.current.start(ctx, engine.getMasterOutputNode())
      ambienceRef.current.setTension(ctx, beat.tensionLevel ?? 0.7)

      if (beat.slamAtSec !== undefined) {
        setTimeout(() => {
          if (playbackRef.current.sessionToken !== sessionToken) return
          engine.playBreathCue('tableSlam')
          camShakeRef.current = 1.0
        }, beat.slamAtSec * 1000)
      }

      if (beat.preCue) {
        engine.playBreathCue(beat.preCue)
        await new Promise((r) => setTimeout(r, beat.preCue === 'sob' ? 240 : 180))
        if (playbackRef.current.sessionToken !== sessionToken) return
      }

      const advanceAfterPause = () => {
        if (playbackRef.current.sessionToken !== sessionToken) return
        playbackRef.current.inPause = true
        lastWordRef.current = -1
        setActiveWordIdx(-1)
        if (beat.postCue) {
          engine.playBreathCue(beat.postCue)
        }
        setTimeout(() => {
          void playBeat(idx + 1, sessionToken)
        }, beat.pauseAfter * 1000)
      }

      try {
        let clip = engine.getMemoryCachedClip(beat.text, voiceId, rate, pitchHz, beat.audioUrl)
        if (!clip) {
          clip = beat.audioUrl
            ? await engine.loadAudioUrl(beat.audioUrl, beat.text)
            : await engine.synthesize(beat.text, voiceId, rate, pitchHz)
        }
        if (playbackRef.current.sessionToken !== sessionToken) return

        setVoiceStatus(`${speakerBp.name}: ${beat.emotion.toUpperCase()}`)
        playbackRef.current.timeline = clip.timeline
        playbackRef.current.clockMode = 'audio'
        playbackRef.current.inPause = false

        engine.playClip(
          clip,
          (audioStartTime) => {
            if (playbackRef.current.sessionToken !== sessionToken) return
            playbackRef.current.audioStartTime = audioStartTime
          },
          () => advanceAfterPause(),
          beat.vocalFx ?? 'normal'
        )
        return
      } catch (err) {
        console.warn('Edge TTS route failed, falling back to SpeechSynthesis:', err)
        setVoiceStatus('Fallback: Browser SpeechSynthesis')
      }

      if (playbackRef.current.sessionToken !== sessionToken) return
      const fallbackTimeline = buildLineTimeline(beat.text)
      playbackRef.current.timeline = fallbackTimeline
      playbackRef.current.clockMode = 'perf'
      playbackRef.current.lineStartedAt = performance.now()
      playbackRef.current.inPause = false

      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel()
        const utterance = new SpeechSynthesisUtterance(beat.text)
        utterance.rate = rate
        utterance.pitch = speakerBp.voice.pitch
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
      console.warn('Edge TTS pre-render failed:', err)
    }

    playbackRef.current.sceneStartedAt = performance.now()
    isPlayingRef.current = true
    setIsPlaying(true)
    setCameraMode('director')
    void playBeat(0, token)
  }, [buildPreRenderQueue, getEngine, playBeat, stopScene])

  const handleJumpToBeat = useCallback(
    (targetIdx: number) => {
      const clamped = Math.max(0, Math.min(BREAKPOINT_SCRIPT.length - 1, targetIdx))
      stopAudio()
      getEngine().getAudioContext()
      resetStage()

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
    scene.background = new THREE.Color(0x090d14)
    scene.fog = new THREE.FogExp2(0x090d14, 0.055)

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 40)
    camera.position.set(0.05, 1.32, 2.45)

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    })
    renderer.setSize(width, height)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 0.96
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap

    host.innerHTML = ''
    host.appendChild(renderer.domElement)

    const pmrem = new THREE.PMREMGenerator(renderer)
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environment = envTex

    const overheadSpot = new THREE.PointLight(0xffebd2, 5.4, 7.2, 1.5)
    overheadSpot.position.set(0, 2.08, -0.35)
    overheadSpot.castShadow = true
    overheadSpot.shadow.mapSize.set(1024, 1024)
    overheadSpot.shadow.bias = -0.0005
    scene.add(overheadSpot)

    const coldFill = new THREE.DirectionalLight(0x93c5fd, 1.0)
    coldFill.position.set(1.8, 2.2, 2.8)
    scene.add(coldFill)

    const steelRim = new THREE.DirectionalLight(0x3b82f6, 0.8)
    steelRim.position.set(-2.2, 2.0, -1.8)
    scene.add(steelRim)

    const interrogationSet = buildInterrogationSet(scene)

    const ricky = buildActor(scene, CRIME_CAST.ricky)
    const miller = buildActor(scene, CRIME_CAST.miller)
    const vance = buildActor(scene, CRIME_CAST.vance)

    rigsRef.current = { ricky, miller, vance }
    ;(['ricky', 'miller', 'vance'] as const).forEach((id) => {
      const init = INITIAL_ACTOR_STATES[id]
      rigsRef.current[id].setPlacement(init.x, 0, init.z, init.yaw)
      rigsRef.current[id].setVisible(init.visible)
    })

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.target.set(0, 1.08, -0.38)
    controls.minDistance = 0.55
    controls.maxDistance = 5.0
    controls.addEventListener('start', () => {
      userDraggingCamRef.current = true
    })

    const perfs: Record<string, ActorPerformanceController> = {
      ricky: new ActorPerformanceController(),
      miller: new ActorPerformanceController(),
      vance: new ActorPerformanceController(),
    }

    const desiredCamPos = new THREE.Vector3(0.05, 1.32, 2.45)
    const desiredCamTarget = new THREE.Vector3(0, 1.08, -0.38)

    let lastNow = performance.now()
    let rafId = 0

    const computeGazeYaw = (actorId: string, targetId?: string): number => {
      const st = actorStatesRef.current[actorId]
      const rig = rigsRef.current[actorId]
      if (!st || !rig || !targetId) return 0
      const targetSt = actorStatesRef.current[targetId]
      if (!targetSt) return 0
      const worldAngle = Math.atan2(targetSt.x - st.x, targetSt.z - st.z)
      return normalizeAngle(worldAngle - rig.root.rotation.y)
    }

    const loop = (now: number) => {
      rafId = requestAnimationFrame(loop)
      const dt = Math.min(0.05, (now - lastNow) / 1000)
      lastNow = now
      const t = now / 1000

      const pb = playbackRef.current
      const activeBeat = BREAKPOINT_SCRIPT[pb.beatIdx] ?? BREAKPOINT_SCRIPT[0]
      const actionElapsed = isPlayingRef.current ? Math.max(0, (now - pb.beatStartedAt) / 1000) : 0

      const targetPoses: Record<string, typeof VISEME_POSES.sil> = {
        ricky: VISEME_POSES.sil,
        miller: VISEME_POSES.sil,
        vance: VISEME_POSES.sil,
      }
      const energies: Record<string, number> = { ricky: 0, miller: 0, vance: 0 }

      if (isPlayingRef.current) {
        const tenths = Math.floor(((now - pb.sceneStartedAt) / 1000) * 10)
        if (tenths !== lastTenthRef.current) {
          lastTenthRef.current = tenths
          setDisplaySec(tenths / 10)
        }

        if (!pb.inPause) {
          const lineElapsed =
            pb.clockMode === 'audio' && voiceEngineRef.current
              ? Math.max(0, voiceEngineRef.current.getCurrentAudioTime() - pb.audioStartTime)
              : (now - pb.lineStartedAt) / 1000

          const sampled = sampleTimelinePose(pb.timeline, lineElapsed)
          if (sampled.wordIdx >= 0 && sampled.wordIdx !== lastWordRef.current) {
            lastWordRef.current = sampled.wordIdx
            setActiveWordIdx(sampled.wordIdx)
          }
          targetPoses[activeBeat.speakerId] = sampled.targetPose
          energies[activeBeat.speakerId] = sampled.energy
        }
      }

      const nextBeat = BREAKPOINT_SCRIPT[pb.beatIdx + 1]
      const speaker = activeBeat.speakerId

      ;(['ricky', 'miller', 'vance'] as const).forEach((id) => {
        const st = actorStatesRef.current[id]
        const rig = rigsRef.current[id]
        if (!st.visible) return

        const frame = perfs[id].step(t, dt, targetPoses[id])
        const isSpeaking = isPlayingRef.current && !pb.inPause && speaker === id
        const isPreparing = isPlayingRef.current && pb.inPause && nextBeat?.speakerId === id

        const emotion: EmotionKey = isPlayingRef.current
          ? speaker === id
            ? activeBeat.emotion
            : (activeBeat.listenerEmotions?.[id] ?? 'neutral')
          : 'neutral'

        const action: ActionKey = isPlayingRef.current
          ? (activeBeat.actions?.[id] ?? 'idle')
          : 'idle'

        const effectiveAction: ActionKey =
          id === 'ricky' &&
          action === 'flinch' &&
          activeBeat.slamAtSec !== undefined &&
          actionElapsed < activeBeat.slamAtSec
            ? 'idle'
            : action
        const effectiveElapsed =
          id === 'ricky' && activeBeat.slamAtSec !== undefined
            ? Math.max(0, actionElapsed - activeBeat.slamAtSec)
            : actionElapsed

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
          action: effectiveAction,
          actionElapsed: effectiveElapsed,
          moveSpeed: 0,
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
        const rk = actorStatesRef.current.ricky
        const ml = actorStatesRef.current.miller
        const vn = actorStatesRef.current.vance

        const headY = (st: ActorRuntimeState, hScale: number) =>
          (st.posture === 'sitting' ? 1.14 : 1.54) * hScale

        if (mode === 'wide') {
          desiredCamPos.set(0.05, 1.38, 2.75)
          desiredCamTarget.set(0.05, 1.06, -0.38)
        } else if (mode === 'ricky') {
          desiredCamPos.set(rk.x + 0.68, headY(rk, 0.99) + 0.04, rk.z + 0.78)
          desiredCamTarget.set(rk.x + 0.02, headY(rk, 0.99) - 0.03, rk.z)
        } else if (mode === 'miller') {
          desiredCamPos.set(ml.x - 0.68, headY(ml, 1.03) + 0.04, ml.z + 0.78)
          desiredCamTarget.set(ml.x - 0.02, headY(ml, 1.03) - 0.03, ml.z)
        } else if (mode === 'vance') {
          desiredCamPos.set(vn.x - 0.22, headY(vn, 0.96) + 0.05, vn.z + 1.25)
          desiredCamTarget.set(vn.x, headY(vn, 0.96) - 0.02, vn.z)
        } else {
          if (!isPlayingRef.current) {
            desiredCamPos.set(0.05 + Math.sin(t * 0.25) * 0.1, 1.3, 2.45)
            desiredCamTarget.set(0, 1.08, -0.38)
          } else if (speaker === 'miller') {
            desiredCamPos.set(ml.x - 0.72, headY(ml, 1.03) + 0.05, ml.z + 0.88)
            desiredCamTarget.set(ml.x - 0.1, headY(ml, 1.03) - 0.04, ml.z)
          } else {
            const closePush = activeBeat.emotion === 'crying' ? 0.12 : 0.0
            desiredCamPos.set(
              rk.x + 0.68 - closePush,
              headY(rk, 0.99) + 0.03,
              rk.z + 0.76 - closePush
            )
            desiredCamTarget.set(rk.x + 0.02, headY(rk, 0.99) - 0.05, rk.z)
          }
        }

        const camLerp = 1 - Math.exp(-5.5 * dt)
        camera.position.lerp(desiredCamPos, camLerp)
        controls.target.lerp(desiredCamTarget, camLerp)

        if (camShakeRef.current > 0.005) {
          const amp = camShakeRef.current * 0.042
          camera.position.x += (Math.random() - 0.5) * amp
          camera.position.y += (Math.random() - 0.5) * amp
          camShakeRef.current *= Math.exp(-11 * dt)
        }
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

  const activeBeat = BREAKPOINT_SCRIPT[beatIndex] ?? BREAKPOINT_SCRIPT[0]
  const activeWords = activeBeat.text.split(/\s+/).filter(Boolean)
  const speakerActor = CRIME_CAST[activeBeat.speakerId] ?? CRIME_CAST.miller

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
        backgroundColor: '#090d14',
        color: '#f8fafc',
        fontFamily: 'system-ui, -apple-system, sans-serif',
      }}
    >
      <div
        ref={canvasHostRef}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', zIndex: 1 }}
      />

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
              width: 'min(380px, 90vw)',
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
              Generating 3 Emotional Lines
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
          width: 'min(740px, 92vw)',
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
          <span style={{ color: '#94a3b8', fontWeight: 600 }}>{voiceStatus}</span>
          <span style={{ color: '#94a3b8' }}>
            BEAT {beatIndex + 1}/{BREAKPOINT_SCRIPT.length} • {formatClock(displaySec)}
          </span>
        </div>

        <div style={{ marginTop: '8px', fontSize: '18px', lineHeight: 1.45 }}>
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
            <span>Cast Voices + Live WebAudio Emotion FX</span>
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
          {(['miller', 'ricky', 'vance'] as const).map((id) => (
            <div key={id} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ width: '88px', fontSize: '12px', fontWeight: 700 }}>
                {CRIME_CAST[id].name}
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

      {/* Bottom Camera & Playback Controls */}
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
          width: 'min(640px, 94vw)',
        }}
      >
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
              ['miller', 'Det. Miller'],
              ['ricky', 'Ricky Close-Up'],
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
            {isPlaying ? 'Replay 5s' : 'Action! (5s)'}
          </button>

          <button
            type="button"
            onClick={() => handleJumpToBeat(beatIndex + 1)}
            disabled={beatIndex >= BREAKPOINT_SCRIPT.length - 1}
            style={{
              backgroundColor: 'rgba(15, 23, 42, 0.92)',
              color: beatIndex >= BREAKPOINT_SCRIPT.length - 1 ? '#475569' : '#f1f5f9',
              fontWeight: 600,
              fontSize: '13px',
              padding: '10px 16px',
              borderRadius: '999px',
              border: '1px solid rgba(255, 255, 255, 0.16)',
              cursor: beatIndex >= BREAKPOINT_SCRIPT.length - 1 ? 'not-allowed' : 'pointer',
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