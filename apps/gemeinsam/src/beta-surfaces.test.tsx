// @vitest-environment jsdom
/**
 * Beta surfaces, part 1 on the Lindenhof example, one path each:
 * 1. „Excel → Tabelle“: a file loaded at the node, the table at the output, the sheet choice, the report;
 * 2. „LV lesen“: a GAEB file loaded at the node, the LV at the output, the report; GAEB 90 refused with its reason;
 * 3. Vorlagenbibliothek: GAEB in, search, insert, tick for the block, remove, save and read again;
 * 4. Grundlagenregister: a file taken, the Prüfvermerk, the register kept in the project stack.
 */
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { loadExample, registerFrom, trackLastRun, useStack, useStore } from '@lv-studio/app-state';
import { writeXlsx } from '@lv-studio/datei';
import { blockAt, reportId, workflowAtPath } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { type Design, DesignFrame } from './design.js';
import { setNavigator } from './frame.js';
import { lvTable, lvTableView } from './lv-table.js';
import { NodeInfo, NodeSettings, pageForBlock } from './node.js';
import { PAGES, SharedPage } from './pages.js';
import { BARE } from './test-design.js';
import { TEXTS } from './texts.js';
import { standAt } from './workflow-tabs.js';

const T_OUT = { timeout: 30000 };
const ROOT = fileURLToPath(new NodeURL('../../../beispiele/lindenhof/', import.meta.url));
const FILES: Record<string, Uint8Array> = {};
for (const name of readdirSync(ROOT)) {
  if (/\.(xlsx|x8[1-6]|ifc|csv|txt|pdf|json)$/i.test(name)) FILES[`lindenhof/${name}`] = new Uint8Array(readFileSync(join(ROOT, name)));
}
const GAEB = readFileSync(join(ROOT, '07_Fremd-LV_Bodenbelag_Lindenhof.X81'));

const view = lvTableView();
const table = lvTable({
  view,
  set: view.set,
  columns: [{ k: 'oz', w: 90 }],
  texts: { noCount: '', justificationMissing: '', quantityReason: '', priceReason: '', textReason: '', newTitle: '', copied: () => '' },
  hint: () => {},
});

/** The bare design, its file dialog handing over `file`. */
let file: File | null = null;
const WITH_FILE: Design = { ...BARE, services: { ...BARE.services, chooseFile: (_a, onFile) => file && onFile(file), confirm: () => true } };
const st = () => useStore.getState();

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
afterEach(() => {
  cleanup();
  file = null;
});

/** Stand on block `station` inside Workflow node `node` (the Baukasten's level follows). */
function goTo(node: string, station: string): void {
  const tr = useStack.getState().stack?.tracks.find((x) => x.id === useStack.getState().activeTrack);
  if (!tr) throw new Error('no track');
  act(() => standAt({ kind: 'workflow', phase: tr.phase, track: tr.id, trade: tr.trade ?? null, station, node }));
}
const draw = (node: React.ReactNode) => render(<DesignFrame value={WITH_FILE}>{node}</DesignFrame>);
const ran = (id: string) => st().runReport?.ran.includes(reportId(st().kitPath, id)) ?? false;
const click = (el: Element | null) => act(() => void fireEvent.click(el as HTMLElement));

describe('the four blocks are usable without the Baukasten', () => {
  it('1 · Excel → Tabelle: load at the node, the table at the output, the sheet choice and the report', async () => {
    goTo('wf-positions', 'gaeb-tabelle');
    act(() => void st().addBlockToWorkflow('excel-tabelle'));
    const id = workflowAtPath(st().workflow, st().kitPath).blocks.find((b) => b.definition === 'excel-tabelle')?.id as string;
    expect(id).toBeTruthy();
    const bytes = writeXlsx([
      { name: 'Deckblatt', zeilen: [['Projekt Lindenhof']] },
      { name: 'Türen', zeilen: [['Nr', 'Breite'], ['T1', 0.885], ['T2', 1.01]] },
    ]);
    file = new File([bytes], 'Tuerliste_zwei_Blaetter.xlsx');
    draw(
      <>
        <NodeSettings id={id} view="normal" />
        <NodeInfo id={id} />
      </>,
    );
    click(document.querySelector('[data-kp-datei-laden="excel-tabelle"]'));
    await waitFor(() => expect(ran(id)).toBe(true), T_OUT);
    // The table arrives at the output: one table on `list`.
    expect(st().runReport?.outputs.get(reportId(st().kitPath, id))?.list?.length).toBe(1);
    // Two sheets: the choice, on the block's own default (the first with rows).
    const sheet = document.querySelector(`[data-kp-blatt] select[aria-label="${TEXTS.node.sheet}"]`) as HTMLSelectElement;
    expect([...sheet.options].map((o) => o.value)).toEqual(['Deckblatt', 'Türen']);
    expect(sheet.value).toBe('Türen');
    act(() => void fireEvent.change(sheet, { target: { value: 'Deckblatt' } }));
    expect(blockAt(st().workflow, reportId(st().kitPath, id))?.config.blatt).toBe('Deckblatt');
    // The report: what sheet was read and what was left.
    const report = document.querySelector('[data-kp-bericht]') as HTMLElement;
    expect(report.textContent).toContain(TEXTS.node.report);
    expect(report.textContent).toContain('Deckblatt');
    act(() => st().removeBlockFromWorkflow(id));
  });

  it('2 · LV lesen: a GAEB file at the node gives the LV and its report; GAEB 90 is refused with its reason', async () => {
    goTo('wf-positions', 'gaeb-tabelle');
    file = new File([GAEB], 'Fremd-LV.X81');
    draw(
      <>
        <NodeSettings id="gaeb-tabelle" view="normal" />
        <NodeInfo id="gaeb-tabelle" />
      </>,
    );
    click(document.querySelector('[data-kp-datei-laden="gaeb-tabelle"]'));
    await waitFor(() => expect(st().blockFiles['gaeb-tabelle']?.map((f) => f.name)).toEqual(['Fremd-LV.X81']), T_OUT);
    await waitFor(() => expect(document.querySelector('[data-kp-bericht]')?.textContent).toContain('Fremd-LV.X81'), T_OUT);
    const lv = st().runReport?.outputs.get(reportId(st().kitPath, 'gaeb-tabelle'))?.lv as { positions: unknown[] }[];
    expect(lv[0]?.positions.length).toBeGreaterThan(0);
    // An old GAEB 90 file: the reason stands at the node, no LV.
    file = new File(['00 GAEB 90 Datei\r\n'], 'Alt.D83');
    click(document.querySelector('[data-kp-datei-laden="gaeb-tabelle"]'));
    await waitFor(() => expect(document.querySelector('[data-kp-fehler]')?.textContent).toContain('Alt.D83'), T_OUT);
  });

  it('3 · Vorlagenbibliothek: GAEB in, search, insert, tick for the block, remove, save and read again', async () => {
    expect(pageForBlock('vorlagenbibliothek')).toBe('bibliothek');
    expect(PAGES.find((p) => p.id === 'bibliothek')?.shared).toBe(true);
    goTo('wf-positions', 'vorlagenbibliothek');
    file = new File([GAEB], 'Buero-Vorlage.X81');
    draw(<SharedPage id="bibliothek" title="" table={table} toLv={() => {}} block="wf-positions/vorlagenbibliothek" />);
    const before = st().library.eintraege.length;
    click(document.querySelector('[data-bibliothek-gaeb]'));
    await waitFor(() => expect(st().library.eintraege.length).toBe(before + 1), T_OUT);
    const entry = st().library.eintraege.find((e) => e.titel && !st().library.eintraege.slice(0, before).includes(e));
    expect(entry).toBeTruthy();
    const id = entry?.id as string;
    // Search narrows the list.
    const search = document.querySelector(`input[aria-label="${TEXTS.trackPages.library.search}"]`) as HTMLInputElement;
    act(() => void fireEvent.change(search, { target: { value: 'zzzz-nichts' } }));
    expect(document.querySelector('[data-bibliothek-treffer]')?.getAttribute('data-bibliothek-treffer')).toBe('0');
    act(() => void fireEvent.change(search, { target: { value: '' } }));
    // Insert into the LV: more positions, one undo step.
    const positions = st().project?.positions.length ?? 0;
    click(document.querySelector(`[data-bibliothek-einfuegen="${id}"]`));
    expect(st().project?.positions.length ?? 0).toBeGreaterThan(positions);
    // The tick for the block: its config carries the entry.
    const tick = document.querySelector(`input[aria-label="${TEXTS.trackPages.library.inBlock}: ${entry?.titel}"]`) as HTMLInputElement;
    const chosenBefore = (blockAt(st().workflow, 'wf-positions/vorlagenbibliothek')?.config.eintraege as string[]) ?? [];
    click(tick);
    expect(blockAt(st().workflow, 'wf-positions/vorlagenbibliothek')?.config.eintraege).toEqual([...chosenBefore, id]);
    click(tick);
    // Save and read again.
    const saved = st().libraryFile().text;
    click(document.querySelector(`[data-bibliothek-entfernen="${id}"]`));
    expect(st().library.eintraege.some((e) => e.id === id)).toBe(false);
    file = new File([saved], 'Vorlagenbibliothek.lvstudio-bibliothek.json');
    click(document.querySelector('[data-bibliothek-lesen]'));
    await waitFor(() => expect(st().library.eintraege.some((e) => e.id === id)).toBe(true), T_OUT);
  });

  it('4 · Grundlagenregister: a file taken, marked as gesichtet, kept in the project stack', async () => {
    expect(pageForBlock('grundlagenregister')).toBe('register');
    file = new File(['%PDF-1.4\n'], 'GR_EG_A_101_c.pdf');
    draw(<SharedPage id="register" title="" table={table} toLv={() => {}} />);
    const before = st().registerRead()?.eintraege.length ?? 0;
    click(document.querySelector('[data-register-aufnehmen]'));
    await waitFor(() => expect(st().registerRead()?.eintraege.length ?? 0).toBe(before + 1), T_OUT);
    const entry = st().registerRead()?.eintraege.find((e) => e.name === 'GR_EG_A_101_c.pdf');
    expect(entry?.plannummer).toBe('GR_EG_A_101');
    expect(entry?.index).toBe('c');
    await waitFor(() => expect(document.querySelector(`[data-register-gesichtet="${entry?.id}"]`)).toBeTruthy(), T_OUT);
    click(document.querySelector(`[data-register-gesichtet="${entry?.id}"]`));
    expect(st().registerRead()?.eintraege.find((e) => e.id === entry?.id)?.pruefvermerk).toBeTruthy();
    // It lives in the project stack (`tools.register`), which is saved with the project.
    expect(registerFrom(useStack.getState().stack)?.eintraege.some((e) => e.id === entry?.id)).toBe(true);
  });
});
