import { describe, expect, it } from 'vitest';
import { analyzeAudio } from '../src/analysis/audioFeatures';
import { analyzeSample, syncClicks } from './helpers';

describe('análise de áudio', () => {
  it('deteta os cliques da faixa de sincronia nos tempos conhecidos (±20 ms)', () => {
    const a = analyzeSample('sincronia.wav');
    const clicks = syncClicks();
    const errors = clicks.map((c) => Math.min(...a.onsets.map((o) => Math.abs(o.time - c))));
    const max = Math.max(...errors);
    console.log(`sincronia: ${a.onsets.length} onsets para ${clicks.length} cliques; erro máx ${(max * 1000).toFixed(1)} ms, médio ${((errors.reduce((s, e) => s + e, 0) / errors.length) * 1000).toFixed(1)} ms`);
    expect(max).toBeLessThan(0.02);
    expect(a.onsets.length).toBe(clicks.length);
    expect(a.tempo.bpm).not.toBeNull();
    expect(Math.abs((a.tempo.bpm ?? 0) - 120)).toBeLessThan(3);
  });

  it('distingue o instrumental calmo da faixa com batida', () => {
    const calm = analyzeSample('mare-lenta.wav');
    const beat = analyzeSample('pulso-urbano.wav');
    console.log('calmo', { bpm: calm.tempo.bpm, conf: calm.tempo.confidence.toFixed(2), rate: calm.stats.onsetRate.toFixed(2), key: calm.key, tonal: calm.tonalness.toFixed(2), sections: calm.sections.map((s) => s.start.toFixed(1)) });
    console.log('batida', { bpm: beat.tempo.bpm, conf: beat.tempo.confidence.toFixed(2), rate: beat.stats.onsetRate.toFixed(2), changes: beat.tempo.changes, local: beat.tempo.local.map((l) => l.bpm.toFixed(0)), key: beat.key, sections: beat.sections.map((s) => s.start.toFixed(1)) });
    expect(beat.stats.onsetRate).toBeGreaterThan(calm.stats.onsetRate * 1.5);
    expect(beat.tempo.confidence).toBeGreaterThan(calm.tempo.confidence);
    expect(beat.tempo.bpm).not.toBeNull();
    expect(calm.tonalness).toBeGreaterThan(0.3);
  });

  it('assinala mudança de andamento na faixa com batida (112 → 128 BPM)', () => {
    const beat = analyzeSample('pulso-urbano.wav');
    expect(beat.tempo.changes).toBe(true);
  });

  it('encontra mudanças de secção', () => {
    const beat = analyzeSample('pulso-urbano.wav');
    expect(beat.sections.length).toBeGreaterThanOrEqual(2);
    const calm = analyzeSample('mare-lenta.wav');
    expect(calm.sections.length).toBeGreaterThanOrEqual(2);
  });

  it('trata a faixa silenciosa sem eventos nem andamento', () => {
    const a = analyzeSample('silencio.wav');
    expect(a.isSilent).toBe(true);
    expect(a.onsets).toHaveLength(0);
    expect(a.tempo.bpm).toBeNull();
    expect(a.key.confidence).toBe(0);
  });

  it('é determinística', () => {
    const x = new Float32Array(22050 * 4).map((_, i) => Math.sin(i * 0.05) * (i % 11025 < 400 ? 1 : 0.1));
    const a = analyzeAudio([x], 22050);
    const b = analyzeAudio([x], 22050);
    expect(a.onsets).toEqual(b.onsets);
    expect(Array.from(a.intensity)).toEqual(Array.from(b.intensity));
  });
});
