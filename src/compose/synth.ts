/**
 * Síntese do plano de notas com Web Audio (OfflineAudioContext): timbres gerados no código,
 * reverberação por resposta a impulso sintetizada. Nenhuma gravação é reutilizada.
 */
import { MUSIC } from '../config';
import { createRng } from '../lib/rng';
import type { MusicParams, MusicPlan, Note } from '../types';

const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);

/**
 * Reverberação de rede de atrasos com realimentação (estilo Schroeder): muito mais leve do que
 * uma convolução longa e determinística. Cada canal tem quatro filtros em pente com amortecimento.
 */
function feedbackReverb(ctx: BaseAudioContext, input: AudioNode, output: AudioNode, size: number) {
  const merger = ctx.createChannelMerger(2);
  const delays = [
    [0.0297, 0.0371, 0.0411, 0.0437],
    [0.0311, 0.0353, 0.0429, 0.0449],
  ];
  delays.forEach((set, ch) => {
    const sum = ctx.createGain();
    sum.gain.value = 0.22;
    for (const d of set) {
      const delay = ctx.createDelay(0.1);
      delay.delayTime.value = d * (1 + size * 0.6);
      const damp = ctx.createBiquadFilter();
      damp.type = 'lowpass';
      damp.frequency.value = 3200;
      // sem ressonância (o Q do passa-baixo Web Audio é em dB; o valor por omissão cria um pico)
      damp.Q.value = -3;
      const fb = ctx.createGain();
      fb.gain.value = 0.68 + size * 0.14;
      input.connect(delay);
      delay.connect(damp).connect(fb).connect(delay);
      damp.connect(sum);
    }
    sum.connect(merger, 0, ch);
  });
  merger.connect(output);
}

function noiseBuffer(ctx: BaseAudioContext, seconds: number, seed: number) {
  const rng = createRng(seed);
  const buf = ctx.createBuffer(1, Math.floor(seconds * ctx.sampleRate), ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = rng.next() * 2 - 1;
  return buf;
}

function voice(ctx: BaseAudioContext, n: Note, out: AudioNode, noise: AudioBuffer) {
  const f = hz(n.midi);
  const t = n.t;
  const env = ctx.createGain();
  env.gain.value = 0;
  env.connect(out);
  const osc = (type: OscillatorType, freq: number, detune = 0, gain = 1) => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.detune.value = detune;
    const g = ctx.createGain();
    g.gain.value = gain;
    o.connect(g);
    return { o, g };
  };
  const lowpass = (freq: number, q = 0.7) => {
    const l = ctx.createBiquadFilter();
    l.type = 'lowpass';
    l.frequency.value = freq;
    l.Q.value = q;
    return l;
  };
  switch (n.voice) {
    case 'pluck': {
      const end = t + Math.max(n.dur, 0.35) + 0.9;
      const lp = lowpass(900 + n.vel * 4200);
      lp.frequency.setValueAtTime(900 + n.vel * 4200, t);
      lp.frequency.setTargetAtTime(500, t + 0.02, 0.35);
      const a = osc('triangle', f);
      const b = osc('sine', f * 2, 3, 0.25);
      a.g.connect(lp);
      b.g.connect(lp);
      lp.connect(env);
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(n.vel * 0.5, t + 0.006);
      env.gain.setTargetAtTime(0, t + 0.01, Math.max(0.25, n.dur * 0.6));
      for (const x of [a, b]) {
        x.o.start(t);
        x.o.stop(end);
      }
      break;
    }
    case 'bell': {
      const end = t + 3;
      const car = osc('sine', f);
      const mod = ctx.createOscillator();
      mod.frequency.value = f * 3.5;
      const mg = ctx.createGain();
      mg.gain.setValueAtTime(f * 2.2 * n.vel, t);
      mg.gain.setTargetAtTime(f * 0.1, t, 0.6);
      mod.connect(mg).connect(car.o.frequency);
      car.g.connect(env);
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(n.vel * 0.22, t + 0.004);
      env.gain.setTargetAtTime(0, t + 0.01, 0.8);
      car.o.start(t);
      mod.start(t);
      car.o.stop(end);
      mod.stop(end);
      break;
    }
    case 'warmPad':
    case 'glassPad': {
      const warm = n.voice === 'warmPad';
      const rel = warm ? 1.1 : 1.5;
      const end = t + n.dur + rel * 3;
      const lp = lowpass(warm ? 950 : 2600, 0.5);
      const parts = warm ? [osc('sawtooth', f, -7, 0.5), osc('sawtooth', f, 7, 0.5)] : [osc('triangle', f, -4, 0.6), osc('sine', f * 2, 4, 0.25)];
      for (const x of parts) x.g.connect(lp);
      lp.connect(env);
      const level = n.vel * (warm ? 0.09 : 0.12);
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(level, t + (warm ? 0.6 : 0.8));
      env.gain.setValueAtTime(level, t + n.dur);
      env.gain.setTargetAtTime(0, t + n.dur, rel / 3);
      for (const x of parts) {
        x.o.start(t);
        x.o.stop(end);
      }
      break;
    }
    case 'bass': {
      const end = t + n.dur + 0.6;
      const lp = lowpass(480);
      const a = osc('sine', f);
      const b = osc('triangle', f, 0, 0.3);
      a.g.connect(lp);
      b.g.connect(lp);
      lp.connect(env);
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(n.vel * 0.42, t + 0.012);
      env.gain.setTargetAtTime(n.vel * 0.26, t + 0.02, 0.2);
      env.gain.setValueAtTime(n.vel * 0.26, t + n.dur);
      env.gain.setTargetAtTime(0, t + n.dur, 0.1);
      a.o.start(t);
      b.o.start(t);
      a.o.stop(end);
      b.o.stop(end);
      break;
    }
    case 'arp': {
      const end = t + 0.6;
      const lp = lowpass(2200);
      const a = osc('square', f, 0, 0.35);
      a.g.connect(lp);
      lp.connect(env);
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(n.vel * 0.13, t + 0.005);
      env.gain.setTargetAtTime(0, t + 0.01, 0.09);
      a.o.start(t);
      a.o.stop(end);
      break;
    }
    case 'drone': {
      const end = t + n.dur + 2.5;
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = f * 2;
      bp.Q.value = 14;
      src.connect(bp).connect(env);
      const beat = osc('sine', f * 1.007, 0, 0.12);
      beat.g.connect(env);
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(n.vel * 0.55, t + 2);
      env.gain.setValueAtTime(n.vel * 0.55, t + n.dur);
      env.gain.setTargetAtTime(0, t + n.dur, 0.7);
      src.start(t);
      src.stop(end);
      beat.o.start(t);
      beat.o.stop(end);
      break;
    }
  }
}

export async function renderPiece(plan: MusicPlan, params: MusicParams, signal?: AbortSignal): Promise<AudioBuffer> {
  if (typeof OfflineAudioContext === 'undefined') throw new Error('This browser does not support offline synthesis (OfflineAudioContext).');
  const sr = MUSIC.sampleRate;
  const ctx = new OfflineAudioContext(2, Math.ceil(plan.duration * sr), sr);
  const master = ctx.createGain();
  master.gain.value = 0.85;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 3;
  comp.attack.value = 0.01;
  comp.release.value = 0.25;
  const bus = ctx.createGain();
  const wet = ctx.createGain();
  wet.gain.value = params.reverb;
  bus.connect(comp);
  bus.connect(wet);
  feedbackReverb(ctx, wet, comp, params.reverb);
  comp.connect(master).connect(ctx.destination);
  const noise = noiseBuffer(ctx, 2, plan.seed);
  // um barramento com posição estéreo fixa por voz (em vez de um panorâmico por nota)
  const PANS: Record<string, number> = { pluck: 0.1, bell: -0.3, warmPad: -0.15, glassPad: 0.15, bass: 0, arp: 0.35, drone: -0.1 };
  const buses = new Map<string, AudioNode>();
  const busFor = (v: string) => {
    let node = buses.get(v);
    if (!node) {
      const p = ctx.createStereoPanner();
      p.pan.value = PANS[v] ?? 0;
      p.connect(bus);
      node = p;
      buses.set(v, node);
    }
    return node;
  };
  for (const n of plan.notes) voice(ctx, n, busFor(n.voice), noise);
  // fade final suave
  master.gain.setValueAtTime(0.85, Math.max(0, plan.duration - 1.2));
  master.gain.linearRampToValueAtTime(0, plan.duration);
  if (signal?.aborted) throw new DOMException('cancelado', 'AbortError');
  const out = await ctx.startRendering();
  // apenas limitação de pico (sem normalizar: preserva as diferenças de dinâmica entre fotografias)
  let peak = 0;
  for (let c = 0; c < out.numberOfChannels; c++) {
    const d = out.getChannelData(c);
    for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
  }
  if (peak > 0.97) {
    const g = 0.97 / peak;
    for (let c = 0; c < out.numberOfChannels; c++) {
      const d = out.getChannelData(c);
      for (let i = 0; i < d.length; i++) d[i] *= g;
    }
  }
  return out;
}
