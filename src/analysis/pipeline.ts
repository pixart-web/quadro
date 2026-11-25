/**
 * Orquestração no navegador: descodificação (thread principal, exigida pela Web Audio API)
 * e análise pesada num Web Worker, com cancelamento real (o worker é terminado).
 */
import type { AudioAnalysis } from '../types';
import { getAudioContext } from '../audio/player';
import { validateAudioDuration } from './validate';

export class CancelledError extends Error {
  constructor() {
    super('Operação cancelada');
    this.name = 'CancelledError';
  }
}

export async function decodeAudio(data: ArrayBuffer, signal: AbortSignal): Promise<AudioBuffer> {
  const ctx = getAudioContext();
  let buffer: AudioBuffer;
  try {
    buffer = await ctx.decodeAudioData(data);
  } catch (err) {
    if (signal.aborted) throw new CancelledError();
    if (err instanceof RangeError) throw new Error('Memória insuficiente para descodificar esta faixa.');
    throw new Error('Não foi possível ler o áudio: o ficheiro está danificado ou usa uma codificação que este navegador não suporta.');
  }
  if (signal.aborted) throw new CancelledError();
  const durErr = validateAudioDuration(buffer.duration);
  if (durErr) throw new Error(durErr);
  return buffer;
}

/** Mistura para mono (operação linear, leve) para transferir uma única cópia ao worker. */
function monoCopy(buffer: AudioBuffer): Float32Array {
  const out = new Float32Array(buffer.length);
  const g = 1 / buffer.numberOfChannels;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const ch = buffer.getChannelData(c);
    for (let i = 0; i < ch.length; i++) out[i] += ch[i] * g;
  }
  return out;
}

let nextId = 1;

export function analyzeInWorker(
  buffer: AudioBuffer,
  onProgress: (value: number, stage: string) => void,
  signal: AbortSignal,
): Promise<AudioAnalysis> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new CancelledError());
    let worker: Worker;
    try {
      worker = new Worker(new URL('../workers/audioAnalysis.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      return reject(new Error('Este navegador não permite Web Workers; a análise não pode correr.'));
    }
    const id = nextId++;
    const cleanup = () => {
      worker.terminate();
      signal.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      cleanup();
      reject(new CancelledError());
    };
    signal.addEventListener('abort', onAbort);
    worker.onmessage = (e: MessageEvent) => {
      const msg = e.data;
      if (msg.id !== id || signal.aborted) return;
      if (msg.type === 'progress') onProgress(msg.value, msg.stage);
      else if (msg.type === 'result') {
        cleanup();
        resolve(msg.analysis as AudioAnalysis);
      } else if (msg.type === 'error') {
        cleanup();
        reject(new Error(`A análise falhou: ${msg.message}`));
      }
    };
    worker.onerror = (e) => {
      cleanup();
      reject(new Error(`A análise falhou: ${e.message || 'erro no worker'}`));
    };
    let samples: Float32Array;
    try {
      samples = monoCopy(buffer);
    } catch {
      cleanup();
      return reject(new Error('Memória insuficiente para preparar a análise.'));
    }
    worker.postMessage({ type: 'analyze', id, samples, sampleRate: buffer.sampleRate }, [samples.buffer]);
  });
}
