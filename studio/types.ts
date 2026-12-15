import * as THREE from 'three'

export type VisemeKey = 'sil' | 'AA' | 'EE' | 'OO' | 'BMP' | 'FV' | 'TH' | 'CH'

export type EmotionKey =
  | 'neutral'
  | 'warm'
  | 'amused'
  | 'earnest'
  | 'intrigued'
  | 'passionate'
  | 'moved'
  | 'angry'

export type HairStyle = 'shortCrop' | 'sidePart' | 'longWaves' | 'highBun' | 'messyKid'
export type OutfitStyle = 'blazer' | 'wrapBlouse' | 'turtleneck' | 'studioJacket' | 'hoodie'

export interface VisemePose {
  jawOpen: number
  lipOpen: number
  lipWidth: number
  lipRound: number
  upperLipLift: number
  lowerLipDrop: number
  lowerLipTuck: number
  lipPress: number
  tongueRaise: number
  smile: number
}

export interface ActorBlueprint {
  id: string
  name: string
  gender: 'male' | 'female'
  ageGroup?: 'adult' | 'child'
  heightScale: number
  buildScale?: {
    shoulders?: number
    torso?: number
    hips?: number
  }
  skin: {
    baseHex: string
    blushHex: string
    lipHex: number
    seed: number
  }
  eyes: {
    irisInner: string
    irisOuter: string
  }
  hair: {
    style: HairStyle
    colorHex: number
  }
  outfit: {
    style: OutfitStyle
    topHex: number
    innerHex: number
    bottomHex: number
    shoeHex: number
    metalHex: number
  }
  accessories?: {
    watch?: boolean
    necklace?: boolean
    earrings?: boolean
    glasses?: boolean
  }
  voice: {
    pitch: number
    rate: number
    preferredNames: string[]
  }
}

export interface ActorJoints {
  hips: THREE.Group
  spine: THREE.Group
  chest: THREE.Group
  neck: THREE.Group
  headPivot: THREE.Group
  jawPivot: THREE.Group
  leftShoulder: THREE.Group
  leftElbow: THREE.Group
  rightShoulder: THREE.Group
  rightElbow: THREE.Group
  leftHip: THREE.Group
  rightHip: THREE.Group
}

export interface ActingFrameInput {
  time: number
  dt: number
  pose: VisemePose
  isSpeaking: boolean
  isPreparingToSpeak: boolean
  emotion: EmotionKey
  speechEnergy: number
  blink: number
  lookX: number
  lookY: number
  partnerDirection: -1 | 0 | 1
  gazeBias?: number // -1 = look left, +1 = look right, 0 = straight ahead
  pitchBias?: number // positive = look down, negative = look up (e.g. child looking at adults)
}

export interface ActorRig {
  blueprint: ActorBlueprint
  root: THREE.Group
  joints: ActorJoints
  setPlacement: (x: number, y: number, z: number, yaw: number) => void
  updateActing: (input: ActingFrameInput) => void
  dispose: () => void
}

export interface ScriptBeat {
  speakerId: string
  emotion: EmotionKey
  text: string
  pauseAfter: number
  cameraHint?: 'wide' | 'speaker'
}