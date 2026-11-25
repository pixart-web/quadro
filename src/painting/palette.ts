/**
 * Paleta: conteúdo tonal → matiz base; brilho e energia → luminosidade e saturação;
 * atmosfera (letra/ambiente) → temperatura, luminosidade e contraste. Sem aleatoriedade.
 */
import { clamp } from '../lib/rng';
import type { Atmosphere, AudioAnalysis, HSL, SectionPalette } from '../types';

const wrap = (h: number) => ((h % 360) + 360) % 360;

/** Mistura de ângulos de matiz pelo caminho mais curto. */
export function mixHue(a: number, b: number, t: number): number {
  const d = ((b - a + 540) % 360) - 180;
  return wrap(a + d * t);
}

const hsl = (h: number, s: number, l: number): HSL => ({ h: wrap(h), s: clamp(s, 0, 100), l: clamp(l, 4, 96) });

/**
 * Tónica → pigmento de atelier pelo ciclo de quintas (tonalidades vizinhas → pigmentos vizinhos).
 * Uma gama curada evita matizes artificiais (magentas, verdes-lima) e mantém o registo de aguarela/guache.
 */
const PIGMENT_HUES = [
  226, // Dó — ultramarino
  214, // Sol — cobalto
  200, // Ré — cerúleo
  188, // Lá — turquesa de cobalto
  168, // Mi — viridiana
  140, // Si — verde-terra
  48, // Fá♯ — ocre amarelo
  32, // Ré♭ — ocre dourado
  18, // Lá♭ — terra de siena
  356, // Mi♭ — alizarina
  250, // Si♭ — índigo
  236, // Fá — azul da Prússia
];
export function tonicHue(pc: number): number {
  return PIGMENT_HUES[(pc * 7) % 12];
}

export function combineAtmospheres(...items: (Atmosphere | null | undefined)[]): Atmosphere {
  const out = { valence: 0, energy: 0, warmth: 0 };
  for (const a of items) {
    if (!a) continue;
    out.valence += a.valence;
    out.energy += a.energy;
    out.warmth += a.warmth;
  }
  return { valence: clamp(out.valence, -1, 1), energy: clamp(out.energy, -1, 1), warmth: clamp(out.warmth, -1, 1) };
}

export function buildPalettes(a: AudioAnalysis, atm: Atmosphere): SectionPalette[] {
  const conf = a.key.confidence;
  const minor = a.key.mode === 'menor';
  const baseHue = tonicHue(a.key.tonic) + (minor ? 8 : 0);
  const satFactor = 0.45 + 0.55 * clamp(conf * 1.3, 0, 1);
  const energy = a.stats.meanIntensity;
  const bright = a.stats.meanBrightness;

  // temperatura da atmosfera: aproxima matizes do ocre (quente) ou do azul-acinzentado (frio)
  const warmTarget = atm.warmth >= 0 ? 32 : 205;
  const warmAmt = Math.abs(atm.warmth) * 0.35;
  const lightShift = atm.valence * 9;
  const satShift = atm.energy * 14;
  const contrast = 1 + atm.energy * 0.15 - (atm.valence > 0 ? atm.valence * 0.1 : 0);

  // acento complementar puxado para os ocres/terras (como ultramarino ↔ ocre)
  const coolBase = baseHue > 60 && baseHue < 300;
  const accentBase = coolBase ? mixHue(baseHue + 180, 38, 0.7) : mixHue(baseHue + 180, 215, 0.6);

  return a.sections.map((sec) => {
    const rel = ((sec.dominantPc - a.key.tonic + 12) % 12) - 6;
    const shift = rel * 3.5 * conf;
    const secSat = 0.8 + 0.4 * sec.energy;
    const secLight = (sec.brightness - bright) * 18;
    const h = mixHue(baseHue + shift, warmTarget, warmAmt * 0.6);
    const acc = mixHue(accentBase + shift * 0.5, warmTarget, warmAmt);
    const deepL = (24 + bright * 10 + (minor ? -4 : 0)) / contrast + lightShift * 0.4;
    return {
      deep: hsl(h, (58 + energy * 18) * satFactor * secSat + satShift, deepL),
      mid: hsl(h + 6, 48 * satFactor * secSat + satShift, 46 + secLight + lightShift),
      light: hsl(h - 8, 34 * satFactor + satShift * 0.5, 72 + bright * 6 + lightShift),
      accent: hsl(acc, (62 + energy * 10) * satFactor + satShift, 56 + lightShift * 0.6),
      earth: hsl(acc + 14, 40 * satFactor + satShift * 0.5, 68 + lightShift * 0.5),
      charcoal: hsl(mixHue(h, 30, 0.7), 8, 16 + lightShift * 0.3),
    };
  });
}

export function hslString(c: HSL, alpha = 1): string {
  return `hsla(${c.h.toFixed(1)}, ${c.s.toFixed(1)}%, ${c.l.toFixed(1)}%, ${alpha.toFixed(3)})`;
}
