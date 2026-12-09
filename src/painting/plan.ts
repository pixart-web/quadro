/**
 * Plano de pintura: separa a COMPOSIÇÃO (focos, espaço negativo, direção, ordem das camadas,
 * decidida a partir da análise global) da EXECUÇÃO (cronologia de gestos ligada ao tempo do áudio).
 *
 * Determinismo: o mesmo ficheiro (mesma análise), parâmetros e semente produzem o mesmo plano.
 * A letra e o ambiente só alteram cores e opacidades — nunca a sequência aleatória da composição —
 * para que a versão com letra conserve a relação visual com a instrumental.
 */
import { PAINT_MOODS, PITCH_NAMES, moodAtmosphere } from '../interpret/moods';
import { clamp, createRng, lerp, mixSeed, type Rng } from '../lib/rng';
import type {
  AudioAnalysis,
  ColorRole,
  Composition,
  PaintEvent,
  PaintLayer,
  Gesture,
  PaletteScheme,
  PaintMood,
  PaintingPlan,
  PaintStyle,
  TextReading,
} from '../types';
import { buildPalettes, combineAtmospheres, resolveScheme } from './palette';

export interface PlanOptions {
  seed: number;
  lyrics: TextReading | null;
  mood: PaintMood | null;
  scheme?: PaletteScheme;
  gesture?: Gesture;
  style?: PaintStyle;
}

export type ResolvedStyle = Exclude<PaintStyle, 'auto'>;

export const STYLE_INFO: Record<ResolvedStyle, { label: string; description: string }> = {
  abstrato: { label: 'Abstrato', description: 'veladuras, pinceladas secas e carvão' },
  pontilhismo: { label: 'Pontilhismo', description: 'grupos de pontos justapostos que entram nas batidas' },
  caligrafico: { label: 'Caligráfico', description: 'poucos traços de tinta com branco voador e muito vazio' },
  campos: { label: 'Campos de cor', description: 'grandes campos horizontais construídos por veladuras' },
  pesado: { label: 'Pesado', description: 'fundo escuro, golpes de espátula, escorridos e esgrafito' },
};

/**
 * Escolha automática e transparente do estilo:
 * intenso e distorcido (brilho/planura espectral altos) → pesado; batida clara → pontilhismo;
 * quase sem ataques e dinâmica estável → campos de cor; melodia esparsa → caligráfico; resto → abstrato.
 */
export function resolveStyle(a: AudioAnalysis, style: PaintStyle = 'auto'): ResolvedStyle {
  if (style !== 'auto') return style;
  const st = a.stats;
  if (a.isSilent) return 'abstrato';
  if (st.meanIntensity > 0.55 && (st.meanBrightness > 0.6 || st.flatness > 0.38) && st.onsetRate > 1.2) return 'pesado';
  if (st.onsetRate > 1.5 && a.tempo.confidence > 0.35) return 'pontilhismo';
  if (st.onsetRate < 0.6 && st.dynamicRange < 0.12) return 'campos';
  if (st.onsetRate < 1.5 && a.tonalness > 0.5) return 'caligrafico';
  return 'abstrato';
}

/** Layer principal de cada estilo e substituições dos gestos fixos (abertura, secções, acabamento). */
function mapLayer(style: ResolvedStyle, layer: PaintLayer, k = 0): PaintLayer {
  if (style === 'abstrato') return layer;
  const main: Record<Exclude<ResolvedStyle, 'abstrato'>, PaintLayer> = { pontilhismo: 'dots', caligrafico: 'ink', campos: 'field', pesado: 'slash' };
  const m = main[style];
  if (layer === 'ground') return style === 'caligrafico' ? 'wash' : 'ground';
  if (layer === 'glaze') return 'glaze';
  if (layer === 'mark') return style === 'pontilhismo' ? 'dots' : style === 'campos' ? 'field' : 'mark';
  if (layer === 'wash' && style === 'pesado') return k % 2 ? 'drip' : 'slash';
  return m;
}

/** Fator de abrandamento dos gestos (1 = rápido; valores maiores → pintura mais lenta e contínua). */
export const SLOW = 2.2;
/** Fração final da faixa reservada ao acabamento (acentos e contrastes que revelam o quadro). */
export const FINALE = 0.15;

const ASPECT = 1.6;

export function analysisFingerprint(a: AudioAnalysis): string {
  return [a.duration.toFixed(3), a.onsets.length, a.sections.length, a.stats.meanIntensity.toFixed(4), a.key.tonic].join(':');
}

export function sampleCurve(curve: Float32Array, hop: number, t: number): number {
  const i = Math.floor(t / hop);
  if (i < 0) return curve[0] ?? 0;
  if (i >= curve.length - 1) return curve[curve.length - 1] ?? 0;
  const f = t / hop - i;
  return curve[i] * (1 - f) + curve[i + 1] * f;
}

function sectionAt(a: AudioAnalysis, t: number): number {
  for (let i = a.sections.length - 1; i >= 0; i--) if (t >= a.sections[i].start) return i;
  return 0;
}

function inSilence(a: AudioAnalysis, t: number): boolean {
  return a.silences.some((s) => t >= s.start && t < s.end);
}

interface Trigger {
  t: number;
  strength: number;
  source: PaintEvent['source'];
  forced?: PaintLayer;
  role?: ColorRole;
}

function buildComposition(a: AudioAnalysis, rng: Rng, rhythmic: number): Composition {
  const flowAngle = -(0.12 + 0.5 * rhythmic) + rng.range(-0.18, 0.18);
  const anchors = [
    [0.3, 0.64],
    [0.64, 0.62],
    [0.32, 0.4],
    [0.66, 0.42],
  ];
  const [ax, ay] = anchors[rng.int(0, anchors.length - 1)];
  const main = { x: ax + rng.range(-0.05, 0.05), y: ay + rng.range(-0.05, 0.05), weight: 1 };
  const negative = {
    x: main.x < 0.5 ? rng.range(0.72, 0.86) : rng.range(0.14, 0.28),
    y: main.y > 0.5 ? rng.range(0.2, 0.32) : rng.range(0.68, 0.8),
    r: lerp(0.36, 0.2, rhythmic) * (1 + rng.range(-0.1, 0.1)),
  };
  const foci = [main];
  for (let k = 0; k < 2; k++) {
    let best = { x: main.x, y: main.y };
    for (let tries = 0; tries < 10; tries++) {
      const d = rng.range(0.16, 0.3);
      const ang = flowAngle + (rng.chance(0.5) ? 0 : Math.PI) + rng.range(-0.6, 0.6);
      const cand = { x: clamp(main.x + (Math.cos(ang) * d) / ASPECT, 0.1, 0.9), y: clamp(main.y + Math.sin(ang) * d, 0.12, 0.88) };
      best = cand;
      if (Math.hypot((cand.x - negative.x) * ASPECT, cand.y - negative.y) > negative.r * 1.1) break;
    }
    foci.push({ ...best, weight: k === 0 ? 0.6 : 0.4 });
  }
  const sectionFocus: number[] = [];
  for (let i = 0; i < a.sections.length; i++) {
    if (i === 0) sectionFocus.push(0);
    else {
      let f = rng.weighted([0, 1, 2], foci.map((fc) => fc.weight));
      if (f === sectionFocus[i - 1]) f = rng.weighted([0, 1, 2], foci.map((fc, j) => (j === f ? 0 : fc.weight)));
      sectionFocus.push(f);
    }
  }
  return { flowAngle, foci, negative, layerOrder: ['ground', 'wash', 'dry', 'mark', 'glaze'], sectionFocus };
}

function collectTriggers(a: AudioAnalysis, start: number, end: number): Trigger[] {
  const hop = a.hopSeconds;
  const out: Trigger[] = [];
  for (const o of a.onsets) {
    if (o.time < start || o.time >= end) continue;
    if (sampleCurve(a.intensity, hop, o.time) < 0.02) continue;
    out.push({ t: o.time, strength: o.strength, source: 'pulso' });
  }
  // respirações: preenchem trechos sem eventos rítmicos (música calma, pads, ambientes)
  const filled: Trigger[] = [];
  const times = [start, ...out.map((o) => o.t), end];
  for (let i = 0; i < times.length - 1; i++) {
    let t = times[i];
    const next = times[i + 1];
    for (;;) {
      const I = sampleCurve(a.intensity, hop, t);
      const interval = lerp(2.8, 1.3, I);
      t += interval;
      if (t >= next - 0.25) break;
      const It = sampleCurve(a.intensity, hop, t);
      if (It < 0.04 || inSilence(a, t)) continue;
      filled.push({ t, strength: It * 0.55, source: 'respiração' });
    }
  }
  const all = [...out, ...filled].sort((x, y) => x.t - y.t);
  const maxEvents = Math.round(clamp((end - start) * 2.4, 24, 700));
  if (all.length <= maxEvents) return all;
  return all
    .map((tr, i) => ({ tr, i }))
    .sort((x, y) => y.tr.strength - x.tr.strength || x.i - y.i)
    .slice(0, maxEvents)
    .sort((x, y) => x.tr.t - y.tr.t)
    .map((x) => x.tr);
}

const ROLE_WEIGHTS: Record<PaintLayer, (u: number, I: number, rhythmic: number) => [ColorRole[], number[]]> = {
  ground: () => [['light', 'earth', 'mid'], [3, 1.2, 0.8]],
  wash: (u, I) => [['mid', 'light', 'deep', 'accent', 'earth'], [2, 1.2, 0.8 + 2 * u + I, 0.9, 0.6]],
  dry: (u, _I, r) => [['deep', 'mid', 'accent', 'charcoal'], [1.2 + 2 * u, 1.4 - u * 0.6, 1, 0.1 + 0.7 * r * u]],
  mark: () => [['charcoal', 'deep'], [3, 1]],
  glaze: () => [['light', 'accent', 'earth'], [1, 0.6, 0.6]],
  dots: (u) => [['mid', 'light', 'accent', 'deep', 'earth'], [2, 1.5, 1.2, 0.6 + 1.6 * u, 0.8]],
  ink: () => [['charcoal', 'deep'], [3, 1]],
  field: () => [['accent', 'deep', 'mid'], [1, 1, 1]],
  slash: (u) => [['mid', 'light', 'accent', 'deep'], [2, 0.6 + u, 1.2, 1]],
  drip: () => [['mid', 'accent', 'light'], [2.5, 1, 0.6]],
};

interface FieldRect {
  cx: number;
  cy: number;
  w: number;
  h: number;
  role: ColorRole;
}

/** Campos de cor: 2–3 retângulos empilhados com margens, à maneira dos campos de cor. */
function fieldLayout(seed: number, fp: string): FieldRect[] {
  const r = createRng(mixSeed('campos', seed, fp));
  const n = r.chance(0.55) ? 3 : 2;
  const mx = r.range(0.07, 0.11);
  const my = r.range(0.06, 0.09);
  const gap = r.range(0.025, 0.045);
  const weights = Array.from({ length: n }, () => r.range(0.6, 1.4));
  const total = weights.reduce((x, y) => x + y, 0);
  const avail = 1 - 2 * my - gap * (n - 1);
  const roles: ColorRole[] = r.chance(0.5) ? ['accent', 'deep', 'mid'] : ['deep', 'accent', 'earth'];
  let y = my;
  return weights.map((w, i) => {
    const h = (avail * w) / total;
    const rect = { cx: 0.5 + r.range(-0.01, 0.01), cy: y + h / 2, w: 1 - 2 * mx + r.range(-0.02, 0.02), h, role: roles[i % roles.length] };
    y += h + gap;
    return rect;
  });
}

/** Rarefaz os gatilhos não fixos para estilos com poucos gestos (mantém os mais fortes). */
function thin(triggers: Trigger[], perSecond: number, span: number): Trigger[] {
  const free = triggers.filter((t) => !t.forced);
  const keep = Math.max(4, Math.round(span * perSecond));
  if (free.length <= keep) return triggers;
  const chosen = new Set(
    free
      .map((t, i) => ({ t, i }))
      .sort((a, b) => b.t.strength - a.t.strength || a.i - b.i)
      .slice(0, keep)
      .map((x) => x.t),
  );
  return triggers.filter((t) => t.forced || chosen.has(t));
}

export function buildPaintingPlan(a: AudioAnalysis, opts: PlanOptions): PaintingPlan {
  const rng = createRng(mixSeed('composicao', analysisFingerprint(a), opts.seed));
  const atm = combineAtmospheres(opts.lyrics?.atmosphere, moodAtmosphere(opts.mood));
  const style = resolveStyle(a, opts.style ?? 'auto');
  const scheme = resolveScheme(a, opts.scheme ?? 'auto', style);
  const gesture = opts.gesture ?? 'maos';
  const palettes = buildPalettes(a, atm, scheme);
  const rhythmic = clamp(a.stats.onsetRate / 4) * (0.35 + 0.65 * a.tempo.confidence);
  // a abertura coincide com o primeiro evento rítmico quando este marca a entrada do som
  const firstOnset = a.onsets.find((o) => o.time >= a.firstSoundTime - 0.05 && o.time <= a.firstSoundTime + 0.15);
  const start = a.isSilent ? 0 : (firstOnset?.time ?? a.firstSoundTime);
  const end = a.isSilent ? a.duration : Math.max(start + 0.5, a.lastSoundTime);
  const composition = buildComposition(a, rng, rhythmic);
  const hop = a.hopSeconds;

  const triggers: Trigger[] = [];
  if (!a.isSilent) {
    triggers.push({ t: start, strength: 0.5, source: 'abertura', forced: 'ground' });
    // o corpo da pintura ocupa a faixa até ao acabamento; o fim fica reservado à revelação
    const finaleStart = end - Math.max(2.5, (end - start) * FINALE);
    triggers.push(...collectTriggers(a, start + 0.05, finaleStart));
    const finaleLen = end - 1.9 - finaleStart;
    if (finaleLen > 0.5) {
      const n = Math.round(clamp(finaleLen / 1.1, 3, 16));
      const cycle: [PaintLayer, ColorRole][] = [
        ['dry', 'deep'],
        ['mark', 'charcoal'],
        ['dry', 'light'],
        ['wash', 'accent'],
        ['dry', 'deep'],
        ['dry', 'accent'],
        ['mark', 'charcoal'],
        ['dry', 'light'],
      ];
      for (let k = 0; k < n; k++) {
        let t = finaleStart + (finaleLen * (k + 0.5)) / n;
        // o acabamento também acompanha a música: alinha com o ataque mais próximo, se houver
        const near = a.onsets.reduce<number | null>((best, o) => (Math.abs(o.time - t) < 0.6 && (best === null || Math.abs(o.time - t) < Math.abs(best - t)) ? o.time : best), null);
        if (near !== null) t = near;
        if (inSilence(a, t)) continue;
        const [forced, role] = cycle[k % cycle.length];
        triggers.push({ t, strength: 0.6 + 0.4 * sampleCurve(a.intensity, hop, t), source: 'acabamento', forced, role });
      }
    }
    a.sections.forEach((s, i) => {
      if (i > 0 && s.boundaryConfidence > 0.1 && s.start < end - 1 && !inSilence(a, s.start)) {
        triggers.push({ t: s.start, strength: 0.6, source: 'secção', forced: 'wash' });
      }
    });
    triggers.push({ t: Math.max(start, end - 1.6), strength: 0.4, source: 'fecho', forced: 'glaze' });
    triggers.push({ t: Math.max(start, end - 0.5), strength: 0.9, source: 'fecho', forced: 'mark' });
  }
  triggers.sort((x, y) => x.t - y.t);
  // gestos fixos traduzidos para o estilo
  let fk = 0;
  for (const tr of triggers) if (tr.forced) tr.forced = mapLayer(style, tr.forced, fk++);
  const spanAll = Math.max(1, end - start);
  const finalTriggers = style === 'caligrafico' ? thin(triggers, 0.45, spanAll) : style === 'campos' ? thin(triggers, 0.9, spanAll) : triggers;
  const fields = style === 'campos' ? fieldLayout(opts.seed, analysisFingerprint(a)) : [];

  const events: PaintEvent[] = [];
  const glazeGain = 1 + atm.energy * 0.25 + Math.max(0, -atm.valence) * 0.2;
  const span = Math.max(0.001, end - start);

  for (const tr of finalTriggers) {
    const u = clamp((tr.t - start) / span);
    const I = sampleCurve(a.intensity, hop, tr.t);
    const s = tr.strength;
    const sec = sectionAt(a, tr.t);
    const section = a.sections[sec];
    let layer: PaintLayer;
    if (tr.forced) layer = tr.forced;
    else {
      const w = [
        Math.max(0, 1 - u * 3.2) * (1 - s) * 1.3,
        0.8 * (1 - s * 0.5) + (1 - rhythmic) * 0.7,
        s * (0.45 + rhythmic) + u * 0.35,
        s > 0.6 ? s * rhythmic * 0.3 + u * 0.06 : u * 0.02,
        0.035,
      ];
      if (style === 'abstrato') layer = rng.weighted<PaintLayer>(['ground', 'wash', 'dry', 'mark', 'glaze'], w);
      else if (style === 'pontilhismo') layer = rng.weighted<PaintLayer>(['ground', 'dots', 'glaze'], [u < 0.15 ? 0.6 : 0, 3, 0.05]);
      else if (style === 'caligrafico') layer = rng.weighted<PaintLayer>(['ink', 'mark', 'wash'], [3, 0.6 * s, 0.5 * (1 - s)]);
      else if (style === 'campos') layer = rng.weighted<PaintLayer>(['field', 'glaze', 'ground'], [4, 0.3, Math.max(0, 0.4 * (1 - u * 4))]);
      else layer = rng.weighted<PaintLayer>(['ground', 'slash', 'drip', 'mark', 'dry'], [u < 0.22 ? 2.5 * (1 - u / 0.22) : 0, 2.2 * s + 0.6, s > 0.75 ? s : 0.1, 0.5, 0.6]);
    }
    const [roles, rw] = ROLE_WEIGHTS[layer](u, I, rhythmic);
    const pickedRole = rng.weighted(roles, rw);
    let role = tr.role ?? pickedRole;
    // papéis próprios dos estilos
    if (style === 'pesado' && layer === 'ground') role = rng.chance(0.7) ? 'charcoal' : 'deep';
    if (style === 'pesado' && layer === 'mark') role = 'light';
    if (style === 'caligrafico' && layer === 'wash') role = 'light';
    if (style === 'caligrafico' && (layer === 'ink' || layer === 'mark')) role = tr.role === 'light' ? 'deep' : role === 'light' || role === 'accent' || role === 'mid' ? 'charcoal' : role;
    const fieldIdx = layer === 'field' && fields.length ? rng.weighted(fields.map((_, i) => i), fields.map((f) => f.h)) : -1;
    if (fieldIdx >= 0) role = fields[fieldIdx].role;

    // no acabamento os acentos concentram-se no foco principal
    const focus = composition.foci[tr.source === 'acabamento' ? 0 : (composition.sectionFocus[sec] ?? 0)];
    const styleSpread = style === 'pontilhismo' ? 1.3 : style === 'caligrafico' ? 0.75 : 1;
    const spreadBase = (0.11 + 0.2 * section.energy + (layer === 'ground' || layer === 'glaze' ? 0.12 : 0)) * (tr.source === 'acabamento' ? 0.7 : 1) * styleSpread;
    let angle = composition.flowAngle + rng.gauss() * (layer === 'mark' ? 0.55 : layer === 'ground' ? 0.12 : style === 'caligrafico' ? 0.6 : 0.28);
    if (layer === 'slash') angle = composition.flowAngle + (rng.chance(0.5) ? 0.85 : -0.75) + rng.gauss() * 0.2;
    if (layer === 'dry' && rng.chance(0.25)) angle += Math.PI;

    let len = 0;
    let wid = 0;
    let dur = 0;
    let opacity = 0;
    let bristles = 0;
    let dryness = 0;
    const shorten = (1 - 0.35 * rhythmic) * SLOW;
    switch (layer) {
      case 'ground':
        len = rng.range(0.55, 0.9);
        wid = rng.range(0.16, 0.28);
        dur = rng.range(1.4, 2.4) * shorten;
        opacity = rng.range(0.12, 0.2);
        break;
      case 'wash':
        len = rng.range(0.18, 0.42) * (0.7 + 0.6 * I) * (tr.source === 'secção' ? 1.4 : 1);
        wid = rng.range(0.06, 0.13) * (0.7 + 0.6 * I);
        dur = rng.range(0.5, 1.1) * shorten;
        opacity = rng.range(0.16, 0.3) * (0.7 + 0.5 * I);
        break;
      case 'dry':
        len = rng.range(0.16, 0.38) * (0.6 + 0.5 * I + 0.4 * s);
        wid = rng.range(0.04, 0.095) * (0.7 + 0.5 * I);
        dur = rng.range(0.3, 0.65) * SLOW;
        opacity = rng.range(0.55, 0.85);
        bristles = rng.int(18, 42);
        dryness = clamp(rng.range(0.25, 0.7) + rhythmic * 0.2);
        break;
      case 'mark':
        len = rng.range(0.08, 0.22) * (0.6 + s);
        wid = rng.range(0.006, 0.016);
        dur = rng.range(0.2, 0.4) * SLOW;
        opacity = rng.range(0.5, 0.75) + 0.2 * s;
        bristles = rng.int(2, 5);
        dryness = rng.range(0.4, 0.8);
        break;
      case 'glaze':
        len = rng.range(0.6, 1.0);
        wid = rng.range(0.35, 0.55);
        dur = rng.range(1.2, 1.8) * SLOW;
        opacity = rng.range(0.05, 0.09) * glazeGain;
        break;
      case 'dots':
        len = rng.range(0.12, 0.3) * (0.6 + 0.7 * I) * (tr.source === 'secção' ? 1.5 : 1);
        wid = rng.range(0.07, 0.16) * (0.7 + 0.5 * I);
        dur = rng.range(0.8, 1.6) * SLOW * 0.8;
        opacity = rng.range(0.75, 0.95);
        bristles = Math.round(70 + 150 * I + 60 * s);
        dryness = clamp(rng.range(0.2, 0.6) + 0.4 * I);
        break;
      case 'ink':
        len = rng.range(0.25, 0.65);
        wid = rng.range(0.025, 0.07) * (0.7 + 0.6 * s);
        dur = rng.range(0.9, 1.8) * SLOW * 0.7;
        opacity = rng.range(0.85, 0.95);
        bristles = rng.int(26, 44);
        dryness = rng.range(0.45, 0.9);
        break;
      case 'field':
        dur = rng.range(1.6, 2.8) * SLOW * 0.8;
        opacity = rng.range(0.06, 0.12) * (tr.source === 'acabamento' ? 1.5 : 1);
        break;
      case 'slash':
        len = rng.range(0.12, 0.32) * (0.6 + 0.5 * s + 0.3 * I);
        wid = rng.range(0.03, 0.075) * (0.7 + 0.5 * I);
        dur = rng.range(0.3, 0.6) * SLOW * 0.6;
        opacity = rng.range(0.85, 0.98);
        break;
      case 'drip':
        len = rng.range(0.12, 0.35);
        wid = rng.range(0.01, 0.03);
        dur = rng.range(2, 3.5);
        opacity = 0.92;
        bristles = rng.int(1, 4);
        break;
    }
    if (style === 'pesado' && layer === 'ground') {
      // fundo escuro largo, para os golpes de espátula contrastarem
      len = rng.range(0.8, 1.2);
      wid = rng.range(0.32, 0.5);
      opacity = rng.range(0.4, 0.6);
    }
    if (style === 'pesado' && layer === 'mark') {
      len *= 1.4;
      opacity = rng.range(0.6, 0.85);
    }
    if (style === 'caligrafico' && layer === 'wash') opacity = rng.range(0.08, 0.15);
    // posição: amostra anisotrópica em torno do foco, afastada do espaço negativo
    let cx = focus.x;
    let cy = focus.y;
    for (let tries = 0; tries < 8; tries++) {
      const along = rng.gauss() * spreadBase * 1.5;
      const perp = rng.gauss() * spreadBase * 0.7;
      cx = clamp(focus.x + (Math.cos(composition.flowAngle) * along - Math.sin(composition.flowAngle) * perp) / ASPECT, 0.03, 0.97);
      cy = clamp(focus.y + Math.sin(composition.flowAngle) * along + Math.cos(composition.flowAngle) * perp, 0.04, 0.96);
      const d = Math.hypot((cx - composition.negative.x) * ASPECT, cy - composition.negative.y);
      const rr = composition.negative.r * (layer === 'glaze' ? 0.6 : 1);
      if (d >= rr || rng.chance(0.18 * (d / rr) ** 3)) break;
    }
    let x = cx - (Math.cos(angle) * len * 0.5) / ASPECT;
    let y = cy - Math.sin(angle) * len * 0.5;
    if (fieldIdx >= 0) {
      // campo: centro e dimensões do retângulo (largura em fração da largura, altura em fração da altura)
      const f = fields[fieldIdx];
      x = f.cx + rng.range(-0.006, 0.006);
      y = f.cy + rng.range(-0.006, 0.006);
      len = f.w * rng.range(0.97, 1.01);
      wid = f.h * rng.range(0.95, 1.02);
      angle = 0;
    }
    const curve = rng.range(-0.45, 0.45);
    const seed = rng.uint();
    if (tr.t + dur > end) dur = Math.max(0.04, end - tr.t);
    // o valor e o contraste crescem ao longo da faixa: o quadro só fica resolvido no fim
    if (layer === 'wash' || layer === 'dry' || layer === 'mark' || layer === 'dots' || layer === 'field' || layer === 'slash' || layer === 'drip') opacity *= lerp(0.45, 1.05, u);
    else if (layer === 'ink') opacity *= lerp(0.75, 1, u);
    events.push({
      id: events.length,
      t: tr.t,
      dur,
      layer,
      x,
      y,
      angle,
      length: len,
      width: wid,
      curve,
      role,
      section: sec,
      color: palettes[sec][role],
      opacity: clamp(opacity, 0, 1),
      seed,
      bristles,
      dryness,
      source: tr.source,
    });
  }

  const endTime = events.reduce((m, e) => Math.max(m, e.t + e.dur), 0);
  const key = `${PITCH_NAMES[a.key.tonic]} ${a.key.mode}`;
  const moodInfo = PAINT_MOODS.find((m) => m.id === opts.mood);
  return {
    version: 1,
    seed: opts.seed,
    duration: a.duration,
    endTime,
    composition,
    palettes,
    scheme,
    gesture,
    style,
    paperSeed: mixSeed('papel', opts.seed),
    events,
    influences: {
      audio: a.isSilent
        ? ['Faixa silenciosa: o quadro mantém-se em branco.']
        : [
            `${events.filter((e) => e.source === 'pulso').length} gestos entram em eventos rítmicos detetados; os restantes respiram com a intensidade.`,
            'A intensidade define a escala e a densidade de cada gesto.',
            `Conteúdo tonal (${key}, confiança ${Math.round(a.key.confidence * 100)}%) orienta a matiz${a.key.confidence < 0.35 ? ' — baixa confiança, paleta mais neutra' : ''}.`,
            `${a.sections.length} ${a.sections.length === 1 ? 'secção' : 'secções'}: cada mudança desloca o foco da composição.`,
            `Estilo ${STYLE_INFO[style].label.toLowerCase()} (${STYLE_INFO[style].description})${opts.style === 'auto' || !opts.style ? ', escolhido pela análise da faixa' : ''}.`,
            `Paleta ${scheme === 'pb' ? 'a preto e branco' : scheme === 'multicor' ? 'multicor' : scheme === 'sombria' ? 'sombria' : 'harmónica'}${opts.scheme === 'auto' || !opts.scheme ? ' (escolha automática)' : ''}.`,
            `Os últimos ${Math.round(FINALE * 100)}% da faixa estão reservados ao acabamento: o quadro só se revela no fim.`,
          ],
      lyrics: opts.lyrics?.provided
        ? [
            opts.lyrics.matchedWords > 0
              ? `Léxico local reconheceu ${opts.lyrics.matchedWords} de ${opts.lyrics.totalWords} palavras; ajusta apenas temperatura, luminosidade e saturação.`
              : 'Nenhuma palavra da letra consta do léxico local; a letra não alterou o quadro.',
          ]
        : [],
      mood: moodInfo ? [`Ambiente «${moodInfo.label}»: ${moodInfo.description}.`] : [],
    },
  };
}
