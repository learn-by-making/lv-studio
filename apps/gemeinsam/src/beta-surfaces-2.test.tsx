// @vitest-environment jsdom
/**
 * Block surfaces, part 2 on the Lindenhof example, one path each:
 * 5. „Mengen zuordnen“: the list with what each position takes, assign (a sum), release, „offen mit
 *    Grund“; „x von y mit Menge“ on the page and in the node's report; quantities without position listed;
 * 6. „Listen → Positionen“: the Positionsfächer in the steps Gruppieren and Text — a use per column
 *    with the live count, a Zulage with its base execution, the Positionsvorlage and its preview.
 */
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import {
  arrivedAt,
  fanChoiceOf,
  fanListeOf,
  fanListOf,
  type ListeOnWire,
  loadExample,
  trackLastRun,
  useStack,
  useStore,
} from '@lv-studio/app-state';
import { fanCount } from '@lv-studio/list-lv';
import { isListe } from '@lv-studio/wandler';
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

  it('6 · Listen → Positionen: Gruppieren with the live count, a Zulage, then the Positionsvorlage in Text', async () => {
    expect(pageForBlock('list2lv')).toBe('liste');
    expect(isWorkBlock('list2lv')).toBe(true);
    goTo('wf-quantities', 'list2lv');
    draw(<SharedPage id="liste" title="" table={table} toLv={() => {}} block={LTL} />);
    // The steps are the definition's, as tabs in the one bar; Reiter shows Gruppieren first.
    const tabs = [...document.querySelectorAll('[data-block-step-tab]')].map((b) => b.getAttribute('data-block-step-tab'));
    expect(tabs).toEqual(['Gruppieren', 'Text']);
    expect(document.querySelector('[data-block-step="Gruppieren"]')).toBeTruthy();
    // Every column of the arriving Liste is a row, in its order, with four equal buttons.
    const listen = (arrivedAt(st().workflow, st().runReport?.outputs, LTL).list ?? []).filter(isListe) as ListeOnWire[];
    const liste = fanListeOf(listen, configOf(LTL));
    const rows = [...document.querySelectorAll('[data-pf-row]')];
    expect(rows.map((r) => r.getAttribute('data-pf-row'))).toEqual(liste.spalten.map((s) => s.label));
    expect(rows.every((r) => r.querySelectorAll('[data-pf-use]').length === 4)).toBe(true);
    const shownCount = () => Number(document.querySelector('[data-pf-count-number]')?.getAttribute('data-pf-count-number'));
    const engineCount = () => fanCount(fanListOf(liste), fanChoiceOf(configOf(LTL), liste)).positions;
    expect(shownCount()).toBe(engineCount());
    // A text column made „trennt“: the config holds it, the count follows at once; a second click takes it back.
    const text = liste.spalten.find((s) => s.type === 'text' && fanChoiceOf(configOf(LTL), liste).uses[s.label] === undefined);
    expect(text).toBeTruthy();
    const name = text?.label as string;
    const button = (use: string) => byAttr('data-pf-row', name)?.querySelector(`[data-pf-use="${use}"]`) as HTMLElement;
    click(button('trennt'));
    await waitFor(() => expect((configOf(LTL).uses as Record<string, string>)[name]).toBe('trennt'), T_OUT);
    expect(button('trennt').getAttribute('aria-checked')).toBe('true');
    expect(shownCount()).toBe(engineCount());
    // A Zulage asks for its base execution; without it no Zulage, and the row says what is missing.
    click(button('zulage'));
    await waitFor(() => expect(byAttr('data-pf-base-row', name)).toBeTruthy(), T_OUT);
    expect(byAttr('data-pf-base-row', name)?.querySelector('[data-pf-missing]')?.textContent).toBe(TEXTS.trackPages.list.baseMissing);
    click(button('zulage'));
    await waitFor(() => expect((configOf(LTL).uses as Record<string, string>)[name]).toBeUndefined(), T_OUT);
    // Text: the row of fields names every column; a chip goes into the editor and the preview shows it.
    click(byAttr('data-block-step-tab', 'Text'));
    expect(document.querySelector('[data-block-step="Text"]')).toBeTruthy();
    expect(document.querySelector('[data-block-step="Gruppieren"]')).toBeNull();
    const chips = [...document.querySelectorAll('[data-pf-fields] button[data-pf-chip="field"]')].map((c) => c.textContent);
    expect(chips).toEqual(liste.spalten.map((s) => s.label));
    const editor = document.querySelector('[data-pf-editor]') as HTMLElement;
    expect(editor).toBeTruthy();
    expect(document.querySelector('[data-pf-browse]')).toBeTruthy();
  });
});
