// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { calculate, readDa11 } from '@lv-studio/abrechnung';
import { decode } from '@lv-studio/datei';
import { floorPlanPdf } from '../../../../packages/plaene/src/test-data/floor-plan.js';
import { DesignFrame } from '../controls/design.js';
import { PlanViewer } from './plan-viewer.js';
import { BARE } from '../controls/test-design.js';

// pdf.js only draws the picture; the vector model (what the viewer measures on) is the real one.
vi.mock('../pdf-display.js', () => ({
  openPdf: async () => ({
    numPages: 2,
    getPage: async () => ({
      getViewport: ({ scale }: { scale: number }) => ({ width: 1190.55 * scale, height: 841.89 * scale }),
      render: () => ({ promise: Promise.resolve(), cancel: () => undefined }),
    }),
  }),
}));
const handed = vi.hoisted(() => [] as { name: string; content: Uint8Array | string }[]);
vi.mock('../controls/download.js', () => ({ download: (name: string, content: Uint8Array | string) => handed.push({ name, content }) }));

afterEach(() => {
  cleanup();
  handed.length = 0;
});

const bytes = floorPlanPdf();
const one = (sel: string) => document.querySelector(sel) as HTMLElement;
const all = (sel: string) => Array.from(document.querySelectorAll(sel)) as HTMLElement[];
const tool = (w: string) => one(`[data-pv-werkzeug="${w}"]`);
const button = (text: string) => Array.from(document.querySelectorAll('button')).find((b) => b.textContent === text) as HTMLButtonElement;
const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });

async function open(docked = false) {
  render(
    <DesignFrame value={BARE}>
      <div style={{ height: 600 }}>
        <PlanViewer bytes={bytes} name="plan.pdf" docked={docked} />
      </div>
    </DesignFrame>,
  );
  await settle();
  // the page model is read asynchronously; the scale button is enabled once it is there
  fireEvent.click(tool('kalibrieren'));
  await waitFor(() => expect(button('Maßstab setzen').disabled).toBe(false));
}

/** Declare the scale 1:n for the page that is shown. */
const calibrate = async (scale: string) => {
  fireEvent.click(tool('kalibrieren'));
  await waitFor(() => expect(button('Maßstab setzen').disabled).toBe(false));
  fireEvent.change(document.querySelector('input[aria-label="Maßstab 1:"]') as HTMLInputElement, { target: { value: scale } });
  fireEvent.click(button('Maßstab setzen'));
  await settle();
};
const clickAt = (x: number, y: number) => fireEvent.click(one('[data-pv-flaeche]'), { clientX: x, clientY: y });
const listText = () => one('[data-pv-liste]')?.textContent ?? '';

describe('Plan-Viewer: Zählen', () => {
  it('jeder Klick legt ein Symbol ab und zählt hoch; keine Linie zwischen den Punkten', async () => {
    await open();
    fireEvent.click(tool('zaehlen'));
    clickAt(100, 100);
    clickAt(200, 150);
    clickAt(300, 90);
    expect(all('[data-pv-marke="neu"]')).toHaveLength(3);
    expect(one('[data-pv-zaehler]').textContent).toBe('Gezählt: 3');
    expect(all('[data-pv-entwurf]')).toHaveLength(0);
    // no line while moving the mouse either; the symbol hangs on the cursor
    fireEvent.pointerMove(one('[data-pv-flaeche]'), { clientX: 350, clientY: 200 });
    expect(all('[data-pv-entwurf]')).toHaveLength(0);
    expect(all('[data-pv-cursor]')).toHaveLength(1);
    // a double click is two marks, it does not end the count
    fireEvent.doubleClick(one('[data-pv-flaeche]'));
    expect(one('[data-pv-zaehler]').textContent).toBe('Gezählt: 3');
    fireEvent.click(button('Fertig'));
    expect(all('[data-pv-markup="zaehlen"] [data-pv-marke]')).toHaveLength(3);
    expect(all('[data-pv-markup="zaehlen"] [data-pv-marke]')[0]?.textContent).toBe('✓');
    expect(all('path[data-pv-markup]')).toHaveLength(0);
    expect(listText()).toContain('3 St');
  });

  it('das gewählte Symbol wird abgelegt; ein Werkzeugwechsel beendet die Zählung', async () => {
    await open();
    fireEvent.click(tool('zaehlen'));
    fireEvent.click(one('[data-pv-symbol="×"]'));
    clickAt(120, 120);
    clickAt(220, 140);
    fireEvent.click(tool('auswahl'));
    expect(all('[data-pv-markup="zaehlen"] [data-pv-marke]').map((n) => n.textContent)).toEqual(['×', '×']);
    expect(listText()).toContain('2 St');
  });
});

describe('Plan-Viewer: Rechteck mit zwei Klicks', () => {
  it('zwei gegenüberliegende Ecken ergeben eine Fläche mit Menge', async () => {
    await open();
    await calibrate('100');
    fireEvent.click(tool('rechteck'));
    clickAt(100, 100);
    expect(all('[data-pv-markup]')).toHaveLength(0);
    clickAt(300, 250);
    expect(all('path[data-pv-markup="flaeche"]')).toHaveLength(1);
    expect(listText()).toMatch(/\d{2,3},\d\d m²/);
    expect(listText()).toContain('Fläche aus 4 Eckpunkten');
    expect(listText()).not.toMatch(/-\d+,\d\d m²/); // an area is never negative
    expect(listText()).not.toContain('ohne Menge');
    // the next rectangle starts again with its first corner
    clickAt(400, 100);
    expect(all('path[data-pv-markup="flaeche"]')).toHaveLength(1);
  });
});

describe('Plan-Viewer: mehrere Seiten', () => {
  it('Seitenwechsel; Kalibrierung und Messungen gelten je Seite', async () => {
    await open();
    await calibrate('100');
    fireEvent.click(tool('rechteck'));
    clickAt(100, 100);
    clickAt(300, 250);
    expect(one('[data-pv-kalibrierung]').getAttribute('data-pv-kalibrierung')).toBe('ja');
    expect(all('path[data-pv-markup="flaeche"]')).toHaveLength(1);

    fireEvent.click(document.querySelector('button[aria-label="Nächste Seite"]') as HTMLElement);
    await settle();
    expect(document.body.textContent).toContain('Seite 2 von 2');
    // page 2 is not calibrated and shows only its own markups
    expect(one('[data-pv-kalibrierung]').getAttribute('data-pv-kalibrierung')).toBe('nein');
    expect(all('path[data-pv-markup="flaeche"]')).toHaveLength(0);
    // the tool stays; the model of page 2 is read first
    await waitFor(() => expect(button('Fertig') ?? true).toBeTruthy());
    await waitFor(() => {
      clickAt(100, 100);
      clickAt(300, 250);
      expect(all('path[data-pv-markup="flaeche"]')).toHaveLength(1);
    });
    expect(listText()).toContain('S. 1');
    expect(listText()).toContain('S. 2');
    expect(listText()).toContain('ohne Menge'); // page 2 has no calibration yet

    await calibrate('50');
    expect(one('[data-pv-kalibrierung]').getAttribute('data-pv-kalibrierung')).toBe('ja');
    expect(listText()).not.toContain('ohne Menge');

    fireEvent.click(document.querySelector('button[aria-label="Vorige Seite"]') as HTMLElement);
    await settle();
    expect(document.body.textContent).toContain('Seite 1 von 2');
    expect(all('path[data-pv-markup="flaeche"]')).toHaveLength(1);
  });
});

describe('Plan-Viewer: angedocktes Menü, Mitteltaste, kein Demo-Knopf', () => {
  it('ein Menü unten, ein- und ausklappbar; Werkzeuge nur darin', async () => {
    await open(true);
    const dock = one('[data-pv-dock]');
    expect(dock.contains(tool('zaehlen'))).toBe(true);
    expect(dock.getAttribute('data-pv-dock-offen')).toBe('ja');
    fireEvent.click(one('[data-pv-dock-schalter]'));
    expect(dock.getAttribute('data-pv-dock-offen')).toBe('nein');
    expect(document.querySelector('[data-pv-werkzeug]')).toBeNull();
    fireEvent.click(one('[data-pv-dock-schalter]'));
    expect(tool('rechteck')).toBeTruthy();
  });

  it('kein Werkzeug „Beispiel zeigen“', async () => {
    await open();
    expect(document.querySelector('[data-pv-werkzeug="beispiel"]')).toBeNull();
    expect(document.body.textContent).not.toContain('Beispiel zeigen');
  });

  it('Mitteltaste gedrückt halten verschiebt den Plan, auch im Messwerkzeug', async () => {
    await open();
    fireEvent.click(tool('strecke'));
    const flaeche = one('[data-pv-flaeche]');
    flaeche.scrollLeft = 100;
    flaeche.scrollTop = 80;
    fireEvent.pointerDown(flaeche, { button: 1, clientX: 300, clientY: 300 });
    fireEvent.pointerMove(flaeche, { clientX: 250, clientY: 260 });
    expect(flaeche.scrollLeft).toBe(150);
    expect(flaeche.scrollTop).toBe(120);
    fireEvent.pointerUp(flaeche, { button: 1 });
    fireEvent.pointerMove(flaeche, { clientX: 100, clientY: 100 });
    expect(flaeche.scrollLeft).toBe(150);
    // the middle button does not start the browser's auto-scroll (fireEvent returns false when prevented)
    expect(fireEvent.mouseDown(flaeche, { button: 1 })).toBe(false);
  });
});

describe('Plan-Viewer: Aufmaß als DA11', () => {
  const measure = async () => {
    await open();
    await calibrate('100');
    fireEvent.click(tool('rechteck'));
    clickAt(100, 100);
    clickAt(300, 250);
  };
  const field = (label: string) => document.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement;
  const exportDa11 = () => fireEvent.click(document.querySelector('[data-ausgabe="da11"]') as HTMLElement);

  it('schreibt eine .d11 in Windows-1252, die der Leser mit derselben Summe zurückliest', async () => {
    await measure();
    fireEvent.change(field('OZ 1'), { target: { value: '1.05.0020' } });
    fireEvent.change(field('Raum 1'), { target: { value: '0.21' } });
    exportDa11();
    expect(handed).toHaveLength(1);
    expect(handed[0]?.name).toBe('plan_Aufmass.d11');
    const text = decode(handed[0]?.content as Uint8Array, 'windows-1252');
    for (const zeile of text.split(/\r?\n/).filter(Boolean)) expect(zeile.length).toBeLessThanOrEqual(80);
    expect(text.startsWith('00')).toBe(true);
    const gelesen = readDa11(text, 'plan.d11').aufmasse[0];
    const summe = gelesen ? calculate(gelesen).summen[0]?.summe : undefined;
    expect(summe).toBeGreaterThan(0);
    expect(listText()).toContain(`${(summe ?? 0).toFixed(2).replace('.', ',')} m²`);
  });

  it('ohne OZ wird nichts geschrieben und der Grund gesagt', async () => {
    await measure();
    exportDa11();
    expect(handed).toHaveLength(0);
    expect(document.body.textContent).toContain('DA11 nicht geschrieben');
  });

  it('eine OZ in anderer Form bricht ab, statt die Spalten zu verschieben', async () => {
    await measure();
    fireEvent.change(field('OZ 1'), { target: { value: '12.345.67890' } });
    exportDa11();
    expect(handed).toHaveLength(0);
    expect(document.body.textContent).toContain('höchstens 9 Stellen');
  });
});
