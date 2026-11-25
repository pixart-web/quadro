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
        Saltar para o conteúdo
      </a>
      <header className="header">
        <h1 className="logo">Entretons</h1>
        <nav className="tabs" role="tablist" aria-label="Modos" onKeyDown={onTabKey}>
          <button id="tab-musica" role="tab" className="tab" aria-selected={mode === 'musica'} aria-controls="panel-musica" tabIndex={mode === 'musica' ? 0 : -1} onClick={() => setMode('musica')}>
            Música → Pintura
          </button>
          <button id="tab-fotografia" role="tab" className="tab" aria-selected={mode === 'fotografia'} aria-controls="panel-fotografia" tabIndex={mode === 'fotografia' ? 0 : -1} onClick={() => setMode('fotografia')}>
            Fotografia → Música
          </button>
        </nav>
        <div className="header-actions">
          <button type="button" className="btn" onClick={() => importers.current[mode]()}>
            {mode === 'musica' ? 'Importar faixa' : 'Importar fotografia'}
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
