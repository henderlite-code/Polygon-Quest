import type { BoardRect, Point } from './types';
import {
  type Level1Stage,
  type Level2Stage,
  type Level3Stage,
  type Level4Stage,
} from './data/levels';
import { drawPolygonPath, transformPoints } from './geometry';

export interface SymmetryHandleHit {
  angle: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface CongruenceCardHit {
  index: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TangramRuntimePiece {
  id: string;
  label: string;
  color: string;
  vertices: Point[];
  gx: number;
  gy: number;
  rot: number;
  targetX: number;
  targetY: number;
  validRots: number[];
  snapped: boolean;
}

export function drawBoardFrame(ctx: CanvasRenderingContext2D, board: BoardRect, titleBadge: string): void {
  ctx.save();
  // Soft drop shadow
  ctx.fillStyle = 'rgba(43, 35, 66, 0.22)';
  ctx.beginPath();
  ctx.roundRect(board.x + 4, board.y + 6, board.w, board.h, 22);
  ctx.fill();

  // Warm cream board background
  ctx.fillStyle = 'rgba(255, 251, 241, 0.95)';
  ctx.strokeStyle = '#3a2d5c';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.roundRect(board.x, board.y, board.w, board.h, 22);
  ctx.fill();
  ctx.stroke();

  // Top carnival stripe header ribbon inside board
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(board.x, board.y, board.w, 34, [20, 20, 0, 0]);
  ctx.clip();
  const stripeW = 24;
  for (let x = board.x; x < board.x + board.w + stripeW; x += stripeW) {
    ctx.fillStyle = Math.floor((x - board.x) / stripeW) % 2 === 0 ? '#e94f47' : '#fff5de';
    ctx.fillRect(x, board.y, stripeW, 34);
  }
  ctx.restore();

  // Header border line
  ctx.strokeStyle = '#3a2d5c';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(board.x, board.y + 34);
  ctx.lineTo(board.x + board.w, board.y + 34);
  ctx.stroke();

  // Center pill title on stripe bar
  ctx.font = 'bold 14px "Varela Round", sans-serif';
  const tw = ctx.measureText(titleBadge).width + 24;
  const px = board.x + board.w / 2 - tw / 2;
  ctx.fillStyle = '#fff9ec';
  ctx.strokeStyle = '#3a2d5c';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(px, board.y + 5, tw, 24, 999);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#2b2342';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(titleBadge, board.x + board.w / 2, board.y + 17);
  ctx.restore();
}

// --- LEVEL 1 RENDERING ---
export function getLevel1SymmetryHandles(board: BoardRect, candidateAngles: number[]): SymmetryHandleHit[] {
  const cx = board.x + board.w / 2;
  const cy = board.y + 34 + (board.h - 34) / 2;
  const radius = Math.min(board.w, board.h - 44) * 0.38;
  return candidateAngles.map((angle) => {
    const rad = (angle * Math.PI) / 180;
    const dx = Math.cos(rad) * radius;
    const dy = Math.sin(rad) * radius;
    return {
      angle,
      x1: cx - dx,
      y1: cy - dy,
      x2: cx + dx,
      y2: cy + dy,
    };
  });
}

export function getLevel1CongruenceCards(board: BoardRect): CongruenceCardHit[] {
  const innerTop = board.y + 34;
  const innerH = board.h - 34;
  const pad = 14;
  const targetBandH = innerH * 0.36;
  const gridTop = innerTop + targetBandH + 8;
  const gridH = innerH - targetBandH - pad * 1.5;
  const cols = 2;
  const rows = 2;
  const gap = 10;
  const cardW = (board.w - pad * 2 - gap) / cols;
  const cardH = (gridH - gap) / rows;
  const cards: CongruenceCardHit[] = [];
  for (let i = 0; i < 4; i++) {
    const c = i % cols;
    const r = Math.floor(i / cols);
    cards.push({
      index: i,
      x: board.x + pad + c * (cardW + gap),
      y: gridTop + r * (cardH + gap),
      w: cardW,
      h: cardH,
    });
  }
  return cards;
}

export function renderLevel1Board(
  ctx: CanvasRenderingContext2D,
  board: BoardRect,
  stage: Level1Stage,
  selectedSymAngles: number[],
  selectedCongruenceIdx: number | null,
  hintActive: boolean,
  time: number
): void {
  drawBoardFrame(ctx, board, 'LEVEL 1: POLYGON DETECTIVE BOARD');
  const cx = board.x + board.w / 2;
  const cy = board.y + 34 + (board.h - 34) / 2;
  const scale = Math.min(board.w, board.h - 54) * 0.32;

  if (stage.kind === 'classify') {
    const pts = transformPoints(stage.shapePoints, cx, cy, 0, scale);
    ctx.save();
    ctx.fillStyle = stage.shapeColor;
    ctx.strokeStyle = '#2b2342';
    ctx.lineWidth = 4;
    drawPolygonPath(ctx, pts);
    ctx.fill();
    ctx.stroke();

    // Vertices & equal-angle indicator dots
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      ctx.fillStyle = '#fff9ec';
      ctx.strokeStyle = '#2b2342';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Side length label at midpoint
      const next = pts[(i + 1) % pts.length];
      const mx = (p.x + next.x) / 2;
      const my = (p.y + next.y) / 2;
      const vx = mx - cx;
      const vy = my - cy;
      const vlen = Math.hypot(vx, vy) || 1;
      const lx = mx + (vx / vlen) * 20;
      const ly = my + (vy / vlen) * 20;

      ctx.fillStyle = '#fff9ec';
      ctx.strokeStyle = '#3a2d5c';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(lx, ly, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#2b2342';
      ctx.font = 'bold 13px "Varela Round", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(stage.sideLabels[i] ?? '', lx, ly);

      // Optional interior angle measure badge
      if (stage.angleLabels && stage.angleLabels[i]) {
        const ax = p.x + (cx - p.x) * 0.34;
        const ay = p.y + (cy - p.y) * 0.34;
        const aTxt = stage.angleLabels[i];
        ctx.font = 'bold 11.5px "Varela Round", sans-serif';
        const aw = ctx.measureText(aTxt).width + 10;
        ctx.fillStyle = aTxt.includes('x') ? '#ffe066' : 'rgba(255, 250, 238, 0.94)';
        ctx.strokeStyle = aTxt.includes('x') ? '#c4362f' : '#2b2342';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.roundRect(ax - aw / 2, ay - 10, aw, 20, 6);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = aTxt.includes('x') ? '#c4362f' : '#2b2342';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(aTxt, ax, ay);
      }
    }

    if (hintActive) {
      ctx.fillStyle = '#c98a09';
      ctx.font = 'bold 14px "Varela Round", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        `Count: ${pts.length} sides • ${stage.isRegular ? 'All sides EQUAL!' : 'Sides are UNEQUAL!'}`,
        cx,
        board.y + board.h - 18
      );
    }
    ctx.restore();
  } else if (stage.kind === 'symmetry') {
    const pts = transformPoints(stage.shapePoints, cx, cy, 0, scale * 0.92);
    ctx.save();
    ctx.fillStyle = stage.shapeColor;
    ctx.strokeStyle = '#2b2342';
    ctx.lineWidth = 4;
    drawPolygonPath(ctx, pts);
    ctx.fill();
    ctx.stroke();

    const handles = getLevel1SymmetryHandles(board, stage.candidateAngles);
    for (const h of handles) {
      const isOn = selectedSymAngles.includes(h.angle);
      const isHintValid = hintActive && stage.validAngles.includes(h.angle);
      ctx.save();
      ctx.strokeStyle = isOn ? '#e94f47' : isHintValid ? '#f5b726' : 'rgba(58, 45, 92, 0.35)';
      ctx.lineWidth = isOn ? 4 : isHintValid ? 3.5 : 2;
      ctx.setLineDash(isOn ? [10, 6] : [5, 6]);
      ctx.beginPath();
      ctx.moveTo(h.x1, h.y1);
      ctx.lineTo(h.x2, h.y2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Clickable endpoints
      for (const [hx, hy] of [
        [h.x1, h.y1],
        [h.x2, h.y2],
      ]) {
        ctx.fillStyle = isOn ? '#e94f47' : isHintValid ? '#ffe066' : '#ffffff';
        ctx.strokeStyle = '#2b2342';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(hx, hy, isHintValid ? 13 + Math.sin(time * 6) * 2 : 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = isOn ? '#ffffff' : '#2b2342';
        ctx.font = 'bold 11px "Varela Round", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(isOn ? 'ON' : '+', hx, hy);
      }
      ctx.restore();
    }
    ctx.restore();
  } else if (stage.kind === 'congruence') {
    const innerTop = board.y + 34;
    const targetBandH = (board.h - 34) * 0.36;
    const tcx = board.x + board.w / 2;
    const tcy = innerTop + targetBandH * 0.54;
    const tScale = Math.min(board.w * 0.14, targetBandH * 0.38);

    // Target box
    ctx.save();
    ctx.fillStyle = '#fff3cf';
    ctx.strokeStyle = '#c98a09';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(board.x + 14, innerTop + 8, board.w - 28, targetBandH - 12, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#2b2342';
    ctx.font = 'bold 13px "Varela Round", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('TARGET SHAPE', board.x + 26, innerTop + 26);

    const tPts = transformPoints(stage.targetPoints, tcx, tcy, 0, tScale);
    ctx.fillStyle = '#3fa7d6';
    ctx.strokeStyle = '#2b2342';
    ctx.lineWidth = 3;
    drawPolygonPath(ctx, tPts);
    ctx.fill();
    ctx.stroke();

    // Candidate cards
    const cards = getLevel1CongruenceCards(board);
    for (const card of cards) {
      const cand = stage.candidates[card.index];
      const isSelected = selectedCongruenceIdx === card.index;
      const isHinted = hintActive && cand.isCongruent;

      ctx.fillStyle = isSelected ? '#d8f9e4' : '#ffffff';
      ctx.strokeStyle = isSelected ? '#1e8f56' : isHinted ? '#f5b726' : '#3a2d5c';
      ctx.lineWidth = isSelected || isHinted ? 3.5 : 2.5;
      ctx.beginPath();
      ctx.roundRect(card.x, card.y, card.w, card.h, 14);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#2b2342';
      ctx.font = 'bold 14px "Lilita One", cursive';
      ctx.textAlign = 'left';
      ctx.fillText(`Shape ${cand.label}`, card.x + 12, card.y + 22);

      const cPts = transformPoints(
        cand.points,
        card.x + card.w / 2,
        card.y + card.h * 0.56,
        cand.rotDeg,
        tScale * cand.scale,
        cand.flipX
      );
      ctx.fillStyle = cand.color;
      ctx.strokeStyle = '#2b2342';
      ctx.lineWidth = 2.5;
      drawPolygonPath(ctx, cPts);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }
}

// --- LEVEL 2 COORDINATE PLANE ---
export interface CoordPlaneTransform {
  cx: number;
  cy: number;
  step: number;
  min: number;
  max: number;
  left: number;
  top: number;
  size: number;
}

export function getCoordPlaneTransform(board: BoardRect, min: number, max: number): CoordPlaneTransform {
  const span = max - min;
  const pad = 42;
  const availW = Math.max(160, board.w - pad * 2);
  const availH = Math.max(160, board.h - 34 - pad * 1.8);
  const size = Math.min(availW, availH);
  const step = size / span;
  const left = board.x + (board.w - size) / 2;
  const top = board.y + 34 + (board.h - 34 - size) / 2;
  const cx = left + (0 - min) * step;
  const cy = top + (max - 0) * step;
  return { cx, cy, step, min, max, left, top, size };
}

export function coordToScreen(t: CoordPlaneTransform, p: Point): Point {
  return { x: t.cx + p.x * t.step, y: t.cy - p.y * t.step };
}

export function screenToCoord(t: CoordPlaneTransform, sx: number, sy: number): Point | null {
  const gx = Math.round((sx - t.cx) / t.step);
  const gy = Math.round((t.cy - sy) / t.step);
  if (gx < t.min || gx > t.max || gy < t.min || gy > t.max) return null;
  // Ensure click is within plane bounds
  if (sx < t.left - t.step * 0.45 || sx > t.left + t.size + t.step * 0.45) return null;
  if (sy < t.top - t.step * 0.45 || sy > t.top + t.size + t.step * 0.45) return null;
  return { x: gx, y: gy };
}

export function renderLevel2Board(
  ctx: CanvasRenderingContext2D,
  board: BoardRect,
  stage: Level2Stage,
  plotted: Point[],
  hoverCoord: Point | null,
  polygonComplete: boolean,
  hintActive: boolean,
  time: number
): void {
  drawBoardFrame(ctx, board, 'LEVEL 2: COORDINATE CONSTRUCTION PLANE');
  const t = getCoordPlaneTransform(board, stage.gridMin, stage.gridMax);

  ctx.save();
  // Plane backing
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#3a2d5c';
  ctx.lineWidth = 2;
  ctx.fillRect(t.left, t.top, t.size, t.size);
  ctx.strokeRect(t.left, t.top, t.size, t.size);

  // Grid lines
  ctx.strokeStyle = 'rgba(58, 45, 92, 0.14)';
  ctx.lineWidth = 1;
  for (let v = t.min; v <= t.max; v++) {
    const x = t.cx + v * t.step;
    const y = t.cy - v * t.step;
    ctx.beginPath();
    ctx.moveTo(x, t.top);
    ctx.lineTo(x, t.top + t.size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(t.left, y);
    ctx.lineTo(t.left + t.size, y);
    ctx.stroke();
  }

  // Bold X and Y axes
  ctx.strokeStyle = '#2b2342';
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.moveTo(t.left, t.cy);
  ctx.lineTo(t.left + t.size, t.cy);
  ctx.moveTo(t.cx, t.top);
  ctx.lineTo(t.cx, t.top + t.size);
  ctx.stroke();

  // Axis labels
  ctx.fillStyle = '#2b2342';
  ctx.font = 'bold 11.5px "Varela Round", sans-serif';
  for (let v = t.min; v <= t.max; v++) {
    if (v === 0) continue;
    const x = t.cx + v * t.step;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(String(v), x, t.cy + 5);

    const y = t.cy - v * t.step;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(v), t.cx - 6, y);
  }
  ctx.font = 'bold 13px "Lilita One", cursive';
  ctx.textAlign = 'left';
  ctx.fillText('X', t.left + t.size + 6, t.cy - 2);
  ctx.textAlign = 'center';
  ctx.fillText('Y', t.cx, t.top - 14);

  // If complete, draw filled polygon
  if (polygonComplete) {
    const screenPoly = stage.allPolygonVertices.map((p) => coordToScreen(t, p));
    ctx.fillStyle = stage.polygonColor + '55';
    ctx.strokeStyle = stage.polygonColor;
    ctx.lineWidth = 4;
    drawPolygonPath(ctx, screenPoly);
    ctx.fill();
    ctx.stroke();
  } else if (plotted.length >= 2) {
    // Connect currently plotted points sequentially
    ctx.strokeStyle = stage.polygonColor;
    ctx.lineWidth = 3;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    const s0 = coordToScreen(t, plotted[0]);
    ctx.moveTo(s0.x, s0.y);
    for (let i = 1; i < plotted.length; i++) {
      const si = coordToScreen(t, plotted[i]);
      ctx.lineTo(si.x, si.y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Hint pulse on next unplotted target vertex
  if (hintActive && !polygonComplete) {
    const nextMissing = stage.targetVertices.find(
      (tv) => !plotted.some((p) => p.x === tv.x && p.y === tv.y)
    );
    if (nextMissing) {
      const sp = coordToScreen(t, nextMissing);
      const r = 14 + Math.sin(time * 6) * 4;
      ctx.strokeStyle = '#f5b726';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // Draw plotted vertices
  for (const p of plotted) {
    const sp = coordToScreen(t, p);
    ctx.fillStyle = '#e94f47';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Label pill
    const lbl = `(${p.x}, ${p.y})`;
    ctx.font = 'bold 11px "Varela Round", sans-serif';
    const lw = ctx.measureText(lbl).width + 8;
    ctx.fillStyle = 'rgba(255, 250, 238, 0.92)';
    ctx.strokeStyle = '#2b2342';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(sp.x - lw / 2, sp.y - 26, lw, 17, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#2b2342';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(lbl, sp.x, sp.y - 17.5);
  }

  // Hover indicator
  if (hoverCoord && !polygonComplete) {
    const sp = coordToScreen(t, hoverCoord);
    ctx.strokeStyle = '#1c9b9b';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, 10, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#1c9b9b';
    ctx.font = 'bold 12px "Varela Round", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`(${hoverCoord.x}, ${hoverCoord.y})`, sp.x, sp.y + 20);
  }
  ctx.restore();
}

// --- LEVEL 3 AREA & PERIMETER ---
export function renderLevel3Board(
  ctx: CanvasRenderingContext2D,
  board: BoardRect,
  stage: Level3Stage,
  hintActive: boolean
): void {
  drawBoardFrame(ctx, board, 'LEVEL 3: GEOMETRY ARCHITECT BLUEPRINT');
  const cx = board.x + board.w / 2;
  const cy = board.y + 34 + (board.h - 34) / 2;
  const w = board.w;
  const h = board.h - 34;

  ctx.save();
  // Blueprint subtle grid
  ctx.strokeStyle = 'rgba(63, 167, 214, 0.14)';
  ctx.lineWidth = 1;
  for (let x = board.x + 16; x < board.x + board.w - 10; x += 24) {
    ctx.beginPath();
    ctx.moveTo(x, board.y + 36);
    ctx.lineTo(x, board.y + board.h - 8);
    ctx.stroke();
  }
  for (let y = board.y + 44; y < board.y + board.h - 10; y += 24) {
    ctx.beginPath();
    ctx.moveTo(board.x + 8, y);
    ctx.lineTo(board.x + board.w - 8, y);
    ctx.stroke();
  }

  const drawLabel = (text: string, x: number, y: number, bg = '#fff9ec', border = '#2b2342') => {
    ctx.font = 'bold 13.5px "Varela Round", sans-serif';
    const tw = ctx.measureText(text).width + 14;
    ctx.fillStyle = bg;
    ctx.strokeStyle = border;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x - tw / 2, y - 12, tw, 24, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#2b2342';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
  };

  if (stage.figureType === 'triangle' || stage.figureType === 'garden_triangle') {
    const basePx = Math.min(w * 0.62, 320);
    const heightPx = Math.min(h * 0.48, 190);
    const pLeft = { x: cx - basePx / 2, y: cy + heightPx * 0.45 };
    const pRight = { x: cx + basePx / 2, y: cy + heightPx * 0.45 };
    const pTop = { x: cx - basePx * 0.1, y: pLeft.y - heightPx };

    ctx.fillStyle = stage.figureType === 'garden_triangle' ? '#7be495aa' : '#ffd166bb';
    ctx.strokeStyle = '#2b2342';
    ctx.lineWidth = 4;
    drawPolygonPath(ctx, [pLeft, pRight, pTop]);
    ctx.fill();
    ctx.stroke();

    // Dashed perpendicular height
    ctx.strokeStyle = '#e94f47';
    ctx.lineWidth = 3;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.moveTo(pTop.x, pTop.y);
    ctx.lineTo(pTop.x, pLeft.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Right angle square
    ctx.strokeStyle = '#e94f47';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(pTop.x, pLeft.y - 14, 14, 14);

    drawLabel(`Base = ${stage.base} ${stage.unit}`, cx, pLeft.y + 24, '#e3f6ff', '#137676');
    drawLabel(`Height = ${stage.height} ${stage.unit}`, pTop.x + 6, (pTop.y + pLeft.y) / 2 + 12, '#ffe0de', '#c4362f');
    drawLabel(`${stage.sideA} ${stage.unit}`, (pLeft.x + pTop.x) / 2 - 40, (pLeft.y + pTop.y) / 2 - 8);
    drawLabel(`${stage.sideB} ${stage.unit}`, (pRight.x + pTop.x) / 2 + 46, (pRight.y + pTop.y) / 2 - 8);

    if (hintActive) {
      drawLabel('Formula: Triangle Area = ½ × base × height', cx, board.y + board.h - 24, '#fff3b0', '#c98a09');
    }
  } else if (stage.figureType === 'parallelogram') {
    const basePx = Math.min(w * 0.5, 250);
    const heightPx = Math.min(h * 0.44, 165);
    const skew = 48;
    const bl = { x: cx - basePx / 2 - skew / 2, y: cy + heightPx * 0.45 };
    const br = { x: bl.x + basePx, y: bl.y };
    const tl = { x: bl.x + skew, y: bl.y - heightPx };
    const tr = { x: br.x + skew, y: bl.y - heightPx };

    ctx.fillStyle = '#4cc9f088';
    ctx.strokeStyle = '#2b2342';
    ctx.lineWidth = 4;
    drawPolygonPath(ctx, [bl, br, tr, tl]);
    ctx.fill();
    ctx.stroke();

    // Dashed perpendicular height inside
    ctx.strokeStyle = '#e94f47';
    ctx.lineWidth = 3;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.moveTo(tl.x, tl.y);
    ctx.lineTo(tl.x, bl.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeRect(tl.x, bl.y - 14, 14, 14);

    drawLabel(`Base = ${stage.base} ${stage.unit}`, (bl.x + br.x) / 2, bl.y + 24, '#e3f6ff', '#137676');
    drawLabel(`Height = ${stage.height} ${stage.unit}`, tl.x + 56, (tl.y + bl.y) / 2, '#ffe0de', '#c4362f');
    drawLabel(`Side = ${stage.sideA} ${stage.unit}`, (bl.x + tl.x) / 2 - 42, (bl.y + tl.y) / 2);

    if (hintActive) {
      drawLabel('Area = base × height  |  Perimeter = sum of 4 outer sides', cx, board.y + board.h - 24, '#fff3b0', '#c98a09');
    }
  } else if (stage.figureType === 'angle_sum' && stage.anglePolygon) {
    const scale = Math.min(w, h - 20) * 0.34;
    const pts = transformPoints(stage.anglePolygon, cx, cy, 0, scale);

    ctx.fillStyle = (stage.angleColor ?? '#ff9f1c') + 'bb';
    ctx.strokeStyle = '#2b2342';
    ctx.lineWidth = 4;
    drawPolygonPath(ctx, pts);
    ctx.fill();
    ctx.stroke();

    // Dashed internal triangulation diagonals when hintActive to visually prove (n-2)*180°
    if (hintActive && pts.length >= 4) {
      ctx.save();
      ctx.strokeStyle = '#c98a09';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([7, 5]);
      for (let i = 2; i < pts.length - 1; i++) {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Vertex dots and interior angle badges
    const labels = stage.angleLabels ?? [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      ctx.fillStyle = '#fff9ec';
      ctx.strokeStyle = '#2b2342';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      const lbl = labels[i];
      if (lbl) {
        const ax = p.x + (cx - p.x) * 0.34;
        const ay = p.y + (cy - p.y) * 0.34;
        const isUnknown = lbl.includes('x') || lbl.includes('a');
        drawLabel(lbl, ax, ay, isUnknown ? '#ffe066' : '#fff9ec', isUnknown ? '#c4362f' : '#2b2342');
      }
    }

    drawLabel(
      `Polygon: ${pts.length} Sides • Sum = (n − 2) × 180°`,
      cx,
      board.y + board.h - 24,
      hintActive ? '#fff3b0' : '#e3f6ff',
      hintActive ? '#c98a09' : '#137676'
    );
  } else {
    // Compare two rectangles: 4x6 vs 3x8
    const unitPx = Math.min(w / 18, h / 10, 26);
    // Plaza A: 6 wide x 4 tall
    const aw = 6 * unitPx;
    const ah = 4 * unitPx;
    const ax = board.x + w * 0.27 - aw / 2;
    const ay = cy - ah / 2;
    ctx.fillStyle = '#ffd166bb';
    ctx.strokeStyle = '#2b2342';
    ctx.lineWidth = 3.5;
    ctx.fillRect(ax, ay, aw, ah);
    ctx.strokeRect(ax, ay, aw, ah);
    drawLabel('Plaza A (6 × 4)', ax + aw / 2, ay - 22, '#fff5cc');
    drawLabel('Area = 24', ax + aw / 2, ay + ah / 2);
    drawLabel('6 ft', ax + aw / 2, ay + ah + 18);
    drawLabel('4 ft', ax - 24, ay + ah / 2);

    // Plaza B: 8 wide x 3 tall
    const bw = 8 * unitPx;
    const bh = 3 * unitPx;
    const bx = board.x + w * 0.72 - bw / 2;
    const by = cy - bh / 2;
    ctx.fillStyle = '#7be495bb';
    ctx.strokeStyle = '#2b2342';
    ctx.lineWidth = 3.5;
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeRect(bx, by, bw, bh);
    drawLabel('Plaza B (8 × 3)', bx + bw / 2, by - 22, '#e1fce8');
    drawLabel('Area = 24', bx + bw / 2, by + bh / 2);
    drawLabel('8 ft', bx + bw / 2, by + bh + 18);
    drawLabel('3 ft', bx + bw + 24, by + bh / 2);
  }
  ctx.restore();
}

// --- LEVEL 4 DOT PAPER TANGRAM ---
export interface DotPaperTransform {
  left: number;
  top: number;
  cell: number;
  cols: number;
  rows: number;
}

export function getDotPaperTransform(board: BoardRect): DotPaperTransform {
  const cols = 8;
  const rows = 6;
  const pad = 30;
  const availW = Math.max(160, board.w - pad * 2);
  const availH = Math.max(120, board.h - 34 - pad * 2);
  const cell = Math.min(availW / cols, availH / rows);
  const left = board.x + (board.w - cell * cols) / 2;
  const top = board.y + 34 + (board.h - 34 - cell * rows) / 2;
  return { left, top, cell, cols, rows };
}

export function dotToScreen(t: DotPaperTransform, gx: number, gy: number): Point {
  return { x: t.left + gx * t.cell, y: t.top + gy * t.cell };
}

export function screenToDot(t: DotPaperTransform, sx: number, sy: number): Point {
  return {
    x: (sx - t.left) / t.cell,
    y: (sy - t.top) / t.cell,
  };
}

export function renderLevel4Board(
  ctx: CanvasRenderingContext2D,
  board: BoardRect,
  stage: Level4Stage,
  pieces: TangramRuntimePiece[],
  selectedPieceId: string | null,
  hintActive: boolean,
  time: number
): void {
  drawBoardFrame(ctx, board, 'LEVEL 4: DOT-PAPER TANGRAM ARENA');
  const t = getDotPaperTransform(board);

  ctx.save();
  // Dot paper background dots
  ctx.fillStyle = 'rgba(58, 45, 92, 0.25)';
  for (let c = 0; c <= t.cols; c++) {
    for (let r = 0; r <= t.rows; r++) {
      const p = dotToScreen(t, c, r);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Target silhouette
  const targetPts = stage.targetOutline.map((p) => dotToScreen(t, p.x, p.y));
  ctx.fillStyle = 'rgba(63, 167, 214, 0.14)';
  ctx.strokeStyle = '#3a2d5c';
  ctx.lineWidth = 3;
  ctx.setLineDash([8, 6]);
  drawPolygonPath(ctx, targetPts);
  ctx.fill();
  ctx.stroke();
  ctx.setLineDash([]);

  // Hint ghost for first unsnapped piece
  if (hintActive) {
    const nextUnsnapped = pieces.find((p) => !p.snapped);
    if (nextUnsnapped) {
      const sp = dotToScreen(t, nextUnsnapped.targetX, nextUnsnapped.targetY);
      const ghostPts = transformPoints(nextUnsnapped.vertices, sp.x, sp.y, nextUnsnapped.validRots[0], t.cell);
      ctx.save();
      ctx.globalAlpha = 0.35 + 0.2 * Math.sin(time * 5);
      ctx.fillStyle = '#f5b726';
      ctx.strokeStyle = '#c98a09';
      ctx.lineWidth = 3;
      drawPolygonPath(ctx, ghostPts);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  // Draw pieces (snapped first, then active/selected on top)
  const ordered = [...pieces].sort((a, b) => {
    if (a.id === selectedPieceId) return 1;
    if (b.id === selectedPieceId) return -1;
    return Number(b.snapped) - Number(a.snapped);
  });

  for (const piece of ordered) {
    const sp = dotToScreen(t, piece.gx, piece.gy);
    const poly = transformPoints(piece.vertices, sp.x, sp.y, piece.rot, t.cell);
    const isSel = piece.id === selectedPieceId;

    ctx.save();
    if (!piece.snapped) {
      ctx.translate(2, 4);
      ctx.fillStyle = 'rgba(43, 35, 66, 0.18)';
      drawPolygonPath(ctx, poly);
      ctx.fill();
      ctx.translate(-2, -4);
    }

    ctx.fillStyle = piece.color;
    ctx.strokeStyle = piece.snapped ? '#1e8f56' : isSel ? '#2b2342' : '#3a2d5c';
    ctx.lineWidth = isSel ? 4.5 : 3;
    drawPolygonPath(ctx, poly);
    ctx.fill();
    ctx.stroke();

    // Center label
    let cx = 0;
    let cy = 0;
    for (const pt of poly) {
      cx += pt.x;
      cy += pt.y;
    }
    cx /= poly.length;
    cy /= poly.length;

    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#2b2342';
    ctx.lineWidth = 3;
    ctx.font = 'bold 12px "Varela Round", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeText(piece.snapped ? '✓' : piece.label, cx, cy);
    ctx.fillText(piece.snapped ? '✓' : piece.label, cx, cy);
    ctx.restore();
  }
  ctx.restore();
}
