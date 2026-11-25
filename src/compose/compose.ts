/**
 * Composição determinística: motivo → desenvolvimento → regresso → encerramento,
 * com harmonia por graus da escala, silêncios entre frases e uma respiração no desenvolvimento.
 */
import { MUSIC } from '../config';
import { clamp, createRng, mixSeed, type Rng } from '../lib/rng';
import type { MusicParams, MusicPlan, Note } from '../types';

interface MotifNote {
  beat: number;
  dur: number;
  deg: number;
}

export function paramsFingerprint(p: MusicParams): string {
  return [p.mood, p.tempo, p.tonicPc, p.scaleName, p.registerCenter, p.baseVelocity.toFixed(3), p.dynamicRange.toFixed(3), p.density.toFixed(3), p.lead, p.pad, p.extras.join('+'), p.targetSeconds, p.motion, p.progression.flat().join('')].join('|');
}

function buildMotif(rng: Rng, density: number, motion: MusicParams['motion']): MotifNote[] {
  const cells =
    density < 0.9
      ? [[2, 1, 1], [1.5, 0.5, 2], [1, 1, 2], [3, 1]]
      : density < 1.6
        ? [[1, 1, 0.5, 0.5, 1], [1.5, 0.5, 1, 1], [1, 0.5, 0.5, 2]]
        : [[0.5, 0.5, 0.5, 0.5, 1], [0.5, 0.5, 1, 0.5, 0.5], [0.75, 0.25, 0.5, 0.5, 1]];
  const durs: number[] = [];
  let total = 0;
  while (total < 5) {
    const cell = rng.pick(cells);
    for (const d of cell) {
      if (total + d > 6) break;
      durs.push(d);
      total += d;
    }
  }
  const notes: MotifNote[] = [];
  let beat = motion === 'sincopado' ? 0.5 : 0;
  let deg = rng.pick([0, 2, 4]);
  const steps = [1, -1, 2, -1, 1, -2, 3, -1];
  for (let i = 0; i < durs.length; i++) {
    notes.push({ beat, dur: durs[i], deg });
    beat += durs[i];
    deg += i === 1 ? rng.pick([2, 3, -2]) : rng.pick(steps);
  }
  // termina numa nota mais longa
  notes[notes.length - 1].dur = Math.max(notes[notes.length - 1].dur, 1.5);
  return notes;
}

export function composePiece(p: MusicParams, seed: number): MusicPlan {
  const rng = createRng(mixSeed('musica', seed, paramsFingerprint(p)));
  const beat = 60 / p.tempo;
  const bar = beat * 4;
  const tail = 3;
  const maxBars = Math.max(4, Math.floor((MUSIC.maxSeconds - tail) / bar));
  const minBars = Math.max(4, Math.ceil((MUSIC.minSeconds - tail) / bar));
  const bars = clamp(Math.round(p.targetSeconds / bar), minBars, maxBars);
  const codaBars = bars >= 12 ? 2 : 1;
  const aBars = Math.max(2, Math.round(bars * 0.3) & ~1);
  const a2Bars = Math.max(1, Math.round(bars * 0.2));
  const bBars = Math.max(1, bars - aBars - a2Bars - codaBars);
  const totalBars = aBars + bBars + a2Bars + codaBars;
  const L = p.scale.length;
  const leadBase = p.registerCenter - ((p.registerCenter - p.tonicPc + 120) % 12);
  const degToMidi = (deg: number, base: number) => {
    const oct = Math.floor(deg / L);
    const idx = ((deg % L) + L) % L;
    return base + oct * 12 + p.scale[idx];
  };
  const notes: Note[] = [];
  const human = () => rng.gauss() * 0.008;
  const push = (t: number, dur: number, midi: number, vel: number, voice: Note['voice']) => {
    if (dur <= 0.02) return;
    notes.push({ t: Math.max(0, t + human()), dur, midi: clamp(midi, 24, 100), vel: clamp(vel, 0.04, 1), voice });
  };

  const sectionOf = (b: number) => (b < aBars ? 'A' : b < aBars + bBars ? 'B' : b < aBars + bBars + a2Bars ? "A'" : 'coda');
  const dyn = (b: number) => {
    const u = b / totalBars;
    const shape = u < 0.3 ? 0.85 : u < 0.72 ? 0.85 + ((u - 0.3) / 0.42) * 0.35 : u < 0.9 ? 0.92 : 0.6;
    return p.baseVelocity * Math.pow(shape, 0.6 + p.dynamicRange * 2.2);
  };
  const chordDeg = (b: number) => {
    const sec = sectionOf(b);
    if (sec === 'coda') return b === totalBars - 1 ? 0 : 4 % L;
    const prog = sec === 'B' ? p.progression[1] : p.progression[0];
    const local = sec === 'A' ? b : sec === 'B' ? b - aBars : b - aBars - bBars;
    return prog[local % prog.length];
  };

  /* ---------- harmonia: pad e baixo ---------- */
  const padBase = leadBase - 12;
  const bassBase = clamp(leadBase - 24, 33, 47);
  const breathBar = bBars >= 3 ? aBars + Math.floor(bBars / 2) : -1;
  for (let b = 0; b < totalBars; b++) {
    const t0 = b * bar;
    const d = chordDeg(b);
    const v = dyn(b);
    const isLast = b === totalBars - 1;
    const padDur = isLast ? bar + tail * 0.6 : bar * 1.02;
    for (const k of [0, 2, 4]) push(t0, padDur, degToMidi(d + k, padBase), v * 0.55, p.pad);
    if (p.mood === 'inquietante' && b % 2 === 1) push(t0 + beat, bar - beat, degToMidi(d, padBase) + 1, v * 0.35, p.pad);
    // baixo
    const root = degToMidi(d, bassBase);
    if (isLast) push(t0, bar + tail * 0.5, root, v * 0.8, 'bass');
    else if (p.density < 1 || sectionOf(b) === 'coda') push(t0, bar * 0.95, root, v * 0.8, 'bass');
    else if (p.motion === 'sincopado') {
      push(t0, beat * 1.4, root, v * 0.85, 'bass');
      push(t0 + beat * 1.5, beat * 1.4, root, v * 0.7, 'bass');
      push(t0 + beat * 3, beat * 0.9, degToMidi(d + 4, bassBase), v * 0.7, 'bass');
    } else {
      push(t0, beat * 1.9, root, v * 0.85, 'bass');
      push(t0 + beat * 2, beat * 1.9, degToMidi(d + (b % 2 ? 4 : 0), bassBase), v * 0.7, 'bass');
    }
    // arpejos (textura) no desenvolvimento e no regresso
    if (p.extras.includes('arp') && (sectionOf(b) === 'B' || sectionOf(b) === "A'") && b !== breathBar) {
      const sub = p.motion === 'ondulante' ? 3 : 2;
      const pattern = [0, 2, 4, 7, 4, 2];
      for (let i = 0; i < 4 * sub; i++) {
        const deg = d + pattern[i % pattern.length];
        push(t0 + (i * beat) / sub, (beat / sub) * 0.9, degToMidi(deg, leadBase), v * (i % sub === 0 ? 0.42 : 0.3), 'arp');
      }
    }
    // bordão no ambiente inquietante, no início de cada secção
    if (p.extras.includes('drone') && (b === 0 || sectionOf(b) !== sectionOf(b - 1))) {
      const len = sectionOf(b) === 'A' ? aBars : sectionOf(b) === 'B' ? bBars : sectionOf(b) === "A'" ? a2Bars : codaBars;
      push(t0, len * bar, degToMidi(0, bassBase - 12 >= 24 ? bassBase - 12 : bassBase), v * 0.7, 'drone');
    }
  }

  /* ---------- melodia ---------- */
  const motif = buildMotif(rng, p.density, p.motion);
  const playPhrase = (startBar: number, m: MotifNote[], transpose: number, velMul: number) => {
    const t0 = startBar * bar;
    for (const n of m) {
      const bAt = startBar + Math.floor(n.beat / 4);
      if (bAt >= totalBars || bAt === breathBar) continue;
      const chord = chordDeg(bAt);
      let deg = n.deg + transpose;
      // notas longas assentam numa nota do acorde
      if (n.dur >= 1.5) {
        const opts = [chord, chord + 2, chord + 4, chord - L + 4];
        deg = opts.reduce((best, o) => (Math.abs(o - deg) < Math.abs(best - deg) ? o : best), opts[0]);
      }
      const accent = n.beat % 4 === 0 ? 1.08 : 1;
      push(t0 + n.beat * beat, n.dur * beat * 0.95, degToMidi(deg, leadBase), dyn(bAt) * velMul * accent, p.lead);
    }
  };
  const inverted = motif.map((n) => ({ ...n, deg: motif[0].deg - (n.deg - motif[0].deg) }));
  const diminished = [...motif.map((n) => ({ ...n, beat: n.beat / 2, dur: n.dur / 2 })), ...motif.map((n) => ({ ...n, beat: n.beat / 2 + 3, dur: n.dur / 2, deg: n.deg + 2 }))];
  const fragment = motif.slice(0, 3);
  const fragmentSeq = [...fragment, ...fragment.map((n) => ({ ...n, beat: n.beat + 2.5, deg: n.deg + 1 })), ...fragment.map((n) => ({ ...n, beat: n.beat + 5, deg: n.deg + 2 }))];

  // A: afirmação e resposta (frases de 2 compassos com silêncio no fim)
  for (let b = 0; b < aBars; b += 2) playPhrase(b, motif, b === 0 ? 0 : -1, 1);
  // B: desenvolvimento por sequência, inversão, diminuição e fragmentação
  const devs = [
    { m: motif, tr: 2 },
    { m: inverted, tr: 1 },
    { m: p.density > 1.2 ? diminished : fragmentSeq, tr: 0 },
    { m: motif, tr: 3 },
  ];
  let di = rng.int(0, 1);
  for (let b = aBars; b < aBars + bBars; b += 2) {
    const d = devs[di++ % devs.length];
    playPhrase(b, d.m, d.tr, 1.05);
  }
  // A': regresso do motivo, ligeiramente ornamentado
  const varied = motif.map((n, i) => (i === motif.length - 2 ? { ...n, deg: n.deg + rng.pick([1, -1]) } : n));
  for (let b = aBars + bBars; b < aBars + bBars + a2Bars; b += 2) playPhrase(b, varied, 0, 0.95);
  // encerramento: descida para a tónica e nota final longa
  const codaStart = (totalBars - codaBars) * bar;
  const cv = dyn(totalBars - 1);
  push(codaStart, beat * 1.5, degToMidi(4, leadBase), cv, p.lead);
  push(codaStart + beat * 1.5, beat * 1.5, degToMidi(2, leadBase), cv * 0.9, p.lead);
  push(codaStart + beat * 3, bar * codaBars - beat * 3 + tail * 0.5, degToMidi(0, leadBase), cv * 0.85, p.lead);
  if (p.extras.includes('bell')) {
    for (let b = 0; b < totalBars - codaBars; b += 2) if (b !== breathBar) push(b * bar, beat * 2, degToMidi(chordDeg(b) + 7, leadBase), dyn(b) * 0.4, 'bell');
    push(codaStart + beat * 3, beat * 4, degToMidi(7, leadBase), cv * 0.5, 'bell');
  }

  notes.sort((a, b) => a.t - b.t || a.midi - b.midi);
  const duration = clamp(totalBars * bar + tail, MUSIC.minSeconds, MUSIC.maxSeconds);
  const sections = [
    { name: 'Motivo', start: 0, end: aBars * bar },
    { name: 'Desenvolvimento', start: aBars * bar, end: (aBars + bBars) * bar },
    { name: 'Regresso', start: (aBars + bBars) * bar, end: (aBars + bBars + a2Bars) * bar },
    { name: 'Encerramento', start: (totalBars - codaBars) * bar, end: duration },
  ];
  return { seed, duration, beatSeconds: beat, bars: totalBars, sections, notes: notes.filter((n) => n.t < duration - 0.5) };
}
