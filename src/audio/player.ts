/**
 * Leitor Web Audio. A posição de reprodução vem SEMPRE do relógio do AudioContext
 * (ctx.currentTime), nunca do relógio de animação — é a referência temporal da pintura.
 */
export type PlayerState = 'idle' | 'playing' | 'paused' | 'ended';

let sharedCtx: AudioContext | null = null;

export function getAudioContext(): AudioContext {
  if (!sharedCtx) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) throw new Error('This browser does not support Web Audio.');
    sharedCtx = new Ctor({ latencyHint: 'interactive' });
  }
  return sharedCtx;
}

export class AudioPlayer {
  private readonly ctx: AudioContext;
  private readonly gain: GainNode;
  private source: AudioBufferSourceNode | null = null;
  private buffer: AudioBuffer | null = null;
  private startCtxTime = 0;
  private offset = 0;
  private _state: PlayerState = 'idle';
  private _volume = 0.9;
  private _muted = false;
  private listeners = new Set<() => void>();

  constructor() {
    this.ctx = getAudioContext();
    this.gain = this.ctx.createGain();
    this.gain.gain.value = this._volume;
    this.gain.connect(this.ctx.destination);
  }

  get state() {
    return this._state;
  }
  get duration() {
    return this.buffer?.duration ?? 0;
  }
  get volume() {
    return this._volume;
  }
  get muted() {
    return this._muted;
  }
  get context() {
    return this.ctx;
  }

  onChange(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private emit() {
    for (const fn of this.listeners) fn();
  }

  load(buffer: AudioBuffer | null) {
    this.stopSource();
    this.buffer = buffer;
    this.offset = 0;
    this._state = buffer ? 'paused' : 'idle';
    this.emit();
  }

  /** Latência de saída estimada, em segundos (compensada na posição percebida). */
  get outputLatency(): number {
    const c = this.ctx as AudioContext & { outputLatency?: number };
    return Math.max(0, (c.outputLatency ?? 0) + (c.baseLatency ?? 0));
  }

  /** Posição atual na faixa, em segundos, segundo o relógio de áudio. */
  get position(): number {
    if (!this.buffer) return 0;
    if (this._state !== 'playing') return this.offset;
    const t = this.ctx.currentTime - this.startCtxTime - this.outputLatency;
    // antes de o primeiro som chegar à saída, a posição fica no ponto de partida (nunca recua)
    return Math.min(this.buffer.duration, Math.max(this.offset, t));
  }

  async play() {
    if (!this.buffer) return;
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    if (this._state === 'playing') return;
    if (this._state === 'ended' || this.offset >= this.buffer.duration - 0.01) this.offset = 0;
    this.startSource(this.offset);
    this._state = 'playing';
    this.emit();
  }

  pause() {
    if (this._state !== 'playing') return;
    this.offset = this.position;
    this.stopSource();
    this._state = 'paused';
    this.emit();
  }

  seek(t: number) {
    if (!this.buffer) return;
    const target = Math.max(0, Math.min(this.buffer.duration, t));
    if (this._state === 'playing') {
      this.stopSource();
      this.startSource(target);
    } else {
      this.offset = target;
      if (this._state === 'ended' && target < this.buffer.duration) this._state = 'paused';
    }
    this.emit();
  }

  restart() {
    this.seek(0);
  }

  setVolume(v: number) {
    this._volume = Math.max(0, Math.min(1, v));
    if (this._volume > 0) this._muted = false;
    this.applyGain();
    this.emit();
  }

  toggleMute() {
    this._muted = !this._muted;
    this.applyGain();
    this.emit();
  }

  private applyGain() {
    this.gain.gain.setTargetAtTime(this._muted ? 0 : this._volume, this.ctx.currentTime, 0.015);
  }

  private startSource(at: number) {
    if (!this.buffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer;
    src.connect(this.gain);
    src.onended = () => {
      if (this.source !== src) return;
      this.source = null;
      this.offset = this.buffer?.duration ?? 0;
      this._state = 'ended';
      this.emit();
    };
    // a posição é medida a partir do instante agendado no relógio de áudio
    const when = this.ctx.currentTime + 0.02;
    src.start(when, at);
    this.startCtxTime = when - at;
    this.offset = at;
    this.source = src;
  }

  private stopSource() {
    const src = this.source;
    this.source = null;
    if (src) {
      src.onended = null;
      try {
        src.stop();
      } catch {
        /* já parado */
      }
      src.disconnect();
    }
  }

  dispose() {
    this.stopSource();
    this.buffer = null;
    this.listeners.clear();
    this.gain.disconnect();
  }
}
