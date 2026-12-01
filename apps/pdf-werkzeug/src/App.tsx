/**
 * Das PDF-Werkzeug von LV-Studio, eigenständig. Öffnen, Seiten,
 * Zoom, Fangen, Kalibrieren, Messen, Markups mit Excel-Liste: alles im gemeinsamen Plan-Viewer
 * (`@lv-studio/gemeinsam/plan-viewer`), den LV-Studio genauso zeigt. Nichts verlässt den Rechner.
 */
import { PlainFrame } from '@lv-studio/gemeinsam/design-core';
import { PlanViewer, type PlanViewerProps } from '@lv-studio/gemeinsam/plan-viewer';
import { AboutLvStudio } from '@lv-studio/gemeinsam/about';
import { useEffect, useState } from 'react';
import { PDF_GESTALTUNG } from './gestaltung.js';
import { T } from './strings.js';

type Markups = Parameters<NonNullable<PlanViewerProps['onMarkups']>>[0];

export function App() {
  const [datei, setDatei] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [meldung, setMeldung] = useState<string | null>(null);
  const [ueber, setUeber] = useState(false);
  // Markups stay in this session only: the tool says so, and asks before the tab closes.
  const [markups, setMarkups] = useState<Markups>([]);

  useEffect(() => {
    if (markups.length === 0) return;
    const ask = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [markups.length]);

  const oeffne = async (f: File) => {
    if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') {
      setMeldung(T.keinPdf(f.name));
      return;
    }
    setMeldung(null);
    setMarkups([]);
    setDatei({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
  };

  const waehle = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.pdf,application/pdf';
    input.addEventListener('change', () => {
      const f = input.files?.[0];
      if (f) void oeffne(f);
    });
    input.click();
  };

  return (
    <PlainFrame value={PDF_GESTALTUNG}>
      <div
        className="pw"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const f = e.dataTransfer.files[0];
          if (f) void oeffne(f);
        }}
      >
        <header className="pw-kopf">
          <b>{T.name}</b>
          <button type="button" onClick={waehle}>
            {T.oeffnen}
          </button>
          {datei ? <span className="pw-leise">{datei.name}</span> : <span className="pw-leise">{T.zeile}</span>}
          {datei ? (
            <span className="pw-sitzung" data-pw-sitzung={markups.length > 0 ? 'markiert' : ''}>
              {T.nurSitzung}
            </span>
          ) : null}
          <button type="button" aria-expanded={ueber} onClick={() => setUeber(!ueber)}>
            {T.ueber}
          </button>
        </header>
        {ueber ? (
          <div className="pw-ueber">
            <AboutLvStudio name={T.name} />
          </div>
        ) : null}
        {meldung ? (
          <p className="pw-meldung" role="status">
            {meldung}
          </p>
        ) : null}
        <main className="pw-flaeche">
          {datei ? <PlanViewer key={datei.name} bytes={datei.bytes} name={datei.name} markups={markups} onMarkups={setMarkups} docked /> : <p className="pw-leer">{T.ziehen}</p>}
        </main>
      </div>
    </PlainFrame>
  );
}
