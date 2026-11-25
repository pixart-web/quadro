/**
 * Regras musicais compreensíveis: características da imagem + descrição + ambiente → parâmetros.
 * Cada decisão fica registada com a sua razão, para ser mostrada ao utilizador.
 */
import { PITCH_NAMES } from '../interpret/moods';
import { clamp, lerp } from '../lib/rng';
import type { Instrument, MusicDecision, MusicMood, MusicParams, PhotoFeatures, TextReading } from '../types';
import { MUSIC } from '../config';

export const SCALES: Record<string, number[]> = {
  'jónio (maior)': [0, 2, 4, 5, 7, 9, 11],
  'pentatónica maior': [0, 2, 4, 7, 9],
  lídio: [0, 2, 4, 6, 7, 9, 11],
  dórico: [0, 2, 3, 5, 7, 9, 10],
  'eólio (menor natural)': [0, 2, 3, 5, 7, 8, 10],
  frígio: [0, 1, 3, 5, 7, 8, 10],
  'menor harmónica': [0, 2, 3, 5, 7, 8, 11],
};

/** Progressões em graus da escala (0 = I). */
const PROGRESSIONS: Record<MusicMood, number[][]> = {
  serena: [
    [0, 3, 5, 4],
    [0, 5, 3, 4],
    [0, 4, 5, 3],
  ],
  nostalgica: [
    [0, 5, 2, 6],
    [0, 3, 6, 2],
    [0, 6, 5, 4],
  ],
  inquietante: [
    [0, 1, 4, 0],
    [0, 5, 1, 4],
    [0, 1, 6, 1],
  ],
};

const pct = (v: number) => `${Math.round(v * 100)}%`;

export function deriveMusicParams(f: PhotoFeatures, mood: MusicMood, description: TextReading | null): MusicParams {
  const decisions: MusicDecision[] = [];
  const atm = description?.provided ? description.atmosphere : { valence: 0, energy: 0, warmth: 0 };
  const tags = description?.tags ?? [];
  const warmth = clamp(f.warmth + atm.warmth * 0.5, -1, 1);
  const bright = clamp(f.luminance + atm.valence * 0.12);

  // tónica a partir da matiz dominante (ou da luminosidade, se a imagem for pouco saturada)
  let tonicPc: number;
  if (f.saturation > 0.12) {
    tonicPc = Math.round(f.dominantHue / 30) % 12;
    decisions.push({ aspect: 'Tónica', value: PITCH_NAMES[tonicPc], because: `matiz dominante ≈ ${Math.round(f.dominantHue)}° (cada 30° do círculo cromático corresponde a um meio-tom)` });
  } else {
    tonicPc = bright < 0.4 ? 9 : 0;
    decisions.push({ aspect: 'Tónica', value: PITCH_NAMES[tonicPc], because: `imagem pouco saturada (${pct(f.saturation)}); a tónica segue a luminosidade` });
  }

  // escala: ambiente define a família; luz e temperatura escolhem a variante
  let scaleName: string;
  if (mood === 'serena') scaleName = warmth > 0.05 ? (bright > 0.6 ? 'lídio' : 'jónio (maior)') : 'pentatónica maior';
  else if (mood === 'nostalgica') scaleName = bright > 0.45 || atm.valence > 0.2 ? 'dórico' : 'eólio (menor natural)';
  else scaleName = f.contrast > 0.55 ? 'menor harmónica' : 'frígio';
  decisions.push({ aspect: 'Escala', value: scaleName, because: `ambiente ${mood === 'serena' ? 'Serena' : mood === 'nostalgica' ? 'Nostálgica' : 'Inquietante'}, luminosidade ${pct(bright)}, temperatura ${warmth >= 0 ? 'quente' : 'fria'}` });

  // andamento: base do ambiente + bordas/textura + energia da descrição
  const baseTempo = { serena: 66, nostalgica: 74, inquietante: 90 }[mood];
  const tempo = Math.round(clamp(baseTempo + f.edgeDensity * 34 + f.texture * 16 - (1 - bright) * 6 + atm.energy * 12, 50, 136));
  decisions.push({ aspect: 'Andamento', value: `${tempo} BPM`, because: `densidade de bordas ${pct(f.edgeDensity)} e textura ${pct(f.texture)} aceleram a base de ${baseTempo} BPM` });

  // registo: fotografia escura → grave; luminosa → aguda
  let registerCenter = Math.round(lerp(50, 74, bright));
  if (tags.includes('noite')) registerCenter -= 3;
  if (tags.includes('luz')) registerCenter += 3;
  decisions.push({ aspect: 'Registo', value: registerCenter < 58 ? 'grave' : registerCenter < 66 ? 'médio' : 'agudo', because: `luminosidade média de ${pct(f.luminance)}` });

  // dinâmica
  const baseVelocity = clamp(0.32 + bright * 0.38 + atm.energy * 0.08, 0.2, 0.85);
  const dynamicRange = clamp(0.12 + f.contrast * 0.7, 0.1, 0.8);
  decisions.push({ aspect: 'Dinâmica', value: baseVelocity < 0.45 ? 'piano' : baseVelocity < 0.6 ? 'mezzo' : 'forte', because: `luz define o nível; contraste de ${pct(f.contrast)} define a amplitude das variações` });

  // densidade (notas por tempo)
  const density = clamp(0.55 + f.edgeDensity * 2.2 + f.texture * 1.2 + (mood === 'inquietante' ? 0.35 : mood === 'serena' ? -0.2 : 0) + atm.energy * 0.4, 0.4, 3);
  decisions.push({ aspect: 'Densidade', value: `${density.toFixed(1)} notas por tempo`, because: 'mais bordas e textura fina → mais notas' });

  // instrumentação
  const lead: Instrument = warmth >= 0 ? 'pluck' : 'bell';
  const pad: Instrument = warmth >= 0 ? 'warmPad' : 'glassPad';
  const extras: Instrument[] = ['bass'];
  if (f.texture > 0.35 || f.edgeDensity > 0.35) extras.push('arp');
  if (f.colorfulness > 0.45 && lead !== 'bell') extras.push('bell');
  if (mood === 'inquietante') extras.push('drone');
  decisions.push({
    aspect: 'Instrumentação',
    value: [lead === 'pluck' ? 'cordas dedilhadas' : 'campânulas', pad === 'warmPad' ? 'pad quente' : 'pad vítreo', ...extras.map((e) => ({ bass: 'baixo', arp: 'arpejos', bell: 'campânulas', drone: 'bordão ruidoso' } as Record<string, string>)[e])].join(', '),
    because: `temperatura ${warmth >= 0 ? 'quente' : 'fria'} (${warmth.toFixed(2)})${extras.includes('arp') ? ', textura rica' : ''}${extras.includes('bell') ? ', cor intensa' : ''}`,
  });

  // movimento rítmico
  const motion: MusicParams['motion'] = tags.includes('agua') || f.orientation > 0.25 ? 'ondulante' : tags.includes('cidade') || f.orientation < -0.25 ? 'sincopado' : 'regular';
  decisions.push({ aspect: 'Movimento', value: motion, because: tags.includes('agua') ? 'a descrição refere água' : tags.includes('cidade') ? 'a descrição refere cidade' : f.orientation > 0.25 ? 'predominam linhas horizontais' : f.orientation < -0.25 ? 'predominam linhas verticais' : 'orientação equilibrada' });

  // duração
  const targetSeconds = Math.round(clamp(22 + f.hueSpread * 8 + f.edgeSpread * 6 + (1 - f.contrast) * 4, MUSIC.minSeconds + 2, MUSIC.maxSeconds - 4));
  const reverb = clamp(0.25 + (1 - f.contrast) * 0.3 + (mood === 'serena' ? 0.1 : 0) + (tags.includes('nevoa') || tags.includes('agua') ? 0.15 : 0) - atm.energy * 0.1, 0.1, 0.75);

  const progressions = PROGRESSIONS[mood];
  // escolha estável da progressão a partir da composição da imagem
  const progIdx = Math.floor(clamp(f.edgeCenter.x) * progressions.length * 0.999);
  const progression = [progressions[progIdx], progressions[(progIdx + 1) % progressions.length]];

  return {
    mood,
    tempo,
    tonicPc,
    scaleName,
    scale: SCALES[scaleName],
    registerCenter,
    baseVelocity,
    dynamicRange,
    density,
    lead,
    pad,
    extras,
    targetSeconds,
    reverb,
    progression,
    motion,
    basis: description?.provided ? 'visual+descrição' : 'visual',
    decisions,
  };
}
