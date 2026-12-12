import * as THREE from 'three'

export type AnimState =
  | 'idle_guard'
  | 'walk_natural'
  | 'power_jab'
  | 'jab_cross'
  | 'combo_123'
  | 'combo_body_head'
  | 'strafe_left'
  | 'strafe_right'
  | 'sprint_burst'
  | 'slip_hook'
  | 'check_hook'
  | 'overhand_right'
  | 'body_hook'
  | 'uppercut'
  | 'feint_step'
  | 'high_guard_block'
  | 'roll_under'
  | 'pull_back'
  | 'parry_deflect'
  | 'clinch_tie'
  | 'taunt_wave'
  | 'touch_gloves'
  | 'flex_biceps'
  | 'victory_pose'
  | 'roundhouse_kick'
  | 'front_kick'
  | 'low_sweep'
  | 'gut_punch'
  | 'ground_pound'
export interface BoxerArchetype {
  id: string
  name: string
  shoulderSpan: number
  torsoScale: number
  limbThickness: number
  upperArmLen: number
  forearmLen: number
  thighLen: number
  shinLen: number
  buildBody: (rig: BoxerRig) => void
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
  leftFist: THREE.Group
  rightClavicle: THREE.Group
  rightShoulder: THREE.Group
  rightElbow: THREE.Group
  rightWrist: THREE.Group
  rightFist: THREE.Group
  // Legs & Ground Contact Markers
  leftHip: THREE.Group
  leftKnee: THREE.Group
  leftAnkle: THREE.Group
  leftFoot: THREE.Group
  leftHeel: THREE.Object3D
  leftBall: THREE.Object3D
  leftToe: THREE.Object3D
  rightHip: THREE.Group
  rightKnee: THREE.Group
  rightAnkle: THREE.Group
  rightFoot: THREE.Group
  rightHeel: THREE.Object3D
  rightBall: THREE.Object3D
  rightToe: THREE.Object3D
  // Combat Hit Targets
  chinTarget: THREE.Object3D
  templeTarget: THREE.Object3D
  bodyTarget: THREE.Object3D
}