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

/** Returns an error message, or null if the file is acceptable before decoding. */
export function validateAudioFile(file: FileLike): string | null {
  const e = ext(file.name);
  const typeOk = file.type ? AUDIO_MIME.includes(file.type) : false;
  if (!(AUDIO_EXTENSIONS as readonly string[]).includes(e) && !typeOk) {
    return `Unsupported format (${e || file.type || 'unknown'}). Use an MP3 or WAV file.`;
  }
  if (file.size === 0) return 'The file is empty.';
  if (file.size > LIMITS.maxAudioBytes) {
    return `The file is ${formatMB(file.size)}; the limit is ${formatMB(LIMITS.maxAudioBytes)}.`;
  }
  return null;
}

export function validateAudioDuration(seconds: number): string | null {
  if (!Number.isFinite(seconds) || seconds <= 0) return 'Could not determine the length of the track.';
  if (seconds > LIMITS.maxAudioSeconds) {
    return `The track is ${formatDuration(seconds)} long; the limit is ${formatDuration(LIMITS.maxAudioSeconds)}.`;
  }
  return null;
}

export function validateImageFile(file: FileLike): string | null {
  const e = ext(file.name);
  const typeOk = file.type ? IMAGE_MIME.includes(file.type) : false;
  if (!(IMAGE_EXTENSIONS as readonly string[]).includes(e) && !typeOk) {
    return `Unsupported format (${e || file.type || 'unknown'}). Use JPEG, PNG or WebP.`;
  }
  if (file.size === 0) return 'The file is empty.';
  if (file.size > LIMITS.maxImageBytes) {
    return `The photo is ${formatMB(file.size)}; the limit is ${formatMB(LIMITS.maxImageBytes)}.`;
  }
  return null;
}
