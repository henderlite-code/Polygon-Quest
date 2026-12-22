import type { BoardRect, Point } from './types';
import { drawBoardFrame } from './boardRenderer';
import { drawPolygonPath, regularPolygonPoints, starPolygonPoints } from './geometry';

export type StakeShapeKind =
  | 'triangle'
  | 'square'
  | 'pentagon'
  | 'hexagon'
  | 'octagon'
  | 'rhombus'
  | 'trapezoid'
  | 'star';

export interface RingStake {
  id: number;
  gx: number; // 1..7
  gy: number; // 1..5
  kind: StakeShapeKind;
  name: string;
  color: string;
  stroke: string;
  ringedBy: 1 | 2 | null;
  ringGlow: number;
}

export interface RingPrompt {
  text: string;
  hint: string;
  targetGx: number;
  targetGy: number;
  targetStakeId: number;
}

export interface TossedRing {
  id: number;
  player: 1 | 2;
  startX: number;
  startY: number;
  targetGx: number;
  targetGy: number;
  age: number;
  duration: number;
  arcHeight: number;
  spin: number;
  bouncing: boolean;
  bounceAge: number;
  bounceMaxAge: number;
  bx: number;
  by: number;
  bvx: number;
  bvy: number;
}

export interface RingPulse {
  x: number;
  y: number;
  color: string;
  age: number;
  maxAge: number;
  maxRadius: number;
}

export interface RingTossCallbacks {
  onThrow: (player: 1 | 2, startX: number, startY: number) => void;
  onRinger: (
    player: 1 | 2,
    screenX: number,
    screenY: number,
    baseTickets: number,
    pointsEarned: number,
    streak: number,
    coordText: string
  ) => void;
  onMiss: (player: 1 | 2, screenX: number, screenY: number, coordText: string) => void;
  onFinish: (summary: RingTossSummary) => void;
}

export interface RingTossSummary {
  teamScore: number;
  p1Score: number;
  p2Score: number;
  p1Ringers: number;
  p2Ringers: number;
  winner: 1 | 2 | 'tie';
  ringers: number;
  tosses: number;
  accuracy: number;
  bestStreak: number;
  ticketsEarned: number;
}

const STAKE_META: Record<StakeShapeKind, { name: string; color: string; stroke: string }> = {
  triangle: { name: 'Triangle', color: '#ff6b6b', stroke: '#9b1c1c' },
  square: { name: 'Square', color: '#3fa7d6', stroke: '#155c7d' },
  pentagon: { name: 'Pentagon', color: '#9b5de5', stroke: '#4d1f8a' },
  hexagon: { name: 'Hexagon', color: '#2eb872', stroke: '#12663c' },
  octagon: { name: 'Octagon', color: '#e94f47', stroke: '#8c1e18' },
  rhombus: { name: 'Rhombus', color: '#f78fb3', stroke: '#992b54' },
  trapezoid: { name: 'Trapezoid', color: '#f5b726', stroke: '#9a6700' },
  star: { name: 'Star', color: '#ffd166', stroke: '#b57400' },
};

const ALL_STAKE_KINDS: StakeShapeKind[] = [
  'triangle',
  'square',
  'pentagon',
  'hexagon',
  'octagon',
  'rhombus',
  'trapezoid',
  'star',
];

const GRID_COLS = 7; // x = 1..7
const GRID_ROWS = 5; // y = 1..5
const ROUND_DURATION = 45;

export class RingTossBooth {
  playerCount: 1 | 2 = 2;
  timeRemaining = ROUND_DURATION;
  elapsed = 0;
  finished = false;
  finishNotified = false;

  teamScore = 0;
  p1Score = 0;
  p2Score = 0;
  p1Ringers = 0;
  p2Ringers = 0;
  ringers = 0;
  tosses = 0;
  streak = 0;
  bestStreak = 0;
  ticketsEarned = 0;

  stakes: RingStake[] = [];
  rings: TossedRing[] = [];
  pulses: RingPulse[] = [];
  currentPrompt: RingPrompt = {
    text: 'Toss a ring onto (4, 3)!',
    hint: 'Find x = 4 across, then y = 3 up!',
    targetGx: 4,
    targetGy: 3,
    targetStakeId: 1,
  };
  promptFlash = 0;
  roundNumber = 1;

  p1Cooldown = 0;
  p2Cooldown = 0;
  readonly throwCooldown = 0.24;

  private nextRingId = 1;
  private promptStyleIndex = 0;
  private lastTargetStakeId = -1;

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
    this.p1Ringers = 0;
    this.p2Ringers = 0;
    this.ringers = 0;
    this.tosses = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.ticketsEarned = 0;

    this.rings = [];
    this.pulses = [];
    this.p1Cooldown = 0;
    this.p2Cooldown = 0;
    this.roundNumber = 1;
    this.promptStyleIndex = 0;
    this.lastTargetStakeId = -1;

    this.layoutStakes();
    this.pickNextPrompt();
  }

  private layoutStakes(): void {
    // 8 well-spaced coordinates across the 7x5 grid
    const candidateCoords: Point[] = [
      { x: 1, y: 4 },
      { x: 2, y: 2 },
      { x: 3, y: 5 },
      { x: 4, y: 3 },
      { x: 5, y: 1 },
      { x: 5, y: 4 },
      { x: 6, y: 2 },
      { x: 7, y: 5 },
    ];

    // Add gentle variation by shuffling a few alternate points
    const altCoords: Point[] = [
      { x: 1, y: 2 },
      { x: 2, y: 4 },
      { x: 3, y: 1 },
      { x: 4, y: 4 },
      { x: 5, y: 2 },
      { x: 6, y: 5 },
      { x: 7, y: 3 },
      { x: 3, y: 3 },
    ];
    const coords = Math.random() < 0.5 ? candidateCoords : altCoords;

    const kinds = [...ALL_STAKE_KINDS];
    for (let i = kinds.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [kinds[i], kinds[j]] = [kinds[j], kinds[i]];
    }

    this.stakes = coords.map((pt, idx) => {
      const kind = kinds[idx % kinds.length];
      const meta = STAKE_META[kind];
      return {
        id: idx + 1,
        gx: pt.x,
        gy: pt.y,
        kind,
        name: meta.name,
        color: meta.color,
        stroke: meta.stroke,
        ringedBy: null,
        ringGlow: 0,
      };
    });
  }

  private pickNextPrompt(): void {
    // If all stakes are ringed, clear rings and reshuffle board!
    const available = this.stakes.filter((s) => s.id !== this.lastTargetStakeId);
    const pool = available.length > 0 ? available : this.stakes;
    const target = pool[Math.floor(Math.random() * pool.length)];
    this.lastTargetStakeId = target.id;
    target.ringedBy = null;

    const style = this.promptStyleIndex % 4;
    this.promptStyleIndex++;

    let text = '';
    let hint = '';

    if (style === 0) {
      // Direct coordinate prompt
      text = `Toss a ring onto the stake at (${target.gx}, ${target.gy})!`;
      hint = `Go right to x = ${target.gx} on the bottom axis, then up to y = ${target.gy}!`;
    } else if (style === 1) {
      // Relative translation (right & up OR left & down)
      const dx = target.gx >= 4 ? -(1 + Math.floor(Math.random() * Math.min(3, target.gx - 1))) : 1 + Math.floor(Math.random() * Math.min(3, GRID_COLS - target.gx));
      const dy = target.gy >= 3 ? -(1 + Math.floor(Math.random() * Math.min(2, target.gy - 1))) : 1 + Math.floor(Math.random() * Math.min(2, GRID_ROWS - target.gy));
      const startX = target.gx - dx;
      const startY = target.gy - dy;
      const xDir = dx > 0 ? `${dx} right` : `${Math.abs(dx)} left`;
      const yDir = dy > 0 ? `${dy} up` : `${Math.abs(dy)} down`;
      text = `Start at (${startX}, ${startY}): go ${xDir} & ${yDir}!`;
      hint = `Calculate (${startX} ${dx > 0 ? '+' : '−'} ${Math.abs(dx)}, ${startY} ${dy > 0 ? '+' : '−'} ${Math.abs(dy)}) = (${target.gx}, ${target.gy})!`;
    } else if (style === 2) {
      // Shape-to-coordinate prompt
      text = `Land a ring on the ${target.name} stake!`;
      hint = `Spot the ${target.name} topper on the grid — it sits at (${target.gx}, ${target.gy})!`;
    } else {
      // Single-axis + offset clue
      const dx = target.gx > 2 ? 2 : -1;
      const baseX = target.gx - dx;
      const clampedBaseX = Math.max(1, Math.min(GRID_COLS, baseX));
      const actualDx = target.gx - clampedBaseX;
      if (actualDx !== 0) {
        text = `Find (${clampedBaseX} ${actualDx > 0 ? '+' : '−'} ${Math.abs(actualDx)}, ${target.gy}) on the grid!`;
        hint = `${clampedBaseX} ${actualDx > 0 ? '+' : '−'} ${Math.abs(actualDx)} = ${target.gx}, so aim for (${target.gx}, ${target.gy})!`;
      } else {
        text = `Ring the ${target.name} at x = ${target.gx}, y = ${target.gy}!`;
        hint = `Follow x = ${target.gx} up to y = ${target.gy}!`;
      }
    }

    this.currentPrompt = {
      text,
      hint,
      targetGx: target.gx,
      targetGy: target.gy,
      targetStakeId: target.id,
    };
    this.promptFlash = 1.0;
  }

  getCooldownFraction(player: 1 | 2): number {
    const cd = player === 1 ? this.p1Cooldown : this.p2Cooldown;
    return Math.max(0, Math.min(1, cd / this.throwCooldown));
  }

  getWinner(): 1 | 2 | 'tie' {
    if (this.playerCount === 1) return 1;
    if (this.p1Score > this.p2Score) return 1;
    if (this.p2Score > this.p1Score) return 2;
    if (this.p1Ringers !== this.p2Ringers) return this.p1Ringers > this.p2Ringers ? 1 : 2;
    return 'tie';
  }

  getAccuracy(): number {
    if (this.tosses === 0) return 100;
    return Math.round((this.ringers / this.tosses) * 100);
  }

  getSummary(): RingTossSummary {
    return {
      teamScore: this.teamScore,
      p1Score: this.p1Score,
      p2Score: this.p2Score,
      p1Ringers: this.p1Ringers,
      p2Ringers: this.p2Ringers,
      winner: this.getWinner(),
      ringers: this.ringers,
      tosses: this.tosses,
      accuracy: this.getAccuracy(),
      bestStreak: this.bestStreak,
      ticketsEarned: this.ticketsEarned,
    };
  }

  getPlayArea(board: BoardRect): BoardRect {
    const padX = 14;
    const headerH = 98;
    const bottomPad = 34; // carnival counter ledge for launching rings
    return {
      x: board.x + padX,
      y: board.y + headerH,
      w: Math.max(180, board.w - padX * 2),
      h: Math.max(140, board.h - headerH - bottomPad),
    };
  }

  getGridTransform(board: BoardRect) {
    const play = this.getPlayArea(board);
    const padL = 44;
    const padR = 34;
    const padT = 44;
    const padB = 34;
    const gw = Math.max(120, play.w - padL - padR);
    const gh = Math.max(90, play.h - padT - padB);
    const stepX = gw / (GRID_COLS - 1);
    const stepY = gh / (GRID_ROWS - 1);
    const originX = play.x + padL;
    const originY = play.y + padT + gh; // y = 1 at bottom, y = 5 at top
    return { play, originX, originY, stepX, stepY, gw, gh };
  }

  coordToScreen(board: BoardRect, gx: number, gy: number): Point {
    const t = this.getGridTransform(board);
    return {
      x: t.originX + (gx - 1) * t.stepX,
      y: t.originY - (gy - 1) * t.stepY,
    };
  }

  screenToNearestCoord(board: BoardRect, sx: number, sy: number): Point | null {
    const t = this.getGridTransform(board);
    if (sx < t.play.x || sx > t.play.x + t.play.w || sy < t.play.y || sy > t.play.y + t.play.h) {
      return null;
    }
    const gx = Math.max(1, Math.min(GRID_COLS, Math.round((sx - t.originX) / t.stepX) + 1));
    const gy = Math.max(1, Math.min(GRID_ROWS, Math.round((t.originY - sy) / t.stepY) + 1));
    return { x: gx, y: gy };
  }

  private getLaunchOrigin(board: BoardRect, player: 1 | 2): Point {
    const play = this.getPlayArea(board);
    const fracX = this.playerCount === 1 ? 0.5 : player === 1 ? 0.28 : 0.72;
    return {
      x: play.x + play.w * fracX,
      y: play.y + play.h + 16,
    };
  }

  tossRingAt(
    player: 1 | 2,
    screenX: number,
    screenY: number,
    board: BoardRect,
    cb: RingTossCallbacks
  ): boolean {
    if (this.finished) return false;
    if (player === 1 && this.p1Cooldown > 0) return false;
    if (player === 2 && this.p2Cooldown > 0) return false;

    const coord = this.screenToNearestCoord(board, screenX, screenY);
    if (!coord) return false;

    if (player === 1) this.p1Cooldown = this.throwCooldown;
    else this.p2Cooldown = this.throwCooldown;

    const origin = this.getLaunchOrigin(board, player);
    const targetPos = this.coordToScreen(board, coord.x, coord.y);
    const distPx = Math.hypot(targetPos.x - origin.x, targetPos.y - origin.y);
    const duration = 0.28 + Math.min(1, distPx / 520) * 0.12;

    this.rings.push({
      id: this.nextRingId++,
      player,
      startX: origin.x,
      startY: origin.y,
      targetGx: coord.x,
      targetGy: coord.y,
      age: 0,
      duration,
      arcHeight: 68 + Math.min(60, distPx * 0.14),
      spin: 0,
      bouncing: false,
      bounceAge: 0,
      bounceMaxAge: 0.32,
      bx: origin.x,
      by: origin.y,
      bvx: 0,
      bvy: 0,
    });
    this.tosses++;
    cb.onThrow(player, origin.x, origin.y);
    return true;
  }

  update(dt: number, board: BoardRect, rushActive: boolean, cb: RingTossCallbacks): void {
    this.elapsed += dt;
    if (this.promptFlash > 0) this.promptFlash = Math.max(0, this.promptFlash - dt);
    if (this.p1Cooldown > 0) this.p1Cooldown = Math.max(0, this.p1Cooldown - dt);
    if (this.p2Cooldown > 0) this.p2Cooldown = Math.max(0, this.p2Cooldown - dt);

    for (const s of this.stakes) {
      if (s.ringGlow > 0) s.ringGlow = Math.max(0, s.ringGlow - dt * 1.4);
    }

    for (let i = this.pulses.length - 1; i >= 0; i--) {
      this.pulses[i].age += dt;
      if (this.pulses[i].age >= this.pulses[i].maxAge) {
        this.pulses.splice(i, 1);
      }
    }

    // Update tossed rings in flight
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      if (r.bouncing) {
        r.bounceAge += dt;
        r.bx += r.bvx * dt;
        r.by += r.bvy * dt;
        r.bvy += 620 * dt;
        r.spin += 9 * dt;
        if (r.bounceAge >= r.bounceMaxAge) {
          this.rings.splice(i, 1);
        }
        continue;
      }

      r.age += dt;
      r.spin += 11 * dt;
      if (r.age >= r.duration) {
        const landPos = this.coordToScreen(board, r.targetGx, r.targetGy);
        if (this.finished) {
          this.rings.splice(i, 1);
          continue;
        }

        const isHit =
          r.targetGx === this.currentPrompt.targetGx &&
          r.targetGy === this.currentPrompt.targetGy;

        if (isHit) {
          const stake = this.stakes.find((s) => s.id === this.currentPrompt.targetStakeId);
          if (stake) {
            stake.ringedBy = r.player;
            stake.ringGlow = 1.4;
          }
          this.ringers++;
          if (r.player === 1) this.p1Ringers++;
          else this.p2Ringers++;
          this.streak++;
          this.bestStreak = Math.max(this.bestStreak, this.streak);

          const baseTickets = 25 + Math.min(25, (this.streak - 1) * 5);
          const rushMult = rushActive ? 2 : 1;
          const earnedTickets = baseTickets * rushMult;
          const pointsEarned = (150 + (this.streak - 1) * 50) * rushMult;

          this.ticketsEarned += earnedTickets;
          this.teamScore += pointsEarned;
          if (r.player === 1) this.p1Score += pointsEarned;
          else this.p2Score += pointsEarned;

          this.pulses.push({
            x: landPos.x,
            y: landPos.y,
            color: '#ffd166',
            age: 0,
            maxAge: 0.55,
            maxRadius: 48,
          });

          cb.onRinger(
            r.player,
            landPos.x,
            landPos.y,
            baseTickets,
            pointsEarned,
            this.streak,
            `(${r.targetGx}, ${r.targetGy})`
          );

          this.rings.splice(i, 1);
          this.roundNumber++;
          this.pickNextPrompt();
        } else {
          this.streak = 0;
          r.bouncing = true;
          r.bounceAge = 0;
          r.bx = landPos.x;
          r.by = landPos.y;
          r.bvx = (Math.random() < 0.5 ? -1 : 1) * (80 + Math.random() * 45);
          r.bvy = -120;
          this.pulses.push({
            x: landPos.x,
            y: landPos.y,
            color: '#e94f47',
            age: 0,
            maxAge: 0.35,
            maxRadius: 28,
          });
          cb.onMiss(r.player, landPos.x, landPos.y, `(${r.targetGx}, ${r.targetGy})`);
        }
      }
    }

    if (this.finished) return;

    this.timeRemaining = Math.max(0, this.timeRemaining - dt);
    if (this.timeRemaining <= 0 && !this.finishNotified) {
      this.finished = true;
      this.finishNotified = true;
      cb.onFinish(this.getSummary());
    }
  }

  private getStakeShapePoints(kind: StakeShapeKind, rad: number): Point[] {
    switch (kind) {
      case 'triangle':
        return regularPolygonPoints(3, rad * 1.05, -90);
      case 'square':
        return regularPolygonPoints(4, rad * 0.98, 45);
      case 'pentagon':
        return regularPolygonPoints(5, rad * 0.96, -90);
      case 'hexagon':
        return regularPolygonPoints(6, rad * 0.96, 0);
      case 'octagon':
        return regularPolygonPoints(8, rad * 0.96, 22.5);
      case 'rhombus':
        return [
          { x: 0, y: -rad },
          { x: rad * 0.78, y: 0 },
          { x: 0, y: rad },
          { x: -rad * 0.78, y: 0 },
        ];
      case 'trapezoid':
        return [
          { x: -rad * 0.54, y: -rad * 0.65 },
          { x: rad * 0.54, y: -rad * 0.65 },
          { x: rad * 0.92, y: rad * 0.65 },
          { x: -rad * 0.92, y: rad * 0.65 },
        ];
      case 'star':
        return starPolygonPoints(5, rad * 1.04, rad * 0.48, -90);
    }
  }

  private drawStake(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    stake: RingStake,
    scale: number
  ): void {
    const r = Math.max(12, 16 * scale);
    ctx.save();

    // Base shadow & glowing collar
    ctx.fillStyle = 'rgba(18, 12, 38, 0.45)';
    ctx.beginPath();
    ctx.ellipse(x, y + 4, r * 0.92, r * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();

    // Glowing base ring
    ctx.fillStyle = stake.ringGlow > 0 ? '#ffd166' : '#4a3d73';
    ctx.strokeStyle = stake.ringGlow > 0 ? '#fff9ec' : '#8fd3f4';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(x, y, r * 0.75, r * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // If ringed, draw glowing carnival ring resting around the base of the peg!
    if (stake.ringedBy !== null) {
      const ringColor = stake.ringedBy === 1 ? '#ff6b6b' : '#4ecdc4';
      ctx.save();
      ctx.shadowColor = '#ffd166';
      ctx.shadowBlur = 10 + stake.ringGlow * 8;
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 6.5;
      ctx.beginPath();
      ctx.ellipse(x, y - 3, r * 0.96, r * 0.44, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = ringColor;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.ellipse(x, y - 3, r * 0.96, r * 0.44, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Vertical wooden/brass peg stem
    ctx.fillStyle = '#f5d491';
    ctx.strokeStyle = '#3a2d5c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x - 4, y - 16 * scale, 8, 17 * scale, 3);
    ctx.fill();
    ctx.stroke();

    // Geometric polygon topper
    const topY = y - 20 * scale;
    const pts = this.getStakeShapePoints(stake.kind, r * 0.85).map((p) => ({ x: x + p.x, y: topY + p.y }));
    ctx.fillStyle = stake.color;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    drawPolygonPath(ctx, pts);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = stake.stroke;
    ctx.lineWidth = 1.2;
    drawPolygonPath(ctx, pts);
    ctx.stroke();

    ctx.restore();
  }

  render(
    ctx: CanvasRenderingContext2D,
    board: BoardRect,
    rushActive: boolean,
    aimCoords: { player: 1 | 2; coord: Point; color: string }[] = []
  ): void {
    const modeTag = this.playerCount === 1 ? '1P SOLO' : '2P CO-OP / VS';
    const title = rushActive
      ? `CARNIVAL RING TOSS (${modeTag}) • ⚡ 2x TICKET RUSH!`
      : `CARNIVAL RING TOSS • ${modeTag}`;
    drawBoardFrame(ctx, board, title);

    const t = this.getGridTransform(board);
    const play = t.play;

    // 1. Glowing carnival marquee lights strip under board header
    const lightY = board.y + 44;
    const bulbCount = Math.max(9, Math.floor((board.w - 36) / 34));
    ctx.save();
    ctx.fillStyle = '#2b2342';
    ctx.fillRect(board.x + 12, board.y + 34, board.w - 24, 20);
    for (let i = 0; i < bulbCount; i++) {
      const bx = board.x + 24 + (i / Math.max(1, bulbCount - 1)) * (board.w - 48);
      const lit = Math.floor(this.elapsed * 4 + i) % 2 === 0;
      ctx.fillStyle = lit ? '#ffd166' : '#ff7b54';
      ctx.beginPath();
      ctx.arc(bx, lightY, lit ? 5 : 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 2. Coordinate Clue Prompt Banner
    const bannerY = board.y + 58;
    const bannerH = 34;
    const bannerX = board.x + 16;
    const bannerW = board.w - 32;

    ctx.save();
    ctx.fillStyle = rushActive ? '#ffe89e' : this.promptFlash > 0.2 ? '#e6f9ff' : '#fff9ec';
    ctx.strokeStyle = '#3a2d5c';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.roundRect(bannerX, bannerY, bannerW, bannerH, 12);
    ctx.fill();
    ctx.stroke();

    // Streak pill left
    const streakW = 78;
    ctx.fillStyle = this.streak >= 2 ? '#f5b726' : '#f3eaff';
    ctx.strokeStyle = '#3a2d5c';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(bannerX + 5, bannerY + 4, streakW, bannerH - 8, 999);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#2b2342';
    ctx.font = 'bold 12px "Varela Round", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`🔥 ${this.streak} Streak`, bannerX + 5 + streakW / 2, bannerY + bannerH / 2 + 0.5);

    // Timer pill right
    const timerW = 72;
    const lowTime = this.timeRemaining <= 10 && !this.finished;
    ctx.fillStyle = lowTime ? '#e94f47' : '#2b2342';
    ctx.beginPath();
    ctx.roundRect(bannerX + bannerW - timerW - 5, bannerY + 4, timerW, bannerH - 8, 999);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 13.5px "Lilita One", cursive';
    ctx.fillText(`⏱ ${Math.ceil(this.timeRemaining)}s`, bannerX + bannerW - timerW / 2 - 5, bannerY + bannerH / 2 + 0.5);

    // Center prompt clue
    ctx.fillStyle = '#2b2342';
    ctx.font = 'bold 15px "Lilita One", cursive';
    ctx.fillText(`⭕ ${this.currentPrompt.text}`, bannerX + bannerW / 2, bannerY + bannerH / 2 + 0.5);
    ctx.restore();

    // 3. Glowing Coordinate Grid Table
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(play.x, play.y, play.w, play.h, 16);
    ctx.clip();

    const bgGrad = ctx.createLinearGradient(play.x, play.y, play.x, play.y + play.h);
    bgGrad.addColorStop(0, '#22184a');
    bgGrad.addColorStop(0.55, '#2d2160');
    bgGrad.addColorStop(1, '#1d1540');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(play.x, play.y, play.w, play.h);

    // Subtle glowing grid lines
    for (let gx = 1; gx <= GRID_COLS; gx++) {
      const sx = t.originX + (gx - 1) * t.stepX;
      ctx.strokeStyle = 'rgba(143, 211, 244, 0.25)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(sx, t.originY - (GRID_ROWS - 1) * t.stepY);
      ctx.lineTo(sx, t.originY);
      ctx.stroke();

      // X-axis number label
      ctx.fillStyle = '#ffd166';
      ctx.font = 'bold 13px "Lilita One", cursive';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(String(gx), sx, t.originY + 8);
    }

    for (let gy = 1; gy <= GRID_ROWS; gy++) {
      const sy = t.originY - (gy - 1) * t.stepY;
      ctx.strokeStyle = 'rgba(143, 211, 244, 0.25)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(t.originX, sy);
      ctx.lineTo(t.originX + (GRID_COLS - 1) * t.stepX, sy);
      ctx.stroke();

      // Y-axis number label
      ctx.fillStyle = '#7bf1a8';
      ctx.font = 'bold 13px "Lilita One", cursive';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(gy), t.originX - 12, sy);
    }

    // Axis title badges (x and y)
    ctx.fillStyle = 'rgba(255, 209, 102, 0.85)';
    ctx.font = 'bold 11px "Varela Round", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('x →', t.originX + (GRID_COLS - 1) * t.stepX + 6, t.originY + 14);
    ctx.fillStyle = 'rgba(123, 241, 168, 0.85)';
    ctx.textAlign = 'center';
    ctx.fillText('y ↑', t.originX - 20, t.originY - (GRID_ROWS - 1) * t.stepY - 12);

    // Intersection dots
    for (let gx = 1; gx <= GRID_COLS; gx++) {
      for (let gy = 1; gy <= GRID_ROWS; gy++) {
        const pt = this.coordToScreen(board, gx, gy);
        ctx.fillStyle = 'rgba(255, 249, 236, 0.32)';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Snapped aim coordinate highlight rings for P1 / P2
    if (!this.finished) {
      for (const aim of aimCoords) {
        const pt = this.coordToScreen(board, aim.coord.x, aim.coord.y);
        ctx.save();
        ctx.strokeStyle = aim.color;
        ctx.lineWidth = 2.6;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.ellipse(pt.x, pt.y, 20, 12, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // Coordinate readout pill
        ctx.fillStyle = aim.color;
        ctx.beginPath();
        ctx.roundRect(pt.x - 24, pt.y + 22, 48, 17, 999);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 10.5px "Varela Round", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`(${aim.coord.x}, ${aim.coord.y})`, pt.x, pt.y + 30.5);
        ctx.restore();
      }
    }

    // Impact pulses
    for (const p of this.pulses) {
      const k = p.age / p.maxAge;
      ctx.save();
      ctx.globalAlpha = 1 - k;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 3.5 * (1 - k * 0.5);
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, p.maxRadius * k, p.maxRadius * k * 0.52, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Draw geometric stakes sorted top-to-bottom (higher y drawn first)
    const scale = Math.min(1, Math.min(play.w / 520, play.h / 320));
    const sortedStakes = [...this.stakes].sort((a, b) => b.gy - a.gy);
    for (const stake of sortedStakes) {
      const pt = this.coordToScreen(board, stake.gx, stake.gy);
      this.drawStake(ctx, pt.x, pt.y, stake, Math.max(0.76, scale));
    }

    // Draw flying glowing carnival rings
    for (const r of this.rings) {
      const ringColor = r.player === 1 ? '#ff6b6b' : '#4ecdc4';
      if (r.bouncing) {
        const alpha = Math.max(0, 1 - r.bounceAge / r.bounceMaxAge);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = ringColor;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.ellipse(r.bx, r.by, 15, 7, r.spin * 0.2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        continue;
      }

      const u = Math.max(0, Math.min(1, r.age / r.duration));
      const targetPos = this.coordToScreen(board, r.targetGx, r.targetGy);
      const px = r.startX + (targetPos.x - r.startX) * u;
      const py = r.startY + (targetPos.y - r.startY) * u;
      const lift = 4 * r.arcHeight * u * (1 - u);
      const rx = 24 * (1.15 - 0.38 * u);
      const ry = rx * (0.62 - 0.16 * u);

      // Shadow on table
      ctx.save();
      ctx.fillStyle = 'rgba(10, 6, 26, 0.35)';
      ctx.beginPath();
      ctx.ellipse(px, py + 4, rx * 0.85, ry * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();

      // Glowing ring in mid-air
      ctx.shadowColor = '#ffd166';
      ctx.shadowBlur = 12;
      ctx.strokeStyle = '#fff9ec';
      ctx.lineWidth = 7.5;
      ctx.beginPath();
      ctx.ellipse(px, py - lift, rx, ry, Math.sin(r.spin) * 0.18, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = ringColor;
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.ellipse(px, py - lift, rx, ry, Math.sin(r.spin) * 0.18, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // End-of-round overlay
    if (this.finished) {
      ctx.fillStyle = 'rgba(20, 14, 42, 0.62)';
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

      ctx.fillStyle = '#1c9b9b';
      ctx.font = 'bold 24px "Lilita One", cursive';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('⭕ RING TOSS COMPLETE!', play.x + play.w / 2, cy0 + 34);

      ctx.fillStyle = '#2b2342';
      ctx.font = 'bold 15px "Varela Round", sans-serif';
      ctx.fillText(
        `${this.ringers} Ringers • ${this.getAccuracy()}% Accuracy • Streak ${this.bestStreak}`,
        play.x + play.w / 2,
        cy0 + 68
      );
      ctx.fillStyle = '#1e8f56';
      ctx.font = 'bold 17px "Lilita One", cursive';
      ctx.fillText(`+${this.ticketsEarned} Bonus Tickets Earned! 🎟️`, play.x + play.w / 2, cy0 + 98);
    }

    ctx.restore();

    // Wooden carnival booth counter ledge at bottom
    const ledgeY = play.y + play.h + 2;
    ctx.save();
    ctx.fillStyle = '#b96d3b';
    ctx.strokeStyle = '#3a2d5c';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.roundRect(play.x, ledgeY, play.w, 24, [4, 4, 12, 12]);
    ctx.fill();
    ctx.stroke();

    // Resting decorative rings on the booth counter
    const origins = this.playerCount === 1
      ? [{ pt: this.getLaunchOrigin(board, 1), color: '#ff6b6b' }]
      : [
          { pt: this.getLaunchOrigin(board, 1), color: '#ff6b6b' },
          { pt: this.getLaunchOrigin(board, 2), color: '#4ecdc4' },
        ];
    for (const o of origins) {
      ctx.strokeStyle = '#fff9ec';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.ellipse(o.pt.x, ledgeY + 11, 16, 6, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = o.color;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.ellipse(o.pt.x, ledgeY + 11, 16, 6, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }
}
