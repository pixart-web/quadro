import { describe, expect, it } from 'vitest';
import { buildPaintingPlan, resolveStyle } from '../src/painting/plan';
import type { PaintStyle } from '../src/types';
import { analyzeSample } from './helpers';

const STYLES: Exclude<PaintStyle, 'auto'>[] = ['abstrato', 'pontilhismo', 'caligrafico', 'campos', 'pesado'];

describe('estilos de pintura', () => {
  it('escolhe o estilo automaticamente a partir da música', () => {
    expect(resolveStyle(analyzeSample('ferro.wav'))).toBe('pesado');
    expect(resolveStyle(analyzeSample('pulso-urbano.wav'))).toBe('pontilhismo');
    expect(resolveStyle(analyzeSample('mare-lenta.wav'))).toBe('campos');
  });

  it('cada estilo usa os seus gestos e paleta automática coerente', () => {
    const a = analyzeSample('pulso-urbano.wav');
    const main: Record<string, string> = { abstrato: 'dry', pontilhismo: 'dots', caligrafico: 'ink', campos: 'field', pesado: 'slash' };
    for (const style of STYLES) {
      const plan = buildPaintingPlan(a, { seed: 3, lyrics: null, mood: null, style });
      const counts: Record<string, number> = {};
      for (const e of plan.events) counts[e.layer] = (counts[e.layer] ?? 0) + 1;
      console.log(style, plan.events.length, JSON.stringify(counts), plan.scheme);
      expect(plan.style).toBe(style);
      expect(counts[main[style]] ?? 0).toBeGreaterThan(plan.events.length * 0.25);
    }
    expect(buildPaintingPlan(a, { seed: 3, lyrics: null, mood: null, style: 'pesado' }).scheme).toBe('sombria');
    expect(buildPaintingPlan(a, { seed: 3, lyrics: null, mood: null, style: 'caligrafico' }).scheme).toBe('pb');
  });

  it('caligráfico usa poucos gestos; pesado tem fundo escuro e escorridos', () => {
    const a = analyzeSample('ferro.wav');
    const cal = buildPaintingPlan(a, { seed: 1, lyrics: null, mood: null, style: 'caligrafico' });
    const abs = buildPaintingPlan(a, { seed: 1, lyrics: null, mood: null, style: 'abstrato' });
    expect(cal.events.length).toBeLessThan(abs.events.length * 0.5);
    const heavy = buildPaintingPlan(a, { seed: 1, lyrics: null, mood: null });
    expect(heavy.style).toBe('pesado');
    expect(heavy.events.some((e) => e.layer === 'drip')).toBe(true);
    expect(heavy.events.filter((e) => e.layer === 'ground').every((e) => e.color.l < 15)).toBe(true);
  });

  it('todos os estilos são determinísticos e terminam na última nota', () => {
    const a = analyzeSample('mare-lenta.wav');
    for (const style of STYLES) {
      const p1 = buildPaintingPlan(a, { seed: 9, lyrics: null, mood: null, style });
      const p2 = buildPaintingPlan(a, { seed: 9, lyrics: null, mood: null, style });
      expect(p1).toEqual(p2);
      expect(p1.endTime).toBeLessThanOrEqual(a.lastSoundTime + 1e-6);
      expect(p1.events.at(-1)!.source).toBe('fecho');
    }
  });

  it('campos de cor pintam sempre dentro de 2–3 retângulos', () => {
    const plan = buildPaintingPlan(analyzeSample('mare-lenta.wav'), { seed: 4, lyrics: null, mood: null, style: 'campos' });
    const centers = new Set(plan.events.filter((e) => e.layer === 'field').map((e) => Math.round(e.y * 20)));
    expect(centers.size).toBeGreaterThanOrEqual(2);
    expect(centers.size).toBeLessThanOrEqual(4);
  });
});
