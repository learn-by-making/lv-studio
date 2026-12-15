// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { readToolChest, readToolFile, writeToolFile } from '@lv-studio/plaene';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { floorPlanPdf } from '../../../../../packages/plaene/src/test-data/floor-plan.js';
import { type Design, DesignFrame } from '../../controls/design.js';
import { BARE } from '../../controls/test-design.js';
import { PlanProperties } from './properties.js';
import { PlanDesk, type PlanSession } from './session.js';
import { PlanToolbox } from './toolbox.js';
import { memoryChestStorage, ToolChestStore } from './toolbox-store.js';
import { PlanWorkspace } from './workspace.js';

// pdf.js only draws the picture; the vector model the tool measures on is the real one (as in plan.test.tsx).
const pdf = vi.hoisted(() => ({
  doc: {
    numPages: 1,
    getPage: async () => ({
      getViewport: ({ scale }: { scale: number }) => ({ width: 1190.55 * scale, height: 841.89 * scale, convertToViewportPoint: (x: number, y: number) => [x, 841.89 - y] }),
      render: () => ({ promise: Promise.resolve(), cancel: () => undefined }),
      getTextContent: async () => ({ items: [] }),
    }),
  },
}));
vi.mock('../../pdf-display.js', () => ({ openPdf: async () => pdf.doc }));
const handed = vi.hoisted(() => [] as { name: string; content: Uint8Array | string }[]);
vi.mock('../../controls/download.js', () => ({ download: (name: string, content: Uint8Array | string) => handed.push({ name, content }) }));

afterEach(() => {
  cleanup();
  handed.length = 0;
});

const one = (sel: string) => document.querySelector(sel) as HTMLElement;
const all = (sel: string) => Array.from(document.querySelectorAll(sel)) as HTMLElement[];
const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });
const clickAt = (x: number, y: number) => fireEvent.click(one('[data-plan-canvas]'), { clientX: x, clientY: y });
const field = (name: string) => document.querySelector(`[data-test-properties] [aria-label="${name}"]`) as HTMLElement;

/** The plan, „Eigenschaften“ and the Werkzeugkasten around one session, the chest in memory. */
async function open(store: ToolChestStore, design: Design = BARE): Promise<PlanSession> {
  const desk = new PlanDesk();
  const session = desk.open('plan.pdf', floorPlanPdf());
  render(
    <DesignFrame value={design}>
      <div style={{ height: 600 }}>
        <PlanWorkspace session={session} />
      </div>
      <div data-test-properties="">
        <PlanProperties session={session} />
      </div>
      <div data-test-toolbox="">
        <PlanToolbox session={session} store={store} />
      </div>
    </DesignFrame>,
  );
  await settle();
  // the vector model is real PDF work: 30 s, not testing-library's 1 s, under the full parallel run
  await waitFor(() => expect(session.modelNow()).not.toBeNull(), { timeout: 30000 });
  return session;
}

describe('Werkzeugkasten', () => {
  it('eine eingestellte Markierung als Werkzeug speichern, wählen, zeichnen: die neue Markierung trägt die Vorgaben', async () => {
    const storage = memoryChestStorage();
    const store = new ToolChestStore(storage);
    const s = await open(store);
    // the open file has a column of its own; the marking gets a value in it
    act(() => {
      s.addColumn('text');
    });
    const column = s.columns[0]?.id as string;
    fireEvent.click(one('[data-plan-mode="messen"]'));
    fireEvent.click(one('[data-plan-snap-switch]'));
    fireEvent.click(one('[data-plan-tool="strecke"]'));
    clickAt(100, 100);
    clickAt(300, 100);
    const first = s.selectedMarking()?.id as string;
    // set up in „Eigenschaften“: Betreff, Ebene, colour, line; and a value of the own column (no OZ: PF)
    fireEvent.change(field('Betreff'), { target: { value: 'Sockelleiste Flur' } });
    fireEvent.change(field('Ebene'), { target: { value: 'Boden' } });
    fireEvent.click(one('[data-test-properties] [data-plan-swatch="rot"]'));
    fireEvent.change(field('Linie'), { target: { value: 'gestrichelt' } });
    act(() => s.setValue(first, column, 'Eiche'));
    expect(one(`[data-plan-marking="strecke"][data-plan-colour="rot"][data-plan-line="gestrichelt"]`)).not.toBeNull();

    // save it as a tool: the chest has a set with it, kept in the browser's storage
    fireEvent.click(one('[data-plan-save-as-tool]'));
    expect(all('[data-plan-tool-item]')).toHaveLength(1);
    expect(one('[data-test-toolbox] [data-plan-said]').textContent).toBe('„Sockelleiste Flur“ liegt jetzt als Werkzeug im Satz „Werkzeuge“.');
    const kept = readToolChest(storage.text ?? '');
    expect(kept.ok && kept.chest.saetze[0]?.werkzeuge[0]).toMatchObject({ name: 'Sockelleiste Flur', art: 'strecke', farbe: 'rot', linie: 'gestrichelt', werte: [{ spalte: 'Text 1', wert: 'Eiche' }] });
    expect(one('[data-plan-tool-sign="strecke"]').getAttribute('data-plan-colour')).toBe('rot');

    // another tool first, then the one from the chest: one click chooses it with its kind
    fireEvent.click(one('[data-plan-tool="auswahl"]'));
    fireEvent.click(one('[data-plan-tool-choose]'));
    expect(one('[data-plan-tool-choose]').getAttribute('aria-pressed')).toBe('true');
    expect(one('[data-plan-tool-item]').textContent).toContain('gewählt');
    expect(one('[data-plan-tool="strecke"]').getAttribute('aria-pressed')).toBe('true');
    expect(one('[data-plan-active-tool]').textContent).toBe('Werkzeug: Sockelleiste Flur');

    // draw: the next marking carries the presets
    clickAt(100, 300);
    clickAt(400, 300);
    const made = s.selectedMarking();
    expect(made?.id).not.toBe(first);
    expect(made).toMatchObject({ art: 'strecke', bezeichnung: 'Sockelleiste Flur', ebene: 'Boden', farbe: 'rot', linie: 'gestrichelt', werte: { [column]: 'Eiche' } });
    expect(made?.werkzeug?.name).toBe('Sockelleiste Flur');
    expect(one('[data-plan-field="werkzeug"]').textContent).toBe('Sockelleiste Flur');
    expect(all('[data-plan-marking="strecke"][data-plan-colour="rot"]')).toHaveLength(2);
    // the tool stays chosen for the next one; „Werkzeug ablegen“ lets it go
    fireEvent.click(one('[data-plan-drop-tool]'));
    expect(document.querySelector('[data-plan-active-tool]')).toBeNull();
    clickAt(100, 400);
    clickAt(200, 400);
    expect(s.selectedMarking()?.werkzeug).toBeUndefined();
  });

  it('eine Spalte, die die Datei nicht hat, wird nicht übernommen und gesagt', async () => {
    const store = new ToolChestStore(memoryChestStorage());
    const warned: string[] = [];
    const s = await open(store, { ...BARE, services: { ...BARE.services, reportWarning: (text: string) => warned.push(text) } });
    act(() => {
      store.newSet('Bodenbelag');
      const set = store.shownSet()?.id as string;
      store.change((c) => ({ saetze: c.saetze.map((x) => (x.id === set ? { ...x, werkzeuge: [{ id: 'w1', name: 'Belag', art: 'strecke', bezeichnung: 'Belag', werte: [{ spalte: 'Belag', wert: 'Linoleum' }] }] } : x)) }));
    });
    fireEvent.click(one('[data-plan-tool-choose]'));
    fireEvent.click(one('[data-plan-snap-switch]'));
    clickAt(100, 100);
    clickAt(300, 100);
    expect(s.selectedMarking()?.bezeichnung).toBe('Belag');
    expect(s.selectedMarking()?.werte).toBeUndefined();
    expect(s.columns).toHaveLength(0);
    // a notice that pops up, not a line on the surface (PF)
    expect(warned).toEqual(['Eine Spalte „Belag“ hat diese Datei nicht; der Wert „Linoleum“ des Werkzeugs bleibt weg.']);
    expect(one('[data-plan-options]').textContent).not.toContain('Eine Spalte');
  });

  it('Satz als Datei speichern und laden; ein Name, den es gibt, wird daneben gestellt und gesagt', async () => {
    const store = new ToolChestStore(memoryChestStorage());
    let file: File | null = null;
    const design: Design = { ...BARE, services: { ...BARE.services, chooseFile: (_a, onFile) => file && onFile(file) } };
    await open(store, design);
    act(() => {
      store.newSet('Bodenbelag');
    });
    act(() => {
      const set = store.shownSet()?.id as string;
      store.change((c) => ({ saetze: c.saetze.map((x) => (x.id === set ? { ...x, werkzeuge: [{ id: 'w1', name: 'Tank', art: 'zaehlen', bezeichnung: 'Bodentank', symbol: '×' }] } : x)) }));
    });
    fireEvent.click(one('[data-plan-tool-set-save]'));
    expect(handed[0]?.name).toBe('Bodenbelag.werkzeuge.json');
    const text = handed[0]?.content as string;
    expect(readToolFile(text).ok).toBe(true);
    file = new File([text], 'Bodenbelag.werkzeuge.json');
    fireEvent.click(one('[data-plan-tool-set-load]'));
    await waitFor(() => expect(store.get().chest.saetze).toHaveLength(2));
    expect(store.get().chest.saetze.map((x) => x.name)).toEqual(['Bodenbelag', 'Bodenbelag (2)']);
    // the loaded tool got a fresh id: one id stands once in the chest
    expect(store.get().chest.saetze[1]?.werkzeuge[0]?.id).not.toBe('w1');
    expect(one('[data-test-toolbox] [data-plan-said]').textContent).toBe('Einen Satz „Bodenbelag“ gibt es schon; der geladene steht daneben als „Bodenbelag (2)“ (1 Werkzeug).');
    // a file that is none is refused with the reader's sentence
    file = new File([writeToolFile({ id: 'x', name: 'S', werkzeuge: [] }).replace('"version": 1', '"version": 7')], 'S.werkzeuge.json');
    fireEvent.click(one('[data-plan-tool-set-load]'));
    await waitFor(() => expect(one('[data-test-toolbox] [data-plan-said]').textContent).toBe('Der Satz wurde nicht geladen: Die Werkzeugdatei hat die Fassung 7; dieses Programm liest die Fassung 1.'));
  });

  it('ein gemerkter Kasten, der sich nicht lesen lässt, beginnt leer und sagt es', async () => {
    const store = new ToolChestStore(memoryChestStorage('{"format":"etwas anderes"}'));
    await open(store);
    expect(one('[data-plan-toolbox-problem]').textContent).toContain('ließ sich nicht lesen');
  });

  it('eine Legende aus Werkzeugen nennt Zeichen, Name und Summe der Seite, live', async () => {
    const store = new ToolChestStore(memoryChestStorage());
    const s = await open(store);
    act(() => {
      s.calibrateByScale(100, '');
      s.add({ id: 'a', seite: 1, art: 'strecke', punkte: [{ x: 0, y: 0 }, { x: 100, y: 0 }], fang: [null, null], bezeichnung: 'Sockel', notiz: '', linie: 'gepunktet', werkzeug: { id: 'w1', name: 'Sockelleiste' } });
      s.add({ id: 'g', seite: 1, art: 'legende', punkte: [{ x: 300, y: 300 }, { x: 400, y: 400 }], fang: [null, null], bezeichnung: 'Legende', notiz: '' });
    });
    fireEvent.click(one('[data-plan-legend-fill="werkzeuge"]'));
    expect(s.selectedMarking()?.ausWerkzeugen).toBe(true);
    const box = () => one('[data-plan-marking="legende"]').textContent ?? '';
    expect(box()).toContain('Sockelleiste · 3,53 m');
    expect(one('[data-plan-legend-sign="strecke"]').getAttribute('data-plan-line')).toBe('gepunktet');
    // live: a second marking with the tool changes the sum
    act(() => {
      s.add({ id: 'b', seite: 1, art: 'strecke', punkte: [{ x: 0, y: 0 }, { x: 0, y: 100 }], fang: [null, null], bezeichnung: 'Sockel', notiz: '', werkzeug: { id: 'w1', name: 'Sockelleiste' } });
    });
    expect(box()).toContain('Sockelleiste · 7,06 m');
  });
});
