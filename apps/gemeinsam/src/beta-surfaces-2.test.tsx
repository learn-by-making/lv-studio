// @vitest-environment jsdom
/**
 * Block surfaces, part 2 on the Lindenhof example, one path each:
 * 5. „Mengen zuordnen“: the list with what each position takes, assign (a sum), release, „offen mit
 *    Grund“; „x von y mit Menge“ on the page and in the node's report; quantities without position listed;
 * 6. „Listen → LV“: the four steps — the list, column → field, grouping and quantity, the preview of
 *    what the block gave.
 */
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { arrivedAt, loadExample, trackLastRun, useStack, useStore } from '@lv-studio/app-state';
import { blockAt, isWorkBlock } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { type Design, DesignFrame } from './controls/design.js';
import { setNavigator } from './dock/frame.js';
import { lvTable, lvTableView } from './lv/lv-table.js';
import { NodeInfo, pageForBlock } from './dock/node.js';
import { SharedPage } from './pages.js';
import { BARE } from './controls/test-design.js';
import { TEXTS } from './texts.js';
import { standAt } from './dock/workflow-tabs.js';

const T_OUT = { timeout: 30000 };
const ROOT = fileURLToPath(new NodeURL('../../../beispiele/lindenhof/', import.meta.url));
const FILES: Record<string, Uint8Array> = {};
for (const name of readdirSync(ROOT)) {
  if (/\.(xlsx|x8[1-6]|ifc|csv|txt|pdf|json)$/i.test(name))
    FILES[`lindenhof/${name}`] = new Uint8Array(readFileSync(join(ROOT, name)));
}

const view = lvTableView();
const table = lvTable({
  view,
  set: view.set,
  columns: [{ k: 'oz', w: 90 }],
  texts: {
    noCount: '',
    justificationMissing: '',
    quantityReason: '',
    priceReason: '',
    textReason: '',
    newTitle: '',
    copied: () => '',
  },
  hint: () => {},
});

const st = () => useStore.getState();
/** The bare design, recalculating as the frame does (the run behind „LV erzeugen“). */
const RUNNING: Design = {
  ...BARE,
  services: { ...BARE.services, recalculate: () => st().generateLv() },
};

let stop: () => void = () => undefined;
let unregister: () => void = () => undefined;
beforeAll(async () => {
  stop = trackLastRun();
  await loadExample('lindenhof', FILES);
  unregister = setNavigator((target) => {
    if (target.kind === 'workflow') standAt(target);
  });
}, 60000);
afterAll(() => {
  unregister();
  stop();
});
afterEach(() => cleanup());

function goTo(node: string, station: string): void {
  const tr = useStack
    .getState()
    .stack?.tracks.find((x) => x.id === useStack.getState().activeTrack);
  if (!tr) throw new Error('no track');
  act(() =>
    standAt({
      kind: 'workflow',
      phase: tr.phase,
      track: tr.id,
      trade: tr.trade ?? null,
      station,
      node,
    }),
  );
}
const draw = (node: React.ReactNode) => render(<DesignFrame value={RUNNING}>{node}</DesignFrame>);
const click = (el: Element | null) => act(() => void fireEvent.click(el as HTMLElement));
const MZU = 'wf-quantities/assign-quantities';
const LTL = 'wf-quantities/list2lv';
const configOf = (rid: string) => blockAt(st().workflow, rid)?.config ?? {};
/** The element whose attribute `name` is `value` (keys hold characters a selector would need escaped). */
const byAttr = (name: string, value: string) =>
  [...document.querySelectorAll(`[${name}]`)].find((e) => e.getAttribute(name) === value) ?? null;

describe('Mengen zuordnen and Listen → LV are usable without the Baukasten', () => {
  it('5 · Mengen zuordnen: assign a sum, release, open with a reason; x von y and quantities without position', async () => {
    expect(pageForBlock('assign-quantities')).toBe('mengen-zuordnen');
    goTo('wf-quantities', 'assign-quantities');
    // What arrived: the Positionsliste through IN, the calculated positions from Flächengewerke.
    const arrived = arrivedAt(st().workflow, st().runReport?.outputs, MZU);
    expect(arrived.lv?.length).toBeGreaterThan(0);
    expect(arrived.positions?.length).toBeGreaterThan(0);
    draw(
      <>
        <SharedPage id="mengen-zuordnen" title="" table={table} toLv={() => {}} block={MZU} />
        <NodeInfo id="assign-quantities" />
      </>,
    );
    const count = () =>
      document.querySelector('[data-mzu-zahl]')?.getAttribute('data-mzu-zahl') ?? '';
    expect(count()).toMatch(/^\d+\/\d+$/);
    // The node's report says the same.
    const [a, n] = count().split('/');
    expect(document.querySelector('[data-kp-bericht]')?.textContent).toContain(`${a} von ${n}`);
    // A row without an assignment of its own: assign two calculated quantities in its unit (a sum).
    const assignments = configOf(MZU).assignments as Record<string, unknown>;
    const rows = [...document.querySelectorAll('[data-mzu-bearbeiten]')].map(
      (b) => b.getAttribute('data-mzu-bearbeiten') as string,
    );
    expect(rows.length).toBe(Number(n));
    let key = '';
    for (const k of rows) {
      if (assignments[k] !== undefined) continue;
      click(byAttr('data-mzu-bearbeiten', k));
      if ((document.querySelectorAll('[data-mzu-wahl] input[type="checkbox"]').length ?? 0) >= 2) {
        key = k;
        break;
      }
      click(byAttr('data-mzu-bearbeiten', k));
    }
    expect(key).not.toBe('');
    const ticks = () =>
      [
        ...document.querySelectorAll('[data-mzu-wahl] input[type="checkbox"]'),
      ] as HTMLInputElement[];
    for (const box of ticks()
      .filter((x) => !x.checked)
      .slice(0, 2))
      click(box);
    await waitFor(
      () =>
        expect(Array.isArray((configOf(MZU).assignments as Record<string, unknown>)[key])).toBe(
          true,
        ),
      T_OUT,
    );
    await waitFor(
      () =>
        expect(
          document.querySelector(`[data-mzu-liste] [data-mzu-zustand="zugeordnet"]`),
        ).toBeTruthy(),
      T_OUT,
    );
    // Open with a reason: the assignment goes, the reason stands in the row.
    const reason = document.querySelector(
      `input[aria-label="${TEXTS.trackPages.assign.reason}"]`,
    ) as HTMLInputElement;
    act(() => void fireEvent.change(reason, { target: { value: 'nach Aufmaß' } }));
    click(byAttr('data-mzu-offen', key));
    await waitFor(
      () => expect((configOf(MZU).open as Record<string, unknown>)[key]).toBe('nach Aufmaß'),
      T_OUT,
    );
    expect((configOf(MZU).assignments as Record<string, unknown>)[key]).toBeUndefined();
    await waitFor(
      () =>
        expect(document.body.textContent).toContain(
          TEXTS.trackPages.assign.openWith('nach Aufmaß'),
        ),
      T_OUT,
    );
    // Release: neither an assignment nor a reason.
    click(byAttr('data-mzu-loesen', key));
    await waitFor(
      () => expect((configOf(MZU).open as Record<string, unknown>)[key]).toBeUndefined(),
      T_OUT,
    );
    expect((configOf(MZU).assignments as Record<string, unknown>)[key]).toBeUndefined();
    // Quantities without position are listed as findings, with their numbers.
    const without = (
      (st().runReport?.outputs.get(MZU)?.findings ?? []) as {
        kind: string;
        findings: { kind: string }[];
      }[]
    ).find((f) => f.kind === 'mengen-zuordnen');
    const left = without?.findings.filter((f) => f.kind === 'menge-ohne-position').length ?? 0;
    expect(
      document.querySelector('[data-mzu-ohne-position]')?.getAttribute('data-mzu-ohne-position') ??
        '0',
    ).toBe(String(left));
  });

  it('6 · Listen → LV: the list, the columns, the grouping and the quantity, the preview of the positions', async () => {
    expect(pageForBlock('list2lv')).toBe('liste');
    expect(isWorkBlock('list2lv')).toBe(true);
    goTo('wf-quantities', 'list2lv');
    draw(<SharedPage id="liste" title="" table={table} toLv={() => {}} block={LTL} />);
    // 1 · the list Lindenhof loaded (its door list, read as a free list).
    expect(document.querySelector('[data-ltl-datei]')?.getAttribute('data-ltl-datei')).toBe(
      st().listFile,
    );
    for (const step of ['liste', 'zuordnung', 'gruppierung', 'vorschau'])
      expect(document.querySelector(`[data-ltl-schritt="${step}"]`), step).toBeTruthy();
    // 2 · column → field, with the confidence as a word.
    const mapping = st().listMapping;
    expect(document.querySelector('[data-ltl-spalten]')?.getAttribute('data-ltl-spalten')).toBe(
      String(mapping.length),
    );
    const free = mapping.find((m) => m.field === '' && m.column.trim() !== '');
    if (!free) throw new Error('Lindenhof: no free column in the list');
    const field = document.querySelector(
      `select[aria-label="${TEXTS.trackPages.list.fieldFor(free.column)}"]`,
    ) as HTMLSelectElement;
    expect(field.value).toBe('');
    // 4 · the preview is what the block gave.
    const before = Number(
      document.querySelector('[data-ltl-positionen]')?.getAttribute('data-ltl-positionen'),
    );
    expect(before).toBeGreaterThan(0);
    // 3 · all rows one position: no tick left → one position.
    const groupTicks = () =>
      [
        ...document.querySelectorAll('[data-ltl-schritt="gruppierung"] input[type="checkbox"]'),
      ] as HTMLInputElement[];
    for (const box of groupTicks().filter((x) => x.checked)) click(box);
    expect(st().listSettings.groupBy).toEqual([]);
    await waitFor(
      () =>
        expect(
          document.querySelector('[data-ltl-positionen]')?.getAttribute('data-ltl-positionen'),
        ).toBe('1'),
      T_OUT,
    );
    // Back to the default grouping; the preview follows.
    click(document.querySelector('[data-ltl-gleich-zurueck]'));
    expect(st().listSettings.groupBy).toBeUndefined();
    await waitFor(
      () =>
        expect(
          Number(
            document.querySelector('[data-ltl-positionen]')?.getAttribute('data-ltl-positionen'),
          ),
        ).toBeGreaterThan(1),
      T_OUT,
    );
    // A column given a field by hand says so.
    act(() => void fireEvent.change(field, { target: { value: 'bezeichnung' } }));
    await waitFor(
      () =>
        expect(st().listMapping.find((m) => m.column === free.column)?.confidence).toBe('manual'),
      T_OUT,
    );
    expect(document.querySelector(`[data-ltl-guete="manual"]`)).toBeTruthy();
  });
});
