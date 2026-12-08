// @vitest-environment jsdom
/**
 * The general station view: a station whose block has no page of its own shows
 * what the block gave in the last run, read only — on the Lindenhof example. The tables are those of
 * `blockTablesOf`; a missing value is shown as missing, never as 0.
 */
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { blockTablesOf, loadExample, type NavTarget, resultFilesNow, trackLastRun, useStack, useStore } from '@lv-studio/app-state';
import { innerWorkflow, PORT_NAME, STATION_GROUP_LABEL } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { closeFilePreview, FilePreviewWindows } from './file-preview.js';
import { setNavigator } from './frame.js';
import { stationCell } from './station-view.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';
import { LvStationPage, rememberStation, standAt, StationBar, stationPage, useStationModel } from './workflow-tabs.js';

const ROOT = fileURLToPath(new NodeURL('../../../../beispiele/lindenhof/', import.meta.url));
const FILES: Record<string, Uint8Array> = {};
for (const name of readdirSync(ROOT)) {
  if (/\.(xlsx|x8[1-6]|ifc|csv|txt|pdf|json)$/i.test(name)) FILES[`lindenhof/${name}`] = new Uint8Array(readFileSync(join(ROOT, name)));
}

const t = TEXTS.workflowTabs;
let stop: () => void = () => undefined;

beforeAll(async () => {
  stop = trackLastRun();
  await loadExample('lindenhof', FILES);
});
afterAll(() => stop());
afterEach(() => cleanup());

const track = () => useStack.getState().activeTrack as string;
/** Open a workflow tab at a station, as a click on the station does. */
function standAtStation(node: string, station: string): void {
  useStack.getState().openTrack(track(), [node]);
  rememberStation(`${track()}#${node}`, station);
}
const drawStation = () =>
  render(
    <DesignFrame value={BARE}>
      <LvStationPage lvGrid={<p data-test-grid="">grid</p>} table={{} as never} toLv={() => undefined} />
    </DesignFrame>,
  );
const tablesOf = (rid: string) => blockTablesOf(useStore.getState().runReport?.outputs, rid);
const view = (rid: string) => document.querySelector(`[data-station-view="${rid}"]`);
const headings = (el: Element) => [...el.querySelectorAll('th')].map((c) => c.textContent);

describe('the general station view', () => {
  it('a station without a page shows its table: the headings and the rows are those of blockTablesOf', () => {
    expect(stationPage('uebernehmen-bewerten')).toBeNull();
    standAtStation('wf-positions', 'uebernehmen-bewerten');
    drawStation();
    const rid = 'wf-positions/uebernehmen-bewerten';
    const el = view(rid);
    expect(el).toBeTruthy();
    const tables = tablesOf(rid);
    if (!tables.hasTable) throw new Error('Lindenhof: uebernehmen-bewerten has no table');
    // KA2.7: two tables on the port, the marked Gliederung and the templates chosen from the Vorlagenbibliothek.
    const all = tables.ports[0]?.tables ?? [];
    expect(all).toHaveLength(2);
    expect(headings(el as Element)).toEqual(all.flatMap((x) => x.header));
    expect((el as Element).querySelectorAll('tr[data-oz]')).toHaveLength(all.reduce((n, x) => n + x.rows.length, 0));
    // The head names the station; no sentence „keine eigene Seite“, no way into nothing.
    expect(el?.querySelector('[data-station-name]')?.textContent).toBe('Übernehmen');
    expect(document.querySelector('[data-workflow-intro]')).toBeNull();
    // The view offers no way into the Baukasten: that is the layout's own button.
    expect(el?.querySelector('[data-workflow-open-kit]')).toBeNull();
    expect(el?.textContent).not.toContain('Baukasten');
  });

  it('a cell without a value is shown as missing, never as 0', () => {
    standAtStation('wf-positions', 'uebernehmen-bewerten');
    drawStation();
    const rid = 'wf-positions/uebernehmen-bewerten';
    const tables = tablesOf(rid);
    const table = tables.ports[0]?.tables[0];
    if (!table) throw new Error('no table');
    const cells = [...(view(rid) as Element).querySelectorAll('tr[data-oz]')].map((r) => [...r.querySelectorAll('td')]);
    let missing = 0;
    table.rows.forEach((row, i) => {
      row.forEach((value, k) => {
        const cell = cells[i]?.[k];
        if (value === null || value === undefined) {
          missing += 1;
          expect(cell?.querySelector('[data-station-missing]')?.getAttribute('title')).toBe(t.stationNoValue);
          expect(cell?.textContent).toBe(t.stationNoValueSign);
        } else expect(cell?.querySelector('[data-station-missing]')).toBeNull();
      });
    });
    // Lindenhof: the eight proposals have no price yet.
    expect(missing).toBeGreaterThan(0);
  });

  it('figures are written in de-DE without forced decimals; a boolean as a word; null as missing', () => {
    const text = (v: unknown) => {
      const { container } = render(<span>{stationCell(v, t, 'leise')}</span>);
      return container.textContent;
    };
    expect(text(3)).toBe('3');
    expect(text(0)).toBe('0');
    expect(text(1234.5)).toBe('1.234,5');
    expect(text(12.34567)).toBe('12,346');
    expect(text(true)).toBe(t.stationYes);
    expect(text(false)).toBe(t.stationNo);
    expect(text('Estrich')).toBe('Estrich');
    expect(text(null)).toBe(t.stationNoValueSign);
    expect(text(undefined)).toBe(t.stationNoValueSign);
  });

  it('a station with several outputs shows each under its name; an output without a table says why', () => {
    // „Mengen zuordnen“ has its page; „Preise lesen“ gives prices and an LV.
    standAtStation('wf-part-doors', 'preise-lesen');
    drawStation();
    const ports = () => [...document.querySelectorAll('[data-station-port]')];
    expect(ports().map((p) => p.getAttribute('data-station-port'))).toEqual(['prices', 'lv']);
    expect(ports().map((p) => p.querySelector('h4')?.textContent)).toEqual([PORT_NAME.prices, PORT_NAME.lv]);
    for (const p of ports()) expect(p.querySelector('table')).toBeTruthy();
    cleanup();
    // GAEB-Tabelle: the LV as a table; its GAEB file rides on the LV (KA3), no output of its own.
    standAtStation('wf-positions', 'gaeb-tabelle');
    drawStation();
    expect(document.querySelector('[data-station-port="gaeb"]')).toBeNull();
    expect(tablesOf('wf-positions/gaeb-tabelle').ports.map((p) => p.port)).toEqual(['lv']);
    expect(document.querySelector('[data-station-port="lv"] table')).toBeTruthy();
  });

  it('a station with a result file lists it under its output, table first; „Vorschau“ opens the preview (3b-1)', () => {
    standAtStation('wf-positions', 'gaeb-tabelle');
    drawStation();
    const rid = 'wf-positions/gaeb-tabelle';
    const files = resultFilesNow(rid);
    // KA3: the GAEB file rides on the LV; the LV's result files stand under its output.
    const gaebFile = files.find((f) => f.port === 'lv');
    if (!gaebFile) throw new Error('Lindenhof: GAEB-Tabelle gave no result file of its LV');
    const port = (k: string) => document.querySelector(`[data-station-port="${k}"]`) as HTMLElement;
    expect(port('lv').getAttribute('data-station-port-content')).toBe('table');
    const row = port('lv').querySelector(`[data-station-files] [data-station-file="${gaebFile.name}"]`) as HTMLElement;
    expect(row).toBeTruthy();
    expect(row.querySelector('[data-station-file-name]')?.textContent).toBe(gaebFile.name);
    // The LV's table comes before its files.
    const lv = port('lv');
    const table = lv.querySelector('table');
    const list = lv.querySelector('[data-station-files]');
    if (!table || !list) throw new Error('Lindenhof: the LV of GAEB-Tabelle has no table or no file');
    expect(table.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Every file of the station is listed once, under its output or under „Dateien“.
    expect([...document.querySelectorAll('[data-station-file]')].map((e) => e.getAttribute('data-station-file')).sort()).toEqual(files.map((f) => f.name).sort());
    render(
      <DesignFrame value={BARE}>
        <FilePreviewWindows />
      </DesignFrame>,
    );
    expect(document.querySelector(`[data-preview="${gaebFile.name}"]`)).toBeNull();
    act(() => (row.querySelector('[data-station-file-preview]') as HTMLElement).click());
    expect(document.querySelector(`[data-preview="${gaebFile.name}"]`)).toBeTruthy();
    act(() => closeFilePreview(gaebFile.name));
    expect(row.querySelector('[data-station-file-download]')?.textContent).toBe(t.stationDownload);
  });

  it('the head carries the group and the live state as words; the hook answers the same station', () => {
    let seen: ReturnType<typeof useStationModel> = null;
    const Probe = () => {
      seen = useStationModel();
      return null;
    };
    standAtStation('wf-lv-assembly', 'lv-qualitaet');
    render(
      <DesignFrame value={BARE}>
        <LvStationPage lvGrid={null} table={{} as never} toLv={() => undefined} />
        <Probe />
      </DesignFrame>,
    );
    const entry = (seen as ReturnType<typeof useStationModel>)?.entry;
    expect(entry?.reportId).toBe('wf-lv-assembly/lv-qualitaet');
    if (!entry?.group) throw new Error('LV-Qualität has no group');
    const head = document.querySelector('[data-station-head]');
    expect(head?.getAttribute('data-group')).toBe(entry.group);
    expect(head?.querySelector('[data-station-group]')?.textContent).toContain(STATION_GROUP_LABEL[entry.group]);
    expect(head?.getAttribute('data-state')).toBe(entry.state.stage);
    expect(head?.querySelector('[data-station-state]')?.textContent).toContain(TEXTS.node.tier[entry.state.stage]);
  });

  it('nothing is edited there: no input field in the view', () => {
    for (const [node, station] of [
      // The Vorlagenbibliothek and Listen → LV have their pages; other stations without one.
      ['wf-positions', 'uebernehmen-bewerten'],
      ['wf-part-doors', 'preise-lesen'],
      ['wf-lv-assembly', 'lv-qualitaet'],
    ] as const) {
      standAtStation(node, station);
      drawStation();
      expect(view(`${node}/${station}`)).toBeTruthy();
      expect(document.querySelector('[data-station-view] input, [data-station-view] textarea, [data-station-view] select')).toBeNull();
      cleanup();
    }
  });

  it('a click on a station without a page makes it the shown station and does not open the Baukasten (610 reversed)', () => {
    const jumps: NavTarget[] = [];
    const unregister = setNavigator((target) => {
      jumps.push(target);
      if (target.kind === 'workflow') standAt(target);
    });
    standAtStation('wf-lv-assembly', 'lv');
    render(
      <DesignFrame value={BARE}>
        <StationBar />
        <LvStationPage lvGrid={<p data-test-grid="">grid</p>} table={{} as never} toLv={() => undefined} />
      </DesignFrame>,
    );
    expect(document.querySelector('[data-test-grid]')).toBeTruthy();
    const station = document.querySelector('[data-lv-station="lv-qualitaet"]') as HTMLElement;
    expect(station.getAttribute('title')).toContain('Daten ansehen');
    fireEvent.click(station);
    expect(jumps.at(-1)).toMatchObject({ kind: 'workflow', node: 'wf-lv-assembly', station: 'lv-qualitaet' });
    expect(jumps.at(-1)).not.toHaveProperty('kit');
    expect(document.querySelector('[data-lv-station="lv-qualitaet"]')?.getAttribute('aria-current')).toBe('step');
    expect(view('wf-lv-assembly/lv-qualitaet')).toBeTruthy();
    expect(document.querySelector('[data-test-grid]')).toBeNull();
    // Nothing on the view leads into the Baukasten.
    expect(document.querySelector('[data-station-view] [data-workflow-open-kit]')).toBeNull();
    expect(jumps.some((j) => 'kit' in j && j.kit)).toBe(false);
    unregister();
  });

  // Last: it changes the graph.
  it('a block added in the Baukasten that has not run shows the reason and no table, with the way to refresh', () => {
    const inner = () => {
      const node = useStore.getState().workflow.blocks.find((b) => b.id === 'wf-positions');
      return (node ? innerWorkflow(node) : null)?.blocks ?? [];
    };
    const before = new Set(inner().map((b) => b.id));
    act(() => {
      // The Baukasten stands in the workflow (kit and tab move together), then a block is added there.
      useStack.getState().openTrack(track(), ['wf-positions']);
      expect(useStore.getState().addBlockToWorkflow('normverweise', { level: true })).toBeNull();
    });
    const added = inner().find((b) => !before.has(b.id))?.id;
    if (!added) throw new Error('no block added');
    standAtStation('wf-positions', added);
    drawStation();
    const rid = `wf-positions/${added}`;
    const tables = tablesOf(rid);
    expect(tables).toMatchObject({ hasTable: false, cause: 'not-run' });
    expect(view(rid)?.querySelector('[data-station-reason]')?.textContent).toBe(tables.hasTable ? '' : tables.reason);
    expect(view(rid)?.querySelector('table')).toBeNull();
    expect(view(rid)?.querySelector('[data-station-refresh]')?.textContent).toBe(t.partLvRefresh);
  });
});
