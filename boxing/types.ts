import * as THREE from 'three'

export type AnimState =
  | 'idle_guard'
  | 'walk_natural'
  | 'power_jab'
  | 'jab_cross'
  | 'strafe_left'
  | 'strafe_right'
  | 'sprint_burst'
  | 'slip_hook'

export interface BoxerArchetype {
  id: string
  name: string
  skinHex: number
  trunksHex: number
  trimHex: number
  gloveHex: number
  bootHex: number
  hairStyle: 'fade' | 'cornrows' | 'bald'
  shoulderSpan: number
  torsoScale: number
  limbThickness: number
  upperArmLen: number
  forearmLen: number
  thighLen: number
  shinLen: number
}

export interface BoxerRig {
  root: THREE.Group
  archetype: BoxerArchetype
  hips: THREE.Group
  lowerSpine: THREE.Group
  chest: THREE.Group
  neck: THREE.Group
  headTop: THREE.Object3D
  // Arms
  leftClavicle: THREE.Group
  leftShoulder: THREE.Group
  leftElbow: THREE.Group
  leftWrist: THREE.Group
  leftFist: THREE.Object3D
  rightClavicle: THREE.Group
  rightShoulder: THREE.Group
  rightElbow: THREE.Group
  rightWrist: THREE.Group
  rightFist: THREE.Object3D
  // Legs & Ground Contact Markers
  leftHip: THREE.Group
  leftKnee: THREE.Group
  leftAnkle: THREE.Group
  leftFoot: THREE.Group // Alias to leftAnkle for 90s arena compatibility
  leftHeel: THREE.Object3D
  leftBall: THREE.Object3D
  leftToe: THREE.Object3D
  rightHip: THREE.Group
  rightKnee: THREE.Group
  rightAnkle: THREE.Group
  rightFoot: THREE.Group // Alias to rightAnkle for 90s arena compatibility
  rightHeel: THREE.Object3D
  rightBall: THREE.Object3D
  rightToe: THREE.Object3D
  // Combat Hit Targets (for 2-fighter arena IK)
  chinTarget: THREE.Object3D
  templeTarget: THREE.Object3D
  bodyTarget: THREE.Object3D
}