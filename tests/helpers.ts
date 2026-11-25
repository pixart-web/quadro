import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { analyzeAudio } from '../src/analysis/audioFeatures';
import { decodeWav } from '../src/export/wav';
import type { AudioAnalysis } from '../src/types';

const cache = new Map<string, AudioAnalysis>();

export function sample(name: string): { sampleRate: number; channels: Float32Array[] } {
  return decodeWav(new Uint8Array(readFileSync(join(import.meta.dirname, '..', 'public', 'samples', name))));
}

export function analyzeSample(name: string): AudioAnalysis {
  let a = cache.get(name);
  if (!a) {
    const { sampleRate, channels } = sample(name);
    a = analyzeAudio(channels, sampleRate);
    cache.set(name, a);
  }
  return a;
}

export function syncClicks(): number[] {
  return JSON.parse(readFileSync(join(import.meta.dirname, '..', 'public', 'samples', 'sincronia.json'), 'utf8')).clicks;
}
