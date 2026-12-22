import { loadState, saveState } from '@pillowfort/web-kit/platform';
import { audio } from './audio';
import { loadAssets, type GameAssets } from './assets';
import {
  ALL_PARK_ITEMS,
  LEVEL1_STAGES,
  LEVEL2_STAGES,
  LEVEL3_STAGES,
  LEVEL4_STAGES,
  LEVELS_META,
  PARK_ATTRACTIONS,
  PARK_EXTRAS,
  type Level1Stage,
  type Level2Stage,
  type Level3Stage,
  type Level4Stage,
  type QuestionSpec,
} from './data/levels';
import {
  coordToScreen,
  dotToScreen,
  getCoordPlaneTransform,
  getDotPaperTransform,
  getLevel1CongruenceCards,
  getLevel1SymmetryHandles,
  renderLevel1Board,
  renderLevel2Board,
  renderLevel3Board,
  renderLevel4Board,
  screenToCoord,
  screenToDot,
  type TangramRuntimePiece,
} from './boardRenderer';
import { drawPolygonPath, pointInPolygon, regularPolygonPoints, starPolygonPoints, transformPoints } from './geometry';
import {
  countChecklistDone,
  evaluateParkChecklist,
  getAttractionDef,
  getParkGridTransform,
  getUnlockedAttractions,
  gridToScreen,
  hitTestPlacedAttraction,
  isAttractionUnlocked,
  isChecklistComplete,
  renderParkGrid,
  screenToGrid,
  type ParkGhostPreview,
  type ParkSnapRing,
} from './park';
import type {
  BoardRect,
  GameScreen,
  LevelId,
  PlacedAttraction,
  PlayerCursor,
  Point,
  SaveProgress,
} from './types';
import { VfxSystem } from './vfx';
import { DASH_TRACKS, PolygonDashRace } from './dashRace';
import { PolygonPopBooth } from './reflexBooth';
import { DuckPondBooth } from './duckPond';
import { RingTossBooth } from './ringToss';

const SAVE_KEY = 'polygon_quest_save_v1';
const RUSH_INTERVAL_SEC = 28;
const RUSH_INITIAL_COOLDOWN_SEC = 22;
const RUSH_DURATION_SEC = 20;

class PolygonQuestGame {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private assets: GameAssets | null = null;
  private vfx = new VfxSystem();
  private dashRace = new PolygonDashRace();
  private dashDockTimer = 0;
  private reflexBooth = new PolygonPopBooth();
  private reflexDockTimer = 0;
  private duckPond = new DuckPondBooth();
  private duckDockTimer = 0;
  private ringToss = new RingTossBooth();
  private ringDockTimer = 0;

  private width = window.innerWidth;
  private height = window.innerHeight;
  private dpr = 1;
  private time = 0;
  private parkAnimTime = 0;
  private paused = false;
  private lastRaf = 0;

  // Game state
  private screen: GameScreen = 'title';
  private level: LevelId | 0 = 0;
  private stageIndex = 0;
  private playerMode: 1 | 2 = 2;
  private progress: SaveProgress = {
    keysEarned: [],
    tickets: 0,
    stars: 0,
    blueprintsUnlocked: [],
    parkCompleted: false,
    grandOpeningCelebrated: false,
    playerMode: 2,
  };

  // Rush hour & Hint
  private rushActive = false;
  private rushRemaining = 0;
  private rushDuration = RUSH_DURATION_SEC;
  private rushCooldown = RUSH_INITIAL_COOLDOWN_SEC; // periodic Ticket Rush Hour countdown (seconds)
  private parkIncomeTimer = 4.0;
  private celebrationCheerTimer = 5.5;
  private hintActive = false;
  private hintText = '';

  // Level-specific interactive state
  private subStep: 0 | 1 = 0; // 0 = main task, 1 = reasoning/follow-up
  private selectedSymAngles: number[] = [];
  private selectedCongruenceIdx: number | null = null;
  private plottedCoords: Point[] = [];
  private hoverCoord: Point | null = null;
  private tangramPieces: TangramRuntimePiece[] = [];
  private selectedTangramId: string | null = null;
  private draggingTangramId: string | null = null;
  private dragOffsetDot: Point = { x: 0, y: 0 };

  // Carnival Park Builder state
  private placedAttractions: PlacedAttraction[] = [];
  private ownedExtras: Record<string, number> = {};
  private parkTab: 'rides' | 'extras' = 'rides';
  private selectedAttractionId = PARK_ATTRACTIONS[0].id;
  private parkPreviewRot = 0;
  private parkHoverGrid: Point | null = null;
  private parkRemoveMode = false;
  private selectedPlacedUid: string | null = null;
  private draggingPlacedUid: string | null = null;
  private dragPlacedStartPx: Point | null = null;
  private dragPlacedMoved = false;
  private parkSnapRings: ParkSnapRing[] = [];
  private parkPopTimers = new Map<string, number>();

  // Feedback message in dock
  private feedbackMsg = '';
  private feedbackKind: 'good' | 'bad' | 'info' | '' = '';

  // 2-Player Co-op cursors & keys
  private keysDown = new Set<string>();
  private p1: PlayerCursor = { id: 1, x: 260, y: 260, color: '#e94f47', label: 'P1', active: false, heldPieceId: null };
  private p2: PlayerCursor = { id: 2, x: 420, y: 260, color: '#1c9b9b', label: 'P2', active: false, heldPieceId: null };

  // Floating decorative shapes on title screen
  private floaters = Array.from({ length: 10 }, (_, i) => ({
    sides: [3, 4, 5, 6, 8][i % 5],
    x: (i + 0.5) / 10,
    y: 0.15 + ((i * 37) % 70) / 100,
    size: 20 + (i % 4) * 8,
    speed: 0.25 + (i % 3) * 0.12,
    phase: i * 1.1,
    color: ['#e94f47', '#f5b726', '#2eb872', '#3fa7d6', '#9b5de5'][i % 5],
  }));

  // DOM refs
  private elTopHud = document.getElementById('top-hud')!;
  private elTitle = document.getElementById('title-overlay')!;
  private elHub = document.getElementById('hub-overlay')!;
  private elDock = document.getElementById('gameplay-dock')!;
  private elDockContent = document.getElementById('dock-content')!;
  private elModal = document.getElementById('modal-overlay')!;
  private elModalContent = document.getElementById('modal-content')!;
  private elRushBanner = document.getElementById('rush-banner')!;
  private elRushTimer = document.getElementById('rush-timer')!;
  private elRushBarFill = document.getElementById('rush-bar-fill')!;
  private elHudRushPill = document.getElementById('hud-rush-pill')!;
  private elHudRushText = document.getElementById('hud-rush-text')!;
  private elHintBanner = document.getElementById('hint-banner')!;
  private elHintText = document.getElementById('hint-text')!;
  private elCoopFooter = document.getElementById('coop-footer')!;
  private elHudStars = document.getElementById('hud-stars')!;
  private elHudTickets = document.getElementById('hud-tickets')!;
  private elBtnMute = document.getElementById('btn-mute')!;
  private elBtnPlayerMode = document.getElementById('btn-player-mode')!;

  constructor() {
    this.canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Could not acquire 2D canvas context');
    this.ctx = ctx;

    this.resize();
    this.bindEvents();
    this.registerWindowHandle();
    this.boot();
  }

  private async boot(): Promise<void> {
    // Load fonts, assets, audio, and saved progress in parallel
    const [, assets, saved] = await Promise.all([
      document.fonts?.ready ?? Promise.resolve(),
      loadAssets(),
      loadState<SaveProgress>(SAVE_KEY, {
        keysEarned: [],
        tickets: 0,
        stars: 0,
        blueprintsUnlocked: [],
        parkCompleted: false,
        grandOpeningCelebrated: false,
        playerMode: 2,
      }),
      audio.init(),
    ]);

    this.assets = assets;
    if (saved && Array.isArray(saved.keysEarned)) {
      this.progress = saved;
      this.playerMode = saved.playerMode === 1 ? 1 : 2;
      if (Array.isArray(saved.placedAttractions)) {
        const validIds = new Set(ALL_PARK_ITEMS.map((a) => a.id));
        this.placedAttractions = saved.placedAttractions.filter((p) => validIds.has(p.defId));
      }
      if (saved.ownedExtras && typeof saved.ownedExtras === 'object') {
        const validExtraIds = new Set(PARK_EXTRAS.map((e) => e.id));
        for (const [k, v] of Object.entries(saved.ownedExtras)) {
          if (validExtraIds.has(k) && typeof v === 'number' && v > 0) {
            this.ownedExtras[k] = Math.floor(v);
          }
        }
      }
    }
    this.syncPlayerModeUi();
    this.updateTopHud();

    // Update control copy on coarse-pointer (phone/tablet)
    if (window.matchMedia?.('(pointer: coarse)').matches) {
      const row = document.getElementById('title-controls-row');
      if (row) {
        row.innerHTML = `<span class="coop-pill">Tap & Drag on Screen!</span>`;
      }
    }

    this.lastRaf = performance.now();
    requestAnimationFrame(this.loop);
  }

  private registerWindowHandle(): void {
    window.game = {
      state: {
        screen: this.screen,
        level: this.level,
        stageIndex: this.stageIndex,
        playerMode: this.playerMode,
        score: this.progress.tickets,
        tickets: this.progress.tickets,
        stars: this.progress.stars,
        keys: this.progress.keysEarned,
        dashPasses: this.progress.dashPasses ?? 0,
        rushActive: this.rushActive,
        rushRemaining: this.rushRemaining,
        rushCooldown: Math.ceil(this.rushCooldown),
        rushDuration: this.rushDuration,
        hintActive: this.hintActive,
        fireworksActive: this.screen === 'celebration',
        placedCount: this.placedAttractions.length,
        unlockedAttractions: getUnlockedAttractions(this.progress.keysEarned).map((a) => a.id),
        ownedExtras: { ...this.ownedExtras },
        parkTab: this.parkTab,
        player: {
          p1: { x: this.p1.x, y: this.p1.y },
          p2: { x: this.p2.x, y: this.p2.y },
        },
      },
      sim: (seconds: number) => {
        const steps = Math.max(1, Math.round(seconds * 60));
        const dt = seconds / steps;
        for (let i = 0; i < steps; i++) {
          this.update(dt);
        }
        this.render();
      },
      pause: () => {
        this.paused = true;
      },
      resume: () => {
        this.paused = false;
      },
      startLevel: (id: LevelId) => {
        this.enterLevel(id);
      },
      openParkBuilder: () => {
        this.enterLevel(5);
      },
      openReflexBooth: () => {
        this.enterLevel(7);
      },
      openDuckPond: () => {
        this.enterLevel(8);
      },
      openRingToss: () => {
        this.enterLevel(9);
      },
      unlockAllKeys: () => {
        this.progress.keysEarned = [1, 2, 3, 4];
        this.updateTopHud();
        if (this.screen === 'hub') this.renderHub();
        if (this.screen === 'playing' && this.level === 5) this.renderDock();
        this.syncWindowState();
      },
      addTickets: (amount: number) => {
        this.progress.tickets = Math.max(0, this.progress.tickets + amount);
        this.updateTopHud();
        this.save();
        if (this.screen === 'playing' && this.level === 5) this.renderDock();
        this.syncWindowState();
      },
      triggerRushHour: () => {
        this.startRushHour(RUSH_DURATION_SEC);
        this.syncWindowState();
      },
      triggerGrandOpening: () => {
        const allKeys = this.progress.keysEarned.length >= 4;
        const checklistOk = isChecklistComplete(evaluateParkChecklist(this.placedAttractions));
        this.triggerGrandOpening(allKeys || checklistOk, allKeys ? 'all_keys' : 'park');
      },
      setPlayerMode: (mode: 1 | 2) => {
        this.setPlayerMode(mode);
      },
    };
  }

  private syncWindowState(): void {
    if (!window.game) return;
    window.game.state.screen = this.screen;
    window.game.state.level = this.level;
    window.game.state.stageIndex = this.stageIndex;
    window.game.state.playerMode = this.playerMode;
    window.game.state.score = this.progress.tickets;
    window.game.state.tickets = this.progress.tickets;
    window.game.state.stars = this.progress.stars;
    window.game.state.keys = [...this.progress.keysEarned];
    window.game.state.dashPasses = this.progress.dashPasses ?? 0;
    window.game.state.rushActive = this.rushActive;
    window.game.state.rushRemaining = Math.ceil(this.rushRemaining);
    window.game.state.rushCooldown = Math.ceil(this.rushCooldown);
    window.game.state.rushDuration = this.rushDuration;
    window.game.state.hintActive = this.hintActive;
    window.game.state.fireworksActive = this.screen === 'celebration';
    window.game.state.placedCount = this.placedAttractions.length;
    window.game.state.unlockedAttractions = getUnlockedAttractions(this.progress.keysEarned).map((a) => a.id);
    window.game.state.ownedExtras = { ...this.ownedExtras };
    window.game.state.parkTab = this.parkTab;
    window.game.state.player.p1.x = Math.round(this.p1.x);
    window.game.state.player.p1.y = Math.round(this.p1.y);
    window.game.state.player.p2.x = Math.round(this.p2.x);
    window.game.state.player.p2.y = Math.round(this.p2.y);
    if (this.level === 5) {
      window.game.state.parkChecklist = evaluateParkChecklist(this.placedAttractions);
    }
    if (this.level === 6) {
      window.game.state.dashRace = {
        finished: this.dashRace.finished,
        lost: this.dashRace.lost,
        playerCount: this.dashRace.playerCount,
        winner: this.dashRace.finished && !this.dashRace.lost ? this.dashRace.getWinner() : null,
        p1Score: this.dashRace.p1.score,
        p2Score: this.dashRace.p2.score,
        progress: Number(this.dashRace.getProgress().toFixed(2)),
      };
    } else {
      window.game.state.dashRace = undefined;
    }
    if (this.level === 7) {
      window.game.state.reflexBooth = {
        timeRemaining: Number(this.reflexBooth.timeRemaining.toFixed(1)),
        teamScore: this.reflexBooth.teamScore,
        p1Score: this.reflexBooth.p1Score,
        p2Score: this.reflexBooth.p2Score,
        winner: this.reflexBooth.finished ? this.reflexBooth.getWinner() : null,
        combo: this.reflexBooth.combo,
        bestCombo: this.reflexBooth.bestCombo,
        hits: this.reflexBooth.hits,
        accuracy: this.reflexBooth.getAccuracy(),
        ticketsEarned: this.reflexBooth.ticketsEarned,
        ruleLabel: this.reflexBooth.currentRule.label,
        ruleShifted: this.reflexBooth.ruleShifted,
        finished: this.reflexBooth.finished,
        targetCount: this.reflexBooth.targets.length,
        activeBalls: this.reflexBooth.balls.length,
        throws: this.reflexBooth.throws,
      };
    } else {
      window.game.state.reflexBooth = undefined;
    }
    if (this.level === 8) {
      window.game.state.duckPond = {
        timeRemaining: Number(this.duckPond.timeRemaining.toFixed(1)),
        teamScore: this.duckPond.teamScore,
        p1Score: this.duckPond.p1Score,
        p2Score: this.duckPond.p2Score,
        winner: this.duckPond.finished ? this.duckPond.getWinner() : null,
        matches: this.duckPond.matches,
        flips: this.duckPond.flips,
        streak: this.duckPond.streak,
        bestStreak: this.duckPond.bestStreak,
        ticketsEarned: this.duckPond.ticketsEarned,
        promptTitle: this.duckPond.currentPrompt.title,
        finished: this.duckPond.finished,
        duckCount: this.duckPond.ducks.length,
      };
    } else {
      window.game.state.duckPond = undefined;
    }
    if (this.level === 9) {
      window.game.state.ringToss = {
        timeRemaining: Number(this.ringToss.timeRemaining.toFixed(1)),
        teamScore: this.ringToss.teamScore,
        p1Score: this.ringToss.p1Score,
        p2Score: this.ringToss.p2Score,
        winner: this.ringToss.finished ? this.ringToss.getWinner() : null,
        ringers: this.ringToss.ringers,
        tosses: this.ringToss.tosses,
        streak: this.ringToss.streak,
        bestStreak: this.ringToss.bestStreak,
        ticketsEarned: this.ringToss.ticketsEarned,
        promptText: this.ringToss.currentPrompt.text,
        targetCoord: { x: this.ringToss.currentPrompt.targetGx, y: this.ringToss.currentPrompt.targetGy },
        finished: this.ringToss.finished,
        stakeCount: this.ringToss.stakes.length,
      };
    } else {
      window.game.state.ringToss = undefined;
    }
  }

  private resize = (): void => {
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Keep P1/P2 cursors inside viewport
    this.p1.x = Math.max(40, Math.min(this.width - 40, this.p1.x));
    this.p1.y = Math.max(80, Math.min(this.height - 40, this.p1.y));
    this.p2.x = Math.max(40, Math.min(this.width - 40, this.p2.x));
    this.p2.y = Math.max(80, Math.min(this.height - 40, this.p2.y));
  };

  private getBoardRect(): BoardRect {
    const hudRect = this.elTopHud.getBoundingClientRect();
    const measuredHudBottom = hudRect.height > 0 ? Math.ceil(hudRect.bottom + 8) : 64;
    const rushExtra = this.rushActive ? 36 : 0;
    const topSafe = Math.max(64, measuredHudBottom) + rushExtra;
    const isNarrow = this.width <= 820;
    if (isNarrow) {
      const dockH = Math.min(this.height * 0.44, 340);
      return {
        x: 10,
        y: topSafe,
        w: Math.max(200, this.width - 20),
        h: Math.max(160, this.height - topSafe - dockH - 12),
      };
    }
    const dockW = Math.min(370, this.width * 0.36);
    const bottomSafe = 54;
    return {
      x: 16,
      y: topSafe,
      w: Math.max(260, this.width - dockW - 36),
      h: Math.max(240, this.height - topSafe - bottomSafe),
    };
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.resize);

    // Start button
    const startBtn = document.getElementById('btn-start')!;
    startBtn.addEventListener('click', () => {
      audio.unlockAndStartBgm();
      audio.play('correct');
      this.openHub();
    });

    // Map button
    document.getElementById('btn-map')!.addEventListener('click', () => {
      audio.unlockAndStartBgm();
      audio.play('click');
      this.openHub();
    });

    // Dedicated Park Builder HUD button
    document.getElementById('btn-park-builder')!.addEventListener('click', () => {
      audio.unlockAndStartBgm();
      audio.play('click');
      this.enterLevel(5);
    });

    // Midway Polygon Pop! Reflex Booth button in Hub
    document.getElementById('btn-reflex-booth')?.addEventListener('click', () => {
      audio.unlockAndStartBgm();
      audio.play('correct');
      this.enterLevel(7);
    });

    // Midway Carnival Duck Pond button in Hub
    document.getElementById('btn-duck-pond')?.addEventListener('click', () => {
      audio.unlockAndStartBgm();
      audio.play('correct');
      this.enterLevel(8);
    });

    // Midway Carnival Ring Toss button in Hub
    document.getElementById('btn-ring-toss')?.addEventListener('click', () => {
      audio.unlockAndStartBgm();
      audio.play('correct');
      this.enterLevel(9);
    });

    // Midway Polygon Dash Race button in Hub (gated: 1 pass earned per completed geometry level)
    document.getElementById('btn-dash-race')?.addEventListener('click', () => {
      audio.unlockAndStartBgm();
      if ((this.progress.dashPasses ?? 0) <= 0) {
        audio.play('wrong');
        return;
      }
      audio.play('correct');
      this.enterLevel(6);
    });

    // Hint compass button
    document.getElementById('btn-hint')!.addEventListener('click', () => {
      audio.unlockAndStartBgm();
      this.triggerHint();
    });
    document.getElementById('btn-close-hint')!.addEventListener('click', () => {
      this.hideHint();
    });

    // Player Mode selector buttons (Title, Hub, and Top HUD toggle)
    document.querySelectorAll<HTMLButtonElement>('.mode-btn[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.unlockAndStartBgm();
        audio.play('click');
        const mode = Number(btn.dataset.mode) === 1 ? 1 : 2;
        this.setPlayerMode(mode);
      });
    });

    this.elBtnPlayerMode.addEventListener('click', () => {
      audio.unlockAndStartBgm();
      audio.play('click');
      this.setPlayerMode(this.playerMode === 1 ? 2 : 1);
    });

    // Mute button
    this.elBtnMute.addEventListener('click', () => {
      audio.unlockAndStartBgm();
      const muted = audio.toggleMute();
      this.elBtnMute.textContent = muted ? 'Muted' : 'Sound On';
    });

    // Pointer events on canvas
    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button === 2) return; // handled by contextmenu
      audio.unlockAndStartBgm();
      const pt = this.clientToCanvas(e.clientX, e.clientY);
      if (this.screen === 'celebration') {
        this.vfx.launchFirework(this.width, this.height, pt.x, Math.min(pt.y, this.height * 0.62));
        return;
      }
      this.handleBoardPointerDown(pt.x, pt.y);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      const pt = this.clientToCanvas(e.clientX, e.clientY);
      this.handleBoardPointerMove(pt.x, pt.y);
    });
    this.canvas.addEventListener('contextmenu', (e) => {
      if (this.screen === 'playing' && this.level === 5) {
        e.preventDefault();
        const pt = this.clientToCanvas(e.clientX, e.clientY);
        this.removeParkAttractionAtPoint(pt.x, pt.y);
      }
    });
    window.addEventListener('pointerup', () => {
      this.handleBoardPointerUp();
    });

    // Keyboard controls for 1-Player Solo & 2-Player Local Co-op
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      const code = e.code;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
        e.preventDefault();
      }
      audio.unlockAndStartBgm();

      if (this.screen === 'title' && (code === 'Space' || code === 'Enter')) {
        audio.play('correct');
        this.openHub();
        return;
      }

      if (this.screen === 'celebration' && (code === 'Space' || code === 'Enter')) {
        this.vfx.launchSalvo(this.width, this.height, 3);
        return;
      }

      if (code === 'KeyH' && this.screen === 'playing') {
        this.triggerHint();
        return;
      }

      // Level 6: Polygon Dash Race jump bindings
      if (this.screen === 'playing' && this.level === 6) {
        if (this.playerMode === 1) {
          if (['KeyW', 'Space', 'KeyE', 'ArrowUp', 'Enter'].includes(code)) {
            this.dashRace.jump(1, this.getDashCallbacks());
          }
        } else {
          if (code === 'KeyW' || code === 'Space' || code === 'KeyE') {
            this.dashRace.jump(1, this.getDashCallbacks());
          } else if (code === 'ArrowUp' || code === 'Enter' || code === 'ShiftRight' || code === 'ShiftLeft') {
            this.dashRace.jump(2, this.getDashCallbacks());
          }
        }
        this.keysDown.add(code);
        this.syncCoopKeyHighlights();
        return;
      }

      // P1 / P2 activate & action
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(code)) {
        this.p1.active = true;
      }
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) {
        if (this.playerMode === 1) {
          this.p1.active = true;
        } else {
          this.p2.active = true;
        }
      }

      if (!this.keysDown.has(code)) {
        if (code === 'Space' || code === 'KeyE') {
          this.p1.active = true;
          this.handleCoopAction(this.p1);
        } else if (code === 'KeyQ') {
          this.handleCoopRotate(this.p1);
        } else if (code === 'KeyX') {
          this.handleCoopRemove(this.p1);
        } else if (code === 'Enter' || code === 'Slash') {
          if (this.playerMode === 1) {
            this.p1.active = true;
            this.handleCoopAction(this.p1);
          } else {
            this.p2.active = true;
            this.handleCoopAction(this.p2);
          }
        } else if (code === 'ShiftRight' || code === 'ShiftLeft') {
          if (this.screen === 'playing' && (this.level === 7 || this.level === 8 || this.level === 9)) {
            if (this.playerMode === 1) {
              this.p1.active = true;
              this.handleCoopAction(this.p1);
            } else {
              this.p2.active = true;
              this.handleCoopAction(this.p2);
            }
          } else {
            this.handleCoopRotate(this.playerMode === 1 ? this.p1 : this.p2);
          }
        } else if (code === 'KeyR') {
          this.handleCoopRotate(this.playerMode === 1 ? this.p1 : this.p2);
        } else if (code === 'Delete' || code === 'Backspace') {
          this.handleCoopRemove(this.playerMode === 1 ? this.p1 : this.p2);
        }
      }
      this.keysDown.add(code);
      this.syncCoopKeyHighlights();
    });

    window.addEventListener('keyup', (e) => {
      this.keysDown.delete(e.code);
      this.syncCoopKeyHighlights();
    });
  }

  private setPlayerMode(mode: 1 | 2): void {
    this.playerMode = mode;
    this.progress.playerMode = mode;
    if (mode === 1) {
      this.p2.active = false;
      this.p2.heldPieceId = null;
    } else if (this.screen === 'playing' && (this.level === 7 || this.level === 8 || this.level === 9)) {
      this.p2.active = true;
    }
    this.syncPlayerModeUi();
    this.save();

    if (this.screen === 'hub') {
      this.renderHub();
    } else if (this.screen === 'playing') {
      if (this.level === 6) {
        this.dashRace.playerCount = mode;
      } else if (this.level === 7) {
        this.reflexBooth.playerCount = mode;
      } else if (this.level === 8) {
        this.duckPond.playerCount = mode;
      } else if (this.level === 9) {
        this.ringToss.playerCount = mode;
      }
      this.renderCoopFooter();
      this.renderDock();
    }
    this.syncWindowState();
  }

  private syncPlayerModeUi(): void {
    const isOne = this.playerMode === 1;
    document.querySelectorAll<HTMLButtonElement>('.mode-btn[data-mode]').forEach((btn) => {
      const m = Number(btn.dataset.mode);
      btn.classList.toggle('active', m === this.playerMode);
    });
    this.elBtnPlayerMode.textContent = isOne ? '👤 1 Player' : '👥 2 Players';
    this.elBtnPlayerMode.className = `btn ${isOne ? 'btn-coral' : 'btn-teal'} btn-sm`;

    const p2Pill = document.getElementById('title-p2-pill');
    if (p2Pill) {
      p2Pill.style.display = isOne ? 'none' : 'inline-flex';
    }
    const reflexTitle = document.getElementById('reflex-hub-title');
    if (reflexTitle) {
      reflexTitle.textContent = isOne ? '🎯 Polygon Pop! (1-Player Solo)' : '🎯 Polygon Pop! (2-Player)';
    }
    const duckTitle = document.getElementById('duck-hub-title');
    if (duckTitle) {
      duckTitle.textContent = isOne ? '🦆 Duck Pond (1-Player Solo)' : '🦆 Duck Pond (2-Player)';
    }
    const ringTitle = document.getElementById('ring-hub-title');
    if (ringTitle) {
      ringTitle.textContent = isOne ? '⭕ Ring Toss (1-Player Solo)' : '⭕ Ring Toss (2-Player)';
    }
  }

  private clientToCanvas(clientX: number, clientY: number): Point {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: clientX - rect.left,
      y: clientY - rect.top,
    };
  }

  private save(): void {
    this.progress.placedAttractions = this.placedAttractions;
    this.progress.ownedExtras = { ...this.ownedExtras };
    this.progress.playerMode = this.playerMode;
    saveState(SAVE_KEY, this.progress).catch(() => {});
  }

  private updateTopHud(): void {
    this.elHudStars.textContent = String(this.progress.stars);
    this.elHudTickets.textContent = `${this.progress.tickets} Tickets`;
    const slots = document.querySelectorAll('#hud-keys .key-slot');
    slots.forEach((el) => {
      const k = Number((el as HTMLElement).dataset.key);
      el.classList.toggle('earned', this.progress.keysEarned.includes(k));
    });
    this.elBtnMute.textContent = audio.isMuted() ? 'Muted' : 'Sound On';
  }

  private awardTickets(baseAmount: number, burstPoint?: Point, labelPrefix = '+'): void {
    const mult = this.rushActive ? 2 : 1;
    const gained = baseAmount * mult;
    this.progress.tickets += gained;
    if (this.rushActive && baseAmount >= 20) {
      this.progress.stars += 1;
    }
    this.updateTopHud();
    this.save();
    if (this.rushActive) {
      audio.playRushTicketChime();
    }
    if (burstPoint) {
      this.vfx.spawnBurst(
        burstPoint.x,
        burstPoint.y,
        this.rushActive ? 26 : 16,
        this.rushActive ? ['#ffd166', '#ff6b4a', '#fff3b0', '#2eb872'] : undefined
      );
      this.vfx.spawnFloatingText(
        burstPoint.x,
        burstPoint.y - 18,
        `${labelPrefix}${gained} 🎟️${this.rushActive ? ' (2x RUSH!)' : ''}`,
        this.rushActive ? '#ffd166' : '#2eb872'
      );
    }
  }

  private startRushHour(durationSec = RUSH_DURATION_SEC): void {
    this.rushActive = true;
    this.rushDuration = durationSec;
    this.rushRemaining = durationSec;
    this.rushCooldown = RUSH_INTERVAL_SEC;
    this.elRushBanner.classList.add('visible');
    this.updateRushHud();
    audio.playRushHourBell();
    this.vfx.spawnBurst(this.width * 0.36, this.height * 0.28, 30, ['#ffd166', '#ff6b4a', '#ffffff', '#2eb872']);
    this.vfx.spawnFloatingText(this.width * 0.36, this.height * 0.26, '⚡ TICKET RUSH HOUR! 2x POINTS!', '#ffd166');
    if (this.screen === 'playing' && this.level === 5) {
      this.renderDock();
    }
  }

  private stopRushHour(resetCooldown = true): void {
    this.rushActive = false;
    this.rushRemaining = 0;
    if (resetCooldown) {
      this.rushCooldown = RUSH_INTERVAL_SEC;
    }
    this.elRushBanner.classList.remove('visible');
    this.updateRushHud();
    if (this.screen === 'playing' && this.level === 5) {
      this.renderDock();
    }
  }

  private updateRushHud(): void {
    const showPill = this.screen === 'playing';
    this.elHudRushPill.style.display = showPill ? 'inline-flex' : 'none';
    if (!showPill) return;

    if (this.rushActive) {
      const secs = Math.max(0, Math.ceil(this.rushRemaining));
      const pct = Math.max(0, Math.min(100, (this.rushRemaining / Math.max(1, this.rushDuration)) * 100));
      this.elRushTimer.textContent = `${secs}s`;
      this.elRushBarFill.style.width = `${pct.toFixed(1)}%`;
      this.elHudRushPill.classList.add('live');
      this.elHudRushPill.classList.remove('soon');
      this.elHudRushText.textContent = `⚡ RUSH 2x! ${secs}s`;

      const strip = document.getElementById('park-rush-strip');
      const stripTxt = document.getElementById('park-rush-label');
      const stripFill = document.getElementById('park-rush-fill');
      if (strip && stripTxt && stripFill) {
        strip.classList.add('live');
        stripTxt.textContent = `⚡ TICKET RUSH 2x LIVE! (${secs}s left)`;
        stripFill.style.width = `${pct.toFixed(1)}%`;
      }
    } else {
      const cd = Math.max(0, Math.ceil(this.rushCooldown));
      const chargePct = Math.max(0, Math.min(100, ((RUSH_INTERVAL_SEC - this.rushCooldown) / RUSH_INTERVAL_SEC) * 100));
      this.elHudRushPill.classList.remove('live');
      this.elHudRushPill.classList.toggle('soon', cd <= 5);
      this.elHudRushText.textContent = cd <= 5 ? `⚡ Rush in ${cd}s!` : `⚡ Rush in ${cd}s`;

      const strip = document.getElementById('park-rush-strip');
      const stripTxt = document.getElementById('park-rush-label');
      const stripFill = document.getElementById('park-rush-fill');
      if (strip && stripTxt && stripFill) {
        strip.classList.remove('live');
        stripTxt.textContent = `⚡ Next Ticket Rush Hour in ${cd}s`;
        stripFill.style.width = `${chargePct.toFixed(1)}%`;
      }
    }
  }

  private renderCoopFooter(): void {
    const lvl = this.level;
    const isOne = this.playerMode === 1;
    let p1Html = '';
    let p2Html = '';

    if (lvl === 9) {
      p1Html = `
        <span class="player-tag p1">P1</span>
        <kbd class="kbd-key" data-codes="KeyW,KeyA,KeyS,KeyD${isOne ? ',ArrowUp,ArrowDown,ArrowLeft,ArrowRight' : ''}">${isOne ? 'WASD / Arrows' : 'WASD'}</kbd><span class="kbd-act">Aim Grid</span>
        <kbd class="kbd-key" data-codes="Space,KeyE${isOne ? ',Enter,ShiftLeft,ShiftRight' : ''}">Space / E</kbd><span class="kbd-act">Toss Ring (or Click)</span>
      `;
      p2Html = `
        <span class="player-tag p2">P2</span>
        <kbd class="kbd-key" data-codes="ArrowUp,ArrowDown,ArrowLeft,ArrowRight">↑↓←→</kbd><span class="kbd-act">Aim Grid</span>
        <kbd class="kbd-key" data-codes="Enter,Slash,ShiftLeft,ShiftRight">Enter / Shift</kbd><span class="kbd-act">Toss Ring</span>
      `;
    } else if (lvl === 8) {
      p1Html = `
        <span class="player-tag p1">P1</span>
        <kbd class="kbd-key" data-codes="KeyW,KeyA,KeyS,KeyD${isOne ? ',ArrowUp,ArrowDown,ArrowLeft,ArrowRight' : ''}">${isOne ? 'WASD / Arrows' : 'WASD'}</kbd><span class="kbd-act">Aim Duck</span>
        <kbd class="kbd-key" data-codes="Space,KeyE${isOne ? ',Enter,ShiftLeft,ShiftRight' : ''}">Space / E</kbd><span class="kbd-act">Flip Duck (or Click)</span>
      `;
      p2Html = `
        <span class="player-tag p2">P2</span>
        <kbd class="kbd-key" data-codes="ArrowUp,ArrowDown,ArrowLeft,ArrowRight">↑↓←→</kbd><span class="kbd-act">Aim Duck</span>
        <kbd class="kbd-key" data-codes="Enter,Slash,ShiftLeft,ShiftRight">Enter / Shift</kbd><span class="kbd-act">Flip Duck</span>
      `;
    } else if (lvl === 7) {
      p1Html = `
        <span class="player-tag p1">P1</span>
        <kbd class="kbd-key" data-codes="KeyW,KeyA,KeyS,KeyD${isOne ? ',ArrowUp,ArrowDown,ArrowLeft,ArrowRight' : ''}">${isOne ? 'WASD / Arrows' : 'WASD'}</kbd><span class="kbd-act">Aim</span>
        <kbd class="kbd-key" data-codes="Space,KeyE${isOne ? ',Enter,ShiftLeft,ShiftRight' : ''}">Space / E</kbd><span class="kbd-act">Throw (or Click)</span>
      `;
      p2Html = `
        <span class="player-tag p2">P2</span>
        <kbd class="kbd-key" data-codes="ArrowUp,ArrowDown,ArrowLeft,ArrowRight">↑↓←→</kbd><span class="kbd-act">Aim</span>
        <kbd class="kbd-key" data-codes="Enter,Slash,ShiftLeft,ShiftRight">Enter / Shift</kbd><span class="kbd-act">Throw</span>
      `;
    } else if (lvl === 6) {
      p1Html = `
        <span class="player-tag p1">P1</span>
        <kbd class="kbd-key" data-codes="KeyW,Space,KeyE${isOne ? ',ArrowUp,Enter' : ''}">${isOne ? 'W / Space / ↑' : 'W / Space'}</kbd><span class="kbd-act">Jump</span>
      `;
      p2Html = `
        <span class="player-tag p2">P2</span>
        <kbd class="kbd-key" data-codes="ArrowUp,Enter,ShiftLeft,ShiftRight">↑ / Enter</kbd><span class="kbd-act">Jump</span>
      `;
    } else if (lvl === 5) {
      p1Html = `
        <span class="player-tag p1">P1</span>
        <kbd class="kbd-key" data-codes="KeyW,KeyA,KeyS,KeyD">WASD</kbd><span class="kbd-act">Move</span>
        <kbd class="kbd-key" data-codes="Space,KeyE">Space</kbd><span class="kbd-act">Place</span>
        <kbd class="kbd-key" data-codes="KeyQ">Q</kbd><span class="kbd-act">Rot</span>
        <kbd class="kbd-key" data-codes="KeyX">X</kbd><span class="kbd-act">Del</span>
      `;
      p2Html = `
        <span class="player-tag p2">P2</span>
        <kbd class="kbd-key" data-codes="ArrowUp,ArrowDown,ArrowLeft,ArrowRight">↑↓←→</kbd><span class="kbd-act">Move</span>
        <kbd class="kbd-key" data-codes="Enter,Slash">Enter</kbd><span class="kbd-act">Place</span>
        <kbd class="kbd-key" data-codes="ShiftLeft,ShiftRight,KeyR">Shift</kbd><span class="kbd-act">Rot</span>
        <kbd class="kbd-key" data-codes="Delete,Backspace">Del</kbd><span class="kbd-act">Del</span>
      `;
    } else if (lvl === 4) {
      p1Html = `
        <span class="player-tag p1">P1</span>
        <kbd class="kbd-key" data-codes="KeyW,KeyA,KeyS,KeyD">WASD</kbd><span class="kbd-act">Move</span>
        <kbd class="kbd-key" data-codes="Space,KeyE">Space/E</kbd><span class="kbd-act">Grab</span>
        <kbd class="kbd-key" data-codes="KeyQ">Q</kbd><span class="kbd-act">Rotate</span>
      `;
      p2Html = `
        <span class="player-tag p2">P2</span>
        <kbd class="kbd-key" data-codes="ArrowUp,ArrowDown,ArrowLeft,ArrowRight">↑↓←→</kbd><span class="kbd-act">Move</span>
        <kbd class="kbd-key" data-codes="Enter,Slash">Enter</kbd><span class="kbd-act">Grab</span>
        <kbd class="kbd-key" data-codes="ShiftLeft,ShiftRight,KeyR">Shift</kbd><span class="kbd-act">Rotate</span>
      `;
    } else {
      p1Html = `
        <span class="player-tag p1">P1</span>
        <kbd class="kbd-key" data-codes="KeyW,KeyA,KeyS,KeyD">WASD</kbd><span class="kbd-act">Move</span>
        <kbd class="kbd-key" data-codes="Space,KeyE">Space/E</kbd><span class="kbd-act">Select</span>
      `;
      p2Html = `
        <span class="player-tag p2">P2</span>
        <kbd class="kbd-key" data-codes="ArrowUp,ArrowDown,ArrowLeft,ArrowRight">↑↓←→</kbd><span class="kbd-act">Move</span>
        <kbd class="kbd-key" data-codes="Enter,Slash">Enter</kbd><span class="kbd-act">Select</span>
      `;
    }

    this.elCoopFooter.innerHTML = `
      <div class="coop-pod p1" id="coop-pod-p1">${p1Html}</div>
      ${isOne ? '' : `<div class="coop-pod p2" id="coop-pod-p2">${p2Html}</div>`}
      <div class="coop-pod"><kbd class="kbd-key" data-codes="KeyH">H</kbd><span class="kbd-act">Hint</span></div>
    `;
    this.syncCoopKeyHighlights();
  }

  private syncCoopKeyHighlights(): void {
    const keys = this.elCoopFooter.querySelectorAll<HTMLElement>('.kbd-key[data-codes]');
    keys.forEach((el) => {
      const codes = (el.dataset.codes ?? '').split(',');
      const isDown = codes.some((c) => this.keysDown.has(c));
      el.classList.toggle('pressed', isDown);
    });
    const pod1 = document.getElementById('coop-pod-p1');
    const pod2 = document.getElementById('coop-pod-p2');
    pod1?.classList.toggle('active-player', this.p1.active);
    pod2?.classList.toggle('active-player', this.p2.active);
  }

  private getDashCallbacks() {
    return {
      onOrbCollect: (_lane: 1 | 2, sx: number, sy: number) => {
        const mult = this.rushActive ? 2 : 1;
        this.dashRace.ticketsEarned += 5 * mult;
        this.awardTickets(5, { x: sx, y: sy });
        audio.play('snap', { rate: 1.25 });
      },
      onSpikeHit: (_lane: 1 | 2, sx: number, sy: number, heartsLeft: number) => {
        audio.play('wrong', { volume: 0.65 });
        this.vfx.spawnBurst(sx, sy, 16, ['#e94f47', '#ff7b54', '#ffffff']);
        this.vfx.spawnFloatingText(sx, sy - 16, heartsLeft > 0 ? 'BONK! -1 ❤️' : 'OUT OF HEARTS!', '#ff6b6b');
        this.renderDock();
      },
      onSyncGateSuccess: (sx: number, sy: number) => {
        const mult = this.rushActive ? 2 : 1;
        this.dashRace.ticketsEarned += 20 * mult;
        this.awardTickets(20, { x: sx, y: sy });
        audio.playPopHit(5, true);
        this.vfx.spawnBurst(sx, sy, 26, ['#ffd166', '#2eb872', '#ffffff']);
        this.vfx.spawnFloatingText(
          sx,
          sy - 30,
          this.dashRace.playerCount === 1 ? '⚡ BONUS JUMP +20!' : '⚡ CO-OP SYNC +20!',
          '#ffd166'
        );
        this.renderDock();
      },
      onSyncGateMiss: (sx: number, sy: number) => {
        audio.play('click', { rate: 0.72, volume: 0.45 });
        this.vfx.spawnFloatingText(
          sx,
          sy - 12,
          this.dashRace.playerCount === 1 ? 'Jump in Gate!' : 'Jump Together!',
          '#ff9f68'
        );
      },
      onJump: (lane: 1 | 2) => {
        audio.playDashJump(lane);
      },
      onFinish: (won: boolean) => {
        if (won) {
          const mult = this.rushActive ? 2 : 1;
          this.dashRace.ticketsEarned += 35 * mult;
          this.awardTickets(35, { x: this.width * 0.36, y: this.height * 0.42 });
          audio.play('key_fanfare');
          const winner = this.dashRace.getWinner();
          const winColors =
            winner === 1
              ? ['#e94f47', '#ffd166', '#fff9ec', '#ff7b54']
              : winner === 2
              ? ['#1c9b9b', '#ffd166', '#fff9ec', '#4cc9f0']
              : ['#ffd166', '#e94f47', '#1c9b9b', '#fff9ec'];
          this.vfx.spawnBurst(this.width * 0.36, this.height * 0.36, 46, winColors);
        } else {
          audio.playDecoyBuzz();
        }
        this.renderDock();
      },
    };
  }

  private getReflexCallbacks() {
    return {
      onThrow: (player: 1 | 2, _sx: number, _sy: number) => {
        audio.playBallThrow(player);
      },
      onHit: (
        _player: 1 | 2,
        sx: number,
        sy: number,
        baseTickets: number,
        _pointsEarned: number,
        combo: number,
        comboMult: number,
        isGoldenStar: boolean
      ) => {
        audio.playPopHit(combo, isGoldenStar);
        this.awardTickets(baseTickets, { x: sx, y: sy });
        if (isGoldenStar) {
          this.vfx.spawnBurst(sx, sy, 28, ['#ffd166', '#fff3b0', '#ff9f68', '#ffffff']);
          this.vfx.spawnFloatingText(sx, sy - 40, '⭐ 3x GOLDEN STAR!', '#ffd166');
        } else if (combo >= 3) {
          this.vfx.spawnFloatingText(sx, sy - 38, `COMBO x${comboMult}! (${combo})`, '#ffd166');
        }
        this.renderDock();
      },
      onDecoy: (_player: 1 | 2, sx: number, sy: number, reason: string) => {
        audio.playDecoyBuzz();
        this.vfx.spawnBurst(sx, sy, 12, ['#e94f47', '#ff9f68', '#ffffff']);
        this.vfx.spawnFloatingText(sx, sy - 20, `BUZZ! ${reason}`, '#ff6b6b');
        this.renderDock();
      },
      onMiss: (player: 1 | 2, sx: number, sy: number) => {
        audio.play('click', { rate: 0.72, volume: 0.34 });
        this.vfx.spawnBurst(sx, sy, 6, player === 1 ? ['#e94f47', '#fff6e0'] : ['#1c9b9b', '#fff6e0']);
      },
      onRuleShift: (newRule: { label: string }) => {
        audio.playRuleShift();
        const b = this.getBoardRect();
        this.vfx.spawnBurst(b.x + b.w / 2, b.y + 84, 24, ['#ffd166', '#3fa7d6', '#9b5de5', '#ffffff']);
        this.vfx.spawnFloatingText(b.x + b.w / 2, b.y + 115, `⚡ RULE SHIFT: ${newRule.label}`, '#ffd166');
        this.renderDock();
      },
      onFinish: () => {
        audio.play('key_fanfare');
        const b = this.getBoardRect();
        this.vfx.spawnBurst(b.x + b.w / 2, b.y + b.h * 0.45, 40);
        this.renderDock();
      },
    };
  }

  private getDuckPondCallbacks() {
    return {
      onFlipStart: (_player: 1 | 2, sx: number, sy: number) => {
        audio.playWaterSplash(false);
        this.vfx.spawnBurst(sx, sy + 6, 8, ['#ffffff', '#6ce5f5', '#ffd93d']);
      },
      onMatch: (
        _player: 1 | 2,
        sx: number,
        sy: number,
        baseTickets: number,
        _pointsEarned: number,
        streak: number,
        shapeName: string
      ) => {
        audio.playDuckMatchChime(streak);
        this.awardTickets(baseTickets, { x: sx, y: sy });
        this.vfx.spawnBurst(sx, sy, 24, ['#ffd166', '#6ce5f5', '#2eb872', '#ffffff']);
        this.vfx.spawnFloatingText(
          sx,
          sy - 40,
          streak >= 2 ? `🦆 ${shapeName}! 🔥 ${streak}x` : `🦆 ${shapeName}!`,
          '#ffd166'
        );
        this.renderDock();
      },
      onMismatch: (_player: 1 | 2, sx: number, sy: number, revealedLabel: string) => {
        audio.playDuckQuack();
        audio.playWaterSplash(false);
        this.vfx.spawnFloatingText(sx, sy - 24, `Quack! ${revealedLabel}`, '#ff9f68');
        this.renderDock();
      },
      onFinish: () => {
        audio.play('key_fanfare');
        const b = this.getBoardRect();
        this.vfx.spawnBurst(b.x + b.w / 2, b.y + b.h * 0.45, 40, ['#ffd93d', '#6ce5f5', '#2eb872', '#ffffff']);
        this.renderDock();
      },
    };
  }

  private getRingTossCallbacks() {
    return {
      onThrow: (player: 1 | 2, _sx: number, _sy: number) => {
        audio.playRingWhoosh(player);
      },
      onRinger: (
        _player: 1 | 2,
        sx: number,
        sy: number,
        baseTickets: number,
        _pointsEarned: number,
        streak: number,
        coordText: string
      ) => {
        audio.playStakeClink(streak);
        this.awardTickets(baseTickets, { x: sx, y: sy });
        this.vfx.spawnBurst(sx, sy, 26, ['#ffd166', '#7bf1a8', '#ff6b6b', '#ffffff']);
        this.vfx.spawnFloatingText(
          sx,
          sy - 40,
          streak >= 2 ? `⭕ RINGER ${coordText}! 🔥 ${streak}x` : `⭕ RINGER ${coordText}!`,
          '#ffd166'
        );
        this.renderDock();
      },
      onMiss: (_player: 1 | 2, sx: number, sy: number, coordText: string) => {
        audio.playRingBounce();
        this.vfx.spawnFloatingText(sx, sy - 18, `${coordText} — Try again!`, '#ff9f68');
        this.renderDock();
      },
      onFinish: () => {
        audio.play('key_fanfare');
        const b = this.getBoardRect();
        this.vfx.spawnBurst(b.x + b.w / 2, b.y + b.h * 0.45, 40, ['#ffd166', '#4ecdc4', '#9b5de5', '#ffffff']);
        this.renderDock();
      },
    };
  }

  private triggerHint(): void {
    let text = 'Explore the carnival midway, pick any challenge tent, or open the Park Builder!';
    if (this.screen === 'playing') {
      if (this.level === 1) text = LEVEL1_STAGES[this.stageIndex]?.hint ?? text;
      else if (this.level === 2) text = LEVEL2_STAGES[this.stageIndex]?.hint ?? text;
      else if (this.level === 3) text = LEVEL3_STAGES[this.stageIndex]?.hint ?? text;
      else if (this.level === 4) text = LEVEL4_STAGES[this.stageIndex]?.hint ?? text;
      else if (this.level === 6) {
        text = 'P1 jumps with W / Space / E (or tap top lane). P2 jumps with ↑ / Enter / Shift (or tap bottom lane). Leap over spikes & grab Golden Star Orbs!';
      } else if (this.level === 7) {
        text = `${this.reflexBooth.currentRule.label} — ${this.reflexBooth.currentRule.shortHint} Throw balls! (P1: WASD + Space/E or Click • P2: Arrows + Enter/Shift)`;
      } else if (this.level === 8) {
        text = `🦆 ${this.duckPond.currentPrompt.title} — ${this.duckPond.currentPrompt.hint}`;
      } else if (this.level === 9) {
        text = `⭕ ${this.ringToss.currentPrompt.text} — ${this.ringToss.currentPrompt.hint}`;
      } else if (this.level === 5) {
        const c = evaluateParkChecklist(this.placedAttractions);
        if (!c.hasTriangleCoaster) {
          text = this.progress.keysEarned.includes(2) || this.progress.keysEarned.includes(3)
            ? 'Select Coordinate Coaster or Triangle Tent and click the grid to place it!'
            : 'Collect Key 2 in Level 2 (Coordinate Construction) to unlock the Coordinate Coaster!';
        } else if (!c.hasParallelogramGarden) {
          text = this.progress.keysEarned.includes(3)
            ? 'Select Parallelogram Garden and place it on the park grid!'
            : 'Collect Key 3 in Level 3 (Area & Perimeter Showdown) to unlock the Parallelogram Garden!';
        } else if (!c.hasTwoExtraPolygons) {
          text = 'Place at least 2 more polygons (Bumper Car Pavilion, Carousel, Ferris Wheel, Twin Rides, or Star Pavilion)!';
        } else if (!c.hasCongruentPair) {
          text = 'Place a SECOND copy of any attraction to create a Congruent Pair (even if rotated)!';
        } else if (!c.hasSymmetricShape) {
          text = 'Add a symmetric polygon like Bumper Car Pavilion, Polygon Carousel, or Symmetry Ferris Wheel!';
        } else {
          text = 'All 5 Theme Park goals are checked! Click GRAND OPENING to celebrate!';
        }
      }
    }
    this.hintActive = true;
    this.hintText = text;
    this.elHintText.textContent = text;
    this.elHintBanner.classList.add('visible');
    audio.play('hint_ping');
  }

  private hideHint(): void {
    this.hintActive = false;
    this.elHintBanner.classList.remove('visible');
  }

  // --- SCREENS ---
  private openHub(): void {
    this.screen = 'hub';
    this.level = 0;
    this.stopRushHour(false);
    this.hideHint();
    this.elTitle.classList.add('hidden');
    this.elTopHud.classList.add('visible');
    this.elDock.classList.remove('visible');
    this.elModal.classList.remove('visible', 'celebration-mode');
    this.elCoopFooter.classList.remove('visible');
    this.elHub.classList.add('visible');
    this.updateRushHud();
    this.renderHub();
    this.syncWindowState();
  }

  private renderHub(): void {
    const grid = document.getElementById('hub-level-grid')!;
    grid.innerHTML = '';

    for (const meta of LEVELS_META) {
      const done = this.progress.keysEarned.includes(meta.id);
      const card = document.createElement('button');
      card.className = `level-card${done ? ' completed' : ''}`;
      card.innerHTML = `
        <img class="tent-icon" src="assets/sprites/carnival_tent.png" alt="Level ${meta.id}" />
        <div class="level-num">Level ${meta.id}</div>
        <div class="level-title">${meta.title}</div>
        <div class="level-desc">${meta.shortDesc}</div>
        <div class="level-status">${done ? '✓ Key Earned' : 'Play for Key ' + meta.id}</div>
      `;
      card.addEventListener('click', () => {
        audio.play('click');
        this.enterLevel(meta.id);
      });
      grid.appendChild(card);
    }

    const keysCount = this.progress.keysEarned.length;
    const unlockedCount = getUnlockedAttractions(this.progress.keysEarned).length;

    // Gate Polygon Dash Race card: 2 chances earned per completed geometry level
    const dashPasses = this.progress.dashPasses ?? 0;
    const dashCard = document.getElementById('hub-dash-card');
    const dashBtn = document.getElementById('btn-dash-race') as HTMLButtonElement | null;
    const dashDesc = document.getElementById('dash-hub-desc');
    const trackIdx = (this.progress.dashTrackIndex ?? 0) % DASH_TRACKS.length;
    const nextTrack = DASH_TRACKS[trackIdx];
    if (dashCard && dashBtn && dashDesc) {
      if (dashPasses > 0) {
        dashCard.classList.remove('locked');
        dashBtn.disabled = false;
        dashBtn.className = 'btn btn-coral';
        dashBtn.textContent = `Race (${dashPasses}/2 Chances)!`;
        dashDesc.textContent = `${nextTrack.name} ready! ${dashPasses}/2 Chances Left (${
          this.playerMode === 1 ? '1-Player Solo' : '2-Player Race'
        })!`;
      } else {
        dashCard.classList.add('locked');
        dashBtn.disabled = true;
        dashBtn.className = 'btn btn-cream';
        dashBtn.textContent = '🔒 0/2 Chances';
        dashDesc.textContent = 'Complete any Geometry Level to unlock 2 Dash Race Chances!';
      }
    }

    const bossCard = document.getElementById('hub-boss-card')!;
    const bossBtn = document.getElementById('btn-boss') as HTMLButtonElement;
    const finaleBtn = document.getElementById('btn-hub-finale') as HTMLButtonElement | null;
    const bossDesc = document.getElementById('boss-desc')!;
    const tierRow = document.getElementById('hub-key-tiers');

    bossCard.classList.remove('locked');
    bossBtn.disabled = false;
    bossBtn.className = 'btn btn-mint';
    if (keysCount >= 4) {
      bossDesc.textContent = `All 4 Geometry Keys earned (${unlockedCount}/${PARK_ATTRACTIONS.length} rides unlocked)! Build your Ultimate Carnival Park or launch the Fireworks Finale!`;
      bossBtn.textContent = 'Build Carnival Park!';
      if (finaleBtn) {
        finaleBtn.style.display = 'inline-flex';
        finaleBtn.onclick = () => {
          this.triggerGrandOpening(true, 'replay');
        };
      }
    } else {
      bossDesc.textContent = `${unlockedCount}/${PARK_ATTRACTIONS.length} rides unlocked (${keysCount}/4 Keys). Start building with your Starter Ride now, or earn more keys!`;
      bossBtn.textContent = 'Open Park Builder!';
      if (finaleBtn) finaleBtn.style.display = 'none';
    }

    if (tierRow) {
      const tiers = [
        { label: 'Starter: Bumper Cars', unlocked: true },
        { label: 'Key 1: Carousel & Ferris', unlocked: this.progress.keysEarned.includes(1) },
        { label: 'Key 2: Coaster', unlocked: this.progress.keysEarned.includes(2) },
        { label: 'Key 3: Garden & Tent', unlocked: this.progress.keysEarned.includes(3) },
        { label: 'Key 4: Twins & Star', unlocked: this.progress.keysEarned.includes(4) },
      ];
      tierRow.innerHTML = tiers
        .map(
          (t) =>
            `<span class="tier-pill${t.unlocked ? ' unlocked' : ''}">${t.unlocked ? '✓ ' : '🔒 '}${t.label}</span>`
        )
        .join('');
    }

    bossBtn.onclick = () => {
      audio.play('correct');
      this.enterLevel(5);
    };
  }

  private enterLevel(id: LevelId): void {
    // Enforce Dash Race 2-chances gating if entering Level 6
    if (id === 6) {
      const passes = this.progress.dashPasses ?? 0;
      if (passes <= 0) {
        audio.play('wrong');
        this.openHub();
        return;
      }
      this.progress.dashPasses = Math.max(0, passes - 1);
      this.save();
    }

    this.screen = 'playing';
    this.level = id;
    this.stageIndex = 0;
    this.hideHint();
    this.elTitle.classList.add('hidden');
    this.elHub.classList.remove('visible');
    this.elModal.classList.remove('visible', 'celebration-mode');
    this.elTopHud.classList.add('visible');
    this.elDock.classList.add('visible');
    this.elCoopFooter.classList.add('visible');

    // Reset cursors near center of board (or inside Midway Booth play area)
    const b = this.getBoardRect();
    if (id === 7 || id === 8 || id === 9) {
      const play =
        id === 7
          ? this.reflexBooth.getPlayArea(b)
          : id === 8
          ? this.duckPond.getPlayArea(b)
          : this.ringToss.getPlayArea(b);
      this.p1.x = play.x + play.w * (this.playerMode === 1 ? 0.5 : 0.34);
      this.p1.y = play.y + play.h * 0.52;
      this.p2.x = play.x + play.w * 0.66;
      this.p2.y = play.y + play.h * 0.52;
      this.p1.active = true;
      this.p2.active = this.playerMode === 2;
    } else {
      this.p1.x = b.x + b.w * 0.35;
      this.p1.y = b.y + b.h * 0.55;
      this.p2.x = b.x + b.w * 0.65;
      this.p2.y = b.y + b.h * 0.55;
      if (this.playerMode === 1) this.p2.active = false;
    }
    this.p1.heldPieceId = null;
    this.p2.heldPieceId = null;

    // Ensure Rush Hour countdown is lively when entering Park Builder or gameplay
    if (!this.rushActive && this.rushCooldown > RUSH_INITIAL_COOLDOWN_SEC) {
      this.rushCooldown = RUSH_INITIAL_COOLDOWN_SEC;
    }

    this.renderCoopFooter();
    this.updateRushHud();
    this.initStage();

    // Auto-launch Grand Opening Fireworks Finale the first time entering the fully unlocked Carnival Park!
    if (id === 5 && this.progress.keysEarned.length >= 4 && !this.progress.grandOpeningCelebrated) {
      this.triggerGrandOpening(true, 'park_unlocked');
      return;
    }

    this.syncWindowState();
  }

  private initStage(): void {
    this.subStep = 0;
    this.feedbackMsg = '';
    this.feedbackKind = '';
    this.hideHint();
    this.selectedSymAngles = [];
    this.selectedCongruenceIdx = null;
    this.plottedCoords = [];
    this.hoverCoord = null;
    this.tangramPieces = [];
    this.selectedTangramId = null;
    this.draggingTangramId = null;
    this.parkRemoveMode = false;
    this.selectedPlacedUid = null;
    this.draggingPlacedUid = null;
    this.dragPlacedStartPx = null;
    this.dragPlacedMoved = false;

    if (this.level === 1) {
      const st = LEVEL1_STAGES[this.stageIndex];
      if (st?.rushBonus && !this.rushActive) this.startRushHour();
    } else if (this.level === 2) {
      const st = LEVEL2_STAGES[this.stageIndex];
      this.plottedCoords = st.prefilled.map((p) => ({ ...p }));
      if (st?.rushBonus && !this.rushActive) this.startRushHour();
    } else if (this.level === 3) {
      const st = LEVEL3_STAGES[this.stageIndex];
      if (st?.rushBonus && !this.rushActive) this.startRushHour();
    } else if (this.level === 4) {
      const st = LEVEL4_STAGES[this.stageIndex];
      this.tangramPieces = st.pieces.map((p) => ({
        id: p.id,
        label: p.label,
        color: p.color,
        vertices: p.vertices,
        gx: p.startX,
        gy: p.startY,
        rot: p.startRot,
        targetX: p.targetX,
        targetY: p.targetY,
        validRots: p.validRots,
        snapped: false,
      }));
      this.selectedTangramId = this.tangramPieces[0]?.id ?? null;
      if (st?.rushBonus && !this.rushActive) this.startRushHour();
    } else if (this.level === 5) {
      // Ensure currently selected attraction is unlocked (or a valid extra)
      const currentDef = getAttractionDef(this.selectedAttractionId);
      if (!currentDef.isExtra && !isAttractionUnlocked(currentDef, this.progress.keysEarned)) {
        const unlocked = getUnlockedAttractions(this.progress.keysEarned);
        this.selectedAttractionId = unlocked[unlocked.length - 1]?.id ?? PARK_ATTRACTIONS[0].id;
      }
    } else if (this.level === 6) {
      this.dashRace.reset(this.progress.dashTrackIndex ?? 0, this.playerMode);
      this.dashDockTimer = 0;
    } else if (this.level === 7) {
      this.reflexBooth.reset(this.playerMode);
      this.reflexDockTimer = 0;
    } else if (this.level === 8) {
      this.duckPond.reset(this.playerMode);
      this.duckDockTimer = 0;
    } else if (this.level === 9) {
      this.ringToss.reset(this.playerMode);
      this.ringDockTimer = 0;
    }

    this.renderDock();
  }

  private advanceStageOrCompleteLevel(): void {
    const counts: Record<number, number> = {
      1: LEVEL1_STAGES.length,
      2: LEVEL2_STAGES.length,
      3: LEVEL3_STAGES.length,
      4: LEVEL4_STAGES.length,
    };
    const total = counts[this.level] ?? 1;
    if (this.stageIndex + 1 < total) {
      this.stageIndex++;
      this.initStage();
    } else {
      this.completeLevel(this.level as 1 | 2 | 3 | 4);
    }
  }

  private completeLevel(levelId: 1 | 2 | 3 | 4): void {
    this.stopRushHour(false);
    this.hideHint();
    const firstTime = !this.progress.keysEarned.includes(levelId);
    if (firstTime) {
      this.progress.keysEarned.push(levelId);
      this.progress.keysEarned.sort((a, b) => a - b);
    }
    this.progress.stars += 1;
    this.progress.tickets += 100;
    // Grant 2 Polygon Dash Race Chances at the end of each completed geometry level
    this.progress.dashPasses = 2;
    this.progress.dashTrackIndex = levelId - 1;

    const meta = LEVELS_META.find((m) => m.id === levelId)!;
    if (!this.progress.blueprintsUnlocked.includes(meta.blueprintReward)) {
      this.progress.blueprintsUnlocked.push(meta.blueprintReward);
    }
    this.updateTopHud();
    this.save();

    const allFour = this.progress.keysEarned.length >= 4;
    if (allFour && (firstTime || !this.progress.grandOpeningCelebrated)) {
      // Spectacular Grand Opening Fireworks Finale when all 4 Geometry Keys are collected!
      this.triggerGrandOpening(true, 'all_keys');
      return;
    }

    audio.play('key_fanfare');
    this.vfx.spawnBurst(this.width / 2, this.height * 0.4, 42);

    const trackName = DASH_TRACKS[levelId - 1]?.name ?? `Track ${levelId}`;
    this.elModal.classList.remove('celebration-mode');
    this.elModalContent.innerHTML = `
      <div class="carnival-stripe-bar"></div>
      <img class="hero-icon" src="assets/sprites/geometry_key.png" alt="Geometry Key" />
      <h2>${meta.keyName} Earned!</h2>
      <p>
        Awesome job on <strong>${meta.title}</strong>!<br/>
        <strong>Unlocked Park Rides:</strong> ${meta.blueprintReward}<br/>
        +100 Carnival Tickets, +1 Golden Star &amp; <strong>2/2 Dash Race Chances (${trackName})</strong>!
      </p>
      <div class="action-row" style="justify-content:center">
        <button id="modal-reflex-booth" class="btn btn-gold">🎯 Play Midway Reflex Booth (+Bonus Tickets)</button>
        <button id="modal-dash-race" class="btn btn-coral">🏁 Play Dash Race (2/2 Chances!)</button>
        <button id="modal-go-boss" class="btn btn-teal">${allFour ? 'Build Full Carnival Park!' : 'Try in Park Builder'}</button>
        ${
          allFour
            ? `<button id="modal-finale" class="btn btn-gold">🎆 Grand Opening Fireworks!</button>`
            : `<button id="modal-next-level" class="btn btn-mint">Next Challenge</button>`
        }
        <button id="modal-hub" class="btn btn-cream">Carnival Map</button>
      </div>
    `;
    this.elModal.classList.add('visible');

    document.getElementById('modal-reflex-booth')?.addEventListener('click', () => {
      audio.play('correct');
      this.enterLevel(7);
    });
    document.getElementById('modal-dash-race')?.addEventListener('click', () => {
      audio.play('correct');
      this.enterLevel(6);
    });
    document.getElementById('modal-hub')?.addEventListener('click', () => {
      audio.play('click');
      this.openHub();
    });
    document.getElementById('modal-go-boss')?.addEventListener('click', () => {
      audio.play('correct');
      this.enterLevel(5);
    });
    document.getElementById('modal-finale')?.addEventListener('click', () => {
      this.triggerGrandOpening(true, 'replay');
    });
    document.getElementById('modal-next-level')?.addEventListener('click', () => {
      audio.play('click');
      const next = ([1, 2, 3, 4] as const).find((k) => !this.progress.keysEarned.includes(k)) ?? 1;
      this.enterLevel(next);
    });
  }

  private triggerGrandOpening(
    isFullCelebration: boolean,
    reason: 'all_keys' | 'park_unlocked' | 'park' | 'replay' = 'park'
  ): void {
    audio.unlockAndStartBgm();
    this.screen = 'celebration';
    this.stopRushHour(false);
    this.hideHint();
    this.celebrationCheerTimer = 4.6;

    const allFourKeys = this.progress.keysEarned.length >= 4;
    if (allFourKeys) {
      this.progress.grandOpeningCelebrated = true;
    }

    if (isFullCelebration) {
      if (!this.progress.parkCompleted) {
        this.progress.parkCompleted = true;
        this.progress.stars += 3;
        this.progress.tickets += 300;
      } else if (reason !== 'replay') {
        this.progress.tickets += 50;
      }
    } else {
      this.progress.tickets += 25;
    }
    this.updateTopHud();
    this.updateRushHud();
    this.save();

    audio.play('key_fanfare');
    audio.playGrandOpeningCheer();
    // Launch a choreographed 4-rocket fan salvo across the sky!
    this.vfx.launchSalvo(this.width, this.height, 4);

    this.elTitle.classList.add('hidden');
    this.elHub.classList.remove('visible');
    this.elTopHud.classList.add('visible');
    this.elDock.classList.remove('visible');
    this.elCoopFooter.classList.remove('visible');

    const checklist = evaluateParkChecklist(this.placedAttractions);
    const doneCount = countChecklistDone(checklist);
    const isChampion = isFullCelebration || allFourKeys;
    const bannerTitle = isChampion
      ? 'GRAND OPENING! POLYGON QUEST CHAMPIONS!'
      : 'CARNIVAL PREVIEW OPENING!';
    const bannerSub =
      reason === 'all_keys'
        ? 'All 4 Geometry Keys Collected — The Entire Carnival Park Is Unlocked!'
        : isChampion
        ? 'All 4 Geometry Keys & Ultimate Geometry Carnival Park Unlocked!'
        : `${doneCount} of 5 Park Goals Complete • Collect all 4 Keys for the Full Carnival Park!`;

    const keysHtml = [1, 2, 3, 4]
      .map((k) => {
        const earned = this.progress.keysEarned.includes(k);
        return `<img src="assets/sprites/geometry_key.png" alt="Key ${k}" style="${
          earned ? '' : 'opacity:0.25;filter:grayscale(1)'
        }" />`;
      })
      .join('');

    const dashPasses = this.progress.dashPasses ?? 0;

    this.elModal.classList.add('celebration-mode');
    this.elModalContent.innerHTML = `
      <div class="finale-top-banner">
        <div class="finale-badge-row">
          <img src="assets/sprites/star_badge.png" alt="Golden Polygon Star" />
          <h2 class="finale-banner-title">${bannerTitle}</h2>
          <img src="assets/sprites/star_badge.png" alt="Golden Polygon Star" />
        </div>
        <div class="finale-banner-sub">${bannerSub}</div>
        <div class="finale-keys-row">
          ${keysHtml}
          <span>${this.progress.keysEarned.length}/4 Keys &bull; ⭐ ${this.progress.stars} Stars &bull; 🎟️ ${this.progress.tickets} Tickets</span>
        </div>
      </div>

      <div class="finale-bottom-card">
        <div class="finale-sky-tip">✨ Click or tap anywhere in the sky (or press Space) to launch extra fireworks! ✨</div>
        <div class="action-row" style="justify-content:center">
          <button id="btn-launch-salvo" class="btn btn-gold">🎆 Launch Salvo &amp; Cheer!</button>
          <button id="btn-keep-building" class="btn btn-teal">🎡 ${this.level === 5 ? 'Keep Building Park' : 'Open Park Builder'}</button>
          ${
            dashPasses > 0
              ? `<button id="btn-finale-dash" class="btn btn-coral">🏁 Dash Race (${dashPasses}/2)</button>`
              : ''
          }
          <button id="btn-play-again" class="btn btn-mint">🗺️ Carnival Map</button>
        </div>
      </div>
    `;
    this.elModal.classList.add('visible');

    document.getElementById('btn-launch-salvo')?.addEventListener('click', () => {
      audio.unlockAndStartBgm();
      audio.playGrandOpeningCheer();
      this.vfx.launchSalvo(this.width, this.height, 5);
    });
    document.getElementById('btn-keep-building')?.addEventListener('click', () => {
      audio.play('click');
      this.elModal.classList.remove('visible', 'celebration-mode');
      if (this.level === 5) {
        this.screen = 'playing';
        this.elDock.classList.add('visible');
        this.elCoopFooter.classList.add('visible');
        this.updateRushHud();
        this.renderDock();
        this.syncWindowState();
      } else {
        this.enterLevel(5);
      }
    });
    document.getElementById('btn-finale-dash')?.addEventListener('click', () => {
      audio.play('correct');
      this.enterLevel(6);
    });
    document.getElementById('btn-play-again')?.addEventListener('click', () => {
      audio.play('click');
      this.openHub();
    });
    this.syncWindowState();
  }

  // --- DOCK UI RENDERER ---
  private setFeedback(msg: string, kind: 'good' | 'bad' | 'info'): void {
    this.feedbackMsg = msg;
    this.feedbackKind = kind;
    this.renderDock();
  }

  private renderDock(): void {
    const dock = this.elDockContent;
    dock.classList.toggle('park-compact', this.level === 5);
    const fbHtml = this.feedbackMsg
      ? `<div class="feedback-box visible ${this.feedbackKind}">${this.feedbackMsg}</div>`
      : '';

    if (this.level === 1) {
      const st = LEVEL1_STAGES[this.stageIndex];
      const stepLabel = `Key 1 • Case ${this.stageIndex + 1} of ${LEVEL1_STAGES.length}`;
      if (this.subStep === 0) {
        if (st.kind === 'classify') {
          dock.innerHTML = `
            <span class="mission-tag">${stepLabel}</span>
            <h3 class="dock-title">${st.title}</h3>
            <p class="dock-prompt">${st.step1.prompt}</p>
            <div class="choice-list" id="dock-choices"></div>
            ${fbHtml}
          `;
          this.mountQuestion(st.step1, () => {
            this.subStep = 1;
            this.setFeedback('Spot on! Now complete Step 2 to lock in the clue.', 'good');
          });
        } else if (st.kind === 'symmetry') {
          dock.innerHTML = `
            <span class="mission-tag">${stepLabel}</span>
            <h3 class="dock-title">${st.title}</h3>
            <p class="dock-prompt">${st.prompt}</p>
            <div class="action-row">
              <button id="btn-check-sym" class="btn btn-mint" style="flex:1">Check Symmetry</button>
              <button id="btn-clear-sym" class="btn btn-cream btn-sm">Clear</button>
            </div>
            ${fbHtml}
          `;
          document.getElementById('btn-check-sym')?.addEventListener('click', () => this.checkSymmetry(st));
          document.getElementById('btn-clear-sym')?.addEventListener('click', () => {
            this.selectedSymAngles = [];
            audio.play('click');
          });
        } else {
          dock.innerHTML = `
            <span class="mission-tag">${stepLabel}</span>
            <h3 class="dock-title">${st.title}</h3>
            <p class="dock-prompt">${st.prompt}</p>
            <div class="choice-list" id="dock-choices"></div>
            ${fbHtml}
          `;
          this.mountChoices(
            st.candidates.map((c) => `Shape ${c.label}`),
            st.candidates.findIndex((c) => c.isCongruent),
            (idx) => {
              this.selectedCongruenceIdx = idx;
              this.subStep = 1;
              this.setFeedback('Correct match! Now prove WHY they are congruent.', 'good');
            }
          );
        }
      } else {
        dock.innerHTML = `
          <span class="mission-tag">Explain Your Reasoning</span>
          <h3 class="dock-title">${st.title}</h3>
          <p class="dock-prompt">${st.step2.prompt}</p>
          <div class="choice-list" id="dock-choices"></div>
          ${fbHtml}
        `;
        this.mountQuestion(st.step2, () => {
          this.awardTickets(40, { x: this.width * 0.35, y: this.height * 0.45 });
          this.advanceStageOrCompleteLevel();
        });
      }
      return;
    }

    if (this.level === 2) {
      const st = LEVEL2_STAGES[this.stageIndex];
      const stepLabel = `Key 2 • Mission ${this.stageIndex + 1} of ${LEVEL2_STAGES.length}`;
      const remaining = st.targetVertices.filter(
        (tv) => !this.plottedCoords.some((p) => p.x === tv.x && p.y === tv.y)
      );
      if (this.subStep === 0) {
        const listBadges = st.targetVertices
          .map((tv) => {
            const done = this.plottedCoords.some((p) => p.x === tv.x && p.y === tv.y);
            return `<span style="display:inline-block;padding:3px 8px;margin:2px;border-radius:8px;border:2px solid #3a2d5c;background:${
              done ? '#c7f9db' : '#ffffff'
            };font-weight:700;font-size:13px">${done ? '✓ ' : ''}(${tv.x}, ${tv.y})</span>`;
          })
          .join('');
        dock.innerHTML = `
          <span class="mission-tag">${stepLabel}</span>
          <h3 class="dock-title">${st.title}</h3>
          <p class="dock-prompt">${st.prompt}</p>
          <div>${st.prefilled.length > 0 ? `<div style="font-size:12.5px;color:#5b5274">Click the missing vertex on the grid! (${remaining.length} left)</div>` : listBadges}</div>
          ${fbHtml}
        `;
      } else {
        dock.innerHTML = `
          <span class="mission-tag">Polygon Analysis</span>
          <h3 class="dock-title">${st.title}</h3>
          <p class="dock-prompt">${st.followUp.prompt}</p>
          <div class="choice-list" id="dock-choices"></div>
          ${fbHtml}
        `;
        this.mountQuestion(st.followUp, () => {
          this.awardTickets(50, { x: this.width * 0.35, y: this.height * 0.45 });
          this.advanceStageOrCompleteLevel();
        });
      }
      return;
    }

    if (this.level === 3) {
      const st = LEVEL3_STAGES[this.stageIndex];
      const stepLabel = `Key 3 • Blueprint ${this.stageIndex + 1} of ${LEVEL3_STAGES.length}`;
      const isStep1 = this.subStep === 0;
      const q = isStep1 ? st.step1 : st.step2;
      dock.innerHTML = `
        <span class="mission-tag">${stepLabel}</span>
        <h3 class="dock-title">${st.title}</h3>
        <p class="dock-prompt">${q.prompt}</p>
        <div class="choice-list" id="dock-choices"></div>
        ${fbHtml}
      `;
      this.mountQuestion(q, () => {
        if (isStep1) {
          this.subStep = 1;
          this.setFeedback('Nice calculation! Now complete Step 2.', 'good');
        } else {
          this.awardTickets(50, { x: this.width * 0.35, y: this.height * 0.45 });
          this.advanceStageOrCompleteLevel();
        }
      });
      return;
    }

    if (this.level === 4) {
      const st = LEVEL4_STAGES[this.stageIndex];
      const stepLabel = `Key 4 • Puzzle ${this.stageIndex + 1} of ${LEVEL4_STAGES.length}`;
      const snappedCount = this.tangramPieces.filter((p) => p.snapped).length;
      if (this.subStep === 0) {
        dock.innerHTML = `
          <span class="mission-tag">${stepLabel}</span>
          <h3 class="dock-title">${st.title}</h3>
          <p class="dock-prompt">${st.prompt}</p>
          <div style="font-size:13.5px;font-weight:700">Snapped Pieces: ${snappedCount} / ${this.tangramPieces.length}</div>
          <div class="action-row">
            <button id="btn-rot-piece" class="btn btn-teal btn-sm" style="flex:1">Rotate Piece 90°</button>
            <button id="btn-reset-tan" class="btn btn-cream btn-sm">Reset</button>
          </div>
          ${fbHtml}
        `;
        document.getElementById('btn-rot-piece')?.addEventListener('click', () => {
          this.rotateSelectedTangram();
        });
        document.getElementById('btn-reset-tan')?.addEventListener('click', () => {
          audio.play('click');
          this.initStage();
        });
      } else {
        dock.innerHTML = `
          <span class="mission-tag">Congruence &amp; Symmetry</span>
          <h3 class="dock-title">${st.title}</h3>
          <p class="dock-prompt">${st.followUp.prompt}</p>
          <div class="choice-list" id="dock-choices"></div>
          ${fbHtml}
        `;
        this.mountQuestion(st.followUp, () => {
          this.awardTickets(60, { x: this.width * 0.35, y: this.height * 0.45 });
          this.advanceStageOrCompleteLevel();
        });
      }
      return;
    }

    if (this.level === 5) {
      const checklist = evaluateParkChecklist(this.placedAttractions);
      const readyToOpen = isChecklistComplete(checklist);
      const doneCount = countChecklistDone(checklist);
      const unlockedCount = getUnlockedAttractions(this.progress.keysEarned).length;
      const selectedPlaced = this.placedAttractions.find((p) => p.uid === this.selectedPlacedUid) ?? null;

      const paletteHtml =
        this.parkTab === 'rides'
          ? PARK_ATTRACTIONS.map((a) => {
              const unlocked = isAttractionUnlocked(a, this.progress.keysEarned);
              const isActive = unlocked && !this.parkRemoveMode && this.selectedAttractionId === a.id;
              const tagText = unlocked
                ? a.unlockedByKey
                  ? `Key ${a.unlockedByKey} ✓`
                  : 'Starter'
                : `🔒 Key ${a.unlockedByKey}`;
              return `
                <button class="bp-btn ${isActive ? 'active' : ''} ${unlocked ? '' : 'locked'}" data-bp="${a.id}" data-unlocked="${unlocked ? '1' : '0'}">
                  <span class="bp-top-row">
                    <span style="display:inline-block;width:12px;height:12px;border-radius:3px;background:${a.color};border:1.5px solid #2b2342;${unlocked ? '' : 'opacity:0.45'}"></span>
                    <span class="bp-key-tag">${tagText}</span>
                  </span>
                  <span>${a.name}</span>
                </button>
              `;
            }).join('')
          : PARK_EXTRAS.map((ex) => {
              const cost = ex.cost ?? 25;
              const owned = this.ownedExtras[ex.id] ?? 0;
              const canAfford = this.progress.tickets >= cost;
              const isActive = !this.parkRemoveMode && this.selectedAttractionId === ex.id && owned > 0;
              const badgeClass = owned > 0 ? 'ready' : canAfford ? '' : 'short';
              const badgeText =
                owned > 0
                  ? `Bag ×${owned} • +🎟️${cost}`
                  : canAfford
                  ? `Buy 🎟️ ${cost}`
                  : `Need 🎟️ ${cost}`;
              return `
                <button class="bp-btn ${isActive ? 'active' : ''} ${owned === 0 && !canAfford ? 'cant-afford' : ''}" data-extra="${ex.id}">
                  <span class="bp-top-row">
                    <span class="extra-icon">${ex.icon ?? '🎪'}</span>
                    <span class="bp-cost-tag ${badgeClass}">${badgeText}</span>
                  </span>
                  <span>${ex.name}</span>
                </button>
              `;
            }).join('');

      const selectedBarHtml = selectedPlaced
        ? `
          <div class="selected-ride-bar">
            <span>Selected: ${getAttractionDef(selectedPlaced.defId).name}</span>
            <div style="display:flex;gap:5px">
              <button id="btn-sel-rot" class="btn btn-teal btn-sm" style="min-height:32px;padding:3px 9px;font-size:12px">Rotate</button>
              <button id="btn-sel-del" class="btn btn-coral btn-sm" style="min-height:32px;padding:3px 9px;font-size:12px">Remove</button>
            </div>
          </div>
        `
        : '';

      const allFourKeys = this.progress.keysEarned.length >= 4;
      const canOpen = this.placedAttractions.length > 0 || allFourKeys;
      const openBtnClass = readyToOpen || allFourKeys ? 'btn-mint' : 'btn-gold';
      const openBtnText = readyToOpen
        ? '🎆 GRAND OPENING FINALE! (5/5) 🎆'
        : allFourKeys
        ? '🎆 GRAND OPENING FINALE! 🎆'
        : canOpen
        ? `🎉 Grand Opening! (${doneCount}/5 Goals)`
        : 'Place Rides to Open Park';

      const promptText =
        this.parkTab === 'rides'
          ? 'Click/tap grid to place rides, drag to move, or toggle Remove. Place 2 matching rides for a Congruent Pair!'
          : `Spend Tickets (🎟️ ${this.progress.tickets}) to buy Carnival Extras, then click/tap the grid to place them!`;

      const rushSec = this.rushActive ? Math.ceil(this.rushRemaining) : Math.ceil(this.rushCooldown);
      const rushPct = this.rushActive
        ? Math.max(0, Math.min(100, (this.rushRemaining / Math.max(1, this.rushDuration)) * 100))
        : Math.max(0, Math.min(100, ((RUSH_INTERVAL_SEC - this.rushCooldown) / RUSH_INTERVAL_SEC) * 100));
      const rushStripHtml = `
        <div id="park-rush-strip" class="park-rush-strip${this.rushActive ? ' live' : ''}">
          <div class="park-rush-row">
            <span id="park-rush-label">${
              this.rushActive
                ? `⚡ TICKET RUSH 2x LIVE! (${rushSec}s left)`
                : `⚡ Next Ticket Rush Hour in ${rushSec}s`
            }</span>
            <span>${this.rushActive ? '2x 🎟️' : 'Ready Soon'}</span>
          </div>
          <div class="park-rush-bar">
            <div id="park-rush-fill" class="park-rush-fill" style="width:${rushPct.toFixed(1)}%"></div>
          </div>
        </div>
      `;

      dock.innerHTML = `
        <span class="mission-tag">PARK BUILDER • ${unlockedCount}/${PARK_ATTRACTIONS.length} RIDES • 🎟️ ${this.progress.tickets}</span>
        <h3 class="dock-title">Carnival Park Builder</h3>
        ${rushStripHtml}
        <div class="park-tabs">
          <button id="tab-park-rides" class="park-tab-btn ${this.parkTab === 'rides' ? 'active' : ''}">🎡 Rides (${unlockedCount}/${PARK_ATTRACTIONS.length})</button>
          <button id="tab-park-extras" class="park-tab-btn ${this.parkTab === 'extras' ? 'active' : ''}">🍿 Extras Shop</button>
        </div>
        <p class="dock-prompt" style="font-size:12px">${promptText}</p>
        <div class="blueprint-grid" id="park-bp-grid">${paletteHtml}</div>
        <div class="action-row">
          <button id="btn-park-rot" class="btn btn-teal btn-sm" style="flex:1">Rotate (${this.parkPreviewRot}°)</button>
          <button id="btn-park-remove" class="btn ${this.parkRemoveMode ? 'btn-active-tool' : 'btn-cream'} btn-sm">${this.parkRemoveMode ? 'Remove: ON' : 'Remove'}</button>
          <button id="btn-park-clear" class="btn btn-cream btn-sm">Clear</button>
        </div>
        ${selectedBarHtml}
        ${fbHtml}
        <ul class="checklist">
          <li class="${checklist.hasTriangleCoaster ? 'done' : ''}">${checklist.hasTriangleCoaster ? '✓' : '○'} Triangular Roller Coaster</li>
          <li class="${checklist.hasParallelogramGarden ? 'done' : ''}">${checklist.hasParallelogramGarden ? '✓' : '○'} Parallelogram Garden</li>
          <li class="${checklist.hasTwoExtraPolygons ? 'done' : ''}">${checklist.hasTwoExtraPolygons ? '✓' : '○'} At least 2 additional polygons</li>
          <li class="${checklist.hasCongruentPair ? 'done' : ''}">${checklist.hasCongruentPair ? '✓' : '○'} Pair of congruent attractions</li>
          <li class="${checklist.hasSymmetricShape ? 'done' : ''}">${checklist.hasSymmetricShape ? '✓' : '○'} Shape with a line of symmetry</li>
        </ul>
        <button id="btn-grand-open" class="btn ${openBtnClass}" ${canOpen ? '' : 'disabled'}>
          ${openBtnText}
        </button>
      `;

      document.getElementById('tab-park-rides')?.addEventListener('click', () => {
        if (this.parkTab === 'rides') return;
        this.parkTab = 'rides';
        const cur = getAttractionDef(this.selectedAttractionId);
        if (cur.isExtra) {
          const unlocked = getUnlockedAttractions(this.progress.keysEarned);
          this.selectedAttractionId = unlocked[0]?.id ?? PARK_ATTRACTIONS[0].id;
        }
        this.feedbackMsg = '';
        this.feedbackKind = '';
        audio.play('click');
        this.renderDock();
        this.syncWindowState();
      });

      document.getElementById('tab-park-extras')?.addEventListener('click', () => {
        if (this.parkTab === 'extras') return;
        this.parkTab = 'extras';
        this.parkRemoveMode = false;
        this.feedbackMsg = '';
        this.feedbackKind = '';
        audio.play('click');
        this.renderDock();
        this.syncWindowState();
      });

      dock.querySelectorAll<HTMLButtonElement>('.bp-btn[data-bp]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const def = getAttractionDef(btn.dataset.bp!);
          if (!isAttractionUnlocked(def, this.progress.keysEarned)) {
            audio.play('wrong');
            const keyNum = def.unlockedByKey ?? 1;
            const meta = LEVELS_META.find((m) => m.id === keyNum);
            this.setFeedback(
              `Locked! Collect Key ${keyNum} in Level ${keyNum} (${meta?.title ?? 'Challenge'}) to unlock ${def.name}.`,
              'info'
            );
            return;
          }
          this.selectedAttractionId = def.id;
          this.parkRemoveMode = false;
          this.feedbackMsg = '';
          this.feedbackKind = '';
          audio.play('click');
          this.renderDock();
        });
      });

      dock.querySelectorAll<HTMLButtonElement>('.bp-btn[data-extra]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const extraId = btn.dataset.extra!;
          this.handleExtraCardClick(extraId);
        });
      });

      document.getElementById('btn-park-rot')?.addEventListener('click', () => {
        if (this.selectedPlacedUid) {
          const item = this.placedAttractions.find((p) => p.uid === this.selectedPlacedUid);
          if (item) {
            item.rot = (item.rot + 90) % 360;
            this.parkPopTimers.set(item.uid, 0);
            this.save();
          }
        }
        this.parkPreviewRot = (this.parkPreviewRot + 90) % 360;
        audio.play('snap');
        this.renderDock();
      });

      document.getElementById('btn-park-remove')?.addEventListener('click', () => {
        this.parkRemoveMode = !this.parkRemoveMode;
        this.selectedPlacedUid = null;
        audio.play('click');
        this.renderDock();
      });

      document.getElementById('btn-park-clear')?.addEventListener('click', () => {
        for (const item of this.placedAttractions) {
          this.returnPlacedItemIfExtra(item);
        }
        this.placedAttractions = [];
        this.selectedPlacedUid = null;
        this.draggingPlacedUid = null;
        this.save();
        audio.play('click');
        this.renderDock();
      });

      document.getElementById('btn-sel-rot')?.addEventListener('click', () => {
        const item = this.placedAttractions.find((p) => p.uid === this.selectedPlacedUid);
        if (item) {
          item.rot = (item.rot + 90) % 360;
          this.parkPopTimers.set(item.uid, 0);
          audio.play('snap');
          this.save();
          this.renderDock();
        }
      });

      document.getElementById('btn-sel-del')?.addEventListener('click', () => {
        if (this.selectedPlacedUid) {
          const removed = this.placedAttractions.find((p) => p.uid === this.selectedPlacedUid);
          if (removed) this.returnPlacedItemIfExtra(removed);
          this.placedAttractions = this.placedAttractions.filter((p) => p.uid !== this.selectedPlacedUid);
          this.selectedPlacedUid = null;
          audio.play('click');
          this.save();
          this.renderDock();
        }
      });

      document.getElementById('btn-grand-open')?.addEventListener('click', () => {
        if (canOpen) {
          this.triggerGrandOpening(readyToOpen || allFourKeys, allFourKeys ? 'replay' : 'park');
        }
      });
      return;
    }

    if (this.level === 6) {
      const dr = this.dashRace;
      const pct = Math.round(dr.getProgress() * 100);
      const heartsHtml = '❤️'.repeat(dr.teamHearts) + '🖤'.repeat(Math.max(0, 3 - dr.teamHearts));
      const allFour = this.progress.keysEarned.length >= 4;
      const nextLevel = ([1, 2, 3, 4] as const).find((k) => !this.progress.keysEarned.includes(k)) ?? 1;
      const chancesLeft = this.progress.dashPasses ?? 0;
      const isOne = dr.playerCount === 1;
      const winner = dr.finished && !dr.lost ? dr.getWinner() : null;

      const winnerBannerHtml =
        winner !== null
          ? `<div class="winner-dock-banner ${winner === 1 ? 'p1' : winner === 2 ? 'p2' : 'tie'}">
              ${
                isOne
                  ? '🏆 PLAYER 1 FINISHES!'
                  : winner === 1
                  ? '🏆 PLAYER 1 WINS!'
                  : winner === 2
                  ? '🏆 PLAYER 2 WINS!'
                  : "🤝 IT'S A TIE!"
              }
            </div>`
          : '';

      dock.innerHTML = `
        <span class="mission-tag">${dr.track.name} • ${pct}% • ${chancesLeft}/2 Chances Left</span>
        <h3 class="dock-title">🏁 Polygon Dash Race (${isOne ? '1P Solo' : '2P Race'})</h3>
        ${winnerBannerHtml}
        <p class="dock-prompt" style="font-size:13px">
          ${
            dr.finished
              ? dr.lost
                ? `<strong>OUT OF HEARTS!</strong> ${
                    chancesLeft > 0
                      ? `You still have <strong>${chancesLeft}/2 Chance</strong> left on this level!`
                      : '0/2 Chances left — complete another Geometry Level for 2 new chances!'
                  }`
                : `<strong>FINISH LINE CROSSED in ${dr.finishTime.toFixed(1)}s!</strong> Earned <strong>+${dr.ticketsEarned} Bonus Tickets</strong> &amp; cleared <strong>${dr.syncClears}/${dr.syncTotal}</strong> ${isOne ? 'Bonus' : 'Sync'} Gates!`
              : isOne
              ? `${dr.track.subtitle} Jump through yellow BONUS GATES for +20 🎟️!`
              : `${dr.track.subtitle} Jump TOGETHER through yellow SYNC GATES for +20 🎟️!`
          }
        </p>
        <div class="selected-ride-bar" style="background:#fff6d6;border-color:#c98a09;color:#6b4300">
          <span>Hearts: ${heartsHtml}</span>
          <span>⚡ ${isOne ? 'Bonus' : 'Syncs'}: ${dr.syncClears}/${dr.syncTotal}</span>
        </div>
        <div class="selected-ride-bar ${winner === 1 || winner === 'tie' ? 'winner-highlight' : ''}" style="background:#ffe7e5;border-color:#c4362f;color:#7a1c17">
          <span><strong>${winner === 1 || winner === 'tie' ? '👑 ' : ''}P1</strong>: <strong>${dr.p1.score} pts</strong> • ⭐ ${dr.p1.orbs} • 🔥 ${dr.p1.bestStreak}</span>
        </div>
        ${
          isOne
            ? ''
            : `<div class="selected-ride-bar ${winner === 2 || winner === 'tie' ? 'winner-highlight' : ''}">
                <span><strong>${winner === 2 || winner === 'tie' ? '👑 ' : ''}P2</strong>: <strong>${dr.p2.score} pts</strong> • ⭐ ${dr.p2.orbs} • 🔥 ${dr.p2.bestStreak}</span>
              </div>`
        }
        <div class="feedback-box visible ${dr.finished ? (dr.lost ? 'bad' : 'good') : 'info'}">
          Race Earnings: <strong>+${dr.ticketsEarned} 🎟️</strong>${this.rushActive ? ' (⚡ 2x RUSH!)' : ''} • <strong>${chancesLeft}/2</strong> Chances Left
        </div>
        ${
          dr.finished
            ? `
              <div class="action-row">
                ${
                  chancesLeft > 0
                    ? `<button id="btn-dash-retry" class="btn btn-coral" style="flex:1">🏁 Race Again (${chancesLeft}/2 Left)</button>`
                    : ''
                }
                <button id="btn-dash-next" class="btn btn-mint" style="flex:1">${allFour ? 'Park Builder' : `Level ${nextLevel}`}</button>
              </div>
              <div class="action-row">
                <button id="btn-dash-booth" class="btn btn-gold btn-sm" style="flex:1">🎯 Reflex Booth</button>
                <button id="btn-dash-hub" class="btn btn-cream btn-sm">Map</button>
              </div>
            `
            : `
              <div class="action-row">
                <button id="btn-p1-jump" class="btn btn-coral" style="flex:1">${isOne ? 'JUMP! (Space / W)' : 'P1 JUMP!'}</button>
                ${isOne ? '' : '<button id="btn-p2-jump" class="btn btn-teal" style="flex:1">P2 JUMP!</button>'}
              </div>
              <div class="action-row">
                <button id="btn-dash-hub" class="btn btn-cream btn-sm" style="flex:1">Back to Map</button>
              </div>
            `
        }
      `;

      document.getElementById('btn-p1-jump')?.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        audio.unlockAndStartBgm();
        this.dashRace.jump(1, this.getDashCallbacks());
      });
      document.getElementById('btn-p2-jump')?.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        audio.unlockAndStartBgm();
        this.dashRace.jump(2, this.getDashCallbacks());
      });
      document.getElementById('btn-dash-retry')?.addEventListener('click', () => {
        audio.play('correct');
        this.enterLevel(6);
      });
      document.getElementById('btn-dash-next')?.addEventListener('click', () => {
        audio.play('correct');
        this.enterLevel(allFour ? 5 : nextLevel);
      });
      document.getElementById('btn-dash-booth')?.addEventListener('click', () => {
        audio.play('correct');
        this.enterLevel(7);
      });
      document.getElementById('btn-dash-hub')?.addEventListener('click', () => {
        audio.play('click');
        this.openHub();
      });
      return;
    }

    if (this.level === 7) {
      const rb = this.reflexBooth;
      const summary = rb.getSummary();
      const allFour = this.progress.keysEarned.length >= 4;
      const nextLevel = ([1, 2, 3, 4] as const).find((k) => !this.progress.keysEarned.includes(k)) ?? 1;
      const isOne = rb.playerCount === 1;

      if (rb.finished) {
        const w = summary.winner;
        const winBanner = `<div class="winner-dock-banner ${isOne || w === 1 ? 'p1' : w === 2 ? 'p2' : 'tie'}">
          ${
            isOne
              ? '🏆 PLAYER 1 COMPLETE!'
              : w === 1
              ? '🏆 PLAYER 1 WINS!'
              : w === 2
              ? '🏆 PLAYER 2 WINS!'
              : "🤝 IT'S A TIE!"
          }
        </div>`;
        dock.innerHTML = `
          <span class="mission-tag">BOOTH RESULTS • 25s COMPLETE!</span>
          <h3 class="dock-title">🎯 Polygon Pop! Results</h3>
          ${winBanner}
          <div class="feedback-box visible good">
            <strong>${isOne ? 'Final Score' : 'Team Score'}:</strong> ${summary.teamScore} pts<br/>
            <strong>Bonus Tickets Earned:</strong> +${summary.ticketsEarned} 🎟️
          </div>
          <div class="selected-ride-bar" style="background:#fff6d6;border-color:#c98a09;color:#6b4300">
            <span>🎯 Accuracy: <strong>${summary.accuracy}%</strong> (${summary.hits} hits)</span>
            <span>🔥 Best Combo: <strong>${summary.bestCombo}</strong></span>
          </div>
          <div class="selected-ride-bar ${w === 1 || w === 'tie' ? 'winner-highlight' : ''}" style="background:#ffe7e5;border-color:#c4362f;color:#7a1c17">
            <span><strong>${w === 1 || w === 'tie' ? '👑 ' : ''}P1 (Coral):</strong> ${summary.p1Score} pts (${summary.p1Hits} pops)</span>
          </div>
          ${
            isOne
              ? ''
              : `<div class="selected-ride-bar ${w === 2 || w === 'tie' ? 'winner-highlight' : ''}">
                  <span><strong>${w === 2 || w === 'tie' ? '👑 ' : ''}P2 (Teal):</strong> ${summary.p2Score} pts (${summary.p2Hits} pops)</span>
                </div>`
          }
          <div class="action-row">
            <button id="btn-reflex-again" class="btn btn-gold" style="flex:1">🎯 Play Again!</button>
            <button id="btn-reflex-next" class="btn btn-mint btn-sm">${allFour ? 'Park Builder' : `Level ${nextLevel}`}</button>
            <button id="btn-reflex-hub" class="btn btn-cream btn-sm">Hub</button>
          </div>
        `;
      } else {
        const comboMult = rb.getComboMultiplier();
        dock.innerHTML = `
          <span class="mission-tag">MIDWAY REFLEX BOOTH • ⏱ ${rb.timeRemaining.toFixed(1)}s</span>
          <h3 class="dock-title">🎯 Polygon Pop! (${isOne ? '1P' : '2P'})</h3>
          <div class="feedback-box visible info" style="background:#fff6d6;border-color:#c98a09;color:#2b2342">
            <strong>${rb.currentRule.label}</strong><br/>
            <span style="font-size:12px;font-weight:600">${rb.currentRule.shortHint}</span>
          </div>
          <div class="selected-ride-bar" style="background:#f3eaff;border-color:#6d28d9;color:#3b147a">
            <span>${isOne ? 'Score' : 'Team Score'}: <strong>${rb.teamScore}</strong></span>
            <span>🔥 Combo: <strong>x${comboMult}</strong> (${rb.combo})</span>
          </div>
          <div class="selected-ride-bar" style="background:#ffe7e5;border-color:#c4362f;color:#7a1c17">
            <span><strong>P1</strong>: ${rb.p1Score} pts (${rb.p1Hits} pops)</span>
            ${isOne ? '' : `<span><strong>P2</strong>: ${rb.p2Score} pts (${rb.p2Hits} pops)</span>`}
          </div>
          <div class="feedback-box visible good">
            Bonus Tickets: <strong>+${rb.ticketsEarned} 🎟️</strong>${this.rushActive ? ' (⚡ 2x RUSH!)' : ''} • ⭐ 3x Stars!
          </div>
          <div class="action-row">
            <button id="btn-reflex-again" class="btn btn-cream btn-sm" style="flex:1">Restart Round</button>
            <button id="btn-reflex-hub" class="btn btn-cream btn-sm">Back to Hub</button>
          </div>
        `;
      }

      document.getElementById('btn-reflex-again')?.addEventListener('click', () => {
        audio.play('correct');
        this.reflexBooth.reset(this.playerMode);
        this.reflexDockTimer = 0;
        this.renderDock();
      });
      document.getElementById('btn-reflex-next')?.addEventListener('click', () => {
        audio.play('correct');
        this.enterLevel(allFour ? 5 : nextLevel);
      });
      document.getElementById('btn-reflex-hub')?.addEventListener('click', () => {
        audio.play('click');
        this.openHub();
      });
      return;
    }

    if (this.level === 8) {
      const dp = this.duckPond;
      const summary = dp.getSummary();
      const allFour = this.progress.keysEarned.length >= 4;
      const nextLevel = ([1, 2, 3, 4] as const).find((k) => !this.progress.keysEarned.includes(k)) ?? 1;
      const isOne = dp.playerCount === 1;

      if (dp.finished) {
        const w = summary.winner;
        const winBanner = `<div class="winner-dock-banner ${isOne || w === 1 ? 'p1' : w === 2 ? 'p2' : 'tie'}">
          ${
            isOne
              ? '🏆 DUCK POND COMPLETE!'
              : w === 1
              ? '🏆 PLAYER 1 WINS!'
              : w === 2
              ? '🏆 PLAYER 2 WINS!'
              : "🤝 IT'S A TIE!"
          }
        </div>`;
        dock.innerHTML = `
          <span class="mission-tag">DUCK POND RESULTS • 45s COMPLETE!</span>
          <h3 class="dock-title">🦆 Duck Pond Summary</h3>
          ${winBanner}
          <div class="feedback-box visible good">
            <strong>${isOne ? 'Final Score' : 'Team Score'}:</strong> ${summary.teamScore} pts<br/>
            <strong>Bonus Tickets Earned:</strong> +${summary.ticketsEarned} 🎟️
          </div>
          <div class="selected-ride-bar" style="background:#e2f9ff;border-color:#137676;color:#104f57">
            <span>🦆 Matches: <strong>${summary.matches}</strong> (${summary.accuracy}%)</span>
            <span>🔥 Best Streak: <strong>${summary.bestStreak}</strong></span>
          </div>
          <div class="selected-ride-bar ${w === 1 || w === 'tie' ? 'winner-highlight' : ''}" style="background:#ffe7e5;border-color:#c4362f;color:#7a1c17">
            <span><strong>${w === 1 || w === 'tie' ? '👑 ' : ''}P1 (Coral):</strong> ${summary.p1Score} pts (${summary.p1Matches} matches)</span>
          </div>
          ${
            isOne
              ? ''
              : `<div class="selected-ride-bar ${w === 2 || w === 'tie' ? 'winner-highlight' : ''}">
                  <span><strong>${w === 2 || w === 'tie' ? '👑 ' : ''}P2 (Teal):</strong> ${summary.p2Score} pts (${summary.p2Matches} matches)</span>
                </div>`
          }
          <div class="action-row">
            <button id="btn-duck-again" class="btn btn-teal" style="flex:1">🦆 Play Again!</button>
            <button id="btn-duck-next" class="btn btn-mint btn-sm">${allFour ? 'Park Builder' : `Level ${nextLevel}`}</button>
            <button id="btn-duck-hub" class="btn btn-cream btn-sm">Hub</button>
          </div>
        `;
      } else {
        dock.innerHTML = `
          <span class="mission-tag">DUCK POND • ⏱ ${dp.timeRemaining.toFixed(1)}s • ROUND ${dp.roundNumber}</span>
          <h3 class="dock-title">🦆 Carnival Duck Pond (${isOne ? '1P' : '2P'})</h3>
          <div class="feedback-box visible info" style="background:#fff6d6;border-color:#c98a09;color:#2b2342">
            <strong>Target: ${dp.currentPrompt.title}</strong><br/>
            <span style="font-size:12px;font-weight:600">Click/tap floating ducks (or press Space/Enter) to flip them and reveal hidden polygon badges!</span>
          </div>
          <div class="selected-ride-bar" style="background:#e2f9ff;border-color:#137676;color:#104f57">
            <span>🦆 Matches: <strong>${dp.matches}</strong></span>
            <span>🔥 Streak: <strong>${dp.streak}</strong></span>
          </div>
          <div class="selected-ride-bar" style="background:#ffe7e5;border-color:#c4362f;color:#7a1c17">
            <span><strong>P1</strong>: ${dp.p1Score} pts (${dp.p1Matches})</span>
            ${isOne ? '' : `<span><strong>P2</strong>: ${dp.p2Score} pts (${dp.p2Matches})</span>`}
          </div>
          <div class="feedback-box visible good">
            Bonus Tickets: <strong>+${dp.ticketsEarned} 🎟️</strong>${this.rushActive ? ' (⚡ 2x RUSH!)' : ''}
          </div>
          <div class="action-row">
            <button id="btn-duck-again" class="btn btn-cream btn-sm" style="flex:1">Restart Pond</button>
            <button id="btn-duck-hub" class="btn btn-cream btn-sm">Back to Hub</button>
          </div>
        `;
      }

      document.getElementById('btn-duck-again')?.addEventListener('click', () => {
        audio.play('correct');
        this.duckPond.reset(this.playerMode);
        this.duckDockTimer = 0;
        this.renderDock();
      });
      document.getElementById('btn-duck-next')?.addEventListener('click', () => {
        audio.play('correct');
        this.enterLevel(allFour ? 5 : nextLevel);
      });
      document.getElementById('btn-duck-hub')?.addEventListener('click', () => {
        audio.play('click');
        this.openHub();
      });
      return;
    }

    if (this.level === 9) {
      const rt = this.ringToss;
      const summary = rt.getSummary();
      const allFour = this.progress.keysEarned.length >= 4;
      const nextLevel = ([1, 2, 3, 4] as const).find((k) => !this.progress.keysEarned.includes(k)) ?? 1;
      const isOne = rt.playerCount === 1;

      if (rt.finished) {
        const w = summary.winner;
        const winBanner = `<div class="winner-dock-banner ${isOne || w === 1 ? 'p1' : w === 2 ? 'p2' : 'tie'}">
          ${
            isOne
              ? '🏆 RING TOSS COMPLETE!'
              : w === 1
              ? '🏆 PLAYER 1 WINS!'
              : w === 2
              ? '🏆 PLAYER 2 WINS!'
              : "🤝 IT'S A TIE!"
          }
        </div>`;
        dock.innerHTML = `
          <span class="mission-tag">RING TOSS RESULTS • 45s COMPLETE!</span>
          <h3 class="dock-title">⭕ Ring Toss Summary</h3>
          ${winBanner}
          <div class="feedback-box visible good">
            <strong>${isOne ? 'Final Score' : 'Team Score'}:</strong> ${summary.teamScore} pts<br/>
            <strong>Bonus Tickets Earned:</strong> +${summary.ticketsEarned} 🎟️
          </div>
          <div class="selected-ride-bar" style="background:#f3eaff;border-color:#6d28d9;color:#3b147a">
            <span>⭕ Ringers: <strong>${summary.ringers}</strong> (${summary.accuracy}%)</span>
            <span>🔥 Best Streak: <strong>${summary.bestStreak}</strong></span>
          </div>
          <div class="selected-ride-bar ${w === 1 || w === 'tie' ? 'winner-highlight' : ''}" style="background:#ffe7e5;border-color:#c4362f;color:#7a1c17">
            <span><strong>${w === 1 || w === 'tie' ? '👑 ' : ''}P1 (Coral):</strong> ${summary.p1Score} pts (${summary.p1Ringers} ringers)</span>
          </div>
          ${
            isOne
              ? ''
              : `<div class="selected-ride-bar ${w === 2 || w === 'tie' ? 'winner-highlight' : ''}">
                  <span><strong>${w === 2 || w === 'tie' ? '👑 ' : ''}P2 (Teal):</strong> ${summary.p2Score} pts (${summary.p2Ringers} ringers)</span>
                </div>`
          }
          <div class="action-row">
            <button id="btn-ring-again" class="btn btn-mint" style="flex:1">⭕ Play Again!</button>
            <button id="btn-ring-next" class="btn btn-gold btn-sm">${allFour ? 'Park Builder' : `Level ${nextLevel}`}</button>
            <button id="btn-ring-hub" class="btn btn-cream btn-sm">Hub</button>
          </div>
        `;
      } else {
        dock.innerHTML = `
          <span class="mission-tag">RING TOSS • ⏱ ${rt.timeRemaining.toFixed(1)}s • ROUND ${rt.roundNumber}</span>
          <h3 class="dock-title">⭕ Carnival Ring Toss (${isOne ? '1P' : '2P'})</h3>
          <div class="feedback-box visible info" style="background:#f3eaff;border-color:#6d28d9;color:#2b2342">
            <strong>Clue: ${rt.currentPrompt.text}</strong><br/>
            <span style="font-size:12px;font-weight:600">Aim at the (x, y) stake on the grid and click/tap (or Space/Enter) to toss a glowing ring!</span>
          </div>
          <div class="selected-ride-bar" style="background:#fff6d6;border-color:#c98a09;color:#6b4300">
            <span>⭕ Ringers: <strong>${rt.ringers}</strong></span>
            <span>🔥 Streak: <strong>${rt.streak}</strong></span>
          </div>
          <div class="selected-ride-bar" style="background:#ffe7e5;border-color:#c4362f;color:#7a1c17">
            <span><strong>P1</strong>: ${rt.p1Score} pts (${rt.p1Ringers})</span>
            ${isOne ? '' : `<span><strong>P2</strong>: ${rt.p2Score} pts (${rt.p2Ringers})</span>`}
          </div>
          <div class="feedback-box visible good">
            Bonus Tickets: <strong>+${rt.ticketsEarned} 🎟️</strong>${this.rushActive ? ' (⚡ 2x RUSH!)' : ''}
          </div>
          <div class="action-row">
            <button id="btn-ring-again" class="btn btn-cream btn-sm" style="flex:1">Restart Toss</button>
            <button id="btn-ring-hub" class="btn btn-cream btn-sm">Back to Hub</button>
          </div>
        `;
      }

      document.getElementById('btn-ring-again')?.addEventListener('click', () => {
        audio.play('correct');
        this.ringToss.reset(this.playerMode);
        this.ringDockTimer = 0;
        this.renderDock();
      });
      document.getElementById('btn-ring-next')?.addEventListener('click', () => {
        audio.play('correct');
        this.enterLevel(allFour ? 5 : nextLevel);
      });
      document.getElementById('btn-ring-hub')?.addEventListener('click', () => {
        audio.play('click');
        this.openHub();
      });
    }
  }

  private handleExtraCardClick(extraId: string): void {
    const def = getAttractionDef(extraId);
    const cost = def.cost ?? 25;
    const owned = this.ownedExtras[extraId] ?? 0;

    // If player already owns at least 1 and this extra is NOT currently selected, select it without buying another
    if (owned > 0 && this.selectedAttractionId !== extraId) {
      this.selectedAttractionId = extraId;
      this.parkRemoveMode = false;
      audio.play('click');
      this.setFeedback(
        `${def.name} selected (${owned} in bag)! Click the grid to place it, or click again to buy +1 for ${cost} Tickets.`,
        'info'
      );
      this.syncWindowState();
      return;
    }

    // Otherwise purchase 1 unit if player has enough tickets
    if (this.progress.tickets < cost) {
      audio.play('wrong');
      if (owned > 0) {
        this.selectedAttractionId = extraId;
        this.parkRemoveMode = false;
        this.setFeedback(
          `You have ${owned} ${def.name} ready to place! Earn ${cost - this.progress.tickets} more Tickets to buy another.`,
          'info'
        );
      } else {
        this.setFeedback(
          `Need ${cost} Tickets for ${def.name} (you have ${this.progress.tickets}). Complete challenges or earn Park Visitor Tickets!`,
          'bad'
        );
      }
      this.syncWindowState();
      return;
    }

    this.progress.tickets -= cost;
    this.ownedExtras[extraId] = owned + 1;
    this.selectedAttractionId = extraId;
    this.parkRemoveMode = false;
    this.updateTopHud();
    this.save();
    audio.playPurchase();
    this.vfx.spawnBurst(this.width * 0.72, this.height * 0.35, 16, ['#ffd166', '#2eb872', '#ffffff']);
    this.vfx.spawnFloatingText(this.width * 0.72, this.height * 0.3, `-${cost} 🎟️`, '#ff7b54');
    this.setFeedback(
      `Bought ${def.name}! (${this.ownedExtras[extraId]} in bag) — Click or tap the park grid to place it!`,
      'good'
    );
    this.syncWindowState();
  }

  private returnPlacedItemIfExtra(item: PlacedAttraction): void {
    const def = getAttractionDef(item.defId);
    if (def.isExtra) {
      this.ownedExtras[item.defId] = (this.ownedExtras[item.defId] ?? 0) + 1;
    }
  }

  private mountChoices(choices: string[], correctIdx: number, onCorrect: (idx: number) => void): void {
    const container = document.getElementById('dock-choices');
    if (!container) return;
    const letters = ['A', 'B', 'C', 'D', 'E'];
    choices.forEach((label, idx) => {
      const btn = document.createElement('button');
      btn.className = 'choice-btn';
      btn.innerHTML = `<span class="choice-letter">${letters[idx] ?? idx + 1}</span><span>${label}</span>`;
      btn.addEventListener('click', () => {
        if (idx === correctIdx) {
          audio.play('correct');
          btn.classList.add('correct');
          onCorrect(idx);
        } else {
          audio.play('wrong');
          btn.classList.add('wrong');
          this.setFeedback('Not quite! Check the Hint Compass if you need a clue.', 'bad');
        }
      });
      container.appendChild(btn);
    });
  }

  private mountQuestion(q: QuestionSpec, onCorrect: () => void): void {
    const container = document.getElementById('dock-choices');
    if (!container) return;

    if (q.type === 'mcq') {
      this.mountChoices(q.choices, q.correctIndex, () => onCorrect());
      return;
    }

    if (q.type === 'true_false') {
      const grid = document.createElement('div');
      grid.className = 'tf-grid';
      const opts: { label: string; val: boolean }[] = [
        { label: '✓ TRUE', val: true },
        { label: '✗ FALSE', val: false },
      ];
      opts.forEach((o) => {
        const btn = document.createElement('button');
        btn.className = 'choice-btn tf-btn';
        btn.textContent = o.label;
        btn.addEventListener('click', () => {
          if (o.val === q.correctAnswer) {
            audio.play('correct');
            btn.classList.add('correct');
            onCorrect();
          } else {
            audio.play('wrong');
            btn.classList.add('wrong');
            this.setFeedback('Not quite! Re-read the statement or tap Hint Compass for a clue.', 'bad');
          }
        });
        grid.appendChild(btn);
      });
      container.appendChild(grid);
      return;
    }

    if (q.type === 'numeric') {
      const row = document.createElement('div');
      row.className = 'num-input-row';

      const input = document.createElement('input');
      input.type = 'number';
      input.inputMode = 'decimal';
      input.className = 'num-input';
      input.placeholder = q.placeholder ?? 'Type number...';
      input.setAttribute('aria-label', 'Numeric answer');

      const unitBadge = document.createElement('span');
      unitBadge.className = 'num-unit';
      unitBadge.textContent = q.unit;

      const submitBtn = document.createElement('button');
      submitBtn.className = 'btn btn-mint';
      submitBtn.textContent = 'Check';

      const checkVal = () => {
        const parsed = parseFloat(input.value.trim());
        if (Number.isNaN(parsed)) {
          audio.play('wrong');
          this.setFeedback('Type a number first, then press Check!', 'info');
          return;
        }
        if (Math.abs(parsed - q.correctValue) < 0.01) {
          audio.play('correct');
          onCorrect();
        } else {
          audio.play('wrong');
          this.setFeedback('Not quite! Double-check your math or tap Hint Compass for the formula.', 'bad');
        }
      };

      submitBtn.addEventListener('click', checkVal);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          checkVal();
        }
      });

      row.appendChild(input);
      row.appendChild(unitBadge);
      row.appendChild(submitBtn);
      container.appendChild(row);
      return;
    }

    if (q.type === 'multi_select') {
      const selected = new Set<number>();
      q.options.forEach((opt, idx) => {
        const btn = document.createElement('button');
        btn.className = 'choice-btn';
        btn.innerHTML = `<span class="choice-letter">☐</span><span>${opt}</span>`;
        btn.addEventListener('click', () => {
          audio.play('click');
          if (selected.has(idx)) {
            selected.delete(idx);
            btn.classList.remove('selected');
            btn.querySelector('.choice-letter')!.textContent = '☐';
          } else {
            selected.add(idx);
            btn.classList.add('selected');
            btn.querySelector('.choice-letter')!.textContent = '☑';
          }
        });
        container.appendChild(btn);
      });

      const checkBtn = document.createElement('button');
      checkBtn.className = 'btn btn-mint';
      checkBtn.style.marginTop = '4px';
      checkBtn.textContent = 'Check All Selected';
      checkBtn.addEventListener('click', () => {
        const picked = [...selected].sort((a, b) => a - b);
        const expected = [...q.correctIndices].sort((a, b) => a - b);
        const exact = picked.length === expected.length && picked.every((v, i) => v === expected[i]);
        if (exact) {
          audio.play('correct');
          onCorrect();
        } else {
          audio.play('wrong');
          this.setFeedback('Select EVERY true statement (and none of the false ones)! Check Hint Compass if stuck.', 'bad');
        }
      });
      container.appendChild(checkBtn);
    }
  }

  private checkSymmetry(st: Extract<Level1Stage, { kind: 'symmetry' }>): void {
    const sortedSel = [...this.selectedSymAngles].sort((a, b) => a - b);
    const sortedVal = [...st.validAngles].sort((a, b) => a - b);
    const exact =
      sortedSel.length === sortedVal.length && sortedSel.every((v, i) => v === sortedVal[i]);
    if (exact) {
      audio.play('correct');
      this.vfx.spawnBurst(this.width * 0.35, this.height * 0.48, 22);
      this.subStep = 1;
      this.setFeedback('Awesome! Those 2 lines fold the rectangle cleanly in half. Now explain why!', 'good');
    } else {
      audio.play('wrong');
      this.setFeedback(
        'Check your fold lines! Remember: diagonals of a non-square rectangle do NOT match corners when folded.',
        'bad'
      );
    }
  }

  private rotateSelectedTangram(): void {
    const piece =
      this.tangramPieces.find((p) => p.id === this.selectedTangramId && !p.snapped) ??
      this.tangramPieces.find((p) => !p.snapped);
    if (!piece) return;
    piece.rot = (piece.rot + 90) % 360;
    audio.play('snap', { rate: 1.15 });
    this.trySnapTangramPiece(piece);
  }

  private trySnapTangramPiece(piece: TangramRuntimePiece): void {
    if (piece.snapped) return;
    const d = Math.hypot(piece.gx - piece.targetX, piece.gy - piece.targetY);
    const rotOk = piece.validRots.includes(((piece.rot % 360) + 360) % 360);
    if (d <= 0.72 && rotOk) {
      piece.gx = piece.targetX;
      piece.gy = piece.targetY;
      piece.snapped = true;
      audio.play('snap');
      const t = getDotPaperTransform(this.getBoardRect());
      const sp = dotToScreen(t, piece.gx, piece.gy);
      this.vfx.spawnBurst(sp.x, sp.y, 18);

      // Check if all pieces are snapped
      if (this.tangramPieces.every((p) => p.snapped)) {
        audio.play('correct');
        this.subStep = 1;
        this.setFeedback('All pieces snapped into place! Answer the geometry question to continue.', 'good');
      } else {
        this.renderDock();
      }
    }
  }

  // --- POINTER & CO-OP INTERACTIONS ---
  private handleBoardPointerDown(x: number, y: number): void {
    if (this.screen !== 'playing') return;
    const board = this.getBoardRect();

    // Level 1: Symmetry handles or Congruence cards
    if (this.level === 1 && this.subStep === 0) {
      const st = LEVEL1_STAGES[this.stageIndex];
      if (st.kind === 'symmetry') {
        const handles = getLevel1SymmetryHandles(board, st.candidateAngles);
        for (const h of handles) {
          if (Math.hypot(x - h.x1, y - h.y1) <= 24 || Math.hypot(x - h.x2, y - h.y2) <= 24) {
            if (this.selectedSymAngles.includes(h.angle)) {
              this.selectedSymAngles = this.selectedSymAngles.filter((a) => a !== h.angle);
            } else {
              this.selectedSymAngles.push(h.angle);
            }
            audio.play('snap');
            return;
          }
        }
      } else if (st.kind === 'congruence') {
        const cards = getLevel1CongruenceCards(board);
        for (const c of cards) {
          if (x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) {
            const cand = st.candidates[c.index];
            if (cand.isCongruent) {
              audio.play('correct');
              this.selectedCongruenceIdx = c.index;
              this.vfx.spawnBurst(c.x + c.w / 2, c.y + c.h / 2, 22);
              this.subStep = 1;
              this.setFeedback(`Yes! Shape ${cand.label} is congruent. Now choose the best proof!`, 'good');
            } else {
              audio.play('wrong');
              this.setFeedback(`Shape ${cand.label} is a different size or angle. Try another!`, 'bad');
            }
            return;
          }
        }
      }
      return;
    }

    // Level 2: Coordinate plane click
    if (this.level === 2 && this.subStep === 0) {
      const st = LEVEL2_STAGES[this.stageIndex];
      const t = getCoordPlaneTransform(board, st.gridMin, st.gridMax);
      const coord = screenToCoord(t, x, y);
      if (!coord) return;
      const isTarget = st.targetVertices.some((tv) => tv.x === coord.x && tv.y === coord.y);
      const already = this.plottedCoords.some((p) => p.x === coord.x && p.y === coord.y);
      if (isTarget && !already) {
        this.plottedCoords.push(coord);
        audio.play('snap');
        const sp = coordToScreen(t, coord);
        this.vfx.spawnBurst(sp.x, sp.y, 14);
        const allPlotted = st.targetVertices.every((tv) =>
          this.plottedCoords.some((p) => p.x === tv.x && p.y === tv.y)
        );
        if (allPlotted) {
          audio.play('correct');
          this.subStep = 1;
          this.setFeedback('Polygon constructed! Now answer the coordinate geometry question.', 'good');
        } else {
          this.setFeedback(`Plotted (${coord.x}, ${coord.y})! Keep going!`, 'info');
        }
      } else if (!already) {
        audio.play('wrong');
        this.setFeedback(`(${coord.x}, ${coord.y}) is not one of the target coordinates. Check x then y!`, 'bad');
      }
      return;
    }

    // Level 4: Tangram drag start
    if (this.level === 4 && this.subStep === 0) {
      const t = getDotPaperTransform(board);
      const dotPos = screenToDot(t, x, y);
      // Hit test unsnapped pieces top-down
      for (let i = this.tangramPieces.length - 1; i >= 0; i--) {
        const piece = this.tangramPieces[i];
        if (piece.snapped) continue;
        const sp = dotToScreen(t, piece.gx, piece.gy);
        const poly = transformPoints(piece.vertices, sp.x, sp.y, piece.rot, t.cell);
        if (pointInPolygon({ x, y }, poly)) {
          this.selectedTangramId = piece.id;
          this.draggingTangramId = piece.id;
          this.dragOffsetDot = { x: piece.gx - dotPos.x, y: piece.gy - dotPos.y };
          audio.play('click');
          return;
        }
      }
      return;
    }

    // Level 5: Final Boss Theme Park placement / removal
    // Level 5: Carnival Park Builder placement / select / drag-to-move / removal
    if (this.level === 5) {
      const t = getParkGridTransform(board);
      const existing = hitTestPlacedAttraction(t, this.placedAttractions, x, y);
      if (existing) {
        if (this.parkRemoveMode) {
          this.returnPlacedItemIfExtra(existing);
          this.placedAttractions = this.placedAttractions.filter((p) => p.uid !== existing.uid);
          if (this.selectedPlacedUid === existing.uid) this.selectedPlacedUid = null;
          audio.play('click');
          this.save();
          this.renderDock();
          return;
        }
        // Select existing ride or extra & begin potential drag-to-move
        this.selectedPlacedUid = existing.uid;
        this.draggingPlacedUid = existing.uid;
        this.dragPlacedStartPx = { x, y };
        this.dragPlacedMoved = false;
        audio.play('click');
        this.renderDock();
        return;
      }

      if (this.parkRemoveMode) {
        this.selectedPlacedUid = null;
        this.renderDock();
        return;
      }

      const g = screenToGrid(t, x, y);
      if (g) {
        this.placeParkAttractionAtGrid(g.x, g.y);
      }
      return;
    }

    // Level 6: Polygon Dash Race — click/tap anywhere in 1P mode, or top/bottom lane in 2P mode
    if (this.level === 6) {
      const midY = board.y + 40 + (board.h - 48) / 2;
      if (x >= board.x && x <= board.x + board.w && y >= board.y && y <= board.y + board.h) {
        const lane: 1 | 2 = this.playerMode === 1 ? 1 : y < midY ? 1 : 2;
        this.dashRace.jump(lane, this.getDashCallbacks());
      }
      return;
    }

    // Level 7: Polygon Pop! Reflex Booth — click/tap moves P1 reticle and throws carnival ball
    if (this.level === 7) {
      const play = this.reflexBooth.getPlayArea(board);
      if (x >= board.x && x <= board.x + board.w && y >= board.y && y <= board.y + board.h) {
        this.p1.x = Math.max(play.x + 12, Math.min(play.x + play.w - 12, x));
        this.p1.y = Math.max(play.y + 12, Math.min(play.y + play.h - 12, y));
        this.p1.active = true;
        this.reflexBooth.throwBallAt(1, this.p1.x, this.p1.y, board, this.getReflexCallbacks());
      }
      return;
    }

    // Level 8: Carnival Duck Pond — click/tap moves P1 picker ring and flips floating duck
    if (this.level === 8) {
      const play = this.duckPond.getPlayArea(board);
      if (x >= board.x && x <= board.x + board.w && y >= board.y && y <= board.y + board.h) {
        this.p1.x = Math.max(play.x + 12, Math.min(play.x + play.w - 12, x));
        this.p1.y = Math.max(play.y + 12, Math.min(play.y + play.h - 12, y));
        this.p1.active = true;
        this.duckPond.pickDuckAt(1, this.p1.x, this.p1.y, board, this.rushActive, this.getDuckPondCallbacks());
      }
      return;
    }

    // Level 9: Carnival Ring Toss — click/tap aims P1 coordinate ring and tosses glowing ring
    if (this.level === 9) {
      const play = this.ringToss.getPlayArea(board);
      if (x >= board.x && x <= board.x + board.w && y >= board.y && y <= board.y + board.h) {
        this.p1.x = Math.max(play.x + 12, Math.min(play.x + play.w - 12, x));
        this.p1.y = Math.max(play.y + 12, Math.min(play.y + play.h - 12, y));
        this.p1.active = true;
        this.ringToss.tossRingAt(1, this.p1.x, this.p1.y, board, this.getRingTossCallbacks());
      }
    }
  }

  private placeParkAttractionAtGrid(gx: number, gy: number): void {
    const def = getAttractionDef(this.selectedAttractionId);
    if (!def.isExtra && !isAttractionUnlocked(def, this.progress.keysEarned)) {
      audio.play('wrong');
      return;
    }

    // If placing a Carnival Extra, consume 1 from ownedExtras (or auto-buy if affordable)
    if (def.isExtra) {
      const owned = this.ownedExtras[def.id] ?? 0;
      const cost = def.cost ?? 25;
      if (owned > 0) {
        this.ownedExtras[def.id] = owned - 1;
        if (this.ownedExtras[def.id] <= 0) delete this.ownedExtras[def.id];
      } else if (this.progress.tickets >= cost) {
        this.progress.tickets -= cost;
        this.updateTopHud();
        audio.playPurchase();
        const t = getParkGridTransform(this.getBoardRect());
        const sp = gridToScreen(t, gx, gy);
        this.vfx.spawnFloatingText(sp.x, sp.y - 26, `-${cost} 🎟️`, '#ff7b54');
      } else {
        audio.play('wrong');
        this.setFeedback(
          `Need ${cost} Tickets to buy & place ${def.name} (you have ${this.progress.tickets}).`,
          'bad'
        );
        return;
      }
    }

    const beforeDone = countChecklistDone(evaluateParkChecklist(this.placedAttractions));
    const uid = `ride_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    this.placedAttractions.push({
      uid,
      defId: def.id,
      gx,
      gy,
      rot: this.parkPreviewRot,
    });
    this.selectedPlacedUid = null;
    this.parkPopTimers.set(uid, 0);
    this.parkSnapRings.push({ gx, gy, age: 0, maxAge: 0.45, color: def.color });

    const t = getParkGridTransform(this.getBoardRect());
    const sp = gridToScreen(t, gx, gy);
    this.vfx.spawnBurst(sp.x, sp.y, 18);

    const afterDone = countChecklistDone(evaluateParkChecklist(this.placedAttractions));
    if (afterDone > beforeDone) {
      audio.play('correct');
      this.awardTickets(20, sp);
    } else if (this.rushActive) {
      audio.play('snap');
      this.awardTickets(5, sp);
    } else {
      audio.play('snap');
    }
    this.save();
    this.renderDock();
  }

  private removeParkAttractionAtPoint(x: number, y: number): boolean {
    const t = getParkGridTransform(this.getBoardRect());
    const existing = hitTestPlacedAttraction(t, this.placedAttractions, x, y);
    if (!existing) return false;
    this.returnPlacedItemIfExtra(existing);
    this.placedAttractions = this.placedAttractions.filter((p) => p.uid !== existing.uid);
    if (this.selectedPlacedUid === existing.uid) this.selectedPlacedUid = null;
    if (this.p1.heldPieceId === existing.uid) this.p1.heldPieceId = null;
    if (this.p2.heldPieceId === existing.uid) this.p2.heldPieceId = null;
    audio.play('click');
    this.save();
    this.renderDock();
    return true;
  }

  private handleBoardPointerMove(x: number, y: number): void {
    if (this.screen !== 'playing') return;
    const board = this.getBoardRect();

    if (this.level === 2 && this.subStep === 0) {
      const st = LEVEL2_STAGES[this.stageIndex];
      const t = getCoordPlaneTransform(board, st.gridMin, st.gridMax);
      this.hoverCoord = screenToCoord(t, x, y);
    } else if (this.level === 4 && this.draggingTangramId) {
      const piece = this.tangramPieces.find((p) => p.id === this.draggingTangramId);
      if (piece && !piece.snapped) {
        const t = getDotPaperTransform(board);
        const dotPos = screenToDot(t, x, y);
        piece.gx = Math.max(0.5, Math.min(t.cols - 0.5, dotPos.x + this.dragOffsetDot.x));
        piece.gy = Math.max(0.5, Math.min(t.rows - 0.5, dotPos.y + this.dragOffsetDot.y));
      }
    } else if (this.level === 5) {
      const t = getParkGridTransform(board);
      const g = screenToGrid(t, x, y);
      this.parkHoverGrid = g;

      if (this.draggingPlacedUid && g) {
        if (
          this.dragPlacedStartPx &&
          Math.hypot(x - this.dragPlacedStartPx.x, y - this.dragPlacedStartPx.y) > 8
        ) {
          this.dragPlacedMoved = true;
        }
        if (this.dragPlacedMoved) {
          const item = this.placedAttractions.find((p) => p.uid === this.draggingPlacedUid);
          if (item) {
            item.gx = g.x;
            item.gy = g.y;
          }
        }
      }
    } else if (this.level === 7 || this.level === 8 || this.level === 9) {
      const play =
        this.level === 7
          ? this.reflexBooth.getPlayArea(board)
          : this.level === 8
          ? this.duckPond.getPlayArea(board)
          : this.ringToss.getPlayArea(board);
      if (x >= play.x && x <= play.x + play.w && y >= play.y && y <= play.y + play.h) {
        this.p1.x = Math.max(play.x + 12, Math.min(play.x + play.w - 12, x));
        this.p1.y = Math.max(play.y + 12, Math.min(play.y + play.h - 12, y));
        this.p1.active = true;
      }
    }
  }

  private handleBoardPointerUp(): void {
    if (this.level === 4 && this.draggingTangramId) {
      const piece = this.tangramPieces.find((p) => p.id === this.draggingTangramId);
      this.draggingTangramId = null;
      if (piece && !piece.snapped) {
        piece.gx = Math.round(piece.gx * 2) / 2;
        piece.gy = Math.round(piece.gy * 2) / 2;
        this.trySnapTangramPiece(piece);
      }
    } else if (this.level === 5 && this.draggingPlacedUid) {
      const item = this.placedAttractions.find((p) => p.uid === this.draggingPlacedUid);
      const moved = this.dragPlacedMoved;
      this.draggingPlacedUid = null;
      this.dragPlacedStartPx = null;
      this.dragPlacedMoved = false;
      if (item && moved) {
        const def = getAttractionDef(item.defId);
        this.parkPopTimers.set(item.uid, 0);
        this.parkSnapRings.push({ gx: item.gx, gy: item.gy, age: 0, maxAge: 0.4, color: def.color });
        const t = getParkGridTransform(this.getBoardRect());
        const sp = gridToScreen(t, item.gx, item.gy);
        this.vfx.spawnBurst(sp.x, sp.y, 14);
        audio.play('snap');
        this.save();
        this.renderDock();
      }
    }
  }

  private handleCoopAction(cursor: PlayerCursor): void {
    if (this.screen !== 'playing') return;
    // Level 4: grab/drop tangram piece with keyboard cursor
    if (this.level === 4 && this.subStep === 0) {
      if (cursor.heldPieceId) {
        const piece = this.tangramPieces.find((p) => p.id === cursor.heldPieceId);
        cursor.heldPieceId = null;
        if (piece) {
          piece.gx = Math.round(piece.gx * 2) / 2;
          piece.gy = Math.round(piece.gy * 2) / 2;
          this.trySnapTangramPiece(piece);
        }
        return;
      }
      const t = getDotPaperTransform(this.getBoardRect());
      for (let i = this.tangramPieces.length - 1; i >= 0; i--) {
        const piece = this.tangramPieces[i];
        if (piece.snapped) continue;
        const sp = dotToScreen(t, piece.gx, piece.gy);
        const poly = transformPoints(piece.vertices, sp.x, sp.y, piece.rot, t.cell);
        if (pointInPolygon({ x: cursor.x, y: cursor.y }, poly)) {
          cursor.heldPieceId = piece.id;
          this.selectedTangramId = piece.id;
          audio.play('click');
          return;
        }
      }
    }

    // Level 5: Co-op grab/drop existing ride OR place selected ride
    if (this.level === 5) {
      const t = getParkGridTransform(this.getBoardRect());
      if (cursor.heldPieceId) {
        const item = this.placedAttractions.find((p) => p.uid === cursor.heldPieceId);
        cursor.heldPieceId = null;
        if (item) {
          const def = getAttractionDef(item.defId);
          this.parkPopTimers.set(item.uid, 0);
          this.parkSnapRings.push({ gx: item.gx, gy: item.gy, age: 0, maxAge: 0.4, color: def.color });
          const sp = gridToScreen(t, item.gx, item.gy);
          this.vfx.spawnBurst(sp.x, sp.y, 14);
          audio.play('snap');
          this.save();
          this.renderDock();
        }
        return;
      }

      const existing = hitTestPlacedAttraction(t, this.placedAttractions, cursor.x, cursor.y);
      if (existing) {
        if (this.parkRemoveMode) {
          this.removeParkAttractionAtPoint(cursor.x, cursor.y);
        } else {
          cursor.heldPieceId = existing.uid;
          this.selectedPlacedUid = existing.uid;
          audio.play('click');
          this.renderDock();
        }
        return;
      }

      const g = screenToGrid(t, cursor.x, cursor.y);
      if (g && !this.parkRemoveMode) {
        this.placeParkAttractionAtGrid(g.x, g.y);
      }
      return;
    }

    // Level 7: Polygon Pop! Reflex Booth — P1 (Space/E) or P2 (Enter/Shift) throws carnival ball toward reticle
    if (this.level === 7) {
      this.reflexBooth.throwBallAt(cursor.id, cursor.x, cursor.y, this.getBoardRect(), this.getReflexCallbacks());
      return;
    }

    // Level 8: Carnival Duck Pond — P1 (Space/E) or P2 (Enter/Shift) picks & flips floating duck
    if (this.level === 8) {
      this.duckPond.pickDuckAt(
        cursor.id,
        cursor.x,
        cursor.y,
        this.getBoardRect(),
        this.rushActive,
        this.getDuckPondCallbacks()
      );
      return;
    }

    // Level 9: Carnival Ring Toss — P1 (Space/E) or P2 (Enter/Shift) tosses glowing ring onto coordinate grid
    if (this.level === 9) {
      this.ringToss.tossRingAt(cursor.id, cursor.x, cursor.y, this.getBoardRect(), this.getRingTossCallbacks());
      return;
    }

    this.handleBoardPointerDown(cursor.x, cursor.y);
  }

  private handleCoopRotate(cursor: PlayerCursor): void {
    if (this.screen !== 'playing') return;
    if (this.level === 4 && this.subStep === 0) {
      if (cursor.heldPieceId) {
        this.selectedTangramId = cursor.heldPieceId;
      }
      this.rotateSelectedTangram();
    } else if (this.level === 5) {
      const targetUid = cursor.heldPieceId ?? this.selectedPlacedUid;
      if (targetUid) {
        const item = this.placedAttractions.find((p) => p.uid === targetUid);
        if (item) {
          item.rot = (item.rot + 90) % 360;
          this.parkPopTimers.set(item.uid, 0);
          this.save();
        }
      }
      this.parkPreviewRot = (this.parkPreviewRot + 90) % 360;
      audio.play('snap');
      this.renderDock();
    }
  }

  private handleCoopRemove(cursor: PlayerCursor): void {
    if (this.screen !== 'playing' || this.level !== 5) return;
    if (cursor.heldPieceId) {
      const uid = cursor.heldPieceId;
      cursor.heldPieceId = null;
      const removed = this.placedAttractions.find((p) => p.uid === uid);
      if (removed) this.returnPlacedItemIfExtra(removed);
      this.placedAttractions = this.placedAttractions.filter((p) => p.uid !== uid);
      if (this.selectedPlacedUid === uid) this.selectedPlacedUid = null;
      audio.play('click');
      this.save();
      this.renderDock();
      return;
    }
    if (this.removeParkAttractionAtPoint(cursor.x, cursor.y)) return;
    if (this.selectedPlacedUid) {
      const removed = this.placedAttractions.find((p) => p.uid === this.selectedPlacedUid);
      if (removed) this.returnPlacedItemIfExtra(removed);
      this.placedAttractions = this.placedAttractions.filter((p) => p.uid !== this.selectedPlacedUid);
      this.selectedPlacedUid = null;
      audio.play('click');
      this.save();
      this.renderDock();
    }
  }

  // --- SIMULATION LOOP ---
  private loop = (now: number): void => {
    const rawDt = (now - this.lastRaf) / 1000;
    this.lastRaf = now;
    const dt = Math.min(0.05, Math.max(0, rawDt));

    if (!this.paused) {
      this.update(dt);
    }
    this.render();
    requestAnimationFrame(this.loop);
  };

  private update(dt: number): void {
    this.time += dt;
    this.parkAnimTime += dt * (this.rushActive ? 2.15 : 1.0);

    // Periodic Ticket Rush Hour lifecycle during active gameplay & Park Builder
    if (this.screen === 'playing') {
      if (this.rushActive) {
        this.rushRemaining -= dt;
        if (this.rushRemaining <= 0) {
          this.stopRushHour(true);
        } else {
          this.updateRushHud();
        }
      } else {
        this.rushCooldown -= dt;
        if (this.rushCooldown <= 0) {
          this.startRushHour(RUSH_DURATION_SEC);
        } else {
          this.updateRushHud();
        }
      }

      // Level 6: Polygon Dash Race simulation
      if (this.level === 6) {
        this.dashRace.update(dt, this.getBoardRect(), this.rushActive, this.getDashCallbacks());
        if (!this.dashRace.finished) {
          this.dashDockTimer += dt;
          if (this.dashDockTimer >= 0.25) {
            this.dashDockTimer = 0;
            this.renderDock();
          }
        }
      }

      // Level 7: Polygon Pop! Reflex Booth simulation
      if (this.level === 7) {
        this.reflexBooth.update(dt, this.getBoardRect(), this.rushActive, this.getReflexCallbacks());
        if (!this.reflexBooth.finished) {
          this.reflexDockTimer += dt;
          if (this.reflexDockTimer >= 0.2) {
            this.reflexDockTimer = 0;
            this.renderDock();
          }
        }
      }

      // Level 8: Carnival Duck Pond simulation
      if (this.level === 8) {
        this.duckPond.update(dt, this.getBoardRect(), this.rushActive, this.getDuckPondCallbacks());
        if (!this.duckPond.finished) {
          this.duckDockTimer += dt;
          if (this.duckDockTimer >= 0.2) {
            this.duckDockTimer = 0;
            this.renderDock();
          }
        }
      }

      // Level 9: Carnival Ring Toss simulation
      if (this.level === 9) {
        this.ringToss.update(dt, this.getBoardRect(), this.rushActive, this.getRingTossCallbacks());
        if (!this.ringToss.finished) {
          this.ringDockTimer += dt;
          if (this.ringDockTimer >= 0.2) {
            this.ringDockTimer = 0;
            this.renderDock();
          }
        }
      }

      // Passive Park Visitor Tickets in Carnival Park Builder when at least 1 ride is placed
      if (this.level === 5 && this.placedAttractions.length > 0) {
        this.parkIncomeTimer -= dt * (this.rushActive ? 2.0 : 1.0);
        if (this.parkIncomeTimer <= 0) {
          this.parkIncomeTimer = 4.5;
          const rideCount = this.placedAttractions.filter((p) => !getAttractionDef(p.defId).isExtra).length;
          const baseYield = Math.min(15, 5 + rideCount * 2);
          const pick = this.placedAttractions[Math.floor(Math.random() * this.placedAttractions.length)];
          const t = getParkGridTransform(this.getBoardRect());
          const sp = gridToScreen(t, pick.gx, pick.gy);
          this.awardTickets(baseYield, sp);
          if (this.parkTab === 'extras') {
            this.renderDock();
          }
        }
      }
    } else if (this.screen === 'celebration') {
      // Periodic celebratory crowd cheer swells during Grand Opening
      this.celebrationCheerTimer -= dt;
      if (this.celebrationCheerTimer <= 0) {
        this.celebrationCheerTimer = 6.0;
        audio.playGrandOpeningCheer();
      }
    }

    // Advance Park Builder snap rings & pop-in timers
    for (let i = this.parkSnapRings.length - 1; i >= 0; i--) {
      this.parkSnapRings[i].age += dt;
      if (this.parkSnapRings[i].age >= this.parkSnapRings[i].maxAge) {
        this.parkSnapRings.splice(i, 1);
      }
    }
    for (const [uid, age] of this.parkPopTimers.entries()) {
      const next = age + dt;
      if (next >= 0.3) this.parkPopTimers.delete(uid);
      else this.parkPopTimers.set(uid, next);
    }

    // 2-player cursor / reticle movement (Levels 1-5 & 7-9)
    if (this.screen === 'playing' && this.level !== 6) {
      const isBooth = this.level === 7 || this.level === 8 || this.level === 9;
      const speed = isBooth ? 450 : 340;
      const boothPlay =
        this.level === 7
          ? this.reflexBooth.getPlayArea(this.getBoardRect())
          : this.level === 8
          ? this.duckPond.getPlayArea(this.getBoardRect())
          : this.level === 9
          ? this.ringToss.getPlayArea(this.getBoardRect())
          : null;
      const moveCursor = (c: PlayerCursor, up: string, down: string, left: string, right: string) => {
        let dx = 0;
        let dy = 0;
        if (this.keysDown.has(up)) dy -= 1;
        if (this.keysDown.has(down)) dy += 1;
        if (this.keysDown.has(left)) dx -= 1;
        if (this.keysDown.has(right)) dx += 1;
        if (dx !== 0 || dy !== 0) {
          const len = Math.hypot(dx, dy);
          if (boothPlay) {
            c.x = Math.max(boothPlay.x + 14, Math.min(boothPlay.x + boothPlay.w - 14, c.x + (dx / len) * speed * dt));
            c.y = Math.max(boothPlay.y + 14, Math.min(boothPlay.y + boothPlay.h - 14, c.y + (dy / len) * speed * dt));
          } else {
            c.x = Math.max(20, Math.min(this.width - 20, c.x + (dx / len) * speed * dt));
            c.y = Math.max(60, Math.min(this.height - 20, c.y + (dy / len) * speed * dt));
          }

          if (this.level === 2 && this.subStep === 0) {
            const st = LEVEL2_STAGES[this.stageIndex];
            const t = getCoordPlaneTransform(this.getBoardRect(), st.gridMin, st.gridMax);
            this.hoverCoord = screenToCoord(t, c.x, c.y);
          } else if (this.level === 5 && c.heldPieceId) {
            const item = this.placedAttractions.find((p) => p.uid === c.heldPieceId);
            if (item) {
              const t = getParkGridTransform(this.getBoardRect());
              const g = screenToGrid(t, c.x, c.y);
              if (g) {
                item.gx = g.x;
                item.gy = g.y;
              }
            }
          }
          if (this.level === 4 && c.heldPieceId) {
            const piece = this.tangramPieces.find((p) => p.id === c.heldPieceId);
            if (piece && !piece.snapped) {
              const t = getDotPaperTransform(this.getBoardRect());
              const d = screenToDot(t, c.x, c.y);
              piece.gx = Math.max(0.5, Math.min(t.cols - 0.5, d.x));
              piece.gy = Math.max(0.5, Math.min(t.rows - 0.5, d.y));
            }
          }
        }
      };
      moveCursor(this.p1, 'KeyW', 'KeyS', 'KeyA', 'KeyD');
      if (this.playerMode === 1) {
        moveCursor(this.p1, 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight');
      } else {
        moveCursor(this.p2, 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight');
      }
    }

    this.vfx.update(dt, this.screen === 'celebration', this.width, this.height, this.rushActive && this.screen === 'playing');
    this.syncWindowState();
  }

  // --- CANVAS RENDER ---
  private render(): void {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);

    // 1. Draw Carnival Park Background (cover aspect ratio)
    if (this.assets?.bg && this.assets.bg.complete && this.assets.bg.naturalWidth > 0) {
      const img = this.assets.bg;
      const scale = Math.max(this.width / img.naturalWidth, this.height / img.naturalHeight);
      const dw = img.naturalWidth * scale;
      const dh = img.naturalHeight * scale;
      const dx = (this.width - dw) / 2;
      const dy = (this.height - dh) / 2;
      ctx.drawImage(img, dx, dy, dw, dh);
    } else {
      const grad = ctx.createLinearGradient(0, 0, 0, this.height);
      grad.addColorStop(0, '#8fd3f4');
      grad.addColorStop(1, '#fff9ec');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    // 2. Ambient floating polygons on Title & Hub screens
    if (this.screen === 'title' || this.screen === 'hub') {
      for (const f of this.floaters) {
        const fx = f.x * this.width;
        const fy = f.y * this.height + Math.sin(this.time * f.speed * 3 + f.phase) * 14;
        const pts = regularPolygonPoints(f.sides, f.size, this.time * 20 * f.speed + f.phase * 40);
        const worldPts = pts.map((p) => ({ x: p.x + fx, y: p.y + fy }));
        ctx.save();
        ctx.globalAlpha = 0.28;
        ctx.fillStyle = f.color;
        ctx.strokeStyle = '#3a2d5c';
        ctx.lineWidth = 2;
        drawPolygonPath(ctx, worldPts);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // 3. Active Level Board (only during playing; during celebration keep the scenic park + open sky!)
    if (this.screen === 'playing') {
      const board = this.getBoardRect();
      if (this.level === 1) {
        renderLevel1Board(
          ctx,
          board,
          LEVEL1_STAGES[this.stageIndex],
          this.selectedSymAngles,
          this.selectedCongruenceIdx,
          this.hintActive,
          this.time
        );
      } else if (this.level === 2) {
        renderLevel2Board(
          ctx,
          board,
          LEVEL2_STAGES[this.stageIndex],
          this.plottedCoords,
          this.hoverCoord,
          this.subStep === 1,
          this.hintActive,
          this.time
        );
      } else if (this.level === 3) {
        renderLevel3Board(ctx, board, LEVEL3_STAGES[this.stageIndex], this.hintActive);
      } else if (this.level === 4) {
        renderLevel4Board(
          ctx,
          board,
          LEVEL4_STAGES[this.stageIndex],
          this.tangramPieces,
          this.selectedTangramId,
          this.hintActive,
          this.time
        );
      } else if (this.level === 5) {
        const t = getParkGridTransform(board);
        const ghosts: ParkGhostPreview[] = [];
        const selDef = getAttractionDef(this.selectedAttractionId);
        const selReady = selDef.isExtra
          ? (this.ownedExtras[selDef.id] ?? 0) > 0 || this.progress.tickets >= (selDef.cost ?? 25)
          : isAttractionUnlocked(selDef, this.progress.keysEarned);

        if (selReady && !this.parkRemoveMode) {
          if (this.parkHoverGrid) {
            ghosts.push({
              defId: this.selectedAttractionId,
              gx: this.parkHoverGrid.x,
              gy: this.parkHoverGrid.y,
              rot: this.parkPreviewRot,
            });
          }
          const activeCursors = this.playerMode === 1 ? [this.p1] : [this.p1, this.p2];
          for (const c of activeCursors) {
            if (!c.active || c.heldPieceId) continue;
            const g = screenToGrid(t, c.x, c.y);
            if (g) {
              ghosts.push({
                defId: this.selectedAttractionId,
                gx: g.x,
                gy: g.y,
                rot: this.parkPreviewRot,
                label: c.label,
                accentColor: c.color,
              });
            }
          }
        }

        renderParkGrid(ctx, board, this.placedAttractions, {
          selectedDefId: this.selectedAttractionId,
          previewRot: this.parkPreviewRot,
          selectedPlacedUid: this.selectedPlacedUid,
          draggingUid: this.draggingPlacedUid ?? this.p1.heldPieceId ?? this.p2.heldPieceId,
          removeMode: this.parkRemoveMode,
          ghosts,
          snapRings: this.parkSnapRings,
          popTimers: this.parkPopTimers,
          time: this.time,
          animTime: this.parkAnimTime,
          keysEarnedCount: this.progress.keysEarned.length,
          rushActive: this.rushActive,
        });
      } else if (this.level === 6) {
        this.dashRace.render(ctx, board, this.rushActive);
      } else if (this.level === 7) {
        this.reflexBooth.render(ctx, board, this.rushActive);
      } else if (this.level === 8) {
        this.duckPond.render(ctx, board, this.rushActive);
      } else if (this.level === 9) {
        const aimCoords: { player: 1 | 2; coord: Point; color: string }[] = [];
        const activeCursors = this.playerMode === 1 ? [this.p1] : [this.p1, this.p2];
        for (const c of activeCursors) {
          if (!c.active) continue;
          const coord = this.ringToss.screenToNearestCoord(board, c.x, c.y);
          if (coord) {
            aimCoords.push({ player: c.id, coord, color: c.color });
          }
        }
        this.ringToss.render(ctx, board, this.rushActive, aimCoords);
      }

      // Draw Hint Compass badge in corner of board when active
      if (this.hintActive && this.assets?.compass && this.assets.compass.complete) {
        ctx.save();
        const cx = board.x + board.w - 38;
        const cy = board.y + 68;
        ctx.translate(cx, cy);
        ctx.rotate(Math.sin(this.time * 4) * 0.25);
        ctx.drawImage(this.assets.compass, -24, -24, 48, 48);
        ctx.restore();
      }

      // Draw P1 & (if 2P) P2 Cursors / Carnival Booth Indicators (Levels 1-5 & 7-9)
      const hideBoothCursors =
        (this.level === 7 && this.reflexBooth.finished) ||
        (this.level === 8 && this.duckPond.finished) ||
        (this.level === 9 && this.ringToss.finished);
      if (this.level !== 6 && !hideBoothCursors) {
        const activeCursors = this.playerMode === 1 ? [this.p1] : [this.p1, this.p2];
        for (const c of activeCursors) {
          if (!c.active) continue;
          ctx.save();
          if (this.level === 7 || this.level === 8 || this.level === 9) {
            // Friendly glowing dashed carnival ring indicator with inner star
            const cdFrac =
              this.level === 7
                ? this.reflexBooth.getCooldownFraction(c.id)
                : this.level === 9
                ? this.ringToss.getCooldownFraction(c.id)
                : 0;
            const pulse = Math.sin(this.time * 6 + c.id * 1.7) * 1.2;
            const ringRad = 19 + pulse;
            const spin = this.time * (c.id === 1 ? 0.9 : -0.9);
            const glowFill = c.id === 1 ? 'rgba(233, 79, 71, 0.16)' : 'rgba(28, 155, 155, 0.16)';

            // Soft glowing landing pad fill
            ctx.save();
            ctx.shadowColor = c.color;
            ctx.shadowBlur = 12;
            ctx.fillStyle = glowFill;
            ctx.beginPath();
            ctx.arc(c.x, c.y, ringRad, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();

            // Rotating dashed carnival ring (white backing + player color)
            ctx.save();
            ctx.translate(c.x, c.y);
            ctx.rotate(spin);
            ctx.lineCap = 'round';
            ctx.setLineDash([7, 6]);

            ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
            ctx.lineWidth = 5.5;
            ctx.beginPath();
            ctx.arc(0, 0, ringRad, 0, Math.PI * 2);
            ctx.stroke();

            ctx.strokeStyle = c.color;
            ctx.lineWidth = 3.2;
            ctx.beginPath();
            ctx.arc(0, 0, ringRad, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();

            // Quick throw-cooldown recharge arc
            if (cdFrac > 0.02) {
              ctx.strokeStyle = '#ffd166';
              ctx.lineWidth = 3.5;
              ctx.lineCap = 'round';
              ctx.beginPath();
              ctx.arc(c.x, c.y, ringRad + 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - cdFrac));
              ctx.stroke();
            }

            // Friendly bouncing inner carnival star marking the landing center
            const starScale = 1 + Math.sin(this.time * 7.5 + c.id) * 0.1;
            const starPts = starPolygonPoints(5, 7.6 * starScale, 3.6 * starScale, -90 + Math.sin(this.time * 3 + c.id) * 14);
            ctx.save();
            ctx.translate(c.x, c.y);
            ctx.fillStyle = '#ffd166';
            ctx.strokeStyle = c.color;
            ctx.lineWidth = 2;
            drawPolygonPath(ctx, starPts);
            ctx.fill();
            ctx.stroke();

            // Bright center sparkle
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(0, 0, 2, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          } else {
            // Soft pulsing halo when holding a piece/ride
            if (c.heldPieceId) {
              ctx.strokeStyle = '#ffd166';
              ctx.lineWidth = 3;
              ctx.beginPath();
              ctx.arc(c.x, c.y, 18 + Math.sin(this.time * 8) * 2.5, 0, Math.PI * 2);
              ctx.stroke();
            }

            ctx.strokeStyle = c.color;
            ctx.fillStyle = '#ffffff';
            ctx.lineWidth = 3.5;
            ctx.beginPath();
            ctx.arc(c.x, c.y, 13, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();

            // Center marker dot
            ctx.fillStyle = c.color;
            ctx.beginPath();
            ctx.arc(c.x, c.y, 3.5, 0, Math.PI * 2);
            ctx.fill();
          }

          const hintTag =
            this.level === 7
              ? c.id === 1
                ? 'P1 [Space] Throw'
                : 'P2 [Enter/Shift] Throw'
              : c.heldPieceId
              ? c.id === 1
                ? 'P1 [Q↻]'
                : 'P2 [Shift↻]'
              : c.id === 1
              ? 'P1 [Space]'
              : 'P2 [Enter]';
          ctx.font = 'bold 10.5px "Varela Round", sans-serif';
          const tagW = ctx.measureText(hintTag).width + 12;
          ctx.fillStyle = c.color;
          ctx.strokeStyle = '#2b2342';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.roundRect(c.x + 14, c.y - 26, tagW, 19, 7);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(hintTag, c.x + 14 + tagW / 2, c.y - 16.5);
          ctx.restore();
        }
      }
    }

    // 4. Twilight Festival Sky Tint & Glowing Firework Flashes (Grand Opening Finale)
    this.vfx.renderSkyEffects(ctx, this.width, this.height, this.screen === 'celebration');

    // 5. Particles & Fireworks
    this.vfx.render(ctx);
  }
}

new PolygonQuestGame();
