// @vitest-environment jsdom
/**
 * „Vergleichen“ (PW7) as far as jsdom goes: the switch in the bar, the choice of a second page from another open PDF,
 * the legend in words, the alignment by the same page size and by hand (the steps in words, the points on the plan,
 * Backspace, undo of the alignment), the switch „beide · nur alt · nur neu“, the opacity, and „Als PDF ausgeben“. pdf.js
 * is a stand-in that records what it is asked to draw; the vector models (sizes, snapping) are the real ones. jsdom has
 * no 2D canvas: one test gives it a small stand-in that hands back white pixels and a JPEG, so the whole way to the
 * written PDF runs.
 */
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { floorPlanPdf } from '../../../../../packages/plaene/src/test-data/floor-plan.js';
import { DesignFrame } from '../../controls/design.js';
import { BARE } from '../../controls/test-design.js';
import { memoryTipStorage, TipStore } from '../../controls/tips.js';
import { PlanTipBox } from './plan-tip-box.js';
import { PlanDesk, type PlanSession } from './session.js';
import { PlanWorkspace } from './workspace.js';

const pdf = vi.hoisted(() => ({ renders: [] as Record<string, unknown>[] }));
vi.mock('../../pdf-display.js', () => ({
  openPdf: async () => ({
    numPages: 2,
    getPage: async (n: number) => ({
      n,
      getViewport: ({ scale, offsetX = 0, offsetY = 0 }: { scale: number; offsetX?: number; offsetY?: number }) => ({
        width: 1190.55 * scale,
        height: 841.89 * scale,
        transform: [scale, 0, 0, -scale, offsetX, 841.89 * scale + offsetY],
        convertToViewportPoint: (x: number, y: number) => [x, 841.89 - y],
      }),
      render: (o: Record<string, unknown>) => {
        pdf.renders.push({ ...o, page: n });
        return { promise: Promise.resolve(), cancel: () => undefined };
      },
    }),
  }),
}));
const handed = vi.hoisted(() => [] as { name: string; content: Uint8Array | string }[]);
vi.mock('../../controls/download.js', () => ({ download: (name: string, content: Uint8Array | string) => handed.push({ name, content }) }));

// jsdom draws nothing: its canvas gives no 2D context (said quietly here; one test brings a stand-in)
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => {
  cleanup();
  handed.length = 0;
  pdf.renders.length = 0;
  vi.restoreAllMocks();
  document.head.querySelector('[data-test-hues]')?.remove();
});

const one = (sel: string) => document.querySelector(sel) as HTMLElement;
const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  });

/** The notices that popped up (the layout's window for warnings, PF), newest last. */
const warned: string[] = [];
afterEach(() => {
  warned.length = 0;
});
/** The last notice that popped up. */
const notice = () => warned.at(-1) ?? '';

/** Two PDFs open on one desk, „Index a“ (old) and „Index b“ (new), the work area showing „Index b“. */
async function open(): Promise<{ desk: PlanDesk; a: PlanSession; b: PlanSession }> {
  const desk = new PlanDesk();
  const a = desk.open('Grundriss EG Index a.pdf', floorPlanPdf());
  const b = desk.open('Grundriss EG Index b.pdf', floorPlanPdf());
  render(
    <DesignFrame value={{ ...BARE, services: { ...BARE.services, reportWarning: (text: string) => warned.push(text) } }}>
      <div style={{ height: 600 }}>
        <PlanWorkspace session={b} keys />
      </div>
      <PlanTipBox session={b} markingsShown={false} toolboxShown={false} store={new TipStore(memoryTipStorage())} />
    </DesignFrame>,
  );
  await settle();
  await waitFor(() => expect(b.modelNow()).not.toBeNull());
  return { desk, a, b };
}

const choose = async (label: string) => {
  const select = one('[data-plan-compare-choose]') as HTMLSelectElement;
  const option = Array.from(select.options).find((o) => o.textContent === label);
  if (!option) throw new Error(`${label} not offered: ${Array.from(select.options).map((o) => o.textContent).join(' | ')}`);
  fireEvent.change(select, { target: { value: option.value } });
  await settle();
};

describe('Vergleichen: zwei Planstände übereinander', () => {
  it('der Schalter in der Leiste, eine Seite einer anderen offenen PDF, gleiche Größe richtet aus, die Legende sagt es in Worten', async () => {
    const { b } = await open();
    const toggle = one('[data-plan-compare-switch]');
    expect(toggle.textContent).toBe('Vergleichen');
    expect(toggle.getAttribute('data-tip-anchor')).toBe('vergleichen');
    expect(document.querySelector('[data-plan-compare]')).toBeNull();
    fireEvent.click(toggle);
    await settle();
    expect(one('[data-plan-compare-switch]').getAttribute('aria-pressed')).toBe('true');
    // every page of every open PDF but the one shown
    const labels = Array.from((one('[data-plan-compare-choose]') as HTMLSelectElement).options).map((o) => o.textContent);
    expect(labels).toEqual(['Seite wählen …', 'Grundriss EG Index a.pdf · Seite 1', 'Grundriss EG Index a.pdf · Seite 2', 'Grundriss EG Index b.pdf · Seite 2']);
    // the tip of the comparison
    await waitFor(() => expect(document.querySelector('[data-tip-box]')?.getAttribute('data-tip-box')).toBe('pdf.vergleich'));

    await choose('Grundriss EG Index a.pdf · Seite 1');
    const pair = b.markings.comparisons?.[0];
    expect(pair).toMatchObject({ seite: 1, dokument: 'Grundriss EG Index a.pdf', andereSeite: 1, offen: 'neu', wie: 'gleiche-groesse', ausrichtung: { a: 1, b: 0, e: 0, f: 0 } });
    const legend = one('[data-plan-compare-legend]').textContent ?? '';
    expect(legend).toContain('alt: Grundriss EG Index a.pdf, Seite 1');
    expect(legend).toContain('neu: Grundriss EG Index b.pdf, Seite 1');
    expect(one('[data-plan-compare-way]').textContent).toBe('ausgerichtet über die gleiche Seitengröße');
    // the plan drew the second page too, through its alignment; jsdom has no canvas, so only this page is shown, and the bar says why
    await waitFor(() => expect(pdf.renders.some((r) => Array.isArray(r.transform))).toBe(true));
    expect(document.querySelectorAll('[data-plan-sheet] [data-plan-compare-hue]')).toHaveLength(2);
    await waitFor(() => expect(one('[data-plan-compare]').textContent).toContain('Gezeigt wird nur diese Seite: dieser Browser zeichnet hier nicht.'));
    // alt ⇄ neu swaps the words, one undo step
    fireEvent.click(one('[data-plan-compare-swap]'));
    expect(one('[data-plan-compare-legend]').textContent).toContain('alt: Grundriss EG Index b.pdf, Seite 1');
    act(() => b.undo());
    expect(one('[data-plan-compare-legend]').textContent).toContain('alt: Grundriss EG Index a.pdf, Seite 1');
    // the switch and the opacity
    fireEvent.click(one('[data-plan-compare-show="alt"]'));
    expect(b.get().compare?.show).toBe('alt');
    fireEvent.change(one('[data-plan-compare-opacity] input'), { target: { value: '50' } });
    expect(b.get().compare?.opacity).toBe(0.5);
    expect(one('[data-plan-compare-opacity]').textContent).toContain('50 %');
    // the choice is one undo step too
    act(() => b.undo());
    expect(b.markings.comparisons).toBeUndefined();
    act(() => b.redo());
    expect(b.markings.comparisons).toHaveLength(1);
    // „Vergleich beenden“ closes it; the pair stays remembered and comes back with „Vergleichen“
    fireEvent.click(one('[data-plan-compare-end]'));
    expect(document.querySelector('[data-plan-compare]')).toBeNull();
    expect(b.markings.comparisons).toHaveLength(1);
    fireEvent.click(one('[data-plan-compare-switch]'));
    expect(one('[data-plan-compare-way]').textContent).toBe('ausgerichtet über die gleiche Seitengröße');
    // „Vergleich entfernen“ forgets it (undo brings it back)
    fireEvent.click(one('[data-plan-compare-remove]'));
    expect(b.markings.comparisons).toBeUndefined();
    act(() => b.undo());
    expect(b.markings.comparisons).toHaveLength(1);
  });

  it('von Hand ausrichten: je Paar erst alt, dann neu; Punkte am Plan mit Nummer und Stand; Rücktaste; das dritte Paar richtet aus, Rückgängig nimmt es zurück', async () => {
    const { b } = await open();
    fireEvent.click(one('[data-plan-compare-switch]'));
    await settle();
    await choose('Grundriss EG Index a.pdf · Seite 1');
    b.set({ snapOn: false });
    fireEvent.click(one('[data-plan-compare-align-start]'));
    expect(b.get().compare?.step).toBe('ausrichten');
    const step = () => one('[data-plan-compare-step]').textContent;
    expect(step()).toBe('Punkt 1 im alten Plan anklicken');
    await waitFor(() => expect(document.querySelector('[data-tip-box]')?.getAttribute('data-tip-box')).toBe('pdf.vergleich.ausrichten'));
    const canvas = one('[data-plan-canvas]');
    const zoom = b.get().zoom;
    const click = (x: number, y: number) => fireEvent.click(canvas, { clientX: x, clientY: y });
    // three corners: in the old plan where they are, in the new one 10 px further right and 6 px lower
    click(100, 100);
    expect(step()).toBe('Punkt 1 im neuen Plan anklicken');
    expect(one('[data-plan-compare-point="alt"]').textContent).toBe('1 alt');
    // Backspace takes the point back
    fireEvent.keyDown(canvas, { key: 'Backspace' });
    expect(step()).toBe('Punkt 1 im alten Plan anklicken');
    expect(document.querySelector('[data-plan-compare-point]')).toBeNull();
    click(100, 100);
    click(110, 106);
    expect(step()).toBe('Punkt 2 im alten Plan anklicken');
    click(400, 120);
    click(410, 126);
    // two pairs: „Ausrichten“ may be pressed now; a third pair aligns by itself
    expect(one('[data-plan-compare-align-now]').hasAttribute('disabled')).toBe(false);
    click(250, 300);
    click(260, 306);
    const pair = b.markings.comparisons?.[0];
    expect(pair?.wie).toBe('punkte');
    expect(pair?.paare).toHaveLength(3);
    // the new plan lies 10 px right and 6 px lower on screen: the old one moves by that onto it (page y runs up)
    expect(pair?.ausrichtung.a).toBeCloseTo(1, 9);
    expect(pair?.ausrichtung.b).toBeCloseTo(0, 9);
    expect(pair?.ausrichtung.e).toBeCloseTo(10 / zoom, 6);
    expect(pair?.ausrichtung.f).toBeCloseTo(-6 / zoom, 6);
    expect(b.get().compare?.step).toBe('ansehen');
    expect(notice()).toContain('An drei Punktpaaren ausgerichtet: Abweichung im Mittel 0,0 mm, höchstens 0,0 mm auf dem Blatt.');
    expect(one('[data-plan-compare-way]').textContent).toBe('ausgerichtet an 3 Punktpaaren');
    // undo takes the alignment back to the same page size
    act(() => b.undo());
    expect(b.markings.comparisons?.[0]?.wie).toBe('gleiche-groesse');
  });

  it('zwei Punkte aufeinander: nicht ausgerichtet, der Grund steht neben dem Plan', async () => {
    const { b } = await open();
    fireEvent.click(one('[data-plan-compare-switch]'));
    await settle();
    await choose('Grundriss EG Index a.pdf · Seite 1');
    b.set({ snapOn: false });
    fireEvent.click(one('[data-plan-compare-align-start]'));
    const canvas = one('[data-plan-canvas]');
    for (const [x, y] of [
      [100, 100],
      [100, 100],
      [100.2, 100],
      [300, 100],
    ])
      fireEvent.click(canvas, { clientX: x, clientY: y });
    fireEvent.click(one('[data-plan-compare-align-now]'));
    expect(b.markings.comparisons?.[0]?.wie).toBe('gleiche-groesse');
    expect(notice()).toContain('liegen im zweiten Plan aufeinander');
  });

  it('eine gemerkte zweite PDF, die nicht offen ist: in Worten, nichts fällt aus', async () => {
    const { desk, a, b } = await open();
    fireEvent.click(one('[data-plan-compare-switch]'));
    await settle();
    await choose('Grundriss EG Index a.pdf · Seite 1');
    act(() => desk.close(a.id));
    await settle();
    expect(one('[data-plan-compare-missing]').textContent).toBe('„Grundriss EG Index a.pdf“ ist nicht geöffnet: zum Vergleichen diese PDF öffnen (Seite 1). Der Vergleich bleibt gemerkt.');
    expect(one('[data-plan-compare-export]').hasAttribute('disabled')).toBe(true);
    expect(b.markings.comparisons).toHaveLength(1);
  });

  it('„Als PDF ausgeben“: eine neue Datei mit vorgeschlagenem Namen, das Bild und die Legende mit beiden Dateien in Worten', async () => {
    // a small stand-in for the browser's 2D canvas: white pixels, a JPEG from `toBlob`
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 8, 0x00, 0x10, 0x00, 0x20, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 0xff, 0xd9]);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      const { width, height } = this;
      return {
        getImageData: () => ({ data: new Uint8ClampedArray(width * height * 4).fill(255), width, height }),
        putImageData: () => undefined,
        fillRect: () => undefined,
      } as unknown as CanvasRenderingContext2D;
    } as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done: BlobCallback) => done(new Blob([jpeg])));
    // the layout's two hues, as a stylesheet gives them
    const style = document.createElement('style');
    style.setAttribute('data-test-hues', '');
    style.textContent = "[data-plan-compare-hue='alt'] { color: rgb(198, 40, 40); } [data-plan-compare-hue='neu'] { color: rgb(21, 101, 192); }";
    document.head.append(style);
    const { b } = await open();
    fireEvent.click(one('[data-plan-compare-switch]'));
    await settle();
    await choose('Grundriss EG Index a.pdf · Seite 1');
    // with a canvas and the hues the plan shows both pages; the bar has nothing to explain
    await waitFor(() => expect(b.get().compare?.drawn).toBe('ja'));
    fireEvent.click(one('[data-plan-compare-export]'));
    await waitFor(() => expect(handed).toHaveLength(1));
    expect(handed[0]?.name).toBe('Grundriss EG Index b_Vergleich_Seite_1.pdf');
    const text = new TextDecoder('latin1').decode(handed[0]?.content as Uint8Array);
    expect(text).toContain('/Filter /DCTDecode');
    expect(text).toContain('(alt: Grundriss EG Index a.pdf, Seite 1)');
    expect(text).toContain('(neu: Grundriss EG Index b.pdf, Seite 1)');
    expect(text).toContain('(Ausrichtung: ausgerichtet über die gleiche Seitengröße.)');
    // the hues as boxes before the two lines
    expect(text).toContain('0.776 0.157 0.157 rg');
    expect(text).toContain('0.082 0.396 0.753 rg');
    expect(notice()).toContain('Vergleich gespeichert als Grundriss EG Index b_Vergleich_Seite_1.pdf (ein Bild, nicht messbar).');
  });
});
