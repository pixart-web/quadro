import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AudioPlayer } from '../audio/player';
import { CancelledError } from '../analysis/pipeline';
import { validateImageFile } from '../analysis/validate';
import { composePiece } from '../compose/compose';
import { deriveMusicParams } from '../compose/rules';
import { renderPiece } from '../compose/synth';
import { downloadBlob, safeFileName } from '../export/download';
import { audioBufferToWav } from '../export/wav';
import { readText } from '../interpret/lexicon';
import { MUSIC_MOODS } from '../interpret/moods';
import { analyzePhoto, loadImage } from '../photo/pipeline';
import { PHOTO_SAMPLES, type PhotoSample } from '../samples';
import type { MusicMood, MusicPlan, PhotoFeatures, TextReading } from '../types';
import { Accordion, EditorialTitle, Transport, pct, usePlayerKeys } from './common';

type Status = { kind: 'empty' } | { kind: 'busy'; stage: string } | { kind: 'ready' } | { kind: 'error'; message: string };

const VOICE_COLORS: Record<string, string> = {
  pluck: '#1c3cbf',
  bell: '#c98a2b',
  warmPad: 'rgba(196,120,80,0.35)',
  glassPad: 'rgba(80,130,170,0.35)',
  bass: '#3d3a35',
  arp: 'rgba(28,60,191,0.45)',
  drone: 'rgba(120,40,30,0.3)',
};

function PianoRoll({ plan, player }: { plan: MusicPlan | null; player: AudioPlayer | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = c.clientWidth;
      const h = c.clientHeight;
      if (c.width !== Math.round(w * dpr)) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (plan && plan.notes.length) {
        const lo = Math.min(...plan.notes.map((n) => n.midi)) - 1;
        const hi = Math.max(...plan.notes.map((n) => n.midi)) + 1;
        const y = (m: number) => h - 14 - ((m - lo) / (hi - lo)) * (h - 20);
        ctx.font = '11px system-ui, sans-serif';
        for (const s of plan.sections) {
          const x = (s.start / plan.duration) * w;
          ctx.fillStyle = '#cfc8bb';
          ctx.fillRect(x, 0, 1, h);
          ctx.fillStyle = '#6d675d';
          ctx.fillText(s.name, x + 4, h - 2);
        }
        for (const n of plan.notes) {
          ctx.fillStyle = VOICE_COLORS[n.voice] ?? '#333';
          const x = (n.t / plan.duration) * w;
          const wd = Math.max(2, (n.dur / plan.duration) * w);
          ctx.globalAlpha = 0.35 + n.vel * 0.65;
          ctx.fillRect(x, y(n.midi) - 1.5, wd, 3);
        }
        ctx.globalAlpha = 1;
        if (player) {
          const x = (player.position / plan.duration) * w;
          ctx.fillStyle = '#1c1b19';
          ctx.fillRect(x, 0, 1.5, h - 12);
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [plan, player]);
  return <canvas ref={ref} className="roll" role="img" aria-label={plan ? `Score: ${plan.notes.length} notes in ${plan.sections.length} sections` : 'Empty score'} />;
}

export function PhotoView({ active, registerImport }: { active: boolean; registerImport: (fn: () => void) => void }) {
  const [status, setStatus] = useState<Status>({ kind: 'empty' });
  const [photo, setPhoto] = useState<{ name: string; url: string; isFile: boolean; sampleId?: string } | null>(null);
  const [features, setFeatures] = useState<PhotoFeatures | null>(null);
  const [mood, setMood] = useState<MusicMood>('serena');
  const [descDraft, setDescDraft] = useState('');
  const [desc, setDesc] = useState<TextReading | null>(null);
  const [appliedDesc, setAppliedDesc] = useState('');
  const [seed, setSeed] = useState(1);
  const [player, setPlayer] = useState<AudioPlayer | null>(null);
  const [rendered, setRendered] = useState<AudioBuffer | null>(null);
  const [dragging, setDragging] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const loadAbort = useRef<AbortController | null>(null);
  const synthAbort = useRef<AbortController | null>(null);
  const objectUrl = useRef<string | null>(null);

  useEffect(() => registerImport(() => fileRef.current?.click()), [registerImport]);
  useEffect(() => {
    if (!active) player?.pause();
  }, [active, player]);
  useEffect(() => () => player?.dispose(), [player]);
  usePlayerKeys(player, active);
  useEffect(
    () => () => {
      loadAbort.current?.abort();
      synthAbort.current?.abort();
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    },
    [],
  );

  const ensurePlayer = useCallback(() => {
    if (player) return player;
    const p = new AudioPlayer();
    setPlayer(p);
    return p;
  }, [player]);

  const load = useCallback(
    async (source: File | PhotoSample) => {
      loadAbort.current?.abort();
      synthAbort.current?.abort();
      const ac = new AbortController();
      loadAbort.current = ac;
      const p = ensurePlayer();
      p.pause();
      p.load(null);
      setRendered(null);
      setFeatures(null);
      setNotice(null);
      if (objectUrl.current) {
        URL.revokeObjectURL(objectUrl.current);
        objectUrl.current = null;
      }
      const isFile = source instanceof File;
      if (isFile) {
        const err = validateImageFile(source);
        if (err) {
          setPhoto(null);
          setStatus({ kind: 'error', message: err });
          return;
        }
      }
      const url = isFile ? URL.createObjectURL(source) : source.url;
      if (isFile) objectUrl.current = url;
      const name = isFile ? source.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ') : source.title;
      setPhoto({ name, url, isFile, sampleId: isFile ? undefined : source.id });
      if (!isFile) {
        setDescDraft(source.description);
        setDesc(readText(source.description));
        setAppliedDesc(source.description);
      }
      try {
        setStatus({ kind: 'busy', stage: 'Reading the photo' });
        const img = await loadImage(url, ac.signal);
        setStatus({ kind: 'busy', stage: 'Analysing light, colour and shapes' });
        const f = await analyzePhoto(img, ac.signal);
        if (ac.signal.aborted) throw new CancelledError();
        setFeatures(f);
      } catch (err) {
        if (err instanceof CancelledError || ac.signal.aborted) return;
        setStatus({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
      }
    },
    [ensurePlayer],
  );

  const params = useMemo(() => (features ? deriveMusicParams(features, mood, desc) : null), [features, mood, desc]);
  const plan = useMemo(() => (params ? composePiece(params, seed) : null), [params, seed]);

  // síntese sempre que o plano muda (fotografia, ambiente, descrição ou semente)
  useEffect(() => {
    if (!plan || !params || !player) return;
    synthAbort.current?.abort();
    const ac = new AbortController();
    synthAbort.current = ac;
    const wasPlaying = player.state === 'playing';
    player.pause();
    setStatus({ kind: 'busy', stage: 'Synthesising the piece' });
    // pequeno atraso: alterações seguidas (fotografia → descrição → ambiente) geram uma só síntese
    new Promise<void>((resolve, reject) => {
      const id = setTimeout(resolve, 180);
      ac.signal.addEventListener('abort', () => {
        clearTimeout(id);
        reject(new CancelledError());
      });
    })
      .then(() => renderPiece(plan, params, ac.signal))
      .then((buf) => {
        if (ac.signal.aborted) return;
        player.load(buf);
        setRendered(buf);
        setStatus({ kind: 'ready' });
        if (wasPlaying) void player.play();
      })
      .catch((err) => {
        if (ac.signal.aborted || err instanceof CancelledError) return;
        setStatus({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
      });
    return () => ac.abort();
  }, [plan, params, player]);

  useEffect(() => {
    window.__tonebrush = { ...(window.__tonebrush ?? {}), musicPlan: () => plan, musicParams: () => params, musicBuffer: () => rendered };
  }, [plan, params, rendered]);

  const exportWav = () => {
    if (!rendered || !photo) return;
    downloadBlob(audioBufferToWav(rendered), `${safeFileName(photo.name)}-${safeFileName(MUSIC_MOODS.find((m) => m.id === mood)?.label ?? mood)}-seed-${seed}.wav`);
    setNotice({ text: `WAV exported (${rendered.duration.toFixed(1)} s, ${rendered.sampleRate} Hz, stereo, 16-bit).` });
  };

  const applyDesc = () => {
    setDesc(descDraft.trim() ? readText(descDraft) : null);
    setAppliedDesc(descDraft.trim());
  };
  const ready = status.kind === 'ready' && !!rendered;

  return (
    <>
      <aside className="side" aria-label="Photo and settings">
        <div className="side-head">
          <p className="eyebrow">Photo</p>
          <EditorialTitle text={photo?.name ?? 'No photo'} />
          <p className="subtitle">{photo ? (photo.isFile ? 'Local file' : 'Demo photo') : 'Import a JPEG, PNG or WebP.'}</p>
          <hr className="rule" />
        </div>
        <div className="side-rest">
          <Accordion title="Mood and description" defaultOpen>
            <span className="field-label" id="music-mood">
              Mood
            </span>
            <div className="chips" role="radiogroup" aria-labelledby="music-mood">
              {MUSIC_MOODS.map((m) => (
                <button key={m.id} type="button" role="radio" className="chip" aria-checked={mood === m.id} onClick={() => setMood(m.id)} title={m.description}>
                  {m.label}
                </button>
              ))}
            </div>
            <label className="field-label" htmlFor="desc">
              What does the photo show? (optional)
            </label>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                applyDesc();
              }}
            >
              <input id="desc" type="text" value={descDraft} onChange={(e) => setDescDraft(e.target.value)} placeholder="for example, “late afternoon on the Algarve coast”" />
              <div className="row">
                <button type="submit" className="btn small" disabled={descDraft.trim() === appliedDesc}>
                  Apply
                </button>
                {descDraft && (
                  <button
                    type="button"
                    className="linkish"
                    onClick={() => {
                      setDescDraft('');
                      setDesc(null);
                      setAppliedDesc('');
                    }}
                  >
                    Clear
                  </button>
                )}
              </div>
            </form>
            <p className="basis" role="status">
              {params?.basis === 'visual+descrição' && desc
                ? `Reading based on the visual features and the description (${desc.matchedWords} ${desc.matchedWords === 1 ? 'recognised word' : 'recognised words'}${desc.matches.length ? `: ${desc.matches.map((m) => m.word).join(', ')}` : ''}).`
                : 'Reading based on visual features only.'}
            </p>
          </Accordion>
          <Accordion title="Musical decisions">
            {params ? (
              <ul className="decisions">
                {params.decisions.map((d) => (
                  <li key={d.aspect}>
                    <b>{d.aspect}:</b> {d.value}
                    <span>{d.because}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="note">Available once a photo has been analysed.</p>
            )}
          </Accordion>
          <Accordion title="Image reading">
            {features ? (
              <dl className="facts">
                <dt>Brightness</dt>
                <dd>{pct(features.luminance)}</dd>
                <dt>Contrast</dt>
                <dd>{pct(features.contrast)}</dd>
                <dt>Temperature</dt>
                <dd>{features.warmth > 0.05 ? 'warm' : features.warmth < -0.05 ? 'cool' : 'neutral'} ({features.warmth.toFixed(2)})</dd>
                <dt>Saturation</dt>
                <dd>{pct(features.saturation)}</dd>
                <dt>Hue spread</dt>
                <dd>{pct(features.hueSpread)}</dd>
                <dt>Texture</dt>
                <dd>{pct(features.texture)}</dd>
                <dt>Edge density</dt>
                <dd>{pct(features.edgeDensity)}</dd>
                <dt>Centre of shapes</dt>
                <dd>
                  {pct(features.edgeCenter.x)} × {pct(features.edgeCenter.y)}
                </dd>
                <dt>Lines</dt>
                <dd>{features.orientation > 0.15 ? 'horizontal' : features.orientation < -0.15 ? 'vertical' : 'mixed'}</dd>
              </dl>
            ) : (
              <p className="note">No analysis yet.</p>
            )}
          </Accordion>
          <Accordion title="Examples and seed" defaultOpen>
            <div className="thumbs">
              {PHOTO_SAMPLES.map((s) => (
                <button key={s.id} type="button" aria-pressed={photo?.sampleId === s.id} onClick={() => void load(s)} aria-label={s.title} title={s.title}>
                  <img src={s.url} alt="" />
                </button>
              ))}
            </div>
            <p className="note">Demo photos generated by code in this project (no third-party rights).</p>
            <label className="field-label" htmlFor="pseed">
              Seed
            </label>
            <input id="pseed" type="number" min={0} value={seed} onChange={(e) => setSeed(Math.max(0, Math.floor(Number(e.target.value) || 0)))} style={{ width: 120 }} />
            <p className="note">The same photo, mood, description and seed always produce the same notes.</p>
          </Accordion>
        </div>
      </aside>

      <section className="stage-col" aria-label="Photo and piece">
        <div
          className={`stage${dragging ? ' dragging' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const f = e.dataTransfer.files?.[0];
            if (f) void load(f);
          }}
        >
          {photo && <img className="photo" src={photo.url} alt={`Preview: ${photo.name}`} />}
          {status.kind === 'empty' && (
            <div className="overlay empty">
              <h2>Drop a photo here</h2>
              <p>The image is analysed on this device and is never sent to any service.</p>
              <div className="row" style={{ justifyContent: 'center' }}>
                <button type="button" className="btn small" onClick={() => fileRef.current?.click()}>
                  Choose photo
                </button>
                <button type="button" className="btn small ghost" onClick={() => void load(PHOTO_SAMPLES[0])}>
                  Try “{PHOTO_SAMPLES[0].title}”
                </button>
              </div>
            </div>
          )}
          {status.kind === 'busy' && (
            <div className="overlay" role="status" aria-live="polite">
              <h2>{status.stage}…</h2>
              {status.stage.startsWith('Synthesising') && <p>All voices are synthesised locally; this can take a few seconds.</p>}
            </div>
          )}
          {status.kind === 'error' && (
            <div className="overlay error" role="alert">
              <h2>This photo could not be used</h2>
              <p>{status.message}</p>
              <button type="button" className="btn small" onClick={() => fileRef.current?.click()}>
                Choose another
              </button>
            </div>
          )}
        </div>
        <PianoRoll plan={ready ? plan : null} player={player} />
        <Transport player={player} duration={rendered?.duration ?? 0} enabled={ready} label="Photo → Music">
          <button type="button" className="btn ghost" disabled={!ready} onClick={() => setSeed((s) => (s * 1103515245 + 12345 + Math.floor(Math.random() * 997)) % 100000)}>
            New variation
          </button>
          <button type="button" className="btn" disabled={!ready} onClick={exportWav}>
            Export WAV
          </button>
        </Transport>
        {notice && (
          <p className={`toast${notice.error ? ' error' : ''}`} role="status">
            {notice.text}
          </p>
        )}
        {plan && ready && (
          <p className="note">
            {plan.duration.toFixed(1)} s · {plan.bars} bars at {params?.tempo} BPM · {plan.notes.length} notes · seed {seed}
          </p>
        )}
        <input
          ref={fileRef}
          type="file"
          accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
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
