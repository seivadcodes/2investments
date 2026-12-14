import { LeagueTier, Participant } from './characters'
import { SerializedTournamentState } from './sandboxStorage'

export type TournamentFormat =
  | 'world_premier_64'
  | 'continental_qualifiers_32'
  | 'junior_stage_32'
  | 'gauntlet_100'
  | 'bracket_64'
  | 'survival_100'
  | 'bracket_16'
  | 'bracket_8'
  | 'bracket_4'

export interface ScheduledBout {
  boutNumber: number
  roundLabel: string
  fighterA: Participant
  fighterB: Participant
  isFinal: boolean
  isChampionshipComplete: boolean
  champion: Participant | null
}

export interface FighterRecord {
  id: string
  name: string
  codeName: string
  countryCode: string
  countryName: string
  flagUrl: string
  tier: LeagueTier
  specialty: string
  wins: number
  losses: number
  lossStreak: number
  kos: number
  streak: number
  eliminated: boolean
}

export interface CountryStanding {
  countryCode: string
  countryName: string
  flagUrl: string
  wins: number
  losses: number
  kos: number
  premierCount: number
  totalFighters: number
}

export interface BracketSlot {
  id: string
  side: 'left' | 'right' | 'final'
  roundLabel: string
  fighterA: Participant
  fighterB: Participant
  winnerId: string | null
  loserId: string | null
  isActive: boolean
}

export interface TournamentStateSnapshot {
  format: TournamentFormat
  formatLabel: string
  boutNumber: number
  roundLabel: string
  remainingCount: number
  upNextText: string
  championName: string | null
  lastTierEvent: string | null
  records: Record<string, FighterRecord>
  standings: FighterRecord[]
  countryStandings: CountryStanding[]
  bracketSlots: BracketSlot[]
  history: {
    boutNumber: number
    roundLabel: string
    winnerName: string
    loserName: string
    durationSec: number
  }[]
}

const FORMAT_LABELS: Record<TournamentFormat, string> = {
  world_premier_64: 'WRC Premier World Stage (64)',
  continental_qualifiers_32: 'WRC Continental Qualifiers (32)',
  junior_stage_32: 'WRC Junior / Challenger Stage (32)',
  gauntlet_100: 'WRC 100-Nation Iron Gauntlet',
  bracket_64: 'WRC 64-Bot World Bracket',
  survival_100: 'WRC 100-Bot Survival Bracket',
  bracket_16: 'WRC Sweet 16',
  bracket_8: 'WRC Quarterfinal Clash',
  bracket_4: 'WRC Final Four',
}

function getKnockoutRoundLabel(entrantsInRound: number): string {
  if (entrantsInRound <= 2) return 'WRC GRAND FINAL'
  if (entrantsInRound <= 4) return 'SEMIFINALS'
  if (entrantsInRound <= 8) return 'QUARTERFINALS'
  if (entrantsInRound <= 16) return 'ROUND OF 16'
  if (entrantsInRound <= 32) return 'ROUND OF 32'
  if (entrantsInRound <= 64) return 'ROUND OF 64'
  return `STAGE OF ${entrantsInRound}`
}

function promoteTier(tier: LeagueTier): LeagueTier {
  if (tier === 'junior') return 'qualifier'
  if (tier === 'qualifier') return 'premier'
  return 'premier'
}

function relegateTier(tier: LeagueTier): LeagueTier {
  if (tier === 'premier') return 'qualifier'
  if (tier === 'qualifier') return 'junior'
  return 'junior'
}

function nearestPowerOfTwoFloor(n: number): number {
  let p = 2
  while (p * 2 <= n) p *= 2
  return p
}

function pickDiverseEntrants(
  pool: Participant[],
  count: number,
  tierFilter?: LeagueTier,
  pinned?: [Participant, Participant] | null
): Participant[] {
  const filtered = tierFilter ? pool.filter((p) => p.tier === tierFilter) : pool
  const source = filtered.length >= 2 ? filtered : pool

  const pinnedIds = new Set<string>()
  const picked: Participant[] = []

  if (pinned) {
    for (const p of pinned) {
      if (!pinnedIds.has(p.id)) {
        pinnedIds.add(p.id)
        picked.push(p)
      }
    }
  }

  const byCountry = new Map<string, Participant[]>()
  for (const p of source) {
    if (pinnedIds.has(p.id)) continue
    const list = byCountry.get(p.countryCode) ?? []
    list.push(p)
    byCountry.set(p.countryCode, list)
  }

  let depth = 0
  while (picked.length < count) {
    let addedInPass = false
    for (const list of byCountry.values()) {
      if (depth < list.length) {
        picked.push(list[depth])
        addedInPass = true
        if (picked.length >= count) break
      }
    }
    if (!addedInPass) break
    depth++
  }

  return picked
}

function pairAvoidingSameCountry(entrants: Participant[]): [Participant, Participant][] {
  const pool = [...entrants]
  const pairs: [Participant, Participant][] = []

  while (pool.length >= 2) {
    const a = pool.shift()!
    let oppIdx = pool.findIndex((candidate) => candidate.countryCode !== a.countryCode)
    if (oppIdx === -1) oppIdx = 0
    const [b] = pool.splice(oppIdx, 1)
    pairs.push([a, b])
  }

  return pairs
}

export class TournamentEngine {
  private format: TournamentFormat
  private fullRoster: Participant[]
  private allowedCountries: string[] = []
  private activeRoster: Participant[] = []
  private records = new Map<string, FighterRecord>()
  private history: TournamentStateSnapshot['history'] = []
  private pinnedMatchup: [Participant, Participant] | null = null

  private queue: {
    id: string
    side: 'left' | 'right' | 'final'
    roundLabel: string
    a: Participant
    b: Participant
    isFinal: boolean
  }[] = []
  private roundSlots: BracketSlot[] = []
  private nextRoundWinners: Participant[] = []
  private activeSlotId: string | null = null

  private gauntletChampionOnMat: Participant | null = null
  private gauntletChallengerIndex = 0
  private gauntletFinished = false

  private boutNumber = 0
  private activeBout: ScheduledBout | null = null
  private champion: Participant | null = null
  private lastTierEvent: string | null = null

  constructor(format: TournamentFormat, roster: Participant[]) {
    this.format = format
    this.fullRoster = roster
    this.reset(format, roster)
  }

  public reset(
    format: TournamentFormat = this.format,
    roster: Participant[] = this.fullRoster,
    pinnedPair?: [Participant, Participant] | null,
    allowedCountries: string[] = []
  ) {
    this.format = format
    this.fullRoster = roster
    this.pinnedMatchup = pinnedPair ?? null
    this.allowedCountries = allowedCountries.map((c) => c.toUpperCase())
    this.records.clear()
    this.history = []
    this.queue = []
    this.roundSlots = []
    this.nextRoundWinners = []
    this.activeSlotId = null
    this.boutNumber = 0
    this.champion = null
    this.activeBout = null
    this.lastTierEvent = null
    this.gauntletChampionOnMat = null
    this.gauntletChallengerIndex = 0
    this.gauntletFinished = false

    // Filter pool by selected teams/countries when specified
    const allowedSet = new Set(this.allowedCountries)
    const countryFilteredPool =
      allowedSet.size > 0
        ? this.fullRoster.filter((p) => allowedSet.has(p.countryCode.toUpperCase()))
        : this.fullRoster
    const effectivePool =
      countryFilteredPool.length >= 2 ? countryFilteredPool : this.fullRoster

    let targetCount = 4
    let tierFilter: LeagueTier | undefined = undefined

    if (this.format === 'world_premier_64') {
      targetCount = 64
      tierFilter = allowedSet.size === 0 ? 'premier' : undefined
    } else if (this.format === 'continental_qualifiers_32') {
      targetCount = 32
      tierFilter = allowedSet.size === 0 ? 'qualifier' : undefined
    } else if (this.format === 'junior_stage_32') {
      targetCount = 32
      tierFilter = allowedSet.size === 0 ? 'junior' : undefined
    } else if (this.format === 'gauntlet_100' || this.format === 'survival_100') {
      targetCount = 100
    } else if (this.format === 'bracket_64') {
      targetCount = 64
    } else if (this.format === 'bracket_16') {
      targetCount = 16
    } else if (this.format === 'bracket_8') {
      targetCount = 8
    } else {
      targetCount = 4
    }

    // Clamp to available pool size (and clean power-of-2 for knockout brackets)
    if (allowedSet.size > 0 && effectivePool.length < targetCount) {
      if (this.format === 'gauntlet_100') {
        targetCount = effectivePool.length
      } else {
        targetCount = Math.max(2, nearestPowerOfTwoFloor(effectivePool.length))
      }
    }

    this.activeRoster = pickDiverseEntrants(
      effectivePool,
      targetCount,
      tierFilter,
      this.pinnedMatchup
    )

    for (const p of this.activeRoster) {
      this.records.set(p.id, {
        id: p.id,
        name: p.name,
        codeName: p.archetype.name,
        countryCode: p.countryCode,
        countryName: p.countryName,
        flagUrl: p.flagUrl,
        tier: p.tier,
        specialty: p.specialty.replace(/_/g, ' '),
        wins: 0,
        losses: 0,
        lossStreak: 0,
        kos: 0,
        streak: 0,
        eliminated: false,
      })
    }

    if (this.format === 'gauntlet_100') {
      if (this.pinnedMatchup) {
        const [pinA, pinB] = this.pinnedMatchup
        const rest = this.activeRoster.filter((p) => p.id !== pinA.id && p.id !== pinB.id)
        this.activeRoster = [pinA, pinB, ...rest]
      }
      this.gauntletChampionOnMat = this.activeRoster[0] ?? null
      this.gauntletChallengerIndex = 1
      this.buildGauntletPreviewSlots()
    } else if (this.format === 'survival_100' && this.activeRoster.length > 72) {
      const playInCount = Math.min(72, this.activeRoster.length)
      const playInEntrants = this.activeRoster.slice(0, playInCount)
      const byeEntrants = this.activeRoster.slice(playInCount)
      this.nextRoundWinners = [...byeEntrants]
      this.seedKnockoutRound(playInEntrants, 'WRC 100 PLAY-IN', false)
    } else {
      this.seedKnockoutRound(this.activeRoster)
    }

    this.advanceToNextBout()
  }

  public exportState(): SerializedTournamentState {
    return {
      format: this.format,
      allowedCountries: [...this.allowedCountries],
      pinnedIds: this.pinnedMatchup
        ? [this.pinnedMatchup[0].id, this.pinnedMatchup[1].id]
        : null,
      activeRosterIds: this.activeRoster.map((p) => p.id),
      records: Array.from(this.records.values()).map((r) => ({
        id: r.id,
        tier: r.tier,
        wins: r.wins,
        losses: r.losses,
        lossStreak: r.lossStreak,
        kos: r.kos,
        streak: r.streak,
        eliminated: r.eliminated,
      })),
      queue: this.queue.map((q) => ({
        id: q.id,
        side: q.side,
        roundLabel: q.roundLabel,
        aId: q.a.id,
        bId: q.b.id,
        isFinal: q.isFinal,
      })),
      roundSlots: this.roundSlots.map((s) => ({
        id: s.id,
        side: s.side,
        roundLabel: s.roundLabel,
        fighterAId: s.fighterA.id,
        fighterBId: s.fighterB.id,
        winnerId: s.winnerId,
        loserId: s.loserId,
        isActive: s.isActive,
      })),
      nextRoundWinnerIds: this.nextRoundWinners.map((p) => p.id),
      activeSlotId: this.activeSlotId,
      gauntletChampionId: this.gauntletChampionOnMat?.id ?? null,
      gauntletChallengerIndex: this.gauntletChallengerIndex,
      gauntletFinished: this.gauntletFinished,
      boutNumber: this.boutNumber,
      activeBout: this.activeBout
        ? {
            boutNumber: this.activeBout.boutNumber,
            roundLabel: this.activeBout.roundLabel,
            fighterAId: this.activeBout.fighterA.id,
            fighterBId: this.activeBout.fighterB.id,
            isFinal: this.activeBout.isFinal,
          }
        : null,
      championId: this.champion?.id ?? null,
      lastTierEvent: this.lastTierEvent,
      history: [...this.history],
    }
  }

  public restoreState(state: SerializedTournamentState): boolean {
    const byId = new Map<string, Participant>()
    for (const p of this.fullRoster) byId.set(p.id, p)

    const resolvedRoster = state.activeRosterIds
      .map((id) => byId.get(id))
      .filter((p): p is Participant => Boolean(p))

    if (resolvedRoster.length < 2) return false

    this.format = state.format
    this.allowedCountries = [...(state.allowedCountries ?? [])]
    this.activeRoster = resolvedRoster
    this.pinnedMatchup =
      state.pinnedIds && byId.get(state.pinnedIds[0]) && byId.get(state.pinnedIds[1])
        ? [byId.get(state.pinnedIds[0])!, byId.get(state.pinnedIds[1])!]
        : null

    this.records.clear()
    const savedRecMap = new Map(state.records.map((r) => [r.id, r]))
    for (const p of this.activeRoster) {
      const sr = savedRecMap.get(p.id)
      if (sr) p.tier = sr.tier
      this.records.set(p.id, {
        id: p.id,
        name: p.name,
        codeName: p.archetype.name,
        countryCode: p.countryCode,
        countryName: p.countryName,
        flagUrl: p.flagUrl,
        tier: sr?.tier ?? p.tier,
        specialty: p.specialty.replace(/_/g, ' '),
        wins: sr?.wins ?? 0,
        losses: sr?.losses ?? 0,
        lossStreak: sr?.lossStreak ?? 0,
        kos: sr?.kos ?? 0,
        streak: sr?.streak ?? 0,
        eliminated: sr?.eliminated ?? false,
      })
    }

    this.queue = state.queue
      .map((q) => {
        const a = byId.get(q.aId)
        const b = byId.get(q.bId)
        if (!a || !b) return null
        return { id: q.id, side: q.side, roundLabel: q.roundLabel, a, b, isFinal: q.isFinal }
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))

    this.roundSlots = state.roundSlots
      .map((s) => {
        const fighterA = byId.get(s.fighterAId)
        const fighterB = byId.get(s.fighterBId)
        if (!fighterA || !fighterB) return null
        return {
          id: s.id,
          side: s.side,
          roundLabel: s.roundLabel,
          fighterA,
          fighterB,
          winnerId: s.winnerId,
          loserId: s.loserId,
          isActive: s.isActive,
        }
      })
      .filter((x): x is BracketSlot => Boolean(x))

    this.nextRoundWinners = state.nextRoundWinnerIds
      .map((id) => byId.get(id))
      .filter((p): p is Participant => Boolean(p))

    this.activeSlotId = state.activeSlotId
    this.gauntletChampionOnMat = state.gauntletChampionId
      ? byId.get(state.gauntletChampionId) ?? null
      : null
    this.gauntletChallengerIndex = state.gauntletChallengerIndex
    this.gauntletFinished = state.gauntletFinished
    this.boutNumber = state.boutNumber
    this.champion = state.championId ? byId.get(state.championId) ?? null : null
    this.lastTierEvent = state.lastTierEvent
    this.history = [...(state.history ?? [])]

    if (
      state.activeBout &&
      byId.get(state.activeBout.fighterAId) &&
      byId.get(state.activeBout.fighterBId)
    ) {
      this.activeBout = {
        boutNumber: state.activeBout.boutNumber,
        roundLabel: state.activeBout.roundLabel,
        fighterA: byId.get(state.activeBout.fighterAId)!,
        fighterB: byId.get(state.activeBout.fighterBId)!,
        isFinal: state.activeBout.isFinal,
        isChampionshipComplete: Boolean(this.champion),
        champion: this.champion,
      }
    } else {
      this.activeBout = null
    }

    return true
  }

  private buildGauntletPreviewSlots() {
    const champ = this.gauntletChampionOnMat
    if (!champ) {
      this.roundSlots = []
      return
    }
    const upcomingChallengers = this.activeRoster.slice(
      this.gauntletChallengerIndex,
      this.gauntletChallengerIndex + 8
    )
    this.roundSlots = upcomingChallengers.map((ch, idx) => ({
      id: `gauntlet_${this.gauntletChallengerIndex + idx}`,
      side: idx < upcomingChallengers.length / 2 ? 'left' : 'right',
      roundLabel: `CHALLENGER #${this.gauntletChallengerIndex + idx}`,
      fighterA: champ,
      fighterB: ch,
      winnerId: null,
      loserId: null,
      isActive: idx === 0,
    }))
  }

  private seedKnockoutRound(
    entrants: Participant[],
    forcedLabel?: string,
    forcedFinal?: boolean
  ) {
    this.queue = []
    this.nextRoundWinners = []
    const label = forcedLabel ?? getKnockoutRoundLabel(entrants.length)
    const isFinal = forcedFinal ?? entrants.length <= 2

    let pairs: [Participant, Participant][]
    if (this.pinnedMatchup && this.boutNumber === 0) {
      const [pinA, pinB] = this.pinnedMatchup
      const remaining = entrants.filter((p) => p.id !== pinA.id && p.id !== pinB.id)
      pairs = [[pinA, pinB], ...pairAvoidingSameCountry(remaining)]
    } else {
      pairs = pairAvoidingSameCountry(entrants)
    }

    const half = Math.ceil(pairs.length / 2)

    this.roundSlots = []
    pairs.forEach(([a, b], m) => {
      const side: 'left' | 'right' | 'final' = isFinal ? 'final' : m < half ? 'left' : 'right'
      const slot: BracketSlot = {
        id: `${label}_${m}`,
        side,
        roundLabel: label,
        fighterA: a,
        fighterB: b,
        winnerId: null,
        loserId: null,
        isActive: false,
      }
      this.roundSlots.push(slot)
      this.queue.push({ id: slot.id, side, roundLabel: label, a, b, isFinal })
    })
  }

  private advanceToNextBout() {
    this.boutNumber++

    if (this.format === 'gauntlet_100') {
      if (this.gauntletFinished || !this.gauntletChampionOnMat) {
        this.activeBout = null
        return
      }
      if (this.gauntletChallengerIndex >= this.activeRoster.length) {
        this.gauntletFinished = true
        this.champion = this.gauntletChampionOnMat
        this.activeBout = null
        return
      }
      const challenger = this.activeRoster[this.gauntletChallengerIndex++]
      this.buildGauntletPreviewSlots()
      this.activeBout = {
        boutNumber: this.boutNumber,
        roundLabel: `IRON GAUNTLET (${this.gauntletChallengerIndex - 1}/${this.activeRoster.length - 1})`,
        fighterA: this.gauntletChampionOnMat,
        fighterB: challenger,
        isFinal: this.gauntletChallengerIndex >= this.activeRoster.length,
        isChampionshipComplete: false,
        champion: null,
      }
      return
    }

    if (this.queue.length === 0) {
      if (this.nextRoundWinners.length <= 1) {
        this.champion = this.nextRoundWinners[0] ?? null
        this.activeBout = null
        return
      }
      this.seedKnockoutRound(this.nextRoundWinners)
    }

    const next = this.queue.shift()!
    this.activeSlotId = next.id
    for (const s of this.roundSlots) {
      s.isActive = s.id === next.id
    }

    this.activeBout = {
      boutNumber: this.boutNumber,
      roundLabel: next.roundLabel,
      fighterA: next.a,
      fighterB: next.b,
      isFinal: next.isFinal,
      isChampionshipComplete: false,
      champion: null,
    }
  }

  public getCurrentBout(): ScheduledBout {
    if (!this.activeBout) {
      this.reset(this.format, this.fullRoster, this.pinnedMatchup, this.allowedCountries)
    }
    return this.activeBout!
  }

  public recordBoutResult(winnerId: string, loserId: string, durationSec: number): ScheduledBout {
    const winRec = this.records.get(winnerId)
    const loseRec = this.records.get(loserId)
    const winnerParticipant = this.activeRoster.find((p) => p.id === winnerId) ?? null
    const loserParticipant = this.activeRoster.find((p) => p.id === loserId) ?? null

    this.lastTierEvent = null

    if (winRec && winnerParticipant) {
      winRec.wins++
      winRec.kos++
      winRec.streak++
      winRec.lossStreak = 0

      if (winRec.streak >= 2 && winnerParticipant.tier !== 'premier') {
        const nextTier = promoteTier(winnerParticipant.tier)
        winnerParticipant.tier = nextTier
        winRec.tier = nextTier
        this.lastTierEvent = `PROMOTED: ${winnerParticipant.archetype.name} → ${nextTier.toUpperCase()}`
      }
    }

    if (loseRec && loserParticipant) {
      loseRec.losses++
      loseRec.streak = 0
      loseRec.lossStreak++
      if (this.format !== 'gauntlet_100') {
        loseRec.eliminated = true
      }

      if (loseRec.lossStreak >= 2 && loserParticipant.tier !== 'junior') {
        const nextTier = relegateTier(loserParticipant.tier)
        loserParticipant.tier = nextTier
        loseRec.tier = nextTier
        this.lastTierEvent = `RELEGATED: ${loserParticipant.archetype.name} → ${nextTier.toUpperCase()}`
      }
    }

    if (this.activeSlotId) {
      const slot = this.roundSlots.find((s) => s.id === this.activeSlotId)
      if (slot) {
        slot.winnerId = winnerId
        slot.loserId = loserId
        slot.isActive = false
      }
    }

    if (winnerParticipant && loserParticipant && this.activeBout) {
      this.history.unshift({
        boutNumber: this.activeBout.boutNumber,
        roundLabel: this.activeBout.roundLabel,
        winnerName: winnerParticipant.name,
        loserName: loserParticipant.name,
        durationSec: Math.round(durationSec * 10) / 10,
      })
      if (this.history.length > 25) this.history.pop()
    }

    if (this.format === 'gauntlet_100') {
      this.gauntletChampionOnMat = winnerParticipant
      if (this.gauntletChallengerIndex >= this.activeRoster.length) {
        this.gauntletFinished = true
        this.champion = winnerParticipant
        return {
          boutNumber: this.boutNumber,
          roundLabel: 'GAUNTLET COMPLETE',
          fighterA: this.activeBout!.fighterA,
          fighterB: this.activeBout!.fighterB,
          isFinal: true,
          isChampionshipComplete: true,
          champion: this.champion,
        }
      }
      this.advanceToNextBout()
      return this.activeBout!
    }

    if (this.activeBout?.isFinal) {
      this.champion = winnerParticipant
      return {
        boutNumber: this.boutNumber,
        roundLabel: 'WRC CHAMPION CROWNED',
        fighterA: this.activeBout.fighterA,
        fighterB: this.activeBout.fighterB,
        isFinal: true,
        isChampionshipComplete: true,
        champion: this.champion,
      }
    }

    if (winnerParticipant) {
      this.nextRoundWinners.push(winnerParticipant)
    }

    this.advanceToNextBout()
    return this.activeBout!
  }

  public getUpNextText(): string {
    if (this.format === 'gauntlet_100') {
      const nextBot = this.activeRoster[this.gauntletChallengerIndex]
      const currentChamp = this.gauntletChampionOnMat
      if (!nextBot || !currentChamp) return 'FINAL GAUNTLET BOUT'
      return `NEXT: ${nextBot.archetype.name} CHALLENGES ${currentChamp.archetype.name}`
    }
    if (this.queue.length > 0) {
      const upcoming = this.queue[0]
      return `UP NEXT (${upcoming.roundLabel}): ${upcoming.a.archetype.name} VS ${upcoming.b.archetype.name}`
    }
    if (this.nextRoundWinners.length >= 2) {
      return `NEXT ROUND (${getKnockoutRoundLabel(this.nextRoundWinners.length)}): ${this.nextRoundWinners[0].archetype.name} VS ${this.nextRoundWinners[1].archetype.name}`
    }
    return 'CHAMPIONSHIP FINALE'
  }

  public getSnapshot(): TournamentStateSnapshot {
    let remainingCount = 0
    if (this.format === 'gauntlet_100') {
      remainingCount = Math.max(0, this.activeRoster.length - this.gauntletChallengerIndex)
    } else {
      remainingCount = this.queue.length * 2 + this.nextRoundWinners.length + (this.activeBout ? 2 : 0)
    }

    const recordsObj: Record<string, FighterRecord> = {}
    const standings: FighterRecord[] = []
    const countryMap = new Map<string, CountryStanding>()

    this.records.forEach((v, k) => {
      const copy = { ...v }
      recordsObj[k] = copy
      standings.push(copy)

      const cur = countryMap.get(v.countryCode) ?? {
        countryCode: v.countryCode,
        countryName: v.countryName,
        flagUrl: v.flagUrl,
        wins: 0,
        losses: 0,
        kos: 0,
        premierCount: 0,
        totalFighters: 0,
      }
      cur.wins += v.wins
      cur.losses += v.losses
      cur.kos += v.kos
      cur.totalFighters++
      if (v.tier === 'premier') cur.premierCount++
      countryMap.set(v.countryCode, cur)
    })

    standings.sort((a, b) => {
      if (b.wins !== a.wins) return b.wins - a.wins
      if (b.kos !== a.kos) return b.kos - a.kos
      if (b.streak !== a.streak) return b.streak - a.streak
      return a.codeName.localeCompare(b.codeName)
    })

    const countryStandings = Array.from(countryMap.values()).sort((a, b) => {
      if (b.wins !== a.wins) return b.wins - a.wins
      if (b.kos !== a.kos) return b.kos - a.kos
      if (b.premierCount !== a.premierCount) return b.premierCount - a.premierCount
      return a.countryName.localeCompare(b.countryName)
    })

    const teamTag =
      this.allowedCountries.length > 0
        ? ` · ${this.allowedCountries.length} ${this.allowedCountries.length === 1 ? 'NATION' : 'NATIONS'}`
        : ''

    return {
      format: this.format,
      formatLabel: `${FORMAT_LABELS[this.format]}${teamTag}`,
      boutNumber: this.boutNumber,
      roundLabel: this.activeBout?.roundLabel ?? 'WRC CHAMPIONSHIP',
      remainingCount,
      upNextText: this.getUpNextText(),
      championName: this.champion?.name ?? null,
      lastTierEvent: this.lastTierEvent,
      records: recordsObj,
      standings,
      countryStandings,
      bracketSlots: this.roundSlots.map((s) => ({ ...s })),
      history: [...this.history],
    }
  }
}