import { Participant } from './characters'

export type TournamentFormat =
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
  specialty: string
  wins: number
  losses: number
  kos: number
  streak: number
  eliminated: boolean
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
  records: Record<string, FighterRecord>
  standings: FighterRecord[]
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
  gauntlet_100: 'URC 100-Bot Iron Gauntlet',
  bracket_64: 'URC 64-Bot Championship Bracket',
  survival_100: 'URC 100-Bot Survival Bracket',
  bracket_16: 'URC 16-Bot Sweet 16',
  bracket_8: 'URC 8-Bot Quarterfinal Clash',
  bracket_4: 'URC 4-Bot Final Four',
}

function getKnockoutRoundLabel(entrantsInRound: number): string {
  if (entrantsInRound <= 2) return 'URC GRAND FINAL'
  if (entrantsInRound <= 4) return 'SEMIFINALS'
  if (entrantsInRound <= 8) return 'QUARTERFINALS'
  if (entrantsInRound <= 16) return 'ROUND OF 16'
  if (entrantsInRound <= 32) return 'ROUND OF 32'
  if (entrantsInRound <= 64) return 'ROUND OF 64'
  return `STAGE OF ${entrantsInRound}`
}

export class TournamentEngine {
  private format: TournamentFormat
  private roster: Participant[]
  private records = new Map<string, FighterRecord>()
  private history: TournamentStateSnapshot['history'] = []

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
  private currentRoundEntrants = 0
  private activeSlotId: string | null = null

  private gauntletChampionOnMat: Participant | null = null
  private gauntletChallengerIndex = 0
  private gauntletFinished = false

  private boutNumber = 0
  private activeBout: ScheduledBout | null = null
  private champion: Participant | null = null

  constructor(format: TournamentFormat, roster: Participant[]) {
    this.format = format
    this.roster = roster.slice(0, 100)
    this.reset(format, roster)
  }

  public reset(format: TournamentFormat = this.format, roster: Participant[] = this.roster) {
    this.format = format
    this.roster = roster.slice(0, 100)
    this.records.clear()
    this.history = []
    this.queue = []
    this.roundSlots = []
    this.nextRoundWinners = []
    this.activeSlotId = null
    this.boutNumber = 0
    this.champion = null
    this.activeBout = null
    this.gauntletChampionOnMat = null
    this.gauntletChallengerIndex = 0
    this.gauntletFinished = false

    for (const p of this.roster) {
      this.records.set(p.id, {
        id: p.id,
        name: p.name,
        codeName: p.archetype.name,
        specialty: p.specialty.replace(/_/g, ' '),
        wins: 0,
        losses: 0,
        kos: 0,
        streak: 0,
        eliminated: false,
      })
    }

    if (this.format === 'gauntlet_100') {
      this.gauntletChampionOnMat = this.roster[0] ?? null
      this.gauntletChallengerIndex = 1
      this.buildGauntletPreviewSlots()
    } else if (this.format === 'bracket_64') {
      this.seedKnockoutRound(this.roster.slice(0, 64))
    } else if (this.format === 'survival_100') {
      const playInCount = Math.min(72, this.roster.length)
      const playInEntrants = this.roster.slice(0, playInCount)
      const byeEntrants = this.roster.slice(playInCount)
      this.nextRoundWinners = [...byeEntrants]
      this.seedKnockoutRound(playInEntrants, 'URC 100 PLAY-IN', false)
    } else if (this.format === 'bracket_16') {
      this.seedKnockoutRound(this.roster.slice(0, 16))
    } else if (this.format === 'bracket_8') {
      this.seedKnockoutRound(this.roster.slice(0, 8))
    } else if (this.format === 'bracket_4') {
      this.seedKnockoutRound(this.roster.slice(0, 4))
    }

    this.advanceToNextBout()
  }

  private buildGauntletPreviewSlots() {
    const champ = this.gauntletChampionOnMat
    if (!champ) {
      this.roundSlots = []
      return
    }
    const upcomingChallengers = this.roster.slice(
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
    this.currentRoundEntrants = entrants.length
    const label = forcedLabel ?? getKnockoutRoundLabel(entrants.length)
    const isFinal = forcedFinal ?? entrants.length <= 2

    const totalMatches = Math.floor(entrants.length / 2)
    const half = Math.ceil(totalMatches / 2)

    this.roundSlots = []
    for (let m = 0; m < totalMatches; m++) {
      const a = entrants[m * 2]
      const b = entrants[m * 2 + 1]
      const side: 'left' | 'right' | 'final' = isFinal
        ? 'final'
        : m < half
          ? 'left'
          : 'right'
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
      this.queue.push({
        id: slot.id,
        side,
        roundLabel: label,
        a,
        b,
        isFinal,
      })
    }
  }

  private advanceToNextBout() {
    this.boutNumber++

    if (this.format === 'gauntlet_100') {
      if (this.gauntletFinished || !this.gauntletChampionOnMat) {
        this.activeBout = null
        return
      }
      if (this.gauntletChallengerIndex >= this.roster.length) {
        this.gauntletFinished = true
        this.champion = this.gauntletChampionOnMat
        this.activeBout = null
        return
      }
      const challenger = this.roster[this.gauntletChallengerIndex++]
      this.buildGauntletPreviewSlots()
      this.activeBout = {
        boutNumber: this.boutNumber,
        roundLabel: `IRON GAUNTLET (${this.gauntletChallengerIndex - 1}/${this.roster.length - 1})`,
        fighterA: this.gauntletChampionOnMat,
        fighterB: challenger,
        isFinal: this.gauntletChallengerIndex >= this.roster.length,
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
      this.reset(this.format, this.roster)
    }
    return this.activeBout!
  }

  public recordBoutResult(winnerId: string, loserId: string, durationSec: number): ScheduledBout {
    const winRec = this.records.get(winnerId)
    const loseRec = this.records.get(loserId)
    if (winRec) {
      winRec.wins++
      winRec.kos++
      winRec.streak++
    }
    if (loseRec) {
      loseRec.losses++
      loseRec.streak = 0
      if (this.format !== 'gauntlet_100') {
        loseRec.eliminated = true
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

    const winnerParticipant = this.roster.find((p) => p.id === winnerId) ?? null
    const loserParticipant = this.roster.find((p) => p.id === loserId) ?? null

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
      if (this.gauntletChallengerIndex >= this.roster.length) {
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
        roundLabel: 'URC CHAMPION CROWNED',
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
      const nextBot = this.roster[this.gauntletChallengerIndex]
      const currentChamp = this.gauntletChampionOnMat
      if (!nextBot || !currentChamp) return 'FINAL GAUNTLET BOUT'
      return `NEXT: ${nextBot.name} CHALLENGES ${currentChamp.name}`
    }
    if (this.queue.length > 0) {
      const upcoming = this.queue[0]
      return `UP NEXT (${upcoming.roundLabel}): ${upcoming.a.name} VS ${upcoming.b.name}`
    }
    if (this.nextRoundWinners.length >= 2) {
      return `NEXT ROUND (${getKnockoutRoundLabel(this.nextRoundWinners.length)}): ${this.nextRoundWinners[0].name} VS ${this.nextRoundWinners[1].name}`
    }
    return 'CHAMPIONSHIP FINALE'
  }

  public getSnapshot(): TournamentStateSnapshot {
    let remainingCount = 0
    if (this.format === 'gauntlet_100') {
      remainingCount = Math.max(0, this.roster.length - this.gauntletChallengerIndex)
    } else {
      remainingCount = this.queue.length * 2 + this.nextRoundWinners.length + (this.activeBout ? 2 : 0)
    }

    const recordsObj: Record<string, FighterRecord> = {}
    const standings: FighterRecord[] = []
    this.records.forEach((v, k) => {
      const copy = { ...v }
      recordsObj[k] = copy
      standings.push(copy)
    })

    standings.sort((a, b) => {
      if (b.wins !== a.wins) return b.wins - a.wins
      if (b.kos !== a.kos) return b.kos - a.kos
      if (b.streak !== a.streak) return b.streak - a.streak
      return a.codeName.localeCompare(b.codeName)
    })

    return {
      format: this.format,
      formatLabel: FORMAT_LABELS[this.format],
      boutNumber: this.boutNumber,
      roundLabel: this.activeBout?.roundLabel ?? 'URC CHAMPIONSHIP',
      remainingCount,
      upNextText: this.getUpNextText(),
      championName: this.champion?.name ?? null,
      records: recordsObj,
      standings,
      bracketSlots: this.roundSlots.map((s) => ({ ...s })),
      history: [...this.history],
    }
  }
}