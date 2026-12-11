import { AnimState, BoxerArchetype } from './types'


export type FightingSpecialty =
  | 'HEADHUNTER'
  | 'KICKBOXER'
  | 'LEG_REAPER'
  | 'GROUND_EXECUTIONER'
  | 'HEAVY_BRAWLER'
  | 'COUNTER_ASSASSIN'

export interface BotDNA {
  id: string
  name: string
  specialty: FightingSpecialty
  mass: number
  maxHp: number
  aggression: number // 0.5..1.0
  mercy: number // 0 = always ground-and-pound downed foes
  /** Every bot can use all moves; these weights control preference */
  moveWeights: Partial<Record<AnimState, number>>
  archetype: BoxerArchetype
}

const PREFIXES = [
  'COBALT', 'CRIMSON', 'APEX', 'VORTEX', 'REAPER', 'TITAN', 'VIPER', 'KRAKEN',
  'IRON', 'PHANTOM', 'RAZOR', 'ONYX', 'SOLAR', 'VENOM', 'STRIKER', 'HAVOC',
  'ANVIL', 'SHOGUN', 'DRAKE', 'SPECTRE',
]

const SPECIALTIES: FightingSpecialty[] = [
  'HEADHUNTER',
  'KICKBOXER',
  'LEG_REAPER',
  'GROUND_EXECUTIONER',
  'HEAVY_BRAWLER',
  'COUNTER_ASSASSIN',
]

const ARMOR_PALETTES = [
  { armor: 0x3d70a6, sec: 0xdbe4ee, glow: 0x7dd3fc }, // Steel Blue
  { armor: 0x8f2424, sec: 0x5c1919, glow: 0xf97316 }, // Crimson
  { armor: 0x27272a, sec: 0xd97706, glow: 0xfacc15 }, // Obsidian Gold
  { armor: 0x166534, sec: 0x86efac, glow: 0x4ade80 }, // Tactical Jade
  { armor: 0x581c87, sec: 0xc084fc, glow: 0xe879f9 }, // Cyber Violet
  { armor: 0x475569, sec: 0xf8fafc, glow: 0xef4444 }, // Gunmetal Red
  { armor: 0x9a3412, sec: 0xfdba74, glow: 0x38bdf8 }, // Rust Orange
  { armor: 0x0f766e, sec: 0x99f6e4, glow: 0x2dd4bf }, // Teal Carbon
]

function buildWeights(spec: FightingSpecialty, rand: () => number): Partial<Record<AnimState, number>> {
  // Base access to EVERY brutal move
  const w: Partial<Record<AnimState, number>> = {
    power_jab: 1.5,
    jab_cross: 2.0,
    combo_123: 1.8,
    combo_body_head: 1.6,
    overhand_right: 1.8,
    uppercut: 1.8,
    body_hook: 1.8,
    slip_hook: 1.4,
    check_hook: 1.4,
    // New brutal moves (we will add these to types.ts & animations.ts next)
    ...({
      roundhouse_kick: 1.8,
      low_sweep: 1.4,
      gut_punch: 1.6,
    } as Partial<Record<AnimState, number>>),
  }

  // Amplify specialty lethality
  if (spec === 'KICKBOXER') {
    ;(w as Record<string, number>).roundhouse_kick = 5.5
    ;(w as Record<string, number>).low_sweep = 3.2
  } else if (spec === 'LEG_REAPER') {
    ;(w as Record<string, number>).low_sweep = 6.0
    ;(w as Record<string, number>).roundhouse_kick = 3.5
  } else if (spec === 'HEAVY_BRAWLER') {
    w.overhand_right = 5.2
    w.uppercut = 4.5
    ;(w as Record<string, number>).gut_punch = 4.2
  } else if (spec === 'HEADHUNTER') {
    w.combo_123 = 4.8
    w.jab_cross = 4.2
    w.uppercut = 4.0
  } else if (spec === 'COUNTER_ASSASSIN') {
    w.slip_hook = 4.8
    w.check_hook = 4.5
    w.uppercut = 3.8
  } else if (spec === 'GROUND_EXECUTIONER') {
    ;(w as Record<string, number>).low_sweep = 4.5
    ;(w as Record<string, number>).gut_punch = 4.5
    w.overhand_right = 4.0
  }

  // Slight per-bot jitter so no two bots fight identically
  for (const k of Object.keys(w) as AnimState[]) {
    w[k] = (w[k] ?? 1) * (0.85 + rand() * 0.35)
  }
  return w
}

export function generateBotRoster(count = 100): BotDNA[] {
  const roster: BotDNA[] = []
  let seed = 42069
  const rand = () => {
    seed = (seed * 16807) % 2147483647
    return (seed - 1) / 2147483646
  }

  for (let i = 0; i < count; i++) {
    const prefix = PREFIXES[i % PREFIXES.length]
    const num = String(i + 1).padStart(2, '0')
    const id = `bot_${num}`
    const specialty = SPECIALTIES[i % SPECIALTIES.length]
    const pal = ARMOR_PALETTES[i % ARMOR_PALETTES.length]

    const isHeavy = specialty === 'HEAVY_BRAWLER' || specialty === 'GROUND_EXECUTIONER'
    const torsoScale = (isHeavy ? 1.06 : 0.96) + rand() * 0.1
    const limbThickness = (isHeavy ? 1.06 : 0.96) + rand() * 0.1

    const archetype: BoxerArchetype = {
      id,
      name: `${prefix}-${num} [${specialty.replace('_', ' ')}]`,
      shoulderSpan: 0.255 * torsoScale,
      torsoScale,
      limbThickness,
      upperArmLen: 0.27 + (isHeavy ? 0.015 : 0),
      forearmLen: 0.26 + (isHeavy ? 0.015 : 0),
      thighLen: 0.41,
      shinLen: 0.42,
      buildBody(rig) {
     
      },
    }

    roster.push({
      id,
      name: archetype.name,
      specialty,
      mass: isHeavy ? 1.3 : 1.0 + rand() * 0.15,
      maxHp: isHeavy ? 130 : 105 + Math.floor(rand() * 15),
      aggression: 0.65 + rand() * 0.35,
      mercy: specialty === 'GROUND_EXECUTIONER' ? 0.0 : rand() * 0.25, // Almost zero mercy
      moveWeights: buildWeights(specialty, rand),
      archetype,
    })
  }

  return roster
}

export const BOT_ROSTER: BotDNA[] = generateBotRoster(100)