'use client'

import React, { useEffect, useRef, useState, useCallback } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { ActorRig, ScriptBeat } from '../../studio/types'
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

const KITCHEN_COMEDY_SCRIPT: ScriptBeat[] = [
  {
    speakerId: 'maya',
    emotion: 'angry',
    text: 'Okay, nobody move. Who ate the last slice of double-fudge chocolate cake?',
    pauseAfter: 0.38,
    cameraHint: 'wide',
  },
  {
    speakerId: 'alex',
    emotion: 'intrigued',
    text: "Don't look at me! I've been making coffee with my back turned for five minutes.",
    pauseAfter: 0.35,
    cameraHint: 'speaker',
  },
  {
    speakerId: 'leo',
    emotion: 'warm',
    text: 'Whoa, somebody ate the cake? That is a tragedy. We should definitely call the police.',
    pauseAfter: 0.4,
    cameraHint: 'speaker',
  },
  {
    speakerId: 'maya',
    emotion: 'earnest',
    text: 'Leo... why is there chocolate frosting on your nose and your hoodie?',
    pauseAfter: 0.42,
    cameraHint: 'speaker',
  },
  {
    speakerId: 'leo',
    emotion: 'amused',
    text: 'Oh, that? I was... testing the air quality. To make sure the cake was not poisoned.',
    pauseAfter: 0.38,
    cameraHint: 'speaker',
  },
  {
    speakerId: 'alex',
    emotion: 'amused',
    text: 'Testing the air quality. With your tongue. Right off the cake plate.',
    pauseAfter: 0.38,
    cameraHint: 'speaker',
  },
  {
    speakerId: 'leo',
    emotion: 'passionate',
    text: "Look, I'm a growing scientist! Sometimes research requires brave sacrifices!",
    pauseAfter: 0.4,
    cameraHint: 'speaker',
  },
  {
    speakerId: 'maya',
    emotion: 'amused',
    text: 'A brave sacrifice. Well, Doctor Leo, your next experiment is washing every dish in that sink.',
    pauseAfter: 0.38,
    cameraHint: 'speaker',
  },
  {
    speakerId: 'leo',
    emotion: 'moved',
    text: 'Wait—suddenly my tummy hurts! I think the cake actually WAS poisoned!',
    pauseAfter: 0.36,
    cameraHint: 'speaker',
  },
  {
    speakerId: 'alex',
    emotion: 'warm',
    text: 'Nice try, buddy. Grab the sponge—science waits for no man.',
    pauseAfter: 0.55,
    cameraHint: 'wide',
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

  const stopScene = useCallback(() => {
    playbackRef.current.sessionToken += 1
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel()
    }
    isPlayingRef.current = false
    setIsPlaying(false)
    setActiveWordIdx(-1)
    setElapsedSec(0)
  }, [])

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
        utterance.rate = speakerBp.voice.rate
        utterance.pitch = speakerBp.voice.pitch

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
    scene.fog = new THREE.FogExp2(0x1b2432, 0.045)

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 40)
    camera.position.set(0, 1.36, 3.05)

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

    // Warm morning kitchen sunlight + soft overhead island lights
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

    // 1. Build the 3D Kitchen Set
    const kitchenSet = buildKitchenSet(scene)

    // 2. Cast & place Alex (left), Leo (center-front), and Maya (right)
    const alex = buildActor(scene, CAST_LIBRARY.alex)
    alex.setPlacement(-0.56, 0, 0.22, 0.42)
    alexRigRef.current = alex

    const leo = buildActor(scene, CAST_LIBRARY.leo)
    leo.setPlacement(0.02, 0, 0.34, -0.05)
    leoRigRef.current = leo

    const maya = buildActor(scene, CAST_LIBRARY.maya)
    maya.setPlacement(0.58, 0, 0.22, -0.44)
    mayaRigRef.current = maya

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.target.set(0, 1.14, 0.15)
    controls.minDistance = 0.55
    controls.maxDistance = 5.0
    controls.addEventListener('start', () => {
      userDraggingCamRef.current = true
    })

    const alexPerf = new ActorPerformanceController()
    const mayaPerf = new ActorPerformanceController()
    const leoPerf = new ActorPerformanceController()

    const desiredCamPos = new THREE.Vector3(0, 1.36, 3.05)
    const desiredCamTarget = new THREE.Vector3(0, 1.14, 0.15)

    let lastNow = performance.now()
    let rafId = 0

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

      const alexFrame = alexPerf.step(t, dt, alexTarget)
      const mayaFrame = mayaPerf.step(t, dt, mayaTarget)
      const leoFrame = leoPerf.step(t, dt, leoTarget)

      const nextBeat = KITCHEN_COMEDY_SCRIPT[pb.beatIdx + 1]
      const speaker = activeBeat.speakerId

      // Dynamic 3-person eye-lines & head angles
      const alexGaze = speaker === 'leo' ? 0.55 : 1.0
      const alexPitch = speaker === 'leo' ? 0.16 : 0.02

      const mayaGaze = speaker === 'leo' ? -0.55 : -1.0
      const mayaPitch = speaker === 'leo' ? 0.16 : 0.02

      // Leo looks left toward Alex or right toward Maya depending on who is talking/addressed
      const leoGaze =
        speaker === 'alex'
          ? -0.95
          : speaker === 'maya'
            ? 0.95
            : Math.sin(t * 1.4) > 0
              ? 0.85
              : -0.85
      const leoPitch = -0.22 // Young boy looking up at the adults

      alex.updateActing({
        time: t,
        dt,
        pose: alexFrame.pose,
        isSpeaking: isPlayingRef.current && !pb.inPause && speaker === 'alex',
        isPreparingToSpeak: isPlayingRef.current && pb.inPause && nextBeat?.speakerId === 'alex',
        emotion: activeBeat.emotion,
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
        emotion: activeBeat.emotion,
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
        emotion: activeBeat.emotion,
        speechEnergy: leoEnergy,
        blink: leoFrame.blink,
        lookX: leoFrame.lookX,
        lookY: leoFrame.lookY,
        partnerDirection: 0,
        gazeBias: leoGaze,
        pitchBias: leoPitch,
      })

      // Auto-Director Camera Framing (dips to kid eye-level for Leo!)
      if (!userDraggingCamRef.current) {
        const mode = cameraModeRef.current
        if (mode === 'wide') {
          desiredCamPos.set(0, 1.32, 3.15)
          desiredCamTarget.set(0, 1.12, 0.1)
        } else if (mode === 'alex') {
          desiredCamPos.set(-0.24, 1.58, 1.35)
          desiredCamTarget.set(-0.52, 1.52, 0.22)
        } else if (mode === 'maya') {
          desiredCamPos.set(0.24, 1.48, 1.35)
          desiredCamTarget.set(0.54, 1.42, 0.22)
        } else if (mode === 'leo') {
          desiredCamPos.set(0.02, 1.18, 1.28)
          desiredCamTarget.set(0.02, 1.1, 0.34)
        } else {
          if (!isPlayingRef.current) {
            desiredCamPos.set(Math.sin(t * 0.25) * 0.18, 1.34, 3.05)
            desiredCamTarget.set(0, 1.14, 0.1)
          } else if (activeBeat.cameraHint === 'wide') {
            desiredCamPos.set(0, 1.34, 2.95)
            desiredCamTarget.set(0, 1.14, 0.12)
          } else if (speaker === 'alex') {
            desiredCamPos.set(-0.18, 1.56, 1.52)
            desiredCamTarget.set(-0.46, 1.48, 0.22)
          } else if (speaker === 'maya') {
            desiredCamPos.set(0.18, 1.48, 1.52)
            desiredCamTarget.set(0.48, 1.4, 0.22)
          } else {
            // Kid-level close-up on Leo
            desiredCamPos.set(0.02, 1.18, 1.36)
            desiredCamTarget.set(0.02, 1.09, 0.34)
          }
        }

        const camLerp = 1 - Math.exp(-3.4 * dt)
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
            KITCHEN SCENE • TAKE {beatIndex + 1}/{KITCHEN_COMEDY_SCRIPT.length} •{' '}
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

      {/* Bottom Camera Angles & Action Controls */}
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
        }}
      >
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

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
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
            {isPlaying ? 'Action (Restart)' : 'Action!'}
          </button>

          {isPlaying && (
            <button
              type="button"
              onClick={stopScene}
              style={{
                backgroundColor: 'rgba(15, 23, 42, 0.92)',
                color: '#f1f5f9',
                fontWeight: 600,
                fontSize: '14px',
                padding: '11px 22px',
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