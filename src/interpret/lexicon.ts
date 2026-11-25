/**
 * Léxico local e transparente. Cada palavra tem um efeito explícito em três eixos de atmosfera
 * (valência, energia, temperatura) e etiquetas opcionais. Não há deteção de significado:
 * apenas correspondência de palavras, mostrada ao utilizador tal como é aplicada.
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
  mar: E(0.1, -0.1, -0.6, 'fria, ampla', ['agua']),
  oceano: E(0, 0, -0.6, 'fria, ampla', ['agua']),
  onda: E(0.1, 0.3, -0.4, 'movimento ondulante', ['agua']),
  ondas: E(0.1, 0.3, -0.4, 'movimento ondulante', ['agua']),
  rio: E(0.2, -0.1, -0.3, 'fluida', ['agua']),
  chuva: E(-0.3, -0.2, -0.5, 'fria, húmida', ['agua']),
  agua: E(0.1, -0.2, -0.4, 'fluida', ['agua']),
  costa: E(0.3, 0, 0.1, 'aberta', ['agua']),
  praia: E(0.5, 0.1, 0.5, 'quente, luminosa', ['agua']),
  areia: E(0.3, -0.1, 0.6, 'quente, terrosa'),
  terra: E(0.1, -0.1, 0.5, 'terrosa, quente'),
  serra: E(0.1, -0.2, -0.1, 'densa, distante'),
  montanha: E(0.1, -0.1, -0.2, 'densa, distante'),
  campo: E(0.4, -0.2, 0.3, 'aberta, suave'),
  nevoeiro: E(-0.2, -0.6, -0.3, 'velada, difusa', ['nevoa']),
  bruma: E(-0.2, -0.5, -0.2, 'velada, difusa', ['nevoa']),
  neve: E(0.2, -0.4, -0.8, 'fria, clara'),
  vento: E(0, 0.5, -0.3, 'agitada, fria'),
  // luz e tempo
  sol: E(0.7, 0.3, 0.8, 'luminosa, quente', ['luz']),
  luz: E(0.6, 0.1, 0.3, 'luminosa', ['luz']),
  dia: E(0.5, 0.2, 0.3, 'luminosa', ['luz']),
  manha: E(0.5, 0, 0.2, 'clara', ['luz']),
  tarde: E(0.3, -0.2, 0.6, 'quente, pausada', ['luz']),
  entardecer: E(0.2, -0.3, 0.7, 'quente, pausada', ['luz']),
  'por do sol': E(0.2, -0.3, 0.8, 'quente, pausada', ['luz']),
  crepusculo: E(-0.1, -0.3, 0.3, 'penumbra quente', ['noite']),
  noite: E(-0.4, -0.3, -0.4, 'escura, fria', ['noite']),
  lua: E(-0.1, -0.4, -0.5, 'fria, calma', ['noite']),
  estrelas: E(0.2, -0.3, -0.4, 'fria, cintilante', ['noite']),
  sombra: E(-0.4, -0.2, -0.2, 'escura', ['noite']),
  escuro: E(-0.5, -0.1, -0.3, 'escura', ['noite']),
  ceu: E(0.4, 0, -0.3, 'aberta, fria'),
  azul: E(0.2, -0.2, -0.7, 'fria'),
  verde: E(0.3, -0.1, -0.1, 'vegetal'),
  ouro: E(0.6, 0.2, 0.8, 'quente, luminosa'),
  dourado: E(0.6, 0.1, 0.8, 'quente, luminosa'),
  vermelho: E(0.1, 0.6, 0.9, 'quente, intensa'),
  cinza: E(-0.3, -0.3, -0.2, 'neutra, baça'),
  // cidade
  cidade: E(0, 0.5, 0, 'densa, agitada', ['cidade']),
  rua: E(0, 0.4, 0, 'agitada', ['cidade']),
  ruas: E(0, 0.4, 0, 'agitada', ['cidade']),
  carros: E(-0.1, 0.6, 0, 'agitada', ['cidade']),
  // estados
  fogo: E(0.1, 0.8, 1, 'quente, intensa'),
  calor: E(0.3, 0.3, 0.8, 'quente'),
  frio: E(-0.2, -0.2, -0.9, 'fria'),
  amor: E(0.7, 0.2, 0.6, 'quente, positiva'),
  saudade: E(-0.4, -0.4, 0.2, 'nostálgica, contida'),
  memoria: E(-0.1, -0.3, 0.2, 'nostálgica'),
  lembranca: E(-0.1, -0.3, 0.2, 'nostálgica'),
  silencio: E(0, -0.8, -0.1, 'quieta'),
  calma: E(0.3, -0.7, 0, 'quieta'),
  paz: E(0.5, -0.6, 0.1, 'quieta, positiva'),
  sonho: E(0.3, -0.4, -0.1, 'difusa'),
  alegria: E(0.9, 0.5, 0.5, 'luminosa, viva'),
  festa: E(0.8, 0.8, 0.6, 'viva, quente'),
  danca: E(0.6, 0.8, 0.4, 'viva'),
  tristeza: E(-0.8, -0.4, -0.3, 'sombria'),
  medo: E(-0.7, 0.4, -0.4, 'tensa, fria'),
  raiva: E(-0.6, 0.9, 0.6, 'tensa, quente'),
  grito: E(-0.4, 0.9, 0.3, 'tensa'),
  dor: E(-0.7, 0.2, -0.1, 'sombria'),
  esperanca: E(0.7, 0.2, 0.4, 'luminosa'),
  abraco: E(0.7, -0.1, 0.7, 'quente'),
  casa: E(0.5, -0.3, 0.5, 'quente, recolhida'),
  partir: E(-0.3, 0.2, -0.1, 'inquieta'),
  voltar: E(0.3, 0, 0.3, 'nostálgica'),
  longe: E(-0.2, -0.2, -0.3, 'distante'),
  // inglês (letras frequentes)
  sea: E(0.1, -0.1, -0.6, 'fria, ampla', ['agua']),
  sun: E(0.7, 0.3, 0.8, 'luminosa, quente', ['luz']),
  night: E(-0.4, -0.3, -0.4, 'escura, fria', ['noite']),
  love: E(0.7, 0.2, 0.6, 'quente, positiva'),
  rain: E(-0.3, -0.2, -0.5, 'fria, húmida', ['agua']),
  fire: E(0.1, 0.8, 1, 'quente, intensa'),
  light: E(0.6, 0.1, 0.3, 'luminosa', ['luz']),
  dark: E(-0.5, -0.1, -0.3, 'escura', ['noite']),
  home: E(0.5, -0.3, 0.5, 'quente, recolhida'),
  dance: E(0.6, 0.8, 0.4, 'viva'),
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
