import type { BoardRect, Point } from './types';
import { drawBoardFrame } from './boardRenderer';
import { drawPolygonPath, regularPolygonPoints, starPolygonPoints } from './geometry';

export type DuckShapeKind =
  | 'right_triangle'
  | 'equilateral_triangle'
  | 'square_16'
  | 'rect_12'
  | 'rhombus'
  | 'trapezoid'
  | 'pentagon'
  | 'hexagon'
  | 'octagon'
  | 'star';

export interface DuckBadgeDef {
  kind: DuckShapeKind;
  name: string;
  sides: number;
  area?: number;
  dimLabel?: string;
  color: string;
  stroke: string;
}

export interface DuckPrompt {
  id: string;
  title: string;
  hint: string;
  silhouetteKind?: DuckShapeKind;
  matches: (badge: DuckBadgeDef) => boolean;
}

export interface PondDuck {
  id: number;
  ring: 0 | 1; // 0 = outer oval, 1 = inner oval
  angle: number; // radians along oval path
  speed: number; // rad/sec
  bobPhase: number;
  facing: 1 | -1;
  badge: DuckBadgeDef;
  state: 'floating' | 'flipping_up' | 'revealed_match' | 'revealed_miss' | 'flipping_down';
  flipProgress: number; // 0 = upright duck, 1 = fully flipped showing badge
  stateTimer: number;
  pickedBy: 1 | 2 | null;
  wobble: number;
}

export interface WaterRipple {
  x: number;
  y: number;
  age: number;
  maxAge: number;
  maxRadius: number;
  color: string;
}

export interface DuckPondCallbacks {
  onFlipStart: (player: 1 | 2, screenX: number, screenY: number) => void;
  onMatch: (
    player: 1 | 2,
    screenX: number,
    screenY: number,
    baseTickets: number,
    pointsEarned: number,
    streak: number,
    shapeName: string
  ) => void;
  onMismatch: (
    player: 1 | 2,
    screenX: number,
    screenY: number,
    revealedLabel: string
  ) => void;
  onFinish: (summary: DuckPondSummary) => void;
}

export interface DuckPondSummary {
  teamScore: number;
  p1Score: number;
  p2Score: number;
  p1Matches: number;
  p2Matches: number;
  winner: 1 | 2 | 'tie';
  matches: number;
  flips: number;
  accuracy: number;
  bestStreak: number;
  ticketsEarned: number;
}

const BADGE_DEFS: Record<DuckShapeKind, DuckBadgeDef> = {
  right_triangle: {
    kind: 'right_triangle',
    name: 'Right Triangle',
    sides: 3,
    area: 10,
    dimLabel: 'b=5 h=4',
    color: '#ff6b6b',
    stroke: '#9b1c1c',
  },
  equilateral_triangle: {
    kind: 'equilateral_triangle',
    name: 'Equilateral △',
    sides: 3,
    color: '#ff9f68',
    stroke: '#9e3e0b',
  },
  square_16: {
    kind: 'square_16',
    name: 'Square (4×4)',
    sides: 4,
    area: 16,
    dimLabel: '4×4',
    color: '#3fa7d6',
    stroke: '#155c7d',
  },
  rect_12: {
    kind: 'rect_12',
    name: 'Rectangle (4×3)',
    sides: 4,
    area: 12,
    dimLabel: '4×3',
    color: '#4ecdc4',
    stroke: '#126e68',
  },
  rhombus: {
    kind: 'rhombus',
    name: 'Rhombus',
    sides: 4,
    color: '#f78fb3',
    stroke: '#992b54',
  },
  trapezoid: {
    kind: 'trapezoid',
    name: 'Trapezoid',
    sides: 4,
    color: '#f5b726',
    stroke: '#9a6700',
  },
  pentagon: {
    kind: 'pentagon',
    name: 'Pentagon',
    sides: 5,
    color: '#9b5de5',
    stroke: '#4d1f8a',
  },
  hexagon: {
    kind: 'hexagon',
    name: 'Hexagon',
    sides: 6,
    color: '#2eb872',
    stroke: '#12663c',
  },
  octagon: {
    kind: 'octagon',
    name: 'Octagon',
    sides: 8,
    color: '#e94f47',
    stroke: '#8c1e18',
  },
  star: {
    kind: 'star',
    name: '5-Point Star',
    sides: 10,
    color: '#ffd166',
    stroke: '#b57400',
  },
};

const ALL_BADGE_KINDS: DuckShapeKind[] = [
  'right_triangle',
  'equilateral_triangle',
  'square_16',
  'rect_12',
  'rhombus',
  'trapezoid',
  'pentagon',
  'hexagon',
  'octagon',
  'star',
];

const DUCK_PROMPTS: DuckPrompt[] = [
  {
    id: 'hexagon',
    title: 'Find the Hexagon (6 sides)',
    hint: 'A hexagon has 6 straight sides and 6 vertices!',
    matches: (b) => b.kind === 'hexagon',
  },
  {
    id: 'right_tri',
    title: 'Find the Right Triangle',
    hint: 'Look for a 3-sided triangle with a square 90° corner!',
    matches: (b) => b.kind === 'right_triangle',
  },
  {
    id: 'area_12',
    title: 'Match Area = 12 sq units',
    hint: 'Check the dimensions! A 4 × 3 rectangle has Area = 4 × 3 = 12 sq units.',
    matches: (b) => b.area === 12,
  },
  {
    id: 'pentagon',
    title: 'Find the Pentagon (5 sides)',
    hint: 'Count 5 equal sides — like a house roof with a flat bottom!',
    matches: (b) => b.kind === 'pentagon',
  },
  {
    id: 'sil_trapezoid',
    title: 'Match this Silhouette!',
    hint: 'Look for a 4-sided trapezoid with one pair of parallel sides!',
    silhouetteKind: 'trapezoid',
    matches: (b) => b.kind === 'trapezoid',
  },
  {
    id: 'area_16',
    title: 'Match Area = 16 sq units',
    hint: 'A 4 × 4 square has Area = 4 × 4 = 16 sq units!',
    matches: (b) => b.area === 16,
  },
  {
    id: 'octagon',
    title: 'Find the Octagon (8 sides)',
    hint: 'An octagon has 8 sides — just like a stop sign!',
    matches: (b) => b.kind === 'octagon',
  },
  {
    id: 'sil_rhombus',
    title: 'Match this Silhouette!',
    hint: 'Look for a diamond-shaped rhombus with 4 equal sides!',
    silhouetteKind: 'rhombus',
    matches: (b) => b.kind === 'rhombus',
  },
  {
    id: 'area_10',
    title: 'Match Area = 10 sq units',
    hint: 'Triangle Area = ½ × base × height = ½ × 5 × 4 = 10 sq units!',
    matches: (b) => b.area === 10,
  },
  {
    id: 'sil_star',
    title: 'Match this Silhouette!',
    hint: 'Look for the bright 5-point carnival star badge!',
    silhouetteKind: 'star',
    matches: (b) => b.kind === 'star',
  },
];

const ROUND_DURATION = 45;

export class DuckPondBooth {
  playerCount: 1 | 2 = 2;
  timeRemaining = ROUND_DURATION;
  elapsed = 0;
  finished = false;
  finishNotified = false;

  teamScore = 0;
  p1Score = 0;
  p2Score = 0;
  p1Matches = 0;
  p2Matches = 0;
  matches = 0;
  flips = 0;
  streak = 0;
  bestStreak = 0;
  ticketsEarned = 0;

  currentPrompt: DuckPrompt = DUCK_PROMPTS[0];
  roundNumber = 1;
  promptFlash = 0;
  private roundTransitionTimer = 0;
  private promptOrder: number[] = [];
  private promptCursor = 0;

  ducks: PondDuck[] = [];
  ripples: WaterRipple[] = [];
  private ambientRippleTimer = 0.6;

  constructor() {
    this.reset(2);
  }

  reset(playerCount: 1 | 2 = this.playerCount): void {
    this.playerCount = playerCount;
    this.timeRemaining = ROUND_DURATION;
    this.elapsed = 0;
    this.finished = false;
    this.finishNotified = false;

    this.teamScore = 0;
    this.p1Score = 0;
    this.p2Score = 0;
    this.p1Matches = 0;
    this.p2Matches = 0;
    this.matches = 0;
    this.flips = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.ticketsEarned = 0;

    this.roundNumber = 1;
    this.roundTransitionTimer = 0;
    this.promptFlash = 0.8;
    this.ripples = [];
    this.ambientRippleTimer = 0.5;

    // Shuffle prompt order
    this.promptOrder = DUCK_PROMPTS.map((_, i) => i);
    for (let i = this.promptOrder.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.promptOrder[i], this.promptOrder[j]] = [this.promptOrder[j], this.promptOrder[i]];
    }
    this.promptCursor = 0;
    this.currentPrompt = DUCK_PROMPTS[this.promptOrder[0]];

    this.spawnPondDucks();
  }

  private spawnPondDucks(): void {
    const duckCount = 9; // 5 outer ring, 4 inner ring
    const badges = this.buildRoundBadges(duckCount, this.currentPrompt);

    this.ducks = [];
    for (let i = 0; i < duckCount; i++) {
      const ring: 0 | 1 = i < 5 ? 0 : 1;
      const idxInRing = ring === 0 ? i : i - 5;
      const ringCount = ring === 0 ? 5 : 4;
      const angle = (idxInRing / ringCount) * Math.PI * 2 + (ring === 1 ? Math.PI / 4 : 0);
      const speed = ring === 0 ? 0.34 : -0.44;
      this.ducks.push({
        id: i + 1,
        ring,
        angle,
        speed,
        bobPhase: i * 1.15,
        facing: speed >= 0 ? 1 : -1,
        badge: badges[i],
        state: 'floating',
        flipProgress: 0,
        stateTimer: 0,
        pickedBy: null,
        wobble: 0,
      });
    }
  }

  private buildRoundBadges(count: number, prompt: DuckPrompt): DuckBadgeDef[] {
    const matchingKinds = ALL_BADGE_KINDS.filter((k) => prompt.matches(BADGE_DEFS[k]));
    const nonMatchingKinds = ALL_BADGE_KINDS.filter((k) => !prompt.matches(BADGE_DEFS[k]));

    // Guarantee 2 matching ducks in the pond so hunting is lively and rewarding!
    const chosen: DuckBadgeDef[] = [];
    const matchCount = 2;
    for (let i = 0; i < matchCount; i++) {
      const k = matchingKinds[i % matchingKinds.length];
      chosen.push(BADGE_DEFS[k]);
    }

    // Shuffle non-matching kinds for the remaining 7 ducks
    const decoys = [...nonMatchingKinds];
    for (let i = decoys.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [decoys[i], decoys[j]] = [decoys[j], decoys[i]];
    }
    for (let i = 0; chosen.length < count; i++) {
      chosen.push(BADGE_DEFS[decoys[i % decoys.length]]);
    }

    // Shuffle all 9 badges
    for (let i = chosen.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [chosen[i], chosen[j]] = [chosen[j], chosen[i]];
    }
    return chosen;
  }

  private advancePrompt(): void {
    this.promptCursor = (this.promptCursor + 1) % this.promptOrder.length;
    this.currentPrompt = DUCK_PROMPTS[this.promptOrder[this.promptCursor]];
    this.roundNumber++;
    this.promptFlash = 1.1;

    // Re-assign hidden badges smoothly under all 9 ducks and settle them floating
    const badges = this.buildRoundBadges(this.ducks.length, this.currentPrompt);
    this.ducks.forEach((d, idx) => {
      d.badge = badges[idx];
      d.state = 'floating';
      d.flipProgress = 0;
      d.stateTimer = 0;
      d.pickedBy = null;
      d.wobble = 0;
    });
  }

  getWinner(): 1 | 2 | 'tie' {
    if (this.playerCount === 1) return 1;
    if (this.p1Score > this.p2Score) return 1;
    if (this.p2Score > this.p1Score) return 2;
    if (this.p1Matches !== this.p2Matches) return this.p1Matches > this.p2Matches ? 1 : 2;
    return 'tie';
  }

  getAccuracy(): number {
    if (this.flips === 0) return 100;
    return Math.round((this.matches / this.flips) * 100);
  }

  getSummary(): DuckPondSummary {
    return {
      teamScore: this.teamScore,
      p1Score: this.p1Score,
      p2Score: this.p2Score,
      p1Matches: this.p1Matches,
      p2Matches: this.p2Matches,
      winner: this.getWinner(),
      matches: this.matches,
      flips: this.flips,
      accuracy: this.getAccuracy(),
      bestStreak: this.bestStreak,
      ticketsEarned: this.ticketsEarned,
    };
  }

  getPlayArea(board: BoardRect): BoardRect {
    const padX = 14;
    const headerH = 98; // board title + awning + target prompt banner
    const bottomPad = 14;
    return {
      x: board.x + padX,
      y: board.y + headerH,
      w: Math.max(180, board.w - padX * 2),
      h: Math.max(140, board.h - headerH - bottomPad),
    };
  }

  private getPondGeometry(play: BoardRect) {
    const cx = play.x + play.w * 0.5;
    const cy = play.y + play.h * 0.52;
    const rx = Math.max(76, play.w * 0.44);
    const ry = Math.max(54, play.h * 0.43);
    const duckRad = Math.max(21, Math.min(31, Math.min(play.w, play.h) * 0.088));
    return { cx, cy, rx, ry, duckRad };
  }

  getDuckScreenPos(play: BoardRect, duck: PondDuck): Point {
    const g = this.getPondGeometry(play);
    const ringScale = duck.ring === 0 ? 0.78 : 0.38;
    const ox = Math.cos(duck.angle) * g.rx * ringScale;
    const oy = Math.sin(duck.angle) * g.ry * ringScale;
    const bob = duck.state === 'floating' ? Math.sin(this.elapsed * 3.6 + duck.bobPhase) * 3.8 : 0;
    const lift = duck.flipProgress * 18;
    return {
      x: g.cx + ox,
      y: g.cy + oy + bob - lift,
    };
  }

  pickDuckAt(
    player: 1 | 2,
    screenX: number,
    screenY: number,
    board: BoardRect,
    rushActive: boolean,
    cb: DuckPondCallbacks
  ): boolean {
    if (this.finished || this.roundTransitionTimer > 0) return false;
    const play = this.getPlayArea(board);
    const g = this.getPondGeometry(play);

    // Find nearest floating duck within generous click/pick radius
    let bestDuck: PondDuck | null = null;
    let bestDist = Infinity;
    let bestPos: Point = { x: screenX, y: screenY };

    for (const d of this.ducks) {
      if (d.state !== 'floating') continue;
      const pos = this.getDuckScreenPos(play, d);
      const dist = Math.hypot(screenX - pos.x, screenY - pos.y);
      const hitRad = g.duckRad * 1.45;
      if (dist <= hitRad && dist < bestDist) {
        bestDist = dist;
        bestDuck = d;
        bestPos = pos;
      }
    }

    if (!bestDuck) {
      // Gentle water tap ripple
      if (screenX >= play.x && screenX <= play.x + play.w && screenY >= play.y && screenY <= play.y + play.h) {
        this.ripples.push({
          x: screenX,
          y: screenY,
          age: 0,
          maxAge: 0.55,
          maxRadius: 28,
          color: 'rgba(255, 255, 255, 0.7)',
        });
      }
      return false;
    }

    this.flips++;
    bestDuck.pickedBy = player;
    bestDuck.state = 'flipping_up';
    bestDuck.stateTimer = 0;
    bestDuck.flipProgress = 0;

    this.ripples.push({
      x: bestPos.x,
      y: bestPos.y + 8,
      age: 0,
      maxAge: 0.65,
      maxRadius: g.duckRad * 1.7,
      color: 'rgba(255, 255, 255, 0.85)',
    });

    cb.onFlipStart(player, bestPos.x, bestPos.y);

    // Resolve match immediately at peak of flip (handled in update when flipProgress reaches 1),
    // but store rushActive snapshot via update loop.
    void rushActive;
    return true;
  }

  update(dt: number, board: BoardRect, rushActive: boolean, cb: DuckPondCallbacks): void {
    this.elapsed += dt;
    const play = this.getPlayArea(board);
    const g = this.getPondGeometry(play);

    if (this.promptFlash > 0) this.promptFlash = Math.max(0, this.promptFlash - dt);

    // Update water ripples
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      this.ripples[i].age += dt;
      if (this.ripples[i].age >= this.ripples[i].maxAge) {
        this.ripples.splice(i, 1);
      }
    }

    // Ambient pond ripples
    this.ambientRippleTimer -= dt;
    if (this.ambientRippleTimer <= 0) {
      this.ambientRippleTimer = 0.55 + Math.random() * 0.45;
      const a = Math.random() * Math.PI * 2;
      const r = 0.2 + Math.random() * 0.72;
      this.ripples.push({
        x: g.cx + Math.cos(a) * g.rx * r,
        y: g.cy + Math.sin(a) * g.ry * r,
        age: 0,
        maxAge: 1.25,
        maxRadius: 24 + Math.random() * 14,
        color: 'rgba(255, 255, 255, 0.42)',
      });
    }

    if (this.finished) return;

    this.timeRemaining = Math.max(0, this.timeRemaining - dt);

    // Round transition delay after a match
    if (this.roundTransitionTimer > 0) {
      this.roundTransitionTimer -= dt;
      if (this.roundTransitionTimer <= 0 && this.timeRemaining > 0) {
        this.advancePrompt();
      }
    }

    // Update each duck
    for (const d of this.ducks) {
      if (d.state === 'floating') {
        d.angle += d.speed * dt;
        // Face horizontal direction of travel
        const vx = -Math.sin(d.angle) * d.speed;
        if (Math.abs(vx) > 0.04) d.facing = vx >= 0 ? 1 : -1;
      } else if (d.state === 'flipping_up') {
        d.flipProgress = Math.min(1, d.flipProgress + dt * 5.2);
        if (d.flipProgress >= 1) {
          const pos = this.getDuckScreenPos(play, d);
          const isMatch = this.currentPrompt.matches(d.badge);
          const picker = d.pickedBy ?? 1;
          if (isMatch) {
            d.state = 'revealed_match';
            d.stateTimer = 0.85;
            this.roundTransitionTimer = 0.9;
            this.matches++;
            if (picker === 1) this.p1Matches++;
            else this.p2Matches++;
            this.streak++;
            this.bestStreak = Math.max(this.bestStreak, this.streak);

            const baseTickets = 25 + Math.min(20, (this.streak - 1) * 5);
            const rushMult = rushActive ? 2 : 1;
            const earnedTickets = baseTickets * rushMult;
            const pointsEarned = (150 + (this.streak - 1) * 50) * rushMult;

            this.ticketsEarned += earnedTickets;
            this.teamScore += pointsEarned;
            if (picker === 1) this.p1Score += pointsEarned;
            else this.p2Score += pointsEarned;

            this.ripples.push({
              x: pos.x,
              y: pos.y + 18,
              age: 0,
              maxAge: 0.75,
              maxRadius: g.duckRad * 2.2,
              color: '#ffd166',
            });

            cb.onMatch(picker, pos.x, pos.y, baseTickets, pointsEarned, this.streak, d.badge.name);
          } else {
            d.state = 'revealed_miss';
            d.stateTimer = 0.82;
            d.wobble = 1;
            this.streak = 0;
            const label = d.badge.dimLabel ? `${d.badge.name}` : `${d.badge.name} (${d.badge.sides} sides)`;
            cb.onMismatch(picker, pos.x, pos.y, label);
          }
        }
      } else if (d.state === 'revealed_miss') {
        d.stateTimer -= dt;
        d.wobble = Math.max(0, d.wobble - dt * 2.4);
        if (d.stateTimer <= 0) {
          d.state = 'flipping_down';
        }
      } else if (d.state === 'revealed_match') {
        d.stateTimer -= dt;
      } else if (d.state === 'flipping_down') {
        d.flipProgress = Math.max(0, d.flipProgress - dt * 4.6);
        if (d.flipProgress <= 0) {
          d.state = 'floating';
          d.pickedBy = null;
          const pos = this.getDuckScreenPos(play, d);
          this.ripples.push({
            x: pos.x,
            y: pos.y + 6,
            age: 0,
            maxAge: 0.5,
            maxRadius: g.duckRad * 1.4,
            color: 'rgba(255, 255, 255, 0.75)',
          });
        }
      }
    }

    if (this.timeRemaining <= 0 && !this.finishNotified) {
      this.finished = true;
      this.finishNotified = true;
      cb.onFinish(this.getSummary());
    }
  }

  private getBadgeShapePoints(kind: DuckShapeKind, rad: number): Point[] {
    switch (kind) {
      case 'right_triangle':
        return [
          { x: -rad * 0.82, y: rad * 0.68 },
          { x: rad * 0.86, y: rad * 0.68 },
          { x: -rad * 0.82, y: -rad * 0.78 },
        ];
      case 'equilateral_triangle':
        return regularPolygonPoints(3, rad * 0.96, -90);
      case 'square_16':
        return [
          { x: -rad * 0.7, y: -rad * 0.7 },
          { x: rad * 0.7, y: -rad * 0.7 },
          { x: rad * 0.7, y: rad * 0.7 },
          { x: -rad * 0.7, y: rad * 0.7 },
        ];
      case 'rect_12':
        return [
          { x: -rad * 0.88, y: -rad * 0.58 },
          { x: rad * 0.88, y: -rad * 0.58 },
          { x: rad * 0.88, y: rad * 0.58 },
          { x: -rad * 0.88, y: rad * 0.58 },
        ];
      case 'rhombus':
        return [
          { x: 0, y: -rad * 0.88 },
          { x: rad * 0.74, y: 0 },
          { x: 0, y: rad * 0.88 },
          { x: -rad * 0.74, y: 0 },
        ];
      case 'trapezoid':
        return [
          { x: -rad * 0.52, y: -rad * 0.62 },
          { x: rad * 0.52, y: -rad * 0.62 },
          { x: rad * 0.88, y: rad * 0.62 },
          { x: -rad * 0.88, y: rad * 0.62 },
        ];
      case 'pentagon':
        return regularPolygonPoints(5, rad * 0.88, -90);
      case 'hexagon':
        return regularPolygonPoints(6, rad * 0.88, 0);
      case 'octagon':
        return regularPolygonPoints(8, rad * 0.88, 22.5);
      case 'star':
        return starPolygonPoints(5, rad * 0.92, rad * 0.44, -90);
    }
  }

  private drawShapeIcon(
    ctx: CanvasRenderingContext2D,
    kind: DuckShapeKind,
    cx: number,
    cy: number,
    rad: number,
    fill: string,
    stroke: string,
    dimLabel?: string
  ): void {
    const pts = this.getBadgeShapePoints(kind, rad).map((p) => ({ x: cx + p.x, y: cy + p.y }));
    ctx.save();
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    drawPolygonPath(ctx, pts);
    ctx.fill();
    ctx.stroke();

    // Right angle corner symbol for Right Triangle
    if (kind === 'right_triangle') {
      const sq = rad * 0.34;
      const rx = cx - rad * 0.82;
      const ry = cy + rad * 0.68;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(rx + sq, ry);
      ctx.lineTo(rx + sq, ry - sq);
      ctx.lineTo(rx, ry - sq);
      ctx.stroke();
    }

    if (dimLabel) {
      ctx.font = 'bold 10px "Varela Round", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = 'rgba(43, 35, 66, 0.85)';
      ctx.lineWidth = 2.6;
      ctx.strokeText(dimLabel, cx, cy + (kind === 'right_triangle' ? 4 : 1));
      ctx.fillText(dimLabel, cx, cy + (kind === 'right_triangle' ? 4 : 1));
    }
    ctx.restore();
  }

  private drawRubberDuck(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    rad: number,
    duck: PondDuck
  ): void {
    const flip = duck.flipProgress;
    const isFlipped = flip >= 0.5;
    // ScaleX squeezes to 0 at flip=0.5 for a smooth 3D card/duck flip illusion!
    const flipScaleX = Math.max(0.08, Math.abs(Math.cos(flip * Math.PI)));
    const shakeX = duck.wobble > 0 ? Math.sin(this.elapsed * 42) * 5 * duck.wobble : 0;

    // Water shadow underneath
    ctx.save();
    ctx.fillStyle = 'rgba(13, 74, 102, 0.28)';
    ctx.beginPath();
    ctx.ellipse(x, y + rad * 0.62 + flip * 16, rad * (0.95 - flip * 0.15), rad * 0.36, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(x + shakeX, y);
    ctx.scale(flipScaleX, 1 + Math.sin(flip * Math.PI) * 0.14);

    if (!isFlipped) {
      // Draw bright cheerful yellow rubber duck!
      ctx.scale(duck.facing, 1);

      // Tail & plump body
      ctx.fillStyle = '#ffd93d';
      ctx.strokeStyle = '#9a6700';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-rad * 0.92, -rad * 0.08);
      ctx.quadraticCurveTo(-rad * 0.65, -rad * 0.25, -rad * 0.38, -rad * 0.1);
      ctx.quadraticCurveTo(rad * 0.15, -rad * 0.25, rad * 0.72, 0.02 * rad);
      ctx.quadraticCurveTo(rad * 0.92, rad * 0.48, rad * 0.18, rad * 0.56);
      ctx.quadraticCurveTo(-rad * 0.75, rad * 0.6, -rad * 0.92, -rad * 0.08);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Glossy highlight on body
      ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.beginPath();
      ctx.ellipse(-rad * 0.15, rad * 0.06, rad * 0.35, rad * 0.14, -0.2, 0, Math.PI * 2);
      ctx.fill();

      // Cute wing curve
      ctx.fillStyle = '#ffca28';
      ctx.strokeStyle = '#b57b00';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.ellipse(-rad * 0.18, rad * 0.18, rad * 0.36, rad * 0.2, -0.18, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Duck head
      const hx = rad * 0.34;
      const hy = -rad * 0.36;
      const hr = rad * 0.42;
      ctx.fillStyle = '#ffe052';
      ctx.strokeStyle = '#9a6700';
      ctx.lineWidth = 2.3;
      ctx.beginPath();
      ctx.arc(hx, hy, hr, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Orange rubber duck beak
      ctx.fillStyle = '#ff7b29';
      ctx.strokeStyle = '#9e3e0b';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(hx + hr * 0.72, hy - hr * 0.12);
      ctx.quadraticCurveTo(hx + hr * 1.55, hy - hr * 0.05, hx + hr * 1.48, hy + hr * 0.26);
      ctx.quadraticCurveTo(hx + hr * 1.1, hy + hr * 0.46, hx + hr * 0.65, hy + hr * 0.24);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Cheerful eye + sparkle
      ctx.fillStyle = '#2b2342';
      ctx.beginPath();
      ctx.arc(hx + hr * 0.25, hy - hr * 0.14, hr * 0.19, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(hx + hr * 0.31, hy - hr * 0.2, hr * 0.075, 0, Math.PI * 2);
      ctx.fill();

      // Rosy cheek
      ctx.fillStyle = 'rgba(255, 107, 107, 0.38)';
      ctx.beginPath();
      ctx.arc(hx + hr * 0.18, hy + hr * 0.16, hr * 0.16, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Flipped underside! Waterproof circular carnival duck base revealing hidden polygon badge
      const isMatch = duck.state === 'revealed_match';
      const isMiss = duck.state === 'revealed_miss';
      const badgeRad = rad * 1.06;

      // Yellow rim of upside-down duck base
      ctx.fillStyle = isMatch ? '#d4fce4' : isMiss ? '#ffe4e2' : '#fff9ec';
      ctx.strokeStyle = isMatch ? '#1e8f56' : isMiss ? '#c4362f' : '#e0a200';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, badgeRad, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Inner decorative dashed ring
      ctx.strokeStyle = 'rgba(58, 45, 92, 0.22)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(0, 0, badgeRad - 4.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Draw the hidden geometry badge shape!
      this.drawShapeIcon(
        ctx,
        duck.badge.kind,
        0,
        0,
        badgeRad * 0.68,
        duck.badge.color,
        duck.badge.stroke,
        duck.badge.dimLabel
      );

      // Tiny match/miss status pill below badge
      if (isMatch || isMiss) {
        ctx.fillStyle = isMatch ? '#1e8f56' : '#c4362f';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.roundRect(-badgeRad * 0.85, badgeRad * 0.62, badgeRad * 1.7, 18, 999);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 10.5px "Lilita One", cursive';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(isMatch ? '✓ MATCH!' : `${duck.badge.sides} SIDES`, 0, badgeRad * 0.62 + 9.5);
      }
    }

    ctx.restore();
  }

  render(ctx: CanvasRenderingContext2D, board: BoardRect, rushActive: boolean): void {
    const modeTag = this.playerCount === 1 ? '1P SOLO' : '2P CO-OP / VS';
    const title = rushActive
      ? `CARNIVAL DUCK POND (${modeTag}) • ⚡ 2x TICKET RUSH!`
      : `CARNIVAL DUCK POND • ${modeTag}`;
    drawBoardFrame(ctx, board, title);

    const play = this.getPlayArea(board);
    const g = this.getPondGeometry(play);

    // 1. Scalloped carnival booth awning directly under board frame header
    const awningY = board.y + 34;
    const scallopCount = Math.max(8, Math.floor(board.w / 46));
    const scallopW = (board.w - 16) / scallopCount;
    ctx.save();
    for (let i = 0; i < scallopCount; i++) {
      const sx = board.x + 8 + i * scallopW;
      ctx.fillStyle = i % 2 === 0 ? '#1c9b9b' : '#fff5de';
      ctx.strokeStyle = '#3a2d5c';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sx, awningY);
      ctx.lineTo(sx + scallopW, awningY);
      ctx.lineTo(sx + scallopW, awningY + 12);
      ctx.arc(sx + scallopW / 2, awningY + 12, scallopW / 2, 0, Math.PI, false);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();

    // 2. Target Prompt Banner + Timer pill
    const bannerY = board.y + 58;
    const bannerH = 34;
    const bannerX = board.x + 16;
    const bannerW = board.w - 32;
    const flashBoost = this.promptFlash > 0 ? Math.sin(this.elapsed * 18) * 0.14 + 0.14 : 0;

    ctx.save();
    ctx.fillStyle = rushActive ? '#ffe89e' : flashBoost > 0.1 ? '#fff1b8' : '#fff9ec';
    ctx.strokeStyle = '#3a2d5c';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.roundRect(bannerX, bannerY, bannerW, bannerH, 12);
    ctx.fill();
    ctx.stroke();

    // Timer pill on right side of banner
    const timerW = 72;
    const lowTime = this.timeRemaining <= 10 && !this.finished;
    ctx.fillStyle = lowTime ? '#e94f47' : '#2b2342';
    ctx.beginPath();
    ctx.roundRect(bannerX + bannerW - timerW - 5, bannerY + 4, timerW, bannerH - 8, 999);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 13.5px "Lilita One", cursive';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`⏱ ${Math.ceil(this.timeRemaining)}s`, bannerX + bannerW - timerW / 2 - 5, bannerY + bannerH / 2 + 0.5);

    // Streak pill on left side of banner
    const streakW = 78;
    ctx.fillStyle = this.streak >= 2 ? '#f5b726' : '#e6f5f5';
    ctx.strokeStyle = '#3a2d5c';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(bannerX + 5, bannerY + 4, streakW, bannerH - 8, 999);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#2b2342';
    ctx.font = 'bold 12px "Varela Round", sans-serif';
    ctx.fillText(`🔥 ${this.streak} Streak`, bannerX + 5 + streakW / 2, bannerY + bannerH / 2 + 0.5);

    // Center prompt text (and optional silhouette icon)
    const centerX = bannerX + bannerW / 2;
    ctx.fillStyle = '#2b2342';
    ctx.font = 'bold 16px "Lilita One", cursive';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (this.currentPrompt.silhouetteKind) {
      const label = this.currentPrompt.title;
      const tw = ctx.measureText(label).width;
      ctx.fillText(label, centerX - 18, bannerY + bannerH / 2 + 0.5);
      this.drawShapeIcon(
        ctx,
        this.currentPrompt.silhouetteKind,
        centerX + tw / 2 + 4,
        bannerY + bannerH / 2,
        13,
        '#2b2342',
        '#f5b726'
      );
    } else {
      ctx.fillText(`🦆 ${this.currentPrompt.title}`, centerX, bannerY + bannerH / 2 + 0.5);
    }
    ctx.restore();

    // 3. Carnival Booth Deck & Oval Duck Pond
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(play.x, play.y, play.w, play.h, 16);
    ctx.clip();

    // Cheerful carnival deck floor
    const deckGrad = ctx.createLinearGradient(play.x, play.y, play.x, play.y + play.h);
    deckGrad.addColorStop(0, '#ffe8b6');
    deckGrad.addColorStop(1, '#f7cf86');
    ctx.fillStyle = deckGrad;
    ctx.fillRect(play.x, play.y, play.w, play.h);

    // Subtle wooden deck planks
    ctx.strokeStyle = 'rgba(138, 86, 26, 0.14)';
    ctx.lineWidth = 1.5;
    for (let y = play.y + 18; y < play.y + play.h; y += 22) {
      ctx.beginPath();
      ctx.moveTo(play.x, y);
      ctx.lineTo(play.x + play.w, y);
      ctx.stroke();
    }

    // Outer painted carnival pond rim (striped coral/cream ring)
    ctx.fillStyle = '#e94f47';
    ctx.strokeStyle = '#3a2d5c';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(g.cx, g.cy, g.rx + 16, g.ry + 15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Inner cream lip
    ctx.fillStyle = '#fff5de';
    ctx.strokeStyle = '#3a2d5c';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(g.cx, g.cy, g.rx + 7, g.ry + 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Rippling turquoise carnival water
    const waterGrad = ctx.createRadialGradient(
      g.cx - g.rx * 0.2,
      g.cy - g.ry * 0.25,
      10,
      g.cx,
      g.cy,
      Math.max(g.rx, g.ry)
    );
    waterGrad.addColorStop(0, '#6ce5f5');
    waterGrad.addColorStop(0.55, '#29b6d8');
    waterGrad.addColorStop(1, '#127ea6');
    ctx.fillStyle = waterGrad;
    ctx.beginPath();
    ctx.ellipse(g.cx, g.cy, g.rx, g.ry, 0, 0, Math.PI * 2);
    ctx.fill();

    // Clip water effects inside pond
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(g.cx, g.cy, g.rx, g.ry, 0, 0, Math.PI * 2);
    ctx.clip();

    // Gentle animated water wave bands
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 2;
    for (let row = -3; row <= 3; row++) {
      const wy = g.cy + row * (g.ry * 0.28);
      ctx.beginPath();
      for (let wx = g.cx - g.rx; wx <= g.cx + g.rx; wx += 14) {
        const dy = Math.sin(wx * 0.045 + this.elapsed * 2.4 + row) * 3.5;
        if (wx === g.cx - g.rx) ctx.moveTo(wx, wy + dy);
        else ctx.lineTo(wx, wy + dy);
      }
      ctx.stroke();
    }

    // Subtle flow guide rings
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 12]);
    ctx.beginPath();
    ctx.ellipse(g.cx, g.cy, g.rx * 0.78, g.ry * 0.78, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(g.cx, g.cy, g.rx * 0.38, g.ry * 0.38, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Center lily-pad / fountain medallion
    ctx.fillStyle = 'rgba(255, 249, 236, 0.22)';
    ctx.beginPath();
    ctx.ellipse(g.cx, g.cy, 26, 18, 0, 0, Math.PI * 2);
    ctx.fill();

    // Expanding water ripples
    for (const r of this.ripples) {
      const t = r.age / r.maxAge;
      ctx.save();
      ctx.globalAlpha = (1 - t) * 0.8;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 2.4 * (1 - t * 0.5);
      ctx.beginPath();
      ctx.ellipse(r.x, r.y, r.maxRadius * t, r.maxRadius * t * 0.62, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore(); // end water clip

    // 4. Draw all 9 ducks sorted back-to-front by Y so overlapping ducks look natural
    const sorted = [...this.ducks]
      .map((duck) => ({ duck, pos: this.getDuckScreenPos(play, duck) }))
      .sort((a, b) => a.pos.y - b.pos.y);

    for (const { duck, pos } of sorted) {
      this.drawRubberDuck(ctx, pos.x, pos.y, g.duckRad, duck);
    }

    // 5. End-of-round overlay card on canvas
    if (this.finished) {
      ctx.fillStyle = 'rgba(28, 22, 52, 0.56)';
      ctx.fillRect(play.x, play.y, play.w, play.h);

      const cw = Math.min(340, play.w - 32);
      const ch = 128;
      const cx0 = play.x + (play.w - cw) / 2;
      const cy0 = play.y + (play.h - ch) / 2;
      ctx.fillStyle = '#fff9ec';
      ctx.strokeStyle = '#3a2d5c';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.roundRect(cx0, cy0, cw, ch, 18);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#e94f47';
      ctx.font = 'bold 24px "Lilita One", cursive';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('🦆 TIME UP! GREAT MATCHING!', play.x + play.w / 2, cy0 + 34);

      ctx.fillStyle = '#2b2342';
      ctx.font = 'bold 15px "Varela Round", sans-serif';
      ctx.fillText(
        `${this.matches} Matches • Best Streak: ${this.bestStreak}`,
        play.x + play.w / 2,
        cy0 + 68
      );
      ctx.fillStyle = '#1e8f56';
      ctx.font = 'bold 17px "Lilita One", cursive';
      ctx.fillText(`+${this.ticketsEarned} Bonus Tickets Earned! 🎟️`, play.x + play.w / 2, cy0 + 98);
    }

    ctx.restore();
  }
}
