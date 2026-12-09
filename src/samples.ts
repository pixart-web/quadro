/** Exemplos incluídos — todos originais, gerados por `scripts/generate-samples.ts`. Servidos localmente. */
export interface AudioSample {
  id: string;
  title: string;
  subtitle: string;
  url: string;
}

export const AUDIO_SAMPLES: AudioSample[] = [
  { id: 'mare', title: 'Maré lenta', subtitle: 'Instrumental calmo, sem batida', url: '/samples/mare-lenta.wav' },
  { id: 'pulso', title: 'Pulso urbano', subtitle: 'Batida marcada, pausa e mudança de andamento', url: '/samples/pulso-urbano.wav' },
  { id: 'ferro', title: 'Ferro', subtitle: 'Guitarras distorcidas e bombo duplo (pesado)', url: '/samples/ferro.wav' },
  { id: 'sincronia', title: 'Teste de sincronia', subtitle: 'Cliques a cada 0,5 s a partir de 1 s', url: '/samples/sincronia.wav' },
  { id: 'silencio', title: 'Silêncio', subtitle: 'Faixa silenciosa de 6 s', url: '/samples/silencio.wav' },
];

/**
 * Letra original escrita para este projeto, para usar sobre o instrumental «Maré lenta»
 * (alternativa documentada: uma base instrumental, com e sem letra introduzida).
 */
export const SAMPLE_LYRICS = `Ao fim da tarde o sol desce devagar
sobre a areia quente da costa
trago nas mãos a luz dourada
e um abraço de casa

Volto pelo caminho do rio
com saudade do calor do dia
e a memória do mar
ainda acesa na pele`;

export interface PhotoSample {
  id: string;
  title: string;
  url: string;
  description: string;
}

export const PHOTO_SAMPLES: PhotoSample[] = [
  { id: 'costa', title: 'Costa ao entardecer', url: '/samples/costa-entardecer.png', description: 'fim de tarde na costa algarvia' },
  { id: 'cidade', title: 'Cidade à noite', url: '/samples/cidade-noite.png', description: 'noite numa cidade com janelas acesas' },
  { id: 'nevoeiro', title: 'Nevoeiro na serra', url: '/samples/nevoeiro-serra.png', description: 'manhã de nevoeiro na serra' },
];
