/**
 * Gera as amostras de demonstração (originais, criadas por código neste repositório):
 *  - mare-lenta.wav      instrumental calmo, sem batida
 *  - pulso-urbano.wav    batida marcada, pausa sem batida e mudança de andamento (112 → 128 BPM)
 *  - sincronia.wav       cliques em tempos conhecidos (+ sincronia.json)
 *  - silencio.wav        faixa silenciosa
 *  - costa-entardecer.png, cidade-noite.png, nevoeiro-serra.png
 *
 * Uso: npm run samples
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { join } from 'node:path';
import { encodeWav } from '../src/export/wav';
import { createRng } from '../src/lib/rng';

const OUT = join(import.meta.dirname, '..', 'public', 'samples');
mkdirSync(OUT, { recursive: true });

const SR = 32000;
const midiHz = (m: number) => 440 * 2 ** ((m - 69) / 12);

function track(seconds: number) {
  return new Float32Array(Math.ceil(seconds * SR));
}

function addTone(
  buf: Float32Array,
  t0: number,
  dur: number,
  freq: number,
  amp: number,
  opts: { attack?: number; release?: number; harmonics?: number[]; decay?: number; vibrato?: number } = {},
) {
  const { attack = 0.01, release = 0.2, harmonics = [1], decay = 0, vibrato = 0 } = opts;
  const start = Math.floor(t0 * SR);
  const total = Math.floor((dur + release) * SR);
  let phase = 0;
  for (let i = 0; i < total && start + i < buf.length; i++) {
    const t = i / SR;
    let env = t < attack ? t / attack : 1;
    if (decay > 0) env *= Math.exp(-t / decay);
    if (t > dur) env *= Math.max(0, 1 - (t - dur) / release);
    // fase integrada (o vibrato modula a frequência instantânea)
    phase += (2 * Math.PI * freq * (1 + vibrato * Math.sin(2 * Math.PI * 5 * t))) / SR;
    let s = 0;
    for (let h = 0; h < harmonics.length; h++) s += harmonics[h] * Math.sin(phase * (h + 1));
    buf[start + i] += s * amp * env;
  }
}

function addNoise(buf: Float32Array, t0: number, decay: number, amp: number, rng: () => number, highpass = false) {
  const start = Math.floor(t0 * SR);
  const len = Math.floor(decay * 6 * SR);
  let prev = 0;
  for (let i = 0; i < len && start + i < buf.length; i++) {
    const n = rng() * 2 - 1;
    const v = highpass ? n - prev : n;
    prev = n;
    buf[start + i] += v * amp * Math.exp(-i / SR / decay);
  }
}

function kick(buf: Float32Array, t0: number, amp = 0.9) {
  const start = Math.floor(t0 * SR);
  let phase = 0;
  for (let i = 0; i < SR * 0.4 && start + i < buf.length; i++) {
    const t = i / SR;
    const f = 45 + 85 * Math.exp(-t * 28);
    phase += (2 * Math.PI * f) / SR;
    buf[start + i] += Math.sin(phase) * amp * Math.exp(-t * 9);
  }
}

function normalize(buf: Float32Array, peak = 0.85) {
  let m = 0;
  for (const v of buf) m = Math.max(m, Math.abs(v));
  if (m > 0) for (let i = 0; i < buf.length; i++) buf[i] *= peak / m;
}

function fade(buf: Float32Array, inS: number, outS: number) {
  const a = Math.floor(inS * SR);
  const b = Math.floor(outS * SR);
  for (let i = 0; i < a && i < buf.length; i++) buf[i] *= i / a;
  for (let i = 0; i < b && i < buf.length; i++) buf[buf.length - 1 - i] *= i / b;
}

function save(name: string, buf: Float32Array) {
  writeFileSync(join(OUT, name), encodeWav([buf], SR));
  console.log(`✔ ${name} (${(buf.length / SR).toFixed(1)} s)`);
}

/* ---------------- Maré lenta (calmo) ---------------- */
{
  const rng = createRng(11);
  const dur = 48;
  const buf = track(dur);
  const chordsA = [
    [50, 54, 57, 61],
    [47, 50, 54, 57],
    [43, 47, 50, 54],
    [45, 50, 52, 57],
  ];
  const chordsB = [
    [52, 55, 59, 62, 66],
    [43, 47, 50, 54, 57],
    [54, 57, 61, 64],
    [47, 50, 54, 59],
  ];
  const pent = [62, 64, 66, 69, 71, 74, 76, 78, 81];
  for (let c = 0; c < 8; c++) {
    const t0 = c * 6;
    const chord = (c < 4 ? chordsA : chordsB)[c % 4];
    for (const m of chord) addTone(buf, t0, 6, midiHz(m), 0.05, { attack: 1.6, release: 1.8, harmonics: [1, 0.25, 0.08], vibrato: 0.002 });
    addTone(buf, t0, 6, midiHz(chord[0] - 12), 0.06, { attack: 1.2, release: 1.5, harmonics: [1, 0.15] });
  }
  // melodia esparsa com ataque suave
  let t = 2;
  while (t < dur - 4) {
    const section = t < 24 ? 0 : 1;
    const note = pent[rng.int(0, pent.length - 4) + section * 3] ?? 74;
    addTone(buf, t, rng.range(0.8, 1.6), midiHz(note), 0.06 + section * 0.02, { attack: 0.06, release: 1.2, harmonics: [1, 0.35, 0.12, 0.05], decay: 1.4 });
    t += rng.pick([1, 1.5, 1.5, 2, 3]);
  }
  fade(buf, 1.5, 3.5);
  normalize(buf, 0.7);
  save('mare-lenta.wav', buf);
}

/* ---------------- Pulso urbano (batida marcada) ---------------- */
{
  const rng = createRng(23);
  const r = () => rng.next();
  const dur = 46;
  const buf = track(dur);
  const prog = [
    [57, 60, 64],
    [53, 57, 60],
    [48, 52, 55],
    [55, 59, 62],
  ];
  const partA = { start: 0.5, end: 20, bpm: 112 };
  const partC = { start: 26, end: 44, bpm: 128 };
  for (const part of [partA, partC]) {
    const beat = 60 / part.bpm;
    let i = 0;
    for (let t = part.start; t < part.end - 0.01; t += beat / 2, i++) {
      const beatIdx = Math.floor(i / 2);
      const onBeat = i % 2 === 0;
      if (onBeat && beatIdx % 2 === 0) kick(buf, t, 0.95);
      if (onBeat && beatIdx % 2 === 1) {
        addNoise(buf, t, 0.05, 0.5, r);
        addTone(buf, t, 0.05, 190, 0.25, { decay: 0.06, release: 0.05 });
      }
      addNoise(buf, t, 0.012, onBeat ? 0.16 : 0.1, r, true);
      const bar = Math.floor(beatIdx / 4);
      const chord = prog[bar % 4];
      if (onBeat) addTone(buf, t, beat * 0.8, midiHz(chord[0] - 24), 0.22, { attack: 0.005, release: 0.05, harmonics: [1, 0.5, 0.3, 0.2], decay: 0.35 });
      if (!onBeat && part === partC && beatIdx % 2 === 1) {
        for (const m of chord) addTone(buf, t, 0.12, midiHz(m + 12), 0.05, { attack: 0.003, release: 0.08, harmonics: [1, 0.4, 0.2], decay: 0.2 });
      }
    }
  }
  // pausa sem batida: acorde sustentado
  for (const m of [57, 60, 64, 69]) addTone(buf, 20, 5.6, midiHz(m), 0.05, { attack: 0.8, release: 1, harmonics: [1, 0.3, 0.1] });
  // final
  kick(buf, 44, 1);
  for (const m of [45, 57, 60, 64]) addTone(buf, 44, 0.5, midiHz(m), 0.08, { attack: 0.005, release: 1.5, harmonics: [1, 0.4, 0.2], decay: 0.8 });
  fade(buf, 0.05, 0.6);
  normalize(buf, 0.85);
  save('pulso-urbano.wav', buf);
}

/* ---------------- Ferro (pesado: guitarras distorcidas, bombo duplo) ---------------- */
{
  const rng = createRng(31);
  const r = () => rng.next();
  const dur = 42;
  const buf = track(dur);
  const bpm = 144;
  const beat = 60 / bpm;
  // acorde de quinta distorcido: serra + quadrada, saturação forte (tanh)
  const power = (t0: number, d: number, root: number, amp: number, mute = false) => {
    const start = Math.floor(t0 * SR);
    const n = Math.floor((d + (mute ? 0.02 : 0.25)) * SR);
    const freqs = [midiHz(root), midiHz(root + 7), midiHz(root + 12)];
    for (let i = 0; i < n && start + i < buf.length; i++) {
      const t = i / SR;
      let x = 0;
      for (const f of freqs) {
        const ph = (f * t) % 1;
        x += (2 * ph - 1) * 0.6 + (ph < 0.5 ? 0.4 : -0.4);
      }
      let env = Math.min(1, t / 0.004);
      if (mute) env *= Math.exp(-t / 0.07);
      else if (t > d) env *= Math.max(0, 1 - (t - d) / 0.25);
      buf[start + i] += Math.tanh(x * 3.2) * amp * env;
    }
  };
  const E = 40;
  const riff = [E, E, E, E + 3, E, E, E + 5, E + 6];
  // introdução: acorde sustentado com realimentação
  power(0.3, 3.2, E, 0.45);
  let t = 3.8;
  let bar = 0;
  while (t < dur - 3) {
    const partB = t > 22;
    for (let k = 0; k < 8; k++) {
      const tt = t + k * beat * 0.5;
      const note = riff[k] + (bar % 4 === 3 ? 2 : 0);
      power(tt, beat * 0.45, note, 0.32, k % 2 === 0);
      // bateria
      if (partB) {
        kick(buf, tt, 0.9);
        kick(buf, tt + beat * 0.25, 0.8);
      } else if (k % 4 === 0) kick(buf, tt, 0.95);
      if (k === 2 || k === 6) {
        addNoise(buf, tt, 0.06, 0.55, r);
        addTone(buf, tt, 0.05, 200, 0.25, { decay: 0.06, release: 0.05 });
      }
      addNoise(buf, tt, 0.02, 0.12, r, true);
    }
    if (bar % 4 === 0) addNoise(buf, t, 0.5, 0.25, r, true);
    t += beat * 4;
    bar++;
  }
  power(t, 2.4, E - 12 + 12, 0.5);
  kick(buf, t, 1);
  addNoise(buf, t, 0.8, 0.3, r, true);
  fade(buf, 0.05, 1.2);
  normalize(buf, 0.88);
  save('ferro.wav', buf);
}

/* ---------------- Sincronia (cliques em tempos conhecidos) ---------------- */
{
  const dur = 24;
  const buf = track(dur);
  const times: number[] = [];
  for (let k = 0; k < 44; k++) times.push(+(1 + k * 0.5).toFixed(3));
  for (const [k, t] of times.entries()) {
    const start = Math.round(t * SR);
    const amp = k % 4 === 0 ? 0.9 : 0.6;
    for (let i = 0; i < SR * 0.03; i++) {
      const tt = i / SR;
      buf[start + i] += amp * Math.exp(-tt * 180) * (Math.sin(2 * Math.PI * 2000 * tt) * 0.6 + Math.sin(2 * Math.PI * 1200 * tt) * 0.4);
    }
  }
  save('sincronia.wav', buf);
  writeFileSync(join(OUT, 'sincronia.json'), JSON.stringify({ sampleRate: SR, clicks: times }, null, 2));
}

/* ---------------- Silêncio ---------------- */
save('silencio.wav', track(6));

/* ---------------- Fotografias (PNG) ---------------- */
function crcTable() {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
}
const CRC = crcTable();
function crc32(bytes: Uint8Array) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array) {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
function encodePng(w: number, h: number, rgb: Uint8Array) {
  const raw = new Uint8Array((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    raw.set(rgb.subarray(y * w * 3, (y + 1) * w * 3), y * (w * 3 + 1) + 1);
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w);
  dv.setUint32(4, h);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const sig = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const parts = [sig, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', new Uint8Array())];
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

type RGB = [number, number, number];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

function paintImage(name: string, w: number, h: number, fn: (x: number, y: number) => RGB, seed: number) {
  const rng = createRng(seed);
  const rgb = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = fn(x / w, y / h);
      const n = (rng.next() - 0.5) * 8;
      const i = (y * w + x) * 3;
      rgb[i] = Math.max(0, Math.min(255, c[0] + n));
      rgb[i + 1] = Math.max(0, Math.min(255, c[1] + n));
      rgb[i + 2] = Math.max(0, Math.min(255, c[2] + n));
    }
  writeFileSync(join(OUT, name), encodePng(w, h, rgb));
  console.log(`✔ ${name}`);
}

const W = 960;
const H = 600;

paintImage(
  'costa-entardecer.png',
  W,
  H,
  (x, y) => {
    const horizon = 0.56;
    const sun = { x: 0.68, y: 0.47 };
    if (y < horizon) {
      let c = mix([150, 192, 218], [248, 196, 140], smooth(0, horizon, y) ** 1.3);
      const d = Math.hypot((x - sun.x) * 1.6, y - sun.y);
      c = mix(c, [255, 236, 190], Math.max(0, 1 - d / 0.25) ** 2);
      if (d < 0.045) c = [255, 246, 220];
      // nuvens finas
      const cloud = Math.max(0, Math.sin(x * 9 + Math.sin(y * 40) * 0.6) * Math.sin(y * 31 + x * 3)) * smooth(0.1, 0.4, y) * (1 - smooth(0.4, 0.55, y));
      return mix(c, [255, 222, 200], cloud * 0.35);
    }
    const sand = 0.82 + Math.sin(x * 7) * 0.02;
    if (y < sand) {
      const depth = smooth(horizon, sand, y);
      let c = mix([70, 132, 165], [44, 104, 136], depth);
      const wave = Math.sin(y * 260 + Math.sin(x * 18) * 2) * 0.5 + 0.5;
      c = mix(c, [190, 220, 230], wave ** 6 * (0.25 + depth * 0.3));
      const refl = Math.max(0, 1 - Math.abs(x - sun.x) / (0.03 + depth * 0.06));
      c = mix(c, [255, 225, 170], refl * (wave ** 2) * 0.8);
      return c;
    }
    const foam = Math.max(0, 1 - (y - sand) / 0.015);
    return mix(mix([232, 206, 160], [214, 182, 135], smooth(sand, 1, y)), [245, 245, 240], foam * 0.8);
  },
  5,
);

{
  const rng = createRng(77);
  const buildings: { x0: number; x1: number; top: number; lit: number }[] = [];
  let x = 0;
  while (x < 1) {
    const wd = rng.range(0.04, 0.11);
    buildings.push({ x0: x, x1: x + wd, top: rng.range(0.28, 0.72), lit: rng.range(0.1, 0.45) });
    x += wd + rng.range(0, 0.01);
  }
  const windowSeed = createRng(99);
  const litMap = new Map<string, number>();
  paintImage(
    'cidade-noite.png',
    W,
    H,
    (px, py) => {
      let c = mix([8, 12, 30], [30, 38, 70], smooth(0, 0.7, py));
      const moon = Math.hypot((px - 0.18) * 1.6, py - 0.16);
      if (moon < 0.035) c = [226, 230, 240];
      else c = mix(c, [70, 80, 120], Math.max(0, 1 - moon / 0.15) ** 2 * 0.6);
      if (py > 0.9) {
        c = [14, 16, 24];
        const refl = Math.sin(px * 80) > 0.96 ? 1 : 0;
        return mix(c, [240, 190, 100], refl * (1 - (py - 0.9) / 0.1) * 0.6);
      }
      for (const b of buildings) {
        if (px >= b.x0 && px < b.x1 && py >= b.top) {
          let bc: RGB = [10, 11, 18];
          const wx = Math.floor((px - b.x0) * 160);
          const wy = Math.floor((py - b.top) * 110);
          const inCellX = ((px - b.x0) * 160) % 1;
          const inCellY = ((py - b.top) * 110) % 1;
          if (inCellX > 0.3 && inCellX < 0.8 && inCellY > 0.25 && inCellY < 0.8 && py > b.top + 0.02) {
            const key = `${b.x0}:${wx}:${wy}`;
            let v = litMap.get(key);
            if (v === undefined) {
              v = windowSeed.next();
              litMap.set(key, v);
            }
            if (v < b.lit) bc = v < b.lit * 0.15 ? [120, 220, 230] : [245, 198, 110];
          }
          c = bc;
          break;
        }
      }
      return c;
    },
    6,
  );
}

paintImage(
  'nevoeiro-serra.png',
  W,
  H,
  (x, y) => {
    let c: RGB = mix([196, 204, 206], [216, 220, 218], y);
    const layers = [
      { base: 0.42, amp: 0.08, f: 3.1, col: [168, 180, 182] as RGB },
      { base: 0.52, amp: 0.07, f: 4.3, col: [140, 156, 154] as RGB },
      { base: 0.63, amp: 0.06, f: 5.7, col: [112, 130, 124] as RGB },
      { base: 0.76, amp: 0.05, f: 7.9, col: [86, 104, 96] as RGB },
    ];
    for (const [i, l] of layers.entries()) {
      const ridge = l.base - l.amp * (Math.sin(x * l.f + i) * 0.6 + Math.sin(x * l.f * 2.3 + i * 2) * 0.3 + Math.sin(x * l.f * 5.1) * 0.1);
      if (y > ridge) {
        const fog = 1 - smooth(ridge, ridge + 0.18, y) * 0.5;
        c = mix(l.col, [214, 220, 220], fog * 0.45);
      }
    }
    return c;
  },
  7,
);

console.log('Amostras geradas em', OUT);
