import { useCallback, useRef, useState } from 'react';
import { MusicView } from './MusicView';
import { PhotoView } from './PhotoView';

type Mode = 'musica' | 'fotografia';

export function App() {
  const [mode, setMode] = useState<Mode>('musica');
  const importers = useRef<Record<Mode, () => void>>({ musica: () => {}, fotografia: () => {} });
  const registerMusic = useCallback((fn: () => void) => {
    importers.current.musica = fn;
  }, []);
  const registerPhoto = useCallback((fn: () => void) => {
    importers.current.fotografia = fn;
  }, []);

  const onTabKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const next: Mode = mode === 'musica' ? 'fotografia' : 'musica';
      setMode(next);
      document.getElementById(`tab-${next}`)?.focus();
    }
  };

  return (
    <div className="app">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="header">
        <h1 className="logo">
          <img src="/brand/tonebrush-logo.png" alt="Tonebrush" width={250} height={40} />
        </h1>
        <nav className="tabs" role="tablist" aria-label="Modes" onKeyDown={onTabKey}>
          <button id="tab-musica" role="tab" className="tab" aria-selected={mode === 'musica'} aria-controls="panel-musica" tabIndex={mode === 'musica' ? 0 : -1} onClick={() => setMode('musica')}>
            Music → Painting
          </button>
          <button id="tab-fotografia" role="tab" className="tab" aria-selected={mode === 'fotografia'} aria-controls="panel-fotografia" tabIndex={mode === 'fotografia' ? 0 : -1} onClick={() => setMode('fotografia')}>
            Photo → Music
          </button>
        </nav>
        <div className="header-actions">
          <button type="button" className="btn" onClick={() => importers.current[mode]()}>
            {mode === 'musica' ? 'Import track' : 'Import photo'}
          </button>
        </div>
      </header>
      <main id="main">
        <div id="panel-musica" role="tabpanel" aria-labelledby="tab-musica" className="workspace" hidden={mode !== 'musica'}>
          <MusicView active={mode === 'musica'} registerImport={registerMusic} />
        </div>
        <div id="panel-fotografia" role="tabpanel" aria-labelledby="tab-fotografia" className="workspace" hidden={mode !== 'fotografia'}>
          <PhotoView active={mode === 'fotografia'} registerImport={registerPhoto} />
        </div>
      </main>
    </div>
  );
}
