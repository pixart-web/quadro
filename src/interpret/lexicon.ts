/**
 * Local, transparent lexicon (English and Portuguese). Each word has an explicit effect on three
 * atmosphere axes (valence, energy, warmth) plus optional tags. There is no meaning detection:
 * only word matching, shown to the user exactly as it is applied.
 */
import type { Atmosphere, LexiconMatch, TextReading } from '../types';
import { clamp } from '../lib/rng';

interface Entry {
  v: number;
  e: number;
  w: number;
  note: string;
  tags?: string[];
}

const E = (v: number, e: number, w: number, note: string, tags?: string[]): Entry => ({ v, e, w, note, tags });

/** Chaves normalizadas (minúsculas, sem acentos). */
export const LEXICON: Record<string, Entry> = {
  // água e paisagem
  mar: E(0.1, -0.1, -0.6, 'cool, wide', ['agua']),
  oceano: E(0, 0, -0.6, 'cool, wide', ['agua']),
  onda: E(0.1, 0.3, -0.4, 'undulating motion', ['agua']),
  ondas: E(0.1, 0.3, -0.4, 'undulating motion', ['agua']),
  rio: E(0.2, -0.1, -0.3, 'fluid', ['agua']),
  chuva: E(-0.3, -0.2, -0.5, 'cool, damp', ['agua']),
  agua: E(0.1, -0.2, -0.4, 'fluid', ['agua']),
  costa: E(0.3, 0, 0.1, 'open', ['agua']),
  praia: E(0.5, 0.1, 0.5, 'warm, bright', ['agua']),
  areia: E(0.3, -0.1, 0.6, 'warm, earthy'),
  terra: E(0.1, -0.1, 0.5, 'earthy, warm'),
  serra: E(0.1, -0.2, -0.1, 'dense, distant'),
  montanha: E(0.1, -0.1, -0.2, 'dense, distant'),
  campo: E(0.4, -0.2, 0.3, 'open, gentle'),
  nevoeiro: E(-0.2, -0.6, -0.3, 'veiled, diffuse', ['nevoa']),
  bruma: E(-0.2, -0.5, -0.2, 'veiled, diffuse', ['nevoa']),
  neve: E(0.2, -0.4, -0.8, 'cool, clear'),
  vento: E(0, 0.5, -0.3, 'restless, cool'),
  // luz e tempo
  sol: E(0.7, 0.3, 0.8, 'bright, warm', ['luz']),
  luz: E(0.6, 0.1, 0.3, 'bright', ['luz']),
  dia: E(0.5, 0.2, 0.3, 'bright', ['luz']),
  manha: E(0.5, 0, 0.2, 'clear', ['luz']),
  tarde: E(0.3, -0.2, 0.6, 'warm, unhurried', ['luz']),
  entardecer: E(0.2, -0.3, 0.7, 'warm, unhurried', ['luz']),
  'por do sol': E(0.2, -0.3, 0.8, 'warm, unhurried', ['luz']),
  crepusculo: E(-0.1, -0.3, 0.3, 'warm half-light', ['noite']),
  noite: E(-0.4, -0.3, -0.4, 'dark, cool', ['noite']),
  lua: E(-0.1, -0.4, -0.5, 'cool, calm', ['noite']),
  estrelas: E(0.2, -0.3, -0.4, 'cool, glittering', ['noite']),
  sombra: E(-0.4, -0.2, -0.2, 'dark', ['noite']),
  escuro: E(-0.5, -0.1, -0.3, 'dark', ['noite']),
  ceu: E(0.4, 0, -0.3, 'open, cool'),
  azul: E(0.2, -0.2, -0.7, 'cool'),
  verde: E(0.3, -0.1, -0.1, 'leafy'),
  ouro: E(0.6, 0.2, 0.8, 'warm, bright'),
  dourado: E(0.6, 0.1, 0.8, 'warm, bright'),
  vermelho: E(0.1, 0.6, 0.9, 'warm, intense'),
  cinza: E(-0.3, -0.3, -0.2, 'neutral, dull'),
  // cidade
  cidade: E(0, 0.5, 0, 'dense, restless', ['cidade']),
  rua: E(0, 0.4, 0, 'restless', ['cidade']),
  ruas: E(0, 0.4, 0, 'restless', ['cidade']),
  carros: E(-0.1, 0.6, 0, 'restless', ['cidade']),
  // estados
  fogo: E(0.1, 0.8, 1, 'warm, intense'),
  calor: E(0.3, 0.3, 0.8, 'warm'),
  frio: E(-0.2, -0.2, -0.9, 'cool'),
  amor: E(0.7, 0.2, 0.6, 'warm, positive'),
  saudade: E(-0.4, -0.4, 0.2, 'nostalgic, restrained'),
  memoria: E(-0.1, -0.3, 0.2, 'nostalgic'),
  lembranca: E(-0.1, -0.3, 0.2, 'nostalgic'),
  silencio: E(0, -0.8, -0.1, 'still'),
  calma: E(0.3, -0.7, 0, 'still'),
  paz: E(0.5, -0.6, 0.1, 'still, positive'),
  sonho: E(0.3, -0.4, -0.1, 'diffuse'),
  alegria: E(0.9, 0.5, 0.5, 'bright, lively'),
  festa: E(0.8, 0.8, 0.6, 'lively, warm'),
  danca: E(0.6, 0.8, 0.4, 'lively'),
  tristeza: E(-0.8, -0.4, -0.3, 'sombre'),
  medo: E(-0.7, 0.4, -0.4, 'tense, cool'),
  raiva: E(-0.6, 0.9, 0.6, 'tense, warm'),
  grito: E(-0.4, 0.9, 0.3, 'tense'),
  dor: E(-0.7, 0.2, -0.1, 'sombre'),
  esperanca: E(0.7, 0.2, 0.4, 'bright'),
  abraco: E(0.7, -0.1, 0.7, 'warm'),
  casa: E(0.5, -0.3, 0.5, 'warm, sheltered'),
  partir: E(-0.3, 0.2, -0.1, 'uneasy'),
  voltar: E(0.3, 0, 0.3, 'nostalgic'),
  longe: E(-0.2, -0.2, -0.3, 'distant'),
  // English
  sea: E(0.1, -0.1, -0.6, 'cool, wide', ['agua']),
  ocean: E(0, 0, -0.6, 'cool, wide', ['agua']),
  wave: E(0.1, 0.3, -0.4, 'undulating motion', ['agua']),
  river: E(0.2, -0.1, -0.3, 'fluid', ['agua']),
  rain: E(-0.3, -0.2, -0.5, 'cool, damp', ['agua']),
  water: E(0.1, -0.2, -0.4, 'fluid', ['agua']),
  coast: E(0.3, 0, 0.1, 'open', ['agua']),
  shore: E(0.3, 0, 0.1, 'open', ['agua']),
  beach: E(0.5, 0.1, 0.5, 'warm, bright', ['agua']),
  sand: E(0.3, -0.1, 0.6, 'warm, earthy'),
  earth: E(0.1, -0.1, 0.5, 'earthy, warm'),
  hill: E(0.1, -0.2, -0.1, 'dense, distant'),
  mountain: E(0.1, -0.1, -0.2, 'dense, distant'),
  field: E(0.4, -0.2, 0.3, 'open, gentle'),
  fog: E(-0.2, -0.6, -0.3, 'veiled, diffuse', ['nevoa']),
  mist: E(-0.2, -0.5, -0.2, 'veiled, diffuse', ['nevoa']),
  misty: E(-0.2, -0.5, -0.2, 'veiled, diffuse', ['nevoa']),
  snow: E(0.2, -0.4, -0.8, 'cool, clear'),
  wind: E(0, 0.5, -0.3, 'restless, cool'),
  sun: E(0.7, 0.3, 0.8, 'bright, warm', ['luz']),
  light: E(0.6, 0.1, 0.3, 'bright', ['luz']),
  day: E(0.5, 0.2, 0.3, 'bright', ['luz']),
  morning: E(0.5, 0, 0.2, 'clear', ['luz']),
  afternoon: E(0.3, -0.2, 0.6, 'warm, unhurried', ['luz']),
  evening: E(0.2, -0.3, 0.7, 'warm, unhurried', ['luz']),
  sunset: E(0.2, -0.3, 0.8, 'warm, unhurried', ['luz']),
  dusk: E(-0.1, -0.3, 0.3, 'warm half-light', ['noite']),
  twilight: E(-0.1, -0.3, 0.3, 'warm half-light', ['noite']),
  night: E(-0.4, -0.3, -0.4, 'dark, cool', ['noite']),
  moon: E(-0.1, -0.4, -0.5, 'cool, calm', ['noite']),
  star: E(0.2, -0.3, -0.4, 'cool, glittering', ['noite']),
  shadow: E(-0.4, -0.2, -0.2, 'dark', ['noite']),
  dark: E(-0.5, -0.1, -0.3, 'dark', ['noite']),
  sky: E(0.4, 0, -0.3, 'open, cool'),
  blue: E(0.2, -0.2, -0.7, 'cool'),
  green: E(0.3, -0.1, -0.1, 'leafy'),
  gold: E(0.6, 0.2, 0.8, 'warm, bright'),
  golden: E(0.6, 0.1, 0.8, 'warm, bright'),
  red: E(0.1, 0.6, 0.9, 'warm, intense'),
  grey: E(-0.3, -0.3, -0.2, 'neutral, dull'),
  gray: E(-0.3, -0.3, -0.2, 'neutral, dull'),
  city: E(0, 0.5, 0, 'dense, restless', ['cidade']),
  street: E(0, 0.4, 0, 'restless', ['cidade']),
  car: E(-0.1, 0.6, 0, 'restless', ['cidade']),
  traffic: E(-0.1, 0.6, 0, 'restless', ['cidade']),
  fire: E(0.1, 0.8, 1, 'warm, intense'),
  warm: E(0.3, 0.3, 0.8, 'warm'),
  warmth: E(0.3, 0.3, 0.8, 'warm'),
  heat: E(0.3, 0.3, 0.8, 'warm'),
  cold: E(-0.2, -0.2, -0.9, 'cool'),
  love: E(0.7, 0.2, 0.6, 'warm, positive'),
  longing: E(-0.4, -0.4, 0.2, 'nostalgic, restrained'),
  missing: E(-0.4, -0.4, 0.2, 'nostalgic, restrained'),
  memory: E(-0.1, -0.3, 0.2, 'nostalgic'),
  silence: E(0, -0.8, -0.1, 'still'),
  calm: E(0.3, -0.7, 0, 'still'),
  peace: E(0.5, -0.6, 0.1, 'still, positive'),
  dream: E(0.3, -0.4, -0.1, 'diffuse'),
  joy: E(0.9, 0.5, 0.5, 'bright, lively'),
  party: E(0.8, 0.8, 0.6, 'lively, warm'),
  dance: E(0.6, 0.8, 0.4, 'lively'),
  sadness: E(-0.8, -0.4, -0.3, 'sombre'),
  sad: E(-0.8, -0.4, -0.3, 'sombre'),
  fear: E(-0.7, 0.4, -0.4, 'tense, cool'),
  anger: E(-0.6, 0.9, 0.6, 'tense, warm'),
  rage: E(-0.6, 0.9, 0.6, 'tense, warm'),
  scream: E(-0.4, 0.9, 0.3, 'tense'),
  pain: E(-0.7, 0.2, -0.1, 'sombre'),
  hope: E(0.7, 0.2, 0.4, 'bright'),
  embrace: E(0.7, -0.1, 0.7, 'warm'),
  hug: E(0.7, -0.1, 0.7, 'warm'),
  home: E(0.5, -0.3, 0.5, 'warm, sheltered'),
  leave: E(-0.3, 0.2, -0.1, 'uneasy'),
  return: E(0.3, 0, 0.3, 'nostalgic'),
  far: E(-0.2, -0.2, -0.3, 'distant'),
};

export const NEUTRAL: Atmosphere = { valence: 0, energy: 0, warmth: 0 };

export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z\s'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Lê um texto (letra ou descrição) aplicando apenas o léxico acima. */
export function readText(text: string | null | undefined): TextReading {
  const raw = (text ?? '').trim();
  if (!raw) {
    return { provided: false, totalWords: 0, matchedWords: 0, matches: [], atmosphere: { ...NEUTRAL }, tags: [] };
  }
  const norm = ` ${normalizeText(raw)} `;
  const words = norm.trim().split(' ').filter(Boolean);
  const counts = new Map<string, number>();
  // expressões com espaço
  for (const key of Object.keys(LEXICON)) {
    if (!key.includes(' ')) continue;
    const n = norm.split(` ${key} `).length - 1;
    if (n > 0) counts.set(key, n);
  }
  for (const w of words) {
    let key: string | null = null;
    if (LEXICON[w]) key = w;
    else if (w.endsWith('s') && LEXICON[w.slice(0, -1)]) key = w.slice(0, -1);
    else if (w.endsWith('es') && LEXICON[w.slice(0, -2)]) key = w.slice(0, -2);
    if (key && !key.includes(' ')) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const matches: LexiconMatch[] = [];
  let v = 0;
  let e = 0;
  let wm = 0;
  let total = 0;
  for (const [word, count] of counts) {
    const entry = LEXICON[word];
    // retornos decrescentes para repetições
    const weight = 1 + Math.log(count);
    v += entry.v * weight;
    e += entry.e * weight;
    wm += entry.w * weight;
    total += weight;
    matches.push({ word, count, effect: { valence: entry.v, energy: entry.e, warmth: entry.w }, note: entry.note, tags: entry.tags ?? [] });
  }
  matches.sort((a, b) => b.count - a.count || a.word.localeCompare(b.word));
  const atmosphere = total > 0 ? { valence: clamp(v / total, -1, 1), energy: clamp(e / total, -1, 1), warmth: clamp(wm / total, -1, 1) } : { ...NEUTRAL };
  // a influência cresce com o número de correspondências (texto curto → efeito moderado)
  const strength = clamp(total / 4, 0, 1);
  const scaled = {
    valence: atmosphere.valence * strength,
    energy: atmosphere.energy * strength,
    warmth: atmosphere.warmth * strength,
  };
  const tags = [...new Set(matches.flatMap((m) => m.tags))];
  return {
    provided: true,
    totalWords: words.length,
    matchedWords: [...counts.values()].reduce((s, c) => s + c, 0),
    matches,
    atmosphere: scaled,
    tags,
  };
}
