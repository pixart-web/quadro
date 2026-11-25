import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { composePiece } from '../src/compose/compose';
import { deriveMusicParams } from '../src/compose/rules';
import { readText } from '../src/interpret/lexicon';
import { analyzeImage } from '../src/photo/imageFeatures';
import { decodeWav, encodeWav } from '../src/export/wav';
import { validateAudioFile, validateAudioDuration, validateImageFile } from '../src/analysis/validate';
import type { MusicPlan } from '../src/types';

/** Lê os PNG de demonstração (RGB 8 bits, filtro 0) sem dependências. */
function readPng(name: string) {
  const buf = readFileSync(join(import.meta.dirname, '..', 'public', 'samples', name));
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  const idat: Buffer[] = [];
  let off = 8;
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    if (type === 'IDAT') idat.push(buf.subarray(off + 8, off + 8 + len));
    off += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const s = y * (w * 3 + 1) + 1 + x * 3;
      rgba.set([raw[s], raw[s + 1], raw[s + 2], 255], (y * w + x) * 4);
    }
  return analyzeImage(rgba, w, h);
}

const stats = (p: MusicPlan) => {
  const lead = p.notes.filter((n) => n.voice === 'pluck' || n.voice === 'bell');
  return {
    meanMidi: lead.reduce((s, n) => s + n.midi, 0) / lead.length,
    meanVel: p.notes.reduce((s, n) => s + n.vel, 0) / p.notes.length,
    notesPerSec: p.notes.length / p.duration,
  };
};

describe('fotografia → música', () => {
  const bright = readPng('costa-entardecer.png');
  const dark = readPng('cidade-noite.png');

  it('lê luminosidade, temperatura e bordas', () => {
    expect(bright.luminance).toBeGreaterThan(dark.luminance + 0.3);
    expect(bright.warmth).toBeGreaterThan(dark.warmth);
  });

  it('fotografia escura e luminosa diferem em registo, dinâmica e densidade', () => {
    const pb = composePiece(deriveMusicParams(bright, 'serena', null), 1);
    const pd = composePiece(deriveMusicParams(dark, 'serena', null), 1);
    const sb = stats(pb);
    const sd = stats(pd);
    console.log('luminosa', sb, 'escura', sd);
    expect(sb.meanMidi).toBeGreaterThan(sd.meanMidi + 4);
    expect(sb.meanVel).toBeGreaterThan(sd.meanVel);
  });

  it('o ambiente altera a peça', () => {
    const a = deriveMusicParams(bright, 'serena', null);
    const b = deriveMusicParams(bright, 'inquietante', null);
    expect(a.scaleName).not.toBe(b.scaleName);
    expect(composePiece(a, 1).notes).not.toEqual(composePiece(b, 1).notes);
  });

  it('a mesma semente reproduz o mesmo plano; outra semente gera variação', () => {
    const p = deriveMusicParams(bright, 'nostalgica', readText('fim de tarde na costa algarvia'));
    expect(composePiece(p, 42)).toEqual(composePiece(p, 42));
    expect(composePiece(p, 43).notes).not.toEqual(composePiece(p, 42).notes);
  });

  it('dura entre 20 e 40 segundos, com secções e silêncio', () => {
    for (const f of [bright, dark]) {
      for (const mood of ['serena', 'nostalgica', 'inquietante'] as const) {
        const plan = composePiece(deriveMusicParams(f, mood, null), 5);
        expect(plan.duration).toBeGreaterThanOrEqual(20);
        expect(plan.duration).toBeLessThanOrEqual(40);
        expect(plan.sections.map((s) => s.name)).toEqual(['Motivo', 'Desenvolvimento', 'Regresso', 'Encerramento']);
        // existe pelo menos um intervalo ≥ 1 tempo sem nota de melodia a começar
        const lead = plan.notes.filter((n) => n.voice === 'pluck' || n.voice === 'bell').map((n) => n.t);
        const gaps = lead.slice(1).map((t, i) => t - lead[i]);
        expect(Math.max(...gaps)).toBeGreaterThan(plan.beatSeconds * 1.5);
      }
    }
  });

  it('a descrição é assinalada e influencia', () => {
    const vis = deriveMusicParams(bright, 'serena', null);
    const desc = deriveMusicParams(bright, 'serena', readText('fim de tarde na costa algarvia, mar calmo'));
    expect(vis.basis).toBe('visual');
    expect(desc.basis).toBe('visual+descrição');
    expect(desc.motion).toBe('ondulante');
    expect(JSON.stringify(desc)).not.toBe(JSON.stringify(vis));
  });
});

describe('ficheiros', () => {
  it('codifica e lê WAV', () => {
    const x = new Float32Array(1000).map((_, i) => Math.sin(i / 10) * 0.5);
    const back = decodeWav(encodeWav([x, x], 44100));
    expect(back.sampleRate).toBe(44100);
    expect(back.channels).toHaveLength(2);
    expect(Math.abs(back.channels[1][123] - x[123])).toBeLessThan(1e-3);
  });

  it('valida formatos, tamanho e duração', () => {
    expect(validateAudioFile({ name: 'a.mp3', size: 1000, type: 'audio/mpeg' })).toBeNull();
    expect(validateAudioFile({ name: 'a.ogg', size: 1000, type: 'audio/ogg' })).toMatch(/não suportado/);
    expect(validateAudioFile({ name: 'a.wav', size: 60 * 1024 * 1024, type: 'audio/wav' })).toMatch(/limite/);
    expect(validateAudioFile({ name: 'a.wav', size: 0, type: 'audio/wav' })).toMatch(/vazio/);
    expect(validateAudioDuration(301)).toMatch(/limite/);
    expect(validateAudioDuration(120)).toBeNull();
    expect(validateImageFile({ name: 'x.gif', size: 10, type: 'image/gif' })).toMatch(/não suportado/);
    expect(validateImageFile({ name: 'x.webp', size: 10, type: 'image/webp' })).toBeNull();
  });
});
