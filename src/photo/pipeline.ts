/** Carregamento local da fotografia (nunca sai do navegador) e análise num Web Worker. */
import { LIMITS } from '../config';
import { CancelledError } from '../analysis/pipeline';
import type { PhotoFeatures } from '../types';

export async function loadImage(url: string, signal: AbortSignal): Promise<HTMLImageElement> {
  const img = new Image();
  try {
    // onload em vez de decode(): decode() pode ficar à espera de renderização em separadores em segundo plano
    await new Promise<void>((resolve, reject) => {
      img.onload = () => (img.naturalWidth > 0 ? resolve() : reject(new Error('vazia')));
      img.onerror = () => reject(new Error('ilegível'));
      signal.addEventListener('abort', () => reject(new CancelledError()));
      img.src = url;
    });
  } catch {
    if (signal.aborted) throw new CancelledError();
    throw new Error('Não foi possível ler a imagem: o ficheiro está danificado ou o formato não é suportado por este navegador.');
  }
  if (signal.aborted) throw new CancelledError();
  return img;
}

let nextId = 1;

export function analyzePhoto(img: HTMLImageElement, signal: AbortSignal): Promise<PhotoFeatures> {
  const side = LIMITS.imageAnalysisSide;
  const scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(8, Math.round(img.naturalWidth * scale));
  const h = Math.max(8, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return Promise.reject(new Error('Canvas 2D indisponível.'));
  ctx.drawImage(img, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h);
  canvas.width = canvas.height = 1;
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new CancelledError());
    const worker = new Worker(new URL('../workers/photoAnalysis.worker.ts', import.meta.url), { type: 'module' });
    const id = nextId++;
    const done = () => {
      worker.terminate();
      signal.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      done();
      reject(new CancelledError());
    };
    signal.addEventListener('abort', onAbort);
    worker.onmessage = (e) => {
      if (e.data.id !== id) return;
      done();
      if (e.data.type === 'result') resolve(e.data.features);
      else reject(new Error(`A análise falhou: ${e.data.message}`));
    };
    worker.onerror = (e) => {
      done();
      reject(new Error(`A análise falhou: ${e.message}`));
    };
    worker.postMessage({ id, data: pixels.data, width: w, height: h }, [pixels.data.buffer]);
  });
}
