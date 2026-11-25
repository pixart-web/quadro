/**
 * Trajetória da mão: função pura do tempo do áudio. Segue a ponta do gesto em curso, desloca-se
 * levantada entre gestos, entra pelo fundo da tela no início e sai no fim (o último fotograma fica
 * igual ao PNG). O desenho realista (mão 3D articulada) está em `hand3d.ts`.
 */
import { PAINT } from '../config';
import type { HSL, PaintEvent, PaintingPlan } from '../types';
import { strokePoint } from './strokes';

const W = PAINT.baseWidth;
const H = PAINT.baseHeight;
/** Ponto de onde a mão entra e para onde sai (abaixo da tela, do lado do ombro direito). */
export const HAND_HOME = { x: W * 0.78, y: H + 520 };

interface Target {
  x: number;
  y: number;
  angle: number;
  lift: number;
  color: HSL | null;
  visible: number;
}

function lastStartedIndex(events: PaintEvent[], T: number): number {
  let lo = 0;
  let hi = events.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (events[mid].t <= T) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

const ease = (t: number) => t * t * (3 - 2 * t);
const followable = (e: PaintEvent) => e.layer !== 'glaze';

function target(plan: PaintingPlan, T: number, maxDur: number): Target {
  const ev = plan.events;
  const idx = lastStartedIndex(ev, T);
  for (let i = idx; i >= 0 && ev[i].t >= T - maxDur; i--) {
    const e = ev[i];
    if (followable(e) && T < e.t + e.dur) {
      const p = strokePoint(e, (T - e.t) / e.dur);
      // pressão: os dedos assentam no início do gesto e aliviam no fim
      const u = (T - e.t) / e.dur;
      const lift = u < 0.08 ? 1 - u / 0.08 : u > 0.92 ? (u - 0.92) / 0.08 : 0;
      return { x: p.x, y: p.y, angle: p.angle, lift: lift * 0.35, color: e.color, visible: 1 };
    }
  }
  let prev: PaintEvent | null = null;
  let prevEnd = -Infinity;
  for (let i = idx; i >= 0; i--) {
    const e = ev[i];
    if (followable(e) && e.t + e.dur <= T && e.t + e.dur > prevEnd) {
      prev = e;
      prevEnd = e.t + e.dur;
    }
    if (e.t < T - maxDur * 2 && prev) break;
  }
  let next: PaintEvent | null = null;
  for (let i = idx + 1; i < ev.length; i++)
    if (followable(ev[i])) {
      next = ev[i];
      break;
    }
  const a = prev ? strokePoint(prev, 1) : null;
  const b = next ? strokePoint(next, 0) : null;
  if (a && b && next && prev) {
    const g = ease(Math.min(1, Math.max(0, (T - prevEnd) / Math.max(0.05, next.t - prevEnd))));
    // arco: a mão levanta-se mais em deslocações longas
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const lift = Math.sin(Math.PI * g) * Math.min(1, 0.35 + dist / 500);
    return { x: a.x + (b.x - a.x) * g, y: a.y + (b.y - a.y) * g, angle: a.angle + (b.angle - a.angle) * g, lift: Math.max(0.35, lift), color: prev.color, visible: 1 };
  }
  if (!a && b && next) {
    const g = ease(Math.min(1, Math.max(0, 1 - (next.t - T) / 1.6)));
    return { x: HAND_HOME.x + (b.x - HAND_HOME.x) * g, y: HAND_HOME.y + (b.y - HAND_HOME.y) * g, angle: b.angle, lift: 1 - g * 0.65, color: null, visible: g > 0 ? 1 : 0 };
  }
  if (a && prev) {
    const g = ease(Math.min(1, Math.max(0, (T - prevEnd) / 1.6)));
    return { x: a.x + (HAND_HOME.x - a.x) * g, y: a.y + (HAND_HOME.y - a.y) * g, angle: a.angle, lift: Math.min(1, 0.35 + g * 1.5), color: prev.color, visible: g < 1 ? 1 : 0 };
  }
  return { x: HAND_HOME.x, y: HAND_HOME.y, angle: 0, lift: 1, color: null, visible: 0 };
}

export interface HandPose {
  /** Ponto de contacto em coordenadas base. */
  x: number;
  y: number;
  /** Direção do gesto (radianos, coordenadas base). */
  angle: number;
  /** Velocidade em px base por segundo (para o arrasto do pulso). */
  vx: number;
  vy: number;
  /** 0 = dedos assentes na tela, 1 = mão levantada. */
  lift: number;
  color: HSL | null;
  visible: boolean;
  T: number;
}

function smoothed(plan: PaintingPlan, T: number, maxDur: number) {
  let sx = 0;
  let sy = 0;
  let sl = 0;
  let ss = 0;
  let sc = 0;
  let wsum = 0;
  // núcleo suave: a mão tem inércia, mas não se atrasa muito em relação ao som
  for (let k = 0; k < 8; k++) {
    const tt = target(plan, T - k * 0.035, maxDur);
    const w = Math.exp(-k * 0.45);
    sx += tt.x * w;
    sy += tt.y * w;
    sl += tt.lift * w;
    ss += Math.sin(tt.angle) * w;
    sc += Math.cos(tt.angle) * w;
    wsum += w;
  }
  return { x: sx / wsum, y: sy / wsum, lift: sl / wsum, angle: Math.atan2(ss, sc) };
}

export function handPose(plan: PaintingPlan, T: number): HandPose {
  const none: HandPose = { x: 0, y: 0, angle: 0, vx: 0, vy: 0, lift: 1, color: null, visible: false, T };
  if (!plan.events.length) return none;
  const maxDur = plan.events.reduce((m, e) => Math.max(m, e.dur), 0);
  const now = target(plan, T, maxDur);
  const a = smoothed(plan, T, maxDur);
  const b = smoothed(plan, T - 0.1, maxDur);
  return { x: a.x, y: a.y, angle: a.angle, vx: (a.x - b.x) / 0.1, vy: (a.y - b.y) / 0.1, lift: Math.min(1, Math.max(0, a.lift)), color: now.color, visible: now.visible > 0, T };
}
