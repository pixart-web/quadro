import { AUDIO_EXTENSIONS, AUDIO_MIME, IMAGE_EXTENSIONS, IMAGE_MIME, LIMITS } from '../config';

export interface FileLike {
  name: string;
  size: number;
  type: string;
}

const ext = (name: string) => {
  const i = name.lastIndexOf('.');
  return i >= 0 ? name.slice(i).toLowerCase() : '';
};

export const formatMB = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
export const formatDuration = (s: number) => {
  const total = Math.max(0, Math.floor(s));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

/** Devolve uma mensagem de erro em PT-PT, ou null se o ficheiro for aceitável antes de descodificar. */
export function validateAudioFile(file: FileLike): string | null {
  const e = ext(file.name);
  const typeOk = file.type ? AUDIO_MIME.includes(file.type) : false;
  if (!(AUDIO_EXTENSIONS as readonly string[]).includes(e) && !typeOk) {
    return `Formato não suportado (${e || file.type || 'desconhecido'}). Use um ficheiro MP3 ou WAV.`;
  }
  if (file.size === 0) return 'O ficheiro está vazio.';
  if (file.size > LIMITS.maxAudioBytes) {
    return `O ficheiro tem ${formatMB(file.size)}; o limite é ${formatMB(LIMITS.maxAudioBytes)}.`;
  }
  return null;
}

export function validateAudioDuration(seconds: number): string | null {
  if (!Number.isFinite(seconds) || seconds <= 0) return 'Não foi possível determinar a duração da faixa.';
  if (seconds > LIMITS.maxAudioSeconds) {
    return `A faixa tem ${formatDuration(seconds)}; o limite é ${formatDuration(LIMITS.maxAudioSeconds)}.`;
  }
  return null;
}

export function validateImageFile(file: FileLike): string | null {
  const e = ext(file.name);
  const typeOk = file.type ? IMAGE_MIME.includes(file.type) : false;
  if (!(IMAGE_EXTENSIONS as readonly string[]).includes(e) && !typeOk) {
    return `Formato não suportado (${e || file.type || 'desconhecido'}). Use JPEG, PNG ou WebP.`;
  }
  if (file.size === 0) return 'O ficheiro está vazio.';
  if (file.size > LIMITS.maxImageBytes) {
    return `A fotografia tem ${formatMB(file.size)}; o limite é ${formatMB(LIMITS.maxImageBytes)}.`;
  }
  return null;
}
