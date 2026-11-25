import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { AudioPlayer } from '../audio/player';
import { formatDuration } from '../analysis/validate';

/* ---------------- ícones ---------------- */
const svg = { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };

export const IconPlay = () => (
  <svg {...svg} width={24} height={24} fill="currentColor" stroke="none">
    <path d="M8 5.5v13l11-6.5z" />
  </svg>
);
export const IconPause = () => (
  <svg {...svg} width={24} height={24} fill="currentColor" stroke="none">
    <rect x="6.5" y="5" width="3.6" height="14" rx="0.6" />
    <rect x="13.9" y="5" width="3.6" height="14" rx="0.6" />
  </svg>
);
export const IconRestart = () => (
  <svg {...svg}>
    <path d="M4.5 12a7.5 7.5 0 1 0 2.3-5.4" />
    <path d="M6.5 3.5v3.4h3.4" />
  </svg>
);
export const IconVolume = ({ muted }: { muted: boolean }) => (
  <svg {...svg}>
    <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
    {muted ? (
      <path d="M16 9.5l5 5M21 9.5l-5 5" />
    ) : (
      <>
        <path d="M15.5 9a4 4 0 0 1 0 6" />
        <path d="M18 6.5a7.5 7.5 0 0 1 0 11" />
      </>
    )}
  </svg>
);
export const IconPlus = () => (
  <svg {...svg} width={20} height={20}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);

/* ---------------- título editorial ---------------- */
export function EditorialTitle({ text }: { text: string }) {
  const words = text.trim().split(/\s+/);
  if (words.length < 2) return <h2 className="title">{text}</h2>;
  const last = words.pop();
  return (
    <h2 className="title">
      {words.join(' ')} <em>{last}</em>
    </h2>
  );
}

/* ---------------- acordeão ---------------- */
export function Accordion({ title, children, defaultOpen = false }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div className="acc">
      <button type="button" className="acc-head" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        <span>{title}</span>
        <IconPlus />
      </button>
      <div id={id} className="acc-body" hidden={!open}>
        {children}
      </div>
    </div>
  );
}

/* ---------------- relógio do leitor ---------------- */
/** Lê a posição do leitor (relógio de áudio) a cada fotograma, só para a barra e o tempo. */
export function usePlayerClock(player: AudioPlayer | null) {
  const [, force] = useState(0);
  const [pos, setPos] = useState(0);
  useEffect(() => {
    if (!player) return;
    const off = player.onChange(() => force((n) => n + 1));
    let raf = 0;
    const tick = () => {
      setPos(player.position);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      off();
    };
  }, [player]);
  return pos;
}

/* ---------------- transporte ---------------- */
export function Transport({
  player,
  duration,
  enabled,
  label,
  children,
}: {
  player: AudioPlayer | null;
  duration: number;
  enabled: boolean;
  label: string;
  children?: ReactNode;
}) {
  const pos = usePlayerClock(player);
  const playing = player?.state === 'playing';
  const [scrub, setScrub] = useState<number | null>(null);
  const shown = scrub ?? pos;
  const pct = duration > 0 ? (shown / duration) * 100 : 0;
  const seekRef = useRef<HTMLInputElement>(null);
  return (
    <div className="transport" role="group" aria-label={`Controlos de reprodução — ${label}`}>
      <button
        type="button"
        className="play"
        disabled={!enabled}
        onClick={() => (playing ? player?.pause() : player?.play())}
        aria-label={playing ? 'Pausar' : 'Reproduzir'}
        title={playing ? 'Pausar (espaço)' : 'Reproduzir (espaço)'}
      >
        {playing ? <IconPause /> : <IconPlay />}
      </button>
      <button type="button" className="icon-btn" disabled={!enabled} onClick={() => player?.restart()} aria-label="Reiniciar" title="Reiniciar (Home)">
        <IconRestart />
      </button>
      <div className="seek">
        <input
          ref={seekRef}
          type="range"
          min={0}
          max={Math.max(0.01, duration)}
          step={0.01}
          value={Math.min(shown, duration)}
          disabled={!enabled}
          style={{ ['--pct' as string]: `${pct}%` }}
          aria-label="Posição na faixa"
          aria-valuetext={`${formatDuration(shown)} de ${formatDuration(duration)}`}
          onChange={(e) => {
            const v = Number(e.target.value);
            setScrub(v);
            player?.seek(v);
          }}
          onPointerUp={() => setScrub(null)}
          onKeyUp={() => setScrub(null)}
          onBlur={() => setScrub(null)}
        />
      </div>
      <div className="time" aria-live="off">
        {formatDuration(shown)} / {formatDuration(duration)}
      </div>
      <div className="volume">
        <button type="button" className="icon-btn" disabled={!player} onClick={() => player?.toggleMute()} aria-label={player?.muted ? 'Ativar som' : 'Silenciar'} title="Silenciar (M)">
          <IconVolume muted={!!player?.muted || player?.volume === 0} />
        </button>
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={player?.muted ? 0 : (player?.volume ?? 0.9)}
          style={{ ['--pct' as string]: `${(player?.muted ? 0 : (player?.volume ?? 0.9)) * 100}%` }}
          onChange={(e) => player?.setVolume(Number(e.target.value))}
          aria-label="Volume"
        />
      </div>
      {children}
    </div>
  );
}

/** Atalhos de teclado do leitor (ignorados enquanto se escreve ou com o foco num controlo). */
export function usePlayerKeys(player: AudioPlayer | null, active: boolean) {
  useEffect(() => {
    if (!active || !player) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (t.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (e.key === ' ' && t.closest('button, a')) return;
      if (player.state === 'idle') return;
      if (e.key === ' ') {
        e.preventDefault();
        if (player.state === 'playing') player.pause();
        else void player.play();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        player.seek(player.position + 5);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        player.seek(player.position - 5);
      } else if (e.key === 'Home') {
        e.preventDefault();
        player.restart();
      } else if (e.key === 'm' || e.key === 'M') player.toggleMute();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [player, active]);
}

export function pct(v: number) {
  return `${Math.round(v * 100)}%`;
}
