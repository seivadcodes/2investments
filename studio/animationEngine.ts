import * as THREE from 'three'
import { ActorBlueprint, VisemeKey, VisemePose } from './types'

export const VISEME_POSES: Record<VisemeKey, VisemePose> = {
  sil: {
    jawOpen: 0.0,
    lipOpen: 0.0,
    lipWidth: 0.0,
    lipRound: 0.0,
    upperLipLift: 0.0,
    lowerLipDrop: 0.0,
    lowerLipTuck: 0.0,
    lipPress: 0.08,
    tongueRaise: 0.0,
    smile: 0.08,
  },
  AA: {
    jawOpen: 0.86,
    lipOpen: 0.9,
    lipWidth: 0.16,
    lipRound: 0.0,
    upperLipLift: 0.34,
    lowerLipDrop: 0.44,
    lowerLipTuck: 0.0,
    lipPress: 0.0,
    tongueRaise: 0.1,
    smile: 0.16,
  },
  EE: {
    jawOpen: 0.25,
    lipOpen: 0.42,
    lipWidth: 0.88,
    lipRound: 0.0,
    upperLipLift: 0.4,
    lowerLipDrop: 0.22,
    lowerLipTuck: 0.0,
    lipPress: 0.0,
    tongueRaise: 0.26,
    smile: 0.72,
  },
  OO: {
    jawOpen: 0.36,
    lipOpen: 0.54,
    lipWidth: -0.82,
    lipRound: 0.96,
    upperLipLift: 0.14,
    lowerLipDrop: 0.14,
    lowerLipTuck: 0.0,
    lipPress: 0.0,
    tongueRaise: 0.0,
    smile: 0.0,
  },
  BMP: {
    jawOpen: 0.0,
    lipOpen: 0.0,
    lipWidth: -0.08,
    lipRound: 0.15,
    upperLipLift: -0.1,
    lowerLipDrop: -0.1,
    lowerLipTuck: 0.22,
    lipPress: 0.95,
    tongueRaise: 0.0,
    smile: 0.0,
  },
  FV: {
    jawOpen: 0.14,
    lipOpen: 0.22,
    lipWidth: 0.2,
    lipRound: 0.0,
    upperLipLift: 0.34,
    lowerLipDrop: 0.0,
    lowerLipTuck: 0.94,
    lipPress: 0.15,
    tongueRaise: 0.0,
    smile: 0.1,
  },
  TH: {
    jawOpen: 0.24,
    lipOpen: 0.44,
    lipWidth: 0.28,
    lipRound: 0.0,
    upperLipLift: 0.24,
    lowerLipDrop: 0.18,
    lowerLipTuck: 0.0,
    lipPress: 0.0,
    tongueRaise: 0.92,
    smile: 0.16,
  },
  CH: {
    jawOpen: 0.28,
    lipOpen: 0.48,
    lipWidth: -0.36,
    lipRound: 0.66,
    upperLipLift: 0.26,
    lowerLipDrop: 0.18,
    lowerLipTuck: 0.0,
    lipPress: 0.0,
    tongueRaise: 0.36,
    smile: 0.0,
  },
}

interface PhonemeToken {
  v: VisemeKey
  weight: number
  isVowel: boolean
}

export function analyzeWordPhonemes(rawWord: string): PhonemeToken[] {
  const w = rawWord.toLowerCase().replace(/[^a-z]/g, '')
  if (!w) return [{ v: 'sil', weight: 1, isVowel: false }]

  const clean =
    w.length > 3 && w.endsWith('e') && !w.endsWith('ee') && !w.endsWith('le')
      ? w.slice(0, -1)
      : w

  const tokens: PhonemeToken[] = []
  let i = 0

  const push = (v: VisemeKey, weight: number, isVowel: boolean) => {
    const prev = tokens[tokens.length - 1]
    if (prev && prev.v === v) {
      prev.weight += weight * 0.65
      prev.isVowel = prev.isVowel || isVowel
    } else {
      tokens.push({ v, weight, isVowel })
    }
  }

  while (i < clean.length) {
    const tri = clean.slice(i, i + 3)
    const pair = clean.slice(i, i + 2)
    const ch = clean[i]

    if (tri === 'igh' || tri === 'eye') {
      push('AA', 1.3, true)
      push('EE', 1.1, true)
      i += 3
    } else if (pair === 'th') {
      push('TH', 0.85, false)
      i += 2
    } else if (pair === 'sh' || pair === 'ch' || pair === 'zh' || pair === 'qu') {
      push('CH', 0.85, false)
      i += 2
    } else if (pair === 'ph') {
      push('FV', 0.85, false)
      i += 2
    } else if (pair === 'oo' || pair === 'ou' || pair === 'ow') {
      if (pair === 'ow' || pair === 'ou') push('AA', 1.0, true)
      push('OO', 1.45, true)
      i += 2
    } else if (pair === 'ee' || pair === 'ea' || pair === 'ie' || pair === 'ey') {
      push('EE', 1.5, true)
      i += 2
    } else if (pair === 'ai' || pair === 'ay') {
      push('AA', 1.1, true)
      push('EE', 1.1, true)
      i += 2
    } else if (pair === 'oi' || pair === 'oy') {
      push('OO', 1.1, true)
      push('EE', 1.1, true)
      i += 2
    } else if (pair === 'au' || pair === 'aw') {
      push('AA', 1.5, true)
      i += 2
    } else {
      if (ch === 'a') push('AA', 1.4, true)
      else if (ch === 'e' || ch === 'i' || ch === 'y') push('EE', 1.3, true)
      else if (ch === 'o' || ch === 'u') push('OO', 1.4, true)
      else if (ch === 'b' || ch === 'm' || ch === 'p') push('BMP', 0.8, false)
      else if (ch === 'f' || ch === 'v') push('FV', 0.8, false)
      else if (ch === 'w') push('OO', 0.85, false)
      else if (ch === 't' || ch === 'd' || ch === 'n' || ch === 'l') push('TH', 0.72, false)
      else if (ch === 'c' || ch === 's' || ch === 'z' || ch === 'j' || ch === 'r')
        push('CH', 0.74, false)
      else if (ch === 'h' || ch === 'k' || ch === 'g' || ch === 'q') push('AA', 0.66, false)
      i += 1
    }
  }

  if (/[.!?]$/.test(rawWord)) {
    push('sil', 0.6, false)
  }

  return tokens.length > 0 ? tokens : [{ v: 'AA', weight: 1.2, isVowel: true }]
}

export interface TimelineEvent {
  start: number
  end: number
  viseme: VisemeKey
  wordIdx: number
  isStressedVowel: boolean
}

export interface BuiltLineTimeline {
  words: string[]
  wordStartTimes: number[]
  events: TimelineEvent[]
  totalDuration: number
}

export function buildLineTimeline(text: string): BuiltLineTimeline {
  const words = text.split(/\s+/).filter(Boolean)
  const events: TimelineEvent[] = []
  const wordStartTimes: number[] = []
  let cursor = 0.03

  words.forEach((word, wordIdx) => {
    wordStartTimes.push(cursor)
    const tokens = analyzeWordPhonemes(word)
    const totalWeight = tokens.reduce((acc, t) => acc + t.weight, 0)
    const wordDur = THREE.MathUtils.clamp(0.15 + totalWeight * 0.085, 0.21, 0.64)

    for (const tok of tokens) {
      const segDur = (tok.weight / totalWeight) * wordDur
      events.push({
        start: cursor,
        end: cursor + segDur,
        viseme: tok.v,
        wordIdx,
        isStressedVowel: tok.isVowel && tok.weight >= 1.28,
      })
      cursor += segDur
    }

    if (word.endsWith(',') || word.includes('—')) {
      events.push({
        start: cursor,
        end: cursor + 0.16,
        viseme: 'sil',
        wordIdx,
        isStressedVowel: false,
      })
      cursor += 0.16
    } else if (word.endsWith('.') || word.endsWith('?') || word.endsWith('!')) {
      events.push({
        start: cursor,
        end: cursor + 0.2,
        viseme: 'sil',
        wordIdx,
        isStressedVowel: false,
      })
      cursor += 0.2
    } else {
      cursor += 0.025
    }
  })

  return {
    words,
    wordStartTimes,
    events,
    totalDuration: cursor + 0.1,
  }
}

export function sampleTimelinePose(
  timeline: BuiltLineTimeline,
  lineElapsed: number
): { targetPose: VisemePose; wordIdx: number; energy: number } {
  const evs = timeline.events
  if (evs.length === 0) {
    return { targetPose: VISEME_POSES.sil, wordIdx: -1, energy: 0 }
  }

  let currentEv = evs[0]
  for (let i = 0; i < evs.length; i++) {
    if (lineElapsed >= evs[i].start) {
      currentEv = evs[i]
    } else {
      break
    }
  }

  const dur = Math.max(0.01, currentEv.end - currentEv.start)
  const u = THREE.MathUtils.clamp((lineElapsed - currentEv.start) / dur, 0, 1)
  const env =
    currentEv.viseme === 'sil'
      ? 1
      : currentEv.viseme === 'BMP'
        ? 1.0
        : 0.72 + 0.34 * Math.sin(u * Math.PI)

  const base = VISEME_POSES[currentEv.viseme]
  const targetPose: VisemePose = {
    jawOpen: base.jawOpen * env,
    lipOpen: base.lipOpen * env,
    lipWidth: base.lipWidth * env,
    lipRound: base.lipRound * env,
    upperLipLift: base.upperLipLift * env,
    lowerLipDrop: base.lowerLipDrop * env,
    lowerLipTuck: base.lowerLipTuck * env,
    lipPress: base.lipPress * env,
    tongueRaise: base.tongueRaise * env,
    smile: base.smile * env,
  }

  const energy =
    currentEv.viseme === 'sil' ? 0.15 : currentEv.isStressedVowel ? 1.0 : 0.65

  return {
    targetPose,
    wordIdx: currentEv.wordIdx,
    energy,
  }
}

export class ActorPerformanceController {
  public currentPose: VisemePose = { ...VISEME_POSES.sil }
  private nextBlink = 1.5 + Math.random() * 1.2
  private blinkT = 0
  private lookX = 0
  private lookY = 0
  private nextGazeShift = 1.2 + Math.random()

  public step(
    t: number,
    dt: number,
    targetPose: VisemePose
  ): { pose: VisemePose; blink: number; lookX: number; lookY: number } {
    const speed = 1 - Math.exp(-32 * dt)
    ;(Object.keys(this.currentPose) as (keyof VisemePose)[]).forEach((key) => {
      this.currentPose[key] = THREE.MathUtils.lerp(this.currentPose[key], targetPose[key], speed)
    })

    let blink = 0
    if (t >= this.nextBlink && this.blinkT === 0) {
      this.blinkT = 0.001
      this.nextBlink = t + 2.1 + Math.random() * 2.6
    }
    if (this.blinkT > 0) {
      this.blinkT += dt * 7.8
      blink = Math.sin(Math.min(1, this.blinkT) * Math.PI)
      if (this.blinkT >= 1) this.blinkT = 0
    }

    if (t >= this.nextGazeShift) {
      this.lookX = (Math.random() - 0.5) * 0.032
      this.lookY = (Math.random() - 0.5) * 0.024
      this.nextGazeShift = t + 1.1 + Math.random() * 2.0
    }

    return {
      pose: this.currentPose,
      blink,
      lookX: this.lookX,
      lookY: this.lookY,
    }
  }
}

export function pickVoiceForBlueprint(bp: ActorBlueprint): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null
  const voices = window.speechSynthesis.getVoices()
  const enVoices = voices.filter((v) => /^en/i.test(v.lang))
  const pool = enVoices.length > 0 ? enVoices : voices
  if (pool.length === 0) return null

  const pattern = new RegExp(`(${bp.voice.preferredNames.join('|')})`, 'i')
  return (
    pool.find((v) => pattern.test(v.name)) ??
    pool[bp.gender === 'female' ? Math.min(1, pool.length - 1) : 0]
  )
}

export function autoCastVoices(
  blueprints: ActorBlueprint[],
  availableVoices: SpeechSynthesisVoice[]
): Record<string, string> {
  const enVoices = availableVoices.filter((v) => /^en/i.test(v.lang))
  const pool = enVoices.length > 0 ? enVoices : availableVoices
  const usedNames = new Set<string>()
  const result: Record<string, string> = {}

  const scoreVoice = (voice: SpeechSynthesisVoice, bp: ActorBlueprint): number => {
    const name = voice.name.toLowerCase()
    let score = 0

    if (name.includes('natural')) score += 60
    if (name.includes('online')) score += 35
    if (name.includes('neural')) score += 45
    if (name.includes('google')) score += 30

    if (
      name.includes('microsoft david') ||
      name.includes('microsoft zira') ||
      name.includes('microsoft mark')
    ) {
      score -= 15
    }

    const femaleHints =
      /(female|woman|sonia|libby|aria|jenny|ava|emma|michelle|samantha|victoria|karen|moira|tessa|zira|clara|maisie|natasha)/i
    const maleHints =
      /(male|man|andrew|brian|guy|ryan|christopher|eric|steffan|daniel|alex|david|mark|matthew|james|william|liam)/i

    if (bp.gender === 'female') {
      if (femaleHints.test(name)) score += 40
      if (maleHints.test(name) && !femaleHints.test(name)) score -= 50
    } else {
      if (maleHints.test(name) && !femaleHints.test(name)) score += 40
      if (femaleHints.test(name)) score -= 50
    }

    bp.voice.preferredNames.forEach((pref, idx) => {
      if (name.includes(pref.toLowerCase())) {
        score += 35 - idx * 2
      }
    })

    if (usedNames.has(voice.name)) {
      score -= 45
    }

    return score
  }

  for (const bp of blueprints) {
    if (pool.length === 0) continue
    let bestVoice = pool[0]
    let bestScore = -Infinity
    for (const v of pool) {
      const s = scoreVoice(v, bp)
      if (s > bestScore) {
        bestScore = s
        bestVoice = v
      }
    }
    result[bp.id] = bestVoice.name
    usedNames.add(bestVoice.name)
  }

  return result
}