/* ------------------------------------------------------------------ */
/* Análise de áudio                                                    */
/* ------------------------------------------------------------------ */

export interface Onset {
  /** Instante em segundos. */
  time: number;
  /** Força relativa 0..1. */
  strength: number;
}

export interface TempoEstimate {
  /** Andamento global em BPM, ou null quando não há pulsação clara. */
  bpm: number | null;
  /** Confiança 0..1 na pulsação. */
  confidence: number;
  /** Andamentos locais (janelas de ~12 s) com confiança suficiente. */
  local: { start: number; end: number; bpm: number; confidence: number }[];
  /** Verdadeiro se os andamentos locais divergem do global. */
  changes: boolean;
}

export interface KeyEstimate {
  /** Classe de altura da tónica (0 = Dó). */
  tonic: number;
  mode: 'maior' | 'menor';
  /** Confiança 0..1 (baixa em material pouco tonal ou ruidoso). */
  confidence: number;
}

export interface Section {
  start: number;
  end: number;
  /** Intensidade média 0..1. */
  energy: number;
  /** Brilho espectral médio 0..1. */
  brightness: number;
  /** Croma médio normalizado (12 valores). */
  chroma: number[];
  /** Classe de altura dominante na secção. */
  dominantPc: number;
  /** Confiança 0..1 na fronteira inicial (1 para a primeira secção). */
  boundaryConfidence: number;
}

export interface TimeRange {
  start: number;
  end: number;
}

export interface AudioAnalysis {
  duration: number;
  /** Intervalo entre amostras das curvas, em segundos. */
  hopSeconds: number;
  /** Curva de intensidade 0..1. */
  intensity: Float32Array;
  /** Brilho espectral (centroide) 0..1. */
  brightness: Float32Array;
  /** Envolvente de novidade espectral normalizada (base dos eventos rítmicos). */
  novelty: Float32Array;
  onsets: Onset[];
  beats: number[];
  tempo: TempoEstimate;
  key: KeyEstimate;
  /** Indicador 0..1 de conteúdo tonal (vs. ruído/percussão). */
  tonalness: number;
  sections: Section[];
  silences: TimeRange[];
  /** A faixa é (quase) inteiramente silenciosa. */
  isSilent: boolean;
  /** Último instante com som. */
  lastSoundTime: number;
  /** Primeiro instante com som. */
  firstSoundTime: number;
  stats: {
    meanIntensity: number;
    meanBrightness: number;
    /** Eventos rítmicos por segundo. */
    onsetRate: number;
    /** Variação da intensidade (desvio-padrão). */
    dynamicRange: number;
    /** Planura espectral média 0..1 (alta em ruído e guitarras distorcidas). */
    flatness: number;
  };
}

/* ------------------------------------------------------------------ */
/* Interpretação                                                       */
/* ------------------------------------------------------------------ */

export interface Atmosphere {
  /** -1 sombrio … 1 luminoso */
  valence: number;
  /** -1 quieto … 1 agitado */
  energy: number;
  /** -1 frio … 1 quente */
  warmth: number;
}

export interface LexiconMatch {
  word: string;
  count: number;
  effect: Atmosphere;
  note: string;
  tags: string[];
}

export interface TextReading {
  provided: boolean;
  totalWords: number;
  matchedWords: number;
  matches: LexiconMatch[];
  atmosphere: Atmosphere;
  tags: string[];
}

export type PaintMood = 'calmo' | 'luminoso' | 'melancolico' | 'intenso';
/** Esquema de cor: automático (decidido pela música), harmónico, preto e branco ou multicor. */
export type PaletteScheme = 'auto' | 'harmonica' | 'pb' | 'multicor' | 'sombria';
/** Estilo de pintura (o automático é resolvido a partir da análise). */
export type PaintStyle = 'auto' | 'abstrato' | 'pontilhismo' | 'caligrafico' | 'campos' | 'pesado';
/** Forma de pintar: com os dedos (sulcos de 3–4 dedos) ou com pincel (cerdas). */
export type Gesture = 'maos' | 'pincel';
export type MusicMood = 'serena' | 'nostalgica' | 'inquietante';

/* ------------------------------------------------------------------ */
/* Pintura                                                             */
/* ------------------------------------------------------------------ */

export interface HSL {
  h: number;
  s: number;
  l: number;
}

export type PaintLayer =
  | 'ground'
  | 'wash'
  | 'dry'
  | 'mark'
  | 'glaze'
  /** grupo de pontos (pontilhismo) */
  | 'dots'
  /** traço de tinta com branco voador (caligráfico) */
  | 'ink'
  /** passagem de cor sobre um campo retangular (campos de cor) */
  | 'field'
  /** golpe de espátula (pesado) */
  | 'slash'
  /** escorridos verticais (pesado) */
  | 'drip';
export type ColorRole = 'deep' | 'mid' | 'light' | 'accent' | 'earth' | 'charcoal';

export interface PaintEvent {
  id: number;
  /** Início, em segundos de áudio. */
  t: number;
  /** Duração do gesto, em segundos. */
  dur: number;
  layer: PaintLayer;
  /** Ponto de partida normalizado (0..1). */
  x: number;
  y: number;
  /** Direção em radianos. */
  angle: number;
  /** Comprimento e largura relativos à altura do quadro. */
  length: number;
  width: number;
  /** Curvatura -1..1. */
  curve: number;
  role: ColorRole;
  section: number;
  color: HSL;
  opacity: number;
  /** Semente inteira usada na geometria do traço. */
  seed: number;
  bristles: number;
  dryness: number;
  source: 'abertura' | 'pulso' | 'respiração' | 'secção' | 'acabamento' | 'fecho';
}

export interface Composition {
  flowAngle: number;
  foci: { x: number; y: number; weight: number }[];
  negative: { x: number; y: number; r: number };
  layerOrder: PaintLayer[];
  /** Foco atribuído a cada secção. */
  sectionFocus: number[];
}

export interface SectionPalette {
  deep: HSL;
  mid: HSL;
  light: HSL;
  accent: HSL;
  earth: HSL;
  charcoal: HSL;
}

export interface PaintingPlan {
  version: 1;
  seed: number;
  duration: number;
  /** Instante em que o último gesto termina (≤ última nota). */
  endTime: number;
  composition: Composition;
  palettes: SectionPalette[];
  /** Esquema efetivamente usado (o automático é resolvido a partir da análise). */
  scheme: Exclude<PaletteScheme, 'auto'>;
  gesture: Gesture;
  /** Estilo efetivamente usado. */
  style: Exclude<PaintStyle, 'auto'>;
  paperSeed: number;
  events: PaintEvent[];
  /** Fontes que influenciaram o plano, para mostrar ao utilizador. */
  influences: {
    audio: string[];
    lyrics: string[];
    mood: string[];
  };
}

/* ------------------------------------------------------------------ */
/* Fotografia → Música                                                 */
/* ------------------------------------------------------------------ */

export interface PhotoFeatures {
  width: number;
  height: number;
  /** Luminosidade média 0..1. */
  luminance: number;
  /** Contraste (desvio-padrão da luminância, normalizado 0..1). */
  contrast: number;
  /** Temperatura -1 fria … 1 quente. */
  warmth: number;
  saturation: number;
  colorfulness: number;
  /** Histograma de matiz (12 classes, soma 1). */
  hueHistogram: number[];
  dominantHue: number;
  /** Dispersão cromática 0..1 (entropia normalizada). */
  hueSpread: number;
  /** Textura fina 0..1. */
  texture: number;
  /** Densidade de bordas 0..1. */
  edgeDensity: number;
  /** Centro de massa das bordas. */
  edgeCenter: { x: number; y: number };
  /** Grelha 3×3 da distribuição das bordas (soma 1). */
  edgeGrid: number[];
  /** Dispersão espacial das bordas 0..1. */
  edgeSpread: number;
  /** >0 predominam linhas horizontais, <0 verticais. */
  orientation: number;
  /** Luminância da metade superior menos a inferior. */
  verticalBalance: number;
}

export type Instrument = 'pluck' | 'bell' | 'warmPad' | 'glassPad' | 'bass' | 'drone' | 'arp';

export interface MusicDecision {
  aspect: string;
  value: string;
  because: string;
}

export interface MusicParams {
  mood: MusicMood;
  tempo: number;
  tonicPc: number;
  scaleName: string;
  scale: number[];
  registerCenter: number;
  baseVelocity: number;
  dynamicRange: number;
  density: number;
  lead: Instrument;
  pad: Instrument;
  extras: Instrument[];
  targetSeconds: number;
  reverb: number;
  progression: number[][];
  motion: 'ondulante' | 'sincopado' | 'regular';
  basis: 'visual' | 'visual+descrição';
  decisions: MusicDecision[];
}

export interface Note {
  t: number;
  dur: number;
  midi: number;
  vel: number;
  voice: Instrument;
}

export interface MusicPlan {
  seed: number;
  duration: number;
  beatSeconds: number;
  bars: number;
  sections: { name: string; start: number; end: number }[];
  notes: Note[];
}
