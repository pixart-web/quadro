/**
 * Limites e parâmetros centrais. Ajuste aqui — todo o resto da aplicação lê estes valores.
 */
export const LIMITS = {
  /** Duração máxima da faixa, em segundos (5 minutos). */
  maxAudioSeconds: 300,
  /** Tamanho máximo do ficheiro de áudio, em bytes (50 MB). */
  maxAudioBytes: 50 * 1024 * 1024,
  /** Tamanho máximo da fotografia, em bytes (25 MB). */
  maxImageBytes: 25 * 1024 * 1024,
  /** Lado máximo, em píxeis, da cópia reduzida usada na análise da fotografia. */
  imageAnalysisSide: 384,
} as const;

export const AUDIO_EXTENSIONS = ['.mp3', '.wav'] as const;
export const AUDIO_MIME = ['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/vnd.wave'];
export const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'] as const;
export const IMAGE_MIME = ['image/jpeg', 'image/png', 'image/webp'];

export const ANALYSIS = {
  /** Taxa aproximada usada na análise (o sinal é reduzido por decimação). */
  targetRate: 22050,
  frameSize: 1024,
  hopSize: 512,
} as const;

export const PAINT = {
  /** Espaço de coordenadas base do quadro (proporção 16:10). */
  baseWidth: 1600,
  baseHeight: 1000,
  /** Número aproximado de pontos intermédios guardados para recuar rapidamente. */
  checkpoints: 8,
  /** Resolução do PNG exportado (multiplicador da base). */
  pngScale: 1.5,
  /** Vídeo exportado. */
  videoWidth: 1280,
  videoHeight: 800,
  videoFps: 30,
} as const;

export const MUSIC = {
  minSeconds: 20,
  maxSeconds: 40,
  sampleRate: 44100,
} as const;
