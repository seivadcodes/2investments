import * as THREE from 'three'
import { AnimState } from './types'
import { Participant, PARTICIPANTS } from './characters'
import { buildBoxer } from './buildBoxer'
import { getBotPortrait, setPortraitQueuePaused } from './botPortraits'
import { createFootPinState, pinStanceFootAndGround } from './ik'
import { applyBoxerPose } from './animations'
import { applyClipPose, fetchAllArenaClips } from './clipPlayer'
import { ArenaRecorder, RecordingPreset } from './arenaRecorder'
import { CameraMode, DirectorBot, EnvPresetKey } from './directorBot'
import { TournamentEngine, TournamentFormat } from './tournamentEngine'
import { SerializedTournamentState } from './sandboxStorage'

import { ArenaAudio } from './fightEngineAudio'
import {
  assignAction,
  buildCatalog,
  ClipCatalog,
  COMBAT_TUNING,
  decideNextTacticalAction,
  EngineCallbacks,
  FighterAgent,
  FighterHudCard,
  FLOOR_SURFACE_Y,
  getTrueCombatGeometry,
  HudSnapshot,
  PostFightResult,
  tryReactiveInterrupt,
} from './fightEngineBrain'
import {
  applyPunchAimHoming,
  checkMidAirClash,
  checkStrikeHit,
  CombatPhysicsHooks,
  preventArmOverlap,
  resolveBodySeparation,
  updateKnockdownPose,
  updateStrikeWhooshAudio,
} from './fightEnginePhysics'

export type { FighterHudCard, PostFightResult, HudSnapshot, EngineCallbacks }

export type ScriptedFinishIntensity = 'natural' | 'dominant'

export class FightEngine {
  private mount: HTMLElement
  private callbacks: EngineCallbacks
  private renderer: THREE.WebGLRenderer
  private scene: THREE.Scene
  private camera: THREE.PerspectiveCamera
  public readonly audio: ArenaAudio
  private director: DirectorBot
  private recorder: ArenaRecorder
  private engine: TournamentEngine
  private cachedSnap: ReturnType<TournamentEngine['getSnapshot']>

  private catalog: ClipCatalog = buildCatalog([])
  private hero!: FighterAgent
  private rival!: FighterAgent
  private heroPortrait = ''
  private rivalPortrait = ''

  private playing = false
  private setupOpen = true
  private playbackSpeed = 1
  private cameraMode: CameraMode = 'free'
  private envKey: EnvPresetKey = 'underground'

  // Sandbox / Director overrides
  private forcedWinnerSide: 'hero' | 'rival' | null = null
  private finishIntensity: ScriptedFinishIntensity = 'natural'
  private customRoundLabel: string | null = null
  private customExhibitionMode = false

  // Best-of-N Series state
  private seriesBestOf = 1
  private seriesRound = 1
  private seriesHeroWins = 0
  private seriesRivalWins = 0
  private seriesBaseLabel = 'ROUND'

  // Championship / Series completion hold state
  private championshipComplete = false
  private championBannerLabel: string | null = null
  private autoStopRecTimer = 0

  private preFightTimer = COMBAT_TUNING.preFightSec
  private roundTime = 0
  private simTime = 0
  private hitStopTimer = 0
  private slowMoTimer = 0
  private boutEndTimer = 0
  private postResultSoundPlayed = false
  private resultCardSoundPlayed = false
  private clashCooldown = 0
  private cutIndex = 0
  private statusText = ''
  private finishingMoveName = 'KNOCKOUT STRIKE'
  private pendingResult: { winner: FighterAgent; loser: FighterAgent } | null = null

  private raf = 0
  private disposed = false
  private lastFrame = 0
  private lastHudSync = 0

  private perfEl: HTMLDivElement
  private lastPerfSync = 0
  private avgFrameMs = 16.6
  private avgSimMs = 0
  private avgRenderMs = 0

  constructor(
    mount: HTMLElement,
    initialFormat: TournamentFormat,
    initialEnv: EnvPresetKey,
    callbacks: EngineCallbacks
  ) {
    this.mount = mount
    this.callbacks = callbacks
    this.envKey = initialEnv
    this.engine = new TournamentEngine(initialFormat, PARTICIPANTS)
    this.cachedSnap = this.engine.getSnapshot()

    mount.innerHTML = ''
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    })
    this.renderer.setSize(window.innerWidth, window.innerHeight)
    this.renderer.setPixelRatio(1)
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.domElement.style.display = 'block'
    this.renderer.domElement.style.width = '100%'
    this.renderer.domElement.style.height = '100%'
    mount.appendChild(this.renderer.domElement)

    this.perfEl = document.createElement('div')
    this.perfEl.style.cssText =
      'position:fixed;left:12px;bottom:12px;z-index:10000;pointer-events:none;background:rgba(2,6,23,0.82);color:#94a3b8;font:700 11px/1.3 monospace;padding:4px 8px;border-radius:6px;border:1px solid rgba(255,255,255,0.12);'
    mount.appendChild(this.perfEl)

    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(
      38,
      window.innerWidth / window.innerHeight,
      0.1,
      200
    )
    this.camera.position.set(0, 2.2, 3.8)
    this.scene.add(this.camera)

    this.audio = new ArenaAudio(callbacks.onAudioUnlock)

    this.director = new DirectorBot({
      scene: this.scene,
      camera: this.camera,
      renderer: this.renderer,
      canvasY: COMBAT_TUNING.canvasY,
      arenaRadius: COMBAT_TUNING.arenaRadius,
      initialEnv,
      audio: this.audio,
      onAudioUnlock: callbacks.onAudioUnlock,
      onImpactFlash: callbacks.onImpactFlash,
    })

    this.recorder = new ArenaRecorder({
      renderer: this.renderer,
      camera: this.camera,
      getAudioStream: this.audio.getStream,
      ensureAudio: this.audio.ensureAudio,
      isPlaying: () => this.playing,
      setPlaying: (val) => {
        this.playing = val
        this.updatePortraitThrottle()
        callbacks.onPlayingChange(val)
      },
      onStateChange: ({ isRecording, elapsedSeconds }) => {
        callbacks.onRecordingStateChange(isRecording, elapsedSeconds)
      },
    })

    const startBout = this.engine.getCurrentBout()
    this.hero = this.spawnAgent('hero', startBout.fighterA, -1.15, Math.PI * 0.5, 0)
    this.rival = this.spawnAgent('rival', startBout.fighterB, 1.15, -Math.PI * 0.5, 0)
    this.refreshPortraits()
    this.statusText = `${startBout.roundLabel} — ${this.hero.profile.archetype.name} VS ${this.rival.profile.archetype.name}`

    this.renderer.compile(this.scene, this.camera)

    window.addEventListener('pointerdown', this.unlockAudio)
    window.addEventListener('keydown', this.unlockAudio)
    window.addEventListener('resize', this.onResize)

    void this.reloadClips()
    this.lastFrame = performance.now()
    this.syncHudNow()
    this.raf = requestAnimationFrame(this.tick)
  }

  private refreshTournamentCache() {
    this.cachedSnap = this.engine.getSnapshot()
  }

  private updatePortraitThrottle() {
    setPortraitQueuePaused(this.playing && !this.setupOpen)
  }

  private getPhysicsHooks(): CombatPhysicsHooks {
    return {
      director: this.director,
      catalog: this.catalog,
      onHitStop: (sec) => {
        this.hitStopTimer = sec
      },
      onCut: () => {
        this.cutIndex++
      },
      onStatus: (text) => {
        this.statusText = text
        this.recorder.logEvent(
          `ACTION: ${text} | HP: ${this.hero.profile.countryCode} ${Math.round(this.hero.hp)}/${this.hero.maxHp}, ${this.rival.profile.countryCode} ${Math.round(this.rival.hp)}/${this.rival.maxHp}`
        )
      },
      onSlowMo: (sec) => {
        this.slowMoTimer = sec
      },
      onEvade: () => {
        this.audio.playEvade()
      },
      onKnockout: (winner, loser, finishingMove) => {
        if (this.pendingResult) return
        winner.streak++
        this.finishingMoveName = finishingMove
        this.pendingResult = { winner, loser }
        this.slowMoTimer = 1.65
        this.boutEndTimer = COMBAT_TUNING.boutEndTotalSec
        this.postResultSoundPlayed = false
        this.resultCardSoundPlayed = false
        this.statusText = `WRC KO! ${winner.profile.archetype.name} ADVANCES!`
        this.recorder.logEvent(
          `KNOCKOUT: ${winner.profile.archetype.name} (${winner.profile.countryName}) KOs ${loser.profile.archetype.name} (${loser.profile.countryName}) with ${finishingMove}`
        )
        this.syncHudNow()
      },
    }
  }

  private refreshPortraits() {
    this.heroPortrait = getBotPortrait(
      this.hero.profile,
      (url) => {
        this.heroPortrait = url
        this.syncHudNow()
      },
      true
    )
    this.rivalPortrait = getBotPortrait(
      this.rival.profile,
      (url) => {
        this.rivalPortrait = url
        this.syncHudNow()
      },
      true
    )
  }

  public isChampionshipComplete(): boolean {
    return this.championshipComplete
  }

  public async reloadClips(): Promise<number> {
    const raw = await fetchAllArenaClips()
    this.catalog = buildCatalog(raw)
    if (this.catalog.idles.length > 0) {
      if (!this.hero.activeClip) {
        assignAction(this.hero, 'idle', this.catalog.idles[0], { duration: 0.6, loopClip: true })
      }
      if (!this.rival.activeClip) {
        assignAction(this.rival, 'idle', this.catalog.idles[0], { duration: 0.6, loopClip: true })
      }
    }
    this.syncHudNow()
    return this.catalog.all.length
  }

  public setPlaying(val: boolean) {
    if (val && !this.playing && this.preFightTimer > 0 && !this.setupOpen) {
      this.audio.playCardSlam('intro')
    }
    this.playing = val
    this.updatePortraitThrottle()
  }

  public setSetupOpen(val: boolean) {
    if (!val && this.setupOpen && this.preFightTimer > 0) {
      this.audio.playCardSlam('intro')
    }
    this.setupOpen = val
    if (val) {
      this.championshipComplete = false
      this.championBannerLabel = null
      this.autoStopRecTimer = 0
      this.refreshTournamentCache()
    }
    this.updatePortraitThrottle()
    this.syncHudNow()
  }

  public setAudioEnabled(val: boolean) {
    this.audio.setEnabled(val)
  }

  public setPlaybackSpeed(speed: number) {
    this.playbackSpeed = speed
    this.audio.setPlaybackSpeed(speed)
  }

  public setCameraMode(mode: CameraMode) {
    this.cameraMode = mode
  }

  public setEnvironment(env: EnvPresetKey) {
    if (this.envKey === env) return
    this.envKey = env
    this.director.setEnvironment(env)
  }

  public setTournamentFormat(format: TournamentFormat, allowedCountries: string[] = []) {
    this.customExhibitionMode = false
    this.customRoundLabel = null
    this.championshipComplete = false
    this.championBannerLabel = null
    this.autoStopRecTimer = 0
    this.seriesBestOf = 1
    this.seriesRound = 1
    this.seriesHeroWins = 0
    this.seriesRivalWins = 0
    this.engine.reset(format, PARTICIPANTS, null, allowedCountries)
    this.refreshTournamentCache()
    const bout = this.engine.getCurrentBout()
    this.loadBoutIntoArena(bout.fighterA, bout.fighterB)
    this.syncHudNow()
  }

  public setForcedWinner(
    side: 'hero' | 'rival' | null,
    intensity: ScriptedFinishIntensity = 'natural'
  ) {
    this.forcedWinnerSide = side
    this.finishIntensity = intensity
  }

  public setCustomRoundLabel(label: string | null) {
    this.customRoundLabel = label && label.trim() ? label.trim() : null
    if (this.customRoundLabel) {
      this.seriesBaseLabel =
        this.customRoundLabel.replace(/\s*·?\s*ROUND\s*\d+.*$/i, '').trim() || 'ROUND'
    }
    this.syncHudNow()
  }

  public configureExhibitionSeries(
    bestOf: 1 | 3 | 5 | 7,
    baseLabel = 'ROUND',
    startRound = 1,
    heroWins = 0,
    rivalWins = 0
  ) {
    this.seriesBestOf = bestOf
    this.seriesRound = startRound
    this.seriesHeroWins = heroWins
    this.seriesRivalWins = rivalWins
    this.seriesBaseLabel =
      baseLabel.replace(/\s*·?\s*ROUND\s*\d+.*$/i, '').trim() || 'ROUND'

    this.customRoundLabel =
      bestOf > 1
        ? `${this.seriesBaseLabel} · ROUND ${this.seriesRound} (${this.seriesHeroWins}-${this.seriesRivalWins})`
        : baseLabel
    this.statusText = `${this.customRoundLabel} — ${this.hero.profile.archetype.name} VS ${this.rival.profile.archetype.name}`
    this.syncHudNow()
  }

  public getExhibitionSeriesState() {
    return {
      bestOf: this.seriesBestOf,
      round: this.seriesRound,
      heroWins: this.seriesHeroWins,
      rivalWins: this.seriesRivalWins,
    }
  }

  public setCustomMatchup(
    fighterA: Participant,
    fighterB: Participant,
    format?: TournamentFormat,
    roundLabel?: string | null,
    isExhibition = false,
    allowedCountries: string[] = []
  ) {
    this.customExhibitionMode = isExhibition
    this.championshipComplete = false
    this.championBannerLabel = null
    this.autoStopRecTimer = 0
    if (format) {
      this.engine.reset(format, PARTICIPANTS, [fighterA, fighterB], allowedCountries)
      this.refreshTournamentCache()
    }
    if (roundLabel !== undefined) {
      this.customRoundLabel = roundLabel && roundLabel.trim() ? roundLabel.trim() : null
      if (this.customRoundLabel) {
        this.seriesBaseLabel =
          this.customRoundLabel.replace(/\s*·?\s*ROUND\s*\d+.*$/i, '').trim() || 'ROUND'
      }
    }
    this.loadBoutIntoArena(fighterA, fighterB, this.hero, this.rival)
    this.syncHudNow()
  }

  public exportTournamentState(): SerializedTournamentState {
    return this.engine.exportState()
  }

  public restoreTournamentState(
    state: SerializedTournamentState,
    roundLabel?: string | null,
    isExhibition = false
  ): boolean {
    const ok = this.engine.restoreState(state)
    if (!ok) return false
    this.customExhibitionMode = isExhibition
    this.championshipComplete = false
    this.championBannerLabel = null
    this.autoStopRecTimer = 0
    this.customRoundLabel = roundLabel && roundLabel.trim() ? roundLabel.trim() : null
    this.refreshTournamentCache()
    const bout = this.engine.getCurrentBout()
    this.loadBoutIntoArena(bout.fighterA, bout.fighterB)
    this.syncHudNow()
    return true
  }

  public triggerScriptedKnockout(winnerSide?: 'hero' | 'rival') {
    if (this.pendingResult) return
    const side = winnerSide ?? this.forcedWinnerSide ?? 'hero'
    const winner = side === 'hero' ? this.hero : this.rival
    const loser = side === 'hero' ? this.rival : this.hero
    loser.hp = 0
    this.getPhysicsHooks().onKnockout(winner, loser, 'DIRECTOR FINISH')
  }

  public toggleRecording(preset?: RecordingPreset) {
    if (this.recorder.isRecording) {
      this.recorder.stop()
    } else {
      this.recorder.start(preset)
      const label = this.customRoundLabel ?? this.cachedSnap.roundLabel
      this.recorder.logEvent(
        `MATCHUP: ${this.hero.profile.archetype.name} (${this.hero.profile.countryName}) vs ${this.rival.profile.archetype.name} (${this.rival.profile.countryName}) — ${label}`
      )
    }
  }

  public dispose() {
    this.disposed = true
    cancelAnimationFrame(this.raf)
    this.recorder.dispose()
    this.director.dispose()
    window.removeEventListener('pointerdown', this.unlockAudio)
    window.removeEventListener('keydown', this.unlockAudio)
    window.removeEventListener('resize', this.onResize)
    this.renderer.dispose()
    this.mount.innerHTML = ''
  }

  private unlockAudio = () => this.audio.ensureAudio()
  private onResize = () => {
    if (!this.recorder.isRecording) {
      this.renderer.setPixelRatio(1)
      this.renderer.setSize(window.innerWidth, window.innerHeight)
      this.camera.aspect = window.innerWidth / window.innerHeight
      this.camera.updateProjectionMatrix()
    }
  }

  private spawnAgent(
    side: 'hero' | 'rival',
    profile: Participant,
    startX: number,
    yaw: number,
    streak = 0
  ): FighterAgent {
    const rig = buildBoxer(this.scene, profile.archetype)
    this.director.registerFighter(rig)
    rig.root.position.set(startX, FLOOR_SURFACE_Y, 0)
    rig.root.rotation.set(0, yaw, 0)
    rig.root.updateMatrixWorld(true)

    return {
      side,
      profile,
      rig,
      pin: createFootPinState(FLOOR_SURFACE_Y, startX, 0, yaw),
      hp: profile.maxHp,
      maxHp: profile.maxHp,
      stamina: 100,
      maxStamina: 100,
      headDamage: 0,
      bodyDamage: 0,
      intent: 'idle',
      activeClip: this.catalog.idles[0] ?? null,
      activeStrikeSpec: undefined,
      stanceSign: 1,
      baseStanceSign: 1,
      attackYaw: yaw,
      actionTime: 0,
      actionDuration: 0.45,
      noAttackTimer: 0,
      loopClip: true,
      locoPhase: 1000,
      lastAttackName: '',
      oppRecentCategories: [],
      reactedToOppActionId: -1,
      actionCounter: 0,
      counterWindowTimer: 0,
      followUpTimer: 0,
      exchangeCount: 0,
      hitWindowsUsed: new Set(),
      whooshWindowsUsed: new Set(),
      limbTrackers: {
        prevRelPos: [
          new THREE.Vector3(),
          new THREE.Vector3(),
          new THREE.Vector3(),
          new THREE.Vector3(),
        ],
        armed: [true, true, true, true],
        cooldown: [0, 0, 0, 0],
        initialized: false,
      },
      knockdownState: 'none',
      knockdownTimer: 0,
      knockdownClip: null,
      standupClip: null,
      knockdownAnchorX: startX,
      knockdownAnchorZ: 0,
      slamPlayed: false,
      recoilPitch: 0,
      recoilYaw: 0,
      recoilPitchVel: 0,
      recoilYawVel: 0,
      streak,
    }
  }

  private loadBoutIntoArena(
    nextA: Participant,
    nextB: Participant,
    prevHero?: FighterAgent,
    prevRival?: FighterAgent
  ) {
    this.preFightTimer = COMBAT_TUNING.preFightSec
    this.roundTime = 0
    this.boutEndTimer = 0
    this.championshipComplete = false
    this.championBannerLabel = null
    this.autoStopRecTimer = 0
    this.postResultSoundPlayed = false
    this.resultCardSoundPlayed = false
    this.slowMoTimer = 0
    this.pendingResult = null
    this.finishingMoveName = 'KNOCKOUT STRIKE'
    this.director.reset()

    if (!this.setupOpen) {
      this.audio.playCardSlam('intro')
    }

    const heroStreak =
      prevHero?.profile.id === nextA.id
        ? prevHero.streak
        : prevRival?.profile.id === nextA.id
          ? prevRival.streak
          : 0
    const rivalStreak =
      prevRival?.profile.id === nextB.id
        ? prevRival.streak
        : prevHero?.profile.id === nextB.id
          ? prevHero.streak
          : 0

    this.director.unregisterFighter(this.hero.rig)
    this.director.unregisterFighter(this.rival.rig)
    this.scene.remove(this.hero.rig.root)
    this.scene.remove(this.rival.rig.root)

    this.hero = this.spawnAgent('hero', nextA, -1.15, Math.PI * 0.5, heroStreak)
    this.rival = this.spawnAgent('rival', nextB, 1.15, -Math.PI * 0.5, rivalStreak)
    this.refreshPortraits()
    this.refreshTournamentCache()

    const label = this.customRoundLabel ?? this.cachedSnap.roundLabel
    this.statusText = `${label} — ${this.hero.profile.archetype.name} VS ${this.rival.profile.archetype.name}`
    if (this.recorder.isRecording) {
      this.recorder.logEvent(
        `NEXT BOUT: ${this.hero.profile.archetype.name} (${this.hero.profile.countryName}) vs ${this.rival.profile.archetype.name} (${this.rival.profile.countryName}) — ${label}`
      )
    }
    this.syncHudNow()
  }

  private enterChampionCelebration(bannerLabel: string, statusLine: string) {
    this.championshipComplete = true
    this.championBannerLabel = bannerLabel
    this.statusText = statusLine
    this.setupOpen = false
    this.playing = false
    this.autoStopRecTimer = this.recorder.isRecording ? 3.2 : 0
    this.recorder.logEvent(`${bannerLabel} — ${statusLine}`)
    this.updatePortraitThrottle()
    this.callbacks.onSetupOpenChange(false)
    this.callbacks.onPlayingChange(false)
    this.syncHudNow()
  }

  private commitBoutOutcomeAndNext() {
    if (!this.pendingResult) return
    const { winner, loser } = this.pendingResult

    if (this.customExhibitionMode) {
      if (winner.side === 'hero') this.seriesHeroWins++
      else this.seriesRivalWins++

      const winsNeeded = Math.ceil(this.seriesBestOf / 2)
      const seriesDecided =
        this.seriesBestOf <= 1 ||
        this.seriesHeroWins >= winsNeeded ||
        this.seriesRivalWins >= winsNeeded

      if (!seriesDecided) {
        this.seriesRound++
        this.customRoundLabel = `${this.seriesBaseLabel} · ROUND ${this.seriesRound} (${this.seriesHeroWins}-${this.seriesRivalWins})`
        this.setupOpen = false
        this.playing = true
        this.loadBoutIntoArena(this.hero.profile, this.rival.profile, this.hero, this.rival)
        this.updatePortraitThrottle()
        this.callbacks.onSetupOpenChange(false)
        this.callbacks.onPlayingChange(true)
        this.syncHudNow()
        return
      }

      const banner =
        this.seriesBestOf > 1
          ? `WRC SERIES CHAMPION (${this.seriesHeroWins}-${this.seriesRivalWins})`
          : 'WRC MATCH CHAMPION'
      this.enterChampionCelebration(
        banner,
        `CHAMPION CROWNED: ${winner.profile.archetype.name}!`
      )
      return
    }

    const outcome = this.engine.recordBoutResult(winner.profile.id, loser.profile.id, this.roundTime)
    this.refreshTournamentCache()

    if (outcome.isChampionshipComplete && outcome.champion) {
      this.enterChampionCelebration(
        'WRC TOURNAMENT CHAMPION',
        `WRC CHAMPION CROWNED: ${outcome.champion.name}!`
      )
      return
    }
    this.loadBoutIntoArena(outcome.fighterA, outcome.fighterB, this.hero, this.rival)
  }

  private applyScriptedOutcomeBias(simDt: number) {
    if (!this.forcedWinnerSide || this.pendingResult) return

    const favored = this.forcedWinnerSide === 'hero' ? this.hero : this.rival
    const underdog = this.forcedWinnerSide === 'hero' ? this.rival : this.hero

    const floorHp = Math.max(20, favored.maxHp * 0.24)
    if (favored.hp > 0 && favored.hp < floorHp) {
      favored.hp = floorHp
      favored.stamina = Math.max(favored.stamina, 68)
    }

    if (this.finishIntensity === 'dominant') {
      favored.stamina = Math.max(favored.stamina, 85)
      if (underdog.hp > 1) {
        underdog.hp = Math.max(0, underdog.hp - underdog.maxHp * simDt * 0.055)
      }
    } else {
      if (underdog.hp > 1 && underdog.hp < underdog.maxHp * 0.45 && favored.hp > underdog.hp) {
        underdog.hp = Math.max(0, underdog.hp - underdog.maxHp * simDt * 0.035)
      }
    }
  }

  private updateFighter(f: FighterAgent, opp: FighterAgent, simDt: number) {
    if (f.knockdownState !== 'none') {
      updateKnockdownPose(f, opp, simDt, this.getPhysicsHooks())
      return
    }

    const geom = getTrueCombatGeometry(f, opp)
    const oppGeom = getTrueCombatGeometry(opp, f)

    if (f.intent !== 'attack') {
      f.stamina = Math.min(f.maxStamina, f.stamina + COMBAT_TUNING.staminaRegenPerSec * simDt)
    }
    if (f.counterWindowTimer > 0) f.counterWindowTimer = Math.max(0, f.counterWindowTimer - simDt)
    if (f.followUpTimer > 0) f.followUpTimer = Math.max(0, f.followUpTimer - simDt)
    f.actionTime += simDt
    f.noAttackTimer = f.intent === 'attack' ? 0 : f.noAttackTimer + simDt

    if (this.boutEndTimer <= 0) {
      const prevIntent = f.intent
      const interrupted = tryReactiveInterrupt(
        f,
        opp,
        geom.dist,
        geom.desiredYaw,
        geom.angleErr,
        oppGeom.angleErr,
        this.catalog
      )
      if (
        !interrupted &&
        ((!f.activeClip && this.catalog.all.length > 0 && f.intent === 'idle') ||
          f.actionTime >= f.actionDuration)
      ) {
        decideNextTacticalAction(f, opp, geom.dist, geom.desiredYaw, geom.angleErr, this.catalog)
      }
      if (prevIntent !== 'block' && f.intent === 'block') {
        this.audio.playServo('up')
      }
    } else if (f.intent !== 'idle') {
      assignAction(f, 'idle', this.catalog.idles[0] ?? null, { duration: 1.5, loopClip: true })
    }

    const blendRate =
      f.intent === 'attack' || f.intent === 'block'
        ? 1 - Math.exp(-44 * Math.max(simDt, 0.008))
        : 1 - Math.exp(-30 * Math.max(simDt, 0.008))

    let stanceFoot: 'left' | 'right' | 'none' = 'left'

    if (
      f.intent === 'walk_in' ||
      f.intent === 'retreat' ||
      f.intent === 'strafe_left' ||
      f.intent === 'strafe_right'
    ) {
      let locoMode: AnimState = 'walk_natural'
      if (f.intent === 'walk_in') {
        f.locoPhase += simDt * COMBAT_TUNING.walkCadence
      } else if (f.intent === 'retreat') {
        f.locoPhase = Math.max(10, f.locoPhase - simDt * COMBAT_TUNING.retreatCadence)
      } else if (f.intent === 'strafe_left') {
        f.locoPhase += simDt * COMBAT_TUNING.strafeCadence
        locoMode = 'strafe_left'
      } else {
        f.locoPhase += simDt * COMBAT_TUNING.strafeCadence
        locoMode = 'strafe_right'
      }

      stanceFoot = applyBoxerPose(f.rig, f.locoPhase, locoMode, blendRate, undefined, undefined, {
        fatigue: 1 - f.stamina / f.maxStamina,
        stanceSign: 1,
      })
    } else if (f.activeClip) {
      const clipSpan = Math.max(0.1, f.loopClip ? f.activeClip.durationSec : f.actionDuration)
      const u = f.loopClip
        ? (f.actionTime % clipSpan) / clipSpan
        : THREE.MathUtils.clamp(f.actionTime / clipSpan, 0, 1)
      stanceFoot = applyClipPose(f.rig, u, f.activeClip, blendRate, f.stanceSign)

      const maxHipXZ = f.activeStrikeSpec?.isKick ? 1.25 : 0.88
      const hDist = Math.hypot(f.rig.hips.position.x, f.rig.hips.position.z)
      if (hDist > maxHipXZ) {
        const s = maxHipXZ / hDist
        f.rig.hips.position.x *= s
        f.rig.hips.position.z *= s
      }
    }

    f.rig.root.updateMatrixWorld(true)
    applyPunchAimHoming(f, opp, geom.dist)
    preventArmOverlap(f.rig)

    const stiffness = 145
    const damping = 14
    f.recoilPitchVel += (-stiffness * f.recoilPitch - damping * f.recoilPitchVel) * simDt
    f.recoilYawVel += (-stiffness * f.recoilYaw - damping * f.recoilYawVel) * simDt
    f.recoilPitch += f.recoilPitchVel * simDt
    f.recoilYaw += f.recoilYawVel * simDt

    f.rig.chest.rotation.x += f.recoilPitch * 0.45
    f.rig.chest.rotation.y += f.recoilYaw * 0.35
    f.rig.neck.rotation.x += f.recoilPitch * 0.65
    f.rig.neck.rotation.y += f.recoilYaw * 0.75

    if (f.intent === 'attack') {
      const spinny = Boolean(f.activeStrikeSpec?.isSpinny)
      f.rig.chest.rotation.y *= spinny ? 0.45 : 0.85
      f.rig.neck.rotation.y *= spinny ? 0.15 : 0.25
      f.rig.neck.rotation.z *= spinny ? 0.15 : 0.25
    }

    let targetYaw = geom.desiredYaw
    let turnRate = 0.28
    if (f.intent === 'attack' && f.activeClip) {
      const u = f.actionTime / Math.max(0.05, f.actionDuration)
      if (u < f.activeClip.impactU * 0.72) {
        targetYaw = geom.desiredYaw
        turnRate = 0.26
      } else {
        targetYaw = f.attackYaw
        turnRate = 0.12
      }
    }

    pinStanceFootAndGround(
      f.rig,
      stanceFoot,
      f.pin,
      FLOOR_SURFACE_Y,
      COMBAT_TUNING.ringWalkLimit,
      targetYaw,
      turnRate
    )

    f.rig.root.updateMatrixWorld(true)
    updateStrikeWhooshAudio(f, this.audio)
  }

  private buildFighterCard(f: FighterAgent, portraitUrl: string): FighterHudCard {
    const modeLabel =
      f.intent === 'walk_in'
        ? 'walk forward'
        : f.intent === 'retreat'
          ? 'step back'
          : f.intent === 'strafe_left'
            ? 'strafe left'
            : f.intent === 'strafe_right'
              ? 'strafe right'
              : f.activeClip
                ? f.activeClip.moveName
                : 'loading'

    return {
      id: f.profile.id,
      name: f.profile.name,
      codeName: f.profile.archetype.name,
      countryCode: f.profile.countryCode,
      countryName: f.profile.countryName,
      flagUrl: f.profile.flagUrl,
      tier: f.profile.tier,
      specialty: f.profile.specialty.replace(/_/g, ' '),
      portraitUrl,
      hp: f.hp,
      maxHp: f.maxHp,
      stamina: f.stamina,
      streak: f.streak,
      mode: modeLabel,
      intent: f.intent,
    }
  }

  private buildHudSnapshot(includeHeavyLists = false): HudSnapshot {
    const snap = this.cachedSnap
    const heroCard = this.buildFighterCard(this.hero, this.heroPortrait)
    const rivalCard = this.buildFighterCard(this.rival, this.rivalPortrait)
    const effectiveRoundLabel =
      this.championBannerLabel ?? this.customRoundLabel ?? snap.roundLabel
    const displayBoutNumber = this.customExhibitionMode ? this.seriesRound : snap.boutNumber

    const preFightVisible = this.preFightTimer > 0 && !this.setupOpen && !this.championshipComplete
    const preFightProgress = preFightVisible
      ? THREE.MathUtils.clamp(1 - this.preFightTimer / COMBAT_TUNING.preFightSec, 0, 1)
      : 0

    const postCardWindow = COMBAT_TUNING.boutEndTotalSec - COMBAT_TUNING.postFightCardDelaySec
    const postFightVisible =
      Boolean(this.pendingResult) &&
      !this.setupOpen &&
      (this.championshipComplete ||
        (this.boutEndTimer > 0 && this.boutEndTimer <= postCardWindow))

    const postFightProgress = this.championshipComplete
      ? 0.5
      : postFightVisible
        ? THREE.MathUtils.clamp(1 - this.boutEndTimer / Math.max(0.1, postCardWindow), 0, 1)
        : 0

    let postFightResult: PostFightResult | null = null
    if (this.pendingResult && postFightVisible) {
      const winnerCard = this.pendingResult.winner.side === 'hero' ? heroCard : rivalCard
      const loserCard = this.pendingResult.loser.side === 'hero' ? heroCard : rivalCard
      postFightResult = {
        winner: winnerCard,
        loser: loserCard,
        finishingMove: this.finishingMoveName,
        boutDurationSec: this.roundTime,
        roundLabel: effectiveRoundLabel,
        boutNumber: displayBoutNumber,
        tierEvent: snap.lastTierEvent,
      }
    }

    return {
      format: snap.format,
      formatLabel: this.customExhibitionMode ? 'SERIES / EXHIBITION' : snap.formatLabel,
      boutNumber: displayBoutNumber,
      roundLabel: effectiveRoundLabel,
      remainingCount: snap.remainingCount,
      upNextText: snap.upNextText,
      roundTime: this.roundTime,
      statusText: this.statusText,
      lastTierEvent: snap.lastTierEvent,
      preFightVisible,
      preFightProgress,
      postFightVisible,
      postFightProgress,
      postFightResult,
      clipCount: this.catalog.all.length,
      bracketSlots: includeHeavyLists ? snap.bracketSlots : [],
      standings: includeHeavyLists ? snap.standings : [],
      countryStandings: includeHeavyLists ? snap.countryStandings : [],
      history: includeHeavyLists ? snap.history : [],
      hero: heroCard,
      rival: rivalCard,
    }
  }

  private syncHudNow() {
    this.callbacks.onHudSync(this.buildHudSnapshot(this.setupOpen))
  }

  private tick = (now: number) => {
    if (this.disposed) return
    this.raf = requestAnimationFrame(this.tick)

    const frameDeltaMs = Math.min(now - this.lastFrame, 100)
    const rawDt = Math.min(frameDeltaMs / 1000, 0.05)
    this.lastFrame = now
    this.avgFrameMs = this.avgFrameMs * 0.9 + frameDeltaMs * 0.1

    const tSimStart = performance.now()

    if (this.clashCooldown > 0) this.clashCooldown -= rawDt

    // Auto-stop recording after champion celebration finishes so videos + .txt log auto-download
    if (this.championshipComplete && this.autoStopRecTimer > 0) {
      this.autoStopRecTimer -= rawDt
      if (this.autoStopRecTimer <= 0) {
        this.autoStopRecTimer = 0
        if (this.recorder.isRecording) {
          this.recorder.stop()
        }
      }
    }

    let simDt = 0
    if (this.hitStopTimer > 0) {
      this.hitStopTimer -= rawDt
    } else if (this.playing && !this.setupOpen && !this.championshipComplete) {
      if (this.preFightTimer > 0) {
        this.preFightTimer = Math.max(0, this.preFightTimer - rawDt)
        if (this.preFightTimer === 0) {
          this.audio.playBell('start')
          this.recorder.logEvent(
            `BELL RINGS: ${this.customRoundLabel ?? this.cachedSnap.roundLabel} BEGINS`
          )
          this.syncHudNow()
        }
      } else {
        const timeScale = this.slowMoTimer > 0 ? 0.28 : 1.0
        if (this.slowMoTimer > 0) this.slowMoTimer = Math.max(0, this.slowMoTimer - rawDt)
        simDt = rawDt * this.playbackSpeed * timeScale
        this.simTime += simDt
        if (this.boutEndTimer <= 0) this.roundTime += simDt

        if (this.boutEndTimer > 0) {
          this.boutEndTimer -= rawDt
          const postCardWindow = COMBAT_TUNING.boutEndTotalSec - COMBAT_TUNING.postFightCardDelaySec
          const loserDownOrDone =
            !this.pendingResult || this.pendingResult.loser.knockdownState === 'down'
          if (
            !this.resultCardSoundPlayed &&
            loserDownOrDone &&
            this.boutEndTimer <= postCardWindow &&
            this.boutEndTimer > 0
          ) {
            this.resultCardSoundPlayed = true
            this.audio.playCardSlam('result')
            this.syncHudNow()
          }
          if (this.boutEndTimer <= 0) this.commitBoutOutcomeAndNext()
        }
      }
    }

    if (simDt > 0) {
      this.hero.rig.root.updateMatrixWorld(true)
      this.rival.rig.root.updateMatrixWorld(true)
      this.updateFighter(this.hero, this.rival, simDt)
      this.updateFighter(this.rival, this.hero, simDt)
      this.applyScriptedOutcomeBias(simDt)

      if (
        this.pendingResult &&
        !this.postResultSoundPlayed &&
        this.pendingResult.loser.hp <= 0 &&
        this.pendingResult.loser.knockdownState === 'falling' &&
        this.pendingResult.loser.knockdownTimer >= 0.08
      ) {
        this.postResultSoundPlayed = true
        this.audio.playBell('ko')
      }
      resolveBodySeparation(this.hero, this.rival)

      if (this.boutEndTimer <= 0) {
        this.hero.rig.root.updateMatrixWorld(true)
        this.rival.rig.root.updateMatrixWorld(true)
        const hooks = this.getPhysicsHooks()
        if (this.clashCooldown <= 0 && checkMidAirClash(this.hero, this.rival, hooks)) {
          this.clashCooldown = 0.42
        }
        checkStrikeHit(this.hero, this.rival, hooks)
        checkStrikeHit(this.rival, this.hero, hooks)
        this.applyScriptedOutcomeBias(0)
      }
    } else if (this.setupOpen || this.preFightTimer > 0) {
      if (this.hero.activeClip && this.hero.knockdownState === 'none') {
        const idleU = (now * 0.0004) % 1
        const sfA = applyClipPose(this.hero.rig, idleU, this.hero.activeClip, 0.25, 1)
        pinStanceFootAndGround(
          this.hero.rig,
          sfA,
          this.hero.pin,
          FLOOR_SURFACE_Y,
          COMBAT_TUNING.ringWalkLimit,
          Math.PI * 0.5,
          1
        )
      }
      if (this.rival.activeClip && this.rival.knockdownState === 'none') {
        const idleU = (now * 0.0004 + 0.4) % 1
        const sfB = applyClipPose(this.rival.rig, idleU, this.rival.activeClip, 0.25, 1)
        pinStanceFootAndGround(
          this.rival.rig,
          sfB,
          this.rival.pin,
          FLOOR_SURFACE_Y,
          COMBAT_TUNING.ringWalkLimit,
          -Math.PI * 0.5,
          1
        )
      }
    }

    const isAnyDown = this.hero.knockdownState !== 'none' || this.rival.knockdownState !== 'none'
    const heroAttacking = this.hero.intent === 'attack' && Boolean(this.hero.activeStrikeSpec)
    const rivalAttacking = this.rival.intent === 'attack' && Boolean(this.rival.activeStrikeSpec)
    const activeAttacker: 'hero' | 'rival' | null = heroAttacking
      ? 'hero'
      : rivalAttacking
        ? 'rival'
        : null
    const isHeavyAttack = Boolean(
      (heroAttacking &&
        (this.hero.activeStrikeSpec?.isKick ||
          this.hero.activeStrikeSpec?.severity === 'crushing')) ||
        (rivalAttacking &&
          (this.rival.activeStrikeSpec?.isKick ||
            this.rival.activeStrikeSpec?.severity === 'crushing'))
    )
    const downSide: 'hero' | 'rival' | null =
      this.hero.knockdownState !== 'none'
        ? 'hero'
        : this.rival.knockdownState !== 'none'
          ? 'rival'
          : null

    this.director.update(rawDt, this.simTime, {
      fighterA: this.hero.rig,
      fighterB: this.rival.rig,
      cameraMode: this.cameraMode,
      isDefenderDown: isAnyDown,
      cutIndex: this.cutIndex,
      isPreFight: this.preFightTimer > 0 && !this.setupOpen && !this.championshipComplete,
      isSlowMo: this.slowMoTimer > 0,
      isBoutEnd: this.boutEndTimer > 0 || this.championshipComplete,
      attackerSide: activeAttacker,
      isHeavyAttack,
      downSide,
      winnerSide: this.pendingResult ? this.pendingResult.winner.side : null,
    })

    const tRenderStart = performance.now()
    this.avgSimMs = this.avgSimMs * 0.9 + (tRenderStart - tSimStart) * 0.1

    this.renderer.render(this.scene, this.camera)

    const tRenderEnd = performance.now()
    this.avgRenderMs = this.avgRenderMs * 0.9 + (tRenderEnd - tRenderStart) * 0.1

    if (this.recorder.isRecording) {
      this.recorder.captureFrame(this.buildHudSnapshot(false))
    }

    if (now - this.lastHudSync > 110) {
      this.lastHudSync = now
      this.syncHudNow()
    }

    if (now - this.lastPerfSync > 250) {
      this.lastPerfSync = now
      const fps = Math.round(1000 / Math.max(1, this.avgFrameMs))
      const calls = this.renderer.info.render.calls
      const tris = Math.round(this.renderer.info.render.triangles / 1000)
      this.perfEl.textContent = `${fps} FPS | SIM ${this.avgSimMs.toFixed(1)}ms | RENDER ${this.avgRenderMs.toFixed(1)}ms | ${calls} calls | ${tris}k tris`
    }
  }
}