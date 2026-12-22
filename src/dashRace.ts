import type { BoardRect } from './types';
import { drawBoardFrame } from './boardRenderer';
import { drawPolygonPath, regularPolygonPoints, starPolygonPoints } from './geometry';

export type DashObstacleKind = 'spike' | 'double_spike' | 'block' | 'pentagon_bumper' | 'saw_prism';

export interface DashObstacle {
  id: number;
  lane: 1 | 2;
  x: number; // world x in px
  kind: DashObstacleKind;
  w: number;
  h: number;
  passed: boolean;
  hit: boolean;
}

export interface DashSyncGate {
  id: number;
  x: number;
  w: number;
  triggered: boolean;
  succeeded: boolean;
  missed: boolean;
  p1Airborne: boolean;
  p2Airborne: boolean;
}

export interface DashOrb {
  id: number;
  lane: 1 | 2;
  x: number;
  yOffset: number; // height above lane ground
  collected: boolean;
}

export interface DashRunner {
  id: 1 | 2;
  color: string;
  label: string;
  sides: number;
  y: number; // height above lane ground (0 = on ground)
  vy: number;
  rot: number;
  onGround: boolean;
  invuln: number;
  orbs: number;
  dodged: number;
  hits: number;
  score: number;
  streak: number;
  bestStreak: number;
  trail: { x: number; y: number; alpha: number }[];
}

export interface DashTrackDef {
  id: number;
  name: string;
  subtitle: string;
  length: number;
  baseSpeed: number;
  skyTop: string;
  skyMid: string;
  skyBot: string;
  gridColor: string;
  step: number;
  patterns: DashObstacleKind[];
  syncEvery: number; // place a dual-player sync jump gate every N obstacles
}

export const DASH_TRACKS: DashTrackDef[] = [
  {
    id: 1,
    name: 'Track 1: Neon Midway Sprint',
    subtitle: 'Classic spikes, step-on blocks & Co-op Sync Gates!',
    length: 4800,
    baseSpeed: 270,
    skyTop: '#241b4b',
    skyMid: '#35276b',
    skyBot: '#26204a',
    gridColor: 'rgba(76, 201, 240, 0.14)',
    step: 300,
    patterns: ['spike', 'block', 'spike', 'pentagon_bumper', 'block', 'double_spike'],
    syncEvery: 4,
  },
  {
    id: 2,
    name: 'Track 2: Coordinate Canyon',
    subtitle: 'Stepped polygon blocks, bumpers & tight Sync Gates!',
    length: 5200,
    baseSpeed: 288,
    skyTop: '#162b4d',
    skyMid: '#1f4970',
    skyBot: '#142640',
    gridColor: 'rgba(46, 196, 182, 0.16)',
    step: 285,
    patterns: ['block', 'pentagon_bumper', 'double_spike', 'block', 'saw_prism', 'spike'],
    syncEvery: 3,
  },
  {
    id: 3,
    name: 'Track 3: Perimeter Gauntlet',
    subtitle: 'Spinning saw prisms, twin spikes & rapid Co-op Syncs!',
    length: 5500,
    baseSpeed: 302,
    skyTop: '#3a1647',
    skyMid: '#5c2059',
    skyBot: '#291233',
    gridColor: 'rgba(255, 159, 104, 0.16)',
    step: 275,
    patterns: ['saw_prism', 'double_spike', 'block', 'pentagon_bumper', 'saw_prism', 'double_spike'],
    syncEvery: 3,
  },
  {
    id: 4,
    name: 'Track 4: Grand Finale Hyper-Track',
    subtitle: 'All polygon hazards at carnival turbo speed!',
    length: 5800,
    baseSpeed: 318,
    skyTop: '#1c1438',
    skyMid: '#482068',
    skyBot: '#1f163b',
    gridColor: 'rgba(255, 209, 102, 0.18)',
    step: 268,
    patterns: ['double_spike', 'saw_prism', 'pentagon_bumper', 'block', 'saw_prism', 'double_spike'],
    syncEvery: 3,
  },
];

export interface DashCallbacks {
  onOrbCollect: (lane: 1 | 2, screenX: number, screenY: number) => void;
  onSpikeHit: (lane: 1 | 2, screenX: number, screenY: number, heartsLeft: number) => void;
  onSyncGateSuccess: (screenX: number, screenY: number) => void;
  onSyncGateMiss: (screenX: number, screenY: number) => void;
  onJump: (lane: 1 | 2) => void;
  onFinish: (won: boolean, totalOrbs: number, totalDodged: number, bestStreak: number, syncClears: number) => void;
}

const GRAVITY = 1580; // px/sec^2
const JUMP_VEL = 605; // px/sec
const RUNNER_SIZE = 28;
const RUNNER_SCREEN_X_RATIO = 0.22;
const MAX_TEAM_HEARTS = 3;

export class PolygonDashRace {
  trackIndex = 0;
  track: DashTrackDef = DASH_TRACKS[0];
  playerCount: 1 | 2 = 2;
  worldX = 0;
  finished = false;
  lost = false;
  finishNotified = false;
  time = 0;
  finishTime = 0;
  ticketsEarned = 0;
  teamHearts = MAX_TEAM_HEARTS;
  syncClears = 0;
  syncTotal = 0;

  p1: DashRunner;
  p2: DashRunner;
  obstacles: DashObstacle[] = [];
  syncGates: DashSyncGate[] = [];
  orbs: DashOrb[] = [];

  constructor() {
    this.p1 = this.makeRunner(1, '#e94f47', 'P1', 4);
    this.p2 = this.makeRunner(2, '#1c9b9b', 'P2', 6);
    this.reset(0, 2);
  }

  private makeRunner(id: 1 | 2, color: string, label: string, sides: number): DashRunner {
    return {
      id,
      color,
      label,
      sides,
      y: 0,
      vy: 0,
      rot: 0,
      onGround: true,
      invuln: 0,
      orbs: 0,
      dodged: 0,
      hits: 0,
      score: 0,
      streak: 0,
      bestStreak: 0,
      trail: [],
    };
  }

  getActiveRunners(): DashRunner[] {
    return this.playerCount === 1 ? [this.p1] : [this.p1, this.p2];
  }

  getWinner(): 1 | 2 | 'tie' {
    if (this.playerCount === 1) return 1;
    if (this.p1.score > this.p2.score) return 1;
    if (this.p2.score > this.p1.score) return 2;
    if (this.p1.orbs !== this.p2.orbs) return this.p1.orbs > this.p2.orbs ? 1 : 2;
    if (this.p1.hits !== this.p2.hits) return this.p1.hits < this.p2.hits ? 1 : 2;
    return 'tie';
  }

  reset(trackIdx = this.trackIndex, playerCount: 1 | 2 = this.playerCount): void {
    this.trackIndex = ((trackIdx % DASH_TRACKS.length) + DASH_TRACKS.length) % DASH_TRACKS.length;
    this.track = DASH_TRACKS[this.trackIndex];
    this.playerCount = playerCount;
    this.worldX = 0;
    this.finished = false;
    this.lost = false;
    this.finishNotified = false;
    this.time = 0;
    this.finishTime = 0;
    this.ticketsEarned = 0;
    this.teamHearts = MAX_TEAM_HEARTS;
    this.syncClears = 0;
    this.syncTotal = 0;
    this.p1 = this.makeRunner(1, '#e94f47', 'P1', 4);
    this.p2 = this.makeRunner(2, '#1c9b9b', 'P2', 6);
    this.obstacles = [];
    this.syncGates = [];
    this.orbs = [];

    let obsId = 1;
    let orbId = 1;
    let gateId = 1;
    const { length, step, patterns, syncEvery } = this.track;

    let beat = 0;
    for (let x = 520; x < length - 380; x += step, beat++) {
      // Every Nth beat, place a Synchronized Jump Gate (or Bonus Jump Gate in 1P mode)
      if (beat > 0 && beat % syncEvery === 0) {
        this.syncGates.push({
          id: gateId++,
          x,
          w: 44,
          triggered: false,
          succeeded: false,
          missed: false,
          p1Airborne: false,
          p2Airborne: false,
        });
        this.syncTotal++;
        this.orbs.push({ id: orbId++, lane: 1, x: x + 22, yOffset: 82, collected: false });
        if (this.playerCount === 2) {
          this.orbs.push({ id: orbId++, lane: 2, x: x + 22, yOffset: 82, collected: false });
        }
        continue;
      }

      const kind1 = patterns[beat % patterns.length];
      const kind2 = patterns[(beat + 2) % patterns.length];

      const laneConfigs: readonly (readonly [1 | 2, DashObstacleKind, number])[] =
        this.playerCount === 1
          ? [[1, kind1, 0]]
          : [
              [1, kind1, 0],
              [2, kind2, 62],
            ];

      for (const [lane, kind, offset] of laneConfigs) {
        const ox = x + offset;
        const w =
          kind === 'double_spike'
            ? 54
            : kind === 'block'
            ? 48
            : kind === 'pentagon_bumper'
            ? 38
            : kind === 'saw_prism'
            ? 36
            : 30;
        const h =
          kind === 'block'
            ? 36
            : kind === 'pentagon_bumper'
            ? 36
            : kind === 'saw_prism'
            ? 36
            : 32;

        this.obstacles.push({
          id: obsId++,
          lane,
          x: ox,
          kind,
          w,
          h,
          passed: false,
          hit: false,
        });

        this.orbs.push({
          id: orbId++,
          lane,
          x: ox + w * 0.5,
          yOffset: kind === 'block' ? 88 : 76,
          collected: false,
        });
      }

      if (beat % 2 === 1) {
        this.orbs.push({ id: orbId++, lane: 1, x: x + step * 0.52, yOffset: 22, collected: false });
        if (this.playerCount === 2) {
          this.orbs.push({ id: orbId++, lane: 2, x: x + step * 0.65, yOffset: 22, collected: false });
        }
      }
    }
  }

  jump(lane: 1 | 2, cb?: DashCallbacks): void {
    if (this.finished) return;
    if (this.playerCount === 1 && lane === 2) return;
    const r = lane === 1 ? this.p1 : this.p2;
    if (r.onGround) {
      r.vy = JUMP_VEL;
      r.onGround = false;
      cb?.onJump(lane);
    }
  }

  getProgress(): number {
    return Math.min(1, Math.max(0, this.worldX / this.track.length));
  }

  private getLaneGeometry(board: BoardRect) {
    const innerTop = board.y + 42;
    const innerH = board.h - 52;
    const laneH = this.playerCount === 1 ? innerH : innerH / 2;
    const p1GroundY = this.playerCount === 1 ? innerTop + innerH - 22 : innerTop + laneH - 18;
    const p2GroundY = innerTop + laneH * 2 - 14;
    const runnerScreenX = board.x + board.w * RUNNER_SCREEN_X_RATIO;
    return { innerTop, innerH, laneH, p1GroundY, p2GroundY, runnerScreenX };
  }

  update(dt: number, board: BoardRect, rushActive: boolean, cb: DashCallbacks): void {
    this.time += dt;
    if (this.finished) return;

    const speed = this.track.baseSpeed * (rushActive ? 1.1 : 1.0);
    this.worldX += speed * dt;

    const geom = this.getLaneGeometry(board);
    const activeRunners = this.getActiveRunners();

    for (const r of activeRunners) {
      if (r.invuln > 0) r.invuln = Math.max(0, r.invuln - dt);

      const prevY = r.y;
      r.vy -= GRAVITY * dt;
      r.y += r.vy * dt;
      let landed = false;

      if (r.y <= 0) {
        r.y = 0;
        r.vy = 0;
        landed = true;
      }

      const runnerLeft = this.worldX - RUNNER_SIZE * 0.42;
      const runnerRight = this.worldX + RUNNER_SIZE * 0.42;
      const laneGroundY = r.id === 1 ? geom.p1GroundY : geom.p2GroundY;

      for (const obs of this.obstacles) {
        if (obs.lane !== r.id) continue;
        if (!obs.passed && obs.x + obs.w < runnerLeft) {
          obs.passed = true;
          if (!obs.hit) {
            r.dodged++;
            r.streak++;
            r.bestStreak = Math.max(r.bestStreak, r.streak);
            r.score += 25;
          }
        }

        const overlapX = runnerRight > obs.x + 5 && runnerLeft < obs.x + obs.w - 5;
        if (!overlapX) continue;

        if (obs.kind === 'block') {
          if (prevY >= obs.h - 6 && r.y <= obs.h && r.vy <= 0) {
            r.y = obs.h;
            r.vy = 0;
            landed = true;
          } else if (r.y < obs.h - 8 && !obs.hit && r.invuln <= 0) {
            this.applyHit(obs, r, geom.runnerScreenX, laneGroundY - r.y - RUNNER_SIZE * 0.5, cb);
          }
        } else {
          if (r.y < obs.h - 7 && !obs.hit && r.invuln <= 0) {
            this.applyHit(obs, r, geom.runnerScreenX, laneGroundY - r.y - RUNNER_SIZE * 0.5, cb);
          }
        }
      }

      if (this.finished) return;

      r.onGround = landed;
      if (landed) {
        r.rot = Math.round(r.rot / 90) * 90;
      } else {
        r.rot += 390 * dt;
      }

      for (const orb of this.orbs) {
        if (orb.collected || orb.lane !== r.id) continue;
        const dx = orb.x - this.worldX;
        const dy = orb.yOffset - (r.y + RUNNER_SIZE * 0.5);
        if (dx * dx + dy * dy <= 34 * 34) {
          orb.collected = true;
          r.orbs++;
          r.streak++;
          r.bestStreak = Math.max(r.bestStreak, r.streak);
          r.score += 50;
          cb.onOrbCollect(r.id, geom.runnerScreenX, laneGroundY - orb.yOffset);
        }
      }

      r.trail.push({ x: this.worldX, y: r.y, alpha: 0.75 });
      if (r.trail.length > 14) r.trail.shift();
      for (const tr of r.trail) tr.alpha = Math.max(0, tr.alpha - dt * 2.8);
    }

    // Check Synchronized Jump Gates (or Solo Bonus Jump Gates in 1P mode)!
    const midY = geom.innerTop + geom.innerH * 0.5;
    for (const gate of this.syncGates) {
      if (gate.succeeded || gate.missed) continue;
      if (this.worldX >= gate.x - 42 && this.worldX <= gate.x + gate.w + 38) {
        gate.triggered = true;
        if (this.p1.y > 18) gate.p1Airborne = true;
        if (this.playerCount === 1 || this.p2.y > 18) gate.p2Airborne = true;
        if (gate.p1Airborne && gate.p2Airborne) {
          gate.succeeded = true;
          this.syncClears++;
          this.p1.streak += 2;
          this.p1.bestStreak = Math.max(this.p1.bestStreak, this.p1.streak);
          this.p1.score += 100;
          if (this.playerCount === 2) {
            this.p2.streak += 2;
            this.p2.bestStreak = Math.max(this.p2.bestStreak, this.p2.streak);
            this.p2.score += 100;
          }
          cb.onSyncGateSuccess(geom.runnerScreenX + 20, midY);
        }
      } else if (gate.triggered && this.worldX > gate.x + gate.w + 42) {
        gate.missed = true;
        cb.onSyncGateMiss(geom.runnerScreenX, midY);
      }
    }

    if (this.worldX >= this.track.length && !this.finishNotified) {
      this.finished = true;
      this.lost = false;
      this.finishTime = this.time;
      this.finishNotified = true;
      const totalOrbs = this.p1.orbs + (this.playerCount === 2 ? this.p2.orbs : 0);
      const totalDodged = this.p1.dodged + (this.playerCount === 2 ? this.p2.dodged : 0);
      const bestStreak = this.playerCount === 2 ? Math.max(this.p1.bestStreak, this.p2.bestStreak) : this.p1.bestStreak;
      cb.onFinish(true, totalOrbs, totalDodged, bestStreak, this.syncClears);
    }
  }

  private applyHit(
    obs: DashObstacle,
    r: DashRunner,
    sx: number,
    sy: number,
    cb: DashCallbacks
  ): void {
    obs.hit = true;
    r.invuln = 0.85;
    r.streak = 0;
    r.hits++;
    r.score = Math.max(0, r.score - 40);
    this.teamHearts = Math.max(0, this.teamHearts - 1);
    cb.onSpikeHit(r.id, sx, sy, this.teamHearts);
    if (this.teamHearts <= 0 && !this.finishNotified) {
      this.finished = true;
      this.lost = true;
      this.finishTime = this.time;
      this.finishNotified = true;
      const totalOrbs = this.p1.orbs + (this.playerCount === 2 ? this.p2.orbs : 0);
      const totalDodged = this.p1.dodged + (this.playerCount === 2 ? this.p2.dodged : 0);
      const bestStreak = this.playerCount === 2 ? Math.max(this.p1.bestStreak, this.p2.bestStreak) : this.p1.bestStreak;
      cb.onFinish(false, totalOrbs, totalDodged, bestStreak, this.syncClears);
    }
  }

  private drawCrown(ctx: CanvasRenderingContext2D, x: number, y: number, scale = 1): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.fillStyle = '#ffd166';
    ctx.strokeStyle = '#2b2342';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-12, 6);
    ctx.lineTo(-14, -7);
    ctx.lineTo(-5, -1);
    ctx.lineTo(0, -11);
    ctx.lineTo(5, -1);
    ctx.lineTo(14, -7);
    ctx.lineTo(12, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Crown jewels
    ctx.fillStyle = '#e94f47';
    ctx.beginPath();
    ctx.arc(0, 1, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  render(ctx: CanvasRenderingContext2D, board: BoardRect, rushActive: boolean): void {
    const modeTag = this.playerCount === 1 ? '1P SOLO' : '2P RACE';
    const title = rushActive
      ? `${this.track.name.toUpperCase()} (${modeTag}) • ⚡ TICKET RUSH 2x!`
      : `${this.track.name.toUpperCase()} • ${modeTag}`;
    drawBoardFrame(ctx, board, title);

    const geom = this.getLaneGeometry(board);
    const padX = 12;
    const trackLeft = board.x + padX;
    const trackW = board.w - padX * 2;
    const trackTop = board.y + 40;
    const trackH = board.h - 48;

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(trackLeft, trackTop, trackW, trackH, 14);
    ctx.clip();

    // Themed sky gradient per track
    const skyGrad = ctx.createLinearGradient(0, trackTop, 0, trackTop + trackH);
    skyGrad.addColorStop(0, rushActive ? '#3d1c5a' : this.track.skyTop);
    skyGrad.addColorStop(0.5, rushActive ? '#61255e' : this.track.skyMid);
    skyGrad.addColorStop(1, this.track.skyBot);
    ctx.fillStyle = skyGrad;
    ctx.fillRect(trackLeft, trackTop, trackW, trackH);

    // Highlight winning lane when finished & won!
    const midY = trackTop + trackH / 2;
    const winner = this.finished && !this.lost ? this.getWinner() : null;
    if (winner && this.playerCount === 2) {
      const pulse = 0.22 + 0.08 * Math.sin(this.time * 5);
      if (winner === 1 || winner === 'tie') {
        ctx.fillStyle = `rgba(255, 209, 102, ${pulse})`;
        ctx.fillRect(trackLeft, trackTop, trackW, trackH / 2);
      }
      if (winner === 2 || winner === 'tie') {
        ctx.fillStyle = `rgba(255, 209, 102, ${pulse})`;
        ctx.fillRect(trackLeft, midY, trackW, trackH / 2);
      }
    }

    // Scrolling geometric parallax grid
    const bgStep = 90;
    const bgOffset = (this.worldX * 0.45) % bgStep;
    ctx.strokeStyle = rushActive ? 'rgba(255, 209, 102, 0.2)' : this.track.gridColor;
    ctx.lineWidth = 1.5;
    for (let x = trackLeft - bgOffset; x < trackLeft + trackW + bgStep; x += bgStep) {
      ctx.beginPath();
      ctx.moveTo(x, trackTop);
      ctx.lineTo(x, trackTop + trackH);
      ctx.stroke();
    }

    // Lane divider (2-Player mode only)
    if (this.playerCount === 2) {
      ctx.strokeStyle = 'rgba(255, 249, 236, 0.25)';
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.moveTo(trackLeft, midY);
      ctx.lineTo(trackLeft + trackW, midY);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Draw Synchronized / Bonus Jump Gates
    for (const gate of this.syncGates) {
      const gx = geom.runnerScreenX + (gate.x - this.worldX);
      if (gx + gate.w < trackLeft - 30 || gx > trackLeft + trackW + 30) continue;

      ctx.save();
      const gateColor = gate.succeeded
        ? '#2eb872'
        : gate.missed
        ? 'rgba(255, 107, 107, 0.45)'
        : '#ffd166';
      ctx.globalAlpha = gate.succeeded ? 0.35 : 0.92;
      ctx.strokeStyle = gateColor;
      ctx.lineWidth = 3.5;
      ctx.setLineDash(gate.succeeded ? [] : [8, 6]);
      ctx.beginPath();
      ctx.moveTo(gx + gate.w * 0.5, trackTop + 12);
      ctx.lineTo(gx + gate.w * 0.5, trackTop + trackH - 12);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = gateColor;
      ctx.strokeStyle = '#2b2342';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(gx - 28, midY - 13, gate.w + 56, 26, 999);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#2b2342';
      ctx.font = 'bold 11px "Lilita One", cursive';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        gate.succeeded
          ? '✓ BONUS +20!'
          : this.playerCount === 1
          ? '⚡ BONUS JUMP!'
          : '⚡ SYNC JUMP!',
        gx + gate.w * 0.5,
        midY + 0.5
      );
      ctx.restore();
    }

    // Draw active lanes
    for (const r of this.getActiveRunners()) {
      const groundY = r.id === 1 ? geom.p1GroundY : geom.p2GroundY;
      const accent = r.color;

      // Ground strip
      ctx.fillStyle = '#1b1438';
      ctx.fillRect(trackLeft, groundY, trackW, 24);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(trackLeft, groundY);
      ctx.lineTo(trackLeft + trackW, groundY);
      ctx.stroke();

      const tickStep = 44;
      const tickOff = this.worldX % tickStep;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.lineWidth = 2;
      for (let x = trackLeft - tickOff; x < trackLeft + trackW + tickStep; x += tickStep) {
        ctx.beginPath();
        ctx.moveTo(x, groundY + 3);
        ctx.lineTo(x - 10, groundY + 17);
        ctx.stroke();
      }

      // Lane label + live score pill
      const pillY = r.id === 1 ? trackTop + 8 : midY + 8;
      const pillText =
        r.id === 1
          ? `P1: W / Space  •  ${r.score} pts`
          : `P2: ↑ / Enter  •  ${r.score} pts`;
      ctx.font = 'bold 11.5px "Varela Round", sans-serif';
      const pillW = Math.max(132, ctx.measureText(pillText).width + 20);
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.roundRect(trackLeft + 8, pillY, pillW, 22, 999);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pillText, trackLeft + 8 + pillW / 2, pillY + 11);

      // Obstacles in this lane
      for (const obs of this.obstacles) {
        if (obs.lane !== r.id) continue;
        const sx = geom.runnerScreenX + (obs.x - this.worldX);
        if (sx + obs.w < trackLeft - 24 || sx > trackLeft + trackW + 24) continue;

        if (obs.kind === 'block') {
          ctx.fillStyle = '#4cc9f0';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.roundRect(sx, groundY - obs.h, obs.w, obs.h, 5);
          ctx.fill();
          ctx.stroke();
          ctx.strokeStyle = 'rgba(43, 35, 66, 0.45)';
          ctx.lineWidth = 1.6;
          ctx.strokeRect(sx + 6, groundY - obs.h + 6, obs.w - 12, obs.h - 12);
        } else if (obs.kind === 'pentagon_bumper') {
          const cx = sx + obs.w * 0.5;
          const cy = groundY - obs.h * 0.5;
          const pts = regularPolygonPoints(5, obs.w * 0.52, -90).map((p) => ({ x: cx + p.x, y: cy + p.y }));
          ctx.fillStyle = '#9b5de5';
          ctx.strokeStyle = '#fff9ec';
          ctx.lineWidth = 2.2;
          drawPolygonPath(ctx, pts);
          ctx.fill();
          ctx.stroke();
        } else if (obs.kind === 'saw_prism') {
          const cx = sx + obs.w * 0.5;
          const cy = groundY - obs.h * 0.5;
          const pts = starPolygonPoints(6, obs.w * 0.55, obs.w * 0.3, this.time * 180).map((p) => ({
            x: cx + p.x,
            y: cy + p.y,
          }));
          ctx.fillStyle = '#ff9f1c';
          ctx.strokeStyle = '#fff9ec';
          ctx.lineWidth = 2;
          drawPolygonPath(ctx, pts);
          ctx.fill();
          ctx.stroke();
        } else {
          const spikeCount = obs.kind === 'double_spike' ? 2 : 1;
          const sw = obs.w / spikeCount;
          for (let s = 0; s < spikeCount; s++) {
            const bx = sx + s * sw;
            ctx.fillStyle = '#ff5d8f';
            ctx.strokeStyle = '#fff9ec';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(bx, groundY);
            ctx.lineTo(bx + sw / 2, groundY - obs.h);
            ctx.lineTo(bx + sw, groundY);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = '#ffd166';
            ctx.beginPath();
            ctx.moveTo(bx + sw * 0.28, groundY - 3);
            ctx.lineTo(bx + sw / 2, groundY - obs.h * 0.56);
            ctx.lineTo(bx + sw * 0.72, groundY - 3);
            ctx.closePath();
            ctx.fill();
          }
        }
      }

      // Golden Ticket Orbs
      for (const orb of this.orbs) {
        if (orb.collected || orb.lane !== r.id) continue;
        const sx = geom.runnerScreenX + (orb.x - this.worldX);
        if (sx < trackLeft - 20 || sx > trackLeft + trackW + 20) continue;
        const sy = groundY - orb.yOffset + Math.sin(this.time * 6 + orb.id) * 4;

        const starPts = starPolygonPoints(5, 11, 5.5, this.time * 90 + orb.id * 25).map((p) => ({
          x: sx + p.x,
          y: sy + p.y,
        }));
        ctx.fillStyle = rushActive ? '#fff3b0' : '#ffd166';
        ctx.strokeStyle = '#c98a09';
        ctx.lineWidth = 2;
        drawPolygonPath(ctx, starPts);
        ctx.fill();
        ctx.stroke();
      }

      // Runner trail
      for (const tr of r.trail) {
        const tx = geom.runnerScreenX + (tr.x - this.worldX);
        const ty = groundY - tr.y - RUNNER_SIZE * 0.5;
        ctx.save();
        ctx.globalAlpha = tr.alpha * 0.45;
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.arc(tx, ty, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Geometric Runner Avatar
      const ry = groundY - r.y - RUNNER_SIZE * 0.5;
      const blink = r.invuln > 0 && Math.floor(this.time * 16) % 2 === 0;
      if (!blink) {
        ctx.save();
        ctx.translate(geom.runnerScreenX, ry);
        ctx.rotate((r.rot * Math.PI) / 180);

        const polyPts =
          r.id === 1
            ? [
                { x: -RUNNER_SIZE * 0.5, y: -RUNNER_SIZE * 0.5 },
                { x: RUNNER_SIZE * 0.5, y: -RUNNER_SIZE * 0.5 },
                { x: RUNNER_SIZE * 0.5, y: RUNNER_SIZE * 0.5 },
                { x: -RUNNER_SIZE * 0.5, y: RUNNER_SIZE * 0.5 },
              ]
            : regularPolygonPoints(6, RUNNER_SIZE * 0.56, 0);

        ctx.fillStyle = accent;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.6;
        drawPolygonPath(ctx, polyPts);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(1, -6, 5, 5);
        ctx.fillRect(8, -6, 5, 5);
        ctx.fillStyle = '#2b2342';
        ctx.fillRect(3, -5, 2.5, 3);
        ctx.fillRect(10, -5, 2.5, 3);
        ctx.restore();

        // Draw golden crown floating above the winning runner!
        if (winner === r.id || winner === 'tie') {
          const bob = Math.sin(this.time * 6) * 3;
          this.drawCrown(ctx, geom.runnerScreenX, ry - RUNNER_SIZE * 0.85 + bob, 1.05);
        }
      }
    }

    // Checkered Finish Line Banner
    const finishX = geom.runnerScreenX + (this.track.length - this.worldX);
    if (finishX >= trackLeft - 40 && finishX <= trackLeft + trackW + 40) {
      const sq = 12;
      for (let y = trackTop; y < trackTop + trackH; y += sq) {
        const row = Math.floor((y - trackTop) / sq);
        ctx.fillStyle = row % 2 === 0 ? '#ffffff' : '#2b2342';
        ctx.fillRect(finishX, y, sq, sq);
        ctx.fillStyle = row % 2 === 0 ? '#2b2342' : '#ffffff';
        ctx.fillRect(finishX + sq, y, sq, sq);
      }
      ctx.fillStyle = '#ffd166';
      ctx.strokeStyle = '#2b2342';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(finishX - 28, trackTop + 8, 80, 22, 999);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#2b2342';
      ctx.font = 'bold 12px "Lilita One", cursive';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('FINISH!', finishX + 12, trackTop + 19);
    }

    // Top-right Team Hearts + Progress Bar
    const prog = this.getProgress();
    const barW = Math.min(155, trackW * 0.28);
    const barX = trackLeft + trackW - barW - 12;
    const barY = trackTop + 10;

    // Team Hearts pill
    const heartsStr = '❤️'.repeat(this.teamHearts) + '🖤'.repeat(Math.max(0, MAX_TEAM_HEARTS - this.teamHearts));
    ctx.fillStyle = 'rgba(27, 20, 56, 0.82)';
    ctx.strokeStyle = '#ff5d8f';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(barX - 88, barY - 2, 80, 20, 999);
    ctx.fill();
    ctx.stroke();
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(heartsStr, barX - 48, barY + 8.5);

    ctx.fillStyle = 'rgba(27, 20, 56, 0.78)';
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW, 16, 999);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#2eb872';
    ctx.beginPath();
    ctx.roundRect(barX + 2, barY + 2, Math.max(6, (barW - 4) * prog), 12, 999);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 10.5px "Varela Round", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`RACE ${Math.round(prog * 100)}%`, barX + barW / 2, barY + 8.5);

    // Lost overlay on track
    if (this.finished && this.lost) {
      ctx.fillStyle = 'rgba(27, 20, 56, 0.68)';
      ctx.fillRect(trackLeft, trackTop, trackW, trackH);
      ctx.fillStyle = '#fffaf0';
      ctx.strokeStyle = '#e94f47';
      ctx.lineWidth = 3.5;
      const cw = Math.min(360, trackW - 28);
      const ch = 122;
      ctx.beginPath();
      ctx.roundRect(trackLeft + (trackW - cw) / 2, trackTop + (trackH - ch) / 2, cw, ch, 18);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#e94f47';
      ctx.font = 'bold 24px "Lilita One", cursive';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('RUN OVER — OUT OF HEARTS!', trackLeft + trackW / 2, trackTop + trackH / 2 - 22);
      ctx.fillStyle = '#2b2342';
      ctx.font = 'bold 13.5px "Varela Round", sans-serif';
      const leadStr =
        this.playerCount === 2
          ? `P1: ${this.p1.score} pts  •  P2: ${this.p2.score} pts`
          : `P1 Score: ${this.p1.score} pts`;
      ctx.fillText(leadStr, trackLeft + trackW / 2, trackTop + trackH / 2 + 6);
      ctx.fillStyle = '#5b5274';
      ctx.font = 'bold 12px "Varela Round", sans-serif';
      ctx.fillText('Check the side panel to try again or return to the Map!', trackLeft + trackW / 2, trackTop + trackH / 2 + 30);
    }

    // UNMISTAKABLE WINNER BANNER when Race is Finished & Won!
    if (this.finished && !this.lost && winner) {
      ctx.fillStyle = 'rgba(18, 12, 42, 0.58)';
      ctx.fillRect(trackLeft, trackTop, trackW, trackH);

      const cw = Math.min(430, trackW - 24);
      const ch = this.playerCount === 2 ? 186 : 156;
      const cx = trackLeft + (trackW - cw) / 2;
      const cy = trackTop + (trackH - ch) / 2;

      const bannerColor =
        winner === 1 ? '#e94f47' : winner === 2 ? '#1c9b9b' : '#f5b726';
      const bannerTextColor = winner === 'tie' ? '#2b2342' : '#ffffff';
      const winnerTitle =
        this.playerCount === 1
          ? '🏆 PLAYER 1 FINISHES!'
          : winner === 1
          ? '🏆 PLAYER 1 WINS!'
          : winner === 2
          ? '🏆 PLAYER 2 WINS!'
          : "🤝 IT'S A TIE!";

      // Outer golden celebration glow
      ctx.save();
      ctx.shadowColor = '#ffd166';
      ctx.shadowBlur = 22;
      ctx.fillStyle = '#fffaf0';
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(cx, cy, cw, ch, 20);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Inner crisp border
      ctx.strokeStyle = '#2b2342';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(cx + 3, cy + 3, cw - 6, ch - 6, 17);
      ctx.stroke();

      // Bold high-contrast Winner Header Ribbon
      ctx.fillStyle = bannerColor;
      ctx.beginPath();
      ctx.roundRect(cx + 10, cy + 10, cw - 20, 44, 13);
      ctx.fill();
      ctx.strokeStyle = '#2b2342';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.fillStyle = bannerTextColor;
      ctx.font = `bold ${cw < 320 ? 22 : 27}px "Lilita One", cursive`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(winnerTitle, cx + cw / 2, cy + 33);

      // Score comparison boxes
      const boxTop = cy + 64;
      const boxH = 74;
      if (this.playerCount === 2) {
        const gap = 10;
        const boxW = (cw - 30 - gap) / 2;
        const drawPlayerBox = (r: DashRunner, bx: number, isWin: boolean) => {
          ctx.fillStyle = isWin ? '#fff3cc' : '#f4f1fa';
          ctx.strokeStyle = isWin ? '#f5b726' : '#3a2d5c';
          ctx.lineWidth = isWin ? 3 : 2;
          ctx.beginPath();
          ctx.roundRect(bx, boxTop, boxW, boxH, 12);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = r.color;
          ctx.font = 'bold 15px "Lilita One", cursive';
          ctx.textAlign = 'center';
          ctx.fillText(`${isWin ? '👑 ' : ''}PLAYER ${r.id}`, bx + boxW / 2, boxTop + 17);

          ctx.fillStyle = '#2b2342';
          ctx.font = 'bold 20px "Lilita One", cursive';
          ctx.fillText(`${r.score} pts`, bx + boxW / 2, boxTop + 40);

          ctx.fillStyle = '#5b5274';
          ctx.font = 'bold 11px "Varela Round", sans-serif';
          ctx.fillText(`⭐ ${r.orbs} Orbs • 🔥 ${r.bestStreak} Streak`, bx + boxW / 2, boxTop + 60);
        };

        drawPlayerBox(this.p1, cx + 15, winner === 1 || winner === 'tie');
        drawPlayerBox(this.p2, cx + 15 + boxW + gap, winner === 2 || winner === 'tie');
      } else {
        ctx.fillStyle = '#fff3cc';
        ctx.strokeStyle = '#f5b726';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.roundRect(cx + 22, boxTop, cw - 44, 54, 12);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#2b2342';
        ctx.font = 'bold 20px "Lilita One", cursive';
        ctx.textAlign = 'center';
        ctx.fillText(`👑 ${this.p1.score} pts  •  ⭐ ${this.p1.orbs} Orbs  •  🔥 ${this.p1.bestStreak} Streak`, cx + cw / 2, boxTop + 28);
      }

      // Finish time & tickets footer
      ctx.fillStyle = '#1e8f56';
      ctx.font = 'bold 14.5px "Lilita One", cursive';
      ctx.textAlign = 'center';
      ctx.fillText(
        `⏱ Time: ${this.finishTime.toFixed(1)}s  •  +${this.ticketsEarned} Bonus Tickets!`,
        cx + cw / 2,
        cy + ch - 20
      );
    }

    ctx.restore();
  }
}
