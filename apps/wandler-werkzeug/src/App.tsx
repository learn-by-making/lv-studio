/**
 * Der Wandler von LV-Studio, eigenständig: dieselbe Drehscheibe und dieselben
 * einzelnen Wandler wie in LV-Studio (`@lv-studio/gemeinsam/converter-core`), ohne Projekt. Eine
 * Datei, die irgendwo ins Fenster gezogen wird, landet in der Drehscheibe. Nach GAEB liegt der
 * Prüfbericht daneben. Nichts verlässt den Rechner.
 */
import { PlainFrame } from '@lv-studio/gemeinsam/design-core';
import { AboutLvStudio } from '@lv-studio/gemeinsam/about';
import { SingleConverter, ConverterHub } from '@lv-studio/gemeinsam/converter-core';
import { WANDLER_GESTALTUNG } from './gestaltung.js';
import { T } from './strings.js';

/** The whole window is the drop target; the grid's own field still takes a file too. */
function fensterAblage(nehmen: (f: File) => void): () => void {
  const ueber = (e: DragEvent) => e.preventDefault();
  const fallen = (e: DragEvent) => {
    e.preventDefault();
    const f = e.dataTransfer?.files[0];
    if (f) nehmen(f);
  };
  window.addEventListener('dragover', ueber);
  window.addEventListener('drop', fallen);
  return () => {
    window.removeEventListener('dragover', ueber);
    window.removeEventListener('drop', fallen);
  };
}

export function App() {
  return (
    <PlainFrame value={WANDLER_GESTALTUNG}>
      <div className="ww">
        <header className="ww-kopf">
          <b>{T.name}</b>
          <span className="ww-leise">{T.zeile}</span>
        </header>
        <main className="ww-flaeche">
          <ConverterHub fileAccept={fensterAblage} />
          <SingleConverter />
          <p className="ww-leise ww-klein ww-fuss">{T.lvStudio}</p>
          <AboutLvStudio name={T.name} />
        </main>
      </div>
    </PlainFrame>
  );
}
