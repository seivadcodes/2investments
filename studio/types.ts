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
  | 'furious'
  | 'shocked'
  | 'guilty'
  | 'whimpering'
  | 'crying'
  | 'deadpan'

export type PostureKey = 'standing' | 'sitting'

export type ActionKey =
  | 'idle'
  | 'talkingCalm'
  | 'talkingEmphatic'
  | 'wagFinger'
  | 'pointTo'
  | 'crossedArms'
  | 'sipTea'
  | 'rubTemples'
  | 'shrug'
  | 'leanIn'
  | 'handsUp'
  | 'slamTable'
  | 'flinch'
  | 'breakDown'

export type VocalFxMode = 'normal' | 'yell' | 'whimper' | 'cry'

export type HairStyle = 'shortCrop' | 'sidePart' | 'longWaves' | 'highBun' | 'messyKid' | 'headwrap'
export type OutfitStyle =
  | 'blazer'
  | 'wrapBlouse'
  | 'turtleneck'
  | 'studioJacket'
  | 'hoodie'
  | 'auntieSuit'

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
    teaCup?: boolean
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
  leftWrist: THREE.Group
  rightShoulder: THREE.Group
  rightElbow: THREE.Group
  rightWrist: THREE.Group
  leftHip: THREE.Group
  leftKnee: THREE.Group
  rightHip: THREE.Group
  rightKnee: THREE.Group
}

export interface ActingFrameInput {
  time: number
  dt: number
  pose: VisemePose
  isSpeaking: boolean
  isPreparingToSpeak: boolean
  posture: PostureKey
  emotion: EmotionKey
  action?: ActionKey
  actionElapsed?: number
  moveSpeed?: number
  speechEnergy: number
  blink: number
  lookX: number
  lookY: number
  gazeYaw?: number
  gazePitch?: number
}

export interface ActorRig {
  blueprint: ActorBlueprint
  root: THREE.Group
  joints: ActorJoints
  setPlacement: (x: number, y: number, z: number, yaw: number) => void
  setVisible: (visible: boolean) => void
  updateActing: (input: ActingFrameInput) => void
  dispose: () => void
}

export interface BlockingWaypoint {
  x: number
  z: number
  yaw?: number
  posture?: PostureKey
  speed?: number
  hideOnArrive?: boolean
}

export interface ScriptBeat {
  speakerId: string
  emotion: EmotionKey
  text: string
  pauseAfter: number
  audioUrl?: string
  cameraHint?: 'wide' | 'speaker' | 'doorway' | 'twoShot'
  actions?: Record<string, ActionKey>
  listenerEmotions?: Record<string, EmotionKey>
  gazeTargets?: Record<string, string>
  waypoints?: Record<string, BlockingWaypoint[]>
  voiceOverride?: {
    pitch?: number
    rate?: number
  }
}