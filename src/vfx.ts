import type { FireworkPattern, FireworkRocket, Particle } from './types';
import { audio } from './audio';

// Rich carnival fireworks palette: gold, coral, teal, magenta, sky blue, emerald, warm white
const CARNIVAL_FIREWORK_COLORS = [
  '#ffd166', // gold
  '#ff595e', // coral
  '#00d4c8', // teal
  '#ff4db8', // magenta
  '#4cc9f0', // sky blue
  '#2eb872', // emerald
];

const PALETTE = [...CARNIVAL_FIREWORK_COLORS, '#fff9ec'];

const PATTERNS: FireworkPattern[] = [
  'peony',
  'double_ring',
  'polygon_star',
  'willow',
  'crackle',
];

export interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

interface SkyFlash {
  x: number;
  y: number;
  color: string;
  alpha: number;
  maxAlpha: number;
  radius: number;
  life: number;
  maxLife: number;
}

interface PendingLaunch {
  delay: number;
  x?: number;
  y?: number;
  pattern?: FireworkPattern;
  color?: string;
}

export class VfxSystem {
  particles: Particle[] = [];
  rockets: FireworkRocket[] = [];
  floatingTexts: FloatingText[] = [];
  skyFlashes: SkyFlash[] = [];
  private pendingLaunches: PendingLaunch[] = [];
  private fireworkTimer = 0;
  private salvoTimer = 2.8;
  private rushSparkleTimer = 0;
  private patternCursor = 0;
  private elapsed = 0;

  private getMaxParticles(celebrating: boolean): number {
    return celebrating ? 560 : 300;
  }

  spawnBurst(x: number, y: number, count = 22, colors = PALETTE): void {
    const cap = 340;
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= cap) break;
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const speed = 70 + Math.random() * 190;
      const shapes: Particle['shape'][] = ['circle', 'star', 'poly'];
      this.particles.push({
        x,
        y,
        prevX: x,
        prevY: y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 40,
        size: 5 + Math.random() * 6,
        color: colors[Math.floor(Math.random() * colors.length)],
        alpha: 1,
        life: 0,
        maxLife: 0.75 + Math.random() * 0.55,
        shape: shapes[i % shapes.length],
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 8,
        gravity: 260,
        drag: 0.985,
      });
    }
  }

  spawnFloatingText(x: number, y: number, text: string, color = '#f5b726'): void {
    this.floatingTexts.push({
      x,
      y,
      vy: -48,
      text,
      color,
      life: 0,
      maxLife: 1.25,
    });
  }

  launchFirework(
    width: number,
    height: number,
    targetX?: number,
    targetY?: number,
    forcedPattern?: FireworkPattern,
    forcedColor?: string
  ): void {
    const tx = targetX ?? width * (0.1 + Math.random() * 0.8);
    const ty = targetY ?? height * (0.28 + Math.random() * 0.32);
    const startX = tx + (Math.random() - 0.5) * Math.min(110, width * 0.14);
    const startY = height * 0.94;
    const travelDist = Math.max(120, startY - ty);
    const flightTime = 0.48 + Math.random() * 0.22;
    const vx = (tx - startX) / flightTime;
    const vy = -travelDist / flightTime;

    const c1 = forcedColor ?? CARNIVAL_FIREWORK_COLORS[Math.floor(Math.random() * CARNIVAL_FIREWORK_COLORS.length)];
    let c2 = CARNIVAL_FIREWORK_COLORS[Math.floor(Math.random() * CARNIVAL_FIREWORK_COLORS.length)];
    if (c2 === c1) c2 = '#ffd166';

    const pattern = forcedPattern ?? PATTERNS[this.patternCursor++ % PATTERNS.length];

    this.rockets.push({
      x: startX,
      y: startY,
      vx,
      vy,
      targetY: ty,
      color: c1,
      secondaryColor: c2,
      pattern,
      trailTimer: 0,
      exploded: false,
    });
    audio.playFireworkLaunch();
  }

  /**
   * Queues a choreographed fan salvo of rockets across the sky (deterministic with dt).
   */
  launchSalvo(width: number, height: number, count = 4): void {
    const n = Math.max(2, Math.min(6, count));
    for (let i = 0; i < n; i++) {
      const frac = n === 1 ? 0.5 : 0.12 + (i / (n - 1)) * 0.76;
      const archY = height * (0.31 + Math.abs(frac - 0.5) * 0.22 + (Math.random() - 0.5) * 0.05);
      const color = CARNIVAL_FIREWORK_COLORS[(i + Math.floor(Math.random() * 3)) % CARNIVAL_FIREWORK_COLORS.length];
      const pattern = PATTERNS[(this.patternCursor + i) % PATTERNS.length];
      if (i === 0) {
        this.launchFirework(width, height, width * frac, archY, pattern, color);
      } else {
        this.pendingLaunches.push({
          delay: i * 0.16,
          x: width * frac,
          y: archY,
          pattern,
          color,
        });
      }
    }
  }

  private detonateRocket(r: FireworkRocket, celebrating: boolean): void {
    const cap = this.getMaxParticles(celebrating);
    const isBig = r.pattern === 'double_ring' || r.pattern === 'polygon_star' || r.pattern === 'crackle';
    audio.playFireworkBoom(isBig);

    // 1. Glowing sky flash at detonation point
    this.skyFlashes.push({
      x: r.x,
      y: r.y,
      color: r.color,
      alpha: 0.44,
      maxAlpha: 0.44,
      radius: isBig ? 270 : 210,
      life: 0,
      maxLife: 0.48,
    });

    // 2. Bright white-gold core flash particles
    for (let i = 0; i < 8; i++) {
      if (this.particles.length >= cap) break;
      const a = (Math.PI * 2 * i) / 8 + Math.random() * 0.3;
      const sp = 30 + Math.random() * 55;
      this.particles.push({
        x: r.x,
        y: r.y,
        prevX: r.x,
        prevY: r.y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        size: 5 + Math.random() * 3.5,
        color: '#fff9ec',
        alpha: 1,
        life: 0,
        maxLife: 0.32 + Math.random() * 0.16,
        shape: 'circle',
        rot: 0,
        vrot: 0,
        gravity: 60,
        drag: 0.94,
      });
    }

    // 3. Pattern-specific vibrant firework burst!
    if (r.pattern === 'double_ring') {
      // Outer vibrant color ring + inner golden star ring
      const outerCount = 30;
      for (let i = 0; i < outerCount; i++) {
        if (this.particles.length >= cap) break;
        const a = (Math.PI * 2 * i) / outerCount + (Math.random() - 0.5) * 0.08;
        const speed = 185 + Math.random() * 35;
        this.particles.push({
          x: r.x,
          y: r.y,
          prevX: r.x,
          prevY: r.y,
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          size: 5.5 + Math.random() * 3,
          color: i % 3 === 0 ? r.secondaryColor : r.color,
          alpha: 1,
          life: 0,
          maxLife: 1.05 + Math.random() * 0.35,
          shape: i % 4 === 0 ? 'star' : 'spark',
          rot: a,
          vrot: (Math.random() - 0.5) * 6,
          gravity: 175,
          drag: 0.972,
          trail: true,
          twinkle: true,
          secondary: i % 7 === 0,
        });
      }
      const innerCount = 16;
      for (let i = 0; i < innerCount; i++) {
        if (this.particles.length >= cap) break;
        const a = (Math.PI * 2 * i) / innerCount;
        const speed = 95 + Math.random() * 20;
        this.particles.push({
          x: r.x,
          y: r.y,
          prevX: r.x,
          prevY: r.y,
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          size: 6.5,
          color: '#ffd166',
          alpha: 1,
          life: 0,
          maxLife: 0.85 + Math.random() * 0.25,
          shape: 'star',
          rot: Math.random() * Math.PI,
          vrot: 5,
          gravity: 140,
          drag: 0.968,
          trail: true,
          twinkle: true,
        });
      }
    } else if (r.pattern === 'polygon_star') {
      // Signature Polygon Quest 5-point starburst outline!
      const points = 5;
      const segsPerEdge = 4;
      const rotOffset = -Math.PI / 2 + (Math.random() - 0.5) * 0.35;
      const verts: { x: number; y: number }[] = [];
      for (let k = 0; k < points * 2; k++) {
        const a = rotOffset + (k * Math.PI) / points;
        const rad = k % 2 === 0 ? 220 : 102;
        verts.push({ x: Math.cos(a) * rad, y: Math.sin(a) * rad });
      }
      for (let k = 0; k < verts.length; k++) {
        const v0 = verts[k];
        const v1 = verts[(k + 1) % verts.length];
        for (let s = 0; s < segsPerEdge; s++) {
          if (this.particles.length >= cap) break;
          const t = s / segsPerEdge;
          const vx = v0.x + (v1.x - v0.x) * t;
          const vy = v0.y + (v1.y - v0.y) * t;
          this.particles.push({
            x: r.x,
            y: r.y,
            prevX: r.x,
            prevY: r.y,
            vx,
            vy,
            size: s === 0 && k % 2 === 0 ? 7.5 : 5,
            color: k % 2 === 0 ? r.color : '#ffd166',
            alpha: 1,
            life: 0,
            maxLife: 1.1 + Math.random() * 0.3,
            shape: s === 0 ? 'star' : 'spark',
            rot: Math.random() * Math.PI,
            vrot: 4,
            gravity: 135,
            drag: 0.972,
            trail: true,
            twinkle: true,
            secondary: s === 0 && k % 2 === 0,
          });
        }
      }
    } else if (r.pattern === 'willow') {
      // Graceful cascading golden & carnival glitter willow
      const count = 36;
      for (let i = 0; i < count; i++) {
        if (this.particles.length >= cap) break;
        const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.25;
        const speed = 80 + Math.random() * 145;
        this.particles.push({
          x: r.x,
          y: r.y,
          prevX: r.x,
          prevY: r.y,
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed - 25,
          size: 4.5 + Math.random() * 2.5,
          color: i % 3 === 0 ? '#ffd166' : i % 3 === 1 ? r.color : '#fff3b0',
          alpha: 1,
          life: 0,
          maxLife: 1.45 + Math.random() * 0.55,
          shape: 'glitter',
          rot: 0,
          vrot: 0,
          gravity: 120,
          drag: 0.962,
          trail: true,
          twinkle: true,
        });
      }
    } else if (r.pattern === 'crackle') {
      // Multi-stage crackle shell: primary stars that pop into secondary glitter clusters!
      const count = 24;
      for (let i = 0; i < count; i++) {
        if (this.particles.length >= cap) break;
        const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.2;
        const speed = 130 + Math.random() * 95;
        this.particles.push({
          x: r.x,
          y: r.y,
          prevX: r.x,
          prevY: r.y,
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          size: 5.5 + Math.random() * 3,
          color: i % 2 === 0 ? r.color : r.secondaryColor,
          alpha: 1,
          life: 0,
          maxLife: 0.68 + Math.random() * 0.25,
          shape: 'poly',
          rot: Math.random() * Math.PI,
          vrot: (Math.random() - 0.5) * 9,
          gravity: 165,
          drag: 0.974,
          trail: true,
          secondary: i % 2 === 0,
        });
      }
    } else {
      // Classic lush multi-color peony
      const count = 38;
      const colors = [r.color, r.secondaryColor, '#ffd166', '#fff9ec'];
      for (let i = 0; i < count; i++) {
        if (this.particles.length >= cap) break;
        const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.28;
        const speed = 75 + Math.random() * 175;
        this.particles.push({
          x: r.x,
          y: r.y,
          prevX: r.x,
          prevY: r.y,
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed - 18,
          size: 4.5 + Math.random() * 4.5,
          color: colors[i % colors.length],
          alpha: 1,
          life: 0,
          maxLife: 0.95 + Math.random() * 0.48,
          shape: i % 5 === 0 ? 'star' : i % 3 === 0 ? 'poly' : 'spark',
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 7,
          gravity: 190,
          drag: 0.976,
          trail: true,
          twinkle: i % 2 === 0,
          secondary: i % 9 === 0,
        });
      }
    }
  }

  private spawnSecondaryCrackle(x: number, y: number, color: string, cap: number): void {
    audio.playFireworkCrackle();
    const count = 6;
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= cap) break;
      const a = (Math.PI * 2 * i) / count + Math.random() * 0.5;
      const sp = 45 + Math.random() * 75;
      this.particles.push({
        x,
        y,
        prevX: x,
        prevY: y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        size: 3.2 + Math.random() * 2.2,
        color: i % 2 === 0 ? '#fff9ec' : color,
        alpha: 1,
        life: 0,
        maxLife: 0.36 + Math.random() * 0.24,
        shape: 'glitter',
        rot: 0,
        vrot: 0,
        gravity: 110,
        drag: 0.94,
        twinkle: true,
      });
    }
  }

  update(dt: number, celebrating: boolean, width: number, height: number, rushActive = false): void {
    this.elapsed += dt;
    const cap = this.getMaxParticles(celebrating);

    // Process queued salvo launches
    for (let i = this.pendingLaunches.length - 1; i >= 0; i--) {
      const p = this.pendingLaunches[i];
      p.delay -= dt;
      if (p.delay <= 0) {
        this.launchFirework(width, height, p.x, p.y, p.pattern, p.color);
        this.pendingLaunches.splice(i, 1);
      }
    }

    if (celebrating) {
      this.fireworkTimer -= dt;
      if (this.fireworkTimer <= 0) {
        this.launchFirework(width, height);
        this.fireworkTimer = 0.42 + Math.random() * 0.36;
      }
      this.salvoTimer -= dt;
      if (this.salvoTimer <= 0) {
        this.launchSalvo(width, height, 3 + (Math.random() < 0.5 ? 1 : 0));
        this.salvoTimer = 3.4 + Math.random() * 1.4;
      }
    }

    // Festive golden sparkles during Ticket Rush Hour
    if (rushActive && !celebrating) {
      this.rushSparkleTimer -= dt;
      if (this.rushSparkleTimer <= 0 && this.particles.length < 240) {
        this.rushSparkleTimer = 0.14;
        const colors = ['#ffd166', '#ff6b4a', '#fff3b0', '#2eb872'];
        const px = width * (0.06 + Math.random() * 0.88);
        const py = 58 + Math.random() * 34;
        this.particles.push({
          x: px,
          y: py,
          prevX: px,
          prevY: py,
          vx: (Math.random() - 0.5) * 48,
          vy: 24 + Math.random() * 48,
          size: 4.5 + Math.random() * 4,
          color: colors[Math.floor(Math.random() * colors.length)],
          alpha: 0.95,
          life: 0,
          maxLife: 0.95 + Math.random() * 0.45,
          shape: Math.random() < 0.75 ? 'star' : 'poly',
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 7,
          gravity: 180,
          drag: 0.985,
        });
      }
    }

    // Update sky flashes
    for (let i = this.skyFlashes.length - 1; i >= 0; i--) {
      const sf = this.skyFlashes[i];
      sf.life += dt;
      if (sf.life >= sf.maxLife) {
        this.skyFlashes.splice(i, 1);
      } else {
        sf.alpha = sf.maxAlpha * Math.pow(1 - sf.life / sf.maxLife, 1.6);
      }
    }

    // Update rising rockets & emit glowing ember tails
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.x += r.vx * dt;
      r.y += r.vy * dt;
      r.trailTimer -= dt;
      if (r.trailTimer <= 0 && this.particles.length < cap) {
        r.trailTimer = 0.024;
        this.particles.push({
          x: r.x + (Math.random() - 0.5) * 3,
          y: r.y + 4,
          prevX: r.x,
          prevY: r.y,
          vx: -r.vx * 0.12 + (Math.random() - 0.5) * 24,
          vy: 35 + Math.random() * 45,
          size: 2.6 + Math.random() * 2.2,
          color: Math.random() < 0.6 ? '#ffd166' : '#fff9ec',
          alpha: 0.9,
          life: 0,
          maxLife: 0.24 + Math.random() * 0.16,
          shape: 'glitter',
          rot: 0,
          vrot: 0,
          gravity: 90,
          drag: 0.95,
        });
      }

      if (r.y <= r.targetY) {
        r.exploded = true;
        this.detonateRocket(r, celebrating);
        this.rockets.splice(i, 1);
      }
    }

    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        if (p.secondary) {
          p.secondary = false;
          this.spawnSecondaryCrackle(p.x, p.y, p.color, cap);
        }
        this.particles.splice(i, 1);
        continue;
      }
      p.prevX = p.x;
      p.prevY = p.y;
      const g = p.gravity ?? 260;
      const drag = p.drag ?? 0.985;
      p.vy += g * dt;
      const dragPow = Math.pow(drag, dt * 60);
      p.vx *= dragPow;
      p.vy *= p.shape === 'glitter' ? dragPow : 1;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;
      const baseAlpha = 1 - Math.pow(p.life / p.maxLife, 1.35);
      p.alpha = p.twinkle
        ? baseAlpha * (0.62 + 0.38 * Math.sin(this.elapsed * 32 + i * 1.7))
        : baseAlpha;
    }

    // Update floating texts
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life += dt;
      if (ft.life >= ft.maxLife) {
        this.floatingTexts.splice(i, 1);
        continue;
      }
      ft.y += ft.vy * dt;
      ft.vy *= 0.96;
    }
  }

  /**
   * Renders atmospheric twilight festival sky tint + glowing firework sky flashes during celebration.
   */
  renderSkyEffects(ctx: CanvasRenderingContext2D, width: number, height: number, celebrating: boolean): void {
    if (celebrating) {
      // Rich twilight carnival festival sky tint so vibrant fireworks pop dramatically
      const skyGrad = ctx.createLinearGradient(0, 0, 0, height);
      skyGrad.addColorStop(0, 'rgba(16, 11, 44, 0.72)');
      skyGrad.addColorStop(0.55, 'rgba(29, 19, 68, 0.46)');
      skyGrad.addColorStop(1, 'rgba(20, 14, 48, 0.24)');
      ctx.save();
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }

    // Glowing radial sky flashes from detonating shells
    if (this.skyFlashes.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const sf of this.skyFlashes) {
        const grad = ctx.createRadialGradient(sf.x, sf.y, 4, sf.x, sf.y, sf.radius);
        grad.addColorStop(0, sf.color);
        grad.addColorStop(0.35, sf.color);
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.globalAlpha = Math.max(0, sf.alpha);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(sf.x, sf.y, sf.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    // Draw rising rockets with glowing comet tails
    for (const r of this.rockets) {
      ctx.save();
      const tailX = r.x - r.vx * 0.055;
      const tailY = r.y - r.vy * 0.055;

      const tailGrad = ctx.createLinearGradient(r.x, r.y, tailX, tailY);
      tailGrad.addColorStop(0, '#fff9ec');
      tailGrad.addColorStop(0.45, r.color);
      tailGrad.addColorStop(1, 'rgba(255, 209, 102, 0)');
      ctx.strokeStyle = tailGrad;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(r.x, r.y);
      ctx.lineTo(tailX, tailY);
      ctx.stroke();

      // Glowing rocket head
      ctx.fillStyle = '#fff9ec';
      ctx.shadowColor = r.color;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Draw particles
    for (const p of this.particles) {
      const alpha = Math.max(0, Math.min(1, p.alpha));
      if (alpha <= 0.01) continue;
      ctx.save();
      ctx.globalAlpha = alpha;

      // Luminous streak behind firework sparks
      if (p.trail && p.prevX !== undefined && p.prevY !== undefined) {
        const dx = p.x - p.prevX;
        const dy = p.y - p.prevY;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1.8, p.size * 0.48);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - dx * 3.4, p.y - dy * 3.4);
        ctx.stroke();
      }

      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;

      if (p.shape === 'glitter') {
        // Crisp 4-point twinkling diamond sparkle
        const r = p.size * 0.85;
        ctx.beginPath();
        ctx.moveTo(0, -r);
        ctx.lineTo(r * 0.35, 0);
        ctx.lineTo(0, r);
        ctx.lineTo(-r * 0.35, 0);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(-r, 0);
        ctx.lineTo(0, r * 0.35);
        ctx.lineTo(r, 0);
        ctx.lineTo(0, -r * 0.35);
        ctx.closePath();
        ctx.fill();
      } else if (p.shape === 'spark' || p.shape === 'circle') {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.55, 0, Math.PI * 2);
        ctx.fill();
        if (p.shape === 'spark') {
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(0, 0, p.size * 0.25, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (p.shape === 'poly') {
        ctx.beginPath();
        for (let k = 0; k < 5; k++) {
          const a = (k * Math.PI * 2) / 5;
          const px = Math.cos(a) * p.size;
          const py = Math.sin(a) * p.size;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      } else {
        // 5-pt star
        ctx.beginPath();
        for (let k = 0; k < 10; k++) {
          const a = (k * Math.PI) / 5;
          const rad = k % 2 === 0 ? p.size : p.size * 0.45;
          const px = Math.cos(a) * rad;
          const py = Math.sin(a) * rad;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // Draw floating ticket/bonus texts
    for (const ft of this.floatingTexts) {
      const alpha = Math.max(0, 1 - Math.pow(ft.life / ft.maxLife, 1.8));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = 'bold 16px "Lilita One", "Varela Round", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#2b2342';
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
  }
}
