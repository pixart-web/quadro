# Entretons — Música → Pintura · Fotografia → Música

Aplicação web (PT-PT) que pinta um quadro abstrato em sincronia com uma faixa de áudio e compõe uma pequena peça instrumental a partir de uma fotografia. Tudo corre localmente no navegador: sem conta, chaves, serviços de IA nem pedidos externos com os media do utilizador.

## Requisitos

- Node.js 20 ou superior (testado com Node 26.13.1, npm 11.20)
- Um navegador recente (ver «Navegadores»)

## Instalação, arranque, build e testes

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # verificação de tipos + build de produção em dist/
npm run preview    # serve o build
npm test           # 22 testes (Vitest)
npm run samples    # regenera as amostras em public/samples (opcional; já incluídas)
```

> Com npm ≥ 11 pode ser pedido para aprovar o script de instalação do `esbuild`: `npm install-scripts approve esbuild`.

## Formatos e limites

| Percurso | Entrada | Limites (em `src/config.ts`) | Saída |
|---|---|---|---|
| Música → Pintura | MP3, WAV | 5 min, 50 MB | PNG 2400×1500; vídeo WebM (VP9 + Opus) ou MP4 (H.264 + AAC), consoante o navegador |
| Fotografia → Música | JPEG, PNG, WebP | 25 MB | WAV 44,1 kHz, estéreo, 16 bits |

## Como funciona

- **Análise de áudio** (`src/analysis`, Web Worker): curva de intensidade, brilho espectral, fluxo espectral relativo (resistente a vibrato e batimentos de pads), onsets afinados no domínio do tempo, andamento por autocorrelação com confiança e andamentos locais (deteção de mudanças), batidas por programação dinâmica, croma com FFT longa → tonalidade com confiança, secções por novidade em xadrez, silêncios. A análise corre num worker que é terminado ao cancelar ou trocar de ficheiro.
- **Interpretação** (`src/interpret`): léxico local e visível (PT/EN). A letra e a descrição só alteram temperatura, luminosidade e saturação; a interface mostra as palavras reconhecidas e separa *sinais do áudio*, *letra fornecida* e *ambiente escolhido*. Não há transcrição automática nesta versão.
- **Plano de pintura** (`src/painting/plan.ts`): composição global (direção, focos, espaço negativo, ordem de camadas) separada da execução; cronologia determinística de gestos em coordenadas normalizadas — onsets marcam entradas, intensidade define escala/densidade, tonalidade orienta a paleta de pigmentos, secções deslocam o foco. Silêncio não gera gestos; o último gesto termina na última nota.
- **Gesto e paleta** (painel «Pintura»): *Mãos* (predefinido) pinta com os dedos — sulcos de 3–4 dedos, sem pincel — e mostra uma **mão 3D articulada** (Three.js/WebGL) que pinta com as polpas do indicador, médio e anelar: cinemática direta por falange (os dedos cedem ao pressionar e relaxam ao levantar), pulso que arrasta atrás do movimento, braço por cinemática inversa a partir de um ombro fora da tela, câmara em perspetiva (a mão cresce ao levantar-se), sombra projetada na tela e tinta nas pontas dos dedos. A trajetória é função do tempo do áudio (`src/painting/hand.ts`, `hand3d.ts`), por isso pausa, procura e vídeo coincidem. A mão aparece no vídeo, nunca no PNG; sem WebGL, a pintura continua sem a mão. *Pincel* mantém as pinceladas de cerdas. Paletas: *Automática* (escolhida pela análise — pouco tonal → preto e branco; enérgica e rítmica → multicor; caso contrário → harmónica), *Harmónica*, *Preto e branco* e *Multicor*. A paleta e a letra nunca alteram a composição.
- **Ritmo e revelação**: os gestos são ~2,2× mais lentos (`SLOW` em `plan.ts`) e menos numerosos; o valor e o contraste crescem ao longo da faixa e os últimos 15% (`FINALE`) estão reservados a acentos de acabamento no foco principal, alinhados com os ataques. O quadro só coincide com o resultado final na última nota.
- **Desenho** (`src/painting/strokes.ts`, `painter.ts`): papel, veladuras, pincel seco e carvão gerados em código (Canvas 2D). O tempo vem sempre da posição do áudio (`AudioContext.currentTime`, compensando a latência de saída), nunca do relógio de animação. Recuar restaura pontos intermédios e repinta até ao instante pedido.
- **Fotografia → Música** (`src/photo`, `src/compose`): luminosidade, contraste, temperatura, histograma de matiz, textura, densidade/distribuição/orientação de bordas → regras explícitas (andamento, registo, dinâmica, densidade, escala, instrumentação), mostradas na interface com a sua razão. Forma: motivo → desenvolvimento (sequência, inversão, diminuição, fragmentação, respiração) → regresso → encerramento, 20–40 s. Síntese com OfflineAudioContext (timbres e reverberação gerados em código).
- **Exportação** (`src/export`): PNG e vídeo gerados a partir da cronologia completa (com *Mãos*, o vídeo prolonga-se ~1,7 s em silêncio para a mão sair e o último fotograma coincidir com o PNG) (não da posição do leitor), com verificação de codificadores no runtime (WebCodecs via `mediabunny`), progresso, cancelamento e libertação de recursos.

Teclado: espaço (reproduzir/pausar), ← → (±5 s), Home (reiniciar), M (silenciar); setas alternam separadores.

## Exemplos incluídos (originais, gerados por `scripts/generate-samples.ts`)

- `mare-lenta.wav` — instrumental calmo, sem batida (Ré maior)
- `pulso-urbano.wav` — batida marcada, pausa sem batida e mudança de andamento 112 → 128 BPM
- `sincronia.wav` + `sincronia.json` — 44 cliques em tempos conhecidos (a cada 0,5 s a partir de 1 s)
- `silencio.wav` — faixa silenciosa
- `costa-entardecer.png`, `cidade-noite.png`, `nevoeiro-serra.png` — fotografias sintéticas
- Letra de exemplo original (`src/samples.ts`) para usar sobre «Maré lenta»: **alternativa adotada** — uma só base instrumental, com e sem letra introduzida (não há versão cantada).

## Créditos de terceiros

- Modelo de mão `public/models/hand-right.glb`: «generic-hand» do projeto [WebXR Input Profiles](https://github.com/immersive-web/webxr-input-profiles) (pacote `@webxr-input-profiles/assets` 1.0.20), © 2019 Amazon, licença MIT.
- [Three.js](https://threejs.org) (MIT) e [Mediabunny](https://mediabunny.dev) (MPL-2.0).

## Navegadores

| Navegador | Estado |
|---|---|
| Chromium (painel do navegador integrado da app Claude, Windows 11) | **testado** — ambos os percursos, exportação PNG/WebM/WAV |
| Chrome / Edge ≥ 94 | esperado igual ao Chromium (WebCodecs → WebM VP9 + Opus) |
| Firefox ≥ 130 | esperado funcional; vídeo depende do suporte WebCodecs da versão — **não testado** |
| Safari ≥ 16.4 | análise e pintura esperadas; vídeo deverá sair em MP4 se houver codificadores — **não testado** |

Se o navegador não tiver codificadores de vídeo, o menu Exportar mostra a limitação e o PNG continua disponível.

## Limitações conhecidas

- A síntese da peça é feita de uma vez (OfflineAudioContext) e não pode ser interrompida a meio; em máquinas lentas demora alguns segundos.
- A medição de sincronização foi feita com o painel do navegador em segundo plano (ciclo por temporizador ~30 Hz), não em primeiro plano com `requestAnimationFrame`.
- O léxico é pequeno e literal: não interpreta metáforas nem negações.
