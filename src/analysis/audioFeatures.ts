/**
 * Análise local de áudio (funções puras, sem DOM — corre num Web Worker e em testes Node).
 *
 * Extrai: curva de intensidade, brilho espectral, novidade espectral, eventos rítmicos
 * (onsets), andamento com confiança, batidas, croma/tonalidade com confiança, secções e silêncios.
 */
import { ANALYSIS } from '../config';
import { FFT } from '../lib/fft';
import { clamp } from '../lib/rng';
import type { AudioAnalysis, KeyEstimate, Onset, Section, TempoEstimate, TimeRange } from '../types';

export type ProgressFn = (value: number, stage: string) => void;

export function mixToMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0];
  const n = channels[0].length;
  const out = new Float32Array(n);
  const g = 1 / channels.length;
  for (const ch of channels) for (let i = 0; i < n; i++) out[i] += ch[i] * g;
  return out;
}

/** Decimação com média (filtro passa-baixo simples) até perto da taxa alvo. */
export function downsample(x: Float32Array, rate: number, target: number = ANALYSIS.targetRate) {
  const factor = Math.max(1, Math.floor(rate / target));
  if (factor === 1) return { data: x, rate };
  const n = Math.floor(x.length / factor);
  const out = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++) {
    let s = 0;
    for (let k = 0; k < factor; k++) s += x[j++];
    out[i] = s / factor;
  }
  return { data: out, rate: rate / factor };
}

function percentile(values: ArrayLike<number>, p: number): number {
  const arr = Array.from(values).sort((a, b) => a - b);
  if (!arr.length) return 0;
  return arr[Math.min(arr.length - 1, Math.max(0, Math.round((arr.length - 1) * p)))];
}

function movingAverage(x: Float32Array, radius: number): Float32Array {
  const out = new Float32Array(x.length);
  let acc = 0;
  let count = 0;
  for (let i = 0; i < Math.min(radius, x.length); i++) {
    acc += x[i];
    count++;
  }
  for (let i = 0; i < x.length; i++) {
    const add = i + radius;
    const rem = i - radius - 1;
    if (add < x.length) {
      acc += x[add];
      count++;
    }
    if (rem >= 0) {
      acc -= x[rem];
      count--;
    }
    out[i] = acc / count;
  }
  return out;
}

const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function correlation(a: number[], b: number[]): number {
  const n = a.length;
  const ma = a.reduce((s, v) => s + v, 0) / n;
  const mb = b.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
}

export function estimateKey(chroma: number[], tonalness: number): KeyEstimate {
  const scores: { tonic: number; mode: 'maior' | 'menor'; r: number }[] = [];
  for (let t = 0; t < 12; t++) {
    const rotated = chroma.map((_, i) => chroma[(i + t) % 12]);
    scores.push({ tonic: t, mode: 'maior', r: correlation(rotated, MAJOR_PROFILE) });
    scores.push({ tonic: t, mode: 'menor', r: correlation(rotated, MINOR_PROFILE) });
  }
  scores.sort((a, b) => b.r - a.r);
  const best = scores[0];
  const margin = best.r - scores[1].r;
  const confidence = clamp(best.r * 0.9 + margin * 3, 0, 1) * clamp(tonalness * 1.4, 0, 1);
  return { tonic: best.tonic, mode: best.mode, confidence };
}

/** Autocorrelação da envolvente de novidade → período dominante (em frames). */
function tempoFromEnvelope(env: Float32Array, from: number, to: number, hopSec: number) {
  const minLag = Math.max(2, Math.round(60 / 200 / hopSec));
  const maxLag = Math.round(60 / 45 / hopSec);
  const len = to - from;
  if (len < maxLag * 3) return null;
  let mean = 0;
  for (let i = from; i < to; i++) mean += env[i];
  mean /= len;
  let energy = 0;
  for (let i = from; i < to; i++) energy += (env[i] - mean) ** 2;
  if (energy <= 1e-9) return null;
  const acf = new Float32Array(maxLag + 2);
  for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
    let s = 0;
    for (let i = from; i + lag < to; i++) s += (env[i] - mean) * (env[i + lag] - mean);
    acf[lag] = s / energy;
  }
  let bestLag = -1;
  let bestScore = -Infinity;
  let sum = 0;
  let count = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    const bpm = 60 / (lag * hopSec);
    // preferência suave por andamentos moderados (resolve ambiguidade de oitava)
    const w = Math.exp(-0.5 * (Math.log2(bpm / 110) / 0.9) ** 2);
    // reforço quando o dobro do período também está presente
    const harmonic = lag * 2 <= maxLag + 1 ? Math.max(0, acf[Math.min(lag * 2, maxLag + 1)]) * 0.35 : 0;
    const score = (acf[lag] + harmonic) * w;
    sum += acf[lag];
    count++;
    if (score > bestScore && acf[lag] >= acf[lag - 1] && acf[lag] >= acf[lag + 1]) {
      bestScore = score;
      bestLag = lag;
    }
  }
  if (bestLag < 0) return null;
  // interpolação parabólica
  const y0 = acf[bestLag - 1];
  const y1 = acf[bestLag];
  const y2 = acf[bestLag + 1];
  const denom = y0 - 2 * y1 + y2;
  const shift = denom !== 0 ? clamp((0.5 * (y0 - y2)) / denom, -0.5, 0.5) : 0;
  const lag = bestLag + shift;
  const meanAcf = sum / count;
  const confidence = clamp((y1 - meanAcf) * 2.2, 0, 1);
  return { bpm: 60 / (lag * hopSec), lag, confidence };
}

/** Seguimento de batidas por programação dinâmica (Ellis, 2007). */
function trackBeats(env: Float32Array, period: number, hopSec: number, active: Uint8Array): number[] {
  const n = env.length;
  if (n < period * 2) return [];
  const score = new Float32Array(n);
  const back = new Int32Array(n).fill(-1);
  const alpha = 100;
  for (let i = 0; i < n; i++) {
    let best = 0;
    let bestJ = -1;
    const lo = Math.max(0, Math.floor(i - 2 * period));
    const hi = Math.floor(i - period / 2);
    for (let j = lo; j <= hi; j++) {
      const pen = -alpha * Math.log((i - j) / period) ** 2;
      const v = score[j] + pen;
      if (v > best || bestJ < 0) {
        best = v;
        bestJ = j;
      }
    }
    score[i] = env[i] + (bestJ >= 0 ? Math.max(0, best) : 0);
    back[i] = best > 0 ? bestJ : -1;
  }
  let end = n - 1;
  let bestEnd = -Infinity;
  for (let i = Math.max(0, n - Math.ceil(period)); i < n; i++) {
    if (score[i] > bestEnd) {
      bestEnd = score[i];
      end = i;
    }
  }
  const beats: number[] = [];
  for (let i = end; i >= 0; i = back[i]) {
    if (active[i]) beats.push(i);
    if (back[i] < 0) break;
  }
  beats.reverse();
  return beats.map((i) => i * hopSec);
}

/**
 * Análise completa. `channels` pode já estar em mono.
 * Lança erro se `isCancelled()` devolver true durante o processamento.
 */
export function analyzeAudio(
  channels: Float32Array[],
  sampleRate: number,
  onProgress: ProgressFn = () => {},
): AudioAnalysis {
  const duration = channels[0].length / sampleRate;
  onProgress(0.02, 'A preparar o sinal');
  const { data, rate } = downsample(mixToMono(channels), sampleRate);
  const N = ANALYSIS.frameSize;
  const hop = ANALYSIS.hopSize;
  const hopSec = hop / rate;
  const nFrames = Math.max(1, Math.floor(Math.max(0, data.length - N) / hop) + 1);
  const fft = new FFT(N);
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
  const half = N / 2;
  const frame = new Float32Array(N);
  const mag = new Float32Array(half + 1);
  const prevLog = new Float32Array(half + 1);
  const curLog = new Float32Array(half + 1);
  const rms = new Float32Array(nFrames);
  const centroid = new Float32Array(nFrames);
  const flux = new Float32Array(nFrames);
  const flatness = new Float32Array(nFrames);
  const chroma = new Float32Array(nFrames * 12);


  for (let fi = 0; fi < nFrames; fi++) {
    const off = fi * hop;
    let e = 0;
    for (let i = 0; i < N; i++) {
      const s = off + i < data.length ? data[off + i] : 0;
      e += s * s;
      frame[i] = s * win[i];
    }
    rms[fi] = Math.sqrt(e / N);
    fft.magnitude(frame, mag);
    let num = 0;
    let den = 0;
    let fl = 0;
    let logSum = 0;
    let linSum = 0;
    let curSum = 0;
    for (let k = 1; k <= half; k++) {
      const m = mag[k];
      num += k * m;
      den += m;
      const lg = Math.log1p(100 * m);
      curLog[k] = lg;
      curSum += lg;
      // fluxo com filtro máximo em frequência (suprime vibrato e glissandos lentos)
      const ref = Math.max(prevLog[k - 1] ?? 0, prevLog[k], k < half ? prevLog[k + 1] : 0, k > 1 ? prevLog[k - 2] : 0, k < half - 1 ? prevLog[k + 2] : 0);
      const d = lg - ref;
      if (d > 0) fl += d;
      logSum += Math.log(m + 1e-9);
      linSum += m + 1e-9;
    }
    prevLog.set(curLog);
    centroid[fi] = den > 0 ? (num / den) * (rate / N) : 0;
    // fluxo relativo: fração do espectro (log) que subiu — ataques reais sobem em banda larga,
    // batimentos lentos entre parciais de um pad afetam poucos bins
    flux[fi] = fl / (curSum + 1);
    flatness[fi] = Math.exp(logSum / half) / (linSum / half);
    if (fi % 400 === 0) onProgress(0.05 + 0.55 * (fi / nFrames), 'A medir intensidade e espectro');
  }

  /* ---------- croma (FFT longa: ≈5–8 Hz por bin, resolve meios-tons nos graves) ---------- */
  const NC = 4096;
  const hopC = 2048;
  const fftC = new FFT(NC);
  const winC = new Float32Array(NC);
  for (let i = 0; i < NC; i++) winC[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (NC - 1));
  const binPc = new Int8Array(NC / 2 + 1).fill(-1);
  for (let k = 1; k <= NC / 2; k++) {
    const f = (k * rate) / NC;
    if (f >= 100 && f <= 5000) binPc[k] = (((Math.round(12 * Math.log2(f / 440)) + 69) % 12) + 12) % 12;
  }
  const frameC = new Float32Array(NC);
  const magC = new Float32Array(NC / 2 + 1);
  const nC = Math.max(1, Math.floor(Math.max(0, data.length - NC) / hopC) + 1);
  for (let j = 0; j < nC; j++) {
    const off = j * hopC;
    for (let i = 0; i < NC; i++) frameC[i] = (off + i < data.length ? data[off + i] : 0) * winC[i];
    fftC.magnitude(frameC, magC);
    const row = new Float32Array(12);
    // apenas picos espectrais, para limitar a fuga entre bins vizinhos
    for (let k = 2; k < NC / 2; k++) {
      const pc = binPc[k];
      const m = magC[k];
      if (pc >= 0 && m >= magC[k - 1] && m >= magC[k + 1]) row[pc] += m * m;
    }
    // copia para as frames de análise cobertas por esta janela
    const from = Math.floor((off + NC / 2 - hopC / 2) / hop);
    const to = j === nC - 1 ? nFrames : Math.floor((off + NC / 2 + hopC / 2) / hop);
    for (let fi = Math.max(0, j === 0 ? 0 : from); fi < Math.min(nFrames, to); fi++) chroma.set(row, fi * 12);
    if (j % 50 === 0) onProgress(0.6 + 0.05 * (j / nC), 'A medir conteúdo tonal');
  }

  /* ---------- intensidade e silêncio ---------- */
  onProgress(0.62, 'A detetar silêncios');
  const db = new Float32Array(nFrames);
  for (let i = 0; i < nFrames; i++) db[i] = 20 * Math.log10(rms[i] + 1e-9);
  const peakDb = percentile(db, 0.99);
  const silenceDb = Math.max(-55, peakDb - 48);
  const active = new Uint8Array(nFrames);
  let activeCount = 0;
  for (let i = 0; i < nFrames; i++) {
    active[i] = db[i] > silenceDb ? 1 : 0;
    activeCount += active[i];
  }
  const isSilent = peakDb < -55 || activeCount / nFrames < 0.03;
  const rawIntensity = new Float32Array(nFrames);
  for (let i = 0; i < nFrames; i++) {
    rawIntensity[i] = isSilent ? 0 : clamp((db[i] - (peakDb - 45)) / 45, 0, 1);
  }
  const intensity = movingAverage(rawIntensity, Math.max(1, Math.round(0.08 / hopSec)));
  const silences: TimeRange[] = [];
  const minSil = Math.round(0.5 / hopSec);
  for (let i = 0; i < nFrames; ) {
    if (!active[i]) {
      let j = i;
      while (j < nFrames && !active[j]) j++;
      if (j - i >= minSil || i === 0 || j === nFrames) {
        silences.push({ start: i * hopSec, end: Math.min(duration, j * hopSec + N / rate / 2) });
      }
      i = j;
    } else i++;
  }
  let firstActive = active.indexOf(1);
  let lastActive = active.lastIndexOf(1);
  if (firstActive < 0) firstActive = 0;
  if (lastActive < 0) lastActive = nFrames - 1;
  const firstSoundTime = isSilent ? 0 : firstActive * hopSec;
  const lastSoundTime = isSilent ? duration : Math.min(duration, (lastActive * hop + N) / rate);

  /* ---------- brilho ---------- */
  const brightness = new Float32Array(nFrames);
  for (let i = 0; i < nFrames; i++) brightness[i] = active[i] ? clamp(centroid[i] / 4000, 0, 1) : 0;

  /* ---------- novidade e onsets ---------- */
  onProgress(0.68, 'A procurar eventos rítmicos');
  for (let i = 0; i < nFrames; i++) if (!active[i]) flux[i] = 0;
  // escala absoluta e comprimida: a mesma subida espectral vale o mesmo em qualquer faixa
  const FLUX_REF = 0.02;
  const scale = Math.log1p(0.5 / FLUX_REF);
  const novelty = new Float32Array(nFrames);
  for (let i = 0; i < nFrames; i++) novelty[i] = clamp(Math.log1p(flux[i] / FLUX_REF) / scale, 0, 2);
  const localMean = movingAverage(novelty, Math.max(2, Math.round(0.3 / hopSec)));
  const onsets: Onset[] = [];
  const minGap = Math.round(0.07 / hopSec);
  let last = -minGap;
  for (let i = 1; i < nFrames - 1; i++) {
    const v = novelty[i];
    if (!active[i]) continue;
    if (v < localMean[i] * 1.3 + 0.3) continue;
    let isPeak = true;
    for (let k = Math.max(0, i - 3); k <= Math.min(nFrames - 1, i + 3); k++) {
      if (novelty[k] > v || (novelty[k] === v && k < i)) {
        isPeak = false;
        break;
      }
    }
    if (!isPeak || i - last < minGap) continue;
    last = i;
    onsets.push({ time: refineOnset(data, rate, i * hop, N), strength: clamp(v / 1.4, 0, 1) });
  }

  /* ---------- andamento e batidas ---------- */
  onProgress(0.78, 'A estimar o andamento');
  const global = isSilent ? null : tempoFromEnvelope(novelty, 0, nFrames, hopSec);
  const onsetRate = onsets.length / Math.max(1, lastSoundTime - firstSoundTime);
  const enoughOnsets = onsets.length >= 8 && onsetRate > 0.6;
  const globalConf = global && enoughOnsets ? global.confidence : 0;
  const local: TempoEstimate['local'] = [];
  const win12 = Math.round(12 / hopSec);
  const step6 = Math.round(6 / hopSec);
  if (globalConf > 0) {
    for (let s = 0; s + win12 <= nFrames; s += step6) {
      const r = tempoFromEnvelope(novelty, s, s + win12, hopSec);
      if (r && r.confidence > 0.3) local.push({ start: s * hopSec, end: (s + win12) * hopSec, bpm: r.bpm, confidence: r.confidence });
    }
  }
  const tempoBpm = global && globalConf >= 0.3 ? global.bpm : null;
  const changes =
    tempoBpm !== null &&
    local.some((l) => {
      const ratio = l.bpm / tempoBpm;
      const octave = Math.abs(ratio - 2) < 0.08 || Math.abs(ratio - 0.5) < 0.04;
      return !octave && Math.abs(ratio - 1) > 0.06;
    });
  const tempo: TempoEstimate = { bpm: tempoBpm, confidence: globalConf, local, changes };
  const beats = tempoBpm !== null && global ? trackBeats(novelty, global.lag, hopSec, active) : [];

  /* ---------- croma, tonalidade ---------- */
  onProgress(0.86, 'A medir conteúdo tonal');
  const totalChroma = new Array(12).fill(0);
  let flatAcc = 0;
  let flatW = 0;
  for (let i = 0; i < nFrames; i++) {
    if (!active[i]) continue;
    let s = 0;
    for (let k = 0; k < 12; k++) s += chroma[i * 12 + k];
    if (s <= 0) continue;
    const w = rms[i];
    for (let k = 0; k < 12; k++) totalChroma[k] += (chroma[i * 12 + k] / s) * w;
    flatAcc += flatness[i] * w;
    flatW += w;
  }
  const meanFlat = flatW > 0 ? flatAcc / flatW : 1;
  const chromaPeak = Math.max(...totalChroma) || 1;
  const normChroma = totalChroma.map((v) => v / chromaPeak);
  const chromaContrast = 1 - normChroma.reduce((s, v) => s + v, 0) / 12;
  const tonalness = isSilent ? 0 : clamp((1 - meanFlat * 2.2) * 0.6 + chromaContrast * 0.8, 0, 1);
  const key = estimateKey(normChroma, tonalness);

  /* ---------- secções ---------- */
  onProgress(0.92, 'A procurar mudanças de secção');
  const sections = findSections({ intensity, brightness, chroma, active, hopSec, nFrames, duration, flatness });

  let intSum = 0;
  let brSum = 0;
  let cnt = 0;
  for (let i = 0; i < nFrames; i++) {
    if (!active[i]) continue;
    intSum += intensity[i];
    brSum += brightness[i];
    cnt++;
  }
  const meanIntensity = cnt ? intSum / cnt : 0;
  let varAcc = 0;
  for (let i = 0; i < nFrames; i++) if (active[i]) varAcc += (intensity[i] - meanIntensity) ** 2;

  onProgress(1, 'Análise concluída');
  return {
    duration,
    hopSeconds: hopSec,
    intensity,
    brightness,
    novelty,
    onsets,
    beats,
    tempo,
    key,
    tonalness,
    sections,
    silences,
    isSilent,
    lastSoundTime,
    firstSoundTime,
    stats: {
      meanIntensity,
      meanBrightness: cnt ? brSum / cnt : 0,
      onsetRate,
      dynamicRange: cnt ? Math.sqrt(varAcc / cnt) : 0,
      flatness: isSilent ? 0 : meanFlat,
    },
  };
}

/** Afina o instante do onset no domínio do tempo (subida de energia em blocos de 64 amostras). */
function refineOnset(data: Float32Array, rate: number, frameStart: number, N: number): number {
  const block = 64;
  const from = Math.max(0, frameStart - N / 2);
  const to = Math.min(data.length, frameStart + N + N / 2);
  const energies: number[] = [];
  for (let s = from; s + block <= to; s += block) {
    let e = 0;
    for (let i = s; i < s + block; i++) e += data[i] * data[i];
    energies.push(e);
  }
  if (!energies.length) return (frameStart + N / 2) / rate;
  // maior subida relativa de energia entre blocos consecutivos
  let best = 0;
  let bestIdx = 0;
  for (let i = 1; i < energies.length; i++) {
    const rise = energies[i] - energies[i - 1] * 1.5;
    if (rise > best) {
      best = rise;
      bestIdx = i;
    }
  }
  if (best <= 0) return (frameStart + N / 2) / rate;
  return (from + bestIdx * block) / rate;
}

interface SectionInput {
  intensity: Float32Array;
  brightness: Float32Array;
  chroma: Float32Array;
  flatness: Float32Array;
  active: Uint8Array;
  hopSec: number;
  nFrames: number;
  duration: number;
}

function findSections(inp: SectionInput): Section[] {
  const { intensity, brightness, chroma, active, hopSec, nFrames, duration } = inp;
  const blockFrames = Math.max(1, Math.round(1 / hopSec));
  const nBlocks = Math.max(1, Math.ceil(nFrames / blockFrames));
  const feats: number[][] = [];
  for (let b = 0; b < nBlocks; b++) {
    const v = new Array(14).fill(0);
    let c = 0;
    for (let i = b * blockFrames; i < Math.min(nFrames, (b + 1) * blockFrames); i++) {
      v[0] += intensity[i] * 2;
      v[1] += brightness[i] * 2;
      if (active[i]) {
        let s = 0;
        for (let k = 0; k < 12; k++) s += chroma[i * 12 + k];
        if (s > 0) for (let k = 0; k < 12; k++) v[2 + k] += chroma[i * 12 + k] / s;
      }
      c++;
    }
    feats.push(v.map((x) => x / Math.max(1, c)));
  }
  const cos = (a: number[], b: number[]) => {
    let d = 0;
    let na = 0;
    let nb = 0;
    for (let i = 0; i < a.length; i++) {
      d += a[i] * b[i];
      na += a[i] * a[i];
      nb += b[i] * b[i];
    }
    return na > 0 && nb > 0 ? d / Math.sqrt(na * nb) : 1;
  };
  const K = 5;
  const novelty = new Array(nBlocks).fill(0);
  for (let i = K; i < nBlocks - K; i++) {
    // kernel em xadrez: semelhança dentro de cada lado menos semelhança entre lados
    let withinL = 0;
    let withinR = 0;
    let across = 0;
    for (let a = 0; a < K; a++)
      for (let b = 0; b < K; b++) {
        withinL += cos(feats[i - K + a], feats[i - K + b]);
        withinR += cos(feats[i + a], feats[i + b]);
        across += cos(feats[i - K + a], feats[i + b]);
      }
    const kk = K * K;
    // diferença de nível de energia também conta como mudança de secção
    const ea = feats.slice(i - K, i).reduce((s, f) => s + f[0], 0) / K;
    const eb = feats.slice(i, i + K).reduce((s, f) => s + f[0], 0) / K;
    novelty[i] = Math.max(0, (withinL + withinR) / (2 * kk) - across / kk) + Math.abs(ea - eb) * 0.6;
  }
  const mean = novelty.reduce((s, v) => s + v, 0) / nBlocks;
  const std = Math.sqrt(novelty.reduce((s, v) => s + (v - mean) ** 2, 0) / nBlocks) || 1e-6;
  const minLen = 7;
  const boundaries: { block: number; conf: number }[] = [];
  const candidates = novelty
    .map((v, i) => ({ v, i }))
    .filter(({ v, i }) => i > 0 && v > mean + std * 0.9 && v >= novelty[i - 1] && v >= (novelty[i + 1] ?? 0))
    .sort((a, b) => b.v - a.v);
  const maxSections = Math.max(1, Math.floor(duration / 9));
  for (const c of candidates) {
    if (boundaries.length >= maxSections - 1) break;
    if (c.i < minLen || nBlocks - c.i < minLen) continue;
    if (boundaries.some((b) => Math.abs(b.block - c.i) < minLen)) continue;
    boundaries.push({ block: c.i, conf: clamp((c.v - mean) / (3 * std), 0, 1) });
  }
  boundaries.sort((a, b) => a.block - b.block);
  const edges = [{ block: 0, conf: 1 }, ...boundaries];
  return edges.map((e, idx) => {
    const startB = e.block;
    const endB = idx + 1 < edges.length ? edges[idx + 1].block : nBlocks;
    const start = (startB * blockFrames) * hopSec;
    const end = idx + 1 < edges.length ? (endB * blockFrames) * hopSec : duration;
    let energy = 0;
    let bright = 0;
    const chr = new Array(12).fill(0);
    let c = 0;
    for (let b = startB; b < endB; b++) {
      energy += feats[b][0] / 2;
      bright += feats[b][1] / 2;
      for (let k = 0; k < 12; k++) chr[k] += feats[b][2 + k];
      c++;
    }
    const peak = Math.max(...chr) || 1;
    const normalized = chr.map((v) => v / peak);
    return {
      start,
      end,
      energy: c ? energy / c : 0,
      brightness: c ? bright / c : 0,
      chroma: normalized,
      dominantPc: normalized.indexOf(Math.max(...normalized)),
      boundaryConfidence: e.conf,
    };
  });
}
