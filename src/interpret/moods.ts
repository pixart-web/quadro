import type { Atmosphere, MusicMood, PaintMood } from '../types';

export const PAINT_MOODS: { id: PaintMood; label: string; atmosphere: Atmosphere; description: string }[] = [
  { id: 'calmo', label: 'Calmo', atmosphere: { valence: 0.2, energy: -0.7, warmth: 0 }, description: 'veladuras mais largas e menos contraste' },
  { id: 'luminoso', label: 'Luminoso', atmosphere: { valence: 0.8, energy: 0.1, warmth: 0.5 }, description: 'tons mais claros e quentes' },
  { id: 'melancolico', label: 'Melancólico', atmosphere: { valence: -0.7, energy: -0.3, warmth: -0.4 }, description: 'tons mais frios e profundos' },
  { id: 'intenso', label: 'Intenso', atmosphere: { valence: -0.1, energy: 0.8, warmth: 0.3 }, description: 'mais saturação e contraste' },
];

export const MUSIC_MOODS: { id: MusicMood; label: string; description: string }[] = [
  { id: 'serena', label: 'Serena', description: 'modo maior, andamento calmo, ataques suaves' },
  { id: 'nostalgica', label: 'Nostálgica', description: 'modo dórico ou eólio, harmonia com sextas e sétimas' },
  { id: 'inquietante', label: 'Inquietante', description: 'modo frígio, tensão cromática, pulsação irregular' },
];

export function moodAtmosphere(mood: PaintMood | null): Atmosphere | null {
  return PAINT_MOODS.find((m) => m.id === mood)?.atmosphere ?? null;
}

export const PITCH_NAMES = ['Dó', 'Dó♯', 'Ré', 'Mi♭', 'Mi', 'Fá', 'Fá♯', 'Sol', 'Lá♭', 'Lá', 'Si♭', 'Si'];
