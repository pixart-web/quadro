import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AudioPlayer } from '../audio/player';
import { analyzeInWorker, CancelledError, decodeAudio } from '../analysis/pipeline';
import { formatDuration, validateAudioFile } from '../analysis/validate';
import { LIMITS, PAINT } from '../config';
import { downloadBlob, safeFileName } from '../export/download';
import { detectVideoSupport, exportPng, exportVideo, type VideoSupport } from '../export/painting';
import { readText } from '../interpret/lexicon';
import { MODE_NAMES, PAINT_MOODS, PITCH_NAMES, SCHEME_LABELS } from '../interpret/moods';
import { PaintingRenderer } from '../painting/painter';
import { buildPaintingPlan, STYLE_INFO } from '../painting/plan';
import { AUDIO_SAMPLES, SAMPLE_LYRICS, type AudioSample } from '../samples';
import type { AudioAnalysis, Gesture, PaintingPlan, PaintMood, PaintStyle, PaletteScheme, TextReading } from '../types';
import { Accordion, EditorialTitle, Transport, pct, usePlayerKeys } from './common';

type Status =
  | { kind: 'empty' }
  | { kind: 'loading'; stage: string; progress: number }
  | { kind: 'ready' }
  | { kind: 'error'; message: string };

interface Track {
  name: string;
  subtitle: string;
}

interface SyncStats {
  samples: number;
  meanMs: number;
  maxMs: number;
  frames: number;
}

declare global {
  interface Window {
    __tonebrush?: Record<string, unknown>;
  }
}

export function MusicView({ active, registerImport }: { active: boolean; registerImport: (fn: () => void) => void }) {
  const [status, setStatus] = useState<Status>({ kind: 'empty' });
  const [track, setTrack] = useState<Track | null>(null);
  const [analysis, setAnalysis] = useState<AudioAnalysis | null>(null);
  const [buffer, setBuffer] = useState<AudioBuffer | null>(null);
  const [seed, setSeed] = useState(1);
  const [lyricsDraft, setLyricsDraft] = useState('');
  const [lyrics, setLyrics] = useState<TextReading | null>(null);
  const [appliedLyrics, setAppliedLyrics] = useState('');
  const [mood, setMood] = useState<PaintMood | null>(null);
  const [scheme, setScheme] = useState<PaletteScheme>('auto');
  const [gesture, setGesture] = useState<Gesture>('maos');
  const [style, setStyle] = useState<PaintStyle>('auto');
  const [player, setPlayer] = useState<AudioPlayer | null>(null);
  const [dragging, setDragging] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [videoSupport, setVideoSupport] = useState<VideoSupport | null>(null);
  const [exporting, setExporting] = useState<{ kind: 'png' | 'video'; progress: number } | null>(null);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const loadAbort = useRef<AbortController | null>(null);
  const exportAbort = useRef<AbortController | null>(null);
  const rendererRef = useRef<PaintingRenderer | null>(null);
  const syncRef = useRef<SyncStats>({ samples: 0, meanMs: 0, maxMs: 0, frames: 0 });
  const seekGuard = useRef(0);

  // leitor criado após interação/primeiro uso (o AudioContext só arranca com gesto do utilizador)
  const ensurePlayer = useCallback(() => {
    if (player) return player;
    const p = new AudioPlayer();
    setPlayer(p);
    return p;
  }, [player]);

  useEffect(() => () => player?.dispose(), [player]);
  useEffect(() => {
    if (!active) player?.pause();
  }, [active, player]);
  usePlayerKeys(player, active);

  useEffect(() => {
    registerImport(() => fileRef.current?.click());
  }, [registerImport]);

  /* ---------------- plano (determinístico) ---------------- */
  const plan: PaintingPlan | null = useMemo(() => {
    if (!analysis) return null;
    return buildPaintingPlan(analysis, { seed, lyrics, mood, scheme, gesture, style });
  }, [analysis, seed, lyrics, mood, scheme, gesture, style]);

  useEffect(() => {
    rendererRef.current?.dispose();
    rendererRef.current = null;
    if (!plan) return;
    const c = canvasRef.current;
    if (!c) return;
    rendererRef.current = new PaintingRenderer(plan, c.width, c.height);
    syncRef.current = { samples: 0, meanMs: 0, maxMs: 0, frames: 0 };
  }, [plan]);

  /* ---------------- ciclo de desenho: tempo = posição do áudio ---------------- */
  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !active) return;
    const ctx = c.getContext('2d', { alpha: false });
    if (!ctx) return;
    let raf = 0;
    let lastState = player?.state;
    const offChange = player?.onChange(() => {
      // após procura/retoma não se mede o desvio no primeiro fotograma (os gestos aparecem de uma vez)
      seekGuard.current = 2;
      lastState = player?.state;
    });
    const loop = () => {
      const r = rendererRef.current;
      if (r && player) {
        const T = player.position;
        const info = r.renderAt(ctx, T);
        if (player.state === 'playing' && lastState === 'playing') {
          const s = syncRef.current;
          s.frames++;
          if (seekGuard.current > 0) seekGuard.current--;
          else
            for (const ev of info.started) {
              const lag = (T - ev.t) * 1000;
              s.samples++;
              s.meanMs += (lag - s.meanMs) / s.samples;
              s.maxMs = Math.max(s.maxMs, lag);
            }
        }
      } else if (!r) {
        // papel vazio
        ctx.fillStyle = '#efe7da';
        ctx.fillRect(0, 0, c.width, c.height);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      offChange?.();
    };
  }, [player, active, plan]);

  // utilitários de verificação (sincronização e reinício fiel), usados nos testes no navegador
  useEffect(() => {
    window.__tonebrush = {
      ...(window.__tonebrush ?? {}),
      sync: () => ({ ...syncRef.current }),
      resetSync: () => (syncRef.current = { samples: 0, meanMs: 0, maxMs: 0, frames: 0 }),
      plan: () => plan,
      position: () => player?.position ?? null,
      /**
       * Mede o desvio com um ciclo por temporizador (~16 ms) que executa o mesmo caminho de desenho.
       * Útil quando o separador está em segundo plano e o requestAnimationFrame não corre.
       */
      measureSync: (seconds: number) =>
        new Promise((resolve) => {
          const c = canvasRef.current;
          const r = rendererRef.current;
          if (!c || !r || !player) return resolve(null);
          const ctx = c.getContext('2d', { alpha: false })!;
          const lags: number[] = [];
          const ticks: number[] = [];
          const t0 = performance.now();
          let skip = 1;
          const step = () => {
            const s = performance.now();
            const T = player.position;
            const info = r.renderAt(ctx, T);
            ticks.push(performance.now() - s);
            if (player.state === 'playing') {
              if (skip > 0) skip--;
              else for (const ev of info.started) lags.push((T - ev.t) * 1000);
            }
            if (performance.now() - t0 < seconds * 1000 && player.state === 'playing') setTimeout(step, 16);
            else {
              lags.sort((a, b) => a - b);
              resolve({
                events: lags.length,
                meanMs: lags.reduce((a, b) => a + b, 0) / Math.max(1, lags.length),
                p95Ms: lags[Math.floor(lags.length * 0.95)] ?? 0,
                maxMs: lags.at(-1) ?? 0,
                meanRenderMs: ticks.reduce((a, b) => a + b, 0) / ticks.length,
                outputLatencyMs: player.outputLatency * 1000,
              });
            }
          };
          step();
        }),
      /** Compara o quadro no instante T obtido por procura com o obtido por pintura linear desde o início. */
      verifyReconstruction: (T: number) => {
        if (!plan || !canvasRef.current) return null;
        const w = 400;
        const h = 250;
        const mk = () => {
          const cv = document.createElement('canvas');
          cv.width = w;
          cv.height = h;
          return cv;
        };
        const a = mk();
        const b = mk();
        const ra = new PaintingRenderer(plan, w, h);
        // linear: avança em passos de 1/30 s como na reprodução
        for (let t = 0; t <= T; t += 1 / 30) ra.renderAt(a.getContext('2d')!, t);
        ra.renderAt(a.getContext('2d')!, T);
        const rb = new PaintingRenderer(plan, w, h);
        rb.renderAt(b.getContext('2d')!, plan.duration); // vai ao fim
        rb.renderAt(b.getContext('2d')!, T); // recua por pontos intermédios
        const da = a.getContext('2d')!.getImageData(0, 0, w, h).data;
        const db = b.getContext('2d')!.getImageData(0, 0, w, h).data;
        let diff = 0;
        for (let i = 0; i < da.length; i++) diff = Math.max(diff, Math.abs(da[i] - db[i]));
        ra.dispose();
        rb.dispose();
        return { maxChannelDiff: diff, events: plan.events.filter((e) => e.t <= T).length };
      },
    };
  }, [plan, player]);

  /* ---------------- carregamento ---------------- */
  const load = useCallback(
    async (source: File | AudioSample) => {
      loadAbort.current?.abort();
      exportAbort.current?.abort();
      const ac = new AbortController();
      loadAbort.current = ac;
      const p = ensurePlayer();
      p.pause();
      p.load(null);
      setAnalysis(null);
      setBuffer(null);
      setNotice(null);
      setMenuOpen(false);
      const isFile = source instanceof File;
      const name = isFile ? source.name.replace(/\.[^.]+$/, '') : source.title;
      setTrack({ name, subtitle: isFile ? 'Local file' : 'Demo track' });
      if (isFile) {
        const err = validateAudioFile(source);
        if (err) {
          setStatus({ kind: 'error', message: err });
          return;
        }
      }
      try {
        setStatus({ kind: 'loading', stage: 'Reading the file', progress: 0.02 });
        const data = isFile ? await source.arrayBuffer() : await fetch(source.url, { signal: ac.signal }).then((r) => {
          if (!r.ok) throw new Error('Could not open the demo track.');
          return r.arrayBuffer();
        });
        if (ac.signal.aborted) throw new CancelledError();
        setStatus({ kind: 'loading', stage: 'Decoding the audio', progress: 0.06 });
        const buf = await decodeAudio(data, ac.signal);
        setStatus({ kind: 'loading', stage: 'Analysing', progress: 0.1 });
        const result = await analyzeInWorker(buf, (v, stage) => setStatus({ kind: 'loading', stage, progress: 0.1 + v * 0.85 }), ac.signal);
        if (ac.signal.aborted) throw new CancelledError();
        setStatus({ kind: 'loading', stage: 'Composing the painting plan', progress: 0.97 });
        p.load(buf);
        setBuffer(buf);
        setAnalysis(result);
        setStatus({ kind: 'ready' });
        if (result.isSilent) setNotice({ text: 'The track is silent: there is no sound to paint, so the canvas stays blank.' });
      } catch (err) {
        if (err instanceof CancelledError || ac.signal.aborted) return;
        setStatus({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
      }
    },
    [ensurePlayer],
  );

  const cancelLoad = () => {
    loadAbort.current?.abort();
    setStatus({ kind: 'empty' });
    setTrack(null);
  };

  useEffect(() => () => {
    loadAbort.current?.abort();
    exportAbort.current?.abort();
    rendererRef.current?.dispose();
  }, []);

  /* ---------------- exportação ---------------- */
  useEffect(() => {
    if (menuOpen && !videoSupport) void detectVideoSupport().then(setVideoSupport);
  }, [menuOpen, videoSupport]);

  const doPng = async () => {
    if (!plan || !track) return;
    setMenuOpen(false);
    setExporting({ kind: 'png', progress: 0 });
    try {
      const blob = await exportPng(plan);
      downloadBlob(blob, `${safeFileName(track.name)}-painting.png`);
      setNotice({ text: `PNG exported (${Math.round(PAINT.baseWidth * PAINT.pngScale)}×${Math.round(PAINT.baseHeight * PAINT.pngScale)} px, final painting without controls).` });
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : String(err), error: true });
    } finally {
      setExporting(null);
    }
  };

  const doVideo = async () => {
    if (!plan || !buffer || !track) return;
    setMenuOpen(false);
    const ac = new AbortController();
    exportAbort.current = ac;
    setExporting({ kind: 'video', progress: 0 });
    try {
      const res = await exportVideo(plan, buffer, (v) => setExporting({ kind: 'video', progress: v }), ac.signal);
      downloadBlob(res.blob, `${safeFileName(track.name)}-timelapse.${res.extension}`);
      setNotice({ text: `Video exported as ${res.label}, ${formatDuration(res.duration)}, ${(res.blob.size / 1024 / 1024).toFixed(1)} MB.` });
    } catch (err) {
      if (err instanceof CancelledError || ac.signal.aborted) setNotice({ text: 'Video export cancelled. You can try again at any time.' });
      else setNotice({ text: `Could not export the video: ${err instanceof Error ? err.message : String(err)} The PNG is still available.`, error: true });
    } finally {
      exportAbort.current = null;
      setExporting(null);
    }
  };

  /* ---------------- arrastar e largar ---------------- */
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files?.[0];
    if (f) void load(f);
  };

  const ready = status.kind === 'ready' && !!plan;
  const duration = buffer?.duration ?? 0;
  const applyLyrics = () => {
    setLyrics(lyricsDraft.trim() ? readText(lyricsDraft) : null);
    setAppliedLyrics(lyricsDraft.trim());
  };
  const lyricsDirty = lyricsDraft.trim() !== appliedLyrics;

  return (
    <>
      <aside className="side" aria-label="Track and settings">
        <div className="side-head">
          <p className="eyebrow">Track</p>
          <EditorialTitle text={track?.name ?? 'No track'} />
          <p className="subtitle">{track ? track.subtitle : 'Import an MP3 or WAV, or pick an example.'}</p>
          <hr className="rule" />
        </div>
        <div className="side-rest">
          <Accordion title="Painting" defaultOpen>
            <span className="field-label" id="style-label">
              Style
            </span>
            <div className="chips" role="radiogroup" aria-labelledby="style-label">
              {(
                [
                  ['auto', 'Automatic'],
                  ['abstrato', 'Abstract'],
                  ['pontilhismo', 'Pointillism'],
                  ['caligrafico', 'Calligraphic'],
                  ['campos', 'Colour fields'],
                  ['pesado', 'Heavy'],
                ] as [PaintStyle, string][]
              ).map(([id, label]) => (
                <button key={id} type="button" role="radio" className="chip" aria-checked={style === id} onClick={() => setStyle(id)} title={id === 'auto' ? 'Chosen by analysing the track' : STYLE_INFO[id].description}>
                  {label}
                </button>
              ))}
            </div>
            {(plan?.style ?? style) === 'abstrato' && (
              <>
                <span className="field-label" id="gesture-label">
                  Gesture
                </span>
                <div className="chips" role="radiogroup" aria-labelledby="gesture-label">
                  {(
                    [
                      ['maos', 'Fingers'],
                      ['pincel', 'Brush'],
                    ] as [Gesture, string][]
                  ).map(([id, label]) => (
                    <button key={id} type="button" role="radio" className="chip" aria-checked={gesture === id} onClick={() => setGesture(id)}>
                      {label}
                    </button>
                  ))}
                </div>
              </>
            )}
            <span className="field-label" id="scheme-label">
              Palette
            </span>
            <div className="chips" role="radiogroup" aria-labelledby="scheme-label">
              {(
                [
                  ['auto', 'Automatic'],
                  ['harmonica', 'Harmonic'],
                  ['pb', 'Black and white'],
                  ['multicor', 'Multicolour'],
                  ['sombria', 'Sombre'],
                ] as [PaletteScheme, string][]
              ).map(([id, label]) => (
                <button key={id} type="button" role="radio" className="chip" aria-checked={scheme === id} onClick={() => setScheme(id)}>
                  {label}
                </button>
              ))}
            </div>
            <p className="note">
              {plan && style === 'auto' ? `Style: ${STYLE_INFO[plan.style].label.toLowerCase()} — ${STYLE_INFO[plan.style].description}. ` : ''}
              {plan && scheme === 'auto'
                ? `Palette: ${SCHEME_LABELS[plan.scheme].toLowerCase()}. `
                : ''}
              {plan && (style === 'auto' || scheme === 'auto') ? 'Automatic choices made by analysing the track. ' : ''}
              The painting follows the music and is only complete on the last note.
            </p>
          </Accordion>
          <Accordion title="Lyrics and mood">
            <label className="field-label" htmlFor="lyrics">
              Lyrics (optional)
            </label>
            <textarea id="lyrics" value={lyricsDraft} onChange={(e) => setLyricsDraft(e.target.value)} placeholder="Paste the song lyrics here…" />
            <div className="row">
              <button type="button" className="btn small" onClick={applyLyrics} disabled={!lyricsDirty}>
                Apply lyrics
              </button>
              <button type="button" className="linkish" onClick={() => setLyricsDraft(SAMPLE_LYRICS)}>
                Use sample lyrics
              </button>
              {lyricsDraft && (
                <button
                  type="button"
                  className="linkish"
                  onClick={() => {
                    setLyricsDraft('');
                    setLyrics(null);
                    setAppliedLyrics('');
                  }}
                >
                  Clear
                </button>
              )}
            </div>
            <p className="note">Local lexicon-based reading: only recognised words adjust temperature, light and saturation. The composition of the painting does not change.</p>
            <span className="field-label" id="mood-label">
              Desired mood (optional)
            </span>
            <div className="chips" role="radiogroup" aria-labelledby="mood-label">
              <button type="button" role="radio" className="chip" aria-checked={mood === null} onClick={() => setMood(null)}>
                None
              </button>
              {PAINT_MOODS.map((m) => (
                <button key={m.id} type="button" role="radio" className="chip" aria-checked={mood === m.id} onClick={() => setMood(m.id)} title={m.description}>
                  {m.label}
                </button>
              ))}
            </div>
          </Accordion>
          <Accordion title="Reading and influences" defaultOpen={false}>
            {plan && analysis ? (
              <div className="sources">
                <h4>Signals extracted from the audio</h4>
                <ul>
                  {plan.influences.audio.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
                <h4>Lyrics provided</h4>
                {lyrics?.provided ? (
                  <>
                    <ul>
                      {plan.influences.lyrics.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                    <div>
                      {lyrics.matches.map((m) => (
                        <span key={m.word} className="word" title={m.note}>
                          {m.word}
                          {m.count > 1 ? ` ×${m.count}` : ''} · {m.note}
                        </span>
                      ))}
                    </div>
                  </>
                ) : (
                  <p className="note">No lyrics — the palette comes from the audio alone.</p>
                )}
                <h4>Chosen mood</h4>
                {plan.influences.mood.length ? <p style={{ margin: 0 }}>{plan.influences.mood[0]}</p> : <p className="note">None.</p>}
              </div>
            ) : (
              <p className="note">Available once a track has been analysed.</p>
            )}
          </Accordion>
          <Accordion title="Analysis">
            {analysis ? (
              <dl className="facts">
                <dt>Duration</dt>
                <dd>{formatDuration(analysis.duration)}</dd>
                <dt>Tempo</dt>
                <dd>
                  {analysis.tempo.bpm ? `${Math.round(analysis.tempo.bpm)} BPM` : 'no clear pulse'} <span className="conf">({pct(analysis.tempo.confidence)})</span>
                </dd>
                <dt>Tempo change</dt>
                <dd>{analysis.tempo.changes ? `yes (${[...new Set(analysis.tempo.local.map((l) => Math.round(l.bpm)))].join(' → ')} BPM)` : 'not detected'}</dd>
                <dt>Rhythmic events</dt>
                <dd>
                  {analysis.onsets.length} <span className="conf">({analysis.stats.onsetRate.toFixed(1)}/s)</span>
                </dd>
                <dt>Tonal content</dt>
                <dd>{pct(analysis.tonalness)}</dd>
                <dt>Estimated key</dt>
                <dd>
                  {analysis.isSilent ? '—' : `${PITCH_NAMES[analysis.key.tonic]} ${MODE_NAMES[analysis.key.mode]}`} <span className="conf">({pct(analysis.key.confidence)})</span>
                </dd>
                <dt>Sections</dt>
                <dd>{analysis.sections.map((s) => formatDuration(s.start)).join(' · ')}</dd>
                <dt>Silences</dt>
                <dd>{analysis.silences.length}</dd>
                <dt>Gestures in the plan</dt>
                <dd>{plan?.events.length ?? 0}</dd>
              </dl>
            ) : (
              <p className="note">No analysis yet.</p>
            )}
            <p className="note">Percentages in brackets show how confident each estimate is.</p>
          </Accordion>
          <Accordion title="Examples and seed" defaultOpen>
            <ul className="sample-list">
              {AUDIO_SAMPLES.map((s) => (
                <li key={s.id}>
                  <button type="button" onClick={() => void load(s)}>
                    <strong>{s.title}</strong>
                    <span>{s.subtitle}</span>
                  </button>
                </li>
              ))}
            </ul>
            <label className="field-label" htmlFor="seed">
              Seed
            </label>
            <div className="row" style={{ marginTop: 0 }}>
              <input id="seed" type="number" min={0} value={seed} onChange={(e) => setSeed(Math.max(0, Math.floor(Number(e.target.value) || 0)))} style={{ width: 120 }} />
              <button type="button" className="btn small ghost" onClick={() => setSeed(Math.floor(Math.random() * 100000))}>
                New seed
              </button>
            </div>
            <p className="note">
              Limits: {formatDuration(LIMITS.maxAudioSeconds)} and {Math.round(LIMITS.maxAudioBytes / 1024 / 1024)} MB. Formats: MP3, WAV. Everything is analysed on this device.
            </p>
          </Accordion>
        </div>
      </aside>

      <section className="stage-col" aria-label="Painting">
        <div
          className={`stage${dragging ? ' dragging' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <canvas ref={canvasRef} width={PAINT.baseWidth} height={PAINT.baseHeight} role="img" aria-label={ready ? `Painting generated from ${track?.name}` : 'Blank canvas'} />
          {status.kind === 'empty' && (
            <div className="overlay empty">
              <h2>Drop an MP3 or WAV here</h2>
              <p>The track is analysed locally and painted in sync with playback.</p>
              <div className="row" style={{ justifyContent: 'center' }}>
                <button type="button" className="btn small" onClick={() => fileRef.current?.click()}>
                  Choose file
                </button>
                <button type="button" className="btn small ghost" onClick={() => void load(AUDIO_SAMPLES[0])}>
                  Play “{AUDIO_SAMPLES[0].title}”
                </button>
                <button type="button" className="btn small ghost" onClick={() => void load(AUDIO_SAMPLES[1])}>
                  Play “{AUDIO_SAMPLES[1].title}”
                </button>
              </div>
            </div>
          )}
          {status.kind === 'loading' && (
            <div className="overlay" role="status" aria-live="polite">
              <h2>{status.stage}…</h2>
              <div className="progress" aria-hidden>
                <span style={{ width: `${Math.round(status.progress * 100)}%` }} />
              </div>
              <span className="stage-label">{Math.round(status.progress * 100)}%</span>
              <button type="button" className="linkish" onClick={cancelLoad}>
                Cancel
              </button>
            </div>
          )}
          {status.kind === 'error' && (
            <div className="overlay error" role="alert">
              <h2>This track could not be used</h2>
              <p>{status.message}</p>
              <div className="row" style={{ justifyContent: 'center' }}>
                <button type="button" className="btn small" onClick={() => fileRef.current?.click()}>
                  Choose another file
                </button>
              </div>
            </div>
          )}
        </div>

        <Transport player={player} duration={duration} enabled={ready} label="Music → Painting">
          <div className="menu-wrap">
            <button type="button" className="btn" disabled={!ready || !!exporting} aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}>
              Export
            </button>
            {menuOpen && (
              <div className="menu" role="menu" onKeyDown={(e) => e.key === 'Escape' && setMenuOpen(false)}>
                <button type="button" role="menuitem" onClick={doPng} autoFocus>
                  Final painting (PNG)
                  <small>Finished state, without controls</small>
                </button>
                <button type="button" role="menuitem" onClick={doVideo} disabled={!videoSupport?.supported}>
                  Time-lapse video
                  <small>{videoSupport ? (videoSupport.supported ? `${videoSupport.label}, with the original track` : videoSupport.reason) : 'Checking supported formats…'}</small>
                </button>
              </div>
            )}
          </div>
        </Transport>

        {exporting && (
          <div className="toast export-progress" role="status" aria-live="polite">
            <span>{exporting.kind === 'png' ? 'Generating the PNG…' : `Generating the video… ${Math.round(exporting.progress * 100)}%`}</span>
            {exporting.kind === 'video' && (
              <>
                <div className="progress" aria-hidden>
                  <span style={{ width: `${Math.round(exporting.progress * 100)}%` }} />
                </div>
                <button type="button" className="btn small" onClick={() => exportAbort.current?.abort()}>
                  Cancel
                </button>
              </>
            )}
          </div>
        )}
        {notice && !exporting && (
          <p className={`toast${notice.error ? ' error' : ''}`} role={notice.error ? 'alert' : 'status'}>
            {notice.text}
          </p>
        )}
        <input
          ref={fileRef}
          type="file"
          accept=".mp3,.wav,audio/mpeg,audio/wav"
          className="visually-hidden"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void load(f);
          }}
        />
      </section>
    </>
  );
}
