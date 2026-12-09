import { describe, expect, it } from 'vitest';
import { readText } from '../src/interpret/lexicon';
import { buildPaintingPlan } from '../src/painting/plan';
import { SAMPLE_LYRICS } from '../src/samples';
import { analyzeSample, syncClicks } from './helpers';

describe('plano de pintura', () => {
  it('é determinístico para o mesmo ficheiro, parâmetros e semente', () => {
    const a = analyzeSample('pulso-urbano.wav');
    const p1 = buildPaintingPlan(a, { seed: 7, lyrics: null, mood: null });
    const p2 = buildPaintingPlan(analyzeSample('pulso-urbano.wav'), { seed: 7, lyrics: null, mood: null });
    expect(p1).toEqual(p2);
    const p3 = buildPaintingPlan(a, { seed: 8, lyrics: null, mood: null });
    expect(p3.events.map((e) => e.x)).not.toEqual(p1.events.map((e) => e.x));
  });

  it('marca gestos nos instantes dos cliques da faixa de sincronia', () => {
    const a = analyzeSample('sincronia.wav');
    const plan = buildPaintingPlan(a, { seed: 1, lyrics: null, mood: null });
    // o primeiro clique abre o quadro (gesto de abertura); os seguintes são pulsos
    const pulses = plan.events.filter((e) => e.source === 'pulso' || e.source === 'abertura' || e.source === 'acabamento').map((e) => e.t);
    // antes do acabamento, cada clique marca um gesto; no acabamento os acentos caem em cliques
    const finaleStart = plan.events.find((e) => e.source === 'acabamento')?.t ?? Infinity;
    for (const c of syncClicks().filter((c) => c < finaleStart - 0.5)) {
      const nearest = Math.min(...pulses.map((t) => Math.abs(t - c)));
      expect(nearest).toBeLessThan(0.02);
    }
  });

  it('os acentos de acabamento caem em cliques e o quadro só se completa no fim', () => {
    const a = analyzeSample('sincronia.wav');
    const plan = buildPaintingPlan(a, { seed: 1, lyrics: null, mood: null });
    const clicks = syncClicks();
    const fin = plan.events.filter((e) => e.source === 'acabamento');
    expect(fin.length).toBeGreaterThan(2);
    for (const e of fin) expect(Math.min(...clicks.map((c) => Math.abs(c - e.t)))).toBeLessThan(0.02);
    // os acentos finais começam nos últimos ~15% da faixa
    expect(fin[0].t).toBeGreaterThan(a.firstSoundTime + (a.lastSoundTime - a.firstSoundTime) * 0.8);
  });

  it('paletas: preto e branco não tem cor e multicor tem várias matizes', () => {
    const a = analyzeSample('pulso-urbano.wav');
    const pb = buildPaintingPlan(a, { seed: 1, lyrics: null, mood: null, scheme: 'pb' });
    const multi = buildPaintingPlan(a, { seed: 1, lyrics: null, mood: null, scheme: 'multicor' });
    expect(pb.events.every((e) => e.color.s <= 5)).toBe(true);
    const hues = new Set(multi.events.map((e) => Math.round(e.color.h / 30)));
    expect(hues.size).toBeGreaterThanOrEqual(4);
    // a composição não muda com a paleta
    expect(pb.events.map((e) => [e.t, e.x, e.y])).toEqual(multi.events.map((e) => [e.t, e.x, e.y]));
  });

  it('calmo e batida produzem quadros diferentes', () => {
    const calm = buildPaintingPlan(analyzeSample('mare-lenta.wav'), { seed: 1, lyrics: null, mood: null, style: 'abstrato' });
    const beat = buildPaintingPlan(analyzeSample('pulso-urbano.wav'), { seed: 1, lyrics: null, mood: null, style: 'abstrato' });
    const share = (p: typeof calm, layers: string[]) => p.events.filter((e) => layers.includes(e.layer)).length / p.events.length;
    console.log('calmo', calm.events.length, 'veladuras', share(calm, ['wash', 'ground']).toFixed(2), 'seco/carvão', share(calm, ['dry', 'mark']).toFixed(2), 'hue', calm.palettes[0].deep.h.toFixed(0));
    console.log('batida', beat.events.length, 'veladuras', share(beat, ['wash', 'ground']).toFixed(2), 'seco/carvão', share(beat, ['dry', 'mark']).toFixed(2), 'hue', beat.palettes[0].deep.h.toFixed(0));
    expect(share(calm, ['wash', 'ground'])).toBeGreaterThan(share(beat, ['wash', 'ground']) + 0.15);
    expect(share(beat, ['dry', 'mark'])).toBeGreaterThan(share(calm, ['dry', 'mark']) + 0.15);
    expect(Math.abs(calm.composition.flowAngle - beat.composition.flowAngle)).toBeGreaterThan(0.05);
  });

  it('a letra muda a atmosfera mas conserva a composição', () => {
    const a = analyzeSample('mare-lenta.wav');
    const lyrics = readText(SAMPLE_LYRICS);
    expect(lyrics.matchedWords).toBeGreaterThan(5);
    expect(lyrics.atmosphere.warmth).toBeGreaterThan(0.2);
    const base = buildPaintingPlan(a, { seed: 3, lyrics: null, mood: null });
    const sung = buildPaintingPlan(a, { seed: 3, lyrics, mood: null });
    expect(sung.events.map((e) => [e.t, e.x, e.y, e.layer])).toEqual(base.events.map((e) => [e.t, e.x, e.y, e.layer]));
    expect(sung.palettes[0].accent).not.toEqual(base.palettes[0].accent);
  });

  it('fica completo na última nota e não pinta em silêncio', () => {
    const a = analyzeSample('pulso-urbano.wav');
    const plan = buildPaintingPlan(a, { seed: 2, lyrics: null, mood: null });
    expect(plan.endTime).toBeLessThanOrEqual(a.lastSoundTime + 1e-6);
    expect(plan.events.at(-1)!.source).toBe('fecho');
    const silent = buildPaintingPlan(analyzeSample('silencio.wav'), { seed: 2, lyrics: null, mood: null });
    expect(silent.events).toHaveLength(0);
  });

  it('a leitura da letra não inventa correspondências', () => {
    const r = readText('xyz abc qwerty');
    expect(r.provided).toBe(true);
    expect(r.matchedWords).toBe(0);
    expect(r.atmosphere).toEqual({ valence: 0, energy: 0, warmth: 0 });
    expect(readText('').provided).toBe(false);
  });
});
