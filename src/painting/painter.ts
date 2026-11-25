/**
 * Executa um plano de pintura para um instante arbitrário do áudio.
 *
 * - Os gestos são "consolidados" por ordem num canvas próprio quando terminam
 *   (e todos os anteriores também terminaram) — a ordem das camadas é sempre a do plano.
 * - Gestos em curso são desenhados parcialmente por cima, a cada fotograma.
 * - Pontos intermédios (cópias do canvas consolidado) permitem recuar sem repintar tudo.
 * O resultado para um instante T é idêntico, quer se chegue lá a tocar, quer por procura.
 */
import { PAINT } from '../config';
import type { PaintEvent, PaintingPlan } from '../types';
import { drawHand3D, type HandRig } from './hand3d';
import { buildGeometry, createCanvas, drawEvent, drawPaper, get2d, type Ctx2D, type Geometry } from './strokes';

type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

export interface RenderInfo {
  committed: number;
  active: number;
  /** Eventos que começaram a ser desenhados neste fotograma (para medir sincronização). */
  started: PaintEvent[];
}

export class PaintingRenderer {
  readonly width: number;
  readonly height: number;
  private readonly plan: PaintingPlan;
  private readonly events: PaintEvent[];
  private readonly committed: AnyCanvas;
  private readonly cctx: Ctx2D;
  private ptr = 0;
  private readonly checkpointEvery: number;
  private readonly checkpoints = new Map<number, AnyCanvas>();
  private readonly geomCache = new Map<number, Geometry>();
  private lastStartedIdx = -1;
  private disposed = false;
  private hand: HandRig | null = null;

  /** Mão 3D a desenhar por cima (opcional; não faz parte do quadro). */
  setHand(rig: HandRig | null) {
    this.hand = rig;
  }

  constructor(plan: PaintingPlan, width: number, height: number) {
    this.plan = plan;
    this.events = plan.events;
    this.width = width;
    this.height = height;
    this.committed = createCanvas(width, height);
    this.cctx = get2d(this.committed);
    this.checkpointEvery = Math.max(20, Math.ceil(this.events.length / PAINT.checkpoints));
    this.resetCommitted();
  }

  private scale(ctx: Ctx2D) {
    ctx.setTransform(this.width / PAINT.baseWidth, 0, 0, this.height / PAINT.baseHeight, 0, 0);
  }

  private resetCommitted() {
    drawPaper(this.cctx, this.width, this.height, this.plan.paperSeed);
    this.ptr = 0;
  }

  private geometry(ev: PaintEvent): Geometry {
    let g = this.geomCache.get(ev.id);
    if (!g) {
      g = buildGeometry(ev, this.plan.gesture);
      this.geomCache.set(ev.id, g);
    }
    return g;
  }

  /** Índice do primeiro evento ainda não consolidado no instante T. */
  private targetPtr(T: number): number {
    let i = 0;
    while (i < this.events.length && this.events[i].t + this.events[i].dur <= T) i++;
    return i;
  }

  private restoreBefore(target: number) {
    let best = 0;
    for (const k of this.checkpoints.keys()) if (k <= target && k > best) best = k;
    if (best > 0) {
      const snap = this.checkpoints.get(best)!;
      this.cctx.save();
      this.cctx.setTransform(1, 0, 0, 1, 0, 0);
      this.cctx.globalCompositeOperation = 'copy';
      this.cctx.drawImage(snap as CanvasImageSource, 0, 0);
      this.cctx.restore();
      this.ptr = best;
    } else this.resetCommitted();
  }

  private commitTo(target: number) {
    this.scale(this.cctx);
    while (this.ptr < target) {
      const ev = this.events[this.ptr];
      drawEvent(this.cctx, ev, this.geometry(ev), 1);
      this.geomCache.delete(ev.id);
      this.ptr++;
      if (this.ptr % this.checkpointEvery === 0 && !this.checkpoints.has(this.ptr)) {
        const snap = createCanvas(this.width, this.height);
        const sctx = get2d(snap);
        sctx.drawImage(this.committed as CanvasImageSource, 0, 0);
        this.checkpoints.set(this.ptr, snap);
      }
    }
  }

  /** Desenha o estado do quadro no instante T (segundos de áudio) em `ctx`. */
  renderAt(ctx: Ctx2D, T: number, opts: { hand?: boolean } = {}): RenderInfo {
    if (this.disposed) return { committed: 0, active: 0, started: [] };
    const target = this.targetPtr(T);
    if (target < this.ptr) {
      this.restoreBefore(target);
      this.lastStartedIdx = -1;
    }
    this.commitTo(target);

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    const cw = (ctx.canvas as AnyCanvas).width;
    const ch = (ctx.canvas as AnyCanvas).height;
    ctx.drawImage(this.committed as CanvasImageSource, 0, 0, cw, ch);
    ctx.setTransform(cw / PAINT.baseWidth, 0, 0, ch / PAINT.baseHeight, 0, 0);
    let active = 0;
    const started: PaintEvent[] = [];
    for (let i = this.ptr; i < this.events.length && this.events[i].t <= T; i++) {
      const ev = this.events[i];
      drawEvent(ctx, ev, this.geometry(ev), (T - ev.t) / ev.dur);
      active++;
      if (i > this.lastStartedIdx) {
        started.push(ev);
        this.lastStartedIdx = i;
      }
    }
    ctx.restore();
    if (opts.hand) drawHand3D(this.hand, ctx, this.plan, T);
    return { committed: this.ptr, active, started };
  }

  /** Volta ao papel em branco (reinício). */
  reset() {
    this.resetCommitted();
    this.lastStartedIdx = -1;
  }

  /** Liberta memória (pontos intermédios e geometria). */
  dispose() {
    this.disposed = true;
    this.checkpoints.clear();
    this.geomCache.clear();
    const c = this.committed;
    c.width = 1;
    c.height = 1;
  }
}
