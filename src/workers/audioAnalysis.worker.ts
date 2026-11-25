import { analyzeAudio } from '../analysis/audioFeatures';

interface Request {
  type: 'analyze';
  id: number;
  samples: Float32Array;
  sampleRate: number;
}

const post = (msg: unknown, transfer: Transferable[] = []) =>
  (self as unknown as { postMessage(m: unknown, t: Transferable[]): void }).postMessage(msg, transfer);

self.onmessage = (e: MessageEvent<Request>) => {
  const { id, samples, sampleRate } = e.data;
  try {
    const analysis = analyzeAudio([samples], sampleRate, (value, stage) => post({ type: 'progress', id, value, stage }));
    post({ type: 'result', id, analysis }, [analysis.intensity.buffer, analysis.brightness.buffer, analysis.novelty.buffer]);
  } catch (err) {
    post({ type: 'error', id, message: err instanceof Error ? err.message : String(err) });
  }
};
