import type { BoardRect, ParkAttractionDef, ParkChecklist, PlacedAttraction, Point } from './types';
import { ALL_PARK_ITEMS, PARK_ATTRACTIONS } from './data/levels';
import { drawPolygonPath, pointInPolygon, transformPoints } from './geometry';
import { drawBoardFrame } from './boardRenderer';

export const PARK_COLS = 12;
export const PARK_ROWS = 8;

export interface ParkSnapRing {
  gx: number;
  gy: number;
  age: number;
  maxAge: number;
  color: string;
}

export interface ParkGhostPreview {
  defId: string;
  gx: number;
  gy: number;
  rot: number;
  label?: string;
  accentColor?: string;
}

export interface ParkRenderOptions {
  selectedDefId: string;
  previewRot: number;
  selectedPlacedUid: string | null;
  draggingUid: string | null;
  removeMode: boolean;
  ghosts: ParkGhostPreview[];
  snapRings: ParkSnapRing[];
  popTimers: Map<string, number>;
  time: number;
  animTime?: number;
  keysEarnedCount: number;
  rushActive?: boolean;
}

export function getAttractionDef(defId: string): ParkAttractionDef {
  return ALL_PARK_ITEMS.find((a) => a.id === defId) ?? PARK_ATTRACTIONS[0];
}

export function isAttractionUnlocked(def: ParkAttractionDef, keysEarned: number[]): boolean {
  if (def.isExtra) return true;
  if (!def.unlockedByKey) return true;
  return keysEarned.includes(def.unlockedByKey);
}

export function getUnlockedAttractions(keysEarned: number[]): ParkAttractionDef[] {
  return PARK_ATTRACTIONS.filter((a) => isAttractionUnlocked(a, keysEarned));
}

export function evaluateParkChecklist(placed: PlacedAttraction[]): ParkChecklist {
  const countsByDef = new Map<string, number>();
  let hasTriangleCoaster = false;
  let hasParallelogramGarden = false;
  let hasSymmetricShape = false;
  let extraPolygonCount = 0;

  for (const item of placed) {
    const def = getAttractionDef(item.defId);
    if (def.isExtra) continue;
    countsByDef.set(item.defId, (countsByDef.get(item.defId) ?? 0) + 1);
    if (def.category === 'triangle') hasTriangleCoaster = true;
    else if (def.category === 'parallelogram') hasParallelogramGarden = true;
    else extraPolygonCount++;

    if (def.symmetric) hasSymmetricShape = true;
  }

  let hasCongruentPair = false;
  for (const count of countsByDef.values()) {
    if (count >= 2) {
      hasCongruentPair = true;
      break;
    }
  }

  return {
    hasTriangleCoaster,
    hasParallelogramGarden,
    hasTwoExtraPolygons: extraPolygonCount >= 2,
    hasCongruentPair,
    hasSymmetricShape,
  };
}

export function isChecklistComplete(c: ParkChecklist): boolean {
  return (
    c.hasTriangleCoaster &&
    c.hasParallelogramGarden &&
    c.hasTwoExtraPolygons &&
    c.hasCongruentPair &&
    c.hasSymmetricShape
  );
}

export function countChecklistDone(c: ParkChecklist): number {
  return (
    Number(c.hasTriangleCoaster) +
    Number(c.hasParallelogramGarden) +
    Number(c.hasTwoExtraPolygons) +
    Number(c.hasCongruentPair) +
    Number(c.hasSymmetricShape)
  );
}

export interface ParkGridTransform {
  left: number;
  top: number;
  cell: number;
  width: number;
  height: number;
}

export function getParkGridTransform(board: BoardRect): ParkGridTransform {
  const padX = 42;
  const padTop = 50;
  const padBottom = 32;
  const availW = Math.max(160, board.w - padX * 2);
  const availH = Math.max(120, board.h - padTop - padBottom);
  const cell = Math.min(availW / PARK_COLS, availH / PARK_ROWS);
  const width = cell * PARK_COLS;
  const height = cell * PARK_ROWS;
  const left = board.x + (board.w - width) / 2 + 4;
  const top = board.y + padTop + (availH - height) / 2;
  return { left, top, cell, width, height };
}

export function gridToScreen(t: ParkGridTransform, gx: number, gy: number): Point {
  return {
    x: t.left + gx * t.cell,
    y: t.top + (PARK_ROWS - gy) * t.cell,
  };
}

export function screenToGrid(t: ParkGridTransform, sx: number, sy: number): Point | null {
  const gx = Math.round((sx - t.left) / t.cell);
  const gy = Math.round(PARK_ROWS - (sy - t.top) / t.cell);
  if (gx < 1 || gx > PARK_COLS - 1 || gy < 1 || gy > PARK_ROWS - 1) return null;
  return { x: gx, y: gy };
}

export function hitTestPlacedAttraction(
  t: ParkGridTransform,
  placed: PlacedAttraction[],
  sx: number,
  sy: number
): PlacedAttraction | null {
  for (let i = placed.length - 1; i >= 0; i--) {
    const item = placed[i];
    const def = getAttractionDef(item.defId);
    const center = gridToScreen(t, item.gx, item.gy);
    const poly = transformPoints(def.vertices, center.x, center.y, item.rot, t.cell * 0.92);
    if (pointInPolygon({ x: sx, y: sy }, poly)) {
      return item;
    }
  }
  return null;
}

/**
 * Draws a charming top-down stylized carnival bumper car facing +X in local space.
 */
function drawBumperCar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  carLen: number,
  bodyColor: string,
  stripeColor: string
): void {
  const w = carLen;
  const h = carLen * 0.64;

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  // Soft drop shadow
  ctx.fillStyle = 'rgba(43, 35, 66, 0.25)';
  ctx.beginPath();
  ctx.roundRect(-w * 0.52 + 1.5, -h * 0.52 + 2, w * 1.04, h * 1.04, h * 0.48);
  ctx.fill();

  // Thick dark rubber bumper ring
  ctx.fillStyle = '#312945';
  ctx.strokeStyle = '#1d162c';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.roundRect(-w * 0.54, -h * 0.54, w * 1.08, h * 1.08, h * 0.5);
  ctx.fill();
  ctx.stroke();

  // Subtle glossy highlight along rubber bumper edge
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(-w * 0.48, -h * 0.48, w * 0.96, h * 0.96, h * 0.44);
  ctx.stroke();

  // Chubby painted car body
  ctx.fillStyle = bodyColor;
  ctx.strokeStyle = '#2b2342';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(-w * 0.42, -h * 0.39, w * 0.84, h * 0.78, h * 0.34);
  ctx.fill();
  ctx.stroke();

  // Center racing stripe across hood & trunk
  ctx.fillStyle = stripeColor;
  ctx.fillRect(-w * 0.4, -h * 0.08, w * 0.8, h * 0.16);

  // Cockpit interior recess (slightly rear of center)
  ctx.fillStyle = '#473c63';
  ctx.beginPath();
  ctx.roundRect(-w * 0.26, -h * 0.27, w * 0.36, h * 0.54, h * 0.2);
  ctx.fill();

  // Curved tinted windshield (front of cockpit)
  ctx.fillStyle = '#bfefff';
  ctx.strokeStyle = '#2b2342';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(w * 0.08, -h * 0.24);
  ctx.quadraticCurveTo(w * 0.24, 0, w * 0.08, h * 0.24);
  ctx.lineTo(w * 0.01, h * 0.2);
  ctx.quadraticCurveTo(w * 0.13, 0, w * 0.01, -h * 0.2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Seat back cushion
  ctx.fillStyle = '#e94f47';
  ctx.beginPath();
  ctx.roundRect(-w * 0.24, -h * 0.2, w * 0.1, h * 0.4, 3);
  ctx.fill();

  // Steering wheel ring
  ctx.strokeStyle = '#fff9ec';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.arc(w * 0.01, 0, h * 0.12, 0, Math.PI * 2);
  ctx.stroke();

  // Twin bright front headlights
  ctx.fillStyle = '#fff9c4';
  ctx.strokeStyle = '#2b2342';
  ctx.lineWidth = 0.8;
  for (const sy of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(w * 0.38, sy * h * 0.22, w * 0.065, h * 0.09, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Twin red rear taillights
  ctx.fillStyle = '#ff4d4d';
  for (const sy of [-1, 1]) {
    ctx.beginPath();
    ctx.roundRect(-w * 0.43, sy * h * 0.2 - h * 0.07, w * 0.06, h * 0.14, 2);
    ctx.fill();
  }

  // Rear electric trolley pole cap
  ctx.fillStyle = '#ffd166';
  ctx.strokeStyle = '#2b2342';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.arc(-w * 0.32, 0, h * 0.085, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

function drawTinySpark(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const rad = i % 2 === 0 ? r : r * 0.36;
    const px = Math.cos(a) * rad;
    const py = Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawAttractionDetails(
  ctx: CanvasRenderingContext2D,
  def: ParkAttractionDef,
  center: Point,
  rotDeg: number,
  scale: number,
  time: number
): void {
  ctx.save();
  ctx.translate(center.x, center.y);
  ctx.rotate((rotDeg * Math.PI) / 180);

  if (def.id === 'bumper_pavilion') {
    // 1. Indoor wooden/checkered bumper car rink floor
    const rw = scale * 1.92;
    const rh = scale * 1.14;
    ctx.fillStyle = '#ffe9c7';
    ctx.beginPath();
    ctx.roundRect(-rw / 2, -rh / 2, rw, rh, scale * 0.16);
    ctx.fill();

    // Subtle checkered arena floor tiles
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(-rw / 2, -rh / 2, rw, rh, scale * 0.16);
    ctx.clip();
    const tile = scale * 0.24;
    ctx.fillStyle = 'rgba(255, 123, 84, 0.13)';
    for (let gx = -5; gx <= 5; gx++) {
      for (let gy = -3; gy <= 3; gy++) {
        if ((gx + gy) % 2 === 0) continue;
        ctx.fillRect(gx * tile - tile / 2, gy * tile - tile / 2, tile, tile);
      }
    }
    ctx.restore();

    // Arena safety bumper rail border
    ctx.strokeStyle = '#3a2d5c';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.roundRect(-rw / 2, -rh / 2, rw, rh, scale * 0.16);
    ctx.stroke();

    // Corner golden rail posts
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        ctx.fillStyle = '#ffd166';
        ctx.strokeStyle = '#2b2342';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(sx * (rw * 0.45), sy * (rh * 0.43), scale * 0.07, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // 2. Three lively top-down bumper cars cruising & bumping inside the arena
    const swing = Math.sin(time * 2.6);
    const car1X = -scale * 0.44 + swing * scale * 0.14;
    const car1Y = -scale * 0.16 + Math.cos(time * 2.2) * scale * 0.06;
    const car1Ang = 0.22 + Math.cos(time * 2.6) * 0.22;

    const car2X = scale * 0.44 - swing * scale * 0.14;
    const car2Y = scale * 0.14 - Math.cos(time * 2.2) * scale * 0.06;
    const car2Ang = Math.PI + 0.22 + Math.cos(time * 2.6) * 0.22;

    const car3X = Math.sin(time * 1.9 + 1.2) * scale * 0.18;
    const car3Y = scale * 0.26 - Math.abs(Math.sin(time * 2.6)) * scale * 0.08;
    const car3Ang = -0.35 + Math.sin(time * 1.9) * 0.3;

    drawBumperCar(ctx, car1X, car1Y, car1Ang, scale * 0.52, '#ffe066', '#ff595e');
    drawBumperCar(ctx, car2X, car2Y, car2Ang, scale * 0.52, '#4cc9f0', '#ffffff');
    drawBumperCar(ctx, car3X, car3Y, car3Ang, scale * 0.44, '#ff5d8f', '#ffd166');

    // Electric bump sparks near center when cars swing close
    if (swing > 0.55) {
      const spAlpha = (swing - 0.55) / 0.45;
      ctx.save();
      ctx.globalAlpha = spAlpha;
      drawTinySpark(ctx, 0, -scale * 0.03, scale * 0.13 * spAlpha + 2, '#ffd166');
      drawTinySpark(ctx, scale * 0.1, -scale * 0.14, scale * 0.08, '#ffffff');
      ctx.restore();
    }
  } else if (def.id === 'poly_carousel') {
    // 1. Wooden circular carousel platform deck
    const deckR = scale * 0.94;
    ctx.fillStyle = '#d99b52';
    ctx.strokeStyle = '#5c3710';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, deckR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 2. Six miniature carousel horses/seats peeking around the outer platform
    const horseColors = ['#ffffff', '#ffe6a7', '#bde0fe', '#ffcad4', '#fff9ec', '#caffbf'];
    const saddleColors = ['#e94f47', '#1c9b9b', '#9b5de5'];
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 + time * 0.65;
      const bob = Math.sin(time * 4.2 + i * 1.1) * scale * 0.035;
      const hr = scale * 0.78 + bob;
      ctx.save();
      ctx.translate(Math.cos(a) * hr, Math.sin(a) * hr);
      ctx.rotate(a + Math.PI / 2);

      // Horse body oval
      ctx.fillStyle = horseColors[i % horseColors.length];
      ctx.strokeStyle = '#2b2342';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.ellipse(0, 0, scale * 0.14, scale * 0.075, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Tiny horse head
      ctx.beginPath();
      ctx.arc(scale * 0.12, -scale * 0.02, scale * 0.055, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Colorful saddle + brass pole dot
      ctx.fillStyle = saddleColors[i % saddleColors.length];
      ctx.fillRect(-scale * 0.05, -scale * 0.06, scale * 0.09, scale * 0.12);
      ctx.fillStyle = '#ffd166';
      ctx.beginPath();
      ctx.arc(0, 0, scale * 0.03, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 3. Classic striped scalloped circus canopy
    const canopyR = scale * 0.66;
    const wedges = 12;
    for (let i = 0; i < wedges; i++) {
      const a0 = (i * Math.PI * 2) / wedges + time * 0.65;
      const a1 = ((i + 1) * Math.PI * 2) / wedges + time * 0.65;
      ctx.fillStyle = i % 2 === 0 ? '#e94f47' : '#fff9ec';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, canopyR, a0, a1);
      ctx.closePath();
      ctx.fill();
    }

    // Scalloped golden canopy rim & finial pearls
    ctx.strokeStyle = '#2b2342';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, canopyR, 0, Math.PI * 2);
    ctx.stroke();

    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI * 2) / 12 + time * 0.65;
      ctx.fillStyle = '#ffd166';
      ctx.beginPath();
      ctx.arc(Math.cos(a) * canopyR, Math.sin(a) * canopyR, scale * 0.045, 0, Math.PI * 2);
      ctx.fill();
    }

    // Ornate golden center finial cap
    ctx.fillStyle = '#ffd166';
    ctx.strokeStyle = '#2b2342';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, scale * 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    drawTinySpark(ctx, 0, 0, scale * 0.13, '#fff9ec');
  } else if (def.id === 'ferris_wheel') {
    // 1. Sturdy A-frame support base legs
    ctx.strokeStyle = '#1b4965';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-scale * 0.46, scale * 0.92);
    ctx.lineTo(0, 0);
    ctx.lineTo(scale * 0.46, scale * 0.92);
    ctx.stroke();

    // Base platform bar
    ctx.fillStyle = '#ffd166';
    ctx.strokeStyle = '#2b2342';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(-scale * 0.56, scale * 0.8, scale * 1.12, scale * 0.16, 4);
    ctx.fill();
    ctx.stroke();

    // 2. Concentric double steel wheel rims
    const outerR = scale * 0.72;
    const innerR = scale * 0.48;
    ctx.strokeStyle = '#fff9ec';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, outerR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 249, 236, 0.75)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, innerR, 0, Math.PI * 2);
    ctx.stroke();

    // 3. Spokes, twinkling rim bulbs, and upright passenger gondolas
    const cabinColors = ['#e94f47', '#ffd166', '#2eb872', '#ff7b54', '#9b5de5', '#ff5d8f', '#4cc9f0', '#f5b726'];
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + time * 0.5;
      const gx = Math.cos(a) * outerR;
      const gy = Math.sin(a) * outerR;

      // Spoke
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.82)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(gx, gy);
      ctx.stroke();

      // Twinkling warm bulb on inner rim
      const bulbOn = Math.sin(time * 5 + i) > -0.2;
      ctx.fillStyle = bulbOn ? '#fff3b0' : '#f5b726';
      ctx.beginPath();
      ctx.arc(Math.cos(a) * innerR, Math.sin(a) * innerR, scale * 0.04, 0, Math.PI * 2);
      ctx.fill();

      // Detailed upright passenger gondola (stays level as wheel rotates)
      ctx.save();
      ctx.translate(gx, gy);
      // Hanger stem
      ctx.strokeStyle = '#2b2342';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, scale * 0.08);
      ctx.stroke();

      // Cabin body
      const cw = scale * 0.24;
      const ch = scale * 0.19;
      ctx.fillStyle = cabinColors[i % cabinColors.length];
      ctx.strokeStyle = '#2b2342';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(-cw / 2, scale * 0.05, cw, ch, 4);
      ctx.fill();
      ctx.stroke();

      // Cabin window cutout
      ctx.fillStyle = '#e0f7ff';
      ctx.fillRect(-cw * 0.34, scale * 0.085, cw * 0.68, ch * 0.42);
      ctx.restore();
    }

    // Center ornate axle hub
    ctx.fillStyle = '#e94f47';
    ctx.strokeStyle = '#2b2342';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, scale * 0.17, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    drawTinySpark(ctx, 0, 0, scale * 0.11, '#ffd166');
  } else if (def.id === 'coord_coaster') {
    // 1. Steel support struts underneath the coaster hill
    const p0 = { x: -scale * 0.94, y: scale * 0.64 };
    const p1 = { x: 0, y: -scale * 1.05 };
    const p2 = { x: scale * 0.94, y: scale * 0.64 };

    const evalCurve = (u: number): Point => {
      const inv = 1 - u;
      return {
        x: inv * inv * p0.x + 2 * inv * u * p1.x + u * u * p2.x,
        y: inv * inv * p0.y + 2 * inv * u * p1.y + u * u * p2.y,
      };
    };
    const evalTangent = (u: number): number => {
      const dx = 2 * (1 - u) * (p1.x - p0.x) + 2 * u * (p2.x - p1.x);
      const dy = 2 * (1 - u) * (p1.y - p0.y) + 2 * u * (p2.y - p1.y);
      return Math.atan2(dy, dx);
    };

    // Vertical support trusses
    ctx.strokeStyle = 'rgba(255, 249, 236, 0.42)';
    ctx.lineWidth = 2;
    for (const u of [0.22, 0.38, 0.5, 0.62, 0.78]) {
      const pt = evalCurve(u);
      ctx.beginPath();
      ctx.moveTo(pt.x, pt.y);
      ctx.lineTo(pt.x, scale * 0.85);
      ctx.stroke();
    }

    // Cross-ties along the curved track
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 2;
    for (let i = 1; i <= 15; i++) {
      const u = i / 16;
      const pt = evalCurve(u);
      const ang = evalTangent(u) + Math.PI / 2;
      const tieLen = scale * 0.085;
      ctx.beginPath();
      ctx.moveTo(pt.x - Math.cos(ang) * tieLen, pt.y - Math.sin(ang) * tieLen);
      ctx.lineTo(pt.x + Math.cos(ang) * tieLen, pt.y + Math.sin(ang) * tieLen);
      ctx.stroke();
    }

    // Dual parallel coaster rails
    for (const offset of [-scale * 0.045, scale * 0.045]) {
      ctx.strokeStyle = '#fff9ec';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let i = 0; i <= 24; i++) {
        const u = i / 24;
        const pt = evalCurve(u);
        const nAng = evalTangent(u) + Math.PI / 2;
        const rx = pt.x + Math.cos(nAng) * offset;
        const ry = pt.y + Math.sin(nAng) * offset;
        if (i === 0) ctx.moveTo(rx, ry);
        else ctx.lineTo(rx, ry);
      }
      ctx.stroke();
    }

    // 2. Articulated 3-car rollercoaster train racing along the curve!
    const leadU = (time * 0.42) % 1;
    const carColors = ['#ffd166', '#4cc9f0', '#2eb872'];
    for (let c = 2; c >= 0; c--) {
      const u = leadU - c * 0.095;
      if (u < 0.02 || u > 0.98) continue;
      const pt = evalCurve(u);
      const ang = evalTangent(u);

      ctx.save();
      ctx.translate(pt.x, pt.y);
      ctx.rotate(ang);

      // Car chassis
      const cw = c === 0 ? scale * 0.24 : scale * 0.2;
      const ch = scale * 0.14;
      ctx.fillStyle = carColors[c];
      ctx.strokeStyle = '#2b2342';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(-cw / 2, -ch / 2, cw, ch, c === 0 ? [3, 7, 7, 3] : 3);
      ctx.fill();
      ctx.stroke();

      // Tiny happy rider head dot inside car
      ctx.fillStyle = '#fff9ec';
      ctx.beginPath();
      ctx.arc(-cw * 0.05, 0, ch * 0.26, 0, Math.PI * 2);
      ctx.fill();

      // Lead locomotive headlight
      if (c === 0) {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(cw * 0.36, 0, ch * 0.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  } else if (def.id === 'para_garden') {
    // 1. Manicured darker green inner hedge border
    ctx.strokeStyle = '#157a46';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-scale * 0.72, -scale * 0.62);
    ctx.lineTo(scale * 1.04, -scale * 0.62);
    ctx.lineTo(scale * 0.72, scale * 0.62);
    ctx.lineTo(-scale * 1.04, scale * 0.62);
    ctx.closePath();
    ctx.stroke();

    // 2. Diagonal cream stone walkway through the garden
    ctx.strokeStyle = '#fff4d6';
    ctx.lineWidth = scale * 0.24;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-scale * 0.85, scale * 0.42);
    ctx.lineTo(scale * 0.85, -scale * 0.42);
    ctx.stroke();

    // Stepping stones
    ctx.fillStyle = '#e6d5b8';
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.ellipse(i * scale * 0.3, -i * scale * 0.15, scale * 0.09, scale * 0.06, -0.45, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. Clustered 5-petal blooming flowers on either side of path
    const blooms = [
      { x: -scale * 0.45, y: -scale * 0.32, c: '#ff5d8f' },
      { x: scale * 0.02, y: -scale * 0.42, c: '#ffd166' },
      { x: scale * 0.56, y: -scale * 0.02, c: '#ff7b54' },
      { x: -scale * 0.52, y: scale * 0.08, c: '#4cc9f0' },
      { x: scale * 0.08, y: scale * 0.38, c: '#ff5d8f' },
      { x: scale * 0.48, y: scale * 0.34, c: '#fff9ec' },
    ];
    for (const b of blooms) {
      // Leaf pair
      ctx.fillStyle = '#146b3a';
      ctx.beginPath();
      ctx.ellipse(b.x - scale * 0.07, b.y + scale * 0.05, scale * 0.08, scale * 0.04, -0.5, 0, Math.PI * 2);
      ctx.ellipse(b.x + scale * 0.07, b.y + scale * 0.05, scale * 0.08, scale * 0.04, 0.5, 0, Math.PI * 2);
      ctx.fill();

      // 5 petals
      ctx.fillStyle = b.c;
      for (let p = 0; p < 5; p++) {
        const a = (p * Math.PI * 2) / 5 + time * 0.3;
        ctx.beginPath();
        ctx.arc(b.x + Math.cos(a) * scale * 0.065, b.y + Math.sin(a) * scale * 0.065, scale * 0.055, 0, Math.PI * 2);
        ctx.fill();
      }
      // Sunny center
      ctx.fillStyle = '#ffd166';
      ctx.beginPath();
      ctx.arc(b.x, b.y, scale * 0.042, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (def.id === 'triangle_tent') {
    // 1. Vibrant alternating striped big-top tent panels
    const apexY = -scale * 1.05;
    const baseY = scale * 0.85;
    const stripes = [
      [-1.1, -0.66],
      [-0.22, 0.22],
      [0.66, 1.1],
    ];
    ctx.fillStyle = '#fff9ec';
    for (const [x0, x1] of stripes) {
      ctx.beginPath();
      ctx.moveTo(0, apexY);
      ctx.lineTo(x0 * scale, baseY);
      ctx.lineTo(x1 * scale, baseY);
      ctx.closePath();
      ctx.fill();
    }

    // 2. Scalloped golden eaves ribbon near base
    ctx.fillStyle = '#ffd166';
    ctx.strokeStyle = '#2b2342';
    ctx.lineWidth = 1.4;
    for (let i = -4; i <= 4; i++) {
      ctx.beginPath();
      ctx.arc(i * scale * 0.22, scale * 0.28, scale * 0.12, 0, Math.PI);
      ctx.fill();
      ctx.stroke();
    }

    // 3. Arched open circus entrance with tied-back red curtains
    ctx.fillStyle = '#2b2342';
    ctx.beginPath();
    ctx.moveTo(-scale * 0.28, baseY);
    ctx.lineTo(-scale * 0.28, scale * 0.44);
    ctx.quadraticCurveTo(0, scale * 0.16, scale * 0.28, scale * 0.44);
    ctx.lineTo(scale * 0.28, baseY);
    ctx.closePath();
    ctx.fill();

    // Warm interior stage glow
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.moveTo(-scale * 0.14, baseY);
    ctx.lineTo(0, scale * 0.45);
    ctx.lineTo(scale * 0.14, baseY);
    ctx.closePath();
    ctx.fill();

    // 4. Fluttering pennant flag at apex
    const wave = Math.sin(time * 5) * scale * 0.05;
    ctx.fillStyle = '#ffd166';
    ctx.strokeStyle = '#2b2342';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(0, -scale * 0.96);
    ctx.lineTo(scale * 0.34, -scale * 0.84 + wave);
    ctx.lineTo(0, -scale * 0.72);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (def.id === 'twin_rides') {
    // Twin congruent spinning carnival teacup rides inside the pentagon!
    const cupColors = ['#ffd166', '#4cc9f0', '#ff5d8f', '#2eb872'];
    for (const dir of [-1, 1]) {
      const rx = dir * scale * 0.38;
      const ry = scale * 0.1;
      const deckR = scale * 0.34;

      // Circular ride deck
      ctx.fillStyle = '#fff3d6';
      ctx.strokeStyle = '#2b2342';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(rx, ry, deckR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Inner track ring
      ctx.strokeStyle = 'rgba(155, 93, 229, 0.35)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(rx, ry, deckR * 0.65, 0, Math.PI * 2);
      ctx.stroke();

      // 4 spinning teacup pods with handles
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + time * 1.9 * dir;
        const cx = rx + Math.cos(a) * deckR * 0.62;
        const cy = ry + Math.sin(a) * deckR * 0.62;

        // Teacup handle
        ctx.strokeStyle = '#2b2342';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * scale * 0.08, cy + Math.sin(a) * scale * 0.08, scale * 0.045, 0, Math.PI * 2);
        ctx.stroke();

        // Cup body
        ctx.fillStyle = cupColors[i];
        ctx.strokeStyle = '#2b2342';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(cx, cy, scale * 0.095, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Inner cup rim
        ctx.fillStyle = '#fff9ec';
        ctx.beginPath();
        ctx.arc(cx, cy, scale * 0.045, 0, Math.PI * 2);
        ctx.fill();
      }

      // Central striped teapot hub
      ctx.fillStyle = '#e94f47';
      ctx.strokeStyle = '#2b2342';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(rx, ry, scale * 0.09, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Festive bunting arc joining top of pentagon
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-scale * 0.52, -scale * 0.32);
    ctx.quadraticCurveTo(0, -scale * 0.62, scale * 0.52, -scale * 0.32);
    ctx.stroke();
  } else if (def.id === 'star_pavilion') {
    // 1. Radiant cream star-ray panels
    ctx.fillStyle = 'rgba(255, 250, 238, 0.52)';
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a - 0.2) * scale * 0.95, Math.sin(a - 0.2) * scale * 0.95);
      ctx.lineTo(Math.cos(a) * scale * 1.15, Math.sin(a) * scale * 1.15);
      ctx.lineTo(Math.cos(a + 0.2) * scale * 0.95, Math.sin(a + 0.2) * scale * 0.95);
      ctx.closePath();
      ctx.fill();
    }

    // 2. Red carpet walkway from bottom point
    ctx.fillStyle = '#e94f47';
    ctx.fillRect(-scale * 0.14, scale * 0.2, scale * 0.28, scale * 0.7);

    // 3. Circular showcase stage + twinkling marquee bulbs
    const stageR = scale * 0.44;
    ctx.fillStyle = '#fff9ec';
    ctx.strokeStyle = '#c98a09';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, stageR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI * 2) / 10 + time * 0.8;
      const lit = Math.sin(time * 6 + i * 1.2) > 0;
      ctx.fillStyle = lit ? '#ffffff' : '#ff7b54';
      ctx.beginPath();
      ctx.arc(Math.cos(a) * stageR, Math.sin(a) * stageR, scale * 0.045, 0, Math.PI * 2);
      ctx.fill();
    }

    // Sparkling inner golden star crown
    const pulse = 0.9 + 0.12 * Math.sin(time * 4.5);
    drawTinySpark(ctx, 0, 0, scale * 0.3 * pulse, '#f5b726');
    drawTinySpark(ctx, 0, 0, scale * 0.14 * pulse, '#ffffff');
  } else if (def.id === 'extra_popcorn') {
    // Red & white striped awning roof at top
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#e94f47' : '#fff9ec';
      const x0 = -scale * 0.78 + i * (scale * 0.26);
      ctx.fillRect(x0, -scale * 0.68, scale * 0.26, scale * 0.38);
    }
    ctx.strokeStyle = '#2b2342';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-scale * 0.78, -scale * 0.3);
    ctx.lineTo(scale * 0.78, -scale * 0.3);
    ctx.stroke();

    // Glass popcorn warmer case filled with golden fluffy kernels
    ctx.fillStyle = '#e0f7ff';
    ctx.strokeStyle = '#2b2342';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(-scale * 0.56, -scale * 0.22, scale * 1.12, scale * 0.54, 5);
    ctx.fill();
    ctx.stroke();

    // Fluffy popcorn kernels inside glass
    const kernels = [
      [-0.36, 0.16], [-0.18, 0.12], [0, 0.18], [0.2, 0.13], [0.36, 0.17],
      [-0.26, -0.02], [-0.06, 0.02], [0.14, -0.01], [0.3, 0.04], [-0.12, -0.1], [0.08, -0.08],
    ];
    for (let i = 0; i < kernels.length; i++) {
      const [kx, ky] = kernels[i];
      ctx.fillStyle = i % 2 === 0 ? '#fff9d6' : '#ffd166';
      ctx.beginPath();
      ctx.arc(kx * scale, ky * scale, scale * 0.11, 0, Math.PI * 2);
      ctx.fill();
    }

    // Counter shelf
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(-scale * 0.72, scale * 0.36, scale * 1.44, scale * 0.22);
  } else if (def.id === 'extra_cotton_candy') {
    // Pastel striped carnival umbrella canopy
    const r = scale * 0.62;
    for (let i = 0; i < 8; i++) {
      const a0 = (i * Math.PI) / 4 + time * 0.3;
      const a1 = ((i + 1) * Math.PI) / 4 + time * 0.3;
      ctx.fillStyle = i % 2 === 0 ? '#ff8fab' : '#bde0fe';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r, a0, a1);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = '#2b2342';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();

    // Fluffy cotton candy clouds peeking around the cart
    const puffs = [
      { x: -scale * 0.44, y: scale * 0.26, c: '#ffb3c6' },
      { x: scale * 0.44, y: -scale * 0.24, c: '#90e0ef' },
      { x: 0, y: 0, c: '#fff9ec' },
    ];
    for (const pf of puffs) {
      ctx.fillStyle = pf.c;
      ctx.strokeStyle = '#2b2342';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(pf.x, pf.y, scale * 0.18, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  } else if (def.id === 'extra_balloon_arch') {
    // Soft sky backing inside arch
    ctx.fillStyle = 'rgba(255, 250, 238, 0.72)';
    ctx.fillRect(-scale, -scale, scale * 2, scale * 2);

    // Arch of 9 glossy multi-colored balloons gently bobbing
    const colors = ['#e94f47', '#ffd166', '#2eb872', '#4cc9f0', '#9b5de5', '#ff7b54', '#ff5d8f'];
    for (let i = 0; i < 9; i++) {
      const u = i / 8;
      const a = Math.PI + u * Math.PI;
      const bx = Math.cos(a) * scale * 0.72;
      const by = scale * 0.32 + Math.sin(a) * scale * 0.64 + Math.sin(time * 3 + i) * scale * 0.03;

      ctx.fillStyle = colors[i % colors.length];
      ctx.strokeStyle = '#2b2342';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(bx, by, scale * 0.17, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Glossy highlight dot
      ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
      ctx.beginPath();
      ctx.arc(bx - scale * 0.05, by - scale * 0.05, scale * 0.045, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (def.id === 'extra_pennant_banner') {
    ctx.fillStyle = '#fff9ec';
    ctx.fillRect(-scale, -scale, scale * 2, scale * 2);

    // Two striped carnival poles
    for (const sx of [-scale * 0.82, scale * 0.82]) {
      ctx.fillStyle = '#e94f47';
      ctx.strokeStyle = '#2b2342';
      ctx.lineWidth = 1.4;
      ctx.fillRect(sx - scale * 0.07, -scale * 0.38, scale * 0.14, scale * 0.76);
      ctx.strokeRect(sx - scale * 0.07, -scale * 0.38, scale * 0.14, scale * 0.76);
    }

    // Swaying garland rope + 5 colorful triangular pennants
    const sway = Math.sin(time * 3.4) * scale * 0.04;
    ctx.strokeStyle = '#2b2342';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-scale * 0.78, -scale * 0.24);
    ctx.quadraticCurveTo(0, scale * 0.06 + sway, scale * 0.78, -scale * 0.24);
    ctx.stroke();

    const flagColors = ['#e94f47', '#ffd166', '#2eb872', '#4cc9f0', '#9b5de5'];
    for (let i = 0; i < 5; i++) {
      const u = (i + 0.5) / 5;
      const fx = -scale * 0.72 + u * scale * 1.44;
      const fy = -scale * 0.22 + Math.sin(u * Math.PI) * (scale * 0.18 + sway * 0.6);
      ctx.fillStyle = flagColors[i];
      ctx.strokeStyle = '#2b2342';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(fx - scale * 0.13, fy);
      ctx.lineTo(fx + scale * 0.13, fy);
      ctx.lineTo(fx, fy + scale * 0.28);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  } else if (def.id === 'extra_lamp_post') {
    // Warm pulsing golden light halo
    const pulse = 0.85 + 0.15 * Math.sin(time * 4);
    const grad = ctx.createRadialGradient(0, 0, scale * 0.05, 0, 0, scale * 0.68 * pulse);
    grad.addColorStop(0, 'rgba(255, 249, 196, 0.98)');
    grad.addColorStop(0.55, 'rgba(255, 209, 102, 0.65)');
    grad.addColorStop(1, 'rgba(255, 209, 102, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, scale * 0.7, 0, Math.PI * 2);
    ctx.fill();

    // Ornate iron lamp post housing
    ctx.fillStyle = '#2b2342';
    ctx.beginPath();
    ctx.arc(0, 0, scale * 0.34, 0, Math.PI * 2);
    ctx.fill();

    // Glowing glass lantern panes
    ctx.fillStyle = '#fff9c4';
    ctx.beginPath();
    ctx.arc(0, 0, scale * 0.24, 0, Math.PI * 2);
    ctx.fill();

    // Cross frame
    ctx.strokeStyle = '#2b2342';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-scale * 0.28, 0);
    ctx.lineTo(scale * 0.28, 0);
    ctx.moveTo(0, -scale * 0.28);
    ctx.lineTo(0, scale * 0.28);
    ctx.stroke();

    // Top brass finial
    ctx.fillStyle = '#f5b726';
    ctx.beginPath();
    ctx.arc(0, 0, scale * 0.09, 0, Math.PI * 2);
    ctx.fill();
  } else if (def.id === 'extra_fountain') {
    // Stone octagonal basin rim
    ctx.fillStyle = '#e8e4f0';
    ctx.strokeStyle = '#2b2342';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, scale * 0.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Shimmering turquoise pool
    ctx.fillStyle = '#38b6ff';
    ctx.beginPath();
    ctx.arc(0, 0, scale * 0.66, 0, Math.PI * 2);
    ctx.fill();

    // Animated expanding water ripples
    const r1 = ((time * 0.45) % 1) * scale * 0.52 + scale * 0.12;
    const r2 = (((time * 0.45) + 0.5) % 1) * scale * 0.52 + scale * 0.12;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, r1, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r2, 0, Math.PI * 2);
    ctx.stroke();

    // Central tiered pedestal & sparkling water jets
    ctx.fillStyle = '#fff9ec';
    ctx.strokeStyle = '#2b2342';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, scale * 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    drawTinySpark(ctx, 0, 0, scale * 0.14, '#e0f7ff');
  } else if (def.id === 'extra_topiary') {
    // Terracotta planter border
    ctx.fillStyle = '#d97742';
    ctx.fillRect(-scale * 0.72, -scale * 0.62, scale * 1.44, scale * 1.24);
    ctx.fillStyle = '#6e473b';
    ctx.fillRect(-scale * 0.58, -scale * 0.48, scale * 1.16, scale * 0.96);

    // Sculpted lush layered topiary bush
    const puffs = [
      { x: -scale * 0.26, y: -scale * 0.14, r: scale * 0.28, c: '#1f9d5d' },
      { x: scale * 0.26, y: -scale * 0.14, r: scale * 0.28, c: '#1f9d5d' },
      { x: -scale * 0.22, y: scale * 0.18, r: scale * 0.26, c: '#2eb872' },
      { x: scale * 0.22, y: scale * 0.18, r: scale * 0.26, c: '#2eb872' },
      { x: 0, y: 0, r: scale * 0.34, c: '#38d383' },
    ];
    for (const p of puffs) {
      ctx.fillStyle = p.c;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Tiny colorful blossoms
    const dots = [
      [-0.16, -0.12, '#ffd166'],
      [0.18, -0.04, '#ff5d8f'],
      [-0.04, 0.16, '#fff9ec'],
      [0.14, 0.16, '#ffd166'],
    ] as const;
    for (const [dx, dy, c] of dots) {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.arc(dx * scale, dy * scale, scale * 0.065, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (def.id === 'extra_ticket_booth') {
    // Striped kiosk roof peak
    ctx.fillStyle = '#e94f47';
    ctx.beginPath();
    ctx.moveTo(0, -scale * 0.84);
    ctx.lineTo(scale * 0.76, -scale * 0.34);
    ctx.lineTo(-scale * 0.76, -scale * 0.34);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#fff9ec';
    ctx.beginPath();
    ctx.moveTo(0, -scale * 0.84);
    ctx.lineTo(scale * 0.26, -scale * 0.34);
    ctx.lineTo(-scale * 0.26, -scale * 0.34);
    ctx.closePath();
    ctx.fill();

    // Arched ticket window
    ctx.fillStyle = '#2b2342';
    ctx.beginPath();
    ctx.roundRect(-scale * 0.42, -scale * 0.22, scale * 0.84, scale * 0.56, [12, 12, 3, 3]);
    ctx.fill();

    // Golden ticket marquee counter
    ctx.fillStyle = '#ffd166';
    ctx.strokeStyle = '#2b2342';
    ctx.lineWidth = 1.4;
    ctx.fillRect(-scale * 0.54, scale * 0.3, scale * 1.08, scale * 0.24);
    ctx.strokeRect(-scale * 0.54, scale * 0.3, scale * 1.08, scale * 0.24);

    // Rolled ticket inside window
    ctx.fillStyle = '#ff5d8f';
    ctx.beginPath();
    ctx.arc(0, scale * 0.08, scale * 0.16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.arc(0, scale * 0.08, scale * 0.06, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

export function renderParkGrid(
  ctx: CanvasRenderingContext2D,
  board: BoardRect,
  placed: PlacedAttraction[],
  opts: ParkRenderOptions
): void {
  const titleText = opts.rushActive
    ? 'CARNIVAL PARK BUILDER • ⚡ TICKET RUSH HOUR (2x)!'
    : opts.keysEarnedCount >= 4
    ? 'CARNIVAL PARK BUILDER • ALL 4 KEYS UNLOCKED!'
    : `CARNIVAL PARK BUILDER • ${opts.keysEarnedCount}/4 KEYS UNLOCKED`;
  drawBoardFrame(ctx, board, titleText);
  const t = getParkGridTransform(board);

  // Soft lush park lawn backing
  ctx.save();
  ctx.fillStyle = opts.rushActive ? '#eefbe0' : '#e7f8da';
  ctx.strokeStyle = opts.rushActive ? '#f5b726' : '#3a2d5c';
  ctx.lineWidth = opts.rushActive ? 5 : 3;
  if (opts.rushActive) {
    ctx.shadowColor = 'rgba(245, 183, 38, 0.72)';
    ctx.shadowBlur = 16 + Math.sin(opts.time * 6) * 5;
  }
  ctx.beginPath();
  ctx.roundRect(t.left - 8, t.top - 8, t.width + 16, t.height + 16, 14);
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;

  // Twinkling festive golden fairy-light bulbs around the park border during Ticket Rush Hour
  if (opts.rushActive) {
    const bulbColors = ['#ffd166', '#ff6b4a', '#ffffff', '#2eb872'];
    const step = Math.max(24, t.cell * 0.75);
    let idx = 0;
    const drawBulb = (bx: number, by: number) => {
      const lit = Math.sin(opts.time * 7 + idx * 0.9) > -0.25;
      ctx.fillStyle = lit ? bulbColors[idx % bulbColors.length] : 'rgba(245, 183, 38, 0.35)';
      ctx.beginPath();
      ctx.arc(bx, by, lit ? 4.2 : 2.8, 0, Math.PI * 2);
      ctx.fill();
      idx++;
    };
    for (let x = t.left + 8; x <= t.left + t.width - 8; x += step) {
      drawBulb(x, t.top - 8);
      drawBulb(x, t.top + t.height + 8);
    }
    for (let y = t.top + step * 0.6; y <= t.top + t.height - step * 0.6; y += step) {
      drawBulb(t.left - 8, y);
      drawBulb(t.left + t.width + 8, y);
    }
  }

  // Subtle alternating checkerboard grass tint for visual clarity
  for (let c = 0; c < PARK_COLS; c++) {
    for (let r = 0; r < PARK_ROWS; r++) {
      if ((c + r) % 2 === 0) continue;
      ctx.fillStyle = opts.rushActive ? 'rgba(245, 183, 38, 0.08)' : 'rgba(46, 184, 114, 0.06)';
      ctx.fillRect(t.left + c * t.cell, t.top + r * t.cell, t.cell, t.cell);
    }
  }

  // Grid lines
  ctx.strokeStyle = 'rgba(58, 45, 92, 0.16)';
  ctx.lineWidth = 1.25;
  for (let c = 0; c <= PARK_COLS; c++) {
    const x = t.left + c * t.cell;
    ctx.beginPath();
    ctx.moveTo(x, t.top);
    ctx.lineTo(x, t.top + t.height);
    ctx.stroke();
  }
  for (let r = 0; r <= PARK_ROWS; r++) {
    const y = t.top + r * t.cell;
    ctx.beginPath();
    ctx.moveTo(t.left, y);
    ctx.lineTo(t.left + t.width, y);
    ctx.stroke();
  }

  // Axes
  ctx.strokeStyle = '#2b2342';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(t.left, t.top);
  ctx.lineTo(t.left, t.top + t.height);
  ctx.lineTo(t.left + t.width, t.top + t.height);
  ctx.stroke();

  // Coordinate tick labels
  ctx.fillStyle = '#2b2342';
  ctx.font = 'bold 12px "Varela Round", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let c = 0; c <= PARK_COLS; c += 2) {
    ctx.fillText(String(c), t.left + c * t.cell, t.top + t.height + 10);
  }
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let r = 0; r <= PARK_ROWS; r += 2) {
    ctx.fillText(String(r), t.left - 12, t.top + (PARK_ROWS - r) * t.cell);
  }

  // Helpful empty-park prompt in center of grid
  if (placed.length === 0) {
    ctx.save();
    ctx.fillStyle = 'rgba(43, 35, 66, 0.45)';
    ctx.font = 'bold 15px "Varela Round", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      'Click or Tap the Grid to Place Your First Carnival Ride!',
      t.left + t.width / 2,
      t.top + t.height / 2
    );
    ctx.restore();
  }

  // Count non-extra ride defs to highlight congruent pairs
  const counts = new Map<string, number>();
  for (const p of placed) {
    const d = getAttractionDef(p.defId);
    if (!d.isExtra) counts.set(p.defId, (counts.get(p.defId) ?? 0) + 1);
  }

  const rideTime = opts.animTime ?? opts.time;

  // Draw placed attractions & extras
  for (let itemIdx = 0; itemIdx < placed.length; itemIdx++) {
    const item = placed[itemIdx];
    const def = getAttractionDef(item.defId);
    const center = gridToScreen(t, item.gx, item.gy);
    const isSelected = item.uid === opts.selectedPlacedUid;
    const isDragging = item.uid === opts.draggingUid;

    // Pop-in bounce scale animation
    const popAge = opts.popTimers.get(item.uid);
    let popScale = 1;
    if (popAge !== undefined && popAge < 0.28) {
      const p = popAge / 0.28;
      popScale = 0.65 + 0.35 * p + Math.sin(p * Math.PI) * 0.16;
    }
    const drawScale = t.cell * 0.92 * popScale;
    const poly = transformPoints(def.vertices, center.x, center.y, item.rot, drawScale);

    ctx.save();
    if (isDragging) {
      ctx.globalAlpha = 0.88;
    }

    // Golden festive Rush Hour aura behind each ride
    if (opts.rushActive) {
      const auraPulse = 0.86 + 0.14 * Math.sin(opts.time * 6 + itemIdx);
      const auraR = t.cell * (def.isExtra ? 1.1 : 1.48) * auraPulse;
      const grad = ctx.createRadialGradient(center.x, center.y, t.cell * 0.2, center.x, center.y, auraR);
      grad.addColorStop(0, 'rgba(255, 224, 102, 0.58)');
      grad.addColorStop(0.6, 'rgba(255, 183, 38, 0.24)');
      grad.addColorStop(1, 'rgba(255, 183, 38, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(center.x, center.y, auraR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Shadow
    ctx.save();
    ctx.translate(isDragging ? 6 : 3, isDragging ? 8 : 4);
    ctx.fillStyle = 'rgba(43, 35, 66, 0.22)';
    drawPolygonPath(ctx, poly);
    ctx.fill();
    ctx.restore();

    // Polygon base fill
    ctx.fillStyle = def.color;
    drawPolygonPath(ctx, poly);
    ctx.fill();

    // Bespoke vector carnival attraction / extra motif clipped cleanly to polygon footprint
    ctx.save();
    drawPolygonPath(ctx, poly);
    ctx.clip();
    drawAttractionDetails(ctx, def, center, item.rot, drawScale, rideTime);
    ctx.restore();

    // Crisp outer polygon outline on top of details
    ctx.strokeStyle = isSelected ? '#2b2342' : opts.rushActive ? '#d98a00' : def.stroke;
    ctx.lineWidth = isSelected ? 4.5 : opts.rushActive ? 3.5 : 3;
    drawPolygonPath(ctx, poly);
    ctx.stroke();

    // Orbiting golden sparkles + "2x" badge on rides during Ticket Rush Hour
    if (opts.rushActive) {
      const orbitR = t.cell * (def.isExtra ? 0.86 : 1.15);
      for (let s = 0; s < 3; s++) {
        const ang = opts.time * 2.6 + itemIdx * 1.4 + (s * Math.PI * 2) / 3;
        const sx = center.x + Math.cos(ang) * orbitR;
        const sy = center.y + Math.sin(ang) * orbitR;
        drawTinySpark(ctx, sx, sy, 5.2, s % 2 === 0 ? '#ffd166' : '#ffffff');
      }
      if (!def.isExtra) {
        ctx.save();
        const bx = center.x + t.cell * 0.72;
        const by = center.y - t.cell * 0.72;
        ctx.fillStyle = '#ffd166';
        ctx.strokeStyle = '#2b2342';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.roundRect(bx - 14, by - 9, 28, 18, 999);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#2b2342';
        ctx.font = 'bold 10.5px "Lilita One", "Varela Round", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('2x', bx, by + 0.5);
        ctx.restore();
      }
    }

    // Symmetry line indicator if symmetric geometric ride
    if (def.symmetric && !def.isExtra) {
      ctx.save();
      ctx.translate(center.x, center.y);
      ctx.rotate((item.rot * Math.PI) / 180);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.82)';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(0, -drawScale * 1.02);
      ctx.lineTo(0, drawScale * 1.02);
      ctx.stroke();
      ctx.restore();
    }

    // Congruent pair golden ring highlight (geometric rides only)
    if (!def.isExtra && (counts.get(item.defId) ?? 0) >= 2) {
      const pulse = 0.6 + 0.4 * Math.sin(opts.time * 4);
      ctx.save();
      ctx.strokeStyle = `rgba(245, 183, 38, ${pulse})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(center.x, center.y, t.cell * 1.24, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Selected attraction dashed ring
    if (isSelected) {
      ctx.save();
      ctx.strokeStyle = opts.removeMode ? '#e94f47' : '#1c9b9b';
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.arc(center.x, center.y, t.cell * (def.isExtra ? 1.06 : 1.34), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Label plate
    ctx.save();
    ctx.font = 'bold 11px "Varela Round", sans-serif';
    const shortLabels: Record<string, string> = {
      bumper_pavilion: 'Bumper Cars',
      poly_carousel: 'Carousel',
      ferris_wheel: 'Ferris Wheel',
      coord_coaster: 'Coaster',
      para_garden: 'Para. Garden',
      triangle_tent: 'Triangle Tent',
      twin_rides: 'Twin Rides',
      star_pavilion: 'Star Pavilion',
    };
    const label = def.shortLabel ?? shortLabels[def.id] ?? def.name.split(' ')[0];
    const tw = ctx.measureText(label).width + 10;
    const labelY = center.y + t.cell * (def.isExtra ? 0.48 : 0.58);
    ctx.fillStyle = 'rgba(255, 250, 238, 0.94)';
    ctx.strokeStyle = '#2b2342';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(center.x - tw / 2, labelY, tw, 18, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#2b2342';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, center.x, labelY + 9);
    ctx.restore();

    ctx.restore();
  }

  // Expanding snap rings on placement/move
  for (const ring of opts.snapRings) {
    const p = Math.min(1, ring.age / ring.maxAge);
    const center = gridToScreen(t, ring.gx, ring.gy);
    ctx.save();
    ctx.globalAlpha = (1 - p) * 0.9;
    ctx.strokeStyle = ring.color;
    ctx.lineWidth = 4 * (1 - p) + 1;
    ctx.beginPath();
    ctx.arc(center.x, center.y, t.cell * (0.45 + p * 1.25), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Hover / Co-op ghost previews (hidden when dragging or in remove mode)
  if (!opts.removeMode && !opts.draggingUid) {
    for (const ghost of opts.ghosts) {
      const def = getAttractionDef(ghost.defId);
      const center = gridToScreen(t, ghost.gx, ghost.gy);
      const poly = transformPoints(def.vertices, center.x, center.y, ghost.rot, t.cell * 0.92);

      ctx.save();
      ctx.globalAlpha = 0.52;
      ctx.fillStyle = def.color;
      ctx.strokeStyle = ghost.accentColor ?? '#2b2342';
      ctx.lineWidth = 2.8;
      ctx.setLineDash([6, 4]);
      drawPolygonPath(ctx, poly);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Coordinate pill
      ctx.save();
      const coordText = ghost.label ? `${ghost.label} (${ghost.gx}, ${ghost.gy})` : `(${ghost.gx}, ${ghost.gy})`;
      ctx.font = 'bold 11.5px "Varela Round", sans-serif';
      const tw = ctx.measureText(coordText).width + 12;
      ctx.fillStyle = ghost.accentColor ?? '#2b2342';
      ctx.beginPath();
      ctx.roundRect(center.x - tw / 2, center.y - t.cell * 1.28 - 10, tw, 20, 999);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(coordText, center.x, center.y - t.cell * 1.28);
      ctx.restore();
    }
  }

  // Remove mode indicator banner inside board top-center
  if (opts.removeMode) {
    ctx.save();
    const txt = 'REMOVE MODE: Click or Tap any ride or extra to remove it';
    ctx.font = 'bold 12px "Varela Round", sans-serif';
    const tw = ctx.measureText(txt).width + 18;
    ctx.fillStyle = '#e94f47';
    ctx.strokeStyle = '#2b2342';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(t.left + t.width / 2 - tw / 2, t.top + 6, tw, 24, 999);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(txt, t.left + t.width / 2, t.top + 18);
    ctx.restore();
  }

  ctx.restore();
}
