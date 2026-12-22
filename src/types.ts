export type GameScreen = 'title' | 'hub' | 'playing' | 'celebration';

export type LevelId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9; // 1-4 = Challenge Levels, 5 = Park Builder, 6 = Dash Race, 7 = Polygon Pop!, 8 = Duck Pond, 9 = Ring Toss

export interface Point {
  x: number;
  y: number;
}

export interface PlayerCursor {
  id: 1 | 2;
  x: number; // normalized canvas px
  y: number;
  color: string;
  label: string;
  active: boolean;
  heldPieceId: string | null;
}

export interface BoardRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Particle {
  x: number;
  y: number;
  prevX?: number;
  prevY?: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  shape: 'circle' | 'star' | 'poly' | 'spark' | 'glitter';
  rot: number;
  vrot: number;
  gravity?: number;
  drag?: number;
  trail?: boolean;
  twinkle?: boolean;
  secondary?: boolean;
}

export type FireworkPattern = 'peony' | 'double_ring' | 'polygon_star' | 'willow' | 'crackle';

export interface FireworkRocket {
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetY: number;
  color: string;
  secondaryColor: string;
  pattern: FireworkPattern;
  trailTimer: number;
  exploded: boolean;
}

export interface ParkAttractionDef {
  id: string;
  name: string;
  shortLabel?: string;
  category: 'triangle' | 'parallelogram' | 'hexagon' | 'pentagon' | 'octagon' | 'rectangle' | 'star' | 'extra';
  color: string;
  stroke: string;
  symmetric: boolean;
  // Vertices in local grid units around (0,0)
  vertices: Point[];
  badge: string;
  unlockedByKey?: 1 | 2 | 3 | 4;
  isExtra?: boolean;
  cost?: number;
  icon?: string;
}

export interface PlacedAttraction {
  uid: string;
  defId: string;
  gx: number; // grid center x (0..12)
  gy: number; // grid center y (0..8)
  rot: number; // 0, 90, 180, 270
}

export interface ParkChecklist {
  hasTriangleCoaster: boolean;
  hasParallelogramGarden: boolean;
  hasTwoExtraPolygons: boolean;
  hasCongruentPair: boolean;
  hasSymmetricShape: boolean;
}

export interface SaveProgress {
  keysEarned: number[]; // e.g. [1, 2, 3, 4]
  tickets: number;
  stars: number;
  blueprintsUnlocked: string[];
  parkCompleted: boolean;
  grandOpeningCelebrated?: boolean;
  playerMode?: 1 | 2;
  placedAttractions?: PlacedAttraction[];
  ownedExtras?: Record<string, number>;
  dashPasses?: number;
  dashTrackIndex?: number;
}

export interface GameHandle {
  state: {
    screen: GameScreen;
    level: LevelId | 0;
    stageIndex: number;
    playerMode: 1 | 2;
    score: number;
    tickets: number;
    stars: number;
    keys: number[];
    dashPasses: number;
    rushActive: boolean;
    rushRemaining: number;
    rushCooldown: number;
    rushDuration: number;
    hintActive: boolean;
    fireworksActive: boolean;
    parkChecklist?: ParkChecklist;
    placedCount?: number;
    unlockedAttractions?: string[];
    ownedExtras?: Record<string, number>;
    parkTab?: 'rides' | 'extras';
    dashRace?: {
      finished: boolean;
      lost: boolean;
      playerCount: 1 | 2;
      winner: 1 | 2 | 'tie' | null;
      p1Score: number;
      p2Score: number;
      progress: number;
    };
    reflexBooth?: {
      timeRemaining: number;
      teamScore: number;
      p1Score: number;
      p2Score: number;
      winner: 1 | 2 | 'tie' | null;
      combo: number;
      bestCombo: number;
      hits: number;
      accuracy: number;
      ticketsEarned: number;
      ruleLabel: string;
      ruleShifted: boolean;
      finished: boolean;
      targetCount: number;
      activeBalls?: number;
      throws?: number;
    };
    duckPond?: {
      timeRemaining: number;
      teamScore: number;
      p1Score: number;
      p2Score: number;
      winner: 1 | 2 | 'tie' | null;
      matches: number;
      flips: number;
      streak: number;
      bestStreak: number;
      ticketsEarned: number;
      promptTitle: string;
      finished: boolean;
      duckCount: number;
    };
    ringToss?: {
      timeRemaining: number;
      teamScore: number;
      p1Score: number;
      p2Score: number;
      winner: 1 | 2 | 'tie' | null;
      ringers: number;
      tosses: number;
      streak: number;
      bestStreak: number;
      ticketsEarned: number;
      promptText: string;
      targetCoord: { x: number; y: number };
      finished: boolean;
      stakeCount: number;
    };
    player: {
      p1: { x: number; y: number };
      p2: { x: number; y: number };
    };
  };
  sim(seconds: number): void;
  pause(): void;
  resume(): void;
  startLevel(level: LevelId): void;
  openParkBuilder(): void;
  openReflexBooth(): void;
  openDuckPond(): void;
  openRingToss(): void;
  unlockAllKeys(): void;
  addTickets(amount: number): void;
  triggerRushHour(): void;
  triggerGrandOpening(): void;
  setPlayerMode(mode: 1 | 2): void;
}

declare global {
  interface Window {
    game?: GameHandle;
  }
}
