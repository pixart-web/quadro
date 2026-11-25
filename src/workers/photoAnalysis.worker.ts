import { analyzeImage } from '../photo/imageFeatures';

self.onmessage = (e: MessageEvent<{ id: number; data: Uint8ClampedArray; width: number; height: number }>) => {
  const { id, data, width, height } = e.data;
  const post = (m: unknown) => (self as unknown as { postMessage(m: unknown): void }).postMessage(m);
  try {
    post({ type: 'result', id, features: analyzeImage(data, width, height) });
  } catch (err) {
    post({ type: 'error', id, message: err instanceof Error ? err.message : String(err) });
  }
};
