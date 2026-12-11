import type { Atmosphere, MusicMood, PaintMood, PaletteScheme } from '../types';

export const PAINT_MOODS: { id: PaintMood; label: string; atmosphere: Atmosphere; description: string }[] = [
  { id: 'calmo', label: 'Calm', atmosphere: { valence: 0.2, energy: -0.7, warmth: 0 }, description: 'broader glazes and less contrast' },
  { id: 'luminoso', label: 'Bright', atmosphere: { valence: 0.8, energy: 0.1, warmth: 0.5 }, description: 'lighter, warmer tones' },
  { id: 'melancolico', label: 'Melancholic', atmosphere: { valence: -0.7, energy: -0.3, warmth: -0.4 }, description: 'cooler, deeper tones' },
  { id: 'intenso', label: 'Intense', atmosphere: { valence: -0.1, energy: 0.8, warmth: 0.3 }, description: 'more saturation and contrast' },
];

export const MUSIC_MOODS: { id: MusicMood; label: string; description: string }[] = [
  { id: 'serena', label: 'Serene', description: 'major mode, calm tempo, soft attacks' },
  { id: 'nostalgica', label: 'Nostalgic', description: 'Dorian or Aeolian mode, harmony with sixths and sevenths' },
  { id: 'inquietante', label: 'Unsettling', description: 'Phrygian mode, chromatic tension, irregular pulse' },
];

export function moodAtmosphere(mood: PaintMood | null): Atmosphere | null {
  return PAINT_MOODS.find((m) => m.id === mood)?.atmosphere ?? null;
}

export const PITCH_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

/** Display names for the detected key mode (internal ids stay as they are). */
export const MODE_NAMES: Record<'maior' | 'menor', string> = { maior: 'major', menor: 'minor' };

/** Display names for the palette schemes. */
export const SCHEME_LABELS: Record<PaletteScheme, string> = {
  auto: 'Automatic',
  harmonica: 'Harmonic',
  pb: 'Black and white',
  multicor: 'Multicolour',
  sombria: 'Sombre',
};
