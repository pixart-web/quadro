/**
 * Mão a pintar (sem pincel), desenhada em código por cima do quadro.
 * A posição é uma função pura do tempo do áudio: segue a ponta do gesto em curso, desloca-se
 * entre gestos levantada da tela, entra pelo fundo no início e sai no fim (o último fotograma
 * fica igual ao PNG). Não faz parte do quadro — nunca é consolidada nem exportada no PNG.
 */
import { PAINT } from '../config';
import type { HSL, PaintEvent, PaintingPlan } from '../types';
import { hslString } from './palette';
import { strokePoint, type Ctx2D } from './strokes';

const W = PAINT.baseWidth;
const H = PAINT.baseHeight;
const OFF = { x: W * 0.62, y: H + 420 };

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
  // gesto ativo mais recente
  for (let i = idx; i >= 0 && ev[i].t >= T - maxDur; i--) {
    const e = ev[i];
    if (followable(e) && T < e.t + e.dur) {
      const p = strokePoint(e, (T - e.t) / e.dur);
      return { x: p.x, y: p.y, angle: p.angle, lift: 0, color: e.color, visible: 1 };
    }
  }
  // entre gestos: viaja levantada do fim do anterior para o início do seguinte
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
  if (a && b && next) {
    const g = ease(Math.min(1, Math.max(0, (T - prevEnd) / Math.max(0.05, next.t - prevEnd))));
    return { x: a.x + (b.x - a.x) * g, y: a.y + (b.y - a.y) * g, angle: a.angle + (b.angle - a.angle) * g, lift: Math.sin(Math.PI * g), color: prev!.color, visible: 1 };
  }
  if (!a && b && next) {
    // entrada pelo fundo da tela
    const g = ease(Math.min(1, Math.max(0, 1 - (next.t - T) / 1.4)));
    return { x: OFF.x + (b.x - OFF.x) * g, y: OFF.y + (b.y - OFF.y) * g, angle: b.angle, lift: 1 - g * 0.6, color: null, visible: g > 0 ? 1 : 0 };
  }
  if (a && prev) {
    // saída no fim: a mão retira-se e deixa o quadro completo à vista
    const g = ease(Math.min(1, Math.max(0, (T - prevEnd) / 1.6)));
    return { x: a.x + (OFF.x - a.x) * g, y: a.y + (OFF.y - a.y) * g, angle: a.angle, lift: Math.min(1, g * 2), color: prev.color, visible: g < 1 ? 1 : 0 };
  }
  return { x: OFF.x, y: OFF.y, angle: 0, lift: 1, color: null, visible: 0 };
}

export interface HandPose {
  x: number;
  y: number;
  rot: number;
  lift: number;
  color: HSL | null;
  visible: boolean;
}

/** Pose suavizada (média de amostras recentes — continua a ser função pura do tempo). */
export function handPose(plan: PaintingPlan, T: number): HandPose {
  if (!plan.events.length) return { x: 0, y: 0, rot: 0, lift: 1, color: null, visible: false };
  const maxDur = plan.events.reduce((m, e) => Math.max(m, e.dur), 0);
  const now = target(plan, T, maxDur);
  let sx = 0;
  let sy = 0;
  let sa = 0;
  let wsum = 0;
  for (let k = 0; k < 6; k++) {
    const tt = target(plan, T - k * 0.045, maxDur);
    const w = 1 / (1 + k);
    sx += tt.x * w;
    sy += tt.y * w;
    sa += Math.sin(tt.angle) * w;
    wsum += w;
  }
  // a mão direita vem de baixo; a direção do gesto inclina-a ligeiramente
  const rot = -0.32 + (sa / wsum) * 0.28;
  return { x: sx / wsum, y: sy / wsum, rot, lift: now.lift, color: now.color, visible: now.visible > 0 };
}

const SKIN = '#e2b597';
const SKIN_DARK = '#c48d6e';
const OUTLINE = 'rgba(120, 72, 50, 0.75)';

interface Finger {
  bx: number;
  by: number;
  tx: number;
  ty: number;
  w: number;
  painted: boolean;
}

function handShape(S: number): { fingers: Finger[]; thumb: Finger } {
  return {
    fingers: [
      { bx: -0.15 * S, by: 0.42 * S, tx: -0.05 * S, ty: 0, w: 0.105 * S, painted: true },
      { bx: -0.03 * S, by: 0.4 * S, tx: 0.08 * S, ty: 0.015 * S, w: 0.11 * S, painted: true },
      { bx: 0.09 * S, by: 0.43 * S, tx: 0.2 * S, ty: 0.1 * S, w: 0.1 * S, painted: true },
      { bx: 0.19 * S, by: 0.5 * S, tx: 0.29 * S, ty: 0.25 * S, w: 0.085 * S, painted: false },
    ],
    thumb: { bx: -0.2 * S, by: 0.72 * S, tx: -0.34 * S, ty: 0.42 * S, w: 0.12 * S, painted: false },
  };
}

function silhouette(ctx: Ctx2D, S: number, fill: string, grow = 0) {
  const { fingers, thumb } = handShape(S);
  ctx.fillStyle = fill;
  ctx.strokeStyle = fill;
  ctx.lineCap = 'round';
  // antebraço
  ctx.beginPath();
  ctx.moveTo(-0.24 * S - grow, 0.8 * S);
  ctx.lineTo(0.26 * S + grow, 0.78 * S);
  ctx.lineTo(0.5 * S + grow, 3.2 * S);
  ctx.lineTo(-0.05 * S - grow, 3.2 * S);
  ctx.closePath();
  ctx.fill();
  // palma
  ctx.beginPath();
  ctx.ellipse(0.02 * S, 0.62 * S, 0.29 * S + grow, 0.3 * S + grow, -0.15, 0, Math.PI * 2);
  ctx.fill();
  for (const f of [...fingers, thumb]) {
    ctx.lineWidth = f.w + grow * 2;
    ctx.beginPath();
    ctx.moveTo(f.bx, f.by);
    ctx.quadraticCurveTo((f.bx + f.tx) / 2 + 0.02 * S, (f.by + f.ty) / 2, f.tx, f.ty);
    ctx.stroke();
  }
}

/** Desenha a mão sobre `ctx` (canvas de qualquer tamanho; coordenadas base internas). */
export function drawHand(ctx: Ctx2D, pose: HandPose) {
  if (!pose.visible) return;
  const cw = (ctx.canvas as HTMLCanvasElement).width;
  const ch = (ctx.canvas as HTMLCanvasElement).height;
  const S = 250 * (1 + pose.lift * 0.05);
  ctx.save();
  ctx.setTransform(cw / W, 0, 0, ch / H, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  // sombra projetada na tela (afasta-se quando a mão se levanta)
  ctx.save();
  ctx.translate(pose.x + 16 + pose.lift * 34, pose.y + 22 + pose.lift * 40);
  ctx.rotate(pose.rot);
  ctx.globalAlpha = 0.16 - pose.lift * 0.05;
  silhouette(ctx, S, '#3b2a1f', 4);
  ctx.restore();

  ctx.translate(pose.x, pose.y - pose.lift * 10);
  ctx.rotate(pose.rot);
  const { fingers, thumb } = handShape(S);
  // contorno e pele
  silhouette(ctx, S, OUTLINE, 1.6);
  const g = ctx.createLinearGradient(0, 0, 0.3 * S, 1.2 * S);
  g.addColorStop(0, '#edc6ab');
  g.addColorStop(1, SKIN_DARK);
  silhouette(ctx, S, SKIN);
  ctx.globalAlpha = 0.55;
  silhouette(ctx, S, g as unknown as string);
  ctx.globalAlpha = 1;
  // manga
  ctx.fillStyle = '#2b2a28';
  ctx.beginPath();
  ctx.moveTo(-0.12 * S, 1.75 * S);
  ctx.quadraticCurveTo(0.2 * S, 1.62 * S, 0.42 * S, 1.7 * S);
  ctx.lineTo(0.62 * S, 3.2 * S);
  ctx.lineTo(-0.1 * S, 3.2 * S);
  ctx.closePath();
  ctx.fill();
  // nós dos dedos e tendões, subtis
  ctx.strokeStyle = 'rgba(150, 95, 70, 0.35)';
  ctx.lineWidth = 2;
  for (const f of fingers) {
    ctx.beginPath();
    ctx.moveTo(f.bx * 0.6, 0.78 * S);
    ctx.lineTo(f.bx, f.by + 0.03 * S);
    ctx.stroke();
  }
  // unhas
  ctx.fillStyle = 'rgba(246, 214, 200, 0.95)';
  for (const f of [...fingers, thumb]) {
    const dx = f.tx - f.bx;
    const dy = f.ty - f.by;
    const len = Math.hypot(dx, dy);
    ctx.beginPath();
    ctx.ellipse(f.tx - (dx / len) * f.w * 0.35, f.ty - (dy / len) * f.w * 0.35, f.w * 0.28, f.w * 0.36, Math.atan2(dy, dx) + Math.PI / 2, 0, Math.PI * 2);
    ctx.fill();
  }
  // tinta nas pontas dos dedos que pintam
  if (pose.color) {
    for (const f of fingers) {
      if (!f.painted) continue;
      ctx.fillStyle = hslString(pose.color, 0.85);
      ctx.beginPath();
      ctx.ellipse(f.tx, f.ty + f.w * 0.05, f.w * 0.55, f.w * 0.48, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = hslString(pose.color, 0.45);
      ctx.beginPath();
      ctx.ellipse(f.tx + f.w * 0.05, f.ty + f.w * 0.55, f.w * 0.42, f.w * 0.3, 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}
