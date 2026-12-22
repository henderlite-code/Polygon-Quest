import type { Point } from './types';

export function polygonName(sides: number): string {
  switch (sides) {
    case 3: return 'Triangle';
    case 4: return 'Quadrilateral';
    case 5: return 'Pentagon';
    case 6: return 'Hexagon';
    case 7: return 'Heptagon';
    case 8: return 'Octagon';
    default: return `${sides}-gon`;
  }
}

export function regularPolygonPoints(sides: number, radius: number, rotationDeg = -90): Point[] {
  const pts: Point[] = [];
  const rotRad = (rotationDeg * Math.PI) / 180;
  for (let i = 0; i < sides; i++) {
    const a = rotRad + (i * Math.PI * 2) / sides;
    pts.push({ x: Math.cos(a) * radius, y: Math.sin(a) * radius });
  }
  return pts;
}

export function starPolygonPoints(points: number, outerRadius: number, innerRadius: number, rotationDeg = -90): Point[] {
  const pts: Point[] = [];
  const rotRad = (rotationDeg * Math.PI) / 180;
  const total = points * 2;
  for (let i = 0; i < total; i++) {
    const r = i % 2 === 0 ? outerRadius : innerRadius;
    const a = rotRad + (i * Math.PI * 2) / total;
    pts.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
  }
  return pts;
}

export function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function polygonPerimeter(pts: Point[]): number {
  if (pts.length < 2) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    sum += dist(pts[i], pts[(i + 1) % pts.length]);
  }
  return sum;
}

export function polygonArea(pts: Point[]): number {
  if (pts.length < 3) return 0;
  let area2 = 0;
  for (let i = 0; i < pts.length; i++) {
    const p1 = pts[i];
    const p2 = pts[(i + 1) % pts.length];
    area2 += p1.x * p2.y - p2.x * p1.y;
  }
  return Math.abs(area2) / 2;
}

export function rotatePoint(p: Point, deg: number): Point {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return {
    x: p.x * c - p.y * s,
    y: p.x * s + p.y * c,
  };
}

export function transformPoints(pts: Point[], offsetX: number, offsetY: number, rotDeg = 0, scale = 1, flipX = false): Point[] {
  return pts.map((p) => {
    const sx = (flipX ? -p.x : p.x) * scale;
    const sy = p.y * scale;
    const rp = rotatePoint({ x: sx, y: sy }, rotDeg);
    return { x: rp.x + offsetX, y: rp.y + offsetY };
  });
}

export function pointInPolygon(pt: Point, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y;
    const xj = poly[j].x, yj = poly[j].y;
    const intersect = yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function centroid(pts: Point[]): Point {
  if (pts.length === 0) return { x: 0, y: 0 };
  let x = 0;
  let y = 0;
  for (const p of pts) {
    x += p.x;
    y += p.y;
  }
  return { x: x / pts.length, y: y / pts.length };
}

export function drawPolygonPath(ctx: CanvasRenderingContext2D, pts: Point[]): void {
  if (pts.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.closePath();
}
