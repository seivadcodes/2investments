import { Participant } from './characters'

export type TournamentFormat = 'gauntlet_100' | 'bracket_64' | 'survival_100'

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
  wins: number
  losses: number
  kos: number
  streak: number
  eliminated: boolean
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

  // Queue of pairs for bracket / survival formats
  private queue: { roundLabel: string; a: Participant; b: Participant; isFinal: boolean }[] = []
  private nextRoundWinners: Participant[] = []
  private currentRoundEntrants = 0

  // Gauntlet state (winner stays on)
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
    this.nextRoundWinners = []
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
    } else if (this.format === 'bracket_64') {
      const entrants = this.roster.slice(0, 64)
      this.seedKnockoutRound(entrants)
    } else if (this.format === 'survival_100') {
      // 100 bots: pair 36 bots into 18 Round-1 play-in matches (18 advance),
      // while 64 bots enter Round of 64 -> 18 + 64 = 82? Even simpler & cleaner:
      // 100 bots -> 50 matches in Stage 1 -> 50 advance -> top 14 (first 14 by seed) get byes to 32?
      // Better yet: 100 bots = 36 play-in bots (18 bouts -> 18 winners) + 28 direct entrants = 46?
      // Exact clean math for 100 bots:
      // 72 bots fight 36 play-in bouts -> 36 winners + 28 top-seeded bots with a Round-1 BYE = 64 bots in Round of 64!
      const playInCount = Math.min(72, this.roster.length)
      const playInEntrants = this.roster.slice(0, playInCount)
      const byeEntrants = this.roster.slice(playInCount)
      this.nextRoundWinners = [...byeEntrants]
      this.currentRoundEntrants = playInEntrants.length
      for (let i = 0; i < playInEntrants.length - 1; i += 2) {
        this.queue.push({
          roundLabel: 'URC 100 PLAY-IN',
          a: playInEntrants[i],
          b: playInEntrants[i + 1],
          isFinal: false,
        })
      }
    }

    this.advanceToNextBout()
  }

  private seedKnockoutRound(entrants: Participant[]) {
    this.queue = []
    this.nextRoundWinners = []
    this.currentRoundEntrants = entrants.length
    const label = getKnockoutRoundLabel(entrants.length)
    const isFinal = entrants.length <= 2

    for (let i = 0; i < entrants.length - 1; i += 2) {
      this.queue.push({
        roundLabel: label,
        a: entrants[i],
        b: entrants[i + 1],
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
      // Restart a fresh run if tournament concluded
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
      // Winner stays on the mat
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

    // Bracket / Survival advancement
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
    this.records.forEach((v, k) => {
      recordsObj[k] = { ...v }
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
      history: [...this.history],
    }
  }
}