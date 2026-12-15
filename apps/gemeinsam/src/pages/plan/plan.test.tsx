// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { germanNumber, markupRow, readMarkingFile } from '@lv-studio/plaene';
import { floorPlanPdf } from '../../../../../packages/plaene/src/test-data/floor-plan.js';
import { DesignFrame } from '../../controls/design.js';
import { BARE } from '../../controls/test-design.js';
import { loadMarkings, saveMarkings } from './file.js';
import { PlanLayers } from './layers.js';
import { PlanMarkings, PlanMarkingsCount, PlanMarkingsFilterButton } from './markings.js';
import { PlanBookmarks, PlanPages, PlanSearch } from './pages.js';
import { PlanProperties } from './properties.js';
import { PlanDesk, type PlanSession } from './session.js';
import { PlanWorkspace } from './workspace.js';

// pdf.js only draws the picture (and gives outline, layers and text); the vector model the tool measures on is the real one.
const pdf = vi.hoisted(() => {
  const visible: Record<string, boolean> = { g1: true, g2: true };
  return {
    visible,
    renders: [] as unknown[],
    doc: {
      numPages: 2,
      getPage: async (n: number) => ({
        getViewport: ({ scale }: { scale: number }) => ({
          width: 1190.55 * scale,
          height: 841.89 * scale,
          convertToViewportPoint: (x: number, y: number) => [x, 841.89 - y],
        }),
        render: (o: unknown) => {
          pdf.renders.push(o);
          return { promise: Promise.resolve(), cancel: () => undefined };
        },
        getTextContent: async () => ({
          items: n === 1 ? [{ str: 'Grundriss Erdgeschoss', transform: [10, 0, 0, 10, 100, 700], width: 120, height: 10 }] : [{ str: 'Schnitt A-A, Erdgeschoss Detail', transform: [10, 0, 0, 10, 50, 50], width: 160, height: 10 }],
        }),
      }),
      getOutline: async () => [{ title: 'Grundrisse', dest: 'eg', items: [{ title: 'Obergeschoss', dest: [{ num: 7 }], items: [] }] }],
      getDestination: async (id: string) => (id === 'eg' ? [{ num: 3 }] : null),
      getPageIndex: async (ref: { num: number }) => (ref.num === 3 ? 0 : 1),
      getOptionalContentConfig: async () => ({
        *[Symbol.iterator]() {
          yield ['g1', { name: 'Grundriss', visible: visible.g1 }];
          yield ['g2', { name: 'Möblierung', visible: visible.g2 }];
        },
        setVisibility: (id: string, v: boolean) => {
          visible[id] = v;
        },
      }),
    },
  };
});
vi.mock('../../pdf-display.js', () => ({ openPdf: async () => pdf.doc }));
const handed = vi.hoisted(() => [] as { name: string; content: Uint8Array | string }[]);
vi.mock('../../controls/download.js', () => ({ download: (name: string, content: Uint8Array | string) => handed.push({ name, content }) }));

afterEach(() => {
  cleanup();
  handed.length = 0;
  pdf.renders.length = 0;
  pdf.visible.g1 = true;
  pdf.visible.g2 = true;
});

const one = (sel: string) => document.querySelector(sel) as HTMLElement;
const all = (sel: string) => Array.from(document.querySelectorAll(sel)) as HTMLElement[];
const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });

/** The notices the parts popped up (the layout's window for warnings), newest last. */
const warned: string[] = [];
afterEach(() => {
  warned.length = 0;
});
const WARNING_DESIGN = { ...BARE, services: { ...BARE.services, reportWarning: (text: string) => warned.push(text) } };

/** The tool around one session, with its windows, as the standalone tool arranges them. */
async function open(initials = 'JA'): Promise<PlanSession> {
  const desk = new PlanDesk();
  desk.setInitials(initials);
  const session = desk.open('plan.pdf', floorPlanPdf());
  render(
    <DesignFrame value={WARNING_DESIGN}>
      <div style={{ height: 600 }}>
        <PlanWorkspace session={session} keys />
      </div>
      <div data-test-list="">
        <PlanMarkingsCount session={session} />
        <PlanMarkingsFilterButton session={session} />
        <PlanMarkings session={session} />
      </div>
      <div data-test-properties="">
        <PlanProperties session={session} />
      </div>
      <PlanLayers session={session} />
    </DesignFrame>,
  );
  await settle();
  // the page's vector model is read asynchronously; the scale button is enabled once it is there
  await waitFor(() => expect(session.modelNow()).not.toBeNull());
  return session;
}

const mode = (m: string) => fireEvent.click(one(`[data-plan-mode="${m}"]`));
const tool = (w: string) => fireEvent.click(one(`[data-plan-tool="${w}"]`));
const clickAt = (x: number, y: number, o: Record<string, unknown> = {}) => fireEvent.click(one('[data-plan-canvas]'), { clientX: x, clientY: y, ...o });
const listText = () => one('[data-plan-markings]')?.textContent ?? '';
const field = (name: string) => document.querySelector(`[data-test-properties] [aria-label="${name}"]`) as HTMLInputElement;

/** Declare the scale 1:n for the page that is shown. */
async function calibrate(n: string) {
  mode('messen');
  tool('kalibrieren');
  fireEvent.change(document.querySelector('input[aria-label="Maßstab 1:"]') as HTMLInputElement, { target: { value: n } });
  fireEvent.click(one('[data-plan-set-scale]'));
  await settle();
}

describe('Planansicht: Leiste, Modus, Werkzeuge', () => {
  it('der Modus entscheidet, welche Werkzeuge die Leiste anbietet; das gewählte ist gedrückt', async () => {
    await open();
    expect(all('[data-plan-tool]').map((b) => b.getAttribute('data-plan-tool'))).toEqual(['auswahl', 'verschieben', 'zoom']);
    mode('markieren');
    expect(all('[data-plan-tool]').map((b) => b.getAttribute('data-plan-tool'))).toEqual(['auswahl', 'verschieben', 'zoom', 'text', 'wolke', 'legende', 'stempel', 'schwaerzen']);
    mode('messen');
    expect(all('[data-plan-tool]')).toHaveLength(14);
    expect(one('[data-plan-tool="ausschnitt"]').getAttribute('aria-label')).toBe('Ausschnitt mit eigenem Maßstab');
    // „Abzug“ waits for a chosen area
    expect(one('[data-plan-tool="abzug"]').hasAttribute('disabled')).toBe(true);
    tool('flaeche');
    expect(one('[data-plan-tool="flaeche"]').getAttribute('aria-pressed')).toBe('true');
    expect(one('[data-plan-tool="flaeche"]').getAttribute('title')).toContain('Fläche');
    // a tool the mode does not offer gives way to „Auswählen“
    mode('ansehen');
    expect(one('[data-plan-tool="auswahl"]').getAttribute('aria-pressed')).toBe('true');
  });

  it('die Leiste sagt Seite und Maßstab, ohne Kalibrierung in Worten', async () => {
    await open();
    expect(one('[data-plan-bar]').textContent).toContain('Seite');
    expect(one('[data-plan-scale]').textContent).toBe('· nicht kalibriert');
    await calibrate('100');
    expect(one('[data-plan-scale]').textContent).toBe('· 1:100');
    expect(one('[data-plan-scale]').getAttribute('data-plan-scale')).toBe('ja');
  });
});

describe('Planansicht: Zählen', () => {
  it('jeder Klick legt ein Symbol ab und zählt hoch; keine Linie; ein Doppelklick beendet nicht', async () => {
    await open();
    mode('messen');
    tool('zaehlen');
    clickAt(100, 100);
    clickAt(200, 150);
    clickAt(300, 90);
    expect(all('[data-plan-count-mark="neu"]')).toHaveLength(3);
    expect(one('[data-plan-counter]').textContent).toBe('Gezählt: 3');
    fireEvent.pointerMove(one('[data-plan-canvas]'), { clientX: 350, clientY: 200 });
    expect(all('[data-plan-draft]')).toHaveLength(0);
    expect(all('[data-plan-cursor]')).toHaveLength(1);
    fireEvent.doubleClick(one('[data-plan-canvas]'));
    expect(one('[data-plan-counter]').textContent).toBe('Gezählt: 3');
    fireEvent.click(one('[data-plan-finish]'));
    expect(all('[data-plan-marking="zaehlen"] [data-plan-count-mark]').map((n) => n.textContent)).toEqual(['✓', '✓', '✓']);
    expect(listText()).toContain('3 St');
  });

  it('das gewählte Symbol wird abgelegt; ein Werkzeugwechsel beendet die Zählung', async () => {
    await open();
    mode('messen');
    tool('zaehlen');
    fireEvent.click(one('[data-plan-symbol="×"]'));
    clickAt(120, 120);
    clickAt(220, 140);
    tool('auswahl');
    expect(all('[data-plan-marking="zaehlen"] [data-plan-count-mark]').map((n) => n.textContent)).toEqual(['×', '×']);
    expect(listText()).toContain('2 St');
  });
});

describe('Planansicht: messen', () => {
  it('Rechteck mit zwei Klicks: eine Fläche mit Menge, Umfang und vier Eckpunkten; noch keine Abzüge', async () => {
    await open();
    await calibrate('100');
    tool('flaeche');
    fireEvent.click(one('[data-plan-shape="rechteck"]'));
    clickAt(100, 100);
    expect(all('[data-plan-marking]')).toHaveLength(0);
    clickAt(300, 250);
    expect(all('[data-plan-marking="flaeche"]')).toHaveLength(1);
    expect(listText()).toMatch(/\d{2,3},\d\d m²/);
    expect(listText()).not.toMatch(/-\d+,\d\d m²/);
    // the new marking is chosen: its properties show
    const props = one('[data-test-properties]');
    expect(props.querySelector('[data-kit-type-kind]')?.textContent).toBe('Markierung');
    expect(one('[data-plan-field="typ"]').textContent).toBe('Fläche · Rechteck');
    expect(one('[data-plan-field="umfang"]').textContent).toMatch(/^\d+,\d\d m$/);
    expect(one('[data-plan-field="eckpunkte"]').textContent).toBe('4');
    expect(one('[data-plan-field="abzuege"]').textContent).toBe('keine');
    expect(one('[data-plan-field="abzuege"]').getAttribute('data-kit-field-value')).toBe('set');
    expect(one('[data-plan-field="betreff"]').getAttribute('data-kit-field-value')).toBe('edit');
  });

  it('Abzug: nur mit gewählter Fläche; abziehen, übermessen, über den Rand ohne Menge; Entfernen und Rückgängig', async () => {
    const s = await open();
    await calibrate('100');
    // free points: no snapping to the drawing
    fireEvent.click(one('[data-plan-snap-switch]'));
    tool('flaeche');
    fireEvent.click(one('[data-plan-shape="rechteck"]'));
    clickAt(100, 100);
    clickAt(300, 250);
    expect(one('[data-plan-tool="abzug"]').hasAttribute('disabled')).toBe(false);
    fireEvent.click(one('[data-plan-draw-deduction]'));
    expect(one('[data-plan-tool="abzug"]').getAttribute('aria-pressed')).toBe('true');
    clickAt(150, 150);
    clickAt(200, 200);
    expect(s.markings.markups[0]?.abzuege).toHaveLength(1);
    expect(all('[data-plan-deduction="abziehen"]')).toHaveLength(1);
    expect(one('[data-plan-field="brutto"]').textContent).toMatch(/^\d+,\d\d m²$/);
    expect(one('[data-plan-field="abzuege"]').textContent).toMatch(/^\d+,\d\d m²$/);
    expect(one('[data-plan-formula]').textContent).toMatch(/^\d+,\d\d m² − 1 Abzug \(\d+,\d\d m²\) = \d+,\d\d m²; brutto: /);
    // the planner's switch, nothing proposed
    expect(one('[data-plan-deduction-mode="abziehen"]').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(one('[data-plan-deduction-mode="übermessen"]'));
    expect(all('[data-plan-deduction="übermessen"]')).toHaveLength(1);
    expect(one('[data-plan-formula]').textContent).toContain('übermessen, nicht abgezogen: Abzug 1');
    // over the edge: never clipped, the value stays empty and says why
    clickAt(250, 200);
    clickAt(350, 300);
    expect(all('[data-plan-deduction][data-plan-deduction-problem]')).toHaveLength(1);
    expect(one('[data-plan-deduction-sign]').textContent).toBe('!');
    expect(one('[data-plan-field="menge"]').textContent).toContain('Abzug 2 ragt über den Rand der Fläche');
    expect(one('[data-test-properties] [data-plan-deduction-problem]').textContent).toBe('Abzug 2 ragt über den Rand der Fläche.');
    expect(listText()).toContain('ohne Menge');
    fireEvent.click(all('[data-plan-deduction-remove]')[1] as HTMLElement);
    expect(s.markings.markups[0]?.abzuege).toHaveLength(1);
    expect(all('[data-plan-deduction-problem]')).toHaveLength(0);
    act(() => s.undo());
    expect(s.markings.markups[0]?.abzuege).toHaveLength(2);
    // choosing nothing gives the tool up
    act(() => s.select(null));
    expect(s.get().tool).toBe('auswahl');
  });

  it('Höhe einer Länge: Wandfläche wählen, ohne Höhe kein Wert; deutsche Zahl; die Liste zeigt die gezählte Menge; Rückgängig', async () => {
    const s = await open();
    await calibrate('100');
    fireEvent.click(one('[data-plan-snap-switch]'));
    tool('strecke');
    clickAt(100, 100);
    clickAt(300, 100);
    const length = one('[data-plan-field="menge"]').textContent ?? '';
    expect(length).toMatch(/^\d+,\d\d m$/);
    expect(one('[data-plan-quantity="laenge"]').getAttribute('aria-pressed')).toBe('true');
    // no height, nothing chosen: no wall area shown yet
    expect(document.querySelector('[data-plan-field="abgeleitet"]')).toBeNull();
    // the planner chooses Wandfläche before typing a height: no value, the row says why, never 0
    fireEvent.click(one('[data-plan-quantity="wandflaeche"]'));
    expect(one('[data-plan-field="abgeleitet"]').textContent).toBe('fehlt: Die Höhe fehlt; ohne Höhe keine Wandfläche.');
    expect(listText()).toContain('ohne Menge');
    // the rule is a tip beside the value, not a sentence on the surface
    expect(one('[data-plan-no-openings]').getAttribute('aria-description')).toBe('Öffnungen werden von einer Wandfläche aus einer Länge nicht abgezogen.');
    // typed with a decimal comma; a run of typing is one undo step
    fireEvent.change(field('Höhe (Z) in m'), { target: { value: '2,' } });
    expect(one('[data-plan-not-a-number]').textContent).toContain('„2,“ ist keine Zahl');
    fireEvent.change(field('Höhe (Z) in m'), { target: { value: '2,75' } });
    expect(document.querySelector('[data-plan-not-a-number]')).toBeNull();
    expect(s.markings.markups[0]).toMatchObject({ hoehe: 2.75, menge: 'wandflaeche' });
    expect(one('[data-plan-field="abgeleitet"]').textContent).toMatch(/^\d+,\d\d m²$/);
    // the measurement stays as its own value; the formula of the wall area names both
    expect(one('[data-plan-field="menge"]').textContent).toBe(length);
    expect(one('[data-plan-formula]').textContent).toMatch(new RegExp(`^Wandfläche: ${length} × 2,75 m = \\d+,\\d\\d m²; Länge: `));
    // the list (PF): the measurement under „Messung“, the height in its field, the wall area under „Ergebnis“
    expect(one('[data-plan-row] [data-plan-cell="messung"]').textContent).toBe(length);
    expect((one('[data-plan-row] [data-plan-height-input]') as HTMLInputElement).value).toBe('2,75');
    expect(one('[data-plan-row] [data-plan-cell="ergebnis"]').textContent).toMatch(/^\d+,\d\d m²$/);
    // back to Länge: the list shows the length; the wall area's formula stands beside it
    fireEvent.click(one('[data-plan-quantity="laenge"]'));
    expect(one('[data-plan-row] [data-plan-cell="messung"]').textContent).toBe(length);
    expect(one('[data-plan-formula="abgeleitet"]').textContent).toContain('× 2,75 m');
    act(() => s.undo());
    expect(s.markings.markups[0]?.menge).toBe('wandflaeche');
    act(() => s.undo());
    expect(s.markings.markups[0]).not.toHaveProperty('hoehe');
    expect(field('Höhe (Z) in m').value).toBe('');
  });

  it('Höhe einer Fläche: dasselbe eine Feld „Höhe (Z)“, Volumen aus netto × Höhe in m³', async () => {
    const s = await open();
    await calibrate('100');
    fireEvent.click(one('[data-plan-snap-switch]'));
    tool('flaeche');
    fireEvent.click(one('[data-plan-shape="rechteck"]'));
    clickAt(100, 100);
    clickAt(300, 250);
    // one field for lines and areas, with its hint; no field „Tiefe“
    expect(field('Höhe (Z) in m').getAttribute('title')).toBe('Maß senkrecht zum Plan: Wandhöhe, Raumhöhe oder Schichtdicke.');
    expect(document.querySelector('input[aria-label^="Tiefe"]')).toBeNull();
    // Volumen chosen before a height: no value, the reason in words, never 0
    fireEvent.click(one('[data-plan-quantity="volumen"]'));
    expect(one('[data-plan-field="abgeleitet"]').textContent).toBe('fehlt: Die Höhe fehlt; ohne Höhe kein Volumen.');
    fireEvent.change(field('Höhe (Z) in m'), { target: { value: '0,3' } });
    expect(s.markings.markups[0]).toMatchObject({ hoehe: 0.3, menge: 'volumen' });
    expect(s.markings.markups[0]).not.toHaveProperty('tiefe');
    expect(one('[data-plan-field="abgeleitet"]').textContent).toMatch(/^\d+,\d\d m³$/);
    expect(one('[data-plan-field="menge"]').textContent).toMatch(/^\d+,\d\d m²$/);
    expect(one('[data-plan-formula]').textContent).toMatch(/^Volumen: \d+,\d\d m² × 0,30 m = \d+,\d\d m³; Fläche: /);
    expect(one('[data-plan-row] [data-plan-cell="messung"]').textContent).toMatch(/^\d+,\d\d m²$/);
    expect(one('[data-plan-row] [data-plan-cell="ergebnis"]').textContent).toMatch(/^\d+,\d\d m³$/);
    expect(document.querySelector('[data-plan-no-openings]')).toBeNull();
  });

  it('ohne Kalibrierung fehlt die Menge mit Grund, nie 0', async () => {
    await open();
    mode('messen');
    tool('strecke');
    clickAt(100, 100);
    clickAt(300, 100);
    expect(listText()).toContain('ohne Menge');
    expect(one('[data-plan-field="menge"]').textContent).toContain('fehlt: Seite 1 ist nicht kalibriert');
    expect(listText()).not.toMatch(/\b0,00 m\b/);
  });

  it('Winkel aus drei Klicks in Grad, Polylinie bis Enter', async () => {
    const s = await open();
    mode('messen');
    // free points: no snapping to the drawing
    fireEvent.click(one('[data-plan-snap-switch]'));
    tool('winkel');
    clickAt(300, 100);
    clickAt(100, 100);
    clickAt(100, 300);
    expect(listText()).toContain('90,0°');
    tool('polylinie');
    clickAt(100, 100);
    clickAt(200, 100);
    clickAt(200, 200);
    expect(one('[data-plan-points]').textContent).toBe('3 Punkte');
    fireEvent.keyDown(one('[data-plan-canvas]'), { key: 'Enter' });
    expect(s.markings.markups.map((m) => m.art)).toEqual(['winkel', 'polylinie']);
  });

  it('Radius aus Mittelpunkt und Punkt oder drei Punkten, Durchmesser, Umfang: Kreis und Wert am Plan, Eigenschaften, Liste, Rückgängig', async () => {
    const s = await open();
    await calibrate('100');
    fireEvent.click(one('[data-plan-snap-switch]'));
    tool('radius');
    expect(one('[data-plan-circle-by="zwei-punkte"]').getAttribute('aria-pressed')).toBe('true');
    expect(one('[data-plan-circle-by="zwei-punkte"]').textContent).toBe('Mittelpunkt und Punkt');
    clickAt(200, 200);
    clickAt(260, 200);
    expect(s.markings.markups[0]?.art).toBe('radius');
    expect(all('[data-plan-marking="radius"] [data-plan-circle]')).toHaveLength(1);
    const radius = one('[data-plan-field="menge"]').textContent ?? '';
    expect(radius).toMatch(/^\d+,\d\d m$/);
    expect(one('[data-plan-marking="radius"] [data-plan-value]').textContent).toBe(`r = ${radius}`);
    expect(one('[data-plan-field="typ"]').textContent).toBe('Radius · Mittelpunkt und Punkt');
    expect(one('[data-plan-formula]').textContent).toMatch(/^Radius vom Mittelpunkt zum Punkt auf dem Kreis, Seite 1, /);
    expect(document.querySelector('[data-plan-field="zaehlt"]')).toBeNull();
    // three points on one line: no value, the reason in words
    fireEvent.click(one('[data-plan-circle-by="drei-punkte"]'));
    clickAt(100, 400);
    clickAt(200, 400);
    expect(s.markings.markups).toHaveLength(1);
    clickAt(300, 400);
    expect(s.markings.markups[1]?.punkte).toHaveLength(3);
    expect(one('[data-plan-field="menge"]').textContent).toBe('fehlt: Die drei Punkte liegen auf einer Geraden; durch sie geht kein Kreis.');
    expect(document.querySelector('[data-plan-selected] [data-plan-circle]')).toBeNull();
    tool('durchmesser');
    fireEvent.click(one('[data-plan-circle-by="zwei-punkte"]'));
    expect(one('[data-plan-circle-by="zwei-punkte"]').textContent).toBe('zwei Punkte gegenüber');
    clickAt(400, 200);
    clickAt(520, 200);
    expect(one('[data-plan-marking="durchmesser"] [data-plan-value]').textContent).toMatch(/^Ø \d+,\d\d m$/);
    // radius and diameter are listed, not summed
    expect(listText()).toContain('Durchmesser');
    expect(document.querySelector('[data-plan-sums]')).toBeNull();
    tool('umfang');
    fireEvent.click(one('[data-plan-shape="rechteck"]'));
    clickAt(100, 100);
    clickAt(300, 250);
    expect(s.markings.markups[3]).toMatchObject({ art: 'umfang', form: 'rechteck' });
    expect(one('[data-plan-field="typ"]').textContent).toBe('Umfang · Rechteck');
    expect(one('[data-plan-field="menge"]').textContent).toMatch(/^\d+,\d\d m$/);
    expect(one('[data-plan-field="eckpunkte"]').textContent).toBe('4');
    expect(one('[data-plan-formula]').textContent).toMatch(/^Umfang über 4 Eckpunkte, geschlossen, Seite 1, /);
    // an Umfang takes a height like a Länge
    expect(field('Höhe (Z) in m')).not.toBeNull();
    act(() => s.undo());
    expect(s.markings.markups.map((m) => m.art)).toEqual(['radius', 'radius', 'durchmesser']);
  });

  it('Seitenwechsel: Kalibrierung und Markierungen gelten je Seite', async () => {
    const s = await open();
    await calibrate('100');
    tool('flaeche');
    fireEvent.click(one('[data-plan-shape="rechteck"]'));
    clickAt(100, 100);
    clickAt(300, 250);
    fireEvent.click(one('[data-plan-page-step="vor"]'));
    await settle();
    await waitFor(() => expect(s.modelNow()).not.toBeNull());
    expect(one('[data-plan-scale]').getAttribute('data-plan-scale')).toBe('nein');
    expect(all('[data-plan-marking="flaeche"]')).toHaveLength(0);
    clickAt(100, 100);
    clickAt(300, 250);
    expect(all('[data-plan-marking="flaeche"]')).toHaveLength(1);
    expect(listText()).toContain('ohne Menge');
    // a row of page 1 chosen in the list shows page 1
    fireEvent.click(all('[data-plan-row]')[0] as HTMLElement);
    await settle();
    expect(s.get().page).toBe(1);
  });
});

describe('Planansicht: Maßstab je Ausschnitt', () => {
  it('Ausschnitt aufziehen, 1:20 geben: eine Länge darin nimmt seinen Maßstab und nennt ihn; die Leiste zeigt den Maßstab unter dem Zeiger', async () => {
    const s = await open();
    mode('messen');
    fireEvent.click(one('[data-plan-snap-switch]'));
    tool('ausschnitt');
    clickAt(100, 100);
    expect(all('[data-plan-draft]')).toHaveLength(1);
    clickAt(300, 250);
    expect(s.regions).toHaveLength(1);
    // drawn with its name and scale in words; chosen, its properties show
    expect(one('[data-plan-region]').textContent).toBe('Ausschnitt 1 · nicht kalibriert');
    expect(one('[data-plan-properties]').getAttribute('data-plan-properties')).toBe('ausschnitt');
    expect(all('[data-plan-handle]')).toHaveLength(4);
    fireEvent.change(field('Name'), { target: { value: 'Detail A' } });
    fireEvent.change(field('Maßstab des Ausschnitts 1:'), { target: { value: '20' } });
    fireEvent.click(one('[data-plan-region-scale]'));
    expect(one('[data-plan-region]').textContent).toBe('Detail A · 1:20');
    expect(s.regions[0]?.kalibrierung?.massstab).toBe(20);
    // the page itself stays uncalibrated: a length inside the region has a value all the same, one outside has none
    tool('strecke');
    clickAt(150, 150);
    clickAt(250, 150);
    expect(one('[data-plan-field="menge"]').textContent).toMatch(/^\d+,\d\d m$/);
    expect(one('[data-plan-formula]').textContent).toContain('Seite 1, Ausschnitt „Detail A“, Maßstab 1:20 (vom Planer angegeben)');
    expect(one('[data-plan-field="ausschnitt"]').textContent).toBe('Detail A');
    clickAt(400, 300);
    clickAt(500, 300);
    expect(one('[data-plan-field="menge"]').textContent).toBe('fehlt: Seite 1 ist nicht kalibriert; ohne Maßstab keine Menge.');
    // across the border: no value, the reason names the region
    clickAt(250, 200);
    clickAt(400, 200);
    expect(one('[data-plan-field="menge"]').textContent).toContain('Die Punkte liegen in verschiedenen Maßstäben (Ausschnitt „Detail A“ und Seite 1 außerhalb der Ausschnitte)');
    // the scale under the pointer
    fireEvent.pointerMove(one('[data-plan-canvas]'), { clientX: 200, clientY: 200 });
    expect(one('[data-plan-scale]').textContent).toBe('· Ausschnitt „Detail A“ 1:20');
    expect(one('[data-plan-scale]').getAttribute('data-plan-scale')).toBe('ja');
    fireEvent.pointerMove(one('[data-plan-canvas]'), { clientX: 500, clientY: 400 });
    expect(one('[data-plan-scale]').textContent).toBe('· nicht kalibriert');
    fireEvent.pointerMove(one('[data-plan-canvas]'), { clientX: 120, clientY: 120 });
    fireEvent.pointerLeave(one('[data-plan-canvas]'));
    expect(one('[data-plan-scale]').textContent).toBe('· nicht kalibriert');
  });

  it('überlappend abgelehnt mit Grund; am Rahmen wählen, löschen ändert die Werte, Rückgängig holt ihn zurück; „Maßstab kalibrieren“ gilt dem gewählten', async () => {
    const s = await open();
    await calibrate('100');
    fireEvent.click(one('[data-plan-snap-switch]'));
    tool('ausschnitt');
    clickAt(100, 100);
    clickAt(300, 250);
    // with the region chosen, „Maßstab kalibrieren“ calibrates it, and the bar says so
    tool('kalibrieren');
    expect(one('[data-plan-calibrate-for]').textContent).toBe('für Ausschnitt „Ausschnitt 1“');
    fireEvent.change(document.querySelector('input[aria-label="Maßstab 1:"]') as HTMLInputElement, { target: { value: '20' } });
    fireEvent.click(one('[data-plan-set-scale]'));
    expect(s.regions[0]?.kalibrierung?.massstab).toBe(20);
    expect(s.markings.calibrations.get(1)?.massstab).toBe(100);
    // overlapping another: not made, the reason beside the plan
    tool('ausschnitt');
    clickAt(200, 200);
    clickAt(400, 400);
    expect(s.regions).toHaveLength(1);
    // a notice: it pops up (the layout's window for warnings), not a line on the surface (PF)
    expect(warned.at(-1)).toContain('Ausschnitt „Ausschnitt 2“ würde Ausschnitt „Ausschnitt 1“ überlappen');
    expect(one('[data-plan-options]')?.textContent ?? '').not.toContain('überlappen');
    // touching its edge is allowed
    clickAt(300, 100);
    clickAt(400, 250);
    expect(s.regions).toHaveLength(2);
    tool('strecke');
    clickAt(150, 150);
    clickAt(250, 150);
    const inside = one('[data-plan-field="menge"]').textContent ?? '';
    // choose the first region at its frame; deleting it gives the length the page's scale (five times as long)
    tool('auswahl');
    fireEvent.pointerDown(one('[data-plan-canvas]'), { button: 0, clientX: 100, clientY: 175, pointerId: 1 });
    fireEvent.pointerUp(one('[data-plan-canvas]'), { pointerId: 1 });
    expect(one('[data-plan-properties]').getAttribute('data-plan-properties-of')).toBe(s.regions[0]?.id);
    fireEvent.click(one('[data-plan-region-remove]'));
    expect(s.regions).toHaveLength(1);
    act(() => s.select(s.markings.markups[0]?.id ?? null));
    const onPage = one('[data-plan-field="menge"]').textContent ?? '';
    const n = (x: string) => Number.parseFloat(x.replace(',', '.'));
    expect(n(onPage)).toBeCloseTo(n(inside) * 5, 1);
    act(() => s.undo());
    expect(s.regions).toHaveLength(2);
    expect(one('[data-plan-field="menge"]').textContent).toBe(inside);
  });
});

describe('Planansicht: markieren', () => {
  it('Text, Wolke, Legende mit Pfeil und Stempel; der Stempel trägt Wort, Kürzel und Datum', async () => {
    const s = await open('JA');
    mode('markieren');
    tool('text');
    clickAt(150, 150);
    tool('wolke');
    fireEvent.click(one('[data-plan-shape="rechteck"]'));
    clickAt(100, 100);
    clickAt(200, 200);
    tool('legende');
    clickAt(120, 120);
    clickAt(400, 80);
    tool('stempel');
    fireEvent.click(one('[data-plan-stamp-word="Frage"]'));
    clickAt(500, 300);
    expect(s.markings.markups.map((m) => m.art)).toEqual(['text', 'wolke', 'legende', 'stempel']);
    expect(all('[data-plan-marking]')).toHaveLength(4);
    const stamp = s.markings.markups[3];
    expect(stamp?.stempel).toMatchObject({ wort: 'Frage', kuerzel: 'JA' });
    // no Status for now (PF): the stamp's word says it
    expect(stamp).not.toHaveProperty('status');
    expect(one('[data-plan-marking="stempel"]').textContent).toMatch(/^FRAGE · JA · \d\d\.\d\d\.\d{4}$/);
    expect(one('[data-plan-field="menge"]') ?? null).toBeNull();
    expect(listText()).toContain('Stempel');
  });
});

describe('Auswahl, Eigenschaften, Rückgängig', () => {
  async function area() {
    const s = await open();
    await calibrate('100');
    tool('flaeche');
    fireEvent.click(one('[data-plan-shape="rechteck"]'));
    clickAt(100, 100);
    clickAt(300, 250);
    return s;
  }

  it('Betreff und Ebene in „Eigenschaften“ ändern die Liste; kein Status, keine LV-Position (PF); Tippen ist ein Schritt zum Rückgängigmachen', async () => {
    const s = await area();
    fireEvent.change(field('Betreff'), { target: { value: 'C' } });
    fireEvent.change(field('Betreff'), { target: { value: 'Café Linoleum' } });
    fireEvent.change(field('Ebene'), { target: { value: 'Bodenbelag' } });
    expect(document.querySelector('[data-test-properties] [aria-label="Status"]')).toBeNull();
    expect(document.querySelector('[data-plan-field="oz"]')).toBeNull();
    expect(all('[data-test-properties] [data-plan-properties-tab]').map((x) => x.textContent)).toEqual(['Markierung', 'Messung', 'Maßstab']);
    const row = one('[data-plan-row]');
    expect(row.textContent).toContain('Café Linoleum');
    expect(row.textContent).toContain('Bodenbelag');
    expect(all('[data-plan-list] th').map((th) => th.textContent)).toEqual(['Typ', 'Betreff', 'Ebene', 'Messung', 'Höhe', 'Ergebnis', 'Farbe']);
    expect(row.getAttribute('aria-selected')).toBe('true');
    expect(one('[data-test-properties] [data-kit-type-name]').textContent).toBe('Café Linoleum');
    s.undo();
    await settle();
    expect(one('[data-plan-row]').textContent).not.toContain('Bodenbelag');
    s.undo();
    await settle();
    expect(one('[data-plan-row]').textContent).toContain('Fläche 1');
    s.redo();
    await settle();
    expect(one('[data-plan-row]').textContent).toContain('Café Linoleum');
  });

  it('Entf löscht die gewählte Markierung, Strg+Z holt sie zurück; ohne Wahl zeigt „Eigenschaften“ das Dokument', async () => {
    await area();
    fireEvent.keyDown(one('[data-plan-canvas]'), { key: 'Delete' });
    expect(all('[data-plan-row]')).toHaveLength(0);
    expect(one('[data-plan-properties]').getAttribute('data-plan-properties')).toBe('dokument');
    expect(one('[data-test-properties]').textContent).toContain('plan.pdf');
    expect(one('[data-test-properties]').textContent).toContain('1:100');
    fireEvent.keyDown(one('[data-plan-canvas]'), { key: 'z', ctrlKey: true });
    expect(all('[data-plan-row]')).toHaveLength(1);
  });

  it('mit „Auswählen“ ein Klick wählt, ein Eckpunkt lässt sich ziehen und die Fläche rechnet neu', async () => {
    const s = await area();
    s.select(null);
    await settle();
    tool('auswahl');
    fireEvent.pointerDown(one('[data-plan-canvas]'), { button: 0, clientX: 200, clientY: 180, pointerId: 1 });
    fireEvent.pointerUp(one('[data-plan-canvas]'), { pointerId: 1 });
    expect(all('[data-plan-handle]')).toHaveLength(4);
    const before = s.markings.markups[0]?.punkte.map((p) => ({ ...p }));
    const value = one('[data-plan-field="menge"]').textContent;
    fireEvent.pointerDown(one('[data-plan-canvas]'), { button: 0, clientX: 300, clientY: 250, pointerId: 1 });
    fireEvent.pointerMove(one('[data-plan-canvas]'), { clientX: 360, clientY: 300, pointerId: 1 });
    fireEvent.pointerMove(one('[data-plan-canvas]'), { clientX: 400, clientY: 330, pointerId: 1 });
    fireEvent.pointerUp(one('[data-plan-canvas]'), { pointerId: 1 });
    expect(s.markings.markups[0]?.punkte).not.toEqual(before);
    expect(one('[data-plan-field="typ"]').textContent).toBe('Fläche · Polygon');
    expect(one('[data-plan-field="menge"]').textContent).not.toBe(value);
    // the drag is one step back
    s.undo();
    expect(s.markings.markups[0]?.punkte).toEqual(before);
  });

  it('die Liste filtert nach Ebene und sagt „n von m“', async () => {
    const s = await area();
    fireEvent.change(field('Ebene'), { target: { value: 'Bodenbelag' } });
    // a new marking goes to the layer of the chosen one: Esc chooses none first
    fireEvent.keyDown(one('[data-plan-canvas]'), { key: 'Escape' });
    mode('messen');
    tool('strecke');
    clickAt(100, 400);
    clickAt(300, 400);
    expect(one('[data-plan-markings-count]').textContent).toBe('2');
    fireEvent.click(one('[data-plan-filter-switch]'));
    fireEvent.change(document.querySelector('[data-plan-filter] select[aria-label="Ebene"]') as HTMLSelectElement, { target: { value: '=Bodenbelag' } });
    expect(all('[data-plan-row]')).toHaveLength(1);
    expect(one('[data-plan-markings-count]').textContent).toBe('1 von 2');
    expect(document.querySelector('[data-plan-filter] select[aria-label="Status"]')).toBeNull();
    fireEvent.change(document.querySelector('[data-plan-filter] select[aria-label="Ebene"]') as HTMLSelectElement, { target: { value: '=' } });
    expect(all('[data-plan-row]')).toHaveLength(1);
    expect(one('[data-plan-row] [data-plan-cell="typ"]').textContent).toBe('Länge');
    act(() => s.remove(s.markings.markups[1]?.id ?? ''));
    expect(all('[data-plan-row]')).toHaveLength(0);
    expect(listText()).toContain('Keine Markierung passt zum Filter.');
    expect(s.markings.markups).toHaveLength(1);
  });
});

describe('Ebenen, Seiten, Lesezeichen, Suche', () => {
  it('eine Ebene der Markierungen und eine der PDF aus- und einblenden, mit Zeichen und Wort', async () => {
    const s = await open();
    mode('messen');
    tool('strecke');
    clickAt(100, 100);
    clickAt(300, 100);
    s.change(s.markings.markups[0]?.id ?? '', (m) => ({ ...m, ebene: 'Sockel' }));
    await settle();
    const markingLayer = one('[data-plan-layer="markierung"]');
    expect(markingLayer.textContent).toContain('Sockel');
    fireEvent.click(markingLayer.querySelector('[data-plan-layer-switch]') as HTMLElement);
    expect(all('[data-plan-marking]')).toHaveLength(0);
    expect(one('[data-plan-layer="markierung"]').hasAttribute('data-plan-layer-hidden')).toBe(true);
    expect(one('[data-plan-layer="markierung"]').textContent).toContain('ausgeblendet');
    expect(one('[data-plan-layer="markierung"] [data-plan-layer-switch]').getAttribute('aria-label')).toBe('Sockel einblenden');
    // the PDF's own layers: hiding one draws the page anew with the layer switched off
    const pdfRows = all('[data-plan-layer="pdf"]');
    expect(pdfRows.map((r) => r.querySelector('[data-plan-layer-name]')?.textContent)).toEqual(['Grundriss', 'Möblierung']);
    const drawnBefore = pdf.renders.length;
    fireEvent.click(pdfRows[1]?.querySelector('[data-plan-layer-switch]') as HTMLElement);
    await settle();
    expect(pdf.visible.g2).toBe(false);
    expect(pdf.renders.length).toBeGreaterThan(drawnBefore);
    expect(pdf.renders.at(-1)).toHaveProperty('optionalContentConfigPromise');
  });

  it('Seiten als Miniaturen: die gezeigte ist markiert, ein Klick springt', async () => {
    const s = await open();
    render(
      <DesignFrame value={BARE}>
        <PlanPages session={s} />
        <PlanBookmarks session={s} />
        <PlanSearch session={s} />
      </DesignFrame>,
    );
    await settle();
    expect(all('[data-plan-page]')).toHaveLength(2);
    expect(one('[data-plan-page="1"]').getAttribute('aria-current')).toBe('page');
    fireEvent.click(one('[data-plan-page="2"]'));
    expect(s.get().page).toBe(2);
    expect(one('[data-plan-page="2"]').hasAttribute('data-plan-page-current')).toBe(true);
    // the PDF's outline: a click on a bookmark shows its page
    fireEvent.click(one('[data-plan-bookmark="Grundrisse"]'));
    await settle();
    expect(s.get().page).toBe(1);
    fireEvent.click(one('[data-plan-bookmark="Obergeschoss"]'));
    await settle();
    expect(s.get().page).toBe(2);
    // the search over the text: hits by page, a click shows the page and marks the hit
    fireEvent.change(document.querySelector('input[aria-label="In der PDF suchen"]') as HTMLInputElement, { target: { value: 'erdgeschoss' } });
    await settle();
    await waitFor(() => expect(all('[data-plan-hit-row]')).toHaveLength(2));
    expect(one('[data-kit-search-count]').textContent).toBe('2 Treffer');
    fireEvent.click(one('[data-plan-hit-row="0"]'));
    await settle();
    expect(s.get().page).toBe(1);
    expect(all('[data-plan-hit]')).toHaveLength(1);
  });
});

describe('Markierungsdatei und Aufmaß', () => {
  it('speichern und wieder laden; eine Datei einer anderen PDF fragt zuerst', async () => {
    const s = await open();
    await calibrate('100');
    tool('strecke');
    clickAt(100, 100);
    clickAt(300, 100);
    expect(s.unsaved()).toBe(true);
    const words = BARE.texts.planviewer;
    expect(saveMarkings(s, words)).toBe('Markierungen gespeichert als plan.markierungen.json.');
    expect(s.unsaved()).toBe(false);
    const text = handed[0]?.content as string;
    expect(readMarkingFile(text).ok).toBe(true);
    s.remove(s.markings.markups[0]?.id ?? '');
    expect(s.markings.markups).toHaveLength(0);
    const ask = vi.fn(() => true);
    expect(loadMarkings(s, text, words, ask)).toBe('1 Markierung geladen.');
    expect(ask).not.toHaveBeenCalled();
    expect(s.markings.markups).toHaveLength(1);
    expect(s.markings.calibrations.get(1)?.massstab).toBe(100);
    expect(s.unsaved()).toBe(false);
    // another PDF's file: the person is asked in words, and a „no“ changes nothing
    const other = text.replace('"name": "plan.pdf"', '"name": "Grundriss OG.pdf"');
    const no = vi.fn((_question: string) => false);
    expect(loadMarkings(s, other, words, no)).toBeNull();
    expect(no.mock.calls[0]?.[0]).toContain('Die Markierungen gehören zu „Grundriss OG.pdf“, geöffnet ist „plan.pdf“.');
    expect(loadMarkings(s, '{"format":"lvstudio-markierungen","version":9}', words, ask)).toContain('Fassung 9');
  });

  it('die Liste geht als CSV hinaus: ohne Status und LV-Position, kein Aufmaß (DA11); Höhe, Wandfläche und Volumen als eigene Spalten (PF)', async () => {
    const s = await open();
    await calibrate('100');
    tool('flaeche');
    fireEvent.click(one('[data-plan-shape="rechteck"]'));
    clickAt(100, 100);
    clickAt(300, 250);
    expect(document.querySelector('[data-plan-export="da11"]')).toBeNull();
    fireEvent.change(field('Raum'), { target: { value: '0.21' } });
    fireEvent.change(one('[data-plan-row] [data-plan-height-input]'), { target: { value: '0,3' } });
    expect(s.markings.markups[0]?.hoehe).toBe(0.3);
    fireEvent.click(one('[data-plan-export="csv"]'));
    expect(handed[0]?.name).toBe('plan_Markups.csv');
    const [head, row] = String(handed[0]?.content).replace(/^﻿/, '').split('\r\n');
    expect(head).toBe('Nr.;Seite;Art;Bezeichnung;Raum;Ebene;Anzahl;Menge;Einheit;Brutto m²;Abzüge m²;Netto m²;Länge m;Höhe m;Wandfläche m²;Volumen m³;Rechenweg;Warum keine Menge;Notiz');
    const cells = row?.split(';') ?? [];
    expect(cells[4]).toBe('0.21');
    expect(cells[13]).toBe('0,300');
    // a Fläche with a height: its volume, no wall area; never 0 where none
    expect(cells[14]).toBe('');
    expect(cells[15]).toMatch(/^\d+,\d{3}$/);
  });

  it('eine Markierung aus einer älteren Datei behält OZ und Status, unsichtbar, und schreibt sie zurück', async () => {
    const s = await open();
    act(() => s.add({ id: 'alt', seite: 1, art: 'strecke', punkte: [{ x: 10, y: 10 }, { x: 110, y: 10 }], fang: [null, null], bezeichnung: 'Sockel', notiz: '', oz: '01.02.0010', status: 'Frage' }));
    await settle();
    expect(listText()).not.toContain('01.02.0010');
    expect(listText()).not.toContain('Frage');
    expect(one('[data-plan-marking="strecke"]').hasAttribute('data-plan-status')).toBe(false);
    saveMarkings(s, BARE.texts.planviewer);
    const back = readMarkingFile(handed[0]?.content as string);
    if (!back.ok) throw new Error(back.reason);
    expect(back.file.state.markups[0]).toMatchObject({ oz: '01.02.0010', status: 'Frage' });
  });

  it('Mitteltaste verschiebt den Plan in jedem Werkzeug; kein Auto-Scroll', async () => {
    await open();
    mode('messen');
    tool('strecke');
    const c = one('[data-plan-canvas]');
    c.scrollLeft = 100;
    c.scrollTop = 80;
    fireEvent.pointerDown(c, { button: 1, clientX: 300, clientY: 300 });
    fireEvent.pointerMove(c, { clientX: 250, clientY: 260 });
    expect(c.scrollLeft).toBe(150);
    expect(c.scrollTop).toBe(120);
    fireEvent.pointerUp(c, { button: 1 });
    fireEvent.pointerMove(c, { clientX: 100, clientY: 100 });
    expect(c.scrollLeft).toBe(150);
    expect(fireEvent.mouseDown(c, { button: 1 })).toBe(false);
  });
});

describe('Eigene Spalten, Höhe am Werkzeug, Formeln und Summen', () => {
  /** A calibrated page with one area drawn by two corners; its value in m². */
  async function withArea() {
    const s = await open('JA');
    await calibrate('100');
    tool('flaeche');
    fireEvent.click(one('[data-plan-shape="rechteck"]'));
    clickAt(100, 100);
    clickAt(300, 250);
    const m = s.markings.markups[0];
    if (!m) throw new Error('keine Fläche');
    return { s, value: markupRow(m, s.markings.calibrations.get(1)).wert as number };
  }
  const definitions = () => all('[data-plan-column-definition]');
  const input = (box: HTMLElement | undefined, label: string) => box?.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement;

  it('in der Liste eine Spalte anlegen, im Kopf benennen, Werte in die Zeile tippen, umbenennen, entfernen; gespeichert und ausgegeben (PF)', async () => {
    const { s } = await withArea();
    // „+ Zahl“ in the list's bar: a number column, its name field in the head
    fireEvent.click(one('[data-plan-add-column-in="liste"][data-plan-add-column="zahl"]'));
    const id = s.columns[0]?.id as string;
    expect(s.columns[0]).toMatchObject({ name: 'Zahl 1', art: 'zahl' });
    const name = () => one(`[data-plan-column-name="${id}"]`) as HTMLInputElement;
    expect(name().value).toBe('Zahl 1');
    fireEvent.change(name(), { target: { value: 'Dicke' } });
    expect(s.columns[0]?.name).toBe('Dicke');
    // a name that cannot be stays in the field, marked, with its reason; the column keeps its name
    fireEvent.change(name(), { target: { value: 'Höhe' } });
    expect(name().getAttribute('aria-invalid')).toBe('true');
    expect(name().getAttribute('title')).toContain('ist schon eine Größe jeder Formel');
    expect(s.columns[0]?.name).toBe('Dicke');
    fireEvent.change(name(), { target: { value: 'Dicke Belag' } });
    expect(s.columns[0]?.name).toBe('Dicke Belag');
    // the value typed in the row, with a decimal comma; not a number: none, never 0
    const cell = () => one(`[data-plan-row] [data-plan-own-input="${id}"]`) as HTMLInputElement;
    expect(cell().getAttribute('aria-label')).toBe('Dicke Belag von Fläche 1');
    fireEvent.change(cell(), { target: { value: '2,' } });
    expect(cell().getAttribute('aria-invalid')).toBe('true');
    expect(s.markings.markups[0]).not.toHaveProperty('werte');
    fireEvent.change(cell(), { target: { value: '2,5' } });
    expect(s.markings.markups[0]?.werte).toEqual({ [id]: 2.5 });
    // a text column beside it
    fireEvent.click(one('[data-plan-add-column-in="liste"][data-plan-add-column="text"]'));
    const textId = s.columns[1]?.id as string;
    fireEvent.change(one(`[data-plan-row] [data-plan-own-input="${textId}"]`), { target: { value: 'Linoleum' } });
    expect(s.markings.markups[0]?.werte).toEqual({ [id]: 2.5, [textId]: 'Linoleum' });
    // typing in a cell is the cell's: Entf removes no marking there
    fireEvent.keyDown(one(`[data-plan-row] [data-plan-own-input="${textId}"]`), { key: 'Delete' });
    expect(s.markings.markups).toHaveLength(1);
    // „Eigenschaften“ shows the same values
    expect(field('Dicke Belag').value).toBe('2,5');
    // saved in the marking file and in the list's exports
    saveMarkings(s, BARE.texts.planviewer);
    const back = readMarkingFile(handed[0]?.content as string);
    if (!back.ok) throw new Error(back.reason);
    expect(back.file.state.columns?.map((c) => c.name)).toEqual(['Dicke Belag', 'Text 1']);
    expect(back.file.state.markups[0]?.werte).toEqual({ [id]: 2.5, [textId]: 'Linoleum' });
    fireEvent.click(one('[data-plan-export="csv"]'));
    const [head, row] = String(handed[1]?.content).split('\r\n');
    expect(head?.endsWith(';Notiz;Dicke Belag;Text 1')).toBe(true);
    expect(row?.endsWith(';2,5;Linoleum')).toBe(true);
    // removed with × in its head (and its values); undo brings both back
    fireEvent.click(one(`[data-plan-own-column="${id}"] [data-plan-column-remove]`));
    expect(s.columns.map((c) => c.name)).toEqual(['Text 1']);
    expect(s.markings.markups[0]?.werte).toEqual({ [textId]: 'Linoleum' });
    act(() => s.undo());
    expect(s.columns.map((c) => c.name)).toEqual(['Dicke Belag', 'Text 1']);
    expect(s.markings.markups[0]?.werte).toEqual({ [id]: 2.5, [textId]: 'Linoleum' });
  });

  it('die Höhe am Werkzeug gilt für jede folgende Linie und Fläche, bis sie geändert wird; vorher Gezeichnetes behält seine (PF)', async () => {
    const s = await open();
    await calibrate('100');
    fireEvent.click(one('[data-plan-snap-switch]'));
    tool('strecke');
    const height = () => one('[data-plan-tool-height] input') as HTMLInputElement;
    expect(height().value).toBe('');
    clickAt(100, 100);
    clickAt(300, 100);
    expect(s.markings.markups[0]).not.toHaveProperty('hoehe');
    fireEvent.change(height(), { target: { value: '2,75' } });
    expect(s.get().toolHeight).toBe(2.75);
    clickAt(100, 200);
    clickAt(300, 200);
    tool('flaeche');
    fireEvent.click(one('[data-plan-shape="rechteck"]'));
    expect(height().value).toBe('2,75');
    clickAt(100, 300);
    clickAt(300, 400);
    expect(s.markings.markups.map((m) => m.hoehe)).toEqual([undefined, 2.75, 2.75]);
    // the list shows the height and what it makes: a wall area, a volume; the first line without height shows none
    const results = all('[data-plan-row] [data-plan-cell="ergebnis"]').map((c) => c.textContent);
    expect(results[0]).toBe('–');
    expect(results[1]).toMatch(/^\d+,\d\d m²$/);
    expect(results[2]).toMatch(/^\d+,\d\d m³$/);
    // changed: the next ones get the new one; the ones drawn keep theirs
    fireEvent.change(height(), { target: { value: '3' } });
    tool('strecke');
    clickAt(100, 500);
    clickAt(300, 500);
    expect(s.markings.markups.map((m) => m.hoehe)).toEqual([undefined, 2.75, 2.75, 3]);
    // emptied: none again; not a number: none, the field says it
    fireEvent.change(height(), { target: { value: 'x' } });
    expect(height().getAttribute('aria-invalid')).toBe('true');
    expect(s.get().toolHeight).toBeNull();
    clickAt(100, 550);
    clickAt(300, 550);
    expect(s.markings.markups[4]).not.toHaveProperty('hoehe');
    // a count takes no height: no field
    tool('zaehlen');
    expect(document.querySelector('[data-plan-tool-height]')).toBeNull();
  });

  it('die Farbe am Werkzeug gilt für jede folgende Markierung, bis sie geändert wird; in der Zeile und in „Eigenschaften“ je Markierung; gespeichert (PF, Befund 9)', async () => {
    const s = await open();
    await calibrate('100');
    fireEvent.click(one('[data-plan-snap-switch]'));
    tool('strecke');
    // swatches instead of words (14 Dec 2026): each its colour's word as name and tooltip, the chosen one aria-checked
    const swatch = (at: string, c: string) => one(`${at} [data-plan-swatch="${c}"]`) as HTMLButtonElement;
    const checked = (at: string) => one(`${at} [role="radio"][aria-checked="true"]`).getAttribute('data-plan-swatch');
    const T = '[data-plan-tool-colour]';
    expect(checked(T)).toBe('standard');
    expect(all(`${T} [role="radio"]`).map((o) => o.getAttribute('aria-label'))).toEqual(['Standard', 'Tinte', 'Blau', 'Rot', 'Grau']);
    expect(all(`${T} [role="radio"]`).map((o) => o.getAttribute('title'))).toEqual(['Standard', 'Tinte', 'Blau', 'Rot', 'Grau']);
    expect(one(`${T} [role="radiogroup"]`).getAttribute('aria-label')).toBe('Farbe für die nächsten Markierungen');
    // the swatch shows the marking's very colour: the plan's name on its fill, „Standard“ none
    expect(swatch(T, 'rot').querySelector('[data-plan-swatch-fill]')?.getAttribute('data-plan-colour')).toBe('rot');
    expect(swatch(T, 'standard').querySelector('[data-plan-swatch-fill]')?.hasAttribute('data-plan-colour')).toBe(false);
    fireEvent.click(swatch(T, 'rot'));
    clickAt(100, 100);
    clickAt(300, 100);
    tool('flaeche');
    fireEvent.click(one('[data-plan-shape="rechteck"]'));
    expect(checked(T)).toBe('rot');
    clickAt(100, 200);
    clickAt(300, 300);
    // the keys of a radio group: one tab stop, the arrows choose the next, Home „Standard“
    expect(swatch(T, 'rot').tabIndex).toBe(0);
    expect(swatch(T, 'blau').tabIndex).toBe(-1);
    fireEvent.keyDown(swatch(T, 'rot'), { key: 'ArrowRight' });
    expect(checked(T)).toBe('grau');
    fireEvent.keyDown(swatch(T, 'grau'), { key: 'Home' });
    expect(checked(T)).toBe('standard');
    mode('markieren');
    tool('text');
    clickAt(400, 400);
    expect(s.markings.markups.map((m) => m.farbe)).toEqual(['rot', 'rot', undefined]);
    // on the plan by its name; the label and the list keep saying what it is
    expect(all('[data-plan-marking][data-plan-colour="rot"]')).toHaveLength(2);
    // chosen in the row: one undo step; „Eigenschaften“ shows the same
    const cell = (id: string) => `[data-plan-colour-input="${id}"]`;
    const area = s.markings.markups[1]?.id as string;
    expect(one(cell(area)).getAttribute('aria-label')).toBe('Farbe von Fläche 1');
    expect(one(cell(area)).getAttribute('role')).toBe('radiogroup');
    expect(checked(cell(area))).toBe('rot');
    const before = s.get().selected ?? null;
    fireEvent.click(swatch(cell(area), 'blau'));
    // a click on a swatch does not choose the row
    expect(s.get().selected ?? null).toBe(before);
    expect(s.markings.markups[1]?.farbe).toBe('blau');
    act(() => s.select(area));
    expect(checked('[data-plan-field="farbe"]')).toBe('blau');
    expect(checked(cell(area))).toBe('blau');
    fireEvent.click(swatch('[data-plan-field="farbe"]', 'standard'));
    expect(s.markings.markups[1]).not.toHaveProperty('farbe');
    act(() => s.undo());
    expect(s.markings.markups[1]?.farbe).toBe('blau');
    // the marking file carries each marking's colour (its field since version 3; nothing new to read)
    saveMarkings(s, BARE.texts.planviewer);
    const back = readMarkingFile(handed[0]?.content as string);
    if (!back.ok) throw new Error(back.reason);
    expect(back.file.state.markups.map((m) => m.farbe)).toEqual(['rot', 'blau', undefined]);
  });

  it('Spalten anlegen und eine Formel; die Summen je Betreff mit Ausgabe', async () => {
    const { s, value } = await withArea();
    fireEvent.click(one('[data-plan-view="spalten"]'));
    expect(listText()).toContain('Noch keine eigenen Spalten');
    fireEvent.click(one('[data-plan-add-column="zahl"]'));
    fireEvent.change(input(definitions()[0], 'Name'), { target: { value: 'Zuschlag' } });
    fireEvent.click(one('[data-plan-add-column="formel"]'));
    fireEvent.change(input(definitions()[1], 'Name'), { target: { value: 'zuschlag' } });
    expect(definitions()[1]?.querySelector('[data-plan-column-problem="name"]')?.textContent).toBe('Eine Spalte „zuschlag“ gibt es schon.');
    fireEvent.change(input(definitions()[1], 'Name'), { target: { value: 'Mit Zuschlag' } });
    // the formula's hint is its field's tooltip, not a sentence on the surface
    expect(input(definitions()[1], 'Formel').getAttribute('title')).toContain('Namen: Wert, Anzahl, Höhe, Zuschlag.');
    fireEvent.change(input(definitions()[1], 'Formel'), { target: { value: 'Wert × (1 + Zuschlag)' } });
    fireEvent.change(input(definitions()[1], 'Einheit'), { target: { value: 'm²' } });
    const formulaId = s.columns[1]?.id as string;
    fireEvent.click(one('[data-plan-view="liste"]'));
    expect(one(`[data-plan-own-cell="${formulaId}"]`).textContent).toBe('ohne Wert');
    expect(one(`[data-plan-own-cell="${formulaId}"]`).getAttribute('title')).toBe('Es fehlt: „Zuschlag“. Ohne diese Eingänge kein Wert.');
    fireEvent.change(one(`[data-plan-row] [data-plan-own-input="${s.columns[0]?.id}"]`), { target: { value: '0,05' } });
    const withExtra = `${germanNumber(value * 1.05, 2)} m²`;
    expect(one(`[data-plan-own-cell="${formulaId}"]`).textContent).toBe(withExtra);
    // „Summen“: by Betreff first; no grouping by LV-Position (PF)
    fireEvent.click(one('[data-plan-view="summen"]'));
    expect(all('[data-plan-group-by] option').map((o) => o.textContent)).toEqual(['Betreff', 'Raum', 'Ebene', 'Seite']);
    expect(all('[data-plan-list="summen"] th').map((th) => th.textContent)).toEqual(['Betreff', 'Menge', 'Einheit', 'Messungen', 'ohne Wert', 'Hinweis']);
    const row = one('[data-plan-sum-row="Fläche 1"]');
    expect(row.querySelector('[data-plan-cell="menge"]')?.textContent).toBe(`${germanNumber(value, 2)} m²`);
    expect(row.querySelector('[data-plan-cell="messungen"]')?.textContent).toBe('1');
    fireEvent.change(one('[data-plan-sum-of]'), { target: { value: formulaId } });
    expect(one('[data-plan-sum-row="Fläche 1"] [data-plan-cell="menge"]').textContent).toBe(withExtra);
    // the rule of the sums is a tip, not a sentence on the surface
    expect(one('[data-plan-sums-note]').getAttribute('aria-description')).toContain('nur gleiche Einheiten');
    fireEvent.change(one('[data-plan-group-by]'), { target: { value: 'raum' } });
    expect(one('[data-plan-sum-row=""] [data-plan-cell="gruppe"]').textContent).toBe('ohne Raum');
    fireEvent.click(one('[data-plan-sums-export="csv"]'));
    expect(handed[0]?.name).toBe('plan_Summen.csv');
    expect(String(handed[0]?.content)).toContain('Raum;Menge;Einheit;Messungen;davon ohne Wert;Rechenweg;Warum keine Summe');
    // removing a column in „Spalten“ removes its values; the formula naming it has no value, with the reason
    fireEvent.click(one('[data-plan-view="spalten"]'));
    fireEvent.click(definitions()[0]?.querySelector('[data-plan-column-remove]') as HTMLElement);
    expect(s.columns.map((c) => c.name)).toEqual(['Mit Zuschlag']);
    expect(definitions()[0]?.querySelector('[data-plan-column-problem="formel"]')?.textContent).toContain('Unbekannter Name „Zuschlag“');
    act(() => s.undo());
    expect(s.columns.map((c) => c.name)).toEqual(['Zuschlag', 'Mit Zuschlag']);
  });
});
