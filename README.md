<p align="center"><img src="public/brand/tonebrush-logo.png" alt="Tonebrush" width="400" /></p>

# Tonebrush — Music → Painting · Photo → Music

A web app that paints an abstract picture in sync with an audio track, and composes a short instrumental piece from a photo. Everything runs locally in the browser: no account, no keys, no AI services and no outside requests carrying the user's media.

## Requirements

- Node.js 20 or later (tested with Node 26)
- A recent browser (see “Browsers”)

## Install, run, build and test

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # type check + production build in dist/
npm run preview    # serve the build
npm test           # 27 tests (Vitest)
npm run samples    # regenerate the samples in public/samples (optional; already included)
```

> With npm ≥ 11 you may be asked to approve the `esbuild` install script: `npm install-scripts approve esbuild`.
>
> If `npm run dev` fails with “Cannot find native binding” (rolldown), npm skipped an optional dependency during install: run `npm ci` again.

## Formats and limits

| Path | Input | Limits (in `src/config.ts`) | Output |
|---|---|---|---|
| Music → Painting | MP3, WAV | 5 min, 50 MB | PNG 2400×1500; WebM video (VP9 + Opus) or MP4 (H.264 + AAC), depending on the browser |
| Photo → Music | JPEG, PNG, WebP | 25 MB | WAV 44.1 kHz, stereo, 16-bit |

## How it works

- **Audio analysis** (`src/analysis`, Web Worker): loudness curve, spectral brightness, relative spectral flux (robust to vibrato and pad beating), time-domain refined onsets, tempo by autocorrelation with confidence and local tempos (change detection), beats by dynamic programming, chroma with a long FFT → key with confidence, sections by checkerboard novelty, silences. The analysis runs in a worker that is terminated when you cancel or switch files.
- **Interpretation** (`src/interpret`): a local, visible lexicon (English and Portuguese). Lyrics and descriptions only change temperature, brightness and saturation; the interface shows the recognised words and keeps *signals from the audio*, *lyrics provided* and *chosen mood* apart. There is no automatic transcription in this version.
- **Painting plan** (`src/painting/plan.ts`): global composition (direction, focal points, negative space, layer order) kept separate from execution; a deterministic timeline of gestures in normalised coordinates — onsets mark entries, loudness sets scale/density, the key steers the pigment palette, sections shift the focus. Silence produces no gestures; the last gesture ends on the last note.
- **Styles** (“Painting” panel): *Abstract* (glazes, dry brush/fingers, charcoal), *Pointillism* (clusters of juxtaposed dots that land on the beats, with optical mixing of neighbours and complements), *Calligraphic* (a few ink strokes with flying white and lots of empty space), *Colour fields* (2–3 horizontal fields built up from glazes) and *Heavy* for rock, metal and goth (dark ground, palette-knife slashes, drips and sgraffito). *Automatic* chooses from the analysis: loud and distorted (high brightness and spectral flatness) → heavy; clear beat → pointillism; almost no attacks and steady dynamics → colour fields; sparse melody → calligraphic; anything else → abstract. All share the same sync, composition and end reveal.
- **Gesture and palette**: *Fingers* (default) paints with 3–4 finger grooves, no brush; *Brush* uses bristle strokes. Palettes: *Automatic* (chosen by the analysis — barely tonal → black and white; energetic and rhythmic → multicolour; otherwise → harmonic), *Harmonic*, *Black and white*, *Multicolour* and *Sombre* (black, blood red, bone, rust). Automatic uses sombre for the heavy style and black and white for calligraphic. Palette and lyrics never change the composition.
- **Pacing and reveal**: gestures are ~2.2× slower (`SLOW` in `plan.ts`) and fewer; value and contrast build over the track, and the last 15% (`FINALE`) is reserved for finishing accents on the main focal point, aligned with the attacks. The painting only matches the final result on the last note.
- **Drawing** (`src/painting/strokes.ts`, `painter.ts`): paper, glazes, dry brush and charcoal generated in code (Canvas 2D). Time always comes from the audio position (`AudioContext.currentTime`, compensating for output latency), never from the animation clock. Seeking back restores checkpoints and repaints up to the requested moment.
- **Photo → Music** (`src/photo`, `src/compose`): brightness, contrast, temperature, hue histogram, texture, edge density/distribution/orientation → explicit rules (tempo, register, dynamics, density, scale, instrumentation), shown in the interface with their reasons. Form: motif → development (sequence, inversion, diminution, fragmentation, breathing) → return → coda, 20–40 s. Synthesis with OfflineAudioContext (timbres and reverb generated in code).
- **Export** (`src/export`): PNG and video generated from the full timeline (not from the player position), with runtime encoder checks (WebCodecs via `mediabunny`), progress, cancellation and resource cleanup.

Keyboard: Space (play/pause), ← → (±5 s), Home (restart), M (mute); arrow keys switch tabs.

## Bundled examples (original, generated by `scripts/generate-samples.ts`)

- `mare-lenta.wav` (“Slow Tide”) — calm instrumental, no beat (D major)
- `pulso-urbano.wav` (“Urban Pulse”) — strong beat, a pause without beat and a tempo change 112 → 128 BPM
- `ferro.wav` (“Iron”) — distorted guitars, double kick, 144 BPM (heavy style)
- `sincronia.wav` + `sincronia.json` — 44 clicks at known times (every 0.5 s from 1 s)
- `silencio.wav` — silent track
- `costa-entardecer.png`, `cidade-noite.png`, `nevoeiro-serra.png` — synthetic photos
- Original sample lyrics (`src/samples.ts`) to use over “Slow Tide”: **chosen alternative** — a single instrumental base, with and without lyrics entered (there is no sung version).

## Third-party credits

- [Mediabunny](https://mediabunny.dev) (MPL-2.0).

## Browsers

| Browser | Status |
|---|---|
| Chromium (built-in browser pane of the Claude app, Windows 11) | **tested** — both paths, PNG/WebM/WAV export |
| Chrome / Edge ≥ 94 | expected to match Chromium (WebCodecs → WebM VP9 + Opus) |
| Firefox ≥ 130 | expected to work; video depends on that version's WebCodecs support — **not tested** |
| Safari ≥ 16.4 | analysis and painting expected; video should come out as MP4 if encoders are available — **not tested** |

If the browser has no video encoders, the Export menu shows the limitation and the PNG stays available.

## Known limitations

- The piece is synthesised in one go (OfflineAudioContext) and cannot be interrupted midway; on slow machines it takes a few seconds.
- Sync was measured with the browser pane in the background (timer loop ~30 Hz), not in the foreground with `requestAnimationFrame`.
- The lexicon is small and literal: it does not interpret metaphors or negations.
