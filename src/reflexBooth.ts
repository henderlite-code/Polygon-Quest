import type { BoardRect, Point } from './types';
import { drawBoardFrame } from './boardRenderer';
import { drawPolygonPath, regularPolygonPoints, starPolygonPoints } from './geometry';

export type TargetShapeKind =
  | 'triangle'
  | 'irregular_tri'
  | 'square'
  | 'rectangle'
  | 'trapezoid'
  | 'pentagon'
  | 'hexagon'
  | 'golden_star';

export interface ReflexRule {
  id: string;
  label: string;
  shortHint: string;
  accent: string;
  matches: (target: PopTarget) => boolean;
}

export interface PopTarget {
  id: number;
  kind: TargetShapeKind;
  sides: number;
  regular: boolean;
  isGoldenStar: boolean;
  // Normalized coordinates inside booth play area [0..1]
  nx: number;
  ny: number;
  vx: number; // normalized units per sec
  vy: number;
  bobPhase: number;
  bobAmp: number;
  radius: number; // base px radius (clamped by booth size)
  color: string;
  stroke: string;
  rot: number;
  vrot: number;
  age: number;
  life: number; // total lifetime in seconds before vanishing
  popped: boolean;
  buzzTimer: number;
}

export interface PopRing {
  x: number;
  y: number;
  color: string;
  age: number;
  maxAge: number;
  maxRadius: number;
}

export interface ThrownBall {
  id: number;
  player: 1 | 2;
  startNx: number;
  startNy: number;
  targetNx: number;
  targetNy: number;
  age: number;
  duration: number;
  arcHeight: number;
  spin: number;
  spinSpeed: number;
  trail: { x: number; y: number; r: number }[];
  resolved: boolean;
  bouncing: boolean;
  bounceAge: number;
  bounceMaxAge: number;
  bx: number;
  by: number;
  bvx: number;
  bvy: number;
  bRadius: number;
}

export interface ReflexCallbacks {
  onThrow?: (player: 1 | 2, startX: number, startY: number) => void;
  onHit: (
    player: 1 | 2,
    screenX: number,
    screenY: number,
    baseTickets: number,
    pointsEarned: number,
    combo: number,
    comboMult: number,
    isGoldenStar: boolean
  ) => void;
  onDecoy: (player: 1 | 2, screenX: number, screenY: number, reason: string) => void;
  onMiss: (player: 1 | 2, screenX: number, screenY: number) => void;
  onRuleShift: (newRule: ReflexRule) => void;
  onFinish: (summary: ReflexSummary) => void;
}

export interface ReflexSummary {
  teamScore: number;
  p1Score: number;
  p2Score: number;
  winner: 1 | 2 | 'tie';
  hits: number;
  decoysHit: number;
  misses: number;
  accuracy: number;
  bestCombo: number;
  p1Hits: number;
  p2Hits: number;
  goldenStarsHit: number;
  ticketsEarned: number;
}

export const REFLEX_RULES: ReflexRule[] = [
  {
    id: 'all',
    label: 'POP: All Shapes!',
    shortHint: 'Every polygon and Golden Star counts! Build a fast combo!',
    accent: '#2eb872',
    matches: () => true,
  },
  {
    id: '4plus',
    label: 'POP: 4+ Sides Only!',
    shortHint: 'Pop squares, rectangles, trapezoids, pentagons, hexagons & Golden Stars. Skip 3-sided triangles!',
    accent: '#3fa7d6',
    matches: (t) => t.isGoldenStar || t.sides >= 4,
  },
  {
    id: 'regular',
    label: 'POP: Regular Polygons!',
    shortHint: 'Pop equal-sided shapes (equilateral triangles, squares, pentagons, hexagons & Golden Stars). Skip stretched/slanted shapes!',
    accent: '#9b5de5',
    matches: (t) => t.isGoldenStar || t.regular,
  },
  {
    id: 'even',
    label: 'POP: Even Sides (4 or 6)!',
    shortHint: 'Pop 4-sided and 6-sided shapes (plus Golden Stars). Skip 3-sided triangles and 5-sided pentagons!',
    accent: '#e94f47',
    matches: (t) => t.isGoldenStar || t.sides % 2 === 0,
  },
];

const ROUND_DURATION = 25;
const RULE_SHIFT_TIME = 12.5; // shift rule halfway through the 25s round

const SHAPE_COLORS: Record<TargetShapeKind, { fill: string; stroke: string }> = {
  triangle: { fill: '#ff6b6b', stroke: '#9b1c1c' },
  irregular_tri: { fill: '#ff9f68', stroke: '#9e3e0b' },
  square: { fill: '#3fa7d6', stroke: '#155c7d' },
  rectangle: { fill: '#4ecdc4', stroke: '#126e68' },
  trapezoid: { fill: '#f78fb3', stroke: '#992b54' },
  pentagon: { fill: '#9b5de5', stroke: '#4d1f8a' },
  hexagon: { fill: '#2eb872', stroke: '#12663c' },
  golden_star: { fill: '#ffd166', stroke: '#b57400' },
};

export class PolygonPopBooth {
  playerCount: 1 | 2 = 2;
  timeRemaining = ROUND_DURATION;
  elapsed = 0;
  finished = false;
  finishNotified = false;

  teamScore = 0;
  p1Score = 0;
  p2Score = 0;
  ticketsEarned = 0;
  combo = 0;
  bestCombo = 0;
  hits = 0;
  decoysHit = 0;
  misses = 0;
  p1Hits = 0;
  p2Hits = 0;
  goldenStarsHit = 0;

  currentRule: ReflexRule = REFLEX_RULES[1];
  nextRule: ReflexRule = REFLEX_RULES[2];
  ruleShifted = false;
  ruleShiftFlash = 0;
  ruleGraceTimer = 0;

  targets: PopTarget[] = [];
  rings: PopRing[] = [];
  balls: ThrownBall[] = [];
  throws = 0;
  p1Cooldown = 0;
  p2Cooldown = 0;
  readonly throwCooldownDuration = 0.17;

  private nextTargetId = 1;
  private nextBallId = 1;
  private spawnTimer = 0.25;
  private roundCounter = 0;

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
    this.ticketsEarned = 0;
    this.combo = 0;
    this.bestCombo = 0;
    this.hits = 0;
    this.decoysHit = 0;
    this.misses = 0;
    this.p1Hits = 0;
    this.p2Hits = 0;
    this.goldenStarsHit = 0;
    this.throws = 0;
    this.p1Cooldown = 0;
    this.p2Cooldown = 0;

    // Pick a deterministic-friendly varied starting rule and distinct mid-round shift rule
    const startOrder = [1, 0, 2, 3];
    const startIdx = startOrder[this.roundCounter % startOrder.length];
    const shiftPool = [2, 1, 3, 2];
    let shiftIdx = shiftPool[this.roundCounter % shiftPool.length];
    if (shiftIdx === startIdx) shiftIdx = (startIdx + 1) % REFLEX_RULES.length;
    this.roundCounter++;

    this.currentRule = REFLEX_RULES[startIdx];
    this.nextRule = REFLEX_RULES[shiftIdx];
    this.ruleShifted = false;
    this.ruleShiftFlash = 0;
    this.ruleGraceTimer = 0;

    this.targets = [];
    this.rings = [];
    this.balls = [];
    this.nextTargetId = 1;
    this.nextBallId = 1;
    this.spawnTimer = 0.15;

    // Seed 4 initial targets immediately so the booth feels lively from frame 1
    for (let i = 0; i < 4; i++) {
      this.spawnTarget(i < 3);
    }
  }

  getCooldownFraction(player: 1 | 2): number {
    const cd = player === 1 ? this.p1Cooldown : this.p2Cooldown;
    return Math.max(0, Math.min(1, cd / this.throwCooldownDuration));
  }

  getWinner(): 1 | 2 | 'tie' {
    if (this.playerCount === 1) return 1;
    if (this.p1Score > this.p2Score) return 1;
    if (this.p2Score > this.p1Score) return 2;
    if (this.p1Hits !== this.p2Hits) return this.p1Hits > this.p2Hits ? 1 : 2;
    return 'tie';
  }

  getComboMultiplier(): number {
    if (this.combo >= 10) return 4;
    if (this.combo >= 6) return 3;
    if (this.combo >= 3) return 2;
    return 1;
  }

  getAccuracy(): number {
    const totalAttempts = this.hits + this.decoysHit + this.misses;
    if (totalAttempts === 0) return 100;
    return Math.round((this.hits / totalAttempts) * 100);
  }

  getSummary(): ReflexSummary {
    return {
      teamScore: this.teamScore,
      p1Score: this.p1Score,
      p2Score: this.p2Score,
      winner: this.getWinner(),
      hits: this.hits,
      decoysHit: this.decoysHit,
      misses: this.misses,
      accuracy: this.getAccuracy(),
      bestCombo: this.bestCombo,
      p1Hits: this.p1Hits,
      p2Hits: this.p2Hits,
      goldenStarsHit: this.goldenStarsHit,
      ticketsEarned: this.ticketsEarned,
    };
  }

  getPlayArea(board: BoardRect): BoardRect {
    const padX = 14;
    const headerH = 92; // board title + awning + rule banner
    const bottomPad = 42; // wooden carnival booth counter ledge at bottom
    return {
      x: board.x + padX,
      y: board.y + headerH,
      w: Math.max(160, board.w - padX * 2),
      h: Math.max(120, board.h - headerH - bottomPad),
    };
  }

  getLaunchOrigin(play: BoardRect, player: 1 | 2): Point {
    const fracX = this.playerCount === 1 ? 0.5 : player === 1 ? 0.27 : 0.73;
    return {
      x: play.x + play.w * fracX,
      y: play.y + play.h + 12,
    };
  }

  private targetToScreen(play: BoardRect, t: PopTarget): Point {
    const bob = Math.sin(this.elapsed * 3.4 + t.bobPhase) * t.bobAmp;
    return {
      x: play.x + t.nx * play.w,
      y: play.y + t.ny * play.h + bob,
    };
  }

  private getEffectiveRadius(play: BoardRect, t: PopTarget): number {
    const scale = Math.min(1, Math.min(play.w / 540, play.h / 340));
    return Math.max(20, t.radius * Math.max(0.76, scale));
  }

  private spawnTarget(forceMatching = false): void {
    const allKinds: TargetShapeKind[] = [
      'triangle',
      'square',
      'pentagon',
      'hexagon',
      'rectangle',
      'trapezoid',
      'irregular_tri',
    ];

    let kind: TargetShapeKind;
    // 13% chance of a rare Golden Star worth 3x!
    const hasGolden = this.targets.some((t) => t.isGoldenStar && !t.popped);
    if (!hasGolden && !forceMatching && Math.random() < 0.14) {
      kind = 'golden_star';
    } else {
      // Ensure at least ~68% of spawned shapes match the current rule
      const wantMatch = forceMatching || Math.random() < 0.68;
      const candidates = allKinds.filter((k) => {
        const probe = this.makeMeta(k);
        const dummy = { ...probe, isGoldenStar: false } as PopTarget;
        return wantMatch ? this.currentRule.matches(dummy) : !this.currentRule.matches(dummy);
      });
      const pool = candidates.length > 0 ? candidates : allKinds;
      kind = pool[Math.floor(Math.random() * pool.length)];
    }

    const meta = this.makeMeta(kind);

    // Pick a non-overlapping normalized spot inside [0.11..0.89] x [0.16..0.84]
    let nx = 0.14 + Math.random() * 0.72;
    let ny = 0.18 + Math.random() * 0.66;
    for (let attempt = 0; attempt < 10; attempt++) {
      const cx = 0.12 + Math.random() * 0.76;
      const cy = 0.17 + Math.random() * 0.66;
      const tooClose = this.targets.some(
        (other) => !other.popped && Math.hypot(other.nx - cx, other.ny - cy) < 0.16
      );
      if (!tooClose) {
        nx = cx;
        ny = cy;
        break;
      }
    }

    const isFloater = Math.random() < 0.52 || kind === 'golden_star';
    const driftSpeed = kind === 'golden_star' ? 0.14 : isFloater ? 0.065 + Math.random() * 0.06 : 0;
    const dir = Math.random() < 0.5 ? -1 : 1;

    const palette = SHAPE_COLORS[kind];
    this.targets.push({
      id: this.nextTargetId++,
      kind,
      sides: meta.sides,
      regular: meta.regular,
      isGoldenStar: kind === 'golden_star',
      nx,
      ny,
      vx: driftSpeed * dir,
      vy: isFloater ? (Math.random() - 0.5) * 0.045 : 0,
      bobPhase: Math.random() * Math.PI * 2,
      bobAmp: kind === 'golden_star' ? 9 : 5,
      radius: kind === 'golden_star' ? 28 : 30,
      color: palette.fill,
      stroke: palette.stroke,
      rot: Math.random() * 24 - 12,
      vrot: kind === 'golden_star' ? 42 : (Math.random() - 0.5) * 18,
      age: 0,
      life: kind === 'golden_star' ? 3.2 : 3.7 + Math.random() * 1.4,
      popped: false,
      buzzTimer: 0,
    });
  }

  private makeMeta(kind: TargetShapeKind): { sides: number; regular: boolean } {
    switch (kind) {
      case 'triangle':
        return { sides: 3, regular: true };
      case 'irregular_tri':
        return { sides: 3, regular: false };
      case 'square':
        return { sides: 4, regular: true };
      case 'rectangle':
        return { sides: 4, regular: false };
      case 'trapezoid':
        return { sides: 4, regular: false };
      case 'pentagon':
        return { sides: 5, regular: true };
      case 'hexagon':
        return { sides: 6, regular: true };
      case 'golden_star':
        return { sides: 5, regular: true };
    }
  }

  throwBallAt(
    player: 1 | 2,
    screenX: number,
    screenY: number,
    board: BoardRect,
    cb: ReflexCallbacks
  ): boolean {
    if (this.finished) return false;
    if (player === 1 && this.p1Cooldown > 0) return false;
    if (player === 2 && this.p2Cooldown > 0) return false;

    if (player === 1) this.p1Cooldown = this.throwCooldownDuration;
    else this.p2Cooldown = this.throwCooldownDuration;

    const play = this.getPlayArea(board);
    const origin = this.getLaunchOrigin(play, player);

    const clampedX = Math.max(play.x + 8, Math.min(play.x + play.w - 8, screenX));
    const clampedY = Math.max(play.y + 8, Math.min(play.y + play.h - 4, screenY));

    const startNx = (origin.x - play.x) / play.w;
    const startNy = (origin.y - play.y) / play.h;
    const targetNx = (clampedX - play.x) / play.w;
    const targetNy = (clampedY - play.y) / play.h;

    const distNorm = Math.hypot(targetNx - startNx, targetNy - startNy);
    const duration = 0.2 + Math.min(1.25, distNorm) * 0.09; // snappy ~0.22s–0.31s flight
    const arcHeight = 38 + Math.min(1.25, distNorm) * 34;
    const spinDir = targetNx >= startNx ? 1 : -1;

    this.balls.push({
      id: this.nextBallId++,
      player,
      startNx,
      startNy,
      targetNx,
      targetNy,
      age: 0,
      duration,
      arcHeight,
      spin: Math.random() * Math.PI * 2,
      spinSpeed: spinDir * (14 + Math.random() * 5),
      trail: [{ x: origin.x, y: origin.y, r: 17 }],
      resolved: false,
      bouncing: false,
      bounceAge: 0,
      bounceMaxAge: 0.28,
      bx: origin.x,
      by: origin.y,
      bvx: 0,
      bvy: 0,
      bRadius: 11,
    });
    this.throws++;
    cb.onThrow?.(player, origin.x, origin.y);
    return true;
  }

  private getBallVisualState(
    play: BoardRect,
    ball: ThrownBall
  ): { x: number; y: number; shadowX: number; shadowY: number; radius: number; lift: number; t: number } {
    const t = Math.max(0, Math.min(1, ball.age / ball.duration));
    const startX = play.x + ball.startNx * play.w;
    const startY = play.y + ball.startNy * play.h;
    const targetX = play.x + ball.targetNx * play.w;
    const targetY = play.y + ball.targetNy * play.h;

    const planeX = startX + (targetX - startX) * t;
    const planeY = startY + (targetY - startY) * t;
    const scaleClamp = Math.min(1, Math.min(play.w / 520, play.h / 310));
    const lift = 4 * ball.arcHeight * Math.max(0.72, scaleClamp) * t * (1 - t);
    const baseRadius = Math.max(12, 16.5 * Math.max(0.76, scaleClamp));
    // Shrinks smoothly as it flies deeper into the booth toward the target plane
    const radius = baseRadius * (1.14 - 0.48 * t);

    return {
      x: planeX,
      y: planeY - lift,
      shadowX: planeX + lift * 0.14,
      shadowY: planeY + 5,
      radius,
      lift,
      t,
    };
  }

  private resolveTargetImpact(
    player: 1 | 2,
    hitX: number,
    hitY: number,
    ballRadius: number,
    play: BoardRect,
    rushActive: boolean,
    cb: ReflexCallbacks,
    strictRadius: boolean
  ): 'hit' | 'decoy' | 'miss' {
    let hitTarget: PopTarget | null = null;
    let hitPos: Point = { x: hitX, y: hitY };

    for (let i = this.targets.length - 1; i >= 0; i--) {
      const t = this.targets[i];
      if (t.popped) continue;
      const pos = this.targetToScreen(play, t);
      const baseRad = this.getEffectiveRadius(play, t);
      const rad = strictRadius ? baseRad * 0.96 : baseRad * 1.24 + ballRadius * 0.45;
      if (Math.hypot(hitX - pos.x, hitY - pos.y) <= rad) {
        hitTarget = t;
        hitPos = pos;
        break;
      }
    }

    if (!hitTarget) {
      if (strictRadius) return 'miss';
      this.misses++;
      this.rings.push({
        x: hitX,
        y: hitY,
        color: player === 1 ? '#e94f47' : '#1c9b9b',
        age: 0,
        maxAge: 0.26,
        maxRadius: 22,
      });
      cb.onMiss(player, hitX, hitY);
      return 'miss';
    }

    const isMatch = this.currentRule.matches(hitTarget) || this.ruleGraceTimer > 0;
    if (isMatch) {
      hitTarget.popped = true;
      this.hits++;
      if (player === 1) this.p1Hits++;
      else this.p2Hits++;
      if (hitTarget.isGoldenStar) this.goldenStarsHit++;

      this.combo++;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      const comboMult = this.getComboMultiplier();

      const baseTickets = hitTarget.isGoldenStar ? 30 : 10;
      const rushMult = rushActive ? 2 : 1;
      const earnedTickets = baseTickets * rushMult;
      const basePoints = hitTarget.isGoldenStar ? 300 : 100;
      const pointsEarned = basePoints * comboMult * rushMult;

      this.teamScore += pointsEarned;
      if (player === 1) this.p1Score += pointsEarned;
      else this.p2Score += pointsEarned;
      this.ticketsEarned += earnedTickets;

      this.rings.push({
        x: hitPos.x,
        y: hitPos.y,
        color: hitTarget.isGoldenStar ? '#ffd166' : hitTarget.color,
        age: 0,
        maxAge: 0.4,
        maxRadius: hitTarget.isGoldenStar ? 56 : 44,
      });

      cb.onHit(
        player,
        hitPos.x,
        hitPos.y,
        baseTickets,
        pointsEarned,
        this.combo,
        comboMult,
        hitTarget.isGoldenStar
      );
      return 'hit';
    } else {
      // Decoy hit! Briefly buzz target and reset combo
      hitTarget.buzzTimer = 0.45;
      this.decoysHit++;
      this.combo = 0;
      this.rings.push({
        x: hitPos.x,
        y: hitPos.y,
        color: '#e94f47',
        age: 0,
        maxAge: 0.35,
        maxRadius: 42,
      });
      const reason =
        this.currentRule.id === '4plus'
          ? '3 Sides!'
          : this.currentRule.id === 'regular'
          ? 'Irregular!'
          : 'Odd Sides!';
      cb.onDecoy(player, hitPos.x, hitPos.y, reason);
      return 'decoy';
    }
  }

  update(dt: number, board: BoardRect, rushActive: boolean, cb: ReflexCallbacks): void {
    this.elapsed += dt;
    const play = this.getPlayArea(board);

    if (this.p1Cooldown > 0) this.p1Cooldown = Math.max(0, this.p1Cooldown - dt);
    if (this.p2Cooldown > 0) this.p2Cooldown = Math.max(0, this.p2Cooldown - dt);

    // Update pop rings even after finish
    for (let i = this.rings.length - 1; i >= 0; i--) {
      this.rings[i].age += dt;
      if (this.rings[i].age >= this.rings[i].maxAge) {
        this.rings.splice(i, 1);
      }
    }

    // Update thrown carnival balls (including post-impact bounce-off)
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      if (b.bouncing) {
        b.bounceAge += dt;
        b.bx += b.bvx * dt;
        b.by += b.bvy * dt;
        b.bvy += 680 * dt;
        b.spin += b.spinSpeed * 0.7 * dt;
        if (b.bounceAge >= b.bounceMaxAge) {
          this.balls.splice(i, 1);
        }
        continue;
      }

      b.age += dt;
      b.spin += b.spinSpeed * dt;
      const vis = this.getBallVisualState(play, b);
      b.trail.push({ x: vis.x, y: vis.y, r: vis.radius });
      if (b.trail.length > 7) b.trail.shift();

      // Near-plane intercept check as the ball descends into the target plane
      if (!this.finished && vis.t >= 0.84 && vis.t < 1) {
        const earlyResult = this.resolveTargetImpact(
          b.player,
          vis.x,
          vis.y,
          vis.radius,
          play,
          rushActive,
          cb,
          true
        );
        if (earlyResult === 'hit') {
          this.balls.splice(i, 1);
          continue;
        } else if (earlyResult === 'decoy') {
          b.resolved = true;
          b.bouncing = true;
          b.bounceAge = 0;
          b.bx = vis.x;
          b.by = vis.y;
          b.bvx = (b.targetNx >= b.startNx ? 1 : -1) * 95 + (Math.random() - 0.5) * 60;
          b.bvy = -125;
          b.bRadius = vis.radius;
          continue;
        }
      }

      if (vis.t >= 1) {
        if (this.finished) {
          this.balls.splice(i, 1);
          continue;
        }
        const targetX = play.x + b.targetNx * play.w;
        const targetY = play.y + b.targetNy * play.h;
        const result = this.resolveTargetImpact(
          b.player,
          targetX,
          targetY,
          vis.radius,
          play,
          rushActive,
          cb,
          false
        );
        if (result === 'hit') {
          this.balls.splice(i, 1);
        } else {
          // Bounce off the wooden back wall or decoy target briefly
          b.resolved = true;
          b.bouncing = true;
          b.bounceAge = 0;
          b.bx = targetX;
          b.by = targetY;
          b.bvx = (b.targetNx >= b.startNx ? 1 : -1) * (result === 'decoy' ? 110 : 65) + (Math.random() - 0.5) * 50;
          b.bvy = result === 'decoy' ? -135 : -90;
          b.bRadius = vis.radius;
        }
      }
    }

    if (this.finished) return;

    this.timeRemaining = Math.max(0, this.timeRemaining - dt);
    if (this.ruleShiftFlash > 0) this.ruleShiftFlash = Math.max(0, this.ruleShiftFlash - dt);
    if (this.ruleGraceTimer > 0) this.ruleGraceTimer = Math.max(0, this.ruleGraceTimer - dt);

    // Mid-round Rule Shift!
    if (!this.ruleShifted && this.timeRemaining <= RULE_SHIFT_TIME) {
      this.ruleShifted = true;
      this.currentRule = this.nextRule;
      this.ruleShiftFlash = 2.0;
      this.ruleGraceTimer = 1.2;
      cb.onRuleShift(this.currentRule);
    }

    // Update active targets
    for (let i = this.targets.length - 1; i >= 0; i--) {
      const t = this.targets[i];
      if (t.popped) {
        this.targets.splice(i, 1);
        continue;
      }
      t.age += dt;
      if (t.buzzTimer > 0) t.buzzTimer = Math.max(0, t.buzzTimer - dt);
      t.rot += t.vrot * dt;
      t.nx += t.vx * dt;
      t.ny += t.vy * dt;

      // Soft bounce inside booth walls
      if (t.nx < 0.09) {
        t.nx = 0.09;
        t.vx = Math.abs(t.vx);
      } else if (t.nx > 0.91) {
        t.nx = 0.91;
        t.vx = -Math.abs(t.vx);
      }
      if (t.ny < 0.15) {
        t.ny = 0.15;
        t.vy = Math.abs(t.vy);
      } else if (t.ny > 0.85) {
        t.ny = 0.85;
        t.vy = -Math.abs(t.vy);
      }

      if (t.age >= t.life) {
        this.targets.splice(i, 1);
      }
    }

    // Spawn new targets steadily, ramping slightly faster in second half
    const maxTargets = this.timeRemaining < 10 ? 7 : 6;
    const spawnInterval = this.timeRemaining < 10 ? 0.52 : 0.66;
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = spawnInterval;
      if (this.targets.length < maxTargets) {
        const matchingAlive = this.targets.filter((t) => this.currentRule.matches(t)).length;
        this.spawnTarget(matchingAlive < 2);
      }
    }

    if (this.timeRemaining <= 0 && !this.finishNotified) {
      this.finished = true;
      this.finishNotified = true;
      cb.onFinish(this.getSummary());
    }
  }

  private getTargetPoints(kind: TargetShapeKind, rad: number, rotDeg: number): Point[] {
    switch (kind) {
      case 'triangle':
        return regularPolygonPoints(3, rad * 1.12, rotDeg - 90);
      case 'irregular_tri': {
        // Visually unmistakable long scalene right-ish triangle
        const raw: Point[] = [
          { x: -rad * 1.15, y: rad * 0.65 },
          { x: rad * 1.15, y: rad * 0.65 },
          { x: -rad * 0.55, y: -rad * 0.95 },
        ];
        return rotatePts(raw, rotDeg);
      }
      case 'square':
        return regularPolygonPoints(4, rad * 1.06, rotDeg + 45);
      case 'rectangle': {
        const raw: Point[] = [
          { x: -rad * 1.28, y: -rad * 0.56 },
          { x: rad * 1.28, y: -rad * 0.56 },
          { x: rad * 1.28, y: rad * 0.56 },
          { x: -rad * 1.28, y: rad * 0.56 },
        ];
        return rotatePts(raw, rotDeg);
      }
      case 'trapezoid': {
        const raw: Point[] = [
          { x: -rad * 0.6, y: -rad * 0.68 },
          { x: rad * 0.6, y: -rad * 0.68 },
          { x: rad * 1.22, y: rad * 0.68 },
          { x: -rad * 1.22, y: rad * 0.68 },
        ];
        return rotatePts(raw, rotDeg);
      }
      case 'pentagon':
        return regularPolygonPoints(5, rad * 1.04, rotDeg - 90);
      case 'hexagon':
        return regularPolygonPoints(6, rad * 1.04, rotDeg);
      case 'golden_star':
        return starPolygonPoints(5, rad * 1.18, rad * 0.54, rotDeg - 90);
    }
  }

  render(ctx: CanvasRenderingContext2D, board: BoardRect, rushActive: boolean): void {
    const title = rushActive
      ? 'POLYGON POP! REFLEX BOOTH • ⚡ TICKET RUSH 2x!'
      : 'MIDWAY REFLEX BOOTH: POLYGON POP!';
    drawBoardFrame(ctx, board, title);

    const play = this.getPlayArea(board);
    const boothTop = board.y + 38;
    const boothLeft = board.x + 12;
    const boothW = board.w - 24;
    const boothH = board.h - 46;

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(boothLeft, boothTop, boothW, boothH, 14);
    ctx.clip();

    // 1. Warm cheerful carnival gallery backdrop
    const bgGrad = ctx.createLinearGradient(0, boothTop, 0, boothTop + boothH);
    bgGrad.addColorStop(0, rushActive ? '#fff1cc' : '#fff8e7');
    bgGrad.addColorStop(1, rushActive ? '#ffe0a3' : '#f4e3c1');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(boothLeft, boothTop, boothW, boothH);

    // Subtle wooden carnival booth slats
    ctx.strokeStyle = 'rgba(138, 90, 43, 0.12)';
    ctx.lineWidth = 2;
    for (let x = boothLeft + 36; x < boothLeft + boothW; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, boothTop);
      ctx.lineTo(x, boothTop + boothH);
      ctx.stroke();
    }

    // Horizontal target gallery rails
    for (const frac of [0.34, 0.68]) {
      const ry = play.y + play.h * frac;
      ctx.fillStyle = 'rgba(160, 102, 48, 0.16)';
      ctx.fillRect(boothLeft, ry, boothW, 8);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.fillRect(boothLeft, ry, boothW, 2);
    }

    // 2. Red & cream striped carnival awning at top
    const awningH = 20;
    const stripeW = 24;
    for (let x = boothLeft, idx = 0; x < boothLeft + boothW + stripeW; x += stripeW, idx++) {
      ctx.fillStyle = idx % 2 === 0 ? '#e94f47' : '#fff9ec';
      ctx.fillRect(x, boothTop, stripeW, awningH - 5);
      // Scalloped bottom edge
      ctx.beginPath();
      ctx.arc(x + stripeW / 2, boothTop + awningH - 5, stripeW / 2, 0, Math.PI);
      ctx.fill();
    }
    ctx.strokeStyle = '#3a2d5c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(boothLeft, boothTop + awningH - 5);
    ctx.lineTo(boothLeft + boothW, boothTop + awningH - 5);
    ctx.stroke();

    // 3. Target Rule Banner + Timer + Combo Strip
    const bannerY = boothTop + awningH + 4;
    const bannerH = 30;
    const isShifting = this.ruleShiftFlash > 0;
    const pulse = isShifting ? 1 + Math.sin(this.elapsed * 22) * 0.03 : 1;

    // Timer Pill (left)
    const timerW = 74;
    const lowTime = this.timeRemaining <= 5 && !this.finished;
    ctx.fillStyle = lowTime ? '#e94f47' : '#2b2342';
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(boothLeft + 8, bannerY, timerW, bannerH, 999);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 14px "Lilita One", cursive';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`⏱ ${this.timeRemaining.toFixed(1)}s`, boothLeft + 8 + timerW / 2, bannerY + bannerH / 2 + 1);

    // Combo Pill (right)
    const comboW = 92;
    const comboMult = this.getComboMultiplier();
    ctx.fillStyle = this.combo >= 3 ? '#ffd166' : '#ffffff';
    ctx.strokeStyle = '#2b2342';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(boothLeft + boothW - comboW - 8, bannerY, comboW, bannerH, 999);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#2b2342';
    ctx.font = 'bold 12.5px "Lilita One", cursive';
    ctx.fillText(
      this.combo >= 2 ? `🔥 x${comboMult} (${this.combo})` : 'COMBO x1',
      boothLeft + boothW - comboW / 2 - 8,
      bannerY + bannerH / 2 + 1
    );

    // Center Target Rule Banner
    const ruleX = boothLeft + timerW + 16;
    const ruleW = Math.max(120, boothW - timerW - comboW - 32);
    ctx.save();
    ctx.translate(ruleX + ruleW / 2, bannerY + bannerH / 2);
    ctx.scale(pulse, pulse);
    ctx.fillStyle = isShifting ? '#ffd166' : this.currentRule.accent;
    ctx.strokeStyle = '#2b2342';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(-ruleW / 2, -bannerH / 2, ruleW, bannerH, 999);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isShifting ? '#2b2342' : '#ffffff';
    ctx.font = `bold ${ruleW < 210 ? 12 : 14.5}px "Lilita One", cursive`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const bannerText = isShifting ? `⚡ RULE SHIFT! ${this.currentRule.label}` : this.currentRule.label;
    ctx.fillText(bannerText, 0, 1);
    ctx.restore();

    // 4. Draw Pop Targets
    for (const t of this.targets) {
      if (t.popped) continue;
      const pos = this.targetToScreen(play, t);
      const baseRad = this.getEffectiveRadius(play, t);

      // Pop-in spring and fade-out shrink
      const popIn = Math.min(1, t.age / 0.18);
      const spring = popIn < 1 ? 0.35 + 0.78 * Math.sin(popIn * Math.PI * 0.65) : 1;
      const timeLeft = t.life - t.age;
      const popOut = timeLeft < 0.28 ? Math.max(0.15, timeLeft / 0.28) : 1;
      const scale = spring * popOut;
      const rad = baseRad * scale;

      const shakeX = t.buzzTimer > 0 ? Math.sin(t.buzzTimer * 55) * 6 : 0;

      ctx.save();
      ctx.translate(pos.x + shakeX, pos.y);

      // Soft drop shadow on booth board
      ctx.fillStyle = 'rgba(43, 35, 66, 0.18)';
      ctx.beginPath();
      ctx.ellipse(2, rad * 0.85, rad * 0.72, rad * 0.22, 0, 0, Math.PI * 2);
      ctx.fill();

      // Golden Star outer sparkle halo
      if (t.isGoldenStar) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 209, 102, 0.75)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, rad * 1.24 + Math.sin(this.elapsed * 10) * 3, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Countdown lifetime ring around target
      const remainFrac = Math.max(0, Math.min(1, timeLeft / t.life));
      ctx.strokeStyle = remainFrac < 0.25 ? '#e94f47' : 'rgba(43, 35, 66, 0.24)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, rad * 1.18, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * remainFrac);
      ctx.stroke();

      // Target Polygon Shape
      const pts = this.getTargetPoints(t.kind, rad, t.rot);
      ctx.fillStyle = t.buzzTimer > 0 ? '#ffd6d4' : t.color;
      ctx.strokeStyle = t.buzzTimer > 0 ? '#c4362f' : '#2b2342';
      ctx.lineWidth = 3;
      drawPolygonPath(ctx, pts);
      ctx.fill();
      ctx.stroke();

      // Inner carnival target gloss highlight
      ctx.save();
      ctx.scale(0.62, 0.62);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.26)';
      drawPolygonPath(ctx, pts);
      ctx.fill();
      ctx.restore();

      // Center label (3x for Golden Star, side count badge for polygons)
      ctx.fillStyle = t.isGoldenStar ? '#2b2342' : '#ffffff';
      ctx.strokeStyle = '#2b2342';
      ctx.lineWidth = 3;
      ctx.font = `bold ${t.isGoldenStar ? 13 : 12}px "Lilita One", cursive`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = t.isGoldenStar ? '3x!' : `${t.sides}`;
      if (!t.isGoldenStar) ctx.strokeText(label, 0, 1);
      ctx.fillText(label, 0, 1);

      ctx.restore();
    }

    // 5. Pop Rings
    for (const r of this.rings) {
      const p = r.age / r.maxAge;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - p);
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 4 * (1 - p) + 1;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 10 + r.maxRadius * p, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 5b. Wooden Carnival Booth Counter Ledge & Ready Balls at Bottom
    const counterY = play.y + play.h + 2;
    const counterH = boothTop + boothH - counterY;
    if (counterH > 6) {
      const woodGrad = ctx.createLinearGradient(0, counterY, 0, counterY + counterH);
      woodGrad.addColorStop(0, '#d9934c');
      woodGrad.addColorStop(0.28, '#b86f2c');
      woodGrad.addColorStop(1, '#8c4e1a');
      ctx.fillStyle = woodGrad;
      ctx.fillRect(boothLeft, counterY, boothW, counterH);

      // Top highlight lip & dark ink border
      ctx.fillStyle = 'rgba(255, 243, 214, 0.45)';
      ctx.fillRect(boothLeft, counterY, boothW, 4);
      ctx.strokeStyle = '#3a2d5c';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(boothLeft, counterY);
      ctx.lineTo(boothLeft + boothW, counterY);
      ctx.stroke();

      // Ready carnival ball(s) sitting on the booth counter
      const stations: (1 | 2)[] = this.playerCount === 1 ? [1] : [1, 2];
      for (const pid of stations) {
        const origin = this.getLaunchOrigin(play, pid);
        const cdFrac = this.getCooldownFraction(pid);
        const readyScale = 1 - cdFrac * 0.55;
        const readyRad = 13.5 * readyScale;

        // Subtle resting shadow on counter
        ctx.fillStyle = 'rgba(43, 35, 66, 0.28)';
        ctx.beginPath();
        ctx.ellipse(origin.x, origin.y + 8, readyRad * 0.95, readyRad * 0.34, 0, 0, Math.PI * 2);
        ctx.fill();

        if (!this.finished) {
          drawCarnivalBall(
            ctx,
            origin.x,
            origin.y + cdFrac * 6,
            readyRad,
            this.elapsed * (pid === 1 ? 0.6 : -0.6),
            pid,
            1 - cdFrac * 0.45
          );
        }

        // Small P1 / P2 badge beside resting ball on counter
        const tagX = origin.x + (pid === 1 ? -34 : 34);
        const tagY = counterY + Math.min(counterH * 0.55, 19);
        ctx.fillStyle = pid === 1 ? '#e94f47' : '#1c9b9b';
        ctx.strokeStyle = '#2b2342';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.roundRect(tagX - 15, tagY - 9, 30, 18, 6);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 10.5px "Lilita One", cursive';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`P${pid}`, tagX, tagY + 0.5);
      }
    }

    // 5c. Thrown Carnival Balls (shadow, subtle trail, parabolic arc, depth scaling, spin)
    for (const b of this.balls) {
      if (b.bouncing) {
        const p = Math.min(1, b.bounceAge / b.bounceMaxAge);
        const alpha = Math.max(0, 1 - p);
        drawCarnivalBall(ctx, b.bx, b.by, b.bRadius * (1 - p * 0.25), b.spin, b.player, alpha);
        continue;
      }

      const vis = this.getBallVisualState(play, b);
      const accentColor = b.player === 1 ? '#e94f47' : '#1c9b9b';

      // Projected depth shadow on the booth plane
      ctx.save();
      const shadowScale = Math.max(0.45, 1 - vis.lift / 180);
      ctx.fillStyle = `rgba(43, 35, 66, ${(0.24 * shadowScale).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(
        vis.shadowX,
        vis.shadowY,
        vis.radius * 0.92 * shadowScale,
        vis.radius * 0.36 * shadowScale,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
      ctx.restore();

      // Subtle motion trail
      for (let idx = 0; idx < b.trail.length - 1; idx++) {
        const pt = b.trail[idx];
        const frac = (idx + 1) / b.trail.length;
        ctx.save();
        ctx.globalAlpha = frac * 0.26;
        ctx.fillStyle = accentColor;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.r * (0.38 + frac * 0.42), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Spinning carnival ball
      drawCarnivalBall(ctx, vis.x, vis.y, vis.radius, b.spin, b.player, 1);
    }

    // 6. Round Complete Winner Banner on Booth Canvas
    if (this.finished) {
      ctx.fillStyle = 'rgba(24, 17, 48, 0.62)';
      ctx.fillRect(boothLeft, boothTop + awningH, boothW, boothH - awningH);

      const winner = this.getWinner();
      const cardW = Math.min(410, boothW - 24);
      const cardH = this.playerCount === 2 ? 190 : 158;
      const cx = boothLeft + (boothW - cardW) / 2;
      const cy = play.y + (play.h - cardH) / 2;

      const bannerColor =
        this.playerCount === 1
          ? '#e94f47'
          : winner === 1
          ? '#e94f47'
          : winner === 2
          ? '#1c9b9b'
          : '#f5b726';
      const bannerTextColor = this.playerCount === 2 && winner === 'tie' ? '#2b2342' : '#ffffff';
      const headline =
        this.playerCount === 1
          ? '🏆 TIME UP! PLAYER 1 FINISHES!'
          : winner === 1
          ? '🏆 PLAYER 1 WINS!'
          : winner === 2
          ? '🏆 PLAYER 2 WINS!'
          : "🤝 IT'S A TIE!";

      ctx.save();
      ctx.shadowColor = '#ffd166';
      ctx.shadowBlur = 18;
      ctx.fillStyle = '#fffaf0';
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(cx, cy, cardW, cardH, 20);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.strokeStyle = '#2b2342';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(cx + 3, cy + 3, cardW - 6, cardH - 6, 17);
      ctx.stroke();

      // High-contrast winner header ribbon
      ctx.fillStyle = bannerColor;
      ctx.beginPath();
      ctx.roundRect(cx + 10, cy + 10, cardW - 20, 42, 13);
      ctx.fill();
      ctx.strokeStyle = '#2b2342';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = bannerTextColor;
      ctx.font = `bold ${cardW < 310 ? 20 : 25}px "Lilita One", cursive`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(headline, cx + cardW / 2, cy + 32);

      const boxTop = cy + 62;
      if (this.playerCount === 2) {
        const gap = 10;
        const boxW = (cardW - 30 - gap) / 2;
        const boxH = 74;
        const drawBox = (pid: 1 | 2, score: number, hits: number, bx: number, color: string, isWin: boolean) => {
          ctx.fillStyle = isWin ? '#fff3cc' : '#f4f1fa';
          ctx.strokeStyle = isWin ? '#f5b726' : '#3a2d5c';
          ctx.lineWidth = isWin ? 3 : 2;
          ctx.beginPath();
          ctx.roundRect(bx, boxTop, boxW, boxH, 12);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = color;
          ctx.font = 'bold 14.5px "Lilita One", cursive';
          ctx.fillText(`${isWin ? '👑 ' : ''}PLAYER ${pid}`, bx + boxW / 2, boxTop + 17);

          ctx.fillStyle = '#2b2342';
          ctx.font = 'bold 20px "Lilita One", cursive';
          ctx.fillText(`${score} pts`, bx + boxW / 2, boxTop + 40);

          ctx.fillStyle = '#5b5274';
          ctx.font = 'bold 11.5px "Varela Round", sans-serif';
          ctx.fillText(`${hits} pops`, bx + boxW / 2, boxTop + 59);
        };
        drawBox(1, this.p1Score, this.p1Hits, cx + 15, '#e94f47', winner === 1 || winner === 'tie');
        drawBox(2, this.p2Score, this.p2Hits, cx + 15 + boxW + gap, '#1c9b9b', winner === 2 || winner === 'tie');
      } else {
        ctx.fillStyle = '#2b2342';
        ctx.font = 'bold 16px "Varela Round", sans-serif';
        ctx.fillText(`Score: ${this.teamScore} pts  •  Accuracy: ${this.getAccuracy()}%`, cx + cardW / 2, boxTop + 24);
      }

      ctx.fillStyle = '#1e8f56';
      ctx.font = 'bold 16px "Lilita One", cursive';
      ctx.fillText(`+${this.ticketsEarned} Bonus Tickets  •  Accuracy ${this.getAccuracy()}%`, cx + cardW / 2, cy + cardH - 22);
    }

    ctx.restore();
  }
}

function drawCarnivalBall(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  spin: number,
  player: 1 | 2,
  alpha: number
): void {
  if (radius <= 1 || alpha <= 0.01) return;
  const primary = player === 1 ? '#e94f47' : '#1c9b9b';
  const secondary = player === 1 ? '#ff8b7b' : '#4ecdc4';

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);

  // Clip to ball sphere for rotating carnival panels
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.clip();

  // Warm cream base sphere
  const baseGrad = ctx.createRadialGradient(-radius * 0.3, -radius * 0.3, radius * 0.1, 0, 0, radius);
  baseGrad.addColorStop(0, '#ffffff');
  baseGrad.addColorStop(0.65, '#fff6e0');
  baseGrad.addColorStop(1, '#e6d3b3');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(-radius, -radius, radius * 2, radius * 2);

  // Rotating carnival striped bands
  ctx.rotate(spin);
  ctx.fillStyle = primary;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, radius * 1.1, -0.45, 0.55);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, radius * 1.1, Math.PI - 0.45, Math.PI + 0.55);
  ctx.closePath();
  ctx.fill();

  // Secondary curved accent seam
  ctx.strokeStyle = secondary;
  ctx.lineWidth = Math.max(1.5, radius * 0.16);
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.58, 0.65, 2.5);
  ctx.stroke();

  // Center gold button dot
  ctx.fillStyle = '#ffd166';
  ctx.strokeStyle = '#2b2342';
  ctx.lineWidth = Math.max(1, radius * 0.1);
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(2, radius * 0.22), 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.restore();

  // Glossy specular highlight (stays top-left regardless of spin)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
  ctx.beginPath();
  ctx.ellipse(-radius * 0.32, -radius * 0.34, radius * 0.28, radius * 0.17, -0.6, 0, Math.PI * 2);
  ctx.fill();

  // Crisp cartoon ink outline
  ctx.strokeStyle = '#2b2342';
  ctx.lineWidth = Math.max(1.8, radius * 0.14);
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.stroke();

  ctx.restore();
}

function rotatePts(pts: Point[], deg: number): Point[] {
  const rad = (deg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return pts.map((p) => ({
    x: p.x * c - p.y * s,
    y: p.x * s + p.y * c,
  }));
}
