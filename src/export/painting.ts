/**
 * Exportação do quadro: PNG do estado final e vídeo da evolução com a faixa original.
 * Ambos são gerados a partir da cronologia completa, independentemente da posição do leitor.
 */
import {
  AudioBufferSource,
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  WebMOutputFormat,
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
  type AudioCodec,
  type VideoCodec,
} from 'mediabunny';
import { PAINT } from '../config';
import { PaintingRenderer } from '../painting/painter';
import { HandRig } from '../painting/hand3d';
import type { PaintingPlan } from '../types';
import { CancelledError } from '../analysis/pipeline';

export async function exportPng(plan: PaintingPlan): Promise<Blob> {
  const w = Math.round(PAINT.baseWidth * PAINT.pngScale);
  const h = Math.round(PAINT.baseHeight * PAINT.pngScale);
  const renderer = new PaintingRenderer(plan, w, h);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Canvas 2D indisponível.');
  renderer.renderAt(ctx, plan.duration + 1);
  renderer.dispose();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
  canvas.width = canvas.height = 1;
  if (!blob) throw new Error('O navegador não conseguiu gerar o PNG.');
  return blob;
}

export interface VideoSupport {
  supported: boolean;
  container: 'webm' | 'mp4' | null;
  videoCodec: VideoCodec | null;
  audioCodec: AudioCodec | null;
  label: string;
  reason?: string;
}

let supportCache: Promise<VideoSupport> | null = null;

/** Verifica no runtime que formatos de vídeo é possível codificar (WebCodecs). */
export function detectVideoSupport(): Promise<VideoSupport> {
  if (supportCache) return supportCache;
  supportCache = (async (): Promise<VideoSupport> => {
    const none = (reason: string): VideoSupport => ({ supported: false, container: null, videoCodec: null, audioCodec: null, label: 'indisponível', reason });
    if (typeof VideoEncoder === 'undefined' || typeof AudioEncoder === 'undefined') {
      return none('Este navegador não disponibiliza WebCodecs (VideoEncoder/AudioEncoder), necessários para gerar o vídeo localmente.');
    }
    const size = { width: PAINT.videoWidth, height: PAINT.videoHeight, frameRate: PAINT.videoFps };
    try {
      const v = await getFirstEncodableVideoCodec(['vp9', 'vp8'], size);
      const a = await getFirstEncodableAudioCodec(['opus'], { numberOfChannels: 2, sampleRate: 48000 });
      if (v && a) return { supported: true, container: 'webm', videoCodec: v, audioCodec: a, label: `WebM (${v.toUpperCase()} + Opus)` };
      const v2 = await getFirstEncodableVideoCodec(['avc'], size);
      const a2 = await getFirstEncodableAudioCodec(['aac'], { numberOfChannels: 2, sampleRate: 48000 });
      if (v2 && a2) return { supported: true, container: 'mp4', videoCodec: v2, audioCodec: a2, label: 'MP4 (H.264 + AAC)' };
      return none('Nenhuma combinação de codificadores de vídeo e áudio está disponível neste navegador.');
    } catch (err) {
      return none(`Falha ao verificar codificadores: ${err instanceof Error ? err.message : String(err)}`);
    }
  })();
  return supportCache;
}

/** Reamostra para 48 kHz estéreo (requisito do Opus) com OfflineAudioContext. */
async function toEncoderAudio(buffer: AudioBuffer): Promise<AudioBuffer> {
  if (buffer.sampleRate === 48000 && buffer.numberOfChannels === 2) return buffer;
  const ctx = new OfflineAudioContext(2, Math.ceil(buffer.duration * 48000), 48000);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(ctx.destination);
  src.start();
  return ctx.startRendering();
}

export interface VideoResult {
  blob: Blob;
  extension: 'webm' | 'mp4';
  label: string;
  duration: number;
}

export async function exportVideo(
  plan: PaintingPlan,
  audio: AudioBuffer,
  onProgress: (p: number) => void,
  signal: AbortSignal,
): Promise<VideoResult> {
  const support = await detectVideoSupport();
  if (!support.supported || !support.container || !support.videoCodec || !support.audioCodec) {
    throw new Error(support.reason ?? 'Exportação de vídeo indisponível.');
  }
  const w = PAINT.videoWidth;
  const h = PAINT.videoHeight;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Canvas 2D indisponível.');
  const renderer = new PaintingRenderer(plan, w, h);
  // mão 3D no vídeo (se WebGL estiver disponível)
  const rig = plan.gesture === 'maos' ? await HandRig.create(w, h).catch(() => null) : null;
  renderer.setHand(rig);
  const target = new BufferTarget();
  const output = new Output({
    format: support.container === 'webm' ? new WebMOutputFormat() : new Mp4OutputFormat({ fastStart: 'in-memory' }),
    target,
  });
  const videoSource = new CanvasSource(canvas, { codec: support.videoCodec, bitrate: QUALITY_HIGH, keyFrameInterval: 2 });
  const audioSource = new AudioBufferSource({ codec: support.audioCodec, bitrate: QUALITY_HIGH });
  output.addVideoTrack(videoSource, { frameRate: PAINT.videoFps });
  output.addAudioTrack(audioSource);
  const cleanup = () => {
    rig?.dispose();
    renderer.dispose();
    canvas.width = canvas.height = 1;
  };
  try {
    await output.start();
    const encAudio = await toEncoderAudio(audio);
    if (signal.aborted) throw new CancelledError();
    await audioSource.add(encAudio);
    audioSource.close();
    const fps = PAINT.videoFps;
    // cobre a faixa inteira e, se preciso, mais ~1,7 s para a mão sair e o último fotograma ficar igual ao PNG
    const duration = plan.gesture === 'maos' ? Math.max(audio.duration, plan.endTime + 1.7) : audio.duration;
    const frames = Math.ceil(duration * fps);
    for (let i = 0; i < frames; i++) {
      if (signal.aborted) throw new CancelledError();
      const t = i / fps;
      renderer.renderAt(ctx, t, { hand: true });
      await videoSource.add(t, Math.min(1 / fps, duration - t));
      if (i % 10 === 0) {
        onProgress(i / frames);
        // cede a thread para manter a interface responsiva
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    videoSource.close();
    await output.finalize();
    onProgress(1);
    const buf = target.buffer;
    if (!buf) throw new Error('O vídeo não foi gerado.');
    const mime = support.container === 'webm' ? 'video/webm' : 'video/mp4';
    return { blob: new Blob([buf], { type: mime }), extension: support.container, label: support.label, duration };
  } catch (err) {
    if (output.state !== 'finalized' && output.state !== 'canceled') await output.cancel().catch(() => {});
    throw err;
  } finally {
    cleanup();
  }
}
