/**
 * Desenho dos gestos em Canvas 2D. Toda a geometria é gerada a partir da semente do evento,
 * por isso o mesmo evento produz sempre o mesmo traço — inteiro ou parcialmente pintado.
 * Coordenadas no espaço base (PAINT.baseWidth × PAINT.baseHeight).
 */
import { PAINT } from '../config';
import { createRng, type Rng } from '../lib/rng';
import type { Gesture, HSL, PaintEvent } from '../types';
import { hslString } from './palette';

export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Pt = { x: number; y: number };

const W = PAINT.baseWidth;
const H = PAINT.baseHeight;

export function createCanvas(w: number, h: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function get2d(c: HTMLCanvasElement | OffscreenCanvas): Ctx2D {
  const ctx = c.getContext('2d', { alpha: false }) as Ctx2D | null;
  if (!ctx) throw new Error('Canvas 2D is not available in this browser.');
  return ctx;
}

/* ------------------------------------------------------------------ */
/* Papel                                                               */
/* ------------------------------------------------------------------ */

const paperCache = new Map<string, HTMLCanvasElement | OffscreenCanvas>();

function buildPaper(w: number, h: number, seed: number) {
  const canvas = createCanvas(w, h);
  const ctx = get2d(canvas);
  const rng = createRng(seed);
  ctx.fillStyle = '#f1e8da';
  ctx.fillRect(0, 0, w, h);
  // variação lenta de tom (manchas de fibra)
  const blobs = 26;
  for (let i = 0; i < blobs; i++) {
    const x = rng.next() * w;
    const y = rng.next() * h;
    const r = (0.15 + rng.next() * 0.35) * Math.max(w, h);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const tone = rng.chance(0.5) ? '255,250,240' : '214,198,176';
    g.addColorStop(0, `rgba(${tone},${0.05 + rng.next() * 0.05})`);
    g.addColorStop(1, `rgba(${tone},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
  // grão fino
  const tile = 192;
  const tileCanvas = createCanvas(tile, tile);
  const tctx = tileCanvas.getContext('2d') as Ctx2D;
  const img = tctx.createImageData(tile, tile);
  for (let i = 0; i < tile * tile; i++) {
    const v = 128 + (rng.next() - 0.5) * 120 + (rng.next() - 0.5) * 40;
    img.data[i * 4] = v;
    img.data[i * 4 + 1] = v * 0.98;
    img.data[i * 4 + 2] = v * 0.94;
    img.data[i * 4 + 3] = 255;
  }
  tctx.putImageData(img, 0, 0);
  const pattern = ctx.createPattern(tileCanvas as CanvasImageSource, 'repeat');
  if (pattern) {
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, w, h);
  }
  // fibras
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  const scale = w / W;
  for (let i = 0; i < 420; i++) {
    const x = rng.next() * w;
    const y = rng.next() * h;
    const len = (6 + rng.next() * 22) * scale;
    const a = rng.next() * Math.PI;
    ctx.strokeStyle = rng.chance(0.5) ? 'rgba(255,253,246,0.35)' : 'rgba(150,130,105,0.10)';
    ctx.lineWidth = (0.4 + rng.next() * 0.8) * scale;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + Math.cos(a + 0.4) * len * 0.5, y + Math.sin(a + 0.4) * len * 0.5, x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }
  return canvas;
}

export function drawPaper(ctx: Ctx2D, w: number, h: number, seed: number) {
  const key = `${w}x${h}:${seed}`;
  let paper = paperCache.get(key);
  if (!paper) {
    if (paperCache.size > 6) paperCache.clear();
    paper = buildPaper(w, h, seed);
    paperCache.set(key, paper);
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.drawImage(paper as CanvasImageSource, 0, 0, w, h);
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Geometria                                                           */
/* ------------------------------------------------------------------ */

interface WashGeom {
  kind: 'wash';
  line: Pt[];
  layers: Pt[][];
  streaks: { offset: number; alpha: number; width: number; from: number; to: number }[];
  halfWidth: number;
}
interface BristleGeom {
  kind: 'bristle';
  line: Pt[];
  normals: Pt[];
  bristles: { offset: number[]; on: Uint8Array; width: number; alpha: number; dl: number; from: number; to: number }[];
}
interface DotsGeom {
  kind: 'dots';
  dots: { x: number; y: number; r: number; rot: number; ecc: number; c: HSL; a: number; u: number }[];
}
interface FieldGeom {
  kind: 'field';
  layers: Pt[][];
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  streaks: { y: number; x0: number; x1: number; w: number; a: number }[];
}
interface SlashGeom {
  kind: 'slash';
  line: Pt[];
  poly: Pt[];
  ridgeLight: Pt[];
  ridgeDark: Pt[];
  streaks: { pts: Pt[]; dl: number; a: number; w: number }[];
  halfWidth: number;
}
interface DripGeom {
  kind: 'drip';
  drips: { pts: Pt[]; w: number; blob: number }[];
}
export type Geometry = WashGeom | BristleGeom | DotsGeom | FieldGeom | SlashGeom | DripGeom;

function centerline(ev: PaintEvent, n: number): Pt[] {
  const sx = ev.x * W;
  const sy = ev.y * H;
  const L = ev.length * H;
  const dx = Math.cos(ev.angle);
  const dy = Math.sin(ev.angle);
  const ex = sx + dx * L;
  const ey = sy + dy * L;
  const cx = (sx + ex) / 2 - dy * ev.curve * L * 0.35;
  const cy = (sy + ey) / 2 + dx * ev.curve * L * 0.35;
  const pts: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = (1 - t) * (1 - t);
    const b = 2 * (1 - t) * t;
    const c = t * t;
    pts.push({ x: a * sx + b * cx + c * ex, y: a * sy + b * cy + c * ey });
  }
  return pts;
}

function normalsOf(line: Pt[]): Pt[] {
  return line.map((_, i) => {
    const a = line[Math.max(0, i - 1)];
    const b = line[Math.min(line.length - 1, i + 1)];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    return { x: -dy / len, y: dx / len };
  });
}

function deform(poly: Pt[], depth: number, sigma: number, rng: Rng): Pt[] {
  let pts = poly;
  let s = sigma;
  for (let d = 0; d < depth; d++) {
    const next: Pt[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      next.push(a);
      next.push({ x: (a.x + b.x) / 2 + rng.gauss() * s, y: (a.y + b.y) / 2 + rng.gauss() * s });
    }
    pts = next;
    s *= 0.55;
  }
  return pts;
}

function buildWash(ev: PaintEvent): WashGeom {
  const rng = createRng(ev.seed);
  const n = 24;
  const line = centerline(ev, n);
  const normals = normalsOf(line);
  const halfWidth = (ev.width * H) / 2;
  const layerCount = ev.layer === 'glaze' ? 6 : ev.layer === 'ground' ? 8 : 9;
  const layers: Pt[][] = [];
  // perfil de largura base com variação lenta
  const profile = line.map((_, i) => {
    const u = i / n;
    return Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.08 + 0.02)), 0.45);
  });
  for (let k = 0; k < layerCount; k++) {
    const left: Pt[] = [];
    const right: Pt[] = [];
    const wob = rng.range(0.75, 1.15);
    const ph = rng.range(0, Math.PI * 2);
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const w = halfWidth * profile[i] * wob * (1 + 0.18 * Math.sin(u * 7 + ph));
      const o = rng.gauss() * halfWidth * 0.06;
      left.push({ x: line[i].x + normals[i].x * (w + o), y: line[i].y + normals[i].y * (w + o) });
      right.push({ x: line[i].x - normals[i].x * (w - o), y: line[i].y - normals[i].y * (w - o) });
    }
    layers.push(deform([...left, ...right.reverse()], 2, halfWidth * 0.22, rng));
  }
  const streakCount = ev.layer === 'glaze' ? 0 : rng.int(6, 14);
  const streaks = Array.from({ length: streakCount }, () => ({
    offset: rng.range(-0.85, 0.85),
    alpha: rng.range(0.2, 0.6),
    width: rng.range(0.6, 2.4),
    from: rng.range(0, 0.25),
    to: rng.range(0.6, 1),
  }));
  return { kind: 'wash', line, layers, streaks, halfWidth };
}

function buildBristles(ev: PaintEvent): BristleGeom {
  const rng = createRng(ev.seed);
  const n = 40;
  const line = centerline(ev, n);
  const normals = normalsOf(line);
  const halfWidth = (ev.width * H) / 2;
  const isMark = ev.layer === 'mark';
  const count = Math.max(1, ev.bristles);
  const bristles = [] as BristleGeom['bristles'];
  for (let b = 0; b < count; b++) {
    // cerdas distribuídas por toda a largura do pincel, com ligeira concentração ao centro
    const base = isMark ? rng.gauss() * 0.35 : Math.max(-1.05, Math.min(1.05, ((b + rng.next()) / count) * 2 - 1 + rng.gauss() * 0.12));
    const freq = rng.range(2, 6);
    const ph = rng.range(0, Math.PI * 2);
    const offset: number[] = [];
    const on = new Uint8Array(n + 1);
    const threshold0 = rng.range(0.05, 0.25);
    let noise = rng.next();
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const jitter = isMark ? rng.gauss() * 0.12 : 0;
      offset.push((base + Math.sin(u * freq + ph) * 0.09 + jitter) * halfWidth * (0.85 + 0.15 * Math.sin(Math.PI * u)));
      noise = noise * 0.7 + rng.next() * 0.3;
      const thr = threshold0 + ev.dryness * Math.pow(u, 1.6) * 0.85;
      on[i] = noise > thr ? 1 : 0;
    }
    bristles.push({
      offset,
      on,
      width: isMark ? rng.range(1.2, 3.2) : ((2 * halfWidth) / count) * rng.range(1.6, 3.4),
      alpha: rng.range(0.25, 0.95),
      dl: rng.range(-12, 10),
      from: rng.range(0, 0.08),
      to: 1 - rng.next() * 0.3 * ev.dryness,
    });
  }
  return { kind: 'bristle', line, normals, bristles };
}

/**
 * Pintura com os dedos: 3–4 dedos arrastam a tinta. Cada dedo deixa um sulco com núcleo denso
 * e bordos mais leves (a tinta acumula-se de lado), com falhas quando a tinta se esgota.
 */
function buildFingers(ev: PaintEvent): BristleGeom {
  const rng = createRng(ev.seed ^ 0xf1a9e7);
  const n = 40;
  const line = centerline(ev, n);
  const normals = normalsOf(line);
  const halfWidth = (ev.width * H) / 2;
  const fingers = rng.int(3, 4);
  // dedos juntos: os sulcos tocam-se e misturam-se, como uma mão a arrastar tinta
  const fingerW = ((2 * halfWidth) / fingers) * 1.12;
  const bristles = [] as BristleGeom['bristles'];
  for (let f = 0; f < fingers; f++) {
    const base = (((f + 0.5) / fingers) * 2 - 1) * 0.92 + rng.gauss() * 0.04;
    const ph = rng.range(0, Math.PI * 2);
    const freq = rng.range(1.5, 3.5);
    // dedos centrais mais compridos, como numa mão real
    const reach = 1 - Math.abs(base) * rng.range(0.08, 0.2);
    for (const part of [
      { d: 0, w: 0.95, a: 0.55, dl: 4 },
      { d: -0.38, w: 0.24, a: 0.8, dl: -12 },
      { d: 0.38, w: 0.24, a: 0.8, dl: -12 },
      { d: -0.1, w: 0.3, a: 0.45, dl: -4 },
      { d: 0.08, w: 0.12, a: 0.35, dl: 14 },
    ]) {
      const offset: number[] = [];
      const on = new Uint8Array(n + 1);
      let noise = rng.next();
      for (let i = 0; i <= n; i++) {
        const u = i / n;
        const wob = Math.sin(u * freq + ph) * 0.05;
        offset.push((base + wob) * halfWidth + part.d * fingerW);
        noise = noise * 0.75 + rng.next() * 0.25;
        on[i] = noise > 0.04 + ev.dryness * 0.5 * Math.pow(u, 2.2) ? 1 : 0;
      }
      bristles.push({ offset, on, width: fingerW * part.w, alpha: part.a * rng.range(0.85, 1), dl: part.dl + rng.range(-3, 3), from: rng.range(0, 0.04), to: reach });
    }
  }
  return { kind: 'bristle', line, normals, bristles };
}

const shift = (c: HSL, dh: number, ds: number, dl: number): HSL => ({
  h: (((c.h + dh) % 360) + 360) % 360,
  s: Math.max(0, Math.min(100, c.s + ds)),
  l: Math.max(3, Math.min(97, c.l + dl)),
});

function pointOn(line: Pt[], u: number): { p: Pt; n: Pt } {
  const f = u * (line.length - 1);
  const i = Math.min(line.length - 2, Math.floor(f));
  const t = f - i;
  const a = line[i];
  const b = line[i + 1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  return { p: { x: a.x + dx * t, y: a.y + dy * t }, n: { x: -dy / len, y: dx / len } };
}

/** Pontilhismo: pontos justapostos; vizinhos e complementares misturam-se no olhar. */
function buildDots(ev: PaintEvent): DotsGeom {
  const rng = createRng(ev.seed);
  const line = centerline(ev, 20);
  const halfW = (ev.width * H) / 2;
  const n = Math.max(8, ev.bristles);
  const base = H * 0.0042 * (0.6 + ev.dryness * 1.6);
  const dots: DotsGeom['dots'] = [];
  for (let i = 0; i < n; i++) {
    const u = rng.next();
    const { p, n: nn } = pointOn(line, u);
    const off = rng.gauss() * halfW * 0.55;
    const kind = rng.next();
    const c = kind < 0.78 ? shift(ev.color, rng.range(-12, 12), rng.range(-8, 8), rng.range(-9, 9)) : kind < 0.9 ? shift(ev.color, rng.range(150, 210), -18, 6) : shift(ev.color, rng.range(-20, 20), -35, 26);
    dots.push({ x: p.x + nn.x * off + rng.gauss() * 2, y: p.y + nn.y * off + rng.gauss() * 2, r: base * rng.range(0.7, 1.35), rot: rng.range(0, Math.PI), ecc: rng.range(0.7, 1), c, a: rng.range(0.7, 1), u });
  }
  dots.sort((a, b) => a.u - b.u);
  return { kind: 'dots', dots };
}

/** Caligrafia (sumi-e): pincel carregado que estreita e se abre em «branco voador» no fim. */
function buildInk(ev: PaintEvent): BristleGeom {
  const rng = createRng(ev.seed);
  const n = 60;
  const line = centerline(ev, n);
  const normals = normalsOf(line);
  const halfW = (ev.width * H) / 2;
  const count = Math.max(18, ev.bristles);
  const bristles = [] as BristleGeom['bristles'];
  const pressure = (u: number) => (u < 0.07 ? 0.55 + (0.45 * u) / 0.07 : 1 - 0.6 * Math.pow((u - 0.07) / 0.93, 1.3));
  for (let b = 0; b < count; b++) {
    const base = ((b + rng.next()) / count) * 2 - 1;
    const ph = rng.range(0, Math.PI * 2);
    const offset: number[] = [];
    const on = new Uint8Array(n + 1);
    let noise = rng.next();
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      offset.push((base * pressure(u) + Math.sin(u * 3 + ph) * 0.03) * halfW);
      noise = noise * 0.65 + rng.next() * 0.35;
      on[i] = noise > 0.02 + ev.dryness * Math.pow(u, 2) * 1.05 + Math.abs(base) * 0.25 * u ? 1 : 0;
    }
    bristles.push({ offset, on, width: ((2 * halfW) / count) * rng.range(1.8, 3), alpha: rng.range(0.65, 1), dl: rng.range(-5, 5), from: 0, to: 1 - rng.next() * 0.18 * ev.dryness });
  }
  return { kind: 'bristle', line, normals, bristles };
}

/** Campo de cor: retângulo de bordos suaves e irregulares, pintado em veladuras sucessivas. */
function buildField(ev: PaintEvent): FieldGeom {
  const rng = createRng(ev.seed);
  const cx = ev.x * W;
  const cy = ev.y * H;
  const hw = (ev.length * W) / 2;
  const hh = (ev.width * H) / 2;
  const K = 6;
  const feather = Math.min(hw, hh) * 0.05;
  const layers: Pt[][] = [];
  for (let k = 0; k < K; k++) {
    const ix = hw - k * feather + rng.gauss() * feather * 0.4;
    const iy = hh - k * feather + rng.gauss() * feather * 0.4;
    const pts: Pt[] = [];
    const side = (x0: number, y0: number, x1: number, y1: number) => {
      for (let i = 0; i < 10; i++) pts.push({ x: x0 + ((x1 - x0) * i) / 10, y: y0 + ((y1 - y0) * i) / 10 });
    };
    side(cx - ix, cy - iy, cx + ix, cy - iy);
    side(cx + ix, cy - iy, cx + ix, cy + iy);
    side(cx + ix, cy + iy, cx - ix, cy + iy);
    side(cx - ix, cy + iy, cx - ix, cy - iy);
    layers.push(deform(pts, 1, feather * 0.6, rng));
  }
  const streaks = Array.from({ length: rng.int(5, 10) }, () => ({ y: cy + rng.range(-hh, hh) * 0.9, x0: cx - hw * rng.range(0.7, 1), x1: cx + hw * rng.range(0.6, 1), w: rng.range(2, 7), a: rng.range(0.15, 0.4) }));
  return { kind: 'field', layers, x0: cx - hw - feather, x1: cx + hw + feather, y0: cy - hh - feather * 2, y1: cy + hh + feather * 2, streaks };
}

/** Espátula: faixa reta de tinta espessa, bordos vivos, crista de luz e raspagens. */
function buildSlash(ev: PaintEvent): SlashGeom {
  const rng = createRng(ev.seed);
  const line = centerline({ ...ev, curve: ev.curve * 0.25 }, 16);
  const normals = normalsOf(line);
  const hw = (ev.width * H) / 2;
  const left: Pt[] = [];
  const right: Pt[] = [];
  line.forEach((p, i) => {
    const u = i / (line.length - 1);
    const w = hw * (0.75 + 0.35 * u) * (1 + rng.gauss() * 0.05);
    left.push({ x: p.x + normals[i].x * w, y: p.y + normals[i].y * w });
    right.push({ x: p.x - normals[i].x * w * 0.9, y: p.y - normals[i].y * w * 0.9 });
  });
  const poly = deform([...left, ...right.slice().reverse()], 2, hw * 0.06, rng);
  const streaks = Array.from({ length: rng.int(8, 16) }, () => {
    const off = rng.range(-0.9, 0.9);
    const u0 = rng.range(0, 0.4);
    const u1 = rng.range(0.6, 1);
    const pts: Pt[] = [];
    for (let i = 0; i <= 12; i++) {
      const { p, n } = pointOn(line, u0 + ((u1 - u0) * i) / 12);
      pts.push({ x: p.x + n.x * off * hw, y: p.y + n.y * off * hw });
    }
    return { pts, dl: rng.chance(0.5) ? rng.range(10, 22) : rng.range(-18, -8), a: rng.range(0.25, 0.6), w: rng.range(1, 3.5) };
  });
  return { kind: 'slash', line, poly, ridgeLight: left, ridgeDark: right, streaks, halfWidth: hw };
}

/** Escorridos: a tinta cai pela tela e abranda, terminando numa gota. */
function buildDrips(ev: PaintEvent): DripGeom {
  const rng = createRng(ev.seed);
  const sx = ev.x * W + (Math.cos(ev.angle) * ev.length * H) / 2;
  const sy = ev.y * H + (Math.sin(ev.angle) * ev.length * H) / 2;
  const count = Math.max(1, Math.min(5, ev.bristles));
  const drips: DripGeom['drips'] = [];
  for (let k = 0; k < count; k++) {
    const x0 = sx + rng.gauss() * ev.width * H * 0.6;
    const y0 = sy + rng.gauss() * 6;
    const len = ev.length * H * rng.range(0.35, 1);
    const pts: Pt[] = [];
    let x = x0;
    for (let y = 0; y <= len; y += 6) {
      x += rng.gauss() * 0.6;
      pts.push({ x, y: y0 + y });
    }
    drips.push({ pts, w: rng.range(2.5, 7), blob: rng.range(5, 12) });
  }
  return { kind: 'drip', drips };
}

export function buildGeometry(ev: PaintEvent, gesture: Gesture = 'pincel'): Geometry {
  switch (ev.layer) {
    case 'dry':
      return gesture === 'maos' ? buildFingers(ev) : buildBristles(ev);
    case 'mark':
      return buildBristles(ev);
    case 'dots':
      return buildDots(ev);
    case 'ink':
      return buildInk(ev);
    case 'field':
      return buildField(ev);
    case 'slash':
      return buildSlash(ev);
    case 'drip':
      return buildDrips(ev);
    default:
      return buildWash(ev);
  }
}

/* ------------------------------------------------------------------ */
/* Desenho                                                             */
/* ------------------------------------------------------------------ */

function pathPoly(ctx: Ctx2D, pts: Pt[]) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
}

function darker(c: HSL, dl: number): HSL {
  return { h: c.h, s: c.s, l: Math.max(3, Math.min(97, c.l + dl)) };
}

/** Recorta a área já percorrida pelo pincel (para gestos em curso). */
function clipProgress(ctx: Ctx2D, line: Pt[], progress: number, reach: number) {
  const normals = normalsOf(line);
  const last = Math.max(1, Math.round(progress * (line.length - 1)));
  const left: Pt[] = [];
  const right: Pt[] = [];
  // estende ligeiramente para trás do início para não cortar a cabeça do traço
  const d0 = { x: line[0].x - line[1].x, y: line[0].y - line[1].y };
  const l0 = Math.hypot(d0.x, d0.y) || 1;
  const back = { x: line[0].x + (d0.x / l0) * reach, y: line[0].y + (d0.y / l0) * reach };
  left.push({ x: back.x + normals[0].x * reach, y: back.y + normals[0].y * reach });
  right.push({ x: back.x - normals[0].x * reach, y: back.y - normals[0].y * reach });
  for (let i = 0; i <= last; i++) {
    left.push({ x: line[i].x + normals[i].x * reach, y: line[i].y + normals[i].y * reach });
    right.push({ x: line[i].x - normals[i].x * reach, y: line[i].y - normals[i].y * reach });
  }
  pathPoly(ctx, [...left, ...right.reverse()]);
  ctx.clip();
}

function drawWash(ctx: Ctx2D, ev: PaintEvent, g: WashGeom, progress: number) {
  ctx.save();
  if (progress < 1) clipProgress(ctx, g.line, progress, g.halfWidth * 2.2);
  ctx.globalCompositeOperation = 'multiply';
  const per = (ev.opacity * 1.9) / g.layers.length;
  ctx.fillStyle = hslString(ev.color, per);
  for (const layer of g.layers) {
    pathPoly(ctx, layer);
    ctx.fill();
  }
  // bordo mais escuro, típico da tinta aguada que seca
  if (ev.layer !== 'glaze') {
    ctx.strokeStyle = hslString(darker(ev.color, -12), ev.opacity * 0.3);
    ctx.lineWidth = 1.3;
    pathPoly(ctx, g.layers[g.layers.length - 1]);
    ctx.stroke();
  }
  // estrias do pincel
  const normals = normalsOf(g.line);
  const n = g.line.length - 1;
  for (const s of g.streaks) {
    ctx.strokeStyle = hslString(darker(ev.color, -8), ev.opacity * s.alpha);
    ctx.lineWidth = s.width;
    ctx.beginPath();
    const i0 = Math.round(s.from * n);
    const i1 = Math.round(s.to * n);
    for (let i = i0; i <= i1; i++) {
      const u = i / n;
      const w = g.halfWidth * Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.08 + 0.02)), 0.45) * s.offset;
      const x = g.line[i].x + normals[i].x * w;
      const y = g.line[i].y + normals[i].y * w;
      if (i === i0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawBristles(ctx: Ctx2D, ev: PaintEvent, g: BristleGeom, progress: number) {
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const n = g.line.length - 1;
  const limit = progress * n;
  for (const b of g.bristles) {
    const i0 = Math.ceil(b.from * n);
    const i1 = Math.min(Math.floor(b.to * n), Math.floor(limit));
    if (i1 <= i0) continue;
    ctx.strokeStyle = hslString(darker(ev.color, b.dl), ev.opacity * b.alpha);
    ctx.lineWidth = b.width;
    ctx.beginPath();
    let drawing = false;
    for (let i = i0; i <= i1; i++) {
      const x = g.line[i].x + g.normals[i].x * b.offset[i];
      const y = g.line[i].y + g.normals[i].y * b.offset[i];
      if (b.on[i]) {
        if (!drawing) {
          ctx.moveTo(x, y);
          drawing = true;
        } else ctx.lineTo(x, y);
      } else drawing = false;
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawDots(ctx: Ctx2D, ev: PaintEvent, g: DotsGeom, p: number) {
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  for (const d of g.dots) {
    if (d.u > p) break;
    ctx.fillStyle = hslString(d.c, ev.opacity * d.a);
    ctx.beginPath();
    ctx.ellipse(d.x, d.y, d.r, d.r * d.ecc, d.rot, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawField(ctx: Ctx2D, ev: PaintEvent, g: FieldGeom, p: number) {
  ctx.save();
  // o pincel largo atravessa o campo da esquerda para a direita
  if (p < 1) {
    ctx.beginPath();
    ctx.rect(g.x0, g.y0, (g.x1 - g.x0) * p, g.y1 - g.y0);
    ctx.clip();
  }
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = hslString(ev.color, (ev.opacity * 1.7) / g.layers.length);
  for (const layer of g.layers) {
    pathPoly(ctx, layer);
    ctx.fill();
  }
  ctx.lineCap = 'round';
  for (const s of g.streaks) {
    ctx.strokeStyle = hslString(darker(ev.color, -6), ev.opacity * s.a);
    ctx.lineWidth = s.w;
    ctx.beginPath();
    ctx.moveTo(s.x0, s.y);
    ctx.lineTo(s.x1, s.y + 1.5);
    ctx.stroke();
  }
  ctx.restore();
}

function polyline(ctx: Ctx2D, pts: Pt[]) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
}

function drawSlash(ctx: Ctx2D, ev: PaintEvent, g: SlashGeom, p: number) {
  ctx.save();
  if (p < 1) clipProgress(ctx, g.line, p, g.halfWidth * 2.4);
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = hslString(ev.color, ev.opacity);
  pathPoly(ctx, g.poly);
  ctx.fill();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const s of g.streaks) {
    ctx.strokeStyle = hslString(darker(ev.color, s.dl), ev.opacity * s.a);
    ctx.lineWidth = s.w;
    polyline(ctx, s.pts);
    ctx.stroke();
  }
  // crista de tinta acumulada num bordo e sombra no outro
  ctx.strokeStyle = hslString(darker(ev.color, 24), ev.opacity * 0.55);
  ctx.lineWidth = 2.2;
  polyline(ctx, g.ridgeLight);
  ctx.stroke();
  ctx.strokeStyle = hslString(darker(ev.color, -22), ev.opacity * 0.6);
  ctx.lineWidth = 2.6;
  polyline(ctx, g.ridgeDark);
  ctx.stroke();
  ctx.restore();
}

function drawDrips(ctx: Ctx2D, ev: PaintEvent, g: DripGeom, p: number) {
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.lineCap = 'round';
  const grow = 1 - Math.pow(1 - p, 2.2);
  for (const d of g.drips) {
    const n = Math.max(2, Math.round(d.pts.length * grow));
    const pts = d.pts.slice(0, n);
    ctx.fillStyle = hslString(ev.color, ev.opacity);
    ctx.beginPath();
    ctx.ellipse(pts[0].x, pts[0].y, d.blob, d.blob * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = hslString(ev.color, ev.opacity);
    ctx.lineWidth = d.w;
    polyline(ctx, pts);
    ctx.stroke();
    const tip = pts[pts.length - 1];
    ctx.beginPath();
    ctx.ellipse(tip.x, tip.y + d.w * 0.3, d.w * 0.85, d.w * 1.05, 0, 0, Math.PI * 2);
    ctx.fill();
    // brilho húmido
    ctx.strokeStyle = hslString(darker(ev.color, 28), ev.opacity * 0.35);
    ctx.lineWidth = Math.max(0.8, d.w * 0.25);
    polyline(ctx, pts.map((q) => ({ x: q.x - d.w * 0.22, y: q.y })));
    ctx.stroke();
  }
  ctx.restore();
}

export function drawEvent(ctx: Ctx2D, ev: PaintEvent, geom: Geometry, progress: number) {
  if (progress <= 0) return;
  const p = Math.min(1, progress);
  switch (geom.kind) {
    case 'wash':
      return drawWash(ctx, ev, geom, p);
    case 'bristle':
      return drawBristles(ctx, ev, geom, p);
    case 'dots':
      return drawDots(ctx, ev, geom, p);
    case 'field':
      return drawField(ctx, ev, geom, p);
    case 'slash':
      return drawSlash(ctx, ev, geom, p);
    case 'drip':
      return drawDrips(ctx, ev, geom, p);
  }
}
