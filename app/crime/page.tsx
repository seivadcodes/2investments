'use client'

import React, { useEffect, useRef, useState, useCallback } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import {
  ActionKey,
  ActorBlueprint,
  ActorRig,
  BlockingWaypoint,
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

interface DramaBeat extends ScriptBeat {
  actLabel: string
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
  queue: BlockingWaypoint[]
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
    accessories: { watch: true, teaCup: true },
    voice: { pitch: 0.94, rate: 0.94, preferredNames: ['brian', 'andrew', 'guy'] },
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
    voice: { pitch: 1.0, rate: 0.95, preferredNames: ['emma', 'aria', 'ava'] },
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
    voice: { pitch: 1.02, rate: 0.96, preferredNames: ['andrew', 'guy', 'brian'] },
  },
}

const INITIAL_ACTOR_STATES: Record<string, Omit<ActorRuntimeState, 'queue'>> = {
  ricky: { x: -1.0, z: -0.34, yaw: 1.12, posture: 'sitting', visible: true },
  miller: { x: 1.0, z: -0.34, yaw: -1.12, posture: 'sitting', visible: true },
  vance: { x: 0.38, z: -1.18, yaw: -0.45, posture: 'standing', visible: true },
}

// ============================================================================
// ~5-MINUTE FULL DRAMATIC INTERROGATION SCRIPT (50 BEATS, 5 ACTS)
// ============================================================================

const FIVE_MINUTE_DRAMA_SCRIPT: DramaBeat[] = [
  // -------------------- ACT 1: THE REHEARSED CONFESSION --------------------
  {
    actLabel: 'ACT I • 3:14 AM',
    speakerId: 'miller',
    emotion: 'earnest',
    text: 'For the tape. Case four-one-nine. Present are Detective Miller, Detective Vance, and Ricky Delgado. Ricky, you waived counsel forty minutes ago. Do you still want to talk without a lawyer?',
    pauseAfter: 0.6,
    cameraHint: 'wide',
    actions: { miller: 'talkingCalm', ricky: 'idle', vance: 'crossedArms' },
    listenerEmotions: { ricky: 'deadpan', vance: 'earnest' },
    gazeTargets: { miller: 'ricky', ricky: 'miller', vance: 'ricky' },
    voiceOverride: { rate: 0.92 },
    pitchHz: -8,
    tensionLevel: 0.2,
  },
  {
    actLabel: 'ACT I • 3:14 AM',
    speakerId: 'ricky',
    emotion: 'deadpan',
    text: 'I do not need a lawyer. I already told the desk sergeant everything when I walked in.',
    pauseAfter: 0.55,
    cameraHint: 'speaker',
    actions: { ricky: 'idle', miller: 'idle', vance: 'crossedArms' },
    listenerEmotions: { miller: 'deadpan', vance: 'intrigued' },
    gazeTargets: { ricky: 'miller', miller: 'ricky', vance: 'ricky' },
    voiceOverride: { rate: 0.94 },
    pitchHz: -3,
    tensionLevel: 0.22,
  },
  {
    actLabel: 'ACT I • 3:14 AM',
    speakerId: 'miller',
    emotion: 'earnest',
    text: 'Humor me. I want to hear it from your mouth, in order. Three fourteen this morning on Harbor Avenue. A twenty-two-year-old paramedic named Hannah Brooks finishes a fourteen-hour shift at Mercy General.',
    pauseAfter: 0.65,
    cameraHint: 'speaker',
    actions: { miller: 'leanIn', ricky: 'idle', vance: 'crossedArms' },
    listenerEmotions: { ricky: 'guilty', vance: 'earnest' },
    gazeTargets: { miller: 'ricky', ricky: 'miller', vance: 'ricky' },
    voiceOverride: { rate: 0.89 },
    pitchHz: -9,
    tensionLevel: 0.28,
  },
  {
    actLabel: 'ACT I • 3:14 AM',
    speakerId: 'miller',
    emotion: 'deadpan',
    text: 'She steps into the crosswalk under a green light. A dark sedan hits her at forty miles an hour, drags her twenty feet, and leaves her bleeding in the gutter.',
    pauseAfter: 0.75,
    cameraHint: 'twoShot',
    actions: { miller: 'pointTo', ricky: 'idle', vance: 'crossedArms' },
    listenerEmotions: { ricky: 'guilty', vance: 'earnest' },
    gazeTargets: { miller: 'ricky', ricky: 'miller', vance: 'ricky' },
    voiceOverride: { rate: 0.88 },
    pitchHz: -10,
    tensionLevel: 0.34,
  },
  {
    actLabel: 'ACT I • 3:14 AM',
    speakerId: 'ricky',
    emotion: 'earnest',
    text: 'I did not see her. Okay? I was coming back from the east side after a late shift at the garage. My eyes were burning, the rain was coming down sideways, and I heard a thud near the fender.',
    pauseAfter: 0.55,
    cameraHint: 'speaker',
    actions: { ricky: 'talkingCalm', miller: 'idle', vance: 'crossedArms' },
    listenerEmotions: { miller: 'deadpan', vance: 'intrigued' },
    gazeTargets: { ricky: 'miller', miller: 'ricky', vance: 'ricky' },
    voiceOverride: { rate: 0.96 },
    pitchHz: -2,
    preCue: 'sigh',
    tensionLevel: 0.34,
  },
  {
    actLabel: 'ACT I • 3:14 AM',
    speakerId: 'ricky',
    emotion: 'earnest',
    text: 'I panicked. I kept driving down to Dockside, ditched the car behind the warehouse, and walked until the sun came up. Then I came straight here to turn myself in.',
    pauseAfter: 0.6,
    cameraHint: 'speaker',
    actions: { ricky: 'talkingCalm', miller: 'sipTea', vance: 'idle' },
    listenerEmotions: { miller: 'deadpan', vance: 'intrigued' },
    gazeTargets: { ricky: 'miller', miller: 'ricky', vance: 'ricky' },
    voiceOverride: { rate: 0.95 },
    pitchHz: -3,
    tensionLevel: 0.36,
  },
  {
    actLabel: 'ACT I • 3:14 AM',
    speakerId: 'ricky',
    emotion: 'deadpan',
    text: 'You have my car. You have my jacket on the dock camera. Put the cuffs on me and let us stop wasting each other’s time.',
    pauseAfter: 0.75,
    cameraHint: 'twoShot',
    actions: { ricky: 'handsUp', miller: 'idle', vance: 'idle' },
    listenerEmotions: { miller: 'intrigued', vance: 'earnest' },
    gazeTargets: { ricky: 'miller', miller: 'ricky', vance: 'ricky' },
    voiceOverride: { rate: 0.93 },
    pitchHz: -4,
    tensionLevel: 0.38,
  },
  {
    actLabel: 'ACT I • 3:14 AM',
    speakerId: 'miller',
    emotion: 'deadpan',
    text: 'Twenty-two years on this job, Ricky, I have never met a hit-and-run driver who walks into a precinct at seven in the morning begging to go to state prison.',
    pauseAfter: 0.65,
    cameraHint: 'speaker',
    actions: { miller: 'talkingCalm', ricky: 'idle', vance: 'idle' },
    listenerEmotions: { ricky: 'earnest', vance: 'earnest' },
    gazeTargets: { miller: 'ricky', ricky: 'miller', vance: 'ricky' },
    voiceOverride: { rate: 0.9 },
    pitchHz: -9,
    tensionLevel: 0.42,
  },
  {
    actLabel: 'ACT I • 3:14 AM',
    speakerId: 'ricky',
    emotion: 'earnest',
    text: 'Maybe I just have a conscience. You ever consider that?',
    pauseAfter: 0.55,
    cameraHint: 'speaker',
    actions: { ricky: 'shrug', miller: 'idle', vance: 'idle' },
    listenerEmotions: { miller: 'deadpan', vance: 'earnest' },
    gazeTargets: { ricky: 'miller', miller: 'ricky', vance: 'ricky' },
    voiceOverride: { rate: 0.97 },
    pitchHz: 0,
    tensionLevel: 0.44,
  },

  // -------------------- ACT 2: DISMANTLING THE ALIBI --------------------
  {
    actLabel: 'ACT II • THE CRACKS',
    speakerId: 'vance',
    emotion: 'earnest',
    text: 'I considered it, Ricky. Right up until I read the weather log from Harbor Station. Not a single drop of rain fell anywhere in this county between midnight and six A.M.',
    pauseAfter: 0.65,
    cameraHint: 'wide',
    actions: { vance: 'talkingCalm', ricky: 'idle', miller: 'idle' },
    listenerEmotions: { ricky: 'shocked', miller: 'deadpan' },
    gazeTargets: { vance: 'ricky', ricky: 'vance', miller: 'ricky' },
    waypoints: {
      vance: [{ x: -0.18, z: -1.12, yaw: -0.58, posture: 'standing', speed: 0.85 }],
    },
    voiceOverride: { rate: 0.93 },
    pitchHz: -4,
    tensionLevel: 0.52,
  },
  {
    actLabel: 'ACT II • THE CRACKS',
    speakerId: 'ricky',
    emotion: 'guilty',
    text: 'Fine—it was fog. Harbor mist. You know how thick it gets off the water at three in the morning. My windshield was smeared and my defroster has been broken for months.',
    pauseAfter: 0.5,
    cameraHint: 'speaker',
    actions: { ricky: 'talkingCalm', miller: 'idle', vance: 'crossedArms' },
    listenerEmotions: { miller: 'deadpan', vance: 'deadpan' },
    gazeTargets: { ricky: 'vance', miller: 'ricky', vance: 'ricky' },
    voiceOverride: { rate: 1.03 },
    pitchHz: 2,
    tensionLevel: 0.55,
  },
  {
    actLabel: 'ACT II • THE CRACKS',
    speakerId: 'vance',
    emotion: 'deadpan',
    text: 'Visibility at the port was nine miles. Clear sky, dry pavement. Want to try a third weather condition, or should we talk about the driver’s seat?',
    pauseAfter: 0.6,
    cameraHint: 'speaker',
    actions: { vance: 'talkingCalm', ricky: 'idle', miller: 'idle' },
    listenerEmotions: { ricky: 'guilty', miller: 'earnest' },
    gazeTargets: { vance: 'ricky', ricky: 'vance', miller: 'ricky' },
    voiceOverride: { rate: 0.94 },
    pitchHz: -4,
    tensionLevel: 0.58,
  },
  {
    actLabel: 'ACT II • THE CRACKS',
    speakerId: 'ricky',
    emotion: 'earnest',
    text: 'What about my seat?',
    pauseAfter: 0.4,
    cameraHint: 'speaker',
    actions: { ricky: 'idle', miller: 'leanIn', vance: 'crossedArms' },
    listenerEmotions: { miller: 'earnest', vance: 'earnest' },
    gazeTargets: { ricky: 'miller', miller: 'ricky', vance: 'ricky' },
    voiceOverride: { rate: 0.98 },
    pitchHz: 1,
    tensionLevel: 0.6,
  },
  {
    actLabel: 'ACT II • THE CRACKS',
    speakerId: 'miller',
    emotion: 'earnest',
    text: 'You are six-foot-one, Ricky. When forensics processed your sedan behind Dockside Warehouse, the seat track was locked four inches forward. Our crime-scene tech is five-foot-seven and her knees hit the dash.',
    pauseAfter: 0.7,
    cameraHint: 'twoShot',
    actions: { miller: 'leanIn', ricky: 'idle', vance: 'crossedArms' },
    listenerEmotions: { ricky: 'shocked', vance: 'earnest' },
    gazeTargets: { miller: 'ricky', ricky: 'miller', vance: 'ricky' },
    voiceOverride: { rate: 0.9 },
    pitchHz: -9,
    preCue: 'sigh',
    tensionLevel: 0.65,
  },
  {
    actLabel: 'ACT II • THE CRACKS',
    speakerId: 'ricky',
    emotion: 'guilty',
    text: 'I sit close when I am tired! Keeps me awake! Is that illegal now, Detective?',
    pauseAfter: 0.45,
    cameraHint: 'speaker',
    actions: { ricky: 'talkingEmphatic', miller: 'idle', vance: 'idle' },
    listenerEmotions: { miller: 'deadpan', vance: 'earnest' },
    gazeTargets: { ricky: 'miller', miller: 'ricky', vance: 'ricky' },
    voiceOverride: { rate: 1.05 },
    pitchHz: 4,
    tensionLevel: 0.68,
  },
  {
    actLabel: 'ACT II • THE CRACKS',
    speakerId: 'miller',
    emotion: 'deadpan',
    text: 'No. Lying to a homicide and vehicular-assault unit is. Especially when the steering wheel has fresh bleach residue on the leather, and zero prints—not even yours.',
    pauseAfter: 0.65,
    cameraHint: 'speaker',
    actions: { miller: 'talkingCalm', ricky: 'rubTemples', vance: 'crossedArms' },
    listenerEmotions: { ricky: 'guilty', vance: 'earnest' },
    gazeTargets: { miller: 'ricky', ricky: 'miller', vance: 'ricky' },
    voiceOverride: { rate: 0.9 },
    pitchHz: -9,
    tensionLevel: 0.72,
  },
  {
    actLabel: 'ACT II • THE CRACKS',
    speakerId: 'vance',
    emotion: 'earnest',
    text: 'And then there is this little problem in the folder. While you were sitting in the lobby waiting to confess, we ran an emergency ping on your cell phone.',
    pauseAfter: 0.55,
    cameraHint: 'speaker',
    actions: { vance: 'pointTo', ricky: 'idle', miller: 'idle' },
    listenerEmotions: { ricky: 'shocked', miller: 'earnest' },
    gazeTargets: { vance: 'ricky', ricky: 'vance', miller: 'ricky' },
    voiceOverride: { rate: 0.94 },
    pitchHz: -3,
    tensionLevel: 0.75,
  },
  {
    actLabel: 'ACT II • THE CRACKS',
    speakerId: 'vance',
    emotion: 'earnest',
    text: 'At three oh-eight—six minutes before Hannah Brooks was struck—your phone was connected to your home Wi-Fi twelve miles north. You were asleep in your apartment, Ricky.',
    pauseAfter: 0.65,
    cameraHint: 'wide',
    actions: { vance: 'talkingEmphatic', ricky: 'rubTemples', miller: 'idle' },
    listenerEmotions: { ricky: 'guilty', miller: 'earnest' },
    gazeTargets: { vance: 'ricky', ricky: 'vance', miller: 'ricky' },
    voiceOverride: { rate: 0.94 },
    pitchHz: -3,
    tensionLevel: 0.78,
  },
  {
    actLabel: 'ACT II • THE CRACKS',
    speakerId: 'ricky',
    emotion: 'angry',
    text: 'I left my phone on the charger! People forget their phones!',
    pauseAfter: 0.4,
    cameraHint: 'speaker',
    actions: { ricky: 'talkingEmphatic', miller: 'idle', vance: 'crossedArms' },
    listenerEmotions: { miller: 'deadpan', vance: 'deadpan' },
    gazeTargets: { ricky: 'vance', miller: 'ricky', vance: 'ricky' },
    voiceOverride: { rate: 1.07 },
    pitchHz: 6,
    vocalFx: 'yell',
    preCue: 'sharpInhale',
    tensionLevel: 0.82,
  },
  {
    actLabel: 'ACT II • THE CRACKS',
    speakerId: 'vance',
    emotion: 'deadpan',
    text: 'Then explain who answered a forty-two-second phone call on your charger at three sixteen A.M. From your nineteen-year-old brother, Marco.',
    pauseAfter: 0.75,
    cameraHint: 'speaker',
    actions: { vance: 'leanIn', ricky: 'idle', miller: 'idle' },
    listenerEmotions: { ricky: 'shocked', miller: 'earnest' },
    gazeTargets: { vance: 'ricky', ricky: 'vance', miller: 'ricky' },
    voiceOverride: { rate: 0.91 },
    pitchHz: -5,
    tensionLevel: 0.86,
  },

  // -------------------- ACT 3: FURY, ESCALATION & THE TABLE SLAM --------------------
  {
    actLabel: 'ACT III • BREAKING POINT',
    speakerId: 'ricky',
    emotion: 'furious',
    text: 'KEEP MARCO’S NAME OUT OF YOUR MOUTH! HE IS A KID! HE WAS NOT EVEN NEAR THAT CAR!',
    pauseAfter: 0.35,
    cameraHint: 'speaker',
    actions: { ricky: 'talkingEmphatic', miller: 'leanIn', vance: 'crossedArms' },
    listenerEmotions: { miller: 'angry', vance: 'earnest' },
    gazeTargets: { ricky: 'vance', miller: 'ricky', vance: 'ricky' },
    voiceOverride: { rate: 1.12 },
    pitchHz: 10,
    vocalFx: 'yell',
    preCue: 'sharpInhale',
    tensionLevel: 0.92,
  },
  {
    actLabel: 'ACT III • BREAKING POINT',
    speakerId: 'miller',
    emotion: 'angry',
    text: 'You took a rideshare down to Dockside at three twenty-two! We already pulled the driver’s receipt off your debit card!',
    pauseAfter: 0.4,
    cameraHint: 'speaker',
    actions: { miller: 'pointTo', ricky: 'idle', vance: 'crossedArms' },
    listenerEmotions: { ricky: 'angry', vance: 'earnest' },
    gazeTargets: { miller: 'ricky', ricky: 'miller', vance: 'ricky' },
    voiceOverride: { rate: 1.04 },
    pitchHz: 2,
    vocalFx: 'yell',
    tensionLevel: 0.94,
  },
  {
    actLabel: 'ACT III • BREAKING POINT',
    speakerId: 'miller',
    emotion: 'earnest',
    text: 'You brought bleach from your kitchen sink, wiped down your own steering wheel, threw on that bright red jacket so the warehouse camera would be sure to see you, and told your little brother to run.',
    pauseAfter: 0.55,
    cameraHint: 'twoShot',
    actions: { miller: 'talkingEmphatic', ricky: 'rubTemples', vance: 'idle' },
    listenerEmotions: { ricky: 'angry', vance: 'earnest' },
    gazeTargets: { miller: 'ricky', ricky: 'miller', vance: 'ricky' },
    voiceOverride: { rate: 0.95 },
    pitchHz: -5,
    tensionLevel: 0.95,
  },
  {
    actLabel: 'ACT III • BREAKING POINT',
    speakerId: 'ricky',
    emotion: 'furious',
    text: 'You have got nothing! You are guessing! I am done talking—I want a lawyer and I am walking out that door right now!',
    pauseAfter: 0.25,
    cameraHint: 'wide',
    actions: { ricky: 'talkingEmphatic', miller: 'idle', vance: 'idle' },
    listenerEmotions: { miller: 'furious', vance: 'earnest' },
    gazeTargets: { ricky: 'doorway', miller: 'ricky', vance: 'ricky' },
    waypoints: {
      ricky: [
        { x: -0.92, z: 0.24, yaw: 0.35, posture: 'standing', speed: 1.1 },
        { x: 0.65, z: 0.42, yaw: 1.4, posture: 'standing', speed: 1.2 },
      ],
    },
    voiceOverride: { rate: 1.08 },
    pitchHz: 8,
    vocalFx: 'yell',
    tensionLevel: 0.98,
  },
  {
    actLabel: 'ACT III • BREAKING POINT',
    speakerId: 'miller',
    emotion: 'furious',
    text: 'SIT DOWN, RICKY! LOOK AT ME AND STOP LYING TO MY FACE!',
    pauseAfter: 0.35,
    cameraHint: 'speaker',
    actions: { miller: 'slamTable', ricky: 'flinch', vance: 'idle' },
    listenerEmotions: { ricky: 'shocked', vance: 'earnest' },
    gazeTargets: { miller: 'ricky', ricky: 'miller', vance: 'ricky' },
    voiceOverride: { rate: 1.14 },
    pitchHz: 9,
    vocalFx: 'yell',
    slamAtSec: 0.16,
    tensionLevel: 1.0,
  },
  {
    actLabel: 'ACT III • BREAKING POINT',
    speakerId: 'vance',
    emotion: 'angry',
    text: 'Back in the chair! You are not walking anywhere—you just handed us felony obstruction, tampering with physical evidence, and aiding a fugitive! Sit down before I put you in holding myself!',
    pauseAfter: 0.75,
    cameraHint: 'wide',
    actions: { vance: 'pointTo', ricky: 'flinch', miller: 'leanIn' },
    listenerEmotions: { ricky: 'whimpering', miller: 'angry' },
    gazeTargets: { vance: 'ricky', ricky: 'vance', miller: 'ricky' },
    waypoints: {
      vance: [
        { x: 1.54, z: -0.95, yaw: 0.9, posture: 'standing', speed: 1.35 },
        { x: 1.56, z: 0.14, yaw: -1.35, posture: 'standing', speed: 1.3 },
      ],
      ricky: [
        { x: -0.92, z: 0.24, yaw: -1.4, posture: 'standing', speed: 0.92 },
        { x: -1.0, z: -0.34, yaw: 1.12, posture: 'sitting', speed: 0.88 },
      ],
    },
    voiceOverride: { rate: 1.03 },
    pitchHz: 4,
    vocalFx: 'yell',
    tensionLevel: 1.0,
  },
  {
    actLabel: 'ACT III • BREAKING POINT',
    speakerId: 'ricky',
    emotion: 'whimpering',
    text: 'Okay—okay, I am sitting! Just stop yelling at me, please!',
    pauseAfter: 0.55,
    cameraHint: 'speaker',
    actions: { ricky: 'handsUp', miller: 'leanIn', vance: 'crossedArms' },
    listenerEmotions: { miller: 'angry', vance: 'earnest' },
    gazeTargets: { ricky: 'miller', miller: 'ricky', vance: 'ricky' },
    voiceOverride: { rate: 1.02 },
    pitchHz: 11,
    vocalFx: 'whimper',
    preCue: 'whimper',
    tensionLevel: 0.94,
  },
  {
    actLabel: 'ACT III • BREAKING POINT',
    speakerId: 'miller',
    emotion: 'angry',
    text: 'You think you are being a hero right now? You think throwing your own life into a furnace is going to protect him?',
    pauseAfter: 0.65,
    cameraHint: 'twoShot',
    actions: { miller: 'leanIn', ricky: 'idle', vance: 'crossedArms' },
    listenerEmotions: { ricky: 'whimpering', vance: 'earnest' },
    gazeTargets: { miller: 'ricky', ricky: 'miller', vance: 'ricky' },
    voiceOverride: { rate: 0.94 },
    pitchHz: -4,
    preCue: 'sigh',
    tensionLevel: 0.9,
  },
  {
    actLabel: 'ACT III • BREAKING POINT',
    speakerId: 'ricky',
    emotion: 'earnest',
    text: 'You do not know what he has been through! Our dad took off when Marco was eight. I raised him. He finally got accepted into trade school for the fall—one felony and everything we fought for is gone.',
    pauseAfter: 0.65,
    cameraHint: 'speaker',
    actions: { ricky: 'talkingEmphatic', miller: 'idle', vance: 'crossedArms' },
    listenerEmotions: { miller: 'earnest', vance: 'earnest' },
    gazeTargets: { ricky: 'miller', miller: 'ricky', vance: 'ricky' },
    voiceOverride: { rate: 0.98 },
    pitchHz: 4,
    vocalFx: 'whimper',
    tensionLevel: 0.88,
  },
  {
    actLabel: 'ACT III • BREAKING POINT',
    speakerId: 'ricky',
    emotion: 'whimpering',
    text: 'I am already twenty-nine with a dead-end job. Nobody is waiting on me. Just let me take the sentence.',
    pauseAfter: 0.75,
    cameraHint: 'speaker',
    actions: { ricky: 'rubTemples', miller: 'idle', vance: 'crossedArms' },
    listenerEmotions: { miller: 'earnest', vance: 'earnest' },
    gazeTargets: { ricky: 'miller', miller: 'ricky', vance: 'ricky' },
    voiceOverride: { rate: 0.92 },
    pitchHz: 6,
    vocalFx: 'whimper',
    preCue: 'sigh',
    tensionLevel: 0.84,
  },

  // -------------------- ACT 4: THE SURVIVOR & THE COLLAPSE --------------------
  {
    actLabel: 'ACT IV • THE WITNESS',
    speakerId: 'miller',
    emotion: 'earnest',
    text: 'Ricky... look up at me. You keep talking like this is already over, like nobody saw his face. There is something Marco did not tell you on that forty-second phone call.',
    pauseAfter: 0.65,
    cameraHint: 'twoShot',
    actions: { miller: 'leanIn', ricky: 'idle', vance: 'idle' },
    listenerEmotions: { ricky: 'shocked', vance: 'earnest' },
    gazeTargets: { miller: 'ricky', ricky: 'miller', vance: 'ricky' },
    voiceOverride: { rate: 0.89 },
    pitchHz: -9,
    tensionLevel: 0.88,
  },
  {
    actLabel: 'ACT IV • THE WITNESS',
    speakerId: 'ricky',
    emotion: 'shocked',
    text: 'Wait... the paramedic. Hannah. Did she... is she alive?',
    pauseAfter: 0.55,
    cameraHint: 'speaker',
    actions: { ricky: 'leanIn', miller: 'idle', vance: 'crossedArms' },
    listenerEmotions: { miller: 'earnest', vance: 'earnest' },
    gazeTargets: { ricky: 'miller', miller: 'ricky', vance: 'ricky' },
    voiceOverride: { rate: 0.94 },
    pitchHz: 5,
    preCue: 'sharpInhale',
    tensionLevel: 0.9,
  },
  {
    actLabel: 'ACT IV • THE WITNESS',
    speakerId: 'miller',
    emotion: 'earnest',
    text: 'She came out of surgery twenty minutes ago. Broken femur, collapsed lung, bruised ribs—but she is awake, and she is going to live.',
    pauseAfter: 0.7,
    cameraHint: 'speaker',
    actions: { miller: 'talkingCalm', ricky: 'rubTemples', vance: 'crossedArms' },
    listenerEmotions: { ricky: 'moved', vance: 'earnest' },
    gazeTargets: { miller: 'ricky', ricky: 'miller', vance: 'ricky' },
    voiceOverride: { rate: 0.89 },
    pitchHz: -9,
    tensionLevel: 0.86,
  },
  {
    actLabel: 'ACT IV • THE WITNESS',
    speakerId: 'ricky',
    emotion: 'whimpering',
    text: 'Thank God... oh thank God. Marco thought he killed her. He was screaming into the phone that she was not moving.',
    pauseAfter: 0.6,
    cameraHint: 'speaker',
    actions: { ricky: 'breakDown', miller: 'idle', vance: 'idle' },
    listenerEmotions: { miller: 'earnest', vance: 'earnest' },
    gazeTargets: { ricky: 'miller', miller: 'ricky', vance: 'ricky' },
    voiceOverride: { rate: 0.92 },
    pitchHz: 10,
    vocalFx: 'whimper',
    preCue: 'sob',
    tensionLevel: 0.84,
  },
  {
    actLabel: 'ACT IV • THE WITNESS',
    speakerId: 'vance',
    emotion: 'earnest',
    text: 'She was awake on the asphalt, Ricky. She heard the driver’s door open. She told us a teenager got out, stood over her under the streetlight for three seconds, dropped his keys, picked them up, and ran.',
    pauseAfter: 0.7,
    cameraHint: 'speaker',
    actions: { vance: 'talkingCalm', ricky: 'breakDown', miller: 'idle' },
    listenerEmotions: { ricky: 'crying', miller: 'earnest' },
    gazeTargets: { vance: 'ricky', ricky: 'vance', miller: 'ricky' },
    voiceOverride: { rate: 0.92 },
    pitchHz: -4,
    tensionLevel: 0.9,
  },
  {
    actLabel: 'ACT IV • THE WITNESS',
    speakerId: 'vance',
    emotion: 'deadpan',
    text: 'She gave our sketch artist every detail. Thin build, black hoodie, and a pale crescent scar splitting his left eyebrow. The exact scar on Marco’s DMV photo.',
    pauseAfter: 0.75,
    cameraHint: 'twoShot',
    actions: { vance: 'pointTo', ricky: 'breakDown', miller: 'idle' },
    listenerEmotions: { ricky: 'crying', miller: 'earnest' },
    gazeTargets: { vance: 'ricky', ricky: 'vance', miller: 'ricky' },
    voiceOverride: { rate: 0.91 },
    pitchHz: -5,
    tensionLevel: 0.94,
  },
  {
    actLabel: 'ACT IV • THE WITNESS',
    speakerId: 'ricky',
    emotion: 'crying',
    text: 'No... no, please... he got that scar falling off a bike when he was ten. He is not a criminal! He borrowed my car without asking and he froze!',
    pauseAfter: 0.6,
    cameraHint: 'speaker',
    actions: { ricky: 'breakDown', miller: 'idle', vance: 'crossedArms' },
    listenerEmotions: { miller: 'earnest', vance: 'earnest' },
    gazeTargets: { ricky: 'miller', miller: 'ricky', vance: 'ricky' },
    voiceOverride: { rate: 0.94 },
    pitchHz: 11,
    vocalFx: 'cry',
    preCue: 'sob',
    tensionLevel: 0.92,
  },
  {
    actLabel: 'ACT IV • THE WITNESS',
    speakerId: 'ricky',
    emotion: 'crying',
    text: 'When I found him in that alley by the docks, he could not even breathe. His hands were shaking so hard he could not hold his phone. What was I supposed to do?! Tell me what you would have done!',
    pauseAfter: 0.7,
    cameraHint: 'speaker',
    actions: { ricky: 'breakDown', miller: 'idle', vance: 'crossedArms' },
    listenerEmotions: { miller: 'earnest', vance: 'earnest' },
    gazeTargets: { ricky: 'miller', miller: 'ricky', vance: 'ricky' },
    voiceOverride: { rate: 0.95 },
    pitchHz: 12,
    vocalFx: 'cry',
    preCue: 'sob',
    postCue: 'whimper',
    tensionLevel: 0.9,
  },
  {
    actLabel: 'ACT IV • THE WITNESS',
    speakerId: 'miller',
    emotion: 'earnest',
    text: 'I would have put him in the passenger seat, driven him back to Harbor Avenue, and called nine-one-one before that girl almost bled out alone in the street.',
    pauseAfter: 0.75,
    cameraHint: 'speaker',
    actions: { miller: 'leanIn', ricky: 'breakDown', vance: 'crossedArms' },
    listenerEmotions: { ricky: 'crying', vance: 'earnest' },
    gazeTargets: { miller: 'ricky', ricky: 'miller', vance: 'ricky' },
    voiceOverride: { rate: 0.88 },
    pitchHz: -9,
    tensionLevel: 0.92,
  },
  {
    actLabel: 'ACT IV • THE WITNESS',
    speakerId: 'ricky',
    emotion: 'crying',
    text: 'I know... I know, I messed everything up! I was terrified they were going to lock him away for twenty years and I just—I could not think straight!',
    pauseAfter: 0.7,
    cameraHint: 'speaker',
    actions: { ricky: 'breakDown', miller: 'idle', vance: 'idle' },
    listenerEmotions: { miller: 'earnest', vance: 'earnest' },
    gazeTargets: { ricky: 'miller', miller: 'ricky', vance: 'ricky' },
    voiceOverride: { rate: 0.93 },
    pitchHz: 10,
    vocalFx: 'cry',
    preCue: 'sob',
    tensionLevel: 0.88,
  },

  // -------------------- ACT 5: THE ULTIMATUM & SURRENDER --------------------
  {
    actLabel: 'ACT V • SIXTY SECONDS',
    speakerId: 'vance',
    emotion: 'earnest',
    text: 'Listen carefully, Ricky, because this is the last chance you get to actually help him. We already traced Marco’s burner SIM to his girlfriend’s apartment on Fourth Street.',
    pauseAfter: 0.6,
    cameraHint: 'wide',
    actions: { vance: 'talkingCalm', ricky: 'flinch', miller: 'idle' },
    listenerEmotions: { ricky: 'shocked', miller: 'earnest' },
    gazeTargets: { vance: 'ricky', ricky: 'vance', miller: 'ricky' },
    voiceOverride: { rate: 0.94 },
    pitchHz: -4,
    tensionLevel: 0.96,
  },
  {
    actLabel: 'ACT V • SIXTY SECONDS',
    speakerId: 'vance',
    emotion: 'deadpan',
    text: 'Two patrol cars and a warrant team are parked around the corner right now waiting on my go-ahead. If they kick that door down, Marco runs out the fire escape, somebody gets hurt, and the district attorney throws the book at both of you.',
    pauseAfter: 0.65,
    cameraHint: 'speaker',
    actions: { vance: 'talkingEmphatic', ricky: 'breakDown', miller: 'idle' },
    listenerEmotions: { ricky: 'crying', miller: 'earnest' },
    gazeTargets: { vance: 'ricky', ricky: 'vance', miller: 'ricky' },
    voiceOverride: { rate: 0.94 },
    pitchHz: -4,
    tensionLevel: 1.0,
  },
  {
    actLabel: 'ACT V • SIXTY SECONDS',
    speakerId: 'vance',
    emotion: 'earnest',
    text: 'Or you tell us which apartment he is in, you get him on speakerphone, and he walks down those stairs with his hands up. Voluntary surrender. First offense. No one dies today.',
    pauseAfter: 0.65,
    cameraHint: 'doorway',
    actions: { vance: 'talkingCalm', ricky: 'breakDown', miller: 'idle' },
    listenerEmotions: { ricky: 'crying', miller: 'earnest' },
    gazeTargets: { vance: 'ricky', ricky: 'vance', miller: 'ricky' },
    voiceOverride: { rate: 0.93 },
    pitchHz: -4,
    tensionLevel: 0.98,
  },
  {
    actLabel: 'ACT V • SIXTY SECONDS',
    speakerId: 'vance',
    emotion: 'deadpan',
    text: 'I am stepping into the hall. In sixty seconds, I call the sergeant on Fourth Street and tell them to breach. Decide what kind of older brother you want to be.',
    pauseAfter: 0.95,
    cameraHint: 'doorway',
    actions: { vance: 'idle', ricky: 'breakDown', miller: 'idle' },
    listenerEmotions: { ricky: 'crying', miller: 'earnest' },
    gazeTargets: { vance: 'doorway', ricky: 'doorway', miller: 'doorway' },
    waypoints: {
      vance: [
        { x: 2.95, z: -0.05, yaw: 1.55, posture: 'standing', speed: 1.15, hideOnArrive: true },
      ],
    },
    voiceOverride: { rate: 0.92 },
    pitchHz: -6,
    tensionLevel: 0.94,
  },
  {
    actLabel: 'ACT V • SIXTY SECONDS',
    speakerId: 'miller',
    emotion: 'earnest',
    text: 'She is not bluffing, Ricky. She has got her thumb on the dial button right outside that glass. Look at me.',
    pauseAfter: 0.65,
    cameraHint: 'twoShot',
    actions: { miller: 'leanIn', ricky: 'breakDown', vance: 'idle' },
    listenerEmotions: { ricky: 'crying' },
    gazeTargets: { miller: 'ricky', ricky: 'miller' },
    voiceOverride: { rate: 0.88 },
    pitchHz: -9,
    preCue: 'sigh',
    tensionLevel: 0.88,
  },
  {
    actLabel: 'ACT V • SIXTY SECONDS',
    speakerId: 'miller',
    emotion: 'earnest',
    text: 'You kept him alive since he was eight years old. Do not let a scared nineteen-year-old face a tactical team alone in a hallway because you were too proud to let him grow up and face what he did.',
    pauseAfter: 0.8,
    cameraHint: 'twoShot',
    actions: { miller: 'leanIn', ricky: 'breakDown', vance: 'idle' },
    listenerEmotions: { ricky: 'crying' },
    gazeTargets: { miller: 'ricky', ricky: 'miller' },
    voiceOverride: { rate: 0.86 },
    pitchHz: -10,
    tensionLevel: 0.82,
  },
  {
    actLabel: 'ACT V • SIXTY SECONDS',
    speakerId: 'ricky',
    emotion: 'crying',
    text: 'Stop her... Detective, please, go tell her to stop!',
    pauseAfter: 0.55,
    cameraHint: 'speaker',
    actions: { ricky: 'breakDown', miller: 'idle', vance: 'idle' },
    listenerEmotions: { miller: 'earnest' },
    gazeTargets: { ricky: 'miller', miller: 'ricky' },
    voiceOverride: { rate: 0.92 },
    pitchHz: 11,
    vocalFx: 'cry',
    preCue: 'sob',
    tensionLevel: 0.72,
  },
  {
    actLabel: 'ACT V • SIXTY SECONDS',
    speakerId: 'ricky',
    emotion: 'crying',
    text: 'He is not even at his girlfriend’s place—he left his phone there so nobody could track him. He is at our uncle’s auto shop on Mercer Street, sleeping in the back office. Please do not send guns in there, he is just a scared kid!',
    pauseAfter: 0.75,
    cameraHint: 'speaker',
    actions: { ricky: 'breakDown', miller: 'idle', vance: 'idle' },
    listenerEmotions: { miller: 'earnest' },
    gazeTargets: { ricky: 'miller', miller: 'ricky' },
    voiceOverride: { rate: 0.9 },
    pitchHz: 9,
    vocalFx: 'cry',
    preCue: 'sob',
    postCue: 'whimper',
    tensionLevel: 0.6,
  },
  {
    actLabel: 'ACT V • SIXTY SECONDS',
    speakerId: 'miller',
    emotion: 'earnest',
    text: 'Mercer Street. I have got it. I am calling Vance off Fourth Street right now, and I will drive over there myself—unmarked car, no sirens. Give me his number so he hears your voice first.',
    pauseAfter: 0.7,
    cameraHint: 'twoShot',
    actions: { miller: 'talkingCalm', ricky: 'breakDown', vance: 'idle' },
    listenerEmotions: { ricky: 'crying' },
    gazeTargets: { miller: 'ricky', ricky: 'miller' },
    voiceOverride: { rate: 0.89 },
    pitchHz: -8,
    tensionLevel: 0.42,
  },
  {
    actLabel: 'ACT V • SIXTY SECONDS',
    speakerId: 'ricky',
    emotion: 'crying',
    text: 'Just promise me you will not hurt him... please. He is all I have left.',
    pauseAfter: 1.4,
    cameraHint: 'speaker',
    actions: { ricky: 'breakDown', miller: 'idle', vance: 'idle' },
    listenerEmotions: { miller: 'earnest' },
    gazeTargets: { ricky: 'miller', miller: 'ricky' },
    voiceOverride: { rate: 0.84 },
    pitchHz: 6,
    vocalFx: 'cry',
    preCue: 'sob',
    postCue: 'sigh',
    tensionLevel: 0.2,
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
    droneGain.gain.exponentialRampToValueAtTime(0.04, ctx.currentTime + 1.0)

    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 140

    const oscLow = ctx.createOscillator()
    oscLow.type = 'sine'
    oscLow.frequency.value = 55

    const oscHum = ctx.createOscillator()
    oscHum.type = 'triangle'
    oscHum.frequency.value = 110.45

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
    const targetGain = 0.02 + THREE.MathUtils.clamp(level, 0, 1) * 0.06
    this.droneGain.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.7)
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

export default function FiveMinuteCrimeDramaPage() {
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
  const [voiceStatus, setVoiceStatus] = useState<string>('ACT I • 3:14 AM')

  const edgeCastRef = useRef<Record<string, string>>(DEFAULT_VOICES)
  const isPlayingRef = useRef(false)
  const cameraModeRef = useRef<CameraMode>('director')
  const userDraggingCamRef = useRef(false)
  const camShakeRef = useRef(0)

  const lastSecRef = useRef(-1)
  const lastWordRef = useRef(-1)

  const actorStatesRef = useRef<Record<string, ActorRuntimeState>>({
    ricky: { ...INITIAL_ACTOR_STATES.ricky, queue: [] },
    miller: { ...INITIAL_ACTOR_STATES.miller, queue: [] },
    vance: { ...INITIAL_ACTOR_STATES.vance, queue: [] },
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
    timeline: buildLineTimeline(FIVE_MINUTE_DRAMA_SCRIPT[0].text),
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

  const toRenderItem = useCallback((beat: DramaBeat): EdgeRenderItem => {
    const speakerBp = CRIME_CAST[beat.speakerId] ?? CRIME_CAST.miller
    const voiceId = edgeCastRef.current[beat.speakerId] ?? DEFAULT_VOICES[beat.speakerId]
    const rate = beat.voiceOverride?.rate ?? speakerBp.voice.rate
    const pitchHz = beat.pitchHz ?? 0
    return { text: beat.text, voiceId, rate, pitchHz, audioUrl: beat.audioUrl }
  }, [])

  // Silently pre-warm Beat 1 on page open so clicking Action! starts immediately
  useEffect(() => {
    const first = FIVE_MINUTE_DRAMA_SCRIPT[0]
    if (!first) return
    const item = toRenderItem(first)
    void getEngine()
      .synthesize(item.text, item.voiceId, item.rate, item.pitchHz ?? 0)
      .catch(() => undefined)
  }, [getEngine, toRenderItem])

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
    stopAudio()
    isPlayingRef.current = false
    setIsPlaying(false)
    lastWordRef.current = -1
    lastSecRef.current = 0
    setActiveWordIdx(-1)
    setDisplaySec(0)
    resetStage()
  }, [resetStage, stopAudio])

  const testEdgeVoice = useCallback(
    async (actorId: string) => {
      stopAudio()
      const engine = getEngine()
      const voiceId = edgeCastRef.current[actorId] ?? DEFAULT_VOICES[actorId]
      const sample =
        actorId === 'miller'
          ? 'SIT DOWN, RICKY! STOP LYING TO MY FACE!'
          : actorId === 'ricky'
            ? 'Just promise me you will not hurt him... please.'
            : 'I am stepping into the hall. You have sixty seconds.'
      const fx: VocalFxMode =
        actorId === 'miller' ? 'yell' : actorId === 'ricky' ? 'cry' : 'normal'

      try {
        setVoiceStatus(`Testing ${CRIME_CAST[actorId].name}…`)
        const clip = await engine.synthesize(
          sample,
          voiceId,
          actorId === 'miller' ? 1.08 : 0.92,
          actorId === 'ricky' ? 8 : 0
        )
        setVoiceStatus('ACT I • 3:14 AM')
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
      if (idx >= FIVE_MINUTE_DRAMA_SCRIPT.length) {
        stopScene()
        return
      }

      const beat = FIVE_MINUTE_DRAMA_SCRIPT[idx]
      const speakerBp = CRIME_CAST[beat.speakerId] ?? CRIME_CAST.miller
      const voiceId = edgeCastRef.current[beat.speakerId] ?? DEFAULT_VOICES[beat.speakerId]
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
      playbackRef.current.beatStartedAt = performance.now()
      playbackRef.current.inPause = true
      setBeatIndex(idx)
      lastWordRef.current = 0
      setActiveWordIdx(0)

      const engine = getEngine()
      const ctx = engine.getAudioContext()
      ambienceRef.current.start(ctx, engine.getMasterOutputNode())
      ambienceRef.current.setTension(ctx, beat.tensionLevel ?? 0.5)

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

      const scheduleSlam = () => {
        if (beat.slamAtSec === undefined) return
        setTimeout(() => {
          if (playbackRef.current.sessionToken !== sessionToken) return
          engine.playBreathCue('tableSlam')
          camShakeRef.current = 1.0
        }, beat.slamAtSec * 1000)
      }

      try {
        let clip = engine.getMemoryCachedClip(beat.text, voiceId, rate, pitchHz, beat.audioUrl)
        if (!clip) {
          clip = beat.audioUrl
            ? await engine.loadAudioUrl(beat.audioUrl, beat.text)
            : await engine.synthesize(beat.text, voiceId, rate, pitchHz)
        }
        if (playbackRef.current.sessionToken !== sessionToken) return

        if (beat.preCue) {
          engine.playBreathCue(beat.preCue)
          const cueDelayMs =
            beat.preCue === 'sigh' ? 320 : beat.preCue === 'sob' ? 240 : 180
          await new Promise((r) => setTimeout(r, cueDelayMs))
          if (playbackRef.current.sessionToken !== sessionToken) return
        }

        setVoiceStatus(`${beat.actLabel} • ${beat.emotion.toUpperCase()}`)
        playbackRef.current.beatStartedAt = performance.now()
        playbackRef.current.timeline = clip.timeline
        playbackRef.current.clockMode = 'audio'
        playbackRef.current.inPause = false
        scheduleSlam()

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
      playbackRef.current.beatStartedAt = performance.now()
      playbackRef.current.timeline = fallbackTimeline
      playbackRef.current.clockMode = 'perf'
      playbackRef.current.lineStartedAt = performance.now()
      playbackRef.current.inPause = false
      scheduleSlam()

      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel()
        const utterance = new SpeechSynthesisUtterance(beat.text)
        utterance.rate = rate
        utterance.pitch = speakerBp.voice.pitch
        utterance.onend = () => advanceAfterPause()
        utterance.onerror = () =>
          setTimeout(advanceAfterPause, fallbackTimeline.totalDuration * 1000)
        window.speechSynthesis.speak(utterance)
      } else {
        setTimeout(advanceAfterPause, fallbackTimeline.totalDuration * 1000)
      }
    },
    [getEngine, stopScene]
  )

  const handleStart = useCallback(() => {
    stopScene()
    const engine = getEngine()
    engine.getAudioContext()

    const token = playbackRef.current.sessionToken + 1
    playbackRef.current.sessionToken = token

    playbackRef.current.sceneStartedAt = performance.now()
    isPlayingRef.current = true
    setIsPlaying(true)
    setCameraMode('director')

    // Start Beat 1 immediately with zero blocking overlay
    void playBeat(0, token)

    // Silently cache Beats 2-50 in the background while Act I plays
    const restBatch = FIVE_MINUTE_DRAMA_SCRIPT.slice(1).map(toRenderItem)
    setTimeout(() => {
      if (playbackRef.current.sessionToken !== token) return
      void engine
        .preRenderBatch(restBatch, undefined, () => playbackRef.current.sessionToken !== token)
        .catch(() => undefined)
    }, 350)
  }, [getEngine, playBeat, stopScene, toRenderItem])

  const handleJumpToBeat = useCallback(
    (targetIdx: number) => {
      const clamped = Math.max(0, Math.min(FIVE_MINUTE_DRAMA_SCRIPT.length - 1, targetIdx))
      stopAudio()
      const engine = getEngine()
      engine.getAudioContext()
      resetStage()

      for (let i = 0; i < clamped; i++) {
        const wpsMap = FIVE_MINUTE_DRAMA_SCRIPT[i].waypoints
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

      const lookahead = FIVE_MINUTE_DRAMA_SCRIPT.slice(clamped + 1, clamped + 10).map(toRenderItem)
      if (lookahead.length > 0) {
        void engine
          .preRenderBatch(lookahead, undefined, () => playbackRef.current.sessionToken !== token)
          .catch(() => undefined)
      }

      if (!isPlayingRef.current) {
        playbackRef.current.sceneStartedAt = performance.now()
        isPlayingRef.current = true
        setIsPlaying(true)
      }
      void playBeat(clamped, token)
    },
    [getEngine, playBeat, resetStage, stopAudio, toRenderItem]
  )

  useEffect(() => {
    const host = canvasHostRef.current
    if (!host) return

    const width = Math.max(320, host.clientWidth || window.innerWidth)
    const height = Math.max(320, host.clientHeight || window.innerHeight)

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x090d14)
    scene.fog = new THREE.FogExp2(0x090d14, 0.052)

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 40)
    camera.position.set(0.05, 1.38, 2.8)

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
    controls.target.set(0, 1.08, -0.4)
    controls.minDistance = 0.55
    controls.maxDistance = 5.4
    controls.addEventListener('start', () => {
      userDraggingCamRef.current = true
    })

    const perfs: Record<string, ActorPerformanceController> = {
      ricky: new ActorPerformanceController(),
      miller: new ActorPerformanceController(),
      vance: new ActorPerformanceController(),
    }

    const desiredCamPos = new THREE.Vector3(0.05, 1.38, 2.8)
    const desiredCamTarget = new THREE.Vector3(0, 1.08, -0.4)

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
      const activeBeat = FIVE_MINUTE_DRAMA_SCRIPT[pb.beatIdx] ?? FIVE_MINUTE_DRAMA_SCRIPT[0]
      const actionElapsed =
        isPlayingRef.current && !pb.inPause ? Math.max(0, (now - pb.beatStartedAt) / 1000) : 0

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

      const nextBeat = FIVE_MINUTE_DRAMA_SCRIPT[pb.beatIdx + 1]
      const speaker = activeBeat.speakerId

      ;(['ricky', 'miller', 'vance'] as const).forEach((id) => {
        const moveSpeed = stepActorLocomotion(id, dt)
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
        const rk = actorStatesRef.current.ricky
        const ml = actorStatesRef.current.miller
        const vn = actorStatesRef.current.vance
        const tensionZoom = (activeBeat.tensionLevel ?? 0.3) * 0.18

        const headY = (st: ActorRuntimeState, hScale: number) =>
          (st.posture === 'sitting' ? 1.14 : 1.54) * hScale

        if (mode === 'wide') {
          desiredCamPos.set(0.05, 1.4, 2.95)
          desiredCamTarget.set(0.05, 1.06, -0.4)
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
            desiredCamPos.set(0.05 + Math.sin(t * 0.2) * 0.12, 1.38, 2.8)
            desiredCamTarget.set(0, 1.08, -0.4)
          } else if (activeBeat.cameraHint === 'wide') {
            desiredCamPos.set(0.12, 1.42, 3.0)
            desiredCamTarget.set(0.1, 1.08, -0.35)
          } else if (activeBeat.cameraHint === 'twoShot') {
            desiredCamPos.set(0, 1.22, 1.88 - tensionZoom)
            desiredCamTarget.set(0, 1.08, -0.35)
          } else if (activeBeat.cameraHint === 'doorway') {
            desiredCamPos.set(0.85, 1.4, 2.35)
            desiredCamTarget.set(1.75, 1.15, -0.15)
          } else if (speaker === 'miller') {
            const extraClose = activeBeat.emotion === 'furious' ? 0.14 : 0
            desiredCamPos.set(
              ml.x - 0.86 + tensionZoom + extraClose,
              headY(ml, 1.03) + 0.05,
              ml.z + 1.02 - tensionZoom - extraClose
            )
            desiredCamTarget.set(ml.x - 0.06, headY(ml, 1.03) - 0.03, ml.z)
          } else if (speaker === 'ricky') {
            const cryingPush =
              activeBeat.emotion === 'crying' || activeBeat.emotion === 'whimpering' ? 0.16 : 0
            desiredCamPos.set(
              rk.x + 0.84 - tensionZoom - cryingPush,
              headY(rk, 0.99) + 0.04,
              rk.z + 0.98 - tensionZoom - cryingPush
            )
            desiredCamTarget.set(rk.x + 0.03, headY(rk, 0.99) - 0.04, rk.z)
          } else {
            desiredCamPos.set(vn.x - 0.2, headY(vn, 0.96) + 0.05, vn.z + 1.38 - tensionZoom)
            desiredCamTarget.set(vn.x, headY(vn, 0.96) - 0.02, vn.z)
          }
        }

        const camLerp = 1 - Math.exp(-2.8 * dt)
        camera.position.lerp(desiredCamPos, camLerp)
        controls.target.lerp(desiredCamTarget, camLerp)

        if (camShakeRef.current > 0.005) {
          const amp = camShakeRef.current * 0.045
          camera.position.x += (Math.random() - 0.5) * amp
          camera.position.y += (Math.random() - 0.5) * amp
          camShakeRef.current *= Math.exp(-10.5 * dt)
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
      voiceEngineRef.current = null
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

  const activeBeat = FIVE_MINUTE_DRAMA_SCRIPT[beatIndex] ?? FIVE_MINUTE_DRAMA_SCRIPT[0]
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

      {/* Top Dialogue HUD */}
      <div
        style={{
          position: 'fixed',
          top: '18px',
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 30,
          width: 'min(780px, 92vw)',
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
            gap: '8px',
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
            BEAT {beatIndex + 1}/{FIVE_MINUTE_DRAMA_SCRIPT.length} • {formatClock(displaySec)}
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
            bottom: '138px',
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

      {/* Bottom Scrubber, Camera Angles & Playback Controls */}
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
          width: 'min(700px, 94vw)',
        }}
      >
        <input
          type="range"
          min={0}
          max={FIVE_MINUTE_DRAMA_SCRIPT.length - 1}
          step={1}
          value={beatIndex}
          onChange={(e) => handleJumpToBeat(Number(e.target.value))}
          title="Scrub 5-minute episode beats"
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
              ['miller', 'Det. Miller'],
              ['ricky', 'Ricky'],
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
            onClick={handleStart}
            style={{
              backgroundColor: '#dc2626',
              color: '#f8fafc',
              fontWeight: 700,
              fontSize: '15px',
              padding: '11px 28px',
              borderRadius: '999px',
              border: 'none',
              cursor: 'pointer',
              boxShadow: '0 8px 24px rgba(220, 38, 38, 0.35)',
            }}
          >
            {isPlaying ? 'Restart (5m)' : 'Action! (5m)'}
          </button>

          <button
            type="button"
            onClick={() => handleJumpToBeat(beatIndex + 1)}
            disabled={beatIndex >= FIVE_MINUTE_DRAMA_SCRIPT.length - 1}
            style={{
              backgroundColor: 'rgba(15, 23, 42, 0.92)',
              color: beatIndex >= FIVE_MINUTE_DRAMA_SCRIPT.length - 1 ? '#475569' : '#f1f5f9',
              fontWeight: 600,
              fontSize: '13px',
              padding: '10px 16px',
              borderRadius: '999px',
              border: '1px solid rgba(255, 255, 255, 0.16)',
              cursor: beatIndex >= FIVE_MINUTE_DRAMA_SCRIPT.length - 1 ? 'not-allowed' : 'pointer',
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